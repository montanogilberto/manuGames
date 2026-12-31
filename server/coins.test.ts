import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { FromArcade } from '../shared/arcade/protocol.ts';
import { FINISHED, WON } from '../shared/coins.ts';
import { SKINS } from '../shared/skins.ts';
import { KINDS } from './arcade/kinds.ts';
import { Rooms, type Kind } from './arcade/rooms.ts';
import { Coins, prizeFor } from './coins.ts';
import { platform } from './platform.ts';
import { Presence } from './presence.ts';

const SECRET = 'only-for-these-tests-0123456789abcdef';
const start = (coins: Coins) => { const a = coins.open(''); assert.ok(a.on); return a; };
const code = (c: string) => (e: unknown) => (e as { code?: string }).code === c;

test('a prize is paid once, and a lost answer can be asked again', () => {
  let time = 1000;
  const coins = new Coins(SECRET, () => time);
  const [a, b] = [start(coins), start(coins)];
  const prize = coins.prize(30);
  const paid = coins.claim(a.wallet, prize);
  assert.equal(paid.coins, 30);
  assert.equal(coins.claim(a.wallet, prize).coins, 30, 'same wallet, same result');
  assert.throws(() => coins.claim(paid.wallet, prize), code('PRIZE_GONE'));
  assert.throws(() => coins.claim(b.wallet, prize), code('PRIZE_GONE'));
  assert.throws(() => coins.claim(a.wallet, 'invented'), code('PRIZE_GONE'));
  const late = coins.prize(30);
  time += 61 * 60_000;
  assert.throws(() => coins.claim(paid.wallet, late), code('PRIZE_GONE'));
});

test('a wallet cannot be edited, nor signed with another key', () => {
  const coins = new Coins(SECRET);
  const { wallet } = start(coins);
  const [body, signature] = wallet.split('.') as [string, string];
  const rich = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), coins: 9999 })).toString('base64url');
  const other = start(new Coins(`${SECRET}x`)).wallet;
  for (const bad of [`${rich}.${signature}`, `${rich}.`, other, '', null, {}, 'a.b.c']) assert.throws(() => coins.buy(bad, 'fuego'), code('BAD_WALLET'));
  assert.throws(() => new Coins('short'));
});

test('buying takes the price once, and only what is owned can be worn', () => {
  const coins = new Coins(SECRET);
  const { price } = SKINS.fuego;
  let purse = start(coins);
  assert.throws(() => coins.buy(purse.wallet, 'fuego'), code('NOT_ENOUGH'));
  assert.equal(coins.wears('fuego', purse.wallet), 'clasica');
  purse = { on: true, ...coins.claim(purse.wallet, coins.prize(price + 5)) };
  purse = { on: true, ...coins.buy(purse.wallet, 'fuego') };
  assert.deepEqual([purse.coins, purse.owned], [5, ['fuego']]);
  assert.equal(coins.buy(purse.wallet, 'fuego').coins, 5);
  assert.equal(coins.wears('fuego', purse.wallet), 'fuego');
  assert.equal(coins.wears('hielo', purse.wallet), 'clasica');
  assert.throws(() => coins.buy(purse.wallet, 'toString'), code('BAD_REQUEST'));
});

test('without a secret there are no coins and every skin is free', () => {
  const coins = new Coins();
  assert.deepEqual(coins.open(''), { on: false });
  assert.equal(coins.prize(30), null);
  assert.equal(coins.wears('oro', undefined), 'oro');
});

test('winning needs someone behind', () => {
  assert.equal(prizeFor([{ seat: 0, place: 1 }, { seat: 1, place: 2 }], 0), WON);
  assert.equal(prizeFor([{ seat: 0, place: 1 }, { seat: 1, place: 2 }], 1), FINISHED);
  assert.equal(prizeFor([{ seat: 0, place: 1 }], 0), FINISHED);
  assert.equal(prizeFor([{ seat: 0, place: 1 }, { seat: 1, place: 1 }], 0), FINISHED);
  assert.equal(prizeFor([{ seat: 0, place: 1 }], 5), 0);
});

test('at the end of a match, only whoever played and is still there gets a prize', () => {
  let over = false;
  const kind: Kind = { tick: 10, every: 1, min: 1, max: () => 2, seats: (_, people) => people, place: () => 'x',
    create: () => ({ act: (_, raw) => { if (raw.end) over = true; }, step() {}, view: () => 0, cover() {}, results: () => (over ? [{ seat: 0, place: 1, note: '' }, { seat: 1, place: 2, note: '' }] : null) }) };
  const coins = new Coins(SECRET);
  const rooms = new Rooms({ ...KINDS, mesagmo: kind }, new Presence(), Date.now, coins);
  const page = () => { const got: FromArcade[] = []; const wire = { send: (m: FromArcade) => { got.push(m); } }; return { wire, say: (m: Record<string, unknown>) => rooms.handle(wire, m), prizes: () => got.filter((m) => m.t === 'prize'), code: () => got.find((m) => m.t === 'seat')!.code }; };
  const [a, b, c] = [page(), page(), page()];
  a.say({ t: 'create', game: 'mesagmo' });
  for (const p of [b, c]) p.say({ t: 'enter', game: 'mesagmo', code: a.code() });
  a.say({ t: 'start' });
  c.say({ t: 'do', a: { end: true } });
  assert.equal(over, false, 'who watches does nothing');
  a.say({ t: 'do', a: { end: true } });
  assert.deepEqual([a, b, c].map((p) => p.prizes().length), [1, 0, 0]);
  const [won] = a.prizes();
  assert.equal(coins.claim(start(coins).wallet, won!.prize).coins, WON);
});

test('over HTTP: others only see a skin that was bought', async () => {
  const social = platform({ env: { COINS_SECRET: SECRET } });
  const server = createServer((req, res) => void social.handle(req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const post = async (path: string, body: object) => {
    const res = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/api/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    return { status: res.status, body: await res.json() as Record<string, any> };
  };
  // Another server with the same secret: a restart keeps the balances.
  const before = new Coins(SECRET);
  const { wallet } = before.buy(before.claim(start(before).wallet, before.prize(500)).wallet, 'oro');
  const opened = await post('coins/open', { wallet });
  assert.deepEqual([opened.status, opened.body.coins, opened.body.owned], [200, 0, ['oro']]);
  const seen = async (skin: string) => (await post('friends/connect', { nick: 'Jaguar Veloz 27', skin, wallet })).body.people[0].skin;
  assert.equal(await seen('oro'), 'oro');
  assert.equal(await seen('fuego'), 'clasica');
  assert.deepEqual(await post('coins/buy', { wallet, skin: 'fuego' }), { status: 409, body: { error: 'NOT_ENOUGH' } });
  assert.equal((await post('coins/claim', { wallet: 'x', prize: 'y' })).status, 409);
  assert.equal((await post('coins/other', {})).status, 404);
  social.close();
  server.close();
});
