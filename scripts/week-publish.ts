// Step 7 of the weekly pipeline, after the clips are made in Flow: gives each
// of the week's 21 clips (three a day, all new) the shared finish, writes them
// into the week so the game can play them, and keeps public/clips/ under its
// size budget by retiring the oldest weeks' clips (scripts/week-storage.ts).
// Then a new app version takes the week live (a dev runs the upload; see
// docs/weekly-pipeline.md).
//
// Run: npm run week:publish -- --week 2                  all 21 clips must be in
//      npm run week:publish -- --week 2 --allow-missing  an ending without a clip shows only the card
import { existsSync } from 'node:fs';
import { ENDINGS, type Ending } from '../src/shared/endings';
import { CLIPS_DIR, finishClip, hasFfmpeg, sizeMb } from './clips';
import { clipBase, dateOfDay, firstDayOf, isMain, loadWeeks, refreshWeekJson, saveWeek, weekDir, weekNumbers, type WeekFile } from './week-content';
import { keepFrom, retireOldWeeks, storageReport } from './week-storage';

const pad = (n: number) => String(n).padStart(2, '0');

/** A clip's path under public/clips/, as the game asks for it. */
const shipped = (week: number, dayIndex: number, e: Ending) => `week-${pad(week)}/${clipBase(dayIndex, e)}.mp4`;

/** Writes each day's finished clips into the week file: each ending plays only its own day's clip. */
function assignClips(w: WeekFile) {
  w.days.forEach((d, i) => {
    const clips: Partial<Record<Ending, string>> = {};
    for (const e of ENDINGS) if (existsSync(CLIPS_DIR + shipped(w.week, i, e))) clips[e] = shipped(w.week, i, e);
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
  if (!hasFfmpeg()) console.warn('ffmpeg is not installed: clips are copied without the shared finish. Install it (winget install ffmpeg) and publish again.');

  const n = Number(arg('--week') ?? weekNumbers().at(-1));
  const week = loadWeeks().find((w) => w.week === n);
  if (!week) throw new Error(`no week ${n}`);
  const missing: string[] = [];
  week.days.forEach((_, i) => {
    for (const e of ENDINGS) {
      const src = `${weekDir(n)}clips/${clipBase(i, e)}.mp4`;
      const dest = CLIPS_DIR + shipped(n, i, e);
      if (existsSync(src)) console.log(`${finishClip(src, dest)}: day ${i + 1} ${e} (${sizeMb(dest).toFixed(2)} MB)`);
      else if (!existsSync(dest)) missing.push(`${clipBase(i, e)}.mp4`);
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
    console.log(`\nDay ${i + 1} · ${dateOfDay(firstDayOf(n) + i)} · ${d.operator.callSign}: ${d.message}`);
    console.log(`  England (${p.england}): ${p.lines.england}`);
    console.log(`  German  (${p.german}): ${p.lines.decoy}`);
    console.log(`  Unhinged (${p.unhinged}): ${p.lines.unhinged}`);
    console.log(`  clips: ${ENDINGS.filter((e) => d.clips?.[e]).join(', ') || 'none yet'}`);
  });
  if (missing.length) console.log(`\nStill missing (those endings show the card alone): ${missing.join(', ')}`);
  if (retired.length) console.log(`\nRetired the clips of week ${retired.join(', ')} to stay in budget: those posts now show the ending cards alone.`);
  console.log(`\n${storageReport()}`);
  console.log('To go live: npm run upload (private test), then node scripts/devvit.mjs publish --bump patch.');
}
