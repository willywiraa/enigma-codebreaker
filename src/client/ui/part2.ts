// Part 2's slip: the indicator groups and five cipher letters, worked on the
// machine by hand with the 1940 procedure (docs/gameplay.md). One print, no
// preview: the printed row stays blank until the player presses Print.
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
  onPrint: (() => void) | null = null;

  constructor(part2: Part2, from: string, expert: boolean) {
    const group = (label: string, value: string, cls = '') =>
      h('div', { class: `group ${cls}` }, h('span', { class: 'k' }, label || ' '), h('span', { class: 'v' }, value));
    // Relaxed names the groups; Expert shows only what an operator would see
    this.startEl = group(expert ? '' : 'Start', part2.clear);
    this.keyEl = group(expert ? '' : 'Key', part2.indicator);
    this.cells = [...part2.cipher].map(() => h('span'));
    this.printBtn = h('button', { class: 'btn' }, 'Print part 2');
    this.printBtn.addEventListener('click', () => {
      this.printBtn.disabled = true;
      this.onPrint?.();
    });
    this.el = h(
      'div',
      { class: 'tape-panel part2 fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, `Part 2 · from ${from}`), h('span', {}, 'One print')),
      h('div', { class: 'groups' }, this.startEl, this.keyEl, group(expert ? '' : 'Message', part2.cipher, 'msg')),
      expert
        ? null
        : h(
            'ol',
            { class: 'steps2' },
            h('li', {}, `Turn the rotors to ${spaced(part2.clear)}.`),
            h('li', {}, `Type ${spaced(part2.indicator)}. Note the lamps.`),
            h('li', {}, 'Turn the rotors to the lamps’ letters.'),
            h('li', {}, 'Print.'),
          ),
      h('div', { class: 'print-row' }, h('div', { class: 'printed', 'aria-label': 'printed word' }, ...this.cells), this.printBtn),
    );
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }

  typeAt(i: number, letter: string) {
    const c = this.cells[i];
    if (!c) return;
    c.textContent = letter;
    c.classList.add('in');
  }
}
