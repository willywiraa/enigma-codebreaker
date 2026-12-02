// What the writer of the next week needs, printed for Claude (/write-week):
// the week's number and dates, last week's plot, the operators so far, and
// the words it may not reuse. Writing happens in Claude, with no API key.
//
// Run: npm run week:brief            the week after the last one
//      npm run week:brief -- --week 3
import { dateOfDay, firstDayOf, loadWeeks } from './week-content';

const weeks = loadWeeks();
const i = process.argv.indexOf('--week');
const n = i > 0 ? Number(process.argv[i + 1]) : weeks.length + 1;
const pad = (v: number) => String(v).padStart(2, '0');
const before = weeks.filter((w) => w.week < n);
const last = before.at(-1);
const first = firstDayOf(n);

const operators = new Map<string, { callSign: string; habit: string; crib: string }>();
for (const w of before) for (const d of w.days) operators.set(d.operator.callSign, d.operator);
// no word comes back within 8 weeks (56 days)
const banned = before
  .filter((w) => first - firstDayOf(w.week) < 56)
  .flatMap((w) => w.days.flatMap((d) => (d.part2 ? [d.part2.england, d.part2.german, d.part2.unhinged] : [])));

console.log(`Week ${n}: content/weeks/week-${pad(n)}.json`);
console.log(`Plays ${dateOfDay(first)} to ${dateOfDay(first + 6)} (Intercepts No. ${first + 1}–${first + 7}), from 00:00 UTC.`);
console.log(last ? `\nCarry on from week ${last.week} (content/weeks/week-${pad(last.week)}.json):\n${last.plot}` : '\nThis is the first week: start the story.');
console.log(`\nOperators so far (reuse where they fit):`);
for (const o of operators.values()) console.log(`  ${o.callSign}: "${o.crib}" (${o.habit})`);
console.log(`\nWords used in the last 8 weeks (don't reuse): ${banned.join(', ') || 'none'}`);
console.log('\nRules and tone: content/story-guide.md. Shape: content/weeks/week-01.json (leave out "clips" and "right").');
