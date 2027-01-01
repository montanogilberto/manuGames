import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blast, emptyGrid, POWER, SIDE } from '../shared/arcade/bloques.ts';
import { drive, FUSE, gridKart, ITEMS, spot, STEP, trackOf, type Item } from '../shared/arcade/kart.ts';
import { ARMOR, LIFE } from '../shared/arcade/robots.ts';
import { ICE, type Power } from '../shared/arcade/powers.ts';
import { Basketball } from './arcade/basket.ts';
import { Bloques } from './arcade/bloques.ts';
import { Football } from './arcade/gol.ts';
import { KartRace } from './arcade/kart.ts';
import { SkateJam } from './arcade/patineta.ts';
import { Powers } from './arcade/powers.ts';
import { RobotArena } from './arcade/robo.ts';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const run = (m: { step(): void }, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) m.step(); };

test('powers: one is kept at a time, and the ice is not spent with nobody near', () => {
  const p = new Powers(['hielo'], 2, { x: 0, z: 0, reach: 1 }, dice(1));
  const bodies = [{ x: 0, z: 0, team: 0, bot: false }, { x: 50, z: 0, team: 1, bot: false }];
  for (let i = 0; i < 1500; i++) p.step(STEP, bodies);
  assert.equal(p.view(0).mine, 'hielo');
  assert.ok(p.gifts.length <= 2 && p.gifts.length > 0, 'the rest stays on the ground');
  assert.equal(p.use(0, bodies), -1); assert.equal(p.view(0).mine, 'hielo');
  bodies[1]!.x = 5;
  assert.equal(p.use(0, bodies), 1);
  assert.deepEqual([p.view(0).mine, p.view(0).on[1], p.view(0).last], ['', ICE, [1, 0, 'hielo']]);
  assert.equal(p.view(-1).mine, '');
});
/** A race with six people, all of them stopped and in this order: the first seat goes last. */
const race = () => {
  const m = new KartRace(Array.from({ length: 6 }, (_, i) => `n${i}`), 6, 'costa', 3, dice(2));
  while (m.view(0).t < 0) m.step();
  m.racers.forEach(({ k }, i) => { Object.assign(k, spot(m.track, 20 + i * 12, 0), { at: 20 + i * 12, run: 20 + i * 12, lat: 0, vx: 0, vz: 0, item: '' }); });
  return m;
};
let n = 0;
const use = (m: KartRace, seat: number, item: Item) => { m.racers[seat]!.k.item = item; m.racers[seat]!.k.held = false; m.act(seat, { n: ++n + 1000, i: [[0, 0, 0, 1]] }); m.step(); };

test('kart: changing places swaps the whole race, a shield stops it, and the first one keeps it', () => {
  const m = race();
  const [a, b] = [m.racers[0]!.k, m.racers[1]!.k];
  const [was, other] = [a.run, b.run];
  use(m, 0, 'cambio');
  assert.deepEqual([a.run, b.run], [other, was]); assert.equal(a.item, '');
  assert.deepEqual(m.view(0).swap, [1, 0, 1]);
  m.racers[2]!.k.shield = 5;
  use(m, 0, 'cambio');
  assert.equal(a.run, other); assert.equal(m.racers[2]!.k.shield, 0);
  use(m, 5, 'cambio');
  assert.equal(m.racers[5]!.k.item, 'cambio');
});
test('kart: the lightning slows who goes in front, and neither a shield nor super speed lets it through', () => {
  const m = race();
  m.racers[3]!.k.shield = 5; m.racers[4]!.k.rush = 2;
  use(m, 1, 'rayo');
  assert.deepEqual(m.racers.map(({ k }) => k.slow > 0), [false, false, true, false, false, true]);
  assert.equal(m.racers[3]!.k.shield, 0); assert.ok(m.racers[4]!.k.rush > 1);
});
test('kart: the pie reaches the next one and the water balloon who is near where it falls', () => {
  const m = race();
  use(m, 0, 'pastel');
  assert.equal(m.view(0).pies.length, 1); assert.equal(m.view(0).tops.length, 0);
  run(m, 1);
  assert.ok(m.racers[1]!.k.spin > 0 && m.racers[0]!.k.spin === 0); assert.equal(m.view(0).pies.length, 0);
  const w = race();
  use(w, 2, 'globo');
  assert.equal(w.view(0).balloons.length, 1);
  run(w, FUSE + 0.1);
  assert.deepEqual(w.racers.map(({ k }) => k.spin > 0), [false, false, false, true, false, false]);
});
test('kart: the triple turbo is used three times, super speed is faster, and every item exists', () => {
  const track = trackOf('costa');
  const k = gridKart(track, 0);
  k.item = 'triple';
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) { drive(k, [0, 1, 0, i % 2 ? 0 : 1], track); if (i % 2 === 0) seen.push(k.item); }
  assert.deepEqual(seen, ['doble', 'turbo', '']);
  const top = (item: Item) => { const o = gridKart(track, 0); o.item = item; let v = 0; for (let i = 0; i < 180; i++) { drive(o, [0, 1, 0, i === 60 ? 1 : 0], track); v = Math.max(v, Math.hypot(o.vx, o.vz)); } return v; };
  assert.ok(top('super') > top('turbo') + 3);
  assert.ok(!ITEMS.front.includes('rayo') && !ITEMS.front.includes('cambio') && ITEMS.back.includes('super'));
});
test('gol: a slide takes the ball from a rival, who falls, and it cannot be repeated at once', () => {
  const m = new Football(['a', 'b'], 2, false, 120_000, dice(3), 0.5, true);
  run(m, 3.1);
  const [a, b] = m.players;
  Object.assign(a!, { x: 0, z: 5 }); Object.assign(m.ball, { x: 0, z: 5, vx: 0, vz: 0 }); Object.assign(b!, { x: 12, z: -8 });
  run(m, 1);
  assert.equal(m.view(0).own, 0);
  Object.assign(b!, { x: a!.x + 3.5, z: a!.z, a: -Math.PI / 2 });
  m.act(1, { x: 0, z: 0, attack: true });
  m.step();
  assert.equal(m.view(0).act[1], 1);
  run(m, 0.4);
  assert.equal(m.view(0).own, 1); assert.ok(a!.trip > 0);
  run(m, 0.3);
  m.act(0, { x: 0, z: 0, attack: true }); m.act(1, { x: 0, z: 0, attack: true }); m.step();
  assert.equal(b!.slide, 0);
});
test('gol and basket: the ice makes a rival drop the ball, and without powers there are none', () => {
  for (const make of [(on: boolean) => new Football(['a', 'b'], 2, false, 120_000, dice(3), 0.5, on), (on: boolean) => new Basketball(['a', 'b'], 2, false, 120_000, 0.5, dice(3), on)]) {
    const m = make(true);
    run(m, 3.1);
    Object.assign(m.players[0]!, { x: 3, z: 3 }); Object.assign(m.players[1]!, { x: 8, z: 3 }); Object.assign(m.ball, { x: 3, z: 3, y: 0.5, vx: 0, vz: 0, vy: 0 });
    run(m, 0.5);
    assert.equal(m.view(0).own, 0);
    m.powers!.seats[1]!.has = 'hielo';
    m.act(1, { x: 0, z: 0, shoot: false, power: true });
    assert.equal(m.view(0).own, -1);
    const { x } = m.players[0]!;
    m.act(0, { x: 1, z: 0, shoot: false }); run(m, 1);
    assert.ok(Math.abs(m.players[0]!.x - x) < 0.6, 'it cannot move');
    const plain = make(false);
    run(plain, 20);
    assert.equal(plain.view(0).powers, null);
    plain.act(0, { x: 0, z: 0, shoot: false, power: true, attack: true });
  }
});
test('patineta: a shove makes the nearest one fall, who then has some peace; and the jump is higher', () => {
  const m = new SkateJam(['a', 'b'], 2, 'playa', 2, 0.5, dice(3), true);
  run(m, 7.5);
  const [a, b] = m.riders.map((r) => r.s);
  Object.assign(a!, { x: 0, z: 14, v: 0 }); Object.assign(b!, { x: 1.5, z: 14, v: 0 });
  m.act(0, { attack: true });
  assert.ok(b!.fall > 0 && a!.score === 100); assert.deepEqual(m.view(0).shove, [1, 0, 1]);
  run(m, 2.6);
  Object.assign(b!, { x: a!.x + 1, z: a!.z, y: a!.y });
  m.act(0, { attack: true });
  assert.equal(b!.fall, 0);
  const high = (kind: Power | '') => {
    const j = new SkateJam(['a'], 1, 'playa', 2, 0.5, dice(3), true);
    run(j, 4.1); Object.assign(j.riders[0]!.s, { x: 0, z: 12, v: 0, a: 0 });
    j.powers!.seats[0]!.has = kind; j.act(0, { power: true }); j.act(0, { n: 1, i: [[0, 0, 1, 0]] });
    let y = 0; for (let i = 0; i < 90; i++) { j.step(); y = Math.max(y, j.riders[0]!.s.y); } return y;
  };
  assert.ok(high('salto') > high('') * 1.8);
});
test('robo: the armor takes the blows, and the ice stops the foes', () => {
  const m = new RobotArena(['a'], 1, 'oleadas', 'isla', 0.5, dice(7));
  while (m.view(0).t < 0) m.step();
  const p = m.pilots[0]!;
  m.gifts = [{ x: p.r.x, z: p.r.z, kind: 3 }]; m.step();
  assert.equal(p.armor, ARMOR);
  m.enter(0); Object.assign(m.foes[0]!, { born: 0, x: p.r.x + 1.5, z: p.r.z, life: 500 });
  run(m, 0.5);
  assert.ok(p.armor < ARMOR); assert.equal(p.life, LIFE);
  Object.assign(m.foes[0]!, { x: 15, z: 0, vx: 0, vz: 0 });
  m.gifts = [{ x: p.r.x, z: p.r.z, kind: 4 }]; run(m, 1);
  assert.deepEqual([m.foes[0]!.x, m.foes[0]!.z], [15, 0]);
});
test('bloques: the power needs its lines, a bomb takes 3 by 3, and nothing else is accepted', () => {
  const full = emptyGrid().map((_, i) => (i % 2 ? 1 : 0));
  assert.equal(blast(full, 0, 0).broken.length, 2); assert.ok(blast(full, 4, 4).grid.filter(Boolean).length === SIDE * SIDE / 2 - blast(full, 4, 4).broken.length);
  const m = new Bloques(['a'], 60_000, dice(3));
  for (let i = 0; i < 31; i++) m.step();
  const p = (m as unknown as { players: { grid: number[]; power: number; hand: (number | null)[] }[] }).players[0]!;
  p.grid = [...full];
  m.act(0, { power: 'bomba', x: 4, y: 4 });
  assert.equal(m.view(0).mine!.moves, 0);
  p.power = POWER;
  for (const bad of [{ power: 'x' }, { power: 'bomba' }, { power: 'bomba', x: 99, y: 0 }, { power: 'bomba', x: 0.5, y: 0 }, { power: null }]) m.act(0, bad);
  assert.equal(m.view(0).mine!.moves, 0);
  m.act(0, { power: 'bomba', x: 4, y: 4 });
  assert.deepEqual([m.view(0).mine!.moves, m.view(0).mine!.power], [1, 0]);
  p.power = POWER; p.hand = [null, 0, null];
  m.act(0, { power: 'cambio' });
  assert.ok(m.view(0).mine!.hand.every((h) => h !== null));
});
