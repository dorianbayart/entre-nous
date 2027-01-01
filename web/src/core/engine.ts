// The Entre Nous engine: identity, groups, relay connections, history, pairing, removal.
// UI-agnostic: the PWA and the Mac app both drive it.
import { b64, fromJSON, toJSON, unb64, utf8, fromUtf8 } from './bytes.ts';
import { CHUNK_SIZE, kdf, open, randomBytes, randomId, seal, signKeygen } from './crypto.ts';
import {
  type Device,
  type DropRecord,
  type GroupState,
  type LocalGroup,
  type Member,
  type Platform,
  type PrekeyBundle,
  autoMaxOf,
  currentPrekey,
  localOnlyOf,
  maintainPrekeys,
  maxItemsOf,
  memberOf,
  mergeState,
  newDevice,
  newGroup,
  openBundle,
  openState,
  roomKey,
  sameState,
  sealState,
  signedBundle,
} from './group.ts';
import {
  type Ack,
  type Header,
  type Pin,
  type NoteText,
  type Opened,
  type RelayItem,
  INLINE_TEXT_MAX,
  openAck,
  openNote,
  openPin,
  sealAck,
  sealPin,
  sealNote,
  openContentChunk,
  openItem,
  sealContentChunk,
  sealItem,
  sealedSize,
  verifyItem,
} from './items.ts';
import { EXCERPT_MAX } from './media.ts';
import { PUBLIC_RELAY, RelayConnection, type RelayEvent } from './relay.ts';
import { type LinkFactory, Peers } from './peers.ts';
import type { KV } from './storage.ts';
import { humanSize, t, tn } from '../i18n/index.ts';
import { ChunkReader, type ContentReader, type ReaderOptions } from './reader.ts';
import { SHARE_DEFAULT_TTL, ShareGoneError, newShare, shareUrl } from './share.ts';
import { DROP_DEFAULT_TTL, DROP_MESSAGE_MAX, DropGoneError, newDrop, openDropItem, sealDropInfo, dropUrl } from './drop.ts';
import { type ByteSource, type FolderSummary, readSource } from './folder.ts';

export type { ContentReader, ReaderOptions };

export interface Host {
  kv: KV;
  platform: Platform;
  defaultName: string;
  defaultRelay: string;
  /** Direct links between devices on the same network (WebRTC), when the platform has them. */
  links?: LinkFactory;
}

export interface ItemView {
  id: string;
  from: string;
  fromName: string;
  mine: boolean;
  createdAt: number;
  expiresAt: number;
  kind: Header['kind'];
  text?: string;
  name?: string;
  mime?: string;
  size?: number;
  thumb?: string;
  /** Made by the sender: pixels of an image or a video, length of a video or a song, pages of a PDF, start of a text. */
  w?: number;
  h?: number;
  duration?: number;
  pages?: number;
  excerpt?: string;
  /** A folder: how many files and folders it holds (`size`: its files, all together). */
  files?: number;
  dirs?: number;
  chunks: number;
  /** Local item whose sender is not reachable now: nothing to copy or save. */
  unavailable?: boolean;
  /** Local item sent from here, the group no longer local only: can go to the relay. */
  canPublish?: boolean;
  /** Still being uploaded by its sender: `have` of `chunks` received, the last at `progressAt`. */
  pending?: boolean;
  have?: number;
  progressAt?: number;
  /** Being uploaded: speed of the upload, bytes per second. */
  rate?: number;
  /** Content only served directly by its sender, on the same network (local mode). */
  local?: boolean;
  /** Sent in local mode: no preview came with it (the viewer shows the content itself). */
  previewless?: boolean;
  /** Which of its recipients have it, and which have read it (the same on every device). */
  receipts?: Receipts;
  /** Kept on top of the history, on every device of the group (it still expires). */
  pinned?: boolean;
  /** Sent through a file request of the group (its id), by someone outside the group. */
  drop?: string;
  /** The name that person gave, if any. */
  by?: string;
  error?: string;
}

/** Receipts of an item: its recipients (the devices it was sealed for, but its sender) still in the group. */
export interface Receipts {
  total: number;
  delivered: number;
  read: number;
  /** By name; times by each device's clock. `me`: this device. */
  devices: Array<{ id: string; name: string; me?: boolean; delivered?: number; read?: number }>;
}

/** Keeps the earliest time of each step known for `device`. */
function mergeAck(acks: Map<string, Ack>, device: string, a: Ack) {
  const cur = acks.get(device);
  if (!cur) return void acks.set(device, a);
  const r = cur.r && a.r ? Math.min(cur.r, a.r) : (cur.r ?? a.r);
  acks.set(device, r ? { d: Math.min(cur.d, a.d), r } : { d: Math.min(cur.d, a.d) });
}

/**
 * What the group gets: its settings, within what its relay allows (the free offer: 1 day,
 * 10 items). The settings stay as chosen: a relay that allows more gives them back.
 */
const ttlOf = (rt: Runtime) => Math.min(rt.g.state.ttl, rt.maxTtl);
const historyOf = (rt: Runtime) => {
  const max = maxItemsOf(rt.g.state);
  return rt.maxItems && (!max || max > rt.maxItems) ? rt.maxItems : max;
};

/** The item disappeared from the relay before its content was fully downloaded. */
export class ItemGoneError extends Error {
  constructor() {
    super(t('err.itemGone'));
    this.name = 'ItemGoneError';
  }
}

/** The item was deleted (here or on another device) while this device was sending it. */
export class SendCancelledError extends Error {
  constructor() {
    super(t('err.sendCancelled'));
    this.name = 'SendCancelledError';
  }
}

/** The group already has all the pinned items its relay allows (the free offer: 1). */
export class PinLimitError extends Error {
  constructor(max: number, free: boolean) {
    super(tn(free ? 'err.freePinLimit' : 'err.pinLimit', max));
    this.name = 'PinLimitError';
  }
}

/** A version of the apps and what it brings (CHANGELOG.md), in both languages. */
export interface ChangelogEntry {
  version: string;
  date: string;
  fr: string[];
  en: string[];
}

/** What the sender adds to a content: its preview (see `Header`), or a local text. */
export interface SendExtra {
  thumb?: string;
  w?: number;
  h?: number;
  duration?: number;
  pages?: number;
  excerpt?: string;
  text?: string;
  /** A folder: what it holds. */
  folder?: FolderSummary;
}

export interface Transfer {
  id: string;
  groupId: string;
  name: string;
  direction: 'up' | 'down';
  /** The item: once announced (upload), or the one being downloaded. */
  itemId?: string;
  /** Straight between two devices on the same network (download, or served from here). */
  direct?: boolean;
  /** The other device of a direct transfer. */
  peer?: string;
  /** Speed, bytes per second over the last seconds. */
  rate?: number;
  marks?: Array<[number, number]>;
  done: number;
  total: number;
  error?: string;
  /** Upload waiting for its turn (see UPLOAD_SLOTS). */
  queued?: boolean;
}

interface Entry {
  relay: RelayItem;
  opened?: Opened;
  view: ItemView;
  acks?: Map<string, Ack>; // receipts of the devices that can read it
  pin?: Pin; // pinned or not, the latest change
  note?: NoteText; // live note: latest text
  marks?: Array<[number, number]>; // being uploaded: (time, chunks received), for its speed
}

/** Counts `n` more chunks done at `at`, and updates the speed over the last 3 s. */
function track(t: { done?: number; rate?: number; marks?: Array<[number, number]> }, done: number, at = Date.now()) {
  t.done = done;
  const marks = (t.marks ??= []);
  marks.push([at, done]);
  while (marks.length > 2 && at - marks[0][0] > 3000) marks.shift();
  const [t0, d0] = marks[0];
  if (at - t0 >= 300) t.rate = ((done - d0) * CHUNK_SIZE * 1000) / (at - t0);
}

export interface NoteView {
  text: string;
  by: string;
  byName: string;
  mine: boolean;
  at: number;
  expiresAt: number;
}

interface Runtime {
  g: LocalGroup;
  conn: RelayConnection;
  items: Map<string, Entry>;
  /** Live note typed here and not yet acknowledged by the relay. */
  noteDraft?: string;
  noteSending: boolean;
  /** A key arrived while the note was being sent: check, once sent, that everyone can read it. */
  noteRecheck?: boolean;
  /** Relay events are handled one after the other, in their order of arrival: a handler that
   *  waits (refresh, state) must not let a later event (a note) land on items it then replaces. */
  events: Promise<void>;
  /** Connecting: the relay's events wait until its answer (the list of items) is applied, then
   *  they are replayed in order. `answered`: the answer has come (events after it are newer). */
  opening?: { answered: boolean; events: Array<{ e: RelayEvent; early: boolean }> };
  bundles: Map<string, PrekeyBundle>;
  online: Set<string>;
  maxTtl: number;
  /** Largest history the relay allows (the free offer: 10); 0 = unlimited. */
  maxItems: number;
  /** Pinned items the relay allows (the free offer: 1); 0 = unlimited. */
  maxPins: number;
  persist: boolean;
  /** Version of the relay (0.1.42); null: it does not say (built by hand, or older). */
  relayVersion?: string | null;
  /** Space for contents; `group`: the group's own (otherwise the relay's, shared by all). */
  storage?: { used: number; limit: number; group?: boolean };
  storageTimer?: ReturnType<typeof setTimeout>;
  /** Items being announced to the relay right now. */
  creating: number;
  ready: boolean;
  /** Direct links to the other devices (local mode). */
  peers?: Peers;
  /** Second relay connection, for chunks: short messages never wait behind megabytes. */
  bulk?: RelayConnection;
  /** Deleted here while being sent: the upload stops. */
  cancelled: Set<string>;
  /** Contents sent from here, served directly to devices on the same network. */
  outbox: Map<string, Outgoing>;
  /** Read here, the relay not told yet: told at the next connection. */
  unsentReads: Set<string>;
}

interface Outgoing {
  blob: Blob | ByteSource;
  key: Uint8Array;
  chunks: number;
  name: string;
  text?: string; // local text: its content, for this device's own history
}

/** A share link made by this device (only this device knows it). */
export interface ShareView {
  id: string;
  groupId: string;
  itemId: string;
  url: string;
  kind: Header['kind'];
  name?: string;
  /** A text: its start. */
  text?: string;
  mime?: string;
  size?: number;
  createdAt: number;
  expiresAt: number;
  /** Lifetime chosen last, in seconds. */
  ttl: number;
}

interface LocalShare extends ShareView {
  relay: string;
  secret: Uint8Array;
  /** Changes or deletes the link on the relay. */
  del: Uint8Array;
}

const SHARE_TEXT_MAX = 200;

/** A file request of the group (the same on every device of the group). */
export interface DropView {
  id: string;
  groupId: string;
  url: string;
  msg?: string;
  /** Lifetime chosen last, in seconds. */
  ttl: number;
  createdAt: number;
  expiresAt: number;
  by: string;
  byName: string;
  mine: boolean;
  /** What came through it so far (still in the history): items, bytes. */
  received: number;
  bytes: number;
}

export type EngineEvent =
  | { type: 'change' }
  | { type: 'incoming'; groupId: string; item: ItemView }
  | { type: 'presence'; groupId: string; joined: string[] }
  | { type: 'synced'; groupId: string }
  | { type: 'removed'; groupName: string }
  | { type: 'error'; message: string };

export interface Invite {
  url: string;
  expiresAt: number;
  cancel(): void;
}

const INVITE_TTL = 15 * 60 * 1000; // time to scan, or to carry the link to another computer
/** A download that follows an upload gives up when the sender sent nothing for that long;
 *  the item then shows as interrupted. */
export const UPLOAD_STALLED = 5 * 60 * 1000;
/** Chunks requested at once by a download (a direct link pipelines them). */
const DOWNLOAD_WORKERS = 3;
/** Upload back-pressure: bytes allowed to wait in the relay socket before the next chunk. */
const SEND_QUEUE_MAX = 256 * 1024;
/** Chunks uploaded at once, all files together: the others wait for their turn. */
const UPLOAD_SLOTS = 4;
/** The connection dropped or did not answer: tried again once it is back. */
const retryable = (err: any) => err?.message === 'disconnected' || err?.message === 'timeout' || err?.message === 'connection failed';

export class Engine {
  device!: Device;
  private runtimes = new Map<string, Runtime>();
  transfers = new Map<string, Transfer>();
  /** Latest version of the apps, as published on GitHub and reported by a relay (or null). */
  latest: string | null = null;
  private uploadSeq = 0;
  /** Upload slots left (UPLOAD_SLOTS), and the uploads waiting for one, in order. */
  private slotsFree = UPLOAD_SLOTS;
  private slotQueue: Array<() => void> = [];
  /** Contents being read (previews, a video playing): the connections stay up meanwhile. */
  private readers = new Set<ChunkReader>();
  private servedTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<(e: EngineEvent) => void>();
  /** Receipts on their way to the relay. */
  private ackSends = new Set<Promise<void>>();
  private running = false;
  /** Sent to the background during a transfer: disconnects once it is over. */
  private stopWhenIdle = false;
  /** Holds on the connection (`hold()`), counted like readers. */
  private holds = 0;
  private sweeper?: ReturnType<typeof setInterval>;
  /** The share links made here, until they expire or are deleted. */
  private shareList: LocalShare[] = [];
  /** The web app: the address its links use (where it is served from). */
  linkOrigin?: string;

  private constructor(private host: Host) {}

  static async load(host: Host): Promise<Engine> {
    const e = new Engine(host);
    let device = await host.kv.get<Device>('device');
    if (!device) {
      device = newDevice(host.defaultName, host.platform, signKeygen());
      await host.kv.set('device', device);
    }
    e.device = device;
    e.shareList = (await host.kv.get<LocalShare[]>('shares')) ?? [];
    const ids = (await host.kv.get<string[]>('groups')) ?? [];
    for (const id of ids) {
      const g = await host.kv.get<LocalGroup>('group:' + id);
      if (g) e.attach(g);
    }
    return e;
  }

  on(fn: (e: EngineEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: EngineEvent) {
    for (const fn of this.listeners) fn(e);
  }

  private changed() {
    this.emit({ type: 'change' });
  }

  // ------------------------------------------------------------ persistence

  private async saveIndex() {
    await this.host.kv.set('groups', [...this.runtimes.keys()]);
  }

  private async save(g: LocalGroup) {
    await this.host.kv.set('group:' + g.id, g);
  }

  // ------------------------------------------------------------ lifecycle

  /** Connects every group (app in the foreground), or only `only` (the command line). */
  start(only?: string) {
    this.running = true;
    this.stopWhenIdle = false;
    for (const rt of this.runtimes.values()) if (!only || rt.g.id === only) rt.conn.start().catch(() => {});
    if (!this.sweeper) {
      this.sweeper = setInterval(() => this.sweep(), 1000);
      (this.sweeper as any).unref?.();
    }
  }

  /** Removes expired items from the local history (the relay deletes them on its side). */
  private sweep() {
    const now = Date.now();
    let removed = false;
    for (const rt of this.runtimes.values()) {
      for (const [id, e] of rt.items) {
        if (e.relay.expiresAt <= now) {
          rt.items.delete(id);
          rt.outbox.delete(id);
          removed = true;
        }
      }
    }
    const shares = this.shareList.filter((s) => s.expiresAt > now);
    if (shares.length !== this.shareList.length) {
      this.shareList = shares;
      this.saveShares();
      removed = true;
    }
    if (removed) this.changed();
  }

  /** Checks every connection now (computer woke up, network back). */
  reconnect() {
    if (!this.running) return;
    for (const rt of this.runtimes.values()) rt.conn.kick();
  }

  /** App in the background: disconnects, but only once the transfers in progress are over. */
  background() {
    if (this.busy || this.readers.size || this.holds) this.stopWhenIdle = true;
    else this.stop();
  }

  /**
   * Keeps the connection, even in the background, until the returned function is called:
   * the next song opens its reader once the previous one is closed.
   */
  hold() {
    this.holds++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.holds--;
      this.stopIfIdle();
    };
  }

  /** Disconnects. */
  stop() {
    this.running = false;
    this.stopWhenIdle = false;
    clearInterval(this.sweeper);
    this.sweeper = undefined;
    for (const rt of this.runtimes.values()) {
      rt.conn.stop();
      rt.bulk?.stop();
      rt.peers?.closeAll();
      rt.online.clear();
    }
    this.changed();
  }

  get groups() {
    return [...this.runtimes.values()].map((rt) => this.groupView(rt));
  }

  groupView(rt: Runtime) {
    const s = rt.g.state;
    return {
      id: rt.g.id,
      name: s.name,
      relay: rt.g.relay,
      status: rt.conn.status,
      ttl: ttlOf(rt),
      maxTtl: rt.maxTtl,
      /** Largest history the relay allows; 0 = unlimited. */
      maxItemsLimit: rt.maxItems,
      /** Pinned items the relay allows; 0 = unlimited. */
      maxPins: rt.maxPins,
      persist: rt.persist,
      /** Undefined until connected; null when the relay does not say it. */
      relayVersion: rt.relayVersion,
      maxItems: historyOf(rt),
      autoMax: autoMaxOf(s),
      localOnly: localOnlyOf(s),
      storage: rt.storage ?? null,
      members: Object.values(s.members).map((m: Member) => ({
        id: m.id,
        name: m.name,
        platform: m.platform,
        me: m.id === this.device.id,
        online: m.id === this.device.id ? rt.conn.status === 'online' : rt.online.has(m.id),
      })),
      items: [...rt.items.values()]
        .map((i) => this.availability(rt, i))
        .filter((v) => v.kind !== 'note')
        .sort((a, b) => b.createdAt - a.createdAt),
      note: this.noteView(rt),
      shares: this.shares(rt.g.id),
      drops: this.dropViews(rt),
    };
  }

  private availability(rt: Runtime, e: Entry): ItemView {
    const v = this.reachability(rt, e);
    const receipts = this.receipts(rt, e);
    const pinned = !!e.pin?.p && !v.error;
    return receipts || pinned ? { ...v, ...(receipts ? { receipts } : {}), ...(pinned ? { pinned } : {}) } : v;
  }

  /** A local item can only be fetched from its sender, when it is reachable. */
  private reachability(rt: Runtime, e: Entry): ItemView {
    const v = e.view;
    if (!v.local) return v;
    if (v.mine) return rt.outbox.has(v.id) && !localOnlyOf(rt.g.state) ? { ...v, canPublish: true } : v;
    if (v.kind === 'text' && v.text !== undefined) return v; // already fetched
    const reachable = rt.online.has(v.from) && !!rt.peers?.reachable(v.from);
    return reachable ? v : { ...v, unavailable: true };
  }

  /**
   * The recipients of an item (the devices it was sealed for, but its sender), still in the
   * group, and their receipts: the same on every device, this one included even when it is
   * the only recipient.
   */
  private receipts(rt: Runtime, e: Entry): Receipts | undefined {
    if (!e.opened || e.view.error || e.view.kind === 'note') return;
    const members = rt.g.state.members;
    const me = this.device.id;
    const devices = Object.keys(e.opened.meta.env)
      .filter((id) => id !== e.relay.from && members[id])
      .map((id) => {
        const a = e.acks?.get(id);
        return {
          id,
          name: members[id].name,
          ...(id === me ? { me: true } : {}),
          ...(a ? { delivered: a.d } : {}),
          ...(a?.r ? { read: a.r } : {}),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!devices.length) return;
    return {
      total: devices.length,
      delivered: devices.filter((d) => d.delivered).length,
      read: devices.filter((d) => d.read).length,
      devices,
    };
  }

  /**
   * Tells the group that the item reached this device, or that it was read here (opened,
   * copied, saved by the person: not the automatic copy). Once per step.
   */
  private acknowledge(rt: Runtime, e: Entry, read = false) {
    const v = e.view;
    if (v.mine || !e.opened || v.error || v.kind === 'note' || v.drop) return;
    // still being uploaded: not delivered yet (but it can be read while it arrives)
    if (!read && !e.relay.complete && !e.relay.local) return;
    const me = this.device.id;
    const cur = e.acks?.get(me);
    if (cur && (cur.r || !read)) return;
    const now = Date.now();
    const ack: Ack = read ? { d: cur?.d ?? now, r: now } : { d: now };
    const acks = (e.acks ??= new Map());
    acks.set(me, ack);
    if (read) rt.unsentReads.add(v.id);
    const sending: Promise<void> = rt.conn
      .request('item.ack', { id: v.id, data: sealAck(e.opened.key, v.id, me, ack) })
      .then(
        () => void (read && rt.unsentReads.delete(v.id)),
        // sent again at the next connection (the relay's list lacks it); an older relay ignores it
        () => {
          if (acks.get(me) !== ack) return;
          if (cur) acks.set(me, cur);
          else acks.delete(me);
          this.changed();
        },
      )
      .finally(() => this.ackSends.delete(sending));
    this.ackSends.add(sending);
  }

  /** The person opened, copied or saved an item here: its sender is told. */
  markRead(groupId: string, itemId: string) {
    const rt = this.runtimes.get(groupId);
    const e = rt?.items.get(itemId);
    if (!rt || !e) return;
    this.acknowledge(rt, e, true);
    this.changed(); // this device's own tick, at once
  }

  /** Resolves once the receipts already sent are acknowledged by the relay (or failed). */
  async acksSent() {
    while (this.ackSends.size) await Promise.allSettled([...this.ackSends]);
  }

  /** Can be pinned: an item of the history this device can read. */
  private pinnable(e: Entry | undefined): e is Entry & { opened: Opened } {
    return !!e?.opened && !e.view.error && e.view.kind !== 'note';
  }

  /**
   * Pins an item, or unpins it, for every device of the group: shown at once, back as it was if
   * the relay does not take it. Unpinned, an old item may go at once (history size of the group).
   */
  async pin(groupId: string, itemId: string, on: boolean) {
    const rt = this.rt(groupId);
    const e = rt.items.get(itemId);
    if (!this.pinnable(e)) throw new Error('unknown item');
    const before = e.pin;
    if (!!before?.p === on) return;
    if (on && this.pinsLeft(groupId) < 1) throw this.pinLimitError(groupId);
    // after the change it replaces, even if this device's clock is behind
    const pin: Pin = { p: on, at: Math.max(Date.now(), (before?.at ?? 0) + 1) };
    e.pin = pin;
    this.changed();
    try {
      await rt.conn.request('item.pin', { id: itemId, data: sealPin(e.opened.key, itemId, pin) });
    } catch (err) {
      if (e.pin === pin) {
        if (before) e.pin = before;
        else delete e.pin;
        this.changed();
      }
      throw err;
    }
    this.keepHistorySize(rt);
  }

  /** The public relay's limits are those of the free version; any other relay sets its own. */
  pinLimitError(groupId: string) {
    const rt = this.rt(groupId);
    return new PinLimitError(rt.maxPins, rt.g.relay === PUBLIC_RELAY);
  }

  /** How many more items can be pinned in the group. */
  pinsLeft(groupId: string): number {
    const rt = this.rt(groupId);
    if (!rt.maxPins) return Infinity;
    return Math.max(0, rt.maxPins - [...rt.items.values()].filter((e) => this.pinnable(e) && e.pin?.p).length);
  }

  /** Unpinning this item would delete it at once: it is older than the items the group keeps. */
  unpinDeletes(groupId: string, itemId: string): boolean {
    const rt = this.runtimes.get(groupId);
    const e = rt?.items.get(itemId);
    if (!rt || !e?.pin?.p) return false;
    return this.overflow(rt, itemId).includes(itemId);
  }

  /**
   * The items beyond the history size of the group: the oldest unpinned ones. `unpinned`: as if
   * that item were not pinned. Only the items this device can read count: it knows whether they
   * are pinned (a device that reads fewer items never deletes one that another keeps).
   * `coming`: items about to be added.
   */
  private overflow(rt: Runtime, unpinned?: string, coming = 0): string[] {
    const max = historyOf(rt);
    if (!max) return [];
    return [...rt.items.values()]
      .filter((e) => this.pinnable(e) && !(e.pin?.p && e.view.id !== unpinned))
      .sort((a, b) => b.relay.createdAt - a.relay.createdAt)
      .slice(Math.max(0, max - coming))
      .map((e) => e.view.id);
  }

  /**
   * History size of the group: the oldest unpinned items go. Every device online does it, the
   * relay cannot (it does not know which items are pinned); deleting twice does no harm.
   */
  private keepHistorySize(rt: Runtime) {
    // also while connecting: called at the end of a (re)connection, the requests wait for it
    if (!rt.ready || rt.conn.status === 'offline') return;
    for (const id of this.overflow(rt)) this.deleteItem(rt.g.id, id).catch(() => {});
  }

  private rt(groupId: string): Runtime {
    const rt = this.runtimes.get(groupId);
    if (!rt) throw new Error('unknown group');
    return rt;
  }

  private attach(g: LocalGroup): Runtime {
    const rt: Runtime = {
      g,
      items: new Map(),
      bundles: new Map(),
      online: new Set(),
      maxTtl: 7 * 86400,
      maxItems: 0,
      maxPins: 0,
      creating: 0,
      persist: false,
      ready: false,
      noteSending: false,
      events: Promise.resolve(),
      outbox: new Map(),
      cancelled: new Set(),
      unsentReads: new Set(),
      conn: null as unknown as RelayConnection,
    };
    if (this.host.links) {
      rt.peers = new Peers({
        factory: this.host.links,
        signal: (to, msg) => this.sendSignal(rt, to, msg),
        serve: (id, idx, device) => this.serveChunk(rt, id, idx, device),
        onChange: () => this.changed(),
      });
    }
    rt.conn = new RelayConnection(
      g.relay,
      (c) => this.onOpen(rt, c),
      (e) => {
        if (rt.opening) rt.opening.events.push({ e, early: !rt.opening.answered });
        else this.queueEvent(rt, e);
      },
      () => this.changed(),
    );
    this.runtimes.set(g.id, rt);
    return rt;
  }

  private queueEvent(rt: Runtime, e: RelayEvent) {
    rt.events = rt.events
      // a runtime replaced meanwhile (rotation, group left) handles nothing more
      .then(() => (this.runtimes.get(rt.g.id) === rt ? this.onEvent(rt, e) : undefined))
      .catch((err) => {
        if (err.message !== 'disconnected') this.emit({ type: 'error', message: String(err.message ?? err) });
      });
  }

  private detach(groupId: string) {
    const rt = this.runtimes.get(groupId);
    if (!rt) return;
    rt.conn.stop();
    rt.bulk?.stop();
    rt.peers?.dispose();
    this.runtimes.delete(groupId);
  }

  /** The relay connection for chunks (opened when first needed). */
  private bulk(rt: Runtime): RelayConnection {
    if (!rt.bulk) {
      rt.bulk = new RelayConnection(
        rt.g.relay,
        async (c) => {
          await c.raw('hello', { roomKey: roomKey(rt.g), device: this.device.id, bulk: true });
        },
        () => {},
      );
    }
    if (!rt.bulk.isActive) rt.bulk.start().catch(() => {});
    return rt.bulk;
  }

  // ------------------------------------------------------------ direct links (local mode)

  /** Setup messages of a direct link: encrypted with the group key, bound to both devices. */
  private signalKey(rt: Runtime) {
    return kdf(rt.g.secret, 'signal');
  }

  private async sendSignal(rt: Runtime, to: string, msg: unknown) {
    const data = seal(this.signalKey(rt), utf8(JSON.stringify(msg)), utf8(this.device.id + '>' + to));
    await rt.conn.request('signal', { to, data: b64(data) });
  }

  private onSignal(rt: Runtime, from: string, data: string) {
    if (!rt.peers || !rt.g.state.members[from] || from === this.device.id) return;
    try {
      const plain = open(this.signalKey(rt), unb64(data), utf8(from + '>' + this.device.id));
      rt.peers.onSignal(from, JSON.parse(fromUtf8(plain)));
    } catch {
      /* not from our group */
    }
  }

  /** A sealed chunk of something sent from here, for a device on the same network. */
  private async serveChunk(rt: Runtime, itemId: string, idx: number, device: string) {
    const o = rt.outbox.get(itemId);
    if (!o || !(idx >= 0 && idx < o.chunks)) return null;
    const slice = await readSource(o.blob, idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
    const sealed = sealContentChunk(o.key, itemId, idx, o.chunks, slice);
    if (o.chunks > 1) this.servedChunk(rt, itemId, o, device);
    return sealed;
  }

  /** Progress of what another device downloads from here, shown like an upload. */
  private servedChunk(rt: Runtime, itemId: string, o: Outgoing, device: string) {
    const id = `direct:${itemId}:${device}`;
    let t = this.transfers.get(id);
    if (!t) {
      const peer = rt.g.state.members[device]?.name;
      t = { id, groupId: rt.g.id, name: o.name, direction: 'up', direct: true, peer, done: 0, total: o.chunks };
      this.transfers.set(id, t);
    }
    track(t, t.done + 1);
    clearTimeout(this.servedTimers.get(id));
    // over, or the other device stopped asking: the line goes
    const end = () => {
      this.servedTimers.delete(id);
      this.transfers.delete(id);
      this.changed();
      this.stopIfIdle();
    };
    this.servedTimers.set(id, setTimeout(end, t.done >= t.total ? 800 : 15_000));
    this.changed();
  }

  /** Local text received: fetched at once from its sender, then announced. */
  private fetchLocalText(rt: Runtime, id: string, announce: boolean) {
    this.content(rt.g.id, id)
      .then((c) => {
        const e = rt.items.get(id);
        if (!e || c.text === undefined) return;
        e.view = { ...e.view, text: c.text };
        // kept: copying it later needs no new transfer
        if (e.opened) e.opened = { ...e.opened, header: { ...e.opened.header, text: c.text } };
        this.changed();
        if (announce) this.emit({ type: 'incoming', groupId: rt.g.id, item: e.view });
      })
      .catch(() => {});
  }

  // ------------------------------------------------------------ groups

  /** Server of the groups created from now on (a group stays on the server it was made on). */
  setDefaultRelay(relay: string) {
    this.host.defaultRelay = relay;
  }

  async createGroup(name: string, relay = this.host.defaultRelay): Promise<string> {
    const g = newGroup(this.device, name, relay);
    maintainPrekeys(g);
    await this.save(g);
    const rt = this.attach(g);
    await this.saveIndex();
    if (this.running) rt.conn.start().catch(() => {});
    this.changed();
    return g.id;
  }

  async renameGroup(groupId: string, name: string) {
    const rt = this.rt(groupId);
    rt.g.state = { ...rt.g.state, name, nameAt: Date.now() };
    await this.pushState(rt);
  }

  async renameDevice(name: string) {
    this.device.name = name;
    await this.host.kv.set('device', this.device);
    for (const rt of this.runtimes.values()) {
      const me = rt.g.state.members[this.device.id];
      if (!me) continue;
      rt.g.state = {
        ...rt.g.state,
        members: { ...rt.g.state.members, [me.id]: { ...me, name, addedAt: Date.now() } },
      };
      await this.pushState(rt).catch(() => {});
    }
    this.changed();
  }

  /** Changes the relay retention. Shortening also applies to items already on the relay. */
  async setTtl(groupId: string, ttl: number) {
    const rt = this.rt(groupId);
    if (ttl > rt.maxTtl) throw new Error('beyond the relay limit');
    const shorter = ttl < ttlOf(rt);
    rt.g.state = { ...rt.g.state, ttl, ttlAt: Date.now() };
    await this.pushState(rt);
    if (shorter) await rt.conn.request('items.shorten', { ttl });
    this.syncDrops(rt);
  }

  /** History size of the group (0 = unlimited); lowering it applies at once. */
  async setMaxItems(groupId: string, max: number) {
    const rt = this.rt(groupId);
    if (rt.maxItems && (!max || max > rt.maxItems)) throw new Error('beyond the relay limit');
    rt.g.state = { ...rt.g.state, maxItems: max, maxItemsAt: Date.now() };
    await this.pushState(rt);
    this.keepHistorySize(rt);
    this.syncDrops(rt);
  }

  /**
   * A local item sent from here goes to the relay after all (the group is no longer local
   * only): uploaded like any file, it is then available everywhere. Never automatic.
   */
  async publish(groupId: string, itemId: string) {
    const rt = this.rt(groupId);
    const o = rt.outbox.get(itemId);
    if (!o) throw new Error(t('err.contentGone'));
    const key = `up-${++this.uploadSeq}`;
    const transfer: Transfer = { id: key, groupId, name: o.name, direction: 'up', done: 0, total: o.chunks, itemId, queued: true };
    this.transfers.set(key, transfer);
    this.changed();
    let slot = false;
    try {
      await this.takeSlot();
      slot = true;
      transfer.queued = false;
      this.changed();
      const expiresAt = () => rt.items.get(itemId)?.relay.expiresAt ?? 0;
      const until = Math.max(expiresAt(), Date.now() + ttlOf(rt) * 1000);
      let sent = false;
      const res = await this.retrying(rt, until, async () => {
        try {
          return await rt.conn.request('item.publish', { id: itemId, size: sealedSize(o.blob.size, o.chunks) });
        } catch (err: any) {
          // already published by a request whose answer was lost
          if (sent && err.message === 'not local') return { expiresAt: expiresAt() || until };
          throw err;
        } finally {
          sent = true;
        }
      });
      await this.upload(rt, itemId, o.key, o.chunks, o.blob, transfer, res.expiresAt);
      await this.retrying(rt, res.expiresAt, () => rt.conn.request('item.commit', { id: itemId }));
      this.transfers.delete(key);
    } catch (err: any) {
      if (err.message === 'unknown item') {
        this.transfers.delete(key);
        throw new SendCancelledError();
      }
      transfer.error = err.message === 'full' ? this.fullText(groupId, err, o.blob.size) : String(err.message ?? err);
      throw err;
    } finally {
      if (slot) this.freeSlot();
      this.changed();
      this.stopIfIdle();
    }
  }

  /** Local mode for the whole group: contents only travel directly, on the same network. */
  async setLocalOnly(groupId: string, on: boolean) {
    const rt = this.rt(groupId);
    rt.g.state = { ...rt.g.state, localOnly: on, localOnlyAt: Date.now() };
    await this.pushState(rt);
  }

  /** A text whose content stays on its sender (local mode), not fetched yet. */
  private isLocalText(v: ItemView) {
    return v.kind === 'text' && v.text === undefined && !v.error && !v.mine;
  }

  /** Largest content shared automatically (bytes); manual sends are not limited. */
  async setAutoMax(groupId: string, bytes: number) {
    const rt = this.rt(groupId);
    rt.g.state = { ...rt.g.state, autoMax: bytes, autoMaxAt: Date.now() };
    await this.pushState(rt);
  }

  /** Deletes the whole history of the group, live note included, for every member. */
  async clearAll(groupId: string) {
    const rt = this.rt(groupId);
    await rt.conn.request('items.clear');
    rt.items.clear();
    rt.outbox.clear();
    rt.noteDraft = undefined;
    this.changed();
  }

  /** Room left for the group (or on the relay, if it has less). */
  async refreshStorage(groupId: string) {
    const rt = this.rt(groupId);
    if (rt.conn.status !== 'online') return;
    const res = await rt.conn.request('storage');
    rt.storage = res.storage;
    this.changed();
  }

  /** The history changed: so did the room left (once for a burst of changes). */
  private storageChanged(rt: Runtime) {
    if (rt.storageTimer) return;
    rt.storageTimer = setTimeout(() => {
      rt.storageTimer = undefined;
      if (this.runtimes.get(rt.g.id) === rt) this.refreshStorage(rt.g.id).catch(() => {});
    }, 500);
    (rt.storageTimer as any).unref?.(); // the command line does not wait for it
  }

  /**
   * Why a content was refused ("full"): the whole relay is full, the group's space is, or the
   * content is larger than that space.
   */
  fullText(groupId: string, err: any, size = 0): string {
    const rt = this.runtimes.get(groupId);
    const s = rt?.storage;
    const free = rt?.g.relay === PUBLIC_RELAY; // its limits are those of the free version, not of the product
    if (err?.why === 'relay' || !s?.group) return t(free ? 'err.publicFull' : 'err.full');
    const max = humanSize(s.limit);
    if (size > s.limit) return t(free ? 'err.freeTooBig' : 'err.tooBig', { max });
    return t(free ? 'err.freeGroupFull' : 'err.groupFull', { max });
  }

  /**
   * What the versions after `since` bring, as the relay knows it (from the latest release):
   * shown before an update. Empty when no group is connected, or the relay is older.
   */
  async changelog(since: string): Promise<ChangelogEntry[]> {
    for (const rt of this.runtimes.values()) {
      if (rt.conn.status !== 'online') continue;
      try {
        const res = await rt.conn.request('changelog', { since });
        return Array.isArray(res.entries) ? res.entries : [];
      } catch {
        // an older relay: "unknown op"
      }
    }
    return [];
  }

  private async wipeGroup(rt: Runtime, notify: boolean) {
    const name = rt.g.state.name;
    this.detach(rt.g.id);
    await this.host.kv.del('group:' + rt.g.id);
    await this.saveIndex();
    if (notify) this.emit({ type: 'removed', groupName: name });
    this.changed();
  }

  /**
   * Removes a device (possibly this one) from a group. The group secret is rotated, the
   * remaining members get the new one through a rotation item that the removed device
   * cannot open, and everything else is deleted from the relay.
   */
  async removeMember(groupId: string, target: string) {
    const rt = this.rt(groupId);
    const me = this.device.id;
    const remaining = Object.keys(rt.g.state.members).filter((id) => id !== target);

    if (remaining.length <= 1) {
      // The group falls to one device: dissolved on the relay.
      await rt.conn.request('room.delete');
      if (target === me || !remaining.includes(me)) {
        await this.wipeGroup(rt, false);
      } else {
        // the relay forgot everything, its file requests too
        const next = this.rotatedState(rt, target);
        const drops = Object.fromEntries(Object.entries(next.drops ?? {}).map(([id, d]) => [id, { ...d, gone: true, at: Date.now() }]));
        await this.rotateLocally(rt, target, randomBytes(32), { ...next, drops });
      }
      return;
    }

    const secret = randomBytes(32);
    const next = this.rotatedState(rt, target);
    const recipients = this.recipients(rt).filter((b) => b.device !== target && b.device !== me);
    const header: Header = {
      kind: 'rekey',
      ts: Date.now(),
      rekey: { secret: b64(secret), state: b64(utf8(toJSON(next))) },
    };
    const sealed = sealItem(this.device, recipients, header, 0, target);
    // the history follows the group to its new room, out of reach of the removed device;
    // moved first, so that it is there when the others arrive
    await rt.conn.request('items.move', { roomKey: roomKey({ ...rt.g, secret }) });
    await rt.conn.request('item.create', {
      id: sealed.id,
      meta: sealed.meta,
      sig: sealed.sig,
      from: me,
      chunks: 0,
      size: 0,
      ttl: rt.maxTtl,
    });
    await rt.conn.request('room.purge', { keep: [sealed.id] });
    if (target === me) await this.wipeGroup(rt, false);
    else await this.rotateLocally(rt, target, secret, next);
  }

  private rotatedState(rt: Runtime, target: string): GroupState {
    const s = rt.g.state;
    const members = { ...s.members };
    delete members[target];
    return {
      ...s,
      v: 1,
      members,
      removed: [...new Set([...s.removed, target])],
      updatedBy: this.device.id,
      updatedAt: Date.now(),
    };
  }

  /** Moves this device to the new room after a rotation. */
  private async rotateLocally(rt: Runtime, target: string, secret: Uint8Array, state?: GroupState) {
    const next = state ?? this.rotatedState(rt, target);
    rt.conn.stop();
    // same prekeys: the history moved to the new room was sealed for them (their private
    // halves never left this device, the removed one only ever saw the public ones)
    const g: LocalGroup = { ...rt.g, secret, state: next };
    maintainPrekeys(g);
    await this.save(g);
    this.detach(rt.g.id);
    const fresh = this.attach(g);
    await this.saveIndex();
    if (this.running) await fresh.conn.start().catch(() => {});
    this.changed();
  }

  // ------------------------------------------------------------ relay session

  /**
   * A (re)connection. The relay's answer to the hello is a snapshot (items, keys, state) that
   * replaces what this device had; the events that come meanwhile would land on items about to
   * be replaced, so they wait and are replayed after it, in order. The handlers are safe to
   * replay: an event may also be in the snapshot.
   */
  private async onOpen(rt: Runtime, c: RelayConnection) {
    const opening: NonNullable<Runtime['opening']> = { answered: false, events: [] };
    rt.opening = opening;
    let ok = false;
    try {
      await this.setUp(rt, c, opening);
      ok = true;
    } finally {
      if (rt.opening === opening) rt.opening = undefined;
      // sent before the answer, presence is older than the list of devices online in it;
      // on a failure, the next connection brings a new snapshot
      if (ok) for (const { e, early } of opening.events) if (!(early && e.ev === 'presence')) this.queueEvent(rt, e);
    }
  }

  private async setUp(rt: Runtime, c: RelayConnection, opening: NonNullable<Runtime['opening']>) {
    rt.ready = false; // members' prekeys are reloaded below
    // emptied before the hello: a key published while it is on its way comes as an event, and
    // must not be lost when the answer (read before it) arrives
    rt.bundles.clear();
    const res = await c.raw('hello', { roomKey: roomKey(rt.g), device: this.device.id });
    opening.answered = true;
    rt.maxTtl = res.maxTtl;
    rt.maxItems = Number.isInteger(res.maxItems) && res.maxItems > 0 ? res.maxItems : 0;
    rt.maxPins = Number.isInteger(res.maxPins) && res.maxPins > 0 ? res.maxPins : 0;
    rt.persist = res.persist;
    rt.relayVersion = typeof res.version === 'string' ? res.version : null;
    rt.storage = res.storage;
    rt.online = new Set(res.online ?? []);
    if (typeof res.latest === 'string' && res.latest !== this.latest) {
      this.latest = res.latest;
      this.changed();
    }
    if (res.gone) {
      await this.wipeGroup(rt, true);
      throw new Error('group dissolved');
    }
    // A rotation item addressed to us (or announcing our removal) comes first.
    for (const item of res.items as RelayItem[]) {
      if (await this.handleRotation(rt, item)) throw new Error('group rotated');
    }
    await this.syncState(rt, c, res.state);
    for (const raw of Object.values(res.prekeys ?? {}) as string[]) {
      const b = openBundle(rt.g, raw);
      const known = b && rt.bundles.get(b.device);
      if (b && (!known || known.at < b.at)) rt.bundles.set(b.device, b);
    }
    await this.publishPrekey(rt, c);
    rt.items.clear();
    for (const item of res.items as RelayItem[]) this.addItem(rt, item);
    for (const id of rt.outbox.keys()) if (!rt.items.has(id)) rt.outbox.delete(id);
    rt.ready = true;
    this.changed();
    this.emit({ type: 'synced', groupId: rt.g.id });
    this.keepHistorySize(rt);
    for (const e of rt.items.values()) if (this.isLocalText(e.view)) this.fetchLocalText(rt, e.view.id, false);
    if (rt.noteDraft !== undefined) this.flushNote(rt); // typed while offline
    else this.extendNote(rt);
  }

  private async syncState(rt: Runtime, c: RelayConnection, remote: { v: number; blob: string } | null) {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (remote) {
        let theirs: GroupState;
        try {
          theirs = openState(rt.g, remote.blob);
        } catch (err: any) {
          // Unreadable state on the relay: ours wins.
          this.emit({ type: 'error', message: t('err.stateUnreadable', { msg: err.message ?? err }) });
          rt.g.state = { ...rt.g.state, v: remote.v + 1, updatedBy: this.device.id, updatedAt: Date.now() };
          remote = null;
          continue;
        }
        const merged = mergeState(rt.g.state, theirs);
        rt.g.state = merged;
        if (sameState(merged, theirs)) {
          await this.save(rt.g);
          return;
        }
        rt.g.state = { ...merged, v: theirs.v + 1, updatedBy: this.device.id, updatedAt: Date.now() };
      }
      // Our state is newer (or the relay forgot it): publish it.
      const res = await c.raw('state.put', { v: rt.g.state.v, blob: sealState(rt.g, this.device) });
      if (!res.conflict) {
        await this.save(rt.g);
        return;
      }
      remote = res.conflict;
    }
    throw new Error('state sync conflict');
  }

  private async pushState(rt: Runtime) {
    rt.g.state = { ...rt.g.state, v: rt.g.state.v + 1, updatedBy: this.device.id, updatedAt: Date.now() };
    await this.save(rt.g);
    this.changed();
    if (rt.conn.status !== 'online') return; // published at the next connection
    const res = await rt.conn.request('state.put', { v: rt.g.state.v, blob: sealState(rt.g, this.device) });
    if (res.conflict) await this.syncState(rt, rt.conn, res.conflict);
  }

  private async publishPrekey(rt: Runtime, c: RelayConnection) {
    const created = maintainPrekeys(rt.g);
    const current = currentPrekey(rt.g)!;
    const published = rt.bundles.get(this.device.id);
    if (created || !published || published.at !== current.createdAt) {
      await c.raw('prekey.put', { device: this.device.id, bundle: signedBundle(rt.g, this.device, current) });
      rt.bundles.set(this.device.id, { device: this.device.id, pk: current.pk, at: current.createdAt });
    }
    await this.save(rt.g);
  }

  private async onEvent(rt: Runtime, e: RelayEvent) {
    switch (e.ev) {
      case 'item': {
        const had = rt.items.get(e.item.id)?.relay;
        if (had && !!had.local === !!e.item.local) {
          // replayed after a list that already had it, as it is or newer (complete)
          if (had.complete && !e.item.complete) break;
          if (had.complete === e.item.complete && had.expiresAt === e.item.expiresAt) break;
        }
        if (await this.handleRotation(rt, e.item)) return;
        const view = this.addItem(rt, e.item);
        if (view && !view.mine && rt.peers && rt.online.has(view.from)) rt.peers.warm(view.from);
        if (view && this.isLocalText(view)) this.fetchLocalText(rt, view.id, true); // announced once fetched
        else if (view && !view.mine && !view.error && !view.pending && view.kind !== 'note') {
          this.emit({ type: 'incoming', groupId: rt.g.id, item: view });
        }
        this.changed();
        this.storageChanged(rt);
        if (!had) this.keepHistorySize(rt);
        break;
      }
      case 'progress': {
        const entry = rt.items.get(e.id);
        if (!entry || entry.relay.complete || e.have <= (entry.relay.have ?? 0)) break; // never backwards
        entry.relay.have = e.have;
        entry.relay.progressAt = e.at;
        const speed: { rate?: number; marks?: Array<[number, number]> } = { marks: entry.marks };
        track(speed, e.have, e.at);
        entry.marks = speed.marks;
        entry.view = { ...entry.view, have: e.have, progressAt: e.at, rate: speed.rate };
        this.changed();
        break;
      }
      case 'signal':
        this.onSignal(rt, e.from, e.data);
        break;
      case 'ack': {
        const entry = rt.items.get(e.id);
        if (!entry?.opened || typeof e.device !== 'string' || !entry.opened.meta.env[e.device]) break;
        try {
          mergeAck((entry.acks ??= new Map()), e.device, openAck(entry.opened.key, e.id, e.device, e.data));
        } catch {
          break;
        }
        this.changed();
        break;
      }
      case 'pin': {
        const entry = rt.items.get(e.id);
        if (!this.pinnable(entry) || typeof e.data !== 'string') break;
        try {
          const pin = openPin(entry.opened.key, e.id, e.data);
          if (entry.pin && entry.pin.at > pin.at) break;
          entry.pin = pin;
        } catch {
          break;
        }
        this.changed();
        this.keepHistorySize(rt);
        break;
      }
      case 'deleted':
        rt.items.delete(e.id);
        rt.outbox.delete(e.id);
        this.changed();
        this.storageChanged(rt);
        break;
      case 'refresh': {
        const res = await rt.conn.request('items.list');
        rt.items.clear();
        for (const item of res.items as RelayItem[]) {
          if (await this.handleRotation(rt, item)) return;
          this.addItem(rt, item);
        }
        for (const id of rt.outbox.keys()) if (!rt.items.has(id)) rt.outbox.delete(id);
        this.changed();
        this.storageChanged(rt);
        this.keepHistorySize(rt);
        break;
      }
      case 'state':
        await this.syncState(rt, rt.conn, e.state);
        this.changed();
        this.keepHistorySize(rt); // the history size may have changed
        break;
      case 'prekey': {
        const b = openBundle(rt.g, e.bundle);
        const known = b && rt.bundles.get(b.device);
        if (b && (!known || known.at <= b.at)) rt.bundles.set(b.device, b);
        this.extendNote(rt);
        break;
      }
      case 'note': {
        const entry = rt.items.get(e.id);
        if (!entry?.opened) break;
        // the newest text, by the relay's clock (the authors' clocks may differ)
        if (e.updatedAt && (entry.relay.updatedAt ?? 0) >= e.updatedAt) break;
        try {
          entry.note = openNote(entry.opened.key, e.id, e.data);
        } catch {
          break;
        }
        if (e.updatedAt) entry.relay.updatedAt = e.updatedAt;
        entry.relay.expiresAt = entry.view.expiresAt = e.expiresAt;
        this.changed();
        break;
      }
      case 'presence': {
        const before = rt.online;
        rt.online = new Set(e.online as string[]);
        const joined = [...rt.online].filter((d) => !before.has(d) && d !== this.device.id);
        for (const d of joined) rt.peers?.forget(d); // back: worth a direct try again
        if (joined.length) this.emit({ type: 'presence', groupId: rt.g.id, joined });
        this.changed();
        break;
      }
      case 'gone':
        await this.wipeGroup(rt, true);
        break;
    }
  }

  /** Returns true if the item was a rotation that changed this group. */
  private async handleRotation(rt: Runtime, item: RelayItem): Promise<boolean> {
    let meta;
    try {
      meta = verifyItem(rt.g, item);
    } catch {
      return false;
    }
    if (!meta.removed) return false;
    if (meta.removed === this.device.id) {
      await this.wipeGroup(rt, true);
      return true;
    }
    if (!meta.env[this.device.id]) return false;
    const opened = openItem(rt.g, this.device, item);
    const rekey = opened.header.rekey!;
    const next = fromJSON<GroupState>(fromUtf8(unb64(rekey.state)));
    await this.rotateLocally(rt, meta.removed, unb64(rekey.secret), next);
    return true;
  }

  private addItem(rt: Runtime, item: RelayItem): ItemView | null {
    const drop = rt.g.state.drops?.[item.from];
    const base = {
      id: item.id,
      from: item.from,
      fromName: drop ? t('drop.guest') : (rt.g.state.members[item.from]?.name ?? '?'),
      mine: item.from === this.device.id,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
      chunks: item.chunks,
      ...(item.complete ? {} : { pending: true, have: item.have ?? 0, progressAt: item.progressAt ?? item.createdAt }),
    };
    try {
      const opened = drop ? openDropItem(drop, item.from, item) : openItem(rt.g, this.device, item);
      if (opened.header.kind === 'rekey') return null;
      const h = opened.header;
      const text = h.text ?? rt.outbox.get(item.id)?.text; // a local text sent from here
      const thumb = typeof h.thumb === 'string' && h.thumb.startsWith('data:image/') ? h.thumb : undefined;
      const view: ItemView = { ...base, kind: h.kind, text, name: h.name, mime: h.mime, size: h.size, thumb };
      if (h.kind === 'folder') {
        const f = h.folder;
        const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
        Object.assign(view, { files: n(f?.files), dirs: n(f?.dirs), size: n(f?.bytes) });
      }
      if (drop) {
        // someone outside the group: the name they gave; several files are one folder, theirs
        view.drop = item.from;
        if (h.by) Object.assign(view, { by: h.by, fromName: h.by });
        if (h.kind === 'folder') view.name = h.by ? t('drop.batch', { by: h.by }) : t('drop.batchGuest');
      }
      // what the sender made for the previews (checked: it comes from another device)
      if (typeof h.w === 'number' && typeof h.h === 'number') Object.assign(view, { w: h.w, h: h.h });
      if (typeof h.duration === 'number' && h.duration > 0) view.duration = h.duration;
      if (Number.isInteger(h.pages) && h.pages! > 0 && h.pages! < 1_000_000) view.pages = h.pages;
      if (typeof h.excerpt === 'string') view.excerpt = h.excerpt.slice(0, EXCERPT_MAX);
      if (item.local) view.local = true; // the relay's flag: it drops once sent to the relay
      if (h.local) view.previewless = true; // sent in local mode: without its preview, even once on the relay
      const entry: Entry = { relay: item, opened, view };
      // receipts: the relay's, and those that came as events since
      const acks = new Map(rt.items.get(item.id)?.acks ?? []);
      for (const [device, data] of Object.entries(item.acks ?? {})) {
        if (!opened.meta.env[device]) continue;
        try {
          mergeAck(acks, device, openAck(opened.key, item.id, device, data));
        } catch {}
      }
      if (acks.size) entry.acks = acks;
      // pinned or not: the relay's, or a newer change that came as an event since
      let pin = rt.items.get(item.id)?.pin;
      if (item.pin && h.kind !== 'note') {
        try {
          const stored = openPin(opened.key, item.id, item.pin);
          if (!pin || stored.at >= pin.at) pin = stored;
        } catch {}
      }
      if (pin) entry.pin = pin;
      if (h.kind === 'note') {
        const prev = rt.items.get(item.id)?.note;
        let stored: NoteText | undefined;
        try {
          if (item.live) stored = openNote(opened.key, item.id, item.live);
        } catch {}
        entry.note = prev && (!stored || prev.at >= stored.at) ? prev : stored;
      }
      rt.items.set(item.id, entry);
      this.acknowledge(rt, entry, rt.unsentReads.has(item.id));
      return view;
    } catch (err: any) {
      const view: ItemView = { ...base, kind: 'file', error: String(err.message ?? err) };
      rt.items.set(item.id, { relay: item, view });
      return view;
    }
  }

  // ------------------------------------------------------------ sending

  /**
   * Waits until the group is connected and its members' prekeys are loaded: an item sealed
   * before that would only be readable by this device (e.g. an Android share, handed over
   * while the app is still connecting).
   */
  private whenReady(rt: Runtime, timeout = 30_000): Promise<void> {
    const ok = () => rt.ready && rt.conn.status === 'online';
    if (ok()) return Promise.resolve();
    if (!this.running) rt.conn.start().catch(() => {});
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error('timeout'));
      }, timeout);
      const off = this.on(() => {
        if (!ok()) return;
        clearTimeout(timer);
        off();
        resolve();
      });
    });
  }

  /** Prekey bundles of every member we can encrypt to (including ourselves). */
  private recipients(rt: Runtime): PrekeyBundle[] {
    const out: PrekeyBundle[] = [];
    for (const id of Object.keys(rt.g.state.members)) {
      if (id === this.device.id) {
        const p = currentPrekey(rt.g);
        if (p) out.push({ device: id, pk: p.pk, at: p.createdAt });
      } else {
        const b = rt.bundles.get(id);
        if (b) out.push(b);
      }
    }
    return out;
  }

  /** Sends a text; resolves with the id of the item once the relay has it. */
  async sendText(groupId: string, text: string): Promise<string> {
    if (utf8(text).length > INLINE_TEXT_MAX) {
      return this.sendBlob(groupId, new Blob([text], { type: 'text/plain' }), 'texte.txt', 'file');
    }
    const rt = this.rt(groupId);
    // local mode: not even a short text in the announcement, it is fetched from here
    if (localOnlyOf(rt.g.state)) return this.sendBlob(groupId, new Blob([text], { type: 'text/plain' }), '', 'text', { text });
    // the connection may be lost (phone asleep, network change): waits for it, as long as
    // the item would have lived
    const until = Date.now() + ttlOf(rt) * 1000;
    await this.reconnected(rt, until);
    const header: Header = { kind: 'text', ts: Date.now(), text, size: text.length };
    const sealed = sealItem(this.device, this.recipients(rt), header, 0);
    await this.createItem(rt, until, {
      id: sealed.id,
      meta: sealed.meta,
      sig: sealed.sig,
      from: this.device.id,
      chunks: 0,
      size: 0,
      ttl: ttlOf(rt),
    });
    return sealed.id;
  }

  /**
   * Announces an item to the relay; tried again when the connection drops, until `until`. The
   * oldest items, which its arrival pushes out of the history, make room for it: the relay
   * replaces them in one go, or refuses the item and deletes nothing.
   */
  private async createItem(rt: Runtime, until: number, item: Record<string, unknown>): Promise<{ expiresAt: number }> {
    let sent = false;
    return this.retrying(rt, until, async () => {
      rt.creating++;
      try {
        return await rt.conn.request('item.create', { ...item, replaces: this.overflow(rt, undefined, rt.creating) });
      } catch (err: any) {
        // created by a request whose answer was lost
        if (sent && err.message === 'exists') return { expiresAt: until };
        throw err;
      } finally {
        rt.creating--;
        sent = true;
      }
    });
  }

  /**
   * Sends a content; resolves with the id of the item once it is fully uploaded. `preview`:
   * what the history shows before any download (thumbnail, size in pixels, length, excerpt);
   * `text`: a local text, kept for this device's own history.
   */
  async sendBlob(groupId: string, blob: Blob | ByteSource, name: string, kind: 'image' | 'file' | 'text' | 'folder', extra: SendExtra = {}): Promise<string> {
    const { text, folder, ...preview } = extra;
    const rt = this.rt(groupId);
    // shown at once, even while the connection is still being set up
    const key = `up-${++this.uploadSeq}`;
    const transfer: Transfer = { id: key, groupId, name, direction: 'up', done: 0, total: 0, queued: true };
    this.transfers.set(key, transfer);
    this.changed();
    let slot = false;
    try {
      // its turn first: the item is announced only once it can be uploaded at once
      await this.takeSlot();
      slot = true;
      transfer.queued = false;
      this.changed();
      // the connection may be lost (phone asleep, network change): waits for it, as long
      // as the item would have lived
      let until = Date.now() + ttlOf(rt) * 1000;
      await this.reconnected(rt, until);
      // local mode: only the announcement goes to the relay (no preview: it is content too)
      const local = localOnlyOf(rt.g.state);
      const mime = blob instanceof Blob ? blob.type : undefined;
      const header: Header = { kind, ts: Date.now(), name: name || undefined, mime, size: blob.size };
      if (folder) header.folder = folder; // what it holds: not a preview, the history needs it
      if (local) header.local = true;
      else Object.assign(header, preview);
      const sealed = sealItem(this.device, this.recipients(rt), header, Math.max(blob.size, 1));
      transfer.total = sealed.chunks;
      transfer.itemId = sealed.id; // its announcement may arrive before the relay's answer
      // served from here to the devices on the same network, before even the relay has it
      rt.outbox.set(sealed.id, { blob, key: sealed.key, chunks: sealed.chunks, name: name || 'texte', text });
      this.changed();
      const created = await this.createItem(rt, until, {
        id: sealed.id,
        meta: sealed.meta,
        sig: sealed.sig,
        from: this.device.id,
        chunks: sealed.chunks,
        size: local ? 0 : sealedSize(blob.size, sealed.chunks),
        ttl: ttlOf(rt),
        ...(local ? { local: true } : {}),
      });
      if (local) {
        this.transfers.delete(key);
        return sealed.id;
      }
      until = created.expiresAt;
      await this.upload(rt, sealed.id, sealed.key, sealed.chunks, blob, transfer, until);
      await this.retrying(rt, until, () => rt.conn.request('item.commit', { id: sealed.id }));
      this.transfers.delete(key);
      return sealed.id;
    } catch (err: any) {
      if (err.message === 'unknown item') {
        // deleted (from this device or another) while being sent: nothing left to show
        this.transfers.delete(key);
        throw new SendCancelledError();
      }
      transfer.error = err.message === 'full' ? this.fullText(groupId, err, blob.size) : String(err.message ?? err);
      throw err;
    } finally {
      if (slot) this.freeSlot();
      this.changed();
      this.stopIfIdle();
    }
  }

  /** Waits for an upload slot, first come first served. */
  private takeSlot(): Promise<void> {
    if (this.slotsFree > 0 && !this.slotQueue.length) {
      this.slotsFree--;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.slotQueue.push(resolve));
  }

  /** A slot at once, only if no upload is waiting for one. */
  private trySlot(): boolean {
    if (this.slotsFree <= 0 || this.slotQueue.length) return false;
    this.slotsFree--;
    return true;
  }

  /** The slot goes to the next upload waiting, if any. */
  private freeSlot() {
    const next = this.slotQueue.shift();
    if (next) next();
    else this.slotsFree++;
  }

  /** A failed transfer stays listed with its error until the user closes it. */
  dismissTransfer(id: string) {
    if (!this.transfers.get(id)?.error) return;
    this.transfers.delete(id);
    this.changed();
  }

  /** A transfer is in progress (a failed one stays listed with its error). */
  get busy() {
    return [...this.transfers.values()].some((t) => !t.error);
  }

  private stopIfIdle() {
    if (this.stopWhenIdle && !this.busy && !this.readers.size && !this.holds) this.stop();
  }

  /**
   * Runs a relay request; when the connection drops (network change, phone asleep…), waits
   * for it to come back and tries again, until `until` (the item's expiry).
   */
  private async retrying<T>(rt: Runtime, until: number, fn: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        return await fn();
      } catch (err: any) {
        if (!retryable(err)) throw err;
        await this.reconnected(rt, until);
      }
    }
  }

  /** Waits for the connection (and the members' prekeys) to be back. */
  private async reconnected(rt: Runtime, until: number) {
    for (;;) {
      if (Date.now() > until) throw new Error(t('err.connectionLost'));
      if (!this.runtimes.has(rt.g.id)) throw new Error(t('err.groupLeft'));
      try {
        await this.whenReady(rt, 60_000);
        return;
      } catch {}
    }
  }

  /**
   * Uploads the chunks: the caller holds an upload slot; up to 3 more chunks at once on the
   * slots no other upload waits for (a single file goes 4 at a time, many files 1 each).
   * After a disconnection (or the phone waking up), waits for the connection and resumes with
   * the chunks the relay does not have yet.
   */
  private async upload(rt: Runtime, id: string, key: Uint8Array, chunks: number, blob: Blob | ByteSource, t: Transfer, until: number) {
    for (let attempt = 0; ; attempt++) {
      let missing = [...Array(chunks).keys()];
      if (attempt > 0) {
        const { have } = await this.retrying(rt, until, () => this.bulk(rt).request('chunk.have', { id }));
        missing = missing.filter((i) => !have.includes(i));
        t.done = chunks - missing.length;
        this.changed();
      }
      const queue = [...missing];
      let failure: any;
      const worker = async () => {
        try {
          for (let idx = queue.shift(); idx !== undefined && !failure; idx = queue.shift()) {
            if (rt.cancelled.has(id)) throw new Error('unknown item'); // deleted meanwhile
            const slice = await readSource(blob, idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
            const data = sealContentChunk(key, id, idx, chunks, slice);
            // little in the socket's queue: a short message (setting up a direct link, a
            // note) never waits behind megabytes of chunks
            const bulk = this.bulk(rt);
            while (bulk.buffered > SEND_QUEUE_MAX) await new Promise((r) => setTimeout(r, 20));
            await bulk.request('chunk.put', { itemId: id, idx }, data);
            track(t, t.done + 1);
            this.changed();
          }
        } catch (err) {
          failure ??= err;
        }
      };
      const extra = async () => {
        try {
          await worker();
        } finally {
          this.freeSlot();
        }
      };
      let more = 0;
      while (more < UPLOAD_SLOTS - 1 && more < missing.length - 1 && this.trySlot()) more++;
      // every worker over before going on: never more chunks at once than slots
      await Promise.all([worker(), ...Array.from({ length: more }, () => extra())]);
      if (!failure) return;
      if (!retryable(failure)) throw failure;
      await this.reconnected(rt, until);
    }
  }

  // ------------------------------------------------------------ receiving

  /** Text of a text item, or the decrypted content as a Blob. */
  async content(groupId: string, itemId: string): Promise<{ text?: string; blob?: Blob; name?: string; mime?: string }> {
    const rt = this.rt(groupId);
    const entry = rt.items.get(itemId);
    if (!entry) throw new ItemGoneError();
    if (!entry.opened) throw new Error('item unavailable');
    const { header } = entry.opened;
    if (header.kind === 'text' && header.text !== undefined) return { text: header.text };
    const textOf = async (blob: Blob) => (header.kind === 'text' ? { text: await blob.text() } : {});
    // sent from here: nothing to download
    const own = rt.outbox.get(itemId);
    if (own) {
      const blob = own.blob instanceof Blob ? own.blob : new Blob([(await own.blob.read(0, own.blob.size)) as BlobPart]);
      return { blob, name: header.name, mime: header.mime, ...(await textOf(blob)) };
    }
    const chunks = entry.relay.chunks;
    const transfer: Transfer = {
      id: itemId,
      groupId,
      itemId,
      name: header.name ?? '',
      direction: 'down',
      done: 0,
      total: chunks,
      peer: rt.g.state.members[entry.relay.from]?.name ?? t('err.theSender'),
    };
    // every chunk kept: they make the Blob
    const reader = this.openReader(rt, itemId, { keep: chunks, ahead: 0 }, transfer);
    if (chunks > 1) {
      this.transfers.set(itemId, transfer);
      this.changed(); // shown at once, even while waiting for the sender's first chunks
    }
    try {
      const parts = await Promise.all([...Array(chunks).keys()].map((i) => reader.chunk(i)));
      // a 0-byte file is sent as one chunk holding one byte
      const size = header.size ?? 0;
      const blob = new Blob(parts as BlobPart[], { type: header.mime || 'application/octet-stream' }).slice(0, size, header.mime);
      return { blob, name: header.name, mime: header.mime, ...(await textOf(blob)) };
    } finally {
      this.transfers.delete(itemId);
      this.changed();
      reader.close(); // and disconnects, if the app went to the background meanwhile
    }
  }

  /**
   * Reads an item's content on demand, without downloading it all: a video plays while it
   * arrives, a text shows its start. To be closed. While a reader is open, the connections
   * stay up even in the background (a video playing in picture-in-picture).
   */
  reader(groupId: string, itemId: string, opts: ReaderOptions = {}): ContentReader {
    return this.openReader(this.rt(groupId), itemId, { keep: opts.keep ?? 16, ahead: opts.ahead ?? 4 });
  }

  /**
   * A download of part of an item (files of a folder), shown in progress on its item:
   * `chunks` is how many chunks it reads, `ahead` how many it fetches in advance (a large file
   * read from start to end). Closing the reader ends it.
   */
  downloadReader(groupId: string, itemId: string, name: string, chunks: number, ahead = 1): ContentReader {
    const rt = this.rt(groupId);
    const entry = rt.items.get(itemId);
    if (!entry) throw new ItemGoneError();
    const id = `part:${itemId}:${++this.uploadSeq}`;
    const transfer: Transfer = {
      id,
      groupId,
      itemId,
      name,
      direction: 'down',
      done: 0,
      total: Math.max(1, chunks),
      peer: rt.g.state.members[entry.relay.from]?.name ?? t('err.theSender'),
    };
    const own = rt.outbox.has(itemId);
    if (!own) this.transfers.set(id, transfer);
    this.changed();
    // little read ahead: a small file of a folder fetches no more than it needs
    const reader = this.openReader(rt, itemId, { keep: 8, ahead }, own ? undefined : transfer);
    return {
      size: reader.size,
      name: reader.name,
      mime: reader.mime,
      read: (start, end) => reader.read(start, end),
      close: () => {
        reader.close();
        if (this.transfers.delete(id)) this.changed();
      },
    };
  }

  private openReader(rt: Runtime, itemId: string, opts: { keep: number; ahead: number }, transfer?: Transfer): ChunkReader {
    const entry = rt.items.get(itemId);
    if (!entry) throw new ItemGoneError();
    if (!entry.opened || entry.opened.header.kind === 'note') throw new Error('item unavailable');
    const { header, key } = entry.opened;
    const size = header.size ?? 0;
    const chunks = entry.relay.chunks;
    const done = () => {
      this.readers.delete(reader);
      this.stopIfIdle();
    };
    const own = rt.outbox.get(itemId);
    let fetch: (idx: number) => Promise<Uint8Array>;
    if (own) {
      // sent from here: the file itself
      fetch = (idx) => readSource(own.blob, idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
    } else {
      const from = entry.relay.from;
      const sender = rt.g.state.members[from]?.name ?? t('err.theSender');
      // same network as the sender: straight from it. Until the direct link is up (or if it
      // cannot be), chunks come from the relay; local items can only come directly.
      const peers = from !== this.device.id && rt.online.has(from) ? rt.peers : undefined;
      const link = { directFailed: !peers || !peers.reachable(from), local: !!entry.relay.local, sender };
      if (link.local && link.directFailed) throw new Error(t('err.localOnly', { name: sender }));
      if (!link.directFailed) peers!.warm(from);
      fetch = async (idx) => {
        const data = await this.fetchChunk(rt, entry, itemId, idx, link, peers, transfer);
        if (transfer) {
          track(transfer, transfer.done + 1);
          this.changed();
        }
        return data;
      };
    }
    const reader = new ChunkReader(size, chunks, fetch, { ...opts, workers: DOWNLOAD_WORKERS }, done, header.name, header.mime);
    this.readers.add(reader);
    return reader;
  }

  /** Chunk `idx` of a received item, decrypted: from the sender if it can, else from the relay. */
  private async fetchChunk(
    rt: Runtime,
    entry: Entry,
    itemId: string,
    idx: number,
    link: { directFailed: boolean; local: boolean; sender: string },
    peers: Peers | undefined,
    transfer?: Transfer,
  ): Promise<Uint8Array> {
    const { key } = entry.opened!;
    const from = entry.relay.from;
    const chunks = entry.relay.chunks;
    for (let askedComplete = false; ; ) {
      // local item: waits for the link; otherwise only once it is up
      if (!link.directFailed && (link.local || peers!.isConnected(from))) {
        try {
          const data = openContentChunk(key, itemId, idx, chunks, await peers!.fetch(from, itemId, idx));
          if (transfer) transfer.direct = true;
          return data;
        } catch {
          // the direct link failed: the relay takes over (except in local mode)
          link.directFailed = true;
          if (transfer) transfer.direct = false;
          if (link.local) throw new Error(t('err.localOnly', { name: link.sender }));
        }
      }
      try {
        if (!rt.items.has(itemId)) throw new ItemGoneError(); // deleted meanwhile
        const res = await this.retrying(rt, entry.relay.expiresAt, () => this.bulk(rt).request('chunk.get', { id: itemId, idx }));
        return openContentChunk(key, itemId, idx, chunks, res.data);
      } catch (err: any) {
        if (err.message !== 'unknown chunk' && err.message !== 'unknown item') throw err;
        // Still being uploaded: this chunk is not there yet, wait for the sender.
        // Otherwise deleted (or expired) on the relay while we were downloading it.
        const now = rt.items.get(itemId);
        if (!now || err.message === 'unknown item') throw new ItemGoneError();
        if (now.relay.complete) {
          // completed just after our request: once more, then it really is gone
          if (askedComplete) throw new ItemGoneError();
          askedComplete = true;
          continue;
        }
        if (Date.now() - (now.relay.progressAt ?? now.relay.createdAt) > UPLOAD_STALLED) {
          throw new Error(t('err.uploadInterrupted'));
        }
        await this.nextChange(5_000);
      }
    }
  }

  /** Resolves at the next change (a chunk received by the relay, a deletion…), or after `ms`. */
  private nextChange(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(done, ms);
      const off = this.on((e) => e.type === 'change' && done());
    });
  }

  /** Gone from the screen at once (and its upload stopped); the relay follows. */
  async deleteItem(groupId: string, itemId: string) {
    const rt = this.rt(groupId);
    rt.items.delete(itemId);
    rt.outbox.delete(itemId);
    rt.cancelled.add(itemId);
    for (const id of [...this.transfers.keys()]) if (id.startsWith(`direct:${itemId}:`)) this.transfers.delete(id);
    this.changed();
    try {
      await rt.conn.request('item.delete', { id: itemId });
    } catch (err) {
      // not deleted after all: the relay's list is the truth
      this.refreshItems(rt).catch(() => {});
      throw err;
    }
  }

  private async refreshItems(rt: Runtime) {
    const res = await rt.conn.request('items.list');
    rt.items.clear();
    for (const item of res.items as RelayItem[]) this.addItem(rt, item);
    this.changed();
  }

  // ------------------------------------------------------------ live note

  /** The newest note this device can read. */
  private currentNote(rt: Runtime): Entry | undefined {
    let best: Entry | undefined;
    for (const e of rt.items.values()) {
      if (e.opened?.header.kind === 'note' && (!best || e.relay.createdAt > best.relay.createdAt)) best = e;
    }
    return best;
  }

  private noteView(rt: Runtime): NoteView | null {
    const cur = this.currentNote(rt);
    const draft = rt.noteDraft;
    if (draft !== undefined) {
      if (!draft) return null;
      const me = this.device.id;
      return { text: draft, by: me, byName: this.device.name, mine: true, at: Date.now(), expiresAt: cur?.relay.expiresAt ?? 0 };
    }
    const n = cur?.note;
    if (!cur || !n?.text || cur.relay.expiresAt < Date.now()) return null;
    return {
      text: n.text,
      by: n.by,
      byName: rt.g.state.members[n.by]?.name ?? '?',
      mine: n.by === this.device.id,
      at: n.at,
      expiresAt: cur.relay.expiresAt,
    };
  }

  /**
   * Sets the live note of a group. Each change is sent at once; while one is in flight,
   * the next ones collapse into the latest text. An empty note is deleted from the relay.
   */
  setNote(groupId: string, text: string) {
    const rt = this.rt(groupId);
    rt.noteDraft = text;
    this.changed();
    this.flushNote(rt);
  }

  /** Resolves once the note set here has reached the relay (or rejects after `ms`). */
  async noteSent(groupId: string, ms = 30_000) {
    const rt = this.rt(groupId);
    const end = Date.now() + ms;
    while (rt.noteDraft !== undefined || rt.noteSending) {
      if (Date.now() > end) throw new Error('timeout');
      await this.nextChange(1000);
    }
  }

  private async flushNote(rt: Runtime) {
    if (rt.noteSending) return;
    rt.noteSending = true;
    try {
      while (rt.noteDraft !== undefined) {
        const text = rt.noteDraft;
        await this.pushNote(rt, text);
        if (rt.noteDraft === text) rt.noteDraft = undefined;
      }
    } catch (err: any) {
      // kept as a draft, sent again at the next connection
      if (err.message !== 'disconnected' && err.message !== 'timeout') {
        this.emit({ type: 'error', message: t('err.noteNotSent', { msg: err.message ?? err }) });
      }
    } finally {
      rt.noteSending = false;
      if (rt.noteRecheck) {
        rt.noteRecheck = false;
        this.extendNote(rt);
      }
      this.changed();
    }
  }

  private async pushNote(rt: Runtime, text: string) {
    const notes = [...rt.items.values()].filter((e) => e.opened?.header.kind === 'note');
    if (!text) {
      for (const e of notes) await this.deleteItem(rt.g.id, e.relay.id);
      return;
    }
    await this.whenReady(rt);
    const recipients = this.recipients(rt);
    let cur = this.currentNote(rt);
    // A new note when a member could not read the current one (new device, rotated prekey).
    if (!cur || recipients.some((r) => !cur!.opened!.meta.env[r.device])) {
      const sealed = sealItem(this.device, recipients, { kind: 'note', ts: Date.now() }, 0);
      const res = await rt.conn.request('item.create', {
        id: sealed.id,
        meta: sealed.meta,
        sig: sealed.sig,
        from: this.device.id,
        chunks: 0,
        size: 0,
        ttl: ttlOf(rt),
        note: true,
      });
      this.addItem(rt, {
        id: sealed.id,
        meta: sealed.meta,
        sig: sealed.sig,
        from: this.device.id,
        chunks: 0,
        size: 0,
        createdAt: res.createdAt,
        expiresAt: res.expiresAt,
        complete: true,
      });
      cur = rt.items.get(sealed.id)!;
    }
    const note: NoteText = { text, by: this.device.id, at: Date.now() };
    const res = await rt.conn.request('note.put', { id: cur.relay.id, data: sealNote(cur.opened!.key, cur.relay.id, note) });
    cur.note = note;
    if (res.updatedAt) cur.relay.updatedAt = res.updatedAt;
    cur.relay.expiresAt = cur.view.expiresAt = res.expiresAt;
    for (const e of notes) if (e !== cur) await this.deleteItem(rt.g.id, e.relay.id).catch(() => {});
  }

  /** A device joined: the author of the current note re-sends it so that it can read it. */
  private extendNote(rt: Runtime) {
    if (rt.noteSending) {
      // the note being sent may be sealed without this key: checked again once it is sent
      rt.noteRecheck = true;
      return;
    }
    const cur = this.currentNote(rt);
    if (!cur?.note?.text || cur.relay.from !== this.device.id) return;
    if (this.recipients(rt).every((r) => cur.opened!.meta.env[r.device])) return;
    rt.noteDraft = cur.note.text;
    this.flushNote(rt);
  }

  // ------------------------------------------------------------ pairing

  /** Shows an invitation (QR code) for `groupId`. The first device to scan it joins. */
  invite(groupId: string, onJoined: (name: string) => void, publicUrl?: string): Invite {
    const rt = this.rt(groupId);
    const secret = randomBytes(32);
    const channel = b64(kdf(secret, 'pair-channel'));
    const key = kdf(secret, 'pair-key');
    const expiresAt = Date.now() + INVITE_TTL;
    let done = false;
    const conn: RelayConnection = new RelayConnection(
      rt.g.relay,
      async (c) => {
        await c.raw('pair.join', { channel });
      },
      async (e) => {
        if (e.ev !== 'pair' || done) return;
        try {
          const msg = JSON.parse(fromUtf8(open(key, unb64(e.data), utf8('join'))));
          const joiner = fromJSON<Member>(msg.member);
          if (joiner.id === this.device.id) return;
          done = true;
          const member: Member = { ...joiner, addedBy: this.device.id, addedAt: Date.now() };
          rt.g.state = {
            ...rt.g.state,
            members: { ...rt.g.state.members, [member.id]: member },
            removed: rt.g.state.removed.filter((id) => id !== member.id),
          };
          await this.pushState(rt);
          const welcome = toJSON({ groupId: rt.g.id, secret: rt.g.secret, relay: rt.g.relay, state: rt.g.state });
          await conn.request('pair.send', { channel, data: b64(seal(key, utf8(welcome), utf8('welcome'))) });
          setTimeout(() => conn.stop(), 1000);
          onJoined(member.name);
        } catch (err: any) {
          this.emit({ type: 'error', message: t('err.pairFailed', { msg: err.message ?? err }) });
        }
      },
    );
    conn.start().catch(() => {});
    const timer = setTimeout(() => conn.stop(), INVITE_TTL);
    const base = publicUrl ?? rt.g.relay;
    return {
      url: `${base.replace(/\/$/, '')}/app/#p=${b64(secret)}`,
      expiresAt,
      cancel: () => {
        clearTimeout(timer);
        conn.stop();
      },
    };
  }

  /** Joins a group from an invitation link (https://relay/app/#p=…). */
  async join(link: string): Promise<string> {
    const url = new URL(link);
    const param = new URLSearchParams(url.hash.slice(1)).get('p');
    if (!param) throw new Error(t('err.badLink'));
    const secret = unb64(param);
    const relay = url.origin;
    const channel = b64(kdf(secret, 'pair-channel'));
    const key = kdf(secret, 'pair-key');
    const me = toJSON(memberOf(this.device, this.device.id));
    const hello = b64(seal(key, utf8(JSON.stringify({ member: me })), utf8('join')));

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error(t('err.inviteExpired'))), 60_000);
      const fail = (err: Error) => {
        clearTimeout(timer);
        conn.stop();
        reject(err);
      };
      const conn: RelayConnection = new RelayConnection(
        relay,
        async (c) => {
          const res = await c.raw('pair.join', { channel });
          if (res.peers > 0) await c.raw('pair.send', { channel, data: hello });
        },
        async (e) => {
          try {
            if (e.ev === 'pair.peer') {
              await conn.request('pair.send', { channel, data: hello });
              return;
            }
            if (e.ev !== 'pair') return;
            const w = fromJSON<{ groupId: string; secret: Uint8Array; relay: string; state: GroupState }>(
              fromUtf8(open(key, unb64(e.data), utf8('welcome'))),
            );
            const existing = this.runtimes.get(w.groupId);
            if (existing) this.detach(w.groupId);
            const g: LocalGroup = { id: w.groupId, secret: w.secret, relay: w.relay || relay, state: w.state, prekeys: [] };
            maintainPrekeys(g);
            await this.save(g);
            const rt = this.attach(g);
            await this.saveIndex();
            clearTimeout(timer);
            conn.stop();
            if (this.running) rt.conn.start().catch(() => {});
            this.changed();
            resolve(g.id);
          } catch (err: any) {
            fail(err);
          }
        },
      );
      conn.start().catch(fail);
    });
  }

  // ------------------------------------------------------------ share links

  /** The share links of a group made by this device, newest first. */
  shares(groupId: string): ShareView[] {
    const now = Date.now();
    return this.shareList
      .filter((s) => s.groupId === groupId && s.expiresAt > now)
      .map(({ relay, secret, del, ...view }) => ({ ...view }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  private saveShares() {
    this.host.kv.set('shares', this.shareList).catch(() => {});
  }

  /** Can this item be shared by a link? Its content must be complete on the relay. */
  canShare(groupId: string, itemId: string): boolean {
    const e = this.runtimes.get(groupId)?.items.get(itemId);
    if (!e?.opened || !e.relay.complete || e.relay.local) return false;
    return ['text', 'image', 'file', 'folder'].includes(e.opened.header.kind);
  }

  /**
   * A new link to an item, for someone outside the group, valid `ttl` seconds: even if the
   * item leaves the group before, its content stays for the link. `publicUrl`: the address
   * the link uses (the web app: the one it is served from).
   */
  async createShare(groupId: string, itemId: string, ttl = SHARE_DEFAULT_TTL, publicUrl?: string): Promise<ShareView> {
    const rt = this.rt(groupId);
    const entry = rt.items.get(itemId);
    if (!entry) throw new ItemGoneError();
    if (!this.canShare(groupId, itemId)) throw new Error('item unavailable');
    const { header, key, meta } = entry.opened!;
    const s = newShare(key);
    const res = await rt.conn.request('share.create', { share: s.id, item: itemId, header: meta.header, box: s.box, del: b64(s.del), ttl });
    const share: LocalShare = {
      id: s.id,
      groupId,
      itemId,
      url: shareUrl(publicUrl ?? rt.g.relay, s.secret),
      kind: header.kind,
      name: header.name,
      text: header.kind === 'text' ? header.text?.slice(0, SHARE_TEXT_MAX) : undefined,
      mime: header.mime,
      size: header.size,
      createdAt: res.createdAt,
      expiresAt: res.expiresAt,
      ttl,
      relay: rt.g.relay,
      secret: s.secret,
      del: s.del,
    };
    this.shareList.push(share);
    this.saveShares();
    this.changed();
    const { relay, secret, del, ...view } = share;
    return view;
  }

  /** A request about a link of ours, on its group's connection (or a short one of its own). */
  private async shareRequest(s: LocalShare, op: string, payload: Record<string, unknown>) {
    const rt = this.runtimes.get(s.groupId);
    if (rt && rt.g.relay === s.relay) return rt.conn.request(op, payload);
    const conn = new RelayConnection(s.relay, async () => {}, () => {});
    try {
      await conn.start();
      return await conn.request(op, payload);
    } finally {
      conn.stop();
    }
  }

  /** A link of ours lives `ttl` seconds more, from now. */
  async setShareTtl(id: string, ttl: number) {
    const s = this.shareList.find((x) => x.id === id);
    if (!s) throw new ShareGoneError();
    try {
      const res = await this.shareRequest(s, 'share.expire', { share: s.id, del: b64(s.del), ttl });
      s.expiresAt = res.expiresAt;
      s.ttl = ttl;
    } catch (err: any) {
      if (err.message !== 'unknown share') throw err;
      // gone from the relay (restarted without its data): gone here too
      this.shareList = this.shareList.filter((x) => x !== s);
      throw new ShareGoneError();
    } finally {
      this.saveShares();
      this.changed();
    }
  }

  /** Deletes a link of ours: it stops working at once. */
  async deleteShare(id: string) {
    const s = this.shareList.find((x) => x.id === id);
    if (!s) return;
    await this.shareRequest(s, 'share.delete', { share: s.id, del: b64(s.del) });
    this.shareList = this.shareList.filter((x) => x !== s);
    this.saveShares();
    this.changed();
  }

  // ------------------------------------------------------------ file requests

  /** The file requests of a group still open, newest first. */
  drops(groupId: string): DropView[] {
    const rt = this.runtimes.get(groupId);
    return rt ? this.dropViews(rt) : [];
  }

  private dropViews(rt: Runtime): DropView[] {
    const now = Date.now();
    return Object.entries(rt.g.state.drops ?? {})
      .filter(([, d]) => !d.gone && d.expiresAt > now)
      .map(([id, d]) => {
        const got = [...rt.items.values()].filter((e) => e.view.drop === id && !e.view.error);
        return {
          id,
          groupId: rt.g.id,
          url: dropUrl(this.linkOrigin ?? rt.g.relay, unb64(d.secret)),
          ...(d.msg ? { msg: d.msg } : {}),
          ttl: d.ttl,
          createdAt: d.createdAt,
          expiresAt: d.expiresAt,
          by: d.by,
          byName: rt.g.state.members[d.by]?.name ?? '?',
          mine: d.by === this.device.id,
          received: got.length,
          bytes: got.reduce((n, e) => n + (e.view.size ?? 0), 0),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  private dropView(rt: Runtime, id: string): DropView {
    const v = this.dropViews(rt).find((d) => d.id === id);
    if (!v) throw new DropGoneError();
    return v;
  }

  /** Changes a file request of the group, for every device (the most recent change wins). */
  private async putDrop(rt: Runtime, id: string, d: DropRecord) {
    rt.g.state = { ...rt.g.state, drops: { ...rt.g.state.drops, [id]: { ...d, at: Math.max(Date.now(), d.at + 1) } } };
    await this.pushState(rt);
  }

  /**
   * A new file request: a link for someone outside the group to send files to it, valid `ttl`
   * seconds. `msg`: shown on the page of the link. Not in local mode (contents go to the relay).
   */
  async createDrop(groupId: string, ttl = DROP_DEFAULT_TTL, msg = ''): Promise<DropView> {
    const rt = this.rt(groupId);
    if (localOnlyOf(rt.g.state)) throw new Error('local only');
    await this.whenReady(rt);
    const { id, record } = newDrop(this.device.id, ttl, msg.slice(0, DROP_MESSAGE_MAX));
    // the group knows its key first: what comes through it can always be opened
    await this.putDrop(rt, id, record);
    try {
      const res = await rt.conn.request('drop.create', {
        drop: id,
        info: sealDropInfo(record),
        ttl,
        itemTtl: ttlOf(rt),
      });
      await this.putDrop(rt, id, { ...rt.g.state.drops![id], expiresAt: res.expiresAt });
    } catch (err) {
      await this.putDrop(rt, id, { ...rt.g.state.drops![id], gone: true }).catch(() => {});
      throw err;
    }
    return this.dropView(rt, id);
  }

  /** A request about a file request, on its group's connection; gone from the relay: gone here too. */
  private async dropRequest(rt: Runtime, id: string, op: string, payload: Record<string, unknown> = {}) {
    try {
      return await rt.conn.request(op, { drop: id, ...payload });
    } catch (err: any) {
      if (err.message !== 'unknown drop') throw err;
      const d = rt.g.state.drops?.[id];
      if (d) await this.putDrop(rt, id, { ...d, gone: true });
      throw new DropGoneError();
    }
  }

  /** A file request lives `ttl` seconds more, from now. */
  async setDropTtl(groupId: string, id: string, ttl: number): Promise<DropView> {
    const rt = this.rt(groupId);
    const d = rt.g.state.drops?.[id];
    if (!d || d.gone) throw new DropGoneError();
    const res = await this.dropRequest(rt, id, 'drop.update', { ttl });
    await this.putDrop(rt, id, { ...rt.g.state.drops![id], ttl, expiresAt: res.expiresAt });
    return this.dropView(rt, id);
  }

  /** The message shown on the page of a file request ('' for none). */
  async setDropMessage(groupId: string, id: string, msg: string): Promise<DropView> {
    const rt = this.rt(groupId);
    const d = rt.g.state.drops?.[id];
    if (!d || d.gone) throw new DropGoneError();
    const next: DropRecord = { ...d };
    msg = msg.trim().slice(0, DROP_MESSAGE_MAX);
    if (msg) next.msg = msg;
    else delete next.msg;
    await this.dropRequest(rt, id, 'drop.update', { info: sealDropInfo(next) });
    await this.putDrop(rt, id, next);
    return this.dropView(rt, id);
  }

  /** Deletes a file request: nothing more comes through it. What came stays in the history. */
  async deleteDrop(groupId: string, id: string) {
    const rt = this.rt(groupId);
    const d = rt.g.state.drops?.[id];
    if (!d || d.gone) return;
    await rt.conn.request('drop.delete', { drop: id });
    await this.putDrop(rt, id, { ...d, gone: true });
  }

  /**
   * The group's retention changed: what comes through its requests follows (the history size is
   * kept by the devices, which know the pinned items).
   */
  private syncDrops(rt: Runtime) {
    const s = rt.g.state;
    for (const d of this.dropViews(rt)) {
      rt.conn.request('drop.update', { drop: d.id, itemTtl: s.ttl }).catch(() => {});
    }
  }

  /** Erases every group and the identity of this device (local only). */
  async reset() {
    for (const rt of [...this.runtimes.values()]) {
      await this.removeMember(rt.g.id, this.device.id).catch(() => this.wipeGroup(rt, false));
    }
    await this.host.kv.del('device');
    await this.host.kv.del('groups');
    await this.host.kv.del('shares');
    this.shareList = [];
  }
}

export { randomId };
