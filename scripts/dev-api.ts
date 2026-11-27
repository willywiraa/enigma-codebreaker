// A local stand-in for the Devvit server: the real API routes (src/server/api.ts)
// on in-memory storage, with a fake player and a fake comment thread that two
// other "players" have already posted coded comments to. With it running,
// `npm run dev` plays the way it does on Reddit: saved progress, the community
// count, the locked thread, Post result and Post to thread.
//
// Run: npm run dev:api   then, in another terminal: npm run dev
// DEV_DAY=3 npm run dev:api  plays day 3 instead of today.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { DEFAULT_MODE, makeApi, puzzleFor, type ApiEnv, type RawComment } from '../src/server/api';
import { encipher, formatCodedComment } from '../src/shared/coded';
import { dayIndex, epochFor } from '../src/shared/puzzle';

const PORT = 5174;
const mode = DEFAULT_MODE;
const day = process.env.DEV_DAY ? Number(process.env.DEV_DAY) - 1 : dayIndex(Date.now(), epochFor(mode));
const store = new Map<string, string>();
const thread: RawComment[] = [];

const key = puzzleFor(mode, day).key;
const seed: [string, string][] = [
  ['wren_bletchley', 'The crib was hiding in plain sight'],
  ['hut6_nightshift', 'Rotor kicked over right where I expected'],
];
seed.forEach(([who, text], i) =>
  thread.push({ id: `t1_seed${i}`, authorName: who, body: formatCodedComment(day, encipher(text, key)), createdAt: Date.now() - 60_000 * (i + 2) }),
);
thread.push({ id: 't1_plain', authorName: 'lurker42', body: 'How do people solve these so fast?', createdAt: Date.now() - 30_000 });
store.set(`stats:${mode}:${day}:breaks`, '41');
store.set(`stats:${mode}:${day}:lost`, '6');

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
  post: () => ({ id: 't3_local', day, mode }),
  comments: {
    list: async () => thread,
    submit: async (_postId, text, by) => {
      const c = { id: `t1_${thread.length}`, authorName: by, body: text, createdAt: Date.now() };
      thread.push(c);
      console.log(`\n[thread] u/${by} posted:\n${text}\n`);
      return { id: c.id, asUser: true };
    },
  },
  now: () => Date.now(),
};

const app = new Hono();
app.route('/api', makeApi(env));
serve({ fetch: app.fetch, port: PORT });
console.log(`Local game server on http://localhost:${PORT}/api · day ${day + 1}, ${mode} mode, player u/local_tester.`);
console.log('Now run `npm run dev` and open the page it prints.');
