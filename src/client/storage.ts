// Saved progress. Local play keeps it in localStorage. On Reddit the Devvit
// server keeps it in Redis; this holds the copy that came with /api/init and
// sends each new result back. The rules live in shared/progress.ts.
import { applyResult, emptyProgress, rankFor, streakOn, type DayResult, type Progress } from '../shared/progress';

export type { DayResult } from '../shared/progress';
export { rankFor };

let key = 'cb.progress.v1';
let progress: Progress | null = null;
let send: ((r: DayResult) => void) | null = null;

function loadLocal(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(key) || '');
    if (p && typeof p.streak === 'number') return p;
  } catch {
    /* first run */
  }
  return emptyProgress();
}

const get = () => (progress ??= loadLocal());

/** Local play: keeps each game mode's progress apart. Call before anything reads progress. */
export function useProgressKey(k: string) {
  key = k;
  progress = null;
}

/** Play on Reddit: start from the server's copy, and send results back to it. */
export function useRemoteProgress(p: Progress, sendResult: (r: DayResult) => void) {
  progress = p;
  send = sendResult;
}

/** The server's copy after it saved a result. */
export function replaceProgress(p: Progress) {
  progress = p;
}

export const currentStreak = (day: number) => streakOn(get(), day);
export const resultFor = (day: number): DayResult | undefined => get().results[day];
export const totalBreaks = () => get().breaks;
/** True once any intercept has been played to the end (broken or lost): a first-time player has none. */
export const playedAny = () => Object.keys(get().results).length > 0;

export function recordResult(r: DayResult) {
  const { progress: next, counted } = applyResult(get(), r);
  if (!counted) return next;
  progress = next;
  if (send) send(r);
  else localStorage.setItem(key, JSON.stringify(next));
  return next;
}
