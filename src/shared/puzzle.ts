import type { EnigmaKey } from './enigma';

export interface Operator {
  callSign: string;
  /** One line shown on the start screen and as the first hint. */
  habit: string;
  /** Crib phrase with spaces, e.g. "WEATHER REPORT". */
  crib: string;
}

export interface Puzzle {
  operator: Operator;
  /** Plaintext with word gaps, letters A–Z only. */
  plaintext: string;
  /** Crib, letters only. */
  crib: string;
  /** Index of the crib in the letters-only plaintext / ciphertext. */
  cribPos: number;
  /** Ciphertext, letters only. */
  cipher: string;
  key: EnigmaKey;
  /** Cables the machine run recovers and hands to the player. */
  given: string[];
  /** Cables the player has to work out from the partial decrypt. */
  missing: string[];
  /** Week mode: the puzzles this day chains together, in play order. */
  stages?: StageKind[];
  /** Week mode, turnover stage: index of the letter where the middle rotor kicks over. */
  turnoverAt?: number;
  /** Week mode, menu stage: one loop that works (crib columns), for checking. */
  menuLoop?: number[];
  /** Week mode: the five-letter follow-up that decides how the day ends. */
  part2?: Part2;
  /** Week mode: a short hash of what the day was built from, so a rebuild can tell an edited day. */
  source?: string;
}

/**
 * Part 2 of a day's intercept, sent with the 1940 indicator procedure: a start
 * setting in the clear, the message key enciphered at it, then five letters
 * enciphered on the message key. What the machine prints decides the ending
 * (shared/endings.ts).
 */
/** An ending clip's two captions: the setup over its first half, the punchline over the second. */
export type Captions = [string, string];

export interface Part2 {
  /** The start setting, sent in the clear, e.g. "GKW". */
  clear: string;
  /** The message key enciphered at the clear setting, e.g. "XQR". */
  indicator: string;
  /** Five cipher letters. */
  cipher: string;
  /** What the tape prints on the exact procedure, the clear-group slip and the indicator slip. */
  words: { england: string; german: string; unhinged: string };
  /** One line for each way the day can end. */
  lines: { england: string; decoy: string; unhinged: string; gibberish: string; lost: string };
  /** Each ending's video (.mp4), or until it's made its still (.jpg): a path under the bundled clips/ folder. */
  clips?: { england?: string; german?: string; unhinged?: string };
  /**
   * Two captions for each ending's clip, the setup and then the punchline, which
   * the game draws over the clip (src/client/ui/ending.ts): clips hold no text.
   */
  captions?: { england?: Captions; german?: Captions; unhinged?: Captions };
}

/**
 * Week-mode puzzle types, in the order they can appear in a day:
 * crib (find where the crib sits) → menu (trace a letter loop for the Bombe)
 * → [the machine run] → turnover (which rotor kicked over) → cryptogram
 * (read the swapped letters out of the message).
 */
export type StageKind = 'crib' | 'menu' | 'turnover' | 'cryptogram';

/**
 * The Rotor stage (turnover: test the five rotors, use the right one) is switched
 * off for now. No day lists it (week:check refuses it), and a day that did would
 * skip it: the Bombe run then names all three rotors and reads the message
 * without the broken stretch. Its code stays: to bring it back, set this to true
 * and write turnover into the days that should have it.
 */
export const ROTOR_STAGE = false;

/** The stages a day actually plays: its own list, minus any that are switched off. */
export function dayStages(p: Pick<Puzzle, 'stages'>): StageKind[] | undefined {
  return ROTOR_STAGE ? p.stages : p.stages?.filter((s) => s !== 'turnover');
}

/** classic: crib → run → 2–3 swaps. week: 2–4 chained puzzles a day. */
export type Mode = 'classic' | 'week';

/** Intercept No. 1 went out on this day (UTC). */
export const EPOCH_UTC = Date.UTC(2026, 10, 11);
/**
 * Day 1 of week mode's story, the start of week 1 (UTC): Sunday 6 Dec 2026, so
 * every week starts on a Sunday. (The first run started 26 Nov; it was restarted.)
 */
export const WEEK_EPOCH_UTC = Date.UTC(2026, 11, 6);
/**
 * This run of the game, named by its start date. Saved data lives under it (Redis
 * keys on Reddit, the local progress key), so moving the start date starts every
 * count afresh: day 1's post, players' progress, stats and comment limits.
 */
export const RUN = new Date(WEEK_EPOCH_UTC).toISOString().slice(0, 10);
export const epochFor = (mode: Mode) => (mode === 'week' ? WEEK_EPOCH_UTC : EPOCH_UTC);
export const DAY = 86_400_000;

export function dayIndex(now = Date.now(), epoch = EPOCH_UTC): number {
  return Math.max(0, Math.floor((now - epoch) / DAY));
}

export function msToNextKey(now = Date.now()): number {
  return DAY - ((now - EPOCH_UTC) % DAY);
}

/** The day's own intercept; past the end of the set, it starts again from the top. */
export function puzzleForDay(puzzles: Puzzle[], day: number): Puzzle {
  return puzzles[day] ?? puzzles[day % puzzles.length];
}
