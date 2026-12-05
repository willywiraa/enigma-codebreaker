// Checks every week day's part 2, and the tutorial's, against the real machine: each route prints
// its word, the lamps give the message key, and no near miss prints a word.
// Run: npm run test:endings
import assert from 'node:assert/strict';
import { idx } from '../src/shared/enigma';
import { ENDING_OF, endingSplit, messageKey, printPart2, routeFor } from '../src/shared/endings';
import type { Puzzle } from '../src/shared/puzzle';
import { resultSummary } from '../src/shared/progress';
import tutorial from '../src/shared/tutorial.json';
import week from '../src/shared/week.json';

const days = week as Puzzle[];
const training = tutorial as unknown as Puzzle;
const at = (s: string) => [...s].map(idx);
let checked = 0;

[...days.map((p, i) => [p, `day ${i + 1}`] as const), [training, 'the tutorial'] as const].forEach(([p, at_]) => {
  const p2 = p.part2;
  if (!p2) return;
  const label = `${at_} (${p.operator.callSign})`;
  const machine = { rotors: p.key.rotors, rings: p.key.rings, plugs: [...p.given, ...p.missing] };
  // the plugboard the player ends part 1 with is the day's key
  assert.deepEqual([...machine.plugs].sort(), [...p.key.plugs].sort(), `${label}: given + missing cables are the day's cables`);
  const key = messageKey(p.key, p2);
  const exact = printPart2(machine, at(key), p2);
  const decoy = printPart2(machine, at(p2.clear), p2);
  // the indicator slip: rotors at the clear group, the indicator typed, then print
  const typed = printPart2(machine, at(p2.clear), { ...p2, cipher: p2.indicator + p2.cipher }).slice(3);
  assert.equal(key.length, 3, `${label}: the lamps light a three-letter key`);
  assert.equal(exact, p2.words.england, `${label}: the exact procedure prints the true word`);
  assert.equal(decoy, p2.words.german, `${label}: the clear-group slip prints the decoy`);
  assert.equal(typed, p2.words.unhinged, `${label}: the indicator slip prints the unhinged word`);
  assert.equal(routeFor(exact, p2), 'exact');
  assert.equal(routeFor(decoy, p2), 'decoy');
  assert.equal(routeFor(typed, p2), 'unhinged');
  // one notch off anywhere is gibberish
  for (const base of [key, p2.clear])
    for (let r = 0; r < 3; r++)
      for (const by of [-1, 1]) {
        const pos = at(base);
        pos[r] = (pos[r] + by + 26) % 26;
        assert.equal(routeFor(printPart2(machine, pos, p2), p2), 'gibberish', `${label}: ${base} with rotor ${r + 1} ${by > 0 ? '+' : '-'}1`);
      }
  // (Without the missing cables part 2 may still read right: its five letters needn't pass
  // through them. That can't happen in play: part 2 only comes once every cable is in.)
  checked++;
});

assert.ok(checked > 0, 'no day has a part 2: run npm run week');
assert.equal(ENDING_OF.lost, 'german');
assert.equal(endingSplit({ england: 1, german: 1, unhinged: 1 }), 'England 34% · German 33% · Unhinged 33%');
assert.equal(endingSplit({ england: 0, german: 0, unhinged: 0 }), null);
const summary = resultSummary(0, { day: 0, seconds: 90, misdrops: 0, wasted: 0, clean: true, plaintext: '', ending: 'unhinged', route: 'unhinged' }, ['crib', 'cryptogram']);
assert.match(summary, /Ending: Unhinged$/);
console.log(`✓ part 2 checks out on ${checked - 1} day(s) and the tutorial`);
