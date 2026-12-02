// Working the machine by hand while it's being inspected: type (or press its
// keys) and it behaves like the real thing. The key goes down, the right-hand
// rotor clicks on, the lamp for the enciphered letter lights for as long as the
// key is held. Thumbwheels set the rotors. A slip under the machine logs what
// went in and what lit up.
import type * as THREE from 'three';
import { Enigma, chr, type EnigmaKey, type KeyStroke } from '../../shared/enigma';
import { sfx, unlockAudio } from '../audio';
import type { EnigmaMachine, Part } from '../scene/machine';
import type { Grip, Stage } from '../scene/stage';
import { h } from './dom';

/** The wheels in the machine (positions and cables are read off the machine itself). */
export type Wheels = Pick<EnigmaKey, 'rotors' | 'rings'>;

/** A quick tap still shows its lamp this long, so the eye can catch it. */
const MIN_LIT = 0.14;
/** Pointer travel per thumbwheel notch, in CSS px. */
const NOTCH_PX = 16;
const KEEP = 48;

interface Held {
  input: string;
  output: string;
  t0: number;
  code: string | null; // the physical key holding it down, if it came from the keyboard
}

export class Operator {
  readonly el: HTMLElement;
  private caption: HTMLElement;
  private pairs: HTMLElement;
  private windows: HTMLElement[];
  private wheels: Wheels | null = null;
  private positions: [number, number, number] = [0, 0, 0];
  private held: Held | null = null;
  private hovered: Part | null = null;
  private log: { input: string; output: string }[] = [];
  private typed = 0;
  private wheelAcc = 0;
  private wheelAt = 0;
  /** First time the player works the machine in this inspection. */
  onFirstUse: (() => void) | null = null;
  /** After every key press and thumbwheel notch: the windows now, and the keys typed since the windows were last turned. */
  onWork: ((windows: [number, number, number], typed: string) => void) | null = null;
  private sinceTurn = '';

  constructor(
    private machine: EnigmaMachine,
    private stage: Stage,
  ) {
    this.windows = [0, 1, 2].map(() => h('span', {}, 'A'));
    this.caption = h('div', { class: 'op-caption' });
    this.pairs = h('div', { class: 'op-pairs' });
    // part 2: an arrow above and below each window turns that rotor (quicker than a thumbwheel on a phone)
    const columns = this.windows.map((w, i) => h('div', { class: 'op-col' }, this.stepper(i, 1), w, this.stepper(i, -1)));
    this.el = h(
      'div',
      { class: 'op fade hidden', 'aria-hidden': 'true' },
      this.caption,
      h(
        'div',
        { class: 'op-strip' },
        h('div', { class: 'op-win', title: 'Rotor windows' }, ...columns),
        h('div', { class: 'op-legend' }, h('span', {}, 'Key'), h('span', {}, 'Lamp')),
        this.pairs,
      ),
    );
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => {
      if (this.held && this.held.code === e.code) this.release(this.held);
    });
    window.addEventListener('blur', () => this.release(this.held));
    stage.onFrame(() => {
      // a finger on the machine keeps the camera from drifting off it
      if (this.active && (this.held || this.hovered)) stage.holdStill();
    });
  }

  get active() {
    return this.wheels !== null;
  }

  /** The letters showing in the rotor windows. */
  get setting(): [number, number, number] {
    return [...this.positions];
  }

  /** Lets the player work the machine with these wheels in it. */
  enable(wheels: Wheels, caption: string, opts: { windows?: boolean } = {}) {
    this.release(this.held);
    this.wheels = wheels;
    this.positions = this.machine.rotorPositions();
    this.sinceTurn = '';
    // part 2: the rotor windows (and their arrows) stay in view before the first key
    this.el.classList.toggle('always', !!opts.windows);
    this.el.setAttribute('aria-hidden', 'false');
    this.caption.innerHTML = caption;
    this.log = [];
    this.typed = 0;
    this.pairs.replaceChildren();
    this.el.classList.remove('typed', 'hidden');
    this.showWindows();
  }

  disable() {
    this.release(this.held);
    this.wheels = null;
    this.hovered = null;
    this.machine.hover(null);
    this.el.classList.add('hidden');
    this.el.setAttribute('aria-hidden', 'true');
  }

  /** An arrow by rotor i's window: a tap turns it one notch, holding keeps it turning. */
  private stepper(i: number, by: 1 | -1) {
    const b = h('button', { class: `op-step ${by > 0 ? 'up' : 'down'}`, 'aria-label': `Rotor ${i + 1} ${by > 0 ? 'forward' : 'back'}` });
    let timer = 0;
    const stop = () => {
      clearTimeout(timer);
      timer = 0;
    };
    const go = (delay: number) => {
      if (!this.active) return stop();
      this.turn(i, by);
      timer = window.setTimeout(() => go(85), delay);
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        b.setPointerCapture(e.pointerId); // keep the hold even if the finger slides off the arrow
      } catch {
        /* a pointer the browser doesn't track: the hold still works, it just ends on leaving */
      }
      stop();
      go(380);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(t, stop);
    // keyboard: Enter or Space on a focused arrow turns one notch
    b.addEventListener('click', (e) => {
      if (e.detail === 0 && this.active) this.turn(i, by);
    });
    return b;
  }

  // ------------------------------------------------------------- pointer
  /** The mouse moved over the scene: mark the key or thumbwheel under it. */
  hover(ray: THREE.Raycaster | null): Part | null {
    const part = this.active && ray ? this.machine.partFromRay(ray) : null;
    this.hovered = part;
    this.machine.hover(part);
    return part;
  }

  /** A press on the machine: a key goes down until it's let go; a thumbwheel rolls with the drag. */
  grab(ray: THREE.Raycaster): Grip | null {
    if (!this.active) return null;
    const part = this.machine.partFromRay(ray);
    if (!part) return null;
    if ('key' in part) {
      const held = this.press(part.key, null);
      return { release: () => this.release(held) };
    }
    // roll the thumbwheel with the finger: up turns the window on, down turns it back; a tap clicks it on one
    let notches = 0;
    let moved = false;
    return {
      move: (_dx, dy) => {
        if (!this.active) return;
        if (Math.abs(dy) > 6) moved = true;
        const want = Math.trunc(-dy / NOTCH_PX);
        for (; notches < want; notches++) this.turn(part.rotor, 1);
        for (; notches > want; notches--) this.turn(part.rotor, -1);
      },
      release: () => {
        if (this.active && !moved) this.turn(part.rotor, 1);
      },
    };
  }

  /** Mouse wheel over a thumbwheel turns it (and doesn't zoom). */
  wheel(ray: THREE.Raycaster, e: WheelEvent): boolean {
    if (!this.active) return false;
    const part = this.machine.partFromRay(ray);
    if (!part || !('rotor' in part)) return false;
    const now = performance.now();
    if (now - this.wheelAt > 400) this.wheelAcc = 0;
    this.wheelAt = now;
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    this.wheelAcc -= px;
    for (let n = 0; n < 3 && Math.abs(this.wheelAcc) >= 50; n++) {
      const by = Math.sign(this.wheelAcc);
      this.turn(part.rotor, by);
      this.wheelAcc -= by * 50;
    }
    return true;
  }

  // ------------------------------------------------------------ keyboard
  private onKeyDown(e: KeyboardEvent) {
    if (!this.active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // the letter on the player's keycap; failing that (another script), the key's place
    let L = e.key.length === 1 ? e.key.toUpperCase() : '';
    if (!/^[A-Z]$/.test(L)) L = /^Key[A-Z]$/.test(e.code) ? e.code[3] : '';
    if (!L) return;
    e.preventDefault();
    this.press(L, e.code);
  }

  // ------------------------------------------------------------- the machine
  private press(L: string, code: string | null): Held {
    unlockAudio();
    // a second key rolls the first one off, as a typist's fingers do
    this.release(this.held);
    const e = new Enigma({ ...this.wheels!, positions: this.positions, plugs: this.machine.cablePairs() });
    const s = e.press(L);
    this.positions = s.positions;
    this.machine.holdKey(L);
    this.machine.stepTo(s.positions);
    this.machine.lamp(s.output, true);
    sfx.key();
    if (s.stepped[1]) sfx.step();
    this.stage.holdStill();
    const held: Held = { input: L, output: s.output, t0: performance.now(), code };
    this.held = held;
    this.record(s);
    if (this.typed++ === 0) this.onFirstUse?.();
    this.sinceTurn += L;
    this.onWork?.(this.setting, this.sinceTurn);
    return held;
  }

  private release(held: Held | null) {
    if (!held || held !== this.held) return;
    this.held = null;
    const left = Math.max(0, MIN_LIT - (performance.now() - held.t0) / 1000);
    this.machine.releaseKey(held.input, left);
    if (left > 0) this.machine.flashLamp(held.output, left);
    else this.machine.lamp(held.output, false);
    this.pairs.lastElementChild?.classList.remove('live');
  }

  private turn(i: number, by: number) {
    unlockAudio();
    this.positions[i] = (this.positions[i] + by + 26) % 26;
    this.machine.turnRotor(i, by);
    sfx.step();
    this.stage.holdStill();
    this.showWindows(i);
    this.sinceTurn = '';
    this.onWork?.(this.setting, this.sinceTurn);
  }

  // ---------------------------------------------------------------- slip
  private record(s: KeyStroke) {
    this.log.push({ input: s.input, output: s.output });
    const pair = h('span', { class: 'op-p live' }, h('b', {}, s.input), h('i', {}, s.output));
    if (this.typed > 0 && this.typed % 5 === 0) pair.classList.add('g'); // groups of five, as sent
    this.pairs.append(pair);
    if (this.log.length > KEEP) {
      this.log.shift();
      this.pairs.firstElementChild?.remove();
    }
    this.el.classList.add('typed');
    // the oldest letters run off the left edge (scrollWidth can't see that side): fade them out
    const first = this.pairs.firstElementChild?.getBoundingClientRect().left ?? 0;
    this.pairs.classList.toggle('over', first < this.pairs.getBoundingClientRect().left - 1);
    this.showWindows(...s.stepped.map((on, i) => (on ? i : -1)).filter((i) => i >= 0));
  }

  private showWindows(...changed: number[]) {
    this.windows.forEach((w, i) => {
      w.textContent = chr(this.positions[i]);
      if (changed.includes(i))
        w.animate([{ transform: 'translateY(-45%)', opacity: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 140, easing: 'ease-out' });
    });
  }
}
