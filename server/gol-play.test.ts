import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BALL, boot, fly, PUDDLE, underFor, WET, type Ball } from '../shared/arcade/ball.ts';
import { BALL_R as R, FIELD, inPuddle, PUDDLES, soilAt, STEP } from '../shared/arcade/gol.ts';
import { run as legs, type Runner } from '../shared/arcade/legs.ts';
import { PASS } from '../shared/arcade/powers.ts';
import { chance, crossing, meeting, open } from './arcade/golMind.ts';
import { Football } from './arcade/gol.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const still = (more: Partial<Ball> = {}): Ball => ({ x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ...more });
const go = (m: Football, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) m.step(); };
/** A match that has just begun, with everyone who is not in play far from it. */
function match(people: number, size = 1, powers = false, skill = 0.5) {
  const m = new Football(Array.from({ length: size * 2 }, (_, i) => `${i}`), people, false, 120_000, dice(7), skill, powers);
  go(m, 3.1);
  m.players.forEach((p, i) => { if (!p.keeper) Object.assign(p, { x: -15 + i, z: i % 2 ? 11 : -11, vx: 0, vz: 0 }); });
  return m;
}

test('the boot: from below it lifts and turns back, to the side it bends, and a clean hit is the fastest', () => {
  const hit = (under: number, side: number) => { const b = still(); boot(b, R, { x: 1, z: 0, speed: 25, under, side }); return b; };
  const [clean, low, bent] = [hit(0, 0), hit(0.6, 0), hit(0, 0.8)];
  assert.ok(clean.vx === 25 && clean.vy === 0);
  assert.ok(low.vy > 8 && low.wz > 0 && low.vx < 25, 'backspin is the opposite of rolling');
  assert.ok(bent.wy > 20 && bent.vx < 25);
  assert.ok(Math.abs(25 * underFor(5, 25) * 0.75 - 5) < 1e-9);
});
test('the air stops a hard shot more than a soft one', () => {
  const lost = (v: number) => { const b = still({ y: 5, vx: v }); for (let i = 0; i < 20; i++) fly(b, R, STEP); return 1 - b.vx / v; };
  assert.ok(lost(30) > lost(10) * 2);
});
test('legs: it takes time to start, to stop and to turn, and running straight gives a sprint', () => {
  const p: Runner = { vx: 0, vz: 0, a: 0, stride: 0 };
  let t = 0; let x = 0;
  while (p.vx < 8 && t < 3) { legs(p, 1, 0, 8.6, STEP); t += STEP; }
  assert.ok(t > 0.3 && t < 0.8, `${t}`);
  for (let i = 0; i < 120; i++) legs(p, 1, 0, 8.6, STEP);
  assert.ok(p.vx > 9 && p.vx < 9.6, `${p.vx}`);
  for (let i = 0; i < 60 && p.vx > 0.05; i++) { legs(p, 0, 0, 8.6, STEP); x += p.vx * STEP; }
  assert.ok(x > 0.8 && x < 2, `it stops in ${x} m`);
  // A turn at full speed is a curve, not a corner.
  const q: Runner = { vx: 8.6, vz: 0, a: Math.PI / 2, stride: 0 };
  legs(q, 0, 1, 8.6, STEP);
  assert.ok(q.vx > 7.5 && q.vz < 1);
  for (let i = 0; i < 60; i++) { legs(q, 0, 1, 8.6, STEP); assert.ok(Math.hypot(q.vx, q.vz) < 9.6); }
  assert.ok(q.vz > 8 && Math.abs(q.vx) < 0.2 && Math.abs(q.a) < 0.1);
});
test('the mind: open ways, good places to shoot, and where the ball will be', () => {
  const rival = (x: number, z: number) => [{ x, z, vx: 0, vz: 0 }];
  assert.equal(open({ x: 0, z: 0 }, { x: 10, z: 0 }, 17, []), 1);
  assert.ok(open({ x: 0, z: 0 }, { x: 10, z: 0 }, 17, rival(5, 0)) < 0.1);
  assert.equal(open({ x: 0, z: 0 }, { x: 10, z: 0 }, 17, rival(5, 9)), 1);
  assert.ok(chance({ x: 15, z: 0 }, 1, []) > chance({ x: 5, z: 0 }, 1, []) && chance({ x: 15, z: 0 }, 1, []) > chance({ x: 19, z: 11 }, 1, []));
  const cross = crossing(still({ vx: 20, vz: 2, wx: 2 / R, wz: -20 / R }), 10, 1)!;
  assert.ok(Math.abs(cross.z - 1) < 0.1 && cross.t > 0.45 && cross.t < 0.75);
  assert.equal(crossing(still({ vx: -20 }), 10, 1), null);
  assert.ok(meeting({ x: 10, z: 3 }, still({ vx: 8 }), 8).x > 2, 'it goes to where the ball will be');
});
test('a shot that is loaded goes faster than a quick one, and waits for the button', () => {
  const fastest = (hold: boolean) => {
    const m = match(2); const p = m.players[0]!;
    Object.assign(p, { x: 8, z: 0, a: Math.PI / 2 }); Object.assign(m.ball, { x: 9, z: 0, vx: 0, vz: 0 }); go(m, 0.3);
    assert.equal(m.view(0).own, 0);
    m.act(0, { x: 0, z: 0, shoot: true, hold: hold ? 1 : 0 });
    if (hold) { go(m, 0.5); assert.equal(m.view(0).own, 0); assert.ok(m.view(0).charge > 0.6 && m.view(1).charge === 0); m.act(0, { x: 0, z: 0, hold: 0 }); }
    m.step(); m.step(); assert.equal(m.view(0).own, -1);
    return Math.hypot(m.ball.vx, m.ball.vz, m.ball.vy);
  };
  const [quick, loaded] = [fastest(false), fastest(true)];
  assert.ok(quick > 22 && loaded > quick + 1.5, `${quick} ${loaded}`);
  // Nobody can hold it for ever.
  const m = match(2); Object.assign(m.players[0]!, { x: 8, z: 0 }); Object.assign(m.ball, { x: 9, z: 0, vx: 0, vz: 0 }); go(m, 0.3);
  m.act(0, { x: 0, z: 0, shoot: true, hold: 1 }); go(m, 1);
  assert.notEqual(m.view(0).own, 0);
});
test('a strong ball bounces off a body, and a soft one is controlled', () => {
  const arrives = (v: number) => { const m = match(2); const p = m.players[0]!; Object.assign(p, { x: 0, z: 0, vx: 0, vz: 0 }); Object.assign(m.ball, { x: -5, z: 0, y: R, vx: v, vz: 0, vy: 0 }); go(m, 0.6); return m; };
  assert.equal(arrives(10).view(0).own, 0);
  const hard = arrives(24);
  assert.ok(hard.view(0).own !== 0 && hard.ball.vx < 8, `${hard.ball.vx}`);
});
test('running, the ball goes ahead of the foot and comes back', () => {
  const m = match(2); const p = m.players[0]!;
  Object.assign(p, { x: -12, z: 0 }); Object.assign(m.ball, { x: -11, z: 0, vx: 0, vz: 0 }); go(m, 0.3);
  m.act(0, { x: 1, z: 0 }); go(m, 0.8);
  let [least, most] = [9, 0];
  for (let i = 0; i < 60; i++) { m.step(); const d = m.ball.x - p.x; least = Math.min(least, d); most = Math.max(most, d); }
  assert.ok(m.view(0).own === 0 && least > 0.5 && most - least > 0.2 && most < 1.9, `${least} ${most}`);
});
test('the keeper comes out, dives for a ball that it cannot reach on foot, and holds it in its hands', () => {
  let [dives, saves, held] = [0, 0, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const m = new Football(['a', 'b'], 2, false, 120_000, dice(seed), 0.8); go(m, 3.1);
    m.players.slice(0, 2).forEach((p, i) => Object.assign(p, { x: -15, z: i ? 11 : -11 }));
    const k = m.players[3]!; assert.ok(Math.abs(k.x) < FIELD.x - 0.9);
    Object.assign(m.ball, { x: 12, z: 0, y: R, vx: 24, vz: seed % 2 ? 7 : -7, vy: 3 });
    Object.assign(k, { react: 0, wrong: 0, cool: 0 });
    let dived = false;
    for (let i = 0; i < 90 && m.view(0).phase === 'play'; i++) { m.step(); const act = m.view(0).act[3]!; if (act === 3 || act === 4) { dived = true; assert.equal(act, (k.way > 0) === (Math.sin(k.a) > 0) ? 3 : 4); } if (act === 5) { held++; assert.ok(m.ball.y > R); break; } }
    if (dived) dives++; if (m.view(0).phase === 'play') saves++;
  }
  assert.ok(dives > 25 && saves > 15 && held > 0, `dives ${dives}, saves ${saves}, held ${held}`);
});
test('a rival that runs into another loses speed, and both are pushed', () => {
  const m = match(2); const [a, b] = m.players;
  Object.assign(a!, { x: -2, z: 5, vx: 8, vz: 0 }); Object.assign(b!, { x: -0.6, z: 5, vx: 0, vz: 0 }); Object.assign(m.ball, { x: 15, z: -10 });
  m.step();
  assert.ok(a!.vx < 5 && b!.vx > 3);
});
test('the super pass: it finds the mate through the rivals and gives them speed; alone there is none', () => {
  const m = match(4, 2, true); const [a, r, b, q] = m.players;
  Object.assign(a!, { x: -6, z: 0, a: Math.PI / 2 }); Object.assign(m.ball, { x: -5, z: 0, vx: 0, vz: 0 }); go(m, 0.3);
  Object.assign(b!, { x: 8, z: 2 }); Object.assign(r!, { x: 0, z: 0.8 }); Object.assign(q!, { x: 3, z: 1.3 });
  m.powers!.seats[0]!.has = 'pase'; m.act(0, { x: 0, z: 0, power: true });
  assert.ok(m.view(0).powers!.on[0]! & PASS);
  m.act(0, { x: 0, z: 0, pass: true }); m.step(); m.step();
  assert.equal(m.view(0).guided, 2);
  m.act(2, { x: 0, z: 1 }); go(m, 0.9);
  assert.equal(m.view(0).own, 2); assert.ok(m.powers!.seats[2]!.fast > 0 && m.powers!.seats[0]!.pass === 0); assert.equal(m.view(0).guided, -1);
  const alone = match(2, 1, true);
  for (let i = 0; i < 60 * 60; i++) { alone.powers!.step(STEP, [{ x: 99, z: 99, team: 0, bot: false }, { x: 99, z: 99, team: 1, bot: false }]); assert.ok(alone.powers!.gifts.every((g) => g.kind !== 'pase')); }
});
test('the super shot knocks down the rivals in its way, but not a mate nor who is protected', () => {
  const shot = (team: number, safe: boolean) => {
    const m = match(4, 2, true); const [a] = m.players; const o = m.players[team === 0 ? 2 : 1]!;
    Object.assign(a!, { x: 2, z: 0, a: Math.PI / 2 }); Object.assign(m.ball, { x: 3, z: 0, vx: 0, vz: 0 }); go(m, 0.3);
    if (safe) { m.gift(1, ['unicornio']); m.powers!.seats[1]!.fast = 5; }
    m.powers!.seats[0]!.shot = 5; m.act(0, { x: 0, z: 0, shoot: true }); m.step();
    const k = 4 / Math.hypot(m.ball.vx, m.ball.vz); Object.assign(o, { x: m.ball.x + m.ball.vx * k, z: m.ball.z + m.ball.vz * k });
    go(m, 0.2); return o.trip;
  };
  assert.ok(shot(1, false) > 0); assert.equal(shot(1, true), 0); assert.equal(shot(0, false), 0);
});
test('a slide also stops a strong ball', () => {
  const m = match(2); const p = m.players[0]!;
  Object.assign(p, { x: 0, z: 0, a: -Math.PI / 2 }); Object.assign(m.ball, { x: -6, z: 0, y: R, vx: 24, vz: 0, vy: 0 });
  m.act(0, { x: -1, z: 0, attack: true }); go(m, 0.3);
  assert.equal(m.view(0).own, 0);
});
test('bad messages do nothing', () => {
  const m = match(2);
  for (const hold of [3, '1', null, Number.NaN, {}]) { m.act(0, { x: 0, z: 0, hold }); assert.equal(m.players[0]!.held, 0); }
});

test('wet, the ball runs farther and turns less with the ground; in a puddle it stops', () => {
  const roll = (soil: typeof WET) => { const b = still({ vx: 10, wz: -10 / R }); for (let i = 0; i < 60 * 12; i++) fly(b, R, STEP, soil); return b.x; };
  assert.ok(roll(WET) > roll(BALL) * 1.4 && roll(PUDDLE) < roll(BALL) * 0.5, `${roll(WET)} ${roll(BALL)} ${roll(PUDDLE)}`);
  const fall = (soil: typeof WET) => { const b = still({ y: 4 }); let top = 0; let hit = false; for (let i = 0; i < 90; i++) { if (fly(b, R, STEP, soil)) hit = true; if (hit) top = Math.max(top, b.y); } return top; };
  assert.ok(fall(PUDDLE) < fall(WET) && fall(WET) < fall(BALL));
});
test('puddles: the same for both teams, away from the goals and the middle, and only with rain', () => {
  for (const [x, z, r] of PUDDLES) { assert.ok(PUDDLES.some(([a, b, c]) => a === -x && b === -z && c === r)); assert.ok(Math.hypot(x, z) - r > 3 && Math.abs(x) + r < FIELD.x - 4 && Math.abs(z) + r < FIELD.z + 0.01); }
  const [x, z] = PUDDLES[0]!;
  assert.ok(inPuddle(x, z) && !inPuddle(0, 0));
  assert.deepEqual([soilAt(x, z, true), soilAt(0, 0, true), soilAt(x, z, false)], [PUDDLE, WET, BALL]);
});
test('wet, it takes longer to stop and to turn, but a sprint is as fast', () => {
  const stop = (grip: number) => { const p: Runner = { vx: 8.6, vz: 0, a: Math.PI / 2, stride: 0 }; let x = 0; for (let i = 0; i < 120; i++) { legs(p, 0, 0, 8.6, STEP, undefined, grip); x += p.vx * STEP; } return x; };
  assert.ok(stop(0.66) > stop(1) * 1.3);
  const p: Runner = { vx: 0, vz: 0, a: 0, stride: 0 }; for (let i = 0; i < 240; i++) legs(p, 1, 0, 8.6, STEP, undefined, 0.66);
  assert.ok(p.vx > 9);
});
test('a slide goes farther in the rain, and whole matches with rain end well', () => {
  const slid = (rain: boolean) => { const m = new Football(['a', 'b'], 2, false, 120_000, dice(3), 0.5, false, rain); go(m, 3.1); const p = m.players[0]!; Object.assign(p, { x: -12, z: 1, a: Math.PI / 2, vx: 0, vz: 0 }); Object.assign(m.players[1]!, { x: 15, z: 9 }); Object.assign(m.ball, { x: 15, z: -9 }); m.act(0, { x: 0, z: 0, attack: true }); go(m, 1); return p.x + 12; };
  assert.ok(slid(true) > slid(false) + 1.2, `${slid(true)} ${slid(false)}`);
  for (const seed of [1, 2]) {
    const m = new Football(['a', 'b', 'c', 'd'], 0, false, 60_000, dice(seed), 0.5, true, true);
    for (let n = 0; n < 60 * 150 && !m.results(); n++) { m.step(); assert.ok([m.ball.x, m.ball.y, m.ball.z].every(Number.isFinite) && Math.abs(m.ball.z) < FIELD.z && Math.abs(m.ball.x) < FIELD.x + FIELD.deep + 0.8); }
    assert.ok(m.results());
  }
});
