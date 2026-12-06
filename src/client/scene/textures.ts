// Procedural textures. Everything is drawn at runtime so the webview needs
// no external assets (Devvit blocks remote fetches anyway).
import * as THREE from 'three';

export const FONT_CAPS = '"Oswald", "Arial Narrow", sans-serif';
export const FONT_TYPE = '"Special Elite", "Courier New", monospace';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- noise
function hash(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct = 4) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, y * f, s + i * 17);
    amp *= 0.5;
    f *= 2.03;
  }
  return sum;
}

/** Long-grain wood. Grain runs along canvas x. */
export function woodTexture(
  dark: [number, number, number],
  light: [number, number, number],
  seed = 1,
  w = 1024,
  h = 512,
  contrast = 1,
) {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const warp = fbm(x / 300, y / 40, seed) * 4;
      const ring = Math.sin((y / h) * 90 + warp * 2.0 + fbm(x / 120, y / 14, seed + 5) * 1.2);
      let t = 0.5 + 0.5 * ring;
      t = Math.pow(t, 1.8);
      const fleck = fbm(x / 5, y / 1.4, seed + 9, 2);
      const broad = fbm(x / 400, y / 200, seed + 13, 2);
      t = t * 0.6 + fleck * 0.25 + broad * 0.3 - 0.08;
      t = Math.min(1, Math.max(0, 0.5 + (t - 0.5) * contrast));
      const i = (y * w + x) * 4;
      img.data[i] = dark[0] + (light[0] - dark[0]) * t;
      img.data[i + 1] = dark[1] + (light[1] - dark[1]) * t;
      img.data[i + 2] = dark[2] + (light[2] - dark[2]) * t;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Fine speckle used as bump / roughness for crinkle paint and bakelite. */
export function speckleTexture(size = 256, seed = 3) {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = fbm(x / 3, y / 3, seed, 3) * 0.7 + hash(x, y, seed) * 0.3;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = tex(c, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------- letter atlas
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 4;

/** 26 letters in an 8×4 grid, drawn on round discs. */
export function letterAtlas(opts: {
  bg: string;
  fg: string;
  font?: string;
  scale?: number;
  ring?: string;
  cell?: number;
}) {
  const cell = opts.cell ?? 128;
  const [c, g] = canvas(cell * ATLAS_COLS, cell * ATLAS_ROWS);
  g.fillStyle = opts.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 26; i++) {
    const cx = (i % ATLAS_COLS) * cell + cell / 2;
    const cy = Math.floor(i / ATLAS_COLS) * cell + cell / 2;
    if (opts.ring) {
      g.strokeStyle = opts.ring;
      g.lineWidth = cell * 0.035;
      g.beginPath();
      g.arc(cx, cy, cell * 0.44, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = opts.fg;
    g.font = `600 ${Math.round(cell * (opts.scale ?? 0.58))}px ${opts.font ?? FONT_CAPS}`;
    g.fillText(String.fromCharCode(65 + i), cx, cy + cell * 0.03);
  }
  return tex(c);
}

/** CircleGeometry whose UVs point at one letter cell of the atlas. */
export function atlasDisc(radius: number, letter: number, segments = 40) {
  const geo = new THREE.CircleGeometry(radius, segments);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const col = letter % ATLAS_COLS;
  const row = Math.floor(letter / ATLAS_COLS);
  for (let i = 0; i < uv.count; i++) {
    const u = (col + uv.getX(i)) / ATLAS_COLS;
    const v = 1 - (row + 1 - uv.getY(i)) / ATLAS_ROWS;
    uv.setXY(i, u, v);
  }
  return geo;
}

/** Alphabet ring for a rotor: letters run around the circumference. */
export function rotorRingTexture() {
  const cellW = 80;
  const [c, g] = canvas(cellW * 26, 96);
  g.fillStyle = '#e9e0c9';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2a2420';
  g.fillRect(0, 0, c.width, 5);
  g.fillRect(0, c.height - 5, c.width, 5);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 58px ${FONT_CAPS}`;
  for (let i = 0; i < 26; i++) {
    // letter i is centred on u = i/26; draw at both seams so it wraps cleanly
    for (const x of [i * cellW, i * cellW + c.width]) {
      g.save();
      g.translate(x, c.height / 2);
      g.rotate(-Math.PI / 2);
      g.fillStyle = '#1b1612';
      g.fillText(String.fromCharCode(65 + i), 0, 2);
      g.restore();
    }
    g.fillStyle = 'rgba(30,20,10,0.35)';
    g.fillRect(i * cellW + cellW / 2 - 1, 10, 2, 8);
    g.fillRect(i * cellW + cellW / 2 - 1, c.height - 18, 2, 8);
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Soft round glow for lamp halos and dust. */
export function glowTexture(inner = 'rgba(255,214,140,1)', outer = 'rgba(255,170,60,0)') {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** Paper slip pinned inside the lid. */
export function interceptSlipTexture(lines: { no: string; date: string; op: string; stamp?: string }) {
  const [c, g] = canvas(640, 400);
  g.fillStyle = '#eee4cc';
  g.fillRect(0, 0, c.width, c.height);
  // paper tooth
  const img = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (hash(i, 7, 3) - 0.5) * 16;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n * 0.8;
  }
  g.putImageData(img, 0, 0);
  const vg = g.createRadialGradient(320, 200, 120, 320, 200, 380);
  vg.addColorStop(0, 'rgba(120,80,30,0)');
  vg.addColorStop(1, 'rgba(120,80,30,0.28)');
  g.fillStyle = vg;
  g.fillRect(0, 0, c.width, c.height);

  g.fillStyle = '#2b2620';
  g.font = `34px ${FONT_TYPE}`;
  g.fillText('MOST SECRET', 40, 64);
  g.strokeStyle = 'rgba(40,30,20,0.6)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(40, 82);
  g.lineTo(600, 82);
  g.stroke();
  g.font = `56px ${FONT_TYPE}`;
  g.fillText(`INTERCEPT ${lines.no}`.trim(), 40, 162); // a day's slip has no number, only training's says TRAINING
  g.font = `30px ${FONT_TYPE}`;
  g.fillText(lines.date, 40, 214);
  g.fillText(`FROM: ${lines.op}`, 40, 258);
  // red stamp
  g.save();
  g.translate(470, 330);
  g.rotate(-0.12);
  g.strokeStyle = 'rgba(170,30,25,0.85)';
  g.fillStyle = 'rgba(170,30,25,0.85)';
  g.lineWidth = 5;
  g.strokeRect(-130, -36, 260, 72);
  g.font = `40px ${FONT_TYPE}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(lines.stamp ?? 'UNBROKEN', 0, 3);
  g.restore();
  return tex(c);
}

/** Brass name plate. */
export function nameplateTexture(text: string) {
  const [c, g] = canvas(512, 128);
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, '#d9b56c');
  grd.addColorStop(0.5, '#a37b3b');
  grd.addColorStop(1, '#7a5726');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#4b3415';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#2a1c0b';
  g.font = `700 76px ${FONT_CAPS}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  (g as any).letterSpacing = '18px';
  g.fillText(text, 262, 68);
  return tex(c);
}

/** Vertical backdrop gradient. */
export function backdropTexture() {
  const [c, g] = canvas(16, 512);
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#1d2724');
  grd.addColorStop(0.55, '#0d1312');
  grd.addColorStop(1, '#070a09');
  g.fillStyle = grd;
  g.fillRect(0, 0, 16, 512);
  return tex(c);
}
