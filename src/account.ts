import { useCallback, useEffect, useRef, useState } from 'react';
import { isCode, profileOf, type AccountError, type Profile } from '../shared/account.ts';

const KEY = 'manugames.account';
const PATIENCE = 25_000;
/** Several changes in a row are saved together. */
const SETTLE = 1200;
const RETRY = 30_000;

const MESSAGES: Record<AccountError, string> = {
  BAD_REQUEST: 'No se pudo completar. Intenta otra vez.',
  BAD_CODE: 'No hay ninguna cuenta con ese código. Revisa que esté bien escrito.',
  RATE_LIMITED: 'Demasiados intentos. Espera unos minutos.',
  UNAVAILABLE: 'Las cuentas no están disponibles en este momento. Intenta más tarde.',
};
class AccountProblem extends Error {
  readonly code: AccountError | null;
  constructor(code: AccountError | null) { super((code && MESSAGES[code]) ?? 'No hay conexión con el servidor. Intenta otra vez.'); this.code = code; }
}

async function post(action: string, code: string, profile?: Profile): Promise<{ code?: string; profile?: Profile }> {
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`/api/account/${action}`, {
      method: 'POST', body: JSON.stringify(profile ? { profile } : {}), signal: AbortSignal.timeout(PATIENCE),
      headers: { 'Content-Type': 'application/json', ...(code && { Authorization: `Bearer ${code}` }) },
    });
    data = await res.json();
  } catch { throw new AccountProblem(null); }
  if (!res.ok) throw new AccountProblem((data as { error?: AccountError }).error ?? null);
  return data as { code?: string; profile?: Profile };
}

/** `dirty`: something changed here that the account does not have yet. */
interface Saved { code: string; nick: string; dirty: boolean }
const NONE: Saved = { code: '', nick: '', dirty: false };
function load(): Saved {
  try {
    const { code, nick, dirty } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return isCode(code) && typeof nick === 'string' ? { code, nick, dirty: dirty === true } : NONE;
  } catch { return NONE; }
}
const store = (saved: Saved) => { try { if (saved.code) localStorage.setItem(KEY, JSON.stringify(saved)); else localStorage.removeItem(KEY); } catch { /* lasts for the visit */ } };

const pack = ({ nick, skin, favorites, recent }: Profile): Profile => ({ nick, skin, favorites: favorites.slice(0, 30), recent: recent.slice(0, 30) });
const same = (a: Profile | null, b: Profile) => JSON.stringify(a) === JSON.stringify(b);

export type AccountDoing = 'create' | 'enter' | 'exit' | 'remove';

/** The account of this device, if any. What changes here is saved on its own; `apply` shows what the account had. */
export function useAccount(here: Profile, apply: (profile: Profile) => void) {
  const [saved, setSaved] = useState(load);
  const [doing, setDoing] = useState<AccountDoing | null>(null);
  const [error, setError] = useState('');
  const [sync, setSync] = useState<'opening' | 'saving' | 'saved' | 'failed'>(saved.code ? 'opening' : 'saved');
  const [attempt, setAttempt] = useState(0);
  /** What the account has. null = not known yet. */
  const kept = useRef<Profile | null>(null);
  const { code } = saved;
  // While in a group the nickname can be another one, when someone already had it: the account keeps its own.
  const now = pack(code ? { ...here, nick: saved.nick } : here);
  const latest = useRef(now);
  latest.current = now;
  const first = useRef(now);
  const show = useRef(apply);
  show.current = apply;

  const change = useCallback((next: Saved) => { store(next); setSaved(next); }, []);
  const forget = useCallback(() => { kept.current = null; change(NONE); }, [change]);
  const failed = useCallback((e: unknown) => {
    if ((e as AccountProblem).code === 'BAD_CODE') { forget(); setError('Esa cuenta ya no existe. Tu perfil sigue en este navegador.'); } else setSync('failed');
  }, [forget]);
  const use = useCallback((newCode: string, profile: Profile, merged = profile) => {
    kept.current = profile;
    change({ code: newCode, nick: merged.nick, dirty: !same(profile, merged) });
    setSync('saved');
    show.current(merged);
  }, [change]);

  // On arriving: what the account has, unless there is something here that it lacks.
  useEffect(() => {
    if (!code || kept.current || saved.dirty) return;
    let current = true;
    setSync('opening');
    const timer = setTimeout(async () => {
      try {
        const { profile } = await post('open', code);
        if (!current || !profile) return;
        const mine = pack(profile);
        if (same(first.current, latest.current)) use(code, mine);
        else { kept.current = mine; setSync('saved'); setAttempt((n) => n + 1); }
      } catch (e) { if (current) { failed(e); setTimeout(() => { if (current) setAttempt((n) => n + 1); }, RETRY); } }
    });
    return () => { current = false; clearTimeout(timer); };
  }, [code, saved.dirty, attempt, use, failed]);

  const text = JSON.stringify(now);
  useEffect(() => {
    if (!code || doing || (!kept.current && !saved.dirty) || same(kept.current, latest.current)) return;
    if (!saved.dirty) { change({ ...saved, dirty: true }); return; }
    let current = true;
    const timer = setTimeout(async () => {
      const sent = latest.current;
      setSync('saving');
      try {
        await post('save', code, sent);
        if (!current) return; // changed meanwhile: it is saved again
        kept.current = sent;
        change({ code, nick: sent.nick, dirty: false });
        setSync('saved');
      } catch (e) { if (current) { failed(e); setTimeout(() => { if (current) setAttempt((n) => n + 1); }, RETRY); } }
    }, SETTLE);
    return () => { current = false; clearTimeout(timer); };
  }, [text, code, saved, attempt, doing, change, failed]);

  // Coming back to this page: another device may have changed something.
  useEffect(() => {
    if (!code) return;
    const visible = async () => {
      if (document.hidden || !kept.current || !same(kept.current, latest.current)) return;
      const before = latest.current;
      try {
        const { profile } = await post('open', code);
        if (profile && same(before, latest.current) && !same(before, pack(profile))) use(code, pack(profile));
      } catch (e) { if ((e as AccountProblem).code === 'BAD_CODE') failed(e); }
    };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [code, use, failed]);

  /** One action at a time; its button shows a spinner meanwhile. */
  const run = async (what: AccountDoing, action: () => Promise<void>): Promise<boolean> => {
    if (doing) return false;
    setDoing(what); setError('');
    try { await action(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setDoing(null); }
  };

  return {
    code, nick: saved.nick, doing, error,
    // What was just changed waits a moment before being sent: it is not saved yet.
    sync: saved.dirty && sync === 'saved' ? 'saving' as const : sync,
    clearError: () => setError(''),
    rename: (nick: string) => { if (code) change({ ...saved, nick, dirty: true }); },
    create: () => run('create', async () => {
      const made = await post('create', '', latest.current);
      if (!isCode(made.code)) throw new AccountProblem(null);
      use(made.code, latest.current);
    }),
    /** The favorites of this device are added to those of the account. */
    enter: (typed: string) => run('enter', async () => {
      const profile = profileOf((await post('open', typed)).profile);
      if (!profile) throw new AccountProblem(null);
      const mine = pack(profile);
      const both = (a: string[], b: string[]) => [...new Set([...a, ...b])];
      use(typed, mine, pack({ ...mine, favorites: both(mine.favorites, latest.current.favorites), recent: both(mine.recent, latest.current.recent) }));
    }),
    exit: () => run('exit', async () => {
      if (saved.dirty) await post('save', code, latest.current);
      forget();
    }),
    remove: () => run('remove', async () => { await post('remove', code); forget(); }),
  };
}
export type Account = ReturnType<typeof useAccount>;
