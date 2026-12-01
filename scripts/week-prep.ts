// Steps 1–5 of the weekly pipeline in one go, run by a dev every 7 days on
// their own PC (nothing here runs inside the Reddit app): write the week,
// check it, build the puzzles, make the stills, make the shot sheet. If a day
// can't be built, the reason goes back to the writer once.
//
// Run: npm run week:prep                    the week after the last one
//      npm run week:prep -- --skip-write    the week file is already written (by hand, or in Claude Code)
//      npm run week:prep -- --no-stills     skip fal.ai
// Keys, in the local .env: ANTHROPIC_API_KEY (writing), FAL_KEY (stills).
import { spawnSync } from 'node:child_process';
import { checkWeek } from './week-check';
import { isMain, loadEnv, loadWeeks, saveWeek, weekNumbers } from './week-content';
import { writeWeek } from './week-write';

const tsx = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function build(): { ok: boolean; log: string } {
  const run = tsx('scripts/generate-week.ts', '--new');
  const log = `${run.stdout}${run.stderr}`;
  process.stdout.write(log);
  return { ok: run.status === 0, log };
}

if (isMain(import.meta.url)) {
  loadEnv();
  const skipWrite = process.argv.includes('--skip-write');
  const n = skipWrite ? weekNumbers().at(-1)! : weekNumbers().length + 1;

  if (!skipWrite) {
    console.log(`1. Writing week ${n}…`);
    saveWeek(await writeWeek(n));
  }
  console.log(`2. Checking week ${n}…`);
  const problems = checkWeek(loadWeeks().find((w) => w.week === n)!, loadWeeks());
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('3. Building the puzzles (a few minutes)…');
  let built = build();
  if (!built.ok && !skipWrite) {
    // anything that doesn't fit goes back to the writer with the reason
    const reason = built.log.split('\n').filter((l) => /Error|can't|no fair key/.test(l)).slice(-4).join(' ');
    console.log('   A day did not fit; rewriting the week with the reason…');
    saveWeek(await writeWeek(n, `The puzzle builder failed: ${reason}. Reword the days it names.`));
    built = build();
  }
  if (!built.ok) {
    console.error('The puzzles could not be built; fix the days above and run with --skip-write.');
    process.exit(1);
  }
  if (process.argv.includes('--no-stills') || !process.env.FAL_KEY) console.log('4. Stills skipped (no FAL_KEY, or --no-stills).');
  else {
    console.log('4. Making the stills on fal.ai…');
    const run = tsx('scripts/week-stills.ts', '--week', String(n));
    process.stdout.write(`${run.stdout}${run.stderr}`);
    if (run.status !== 0) process.exit(1);
  }
  console.log('5. Shot sheet…');
  process.stdout.write(tsx('scripts/week-sheet.ts', '--week', String(n)).stdout);
  console.log(`\nNext: make the 7 clips in Flow from content/weeks/week-${String(n).padStart(2, '0')}/shot-sheet.html, then npm run week:publish -- --week ${n}.`);
}
