import { useSyncExternalStore } from 'react';
import { optionsOf, type ArcadeError, type ArcadeId, type FromArcade, type Mate, type Options, type RoomView, type ToArcade } from '../../shared/arcade/protocol.ts';
import { isNick, randomNick } from '../../shared/friends.ts';
import { coins } from '../coins.ts';

export interface ArcadeState {
  link: 'connecting' | 'on' | 'cut';
  room: RoomView | null;
  /** The match as this person sees it. Fast games read it from `onView`, without going through React. */
  view: unknown;
  /** People of the group who can be invited; null when the menu does not have this person connected. */
  mates: Mate[] | null;
  /** Who is being invited right now. */
  inviting: string;
  /** What is waiting for an answer; its button shows a spinner. */
  doing: ToArcade['t'] | null;
  error: string;
  /** GMUs won in this match. */
  won: number;
  /** There is no room to go back to: the page offers a new one. */
  lost: boolean;
}
const RETRY_MS = [500, 1000, 2000, 5000];
const PATIENCE = 10_000;
const SEAT = 'manugames.arcade';
const MESSAGES: Record<ArcadeError, string> = {
  BAD_REQUEST: 'No se pudo completar. Intenta otra vez.',
  NO_ROOM: 'Esa sala ya no existe. Pide otro enlace o crea una nueva.',
  ROOM_FULL: 'Esa sala ya está llena.',
  SERVER_BUSY: 'Hay muchas partidas en este momento. Intenta en unos minutos.',
  RATE_LIMITED: 'Demasiados intentos. Espera un minuto.',
  LOCKED: 'Primero supera la etapa anterior.',
  NOT_HOST: 'Solo quien creó la sala puede hacer eso.',
  PLAYERS: 'Falta alguien más para empezar.',
  ELSEWHERE: 'Tu lugar se abrió en otra pestaña.',
  NOT_HERE: 'Esa persona ya no está conectada.',
  SLOW_DOWN: 'Espera un momento antes de invitar otra vez.',
};

const store = {
  get: (key: string, from: () => Storage) => { try { return from().getItem(key) ?? ''; } catch { return ''; } },
  set: (key: string, value: string, from: () => Storage) => { try { from().setItem(key, value); } catch { /* not saved */ } },
};
const tab = () => sessionStorage;
/** The nickname chosen in the menu (see friends.ts), or a new one. */
function nickname(): string {
  try {
    const { nick } = JSON.parse(store.get('manugames.friends', () => localStorage) || '{}') as { nick?: unknown };
    if (isNick(nick)) return nick;
  } catch { /* a new one */ }
  return randomNick();
}
function savedSeat(): { code: string; key: string } | null {
  try {
    const { code, key } = JSON.parse(store.get(SEAT, tab)) as { code?: unknown; key?: unknown };
    return typeof code === 'string' && typeof key === 'string' ? { code, key } : null;
  } catch { return null; }
}

/** This page's seat in a room. */
class ArcadeLink {
  private state: ArcadeState = { link: 'connecting', room: null, view: null, mates: null, inviting: '', doing: null, error: '', won: 0, lost: false };
  private readonly watchers = new Set<() => void>();
  private readonly viewers = new Set<(view: unknown) => void>();
  private socket: WebSocket | null = null;
  private failures = 0;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private seat = savedSeat();
  private game: ArcadeId = 'kartgmo';
  private options: Options = {};
  private code = '';
  private ticket = '';
  private readonly nick = nickname();
  private stopped = false;
  /** Wallet that the server of the room has seen. */
  private shown = '';

  constructor() { coins.subscribe(() => this.show()); }
  /** Tells the room the level and look of this person, when they change. */
  private show(): void {
    const wallet = coins.wallet();
    if (wallet && wallet !== this.shown && this.state.room && this.send({ t: 'card', wallet })) this.shown = wallet;
  }

  readonly get = () => this.state;
  readonly subscribe = (w: () => void) => { this.watchers.add(w); return () => { this.watchers.delete(w); }; };
  private set(change: Partial<ArcadeState>): void { this.state = { ...this.state, ...change }; for (const w of this.watchers) w(); }
  /** Every snapshot as it arrives. */
  onView(w: (view: unknown) => void): () => void { this.viewers.add(w); if (this.state.view) w(this.state.view); return () => { this.viewers.delete(w); }; }

  begin(game: ArcadeId, code: string, options: Options, ticket: string): void {
    this.game = game; this.code = code; this.options = options; this.ticket = ticket;
    this.open();
  }
  private open(): void {
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/arcade`);
    this.socket = socket;
    socket.onopen = () => {
      this.failures = 0; this.shown = '';
      if (this.seat && this.seat.code === this.code) this.send({ t: 'back', ...this.seat });
      else this.enter();
    };
    socket.onmessage = (e) => { if (this.socket === socket) this.receive(JSON.parse(String(e.data)) as FromArcade); };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.done();
      if (this.stopped) return;
      this.set({ link: this.state.room ? 'cut' : 'connecting', ...(this.failures > 1 && { error: 'No hay conexión con el servidor. Intentando otra vez…' }) });
      setTimeout(() => this.open(), RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
    };
  }
  private enter(): void {
    const { game, nick, ticket } = this;
    this.send(this.code ? { t: 'enter', game, code: this.code, nick, ticket } : { t: 'create', game, nick, ticket, options: optionsOf(game, this.options) });
  }
  private send(message: ToArcade): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private receive(m: FromArcade): void {
    switch (m.t) {
      case 'seat':
        this.code = m.code; this.seat = { code: m.code, key: m.key }; this.shown = '';
        store.set(SEAT, JSON.stringify(this.seat), tab);
        // So that a reload comes back here, and the address can be shared.
        history.replaceState(null, '', `#${this.game}/${m.code}`);
        break;
      case 'room': {
        const fresh = m.n !== this.state.room?.n || m.phase === 'lobby';
        this.done();
        this.set({ link: 'on', room: m, error: '', lost: false, ...(fresh && { view: null, won: 0 }) });
        this.show();
        break;
      }
      case 'mates':
        this.set({ mates: m.mates });
        // The answer to an invitation is the list with that person already invited.
        if (this.state.doing === 'invite' && m.mates?.some((p) => p.id === this.state.inviting && p.invited)) this.done();
        break;
      case 'state':
        if (this.state.room?.n !== m.n) return;
        this.state = { ...this.state, view: m.s };
        for (const w of this.viewers) w(m.s);
        // The first one draws the game; after that, only the games that ask for it use React.
        for (const w of this.watchers) w();
        break;
      case 'prize':
        this.set({ won: m.coins });
        void coins.claim(m.prize);
        break;
      case 'refused':
        this.done();
        if (m.ask === 'back' && m.code === 'NO_ROOM' && !this.state.room) { this.seat = null; this.enter(); return; }
        if (m.code === 'NO_ROOM' || m.code === 'ELSEWHERE' || (m.code === 'ROOM_FULL' && !this.state.room)) { this.stopped = true; this.set({ lost: true, room: null, view: null, error: MESSAGES[m.code] }); this.socket?.close(); return; }
        this.set({ error: MESSAGES[m.code] });
    }
  }
  private done(): void { if (this.limit) clearTimeout(this.limit); this.limit = null; if (this.state.doing) this.set({ doing: null, inviting: '' }); }
  private ask(message: ToArcade): void {
    if (this.state.doing) return;
    if (!this.send(message)) { this.set({ error: 'No hay conexión con el servidor. Intenta otra vez.' }); return; }
    this.set({ doing: message.t, error: '' });
    this.limit = setTimeout(() => { this.done(); this.set({ error: 'El servidor no respondió. Intenta otra vez.' }); }, PATIENCE);
  }

  setOptions(options: Options): void { this.ask({ t: 'options', options }); }
  /** With a stage of the campaign, or with the options of the room. */
  start(stage?: number): void { this.ask({ t: 'start', ...(stage !== undefined && { stage }) }); }
  invite(to: string): void { if (this.state.doing) return; this.ask({ t: 'invite', to }); if (this.state.doing) this.set({ inviting: to }); }
  lobby(): void { this.ask({ t: 'lobby' }); }
  /** A move in the game. false = there is no connection. */
  act(a: unknown): boolean { return this.send({ t: 'do', a }); }
  /** Leaves this room for a new one with the same settings. The server frees the seat here. */
  renew(): void { if (this.state.room) this.ask({ t: 'create', game: this.game, nick: this.nick, ticket: this.ticket, options: this.state.room.options }); }
  /** A room of one's own, after losing the other. */
  again(): void { this.stopped = false; this.code = ''; this.seat = null; this.set({ lost: false, error: '', link: 'connecting' }); this.open(); }
  leave(): void { this.stopped = true; this.send({ t: 'leave' }); store.set(SEAT, '', tab); }
}
export const net = new ArcadeLink();
/** Fast games change `view` many times per second: only read it here in the slow ones. */
export function useNet<T>(pick: (state: ArcadeState) => T): T { return useSyncExternalStore(net.subscribe, () => pick(net.get())); }
