/** Corre las reglas originales con entradas al azar y guarda lo que pasa, para compararlo con el Luau. */
import { writeFileSync } from 'node:fs';
import { KartRace } from '../../server/arcade/kart.ts';
import { SkateJam } from '../../server/arcade/patineta.ts';
import { drive, gridKart, trackOf, type Input } from '../../shared/arcade/kart.ts';
import { newSkater, PARKS, skate, type SkateInput } from '../../shared/arcade/skate.ts';

// Las mismas cuentas que en Luau, hasta el último decimal: `Math.hypot` redondea distinto.
Math.hypot = (...v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));

const items = ['turbo', 'aguacate', 'trompo', 'escudo', 'rayo', 'triple', 'super', 'cambio', 'pastel', 'globo'] as const;
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const kart = ['costa', 'desierto', 'nieve', 'bahia', 'canon', 'fiordo'].map((id, at) => {
  const [track, random] = [trackOf(id), dice(at + 7)];
  const k = gridKart(track, at);
  const inputs: Input[] = [];
  const trace: number[][] = [];
  const thrown: string[] = [];
  let hold: Input = [0, 1, 0, 0];
  for (let i = 0; i < 4000; i++) {
    if (i % 15 === 0) hold = [Math.round((random() * 2 - 1) * 100) / 100, random() < 0.9 ? 1 : 0, random() < 0.3 ? 1 : 0, random() < 0.3 ? 1 : 0];
    if (i % 400 === 0) k.item = items[i / 400]!;
    if (i % 900 === 899) k.spin = 1.1;
    if (i % 700 === 699) k.slow = 1.8;
    inputs.push(hold);
    thrown.push(drive(k, hold, track));
    if (i % 20 === 0) trace.push([k.x, k.z, k.a, k.vx, k.vz, k.at, k.run, k.lat, k.boost, k.spin, k.drift, k.shield, k.slow, k.rush]);
  }
  return { id, place: at, n: track.n, boxes: track.boxes.map((b) => [b.x, b.z]), inputs, trace, thrown };
});
const skates = Object.keys(PARKS).flatMap((id, p) => [0, 1, 2].map((at) => {
  const random = dice(p * 10 + at + 3);
  const s = newSkater(at);
  const inputs: SkateInput[] = [];
  const trace: unknown[][] = [];
  let hold: SkateInput = [0, 1, 0, 0];
  for (let i = 0; i < 8000; i++) {
    if (i % 12 === 0) hold = [random() < 0.4 ? 0 : Math.round((random() * 2 - 1) * 100) / 100, random() < 0.8 ? 1 : random() < 0.5 ? 0 : -1, random() < 0.35 ? 1 : 0, random() < 0.25 ? 1 : 0];
    if (i % 1000 === 500) s.fast = 4;
    if (i % 1000 === 700) s.leap = 7;
    inputs.push(hold);
    skate(s, hold, PARKS[id]!);
    if (i % 20 === 0) trace.push([s.x, s.y, s.z, s.a, s.v, s.vy, s.turned, s.trick, s.back, s.rail, s.fall, s.chain, s.times, s.score, s.tricks, s.falls, s.seen, s.did, s.fast, s.leap]);
  }
  return { id, place: at, inputs, trace };
}));
// Partidas completas con los mismos dados: todos los poderes, a quién le pegan y quién los detiene.
const nicks = ['a', 'b', 'c', 'd', 'e', 'f'];
const races = [1, 2, 3, 4, 5, 6].map((seed) => {
  const race = new KartRace(nicks, 0, ['costa', 'desierto', 'nieve', 'bahia', 'canon', 'fiordo'][seed - 1]!, 3, dice(seed * 91)) as any;
  const trace: unknown[][] = [];
  for (let i = 0; !race.over; i++) {
    race.step();
    if (i % 30 === 0) trace.push([race.traps.length, race.tops.length, race.balloons.length, race.bolt?.[0] ?? 0, race.swap?.[0] ?? 0, ...race.racers.flatMap(({ k }: any) => [k.x, k.z, k.run, k.item, k.spin, k.shield, k.slow, k.rush])]);
  }
  return { id: race.track.id, seed: seed * 91, trace, notes: race.results().map((r: any) => r.note) };
});
const jams = [1, 2, 3].map((seed) => {
  const [jam, random] = [new SkateJam(nicks, 6, Object.keys(PARKS)[seed - 1]!, 2, 0.5, dice(seed * 57), true) as any, dice(seed + 40)];
  const [acts, trace]: [unknown[], unknown[][]] = [[], []];
  // Todos dan vueltas por el centro, para que se encuentren con las cápsulas y entre ellos.
  for (let i = 0; !jam.over; i++) {
    if (i % 12 === 0) {
      const now = nicks.map((_, seat) => {
        const { s } = jam.riders[seat];
        const g = jam.powers.gifts[seat % 2] ?? { x: 0, z: 0 };
        const off = Math.atan2(g.x - s.x, g.z - s.z) - s.a;
        return { steer: Math.round(Math.max(-1, Math.min(1, -Math.atan2(Math.sin(off), Math.cos(off)) * 2)) * 100) / 100, jump: random() < 0.1 ? 1 : 0, power: random() < 0.2, attack: random() < 0.4 };
      });
      acts.push(now);
      for (const [seat, a] of now.entries()) {
        jam.act(seat, { n: i + 12, i: Array.from({ length: 12 }, () => [a.steer, 1, a.jump, 0]) });
        if (a.power) jam.act(seat, { power: true });
        if (a.attack) jam.act(seat, { attack: true });
      }
    }
    jam.step();
    if (i % 30 === 0) trace.push([jam.powers.gifts.length, jam.powers.last?.[0] ?? 0, jam.shoved?.[0] ?? 0, (jam.shoved?.[2] ?? -1) + 1, ...jam.riders.flatMap(({ s }: any, seat: number) => [s.x, s.y, s.z, s.v, s.fall, s.fast, s.leap, s.score, s.falls, jam.powers.seats[seat].has, jam.powers.seats[seat].ice])]);
  }
  return { id: Object.keys(PARKS)[seed - 1], seed: seed * 57, acts, trace };
});
writeFileSync(process.argv[2]!, JSON.stringify({ kart, skate: skates, races, jams }));
const total = skates.map((s) => s.trace.at(-1)!);
console.log('patineta, puntos y caídas:', total.map((t) => `${t[13]}/${t[15]}`).join(' '));
