import type { EffectId } from '../../shared/arcade/effects.ts';
import { ARENA, ARENAS, ARMOR, BOLT, clear, FOE_BOLT, FOES, FROZEN, GOAL, keepIn, lead, LIFE, newRobot, PILOTS, PULSE, ROBOT_R, SEND_EVERY, START_MS, STEP, STOMP, STRONG, TODOS_MS, walk, type Foe, type Gift, type Robot, type RobotInput, type RobotsView } from '../../shared/arcade/robots.ts';
import type { Kind, Match, Outcome } from './rooms.ts';

const STEP_MS = STEP * 1000;
/** Steps waiting their turn. More than this is a page that runs too fast. */
const QUEUE = 40;
/** Without news of a page, its robot stands still. */
const SILENT_MS = 350;
/** Between one wave and the next, and from the end to the results. */
const PAUSE_MS = 5000;
const ENDING_MS = 4500;
const LONGEST_MS = 12 * 60_000;
const HIT = 10;
/** Strength of the shots of the computer when it is a companion. */
const MATE = 0.6;
const MAX_GIFTS = 4;
/** Foes at the same time: the rest wait outside. */
const MAX_FOES = 18;

/** Runners and shooters of each wave, for one robot and for each one more. The last also brings the colossus. */
const WAVES: readonly { run: [number, number]; shoot: [number, number]; boss?: true }[] = [
  { run: [6, 4], shoot: [0, 0] },
  { run: [6, 4], shoot: [2, 1.4] },
  { run: [8, 6], shoot: [3, 2.6] },
  { run: [10, 7], shoot: [4, 4] },
  { run: [3, 2], shoot: [1, 1], boss: true },
];

interface Pilot {
  r: Robot; bot: boolean; life: number; points: number; falls: number; queue: { n: number; input: RobotInput }[]; got: number; ack: number; credit: number; heardAt: number;
  /** Seconds of stronger shots, and what the armor can still take. */ strong: number; armor: number;
  shield: number; firedAt: number; hitAt: number;
  /** What the computer has in mind. */ mind: { at: number; side: number; aim: number; off: number; seen: Set<number> };
}
interface Enemy { id: number; kind: Foe; x: number; z: number; a: number; vx: number; vz: number; life: number; full: number; /** Seconds until it can act. */ born: number; load: number; bite: number; side: number; hitAt: number; stomp: number; call: number; turn: number }
interface Shot { id: number; x: number; z: number; a: number; from: number; life: number; v: number; hurt: number }

const round = (v: number, k = 100) => Math.round(v * k) / k;
const turnTo = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

export class RobotArena implements Match {
  readonly pilots: Pilot[];
  foes: Enemy[] = [];
  shots: Shot[] = [];
  gifts: { x: number; z: number; kind: Gift }[] = [];
  /** Kinds that have not come in yet. */
  private coming: Foe[] = [];
  private pulses: { id: number; x: number; z: number; who: number; at: number }[] = [];
  private readonly nicks: string[];
  private readonly mode: 'oleadas' | 'todos';
  private readonly arena: string;
  private readonly skill: number;
  private readonly random: () => number;
  private t = -START_MS;
  private id = 0;
  wave = 0;
  private waveAt = 1500;
  private comesAt = 0;
  private readonly skins: (readonly EffectId[])[] = [];
  private giftAt = 9000;
  private powerAt = 6000;
  /** Seconds that the foes are still frozen. */
  ice = 0;
  spares: number;
  won: boolean | null = null;
  private endsAt = Infinity;
  private over = false;
  /** `skill`: with waves, how hard the foes are; in free for all, how well the computer plays. */
  constructor(nicks: string[], people: number, mode: string, arena: string, skill = 0.5, random: () => number = Math.random) {
    this.nicks = nicks; this.mode = mode === 'todos' ? 'todos' : 'oleadas'; this.arena = Object.hasOwn(ARENAS, arena) ? arena : 'isla'; this.random = random;
    this.skill = Math.max(0, Math.min(1, skill));
    this.spares = this.mode === 'todos' ? 0 : 3;
    this.pilots = nicks.map((_, i) => {
      // A companion of the computer hits less: the people decide the match.
      const r = newRobot(i, [1, 1, this.mode === 'oleadas' && i >= people ? MATE : 1], this.mode === 'todos' ? 15 : 7);
      if (this.mode === 'todos') r.a += Math.PI;
      keepIn(r, ROBOT_R, this.arena);
      return { r, bot: i >= people, life: LIFE, points: 0, falls: 0, queue: [], got: 0, ack: 0, credit: 0, heardAt: 0, strong: 0, armor: 0, shield: 0, firedAt: -1e4, hitAt: -1e4, mind: { at: 0, side: 1, aim: r.a, off: 0, seen: new Set() } };
    });
  }

  act(seat: number, { n, i }: Record<string, unknown>): void {
    const p = this.pilots[seat]!;
    if (p.bot || !Number.isSafeInteger(n) || !Array.isArray(i) || i.length > QUEUE) return;
    p.heardAt = this.t;
    const first = (n as number) - i.length + 1;
    for (const [at, raw] of (i as unknown[]).entries()) {
      const number = first + at;
      if (number <= p.got || !Array.isArray(raw)) continue;
      const [mx, mz, a, buttons] = raw as unknown[];
      if (![mx, mz, a].every((v) => typeof v === 'number' && Number.isFinite(v)) || !Number.isSafeInteger(buttons)) continue;
      const side = (v: unknown) => Math.max(-1, Math.min(1, v as number));
      p.got = number;
      p.queue.push({ n: number, input: [side(mx), side(mz), (a as number) % (Math.PI * 2), (buttons as number) & 7] });
    }
    if (p.queue.length > QUEUE) p.queue = p.queue.slice(-QUEUE);
  }
  cover(seat: number, on: boolean): void {
    const p = this.pilots[seat]!;
    // A page that comes back keeps counting its steps from `ack`.
    p.bot = on; p.queue = []; p.r.power = on && this.mode === 'oleadas' ? MATE : 1; p.ack = p.got; p.heardAt = this.t;
  }

  private get ended(): boolean { return this.endsAt < Infinity; }
  /** Everything that can hurt this robot, as points to shoot at. */
  private rivals(seat: number): { x: number; z: number; vx: number; vz: number; r: number; near: number }[] {
    const { r } = this.pilots[seat]!;
    const all = this.mode === 'todos'
      ? this.pilots.filter((p, i) => i !== seat && p.r.down <= 0 && p.shield <= 0).map(({ r: o }) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, r: ROBOT_R }))
      : this.foes.filter((f) => f.born <= 0).map((f) => ({ x: f.x, z: f.z, vx: f.vx, vz: f.vz, r: FOES[f.kind].r }));
    return all.map((o) => ({ ...o, near: Math.hypot(o.x - r.x, o.z - r.z) - o.r })).sort((a, b) => a.near - b.near);
  }
  /** Which way to walk to get there, going around the obstacles. */
  private toward(x: number, z: number, gx: number, gz: number, wide: number): [number, number] {
    const long = Math.hypot(gx - x, gz - z) || 1;
    let [dx, dz] = [(gx - x) / long, (gz - z) / long];
    let near = Infinity;
    for (const [px, pz, r] of ARENAS[this.arena]!.posts) {
      const along = (px - x) * dx + (pz - z) * dz;
      const off = (px - x) * dz - (pz - z) * dx;
      const room = r + wide + 0.3;
      if (along <= 0 || along > Math.min(near, long + r) || along > 9 || Math.abs(off) >= room) continue;
      near = along;
      // To the side where there is less to go around.
      const s = off > 0 ? -1 : 1;
      const [ax, az] = [px + ((gz - z) / long) * s * (room + 0.4) - x, pz - ((gx - x) / long) * s * (room + 0.4) - z];
      const l = Math.hypot(ax, az) || 1;
      [dx, dz] = [ax / l, az / l];
    }
    return [dx, dz];
  }

  private think(seat: number): RobotInput {
    const p = this.pilots[seat]!;
    const { r, mind } = p;
    // With waves the computer is a companion, always as good as usual; the foes are what changes.
    const skill = this.mode === 'todos' ? this.skill : 0.4;
    const rivals = this.rivals(seat);
    const target = rivals.find((o) => clear(r.x, r.z, o.x, o.z, this.arena)) ?? rivals[0];
    if (this.t >= mind.at) { mind.at = this.t + 500 + this.random() * 900; if (this.random() < 0.45) mind.side *= -1; mind.off = (this.random() - 0.5) * (0.62 - skill * 0.52); if (mind.seen.size > 60) mind.seen.clear(); }
    let [mx, mz, buttons] = [0, 0, 0];
    const go = (x: number, z: number, k = 1) => { const [dx, dz] = this.toward(r.x, r.z, x, z, ROBOT_R); mx += dx * k; mz += dz * k; };
    const wants = (g: { kind: Gift }) => (g.kind === 0 ? p.life < 70 : g.kind === 1 ? r.charge < 0.7 : true);
    const gift = this.gifts.filter(wants).sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[0];
    const fallen = this.mode === 'oleadas' ? this.pilots.find((o, i) => i !== seat && o.r.down > 0) : undefined;
    if (gift && (p.life < 45 || Math.hypot(gift.x - r.x, gift.z - r.z) < 9)) go(gift.x, gift.z, 1.4);
    else if (fallen && Math.hypot(fallen.r.x - r.x, fallen.r.z - r.z) > 2.2 && p.life > 35) go(fallen.r.x, fallen.r.z, 0.9);
    if (target) {
      const wantA = lead(r.x, r.z, target.x, target.z, target.vx * skill, target.vz * skill, BOLT.v) + mind.off;
      const quick = (3.4 + skill * 7) * STEP;
      mind.aim += Math.max(-quick, Math.min(quick, turnTo(mind.aim, wantA)));
      const seen = clear(r.x, r.z, target.x, target.z, this.arena);
      if (seen && target.near < 21 && Math.abs(turnTo(mind.aim, wantA)) < 0.25) buttons |= 1;
      const [dx, dz] = [(target.x - r.x) / (target.near + target.r || 1), (target.z - r.z) / (target.near + target.r || 1)];
      if (!seen || target.near > 11) go(target.x, target.z); else if (target.near < 6) { mx -= dx; mz -= dz; }
      mx += -dz * mind.side * 0.7; mz += dx * mind.side * 0.7;
      const close = rivals.filter((o) => o.near < PULSE - 2).length;
      if (r.charge >= 1 && (close > (this.mode === 'todos' ? 0 : 2) || (close > 0 && (p.life < 45 || target.r > 2))) && this.random() < 0.02 + skill * 0.06) buttons |= 4;
    } else go(r.x * 0.4, r.z * 0.4, 0.3);
    // Shots on their way here, and the foot of the colossus.
    for (const s of this.shots) {
      if (s.from === seat || (this.mode === 'oleadas' && s.from >= 0)) continue;
      const [sx, sz] = [r.x - s.x, r.z - s.z];
      const ahead = sx * Math.sin(s.a) + sz * Math.cos(s.a);
      const off = sx * Math.cos(s.a) - sz * Math.sin(s.a);
      if (ahead < 0 || ahead > s.v * 0.4 || Math.abs(off) > 1.4 || mind.seen.has(s.id)) continue;
      if (this.random() > skill * 0.12) { if (this.random() < 0.08) mind.seen.add(s.id); continue; }
      const k = off >= 0 ? 2.5 : -2.5;
      mx += Math.cos(s.a) * k; mz -= Math.sin(s.a) * k;
      if (r.rest <= 0 && this.random() < skill * 0.5) buttons |= 2;
    }
    for (const f of this.foes) if (f.stomp > 0 && Math.hypot(f.x - r.x, f.z - r.z) < STOMP + 1) { mx += (r.x - f.x) * 0.6; mz += (r.z - f.z) * 0.6; if (r.rest <= 0 && this.random() < 0.05) buttons |= 2; }
    const size = Math.max(1, Math.hypot(mx, mz));
    return [mx / size, mz / size, mind.aim, buttons];
  }

  gift(seat: number, skins: readonly EffectId[]): void { this.skins[seat] = skins; this.arm(seat); }
  /** The titan gets its armor back. */
  private arm(seat: number): void { if (this.skins[seat]?.includes('titan')) this.pilots[seat]!.armor = ARMOR; }
  private go(seat: number, input: RobotInput): void {
    const p = this.pilots[seat]!;
    const did = walk(p.r, input, this.arena);
    if (this.ended) return;
    if (did & 1) { p.firedAt = this.t; p.shield = Math.min(p.shield, 0.4); this.fire(p.r.x, p.r.z, p.r.a, seat, BOLT.v, BOLT.life, HIT * p.r.power * (p.strong > 0 ? 2 : 1) * (this.skins[seat]?.includes('plasma') ? 1.4 : 1), 1.2); }
    if (did & 4) this.pulse(seat);
  }
  private fire(x: number, z: number, a: number, from: number, v: number, life: number, hurt: number, out: number): void {
    this.shots.push({ id: ++this.id, x: x + Math.sin(a) * out, z: z + Math.cos(a) * out, a, from, life, v, hurt });
    if (this.shots.length > 90) this.shots.shift();
  }
  private pulse(seat: number): void {
    const { r } = this.pilots[seat]!;
    this.pulses.push({ id: ++this.id, x: r.x, z: r.z, who: seat, at: this.t });
    this.shots = this.shots.filter((s) => s.from === seat || (this.mode === 'oleadas' && s.from >= 0) || Math.hypot(s.x - r.x, s.z - r.z) > PULSE);
    const push = (o: { x: number; z: number; vx: number; vz: number }, k: number) => { const [dx, dz] = [o.x - r.x, o.z - r.z]; const l = Math.hypot(dx, dz) || 1; o.vx = (dx / l) * k; o.vz = (dz / l) * k; };
    if (this.mode === 'oleadas') for (const f of [...this.foes]) { if (f.born <= 0 && Math.hypot(f.x - r.x, f.z - r.z) < PULSE + FOES[f.kind].r) { if (f.kind !== 2) { push(f, 22); f.bite = 1.2; f.load = Math.max(f.load, 1.2); } this.strike(f, f.kind === 2 ? 90 : 35, seat); } }
    else for (const [i, o] of this.pilots.entries()) if (i !== seat && o.r.down <= 0 && Math.hypot(o.r.x - r.x, o.r.z - r.z) < PULSE) { push(o.r, 30); this.hurt(i, 30, seat); }
  }
  /** A foe takes a hit. */
  private strike(f: Enemy, hurt: number, seat: number): void {
    f.life -= hurt; f.hitAt = this.t;
    if (f.life > 0 || !this.foes.includes(f)) return;
    this.foes = this.foes.filter((o) => o !== f);
    this.pilots[seat]!.points++;
    if (f.kind === 1 && this.random() < 0.3 && this.gifts.length < MAX_GIFTS) this.gifts.push({ x: f.x, z: f.z, kind: 0 });
    // Without its colossus, nobody else goes on.
    if (f.kind === 2) { this.foes = []; this.coming = []; }
  }
  /** A robot takes a hit from a seat, or from a foe (-1). */
  private hurt(seat: number, hurt: number, by: number): void {
    const p = this.pilots[seat]!;
    if (p.r.down > 0 || p.shield > 0 || p.r.dash > 0 || this.ended) return;
    const kept = Math.min(p.armor, hurt);
    p.armor -= kept;
    p.hitAt = this.t;
    if (kept === hurt) return;
    p.life = Math.max(0, p.life - hurt + kept);
    if (p.life > 0) return;
    p.falls++;
    if (by >= 0) this.pilots[by]!.points++;
    if (this.mode === 'todos') { p.r.down = 3; return; }
    if (this.spares > 0) { this.spares--; p.r.down = 5; } else p.r.down = Infinity;
  }
  private rise(seat: number): void {
    const p = this.pilots[seat]!;
    p.r.down = 0; p.life = this.mode === 'todos' ? LIFE : 70; p.shield = 2.2; p.r.vx = p.r.vz = 0; p.r.charge = Math.max(p.r.charge, 0.4);
    this.arm(seat);
    if (this.mode !== 'todos') return;
    // As far as possible from the others.
    const others = this.pilots.filter((o) => o !== p && o.r.down <= 0).map((o) => o.r);
    const spots = [[-18, -18], [18, -18], [-18, 18], [18, 18], [0, -20], [0, 20], [-20, 0], [20, 0]].map(([x, z]) => ({ x: x!, z: z! }));
    for (const s of spots) keepIn(s, ROBOT_R, this.arena);
    const room = (s: { x: number; z: number }) => Math.min(99, ...others.map((o) => Math.hypot(o.x - s.x, o.z - s.z)));
    const best = spots.reduce((a, b) => (room(b) > room(a) ? b : a));
    p.r.x = best.x; p.r.z = best.z;
  }

  step(): void {
    if (this.over) return;
    this.t += STEP_MS;
    if (this.t < 0) return;
    for (const [i, p] of this.pilots.entries()) {
      p.shield = Math.max(0, p.shield - STEP); p.strong = Math.max(0, p.strong - STEP);
      if (p.bot) { this.go(i, this.think(i)); continue; }
      // Each step of the page moves its robot exactly once, but never faster than the match.
      p.credit = Math.min(QUEUE, p.credit + 1);
      let used = 0;
      while (p.queue.length && p.credit >= 1 && used < 4) { const { n, input } = p.queue.shift()!; this.go(i, input); p.ack = n; p.credit--; used++; }
      if (!used && this.t - p.heardAt > SILENT_MS) { this.go(i, [0, 0, p.r.a, 0]); p.credit = 0; }
    }
    for (const [i, p] of this.pilots.entries()) {
      if (p.r.down <= 0) continue;
      // A companion at their side helps them stand up sooner.
      const help = this.mode === 'oleadas' && this.pilots.some((o) => o !== p && o.r.down <= 0 && Math.hypot(o.r.x - p.r.x, o.r.z - p.r.z) < 3);
      p.r.down -= STEP * (help ? 2.5 : 1);
      if (p.r.down <= 0) this.rise(i);
    }
    if (!this.ended) { if (this.mode === 'oleadas') this.waves(); this.giveGifts(); }
    if (this.won !== false) this.moveFoes();
    this.apart();
    this.moveShots();
    this.pulses = this.pulses.filter((p) => this.t - p.at < 500);
    if (!this.ended) this.judge();
    if (this.t >= this.endsAt) this.over = true;
  }

  private judge(): void {
    if (this.mode === 'todos') { if (this.t >= TODOS_MS || this.pilots.some((p) => p.points >= GOAL)) this.endsAt = this.t + ENDING_MS; return; }
    // With nobody standing there is no one to hold the arena, even if there are spares.
    if (this.pilots.every((p) => p.r.down > 0) && (this.spares === 0 || this.pilots.length > 1) || this.t > LONGEST_MS) { this.won = false; this.endsAt = this.t + ENDING_MS; }
    else if (this.wave === WAVES.length && !this.foes.length && !this.coming.length) {
      this.won = true; this.endsAt = this.t + ENDING_MS; this.shots = [];
      for (const [i, p] of this.pilots.entries()) if (p.r.down > 0) this.rise(i);
    }
  }
  private waves(): void {
    if (this.wave < WAVES.length && !this.foes.length && !this.coming.length && this.waveAt === Infinity) {
      // A break: whoever is left without spares comes back, and everyone gets some repairs.
      this.waveAt = this.t + PAUSE_MS; this.shots = [];
      for (const i of this.pilots.keys()) this.arm(i);
      for (const [i, p] of this.pilots.entries()) if (p.r.down > 0) this.rise(i); else p.life = Math.min(LIFE, p.life + 35);
    }
    if (this.t >= this.waveAt) {
      const { run, shoot, boss } = WAVES[this.wave++]!;
      const many = ([one, more]: [number, number]) => Math.round((one + more * (this.pilots.length - 1)) * (0.8 + this.skill * 0.4));
      const all: Foe[] = [...Array<Foe>(many(run)).fill(0), ...Array<Foe>(many(shoot)).fill(1)];
      for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
      this.coming = [...(boss ? [2 as const] : []), ...all];
      this.waveAt = Infinity; this.comesAt = this.t;
    }
    if (this.coming.length && this.t >= this.comesAt && this.foes.length < MAX_FOES) { this.enter(this.coming.shift()!); this.comesAt = this.t + (500 + this.random() * 700) / (0.6 + this.pilots.length * 0.4); }
  }
  enter(kind: Foe): void {
    const r = FOES[kind].r + 0.6;
    const spot = { x: 0, z: 0 };
    for (let tries = 0; tries < 12; tries++) {
      const along = (this.random() * 2 - 1) * (ARENA - r);
      const edge = (this.random() < 0.5 ? -1 : 1) * (ARENA - r);
      [spot.x, spot.z] = kind === 2 ? [0, -(ARENA - 5)] : this.random() < 0.5 ? [along, edge] : [edge, along];
      keepIn(spot, r, this.arena);
      if (this.pilots.every((p) => Math.hypot(p.r.x - spot.x, p.r.z - spot.z) > 7)) break;
    }
    // Against a full team they are tougher too: more robots also shoot more at the same one.
    const life = FOES[kind].life * (kind === 2 ? (0.4 + 1.1 * ((this.pilots.length - 1) / (PILOTS - 1))) * (0.8 + this.skill * 0.4) : 1 + (this.pilots.length - 1) * (0.05 + this.skill * 0.11));
    this.foes.push({ id: ++this.id, kind, ...spot, a: Math.atan2(-spot.x, -spot.z), vx: 0, vz: 0, life, full: life, born: kind === 2 ? 2.2 : 1, load: 1.2 + this.random() * 1.5, bite: 0, side: this.random() < 0.5 ? -1 : 1, hitAt: -1e4, stomp: 0, call: 6, turn: 0 });
  }

  private moveFoes(): void {
    const hard = this.skill;
    this.ice = Math.max(0, this.ice - STEP);
    const alive = this.pilots.filter((p) => p.r.down <= 0);
    for (const f of [...this.foes]) {
      if (f.born > 0) { f.born -= STEP; continue; }
      // The colossus is too big for the ice.
      if (this.ice > 0 && f.kind !== 2) { f.vx = f.vz = 0; continue; }
      const { r, speed } = FOES[f.kind];
      const near = (p: Pilot) => Math.hypot(p.r.x - f.x, p.r.z - f.z);
      const prey = alive.reduce<Pilot | null>((a, b) => (!a || near(b) < near(a) ? b : a), null);
      f.load -= STEP; f.bite -= STEP;
      let [mx, mz] = [0, 0];
      if (prey) {
        const far = near(prey);
        // The better they are, the more they aim at where the robot is going.
        const at = f.kind === 0 ? Math.atan2(prey.r.x - f.x, prey.r.z - f.z) : lead(f.x, f.z, prey.r.x, prey.r.z, prey.r.vx * hard, prey.r.vz * hard, FOE_BOLT);
        const quick = (f.kind === 2 ? 1.5 : 5) * STEP;
        const [gx, gz] = this.toward(f.x, f.z, prey.r.x, prey.r.z, r);
        const seen = clear(f.x, f.z, prey.r.x, prey.r.z, this.arena, 0.4);
        const face = f.kind === 0 ? Math.atan2(gx, gz) : at;
        if (f.stomp <= 0) f.a += Math.max(-quick, Math.min(quick, turnTo(f.a, face)));
        if (f.kind === 0) {
          if (f.bite <= 0) { [mx, mz] = [gx, gz]; }
          if (f.bite <= 0 && far < r + ROBOT_R + 0.3) { f.bite = 1.1; f.vx = -Math.sin(at) * 9; f.vz = -Math.cos(at) * 9; this.hurt(this.pilots.indexOf(prey), 9 + hard * 9, -1); }
        } else if (f.kind === 1) {
          if (this.random() < 0.004) f.side *= -1;
          if (!seen || far > 11.5) [mx, mz] = [gx, gz]; else { const k = far < 7 ? -0.9 : 0; [mx, mz] = [Math.sin(at) * k - Math.cos(at) * f.side * 0.6, Math.cos(at) * k + Math.sin(at) * f.side * 0.6]; }
          // It stops to aim, which can be seen.
          if (f.load < 0.5) { mx = mz = 0; if (!seen || far > 17) f.load = 0.5; }
          if (f.load <= 0) { this.fire(f.x, f.z, f.a, -1, FOE_BOLT, 1.7, 9 + hard * 7, r + 0.3); f.load = 2.3 - hard * 0.9 + this.random() * 0.8; }
        } else this.colossus(f, far, gx, gz, (x, z) => { [mx, mz] = [x, z]; });
      }
      const k = 1 - Math.exp(-(f.kind === 2 ? 4 : 7) * STEP);
      const top = speed * (0.85 + hard * 0.3);
      f.vx += (mx * top - f.vx) * k; f.vz += (mz * top - f.vz) * k;
      f.x += f.vx * STEP; f.z += f.vz * STEP;
      keepIn(f, r, this.arena);
    }
  }
  /** Walks to whoever is nearest; from afar it shoots in a fan, and up close it stomps. Hurt, it is faster and shoots all around. */
  private colossus(f: Enemy, far: number, gx: number, gz: number, walkTo: (x: number, z: number) => void): void {
    const hard = this.skill;
    const angry = f.life < f.full * 0.45;
    f.call -= STEP;
    if (f.stomp > 0) {
      f.stomp -= STEP;
      if (f.stomp > 0) return;
      this.pulses.push({ id: ++this.id, x: f.x, z: f.z, who: -1, at: this.t });
      for (const [i, p] of this.pilots.entries()) {
        const [dx, dz] = [p.r.x - f.x, p.r.z - f.z]; const l = Math.hypot(dx, dz) || 1;
        if (l < STOMP && p.r.down <= 0 && p.r.dash <= 0) { p.r.vx = (dx / l) * 32; p.r.vz = (dz / l) * 32; this.hurt(i, 18 + hard * 14, -1); }
      }
      f.load = 1.3;
      return;
    }
    if (far > 4.5) walkTo(gx * (angry ? 1.35 : 1), gz * (angry ? 1.35 : 1));
    if (far < STOMP - 1.2 && f.bite <= 0) { f.stomp = 1.05 - hard * 0.2; f.bite = 4; return; }
    if (f.load <= 0) {
      f.turn++;
      if (angry && f.turn % 2) { const n = 14; for (let i = 0; i < n; i++) this.fire(f.x, f.z, f.a + (i / n) * Math.PI * 2, -1, FOE_BOLT * 0.8, 2.4, 10 + hard * 8, 2.7); } else for (let i = -2; i <= 2; i++) this.fire(f.x, f.z, f.a + i * 0.2, -1, FOE_BOLT, 2, 10 + hard * 8, 2.7);
      f.load = (angry ? 1.9 : 2.5) - hard * 0.5;
    }
    if (f.call <= 0) { f.call = 11 - hard * 3; const n = Math.ceil(this.pilots.length / 2); for (let i = 0; i < n && this.foes.length + this.coming.length < 8; i++) this.coming.push(0); }
  }

  /** Nobody stands on top of another. */
  private apart(): void {
    const all = [...this.foes.filter((f) => f.born <= 0).map((o) => ({ o: o as { x: number; z: number }, r: FOES[o.kind].r, heavy: o.kind === 2 ? 9 : 0.5 })), ...this.pilots.filter((p) => p.r.down <= 0).map((p) => ({ o: p.r as { x: number; z: number }, r: ROBOT_R, heavy: 1.5 }))];
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
      const [dx, dz] = [b.o.x - a.o.x, b.o.z - a.o.z];
      const far = Math.hypot(dx, dz) || 0.01;
      const over = a.r + b.r - far;
      if (over <= 0) continue;
      const k = b.heavy / (a.heavy + b.heavy);
      const [nx, nz] = [(dx || 0.01) / far, dz / far];
      a.o.x -= nx * over * k; a.o.z -= nz * over * k; b.o.x += nx * over * (1 - k); b.o.z += nz * over * (1 - k);
      keepIn(a.o, a.r, this.arena); keepIn(b.o, b.r, this.arena);
    }
  }
  private moveShots(): void {
    this.shots = this.shots.filter((s) => {
      s.life -= STEP;
      s.x += Math.sin(s.a) * s.v * STEP; s.z += Math.cos(s.a) * s.v * STEP;
      if (s.life <= 0 || keepIn({ x: s.x, z: s.z }, BOLT.r, this.arena)) return false;
      if (s.from >= 0 && this.mode === 'oleadas') {
        const f = this.foes.find((o) => o.born <= 0 && Math.hypot(o.x - s.x, o.z - s.z) < FOES[o.kind].r + BOLT.r + 0.1);
        if (f && !this.ended) this.strike(f, s.hurt, s.from);
        return !f;
      }
      const i = this.pilots.findIndex((p, seat) => seat !== s.from && p.r.down <= 0 && p.r.dash <= 0 && Math.hypot(p.r.x - s.x, p.r.z - s.z) < ROBOT_R + BOLT.r);
      if (i >= 0) this.hurt(i, s.hurt, s.from);
      return i < 0;
    });
  }
  private giveGifts(): void {
    if (this.t >= this.giftAt) {
      this.giftAt = this.t + 8000 + this.random() * 5000;
      if (this.gifts.length < MAX_GIFTS) {
        const g = { x: (this.random() * 2 - 1) * (ARENA - 3), z: (this.random() * 2 - 1) * (ARENA - 3), kind: (this.random() < 0.6 ? 0 : 1) as 0 | 1 };
        keepIn(g, 1.3, this.arena);
        this.gifts.push(g);
      }
    }
    if (this.t >= this.powerAt) {
      this.powerAt = this.t + 9000 + this.random() * 5000;
      if (this.gifts.length < MAX_GIFTS) {
        const g = { x: (this.random() * 2 - 1) * (ARENA - 4), z: (this.random() * 2 - 1) * (ARENA - 4), kind: (2 + Math.floor(this.random() * (this.mode === 'oleadas' ? 3 : 2))) as Gift };
        keepIn(g, 1.3, this.arena);
        this.gifts.push(g);
      }
    }
    this.gifts = this.gifts.filter((g) => {
      const p = this.pilots.find(({ r, life }) => r.down <= 0 && Math.hypot(r.x - g.x, r.z - g.z) < 1.9 && (g.kind === 0 ? life < LIFE : g.kind === 1 ? r.charge < 1 : true));
      if (!p) return true;
      if (g.kind === 0) p.life = Math.min(LIFE, p.life + 40); else if (g.kind === 1) p.r.charge = 1; else if (g.kind === 2) p.strong = STRONG; else if (g.kind === 3) p.armor = ARMOR; else this.ice = FROZEN;
      return false;
    });
  }

  view(seat: number): RobotsView {
    const mine = this.pilots[seat];
    const { t } = this;
    // JSON has no infinity: it stands up with the next wave.
    const robot = mine && (Number.isFinite(mine.r.down) ? mine.r : { ...mine.r, down: 99 });
    return {
      mode: this.mode, arena: this.arena, me: seat, nicks: this.nicks, t: Math.round(t), leftMs: this.mode === 'todos' ? Math.max(0, Math.round(TODOS_MS - Math.max(0, t))) : 0,
      k: this.pilots.map((p) => [round(p.r.x), round(p.r.z), round(p.r.a), Math.ceil(p.life), (p.r.down > 0 ? 1 : 0) + (p.r.dash > 0 ? 2 : 0) + (t - p.firedAt < 200 ? 4 : 0) + (t - p.hitAt < 180 ? 8 : 0) + (p.shield > 0 || p.armor > 0 ? 16 : 0) + (p.strong > 0 ? 32 : 0), p.points]),
      foes: this.foes.map((f) => [f.id, f.kind, round(f.x), round(f.z), round(f.a), round(f.life / f.full), (f.kind && f.load < 0.5 && f.born <= 0 ? 1 : 0) + (f.stomp > 0 ? 2 : 0) + (t - f.hitAt < 120 ? 4 : 0) + (f.born > 0 ? 8 : 0) + (this.ice > 0 && f.kind !== 2 ? 16 : 0)]),
      shots: this.shots.map((s) => [s.id, round(s.x), round(s.z), round(s.a), s.from]),
      gifts: this.gifts.map((g) => [round(g.x), round(g.z), g.kind]),
      pulses: this.pulses.map((p) => [p.id, round(p.x), round(p.z), p.who]),
      wave: this.wave, waves: this.mode === 'oleadas' ? WAVES.length : 0, pause: t < 0 || this.waveAt === Infinity || this.mode === 'todos' ? 0 : Math.ceil((this.waveAt - t) / 1000), left: this.foes.length + this.coming.length, spares: this.spares,
      won: this.won, mine: mine ? { ack: mine.ack, robot: robot! } : null, ended: this.ended, over: this.over,
    };
  }
  results(): Outcome[] | null {
    if (!this.over) return null;
    const { pilots } = this;
    const took = ({ points }: Pilot) => (points === 1 ? 'Derribó 1' : `Derribó ${points}`);
    // Together: all of them are first, or nobody is.
    if (this.mode === 'oleadas') return pilots.map((p, seat) => ({ seat, place: this.won ? 1 : 2, note: took(p), score: p.points }));
    const better = (a: Pilot, b: Pilot) => b.points - a.points || a.falls - b.falls;
    return pilots.map((p, seat) => ({ seat, place: 1 + pilots.filter((o) => better(o, p) < 0).length, note: took(p), score: p.points })).sort((a, b) => a.place - b.place);
  }
}

export const robo: Kind = {
  tick: STEP_MS, every: SEND_EVERY, min: 1,
  max: () => PILOTS,
  // Alone, there is nobody to play against.
  seats: (o, people) => (o.bots === 'si' ? PILOTS : o.mode === 'todos' && people < 2 ? 0 : people),
  place: (o) => `${o.mode === 'todos' ? 'Todos contra todos' : 'Oleadas'} en ${ARENAS[o.arena!]!.name}`,
  create: (nicks, people, o, skill) => new RobotArena(nicks, people, o.mode!, o.arena!, skill),
};
