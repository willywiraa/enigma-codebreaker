// The inline post in the Reddit feed: today's intercept, a look at the day's
// three endings, the day's community, a locked look at the coded thread, and
// the button into the full game.
import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/latin-600.css';
import '@fontsource/special-elite/latin-400.css';
import './splash.css';

import { requestExpandedMode } from '@devvit/web/client';
import { ENDINGS, ENDING_NAME, type Ending } from '../shared/endings';
import { STAGE_LABEL, streakOn } from '../shared/progress';
import { DAY, epochFor, type Part2 } from '../shared/puzzle';
import { tryInit } from './net';
import { h } from './ui/dom';

/**
 * An ending's picture for the feed: the .jpg beside its clip, which week:publish
 * writes from the clip itself (a frame from its build beat), or the ending's
 * still until the clip is made.
 */
const pictureOf = (clip: string) => `clips/${clip.replace(/\.mp4$/i, '.jpg')}`;

/**
 * The day's three endings side by side, a teaser for part 2. Once the player has
 * finished, the ending they reached is marked and the other two dim. A picture
 * that won't load takes its card out; with none left, the row goes.
 */
function endingsRow(clips: Part2['clips'], reached: Ending | undefined) {
  if (!clips) return '';
  const cards = ENDINGS.filter((e) => clips[e]).map((e) => {
    const img = h('img', { src: pictureOf(clips[e]!), alt: '', decoding: 'async' });
    const mine = reached === e;
    const card = h(
      'figure',
      { class: `s-end${mine ? ' mine' : reached ? ' dim' : ''}` },
      img,
      h('figcaption', {}, mine ? `${ENDING_NAME[e]} · yours` : ENDING_NAME[e]),
    );
    img.addEventListener('error', () => {
      card.remove();
      if (!row.querySelector('.s-end')) row.remove();
    });
    return card;
  });
  if (!cards.length) return '';
  const row = h(
    'div',
    { class: 's-endings', role: 'img', 'aria-label': 'Three endings: England, German and Unhinged' },
    h('div', { class: 's-ends' }, ...cards),
    h('div', { class: 's-ends-note' }, reached ? 'Your ending, and two more to find.' : 'Three endings. The machine decides which.'),
  );
  return row;
}

async function show() {
  const root = document.getElementById('splash')!;
  const init = await tryInit();
  if (!init) {
    root.replaceChildren(h('div', { class: 's-brand' }, 'CODEBREAKER'), h('div', { class: 's-wait' }, "The intercept didn't come through. Try reopening the post."));
    return;
  }
  const { puzzle: p, day, mode, stats, chatter, progress } = init;
  const date = new Date(epochFor(mode) + day * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const done = progress.results[day];
  const plan = p.stages?.length ? ['crib', 'menu', 'run', 'turnover', 'cryptogram'].filter((s) => s === 'run' || p.stages!.includes(s as never)) : [];
  const n = chatter.length;

  const play = h('button', { class: 's-play' }, done ? (n ? 'Read the thread' : 'See your result') : 'Decode intercept');
  play.addEventListener('click', (e) => {
    try {
      requestExpandedMode(e, 'game');
    } catch {
      location.href = `index.html${location.search}`; // outside Reddit (local play)
    }
  });

  root.replaceChildren(
    h(
      'div',
      { class: 's-top' },
      h('div', { class: 's-brand' }, 'CODEBREAKER'),
      h('div', { class: 's-issue' }, `Intercept No. ${day + 1} · ${date}`),
    ),
    h('div', { class: 's-from' }, h('b', {}, p.operator.callSign), ` ${p.operator.habit}`),
    endingsRow(p.part2?.clips, done?.ending ?? undefined),
    plan.length ? h('div', { class: 's-plan' }, `Today: ${plan.map((s) => STAGE_LABEL[s as keyof typeof STAGE_LABEL]).join(' · ')}`) : '',
    h(
      'div',
      { class: 's-hut' },
      `${stats.breaks.toLocaleString('en-GB')} broke it today`,
      n ? ` · ${n} coded message${n === 1 ? '' : 's'} in the thread` : '',
    ),
    ...(!done ? chatter.slice(0, 2).map((c) => h('div', { class: 's-locked' }, h('b', {}, `u/${c.author}`), ` ${c.groups}`)) : []),
    h(
      'div',
      { class: 's-bottom' },
      play,
      h('div', { class: 's-streak' }, h('span', {}, 'Streak'), h('b', {}, String(streakOn(progress, day)))),
    ),
  );
}

void show();
