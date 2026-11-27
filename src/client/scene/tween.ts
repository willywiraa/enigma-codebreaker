// Tiny frame-driven tween runner. Promise based so cinematics read top-down.

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outQuint: (t: number) => 1 - Math.pow(1 - t, 5),
};

interface Job {
  t: number;
  dur: number;
  ease: Ease;
  fn: (k: number) => void;
  done: () => void;
  cancelled?: boolean;
}

const jobs = new Set<Job>();
let timeScale = 1;

/** Speeds up every running and future tween (used to skip cinematics). */
export function setTimeScale(s: number) {
  timeScale = s;
}
export function getTimeScale() {
  return timeScale;
}

export function tween(dur: number, fn: (k: number) => void, e: Ease = ease.inOut): Promise<void> {
  return new Promise((resolve) => {
    if (dur <= 0) {
      fn(1);
      resolve();
      return;
    }
    jobs.add({ t: 0, dur, ease: e, fn, done: resolve });
  });
}

export function wait(sec: number): Promise<void> {
  return tween(sec, () => {}, ease.linear);
}

export function updateTweens(dt: number) {
  const step = dt * timeScale;
  for (const j of [...jobs]) {
    j.t += step;
    const k = Math.min(1, j.t / j.dur);
    j.fn(j.ease(k));
    if (k >= 1) {
      jobs.delete(j);
      j.done();
    }
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
