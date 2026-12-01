// Step 1 of the weekly pipeline: a language model writes the next week from
// the story guide and last week's plot. The model writes; the code ciphers:
// it never encrypts anything. Its draft is checked (week-check.ts) and sent
// back with the problems until it passes, up to three rounds.
//
// Run: npm run week:write                    the week after the last one
//      npm run week:write -- --week 3        rewrite week 3
//      npm run week:write -- --feedback "Day 4's message can't make fair missing cables; reword it"
// Needs an Anthropic API key (ANTHROPIC_API_KEY, an `ant auth login` profile, or .env).
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'node:fs';
import { checkWeek } from './week-check';
import { SETTINGS, firstDayOf, isMain, loadEnv, loadWeeks, saveWeek, type WeekFile } from './week-content';

const MODEL = 'claude-opus-5-5';
const ROUNDS = 3;

const str = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
/** The shape of a week file, for structured output. */
const WEEK_SCHEMA = obj({
  week: { type: 'integer' },
  plot: str,
  days: {
    type: 'array',
    items: obj({
      operator: obj({ callSign: str, habit: str, crib: str }),
      message: str,
      stages: { type: 'array', items: { type: 'string', enum: ['crib', 'menu', 'turnover', 'cryptogram'] } },
      swaps: { type: 'integer' },
      part2: obj({
        england: str,
        german: str,
        unhinged: str,
        settings: obj({ england: { type: 'string', enum: SETTINGS }, german: { type: 'string', enum: SETTINGS } }),
        lines: obj({ england: str, decoy: str, unhinged: str, gibberish: str, lost: str }),
        shot: str,
        motion: str,
      }),
    }),
  },
});

function brief(n: number, weeks: WeekFile[], feedback: string | null) {
  const before = weeks.filter((w) => w.week < n);
  const last = before.at(-1);
  const operators = new Map<string, unknown>();
  for (const w of before) for (const d of w.days) operators.set(d.operator.callSign, d.operator);
  const recent = before
    .filter((w) => firstDayOf(n) - firstDayOf(w.week) < 56)
    .flatMap((w) => w.days.flatMap((d) => (d.part2 ? [d.part2.england, d.part2.german, d.part2.unhinged] : [])));
  return [
    `Write week ${n}: seven days, in play order.`,
    last ? `Last week (week ${last.week}) in full, to carry the story on from:\n${JSON.stringify(last, null, 1)}` : 'This is the first week: start the story.',
    `Operators so far (reuse where they fit):\n${JSON.stringify([...operators.values()], null, 1)}`,
    `Words used in the last 8 weeks (don't reuse any): ${recent.join(', ') || 'none'}`,
    feedback ? `Fix this from the last attempt: ${feedback}` : '',
    'Reply with the week as JSON only.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Cleans what the model sent: capitals where the game needs them, the week number it was asked for. */
function tidy(w: WeekFile, n: number): WeekFile {
  w.week = n;
  for (const d of w.days ?? []) {
    d.message = d.message.toUpperCase().replace(/[^A-Z ]/g, '').replace(/ +/g, ' ').trim();
    d.operator.callSign = d.operator.callSign.toUpperCase();
    d.operator.crib = d.operator.crib.toUpperCase();
    if (d.part2) for (const k of ['england', 'german', 'unhinged'] as const) d.part2[k] = d.part2[k].toUpperCase().trim();
  }
  return w;
}

export async function writeWeek(n: number, feedback: string | null = null): Promise<WeekFile> {
  loadEnv();
  const weeks = loadWeeks();
  const client = new Anthropic();
  const system = readFileSync(new URL('../content/story-guide.md', import.meta.url), 'utf8');
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: brief(n, weeks, feedback) }];
  for (let round = 1; round <= ROUNDS; round++) {
    const msg = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        output_config: { effort: 'high', format: { type: 'json_schema', schema: WEEK_SCHEMA } },
        messages,
      })
      .finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error(`the model declined to write week ${n}`);
    if (msg.stop_reason === 'max_tokens') throw new Error('the reply was cut off (max_tokens)');
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const week = tidy(JSON.parse(text) as WeekFile, n);
    const problems = checkWeek(week, [...weeks.filter((w) => w.week !== n), week]);
    console.log(`round ${round}: ${problems.length ? `${problems.length} problem(s)` : 'checks out'}`);
    if (!problems.length) return week;
    if (round === ROUNDS) throw new Error(`week ${n} still has problems after ${ROUNDS} rounds:\n${problems.join('\n')}`);
    messages.push({ role: 'assistant', content: msg.content });
    messages.push({ role: 'user', content: `The checker found these problems. Send the whole week again with them fixed:\n${problems.join('\n')}` });
  }
  throw new Error('unreachable');
}

if (isMain(import.meta.url)) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  const n = Number(arg('--week') ?? loadWeeks().length + 1);
  const week = await writeWeek(n, arg('--feedback'));
  saveWeek(week);
  console.log(`wrote content/weeks/week-${String(n).padStart(2, '0')}.json: ${week.days.map((d) => d.part2?.england).join(', ')}`);
  console.log('Next: npm run week:new (build the puzzles), then npm run week:stills and npm run week:sheet.');
}
