import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIELD, inArea, offsideLine, STEP } from '../shared/arcade/gol.ts';
import { clear, judge, offside } from './arcade/golLaw.ts';
import { Football, type Referee } from './arcade/gol.ts';

function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const go = (m: Football, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) m.step(); };
const RIGHT = Math.PI / 2;
const man = (x: number, z: number, team: 0 | 1, more = {}) => ({ x, z, a: team === 0 ? RIGHT : -RIGHT, team, keeper: false, out: 0, ...more });
/** Everyone is a person who does nothing, far from the middle; the even seats are green and attack to the right. */
function match(size = 1, referee: Referee = 'faltas', seed = 7, people = size * 2) {
  const m = new Football(Array.from({ length: size * 2 }, (_, i) => `${i}`), people, false, 120_000, dice(seed), 0.5, false, false, referee);
  go(m, 3.1);
  m.players.forEach((p, i) => { if (!p.keeper) Object.assign(p, { x: -16 + i, z: i % 2 ? 11 : -11, vx: 0, vz: 0 }); });
  return m;
}
const law = (m: Football) => m.view(0).law!;
/** Green 0 has the ball at (x, z), and red 1 slides at it from behind. */
function tackle(m: Football, x: number, z: number) {
  Object.assign(m.players[0]!, { x, z, a: RIGHT, vx: 0, vz: 0 }); Object.assign(m.ball, { x: x + 0.9, z, vx: 0, vz: 0 });
  go(m, 0.7); assert.equal(m.view(0).own, 0);
  Object.assign(m.players[1]!, { x: x - 2.6, z, a: RIGHT, vx: 0, vz: 0, rest: 0 }); m.act(1, { x: 0, z: 0, attack: true });
  for (let i = 0; i < 90 && m.view(0).phase === 'play'; i++) m.step();
}

test('a slide is clean from the front and from the side, a foul from behind, and late without the ball', () => {
  const on = man(0, 0, 0);
  const by = (x: number, z: number, had = true, ball = 0) => judge([on, man(x, z, 1), man(-5, 3, 1)], 1, 0, had, ball);
  assert.equal(by(1.5, 0), null); assert.equal(by(0, 1.5), null);
  assert.equal(by(-1.5, 0)!.card, 1, 'right behind'); assert.equal(by(-1.3, 1)!.card, 0, 'behind, to a side');
  assert.equal(by(1.5, 0, false, 1), null, 'both go for the ball'); assert.equal(by(1.5, 0, false, 2.5)!.card, 0); assert.equal(by(1.5, 0, false, 6)!.card, 1);
});
test('alone with the keeper: red outside the area, and yellow with a penalty inside', () => {
  const run = (x: number, other: number) => [man(x, 0, 0), man(x - 1.5, 0, 1), man(other, 3, 1), man(20, 0, 1, { keeper: true })];
  assert.ok(clear(run(12, 0), 0, 1) && !clear(run(12, 15), 0, 1) && !clear(run(2, 0), 0, 1));
  assert.deepEqual([judge(run(12, 0), 1, 0, true, 0)!.card, judge(run(12, 0), 1, 0, true, 0)!.penalty], [2, false]);
  assert.deepEqual([judge(run(17, 0), 1, 0, true, 0)!.card, judge(run(17, 0), 1, 0, true, 0)!.penalty], [1, true]);
  assert.ok(inArea(17, 0, 1) && inArea(-17, 0, 0) && !inArea(17, 0, 0) && !inArea(17, 8, 1));
});
test('offside: behind the last defender but one, never in the own half nor behind the ball', () => {
  const men = [man(2, 0, 0), man(14, 3, 0), man(8, -3, 0), man(10, 0, 1), man(20, 0, 1, { keeper: true })];
  assert.deepEqual(offside(men, 0, 2), [1]);
  assert.deepEqual(offside(men, 0, 15), [], 'behind the ball');
  assert.deepEqual(offside(men.map((o) => ({ ...o, x: o.x - 15 })), 0, -13), [], 'in the own half');
  assert.equal(offsideLine([man(-10, 0, 0), man(-20, 0, 0), man(0, 0, 1)], 1, 3), -10, 'the same for the other side');
});
test('from behind: whistle, free kick for whoever was hit, rivals away, and the kick puts it in play', () => {
  const m = match(); tackle(m, 0, 0);
  let v = m.view(0);
  assert.equal(v.phase, 'foul'); assert.equal(v.law!.call!.kind, 'falta'); assert.equal(v.law!.call!.by, 1); assert.equal(v.law!.call!.kicker, 0);
  const { leftMs } = v;
  go(m, 2);
  v = m.view(0);
  assert.equal(v.phase, 'set'); assert.equal(v.own, 0); assert.equal(v.leftMs, leftMs, 'the clock waits');
  for (let i = 0; i < 60; i++) { m.act(1, { x: 1, z: 0 }); m.step(); const r = m.players[1]!; assert.ok(Math.hypot(r.x - v.ball[0], r.z - v.ball[1]) > 3.9); }
  m.act(0, { x: 0, z: 0, shoot: true }); go(m, 0.05);
  v = m.view(0);
  assert.equal(v.phase, 'play'); assert.equal(v.own, -1); assert.equal(v.law!.call, null); assert.ok(m.ball.vx > 15);
});
test('a person who does not kick does not stop the match, and without a referee nothing is called', () => {
  const m = match(); tackle(m, 0, 0); go(m, 2 + 6.1);
  assert.deepEqual([m.view(0).phase, m.view(0).own], ['play', 0]);
  const off = match(1, 'no'); tackle(off, 0, 0);
  assert.deepEqual([off.view(0).phase, off.view(0).law, off.players[1]!.yellow], ['play', null, 0]);
});
test('advantage: if their team keeps the ball, play goes on and the card is not forgotten', () => {
  const m = match(2);
  Object.assign(m.players[2]!, { x: 8, z: 8, a: RIGHT }); Object.assign(m.ball, { x: 8.9, z: 8, vx: 0, vz: 0 }); go(m, 0.6); assert.equal(m.view(0).own, 2);
  Object.assign(m.players[0]!, { x: 0, z: 0 }); Object.assign(m.players[1]!, { x: 2.5, z: 0, a: -RIGHT, rest: 0 }); m.act(1, { x: 0, z: 0, attack: true });
  go(m, 0.5);
  assert.equal(m.view(0).phase, 'play'); assert.equal(m.view(0).own, 2); assert.equal(law(m).advantage, 1); assert.equal(law(m).yellow[1], 1);
});
test('the second yellow sends off for a while: not on the field, nobody passes to them, and they come back', () => {
  const m = match(2); tackle(m, -2, 0); assert.equal(law(m).call!.card, 1); go(m, 2 + 6.2);
  tackle(m, -2, 0); assert.equal(law(m).call!.card, 3);
  assert.ok(m.view(1).law!.out > 14 && m.view(1).act[1] === 6 && law(m).yellow[1] === 0);
  go(m, 2 + 6.2); m.act(1, { x: 1, z: 0, attack: true }); go(m, 10);
  assert.equal(m.view(1).act[1], 6); assert.ok(m.players.every((p, i) => i === 1 || Math.abs(p.z) < FIELD.z));
  go(m, 8); assert.equal(m.view(1).act[1], 0); assert.ok(Math.abs(m.players[1]!.z) < FIELD.z);
});
test('penalties: the stick chooses the side, most go in and the keeper saves some', () => {
  let [goals, sides] = [0, 0];
  const N = 60;
  for (let seed = 1; seed <= N; seed++) {
    const m = match(1, 'faltas', seed); tackle(m, 17, 0);
    assert.equal(law(m).call!.kind, 'penal');
    go(m, 2); assert.equal(m.view(0).phase, 'set');
    m.act(0, { x: 0, z: seed % 2 ? 1 : -1 }); m.step(); m.act(0, { x: 0, z: seed % 2 ? 1 : -1, shoot: true }); m.step(); m.step();
    if (Math.sign(m.ball.vz) === (seed % 2 ? 1 : -1)) sides++;
    go(m, 1.3); if (m.view(0).score[0]) goals++;
  }
  assert.equal(sides, N); assert.ok(goals > N * 0.55 && goals < N * 0.92, `${goals} of ${N}`);
});
test('offside in a match: the pass is stopped, only when it is played with that rule', () => {
  for (const referee of ['todo', 'faltas'] as const) {
    const m = match(2, referee);
    Object.assign(m.players[1]!, { x: 6, z: 9 }); Object.assign(m.players[3]!, { x: 5, z: -9 });
    Object.assign(m.players[0]!, { x: 2, z: 0, a: RIGHT }); Object.assign(m.ball, { x: 2.9, z: 0, vx: 0, vz: 0 }); go(m, 0.6);
    Object.assign(m.players[2]!, { x: 12, z: 0 }); m.act(0, { x: 0, z: 0, pass: true });
    for (let i = 0; i < 100 && m.view(0).phase === 'play' && m.view(0).own !== 2; i++) m.step();
    assert.equal(m.view(0).phase, referee === 'todo' ? 'foul' : 'play');
    if (referee === 'todo') { assert.equal(law(m).call!.kind, 'fuera'); assert.equal(m.players[law(m).call!.kicker]!.team, 1); }
  }
});
test('whole matches with a referee end, and nobody leaves the field', () => {
  for (const [size, referee, seed] of [[1, 'todo', 1], [2, 'todo', 2], [3, 'faltas', 3], [3, 'todo', 4]] as const) {
    const m = new Football(Array.from({ length: size * 2 }, (_, i) => `${i}`), 0, false, 60_000, dice(seed), 0.2, true, true, referee);
    let n = 0;
    for (; n < 60 * 300 && !m.results(); n++) { m.step(); assert.ok([m.ball.x, m.ball.y, m.ball.z].every(Number.isFinite) && Math.abs(m.ball.z) < FIELD.z && Math.abs(m.ball.x) < FIELD.x + FIELD.deep + 0.8); for (const p of m.players) assert.ok(p.out > 0 || Math.abs(p.x) < FIELD.x && Math.abs(p.z) < FIELD.z); }
    assert.ok(m.results(), `${size} ${referee}: ${n}`);
  }
});
