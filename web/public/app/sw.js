// Service worker of Entre Nous. Android share target: "Share -> Entre Nous" posts files
// here; they are parked a few seconds in a cache that the page reads and empties at once.
// A large file being saved: the page passes its bytes, which become a download of the browser
// (written to the disk as they arrive, see src/platform/save-stream.ts).
// Everything else goes to the network (no offline cache: the app needs the relay anyway,
// and a fresh copy of the code is always used).
const SHARE_CACHE = 'entrenous-share';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

/** Files about to be saved, by id: { name, size, mime, stream, port }. */
const saves = new Map();

self.addEventListener('message', (event) => {
  // { type: 'ping' }: only keeps this worker running
  if (event.data?.type !== 'save') return;
  const { id } = event.data;
  saves.set(id, { ...event.data, port: event.ports[0] });
  setTimeout(() => saves.delete(id), 60_000); // never asked for
  event.ports[0].postMessage('ready');
});

function saveResponse({ name, size, mime, stream, port }) {
  // the name and the type come from another device: made safe for a header
  const safe = encodeURIComponent(name.toWellFormed?.() ?? name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  port.postMessage('started');
  return new Response(stream, {
    headers: {
      'Content-Type': /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${safe}`,
      'X-Content-Type-Options': 'nosniff',
      ...(size === undefined ? {} : { 'Content-Length': String(size) }),
    },
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/app/save/')) {
    const id = url.pathname.slice('/app/save/'.length);
    const save = saves.get(id);
    if (!save) return;
    saves.delete(id);
    event.respondWith(saveResponse(save));
    return;
  }
  if (event.request.method === 'POST' && url.pathname === '/app/share') {
    event.respondWith(receiveShare(event.request));
  }
});

async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open(SHARE_CACHE);
  let n = 0;
  for (const file of form.getAll('files')) {
    if (!(file instanceof File)) continue;
    await cache.put(
      `/__share/${Date.now()}-${n++}`,
      new Response(file, { headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name) } }),
    );
  }
  const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join('\n').trim();
  if (n === 0 && text) {
    await cache.put(`/__share/${Date.now()}-text`, new Response(text, { headers: { 'Content-Type': 'text/plain', 'X-Name': 'texte' } }));
  }
  return Response.redirect(new URL('/app/?share=1', self.location.origin).href, 303);
}
