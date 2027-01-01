import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EFFECT_IDS, EFFECTS, SLOTS_OF, type EffectId } from '../shared/arcade/effects.ts';
import { POWER } from '../shared/arcade/bloques.ts';
import { spot } from '../shared/arcade/kart.ts';
import { optionsOf, type ArcadeId, type FromArcade } from '../shared/arcade/protocol.ts';
import { ARMOR } from '../shared/arcade/robots.ts';
import { Flights } from './arcade/aviones.ts';
import { Bloques } from './arcade/bloques.ts';
import { Football } from './arcade/gol.ts';
import { KartRace } from './arcade/kart.ts';
import { KINDS } from './arcade/kinds.ts';
import { Loteria, Memorama } from './arcade/mesa.ts';
import { Powers } from './arcade/powers.ts';
import { RideRace } from './arcade/rides.ts';
import { RobotArena } from './arcade/robo.ts';
import { Rooms } from './arcade/rooms.ts';
import { Coins } from './coins.ts';
import { Presence } from './presence.ts';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const GAMES = Object.keys(SLOTS_OF) as ArcadeId[];

test('every game has skins, and all of them can be played with any skin of theirs', () => {
  assert.deepEqual(GAMES.sort(), Object.keys(KINDS).sort());
  for (const game of GAMES) {
    const kind = KINDS[game];
    const ids = EFFECT_IDS.filter((id) => SLOTS_OF[game].includes(EFFECTS[id].slot));
    assert.ok(ids.length >= 2, game);
    for (const id of ids) {
      const options = optionsOf(game, {});
      const seats = Math.max(kind.min, kind.seats(options, 1));
      const m = kind.create(Array.from({ length: seats }, (_, i) => `n${i}`), 1, options);
      assert.ok(m.gift, `${game} gives nothing`);
      m.gift(0, [id]);
      m.cover(0, true);
      for (let i = 0; i < 1500 && !m.results(); i++) m.step();
      assert.doesNotThrow(() => JSON.stringify(m.view(0)));
    }
  }
});

test('the advantage counts in every match, also between people, and the glow is seen', () => {
  const given: [number, readonly EffectId[]][] = [];
  const spy = { ...KINDS, golgmo: { ...KINDS.golgmo, create: (...all: Parameters<typeof KINDS.golgmo.create>) => { const m = KINDS.golgmo.create(...all); m.gift = (seat, skins) => { given.push([seat, skins]); }; return m; } } };
  const coins = new Coins('only-for-these-tests-0123456789abcdef');
  const opened = coins.open(''); assert.ok(opened.on);
  let { wallet } = coins.claim(opened.wallet, coins.prize(1000));
  for (const id of ['dragon', 'titan']) wallet = coins.effect(wallet, id, true).wallet;
  const play = (people: number, sides: string) => {
    given.length = 0;
    const rooms = new Rooms(spy, new Presence(), Date.now, coins);
    const got: FromArcade[] = [];
    const wires = Array.from({ length: people }, (_, i) => ({ send: (m: FromArcade) => { if (!i) got.push(m); } }));
    rooms.handle(wires[0]!, { t: 'create', game: 'golgmo', options: { sides } });
    const { code } = got.findLast((m) => m.t === 'room')!;
    for (const w of wires.slice(1)) rooms.handle(w, { t: 'enter', game: 'golgmo', code });
    rooms.handle(wires[0]!, { t: 'card', wallet });
    rooms.handle(wires[0]!, { t: 'start' });
    const room = got.findLast((m) => m.t === 'room')!;
    assert.equal(room.phase, 'playing'); assert.equal(room.players.length, people);
    assert.deepEqual([room.effects[0], room.players[0]!.effects], [['dragon'], ['dragon']], 'only those of this game');
    return given.length;
  };
  assert.deepEqual([play(1, 'contra'), play(2, 'contra'), play(2, 'juntas')], [1, 1, 1]);
});

test('powers: they start, last longer, are used twice and protect', () => {
  const p = new Powers(['rayo', 'hielo', 'canon'], 2, { x: 0, z: 0, reach: 0 }, dice(1));
  const bodies = [{ x: 0, z: 0, team: 0, bot: false }, { x: 3, z: 0, team: 1, bot: false }];
  p.gift(0, ['estelar', 'gelatina']); p.gift(1, ['unicornio']);
  assert.equal(p.seats[0]!.has, 'canon');
  p.use(0, bodies); assert.ok(p.seats[0]!.shot > 14); assert.equal(p.view(0).mine, '');
  Object.assign(p.seats[0]!, { has: 'hielo', again: true });
  Object.assign(p.seats[1]!, { has: 'rayo' }); p.use(1, bodies);
  assert.equal(p.seats[1]!.fast, 6); assert.ok(p.safe(1));
  assert.equal(p.use(0, bodies), -1, 'the ice does not work, and is not spent');
  p.seats[1]!.fast = 0;
  assert.equal(p.use(0, bodies), 1); assert.equal(p.seats[0]!.has, 'hielo');
  assert.equal(p.use(0, bodies), 1); assert.equal(p.seats[0]!.has, '');
  const off = new Football(['a', 'b'], 1, false, 60_000, dice(1));
  assert.doesNotThrow(() => off.gift(0, ['dragon']), 'without powers there is nothing to give');
});

test('kart: it starts with a super speed, throws two pies, and the chocolate one lasts longer', () => {
  const m = new KartRace(['a', 'b'], 2, 'costa', 3, dice(2));
  m.gift(0, ['cometa', 'fresa']); m.gift(1, ['chocolate']);
  assert.equal(m.racers[0]!.k.item, 'super');
  while (m.view(0).t < 0) m.step();
  const put = (i: number, at: number) => Object.assign(m.racers[i]!.k, spot(m.track, at, 0), { at, run: at, lat: 0, vx: 0, vz: 0, spin: 0 });
  let n = 0;
  const press = (seat: number, use: 0 | 1) => { m.act(seat, { n: ++n, i: [[0, 0, 0, use]] }); m.step(); };
  put(0, 200); put(1, 20);
  Object.assign(m.racers[0]!, { again: true }); m.racers[0]!.k.item = 'pastel';
  press(0, 1); assert.equal(m.racers[0]!.k.item, 'pastel'); press(0, 0);
  press(0, 1); assert.equal(m.racers[0]!.k.item, '');
  put(0, 32); m.racers[1]!.k.item = 'pastel'; press(1, 1);
  let most = 0; for (let i = 0; i < 120; i++) { m.step(); most = Math.max(most, m.racers[0]!.k.spin); }
  assert.ok(most > 1.5, `${most}`);
});

test('the other games: turbo, armor, blocks and tables', () => {
  const plane = new Flights(['a', 'b'], 1, { map: 'islas', play: 'carrera' });
  plane.gift(0, ['fenix', 'fantasma']); assert.equal(plane.planes[0]!.k.charge, 1);
  while (plane.view(0).t < 0) plane.step();
  Object.assign(plane.planes[0]!.k, { slow: 1.6 }); plane.act(0, { n: 1, i: [[0, 0, 0, 0]] }); plane.step();
  assert.ok(plane.planes[0]!.k.slow <= 0.8 && plane.planes[0]!.k.slow > 0.7);

  const moto = new RideRace('moto', ['a', 'b'], 1, 'costa', 2);
  moto.gift(0, ['fenix']); assert.equal(moto.racers[0]!.k.energy, 1);

  const robots = new RobotArena(['a', 'b'], 1, 'todos', 'isla');
  robots.gift(0, ['titan']); assert.deepEqual(robots.pilots.map((p) => p.armor), [ARMOR, 0]);

  const blocks = new Bloques(['a', 'b'], 60_000);
  blocks.gift(0, ['fiesta']); assert.deepEqual([blocks.view(0).mine!.power, blocks.view(1).mine!.power], [POWER, 0]);

  const cards = new Memorama(['a', 'b'], 1, 8, dice(3));
  cards.gift(0, ['buho', 'trebol']);
  assert.deepEqual([cards.view(0).scores, cards.view(0).taken.filter((t) => t === 0).length], [[1, 0], 2]);
  const miss = () => {
    const all = (cards as unknown as { cards: number[] }).cards;
    const free = cards.view(0).taken.flatMap((t, i) => (t === null ? [i] : []));
    const other = free.find((i) => all[i] !== all[free[0]!])!;
    cards.act(0, { flip: free[0] }); cards.act(0, { flip: other });
    for (let i = 0; i < 20; i++) cards.step();
  };
  miss(); assert.equal(cards.view(0).turn, 0, 'the first miss is forgiven'); assert.deepEqual(cards.view(0).up, []);
  miss(); assert.equal(cards.view(0).turn, 1);

  const both = new Memorama(['a', 'b'], 2, 8, dice(5));
  both.gift(0, ['buho', 'trebol']); both.gift(1, ['buho', 'trebol']);
  assert.deepEqual([both.view(0).scores, both.view(0).taken.filter((t) => t === 0).length, both.view(0).taken.filter((t) => t === 1).length], [[1, 1], 2, 2], 'each one has their own pair');

  const loteria = new Loteria(['a', 'b'], 1, false, 1000, dice(4));
  loteria.gift(0, ['buho']); loteria.gift(1, ['buho']);
  for (let i = 0; i < 200; i++) loteria.step();
  const { table, called, marks } = loteria.view(0);
  assert.ok(marks.some(Boolean)); assert.ok(table.every((c, i) => !marks[i] || called.includes(c)));
});
