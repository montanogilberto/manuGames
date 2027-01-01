import type { EffectId } from '../../shared/arcade/effects.ts';
import { CARRY, fishAt, NEST_H, NEST_R, PER_SCHOOL, SCHOOLS, sitesOf, soar, WORTH, type News, type PajarosView, type Sites } from '../../shared/arcade/pajaros.ts';
import { BIRD, COUNTDOWN_MS, floorAt, IDLE, MAPS, pilot, SEATS, SEND_EVERY, startFlyer, STEP, turnTo, type Flyer, type Input, type MapId } from '../../shared/arcade/vuelo.ts';
import { BLOW, REST } from './perks.ts';
import type { Kind, Match } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its bird keeps gliding. */
const SILENT_MS = 350;
const FISH_MS = 9000;
/** From one golden fish to the next. */
const GOLD_MS = 14_000;
const GOLDS = 2;
/** Between two catches of the same bird. */
const GULP_MS = 250;
/** Closer than this, one bird can take a fish from another. */
const TOUCH = 3.4;
const SAFE_MS = 3000;

type Goal = { x: number; y: number; z: number };
interface Bird {
  k: Flyer; bot: boolean; queue: { n: number; input: Input }[]; got: number; ack: number; credit: number; heardAt: number; /** Its page has sent something: until then it waits at its nest. */ begun: boolean;
  /** One for each fish: true is golden. */ fish: boolean[]; points: number; delivered: number; safeUntil: number; gulpAt: number;
  /** For the computer: how fast it flies, where it goes, until when, and until when it only goes straight. */ pace: number; plan: 'pesca' | 'nido' | 'robo'; prey: number; /** School and fish that it wants. */ want: [number, number] | null; planAt: number; miss: Goal; straightUntil: number; climbing: boolean;
}
const round = (v: number, k = 100) => Math.round(v * k) / k;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export class Fishing implements Match {
  readonly birds: Bird[];
  readonly sites: Sites;
  private readonly nicks: string[];
  private readonly map: MapId;
  private readonly long: number;
  private readonly skill: number;
  private readonly random: () => number;
  /** When each fish is back, by school. */
  private readonly fishAt: number[] = Array<number>(SCHOOLS * PER_SCHOOL).fill(0);
  private gold = 0;
  private goldAt = 4000;
  private news: { at: number; item: News }[] = [];
  private id = 0;
  private t = -COUNTDOWN_MS;
  private readonly skins: (readonly EffectId[])[] = [];
  private over = false;
  constructor(nicks: string[], people: number, map: MapId, minutes: number, skill = 0.5, random: () => number = Math.random) {
    this.nicks = nicks; this.map = map; this.long = minutes * 60_000; this.skill = Math.max(0, Math.min(1, skill)); this.random = random;
    this.sites = sitesOf(map);
    this.birds = nicks.map((_, i) => {
      const { x, y, z } = this.sites.nests[i]!;
      return { k: startFlyer(x, y + 2, z, Math.atan2(-x, -z), BIRD), bot: i >= people, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, begun: i >= people, fish: [], points: 0, delivered: 0, safeUntil: 0, gulpAt: 0, pace: i >= people ? 0.72 + this.skill * 0.26 : 1, plan: 'pesca', prey: -1, want: null, planAt: 0, miss: { x: 0, y: 0, z: 0 }, straightUntil: 0, climbing: false };
    });
  }

  act(seat: number, { n, i }: Record<string, unknown>): void {
    const b = this.birds[seat];
    if (!b || b.bot || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    b.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= b.got || !Array.isArray(raw)) continue;
      const [turn, climb, push, use] = raw as unknown[];
      if (typeof turn !== 'number' || !Number.isFinite(turn) || typeof climb !== 'number' || !Number.isFinite(climb)) continue;
      b.got = number; b.begun = true;
      b.queue.push({ n: number, input: [clamp(turn), clamp(climb), push ? 1 : 0, use ? 1 : 0] });
    }
    if (b.queue.length > QUEUE) b.queue = b.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const b = this.birds[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    b.bot = on; b.begun ||= on; b.queue = []; b.ack = b.got; b.credit = 0; b.heardAt = this.t; b.planAt = 0;
  }

  private there(school: number, i: number): boolean { return i === PER_SCHOOL ? (this.gold & (1 << school)) !== 0 : this.t >= this.fishAt[school * PER_SCHOOL + i]!; }
  /** The best fish for this bird: near, golden, and without much company. */
  private choose(b: Bird): [number, number] | null {
    let best: [number, number] | null = null;
    let least = Infinity;
    for (let s = 0; s < SCHOOLS; s++) for (let i = 0; i <= PER_SCHOOL; i++) {
      if (!this.there(s, i)) continue;
      const f = fishAt(this.map, s, i, this.t + 500);
      const far = Math.hypot(f.x - b.k.x, f.z - b.k.z);
      const others = this.birds.filter((o) => o !== b && !o.fish.length && Math.hypot(o.k.x - f.x, o.k.z - f.z) < far).length;
      const cost = far + others * 25 * this.skill - (i === PER_SCHOOL ? 60 * this.skill : 0);
      if (cost < least) { least = cost; best = [s, i]; }
    }
    return best;
  }
  /** What the computer does with this bird. */
  private fly(b: Bird): Input {
    const { k } = b;
    const seat = this.birds.indexOf(b);
    const { skill, map } = this;
    const nest = this.sites.nests[seat]!;
    const home = Math.hypot(nest.x - k.x, nest.z - k.z);
    if (this.t >= b.planAt) {
      b.planAt = this.t + 900 + this.random() * 900 + (1 - skill) * 900;
      // The worse it plays, the more it misses.
      const off = () => (this.random() - 0.5) * 2 * (1 - skill) * 9;
      b.miss = { x: off(), y: 0, z: off() }; b.want = null;
      const late = this.long - this.t < (home / 16 + 4) * 1000;
      if (b.fish.length && (late || b.fish.length >= CARRY || (b.fish.length === 2 && home < 70))) b.plan = 'nido';
      else {
        b.plan = 'pesca';
        const near = (o: Bird) => Math.hypot(o.k.x - k.x, o.k.z - k.z);
        const preys = this.birds.filter((o) => o !== b && o.fish.length > 0 && this.t > o.safeUntil && near(o) < 60).sort((p, q) => near(p) - near(q));
        if (preys[0] && this.random() < 0.1 + skill * 0.35) { b.plan = 'robo'; b.prey = this.birds.indexOf(preys[0]); }
      }
    }
    if (b.plan === 'nido' && !b.fish.length) b.plan = 'pesca';
    const prey = this.birds[b.prey];
    if (b.plan === 'robo' && (!prey?.fish.length || b.fish.length >= CARRY || this.t < prey.safeUntil)) b.plan = b.fish.length >= CARRY ? 'nido' : 'pesca';
    let goal: Goal = { x: nest.x, y: nest.y + 2.5, z: nest.z };
    let low = 6;
    if (b.plan === 'robo') { const o = prey!.k; goal = { x: o.x + Math.sin(o.a) * o.v * 0.25, y: o.y, z: o.z + Math.cos(o.a) * o.v * 0.25 }; low = 2; }
    else if (b.plan === 'pesca') {
      if (!b.want || !this.there(...b.want)) b.want = this.choose(b);
      if (b.want) {
        const fish = fishAt(map, ...b.want, this.t + 500);
        const far = Math.hypot(fish.x - k.x, fish.z - k.z);
        goal = { x: fish.x + b.miss.x, y: far < 45 ? 0.8 : 7, z: fish.z + b.miss.z };
        low = far < 45 ? 1 : 6;
      }
    } else {
      // With the nest far above, the rising air is worth a small detour.
      const warm = this.sites.thermals[seat]!;
      const away = Math.hypot(warm.x - k.x, warm.z - k.z);
      if (skill > 0.25 && nest.y - k.y > 10 && home > 38 && away < 90) goal = { x: warm.x, y: k.y + 6, z: warm.z };
    }
    const flat = Math.hypot(goal.x - k.x, goal.z - k.z);
    const off = Math.abs(turnTo(k.a, Math.atan2(goal.x - k.x, goal.z - k.z)));
    // Inside its own circle it would turn around the point forever: it goes away first, and then comes back.
    if (flat < 24 && off > 1.1 && this.t > b.straightUntil) b.straightUntil = this.t + 900;
    let [turn, climb] = pilot(k, goal, map, low);
    if (this.t < b.straightUntil) turn = 0;
    const need = goal.y - k.y;
    if (k.charge > 0.55) b.climbing = true; else if (k.charge < 0.06) b.climbing = false;
    const wall = floorAt(map, k.x + Math.sin(k.a) * k.v, k.z + Math.cos(k.a) * k.v) + 3 > k.y && low > 1;
    const push = b.climbing && (need > 2.5 || wall || b.plan === 'robo' || (skill > 0.6 && k.charge > 0.8 && flat > 60)) ? 1 : 0;
    return [turn, climb, push, 0];
  }

  private tell(kind: News[1], who: number, from: number, many: number): void { this.news.push({ at: this.t, item: [++this.id, kind, who, from, many] }); }
  gift(seat: number, skins: readonly EffectId[]): void { this.skins[seat] = skins; if (skins.includes('fenix')) this.birds[seat]!.k.charge = 1; }
  private help(b: Bird): void {
    const skins = this.skins[this.birds.indexOf(b)];
    if (skins?.includes('fenix') && !b.k.pushing) b.k.charge = Math.min(1, b.k.charge + REST * STEP);
    if (skins?.includes('fantasma')) b.k.spin = Math.min(b.k.spin, BLOW);
  }
  private go(b: Bird, input: Input): void { soar(b.k, input, this.map, b.fish.length, b.bot ? b.pace : 1); this.help(b); this.reach(b); }
  /** What a bird touches after each of its steps: fish, and its nest. */
  private reach(b: Bird): void {
    const { k } = b;
    const seat = this.birds.indexOf(b);
    if (b.fish.length < CARRY && k.y < 5 && this.t >= b.gulpAt) catching: for (const [s, at] of this.sites.schools.entries()) {
      if (Math.hypot(at.x - k.x, at.z - k.z) > 13) continue;
      for (let i = PER_SCHOOL; i >= 0; i--) {
        if (!this.there(s, i)) continue;
        const f = fishAt(this.map, s, i, this.t);
        if (Math.hypot(f.x - k.x, f.z - k.z) > 3 || Math.abs(f.y - k.y) > 2.4) continue;
        const gold = i === PER_SCHOOL;
        if (gold) { this.gold &= ~(1 << s); this.goldAt = Math.max(this.goldAt, this.t + GOLD_MS / 2); } else this.fishAt[s * PER_SCHOOL + i] = this.t + FISH_MS;
        b.fish.push(gold); b.gulpAt = this.t + GULP_MS + (b.bot ? (1 - this.skill) * 2600 : 0); b.planAt = 0;
        this.tell(gold ? 'oro' : 'pesca', seat, -1, b.fish.length);
        break catching;
      }
    }
    const nest = this.sites.nests[seat]!;
    if (b.fish.length && Math.hypot(nest.x - k.x, nest.z - k.z) < NEST_R && Math.abs(k.y - nest.y) < NEST_H) {
      const won = b.fish.reduce((sum, gold) => sum + (gold ? WORTH.gold : WORTH.fish), b.fish.length === CARRY ? WORTH.bonus : 0);
      b.points += won; b.delivered += b.fish.length; b.fish = []; b.planAt = 0;
      this.tell('nido', seat, -1, won);
    }
  }
  /** Who comes faster takes a fish from the other one. */
  private touch(): void {
    for (const [i, a] of this.birds.entries()) for (const [j, b] of this.birds.entries()) {
      if (i === j || !b.fish.length || a.fish.length >= CARRY || a.k.v < b.k.v + 0.5 || this.t < a.safeUntil || this.t < b.safeUntil) continue;
      if (Math.hypot(a.k.x - b.k.x, a.k.y - b.k.y, a.k.z - b.k.z) > TOUCH) continue;
      a.fish.push(b.fish.pop()!);
      a.safeUntil = b.safeUntil = this.t + SAFE_MS; a.planAt = b.planAt = 0;
      this.tell('robo', i, j, 1);
    }
  }

  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    if (this.t >= this.goldAt) {
      this.goldAt = this.t + GOLD_MS;
      const empty = this.sites.schools.map((_, s) => s).filter((s) => !(this.gold & (1 << s)));
      if (SCHOOLS - empty.length < GOLDS) this.gold |= 1 << empty[Math.floor(this.random() * empty.length)]!;
    }
    for (const b of this.birds) {
      if (b.bot) { this.go(b, this.fly(b)); continue; }
      // Each step of the page moves its bird exactly once, but never faster than the match.
      b.credit = Math.min(QUEUE, b.credit + 1);
      let used = 0;
      while (b.queue.length && b.credit >= 1 && used < 4) { const { n, input } = b.queue.shift()!; this.go(b, input); b.ack = n; b.credit--; used++; }
      if (!used && b.begun && this.t - b.heardAt > SILENT_MS) { this.go(b, IDLE); b.credit = 0; }
    }
    this.touch();
    this.news = this.news.filter((n) => this.t - n.at < 1500).slice(-12);
    if (this.t >= this.long) this.over = true;
  }

  private order(): number[] { return this.birds.map((_, i) => i).sort((a, b) => { const [p, q] = [this.birds[a]!, this.birds[b]!]; return q.points - p.points || q.delivered - p.delivered || a - b; }); }
  view(seat: number): PajarosView {
    const mine = this.birds[seat];
    return {
      me: seat, nicks: this.nicks, map: this.map, t: Math.round(this.t), left: Math.max(0, Math.round(this.long - Math.max(0, this.t))), over: this.over,
      b: this.birds.map(({ k, fish, points, delivered, safeUntil, begun }) => [round(k.x), round(k.y), round(k.z), round(k.a, 1000), round(k.p, 1000), round(k.r), round(k.v, 10), (k.pushing ? 1 : 0) + (this.t < safeUntil ? 2 : 0) + (begun ? 0 : 4), fish.length, fish.filter(Boolean).length, points, delivered]),
      order: this.order(),
      mine: mine ? { ack: mine.ack, k: mine.k } : null,
      fish: this.fishAt.reduce((bits, at, i) => bits | (this.t >= at ? 1 << i : 0), 0), gold: this.gold,
      news: this.news.map((n) => n.item),
    };
  }
  results() {
    if (!this.over) return null;
    const order = this.order();
    const same = (a: number, b: number) => this.birds[a]!.points === this.birds[b]!.points && this.birds[a]!.delivered === this.birds[b]!.delivered;
    return order.map((seat) => {
      const { points, delivered } = this.birds[seat]!;
      return { seat, place: order.findIndex((o) => same(o, seat)) + 1, note: `${points} ${points === 1 ? 'punto' : 'puntos'} · ${delivered} ${delivered === 1 ? 'pez' : 'peces'}`, score: delivered };
    });
  }
}

export const pajaros: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => SEATS,
  seats: (o, people) => (o.bots === 'si' ? SEATS : people),
  place: (o) => MAPS[o.map as MapId],
  create: (nicks, people, o, skill = 0.5) => new Fishing(nicks, people, o.map as MapId, Number(o.minutes), skill),
};
