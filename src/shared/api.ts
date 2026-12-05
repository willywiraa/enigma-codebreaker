// The messages between the game (webview) and the Devvit server.
import type { Ending } from './endings';
import type { Mode, Puzzle } from './puzzle';
import type { DayResult, Progress } from './progress';

export interface DayStats {
  /** Players who broke this day's intercept. */
  breaks: number;
  /** Players who lost it. */
  lost: number;
  /** Days with a part 2: how many players reached each ending. */
  endings?: Record<Ending, number>;
}

/** A coded comment from the post's thread. */
export interface ChatterItem {
  id: string;
  author: string;
  groups: string;
  createdAt: number;
}

export interface InitResponse {
  type: 'init';
  mode: Mode;
  day: number;
  puzzle: Puzzle;
  /** Null when logged out: the game is playable but nothing is saved. */
  username: string | null;
  progress: Progress;
  stats: DayStats;
  chatter: ChatterItem[];
}

export interface ResultRequest {
  result: DayResult;
}

export interface ResultResponse {
  type: 'result';
  progress: Progress;
  stats: DayStats;
}

export interface CodedRequest {
  text: string;
}

/** Posted as the player (never by the app for them). */
export interface PostedResponse {
  type: 'posted';
  id: string;
  chatter: ChatterItem[];
}

/** Posting a result needs the player's explicit yes, after they've read it. */
export interface ShareRequest {
  confirm: true;
}

/** The result exactly as it would be posted, and who it would be posted as. */
export interface SharePreviewResponse {
  type: 'preview';
  text: string;
  username: string;
}

export interface ErrorResponse {
  type: 'error';
  message: string;
}
