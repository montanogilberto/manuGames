import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { isGame } from '../shared/catalog.ts';
import { Lobby, type Wire } from './lobby.ts';
import { Presence, Refusal, presenceHandler, readBody } from './presence.ts';
import { voiceServersFrom } from './voice.ts';

const LIVE = '/api/live';
const MAX_WIRES = 3000;
const MAX_WIRES_PER_ADDRESS = 60;
/** To say who it is after connecting. */
const HELLO_MS = 10_000;
const PING_MS = 25_000;
/** Messages per second that a page may send, on average, with some to spare. */
const TALK = { perSecond: 5, spare: 20 };

const hash = (text: string) => createHash('sha256').update(text).digest();

/** GAME_KEYS="supergmo:secret,fightgmo:another": the key with which each game reports its matches. */
export function gameKeysFrom(env: Record<string, string | undefined>): (key: string) => string | null {
  const keys = (env.GAME_KEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((pair) => {
    const at = pair.indexOf(':');
    const [game, key] = [pair.slice(0, at), pair.slice(at + 1)];
    // The value is never shown: it is a secret.
    if (at < 1 || !isGame(game) || key.length < 24) throw new Error('GAME_KEYS needs game:key pairs, with registered games and keys of 24 characters or more');
    return { game, hash: hash(key) };
  });
  return (key) => { const given = hash(key); return keys.find((k) => timingSafeEqual(k.hash, given))?.game ?? null; };
}

export interface PlatformOptions { trustProxy?: boolean; env?: Record<string, string | undefined> }

/** Everything social: friends, voice, chat room and matches of the games. */
export function platform({ trustProxy = false, env = process.env }: PlatformOptions = {}) {
  const presence = new Presence(Date.now, voiceServersFrom(env));
  const lobby = new Lobby(presence);
  const friends = presenceHandler({ trustProxy, env, presence });
  const gameOf = gameKeysFrom(env);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const alive = new WeakSet<WebSocket>();
  const wiresOf = new Map<string, number>();

  sockets.on('connection', (socket: WebSocket) => {
    let token: string | null = null;
    let credit = TALK.spare;
    let at = Date.now();
    const wire: Wire = { send: (message) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message)); } };
    const late = setTimeout(() => socket.close(4401), HELLO_MS);
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => { clearTimeout(late); if (token) lobby.bye(wire, token); });
    socket.on('message', (data, binary) => {
      const now = Date.now();
      credit = Math.min(TALK.spare, credit + ((now - at) / 1000) * TALK.perSecond) - 1;
      at = now;
      if (credit < 0 || binary) { socket.close(4429); return; }
      let raw: unknown;
      try { raw = JSON.parse(String(data)); } catch { socket.close(4400); return; }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { socket.close(4400); return; }
      const message = raw as Record<string, unknown>;
      try {
        if (token) lobby.handle(wire, token, message);
        else if (message.t === 'hello') { token = lobby.hello(wire, message.token); if (token) clearTimeout(late); else socket.close(4401); }
        else socket.close(4401);
      } catch (e) { console.error('[lobby] failed:', (e as Error).message); socket.close(1011); }
    });
  });

  const tick = setInterval(() => { try { lobby.refresh(); } catch (e) { console.error('[lobby] refresh failed:', (e as Error).message); } }, 1000);
  const ping = setInterval(() => { for (const s of sockets.clients) { if (!alive.delete(s)) s.terminate(); else s.ping(); } }, PING_MS);
  tick.unref(); ping.unref();

  const addressOf = (req: IncomingMessage) => (trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim().replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1') : '') || (req.socket.remoteAddress ?? '');

  /** POST /api/games/match and /api/games/end, for the servers of the games. */
  const games = async (req: IncomingMessage, res: ServerResponse, action: string) => {
    const reply = (status: number, error?: string, body: object = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(error ? { error } : body));
    };
    try {
      if (req.method !== 'POST' || (action !== 'match' && action !== 'end')) return reply(404, 'NOT_FOUND');
      const game = gameOf(/^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '');
      if (!game) return reply(401, 'BAD_KEY');
      const body = await readBody(req, 8192);
      const answer = action === 'match' ? { nicks: presence.report(game, body) } : {};
      if (action === 'end') presence.endMatch(game, body.session);
      lobby.refresh();
      return reply(200, undefined, answer);
    } catch (e) {
      if (e instanceof Refusal) return reply(400, e.code);
      console.error('[games] failed:', (e as Error).message);
      return reply(500, 'SERVER_ERROR');
    }
  };

  return {
    handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
      const action = /^\/api\/games\/([a-z]+)$/.exec((req.url ?? '').split('?')[0]!)?.[1];
      return action ? games(req, res, action) : friends(req, res);
    },
    /** False when the connection is not for the chat room, so that someone else may take it. */
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
      if ((req.url ?? '').split('?')[0] !== LIVE) return false;
      const address = addressOf(req);
      const open = wiresOf.get(address) ?? 0;
      if (sockets.clients.size >= MAX_WIRES || open >= MAX_WIRES_PER_ADDRESS) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); return true; }
      sockets.handleUpgrade(req, socket, head, (ws) => {
        wiresOf.set(address, (wiresOf.get(address) ?? 0) + 1);
        ws.on('close', () => { const left = wiresOf.get(address)! - 1; if (left > 0) wiresOf.set(address, left); else wiresOf.delete(address); });
        sockets.emit('connection', ws, req);
      });
      return true;
    },
    close(): void { clearInterval(tick); clearInterval(ping); for (const s of sockets.clients) s.terminate(); },
  };
}
