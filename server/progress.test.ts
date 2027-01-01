import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { EFFECT_IDS, EFFECTS } from '../shared/arcade/effects.ts';
import { advance, campaignDone, CAMPAIGN_COINS, dayOf, eventOf, EVENTS, goalsOf, isLook, levelOf, LOOKS, LOOPS, newProgress, ownsLook, reached, STAGE_COINS, stageOf, TOP_LEVEL, type Played } from '../shared/arcade/progress.ts';
import { optionsOf, SETTINGS, type ArcadeId, type FromArcade } from '../shared/arcade/protocol.ts';
import { KINDS } from './arcade/kinds.ts';
import { Rooms, type Kind } from './arcade/rooms.ts';
import { SKINS } from '../shared/skins.ts';
import { Coins } from './coins.ts';
import { Presence } from './presence.ts';

const GAMES = Object.keys(SETTINGS) as ArcadeId[];
const SECRET = 'a-secret-only-for-these-tests-0123';
/** A week whose event gives nothing here. */
const DAY = Array.from({ length: 40 }, (_, i) => 20_000 + i).find((d) => !eventOf(d).friends && !eventOf(d).games.includes('mesagmo'))!;
const played = (more: Partial<Played> = {}): Played => ({ game: 'mesagmo', day: DAY, won: false, score: 0, together: false, stage: null, ...more });
const open = (coins: Coins) => { const a = coins.open(''); assert.ok(a.on); return a; };

test('every game has a campaign that can be played, and its league gets harder', () => {
  for (const game of GAMES) {
    const { stages } = LOOPS[game];
    assert.ok(stages.length >= 8, game);
    for (const s of stages) {
      for (const [name, value] of Object.entries(s.options)) assert.ok(Object.hasOwn(SETTINGS[game][name]!.values, value), `${game} ${s.name}: ${name} ${value}`);
      assert.equal(optionsOf(game, { ...s.options, bots: 'si' }).play, s.options.play);
      assert.ok(s.aim.win || s.aim.place || s.aim.score);
      const kind = KINDS[game];
      const options = optionsOf(game, { ...s.options, bots: 'si' });
      const seats = kind.seats(options, 1);
      assert.ok(seats, `${game} ${s.name} can be played alone`);
    }
    const [near, far] = [stageOf(game, stages.length), stageOf(game, stages.length + 40)];
    assert.ok(far.skill > near.skill && far.skill <= 1);
  }
});

test('levels go up to the last one', () => {
  assert.deepEqual(levelOf(0), { level: 1, have: 0, need: 60 });
  assert.equal(levelOf(59).level, 1);
  assert.equal(levelOf(60).level, 2);
  assert.equal(levelOf(1e9).level, TOP_LEVEL);
});

test('a match gives experience: more for winning and for playing with someone', () => {
  const xp = (m: Partial<Played>) => advance(undefined, played(m)).news.xp;
  assert.ok(xp({ won: true }) > xp({}));
  assert.ok(xp({ together: true }) > xp({}));
  assert.equal(xp({ score: 1e9 }), xp({ score: 1e6 }), 'with a limit');
  const day = 20_000 + EVENTS.length * 7;
  const event = Array.from({ length: 60 }, (_, i) => day + i).find((d) => eventOf(d).games.includes('mesagmo'))!;
  assert.equal(xp({ day: event }), 2 * xp({}));
});

test('goals are paid once and start again the next day', () => {
  for (const game of GAMES) for (let day = DAY; day < DAY + 6; day++) {
    const goals = goalsOf(game, day);
    let p = newProgress();
    let met = 0;
    for (let i = 0; i < 6; i++) { const r = advance(p, played({ game, day, won: true, together: true, score: 200 })); p = r.progress; met += r.news.goals.length; }
    assert.equal(met, 3, `${game} ${day}`);
    assert.deepEqual(p.g, goals.map((g) => g.need));
    assert.equal(advance(p, played({ game, day: day + 1 })).progress.g[0], 1);
  }
  assert.equal(dayOf(Date.UTC(2026, 0, 2, 5, 59)) + 1, dayOf(Date.UTC(2026, 0, 2, 6)), 'midnight in central Mexico');
});

test('only the next stage counts, and the last one opens a look', () => {
  let p = newProgress();
  assert.equal(advance(p, played({ stage: 3 })).progress.s, 0);
  let coins = 0;
  for (let stage = 0; stage < 8; stage++) { const r = advance(p, played({ stage, day: DAY })); p = r.progress; coins += r.news.stage ? STAGE_COINS : 0; if (stage === 7) { assert.ok(r.news.looks.includes('campeon')); assert.ok(r.news.coins >= STAGE_COINS + CAMPAIGN_COINS); } }
  assert.equal(coins, 8 * STAGE_COINS);
  assert.ok(campaignDone('mesagmo', p) && ownsLook(p, 'campeon'));
  assert.equal(advance(p, played({ stage: 0 })).news.stage, null, 'an old one is not paid again');
  assert.ok(reached({ win: true, score: 3 }, { won: true, place: 1, score: 3 }));
  assert.ok(!reached({ win: true, score: 3 }, { won: true, place: 1, score: 2 }));
  assert.ok(!reached({ place: 2 }, { won: false, place: 3, score: 9 }));
});

test('looks: won ones are free, sold ones cost GMUs, and the server has the last word', () => {
  const coins = new Coins(SECRET);
  let { wallet } = open(coins);
  const refused = (error: string) => (e: Error) => (e as Error & { code: string }).code === error;
  assert.throws(() => coins.look(wallet, 'golgmo', 'coral'), refused('BAD_REQUEST'), 'needs a level');
  assert.throws(() => coins.look(wallet, 'golgmo', 'neon'), refused('NOT_ENOUGH'));
  assert.throws(() => coins.look(wallet, 'golgmo', 'toString'), refused('BAD_REQUEST'));
  assert.throws(() => coins.look(wallet, 'toString', 'neon'), refused('BAD_REQUEST'));
  wallet = coins.claim(wallet, coins.prize(LOOKS.neon.price)).wallet;
  const bought = coins.look(wallet, 'golgmo', 'neon');
  assert.equal(bought.coins, 0);
  assert.equal(coins.card(bought.wallet, 'golgmo')!.look, 'neon');
  assert.equal(coins.card(bought.wallet, 'kartgmo')!.look, 'clasico', 'one per game');
  assert.equal(coins.look(coins.look(bought.wallet, 'golgmo', 'clasico').wallet, 'golgmo', 'neon').coins, 0, 'not paid twice');
  assert.equal(coins.card('x.y', 'golgmo'), null);
  assert.ok(!isLook('constructor'));
});

test('effects: bought once, one on for each power, seen by the room, and the server has the last word', () => {
  const coins = new Coins(SECRET);
  let { wallet } = open(coins);
  const refused = (error: string) => (e: Error) => (e as Error & { code: string }).code === error;
  assert.throws(() => coins.effect(wallet, 'dragon', true), refused('NOT_ENOUGH'));
  for (const bad of ['toString', '', null, ['dragon']]) assert.throws(() => coins.effect(wallet, bad, true), refused('BAD_REQUEST'));
  assert.throws(() => coins.effect(wallet, 'dragon', 'yes'), refused('BAD_REQUEST'));
  assert.deepEqual(coins.effect(wallet, 'dragon', false).effects, [], 'taking off gives nothing');
  wallet = coins.claim(wallet, coins.prize(EFFECTS.dragon.price + EFFECTS.estelar.price + EFFECTS.rana.price)).wallet;
  for (const id of ['dragon', 'rana', 'estelar']) wallet = coins.effect(wallet, id, true).wallet;
  let purse = coins.effect(wallet, 'estelar', true);
  assert.deepEqual([purse.coins, purse.effects, purse.using], [0, ['dragon', 'rana', 'estelar'], ['rana', 'estelar']], 'not paid twice, and one shot at a time');
  assert.deepEqual(coins.card(purse.wallet, 'basketgmo')!.effects, ['rana', 'estelar']);
  assert.deepEqual(coins.card(purse.wallet, 'golgmo')!.effects, ['estelar'], 'only those of that game');
  purse = coins.effect(purse.wallet, 'rana', false);
  assert.deepEqual([purse.effects.length, purse.using], [3, ['estelar']], 'it is still theirs');
  assert.equal(coins.effect(purse.wallet, 'dragon', true).coins, 0);

  const got: FromArcade[] = [];
  const rooms = new Rooms(KINDS, new Presence(), Date.now, coins);
  const wire = { send: (m: FromArcade) => { got.push(m); } };
  rooms.handle(wire, { t: 'create', game: 'golgmo' });
  rooms.handle(wire, { t: 'card', wallet: purse.wallet });
  rooms.handle(wire, { t: 'start' });
  const { effects } = got.findLast((m) => m.t === 'room')!;
  assert.deepEqual([effects[0], effects[1]], [['estelar'], []]);
});

test('a wallet from before the effects still works', () => {
  const coins = new Coins(SECRET);
  const { id, coins: have, owned, games } = JSON.parse(Buffer.from(open(coins).wallet.split('.')[0]!, 'base64url').toString()) as Record<string, unknown>;
  const body = Buffer.from(JSON.stringify({ id, coins: have, owned, games })).toString('base64url');
  const again = coins.open(`${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`);
  assert.ok(again.on);
  assert.deepEqual([again.effects, again.using], [[], []]);
  assert.equal(JSON.parse(Buffer.from(again.wallet.split('.')[0]!, 'base64url').toString()).id, id);
});

test('a full wallet fits in a message', () => {
  const coins = new Coins(SECRET);
  let { wallet } = open(coins);
  wallet = coins.claim(wallet, coins.prize(100_000)).wallet;
  for (const game of GAMES) {
    for (const look of ['neon', 'galaxia']) wallet = coins.look(wallet, game, look).wallet;
    for (let i = 0; i < 5; i++) wallet = coins.claim(wallet, coins.prize(30, played({ game, score: 999, won: true, stage: i }))).wallet;
  }
  for (const id of EFFECT_IDS) wallet = coins.effect(wallet, id, true).wallet;
  for (const id of Object.keys(SKINS)) wallet = coins.buy(wallet, id).wallet;
  assert.ok(wallet.length < 3800, `${wallet.length}`);
});

test('a stage is played with its own options and skill, and only when it is open', () => {
  let over = false;
  const made: { options: object; skill: number | undefined }[] = [];
  const kind: Kind = { ...KINDS.mesagmo, create: (_n, _p, options, skill) => { over = false; made.push({ options, skill }); return { act: (_, raw) => { if (raw.end) over = true; }, step() {}, view: () => 0, cover() {}, results: () => (over ? [{ seat: 0, place: 1, note: '', score: 9 }, { seat: 1, place: 2, note: '' }] : null) }; } };
  const coins = new Coins(SECRET);
  const rooms = new Rooms({ ...KINDS, mesagmo: kind }, new Presence(), Date.now, coins);
  const got: FromArcade[] = [];
  const wire = { send: (m: FromArcade) => { got.push(m); } };
  const say = (m: Record<string, unknown>) => rooms.handle(wire, m);
  const room = () => got.findLast((m) => m.t === 'room')!;
  let { wallet } = open(coins);
  say({ t: 'create', game: 'mesagmo' });
  say({ t: 'card', wallet });
  assert.equal(room().players[0]!.level, 1);
  for (const stage of [1, -1, 0.5, '0', null]) { say({ t: 'start', stage }); assert.deepEqual(got.at(-1), { t: 'refused', ask: 'start', code: 'LOCKED' }); }
  say({ t: 'start', stage: 0 });
  assert.equal(made[0]!.skill, stageOf('mesagmo', 0).skill);
  assert.deepEqual([room().stage, room().looks[0]], [0, 'clasico']);
  say({ t: 'do', a: { end: true } });
  assert.equal(room().passed, true);
  const claimed = coins.claim(wallet, got.findLast((m) => m.t === 'prize')!.prize);
  wallet = claimed.wallet;
  assert.equal(claimed.news!.stage, stageOf('mesagmo', 0).name);
  assert.equal(claimed.games.mesagmo!.s, 1);
  say({ t: 'card', wallet });
  say({ t: 'start', stage: 1 });
  assert.equal((made[1]!.options as { play: string }).play, 'memorama');
  say({ t: 'do', a: { end: true } });
  say({ t: 'start' });
  assert.deepEqual([room().stage, made[2]!.skill], [null, undefined], 'a free match again');
});
