import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CATALOG, isGame } from '../shared/catalog.ts';
import { isPrivacy, type Privacy } from '../shared/lobby.ts';
import { isGroup, isNick, newGroup, randomNick, ROOM_CODE, type Connected, type FriendsError, type Group } from '../shared/friends.ts';
import { isSkin, PLAIN, type SkinId } from '../shared/skins.ts';
import { SIGNAL_BATCH, type VoiceNews, type VoiceServer, type VoiceSignal } from '../shared/voice.ts';
import type { Coins } from './coins.ts';
import { voiceServersFrom, voiceSignalOf } from './voice.ts';

/** A menu in a background tab may only speak once a minute, so this allows for a missed turn. */
const SILENCE = 150_000;
/** After closing the page. Long enough for a reload to come back as the same person. */
const FAREWELL = 15_000;
/** A game that stops reporting a match has lost it. */
const REPORT_LIFE = 90_000;
/** Invitations of superGMO and fightGMO last this long. */
const ROOM_LIFE = 10 * 60_000;
const GROUP_SIZE = 20;
const MAX_PEOPLE = 2000;
/** The wallet travels here too (see coins.ts). */
const MAX_BODY = 4096;
/** Descriptions of audio connections are the only long thing anyone sends. */
const MAX_SIGNAL_BODY = 65_536;
/** A question about the voice chat waits this long for something to happen. Shorter than the patience of any proxy. */
const LISTEN = 25_000;
/** Waiting for one person: enough for a full group connecting at once. */
const MAX_SIGNALS = 400;
const MINUTE = 60_000;

interface MatchRoom { game: string; /** null = nobody else can enter now. */ code: string | null; until: number; players: number; max: number;
  /** Id of the match in its game; null when its owner pasted the code by hand. */ session: string | null; /** People sent here, for a room whose game does not count them. */ sent: Set<string> }
export interface Member { id: string; token: string; ticket: string; nick: string; skin: SkinId; group: string; game: string | null; until: number; privacy: Privacy; room: MatchRoom | null;
  /** Match in which a game says this person is. */ place: { session: string; game: string; name: string | null; until: number } | null;
  /** null = not in the voice chat. */ voice: { session: string; muted: boolean } | null; version: number; signals: { n: number; from: string; signal: VoiceSignal }[]; waiting: Set<() => void> }

export const STATUS: Record<FriendsError, number> = { BAD_REQUEST: 400, GROUP_INVALID: 400, GROUP_FULL: 409, SERVER_BUSY: 503, RATE_LIMITED: 429, GONE: 401, NOT_FOUND: 404 };
export class Refusal extends Error {
  readonly code: FriendsError;
  constructor(code: FriendsError) { super(code); this.code = code; }
}

const isCount = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;
/** Name of a world or level written by a game. */
const placeOf = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} .,:·-]/gu, '').trim().slice(0, 40) || null : null);

/** Who is connected. It lives only in memory: nothing is saved, and a restart forgets everyone. */
export class Presence {
  private readonly members = new Map<string, Member>();
  private readonly now: () => number;
  private readonly servers: (now: number) => VoiceServer[];
  constructor(now: () => number = Date.now, servers: (now: number) => VoiceServer[] = () => []) { this.now = now; this.servers = servers; }

  private sweep(): void {
    const now = this.now();
    for (const m of this.members.values()) {
      if (m.until <= now) this.drop(m);
      if (m.room && m.room.until <= now) m.room = null;
      if (m.place && m.place.until <= now) m.place = null;
    }
  }
  private drop(member: Member | undefined): void {
    if (!member) return;
    this.silence(member);
    this.members.delete(member.token);
    this.changed(member);
  }
  private inGroup(group: string): Member[] { return [...this.members.values()].filter((m) => m.group === group); }
  private find(token: string): Member {
    this.sweep();
    const member = this.members.get(token);
    if (!member) throw new Refusal('GONE');
    return member;
  }
  private view(me: Member): Group {
    const now = this.now();
    return {
      group: me.group,
      nick: me.nick,
      ticket: me.ticket,
      privacy: me.privacy,
      people: this.inGroup(me.group).map((m) => ({ id: m.id, nick: m.nick, skin: m.skin, me: m === me, game: this.gameOf(m), room: m.room && this.mayEnter(me, m) ? { game: m.room.game, code: m === me ? m.room.code : null, open: this.hasSeat(me, m.room), players: m.room.players, max: m.room.max, closesInMs: m.room.until - now } : null })),
    };
  }

  /** Without a group, a new one is made. `previous` is the session this one replaces. */
  connect(nick: unknown, group: unknown, previous = '', skin: unknown = PLAIN): Connected {
    if (!isNick(nick) || !isSkin(skin)) throw new Refusal('BAD_REQUEST');
    if (group !== undefined && !isGroup(group)) throw new Refusal('GROUP_INVALID');
    this.sweep();
    const code = group ?? newGroup();
    const others = this.inGroup(code).filter((m) => m.token !== previous);
    if (others.length >= GROUP_SIZE) throw new Refusal('GROUP_FULL');
    if (this.members.size >= MAX_PEOPLE) throw new Refusal('SERVER_BUSY');
    this.drop(this.members.get(previous));
    let own: string = nick;
    while (others.some((m) => m.nick === own)) own = randomNick();
    const member: Member = { id: randomUUID(), token: randomBytes(32).toString('base64url'), ticket: randomBytes(18).toString('base64url'), nick: own, skin, group: code, game: null, until: this.now() + SILENCE, privacy: 'private', room: null, place: null, voice: null, version: 0, signals: [], waiting: new Set() };
    this.members.set(member.token, member);
    return { token: member.token, ...this.view(member) };
  }

  /** "I'm still here", the game that was opened from the menu, and the look of the avatar. */
  beat(token: string, game: unknown, skin?: unknown): Group {
    const member = this.find(token);
    if ((game !== null && !isGame(game)) || (skin !== undefined && !isSkin(skin))) throw new Refusal('BAD_REQUEST');
    member.game = game;
    member.skin = skin ?? member.skin;
    member.until = this.now() + SILENCE;
    return this.view(member);
  }

  /** A room whose code its owner pasted by hand. */
  openRoom(token: string, game: unknown, code: unknown, privacy: unknown): Group {
    const member = this.find(token);
    if (!isGame(game) || typeof code !== 'string' || !ROOM_CODE.test(code) || !isPrivacy(privacy)) throw new Refusal('BAD_REQUEST');
    member.privacy = privacy;
    member.room = { game, code, until: this.now() + ROOM_LIFE, players: 1, max: CATALOG[game]!.seats, session: null, sent: new Set() };
    return this.view(member);
  }
  closeRoom(token: string): Group {
    const member = this.find(token);
    member.room = null;
    return this.view(member);
  }

  // Matches

  /** The person behind a session. Throws when it is gone. */
  who(token: string): Member { return this.find(token); }
  /** The person that a game knows by this ticket. */
  byTicket(ticket: string): Member | undefined { this.sweep(); return ticket ? [...this.members.values()].find((m) => m.ticket === ticket) : undefined; }
  byId(id: unknown): Member | undefined { this.sweep(); return [...this.members.values()].find((m) => m.id === id); }
  gameOf(m: Member): string | null { return m.place?.game ?? m.game; }
  /** Without counting invitations, which belong to the chat room. */
  mayEnter(me: Member, host: Member): boolean { return me === host || host.privacy === 'public' || (host.privacy === 'group' && host.group === me.group); }
  hasSeat(me: Member, room: MatchRoom): boolean { return room.code !== null && (room.players < room.max || room.sent.has(me.id)); }
  /** Takes a seat. The game has the last word, because someone may enter without passing through here. */
  sit(me: Member, room: MatchRoom): string | null {
    if (!this.hasSeat(me, room)) return null;
    if (room.session === null && !room.sent.has(me.id)) { room.sent.add(me.id); room.players++; }
    return room.code;
  }

  /**
   * A game says how one of its matches is: who is in it, how many seats are left and the code to enter.
   * Who may join is not its business: each person decides it here.
   * Returns the nicknames of its players, by ticket: games show those, not names that anyone could write.
   */
  report(game: string, raw: Record<string, unknown>): Record<string, string> {
    const nicks: Record<string, string> = {};
    const { session, host, guests = [], code, players, max } = raw;
    if (typeof session !== 'string' || !/^[\w-]{1,64}$/.test(session) || !isCount(max, 100) || !isCount(players, 100)) throw new Refusal('BAD_REQUEST');
    if (code !== null && (typeof code !== 'string' || !ROOM_CODE.test(code))) throw new Refusal('BAD_REQUEST');
    if (!Array.isArray(guests) || guests.length > 100) throw new Refusal('BAD_REQUEST');
    this.sweep();
    const until = this.now() + REPORT_LIFE;
    const inside = new Set<unknown>([host, ...guests as unknown[]]);
    for (const m of this.members.values()) {
      const hosts = m.ticket === host;
      if (inside.has(m.ticket)) nicks[m.ticket] = m.nick;
      if (inside.has(m.ticket)) m.place = { session, game, name: placeOf(raw.place), until };
      else if (m.place?.session === session && m.place.game === game) m.place = null;
      if (hosts) m.room = { game, code, until, players, max, session, sent: new Set() };
      else if (m.room?.session === session && m.room.game === game) m.room = null; // someone else is the host now
    }
    return nicks;
  }
  endMatch(game: string, session: unknown): void {
    if (typeof session !== 'string') throw new Refusal('BAD_REQUEST');
    for (const m of this.members.values()) {
      if (m.place?.session === session && m.place.game === game) m.place = null;
      if (m.room?.session === session && m.room.game === game) m.room = null;
    }
  }

  /** The page closed, and its microphone with it: a reload comes back, but not to the voice chat. */
  away(token: string): void { const member = this.find(token); this.silence(member); member.until = Math.min(member.until, this.now() + FAREWELL); }
  leave(token: string): void { this.drop(this.members.get(token)); }

  // Voice chat: everyone of the group who turned it on.

  private changed(member: Member): void { member.version++; for (const wake of member.waiting) wake(); }
  private tellGroup(group: string): void { for (const m of this.inGroup(group)) this.changed(m); }
  private silence(member: Member): void {
    if (!member.voice) return;
    member.voice = null; member.signals = [];
    this.tellGroup(member.group);
  }
  private news(me: Member): VoiceNews {
    return {
      version: me.version,
      speakers: this.inGroup(me.group).flatMap((m) => (m.voice ? [{ ...m.voice, person: m.id, nick: m.nick, me: m === me }] : [])),
      servers: me.voice ? this.servers(this.now()) : [],
      signals: [...me.signals],
    };
  }

  enterVoice(token: string, muted: unknown): void {
    const member = this.find(token);
    if (typeof muted !== 'boolean') throw new Refusal('BAD_REQUEST');
    member.voice = { session: randomUUID(), muted };
    member.signals = [];
    this.tellGroup(member.group);
  }
  leaveVoice(token: string): { version: number } { const member = this.find(token); this.silence(member); return { version: member.version }; }
  mute(token: string, muted: unknown): void {
    const member = this.find(token);
    if (typeof muted !== 'boolean') throw new Refusal('BAD_REQUEST');
    if (!member.voice) return;
    member.voice.muted = muted;
    this.tellGroup(member.group);
  }
  /** Signals reveal network addresses, so they only pass between people of a group who both turned voice on. */
  signal(token: string, list: unknown): void {
    const member = this.find(token);
    if (!Array.isArray(list) || list.length > SIGNAL_BATCH) throw new Refusal('BAD_REQUEST');
    const { voice } = member;
    if (!voice) return;
    const mates = this.inGroup(member.group);
    for (const item of list as unknown[]) {
      const { to, signal: raw } = (item ?? {}) as { to?: unknown; signal?: unknown };
      const signal = voiceSignalOf(raw);
      if (!signal) throw new Refusal('BAD_REQUEST');
      const mate = mates.find((m) => m !== member && m.voice?.session === to);
      if (!mate || mate.signals.length >= MAX_SIGNALS) continue; // left a moment ago, or stopped listening
      mate.signals.push({ n: mate.version + 1, from: voice.session, signal });
      this.changed(mate);
    }
  }
  /** Answers when there is something newer than `after`, or after a while without news. */
  async listen(token: string, after: unknown, closed?: AbortSignal): Promise<VoiceNews> {
    const member = this.find(token);
    if (!Number.isInteger(after)) throw new Refusal('BAD_REQUEST');
    member.signals = member.signals.filter((s) => s.n > (after as number));
    if (member.version === after && !closed?.aborted) {
      await new Promise<void>((resolve) => {
        const wake = () => { clearTimeout(timer); member.waiting.delete(wake); closed?.removeEventListener('abort', wake); resolve(); };
        const timer = setTimeout(wake, LISTEN);
        member.waiting.add(wake);
        closed?.addEventListener('abort', wake);
      });
    }
    if (!this.members.has(token)) throw new Refusal('GONE');
    return this.news(member);
  }
}

/** At most `max` calls per minute from each address. */
export class Limit {
  private readonly max: number;
  private hits = new Map<string, number>();
  private resetAt = 0;
  constructor(max: number) { this.max = max; }
  check(ip: string): void {
    const now = Date.now();
    if (now >= this.resetAt) { this.hits.clear(); this.resetAt = now + MINUTE; }
    const count = (this.hits.get(ip) ?? 0) + 1;
    this.hits.set(ip, count);
    if (count > this.max) throw new Refusal('RATE_LIMITED');
  }
}

export async function readBody(req: IncomingMessage, max: number): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Refusal('BAD_REQUEST');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new Refusal('BAD_REQUEST');
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch { /* refused below */ }
  throw new Refusal('BAD_REQUEST');
}

/** Behind a proxy (Azure), the visitor's address is the last one in X-Forwarded-For. */
export const visitorAddress = (trustProxy: boolean) => (req: IncomingMessage): string => {
  const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim().replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1') : '';
  return forwarded || (req.socket.remoteAddress ?? '');
};

export interface PresenceOptions { trustProxy?: boolean; connectsPerMinute?: number; /** Shared with the chat room. */ presence?: Presence; /** Knows which skins each person owns. Without it, all are free. */ coins?: Coins; /** Settings of voice: VOICE_STUN_URLS, VOICE_TURN_URLS and VOICE_TURN_SECRET. */ env?: Record<string, string | undefined> }

/** Handles POST /api/friends/*. Codes and tokens travel in the body and headers, never in the address, and are not logged. */
export function presenceHandler({ trustProxy = false, connectsPerMinute = 30, env = process.env, coins, presence = new Presence(Date.now, voiceServersFrom(env)) }: PresenceOptions = {}) {
  // Connecting is limited more: it also keeps anyone from guessing the codes of groups.
  const connects = new Limit(connectsPerMinute);
  const calls = new Limit(600);
  // A group that shares one address (a home, a school) says a lot while its browsers find each other.
  const voice = new Limit(3000);
  const address = visitorAddress(trustProxy);

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    try {
      const action = /^\/api\/friends\/([a-z]+)$/.exec((req.url ?? '').split('?')[0]!)?.[1];
      if (req.method !== 'POST' || !action) throw new Refusal('NOT_FOUND');
      (action === 'signal' || action === 'listen' ? voice : calls).check(address(req));
      const body = await readBody(req, action === 'signal' ? MAX_SIGNAL_BODY : MAX_BODY);
      const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
      const skin = coins ? coins.wears(body.skin, body.wallet) : body.skin;
      switch (action) {
        case 'connect': connects.check(address(req)); return reply(201, presence.connect(body.nick, body.group, token, skin));
        case 'beat': return reply(200, presence.beat(token, body.game, skin));
        case 'open': return reply(200, presence.openRoom(token, body.game, body.code, body.privacy ?? 'private'));
        case 'close': return reply(200, presence.closeRoom(token));
        case 'away': presence.away(token); return reply(200, {});
        case 'leave': presence.leave(token); return reply(200, {});
        case 'speak': presence.enterVoice(token, body.muted); return reply(200, {});
        case 'quiet': return reply(200, presence.leaveVoice(token));
        case 'mute': presence.mute(token, body.muted); return reply(200, {});
        case 'signal': presence.signal(token, body.signals); return reply(200, {});
        case 'listen': {
          const gone = new AbortController();
          res.on('close', () => gone.abort());
          const news = await presence.listen(token, body.after, gone.signal);
          return gone.signal.aborted ? undefined : reply(200, news);
        }
        default: throw new Refusal('NOT_FOUND');
      }
    } catch (e) {
      if (e instanceof Refusal) return reply(STATUS[e.code], { error: e.code });
      console.error('[friends] failed:', (e as Error).message);
      if (!res.headersSent && !res.destroyed) reply(500, { error: 'SERVER_BUSY' });
    }
  };
}
