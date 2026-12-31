import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { FINISHED, WON, type CoinsAnswer, type CoinsError, type Purse } from '../shared/coins.ts';
import { isSkin, PLAIN, SKINS, type SkinId } from '../shared/skins.ts';
import { Limit, readBody, Refusal, visitorAddress } from './presence.ts';

/** To collect a prize. The page does it at once, or on the next visit if the connection was cut. */
const PRIZE_LIFE = 60 * 60_000;
const MAX_PRIZES = 20_000;
const MAX_BODY = 2048;

const STATUS: Record<CoinsError, number> = { BAD_REQUEST: 400, BAD_WALLET: 409, PRIZE_GONE: 410, NOT_ENOUGH: 409, OFF: 503, RATE_LIMITED: 429, NOT_FOUND: 404, SERVER_ERROR: 500 };
export class CoinsRefusal extends Error {
  readonly code: CoinsError;
  constructor(code: CoinsError) { super(code); this.code = code; }
}

interface Content { id: string; coins: number; owned: SkinId[] }
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

/** What a seat wins. Playing alone is not winning, and neither is a draw of everyone. */
export function prizeFor(results: { seat: number; place: number }[], seat: number): number {
  const mine = results.find((r) => r.seat === seat);
  return !mine ? 0 : mine.place === 1 && results.some((r) => r.place > 1) ? WON : FINISHED;
}

/**
 * Balances are not stored here: each browser keeps its own, signed. Going back to an old copy only undoes what was
 * bought since. Prizes do live here, so each one is paid once; a restart forgets those not collected yet.
 */
export class Coins {
  private readonly secret: string;
  private readonly now: () => number;
  /** `by`: the wallet that collected it. The same one may ask again, in case the answer was lost. */
  private readonly prizes = new Map<string, { coins: number; until: number; by: string | null }>();
  /** Without a secret there are no coins, and every skin is free. */
  constructor(secret = '', now: () => number = Date.now) {
    // The value is never shown.
    if (secret && secret.length < 32) throw new Error('COINS_SECRET needs 32 characters or more');
    this.secret = secret; this.now = now;
  }
  get on(): boolean { return this.secret !== ''; }

  private sign(body: string): Buffer { return createHmac('sha256', this.secret).update(body).digest(); }
  private pack(content: Content): Purse {
    const body = Buffer.from(JSON.stringify(content)).toString('base64url');
    return { wallet: `${body}.${this.sign(body).toString('base64url')}`, coins: content.coins, owned: content.owned };
  }
  private read(wallet: unknown): Content | null {
    if (!this.on || typeof wallet !== 'string') return null;
    const [body = '', signature = '', ...rest] = wallet.split('.');
    const given = Buffer.from(signature, 'base64url');
    const real = this.sign(body);
    if (rest.length || given.length !== real.length || !timingSafeEqual(given, real)) return null;
    const { id, coins, owned } = JSON.parse(Buffer.from(body, 'base64url').toString()) as Content;
    return { id, coins, owned: owned.filter(isSkin) };
  }
  private need(wallet: unknown): Content {
    if (!this.on) throw new CoinsRefusal('OFF');
    const content = this.read(wallet);
    if (!content) throw new CoinsRefusal('BAD_WALLET');
    return content;
  }

  /** The wallet of this browser, or a new one when it has none that is valid. */
  open(wallet: unknown): CoinsAnswer {
    if (!this.on) return { on: false };
    return { on: true, ...this.pack(this.read(wallet) ?? { id: randomBytes(12).toString('base64url'), coins: 0, owned: [] }) };
  }

  /** A prize for whoever gets this text. null when there is none. */
  prize(coins: number): string | null {
    if (!this.on || coins <= 0) return null;
    const now = this.now();
    // In order of arrival: the first ones expire first.
    for (const [id, p] of this.prizes) { if (p.until > now && this.prizes.size < MAX_PRIZES) break; this.prizes.delete(id); }
    const id = randomBytes(18).toString('base64url');
    this.prizes.set(id, { coins, until: now + PRIZE_LIFE, by: null });
    return id;
  }
  claim(wallet: unknown, id: unknown): Purse {
    const content = this.need(wallet);
    const prize = typeof id === 'string' ? this.prizes.get(id) : undefined;
    const by = digest(wallet as string);
    if (!prize || prize.until <= this.now() || (prize.by !== null && prize.by !== by)) throw new CoinsRefusal('PRIZE_GONE');
    prize.by = by;
    return this.pack({ ...content, coins: content.coins + prize.coins });
  }
  buy(wallet: unknown, skin: unknown): Purse {
    const content = this.need(wallet);
    if (!isSkin(skin)) throw new CoinsRefusal('BAD_REQUEST');
    if (skin === PLAIN || content.owned.includes(skin)) return this.pack(content);
    const { price } = SKINS[skin];
    if (content.coins < price) throw new CoinsRefusal('NOT_ENOUGH');
    return this.pack({ ...content, coins: content.coins - price, owned: [...content.owned, skin] });
  }
  /** The skin others will see: one that is not owned is replaced by the plain one. What is not a skin passes, to be refused later. */
  wears(skin: unknown, wallet: unknown): unknown {
    if (!this.on || !isSkin(skin) || skin === PLAIN) return skin;
    return this.read(wallet)?.owned.includes(skin) ? skin : PLAIN;
  }
}

/** Handles POST /api/coins/*. Wallets travel in the body and are not logged. */
export function coinsHandler(coins: Coins, { trustProxy = false, callsPerMinute = 300 } = {}) {
  const calls = new Limit(callsPerMinute);
  const address = visitorAddress(trustProxy);
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method !== 'POST') throw new CoinsRefusal('NOT_FOUND');
      calls.check(address(req));
      const { wallet, prize, skin } = await readBody(req, MAX_BODY);
      switch ((req.url ?? '').split('?')[0]) {
        case '/api/coins/open': return reply(200, coins.open(wallet));
        case '/api/coins/claim': return reply(200, coins.claim(wallet, prize));
        case '/api/coins/buy': return reply(200, coins.buy(wallet, skin));
        default: throw new CoinsRefusal('NOT_FOUND');
      }
    } catch (e) {
      const code: CoinsError = e instanceof CoinsRefusal ? e.code : e instanceof Refusal ? (e.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'BAD_REQUEST') : 'SERVER_ERROR';
      if (code === 'SERVER_ERROR') console.error('[coins] failed:', (e as Error).message);
      if (!res.headersSent && !res.destroyed) reply(STATUS[code], { error: code });
    }
  };
}
