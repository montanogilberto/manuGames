import type { SessionEvent } from '../shared/session.ts';

/** One visit per tab: it survives reloads and coming back from a game. After this long away, it is a new one. */
const KEY = 'manugames.session';
const LIFE = 4 * 3600_000;
const MAX_ERRORS = 5;

const device = matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer';
let id = '';
let shownAt = Date.now();
let errors = 0;
const down = new Set<string>();

function touch(): 'session_start' | 'session_resume' {
  let known = false;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { id?: unknown; at?: unknown } | null;
    if (typeof saved?.id === 'string' && Date.now() - Number(saved.at) < LIFE) { id = saved.id; known = true; }
  } catch { /* starts a new one */ }
  // randomUUID only exists on https and localhost.
  if (!known) id = crypto.randomUUID?.() ?? '';
  save();
  return known ? 'session_resume' : 'session_start';
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() })); } catch { /* lasts until the page closes */ } }

/** Tells the server without waiting for it: the player never notices if it fails. */
export function record(event: SessionEvent['event'], more: Pick<SessionEvent, 'game' | 'detail' | 'message' | 'durationMs'> = {}) {
  if (!id) return;
  save();
  const body: SessionEvent = { sessionId: id, event, device, appVersion: __APP_VERSION__, ...more };
  // keepalive: it still arrives when the page is closing or a game is opening.
  void fetch('/api/session', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
}

/** A game that does not answer, once per page. Without internet it is not the game's fault. */
export function recordDown(game: string) {
  if (!navigator.onLine || down.has(game)) return;
  down.add(game);
  record('game_down', { game });
}

function recordError(message: string) { if (errors++ < MAX_ERRORS) record('client_error', { message: message.slice(0, 200) }); }

export function startSession() {
  const enter = () => { shownAt = Date.now(); record(touch()); };
  enter();
  addEventListener('pagehide', () => record('session_leave', { durationMs: Date.now() - shownAt }));
  addEventListener('pageshow', (e) => { if (e.persisted) enter(); });
  addEventListener('error', (e) => recordError(e.message));
  addEventListener('unhandledrejection', (e) => recordError(String((e.reason as Error | undefined)?.message ?? e.reason)));
}
