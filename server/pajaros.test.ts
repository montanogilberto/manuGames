import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARRY, fishAt, liftAt, PER_SCHOOL, SCHOOLS, sitesOf, soar, type Nest, type PajarosView } from '../shared/arcade/pajaros.ts';
import { BIRD, COUNTDOWN_MS, floorAt, groundAt, IDLE, MAPS, startFlyer, STEP, WORLD_R, type Input, type MapId } from '../shared/arcade/vuelo.ts';
import { Fishing, pajaros } from './arcade/pajaros.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const maps = Object.keys(MAPS) as MapId[];
const names = (n: number) => Array.from({ length: n }, (_, i) => `Ave ${i}`);
const START = Math.round(COUNTDOWN_MS / 1000 / STEP);
const wait = (m: Fishing, steps: number) => { for (let i = 0; i < steps; i++) m.step(); };
/** A match of people only, already started. */
const started = (n: number, map: MapId = 'islas') => { const m = new Fishing(names(n), n, map, 2, 0.5, dice(1)); for (const b of m.birds) b.begun = true; wait(m, START); return m; };
/** Puts a bird somewhere and lets one step pass without moving it. */
const put = (m: Fishing, seat: number, x: number, y: number, z: number, v = 21) => { Object.assign(m.birds[seat]!.k, { x, y, z, v }); };

test('fish are always in the sea, and nests in clear air', () => {
  for (const map of maps) {
    const { nests, schools, thermals } = sitesOf(map);
    assert.equal(schools.length, SCHOOLS, map);
    for (let s = 0; s < SCHOOLS; s++) for (let i = 0; i <= PER_SCHOOL; i++) for (let ms = 0; ms < 60_000; ms += 700) {
      const f = fishAt(map, s, i, ms);
      assert.ok(groundAt(map, f.x, f.z) < Math.min(-0.8, f.y), `${map}: fish ${s}/${i} is in the ground`);
    }
    assert.equal(nests.length, 6);
    for (const [i, n] of nests.entries()) {
      assert.ok(Math.hypot(n.x, n.z) < WORLD_R - 100);
      for (let a = 0; a < 6.28; a += 0.3) for (const r of [0, 6, 12, 20]) assert.ok(n.y - floorAt(map, n.x + Math.cos(a) * r, n.z + Math.sin(a) * r) > 3, `${map}: nest ${i} is inside a hill`);
      for (const o of nests.slice(i + 1)) assert.ok(Math.hypot(o.x - n.x, o.z - n.z) > 60);
    }
    for (const t of thermals) {
      assert.ok(liftAt(map, t.x, t.base + 5, t.z) > BIRD.sink + 5);
      assert.equal(liftAt(map, t.x, t.top + 1, t.z), 0);
    }
  }
});

test('a bird that only turns inside a thermal goes up', () => {
  const t = sitesOf('islas').thermals[0]!;
  const k = startFlyer(t.x + 7, 12, t.z, 0, BIRD);
  for (let i = 0; i < 240; i++) soar(k, [1, 0, 0, 0], 'islas', 0);
  assert.ok(k.y > 20, `${k.y}`);
});

test('the computer alone plays the three maps and everyone ends with a place', () => {
  for (const map of maps) for (const skill of [0.5, 0, 1]) {
    const m = new Fishing(names(6), 0, map, 2, skill, dice(7));
    let n = 0;
    while (!m.results() && n < 20_000) { m.step(); n++; for (const b of m.birds) assert.ok(Number.isFinite(b.k.x + b.k.y + b.k.z) && b.fish.length <= CARRY); }
    const r = m.results()!;
    assert.equal(n, Math.round((120_000 + COUNTDOWN_MS) / 1000 / STEP), map);
    const total = r.reduce((sum, { score }) => sum + score, 0);
    assert.ok(total >= (skill ? 12 : 4), `${map} ${skill}: only ${total} fish`);
    assert.deepEqual(r.map((o) => o.seat).sort(), [0, 1, 2, 3, 4, 5]);
    assert.equal(r[0]!.place, 1);
    if (process.env.SHOW) console.log(map, skill, r.map((o) => o.note).join(' | '));
  }
});

test('the page and the server get the same bird from the same inputs', () => {
  for (const map of maps) {
    const m = started(1, map);
    const mine = structuredClone(m.birds[0]!.k);
    const rand = dice(3);
    let n = 0;
    for (let s = 0; s < 300; s++) {
      const i: Input[] = [0, 1, 2].map(() => [Math.round((rand() * 2 - 1) * 100) / 100, Math.round((rand() * 2 - 1) * 100) / 100, rand() < 0.4 ? 1 : 0, 0]);
      const fish = m.birds[0]!.fish.length;
      for (const input of i) soar(mine, input, map, fish);
      n += 3;
      m.act(0, JSON.parse(JSON.stringify({ n, i })) as Record<string, unknown>);
      wait(m, 3);
      const v = JSON.parse(JSON.stringify(m.view(0))) as PajarosView;
      assert.equal(v.mine!.ack, n);
      if (m.birds[0]!.fish.length !== fish) { Object.assign(mine, v.mine!.k); continue; }
      assert.deepEqual(v.mine!.k, mine);
    }
  }
});

test('nobody flies faster than the match', () => {
  const m = started(2);
  const { x, z } = m.birds[0]!.k;
  let n = 0;
  // Four times more steps than there is time for.
  for (let s = 0; s < 100; s++) { n += 12; m.act(0, { n, i: Array.from({ length: 12 }, () => [0, 0, 0, 0]) }); wait(m, 3); }
  const { k } = m.birds[0]!;
  // Without flapping, the wings cannot give more than the usual speed on the flat.
  assert.ok(Math.hypot(k.x - x, k.z - z) <= 300 * STEP * BIRD.top);
  assert.ok(Math.hypot(k.x - x, k.z - z) <= (300 + 1) * STEP * BIRD.cruise * 1.05, `${Math.hypot(k.x - x, k.z - z)}`);
  // Silence does not save steps for later either.
  wait(m, 120);
  assert.ok(m.birds[1]!.credit <= 1);
});

test('catching: up to three, only near the water, and the fish come back later', () => {
  const m = started(1);
  const b = m.birds[0]!;
  const s = sitesOf('islas').schools[0]!;
  put(m, 0, s.x, 12, s.z);
  wait(m, 60);
  const high = b.fish.length;
  assert.equal(high, 0);
  for (let i = 0; i < 400 && b.fish.length < CARRY; i++) { put(m, 0, s.x + 5.6, 0.8, s.z); wait(m, 1); }
  assert.equal(b.fish.length, CARRY);
  const v = m.view(0);
  assert.ok(v.news.some(([, kind, who]) => (kind === 'pesca' || kind === 'oro') && who === 0));
  assert.equal([0, 1, 2, 3].filter((i) => !(v.fish & (1 << i))).length + b.fish.filter(Boolean).length, CARRY);
  for (let i = 0; i < 300; i++) { put(m, 0, s.x + 5.6, 0.8, s.z); wait(m, 1); }
  assert.equal(b.fish.length, CARRY);
  put(m, 0, 0, 100, 0); wait(m, 600);
  assert.equal(m.view(0).fish, 2 ** (SCHOOLS * PER_SCHOOL) - 1);
});

test('delivering counts only at your own nest, and three together have a prize', () => {
  const m = started(2);
  const [a, b] = m.birds as [Fishing['birds'][0], Fishing['birds'][0]];
  const [mine, other] = sitesOf('islas').nests as [Nest, Nest, ...Nest[]];
  a.fish = [false, true]; put(m, 0, other.x, other.y + 2, other.z); wait(m, 30);
  assert.equal(a.points, 0);
  put(m, 0, mine.x, mine.y + 30, mine.z); wait(m, 1);
  assert.equal(a.points, 0);
  put(m, 0, mine.x, mine.y + 2, mine.z); wait(m, 30);
  assert.deepEqual([a.points, a.delivered, a.fish.length], [4, 2, 0]);
  b.fish = [false, false, false]; put(m, 1, other.x, other.y + 2, other.z); wait(m, 30);
  assert.deepEqual([b.points, b.delivered], [5, 3]);
  assert.deepEqual(m.view(0).order, [1, 0]);
  wait(m, 8000);
  assert.deepEqual(m.results(), [{ seat: 1, place: 1, note: '5 puntos · 3 peces', score: 3 }, { seat: 0, place: 2, note: '4 puntos · 2 peces', score: 2 }]);
});

test('stealing: the faster one takes a fish, and then there is a pause', () => {
  const m = started(2);
  const [a, b] = m.birds as [Fishing['birds'][0], Fishing['birds'][0]];
  const together = (va: number, vb: number) => { put(m, 0, 0, 120, 0, va); put(m, 1, 1, 120, 0, vb); wait(m, 1); };
  b.fish = [false, true];
  together(20, 30);
  assert.equal(b.fish.length, 2);
  together(32, 20);
  assert.deepEqual([a.fish, b.fish], [[true], [false]]);
  assert.deepEqual(m.view(0).news.at(-1)!.slice(1), ['robo', 0, 1, 1]);
  assert.equal(m.view(0).b[1]![7] & 2, 2);
  together(32, 20); together(20, 32);
  assert.deepEqual([a.fish.length, b.fish.length], [1, 1]);
  for (let i = 0; i < 200; i++) { put(m, 0, 0, 120, 0); put(m, 1, 200, 120, 0); wait(m, 1); }
  together(20, 32);
  assert.deepEqual([a.fish.length, b.fish.length], [0, 2]);
});

test('a page that takes long to open finds its bird at its nest', () => {
  const m = new Fishing(names(2), 2, 'islas', 2, 0.5, dice(1));
  const { x, y, z } = m.birds[0]!.k;
  wait(m, START + 900);
  assert.deepEqual([m.birds[0]!.k.x, m.birds[0]!.k.y, m.birds[0]!.k.z, m.view(0).b[0]![7]], [x, y, z, 4]);
  m.act(0, { n: 3, i: [IDLE, IDLE, IDLE] }); wait(m, 3);
  assert.equal(m.view(0).mine!.ack, 3); assert.equal(m.view(0).b[0]![7], 0);
  const at = m.birds[0]!.k.x; wait(m, 60); assert.notEqual(m.birds[0]!.k.x, at);
});

test('bad input is ignored', () => {
  const m = started(2);
  const before = JSON.stringify(m.birds[0]);
  const bad: unknown[] = [{}, { n: 1 }, { n: 'x', i: [IDLE] }, { n: 1.5, i: [IDLE] }, { n: 1, i: 'no' }, { n: 1, i: [null] }, { n: 1, i: [[]] }, { n: 1, i: [['1', 0, 0, 0]] }, { n: 1, i: [[0, NaN, 0, 0]] }, { n: 1, i: [[Infinity, 0, 0, 0]] }, { n: 100, i: Array(100).fill(IDLE) }];
  for (const raw of bad) m.act(0, raw as Record<string, unknown>);
  assert.equal(m.birds[0]!.queue.length, 0);
  assert.equal(JSON.stringify({ ...m.birds[0], heardAt: 0 }), JSON.stringify({ ...JSON.parse(before), heardAt: 0 }));
  m.act(9, { n: 1, i: [IDLE] }); m.act(-1, { n: 1, i: [IDLE] });
  m.act(0, { n: 1, i: [[50, -50, 'yes', 0]] });
  assert.deepEqual(m.birds[0]!.queue[0]!.input, [1, -1, 1, 0]);
  // The same steps again do nothing.
  m.act(0, { n: 1, i: [IDLE] });
  assert.equal(m.birds[0]!.queue.length, 1);
});

test('the room: options, empty seats, and the computer covers who leaves', () => {
  const o = { map: 'canon', minutes: '3', bots: 'si' };
  assert.deepEqual([pajaros.seats(o, 2), pajaros.seats({ ...o, bots: 'no' }, 2), pajaros.place(o)], [6, 2, 'Cañón']);
  const m = pajaros.create(names(6), 1, o) as Fishing;
  assert.equal(m.view(0).left, 180_000);
  assert.equal(m.view(-1).mine, null);
  wait(m, START);
  m.cover(0, true); const { x } = m.birds[0]!.k; wait(m, 60);
  assert.notEqual(m.birds[0]!.k.x, x);
  m.act(0, { n: 5, i: [IDLE] }); assert.equal(m.birds[0]!.queue.length, 0);
  m.cover(0, false); m.act(0, { n: 5, i: [IDLE] }); assert.equal(m.birds[0]!.queue.length, 1);
});
