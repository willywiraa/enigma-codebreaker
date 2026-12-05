// Part 2's slip: the indicator groups and five cipher letters, worked on the
// machine by hand with the 1940 procedure (docs/gameplay.md). One print, no
// preview: the printed row stays blank until the player presses Print and
// types the message on the machine, each lamp printing as its key goes down.
import { spaced } from '../../shared/endings';
import type { Part2 } from '../../shared/puzzle';
import { h } from './dom';

export class Part2Slip {
  readonly el: HTMLDivElement;
  readonly printBtn: HTMLButtonElement;
  /** The start group and the key group, for the coach to point at. */
  readonly startEl: HTMLElement;
  readonly keyEl: HTMLElement;
  private cells: HTMLSpanElement[];
  /** The message's letters, marked off as they're typed. */
  private letters: HTMLSpanElement[];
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
      this.onPrint?.();
    });
    this.el = h(
      'div',
      { class: 'tape-panel part2 fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, `Part 2 · from ${from}`), h('span', {}, 'One print')),
      h('div', { class: 'groups' }, this.startEl, this.keyEl, group(expert ? '' : 'Message', this.letters, 'msg')),
      expert
        ? null
        : h(
            'ol',
            { class: 'steps2' },
            h('li', {}, `Turn the rotors to ${spaced(part2.clear)}.`),
            h('li', {}, `Type ${spaced(part2.indicator)}. Note the lamps.`),
            h('li', {}, 'Turn the rotors to the lamps’ letters.'),
            h('li', {}, `Press Print, then type ${spaced(part2.cipher)}.`),
          ),
      h('div', { class: 'print-row' }, h('div', { class: 'printed', 'aria-label': 'printed word' }, ...this.cells), this.printBtn),
    );
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }

  /** Marks the message letter to type next (past the end: none). */
  expect(i: number) {
    this.letters.forEach((l, j) => {
      l.classList.toggle('next', j === i);
      l.classList.toggle('done', j < i);
    });
    this.cells.forEach((c, j) => c.classList.toggle('next', j === i));
  }

  /** A key that isn't the next message letter: the letter to type shakes. */
  refuse(i: number) {
    this.letters[i]?.animate(
      [{ transform: 'none' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
      { duration: 180, iterations: 2 },
    );
  }

  typeAt(i: number, letter: string) {
    const c = this.cells[i];
    if (!c) return;
    c.textContent = letter;
    c.classList.add('in');
  }
}
