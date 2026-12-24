// The limits the relay enforces itself, whatever the app does (the free offer): 25 MB and
// 11 items per group (10, and a pinned one). Raw requests here: what a modified app could send.
//   RELAY=http://127.0.0.1:8080 node test/run.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/core/engine.ts';
import { MemoryKV } from '../src/core/storage.ts';
import { PUBLIC_RELAY } from '../src/core/relay.ts';
import { dropSecretOf, openDrop } from '../src/core/drop.ts';

const RELAY = process.env.RELAY ?? 'http://127.0.0.1:8080';
const MB = 1024 * 1024;
const LIMIT = 25 * MB;

async function until<T>(what: string, fn: () => Promise<T | undefined | false> | T | undefined | false, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + what);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function alone(kv = new MemoryKV()) {
  const e = await Engine.load({ kv, platform: 'mac', defaultName: 'Alice', defaultRelay: RELAY });
  e.start();
  const gid = e.groups[0]?.id ?? (await e.createGroup('Groupe'));
  await until('online', () => e.groups.find((g) => g.id === gid)?.status === 'online');
  const rt = (e as any).runtimes.get(gid);
  const request = (op: string, msg: object = {}, data?: Uint8Array) => rt.conn.request(op, msg, data);
  const space = async () => (await request('storage')).storage;
  return { e, gid, rt, request, space };
}

let seq = 0;
const raw = (over: object = {}) => ({ id: 'aaaaaaaa' + String(++seq).padStart(8, '0'), meta: 'bWV0YQ', sig: '', from: 'bbbbbbbbbbbbbbbb', chunks: 0, size: 0, ttl: 600, ...over });
const file = (size: number) => new Blob([new Uint8Array(size).fill(7)]);
const items = (e: Engine, gid: string) => e.groups.find((g) => g.id === gid)!.items;

test('quota: a group takes 25 MB at most, announced or really sent', { timeout: 60_000 }, async () => {
  const { e, request, space } = await alone();
  try {
    const empty = await space();
    assert.deepEqual([empty.group, empty.limit], [true, LIMIT]);

    // --- the announced size, reserved at once: two at the same time cannot both have the last bytes
    await assert.rejects(request('item.create', raw({ chunks: 26, size: 26 * MB })), /full/);
    const big = [raw({ chunks: 15, size: 15 * MB }), raw({ chunks: 15, size: 15 * MB })];
    const res = await Promise.allSettled(big.map((i) => request('item.create', i)));
    assert.deepEqual(res.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    const kept = big[res.findIndex((r) => r.status === 'fulfilled')];
    assert.ok((await space()).used >= 15 * MB);

    // --- the same id again, announced empty: refused, and it frees nothing
    await assert.rejects(request('item.create', { ...kept, size: 0 }), /exists/);
    assert.ok((await space()).used >= 15 * MB);

    // --- deleted: the space comes back
    await request('item.delete', { id: kept.id });
    assert.equal((await space()).used, empty.used);

    // --- announced empty, then filled: what really comes is counted
    const liar = raw({ chunks: 40, size: 0 });
    await request('item.create', liar);
    const chunk = new Uint8Array(MB);
    let stored = 0;
    await assert.rejects(async () => {
      for (let idx = 0; idx < 40; idx++, stored++) await request('chunk.put', { itemId: liar.id, idx }, chunk);
    }, /full/);
    assert.equal(stored, 24);
    // a chunk sent again (lost answer) counts once
    await request('chunk.put', { itemId: liar.id, idx: 3 }, chunk);
    assert.ok((await space()).used <= LIMIT);
    // a text still goes through
    await request('item.create', raw());
  } finally {
    e.stop();
  }
});

test('quota: 11 items at most, the oldest go; those that were pinned last, the new one never', { timeout: 60_000 }, async () => {
  const { e, request } = await alone();
  try {
    const all = [];
    for (let i = 0; i < 14; i++) {
      const it = raw();
      await request('item.create', it);
      if (i === 0) await request('item.pin', { id: it.id, data: 'cGlu' });
      all.push(it.id);
      await new Promise((r) => setTimeout(r, 3)); // one date each
    }
    const ids = (await request('items.list')).items.map((i: any) => i.id).sort();
    assert.deepEqual(ids, [all[0], ...all.slice(-10)].sort());
  } finally {
    e.stop();
  }
});

test('quota: the app says why, and a full history makes room for a new file', { timeout: 90_000 }, async () => {
  const { e, gid, rt, space } = await alone();
  try {
    await assert.rejects(e.sendBlob(gid, file(30 * MB), 'film.mp4', 'file'), /full/);
    assert.match([...e.transfers.values()].at(-1)!.error!, /25/);
    assert.equal(items(e, gid).length, 0);

    // ten files, no room left for an eleventh of the same size: the oldest leaves for it
    for (let i = 0; i < 10; i++) await e.sendBlob(gid, file(2.3 * MB), `photo${i}.jpg`, 'file');
    await until('ten files', () => items(e, gid).length === 10);
    await e.sendBlob(gid, file(2.3 * MB), 'photo10.jpg', 'file');
    await until('the oldest gone', () => items(e, gid).length === 10 && !items(e, gid).some((i) => i.name === 'photo0.jpg'));

    // too large even then: refused, nothing is lost
    await assert.rejects(e.sendBlob(gid, file(8 * MB), 'gros.bin', 'file'), /full/);
    assert.equal((await rt.conn.request('items.list')).items.length, 10);

    // the space shown follows
    const { used } = await space();
    await until('space shown', () => rt.storage.used === used);
    await e.clearAll(gid);
    assert.ok((await space()).used < MB);
  } finally {
    e.stop();
  }
});

test('quota: links and file requests count too, and follow a key rotation', { timeout: 90_000 }, async () => {
  const a = await alone();
  const others = [];
  try {
    for (const name of ['Pixel', 'iPad']) {
      const e = await Engine.load({ kv: new MemoryKV(), platform: 'android', defaultName: name, defaultRelay: RELAY });
      const inv = a.e.invite(a.gid, () => {});
      await new Promise((r) => setTimeout(r, 200));
      await e.join(inv.url);
      e.start();
      others.push(e);
    }
    await until('three members', () => a.e.groups[0].members.length === 3 && a.rt.bundles.size === 3);

    // deleted, but a link still needs it: it still counts, until the link goes
    const id = await a.e.sendBlob(a.gid, file(10 * MB), 'film.mp4', 'file');
    const share = await a.e.createShare(a.gid, id, 600);
    await a.e.deleteItem(a.gid, id);
    assert.ok((await a.space()).used > 10 * MB);
    await a.e.deleteShare(share.id);
    assert.ok((await a.space()).used < MB);

    // someone outside the group cannot go beyond either
    await a.e.sendBlob(a.gid, file(20 * MB), 'film2.mp4', 'file');
    const drop = await a.e.createDrop(a.gid, 3600);
    const guest = await openDrop(RELAY, dropSecretOf(drop.url)!);
    await assert.rejects(guest.send(file(6 * MB), { kind: 'file', ts: Date.now(), name: 'x.bin', size: 6 * MB }), /full/);
    guest.close();

    // the group's new room: same content, same space
    await a.e.removeMember(a.gid, others[1].device.id);
    const rt = await until('rotated', () => {
      const now = (a.e as any).runtimes.get(a.gid);
      return now !== a.rt && now.conn.status === 'online' && now.storage && now;
    });
    const after = (await rt.conn.request('storage')).storage;
    assert.ok(after.used > 20 * MB, `the history counts in the new room (${after.used})`);
    await assert.rejects(a.e.sendBlob(a.gid, file(6 * MB), 'trop.bin', 'file'), /full/);
  } finally {
    for (const e of [a.e, ...others]) e.stop();
  }
});

test('quota: only the public relay has the limits of the free version', { timeout: 30_000 }, async () => {
  const { e, gid, rt, space } = await alone();
  try {
    rt.storage = await space();
    const full = new Error('full');
    const said = () => [e.fullText(gid, full, 26 * MB), e.fullText(gid, full, MB), e.pinLimitError(gid).message];
    const relay = rt.g.relay;
    for (const text of said()) assert.doesNotMatch(text, /free version|version gratuite/);
    rt.g.relay = PUBLIC_RELAY;
    for (const text of said()) assert.match(text, /free version|version gratuite/);
    rt.g.relay = relay;
  } finally {
    e.stop();
  }
});

// RELAY_FULL: a relay with MAX_STORAGE=30m, soon full (docs/developpement.md)
const SMALL = process.env.RELAY_FULL;
test('relay full: new files refused and said so, texts and removals still go through', { timeout: 60_000, skip: !SMALL && 'RELAY_FULL not set' }, async () => {
  const started: Engine[] = [];
  const device = async (name: string) => {
    const e = await Engine.load({ kv: new MemoryKV(), platform: 'mac', defaultName: name, defaultRelay: SMALL! });
    started.push(e);
    e.start();
    return e;
  };
  try {
    // one group takes most of the relay, within its own 25 MB
    const a = await device('Alice');
    const big = await a.createGroup('A');
    const film = await a.sendBlob(big, file(20 * MB), 'film.mp4', 'file');

    // another group, almost empty, with three devices
    const b = await device('Bob');
    const gid = await b.createGroup('B');
    const others = [];
    for (const name of ['Pixel', 'iPad']) {
      const e = await device(name);
      const inv = b.invite(gid, () => {});
      await new Promise((r) => setTimeout(r, 200));
      await e.join(inv.url);
      others.push(e);
    }
    await until('three members', () => b.groups[0].members.length === 3 && (b as any).runtimes.get(gid).bundles.size === 3);
    const err: any = await b.sendBlob(gid, file(8 * MB), 'photo.jpg', 'file').then(() => null, (e) => e);
    assert.deepEqual([err?.message, err?.why], ['full', 'relay']);
    const said = b.fullText(gid, err);
    assert.match([...b.transfers.values()].at(-1)!.error!, new RegExp(said));
    // the public relay says what it is
    const rt = (b as any).runtimes.get(gid);
    const relay = rt.g.relay;
    rt.g.relay = PUBLIC_RELAY;
    assert.notEqual(b.fullText(gid, err), said);
    rt.g.relay = relay;

    // a text, then a device removed (its new keys go through the relay)
    await b.sendText(gid, 'ça passe');
    await b.removeMember(gid, others[1].device.id);
    await until('the other one follows', () => others[0].groups[0]?.members.length === 2 && items(others[0], gid).some((i) => i.text === 'ça passe'));

    // room again: the file goes through
    await a.deleteItem(big, film);
    await new Promise((r) => setTimeout(r, 1100)); // the relay measures its memory once a second
    await b.sendBlob(gid, file(8 * MB), 'photo.jpg', 'file');
  } finally {
    for (const e of started) e.stop();
  }
});
