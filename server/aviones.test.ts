import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, aim, CRASHED, RANGE, RING_R, routeOf, startPlane, type Plane, type Play } from '../shared/arcade/aviones.ts';
import { floorAt, MAPS, pilot, type Input, type MapId } from '../shared/arcade/vuelo.ts';
import { aviones, Flights } from './arcade/aviones.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const ALL = Object.keys(MAPS) as MapId[];
const SIX = ['a', 'b', 'c', 'd', 'e', 'f'];
const match = (map: MapId, play: Play, people: number, skill = 0.5, seed = 5, nicks = SIX) => new Flights(nicks, people, { map, play, laps: 3, minutes: 2 }, skill, dice(seed));
const steps = (m: Flights, n: number) => { for (let i = 0; i < n; i++) m.step(); };
function finish(m: Flights) { let n = 0; while (!m.results() && n < 60 * 500) { m.step(); n++; } assert.ok(m.results(), 'the match never ends'); return m.results()!; }
/** The countdown. The next step is the first one of the match. */
const ready = (m: Flights) => { while (m.view(-1).t < 0) m.step(); return m; };

test('every ring has clear air around it and on the way to the next, and is not far', () => {
  for (const map of ALL) {
    const { rings, long } = routeOf(map);
    assert.ok(rings.length >= 12 && rings.length <= 16 && long >= 1100 && long <= 1450, `${map}: ${rings.length} rings, ${long} m`);
    for (const [i, r] of rings.entries()) {
      for (let t = 0; t < 32; t++) {
        const [side, up] = [Math.cos(t / 32 * Math.PI * 2) * RING_R, Math.sin(t / 32 * Math.PI * 2) * RING_R];
        const under = r.y + up - floorAt(map, r.x - Math.cos(r.a) * side, r.z + Math.sin(r.a) * side);
        assert.ok(under > 2, `${map} ${i}: ${under}`);
      }
      const q = rings[(i + 1) % rings.length]!;
      const far = Math.hypot(q.x - r.x, q.z - r.z);
      assert.ok(far > 45 && far < 140 && Math.hypot(r.x, r.z) < 430 && r.y < 130, `${map} ${i}`);
      assert.ok(Math.abs(q.y - r.y) / far < 0.75, `${map} ${i}: too steep`);
      for (let t = 0; t <= 1; t += 0.05) assert.ok(r.y + (q.y - r.y) * t - floorAt(map, r.x + (q.x - r.x) * t, r.z + (q.z - r.z) * t) > 2, `${map} ${i}: ground in the way`);
    }
  }
});

test('the whole route can be flown from any place of the start, at any speed, without crashing', () => {
  for (const map of ALL) for (const push of [0, 1] as const) for (const place of [0, 2, 4]) {
    const route = routeOf(map);
    const k = startPlane(route, 'carrera', place, 6);
    assert.ok(k.y - floorAt(map, k.x, k.z) > 5, `${map}: starts in the ground`);
    let [n, crashes] = [0, 0];
    while (k.rings < route.rings.length * 2 && n < 60 * 120) { const [turn, climb] = pilot(k, route.rings[k.rings % route.rings.length]!, map); if (advance(k, [turn, climb, push, 0], route, 'carrera') & CRASHED) crashes++; n++; }
    assert.ok(n < 60 * 90, `${map} ${push} ${place}: ${n / 60} s`);
    assert.ok(crashes < 20, `${map} ${push} ${place}: ${crashes} crashes`);
  }
});

test('the computer finishes the race on every map, and plays better with more skill', () => {
  for (const map of ALL) {
    const best = [0, 0.5, 1].map((skill) => {
      const m = match(map, 'carrera', 0, skill);
      const results = finish(m);
      assert.ok(results.every((r) => /^\d:\d\d\.\d\d$/.test(r.note) && r.score === 42), `${map} ${skill}: ${JSON.stringify(results)}`);
      assert.deepEqual(results.map((r) => r.place), [1, 2, 3, 4, 5, 6]);
      const times = m.planes.map((f) => f.done!);
      assert.ok(Math.min(...times) > 70_000 && Math.max(...times) < 200_000, `${map} ${skill}: ${times}`);
      return Math.min(...times);
    });
    assert.ok(best[2]! < best[1]! && best[1]! < best[0]!, `${map}: ${best}`);
  }
});

test('a combat ends on time, with points', () => {
  for (const map of ALL) for (const skill of [0.2, 0.5, 1]) {
    const m = match(map, 'combate', 0, skill);
    const results = finish(m);
    assert.ok(Math.abs(m.view(-1).t - 120_000) < 50);
    const points = results.reduce((sum, r) => sum + r.score!, 0);
    assert.ok(points >= 1 && points < 120, `${map} ${skill}: ${points}`);
    assert.ok(results[0]!.place === 1 && results.every((r, i) => !i || (r.score! <= results[i - 1]!.score! && r.place >= results[i - 1]!.place)));
  }
});

/** A person who flies the route, as the page does. */
const fly = (k: Plane, m: Flights): Input => { const r = m.route.rings[k.rings % m.route.rings.length]!; const [turn, climb] = pilot(k, r, m.route.map); return [Math.round(turn * 100) / 100, Math.round(climb * 100) / 100, k.charge > 0.6 ? 1 : 0, 0]; };

test('the page and the server get the same plane from the same inputs', () => {
  for (const map of ALL) for (const play of ['carrera', 'combate'] as const) {
    const m = ready(match(map, play, 1, 0.5, 5, ['a']));
    const page: Plane = { ...m.planes[0]!.k };
    let n = 0;
    for (let i = 0; i < 600; i++) {
      const packet: Input[] = [];
      for (let s = 0; s < 3; s++) { const input = fly(page, m); advance(page, input, m.route, play); packet.push(input); n++; }
      // It travels as text.
      m.act(0, JSON.parse(JSON.stringify({ n, i: packet })) as Record<string, unknown>);
      steps(m, 3);
    }
    const { mine } = JSON.parse(JSON.stringify(m.view(0))) as ReturnType<Flights['view']>;
    assert.equal(mine!.ack, n);
    assert.deepEqual(mine!.plane, page);
    assert.ok(page.rings > 5);
  }
});

test('nobody runs faster than the match', () => {
  const [a, b] = [ready(match('islas', 'carrera', 1, 0.5, 5, ['a'])), ready(match('islas', 'carrera', 1, 0.5, 5, ['a']))];
  let [n, sent] = [0, 0];
  for (let i = 0; i < 60 * 10; i++) {
    a.act(0, { n: ++n, i: [[0, 0.1, 0, 0]] });
    // Ten times more steps than there are.
    b.act(0, { n: sent += 10, i: Array.from({ length: 10 }, () => [0, 0.1, 0, 0]) });
    a.step(); b.step();
  }
  const way = (m: Flights) => { const s = startPlane(m.route, 'carrera', 0, 1); const { k } = m.planes[0]!; return Math.hypot(k.x - s.x, k.z - s.z); };
  assert.ok(way(b) <= way(a) + 1, `${way(b)} ${way(a)}`);
  // Saving them for later does not help either.
  const c = ready(match('islas', 'carrera', 1, 0.5, 5, ['a']));
  steps(c, 600);
  const before = { ...c.planes[0]!.k };
  c.act(0, { n: 40, i: Array.from({ length: 40 }, () => [0, 0, 1, 0]) });
  steps(c, 5);
  const { k } = c.planes[0]!;
  assert.ok(Math.hypot(k.x - before.x, k.y - before.y, k.z - before.z) <= 5.5, 'it jumped');
});

test('what does not make sense is ignored', () => {
  const m = ready(match('canon', 'carrera', 1));
  const before = JSON.stringify(m.view(0));
  for (const bad of [{}, { n: 1 }, { n: 1, i: 'x' }, { n: 1.5, i: [[0, 0, 0, 0]] }, { n: NaN, i: [[0, 0, 0, 0]] }, { n: 1, i: [[NaN, 0, 0, 0]] }, { n: 1, i: [['1', 0, 0, 0]] }, { n: 1, i: [[0, null, 0, 0]] }, { n: 1, i: [[0, Infinity, 0, 0]] }, { n: 1, i: [null, {}, 7] }, { n: 99, i: Array.from({ length: 41 }, () => [0, 0, 0, 0]) }]) m.act(0, bad as Record<string, unknown>);
  m.act(3, { n: 1, i: [[0, 0, 0, 0]] }); m.act(-1, { n: 1, i: [[0, 0, 0, 0]] }); m.act(77, { n: 1, i: [[0, 0, 0, 0]] });
  assert.equal(JSON.stringify(m.view(0)), before);
  assert.equal(m.planes[0]!.queue.length, 0);
  // Too much is the same as the most.
  m.act(0, { n: 1, i: [[50, -50, 9, 'x']] });
  assert.deepEqual(m.planes[0]!.queue[0]!.input, [1, -1, 1, 1]);
});

/** Two planes, the second one in front of the first. */
function duel(play: Play, ahead: number, side = 0) {
  const m = ready(match('islas', play, 2, 0.5, 5, ['a', 'b']));
  const [a, b] = [m.planes[0]!.k, m.planes[1]!.k];
  Object.assign(a, { x: 0, y: 90, z: 0, a: 0, p: 0 }); Object.assign(b, { x: side, y: 90, z: ahead, a: 0, p: 0 });
  let n = 0;
  return { m, a, b, shoot: () => { n++; m.act(0, { n, i: [[0, 0, 0, 1]] }); m.act(1, { n, i: [[0, 0, 0, 0]] }); m.step(); } };
}
test('paint slows a rival in the race, and in the combat it ends in a spin, a point and a rest', () => {
  const race = duel('carrera', 50);
  race.shoot();
  assert.ok(race.b.slow > 1 && race.b.shield > 0);
  assert.deepEqual(race.m.view(1).shots, [[1, 0, 1, 0]]);
  for (let i = 0; i < 60; i++) race.shoot();
  assert.ok(race.b.v < 30 && race.b.spin === 0 && race.m.planes[0]!.points === 0);

  const fight = duel('combate', 50);
  let n = 0;
  while (!fight.m.planes[0]!.points && n++ < 60 * 4) fight.shoot();
  assert.ok(n > 60 && n < 60 * 3, `${n} steps`);
  assert.ok(fight.b.spin > 0 && fight.b.shield > 2 && fight.b.energy === 1);
  for (let i = 0; i < 60; i++) fight.shoot();
  assert.equal(fight.b.energy, 1, 'it was hit while resting');
  assert.equal(fight.m.view(0).p[0]![8], 1);
});
test('paint does not reach far, behind or to the side', () => {
  for (const [ahead, side] of [[RANGE + 10, 0], [-40, 0], [40, 40]] as const) { const d = duel('combate', ahead, side); for (let i = 0; i < 20; i++) d.shoot(); assert.equal(d.b.energy, 1); }
  assert.ok(aim({ x: 0, y: 0, z: 0, a: 0, p: 0 }, { x: 5, y: 3, z: 60 }) < 1);
});

test('the race closes a while after the first person arrives, and a cut page is covered', () => {
  const m = ready(match('islas', 'carrera', 2, 0.5, 5, ['a', 'b']));
  m.planes[0]!.k.rings = 41;
  let n = 0;
  while (m.planes[0]!.done === null && n < 60 * 90) { n++; const { k } = m.planes[0]!; const r = m.route.rings[41 % 14]!; const [turn, climb] = pilot(k, r, 'islas'); m.act(0, { n, i: [[turn, climb, 0, 0]] }); m.act(1, { n, i: [[0, 0.1, 0, 0]] }); m.step(); }
  const at = m.view(0).t;
  const results = finish(m);
  assert.ok(Math.abs(m.view(0).t - at - 30_000) < 100);
  assert.deepEqual(results.map((r) => [r.seat, r.place]), [[0, 1], [1, 2]]);
  assert.match(results[1]!.note, /^\d+ de 42 aros$/);

  const c = ready(match('glaciar', 'carrera', 1, 0.5, 5, ['a']));
  c.cover(0, true);
  steps(c, 60 * 20);
  assert.ok(c.planes[0]!.k.rings >= 4);
});

test('a combat needs someone to fight against', () => {
  const o = { map: 'islas', play: 'combate', laps: '3', minutes: '2' };
  assert.equal(aviones.seats({ ...o, bots: 'no' }, 1), 0);
  assert.equal(aviones.seats({ ...o, bots: 'no' }, 2), 2);
  assert.equal(aviones.seats({ ...o, bots: 'si' }, 1), 6);
  assert.equal(aviones.seats({ ...o, play: 'carrera', bots: 'no' }, 1), 1);
  assert.equal(aviones.create(['a', 'b'], 1, o).results(), null);
});
