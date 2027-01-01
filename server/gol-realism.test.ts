import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aim, BALL, bar, fly, net, post, rollOn, type Ball } from '../shared/arcade/ball.ts';
import { BALL_R as R, FIELD, STEP } from '../shared/arcade/gol.ts';
import { cloth, weave } from '../src/arcade/gfx/cloth.ts';
import { reachFor, Spring, Steps, type Reach } from '../src/arcade/gfx/limbs.ts';
import { Football } from './arcade/gol.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }

test('sheets are sewn where they touch', () => {
  const w = weave();
  w.sheet(4, 2, (u, v) => [u, v, 0]);
  w.sheet(4, 2, (u, v) => [u, 1, v]);
  assert.equal(w.points.length / 3, 15 + 15 - 5);
  assert.ok(Math.max(...w.index) < 25 && w.uv.length === 50);
});
test('a net hangs, sleeps, gives way to a ball and comes back', () => {
  const w = weave();
  w.sheet(12, 8, (u, v) => [u * 3, v * 2, 0]);
  const mesh = cloth(w.points, w.links, { pinned: (x, y) => y > 1.99 || y < 0.01 || x < 0.01 || x > 2.99 });
  const steps = (n: number) => { let moved = 0; for (let i = 0; i < n; i++) if (mesh.step(1 / 60)) moved++; return moved; };
  const deep = () => { let z = 0; for (let i = 2; i < mesh.at.length; i += 3) z = Math.max(z, mesh.at[i]!); return z; };
  steps(900);
  assert.equal(mesh.awake, false);
  assert.equal(steps(10), 0);
  const calm = deep();
  for (let i = 0; i < 30; i++) { mesh.ball(1.5, 1, -0.4 + i * 0.02, 0.45); steps(1); }
  assert.ok(deep() > calm + 0.3, `${deep()}`);
  for (let i = 0; i < mesh.at.length; i += 3) assert.ok(Math.hypot(mesh.at[i]! - 1.5, mesh.at[i + 1]! - 1, mesh.at[i + 2]! - 0.18) > 0.4, 'the ball goes through the net');
  mesh.ball(0, 0, 0, 0); steps(1200);
  assert.ok(deep() < 0.4 && !mesh.awake);
  assert.deepEqual([...mesh.at.slice(0, 3)], [0, 0, 0], 'the pinned points do not move');
  assert.ok(mesh.at.every(Number.isFinite));
});
test('a leg reaches its point, with the knee bent forward', () => {
  const out: Reach = { x: 0, z: 0, bend: 0, stretch: 0 };
  const foot = (r: Reach, a: number, b: number) => {
    const [y0, z0] = [-(a + b * Math.cos(r.bend)), -b * Math.sin(r.bend)];
    const [x, y1] = [-y0 * Math.sin(r.z), y0 * Math.cos(r.z)];
    return [x, y1 * Math.cos(r.x) - z0 * Math.sin(r.x), y1 * Math.sin(r.x) + z0 * Math.cos(r.x)];
  };
  for (const [x, y, z] of [[0, -0.7, 0], [0.2, -0.6, 0.3], [-0.15, -0.5, -0.4], [0.1, -0.75, 0.2]] as const) for (const fold of [1, -1] as const) {
    foot(reachFor(out, x, y, z, 0.45, 0.45, fold), 0.45, 0.45).forEach((n, i) => assert.ok(Math.abs(n - [x, y, z][i]!) < 1e-6, `${n}`));
    assert.equal(Math.sign(out.bend), fold);
  }
  reachFor(out, 0, -3, 0, 0.45, 0.45);
  assert.ok(out.stretch === 1 && Math.abs(foot(out, 0.45, 0.45)[1]! + 0.898) < 0.01);
  reachFor(out, 0, 0, 0, 0.45, 0.45);
  assert.ok([out.x, out.z, out.bend].every(Number.isFinite));
});
test('a spring arrives, swings only if it should, and holds with long frames', () => {
  for (const dt of [1 / 144, 1 / 60, 0.1]) {
    const [firm, loose] = [new Spring(2), new Spring(2, 0.25)];
    let top = 0;
    for (let t = 0; t < 6; t += dt) { assert.ok(firm.to(1, dt) < 1.02); top = Math.max(top, loose.to(1, dt)); }
    assert.ok(Math.abs(firm.value - 1) < 0.01 && Math.abs(loose.value - 1) < 0.05);
    if (dt < 0.05) assert.ok(top > 1.15);
  }
});
test('a foot on the ground does not slide', () => {
  for (const speed of [1.5, 4, 8.6]) {
    const steps = new Steps({ base: 0.9, perSpeed: 0.33, wide: 0.16, lift: 0.12, liftFast: 0.45, fast: 7 });
    const before = [0, 1].map(() => ({ x: 0, z: 0, down: false }));
    let [x, landed, reach] = [0, 0, 0];
    for (let n = 0; n < 600; n++) {
      x += speed / 60;
      steps.move(x, 0, Math.PI / 2, speed, 0, 1 / 60);
      if (steps.landed >= 0) landed++;
      steps.feet.forEach((f, i) => {
        if (f.down && before[i]!.down) assert.deepEqual([f.x, f.z], [before[i]!.x, before[i]!.z]);
        if (f.down && n > 120) reach = Math.max(reach, Math.abs(f.x - x));
        assert.ok(f.y >= 0 && f.y < 0.5);
        Object.assign(before[i]!, f);
      });
    }
    assert.ok(landed > 8 && reach < 0.85, `${speed}: ${landed} steps, ${reach} m`);
  }
  const steps = new Steps({ base: 0.9, perSpeed: 0.33, wide: 0.16, lift: 0.12, liftFast: 0.45, fast: 7 });
  let moves = 0;
  for (let n = 0; n < 300; n++) { steps.move(3, 3, 1, 0, 0, 1 / 60); if (!steps.feet[0].down || !steps.feet[1].down) moves++; }
  assert.equal(moves, 0, 'standing still, no foot moves');
});

const still = (more: Partial<Ball> = {}): Ball => ({ x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ...more });
const energy = (b: Ball) => (b.vx ** 2 + b.vy ** 2 + b.vz ** 2) / 2 + (R * R * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2)) / 3 + BALL.gravity * b.y;
test('a ball rolls, slows down and stops, turning with the ground', () => {
  const b = still({ vx: 8, vz: 3 }); rollOn(b, R);
  for (let n = 0; n < 30; n++) fly(b, R, STEP);
  assert.ok(Math.abs(b.vx + b.wz * R) < 0.05 && Math.abs(b.vz - b.wx * R) < 0.05, 'it slides');
  for (let n = 0; n < 60 * 8; n++) fly(b, R, STEP);
  assert.deepEqual([b.vx, b.vz, b.y], [0, 0, R]);
  assert.ok(b.x > 4 && b.x < 10, `${b.x}`);
});
test('each bounce is lower, never gives energy, and grips the ball', () => {
  const b = still({ y: 4, vx: 6 });
  const hits: number[] = []; let before = energy(b);
  for (let n = 0; n < 60 * 6; n++) { const hit = fly(b, R, STEP); if (hit) hits.push(hit); const now = energy(b); assert.ok(now < before + 0.2, `${n}: ${before} ${now}`); before = now; }
  assert.ok(hits.length >= 3 && hits.every((h, i) => !i || h < hits[i - 1]!), `${hits}`);
  assert.ok(b.wz < 0 || b.vx === 0);
});
test('side spin bends the way, and the kick makes up for it', () => {
  const shot = (wy: number, fix: boolean) => { const b = still({ vx: 25, vy: 3.5, wy }); if (fix) aim(b, R, 14, STEP); const start = Math.atan2(b.vx, b.vz); let wide = 0; while (b.x < 14) { fly(b, R, STEP); wide = Math.max(wide, Math.abs(b.z)); } return { z: b.z, start, wide }; };
  const [left, right] = [shot(50, false), shot(-50, false)];
  assert.ok(left.z < -0.5 && Math.abs(left.z + right.z) < 1e-6, `${left.z} ${right.z}`);
  const fixed = shot(50, true);
  assert.ok(Math.abs(fixed.z) < 0.15 && fixed.wide > 0.2 && fixed.wide < 1.2, JSON.stringify(fixed));
});
test('posts, bar and net', () => {
  const b = still({ x: 20.6, z: 3.5, vx: 20 });
  assert.ok(post(b, R, 21, 3.6, 0.1) > 15 && b.vx < 0 && Math.hypot(b.x - 21, b.z - 3.6) > R);
  const high = still({ x: 20.6, y: 2.3, vx: 20 });
  assert.ok(bar(high, R, 21, 2.4, 0.1) > 15 && high.vx < 0);
  const inside = still({ x: 21, vx: 25 }); let deepest = 0; let back = 0;
  for (let n = 0; n < 120; n++) { fly(inside, R, STEP); net(inside, -1, 0, inside.x - 21 + R - FIELD.deep + 0.25, STEP); deepest = Math.max(deepest, inside.x); back = Math.min(back, inside.vx); }
  assert.ok(deepest > 23 && deepest < 24 && back > -1.5 && back < 0, `${deepest} ${back}`);
});
test('the ball stays on the field in whole matches, and the spin travels only when it matters', () => {
  let [spins, views] = [0, 0];
  for (const seed of [1, 2, 3]) {
    const m = new Football(['a', 'b', 'c', 'd'], 0, false, 60_000, dice(seed));
    for (let n = 0; n < 60 * 150 && !m.results(); n++) {
      m.step(); const { x, y, z } = m.ball;
      assert.ok(Math.abs(x) < FIELD.x + FIELD.deep + 0.8 && Math.abs(z) < FIELD.z && y >= R - 1e-9 && y < 8, `${x} ${y} ${z}`);
      const v = m.view(0); views++;
      if (v.spin) { spins++; assert.ok(v.own < 0 && v.spin.every(Number.isInteger)); }
    }
  }
  assert.ok(spins > 50 && spins < views * 0.6, `${spins} of ${views}`);
});
