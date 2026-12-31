// Entre Nous relay: serves the PWA and relays end-to-end encrypted blobs between the
// devices of a group. It can read nothing, and forgets everything (RAM only by default).
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { WebSocketServer } from 'ws';
import { startRedis } from './redis-process.js';
import { Store } from './store.js';

const env = process.env;
const PORT = Number(env.PORT || 8080);
const PERSIST = env.PERSIST === 'true';
// release this relay was built from (scripts/auto-update.sh), shown in the apps' settings
const VERSION = /^\d+\.\d+\.\d+$/.test(env.APP_VERSION ?? '') ? env.APP_VERSION : null;
const MAX_STORAGE = parseSize(env.MAX_STORAGE || '0'); // 0 = unlimited (bounded by memory)
const MAX_TTL = parseDuration(env.MAX_TTL || '1d'); // the free offer: 1 day, 10 items
const MAX_ITEMS = Math.max(0, Math.floor(Number(env.MAX_ITEMS ?? '10')) || 0); // history size a group can ask for; 0 = unlimited
const MAX_PINS = Math.max(0, Math.floor(Number(env.MAX_PINS ?? '1')) || 0); // pinned items of a group (the free offer: 1); 0 = unlimited
const MAX_GROUP_STORAGE = parseSize(env.MAX_GROUP_STORAGE || '25m'); // contents of one group (the free offer: 25 MB); 0 = unlimited
const PUBLIC_DIR = env.PUBLIC_DIR || fileURLToPath(new URL('../public', import.meta.url));
// GitHub repository whose latest release holds the apps ("off": none)
const RELEASES = env.RELEASES ?? 'dorianbayart/entre-nous';
// Liberapay account whose donations the landing page shows ("off": none)
const LIBERAPAY = env.LIBERAPAY ?? '0xdba';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const CHUNK_MAX = 1024 * 1024 + 128 * 1024; // 1 MiB of plaintext + padding and tag
const META_MAX = 512 * 1024;
const PAIR_TTL = 20 * 60 * 1000; // longer than an invitation (15 min): never gone under it
const MAX_CONN_PER_IP = 32;
const IDLE_AFTER = parseDuration(env.IDLE_AFTER || '10m') * 1000; // no activity for this long: may restart
// Requests that do not count as activity: devices make them by themselves while connected.
const PASSIVE_OPS = new Set(['hello', 'ping', 'storage', 'items.list', 'state.put', 'prekey.put', 'changelog']);
let lastActivity = Date.now();

function parseSize(s) {
  const m = /^(\d+(?:\.\d+)?)\s*([kmgt]?)b?$/i.exec(String(s).trim());
  if (!m) throw new Error(`bad size: ${s}`);
  return Math.floor(Number(m[1]) * 1024 ** ' kmgt'.indexOf((m[2] || ' ').toLowerCase()));
}

function parseDuration(s) {
  const m = /^(\d+)\s*([smhd]?)$/.exec(String(s).trim());
  if (!m) throw new Error(`bad duration: ${s}`);
  return Number(m[1]) * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}

const log = (...args) => console.log(new Date().toISOString(), ...args);

// ---------------------------------------------------------------- releases

// The latest release of the apps, checked every hour: its version is sent to the apps (which
// announce an update), its files and sizes to the landing page. Only the relay asks GitHub:
// the devices never do.
let release = null; // { version, files: { name: size } }

async function checkRelease() {
  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASES}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'entrenous-relay' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const r = await res.json();
    const version = String(r.tag_name).replace(/^v/, '');
    if (version !== release?.version) log('release', version);
    release = { version, files: Object.fromEntries(r.assets.map((a) => [a.name, a.size])) };
    const asset = r.assets.find((a) => a.name === 'changelog.json');
    if (asset && !(changelog[0] && changelog[0].version === version)) await fetchChangelog(asset.browser_download_url);
  } catch (err) {
    log('release check failed:', err.message);
  }
}

// The changelog of the apps (CHANGELOG.md, as changelog.json): what each version brings, in
// French and English. An app about to update shows the entries it does not have yet. The relay
// takes it from the latest release; until then (or without releases), from its own web app.
let changelog = []; // [{ version, date, fr: [...], en: [...] }], newest first

const newer = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** Keeps a well-formed changelog only (it comes from a download). */
function validChangelog(list) {
  const texts = (v) => Array.isArray(v) && v.every((t) => typeof t === 'string' && t.length < 2000);
  if (!Array.isArray(list)) return null;
  const ok = list.every((e) => e && /^\d+\.\d+\.\d+$/.test(e.version) && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && texts(e.fr) && texts(e.en));
  return ok ? list.slice(0, 500) : null;
}

async function fetchChangelog(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'entrenous-relay' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = validChangelog(await res.json());
    if (!list) throw new Error('bad changelog');
    if (!changelog[0] || !list[0] || newer(list[0].version, changelog[0].version) || list[0].version === changelog[0].version) changelog = list;
  } catch (err) {
    log('changelog fetch failed:', err.message);
  }
}

async function loadOwnChangelog() {
  try {
    const list = validChangelog(JSON.parse(await readFile(join(PUBLIC_DIR, 'app', 'changelog.json'), 'utf8')));
    if (list && (!changelog[0] || (list[0] && newer(list[0].version, changelog[0].version)))) changelog = list;
  } catch {
    // no web app built with it: the release's only
  }
}

loadOwnChangelog().then(() => RELEASES !== 'off' && checkRelease());
if (RELEASES !== 'off') {
  setInterval(checkRelease, 3600_000).unref();
}

// ---------------------------------------------------------------- donations

// The donations received on Liberapay and their goal (the public relay, then maintenance and new
// features), checked every hour, for the gauge of the landing page: per month, in its currency.
// Liberapay gives weekly amounts; the goal is shown as a round number (5 € a week: 20 € a month).
// Only the relay asks Liberapay: the visitors never do.
let funding = null; // { receiving, goal, currency, patrons }

async function checkFunding() {
  try {
    const res = await fetch(`https://liberapay.com/${encodeURIComponent(LIBERAPAY)}/public.json`, {
      headers: { Accept: 'application/json', 'User-Agent': 'entrenous-relay' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const p = await res.json();
    const monthly = (a) => (a && Number.isFinite(Number(a.amount)) ? (Number(a.amount) * 52) / 12 : null);
    const goal = monthly(p.goal);
    funding = {
      receiving: Math.round(monthly(p.receiving) ?? 0),
      goal: goal ? Math.max(5, Math.round(goal / 5) * 5) : null,
      currency: p.receiving?.currency ?? p.goal?.currency ?? 'EUR',
      patrons: Number(p.npatrons) || 0,
    };
  } catch (err) {
    log('donations check failed:', err.message);
  }
}

if (LIBERAPAY !== 'off') {
  checkFunding();
  setInterval(checkFunding, 3600_000).unref();
}

// ---------------------------------------------------------------- static files

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function securityHeaders(req) {
  const host = req.headers.host || '';
  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' blob: data:",
      "media-src 'self' blob:",
      `connect-src 'self' wss://${host} ws://${host}`,
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), clipboard-read=(self), clipboard-write=(self), geolocation=(), microphone=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Strict-Transport-Security': 'max-age=31536000',
  };
}

// A picture opened on its own is a document: the site's policy would block the styles inside it (black
// shapes). Its own styles only, no script and nothing loaded.
const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

/** The visitor's language by Accept-Language: French or English, English otherwise. */
function landingLang(header = '') {
  let best = 'en';
  let weight = -1;
  for (const part of header.split(',')) {
    const [tag, ...params] = part.trim().toLowerCase().split(';');
    const base = tag.split('-')[0];
    if (base !== 'fr' && base !== 'en') continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const w = q ? Number(q.slice(2)) || 0 : 1;
    if (w > weight) {
      best = base;
      weight = w;
    }
  }
  return best;
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  // The share target (Android) is handled by the service worker; if it is not there yet,
  // send the user back to the app instead of failing.
  if (req.method === 'POST' && url.pathname === '/app/share') {
    res.writeHead(303, { Location: '/app/' }).end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  // For scripts/auto-update.sh, from inside the container only: can the relay be restarted
  // without losing anything? No pairing under way, no activity for IDLE_AFTER, and no content
  // held (with PERSIST, the contents are written to disk when it stops: they may stay).
  if (url.pathname === '/idle') {
    const local = /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress ?? '') && !req.headers['x-forwarded-for'];
    if (!local) {
      res.writeHead(404).end();
      return;
    }
    const idle = Date.now() - lastActivity >= IDLE_AFTER && pairings.size === 0 && (PERSIST || !(await store.hasItems()));
    res.writeHead(idle ? 200 : 503, { 'Content-Type': 'text/plain' }).end(idle ? 'idle' : 'busy');
    return;
  }
  if (url.pathname === '/funding.json') {
    res.writeHead(funding ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(funding ? JSON.stringify(funding) : '{}');
    return;
  }
  if (url.pathname === '/release.json') {
    res.writeHead(release ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(release ? JSON.stringify(release) : '{}');
    return;
  }
  // the apps are downloaded from GitHub (older links and QR codes pointed here)
  const download = /^\/download\/([\w.-]+)$/.exec(url.pathname);
  if (download && RELEASES !== 'off') {
    res.writeHead(302, { Location: `https://github.com/${RELEASES}/releases/latest/download/${download[1]}` }).end();
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  // the site is in English, in French under /fr/. A language chosen with the link at the top of the
  // home page is kept (cookie); otherwise a French browser arriving at / goes to /fr/.
  const chosen = url.searchParams.get('lang');
  if ((path === '/' || path === '/fr/') && (chosen === 'en' || chosen === 'fr')) {
    const https = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    res.writeHead(302, {
      Location: chosen === 'fr' ? '/fr/' : '/',
      // Secure only over HTTPS: a browser drops a Secure cookie sent over plain http (a local server)
      'Set-Cookie': `lang=${chosen}; Path=/; Max-Age=31536000; SameSite=Lax${https ? '; Secure' : ''}`,
      'Cache-Control': 'no-store',
    }).end();
    return;
  }
  const negotiated = path === '/';
  if (negotiated) {
    const cookie = /(?:^|;\s*)lang=(en|fr)/.exec(req.headers.cookie ?? '')?.[1];
    if ((cookie ?? landingLang(req.headers['accept-language'])) === 'fr') {
      res.writeHead(302, { Location: '/fr/' + url.search, Vary: 'Accept-Language, Cookie', 'Cache-Control': 'no-cache' }).end();
      return;
    }
  }
  // the former addresses: the English pages were under /en/, the French ones at the root
  if (path === '/en' || path.startsWith('/en/')) {
    res.writeHead(301, { Location: (path.slice(3) || '/') + url.search }).end();
    return;
  }
  const asDir = path.replace(/\/?$/, '/');
  if (!path.startsWith('/fr/') && !extname(path) && !(await isFile(join(PUBLIC_DIR, asDir, 'index.html'))) &&
      (await isFile(join(PUBLIC_DIR, 'fr', asDir, 'index.html')))) {
    res.writeHead(301, { Location: '/fr' + asDir + url.search }).end();
    return;
  }
  // one address per page: /x/index.html and /x go to /x/ (search engines see no duplicates)
  const dir = path.endsWith('/index.html') ? path.slice(0, -'index.html'.length) : !extname(path) && !path.endsWith('/') ? path + '/' : null;
  if (dir && (await isFile(join(PUBLIC_DIR, dir, 'index.html')))) {
    res.writeHead(301, { Location: dir + url.search }).end();
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  let file = join(PUBLIC_DIR, path);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  let status = 200;
  if (!(await isFile(file))) {
    // The app (/app/) is a single page; anything else unknown is a 404, with a page that leads home.
    if (path.startsWith('/app/')) file = join(PUBLIC_DIR, 'app', 'index.html');
    else {
      status = 404;
      // under /fr/, the page in French
      file = join(PUBLIC_DIR, path.startsWith('/fr/') && (await isFile(join(PUBLIC_DIR, 'fr', '404.html'))) ? 'fr' : '', '404.html');
      if (!(await isFile(file))) {
        res.writeHead(404, { ...securityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
    }
  }
  try {
    const { body, etag } = await readStatic(file);
    const type = MIME[extname(file)] || 'application/octet-stream';
    const encoding = COMPRESSIBLE.test(type) ? acceptedEncoding(req.headers['accept-encoding']) : null;
    // each encoding is its own representation: its own tag
    const tag = encoding ? etag.slice(0, -1) + '-' + encoding + '"' : etag;
    const vary = [negotiated && 'Accept-Language, Cookie', COMPRESSIBLE.test(type) && 'Accept-Encoding'].filter(Boolean).join(', ');
    const headers = {
      ...securityHeaders(req),
      ...(type === MIME['.svg'] ? { 'Content-Security-Policy': SVG_POLICY } : {}),
      'Content-Type': type,
      // pictures a day; the site's style, scripts and icon 12 hours; the pages, the app and the rest
      // checked every time (a new version shows at once)
      'Cache-Control': /^\/(images|docs\/images)\//.test(path)
        ? 'public, max-age=86400'
        : /^\/(landing\.(css|js)|site\.js|platform\.js|favicon\.(ico|svg))$/.test(path)
          ? 'public, max-age=43200'
          : 'no-cache',
      ...(vary ? { Vary: vary } : {}),
      // the app and the pages of a share link or a file request are not for search engines
      ...(/^\/(app|s|r)\//.test(path) ? { 'X-Robots-Tag': 'noindex' } : {}),
      ETag: tag,
    };
    if (status === 200 && req.headers['if-none-match'] === tag) {
      res.writeHead(304, headers).end();
      return;
    }
    if (encoding) {
      const packed = await compressed(file, etag, body, encoding);
      res.writeHead(status, { ...headers, 'Content-Encoding': encoding, 'Content-Length': packed.length });
      res.end(req.method === 'HEAD' ? undefined : packed);
      return;
    }
    // byte ranges: Safari plays a video only from a server that serves them
    const range = status === 200 && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const size = body.length;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      res.writeHead(206, { ...headers, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      res.end(req.method === 'HEAD' ? undefined : body.subarray(start, end + 1));
      return;
    }
    res.writeHead(status, { ...headers, 'Accept-Ranges': 'bytes', 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}

async function isFile(file) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

// Static files: read once per change (mtime), compressed once per encoding.
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/;
const statics = new Map(); // file -> { mtime, body, etag, packed: { br?, gzip? } }

async function readStatic(file) {
  const { mtimeMs } = await stat(file);
  const known = statics.get(file);
  if (known && known.mtime === mtimeMs) return known;
  const body = await readFile(file);
  const etag = '"' + createHash('sha256').update(body).digest('base64url').slice(0, 22) + '"';
  const entry = { mtime: mtimeMs, body, etag, packed: {} };
  statics.set(file, entry);
  return entry;
}

function acceptedEncoding(header = '') {
  const accepted = header.split(',').map((part) => part.trim().split(';')[0].toLowerCase());
  return accepted.includes('br') ? 'br' : accepted.includes('gzip') ? 'gzip' : null;
}

async function compressed(file, etag, body, encoding) {
  const entry = statics.get(file);
  if (entry?.etag === etag && entry.packed[encoding]) return entry.packed[encoding];
  const packed =
    encoding === 'br'
      ? await brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
      : await gzip(body, { level: 9 });
  if (entry?.etag === etag) entry.packed[encoding] = packed;
  return packed;
}

// ---------------------------------------------------------------- websocket protocol

const { client: redis, child: redisChild, maxmemory } = await startRedis({ persist: PERSIST });
const store = new Store(redis, { groupStorage: MAX_GROUP_STORAGE });

/** room id -> Set of sockets */
const rooms = new Map();
/** pairing channel -> { sockets: Set, expires } */
const pairings = new Map();
/** ip -> open connections */
const perIp = new Map();

const roomId = (roomKey) => createHash('sha256').update(Buffer.from(roomKey, 'base64url')).digest('hex');

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function sendBinary(ws, header, data) {
  const h = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(h.length);
  if (ws.readyState === ws.OPEN) ws.send(Buffer.concat([len, h, data]));
}

function broadcast(room, obj, except) {
  for (const ws of rooms.get(room) ?? []) if (ws !== except) send(ws, obj);
}

/** Devices currently connected to a room (pseudonymous ids). */
function online(room) {
  return [...new Set([...(rooms.get(room) ?? [])].map((ws) => ws.device).filter(Boolean))];
}

function leaveRoom(ws) {
  if (!ws.room) return;
  if (ws.bulk) {
    ws.room = null;
    return;
  }
  const room = ws.room;
  const set = rooms.get(room);
  set?.delete(ws);
  if (set && set.size === 0) rooms.delete(room);
  ws.room = null;
  broadcast(room, { ev: 'presence', online: online(room) });
}

// How full the relay can get, for all the groups together. New files are refused first; those
// already accepted still finish; texts, notes and key rotations go through almost to the end, so
// that a full relay never leaves a group stuck.
const CAPACITY = MAX_STORAGE > 0 ? Math.min(maxmemory, MAX_STORAGE) : maxmemory;
const FULL = { file: 0.9, chunk: 0.95, small: 0.98 };

/** Refuses `extra` more bytes of this kind when the relay is full. */
async function checkRoom(extra, kind) {
  if ((await store.usedMemory()) + extra > CAPACITY * FULL[kind]) throw relayFull();
}

/** The whole relay is full (`why`: the apps say so), not just the space of one group. */
const relayFull = () => Object.assign(new Error('full'), { why: 'relay' });

/**
 * Room for contents: the group's own space, or the relay's (shared by every group) when it has
 * less left, or for a group without limit. `group`: which of the two it is.
 */
async function storage(room) {
  const used = await store.usedMemory();
  const limit = Math.round(CAPACITY * FULL.file);
  if (room && MAX_GROUP_STORAGE > 0) {
    const mine = await store.usage(room);
    if (limit - used >= MAX_GROUP_STORAGE - mine) return { used: mine, limit: MAX_GROUP_STORAGE, group: true };
  }
  return { used, limit };
}

/**
 * After a new item: the history a group can have at most, whatever its devices do (they keep it
 * themselves, sparing the pinned items; an app that does not would fill the relay).
 */
async function capHistory(room, latest) {
  if (!MAX_ITEMS || !MAX_PINS) return;
  for (const old of await store.capItems(room, MAX_ITEMS + MAX_PINS, latest)) broadcast(room, { ev: 'deleted', id: old });
}

const b64 = (s, max) => typeof s === 'string' && s.length <= max && /^[A-Za-z0-9_-]*={0,2}$/.test(s);
const safeId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s);

function requireRoom(ws) {
  if (!ws.room) throw new Error('no room');
  return ws.room;
}

// Share links: `share` is sha256(kdf(link secret)), never the secret; `del` is a second secret,
// kept by the device that made the link, the only one that can change or delete it.
const shareId = (s) => b64(s, 64) && s.length >= 40;
const delHash = (del) => createHash('sha256').update(Buffer.from(del, 'base64url')).digest('base64url');

async function ownedShare(msg) {
  if (!shareId(msg.share) || !b64(msg.del, 64)) throw new Error('bad share');
  const s = await store.getShare(msg.share);
  if (!s) return null;
  const a = Buffer.from(delHash(msg.del));
  const b = Buffer.from(s.del);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error('not allowed');
  return s;
}

async function liveShare(msg) {
  if (!shareId(msg.share)) throw new Error('bad share');
  const s = await store.getShare(msg.share);
  if (!s || s.expiresAt <= Date.now()) throw new Error('unknown share');
  return s;
}

const shareTtl = (ttl) => Math.min(Math.max(Number(ttl) || 0, 60), MAX_TTL);

// File requests: people outside the group send items to its room through a link. Every device
// of the group can make, change or delete them; `drop` is sha256(kdf(link secret)), never the
// secret. Past its end, a request stays a day for the uploads under way (not for new ones).
const DROP_GRACE = 24 * 3600 * 1000;
const itemTtl = (ttl) => Math.min(Math.max(Number(ttl) || 0, 60), MAX_TTL);
const maxItems = (max) => (Number.isInteger(max) && max > 0 ? max : 0);

/** A file request of the room of this connection. */
async function roomDrop(ws, msg) {
  const room = requireRoom(ws);
  if (!shareId(msg.drop)) throw new Error('bad drop');
  const d = await store.getDrop(msg.drop);
  if (!d || d.room !== room) throw new Error('unknown drop');
  return d;
}

/** A file request that still takes new items. */
async function liveDrop(msg) {
  if (!shareId(msg.drop)) throw new Error('bad drop');
  const d = await store.getDrop(msg.drop);
  if (!d || d.expiresAt <= Date.now()) throw new Error('unknown drop');
  return d;
}

/** An item being sent through a file request (the request may have just ended). */
async function dropItem(msg) {
  if (!shareId(msg.drop) || !safeId(msg.id)) throw new Error('bad item');
  const d = await store.getDrop(msg.drop);
  if (!d) throw new Error('unknown drop');
  const item = await store.getItem(d.room, msg.id);
  if (!item || item.from !== msg.drop) throw new Error('unknown item');
  return { room: d.room, item };
}

const handlers = {
  /** What the versions after `since` bring (an app about to update shows it). */
  async changelog(ws, msg) {
    const since = typeof msg.since === 'string' ? msg.since : '0.0.0';
    return { entries: changelog.filter((e) => newer(e.version, since)).slice(0, 100) };
  },

  async hello(ws, msg) {
    if (!b64(msg.roomKey, 64)) throw new Error('bad room key');
    leaveRoom(ws);
    const room = roomId(msg.roomKey);
    ws.room = room;
    ws.device = safeId(msg.device) ? msg.device : null;
    // second connection of a device, for chunks only: no events, no presence
    if (msg.bulk === true) {
      ws.bulk = true;
      return {};
    }
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(ws);
    broadcast(room, { ev: 'presence', online: online(room) }, ws);
    const [{ state, gone }, items, prekeys] = await Promise.all([
      store.getState(room),
      store.listItems(room),
      store.listPrekeys(room),
    ]);
    await store.touchRoom(room);
    return {
      state,
      gone,
      items,
      prekeys,
      online: online(room),
      now: Date.now(),
      maxTtl: MAX_TTL,
      maxItems: MAX_ITEMS,
      maxPins: MAX_PINS,
      persist: PERSIST,
      version: VERSION,
      latest: release?.version ?? null,
      storage: await storage(room),
    };
  },

  /**
   * Direct connection between two devices of the room (same network): their setup messages,
   * encrypted with the group key, are only passed on. Never stored.
   */
  async signal(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.to) || !b64(msg.data, 64 * 1024)) throw new Error('bad signal');
    let sent = 0;
    for (const peer of rooms.get(room) ?? []) {
      if (peer !== ws && peer.device === msg.to) {
        send(peer, { ev: 'signal', from: ws.device, data: msg.data });
        sent++;
      }
    }
    if (!sent) throw new Error('offline');
    return {};
  },

  /** Heartbeat: lets a client notice a dead connection (e.g. after the computer slept). */
  async ping() {
    return {};
  },

  async storage(ws) {
    return { storage: await storage(ws.room) };
  },

  async 'items.list'(ws) {
    return { items: await store.listItems(requireRoom(ws)) };
  },

  async 'state.put'(ws, msg) {
    const room = requireRoom(ws);
    if (!Number.isInteger(msg.v) || !b64(msg.blob, META_MAX)) throw new Error('bad state');
    const conflict = await store.putState(room, msg.v, msg.blob);
    if (conflict) return { conflict };
    broadcast(room, { ev: 'state', state: { v: msg.v, blob: msg.blob } }, ws);
    return {};
  },

  async 'prekey.put'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.device) || typeof msg.bundle !== 'string' || msg.bundle.length > 8192) throw new Error('bad prekey');
    await store.putPrekey(room, msg.device, msg.bundle);
    broadcast(room, { ev: 'prekey', device: msg.device, bundle: msg.bundle }, ws);
    return {};
  },

  async 'item.create'(ws, msg) {
    const room = requireRoom(ws);
    const { id, meta, sig, from, chunks, size } = msg;
    if (!safeId(id) || !safeId(from) || !b64(meta, META_MAX) || !b64(sig, 256)) throw new Error('bad item');
    if (!Number.isInteger(chunks) || chunks < 0 || chunks > 10_000_000) throw new Error('bad chunks');
    if (!Number.isInteger(size) || size < 0) throw new Error('bad size');
    const ttl = Math.min(Math.max(Number(msg.ttl) || 0, 60), MAX_TTL);
    await checkRoom(meta.length + size, chunks > 0 && msg.local !== true ? 'file' : 'small');
    const note = msg.note === true;
    const local = msg.local === true;
    // the oldest items, pushed out of the history by this one: gone only if it is accepted
    const replaces = Array.isArray(msg.replaces) ? [...new Set(msg.replaces)].filter((r) => safeId(r) && r !== id).slice(0, 100) : [];
    const { createdAt, expiresAt } = await store.createItem(room, { id, meta, sig, from, chunks, size: local ? 0 : size, ttl, note, local, replaces });
    for (const old of replaces) broadcast(room, { ev: 'deleted', id: old });
    // shown at once; a file is announced again, complete, once all its chunks are there
    const complete = chunks === 0 || local;
    const progress = complete ? {} : { have: 0, progressAt: createdAt };
    const extra = local ? { local: true } : {};
    broadcast(room, {
      ev: 'item',
      item: { id, meta, sig, from, chunks, size: local ? 0 : size, createdAt, expiresAt, complete, ...progress, ...extra },
    });
    // the history size of the group is kept by the devices, which know the pinned items
    if (!note) await capHistory(room, id);
    return { createdAt, expiresAt };
  },

  /** A local item is uploaded after all: announced again, as being uploaded. */
  async 'item.publish'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.id) || !Number.isInteger(msg.size) || msg.size < 0) throw new Error('bad item');
    await checkRoom(msg.size, 'file');
    const item = await store.publishItem(room, msg.id, msg.size);
    broadcast(room, { ev: 'item', item });
    return { expiresAt: item.expiresAt };
  },

  // Live note: the whole (encrypted, padded) text at each change, relayed at once.
  async 'note.put'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.id) || !b64(msg.data, META_MAX)) throw new Error('bad note');
    await checkRoom(msg.data.length, 'small');
    const { updatedAt, expiresAt } = await store.putLive(room, msg.id, msg.data);
    broadcast(room, { ev: 'note', id: msg.id, data: msg.data, updatedAt, expiresAt }, ws);
    return { updatedAt, expiresAt };
  },

  /**
   * Receipt of an item (delivered, then read) from the device on this connection, sealed with
   * the item key: kept with the item, passed on to the room.
   */
  async 'item.ack'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(ws.device) || !safeId(msg.id) || !b64(msg.data, 512)) throw new Error('bad ack');
    if (!(await store.putAck(room, msg.id, ws.device, msg.data))) throw new Error('unknown item');
    broadcast(room, { ev: 'ack', id: msg.id, device: ws.device, data: msg.data }, ws);
    return {};
  },

  /**
   * Pinned or not, sealed with the item key (the relay cannot tell which): kept with the item,
   * passed on to the room.
   */
  async 'item.pin'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.id) || !b64(msg.data, 512)) throw new Error('bad pin');
    if (!(await store.putPin(room, msg.id, msg.data))) throw new Error('unknown item');
    broadcast(room, { ev: 'pin', id: msg.id, data: msg.data }, ws);
    return {};
  },

  async 'chunk.have'(ws, msg) {
    const room = requireRoom(ws);
    const item = await store.getItem(room, msg.id);
    if (!item) throw new Error('unknown item');
    return { have: await store.haveChunks(room, msg.id, item.chunks) };
  },

  async 'item.commit'(ws, msg) {
    const room = requireRoom(ws);
    const item = await store.commitItem(room, msg.id);
    broadcast(room, { ev: 'item', item });
    return {};
  },

  async 'chunk.get'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.id) || !Number.isInteger(msg.idx)) throw new Error('bad chunk');
    const data = await store.getChunk(room, msg.id, msg.idx);
    if (!data) throw new Error('unknown chunk');
    return { $binary: data };
  },

  async 'item.delete'(ws, msg) {
    const room = requireRoom(ws);
    if (!safeId(msg.id)) throw new Error('bad id');
    await store.deleteItem(room, msg.id);
    broadcast(room, { ev: 'deleted', id: msg.id });
    return {};
  },

  /** Older apps only: newer ones delete the oldest items themselves, sparing the pinned ones. */
  async 'items.trim'(ws, msg) {
    const room = requireRoom(ws);
    const max = Number(msg.max);
    if (!(Number.isInteger(max) && max > 0)) throw new Error('bad max');
    for (const old of await store.trimItems(room, max)) broadcast(room, { ev: 'deleted', id: old });
    return {};
  },

  async 'items.clear'(ws) {
    const room = requireRoom(ws);
    await store.clearItems(room);
    broadcast(room, { ev: 'refresh' }, ws);
    return {};
  },

  async 'items.shorten'(ws, msg) {
    const room = requireRoom(ws);
    const ttl = Number(msg.ttl);
    if (!(ttl >= 60)) throw new Error('bad ttl');
    if (await store.shortenItems(room, ttl)) broadcast(room, { ev: 'refresh' });
    return {};
  },

  async 'room.purge'(ws, msg) {
    const room = requireRoom(ws);
    const keep = Array.isArray(msg.keep) ? msg.keep.filter(safeId) : [];
    await store.purgeRoom(room, keep);
    broadcast(room, { ev: 'refresh' }, ws);
    return {};
  },

  /** Key rotation: the history goes to the group's new room (identified by its new key). */
  async 'items.move'(ws, msg) {
    const room = requireRoom(ws);
    if (!b64(msg.roomKey, 64)) throw new Error('bad room key');
    const except = Array.isArray(msg.except) ? msg.except.filter(safeId) : [];
    const to = roomId(msg.roomKey);
    if (to === room) throw new Error('same room');
    return { moved: await store.moveItems(room, to, except) };
  },

  /**
   * A share link to an item of the room, for people outside the group. It may outlive the
   * item in the group: its content stays for the link alone.
   */
  async 'share.create'(ws, msg) {
    const room = requireRoom(ws);
    if (!shareId(msg.share) || !safeId(msg.item) || !b64(msg.header, META_MAX) || !b64(msg.box, 256) || !b64(msg.del, 64)) {
      throw new Error('bad share');
    }
    const expiresAt = Date.now() + shareTtl(msg.ttl) * 1000;
    return store.createShare(room, { share: msg.share, item: msg.item, header: msg.header, box: msg.box, del: delHash(msg.del), expiresAt });
  },

  /** New lifetime of a link, from now (its maker only). */
  async 'share.expire'(ws, msg) {
    if (!(await ownedShare(msg))) throw new Error('unknown share');
    const expiresAt = Date.now() + shareTtl(msg.ttl) * 1000;
    await store.setShareExpiry(msg.share, expiresAt);
    return { expiresAt };
  },

  /** Deletes a link (its maker only); a link already gone is fine. */
  async 'share.delete'(ws, msg) {
    if (await ownedShare(msg)) await store.deleteShare(msg.share);
    return {};
  },

  /** Opens a link: what it holds, still encrypted. No group needed. */
  async 'share.open'(ws, msg) {
    const s = await liveShare(msg);
    return { item: s.item, header: s.header, chunks: s.chunks, size: s.size, box: s.box, expiresAt: s.expiresAt };
  },

  async 'share.chunk'(ws, msg) {
    const s = await liveShare(msg);
    if (!Number.isInteger(msg.idx) || msg.idx < 0 || msg.idx >= s.chunks) throw new Error('bad chunk');
    const data = await store.getChunk(s.room, s.item, msg.idx);
    if (!data) throw new Error('unknown chunk');
    return { $binary: data };
  },

  /** A file request of the room, for `ttl` seconds; items sent through it live `itemTtl`. */
  async 'drop.create'(ws, msg) {
    const room = requireRoom(ws);
    if (!shareId(msg.drop) || !b64(msg.info, 8192)) throw new Error('bad drop');
    const expiresAt = Date.now() + shareTtl(msg.ttl) * 1000;
    return store.createDrop(room, {
      drop: msg.drop,
      info: msg.info,
      itemTtl: itemTtl(msg.itemTtl),
      max: maxItems(msg.max),
      expiresAt,
      keepUntil: expiresAt + DROP_GRACE,
    });
  },

  /** Changes a file request: its message (`info`), its lifetime from now, the group's settings. */
  async 'drop.update'(ws, msg) {
    const d = await roomDrop(ws, msg);
    const fields = {};
    if (msg.info !== undefined) {
      if (!b64(msg.info, 8192)) throw new Error('bad drop');
      fields.info = msg.info;
    }
    if (msg.itemTtl !== undefined) fields.itemTtl = itemTtl(msg.itemTtl);
    if (msg.max !== undefined) fields.max = maxItems(msg.max);
    let expiresAt = d.expiresAt;
    if (msg.ttl !== undefined) {
      expiresAt = Date.now() + shareTtl(msg.ttl) * 1000;
      fields.expiresAt = expiresAt;
    }
    await store.updateDrop(msg.drop, fields, msg.ttl !== undefined ? expiresAt + DROP_GRACE : 0);
    return { expiresAt };
  },

  /** Deletes a file request: nothing more comes through it, even an upload under way. */
  async 'drop.delete'(ws, msg) {
    const room = requireRoom(ws);
    if (!shareId(msg.drop)) throw new Error('bad drop');
    const d = await store.getDrop(msg.drop);
    if (d && d.room === room) await store.deleteDrop(msg.drop);
    return {};
  },

  /** Opens a file request, from outside the group: its public key and message, sealed. */
  async 'drop.open'(ws, msg) {
    const d = await liveDrop(msg);
    return { info: d.info, expiresAt: d.expiresAt };
  },

  /** An item sent through a file request: announced to the group, then its chunks come. */
  async 'drop.item'(ws, msg) {
    const d = await liveDrop(msg);
    const { id, meta, chunks, size } = msg;
    if (!safeId(id) || !b64(meta, META_MAX)) throw new Error('bad item');
    if (!Number.isInteger(chunks) || chunks < 1 || chunks > 10_000_000) throw new Error('bad chunks');
    if (!Number.isInteger(size) || size < 0) throw new Error('bad size');
    await checkRoom(meta.length + size, 'file');
    const from = msg.drop;
    const { createdAt, expiresAt } = await store.createItem(d.room, { id, meta, sig: '', from, chunks, size, ttl: Math.min(d.itemTtl, MAX_TTL) });
    broadcast(d.room, {
      ev: 'item',
      item: { id, meta, sig: '', from, chunks, size, createdAt, expiresAt, complete: false, have: 0, progressAt: createdAt },
    });
    // the history size is kept by the group's devices, which know the pinned items
    await capHistory(d.room, id);
    return { createdAt, expiresAt, dropExpiresAt: d.expiresAt };
  },

  async 'drop.have'(ws, msg) {
    const { room, item } = await dropItem(msg);
    return { have: await store.haveChunks(room, msg.id, item.chunks) };
  },

  async 'drop.commit'(ws, msg) {
    const { room } = await dropItem(msg);
    const item = await store.commitItem(room, msg.id);
    broadcast(room, { ev: 'item', item });
    return {};
  },

  async 'room.delete'(ws) {
    const room = requireRoom(ws);
    await store.deleteRoom(room);
    broadcast(room, { ev: 'gone' }, ws);
    return {};
  },

  // Pairing: a short-lived channel between two devices, authenticated end to end by the
  // secret in the QR code. The relay only forwards opaque messages.
  async 'pair.join'(ws, msg) {
    if (!b64(msg.channel, 64)) throw new Error('bad channel');
    let p = pairings.get(msg.channel);
    if (!p) {
      p = { sockets: new Set(), expires: Date.now() + PAIR_TTL };
      pairings.set(msg.channel, p);
    }
    if (p.sockets.size >= 2) throw new Error('channel busy');
    p.sockets.add(ws);
    ws.pairings.add(msg.channel);
    for (const other of p.sockets) if (other !== ws) send(other, { ev: 'pair.peer', channel: msg.channel });
    return { peers: p.sockets.size - 1 };
  },

  async 'pair.send'(ws, msg) {
    const p = pairings.get(msg.channel);
    if (!p || !p.sockets.has(ws)) throw new Error('not in channel');
    if (typeof msg.data !== 'string' || msg.data.length > META_MAX) throw new Error('bad data');
    for (const other of p.sockets) if (other !== ws) send(other, { ev: 'pair', channel: msg.channel, data: msg.data });
    return {};
  },

  async 'pair.leave'(ws, msg) {
    pairings.get(msg.channel)?.sockets.delete(ws);
    ws.pairings.delete(msg.channel);
    return {};
  },
};

async function handle(ws, msg, binary) {
  const reply = { rid: msg.rid };
  try {
    if (!ws.rate()) throw new Error('rate limited');
    if (!PASSIVE_OPS.has(msg.op)) lastActivity = Date.now();
    let result;
    if (msg.op === 'chunk.put') {
      // a chunk of an item of the room, or of one sent through a file request
      const room = msg.drop !== undefined ? (await dropItem({ drop: msg.drop, id: msg.itemId })).room : requireRoom(ws);
      if (!binary || binary.length > CHUNK_MAX || !safeId(msg.itemId) || !Number.isInteger(msg.idx)) {
        throw new Error('bad chunk');
      }
      await checkRoom(binary.length, 'chunk');
      const have = await store.putChunk(room, msg.itemId, msg.idx, binary);
      broadcast(room, { ev: 'progress', id: msg.itemId, have, at: Date.now() });
      result = {};
    } else {
      const fn = handlers[msg.op];
      if (!fn) throw new Error('unknown op');
      result = await fn(ws, msg);
    }
    if (result?.$binary) {
      sendBinary(ws, { rid: msg.rid, ok: true }, result.$binary);
      return;
    }
    send(ws, { ...reply, ok: true, ...result });
  } catch (err) {
    const { message, why } = /^OOM\b|maxmemory/.test(err.message) ? relayFull() : err;
    send(ws, { ...reply, ok: false, error: message, ...(why ? { why } : {}) });
  }
}

function rateLimiter(perSecond, burst) {
  let tokens = burst;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

const server = createServer((req, res) => {
  serveStatic(req, res).catch(() => res.writeHead(500).end());
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: CHUNK_MAX + 4096 });

wss.on('connection', (ws, req) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const count = (perIp.get(ip) || 0) + 1;
  if (count > MAX_CONN_PER_IP) {
    ws.close(1013, 'too many connections');
    return;
  }
  perIp.set(ip, count);
  ws.room = null;
  ws.pairings = new Set();
  ws.rate = rateLimiter(200, 400);
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));

  ws.on('message', (data, isBinary) => {
    try {
      if (isBinary) {
        const len = data.readUInt32BE(0);
        const header = JSON.parse(data.subarray(4, 4 + len).toString());
        handle(ws, header, data.subarray(4 + len));
      } else {
        handle(ws, JSON.parse(data.toString()));
      }
    } catch {
      ws.close(1003, 'bad message');
    }
  });

  ws.on('close', () => {
    leaveRoom(ws);
    for (const channel of ws.pairings) pairings.get(channel)?.sockets.delete(ws);
    const n = (perIp.get(ip) || 1) - 1;
    if (n <= 0) perIp.delete(ip);
    else perIp.set(ip, n);
  });
});

// Heartbeat, and expiry of pairing channels.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const [channel, p] of pairings) if (p.expires < now || p.sockets.size === 0) pairings.delete(channel);
}, 30_000).unref();

server.listen(PORT, () => {
  log(
    `entrenous relay ${VERSION ?? '(no version)'} on :${PORT}`,
    `persist=${PERSIST}`,
    `redis maxmemory=${(maxmemory / 2 ** 20).toFixed(0)}MiB`,
    `max_storage=${MAX_STORAGE ? (MAX_STORAGE / 2 ** 20).toFixed(0) + 'MiB' : 'unlimited'}`,
    `max_ttl=${MAX_TTL}s`,
    `max_items=${MAX_ITEMS || 'unlimited'}`,
    `max_pins=${MAX_PINS || 'unlimited'}`,
    `max_group_storage=${MAX_GROUP_STORAGE ? (MAX_GROUP_STORAGE / 2 ** 20).toFixed(0) + 'MiB' : 'unlimited'}`,
  );
});

let stopping = false;
redisChild.on('exit', (code) => {
  if (stopping) return;
  log(`redis exited (${code}), stopping`);
  process.exit(1);
});

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log(`${signal}: stopping`);
  server.close();
  for (const ws of wss.clients) ws.close(1001, 'restarting');
  try {
    // With PERSIST, SHUTDOWN SAVE writes a final snapshot: nothing is lost on a planned restart.
    await redis.call('SHUTDOWN', PERSIST ? 'SAVE' : 'NOSAVE');
  } catch { /* the connection drops when redis exits */ }
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
