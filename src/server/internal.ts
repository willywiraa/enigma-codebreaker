// Routes Reddit calls on the app's behalf (/internal/*): the daily schedule,
// the install trigger and moderator menu items. Wired up in devvit.json.
import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { decipher, parseCodedComment } from '../shared/coded';
import { dayIndex, epochFor } from '../shared/puzzle';
import { DEFAULT_MODE, ensureResultsThread, puzzleFor } from './api';
import { ensureDailyPost, type NewPost } from './daily';
import { devvitEnv } from './devvit-env';

type T1 = `t1_${string}`;

async function submitDaily(p: NewPost) {
  const post = await reddit.submitCustomPost({
    title: p.title,
    entry: 'default',
    postData: { day: p.day, mode: p.mode },
    textFallback: { text: p.fallback },
  });
  return post.id;
}

/**
 * Today's intercept post, created if it doesn't exist yet, with the app's pinned
 * comment that players' results go under (also made on the first shared result,
 * should pinning fail here).
 */
async function todaysPost() {
  const day = dayIndex(Date.now(), epochFor(DEFAULT_MODE));
  const post = await ensureDailyPost(devvitEnv.kv, DEFAULT_MODE, day, submitDaily);
  if (post.id) await ensureResultsThread(devvitEnv, post.id, day).catch((err) => console.error('Could not pin the results comment:', err));
  return post;
}

const postUrl = (id: string) => `https://www.reddit.com/r/${context.subredditName}/comments/${id.replace(/^t3_/, '')}`;

export const internal = new Hono();

// cron in devvit.json: a new intercept every day at 00:00 UTC
internal.post('/scheduler/daily-intercept', async (c) => {
  const { id, created } = await todaysPost();
  console.log(created ? `Posted today's intercept: ${id}` : `Today's intercept already posted: ${id}`);
  return c.json({ status: 'ok' }, 200);
});

internal.post('/triggers/on-app-install', async (c) => {
  try {
    await todaysPost();
  } catch (err) {
    console.error('Could not post the first intercept on install:', err);
  }
  return c.json<TriggerResponse>({}, 200);
});

internal.post('/menu/post-create', async (c) => {
  try {
    const { id } = await todaysPost();
    if (!id) return c.json<UiResponse>({ showToast: 'Today’s intercept is being posted. Try again in a moment.' }, 200);
    return c.json<UiResponse>({ navigateTo: postUrl(id) }, 200);
  } catch (err) {
    console.error('Could not post today’s intercept:', err);
    return c.json<UiResponse>({ showToast: 'Could not post today’s intercept.' }, 400);
  }
});

// Coded comments can't be read without the key, so moderators get a decoder.
internal.post('/menu/decode-comment', async (c) => {
  const id = context.commentId;
  if (!id) return c.json<UiResponse>({ showToast: 'Use this on a comment.' }, 200);
  const comment = await reddit.getCommentById(id as T1);
  const coded = parseCodedComment(comment.body);
  if (!coded) return c.json<UiResponse>({ showToast: 'That is not a Codebreaker coded comment.' }, 200);
  const text = decipher(coded.groups, puzzleFor(DEFAULT_MODE, coded.day).key);
  return c.json<UiResponse>({ showToast: `u/${comment.authorName}: ${text}`.slice(0, 240) }, 200);
});
