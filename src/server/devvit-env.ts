// The API's environment on Reddit: Devvit's context, Redis and Reddit API.
import { context, reddit, redis } from '@devvit/web/server';
import { RUN } from '../shared/puzzle';
import type { ApiEnv } from './api';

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
    async submit(postId, text, byName) {
      try {
        // needs the "user" Reddit scope in devvit.json, and the player's consent
        const c = await reddit.submitComment({ id: postId as T3, text, runAs: 'USER' });
        console.log(`Posted comment ${c.id} as the player u/${byName}.`);
        return { id: c.id, asUser: true };
      } catch (err) {
        console.warn('Posting as the player failed; posting as the app instead.', err);
        const c = await reddit.submitComment({ id: postId as T3, text: `u/${byName} sent:\n\n${text}`, runAs: 'APP' });
        console.log(`Posted comment ${c.id} as the app, signed u/${byName}.`);
        return { id: c.id, asUser: false };
      }
    },
  },

  now: () => Date.now(),
};
