import { isPhrase, isPrivacy, type Ask, type Channel, type Line, type LobbyError, type LobbyPerson, type PhraseId, type ToClient } from '../shared/lobby.ts';
import type { Mate } from '../shared/arcade/protocol.ts';
import type { SkinId } from '../shared/skins.ts';
import { type Member, type Presence } from './presence.ts';

const ROOM_SIZE = 100;
/** Without a connection for this long, the person is out. A reload or a short cut fits. */
const GRACE = 20_000;
const KEPT = 60;
const KEPT_MS = 15 * 60_000;
/** Between one phrase and the next. */
const SAY_EVERY = 1500;
const INVITE_LIFE = 2 * 60_000;
/** Before inviting the same person again. */
const INVITE_EVERY = 30_000;

/** One open page. */
export interface Wire { send(message: ToClient): void }
interface Guest { member: Member; wires: Set<Wire>; inside: boolean; away: boolean; aloneSince: number; saidAt: number; last: string }
interface Said { n: number; channel: Channel; group: string; person: string; nick: string; skin: SkinId; phrase: PhraseId; at: number }

class No extends Error { readonly code: LobbyError; constructor(code: LobbyError) { super(code); this.code = code; } }

/**
 * The chat room: who is in it, what they say, which matches can be joined, and invitations.
 * It belongs to the platform; games only report their matches to Presence. Like it, it lives in memory.
 */
export class Lobby {
  private readonly guests = new Map<string, Guest>();
  private readonly invites = new Map<string, number>();
  private said: Said[] = [];
  private n = 0;
  private readonly presence: Presence;
  private readonly now: () => number;
  constructor(presence: Presence, now: () => number = Date.now) { this.presence = presence; this.now = now; }

  /** Returns the token when it is valid. */
  hello(wire: Wire, token: unknown): string | null {
    try {
      if (typeof token !== 'string') throw new No('GONE');
      const member = this.presence.who(token);
      const guest = this.guests.get(token) ?? { member, wires: new Set(), inside: false, away: false, aloneSince: 0, saidAt: -Infinity, last: '' };
      this.guests.set(token, guest);
      guest.wires.add(wire);
      guest.last = '';
      if (guest.inside) this.recall(guest, [wire]);
      this.refresh();
      return token;
    } catch { wire.send({ t: 'refused', ask: 'hello', code: 'GONE' }); return null; }
  }
  bye(wire: Wire, token: string): void {
    const guest = this.guests.get(token);
    if (guest?.wires.delete(wire) && guest.wires.size === 0) guest.aloneSince = this.now();
  }

  /** One message of an open page. */
  handle(wire: Wire, token: string, raw: Record<string, unknown>): void {
    try {
      const guest = this.guests.get(token);
      if (!guest) throw new No('GONE');
      try { this.presence.who(token); } catch { throw new No('GONE'); }
      switch (raw.t) {
        case 'enter': this.enter(guest); break;
        case 'exit': guest.inside = false; break;
        case 'away': guest.away = raw.away === true; break;
        case 'privacy': if (!isPrivacy(raw.privacy)) throw new No('BAD_REQUEST'); guest.member.privacy = raw.privacy; break;
        case 'say': this.say(guest, raw.channel, raw.phrase); break;
        case 'invite': this.invite(guest.member, raw.to); wire.send({ t: 'sent', to: raw.to as string }); break;
        case 'join': this.join(guest, wire, raw.host); break;
        default: throw new No('BAD_REQUEST');
      }
      this.refresh();
    } catch (e) {
      if (!(e instanceof No)) throw e;
      wire.send({ t: 'refused', ask: raw.t as Ask, code: e.code });
    }
  }

  private inside(): Guest[] { return [...this.guests.values()].filter((g) => g.inside); }
  private tell(guest: Guest, message: ToClient): void { for (const w of guest.wires) w.send(message); }

  private enter(guest: Guest): void {
    if (guest.inside) return;
    if (this.inside().length >= ROOM_SIZE) throw new No('LOBBY_FULL');
    guest.inside = true;
    this.recall(guest, guest.wires);
  }
  /** What was said lately. */
  private recall(guest: Guest, wires: Iterable<Wire>): void {
    this.said = this.said.filter((s) => s.at > this.now() - KEPT_MS);
    const lines = this.said.filter((s) => this.hears(guest, s)).map((s) => this.line(guest, s));
    for (const w of wires) w.send({ t: 'lines', fresh: true, lines });
  }
  private hears(guest: Guest, s: Said): boolean { return s.channel === 'all' || s.group === guest.member.group; }
  private line(guest: Guest, s: Said): Line { return { n: s.n, channel: s.channel, person: s.person, nick: s.nick, skin: s.skin, me: s.person === guest.member.id, phrase: s.phrase, ago: this.now() - s.at }; }

  private say(guest: Guest, channel: unknown, phrase: unknown): void {
    if (!guest.inside) throw new No('NOT_INSIDE');
    if ((channel !== 'all' && channel !== 'group') || !isPhrase(phrase)) throw new No('BAD_REQUEST');
    if (this.now() - guest.saidAt < SAY_EVERY) throw new No('SLOW_DOWN');
    guest.saidAt = this.now();
    const { id, nick, skin, group } = guest.member;
    const said: Said = { n: ++this.n, channel, group, person: id, nick, skin, phrase, at: this.now() };
    this.said = [...this.said, said].slice(-KEPT);
    for (const g of this.inside()) if (this.hears(g, said)) this.tell(g, { t: 'lines', fresh: false, lines: [this.line(g, said)] });
  }

  private invited(host: Member, me: Member): boolean { return (this.invites.get(`${host.id} ${me.id}`) ?? 0) > this.now(); }

  private recently(host: Member, me: Member): boolean { return (this.invites.get(`${host.id} ${me.id}`) ?? 0) > this.now() + INVITE_LIFE - INVITE_EVERY; }

  /** For the games that live here, whose pages only have the ticket: people of the group with the menu open, without those already in the match. */
  matesOf(ticket: string): Mate[] | null {
    const host = this.presence.byTicket(ticket);
    if (!host) return null;
    return [...this.guests.values()].map((g) => ({ g, m: g.member }))
      .filter(({ g, m }) => m !== host && m.group === host.group && g.wires.size > 0 && !(m.place && m.place.session === host.room?.session))
      .map(({ m }) => ({ id: m.id, nick: m.nick, skin: m.skin, game: this.presence.gameOf(m), invited: this.recently(host, m) }))
      .sort((a, b) => a.nick.localeCompare(b.nick));
  }
  /** Returns why it could not be sent, or null. */
  inviteFrom(ticket: string, to: unknown): LobbyError | null {
    const host = this.presence.byTicket(ticket);
    if (!host) return 'NOT_HERE';
    try { this.invite(host, to); return null; } catch (e) { if (e instanceof No) return e.code; throw e; }
  }

  private invite(host: Member, to: unknown): void {
    const other = [...this.guests.values()].find((g) => g.member.id === to && g.member !== host && g.wires.size > 0);
    // Strangers only meet in the room; people of a group, anywhere.
    if (!other || !((other.inside && this.guests.get(host.token)?.inside) || other.member.group === host.group)) throw new No('NOT_HERE');
    if (!host.room?.code) throw new No('NO_MATCH');
    if (!this.presence.hasSeat(other.member, host.room)) throw new No('MATCH_FULL');
    if (this.recently(host, other.member)) throw new No('SLOW_DOWN');
    this.invites.set(`${host.id} ${other.member.id}`, this.now() + INVITE_LIFE);
    this.tell(other, { t: 'invited', from: host.id, nick: host.nick, game: host.room.game });
  }

  private join(guest: Guest, wire: Wire, hostId: unknown): void {
    const me = guest.member;
    const host = this.presence.byId(hostId);
    if (!host || host === me) throw new No('NOT_HERE');
    const { room } = host;
    const meets = host.group === me.group || (guest.inside && this.guests.get(host.token)?.inside === true);
    if (!room || !(this.invited(host, me) || (meets && this.presence.mayEnter(me, host)))) throw new No('MATCH_CLOSED');
    if (room.code === null) throw new No('MATCH_CLOSED');
    const code = this.presence.sit(me, room);
    if (code === null) throw new No('MATCH_FULL');
    wire.send({ t: 'go', game: room.game, code });
    const owner = this.guests.get(host.token);
    if (owner) this.tell(owner, { t: 'joined', nick: me.nick, game: room.game });
  }

  private person(me: Guest, g: Guest): LobbyPerson {
    const m = g.member;
    const { room } = m;
    const game = this.presence.gameOf(m);
    const sees = room && (this.presence.mayEnter(me.member, m) || this.invited(m, me.member));
    return {
      id: m.id, nick: m.nick, skin: m.skin, me: g === me, mate: m.group === me.member.group,
      state: game ? 'playing' : g.away || g.wires.size === 0 ? 'away' : 'online',
      game, place: m.place?.name ?? null,
      match: sees ? { game: room.game, players: room.players, max: room.max, open: g !== me && this.presence.hasSeat(me.member, room) } : null,
    };
  }

  /** Forgets who left and sends each page what changed. Called after every action, and every second for what games and time change. */
  refresh(): void {
    const now = this.now();
    for (const [token, g] of this.guests) {
      let here = true;
      try { this.presence.who(token); } catch { here = false; }
      if (here && (g.wires.size > 0 || now - g.aloneSince < GRACE)) continue;
      this.guests.delete(token);
      if (!here) this.tell(g, { t: 'refused', ask: 'hello', code: 'GONE' });
    }
    for (const [key, until] of this.invites) if (until <= now) this.invites.delete(key);
    const inside = this.inside();
    for (const g of this.guests.values()) {
      const message: ToClient = { t: 'room', inside: g.inside, count: inside.length, privacy: g.member.privacy, people: g.inside ? inside.map((o) => this.person(g, o)) : [] };
      const text = JSON.stringify(message);
      if (text === g.last) continue;
      g.last = text;
      this.tell(g, message);
    }
  }
}
