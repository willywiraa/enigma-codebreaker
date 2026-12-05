// The API's environment on Reddit: Devvit's context, Redis and Reddit API.
import { context, reddit, redis } from '@devvit/web/server';
import { RUN } from '../shared/puzzle';
import type { ApiEnv } from './api';

type T1 = `t1_${string}`;
type T3 = `t3_${string}`;

/**
 * Every key lives under the run's start date. Devvit's Redis can't list keys to
 * delete them, so a restart (a new WEEK_EPOCH_UTC) simply starts on empty keys and
 * the old run's are never read again: its posted days, progress, stats and limits.
 */
const ns = (key: string) => `${RUN}:${key}`;

export const devvitEnv: ApiEnv = {
  kv: {
    get: (key) => redis.get(ns(key)),
    set: (key, value) => redis.set(ns(key), value),
    incrBy: (key, by) => redis.incrBy(ns(key), by),
  },

  async user() {
    const id = context.userId;
    if (!id) return null;
    const name = context.username ?? (await reddit.getCurrentUsername()) ?? 'codebreaker';
    return { id, name };
  },

  post() {
    const id = context.postId;
    if (!id) return null;
    const data = context.postData as { day?: unknown; mode?: unknown } | undefined;
    return {
      id,
      ...(typeof data?.day === 'number' ? { day: data.day } : {}),
      ...(data?.mode === 'week' || data?.mode === 'classic' ? { mode: data.mode } : {}),
    };
  },

  comments: {
    async list(postId) {
      const all = await reddit.getComments({ postId: postId as T3, limit: 300, pageSize: 100 }).all();
      return all.map((c) => ({ id: c.id, authorName: c.authorName, body: c.body, createdAt: c.createdAt.getTime() }));
    },
    async submit(parentId, text) {
      // only ever as the player (the "user" scope and SUBMIT_COMMENT in devvit.json):
      // if Reddit won't, this throws, nothing is posted, and the game shows an error
      const c = await reddit.submitComment({ id: parentId as T1 | T3, text, runAs: 'USER' });
      console.log(`Posted comment ${c.id} as the player.`);
      return { id: c.id };
    },
    async pin(postId, text) {
      const c = await reddit.submitComment({ id: postId as T3, text, runAs: 'APP' });
      try {
        // the app account moderates the subreddits it's installed in
        await c.distinguish(true);
      } catch (err) {
        console.warn(`Posted the results comment ${c.id} but could not pin it:`, err);
      }
      console.log(`Pinned the results comment ${c.id} on ${postId}.`);
      return { id: c.id };
    },
  },

  now: () => Date.now(),
};
