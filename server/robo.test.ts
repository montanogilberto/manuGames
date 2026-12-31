import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARENA, ARENAS, CHARGE, clear, FOES, GOAL, keepIn, LIFE, newRobot, PILOTS, PULSE, ROBOT_R, SEND_EVERY, STEP, TODOS_MS, walk, type RobotInput } from '../shared/arcade/robots.ts';
import { robo, RobotArena } from './arcade/robo.ts';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const nicks = Array.from({ length: PILOTS }, (_, i) => `n${i}`);
const steps = (m: RobotArena, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) m.step(); };
/** An arena already running, with nobody at the controls of the first seat. */
const running = (mode: string, people = 1, robots = people, arena = 'isla') => { const m = new RobotArena(nicks.slice(0, robots), people, mode, arena, 0.5, dice(7)); while (m.view(0).t < 0) m.step(); return m; };

test('robo: nobody walks through walls or posts, whatever is pressed', () => {
  for (const [id, { posts }] of Object.entries(ARENAS)) {
    const [r, random] = [newRobot(1), dice(3)];
    let input: RobotInput = [0, 0, 0, 0];
    for (let i = 0; i < 20_000; i++) {
      if (i % 15 === 0) input = [random() * 2 - 1, random() * 2 - 1, random() * 6, Math.floor(random() * 8)];
      walk(r, input, id);
      assert.ok(Math.abs(r.x) <= ARENA && Math.abs(r.z) <= ARENA);
      for (const [x, z, wide] of posts) assert.ok(Math.hypot(r.x - x, r.z - z) >= wide + ROBOT_R - 0.01, `${id} ${i}`);
    }
    // And there is always room to walk between the posts, and for the colossus too.
    for (const [i, a] of posts.entries()) for (const b of posts.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) - a[2] - b[2] > ROBOT_R * 2, id);
    const spot = { x: posts[0]![0], z: posts[0]![1] };
    assert.ok(keepIn(spot, 1, id) && Number.isFinite(spot.x + spot.z));
    assert.ok(!clear(-20, posts[0]![1], 20, posts[0]![1], id));
  }
});
test('robo: shooting, dashing and the pulse take their time', () => {
  const r = newRobot(0);
  let [shots, dashes, pulses] = [0, 0, 0];
  for (let i = 0; i < 10 / STEP; i++) { const did = walk(r, [0, 0, 0, 5 + (i > 300 ? 2 : 0)], 'isla'); shots += did & 1; dashes += (did & 2) / 2; pulses += (did & 4) / 4; }
  assert.ok(shots >= 40 && shots <= 60, String(shots));
  assert.ok(dashes >= 2 && dashes <= 3, String(dashes));
  assert.equal(pulses, 1);
  assert.ok(CHARGE * 0.6 < 10);
  r.down = 1;
  assert.equal(walk(r, [1, 0, 0, 7], 'isla'), 0);
});
test('robo: a shot takes life, a post stops it, and a companion is never hurt', () => {
  const duel = running('todos', 2);
  const [a, b] = duel.pilots;
  Object.assign(a!.r, { x: -6, z: 14, a: Math.PI / 2 }); Object.assign(b!.r, { x: 2, z: 14 }); b!.shield = 0;
  let n = 0;
  const shoot = (m: RobotArena, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) { m.act(0, { n: ++n, i: [[0, 0, Math.PI / 2, 1]] }); m.step(); } };
  shoot(duel, 0.6);
  assert.ok(b!.life < LIFE && b!.life > 0);
  shoot(duel, 3);
  assert.equal(a!.points, 1);
  assert.ok(b!.r.down > 0 || b!.life === LIFE);
  steps(duel, 4);
  assert.ok(b!.life === LIFE && b!.r.down === 0, 'it comes back');
  const hidden = running('todos', 2);
  n = 0;
  Object.assign(hidden.pilots[0]!.r, { x: -6, z: 0, a: Math.PI / 2 }); Object.assign(hidden.pilots[1]!.r, { x: 6, z: 0 }); hidden.pilots[1]!.shield = 0;
  shoot(hidden, 1.5);
  assert.equal(hidden.pilots[1]!.life, LIFE, 'the post in the middle stops them');
  const team = running('oleadas', 2);
  n = 0;
  Object.assign(team.pilots[0]!.r, { x: -6, z: 14, a: Math.PI / 2 }); Object.assign(team.pilots[1]!.r, { x: 2, z: 14 });
  shoot(team, 1);
  assert.equal(team.pilots[1]!.life, LIFE);
  assert.ok(clear(-6, 14, 2, 14, 'isla'));
});
test('robo: the pulse pushes away and hurts whoever is near', () => {
  const m = running('oleadas');
  m.enter(0); m.enter(1);
  const { r } = m.pilots[0]!;
  Object.assign(r, { x: 0, z: 14, charge: 1 });
  m.foes.forEach((f, i) => Object.assign(f, { born: 0, x: i * 4 - 2, z: 17, life: 50 }));
  m.act(0, { n: 1, i: [[0, 0, 0, 4]] }); m.step();
  assert.ok(m.foes.every((f) => f.life === 15 && Math.hypot(f.vx, f.vz) > 10));
  assert.equal(m.view(0).pulses.length, 1);
  assert.ok(r.charge < 0.01 && PULSE > 5);
});
test('robo: the page and the server move the robot the same, and sending too much does not help', () => {
  const m = running('todos', 1);
  const own = structuredClone(m.pilots[0]!.r);
  const random = dice(9);
  let n = 0;
  for (let i = 0; i < 200; i++) {
    const sent = Array.from({ length: SEND_EVERY }, (): RobotInput => [Math.round(random() * 200 - 100) / 100, Math.round(random() * 200 - 100) / 100, Math.round(random() * 6000) / 1000, Math.floor(random() * 4)]);
    n += SEND_EVERY; m.act(0, { n, i: sent });
    for (const s of sent) { walk(own, s, 'isla'); m.gifts = []; m.step(); }
  }
  assert.deepEqual(m.pilots[0]!.r, own);
  const from = m.pilots[0]!.r.x;
  Object.assign(m.pilots[0]!.r, { x: 0, z: 14, vx: 0, vz: 0, dash: 0 });
  for (let i = 0; i < 30; i++) { n += 40; m.act(0, { n, i: Array.from({ length: 40 }, () => [1, 0, 0, 0]) }); m.step(); }
  assert.ok(m.pilots[0]!.r.x < 7.6 * 30 * STEP + 1.2, 'not faster than the match');
  for (const bad of [{}, { n: 1e9, i: 'x' }, { n: NaN, i: [] }, { n: n + 1, i: [['x', 0, 0, 0]] }, { n: n + 1, i: [null] }, { n: n + 1, i: [[Infinity, 0, 0, 0]] }]) m.act(0, bad as Record<string, unknown>);
  m.step();
  assert.ok(Number.isFinite(m.pilots[0]!.r.x + from));
});
test('robo: with waves the colossus comes last, all win together or all lose, and messages stay small', () => {
  for (const [arena, robots, seed] of [['isla', 4, 5], ['ruinas', 2, 8], ['glaciar', 3, 11]] as const) {
    const m = new RobotArena(nicks.slice(0, robots), 0, 'oleadas', arena, 0, dice(seed));
    let [boss, big] = [0, 0];
    while (!m.results()) {
      m.step();
      if (m.foes.some((f) => f.kind === 2)) { assert.equal(m.wave, 5); boss++; }
      if (m.view(0).t % 500 < 17) big = Math.max(big, JSON.stringify(m.view(0)).length);
    }
    assert.ok(boss > 0, arena); assert.equal(m.won, true, arena); assert.ok(big < 2048, String(big));
    const out = m.results()!;
    assert.ok(out.every((r) => r.place === 1)); assert.ok(out.reduce((a, r) => a + r.score!, 0) > 20);
  }
  // Alone and without moving, the arena falls.
  const alone = new RobotArena(['a'], 1, 'oleadas', 'isla', 1, dice(2));
  for (let i = 0; i < 300 / STEP && !alone.results(); i++) alone.step();
  assert.equal(alone.won, false); assert.deepEqual(alone.results()!.map((r) => r.place), [2]);
  assert.ok(alone.view(0).mine!.robot.down <= 99);
});
test('robo: in free for all the first to the goal wins, and nobody plays alone', () => {
  for (const arena of Object.keys(ARENAS)) {
    const m = new RobotArena(nicks, 0, 'todos', arena, 0.6, dice(4));
    while (!m.results()) m.step();
    const out = m.results()!;
    assert.equal(out[0]!.place, 1); assert.ok(out[0]!.score! >= GOAL || m.view(0).leftMs === 0); assert.ok(out.every((r, i) => !i || r.score! <= out[i - 1]!.score!));
  }
  assert.ok(TODOS_MS > 60_000 && FOES[2].life > FOES[1].life);
  assert.deepEqual([robo.seats({ mode: 'todos', bots: 'no' }, 1), robo.seats({ mode: 'todos', bots: 'no' }, 3), robo.seats({ mode: 'oleadas', bots: 'no' }, 1), robo.seats({ mode: 'oleadas', bots: 'si' }, 1)], [0, 3, 1, 4]);
});
test('robo: the computer takes the place of whoever leaves, and gives it back', () => {
  const m = running('oleadas', 2);
  m.cover(0, true);
  const { x } = m.pilots[0]!.r;
  steps(m, 8);
  assert.notEqual(m.pilots[0]!.r.x, x);
  m.cover(0, false);
  m.act(0, { n: 1, i: [[0, 0, 0, 0]] }); m.step();
  assert.equal(m.view(0).mine!.ack, 1); assert.equal(m.pilots[0]!.r.power, 1);
});
