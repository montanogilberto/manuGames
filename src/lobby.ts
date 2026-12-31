import { useSyncExternalStore } from 'react';
import type { Ask, Channel, Line, LobbyError, LobbyPerson, PhraseId, Privacy, ToClient, ToServer } from '../shared/lobby.ts';

export interface Notice { id: number; kind: 'invite' | 'good' | 'bad'; text: string; /** Invitations: whose match, and which game. */ host?: string; game?: string }
export interface LobbyState {
  /** `off`: not connected to the group, which comes first. */
  link: 'off' | 'connecting' | 'on';
  inside: boolean;
  count: number;
  privacy: Privacy;
  people: LobbyPerson[];
  lines: (Line & { at: number })[];
  /** What is waiting for an answer; its button shows a spinner. */
  doing: Ask | null;
  /** Person of the invitation or match in progress. */
  target: string;
  notices: Notice[];
}

const RETRY_MS = [500, 1000, 2000, 5000];
const PATIENCE = 10_000;
const NOTICE_MS = 6000;
const INVITE_MS = 60_000;
const WANTED = 'manugames.lobby';
const MESSAGES: Record<LobbyError, string> = {
  BAD_REQUEST: 'No se pudo completar. Intenta otra vez.',
  GONE: 'Se perdió la conexión. Reconectando…',
  LOBBY_FULL: 'La Comunidad está llena. Intenta en unos minutos.',
  NOT_INSIDE: 'Primero entra a la Comunidad.',
  SLOW_DOWN: 'Espera un momento antes de repetirlo.',
  MATCH_FULL: 'Esa partida ya está llena.',
  MATCH_CLOSED: 'Esa partida ya no está abierta para ti.',
  NO_MATCH: 'Primero abre una partida: así tendrá a dónde entrar.',
  NOT_HERE: 'Esa persona ya no está conectada.',
};
const OFF: Omit<LobbyState, 'notices'> = { link: 'off', inside: false, count: 0, privacy: 'private', people: [], lines: [], doing: null, target: '' };

const wanted = {
  get: () => { try { return sessionStorage.getItem(WANTED) === '1'; } catch { return false; } },
  set: (on: boolean) => { try { if (on) sessionStorage.setItem(WANTED, '1'); else sessionStorage.removeItem(WANTED); } catch { /* not saved */ } },
};

/** This page's place in the chat room. The connection follows the person's session in the group (see friends.ts). */
class LobbyLink {
  private state: LobbyState = { ...OFF, notices: [] };
  private readonly watchers = new Set<() => void>();
  private token = '';
  private socket: WebSocket | null = null;
  private failures = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private answer: ((go: { game: string; code: string } | null) => void) | null = null;
  private away = false;
  private noticeId = 0;
  /** Enter as soon as there is a connection: this tab was inside, or asked to be. */
  private wants = wanted.get();

  readonly get = () => this.state;
  readonly subscribe = (w: () => void) => { this.watchers.add(w); return () => { this.watchers.delete(w); }; };
  private set(change: Partial<LobbyState>): void { this.state = { ...this.state, ...change }; for (const w of this.watchers) w(); }

  follow(token: string): void {
    if (token === this.token) return;
    this.token = token;
    this.hang();
    if (!token) { this.set(OFF); this.want(false); return; }
    this.open();
  }

  private open(): void {
    const { token } = this;
    this.set({ link: 'connecting' });
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
    this.socket = socket;
    socket.onopen = () => { this.send({ t: 'hello', token }); if (this.away) this.send({ t: 'away', away: true }); if (this.wants) this.ask({ t: 'enter' }); };
    socket.onmessage = (e) => { if (this.socket === socket) this.receive(JSON.parse(String(e.data)) as ToClient); };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.hang();
      this.set({ link: 'connecting' });
      this.retry = setTimeout(() => this.open(), RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
    };
  }
  private hang(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const { socket } = this;
    this.socket = null;
    socket?.close();
    this.done(null);
  }
  private send(message: ToServer): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private receive(m: ToClient): void {
    switch (m.t) {
      case 'room': {
        this.failures = 0;
        const { inside, count, privacy, people } = m;
        this.set({ link: 'on', inside, count, privacy, people });
        const { doing } = this.state;
        if ((doing === 'enter' && inside) || (doing === 'exit' && !inside) || doing === 'privacy') this.done(null);
        break;
      }
      case 'lines': {
        const lines = m.lines.map((l) => ({ ...l, at: Date.now() - l.ago }));
        this.set({ lines: (m.fresh ? lines : [...this.state.lines, ...lines]).slice(-80) });
        if (this.state.doing === 'say' && lines.some((l) => l.me)) this.done(null);
        break;
      }
      case 'invited': this.set({ notices: this.state.notices.filter((n) => n.host !== m.from) }); this.notify({ kind: 'invite', text: `${m.nick} te invita a jugar`, host: m.from, game: m.game }); break;
      case 'joined': this.notify({ kind: 'good', text: `${m.nick} va a tu partida` }); break;
      case 'sent': this.done(null); this.notify({ kind: 'good', text: 'Invitación enviada' }); break;
      case 'go': this.done({ game: m.game, code: m.code }); break;
      case 'refused':
        if (m.ask === 'hello') return; // the list of friends gets another session and this follows it
        if (m.ask === 'enter') this.want(false);
        this.done(null);
        this.notify({ kind: 'bad', text: MESSAGES[m.code] });
    }
  }

  private want(on: boolean): void { this.wants = on; wanted.set(on); }
  private done(go: { game: string; code: string } | null): void {
    if (this.limit) clearTimeout(this.limit);
    this.limit = null;
    const { answer } = this;
    this.answer = null;
    if (this.state.doing) this.set({ doing: null, target: '' });
    answer?.(go);
  }
  /** One question at a time. */
  private ask(message: ToServer, target = ''): boolean {
    if (this.state.doing) return false;
    if (!this.send(message)) { this.notify({ kind: 'bad', text: 'No hay conexión con la Comunidad. Intenta otra vez.' }); return false; }
    this.set({ doing: message.t, target });
    this.limit = setTimeout(() => { this.done(null); this.notify({ kind: 'bad', text: 'La Comunidad no respondió. Intenta otra vez.' }); }, PATIENCE);
    return true;
  }

  /** Works before there is a connection too: it enters when it arrives. */
  enter(): void { this.want(true); if (this.state.link === 'on') this.ask({ t: 'enter' }); }
  exit(): void { this.want(false); this.ask({ t: 'exit' }); }
  say(channel: Channel, phrase: PhraseId): void { this.ask({ t: 'say', channel, phrase }); }
  setPrivacy(privacy: Privacy): void { this.ask({ t: 'privacy', privacy }); }
  invite(to: string): void { this.ask({ t: 'invite', to }, to); }
  /** The code to enter someone's match, once the server has checked that there is a seat. */
  join(host: string): Promise<{ game: string; code: string } | null> {
    return new Promise((resolve) => { if (this.ask({ t: 'join', host }, host)) this.answer = resolve; else resolve(null); });
  }
  setAway(away: boolean): void { if (away === this.away) return; this.away = away; this.send({ t: 'away', away }); }

  notify(notice: Omit<Notice, 'id'>): void {
    const id = ++this.noticeId;
    this.set({ notices: [...this.state.notices, { id, ...notice }].slice(-4) });
    setTimeout(() => this.dismiss(id), notice.kind === 'invite' ? INVITE_MS : NOTICE_MS);
  }
  dismiss(id: number): void { if (this.state.notices.some((n) => n.id === id)) this.set({ notices: this.state.notices.filter((n) => n.id !== id) }); }
}

export const lobby = new LobbyLink();
export const useLobby = (): LobbyState => useSyncExternalStore(lobby.subscribe, lobby.get);
