import type { EffectId } from '../../shared/arcade/effects.ts';
import { advance, aim, COOL, HURT, progress, RING_R, RINGED, routeOf, SHOT, startPlane, type AvionesView, type Plane, type Play, type Route } from '../../shared/arcade/aviones.ts';
import { COUNTDOWN_MS, IDLE, MAPS, pilot, PLANE, SEATS, SEND_EVERY, STEP, turnTo, type Input, type MapId, type Wings } from '../../shared/arcade/vuelo.ts';
import { PAINTED, REST } from './perks.ts';
import type { Kind, Match, Outcome } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its plane keeps flying straight. */
const SILENT_MS = 350;
/** After the first person arrives, the others have this long. */
const CLOSING_MS = 30_000;
const LONGEST_MS = 7 * 60_000;
/** Shots stay in this many milliseconds of snapshots, so that nobody misses one. */
const SEEN_MS = 700;
const BODY = 3;

interface Flight {
  k: Plane; bot: boolean; queue: { n: number; input: Input }[]; got: number; ack: number; credit: number; heardAt: number; done: number | null; points: number;
  /** Only for the computer: where in the ring it aims, whom it chases, when it may shoot, and whether it is moving away to turn. */
  side: number; high: number; laneAt: number; prey: number; preyAt: number; shootAt: number; away: boolean; wings: Wings;
}

const round = (v: number, k = 100) => Math.round(v * k) / k;
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${(ms % 60_000 / 1000).toFixed(2).padStart(5, '0')}`;

export class Flights implements Match {
  readonly route: Route;
  readonly play: Play;
  readonly planes: Flight[];
  private readonly nicks: string[];
  private readonly laps: number;
  private readonly long: number;
  private readonly skill: number;
  private readonly random: () => number;
  private shots: { id: number; from: number; to: number; out: 0 | 1; at: number }[] = [];
  private id = 0;
  private t = -COUNTDOWN_MS;
  private closesAt: number;
  private readonly skins: (readonly EffectId[])[] = [];
  private over = false;
  constructor(nicks: string[], people: number, { map, play, laps = 3, minutes = 2 }: { map: MapId; play: Play; laps?: number; minutes?: number }, skill = 0.5, random: () => number = Math.random) {
    this.nicks = nicks; this.route = routeOf(map); this.play = play; this.laps = laps; this.long = minutes * 60_000; this.random = random;
    this.skill = Math.max(0, Math.min(1, skill));
    this.closesAt = play === 'combate' ? this.long : LONGEST_MS;
    // People start behind: passing the computer is the fun part.
    this.planes = nicks.map((_, i) => {
      const bot = i >= people;
      const place = play === 'combate' ? i : bot ? i - people : nicks.length - people + i;
      const quick = 0.73 + this.skill * 0.24 + random() * 0.05;
      return { k: startPlane(this.route, play, place, nicks.length), bot, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, done: null, points: 0, side: 0, high: 0, laneAt: 0, prey: -1, preyAt: 0, shootAt: 2500 + random() * 3000, away: false, wings: bot ? { ...PLANE, cruise: PLANE.cruise * quick, top: PLANE.top * quick } : PLANE };
    });
  }

  gift(seat: number, skins: readonly EffectId[]): void { this.skins[seat] = skins; if (skins.includes('fenix')) this.planes[seat]!.k.charge = 1; }
  act(seat: number, { n, i }: Record<string, unknown>): void {
    const f = this.planes[seat];
    if (!f || f.bot || f.done !== null || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    f.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= f.got || !Array.isArray(raw)) continue;
      const [turn, climb, push, use] = raw as unknown[];
      if (typeof turn !== 'number' || !Number.isFinite(turn) || typeof climb !== 'number' || !Number.isFinite(climb)) continue;
      f.got = number;
      f.queue.push({ n: number, input: [Math.max(-1, Math.min(1, turn)), Math.max(-1, Math.min(1, climb)), push ? 1 : 0, use ? 1 : 0] });
    }
    if (f.queue.length > QUEUE) f.queue = f.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const f = this.planes[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    f.bot = on; f.queue = []; f.ack = f.got; f.heardAt = this.t;
  }

  /** The nearest that can be hit, or -1. */
  private inSight(seat: number, wide: number): number {
    const { k } = this.planes[seat]!;
    let [best, near] = [-1, wide];
    for (const [i, { k: o, done }] of this.planes.entries()) {
      // Whoever already arrived is not in the race any more.
      if (i === seat || o.shield > 0 || o.spin > 0 || done !== null) continue;
      const off = aim(k, o);
      if (off < near) { near = off; best = i; }
    }
    return best;
  }
  private think(f: Flight): Input {
    const { k } = f;
    const { route, skill, random, t } = this;
    const { map, rings } = route;
    const seat = this.planes.indexOf(f);
    if (t > f.laneAt) { const wide = RING_R * (0.75 - skill * 0.3); f.side = (random() * 2 - 1) * wide; f.high = (random() * 2 - 1) * wide * 0.6; f.laneAt = t + 2000 + random() * 3000; }
    let ring = rings[k.rings % rings.length]!;
    let to: { x: number; y: number; z: number } | null = null;
    if (this.play === 'combate') {
      if (k.energy < 0.35 + skill * 0.15) {
        // Tired: the nearest ring that gives strength.
        const far = (i: number) => (i === k.last ? Infinity : Math.hypot(rings[i]!.x - k.x, rings[i]!.z - k.z));
        ring = rings[rings.reduce((b, _, i) => (far(i) < far(b) ? i : b), k.last === 0 ? 1 : 0)]!;
      } else {
        if (t > f.preyAt || f.prey < 0) {
          // It chases the near ones more, but not always the same: nobody has everyone behind them.
          const others = this.planes.map((_, i) => i).filter((i) => i !== seat);
          const far = (i: number) => Math.hypot(this.planes[i]!.k.x - k.x, this.planes[i]!.k.z - k.z) * (0.5 + random());
          f.prey = others.map((i) => [far(i), i] as const).sort((a, b) => a[0] - b[0])[0]?.[1] ?? -1; f.preyAt = t + 5000 + random() * 5000;
        }
        const prey = this.planes[f.prey]?.k;
        // The worse it plays, the later it answers to where the other one goes.
        if (prey) { const ahead = Math.min(0.5, Math.hypot(prey.x - k.x, prey.z - k.z) / 200) * skill; to = { x: prey.x + Math.sin(prey.a) * prey.v * ahead + f.side, y: Math.max(14, prey.y + f.high), z: prey.z + Math.cos(prey.a) * prey.v * ahead }; }
      }
    }
    to ??= { x: ring.x - Math.cos(ring.a) * f.side, y: ring.y + f.high, z: ring.z + Math.sin(ring.a) * f.side };
    const flat = Math.hypot(to.x - k.x, to.z - k.z);
    const off = Math.abs(turnTo(k.a, Math.atan2(to.x - k.x, to.z - k.z)));
    // Something near and to the side cannot be reached by turning: first it moves away.
    if (off > 1.1 && flat < 62) f.away = true; else if (flat > 85 || off < 0.6) f.away = false;
    let [turn, climb] = pilot(k, to, map);
    if (f.away) turn = 0;
    const push = k.charge > (k.pushing ? 0.75 - skill * 0.6 : 0.95 - skill * 0.5) && off < 0.5 ? 1 : 0;
    let use: 0 | 1 = 0;
    if (t > f.shootAt && k.cool <= 0 && this.inSight(seat, 0.45 + skill * 0.4) >= 0) { use = 1; f.shootAt = t + COOL * 1000 + (this.play === 'combate' ? 1500 - skill * 1300 : 12_000 - skill * 5000) * (0.4 + random()); }
    return [turn, climb, push, use];
  }

  private go(f: Flight, input: Input): void {
    const did = advance(f.k, input, this.route, this.play, f.wings);
    const skins = this.skins[this.planes.indexOf(f)];
    if (skins?.includes('fenix') && !f.k.pushing) f.k.charge = Math.min(1, f.k.charge + REST * STEP);
    if (skins?.includes('fantasma')) { f.k.spin = Math.min(f.k.spin, PAINTED); f.k.slow = Math.min(f.k.slow, PAINTED); }
    if (did & SHOT && f.done === null) this.shoot(this.planes.indexOf(f));
    if (did & RINGED && this.play === 'carrera' && f.done === null && f.k.rings >= this.laps * this.route.rings.length) {
      f.done = Math.max(1, Math.round(this.t));
      if (!f.bot) this.closesAt = Math.min(this.closesAt, this.t + CLOSING_MS);
    }
  }
  private shoot(from: number): void {
    const to = this.inSight(from, 1);
    let out: 0 | 1 = 0;
    if (to >= 0) {
      const { k } = this.planes[to]!;
      if (this.play === 'carrera') { k.slow = 1.6; k.shield = 3.2; } else {
        k.energy -= HURT; k.slow = 0.5;
        if (k.energy <= 0) { out = 1; k.energy = 1; k.spin = 1.4; k.slow = 0; k.shield = 3.6; this.planes[from]!.points++; }
      }
    }
    this.shots.push({ id: ++this.id, from, to, out, at: this.t });
  }

  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    for (const f of this.planes) {
      if (f.bot || f.done !== null) { this.go(f, this.think(f)); continue; }
      // Each step of the page moves its plane exactly once, but never faster than the match.
      f.credit = Math.min(QUEUE, f.credit + 1);
      let used = 0;
      while (f.queue.length && f.credit >= 1 && used < 4 && f.done === null) { const { n, input } = f.queue.shift()!; this.go(f, input); f.ack = n; f.credit--; used++; }
      if (!used && this.t - f.heardAt > SILENT_MS) { this.go(f, IDLE); f.credit = 0; }
    }
    // Two planes do not fit in the same place: they are moved apart softly.
    for (const [i, { k: a }] of this.planes.entries()) for (const { k: b } of this.planes.slice(i + 1)) {
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      const far = Math.hypot(dx, dy, dz) || 0.01;
      if (far >= BODY * 2) continue;
      const push = ((BODY * 2 - far) / far) * 0.06;
      a.x -= dx * push; a.y -= dy * push; a.z -= dz * push; b.x += dx * push; b.y += dy * push; b.z += dz * push;
    }
    this.shots = this.shots.filter((s) => this.t - s.at < SEEN_MS);
    const people = this.planes.filter((f) => !f.bot);
    if (this.t >= this.closesAt || (this.play === 'carrera' && (people.length > 0 ? people : this.planes).every((f) => f.done !== null))) this.over = true;
  }

  private order(): number[] {
    const { planes, route, play } = this;
    const seats = planes.map((_, i) => i);
    if (play === 'combate') return seats.sort((a, b) => planes[b]!.points - planes[a]!.points);
    const run = planes.map((f) => progress(f.k, route));
    return seats.sort((a, b) => (planes[a]!.done ?? LONGEST_MS * 2) - (planes[b]!.done ?? LONGEST_MS * 2) || run[b]! - run[a]!);
  }
  view(seat: number): AvionesView {
    const mine = this.planes[seat];
    const { play, laps } = this;
    return {
      me: mine ? seat : -1, nicks: this.nicks, map: this.route.map, play, laps, t: Math.round(this.t), long: play === 'combate' ? this.long : 0, over: this.over,
      p: this.planes.map(({ k, done, points }) => [round(k.x), round(k.y), round(k.z), round(k.a, 1000), round(k.p, 1000), round(k.r), round(k.v, 10), (k.pushing ? 1 : 0) + (k.spin > 0 ? 2 : 0) + (k.slow > 0 ? 4 : 0) + (done !== null ? 8 : 0) + (k.shield > 0 ? 16 : 0), play === 'combate' ? points : k.rings]),
      order: this.order(),
      mine: mine ? { ack: mine.ack, plane: mine.k, done: mine.done } : null,
      shots: this.shots.map((s) => [s.id, s.from, s.to, s.out]),
    };
  }
  results(): Outcome[] | null {
    if (!this.over) return null;
    const { planes, play } = this;
    const all = this.laps * this.route.rings.length;
    return this.order().map((seat, i) => {
      const { done, bot, points, k } = planes[seat]!;
      if (play === 'combate') return { seat, place: 1 + planes.filter((f) => f.points > points).length, note: points === 1 ? '1 punto' : `${points} puntos`, score: points };
      return { seat, place: i + 1, note: done !== null ? clock(done) : bot ? 'Seguía volando' : `${Math.min(all, k.rings)} de ${all} aros`, score: Math.min(all, k.rings) };
    });
  }
}
export const aviones: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => SEATS,
  // Nobody can fight alone.
  seats: (o, people) => (o.bots === 'si' ? SEATS : o.play === 'combate' && people < 2 ? 0 : people),
  place: (o) => `${o.play === 'combate' ? 'Combate' : 'Carrera'} · ${MAPS[o.map as MapId]}`,
  create: (nicks, people, o, skill = 0.5) => new Flights(nicks, people, { map: o.map as MapId, play: o.play as Play, laps: Number(o.laps), minutes: Number(o.minutes) }, skill),
};
