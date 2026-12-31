import { aim, bar, fly, net, post, rollOn, spinning, strike } from '../../shared/arcade/ball.ts';
import { BALL_R, FIELD, PLAYER_R, SEND_EVERY, STEP, TALL, type GolView } from '../../shared/arcade/gol.ts';
import type { Kind, Match } from './rooms.ts';

const STEP_MS = STEP * 1000;
const SPEED = 8.6;
/** Distance to the ball at which a player takes it. */
const REACH = 1.35;
/** A button pressed just before reaching the ball still counts. */
const EARLY = 0.25;
const EXTRA_MS = 60_000;

type Team = 0 | 1;
interface Player { x: number; z: number; vx: number; vz: number; a: number; team: Team; keeper: boolean; bot: boolean; /** Where the stick points. */ mx: number; mz: number; shoot: number; pass: number; /** Seconds until it may touch the ball again. */ cool: number; /** The computer thinks for this long before doing something with the ball. */ think: number }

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
  constructor(nicks: string[], people: number, together: boolean, ms: number, random: () => number = Math.random, skill = 0.5) {
    this.pace = 0.86 + (skill - 0.5) * 0.2;
    this.nicks = nicks; this.seats = nicks.length; this.left = ms; this.random = random;
    const half = Math.ceil(nicks.length / 2);
    const make = (team: Team, bot: boolean, keeper = false): Player => ({ x: 0, z: 0, vx: 0, vz: 0, a: 0, team, keeper, bot, mx: 0, mz: 0, shoot: 0, pass: 0, cool: 0, think: 0 });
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
      Object.assign(p, { vx: 0, vz: 0, shoot: 0, pass: 0, cool: 0, a: Math.atan2(s, 0) });
      if (p.keeper) { p.x = -s * (FIELD.x - 1); p.z = 0; continue; }
      const n = placed[p.team]!++;
      p.x = -s * (n === 0 ? (kickoff === p.team ? 2 : 5) : 9.5);
      p.z = n === 0 ? 0 : n === 1 ? -5 : 5;
    }
    Object.assign(this.ball, { x: 0, z: 0, y: BALL_R, vx: 0, vz: 0, vy: 0, wx: 0, wy: 0, wz: 0 });
    this.own = -1; this.safe = 0;
  }

  act(seat: number, { x, z, shoot, pass }: Record<string, unknown>): void {
    const p = this.players[seat]!;
    if (p.bot || typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = Math.max(1, Math.hypot(x, z));
    p.mx = x / size; p.mz = z / size;
    if (shoot === true) p.shoot = EARLY;
    if (pass === true) p.pass = EARLY;
  }
  cover(seat: number, on: boolean): void { const p = this.players[seat]!; p.bot = on; p.mx = p.mz = 0; }

  /** `curl` is the side spin. */
  private kick(p: Player, tx: number, tz: number, speed: number, up: number, curl = 0): void {
    const { ball } = this;
    const far = Math.hypot(tx - ball.x, tz - ball.z) || 1;
    ball.vx = ((tx - ball.x) / far) * speed; ball.vz = ((tz - ball.z) / far) * speed; ball.vy = up;
    rollOn(ball, BALL_R); ball.wy = curl;
    if (curl) aim(ball, BALL_R, Math.min(16, Math.max(3, FIELD.x - ball.x * side(p.team))), STEP);
    p.a = Math.atan2(tx - p.x, tz - p.z);
    p.cool = 0.35; p.shoot = 0; p.pass = 0;
    this.own = -1;
    this.kicks++;
  }
  private shoot(p: Player): void {
    const goal = side(p.team) * FIELD.x;
    // Near enough to where the player looks, it goes to the corner that the keeper leaves free.
    const keeper = this.players.find((o) => o.keeper && o.team !== p.team)!;
    const corner = (keeper.z > 0 ? -1 : 1) * FIELD.goal * 0.72;
    const aim = turn(p.a, Math.atan2(goal - p.x, corner - p.z));
    const a = Math.abs(aim) < 0.95 ? p.a + aim * 0.85 + (this.random() - 0.5) * 0.12 : p.a;
    this.kick(p, this.ball.x + Math.sin(a) * 10, this.ball.z + Math.cos(a) * 10, 25, 2.5 + this.random() * 2, ((p.vx * Math.cos(a) - p.vz * Math.sin(a)) / SPEED) * 55);
  }
  private mateFor(p: Player): Player | null {
    let best: Player | null = null;
    let value = Infinity;
    for (const o of this.players) {
      if (o === p || o.team !== p.team || o.keeper) continue;
      const far = Math.hypot(o.x - p.x, o.z - p.z);
      const off = Math.abs(turn(p.a, Math.atan2(o.x - p.x, o.z - p.z)));
      const rival = Math.min(...this.players.filter((r) => r.team !== p.team).map((r) => Math.hypot(r.x - o.x, r.z - o.z)));
      const cost = (p.bot ? 0 : off * 9) + far * 0.5 - rival - side(p.team) * o.x * (p.bot ? 0.3 : 0);
      if (cost < value) { value = cost; best = o; }
    }
    return best;
  }
  private pass(p: Player): void {
    const mate = this.mateFor(p);
    if (!mate) { this.kick(p, this.ball.x + Math.sin(p.a) * 10, this.ball.z + Math.cos(p.a) * 10, 15, 1); return; }
    const far = Math.hypot(mate.x - p.x, mate.z - p.z);
    this.kick(p, mate.x + mate.vx * far * 0.045, mate.z + mate.vz * far * 0.045, 11 + far * 0.75, far > 14 ? 3.5 : 0.6);
  }

  private think(p: Player, i: number, chasers: Set<Player>): void {
    const { ball, players } = this;
    const s = side(p.team);
    const has = this.own === i;
    const to = (x: number, z: number, near = 0.3) => { const [dx, dz] = [x - p.x, z - p.z]; const far = Math.hypot(dx, dz); const k = far < near ? 0 : Math.min(1, far) / far; p.mx = dx * k; p.mz = dz * k; };
    if (p.keeper) {
      if (has) { p.mx = p.mz = 0; p.think -= STEP; if (p.think <= 0) this.pass(p); return; }
      const near = Math.abs(ball.x + s * FIELD.x) < 5 && Math.abs(ball.z) < 5 && this.own < 0 && Math.hypot(ball.vx, ball.vz) < 8;
      if (near) to(ball.x, ball.z, 0.05); else to(-s * (FIELD.x - 1), clamp(ball.z * 0.55, -FIELD.goal * 0.85, FIELD.goal * 0.85), 0.15);
      return;
    }
    if (has) {
      const goal = s * FIELD.x;
      const far = Math.hypot(goal - p.x, p.z);
      const rivals = players.filter((o) => o.team !== p.team && !o.keeper).map((o) => ({ o, d: Math.hypot(o.x - p.x, o.z - p.z) })).sort((a, b) => a.d - b.d);
      const near = rivals[0];
      p.think -= STEP;
      // Goes around who is in front.
      const dodge = near && near.d < 4 && (near.o.x - p.x) * s > 0 ? (p.z >= near.o.z ? 4 : -4) : 0;
      to(goal, clamp(p.z * 0.4 + dodge, -FIELD.z + 2, FIELD.z - 2));
      if (p.think > 0) return;
      if (far < 12 + this.random() * 3) { p.a = Math.atan2(goal - p.x, -p.z); this.shoot(p); }
      else if (near && near.d < 2.6 && this.mateFor(p) && this.random() < 0.05) this.pass(p);
      return;
    }
    if (chasers.has(p)) { to(ball.x + ball.vx * 0.22, ball.z + ball.vz * 0.22, 0.05); return; }
    const mates = players.filter((o) => o.team === p.team && !o.keeper);
    const wing = mates.indexOf(p) % 2 ? 1 : -1;
    const ours = this.own >= 0 && players[this.own]!.team === p.team;
    if (ours) to(clamp(ball.x + s * 6, -FIELD.x + 3, FIELD.x - 4), wing * (4 + Math.abs(ball.z) * 0.3), 0.6);
    else to(clamp((ball.x - s * FIELD.x) / 2, -FIELD.x + 3, FIELD.x - 3), ball.z * 0.45 + wing * 2, 0.6);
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
    } else {
      this.left -= STEP_MS;
      if (this.left <= 0) {
        if (this.golden || this.score[0] !== this.score[1]) { this.left = 0; this.phase = 'over'; return; }
        this.golden = true; this.left = EXTRA_MS;
      }
    }
    this.move();
    this.roll();
  }
  private lastTeam: Team = 0;

  private move(): void {
    const { players, ball } = this;
    const chasers = new Set<Player>();
    for (const team of [0, 1] as const) {
      const near = players.filter((p) => p.team === team && !p.keeper).sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z))[0];
      if (near) chasers.add(near);
    }
    for (const [i, p] of players.entries()) {
      if (p.bot) this.think(p, i, chasers);
      const max = SPEED * (p.keeper ? 0.72 : p.bot ? this.pace : 1) * (this.own === i ? 0.88 : 1);
      const k = 1 - Math.exp(-11 * STEP);
      p.vx += (p.mx * max - p.vx) * k; p.vz += (p.mz * max - p.vz) * k;
      p.x += p.vx * STEP; p.z += p.vz * STEP;
      if (Math.hypot(p.mx, p.mz) > 0.15) p.a += turn(p.a, Math.atan2(p.mx, p.mz)) * (1 - Math.exp(-14 * STEP));
      else if (p.keeper) p.a = Math.atan2(ball.x - p.x, ball.z - p.z);
      p.cool = Math.max(0, p.cool - STEP); p.shoot = Math.max(0, p.shoot - STEP); p.pass = Math.max(0, p.pass - STEP);
    }
    for (const [i, a] of players.entries()) for (const b of players.slice(i + 1)) {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const far = Math.hypot(dx, dz) || 0.01;
      const over = PLAYER_R * 2 - far;
      if (over <= 0) continue;
      a.x -= (dx / far) * over / 2; a.z -= (dz / far) * over / 2; b.x += (dx / far) * over / 2; b.z += (dz / far) * over / 2;
    }
    for (const p of players) { p.x = clamp(p.x, -FIELD.x + PLAYER_R, FIELD.x - PLAYER_R); p.z = clamp(p.z, -FIELD.z + PLAYER_R, FIELD.z - PLAYER_R); }
  }

  private take(i: number): void {
    if (this.own >= 0) this.players[this.own]!.cool = 0.5;
    this.own = i; this.toucher = i; this.safe = 0.45;
    this.players[i]!.think = this.players[i]!.keeper ? 0.8 : 0.35 + this.random() * 0.4;
  }
  private roll(): void {
    const { ball, players } = this;
    this.safe = Math.max(0, this.safe - STEP);
    if (this.phase === 'play' && ball.y < 1.7) {
      const speed = Math.hypot(ball.vx, ball.vz);
      let best = -1;
      let near = Infinity;
      for (const [i, p] of players.entries()) {
        if (p.cool > 0 || i === this.own) continue;
        if (this.own >= 0 && (this.safe > 0 || players[this.own]!.team === p.team || players[this.own]!.keeper)) continue;
        const far = Math.hypot(p.x - ball.x, p.z - ball.z);
        // To take it from someone you have to be closer.
        if (far < (this.own >= 0 ? 1.15 : REACH) && far < near) { near = far; best = i; }
      }
      const p = players[best];
      if (p?.keeper && speed > 19 && this.random() < 0.55) {
        // Too strong to hold: it bounces.
        ball.vx = side(p.team) * speed * 0.35; ball.vz += (this.random() - 0.5) * 14; ball.vy = 4; rollOn(ball, BALL_R);
        p.cool = 0.4; this.toucher = best; this.kicks++;
      } else if (p) this.take(best);
    }
    const owner = players[this.own];
    if (owner && this.phase === 'play') {
      if (owner.shoot > 0) this.shoot(owner);
      else if (owner.pass > 0) this.pass(owner);
      else {
        const k = 1 - Math.exp(-16 * STEP);
        ball.x += (owner.x + Math.sin(owner.a) * 1.1 - ball.x) * k; ball.z += (owner.z + Math.cos(owner.a) * 1.1 - ball.z) * k;
        ball.vx = owner.vx; ball.vz = owner.vz; ball.y = BALL_R; ball.vy = 0; rollOn(ball, BALL_R);
        ball.x = clamp(ball.x, -FIELD.x + BALL_R, FIELD.x - BALL_R); ball.z = clamp(ball.z, -FIELD.z + BALL_R, FIELD.z - BALL_R);
        return;
      }
    }
    fly(ball, BALL_R, STEP);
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
  private goal(team: Team): void {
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
      ball: [round(ball.x), round(ball.z), round(ball.y)], ...(spun && { spin: [Math.round(ball.wx), Math.round(ball.wy), Math.round(ball.wz)] as [number, number, number] }), own: this.own, score: this.score, leftMs: Math.max(0, Math.ceil(this.left / 1000) * 1000), phase: this.phase, golden: this.golden, scorer: this.scorer, kicks: this.kicks,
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
  create: (nicks, people, o, skill) => new Football(nicks, people, o.sides === 'juntas', Number(o.minutes) * 60_000, Math.random, skill),
};
