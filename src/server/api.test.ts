// Run: npm run test:server
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InitResponse, PostedResponse, ResultResponse } from '../shared/api';
import { decipher, encipher, parseCodedComment } from '../shared/coded';
import { applyResult, emptyProgress, streakOn, type DayResult, type Progress } from '../shared/progress';
import { WEEK_EPOCH_UTC } from '../shared/puzzle';
import { chatterFrom, ensureResultsThread, makeApi, puzzleFor, resultsThreadText, type ApiEnv, type KV, type RawComment } from './api';
import { ensureDailyPost } from './daily';

const DAY = 2;
const NO_ENDINGS = { england: 0, german: 0, unhinged: 0 };

function fakeEnv(opts: { post?: boolean } = {}) {
  const store = new Map<string, string>();
  const kv: KV = {
    get: async (k) => store.get(k),
    set: async (k, v) => void store.set(k, v),
    incrBy: async (k, n) => {
      const v = Number(store.get(k) ?? 0) + n;
      store.set(k, String(v));
      return v;
    },
  };
  /** Everything players posted: on the post (t3_) or as replies (t1_). */
  const comments: (RawComment & { parentId: string })[] = [];
  /** The app's pinned comments. */
  const pins: { id: string; postId: string; body: string }[] = [];
  /** Reddit refusing to post as the player, or to pin the app's comment. */
  const refuse = { user: false, pin: false };
  let user: { id: string; name: string } | null = { id: 't2_alice', name: 'alice' };
  const env: ApiEnv = {
    kv,
    user: async () => user,
    post: () => (opts.post === false ? null : { id: 't3_p1', day: DAY, mode: 'week' }),
    comments: {
      list: async () => comments.filter((c) => c.parentId.startsWith('t3_')),
      submit: async (parentId, text) => {
        if (refuse.user) throw new Error('Reddit refused to post as the player');
        const id = `t1_${comments.length + 1}`;
        comments.push({ id, parentId, authorName: user!.name, body: text, createdAt: 1000 + comments.length });
        return { id };
      },
      pin: async (postId, text) => {
        await new Promise((r) => setTimeout(r, 5));
        if (refuse.pin) throw new Error('Reddit refused to pin');
        const id = `t1_pin${pins.length + 1}`;
        pins.push({ id, postId, body: text });
        return { id };
      },
    },
    now: () => WEEK_EPOCH_UTC + 5 * 86_400_000,
  };
  const api = makeApi(env);
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const res = await api.request(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: (await res.json()) as any };
  };
  return { env, store, comments, pins, refuse, call, logout: () => (user = null), as: (u: { id: string; name: string }) => (user = u) };
}

const result = (over: Partial<DayResult> = {}): DayResult => ({
  day: DAY,
  seconds: 72,
  misdrops: 0,
  wasted: 0,
  clean: true,
  plaintext: puzzleFor('week', DAY).plaintext,
  lost: false,
  wrong: 0,
  trail: '🟩🟩🟩',
  ...over,
});

test('init serves the post’s day, a fresh player and no chatter yet', async () => {
  const { call } = fakeEnv();
  const { status, json } = await call('GET', '/init');
  const init = json as InitResponse;
  assert.equal(status, 200);
  assert.equal(init.mode, 'week');
  assert.equal(init.day, DAY);
  assert.equal(init.puzzle.plaintext, puzzleFor('week', DAY).plaintext);
  assert.equal(init.username, 'alice');
  assert.equal(init.progress.streak, 0);
  assert.deepEqual(init.stats, { breaks: 0, lost: 0, endings: NO_ENDINGS });
  assert.deepEqual(init.chatter, []);
});

test('without a post, init falls back to today', async () => {
  const { call } = fakeEnv({ post: false });
  const { json } = await call('GET', '/init');
  assert.equal(json.day, 5);
});

test('a result is saved once per player and counted in the day’s stats', async () => {
  const { call } = fakeEnv();
  const first = await call('POST', '/result', { result: result() });
  assert.equal(first.status, 200);
  assert.equal((first.json as ResultResponse).progress.streak, 1);
  assert.deepEqual(first.json.stats, { breaks: 1, lost: 0, endings: NO_ENDINGS });
  const again = await call('POST', '/result', { result: result({ seconds: 5 }) });
  assert.equal(again.json.progress.results[DAY].seconds, 72, 'a replay must not overwrite the first result');
  assert.deepEqual(again.json.stats, { breaks: 1, lost: 0, endings: NO_ENDINGS });
});

test('a lost intercept breaks the streak and counts as lost', async () => {
  const { call } = fakeEnv();
  const { json } = await call('POST', '/result', { result: result({ lost: true, wrong: 3, clean: false }) });
  assert.equal(json.progress.streak, 0);
  assert.equal(json.progress.breaks, 0);
  assert.deepEqual(json.stats, { breaks: 0, lost: 1, endings: NO_ENDINGS });
});

test('a streak builds day by day, and a missed day lapses it', () => {
  let p: Progress = emptyProgress();
  for (const day of [3, 4, 5]) p = applyResult(p, result({ day })).progress;
  assert.equal(p.streak, 3);
  assert.equal(streakOn(p, 6), 3, 'still alive the next day');
  assert.equal(streakOn(p, 7), 0, 'lapsed once a day is missed');
});

test('an old post played late counts, but never costs the streak', () => {
  let p: Progress = emptyProgress();
  for (const day of [3, 4, 5]) p = applyResult(p, result({ day })).progress;
  const late = applyResult(p, result({ day: 1 }));
  assert.equal(late.counted, true);
  assert.equal(late.progress.results[1]?.day, 1, 'the late result is kept');
  assert.equal(late.progress.breaks, 4, 'and counts as a break');
  assert.equal(late.progress.streak, 3, 'the streak is untouched');
  assert.equal(late.progress.lastDay, 5);
  assert.equal(applyResult(late.progress, result({ day: 6 })).progress.streak, 4, 'the next day carries it on');
  const lostLate = applyResult(p, result({ day: 2, lost: true }));
  assert.equal(lostLate.progress.streak, 3, 'a late loss does not break it either');
  assert.equal(lostLate.progress.breaks, 3);
  assert.equal(applyResult(late.progress, result({ day: 1, seconds: 5 })).counted, false, 'a replay of the late day still does not count');
});

test('each ending is counted once, and only with a route that leads to it', async () => {
  const { call, as } = fakeEnv();
  const first = await call('POST', '/result', { result: result({ ending: 'england', route: 'exact' }) });
  assert.deepEqual(first.json.stats.endings, { england: 1, german: 0, unhinged: 0 });
  assert.equal(first.json.progress.results[DAY].ending, 'england');
  const again = await call('POST', '/result', { result: result({ ending: 'unhinged', route: 'unhinged' }) });
  assert.deepEqual(again.json.stats.endings, { england: 1, german: 0, unhinged: 0 }, 'a replay must not count again');
  as({ id: 't2_bob', name: 'bob' });
  const forged = await call('POST', '/result', { result: result({ ending: 'england', route: 'gibberish' }) });
  assert.equal(forged.json.progress.results[DAY].ending, undefined, 'a route that leads elsewhere is dropped');
  assert.deepEqual(forged.json.stats.endings, { england: 1, german: 0, unhinged: 0 });
  as({ id: 't2_carol', name: 'carol' });
  const lost = await call('POST', '/result', { result: result({ lost: true, ending: 'german', route: 'lost' }) });
  assert.deepEqual(lost.json.stats.endings, { england: 1, german: 1, unhinged: 0 });
});

test('the shared result names the ending, never the word', async () => {
  const { call, comments } = fakeEnv();
  await call('POST', '/result', { result: result({ ending: 'unhinged', route: 'unhinged' }) });
  await call('POST', '/share', { confirm: true });
  const body = comments.at(-1)!.body;
  assert.match(body, /Ending: Unhinged/);
  assert.doesNotMatch(body, new RegExp(puzzleFor('week', DAY).part2!.words.unhinged));
});

test('results for another day, or from logged-out players, are refused', async () => {
  const { call, logout } = fakeEnv();
  assert.equal((await call('POST', '/result', { result: result({ day: DAY + 1 }) })).status, 400);
  assert.equal((await call('POST', '/result', { nonsense: true })).status, 400);
  logout();
  assert.equal((await call('POST', '/result', { result: result() })).status, 401);
});

test('coded comments: only codebreakers can post, and only solvers’ key reads them', async () => {
  const { call, comments } = fakeEnv();
  const early = await call('POST', '/coded', { text: 'the cook did it' });
  assert.equal(early.status, 403, 'must break the intercept first');
  await call('POST', '/result', { result: result() });
  const { status, json } = await call('POST', '/coded', { text: 'The cook did it!' });
  assert.equal(status, 200);
  assert.equal((json as PostedResponse).id, comments[0]!.id);
  assert.equal(comments.length, 1);
  assert.equal(comments[0]!.authorName, 'alice', 'posted as the player');
  assert.equal(comments[0]!.parentId, 't3_p1', 'on the post itself');
  const parsed = parseCodedComment(comments[0]!.body);
  assert.ok(parsed, 'the posted comment parses back');
  assert.equal(parsed.day, DAY);
  assert.doesNotMatch(comments[0]!.body, /COOK/, 'the comment itself must not contain the plain text');
  assert.equal(parsed.groups.split(' ').map((w) => w.length).join(), '3,4,3,2', 'word breaks survive');
  assert.equal(decipher(parsed.groups, puzzleFor('week', DAY).key), 'THE COOK DID IT');
  assert.equal(json.chatter.length, 1);
  assert.equal(json.chatter[0].author, 'alice');
});

test('coded messages decipher to the exact words, X and all', () => {
  const key = puzzleFor('week', DAY).key;
  for (const msg of ['Rotor kicked over right where I EXPECTED', 'box  of  six  foxes!', 'x']) {
    const groups = encipher(msg, key);
    assert.equal(decipher(groups, key), msg.toUpperCase().replace(/[^A-Z\s]/g, '').trim().split(/\s+/).join(' '));
    assert.notEqual(groups.replace(/ /g, ''), msg.toUpperCase().replace(/[^A-Z]/g, ''), 'must actually be enciphered');
  }
  assert.equal(encipher('a'.repeat(200), key).length, 120, 'capped at MAX_CODED letters');
});

test('a lost player cannot post coded comments', async () => {
  const { call } = fakeEnv();
  await call('POST', '/result', { result: result({ lost: true }) });
  assert.equal((await call('POST', '/coded', { text: 'hello' })).status, 403);
});

test('coded comments are capped per player per day, and empty ones refused', async () => {
  const { call } = fakeEnv();
  await call('POST', '/result', { result: result() });
  assert.equal((await call('POST', '/coded', { text: '!!' })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/coded', { text: `message ${i}` })).status, 200);
  assert.equal((await call('POST', '/coded', { text: 'one too many' })).status, 429);
});

test('when Reddit won’t post a coded comment as the player, nothing is posted and it doesn’t count', async () => {
  const { call, comments, pins, refuse } = fakeEnv();
  await call('POST', '/result', { result: result() });
  refuse.user = true;
  for (let i = 0; i < 6; i++) {
    const { status, json } = await call('POST', '/coded', { text: 'hello hut' });
    assert.equal(status, 502);
    assert.match(json.message, /wouldn't post this as you/);
  }
  assert.equal(comments.length + pins.length, 0, 'the app never posts it for them');
  refuse.user = false;
  assert.equal((await call('POST', '/coded', { text: 'hello hut' })).status, 200, 'failed tries are not counted against the cap');
});

test('chatter ignores other days and ordinary comments, newest first', () => {
  const coded = (day: number, g: string) => `Coded on the key of Intercept No. ${day + 1}:\n\n\`${g}\`\n\n^(x)`;
  const list = chatterFrom(
    [
      { id: 't1_a', authorName: 'bob', body: 'nice puzzle', createdAt: 1 },
      { id: 't1_b', authorName: 'bob', body: coded(DAY, 'ABCDE FG'), createdAt: 2 },
      { id: 't1_c', authorName: 'cat', body: coded(DAY + 1, 'HIJKL'), createdAt: 3 },
      { id: 't1_d', authorName: 'dan', body: coded(DAY, 'MNOPQ'), createdAt: 4 },
      // a "u/name sent:" line is just text: credit goes to whoever posted it
      { id: 't1_e', authorName: 'eve', body: `u/bob sent:\n\n${coded(DAY, 'RSTUV')}`, createdAt: 0 },
    ],
    DAY,
  );
  assert.deepEqual(
    list.map((c) => [c.author, c.groups]),
    [
      ['dan', 'MNOPQ'],
      ['bob', 'ABCDE FG'],
      ['eve', 'RSTUV'],
    ],
  );
});

test('sharing posts a spoiler-free summary as the player, once, only after they confirm it', async () => {
  const { call, comments, pins } = fakeEnv();
  assert.equal((await call('POST', '/share/preview')).status, 403);
  assert.equal((await call('POST', '/share', { confirm: true })).status, 403);
  await call('POST', '/result', { result: result() });
  const preview = await call('POST', '/share/preview');
  assert.equal(preview.status, 200);
  assert.equal(preview.json.username, 'alice');
  assert.equal((await call('POST', '/share')).status, 400, 'no confirm, no post');
  assert.equal((await call('POST', '/share', { confirm: false })).status, 400);
  assert.equal(comments.length + pins.length, 0, 'previewing and unconfirmed tries post nothing');
  assert.equal((await call('POST', '/share', { confirm: true })).status, 200);
  const posted = comments[0]!;
  assert.equal(posted.body, preview.json.text.split('\n').join('\n\n'), 'posts exactly what the player confirmed');
  assert.equal(posted.authorName, 'alice', 'posted as the player');
  assert.match(posted.body, /Codebreaker No\. 3: broken in 1:12/);
  // the trail in plain ticks, not emoji squares, each line its own paragraph on Reddit
  assert.match(posted.body, /\n\n✓✓✓(\n\n|$)/);
  assert.doesNotMatch(posted.body, /[🟩🟥]/u);
  assert.doesNotMatch(posted.body, new RegExp(puzzleFor('week', DAY).plaintext.split(' ')[0]!), 'no spoilers');
  assert.equal((await call('POST', '/share', { confirm: true })).status, 429);
  assert.equal((await call('POST', '/share/preview')).status, 429);
});

test('results go as replies under one pinned app comment per post', async () => {
  const { call, comments, pins, as } = fakeEnv();
  for (const name of ['alice', 'bob', 'carol']) {
    as({ id: `t2_${name}`, name });
    await call('POST', '/result', { result: result() });
    assert.equal((await call('POST', '/share', { confirm: true })).status, 200);
  }
  assert.equal(pins.length, 1, 'one pinned comment, made once');
  assert.equal(pins[0]!.postId, 't3_p1');
  assert.equal(pins[0]!.body, resultsThreadText(DAY));
  assert.deepEqual(
    comments.map((c) => [c.authorName, c.parentId]),
    [
      ['alice', 't1_pin1'],
      ['bob', 't1_pin1'],
      ['carol', 't1_pin1'],
    ],
  );
  assert.equal((await call('GET', '/init')).json.chatter.length, 0, 'results are not coded chatter');
});

test('the pinned results comment is made once, even when asked twice at the same time', async () => {
  const { env, pins } = fakeEnv();
  const [a, b] = await Promise.all([ensureResultsThread(env, 't3_p1', DAY), ensureResultsThread(env, 't3_p1', DAY)]);
  assert.equal(pins.length, 1);
  assert.equal(a, 't1_pin1');
  assert.equal(b, 't1_pin1');
  assert.equal(await ensureResultsThread(env, 't3_p1', DAY), 't1_pin1');
});

test('when Reddit won’t post a result as the player, nothing posts and they can try again', async () => {
  const { call, comments, refuse } = fakeEnv();
  await call('POST', '/result', { result: result() });
  refuse.user = true;
  const refused = await call('POST', '/share', { confirm: true });
  assert.equal(refused.status, 502);
  assert.match(refused.json.message, /wouldn't post your result as you/);
  assert.equal(comments.length, 0, 'the app never posts it for them');
  refuse.user = false;
  assert.equal((await call('POST', '/share', { confirm: true })).status, 200, 'a refused post does not use up the one share');
  assert.equal(comments.length, 1);
});

test('when the parent can’t be pinned, nothing posts and the next try pins it', async () => {
  const { call, comments, pins, refuse } = fakeEnv();
  await call('POST', '/result', { result: result() });
  refuse.pin = true;
  assert.equal((await call('POST', '/share', { confirm: true })).status, 502);
  assert.equal(comments.length + pins.length, 0);
  refuse.pin = false;
  assert.equal((await call('POST', '/share', { confirm: true })).status, 200);
  assert.equal(pins.length, 1);
  assert.equal(comments[0]!.parentId, pins[0]!.id);
});

test('a post whose day hasn’t come (one left from an earlier run) opens nothing', async () => {
  const early = fakeEnv();
  // the fake clock is on day 5: a post for day 9 is from the future
  early.env.post = () => ({ id: 't3_old', day: 9, mode: 'week' });
  for (const [method, path, body] of [
    ['GET', '/init'],
    ['POST', '/result', { result: result({ day: 9 }) }],
    ['POST', '/coded', { text: 'hello' }],
    ['POST', '/share/preview'],
    ['POST', '/share', { confirm: true }],
  ] as const) {
    const { status, json } = await early.call(method, path, body);
    assert.equal(status, 425, `${path} on a future day`);
    assert.match(json.message, /isn't open yet/);
    assert.equal(json.puzzle, undefined, 'no puzzle handed out');
  }
  early.env.post = () => ({ id: 't3_old', day: -1, mode: 'week' });
  assert.equal((await early.call('GET', '/init')).status, 425, 'nor a day before the run began');
  early.env.post = () => ({ id: 't3_today', day: 5, mode: 'week' });
  assert.equal((await early.call('GET', '/init')).status, 200, 'today is open');
  // the evening before the run begins, not even its first day is open
  early.env.now = () => WEEK_EPOCH_UTC - 3 * 3_600_000;
  early.env.post = () => ({ id: 't3_first', day: 0, mode: 'week' });
  assert.equal((await early.call('GET', '/init')).status, 425, 'the first day opens at 00:00 UTC, not before');
  early.env.now = () => WEEK_EPOCH_UTC + 1;
  assert.equal((await early.call('GET', '/init')).status, 200);
});

test('the daily post is created once, even when asked twice at the same time', async () => {
  const { env } = fakeEnv();
  let submits = 0;
  const submit = async () => {
    submits++;
    await new Promise((r) => setTimeout(r, 5));
    return 't3_daily';
  };
  const [a, b] = await Promise.all([ensureDailyPost(env.kv, 'week', 4, submit), ensureDailyPost(env.kv, 'week', 4, submit)]);
  const c = await ensureDailyPost(env.kv, 'week', 4, submit);
  assert.equal(submits, 1);
  assert.deepEqual([a.created, b.created, c.created].sort(), [false, false, true]);
  assert.equal(c.id, 't3_daily');
});
