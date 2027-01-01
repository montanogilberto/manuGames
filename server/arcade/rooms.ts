import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { isArcade, optionsOf, type ArcadeError, type ArcadeId, type FromArcade, type Options, type Result, type RoomView } from '../../shared/arcade/protocol.ts';
import { isNick, randomNick, ROOM_CODE } from '../../shared/friends.ts';
import { CATALOG } from '../../shared/catalog.ts';
import type { EffectId } from '../../shared/arcade/effects.ts';
import { dayOf, reached, stageOf, type LookId, type Stage } from '../../shared/arcade/progress.ts';
import { WON } from '../../shared/coins.ts';
import { prizeFor, type Card, type Coins } from '../coins.ts';
import type { Lobby } from '../lobby.ts';
import type { Presence } from '../presence.ts';

/** Without a connection for this long, the seat is empty. A reload or a short cut fits. */
const GRACE = 20_000;
/** While away, the computer plays for them after this long. */
const COVER = 4_000;
const REPORT_EVERY = 30_000;
/** A room where nothing happens. */
const IDLE = 30 * 60_000;
const MAX_ROOMS = 300;
/** Matches that run many times per second. */
const MAX_FAST = 30;

/** One open page. */
export interface Wire { send(message: FromArcade): void }

/** How a seat ended. `score` is the number that each game counts (goals, points, rings…), for goals and experience. */
export interface Outcome { seat: number; place: number; note: string; score?: number }
/** A match of any game. The rooms do not know its rules. */
export interface Match {
  /** What a player asks. It ignores whatever is not allowed: it comes from outside. */
  act(seat: number, raw: Record<string, unknown>): void;
  /** One step of `Kind.tick` milliseconds. */
  step(): void;
  /** What a seat may see. -1 = someone who only watches. */
  view(seat: number): unknown;
  /** The computer plays for this seat, or stops doing it. */
  cover(seat: number, on: boolean): void;
  /** null until it ends. */
  results(): Outcome[] | null;
  /** What the skins of this seat give (see effects.ts). Only called before the first step. */
  gift?(seat: number, skins: readonly EffectId[]): void;
}
export interface Kind {
  tick: number;
  /** Steps between one snapshot and the next. Slow games send only what changed. */
  every: number;
  /** People that can play with these options. */
  max(options: Options): number;
  /** Seats that a match needs with this many people: the computer takes the rest. */
  seats(options: Options, people: number): number;
  min: number;
  place(options: Options): string;
  /** `skill` is how well the computer plays, from 0 to 1; 0.5 is the usual. */
  create(nicks: string[], people: number, options: Options, skill?: number): Match;
}

interface Seat { key: string; nick: string; ticket: string; wire: Wire | null; goneAt: number; /** Seat in the match, or -1. */ at: number; covered: boolean; /** Did something in this match: only then there is a prize. */ played: boolean; last: string; card: Card | null; /** The list of friends it was last sent. */ mates: string }
interface Room { id: string; code: string; game: ArcadeId; kind: Kind; options: Options; seats: Seat[]; match: Match | null; names: string[]; phase: RoomView['phase']; n: number; at: number; steps: number; reportedAt: number; usedAt: number; told: string; /** Stage being played. */ stage: number | null; looks: LookId[]; /** Looks of their powers. */ effects: EffectId[][] }

class No extends Error { readonly code: ArcadeError; constructor(code: ArcadeError) { super(code); this.code = code; } }

/** Rooms of the games that live inside manuGames. Like the rest of the platform, they live in memory. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  private readonly places = new Map<Wire, { room: Room; seat: Seat }>();
  private readonly kinds: Record<ArcadeId, Kind>;
  private readonly presence: Presence;
  private readonly now: () => number;
  private readonly coins: Coins | null;
  /** Knows the group of each person. */
  private readonly lobby: Pick<Lobby, 'matesOf' | 'inviteFrom'> | null;
  constructor(kinds: Record<ArcadeId, Kind>, presence: Presence, now: () => number = Date.now, coins: Coins | null = null, lobby: Pick<Lobby, 'matesOf' | 'inviteFrom'> | null = null) { this.kinds = kinds; this.presence = presence; this.now = now; this.coins = coins; this.lobby = lobby; }

  /** Someone is playing, so `tick` must be called often. */
  get busy(): boolean { return [...this.rooms.values()].some((r) => r.phase === 'playing'); }
  online(): Record<string, number> {
    const count = Object.fromEntries(Object.keys(this.kinds).map((id) => [id, 0]));
    for (const r of this.rooms.values()) count[r.game]! += r.seats.filter((s) => s.wire).length;
    return count;
  }

  handle(wire: Wire, raw: Record<string, unknown>): void {
    try {
      if (raw.t === 'create') return this.create(wire, raw);
      if (raw.t === 'enter') return this.enter(wire, raw);
      if (raw.t === 'back') return this.back(wire, raw);
      const place = this.places.get(wire);
      if (!place) throw new No('NO_ROOM');
      const { room, seat } = place;
      if (raw.t !== 'do') room.usedAt = this.now();
      switch (raw.t) {
        case 'do': {
          if (room.phase !== 'playing' || seat.at < 0 || !raw.a || typeof raw.a !== 'object') return;
          seat.played = true;
          room.match!.act(seat.at, raw.a as Record<string, unknown>);
          if (room.kind.every === 1) this.show(room);
          this.finish(room);
          return;
        }
        case 'leave': this.bye(wire, true); return;
        case 'options': this.hostOnly(room, seat); if (room.phase !== 'playing') { room.options = optionsOf(room.game, raw.options, room.options); this.tell(room); } return;
        case 'invite': this.hostOnly(room, seat); return this.invite(room, seat, raw.to);
        case 'start': this.hostOnly(room, seat); return this.start(room, raw.stage);
        case 'lobby': this.hostOnly(room, seat); if (room.phase === 'over') { room.phase = 'lobby'; room.match = null; room.stage = null; this.tell(room); } return;
        case 'card': seat.card = this.coins?.card(raw.wallet, room.game) ?? null; this.tell(room); return;
        default: throw new No('BAD_REQUEST');
      }
    } catch (e) {
      if (!(e instanceof No)) throw e;
      wire.send({ t: 'refused', ask: typeof raw.t === 'string' ? raw.t.slice(0, 20) : '', code: e.code });
    }
  }

  private hostOnly(room: Room, seat: Seat): void { if (this.host(room) !== seat) throw new No('NOT_HOST'); }
  /** The first who is connected. */
  private host(room: Room): Seat { return room.seats.find((s) => s.wire) ?? room.seats[0]!; }

  private create(wire: Wire, raw: Record<string, unknown>): void {
    const { game } = raw;
    if (!isArcade(game)) throw new No('BAD_REQUEST');
    // Checked first: whoever cannot get a new room keeps the one they had.
    if (this.rooms.size >= MAX_ROOMS) throw new No('SERVER_BUSY');
    this.bye(wire, true);
    let code: string;
    // Without 0, O, 1, I or L, like the codes of groups.
    do code = Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join(''); while (this.rooms.has(code));
    const now = this.now();
    const room: Room = { id: randomUUID(), code, game, kind: this.kinds[game], options: optionsOf(game, raw.options), seats: [], match: null, names: [], phase: 'lobby', n: 0, at: now, steps: 0, reportedAt: 0, usedAt: now, told: '', stage: null, looks: [], effects: [] };
    this.rooms.set(code, room);
    this.sit(wire, room, raw);
  }
  private enter(wire: Wire, raw: Record<string, unknown>): void {
    const room = typeof raw.code === 'string' && ROOM_CODE.test(raw.code) ? this.rooms.get(raw.code) : undefined;
    if (!room || room.game !== raw.game) throw new No('NO_ROOM');
    if (this.places.get(wire)?.room === room) return;
    this.bye(wire, true);
    if (room.seats.length >= CATALOG[room.game]!.seats) throw new No('ROOM_FULL');
    this.sit(wire, room, raw);
  }
  private sit(wire: Wire, room: Room, raw: Record<string, unknown>): void {
    let nick = isNick(raw.nick) ? raw.nick : randomNick();
    while (room.seats.some((s) => s.nick === nick)) nick = randomNick();
    const seat: Seat = { key: randomBytes(24).toString('base64url'), nick, ticket: typeof raw.ticket === 'string' && /^[\w-]{24}$/.test(raw.ticket) ? raw.ticket : '', wire, goneAt: 0, at: -1, covered: false, played: false, last: '', card: null, mates: '' };
    room.seats.push(seat);
    this.places.set(wire, { room, seat });
    wire.send({ t: 'seat', code: room.code, key: seat.key });
    this.tell(room);
    this.show(room);
  }
  private back(wire: Wire, raw: Record<string, unknown>): void {
    const room = typeof raw.code === 'string' ? this.rooms.get(raw.code) : undefined;
    const seat = room?.seats.find((s) => s.key === raw.key);
    if (!room || !seat) throw new No('NO_ROOM');
    if (seat.wire === wire) return;
    if (seat.wire) { this.places.delete(seat.wire); seat.wire.send({ t: 'refused', ask: 'back', code: 'ELSEWHERE' }); }
    seat.wire = wire;
    seat.last = '';
    seat.mates = '';
    this.places.set(wire, { room, seat });
    this.cover(room, seat, false);
    room.told = '';
    this.tell(room);
    this.show(room);
  }

  /** The page closed or its connection was cut. With `forGood`, the seat is freed now. */
  bye(wire: Wire, forGood = false): void {
    const place = this.places.get(wire);
    if (!place) return;
    this.places.delete(wire);
    const { room, seat } = place;
    seat.wire = null;
    seat.goneAt = this.now();
    if (forGood) this.free(room, seat);
    this.tell(room);
  }
  private free(room: Room, seat: Seat): void {
    this.cover(room, seat, true);
    room.seats = room.seats.filter((s) => s !== seat);
    if (room.seats.length === 0) this.close(room);
  }
  private close(room: Room): void {
    this.rooms.delete(room.code);
    for (const s of room.seats) if (s.wire) { this.places.delete(s.wire); s.wire.send({ t: 'refused', ask: 'back', code: 'NO_ROOM' }); }
    this.presence.endMatch(room.game, room.id);
  }
  private cover(room: Room, seat: Seat, on: boolean): void {
    if (seat.covered === on || seat.at < 0) return;
    seat.covered = on;
    if (room.phase === 'playing') room.match!.cover(seat.at, on);
  }

  private invite(room: Room, seat: Seat, to: unknown): void {
    const problem = this.lobby ? this.lobby.inviteFrom(seat.ticket, to) : 'NOT_HERE';
    if (problem) throw new No(problem === 'SLOW_DOWN' || problem === 'NOT_HERE' ? problem : problem === 'MATCH_FULL' || problem === 'NO_MATCH' ? 'ROOM_FULL' : 'BAD_REQUEST');
    seat.mates = '';
    this.tellMates(room);
  }
  /** Who can be invited, while people wait. It also changes with what happens in the menu, so it is looked at every second. */
  private tellMates(room: Room): void {
    if (room.phase !== 'lobby') return;
    const host = this.host(room);
    for (const s of room.seats) {
      if (!s.wire) continue;
      const mates = s === host ? this.lobby?.matesOf(s.ticket) ?? null : null;
      const text = JSON.stringify(mates);
      if (text === s.mates) continue;
      s.mates = text;
      s.wire.send({ t: 'mates', mates });
    }
  }

  /** The stage being played, or null. */
  private stage(room: Room): Stage | null { return room.stage === null ? null : stageOf(room.game, room.stage); }
  /** Those of the stage, or the ones chosen in the room. */
  private options(room: Room): Options { const stage = this.stage(room); return stage ? optionsOf(room.game, { ...stage.options, bots: 'si' }) : room.options; }
  private people(room: Room): number { return Math.min(room.seats.filter((s) => s.wire).length, room.kind.max(this.options(room))); }
  private start(room: Room, stage: unknown): void {
    if (room.phase === 'playing') return;
    // A stage opens when the host has passed the ones before.
    if (stage !== undefined && !(Number.isInteger(stage) && (stage as number) >= 0 && (stage as number) <= (this.host(room).card?.stage ?? 0))) throw new No('LOCKED');
    const before = room.stage;
    room.stage = stage === undefined ? null : stage as number;
    try { this.open(room); } catch (e) { room.stage = before; throw e; }
  }
  private open(room: Room): void {
    const options = this.options(room);
    const playing = room.seats.filter((s) => s.wire).slice(0, room.kind.max(options));
    const seats = room.kind.seats(options, playing.length);
    if (seats < room.kind.min) throw new No('PLAYERS');
    if (room.kind.every > 1 && [...this.rooms.values()].filter((r) => r.phase === 'playing' && r.kind.every > 1).length >= MAX_FAST) throw new No('SERVER_BUSY');
    for (const s of room.seats) { s.at = playing.indexOf(s); s.covered = false; s.played = false; s.last = ''; }
    room.names = playing.map((s) => s.nick);
    while (room.names.length < seats) { const nick = `${randomNick().split(' ').slice(0, 2).join(' ')} 🤖`; if (!room.names.includes(nick)) room.names.push(nick); }
    room.looks = room.names.map((_, i) => playing[i]?.card?.look ?? 'clasico');
    room.effects = room.names.map((_, i) => playing[i]?.card?.effects ?? []);
    room.match = room.kind.create(room.names, playing.length, options, this.stage(room)?.skill);
    room.effects.forEach((skins, i) => { if (skins.length) room.match!.gift?.(i, skins); });
    room.phase = 'playing';
    room.n++;
    room.at = this.now();
    room.steps = 0;
    this.tell(room);
    this.show(room);
  }

  /** Moves every match forward. Call it often while `busy`, and at least every second. */
  tick(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      if (room.phase !== 'playing') { room.at = now; continue; }
      const { tick, every } = room.kind;
      let send = false;
      // After a long pause of the server the match continues where it was, instead of running to catch up.
      if (now - room.at > 500 + tick) room.at = now - tick;
      while (now - room.at >= tick) { room.match!.step(); room.at += tick; if (++room.steps % every === 0) send = true; if (room.match!.results()) { send = true; break; } }
      if (send) this.show(room);
      this.finish(room);
    }
  }
  /** Frees the seats of who left, and keeps the platform informed. Once per second. */
  sweep(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      for (const s of [...room.seats]) {
        if (s.wire) continue;
        if (now - s.goneAt > COVER) this.cover(room, s, true);
        if (now - s.goneAt > GRACE) this.free(room, s);
      }
      if (!this.rooms.has(room.code)) continue;
      if (now - room.usedAt > IDLE && room.phase !== 'playing') { this.close(room); continue; }
      if (now - room.reportedAt >= REPORT_EVERY) room.told = '';
      this.tell(room);
      this.tellMates(room);
    }
  }
  private finish(room: Room): void {
    if (room.phase !== 'playing' || !room.match!.results()) return;
    room.phase = 'over';
    room.usedAt = this.now();
    this.tell(room);
    const results = room.match!.results()!;
    for (const s of room.seats) {
      if (!s.wire || s.at < 0 || !s.played) continue;
      const coins = prizeFor(results, s.at);
      const mine = results.find((r) => r.seat === s.at);
      const prize = mine && this.coins?.prize(coins, { game: room.game, day: dayOf(this.now()), won: coins === WON, score: mine.score ?? 0, together: room.seats.filter((o) => o.at >= 0 && o.played).length > 1, stage: this.passed(room, s) ? room.stage : null });
      if (prize) s.wire.send({ t: 'prize', coins, prize });
    }
  }

  /** null when there is no stage, or this person did not play it. */
  private passed(room: Room, seat: Seat): boolean | null {
    const stage = this.stage(room);
    const results = stage && room.phase === 'over' ? room.match!.results()! : [];
    const mine = results.find((r) => r.seat === seat.at);
    return stage && mine ? reached(stage.aim, { won: mine.place === 1 && results.some((r) => r.place > 1), place: mine.place, score: mine.score ?? 0 }) : null;
  }
  /** Sends each person the match as they may see it. */
  private show(room: Room): void {
    if (!room.match) return;
    const views = new Map<number, string>();
    for (const s of room.seats) {
      if (!s.wire) continue;
      const s0 = room.match.view(s.at);
      if (room.kind.every === 1) {
        const text = views.get(s.at) ?? JSON.stringify(s0);
        views.set(s.at, text);
        if (text === s.last) continue;
        s.last = text;
      }
      s.wire.send({ t: 'state', n: room.n, s: s0 });
    }
  }

  private view(room: Room, me: Seat): RoomView {
    const host = this.host(room);
    const results = room.phase === 'over' ? room.match!.results()!.map((r): Result => ({ nick: room.names[r.seat]!, me: r.seat === me.at, place: r.place, note: r.note })).sort((a, b) => a.place - b.place) : null;
    return {
      t: 'room', game: room.game, code: room.code, phase: room.phase, options: room.options, n: room.n, max: room.kind.max(this.options(room)), results, stage: room.stage, passed: this.passed(room, me), looks: room.looks, effects: room.effects,
      missing: room.kind.seats(this.options(room), this.people(room)) < room.kind.min ? 'PLAYERS' : null,
      players: room.seats.map((s) => ({ nick: s.nick, me: s === me, host: s === host, here: s.wire !== null, level: s.card?.level ?? null, effects: s.card?.effects ?? [] })),
    };
  }
  /** Tells everyone in the room, and the platform, how it is. Only when something changed. */
  private tell(room: Room): void {
    if (!this.rooms.has(room.code)) return;
    const host = this.host(room);
    const now = this.now();
    const key = () => JSON.stringify([room.phase, room.n, room.options, room.seats.map((s) => [s.nick, s.key, s.wire !== null, s.card?.level, s.card?.effects])]);
    if (key() === room.told) return;
    const max = CATALOG[room.game]!.seats;
    const nicks = this.presence.report(room.game, {
      session: room.id, host: host.ticket || null, guests: room.seats.filter((s) => s !== host && s.ticket).map((s) => s.ticket),
      code: room.seats.length < max ? room.code : null, players: Math.max(1, room.seats.length), max, place: room.kind.place(this.options(room)),
    });
    room.reportedAt = now;
    // The platform knows their nickname. During a match they keep the one they started with.
    if (room.phase !== 'playing') for (const s of room.seats) { const nick = s.ticket && nicks[s.ticket]; if (nick && !room.seats.some((o) => o !== s && o.nick === nick)) s.nick = nick; }
    room.told = key();
    for (const s of room.seats) s.wire?.send(this.view(room, s));
    this.tellMates(room);
  }
}
