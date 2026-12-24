// The commands. Each one: its help, its options, and what it does. Results go to stdout
// (plain, or JSON with --json); messages and progress go to stderr.
import { openAsBlob } from 'node:fs';
import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import { basename, extname, join as joinPath } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PinLimitError, type DropView, type Engine, type ItemView, type NoteView, type ShareView } from '../../web/src/core/engine.ts';
import { duration, storageSpace, t, tn } from '../../web/src/i18n/index.ts';
import { decodeStart, excerptOf, isText } from '../../web/src/core/media.ts';
import { SEARCH_TYPES, matches, type SearchType } from '../../web/src/core/search.ts';
import { SHARE_DEFAULT_TTL } from '../../web/src/core/share.ts';
import { DROP_DEFAULT_TTL, DROP_MESSAGE_MAX } from '../../web/src/core/drop.ts';
import { readClipboard, writeClipboard } from './clipboard.ts';
import { type Context, DEFAULT_RELAY, type GroupView, relayUrl } from './context.ts';
import { CliError, EXIT, usageError } from './errors.ts';
import { type CliKey, tr } from './i18n.ts';
import { serve } from './mcp.ts';
import { ago, fetchContent, findItem, itemJSON, safeName, saveBlob, saveFolder, summary, ticks } from './items.ts';
import { type PackFile, buildPack, isSystemFile } from '../../web/src/core/folder.ts';
import { confirm, err, errTTY, humanSize, oneLine, out, outTTY, parseDuration, print, Progress, qr, say, table } from './term.ts';

export interface Option {
  type: 'string' | 'boolean';
  short?: string;
  /** Name of its value in the help (translated by placeholders). */
  arg?: string;
  desc: CliKey;
  descVars?: Record<string, string>;
}

export interface Command {
  name: string;
  aliases?: string[];
  section: 'share' | 'links' | 'devices' | 'agents';
  /** Its arguments, as in the usage line (placeholders in capitals). */
  args: string;
  summary: CliKey;
  long?: CliKey;
  options: Record<string, Option>;
  examples: string[];
  /** Changes nothing (the MCP tells its clients: they may run it without asking). */
  readOnly?: boolean;
  /** May delete something that cannot be brought back (the MCP tells its clients). */
  destructive?: boolean;
  /** As an MCP tool (`entrenous mcp`): every command is one, the same, unless said here. */
  mcp?: {
    /** Not a tool (the MCP server itself). */
    skip?: boolean;
    /** Answers with its first line, and goes on in the background (an invitation waits for its device). */
    early?: boolean;
    /** Options left out: a tool call cannot wait for what the person must first be given. */
    hide?: string[];
    /** Options a tool call must give (a watch never ends by itself). */
    required?: string[];
    /** Added to its description. */
    note?: CliKey;
  };
  /** Resolves with the exit code (0 when nothing is returned). */
  run(ctx: Context, args: string[], o: Record<string, any>): Promise<number | void>;
}

// ------------------------------------------------------------------ shared bits

const json = (v: unknown) => print(JSON.stringify(v) + '\n');
/** A text on stdout, with a final line break on a terminal only (a pipe gets the exact text). */
const printText = (text: string) => print(outTTY && !text.endsWith('\n') ? text + '\n' : text);

const timeoutOpt: Option = { type: 'string', arg: 'DURATION', desc: 'opt.timeout' };
const outputOpt: Option = { type: 'string', short: 'o', arg: 'PATH', desc: 'opt.output' };
const forceOpt: Option = { type: 'boolean', short: 'f', desc: 'opt.force' };
const clipboardGetOpt: Option = { type: 'boolean', short: 'c', desc: 'opt.clipboardGet' };
const yesOpt: Option = { type: 'boolean', short: 'y', desc: 'opt.yes' };

function timeoutOf(o: Record<string, any>): number | undefined {
  if (o.timeout === undefined) return undefined;
  const ms = parseDuration(o.timeout);
  if (ms === null) throw usageError(tr('err.badDuration', { value: o.timeout }));
  return ms;
}

function needArgs(args: string[], min: number, max: number, usage: string) {
  if (args.length < min || args.length > max) throw usageError(tr('err.usage', { usage }));
}

/** Asks before something that cannot be undone: --yes, or a yes on the terminal. */
async function confirmed(question: string, yes: boolean) {
  if (yes) return;
  if (!process.stdin.isTTY) throw usageError(tr('err.needsYes'));
  if (!(await confirm(question))) throw new CliError(tr('err.notConfirmed'));
}

/** This CLI only goes through the relay: a "local network only" group is out of its reach. */
function relayed(group: GroupView) {
  if (group.localOnly) throw new CliError(tr('err.localOnly', { group: group.name }));
}

/**
 * Rejects with `error` (by default, the timeout error) after `ms`; never without `ms`. Once the
 * race it is in is won by something else, it no longer matters: its rejection is handled.
 */
function deadline(ms: number | undefined, error = () => new CliError(tr('err.timeout'), EXIT.timeout)): Promise<never> {
  const p = new Promise<never>((_, reject) => {
    if (ms !== undefined) setTimeout(() => reject(error()), ms).unref();
  });
  p.catch(() => {});
  return p;
}

/** Resolves once `cond()` holds, checked at each change of the engine; false after `ms`. */
function changed(engine: Engine, cond: () => boolean, ms: number): Promise<boolean> {
  if (cond()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, ms);
    const off = engine.on((e) => {
      if (e.type !== 'change' || !cond()) return;
      clearTimeout(timer);
      off();
      resolve(true);
    });
  });
}

const ttlOpt = (desc: CliKey): Option => ({ type: 'string', arg: 'DURATION', desc });

/** --ttl: at least a minute, at most what the group's relay keeps (`fallback` without it). */
function ttlOf(o: Record<string, any>, group: GroupView, fallback: number): number {
  if (o.ttl === undefined) return Math.min(fallback, group.maxTtl);
  const ms = parseDuration(o.ttl);
  if (ms === null) throw usageError(tr('err.badDuration', { value: o.ttl }));
  const s = Math.round(ms / 1000);
  if (s < 60 || s > group.maxTtl) throw usageError(tr('err.badTtl', { value: o.ttl, max: duration(group.maxTtl * 1000) }));
  return s;
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A device of the group, by its name or the beginning of its id (case and accents ignored). */
function findMember(group: GroupView, ref: string) {
  const q = norm(ref);
  const exact = group.members.filter((m) => m.id === ref || norm(m.name) === q);
  const found = exact.length ? exact : group.members.filter((m) => m.id.startsWith(ref) || norm(m.name).startsWith(q));
  if (found.length === 1) return found[0];
  const names = group.members.map((m) => `“${m.name}”`).join(', ');
  if (!found.length) throw usageError(tr('err.unknownDevice', { device: ref, group: group.name, devices: names }));
  throw usageError(tr('err.ambiguousDevice', { device: ref, devices: found.map((m) => `“${m.name}” (${m.id.slice(0, 6)})`).join(', ') }));
}

/** A link of the list (share link or file request), by its address or the beginning of its id. */
function findLink<T extends { id: string; url: string }>(list: T[], ref: string, group: GroupView, kind: 'share' | 'request'): T {
  const found = list.filter((x) => x.url === ref || x.id.startsWith(ref));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw usageError(tr('err.ambiguousItem', { item: ref }));
  throw new CliError(tr(kind === 'share' ? 'err.noSuchShare' : 'err.noSuchRequest', { ref, group: group.name }), EXIT.notFound);
}

/** The JSON of a share link: the item it gives, its address, its expiry. */
function shareJSON(s: ShareView, item?: ItemView) {
  const name = item?.name ?? s.name;
  return {
    id: s.id,
    url: s.url,
    item: s.itemId,
    kind: s.kind,
    ...(name ? { name } : {}),
    ...(item?.size !== undefined && item.kind !== 'text' ? { size: item.size } : {}),
    createdAt: new Date(s.createdAt).toISOString(),
    expiresAt: new Date(s.expiresAt).toISOString(),
    ttl: s.ttl,
  };
}

/** The JSON of a file request: its address, its message, what came through it. */
function dropJSON(d: DropView) {
  return {
    id: d.id,
    url: d.url,
    ...(d.msg ? { message: d.msg } : {}),
    by: d.byName,
    mine: d.mine,
    createdAt: new Date(d.createdAt).toISOString(),
    expiresAt: new Date(d.expiresAt).toISOString(),
    ttl: d.ttl,
    received: d.received,
    bytes: d.bytes,
  };
}

/**
 * A link to an item of the group, valid `ttl` seconds. Its content must be complete on the
 * relay: an item just sent, or still being uploaded by its sender, is waited for.
 */
async function shareItem(ctx: Context, groupId: string, itemId: string, ttl: number): Promise<ShareView> {
  const engine = await ctx.engine();
  const item = (await ctx.view(groupId)).items.find((i) => i.id === itemId);
  if (item?.error || item?.local) throw new CliError(tr('err.cannotShare'));
  if (!(await changed(engine, () => engine.canShare(groupId, itemId), 60_000))) throw new CliError(tr('err.cannotShare'));
  return engine.createShare(groupId, itemId, ttl);
}

const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.heic': 'image/heic', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.bmp': 'image/bmp',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.gz': 'application/gzip', '.tar': 'application/x-tar',
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.html': 'text/html',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.markdown': 'text/markdown', '.log': 'text/plain', '.yaml': 'application/yaml', '.yml': 'application/yaml', '.xml': 'application/xml',
  '.wav': 'audio/wav', '.apk': 'application/vnd.android.package-archive', '.dmg': 'application/x-apple-diskimage',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.odt': 'application/vnd.oasis.opendocument.text',
};
// images the apps can show (not SVG: shown as a file, never rendered)
const IMAGE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/avif', 'image/bmp']);

async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** UTF-8 text without NUL: sent as a text; anything else as a file. */
function asText(bytes: Buffer): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Does what `get` does with an item: prints a text, saves a file. */
async function deliver(ctx: Context, group: GroupView, item: ItemView, o: Record<string, any>, position?: number) {
  const engine = await ctx.engine();
  if (item.kind === 'folder') {
    if (o.clipboard) throw new CliError(tr('err.textOnly'));
    // the folder recreated (or a ZIP on the standard output)
    const path = await saveFolder(engine, group.id, item, o.output, !!o.force);
    if (path === '-') return;
    if (ctx.g.json) await json(itemJSON(item, position, { path }));
    else await print(path + '\n');
    return;
  }
  if (o.clipboard) {
    if (item.kind !== 'text') throw new CliError(tr('err.textOnly'));
    const c = await fetchContent(engine, group.id, item);
    await writeClipboard(c.text ?? '');
    if (ctx.g.json) await json(itemJSON(item, position, { text: c.text, clipboard: true }));
    else say(err.green('✓ ') + t('toast.copied'));
    return;
  }
  const c = await fetchContent(engine, group.id, item);
  if (item.kind === 'text' && c.text !== undefined) {
    if (o.output && o.output !== '-') {
      const path = await saveBlob(new Blob([c.text]), `entrenous-${item.id.slice(0, 8)}.txt`, o.output, !!o.force);
      if (ctx.g.json) await json(itemJSON(item, position, { text: c.text, path }));
      else say(tr('msg.saved', { path }));
      return;
    }
    if (ctx.g.json) await json(itemJSON(item, position, { text: c.text }));
    else await printText(c.text);
    return;
  }
  const blob = c.blob!;
  if (o.output === '-') {
    await pipeline(Readable.fromWeb(blob.stream() as any), process.stdout, { end: false });
    return;
  }
  const path = await saveBlob(blob, safeName(c.name, 'entrenous-' + item.id.slice(0, 8)), o.output, !!o.force);
  if (ctx.g.json) await json(itemJSON(item, position, { path }));
  else await print(path + '\n');
}

// ------------------------------------------------------------------ share

const send: Command = {
  name: 'send',
  section: 'share',
  args: '[FILE…]',
  summary: 'cmd.send',
  long: 'cmd.send.long',
  options: {
    message: { type: 'string', short: 'm', arg: 'TEXT', desc: 'opt.send.message' },
    clipboard: { type: 'boolean', short: 'c', desc: 'opt.send.clipboard' },
    name: { type: 'string', arg: 'NAME', desc: 'opt.send.name' },
    share: { type: 'boolean', desc: 'opt.send.share' },
    ttl: ttlOpt('opt.send.ttl'),
  },
  examples: [
    'entrenous send report.pdf photo.jpg',
    'entrenous send ~/Photos/Vacances/',
    'entrenous send -m "https://example.com/build/42"',
    'git diff | entrenous send',
    'pg_dump app | gzip | entrenous send --name app.sql.gz',
    'entrenous send --clipboard',
    'entrenous send report.pdf --share --ttl 24h',
  ],
  async run(ctx, args, o) {
    if (o.ttl !== undefined && !o.share) throw usageError(tr('err.ttlNeedsShare'));
    // what to send, checked before connecting
    const files: { path: string; size: number; dir?: boolean }[] = [];
    for (const path of args) {
      const s = await stat(path).catch(() => null);
      if (!s) throw usageError(tr('err.noSuchFile', { path }));
      files.push({ path, size: s.size, dir: s.isDirectory() });
    }
    const texts: string[] = [];
    if (o.message !== undefined) texts.push(o.message);
    if (o.clipboard) {
      const text = await readClipboard();
      if (!text) throw new CliError(tr('err.clipboardEmpty'));
      texts.push(text);
    }
    let piped: { text: string } | { blob: Blob; name: string } | undefined;
    if (!files.length && !texts.length) {
      if (process.stdin.isTTY) throw usageError(tr('err.nothingToSend'));
      const bytes = await readStdin();
      if (!bytes.length) throw usageError(tr('err.nothingToSend'));
      const text = o.name === undefined ? asText(bytes) : null;
      piped = text !== null ? { text } : { blob: new Blob([new Uint8Array(bytes)], { type: MIME[extname(o.name ?? '').toLowerCase()] ?? 'application/octet-stream' }), name: o.name ?? 'stdin' };
    }

    const group = await ctx.group();
    relayed(group);
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    // checked before sending anything: the longest a link lives is the relay's
    const ttl = o.share ? ttlOf(o, await ctx.view(group.id), SHARE_DEFAULT_TTL) : 0;
    const sent: unknown[] = [];
    const done = async (id: string, what: string, extra: Record<string, unknown>) => {
      say(err.green('✓ ') + tr('msg.sent', { group: group.name, what }));
      if (!o.share) return void sent.push({ id, ...extra });
      const s = await shareItem(ctx, group.id, id, ttl);
      sent.push({ id, ...extra, share: { id: s.id, url: s.url, expiresAt: new Date(s.expiresAt).toISOString(), ttl: s.ttl } });
      if (!ctx.g.json) await print(s.url + '\n');
      say(err.dim(tr('msg.shareValid', { left: duration(s.expiresAt - Date.now()), id: s.id.slice(0, 8) })));
    };

    const sendBlob = async (blob: Blob, name: string) => {
      const mime = blob.type;
      const progress = new Progress(name);
      const off = engine.on((e) => {
        if (e.type !== 'change') return;
        const up = [...engine.transfers.values()].find((x) => x.direction === 'up' && x.groupId === group.id && !x.direct);
        if (up) progress.update(up.done, up.total, up.rate);
      });
      try {
        // a text file: its first characters, shown under its name in the apps (no image is
        // decoded here: no thumbnail, the apps show an icon)
        const extra = isText(name, mime) ? { excerpt: excerptOf(decodeStart(new Uint8Array(await blob.slice(0, 4096).arrayBuffer()), blob.size <= 4096)) || undefined } : {};
        const id = await engine.sendBlob(group.id, blob, name, IMAGE.has(mime) ? 'image' : 'file', extra);
        progress.end();
        await done(id, `${name} (${humanSize(blob.size)})`, { kind: IMAGE.has(mime) ? 'image' : 'file', name, size: blob.size });
      } finally {
        off();
        progress.end();
      }
    };

    for (const text of texts) {
      const id = await engine.sendText(group.id, text);
      await done(id, '“' + text.replace(/\s+/g, ' ').slice(0, 40) + (text.length > 40 ? '…' : '') + '”', { kind: 'text' });
    }
    if (piped && 'text' in piped) {
      const id = await engine.sendText(group.id, piped.text);
      await done(id, tr('msg.sentText') + ` (${humanSize(Buffer.byteLength(piped.text))})`, { kind: 'text' });
    } else if (piped) await sendBlob(piped.blob, piped.name);
    // a folder: one item, its files with their paths (system files left out)
    const sendFolder = async (root: string) => {
      const name = basename(root.replace(/[\\/]+$/, '')) || 'dossier';
      const pack: PackFile[] = [];
      const empty: string[] = [];
      const walk = async (dir: string, rel: string) => {
        const entries = await readdir(dir, { withFileTypes: true });
        if (!entries.length && rel) empty.push(rel);
        for (const e of entries) {
          const p = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) await walk(joinPath(dir, e.name), p);
          else if (e.isFile() && !isSystemFile(p)) {
            const full = joinPath(dir, e.name);
            const mime = MIME[extname(e.name).toLowerCase()];
            const blob = await openAsBlob(full, mime ? { type: mime } : {});
            const excerpt = isText(e.name, mime) ? excerptOf(decodeStart(new Uint8Array(await blob.slice(0, 4096).arrayBuffer()), blob.size <= 4096)) || undefined : undefined;
            pack.push({ path: p, size: blob.size, mime, src: blob, preview: excerpt ? { excerpt } : undefined });
          }
        }
      };
      await walk(root, '');
      const { source, summary } = buildPack(name, pack, empty);
      const progress = new Progress(name);
      const off = engine.on((e) => {
        if (e.type !== 'change') return;
        const up = [...engine.transfers.values()].find((x) => x.direction === 'up' && x.groupId === group.id && !x.direct);
        if (up) progress.update(up.done, up.total, up.rate);
      });
      try {
        const id = await engine.sendBlob(group.id, source, name, 'folder', { folder: summary });
        progress.end();
        await done(id, `${name}/ (${tn('folder.files', summary.files) + ', ' + humanSize(summary.bytes)})`, { kind: 'folder', name, files: summary.files, size: summary.bytes });
      } finally {
        off();
        progress.end();
      }
    };

    for (const f of files) {
      if (f.dir) {
        await sendFolder(f.path);
        continue;
      }
      const name = basename(f.path);
      const blob = await openAsBlob(f.path, { type: MIME[extname(name).toLowerCase()] ?? 'application/octet-stream' });
      await sendBlob(blob, name);
    }
    if (ctx.g.json) await json(sent.length === 1 ? sent[0] : sent);
  },
};

const get: Command = {
  name: 'get',
  readOnly: true,
  section: 'share',
  args: '[ITEM]',
  summary: 'cmd.get',
  long: 'cmd.get.long',
  options: { output: outputOpt, force: forceOpt, clipboard: clipboardGetOpt },
  examples: ['entrenous get', 'entrenous get 2 -o ~/Downloads/', 'entrenous get --clipboard', 'entrenous get -o - | tar x', 'entrenous get -o - > folder.zip', 'entrenous get --json'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous get [ITEM]');
    const group = await ctx.group();
    await ctx.connect(group.id);
    const view = await ctx.view(group.id);
    const item = findItem(view, args[0]);
    await deliver(ctx, view, item, o, view.items.indexOf(item) + 1);
  },
};

const list: Command = {
  name: 'list',
  readOnly: true,
  aliases: ['ls'],
  section: 'share',
  args: '',
  summary: 'cmd.list',
  long: 'cmd.list.long',
  options: {
    limit: { type: 'string', short: 'n', arg: 'N', desc: 'opt.list.limit' },
    search: { type: 'string', short: 's', arg: 'TEXT', desc: 'opt.list.search' },
    type: { type: 'string', short: 't', arg: 'TYPE', desc: 'opt.list.type' },
  },
  examples: ['entrenous list', 'entrenous list -n 3', 'entrenous list --search wifi', 'entrenous list --type image -n 1', "entrenous list --json | jq -r '.[0].text'"],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous list');
    let limit = Infinity;
    if (o.limit !== undefined) {
      limit = Number(o.limit);
      if (!Number.isInteger(limit) || limit < 0) throw usageError(tr('err.badNumber', { value: o.limit }));
    }
    const type = (o.type ?? '') as SearchType | '';
    if (type && !SEARCH_TYPES.includes(type)) throw usageError(tr('err.badType', { value: type, types: SEARCH_TYPES.join(', ') }));
    const query = (o.search ?? '') as string;
    const group = await ctx.group();
    await ctx.connect(group.id);
    // positions stay those of the whole history, by date: `get 3` is still the third item;
    // the pinned items come first, as in the apps
    const items = (await ctx.view(group.id)).items
      .map((it, i) => ({ it, position: i + 1 }))
      .filter(({ it }) => matches(it, query, type))
      .sort((a, b) => Number(!!b.it.pinned) - Number(!!a.it.pinned))
      .slice(0, limit);
    if (ctx.g.json) return void (await json(items.map(({ it, position }) => itemJSON(it, position))));
    if (!items.length) return say(tr(query || type ? 'msg.noMatch' : 'msg.noItem', { group: group.name }));
    const width = Math.max(20, (process.stdout.columns || 100) - 40);
    const rows = items.map(({ it, position }) => [
      out.bold(String(position)),
      it.mine ? out.dim(t('me')) : it.fromName,
      out.dim(ago(it.createdAt)) + ticks(it, out.green, out.dim),
      (it.pinned ? '📌 ' : '') + summary(it, width) + (it.pending ? out.dim(' · ' + t('left.sending')) : ''),
    ]);
    await print(table(rows));
  },
};

const wait: Command = {
  name: 'wait',
  readOnly: true,
  section: 'share',
  args: '',
  summary: 'cmd.wait',
  long: 'cmd.wait.long',
  options: {
    timeout: timeoutOpt,
    type: { type: 'string', arg: 'TYPE', desc: 'opt.wait.type' },
    from: { type: 'string', arg: 'DEVICE', desc: 'opt.wait.from' },
    note: { type: 'boolean', desc: 'opt.wait.note' },
    output: outputOpt,
    force: forceOpt,
    clipboard: clipboardGetOpt,
  },
  examples: [
    'entrenous wait',
    'entrenous wait --timeout 10m -o ~/Downloads/',
    'entrenous wait --type image --from Pixel -o ./captures/',
    'entrenous wait --note --timeout 1h',
  ],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous wait');
    const ms = timeoutOf(o);
    if (o.note && (o.type !== undefined || o.from !== undefined)) throw usageError(tr('err.noteFilter'));
    const type = (o.type ?? '') as SearchType | '';
    if (type && !SEARCH_TYPES.includes(type)) throw usageError(tr('err.badType', { value: type, types: SEARCH_TYPES.join(', ') }));
    const group = await ctx.group();
    relayed(group);
    const from = o.from !== undefined ? findMember(group, o.from).id : undefined;
    const wanted = (it: ItemView) => (!type || matches(it, '', type)) && (!from || it.from === from);
    const engine = await ctx.engine();
    // listening before connecting: an item arriving meanwhile is not missed
    let seen: ItemView | undefined;
    let wake = () => {};
    const off = engine.on((e) => {
      if (e.type === 'incoming' && e.groupId === group.id && !seen && wanted(e.item)) {
        seen = e.item;
        wake();
      } else if (e.type === 'change') wake();
    });
    const limit = deadline(ms); // one limit for connecting and waiting
    await Promise.race([ctx.connect(group.id), limit]);
    const noteKey = (n: NoteView | null) => (n ? `${n.at}:${n.by}` : '');
    const before = noteKey((await ctx.view(group.id)).note);
    say(err.dim(tr(o.note ? 'msg.waitingNote' : 'msg.waiting', { group: group.name })));
    const arrived = new Promise<void>((resolve) => {
      const check = async () => {
        if (o.note) {
          const n = (await ctx.view(group.id)).note;
          if (noteKey(n) !== before && !n?.mine) resolve();
        } else if (seen) resolve();
      };
      wake = () => void check();
      check();
    });
    await Promise.race([arrived, limit]);
    off();
    if (o.note) {
      const n = (await ctx.view(group.id)).note;
      if (ctx.g.json) return void (await json(n ? { text: n.text, by: n.byName, at: new Date(n.at).toISOString() } : { text: '' }));
      return void (await printText(n?.text ?? ''));
    }
    const view = await ctx.view(group.id);
    const item = view.items.find((i) => i.id === seen!.id) ?? seen!;
    await deliver(ctx, view, item, o, view.items.indexOf(item) + 1 || undefined);
  },
};

const ask: Command = {
  name: 'ask',
  section: 'share',
  args: 'QUESTION',
  summary: 'cmd.ask',
  long: 'cmd.ask.long',
  options: { timeout: timeoutOpt, from: { type: 'string', arg: 'DEVICE', desc: 'opt.ask.from' } },
  examples: ['entrenous ask "Deploy to production? yes/no" --timeout 30m', 'entrenous ask "Wi-Fi code?" --from Pixel --json'],
  async run(ctx, args, o) {
    needArgs(args, 1, 1, 'entrenous ask QUESTION');
    const ms = timeoutOf(o);
    const group = await ctx.group();
    relayed(group);
    const from = o.from !== undefined ? findMember(group, o.from).id : undefined;
    const engine = await ctx.engine();
    // listening before the question leaves: an answer, even quick, is not missed
    let question: string | undefined;
    let answer: ItemView | undefined;
    let wake = () => {};
    const off = engine.on((e) => {
      if (e.type !== 'incoming' || e.groupId !== group.id || !question || answer) return;
      const it = e.item;
      if (it.kind !== 'text' || it.drop || (from && it.from !== from)) return;
      answer = it;
      wake();
    });
    const limit = deadline(ms); // one limit for connecting, asking and waiting
    try {
      await Promise.race([ctx.connect(group.id), limit]);
      question = await Promise.race([engine.sendText(group.id, args[0]), limit]);
      say(err.dim(tr('msg.asked', { group: group.name })));
      await Promise.race([new Promise<void>((resolve) => (answer ? resolve() : (wake = resolve))), limit]);
    } finally {
      off();
    }
    const view = await ctx.view(group.id);
    const item = view.items.find((i) => i.id === answer!.id) ?? answer!;
    const c = await fetchContent(engine, group.id, item);
    if (ctx.g.json) return void (await json(itemJSON(item, view.items.indexOf(item) + 1 || undefined, { text: c.text, question })));
    await printText(c.text ?? '');
  },
};

const watch: Command = {
  name: 'watch',
  readOnly: true,
  mcp: { required: ['timeout'] },
  section: 'share',
  args: '',
  summary: 'cmd.watch',
  long: 'cmd.watch.long',
  options: { output: { type: 'string', short: 'o', arg: 'FOLDER', desc: 'opt.watch.output' }, timeout: { type: 'string', arg: 'DURATION', desc: 'opt.watch.timeout' } },
  examples: ['entrenous watch', 'entrenous watch -o ~/Downloads/entrenous/', 'entrenous watch --timeout 10m --json', 'entrenous watch --json | jq --unbuffered -r .text'],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous watch');
    const ms = timeoutOf(o);
    const group = await ctx.group();
    relayed(group);
    const engine = await ctx.engine();
    if (o.output) {
      const s = await stat(o.output).catch(() => null);
      if (!s?.isDirectory()) throw usageError(tr('err.noSuchFile', { path: o.output }));
    }
    // one item after the other, in their order of arrival
    let queue = Promise.resolve();
    engine.on((e) => {
      if (e.type !== 'incoming' || e.groupId !== group.id) return;
      const item = e.item;
      queue = queue.then(async () => {
        let path: string | undefined;
        if (o.output && item.kind !== 'text') {
          try {
            if (item.kind === 'folder') path = await saveFolder(engine, group.id, item, o.output, false);
            else {
              const c = await fetchContent(engine, group.id, item);
              path = await saveBlob(c.blob!, safeName(c.name, 'entrenous-' + item.id.slice(0, 8)), o.output + '/', false);
            }
          } catch (e: any) {
            say(err.red('✗ ') + (item.name ?? '') + ': ' + (e.message ?? e));
          }
        }
        if (ctx.g.json) return json(itemJSON(item, undefined, path ? { path } : {}));
        const head = out.dim(`${new Date().toLocaleTimeString()} ${item.fromName}:`);
        const body = item.text !== undefined ? item.text : path ? path : `${summary(item)}  ${out.dim(tr('msg.getIt', { id: item.id.slice(0, 8) }))}`;
        return print(`${head} ${body}\n`);
      });
    });
    await ctx.connect(group.id);
    say(err.dim(tr('msg.watching', { group: group.name })));
    // until Ctrl-C, or the end of --timeout: a normal end either way
    await new Promise<void>((resolve) => ms !== undefined && setTimeout(resolve, ms));
    await queue; // what arrived is printed (and saved) before the end
  },
};

const NOTE_MAX = 60_000; // characters, as in the apps

const note: Command = {
  name: 'note',
  section: 'share',
  args: '[TEXT | -]',
  summary: 'cmd.note',
  long: 'cmd.note.long',
  options: { clear: { type: 'boolean', desc: 'opt.note.clear' } },
  examples: ['entrenous note', 'entrenous note "Wi-Fi: hunter2"', 'cat todo.md | entrenous note -', 'entrenous note --clear'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous note [TEXT | -]');
    const group = await ctx.group();
    const engine = await ctx.engine();
    let text: string | undefined = o.clear ? '' : args[0];
    if (text === '-') text = (await readStdin()).toString('utf8').replace(/\n$/, '');
    if (text !== undefined && text.length > NOTE_MAX) throw usageError(tr('err.noteTooLong', { n: text.length, max: NOTE_MAX }));
    await ctx.connect(group.id);
    if (text === undefined) {
      const n = (await ctx.view(group.id)).note;
      if (ctx.g.json) return void (await json(n ? { text: n.text, by: n.byName, at: new Date(n.at).toISOString(), expiresAt: new Date(n.expiresAt).toISOString() } : null));
      if (!n?.text) return say(tr('msg.noNote', { group: group.name }));
      return void (await printText(n.text));
    }
    engine.setNote(group.id, text);
    await engine.noteSent(group.id);
    say(err.green('✓ ') + tr(text ? 'msg.noteSet' : 'msg.noteCleared', { group: group.name }));
  },
};

const rmCmd: Command = {
  name: 'rm',
  destructive: true,
  aliases: ['delete'],
  section: 'share',
  args: 'ITEM… | --all',
  summary: 'cmd.rm',
  long: 'cmd.rm.long',
  options: { all: { type: 'boolean', desc: 'opt.rm.all' }, yes: yesOpt },
  examples: ['entrenous rm 1', 'entrenous rm 2 3', 'entrenous rm --all --yes'],
  async run(ctx, args, o) {
    if (!o.all && !args.length) throw usageError(tr('err.usage', { usage: 'entrenous rm ITEM… | --all' }));
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    if (o.all) {
      await confirmed(tr('msg.confirmClear', { group: group.name }), !!o.yes);
      await engine.clearAll(group.id);
      return say(err.green('✓ ') + tr('msg.cleared', { group: group.name }));
    }
    const view = await ctx.view(group.id);
    const items = args.map((ref) => findItem(view, ref)); // all found before deleting any
    for (const item of new Set(items)) await engine.deleteItem(group.id, item.id);
    if (ctx.g.json) await json(items.map((i) => i.id));
    say(err.green('✓ ') + tr('msg.deleted', { n: items.map((i) => summary(i, 30)).join(', ') }));
  },
};

/** pin and unpin: the same items, on every device. An old item goes once unpinned: asked first. */
function pinCommand(on: boolean): Command {
  const name = on ? 'pin' : 'unpin';
  return {
    name,
    ...(on ? {} : { destructive: true }), // an old item goes once unpinned
    section: 'share',
    args: 'ITEM…',
    summary: on ? 'cmd.pin' : 'cmd.unpin',
    long: on ? 'cmd.pin.long' : 'cmd.unpin.long',
    options: on ? {} : { yes: yesOpt },
    examples: on ? ['entrenous pin 3', 'entrenous pin 3fa2'] : ['entrenous unpin 1', 'entrenous unpin 2 --yes'],
    async run(ctx, args, o) {
      if (!args.length) throw usageError(tr('err.usage', { usage: `entrenous ${name} ITEM…` }));
      const group = await ctx.group();
      const engine = await ctx.engine();
      await ctx.connect(group.id);
      const view = await ctx.view(group.id);
      const items = [...new Set(args.map((ref) => findItem(view, ref)))]; // all found before changing any
      const goes = on ? [] : items.filter((i) => engine.unpinDeletes(group.id, i.id));
      if (goes.length) {
        await confirmed(tr('msg.confirmUnpin', { group: group.name, n: goes.map((i) => summary(i, 30)).join(', ') }), !!o.yes);
      }
      // all of them or none: the relay's limit is checked before changing any
      if (on && items.filter((i) => !i.pinned).length > engine.pinsLeft(group.id)) throw new CliError(new PinLimitError(view.maxPins).message);
      for (const item of items) await engine.pin(group.id, item.id, on);
      if (ctx.g.json) await json(items.map((i) => i.id));
      say(err.green('✓ ') + tr(on ? 'msg.pinned' : 'msg.unpinned', { n: items.map((i) => summary(i, 30)).join(', ') }));
    },
  };
}

// ------------------------------------------------------------------ links

const share: Command = {
  name: 'share',
  section: 'links',
  args: '[ITEM]',
  summary: 'cmd.share',
  long: 'cmd.share.long',
  options: { ttl: ttlOpt('opt.share.ttl') },
  examples: ['entrenous share', 'entrenous share 2 --ttl 10m', 'entrenous send report.pdf --share --ttl 24h', 'entrenous share --json'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous share [ITEM]');
    const group = await ctx.group();
    relayed(group);
    await ctx.connect(group.id);
    const view = await ctx.view(group.id);
    const item = findItem(view, args[0]);
    const s = await shareItem(ctx, group.id, item.id, ttlOf(o, view, SHARE_DEFAULT_TTL));
    if (ctx.g.json) return void (await json(shareJSON(s, item)));
    await print(s.url + '\n');
    say(err.dim(tr('msg.shareValid', { left: duration(s.expiresAt - Date.now()), id: s.id.slice(0, 8) })));
  },
};

const shares: Command = {
  name: 'shares',
  readOnly: true,
  section: 'links',
  args: '',
  summary: 'cmd.shares',
  long: 'cmd.shares.long',
  options: {},
  examples: ['entrenous shares', 'entrenous shares --json'],
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous shares');
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    const view = await ctx.view(group.id);
    const list = engine.shares(group.id).map((s) => ({ s, item: view.items.find((i) => i.id === s.itemId) }));
    if (ctx.g.json) return void (await json(list.map(({ s, item }) => shareJSON(s, item))));
    if (!list.length) return say(tr('msg.noShare', { group: group.name }));
    const rows = list.map(({ s, item }) => [
      out.bold(s.id.slice(0, 8)),
      item ? summary(item, 30) : out.dim(tr('msg.itemGone')),
      out.dim(tr('msg.expires', { d: duration(s.expiresAt - Date.now()) })),
      s.url,
    ]);
    await print(table(rows));
  },
};

const unshare: Command = {
  name: 'unshare',
  destructive: true,
  section: 'links',
  args: 'LINK… | --all',
  summary: 'cmd.unshare',
  long: 'cmd.unshare.long',
  options: { all: { type: 'boolean', desc: 'opt.unshare.all' } },
  examples: ['entrenous unshare 3f2a', "entrenous unshare 'https://entrenous.0xdba.dev/s/#…'", 'entrenous unshare --all'],
  async run(ctx, args, o) {
    if (!o.all && !args.length) throw usageError(tr('err.usage', { usage: 'entrenous unshare LINK… | --all' }));
    const group = await ctx.group();
    const engine = await ctx.engine();
    const list = engine.shares(group.id);
    const gone = o.all ? list : [...new Set(args.map((ref) => findLink(list, ref, group, 'share')))]; // all found before deleting any
    if (gone.length) await ctx.connect(group.id);
    for (const s of gone) await engine.deleteShare(s.id);
    if (ctx.g.json) await json(gone.map((s) => s.id));
    say(err.green('✓ ') + tr('msg.unshared', { n: gone.length }));
  },
};

const request: Command = {
  name: 'request',
  mcp: { hide: ['wait', 'timeout', 'output', 'force'], note: 'mcp.request' },
  section: 'links',
  args: '[MESSAGE]',
  summary: 'cmd.request',
  long: 'cmd.request.long',
  options: {
    ttl: ttlOpt('opt.request.ttl'),
    wait: { type: 'boolean', short: 'w', desc: 'opt.request.wait' },
    timeout: timeoutOpt,
    output: outputOpt,
    force: forceOpt,
  },
  examples: ['entrenous request "Your holiday photos, please"', 'entrenous request --ttl 1h --wait -o ~/Downloads/', 'entrenous request --json'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous request [MESSAGE]');
    const msg = (args[0] ?? '').trim();
    if (msg.length > DROP_MESSAGE_MAX) throw usageError(tr('err.messageTooLong', { n: msg.length, max: DROP_MESSAGE_MAX }));
    if (!o.wait && (o.timeout !== undefined || o.output !== undefined || o.force)) throw usageError(tr('err.needsWait'));
    const ms = timeoutOf(o);
    const group = await ctx.group();
    relayed(group);
    const engine = await ctx.engine();
    // listening before the link exists: what comes through it is never missed
    let id: string | undefined;
    let got: ItemView | undefined;
    let wake = () => {};
    const off = engine.on((e) => {
      if (e.type !== 'incoming' || e.groupId !== group.id || got || !id || e.item.drop !== id) return;
      got = e.item;
      wake();
    });
    try {
      await ctx.connect(group.id);
      const d = await engine.createDrop(group.id, ttlOf(o, await ctx.view(group.id), DROP_DEFAULT_TTL), msg);
      id = d.id;
      if (ctx.g.json) await json(dropJSON(d));
      else {
        await print(d.url + '\n');
        say(err.dim(tr('msg.requestValid', { left: duration(d.expiresAt - Date.now()), id: d.id.slice(0, 8) })));
      }
      if (!o.wait) return;
      say(err.dim(tr('msg.waitingRequest')));
      // at the latest, until the link expires
      const limit = Math.min(ms ?? Infinity, d.expiresAt - Date.now());
      await Promise.race([new Promise<void>((resolve) => (got ? resolve() : (wake = resolve))), deadline(limit)]);
    } finally {
      off();
    }
    const view = await ctx.view(group.id);
    const item = view.items.find((i) => i.id === got!.id) ?? got!;
    await deliver(ctx, view, item, o, view.items.indexOf(item) + 1 || undefined);
  },
};

const requests: Command = {
  name: 'requests',
  readOnly: true,
  section: 'links',
  args: '',
  summary: 'cmd.requests',
  long: 'cmd.requests.long',
  options: {},
  examples: ['entrenous requests', 'entrenous requests --json'],
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous requests');
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    const list = engine.drops(group.id);
    if (ctx.g.json) return void (await json(list.map(dropJSON)));
    if (!list.length) return say(tr('msg.noRequest', { group: group.name }));
    const rows = list.map((d) => [
      out.bold(d.id.slice(0, 8)),
      d.msg ? '“' + oneLine(d.msg, 30) + '”' : out.dim('—'),
      tr('msg.received', { n: d.received }),
      out.dim(tr('msg.expires', { d: duration(d.expiresAt - Date.now()) })),
      d.url,
    ]);
    await print(table(rows));
  },
};

const unrequest: Command = {
  name: 'unrequest',
  destructive: true,
  section: 'links',
  args: 'LINK… | --all',
  summary: 'cmd.unrequest',
  long: 'cmd.unrequest.long',
  options: { all: { type: 'boolean', desc: 'opt.unrequest.all' } },
  examples: ['entrenous unrequest 9c1e', 'entrenous unrequest --all'],
  async run(ctx, args, o) {
    if (!o.all && !args.length) throw usageError(tr('err.usage', { usage: 'entrenous unrequest LINK… | --all' }));
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    const list = engine.drops(group.id);
    const gone = o.all ? list : [...new Set(args.map((ref) => findLink(list, ref, group, 'request')))]; // all found before deleting any
    for (const d of gone) await engine.deleteDrop(group.id, d.id);
    if (ctx.g.json) await json(gone.map((d) => d.id));
    say(err.green('✓ ') + tr('msg.unrequested', { n: gone.length }));
  },
};

// ------------------------------------------------------------------ devices and groups

const join: Command = {
  name: 'join',
  section: 'devices',
  args: 'LINK',
  summary: 'cmd.join',
  long: 'cmd.join.long',
  options: { name: { type: 'string', arg: 'NAME', desc: 'opt.join.name' } },
  examples: ["entrenous join 'https://entrenous.0xdba.dev/app/#p=…'", "entrenous join --name build-server 'https://…/app/#p=…'"],
  async run(ctx, args, o) {
    needArgs(args, 1, 1, 'entrenous join LINK');
    const engine = await ctx.engine();
    if (o.name) await engine.renameDevice(o.name);
    let id: string;
    try {
      id = await engine.join(args[0]);
    } catch (e: any) {
      throw new CliError(t('err.pairFailed', { msg: e.message ?? e }), e.message === t('err.inviteExpired') ? EXIT.timeout : EXIT.error);
    }
    // connected once: the others learn its keys, and can send to it at once
    await ctx.connect(id);
    if (!(await ctx.defaultGroupId()) || engine.groups.length === 1) await ctx.setConfig({ group: id });
    const group = await ctx.view(id);
    if (ctx.g.json) await json({ id, name: group.name });
    say(err.green('✓ ') + tr('msg.joined', { group: group.name }));
  },
};

const invite: Command = {
  name: 'invite',
  mcp: { early: true, note: 'mcp.invite' },
  section: 'devices',
  args: '',
  summary: 'cmd.invite',
  long: 'cmd.invite.long',
  options: { 'no-qr': { type: 'boolean', desc: 'opt.invite.noQr' } },
  examples: ['entrenous invite', 'entrenous invite --group Work --no-qr'],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous invite');
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id); // the new member is published on the relay at once
    let joined: (name: string) => void = () => {};
    const done = new Promise<string>((resolve) => (joined = resolve));
    const inv = engine.invite(group.id, (name) => joined(name));
    try {
      if (ctx.g.json) await json({ url: inv.url, expiresAt: new Date(inv.expiresAt).toISOString() });
      else {
        if (errTTY && !o['no-qr']) process.stderr.write('\n' + qr(inv.url) + '\n');
        await print(inv.url + '\n');
        say(err.dim(tr('msg.inviteValid', { left: duration(inv.expiresAt - Date.now()) })));
      }
      const name = await Promise.race([done, deadline(inv.expiresAt - Date.now(), () => new CliError(tr('err.inviteExpired'), EXIT.timeout))]);
      if (ctx.g.json) await json({ joined: name });
      say(err.green('✓ ') + tr('msg.inviteJoined', { name, group: group.name }));
    } finally {
      inv.cancel();
    }
  },
};

const create: Command = {
  name: 'create',
  section: 'devices',
  args: '[NAME]',
  summary: 'cmd.create',
  long: 'cmd.create.long',
  options: { relay: { type: 'string', arg: 'URL', desc: 'opt.create.relay', descVars: { relay: DEFAULT_RELAY } } },
  examples: ['entrenous create', 'entrenous create Work --relay https://relay.example.com'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous create [NAME]');
    const engine = await ctx.engine();
    const relay = o.relay ? relayUrl(o.relay) : undefined;
    // checked first: a group on a relay that cannot be reached is of no use
    const target = relay ?? relayUrl(process.env.ENTRENOUS_RELAY || DEFAULT_RELAY);
    const up = await fetch(target + '/healthz', { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false);
    if (!up) throw new CliError(tr('err.unreachable', { relay: target }), EXIT.unreachable);
    const id = await engine.createGroup(args[0] || t('group.default'), relay);
    await ctx.connect(id);
    if (!(await ctx.defaultGroupId()) || engine.groups.length === 1) await ctx.setConfig({ group: id });
    const group = await ctx.view(id);
    if (ctx.g.json) await json({ id, name: group.name, relay: group.relay });
    say(err.green('✓ ') + tr('msg.created', { group: group.name }));
  },
};

const groups: Command = {
  name: 'groups',
  readOnly: true,
  section: 'devices',
  args: '',
  summary: 'cmd.groups',
  options: {},
  examples: ['entrenous groups', 'entrenous groups --json'],
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous groups');
    const engine = await ctx.engine();
    const def = await ctx.defaultGroupId();
    const all = engine.groups;
    const isDefault = (g: GroupView) => g.id === def || (all.length === 1 && !def);
    if (ctx.g.json) {
      return void (await json(all.map((g) => ({ id: g.id, name: g.name, relay: g.relay, default: isDefault(g), devices: g.members.map((m) => ({ id: m.id, name: m.name, platform: m.platform, me: m.me })) }))));
    }
    if (!all.length) return say(tr('err.noGroup'));
    const rows = all.map((g) => [
      isDefault(g) ? out.green('●') : ' ',
      out.bold(g.name),
      out.dim(g.id.slice(0, 8)),
      t(g.members.length < 2 ? 'devices.one' : 'devices.other', { n: g.members.length }),
      out.dim(g.relay),
    ]);
    await print(table(rows));
  },
};

/** The settings of a group, as `group` shows them. */
function groupJSON(g: GroupView) {
  return { id: g.id, name: g.name, relay: g.relay, ttl: g.ttl, maxTtl: g.maxTtl, maxItems: g.maxItems, maxItemsLimit: g.maxItemsLimit, maxPins: g.maxPins, localOnly: g.localOnly, devices: g.members.length };
}

const groupCmd: Command = {
  name: 'group',
  destructive: true, // a shorter retention, a smaller history: items deleted
  section: 'devices',
  args: '',
  summary: 'cmd.group',
  long: 'cmd.group.long',
  options: {
    name: { type: 'string', arg: 'NAME', desc: 'opt.group.name' },
    ttl: ttlOpt('opt.group.ttl'),
    'max-items': { type: 'string', arg: 'N', desc: 'opt.group.maxItems' },
  },
  examples: ['entrenous group', 'entrenous group --name Work', 'entrenous group --ttl 1h --max-items 5', 'entrenous -g Work group --json'],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous group');
    let max: number | undefined;
    if (o['max-items'] !== undefined) {
      max = Number(o['max-items']);
      if (!Number.isInteger(max) || max < 0) throw usageError(tr('err.badNumber', { value: o['max-items'] }));
    }
    const name = o.name?.trim();
    if (o.name !== undefined && !name) throw usageError(tr('err.emptyName'));
    const group = await ctx.group();
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    const before = await ctx.view(group.id);
    const ttl = o.ttl !== undefined ? ttlOf(o, before, 0) : undefined; // checked before changing anything
    if (max !== undefined && before.maxItemsLimit && (!max || max > before.maxItemsLimit)) {
      throw usageError(tr('err.badMaxItems', { value: o['max-items'], max: String(before.maxItemsLimit) }));
    }
    const changes: string[] = [];
    if (name !== undefined && name !== group.name) {
      await engine.renameGroup(group.id, name);
      changes.push(tr('msg.groupName', { name }));
    }
    if (ttl !== undefined) {
      await engine.setTtl(group.id, ttl);
      changes.push(tr('msg.groupTtl', { d: duration(ttl * 1000) }));
    }
    if (max !== undefined) {
      await engine.setMaxItems(group.id, max);
      // the items beyond the new size are deleted from here: before this command ends
      await changed(engine, () => !max || engine.groups.find((g) => g.id === group.id)!.items.filter((i) => !i.pinned).length <= max, 5000);
      changes.push(max ? tr(max < 2 ? 'msg.groupMax.one' : 'msg.groupMax.other', { n: max }) : tr('msg.groupUnlimited'));
    }
    const view = await ctx.view(group.id);
    if (ctx.g.json) return void (await json(groupJSON(view)));
    if (changes.length) return say(err.green('✓ ') + tr('msg.groupChanged', { group: view.name, what: changes.join(', ') }));
    const rows = [
      [out.dim(tr('msg.name')), out.bold(view.name)],
      [out.dim(tr('msg.relay')), view.relay],
      [out.dim(tr('msg.keep')), duration(view.ttl * 1000) + out.dim('  (' + tr('msg.atMost', { d: duration(view.maxTtl * 1000) }) + ')')],
      [out.dim(tr('msg.history')), view.maxItems ? tr(view.maxItems < 2 ? 'msg.items.one' : 'msg.items.other', { n: view.maxItems }) : tr('msg.unlimited')],
      [out.dim(tr('msg.members')), String(view.members.length)],
    ];
    if (view.localOnly) rows.push([out.dim(tr('msg.mode')), tr('msg.localOnly')]);
    await print(table(rows));
  },
};

const use: Command = {
  name: 'use',
  section: 'devices',
  args: 'GROUP',
  summary: 'cmd.use',
  options: {},
  examples: ['entrenous use Work'],
  async run(ctx, args) {
    needArgs(args, 1, 1, 'entrenous use GROUP');
    const group = await ctx.findGroup(args[0]);
    await ctx.setConfig({ group: group.id });
    say(err.green('✓ ') + tr('msg.default', { group: group.name }));
  },
};

const leave: Command = {
  name: 'leave',
  destructive: true,
  section: 'devices',
  args: '[GROUP]',
  summary: 'cmd.leave',
  long: 'cmd.leave.long',
  options: { yes: yesOpt },
  examples: ['entrenous leave Work'],
  async run(ctx, args, o) {
    needArgs(args, 0, 1, 'entrenous leave [GROUP]');
    const group = await ctx.group(args[0] ?? ctx.g.group);
    await confirmed(tr('msg.confirmLeave', { group: group.name }), !!o.yes);
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    await engine.removeMember(group.id, engine.device.id);
    if ((await ctx.defaultGroupId()) === group.id) await ctx.setConfig({ group: undefined });
    say(err.green('✓ ') + tr('msg.left', { group: group.name }));
  },
};

const devices: Command = {
  name: 'devices',
  readOnly: true,
  section: 'devices',
  args: '',
  summary: 'cmd.devices',
  options: {},
  examples: ['entrenous devices', 'entrenous devices --json'],
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous devices');
    const group = await ctx.group();
    await ctx.connect(group.id, 8000).catch(() => {}); // offline: the list all the same
    const view = await ctx.view(group.id);
    if (ctx.g.json) return void (await json(view.members.map((m) => ({ id: m.id, name: m.name, platform: m.platform, me: m.me, online: m.online }))));
    const rows = view.members.map((m) => [
      m.online ? out.green('●') : out.dim('○'),
      m.name + (m.me ? out.dim(' (' + tr('msg.you') + ')') : ''),
      out.dim(platformLabel(m.platform)),
      out.dim(m.id.slice(0, 8)),
    ]);
    await print(table(rows));
  },
};

const remove: Command = {
  name: 'remove',
  destructive: true,
  section: 'devices',
  args: 'DEVICE',
  summary: 'cmd.remove',
  long: 'cmd.remove.long',
  options: { yes: yesOpt },
  examples: ['entrenous remove Pixel', 'entrenous remove 2ux1g1 --yes'],
  async run(ctx, args, o) {
    needArgs(args, 1, 1, 'entrenous remove DEVICE');
    const group = await ctx.group();
    const m = findMember(group, args[0]);
    if (m.me) throw usageError(tr('err.removeSelf'));
    // left alone, this device keeps an empty group: the relay forgets its history
    const last = group.members.length <= 2;
    await confirmed(tr(last ? 'msg.confirmRemoveLast' : 'msg.confirmRemove', { name: m.name, group: group.name }), !!o.yes);
    const engine = await ctx.engine();
    await ctx.connect(group.id);
    await engine.removeMember(group.id, m.id);
    if (ctx.g.json) await json({ id: m.id, name: m.name });
    say(err.green('✓ ') + tr('msg.removed', { name: m.name, group: group.name }));
  },
};

const status: Command = {
  name: 'status',
  readOnly: true,
  aliases: ['info'],
  section: 'devices',
  args: '',
  summary: 'cmd.status',
  options: {},
  examples: ['entrenous status', 'entrenous status --json'],
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous status');
    const engine = await ctx.engine();
    const def = await ctx.defaultGroupId();
    // every group at once; one that cannot be reached shows offline
    await Promise.all(engine.groups.map((g) => ctx.connect(g.id, 8000).catch(() => {})));
    const all = engine.groups;
    if (ctx.g.json) {
      return void (await json({
        device: { id: engine.device.id, name: engine.device.name, platform: engine.device.platform },
        home: ctx.g.home,
        version: __VERSION__,
        groups: all.map((g) => ({
          id: g.id,
          name: g.name,
          relay: g.relay,
          default: g.id === def || (all.length === 1 && !def),
          connected: g.status === 'online',
          ttl: g.ttl,
          maxItems: g.maxItems,
          localOnly: g.localOnly,
          storage: g.storage,
          devices: g.members.map((m) => ({ id: m.id, name: m.name, platform: m.platform, me: m.me, online: m.online })),
        })),
      }));
    }
    let s = `${out.bold(tr('msg.device'))}  ${engine.device.name} ${out.dim('(' + engine.device.id.slice(0, 8) + ')')}\n`;
    s += `${out.bold(tr('msg.home'))}  ${out.dim(ctx.g.home)}\n`;
    if (!all.length) s += '\n' + tr('err.noGroup') + '\n';
    for (const g of all) {
      const dflt = g.id === def || (all.length === 1 && !def) ? out.green(' ● ' + tr('msg.default.mark')) : '';
      s += `\n${out.bold(g.name)}${dflt}  ${g.status === 'online' ? out.green(tr('msg.online')) : out.dim(tr('msg.offline'))}\n`;
      const rows = [
        [out.dim(tr('msg.relay')), g.relay],
        [out.dim(tr('msg.keep')), duration(g.ttl * 1000)],
      ];
      if (g.storage?.limit) rows.push([out.dim(tr('msg.space')), storageSpace(g.storage.used, g.storage.limit)]);
      s += table(rows).replace(/^(?=.)/gm, '  ');
      s += `  ${out.dim(tr('msg.members'))}\n`;
      s += table(
        g.members.map((m) => [
          m.online ? out.green('●') : out.dim('○'),
          m.name + (m.me ? out.dim(' (' + tr('msg.you') + ')') : ''),
          out.dim(platformLabel(m.platform)),
        ]),
      ).replace(/^(?=.)/gm, '    ');
    }
    await print(s);
  },
};

const PLATFORMS: Record<string, string> = { mac: 'Mac', linux: 'Linux', windows: 'Windows', android: 'Android', ios: 'iOS', cli: 'Terminal' };
const platformLabel = (p: string) => PLATFORMS[p] ?? t('device.browser');

const name: Command = {
  name: 'name',
  section: 'devices',
  args: 'NAME',
  summary: 'cmd.name',
  options: {},
  examples: ['entrenous name "build-server"'],
  async run(ctx, args) {
    needArgs(args, 1, 1, 'entrenous name NAME');
    const engine = await ctx.engine();
    // connected: the other devices see the new name at once
    await Promise.all(engine.groups.map((g) => ctx.connect(g.id, 8000).catch(() => {})));
    await engine.renameDevice(args[0]);
    say(err.green('✓ ') + tr('msg.renamed', { name: args[0] }));
  },
};

const reset: Command = {
  name: 'reset',
  destructive: true,
  section: 'devices',
  args: '',
  summary: 'cmd.reset',
  long: 'cmd.reset.long',
  options: { yes: yesOpt },
  examples: ['entrenous reset --yes'],
  async run(ctx, args, o) {
    needArgs(args, 0, 0, 'entrenous reset');
    await confirmed(tr('msg.confirmReset'), !!o.yes);
    const engine = await ctx.engine();
    await Promise.all(engine.groups.map((g) => ctx.connect(g.id, 8000).catch(() => {})));
    await engine.reset();
    await ctx.close();
    // only its own files: the folder may have been given by --home
    const home = ctx.g.home;
    for (const f of ['device.json', 'groups.json', 'config.json']) await rm(joinPath(home, f), { force: true });
    await rm(joinPath(home, 'groups'), { recursive: true, force: true });
    await rmdir(home).catch(() => {}); // if nothing else is in it
    say(err.green('✓ ') + tr('msg.reset'));
  },
};

const mcp: Command = {
  name: 'mcp',
  section: 'agents',
  args: '',
  summary: 'cmd.mcp',
  long: 'cmd.mcp.long',
  options: {},
  examples: ['claude mcp add entrenous -- entrenous mcp', 'entrenous --home ~/.entrenous-agent mcp'],
  mcp: { skip: true },
  async run(ctx, args) {
    needArgs(args, 0, 0, 'entrenous mcp');
    return serve(ctx, COMMANDS, __VERSION__);
  },
};

export const COMMANDS: Command[] = [
  send, get, list, wait, ask, watch, note, pinCommand(true), pinCommand(false), rmCmd,
  share, shares, unshare, request, requests, unrequest,
  join, invite, create, groups, groupCmd, use, devices, remove, leave, status, name, reset,
  mcp,
];
