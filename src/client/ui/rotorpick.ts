// The turnover puzzle's answer sheet: Bletchley's notch rule and five
// buttons, one per rotor. Sits inside the decrypt tape panel.
import type { RotorName } from '../../shared/enigma';
import { h } from './dom';

const ROTORS: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];

export class RotorPicker {
  readonly el: HTMLDivElement;
  private buttons = new Map<RotorName, HTMLButtonElement>();
  onPick: ((rotor: RotorName) => void) | null = null;

  constructor() {
    const row = h('div', { class: 'rotor-row' });
    for (const r of ROTORS) {
      const b = h('button', { class: 'rotor-btn', 'aria-label': `Rotor ${r}` }, r);
      b.addEventListener('click', () => this.onPick?.(r));
      this.buttons.set(r, b);
      row.append(b);
    }
    this.el = h(
      'div',
      { class: 'rotor-pick hidden' },
      h(
        'div',
        { class: 'rotor-rule' },
        h('b', {}, 'Royal Flags Wave Kings Above'),
        ' · the right window letter just after each rotor kicks the middle one over: ',
        h('span', { class: 'rotor-key' }, 'I R · II F · III W · IV K · V A'),
      ),
      row,
    );
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
    if (on)
      this.buttons.forEach((b) => {
        b.classList.remove('wrong', 'right', 'ruled');
        b.disabled = false;
      });
  }

  /** One rotor's button (the tutorial points at it). */
  button(r: RotorName) {
    return this.buttons.get(r)!;
  }

  /** Help: greys out rotors it can't be. */
  ruleOut(rotors: RotorName[]) {
    for (const r of rotors) {
      const b = this.buttons.get(r)!;
      b.classList.add('ruled');
      b.disabled = true;
    }
  }

  mark(rotor: RotorName, right: boolean) {
    const b = this.buttons.get(rotor)!;
    b.classList.remove('wrong');
    void b.offsetWidth; // restart the shake
    b.classList.add(right ? 'right' : 'wrong');
    if (!right) b.disabled = true;
  }
}
