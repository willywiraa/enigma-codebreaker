// Builds the week-mode days into src/shared/week.json from the weekly content
// files in content/weeks/ (week n holds days 7(n-1) … 7n-1).
//
// Each day chains 2–4 puzzle types, in the order Bletchley worked:
//   crib       find where the crib sits (Enigma never turns a letter into itself)
//   menu       trace a loop of crib↔cipher letter pairs for the Bombe to test
//   [the machine run finds the rotor settings and most cables]
//   turnover   the decrypt turns to noise where the middle rotor kicked over;
//              read the window letter there and name the right-hand rotor
//   cryptogram read the swapped letters out of the message
// then part 2: five letters that print a different word depending on how the
// player works the indicator procedure (scripts/endings.ts).
//
// A key is searched for so that every stage in a day is fair:
//  * crib: the crib fits the ciphertext in exactly one spot;
//  * menu: the crib's letter pairs contain a loop of 3–6 letters;
//  * turnover: the middle rotor kicks over exactly once, well inside the
//    message, and the decrypt is clearly noise from that letter on;
//  * cryptogram: each missing cable is a clean two-way swap (its letters never
//    appear in the ciphertext), garbles 2+ letters, 25–45% of the message is
//    garbled, and the crib gives away some swaps but never all of them;
//  * part 2: the exact procedure prints the true word, the clear-group slip the
//    decoy, the indicator slip the unhinged word, and no near miss a word.
// The key is built in order: rotor order and rings; part 2, which fixes most
// cables; the missing cables; part 1's rotor start, which keeps the missing
// letters out of the cipher; then the cables part 2 left open.
//
// Run: npm run week          rebuild every day
//      npm run week:new      build only new or edited days (the rest are kept)
//      npm run week -- --day 9   rebuild one day (1-based), keep the rest

import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALPHABET, Enigma, cleanCribPositions, idx, lettersOnly, spaceLike, type EnigmaKey, type RotorName } from '../src/shared/enigma';
import { ENDINGS, type Ending } from '../src/shared/endings';
import type { Captions, Operator, Part2, Puzzle, StageKind } from '../src/shared/puzzle';
import { mulberry32, shuffle } from '../src/shared/rng';
import { Scrambler, buildPart2, cablesOn, fitPart2, type Board, type EndingWords } from './endings';
import { WEEK_JSON, isMain, loadWeeks } from './week-content';

export interface Day {
  op: Operator;
  text: string;
  stages: StageKind[];
  /** Missing cables for the cryptogram (0 when the day has none). */
  swaps: number;
  /** Turnover days: the right-hand rotor, so the answer differs day to day. */
  right?: RotorName;
  words?: EndingWords;
  lines?: Part2['lines'];
  clips?: Part2['clips'];
  captions?: Part2['captions'];
  creature?: Part2['creature'];
}

/** Each ending's captions, as the game reads them, from the day's scenes. */
export function captionsOf(scenes: Record<Ending, { captions?: Captions }>): Part2['captions'] {
  return Object.fromEntries(ENDINGS.filter((e) => scenes[e]?.captions?.length === 2).map((e) => [e, scenes[e].captions]));
}

/** Every day of every week, in play order. Turnover days without a chosen rotor take I, III and V in turn. */
function allDays(): Day[] {
  let turnovers = 0;
  return loadWeeks().flatMap((w) =>
    w.days.map((d): Day => ({
      op: d.operator,
      text: d.message,
      stages: d.stages,
      swaps: d.swaps,
      right: d.stages.includes('turnover') ? (d.right ?? (['I', 'III', 'V'] as RotorName[])[turnovers++ % 3]) : undefined,
      ...(d.part2
        ? {
            words: { england: d.part2.england, german: d.part2.german, unhinged: d.part2.unhinged },
            lines: d.part2.lines,
          }
        : {}),
      ...(d.clips ? { clips: d.clips } : {}),
      ...(d.part2?.scenes ? { captions: captionsOf(d.part2.scenes) } : {}),
      ...(d.part2?.creature ? { creature: d.part2.creature } : {}),
    })),
  );
}

const CABLES = 10;
const MAX_TRIALS = 200_000;
/** Cables part 2 may fix, leaving part 1 at least two to place itself. */
const PART2_PAIRS = 8;
/** Part 1 rotor starts tried for each part 2 fit and set of missing cables (all of them). */
const STARTS = 17576;
const ROTOR_NAMES: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];

const hitsIn = (plain: string, cable: string) => [...plain].filter((c) => c === cable[0] || c === cable[1]).length;
const bitCount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/**
 * k missing cables that make a fair, readable cryptogram (random-order search).
 * With a board from part 2, each cable is one part 2 already fixed or joins two
 * letters it left open, and the total stays within `CABLES`.
 */
function pickMissing(plain: string, crib: string, k: number, rnd: () => number, board?: Board): string[] | null {
  const minWrong = Math.max(2 * k, Math.ceil(plain.length * (k >= 4 ? 0.3 : 0.25)));
  const maxWrong = Math.floor(plain.length * 0.45);
  // The crib gives away some swaps, never all: with 4+ cables at least two
  // only show outside it, with 3 at least one.
  const maxInCrib = k >= 4 ? k - 2 : k - 1;
  const fixed = board ? cablesOn(board).length : 0;
  const candidates: { pair: string; hits: number; crib: boolean; extra: boolean }[] = [];
  for (let a = 0; a < 26; a++)
    for (let b = a + 1; b < 26; b++) {
      const onBoard = board && board[a] === b;
      if (board && !onBoard && (board[a] >= 0 || board[b] >= 0)) continue;
      const pair = ALPHABET[a] + ALPHABET[b];
      const hits = hitsIn(plain, pair);
      if (hits >= 2 && hits <= maxWrong) candidates.push({ pair, hits, crib: crib.includes(pair[0]) || crib.includes(pair[1]), extra: !onBoard });
    }
  shuffle(candidates, rnd);
  const chosen: typeof candidates = [];
  const used = new Set<string>();
  let nodes = 0;
  const dfs = (from: number, wrong: number, inCrib: number, extra: number): boolean => {
    if (++nodes > 20_000) return false;
    if (chosen.length === k) return wrong >= minWrong && inCrib >= 1;
    for (let i = from; i < candidates.length; i++) {
      const c = candidates[i];
      if (used.has(c.pair[0]) || used.has(c.pair[1])) continue;
      if (wrong + c.hits > maxWrong || inCrib + (c.crib ? 1 : 0) > maxInCrib) continue;
      if (fixed + extra + (c.extra ? 1 : 0) > CABLES) continue;
      chosen.push(c);
      used.add(c.pair[0]);
      used.add(c.pair[1]);
      if (dfs(i + 1, wrong + c.hits, inCrib + (c.crib ? 1 : 0), extra + (c.extra ? 1 : 0))) return true;
      chosen.pop();
      used.delete(c.pair[0]);
      used.delete(c.pair[1]);
    }
    return false;
  };
  return dfs(0, 0, 0, 0) ? chosen.map((c) => c.pair) : null;
}

/** Pairs the free letters into exactly `pairs` cables that each letter's `allowed` mask permits. */
function findCables(free: number[], allowed: number[], pairs: number, rnd: () => number): string[] | null {
  const unplugged = free.length - 2 * pairs;
  if (unplugged < 0) return null;
  const order = [...free].sort((a, b) => bitCount(allowed[a]) - bitCount(allowed[b]));
  const partner = new Int8Array(26).fill(-1);
  let nodes = 0;
  const dfs = (from: number, pairsLeft: number, singlesLeft: number): boolean => {
    if (++nodes > 4000) return false;
    let i = from;
    while (i < order.length && partner[order[i]] !== -1) i++;
    if (i === order.length) return pairsLeft === 0 && singlesLeft === 0;
    const a = order[i];
    const options: number[] = [];
    if (singlesLeft > 0 && (allowed[a] >> a) & 1) options.push(a);
    if (pairsLeft > 0)
      for (const b of free)
        if (b !== a && partner[b] === -1 && (allowed[a] >> b) & 1 && (allowed[b] >> a) & 1) options.push(b);
    for (const b of shuffle(options, rnd)) {
      partner[a] = b;
      partner[b] = a;
      if (dfs(i + 1, pairsLeft - (b === a ? 0 : 1), singlesLeft - (b === a ? 1 : 0))) return true;
      partner[a] = -1;
      partner[b] = -1;
    }
    return false;
  };
  if (!dfs(0, pairs, unplugged)) return null;
  const out: string[] = [];
  for (const a of free) if (partner[a] > a) out.push(String.fromCharCode(65 + a, 65 + partner[a]));
  return out;
}

/**
 * Index of the single middle-rotor kick, if it happens exactly once and well
 * inside the message. `codes` are the window settings at each press (Scrambler.steps).
 */
function turnoverFrom(start: readonly number[], codes: Int32Array) {
  const n = codes.length;
  let at = -1;
  let [l, m] = start;
  for (let i = 0; i < n; i++) {
    const nl = Math.floor(codes[i] / 676);
    const nm = Math.floor(codes[i] / 26) % 26;
    if (nl !== l) return null; // a double step would muddle the puzzle
    if (nm !== m) {
      if (at >= 0) return null;
      at = i;
    }
    [l, m] = [nl, nm];
  }
  return at >= 4 && at <= n - 6 ? at : null;
}

/** A loop of 3–6 crib columns: each column links its crib letter and cipher letter. */
function findLoop(crib: string, cipherUnder: string): number[] | null {
  const edges = [...crib].map((c, i) => [c, cipherUnder[i]] as const);
  for (let s = 0; s < edges.length; s++) {
    const [start, first] = edges[s];
    const path = [s];
    const seen = new Set([start, first]);
    const dfs = (node: string): number[] | null => {
      for (let i = 0; i < edges.length; i++) {
        if (path.includes(i)) continue;
        const [a, b] = edges[i];
        const next = a === node ? b : b === node ? a : null;
        if (next === null) continue;
        if (next === start && path.length + 1 >= 3) return [...path, i];
        if (seen.has(next) || path.length + 1 >= 6) continue;
        path.push(i);
        seen.add(next);
        const found = dfs(next);
        if (found) return found;
        path.pop();
        seen.delete(next);
      }
      return null;
    };
    const found = dfs(first);
    if (found) return found;
  }
  return null;
}

export function generate(day: Day, seed: number, blocklist: Set<string>): { puzzle: Puzzle; trials: number } {
  const { op, text: plaintext, stages, swaps: k } = day;
  const rnd = mulberry32(seed);
  const plain = lettersOnly(plaintext);
  const n = plain.length;
  const crib = lettersOnly(op.crib);
  const cribPos = plain.indexOf(crib);
  if (cribPos < 0) throw new Error(`crib ${crib} not in ${plaintext}`);
  const x = Int8Array.from(plain, (c) => idx(c));
  const wantCrib = stages.includes('crib');
  const wantMenu = stages.includes('menu');
  const wantTurnover = stages.includes('turnover');
  const cableTries = wantCrib ? 40 : 6;
  // a message that can't make fair missing cables at all should fail fast, with a reason
  if (k > 0 && !Array.from({ length: 200 }).some(() => pickMissing(plain, crib, k, rnd)))
    throw new Error(`"${plaintext}" can't make ${k} fair missing cables; reword it or change the count`);

  const order = Int32Array.from({ length: 17576 }, (_, i) => i);
  const codes = new Int32Array(n);
  for (let trial = 0; trial < MAX_TRIALS; trial++) {
    const rotors = (
      day.right
        ? [...shuffle(ROTOR_NAMES.filter((r) => r !== day.right), rnd).slice(0, 2), day.right]
        : shuffle([...ROTOR_NAMES], rnd).slice(0, 3)
    ) as EnigmaKey['rotors'];
    const rings = [0, 1, 2].map(() => Math.floor(rnd() * 26)) as EnigmaKey['rings'];
    const sc = new Scrambler({ rotors, rings });
    const T = sc.table;
    // part 2 first: its hidden words fix most of the day's cables
    const fit = day.words ? fitPart2(sc, day.words, rnd, { maxPairs: PART2_PAIRS, tries: 2000 }) : null;
    if (day.words && !fit) continue;
    const board = fit?.board ?? new Int8Array(26).fill(-1);
    const fixed = cablesOn(board);

    for (let m = 0; m < (k > 0 ? 6 : 1); m++) {
      const missing = k > 0 ? pickMissing(plain, crib, k, rnd, board) : [];
      if (!missing) continue;
      const swap = Int8Array.from({ length: 26 }, (_, i) => i);
      const inM = new Uint8Array(26);
      for (const p of missing) {
        const [a, b] = [idx(p[0]), idx(p[1])];
        swap[a] = b;
        swap[b] = a;
        inM[a] = inM[b] = 1;
      }
      const keep = fixed.filter((p) => !inM[idx(p[0])]); // part 2's cables the Bombe run hands over
      const placed = keep.length + missing.length;
      // letters part 2 left open; part 1 cables them (or leaves them unplugged)
      const free = [...Array(26).keys()].filter((a) => !inM[a] && board[a] < 0);
      // what each plaintext letter goes into the rotors as, where that's already fixed
      const through = Int8Array.from(x, (a) => (inM[a] ? swap[a] : board[a]));

      // part 1's own rotor start is free: try every one, in a random order
      shuffle(order as unknown as number[], rnd);
      for (let s = 0; s < STARTS; s++) {
        const code = order[s];
        const positions = [Math.floor(code / 676), Math.floor(code / 26) % 26, code % 26] as EnigmaKey['positions'];
        sc.steps(positions, n, codes);
        // A letter goes through the rotors as its cable partner; the rotors
        // must keep it out of the missing letters (swapped letters, and the
        // letters whose cable part 2 already fixed).
        let ok = true;
        for (let i = 0; i < n && ok; i++) if (through[i] >= 0 && inM[T[codes[i] * 26 + through[i]]]) ok = false;
        if (!ok) continue;
        const turnoverAt = wantTurnover ? turnoverFrom(positions, codes) : null;
        if (wantTurnover && turnoverAt === null) continue;
        const wiring = Array.from(codes, (c) => sc.row(c));
        // Every open letter: allow only the partners whose rotor path stays out of the missing letters.
        const allowed = new Array<number>(26).fill(0);
        for (const a of free) {
          let mask = 0;
          for (const b of free) mask |= 1 << b;
          for (let i = 0; i < n; i++) if (x[i] === a) for (const b of free) if (inM[wiring[i][b]]) mask &= ~(1 << b);
          allowed[a] = mask;
        }

        for (let t = 0; t < cableTries; t++) {
          const extra = findCables(free, allowed, CABLES - placed, rnd);
          if (!extra) break;
          const given = [...keep, ...extra];
          const key: EnigmaKey = { rotors, rings, positions, plugs: shuffle([...given, ...missing], rnd) };
          const cipher = new Enigma(key).run(plain);
          if (wantCrib && cleanCribPositions(cipher, crib).length !== 1) continue;
          const menuLoop = wantMenu ? findLoop(crib, cipher.slice(cribPos, cribPos + crib.length)) : null;
          if (wantMenu && !menuLoop) continue;
          const partial = new Enigma({ ...key, plugs: given }).run(cipher);
          if (turnoverAt !== null) {
            const noisy = new Enigma({ ...key, plugs: given }, { noRightTurnover: true }).run(cipher);
            if (noisy.slice(0, turnoverAt) !== partial.slice(0, turnoverAt) || noisy[turnoverAt] === partial[turnoverAt]) continue;
            let differ = 0;
            for (let i = turnoverAt + 1; i < n; i++) if (noisy[i] !== partial[i]) differ++;
            if (differ < 0.7 * (n - turnoverAt - 1)) continue;
          }
          // Check the construction against the real machine.
          const leak = [...cipher].find((c) => inM[idx(c)]);
          const expected = String.fromCharCode(...Array.from(x, (c) => 65 + swap[c]));
          if (leak || partial !== expected || new Enigma(key).run(cipher) !== plain)
            throw new Error(`construction broke for "${plaintext}": leak ${leak ?? '-'}, partial ${partial}`);
          let part2: Part2 | undefined;
          if (fit && day.words) {
            try {
              const built = buildPart2(key, fit, day.words, blocklist);
              part2 = { clear: built.clear, indicator: built.indicator, cipher: built.cipher, words: day.words, lines: day.lines! };
              if (day.clips) part2.clips = day.clips;
              if (day.captions && Object.keys(day.captions).length) part2.captions = day.captions;
              if (day.creature) part2.creature = day.creature;
            } catch {
              continue; // a near miss printed a word: try other cables
            }
          }
          const puzzle: Puzzle = { operator: op, plaintext, crib, cribPos, cipher, key, given, missing, stages };
          if (turnoverAt !== null) puzzle.turnoverAt = turnoverAt;
          if (menuLoop) puzzle.menuLoop = menuLoop;
          if (part2) puzzle.part2 = part2;
          return { puzzle, trials: trial + 1 };
        }
      }
    }
  }
  throw new Error(`no fair key found for "${plaintext}"`);
}

const seedFor = (i: number) => 0x7eec + i * 7919;
const one = process.argv.indexOf('--one');
/** Each day as soon as it's built, so a run that stops early loses nothing (gitignored). */
const CACHE = fileURLToPath(new URL('../.cache/week/', import.meta.url));
/** A day gives up after this long: its three words fit together too rarely. `--max-minutes N` changes it. */
const maxArg = process.argv.indexOf('--max-minutes');
const MAX_MINUTES = maxArg > 0 ? Number(process.argv[maxArg + 1]) : 40;

/** What a day's cipher depends on. The habit, the ending lines and the clips can change without a rebuild. */
const sourceOf = (d: Day, i: number) =>
  createHash('sha1')
    .update(JSON.stringify([i, d.op.crib, d.text, d.stages, d.swaps, d.right ?? null, d.words ?? null]))
    .digest('hex')
    .slice(0, 10);

/** Copies what doesn't touch the cipher (operator text, ending lines, clips, captions, a creature) from the week file onto a built day. */
function refresh(p: Puzzle, d: Day, source: string): Puzzle {
  p.operator = d.op;
  p.source = source;
  if (p.part2) {
    if (d.lines) p.part2.lines = d.lines;
    if (d.clips) p.part2.clips = d.clips;
    else delete p.part2.clips;
    if (d.captions && Object.keys(d.captions).length) p.part2.captions = d.captions;
    else delete p.part2.captions;
    if (d.creature) p.part2.creature = d.creature;
    else delete p.part2.creature;
  }
  return p;
}

if (!isMain(import.meta.url)) {
  // imported (scripts/tutorial.ts builds the tutorial with generate): nothing to run
} else if (one > 0) {
  // Child process: build one day, keep it in the cache, and hand it back to the parent.
  const i = Number(process.argv[one + 1]);
  const days = allDays();
  const blocklist = new Set(days.flatMap((d) => (d.words ? [d.words.england, d.words.german, d.words.unhinged] : [])));
  const t = Date.now();
  const { puzzle, trials } = generate(days[i], seedFor(i), blocklist);
  puzzle.source = sourceOf(days[i], i);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(`${CACHE}${i}-${puzzle.source}.json`, JSON.stringify(puzzle));
  // run by hand (tsx scripts/generate-week.ts --one 3), it just prints the day
  if (process.send) process.send({ puzzle, trials, ms: Date.now() - t }, () => process.exit(0));
  else console.log(JSON.stringify({ trials, ms: Date.now() - t, puzzle }, null, 1));
} else {
  const script = fileURLToPath(import.meta.url);
  const days = allDays();
  const sources = days.map(sourceOf);
  const before: Puzzle[] = existsSync(WEEK_JSON) ? JSON.parse(readFileSync(WEEK_JSON, 'utf8')) : [];
  // days built before sources were stamped: take them as built from what's there now
  before.forEach((p, i) => {
    if (p && !p.source && days[i]) p.source = sources[i];
  });
  const onlyNew = process.argv.includes('--new');
  const dayArg = process.argv.indexOf('--day');
  const pick = dayArg > 0 ? Number(process.argv[dayArg + 1]) - 1 : null;
  const everything = !onlyNew && pick === null;
  const cached = (i: number): Puzzle | undefined => {
    const f = `${CACHE}${i}-${sources[i]}.json`;
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Puzzle) : undefined;
  };
  // --new keeps every day that's still built from what its week file says, and builds the rest
  const out: (Puzzle | undefined)[] = days.map((d, i) => {
    if (everything || i === pick) return undefined;
    const kept = before[i]?.source === sources[i] ? before[i] : cached(i);
    return kept ? refresh(kept, d, sources[i]) : undefined;
  });
  const todo = days.map((_, i) => i).filter((i) => !out[i]);
  if (!todo.length) {
    writeFileSync(WEEK_JSON, JSON.stringify(out, null, 1) + '\n');
    console.log(`nothing new to build (${days.length} days); lines and clips refreshed`);
    process.exit(0);
  }
  console.log(`building ${todo.length} of ${days.length} days (day ${todo.map((i) => i + 1).join(', ')})…`);
  const failed: string[] = [];
  const queue = [...todo];
  const worker = async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      await new Promise<void>((resolve) => {
        const child = fork(script, ['--one', String(i)]);
        let info = '';
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill();
        }, MAX_MINUTES * 60_000);
        child.on('message', (m) => {
          const { puzzle, trials, ms } = m as { puzzle: Puzzle; trials: number; ms: number };
          out[i] = refresh(puzzle, days[i], sources[i]);
          info = `${trials.toLocaleString()} trials, ${(ms / 1000).toFixed(1)}s`;
        });
        child.on('exit', (code) => {
          clearTimeout(timer);
          const w = days[i].words;
          if (timedOut)
            failed.push(
              `day ${i + 1}: nothing fit in ${MAX_MINUTES} minutes. Its words ${w ? `${w.england} / ${w.german} / ${w.unhinged} ` : ''}fit together too rarely: change one (npm run week:check flags slow words).`,
            );
          else if (code !== 0 || !out[i]) failed.push(`day ${i + 1}: see the error above`);
          else {
            const p = out[i]!;
            const shown = new Enigma({ ...p.key, plugs: p.given }).run(p.cipher);
            const loop = p.menuLoop ? `  loop ${p.menuLoop.map((c) => p.crib[c] + p.cipher[p.cribPos + c]).join(' ')}` : '';
            const kick = p.turnoverAt !== undefined ? `  kick at ${p.turnoverAt + 1} (rotor ${p.key.rotors[2]})` : '';
            const p2 = p.part2 ? `  part 2 ${p.part2.clear} ${p.part2.indicator} ${p.part2.cipher}` : '';
            console.log(`Day ${i + 1} ${p.operator.callSign} [${p.stages!.join(' > ')}]: ${p.plaintext}`);
            console.log(`  shows   ${spaceLike(shown, p.plaintext)}  missing ${p.missing.join(' ') || '-'}${loop}${kick}${p2}  (${info})`);
          }
          resolve();
        });
      });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(todo.length, availableParallelism() - 1)) }, worker));
  if (failed.length) {
    console.error(failed.join('\n'));
    console.error('week.json is unchanged. The days that did build are kept: the next run only builds the rest.');
    process.exit(1);
  }
  writeFileSync(WEEK_JSON, JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote ${out.length} days`);
}
