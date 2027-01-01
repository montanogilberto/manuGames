import { effectFor, type EffectId } from '../../shared/arcade/effects.ts';
import { BLAST, COUNTDOWN_MS, drive, FUSE, GAP, gridKart, IDLE, ITEMS, SEATS, SEND_EVERY, settle, SLOWED, spot, STEP, trackOf, turnTo, type Input, type Kart, type KartView, type Track } from '../../shared/arcade/kart.ts';
import type { Kind, Match } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its kart keeps rolling. */
const SILENT_MS = 350;
const BOX_MS = 5000;
/** After the first person arrives, the others have this long. */
const CLOSING_MS = 30_000;
const LONGEST_MS = 6 * 60_000;
const KART_R = 1.15;

interface Racer { k: Kart; bot: boolean; queue: { n: number; input: Input }[]; got: number; ack: number; credit: number; heardAt: number; done: number | null; lane: number; laneAt: number; useAt: number; skins: readonly EffectId[]; /** What it keeps can be thrown once more. */ again: boolean }
interface Top { id: number; at: number; lat: number; from: number; life: number; x: number; z: number; /** Faster, and it turns more. */ pie: boolean }

const round = (v: number, k = 100) => Math.round(v * k) / k;
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${(ms % 60_000 / 1000).toFixed(2).padStart(5, '0')}`;

export class KartRace implements Match {
  readonly track: Track;
  private readonly nicks: string[];
  private readonly laps: number;
  private readonly random: () => number;
  readonly racers: Racer[];
  private readonly boxAt: number[];
  private traps: { id: number; x: number; z: number; from: number; since: number }[] = [];
  private tops: Top[] = [];
  private t = -COUNTDOWN_MS;
  private id = 0;
  private bolt: KartView['bolt'] = null;
  private swap: KartView['swap'] = null;
  private balloons: { id: number; x: number; z: number; from: number; left: number }[] = [];
  private closesAt = LONGEST_MS;
  private over = false;
  constructor(nicks: string[], people: number, track: string, laps: number, random: () => number = Math.random, skill = 0.5) {
    this.nicks = nicks; this.track = trackOf(track); this.laps = laps; this.random = random;
    this.boxAt = this.track.boxes.map(() => 0);
    // People start behind: passing the computer is the fun part.
    this.racers = nicks.map((_, i) => {
      const bot = i >= people;
      const place = bot ? i - people : nicks.length - people + i;
      return { k: gridKart(this.track, place, bot ? 0.88 + random() * 0.09 + (skill - 0.5) * 0.12 : 1), bot, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, done: null, lane: 0, laneAt: 0, useAt: 0, skins: [], again: false };
    });
  }

  gift(seat: number, skins: readonly EffectId[]): void {
    const r = this.racers[seat]!;
    r.skins = skins;
    r.k.item = effectFor(skins, 'velocidad')?.starts ? 'super' : effectFor(skins, 'escudo')?.starts ? 'escudo' : '';
  }
  act(seat: number, { n, i }: Record<string, unknown>): void {
    const r = this.racers[seat]!;
    if (r.bot || r.done !== null || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    r.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= r.got || !Array.isArray(raw)) continue;
      const [steer, gas, brake, use] = raw as unknown[];
      if (typeof steer !== 'number' || !Number.isFinite(steer)) continue;
      r.got = number;
      r.queue.push({ n: number, input: [Math.max(-1, Math.min(1, steer)), gas ? 1 : 0, brake ? 1 : 0, use ? 1 : 0] });
    }
    if (r.queue.length > QUEUE) r.queue = r.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const r = this.racers[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    r.bot = on; r.queue = []; r.ack = r.got; r.heardAt = this.t;
  }

  private pilot(r: Racer): Input {
    const { k } = r;
    const { track } = this;
    if (this.t > r.laneAt) { r.lane = (this.random() * 1.3 - 0.65) * track.half; r.laneAt = this.t + 1500 + this.random() * 2500; }
    const speed = Math.hypot(k.vx, k.vz);
    const goal = spot(track, k.at + 5 + speed * 0.22, r.lane);
    const off = turnTo(k.a, Math.atan2(goal.x - k.x, goal.z - k.z));
    // The angle grows to the left.
    const steer = Math.max(-1, Math.min(1, -off * 2.6));
    let use: 0 | 1 = 0;
    if (!k.item) r.useAt = this.t + 1500 + this.random() * 4000;
    else if (this.t > r.useAt && !k.held) use = 1;
    return [steer, Math.abs(off) > 0.7 && speed > 16 ? 0 : 1, 0, use];
  }

  private go(r: Racer, input: Input): void {
    const { k } = r;
    const [rush, shield] = [k.rush, k.shield];
    const thrown = drive(k, input, this.track);
    if (k.rush > rush) k.rush *= effectFor(r.skins, 'velocidad')?.lasts ?? 1;
    if (k.shield > shield) k.shield *= effectFor(r.skins, 'escudo')?.lasts ?? 1;
    if ((thrown === 'pastel' || thrown === 'globo') && r.again && effectFor(r.skins, thrown)?.twice) { k.item = thrown; r.again = false; }
    const seat = this.racers.indexOf(r);
    if (thrown === 'aguacate') this.traps.push({ id: ++this.id, x: k.x - Math.sin(k.a) * 2.6, z: k.z - Math.cos(k.a) * 2.6, from: seat, since: this.t });
    if (thrown === 'trompo') this.tops.push({ id: ++this.id, at: k.at + 2, lat: k.lat, from: seat, life: 5, x: k.x, z: k.z, pie: false });
    if (thrown === 'pastel') this.tops.push({ id: ++this.id, at: k.at + 2, lat: k.lat, from: seat, life: 4, x: k.x, z: k.z, pie: true });
    if (thrown === 'globo') this.toss(seat);
    // With nobody in front it is not spent.
    if ((thrown === 'rayo' && !this.strike(seat)) || (thrown === 'cambio' && !this.trade(seat))) k.item = thrown;
    if (r.done === null && k.run >= this.laps * this.track.n) {
      r.done = Math.max(1, Math.round(this.t));
      if (!r.bot) this.closesAt = Math.min(this.closesAt, this.t + CLOSING_MS);
    }
  }
  /** A lightning slows everyone who goes in front. */
  private strike(seat: number): boolean {
    if (!this.next(seat)) return false;
    this.bolt = [(this.bolt?.[0] ?? 0) + 1, seat];
    const { run } = this.racers[seat]!.k;
    for (const { k, done } of this.racers) if (done === null && k.run > run && !this.saved(k)) { k.slow = SLOWED; k.boost = 0; k.drift = 0; }
    return true;
  }
  /** Who goes just in front, still in the race. */
  private next(seat: number): Racer | undefined {
    const { run } = this.racers[seat]!.k;
    return this.racers.filter((r, i) => i !== seat && r.done === null && r.k.run > run).sort((a, b) => a.k.run - b.k.run)[0];
  }
  /** Changes places with whoever goes just in front, unless a shield stops it. */
  private trade(seat: number): boolean {
    const [me, other] = [this.racers[seat]!.k, this.next(seat)];
    if (!other) return false;
    if (this.saved(other.k)) return true;
    const place = ({ x, z, a, vx, vz, at, run, lat }: Kart) => ({ x, z, a, vx, vz, at, run, lat });
    const [mine, theirs] = [place(me), place(other.k)];
    Object.assign(me, theirs, { drift: 0 }); Object.assign(other.k, mine, { drift: 0 });
    this.swap = [(this.swap?.[0] ?? 0) + 1, seat, this.racers.indexOf(other)];
    return true;
  }
  /** A water balloon flies to where the next kart will be, or a little ahead if there is none near. */
  private toss(seat: number): void {
    const { k } = this.racers[seat]!;
    const prey = this.next(seat)?.k;
    const near = prey && (prey.run - k.run) * GAP < 45 ? prey : null;
    const from = near ?? k;
    const ahead = (Math.hypot(from.vx, from.vz) * FUSE + (near ? 0 : 14)) / GAP;
    this.balloons.push({ id: ++this.id, ...spot(this.track, from.at + ahead, from.lat), from: seat, left: FUSE });
  }
  private explode(): void {
    this.balloons = this.balloons.filter((b) => {
      b.left -= STEP;
      if (b.left > 0) return true;
      for (const [i, { k }] of this.racers.entries()) if (i !== b.from && Math.hypot(k.x - b.x, k.z - b.z) < BLAST) this.hit(k, effectFor(this.racers[b.from]!.skins, 'globo')?.lasts);
      return false;
    });
  }
  /** A shield stops one blow, and breaks. */
  private saved(k: Kart): boolean { if (k.rush > 0) return true; const had = k.shield > 0; k.shield = 0; return had; }
  private hit(k: Kart, long = 1): void { if (k.spin <= 0 && !this.saved(k)) { k.spin = 1.1 * long; k.boost = 0; k.drift = 0; } }

  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    for (const r of this.racers) {
      if (r.bot || r.done !== null) { this.go(r, this.pilot(r)); continue; }
      // Each step of the page moves its kart exactly once, but never faster than the race.
      r.credit = Math.min(QUEUE, r.credit + 1);
      let used = 0;
      while (r.queue.length && r.credit >= 1 && used < 4 && r.done === null) { const { n, input } = r.queue.shift()!; this.go(r, input); r.ack = n; r.credit--; used++; }
      if (!used && this.t - r.heardAt > SILENT_MS) { this.go(r, IDLE); r.credit = 0; }
    }
    this.touch();
    this.moveTops();
    this.explode();
    const people = this.racers.filter((r) => !r.bot);
    if (this.t >= this.closesAt || (people.length > 0 ? people : this.racers).every((r) => r.done !== null)) this.over = true;
  }

  private touch(): void {
    const { racers, track } = this;
    for (const [i, { k: a }] of racers.entries()) {
      for (const { k: b } of racers.slice(i + 1)) {
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const far = Math.hypot(dx, dz) || 0.01;
        if (far >= KART_R * 2) continue;
        const [nx, nz] = [dx / far, dz / far];
        const push = (KART_R * 2 - far) / 2;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (closing > 0) { const j = closing * 0.65; a.vx -= nx * j; a.vz -= nz * j; b.vx += nx * j; b.vz += nz * j; }
        settle(a, track); settle(b, track);
      }
    }
    for (const { k } of racers) {
      if (!k.item) for (const [i, b] of track.boxes.entries()) {
        if (this.t < this.boxAt[i]! || (b.x - k.x) ** 2 + (b.z - k.z) ** 2 > 4.5) continue;
        this.boxAt[i] = this.t + BOX_MS;
        const place = racers.filter((o) => o.k.run > k.run).length;
        const list = ITEMS[place === 0 ? 'front' : place >= racers.length / 2 ? 'back' : 'middle'];
        racers.find((r) => r.k === k)!.again = true;
        k.item = list[Math.floor(this.random() * list.length)]!;
        break;
      }
    }
    this.traps = this.traps.filter((trap) => {
      // Whoever drops one has a moment to leave.
      const victim = racers.find((r, i) => (r.k.x - trap.x) ** 2 + (r.k.z - trap.z) ** 2 < 3 && (i !== trap.from || this.t - trap.since > 1500));
      if (victim) this.hit(victim.k);
      return !victim && this.t - trap.since < 45_000;
    }).slice(-30);
  }
  /** A top follows the road and goes for the kart in front of it. */
  private moveTops(): void {
    const { track, racers } = this;
    this.tops = this.tops.filter((top) => {
      top.at = (top.at + ((top.pie ? 66 : 50) * STEP) / GAP) % track.n;
      top.life -= STEP;
      const ahead = (k: Kart) => (k.at - top.at + track.n) % track.n;
      const target = racers.filter((_, i) => i !== top.from).map((r) => r.k).filter((k) => ahead(k) < (top.pie ? 60 : 25)).sort((a, b) => ahead(a) - ahead(b))[0];
      if (target) top.lat += Math.max(-(top.pie ? 26 : 12) * STEP, Math.min((top.pie ? 26 : 12) * STEP, target.lat - top.lat));
      Object.assign(top, spot(track, top.at, top.lat));
      const victim = racers.find((r, i) => i !== top.from && (r.k.x - top.x) ** 2 + (r.k.z - top.z) ** 2 < 5);
      if (victim) this.hit(victim.k, top.pie ? effectFor(racers[top.from]!.skins, 'pastel')?.lasts : 1);
      return !victim && top.life > 0;
    });
  }

  private order(): number[] {
    return this.racers.map((_, i) => i).sort((a, b) => { const [p, q] = [this.racers[a]!, this.racers[b]!]; return (p.done ?? Infinity) - (q.done ?? Infinity) || q.k.run - p.k.run || 0; });
  }
  view(seat: number): KartView {
    const mine = this.racers[seat];
    return {
      me: seat, nicks: this.nicks, track: this.track.id, laps: this.laps, t: Math.round(this.t), over: this.over,
      k: this.racers.map(({ k, done }) => [round(k.x), round(k.z), round(k.a, 1000), round(Math.hypot(k.vx, k.vz), 10), (k.boost > 0 ? 1 : 0) + (k.spin > 0 ? 2 : 0) + (k.drift ? 4 : 0) + (done !== null ? 8 : 0) + (k.shield > 0 ? 16 : 0) + (k.slow > 0 ? 32 : 0) + (k.rush > 0 ? 64 : 0), k.run]),
      order: this.order(),
      mine: mine ? { ack: mine.ack, kart: mine.k, done: mine.done } : null,
      boxes: this.boxAt.reduce((bits, at, i) => bits | (this.t >= at ? 1 << i : 0), 0),
      traps: this.traps.map((o) => [o.id, round(o.x), round(o.z)]), tops: this.tops.filter((o) => !o.pie).map((o) => [o.id, round(o.x), round(o.z)]), bolt: this.bolt, swap: this.swap,
      pies: this.tops.filter((o) => o.pie).map((o) => [o.id, round(o.x), round(o.z), o.from]), balloons: this.balloons.map((o) => [o.id, round(o.x), round(o.z), o.from]),
    };
  }
  results() {
    if (!this.over) return null;
    return this.order().map((seat, i) => { const { done, bot } = this.racers[seat]!; return { seat, place: i + 1, note: done !== null ? clock(done) : bot ? 'Seguía en la pista' : 'No terminó', score: this.racers.length - 1 - i }; });
  }
}

const NAMES: Record<string, string> = { costa: 'Costa', desierto: 'Desierto', nieve: 'Nieve' };
export const kart: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => SEATS,
  seats: (o, people) => (o.bots === 'si' ? SEATS : people),
  place: (o) => `Pista ${NAMES[o.track!]}`,
  create: (nicks, people, o, skill) => new KartRace(nicks, people, o.track!, Number(o.laps), Math.random, skill),
};
