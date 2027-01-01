import type { EffectId } from '../../shared/arcade/effects.ts';
import { COUNTDOWN_MS, mod, SEND_EVERY, settle, spot, STEP, TRACK_NAMES, trackOf, turnTo, type Track } from '../../shared/arcade/kart.ts';
import { COAST, gridRide, ride, RIDERS, SPECS, type Machine, type Ride, type RideInput, type RideView, type Spec } from '../../shared/arcade/ride.ts';
import { BLOW, REST } from './perks.ts';
import type { Kind, Match, Outcome } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its rider lets go of everything. */
const SILENT_MS = 350;
const BOX_MS = 6000;
/** What a box gives back of the energy or the turbo. */
export const REFILL = 0.4;
/** After the first person arrives, the others have this long. */
const CLOSING_MS = 30_000;
const LONGEST_MS = 6 * 60_000;
/** Half the width of a rider, in meters. */
const WIDE: Record<Machine, number> = { bici: 0.55, moto: 0.7 };

/** What the computer has decided for a while. */
interface Mind { lane: number; laneAt: number; /** Saves its strength until here. */ fastAt: number; fast: boolean; /** Radians that it wants to turn in this jump. */ goal: number }
interface Racer {
  k: Ride; /** Its page is not driving. */ bot: boolean; person: boolean; mind: Mind;
  queue: { n: number; input: RideInput }[]; got: number; ack: number; credit: number; heardAt: number;
  done: number | null; /** Somersaults that count: those of whoever has this seat, before the finish line. */ tricks: number;
}

const round = (v: number, k = 100) => Math.round(v * k) / k;
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${(ms % 60_000 / 1000).toFixed(2).padStart(5, '0')}`;

/** A race of biciGMO or motoGMO: the same one, with another machine. */
export class RideRace implements Match {
  readonly track: Track;
  readonly racers: Racer[];
  private readonly machine: Machine;
  private readonly spec: Spec;
  private readonly nicks: string[];
  private readonly laps: number;
  private readonly skill: number;
  private readonly random: () => number;
  private readonly boxAt: number[];
  /** How sharply the road turns at each point, in radians per meter. */
  private readonly bend: number[];
  private t = -COUNTDOWN_MS;
  private closesAt = LONGEST_MS;
  private readonly skins: (readonly EffectId[])[] = [];
  private over = false;
  constructor(machine: Machine, nicks: string[], people: number, track: string, laps: number, skill = 0.5, random: () => number = Math.random) {
    this.machine = machine; this.spec = SPECS[machine]; this.nicks = nicks; this.track = trackOf(track); this.laps = laps; this.random = random;
    this.skill = Math.max(0, Math.min(1, skill));
    this.boxAt = this.track.boxes.map(() => 0);
    const { n, a } = this.track;
    this.bend = a.map((_, i) => Math.abs(turnTo(a[mod(i - 2, n)]!, a[(i + 2) % n]!)) / 8);
    // People start behind: passing the computer is the fun part. No rider of the computer goes faster than a person can.
    this.racers = nicks.map((_, i) => {
      const bot = i >= people;
      const speed = bot ? 0.84 + this.skill * 0.13 + random() * 0.03 : 1;
      return { k: gridRide(this.track, bot ? i - people : nicks.length - people + i, [speed, 1, 1]), bot, person: !bot, mind: { lane: 0, laneAt: 0, fastAt: 0, fast: false, goal: 0 }, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, done: null, tricks: 0 };
    });
  }

  gift(seat: number, skins: readonly EffectId[]): void { this.skins[seat] = skins; if (skins.includes('fenix')) this.racers[seat]!.k.energy = 1; }
  act(seat: number, { n, i }: Record<string, unknown>): void {
    const r = this.racers[seat];
    if (!r || r.bot || r.done !== null || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    r.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= r.got || !Array.isArray(raw)) continue;
      const [steer, gas, brake, fast] = raw as unknown[];
      if (typeof steer !== 'number' || !Number.isFinite(steer)) continue;
      r.got = number;
      r.queue.push({ n: number, input: [Math.max(-1, Math.min(1, steer)), gas ? 1 : 0, brake ? 1 : 0, fast ? 1 : 0] });
    }
    if (r.queue.length > QUEUE) r.queue = r.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const r = this.racers[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    r.bot = on; r.queue = []; r.ack = r.got; r.heardAt = this.t;
  }

  /** The computer rides with the same buttons as a person. */
  private pilot(r: Racer): RideInput {
    const { k, mind } = r;
    const { track, spec, skill, random, t } = this;
    if (k.air) return [0, 1, this.somersault(k, mind) ? 1 : 0, 0];
    const speed = Math.hypot(k.vx, k.vz);
    const ahead = (i: number) => mod(i - k.at, track.n) * 2;

    if (t > mind.laneAt) { mind.lane = (random() * 1.2 - 0.6) * track.half; mind.laneAt = t + 1500 + random() * 2500; }
    let lane = mind.lane;
    // Worth going for, from the least to the most: the wind that someone cuts, a box, a ramp.
    if (skill > 0.25) { const front = this.racers.find((o) => o !== r && o.k.run > k.run && (o.k.run - k.run) * 2 < 16); if (front) lane = front.k.lat; }
    if (k.energy < 0.35 + skill * 0.3) {
      const near = track.boxes.findIndex((b, i) => { const [dx, dz] = [b.x - k.x, b.z - k.z]; const far = dx * Math.sin(k.a) + dz * Math.cos(k.a); return t >= this.boxAt[i]! && far > 4 && far < 40 && Math.abs(dx * -Math.cos(k.a) + dz * Math.sin(k.a)) < 4; });
      if (near >= 0) { const b = track.boxes[near]!; const i = this.pointOf(b.x, b.z); lane = (b.x - track.x[i]!) * -Math.cos(track.a[i]!) + (b.z - track.z[i]!) * Math.sin(track.a[i]!); }
    }
    const ramp = track.ramps.find((o) => ahead(o.i) < 45);
    if (ramp) lane = ramp.lat;

    const goal = spot(track, k.at + 3 + speed * 0.2, lane);
    const off = turnTo(k.a, Math.atan2(goal.x - k.x, goal.z - k.z));
    // The fastest that lets it take each turn ahead, counting what it can brake until there.
    let most = Infinity;
    let sharp = 0;
    for (let i = 0; i < 26; i++) {
      const bend = this.bend[(k.at + i) % track.n]!;
      sharp = Math.max(sharp, bend);
      if (bend > 0.01) most = Math.min(most, Math.sqrt(((spec.turn * (0.62 + skill * 0.16)) / bend) ** 2 + 2 * spec.push * 1.4 * i * 2));
    }
    if (mind.fast ? k.energy < 0.04 : k.energy > 0.55 - skill * 0.2 && t > mind.fastAt && sharp < 0.05) {
      if (mind.fast) mind.fastAt = t + 1000 + random() * 5000 * (1.3 - skill);
      mind.fast = !mind.fast;
    }
    const slow = speed > most;
    return [Math.max(-1, Math.min(1, -off * 2.8)), slow ? 0 : 1, slow && speed > most * 1.12 ? 1 : 0, mind.fast && !slow && !ramp ? 1 : 0];
  }
  /** Whether to keep turning. It only starts when there is time to land upright; the less skilled misjudge it now and then. */
  private somersault(k: Ride, mind: Mind): boolean {
    const { spec, skill, random, machine } = this;
    const left = (k.vy + Math.sqrt(Math.max(0, k.vy ** 2 + 2 * spec.gravity * k.y))) / spec.gravity;
    if (k.flip === 0) {
      const eager = machine === 'moto' ? 0.45 + skill * 0.5 : skill * 0.35;
      if (mind.goal === 0) mind.goal = left > spec.flip * 1.1 && random() < eager ? 2 * Math.PI * (random() < 0.14 * (1 - skill) ? 0.6 : 1) : -1;
    } else if (skill > 0.6 && k.flip > 5.8 && k.flip < 7 && left > spec.flip * 1.08) mind.goal = 4 * Math.PI;
    return k.flip < mind.goal - 0.1;
  }
  private pointOf(x: number, z: number): number { return this.track.x.reduce((best, px, i) => (Math.hypot(px - x, this.track.z[i]! - z) < Math.hypot(this.track.x[best]! - x, this.track.z[best]! - z) ? i : best), 0); }

  private go(r: Racer, input: RideInput): void {
    const { k } = r;
    const { flips } = k;
    ride(k, input, this.track, this.spec);
    const skins = this.skins[this.racers.indexOf(r)];
    if (skins?.includes('fenix') && !k.fast) k.energy = Math.min(1, k.energy + REST * STEP);
    if (skins?.includes('fantasma')) k.fall = Math.min(k.fall, BLOW);
    if (!k.air) r.mind.goal = 0;
    if (r.done !== null) return;
    // What the computer does for someone who is away does not count for them.
    if (r.bot !== r.person) r.tricks += k.flips - flips;
    if (k.run >= this.laps * this.track.n) {
      r.done = Math.max(1, Math.round(this.t));
      if (!r.bot) this.closesAt = Math.min(this.closesAt, this.t + CLOSING_MS);
    }
  }

  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    this.wind();
    for (const r of this.racers) {
      if (r.bot || r.done !== null) { this.go(r, this.pilot(r)); continue; }
      // Each step of the page moves its rider exactly once, but never faster than the race.
      r.credit = Math.min(QUEUE, r.credit + 1);
      let used = 0;
      while (r.queue.length && r.credit >= 1 && used < 4 && r.done === null) { const { n, input } = r.queue.shift()!; this.go(r, input); r.ack = n; r.credit--; used++; }
      if (!used && this.t - r.heardAt > SILENT_MS) { this.go(r, COAST); r.credit = 0; }
    }
    this.touch();
    const people = this.racers.filter((r) => !r.bot);
    if (this.t >= this.closesAt || (people.length > 0 ? people : this.racers).every((r) => r.done !== null)) this.over = true;
  }

  /** Right behind someone the air is already moving: less effort, and the reserve comes back sooner. */
  private wind(): void {
    for (const { k } of this.racers) {
      const [fx, fz] = [Math.sin(k.a), Math.cos(k.a)];
      k.draft = !k.air && this.racers.some(({ k: o }) => {
        if (o === k || o.air || Math.hypot(o.vx, o.vz) < 5) return false;
        const [dx, dz] = [o.x - k.x, o.z - k.z];
        const far = dx * fx + dz * fz;
        return far > 3 && far < 11 && Math.abs(dx * -fz + dz * fx) < 1.3;
      });
    }
  }
  private touch(): void {
    const { racers, track } = this;
    const wide = WIDE[this.machine];
    for (const [i, { k: a }] of racers.entries()) {
      for (const { k: b } of racers.slice(i + 1)) {
        // One jumps over the other.
        if (Math.abs(a.y - b.y) > 1.3) continue;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const far = Math.hypot(dx, dz) || 0.01;
        if (far >= wide * 2) continue;
        const [nx, nz] = [dx / far, dz / far];
        const push = (wide * 2 - far) / 2;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (closing > 0) { const j = closing * 0.55; a.vx -= nx * j; a.vz -= nz * j; b.vx += nx * j; b.vz += nz * j; }
        settle(a, track); settle(b, track);
      }
    }
    for (const { k } of racers) {
      if (k.energy > 0.97 || k.y > 2) continue;
      const i = track.boxes.findIndex((b, at) => this.t >= this.boxAt[at]! && (b.x - k.x) ** 2 + (b.z - k.z) ** 2 < 3.6);
      if (i < 0) continue;
      this.boxAt[i] = this.t + BOX_MS;
      k.energy = Math.min(1, k.energy + REFILL);
    }
  }

  private order(): number[] {
    return this.racers.map((_, i) => i).sort((a, b) => { const [p, q] = [this.racers[a]!, this.racers[b]!]; return (p.done ?? Infinity) - (q.done ?? Infinity) || q.k.run - p.k.run || 0; });
  }
  view(seat: number): RideView {
    const mine = this.racers[seat];
    return {
      machine: this.machine, me: seat, nicks: this.nicks, track: this.track.id, laps: this.laps, t: Math.round(this.t), over: this.over,
      k: this.racers.map(({ k, done }) => [round(k.x), round(k.z), round(k.a, 1000), round(Math.hypot(k.vx, k.vz), 10), (k.fast ? 1 : 0) + (k.fall > 0 ? 2 : 0) + (k.air ? 4 : 0) + (done !== null ? 8 : 0) + (k.draft ? 16 : 0), k.run, round(k.y), round(k.flip)]),
      order: this.order(),
      mine: mine ? { ack: mine.ack, ride: mine.k, done: mine.done } : null,
      boxes: this.boxAt.reduce((bits, at, i) => bits | (this.t >= at ? 1 << i : 0), 0),
    };
  }
  results(): Outcome[] | null {
    if (!this.over) return null;
    const order = this.order();
    return order.map((seat, i) => {
      const { done, bot, tricks } = this.racers[seat]!;
      const time = done !== null ? clock(done) : bot ? 'Seguía en la pista' : 'No terminó';
      // Rivals are beaten by arriving; the somersaults count anyway.
      return { seat, place: i + 1, note: this.machine === 'moto' ? `${time} · ${tricks} ${tricks === 1 ? 'pirueta' : 'piruetas'}` : time, score: this.machine === 'moto' ? tricks : done !== null ? order.length - 1 - i : 0 };
    });
  }
}

export const rideKind = (machine: Machine): Kind => ({
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => RIDERS,
  seats: (o, people) => (o.bots === 'si' ? RIDERS : people),
  place: (o) => `${machine === 'bici' ? 'Ruta' : 'Pista'} ${TRACK_NAMES[o.track!]}`,
  create: (nicks, people, o, skill) => new RideRace(machine, nicks, people, o.track!, Number(o.laps), skill),
});
