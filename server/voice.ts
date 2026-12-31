import { createHmac } from 'node:crypto';
import type { VoiceServer, VoiceSignal } from '../shared/voice.ts';

const MAX_SDP = 6000;
const MAX_CANDIDATE = 1000;
/** How long a TURN password works. */
const TURN_SECONDS = 4 * 3600;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Copies only the known fields, so nothing else can be sent to the other person. null = not a valid signal. */
export function voiceSignalOf(raw: unknown): VoiceSignal | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { t, call, sdp, candidate, mid, line } = raw as Record<string, unknown>;
  if (!text(call, 40)) return null;
  if (t === 'offer' || t === 'answer') return text(sdp, MAX_SDP) ? { t, call, sdp } : null;
  if (t !== 'ice' || !text(candidate, MAX_CANDIDATE)) return null;
  return { t, call, candidate, mid: text(mid, 40) ? mid : null, line: Number.isInteger(line) ? line as number : null };
}

const list = (value: string) => value.split(',').map((v) => v.trim()).filter(Boolean);

/** STUN and TURN servers for one call. The TURN password expires (coturn's `use-auth-secret`), so the secret stays here. */
export function voiceServersFrom(env: Record<string, string | undefined>): (now?: number) => VoiceServer[] {
  const stun = list(env.VOICE_STUN_URLS ?? 'stun:stun.l.google.com:19302');
  const turn = list(env.VOICE_TURN_URLS ?? '');
  const secret = env.VOICE_TURN_SECRET?.trim();
  if (turn.length && !secret) throw new Error('VOICE_TURN_URLS needs VOICE_TURN_SECRET');
  return (now = Date.now()) => {
    const servers: VoiceServer[] = [];
    if (stun.length) servers.push({ urls: stun });
    if (turn.length && secret) {
      const username = `${Math.floor(now / 1000) + TURN_SECONDS}:manugames`;
      servers.push({ urls: turn, username, credential: createHmac('sha1', secret).update(username).digest('base64') });
    }
    return servers;
  };
}
