import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARC, CHARGE, GREEN, HOOP, STEP, worthOf, type BasketView } from '../shared/arcade/basket.ts';
import { basket, Basketball, oddsOf } from './arcade/basket.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const steps = (m: Basketball, seconds: number, until: (v: BasketView) => boolean = () => false) => { for (let n = 0; n < seconds * 60; n++) { m.step(); if (until(m.view(0))) return true; } return false; };
const nobody = { x: 0, z: 0, shoot: false };
/** Two people. The first one has the ball in this place, and the other one is far away. */
function duel(x: number, z: number, random: () => number = () => 0): Basketball {
  const m = new Basketball(['a', 'b'], 2, false, 120_000, 0.5, random);
  steps(m, 5, (v) => v.phase === 'play');
  give(m, x, z);
  return m;
}
function give(m: Basketball, x: number, z: number): void {
  const [a, b] = m.players as [Basketball['players'][0], Basketball['players'][0]];
  Object.assign(b, { x: -12, z: 6, vx: 0, vz: 0 });
  Object.assign(a, { x, z, vx: 0, vz: 0, cool: 0 });
  Object.assign(m.ball, { x, z, y: 1, vx: 0, vy: 0, vz: 0 });
  assert.ok(steps(m, 1, (v) => v.own === 0), 'nobody took the ball');
}
/** Fills the bar up to `filled` and lets go. */
function shoot(m: Basketball, filled = GREEN): void {
  m.act(0, { ...nobody, shoot: true });
  steps(m, (filled * CHARGE) - STEP);
  m.act(0, nobody);
}

test('matches of the computer end with sensible scores', () => {
  for (const size of [1, 2, 3]) {
    const all = [1, 2, 3, 4, 5, 6].map((seed) => {
      const m = new Basketball(Array.from({ length: size * 2 }, (_, i) => `n${i}`), 0, false, 120_000, 0.5, dice(seed));
      assert.ok(steps(m, 240, (v) => v.phase === 'over'), 'the match never ends');
      const { score } = m.view(-1);
      const results = m.results()!;
      assert.equal(results.reduce((sum, r) => sum + r.score, 0), score[0] + score[1]);
      for (const r of results) { assert.match(r.note, /^(Verde|Rojo) · \d+ puntos?$/); assert.equal(r.place, score[0] === score[1] || (score[0] > score[1]) === (r.seat % 2 === 0) ? 1 : 2); }
      return score[0] + score[1];
    });
    assert.ok(all.every((n) => n >= 6 && n <= 60), `${size}: ${all}`);
  }
});

test('the computer plays better with more skill', () => {
  // Against someone who does nothing, so only the misses count.
  const sum = (skill: number) => [1, 2, 3, 4, 5, 6, 7, 8].reduce((all, seed) => { const m = new Basketball(['a', 'b'], 1, false, 60_000, skill, dice(seed)); steps(m, 200, (v) => v.phase === 'over'); return all + m.view(0).score[1]; }, 0);
  assert.ok(sum(1) > sum(0), `${sum(0)} ${sum(1)}`);
});

test('a basket is worth 2 inside the line and 3 outside, and then the ball is for the other team', () => {
  assert.equal(worthOf(0, HOOP.x - ARC.r + 0.1, 0), 2);
  assert.equal(worthOf(0, HOOP.x - ARC.r - 0.1, 0), 3);
  assert.equal(worthOf(1, -13, ARC.z + 0.1), 3);
  for (const [x, worth] of [[7.5, 2], [4.5, 3]] as const) {
    const m = duel(x, 0);
    shoot(m);
    assert.ok(steps(m, 3, (v) => v.score[0] > 0), 'it did not go in');
    const v = m.view(0);
    assert.deepEqual(v.score, [worth, 0]);
    assert.equal(v.call![1], worth === 3 ? 'three' : 'two');
    assert.equal(v.call![2], 0);
    // The one who scored stands on the ball and still cannot take it.
    Object.assign(m.players[0]!, { x: m.ball.x, z: m.ball.z });
    assert.equal(steps(m, 2, (s) => s.own === 0), false);
  }
});

test('up close it goes up to the ring, and without the ball the same button jumps', () => {
  const m = duel(9, 0);
  m.act(0, { x: 1, z: 0, shoot: false });
  steps(m, 0.2);
  m.act(0, { x: 1, z: 0, shoot: true });
  assert.ok(steps(m, 1, (v) => v.score[0] === 2));
  assert.equal(m.view(0).call![1], 'dunk');
  m.act(1, { ...nobody, shoot: true });
  steps(m, 0.2);
  assert.ok(m.view(1).p[1]![4] > 0.5);
});

test('distance, a rival and the moment of letting go change the odds', () => {
  assert.ok(oddsOf(5, 0, GREEN) > oddsOf(9, 0, GREEN));
  assert.ok(oddsOf(5, 0, GREEN) > oddsOf(5, 1, GREEN));
  assert.ok(oddsOf(5, 0, GREEN) > oddsOf(5, 0, GREEN - 0.25));
  assert.ok(oddsOf(5, 0, GREEN) > oddsOf(5, 0, 1.1));
  // A short touch is a feint.
  const m = duel(6, 0);
  shoot(m, 0.1);
  steps(m, 0.3);
  assert.equal(m.view(0).own, 0);
  assert.equal(m.view(0).thrown, 0);
});

test('missed shots do not count, and the ball is free', () => {
  const m = duel(5, 0, () => 0.99);
  shoot(m, 0.4);
  steps(m, 2.5);
  assert.deepEqual(m.view(0).score, [0, 0]);
});

test('a jump in front of the shot blocks it', () => {
  const m = duel(6, 0);
  Object.assign(m.players[1]!, { x: 7.05, z: 0 });
  m.act(0, { ...nobody, shoot: true });
  steps(m, GREEN * CHARGE - 0.25);
  m.act(1, { ...nobody, shoot: true });
  steps(m, 0.23);
  m.act(0, nobody);
  assert.ok(steps(m, 0.5, (v) => v.call?.[1] === 'block'));
  assert.equal(m.view(0).call![2], 1);
  steps(m, 1);
  assert.deepEqual(m.view(0).score, [0, 0]);
});

test('staying next to the ball steals it', () => {
  const m = duel(0, 0);
  steps(m, 0.6);
  Object.assign(m.players[1]!, { x: m.ball.x + 0.75, z: m.ball.z });
  assert.ok(steps(m, 1.5, (v) => v.own === 1));
  assert.equal(m.view(0).call![1], 'steal');
});

test('a pass reaches the partner', () => {
  const m = new Basketball(['a', 'b', 'c', 'd'], 4, true, 120_000, 0.5, () => 0.9);
  steps(m, 5, (v) => v.phase === 'play');
  const [a, b, c, d] = m.players as [Basketball['players'][0], Basketball['players'][0], Basketball['players'][0], Basketball['players'][0]];
  assert.deepEqual([a.team, b.team, c.team, d.team], [0, 0, 1, 1]);
  Object.assign(c, { x: -12, z: 6 }); Object.assign(d, { x: -12, z: -6 }); Object.assign(b, { x: 5, z: 4 });
  Object.assign(a, { x: 0, z: -2 }); Object.assign(m.ball, { x: 0, z: -2, y: 1, vx: 0, vy: 0, vz: 0 });
  assert.ok(steps(m, 1, (v) => v.own === 0));
  m.act(0, { ...nobody, pass: true });
  assert.ok(steps(m, 1.5, (v) => v.own === 1));
});

test('holding the ball too long gives it away', () => {
  const m = duel(0, 0);
  assert.ok(steps(m, 25, (v) => v.call?.[1] === 'clock'));
  assert.equal(m.view(0).own, -1);
});

test('a tie goes on until the next basket', () => {
  const m = duel(6, 0);
  assert.ok(steps(m, 130, (v) => v.golden));
  assert.equal(m.results(), null);
  steps(m, 5, (v) => v.phase === 'play');
  give(m, 7.5, 0);
  shoot(m);
  assert.ok(steps(m, 6, (v) => v.phase === 'over'));
  assert.deepEqual(m.results()!.map((r) => [r.place, r.score]), [[1, 2], [2, 0]]);
});

test('what does not make sense is ignored', () => {
  const m = duel(0, 0);
  const before = JSON.stringify(m.view(0));
  for (const bad of [{}, { x: 'a', z: 0 }, { x: NaN, z: 0 }, { x: Infinity, z: 1, shoot: true }, { z: 1, shoot: true, pass: true }, { x: null, z: null }]) m.act(0, bad);
  m.act(9, { x: 1, z: 1, shoot: true }); m.act(-1, { x: 1, z: 1 });
  m.act(0, { x: 0, z: 0, shoot: 'yes', pass: 1, charge: 0.76, score: [99, 0] });
  assert.equal(JSON.stringify(m.view(0)), before);
  // Pushing the stick harder than it goes does not make anyone faster.
  m.act(0, { x: 1e9, z: 0, shoot: false });
  steps(m, 1);
  assert.ok(m.view(0).p[0]![3] <= 7.01 && m.view(0).p[0]![0] < 8);
});

test('someone who leaves is covered by the computer', () => {
  const m = new Basketball(['a', 'b'], 2, false, 120_000, 0.5, dice(3));
  m.cover(0, true); m.cover(1, true);
  assert.ok(steps(m, 240, (v) => v.phase === 'over'));
  assert.ok(m.results()!.some((r) => r.score > 0));
});

test('seats and options', () => {
  const o = { size: '2', sides: 'contra', minutes: '2', bots: 'si' };
  assert.deepEqual([basket.max(o), basket.seats(o, 1), basket.max({ ...o, sides: 'juntas' }), basket.seats({ ...o, bots: 'no' }, 3)], [4, 4, 2, 3]);
  assert.equal(basket.create(['a', 'b', 'c', 'd'], 1, o).results(), null);
});
