// The game's API (/api/*). Written against a small ApiEnv interface rather
// than Devvit directly, so the same routes run on Reddit (devvit-env.ts) and
// against in-memory fakes locally and in tests (scripts/dev-api.ts).
import { Hono } from 'hono';
import type {
  ChatterItem,
  CodedRequest,
  DayStats,
  ErrorResponse,
  InitResponse,
  PostedResponse,
  ResultRequest,
  ResultResponse,
} from '../shared/api';
import { encipher, formatCodedComment, parseCodedComment, toWords } from '../shared/coded';
import { ENDINGS, ENDING_OF, type Ending, type Route } from '../shared/endings';
import { applyResult, emptyProgress, resultSummary, type DayResult, type Progress } from '../shared/progress';
import { dayIndex, epochFor, puzzleForDay, type Mode, type Puzzle } from '../shared/puzzle';
import puzzlesJson from '../shared/puzzles.json';
import weekJson from '../shared/week.json';

/** Which game Reddit posts play unless a post says otherwise. */
export const DEFAULT_MODE: Mode = 'week';
/** Coded comments a player may post per intercept. */
const CODED_PER_DAY = 5;
const ROUTES = Object.keys(ENDING_OF) as Route[];

/** The slice of Redis the API uses. */
export interface KV {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<unknown>;
  incrBy(key: string, by: number): Promise<number>;
}

export interface RawComment {
  id: string;
  authorName: string;
  body: string;
  createdAt: number;
}

export interface ApiEnv {
  kv: KV;
  /** The player, or null when logged out. */
  user(): Promise<{ id: string; name: string } | null>;
  /** The post the game is running in, and the day/mode it was created for. */
  post(): { id: string; day?: number; mode?: Mode } | null;
  comments: {
    list(postId: string): Promise<RawComment[]>;
    /**
     * Posts as the player if Reddit allows it; otherwise as the app, with
     * "u/name sent:" on top so the thread still credits them.
     */
    submit(postId: string, text: string, byName: string): Promise<{ id: string; asUser: boolean }>;
  };
  now(): number;
}

export function puzzleFor(mode: Mode, day: number): Puzzle {
  return puzzleForDay((mode === 'week' ? weekJson : puzzlesJson) as Puzzle[], day);
}

/** The day and mode a request is about: the post's own, else today's. */
export function whichDay(env: ApiEnv) {
  const post = env.post();
  const mode = post?.mode ?? DEFAULT_MODE;
  const day = post?.day ?? dayIndex(env.now(), epochFor(mode));
  return { post, mode, day };
}

const progressKey = (mode: Mode, userId: string) => `progress:${mode}:${userId}`;
const statKey = (mode: Mode, day: number, what: 'breaks' | 'lost' | `ending:${Ending}`) => `stats:${mode}:${day}:${what}`;

export async function loadProgress(kv: KV, mode: Mode, userId: string): Promise<Progress> {
  const raw = await kv.get(progressKey(mode, userId));
  if (!raw) return emptyProgress();
  try {
    return JSON.parse(raw) as Progress;
  } catch {
    return emptyProgress();
  }
}

export async function dayStats(kv: KV, mode: Mode, day: number): Promise<DayStats> {
  const [breaks, lost] = await Promise.all([kv.get(statKey(mode, day, 'breaks')), kv.get(statKey(mode, day, 'lost'))]);
  const stats: DayStats = { breaks: Number(breaks ?? 0), lost: Number(lost ?? 0) };
  // days with a part 2 also count each ending (the game shows the split only after the player's own)
  if (puzzleFor(mode, day).part2) {
    const counts = await Promise.all(ENDINGS.map((e) => kv.get(statKey(mode, day, `ending:${e}`))));
    stats.endings = Object.fromEntries(ENDINGS.map((e, i) => [e, Number(counts[i] ?? 0)])) as Record<Ending, number>;
  }
  return stats;
}

/** Saves a result once per player per day, and counts it in the day's stats. */
export async function saveResult(kv: KV, mode: Mode, userId: string, r: DayResult) {
  const before = await loadProgress(kv, mode, userId);
  const { progress, counted } = applyResult(before, r);
  if (counted) {
    await kv.set(progressKey(mode, userId), JSON.stringify(progress));
    await kv.incrBy(statKey(mode, r.day, r.lost ? 'lost' : 'breaks'), 1);
    if (r.ending) await kv.incrBy(statKey(mode, r.day, `ending:${r.ending}`), 1);
  }
  return progress;
}

/** The coded comments in a thread for one day, newest first. */
export function chatterFrom(comments: RawComment[], day: number): ChatterItem[] {
  const out: ChatterItem[] = [];
  for (const c of comments) {
    const coded = parseCodedComment(c.body);
    if (!coded || coded.day !== day) continue;
    // posted by the app on a player's behalf: credit the player
    const author = c.body.match(/^u\/([A-Za-z0-9_-]{3,20}) sent:/)?.[1] ?? c.authorName;
    out.push({ id: c.id, author, groups: coded.groups, createdAt: c.createdAt });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
}

/** Accepts only a well-formed result for the day being played. */
function readResult(body: unknown, day: number, puzzle: Puzzle): DayResult | null {
  const r = (body as ResultRequest | null)?.result;
  if (!r || typeof r !== 'object' || r.day !== day) return null;
  if (typeof r.seconds !== 'number' || typeof r.misdrops !== 'number' || typeof r.wasted !== 'number') return null;
  return {
    day,
    seconds: Math.max(0, Math.round(r.seconds)),
    misdrops: r.misdrops,
    wasted: r.wasted,
    clean: !!r.clean,
    plaintext: String(r.plaintext ?? '').slice(0, 200),
    ...(r.lost !== undefined ? { lost: !!r.lost } : {}),
    ...(r.wrong !== undefined ? { wrong: Number(r.wrong) } : {}),
    ...(r.trail !== undefined ? { trail: String(r.trail).slice(0, 80) } : {}),
    ...(r.stars !== undefined ? { stars: Math.max(0, Math.min(3, Math.round(Number(r.stars) || 0))) } : {}),
    ...(r.helps !== undefined ? { helps: Math.max(0, Math.round(Number(r.helps) || 0)) } : {}),
    ...(r.expert !== undefined ? { expert: !!r.expert } : {}),
    // an ending only counts with a route that leads to it, on a day that has a part 2
    ...(puzzle.part2 && ROUTES.includes(r.route as Route) && ENDING_OF[r.route as Route] === r.ending && (r.route === 'lost') === !!r.lost
      ? { ending: r.ending, route: r.route }
      : {}),
  };
}

const fail = (message: string): ErrorResponse => ({ type: 'error', message });

export function makeApi(env: ApiEnv) {
  const api = new Hono();

  api.get('/init', async (c) => {
    const { post, mode, day } = whichDay(env);
    const user = await env.user();
    const [progress, stats, comments] = await Promise.all([
      user ? loadProgress(env.kv, mode, user.id) : emptyProgress(),
      dayStats(env.kv, mode, day),
      post ? env.comments.list(post.id).catch(() => []) : [],
    ]);
    return c.json<InitResponse>({
      type: 'init',
      mode,
      day,
      puzzle: puzzleFor(mode, day),
      username: user?.name ?? null,
      progress,
      stats,
      chatter: chatterFrom(comments, day),
    });
  });

  api.post('/result', async (c) => {
    const { mode, day } = whichDay(env);
    const user = await env.user();
    if (!user) return c.json(fail('Log in to Reddit to save your progress.'), 401);
    const r = readResult(await c.req.json().catch(() => null), day, puzzleFor(mode, day));
    if (!r) return c.json(fail('That result is not for this intercept.'), 400);
    const progress = await saveResult(env.kv, mode, user.id, r);
    return c.json<ResultResponse>({ type: 'result', progress, stats: await dayStats(env.kv, mode, day) });
  });

  /** Posts a coded comment, enciphered on the day's key. Only for players who broke it. */
  api.post('/coded', async (c) => {
    const { post, mode, day } = whichDay(env);
    const user = await env.user();
    if (!post) return c.json(fail('Coded comments only work inside a Codebreaker post.'), 400);
    if (!user) return c.json(fail('Log in to Reddit to post.'), 401);
    const done = (await loadProgress(env.kv, mode, user.id)).results[day];
    if (!done || done.lost) return c.json(fail('Break today’s intercept first: only codebreakers can send on its key.'), 403);
    // toWords keeps letters only and cuts at MAX_CODED letters
    const text = toWords(String(((await c.req.json().catch(() => null)) as CodedRequest | null)?.text ?? '')).join(' ');
    if (text.replace(/ /g, '').length < 2) return c.json(fail('Write a message first.'), 400);
    const sent = await env.kv.incrBy(`coded:${mode}:${day}:${user.id}`, 1);
    if (sent > CODED_PER_DAY) return c.json(fail(`That's ${CODED_PER_DAY} coded comments today. The key changes at midnight UTC.`), 429);
    const p = puzzleFor(mode, day);
    const posted = await env.comments.submit(post.id, formatCodedComment(day, encipher(text, p.key)), user.name);
    const chatter = chatterFrom(await env.comments.list(post.id).catch(() => []), day);
    return c.json<PostedResponse>({ type: 'posted', ...posted, chatter });
  });

  /** Posts the player's spoiler-free result summary to the thread. */
  api.post('/share', async (c) => {
    const { post, mode, day } = whichDay(env);
    const user = await env.user();
    if (!post) return c.json(fail('Sharing only works inside a Codebreaker post.'), 400);
    if (!user) return c.json(fail('Log in to Reddit to post.'), 401);
    const done = (await loadProgress(env.kv, mode, user.id)).results[day];
    if (!done) return c.json(fail('Finish the intercept first.'), 403);
    const shared = await env.kv.incrBy(`shared:${mode}:${day}:${user.id}`, 1);
    if (shared > 1) return c.json(fail('You already posted your result for this intercept.'), 429);
    // Reddit's markdown runs single line breaks into one line: each line gets its own paragraph
    const summary = resultSummary(day, done, puzzleFor(mode, day).stages).split('\n').join('\n\n');
    const posted = await env.comments.submit(post.id, summary, user.name);
    return c.json<PostedResponse>({ type: 'posted', ...posted, chatter: [] });
  });

  return api;
}
