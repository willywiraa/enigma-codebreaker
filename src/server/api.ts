// The game's API (/api/*). Written against a small ApiEnv interface rather
// than Devvit directly, so the same routes run on Reddit (devvit-env.ts) and
// against in-memory fakes locally and in tests (scripts/dev-api.ts).
import { Hono, type Context } from 'hono';
import type {
  ChatterItem,
  CodedRequest,
  DayStats,
  ErrorResponse,
  InitResponse,
  PostedResponse,
  ResultRequest,
  ResultResponse,
  SharePreviewResponse,
  ShareRequest,
} from '../shared/api';
import { encipher, formatCodedComment, parseCodedComment, toWords } from '../shared/coded';
import { ENDINGS, ENDING_OF, type Ending, type Route } from '../shared/endings';
import { applyResult, emptyProgress, resultSummary, type DayResult, type Progress } from '../shared/progress';
import { DAY, dayStages, epochFor, puzzleForDay, type Mode, type Puzzle } from '../shared/puzzle';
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
    /** The post's top-level comments. */
    list(postId: string): Promise<RawComment[]>;
    /**
     * Posts as the player, and only ever as the player: under the post (t3_) or as a
     * reply to a comment (t1_). Throws when Reddit won't post it as them; nothing
     * is then posted, and the game shows the player an error.
     */
    submit(parentId: string, text: string): Promise<{ id: string }>;
    /** Posts a comment as the app and pins it to the top of the post (distinguished and stickied). */
    pin(postId: string, text: string): Promise<{ id: string }>;
  };
  now(): number;
}

export function puzzleFor(mode: Mode, day: number): Puzzle {
  return puzzleForDay((mode === 'week' ? weekJson : puzzlesJson) as Puzzle[], day);
}

/**
 * The day and mode a request is about: the post's own, else today's. `open` is
 * false for a day that hasn't come yet (or before the run's first day): a post
 * left from an earlier run carries a day number that the new run hasn't reached,
 * and must not hand out that day's puzzle early.
 */
export function whichDay(env: ApiEnv) {
  const post = env.post();
  const mode = post?.mode ?? DEFAULT_MODE;
  // not dayIndex, which counts every moment before the run as its first day
  const today = Math.floor((env.now() - epochFor(mode)) / DAY);
  const day = post?.day ?? Math.max(0, today);
  return { post, mode, day, open: day >= 0 && day <= today };
}

/** What a post shows when its day isn't open (HTTP 425, Too Early): the game shows it as it is. */
export const NOT_OPEN = "This intercept isn't open yet. Today's is in the newest Codebreaker post.";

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
    out.push({ id: c.id, author: c.authorName, groups: coded.groups, createdAt: c.createdAt });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
}

/** The app's pinned comment on each intercept post, which players' results go under as replies. */
export const resultsThreadText = (day: number) =>
  `**Results for Intercept No. ${day + 1}.** Finished the intercept? Tap **Share** in the game to share how you did, as a reply to this comment. Results never give away the message.`;

/**
 * The id of a post's pinned results comment, posting and pinning it the first
 * time. Two requests at once don't make two: the first pins it and the other
 * waits for it. The lock is per minute, so one left behind by a request that
 * died gives way the next minute instead of blocking the post for good.
 */
export async function ensureResultsThread(env: Pick<ApiEnv, 'kv' | 'comments' | 'now'>, postId: string, day: number): Promise<string | null> {
  const key = `results-thread:${postId}`;
  const existing = await env.kv.get(key);
  if (existing) return existing;
  const lock = `${key}:lock:${Math.floor(env.now() / 60_000)}`;
  if ((await env.kv.incrBy(lock, 1)) > 1) {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const id = await env.kv.get(key);
      if (id) return id;
    }
    return null;
  }
  try {
    const { id } = await env.comments.pin(postId, resultsThreadText(day));
    await env.kv.set(key, id);
    return id;
  } catch (err) {
    await env.kv.set(lock, '0'); // the next request tries again
    throw err;
  }
}

/** A player's spoiler-free result, one line each (Reddit's markdown needs a blank line between them, see /share). */
const shareText = (mode: Mode, day: number, done: DayResult) => resultSummary(day, done, dayStages(puzzleFor(mode, day)));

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

  // every route: nothing about a day (its puzzle, results, comments) before that day comes
  api.use('*', async (c, next) => {
    if (!whichDay(env).open) return c.json(fail(NOT_OPEN), 425);
    await next();
  });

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
    let id: string;
    try {
      ({ id } = await env.comments.submit(post.id, formatCodedComment(day, encipher(text, p.key))));
    } catch (err) {
      // never posted for them by the app: the comment is the player's, or nothing
      console.error(`Reddit would not post u/${user.name}'s coded comment as them:`, err);
      await env.kv.incrBy(`coded:${mode}:${day}:${user.id}`, -1);
      return c.json(fail("Reddit wouldn't post this as you, so nothing was posted. Try again in a moment."), 502);
    }
    const chatter = chatterFrom(await env.comments.list(post.id).catch(() => []), day);
    return c.json<PostedResponse>({ type: 'posted', id, chatter });
  });

  /** Who may share and what: the player, their result, and whether it's posted already. */
  async function sharing(c: Context) {
    const { post, mode, day } = whichDay(env);
    const user = await env.user();
    if (!post) return { error: c.json(fail('Sharing only works inside a Codebreaker post.'), 400) };
    if (!user) return { error: c.json(fail('Log in to Reddit to post.'), 401) };
    const done = (await loadProgress(env.kv, mode, user.id)).results[day];
    if (!done) return { error: c.json(fail('Finish the intercept first.'), 403) };
    const sharedKey = `shared:${mode}:${day}:${user.id}`;
    if (Number((await env.kv.get(sharedKey)) ?? 0) > 0) return { error: c.json(fail('You already posted your result for this intercept.'), 429) };
    return { post, mode, day, user, done, sharedKey };
  }

  /** The exact result the player would post, for them to read and confirm first. Posts nothing. */
  api.post('/share/preview', async (c) => {
    const s = await sharing(c);
    if ('error' in s) return s.error;
    return c.json<SharePreviewResponse>({ type: 'preview', text: shareText(s.mode, s.day, s.done), username: s.user.name });
  });

  /**
   * Posts the player's spoiler-free result as them, once they've confirmed it, as
   * a reply under the post's pinned results comment. Only ever as the player: if
   * Reddit won't, nothing is posted and they can try again.
   */
  api.post('/share', async (c) => {
    if (((await c.req.json().catch(() => null)) as ShareRequest | null)?.confirm !== true) return c.json(fail('Check your result and confirm it first.'), 400);
    const s = await sharing(c);
    if ('error' in s) return s.error;
    if ((await env.kv.incrBy(s.sharedKey, 1)) > 1) return c.json(fail('You already posted your result for this intercept.'), 429);
    try {
      const parent = await ensureResultsThread(env, s.post.id, s.day);
      if (!parent) throw new Error('the pinned results comment is not up yet');
      // Reddit's markdown runs single line breaks into one line: each line gets its own paragraph
      const { id } = await env.comments.submit(parent, shareText(s.mode, s.day, s.done).split('\n').join('\n\n'));
      return c.json<PostedResponse>({ type: 'posted', id, chatter: [] });
    } catch (err) {
      console.error(`Could not post u/${s.user.name}'s result as them:`, err);
      await env.kv.incrBy(s.sharedKey, -1);
      return c.json(fail("Reddit wouldn't post your result as you, so nothing was posted. Try again in a moment."), 502);
    }
  });

  return api;
}
