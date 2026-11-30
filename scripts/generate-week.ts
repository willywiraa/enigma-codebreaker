// Generates the week-mode prototype into src/shared/week.json.
//
// Each day chains 2–4 puzzle types, in the order Bletchley worked:
//   crib       find where the crib sits (Enigma never turns a letter into itself)
//   menu       trace a loop of crib↔cipher letter pairs for the Bombe to test
//   [the machine run finds the rotor settings and most cables]
//   turnover   the decrypt turns to noise where the middle rotor kicked over;
//              read the window letter there and name the right-hand rotor
//   cryptogram read the swapped letters out of the message
//
// A key is searched for so that every stage in a day is fair:
//  * crib: the crib fits the ciphertext in exactly one spot;
//  * menu: the crib's letter pairs contain a loop of 3–6 letters;
//  * turnover: the middle rotor kicks over exactly once, well inside the
//    message, and the decrypt is clearly noise from that letter on;
//  * cryptogram: each missing cable is a clean two-way swap (its letters never
//    appear in the ciphertext), garbles 2+ letters, 25–45% of the message is
//    garbled, and the crib gives away some swaps but never all of them.
// Clean swaps can't be found by luck, so the key is built in order: missing
// cables, then rotor settings that keep those letters out, then given cables.
//
// Run: npm run week

import { fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALPHABET, Enigma, cleanCribPositions, idx, lettersOnly, spaceLike, type EnigmaKey, type RotorName } from '../src/shared/enigma';
import type { Operator, Puzzle, StageKind } from '../src/shared/puzzle';
import { mulberry32, shuffle } from '../src/shared/rng';

interface Day {
  op: Operator;
  text: string;
  stages: StageKind[];
  /** Missing cables for the cryptogram (0 when the day has none). */
  swaps: number;
  /** Turnover days: the right-hand rotor, so the answer differs day to day. */
  right?: RotorName;
}

// Every day starts with the crib hunt. Messages run 37–39 letters, so the crib
// has about 20 spots to try. A short crib in a long message fits in more than
// one spot under almost any key, so every crib here is about half the message
// (19–20 letters): longer than the same operators send in the classic set.
// The crib hunt also needs 3 missing cables or fewer: more keeps too many
// letters out of the ciphertext for the crib to clash anywhere but one spot.
const OSPREY: Operator = { callSign: 'OSPREY', habit: 'Always opens with attention all stations.', crib: 'ATTENTION ALL STATIONS' };
const KESTREL: Operator = { callSign: 'KESTREL', habit: 'Never misses the Biscay weather report.', crib: 'BISCAY WEATHER REPORT' };
const MERLIN: Operator = { callSign: 'MERLIN', habit: 'Only ever writes to the fleet commander.', crib: 'TO THE FLEET COMMANDER' };
const HERON: Operator = { callSign: 'HERON', habit: 'Always ends with nothing else to report.', crib: 'NOTHING ELSE TO REPORT' };
const CURLEW: Operator = { callSign: 'CURLEW', habit: 'Files the same noon position report every day.', crib: 'NOON POSITION REPORT' };

// One story; the crib hunt every day, one more idea a day, then the combinations; day 6 is the big one.
const WEEK: Day[] = [
  { op: OSPREY, text: 'ATTENTION ALL STATIONS CONVOY SAILS FRIDAY', stages: ['crib', 'cryptogram'], swaps: 3 },
  { op: KESTREL, text: 'BISCAY WEATHER REPORT FOG WILL HIDE THE CONVOY', stages: ['crib', 'turnover', 'cryptogram'], swaps: 3, right: 'I' },
  { op: MERLIN, text: 'TO THE FLEET COMMANDER A SPY IS ABOARD THE SHIP', stages: ['crib', 'cryptogram'], swaps: 3 },
  { op: HERON, text: 'THE COOK HAS VANISHED NOTHING ELSE TO REPORT', stages: ['crib', 'menu', 'turnover'], swaps: 0, right: 'III' },
  { op: CURLEW, text: 'NOON POSITION REPORT EMPTY LIFEBOAT SIGHTED', stages: ['crib', 'menu', 'cryptogram'], swaps: 3 },
  { op: MERLIN, text: 'TO THE FLEET COMMANDER THE COOK WAS THEIR SPY', stages: ['crib', 'menu', 'turnover', 'cryptogram'], swaps: 3, right: 'V' },
  { op: OSPREY, text: 'ATTENTION ALL STATIONS THE CONVOY TURNS BACK', stages: ['crib', 'cryptogram'], swaps: 3 },
];

const CABLES = 10;
const MAX_TRIALS = 20_000_000;
const ROTOR_NAMES: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];

const hitsIn = (plain: string, cable: string) => [...plain].filter((c) => c === cable[0] || c === cable[1]).length;
const bitCount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/** k missing cables that make a fair, readable cryptogram (random-order search). */
function pickMissing(plain: string, crib: string, k: number, rnd: () => number): string[] | null {
  const minWrong = Math.max(2 * k, Math.ceil(plain.length * (k >= 4 ? 0.3 : 0.25)));
  const maxWrong = Math.floor(plain.length * 0.45);
  // The crib gives away some swaps, never all: with 4+ cables at least two
  // only show outside it, with 3 at least one.
  const maxInCrib = k >= 4 ? k - 2 : k - 1;
  const candidates: { pair: string; hits: number; crib: boolean }[] = [];
  for (let a = 0; a < 26; a++)
    for (let b = a + 1; b < 26; b++) {
      const pair = ALPHABET[a] + ALPHABET[b];
      const hits = hitsIn(plain, pair);
      if (hits >= 2 && hits <= maxWrong) candidates.push({ pair, hits, crib: crib.includes(pair[0]) || crib.includes(pair[1]) });
    }
  shuffle(candidates, rnd);
  const chosen: typeof candidates = [];
  const used = new Set<string>();
  let nodes = 0;
  const dfs = (from: number, wrong: number, inCrib: number): boolean => {
    if (++nodes > 20_000) return false;
    if (chosen.length === k) return wrong >= minWrong && inCrib >= 1;
    for (let i = from; i < candidates.length; i++) {
      const c = candidates[i];
      if (used.has(c.pair[0]) || used.has(c.pair[1])) continue;
      if (wrong + c.hits > maxWrong || inCrib + (c.crib ? 1 : 0) > maxInCrib) continue;
      chosen.push(c);
      used.add(c.pair[0]);
      used.add(c.pair[1]);
      if (dfs(i + 1, wrong + c.hits, inCrib + (c.crib ? 1 : 0))) return true;
      chosen.pop();
      used.delete(c.pair[0]);
      used.delete(c.pair[1]);
    }
    return false;
  };
  return dfs(0, 0, 0) ? chosen.map((c) => c.pair) : null;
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

/** Index of the single middle-rotor kick, if it happens exactly once and well inside the message. */
function turnoverIndex(rotors: EnigmaKey['rotors'], rings: EnigmaKey['rings'], positions: EnigmaKey['positions'], n: number) {
  const e = new Enigma({ rotors, rings, positions, plugs: [] });
  let at = -1;
  for (let i = 0; i < n; i++) {
    const s = e.press('A');
    if (s.stepped[0]) return null; // a double step would muddle the puzzle
    if (s.stepped[1]) {
      if (at >= 0) return null;
      at = i;
    }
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

function generate(day: Day, seed: number): { puzzle: Puzzle; trials: number } {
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

  let noCables = 0;
  for (let trial = 0; trial < MAX_TRIALS; trial++) {
    const missing = k > 0 ? pickMissing(plain, crib, k, rnd) : [];
    if (!missing) {
      if (++noCables > 500) throw new Error(`"${plaintext}" can't make ${k} fair missing cables; reword it or change the count`);
      continue;
    }
    const swap = Int8Array.from({ length: 26 }, (_, i) => i);
    const inM = new Uint8Array(26);
    for (const p of missing) {
      const [a, b] = [idx(p[0]), idx(p[1])];
      swap[a] = b;
      swap[b] = a;
      inM[a] = inM[b] = 1;
    }

    const rotors = (
      day.right
        ? [...shuffle(ROTOR_NAMES.filter((r) => r !== day.right), rnd).slice(0, 2), day.right]
        : shuffle([...ROTOR_NAMES], rnd).slice(0, 3)
    ) as EnigmaKey['rotors'];
    const rings = [0, 1, 2].map(() => Math.floor(rnd() * 26)) as EnigmaKey['rings'];
    const positions = [0, 1, 2].map(() => Math.floor(rnd() * 26)) as EnigmaKey['positions'];
    const turnoverAt = wantTurnover ? turnoverIndex(rotors, rings, positions, n) : null;
    if (wantTurnover && turnoverAt === null) continue;

    const bare = new Enigma({ rotors, rings, positions, plugs: [] });
    const wiring = Array.from(x, () => bare.pressTable());
    // A swapped letter goes through the rotors as its partner; the rotors
    // alone must keep it out of the missing letters.
    let ok = true;
    for (let i = 0; i < n && ok; i++) if (inM[x[i]] && inM[wiring[i][swap[x[i]]]]) ok = false;
    if (!ok) continue;
    // Every other letter goes through a given cable first; allow only the
    // partners whose rotor path stays out of the missing letters.
    const free = [...Array(26).keys()].filter((a) => !inM[a]);
    const allowed = new Array<number>(26).fill(0);
    for (const a of free) {
      let mask = 0;
      for (const b of free) mask |= 1 << b;
      for (let i = 0; i < n; i++) if (x[i] === a) for (const b of free) if (inM[wiring[i][b]]) mask &= ~(1 << b);
      allowed[a] = mask;
    }

    for (let t = 0; t < cableTries; t++) {
      const given = findCables(free, allowed, CABLES - k, rnd);
      if (!given) break;
      const key: EnigmaKey = { rotors, rings, positions, plugs: shuffle([...given, ...missing], rnd) };
      const cipher = new Enigma(key).run(plain);
      if (wantCrib) {
        const spots = cleanCribPositions(cipher, crib);
        if (spots.length !== 1) continue;
      }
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
      const puzzle: Puzzle = { operator: op, plaintext, crib, cribPos, cipher, key, given, missing, stages };
      if (turnoverAt !== null) puzzle.turnoverAt = turnoverAt;
      if (menuLoop) puzzle.menuLoop = menuLoop;
      return { puzzle, trials: trial + 1 };
    }
  }
  throw new Error(`no fair key found for "${plaintext}"`);
}

const seedFor = (i: number) => 0x7eec + i * 7919;
const one = process.argv.indexOf('--one');

if (one > 0) {
  // Child process: build one day and hand it back to the parent.
  const i = Number(process.argv[one + 1]);
  const t = Date.now();
  const { puzzle, trials } = generate(WEEK[i], seedFor(i));
  process.send!({ puzzle, trials, ms: Date.now() - t }, () => process.exit(0));
} else {
  const script = fileURLToPath(import.meta.url);
  const out: Puzzle[] = new Array(WEEK.length);
  const failed: number[] = [];
  await Promise.all(
    WEEK.map(
      (day, i) =>
        new Promise<void>((resolve) => {
          const child = fork(script, ['--one', String(i)]);
          let info = '';
          child.on('message', (m) => {
            const { puzzle, trials, ms } = m as { puzzle: Puzzle; trials: number; ms: number };
            out[i] = puzzle;
            info = `${trials.toLocaleString()} trials, ${(ms / 1000).toFixed(1)}s`;
          });
          child.on('exit', (code) => {
            if (code !== 0 || !out[i]) failed.push(i);
            else {
              const p = out[i];
              const shown = new Enigma({ ...p.key, plugs: p.given }).run(p.cipher);
              const loop = p.menuLoop ? `  loop ${p.menuLoop.map((c) => p.crib[c] + p.cipher[p.cribPos + c]).join(' ')}` : '';
              const kick = p.turnoverAt !== undefined ? `  kick at ${p.turnoverAt + 1} (rotor ${p.key.rotors[2]})` : '';
              console.log(`Day ${i + 1} ${day.op.callSign} [${day.stages.join(' > ')}]: ${p.plaintext}`);
              console.log(`  shows   ${spaceLike(shown, p.plaintext)}  missing ${p.missing.join(' ') || '-'}${loop}${kick}  (${info})`);
            }
            resolve();
          });
        }),
    ),
  );
  if (failed.length) {
    console.error(`no fair key for day ${failed.map((i) => i + 1).join(', ')}; week.json left unchanged`);
    process.exit(1);
  }
  writeFileSync(new URL('../src/shared/week.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote ${out.length} days`);
}
