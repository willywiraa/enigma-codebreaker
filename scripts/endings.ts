// Part 2's hidden words: the search that lets one five-letter cipher end the
// day three ways (docs/content.md, "Hidden endings").
//
// Part 2 goes out with the 1940 indicator procedure: a start setting in the
// clear (G, e.g. GKW), the message key (K, e.g. PDP) enciphered at G (the
// indicator, e.g. XQR), then five cipher letters enciphered at K. The player
// prints those five letters from wherever they left the rotors:
//
//   rotors at K (the exact procedure)          -> the real target   (England)
//   rotors at G (the clear group used as key)  -> a believable decoy (German)
//   rotors at G, indicator typed, then printed -> the absurd word    (unhinged)
//   anywhere else                              -> gibberish          (German)
//
// The cipher letters and the cables are both free, so this is the Bombe's
// problem run backwards. Write a_i = cable(c_i) for the i-th cipher letter and
// R for the bare rotor wiring at each press. Decrypting at any setting gives
// cable(R(a_i)), so for each letter i the three routes need
//
//   cable(england_i)  = R_K[i](a_i)
//   cable(german_i)   = R_G[i](a_i)
//   cable(unhinged_i) = R_G[i+3](a_i)        (the indicator stepped G three times)
//
// Picking a_i fixes three cable ends at once. A depth-first search over the
// five a_i keeps the cables a consistent plugboard with few enough pairs; c_i
// is read back once part 1 has finished the board.
import { Enigma, REFLECTOR_B, ROTORS, chr, idx, type EnigmaKey } from '../src/shared/enigma';
import { shuffle } from '../src/shared/rng';

export const PART2_LEN = 5;

export interface EndingWords {
  england: string;
  german: string;
  unhinged: string;
}

/** A partial plugboard: board[a] = -1 is still open, board[a] = a stays unplugged. */
export type Board = Int8Array;

export interface Part2Fit {
  /** The start setting sent in the clear (window positions). */
  clear: [number, number, number];
  /** The message key (window positions). */
  key: [number, number, number];
  /** Cable ends the hidden words fix. */
  board: Board;
  /** a_i: what each cipher letter must become through the cables. */
  through: number[];
}

type Wheels = Pick<EnigmaKey, 'rotors' | 'rings'>;
type Pos = [number, number, number];

/**
 * The bare rotor stack (no cables) for one rotor order and ring setting, at
 * all 17,576 window settings at once, so a search can try every start for the
 * cost of a few lookups. Matches shared/enigma.ts press for press (checked in
 * the constructor).
 */
export class Scrambler {
  /** table[code * 26 + c]: where c comes out at window setting code = (l * 26 + m) * 26 + r. */
  readonly table: Int8Array;
  private notchM: number;
  private notchR: number;

  constructor(readonly w: Wheels) {
    const wheel = (i: number) => {
      const { wiring } = ROTORS[w.rotors[i]];
      const fwd = Int8Array.from(wiring, (ch) => idx(ch));
      const bwd = new Int8Array(26);
      fwd.forEach((o, k) => (bwd[o] = k));
      return { fwd, bwd, ring: w.rings[i] };
    };
    const [L, M, R] = [wheel(0), wheel(1), wheel(2)];
    const refl = Int8Array.from(REFLECTOR_B, (ch) => idx(ch));
    const thru = (t: Int8Array, pos: number, ring: number, c: number) => {
      const s = pos - ring;
      return (((t[(((c + s) % 26) + 26) % 26] - s) % 26) + 26) % 26;
    };
    this.table = new Int8Array(17576 * 26);
    for (let l = 0; l < 26; l++)
      for (let m = 0; m < 26; m++)
        for (let r = 0; r < 26; r++) {
          const base = ((l * 26 + m) * 26 + r) * 26;
          for (let c = 0; c < 26; c++) {
            let v = thru(R.fwd, r, R.ring, c);
            v = thru(M.fwd, m, M.ring, v);
            v = thru(L.fwd, l, L.ring, v);
            v = refl[v];
            v = thru(L.bwd, l, L.ring, v);
            v = thru(M.bwd, m, M.ring, v);
            this.table[base + c] = thru(R.bwd, r, R.ring, v);
          }
        }
    this.notchM = idx(ROTORS[w.rotors[1]].notch);
    this.notchR = idx(ROTORS[w.rotors[2]].notch);
    // the same answers as the real machine
    const e = new Enigma({ ...w, positions: [3, 4, 21], plugs: [] });
    const codes = this.steps([3, 4, 21], 30);
    for (let i = 0; i < 30; i++) {
      const t = e.pressTable();
      for (let c = 0; c < 26; c++) if (t[c] !== this.table[codes[i] * 26 + c]) throw new Error('Scrambler disagrees with Enigma');
    }
  }

  /** The window setting (as a code) the current flows through at each of n presses from `start`. */
  steps(start: readonly number[], n: number, out = new Int32Array(n)): Int32Array {
    let [l, m, r] = start;
    for (let i = 0; i < n; i++) {
      if (m === this.notchM) {
        m = (m + 1) % 26;
        l = (l + 1) % 26;
      } else if (r === this.notchR) m = (m + 1) % 26;
      r = (r + 1) % 26;
      out[i] = (l * 26 + m) * 26 + r;
    }
    return out;
  }

  /** The wiring at one window setting code, as a 26-letter table. */
  row(code: number): Int8Array {
    return this.table.subarray(code * 26, code * 26 + 26);
  }
}

/** The rotors' wiring (no cables) for each of n key presses from window setting `pos`. */
export function wirings(sc: Scrambler, pos: readonly number[], n: number): Int8Array[] {
  return Array.from(sc.steps(pos, n), (code) => sc.row(code));
}

/** Plugs x to y on the board, if that's consistent with what's there. */
export function plug(b: Board, x: number, y: number): boolean {
  if (b[x] >= 0) return b[x] === y;
  if (b[y] >= 0) return false; // y is taken (or y === x and x is open: handled above)
  b[x] = y;
  b[y] = x;
  return true;
}

export const pairsOn = (b: Board) => {
  let n = 0;
  for (let a = 0; a < 26; a++) if (b[a] > a) n++;
  return n;
};

/** The cables a board fixes, as "AB" pairs. */
export const cablesOn = (b: Board) => {
  const out: string[] = [];
  for (let a = 0; a < 26; a++) if (b[a] > a) out.push(chr(a) + chr(b[a]));
  return out;
};

/**
 * Tries one clear group and message key: returns the board and the a_i, or
 * null if no plugboard of at most `maxPairs` cables prints all three words.
 */
export function solvePart2(sc: Scrambler, clear: Pos, key: Pos, words: EndingWords, maxPairs: number, rnd: () => number): Part2Fit | null {
  const n = PART2_LEN;
  const RK = wirings(sc, key, n);
  const RG = wirings(sc, clear, n + 3);
  const t = [...words.england].map(idx);
  const d = [...words.german].map(idx);
  const u = [...words.unhinged].map(idx);
  const through: number[] = [];
  const letters = [...Array(26).keys()];
  let nodes = 0;
  const dfs = (i: number, b: Board): Board | null => {
    if (i === n) return b;
    for (const a of shuffle([...letters], rnd)) {
      if (++nodes > 4000) return null;
      const next = b.slice();
      if (!plug(next, t[i], RK[i][a]) || !plug(next, d[i], RG[i][a]) || !plug(next, u[i], RG[i + 3][a])) continue;
      if (pairsOn(next) > maxPairs) continue;
      through[i] = a;
      const done = dfs(i + 1, next);
      if (done) return done;
    }
    return null;
  };
  const board = dfs(0, new Int8Array(26).fill(-1));
  return board ? { clear, key, board, through: [...through] } : null;
}

/** Searches random clear groups and message keys for this rotor order and ring setting. */
export function fitPart2(sc: Scrambler, words: EndingWords, rnd: () => number, opts: { maxPairs?: number; tries?: number } = {}): Part2Fit | null {
  const maxPairs = opts.maxPairs ?? 8;
  const tries = opts.tries ?? 20_000;
  const r26 = () => Math.floor(rnd() * 26);
  for (let k = 0; k < tries; k++) {
    const clear: Pos = [r26(), r26(), r26()];
    const key: Pos = [r26(), r26(), r26()];
    if (clear.every((v, j) => v === key[j])) continue;
    const fit = solvePart2(sc, clear, key, words, maxPairs, rnd);
    if (fit) return fit;
  }
  return null;
}

export const windowsOf = (p: readonly number[]) => p.map((v) => chr(v)).join('');

/** What the machine prints for `cipher` from window setting `pos`, after typing `typed` there first. */
export function printFrom(key: EnigmaKey, pos: readonly number[], cipher: string, typed = ''): string {
  const e = new Enigma({ ...key, positions: [...pos] as Pos });
  if (typed) e.run(typed);
  return e.run(cipher);
}

export interface Part2Built {
  clear: string;
  indicator: string;
  cipher: string;
  /** The message key, for checks and the coach (the client works it out on its own). */
  key: string;
}

/**
 * Finishes part 2 on the day's full key: the indicator, the cipher, and the
 * checks that every route prints what it should and no near miss prints a word.
 */
export function buildPart2(dayKey: EnigmaKey, fit: Part2Fit, words: EndingWords, blocklist: Set<string>): Part2Built {
  const plugs = new Int8Array(26).map((_, i) => i);
  for (const p of dayKey.plugs) {
    plugs[idx(p[0])] = idx(p[1]);
    plugs[idx(p[1])] = idx(p[0]);
  }
  const cipher = fit.through.map((a) => chr(plugs[a])).join('');
  const keyLetters = windowsOf(fit.key);
  const indicator = new Enigma({ ...dayKey, positions: [...fit.clear] as Pos }).run(keyLetters);
  const exact = printFrom(dayKey, fit.key, cipher);
  const decoy = printFrom(dayKey, fit.clear, cipher);
  const unhinged = printFrom(dayKey, fit.clear, cipher, indicator);
  if (exact !== words.england || decoy !== words.german || unhinged !== words.unhinged)
    throw new Error(`part 2 routes print ${exact}/${decoy}/${unhinged}, not ${words.england}/${words.german}/${words.unhinged}`);
  // Near misses: a rotor one notch off either way, the indicator half typed or
  // typed with one key too many, and the indicator itself used as the setting.
  const near: [string, string][] = [];
  for (const base of [fit.key, fit.clear])
    for (let r = 0; r < 3; r++)
      for (const by of [-1, 1]) {
        const p = [...base];
        p[r] = (p[r] + by + 26) % 26;
        near.push([`${windowsOf(base)} rotor ${r + 1} ${by > 0 ? '+' : '-'}1`, printFrom(dayKey, p, cipher)]);
      }
  near.push(['indicator as the setting', printFrom(dayKey, [...indicator].map(idx), cipher)]);
  for (let k = 1; k <= 4; k++) if (k !== 3) near.push([`${k} indicator keys typed`, printFrom(dayKey, fit.clear, cipher, (indicator + indicator).slice(0, k))]);
  const designed = new Set([words.england, words.german, words.unhinged]);
  for (const [how, got] of near)
    if (designed.has(got) || blocklist.has(got)) throw new Error(`part 2 near miss (${how}) prints the word ${got}`);
  return { clear: windowsOf(fit.clear), indicator, cipher, key: keyLetters };
}
