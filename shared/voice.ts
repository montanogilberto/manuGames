/** What the menu and its server say to each other about the voice chat of a group. */

/**
 * What two browsers tell each other to open a direct audio connection (WebRTC). The server only passes it on.
 * `call` identifies one attempt, so leftovers of an earlier one are ignored.
 */
export type VoiceSignal =
  | { t: 'offer' | 'answer'; call: string; sdp: string }
  | { t: 'ice'; call: string; candidate: string; mid: string | null; line: number | null };

/** Helpers for finding a route to the other browsers. */
export interface VoiceServer { urls: string[]; username?: string; credential?: string }

/** Someone in the voice chat. `session` changes every time they enter; `person` is their id in the group. */
export interface Speaker { session: string; person: string; nick: string; me: boolean; muted: boolean }

/** Answer to `listen`. `version` goes back in the next question, and confirms the signals up to it. */
export interface VoiceNews {
  version: number;
  speakers: Speaker[];
  /** Empty for who is not in the voice chat. */
  servers: VoiceServer[];
  signals: { n: number; from: string; signal: VoiceSignal }[];
}

/** Signals travel in groups of up to this many. */
export const SIGNAL_BATCH = 8;
