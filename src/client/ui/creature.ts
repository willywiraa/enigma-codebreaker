// Part 2's visitor (docs/gameplay.md, "Visitors"): once the lamps have lit the
// message key, a seagull, a cat or a pigeon comes down onto the machine and
// gets up to something. A tap in time shoos it off; otherwise its mischief sticks:
// - rotors: it settles on the cover for good, and the thumbwheels won't turn;
// - keys: it walks the length of the keys, and every key it treads on steps the rotors;
// - steal: it flies off with a key the message needs;
// - cable: it flies off with a plug cable.
// The creature itself is 3D, in the scene (scene/creature.ts); this is what the
// player touches: a tap area over it and a "Shoo!" tag with a burning fuse.
import type { Creature, Mischief } from '../../shared/creatures';
import { sfx } from '../audio';
import type { CreatureActor, Mood } from '../scene/creature';
import { h } from './dom';

/** How long the player has to shoo it off, in ms (a walk along the keys: as long as the walk). */
export const SHOO_MS = 4000;

const CRY: Record<Creature, () => void> = { seagull: () => sfx.squawk(), cat: () => sfx.mew(), pigeon: () => sfx.coo() };

/** What the visit does to the machine: the game's side of it. */
export interface Harm {
  /** Its feet are on the machine (the rotors: they jam). */
  touched?(): void;
  /** keys: the walk along them, which resolves true at the far end, and how long it takes, in ms. */
  walk?: { ms: number; go(actor: CreatureActor): Promise<boolean> };
  /** steal, cable: too late, it takes hold of what it came for (it carries it off). */
  take?(actor: CreatureActor): Promise<void>;
}

export class CreatureVisit {
  readonly el: HTMLButtonElement;
  /** Resolves when its feet touch the machine (never, if it doesn't come). */
  readonly landed: Promise<void>;
  /** Resolves true when it's shooed off in time (or never came), false when its mischief sticks. */
  readonly outcome: Promise<boolean>;
  private fuse = h('i', { style: `animation-duration: ${SHOO_MS}ms` });
  private tag = h('span', { class: 'cr-tag' }, 'Shoo!', this.fuse);
  private state: 'coming' | 'landing' | 'shooable' | 'settled' | 'gone' = 'coming';
  /** Print has been pressed: whatever it's up to happens now. */
  private printed = false;
  private actor: CreatureActor | null = null;
  private raf = 0;
  private timer = 0;
  private done!: (shooed: boolean) => void;
  private touched!: () => void;

  constructor(
    private kind: Creature,
    private mischief: Mischief,
    actor: Promise<CreatureActor>,
    ui: HTMLElement,
    private harm: Harm,
  ) {
    this.el = h('button', { class: `creature ${kind}`, type: 'button', 'aria-label': `Shoo the ${kind}` });
    this.landed = new Promise((resolve) => (this.touched = resolve));
    this.outcome = new Promise((resolve) => (this.done = resolve));
    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); // never a drag on the thumbwheel, or a press on the key, underneath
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
      // its models didn't load: no visitor today, and nothing harmed
      () => this.remove(),
    );
  }

  /** Down onto the machine; then the player has until the fuse burns down to tap it off. */
  private async land() {
    // Print came before it showed: only the rotors' visitor still comes (they're locked for the print anyway)
    if (this.printed && this.mischief !== 'rotors') return this.remove();
    this.state = 'landing';
    sfx.flap();
    const mood: Mood = this.mischief === 'steal' || this.mischief === 'cable' ? 'peck' : 'restless';
    await this.actor!.land(() => {
      this.touched();
      this.harm.touched?.();
    }, mood);
    if (this.isGone()) return; // taken away meanwhile
    CRY[this.kind]();
    if (this.printed) {
      // Print came while it was coming down: the rotors' visitor settles (they're locked for the
      // print anyway); any other is too late to do harm mid-print, and goes as it came
      if (this.mischief === 'rotors') return void this.tooLate();
      this.end(true);
      return void this.go();
    }
    this.state = 'shooable';
    this.el.classList.add('shooable');
    this.fuse.style.animationDuration = `${this.harm.walk?.ms ?? SHOO_MS}ms`;
    this.el.append(this.tag);
    this.el.focus({ preventScroll: true });
    if (this.harm.walk)
      void this.harm.walk.go(this.actor!).then((there) => {
        if (there) void this.tooLate();
      });
    else this.timer = window.setTimeout(() => void this.tooLate(), SHOO_MS);
  }

  /** Print: what it's up to happens now (one still on its way does no harm). */
  print() {
    this.printed = true;
    if (this.state === 'shooable') void this.tooLate();
  }

  private tap() {
    if (this.state === 'shooable') void this.shoo();
    else if (this.state === 'settled' && this.actor) {
      CRY[this.kind]();
      this.actor.shrug();
    }
  }

  private async shoo() {
    this.end(true);
    sfx.flap();
    CRY[this.kind]();
    await this.go();
  }

  /** Too late: the rotors' visitor settles for good; the others take what they came for and go. */
  private async tooLate() {
    if (this.state !== 'shooable' && this.state !== 'landing') return;
    if (this.mischief === 'rotors') {
      clearTimeout(this.timer);
      this.state = 'settled';
      this.tag.remove();
      this.el.classList.remove('shooable');
      this.el.classList.add('settled');
      this.el.setAttribute('aria-label', `The ${this.kind} won't budge`);
      this.actor?.settle();
      this.done(false);
      return;
    }
    this.end(false);
    if (this.actor && this.harm.take) await this.harm.take(this.actor);
    sfx.flap();
    await this.go();
  }

  /** Off the machine, and the tap area with it. */
  private async go() {
    const a = this.actor;
    this.actor = null;
    await a?.leave();
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  remove() {
    this.end(true);
    this.actor?.dispose();
    this.actor = null;
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  /** (A method, so a check after an await reads the state as it is then.) */
  private isGone() {
    return this.state === 'gone';
  }

  private end(shooed: boolean) {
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
