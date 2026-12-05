// The tutorial: one fixed intercept that a first-time player is walked through,
// every puzzle type and part 2, with its own three ending clips. It is not a day
// of the run: it never changes, it is never scored, and it ships in the game
// (src/shared/tutorial.json) so it plays without the server.
//
// content/tutorial/tutorial.json is written like a day of a week file. This
// builds its puzzle (only when the message, crib, stages or words change: a
// build takes minutes), finishes the clips and stills saved beside it, writes
// the shot sheet for making the clips in Google Flow, and copies the lines,
// captions and clips into src/shared/tutorial.json.
//
//   content/tutorial/clips/england.mp4   the clips, saved from Flow
//   content/tutorial/stills/england.png  the stills (stand in until a clip is made)
//
// Run: npm run tutorial              build if needed, finish clips, write the shot sheet
//      npm run tutorial -- --rebuild build the puzzle again even if nothing changed
//      npm run tutorial -- --stills  first make any missing stills on fal.ai (about $0.02–0.075 each;
//                                    --force redoes all three, --ending german just one, --seed 7 a new look)
// fal.ai makes stills only, on the dev's PC (FAL_KEY or FAL_API_KEY); the clips are made in Google Flow.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENDINGS, type Ending } from '../src/shared/endings';
import type { Puzzle } from '../src/shared/puzzle';
import { CLIPS_DIR, finishClip, finishStill, flowPrompt, hasFfmpeg, loadStyle, posterFrom, sizeMb } from './clips';
import { captionsOf, generate, type Day } from './generate-week';
import { checkDay, fitScore, FIT_SLOW } from './week-check';
import { isMain, loadEnv, loadWeeks, type WeekDay } from './week-content';
import { still } from './week-stills';

const DIR = fileURLToPath(new URL('../content/tutorial/', import.meta.url));
const SOURCE = `${DIR}tutorial.json`;
const OUT = fileURLToPath(new URL('../src/shared/tutorial.json', import.meta.url));
const SHIPPED = 'tutorial';
const SEED = 0x7a11;
const TITLE: Record<Ending, string> = { england: 'England', german: 'German', unhinged: 'Unhinged' };
/** Each ending's still seed: fixed, so a rerun gives the same image (--seed N for a new one). */
const STILL_SEED: Record<Ending, number> = { england: 91_001, german: 92_001, unhinged: 93_001 };

/** Makes the stills that are missing (or all of them with --force) on fal.ai, from the shot sheet's prompts. */
async function makeStills(d: WeekDay) {
  loadEnv();
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  const only = arg('--ending') as Ending | null;
  if (only && !ENDINGS.includes(only)) throw new Error(`--ending must be one of ${ENDINGS.join(', ')}`);
  const extra = Number(arg('--seed') ?? 0);
  const style = loadStyle();
  mkdirSync(`${DIR}stills`, { recursive: true });
  await Promise.all(
    ENDINGS.filter((e) => !only || e === only).map(async (e) => {
      const out = `${DIR}stills/${e}.png`;
      if (existsSync(out) && !process.argv.includes('--force') && !only) return console.log(`· ${e}: still already there`);
      await still(style, d.part2!.scenes[e].shot, STILL_SEED[e] + extra, out);
      console.log(`✓ ${e} still: ${d.part2!.scenes[e].shot}`);
    }),
  );
}

/** What the tutorial's cipher depends on. Lines, captions and clips change without a rebuild. */
const sourceOf = (d: WeekDay) =>
  createHash('sha1')
    .update(JSON.stringify([d.operator.crib, d.message, d.stages, d.swaps, d.right ?? null, d.part2 ? [d.part2.england, d.part2.german, d.part2.unhinged] : null]))
    .digest('hex')
    .slice(0, 10);

const load = () => JSON.parse(readFileSync(SOURCE, 'utf8')) as WeekDay;

/** The tutorial as the week generator takes a day. */
function dayOf(d: WeekDay): Day {
  const p2 = d.part2!;
  return {
    op: d.operator,
    text: d.message,
    stages: d.stages,
    swaps: d.swaps,
    right: d.right,
    words: { england: p2.england, german: p2.german, unhinged: p2.unhinged },
    lines: p2.lines,
  };
}

/** Words a near miss in part 2 must not print: every word the game uses. */
const blocklistOf = (d: WeekDay) =>
  new Set([
    ...loadWeeks().flatMap((w) => w.days.flatMap((x) => (x.part2 ? [x.part2.england, x.part2.german, x.part2.unhinged] : []))),
    d.part2!.england,
    d.part2!.german,
    d.part2!.unhinged,
  ]);

/** Builds the puzzle on several cores at once, each from its own seed; the first to finish wins. */
function buildRace(): Promise<{ puzzle: Puzzle; trials: number; worker: number }> {
  const n = Math.max(1, Math.min(8, availableParallelism() - 1));
  const script = fileURLToPath(import.meta.url);
  const kids = Array.from({ length: n }, (_, k) => fork(script, ['--worker', String(k)]));
  return new Promise((resolve, reject) => {
    let failed = 0;
    for (const c of kids) {
      c.on('message', (m) => {
        for (const o of kids) o.kill();
        resolve(m as { puzzle: Puzzle; trials: number; worker: number });
      });
      c.on('exit', (code) => {
        if (code !== 0 && code !== null && ++failed === n) reject(new Error('every build failed: see the errors above'));
      });
    }
  });
}

/** Finishes each ending's clip (or its still, until the clip is made) into public/clips/tutorial/. */
function finishClips(): Partial<Record<Ending, string>> {
  const out: Partial<Record<Ending, string>> = {};
  mkdirSync(`${CLIPS_DIR}${SHIPPED}`, { recursive: true });
  for (const e of ENDINGS) {
    const src = `${DIR}clips/${e}.mp4`;
    const dest = `${CLIPS_DIR}${SHIPPED}/${e}.mp4`;
    const still = `${CLIPS_DIR}${SHIPPED}/${e}.jpg`;
    const fresh = existsSync(src) && (!existsSync(dest) || statSync(src).mtimeMs > statSync(dest).mtimeMs);
    if (fresh) console.log(`${finishClip(src, dest)}: ${e} (${sizeMb(dest).toFixed(2)} MB)`);
    if (existsSync(dest)) {
      if (fresh || !existsSync(still)) {
        rmSync(still, { force: true });
        posterFrom(dest, still);
      }
      out[e] = `${SHIPPED}/${e}.mp4`;
      continue;
    }
    const png = `${DIR}stills/${e}.png`;
    if (existsSync(png) && (!existsSync(still) || statSync(png).mtimeMs > statSync(still).mtimeMs) && finishStill(png, still))
      console.log(`still: ${e} (${sizeMb(still).toFixed(2)} MB)`);
    if (existsSync(still)) out[e] = `${SHIPPED}/${e}.jpg`;
  }
  return out;
}

/** The shot sheet: each ending's still prompt, Flow prompt and file name, for whoever makes the clips. */
function shotSheet(d: WeekDay): string {
  const style = loadStyle();
  const p = d.part2!;
  const plays: Record<Ending, string> = {
    england: `Plays when the tape prints ${p.england}. Card: "${p.lines.england}"`,
    german: `Plays when the tape prints ${p.german}, gibberish, or nothing. Cards: "${p.lines.decoy}" · "${p.lines.gibberish}" · "${p.lines.lost}"`,
    unhinged: `Plays when the tape prints ${p.unhinged}. Card: "${p.lines.unhinged}"`,
  };
  const block = (e: Ending) => {
    const sc = p.scenes[e];
    return [
      `## ${TITLE[e]}`,
      '',
      plays[e],
      '',
      `Captions the game types over it: "${sc.captions[0]}" then "${sc.captions[1]}"`,
      '',
      `**1. Still** (save as \`content/tutorial/stills/${e}.png\`, ${style.frame.width}×${style.frame.height}):`,
      '',
      '```',
      `${style.image.prefix} ${sc.shot}`,
      '```',
      '',
      `**2. Flow prompt** (start from the still; save the clip as \`content/tutorial/clips/${e}.mp4\`):`,
      '',
      '```',
      flowPrompt(style, sc),
      '```',
      '',
    ].join('\n');
  };
  return [
    '# Tutorial clips',
    '',
    `The training intercept from ${d.operator.callSign}: "${d.message}". Three clips, one per ending, made like a day's clips (docs/weekly-pipeline.md).`,
    'Save each file where it says, then run `npm.cmd run tutorial`: it finishes them into public/clips/tutorial/ and the game plays them. A still stands in until its clip is made.',
    '',
    ...ENDINGS.map(block),
  ].join('\n');
}

const worker = process.argv.indexOf('--worker');
if (isMain(import.meta.url) && worker > 0) {
  // one racer of buildRace: build from its own seed and hand the puzzle back
  const k = Number(process.argv[worker + 1]);
  const d = load();
  const { puzzle, trials } = generate(dayOf(d), SEED + k * 7919, blocklistOf(d));
  process.send!({ puzzle, trials, worker: k }, () => process.exit(0));
} else if (isMain(import.meta.url)) {
  const d = load();
  const problems = checkDay(d, 'tutorial');
  if (problems.length) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  const p2 = d.part2!;
  const source = sourceOf(d);
  const before: Puzzle | null = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Puzzle) : null;
  let puzzle: Puzzle;
  if (before?.source === source && !process.argv.includes('--rebuild')) {
    puzzle = before;
    console.log('tutorial puzzle unchanged: lines, captions and clips refreshed');
  } else {
    const score = fitScore(p2);
    if (score < FIT_SLOW) console.warn(`! ${p2.england} / ${p2.german} / ${p2.unhinged} fit together rarely (${score} in 9,000): the build may take very long.`);
    console.log('building the tutorial puzzle on several cores (minutes)…');
    const t = Date.now();
    const built = await buildRace();
    puzzle = built.puzzle;
    console.log(`built in ${((Date.now() - t) / 1000).toFixed(1)}s by racer ${built.worker} (${built.trials.toLocaleString()} trials)`);
  }
  if (process.argv.includes('--stills')) await makeStills(d);
  if (!hasFfmpeg()) console.warn('ffmpeg is not installed: clips are copied without the shared finish, and stills are skipped.');
  const clips = finishClips();
  puzzle.operator = d.operator;
  puzzle.source = source;
  if (puzzle.part2) {
    puzzle.part2.lines = p2.lines;
    const captions = captionsOf(p2.scenes);
    if (captions && Object.keys(captions).length) puzzle.part2.captions = captions;
    if (Object.keys(clips).length) puzzle.part2.clips = clips;
    else delete puzzle.part2.clips;
  }
  writeFileSync(OUT, JSON.stringify(puzzle, null, 1) + '\n');
  writeFileSync(`${DIR}shot-sheet.md`, shotSheet(d));
  const p = puzzle;
  console.log(`${p.operator.callSign} [${p.stages!.join(' > ')}]: ${p.plaintext}`);
  console.log(`  missing ${p.missing.join(' ')} · rotors ${p.key.rotors.join(' ')} · part 2 ${p.part2?.clear} ${p.part2?.indicator} ${p.part2?.cipher}`);
  const made = ENDINGS.map((e) => `${e}: ${clips[e]?.endsWith('.mp4') ? 'clip' : clips[e] ? 'still' : 'card only'}`).join(' · ');
  console.log(`  endings ${made}`);
  console.log(`wrote src/shared/tutorial.json and content/tutorial/shot-sheet.md`);
}
