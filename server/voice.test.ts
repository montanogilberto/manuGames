import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { Connected } from '../shared/friends.ts';
import type { VoiceNews, VoiceSignal } from '../shared/voice.ts';
import { Presence, presenceHandler } from './presence.ts';
import { voiceServersFrom, voiceSignalOf } from './voice.ts';

const refused = (code: string) => (e: unknown) => (e as { code?: string }).code === code;
const offer: VoiceSignal = { t: 'offer', call: 'c1', sdp: 'v=0\r\n'.padEnd(5500, 'a') };
const SERVERS = [{ urls: ['stun:x'] }];

function group() {
  let t = 1_000_000;
  const p = new Presence(() => t, () => SERVERS);
  const a = p.connect('Jaguar Veloz 27', undefined);
  const b = p.connect('Lobo Feliz 30', a.group);
  const c = p.connect('Puma Audaz 44', a.group);
  /** -1 is never the current version, so this answers at once and confirms nothing. */
  const news = (x: Connected) => p.listen(x.token, -1);
  const session = async (x: Connected) => (await news(x)).speakers.find((s) => s.me)!.session;
  return { p, a, b, c, news, session, pass: (ms: number) => { t += ms; } };
}

test('everyone in the group can be in the voice chat at once', async () => {
  const { p, a, b, c, news } = group();
  assert.deepEqual(await news(a), { version: 0, speakers: [], servers: [], signals: [] });
  p.enterVoice(a.token, false); p.enterVoice(b.token, true); p.enterVoice(c.token, false);
  for (const x of [a, b, c]) {
    const got = await news(x);
    assert.deepEqual(got.speakers.map((s) => [s.nick, s.muted]), [[a.nick, false], [b.nick, true], [c.nick, false]]);
    assert.deepEqual(got.speakers.filter((s) => s.me).map((s) => s.nick), [x.nick]);
    assert.deepEqual(got.servers, SERVERS);
  }
  p.mute(b.token, false); p.leaveVoice(c.token);
  assert.deepEqual((await news(a)).speakers.map((s) => [s.nick, s.muted]), [[a.nick, false], [b.nick, false]]);
});

test('signals reach only the person they are for, once, and only if both turned voice on', async () => {
  const { p, a, b, c, news, session } = group();
  p.enterVoice(b.token, false); p.enterVoice(c.token, false);
  const to = await session(b);
  p.signal(a.token, [{ to, signal: offer }]);
  assert.deepEqual((await news(b)).signals, [], 'the sender has not turned voice on');
  p.enterVoice(a.token, false);
  const from = await session(a);
  p.signal(a.token, [{ to, signal: { ...offer, extra: 'x' } }]);
  const got = await news(b);
  assert.deepEqual(got.signals.map((s) => [s.from, s.signal]), [[from, offer]]);
  assert.equal((await news(b)).signals.length, 1, 'kept until confirmed');
  assert.deepEqual((await news(c)).signals, []);
  const waiting = p.listen(b.token, got.version);
  p.mute(a.token, true);
  assert.deepEqual((await waiting).signals, [], 'confirmed');
  p.enterVoice(b.token, false);
  p.signal(a.token, [{ to, signal: offer }]);
  assert.deepEqual((await news(b)).signals, [], 'meant for an earlier session');
});

test('another group neither sees nor reaches the voice chat', async () => {
  const { p, a, news, session } = group();
  const other = p.connect('Zorro Genial 50', undefined);
  p.enterVoice(a.token, false); p.enterVoice(other.token, false);
  p.signal(other.token, [{ to: await session(a), signal: offer }]);
  assert.deepEqual((await news(a)).signals, []);
  assert.deepEqual((await news(other)).speakers.map((s) => s.nick), [other.nick]);
});

test('closing the page, leaving, changing session or going silent ends voice', async () => {
  const { p, a, b, news, pass } = group();
  const speakers = async () => (await news(a)).speakers.length;
  p.enterVoice(b.token, false); assert.equal(await speakers(), 1);
  p.away(b.token); assert.equal(await speakers(), 0); p.beat(b.token, null);
  p.enterVoice(b.token, false); const back = p.connect(b.nick, a.group, b.token); assert.equal(await speakers(), 0);
  p.enterVoice(back.token, false); p.leave(back.token); assert.equal(await speakers(), 0);
  const c = p.connect(b.nick, a.group); p.enterVoice(c.token, false);
  pass(100_000); p.beat(a.token, null); assert.equal(await speakers(), 1);
  pass(60_000); assert.equal(await speakers(), 0);
});

test('bad requests are refused', () => {
  const { p, a } = group();
  assert.throws(() => p.enterVoice(a.token, 'x'), refused('BAD_REQUEST'));
  p.enterVoice(a.token, false);
  for (const bad of [null, 'x', [null], [{ to: 'x' }], Array(9).fill({ to: 'x', signal: offer })]) assert.throws(() => p.signal(a.token, bad), refused('BAD_REQUEST'));
});

test('malformed signals are refused', () => {
  for (const bad of [null, 'x', {}, { t: 'offer', call: 'c' }, { t: 'offer', call: 'c', sdp: 'x'.repeat(6001) }, { t: 'bye', call: 'c' }, { t: 'ice', call: 1, candidate: '' }]) assert.equal(voiceSignalOf(bad), null);
  assert.deepEqual(voiceSignalOf({ t: 'ice', call: 'c', candidate: 'a', mid: 5, line: 'z', other: 1 }), { t: 'ice', call: 'c', candidate: 'a', mid: null, line: null });
});

test('TURN passwords are temporary and never include the secret', () => {
  const servers = voiceServersFrom({ VOICE_STUN_URLS: '', VOICE_TURN_URLS: 'turn:x', VOICE_TURN_SECRET: 'hidden' })(0);
  assert.deepEqual(servers, [{ urls: ['turn:x'], username: '14400:manugames', credential: createHmac('sha1', 'hidden').update('14400:manugames').digest('base64') }]);
  assert.throws(() => voiceServersFrom({ VOICE_TURN_URLS: 'turn:x' }));
});

test('over HTTP: a waiting question is answered as soon as someone enters', async () => {
  const handler = presenceHandler({ env: { VOICE_STUN_URLS: '' } });
  const server = createServer((req, res) => void handler(req, res)).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api/friends/`;
  const post = async <T>(action: string, body: object, token = '') => {
    const res = await fetch(base + action, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
    return { status: res.status, data: await res.json() as T };
  };
  try {
    const { data: a } = await post<Connected>('connect', { nick: 'Jaguar Veloz 27' });
    const { data: b } = await post<Connected>('connect', { nick: 'Lobo Feliz 30', group: a.group });
    const waiting = post<VoiceNews>('listen', { after: 0 }, b.token);
    await post('speak', { muted: false }, a.token);
    const { speakers } = (await waiting).data;
    assert.deepEqual(speakers.map((s) => s.nick), [a.nick]);
    await post('speak', { muted: false }, b.token);
    const signals = Array(8).fill({ to: speakers[0]!.session, signal: offer });
    assert.equal((await post('signal', { signals }, b.token)).status, 200, 'a full batch of offers fits');
    assert.equal((await post<VoiceNews>('listen', { after: 0 }, a.token)).data.signals.length, 8);
    assert.equal((await post('listen', { after: 0 })).status, 401);
  } finally {
    server.close(); server.closeAllConnections();
  }
});
