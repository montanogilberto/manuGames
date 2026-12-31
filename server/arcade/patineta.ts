import { along, bank, CROOKED, earn, FALL_S, FLIP_S, GRAVITY, ground, newSkater, PARK, PARKS, skate, SEND_EVERY, SKATERS, SPIN, START_MS, STEP, STILL, type Park, type Rail, type SkateInput, type Skater, type SkateView } from '../../shared/arcade/skate.ts';
import type { Kind, Match, Outcome } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its skater keeps rolling. */
const SILENT_MS = 350;
const STAR_MS = 9000;
const STAR_POINTS = 150;

/** What the computer is after: a rail (from which end), or a place. */
type Goal = { rail: Rail; way: 1 | -1; lined: boolean; until: number } | { rail: null; x: number; z: number; until: number };
interface Rider {
  s: Skater; bot: boolean; queue: { n: number; input: SkateInput }[]; got: number; ack: number; credit: number; heardAt: number; pushing: boolean;
  goal: Goal | null; /** For this jump: radians to turn, flips left, and whether it goes wrong. */ plan: { turn: number; flips: number; wrong: boolean } | null; hopAt: number;
}

const round = (v: number, k = 100) => Math.round(v * k) / k;
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class SkateJam implements Match {
  readonly park: Park;
  readonly riders: Rider[];
  private readonly id: string;
  private readonly nicks: string[];
  private readonly skill: number;
  private readonly random: () => number;
  private readonly starAt: number[];
  private readonly ends: number;
  private t = -START_MS;
  private over = false;
  constructor(nicks: string[], people: number, park: string, minutes: number, skill = 0.5, random: () => number = Math.random) {
    this.nicks = nicks; this.id = park; this.park = PARKS[park]!; this.random = random; this.ends = minutes * 60_000;
    this.skill = Math.max(0, Math.min(1, skill));
    this.starAt = this.park.stars.map(() => 0);
    this.riders = nicks.map((_, i) => ({ s: newSkater(i), bot: i >= people, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, pushing: false, goal: null, plan: null, hopAt: 0 }));
  }

  act(seat: number, { n, i }: Record<string, unknown>): void {
    const r = this.riders[seat]!;
    if (r.bot || this.over || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    r.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= r.got || !Array.isArray(raw)) continue;
      const [steer, push, jump, flip] = raw as unknown[];
      if (typeof steer !== 'number' || !Number.isFinite(steer)) continue;
      r.got = number;
      r.queue.push({ n: number, input: [Math.max(-1, Math.min(1, steer)), push === -1 ? -1 : push ? 1 : 0, jump ? 1 : 0, flip ? 1 : 0] });
    }
    if (r.queue.length > QUEUE) r.queue = r.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const r = this.riders[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    r.bot = on; r.queue = []; r.ack = r.got; r.heardAt = this.t; r.goal = r.plan = null;
  }

  private choose({ s }: Rider): Goal {
    const { park, random } = this;
    const until = this.t + 7000;
    const dice = random();
    const near = (x: number, z: number) => Math.hypot(x - s.x, z - s.z) + random() * 14;
    if (dice < 0.3 + this.skill * 0.25) {
      const ends = park.rails.flatMap((rail) => ([1, -1] as const).map((way) => ({ rail, way, far: near(way > 0 ? rail.x0 : rail.x1, way > 0 ? rail.z0 : rail.z1) })));
      const { rail, way } = ends.sort((a, b) => a.far - b.far)[0]!;
      return { rail, way, lined: false, until };
    }
    const star = park.stars.filter((_, i) => this.t >= this.starAt[i]!).sort((a, b) => near(...a) - near(...b))[0];
    if (star && dice < 0.75) return { rail: null, x: star[0], z: star[1], until };
    // Over the nearest edge that is ahead.
    const side = Math.abs(Math.sin(s.a)) > Math.abs(Math.cos(s.a));
    return { rail: null, x: side ? Math.sign(Math.sin(s.a)) * (PARK.x + 3) : s.x * 0.8, z: side ? s.z * 0.8 : Math.sign(Math.cos(s.a)) * (PARK.z + 3), until };
  }
  /** The computer sees the same as a person and presses the same buttons. */
  private pilot(r: Rider): SkateInput {
    const { s } = r;
    const { park, skill, random, t } = this;
    if (s.fall > 0) { r.goal = r.plan = null; return STILL; }
    if (s.rail) {
      r.goal = r.plan = null;
      const { long, t: at } = along(park.rails[s.rail - 1]!, s.x, s.z);
      const left = s.way > 0 ? long - at : at;
      return [0, 1, left < 0.5 && !(s.held & 1) && random() < skill ? 1 : 0, 0];
    }
    if (s.air) {
      const high = Math.max(0, s.y - ground(park, s.x, s.z));
      const left = (s.vy + Math.sqrt(s.vy * s.vy + 2 * GRAVITY * high)) / GRAVITY;
      const onRail = r.goal?.rail;
      if (!r.plan) {
        const dares = random() < 0.35 + skill * 0.65;
        const flips = dares && !onRail && left > FLIP_S + 0.12 && random() < 0.65 ? Math.min(skill > 0.6 ? 2 : 1, Math.floor((left - 0.1) / (FLIP_S + 0.05))) : 0;
        // What fits in the time there is, with some to spare.
        const halves = dares && !onRail && (!flips || skill > 0.7) ? Math.floor(((left - 0.05) * SPIN) / Math.PI + 0.12) : 0;
        r.plan = { turn: halves * Math.PI * (random() < 0.5 ? 1 : -1), flips, wrong: !onRail && random() < 0.05 + (1 - skill) * 0.2 };
      }
      const { plan } = r;
      const more = plan.turn - s.turned;
      const steer = Math.abs(more) > CROOKED * 0.3 && Math.abs(plan.turn) > 0.1 ? -Math.sign(more) : 0;
      let flip: 0 | 1 = 0;
      if (!s.trick && !(s.held & 2)) {
        if (plan.wrong && left < FLIP_S * 0.7) flip = 1;
        else if (plan.flips > 0 && left > FLIP_S + 0.05) { flip = 1; plan.flips--; }
      }
      return [steer, 1, 0, flip];
    }
    r.plan = null;
    if (!r.goal || t > r.goal.until) r.goal = this.choose(r);
    const { goal } = r;
    let [x, z, jump]: [number, number, 0 | 1] = [0, 0, 0];
    if (goal.rail) {
      const { rail, way } = goal;
      const { long, t: at, ux, uz, far } = along(rail, s.x, s.z);
      /** Meters to the start of the rail. */
      const left = way > 0 ? -at : at - long;
      const facing = (Math.sin(s.a) * ux + Math.cos(s.a) * uz) * way;
      if (left < -1) goal.lined = false;
      if (left > 3 && far < 1.6 && facing > 0.8) goal.lined = true;
      const lead = goal.lined ? left - 3 : 8;
      x = (way > 0 ? rail.x0 : rail.x1) - ux * way * lead; z = (way > 0 ? rail.z0 : rail.z1) - uz * way * lead;
      if (goal.lined && left < s.v * 0.56 && far < 1 && facing > 0.9) jump = 1;
    } else {
      ({ x, z } = goal);
      if (Math.hypot(x - s.x, z - s.z) < 1.6) r.goal = null;
      // Another trick before the combo ends, until there is enough to keep.
      const more = s.times > 0 && s.times < 2 + skill * 6 && s.hold < 0.9;
      if (t > r.hopAt && s.v > 5 && (more ? random() < skill * 0.12 : random() < 0.006)) { jump = 1; r.hopAt = t + 1200; }
    }
    const off = turnTo(s.a, Math.atan2(x - s.x, z - s.z));
    const fast = Math.abs(off) > 0.9 && s.v > 6 ? -1 : s.v < 11.5 * (0.7 + skill * 0.3) ? 1 : 0;
    // The angle grows to the left.
    return [Math.max(-1, Math.min(1, -off * 2.6)), fast, s.held & 1 ? 0 : jump, 0];
  }

  private go(r: Rider, input: SkateInput): void {
    const { s } = r;
    r.pushing = input[1] > 0 && !s.air && !s.rail;
    skate(s, input, this.park);
    if (s.fall > 0) return;
    for (const [i, [x, z]] of this.park.stars.entries()) {
      if (this.t < this.starAt[i]! || (x - s.x) ** 2 + (z - s.z) ** 2 > 2.6 || s.y - ground(this.park, x, z) > 2.6) continue;
      this.starAt[i] = this.t + STAR_MS;
      earn(s, STAR_POINTS, 'estrella');
    }
  }
  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    for (const r of this.riders) {
      if (r.bot) { this.go(r, this.pilot(r)); continue; }
      // Each step of the page moves its skater exactly once, but never faster than the match.
      r.credit = Math.min(QUEUE, r.credit + 1);
      let used = 0;
      while (r.queue.length && r.credit >= 1 && used < 4) { const { n, input } = r.queue.shift()!; this.go(r, input); r.ack = n; r.credit--; used++; }
      if (!used && this.t - r.heardAt > SILENT_MS) { this.go(r, STILL); r.credit = 0; }
    }
    if (this.t < this.ends) return;
    // What is on the way counts, unless it was already on the floor.
    for (const { s } of this.riders) bank(s);
    this.over = true;
  }

  view(seat: number): SkateView {
    const mine = this.riders[seat];
    return {
      me: seat, nicks: this.nicks, park: this.id, t: Math.round(this.t), leftMs: Math.max(0, Math.round(this.ends - Math.max(0, this.t))), over: this.over,
      k: this.riders.map(({ s, pushing }) => [round(s.x), round(s.y), round(s.z), round(s.a, 1000), round(s.turned + s.back * Math.PI, 1000), round(s.fall > 0 ? 1 - s.fall / FALL_S : s.trick > 0 ? 1 - s.trick / FLIP_S : 0), (s.air ? 1 : 0) + (s.fall > 0 ? 2 : 0) + (s.rail ? 4 : 0) + (pushing ? 8 : 0), round(s.v, 10)]),
      score: this.riders.map(({ s }) => s.score), chain: this.riders.map(({ s }) => [Math.round(s.chain), s.times]),
      mine: mine ? { ack: mine.ack, skater: mine.s } : null,
      stars: this.starAt.reduce((bits, at, i) => bits | (this.t >= at ? 1 << i : 0), 0),
    };
  }
  results(): Outcome[] | null {
    if (!this.over) return null;
    const scores = this.riders.map(({ s }) => s.score);
    return this.riders.map(({ s }, seat) => ({ seat, place: 1 + scores.filter((o) => o > s.score).length, note: `${s.score.toLocaleString('es-MX')} puntos`, score: s.tricks })).sort((a, b) => a.place - b.place);
  }
}

export const patineta: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => SKATERS,
  seats: (o, people) => (o.bots === 'si' ? SKATERS : people),
  place: (o) => `Parque ${PARKS[o.park!]!.name}`,
  create: (nicks, people, o, skill) => new SkateJam(nicks, people, o.park!, Number(o.minutes), skill),
};
