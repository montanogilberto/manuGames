import type { EffectId } from '../../shared/arcade/effects.ts';
import { aim, bar, boot, fly, net, post, rollOn, spinning, strike, underFor, type Soil } from '../../shared/arcade/ball.ts';
import { AREA, BALL_R, FIELD, inPuddle, offsideLine, PLAYER_R, SEND_EVERY, soilAt, STEP, TALL, type Call, type GolView } from '../../shared/arcade/gol.ts';
import { run } from '../../shared/arcade/legs.ts';
import { behind, BEHIND, judge, offside, type Foul } from './golLaw.ts';
import { chance, crossing, meeting, open, space } from './golMind.ts';
import { Powers } from './powers.ts';
import type { Kind, Match } from './rooms.ts';

const STEP_MS = STEP * 1000;
const SPEED = 8.6;
/** Distance to the ball at which a player takes it. */
const REACH = 1.35;
/** A button pressed just before reaching the ball still counts. */
const EARLY = 0.25;
const EXTRA_MS = 60_000;
/** Slides: seconds, meters per second at the start and at the end, how near the rival has to be, and seconds until the next one. */
const SLIDE = { long: 0.45, v: 14, end: 8, reach: 1.75, rest: 2.2 };
/** Meters per second of a quick shot, of one loaded to the end, and of one with the cannon. */
const [KICK, LOADED, CANNON] = [26, 30, 38];
/** Seconds that a button has to be down to load a shot to the end, and to make a pass go high. */
const [LOAD, HIGH] = [0.7, 0.22];
/** The fastest ball that is controlled with a touch, and by whoever expects it or slides for it. A faster one bounces off the body. */
const [TAME, READY] = [16, 27];
/** With rain: what boots hold on wet grass and in a puddle, how fast they go in the water, and how much longer a slide is. */
const RAIN = { grip: 0.66, deep: 0.55, slow: 0.82, slide: 1.35 };
/** The referee. Seconds: between a foul and the whistle, for the advantage; to show what was called; to take a kick; sent off. Then the meters that rivals keep, the fouls that get a yellow card, and what whoever is sent off is moved to. */
const LAW = { wait: 1.1, show: 1.9, kick: 6, out: 15, wall: 4, many: 4, away: 200 };
export type Referee = 'no' | 'faltas' | 'todo';
/** Super pass: meters per second, and seconds of speed for whoever gets it. */
const GUIDED = { v: 27, fast: 2 };
/** The keeper: meters per second of a dive, seconds in the air and on the ground, and how far the hands reach, standing and diving. */
const DIVE = { v: 7.2, air: 0.42, down: 0.45, stand: 0.98, reach: 1.4 };

type Team = 0 | 1;
interface Player { x: number; z: number; vx: number; vz: number; a: number; team: Team; keeper: boolean; bot: boolean; /** Where the stick points. */ mx: number; mz: number; shoot: number; pass: number; /** Seconds until it may touch the ball again. */ cool: number; /** The computer thinks for this long before doing something with the ball. */ think: number; /** Seconds left of sliding, of being on the ground, and until it may slide again. */ slide: number; trip: number; rest: number;
  /** Running straight, for the sprint. */ stride: number; /** Which button is down, and for how long. */ held: 0 | 1 | 2; charge: number; /** From 0 to 1, between one touch of the ball and the next. */ touch: number;
  /** Where the computer goes when it has not got the ball, and seconds until it thinks about it again. */ goX: number; goZ: number; idea: number;
  /** Keepers: seconds left of the dive, its way (-1 or 1 along Z), of being down after it, and until it understands a shot; and how wrong it reads it, in meters. */ dive: number; way: number; down: number; react: number; wrong: number;
  /** Seconds left of being sent off, and the fouls and yellow cards so far. */ out: number; fouls: number; yellow: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 100) / 100;
const turn = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const side = (team: Team) => (team === 0 ? 1 : -1);

export class Football implements Match {
  private readonly nicks: string[];
  private readonly seats: number;
  private readonly random: () => number;
  /** Speed of the computer's players, 1 being that of people. */
  private readonly pace: number;
  private readonly skill: number;
  private readonly rain: boolean;
  private readonly ground: (x: number, z: number) => Soil;
  /** Seconds that a slide lasts. */
  private readonly sliding: number;
  readonly players: Player[];
  readonly ball = { x: 0, z: 0, y: BALL_R, vx: 0, vz: 0, vy: 0, wx: 0, wy: 0, wz: 0 };
  private own = -1;
  /** The one who has just taken the ball cannot lose it at once. */
  private safe = 0;
  private toucher = -1;
  private score: [number, number] = [0, 0];
  private goals: number[];
  private left: number;
  private phase: GolView['phase'] = 'ready';
  private wait = 3;
  private golden = false;
  private scorer = -1;
  private kicks = 0;
  readonly powers: Powers | null;
  /** The ball comes from a cannon: only a keeper can stand in its way. */
  private hot = false;
  /** Who the last pass is for, or -1; and whether it is a super one, which goes after them. */
  private to = -1;
  private guided = false;
  /** How open a rival is and who takes care of them, worked out once per step. */
  private marks = new Map<Player, Player>();
  private readonly referee: Referee;
  /** A foul that waits for the whistle: if its team keeps the ball, play goes on. */
  private foul: (Foul & { left: number }) | null = null;
  private call: Call | null = null;
  private advantage = 0;
  /** Who was offside when the ball was played. */
  private ahead: number[] = [];
  /** Seconds in which a penalty is in the air, and the clock waits for it. */
  private flight = 0;
  constructor(nicks: string[], people: number, together: boolean, ms: number, random: () => number = Math.random, skill = 0.5, powers = false, rain = false, referee: Referee = 'no') {
    this.referee = referee;
    this.rain = rain; this.ground = (x, z) => soilAt(x, z, rain); this.sliding = SLIDE.long * (rain ? RAIN.slide : 1);
    this.powers = powers ? new Powers(['rayo', 'hielo', 'canon', ...(nicks.length > 2 ? ['pase' as const] : [])], nicks.length, { x: FIELD.x - 5, z: FIELD.z - 2.5, reach: 1.5 }, random) : null;
    this.skill = skill;
    this.pace = 0.86 + (skill - 0.5) * 0.2;
    this.nicks = nicks; this.seats = nicks.length; this.left = ms; this.random = random;
    const half = Math.ceil(nicks.length / 2);
    const make = (team: Team, bot: boolean, keeper = false): Player => ({ x: 0, z: 0, vx: 0, vz: 0, a: 0, team, keeper, bot, mx: 0, mz: 0, shoot: 0, pass: 0, cool: 0, think: 0, slide: 0, trip: 0, rest: 0, stride: 0, held: 0, charge: 0, touch: 0, goX: 0, goZ: 0, idea: 0, dive: 0, way: 1, down: 0, react: 0, wrong: 0, out: 0, fouls: 0, yellow: 0 });
    this.players = nicks.map((_, i) => make((together ? (i < half ? 0 : 1) : i % 2) as Team, i >= people));
    this.players.push(make(0, true, true), make(1, true, true));
    this.goals = nicks.map(() => 0);
    this.line();
  }
  /** Everyone to their place. */
  private line(kickoff: Team | null = null): void {
    const placed = [0, 0];
    for (const p of this.players) {
      const s = side(p.team);
      Object.assign(p, { vx: 0, vz: 0, shoot: 0, pass: 0, cool: 0, slide: 0, trip: 0, stride: 0, charge: 0, touch: 0, idea: 0, dive: 0, down: 0, react: 0, a: Math.atan2(s, 0) });
      if (p.out > 0) continue;
      if (p.keeper) { p.x = -s * (FIELD.x - 1); p.z = 0; continue; }
      const n = placed[p.team]!++;
      p.x = -s * (n === 0 ? (kickoff === p.team ? 2 : 5) : 9.5);
      p.z = n === 0 ? 0 : n === 1 ? -5 : 5;
    }
    Object.assign(this.ball, { x: 0, z: 0, y: BALL_R, vx: 0, vz: 0, vy: 0, wx: 0, wy: 0, wz: 0 });
    this.own = -1; this.safe = 0; this.hot = false; this.to = -1; this.guided = false;
    this.foul = null; this.call = null; this.ahead = [];
  }

  act(seat: number, { x, z, shoot, pass, hold, power, attack }: Record<string, unknown>): void {
    const p = this.players[seat]!;
    if (p.bot || typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = Math.max(1, Math.hypot(x, z));
    p.mx = x / size; p.mz = z / size;
    p.held = hold === 1 || hold === 2 ? hold : 0;
    if (shoot === true) { p.shoot = EARLY; p.pass = 0; p.charge = 0; }
    if (pass === true) { p.pass = EARLY; p.shoot = 0; p.charge = 0; }
    if (power === true && this.phase === 'play' && p.out <= 0) this.power(seat);
    if (attack === true) this.sweep(seat);
  }
  gift(seat: number, skins: readonly EffectId[]): void { this.powers?.gift(seat, skins); }
  /** Slides forward, or toward the rival with the ball when they are near and in front. */
  private sweep(i: number): void {
    const p = this.players[i]!;
    if (this.phase !== 'play' || p.out > 0 || p.rest > 0 || p.trip > 0 || this.own === i || this.frozen(i)) return;
    const o = this.players[this.own];
    if (o && o.team !== p.team && Math.hypot(o.x - p.x, o.z - p.z) < 5) { const a = Math.atan2(o.x - p.x, o.z - p.z); if (Math.abs(turn(p.a, a)) < 1.3) p.a = a; }
    p.slide = this.sliding; p.rest = SLIDE.rest;
  }
  private power(i: number): void {
    const frozen = this.powers?.use(i, this.players) ?? -1;
    if (frozen < 0) return;
    const p = this.players[frozen]!;
    p.shoot = p.pass = 0;
    // Whoever is frozen lets go of the ball.
    if (this.own === frozen) { this.own = -1; p.cool = 0.5; }
  }
  private frozen(i: number): boolean { return (this.powers?.seats[i]?.ice ?? 0) > 0; }
  cover(seat: number, on: boolean): void { const p = this.players[seat]!; p.bot = on; p.mx = p.mz = 0; p.held = 0; p.charge = 0; }

  /** The boot meets the ball. `up` is how fast it leaves the grass, and `curl` from -1 to 1 how much it is hit to one side. */
  private kick(p: Player, tx: number, tz: number, speed: number, up: number, curl = 0): void {
    const { ball } = this;
    const far = Math.hypot(tx - ball.x, tz - ball.z) || 1;
    boot(ball, BALL_R, { x: (tx - ball.x) / far, z: (tz - ball.z) / far, speed, under: underFor(up, speed), side: curl });
    if (curl) aim(ball, BALL_R, Math.min(16, Math.max(3, FIELD.x - ball.x * side(p.team))), STEP, this.ground);
    p.a = Math.atan2(tx - p.x, tz - p.z);
    this.hot = false; this.guided = false; this.to = -1;
    p.cool = 0.35; p.shoot = 0; p.pass = 0; p.charge = 0; p.touch = 0;
    this.toucher = this.players.indexOf(p);
    this.ahead = this.referee === 'todo' ? offside(this.players, this.toucher, ball.x) : [];
    this.own = -1;
    this.kicks++;
    this.alert();
  }
  /** The ball has changed its way: the keepers need a moment to read it, and do not read it perfectly. */
  private alert(): void {
    for (const k of this.players) {
      if (!k.keeper) continue;
      // Sometimes it does not see it leave, or it was leaning to the other side.
      const late = this.random() < 0.5 - this.skill * 0.22 ? 0.06 + this.random() * 0.26 : 0;
      k.react = 0.2 - this.skill * 0.06 + this.random() * 0.06 + late;
      k.wrong = (this.random() + this.random() - 1) * (1.9 - this.skill * 0.7);
    }
  }
  /** From 0 to 1: how far this player is from hitting it well. Turned away, running at full speed or with a rival on top, it goes worse. */
  private strain(p: Player, a: number): number {
    const near = this.players.reduce((m, o) => (o.team === p.team || o.trip > 0 ? m : Math.min(m, Math.hypot(o.x - p.x, o.z - p.z))), 9);
    return clamp(Math.abs(turn(p.a, a)) * 0.35 + (Math.hypot(p.vx, p.vz) / SPEED) * 0.2 + clamp((2.6 - near) / 2, 0, 1) * 0.3, 0, 1);
  }
  private shoot(p: Player): void {
    const goal = side(p.team) * FIELD.x;
    const own = this.powers?.seats[this.own];
    const cannon = own !== undefined && own.shot > 0;
    const load = clamp(p.charge / LOAD, 0, 1);
    // Near enough to where the player looks, it goes to the corner that the keeper leaves free and with fewer legs on the way.
    const keeper = this.players.find((o) => o.keeper && o.team !== p.team)!;
    const rivals = this.rivals(p);
    const worth = (z: number) => open(this.ball, { x: goal, z }, 24, rivals) * 1.5 + Math.min(3, Math.abs(z - keeper.z)) * 0.3;
    const post = FIELD.goal * 0.83;
    // In a penalty the stick says the side.
    const penalty = this.phase === 'set' && this.call?.kind === 'penal';
    const corner = penalty ? (Math.abs(p.mz) > 0.3 ? Math.sign(p.mz) : this.random() < 0.5 ? 1 : -1) * post : worth(post) > worth(-post) ? post : -post;
    const want = Math.atan2(goal - this.ball.x, corner - this.ball.z);
    const off = turn(p.a, want);
    const strain = this.strain(p, want);
    const wide = (this.random() + this.random() - 1) * (0.05 + strain * 0.13 + load * 0.035 + (p.bot ? 0.07 + (1 - this.skill) * 0.13 : 0));
    const a = (Math.abs(off) < 0.95 ? p.a + off * 0.94 : p.a) + wide;
    const speed = cannon ? CANNON : (KICK + (LOADED - KICK) * load) * (1 - strain * 0.14);
    // Loaded, it looks for the top of the goal; hurried, it can go over the bar.
    const time = Math.min(1, Math.hypot(goal - this.ball.x, corner - this.ball.z) / speed);
    const high = 0.45 + load * 0.75 + this.random() * 0.95 + strain * this.random() * 0.7;
    const up = clamp((high - this.ball.y) / Math.max(time, 0.12) + 7.5 * time, 0.6, 9);
    this.kick(p, this.ball.x + Math.sin(a) * 10, this.ball.z + Math.cos(a) * 10, speed, up, clamp(((p.vx * Math.cos(a) - p.vz * Math.sin(a)) / SPEED) * 0.95, -0.95, 0.95));
    if (cannon) { own.shot = 0; this.hot = true; }
    if (penalty) this.guess(keeper);
  }
  /** In a penalty there is no time to read the shot: the keeper chooses a side and throws itself. */
  private guess(k: Player): void {
    const { ball } = this;
    const cross = crossing(ball, k.x, 1, this.ground);
    if (!cross || Math.abs(cross.z) > FIELD.goal + 0.6) return;
    const need = cross.z - k.z;
    const right = this.random() < 0.34 + this.skill * 0.12;
    k.dive = Math.max(DIVE.air, cross.t + 0.1); k.way = Math.sign(need || 1) * (right ? 1 : -1);
    k.vx = 0; k.vz = right ? clamp(need * 0.8 + k.wrong * 0.4, -3, 3) / Math.max(cross.t, 0.12) : k.way * DIVE.v;
    // Right or not, it does not leave the goal behind.
    k.vz = clamp(k.vz, (-FIELD.goal - k.z) / k.dive, (FIELD.goal - k.z) / k.dive);
  }
  private rivals(p: Player): Player[] { return this.players.filter((o) => o.team !== p.team && !o.keeper && o.trip <= 0 && o.out <= 0); }
  private mateFor(p: Player): { mate: Player; value: number } | null {
    let best: { mate: Player; value: number } | null = null;
    const rivals = this.rivals(p);
    const late = p.bot && this.referee === 'todo' ? offside(this.players, this.players.indexOf(p), this.ball.x) : [];
    for (const [i, o] of this.players.entries()) {
      if (o === p || o.team !== p.team || o.keeper || o.trip > 0 || o.out > 0 || late.includes(i)) continue;
      const far = Math.hypot(o.x - p.x, o.z - p.z);
      const off = Math.abs(turn(p.a, Math.atan2(o.x - p.x, o.z - p.z)));
      const free = Math.min(5, ...rivals.map((r) => Math.hypot(r.x - o.x, r.z - o.z))) / 5;
      const way = open(p, o, 17, rivals);
      // A person says who with the stick; the computer looks for the best placed one.
      const value = p.bot ? way * 0.45 + free * 0.2 + chance(o, side(p.team), rivals) * 0.6 + side(p.team) * (o.x - p.x) * 0.012 - Math.max(0, far - 15) * 0.02 - (far < 3 ? 0.3 : 0) : 1 - off * 0.8 + way * 0.25 + free * 0.1 - far * 0.012;
      if (!best || value > best.value) best = { mate: o, value };
    }
    return best;
  }
  private pass(p: Player): void {
    const mate = this.mateFor(p)?.mate;
    const own = this.powers?.seats[this.own];
    if (!mate) { this.kick(p, this.ball.x + Math.sin(p.a) * 10, this.ball.z + Math.cos(p.a) * 10, 15, 1); return; }
    if (own && own.pass > 0) {
      this.kick(p, mate.x, mate.z, GUIDED.v, 3.2, 0);
      own.pass = 0; this.guided = true; this.to = this.players.indexOf(mate);
      return;
    }
    const high = p.charge >= HIGH || (p.bot && open(p, mate, 17, this.rivals(p)) < 0.25);
    // To where the mate will be, not to where they are.
    let [x, z, speed] = [mate.x, mate.z, 14];
    for (let n = 0; n < 2; n++) {
      const far = Math.hypot(x - this.ball.x, z - this.ball.z);
      speed = high ? clamp(Math.sqrt(far * 21), 11, 21) : 10.5 + far * 0.72;
      const time = Math.min(1.2, far / (speed * 0.8));
      x = clamp(mate.x + mate.vx * time * 0.85, -FIELD.x + 1, FIELD.x - 1); z = clamp(mate.z + mate.vz * time * 0.85, -FIELD.z + 1, FIELD.z - 1);
    }
    const strain = this.strain(p, Math.atan2(x - p.x, z - p.z));
    const far = Math.hypot(x - this.ball.x, z - this.ball.z);
    const miss = (this.random() + this.random() - 1) * far * (0.03 + strain * 0.12 + (p.bot ? (1 - this.skill) * 0.06 : 0));
    const a = Math.atan2(x - this.ball.x, z - this.ball.z);
    this.kick(p, x + Math.cos(a) * miss, z - Math.sin(a) * miss, speed, high ? clamp((far / speed) * 9.5, 4, 11) : 0.5);
    this.to = this.players.indexOf(mate);
  }

  /** The computer's keeper. It stands between the ball and the goal, comes out to make the goal smaller, reads each shot after a moment, and dives if running is not enough. */
  private guard(p: Player, i: number): void {
    const { ball, players } = this;
    const s = side(p.team);
    const line = -s * FIELD.x;
    if (this.own === i) { p.mx = p.mz = 0; p.think -= STEP; if (p.think <= 0) this.pass(p); return; }
    if (p.dive > 0 || p.down > 0) { p.mx = p.mz = 0; return; }
    const to = (x: number, z: number, near: number) => { const [dx, dz] = [x - p.x, z - p.z]; const far = Math.hypot(dx, dz); const k = far < near ? 0 : Math.min(1, far * 1.6) / far; p.mx = dx * k; p.mz = dz * k; };
    const speed = Math.hypot(ball.vx, ball.vz);
    if (this.own < 0 && !this.guided) {
      if (p.react <= 0 && speed > 9) {
        const cross = crossing(ball, p.x, 0.9, this.ground);
        if (cross && Math.abs(cross.z) < FIELD.goal + 1.1 && cross.y < TALL + 0.5) {
          const need = cross.z + p.wrong - p.z;
          // It waits for the last moment: who dives early leaves the goal open.
          if (Math.abs(need) > DIVE.stand * 0.75 && Math.abs(need) > SPEED * 0.6 * cross.t && cross.t < 0.4) { p.dive = DIVE.air; p.way = Math.sign(need); p.vz = clamp(need / Math.max(cross.t, 0.14), -DIVE.v, DIVE.v); p.vx = s * 0.8; p.mx = p.mz = 0; return; }
          to(p.x, cross.z + p.wrong, 0.08); return;
        }
      }
      // A loose ball in its area: it goes for it if it gets there first.
      if (Math.abs(ball.x - line) < 6.5 && Math.abs(ball.z) < 6 && speed < 12) {
        const mine = meeting(p, ball, SPEED * 0.72, this.ground);
        if (players.every((o) => o.team === p.team || meeting(o, ball, SPEED, this.ground).t > mine.t - 0.1)) { to(mine.x, mine.z, 0.05); return; }
      }
    }
    const [bx, bz] = [ball.x - line, ball.z];
    const far = Math.hypot(bx, bz) || 1;
    const holder = players[this.own];
    const alone = holder !== undefined && holder.team !== p.team && far < 10 && !players.some((o) => o.team === p.team && !o.keeper && Math.abs(o.x - line) < Math.abs(holder.x - line) && Math.hypot(o.x - holder.x, o.z - holder.z) < 5);
    const out = alone ? clamp(far * 0.38, 1.2, 3.8) : clamp(1 + (far - 6) * 0.06, 1, 2.2);
    to(line + (bx / far) * out, clamp((bz / far) * out * 1.15, -FIELD.goal * 0.8, FIELD.goal * 0.8), 0.12);
  }
  /** The ball reaches the hands: it is held, or pushed away from the goal. */
  private save(p: Player, i: number): void {
    const { ball } = this;
    const speed = Math.hypot(ball.vx, ball.vz, ball.vy);
    const diving = p.dive > 0;
    // At the tip of the fingers, a hard one can go on its way.
    const tip = clamp((Math.abs(ball.z - p.z) - 0.75) / 0.7, 0, 1);
    if (!this.hot && this.random() < tip * clamp((speed - 12) / 22, 0, 0.75)) { ball.vx *= 0.9; ball.vz += (this.random() - 0.5) * 2; p.cool = 0.4; this.kicks++; return; }
    if (this.hot && this.random() < 0.5) {
      // A cannon goes through the gloves, with less strength, and takes the keeper with it.
      ball.vx *= 0.8; ball.vz *= 0.8; rollOn(ball, BALL_R);
      p.cool = 0.6; p.down = 0.7; p.dive = 0; p.vx = -side(p.team) * 5; this.hot = false; this.kicks++;
      return;
    }
    if (!this.hot && this.random() > (speed - 13) / 16 + (diving ? 0.25 : 0) + (this.rain ? 0.15 : 0)) { this.take(i); return; }
    // Wide of the goal, to the side where it was going, so that nobody finds it in front.
    const way = Math.sign(ball.z - p.z || p.way) * (Math.abs(ball.z) > 1 && Math.sign(ball.z) !== Math.sign(ball.z - p.z) ? -1 : 1);
    ball.vx = side(p.team) * speed * (0.2 + this.random() * 0.15); ball.vz = way * speed * (0.3 + this.random() * 0.2); ball.vy = 3 + this.random() * 2; rollOn(ball, BALL_R);
    p.cool = 0.45; this.toucher = i; this.hot = false; this.kicks++;
  }

  private think(p: Player, i: number, chasers: Map<Player, { x: number; z: number }>): void {
    if (p.keeper) { this.guard(p, i); return; }
    const { ball, players } = this;
    const s = side(p.team);
    const to = (x: number, z: number, near = 0.3) => { const [dx, dz] = [x - p.x, z - p.z]; const far = Math.hypot(dx, dz); const k = far < near ? 0 : Math.min(1, far) / far; p.mx = dx * k; p.mz = dz * k; };
    if (this.own === i) {
      const goal = s * FIELD.x;
      const rivals = this.rivals(p);
      const near = rivals.reduce<{ o: Player; d: number } | null>((m, o) => { const d = Math.hypot(o.x - p.x, o.z - p.z); return !m || d < m.d ? { o, d } : m; }, null);
      // Goes around who is in front, by the side with more room.
      const dodge = near && near.d < 4.5 && (near.o.x - p.x) * s > -0.5 ? (Math.abs(p.z - near.o.z) < 0.6 ? (p.z > 0 ? -1 : 1) : Math.sign(p.z - near.o.z)) * (5 - near.d) * 1.3 : 0;
      const ahead = p.x + s * 5;
      to(Math.abs(ahead) > Math.abs(goal) - 2 && ahead * s > 0 ? goal - s * 2.5 : ahead, clamp(p.z * 0.72 + dodge, -FIELD.z + 2, FIELD.z - 2));
      p.think -= STEP;
      if (p.think > 0) return;
      p.think = 0.12 + (1 - this.skill) * 0.12;
      // Shoot, pass or go on: whatever seems best, and it does not always see it right.
      const doubt = () => (this.random() - 0.5) * (0.42 - this.skill * 0.3);
      const powers = this.powers?.seats[i];
      const shot = chance(ball, s, rivals) * 1.25 + (powers && powers.shot > 0 ? 0.25 : 0) + doubt();
      const mate = this.mateFor(p);
      const crowded = near ? clamp((3.2 - near.d) / 2.2, 0, 1) : 0;
      const given = mate ? mate.value - 0.3 + crowded * 0.3 + (powers && powers.pass > 0 ? 0.3 : 0) + doubt() * 0.6 : -1;
      const keep = 0.66 - crowded * 0.12;
      if (shot > keep && shot >= given) { p.a += clamp(turn(p.a, Math.atan2(goal - p.x, -p.z)), -0.7, 0.7); p.charge = this.random() * LOAD * 0.8; this.shoot(p); }
      else if (given > keep) this.pass(p);
      return;
    }
    const chase = chasers.get(p);
    if (chase) { to(chase.x, chase.z, 0.05); return; }
    p.idea -= STEP;
    if (p.idea <= 0) {
      p.idea = 0.22 + this.random() * 0.12;
      const mates = players.filter((o) => o.team === p.team && !o.keeper && o.out <= 0);
      const holder = players[this.own] ?? players[this.toucher];
      const wing = mates.indexOf(p) % 2 ? 1 : -1;
      if (holder?.team === p.team) {
        // One goes forward and the other stays near, to have somewhere to pass; each on its side.
        const deep = mates.filter((o) => o !== p && o !== holder && o.x * s > p.x * s).length === 0;
        const home = { x: clamp(ball.x + s * (deep ? 7 : 1.5), -FIELD.x + 3, FIELD.x - 4), z: clamp(wing * 5 - ball.z * 0.2, -FIELD.z + 2, FIELD.z - 2) };
        const spot = space(p, home, ball, s, this.rivals(p), mates.filter((o) => o !== p));
        p.goX = spot.x; p.goZ = spot.z;
        // It waits level with the last defender.
        if (this.referee === 'todo') p.goX = s * Math.min(p.goX * s, offsideLine(players.map((o) => (o.out > 0 ? null : o)), p.team, ball.x) * s - 0.3);
      } else {
        const mark = this.marks.get(p);
        const goal = -s * FIELD.x;
        // Between the rival and the goal, a little toward the ball; with nobody to mark, it closes the way to the goal.
        if (mark) { const [gx, gz] = [goal - mark.x, -mark.z]; const l = Math.hypot(gx, gz) || 1; const [ox, oz] = [ball.x - mark.x, ball.z - mark.z]; const m = Math.hypot(ox, oz) || 1; p.goX = mark.x + (gx / l) * 1.5 + (ox / m) * 1.1; p.goZ = mark.z + (gz / l) * 1.5 + (oz / m) * 1.1; }
        else { p.goX = goal + (ball.x - goal) * 0.5; p.goZ = ball.z * 0.5; }
      }
      p.goX = clamp(p.goX, -FIELD.x + 1.5, FIELD.x - 1.5); p.goZ = clamp(p.goZ, -FIELD.z + 1.2, FIELD.z - 1.2);
    }
    to(p.goX, p.goZ, 0.5);
  }
  /** Who goes for the ball in each team and to where, and who takes care of each rival. */
  private plan(): Map<Player, { x: number; z: number }> {
    const { players, ball } = this;
    const chasers = new Map<Player, { x: number; z: number }>();
    const holder = players[this.own];
    this.marks.clear();
    for (const team of [0, 1] as const) {
      const s = side(team);
      const mine = players.filter((p) => p.team === team && !p.keeper && p.out <= 0);
      if (holder?.team === team) continue;
      let ways: { p: Player; x: number; z: number; t: number }[];
      if (holder) {
        // In front of whoever has it, on the way to the goal, and from there to the ball.
        const [gx, gz] = [-s * FIELD.x - ball.x, -ball.z];
        const l = Math.hypot(gx, gz) || 1;
        ways = mine.map((p) => { const d = Math.hypot(p.x - ball.x, p.z - ball.z); const k = clamp((d - 1.5) * 0.45, 0, 2.2); const late = (p.x - ball.x) * -s < 0 ? 1 : 0; return { p, x: ball.x + ball.vx * 0.2 + (gx / l) * k, z: ball.z + ball.vz * 0.2 + (gz / l) * k, t: d + late * 1.5 }; });
      } else {
        ways = mine.map((p) => ({ p, ...meeting(p, ball, SPEED * (p.bot ? this.pace : 1), this.ground) }));
        for (const w of ways) if (players[this.to] === w.p) w.t -= 1;
      }
      ways.sort((a, b) => a.t - b.t);
      const first = ways[0];
      if (!first) continue;
      chasers.set(first.p, first);
      // A person who is nearer but does not go for it does not leave the ball alone.
      const { p } = first;
      if (!p.bot && p.mx * (first.x - p.x) + p.mz * (first.z - p.z) <= 0.1) { const next = ways.find((w) => w.p.bot); if (next) chasers.set(next.p, next); }
      const danger = players.filter((o) => o.team !== team && !o.keeper && o.out <= 0 && o !== holder).sort((a, b) => (a.x - b.x) * s);
      for (const o of danger) {
        const by = mine.filter((q) => q.bot && !chasers.has(q) && !this.marks.has(q)).sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0];
        if (by) this.marks.set(by, o);
      }
    }
    return chasers;
  }

  step(): void {
    if (this.phase === 'over') return;
    if (this.phase === 'ready') { this.wait -= STEP; if (this.wait <= 0) this.phase = 'play'; return; }
    if (this.phase === 'goal') {
      this.wait -= STEP;
      if (this.wait <= 0) {
        if (this.golden || this.left <= 0) { this.phase = 'over'; return; }
        this.line((1 - this.lastTeam) as Team); this.phase = 'ready'; this.wait = 1.2;
        return;
      }
    } else if (this.phase === 'foul') {
      this.wait -= STEP;
      if (this.wait <= 0) this.place();
    } else if (this.phase === 'set') this.set();
    else {
      for (const p of this.players) if (p.out > 0) this.sit(p);
      if (this.flight > 0) this.flight -= STEP; else this.left -= STEP_MS;
      if (this.left <= 0) {
        if (this.golden || this.score[0] !== this.score[1]) { this.left = 0; this.phase = 'over'; return; }
        this.golden = true; this.left = EXTRA_MS;
      }
    }
    if (this.powers && this.phase === 'play') {
      this.powers.step(STEP, this.players);
      const holder = this.players[this.own];
      for (let i = 0; i < this.seats; i++) { const p = this.players[i]!; if (p.bot && this.powers.wants(i, holder !== undefined && holder.team !== p.team)) this.power(i); }
    }
    const rival = this.players[this.own];
    if (rival && !rival.keeper && this.phase === 'play') for (let i = 0; i < this.seats; i++) { const p = this.players[i]!; if (p.bot && p.team !== rival.team && p.rest <= 0 && Math.hypot(rival.x - p.x, rival.z - p.z) < 3 && this.random() < 0.005 && this.fair(p, rival)) this.sweep(i); }
    this.move();
    this.roll();
    if (this.foul && this.phase === 'play') this.wonder(this.foul);
  }

  /** The computer knows the rules, and sometimes forgets them. */
  private fair(p: Player, rival: Player): boolean { return this.referee === 'no' || behind(p, rival) < BEHIND.foul - 0.7 || this.random() < 0.16 - this.skill * 0.1; }
  /** A slide that runs into a rival who has not got the ball. */
  private crash(p: Player, i: number): void {
    for (const [j, o] of this.players.entries()) {
      if (o.team === p.team || o.keeper || o.out > 0 || o.trip > 0 || j === this.own || this.powers?.safe(j) || Math.hypot(o.x - p.x, o.z - p.z) > 1.45) continue;
      const foul = judge(this.players, i, j, false, Math.hypot(this.ball.x - p.x, this.ball.z - p.z));
      if (!foul) continue;
      o.trip = 0.6; p.slide = 0;
      if (!this.foul) this.accuse(foul);
      return;
    }
  }
  private accuse(foul: Foul | null): void { if (foul) this.foul = { ...foul, left: LAW.wait }; }
  /** Between the foul and the whistle. */
  private wonder(foul: Foul & { left: number }): void {
    const holder = this.players[this.own];
    const { team } = this.players[foul.on]!;
    foul.left -= STEP;
    // A penalty is better than the ball: only a goal is better than a penalty.
    if (holder && holder.team === team && !foul.penalty) { this.foul = null; this.advantage++; this.book(foul); return; }
    if (foul.left <= 0 || (holder && holder.team !== team)) this.whistle(foul);
  }
  /** Writes it down. What card it gets in the end. */
  private book(foul: Foul): Call['card'] {
    const p = this.players[foul.by]!;
    p.fouls++;
    let card: Call['card'] = foul.card || (p.fouls >= LAW.many ? 1 : 0);
    if (card === 1) { p.fouls = 0; if (++p.yellow >= 2) card = 3; }
    // A short while without them, as in indoor football: nobody has to watch the rest of the match.
    if (card >= 2) { p.yellow = 0; p.fouls = 0; p.out = LAW.out; Object.assign(p, { vx: 0, vz: 0, slide: 0, trip: 0, shoot: 0, pass: 0, held: 0, charge: 0 }); if (this.players[this.own] === p) this.own = -1; p.z = LAW.away; p.x = 0; }
    return card;
  }
  private whistle(foul: Foul): void {
    const on = this.players[foul.on]!;
    const s = side(on.team);
    const kind = foul.penalty ? 'penal' : 'falta';
    const at = foul.penalty ? { x: s * (FIELD.x - AREA.spot), z: 0 } : { x: foul.x, z: foul.z };
    this.stop({ kind, by: foul.by, on: foul.on, ...at, card: this.book(foul), kicker: this.kicker(on.team, at, foul.on) });
  }
  private flag(i: number): void {
    const p = this.players[i]!;
    const at = { x: p.x, z: p.z };
    this.stop({ kind: 'fuera', by: i, on: -1, ...at, card: 0, kicker: this.kicker((1 - p.team) as Team, at) });
  }
  private kicker(team: Team, at: { x: number; z: number }, first = -1): number {
    if (this.players[first] && this.players[first]!.out <= 0) return first;
    const far = (o: Player) => Math.hypot(o.x - at.x, o.z - at.z) + (o.keeper ? 99 : 0);
    return this.players.reduce((best, o, i) => (o.team !== team || o.out > 0 || (best >= 0 && far(this.players[best]!) <= far(o)) ? best : i), -1);
  }
  private stop(call: Call): void {
    this.call = { ...call, x: round(clamp(call.x, -FIELD.x + 2, FIELD.x - 2)), z: round(clamp(call.z, -FIELD.z + 1.6, FIELD.z - 1.6)) };
    this.foul = null; this.ahead = []; this.own = -1; this.to = -1; this.guided = false; this.hot = false; this.flight = 0;
    this.phase = 'foul'; this.wait = LAW.show;
    for (const p of this.players) { p.shoot = p.pass = p.charge = 0; p.slide = 0; }
  }
  /** Everyone to their place for the kick. */
  private place(): void {
    const call = this.call!;
    const k = this.players[call.kicker]!;
    const s = side(k.team);
    const a = Math.atan2(s * FIELD.x - call.x, -call.z);
    for (const p of this.players) Object.assign(p, { vx: 0, vz: 0, slide: 0, trip: 0, rest: 0, dive: 0, down: 0, react: 0, stride: 0, shoot: 0, pass: 0, charge: 0, idea: 0, cool: 0 });
    Object.assign(this.ball, { x: call.x, z: call.z, y: BALL_R, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });
    k.a = a; k.x = call.x - Math.sin(a) * 0.95; k.z = call.z - Math.cos(a) * 0.95;
    k.think = 0.9 + this.random() * 0.6;
    for (const p of this.players) if (p.keeper && p !== k) { p.x = -side(p.team) * (FIELD.x - 0.9); p.z = 0; }
    this.own = call.kicker; this.toucher = call.kicker; this.phase = 'set'; this.wait = LAW.kick;
    this.hold();
  }
  /** Rivals keep their distance; in a penalty, everybody does, and the keeper stays on its line. */
  private hold(): void {
    const call = this.call!;
    const k = this.players[call.kicker]!;
    const s = side(k.team);
    k.x = call.x - Math.sin(k.a) * 0.95; k.z = call.z - Math.cos(k.a) * 0.95;
    for (const p of this.players) {
      if (p === k || p.out > 0) continue;
      if (call.kind === 'penal') {
        if (p.keeper) { if (p.team !== k.team) { p.x = s * (FIELD.x - 0.9); p.z = clamp(p.z, -1, 1); } }
        else if (p.x * s > call.x * s - LAW.wall) p.x = call.x - s * LAW.wall;
        continue;
      }
      if (p.team === k.team || p.keeper) continue;
      const [dx, dz] = [p.x - call.x, p.z - call.z];
      const far = Math.hypot(dx, dz);
      if (far < LAW.wall) { const [ux, uz] = far > 0.1 ? [dx / far, dz / far] : [s, 0]; p.x = call.x + ux * LAW.wall; p.z = call.z + uz * LAW.wall; }
    }
  }
  /** The kick: whoever takes it shoots or passes; if they do nothing, the ball is simply theirs. */
  private set(): void {
    const call = this.call!;
    const k = this.players[call.kicker]!;
    const penalty = call.kind === 'penal';
    this.wait -= STEP;
    const go = (what: 'shoot' | 'pass' | '') => {
      if (what === 'shoot') this.shoot(k); else if (what === 'pass') this.pass(k); else { this.safe = 0.45; k.think = 0.2; }
      this.phase = 'play'; this.call = null; this.flight = penalty ? 1.2 : 0;
      for (const p of this.players) p.idea = 0;
    };
    const late = this.wait <= 0;
    if (k.bot) {
      k.think -= STEP;
      if (k.think > 0 && !late) return;
      const mate = this.mateFor(k);
      const shot = chance(this.ball, side(k.team), this.rivals(k)) * 1.25;
      k.charge = penalty || shot > 0.5 ? this.random() * LOAD : 0;
      go(penalty || (shot > 0.5 && shot > (mate?.value ?? 0) - 0.3) ? 'shoot' : mate && mate.value > 0.5 || k.keeper ? 'pass' : '');
      return;
    }
    const ready = (held: 1 | 2, most: number) => !(k.held === held && k.charge < most);
    if (k.shoot > 0 && (ready(1, LOAD) || late)) go('shoot');
    else if (k.pass > 0 && !penalty && (ready(2, HIGH) || late)) go('pass');
    else if (late) go(penalty ? 'shoot' : '');
  }
  /** Sent off: the time passes while the match is played. */
  private sit(p: Player): void {
    p.out = Math.max(0, p.out - STEP);
    if (p.out > 0) return;
    p.x = -side(p.team) * 8; p.z = -FIELD.z + 1; p.vx = p.vz = 0; p.a = 0; p.idea = 0;
  }
  private lastTeam: Team = 0;

  private move(): void {
    const { players, ball } = this;
    const chasers = this.plan();
    const kicker = this.phase === 'set' ? this.call!.kicker : -1;
    for (const [i, p] of players.entries()) {
      if (p.out > 0) continue;
      if (this.phase === 'foul') { p.mx = p.mz = 0; }
      else if (p.bot && i !== kicker) this.think(p, i, chasers);
      const stuck = this.frozen(i) || p.trip > 0 || p.down > 0;
      // Whoever slides and misses takes a moment to get up.
      const late = p.slide <= 0 && this.own !== i && p.rest > SLIDE.rest - this.sliding - 0.35 ? 0.45 : 1;
      const deep = this.rain && inPuddle(p.x, p.z);
      const max = SPEED * (deep ? RAIN.slow : 1) * (p.keeper ? 0.74 : p.bot ? this.pace : 1) * (this.own === i ? 0.88 : 1) * late * ((this.powers?.seats[i]?.fast ?? 0) > 0 ? 1.4 : 1);
      if (p.slide > 0) { const v = SLIDE.end + (SLIDE.v - SLIDE.end) * (p.slide / this.sliding); p.vx = Math.sin(p.a) * v; p.vz = Math.cos(p.a) * v; }
      else if (stuck) { const k = Math.exp((this.rain ? -5 : -9) * STEP); p.vx *= k; p.vz *= k; p.stride = 0; }
      else if (i === kicker) { p.vx = p.vz = 0; if (!p.bot && this.call!.kind !== 'penal' && Math.hypot(p.mx, p.mz) > 0.3) p.a += clamp(turn(p.a, Math.atan2(p.mx, p.mz)), -3.5 * STEP, 3.5 * STEP); }
      else if (p.dive <= 0) run(p, p.mx, p.mz, max, STEP, p.keeper && this.own !== i ? Math.atan2(ball.x - p.x, ball.z - p.z) : undefined, deep ? RAIN.deep : this.rain ? RAIN.grip : 1);
      p.x += p.vx * STEP; p.z += p.vz * STEP;
      const holder = players[this.own];
      if (p.slide > 0 && holder && holder.team !== p.team && !holder.keeper && this.safe <= 0 && Math.hypot(holder.x - p.x, holder.z - p.z) < SLIDE.reach) this.take(i);
      if (p.slide > 0 && this.referee !== 'no' && this.phase === 'play') this.crash(p, i);
      if (p.dive > 0) { p.dive -= STEP; if (p.dive <= 0) { p.dive = 0; p.down = DIVE.down; } }
      else p.down = Math.max(0, p.down - STEP);
      p.react = Math.max(0, p.react - STEP);
      p.slide = Math.max(0, p.slide - STEP); p.trip = Math.max(0, p.trip - STEP); p.rest = Math.max(0, p.rest - STEP);
      p.cool = Math.max(0, p.cool - STEP);
      // A button that is still down keeps loading, with the ball or waiting for it; not for ever.
      if (p.held && (p.held === 1 ? p.shoot : p.pass) > 0 && p.charge < 1.6) p.charge += STEP;
      else { p.shoot = Math.max(0, p.shoot - STEP); p.pass = Math.max(0, p.pass - STEP); }
    }
    for (const [i, a] of players.entries()) for (const b of players.slice(i + 1)) {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const far = Math.hypot(dx, dz) || 0.01;
      const over = PLAYER_R * 2 - far;
      if (over <= 0 || a.out > 0 || b.out > 0) continue;
      a.x -= (dx / far) * over / 2; a.z -= (dz / far) * over / 2; b.x += (dx / far) * over / 2; b.z += (dz / far) * over / 2;
      // Shoulder to shoulder: both keep part of the way of the other.
      const into = ((a.vx - b.vx) * dx + (a.vz - b.vz) * dz) / far;
      if (into > 0) { const k = (into * 0.55) / far; a.vx -= dx * k; a.vz -= dz * k; b.vx += dx * k; b.vz += dz * k; a.stride = b.stride = 0; }
    }
    if (this.phase === 'set') this.hold();
    for (const p of players) { if (p.out > 0) continue; p.x = clamp(p.x, -FIELD.x + PLAYER_R, FIELD.x - PLAYER_R); p.z = clamp(p.z, -FIELD.z + PLAYER_R, FIELD.z - PLAYER_R); }
  }

  private take(i: number): void {
    const [by, before] = [this.players[i]!, this.players[this.own]];
    if (before) before.cool = 0.5;
    // Whoever loses it to a slide falls.
    if (by.slide > 0) { by.slide = 0; if (before && before.team !== by.team && !this.powers?.safe(this.own)) { if (this.referee !== 'no' && !this.foul) this.accuse(judge(this.players, i, this.own, true, 0)); before.trip = 0.6; } }
    if (this.ahead.includes(i)) { this.flag(i); return; }
    this.ahead = [];
    if (this.guided && i === this.to) { const s = this.powers?.seats[i]; if (s) s.fast = Math.max(s.fast, GUIDED.fast); }
    this.own = i; this.toucher = i; this.safe = 0.45; this.to = -1; this.guided = false; this.hot = false;
    by.touch = 0; by.idea = 0;
    by.think = by.keeper ? 0.9 : 0.3 + (1 - this.skill) * 0.4 + this.random() * 0.3;
  }
  private roll(): void {
    const { ball, players } = this;
    this.safe = Math.max(0, this.safe - STEP);
    if (this.guided) this.guide();
    if (this.phase === 'play') this.touch();
    const owner = players[this.own];
    if (owner && this.phase === 'play') {
      const v = Math.hypot(owner.vx, owner.vz);
      // Running, the ball goes from touch to touch: it leaves the foot and the player catches up with it.
      owner.touch = (owner.touch + (v * STEP) / 2.4) % 1;
      const loose = owner.keeper ? 0 : 4 * owner.touch * (1 - owner.touch) * Math.min(1, v / SPEED);
      const ready = (held: 1 | 2) => loose < 0.75 && !(owner.held === held && owner.charge < LOAD);
      if (owner.shoot > 0 && ready(1)) this.shoot(owner);
      else if (owner.pass > 0 && (ready(2) || owner.charge >= HIGH && loose < 0.75)) this.pass(owner);
      else {
        const k = 1 - Math.exp(-16 * STEP);
        const ahead = owner.keeper ? 0.6 : 0.95 + loose * 0.75;
        ball.x += (owner.x + Math.sin(owner.a) * ahead - ball.x) * k; ball.z += (owner.z + Math.cos(owner.a) * ahead - ball.z) * k;
        ball.vx = owner.vx; ball.vz = owner.vz; ball.y = owner.keeper ? ball.y + (1.2 - ball.y) * k : BALL_R; ball.vy = 0; rollOn(ball, BALL_R);
        ball.x = clamp(ball.x, -FIELD.x + BALL_R, FIELD.x - BALL_R); ball.z = clamp(ball.z, -FIELD.z + BALL_R, FIELD.z - BALL_R);
        return;
      }
    }
    // Stopped, the ball dies where it is.
    if (this.phase === 'foul') { ball.vx *= 0.9; ball.vz *= 0.9; ball.x = clamp(ball.x, -FIELD.x + BALL_R, FIELD.x - BALL_R); }
    if (this.phase === 'set') return;
    fly(ball, BALL_R, STEP, this.ground(ball.x, ball.z));
    const s = ball.x > 0 ? 1 : -1;
    for (const z of [-FIELD.goal, FIELD.goal]) if (ball.y < TALL) post(ball, BALL_R, s * FIELD.x, z, 0.1);
    if (Math.abs(ball.z) < FIELD.goal) bar(ball, BALL_R, s * FIELD.x, TALL, 0.1);
    const beyond = Math.abs(ball.x) - FIELD.x;
    const wide = Math.abs(ball.z) > FIELD.goal || ball.y > TALL;
    if (beyond > BALL_R && this.phase === 'play') return this.goal(ball.x > 0 ? 0 : 1);
    if (this.phase === 'goal' && beyond > 0) {
      // Inside, the net stretches and stops it.
      net(ball, -s, 0, beyond + BALL_R - FIELD.deep + 0.25, STEP);
      net(ball, 0, ball.z > 0 ? -1 : 1, Math.abs(ball.z) + BALL_R - FIELD.goal, STEP);
      if (ball.y > TALL - BALL_R) { ball.y = TALL - BALL_R; ball.vy = Math.min(0, ball.vy); }
    } else if (wide && beyond > -BALL_R) { ball.x = s * (FIELD.x - BALL_R); strike(ball, BALL_R, -s, 0, 0, 0.75); }
    if (Math.abs(ball.z) > FIELD.z - BALL_R) { const t = Math.sign(ball.z); ball.z = t * (FIELD.z - BALL_R); strike(ball, BALL_R, 0, 0, -t, 0.75); }
  }
  /** A super pass goes after whoever it is for. */
  private guide(): void {
    const { ball } = this;
    const mate = this.players[this.to];
    if (!mate || this.phase !== 'play') { this.guided = false; return; }
    const [dx, dz] = [mate.x - ball.x, mate.z - ball.z];
    const far = Math.hypot(dx, dz) || 0.01;
    ball.vx = (dx / far) * GUIDED.v; ball.vz = (dz / far) * GUIDED.v;
  }
  /** Who reaches the ball now, and what comes of it: it is controlled, held, or it bounces off. */
  private touch(): void {
    const { ball, players } = this;
    const speed = Math.hypot(ball.vx, ball.vz);
    if (speed < 19) this.hot = false;
    let best = -1;
    let near = Infinity;
    for (const [i, p] of players.entries()) {
      if (p.cool > 0 || i === this.own || this.frozen(i) || p.trip > 0 || p.out > 0) continue;
      if (this.guided && i !== this.to) continue;
      const far = Math.hypot(p.x - ball.x, p.z - ball.z);
      if (p.keeper && this.own < 0) {
        // The hands reach farther to the sides, and higher.
        if (p.down > 0 && speed > 8) continue;
        const diving = p.dive > 0;
        if (Math.abs(ball.x - p.x) < 0.95 && Math.abs(ball.z - p.z) < (diving ? DIVE.reach : DIVE.stand) && ball.y < (diving ? 2.15 : 2) && far < near) { near = far; best = i; }
        continue;
      }
      if (ball.y > 1.7) continue;
      if (this.hot && !p.keeper) {
        // A super shot knocks down whoever is in its way.
        if (far < 1.1 && p.team !== players[this.toucher]?.team && !this.powers?.safe(i)) { p.trip = 0.9; p.vx = ball.vx * 0.2; p.vz = ball.vz * 0.2; p.slide = 0; }
        continue;
      }
      if (this.own >= 0 && (this.safe > 0 || players[this.own]!.team === p.team || players[this.own]!.keeper)) continue;
      const wild = this.own < 0 && speed > (i === this.to || p.slide > 0 ? READY : TAME);
      // To take it from someone you have to be closer, and a strong ball has to hit the body.
      if (far < (this.own >= 0 ? 1.15 : wild ? 0.82 : REACH) && far < near) { near = far; best = i; }
    }
    const p = players[best];
    if (!p) return;
    if (p.keeper) this.ahead = [];
    if (p.keeper && this.own < 0) { if (speed > 9 || this.hot) this.save(p, best); else this.take(best); return; }
    if (this.own < 0 && speed > (best === this.to || p.slide > 0 ? READY : TAME)) {
      // Too strong to control: it hits the body and goes where it can.
      post(ball, BALL_R, p.x, p.z, 0.5, 0.25);
      ball.vy = Math.max(ball.vy, 1.5 + this.random() * 2);
      if (this.ahead.includes(best)) { this.flag(best); return; }
      this.ahead = [];
      p.cool = 0.2; this.toucher = best; this.to = -1; this.alert();
      return;
    }
    this.take(best);
  }
  private goal(team: Team): void {
    // Whoever made the foul does not win with it.
    if (this.foul && this.players[this.foul.on]!.team !== team) { this.whistle(this.foul); return; }
    this.foul = null; this.flight = 0;
    this.score[team]++;
    this.lastTeam = team;
    this.scorer = this.toucher >= 0 && this.toucher < this.seats && this.players[this.toucher]!.team === team ? this.toucher : -1;
    if (this.scorer >= 0) this.goals[this.scorer]!++;
    this.own = -1; this.phase = 'goal'; this.wait = 2.4;
  }

  view(seat: number): GolView {
    const { ball } = this;
    const spun = this.own < 0 && (ball.y > BALL_R + 0.02 || Math.abs(ball.wy) > 1) && spinning(ball) > 0.5;
    return {
      me: seat, nicks: this.nicks, team: this.players.map((p) => p.team), p: this.players.map((p) => [round(p.x), round(p.z), round(p.a), round(Math.hypot(p.vx, p.vz))]),
      ball: [round(ball.x), round(ball.z), round(ball.y)], ...(spun && { spin: [Math.round(ball.wx), Math.round(ball.wy), Math.round(ball.wz)] as [number, number, number] }), own: this.own, score: this.score, leftMs: Math.max(0, Math.ceil(this.left / 1000) * 1000), phase: this.phase, golden: this.golden, charge: this.players[seat]?.held ? round(clamp(this.players[seat]!.charge / LOAD, 0, 1)) : 0, guided: this.guided ? this.to : -1, scorer: this.scorer, kicks: this.kicks, act: this.players.map((p) => (p.out > 0 ? 6 : p.slide > 0 ? 1 : p.trip > 0 ? 2 : p.dive > 0 || p.down > 0 ? (p.way * Math.sin(p.a) > 0 ? 3 : 4) : p.keeper && this.players[this.own] === p ? 5 : 0)), powers: this.powers?.view(seat) ?? null,
      law: this.referee === 'no' ? null : { call: this.call, advantage: this.advantage, yellow: this.players.map((p) => p.yellow), out: Math.ceil(this.players[seat]?.out ?? 0), offside: this.referee === 'todo' },
    };
  }
  results() {
    if (this.phase !== 'over') return null;
    const [a, b] = this.score;
    return this.nicks.map((_, seat) => {
      const { team } = this.players[seat]!;
      const goals = this.goals[seat]!;
      return { seat, place: a === b || (a > b) === (team === 0) ? 1 : 2, note: `${team === 0 ? 'Verde' : 'Rojo'} · ${goals === 1 ? '1 gol' : `${goals} goles`}`, score: goals };
    });
  }
}

export const gol: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 2,
  max: (o) => Number(o.size) * (o.sides === 'juntas' ? 1 : 2),
  // Together, the other team is the computer.
  seats: (o, people) => (o.bots === 'si' || o.sides === 'juntas' ? Number(o.size) * 2 : people),
  place: (o) => `Partido ${o.size} contra ${o.size}`,
  create: (nicks, people, o, skill) => new Football(nicks, people, o.sides === 'juntas', Number(o.minutes) * 60_000, Math.random, skill, o.powers !== 'no', o.weather === 'lluvia', o.referee as Referee),
};
