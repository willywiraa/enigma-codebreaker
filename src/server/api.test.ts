// Run: npm run test:server
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InitResponse, PostedResponse, ResultResponse } from '../shared/api';
import { decipher, encipher, parseCodedComment } from '../shared/coded';
import type { DayResult } from '../shared/progress';
import { WEEK_EPOCH_UTC } from '../shared/puzzle';
import { chatterFrom, makeApi, puzzleFor, type ApiEnv, type KV, type RawComment } from './api';
import { ensureDailyPost } from './daily';

const DAY = 2;
const NO_ENDINGS = { england: 0, german: 0, unhinged: 0 };

function fakeEnv(opts: { asUser?: boolean; post?: boolean } = {}) {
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
  const comments: RawComment[] = [];
  let user: { id: string; name: string } | null = { id: 't2_alice', name: 'alice' };
  const env: ApiEnv = {
    kv,
    user: async () => user,
    post: () => (opts.post === false ? null : { id: 't3_p1', day: DAY, mode: 'week' }),
    comments: {
      list: async () => comments,
      submit: async (_postId, text, by) => {
        const id = `t1_${comments.length + 1}`;
        const asUser = opts.asUser !== false;
        comments.push({ id, authorName: asUser ? by : 'enigma-codebreaker', body: asUser ? text : `u/${by} sent:\n\n${text}`, createdAt: 1000 + comments.length });
        return { id, asUser };
      },
    },
    now: () => WEEK_EPOCH_UTC + 5 * 86_400_000,
  };
  const api = makeApi(env);
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const res = await api.request(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: (await res.json()) as any };
  };
  return { env, store, comments, call, logout: () => (user = null), as: (u: { id: string; name: string }) => (user = u) };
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
  await call('POST', '/share');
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
  assert.equal((json as PostedResponse).asUser, true);
  assert.equal(comments.length, 1);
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

test('when Reddit won’t post as the player, the app posts and still credits them', async () => {
  const { call, comments } = fakeEnv({ asUser: false });
  await call('POST', '/result', { result: result() });
  const { json } = await call('POST', '/coded', { text: 'hello hut' });
  assert.equal(json.asUser, false);
  assert.match(comments[0]!.body, /^u\/alice sent:/);
  assert.equal(json.chatter[0].author, 'alice');
});

test('chatter ignores other days and ordinary comments, newest first', () => {
  const coded = (day: number, g: string) => `Coded on the key of Intercept No. ${day + 1}:\n\n\`${g}\`\n\n^(x)`;
  const list = chatterFrom(
    [
      { id: 't1_a', authorName: 'bob', body: 'nice puzzle', createdAt: 1 },
      { id: 't1_b', authorName: 'bob', body: coded(DAY, 'ABCDE FG'), createdAt: 2 },
      { id: 't1_c', authorName: 'cat', body: coded(DAY + 1, 'HIJKL'), createdAt: 3 },
      { id: 't1_d', authorName: 'dan', body: coded(DAY, 'MNOPQ'), createdAt: 4 },
    ],
    DAY,
  );
  assert.deepEqual(
    list.map((c) => [c.author, c.groups]),
    [
      ['dan', 'MNOPQ'],
      ['bob', 'ABCDE FG'],
    ],
  );
});

test('sharing posts a spoiler-free summary, once', async () => {
  const { call, comments } = fakeEnv();
  assert.equal((await call('POST', '/share')).status, 403);
  await call('POST', '/result', { result: result() });
  assert.equal((await call('POST', '/share')).status, 200);
  const body = comments[0]!.body;
  assert.match(body, /Codebreaker No\. 3: broken in 1:12/);
  // the trail in plain ticks, not emoji squares, each line its own paragraph on Reddit
  assert.match(body, /\n\n✓✓✓(\n\n|$)/);
  assert.doesNotMatch(body, /[🟩🟥]/u);
  assert.doesNotMatch(body, new RegExp(puzzleFor('week', DAY).plaintext.split(' ')[0]!), 'no spoilers');
  assert.equal((await call('POST', '/share')).status, 429);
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
