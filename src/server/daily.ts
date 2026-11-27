// The daily intercept post: one per day, however many times the scheduler,
// the install trigger or a moderator asks for it.
import { DAY, epochFor, type Mode } from '../shared/puzzle';
import { puzzleFor, type KV } from './api';

export interface NewPost {
  title: string;
  day: number;
  mode: Mode;
  fallback: string;
}

export function dailyPostFor(mode: Mode, day: number): NewPost {
  const p = puzzleFor(mode, day);
  const date = new Date(epochFor(mode) + day * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return {
    title: `Codebreaker · Intercept No. ${day + 1} from ${p.operator.callSign} · ${date}`,
    day,
    mode,
    fallback: `Codebreaker: a daily Enigma puzzle. ${p.operator.callSign} ${p.operator.habit.toLowerCase()} Open this post in the Reddit app or on new Reddit to play.`,
  };
}

/**
 * Returns the post id for a day, creating the post only the first time.
 * `submit` creates the Reddit post and returns its id.
 */
export async function ensureDailyPost(kv: KV, mode: Mode, day: number, submit: (p: NewPost) => Promise<string>) {
  const key = `post:${mode}:${day}`;
  const existing = await kv.get(key);
  if (existing) return { id: existing, created: false };
  // first caller wins; a second one racing it backs off instead of double-posting
  if ((await kv.incrBy(`${key}:lock`, 1)) > 1) return { id: (await kv.get(key)) ?? null, created: false };
  const id = await submit(dailyPostFor(mode, day));
  await kv.set(key, id);
  return { id, created: true };
}
