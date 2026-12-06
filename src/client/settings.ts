// Player settings kept on this device: Expert mode, and whether the first-run
// coaching has been shown.
const EXPERT = 'cb.expert';
const COACHED = 'cb.coached';

const read = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const write = (k: string, on: boolean) => {
  try {
    localStorage.setItem(k, on ? '1' : '0');
  } catch {
    /* private mode: the setting lasts this visit only */
  }
};

/** Expert: the old rules. Live clashes off in the week, three mistakes lose the day, free-hand cabling. */
export const isExpert = () => read(EXPERT);
export const setExpert = (on: boolean) => write(EXPERT, on);

/** The ghost finger shows on a player's first intercept only. */
export const isCoached = () => read(COACHED);
export const setCoached = () => write(COACHED, true);

/** The ghost finger walks through part 2's procedure once, then never again. */
const PART2_COACHED = 'cb.coached.part2';
export const isPart2Coached = () => read(PART2_COACHED);
export const setPart2Coached = () => write(PART2_COACHED, true);

/** Training: done or skipped once, it never starts by itself again. */
const TUTORED = 'cb.tutored';
export const isTutored = () => read(TUTORED);
export const setTutored = () => write(TUTORED, true);

/** "Training" on the home screen asks for the tutorial on the next load. Reading the request clears it. */
const TUTORIAL_NEXT = 'cb.tutorial.next';
export const askTutorial = () => write(TUTORIAL_NEXT, true);
export function takeTutorialRequest(): boolean {
  const asked = read(TUTORIAL_NEXT);
  if (asked) write(TUTORIAL_NEXT, false);
  return asked;
}

/** The restart button: the next load goes straight into the intercept. Kept for this tab only; reading it clears it. */
const RESTART = 'cb.restart';
export function askRestart() {
  try {
    sessionStorage.setItem(RESTART, '1');
  } catch {
    /* no storage: the reload just opens on the home screen */
  }
}
export function takeRestart(): boolean {
  try {
    const asked = sessionStorage.getItem(RESTART) === '1';
    sessionStorage.removeItem(RESTART);
    return asked;
  } catch {
    return false;
  }
}

/**
 * Who this device's player is, for the random things that should stay put for
 * them (part 2's visitor): made up once and kept. On Reddit the player's name
 * is used instead, so it's the same on every device.
 */
const PLAYER = 'cb.player';
let player = '';
export function devicePlayer(): string {
  if (player) return player;
  try {
    player = localStorage.getItem(PLAYER) ?? '';
    if (!player) localStorage.setItem(PLAYER, (player = Math.random().toString(36).slice(2, 10)));
  } catch {
    /* private mode: a new one each visit */
  }
  return (player ||= Math.random().toString(36).slice(2, 10));
}
