import { EFFECTS, SLOT_OF_POWER, type Effect, type EffectId } from '../../shared/arcade/effects.ts';
import { FAST, ICE, LEAP, PASS, SHOT, type Power, type PowersView } from '../../shared/arcade/powers.ts';

/** Seconds that each one lasts. A shot waits longer: it needs the ball. */
const LASTS: Record<Power, number> = { rayo: 4, hielo: 1.6, canon: 9, fuego: 9, salto: 7, pase: 9 };
const MOST = 2;
/** Seconds that a capsule waits on the ground. */
const WAITS = 18;
/** Meters that the ice reaches. */
const COLD = 14;

interface Body { x: number; z: number; team: number; bot: boolean }
interface Seat { has: Power | ''; /** For the computer: seconds until it uses it. */ think: number; fast: number; shot: number; ice: number; leap: number; /** The next pass is a super one. */ pass: number; /** The one it keeps can still be used once more. */ again: boolean; skins: readonly Effect[] }

/** The capsules of a match, who keeps them and what they do. Each game asks what a player has on, and moves accordingly. */
export class Powers {
  gifts: { id: number; x: number; z: number; kind: Power; left: number }[] = [];
  readonly seats: Seat[];
  private last: PowersView['last'] = null;
  private next = 4;
  private id = 0;
  private readonly kinds: readonly Power[];
  private readonly area: { x: number; z: number; reach: number };
  private readonly random: () => number;
  constructor(kinds: readonly Power[], seats: number, area: { x: number; z: number; reach: number }, random: () => number) {
    this.kinds = kinds; this.area = area; this.random = random;
    this.seats = Array.from({ length: seats }, () => ({ has: '', think: 0, fast: 0, shot: 0, ice: 0, leap: 0, pass: 0, again: false, skins: [] }));
  }
  gift(i: number, skins: readonly EffectId[]): void {
    const s = this.seats[i]!;
    s.skins = skins.map((id) => EFFECTS[id]);
    const first = this.kinds.find((kind) => this.skin(i, kind)?.starts);
    if (first) { s.has = first; s.again = this.skin(i, first)?.twice === true; }
  }
  private skin(i: number, kind: Power): Effect | undefined { return this.seats[i]!.skins.find((e) => e.slot === SLOT_OF_POWER[kind]); }
  /** Nothing works against whoever has on a power that protects them. */
  safe(i: number): boolean { const s = this.seats[i]; return !!s && s.skins.some((e) => e.immune && ((e.slot === 'velocidad' && s.fast > 0) || (e.slot === 'salto' && s.leap > 0))); }
  step(dt: number, bodies: readonly Body[]): void {
    const { area, random } = this;
    for (const s of this.seats) { s.think -= dt; for (const k of ['fast', 'shot', 'ice', 'leap', 'pass'] as const) s[k] = Math.max(0, s[k] - dt); }
    this.next -= dt;
    if (this.next <= 0) {
      this.next = 5 + random() * 3;
      if (this.gifts.length < MOST) this.gifts.push({ id: ++this.id, x: (random() * 2 - 1) * area.x, z: (random() * 2 - 1) * area.z, kind: this.kinds[Math.floor(random() * this.kinds.length)]!, left: WAITS });
    }
    this.gifts = this.gifts.filter((g) => {
      g.left -= dt;
      let [who, near] = [-1, area.reach];
      for (const [i, s] of this.seats.entries()) { const far = Math.hypot(bodies[i]!.x - g.x, bodies[i]!.z - g.z); if (!s.has && far < near) { near = far; who = i; } }
      const s = this.seats[who];
      if (s) { s.has = g.kind; s.again = this.skin(who, g.kind)?.twice === true; s.think = 0.8 + random() * 3; }
      return !s && g.left > 0;
    });
  }
  /** Uses what this seat keeps. Returns who was frozen, or -1. The ice is not spent when nobody is near. */
  use(i: number, bodies: readonly Body[]): number {
    const s = this.seats[i];
    if (!s?.has || s.ice > 0) return -1;
    const kind = s.has;
    const long = LASTS[kind] * (this.skin(i, kind)?.lasts ?? 1);
    let victim = -1;
    if (kind === 'hielo') {
      const [me, far] = [bodies[i]!, (o: Body) => Math.hypot(o.x - bodies[i]!.x, o.z - bodies[i]!.z)];
      victim = this.seats.reduce((best, _, o) => (bodies[o]!.team !== me.team && !this.safe(o) && far(bodies[o]!) < (best < 0 ? COLD : far(bodies[best]!)) ? o : best), -1);
      if (victim < 0) return -1;
      this.seats[victim]!.ice = long;
    } else s[kind === 'rayo' ? 'fast' : kind === 'salto' ? 'leap' : kind === 'pase' ? 'pass' : 'shot'] = long;
    if (s.again) s.again = false; else s.has = '';
    this.last = [(this.last?.[0] ?? 0) + 1, i, kind];
    return victim;
  }
  /** Whether the computer wants to use its own now. `threat`: a rival has the ball. */
  wants(i: number, threat: boolean): boolean { const s = this.seats[i]!; return s.has !== '' && s.think <= 0 && (s.has !== 'hielo' || threat); }
  view(seat: number): PowersView {
    const round = (v: number) => Math.round(v * 100) / 100;
    return {
      gifts: this.gifts.map((g) => [g.id, round(g.x), round(g.z), g.kind]), mine: this.seats[seat]?.has ?? '', last: this.last,
      on: this.seats.map((s) => (s.fast > 0 ? FAST : 0) + (s.shot > 0 ? SHOT : 0) + (s.ice > 0 ? ICE : 0) + (s.leap > 0 ? LEAP : 0) + (s.pass > 0 ? PASS : 0)),
    };
  }
}
