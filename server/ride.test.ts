import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mod, SEND_EVERY, SHOULDER, spot, trackOf, turnTo } from '../shared/arcade/kart.ts';
import { gridRide, ride, RIDERS, SPECS, type Machine, type RideInput } from '../shared/arcade/ride.ts';
import { rideKind, RideRace } from './arcade/rides.ts';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const nicks = Array.from({ length: RIDERS }, (_, i) => `n${i}`);
const MACHINES: Machine[] = ['bici', 'moto'];
const TRACKS = ['bahia', 'canon', 'fiordo', 'costa', 'desierto', 'nieve'];

test('bici and moto: the computer finishes on every track, and the more skilled go faster', () => {
  for (const machine of MACHINES) for (const id of TRACKS) {
    const [slow, fast] = [0, 1].map((skill) => {
      const race = new RideRace(machine, nicks, 0, id, 1, skill, dice(7));
      for (let i = 0; i < 60 * 150 && !race.results(); i++) race.step();
      const done = race.racers.map((r) => r.done);
      assert.ok(done.every((d) => d !== null), `${machine} ${id} ${skill}: ${done.join(' ')}`);
      return done.reduce((a, b) => a! + b!, 0)! / done.length;
    });
    assert.ok(fast! < slow!, `${machine} ${id}: ${fast} < ${slow}`);
  }
});
test('bici and moto: the page and the server get the same result', () => {
  for (const machine of MACHINES) {
    const race = new RideRace(machine, nicks.slice(0, 1), 1, 'canon', 2, 0.5, dice(3));
    while (race.view(0).t < 0) race.step();
    const own = structuredClone(race.view(0).mine!.ride);
    const random = dice(11);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const steps = Array.from({ length: SEND_EVERY }, (): RideInput => [Math.round((random() * 2 - 1) * 100) / 100, 1, random() < 0.1 ? 1 : 0, random() < 0.5 ? 1 : 0]);
      n += SEND_EVERY;
      race.act(0, { n, i: steps });
      for (const s of steps) { ride(own, s, race.track, SPECS[machine]); race.step(); }
    }
    const { mine } = race.view(0);
    assert.equal(mine!.ack, n);
    assert.ok(Math.hypot(mine!.ride.x - own.x, mine!.ride.z - own.z) < 1e-6);
  }
});
test('bici and moto: sending more steps than there is time for does not help, and garbage is ignored', () => {
  const race = new RideRace('moto', ['a'], 1, 'canon', 2, 0.5, dice(1));
  while (race.view(0).t < 0) race.step();
  const honest = structuredClone(race.view(0).mine!.ride);
  let n = 0;
  for (let i = 0; i < 100; i++) { n += 40; race.act(0, { n, i: Array.from({ length: 40 }, () => [0, 1, 0, 1]) }); race.step(); ride(honest, [0, 1, 0, 1], race.track, SPECS.moto); }
  assert.ok(race.view(0).mine!.ride.run <= honest.run, 'as far as whoever sends one step each time');
  const { x } = race.view(0).mine!.ride;
  for (const bad of [{}, { n: 1e9, i: 'x' }, { n: NaN, i: [] }, { n: n + 1, i: [['x', 1, 0, 0]] }, { n: n + 1, i: [null] }]) race.act(0, bad as Record<string, unknown>);
  assert.equal(race.view(0).mine!.ride.x, x);
  race.act(9, { n: 1, i: [] });
});
test('bici and moto: nobody leaves the walls, flies away or gets more energy than fits', () => {
  for (const machine of MACHINES) for (const id of TRACKS) {
    const track = trackOf(id);
    const k = gridRide(track, 0);
    const random = dice(5);
    let input: RideInput = [0, 1, 0, 0];
    for (let i = 0; i < 6000; i++) {
      if (i % 20 === 0) input = [random() * 2 - 1, random() < 0.9 ? 1 : 0, random() < 0.2 ? 1 : 0, random() < 0.5 ? 1 : 0];
      ride(k, input, track, SPECS[machine]);
      assert.ok(Math.abs(k.lat) <= track.half + SHOULDER - 1 + 1e-6 && k.y >= 0 && k.y < 15 && k.energy >= 0 && k.energy <= 1 && Number.isFinite(k.x + k.z + k.a));
      assert.ok(Math.hypot(k.vx, k.vz) < SPECS[machine].fast * 1.25);
    }
  }
});
test('moto: a whole turn in the air counts as a somersault, and half of one is a fall', () => {
  const track = trackOf('canon');
  const spec = SPECS.moto;
  const jump = (turns: number) => {
    const k = gridRide(track, 0);
    Object.assign(k, { air: true, y: 6, vy: 6, vz: 20 * Math.cos(k.a), vx: 20 * Math.sin(k.a) });
    for (let i = 0; i < 400 && k.air; i++) ride(k, [0, 1, k.flip < turns * 2 * Math.PI - 0.1 ? 1 : 0, 0], track, spec);
    return k;
  };
  const whole = jump(1);
  assert.deepEqual([whole.flips, whole.falls], [1, 0]);
  const half = jump(0.5);
  assert.deepEqual([half.flips, half.falls], [0, 1]);
});
test('moto: every ramp of its tracks lifts who takes it straight', () => {
  for (const id of ['canon', 'bahia', 'fiordo']) {
    const track = trackOf(id);
    assert.ok(track.ramps.length > 0);
    for (const ramp of track.ramps) {
      const k = gridRide(track, 0);
      const at = mod(ramp.i - 6, track.n);
      Object.assign(k, { at, a: track.a[at]!, x: track.x[at]! - Math.cos(track.a[at]!) * ramp.lat, z: track.z[at]! + Math.sin(track.a[at]!) * ramp.lat, lat: ramp.lat, vx: Math.sin(track.a[at]!) * 26, vz: Math.cos(track.a[at]!) * 26 });
      let high = 0;
      for (let i = 0; i < 120; i++) { const to = spot(track, k.at + 4, ramp.lat); ride(k, [Math.max(-1, Math.min(1, -turnTo(k.a, Math.atan2(to.x - k.x, to.z - k.z)) * 3)), 1, 0, 0], track, SPECS.moto); high = Math.max(high, k.y); }
      assert.ok(high > 1, `${id} ${ramp.i}: ${high}`);
    }
  }
});
test('bici and moto: whoever leaves is covered and counts no tricks of the computer; the match ends with places and scores', () => {
  for (const machine of MACHINES) {
    const kind = rideKind(machine);
    const race = kind.create(nicks, 1, { track: 'canon', laps: '1', bots: 'si' }, 0.9) as RideRace;
    race.cover(0, true);
    for (let i = 0; i < 60 * 400 && !race.results(); i++) race.step();
    const out = race.results()!;
    assert.deepEqual(out.map((o) => o.place), nicks.map((_, i) => i + 1));
    assert.deepEqual([...out.map((o) => o.seat)].sort(), nicks.map((_, i) => i));
    if (machine === 'moto') assert.equal(out.find((o) => o.seat === 0)!.score, 0); else assert.equal(out[0]!.score, nicks.length - 1);
  }
});
