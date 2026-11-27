// The interrogation transcript: a typed sheet beside the machine. It plays by
// itself: the detainee talks, every question is asked and each answer pins a
// clue. The player's one move is to name the statement the evidence disproves
// (pins the strong clue). Nothing here can be failed.
import type { Clue, Interrogation } from '../../shared/interrogation';
import { sfx } from '../audio';
import { getTimeScale, setTimeScale, wait } from '../scene/tween';
import { h } from './dom';

export class InterrogationSheet {
  readonly el: HTMLDivElement;
  readonly evidenceEl: HTMLDivElement;
  private log: HTMLDivElement;
  private choices: HTMLDivElement;
  private statementEls: HTMLDivElement[] = [];
  private busy = false;
  onClue: ((c: Clue) => void) | null = null;
  onDone: (() => void) | null = null;
  /** Fires when the statements become tappable (the first-run coach points here). */
  onArm: (() => void) | null = null;
  /** True if the lie was caught. */
  caught = false;

  /** `tries`: how many statements may be named before the detainee clams up. */
  constructor(
    private iv: Interrogation,
    public tries = 1,
  ) {
    this.log = h('div', { class: 'iv-log' });
    this.choices = h('div', { class: 'iv-choices' });
    this.evidenceEl = h('div', { class: 'iv-evidence' }, h('b', {}, 'Evidence'), iv.evidence);
    this.el = h(
      'div',
      { class: 'iv fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, `Interrogation · ${iv.detainee}`), h('span', {}, 'Room 3')),
      h('div', { class: 'iv-arrest' }, iv.arrest),
      this.evidenceEl,
      this.log,
      this.choices,
    );
    // a tap on the sheet while it types hurries it along
    this.el.addEventListener('pointerdown', () => {
      if (this.busy) setTimeScale(Math.max(getTimeScale(), 4));
    });
  }

  private scrollDown() {
    this.log.scrollTop = this.log.scrollHeight;
  }

  /** Types a line into the transcript. */
  private async say(who: 'q' | 'a', text: string, cls = '') {
    const line = h('div', { class: `iv-line ${who} ${cls}` }, h('b', {}, who === 'q' ? 'Q.' : 'A.'), h('span', {}, ''));
    this.log.append(line);
    const span = line.lastChild as HTMLSpanElement;
    for (let i = 0; i < text.length; i += 2) {
      span.textContent = text.slice(0, i + 2);
      if (i % 6 === 0) sfx.type();
      this.scrollDown();
      await wait(0.012);
    }
    span.textContent = text;
    this.scrollDown();
    return line;
  }

  /** Plays the whole interview, then waits for the lie to be named. */
  async open() {
    this.el.classList.remove('hidden');
    this.busy = true;
    await this.say('q', 'Tell me about yourself.');
    for (const s of this.iv.statements) this.statementEls.push(await this.say('a', s, 'statement'));
    for (const q of this.iv.questions) {
      await wait(0.25);
      await this.say('q', q.ask);
      await this.say('a', q.answer);
      sfx.lock();
      this.onClue?.(q.clue);
    }
    this.busy = false;
    setTimeScale(1);
    if (this.iv.strong) this.arm();
    else this.renderGo();
  }

  private renderGo() {
    this.choices.textContent = '';
    const go = h('button', { class: 'btn iv-go' }, 'Take the clues to the machine');
    go.addEventListener('click', () => {
      if (this.busy) return;
      this.el.classList.add('hidden');
      this.onDone?.();
    });
    this.choices.append(go);
    this.scrollDown();
  }

  /** Statements become tappable: one is contradicted by the evidence. */
  private arm() {
    this.el.classList.add('arming');
    this.choices.textContent = '';
    this.choices.append(h('div', { class: 'iv-prompt' }, 'One of their answers is a lie. Check the evidence, then tap the lie.'));
    this.statementEls.forEach((el, i) => {
      if (el.classList.contains('missed')) return;
      el.classList.add('pickable');
      el.onclick = () => void this.challenge(i);
    });
    this.statementEls[0]?.scrollIntoView({ block: 'nearest' });
    this.onArm?.();
  }

  private disarm() {
    this.el.classList.remove('arming');
    this.statementEls.forEach((el) => {
      el.classList.remove('pickable');
      el.onclick = null;
    });
  }

  private async challenge(i: number) {
    if (this.busy) return;
    this.busy = true;
    this.disarm();
    this.choices.textContent = '';
    const right = i === this.iv.lie;
    this.statementEls[i].classList.add(right ? 'caught' : 'missed');
    await this.say('q', `“${this.iv.statements[i]}” That’s a lie.`);
    if (right && this.iv.strong) {
      sfx.stamp();
      this.caught = true;
      await this.say('a', this.iv.strong.confession, 'confession');
      this.onClue?.(this.iv.strong.clue);
    } else if (--this.tries > 0) {
      sfx.clash();
      await this.say('a', 'Prove it. That one is true.');
      this.busy = false;
      setTimeScale(1);
      return this.arm();
    } else {
      sfx.clash();
      this.statementEls[this.iv.lie].classList.add('caught');
      await this.say('a', this.iv.stonewall);
    }
    this.busy = false;
    setTimeScale(1);
    this.renderGo();
  }
}
