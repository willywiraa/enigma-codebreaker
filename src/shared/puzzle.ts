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
}

/**
 * Week-mode puzzle types, in the order they can appear in a day:
 * crib (find where the crib sits) → menu (trace a letter loop for the Bombe)
 * → [the machine run] → turnover (which rotor kicked over) → cryptogram
 * (read the swapped letters out of the message).
 */
export type StageKind = 'crib' | 'menu' | 'turnover' | 'cryptogram';

/** classic: crib → run → 2–3 swaps. week: 2–4 chained puzzles a day. */
export type Mode = 'classic' | 'week';

/** Intercept No. 1 went out on this day (UTC). */
export const EPOCH_UTC = Date.UTC(2026, 10, 11);
/** Day 1 of the week-mode prototype's story (UTC). */
export const WEEK_EPOCH_UTC = Date.UTC(2026, 10, 26);
export const epochFor = (mode: Mode) => (mode === 'week' ? WEEK_EPOCH_UTC : EPOCH_UTC);
export const DAY = 86_400_000;

export function dayIndex(now = Date.now(), epoch = EPOCH_UTC): number {
  return Math.max(0, Math.floor((now - epoch) / DAY));
}

export function msToNextKey(now = Date.now()): number {
  return DAY - ((now - EPOCH_UTC) % DAY);
}

export function puzzleForDay(puzzles: Puzzle[], day: number): Puzzle {
  return puzzles[day % puzzles.length];
}
