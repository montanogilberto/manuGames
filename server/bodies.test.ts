import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomOf } from '../shared/arcade/land.ts';
import { Bodies, shatter } from '../src/arcade/gfx/bodies.ts';

const ROOM = { floor: 0, walls: [-4, 4, -4, 4], gravity: 20 } as const;
const run = (b: Bodies, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) b.step(1 / 60); };
/** Lowest corner of a body. */
const lowest = (b: Bodies, i: number) => { const m: number[] = []; b.write(i, m, 0); return m[13]! - (Math.abs(m[1]!) + Math.abs(m[5]!) + Math.abs(m[9]!)) / 2; };

test('a box falls, ends flat on the floor and sleeps', () => {
  const b = new Bodies(4, ROOM);
  const i = b.add({ at: [0, 3, 0], half: [0.3, 0.1, 0.2], spin: [2, 1, 3], go: [1, 0, 0.5] });
  run(b, 5);
  assert.ok(b.asleep(i)); assert.equal(b.step(1 / 60), false);
  assert.ok(Math.abs(lowest(b, i)) < 0.02, `${lowest(b, i)}`);
  // It lies on one of its faces.
  assert.ok([0.1, 0.2, 0.3].some((h) => Math.abs(b.at[1]! - h) < 0.02), `${b.at[1]}`);
});
test('more bounce goes higher, and never higher than where it fell from', () => {
  const top = (bounce: number) => { const b = new Bodies(1, ROOM); b.add({ at: [0, 2, 0], half: [0.2, 0.2, 0.2], bounce }); let [hit, best] = [false, 0]; b.onHit = () => { hit = true; }; for (let t = 0; t < 200; t++) { b.step(1 / 60); if (hit) best = Math.max(best, b.at[1]!); } return best; };
  assert.ok(top(0.7) > top(0.3) + 0.3 && top(0.7) < 2 && top(0) < 0.25, `${top(0.7)} ${top(0.3)} ${top(0)}`);
});
test('friction stops it sooner', () => {
  const far = (friction: number) => { const b = new Bodies(1, { floor: 0, gravity: 20 }); b.add({ at: [0, 0.1, 0], half: [0.3, 0.1, 0.3], go: [5, 0, 0], friction, bounce: 0 }); run(b, 3); return b.at[0]!; };
  assert.ok(far(0.8) < far(0.2) * 0.5 && far(0.8) > 0, `${far(0.8)} ${far(0.2)}`);
});
test('a heavy one pushes a light one, and neither goes through', () => {
  const b = new Bodies(2, { floor: 0, gravity: 20 });
  const heavy = b.add({ at: [-1, 0.2, 0], half: [0.2, 0.2, 0.2], go: [6, 0, 0], mass: 8, friction: 0.1 });
  const light = b.add({ at: [0, 0.2, 0], half: [0.2, 0.2, 0.2], mass: 1, friction: 0.1 });
  run(b, 1);
  assert.ok(b.at[light * 3]! > b.at[heavy * 3]! + 0.35 && b.at[light * 3]! > 1, `${b.at[heavy * 3]} ${b.at[light * 3]}`);
});
test('one that never moves holds the others up', () => {
  const b = new Bodies(2, ROOM);
  const base = b.add({ at: [0, 0.5, 0], half: [0.5, 0.5, 0.5], mass: 0 });
  const top = b.add({ at: [0.05, 2, 0], half: [0.2, 0.1, 0.2], bounce: 0.1 });
  run(b, 3);
  assert.ok(Math.abs(b.at[top * 3 + 1]! - 1.1) < 0.03, `${b.at[top * 3 + 1]}`);
  assert.deepEqual([...b.at.slice(base * 3, base * 3 + 3)], [0, 0.5, 0]);
  // Without what held it, it falls.
  b.remove(base); run(b, 2);
  assert.ok(b.at[top * 3 + 1]! < 0.25);
});
test('a broken box keeps its volume, and its pieces rest inside the walls', () => {
  const [random, out] = [randomOf(5), new Float32Array(6 * 200)];
  const n = shatter([0.5, 0.3, 0.5], 12, random, out);
  let volume = 0;
  for (let i = 0; i < n; i++) volume += out[i * 6 + 3]! * out[i * 6 + 4]! * out[i * 6 + 5]! * 8;
  assert.equal(n, 12); assert.ok(Math.abs(volume - 0.6) < 1e-4);
  const b = new Bodies(96, ROOM);
  for (let block = 0; block < 8; block++) for (let i = 0; i < 12; i++) b.add({ at: [block - 3.5 + out[i * 6]!, 0.3 + out[i * 6 + 1]!, out[i * 6 + 2]!], half: [out[i * 6 + 3]! * 0.96, out[i * 6 + 4]! * 0.96, out[i * 6 + 5]! * 0.96], go: [(random() - 0.5) * 6, 3 + random() * 4, (random() - 0.5) * 6], spin: [random() * 9, random() * 9, random() * 9] });
  const free = b.add({ at: [0, 0, 0], half: [1, 1, 1] });
  assert.equal(free, -1);
  run(b, 6);
  let awake = 0;
  for (let i = 0; i < 96; i++) {
    if (!b.asleep(i)) awake++;
    assert.ok(Math.abs(b.at[i * 3]!) < 4.05 && Math.abs(b.at[i * 3 + 2]!) < 4.05 && b.at[i * 3 + 1]! > 0 && b.at[i * 3 + 1]! < 1.5 && lowest(b, i) > -0.05, `${[...b.at.slice(i * 3, i * 3 + 3)]} ${lowest(b, i)}`);
  }
  assert.ok(awake < 10, `${awake} still moving`);
});
test('grain gives splinters', () => {
  const out = new Float32Array(6 * 8);
  const n = shatter([0.5, 0.3, 0.5], 8, randomOf(2), out, [0.15, 1, 1]);
  for (let i = 0; i < n; i++) assert.equal(out[i * 6 + 3], 0.5);
});
test('it moves the same whatever the frames take', () => {
  const end = (dt: number) => { const b = new Bodies(1, ROOM); b.add({ at: [0, 2, 0], half: [0.2, 0.1, 0.3], spin: [3, 2, 1], go: [1, 2, 0] }); for (let i = 0; i < Math.round(1 / dt); i++) b.step(dt); return b.at[0]!; };
  assert.ok(Math.abs(end(1 / 30) - end(1 / 60)) < 0.05, `${end(1 / 30)} ${end(1 / 60)}`);
});
test('200 pieces cost little', () => {
  const [b, random] = [new Bodies(220, ROOM), randomOf(3)];
  for (let i = 0; i < 220; i++) b.add({ at: [(random() - 0.5) * 7, 0.5 + random() * 3, (random() - 0.5) * 7], half: [0.08 + random() * 0.1, 0.08 + random() * 0.08, 0.08 + random() * 0.1], spin: [random() * 9, random() * 9, random() * 9] });
  const from = process.cpuUsage();
  run(b, 1);
  const each = process.cpuUsage(from).user / 1000 / 60;
  // Time of the processor, not of the clock, and very wide: the machine may be busy.
  assert.ok(each < 12, `${each.toFixed(2)} ms per frame`);
});
