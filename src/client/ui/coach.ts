// First-run coaching: a ghost fingertip over the thing to touch, with one line
// of caption. It goes away on the player's next touch.
import { h } from './dom';

let current: (() => void) | null = null;

export function coach(target: HTMLElement | null | undefined, text: string, gesture: 'tap' | 'drag' = 'tap') {
  current?.();
  if (!target) return () => {};
  const ui = document.getElementById('ui')!;
  const finger = h('div', { class: `coach-finger ${gesture}` }, h('i'));
  const bubble = h('div', { class: 'coach-bubble' }, text);
  ui.append(finger, bubble);

  const place = () => {
    const r = target.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    finger.style.left = `${x}px`;
    finger.style.top = `${y}px`;
    // above the target, so it never hides what comes next; below only if there is no room
    const below = r.top - bubble.offsetHeight - 40 < 10;
    const w = bubble.offsetWidth;
    bubble.style.left = `${Math.max(10, Math.min(innerWidth - w - 10, x - w / 2))}px`;
    bubble.style.top = below ? `${r.bottom + 30}px` : '';
    bubble.style.bottom = below ? '' : `${innerHeight - r.top + 30}px`;
  };
  // the target can move (the sheet scrolls, the camera flies), so follow it
  let raf = 0;
  const follow = () => {
    place();
    raf = requestAnimationFrame(follow);
  };
  follow();

  let armed = false;
  const t = setTimeout(() => (armed = true), 400);
  const onDown = () => armed && done();
  addEventListener('pointerdown', onDown, true);

  const done = () => {
    clearTimeout(t);
    cancelAnimationFrame(raf);
    removeEventListener('pointerdown', onDown, true);
    finger.remove();
    bubble.remove();
    if (current === done) current = null;
  };
  current = done;
  return done;
}

/** Takes down the coach, if one is up. */
export function dismissCoach() {
  current?.();
}
