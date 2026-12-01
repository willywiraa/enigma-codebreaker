// Step 7 of the weekly pipeline, after the clips are made in Flow: gives each
// new clip the shared finish, picks the library clips each day plays, and
// writes them into the week so the game can play them. Then a new app version
// takes the week live (a dev runs the upload; see docs/weekly-pipeline.md).
//
// Run: npm run week:publish -- --week 2                  all 7 unhinged clips must be in
//      npm run week:publish -- --week 2 --allow-missing  days without a clip show only the card
//      npm run week:publish -- --library                 finish the library clips in content/library/raw/
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { CLIPS_DIR, LIBRARY_RAW, finishClip, hasFfmpeg, isMade, loadLibrary, pickLibrary, sizeMb } from './library';
import { dateOfDay, firstDayOf, isMain, loadWeeks, saveWeek, weekDir, weekNumbers, type WeekFile } from './week-content';

const pad = (n: number) => String(n).padStart(2, '0');

/** Total size of everything under public/clips/, in MB. */
function clipsMb(dir = CLIPS_DIR): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).reduce((sum, f) => {
    const p = `${dir}${f}`;
    return sum + (statSync(p).isDirectory() ? clipsMb(`${p}/`) : sizeMb(p));
  }, 0);
}

/** Writes each day's clips (library picks and its own unhinged clip, where made) into the week files. */
function assignClips(weeks: WeekFile[], only: number | null) {
  const all = weeks.flatMap((w) => w.days);
  const england = pickLibrary(all, 'england');
  const german = pickLibrary(all, 'german');
  for (const w of weeks) {
    if (only !== null && w.week !== only) continue;
    w.days.forEach((d, i) => {
      const day = firstDayOf(w.week) + i;
      const unhinged = `week-${pad(w.week)}/day${i + 1}-unhinged.mp4`;
      const clips = {
        ...(england[day] ? { england: england[day]!.file } : {}),
        ...(german[day] ? { german: german[day]!.file } : {}),
        ...(existsSync(CLIPS_DIR + unhinged) ? { unhinged } : {}),
      };
      if (Object.keys(clips).length) d.clips = clips;
      else delete d.clips;
    });
    saveWeek(w);
  }
}

/** Refreshes week.json: builds any day it doesn't have yet and copies the clips in. */
function rebuild() {
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/generate-week.ts', '--new'], { stdio: 'inherit', cwd: new URL('..', import.meta.url) });
  if (run.status !== 0) throw new Error('npm run week:new failed; week.json is unchanged');
}

if (isMain(import.meta.url)) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  if (!hasFfmpeg()) console.warn('ffmpeg is not installed: clips are copied without the shared finish. Install it (winget install ffmpeg) and publish again.');

  if (process.argv.includes('--library')) {
    let done = 0;
    for (const c of loadLibrary()) {
      const src = `${LIBRARY_RAW}${c.id}.mp4`;
      if (!existsSync(src)) continue;
      console.log(`${finishClip(src, CLIPS_DIR + c.file)}: ${c.id}`);
      done++;
    }
    const lib = loadLibrary();
    console.log(`${done} library clip(s) processed; ${lib.filter(isMade).length} of ${lib.length} made.`);
    assignClips(loadWeeks(), null); // every day can now pick from them
    rebuild();
  } else {
    const n = Number(arg('--week') ?? weekNumbers().at(-1));
    const weeks = loadWeeks();
    const week = weeks.find((w) => w.week === n);
    if (!week) throw new Error(`no week ${n}`);
    const missing: number[] = [];
    week.days.forEach((_, i) => {
      const src = `${weekDir(n)}clips/day${i + 1}-unhinged.mp4`;
      const dest = `${CLIPS_DIR}week-${pad(n)}/day${i + 1}-unhinged.mp4`;
      if (existsSync(src)) console.log(`${finishClip(src, dest)}: day ${i + 1}`);
      else if (!existsSync(dest)) missing.push(i + 1);
    });
    if (missing.length && !process.argv.includes('--allow-missing')) {
      console.error(`No clip yet for day ${missing.join(', ')} (save them in content/weeks/week-${pad(n)}/clips/), or publish with --allow-missing.`);
      process.exit(1);
    }
    assignClips(weeks, n);
    rebuild();
    // the person publishing reads the week before it goes live
    console.log(`\nWeek ${n}, to read before it goes live:`);
    week.days.forEach((d, i) => {
      const p = d.part2!;
      console.log(`\nDay ${i + 1} · ${dateOfDay(firstDayOf(n) + i)} · ${d.operator.callSign}: ${d.message}`);
      console.log(`  England (${p.england}): ${p.lines.england}`);
      console.log(`  German  (${p.german}): ${p.lines.decoy}`);
      console.log(`  Unhinged (${p.unhinged}): ${p.lines.unhinged}`);
      console.log(`  clips: ${Object.entries(d.clips ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none yet'}`);
    });
  }
  console.log(`\npublic/clips/ now holds ${clipsMb().toFixed(1)} MB (it all ships inside the app).`);
  console.log('To go live: npm run upload (private test), then node scripts/devvit.mjs publish --bump patch.');
}
