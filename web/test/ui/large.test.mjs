// Large files, in Chrome: written to
// the disk as they arrive, never whole in memory. Through the browser's downloads (a phone, or
// Brave), or where Chrome's picker says (a computer); cancelled, interrupted; a folder as a ZIP.
// RELAY_LARGE=http://…: a relay started with MAX_GROUP_STORAGE=0, for the same through the relay
// (a group of any kind, and a share link).
//   docker compose up -d --build   (at the root: the relay serves web/dist)
//   npm run test:ui                (HEADED=1 to watch)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomFillSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, closeSync, copyFileSync, createReadStream, mkdirSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const APP = (process.env.RELAY ?? 'http://127.0.0.1:8080') + '/app/';
const SIZE = 120 * 1024 * 1024 + 4321;
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

// The largest Blob made by the page; Chrome's picker, which a test cannot answer, gives a file
// of the page's own private folder (OPFS).
const INIT = `(() => {
  window.__largest = 0;
  window.Blob = new Proxy(window.Blob, {
    construct(B, args) {
      const b = new B(...args);
      window.__largest = Math.max(window.__largest, b.size);
      return b;
    },
  });
  if (!/Android/.test(navigator.userAgent)) window.showSaveFilePicker = async (o) => {
    window.__asked = o.suggestedName;
    if (window.__refuse) throw new DOMException('', 'AbortError');
    return (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, { create: true });
  };
})();`;

let browser, dir, film, clip, hash;
const problems = [];

const sha = (stream) =>
  new Promise((resolve, reject) => {
    const h = createHash('sha256');
    stream.on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });

before(async () => {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? 'chrome',
    headless: !process.env.HEADED,
    // two profiles of one computer: their direct link needs the local address, hidden by default
    args: ['--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  dir = mkdtempSync(join(tmpdir(), 'entrenous-large-'));
  mkdirSync(join(dir, 'Films'));
  film = join(dir, 'Films', "L'été à 2 (fin).mkv");
  const fd = openSync(film, 'w');
  const block = randomFillSync(Buffer.alloc(1024 * 1024));
  for (let left = SIZE, n = 0; left > 0; left -= block.length, n++) {
    block.writeUInt32LE(n); // every megabyte differs: an order mistake shows
    writeSync(fd, block, 0, Math.min(left, block.length));
  }
  closeSync(fd);
  hash = await sha(createReadStream(film));
  // a large MP4: a short clip, and a box that players skip
  clip = join(dir, 'long.mp4');
  copyFileSync(new URL('./fixtures/clip.mp4', import.meta.url), clip);
  const box = Buffer.alloc(SIZE);
  box.writeUInt32BE(SIZE);
  box.write('free', 4, 'latin1');
  appendFileSync(clip, box);
});
after(async () => {
  await browser?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** A desktop app: the web page with a simulated native side, which only counts what it receives. */
const BRIDGE = `(() => {
  const kv = {};
  window.__calls = [];
  window.__bytes = 0;
  const native = {
    kvGet: (m) => kv[m.key] ?? null,
    kvSet: (m) => ((kv[m.key] = m.value), true),
    kvDel: (m) => (delete kv[m.key], true),
    fileSaveTo: (m) => (window.__calls.push('fileSaveTo ' + m.name), window.__refuse ? null : 'token'),
    fileAppend: (m) => ((window.__bytes += Math.floor((m.data.replace(/=+$/, '').length * 3) / 4)), true),
    fileClose: (m) => (window.__calls.push('fileClose ' + m.token), true),
    fileAbort: (m) => (window.__calls.push('fileAbort ' + m.token), true),
  };
  window.__entrenous = {
    config: { relay: location.origin, name: 'Ordinateur', platform: 'linux', lang: 'fr' },
    event() {},
    call: async (m) => (native[m.cmd] ? native[m.cmd](m) : null),
  };
})();`;

async function device(name, phone = false, init) {
  const context = await browser.newContext({
    acceptDownloads: true,
    locale: 'fr-FR',
    ...(phone ? { userAgent: ANDROID_UA, viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true } : {}),
  });
  await context.addInitScript(INIT);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  return { name, context, page };
}

async function until(what, fn, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + what);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

/**
 * Two devices of a group: contents only travel directly between them or, with `relay`, only
 * through that relay (no WebRTC).
 */
async function group(phone, relay, init) {
  const app = relay ? relay + '/app/' : APP;
  const a = await device('Alice');
  const b = await device('Bob', phone, init);
  if (relay) for (const d of [a, b]) await d.context.addInitScript('window.RTCPeerConnection = undefined');
  await a.page.goto(app);
  await a.page.locator('section.main').waitFor();
  await a.page.getByLabel('Réglages').click();
  if (!relay) await a.page.locator('label', { hasText: 'Réseau local uniquement' }).locator('input').check();
  await button(a.page, 'Inviter un appareil').click();
  await b.page.goto(await until('invitation link', () => a.page.locator('input.link:visible').inputValue()));
  for (const d of [a, b]) await d.page.locator('section.main').waitFor();
  for (const d of [a, b]) await until('both online', async () => /En ligne : \S/.test(await d.page.locator('.status').textContent()));
  await new Promise((r) => setTimeout(r, 1500)); // each has the other's keys
  return { a, b, close: () => Promise.all([a.context.close(), b.context.close()]) };
}

const sendFilm = async ({ a, b }) => {
  await a.page.locator('input[type=file][multiple]').first().setInputFiles(film);
  const item = b.page.locator('.history .item', { hasText: '(fin).mkv' });
  await item.waitFor();
  return item;
};
const buttons = (item) => item.locator('.item-actions button:visible').allTextContents();
const progress = (d) => d.page.evaluate(() => Object.values(document.querySelector('[x-data]')._x_dataStack[0].downloads)[0]?.done ?? 0);
const largest = (d) => d.page.evaluate(() => window.__largest);

test('a phone: a download of the browser, whole, cancelled, then interrupted', { timeout: 120_000 }, async () => {
  const g = await group(true);
  const item = await sendFilm(g);
  assert.ok(!(await buttons(item)).some((x) => /Lire|Copier|Ouvrir/.test(x)), 'an MKV is only saved');
  assert.ok(await item.locator('.thumb').isDisabled(), 'nor opened by its tile');
  let started = g.b.page.waitForEvent('download');
  await button(item, 'Enregistrer').click();
  let dl = await started;
  assert.equal(dl.suggestedFilename(), "L'été à 2 (fin).mkv");
  await item.locator('.download').waitFor(); // its progress, in the item too
  assert.equal(await sha(createReadStream(await dl.path())), hash, 'the file saved is the one sent');
  await button(item, 'Enregistrer').waitFor();
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');

  // stopped in the browser's downloads: no message, and it can be saved again
  started = g.b.page.waitForEvent('download');
  await button(item, 'Enregistrer').click();
  dl = await started;
  await until('some of it', async () => (await progress(g.b)) > 10);
  await dl.cancel();
  await button(item, 'Enregistrer').waitFor();
  assert.equal(await g.b.page.locator('.toast', { hasText: 'Erreur' }).count(), 0, 'nothing to say');

  // the sender leaves: the download fails, and the app says why
  started = g.b.page.waitForEvent('download');
  await button(item, 'Enregistrer').click();
  dl = await started;
  await until('some of it', async () => (await progress(g.b)) > 10);
  await g.a.context.close();
  await g.b.page.locator('.toast', { hasText: 'Alice' }).or(g.b.page.locator('.toast', { hasText: 'Erreur' })).first().waitFor();
  assert.ok(await dl.failure(), 'not taken for a complete file');
  await g.b.context.close();
  assert.deepEqual(problems, []);
});

test('a computer: where to save is asked first, then written there', { timeout: 120_000 }, async () => {
  const g = await group(false);
  const item = await sendFilm(g);
  const files = () =>
    g.b.page.evaluate(async () => {
      const out = [];
      for await (const [name, h] of await navigator.storage.getDirectory()) out.push([name, (await h.getFile()).size]);
      return out;
    });
  await g.b.page.evaluate(() => (window.__refuse = true));
  await button(item, 'Enregistrer').click();
  await until('asked', () => g.b.page.evaluate(() => window.__asked));
  await button(item, 'Enregistrer').waitFor();
  assert.deepEqual(await files(), [], 'cancelled: nothing written');
  assert.equal(await g.b.page.locator('.toast', { hasText: 'Erreur' }).count(), 0, 'nothing to say');

  await g.b.page.evaluate(() => (window.__refuse = false));
  await button(item, 'Enregistrer').click();
  await g.b.page.locator('.toast', { hasText: 'est enregistré' }).waitFor({ timeout: 60_000 });
  const got = await g.b.page.evaluate(async () => {
    const [h] = await Array.fromAsync((await navigator.storage.getDirectory()).values());
    const f = await h.getFile();
    window.__check = f;
    return [h.name, f.size];
  });
  assert.deepEqual(got, ["L'été à 2 (fin).mkv", SIZE]);
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');
  const digest = await g.b.page.evaluate(async () => {
    const d = await crypto.subtle.digest('SHA-256', await window.__check.arrayBuffer());
    return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
  });
  assert.equal(digest, hash, 'the file saved is the one sent');

  // the sender leaves: nothing left of the new file
  await g.b.page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry("L'été à 2 (fin).mkv"));
  await button(item, 'Enregistrer').click();
  await until('some of it', async () => (await progress(g.b)) > 10);
  await g.a.context.close();
  await until('nothing left', async () => (await files()).length === 0);
  await g.b.context.close();
  assert.deepEqual(problems, []);
});

test('a desktop app: where to save is asked first, then written by the native side', { timeout: 120_000 }, async () => {
  const g = await group(false, undefined, BRIDGE);
  const item = await sendFilm(g);
  const calls = () => g.b.page.evaluate(() => window.__calls);
  const asked = "fileSaveTo L'été à 2 (fin).mkv";
  // a desktop app puts what it receives in the clipboard by itself, but not a large file
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(await progress(g.b), 0, 'not downloaded without asking');
  assert.ok(!(await buttons(item)).some((x) => /Lire|Copier|Ouvrir/.test(x)), 'only saved: the rest would load it whole');
  await g.b.page.evaluate(() => (window.__refuse = true));
  await button(item, 'Enregistrer').click();
  await until('asked', async () => (await calls()).length === 1);
  await button(item, 'Enregistrer').waitFor();
  assert.equal(await g.b.page.evaluate(() => window.__bytes), 0, 'cancelled: nothing downloaded');

  await g.b.page.evaluate(() => (window.__refuse = false));
  await button(item, 'Enregistrer').click();
  await g.b.page.locator('.toast', { hasText: 'est enregistré' }).waitFor({ timeout: 60_000 });
  assert.deepEqual(await calls(), [asked, asked, 'fileClose token']);
  assert.equal(await g.b.page.evaluate(() => window.__bytes), SIZE);
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');

  // the sender leaves: given up, and said
  await button(item, 'Enregistrer').click();
  await until('some of it', async () => (await progress(g.b)) > 10);
  await g.a.context.close();
  await until('given up', async () => (await calls()).at(-1) === 'fileAbort token');
  await g.b.page.locator('.toast', { hasText: 'Erreur' }).waitFor();
  await g.b.context.close();
  assert.deepEqual(problems, []);
});

test('a large MP4 still plays while it arrives, in a desktop app', { timeout: 120_000 }, async () => {
  const g = await group(false, undefined, BRIDGE);
  await g.a.page.locator('input[type=file][multiple]').first().setInputFiles(clip);
  const item = g.b.page.locator('.history .item', { hasText: 'long.mp4' });
  await item.waitFor();
  assert.ok(!(await buttons(item)).some((x) => /Copier|Ouvrir/.test(x)), 'neither copied nor opened elsewhere');
  await button(item, 'Lire').click();
  await until('it plays', () => g.b.page.locator('video.viewer-video').evaluate((v) => v.currentTime > 0.3));
  assert.equal(await g.b.page.locator('.viewer-actions button:visible', { hasText: 'Ouvrir' }).count(), 0);
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');
  await g.close();
  assert.deepEqual(problems, []);
});

test('a large folder on a phone: a ZIP, written as it is made', { timeout: 120_000 }, async () => {
  const g = await group(true);
  await g.a.page.locator('input[type=file][webkitdirectory]').setInputFiles(join(dir, 'Films'));
  await g.a.page.locator('.sheet-backdrop:visible button.primary').click(); // large: shown before it is sent
  const item = g.b.page.locator('.history .item', { hasText: 'Films' });
  await item.waitFor();
  // in the folder, the film is ticked instead of opened
  await button(item, 'Parcourir').click();
  const film = g.b.page.locator('.folder-page .folder-row, .folder-page .folder-grid .tile').first();
  await film.waitFor();
  await (await film.locator('.row-main').count() ? film.locator('.row-main') : film).click();
  await g.b.page.locator('.folder-page .picked').waitFor();
  assert.equal(await g.b.page.locator('.viewer:visible').count(), 0, 'not opened');
  await g.b.page.reload();
  await item.waitFor();
  const started = g.b.page.waitForEvent('download');
  await button(item, 'Tout télécharger').click();
  const dl = await started;
  assert.equal(dl.suggestedFilename(), 'Films.zip');
  const zip = await dl.path();
  const out = join(dir, 'out');
  execFileSync('unzip', ['-q', zip, '-d', out]);
  const [name] = execFileSync('find', [out, '-type', 'f'], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(await sha(createReadStream(name)), hash);
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');
  await g.close();
  assert.deepEqual(problems, []);
});

test('through the relay: a group, and a share link', { timeout: 120_000, skip: !process.env.RELAY_LARGE }, async () => {
  const g = await group(true, process.env.RELAY_LARGE);
  const item = await sendFilm(g);
  // at once: the download follows the upload
  let started = g.b.page.waitForEvent('download');
  await button(item, 'Enregistrer').click();
  assert.equal(await sha(createReadStream(await (await started).path())), hash, 'the file saved is the one sent');
  assert.ok((await largest(g.b)) < 8 * 1024 * 1024, 'never whole in memory');

  // someone outside the group, who never opened the app
  await until('sent', async () => !/envoi/.test(await item.locator('.meta').textContent()));
  await button(g.a.page.locator('.history .item', { hasText: '(fin).mkv' }), 'Partager').click();
  const url = await until('share link', () => g.a.page.locator('input.link:visible').inputValue());
  assert.match(url, /\/s\/#/);
  const v = await device('Visiteur', true);
  await v.page.goto(url);
  const save = v.page.locator('#download');
  await save.waitFor();
  assert.equal(await v.page.locator('#media video').count(), 0, 'no player for what cannot be streamed');
  started = v.page.waitForEvent('download');
  await save.click();
  assert.equal(await sha(createReadStream(await (await started).path())), hash, 'the same by the link');
  assert.ok((await largest(v)) < 8 * 1024 * 1024, 'never whole in memory');
  await v.context.close();
  await g.close();
  assert.deepEqual(problems, []);
});
