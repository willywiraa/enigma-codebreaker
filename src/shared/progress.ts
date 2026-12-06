// A player's daily progress: streak, rank and results. Pure rules, shared by
// the browser (local play) and the Devvit server (play on Reddit, kept in Redis).
import { ENDING_NAME, type Ending, type Route } from './endings';
import type { StageKind } from './puzzle';

export interface DayResult {
  day: number;
  seconds: number;
  misdrops: number;
  wasted: number;
  clean: boolean;
  plaintext: string;
  /** Week mode: ran out of mistakes before finishing. */
  lost?: boolean;
  /** Week mode: mistakes made. */
  wrong?: number;
  /** Week mode: every move in order, as 🟩 (right) or 🟥 (wrong). */
  trail?: string;
  /** 1–3, from helps used and slips made (0 if lost). */
  stars?: number;
  /** Helps used. */
  helps?: number;
  /** Played on Expert rules. */
  expert?: boolean;
  /** Days with a part 2: how the day ended, and the route that led there. */
  ending?: Ending;
  route?: Route;
}

export interface Progress {
  lastDay: number;
  streak: number;
  best: number;
  breaks: number;
  results: Record<number, DayResult>;
}

export const emptyProgress = (): Progress => ({ lastDay: -10, streak: 0, best: 0, breaks: 0, results: {} });

/** The streak as of `day`: it lapses if yesterday was missed. */
export function streakOn(p: Progress, day: number) {
  return p.lastDay >= day - 1 ? p.streak : 0;
}

/**
 * Records a day's result. The first result for a day counts; replays don't.
 * A lost intercept breaks the streak; the next break starts it again at 1.
 * An older day played late (its post opened after a later day was played)
 * counts its result and break, but leaves the streak alone, win or lose:
 * catching up on old posts must never cost a streak.
 */
export function applyResult(p: Progress, r: DayResult): { progress: Progress; counted: boolean } {
  if (p.results[r.day]) return { progress: p, counted: false };
  if (r.day < p.lastDay)
    return {
      counted: true,
      progress: { ...p, breaks: p.breaks + (r.lost ? 0 : 1), results: { ...p.results, [r.day]: r } },
    };
  const streak = r.lost ? 0 : p.lastDay === r.day - 1 ? p.streak + 1 : 1;
  return {
    counted: true,
    progress: {
      lastDay: r.day,
      streak,
      best: Math.max(p.best, streak),
      breaks: p.breaks + (r.lost ? 0 : 1),
      results: { ...p.results, [r.day]: r },
    },
  };
}

const RANKS: [number, string][] = [
  [0, 'Recruit'],
  [1, 'Wren'],
  [3, 'Indexer'],
  [7, 'Cribster'],
  [14, 'Cryptanalyst'],
  [30, 'Head of Hut'],
];

/** The rank, and the next one: `need` more breaks to reach it, out of `span` from this rank to that. */
export function rankFor(breaks: number) {
  let i = 0;
  while (i + 1 < RANKS.length && breaks >= RANKS[i + 1]![0]) i++;
  const next = RANKS[i + 1];
  return { name: RANKS[i]![1], next: next ? { name: next[1], need: next[0] - breaks, span: next[0] - RANKS[i]![0] } : null };
}

/** HUD and share labels for each beat of a day. */
export const STAGE_LABEL: Record<StageKind | 'run', string> = { crib: 'Crib', menu: 'Menu', run: 'Bombe', turnover: 'Rotor', cryptogram: 'Cables' };

/** The trail in plain text, like the pencil marks on the card: a tick for a right move, a cross for a slip. */
const TRAIL_TEXT: Record<string, string> = { '🟩': '✓', '🟥': '✗' };

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, '0')}`;

/** A spoiler-free summary of a day's result, for the Reddit thread. */
export function resultSummary(day: number, r: DayResult, stages: StageKind[] | undefined) {
  const stars = r.stars ? ` ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : '';
  const head = r.lost
    ? `Codebreaker No. ${day + 1}: lost`
    : `Codebreaker No. ${day + 1}: broken in ${clock(r.seconds)}${stars}${r.expert ? ' · Expert' : ''}`;
  // same order as the in-game plan: puzzles before the Bombe run, the run, puzzles after it
  const seq: (StageKind | 'run')[] = stages?.length
    ? [...stages.filter((s) => s === 'crib' || s === 'menu'), 'run', ...stages.filter((s) => s === 'turnover' || s === 'cryptogram')]
    : [];
  const plan = seq.map((s) => STAGE_LABEL[s]).join(' · ');
  // the trail is stored as squares (older saves too): it's shared as plain marks
  const trail = [...(r.trail ?? '')].map((m) => TRAIL_TEXT[m] ?? '').join('');
  // names the ending, never the word, so the thread stays spoiler-free
  const ending = r.ending ? `Ending: ${ENDING_NAME[r.ending]}` : '';
  return [head, plan, trail, ending].filter(Boolean).join('\n');
}
