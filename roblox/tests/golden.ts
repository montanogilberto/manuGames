/** Corre las reglas originales con entradas al azar y guarda lo que pasa, para compararlo con el Luau. */
import { writeFileSync } from 'node:fs';
import { drive, gridKart, trackOf, type Input } from '../../shared/arcade/kart.ts';
import { newSkater, PARKS, skate, type SkateInput } from '../../shared/arcade/skate.ts';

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
    if (i % 400 === 0) k.item = (['turbo', 'aguacate', 'trompo'] as const)[(i / 400) % 3]!;
    if (i % 900 === 899) k.spin = 1.1;
    inputs.push(hold);
    thrown.push(drive(k, hold, track));
    if (i % 20 === 0) trace.push([k.x, k.z, k.a, k.vx, k.vz, k.at, k.run, k.lat, k.boost, k.spin, k.drift]);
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
    inputs.push(hold);
    skate(s, hold, PARKS[id]!);
    if (i % 20 === 0) trace.push([s.x, s.y, s.z, s.a, s.v, s.vy, s.turned, s.trick, s.back, s.rail, s.fall, s.chain, s.times, s.score, s.tricks, s.falls, s.seen, s.did]);
  }
  return { id, place: at, inputs, trace };
}));
writeFileSync(process.argv[2]!, JSON.stringify({ kart, skate: skates }));
const total = skates.map((s) => s.trace.at(-1)!);
console.log('patineta, puntos y caídas:', total.map((t) => `${t[13]}/${t[15]}`).join(' '));
