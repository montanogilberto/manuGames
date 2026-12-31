import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { sessionEventOf, sessionHandler, type SessionOptions } from './sessions.ts';

const sessionId = '3f0c9a52-6f0e-4b43-9d0c-0c8f6f1c2a11';
const start = { sessionId, event: 'session_start' };

const serve = (listener: RequestListener) => {
  const server = createServer(listener).listen(0);
  return { url: `http://localhost:${(server.address() as AddressInfo).port}`, stop: () => { server.close(); server.closeAllConnections(); } };
};

/** A menu server and a pretend backend that keeps what it receives. */
async function together(options: SessionOptions, run: (t: { post: (body: unknown, method?: string) => Promise<number>; flush: () => Promise<void>; received: { key: unknown; events: unknown[] }[]; backend: { status: number } }) => Promise<void>) {
  const received: { key: unknown; events: unknown[] }[] = [];
  const backend = { status: 202 };
  const far = serve(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += String(chunk);
    if (backend.status === 202) received.push({ key: req.headers['x-game-menu-key'], events: (JSON.parse(text) as { events: unknown[] }).events });
    res.writeHead(backend.status).end();
  });
  const sessions = sessionHandler({ env: { GAME_MENU_BACKEND_URL: `${far.url}/`, GAME_MENU_KEY: 'k' }, ...options });
  const near = serve((req, res) => void sessions.handle(req, res));
  const post = async (body: unknown, method = 'POST') => (await fetch(near.url, { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'POST' && { body: JSON.stringify(body) }) })).status;
  try { await run({ post, flush: sessions.flush, received, backend }); } finally { near.stop(); far.stop(); }
}

test('only known fields of an event are kept', () => {
  assert.deepEqual(sessionEventOf({ ...start, game: 'supergmo', detail: 'world:Volcán', nick: 'Ana', durationMs: -1, device: 'tv' }), { ...start, game: 'supergmo', detail: 'world:Volcán' });
  for (const bad of [{}, { event: 'session_start' }, { ...start, sessionId: 'x' }, { ...start, event: 'other' }]) assert.equal(sessionEventOf(bad), null);
});

test('codes never pass inside an error message', () => {
  const { message } = sessionEventOf({ ...start, event: 'client_error', message: 'Failed https://x.mx/#/grupo/ABCD2345 and /join/ABC234 in room ABC234' })!;
  assert.ok(!/ABCD2345|ABC234/.test(message!), message);
  assert.ok(message!.startsWith('Failed'));
});

test('events reach the backend together, with the key', () => together({}, async ({ post, flush, received }) => {
  assert.equal(await post(start), 204);
  assert.equal(await post({ ...start, event: 'game_open', game: 'fightgmo' }), 204);
  assert.equal(await post({ ...start, event: 'other' }), 400);
  assert.equal(await post(null, 'GET'), 404);
  await flush();
  assert.deepEqual(received, [{ key: 'k', events: [start, { ...start, event: 'game_open', game: 'fightgmo' }] }]);
}));

test('while the backend fails, the player notices nothing and the events wait', () => together({}, async ({ post, flush, received, backend }) => {
  backend.status = 500;
  assert.equal(await post(start), 204);
  await flush();
  backend.status = 202;
  await flush(); await flush();
  assert.deepEqual(received.map((r) => r.events), [[start]]);
}));

test('there is a limit per minute and per day', () => together({ callsPerMinute: 3, perDay: 2 }, async ({ post, flush, received }) => {
  assert.deepEqual([await post(start), await post(start), await post(start), await post(start)], [204, 204, 204, 429]);
  await flush();
  assert.equal(received[0]!.events.length, 2);
}));

test('without a backend it is off; without a key it refuses to start', async () => {
  await together({ env: {} }, async ({ post, flush, received }) => {
    assert.equal(await post(start), 204);
    await flush();
    assert.equal(received.length, 0);
  });
  assert.throws(() => sessionHandler({ env: { GAME_MENU_BACKEND_URL: 'http://x' } }), /GAME_MENU_KEY/);
});
