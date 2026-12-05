// A local stand-in for the Devvit server: the real API routes (src/server/api.ts)
// on in-memory storage, with a fake player and a fake comment thread that two
// other "players" have already posted coded comments to. With it running,
// `npm run dev` plays the way it does on Reddit: saved progress, the community
// count, the locked thread, Post result and Post to thread.
// DEV_REFUSE_USER=1 npm run dev:api  Reddit refuses to post as the player: the game shows the error.
//
// Run: npm run dev:api   then, in another terminal: npm run dev
// DEV_DAY=3 npm run dev:api  plays day 3 instead of today.
// The puzzles are read once at start: restart it after `npm run week` or `npm run puzzles`.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { DEFAULT_MODE, makeApi, puzzleFor, type ApiEnv, type RawComment } from '../src/server/api';
import { encipher, formatCodedComment } from '../src/shared/coded';
import { DAY, dayIndex, epochFor } from '../src/shared/puzzle';

const PORT = 5174;
const mode = DEFAULT_MODE;
const pinned = process.env.DEV_DAY ? Number(process.env.DEV_DAY) - 1 : null;
/** The day being played: DEV_DAY's, else today's, worked out on every request so a server left running moves on at 00:00 UTC. */
const today = () => pinned ?? dayIndex(Date.now(), epochFor(mode));
const store = new Map<string, string>();
const thread: RawComment[] = [
  { id: 't1_plain', authorName: 'lurker42', body: 'How do people solve these so fast?', createdAt: Date.now() - 30_000 },
];

/** The first time a day is played, two other "players" have already broken it and posted coded comments. */
const seeded = new Set<number>();
function seedDay(day: number) {
  if (seeded.has(day)) return;
  seeded.add(day);
  const key = puzzleFor(mode, day).key;
  const seed: [string, string][] = [
    ['wren_bletchley', 'The crib was hiding in plain sight'],
    ['hut6_nightshift', 'Rotor kicked over right where I expected'],
  ];
  seed.forEach(([who, text], i) =>
    thread.push({ id: `t1_seed${day}_${i}`, authorName: who, body: formatCodedComment(day, encipher(text, key)), createdAt: Date.now() - 60_000 * (i + 2) }),
  );
  store.set(`stats:${mode}:${day}:breaks`, '41');
  store.set(`stats:${mode}:${day}:lost`, '6');
  // how those 47 ended, for the result card's split (days with a part 2)
  store.set(`stats:${mode}:${day}:ending:england`, '9');
  store.set(`stats:${mode}:${day}:ending:german`, '27');
  store.set(`stats:${mode}:${day}:ending:unhinged`, '11');
}

const env: ApiEnv = {
  kv: {
    get: async (k) => store.get(k),
    set: async (k, v) => void store.set(k, v),
    incrBy: async (k, n) => {
      const v = Number(store.get(k) ?? 0) + n;
      store.set(k, String(v));
      return v;
    },
  },
  user: async () => ({ id: 't2_local', name: 'local_tester' }),
  post: () => {
    const day = today();
    seedDay(day);
    return { id: 't3_local', day, mode };
  },
  comments: {
    list: async () => thread,
    submit: async (parentId, text) => {
      if (process.env.DEV_REFUSE_USER) throw new Error('DEV_REFUSE_USER: Reddit refused to post as the player');
      const c = { id: `t1_${thread.length}_${Date.now()}`, authorName: 'local_tester', body: text, createdAt: Date.now() };
      // top-level comments make the thread; replies (results under the pinned comment) are only logged
      if (parentId.startsWith('t3_')) thread.push(c);
      console.log(`\n[thread] u/local_tester posted${parentId.startsWith('t1_') ? ` a reply to ${parentId}` : ''}:\n${text}\n`);
      return { id: c.id };
    },
    pin: async (_postId, text) => {
      const id = `t1_pinned_${Date.now()}`;
      console.log(`\n[thread] the app pinned ${id}:\n${text}\n`);
      return { id };
    },
  },
  // never before the day being played, so the server opens it (before the run starts, or with DEV_DAY ahead of today)
  now: () => Math.max(Date.now(), epochFor(mode) + (pinned ?? 0) * DAY + 1),
};

const app = new Hono();
app.route('/api', makeApi(env));
serve({ fetch: app.fetch, port: PORT });
console.log(
  `Local game server on http://localhost:${PORT}/api · ${pinned === null ? `today (day ${today() + 1})` : `day ${pinned + 1}, pinned`}, ${mode} mode, player u/local_tester.`,
);
console.log('Now run `npm run dev` and open the page it prints.');
