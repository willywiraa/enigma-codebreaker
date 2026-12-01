// How the day ends, in three beats: the tape has printed the word (in the
// game), then the ending's clip plays, then a card says what happened. The
// clips hold no text: the game draws every word, so nothing comes out garbled.
import { ENDING_OF, type Ending, type Route } from '../../shared/endings';
import { h } from './dom';

const HEADLINE: Record<Ending, string> = {
  england: 'England wins the day',
  german: 'Germany wins the day',
  unhinged: 'Nobody wins',
};

/** Longest a clip may hold the screen, in case it stalls. */
const MAX_CLIP_MS = 12_000;

export interface EndingShow {
  route: Route;
  /** What the tape printed (null when part 2 never arrived). */
  printed: string | null;
  line: string;
  /** Path under the bundled clips/ folder, if this ending has a video yet. */
  clip?: string;
  muted: boolean;
}

/** Plays the clip (if there is one), then the card; resolves when the player carries on. */
export function playEnding(show: EndingShow): Promise<void> {
  const ending = ENDING_OF[show.route];
  const ui = document.getElementById('ui')!;
  const overlay = h('div', { class: 'ending', role: 'dialog', 'aria-label': HEADLINE[ending] });
  ui.append(overlay);

  const card = () =>
    new Promise<void>((resolve) => {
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
  return new Promise<void>((resolve) => {
    const video = h('video', { playsinline: true, preload: 'auto', 'aria-label': HEADLINE[ending] });
    video.muted = show.muted;
    video.src = `clips/${show.clip}`;
    const film = h('div', { class: 'film' }, video, h('span', { class: 'skip' }, 'tap to skip'));
    overlay.append(film);
    let done = false;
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
