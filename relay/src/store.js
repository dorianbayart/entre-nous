// Everything the relay keeps, in Redis. The relay only ever sees opaque, end-to-end
// encrypted blobs: rooms are identified by sha256(roomKey), never by the key itself.
//
//   r:{room}:state          hash  { v, blob }      encrypted group state, versioned
//   r:{room}:gone           string                 the group was dissolved
//   r:{room}:pk             hash  device -> bundle signed public prekeys
//   r:{room}:items          zset  item id -> expiresAt (ms)
//   r:{room}:i:{id}         hash  { meta, sig, from, chunks, size, ttl, createdAt, expiresAt, complete,
//                                   have, progressAt, local, note?, live?, updatedAt? }  local: content
//                                   never uploaded, devices fetch it from the sender directly  have: chunks received
//                                   so far (an item is listed while it is being uploaded); note: live
//                                   note (not counted in the history size), live = its latest text
//                                   a:{device}: that device's receipt (delivered, read), sealed with
//                                   the item key: it lives and moves with the item
//                                   pin: pinned or not, sealed with the item key (the relay cannot
//                                   tell which items are pinned); it lives and moves with the item
//                                   bytes: size of the chunks received so far
//   r:{room}:c:{id}:{idx}   bytes one encrypted chunk
//   r:{room}:use            hash  entry -> bytes: what the group takes on the relay, for its quota.
//                                   m:{id} an item's header (and live text), c:{id} its chunks (the size
//                                   announced, then what really came if larger), s:{share}, d:{drop}
//   r:{room}:until          zset  entry -> when it stops counting (ms)
//   r:{room}:sh:{id}        zset  share id -> expiresAt (ms): the share links of an item
//   s:{share}               hash  { room, item, header, chunks, size, box, del, createdAt, expiresAt }
//                                   a share link: read access to one item for people outside the
//                                   group. header: the item's encrypted header; box: the item key,
//                                   sealed with a key only the link holds; del: sha256 of the secret
//                                   that deletes it (kept by the device that made it)
//   r:{room}:drops          set   the file requests of the room
//   d:{drop}                hash  { room, info, itemTtl, max, createdAt, expiresAt }
//                                   a file request: people outside the group send items to the room
//                                   through it. info: its public key and message, sealed with a key
//                                   only the link holds; itemTtl: the group's retention, for what
//                                   is sent through it (max: no longer used, the devices keep the
//                                   history size, sparing the pinned items)
//
// The chunks of a shared item live as long as the item or its last share link, whichever ends
// last: an item may leave the group (expiry, deletion) while a link to it still works.

const ROOM_IDLE_TTL = 30 * 24 * 3600; // a group unused for 30 days is forgotten (devices keep their copy)

const CAS_STATE = `
local cur = tonumber(redis.call('HGET', KEYS[1], 'v') or '0')
if tonumber(ARGV[1]) <= cur then return cur end
redis.call('HSET', KEYS[1], 'v', ARGV[1], 'blob', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return -1`;

// a receipt or a pin only for an item that is still there (HSET on a gone key would recreate it, forever)
const PUT_FIELD = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
return 1`;

// What the group takes, without the entries that are over. KEYS: use, until; `now` in ARGV[1].
const USED = `
local function used()
  for _, f in ipairs(redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', ARGV[1])) do
    redis.call('HDEL', KEYS[1], f)
    redis.call('ZREM', KEYS[2], f)
  end
  local sum = 0
  for _, n in ipairs(redis.call('HVALS', KEYS[1])) do sum = sum + tonumber(n) end
  return sum
end
local function keep()
  local last = redis.call('ZRANGE', KEYS[2], -1, -1, 'WITHSCORES')
  if last[2] then
    redis.call('PEXPIREAT', KEYS[1], last[2])
    redis.call('PEXPIREAT', KEYS[2], last[2])
  end
end`;

const USAGE = USED + `
return used()`;

// ARGV: now, limit (0: none), exact ('1': an entry may shrink), then entry, bytes (-1: freed), until...
// All the entries or none, in one go: two uploads at once cannot both take the last bytes.
const RESERVE = USED + `
local sum, extra, set = used(), 0, {}
for i = 4, #ARGV, 3 do
  local old, new = tonumber(redis.call('HGET', KEYS[1], ARGV[i]) or '0'), tonumber(ARGV[i + 1])
  if new < 0 then new = 0 elseif ARGV[3] ~= '1' and old > new then new = old end
  extra = extra + new - old
  set[i] = new
end
local limit = tonumber(ARGV[2])
if limit > 0 and extra > 0 and sum + extra > limit then return 0 end
for i = 4, #ARGV, 3 do
  redis.call('HSET', KEYS[1], ARGV[i], string.format('%.0f', set[i]))
  redis.call('ZADD', KEYS[2], ARGV[i + 2], ARGV[i])
end
keep()
return 1`;

// KEYS: use, until, chunk, item; ARGV: now, limit, entry, expiry, data. The announced size is
// only a promise: what really comes is counted. Returns the chunks received, -1 (item gone), -2 (full).
const PUT_CHUNK = USED + `
if redis.call('EXISTS', KEYS[4]) == 0 then return -1 end
local isNew = redis.call('EXISTS', KEYS[3]) == 0
local bytes = tonumber(redis.call('HGET', KEYS[4], 'bytes') or '0') - redis.call('STRLEN', KEYS[3]) + #ARGV[5]
local reserved = tonumber(redis.call('HGET', KEYS[1], ARGV[3]) or '0')
local limit = tonumber(ARGV[2])
if bytes > reserved and limit > 0 and used() + bytes - reserved > limit then return -2 end
redis.call('SET', KEYS[3], ARGV[5], 'PXAT', ARGV[4])
redis.call('HSET', KEYS[4], 'bytes', string.format('%.0f', bytes))
if bytes > reserved then
  redis.call('HSET', KEYS[1], ARGV[3], string.format('%.0f', bytes))
  redis.call('ZADD', KEYS[2], ARGV[4], ARGV[3])
  keep()
end
if isNew then
  redis.call('HINCRBY', KEYS[4], 'have', 1)
  redis.call('HSET', KEYS[4], 'progressAt', ARGV[1])
end
return tonumber(redis.call('HGET', KEYS[4], 'have'))`;

// Texts, live notes and key rotations still go through when files fill the group's space.
const SMALL_MARGIN = 1024 * 1024;

export class Store {
  /**
   * @param {import('ioredis').Redis} redis
   * @param {{ groupStorage?: number }} limits groupStorage: bytes a group can take, 0 = unlimited
   */
  constructor(redis, { groupStorage = 0 } = {}) {
    this.redis = redis;
    this.groupStorage = groupStorage;
    redis.defineCommand('groupUsage', { numberOfKeys: 2, lua: USAGE });
    redis.defineCommand('groupReserve', { numberOfKeys: 2, lua: RESERVE });
    redis.defineCommand('putChunk', { numberOfKeys: 4, lua: PUT_CHUNK });
    redis.defineCommand('casState', { numberOfKeys: 1, lua: CAS_STATE });
    redis.defineCommand('putField', { numberOfKeys: 1, lua: PUT_FIELD });
  }

  k(room, ...parts) {
    return ['r', room, ...parts].join(':');
  }

  async touchRoom(room) {
    await this.redis
      .multi()
      .expire(this.k(room, 'state'), ROOM_IDLE_TTL)
      .expire(this.k(room, 'pk'), ROOM_IDLE_TTL)
      .exec();
  }

  // ---- space taken by a group ----

  /** Bytes the group takes on the relay. */
  async usage(room) {
    return Number(await this.redis.groupUsage(this.k(room, 'use'), this.k(room, 'until'), Date.now()));
  }

  /** Counts entries ([entry, bytes, until]) in the group's space, all or none; throws "full". */
  async reserve(room, entries, { limit = this.groupStorage, exact = false } = {}) {
    const ok = await this.redis.groupReserve(
      this.k(room, 'use'), this.k(room, 'until'), Date.now(), limit, exact ? 1 : 0, ...entries.flat(),
    );
    if (Number(ok) !== 1) throw new Error('full');
  }

  get smallLimit() {
    return this.groupStorage && this.groupStorage + SMALL_MARGIN;
  }

  /** An entry already counted now lasts until `until`. */
  async hold(room, entry, until) {
    if (await this.redis.hexists(this.k(room, 'use'), entry)) await this.reserve(room, [[entry, 0, until]], { limit: 0 });
  }

  async release(room, ...entries) {
    if (!entries.length) return;
    await this.redis.multi().hdel(this.k(room, 'use'), ...entries).zrem(this.k(room, 'until'), ...entries).exec();
  }

  /** Entries that follow the group to its new room. */
  async moveUse(room, to, entries) {
    if (!entries.length) return;
    const bytes = await this.redis.hmget(this.k(room, 'use'), ...entries);
    const until = await this.redis.zmscore(this.k(room, 'until'), ...entries);
    const known = entries.map((e, i) => [e, bytes[i], until[i]]).filter(([, b, u]) => b !== null && u !== null);
    if (known.length) await this.reserve(to, known, { limit: 0 });
    await this.release(room, ...entries);
  }

  // ---- group state ----

  async getState(room) {
    const [state, gone] = await Promise.all([
      this.redis.hgetall(this.k(room, 'state')),
      this.redis.exists(this.k(room, 'gone')),
    ]);
    return { state: state.v ? { v: Number(state.v), blob: state.blob } : null, gone: gone === 1 };
  }

  /** Writes the state if `v` is newer. Returns null on success, or the current state on conflict. */
  async putState(room, v, blob) {
    const res = await this.redis.casState(this.k(room, 'state'), v, blob, ROOM_IDLE_TTL);
    if (Number(res) === -1) return null;
    return (await this.getState(room)).state;
  }

  // ---- prekeys ----

  async putPrekey(room, device, bundle) {
    await this.redis.multi().hset(this.k(room, 'pk'), device, bundle).expire(this.k(room, 'pk'), ROOM_IDLE_TTL).exec();
  }

  async listPrekeys(room) {
    return this.redis.hgetall(this.k(room, 'pk'));
  }

  async deletePrekey(room, device) {
    await this.redis.hdel(this.k(room, 'pk'), device);
  }

  // ---- items ----

  async createItem(room, { id, meta, sig, from, chunks, size, ttl, note, local, replaces = [] }) {
    const key = this.k(room, 'i', id);
    if (await this.redis.exists(key)) throw new Error('exists');
    const createdAt = Date.now();
    const expiresAt = createdAt + ttl * 1000;
    const entries = [['m:' + id, meta.length, expiresAt]];
    if (chunks > 0 && !local) entries.push(['c:' + id, size, expiresAt]);
    // the items it replaces give their space back in the same go (their chunks, unless a link needs them)
    for (const old of replaces) {
      entries.push(['m:' + old, -1, expiresAt]);
      if (!(await this.sharedUntil(room, old))) entries.push(['c:' + old, -1, expiresAt]);
    }
    await this.reserve(room, entries, { limit: chunks > 0 && !local ? this.groupStorage : this.smallLimit });
    await this.redis
      .multi()
      .hset(key, {
        meta, sig, from, chunks, size, ttl, createdAt, expiresAt,
        // local: the content stays on the sender, devices fetch it directly (never uploaded)
        complete: chunks === 0 || local ? 1 : 0, have: 0, progressAt: createdAt, note: note ? 1 : 0, local: local ? 1 : 0,
      })
      .pexpireat(key, expiresAt)
      .zadd(this.k(room, 'items'), expiresAt, id)
      .exec();
    this.stored(meta.length);
    for (const old of replaces) await this.deleteItem(room, old);
    return { createdAt, expiresAt };
  }

  async getItem(room, id) {
    const h = await this.redis.hgetall(this.k(room, 'i', id));
    if (!h.meta) return null;
    const item = {
      id,
      meta: h.meta,
      sig: h.sig,
      from: h.from,
      chunks: Number(h.chunks),
      size: Number(h.size),
      createdAt: Number(h.createdAt),
      expiresAt: Number(h.expiresAt),
      complete: h.complete === '1',
    };
    if (h.local === '1') item.local = true;
    if (!item.complete) {
      item.have = Number(h.have) || 0;
      item.progressAt = Number(h.progressAt) || item.createdAt;
    }
    if (h.live) {
      item.live = h.live;
      item.updatedAt = Number(h.updatedAt);
    }
    const acks = Object.entries(h).filter(([k]) => k.startsWith('a:'));
    if (acks.length) item.acks = Object.fromEntries(acks.map(([k, v]) => [k.slice(2), v]));
    if (h.pin) item.pin = h.pin;
    return item;
  }

  /** A device's receipt for an item (replaces its previous one). False: the item is gone. */
  async putAck(room, id, device, data) {
    return (await this.redis.putField(this.k(room, 'i', id), 'a:' + device, data)) === 1;
  }

  /** Pinned or not (replaces the previous state). False: the item is gone. */
  async putPin(room, id, data) {
    return (await this.redis.putField(this.k(room, 'i', id), 'pin', data)) === 1;
  }

  /** Live note: replaces its encrypted text; the retention restarts from now. */
  async putLive(room, id, data) {
    const key = this.k(room, 'i', id);
    const h = await this.redis.hmget(key, 'chunks', 'ttl', 'meta');
    if (h[0] !== '0' || !h[1]) throw new Error('unknown item');
    const updatedAt = Date.now();
    const expiresAt = updatedAt + Number(h[1]) * 1000;
    await this.reserve(room, [['m:' + id, h[2].length + data.length, expiresAt]], { limit: this.smallLimit, exact: true });
    await this.redis
      .multi()
      .hset(key, { live: data, updatedAt, expiresAt })
      .pexpireat(key, expiresAt)
      .zadd(this.k(room, 'items'), expiresAt, id)
      .exec();
    return { updatedAt, expiresAt };
  }

  /** A local item goes to the relay after all: its chunks are now expected. */
  async publishItem(room, id, size) {
    const key = this.k(room, 'i', id);
    const h = await this.redis.hmget(key, 'local', 'meta', 'expiresAt');
    if (!h[1]) throw new Error('unknown item');
    if (h[0] !== '1') throw new Error('not local');
    await this.reserve(room, [['c:' + id, size, h[2]]]);
    await this.redis.hset(key, { local: 0, complete: 0, have: 0, progressAt: Date.now(), size });
    return this.getItem(room, id);
  }

  /** Stores a chunk. Returns the number of chunks received so far. */
  async putChunk(room, id, idx, data) {
    const item = await this.getItem(room, id);
    if (!item) throw new Error('unknown item');
    if (item.complete) throw new Error('item already complete');
    if (!(idx >= 0 && idx < item.chunks)) throw new Error('bad chunk index');
    // a chunk sent again after a reconnection is not counted twice
    const have = Number(
      await this.redis.putChunk(
        this.k(room, 'use'), this.k(room, 'until'), this.k(room, 'c', id, idx), this.k(room, 'i', id),
        Date.now(), this.groupStorage, 'c:' + id, item.expiresAt, data,
      ),
    );
    if (have === -1) throw new Error('unknown item');
    if (have === -2) throw new Error('full');
    this.stored(data.length);
    return have;
  }

  async haveChunks(room, id, chunks) {
    if (chunks === 0) return [];
    const pipe = this.redis.pipeline();
    for (let i = 0; i < chunks; i++) pipe.exists(this.k(room, 'c', id, i));
    const res = await pipe.exec();
    return res.map(([, n], i) => (n === 1 ? i : -1)).filter((i) => i >= 0);
  }

  async commitItem(room, id) {
    const item = await this.getItem(room, id);
    if (!item) throw new Error('unknown item');
    const have = await this.haveChunks(room, id, item.chunks);
    if (have.length !== item.chunks) throw new Error('missing chunks');
    await this.redis.hset(this.k(room, 'i', id), 'complete', 1);
    item.complete = true;
    return item;
  }

  async getChunk(room, id, idx) {
    return this.redis.getBuffer(this.k(room, 'c', id, idx));
  }

  async listItems(room) {
    const zkey = this.k(room, 'items');
    await this.redis.zremrangebyscore(zkey, '-inf', Date.now());
    const ids = await this.redis.zrange(zkey, 0, -1);
    const items = await Promise.all(ids.map((id) => this.getItem(room, id)));
    return items.filter(Boolean); // items being uploaded too: they show their progress
  }

  async deleteItem(room, id) {
    const item = await this.getItem(room, id);
    await this.redis.multi().del(this.k(room, 'i', id)).zrem(this.k(room, 'items'), id).exec();
    await this.release(room, 'm:' + id);
    // its chunks stay for the share links that still need them
    if (item) await this.retainChunks(room, id, item.chunks, 0);
    return !!item;
  }

  // ---- share links ----

  /** When the last live share link of an item ends (0: none). */
  async sharedUntil(room, id) {
    const zkey = this.k(room, 'sh', id);
    await this.redis.zremrangebyscore(zkey, '-inf', Date.now());
    const last = await this.redis.zrange(zkey, -1, -1, 'WITHSCORES');
    return last.length ? Number(last[1]) : 0;
  }

  /**
   * The chunks of an item live until `itemExpiresAt` (0: the item is gone) or until its last
   * share link ends; when both are over, they are deleted.
   */
  async retainChunks(room, id, chunks, itemExpiresAt) {
    const until = Math.max(itemExpiresAt, await this.sharedUntil(room, id));
    const keys = [...Array(chunks).keys()].map((i) => this.k(room, 'c', id, i));
    if (until <= Date.now()) {
      await this.redis.del(this.k(room, 'sh', id), ...keys);
      await this.release(room, 'c:' + id);
      return;
    }
    await this.hold(room, 'c:' + id, until);
    const multi = this.redis.multi();
    for (const key of keys) multi.pexpireat(key, until);
    multi.pexpireat(this.k(room, 'sh', id), until);
    await multi.exec();
  }

  /** A share link to a complete item of `room`, until `expiresAt`. */
  async createShare(room, { share, item: id, header, box, del, expiresAt }) {
    const key = 's:' + share;
    if (await this.redis.exists(key)) throw new Error('exists');
    const item = await this.getItem(room, id);
    if (!item) throw new Error('unknown item');
    const note = (await this.redis.hget(this.k(room, 'i', id), 'note')) === '1';
    if (!item.complete || item.local || note) throw new Error('not shareable');
    const createdAt = Date.now();
    await this.reserve(room, [['s:' + share, header.length + box.length, expiresAt]], { limit: this.smallLimit });
    await this.redis
      .multi()
      .hset(key, { room, item: id, header, chunks: item.chunks, size: item.size, box, del, createdAt, expiresAt })
      .pexpireat(key, expiresAt)
      .zadd(this.k(room, 'sh', id), expiresAt, share)
      .exec();
    await this.retainChunks(room, id, item.chunks, item.expiresAt);
    return { createdAt, expiresAt };
  }

  async getShare(share) {
    const h = await this.redis.hgetall('s:' + share);
    if (!h.room) return null;
    return {
      room: h.room,
      item: h.item,
      header: h.header,
      chunks: Number(h.chunks),
      size: Number(h.size),
      box: h.box,
      del: h.del,
      createdAt: Number(h.createdAt),
      expiresAt: Number(h.expiresAt),
    };
  }

  /** New end of a share link (shorter or longer); its chunks follow. */
  async setShareExpiry(share, expiresAt) {
    const s = await this.getShare(share);
    if (!s) throw new Error('unknown share');
    await this.redis
      .multi()
      .hset('s:' + share, 'expiresAt', expiresAt)
      .pexpireat('s:' + share, expiresAt)
      .zadd(this.k(s.room, 'sh', s.item), expiresAt, share)
      .exec();
    await this.hold(s.room, 's:' + share, expiresAt);
    const item = await this.getItem(s.room, s.item);
    await this.retainChunks(s.room, s.item, s.chunks, item?.expiresAt ?? 0);
  }

  async deleteShare(share) {
    const s = await this.getShare(share);
    if (!s) return false;
    await this.redis.multi().del('s:' + share).zrem(this.k(s.room, 'sh', s.item), share).exec();
    await this.release(s.room, 's:' + share);
    const item = await this.getItem(s.room, s.item);
    await this.retainChunks(s.room, s.item, s.chunks, item?.expiresAt ?? 0);
    return true;
  }

  // ---- file requests ----

  /** `keepUntil`: past its end, a file request stays a while for the uploads under way. */
  async createDrop(room, { drop, info, itemTtl, max, expiresAt, keepUntil }) {
    const key = 'd:' + drop;
    if (await this.redis.exists(key)) throw new Error('exists');
    const createdAt = Date.now();
    await this.reserve(room, [['d:' + drop, info.length, keepUntil]], { limit: this.smallLimit });
    await this.redis
      .multi()
      .hset(key, { room, info, itemTtl, max, createdAt, expiresAt })
      .pexpireat(key, keepUntil)
      .sadd(this.k(room, 'drops'), drop)
      .expire(this.k(room, 'drops'), ROOM_IDLE_TTL)
      .exec();
    return { createdAt, expiresAt };
  }

  async getDrop(drop) {
    const h = await this.redis.hgetall('d:' + drop);
    if (!h.room) return null;
    return {
      room: h.room,
      info: h.info,
      itemTtl: Number(h.itemTtl),
      max: Number(h.max) || 0,
      createdAt: Number(h.createdAt),
      expiresAt: Number(h.expiresAt),
    };
  }

  /** Changes a file request: its message, its end, the group's settings. */
  async updateDrop(drop, fields, keepUntil) {
    const key = 'd:' + drop;
    const m = this.redis.multi().hset(key, fields);
    if (keepUntil) m.pexpireat(key, keepUntil);
    await m.exec();
    const d = keepUntil && (await this.getDrop(drop));
    if (d) await this.hold(d.room, 'd:' + drop, keepUntil);
  }

  async deleteDrop(drop) {
    const d = await this.getDrop(drop);
    if (!d) return false;
    await this.redis.multi().del('d:' + drop).srem(this.k(d.room, 'drops'), drop).exec();
    await this.release(d.room, 'd:' + drop);
    return true;
  }

  /** Keeps the `max` most recent items (live notes aside). Returns the deleted ids. */
  async trimItems(room, max) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1);
    if (ids.length <= max) return [];
    const pipe = this.redis.pipeline();
    for (const id of ids) pipe.hmget(this.k(room, 'i', id), 'createdAt', 'note');
    const rows = (await pipe.exec()).map(([, r], i) => ({ id: ids[i], createdAt: Number(r[0]), note: r[1] === '1' }));
    const old = rows
      .filter((r) => !r.note && r.createdAt)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(max)
      .map((r) => r.id);
    for (const id of old) await this.deleteItem(room, id);
    return old;
  }

  /**
   * At most `max` items in the room (live notes aside), pinned ones included: the devices keep a
   * smaller history themselves, this holds whatever they do. The relay cannot tell what is
   * pinned, only which items never were: the oldest of those go first, never `latest`.
   */
  async capItems(room, max, latest) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1);
    if (ids.length <= max) return [];
    const pipe = this.redis.pipeline();
    for (const id of ids) pipe.hmget(this.k(room, 'i', id), 'createdAt', 'note', 'pin');
    const rows = (await pipe.exec())
      .map(([, r], i) => ({ id: ids[i], createdAt: Number(r[0]), note: r[1] === '1', pin: r[2] ? 1 : 0 }))
      .filter((r) => !r.note && r.createdAt);
    const old = rows
      .filter((r) => r.id !== latest)
      .sort((a, b) => a.pin - b.pin || a.createdAt - b.createdAt)
      .slice(0, Math.max(0, rows.length - max))
      .map((r) => r.id);
    for (const id of old) await this.deleteItem(room, id);
    return old;
  }

  /** Deletes every item of the room (history and live note), keeps the group. */
  async clearItems(room) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1);
    for (const id of ids) await this.deleteItem(room, id);
    return ids.length;
  }

  /** Shortens the lifetime of existing items to createdAt + ttl (never lengthens it). */
  async shortenItems(room, ttl) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1);
    let changed = 0;
    for (const id of ids) {
      const item = await this.getItem(room, id);
      if (!item) continue;
      const expiresAt = (item.updatedAt || item.createdAt) + ttl * 1000;
      if (expiresAt >= item.expiresAt) continue;
      if (expiresAt <= Date.now()) {
        await this.deleteItem(room, id);
      } else {
        await this.redis
          .multi()
          .hset(this.k(room, 'i', id), { expiresAt, ttl })
          .pexpireat(this.k(room, 'i', id), expiresAt)
          .zadd(this.k(room, 'items'), expiresAt, id)
          .exec();
        await this.hold(room, 'm:' + id, expiresAt);
        await this.retainChunks(room, id, item.chunks, expiresAt);
      }
      changed++;
    }
    return changed;
  }

  /** Deletes every item except `keep`, all prekeys and the state (after a key rotation). */
  /**
   * Moves the history to another room (the group after a key rotation): items and their
   * chunks keep their ids, ciphertexts and lifetimes. `except` stays behind.
   */
  async moveItems(room, to, except = []) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1, 'WITHSCORES');
    let moved = 0;
    for (let i = 0; i < ids.length; i += 2) {
      const id = ids[i];
      const expiresAt = Number(ids[i + 1]);
      if (except.includes(id)) continue;
      const item = await this.getItem(room, id);
      if (!item) continue;
      const m = this.redis.multi().rename(this.k(room, 'i', id), this.k(to, 'i', id));
      for (let c = 0; c < item.chunks; c++) {
        if (await this.redis.exists(this.k(room, 'c', id, c))) m.rename(this.k(room, 'c', id, c), this.k(to, 'c', id, c));
      }
      m.zadd(this.k(to, 'items'), expiresAt, id).zrem(this.k(room, 'items'), id);
      // its share links follow it
      const shares = await this.redis.zrange(this.k(room, 'sh', id), 0, -1);
      if (shares.length) m.rename(this.k(room, 'sh', id), this.k(to, 'sh', id));
      for (const share of shares) m.hset('s:' + share, 'room', to);
      await m.exec();
      await this.moveUse(room, to, ['m:' + id, 'c:' + id, ...shares.map((share) => 's:' + share)]);
      moved++;
    }
    // the file requests follow the group
    const drops = await this.redis.smembers(this.k(room, 'drops'));
    if (drops.length) {
      const m = this.redis.multi();
      for (const drop of drops) if (await this.redis.exists('d:' + drop)) m.hset('d:' + drop, 'room', to).sadd(this.k(to, 'drops'), drop);
      m.expire(this.k(to, 'drops'), ROOM_IDLE_TTL).del(this.k(room, 'drops'));
      await m.exec();
      await this.moveUse(room, to, drops.map((d) => 'd:' + d));
    }
    return moved;
  }

  async purgeRoom(room, keep = []) {
    const ids = await this.redis.zrange(this.k(room, 'items'), 0, -1);
    for (const id of ids) if (!keep.includes(id)) await this.deleteItem(room, id);
    const drops = await this.redis.smembers(this.k(room, 'drops'));
    await this.redis.del(this.k(room, 'pk'), this.k(room, 'state'), this.k(room, 'drops'), ...drops.map((d) => 'd:' + d));
    await this.release(room, ...drops.map((d) => 'd:' + d));
  }

  /** Dissolves the group: deletes everything, and leaves a "gone" marker for latecomers. */
  async deleteRoom(room) {
    await this.purgeRoom(room);
    await this.redis.del(this.k(room, 'items'));
    await this.redis.set(this.k(room, 'gone'), 1, 'EX', ROOM_IDLE_TTL);
  }

  /** Is any content (item, live note, share link) or file request still held, in any group? */
  async hasItems() {
    for (const pattern of ['r:*:i:*', 's:*', 'd:*']) {
      let cursor = '0';
      do {
        const [next, keys] = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 1000);
        if (keys.length) return true;
        cursor = next;
      } while (cursor !== '0');
    }
    return false;
  }

  /** Bytes just stored: counted at once, until the next measure. */
  stored(bytes) {
    if (this._mem) this._mem.bytes += bytes;
  }

  /** Bytes used by Redis, measured once a second at most (checked on every chunk). */
  async usedMemory() {
    const now = Date.now();
    if (this._mem && now - this._mem.at < 1000) return this._mem.bytes;
    const info = await this.redis.info('memory');
    const bytes = Number(/used_memory:(\d+)/.exec(info)?.[1] ?? 0);
    this._mem = { at: now, bytes };
    return bytes;
  }
}
