// A creature day's visitor (docs/gameplay.md, "Creature days"): once the lamps
// have lit part 2's key, a seagull or a cat lands on the rotors. A tap in time
// shoos it off; otherwise it settles there, and the thumbwheels won't turn, so
// the print can only be what the rotors give where it sat: the unhinged word.
// The creature itself is 3D, in the scene (scene/creature.ts); this is what the
// player touches: a tap area over it and a "Shoo!" tag with a burning fuse.
import type { Creature } from '../../shared/puzzle';
import { sfx } from '../audio';
import type { CreatureActor } from '../scene/creature';
import { h } from './dom';

/** How long the player has to shoo it off, in ms. */
export const SHOO_MS = 4000;

const CRY: Record<Creature, () => void> = { seagull: () => sfx.squawk(), cat: () => sfx.mew() };

export class CreatureVisit {
  readonly el: HTMLButtonElement;
  /** Resolves when its feet touch the rotors (never, if it doesn't come). */
  readonly landed: Promise<void>;
  /** Resolves true when it's shooed off in time (or never came), false when it settles on the rotors. */
  readonly outcome: Promise<boolean>;
  private tag = h('span', { class: 'cr-tag' }, 'Shoo!', h('i', { style: `animation-duration: ${SHOO_MS}ms` }));
  private state: 'coming' | 'landing' | 'shooable' | 'settled' | 'gone' = 'coming';
  private actor: CreatureActor | null = null;
  private raf = 0;
  private timer = 0;
  private done!: (shooed: boolean) => void;
  private touched!: () => void;

  constructor(
    private kind: Creature,
    actor: Promise<CreatureActor>,
    ui: HTMLElement,
  ) {
    this.el = h('button', { class: `creature ${kind}`, type: 'button', 'aria-label': `Shoo the ${kind}` });
    this.landed = new Promise((resolve) => (this.touched = resolve));
    this.outcome = new Promise((resolve) => (this.done = resolve));
    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); // never a drag on the thumbwheel underneath
      this.tap();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      this.tap();
    });
    ui.append(this.el);
    const follow = () => {
      this.place();
      this.raf = requestAnimationFrame(follow);
    };
    follow();
    actor.then(
      (a) => {
        if (this.state === 'gone') return a.dispose();
        this.actor = a;
        void this.land();
      },
      // its models didn't load: no creature today, and nothing jammed
      () => this.leave(true),
    );
  }

  /** Down onto the rotors; then the player has SHOO_MS to tap it off. */
  private async land() {
    const settledFirst = this.state === 'settled'; // Print came while it was still on its way
    this.state = settledFirst ? 'settled' : 'landing';
    sfx.flap();
    await this.actor!.land(() => this.touched());
    CRY[this.kind]();
    if (this.state !== 'landing') {
      if (this.state === 'settled') this.actor!.settle();
      return;
    }
    this.state = 'shooable';
    this.el.classList.add('shooable');
    this.el.append(this.tag);
    this.el.focus({ preventScroll: true });
    this.timer = window.setTimeout(() => this.settle(), SHOO_MS);
  }

  private tap() {
    if (this.state === 'shooable') void this.shoo();
    else if (this.state === 'settled' && this.actor) {
      CRY[this.kind]();
      this.actor.shrug();
    }
  }

  private async shoo() {
    clearTimeout(this.timer);
    this.leave(true);
    sfx.flap();
    CRY[this.kind]();
    await this.actor?.shoo();
    this.actor = null;
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  /** Too late (or Print came first): it settles on the rotors for good. */
  settle() {
    if (this.state === 'gone' || this.state === 'settled') return;
    clearTimeout(this.timer);
    const landed = this.state === 'shooable';
    this.state = 'settled';
    this.tag.remove();
    this.el.classList.remove('shooable');
    this.el.classList.add('settled');
    this.el.setAttribute('aria-label', `The ${this.kind} won't budge`);
    if (landed) this.actor?.settle();
    this.done(false);
  }

  remove() {
    this.leave(true);
    this.actor?.dispose();
    this.actor = null;
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  private leave(shooed: boolean) {
    if (this.state === 'gone') return;
    clearTimeout(this.timer);
    this.state = 'gone';
    this.tag.remove();
    this.el.classList.remove('shooable');
    this.el.disabled = true;
    this.done(shooed);
  }

  /** The tap area over the creature as it moves, a little larger than it, for a thumb. */
  private place() {
    const b = this.actor?.screenBox();
    if (!b) {
      this.el.style.display = 'none';
      return;
    }
    this.el.style.display = '';
    const pad = 14;
    this.el.style.width = `${b.width + pad * 2}px`;
    this.el.style.height = `${b.height + pad * 2}px`;
    this.el.style.transform = `translate(${b.left - pad}px, ${b.top - pad}px)`;
    // the tag just over its head
    this.tag.style.left = `${b.head.x - b.left + pad}px`;
    this.tag.style.top = `${b.head.y - b.top + pad}px`;
  }
}
