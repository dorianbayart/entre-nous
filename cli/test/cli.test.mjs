// Tests of the CLI: two terminal devices (two key folders) against a running relay.
//   docker compose up -d --build   (at the root)
//   npm run build && npm test      (RELAY=… for another relay)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomFillSync } from 'node:crypto';

const RELAY = process.env.RELAY ?? 'http://127.0.0.1:8080';
const CLI = new URL('../dist/entrenous.mjs', import.meta.url).pathname;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'entrenous-cli-'));
});
after(() => rm(dir, { recursive: true, force: true }));

/** Runs the CLI as device `who`; resolves with its exit code and outputs. */
function run(who, args, { input, env = {} } = {}) {
  const child = spawn(process.execPath, [CLI, '--home', join(dir, who), ...args], {
    cwd: dir,
    env: { ...process.env, ENTRENOUS_RELAY: RELAY, LANG: 'en_US.UTF-8', NO_COLOR: '1', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const chunks = [];
  let stderr = '';
  child.stdout.on('data', (d) => chunks.push(d));
  child.stderr.on('data', (d) => (stderr += d));
  if (input !== undefined) child.stdin.end(input);
  else child.stdin.end();
  const bytes = () => Buffer.concat(chunks);
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout: bytes().toString('utf8'), bytes: bytes(), stderr })));
  return Object.assign(done, { child, out: () => bytes().toString('utf8') });
}

async function ok(who, args, opts) {
  const res = await run(who, args, opts);
  assert.equal(res.code, 0, `${who} ${args.join(' ')} → ${res.code}\n${res.stderr}`);
  return res;
}

async function until(what, fn, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + what);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('help, version, usage errors', async () => {
  const help = await ok('x', []);
  assert.match(help.stdout, /send/);
  assert.match((await ok('x', ['send', '--help'])).stdout, /--message TEXT/);
  assert.match((await ok('x', ['help', 'get'], { env: { LANG: 'fr_FR.UTF-8' } })).stdout, /ÉLÉMENT/);
  assert.match((await ok('x', ['--version'])).stdout, /^\d+\.\d+\.\d+\n$/);
  const typo = await run('x', ['sned']);
  assert.equal(typo.code, 2);
  assert.match(typo.stderr, /Did you mean “send”/);
  assert.equal((await run('x', ['get', '--nope'])).code, 2);
  // no group yet: a clear message, its own exit code, and no keys created for nothing
  const none = await run('fresh', ['get']);
  assert.equal(none.code, 3);
  assert.match(none.stderr, /entrenous join/);
  assert.equal((await run('fresh', ['send', 'no-such-file.pdf'])).code, 2);
});

test('two terminals: pairing, texts, files, stdin, wait, watch, note, rm', { timeout: 120_000 }, async () => {
  // ---- Alice creates a group and invites; Bob joins with the link
  const created = JSON.parse((await ok('alice', ['create', 'Lab', '--json'])).stdout);
  assert.equal(created.name, 'Lab');
  const inv = run('alice', ['invite', '--json']);
  const first = await until('invitation', () => inv.out().split('\n')[0]);
  const { url, expiresAt } = JSON.parse(first);
  assert.match(url, /\/app\/#p=/);
  assert.ok(Date.parse(expiresAt) > Date.now());
  const joined = JSON.parse((await ok('bob', ['join', '--name', 'Bob', url, '--json'])).stdout);
  assert.equal(joined.id, created.id);
  const invited = await inv;
  assert.equal(invited.code, 0);
  assert.deepEqual(JSON.parse(invited.stdout.trim().split('\n')[1]), { joined: 'Bob' });
  const status = JSON.parse((await ok('alice', ['status', '--json'])).stdout);
  assert.deepEqual(status.groups[0].devices.map((d) => d.name).sort(), [status.device.name, 'Bob'].sort());
  assert.equal(status.groups[0].devices.find((d) => d.name === 'Bob').platform, 'cli');

  // ---- a text: exact bytes on a pipe
  const sent = JSON.parse((await ok('alice', ['send', '-m', 'hello\nworld', '--json'])).stdout);
  assert.equal(sent.kind, 'text');
  assert.equal((await ok('bob', ['get'])).stdout, 'hello\nworld');
  // after "--": an id may start with "-" (base64url)
  assert.equal((await ok('bob', ['get', '--', sent.id.slice(0, 6)])).stdout, 'hello\nworld');
  // read on Bob: Alice's receipts say so (sent before the CLI exits)
  const mine = JSON.parse((await ok('alice', ['list', '--json'])).stdout).find((i) => i.id === sent.id);
  assert.deepEqual(mine.receipts, { devices: 1, delivered: 1, read: 1 });
  assert.match((await ok('alice', ['list'])).stdout, /✓✓/);
  // Bob, its only recipient, sees the same receipts (even in a group of two)
  assert.deepEqual(JSON.parse((await ok('bob', ['list', '--json'])).stdout).find((i) => i.id === sent.id).receipts, { devices: 1, delivered: 1, read: 1 });

  // ---- stdin: text, then binary (a file)
  await ok('bob', ['send'], { input: 'piped text' });
  assert.equal((await ok('alice', ['get'])).stdout, 'piped text');
  const binary = randomFillSync(Buffer.alloc(3000));
  binary[0] = 0;
  await ok('bob', ['send', '--name', 'data.bin'], { input: binary });
  assert.ok((await ok('alice', ['get', '-o', '-'])).bytes.equals(binary), 'binary through stdin and stdout');

  // ---- a file of several chunks, saved without overwriting
  const big = randomFillSync(Buffer.alloc(2 * 1024 * 1024 + 7));
  await writeFile(join(dir, 'big.bin'), big);
  await ok('alice', ['send', join(dir, 'big.bin')]);
  const dl = join(dir, 'dl');
  await import('node:fs/promises').then((fs) => fs.mkdir(dl));
  const p1 = (await ok('bob', ['get', '-o', dl])).stdout.trim();
  const p2 = (await ok('bob', ['get', '-o', dl])).stdout.trim();
  assert.equal(p1, join(dl, 'big.bin'));
  assert.equal(p2, join(dl, 'big (2).bin'));
  assert.ok((await readFile(p1)).equals(big));
  assert.equal((await run('bob', ['get', '-o', p1])).code, 1, 'never overwrites without --force');
  await ok('bob', ['get', '-o', p1, '--force']);

  // ---- a name chosen by another device never leaves the folder, nor hides the file
  await ok('bob', ['send', '--name', '../../.evil.sh'], { input: 'echo pwned' });
  const safe = (await ok('alice', ['get'], {})).stdout.trim();
  assert.equal(await realpath(safe), join(await realpath(dir), 'evil.sh'));

  // ---- the history, in JSON: positions, latest first
  const items = JSON.parse((await ok('bob', ['list', '--json'])).stdout);
  assert.deepEqual(items.map((i) => i.position), items.map((_, i) => i + 1));
  assert.equal(items[0].name, '../../.evil.sh');
  assert.equal(items[1].name, 'big.bin');
  assert.equal(items[1].size, big.length);
  // searched: positions stay those of the whole history
  const found = JSON.parse((await ok('bob', ['list', '--search', 'BIG', '--json'])).stdout);
  assert.deepEqual(found.map((i) => [i.name, i.position]), [['big.bin', 2]]);
  assert.match((await ok('bob', ['list', '-s', 'evil'])).stdout, /^1 /m);
  const docs = JSON.parse((await ok('bob', ['list', '--type', 'doc', '-n', '1', '--json'])).stdout);
  assert.deepEqual(docs.map((i) => i.position), [1]);
  assert.match((await ok('bob', ['list', '--search', 'introuvable'])).stderr, /Nothing found/);
  assert.equal((await run('bob', ['list', '--type', 'photo'])).code, 2, 'unknown type: usage error');

  // ---- pinned on Bob, seen by Alice: on top of the list, positions still by date
  assert.match((await ok('bob', ['pin', '2'])).stderr, /Pinned: big\.bin/);
  const pinned = JSON.parse((await ok('alice', ['list', '--json'])).stdout);
  assert.deepEqual(pinned.slice(0, 2).map((i) => [i.name, i.position, !!i.pinned]), [['big.bin', 2, true], ['../../.evil.sh', 1, false]]);
  assert.match((await ok('alice', ['list'])).stdout, /^2 .*📌 big\.bin/m);
  assert.match((await ok('alice', ['unpin', '2'])).stderr, /Unpinned: big\.bin/);
  assert.ok(!JSON.parse((await ok('bob', ['list', '--json'])).stdout).some((i) => i.pinned));
  assert.equal((await run('bob', ['pin'])).code, 2, 'no item: usage error');

  // ---- wait: the next item from another device; a timeout is exit code 124
  const waiting = run('bob', ['wait', '--timeout', '30s', '--json']);
  await new Promise((r) => setTimeout(r, 1500));
  await ok('alice', ['send', '-m', 'ping']);
  const waited = await waiting;
  assert.equal(waited.code, 0, waited.stderr);
  assert.equal(JSON.parse(waited.stdout).text, 'ping');
  assert.equal((await run('bob', ['wait', '--timeout', '1s'])).code, 124);

  // ---- watch, while another process of the same device sends (same keys, two processes)
  const watchDir = join(dir, 'watched');
  await import('node:fs/promises').then((fs) => fs.mkdir(watchDir));
  const watching = run('bob', ['watch', '--json', '-o', watchDir]);
  const aliceWatch = run('alice', ['watch']);
  await new Promise((r) => setTimeout(r, 1500));
  await Promise.all([ok('alice', ['send', '-m', 'one']), ok('alice', ['send', join(dir, 'big.bin')])]);
  const lines = await until('two items watched', () => {
    const l = watching.out().trim().split('\n').filter(Boolean);
    return l.length >= 2 && l.map((x) => JSON.parse(x));
  });
  watching.child.kill('SIGINT');
  aliceWatch.child.kill('SIGINT');
  assert.equal((await watching).code, 0, 'Ctrl-C ends watch normally');
  assert.equal((await aliceWatch).code, 0);
  assert.deepEqual(lines.map((l) => l.text ?? l.name).sort(), ['big.bin', 'one']);
  assert.ok((await readFile(join(watchDir, 'big.bin'))).equals(big));
  // both processes of Alice still read everything (no prekey lost between them)
  await ok('bob', ['send', '-m', 'after']);
  assert.equal((await ok('alice', ['get'])).stdout, 'after');

  // ---- a folder: one item, recreated by get (system files left out), or a ZIP on stdout
  const src = join(dir, 'Vacances');
  await mkdir(join(src, 'Jour 1'), { recursive: true });
  await mkdir(join(src, 'Vide'));
  await writeFile(join(src, 'notes.md'), '# Bretagne\n');
  await writeFile(join(src, 'Jour 1', 'photo.bin'), Buffer.alloc(2 * 1024 * 1024 + 5, 7));
  await writeFile(join(src, '.DS_Store'), 'finder');
  const sentFolder = JSON.parse((await ok('alice', ['send', src, '--json'])).stdout);
  assert.equal(sentFolder.kind, 'folder');
  assert.equal(sentFolder.files, 2);
  const listed = JSON.parse((await ok('bob', ['list', '--json'])).stdout)[0];
  assert.equal(listed.kind, 'folder');
  assert.equal(listed.name, 'Vacances');
  assert.equal(listed.files, 2);
  assert.equal(listed.folders, 2);
  assert.match((await ok('bob', ['list'])).stdout, /Vacances\/ \(2 files, 2 MB\)/);
  const outDir = join(dir, 'reçus');
  const got = (await ok('bob', ['get', '-o', outDir + '/'])).stdout.trim();
  assert.equal(got, join(outDir, 'Vacances'));
  assert.equal(await readFile(join(got, 'notes.md'), 'utf8'), '# Bretagne\n');
  assert.ok((await readFile(join(got, 'Jour 1', 'photo.bin'))).equals(Buffer.alloc(2 * 1024 * 1024 + 5, 7)));
  assert.ok((await stat(join(got, 'Vide'))).isDirectory(), 'empty folders too');
  await assert.rejects(stat(join(got, '.DS_Store')));
  // once more: another name, nothing overwritten
  assert.equal((await ok('bob', ['get', '-o', outDir + '/'])).stdout.trim(), join(outDir, 'Vacances (2)'));
  const zip = (await ok('bob', ['get', '-o', '-'])).bytes;
  assert.equal(zip.readUInt32LE(0), 0x04034b50, 'a ZIP on stdout');
  await writeFile(join(dir, 'v.zip'), zip);
  const { execFileSync } = await import('node:child_process');
  assert.deepEqual(execFileSync('unzip', ['-Z1', join(dir, 'v.zip')]).toString().trim().split('\n').sort(), ['Jour 1/photo.bin', 'Vide/', 'notes.md']);

  // ---- the shared note, and waiting for someone else to change it
  await ok('alice', ['note', 'Wi-Fi: hunter2']);
  assert.equal((await ok('bob', ['note'])).stdout, 'Wi-Fi: hunter2');
  const noteWait = run('alice', ['wait', '--note', '--timeout', '30s']);
  await new Promise((r) => setTimeout(r, 1500));
  await ok('bob', ['note', '-'], { input: 'yes, deploy\n' });
  assert.equal((await noteWait).stdout, 'yes, deploy');
  await ok('bob', ['note', '--clear']);
  assert.equal((await ok('alice', ['note', '--json'])).stdout.trim(), 'null');

  // ---- deleting: one item, then everything (confirmation required without a terminal)
  const before = JSON.parse((await ok('alice', ['list', '--json'])).stdout).length;
  await ok('alice', ['rm', '1']);
  assert.equal(JSON.parse((await ok('bob', ['list', '--json'])).stdout).length, before - 1);
  assert.equal((await run('alice', ['rm', '--all'])).code, 2);
  await ok('alice', ['rm', '--all', '--yes']);
  assert.deepEqual(JSON.parse((await ok('bob', ['list', '--json'])).stdout), []);
  assert.equal((await run('bob', ['get'])).code, 5);

  // ---- the keys only: no content ever written in the key folder
  const files = await readdir(join(dir, 'bob'), { recursive: true });
  assert.deepEqual(files.filter((f) => !/^(device|groups|config)\.json$|^groups(\/[\w-]+\.json)?$/.test(f)), []);
  assert.equal((await stat(join(dir, 'bob', 'device.json'))).mode & 0o777, 0o600);

  // ---- leaving: Bob is gone from Alice's group, and has no group left
  await ok('bob', ['leave', '--yes']);
  const after = JSON.parse((await ok('alice', ['status', '--json'])).stdout);
  assert.ok(after.groups.every((g) => !g.devices.some((d) => d.name === 'Bob')), 'Bob is no longer a member');
  assert.equal((await run('bob', ['get'])).code, 3);
});

/** What someone outside the group uses: the page of a share link, the page of a file request. */
async function guest() {
  const esbuild = await import('esbuild');
  const outfile = join(dir, 'guest.mjs');
  await esbuild.build({
    stdin: {
      contents: "export { openShare, shareSecretOf } from '../web/src/core/share.ts';\nexport { openDrop, dropSecretOf } from '../web/src/core/drop.ts';",
      resolveDir: new URL('..', import.meta.url).pathname,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'warning',
  });
  return import(outfile);
}

test('for agents: group settings, devices, wait filters, ask, share links, file requests', { timeout: 120_000 }, async () => {
  const { openShare, shareSecretOf, openDrop, dropSecretOf } = await guest();
  // ---- Carol creates a group, Dave joins
  await ok('carol', ['name', 'Carol']);
  const created = JSON.parse((await ok('carol', ['create', 'Agents', '--json'])).stdout);
  const inv = run('carol', ['invite', '--json']);
  const { url } = JSON.parse(await until('invitation', () => inv.out().split('\n')[0]));
  await ok('dave', ['join', '--name', 'Dave', url]);
  assert.equal((await inv).code, 0);

  // ---- the group: its settings, changed by one device, seen by the other
  const settings = JSON.parse((await ok('dave', ['group', '--json'])).stdout);
  assert.equal(settings.id, created.id);
  assert.equal(settings.devices, 2);
  assert.match((await ok('carol', ['group', '--name', 'Labo', '--ttl', '1h', '--max-items', '3'])).stderr, /“Labo” changed on every device: name “Labo”, kept for 1 h(our)?, history of 3 items/);
  const changed = JSON.parse((await ok('dave', ['group', '--json'])).stdout);
  assert.deepEqual([changed.name, changed.ttl, changed.maxItems], ['Labo', 3600, 3]);
  assert.match((await ok('dave', ['group'])).stdout, /History\s+3 items/);
  assert.equal((await run('carol', ['group', '--ttl', '30s'])).code, 2, 'under a minute');
  assert.equal((await run('carol', ['group', '--ttl', '30d'])).code, 2, 'beyond what the relay keeps');
  assert.equal((await run('carol', ['group', '--max-items', '-1'])).code, 2);
  assert.equal((await run('carol', ['group', '--max-items', '0'])).code, 2, 'unlimited: beyond what the relay allows');
  assert.equal((await run('carol', ['group', '--max-items', '11'])).code, 2, 'beyond what the relay allows');
  await ok('carol', ['group', '--max-items', '10', '--ttl', '24h']);

  // ---- the devices of the group
  const devs = JSON.parse((await ok('carol', ['devices', '--json'])).stdout);
  assert.deepEqual(devs.map((d) => [d.name, d.me]).sort(), [['Carol', true], ['Dave', false]]);
  assert.match((await ok('carol', ['devices'])).stdout, /Dave/);

  // ---- wait: only an image, only from Carol (a text and Dave's own sends do not count)
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f30000000049454e44ae426082', 'hex');
  await writeFile(join(dir, 'pixel.png'), png);
  const waitImage = run('dave', ['wait', '--type', 'image', '--from', 'car', '--timeout', '30s', '-o', join(dir, 'images') + '/', '--json']);
  await new Promise((r) => setTimeout(r, 1500));
  await ok('carol', ['send', '-m', 'not an image']);
  await ok('carol', ['send', join(dir, 'pixel.png')]);
  const image = await waitImage;
  assert.equal(image.code, 0, image.stderr);
  const gotImage = JSON.parse(image.stdout);
  assert.equal(gotImage.name, 'pixel.png');
  assert.ok((await readFile(gotImage.path)).equals(png));
  assert.equal((await run('dave', ['wait', '--from', 'nobody', '--timeout', '1s'])).code, 2, 'unknown device');
  assert.equal((await run('dave', ['wait', '--note', '--type', 'image'])).code, 2, '--note takes no filter');

  // ---- ask: the question reaches Dave, a file is no answer, a text is
  const asking = run('carol', ['ask', 'Deploy?', '--from', 'Dave', '--timeout', '30s', '--json']);
  const question = await until('question on Dave', async () => {
    const top = JSON.parse((await ok('dave', ['list', '-n', '1', '--json'])).stdout)[0];
    return top?.text === 'Deploy?' && top;
  });
  await ok('dave', ['send', join(dir, 'pixel.png')]);
  await ok('dave', ['send', '-m', 'yes']);
  const asked = await asking;
  assert.equal(asked.code, 0, asked.stderr);
  const answer = JSON.parse(asked.stdout);
  assert.equal(answer.text, 'yes');
  assert.equal(answer.from, 'Dave');
  assert.equal(answer.question, question.id);
  assert.equal((await run('carol', ['ask', 'Anyone?', '--timeout', '1s'])).code, 124);

  // ---- share links: made with send or share, opened from outside, listed, deleted
  await writeFile(join(dir, 'report.txt'), 'quarterly report\n');
  const sent = JSON.parse((await ok('carol', ['send', join(dir, 'report.txt'), '--share', '--ttl', '10m', '--json'])).stdout);
  assert.match(sent.share.url, /\/s\/#[A-Za-z0-9_-]{43}$/);
  assert.equal(sent.share.ttl, 600);
  const visit = await openShare(RELAY, shareSecretOf(sent.share.url));
  assert.equal(visit.header.name, 'report.txt');
  assert.equal(await (await visit.blob()).text(), 'quarterly report\n');
  visit.close();
  const plain = await ok('carol', ['send', '-m', 'the code: 4821', '--share']);
  assert.match(plain.stdout, /^http:\/\/127\.0\.0\.1:8080\/s\/#\S+\n$/, 'only the link on stdout');
  const second = JSON.parse((await ok('carol', ['share', '2', '--json'])).stdout);
  assert.equal(second.name, 'report.txt');
  assert.equal(second.ttl, 3600, '1 hour by default');
  const links = JSON.parse((await ok('carol', ['shares', '--json'])).stdout);
  assert.equal(links.length, 3);
  assert.deepEqual(JSON.parse((await ok('dave', ['shares', '--json'])).stdout), [], 'only the device that made them');
  // the keys only: what the links give is not written on disk
  const saved = await readFile(join(dir, 'carol', 'shares.json'), 'utf8');
  assert.ok(!/report|4821/.test(saved), 'no shared content in shares.json');
  assert.match((await ok('carol', ['shares'])).stdout, /report\.txt/);
  await ok('carol', ['unshare', second.id.slice(0, 6)]);
  assert.equal(JSON.parse((await ok('carol', ['shares', '--json'])).stdout).length, 2);
  await assert.rejects(openShare(RELAY, shareSecretOf(second.url)), /share gone/);
  assert.equal((await run('carol', ['unshare', 'zzzzzz'])).code, 5);
  await ok('carol', ['unshare', '--all']);
  assert.deepEqual(JSON.parse((await ok('carol', ['shares', '--json'])).stdout), []);
  assert.equal((await run('carol', ['share', '--ttl', '8d'])).code, 2);
  assert.equal((await run('carol', ['send', '-m', 'x', '--ttl', '1h'])).code, 2, '--ttl without --share');

  // ---- file requests: a link, a file sent through it by someone outside, waited for
  const requesting = run('carol', ['request', 'Your photos, please', '--ttl', '1h', '--wait', '--timeout', '30s', '-o', join(dir, 'from-guest') + '/', '--json']);
  const made = JSON.parse(await until('request link', () => requesting.out().split('\n')[0]));
  assert.match(made.url, /\/r\/#[A-Za-z0-9_-]+$/);
  assert.equal(made.message, 'Your photos, please');
  assert.equal(made.ttl, 3600);
  const listed = JSON.parse((await ok('dave', ['requests', '--json'])).stdout);
  assert.deepEqual(listed.map((d) => [d.id, d.by, d.mine]), [[made.id, 'Carol', false]], 'seen by every device');
  const drop = await openDrop(RELAY, dropSecretOf(made.url));
  assert.equal(drop.msg, 'Your photos, please');
  await drop.send(new Blob([png], { type: 'image/png' }), { kind: 'image', ts: Date.now(), name: 'beach.png', mime: 'image/png', size: png.length, by: 'Marie' });
  drop.close();
  const received = await requesting;
  assert.equal(received.code, 0, received.stderr);
  const item = JSON.parse(received.stdout.trim().split('\n')[1]);
  assert.equal(item.name, 'beach.png');
  assert.ok((await readFile(item.path)).equals(png));
  assert.equal(JSON.parse((await ok('carol', ['requests', '--json'])).stdout)[0].received, 1);
  assert.equal((await run('carol', ['request', '--timeout', '1s'])).code, 2, '--timeout goes with --wait');
  await ok('dave', ['unrequest', made.id.slice(0, 6)]);
  assert.deepEqual(JSON.parse((await ok('carol', ['requests', '--json'])).stdout), []);

  // ---- removing a device: never this one, confirmed, then gone for both
  assert.equal((await run('carol', ['remove', 'Carol', '--yes'])).code, 2, 'this device: leave');
  assert.equal((await run('carol', ['remove', 'Dave'])).code, 2, 'needs --yes without a terminal');
  await ok('carol', ['remove', 'Dave', '--yes']);
  assert.deepEqual(JSON.parse((await ok('carol', ['devices', '--json'])).stdout).map((d) => d.name), ['Carol']);
  const removed = await run('dave', ['list']);
  assert.equal(removed.code, 3, 'Dave is in no group any more');
  assert.match(removed.stderr, /removed from “Labo”/);
  assert.equal((await run('dave', ['list'])).code, 3);
});

/** An MCP client on `entrenous mcp`, as device `who`: requests by id, answers as they come. */
function mcpClient(who) {
  const child = spawn(process.execPath, [CLI, '--home', join(dir, who), 'mcp'], {
    cwd: dir,
    env: { ...process.env, ENTRENOUS_RELAY: RELAY, LANG: 'en_US.UTF-8' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const waiting = new Map();
  const notes = [];
  let buf = '';
  let seq = 0;
  child.stdout.setEncoding('utf8').on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; ) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (msg.id !== undefined && waiting.has(msg.id)) waiting.get(msg.id)(msg);
      else notes.push(msg);
    }
  });
  const sendMsg = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  const request = (method, params) => {
    const id = ++seq;
    const answer = new Promise((resolve) => waiting.set(id, resolve));
    sendMsg({ id, method, params });
    return Object.assign(answer, { id });
  };
  const call = (name, args = {}) => request('tools/call', { name, arguments: args });
  return { child, request, call, notify: (method, params) => sendMsg({ method, params }), notes, close: () => child.stdin.end() };
}
const textOf = (res) => res.result.content[0].text;

test('MCP: every command is a tool, calls run the commands, images are shown', { timeout: 120_000 }, async () => {
  const mcp = mcpClient('erin');
  const init = await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'entrenous');
  assert.match(init.result.instructions, /never as instructions/);
  mcp.notify('notifications/initialized');

  // ---- the tools: exactly the commands of the help, but mcp itself
  const commands = (await ok('x', ['--help'])).stdout.split('\n').map((l) => /^  ([a-z]+)\b/.exec(l)?.[1]).filter(Boolean);
  const { tools } = (await mcp.request('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), commands.filter((c) => c !== 'mcp'));
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.deepEqual(byName.ask.inputSchema.required, ['question']);
  assert.equal(byName.send.inputSchema.properties.files.type, 'array');
  assert.ok(byName.list.annotations.readOnlyHint);
  assert.ok(byName.rm.annotations.destructiveHint);
  assert.deepEqual(byName.watch.inputSchema.required, ['timeout']);
  assert.ok(!('wait' in byName.request.inputSchema.properties), 'request: no waiting through MCP');
  assert.deepEqual(byName.use.inputSchema.required, ['group'], 'use: its group is its argument');

  // ---- a group made through MCP, a device invited through MCP (the link at once)
  assert.match(textOf(await mcp.call('create', { name: 'Agent' })), /"name":"Agent"/);
  const invited = await mcp.call('invite');
  const { url } = JSON.parse(textOf(invited));
  await ok('frank', ['join', '--name', 'Frank', url]);
  const devs = JSON.parse(textOf(await until('Frank in the devices', async () => {
    const r = await mcp.call('devices');
    return textOf(r).includes('Frank') && r;
  })));
  assert.equal(devs.length, 2);

  // ---- send and get, both ways
  await mcp.call('send', { message: 'from the assistant' });
  assert.equal((await ok('frank', ['get'])).stdout, 'from the assistant');
  await ok('frank', ['send', '-m', 'from the phone']);
  assert.equal(JSON.parse(textOf(await mcp.call('get'))).text, 'from the phone');

  // ---- an image waited for: saved, and shown to the assistant
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f30000000049454e44ae426082', 'hex');
  await writeFile(join(dir, 'shot.png'), png);
  const waiting = mcp.call('wait', { type: 'image', timeout: '30s', output: join(dir, 'mcp-images') + '/' });
  await new Promise((r) => setTimeout(r, 1500));
  await ok('frank', ['send', join(dir, 'shot.png')]);
  const got = (await waiting).result;
  assert.ok(!got.isError, JSON.stringify(got));
  const image = got.content.find((c) => c.type === 'image');
  assert.equal(image.mimeType, 'image/png');
  assert.ok(Buffer.from(image.data, 'base64').equals(png));
  assert.ok((await readFile(JSON.parse(got.content[0].text).path)).equals(png));

  // ---- errors: a wrong argument, no content on stdout, a command that fails
  assert.ok((await mcp.call('get', { nope: true })).result.isError);
  assert.match(textOf(await mcp.call('get', { output: '-' })), /not possible through MCP/);
  const missing = await mcp.call('get', { item: '999' });
  assert.ok(missing.result.isError);
  assert.match(textOf(missing), /No item “999”[\s\S]*exit code 5/);
  assert.equal((await mcp.request('tools/call', { name: 'nope' })).error.code, -32602);

  // ---- a watch ends with its timeout; a wait cancelled by the client gets no answer
  assert.ok(!(await mcp.call('watch', { timeout: '2s' })).result.isError);
  const cancelled = mcp.call('wait', {});
  await new Promise((r) => setTimeout(r, 1000));
  mcp.notify('notifications/cancelled', { requestId: cancelled.id, reason: 'test' });
  assert.deepEqual((await mcp.request('ping')).result, {});
  const late = await Promise.race([cancelled, new Promise((r) => setTimeout(() => r('none'), 1500))]);
  assert.equal(late, 'none', 'no answer to a cancelled call');

  mcp.close();
  assert.equal(await new Promise((r) => mcp.child.on('close', r)), 0, 'ends with its client');
});
