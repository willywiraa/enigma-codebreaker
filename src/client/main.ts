import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/latin-600.css';
import '@fontsource/special-elite/latin-400.css';
import './style.css';

import { DAY, dayIndex, epochFor, puzzleForDay, RUN, type Mode, type Puzzle } from '../shared/puzzle';
import { soundState, tryAutoplay, unlockOnGesture } from './audio';
import { Game, type Social } from './game';
import { api, ClosedError, tryInit } from './net';
import { isTutored, takeRestart, takeTutorialRequest } from './settings';
import { playedAny, replaceProgress, useProgressKey, useRemoteProgress } from './storage';
import { EnigmaMachine } from './scene/machine';
import { SHOTS, Stage } from './scene/stage';

/** True in the Reddit build (`vite build --mode devvit`). */
const ON_REDDIT = import.meta.env.MODE === 'devvit';

interface Today {
  mode: Mode;
  day: number;
  puzzle: Puzzle;
  social: Social | null;
}

/** On Reddit (or with `npm run dev:api` running): today's intercept and progress come from the server. */
async function fromServer(): Promise<Today | null> {
  const init = await tryInit();
  if (!init) return null;
  useRemoteProgress(init.progress, (r) => {
    api
      .result(r)
      .then((res) => replaceProgress(res.progress))
      .catch((err) => console.warn('Could not save the result:', err));
  });
  return {
    mode: init.mode,
    day: init.day,
    puzzle: init.puzzle,
    social: { username: init.username, stats: init.stats, chatter: init.chatter, coded: api.coded, sharePreview: api.sharePreview, share: api.share },
  };
}

/** Plain local play: the bundled intercepts. Compiled out of the Reddit build, so it never ships them. */
async function fromBundle(params: URLSearchParams): Promise<Today> {
  if (ON_REDDIT) throw new Error('The game server is not answering.');
  // Week mode, as on Reddit (DEFAULT_MODE in src/server/api.ts). ?mode=classic
  // plays the original intercepts, with their own start date and saved progress.
  const mode: Mode = params.get('mode') === 'classic' ? 'classic' : 'week';
  if (mode === 'week') useProgressKey(`cb.progress.week.${RUN}`);
  const set = (mode === 'week' ? (await import('../shared/week.json')).default : (await import('../shared/puzzles.json')).default) as Puzzle[];
  // ?day=N previews another intercept while developing
  const q = Number(params.get('day') ?? NaN);
  const day = Number.isFinite(q) ? Math.max(0, Math.floor(q) - 1) : dayIndex(Date.now(), epochFor(mode));
  return { mode, day, puzzle: puzzleForDay(set, day), social: null };
}

async function boot() {
  // canvas textures need the fonts in place before they are drawn
  await Promise.race([
    Promise.all([
      document.fonts.load('600 64px Oswald'),
      document.fonts.load('500 64px Oswald'),
      document.fonts.load('40px "Special Elite"'),
    ]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);

  let today: Today;
  const params = new URLSearchParams(location.search);
  // play-testing a chosen intercept (?day=N, ?mode=…) skips `npm run dev:api`, which only serves today's
  const pinned = !ON_REDDIT && (params.has('day') || params.has('mode'));
  try {
    today = (pinned ? null : await fromServer()) ?? (await fromBundle(params));
  } catch (err) {
    document.querySelector('#boot span')!.textContent =
      err instanceof ClosedError ? err.message : `The intercept didn't come through. ${(err as Error).message} Try reopening the post.`;
    return;
  }
  const { mode, day, social } = today;
  const date = new Date(epochFor(mode) + day * DAY);
  const dateLabel = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  // Training: a first-time player starts with the tutorial intercept (Skip leaves it
  // for good), and "?" on the home screen asks for it again. ?tutorial opens it too.
  const tutorial = mode === 'week' && (takeTutorialRequest() || params.has('tutorial') || (!isTutored() && !playedAny()));
  const puzzle = tutorial ? ((await import('../shared/tutorial.json')).default as unknown as Puzzle) : today.puzzle;

  // sound: from the first tap or key, or straight away where the browser allows it
  unlockOnGesture();
  void tryAutoplay();
  const stage = new Stage(document.getElementById('stage')!);
  const machine = new EnigmaMachine(
    tutorial ? { no: 'TRAINING', date: '', op: puzzle.operator.callSign } : { no: '', date: dateLabel.toUpperCase(), op: puzzle.operator.callSign },
  );
  stage.scene.add(machine.group);
  const game = new Game(stage, machine, puzzle, day, tutorial ? 'Training' : dateLabel, mode, tutorial ? null : social, tutorial);
  if (import.meta.env.DEV) Object.assign(window, { stage, machine, game, SHOTS, soundState });
  if (takeRestart()) game.quickStart(); // the restart button: straight back into the intercept

  requestAnimationFrame(() => document.getElementById('boot')!.classList.add('gone'));
}

void boot();
