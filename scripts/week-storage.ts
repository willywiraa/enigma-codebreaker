// Keeps the clips that ship inside the app under a size budget. Every app
// version carries all of public/clips/, and Devvit allows about 1 GB for the
// whole app, so once the clips pass CLIPS_BUDGET_MB the oldest weeks are
// retired: their folder leaves public/clips/ and their days lose `clips`, so
// those old posts show the ending cards alone. The live week, the week before
// it and every later week are never retired. week:publish runs this itself.
//
// Run: npm run week:storage              what each week's clips take
//      npm run week:storage -- --retire  retire old weeks now, if over budget
import { existsSync, rmSync } from 'node:fs';
import { CLIPS_BUDGET_MB, CLIPS_DIR, folderMb, shippedDir, shippedWeeks } from './clips';
import { isMain, loadWeek, refreshWeekJson, saveWeek, weekFile, weekOn } from './week-content';

/** The oldest week that must keep its clips: the one before the live week, or an older week being published. */
export const keepFrom = (publishing = Infinity, now = Date.now()) => Math.min(weekOn(now) - 1, publishing);

/**
 * Retires the oldest weeks' clips until public/clips/ fits the budget, never
 * touching `keep` or later. Updates their week files; week.json needs a
 * refresh after (refreshWeekJson). Returns the weeks retired and the size left.
 */
export function retireOldWeeks(keep = keepFrom(), budget = CLIPS_BUDGET_MB, dir = CLIPS_DIR): { retired: number[]; mb: number } {
  let mb = folderMb(dir);
  const retired: number[] = [];
  for (const { week, mb: size } of shippedWeeks(dir)) {
    if (mb <= budget || week >= keep) break;
    rmSync(shippedDir(week, dir), { recursive: true, force: true });
    mb -= size;
    retired.push(week);
    if (existsSync(weekFile(week))) {
      const w = loadWeek(week);
      w.days.forEach((d) => delete d.clips);
      saveWeek(w);
    }
  }
  return { retired, mb };
}

/** One line per shipped week and the total against the budget. */
export function storageReport(): string {
  const weeks = shippedWeeks();
  const total = folderMb(CLIPS_DIR);
  const live = weekOn(Date.now());
  const rows = weeks.map(({ week, mb }) => `  week ${week}: ${mb.toFixed(1)} MB${week === live ? ' (live)' : ''}`);
  return [`public/clips/ holds ${total.toFixed(1)} MB of its ${CLIPS_BUDGET_MB} MB budget.`, ...rows].join('\n');
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--retire')) {
    const { retired } = retireOldWeeks();
    if (retired.length) {
      refreshWeekJson();
      console.log(`Retired the clips of week ${retired.join(', ')}: those posts now show the ending cards alone.`);
    } else console.log('Nothing to retire.');
  }
  console.log(storageReport());
}
