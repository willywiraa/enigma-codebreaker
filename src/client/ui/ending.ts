// How the day ends, in three beats: the tape has printed the word (in the
// game), then the ending's clip plays, then a card says what happened. The
// clips hold no text: the game draws every word, so nothing comes out garbled,
// including the two captions typed over each clip (the setup, then the
// punchline). Until an ending's clip is made, its still stands in, the camera
// slowly closing in on it, with the same captions.
//
// The music: the intercept's fades out as the clip starts, so the clip's own
// sound has the room, and the ending's comes in after it, under the card. A still
// has no sound of its own, so the ending's music comes in under it.
import type { Captions } from '../../shared/puzzle';
import { music } from '../audio';
import { ENDING_OF, type Ending, type Route } from '../../shared/endings';
import { h } from './dom';

/**
 * The card's headline: whether the warning landed, never which country won, so
 * it takes no side. The German one also heads the gibberish and lost cards.
 */
const HEADLINE: Record<Ending, string> = {
  england: 'The warning got through',
  german: 'Not this time',
  unhinged: 'Nobody saw that coming',
};

/** Longest a clip may hold the screen, in case it stalls. */
const MAX_CLIP_MS = 12_000;
/** How long a still holds the screen, once it has loaded. */
const STILL_MS = 5_000;
const isStill = (path: string) => /\.(jpe?g|png|webp)$/i.test(path);

export interface EndingShow {
  route: Route;
  /** What the tape printed (null when part 2 never arrived). */
  printed: string | null;
  line: string;
  /** Path under the bundled clips/ folder: the ending's video, or its still until the video is made. */
  clip?: string;
  /** Written over the clip: the setup over its first half, the punchline over its second. */
  captions?: Captions;
  muted: boolean;
}

/** When each caption shows, as parts of the clip: the setup over the first half, the punchline over the second. */
const CAPTION_AT: [number, number][] = [
  [0.04, 0.48],
  [0.52, 1.01],
];

/**
 * Puts the captions on a film and returns what moves them on: given how far
 * through the clip it is (0 to 1), it shows the caption for that moment. They
 * sit in the same spot, so one takes over from the other.
 */
function captionsOn(film: HTMLElement, captions: Captions | undefined): (at: number) => void {
  if (!captions?.length) return () => {};
  const lines = captions.map((text, i) => h('p', { class: `cap cap-${i + 1}` }, text));
  film.append(h('div', { class: 'caps', 'aria-live': 'polite' }, ...lines));
  return (at) => lines.forEach((l, i) => l.classList.toggle('on', at >= CAPTION_AT[i]![0] && at < CAPTION_AT[i]![1]));
}

/** Plays the clip (if there is one), then the card; resolves when the player carries on. */
export function playEnding(show: EndingShow): Promise<void> {
  const ending = ENDING_OF[show.route];
  const ui = document.getElementById('ui')!;
  const overlay = h('div', { class: 'ending', role: 'dialog', 'aria-label': HEADLINE[ending] });
  ui.append(overlay);

  const card = () =>
    new Promise<void>((resolve) => {
      music('ending');
      const go = h('button', { class: 'btn' }, 'Continue');
      go.addEventListener('click', () => {
        overlay.remove();
        resolve();
      });
      overlay.replaceChildren(
        h(
          'div',
          { class: `card ${ending}` },
          h('div', { class: 'k' }, show.printed === null ? 'Part 2 never arrived' : 'The tape printed'),
          show.printed === null ? null : h('div', { class: 'word' }, show.printed),
          h('h2', {}, HEADLINE[ending]),
          h('p', {}, show.line),
          h('div', { class: 'actions' }, go),
        ),
      );
      go.focus();
    });

  if (!show.clip) return card();
  if (isStill(show.clip)) {
    music('ending');
    return still(overlay, show.clip, HEADLINE[ending], show.captions).then(card);
  }
  music(null);
  return new Promise<void>((resolve) => {
    const video = h('video', { playsinline: true, preload: 'auto', 'aria-label': HEADLINE[ending] });
    video.muted = show.muted;
    video.src = `clips/${show.clip}`;
    const film = h('div', { class: 'film' }, video, h('span', { class: 'skip' }, 'tap to skip'));
    overlay.append(film);
    const caption = captionsOn(film, show.captions);
    let done = false;
    // the captions follow the clip itself, so a slow start or a stall keeps them in step
    const follow = () => {
      if (done) return;
      if (video.duration) caption(video.currentTime / video.duration);
      requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
    const next = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.pause();
      void card().then(resolve);
    };
    const timer = setTimeout(next, MAX_CLIP_MS);
    video.addEventListener('ended', next);
    video.addEventListener('error', next); // a missing or unplayable clip just skips to the card
    film.addEventListener('click', next);
    video.play().catch(() => {
      // sound needs a recent tap on some browsers: fall back to a silent clip
      video.muted = true;
      video.play().catch(next);
    });
  });
}

/**
 * An ending's still, standing in for its clip until the clip is made: it fades
 * up once loaded and the camera slowly closes in, for STILL_MS (a tap skips).
 * One that never loads goes on to the card.
 */
function still(overlay: HTMLElement, path: string, label: string, captions?: Captions): Promise<void> {
  return new Promise((resolve) => {
    const img = h('img', { alt: label, decoding: 'async' });
    const film = h('div', { class: 'film still' }, img, h('span', { class: 'skip' }, 'tap to skip'));
    overlay.append(film);
    const caption = captionsOn(film, captions);
    let done = false;
    const next = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    // no longer than a clip may take, in case it never loads
    let timer = setTimeout(next, MAX_CLIP_MS);
    img.addEventListener(
      'load',
      () => {
        if (done) return;
        film.classList.add('on');
        clearTimeout(timer);
        timer = setTimeout(next, STILL_MS);
        const from = performance.now();
        const follow = (now: number) => {
          if (done) return;
          caption((now - from) / STILL_MS);
          requestAnimationFrame(follow);
        };
        requestAnimationFrame(follow);
      },
      { once: true },
    );
    img.addEventListener('error', next);
    film.addEventListener('click', next);
    img.src = `clips/${path}`;
  });
}
