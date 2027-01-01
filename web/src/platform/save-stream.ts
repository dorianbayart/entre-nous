// Browsers: a file written to the disk as it arrives (the app, and the page of a share link).
//  - Chrome, Edge on a computer: where to save is asked first, then the file is written there;
//  - elsewhere (Brave, Firefox, Chrome on Android): a download of the browser, whose bytes the
//    service worker passes on (public/app/sw.js): in Downloads, or where the browser asks;
//  - Safari has neither: undefined, the file is then saved once complete.
import { SaveCancelledError } from '../ui/file-save.ts';
import type { FileSink } from './types.ts';

const ua = navigator.userAgent;
const isMobile = /Android|iPhone|iPad|iPod/.test(ua);
const isSafari = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua);

/** A file named `name`, to be written piece by piece; null: cancelled; undefined: not possible here. */
export async function webSaveFile(name: string, size: number | undefined, mime: string): Promise<FileSink | null | undefined> {
  const picker = (window as any).showSaveFilePicker;
  if (picker && !isMobile) {
    try {
      return await pickedFile(await picker.call(window, { suggestedName: name, id: 'entrenous', startIn: 'downloads' }));
    } catch (err: any) {
      if (err?.name === 'AbortError') return null;
      // refused (the tap no longer counts, a name it does not take…): a download instead
    }
  }
  return isSafari ? undefined : browserDownload(name, size, mime);
}

async function pickedFile(handle: any): Promise<FileSink> {
  const w = await handle.createWritable();
  return {
    write: (data) => w.write(data),
    close: () => w.close(),
    async abort() {
      await w.abort();
      // the picker made an empty file
      if ((await handle.getFile()).size === 0) await handle.remove?.();
    },
  };
}

/** Streams can be handed to the service worker (not in older browsers). */
function transferable(): boolean {
  try {
    const r = new ReadableStream();
    structuredClone(r, { transfer: [r] as any });
    return true;
  } catch {
    return false;
  }
}

/** The app's service worker; the page of a share link has none until it saves a large file. */
async function worker(): Promise<ServiceWorker | null> {
  const reg = await navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' });
  const sw = reg.active ?? reg.waiting ?? reg.installing;
  if (!sw || sw.state === 'activated') return sw;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 5_000);
    sw.addEventListener('statechange', () => {
      if (sw.state !== 'activated') return;
      clearTimeout(timer);
      resolve(sw);
    });
  });
}

async function browserDownload(name: string, size: number | undefined, mime: string): Promise<FileSink | undefined> {
  if (!('serviceWorker' in navigator) || !transferable()) return undefined;
  const sw = await worker().catch(() => null);
  if (!sw) return undefined;
  const { port1: port, port2 } = new MessageChannel();
  const told = (what: string, ms: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ms);
      port.addEventListener('message', (e) => {
        if (e.data !== what) return;
        clearTimeout(timer);
        resolve(true);
      });
    });
  port.start();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  writer.closed.catch(() => {});
  const id = crypto.randomUUID();
  const ready = told('ready', 3_000);
  const started = told('started', 15_000);
  sw.postMessage({ type: 'save', id, name, size, mime, stream: readable }, [readable as any, port2]);
  const frame = document.createElement('iframe');
  let timer: any;
  const end = () => {
    clearInterval(timer);
    frame.remove();
    port.close();
  };
  const giveUp = () => {
    end();
    writer.abort().catch(() => {});
    return undefined;
  };
  if (!(await ready)) return giveUp(); // an older service worker
  frame.hidden = true;
  frame.src = '/app/save/' + id;
  document.body.append(frame);
  if (!(await started)) return giveUp();
  // a browser stops a service worker that receives nothing; a hidden page's timers are slowed
  // down, hence also at each write
  let pinged = Date.now();
  const ping = () => {
    if (Date.now() - pinged < 9_000) return;
    pinged = Date.now();
    sw.postMessage({ type: 'ping' });
  };
  timer = setInterval(ping, 10_000);
  const orCancelled = (p: Promise<void>) =>
    p.catch(() => {
      throw new SaveCancelledError();
    });
  return {
    shown: true,
    async write(data) {
      ping();
      await orCancelled(writer.ready);
      await orCancelled(writer.write(data));
    },
    async close() {
      await orCancelled(writer.close());
      end();
    },
    async abort() {
      await writer.abort().catch(() => {});
      end();
    },
  };
}
