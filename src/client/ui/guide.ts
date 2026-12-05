// The tutorial's guide: a spotlight on the one thing to touch, a ghost finger on
// it, and a tag of a few words, often with a little picture made of letter tiles
// in place of an explanation. Unlike the first-run coach it stays up until the
// tutorial moves it on, so a stray tap never loses the way.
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

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Letter tiles for a guide picture: `tiles('DQX')`, or `tiles('Q', 'bad')` for a wrong letter. */
export const tiles = (letters: string, cls = '') => [...letters].map((L) => `<b class="gt ${cls}">${esc(L)}</b>`).join('');
/** One letter over another, as on the crib rule: `stack('A', 'A')` is a letter sitting on its twin. */
export const stack = (top: string, bottom: string, cls = '') => `<span class="gstack">${tiles(top, cls)}${tiles(bottom, cls)}</span>`;
/** An arrow between two parts of a picture. */
export const ARROW = '<i class="ga">→</i>';
/** A cross (wrong) or a tick (right), drawn after a picture. */
export const NO = '<i class="gx no">✕</i>';
export const YES = '<i class="gx yes">✓</i>';

export class Guide {
  private spot = h('div', { class: 'guide-spot', 'aria-hidden': 'true' });
  private finger = h('div', { class: 'coach-finger guide-finger', 'aria-hidden': 'true' }, h('i'));
  private tag = h('div', { class: 'guide-tag', role: 'status', 'aria-live': 'polite' });
  private step: GuideStep | null = null;
  private raf = 0;

  constructor(private ui: HTMLElement = document.getElementById('ui')!) {
    this.hideAll();
    this.ui.append(this.spot, this.finger, this.tag);
  }

  /** Points at the next thing to do; replaces whatever was up. */
  show(step: GuideStep) {
    this.step = step;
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

  /** Takes the guide down. */
  clear() {
    this.step = null;
    cancelAnimationFrame(this.raf);
    this.hideAll();
  }

  private hideAll() {
    for (const el of [this.spot, this.finger, this.tag]) el.style.display = 'none';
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
