import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EFFECTS, isEffect, SLOTS_OF, type EffectId } from '../shared/arcade/effects.ts';
import { advance, isLook, levelOf, lookOf, newProgress, ownsLook, type LookId, type News, type Played, type Progress } from '../shared/arcade/progress.ts';
import { isArcade, type ArcadeId } from '../shared/arcade/protocol.ts';
import { FINISHED, WON, type CoinsAnswer, type CoinsError, type Purse } from '../shared/coins.ts';
import { isSkin, PLAIN, SKINS, type SkinId } from '../shared/skins.ts';
import { Limit, readBody, Refusal, visitorAddress } from './presence.ts';

/** To collect a prize. The page does it at once, or on the next visit if the connection was cut. */
const PRIZE_LIFE = 60 * 60_000;
const MAX_PRIZES = 20_000;
/** A wallet with everything in it takes about half. */
const MAX_BODY = 4096;

const STATUS: Record<CoinsError, number> = { BAD_REQUEST: 400, BAD_WALLET: 409, PRIZE_GONE: 410, NOT_ENOUGH: 409, OFF: 503, RATE_LIMITED: 429, NOT_FOUND: 404, SERVER_ERROR: 500 };
export class CoinsRefusal extends Error {
  readonly code: CoinsError;
  constructor(code: CoinsError) { super(code); this.code = code; }
}

interface Content { id: string; coins: number; owned: SkinId[]; effects: EffectId[]; using: EffectId[]; games: Partial<Record<ArcadeId, Progress>> }
/** What others may see of someone in a game. */
export interface Card { level: number; look: LookId; /** Stages passed. */ stage: number; /** Looks of their powers. */ effects: EffectId[] }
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
  private readonly prizes = new Map<string, { coins: number; until: number; by: string | null; played: Played | null }>();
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
    return { wallet: `${body}.${this.sign(body).toString('base64url')}`, coins: content.coins, owned: content.owned, effects: content.effects, using: content.using, games: content.games };
  }
  private read(wallet: unknown): Content | null {
    if (!this.on || typeof wallet !== 'string') return null;
    const [body = '', signature = '', ...rest] = wallet.split('.');
    const given = Buffer.from(signature, 'base64url');
    const real = this.sign(body);
    if (rest.length || given.length !== real.length || !timingSafeEqual(given, real)) return null;
    // A wallet from before the effects has none.
    const { id, coins, owned, effects = [], using = [], games = {} } = JSON.parse(Buffer.from(body, 'base64url').toString()) as Content;
    return { id, coins, owned: owned.filter(isSkin), effects: effects.filter(isEffect), using: using.filter(isEffect), games };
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
    return { on: true, ...this.pack(this.read(wallet) ?? { id: randomBytes(12).toString('base64url'), coins: 0, owned: [], effects: [], using: [], games: {} }) };
  }

  /** A prize for whoever gets this text, with the match that won it. null when there is none. */
  prize(coins: number, played: Played | null = null): string | null {
    if (!this.on || coins <= 0) return null;
    const now = this.now();
    // In order of arrival: the first ones expire first.
    for (const [id, p] of this.prizes) { if (p.until > now && this.prizes.size < MAX_PRIZES) break; this.prizes.delete(id); }
    const id = randomBytes(18).toString('base64url');
    this.prizes.set(id, { coins, until: now + PRIZE_LIFE, by: null, played });
    return id;
  }
  claim(wallet: unknown, id: unknown): Purse {
    const content = this.need(wallet);
    const prize = typeof id === 'string' ? this.prizes.get(id) : undefined;
    const by = digest(wallet as string);
    if (!prize || prize.until <= this.now() || (prize.by !== null && prize.by !== by)) throw new CoinsRefusal('PRIZE_GONE');
    prize.by = by;
    const { played } = prize;
    if (!played) return this.pack({ ...content, coins: content.coins + prize.coins });
    const { progress, news }: { progress: Progress; news: News } = advance(content.games[played.game], played);
    return { ...this.pack({ ...content, coins: content.coins + prize.coins + news.coins, games: { ...content.games, [played.game]: progress } }), news };
  }
  buy(wallet: unknown, skin: unknown): Purse {
    const content = this.need(wallet);
    if (!isSkin(skin)) throw new CoinsRefusal('BAD_REQUEST');
    if (skin === PLAIN || content.owned.includes(skin)) return this.pack(content);
    const { price } = SKINS[skin];
    if (content.coins < price) throw new CoinsRefusal('NOT_ENOUGH');
    return this.pack({ ...content, coins: content.coins - price, owned: [...content.owned, skin] });
  }
  /** Puts on a look in one game. If it is sold and not owned yet, it is bought first. */
  look(wallet: unknown, game: unknown, look: unknown): Purse {
    const content = this.need(wallet);
    if (!isArcade(game) || !isLook(look)) throw new CoinsRefusal('BAD_REQUEST');
    const mine = content.games[game] ?? newProgress();
    if (ownsLook(mine, look)) return this.pack({ ...content, games: { ...content.games, [game]: { ...mine, on: look } } });
    const { price } = lookOf(look);
    if (!price) throw new CoinsRefusal('BAD_REQUEST');
    if (content.coins < price) throw new CoinsRefusal('NOT_ENOUGH');
    return this.pack({ ...content, coins: content.coins - price, games: { ...content.games, [game]: { ...mine, k: [...mine.k, look], on: look } } });
  }
  /** Puts on another look for a power, instead of the one it had, or takes it off. If it is not owned yet, it is bought first. */
  effect(wallet: unknown, effect: unknown, on: unknown): Purse {
    const content = this.need(wallet);
    if (!isEffect(effect) || typeof on !== 'boolean') throw new CoinsRefusal('BAD_REQUEST');
    if (!on) return this.pack({ ...content, using: content.using.filter((e) => e !== effect) });
    const { slot, price } = EFFECTS[effect];
    const using = [...content.using.filter((e) => EFFECTS[e].slot !== slot), effect];
    if (content.effects.includes(effect)) return this.pack({ ...content, using });
    if (content.coins < price) throw new CoinsRefusal('NOT_ENOUGH');
    return this.pack({ ...content, coins: content.coins - price, effects: [...content.effects, effect], using });
  }
  /** Someone in a game, from their wallet. null when it cannot be read. */
  card(wallet: unknown, game: ArcadeId): Card | null {
    const content = this.read(wallet);
    if (!content) return null;
    const p = content.games[game] ?? newProgress();
    return { level: levelOf(p.x).level, look: isLook(p.on) && ownsLook(p, p.on) ? p.on : 'clasico', stage: p.s, effects: content.using.filter((e) => SLOTS_OF[game].includes(EFFECTS[e].slot)) };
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
      const { wallet, prize, skin, game, look, effect, on } = await readBody(req, MAX_BODY);
      switch ((req.url ?? '').split('?')[0]) {
        case '/api/coins/open': return reply(200, coins.open(wallet));
        case '/api/coins/claim': return reply(200, coins.claim(wallet, prize));
        case '/api/coins/buy': return reply(200, coins.buy(wallet, skin));
        case '/api/coins/look': return reply(200, coins.look(wallet, game, look));
        case '/api/coins/effect': return reply(200, coins.effect(wallet, effect, on));
        default: throw new CoinsRefusal('NOT_FOUND');
      }
    } catch (e) {
      const code: CoinsError = e instanceof CoinsRefusal ? e.code : e instanceof Refusal ? (e.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'BAD_REQUEST') : 'SERVER_ERROR';
      if (code === 'SERVER_ERROR') console.error('[coins] failed:', (e as Error).message);
      if (!res.headersSent && !res.destroyed) reply(STATUS[code], { error: code });
    }
  };
}
