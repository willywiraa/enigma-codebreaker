// The style kit and the finish every clip gets. Every day has three new
// clips, one per ending, and no clip is ever reused. See docs/weekly-pipeline.md.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** The finished clips, which ship inside the app: public/clips/week-NN/dayD-<ending>.mp4. */
export const CLIPS_DIR = fileURLToPath(new URL('../public/clips/', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

export const loadStyle = (): StyleKit => JSON.parse(readFileSync(new URL('../content/style-kit/style.json', import.meta.url), 'utf8')) as StyleKit;

/** The camera move for a clip: a small fixed set, taken in turn (pass a running clip number). */
export const cameraMove = (style: StyleKit, n: number) => style.video.cameraMoves[n % style.video.cameraMoves.length];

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
