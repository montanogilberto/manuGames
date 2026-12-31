import type { IncomingMessage, ServerResponse } from 'node:http';
import { EVENTS, type SessionEvent } from '../shared/session.ts';
import { Limit, readBody, Refusal, STATUS, visitorAddress } from './presence.ts';

const MAX_BODY = 1024;
const FLUSH = 5_000;
/** What the backend accepts in one call. */
const BATCH = 100;
const MAX_WAITING = 1000;
const PATIENCE = 30_000;
/** The database is small and shared with other apps, and anyone can call this server. */
const PER_DAY = 5000;
const DAY = 24 * 3600_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Error messages can quote an address: its end, and anything that looks like a group or room code, is hidden. */
const clean = (message: string) => message.replace(/[#?]\S+/g, '***').replace(/(?<![\p{L}\d])[A-Z0-9]{6,8}(?![\p{L}\d])/gu, '***').slice(0, 200);

/** Copies only the known fields. null = not a valid event. */
export function sessionEventOf(raw: Record<string, unknown>): SessionEvent | null {
  const { sessionId, event, game, detail, message, durationMs, device, appVersion } = raw;
  const name = EVENTS.find((e) => e === event);
  if (!name || typeof sessionId !== 'string' || !UUID.test(sessionId)) return null;
  return {
    sessionId, event: name,
    ...(typeof game === 'string' && /^[a-z0-9-]{1,24}$/.test(game) && { game }),
    ...(typeof detail === 'string' && /^[\p{L}\d :-]{1,40}$/u.test(detail) && { detail }),
    ...(typeof message === 'string' && { message: clean(message) }),
    ...(Number.isInteger(durationMs) && (durationMs as number) >= 0 && { durationMs: durationMs as number }),
    ...((device === 'phone' || device === 'computer') && { device }),
    ...(typeof appVersion === 'string' && /^[\w.-]{1,20}$/.test(appVersion) && { appVersion }),
  };
}

export interface SessionOptions { trustProxy?: boolean; callsPerMinute?: number; perDay?: number; /** GAME_MENU_BACKEND_URL and GAME_MENU_KEY. */ env?: Record<string, string | undefined> }

/** Handles POST /api/session and passes the events on to smartloans_backend in batches. A failure there never reaches the player. */
export function sessionHandler({ trustProxy = false, callsPerMinute = 300, perDay = PER_DAY, env = process.env }: SessionOptions = {}) {
  const url = env.GAME_MENU_BACKEND_URL?.trim().replace(/\/+$/, '');
  const key = env.GAME_MENU_KEY?.trim();
  if (url && !key) throw new Error('GAME_MENU_BACKEND_URL needs GAME_MENU_KEY');
  const on = Boolean(url && key);
  const calls = new Limit(callsPerMinute);
  const address = visitorAddress(trustProxy);
  let waiting: SessionEvent[] = [];
  let sending: Promise<void> | null = null;
  let today = { count: 0, until: 0 };

  const send = async () => {
    while (waiting.length) {
      const batch = waiting.slice(0, BATCH);
      try {
        const res = await fetch(`${url}/gameMenu/events`, {
          method: 'POST', body: JSON.stringify({ events: batch }), signal: AbortSignal.timeout(PATIENCE),
          headers: { 'Content-Type': 'application/json', 'X-Game-Menu-Key': key! },
        });
        await res.body?.cancel();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        waiting = waiting.slice(batch.length);
      } catch (e) {
        console.error(`[sessions] ${waiting.length} events not sent, will retry:`, (e as Error).message);
        return;
      }
    }
  };
  /** Sends what is waiting. What fails stays for the next turn. */
  const flush = (): Promise<void> => (sending ??= send().finally(() => { sending = null; }));
  if (on) setInterval(() => void flush(), FLUSH).unref();
  else console.log('[sessions] off: set GAME_MENU_BACKEND_URL and GAME_MENU_KEY to save them');

  const add = (event: SessionEvent) => {
    const now = Date.now();
    if (now >= today.until) today = { count: 0, until: now + DAY };
    if (++today.count > perDay) { if (today.count === perDay + 1) console.error('[sessions] daily limit reached, ignoring the rest'); return; }
    if (waiting.length < MAX_WAITING) waiting.push(event);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number) => { res.writeHead(status, { 'Cache-Control': 'no-store' }); res.end(); };
    try {
      if (req.method !== 'POST') throw new Refusal('NOT_FOUND');
      calls.check(address(req));
      const event = sessionEventOf(await readBody(req, MAX_BODY));
      if (!event) throw new Refusal('BAD_REQUEST');
      if (on) add(event);
      reply(204);
    } catch (e) {
      if (!(e instanceof Refusal)) console.error('[sessions] failed:', (e as Error).message);
      if (!res.headersSent && !res.destroyed) reply(e instanceof Refusal ? STATUS[e.code] : 500);
    }
  };
  return { handle, flush };
}
