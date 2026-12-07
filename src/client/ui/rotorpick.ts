// The turnover puzzle's rotor box: five rotors. Each one moves the middle
// rotor on at its own window letter, but that letter stays unknown until the
// rotor has had a test run (or Help hands over the reference). Tap a rotor to
// install it in the right-hand slot, test it (free, as often as you like),
// then use the one that fixes the message. Sits inside the decrypt tape panel.
import { kickLetter, type RotorName } from '../../shared/enigma';
import { h } from './dom';

const ROTORS: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];

export class RotorPicker {
  readonly el: HTMLDivElement;
  readonly testBtn: HTMLButtonElement;
  readonly useBtn: HTMLButtonElement;
  private ask: HTMLDivElement;
  private row: HTMLDivElement;
  private actions: HTMLDivElement;
  private showResult: (() => void) | null = null;
  private buttons = new Map<RotorName, HTMLButtonElement>();
  private notes = new Map<RotorName, HTMLSpanElement>();
  onPick: ((rotor: RotorName) => void) | null = null;
  onTest: (() => void) | null = null;
  onUse: (() => void) | null = null;

  constructor() {
    this.row = h('div', { class: 'rotor-row' });
    for (const r of ROTORS) {
      const note = h('span', { class: 'rotor-kick' });
      const b = h('button', { class: 'rotor-btn' }, h('span', { class: 'rotor-name' }, r), note);
      b.addEventListener('click', () => this.onPick?.(r));
      this.buttons.set(r, b);
      this.notes.set(r, note);
      this.row.append(b);
    }
    this.ask = h('div', { class: 'rotor-ask' });
    this.testBtn = h('button', { class: 'rotor-act' }, 'Test run · Free');
    this.useBtn = h('button', { class: 'rotor-act' }, 'Use rotor');
    this.testBtn.addEventListener('click', () => (this.showResult ?? this.onTest)?.());
    this.useBtn.addEventListener('click', () => this.onUse?.());
    this.actions = h('div', { class: 'rotor-actions' }, this.testBtn, this.useBtn);
    this.el = h('div', { class: 'rotor-pick hidden' }, this.ask, this.row, this.actions);
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
    if (!on) return;
    this.buttons.forEach((b, r) => {
      b.classList.remove('wrong', 'right', 'ruled', 'installed', 'known');
      b.disabled = false;
      this.notes.get(r)!.textContent = 'untested';
      b.setAttribute('aria-label', `Rotor ${r}, untested`);
    });
    this.reading(false);
    this.install(null);
  }

  /** One rotor's button (help and the tutorial point at it). */
  button(r: RotorName) {
    return this.buttons.get(r)!;
  }

  /** Shows which rotor sits in the right-hand slot; the actions appear once one does. */
  install(r: RotorName | null, matched = false) {
    this.buttons.forEach((b, name) => {
      b.classList.toggle('installed', name === r);
      b.setAttribute('aria-pressed', String(name === r));
    });
    this.ask.textContent = r ? `Rotor ${r} is in the right-hand slot` : 'Pick a rotor for the right-hand slot';
    this.actions.classList.toggle('hidden', !r);
    this.useBtn.textContent = r ? `Use rotor ${r}` : 'Use rotor';
    this.testBtn.classList.toggle('primary', !matched);
    this.useBtn.classList.toggle('primary', matched);
  }

  /** A test run (or Help) has shown the window letter this rotor moves the middle one at; it stays shown. */
  reveal(r: RotorName) {
    if (this.known(r)) return;
    const b = this.button(r);
    b.classList.add('known');
    this.notes.get(r)!.replaceChildren('window ', h('b', {}, kickLetter(r)));
    b.setAttribute('aria-label', `Rotor ${r}, turnover window ${kickLetter(r)}`);
  }

  /** Keep the measured step and verdict on the tile when a different rotor is installed. */
  recordTest(r: RotorName, kicks: number[], target: number) {
    this.reveal(r);
    const match = kicks.includes(target);
    const step = match ? target : kicks[0];
    const verdict = step === undefined ? 'No step' : match ? 'On target' : step < target ? 'Too early' : 'Too late';
    const note = this.notes.get(r)!;
    const k = kickLetter(r);
    note.replaceChildren(step === undefined ? '— / ' : `${step + 1} / `, h('b', {}, k), h('span', { class: 'rotor-verdict' }, verdict));
    const where = step === undefined ? 'no step in this message' : `letter ${step + 1}, ${verdict}`;
    this.button(r).setAttribute('aria-label', `Rotor ${r}, window ${k}, ${where}`);
    this.install(r, match);
  }

  /** Help's rotor reference: every rotor's letter at once. */
  revealAll() {
    for (const r of ROTORS) this.reveal(r);
  }

  known(r: RotorName) {
    return this.buttons.get(r)!.classList.contains('known');
  }

  /** The answer is in: the actions go and the box stays shut. */
  settle() {
    this.actions.classList.add('hidden');
    this.reading(true);
  }

  /** A later run can be finished while the other controls wait for the reading. */
  reading(on: boolean, showResult: (() => void) | null = null) {
    this.showResult = showResult;
    this.row.inert = on;
    this.useBtn.disabled = on;
    this.testBtn.disabled = on && !showResult;
    this.testBtn.textContent = showResult ? 'Show result' : 'Test run · Free';
    this.el.classList.toggle('reading', on);
  }

  /** Help: greys out rotors it can't be. */
  ruleOut(rotors: RotorName[]) {
    for (const r of rotors) {
      const b = this.buttons.get(r)!;
      b.classList.add('ruled');
      b.disabled = true;
    }
  }

  /** The verdict on a used rotor: green and done, or red and out of the box. */
  mark(rotor: RotorName, right: boolean) {
    const b = this.buttons.get(rotor)!;
    b.classList.remove('wrong');
    void b.offsetWidth; // restart the shake
    b.classList.add(right ? 'right' : 'wrong');
    if (!right) b.disabled = true;
  }
}
