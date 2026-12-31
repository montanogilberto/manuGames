import { useSyncExternalStore } from 'react';
import type { CoinsAnswer, CoinsError, Purse } from '../shared/coins.ts';
import { isSkin, PLAIN, type SkinId } from '../shared/skins.ts';

const WALLET = 'manugames.coins';
/** Prizes won and not collected yet, in order. */
const PRIZES = 'manugames.coins.prizes';
const PATIENCE = 15_000;
const MESSAGES: Record<CoinsError, string> = {
  BAD_REQUEST: 'No se pudo completar. Intenta otra vez.',
  BAD_WALLET: 'No se pudo leer tu saldo. Intenta otra vez.',
  PRIZE_GONE: 'Ese premio ya no está disponible.',
  NOT_ENOUGH: 'No te alcanzan las GMUs.',
  OFF: 'Las GMUs no están disponibles en este momento.',
  RATE_LIMITED: 'Demasiados intentos. Espera un minuto.',
  NOT_FOUND: 'Las GMUs no están disponibles en este momento.',
  SERVER_ERROR: 'No se pudo completar. Intenta otra vez.',
};
class CoinsProblem extends Error {
  readonly code: CoinsError | null;
  constructor(code: CoinsError | null) { super((code && MESSAGES[code]) ?? 'No hay conexión con el servidor. Intenta otra vez.'); this.code = code; }
}

export interface CoinsState {
  /** 'off': this server has no coins, and every skin is free. */
  status: 'loading' | 'on' | 'off' | 'failed';
  /** null until the balance is known. */
  purse: { coins: number; owned: SkinId[] } | null;
  doing: 'open' | 'claim' | 'buy' | null;
  error: string;
}

/** Used when the browser does not let the page save anything: it lasts for the visit. */
const memory = new Map<string, string>();
const read = (key: string): string => { try { return localStorage.getItem(key) ?? ''; } catch { return memory.get(key) ?? ''; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { memory.set(key, value); } };
function prizes(): string[] { try { const list: unknown = JSON.parse(read(PRIZES) || '[]'); return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : []; } catch { return []; } }
/** Only to show it. The server checks the signature and has the last word. */
function peek(wallet: string): CoinsState['purse'] {
  try {
    const { coins, owned } = JSON.parse(atob(wallet.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/'))) as { coins: number; owned: unknown[] };
    return Number.isInteger(coins) ? { coins, owned: owned.filter(isSkin) } : null;
  } catch { return null; }
}
async function post<T>(action: string, body: object): Promise<T> {
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`/api/coins/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(PATIENCE) });
    data = await res.json();
  } catch { throw new CoinsProblem(null); }
  if (!res.ok) throw new CoinsProblem((data as { error?: CoinsError }).error ?? null);
  return data as T;
}

/** The coins of this browser, shared by its tabs: the menu and the games. */
class CoinsStore {
  private state: CoinsState = { status: 'loading', purse: peek(read(WALLET)), doing: null, error: '' };
  private readonly watchers = new Set<() => void>();
  private line: Promise<unknown> = Promise.resolve();

  constructor() {
    addEventListener('storage', (e) => { if (e.key === WALLET) this.set({ purse: peek(read(WALLET)) }); });
  }
  readonly get = () => this.state;
  readonly subscribe = (w: () => void) => { this.watchers.add(w); return () => { this.watchers.delete(w); }; };
  private set(change: Partial<CoinsState>): void { this.state = { ...this.state, ...change }; for (const w of this.watchers) w(); }

  /** One change at a time, also between tabs: each one starts from the wallet that the last one left. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(() => (navigator.locks ? navigator.locks.request(WALLET, work) as Promise<T> : work()));
    this.line = next.catch(() => {});
    return next;
  }
  private keep({ wallet, coins, owned }: Purse): void { write(WALLET, wallet); this.set({ status: 'on', purse: { coins, owned } }); }
  /** Checks the wallet, or gets a new one. false when there are no coins here. */
  private async ready(): Promise<boolean> {
    if (this.state.status === 'on' && read(WALLET)) return true;
    const answer = await post<CoinsAnswer>('open', { wallet: read(WALLET) });
    if (answer.on) this.keep(answer); else this.set({ status: 'off' });
    return answer.on;
  }
  /** Collects what is pending, in order. When one fails for lack of connection it stays first, so it is never paid twice or lost. */
  private async collect(): Promise<void> {
    for (let [prize] = prizes(); prize; [prize] = prizes()) {
      try { this.keep(await post<Purse>('claim', { wallet: read(WALLET), prize })); } catch (e) { if ((e as CoinsProblem).code !== 'PRIZE_GONE') throw e; }
      write(PRIZES, JSON.stringify(prizes().filter((p) => p !== prize)));
    }
  }
  private async run(doing: NonNullable<CoinsState['doing']>, work: () => Promise<void>): Promise<boolean> {
    this.set({ doing, error: '' });
    try { await this.alone(work); return true; } catch (e) {
      const { code, message } = e as CoinsProblem;
      if (code === 'BAD_WALLET') write(WALLET, ''); // the next attempt starts a new one
      this.set({ error: message, ...(this.state.status === 'loading' && { status: 'failed' }) });
      return false;
    } finally { this.set({ doing: null }); }
  }

  open(): Promise<boolean> { return this.run('open', async () => { if (await this.ready()) await this.collect(); }); }
  claim(prize: string): Promise<boolean> {
    return this.run('claim', async () => { write(PRIZES, JSON.stringify([...prizes(), prize])); if (await this.ready()) await this.collect(); });
  }
  async buy(skin: SkinId): Promise<boolean> {
    if (this.state.doing) return false;
    return this.run('buy', async () => {
      if (!(await this.ready())) return;
      await this.collect();
      this.keep(await post<Purse>('buy', { wallet: read(WALLET), skin }));
    });
  }
  clearError(): void { this.set({ error: '' }); }
  /** For the server that shows this person to others. */
  wallet(): string { return read(WALLET); }
}
export const coins = new CoinsStore();
export function useCoins(): CoinsState { return useSyncExternalStore(coins.subscribe, coins.get); }
export const owns = ({ status, purse }: CoinsState, skin: SkinId): boolean => status === 'off' || skin === PLAIN || (purse?.owned.includes(skin) ?? false);
