// The style kit, the finish every clip gets, and the size of what ships.
// Every day has three new clips, one per ending, and no clip is ever reused.
// See docs/weekly-pipeline.md.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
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
  video: {
    seconds: number;
    /** Follows each clip's own sound line: what the sound may hold (sounds in the scene, no score, no voices). */
    soundRule: string;
    /** The Flow prompt's last lines, the same on every clip: one shot, the poster look held, no text. */
    hold: string;
  };
  frame: { width: number; height: number };
  /**
   * The encode every clip gets. Grain and the vignette are not in the file: the
   * game draws them over the clip (src/client/style.css, .ending .film), since
   * grain baked into a video costs more bytes than the picture itself.
   */
  finish: {
    lut: string;
    audio: boolean;
    /** x264 quality: higher is smaller. */
    crf: number;
    /** x264 tune: "animation" suits flat poster art. */
    tune: string;
    /** Bitrate ceiling, so a busy clip stays small: 1000 kbps holds 8 seconds to about 1 MB. */
    maxKbps: number;
  };
}

/** The finished clips, which ship inside the app: public/clips/week-NN/dayD-<ending>.mp4. */
export const CLIPS_DIR = fileURLToPath(new URL('../public/clips/', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * The most public/clips/ may hold, in MB. Every app version carries all of it,
 * and Devvit allows about 1 GB for the whole app. Past this, publishing retires
 * the oldest weeks' clips (scripts/week-storage.ts).
 */
export const CLIPS_BUDGET_MB = 300;

/** A week's folder of finished clips. */
export const shippedDir = (week: number, dir = CLIPS_DIR) => `${dir}week-${String(week).padStart(2, '0')}/`;

export const loadStyle = (): StyleKit => JSON.parse(readFileSync(new URL('../content/style-kit/style.json', import.meta.url), 'utf8')) as StyleKit;

/**
 * A clip's whole Flow prompt, to paste as it is: the scene's own camera move, its
 * three beats timed across the clip (start, build, payoff), its sound, then the
 * style kit's rule for the sound and hold on the look. The still gives the first
 * frame, so the prompt describes only what moves and what's heard.
 */
export function flowPrompt(style: StyleKit, scene: { camera: string; beats: string[]; sound: string }) {
  const s = style.video.seconds;
  const [start, build, payoff] = scene.beats;
  const strip = (t: string) => t.trim().replace(/\.$/, '');
  return [
    `${strip(scene.camera)}. Animate this frame as one continuous ${s}-second shot.`,
    `0–2 s: ${start}`,
    `2–5 s: ${build}`,
    `5–${s} s: ${payoff}`,
    `Sound: ${strip(scene.sound)}. ${style.video.soundRule}`,
    style.video.hold,
  ].join('\n');
}

let ffmpegChecked: boolean | null = null;
export function hasFfmpeg() {
  ffmpegChecked ??= spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
  return ffmpegChecked;
}

/**
 * The sound a clip keeps (finish.audio), cut at the clip's length: one loudness
 * for every clip, so a broadside and a foggy river play at the same level beside
 * the game's own sounds, and a short fade at the end, so the cut never clicks.
 * The clip's length isn't known here, so the fade goes on the start of the
 * reversed sound. loudnorm works at 192 kHz, so the sound comes back to 48 kHz.
 */
const audioFilters = (seconds: number) => [
  `atrim=0:${seconds}`,
  'asetpts=PTS-STARTPTS',
  'loudnorm=I=-18:TP=-2:LRA=11',
  'aresample=48000',
  'areverse',
  'afade=t=in:d=0.35',
  'areverse',
];

/**
 * Gives a clip the shared finish: one frame, the colour grade (once
 * finish.cube exists), at most video.seconds long, its sound evened out if the
 * kit keeps sound, and a lean encode with a bitrate ceiling. Without ffmpeg the
 * clip is copied as it is, with a warning.
 */
export function finishClip(src: string, dest: string, style = loadStyle()): 'finished' | 'copied' {
  mkdirSync(dirname(dest), { recursive: true });
  if (!hasFfmpeg()) {
    copyFileSync(src, dest);
    return 'copied';
  }
  const f = style.finish;
  const filters = [...frameFilters(style), 'format=yuv420p'];
  const args = ['-y', '-loglevel', 'error', '-i', src, '-t', String(style.video.seconds), '-vf', filters.join(',')];
  args.push('-c:v', 'libx264', '-preset', 'slow', '-tune', f.tune, '-crf', String(f.crf));
  args.push('-maxrate', `${f.maxKbps}k`, '-bufsize', `${f.maxKbps * 2}k`, '-movflags', '+faststart');
  args.push(...(f.audio ? ['-af', audioFilters(style.video.seconds).join(','), '-c:a', 'aac', '-b:a', '96k'] : ['-an']), dest);
  const run = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${src}`);
  return 'finished';
}

/**
 * An ending's still, shipped in place of its clip until the clip is made: the
 * clip's frame and colour grade, as a small JPEG (about 0.1–0.3 MB). Returns
 * false without ffmpeg, and that ending shows its card alone.
 */
export function finishStill(src: string, dest: string, style = loadStyle()): boolean {
  if (!hasFfmpeg()) return false;
  mkdirSync(dirname(dest), { recursive: true });
  const args = ['-y', '-loglevel', 'error', '-i', src, '-vf', frameFilters(style).join(','), '-frames:v', '1', '-q:v', '5', dest];
  const run = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${src}`);
  return true;
}

/** Where in a clip its feed picture comes from: the middle of the prompt's build beat (2–5 s), where something big happens. */
export const POSTER_AT_SECONDS = 3;

/**
 * A finished clip's picture for the Reddit feed card (src/client/splash.ts): one
 * frame at POSTER_AT_SECONDS, small, saved beside the clip as a .jpg. The card
 * shows the day's three endings side by side, so it never needs the full size.
 */
export function posterFrom(clip: string, dest: string): boolean {
  if (!hasFfmpeg()) return false;
  const args = ['-y', '-loglevel', 'error', '-ss', String(POSTER_AT_SECONDS), '-i', clip, '-frames:v', '1', '-vf', 'scale=360:640', '-q:v', '4', dest];
  const run = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${clip}`);
  return true;
}

/** The frame (scaled and cropped to fill it) and the colour grade, once finish.cube exists: the same for a clip and a still. */
function frameFilters(style: StyleKit): string[] {
  const { width: w, height: h } = style.frame;
  const lut = ROOT + style.finish.lut;
  return [
    `scale=${w}:${h}:force_original_aspect_ratio=increase`,
    `crop=${w}:${h}`,
    existsSync(lut) ? `lut3d=file='${lut.replace(/\\/g, '/').replace(/:/g, '\\:')}'` : '',
  ].filter(Boolean);
}

export const sizeMb = (path: string) => statSync(path).size / 1_048_576;

/** Everything under a folder, in MB. */
export function folderMb(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).reduce((sum, f) => {
    const p = `${dir}${f}`;
    return sum + (statSync(p).isDirectory() ? folderMb(`${p}/`) : sizeMb(p));
  }, 0);
}

/** The weeks with finished clips in public/clips/, oldest first, and what each takes. */
export function shippedWeeks(dir = CLIPS_DIR): { week: number; mb: number }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => Number(f.match(/^week-(\d+)$/)?.[1]))
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
    .map((week) => ({ week, mb: folderMb(shippedDir(week, dir)) }));
}
