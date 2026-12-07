// Enigma I (Wehrmacht/Luftwaffe) — rotors I–V, reflector UKW-B, plugboard.
// Pure logic, shared by the client (live decoding, animation) and the
// puzzle generator (and later the Devvit server).

export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type RotorName = 'I' | 'II' | 'III' | 'IV' | 'V';

export const ROTORS: Record<RotorName, { wiring: string; notch: string }> = {
  I: { wiring: 'EKMFLGDQVZNTOWYHXUSPAIBRCJ', notch: 'Q' },
  II: { wiring: 'AJDKSIRUXBLHWTMCQGZNPYFVOE', notch: 'E' },
  III: { wiring: 'BDFHJLCPRTXVZNYEIWGAKMUSQO', notch: 'V' },
  IV: { wiring: 'ESOVPZJAYQUIRHXLNFTGKDCMWB', notch: 'J' },
  V: { wiring: 'VZBRGITYUPSDNHLXAWMJQOFECK', notch: 'Z' },
};

export const REFLECTOR_B = 'YRUHQSLDPXNGOKMIEBFZCWVJAT';

/** Machine key. Rotors are listed left → right, as seen by the operator. */
export interface EnigmaKey {
  rotors: [RotorName, RotorName, RotorName];
  rings: [number, number, number]; // Ringstellung, 0–25
  positions: [number, number, number]; // Grundstellung, 0–25
  plugs: string[]; // e.g. ['AT', 'QO']
}

export const idx = (c: string) => c.charCodeAt(0) - 65;
export const chr = (i: number) => String.fromCharCode(65 + (((i % 26) + 26) % 26));

/** The right window letter just after a rotor kicks the middle one over ("Royal Flags Wave Kings Above"). */
export const kickLetter = (r: RotorName) => chr(idx(ROTORS[r].notch) + 1);

interface Wheel {
  fwd: Int8Array;
  bwd: Int8Array;
  notch: number;
  ring: number;
  pos: number;
}

function makeWheel(name: RotorName, ring: number, pos: number): Wheel {
  const { wiring, notch } = ROTORS[name];
  const fwd = new Int8Array(26);
  const bwd = new Int8Array(26);
  for (let i = 0; i < 26; i++) {
    const o = idx(wiring[i]);
    fwd[i] = o;
    bwd[o] = i;
  }
  return { fwd, bwd, notch: idx(notch), ring, pos };
}

const REFLECT = Int8Array.from(REFLECTOR_B, (c) => idx(c));

export function plugTable(plugs: string[]): Int8Array {
  const t = Int8Array.from({ length: 26 }, (_, i) => i);
  for (const p of plugs) {
    const a = idx(p[0]);
    const b = idx(p[1]);
    t[a] = b;
    t[b] = a;
  }
  return t;
}

/** One step of every keypress, reported so the 3D machine can mirror it. */
export interface KeyStroke {
  input: string;
  output: string;
  /** Rotor positions (left, middle, right) after stepping, before the current flows. */
  positions: [number, number, number];
  /** Which rotors stepped on this keypress (left, middle, right). */
  stepped: [boolean, boolean, boolean];
}

export class Enigma {
  private l: Wheel;
  private m: Wheel;
  private r: Wheel;
  private plug: Int8Array;

  /**
   * `noRightTurnover` models a machine that doesn't know where the right
   * rotor's notch is: the middle rotor never kicks over from it. Used to show
   * the decrypt going wrong in the rotor-turnover puzzle.
   * `rightNotchOf` keeps the right rotor's wiring but gives it another
   * rotor's notch: the turnover puzzle's test runs, where only the kick moves.
   */
  constructor(key: EnigmaKey, opts: { noRightTurnover?: boolean; rightNotchOf?: RotorName } = {}) {
    this.l = makeWheel(key.rotors[0], key.rings[0], key.positions[0]);
    this.m = makeWheel(key.rotors[1], key.rings[1], key.positions[1]);
    this.r = makeWheel(key.rotors[2], key.rings[2], key.positions[2]);
    if (opts.rightNotchOf) this.r.notch = idx(ROTORS[opts.rightNotchOf].notch);
    if (opts.noRightTurnover) this.r.notch = -1;
    this.plug = plugTable(key.plugs);
  }

  get positions(): [number, number, number] {
    return [this.l.pos, this.m.pos, this.r.pos];
  }

  private step(): [boolean, boolean, boolean] {
    const { l, m, r } = this;
    const stepped: [boolean, boolean, boolean] = [false, false, true];
    if (m.pos === m.notch) {
      // double-step: middle pawl drives the middle and left rotors
      m.pos = (m.pos + 1) % 26;
      l.pos = (l.pos + 1) % 26;
      stepped[0] = stepped[1] = true;
    } else if (r.pos === r.notch) {
      m.pos = (m.pos + 1) % 26;
      stepped[1] = true;
    }
    r.pos = (r.pos + 1) % 26;
    return stepped;
  }

  private static through(w: Wheel, c: number, table: Int8Array): number {
    const shift = w.pos - w.ring;
    const i = (((c + shift) % 26) + 26) % 26;
    return (((table[i] - shift) % 26) + 26) % 26;
  }

  pressIndex(c: number): number {
    this.step();
    return this.flow(c);
  }

  /** Steps once and returns that keypress's whole wiring: table[input] = output. */
  pressTable(): Int8Array {
    this.step();
    const t = new Int8Array(26);
    for (let c = 0; c < 26; c++) t[c] = this.flow(c);
    return t;
  }

  private flow(c: number): number {
    const T = Enigma.through;
    c = this.plug[c];
    c = T(this.r, c, this.r.fwd);
    c = T(this.m, c, this.m.fwd);
    c = T(this.l, c, this.l.fwd);
    c = REFLECT[c];
    c = T(this.l, c, this.l.bwd);
    c = T(this.m, c, this.m.bwd);
    c = T(this.r, c, this.r.bwd);
    return this.plug[c];
  }

  press(letter: string): KeyStroke {
    const stepped = this.step();
    const out = this.flow(idx(letter));
    return { input: letter, output: chr(out), positions: this.positions, stepped };
  }

  /** Every keypress of a letters-only message, in order. */
  pressAll(text: string): KeyStroke[] {
    return [...text].map((c) => this.press(c));
  }

  /** Encrypts/decrypts letters only; anything else is dropped. */
  run(text: string): string {
    let out = '';
    for (const ch of text.toUpperCase()) {
      const c = ch.charCodeAt(0) - 65;
      if (c < 0 || c > 25) continue;
      out += chr(this.pressIndex(c));
    }
    return out;
  }
}

export const lettersOnly = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '');

/** Positions where the crib could sit without any letter meeting its twin. */
export function cleanCribPositions(cipher: string, crib: string): number[] {
  const out: number[] = [];
  for (let j = 0; j + crib.length <= cipher.length; j++) {
    let ok = true;
    for (let k = 0; k < crib.length; k++) {
      if (cipher[j + k] === crib[k]) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(j);
  }
  return out;
}

/** Re-inserts the plaintext's word gaps into a letters-only string. */
export function spaceLike(letters: string, model: string): string {
  let out = '';
  let i = 0;
  for (const ch of model) {
    if (ch === ' ') out += ' ';
    else out += letters[i++] ?? '';
  }
  return out;
}

export const QWERTZ_ROWS = ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML'];
