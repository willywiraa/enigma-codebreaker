// The messages between the game (webview) and the Devvit server.
import type { Mode, Puzzle } from './puzzle';
import type { DayResult, Progress } from './progress';

export interface DayStats {
  /** Players who broke this day's intercept. */
  breaks: number;
  /** Players who lost it. */
  lost: number;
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

export interface PostedResponse {
  type: 'posted';
  id: string;
  /** False when Reddit wouldn't let the app post as the player, so the app posted it. */
  asUser: boolean;
  chatter: ChatterItem[];
}

export interface ErrorResponse {
  type: 'error';
  message: string;
}
