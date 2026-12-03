// The weekly content files (content/weeks/week-NN.json): what the writing step
// produces and every later pipeline step reads. See docs/weekly-pipeline.md.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RotorName } from '../src/shared/enigma';
import { DAY, WEEK_EPOCH_UTC, type Operator, type Part2, type StageKind } from '../src/shared/puzzle';

/** Where an ending's target is, so the publish step can pick a matching library clip. */
export type Setting = 'coast' | 'city' | 'sea';
export const SETTINGS: Setting[] = ['coast', 'city', 'sea'];

export interface WeekDay {
  operator: Operator;
  /** Part 1's plaintext with word gaps: 37–39 letters, the crib inside it. */
  message: string;
  stages: StageKind[];
  /** Missing cables for the Cables stage (0 without one, at most 3). */
  swaps: number;
  /** Turnover days: the right-hand rotor. Left out, the builder picks I, III or V in turn. */
  right?: RotorName;
  part2?: {
    england: string;
    german: string;
    unhinged: string;
    settings: { england: Setting; german: Setting };
    lines: Part2['lines'];
    /** The unhinged clip's subject only, for its still (the look comes from the style kit). */
    shot: string;
    /** What moves in the clip, for the Flow prompt (the camera move is added from the style kit). */
    motion: string;
  };
  /** Filled in by the publish step: each ending's clip, under public/clips/. */
  clips?: Part2['clips'];
}

export interface WeekFile {
  week: number;
  /** The week's plot in a few sentences, handed to next week's writer. */
  plot: string;
  days: WeekDay[];
}

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const WEEKS_DIR = fileURLToPath(new URL('../content/weeks/', import.meta.url));
export const WEEK_JSON = fileURLToPath(new URL('../src/shared/week.json', import.meta.url));

const pad = (n: number) => String(n).padStart(2, '0');
export const weekFile = (n: number) => `${WEEKS_DIR}week-${pad(n)}.json`;
/** Each week's working folder: stills, the shot sheet, the clips Willy and Felix make. */
export const weekDir = (n: number) => `${WEEKS_DIR}week-${pad(n)}/`;

export function loadWeek(n: number): WeekFile {
  return JSON.parse(readFileSync(weekFile(n), 'utf8')) as WeekFile;
}

export function saveWeek(w: WeekFile) {
  mkdirSync(WEEKS_DIR, { recursive: true });
  writeFileSync(weekFile(w.week), JSON.stringify(w, null, 2) + '\n');
}

export function weekNumbers(): number[] {
  if (!existsSync(WEEKS_DIR)) return [];
  return readdirSync(WEEKS_DIR)
    .map((f) => f.match(/^week-(\d+)\.json$/)?.[1])
    .filter((n): n is string => !!n)
    .map(Number)
    .sort((a, b) => a - b);
}

/** Every week in order. Week n holds days 7(n-1) … 7n-1, counted from the week epoch. */
export function loadWeeks(): WeekFile[] {
  const weeks = weekNumbers().map(loadWeek);
  weeks.forEach((w, i) => {
    if (w.week !== i + 1) throw new Error(`content/weeks: expected week ${i + 1}, found week ${w.week} (weeks must run 1, 2, 3… with no gaps)`);
  });
  return weeks;
}

export const firstDayOf = (week: number) => (week - 1) * 7;

/** "Thu 3 Dec 2026": the date a day index plays (UTC). */
export function dateOfDay(day: number) {
  return new Date(WEEK_EPOCH_UTC + day * DAY).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The week that plays on a given date. */
export const weekOn = (ms: number) => Math.floor(Math.max(0, ms - WEEK_EPOCH_UTC) / DAY / 7) + 1;

/** True when this module is the script being run (not imported by another). */
export const isMain = (moduleUrl: string) => !!process.argv[1] && fileURLToPath(moduleUrl) === resolve(process.argv[1]);

/** Loads a local .env (gitignored) so API keys can live there instead of the shell. */
export function loadEnv() {
  try {
    process.loadEnvFile(ROOT + '.env');
  } catch {
    /* no .env: keys come from the environment */
  }
  // The fal.ai key may also be set under the name fal.ai's own docs use.
  process.env.FAL_KEY ??= process.env.FAL_API_KEY;
}
