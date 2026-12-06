// The game's background music: three tracks, made in the Gemini app from the
// prompts in content/music/README.md and saved beside them:
//
//   content/music/start.mp3     the start screen
//   content/music/gameplay.mp3  the intercept, part 2 included
//   content/music/ending.mp3    after the ending's clip, on the card and the result
//
// This readies each one for the game. A made track has a quiet lead-in and fades
// out at the end, and it has to loop for as long as the player stays, so:
// 1. it finds where the music plays steady (past the lead-in, before the fade);
// 2. it finds two moments in that stretch that sound alike, one near the start and
//    one near the end, at the same point in the music's phrase: the loop. The game
//    plays on from the later one back to the earlier, crossfading the two
//    (src/client/audio.ts), so the join never shows;
// 3. it trims the track, evens out its loudness (−18 LUFS, like the clips: the game
//    sets the music's level under its own sounds) and writes a small mono AAC file
//    to public/music/, with the loop points in src/client/music.json.
//
// Run: npm run music   (needs ffmpeg: winget install ffmpeg)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasFfmpeg } from './clips';

const SRC = fileURLToPath(new URL('../content/music/', import.meta.url));
const OUT = fileURLToPath(new URL('../public/music/', import.meta.url));
const LOOPS = fileURLToPath(new URL('../src/client/music.json', import.meta.url));
const HEAR = fileURLToPath(new URL('../.cache/music/', import.meta.url));
const TRACKS = ['start', 'gameplay', 'ending'] as const;
type Track = (typeof TRACKS)[number];

/** The rate the tracks are worked on and shipped at. */
const RATE = 44_100;
/** The rate the loop is looked for at: enough for the music's shape, and quick. */
const LOOK = 11_025;
/** The loop's crossfade, in seconds. */
const XFADE = 2.5;
/** A loop is at least this long, in seconds, so it doesn't come round too soon. */
const MIN_LOOP = 45;
/** The loop's late moment is looked for in the last this-many seconds of the steady stretch. */
const LATE = 30;
const LOUDNESS = -18;
const KBPS = 80;

export interface Loop {
  /** The loop's two moments, in seconds into the shipped file: from b, the music carries on from a. */
  a: number;
  b: number;
  /** The crossfade from b into a, in seconds. */
  x: number;
  /** 'gain' when the two moments are nearly the same sound (a straight crossfade), 'power' when they only sound alike. */
  curve: 'gain' | 'power';
}

/** A track as mono samples, at the given rate. */
function decode(path: string, rate: number): Float32Array {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], {
    maxBuffer: 1 << 30,
  });
  if (run.status !== 0) throw new Error(`ffmpeg could not read ${path}: ${run.stderr}`);
  const b = run.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

/** Loudness in dB of each 0.1 s, smoothed over `span` seconds. */
function levels(x: Float32Array, rate: number, span: number): number[] {
  const hop = Math.round(rate / 10);
  const power: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += x[j]! * x[j]!;
    power.push(s / hop);
  }
  const w = Math.max(1, Math.round(span * 10));
  return power.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - w + 1); j <= i; j++, n++) s += power[j]!;
    return 10 * Math.log10(s / n + 1e-12);
  });
}

/** Where the music plays steady, in seconds: past the lead-in and before the fade at the end. */
function steady(x: Float32Array, rate: number): { from: number; to: number } {
  const lv = levels(x, rate, 4);
  const median = [...lv].sort((p, q) => p - q)[Math.floor(lv.length / 2)]!;
  // the lead-in: the first moment it's within 15 dB of its usual level (unsmoothed, so the first note counts)
  const raw = levels(x, rate, 0.1);
  const from = Math.max(0, raw.findIndex((v) => v > median - 15) / 10 - 0.1);
  // the fade: past the last moment its 4-second level is still within 5 dB of usual
  let end = lv.length - 1;
  while (end > 0 && lv[end]! < median - 5) end--;
  // that level is the mean of the 4 seconds before: the fade may have begun in them
  return { from, to: end / 10 - 4 };
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ar = re[i + k + len / 2]! * wr - im[i + k + len / 2]! * wi;
        const ai = re[i + k + len / 2]! * wi + im[i + k + len / 2]! * wr;
        re[i + k + len / 2] = re[i + k]! - ar;
        im[i + k + len / 2] = im[i + k]! - ai;
        re[i + k] = re[i + k]! + ar;
        im[i + k] = im[i + k]! + ai;
      }
  }
}

const FRAME = 2048;
/** Feature frames a second: what the music sounds like every 0.1 s. */
const FPS = 10;

/** Where feature frame i starts, in samples at the LOOK rate. */
const frameAt = (i: number) => Math.round((i * LOOK) / FPS);

/**
 * What the music sounds like every 0.1 s: its harmony (the twelve pitch classes)
 * and its colour (the energy in 24 bands, low to high), each scaled to unit length
 * (so they say nothing of how loud it is), and how loud it is, in dB.
 */
function sounds(x: Float32Array): { frames: Float32Array[]; db: number[] } {
  const win = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const bands = Array.from({ length: 25 }, (_, i) => 60 * Math.pow(5000 / 60, i / 24));
  const frames: Float32Array[] = [];
  const db: number[] = [];
  for (let n = 0; frameAt(n) + FRAME <= x.length; n++) {
    const s = frameAt(n);
    const re = new Float64Array(FRAME);
    const im = new Float64Array(FRAME);
    let power = 0;
    for (let i = 0; i < FRAME; i++) {
      re[i] = x[s + i]! * win[i]!;
      power += x[s + i]! * x[s + i]!;
    }
    db.push(10 * Math.log10(power / FRAME + 1e-12));
    fft(re, im);
    const chroma = new Float64Array(12);
    const colour = new Float64Array(24);
    for (let k = 1; k < FRAME / 2; k++) {
      const f = (k * LOOK) / FRAME;
      const e = re[k]! * re[k]! + im[k]! * im[k]!;
      if (f >= 55 && f <= 2000) chroma[(Math.round(12 * Math.log2(f / 440)) + 120) % 12] += e;
      const b = bands.findIndex((edge) => edge > f) - 1;
      if (b >= 0 && b < 24) colour[b] += e;
    }
    const v = new Float32Array(36);
    const unit = (part: Float64Array, at: number) => {
      const logs = Array.from(part, (e) => Math.log(1e-9 + e));
      const mean = logs.reduce((p, q) => p + q, 0) / logs.length;
      const len = Math.hypot(...logs.map((l) => l - mean)) || 1;
      logs.forEach((l, i) => (v[at + i] = (l - mean) / len));
    };
    unit(chroma, 0);
    unit(colour, 12);
    frames.push(v);
  }
  return { frames, db };
}

const alike = (p: Float32Array, q: Float32Array) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += p[i]! * q[i]!;
  return s;
};

/** Normalised correlation of x from i and from j, over n samples. */
function correlation(x: Float32Array, i: number, j: number, n: number): number {
  let pq = 0;
  let pp = 0;
  let qq = 0;
  for (let k = 0; k < n; k++) {
    const p = x[i + k]!;
    const q = x[j + k]!;
    pq += p * q;
    pp += p * p;
    qq += q * q;
  }
  return pq / Math.sqrt(pp * qq + 1e-12);
}

/**
 * The loop, in seconds into the full track: the pair of moments (a early, b late)
 * whose last few seconds and whose next few (the crossfade) sound most alike, then
 * lined up to the sample so the two waves meet in step.
 */
function findLoop(look: Float32Array, full: Float32Array, span: { from: number; to: number }) {
  const { frames: f, db } = sounds(look);
  const before = 4 * FPS; // the music leading up to the join
  const after = Math.ceil(XFADE * FPS); // and the crossfade itself
  const width = before + after;
  const last = Math.floor((span.to - XFADE) * FPS) - 1; // the latest b
  const first = Math.ceil(span.from * FPS) + before; // the earliest a
  const lowest = last - LATE * FPS; // the earliest b
  const minGap = MIN_LOOP * FPS;
  const dbSum = [0];
  for (const d of db) dbSum.push(dbSum.at(-1)! + d);
  const levelAt = (i: number) => (dbSum[i + after]! - dbSum[i - before]!) / width;
  let best = { a: 0, b: 0, score: -Infinity, sound: 0 };
  // each gap between a and b in turn, the likeness along it summed once, so every
  // window is a difference of two running totals
  for (let gap = minGap; gap <= last - first; gap++) {
    const aLo = Math.max(first, lowest - gap);
    const aHi = last - gap;
    if (aHi < aLo) continue;
    const base = aLo - before;
    const run = [0];
    for (let i = base; i < aHi + after; i++) run.push(run.at(-1)! + alike(f[i]!, f[i + gap]!));
    for (let a = aLo; a <= aHi; a++) {
      const b = a + gap;
      const sound = (run[a + after - base]! - run[a - before - base]!) / width;
      // a fade, or a swell, is a different sound, however alike the notes
      const level = Math.abs(levelAt(a) - levelAt(b));
      // a little in favour of the longer loop, among near-equals
      const score = sound - 0.03 * level + 0.05 * (gap / (last - first));
      if (score > best.score) best = { a, b, score, sound };
    }
  }
  if (!Number.isFinite(best.score)) throw new Error('The steady part is too short to loop.');

  // in step: slide the early moment (±0.15 s) until its wave best matches the late one's
  const lineUp = (x: Float32Array, rate: number, a: number, b: number, reach: number) => {
    const n = Math.round(rate * 0.5);
    let at = a;
    let top = -Infinity;
    for (let d = -reach; d <= reach; d++) {
      const c = correlation(x, a + d - n, b - n, 2 * n);
      if (c > top) [top, at] = [c, a + d];
    }
    return { at, top };
  };
  const coarse = lineUp(look, LOOK, frameAt(best.a), frameAt(best.b), Math.round(0.15 * LOOK));
  const scale = RATE / LOOK;
  const b = Math.round(frameAt(best.b) * scale);
  const fine = lineUp(full, RATE, Math.round(coarse.at * scale), b, Math.ceil(scale) + 2);
  const x = Math.round(XFADE * RATE);
  return { a: fine.at, b, alike: best.sound, inStep: correlation(full, fine.at, b, x) };
}

function loudness(samples: Float32Array): number {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], {
    input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength),
    maxBuffer: 1 << 26,
  });
  const m = /I:\s+(-?[\d.]+) LUFS/.exec(String(run.stderr).split('Summary:').pop() ?? '');
  if (!m) throw new Error('ffmpeg could not measure the loudness.');
  return Number(m[1]);
}

/** The crossfade's two gains, t from 0 to 1 through it (the game's own, in src/client/audio.ts). */
const fades = (t: number, curve: Loop['curve']): [number, number] =>
  curve === 'gain' ? [1 - t, t] : [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];

/**
 * The join to listen to: 10 seconds into it and 10 out, crossfaded as the game
 * does it, in .cache/music/ (not shipped). If it shows, pick another take.
 */
function hearJoin(track: Track, full: Float32Array, a: number, b: number, curve: Loop['curve']) {
  const x = Math.round(XFADE * RATE);
  const pad = 10 * RATE;
  const out = new Float32Array(pad + x + pad);
  out.set(full.subarray(b - pad, b), 0);
  for (let i = 0; i < x; i++) {
    const [gone, come] = fades((i + 0.5) / x, curve);
    out[pad + i] = full[b + i]! * gone + full[a + i]! * come;
  }
  out.set(full.subarray(a + x, a + x + pad), pad + x);
  mkdirSync(HEAR, { recursive: true });
  const args = ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', `${HEAR}${track}-join.wav`];
  spawnSync('ffmpeg', args, { input: Buffer.from(out.buffer), maxBuffer: 1 << 26 });
}

function ready(track: Track): Loop {
  const src = `${SRC}${track}.mp3`;
  const full = decode(src, RATE);
  const look = decode(src, LOOK);
  const span = steady(look, LOOK);
  const loop = findLoop(look, full, span);
  // the shipped file: from the lead-in to the end of the crossfade (and a breath more)
  const from = Math.round(span.from * RATE);
  const to = Math.min(full.length, loop.b + Math.round(XFADE * RATE) + Math.round(0.25 * RATE));
  const kept = full.slice(from, to);
  const gain = LOUDNESS - loudness(kept);
  const dest = `${OUT}${track}.m4a`;
  const args = ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-'];
  args.push('-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.89:level=false`, '-c:a', 'aac', '-b:a', `${KBPS}k`, '-movflags', '+faststart', dest);
  const run = spawnSync('ffmpeg', args, { input: Buffer.from(kept.buffer, kept.byteOffset, kept.byteLength), maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(`ffmpeg could not write ${dest}: ${run.stderr}`);
  const at = (i: number) => Number(((i - from) / RATE).toFixed(4));
  const out: Loop = { a: at(loop.a), b: at(loop.b), x: XFADE, curve: loop.inStep > 0.5 ? 'gain' : 'power' };
  hearJoin(track, full, loop.a, loop.b, out.curve);
  const mb = statSync(dest).size / 1e6;
  console.log(
    `${track}: plays ${span.from.toFixed(1)}–${span.to.toFixed(1)} s of the track; loops ${out.a.toFixed(1)} → ${out.b.toFixed(1)} s ` +
      `(${(out.b - out.a).toFixed(1)} s round; alike ${(loop.alike / 2).toFixed(2)}, in step ${loop.inStep.toFixed(2)}, ${out.curve} crossfade); ` +
      `${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB; ${mb.toFixed(2)} MB`,
  );
  return out;
}

function main() {
  if (!hasFfmpeg()) throw new Error('npm run music needs ffmpeg (winget install ffmpeg).');
  const missing = TRACKS.filter((t) => !existsSync(`${SRC}${t}.mp3`));
  if (missing.length) throw new Error(`Save the tracks first: ${missing.map((t) => `content/music/${t}.mp3`).join(', ')}.`);
  mkdirSync(OUT, { recursive: true });
  const loops = Object.fromEntries(TRACKS.map((t) => [t, ready(t)])) as Record<Track, Loop>;
  writeFileSync(LOOPS, `${JSON.stringify(loops, null, 2)}\n`);
  console.log(`Wrote public/music/ and src/client/music.json.`);
}

main();
