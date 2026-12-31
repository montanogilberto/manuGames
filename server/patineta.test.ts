import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bank, earn, ground, MOST_TIMES, newSkater, PARK, PARKS, SEND_EVERY, skate, SKATERS, STEP, type SkateInput, type Skater } from '../shared/arcade/skate.ts';
import { patineta, SkateJam } from './arcade/patineta.ts';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const nicks = Array.from({ length: SKATERS }, (_, i) => `n${i}`);
const playa = PARKS.playa!;
/** On flat ground, already rolling. */
const rolling = (more: Partial<Skater> = {}) => Object.assign(newSkater(0), { x: 0, z: 14, a: Math.PI / 2, v: 6 }, more);
const fly = (s: Skater, input: (s: Skater) => SkateInput, park = playa) => { for (let i = 0; i < 400; i++) { skate(s, input(s), park); if (!s.air && i > 1) return s; } throw new Error('it never lands'); };

test('patineta: a jump lands, a flip counts, and a flip without time is a fall', () => {
  const s = rolling();
  skate(s, [0, 1, 1, 0], playa);
  assert.ok(s.air && s.vy > 0);
  fly(s, () => [0, 1, 1, 0]);
  assert.deepEqual([s.falls, s.row], [0, 0]);
  skate(s, [0, 1, 0, 0], playa); skate(s, [0, 1, 1, 0], playa);
  let first = true;
  fly(s, () => { const f = first; first = false; return [0, 1, 0, f ? 1 : 0]; });
  assert.deepEqual([s.falls, s.row, s.did], [0, 1, 'tabla']);
  const late = rolling();
  skate(late, [0, 1, 1, 0], playa);
  fly(late, (o) => [0, 1, 0, o.vy < -4.6 ? 1 : 0]);
  assert.deepEqual([late.falls, late.chain, late.times], [1, 0, 0]);
});
test('patineta: half a turn counts and the skater rolls backwards; a crooked landing is a fall', () => {
  const s = rolling();
  skate(s, [0, 1, 1, 0], playa);
  fly(s, (o) => [Math.abs(o.turned) < Math.PI - 0.1 ? 1 : 0, 1, 0, 0]);
  assert.deepEqual([s.falls, s.did, s.halves, s.back], [0, 'giro', 1, 1]);
  const bad = rolling();
  skate(bad, [0, 1, 1, 0], playa);
  Object.assign(bad, { y: 0.02, vy: -5, turned: Math.PI / 2 });
  skate(bad, [0, 0, 0, 0], playa);
  assert.equal(bad.falls, 1);
});
test('patineta: a combo is kept after rolling a while, repeating is worth less and there is a limit', () => {
  const s = rolling({ x: 0, z: 14, v: 0 });
  earn(s, 200, 'tabla'); earn(s, 200, 'tabla'); earn(s, 200, 'tabla');
  assert.deepEqual([s.chain, s.times, s.row], [350, 2, 3]);
  for (let i = 0; i < 120; i++) skate(s, [0, 0, 0, 0], playa);
  assert.deepEqual([s.score, s.tricks, s.times], [700, 3, 0]);
  for (let i = 0; i < 30; i++) earn(s, 10, 'estrella');
  assert.equal(s.times, MOST_TIMES);
  bank(s);
  assert.equal(s.tricks, 3, 'a star is not a trick');
});
test('patineta: every rail of every park can be ridden from both ends', () => {
  for (const [id, park] of Object.entries(PARKS)) for (const [i, r] of park.rails.entries()) for (const way of [1, -1]) {
    const [ux, uz] = [(r.x1 - r.x0) * way, (r.z1 - r.z0) * way];
    const long = Math.hypot(ux, uz);
    const [x, z] = way > 0 ? [r.x0, r.z0] : [r.x1, r.z1];
    const s = newSkater(0);
    Object.assign(s, { x: x + (ux / long) * 0.4, z: z + (uz / long) * 0.4, y: r.h + 0.4, a: Math.atan2(ux, uz), v: 7, air: true });
    for (let n = 0; n < 30 && !s.rail; n++) skate(s, [0, 1, 0, 0], park);
    assert.equal(s.rail, i + 1, `${id} ${i} ${way}`);
    fly(s, () => [0, 1, 0, 0], park);
    assert.ok(s.falls === 0 && s.chain > 100);
    // Nobody rides inside the concrete.
    for (let t = 0; t <= 1; t += 0.05) assert.ok(ground(park, r.x0 + (r.x1 - r.x0) * t, r.z0 + (r.z1 - r.z0) * t) < r.h, `${id} ${i}`);
  }
});
test('patineta: whatever is pressed, nobody leaves the park or goes under the ground', () => {
  for (const park of Object.values(PARKS)) {
    const [s, random] = [newSkater(2), dice(5)];
    let input: SkateInput = [0, 1, 0, 0];
    for (let i = 0; i < 20_000; i++) {
      if (i % 12 === 0) input = [random() * 2 - 1, random() < 0.8 ? 1 : -1, random() < 0.3 ? 1 : 0, random() < 0.3 ? 1 : 0];
      skate(s, input, park);
      assert.ok(Math.abs(s.x) <= PARK.x && Math.abs(s.z) <= PARK.z && s.y >= ground(park, s.x, s.z) - 0.25 && s.y < 12 && Number.isFinite(s.a + s.v + s.chain), `${i}: ${s.x} ${s.y} ${s.z}`);
    }
  }
});
test('patineta: the page and the server get the same result, and sending too much does not help', () => {
  const jam = new SkateJam(['a'], 1, 'oasis', 1, 0.5, dice(3));
  while (jam.view(0).t < 0) jam.step();
  // Without stars, which only the server gives.
  jam.park.stars.forEach((_, i) => { (jam as unknown as { starAt: number[] }).starAt[i] = Infinity; });
  const own = structuredClone(jam.view(0).mine!.skater);
  const random = dice(9);
  let n = 0;
  for (let i = 0; i < 200; i++) {
    const steps = Array.from({ length: SEND_EVERY }, (): SkateInput => [Math.round((random() * 2 - 1) * 100) / 100, 1, random() < 0.1 ? 1 : 0, random() < 0.05 ? 1 : 0]);
    n += SEND_EVERY; jam.act(0, { n, i: steps });
    for (const s of steps) { skate(own, s, jam.park); jam.step(); }
  }
  assert.deepEqual(jam.view(0).mine!.skater, own);
  const before = jam.riders[0]!.credit;
  for (let i = 0; i < 20; i++) { n += 40; jam.act(0, { n, i: Array.from({ length: 40 }, () => [0, 1, 0, 0]) }); jam.step(); }
  assert.ok(jam.riders[0]!.credit <= before + 1);
  for (const bad of [{}, { n: 1e9, i: 'x' }, { n: NaN, i: [] }, { n: n + 1, i: [['x']] }, { n: n + 1, i: [null] }]) jam.act(0, bad as Record<string, unknown>);
});
test('patineta: a whole match in each park; the more skilled earn more, and everybody has a place', () => {
  for (const id of Object.keys(PARKS)) {
    const [low, high] = [0, 1].map((skill) => {
      let sum = 0;
      for (const seed of [3, 8, 21]) {
        const jam = new SkateJam(nicks, 0, id, 1, skill, dice(seed));
        for (let i = 0; i < 80 / STEP && !jam.results(); i++) jam.step();
        const out = jam.results()!;
        assert.equal(out.length, SKATERS);
        assert.equal(out[0]!.place, 1);
        for (const { s } of jam.riders) { sum += s.score; assert.ok(s.times === 0); }
      }
      return sum;
    });
    assert.ok(high! > low! * 1.3, `${id}: ${low} ${high}`);
  }
  assert.equal(patineta.seats({ bots: 'si' }, 1), SKATERS);
});
