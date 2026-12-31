import { useCallback, useEffect, useRef, useState } from 'react';
import { CATALOG } from '../shared/catalog.ts';
import type { Privacy } from '../shared/lobby.ts';
import { isGroup, isNick, randomNick, type Connected, type FriendsError, type Group, type Person } from '../shared/friends.ts';
import { isSkin, PLAIN, type SkinId } from '../shared/skins.ts';
import { coins, owns, useCoins } from './coins.ts';

const BEAT = 10_000;
/** How often to look whether the game's tab was closed. */
const WATCH = 2_000;
const PATIENCE = 15_000;

const MESSAGES: Record<FriendsError, string> = {
  BAD_REQUEST: 'No se pudo completar. Intenta otra vez.',
  GROUP_INVALID: 'Ese código de grupo no existe. Revisa que esté bien escrito.',
  GROUP_FULL: 'Ese grupo ya está lleno.',
  SERVER_BUSY: 'Hay mucha gente conectada. Intenta en unos minutos.',
  RATE_LIMITED: 'Demasiados intentos. Espera un minuto.',
  GONE: 'Se perdió la conexión. Conéctate otra vez.',
  NOT_FOUND: 'Este sitio todavía no tiene la lista de amigos.',
};
const OFFLINE = 'No hay conexión con el servidor. Intenta otra vez.';

export class ApiError extends Error {
  readonly code: FriendsError | null;
  constructor(code: FriendsError | null) { super((code && MESSAGES[code]) ?? OFFLINE); this.code = code; }
}

export async function post<T>(action: string, token: string, body: object = {}, keepalive = false, patience = PATIENCE): Promise<T> {
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`/api/friends/${action}`, {
      method: 'POST', keepalive, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      ...(!keepalive && { signal: AbortSignal.timeout(patience) }),
    });
    data = await res.json();
  } catch {
    throw new ApiError(null);
  }
  if (!res.ok) throw new ApiError((data as { error?: FriendsError }).error ?? null);
  return data as T;
}

/** The nickname and group are remembered on the device; the session only lasts as long as this tab. */
const KEY = 'manugames.friends';
const SKIN = 'manugames.skin';
const TOKEN = 'manugames.friends.token';
const read = (store: () => Storage, key: string): string => { try { return store().getItem(key) ?? ''; } catch { return ''; } };
const write = (store: () => Storage, key: string, value: string) => { try { if (value) store().setItem(key, value); else store().removeItem(key); } catch { /* not saved */ } };
const local = () => localStorage;
const session = () => sessionStorage;
function remembered(): { nick: string; group: string } {
  try {
    const { nick, group } = JSON.parse(read(local, KEY) || '{}') as { nick?: unknown; group?: unknown };
    return { nick: isNick(nick) ? nick : randomNick(), group: isGroup(group) ? group : '' };
  } catch {
    return { nick: randomNick(), group: '' };
  }
}

const savedSkin = (): SkinId => { const skin = read(local, SKIN); return isSkin(skin) ? skin : PLAIN; };

export type Doing = 'connect' | 'leave' | 'open' | 'close';

/** Who is connected in the player's group. Nobody is connected until they ask for it. */
export function useFriends() {
  const [saved] = useState(remembered);
  const token = useRef(read(session, TOKEN));
  const [on, setOn] = useState(token.current !== '');
  /** The same token, for the voice chat. */
  const [key, setKey] = useState(token.current);
  const [nick, setNick] = useState(saved.nick);
  const [group, setGroup] = useState(saved.group);
  const [chosen, setSkin] = useState(savedSkin);
  const purse = useCoins();
  /** What others see. Until the balance is known, the choice stands. */
  const skin = purse.purse === null || owns(purse, chosen) ? chosen : PLAIN;
  /** The latest choice, also for requests that were prepared before it. */
  const look = useRef(chosen);
  /** null until the first answer arrives. */
  const [people, setPeople] = useState<Person[] | null>(null);
  const [privacy, setPrivacy] = useState<Privacy>('private');
  const ticket = useRef('');
  const [lost, setLost] = useState(false);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [error, setError] = useState('');
  const game = useRef<{ id: string; tab: Window } | null>(null);
  const beating = useRef(false);
  /** Answers to questions asked before the last action are out of date. */
  const turn = useRef(0);

  // The nickname stays the same on the next visit, also without having connected.
  useEffect(() => write(local, KEY, JSON.stringify({ nick, group })), [nick, group]);

  const show = useCallback((g: Group) => {
    setPeople(g.people); setNick(g.nick); setGroup(g.group); setPrivacy(g.privacy); ticket.current = g.ticket; setLost(false);
  }, []);
  const enter = useCallback((c: Connected) => {
    token.current = c.token;
    write(session, TOKEN, c.token);
    write(local, KEY, JSON.stringify({ nick: c.nick, group: c.group }));
    show(c); setKey(c.token); setOn(true);
  }, [show]);
  const exit = useCallback(() => {
    token.current = '';
    write(session, TOKEN, '');
    setKey(''); setOn(false); setPeople(null); setLost(false);
  }, []);

  const beat = useCallback(async () => {
    if (!token.current || beating.current) return;
    beating.current = true;
    const mine = turn.current;
    const sent = look.current;
    try {
      const g = await post<Group>('beat', token.current, { game: game.current?.id ?? null, skin: sent, wallet: coins.wallet() });
      if (mine === turn.current) show(g);
    } catch (e) {
      if (mine !== turn.current) return;
      if ((e as ApiError).code !== 'GONE') { setLost(true); return; }
      // The server restarted, or the device slept for a while: come back as the same person.
      const { nick: sameNick, group: sameGroup } = remembered();
      try {
        const c = await post<Connected>('connect', '', { nick: sameNick, skin: look.current, wallet: coins.wallet(), ...(sameGroup && { group: sameGroup }) });
        if (mine === turn.current) enter(c); else void post('leave', c.token).catch(() => {});
      } catch { if (mine === turn.current) setLost(true); }
    } finally {
      beating.current = false;
      if (sent !== look.current) void beat(); // changed while asking
    }
  }, [enter, show]);

  useEffect(() => {
    if (!on) return;
    void beat();
    const timer = setInterval(() => void beat(), BEAT);
    const watch = setInterval(() => { if (game.current?.tab.closed) { game.current = null; void beat(); } }, WATCH);
    const visible = () => { if (!document.hidden) void beat(); };
    const goodbye = () => { if (token.current) void post('away', token.current, {}, true).catch(() => {}); };
    const back = (e: PageTransitionEvent) => { if (e.persisted) void beat(); };
    document.addEventListener('visibilitychange', visible);
    addEventListener('pagehide', goodbye);
    addEventListener('pageshow', back);
    return () => {
      clearInterval(timer); clearInterval(watch);
      document.removeEventListener('visibilitychange', visible);
      removeEventListener('pagehide', goodbye);
      removeEventListener('pageshow', back);
    };
  }, [on, beat]);

  /** One action at a time; its button shows a spinner meanwhile. */
  const run = async (what: Doing, action: () => Promise<void>): Promise<boolean> => {
    if (doing) return false;
    setDoing(what); setError('');
    turn.current++;
    try { await action(); return true; } catch (e) {
      if ((e as ApiError).code === 'GONE') exit();
      setError((e as Error).message);
      return false;
    } finally { turn.current++; setDoing(null); }
  };

  return {
    on, session: key, nick, skin, /** Kept even when it is not owned here: an account may have it on another device. */ chosen, group, privacy, people, lost, doing, error,
    /** Asks for the list now, without waiting for the next turn. */
    refresh: beat,
    clearError: () => setError(''),
    shuffle: (): string => { const next = randomNick(); setNick(next); return next; },
    /** Only while not connected: the group already knows this person by another. */
    rename: setNick,
    /** Seen at once here; the others see it when the server answers. */
    setSkin: (id: SkinId) => { look.current = id; setSkin(id); write(local, SKIN, id); void beat(); },
    connect: (code: string) => run('connect', async () => enter(await post<Connected>('connect', token.current, { nick, skin: look.current, wallet: coins.wallet(), ...(code && { group: code }) }))),
    leave: () => run('leave', async () => { await post('leave', token.current); game.current = null; exit(); }),
    openRoom: (id: string, code: string, who: Privacy) => run('open', async () => show(await post<Group>('open', token.current, { game: id, code, privacy: who }))),
    closeRoom: () => run('close', async () => show(await post<Group>('close', token.current))),
    /** An empty tab for a game. Browsers only allow it during a click, before knowing the address. null when they refuse. */
    tab: (): Window | null => {
      const tab = window.open('about:blank', '_blank');
      if (tab) tab.opener = null;
      return tab;
    },
    /** Opens a game in its own tab, so this one keeps the player connected, and their voice. */
    play: (id: string, url: string, tab: Window): void => {
      // The ticket goes after the #, which is never sent to servers or written in their records.
      const address = CATALOG[id]?.reports && ticket.current ? `${url}${url.includes('#') ? '&' : '#'}mg=${ticket.current}` : url;
      tab.location.replace(address);
      game.current = { id, tab };
      void beat();
    },
  };
}
export type Friends = ReturnType<typeof useFriends>;
