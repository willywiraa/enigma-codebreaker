// The three endings (docs/gameplay.md, "Two-part intercept and three endings").
// Pure rules, shared by the game, the server and the generators: what the
// machine printed for part 2 decides how the day ends.
import { Enigma, chr, idx, type EnigmaKey } from './enigma';
import type { Part2 } from './puzzle';

/** Who the day went to. */
export type Ending = 'england' | 'german' | 'unhinged';
/** How it got there. */
export type Route = 'exact' | 'decoy' | 'unhinged' | 'gibberish' | 'lost';

export const ENDINGS: Ending[] = ['england', 'german', 'unhinged'];

/** England has one path; every slip but the "so close" one hands Germany the day. */
export const ENDING_OF: Record<Route, Ending> = {
  exact: 'england',
  decoy: 'german',
  unhinged: 'unhinged',
  gibberish: 'german',
  lost: 'german',
};

export const ENDING_NAME: Record<Ending, string> = { england: 'England', german: 'German', unhinged: 'Unhinged' };
/** For the shared result. No flag emoji: Windows shows them as plain letters. */
export const ENDING_MARK: Record<Ending, string> = { england: '✅', german: '🔥', unhinged: '🤪' };

/** Which route a printed part 2 took. */
export function routeFor(printed: string, part2: Part2): Route {
  if (printed === part2.words.england) return 'exact';
  if (printed === part2.words.german) return 'decoy';
  if (printed === part2.words.unhinged) return 'unhinged';
  return 'gibberish';
}

/** The ending card's line for a route. */
export const lineFor = (route: Route, part2: Part2) => part2.lines[route === 'exact' ? 'england' : route];

const windows = (s: string) => [...s].map(idx) as [number, number, number];

/** The message key: the indicator typed at the clear setting (the lamps the player reads). */
export function messageKey(dayKey: EnigmaKey, part2: Part2): string {
  return new Enigma({ ...dayKey, positions: windows(part2.clear) }).run(part2.indicator);
}

/** What the machine prints for part 2 from the given rotor windows and cables. */
export function printPart2(machine: Pick<EnigmaKey, 'rotors' | 'rings' | 'plugs'>, positions: readonly number[], part2: Part2): string {
  return new Enigma({ ...machine, positions: [...positions] as [number, number, number] }).run(part2.cipher);
}

/** "G K W": window letters spaced the way the slip prints them. */
export const spaced = (s: string) => [...s].join(' ');

/** Window positions as letters. */
export const windowLetters = (p: readonly number[]) => p.map((v) => chr(v)).join('');

/** "England 14% · German 52% · Unhinged 34%", or null before anyone has finished. */
export function endingSplit(counts: Partial<Record<Ending, number>> | undefined): string | null {
  const total = ENDINGS.reduce((n, e) => n + (counts?.[e] ?? 0), 0);
  if (!total) return null;
  // largest remainder, so the three always add up to 100
  const raw = ENDINGS.map((e) => ((counts?.[e] ?? 0) * 100) / total);
  const pct = raw.map(Math.floor);
  let left = 100 - pct.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) if (left-- > 0) pct[i]++;
  return ENDINGS.map((e, i) => `${ENDING_NAME[e]} ${pct[i]}%`).join(' · ');
}
