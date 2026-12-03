// Steps 2–5 of the weekly pipeline, run by a dev every 7 days on their own PC
// once the week is written in Claude (/write-week): check it, build the
// puzzles, make the stills, make the shot sheet. Nothing here runs inside the
// Reddit app, and no API key is needed except FAL_KEY for the stills.
//
// Run: npm run week:prep                 the newest week file
//      npm run week:prep -- --week 2
//      npm run week:prep -- --no-stills  skip fal.ai
import { spawnSync } from 'node:child_process';
import { checkWeek, slowDays } from './week-check';
import { isMain, loadEnv, loadWeeks, weekNumbers } from './week-content';

const tsx = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

if (isMain(import.meta.url)) {
  loadEnv();
  const i = process.argv.indexOf('--week');
  const n = i > 0 ? Number(process.argv[i + 1]) : weekNumbers().at(-1)!;
  const pad = String(n).padStart(2, '0');
  const weeks = loadWeeks();
  const week = weeks.find((w) => w.week === n);
  if (!week) {
    console.error(`No content/weeks/week-${pad}.json yet: write it first (in Claude: /write-week).`);
    process.exit(1);
  }

  console.log(`Checking week ${n}…`);
  // words that hide together too rarely would stall the build: catch them before it starts
  const problems = [...checkWeek(week, weeks), ...slowDays(week)];
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }

  console.log('Building the puzzles (up to about half an hour for a week; each day prints as it finishes)…');
  const build = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/generate-week.ts', '--new'], { cwd: new URL('..', import.meta.url), stdio: 'inherit' });
  if (build.status !== 0) {
    // the reason names the day: reword its message or change its swaps, then run again (built days are kept)
    console.error(`\nA day did not fit. Fix it in content/weeks/week-${pad}.json and run npm run week:prep -- --week ${n} again.`);
    process.exit(1);
  }

  if (process.argv.includes('--no-stills') || !process.env.FAL_KEY) console.log('Stills skipped (no FAL_KEY in .env, or --no-stills).');
  else {
    console.log('Making the stills on fal.ai…');
    const run = tsx('scripts/week-stills.ts', '--week', String(n));
    process.stdout.write(`${run.stdout}${run.stderr}`);
    if (run.status !== 0) process.exit(1);
  }

  process.stdout.write(tsx('scripts/week-sheet.ts', '--week', String(n)).stdout);
  console.log(`\nNext: make the 21 clips in Flow (three a day; daily credits don't roll over) from content/weeks/week-${pad}/shot-sheet.html, then npm run week:publish -- --week ${n}.`);
}
