// The tutorial's guide: a spotlight on the one thing to touch, a ghost finger on
// it, and a tag of a few words, often with a little picture made of letter tiles
// in place of an explanation. Unlike the first-run coach it stays up until the
// tutorial moves it on, so a stray tap never loses the way.
//
// Two paces: a lesson (`teach`) says why, and waits for Next with the game held
// still; the player's turn (`show` with `later`) names the goal and lets them
// look and judge, and only brings the finger to the answer if they're stuck.
import { h } from './dom';

export interface GuideStep {
  /** What to touch. Left out (or hidden), the tag is a caption at the top. */
  target?: HTMLElement | null;
  /** A few words. */
  say: string;
  /** A picture made of letter tiles (see `tiles`), shown before the words. */
  pic?: string;
  /** tap: the finger taps · roll: it rolls a thumbwheel · none: no finger (a caption, or just look). */
  gesture?: 'tap' | 'roll' | 'none';
  /** Darken everything but the target (default true when there is a target). */
  dim?: boolean;
}

/** The player's turn: if they haven't moved on after `after` ms, the guide shows `step()` (the answer). Null: nothing to show. */
export interface Later {
  after: number;
  step: () => GuideStep | null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Letter tiles for a guide picture: `tiles('DQX')`, or `tiles('Q', 'bad')` for a wrong letter. */
export const tiles = (letters: string, cls = '') => [...letters].map((L) => `<b class="gt ${cls}">${esc(L)}</b>`).join('');
/** One letter over another, as on the crib rule: `stack('A', 'A')` is a letter sitting on its twin. */
export const stack = (top: string, bottom: string, cls = '') => `<span class="gstack">${tiles(top, cls)}${tiles(bottom, cls)}</span>`;
/** An arrow between two parts of a picture. */
export const ARROW = '<i class="ga">→</i>';
/** A link between two letters (a menu column, a loop). */
export const LINK = '<i class="ga">–</i>';
/** Two letters a cable swaps. */
export const SWAP = '<i class="ga">⇄</i>';
/** A cross (wrong) or a tick (right), drawn after a picture. */
export const NO = '<i class="gx no">✕</i>';
export const YES = '<i class="gx yes">✓</i>';

export class Guide {
  private spot = h('div', { class: 'guide-spot', 'aria-hidden': 'true' });
  private finger = h('div', { class: 'coach-finger guide-finger', 'aria-hidden': 'true' }, h('i'));
  private tag = h('div', { class: 'guide-tag', role: 'status', 'aria-live': 'polite' });
  /** Under a lesson: holds the game still, and a tap on it is Next. Leaves the steps bar (Skip, restart) free. */
  private block = h('div', { class: 'guide-block' });
  private step: GuideStep | null = null;
  private raf = 0;
  private laterTimer = 0;
  /** Ends the lesson that is up (it resolves), when anything else replaces it. */
  private endLesson: (() => void) | null = null;

  constructor(private ui: HTMLElement = document.getElementById('ui')!) {
    this.hideAll();
    this.ui.append(this.block, this.spot, this.finger, this.tag);
  }

  /**
   * Points at the next thing to do; replaces whatever was up. With `later`, the
   * answer follows after a while if nothing has replaced this step by then.
   */
  show(step: GuideStep, later?: Later) {
    this.endLesson?.();
    clearTimeout(this.laterTimer);
    if (later)
      this.laterTimer = window.setTimeout(() => {
        const next = later.step();
        if (next) this.show(next);
      }, later.after);
    this.step = step;
    this.tag.classList.remove('teach');
    this.tag.innerHTML = `${step.pic ? `<span class="gp">${step.pic}</span>` : ''}<span class="gs">${esc(step.say)}</span>`;
    this.tag.style.display = '';
    this.tag.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
    this.finger.className = `coach-finger guide-finger ${step.gesture === 'roll' ? 'roll' : ''}`;
    cancelAnimationFrame(this.raf);
    const follow = () => {
      this.place();
      this.raf = requestAnimationFrame(follow);
    };
    follow();
  }

  /**
   * A lesson: why, in a picture and a few words, on what it is about. The game
   * waits behind it until the player taps Next (or anywhere, or presses Enter).
   */
  teach(step: GuideStep): Promise<void> {
    this.show({ gesture: 'none', ...step });
    this.tag.classList.add('teach');
    const next = h('button', { class: 'gnext' }, 'Next');
    this.tag.append(next);
    this.block.style.display = '';
    return new Promise<void>((resolve) => {
      const from = performance.now();
      const end = () => {
        this.endLesson = null;
        this.block.style.display = 'none';
        next.remove();
        this.tag.classList.remove('teach');
        removeEventListener('keydown', key, true);
        resolve();
      };
      const go = (e: Event) => {
        e.stopPropagation();
        if (performance.now() - from < 450) return; // not the tap that brought it up
        end();
        this.clear(); // read: it goes, and whatever comes next takes its place
      };
      const key = (e: KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        go(e);
      };
      next.addEventListener('click', go);
      this.block.onclick = go;
      addEventListener('keydown', key, true);
      this.endLesson = end;
    });
  }

  /** Takes the guide down. */
  clear() {
    this.endLesson?.();
    clearTimeout(this.laterTimer);
    this.step = null;
    cancelAnimationFrame(this.raf);
    this.hideAll();
  }

  private hideAll() {
    for (const el of [this.block, this.spot, this.finger, this.tag]) el.style.display = 'none';
  }

  /** Follows the target as the camera flies and panels slide. */
  private place() {
    const s = this.step;
    if (!s) return;
    const t = s.target;
    const r = t && t.isConnected ? t.getBoundingClientRect() : null;
    const visible = !!r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
    if (!visible) {
      this.spot.style.display = 'none';
      this.finger.style.display = 'none';
      // a caption: top centre, under the steps bar
      this.tag.classList.add('caption');
      this.tag.style.left = `${Math.max(10, (innerWidth - this.tag.offsetWidth) / 2)}px`;
      this.tag.style.top = '44px';
      this.tag.style.bottom = '';
      return;
    }
    this.tag.classList.remove('caption');
    const pad = 6;
    const dim = s.dim ?? true;
    this.spot.style.display = '';
    this.spot.classList.toggle('dim', dim);
    Object.assign(this.spot.style, {
      left: `${r.left - pad}px`,
      top: `${r.top - pad}px`,
      width: `${r.width + pad * 2}px`,
      height: `${r.height + pad * 2}px`,
    });
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    this.finger.style.display = s.gesture === 'none' ? 'none' : '';
    this.finger.style.left = `${x}px`;
    this.finger.style.top = `${y}px`;
    // the tag above the target, so it never hides what comes next; below it if there is no room
    const w = this.tag.offsetWidth;
    const th = this.tag.offsetHeight;
    const below = r.top - th - 26 < 40;
    this.tag.style.left = `${Math.max(10, Math.min(innerWidth - w - 10, x - w / 2))}px`;
    this.tag.style.top = below ? `${Math.min(innerHeight - th - 10, r.bottom + 26)}px` : `${r.top - th - 26}px`;
    this.tag.style.bottom = '';
  }
}
