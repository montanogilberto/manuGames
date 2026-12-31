import { useEffect, useState } from 'react';
import type { Game } from './games.ts';
import { recordDown } from './session.ts';

/** The page is the part after #: '' is home, 'favoritos', 'chat', 'comunidad', 'amigos', 'perfil', 'grupo/<code>', 'cuenta/<code>', or 'juego/<id>'. */
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const change = () => { setRoute(read()); scrollTo(0, 0); };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return route;
}

function load(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** A list of ids remembered on this device. Private browsing may refuse to save; the list then lasts for the visit. */
export function useSavedList(key: string) {
  const [list, setList] = useState(() => load(key));
  const save = (next: string[]) => {
    setList(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* not saved */ }
  };
  return [list, save] as const;
}

export type Status = 'checking' | 'up' | 'down';

const POLL = 30_000;
/** A sleeping Azure app can take this long to answer its first request. */
const PATIENCE = 45_000;

/** Whether each game answers. Its icon is loaded as an image because that works across sites and fails on error pages. */
function answers(url: string) {
  return new Promise<boolean>((resolve) => {
    const image = new Image();
    const done = (up: boolean) => { clearTimeout(timer); image.onload = image.onerror = null; resolve(up); };
    const timer = setTimeout(() => done(false), PATIENCE);
    image.onload = () => done(true);
    image.onerror = () => done(false);
    image.src = `${url}/icon.svg?t=${Date.now()}`;
  });
}

/** People in the game's rooms, or null when the game does not say (an older version, or it is down). */
async function countPlayers(url: string): Promise<number | null> {
  try {
    const res = await fetch(`${url}/api/online`, { signal: AbortSignal.timeout(PATIENCE), cache: 'no-store' });
    const { players } = await res.json() as { players?: unknown };
    return res.ok && Number.isInteger(players) && (players as number) >= 0 ? players as number : null;
  } catch {
    return null;
  }
}

/** The games that live in this site share one server, and one answer. */
async function liveHere(id: string): Promise<[up: boolean, players: number | null]> {
  try {
    const res = await fetch('/api/arcade/online', { signal: AbortSignal.timeout(PATIENCE), cache: 'no-store' });
    const players = (await res.json() as Record<string, unknown>)[id];
    return [res.ok, typeof players === 'number' ? players : null];
  } catch {
    return [false, null];
  }
}

export interface Live { status: Status; players: number | null }
const UNKNOWN: Live = { status: 'checking', players: null };

/** Server status and people online of each game, refreshed while the page is visible. */
export function useLive(games: Game[]) {
  const [live, setLive] = useState<Record<string, Live>>({});
  useEffect(() => {
    let mounted = true;
    const pending = new Set<string>();
    const check = () => {
      if (document.hidden) return;
      for (const { id, url, here } of games) {
        if (pending.has(id)) continue;
        pending.add(id);
        void (here ? liveHere(id) : Promise.all([answers(url), countPlayers(url)])).then(([up, players]) => {
          pending.delete(id);
          if (!up) recordDown(id);
          if (mounted) setLive((all) => ({ ...all, [id]: { status: up ? 'up' : 'down', players: up ? players : null } }));
        });
      }
    };
    check();
    const poll = setInterval(check, POLL);
    document.addEventListener('visibilitychange', check);
    return () => { mounted = false; clearInterval(poll); document.removeEventListener('visibilitychange', check); };
  }, [games]);
  return (id: string): Live => live[id] ?? UNKNOWN;
}
