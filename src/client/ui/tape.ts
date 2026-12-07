// The paper tape at the bottom of the screen: a slide rule for the crib beat
// and a live decrypt for the plugboard beat.
import { sfx } from '../audio';
import { ease, tween, wait } from '../scene/tween';
import { h } from './dom';

/**
 * The crib hunt, done the way Bletchley did it by hand: slide the crib along
 * the intercept and look for a letter sitting on its twin (Enigma never
 * encrypts a letter as itself). Nothing turns red by itself. The player taps
 * a twin to rule that spot out, and presses Lock on the spot they think is
 * clean. A row of pips tracks every spot the crib could start on.
 */
export class CribRule {
  readonly el: HTMLDivElement;
  readonly lockBtn: HTMLButtonElement;
  private rule: HTMLDivElement;
  private tapeRow: HTMLDivElement;
  private cribRow: HTMLDivElement;
  private tapeCells: HTMLDivElement[] = [];
  private cribCells: HTMLDivElement[] = [];
  private pips: HTMLButtonElement[] = [];
  private cell = 24;
  private pos: number; // float, tape index under crib cell 0
  private rest: number; // the cell the tape sits on, or is snapping to
  private snapId = 0; // bumped to stop a running snap
  private shown = -1;
  private locked = false;
  private max: number;
  private ruled = new Set<number>(); // spots proven wrong: their twins show red
  private dragged = false; // the last press moved the tape, so it isn't a tap
  /** Lock pressed on spot `pos`; `clashes` are the crib columns sitting on their twins. */
  onLock: ((pos: number, clashes: number[]) => void) | null = null;
  /** A tap on column `col` at spot `pos`: `twin` if its two letters match (that rules the spot out). */
  onColumnTap: ((pos: number, col: number, twin: boolean) => void) | null = null;

  constructor(
    private cipher: string,
    private crib: string,
    startPos: number,
    label: string,
  ) {
    this.max = cipher.length - crib.length;
    this.pos = startPos;
    this.rest = startPos;
    this.tapeRow = h('div', { class: 'row tape-row' });
    this.cribRow = h('div', { class: 'row crib-row' });
    for (const c of cipher) this.tapeCells.push(this.tapeRow.appendChild(h('div', { class: 'cell' }, c)));
    for (const c of crib) this.cribCells.push(this.cribRow.appendChild(h('div', { class: 'cell' }, c)));
    this.rule = h('div', { class: 'rule' }, this.tapeRow, this.cribRow);
    const spots = h('div', { class: 'spots', 'aria-label': 'every spot the crib could start on' });
    for (let i = 0; i <= this.max; i++) {
      const pip = h('button', { class: 'pip', 'aria-label': `spot ${i + 1}` });
      pip.addEventListener('click', () => !this.locked && this.moveTo(i, true));
      this.pips.push(pip);
      spots.append(pip);
    }
    this.lockBtn = h('button', { class: 'btn lock-btn' }, 'Lock here');
    this.lockBtn.addEventListener('click', () => this.pressLock());
    this.el = h(
      'div',
      { class: 'tape-panel fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, label), h('span', {}, `${this.max + 1} spots · 1 fits`)),
      this.rule,
      h('div', { class: 'tape-foot crib-foot' }, spots, this.lockBtn),
    );
    this.bindDrag();
    new ResizeObserver(() => this.layout()).observe(this.el);
  }

  /** Types the ciphertext onto the tape like a teleprinter. */
  async typeIn() {
    this.tapeCells.forEach((c) => (c.style.visibility = 'hidden'));
    this.layout();
    for (const c of this.tapeCells) {
      c.style.visibility = 'visible';
      sfx.type();
      await wait(0.032);
    }
    this.render(true);
  }

  private layout() {
    const w = this.rule.clientWidth || 320;
    // the whole crib always fits, with a little tape showing either side (less on a phone)
    const margin = w < 480 ? 2 : 4;
    this.cell = Math.max(14, Math.min(34, Math.floor(w / (this.crib.length + margin))));
    const fs = Math.round(this.cell * 0.8);
    for (const c of [...this.tapeCells, ...this.cribCells]) {
      c.style.width = `${this.cell}px`;
      c.style.height = `${Math.round(this.cell * 1.25)}px`;
      c.style.fontSize = `${fs}px`;
    }
    this.place();
  }

  private place() {
    const w = this.rule.clientWidth || 320;
    const cribLeft = (w - this.crib.length * this.cell) / 2;
    this.tapeRow.style.transform = `translateX(${cribLeft - this.pos * this.cell}px)`;
  }

  private nearest() {
    return Math.max(0, Math.min(this.max, Math.round(this.pos)));
  }

  clashesAt(p: number) {
    const out: number[] = [];
    for (let k = 0; k < this.crib.length; k++) if (this.cipher[p + k] === this.crib[k]) out.push(k);
    return out;
  }

  private render(force = false) {
    const p = this.nearest();
    if (p === this.shown && !force) return;
    if (this.shown !== -1 && p !== this.shown) sfx.slide();
    this.shown = p;
    // only a spot already proven wrong shows its twins
    const clashes = new Set(this.ruled.has(p) ? this.clashesAt(p) : []);
    this.tapeCells.forEach((c, i) => {
      const k = i - p;
      c.classList.toggle('under', k >= 0 && k < this.crib.length && !clashes.has(k));
      c.classList.toggle('clash', clashes.has(k));
    });
    this.cribCells.forEach((c, k) => c.classList.toggle('clash', clashes.has(k)));
    this.pips.forEach((pip, i) => {
      pip.classList.toggle('here', i === p);
      pip.classList.toggle('ruled', this.ruled.has(i));
    });
    this.lockBtn.disabled = this.locked || this.ruled.has(p);
  }

  private bindDrag() {
    let start: { x: number; pos: number; col: number } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      if (this.locked || target.closest('button')) return;
      this.snapId++; // a new grab stops any snap still running
      // a letter pressed without dragging is a tap on its column
      const cell = target.closest('.cell') as HTMLDivElement | null;
      const p = this.nearest();
      const t = cell ? this.tapeCells.indexOf(cell) : -1;
      const k = cell ? this.cribCells.indexOf(cell) : -1;
      const col = k >= 0 ? k : t >= p && t < p + this.crib.length ? t - p : -1;
      start = { x: e.clientX, pos: this.pos, col };
      this.dragged = false;
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic or already-released pointer */
      }
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (Math.abs(e.clientX - start.x) > 6) this.dragged = true;
      if (!this.dragged) return;
      let p = start.pos - (e.clientX - start.x) / this.cell;
      // rubber-band past the ends
      if (p < 0) p = p * 0.3;
      if (p > this.max) p = this.max + (p - this.max) * 0.3;
      this.pos = p;
      this.place();
      this.render();
    });
    const end = () => {
      if (!start) return;
      const col = this.dragged ? -1 : start.col;
      start = null;
      // moving the tape is free: nothing is judged until Lock is pressed
      this.rest = this.nearest();
      this.snap(this.rest);
      if (col >= 0) this.tapColumn(col);
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }

  /** A tap on a crib column: a letter on its twin rules the spot out. */
  private tapColumn(col: number) {
    const p = this.rest;
    const twin = this.cipher[p + col] === this.crib[col];
    if (twin && !this.ruled.has(p)) this.ruleOutSpots([p]);
    if (!twin) this.wobble(col);
    this.onColumnTap?.(p, col, twin);
  }

  private wobble(col: number) {
    for (const c of [this.cribCells[col], this.tapeCells[this.rest + col]]) {
      c.classList.remove('nope');
      void c.offsetWidth;
      c.classList.add('nope');
    }
  }

  private pressLock() {
    if (this.locked) return;
    const p = this.nearest();
    const clashes = this.clashesAt(p);
    if (clashes.length) this.ruleOutSpots([p]);
    this.onLock?.(p, clashes);
  }

  private snap(target: number) {
    const from = this.pos;
    const id = ++this.snapId;
    void tween(
      0.16,
      (k) => {
        if (id !== this.snapId) return;
        this.pos = from + (target - from) * k;
        this.place();
        this.render();
      },
      ease.out,
    );
  }

  shake() {
    this.rule.classList.remove('shake');
    void this.rule.offsetWidth;
    this.rule.classList.add('shake');
  }

  lock() {
    this.locked = true;
    this.rule.classList.add('locked');
    this.pips[this.nearest()]?.classList.add('fits');
    this.render(true);
  }

  /** Slides the crib onto `i` without judging it (`slide` animates it there). */
  moveTo(i: number, slide = false) {
    const to = Math.max(0, Math.min(this.max, i));
    this.rest = to;
    if (slide) return this.snap(to);
    this.pos = to;
    this.place();
    this.render(true);
  }

  /** Slides the crib onto `i` and presses Lock there. */
  jumpTo(i: number) {
    if (this.locked) return;
    this.pos = this.rest = Math.max(0, Math.min(this.max, i));
    this.place();
    this.render(true);
    this.pressLock();
  }

  /** The spot the crib sits on now. */
  get spot() {
    return this.nearest();
  }

  /** The tape letter at `i` (the coach points at it). */
  cellAt(i: number) {
    return this.tapeCells[i];
  }

  /** Spots not ruled out yet. */
  openSpots() {
    return this.pips.map((_, i) => i).filter((i) => !this.ruled.has(i));
  }

  /** Crosses spots off: their twins show red whenever the crib sits there. */
  ruleOutSpots(spots: number[]) {
    for (const s of spots) {
      this.ruled.add(s);
      const pip = this.pips[s];
      pip?.classList.remove('pop');
      void pip?.offsetWidth;
      pip?.classList.add('pop');
    }
    this.render(true);
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
    if (on) this.layout();
  }
}

export class DecryptTape {
  readonly el: HTMLDivElement;
  private title: HTMLSpanElement;
  private body: HTMLDivElement;
  private meter: HTMLDivElement;
  private cells: HTMLDivElement[] = [];
  private status: HTMLSpanElement;
  private note: HTMLSpanElement;
  onLetterTap: ((letter: string) => void) | null = null;
  /** A tap on cell `i` (relaxed play: fix a wrong letter). */
  onCellTap: ((i: number) => void) | null = null;
  private pop: HTMLDivElement | null = null;

  constructor(
    private model: string, // plaintext with spaces: decides word gaps
    private cribPos: number,
    private cribLen: number,
    label: string,
  ) {
    this.body = h('div', { class: 'decrypt' });
    this.meter = h('div', { class: 'cable-meter' });
    this.status = h('span', {}, '');
    this.title = h('span', {}, label);
    this.note = h('span', {}, this.defaultNote);
    this.el = h(
      'div',
      { class: 'tape-panel fade hidden' },
      h('div', { class: 'tape-head' }, this.title, this.note),
      this.body,
      h('div', { class: 'cables' }, this.status, this.meter),
    );
    this.build();
  }

  private build() {
    this.body.textContent = '';
    this.cells = [];
    let i = 0;
    for (const word of this.model.split(' ')) {
      const w = h('div', { class: 'word' });
      for (let k = 0; k < word.length; k++, i++) {
        const idx = i;
        const c = h('div', { class: 'cell' + (idx >= this.cribPos && idx < this.cribPos + this.cribLen ? ' crib' : '') }, '');
        c.addEventListener('click', () => {
          const L = c.textContent;
          if (!L) return;
          this.onLetterTap?.(L);
          this.onCellTap?.(idx);
        });
        this.cells.push(c);
        w.append(c);
      }
      this.body.append(w);
    }
  }

  clear() {
    this.cells.forEach((c) => (c.textContent = ''));
  }

  /** Prints one letter as the machine types it. */
  typeAt(i: number, letter: string) {
    const c = this.cells[i];
    if (!c) return;
    c.textContent = letter;
    c.classList.remove('typed');
    void c.offsetWidth;
    c.classList.add('typed');
  }

  /** Replaces the whole text; flashes letters that changed. */
  set(text: string, flash = true) {
    this.cells.forEach((c, i) => {
      const L = text[i] ?? '';
      if (c.textContent !== L) {
        c.textContent = L;
        if (flash) {
          c.classList.remove('flash');
          void c.offsetWidth;
          c.classList.add('flash');
        }
      }
    });
  }

  cellAt(i: number) {
    return this.cells[i];
  }

  /** Help marks: `cls` goes on exactly these cells. */
  mark(cells: number[], cls: string) {
    this.cells.forEach((c, i) => c.classList.toggle(cls, cells.includes(i)));
  }

  /** A row of letters above cell `i`: what should it read? */
  offer(i: number, letters: string[], choose: (letter: string, btn: HTMLButtonElement) => void) {
    this.closeOffer();
    const cell = this.cells[i];
    const row = h('div', { class: 'typo-row' });
    for (const L of letters) {
      const b = h('button', { class: 'typo-btn' }, L);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        choose(L, b);
      });
      row.append(b);
    }
    const pop = h('div', { class: 'typo' }, h('div', { class: 'typo-q' }, `${cell.textContent} should read…`), row);
    this.el.append(pop);
    this.pop = pop;
    cell.classList.add('picking');
    // above the tapped letter, kept inside the panel
    const panel = this.el.getBoundingClientRect();
    const r = cell.getBoundingClientRect();
    const w = pop.offsetWidth;
    const left = Math.max(6, Math.min(panel.width - w - 6, r.left - panel.left + r.width / 2 - w / 2));
    pop.style.left = `${left}px`;
    pop.style.bottom = `${panel.bottom - r.top + 8}px`;
  }

  closeOffer() {
    this.pop?.remove();
    this.pop = null;
    this.cells.forEach((c) => c.classList.remove('picking'));
  }

  select(letter: string | null) {
    this.cells.forEach((c) => c.classList.toggle('sel', !!letter && c.textContent === letter));
  }

  setCables(given: number, player: number, total: number) {
    this.meter.textContent = '';
    for (let i = 0; i < total; i++) {
      const cls = i < given ? '' : i < given + player ? 'player' : 'empty';
      this.meter.append(h('i', { class: cls }));
    }
    const left = total - given - player;
    this.status.textContent = left > 0 ? `${left} cable${left > 1 ? 's' : ''} left in the box` : 'every cable in use';
  }

  setStatus(text: string) {
    this.status.textContent = text;
  }

  setTitle(text: string) {
    this.title.textContent = text;
  }

  private defaultNote = 'tap a letter to pick its socket';

  /** The note the header falls back to. */
  setDefaultNote(text: string) {
    this.defaultNote = text;
    this.note.textContent = text;
  }

  /** The header's right-hand note; null puts the default back. */
  setNote(text: string | null) {
    this.note.textContent = text ?? this.defaultNote;
  }

  /** Small letters under each cell (the right rotor's window), or none. */
  setSubs(subs: string[] | null) {
    this.body.classList.toggle('subs', !!subs);
    this.cells.forEach((c, i) => {
      if (subs?.[i]) c.dataset.sub = subs[i];
      else delete c.dataset.sub;
    });
  }

  /** Greys out these cells as noise; null clears it. */
  setNoise(cells: Set<number> | null) {
    this.cells.forEach((c, i) => c.classList.toggle('noise', !!cells?.has(i)));
  }

  /** Puts extra UI (like the rotor picker) at the bottom of the panel. */
  attach(node: HTMLElement) {
    this.el.append(node);
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }
}
