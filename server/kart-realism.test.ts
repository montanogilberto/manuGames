import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHOULDER, trackOf } from '../shared/arcade/kart.ts';
import { rubbing, sideGrip } from '../shared/arcade/tires.ts';
import { bumpAt, cameraLimit, Gearbox, Grime, Ride, roomBehind, SOILS, WHEELS } from '../src/arcade/kartRide.ts';
import { KartRace } from './arcade/kart.ts';

const FLAT = [0, 0, 0, 0];
const run = (r: Ride, seconds: number, ahead = 0, right = 0, ground: readonly number[] = FLAT, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) r.step(dt, ground, ahead, right); return r; };

test('kart: the body goes down in front when it brakes, up when it speeds up, and to the outside of the turn', () => {
  assert.ok(run(new Ride(), 1.5, -25).pitch > 0.03);
  assert.ok(run(new Ride(), 1.5, 20).pitch < -0.03);
  // Turning right, the left side goes down.
  assert.ok(run(new Ride(), 1.5, 0, 20).roll < -0.03);
  const still = run(new Ride(), 2);
  assert.deepEqual([still.heave, still.pitch, still.roll].map((v) => Math.abs(v) < 1e-6), [true, true, true]);
});
test('kart: the springs calm down, and give the same on slow and fast screens', () => {
  const r = new Ride(); r.kick(2.5, 2.5, 2.5); run(r, 0.1);
  assert.ok(Math.abs(r.heave) > 0.01);
  run(r, 3);
  assert.ok(Math.abs(r.heave) + Math.abs(r.pitch) + Math.abs(r.roll) < 0.002);
  const [slow, fast] = [run(new Ride(), 1, -20, 10, FLAT, 1 / 30), run(new Ride(), 1, -20, 10, FLAT, 1 / 120)];
  assert.ok(Math.abs(slow.pitch - fast.pitch) < 0.01 && Math.abs(slow.roll - fast.roll) < 0.01);
});
test('kart: a wheel on the curb goes up and the body leans; the outer wheels carry the turn', () => {
  const r = run(new Ride(), 1, 0, 0, [0, 0.06, 0, 0.06]);
  assert.ok(r.wheel[1]! > 0.05 && r.roll > 0.01 && WHEELS[1]![0] > 0);
  const turn = run(new Ride(), 1, 0, 15);
  assert.ok(turn.load[1]! > turn.load[0]!, 'turning right, the left wheels carry more');
  assert.equal(bumpAt(8.4, 8, 0, 0), 0.06);
});
test('kart: the gears go up and down one by one, without hunting', () => {
  const box = new Gearbox();
  const gears = new Set<number>();
  for (let v = 0; v < 40; v += 0.1) { box.update(v, 1, 1 / 60); gears.add(box.gear); assert.ok(box.rpm >= 0 && box.rpm <= 1); }
  assert.deepEqual([...gears], [0, 1, 2, 3, 4]);
  let changes = 0;
  let was = box.gear;
  for (let i = 0; i < 300; i++) { box.update(25.3 + Math.sin(i) * 0.4, 1, 1 / 60); if (box.gear !== was) { changes++; was = box.gear; } }
  assert.ok(changes <= 1);
});
test('kart: dirt sticks off the road, water washes it, snow melts, and nothing leaves its limits', () => {
  for (const soil of Object.values(SOILS)) {
    const g = new Grime();
    for (let i = 0; i < 600; i++) g.update(soil, 13, 1, 0, 1 / 60);
    const dirty = g.dirt;
    assert.ok(dirty > 0.5 && dirty <= 1);
    for (let i = 0; i < 1200; i++) g.update(soil, 28, 0, 1, 1 / 60);
    assert.ok(g.dirt < dirty && g.wet >= 0 && g.wet <= 1);
  }
});
test('kart: the camera stays inside the walls', () => {
  const track = trackOf('nieve');
  const limit = cameraLimit(track);
  for (const across of [-1, -0.5, 0, 0.5, 1]) for (const lat of [-11, -5, 0, 5, 11]) {
    const back = roomBehind(lat, across, 8, limit);
    assert.ok(back >= 3.4 && back <= 8 && (back === 3.4 || Math.abs(lat - across * back) <= limit + 1e-9), `${lat} ${across}`);
  }
  assert.ok(limit > track.half + SHOULDER);
});
test('kart: the tires hold less when pushed too far and on soft ground, and the races still end', () => {
  assert.ok(sideGrip(2, false, false) > sideGrip(14, false, false) && sideGrip(14, false, false) > sideGrip(14, true, false));
  assert.ok(sideGrip(2, false, true) < sideGrip(2, false, false));
  assert.equal(rubbing(0, 25, true, false, false), 0);
  assert.ok(rubbing(9, 20, true, false, false) > 0.9 && rubbing(0, 20, false, true, false) > 0.5);
  for (const id of ['costa', 'desierto', 'nieve']) {
    const race = new KartRace(['a', 'b', 'c', 'd', 'e', 'f'], 0, id, 1, () => 0.5);
    for (let i = 0; i < 60 * 90; i++) race.step();
    const { a } = { a: race.racers.map((r) => r.done) };
    assert.ok(a.every((t) => t !== null && t > 12_000 && t < 75_000), `${id}: ${a.join(' ')}`);
  }
});
