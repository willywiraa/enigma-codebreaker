// Part 2's slip: the indicator groups and five cipher letters, worked on the
// machine by hand with the 1940 procedure (docs/gameplay.md). One print, no
// preview: the printed row stays blank until the player presses Print and
// types the message on the machine, each lamp printing as its key goes down.
import { spaced } from '../../shared/endings';
import type { Part2 } from '../../shared/puzzle';
import { h } from './dom';

/**
 * Which written step the player is on (0–3), after a key press or a thumbwheel
 * notch; `typed` is the keys pressed since the wheels last turned. Step 1 is
 * done with the start in the windows, step 2 with the key group typed from it
 * (a wrong letter means rolling back to the start), step 3 with the rotors on
 * the message key, the letters the lamps lit. Step 4 starts at Print.
 */
export function part2Step(at: number, showing: string, typed: string, p2: Part2, key: string): number {
  if (at === 0) return showing === p2.clear ? 1 : 0;
  if (at === 1) return typed === p2.indicator ? 2 : p2.indicator.startsWith(typed) && (typed !== '' || showing === p2.clear) ? 1 : 0;
  return showing === key ? 3 : 2;
}

export class Part2Slip {
  readonly el: HTMLDivElement;
  readonly printBtn: HTMLButtonElement;
  /** The start group and the key group, for the coach to point at. */
  readonly startEl: HTMLElement;
  readonly keyEl: HTMLElement;
  private cells: HTMLSpanElement[];
  /** The message's letters, marked off as they're typed. */
  private letters: HTMLSpanElement[];
  /** The written steps (none on Expert), how many of steps 1–3 are done, and the step at hand (4: all done). */
  private steps: HTMLLIElement[] = [];
  private done = 0;
  private now = 0;
  onPrint: (() => void) | null = null;

  constructor(part2: Part2, from: string, expert: boolean) {
    const group = (label: string, value: string | HTMLElement[], cls = '') =>
      h('div', { class: `group ${cls}` }, h('span', { class: 'k' }, label || ' '), h('span', { class: 'v' }, ...(typeof value === 'string' ? [value] : value)));
    // Relaxed names the groups; Expert shows only what an operator would see
    this.startEl = group(expert ? '' : 'Start', part2.clear);
    this.keyEl = group(expert ? '' : 'Key', part2.indicator);
    this.letters = [...part2.cipher].map((c) => h('span', {}, c));
    this.cells = [...part2.cipher].map(() => h('span'));
    this.printBtn = h('button', { class: 'btn' }, 'Print');
    this.printBtn.addEventListener('click', () => {
      this.printBtn.disabled = true;
      this.printBtn.textContent = 'Printing';
      this.el.classList.add('printing');
      this.now = 3; // a step skipped stays dimmed: printing moves on without it
      this.paint();
      this.onPrint?.();
    });
    if (!expert)
      this.steps = [
        `Turn the rotors to ${spaced(part2.clear)}.`,
        `Type ${spaced(part2.indicator)}. Note the lamps.`,
        'Turn the rotors to the lamps’ letters.',
        `Press Print, then type ${spaced(part2.cipher)}.`,
      ].map((t) => h('li', {}, t));
    this.paint();
    this.el = h(
      'div',
      { class: 'tape-panel part2 fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, `Part 2 · from ${from}`), h('span', {}, 'One print')),
      h('div', { class: 'groups' }, this.startEl, this.keyEl, group(expert ? '' : 'Message', this.letters, 'msg')),
      expert ? null : h('ol', { class: 'steps2' }, ...this.steps),
      h('div', { class: 'print-row' }, h('div', { class: 'printed', 'aria-label': 'printed word' }, ...this.cells), this.printBtn),
    );
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }

  /** The player is on step `n` (0–3, from `part2Step`), before Print. */
  stepAt(n: number) {
    this.done = this.now = n;
    this.paint();
  }

  /** Done steps struck through and blurred, the one at hand plain, the rest dimmed. */
  private paint() {
    this.steps.forEach((li, i) => {
      const done = i < this.done || (i === 3 && this.now > 3);
      li.classList.toggle('done', done);
      li.classList.toggle('later', !done && i !== this.now);
    });
  }

  /** Marks the message letter to type next (past the end: none). */
  expect(i: number) {
    this.letters.forEach((l, j) => {
      l.classList.toggle('next', j === i);
      l.classList.toggle('done', j < i);
    });
    this.cells.forEach((c, j) => c.classList.toggle('next', j === i));
    if (i >= this.letters.length) {
      this.now = 4; // the whole message typed: step 4 done
      this.paint();
    }
  }

  /** A key that isn't the next message letter: the letter to type shakes. */
  refuse(i: number) {
    this.letters[i]?.animate(
      [{ transform: 'none' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
      { duration: 180, iterations: 2 },
    );
  }

  /** A key a creature made off with: its letters in the message are struck out (they can't be typed). */
  lose(letter: string) {
    for (const l of this.letters) if (l.textContent === letter) l.classList.add('gone');
  }

  /** A letter that couldn't be typed: a gap in the print. */
  gapAt(i: number, mark: string) {
    this.typeAt(i, mark);
    this.cells[i]?.classList.add('gap');
  }

  typeAt(i: number, letter: string) {
    const c = this.cells[i];
    if (!c) return;
    c.textContent = letter;
    c.classList.add('in');
  }
}
