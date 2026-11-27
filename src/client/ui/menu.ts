// The Bombe "menu": the crib laid over its stretch of ciphertext. Each column
// links two letters (the crib letter and the cipher letter under it). Chains
// of links that close into a loop are what gave the Bombe something to test,
// so the player picks columns until they close one.
import { h } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export class MenuBoard {
  readonly el: HTMLDivElement;
  private cols: HTMLButtonElement[] = [];
  private picked: number[] = [];
  private graph: SVGSVGElement;
  private status: HTMLDivElement;
  private solved = false;
  /** Fires once, with the loop's columns, when the picked columns close a loop. */
  onSolved: ((loop: number[]) => void) | null = null;
  onToggle: ((on: boolean) => void) | null = null;

  constructor(
    private crib: string,
    private under: string,
    firstLetter: number, // 1-based message position of the first column
  ) {
    const row = h('div', { class: 'menu-cols' });
    for (let i = 0; i < crib.length; i++) {
      const col = h(
        'button',
        { class: 'mcol', 'aria-label': `letter ${firstLetter + i}: cipher ${under[i]}, crib ${crib[i]}` },
        h('span', { class: 'n' }, String(firstLetter + i)),
        h('span', { class: 'top' }, under[i]),
        h('span', { class: 'bot' }, crib[i]),
      );
      col.addEventListener('click', () => this.toggle(i));
      this.cols.push(col);
      row.append(col);
    }
    this.graph = document.createElementNS(SVG, 'svg') as SVGSVGElement;
    this.graph.setAttribute('viewBox', '0 0 320 112');
    this.graph.classList.add('menu-graph');
    this.status = h('div', { class: 'menu-status' });
    this.el = h(
      'div',
      { class: 'tape-panel menu-panel fade hidden' },
      h('div', { class: 'tape-head' }, h('span', {}, 'Menu for the Bombe'), h('span', {}, 'cipher above · crib below')),
      row,
      this.graph,
      this.status,
    );
    this.update();
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }

  colEl(i: number) {
    return this.cols[i];
  }

  /** The shortest set of columns that closes a loop (for help). */
  findLoop(): number[] {
    const edges = [...this.crib].map((c, i) => [c, this.under[i]] as const);
    let best: number[] | null = null;
    const walk = (start: string, at: string, path: number[], seen: Set<string>) => {
      if (best && path.length >= best.length) return;
      edges.forEach(([a, b], i) => {
        if (path.includes(i) || (a !== at && b !== at)) return;
        const next = a === at ? b : a;
        if (next === start && path.length >= 2) {
          best = [...path, i];
          return;
        }
        if (seen.has(next)) return;
        walk(start, next, [...path, i], new Set([...seen, next]));
      });
    };
    for (const l of new Set(this.crib + this.under)) walk(l, l, [], new Set([l]));
    return best ?? [];
  }

  /** Help: these columns glow. */
  hint(cols: number[]) {
    this.cols.forEach((c, i) => c.classList.toggle('hint', cols.includes(i)));
  }

  /** Help, last step: picks exactly these columns. */
  pick(cols: number[]) {
    for (const i of [...this.picked]) if (!cols.includes(i)) this.toggle(i);
    for (const i of cols) if (!this.picked.includes(i)) this.toggle(i);
  }

  private toggle(i: number) {
    if (this.solved) return;
    const at = this.picked.indexOf(i);
    if (at >= 0) this.picked.splice(at, 1);
    else this.picked.push(i);
    this.cols[i].classList.toggle('on', at < 0);
    this.onToggle?.(at < 0);
    this.update();
  }

  private update() {
    const edges = this.picked.map((i) => [this.crib[i], this.under[i]] as const);
    const deg = new Map<string, number>();
    for (const [a, b] of edges) for (const l of [a, b]) deg.set(l, (deg.get(l) ?? 0) + 1);
    const loose = [...deg].filter(([, d]) => d === 1).map(([l]) => l);
    const branch = [...deg].filter(([, d]) => d > 2).map(([l]) => l);
    const order = this.walkOrder(edges);
    const connected = order.length === deg.size;

    let msg: string;
    let state = 'open';
    if (!edges.length) msg = 'Tap a column to link its two letters. Close a loop: every letter used exactly twice.';
    else if (branch.length) {
      msg = `${branch.join(', ')} has more than two links. A loop uses each letter exactly twice.`;
      state = 'bad';
    } else if (loose.length) msg = `Loose ends: ${loose.join(' and ')}. Find columns that join them up.`;
    else if (!connected) {
      msg = 'Those are two separate loops. Keep just one.';
      state = 'bad';
    } else if (edges.length < 3) {
      msg = 'Too short. A loop needs three letters or more.';
      state = 'bad';
    } else {
      msg = `Loop closed: ${order.join(' → ')} → ${order[0]}.`;
      state = 'closed';
    }
    this.status.textContent = msg;
    this.status.dataset.state = state;
    this.draw(edges, order.length ? order : [...deg.keys()], deg, state === 'closed');
    if (state === 'closed' && !this.solved) {
      this.solved = true;
      this.el.classList.add('solved');
      this.onSolved?.([...this.picked]);
    }
  }

  /** Letters in the order you'd walk the picked links, starting from a loose end if any. */
  private walkOrder(edges: (readonly [string, string])[]) {
    if (!edges.length) return [];
    const deg = new Map<string, number>();
    for (const [a, b] of edges) for (const l of [a, b]) deg.set(l, (deg.get(l) ?? 0) + 1);
    const start = [...deg].find(([, d]) => d === 1)?.[0] ?? edges[0][0];
    const used = new Set<number>();
    const order = [start];
    const seen = new Set([start]);
    // depth-first, so a chain or loop comes out in walking order
    const visit = (l: string) => {
      edges.forEach(([a, b], i) => {
        if (used.has(i) || (a !== l && b !== l)) return;
        used.add(i);
        const next = a === l ? b : a;
        if (!seen.has(next)) {
          seen.add(next);
          order.push(next);
          visit(next);
        }
      });
    };
    visit(start);
    return order;
  }

  private draw(edges: (readonly [string, string])[], letters: string[], deg: Map<string, number>, closed: boolean) {
    this.graph.textContent = '';
    const cx = 160;
    const cy = 56;
    const pos = new Map<string, [number, number]>();
    letters.forEach((l, i) => {
      const t = (i / Math.max(1, letters.length)) * Math.PI * 2 - Math.PI / 2;
      pos.set(l, letters.length === 1 ? [cx, cy] : [cx + Math.cos(t) * 118, cy + Math.sin(t) * 38]);
    });
    this.picked.forEach((col, i) => {
      const [a, b] = edges[i];
      const [x1, y1] = pos.get(a)!;
      const [x2, y2] = pos.get(b)!;
      this.graph.append(svg('line', { x1, y1, x2, y2, class: closed ? 'edge closed' : 'edge' }));
      const label = svg('text', { x: (x1 + x2) / 2, y: (y1 + y2) / 2 + 3, class: 'edge-n' });
      label.textContent = String(Number(this.cols[col].firstChild!.textContent));
      this.graph.append(label);
    });
    for (const l of letters) {
      const [x, y] = pos.get(l)!;
      const d = deg.get(l) ?? 0;
      const cls = closed ? 'node closed' : d > 2 ? 'node bad' : d === 1 ? 'node loose' : 'node';
      this.graph.append(svg('circle', { cx: x, cy: y, r: 12, class: cls }));
      const t = svg('text', { x, y: y + 5, class: 'node-l' });
      t.textContent = l;
      this.graph.append(t);
    }
  }
}
