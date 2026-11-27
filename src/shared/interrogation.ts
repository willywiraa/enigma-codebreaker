// The interrogation before the machine: built from the day's puzzle, so every
// intercept gets one without anyone writing a script for it.
//
// Questions always pay out: a word from the message, and where the crib sits.
// Catching the detainee's lie pays the strong clue: one missing cable, or on
// a turnover day, the right-hand rotor.
import { lettersOnly, type RotorName } from './enigma';
import type { Puzzle, StageKind } from './puzzle';
import { mulberry32, shuffle } from './rng';

export type Clue =
  | { kind: 'word'; word: string }
  | { kind: 'zone'; from: number; to: number } // crib start, 0-based, inclusive
  | { kind: 'cable'; pair: string }
  | { kind: 'rotor'; rotor: RotorName };

export interface Question {
  ask: string;
  answer: string;
  clue: Clue;
}

export interface Interrogation {
  detainee: string;
  arrest: string;
  evidence: string;
  statements: string[];
  lie: number;
  questions: Question[];
  /** Earned by naming the lie. */
  strong: { confession: string; clue: Clue } | null;
  /** What the detainee says if the wrong line is challenged. */
  stonewall: string;
}

const ARRESTS = [
  'Picked up on the coast road at dawn, a wireless set in a fish crate.',
  'Found in the loft above the harbour office, headphones still warm.',
  'Stopped at the station barrier with a suitcase too heavy for clothes.',
  'Caught climbing down from the church tower, an aerial wound round one arm.',
];

/** Evidence plus three statements; `lie` is the one the evidence disproves. */
const LIES: { evidence: (op: string, n: number) => string; statements: [string, string, string]; lie: number }[] = [
  {
    evidence: () => 'Found in the detainee’s coat: a spare radio valve and a cipher sheet dated today.',
    statements: ['I came into town on the morning bus.', 'I have never touched a wireless set in my life.', 'My sister runs the bakery on the quay.'],
    lie: 1,
  },
  {
    evidence: (_op, n) => `Guard’s report: arrested at 04:20, ten minutes after a ${n}-letter transmission ended nearby.`,
    statements: ['The bicycle outside isn’t mine.', 'I was asleep at home until six.', 'I don’t smoke. The cigarettes are my brother’s.'],
    lie: 1,
  },
  {
    evidence: (op) => `The detainee’s notebook: the call sign ${op} written on every page.`,
    statements: ['I work nights at the docks.', 'The money in my wallet is my wages.', 'I have never heard the name {op}.'],
    lie: 2,
  },
  {
    evidence: () => 'Ticket in the detainee’s pocket: one way, bought yesterday, from a town 200 miles away.',
    statements: ['I have lived here all my life and never leave.', 'I was looking for work.', 'I don’t own a watch.'],
    lie: 0,
  },
];

const where = (from: number, len: number) => {
  const f = from / Math.max(1, len);
  return f < 0.25 ? 'near the start' : f < 0.6 ? 'around the middle' : 'towards the end';
};

export function buildInterrogation(p: Puzzle, day: number, stages: StageKind[]): Interrogation {
  const rnd = mulberry32(0x1e7 + day * 977);
  const op = p.operator.callSign;
  const plain = lettersOnly(p.plaintext);
  const cribWords = new Set(p.operator.crib.split(' '));
  const questions: Question[] = [];

  // a word outside the crib that the missing cables garble most: it shows which letters swap
  const swapped = new Set(p.missing.join(''));
  const garbled = (w: string) => [...w].filter((c) => swapped.has(c)).length;
  const word = p.plaintext
    .split(' ')
    .filter((w) => !cribWords.has(w) && w.length >= 3)
    .sort((a, b) => garbled(b) - garbled(a) || b.length - a.length)[0];
  if (word)
    questions.push({
      ask: 'What was in the message?',
      answer: `I only carried it. I heard ${op} mutter one word over and over: “${word}”.`,
      clue: { kind: 'word', word },
    });

  // where the crib sits, as a window of four start positions (held inside the tape at both ends)
  if (stages.includes('crib')) {
    const max = plain.length - p.crib.length;
    const from = Math.max(0, Math.min(max - 3, p.cribPos - Math.floor(rnd() * 4)));
    const to = Math.min(max, from + 3);
    questions.push({
      ask: `Where does ${op} put “${p.operator.crib}”?`,
      answer:
        from === 0
          ? `Right at the start. It begins somewhere in the first ${to + 1} letters.`
          : `${where(p.cribPos, plain.length)[0].toUpperCase()}${where(p.cribPos, plain.length).slice(1)}. Never before letter ${from + 1}, never after letter ${to + 1}.`,
      clue: { kind: 'zone', from, to },
    });
  }

  let strong: Interrogation['strong'] = null;
  if (p.missing.length && (stages.includes('cryptogram') || !stages.includes('turnover'))) {
    // the last missing cable: the first one is the crib's own, already the easy find
    const pair = p.missing[p.missing.length - 1];
    strong = { confession: `All right. ${op} leaves one cable in every day. ${pair[0]} to ${pair[1]}. That’s all I know.`, clue: { kind: 'cable', pair } };
  } else if (stages.includes('turnover')) {
    const rotor = p.key.rotors[2];
    strong = { confession: `All right. ${op} always keeps rotor ${rotor} on the right. Always.`, clue: { kind: 'rotor', rotor } };
  }

  const set = LIES[Math.floor(rnd() * LIES.length)];
  const order = shuffle([0, 1, 2], rnd);
  return {
    detainee: `Detainee ${String(40 + ((day * 37) % 60)).padStart(3, '0')}`,
    arrest: ARRESTS[Math.floor(rnd() * ARRESTS.length)],
    evidence: set.evidence(op, plain.length),
    statements: order.map((i) => set.statements[i].replace('{op}', op)),
    lie: order.indexOf(set.lie),
    questions,
    strong,
    stonewall: 'You’ve got nothing on me. I’m saying nothing more.',
  };
}

export function clueLabel(c: Clue): string {
  switch (c.kind) {
    case 'word':
      return `In the message: ${c.word}`;
    case 'zone':
      return `Crib starts at letter ${c.from + 1}–${c.to + 1}`;
    case 'cable':
      return `Cable ${c.pair[0]}–${c.pair[1]}`;
    case 'rotor':
      return `Right rotor: ${c.rotor}`;
  }
}
