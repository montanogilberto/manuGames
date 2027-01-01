import type { EffectId } from '../../shared/arcade/effects.ts';
import { ARC, BALL_R, BOARD, CHARGE, CLOSE, COURT, FEINT, GREEN, greenHalf, HOOP, LEAP_FROM, PLAYER_R, SEND_EVERY, SHOT_CLOCK, STEP, toHoop, worthOf, type BasketView, type Call, type Move } from '../../shared/arcade/basket.ts';
import { Powers } from './powers.ts';
import type { Kind, Match } from './rooms.ts';

const STEP_MS = STEP * 1000;
const SPEED = 7;
/** Height of the hands with the arms up and the feet on the ground. */
const HANDS = 2.55;
/** Distance to the ball at which a player catches it. */
const REACH = 1;
const JUMP = 5.2;
const GREAT_JUMP = 6.8;
/** Bodies fall faster than the ball, which has to be easy to follow. */
const FALL = 14;
const GRAVITY = 11;
/** Seconds that going up to the ring takes. */
const RISE = 0.46;
/** A button pressed just before it can be used still counts. */
const EARLY = 0.25;
/** Meters that a slap reaches, and seconds until the next one. */
const SLAP = { reach: 1.8, rest: 1.8 };
const EXTRA_MS = 60_000;

type Team = 0 | 1;
interface Player {
  x: number; z: number; vx: number; vz: number; a: number; /** Height of the feet, and its speed. */ h: number; vh: number; team: Team; bot: boolean; /** Where the stick points. */ mx: number; mz: number;
  /** The button of shooting is down. */ down: boolean; press: number; pass: number; /** How full the bar is, or -1. */ charge: number;
  /** Going up to the ring: from 0 to 1, or -1; from where; and whether it ends in a dunk. */ rise: number; fromX: number; fromZ: number; dunk: boolean;
  /** Seconds until it may touch the ball again. */ cool: number; /** Seconds next to the ball of a rival, and until the next slap. */ grab: number; rest: number;
  /** For the computer: time before deciding, where it lets go of the bar, and to which side it dodges. */ think: number; want: number; side: 1 | -1;
}
interface Shot { by: number; worth: 2 | 3; /** Decided when it left the hand. */ sure: boolean; dunk: boolean; /** Touched the ring, the board or the ground. */ touched: boolean; /** Rivals that already tried to stop it. */ tried: Set<number> }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 100) / 100;
const turn = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const side = (team: Team) => (team === 0 ? 1 : -1);
const away = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Chance of a shot: `far` in meters, `close` is how much a rival bothers (0 to 1), and `filled` how full the bar was. */
export function oddsOf(far: number, close: number, filled: number): number {
  const base = far < 3 ? 0.93 : far < ARC.r ? 0.93 - (far - 3) * 0.055 : Math.max(0.04, 0.72 - (far - ARC.r) * 0.1);
  const off = Math.max(0, Math.abs(filled - GREEN) - greenHalf(far));
  // In the green it gets a little better than what the distance allows.
  const timing = off === 0 ? 1.12 : Math.max(0.12, 0.86 - off * 2.7);
  return clamp(base * timing * (1 - close * 0.52), 0.02, 0.97);
}

export class Basketball implements Match {
  private readonly nicks: string[];
  private readonly random: () => number;
  private readonly skill: number;
  readonly players: Player[];
  readonly ball = { x: 0, z: 0, y: 1.5, vx: 0, vz: 0, vy: 0 };
  private own = -1;
  /** The one who has just taken the ball cannot lose it at once. */
  private safe = 0;
  private shot: Shot | null = null;
  /** Who a pass goes to and who threw it, or -1. */
  private to = -1;
  private thrower = -1;
  /** Rivals that already tried to cut this pass. */
  private readonly cut = new Set<number>();
  /** After a basket only this team can take the ball, for some seconds. */
  private give: Team | null = null;
  private giveFor = 0;
  /** The team that had the ball last. */
  private turnOf: Team | null = null;
  private clock = SHOT_CLOCK;
  private score: [number, number] = [0, 0];
  private readonly points: number[];
  private left: number;
  private phase: BasketView['phase'] = 'ready';
  private wait = 3;
  private golden = false;
  private last: BasketView['call'] = null;
  private thrown = 0;
  private rim = 0;
  private time = 0;
  readonly powers: Powers | null;
  constructor(nicks: string[], people: number, together: boolean, ms: number, skill = 0.5, random: () => number = Math.random, powers = false) {
    this.powers = powers ? new Powers(['rayo', 'hielo', 'fuego', 'salto'], nicks.length, { x: COURT.x - 4, z: COURT.z - 1.5, reach: 1.1 }, random) : null;
    this.nicks = nicks; this.left = ms; this.random = random; this.skill = clamp(Number.isFinite(skill) ? skill : 0.5, 0, 1);
    const half = Math.ceil(nicks.length / 2);
    this.players = nicks.map((_, i) => ({ x: 0, z: 0, vx: 0, vz: 0, a: 0, h: 0, vh: 0, team: (together ? (i < half ? 0 : 1) : i % 2) as Team, bot: i >= people, mx: 0, mz: 0, down: false, press: 0, pass: 0, charge: -1, rise: -1, fromX: 0, fromZ: 0, dunk: false, cool: 0, grab: 0, rest: 0, think: 0, want: 1, side: 1 }));
    this.points = nicks.map(() => 0);
    this.line();
  }
  /** Everyone to their place, for the jump in the middle. */
  private line(): void {
    const placed = [0, 0];
    for (const p of this.players) {
      const s = side(p.team);
      const n = placed[p.team]!++;
      Object.assign(p, { vx: 0, vz: 0, h: 0, vh: 0, press: 0, pass: 0, charge: -1, rise: -1, cool: 0, grab: 0, a: Math.atan2(s, 0), x: -s * (n === 0 ? 0.9 : 4.2), z: n === 0 ? 0 : n === 1 ? -3.6 : 3.6 });
    }
    Object.assign(this.ball, { x: 0, z: 0, y: 1.5, vx: 0, vz: 0, vy: 0 });
    this.own = this.to = this.thrower = -1; this.shot = null; this.give = null; this.turnOf = null; this.safe = 0; this.clock = SHOT_CLOCK;
  }

  act(seat: number, { x, z, shoot, pass, power, attack }: Record<string, unknown>): void {
    const p = this.players[seat];
    if (!p || p.bot || typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = Math.max(1, Math.hypot(x, z));
    p.mx = x / size; p.mz = z / size;
    if (pass === true) p.pass = EARLY;
    if (power === true && this.phase === 'play') this.power(seat);
    if (attack === true) this.slap(seat);
    if (typeof shoot !== 'boolean' || shoot === p.down) return;
    p.down = shoot;
    if (shoot) p.press = EARLY;
    // The time that the button was down is measured here, not by the page.
    else if (p.charge >= 0) this.release(seat);
  }
  cover(seat: number, on: boolean): void { const p = this.players[seat]; if (!p) return; Object.assign(p, { bot: on, mx: 0, mz: 0, down: false, press: 0, pass: 0, charge: -1, think: 0.3 }); }

  gift(seat: number, skins: readonly EffectId[]): void { this.powers?.gift(seat, skins); }
  private slapped: BasketView['slap'] = null;
  /** Tries to take the ball at once. It costs more against a shot, and a miss leaves the hands empty for a moment. */
  private slap(i: number): void {
    const p = this.players[i]!;
    if (this.phase !== 'play' || p.rest > 0 || p.h > 0 || this.own === i || this.has(i, 'ice')) return;
    p.rest = SLAP.rest;
    this.slapped = [(this.slapped?.[0] ?? 0) + 1, i];
    const o = this.players[this.own];
    if (!o || o.team === p.team || o.rise >= 0 || this.safe > 0 || this.powers?.safe(this.own) || away(o, p) > SLAP.reach) return;
    if (this.random() < (o.charge >= 0 ? 0.35 : 0.6)) this.take(i); else p.cool = 0.6;
  }
  private power(i: number): void {
    const frozen = this.powers?.use(i, this.players) ?? -1;
    if (frozen < 0) return;
    const p = this.players[frozen]!;
    Object.assign(p, { charge: -1, rise: -1, press: 0, pass: 0, grab: 0 });
    // Whoever is frozen lets go of the ball.
    if (this.own === frozen) { p.cool = 0.5; this.own = this.to = -1; this.shot = null; Object.assign(this.ball, { vx: 0, vz: 0, vy: 2 }); }
  }
  private has(i: number, what: 'fast' | 'shot' | 'ice' | 'leap'): boolean { return (this.powers?.seats[i]?.[what] ?? 0) > 0; }
  /** From this near it goes up to the ring at once. */
  private near(p: Player): number { return this.has(this.players.indexOf(p), 'leap') ? LEAP_FROM : CLOSE; }

  private call(what: Call, who: number): void { this.last = [(this.last?.[0] ?? 0) + 1, what, who]; }
  /** How much the rivals bother a shot, from 0 to 1. */
  private crowd(p: Player): number {
    const goal = Math.atan2(side(p.team) * HOOP.x - p.x, -p.z);
    return Math.max(0, ...this.players.filter((o) => o.team !== p.team).map((o) => {
      const front = Math.abs(turn(goal, Math.atan2(o.x - p.x, o.z - p.z))) < 1.2 ? 1 : 0.45;
      return clamp(1 - (away(o, p) - 0.95) / 1.5, 0, 1) * front * (o.h > 0.25 ? 1 : 0.72);
    }));
  }
  private throwTo(p: Player, x: number, y: number, z: number, time: number): void {
    const { ball } = this;
    Object.assign(ball, { vx: (x - ball.x) / time, vz: (z - ball.z) / time, vy: (y - ball.y) / time + (GRAVITY * time) / 2 });
    p.cool = 0.4; p.press = p.pass = 0; p.charge = -1;
    this.thrower = this.own; this.own = -1; this.thrown++;
  }
  private aim(p: Player, i: number, chance: number, filled: number): void {
    const { ball } = this;
    const goal = side(p.team) * HOOP.x;
    const far = Math.hypot(goal - p.x, p.z) || 0.01;
    const sure = this.random() < chance;
    Object.assign(ball, { x: p.x + Math.sin(p.a) * 0.25, z: p.z + Math.cos(p.a) * 0.25, y: HANDS + p.h });
    const worth = worthOf(p.team, p.x, p.z);
    let [x, z] = [goal, 0];
    if (!sure) {
      // Too early falls short and too late goes long; the rest is luck. It aims at the ring itself.
      const long = (filled < GREEN - 0.02 ? -1 : filled > GREEN + 0.02 ? 1 : this.random() < 0.5 ? -1 : 1) * (0.27 + this.random() * 0.2) * (far > ARC.r + 3 ? 1.8 : 1);
      const wide = (this.random() - 0.5) * 0.5;
      const [ux, uz] = [(goal - p.x) / far, -p.z / far];
      x += ux * long - uz * wide; z += uz * long + ux * wide;
    }
    this.throwTo(p, x, HOOP.y, z, 0.72 + far * 0.062);
    this.shot = { by: i, worth, sure, dunk: false, touched: false, tried: new Set() };
    this.to = -1;
  }
  /** Lets go of the bar. */
  private release(i: number): void {
    const p = this.players[i]!;
    const filled = p.charge;
    p.charge = -1;
    if (this.own !== i || filled < FEINT) return;
    const far = toHoop(p.team, p.x, p.z);
    // On fire nobody bothers it, and it forgives a bad moment. From the other side of the court it is still luck.
    if (this.has(i, 'shot')) { this.powers!.seats[i]!.shot = 0; this.aim(p, i, far > 11 ? 0.5 : clamp(oddsOf(far, 0, filled) + 0.35, 0, 0.97), filled); return; }
    this.aim(p, i, oddsOf(far, this.crowd(p), filled), filled);
  }
  /** Begins a shot: the bar, or straight up to the ring from up close. */
  private begin(p: Player): void {
    p.press = 0; p.pass = 0;
    if (p.h > 0) return;
    const goal = side(p.team) * HOOP.x;
    if (toHoop(p.team, p.x, p.z) > this.near(p)) { p.charge = 0; return; }
    const great = this.has(this.players.indexOf(p), 'leap');
    const stopped = this.players.some((o) => o.team !== p.team && away(o, p) < 1.25 && Math.hypot(goal - o.x, o.z) < Math.hypot(goal - p.x, p.z) + 0.1);
    Object.assign(p, { rise: 0, fromX: p.x, fromZ: p.z, dunk: great || (!stopped && Math.hypot(p.vx, p.vz) > 2), a: Math.atan2(goal - p.x, -p.z) });
  }
  private mateFor(p: Player): number {
    let best = -1;
    let value = Infinity;
    for (const [i, o] of this.players.entries()) {
      if (o === p || o.team !== p.team) continue;
      const off = Math.abs(turn(p.a, Math.atan2(o.x - p.x, o.z - p.z)));
      // The people get the ball from the computer more often: they came to play.
      const cost = (p.bot ? (o.bot ? 0 : -2) : off * 4) + away(o, p) * 0.25 - Math.min(3, this.room(o)) + toHoop(p.team, o.x, o.z) * (p.bot ? 0.25 : 0);
      if (cost < value) { value = cost; best = i; }
    }
    return best;
  }
  /** Meters to the nearest rival. */
  private room(p: Player): number { return Math.min(99, ...this.players.filter((o) => o.team !== p.team).map((o) => away(o, p))); }
  private pass(p: Player): void {
    const i = this.mateFor(p);
    p.pass = 0;
    const mate = this.players[i];
    if (!mate) return;
    const far = away(mate, p);
    const time = 0.12 + far / 15;
    p.a = Math.atan2(mate.x - p.x, mate.z - p.z);
    Object.assign(this.ball, { x: p.x + Math.sin(p.a) * 0.5, z: p.z + Math.cos(p.a) * 0.5, y: 1.6 });
    this.throwTo(p, clamp(mate.x + mate.vx * time * 0.8, -COURT.x, COURT.x), 1.45, clamp(mate.z + mate.vz * time * 0.8, -COURT.z, COURT.z), time);
    this.to = i; this.shot = null; this.cut.clear();
  }

  /** The computer plays for `p`. */
  private think(p: Player, i: number, chasers: Set<Player>): void {
    const { ball, players, skill } = this;
    const s = side(p.team);
    const goal = s * HOOP.x;
    /** Happens this many times per second. */
    const often = (rate: number) => this.random() < rate * STEP;
    const to = (x: number, z: number, near = 0.25) => { const [dx, dz] = [clamp(x, -COURT.x, COURT.x) - p.x, clamp(z, -COURT.z, COURT.z) - p.z]; const far = Math.hypot(dx, dz); const k = far < near ? 0 : Math.min(1, far) / far; p.mx = dx * k; p.mz = dz * k; };
    const jump = () => { if (p.h === 0 && p.cool <= 0) p.press = EARLY; };
    const mates = players.filter((o) => o.team === p.team);
    const rivals = players.filter((o) => o.team !== p.team);
    p.think -= STEP;
    if (this.own === i) {
      if (p.rise >= 0) return;
      if (p.charge >= 0) { p.mx = p.mz = 0; if (p.charge >= p.want) this.release(i); return; }
      const far = toHoop(p.team, p.x, p.z);
      const near = [...rivals].sort((a, b) => away(a, p) - away(b, p))[0];
      const open = near ? away(near, p) : 99;
      // Goes around who is in front.
      const ahead = near && open < 2.4 && Math.hypot(goal - near.x, near.z) < far;
      if (ahead && often(1.2)) p.side = p.side === 1 ? -1 : 1;
      if (Math.abs(p.z) > COURT.z - 1.2) p.side = p.z > 0 === (s > 0) ? 1 : -1;
      const [ux, uz] = [(goal - p.x) / (far || 1), -p.z / (far || 1)];
      const dodge = ahead ? 2.2 * p.side : 0;
      to(p.x + ux * 2.5 + uz * dodge, p.z + uz * 2.5 - ux * dodge);
      if (p.think > 0) return;
      const start = () => { p.want = GREEN + (this.random() + this.random() - 1) * (0.42 - skill * 0.38); this.begin(p); };
      if (far < this.near(p) - 0.2) { start(); return; }
      const range = far < ARC.r + 0.9;
      if (this.clock < 3 || this.left < 1800) { if (far < 10 || this.clock < 1.4) start(); return; }
      if (range && often((far > ARC.r ? 4 : 1) * (open > 2 ? 2.4 + skill * 1.5 : open > 1.5 ? 0.9 : 0.15))) { start(); return; }
      const mate = players[this.mateFor(p)];
      if (!mate) return;
      const better = this.room(mate) > 1.8 && toHoop(p.team, mate.x, mate.z) < far + (mate.bot ? 1 : 4);
      if (often(open < 1.3 ? (better ? 1.6 : 0.15) : better ? (mate.bot ? 0.7 : 1.1) : 0.02)) this.pass(p);
      return;
    }
    const high = this.own < 0 && ball.y > 2.5 && ball.y < 3.4 && ball.vy < 1 && Math.hypot(ball.x - p.x, ball.z - p.z) < 1.3;
    if (high && !(this.shot && !this.shot.touched) && often(4 + skill * 5)) jump();
    if (this.to === i || chasers.has(p)) { const t = clamp(ball.y / 6, 0.05, 0.4); to(ball.x + ball.vx * t, ball.z + ball.vz * t, 0.05); return; }
    const holder = players[this.own];
    const ours = (holder ? holder.team : this.give ?? this.turnOf) === p.team;
    const place = mates.indexOf(p);
    if (ours) {
      // To the wings, and from time to time a cut to the ring.
      const wing = place % 2 ? 1 : -1;
      const cut = Math.sin(this.time * 0.9 + place * 2.4) > 0.72;
      if (this.shot) { to(goal - s * 1.6, wing * 1.2, 0.4); return; }
      to(cut ? goal - s * 1.5 : goal - s * (5.2 + 1.4 * Math.sin(this.time * 0.5 + place)), cut ? wing * 1.2 : wing * (5.2 + Math.sin(this.time * 0.7 + place * 2)), 0.5);
      return;
    }
    // One rival for each: the nearest to the ball goes with who has it.
    const near = holder ? [...mates].sort((a, b) => away(a, holder) - away(b, holder))[0]! : null;
    const rest = rivals.filter((o) => o !== holder);
    const man = p === near ? holder! : rest[mates.filter((o) => o !== near).indexOf(p) % Math.max(1, rest.length)] ?? holder ?? rivals[0];
    if (!man) return;
    if (this.shot) { to(-goal + s * 1.5, clamp(man.z, -1.5, 1.5), 0.4); return; }
    // Between their rival and the ring they defend.
    const far = Math.hypot(-goal - man.x, man.z) || 1;
    const gap = man === holder ? Math.min(far * 0.5, 1.15 - skill * 0.35) : Math.min(far * 0.5, 2.7);
    to(man.x + ((-goal - man.x) / far) * gap + man.vx * 0.12, man.z - (man.z / far) * gap + man.vz * 0.12, 0.15);
    if (man === holder && away(man, p) < 2 && ((man.charge > 0.42 && often(0.4 + skill * 2)) || (man.rise > 0.15 && often(1.5 + skill * 5)))) jump();
  }

  step(): void {
    if (this.phase === 'over') return;
    this.time += STEP;
    if (this.phase === 'ready') {
      this.wait -= STEP;
      if (this.wait <= 0) { this.phase = 'play'; this.ball.vy = 6.6; this.ball.vx = (this.random() - 0.5) * 0.5; this.ball.vz = (this.random() - 0.5) * 0.5; }
      return;
    }
    if (this.phase === 'end') { this.wait -= STEP; if (this.wait <= 0) { this.phase = 'over'; return; } }
    else {
      this.left = Math.max(0, this.left - STEP_MS);
      // A shot in the air when the time ends still counts.
      if (this.left <= 0 && !(this.shot && !this.shot.touched)) {
        if (this.golden || this.score[0] !== this.score[1]) { this.finish(); return; }
        this.golden = true; this.left = EXTRA_MS; this.line(); this.phase = 'ready'; this.wait = 2;
        return;
      }
      const holder = this.players[this.own];
      if (holder) {
        this.clock -= STEP;
        if (this.clock <= 0 && holder.rise < 0) { this.call('clock', this.own); this.drop((1 - holder.team) as Team); }
      }
    }
    if (this.powers && this.phase === 'play') {
      this.powers.step(STEP, this.players);
      const holder = this.players[this.own];
      for (const [i, p] of this.players.entries()) if (p.bot && this.powers.wants(i, holder !== undefined && holder.team !== p.team)) this.power(i);
    }
    const rival = this.players[this.own];
    if (rival && this.phase === 'play') for (const [i, p] of this.players.entries()) if (p.bot && p.team !== rival.team && p.rest <= 0 && away(p, rival) < SLAP.reach && this.random() < (0.1 + this.skill * 0.3) * STEP) { this.slap(i); break; }
    this.move();
    this.roll();
  }
  private finish(): void { this.phase = 'end'; this.wait = 1.8; }
  /** The ball is for the other team. */
  private drop(team: Team): void {
    const p = this.players[this.own];
    if (p) { p.charge = -1; p.rise = -1; p.cool = 0.8; Object.assign(this.ball, { vx: 0, vz: 0, vy: 1 }); }
    this.own = this.to = -1; this.shot = null; this.give = team; this.giveFor = 4; this.clock = SHOT_CLOCK;
  }

  private move(): void {
    const { players, ball } = this;
    const chasers = new Set<Player>();
    if (this.own < 0 && this.to < 0) for (const team of [0, 1] as const) {
      if (this.give !== null && this.give !== team) continue;
      const near = players.filter((p) => p.team === team).sort((a, b) => away(a, ball) - away(b, ball))[0];
      if (near) chasers.add(near);
    }
    for (const [i, p] of players.entries()) {
      if (p.bot && this.phase === 'play') this.think(p, i, chasers); else if (p.bot) p.mx = p.mz = 0;
      const has = this.own === i;
      const ice = this.has(i, 'ice');
      if (ice) p.press = p.pass = 0;
      if (p.press > 0 && this.phase === 'play') {
        if (has) { if (p.charge < 0 && p.rise < 0) this.begin(p); }
        // Without the ball it jumps, unless a pass is on its way: then the bar starts on catching it.
        else if (this.to !== i && p.h === 0) { p.press = 0; p.vh = this.has(i, 'leap') ? GREAT_JUMP : JUMP; p.h = 0.001; }
      }
      if (p.charge >= 0) {
        if (!has) p.charge = -1;
        else { p.charge += STEP / CHARGE; p.h = 0.42 * clamp((p.charge - 0.3) / 0.4, 0, 1); if (p.charge > 1.15) this.release(i); }
      } else if (p.rise >= 0) this.goUp(p, i);
      else if (p.h > 0) { p.vh -= FALL * STEP; p.h += p.vh * STEP; if (p.h <= 0) { p.h = p.vh = 0; p.cool = Math.max(p.cool, 0.08); } }
      if (p.rise < 0) {
        const max = SPEED * (p.bot ? 0.8 + this.skill * 0.16 : 1) * (p.charge >= 0 ? 0.16 : has ? 0.9 : 1) * (ice ? 0 : this.has(i, 'fast') ? 1.35 : 1);
        // In the air there is nothing to push against.
        const k = 1 - Math.exp(-(p.h > 0 && p.charge < 0 ? 1.5 : 10) * STEP);
        p.vx += (p.mx * max - p.vx) * k; p.vz += (p.mz * max - p.vz) * k;
        p.x += p.vx * STEP; p.z += p.vz * STEP;
        const look = p.charge >= 0 ? Math.atan2(side(p.team) * HOOP.x - p.x, -p.z) : Math.hypot(p.mx, p.mz) > 0.15 ? Math.atan2(p.mx, p.mz) : has ? p.a : Math.atan2(ball.x - p.x, ball.z - p.z);
        if (!ice) p.a += turn(p.a, look) * (1 - Math.exp(-13 * STEP));
      }
      p.rest = Math.max(0, p.rest - STEP); p.cool = Math.max(0, p.cool - STEP); p.press = Math.max(0, p.press - STEP); p.pass = Math.max(0, p.pass - STEP);
    }
    for (const [i, a] of players.entries()) for (const b of players.slice(i + 1)) {
      const far = away(a, b) || 0.01;
      const over = PLAYER_R * 2 - far;
      if (over <= 0) continue;
      // Whoever goes up to the ring is not pushed.
      const [ka, kb] = a.rise >= 0 ? [0, 1] : b.rise >= 0 ? [1, 0] : [0.5, 0.5];
      const [ux, uz] = [(b.x - a.x) / far, (b.z - a.z) / far];
      a.x -= ux * over * ka; a.z -= uz * over * ka; b.x += ux * over * kb; b.z += uz * over * kb;
    }
    for (const p of players) { p.x = clamp(p.x, -COURT.x - 0.7, COURT.x + 0.7); p.z = clamp(p.z, -COURT.z - 0.6, COURT.z + 0.6); }
  }
  /** On the way to the ring with the ball in the hand. */
  private goUp(p: Player, i: number): void {
    if (this.own !== i) { p.rise = -1; return; }
    p.rise = Math.min(1, p.rise + STEP / RISE);
    const goal = side(p.team) * HOOP.x;
    const far = Math.hypot(goal - p.fromX, p.fromZ) || 1;
    // It ends with the ring within reach of the hand.
    const k = p.rise * Math.max(0, 1 - 0.72 / far);
    p.x = p.fromX + (goal - p.fromX) * k; p.z = p.fromZ * (1 - k); p.vx = p.vz = 0;
    p.h = 0.92 * Math.sin((p.rise * Math.PI) / 2);
    if (p.rise < 1) return;
    p.rise = -1; p.vh = 0;
    const wall = this.players.findIndex((o) => o.team !== p.team && o.h > 0.4 && away(o, p) < 1.35);
    if (wall >= 0 && !this.has(i, 'leap') && this.random() < 0.45) { this.stop(wall, p); return; }
    if (!p.dunk) { this.aim(p, i, 0.9 * (1 - this.crowd(p) * 0.4), GREEN); return; }
    this.throwTo(p, goal, HOOP.y, 0, 0.3);
    Object.assign(this.ball, { x: goal, z: 0, y: HOOP.y + 0.22, vx: 0, vz: 0, vy: -4 });
    this.shot = { by: i, worth: 2, sure: true, dunk: true, touched: false, tried: new Set() };
    this.to = -1;
  }
  /** A hand stops the shot of `p`. */
  private stop(who: number, p: Player): void {
    const { ball } = this;
    const o = this.players[who]!;
    if (this.own >= 0) Object.assign(ball, { x: p.x, z: p.z, y: HANDS + p.h });
    p.charge = -1; p.cool = 0.6;
    const a = Math.atan2(p.x - o.x, p.z - o.z) + (this.random() - 0.5) * 1.8;
    Object.assign(ball, { vx: Math.sin(a) * 5, vz: Math.cos(a) * 5, vy: 1.5 });
    this.own = this.to = -1; this.shot = null; this.thrown++;
    this.call('block', who);
  }

  private take(i: number): void {
    const p = this.players[i]!;
    const [before, thrower] = [this.players[this.own], this.players[this.thrower]];
    if (before) { before.cool = 0.7; before.charge = -1; }
    if ((before && before.team !== p.team) || (this.to >= 0 && thrower && thrower.team !== p.team)) this.call('steal', i);
    if (this.turnOf !== p.team) this.clock = SHOT_CLOCK;
    // After a basket there is time to leave.
    this.safe = this.give !== null ? 1.3 : 0.5;
    this.turnOf = p.team; this.own = i; this.to = this.thrower = -1; this.shot = null; this.give = null;
    p.grab = 0; p.think = 0.25 + this.random() * 0.4; p.pass = 0;
    if (p.down && !p.bot && p.h === 0) this.begin(p); else p.press = 0;
  }
  private roll(): void {
    const { ball, players } = this;
    this.safe = Math.max(0, this.safe - STEP);
    if (this.give !== null && (this.giveFor -= STEP) <= 0) this.give = null;
    const owner = players[this.own];
    if (owner) {
      if (this.phase === 'play' && owner.pass > 0 && owner.rise < 0) { this.pass(owner); return; }
      const up = owner.charge >= 0 || owner.rise >= 0;
      // It is bounced in front and to one side of the body.
      const [front, right] = up ? [0.25, 0] : [0.55, 0.34];
      const [sin, cos] = [Math.sin(owner.a), Math.cos(owner.a)];
      Object.assign(ball, { x: owner.x + sin * front + cos * right, z: owner.z + cos * front - sin * right, y: up ? HANDS + owner.h : 0.9 + owner.h, vx: owner.vx, vz: owner.vz, vy: 0 });
      if (!up && this.phase === 'play') this.steal(owner);
      return;
    }
    const before = { x: ball.x, y: ball.y, z: ball.z };
    ball.x += ball.vx * STEP; ball.z += ball.vz * STEP;
    ball.y += ball.vy * STEP - (GRAVITY * STEP * STEP) / 2; ball.vy -= GRAVITY * STEP;
    if (ball.y < BALL_R) {
      ball.y = BALL_R; ball.vy = ball.vy < -1 ? -ball.vy * 0.72 : 0; ball.vx *= 0.86; ball.vz *= 0.86;
      if (this.shot) this.shot.touched = true;
      this.to = -1;
    }
    if (ball.y < BALL_R + 0.02) { const slow = Math.exp(-0.9 * STEP); ball.vx *= slow; ball.vz *= slow; }
    if (Math.abs(ball.x) > COURT.fenceX - BALL_R) { ball.x = Math.sign(ball.x) * (COURT.fenceX - BALL_R); ball.vx *= -0.6; }
    if (Math.abs(ball.z) > COURT.fenceZ - BALL_R) { ball.z = Math.sign(ball.z) * (COURT.fenceZ - BALL_R); ball.vz *= -0.6; }
    this.iron(before);
    if (this.phase !== 'play') return;
    const { shot } = this;
    if (shot && !shot.touched) {
      const by = players[shot.by]!;
      if (ball.vy > -1 && !shot.dunk) for (const [i, o] of players.entries()) {
        if (o.team === by.team || o.h < 0.15 || shot.tried.has(i) || away(o, ball) > 0.9 || ball.y > HANDS + o.h + 0.2) continue;
        shot.tried.add(i);
        if (this.random() < 0.55) { this.stop(i, by); return; }
      }
      // Nobody can take it on its way.
      if (ball.vy > 0 || ball.y > 2.3) return;
    }
    let best = -1;
    let value = Infinity;
    for (const [i, p] of players.entries()) {
      if (p.cool > 0 || this.has(i, 'ice') || (this.give !== null && p.team !== this.give)) continue;
      const far = away(p, ball);
      if (far > (this.to === i ? 1.3 : REACH) || ball.y > HANDS + p.h + 0.1) continue;
      // A pass is quick: a rival in its way has one chance.
      if (this.to >= 0 && p.team !== players[this.to]!.team) { if (far > 0.8 || this.cut.has(i)) continue; this.cut.add(i); if (this.random() > 0.4) continue; }
      // In a fight for the ball, whoever jumped higher has it easier.
      const cost = far - p.h * 0.6;
      if (cost < value) { value = cost; best = i; }
    }
    if (best >= 0) this.take(best);
  }
  /** The rivals next to the ball try to take it. */
  private steal(owner: Player): void {
    for (const [i, o] of this.players.entries()) {
      if (o.team === owner.team) continue;
      if (this.safe > 0 || this.has(i, 'ice') || o.cool > 0 || o.h > 0 || away(o, this.ball) > 0.95) { o.grab = Math.max(0, o.grab - STEP * 2); continue; }
      o.grab += STEP * (o.bot ? 0.45 + this.skill * 0.7 : 1.3);
      if (o.grab < 0.55) continue;
      o.grab = 0;
      if (this.random() < 0.45) { this.take(i); return; }
      o.cool = 0.8;
    }
  }
  /** The rings, the boards, and the ball that goes in. */
  private iron(before: { x: number; y: number; z: number }): void {
    const { ball, shot } = this;
    const s = Math.sign(ball.x) || 1;
    const goal = s * HOOP.x;
    const flat = Math.hypot(ball.x - goal, ball.z);
    if (before.y >= HOOP.y && ball.y < HOOP.y && flat < HOOP.r - 0.04) { this.basket(s > 0 ? 0 : 1); return; }
    if (shot?.sure && !shot.touched) return;
    const hit = (nx: number, ny: number, nz: number, deep: number, back: number) => {
      ball.x += nx * deep; ball.y += ny * deep; ball.z += nz * deep;
      const v = ball.vx * nx + ball.vy * ny + ball.vz * nz;
      if (v < 0) { ball.vx -= nx * v * (1 + back); ball.vy -= ny * v * (1 + back); ball.vz -= nz * v * (1 + back); if (v < -0.8) this.rim++; }
      if (this.shot) this.shot.touched = true;
      this.clock = SHOT_CLOCK;
    };
    const wall = s * BOARD.x;
    if (Math.abs(ball.x - wall) < BALL_R + 0.03 && Math.abs(ball.z) < BOARD.half && ball.y > BOARD.low && ball.y < BOARD.high) { const n = Math.sign(before.x - wall) || -s; hit(n, 0, 0, BALL_R + 0.03 - Math.abs(ball.x - wall), 0.55); }
    // The nearest point of the ring. The bar that holds it to the board only touches from above.
    const d = Math.max(flat, 0.01);
    const [rx, rz] = [((ball.x - goal) / d) * HOOP.r, (ball.z / d) * HOOP.r];
    const [nx, ny, nz] = [ball.x - goal - rx, ball.y - HOOP.y, ball.z - rz];
    const far = Math.hypot(nx, ny, nz) || 0.01;
    if (far < BALL_R + 0.025) hit(nx / far, ny / far, nz / far, BALL_R + 0.025 - far, 0.5 + this.random() * 0.15);
  }
  private basket(team: Team): void {
    const { ball, shot } = this;
    const by = shot && this.players[shot.by]!.team === team ? shot.by : -1;
    const worth = by >= 0 ? shot!.worth : 2;
    Object.assign(ball, { vx: ball.vx * 0.12, vz: ball.vz * 0.12, vy: -2.6 });
    this.shot = null; this.to = -1;
    if (this.phase !== 'play') return;
    this.score[team] += worth;
    if (by >= 0) this.points[by]! += worth;
    this.call(shot?.dunk ? 'dunk' : worth === 3 ? 'three' : 'two', by);
    this.give = (1 - team) as Team; this.giveFor = 5; this.turnOf = this.give; this.clock = SHOT_CLOCK;
    if (this.golden || this.left <= 0) { if (this.score[0] !== this.score[1]) this.finish(); }
  }

  view(seat: number): BasketView {
    const { ball } = this;
    const moveOf = (p: Player): Move => (p.charge >= 0 ? 1 : p.rise >= 0 ? 2 : p.h > 0 ? 3 : 0);
    return {
      me: seat, nicks: this.nicks, team: this.players.map((p) => p.team), p: this.players.map((p) => [round(p.x), round(p.z), round(p.a), round(Math.hypot(p.vx, p.vz)), round(p.h), moveOf(p)]),
      ball: [round(ball.x), round(ball.z), round(ball.y)], own: this.own, charge: round(this.players[seat]?.charge ?? -1), score: [...this.score], leftMs: Math.ceil(this.left / 1000) * 1000, phase: this.phase, golden: this.golden,
      clock: Math.max(0, Math.ceil(this.clock)), call: this.last, thrown: this.thrown, rim: this.rim, slap: this.slapped, powers: this.powers?.view(seat) ?? null,
    };
  }
  results() {
    if (this.phase !== 'over') return null;
    const [a, b] = this.score;
    return this.nicks.map((_, seat) => {
      const { team } = this.players[seat]!;
      const score = this.points[seat]!;
      return { seat, place: a === b || (a > b) === (team === 0) ? 1 : 2, note: `${team === 0 ? 'Verde' : 'Rojo'} · ${score === 1 ? '1 punto' : `${score} puntos`}`, score };
    });
  }
}

export const basket: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 2,
  max: (o) => Number(o.size) * (o.sides === 'juntas' ? 1 : 2),
  // Together, the other team is the computer.
  seats: (o, people) => (o.bots === 'si' || o.sides === 'juntas' ? Number(o.size) * 2 : people),
  place: (o) => `Partido ${o.size} contra ${o.size}`,
  create: (nicks, people, o, skill = 0.5) => new Basketball(nicks, people, o.sides === 'juntas', Number(o.minutes) * 60_000, skill, Math.random, o.powers !== 'no'),
};
