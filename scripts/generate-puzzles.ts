// Generates the daily intercepts into src/shared/puzzles.json.
//
// Every puzzle is searched for so that it is fair:
//  * the crib fits the ciphertext in exactly ONE spot without a letter
//    sitting on its twin (Enigma never encrypts a letter as itself);
//  * the cables left for the player never touch a ciphertext letter, so the
//    partial decrypt is a clean letter swap (WEAXHER → WEATHER), never noise;
//  * at least one missing cable shows up inside the crib, so the crib is the
//    way in to the plugboard beat.
//
// ...and so that every day feels about as hard as the last:
//  * each missing cable garbles at least two letters, so the player spots a
//    pattern (every H reads Y) and can check it, rather than fixing a typo;
//  * 4–8 letters are wrong in all, never more than about a third of the
//    message, so it stays readable;
//  * at least one missing cable shows up outside the crib, so the player has
//    to read the rest of the message, not just the crib.
//
// Each puzzle is searched for in its own process, several at once; the seed
// comes from the puzzle's index, so the output is the same every run.
//
// Run: npm run puzzles

import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Enigma, lettersOnly, type EnigmaKey, type RotorName } from '../src/shared/enigma';
import type { Operator, Puzzle } from '../src/shared/puzzle';
import { mulberry32, shuffle } from '../src/shared/rng';

import { CURLEW, FALCON, GANNET, HERON, KESTREL, LAPWING, MERLIN, OSPREY, PLOVER, RAVEN, SWIFT, WREN } from './operators';

// [operator, plaintext, cables to leave missing]. Order = day order.
const MESSAGES: [Operator, string, number][] = [
  [OSPREY, 'ALL STATIONS HOLD POSITION', 2],
  [HERON, 'SECTOR NINE NOTHING TO REPORT', 2],
  [KESTREL, 'WEATHER REPORT CALM SEAS AT NOON', 2],
  [OSPREY, 'ALL STATIONS RADIO SILENCE', 2],
  [HERON, 'NOTHING TO REPORT FOG LIFTING', 3],
  [KESTREL, 'CONVOY LATE WEATHER REPORT STORM', 2],
  [KESTREL, 'DOVER WEATHER REPORT FOG AT DAWN', 2],
  [HERON, 'HARBOUR QUIET NOTHING TO REPORT', 2],
  [OSPREY, 'ALL STATIONS CONVOY SIGHTED', 2],
  [KESTREL, 'BISCAY WEATHER REPORT LOW CLOUD', 3],
  [HERON, 'NOTHING TO REPORT PATROL ENDS', 2],
  [OSPREY, 'AT DUSK ALL STATIONS STAND BY', 2],
  [KESTREL, 'WEATHER REPORT GALE FROM THE WEST', 3],
  [OSPREY, 'ALL STATIONS KEEP CLEAR', 2],
  // #15 onward. Append only: each puzzle's seed comes from its index, so
  // adding to the end leaves every earlier intercept unchanged.
  [PLOVER, 'TANKER DUE END OF MESSAGE', 2],
  [HERON, 'NIGHT WATCH NOTHING TO REPORT', 2],
  [KESTREL, 'WEATHER REPORT SNOW BY NIGHT', 2],
  [CURLEW, 'POSITION REPORT OFF THE CAPE', 2],
  [OSPREY, 'ALL STATIONS STAND DOWN', 2],
  [PLOVER, 'BRIDGE IS DOWN END OF MESSAGE', 2],
  [MERLIN, 'TO THE COMMANDER FUEL LOW', 2],
  [HERON, 'NOTHING TO REPORT ALL QUIET', 3],
  [KESTREL, 'NORTH SEA WEATHER REPORT RAIN', 2],
  [CURLEW, 'POSITION REPORT NEAR ROCKALL', 2],
  [OSPREY, 'ALL STATIONS CHANGE CODES', 2],
  [MERLIN, 'TO THE COMMANDER SEND MAPS', 2],
  [PLOVER, 'SUPPLIES LANDED END OF MESSAGE', 2],
  [KESTREL, 'WEATHER REPORT HEAVY SWELL', 3],
  [HERON, 'EAST GATE NOTHING TO REPORT', 2],
  [CURLEW, 'ESCORT POSITION REPORT SOUTH', 2],
  [OSPREY, 'ALL STATIONS REPORT AT ONCE', 2],
  [MERLIN, 'TO THE COMMANDER ENEMY IN SIGHT', 2],
  [PLOVER, 'ORDERS FOLLOW END OF MESSAGE', 3],
  [KESTREL, 'CHANNEL WEATHER REPORT MIST', 2],
  [HERON, 'NOTHING TO REPORT SEA EMPTY', 2],
  [CURLEW, 'POSITION REPORT AT ANCHOR', 3],
  [OSPREY, 'ALL STATIONS EXPECT RAID', 2],
  [PLOVER, 'MINES CLEARED END OF MESSAGE', 2],
  [KESTREL, 'WEATHER REPORT ICE ON THE DECKS', 2],
  [MERLIN, 'URGENT TO THE COMMANDER HOLD', 2],
  [HERON, 'NOTHING TO REPORT LINES INTACT', 2],
  [CURLEW, 'POSITION REPORT MOVING WEST', 2],
  [OSPREY, 'ALL STATIONS LIGHTS OUT', 2],
  [PLOVER, 'RELIEF AT NOON END OF MESSAGE', 3],
  [KESTREL, 'WEATHER REPORT CLEAR SKIES', 3],
  [HERON, 'RIDGE POST NOTHING TO REPORT', 2],
  [MERLIN, 'TO THE COMMANDER NEED SPARES', 3],
  [CURLEW, 'POSITION REPORT OFF FAROES', 2],
  [OSPREY, 'TONIGHT ALL STATIONS LISTEN', 2],
  [PLOVER, 'CODE BOOK SAFE END OF MESSAGE', 2],
  [KESTREL, 'WEATHER REPORT WIND FALLING', 2],
  [HERON, 'NOTHING TO REPORT RETURNING', 2],
  [CURLEW, 'SUNSET POSITION REPORT EAST', 2],
  [MERLIN, 'TO THE COMMANDER RADAR FAILED', 2],
  [OSPREY, 'ALL STATIONS MAINTAIN WATCH', 2],
  [KESTREL, 'WEATHER REPORT SQUALLS AT DUSK', 3],
  [PLOVER, 'BOATS IN HARBOUR END OF MESSAGE', 2],
  [HERON, 'AIRFIELD NOTHING TO REPORT', 3],
  [KESTREL, 'WEATHER REPORT FROST INLAND', 2],
  [HERON, 'CANAL LOCK NOTHING TO REPORT', 2],
  // #61 onward: six new operators, and the crib sits mid-message, so the
  // player can't just try the first and last spot.
  [WREN, 'AT DAWN NO ENEMY CONTACT ALL WELL', 2],
  [RAVEN, 'SHIP READY AWAITING ORDERS SIR', 2],
  [FALCON, 'BASE SITUATION NORMAL NO LOSSES', 2],
  [GANNET, 'YOUR MESSAGE RECEIVED WILL OBEY', 2],
  [SWIFT, 'NIGHT ROUTINE PATROL ALL CLEAR', 2],
  [LAPWING, 'FOUR SHIPS SIGHTED HEADING NORTH', 2],
  [KESTREL, 'DOVER WEATHER REPORT THICK FOG', 2],
  [WREN, 'EAST BAY NO ENEMY CONTACT TODAY', 2],
  [RAVEN, 'AT PORT AWAITING ORDERS FUEL LOW', 2],
  [FALCON, 'PORT SITUATION NORMAL AT MIDNIGHT', 2],
  [GANNET, 'LAST MESSAGE RECEIVED SEND MORE', 3],
  [SWIFT, 'HARBOUR ROUTINE PATROL NO SHIPS', 2],
  [LAPWING, 'TWO SHIPS SIGHTED OFF THE POINT', 2],
  [HERON, 'SECTOR TEN NOTHING TO REPORT TODAY', 2],
  [WREN, 'NORTH NO ENEMY CONTACT SEA CALM', 3],
  [RAVEN, 'ALL HANDS AWAITING ORDERS NOW', 2],
  [FALCON, 'FRONT SITUATION NORMAL TODAY', 2],
  [GANNET, 'SECOND MESSAGE RECEIVED IN FULL', 2],
  [SWIFT, 'COAST ROUTINE PATROL ENDS AT SIX', 2],
  [LAPWING, 'ENEMY SHIPS SIGHTED AT FIRST LIGHT', 2],
  [CURLEW, 'SUB TWO POSITION REPORT GRID NINE', 2],
  [MERLIN, 'URGENT TO THE COMMANDER SEND FUEL', 2],
];

const ROTOR_NAMES: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];
const MAX_TRIALS = 40_000_000;
const MIN_HITS_PER_CABLE = 2;
const MIN_WRONG = 4;
const maxWrong = (letters: number) => Math.min(8, Math.floor(letters * 0.35));

/** Every way to choose k items from xs, in order. */
function* combos<T>(xs: T[], k: number, from = 0): Generator<T[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= xs.length - k; i++) for (const rest of combos(xs, k - 1, i + 1)) yield [xs[i], ...rest];
}

/** How many letters of the partial decrypt a missing cable garbles. */
const hitsIn = (plain: string, cable: string) => [...plain].filter((c) => c === cable[0] || c === cable[1]).length;

function generate(op: Operator, plaintext: string, missingCount: number, seed: number): Puzzle {
  const rnd = mulberry32(seed);
  const plain = lettersOnly(plaintext);
  const crib = lettersOnly(op.crib);
  const cribPos = plain.indexOf(crib);
  if (cribPos < 0) throw new Error(`crib ${crib} not in ${plaintext}`);
  const cribLetters = new Set(crib);
  const restLetters = new Set(plain.slice(0, cribPos) + plain.slice(cribPos + crib.length));
  const inCrib = (p: string) => cribLetters.has(p[0]) || cribLetters.has(p[1]);
  const inRest = (p: string) => restLetters.has(p[0]) || restLetters.has(p[1]);
  const most = maxWrong(plain.length);
  const fair = (set: string[]) => {
    const wrong = set.reduce((n, p) => n + hitsIn(plain, p), 0);
    return wrong >= MIN_WRONG && wrong <= most && set.some(inCrib) && set.some(inRest);
  };
  const alphabet = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const cipherIdx = new Int8Array(plain.length);
  const plainIdx = Int8Array.from(plain, (c) => c.charCodeAt(0) - 65);
  const cribIdx = Int8Array.from(crib, (c) => c.charCodeAt(0) - 65);

  for (let trial = 0; trial < MAX_TRIALS; trial++) {
    const rotors = shuffle([...ROTOR_NAMES], rnd).slice(0, 3) as [RotorName, RotorName, RotorName];
    const rings: [number, number, number] = [0, 1, 2].map(() => Math.floor(rnd() * 26)) as any;
    const positions: [number, number, number] = [0, 1, 2].map(() => Math.floor(rnd() * 26)) as any;
    const letters = shuffle([...alphabet], rnd);
    const plugs: string[] = [];
    for (let i = 0; i < 20; i += 2) plugs.push(letters[i] + letters[i + 1]);
    const key: EnigmaKey = { rotors, rings, positions, plugs };

    const e = new Enigma(key);
    for (let i = 0; i < plainIdx.length; i++) cipherIdx[i] = e.pressIndex(plainIdx[i]);

    // Crib must survive at exactly one spot (the true one always survives).
    let survivors = 0;
    for (let j = 0; j + cribIdx.length <= cipherIdx.length && survivors < 2; j++) {
      let clean = true;
      for (let k = 0; k < cribIdx.length; k++) {
        if (cipherIdx[j + k] === cribIdx[k]) {
          clean = false;
          break;
        }
      }
      if (clean) survivors++;
    }
    if (survivors !== 1) continue;

    const cipher = String.fromCharCode(...Array.from(cipherIdx, (c) => c + 65));
    const inCipher = new Set(cipher);
    const hideable = plugs.filter(
      (p) => !inCipher.has(p[0]) && !inCipher.has(p[1]) && hitsIn(plain, p) >= MIN_HITS_PER_CABLE,
    );
    if (hideable.length < missingCount) continue;
    const missing = [...combos(shuffle(hideable, rnd), missingCount)].find(fair);
    if (!missing) continue;
    const given = plugs.filter((p) => !missing.includes(p));
    return { operator: op, plaintext, crib, cribPos, cipher, key, given, missing };
  }
  throw new Error(`no fair key found for "${plaintext}"`);
}

const seedFor = (i: number) => 0x5eed + i * 7919;
const one = process.argv.indexOf('--one');

if (one > 0) {
  // Child process: generate one intercept and hand it back to the parent.
  const i = Number(process.argv[one + 1]);
  const [op, text, missing] = MESSAGES[i];
  process.send!(generate(op, text, missing, seedFor(i)), () => process.exit(0));
} else {
  // --new keeps puzzles.json as it is and only generates the messages after it
  const out = new URL('../src/shared/puzzles.json', import.meta.url);
  const kept: Puzzle[] = process.argv.includes('--new') ? JSON.parse(readFileSync(out, 'utf8')) : [];
  const todo = MESSAGES.map((_, i) => i).slice(kept.length);
  if (!todo.length) {
    console.log(`puzzles.json already has all ${MESSAGES.length} intercepts`);
    process.exit(0);
  }
  const lanes = Math.max(1, Math.min(todo.length, availableParallelism() - 2));
  const script = fileURLToPath(import.meta.url);
  const puzzles: Puzzle[] = [...kept, ...new Array<Puzzle>(todo.length)];
  const failed: number[] = [];
  const t0 = Date.now();
  let next = 0;
  console.log(`generating ${todo.length} intercepts (#${todo[0] + 1}–#${MESSAGES.length}), ${lanes} at a time`);

  const run = (i: number) =>
    new Promise<void>((resolve) => {
      const t = Date.now();
      const child = fork(script, ['--one', String(i)]);
      child.on('message', (p) => (puzzles[i] = p as Puzzle));
      child.on('exit', (code) => {
        const p = puzzles[i];
        if (code !== 0 || !p) {
          failed.push(i);
          console.log(`#${i + 1} FAILED: ${MESSAGES[i][1]}`);
        } else {
          const hits = p.missing.map((c) => hitsIn(lettersOnly(p.plaintext), c));
          const wrong = hits.reduce((a, b) => a + b, 0);
          const secs = ((Date.now() - t) / 1000).toFixed(1);
          console.log(`#${i + 1} ${p.operator.callSign}: ${p.plaintext}  missing ${p.missing.join(' ')}  wrong ${wrong} (${hits.join('+')})  ${secs}s`);
        }
        resolve();
      });
    });
  const lane = async () => {
    while (next < todo.length) await run(todo[next++]);
  };
  await Promise.all(Array.from({ length: lanes }, lane));

  if (failed.length) {
    console.error(`no fair key for ${failed.map((i) => `#${i + 1}`).join(', ')}; puzzles.json left unchanged`);
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(puzzles, null, 1) + '\n');
  console.log(`wrote ${puzzles.length} puzzles (${todo.length} new) in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
