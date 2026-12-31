import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { emptyGrid, fits, PIECES, put, SIDE } from '../shared/arcade/bloques.ts';
import { drive, gridKart, trackOf } from '../shared/arcade/kart.ts';
import { movesFor, play, startBoard, winning, type DamasView, type LoteriaView, type MemoramaView } from '../shared/arcade/mesa.ts';
import type { ToClient } from '../shared/lobby.ts';
import { optionsOf, type FromArcade, type RoomView } from '../shared/arcade/protocol.ts';
import { Bloques } from './arcade/bloques.ts';
import { Football } from './arcade/gol.ts';
import { KartRace } from './arcade/kart.ts';
import { KINDS } from './arcade/kinds.ts';
import { Damas, Loteria, Memorama } from './arcade/mesa.ts';
import { Rooms, type Match } from './arcade/rooms.ts';
import { Lobby, type Wire as MenuWire } from './lobby.ts';
import { platform } from './platform.ts';
import { Presence } from './presence.ts';

/** Always the same numbers, so that a failure can be repeated. */
function dice(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
function finish(match: Match, max: number) { let n = 0; while (!match.results() && n < max) { match.step(); n++; } assert.ok(match.results(), 'the match never ends'); return n; }

function world() {
  let time = 1_000_000;
  const now = () => time;
  const presence = new Presence(now);
  const lobby = new Lobby(presence, now);
  const rooms = new Rooms(KINDS, presence, now, null, lobby);
  const page = () => {
    const got: FromArcade[] = [];
    const wire = { send: (m: FromArcade) => { got.push(m); } };
    const last = <T extends FromArcade['t']>(t: T) => got.filter((m): m is Extract<FromArcade, { t: T }> => m.t === t).at(-1);
    return { wire, got, last, say: (m: Record<string, unknown>) => rooms.handle(wire, m), room: (): RoomView => last('room')! };
  };
  const pass = (ms: number) => { const end = time + ms; while (time < end) { time = Math.min(end, time + 100); rooms.tick(); if (time % 1000 < 100) rooms.sweep(); } };
  const menu = (token: string) => { const got: ToClient[] = []; const wire: MenuWire = { send: (m) => { got.push(m); } }; lobby.hello(wire, token); return { got, close: () => lobby.bye(wire, token), say: (m: Record<string, unknown>) => lobby.handle(wire, token, m) }; };
  return { presence, rooms, page, pass, menu };
}

test('a room: enter by code, only the host decides, and a seat survives a cut', () => {
  const { page, pass, rooms } = world();
  const [a, b, c] = [page(), page(), page()];
  a.say({ t: 'create', game: 'mesagmo', nick: 'Jaguar Veloz 27', options: { play: 'damas', bots: 'no' } });
  const { code } = a.room();
  assert.equal(a.room().missing, 'PLAYERS');
  a.say({ t: 'start' });
  assert.equal(a.last('refused')!.code, 'PLAYERS');
  b.say({ t: 'enter', game: 'mesagmo', code: 'ZZZZZZ', nick: 'x' });
  assert.equal(b.last('refused')!.code, 'NO_ROOM');
  b.say({ t: 'enter', game: 'mesagmo', code, nick: 'Mi nombre real' });
  assert.equal(a.room().players.length, 2);
  assert.notEqual(a.room().players[1]!.nick, 'Mi nombre real');
  b.say({ t: 'start' });
  assert.equal(b.last('refused')!.code, 'NOT_HOST');
  a.say({ t: 'start' });
  assert.equal(b.room().phase, 'playing');
  assert.equal((b.last('state')!.s as DamasView).me, 1);
  const { key } = b.last('seat')!;
  rooms.bye(b.wire);
  assert.equal(a.room().players[1]!.here, false);
  pass(3000);
  c.say({ t: 'back', code, key: 'nope' });
  assert.equal(c.last('refused')!.code, 'NO_ROOM');
  c.say({ t: 'back', code, key });
  assert.equal((c.last('state')!.s as DamasView).me, 1);
  rooms.bye(a.wire);
  pass(25_000);
  assert.equal(c.room().players.length, 1);
  assert.equal(c.room().players[0]!.host, true);
  rooms.bye(c.wire);
  pass(25_000);
  assert.equal(rooms.online().mesagmo, 0);
  a.say({ t: 'enter', game: 'mesagmo', code });
  assert.equal(a.last('refused')!.code, 'NO_ROOM');
});

test('a new room from inside another: the guest stays, and nobody loses a room when there is no space for more', () => {
  const { page, rooms } = world();
  const [a, b] = [page(), page()];
  a.say({ t: 'create', game: 'mesagmo', options: { play: 'damas' } });
  const old = a.room();
  b.say({ t: 'enter', game: 'mesagmo', code: old.code });
  a.say({ t: 'create', game: 'mesagmo', options: old.options });
  assert.notEqual(a.room().code, old.code);
  assert.deepEqual(a.room().options, old.options);
  assert.equal(b.room().code, old.code);
  assert.deepEqual(b.room().players.map((p) => [p.me, p.host]), [[true, true]]);
  for (let i = 0; i < 298; i++) page().say({ t: 'create', game: 'mesagmo' });
  const mine = a.room().code;
  a.say({ t: 'create', game: 'mesagmo' });
  assert.equal(a.last('refused')!.code, 'SERVER_BUSY');
  a.say({ t: 'options', options: { play: 'loteria' } });
  assert.equal(a.room().code, mine);
  assert.equal(a.room().options.play, 'loteria');
  assert.equal(rooms.online().mesagmo, 300);
});

test('the group sees the room, and its nicknames are those of the platform', () => {
  const { page, presence, pass } = world();
  const host = presence.connect('Jaguar Veloz 27', undefined);
  const mate = presence.connect('Lobo Audaz 31', host.group);
  presence.who(host.token).privacy = 'group';
  const a = page();
  a.say({ t: 'create', game: 'golgmo', nick: 'Puma Tenaz 55', ticket: host.ticket });
  assert.equal(a.room().players[0]!.nick, 'Jaguar Veloz 27');
  const seen = () => presence.beat(mate.token, null).people.find((p) => p.nick === 'Jaguar Veloz 27')!.room;
  assert.equal(seen()?.game, 'golgmo');
  assert.equal(seen()?.open, true);
  pass(100_000);
  presence.beat(host.token, 'golgmo');
  assert.equal(seen()?.game, 'golgmo');
  a.say({ t: 'leave' });
  assert.equal(seen(), null);
});

test('the host invites someone of the group from the room, without sharing the code', () => {
  const { page, presence, pass, menu } = world();
  const host = presence.connect('Jaguar Veloz 27', undefined);
  const mate = presence.connect('Lobo Audaz 31', host.group);
  const stranger = presence.connect('Puma Tenaz 55', undefined);
  menu(host.token); menu(stranger.token);
  const there = menu(mate.token);
  const id = (nick: string, of: string) => presence.beat(of, null).people.find((p) => p.nick === nick)!.id;
  const [mateId, strangerId] = [id('Lobo Audaz 31', mate.token), id('Puma Tenaz 55', stranger.token)];

  const [a, b, alone] = [page(), page(), page()];
  a.say({ t: 'create', game: 'kartgmo', nick: 'Jaguar Veloz 27', ticket: host.ticket });
  assert.deepEqual(a.last('mates')!.mates!.map((p) => [p.nick, p.invited]), [['Lobo Audaz 31', false]]);
  a.say({ t: 'invite', to: strangerId });
  assert.equal(a.last('refused')!.code, 'NOT_HERE');

  a.say({ t: 'invite', to: mateId });
  assert.equal(a.last('mates')!.mates![0]!.invited, true);
  assert.equal(there.got.filter((m) => m.t === 'invited').length, 1);
  a.say({ t: 'invite', to: mateId });
  assert.equal(a.last('refused')!.code, 'SLOW_DOWN');
  pass(31_000);
  assert.equal(a.last('mates')!.mates![0]!.invited, false);

  // The room is private, and the invitation is what lets them in.
  there.say({ t: 'join', host: id('Jaguar Veloz 27', host.token) });
  const go = there.got.find((m) => m.t === 'go');
  assert.ok(go?.t === 'go' && go.code === a.room().code);
  b.say({ t: 'enter', game: 'kartgmo', code: go.code, nick: 'Lobo Audaz 31', ticket: mate.ticket });
  pass(1000);
  assert.deepEqual(a.last('mates')!.mates, [], 'who is already in the room is not offered');
  assert.equal(b.last('mates')!.mates, null, 'only the host invites');
  b.say({ t: 'invite', to: mateId });
  assert.equal(b.last('refused')!.code, 'NOT_HOST');

  // Without the menu there is no group to show.
  alone.say({ t: 'create', game: 'kartgmo', nick: 'Zorro Feliz 40' });
  assert.equal(alone.last('mates')!.mates, null);
});

test('unknown settings are replaced by valid ones', () => {
  assert.deepEqual(optionsOf('kartgmo', { track: 'nieve', laps: '99', toString: 'x' }), { track: 'nieve', laps: '3', bots: 'si' });
  assert.equal(optionsOf('golgmo', null).size, '2');
  assert.equal(optionsOf('bloquesgmo', {}).minutes, '3');
});

test('every game can be played to the end by the computer', () => {
  for (const seed of [1, 2, 3]) {
    finish(new Loteria(['a', 'b', 'c'], 0, seed === 3, 3000, dice(seed)), 3000);
    finish(new Memorama(['a', 'b'], 0, 15, dice(seed)), 6000);
    finish(new Damas(['a', 'b'], 0, dice(seed)), 6000);
  }
  for (const id of ['costa', 'desierto', 'nieve']) {
    const race = new KartRace(['a', 'b', 'c', 'd', 'e', 'f'], 0, id, 3, dice(4));
    finish(race, 60 * 200);
    assert.ok(race.results()!.every((r) => /^\d:/.test(r.note)), id);
    const best = race.racers.reduce((m, r) => Math.min(m, r.done!), Infinity);
    assert.ok(best > 40_000 && best < 120_000, `${id}: ${best}`);
  }
  const goals = [1, 2, 3, 4].map((seed) => { const m = new Football(['a', 'b', 'c', 'd'], 0, false, 120_000, dice(seed)); finish(m, 60 * 400); const v = m.view(-1); return v.score[0] + v.score[1]; });
  assert.ok(goals.reduce((a, b) => a + b) / 4 > 1 && Math.max(...goals) < 16, `goals: ${goals}`);
});

test('lotería: only called cards can be marked, and only a real line wins', () => {
  const m = new Loteria(['a', 'b'], 2, false, 1000, dice(7));
  m.act(0, { mark: 0 });
  assert.equal(m.view(0).marks[0], false);
  m.act(0, { shout: true });
  assert.equal(m.results(), null);
  assert.ok(m.view(0).lockedMs > 0);
  const other: LoteriaView = m.view(-1);
  assert.deepEqual(other.table, []);
  while (!winning(m.view(0).marks, false)) { m.step(); m.view(0).table.forEach((_, cell) => m.act(0, { mark: cell })); }
  m.act(1, { shout: true });
  assert.equal(m.results(), null);
  m.act(0, { shout: true });
  assert.equal(m.results()!.find((r) => r.place === 1)!.seat, 0);
});

test('memorama: hidden cards are never sent, and turns are respected', () => {
  const m = new Memorama(['a', 'b'], 2, 8, dice(5));
  assert.ok(m.view(0).cards.every((c) => c === null));
  m.act(1, { flip: 0 });
  assert.deepEqual(m.view(0).up, []);
  m.act(0, { flip: 0 }); m.act(0, { flip: 0 }); m.act(0, { flip: 99 });
  assert.deepEqual(m.view(0).up, [0]);
  const v: MemoramaView = m.view(1);
  assert.equal(v.cards.filter((c) => c !== null).length, 1);
});

test('damas: capturing is mandatory, continues, and kings fly', () => {
  assert.equal(movesFor(startBoard(), 0).length, 7);
  const board = Array.from({ length: 64 }, () => 0);
  board[5 * 8 + 0] = 1; board[4 * 8 + 1] = 2; board[2 * 8 + 3] = 2; board[7 * 8 + 6] = 1;
  const moves = movesFor(board, 0);
  assert.deepEqual(moves, [{ from: 40, to: 26, takes: 33 }]);
  const { board: next, again } = play(board, moves[0]!);
  assert.equal(again, true);
  assert.deepEqual(movesFor(next, 0, 26).map((m) => m.to), [12]);
  const king = Array.from({ length: 64 }, () => 0);
  king[7 * 8 + 0] = 3; king[3 * 8 + 4] = 2;
  assert.deepEqual(movesFor(king, 0).map((m) => m.to), [21, 14, 7]);
});

test('bloques: full lines disappear and the server refuses what does not fit', () => {
  const four = PIECES.findIndex((p) => p.length === 4 && p.every(([, y]) => y === 0));
  const once = put(emptyGrid(), four, 0, 0);
  assert.equal(fits(once.grid, four, 3, 0), false);
  assert.equal(fits(once.grid, four, SIDE - 3, 0), false);
  const twice = put(once.grid, four, 4, 0);
  assert.equal(twice.lines, 1);
  assert.ok(twice.grid.every((c) => c === 0));
  const m = new Bloques(['a', 'b'], 60_000, dice(3));
  assert.deepEqual(m.view(0).mine!.hand, m.view(1).mine!.hand);
  m.act(0, { slot: 0, x: 0, y: 0 });
  assert.equal(m.view(0).mine!.moves, 0, 'it has not started');
  for (let i = 0; i < 31; i++) m.step();
  m.act(0, { slot: 0, x: -1, y: 0 }); m.act(0, { slot: 9, x: 0, y: 0 });
  assert.equal(m.view(0).mine!.moves, 0);
});

test('kart: the page and the server get the same result, and nobody can run faster than the race', () => {
  const race = new KartRace(['a'], 1, 'costa', 3, dice(1));
  for (let i = 0; i < 245; i++) race.step();
  const mine = structuredClone(race.racers[0]!.k);
  for (let n = 1; n <= 120; n++) {
    const input = [n > 60 ? 0.4 : 0, 1, 0, 0] as const;
    drive(mine, input, trackOf('costa'));
    race.act(0, { n, i: [input] });
    race.step();
  }
  assert.equal(race.view(0).mine!.ack, 120);
  assert.ok(Math.hypot(mine.x - race.racers[0]!.k.x, mine.z - race.racers[0]!.k.z) < 1e-6);
  const { run } = race.racers[0]!.k;
  for (let k = 0; k < 30; k++) { race.act(0, { n: 120 + (k + 1) * 40, i: Array.from({ length: 40 }, () => [0, 1, 0, 0]) }); race.step(); }
  assert.ok(race.racers[0]!.k.run - run < 40, `${race.racers[0]!.k.run - run}`);
  race.act(0, { n: 5000, i: [['x', 1], null, [Infinity, 1, 0, 0]] });
  race.step();
  assert.ok(Number.isFinite(race.racers[0]!.k.x));
});

test('kart: against a wall, it is led back to the road', () => {
  const track = trackOf('costa');
  const k = gridKart(track, 0);
  k.a -= Math.PI / 2;
  const { run } = k;
  for (let i = 0; i < 360; i++) drive(k, [0, 1, 0, 0], track);
  assert.ok(k.run - run > 15, `${k.run - run}`);
});

test('over a real connection', async () => {
  const social = platform({ env: {} });
  const server = createServer((req, res) => void social.handle(req, res));
  server.on('upgrade', social.upgrade);
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  const ws = new WebSocket(`ws://localhost:${port}/api/arcade`);
  const got: FromArcade[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d)) as FromArcade));
  await new Promise((done) => ws.on('open', done));
  ws.send(JSON.stringify({ t: 'create', game: 'kartgmo', nick: '', ticket: '', options: {} }));
  ws.send(JSON.stringify({ t: 'start' }));
  await new Promise((done) => setTimeout(done, 600));
  const states = got.filter((m) => m.t === 'state').length;
  assert.ok(states > 6 && states < 20, `${states} snapshots`);
  assert.deepEqual(await (await fetch(`http://localhost:${port}/api/arcade/online`)).json(), { kartgmo: 1, golgmo: 0, basketgmo: 0, avionesgmo: 0, pajarosgmo: 0, bicigmo: 0, motogmo: 0, patinetagmo: 0, robogmo: 0, bloquesgmo: 0, mesagmo: 0 });
  social.close();
  server.close();
});
