// Step 2 of the weekly pipeline: checks a written week before the puzzles are
// built. Letters only, lengths, crib rules, stage order, three five-letter
// words with no repeats within 8 weeks, the lines, and the shot prompts of the
// day's three clips (every clip is new: no shot is ever used twice).
//
// Run: npm run week:check              every week
//      npm run week:check -- --week 2  one week
import { lettersOnly, type RotorName } from '../src/shared/enigma';
import { ENDINGS } from '../src/shared/endings';
import { CREATURES, type StageKind } from '../src/shared/puzzle';
import { mulberry32 } from '../src/shared/rng';
import { Scrambler, solvePart2 } from './endings';
import { firstDayOf, isMain, loadWeeks, type WeekDay, type WeekFile } from './week-content';

const ORDER: StageKind[] = ['crib', 'menu', 'turnover', 'cryptogram'];
const ROTORS = ['I', 'II', 'III', 'IV', 'V'];
/** Days within which a word may not come back (8 weeks). */
const REPEAT_WINDOW = 56;
const LINE_MAX = 140;
/** A caption over a clip: short enough to read in the four seconds it shows. */
const CAPTION_MAX = 64;

const isWord = (s: unknown) => typeof s === 'string' && /^[A-Z]{5}$/.test(s);
const isText = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.length <= max;

/** Problems with one day, each as a short sentence. */
export function checkDay(d: WeekDay, label: string): string[] {
  const out: string[] = [];
  const bad = (msg: string) => out.push(`${label}: ${msg}`);
  const op = d.operator;
  if (!op || !/^[A-Z]{3,10}$/.test(op.callSign ?? '')) bad('the operator needs a call sign of 3–10 capital letters');
  if (!isText(op?.habit, 60)) bad('the operator habit must be one short line (60 characters at most)');
  if (typeof d.message !== 'string' || !/^[A-Z]+( [A-Z]+)*$/.test(d.message)) bad('the message must be capital letters and single spaces only');
  const plain = lettersOnly(d.message ?? '');
  const crib = lettersOnly(op?.crib ?? '');
  if (plain.length < 37 || plain.length > 39) bad(`the message has ${plain.length} letters; it needs 37–39`);
  if (crib.length < 18 || crib.length > 20) bad(`the crib "${op?.crib}" has ${crib.length} letters; it needs 18–20`);
  if (crib && !plain.includes(crib)) bad(`the crib "${op?.crib}" is not in the message`);
  if (crib && plain.indexOf(crib) !== plain.lastIndexOf(crib)) bad('the crib appears twice in the message');
  const stages = d.stages ?? [];
  if (stages[0] !== 'crib') bad('every day starts with the crib stage');
  if (stages.some((s) => !ORDER.includes(s))) bad(`unknown stage in ${JSON.stringify(stages)}`);
  if (new Set(stages).size !== stages.length) bad('a stage appears twice');
  if (stages.some((s, i) => i > 0 && ORDER.indexOf(s) <= ORDER.indexOf(stages[i - 1]))) bad(`stages must follow Bletchley's order: ${ORDER.join(', ')}`);
  if (stages.length < 2) bad('a day needs at least one stage after the crib');
  const cables = stages.includes('cryptogram');
  if (!Number.isInteger(d.swaps) || d.swaps < 0 || d.swaps > 3) bad('swaps (missing cables) must be 0–3');
  else if (cables && d.swaps < 2) bad('a day with the cryptogram stage needs 2–3 missing cables');
  else if (!cables && d.swaps !== 0) bad('swaps must be 0 without the cryptogram stage');
  if (d.right !== undefined && (!ROTORS.includes(d.right) || !stages.includes('turnover'))) bad('"right" is only for turnover days, and must be a rotor I–V');

  const p = d.part2;
  if (!p) {
    bad('part 2 is missing');
    return out;
  }
  for (const k of ['england', 'german', 'unhinged'] as const) if (!isWord(p[k])) bad(`the ${k} word must be five capital letters`);
  if (new Set([p.england, p.german, p.unhinged]).size !== 3) bad('the three words must differ');
  for (const k of ['england', 'decoy', 'unhinged', 'gibberish', 'lost'] as const)
    if (!isText(p.lines?.[k], LINE_MAX)) bad(`the ${k} line must be one or two short sentences (${LINE_MAX} characters at most)`);
  // a creature day: a creature the game has, and the unhinged clip (what its jam prints) stars it
  if (p.creature !== undefined) {
    if (!CREATURES.includes(p.creature)) bad(`"creature" must be one of: ${CREATURES.join(', ')}`);
    else {
      const sc = p.scenes?.unhinged;
      const told = `${sc?.shot ?? ''} ${(sc?.beats ?? []).join(' ')}`;
      const name = p.creature === 'seagull' ? /\b(sea)?gulls?\b/i : new RegExp(String.raw`\b${p.creature}s?\b`, 'i');
      if (sc && !name.test(told)) bad(`a ${p.creature} day's unhinged clip stars the ${p.creature}: name it in the unhinged shot or beats`);
    }
  }
  // three new clips a day, one per ending
  for (const e of ENDINGS) {
    const sc = p.scenes?.[e];
    if (!sc) {
      bad(`scenes.${e} is missing: every ending has its own new clip`);
      continue;
    }
    if (!isText(sc.shot, 200)) bad(`the ${e} shot must be one sentence (200 characters at most)`);
    // the Flow prompt: one camera move with energy, then three beats (start, build, payoff)
    if (!isText(sc.camera, 120)) bad(`the ${e} camera must be one camera move (120 characters at most)`);
    else if (/^(static|still|slow (push|pan|zoom))\b/i.test(sc.camera.trim())) bad(`the ${e} camera "${sc.camera}" is too tame: give the clip a move with energy`);
    const beats: unknown[] = Array.isArray(sc.beats) ? sc.beats : [];
    if (beats.length !== 3 || !beats.every((b) => isText(b, 200))) bad(`the ${e} beats must be three sentences, the start, the build and the payoff (200 characters at most each)`);
    if (!isText(sc.sound, 200)) bad(`the ${e} sound must say what's heard, in order (200 characters at most)`);
    else if (/\b(voices?|speech|speaks?|says|shouts?|dialogue|narrat\w*|score|soundtrack)\b/i.test(sc.sound)) bad(`the ${e} sound must be sounds in the scene only: no voices, speech or score`);
    if (/\b(style|poster|palette|cinematic|photo|render|lighting)\b/i.test(sc.shot ?? '')) bad(`the ${e} shot describes only the subject; the look comes from the style kit`);
    if (/\b(style|poster|palette|silkscreen|photorealistic|render)\b/i.test(`${sc.camera} ${beats.join(' ')}`)) bad(`the ${e} camera and beats describe only what moves; the style kit holds the look`);
    // the captions the game writes over the clip: a setup, then the punchline
    const caps: unknown[] = Array.isArray(sc.captions) ? sc.captions : [];
    if (caps.length !== 2 || !caps.every((c) => isText(c, CAPTION_MAX)))
      bad(`the ${e} captions must be two short lines, the setup then the punchline (${CAPTION_MAX} characters at most each)`);
    // a caption may name the word its own ending printed; the German clip plays after the decoy,
    // gibberish and lost cards alike, so its captions name none
    const own = e === 'england' ? p.england : e === 'unhinged' ? p.unhinged : null;
    for (const w of [p.england, p.german, p.unhinged])
      if (w && w !== own && new RegExp(`\\b${w}\\b`, 'i').test(caps.join(' '))) bad(`the ${e} captions name "${w}": a caption names only its own ending's word, and the German ones none`);
    // the clip can't show text: the target's and decoy's names live on the card, not in the clip
    for (const w of [p.england, p.german]) if (w && new RegExp(`\\b${w}\\b`, 'i').test(`${sc.shot} ${sc.camera} ${beats.join(' ')} ${sc.sound ?? ''}`)) bad(`the ${e} scene names "${w}"; clips hold no words`);
  }
  return out;
}

/** Problems with one week, checked against every other week (for repeated words). */
export function checkWeek(w: WeekFile, all: WeekFile[]): string[] {
  const out: string[] = [];
  if (!isText(w.plot, 1200)) out.push(`week ${w.week}: the plot summary is missing or too long`);
  if (!Array.isArray(w.days) || w.days.length !== 7) {
    out.push(`week ${w.week}: a week has exactly 7 days`);
    return out;
  }
  w.days.forEach((d, i) => out.push(...checkDay(d, `week ${w.week} day ${i + 1}`)));
  // a creature day stays a surprise: at most one a week
  const creatureDays = w.days.flatMap((d, i) => (d.part2?.creature ? [i + 1] : []));
  if (creatureDays.length > 1) out.push(`week ${w.week}: creature days ${creatureDays.join(' and ')}; at most one a week`);
  // no word comes back within 8 weeks (across all three words of every day)
  const seen: { word: string; day: number }[] = all.flatMap((o) =>
    o.week === w.week ? [] : o.days.flatMap((d, i) => (d.part2 ? [d.part2.england, d.part2.german, d.part2.unhinged].map((word) => ({ word, day: firstDayOf(o.week) + i })) : [])),
  );
  w.days.forEach((d, i) => {
    if (!d.part2) return;
    const day = firstDayOf(w.week) + i;
    for (const word of [d.part2.england, d.part2.german, d.part2.unhinged]) {
      const clash = seen.find((s) => s.word === word && Math.abs(s.day - day) < REPEAT_WINDOW);
      if (clash) out.push(`week ${w.week} day ${i + 1}: "${word}" was used ${Math.abs(clash.day - day)} days earlier or later; words can't repeat within 8 weeks`);
      seen.push({ word, day });
    }
  });
  // no clip is ever reused: a shot written before, in any week, is a repeat
  const shots = new Map<string, string>();
  for (const o of all) {
    if (o.week === w.week) continue;
    o.days.forEach((d, i) => ENDINGS.forEach((e) => d.part2?.scenes?.[e] && shots.set(d.part2.scenes[e].shot.trim().toLowerCase(), `week ${o.week} day ${i + 1} ${e}`)));
  }
  w.days.forEach((d, i) =>
    ENDINGS.forEach((e) => {
      const shot = d.part2?.scenes?.[e]?.shot?.trim().toLowerCase();
      if (!shot) return;
      const where = shots.get(shot);
      if (where) out.push(`week ${w.week} day ${i + 1}: the ${e} shot repeats ${where}; every clip must be new`);
      shots.set(shot, `week ${w.week} day ${i + 1} ${e}`);
    }),
  );
  return out;
}

/**
 * How easily a day's three words hide in one cipher: fits found in 9,000 random
 * tries over three rotor orders. Measured on weeks 1–2: 2 or more built in
 * seconds to minutes; 0 took 5–30 minutes, or never finished. Repeated letters, and
 * the same letter in the same place in two words, are what make it rare.
 */
export const FIT_SLOW = 2;
let probes: Scrambler[] | null = null;
export function fitScore(words: { england: string; german: string; unhinged: string }): number {
  probes ??= [['III', 'I', 'IV'], ['II', 'V', 'I'], ['IV', 'III', 'II']].map(
    (rotors, i) => new Scrambler({ rotors: rotors as RotorName[] as [RotorName, RotorName, RotorName], rings: [3 + i, 17, 9] }),
  );
  const rnd = mulberry32(11);
  const r26 = () => Math.floor(rnd() * 26);
  let hits = 0;
  for (const sc of probes)
    for (let k = 0; k < 3000; k++) if (solvePart2(sc, [r26(), r26(), r26()], [r26(), r26(), r26()], words, 8, rnd)) hits++;
  return hits;
}

/** Days whose words fit too rarely to build in reasonable time, as warnings. */
export function slowDays(w: WeekFile): string[] {
  return w.days.flatMap((d, i) => {
    const p = d.part2;
    if (!p) return [];
    const score = fitScore(p);
    return score < FIT_SLOW
      ? [`week ${w.week} day ${i + 1}: ${p.england} / ${p.german} / ${p.unhinged} fit together rarely (${score} in 9,000), so the build may take half an hour or never finish. Change a word: avoid repeated letters and the same letter in the same place in two words.`]
      : [];
  });
}

if (isMain(import.meta.url)) {
  const weeks = loadWeeks();
  const arg = process.argv.indexOf('--week');
  const only = arg > 0 ? Number(process.argv[arg + 1]) : null;
  const checked = weeks.filter((w) => only === null || w.week === only);
  const problems = checked.flatMap((w) => checkWeek(w, weeks));
  if (problems.length) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  // only the weeks still to build: built days already fit
  const slow = (only === null ? checked.slice(-1) : checked).flatMap(slowDays);
  if (slow.length) {
    console.error(slow.map((p) => `! ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`✓ ${only === null ? `${weeks.length} week(s)` : `week ${only}`} check out`);
}
