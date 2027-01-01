// Saving a large file: written where it goes as it arrives, never whole in memory (a 2 GB film
// does not fit in the memory of a 4 GB tablet).
import type { ByteSource } from '../core/folder.ts';
import { previewKind, type PreviewKind } from '../core/media.ts';
import type { FileSink } from '../platform/types.ts';
import { canStream } from './player.ts';

/** From this size on, a file is written as it arrives; below, saved (or shared) once complete. */
export const STREAM_FROM = 100 * 1024 * 1024;

/** Too large to be taken whole in memory: saved, not copied nor handed to another app. */
export const isLarge = (size = 0) => size >= STREAM_FROM;

/** What the player reads piece by piece (an MKV, a WebM or an AVI is not). */
const STREAMED = /\.(mp4|m4v|mov|mp3|m4a|wav|ogg|oga|opus|flac)$/i;
const STREAMED_MIME = /^(video\/(mp4|quicktime|x-m4v)|audio\/(mpeg|mp3|mp4|x-m4a|ogg|opus|flac|x-flac|wav|x-wav))\b/i;

/**
 * How a file opens in the app, or undefined: saved only. A large one opens only where it is
 * read piece by piece. `whole`: an image without a preview, which would be loaded itself.
 */
export function shownKind(f: { name?: string; mime?: string; size?: number; whole?: boolean }): PreviewKind | undefined {
  const kind = previewKind(f.name, f.mime);
  if (!kind || !isLarge(f.size)) return kind;
  if (kind === 'image') return f.whole ? undefined : kind;
  if (kind === 'video' || kind === 'audio') return canStream() && (STREAMED.test(f.name ?? '') || STREAMED_MIME.test(f.mime ?? '')) ? kind : undefined;
  return kind; // a PDF: the pages shown; a text: its start
}

/** Bytes read at once: a chunk of the item. */
const PIECE = 1024 * 1024;

/** The user stopped it in the browser's own downloads, which also tells a full disk. */
export class SaveCancelledError extends Error {
  constructor() {
    super('save cancelled');
  }
}

/** Writes all of `src` into `sink`, in order; a failure leaves no partial file behind. */
export async function writeTo(sink: FileSink, src: ByteSource, onBytes?: (done: number) => void): Promise<void> {
  try {
    for (let at = 0; at < src.size; at += PIECE) {
      const end = Math.min(src.size, at + PIECE);
      const data = await src.read(at, end);
      if (data.length !== end - at) throw new Error('size mismatch');
      await sink.write(data);
      onBytes?.(end);
    }
    await sink.close();
  } catch (err) {
    await sink.abort().catch(() => {});
    throw err;
  }
}
