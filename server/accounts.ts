import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isCode, newCode, profileOf, type AccountError, type Profile } from '../shared/account.ts';
import { Limit, readBody, Refusal, visitorAddress } from './presence.ts';

const MAX_BODY = 4096;
const PATIENCE = 20_000;
const DAY = 24 * 3600_000;
/** The database is small and shared with other apps, and anyone can call this server. */
const NEW_PER_DAY = 500;

type Action = 'create' | 'open' | 'save' | 'remove';
/** Where accounts are kept. Returns the profile, or null when no account has that hash. */
export type Store = (action: Action, codeHash: string, profile?: Profile) => Promise<Profile | null>;

/** The code never leaves this server: only its hash is kept. Being random and long, it needs no salt. */
const hashOf = (code: string) => createHash('sha256').update(code).digest('hex');

class No extends Error { readonly code: AccountError; constructor(code: AccountError) { super(code); this.code = code; } }
const STATUS: Record<AccountError, number> = { BAD_REQUEST: 400, BAD_CODE: 401, RATE_LIMITED: 429, UNAVAILABLE: 503 };

export function backendStore(url: string, key: string): Store {
  return async (action, codeHash, profile) => {
    const res = await fetch(`${url}/gamePlayers`, {
      method: 'POST', body: JSON.stringify({ gamePlayers: [{ action, codeHash, ...profile }] }), signal: AbortSignal.timeout(PATIENCE),
      headers: { 'Content-Type': 'application/json', 'X-Game-Menu-Key': key },
    });
    const body = await res.json().catch(() => null) as { code?: unknown; detail?: unknown; gamePlayers?: unknown[] } | null;
    // An old backend also answers 404, without this code: that is not "wrong code".
    if (res.status === 404 && body?.code === 'NOT_FOUND') return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (action === 'remove') return profile ?? { nick: '', skin: 'clasica', favorites: [], recent: [] };
    const saved = profileOf(body?.gamePlayers?.[0]);
    if (!saved) throw new Error('unexpected answer');
    return saved;
  };
}

/** For trying it out without a backend. Forgotten on restart. */
export function memoryStore(): Store {
  const rows = new Map<string, Profile>();
  return async (action, hash, profile) => {
    const row = rows.get(hash) ?? null;
    if (action === 'create' || (action === 'save' && row)) { rows.set(hash, profile!); return profile!; }
    if (action === 'remove') rows.delete(hash);
    return row;
  };
}

export interface AccountOptions { trustProxy?: boolean; perMinute?: number; createsPerMinute?: number; newPerDay?: number; /** GAME_MENU_BACKEND_URL and GAME_MENU_KEY. */ env?: Record<string, string | undefined>; /** Instead of the backend. */ store?: Store }

/** Handles POST /api/account/*. The code travels in a header, never in the address, and is not logged. */
export function accountHandler({ trustProxy = false, perMinute = 60, createsPerMinute = 5, newPerDay = NEW_PER_DAY, env = process.env, store: given }: AccountOptions = {}) {
  const url = env.GAME_MENU_BACKEND_URL?.trim().replace(/\/+$/, '');
  const key = env.GAME_MENU_KEY?.trim();
  const store = url && key ? backendStore(url, key) : given ?? null;
  const calls = new Limit(perMinute);
  const creates = new Limit(createsPerMinute);
  const address = visitorAddress(trustProxy);
  let today = { count: 0, until: 0 };

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    try {
      const action = /^\/api\/account\/(create|open|save|remove)$/.exec((req.url ?? '').split('?')[0]!)?.[1] as Action | undefined;
      if (req.method !== 'POST' || !action) throw new No('BAD_REQUEST');
      calls.check(address(req));
      const body = await readBody(req, MAX_BODY);
      const profile = action === 'create' || action === 'save' ? profileOf(body.profile) : undefined;
      if (profile === null) throw new No('BAD_REQUEST');
      const code = action === 'create' ? newCode() : /^Bearer (\w+)$/.exec(req.headers.authorization ?? '')?.[1];
      if (!isCode(code)) throw new No('BAD_CODE');
      if (!store) throw new No('UNAVAILABLE');
      if (action === 'create') {
        creates.check(address(req));
        const now = Date.now();
        if (now >= today.until) today = { count: 0, until: now + DAY };
        if (++today.count > newPerDay) throw new No('RATE_LIMITED');
      }
      const saved = await store(action, hashOf(code), profile);
      if (!saved) throw new No('BAD_CODE');
      return reply(action === 'create' ? 201 : 200, action === 'create' ? { code, profile: saved } : action === 'open' ? { profile: saved } : {});
    } catch (e) {
      const error: AccountError = e instanceof No ? e.code : e instanceof Refusal ? (e.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'BAD_REQUEST') : 'UNAVAILABLE';
      if (error === 'UNAVAILABLE' && store) console.error('[accounts] failed:', (e as Error).message);
      if (!res.headersSent && !res.destroyed) reply(STATUS[error], { error });
    }
  };
}
