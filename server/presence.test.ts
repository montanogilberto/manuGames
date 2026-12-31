import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { isGroup, isNick, newGroup, randomNick } from '../shared/friends.ts';
import { Presence, presenceHandler } from './presence.ts';

const clock = () => { let t = 1_000_000; return { now: () => t, pass: (ms: number) => { t += ms; } }; };
const refused = (code: string) => (e: unknown) => (e as { code?: string }).code === code;

test('nicknames only come from the word lists', () => {
  for (let i = 0; i < 200; i++) assert.ok(isNick(randomNick()));
  for (const bad of ['Juan Pérez 10', 'Jaguar Veloz', 'Jaguar Veloz 27 hola', 'Jaguar Veloz 7', '', null, 5]) assert.equal(isNick(bad), false);
});

test('a group code with one wrong letter is refused', () => {
  for (let i = 0; i < 200; i++) {
    const code = newGroup();
    assert.ok(isGroup(code));
    assert.equal(isGroup((code[0] === 'A' ? 'B' : 'A') + code.slice(1)), false);
  }
});

test('people only see their own group', () => {
  const p = new Presence();
  const ana = p.connect('Jaguar Veloz 27', undefined);
  const beto = p.connect('Lobo Feliz 30', ana.group);
  const other = p.connect('Puma Audaz 44', undefined);
  assert.deepEqual(p.beat(ana.token, null).people.map((x) => [x.nick, x.me]), [['Jaguar Veloz 27', true], ['Lobo Feliz 30', false]]);
  assert.deepEqual(other.people.map((x) => x.nick), ['Puma Audaz 44']);
  assert.ok(!JSON.stringify(beto.people).includes(ana.token), 'tokens are never shown to others');
});

test('a repeated nickname is changed, and only good input is accepted', () => {
  const p = new Presence();
  const a = p.connect('Jaguar Veloz 27', undefined);
  assert.notEqual(p.connect('Jaguar Veloz 27', a.group).nick, 'Jaguar Veloz 27');
  assert.throws(() => p.connect('Juan', undefined), refused('BAD_REQUEST'));
  assert.throws(() => p.connect('Lobo Feliz 30', 'AAAA'), refused('GROUP_INVALID'));
  assert.throws(() => p.openRoom(a.token, 'fightgmo', 'hola amigo', 'group'), refused('BAD_REQUEST'));
  assert.throws(() => p.beat('nope', null), refused('GONE'));
});

test('a room is seen by the group until it is closed or 10 minutes pass', () => {
  const { now, pass } = clock();
  const p = new Presence(now);
  const a = p.connect('Jaguar Veloz 27', undefined);
  const b = p.connect('Lobo Feliz 30', a.group);
  const seen = () => { p.beat(a.token, null); return p.beat(b.token, null).people[0]!.room; };
  p.openRoom(a.token, 'fightgmo', 'ABC234', 'group');
  assert.deepEqual(seen(), { game: 'fightgmo', code: null, open: true, players: 1, max: 8, closesInMs: 600_000 });
  p.closeRoom(a.token);
  assert.equal(seen(), null);
  p.openRoom(a.token, 'fightgmo', 'ABC234', 'group');
  for (let i = 0; i < 9; i++) { pass(60_000); assert.ok(seen()); }
  pass(60_000);
  assert.equal(seen(), null);
});

test('who goes silent, closes the page or leaves disappears; a reload does not', () => {
  const { now, pass } = clock();
  const p = new Presence(now);
  const a = p.connect('Jaguar Veloz 27', undefined);
  const others = () => p.beat(a.token, null).people.length - 1;
  const b = p.connect('Lobo Feliz 30', a.group);
  p.away(b.token); pass(10_000); p.beat(b.token, null); pass(20_000);
  assert.equal(others(), 1, 'came back after a reload');
  p.away(b.token); pass(16_000);
  assert.equal(others(), 0, 'closed the page');
  const c = p.connect('Lobo Feliz 30', a.group);
  p.leave(c.token);
  assert.equal(others(), 0, 'left');
  p.connect('Lobo Feliz 30', a.group);
  pass(140_000); assert.equal(others(), 1);
  pass(20_000); assert.equal(others(), 0, 'went silent');
});

test('over HTTP: connects, limits attempts and rejects big or foreign requests', async () => {
  const handler = presenceHandler({ connectsPerMinute: 3 });
  const server = createServer((req, res) => void handler(req, res)).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api/friends/`;
  const post = (action: string, body: string, headers = {}) => fetch(base + action, { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });
  try {
    const nick = JSON.stringify({ nick: 'Jaguar Veloz 27' });
    const res = await post('connect', nick);
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const { token } = await res.json() as { token: string };
    assert.equal((await post('beat', '{"game":"supergmo"}', { Authorization: `Bearer ${token}` })).status, 200);
    assert.equal((await post('beat', '{"game":null}')).status, 401);
    assert.equal((await post('beat', '[')).status, 400);
    assert.equal((await post('beat', JSON.stringify({ x: 'x'.repeat(2000) }))).status, 400);
    assert.equal((await post('connect', nick, { 'Content-Type': 'text/plain' })).status, 400);
    assert.equal((await fetch(`${base}beat`)).status, 404);
    await post('connect', nick); await post('connect', nick);
    assert.equal((await post('connect', nick)).status, 429);
  } finally {
    server.close(); server.closeAllConnections();
  }
});

test('a skin comes from the list, is seen by the group, and can be changed while connected', () => {
  const presence = new Presence();
  const a = presence.connect('Jaguar Veloz 27', undefined, '', 'fuego');
  const b = presence.connect('Lobo Feliz 30', a.group);
  const seen = () => presence.beat(b.token, null).people.map((p) => p.skin).sort();
  assert.deepEqual(seen(), ['clasica', 'fuego']);
  presence.beat(a.token, null, 'hielo');
  presence.beat(a.token, null);
  assert.deepEqual(seen(), ['clasica', 'hielo']);
  for (const bad of ['otra', 'toString', 7, null]) {
    assert.throws(() => presence.beat(a.token, null, bad));
    assert.throws(() => presence.connect('Jaguar Veloz 27', undefined, '', bad));
  }
});
