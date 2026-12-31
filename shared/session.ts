/** What the menu tells its server about a visit. Anonymous: never add nicknames, codes or anything a person writes. */

export const EVENTS = ['session_start', 'session_resume', 'session_leave', 'game_open', 'game_down', 'client_error'] as const;
export interface SessionEvent {
  sessionId: string;
  event: typeof EVENTS[number];
  game?: string;
  /** Mode or world, or 'join' for a friend's room. */
  detail?: string;
  message?: string;
  durationMs?: number;
  device?: 'phone' | 'computer';
  appVersion?: string;
}
