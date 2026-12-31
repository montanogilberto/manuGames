import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { cleanCode, isCode, newCode, prettyCode, type Profile } from '../shared/account.ts';
import { accountHandler, memoryStore, type AccountOptions } from './accounts.ts';

const PROFILE: Profile = { nick: 'Jaguar Veloz 27', skin: 'oro', favorites: ['supergmo'], recent: ['fightgmo', 'supergmo'] };

async function start(t: TestContext, options: AccountOptions) {
  const handle = accountHandler({ env: {}, ...options });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return async (action: string, code = '', body: object = {}) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/account/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(code && { Authorization: `Bearer ${code}` }) } });
    return { status: res.status, data: await res.json() as { code?: string; profile?: Profile; error?: string } };
  };
}

test('codes can be copied by hand', () => {
  const code = newCode();
  assert.ok(isCode(code));
  assert.match(prettyCode(code), /^(\w{4}-){3}\w{4}$/);
  assert.equal(cleanCode(` ${prettyCode(code).toLowerCase()} `), code);
  assert.notEqual(newCode(), code);
});

test('an account is made, opened elsewhere, saved and erased', async (t) => {
  const post = await start(t, { store: memoryStore() });
  const made = await post('create', '', { profile: { ...PROFILE, email: 'a@b.c' } });
  assert.equal(made.status, 201);
  const code = made.data.code!;
  assert.deepEqual((await post('open', code)).data.profile, PROFILE);
  const next: Profile = { ...PROFILE, skin: 'hielo', favorites: [] };
  assert.equal((await post('save', code, { profile: next })).status, 200);
  assert.deepEqual((await post('open', code)).data.profile, next);
  assert.equal((await post('remove', code)).status, 200);
  assert.deepEqual(await post('open', code), { status: 401, data: { error: 'BAD_CODE' } });
  assert.equal((await post('save', code, { profile: next })).status, 401);
});

test('refuses wrong codes, free text and too many accounts', async (t) => {
  const post = await start(t, { store: memoryStore(), createsPerMinute: 2 });
  assert.equal((await post('open', newCode())).status, 401);
  assert.equal((await post('open')).status, 401);
  for (const bad of [{ nick: 'Mi nombre' }, { skin: 'otra' }, { favorites: ['<b>'] }, { recent: 'x' }]) assert.equal((await post('create', '', { profile: { ...PROFILE, ...bad } })).status, 400);
  await post('create', '', { profile: PROFILE });
  await post('create', '', { profile: PROFILE });
  assert.equal((await post('create', '', { profile: PROFILE })).status, 429);
});

test('without a backend there are no accounts, and the backend never sees the code', async (t) => {
  assert.equal((await (await start(t, {}))('create', '', { profile: PROFILE })).status, 503);

  const seen: { key: unknown; text: string }[] = [];
  let answer: [number, object] = [200, { gamePlayers: [PROFILE] }];
  const backend = createServer(async (req, res) => {
    let text = ''; for await (const c of req) text += String(c);
    seen.push({ key: req.headers['x-game-menu-key'], text });
    res.writeHead(answer[0], { 'Content-Type': 'application/json' }); res.end(JSON.stringify(answer[1]));
  });
  await new Promise<void>((done) => backend.listen(0, '127.0.0.1', done));
  t.after(() => backend.close());
  t.mock.method(console, 'error', () => {});
  const post = await start(t, { env: { GAME_MENU_BACKEND_URL: `http://127.0.0.1:${(backend.address() as AddressInfo).port}/`, GAME_MENU_KEY: 'test-key' } });
  const { data } = await post('create', '', { profile: PROFILE });
  assert.equal(seen[0]!.key, 'test-key');
  assert.ok(!seen[0]!.text.includes(data.code!));
  assert.match((JSON.parse(seen[0]!.text) as { gamePlayers: { codeHash: string }[] }).gamePlayers[0]!.codeHash, /^[0-9a-f]{64}$/);
  answer = [404, { code: 'NOT_FOUND' }];
  assert.equal((await post('open', data.code)).status, 401);
  // A backend that does not have accounts yet must not look like a wrong code: the menu would forget it.
  answer = [404, { detail: 'Not Found' }];
  assert.equal((await post('open', data.code)).status, 503);
});
