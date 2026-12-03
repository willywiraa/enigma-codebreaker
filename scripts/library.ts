// The clip library (content/library.json) and the finish every clip gets.
// England and German endings play library clips matched to the day's
// settings; only the unhinged clip is new each day. See docs/weekly-pipeline.md.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Setting, WeekDay } from './week-content';

export interface LibraryClip {
  id: string;
  ending: 'england' | 'german';
  setting: Setting;
  shot: string;
  motion: string;
  /** Path under public/clips/. */
  file: string;
}

export interface StyleKit {
  image: {
    model: string;
    settings: Record<string, unknown>;
    lora: { path: string; scale: number };
    prefix: string;
    negative: string;
    /** The request field the model takes a negative prompt in (empty: the model has none, e.g. FLUX). */
    negativeField: string;
    /** Extra pixels made around the frame and trimmed off (border and corner signatures). */
    overscan?: { side: number; top: number; bottom: number };
  };
  video: { cameraMoves: string[] };
  frame: { width: number; height: number };
  finish: { lut: string; grain: number; vignette: number; audio: boolean; crf: number };
}

export const CLIPS_DIR = fileURLToPath(new URL('../public/clips/', import.meta.url));
export const LIBRARY_RAW = fileURLToPath(new URL('../content/library/raw/', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

export const loadLibrary = (): LibraryClip[] =>
  (JSON.parse(readFileSync(new URL('../content/library.json', import.meta.url), 'utf8')) as { clips: LibraryClip[] }).clips;

export const loadStyle = (): StyleKit => JSON.parse(readFileSync(new URL('../content/style-kit/style.json', import.meta.url), 'utf8')) as StyleKit;

/** Made = its finished file is in public/clips/, ready to ship. */
export const isMade = (c: LibraryClip) => existsSync(CLIPS_DIR + c.file);

/**
 * The library clip each day plays for one ending, over every day in order: a
 * made clip whose setting matches the day's target (England) or decoy
 * (German), never the one the day before played. Undefined while none is made.
 */
export function pickLibrary(days: WeekDay[], ending: 'england' | 'german', library = loadLibrary()): (LibraryClip | undefined)[] {
  const made = library.filter((c) => c.ending === ending && isMade(c));
  let prev: LibraryClip | undefined;
  return days.map((d, i) => {
    const setting = d.part2?.settings[ending];
    const same = made.filter((c) => c.setting === setting);
    const pool = same.length ? same : made;
    if (!pool.length) return (prev = undefined);
    let pick = pool[i % pool.length];
    if (pick === prev && pool.length > 1) pick = pool[(i + 1) % pool.length];
    return (prev = pick);
  });
}

/** The camera move for a clip: a small fixed set, taken in turn. */
export const cameraMove = (style: StyleKit, day: number) => style.video.cameraMoves[day % style.video.cameraMoves.length];

let ffmpegChecked: boolean | null = null;
export function hasFfmpeg() {
  ffmpegChecked ??= spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
  return ffmpegChecked;
}

/**
 * Gives a clip the shared finish: one frame, the colour grade (once
 * finish.cube exists), grain and vignette, no sound unless the kit says so.
 * Without ffmpeg the clip is copied as it is, with a warning.
 */
export function finishClip(src: string, dest: string, style = loadStyle()): 'finished' | 'copied' {
  mkdirSync(dirname(dest), { recursive: true });
  if (!hasFfmpeg()) {
    copyFileSync(src, dest);
    return 'copied';
  }
  const { width: w, height: h } = style.frame;
  const f = style.finish;
  const lut = ROOT + f.lut;
  const filters = [
    `scale=${w}:${h}:force_original_aspect_ratio=increase`,
    `crop=${w}:${h}`,
    existsSync(lut) ? `lut3d=file='${lut.replace(/\\/g, '/').replace(/:/g, '\\:')}'` : '',
    f.grain > 0 ? `noise=alls=${f.grain}:allf=t+u` : '',
    f.vignette > 0 ? `vignette=angle=${f.vignette}` : '',
    'format=yuv420p',
  ].filter(Boolean);
  const args = ['-y', '-loglevel', 'error', '-i', src, '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(f.crf), '-movflags', '+faststart'];
  args.push(...(f.audio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), dest);
  const run = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${src}`);
  return 'finished';
}

export const sizeMb = (path: string) => statSync(path).size / 1_048_576;
