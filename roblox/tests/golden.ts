/** Corre las reglas originales con entradas al azar y guarda lo que pasa, para compararlo con el Luau. */
import { writeFileSync } from 'node:fs';
import { KartRace } from '../../server/arcade/kart.ts';
import { SkateJam } from '../../server/arcade/patineta.ts';
import { drive, gridKart, trackOf, type Input } from '../../shared/arcade/kart.ts';
import { trackOf as roadOf } from '../../shared/arcade/kart.ts';
import { gridRide, ride, SPECS, type Machine, type RideInput } from '../../shared/arcade/ride.ts';
import { RideRace } from '../../server/arcade/rides.ts';
import { newSkater, PARKS, skate, type SkateInput } from '../../shared/arcade/skate.ts';

// Las mismas cuentas que en Luau, hasta el último decimal: `Math.hypot` redondea distinto.
Math.hypot = (...v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));

// Estos tres se pasaron a Roblox antes de que la web les cambiara las reglas: se comparan con las de ese día, que test.sh saca del historial.
const before = (file: string) => import(new URL(`../build/antes/server/arcade/${file}.ts`, import.meta.url).href);
const [{ Basketball }, { Football }, { RobotArena }] = await Promise.all(['basket', 'gol', 'robo'].map(before));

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
// Partidos completos: el lugar 0 es una persona que aprieta al azar y los demás son la computadora.
const nicks = ['a', 'b', 'c', 'd', 'e', 'f'];
const gol = [1, 2, 3, 4].map((seed) => {
  const [game, random] = [new Football(nicks, seed % 2, false, 120_000, dice(seed * 91)), dice(seed + 40)];
  const [acts, trace]: [number[][], unknown[][]] = [[], []];
  for (let i = 0; i < 60 * 200 && !game.results(); i++) {
    if (i % 12 === 0) { const a = [random() * 2 - 1, random() * 2 - 1, random() < 0.3 ? 1 : 0, random() < 0.2 ? 1 : 0]; acts.push(a); game.act(0, { x: a[0], z: a[1], shoot: a[2] === 1, pass: a[3] === 1 }); }
    game.step();
    if (i % 30 === 0) { const v = game.view(0); trace.push([game.ball.x, game.ball.y, game.ball.z, v.own + 1, v.score[0], v.score[1], v.kicks, ...game.players.flatMap((p) => [p.x, p.z])]); }
  }
  return { people: seed % 2, seed: seed * 91, acts, trace, notes: game.results()?.map((r) => r.note) ?? null };
});
// Una copia de todo lo que decide el siguiente paso, con los dados.
const loaded = (seed: number) => { const o = { s: seed, roll: () => { o.s = (o.s * 16807) % 2147483647; return o.s / 2147483647; } }; return o; };
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
// Paso por paso desde el estado exacto: así el redondeo no se junta. Los pares empiezan con 15 segundos en el reloj, para llegar al final y a la canasta de oro.
const basket = [1, 2, 3, 4, 5, 6, 8, 14].map((seed) => {
  const [die, random] = [loaded(seed * 57), dice(seed + 40)];
  const game = new Basketball(nicks, seed % 2, false, 120_000, 0.5, die.roll) as any;
  if (seed % 2 === 0) game.left = 15_000;
  const states: unknown[] = [];
  for (let i = 0; i < 2400 && !game.results(); i++) {
    const a = i % 12 === 0 ? [random() * 2 - 1, random() * 2 - 1, random() < 0.6 ? 1 : 0, random() < 0.1 ? 1 : 0] : 0;
    const { players, ball, own, safe, shot, to, thrower, cut, give, giveFor, turnOf, clock, score, left, phase, wait, golden, thrown, rim, time } = game;
    states.push(plain({ act: a, dice: die.s, players, ball, own, to, thrower, shot: shot ? { ...shot, tried: [...shot.tried] } : 0, cut: [...cut], give: give ?? -1, turnOf: turnOf ?? -1, score, just: { safe, giveFor, clock, left, phase, wait, golden, thrown, rim, time } }));
    if (a) game.act(0, { x: a[0], z: a[1], shoot: a[2] === 1, pass: a[3] === 1 });
    game.step();
  }
  return { people: seed % 2, states, notes: game.results()?.map((r: { note: string }) => r.note) ?? null };
});
const rides = (machine: Machine, laps: number, maps: string[]) => maps.map((id, at) => {
  const [track, random] = [roadOf(id), dice(at + 19)];
  const k = gridRide(track, at);
  const [inputs, trace]: [RideInput[], number[][]] = [[], []];
  let hold: RideInput = [0, 1, 0, 0];
  for (let i = 0; i < 6000; i++) {
    if (i % 15 === 0) hold = [random() < 0.4 ? 0 : Math.round((random() * 2 - 1) * 100) / 100, random() < 0.9 ? 1 : 0, random() < 0.2 ? 1 : 0, random() < 0.4 ? 1 : 0];
    k.draft = i % 700 > 500;
    inputs.push(hold);
    ride(k, hold, track, SPECS[machine]);
    if (i % 20 === 0) trace.push([k.x, k.z, k.a, k.y, k.vy, k.at, k.run, k.lat, k.energy, k.flip, k.fall, k.flips, k.falls]);
  }
  const die = loaded(at + 5);
  const race = new RideRace(machine, nicks, 0, id, laps, 0.5, die.roll) as any;
  const states: unknown[] = [];
  for (let i = 0; i < 2400; i++) { states.push(plain({ dice: die.s, t: race.t, boxAt: race.boxAt, racers: race.racers.map((r: any) => ({ k: r.k, mind: r.mind })) })); race.step(); }
  return { id, place: at, ramps: track.ramps.map((r) => [r.i, r.lat]), inputs, trace, states };
});
const bici = rides('bici', 2, ['bahia', 'canon', 'fiordo', 'costa', 'desierto', 'nieve']);
const moto = rides('moto', 3, ['canon', 'bahia', 'fiordo']);
// Con 0 personas juega sola; con 1, el lugar 0 aprieta al azar. Empezar en la oleada 4 alcanza a mostrar al coloso.
const robo = [['oleadas', 'isla', 1, 0], ['oleadas', 'ruinas', 0, 3], ['oleadas', 'glaciar', 0, 4], ['oleadas', 'isla', 1, 4], ['todos', 'isla', 0, 0], ['todos', 'ruinas', 1, 0], ['todos', 'glaciar', 0, 0]].map(([mode, arena, people, wave], at) => {
  const [die, random] = [loaded(at * 31 + 11), dice(at + 60)];
  const game = new RobotArena(nicks.slice(0, 4), people as number, mode as string, arena as string, 0.5, die.roll) as any;
  game.wave = wave;
  const inf = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (x === Infinity ? 1e300 : x instanceof Set ? [...x] : x)));
  const states: unknown[] = [];
  for (let i = 0; i < 7200 && !game.results(); i++) {
    const act = people && i % 12 === 0 ? [Math.round((random() * 2 - 1) * 100) / 100, Math.round((random() * 2 - 1) * 100) / 100, random() * 6 - 3, Math.floor(random() * 8)] : 0;
    // Con 9 decimales el número se lee exacto en los dos lados; si no, el último decimal decide por dónde rodear un obstáculo que queda justo enfrente.
    const exact = (o: any) => { for (const [key, v] of Object.entries(o)) if (typeof v === 'number' && Number.isFinite(v)) o[key] = Math.round(v * 1e9) / 1e9; };
    for (const p of game.pilots) for (const o of [p, p.r, p.mind]) exact(o);
    for (const o of [...game.foes, ...game.shots, ...game.gifts, ...game.pulses]) exact(o);
    for (const key of ['t', 'waveAt', 'comesAt', 'giftAt', 'endsAt']) if (Number.isFinite(game[key])) game[key] = Math.round(game[key] * 1e9) / 1e9;
    // Solo un tramo de cada tres: el archivo pesa la tercera parte y se ve toda la partida.
    if (i % 90 < 30) {
      const { pilots, foes, shots, gifts, coming, pulses, t, id, wave: w, waveAt, comesAt, giftAt, spares, won, endsAt, over } = game;
      states.push(inf({ i, act, dice: die.s, pilots: pilots.map(({ queue, ...p }: any) => ({ ...p, waiting: queue.length })), foes, shots, gifts, coming, pulses, just: { t, id, wave: w, waveAt, comesAt, giftAt, spares, won, endsAt, over } }));
    }
    if (act) game.act(0, { n: game.pilots[0].got + 1, i: [act] });
    game.step();
  }
  return { mode, arena, people, states, over: !!game.results() };
});
// Partidas completas con los mismos dados: todos los poderes, a quién le pegan y quién los detiene.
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
// Un archivo por juego en la carpeta que se pide.
for (const [name, data] of Object.entries({ kart, skate: skates, races, jams, gol, basket, bici, moto, robo })) writeFileSync(`${process.argv[2]}/${name}.json`, JSON.stringify(data));
const total = skates.map((s) => s.trace.at(-1)!);
console.log('patineta, puntos y caídas:', total.map((t) => `${t[13]}/${t[15]}`).join(' '));
