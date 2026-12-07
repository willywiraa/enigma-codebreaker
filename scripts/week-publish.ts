// Step 7 of the weekly pipeline, after the clips are made in Flow: gives each
// of the week's 21 clips (three a day, all new) the shared finish, writes them
// into the week so the game can play them, and keeps public/clips/ under its
// size budget by retiring the oldest weeks' clips (scripts/week-storage.ts).
// Then a new app version takes the week live (a dev runs the upload; see
// docs/weekly-pipeline.md).
//
// Until a clip is made, its ending shows the clip's still instead: a JPEG with
// the same frame and grade, which the game slowly closes in on. Publish again
// as clips come in, and each one replaces its still. Either way the .jpg beside
// the clip is the ending's picture on the Reddit feed card: the still, or once
// the clip is made, a small frame from it (posterFrom).
//
// A clip already finished is left as it is (a new encode would change every
// byte and bloat the repo), unless the clip saved from Flow is newer: save a
// remade clip over the old one and publish again.
//
// Run: npm run week:publish -- --week 2                  all 21 clips must be in
//      npm run week:publish -- --week 2 --allow-missing  an ending without a clip shows its still
//      npm run week:publish -- --week 2 --refinish       finishes every clip again (after a change to the finish)
import { existsSync, rmSync, statSync } from 'node:fs';
import { ENDINGS, type Ending } from '../src/shared/endings';
import { CLIPS_DIR, finishClip, finishStill, hasFfmpeg, posterFrom, sizeMb } from './clips';
import { clipBase, dateOfDay, firstDayOf, isMain, loadWeeks, refreshWeekJson, saveWeek, weekDir, weekNumbers, type WeekFile } from './week-content';
import { keepFrom, retireOldWeeks, storageReport } from './week-storage';

const pad = (n: number) => String(n).padStart(2, '0');

/** An ending's clip (or, until it's made, its still) under public/clips/, as the game asks for it. */
const shipped = (week: number, dayIndex: number, e: Ending, ext: 'mp4' | 'jpg' = 'mp4') => `week-${pad(week)}/${clipBase(dayIndex, e)}.${ext}`;

/** Writes each day's endings into the week file: its own clip, else its still. Each plays only on its own day. */
function assignClips(w: WeekFile) {
  w.days.forEach((d, i) => {
    const clips: Partial<Record<Ending, string>> = {};
    for (const e of ENDINGS) {
      const found = (['mp4', 'jpg'] as const).map((ext) => shipped(w.week, i, e, ext)).find((p) => existsSync(CLIPS_DIR + p));
      if (found) clips[e] = found;
    }
    if (Object.keys(clips).length) d.clips = clips;
    else delete d.clips;
  });
  saveWeek(w);
}

if (isMain(import.meta.url)) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  if (!hasFfmpeg())
    console.warn('ffmpeg is not installed: clips are copied without the shared finish, and endings without a clip get no still. Install it (winget install ffmpeg) and publish again.');

  const n = Number(arg('--week') ?? weekNumbers().at(-1));
  const week = loadWeeks().find((w) => w.week === n);
  if (!week) throw new Error(`no week ${n}`);
  const refinish = process.argv.includes('--refinish');
  const missing: string[] = [];
  const bare: string[] = [];
  week.days.forEach((_, i) => {
    for (const e of ENDINGS) {
      const src = `${weekDir(n)}clips/${clipBase(i, e)}.mp4`;
      const dest = CLIPS_DIR + shipped(n, i, e);
      const still = CLIPS_DIR + shipped(n, i, e, 'jpg');
      const fresh = existsSync(src) && (refinish || !existsSync(dest) || statSync(src).mtimeMs > statSync(dest).mtimeMs);
      if (fresh) console.log(`${finishClip(src, dest)}: day ${i + 1} ${e} (${sizeMb(dest).toFixed(2)} MB)`);
      if (existsSync(dest)) {
        // the clip replaces its still; a frame from it becomes the ending's picture on the feed card
        if (fresh || !existsSync(still)) {
          rmSync(still, { force: true });
          posterFrom(dest, still);
        }
        continue;
      }
      missing.push(`${clipBase(i, e)}.mp4`);
      const png = `${weekDir(n)}stills/${clipBase(i, e)}.png`;
      if (existsSync(png) && finishStill(png, still)) console.log(`still: day ${i + 1} ${e} (${sizeMb(still).toFixed(2)} MB)`);
      else if (!existsSync(still)) bare.push(clipBase(i, e));
    }
  });
  if (missing.length && !process.argv.includes('--allow-missing')) {
    console.error(`${missing.length} of 21 clips not made yet: ${missing.join(', ')}.\nSave them in content/weeks/week-${pad(n)}/clips/, or publish with --allow-missing.`);
    process.exit(1);
  }
  assignClips(week);
  // the app carries every clip in public/clips/: the oldest weeks make room
  const { retired } = retireOldWeeks(keepFrom(n));
  refreshWeekJson();
  // the person publishing reads the week before it goes live
  console.log(`\nWeek ${n}, to read before it goes live:`);
  week.days.forEach((d, i) => {
    const p = d.part2!;
    const kind = (ext: string) => ENDINGS.filter((e) => d.clips?.[e]?.endsWith(ext)).join(', ') || 'none';
    console.log(`\nDay ${i + 1} · ${dateOfDay(firstDayOf(n) + i)} · ${d.operator.callSign}: ${d.message}`);
    console.log(`  England (${p.england}): ${p.lines.england}`);
    console.log(`  German  (${p.german}): ${p.lines.decoy}`);
    console.log(`  Unhinged (${p.unhinged}): ${p.lines.unhinged}`);
    console.log(`  clips: ${kind('.mp4')} · stills: ${kind('.jpg')}`);
  });
  if (missing.length) console.log(`\nClips still to make (those endings show their still): ${missing.join(', ')}`);
  if (bare.length) console.log(`\nNo clip and no still (those endings show the card alone): ${bare.join(', ')}`);
  if (retired.length) console.log(`\nRetired the clips of week ${retired.join(', ')} to stay in budget: those posts now show the ending cards alone.`);
  console.log(`\n${storageReport()}`);
  // the app stays unpublished through Reddit's hackathon: a private upload, installed on each subreddit by hand
  console.log('To go live: npm run upload, then node scripts/devvit.mjs install <subreddit> on each subreddit that runs the game. Don\'t run devvit publish.');
}
