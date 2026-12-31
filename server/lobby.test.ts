import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import type { LobbyPerson, ToClient } from '../shared/lobby.ts';
import { Lobby } from './lobby.ts';
import { gameKeysFrom, platform } from './platform.ts';
import { Presence } from './presence.ts';

function world() {
  let time = 1_000_000;
  const now = () => time;
  const presence = new Presence(now);
  const lobby = new Lobby(presence, now);
  const person = (nick: string, group?: string) => {
    const c = presence.connect(nick, group);
    const got: ToClient[] = [];
    const wire = { send: (m: ToClient) => { got.push(m); } };
    lobby.hello(wire, c.token);
    const last = <T extends ToClient['t']>(t: T) => got.filter((m): m is Extract<ToClient, { t: T }> => m.t === t).at(-1);
    return { ...c, id: c.people.find((p) => p.me)!.id, wire, got, last, say: (m: Record<string, unknown>) => lobby.handle(wire, c.token, m), sees: (id: string): LobbyPerson | undefined => last('room')!.people.find((p) => p.id === id) };
  };
  return { presence, lobby, person, pass: (ms: number) => { time += ms; } };
}

test('nobody is seen, or sees others, until they enter', () => {
  const { person } = world();
  const [a, b] = [person('Jaguar Veloz 27'), person('Lobo Audaz 31')];
  a.say({ t: 'enter' });
  assert.equal(b.last('room')!.count, 1);
  assert.deepEqual(b.last('room')!.people, []);
  assert.equal(a.sees(b.id), undefined);
  b.say({ t: 'enter' });
  assert.equal(a.sees(b.id)?.state, 'online');
  b.say({ t: 'exit' });
  assert.equal(a.sees(b.id), undefined);
});

test('only known phrases, not too fast, and those of a group stay in it', () => {
  const { person, pass } = world();
  const a = person('Jaguar Veloz 27');
  const mate = person('Lobo Audaz 31', a.group);
  const other = person('Zorro Feliz 40');
  a.say({ t: 'say', channel: 'all', phrase: 'hi' });
  assert.equal(a.last('refused')!.code, 'NOT_INSIDE');
  for (const p of [a, mate, other]) p.say({ t: 'enter' });
  for (const phrase of ['mi teléfono es 555', 'toString', 7]) { a.say({ t: 'say', channel: 'all', phrase }); assert.equal(a.last('refused')!.code, 'BAD_REQUEST'); }
  a.say({ t: 'say', channel: 'all', phrase: 'hi' });
  assert.equal(other.last('lines')!.lines[0]!.phrase, 'hi');
  a.say({ t: 'say', channel: 'all', phrase: 'who' });
  assert.equal(a.last('refused')!.code, 'SLOW_DOWN');
  pass(2000);
  a.say({ t: 'say', channel: 'group', phrase: 'gg' });
  assert.equal(mate.last('lines')!.lines[0]!.phrase, 'gg');
  assert.equal(other.last('lines')!.lines[0]!.phrase, 'hi');
  const late = person('Puma Tenaz 55');
  late.say({ t: 'enter' });
  assert.deepEqual(late.last('lines')!.lines.map((l) => l.phrase), ['hi']);
});

test('a match is joined according to its privacy, and only while there is a seat', () => {
  const { presence, lobby, person } = world();
  const host = person('Jaguar Veloz 27');
  const mate = person('Lobo Audaz 31', host.group);
  const other = person('Zorro Feliz 40');
  for (const p of [host, mate, other]) p.say({ t: 'enter' });
  const refusal = (p: typeof host) => { p.say({ t: 'join', host: host.id }); return p.last('refused')?.code; };
  assert.equal(refusal(mate), 'MATCH_CLOSED');
  presence.openRoom(host.token, 'supergmo', 'ABC234', 'private'); lobby.refresh();
  assert.equal(mate.sees(host.id)!.match, null);
  assert.equal(refusal(mate), 'MATCH_CLOSED');
  host.say({ t: 'privacy', privacy: 'group' });
  assert.equal(mate.sees(host.id)!.match!.open, true);
  assert.equal(other.sees(host.id)!.match, null);
  assert.equal(refusal(other), 'MATCH_CLOSED');
  host.say({ t: 'privacy', privacy: 'public' });
  assert.ok(!JSON.stringify(other.got).includes('ABC234'), 'the code is not shown');
  other.say({ t: 'join', host: host.id });
  assert.deepEqual(other.last('go'), { t: 'go', game: 'supergmo', code: 'ABC234' });
  assert.equal(host.last('joined')!.nick, other.nick);
  assert.deepEqual(mate.sees(host.id)!.match, { game: 'supergmo', players: 2, max: 2, open: false });
  assert.equal(refusal(mate), 'MATCH_FULL');
  assert.equal(other.sees(host.id)!.match!.open, true, 'may try again');
  const outside = person('Puma Tenaz 55');
  assert.equal(refusal(outside), 'MATCH_CLOSED', 'a public match is only for the room');
});

test('an invitation opens a private match, for that person and for a while', () => {
  const { presence, person, pass } = world();
  const [host, guest, other] = [person('Jaguar Veloz 27'), person('Lobo Audaz 31'), person('Zorro Feliz 40')];
  for (const p of [host, guest, other]) p.say({ t: 'enter' });
  host.say({ t: 'invite', to: guest.id });
  assert.equal(host.last('refused')!.code, 'NO_MATCH');
  presence.openRoom(host.token, 'fightgmo', 'ABC234', 'private');
  host.say({ t: 'invite', to: guest.id });
  assert.equal(guest.last('invited')!.from, host.id);
  host.say({ t: 'invite', to: guest.id });
  assert.equal(host.last('refused')!.code, 'SLOW_DOWN');
  other.say({ t: 'join', host: host.id });
  assert.equal(other.last('go'), undefined);
  guest.say({ t: 'join', host: host.id });
  assert.equal(guest.last('go')!.code, 'ABC234');
  pass(3 * 60_000);
  presence.openRoom(presence.connect('Pulpo Genial 12', undefined).token, 'fightgmo', 'XYZ234', 'private');
});

test('a game reports its matches the same way as any other', () => {
  const { presence, lobby, person, pass } = world();
  const [host, guest, other] = [person('Jaguar Veloz 27'), person('Lobo Audaz 31'), person('Zorro Feliz 40')];
  for (const p of [host, guest, other]) p.say({ t: 'enter' });
  host.say({ t: 'privacy', privacy: 'public' });
  const match = { session: 'room-1', host: host.ticket, code: 'ABC234', players: 1, max: 2, place: 'Mundo 1 · Nivel 6' };
  presence.report('supergmo', match); lobby.refresh();
  assert.deepEqual([other.sees(host.id)!.state, other.sees(host.id)!.place, other.sees(host.id)!.match!.open], ['playing', 'Mundo 1 · Nivel 6', true]);
  presence.report('supergmo', { ...match, guests: [guest.ticket], players: 2, code: null }); lobby.refresh();
  assert.equal(other.sees(guest.id)!.place, 'Mundo 1 · Nivel 6');
  other.say({ t: 'join', host: host.id });
  assert.equal(other.last('refused')!.code, 'MATCH_CLOSED');
  presence.endMatch('fightgmo', 'room-1'); lobby.refresh();
  assert.ok(other.sees(host.id)!.match, 'another game cannot end it');
  presence.endMatch('supergmo', 'room-1'); lobby.refresh();
  assert.deepEqual([other.sees(host.id)!.match, other.sees(host.id)!.state], [null, 'online']);
  presence.report('supergmo', match); pass(91_000); lobby.refresh();
  assert.equal(other.sees(host.id)!.match, null, 'the game stopped answering');
  for (const bad of [{ ...match, code: 'x' }, { ...match, max: 0 }, { ...match, session: '' }, { ...match, guests: 'x' }]) assert.throws(() => presence.report('supergmo', bad));
});

test('who loses the connection leaves the room, unless they come back soon', () => {
  const { lobby, person, pass } = world();
  const [a, b] = [person('Jaguar Veloz 27'), person('Lobo Audaz 31')];
  a.say({ t: 'enter' }); b.say({ t: 'enter' });
  lobby.bye(b.wire, b.token); pass(10_000); lobby.refresh();
  assert.equal(a.sees(b.id)!.state, 'away');
  lobby.hello(b.wire, b.token); pass(30_000); lobby.refresh();
  assert.equal(a.sees(b.id)!.state, 'online');
  lobby.bye(b.wire, b.token); pass(21_000); lobby.refresh();
  assert.equal(a.sees(b.id), undefined);
});

test('over the network: WebSocket for people, a secret key for games', async () => {
  const KEY = 'only-for-automated-tests-1234';
  assert.throws(() => gameKeysFrom({ GAME_KEYS: 'supergmo:short' }));
  assert.throws(() => gameKeysFrom({ GAME_KEYS: `unknown:${KEY}` }));
  const social = platform({ env: { GAME_KEYS: `supergmo:${KEY}` } });
  const server = createServer((req, res) => void social.handle(req, res)).listen(0);
  server.on('upgrade', (req, socket, head) => { if (!social.upgrade(req, socket, head)) socket.destroy(); });
  const host = `localhost:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, key = '') => fetch(`http://${host}/api/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` } });
  try {
    const { token, ticket } = await (await post('friends/connect', { nick: 'Jaguar Veloz 27' })).json() as { token: string; ticket: string };
    const ws = new WebSocket(`ws://${host}/api/live`);
    const got: ToClient[] = [];
    ws.on('message', (d) => got.push(JSON.parse(String(d)) as ToClient));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'hello', token })); ws.send('{"t":"enter"}');
    const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(ok()); };
    await until(() => got.some((m) => m.t === 'room' && m.inside));
    const match = { session: 'r1', host: ticket, code: 'ABC234', players: 1, max: 2, place: 'Nivel 1' };
    assert.equal((await post('games/match', match, 'wrong')).status, 401);
    assert.equal((await post('games/match', {}, KEY)).status, 400);
    assert.deepEqual(await (await post('games/match', match, KEY)).json(), { nicks: { [ticket]: 'Jaguar Veloz 27' } });
    await until(() => got.some((m) => m.t === 'room' && m.people[0]?.place === 'Nivel 1'));
    const stranger = new WebSocket(`ws://${host}/api/live`);
    stranger.on('open', () => stranger.send('{"t":"hello","token":"no"}'));
    assert.equal(await new Promise((r) => stranger.on('close', r)), 4401);
  } finally { social.close(); server.close(); server.closeAllConnections(); }
});
