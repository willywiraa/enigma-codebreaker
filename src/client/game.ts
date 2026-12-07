// Game flow: home (inspect the machine) → intro → the day's puzzles → finale
// → result. The machine is the stage for every beat.
//
// classic: slide the crib → watch the run → fix 2–3 swapped letters.
// week (the default): each day chains 2–4 puzzle types in Bletchley's order —
//   crib hunt → menu loop → [the machine run] → rotor turnover → cryptogram —
//   with three mistakes allowed across the whole day before the intercept is lost.
import * as THREE from 'three';
import type { ChatterItem, DayStats, PostedResponse, SharePreviewResponse } from '../shared/api';
import { decipher, encipher, MAX_CODED } from '../shared/coded';
import { Enigma, QWERTZ_ROWS, chr, idx, kickLetter, lettersOnly, type EnigmaKey, type KeyStroke, type RotorName } from '../shared/enigma';
import { ENDINGS, ENDING_NAME, ENDING_OF, endingSplit, lineFor, messageKey, printPart2, routeFor, spaced, windowLetters, type Ending, type Route } from '../shared/endings';
import { resultSummary, STAGE_LABEL } from '../shared/progress';
import { CREATURES, MISCHIEFS, visitFor, type Visit } from '../shared/creatures';
import { dayIndex, dayStages, epochFor, type Mode, type Part2, type Puzzle, type StageKind } from '../shared/puzzle';
import { mulberry32, seedOf } from '../shared/rng';
import { isMuted, music, setMuted, sfx, unlockAudio, whir } from './audio';
import { EnigmaMachine } from './scene/machine';
import { SHOTS, Stage } from './scene/stage';
import { getTimeScale, setTimeScale, wait } from './scene/tween';
import { currentStreak, rankFor, recordResult, resultFor, totalBreaks, type DayResult } from './storage';
import { track } from './track';
import { fmtClock, h, icons } from './ui/dom';
import { MenuBoard } from './ui/menu';
import { RotorPicker } from './ui/rotorpick';
import { CribRule, DecryptTape } from './ui/tape';
import { coach, dismissCoach } from './ui/coach';
import { Guide, LINK, NO, SWAP, YES, stack, tiles, type GuideStep } from './ui/guide';
import { Operator, type Wheels } from './ui/operator';
import { CreatureActor, loadCreature, type CreatureModels } from './scene/creature';
import { CreatureVisit, type Harm } from './ui/creature';
import { Part2Slip, part2Step } from './ui/part2';
import { playEnding } from './ui/ending';
import { askRestart, askTutorial, devicePlayer, isCoached, isExpert, isPart2Coached, setCoached, setExpert, setPart2Coached, setTutored } from './settings';

type State = 'home' | 'intro' | 'crib' | 'menu' | 'run' | 'turnover' | 'patch' | 'finale' | 'part2' | 'result';
const CABLES = 10;
const MISTAKES = 3;
const LABEL = STAGE_LABEL;

/** Playing on Reddit: the day's community and its coded thread (null in plain local play). */
export interface Social {
  username: string | null;
  stats: DayStats;
  chatter: ChatterItem[];
  coded(text: string): Promise<PostedResponse>;
  /** The result exactly as Share would post it. Posts nothing. */
  sharePreview(): Promise<SharePreviewResponse>;
  /** Posts the result as the player, after they've confirmed it. */
  share(): Promise<PostedResponse>;
}
const KICK = kickLetter;
const ROTOR_NAMES: RotorName[] = ['I', 'II', 'III', 'IV', 'V'];
/** The wheels in the machine on the home screen: not the day's, so trying the keys gives nothing away. */
const PRACTICE: Wheels = { rotors: ['I', 'II', 'III'], rings: [0, 0, 0] };
/** "an R", "a B": the article for a letter's spoken name. */
const an = (L: string) => ('AEFHILMNORSX'.includes(L) ? 'an' : 'a');

/** Out of training, into today's intercept: the page loads again (without ?tutorial, if it was opened that way). */
function leaveTraining() {
  const u = new URL(location.href);
  u.searchParams.delete('tutorial');
  location.replace(u.toString());
}

/**
 * Local testing: ?creature=seagull (cat, pigeon) and ?mischief=rotors (keys,
 * steal, cable) choose part 2's visitor; ?creature=none sends none. Compiled
 * out of the Reddit build.
 */
const DEV_VISIT: Partial<Visit> | 'none' = (() => {
  if (!import.meta.env.DEV) return {};
  const q = new URLSearchParams(location.search);
  if (q.get('creature') === 'none') return 'none';
  return { creature: CREATURES.find((k) => k === q.get('creature')), mischief: MISCHIEFS.find((k) => k === q.get('mischief')) };
})();

/** A letter that couldn't be typed (its key is gone): the gap it leaves in the print. */
const GAP = '–';

/** Part 2's helper (the first-time coach, or training's guide): told the step after every key and notch, stopped at Print. */
interface Part2Help {
  at(n: number): void;
  stop(): void;
}
const NO_HELP: Part2Help = { at() {}, stop() {} };

/** Pencil strokes, drawn by hand: a tick for a right move, a cross for a slip. */
const TICK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 10.6c1.5 1.3 2.7 2.8 3.9 4.9C9.4 10.4 12.4 6.6 16.8 3.4"/></svg>';
const CROSS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.4 4.2c3.6 3.5 7.4 7.6 11 11.9M15.6 3.8C11.8 7.4 7.6 11.9 4 16.2"/></svg>';

/**
 * The day's moves on the result card, marked in pencil the way a Hut log was:
 * an ink tick for each right move, a red cross for each slip, each a little
 * askew. (The copied result keeps the 🟩/🟥 squares, which read everywhere.)
 */
function trailMarks(trail: string): HTMLElement {
  const moves = [...trail].filter((m) => m === '🟩' || m === '🟥');
  const slips = moves.filter((m) => m === '🟥').length;
  return h(
    'div',
    { class: 'trail', role: 'img', 'aria-label': `Every move in order: ${moves.length - slips} right, ${slips} slip${slips === 1 ? '' : 's'}` },
    ...moves.map((m, i) =>
      h('span', {
        class: m === '🟩' ? 'mark ok' : 'mark slip',
        style: `--tilt:${((i * 37) % 13) - 6}deg;--lift:${((i * 53) % 5) - 2}px`,
        html: m === '🟩' ? TICK : CROSS,
      }),
    ),
  );
}

export class Game {
  private state: State = 'home';
  private ui = document.getElementById('ui')!;
  private plain: string;
  private replay: boolean;
  // stats
  private elapsed = 0;
  private misdrops = 0;
  private wasted = 0;
  private player = new Set<string>();
  private selected: string | null = null;
  private lastCorrect = 0;
  // week mode
  private stages: StageKind[];
  private seq: (StageKind | 'run')[];
  private wrong = 0;
  private trail = '';
  private solved = 0;
  private busy = false;
  private over = false;
  private stageDone: (() => void) | null = null;
  private noisy: KeyStroke[] = [];
  /** Turnover: the intercept read with the right rotor, for spotting noise. */
  private truth: KeyStroke[] = [];
  /** Turnover: the machine's last read (the first, then each test run). */
  private lastRun: KeyStroke[] = [];
  /** Turnover: the rotor in the right-hand slot, and the one the tape was last read with. */
  private installed: RotorName | null = null;
  private testedWith: RotorName | null = null;
  private turnoverDone: (() => void) | null = null;
  private menu: MenuBoard | null = null;
  private picker: RotorPicker | null = null;
  private chatterEl: HTMLElement | null = null;
  private reviewing = false; // opened the result from home, without replaying
  private slip: { no: string; date: string; op: string };
  // relaxed play (the default) and help
  private expert = isExpert();
  private coaching = !isCoached();
  private helps = 0;
  private slips = 0;
  private helpLevel = 0;
  private helpState: State = 'home';
  private helpBtn!: HTMLButtonElement;

  // dom
  private homeTop!: HTMLElement;
  private homeBottom!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private hintBar!: HTMLElement;
  private hintEl!: HTMLElement;
  private stepEls: HTMLElement[] = [];
  /** The step names' strip: on a narrow screen it clips, and slides to keep the current step in view. */
  private stepNames!: HTMLElement;
  private timerEl!: HTMLElement;
  private skipEl!: HTMLElement;
  private readout!: HTMLElement;
  private crib: CribRule;
  private tape: DecryptTape;
  private resultEl: HTMLElement | null = null;
  private pill: HTMLElement | null = null;
  private operator: Operator;
  private resultShot = 0;
  /** The result card's two results (the day's best, this play), kept to show it again after a retry. */
  private shown: { best: DayResult; now: DayResult } | null = null;
  /** The latest part 2 retry: shown on the result card, never scored. */
  private retry: { ending: Ending; route: Route } | null = null;
  private thumbMarks: HTMLElement[] = [];
  // training (the tutorial): a guide points at every move
  private guide: Guide | null = null;
  /** The tutorial's endings reached so far, for its end card. */
  private tutSeen = new Set<Ending>();
  /** The guide walks part 2 through once; a retry is the player's own. */
  private tutGuided = false;
  private tutFinished = false;
  /** Training: the cables lesson has been given. */
  private tutCabled = false;

  constructor(
    private stage: Stage,
    private machine: EnigmaMachine,
    private p: Puzzle,
    private day: number,
    private dateLabel: string,
    private mode: Mode = 'classic',
    private social: Social | null = null,
    /** Training: the tutorial intercept, guided move by move, never scored. */
    private tutorial = false,
  ) {
    this.plain = lettersOnly(p.plaintext);
    this.replay = !tutorial && !!resultFor(day);
    if (tutorial) {
      this.expert = false;
      this.coaching = false;
      this.ui.classList.add('tut');
      this.guide = new Guide(this.ui);
    }
    this.stages = this.week ? (dayStages(p) ?? ['cryptogram']) : ['crib', 'cryptogram'];
    this.seq = this.week
      ? [...this.stages.filter((s) => s === 'crib' || s === 'menu'), 'run', ...this.stages.filter((s) => s === 'turnover' || s === 'cryptogram')]
      : ['crib', 'run', 'cryptogram'];
    this.slip = tutorial ? { no: 'TRAINING', date: '', op: p.operator.callSign } : { no: '', date: dateLabel.toUpperCase(), op: p.operator.callSign };
    const startPos = p.cribPos < (p.cipher.length - p.crib.length) / 2 ? p.cipher.length - p.crib.length : 0;
    // nothing lights up by itself: spotting a letter on its twin is the puzzle
    this.crib = new CribRule(p.cipher, p.crib, startPos, tutorial ? `Training · from ${p.operator.callSign}` : `from ${p.operator.callSign}`);
    this.tape = new DecryptTape(p.plaintext, p.cribPos, p.crib.length, 'Decrypt');
    this.operator = new Operator(machine, stage);
    this.operator.onFirstUse = () => track('machine_operate', { from: this.state });
    this.buildHome();
    this.buildHud();
    this.ui.append(this.crib.el, this.tape.el);
    this.crib.onLock = (pos, clashes) => this.onCribLock(pos, clashes);
    this.crib.onColumnTap = (pos, col, twin) => this.onCribColumn(pos, col, twin);
    this.tape.onLetterTap = (L) => this.state === 'patch' && this.expert && this.onSocket(L);
    this.tape.onCellTap = (i) => this.state === 'patch' && !this.expert && this.onTypoTap(i);

    stage.onTap = (ray) => this.onTap(ray);
    stage.onHover = (ray) => {
      const part = this.operator.hover(ray);
      const over = !!ray && this.state === 'home' && ray.intersectObject(machine.group, true).length > 0;
      stage.renderer.domElement.style.cursor = part ? ('rotor' in part ? 'ns-resize' : 'pointer') : over ? 'pointer' : '';
    };
    // while the machine is being inspected, its keys and thumbwheels work
    stage.onGrab = (ray) => this.operator.grab(ray);
    stage.onWheel = (ray, e) => this.operator.wheel(ray, e);
    stage.onFrame((dt) => this.frame(dt));
    // tap anywhere to hurry a cinematic along (not in training: it shows the machine at its own pace)
    window.addEventListener('pointerdown', () => {
      if (this.tutorial) return;
      if (this.state === 'intro' || this.state === 'run' || this.state === 'finale') setTimeScale(Math.max(getTimeScale(), 3.5));
    });
    if (this.replay) machine.setSlip({ ...this.slip, stamp: resultFor(day)?.lost ? 'LOST' : 'BROKEN' });
    this.enterHome(false);
    if (tutorial) this.guide!.show({ target: this.playBtn.querySelector<HTMLElement>('.play-disc'), say: 'Start here', dim: false });
  }

  private get week() {
    return this.mode === 'week';
  }

  // =================================================================== home
  private buildHome() {
    const sound = h('button', { class: 'icon-btn', 'aria-label': 'Sound', html: isMuted() ? icons.mute : icons.sound });
    sound.addEventListener('click', () => {
      setMuted(!isMuted());
      sound.innerHTML = isMuted() ? icons.mute : icons.sound;
    });
    const modeBtn = h('button', { class: 'mode-btn', title: 'Expert: no marked spots, no letter picker, three mistakes lose the day' });
    const showMode = () => {
      modeBtn.textContent = this.expert ? 'Expert' : 'Relaxed';
      modeBtn.setAttribute('aria-pressed', String(this.expert));
    };
    showMode();
    modeBtn.addEventListener('click', () => {
      this.expert = !this.expert;
      setExpert(this.expert);
      showMode();
    });
    // training again, for a returning player: the tutorial loads in place of today's intercept
    const train = this.week ? h('button', { class: 'icon-btn train-btn', 'aria-label': 'Training', title: 'Training: a guided intercept' }, '?') : null;
    train?.addEventListener('click', () => {
      askTutorial();
      location.reload();
    });
    this.homeTop = h(
      'div',
      { class: 'home-top fade' },
      h(
        'div',
        {},
        h('div', { class: 'brand' }, 'CODEBREAKER'),
        this.tutorial
          ? h('div', { class: 'issue' }, 'Training')
          : h('div', { class: 'issue' }, `${this.dateLabel}${this.week ? '' : ' · classic'}`, this.dayPicker()),
      ),
      this.tutorial ? h('div', { class: 'home-tools' }, this.skipButton(), sound) : h('div', { class: 'home-tools' }, modeBtn, train, sound),
    );
    const done = resultFor(this.day);
    // the home screen is the machine and the play button: no docket of stats.
    // A player who finished today on Reddit gets one way back to their result and the thread.
    this.homeBottom = h('div', { class: 'home-bottom fade' }, this.operator.el, this.social && done && !this.tutorial ? this.threadButton() : null);
    this.playBtn = h(
      'button',
      { class: 'play-anchor fade', 'aria-label': 'Decode the intercept' },
      h('div', { class: 'play-disc', html: icons.play }),
      h('div', { class: 'play-label' }, this.tutorial ? 'Start training' : done ? 'Replay intercept' : 'Decode intercept'),
    );
    this.playBtn.addEventListener('click', () => this.start());
    this.ui.append(this.homeTop, this.homeBottom, this.playBtn);
  }

  /** Leaves training for good (it never starts by itself again) and loads today's intercept. */
  private skipButton() {
    const b = h('button', { class: 'tut-skip' }, 'Skip tutorial');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      setTutored();
      track('tutorial_skip', { at: this.state });
      leaveTraining();
    });
    return b;
  }

  /**
   * Local play-testing only: step to the previous or next intercept (?day=N).
   * It stops at today, so a tap never plays a day that hasn't come; a dev
   * checking an upcoming day types ?day=N by hand. (On Reddit a post only
   * opens on its day: src/server/api.ts whichDay.)
   */
  private dayPicker() {
    if (!import.meta.env.DEV || this.social) return null;
    const today = dayIndex(Date.now(), epochFor(this.mode));
    const link = (label: string, day: number) => {
      const q = new URLSearchParams(location.search);
      q.set('day', String(day + 1));
      return h('a', { class: 'day-step', href: `?${q}`, title: `Intercept No. ${day + 1}` }, label);
    };
    return h('span', { class: 'day-steps' }, this.day > 0 ? link('‹', this.day - 1) : null, this.day < today ? link('›', this.day + 1) : null);
  }

  /** Finished today (on Reddit): the result card and the coded thread, without replaying. */
  private threadButton() {
    const read = h('button', { class: 'btn ghost light thread-btn' }, this.social!.chatter.length ? 'Read the thread' : 'Your result');
    read.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openResultFromHome();
    });
    return read;
  }

  /** A returning player reads the result card and thread without replaying. */
  private openResultFromHome() {
    const done = resultFor(this.day);
    if (!done || this.state !== 'home') return;
    this.operate(false);
    this.reviewing = true;
    this.solved = done.lost ? 0 : this.stages.length;
    this.showHome(false);
    this.state = 'result';
    this.showResult(done, done);
    this.frameResult(this.resultEl!.offsetHeight + 24, true, 1.2);
  }

  private enterHome(fly = true) {
    this.state = 'home';
    music('start');
    this.showHome(true);
    this.operate(true);
    const safe = { top: 70, bottom: this.homeBottom.offsetHeight + 24 };
    // free orbit only while still home: a quick start (or a fast tap on play) may have left already
    const orbit = (autoRotate: boolean) => this.state === 'home' && this.stage.setOrbit(true, autoRotate);
    if (fly) void this.stage.fly(SHOTS.home, 1.4, safe).then(() => orbit(true));
    else {
      this.stage.setSafeArea(safe.top, safe.bottom);
      void this.stage.fly(SHOTS.home, 0.01).then(() => orbit(false));
    }
  }

  private showHome(on: boolean) {
    for (const el of [this.homeTop, this.homeBottom, this.playBtn]) el.classList.toggle('hidden', !on);
  }

  /**
   * Inspecting the machine: its keys and thumbwheels work like the real thing.
   * At home it holds practice wheels; once the intercept is over, the day's key.
   */
  private operate(on: boolean) {
    if (!on) return this.operator.disable();
    const home = this.state === 'home';
    const touch = matchMedia('(pointer: coarse)').matches;
    const windows = this.p.key.positions.map((p) => chr(p)).join(' ');
    this.operator.enable(
      home ? PRACTICE : this.p.key,
      home
        ? `Drag to inspect · ${touch ? 'tap the keys to try them' : 'type to try the keys'}`
        : `Today's key is in · set the windows to <b>${windows}</b> · ${touch ? 'tap the keys' : 'type'} to encipher`,
    );
    this.operator.el.classList.toggle('floating', !home);
    if (!home) this.ui.append(this.operator.el);
  }

  // ==================================================================== hud
  private buildHud() {
    const names = this.week ? this.seq.map((s) => LABEL[s]) : ['Crib', 'Machine', 'Cables'];
    if (this.p.part2) names.push('Part\u00a02');
    const steps = h('div', { class: 'steps' });
    this.stepNames = h('div', { class: 'steps-names' });
    names.forEach((n, i) => {
      if (i) this.stepNames.append(h('i'));
      const s = h('span', {}, n);
      this.stepEls.push(s);
      this.stepNames.append(s);
    });
    steps.append(this.stepNames);
    window.addEventListener('resize', () => this.keepStepInView());
    this.timerEl = h('span', { class: 'timer' }, '0:00');
    this.helpBtn = h('button', { class: 'help-btn hidden' }, 'Help');
    this.helpBtn.addEventListener('click', () => this.help());
    steps.append(h('div', { class: 'steps-tools' }, this.restartButton(), this.helpBtn, this.timerEl, this.tutorial ? this.skipButton() : null));
    this.hintEl = h('div', { class: 'hint' });
    this.hintBar = h('div', { class: 'hint-bar fade hidden' }, steps, this.hintEl);
    this.skipEl = h('div', { class: 'skip-hint fade hidden' }, 'tap to hurry the machine');
    this.readout = h('div', { class: 'readout fade hidden' });
    this.ui.append(this.hintBar, this.skipEl, this.readout);
  }

  /**
   * Starts the intercept over, fast: a tap arms it, a second tap within a few
   * seconds reloads the page straight into the intercept (no home screen, the
   * intro hurried). Two taps, so a stray one never throws away a run.
   */
  private restartButton() {
    const b = h('button', { class: 'restart-btn', 'aria-label': 'Restart', title: 'Start over', html: icons.restart });
    b.append(h('span', {}, 'Restart?'));
    let armed = 0;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!armed) {
        b.classList.add('armed');
        armed = window.setTimeout(() => {
          b.classList.remove('armed');
          armed = 0;
        }, 3000);
        return;
      }
      track('restart', { at: this.state, day: this.day, tutorial: this.tutorial });
      askRestart();
      if (this.tutorial) askTutorial(); // back into training, however it was opened
      location.reload();
    });
    return b;
  }

  /** After the restart button's reload: straight into the intercept, the intro hurried along. */
  quickStart() {
    void this.start(true);
    setTimeScale(3.5);
    // a reload loses the tap that lets a page make sound: the next tap or key brings it back (main.ts)
  }

  private hint(html: string) {
    this.hintEl.innerHTML = html;
    this.hintEl.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }

  /** Marks puzzle step i on (0 = the first step). */
  private step(on: number) {
    this.stepEls.forEach((el, k) => {
      el.classList.toggle('on', k === on);
      el.classList.toggle('done', k < on);
    });
    this.keepStepInView();
  }

  /** On a narrow screen the step names clip: slide them so the current one shows, and fade the cut edges. */
  private keepStepInView() {
    const box = this.stepNames;
    const cur = this.stepEls.find((el) => el.classList.contains('on'));
    box.scrollLeft = cur ? Math.max(0, cur.offsetLeft + cur.offsetWidth + 20 - box.clientWidth) : 0;
    box.classList.toggle('cut-l', box.scrollLeft > 0);
    box.classList.toggle('cut-r', box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
  }

  private stepTo(s: StageKind | 'run') {
    this.step(this.seq.indexOf(s));
  }

  private cinematic(on: boolean) {
    this.skipEl.classList.toggle('hidden', !on || this.tutorial);
    if (!on) setTimeScale(1);
  }

  private safeFor(panel: HTMLElement | null) {
    const top = this.hintBar.getBoundingClientRect().bottom + 8;
    const bottom = panel ? panel.offsetHeight + 24 : 30;
    return { top, bottom };
  }

  // ============================================================== the run
  /** Into the intercept. Quick (after a restart) waits for a tap before making sound (main.ts): sounds made before it would all play at once. */
  private async start(quick = false) {
    if (this.state !== 'home') return;
    this.operate(false);
    this.state = 'intro';
    if (!quick) unlockAudio();
    music('gameplay');
    if (this.tutorial) {
      this.guide!.clear();
      track('tutorial_start');
    } else track('intercept_open', { day: this.day, replay: this.replay, expert: this.expert });
    this.timerEl.style.display = this.expert ? '' : 'none';
    this.tape.setDefaultNote(this.expert ? 'tap a letter to pick its socket' : 'tap a wrong letter to fix it');
    this.showHome(false);
    this.stage.setOrbit(false);
    this.hintBar.classList.remove('hidden');
    this.step(0);
    this.hint(`Intercept from <em>${this.p.operator.callSign}</em>. Bringing the machine up…`);
    this.cinematic(true);

    // the machine wakes: lamps ripple across the board, rotors spin to A A A
    sfx.wake();
    this.machine.startSpin();
    const order = QWERTZ_ROWS.join('');
    const wave = (async () => {
      for (const L of order) {
        this.machine.flashLamp(L, 0.14);
        await wait(0.028);
      }
    })();
    const flight = this.stage.fly(SHOTS.crib, 1.8, this.safeFor(this.crib.el));
    await wait(0.7);
    await Promise.all([this.machine.landRotors([0, 0, 0], 1.0).then(() => sfx.step()), wave, flight]);

    if (this.week) return void this.playWeek();

    this.crib.show(true);
    await this.crib.typeIn();
    this.cinematic(false);
    this.state = 'crib';
    this.hint(this.cribHint());
    this.coachCrib();
  }

  private cribHint() {
    const { callSign, crib } = this.p.operator;
    const cost = this.week && this.expert ? ` A wrong lock costs one of ${MISTAKES} mistakes.` : '';
    return `${callSign} always sends <em>${crib}</em>. Enigma never turns a letter into itself, so the crib can't sit where a letter lands on its twin. Find the one spot with no twins and press <em>Lock</em>.${cost}`;
  }

  /** First run: point at a real twin under the crib, so the rule clicks at once. */
  private coachCrib() {
    if (this.tutorial) return void this.tutCrib();
    if (!this.coaching) return;
    const at = this.crib.spot;
    const twin = this.crib.clashesAt(at)[0];
    if (twin === undefined) return void coach(this.crib.lockBtn, 'No letter sits on its twin here? Then lock it.');
    const L = this.p.crib[twin];
    coach(this.crib.cellAt(at + twin), `This ${L} sits on ${an(L)} ${L}. Tap it to rule this spot out.`);
  }

  /** A tap on a crib column: a twin rules its spot out for free; anything else is just a look. */
  private onCribColumn(pos: number, col: number, twin: boolean) {
    if (this.state !== 'crib') return;
    const top = this.p.cipher[pos + col];
    const bottom = this.p.crib[col];
    if (!twin) return this.hint(`${top} over ${bottom}: not twins. Look for a letter sitting on the same letter.`);
    sfx.clash();
    track('crib_ruled_out', { pos });
    const open = this.crib.openSpots();
    if (open.length === 1) {
      this.crib.moveTo(open[0], true);
      if (this.tutorial) void this.tutLock(bottom);
      return this.hint(`<span class="bad">${bottom} over ${bottom}.</span> Every other spot is out: only one is left. Press <em>Lock</em>.`);
    }
    this.hint(`<span class="bad">${bottom} over ${bottom}.</span> That spot is out. ${open.length} spots left: slide on.`);
  }

  private onCribLock(pos: number, clashes: number[]) {
    if (this.state !== 'crib') return;
    dismissCoach();
    if (clashes.length) {
      this.misdrops++;
      sfx.clash();
      this.crib.shake();
      track('crib_misdrop', { pos });
      if (this.miss()) return;
      if (this.tutorial) {
        // locked on the twin's spot: slide on to the one left, and lock there
        const open = this.crib.openSpots();
        if (open.length === 1) {
          this.crib.moveTo(open[0], true);
          void this.tutLock(this.p.crib[clashes[0]]);
        }
      }
      const L = this.p.crib[clashes[0]];
      const parts = [
        `<span class="bad">${L} over ${L}.</span> A letter can't encrypt to itself, so the crib can't sit here.`,
        clashes.length > 1 ? `${clashes.length} twins.` : '',
        this.stakes(),
      ];
      this.hint(parts.filter(Boolean).join(' '));
      return;
    }
    sfx.lock();
    this.crib.lock();
    this.guide?.clear();
    track('crib_locked', { pos, misdrops: this.misdrops });
    if (this.week) {
      this.trail += '🟩';
      this.finishStage();
    } else void this.runMachine();
  }

  private async runMachine() {
    this.state = 'run';
    this.stepTo('run');
    this.cinematic(true);
    const { key, given } = this.p;
    const turnover = this.week && this.stages.includes('turnover');
    if (this.week) {
      this.tutSay('The Bombe tries every setting');
      this.hint(
        this.stages.includes('menu')
          ? `Menu closed. The Bombe runs it against every rotor setting…`
          : this.stages.includes('crib')
            ? `Crib locked at letter ${this.p.cribPos + 1}. The machine tests every rotor setting against it…`
            : `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>. The machine tests every rotor setting against it…`,
      );
    } else
      this.hint(
        `Crib locked at letter ${this.p.cribPos + 1}. The Bombe tries every rotor setting against it. A wrong setting contradicts itself and lights every wire…`,
      );
    await wait(0.7);
    this.crib.show(false);
    await Promise.all([this.stage.fly(SHOTS.rotors, 1.3, this.safeFor(null)), this.machine.openCover(true, 1.1)]);

    // ----- the run: rotors whirl and a counter races. Like the Bombe's test
    // wires, a wrong setting lights lamps all over the board (a contradiction);
    // the stop lights just one.
    const stopWhir = whir();
    this.machine.startSpin();
    this.readout.classList.remove('hidden');
    let flicker = true;
    let lit: string[] = [];
    const chatter = (async () => {
      while (flicker) {
        for (const L of lit) this.machine.lamp(L, false);
        lit = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(() => Math.random() < 0.45);
        for (const L of lit) this.machine.lamp(L, true);
        if (Math.random() < 0.25) this.machine.pressKey(chr(Math.floor(Math.random() * 26)), 0.05);
        await wait(0.07);
      }
      for (const L of lit) this.machine.lamp(L, false);
    })();
    const total = 60 * 17576;
    const t0 = { v: 0 };
    const counter = (async () => {
      const dur = 3.4;
      let t = 0;
      while (t < dur) {
        await wait(0.05);
        t += 0.05;
        t0.v = Math.floor(total * Math.pow(Math.min(1, t / dur), 1.6));
        this.readout.innerHTML = `<div class="big">${t0.v.toLocaleString('en-GB')}</div><div class="small">settings tested · every one contradicts</div>`;
      }
    })();
    await counter;
    flicker = false;
    await chatter;
    stopWhir();
    await this.machine.landRotors(key.positions, 2.0);
    sfx.thunk();
    // the stop: one wire stays lit on its own, and it names a plugboard pair
    const [wire, partner] = given[0] ?? 'AA';
    this.machine.lamp(partner, true);
    const letters = key.positions.map((p) => chr(p)).join(' ');
    // on a turnover day the right-hand rotor is the puzzle, so keep it hidden
    const names = turnover ? `${key.rotors[0]} · ${key.rotors[1]} · ?` : key.rotors.join(' · ');
    this.readout.innerHTML = `<div class="big">${letters}</div><div class="small">stop · rotors ${names}</div>`;
    await this.tutTeach({
      say: this.stages.includes('menu') ? 'Only this setting fits the loop' : 'Only this setting fits the crib',
      pic: tiles(letters.replace(/ /g, ''), 'lit'),
    });
    this.hint(
      turnover
        ? `<em>Stop.</em> At <em>${letters}</em> the crib holds together, but the right-hand rotor's turnover notch is still unknown. One lamp stays lit on its own: <em>${wire}</em> is cabled to <em>${partner}</em>. The run gives up most of the plugboard this way.`
        : `<em>Stop.</em> At <em>${letters}</em> the crib holds together. One lamp stays lit on its own: <em>${wire}</em> is cabled to <em>${partner}</em>. The run gives up most of the plugboard this way.`,
    );
    await wait(2.4);
    this.machine.lamp(partner, false);
    this.readout.classList.add('hidden');

    // ----- recovered cables snake into the plugboard
    await Promise.all([this.machine.openCover(false, 0.7), this.stage.fly(SHOTS.plugboard, 1.3, this.safeFor(this.tape.el))]);
    this.tape.setCables(0, 0, CABLES);
    this.tape.show(true);
    this.tape.clear();
    const plugging: Promise<void>[] = [];
    for (let i = 0; i < given.length; i++) {
      plugging.push(this.machine.addCable(given[i], 'given').then(() => sfx.plugIn()));
      this.tape.setCables(i + 1, 0, CABLES);
      await wait(0.45);
    }
    await Promise.all(plugging);
    this.hint(`<em>${given.length} of ${CABLES}</em> cables recovered. Let the machine read the intercept with them.`);
    const [ga, gb] = given[0] ?? 'AB';
    await this.tutTeach({ say: `Cables swap letters: ${given.length} of ${CABLES} found`, pic: tiles(ga) + SWAP + tiles(gb) });
    await wait(0.6);

    // ----- the machine types the intercept, lamps spell the partial decrypt
    this.tutSay('The machine reads it');
    await this.stage.fly(SHOTS.typing, 1.2, this.safeFor(this.tape.el));
    this.noisy = await this.typeThrough({ ...key, plugs: [...given, ...this.player] }, 0.14, { noRightTurnover: turnover });
    this.cinematic(false);
    this.guide?.clear();
    track('machine_run_done', { misdrops: this.misdrops });
    if (this.week) return;

    // ----- plugboard beat
    this.state = 'patch';
    this.step(2);
    this.tape.setNote(`Crib · ${this.p.operator.crib}`);
    this.lastCorrect = this.correctCount(this.decrypt());
    await this.stage.fly(SHOTS.plugboard, 1.1, this.safeFor(this.tape.el));
    this.tape.setCables(given.length, this.player.size, CABLES);
    if (this.decrypt() === this.plain) return void this.finale();
    const missing = CABLES - given.length - this.player.size;
    this.hint(
      this.expert
        ? `${missing} cable${missing === 1 ? ' is' : 's are'} still in the box, so some letters come out swapped. The crib must read <em>${this.p.operator.crib}</em> — tap two sockets to cable them.`
        : this.relaxedPatchHint(),
    );
    this.coachPatch();
  }

  private relaxedPatchHint() {
    return this.coaching
      ? 'Each cable swaps two letters throughout the message. Compare the underlined words with the crib.'
      : 'Tap a wrong letter on the tape and choose what it should read. Each cable fixes that pair throughout the message.';
  }

  private coachPatch() {
    if (this.tutorial) return this.tutPatch();
    if (!this.coaching) return;
    const text = this.decrypt();
    const { cribPos, crib } = this.p;
    let i = [...text].findIndex((c, k) => k >= cribPos && k < cribPos + crib.length && c !== this.plain[k]);
    if (i < 0) i = [...text].findIndex((c, k) => c !== this.plain[k]);
    if (i >= 0) coach(this.tape.cellAt(i), this.expert ? 'Find its partner, then tap the two sockets.' : 'Tap this letter, then pick what it should read.');
  }

  /** Runs the ciphertext through the machine, letter by letter, onto the tape. */
  private async typeThrough(key: EnigmaKey, beat: number, opts: { noRightTurnover?: boolean } = {}) {
    const e = new Enigma(key, opts);
    const strokes: KeyStroke[] = [];
    this.machine.setRotorPositions(key.positions);
    this.tape.clear();
    for (let i = 0; i < this.p.cipher.length; i++) {
      const s = e.press(this.p.cipher[i]);
      strokes.push(s);
      this.machine.pressKey(s.input);
      this.machine.stepTo(s.positions);
      this.machine.lamp(s.output, true);
      sfx.key();
      this.tape.typeAt(i, s.output);
      await wait(beat);
      this.machine.lamp(s.output, false);
      await wait(beat * 0.25);
    }
    return strokes;
  }

  // ============================================================= week mode
  private async playWeek() {
    const has = (s: StageKind) => this.stages.includes(s);
    if (has('crib')) await this.cribStage();
    if (this.over) return;
    if (has('menu')) await this.menuStage();
    if (this.over) return;
    await this.runMachine();
    if (this.over) return;
    if (has('turnover')) await this.turnoverStage();
    if (this.over) return;
    if (has('cryptogram')) await this.cryptogramStage();
    else void this.finale();
  }

  private finishStage() {
    this.solved++;
    const done = this.stageDone;
    this.stageDone = null;
    done?.();
  }

  /** What a wrong move costs, for the hint: only Expert week play can lose the day. */
  private stakes() {
    return this.week && this.expert ? this.mistakesLeft() : '';
  }

  /** A wrong move. Expert week: spends a mistake (true if that lost the intercept). Relaxed: it only costs stars. */
  private miss(): boolean {
    this.slips++;
    if (this.week && this.expert) return this.mistake();
    if (this.week) this.trail += '🟥';
    return false;
  }

  private mistakesLeft() {
    const left = MISTAKES - this.wrong;
    return `${left} more mistake${left === 1 ? '' : 's'} and the intercept is lost.`;
  }

  /** Spends one of the day's mistakes. True if that was the last one: the intercept is lost. */
  private mistake(): boolean {
    this.wrong++;
    this.trail += '🟥';
    this.weekStatus();
    if (this.wrong < MISTAKES) return false;
    void this.finale(true);
    return true;
  }

  private weekStatus() {
    const spare = MISTAKES - this.wrong;
    const mistakes = this.expert ? `${spare} mistake${spare === 1 ? '' : 's'} left` : '';
    if (this.state === 'patch') {
      const find = this.p.missing.length - this.player.size;
      this.tape.setCables(this.p.given.length, this.player.size, CABLES);
      this.tape.setStatus([`${find} swap${find === 1 ? '' : 's'} to find`, mistakes].filter(Boolean).join(' · '));
    } else if (this.state === 'turnover') {
      const at = this.p.turnoverAt ?? 0;
      this.tape.setStatus([`Target · Letter ${at + 1} / Window ${this.windowAt(at)}`, mistakes].filter(Boolean).join(' · '));
    } else this.tape.setStatus(mistakes);
  }

  /** Crib hunt: no live highlights, and each wrong drop costs a mistake. */
  private cribStage() {
    return new Promise<void>((resolve) => {
      this.stageDone = resolve;
      void (async () => {
        this.crib.show(true);
        await this.crib.typeIn();
        this.cinematic(false);
        this.state = 'crib';
        this.stepTo('crib');
        this.hint(this.cribHint());
        this.coachCrib();
      })();
    });
  }

  /** Menu loop: pick crib columns until their letter pairs close a loop. */
  private async menuStage() {
    const { crib, cribPos, cipher } = this.p;
    this.menu = new MenuBoard(crib, cipher.slice(cribPos, cribPos + crib.length), cribPos + 1);
    this.ui.append(this.menu.el);
    this.crib.show(false);
    this.cinematic(false);
    this.state = 'menu';
    this.stepTo('menu');
    this.hint(
      this.stages.includes('crib')
        ? `Crib locked. Now build the Bombe a <em>menu</em>: each column links a cipher letter to the crib letter under it. Pick columns whose links close into a loop.`
        : `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>, and here it sits at letter ${cribPos + 1}. Build the Bombe a <em>menu</em>: each column links a cipher letter to the crib letter under it. Pick columns whose links close into a loop.`,
    );
    this.menu.show(true);
    await this.stage.fly(SHOTS.crib, 0.9, this.safeFor(this.menu.el));
    const loop = this.menu.findLoop();
    if (this.tutorial) void this.tutMenu(loop, true);
    else if (this.coaching) coach(this.menu.colEl(loop[0] ?? 0), 'Tap columns to link their two letters. Close a loop to finish.');
    await new Promise<void>((resolve) => {
      this.menu!.onToggle = (on) => {
        if (on) sfx.plugIn();
        else sfx.plugOut();
        if (this.tutorial) void this.tutMenu(loop);
      };
      this.menu!.onSolved = (loop) => {
        sfx.lock();
        this.guide?.clear();
        this.trail += '🟩';
        track('menu_closed', { columns: loop.length });
        resolve();
      };
    });
    this.solved++;
    await wait(this.tutorial ? 0.4 : 1.6); // let the closed loop sink in
    await this.tutTeach({ target: this.menu.el, say: 'Loop closed: the Bombe can test it', pic: YES });
    this.menu.show(false);
  }

  /**
   * Rotor turnover: the machine read the intercept without knowing the
   * right-hand rotor, so the middle rotor never moved on and the message
   * breaks. The player installs rotors in the right-hand slot and test-runs
   * them: the machine reads the intercept again, the middle rotor moves on
   * wherever that rotor's notch says, and the broken stretch moves with it.
   * Which letter each rotor moves it at stays hidden until its first test (or Help).
   * Tests are free; only using a wrong rotor costs (stars, or a mistake in Expert).
   */
  private async turnoverStage() {
    const at = this.p.turnoverAt ?? 0;
    this.state = 'turnover';
    this.stepTo('turnover');
    this.truth = new Enigma(this.turnoverKey()).pressAll(this.p.cipher);
    this.installed = null;
    this.testedWith = null;
    this.tape.setSubs(this.noisy.map((s) => chr(s.positions[2])));
    this.showRun(this.noisy, []);
    this.tape.setTitle('Initial intercept');
    this.tape.setNote('Small letters show the rotor window');
    if (!this.picker) {
      this.picker = new RotorPicker();
      this.tape.attach(this.picker.el);
    }
    const picker = this.picker;
    picker.show(true);
    this.weekStatus();
    this.hint(`Find the right-hand rotor that moves the middle wheel at letter ${at + 1}, inside the red box. Pick a rotor for a free test.`);
    this.machine.setRotorTag('ROTOR ?');
    await Promise.all([this.machine.openCover(true, 0.9), this.stage.fly(SHOTS.rotors, 1.1, this.safeFor(this.tape.el))]);
    if (this.tutorial) void this.tutTurnover(at);
    else if (this.coaching) coach(this.tape.cellAt(at), `Watch for the middle wheel to step when this window reads ${this.windowAt(at)}.`);
    await new Promise<void>((resolve) => {
      this.turnoverDone = resolve;
      picker.onPick = (r) => void this.installRotor(r);
      picker.onTest = () => void this.testRotor();
      picker.onUse = () => void this.useRotor();
    });
    this.turnoverDone = null;
    picker.onPick = picker.onTest = picker.onUse = null;
    if (this.over) return;
    this.state = 'run'; // the right rotor is in: nothing more to pick
    this.solved++;
    await this.rotorsAligned();
  }

  /**
   * The hand-off to the cables: the wheels turn once round in step and the
   * rotor marks come off the tape as they land, so what's left wrong on it is
   * the plugboard's doing. Everything that belonged to the rotor box goes.
   */
  private async rotorsAligned() {
    await wait(this.tutorial ? 0.6 : 0.9); // the green tile and the clean tape first
    dismissCoach();
    this.guide?.clear();
    this.picker!.show(false);
    this.weekStatus();
    this.tape.mark([], 'hint-cell');
    await this.machine.alignRotors(1, (i) => {
      sfx.detent(2 - i);
      if (i !== 0) return;
      // the last wheel lands: the rotor marks go with it
      this.tape.setSubs(null);
      this.tape.setNoise(null);
      this.tape.mark([], 'kick');
      this.tape.mark([], 'need');
      this.tape.setTitle('Decrypt');
      this.tape.setNote(this.stages.includes('cryptogram') ? `Crib · ${this.p.operator.crib}` : '');
    });
    sfx.lock();
    const scrambled = this.decrypt() !== this.plain;
    this.tutSay(scrambled ? 'Rotors in step. Cables next' : 'Rotors in step', YES);
    this.hint(
      scrambled
        ? '<em>Rotors aligned.</em> The missing cables swap letters in the message.'
        : '<em>Rotors aligned.</em> The message reads clean.',
    );
    await wait(this.tutorial ? 1.6 : 0.8);
    await this.machine.openCover(false, 0.7);
    this.machine.setRotorTag(null);
  }

  /** The day's key with the cables found so far: what the tape is read with. */
  private turnoverKey(): EnigmaKey {
    return { ...this.p.key, plugs: [...this.p.given, ...this.player] };
  }

  /** The right rotor's window letter at message letter i. */
  private windowAt(i: number) {
    return this.noisy[i] ? chr(this.noisy[i].positions[2]) : '';
  }

  /** Message letters read with the left or middle rotor in the wrong place: the broken stretch. */
  private noiseOf(strokes: KeyStroke[]) {
    const out = new Set<number>();
    strokes.forEach((s, i) => {
      const t = this.truth[i];
      if (t && (s.positions[0] !== t.positions[0] || s.positions[1] !== t.positions[1])) out.add(i);
    });
    return out;
  }

  /**
   * Puts a finished read on the tape: broken letters hatched, where the middle
   * rotor has to move (red box, always the same letter), and where it moved
   * this time (ink bar); the broken stretch always runs between the two.
   */
  private showRun(strokes: KeyStroke[], kicks: number[]) {
    const noise = this.noiseOf(strokes);
    this.lastRun = strokes;
    this.tape.setNoise(noise);
    this.tape.mark([this.p.turnoverAt ?? 0], 'need');
    this.tape.mark(kicks, 'kick');
    return noise;
  }

  /** Lifts the rotor in the right-hand slot out and seats rotor r in its place. */
  private async installRotor(r: RotorName) {
    if (this.over || this.state !== 'turnover' || this.busy || this.installed === r) return;
    this.busy = true;
    this.guide?.clear();
    dismissCoach();
    track('turnover_install', { rotor: r });
    // the box is shut while the rotor is out of the machine; the buttons come with the seated rotor
    this.picker!.reading(true);
    this.machine.setRotorTag(null);
    sfx.slide();
    await this.machine.swapRotor(2);
    sfx.seat();
    this.machine.setRotorTag(`ROTOR ${r}`);
    this.picker!.install(r, this.testedWith === r && r === this.p.key.rotors[2]);
    this.picker!.reading(false);
    this.installed = r;
    this.busy = false;
    this.hint(
      this.picker!.known(r)
        ? `Rotor ${r} is in. Its turnover window is <em>${KICK(r)}</em>.`
        : `Rotor ${r} is in. Test it to find its turnover window.`,
    );
    this.tutRotorNext();
  }

  /** A free test run with whatever rotor is installed. */
  private async testRotor() {
    const r = this.installed;
    if (!r || this.over || this.state !== 'turnover' || this.busy) return;
    this.busy = true;
    this.guide?.clear();
    dismissCoach();
    this.tape.setTitle(`Testing · Rotor ${r}`);
    this.hint(`Rotor ${r} is reading the intercept…`);
    const { noise, kicks } = await this.testRun(r);
    this.picker!.reading(false);
    this.busy = false;
    if (this.over) return;
    this.picker!.recordTest(r, kicks, this.p.turnoverAt ?? 0);
    this.testedWith = r;
    this.tape.setTitle(`Last test · Rotor ${r}`);
    track('turnover_test', { rotor: r, broken: noise.size });
    this.hint(this.testReport(r, kicks));
    this.tutRotorNext();
  }

  /** The final answer: the installed rotor, judged on what it does to the message. */
  private async useRotor() {
    const r = this.installed;
    if (!r || this.over || this.state !== 'turnover' || this.busy) return;
    // the tape always shows the rotor being judged
    if (this.testedWith !== r) await this.testRotor();
    if (this.over || this.state !== 'turnover' || this.busy) return;
    const right = r === this.p.key.rotors[2];
    track('turnover_pick', { rotor: r, right });
    this.guide?.clear();
    const at = this.p.turnoverAt ?? 0;
    if (right) {
      this.picker!.mark(r, true);
      this.picker!.settle();
      this.tape.mark([], 'hint-cell');
      this.tutSay('Right rotor', YES);
      sfx.lock();
      this.trail += '🟩';
      this.hint(`<em>Rotor ${r} locked.</em> The middle wheel steps at letter ${at + 1}.`);
      return this.turnoverDone?.();
    }
    const kicks = this.lastRun.flatMap((s, i) => (s.stepped[1] ? [i] : []));
    this.picker!.mark(r, false);
    this.picker!.install(null); // out of the running: the actions wait for another rotor
    this.installed = null;
    this.machine.setRotorTag('ROTOR ?');
    sfx.clash();
    if (this.miss()) return this.turnoverDone?.();
    const why = kicks.length
      ? `it moves the middle rotor at letter ${kicks[0] + 1}, not at letter ${at + 1}.`
      : `it never moves the middle rotor, and it has to move at letter ${at + 1}.`;
    this.hint([`<span class="bad">Not rotor ${r}:</span> ${why}`, this.stakes()].filter(Boolean).join(' '));
    this.tutRotorNext();
  }

  /**
   * A test run: the machine reads the intercept again with rotor r's notch on
   * the right. Both rotors turn in view; the tape updates letter by letter and
   * the broken stretch moves with it. When the middle rotor moves on it thunks,
   * glows and marks its letter, and rotor r's tile shows its letter from then on.
   */
  private async testRun(r: RotorName) {
    this.tape.mark([], 'kick');
    this.tape.mark([], 'hint-cell');
    const key = this.turnoverKey();
    const strokes = new Enigma(key, { rightNotchOf: r }).pressAll(this.p.cipher);
    const kicks = strokes.flatMap((s, i) => (s.stepped[1] ? [i] : []));
    const beat = this.tutorial ? 0.08 : 0.06;
    // letters the machine hasn't reached yet keep the last run's breaks
    const visibleNoise = this.noiseOf(this.lastRun);
    const noise = this.noiseOf(strokes);
    let skipped = false;
    const shortcut = new Promise<void>((resolve) => {
      this.picker!.reading(true, this.testedWith === null ? null : () => {
        skipped = true;
        resolve();
      });
    });
    this.machine.setRotorPositions(key.positions);
    for (const [i, s] of strokes.entries()) {
      if (skipped || this.over) break;
      this.machine.stepTo(s.positions);
      this.machine.lamp(s.output, true);
      this.tape.typeAt(i, s.output);
      if (noise.has(i)) visibleNoise.add(i);
      else visibleNoise.delete(i);
      this.tape.setNoise(visibleNoise);
      if (s.stepped[1]) {
        this.tape.mark(kicks.filter((k) => k <= i), 'kick');
        this.machine.nudgeRotor(1);
        this.picker!.reveal(r);
        sfx.thunk();
      } else sfx.step();
      await Promise.race([wait(beat + (s.stepped[1] ? 0.4 : 0)), shortcut]);
      this.machine.lamp(s.output, false);
    }
    if (skipped) {
      this.machine.setRotorPositions(strokes[strokes.length - 1].positions);
      this.tape.set(strokes.map((s) => s.output).join(''), false);
    }
    return { noise: this.showRun(strokes, kicks), kicks };
  }

  /**
   * What a test run showed, in plain words: where rotor r moved the middle
   * rotor against where it has to (too early, too late, never, or right there),
   * and which way to look next.
   */
  private testReport(r: RotorName, kicks: number[]) {
    const at = this.p.turnoverAt ?? 0;
    if (kicks.includes(at)) {
      const left = this.p.missing.length - this.player.size;
      const next = left ? `${left} cable swap${left === 1 ? ' remains' : 's remain'}.` : 'The message reads clean.';
      return `<em>Timing solved.</em> Rotor ${r} moves the middle wheel at letter ${at + 1}. ${next} Use rotor ${r} to lock it in.`;
    }
    if (!kicks.length) return `Rotor ${r} never reached its turnover window <em>${KICK(r)}</em>. Test another rotor.`;
    const first = kicks[0];
    const again = kicks.length > 1 ? ` and again at ${kicks[1] + 1}` : '';
    return `<em>Too ${first < at ? 'early' : 'late'}.</em> Rotor ${r} moved the middle wheel at letter ${first + 1}${again}. Aim for letter ${at + 1}, window ${this.windowAt(at)}.`;
  }

  /** Cryptogram: cable the missing swaps; finale fires from the last right cable. */
  private async cryptogramStage() {
    this.state = 'patch';
    this.stepTo('cryptogram');
    this.weekStatus();
    this.tape.setNote(`Crib · ${this.p.operator.crib}`);
    if (this.decrypt() === this.plain) {
      this.solved++;
      return void this.finale();
    }
    const k = this.p.missing.length - this.player.size;
    const say = () =>
      this.hint(
        this.expert
          ? `Find ${k} missing cable${k === 1 ? '' : 's'}. Compare the tape with the crib, then tap two sockets to swap that pair of letters.`
          : this.relaxedPatchHint(),
      );
    // after the rotors, their all-clear stays up while the camera moves to the plugboard
    const fromRotors = this.stages.includes('turnover');
    if (!fromRotors) say();
    await this.stage.fly(SHOTS.plugboard, 1.1, this.safeFor(this.tape.el));
    if (fromRotors) say();
    this.coachPatch();
  }

  // ============================================================== plugboard
  private decrypt() {
    return new Enigma({ ...this.p.key, plugs: [...this.p.given, ...this.player] }).run(this.p.cipher);
  }

  private correctCount(text: string) {
    let n = 0;
    for (let i = 0; i < text.length; i++) if (text[i] === this.plain[i]) n++;
    return n;
  }

  private onTap(ray: THREE.Raycaster) {
    if (this.state === 'home') {
      if (ray.intersectObject(this.machine.group, true).length) void this.start();
      return;
    }
    if (this.state === 'patch') {
      const L = this.machine.socketFromRay(ray);
      if (!L) return;
      if (this.expert) this.onSocket(L);
      else this.hint('Tap a wrong letter on the tape below and pick what it should read. The cable goes in by itself.');
    }
  }

  private select(L: string | null) {
    this.selected = L;
    this.machine.selectSocket(L);
    this.tape.select(L);
  }

  private onSocket(L: string) {
    if (this.week) return this.onWeekSocket(L);
    const cable = this.machine.hasCable(L);
    if (cable) {
      if (this.machine.cableKind(cable) === 'given') {
        const other = cable.replace(L, '');
        this.hint(`<em>${L}–${other}</em> came from the machine run. That one's right.`);
        this.select(null);
        return;
      }
      // pull a player cable
      this.player.delete(cable);
      this.wasted++;
      this.slips++;
      sfx.plugOut();
      void this.machine.removeCable(cable);
      this.select(null);
      track('cable_removed', { cable });
      this.refresh(`Pulled <em>${cable[0]}–${cable[1]}</em>.`);
      return;
    }
    if (this.selected === L) {
      this.select(null);
      return;
    }
    if (!this.selected) {
      if (this.p.given.length + this.player.size >= CABLES) {
        this.hint(`All ${CABLES} cables are in use. Tap a red cable to pull it out.`);
        return;
      }
      sfx.slide();
      this.select(L);
      this.hint(`Socket <em>${L}</em> picked. Now tap its partner.`);
      return;
    }
    const pair = [this.selected, L].sort().join('');
    this.select(null);
    this.player.add(pair);
    sfx.plugIn();
    track('cable_placed', { cable: pair });
    void this.machine.addCable(pair, 'player').then(() => this.refresh(`<em>${pair[0]}–${pair[1]}</em> cabled.`));
  }

  /**
   * Week-mode cables work like hangman: a right cable stays in and fixes its
   * letters; a wrong one sparks, comes out, and costs one of the day's mistakes.
   */
  private onWeekSocket(L: string) {
    if (this.busy || this.over) return;
    const cable = this.machine.hasCable(L);
    if (cable) {
      this.hint(
        this.player.has(cable)
          ? `<em>${cable[0]}–${cable[1]}</em> is right. It stays in.`
          : `<em>${cable[0]}–${cable[1]}</em> came from the machine run, so neither letter is swapped.`,
      );
      this.select(null);
      return;
    }
    if (this.selected === L) {
      this.select(null);
      return;
    }
    if (!this.selected) {
      sfx.slide();
      this.select(L);
      this.hint(`Socket <em>${L}</em> picked. Now tap the letter it swaps with.`);
      return;
    }
    const pair = [this.selected, L].sort().join('');
    this.select(null);
    this.busy = true;

    if (this.p.missing.includes(pair)) {
      this.player.add(pair);
      this.trail += '🟩';
      sfx.plugIn();
      track('cable_placed', { cable: pair, right: true });
      void this.machine.addCable(pair, 'given').then(() => {
        this.busy = false;
        const text = this.decrypt();
        this.tape.set(text);
        this.weekStatus();
        if (text === this.plain) {
          this.solved++;
          return void this.finale();
        }
        const left = this.p.missing.length - this.player.size;
        this.hint(`<em>${pair[0]}–${pair[1]}</em> is right. ${left} more to find.`);
      });
      return;
    }

    track('cable_placed', { cable: pair, right: false });
    void this.machine.addCable(pair, 'player').then(async () => {
      sfx.clash();
      await wait(0.35);
      sfx.plugOut();
      await this.machine.removeCable(pair);
      this.busy = false;
      if (this.miss()) return;
      this.hint(`<span class="bad">${pair[0]}–${pair[1]} isn't a missing cable.</span> ${this.stakes()}`);
    });
  }

  // ======================================================= relaxed cables
  /** Relaxed: tap a wrong letter, pick what it should read; the right pick cables the pair. */
  private onTypoTap(i: number) {
    if (this.busy || this.over) return;
    const got = this.decrypt()[i];
    const want = this.plain[i];
    if (got === want) {
      this.tape.closeOffer();
      this.hint(`<em>${got}</em> already reads right. Look for a letter that spoils a word.`);
      return;
    }
    dismissCoach();
    const pool = [...'EAOTINRSHLDCUMWYPGBFK'].filter((c) => c !== got && c !== want);
    const decoys = [pool[(i * 7) % pool.length], pool[(i * 7 + 5) % pool.length]];
    const letters = [want, ...decoys].sort((a, b) => ((a.charCodeAt(0) * (i + 3)) % 11) - ((b.charCodeAt(0) * (i + 3)) % 11));
    this.tape.offer(i, letters, (L, btn) => {
      if (this.busy) return;
      if (L === want) return this.fixPair(this.pairFor(got, want));
      btn.disabled = true;
      btn.classList.add('wrong');
      sfx.clash();
      track('cable_placed', { cable: [got, L].sort().join(''), right: false });
      if (this.miss()) return;
      this.hint(`<span class="bad">Not ${L}.</span> Read the word around it: what should it say?`);
    });
    if (this.tutorial) this.tutOffer(i, want);
  }

  /** The missing cable that turns `got` back into `want`. */
  private pairFor(got: string, want: string) {
    const pair = [got, want].sort().join('');
    return this.p.missing.includes(pair) ? pair : (this.p.missing.find((m) => m.includes(want) && !this.player.has(m)) ?? pair);
  }

  /** Cables a missing pair: every letter it swapped comes back at once. */
  private fixPair(pair: string) {
    if (this.player.has(pair) || this.busy) return;
    // Expert free-hand cabling: a wrong cable on either letter comes out first
    for (const c of [...this.player])
      if (!this.p.missing.includes(c) && (c.includes(pair[0]) || c.includes(pair[1]))) {
        this.player.delete(c);
        void this.machine.removeCable(c);
      }
    this.player.add(pair);
    if (this.week) this.trail += '🟩';
    this.guide?.clear();
    this.tape.closeOffer();
    this.tape.mark([], 'hint-word');
    this.tape.mark([], 'hint-cell');
    this.select(null);
    sfx.plugIn();
    track('cable_placed', { cable: pair, right: true });
    this.busy = true;
    void this.machine.addCable(pair, 'given').then(() => {
      this.busy = false;
      const text = this.decrypt();
      this.tape.set(text);
      this.lastCorrect = this.correctCount(text);
      if (this.week) this.weekStatus();
      else this.tape.setCables(this.p.given.length, this.player.size, CABLES);
      if (text === this.plain) {
        if (this.week) this.solved++;
        return void this.finale();
      }
      const left = this.p.missing.filter((m) => !this.player.has(m)).length;
      this.hint(`<em>${pair[0]}–${pair[1]}</em> cabled: every ${pair[0]} and ${pair[1]} swapped back. ${left} more to find.`);
      if (this.tutorial) void this.tutFixed(pair);
    });
  }

  // =================================================================== help
  /** Three steps per puzzle: point at the area, point at the answer, do it. Each costs a star. */
  private help() {
    if (this.busy || this.over || this.helpLevel >= 3) return;
    const lvl = this.helpLevel;
    const used =
      this.state === 'crib'
        ? this.helpCrib(lvl)
        : this.state === 'menu'
          ? this.helpMenu(lvl)
          : this.state === 'turnover'
            ? this.helpTurnover(lvl)
            : this.state === 'patch'
              ? this.helpPatch(lvl)
              : false;
    if (!used) return;
    sfx.slide();
    this.helps++;
    this.helpLevel = lvl + 1;
    track('help_used', { stage: this.state, level: lvl + 1 });
  }

  /** Help crosses wrong spots off the row of pips: half of them, then all but one, then it locks. */
  private helpCrib(lvl: number) {
    const { cribPos } = this.p;
    // furthest from the answer first, so the spots left to check sit close together
    const wrong = this.crib
      .openSpots()
      .filter((s) => s !== cribPos)
      .sort((a, b) => Math.abs(b - cribPos) - Math.abs(a - cribPos));
    if (lvl === 0) {
      const out = wrong.slice(0, Math.ceil(wrong.length / 2));
      this.crib.ruleOutSpots(out);
      this.hint(`Help crossed out ${out.length} spot${out.length === 1 ? '' : 's'} on the row below the tape. Slide through the rest and look for a letter on its twin.`);
    } else if (lvl === 1) {
      this.crib.ruleOutSpots(wrong.slice(0, -1));
      this.hint('Two spots left. One of them has a letter sitting on its twin: the other is the crib.');
    } else this.crib.jumpTo(cribPos);
    return true;
  }

  private helpMenu(lvl: number) {
    const loop = this.menu?.findLoop() ?? [];
    if (!this.menu || !loop.length) return false;
    if (lvl === 0) {
      this.menu.hint([loop[0]]);
      this.hint('Start with the glowing column. Then find a column that shares one of its letters, and keep going until you come back round.');
    } else if (lvl === 1) {
      this.menu.hint(loop);
      this.hint(`These ${loop.length} columns close a loop. Tap them all.`);
    } else {
      this.menu.hint([]);
      this.menu.pick(loop);
    }
    return true;
  }

  private helpTurnover(lvl: number) {
    if (!this.picker?.onPick || this.busy) return false; // still flying in, or the machine is reading
    const at = this.p.turnoverAt ?? 0;
    const right = this.p.key.rotors[2];
    const want = this.windowAt(at);
    if (lvl === 0) {
      // the rotor reference: every tile shows its letter, and the letter that's needed is marked
      this.picker.revealAll();
      this.tape.mark([at], 'hint-cell');
      const ref = ROTOR_NAMES.map((r, i) => `${i ? `${r} at` : `${r} moves the middle rotor at`} <em>${KICK(r)}</em>`).join(', ');
      this.hint(`Rotor reference: ${ref} (Royal Flags Wave Kings Above). Here it has to move at letter ${at + 1}, where the window shows <em>${want}</em>.`);
    } else if (lvl === 1) {
      const open = ROTOR_NAMES.filter((r) => r !== right && !this.picker!.button(r).disabled);
      this.picker.ruleOut(open.slice(0, Math.max(0, open.length - 1)));
      this.hint(`Two rotors left. The one that moves at <em>${want}</em> fixes the message.`);
    } else {
      this.tape.mark([], 'hint-cell');
      void (async () => {
        await this.installRotor(right);
        await this.useRotor();
      })();
    }
    return true;
  }

  private helpPatch(lvl: number) {
    const text = this.decrypt();
    const pair = this.p.missing.find((m) => !this.player.has(m));
    if (!pair) return false;
    const wrong = [...text]
      .map((c, i) => (c !== this.plain[i] && pair.includes(c) && pair.includes(this.plain[i]) ? i : -1))
      .filter((i) => i >= 0);
    const cell = wrong[0] ?? [...text].findIndex((c, i) => c !== this.plain[i]);
    if (cell < 0) return false;
    if (lvl === 0) {
      // the word around the wrong letter
      let start = 0;
      let len = 1;
      for (const w of this.p.plaintext.split(' ')) {
        if (cell < start + w.length) {
          len = w.length;
          break;
        }
        start += w.length;
      }
      this.tape.mark(Array.from({ length: len }, (_, k) => start + k), 'hint-word');
      this.hint('Something in the <em>marked word</em> is wrong.');
    } else if (lvl === 1) {
      this.tape.mark([], 'hint-word');
      this.tape.mark(wrong.length ? wrong : [cell], 'hint-cell');
      this.hint(
        this.expert
          ? `The marked letters should read <em>${this.plain[cell]}</em>. Cable <em>${text[cell]}</em> to <em>${this.plain[cell]}</em>.`
          : 'The marked letters are wrong. Tap one and pick what it should read.',
      );
    } else this.fixPair(pair);
    return true;
  }

  private refresh(prefix: string) {
    const text = this.decrypt();
    this.tape.set(text);
    this.tape.setCables(this.p.given.length, this.player.size, CABLES);
    const n = this.correctCount(text);
    const delta = n - this.lastCorrect;
    this.lastCorrect = n;
    if (text === this.plain) {
      void this.finale();
      return;
    }
    if (delta > 0) this.hint(`${prefix} That reads cleaner.`);
    else if (delta < 0) this.hint(`${prefix} <span class="bad">That made it worse.</span> Tap a red cable to pull it.`);
    else this.hint(`${prefix} Nothing changed — neither letter is in this message.`);
  }

  // ================================================================ finale
  /** Ends the run: broken, or (week mode) lost after too many mistakes. */
  private async finale(lost = false) {
    if (this.over) return;
    this.over = true;
    dismissCoach();
    this.state = 'finale';
    this.step(this.seq.length);
    this.cinematic(true);
    if (this.week && !this.tutorial) setTimeScale(1.3);
    this.hint(
      lost
        ? `<span class="bad">That's ${MISTAKES} mistakes.</span> The intercept is lost, but here is what it said.`
        : `Every cable is home. Let the machine read the whole message.`,
    );
    this.tutSay('Every cable in', YES);
    // whatever stage it ended in, clear the desk for the read-out
    this.crib.show(false);
    this.menu?.show(false);
    this.picker?.show(false);
    this.tape.setTitle('Decrypt');
    this.tape.setSubs(null);
    this.tape.setNoise(null);
    this.tape.setNote(null);
    this.tape.show(true);
    await wait(0.6);
    // a lost intercept still gets read out, so tomorrow's story makes sense
    if (lost)
      for (const c of [...this.p.given, ...this.p.missing]) void this.machine.addCable(c, this.p.given.includes(c) ? 'given' : 'player');
    await this.stage.fly(SHOTS.typing, 1.2, this.safeFor(this.tape.el));
    await this.machine.landRotors(this.p.key.positions, 0.8);
    await this.typeThrough({ ...this.p.key, plugs: [...this.p.given, ...(lost ? this.p.missing : this.player)] }, 0.14);
    if (lost) sfx.thunk();
    else sfx.success();
    this.cinematic(false);
    this.machine.setSlip({ ...this.slip, stamp: lost ? 'LOST' : 'BROKEN' });
    track(lost ? 'intercept_lost' : 'intercept_broken', {
      seconds: Math.round(this.elapsed),
      misdrops: this.misdrops,
      wasted: this.wasted,
      wrong: this.wrong,
    });

    if (this.coaching) setCoached();
    // days with a part 2: it decides how the day ends (a lost day never gets one)
    let route: Route | null = null;
    if (this.p.part2) {
      await wait(0.8);
      route = await this.part2(this.p.part2, lost);
    }
    if (this.tutorial) return void this.tutorialEnd(route ?? 'lost');
    const r: DayResult = {
      day: this.day,
      seconds: Math.round(this.elapsed),
      misdrops: this.misdrops,
      wasted: this.wasted,
      clean: !lost && this.slips === 0 && this.helps === 0 && this.misdrops === 0 && this.wasted === 0 && this.wrong === 0,
      stars: lost ? 0 : Math.max(1, Math.min(3, 3 - this.helps - Math.floor(this.slips / 2))),
      helps: this.helps,
      expert: this.expert,
      plaintext: this.p.plaintext,
      ...(this.week ? { lost, wrong: this.wrong, trail: this.trail } : {}),
      ...(route ? { ending: ENDING_OF[route], route } : {}),
    };
    if (!this.replay) recordResult(r);
    if (!route) await wait(0.8);
    this.tape.show(false);
    this.hintBar.classList.add('hidden');
    this.state = 'result';
    this.showResult(this.replay ? resultFor(this.day) ?? r : r, r);
    this.frameResult(this.resultEl!.offsetHeight + 24, true, 1.6);
  }

  // ================================================================ part 2
  /**
   * Part 2: five letters sent with the 1940 indicator procedure, worked on the
   * machine by hand. What it prints decides the ending; a lost day never gets
   * one. Returns the route the day took.
   */
  private async part2(p2: Part2, lost: boolean): Promise<Route> {
    this.state = 'part2';
    music('gameplay'); // (training's part 2 again, from the result)
    if (lost) {
      await playEnding({ route: 'lost', printed: null, line: lineFor('lost', p2), clip: p2.clips?.german, captions: p2.captions?.german, muted: isMuted() });
      return 'lost';
    }
    this.step(this.seq.length);
    this.tape.show(false);
    this.hint(this.expert ? 'Part 2 follows on its own key. <em>One print.</em>' : 'Part 2 follows, sent on its own key. Work the machine by hand, then print. <em>One print.</em>');
    const slip = new Part2Slip(p2, this.p.operator.callSign, this.expert);
    this.ui.append(slip.el);
    slip.show(true);
    // the machine, hands-on, with the day's key in: thumbwheels and keys work
    this.operator.enable(this.p.key, `Part 2 · <b>${this.expert ? `${p2.clear} ${p2.indicator}` : `start ${spaced(p2.clear)} · key ${spaced(p2.indicator)}`}</b>`, { windows: true });
    this.operator.el.classList.add('floating');
    this.ui.classList.add('part2-on');
    this.ui.append(this.operator.el);
    // close over the operator's shoulder: the rotors to roll, the lamps to read and
    // the keys to press, on every screen (a mouse needs the keys as much as a finger)
    const shot = SHOTS.part2;
    // the slip, with the machine's strip just above it, sits under the machine on a
    // phone and beside it on a wide screen (style.css): the machine gets the rest
    const frame = (dur: number) => {
      this.operator.el.style.bottom = `calc(${slip.el.offsetHeight + 22}px + var(--safe-b))`;
      const r = slip.el.getBoundingClientRect();
      const top = this.hintBar.getBoundingClientRect().bottom + 8;
      const beside = r.left > innerWidth * 0.4;
      const safe = beside ? { top, bottom: 16, right: innerWidth - r.left + 12 } : { top, bottom: slip.el.offsetHeight + this.operator.el.offsetHeight + 40 };
      return this.stage.fly(shot, dur, safe);
    };
    void frame(1.0);
    let settled = false; // the first report is the slip as it opens, already framed
    const follow = new ResizeObserver(() => {
      if (settled) void frame(0.3);
      settled = true;
    });
    follow.observe(slip.el);
    track('part2_open', { day: this.day });

    this.guide?.clear();
    // one reading of where the player is, for the slip's steps and whoever is helping
    const key = messageKey(this.p.key, p2);
    const help = this.tutorial ? this.tutPart2(slip, p2, key) : this.coachPart2(slip, p2, key);
    // part 2's visitor, the same for this player all day (never in training): it comes
    // once the lamps have lit the key, or once the rotors are on it, to walk the keys
    const player = this.social?.username ?? devicePlayer();
    const today = `${this.mode}:${this.day}`;
    const seed = `${player}|${today}`;
    const visitor = this.tutorial || DEV_VISIT === 'none' ? null : visitFor(player, today, DEV_VISIT);
    // fetched and readied while the player works, once the camera has settled, so
    // the readying can't catch the flight in
    const models = visitor ? wait(1.3).then(() => loadCreature(visitor.creature, this.stage)) : null;
    let visit = null as { visit: CreatureVisit; mend: () => void } | null; // set from the work callback
    let printing = false;
    let at = 0;
    this.operator.onWork = (w, typed) => {
      at = part2Step(at, windowLetters(w), typed, p2, key);
      slip.stepAt(at);
      help.at(at);
      if (visitor && models && !visit && at === (visitor.mischief === 'keys' ? 3 : 2))
        visit = this.visitorComes(visitor, models, { slip, p2, key, seed, printing: () => printing });
    };
    await new Promise<void>((resolve) => (slip.onPrint = resolve));
    printing = true;
    visit?.visit.print(); // printing with it still there: its mischief sticks
    this.operator.onWork = null;
    help.stop();
    const printed = await this.typePart2(slip, p2);
    follow.disconnect();
    this.operator.disable();
    this.operator.el.style.bottom = '';
    this.ui.classList.remove('part2-on');
    const route = routeFor(printed, p2);
    track('part2_print', { route });
    this.guide?.clear();
    await wait(1.0);
    await playEnding({ route, printed, line: lineFor(route, p2), clip: p2.clips?.[ENDING_OF[route]], captions: p2.captions?.[ENDING_OF[route]], muted: isMuted() });
    slip.el.remove();
    visit?.visit.remove();
    visit?.mend();
    return route;
  }

  /**
   * Part 2's visitor comes down onto the machine and gets up to its mischief
   * (docs/gameplay.md, "Visitors"). Shooed off in time, it does no harm (or no
   * more: the keys it walked on stay pressed). `mend` puts the machine right
   * again after the ending.
   */
  private visitorComes(
    v: Visit,
    models: Promise<CreatureModels>,
    on: { slip: Part2Slip; p2: Part2; key: string; seed: string; printing: () => boolean },
  ): { visit: CreatureVisit; mend: () => void } {
    const m = this.machine;
    const op = this.operator;
    const rnd = mulberry32(seedOf(`${on.seed}|${v.mischief}`));
    const any = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)];
    let holder: THREE.Object3D = m.group;
    let seat: THREE.Vector3;
    let harm: Harm = {};
    let mend = () => {};
    if (v.mischief === 'rotors') {
      // on the cover, astride the middle thumbwheel: once it's down, the thumbwheels jam
      const grip = m.thumbGrips[1];
      holder = grip.parent!;
      seat = new THREE.Vector3(grip.position.x, 0.03, grip.position.z);
      harm = {
        touched: () => {
          if (op.active) op.lockRotors = true; // (not once the machine is put away)
        },
      };
    } else if (v.mischief === 'keys') {
      // along the middle row, left to right, from its first key to its last: each key its
      // front paws come to goes down through the machine, and the rotors step on
      const caps = [...QWERTZ_ROWS[1]].map((L) => ({ L, x: m.keyCap(L).x }));
      seat = m.keyCap(caps[0].L);
      const end = m.keyCap(caps[caps.length - 1].L);
      const speed = 0.55;
      const paws = 0.3; // its front paws, ahead of its middle
      let next = 0;
      const tread = (x: number) => {
        for (; next < caps.length && caps[next].x <= x + paws; next++) op.stray(caps[next].L);
      };
      harm = {
        touched: () => tread(seat.x),
        walk: { ms: (seat.distanceTo(end) / speed) * 1000, go: (a) => a.walk(end, speed, (p) => tread(p.x)) },
      };
    } else if (v.mischief === 'steal') {
      // on a key the message needs (not one of the key group's, which may need typing again)
      const want = [...new Set(on.p2.cipher)];
      const L = any(want.filter((c) => !on.p2.indicator.includes(c))) ?? any(want);
      seat = m.keyCap(L);
      harm = {
        take: async (a) => {
          op.missing.add(L);
          on.slip.lose(L);
          const k = m.takeKey(L);
          if (k) await a.carry(k, { to: new THREE.Vector3(0, -0.27, 0) }); // in its feet
        },
      };
      mend = () => {
        m.returnKey(L);
        op.missing.delete(L);
      };
    } else {
      // over a cable whose loss changes the print, perched on the front edge above its socket
      // nearer the middle (a phone shows little more than the keys' width): it tugs, and the
      // whole cable comes out with it
      const at = [...on.key].map(idx);
      const all = m.cablePairs();
      const matters = all.filter((pair) => printPart2({ ...this.p.key, plugs: all.filter((q) => q !== pair) }, at, on.p2) !== on.p2.words.england);
      const inner = (pair: string) => [...pair].sort((a, b) => Math.abs(m.ledgeAbove(a).x) - Math.abs(m.ledgeAbove(b).x))[0];
      const from = matters.length ? matters : all;
      const near = from.filter((pair) => Math.abs(m.ledgeAbove(inner(pair)).x) <= 0.8);
      const pair = any(near.length ? near : from);
      const end = inner(pair);
      seat = m.ledgeAbove(end);
      let taken: { cable: THREE.Object3D; kind: 'given' | 'player' } | null = null;
      harm = {
        take: async (a) => {
          taken = m.takeCable(pair);
          if (!taken) return;
          sfx.thunk();
          // yanked out by its plug, up into the creature's feet: the rest of it dangles below
          const plug = m.socketAt(end).sub(seat); // where its plug is, from the creature's feet
          await a.carry(taken.cable, { lift: new THREE.Vector3(0, 0.04, 0.08).sub(plug) });
        },
      };
      mend = () => {
        if (!taken) return;
        taken.cable.removeFromParent();
        taken.cable.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        void m.addCable(pair, taken.kind, false);
      };
    }
    const actor = models.then((md) => new CreatureActor(this.stage, holder, seat, md, v.creature));
    const visit = new CreatureVisit(v.creature, v.mischief, actor, this.ui, harm);
    void visit.outcome.then((shooed) => {
      // shooed off the rotors in time: they turn again (unless Print has locked them for the message)
      if (v.mischief === 'rotors' && shooed && !on.printing()) op.lockRotors = false;
      track('creature', { day: this.day, creature: v.creature, mischief: v.mischief, shooed });
    });
    return { visit, mend };
  }

  /**
   * Part 2's print: the rotors lock where the player left them, and the player
   * types the message on the machine. Each key prints its lamp's letter on the
   * slip, with the cables that are in. Only the message's next letter goes
   * through (another key thunks), so a slip of the finger can't spoil the one print.
   */
  private typePart2(slip: Part2Slip, p2: Part2): Promise<string> {
    this.hint(`Now type the message on the machine: <em>${spaced(p2.cipher)}</em>. Each lamp prints.`);
    this.operator.lockRotors = true;
    slip.expect(0);
    if (this.tutorial && this.ui.classList.contains('tut'))
      this.guide!.show({ target: slip.el.querySelector<HTMLElement>('.group.msg'), say: 'Type it: the lamps print part 2', pic: tiles(p2.cipher), gesture: 'none', dim: false });
    return new Promise((resolve) => {
      let out = '';
      const n = p2.cipher.length;
      // on to the next letter; one whose key a creature made off with can't be typed:
      // it's left out (a gap in the print), and the rotors don't step for it
      const next = () => {
        for (; out.length < n && this.operator.missing.has(p2.cipher[out.length]); out += GAP) slip.gapAt(out.length, GAP);
        slip.expect(out.length);
        if (out.length < n) return;
        this.operator.onStroke = null;
        // the last lamp stays lit a moment before the ending
        void wait(0.6).then(() => resolve(out));
      };
      this.operator.gate = (L) => {
        if (out.length < n && L === p2.cipher[out.length]) return true;
        slip.refuse(out.length);
        return false;
      };
      this.operator.onStroke = (s) => {
        slip.typeAt(out.length, s.output);
        out += s.output;
        next();
      };
      next();
    });
  }

  /** The first part 2 only: a ghost finger walks through the procedure, one step at a time (back a step after a slip). */
  private coachPart2(slip: Part2Slip, p2: Part2, key: string): Part2Help {
    if (isPart2Coached()) return NO_HELP;
    setPart2Coached();
    // the finger goes to the first thumbwheel that still needs turning
    const wheelFor = (want: string) => {
      const now = windowLetters(this.operator.setting);
      const i = [0, 1, 2].find((r) => now[r] !== want[r]) ?? 0;
      return this.thumbMark(i);
    };
    let at = -1;
    const show = (n: number) => {
      if (n === at) return;
      at = n;
      if (n === 0) coach(wheelFor(p2.clear), `Turn the rotors to ${spaced(p2.clear)}: roll each thumbwheel, dragging it up or down.`, 'drag');
      else if (n === 1) coach(slip.keyEl, `Now type ${spaced(p2.indicator)} on the keys and watch which lamps light.`);
      else if (n === 2) coach(wheelFor(key), `The lamps lit ${spaced(key)}: the real key. Turn the rotors to it.`, 'drag');
      else coach(slip.printBtn, 'Press Print, then type the message on the machine. One try.');
    };
    show(0);
    return { at: show, stop: dismissCoach };
  }

  /** An invisible marker that follows thumbwheel i on screen, so the coach can point at the machine itself. */
  private thumbMark(i: number): HTMLElement {
    let el = this.thumbMarks[i];
    if (!el) {
      const mark = h('div', { class: 'thumb-mark', 'aria-hidden': 'true' });
      this.ui.append(mark);
      const v = new THREE.Vector3();
      this.stage.onFrame(() => {
        const p = this.stage.project(this.machine.thumbGrips[i].getWorldPosition(v));
        mark.style.transform = `translate(${p.x}px, ${p.y}px)`;
      });
      el = this.thumbMarks[i] = mark;
    }
    return el;
  }

  // ============================================================= training
  // The tutorial intercept: the guide points at every move with a few words
  // and a picture made of letter tiles. Nothing is scored or saved.

  /** A caption with nothing to point at, while the machine works (training only). */
  private tutSay(say: string, pic?: string) {
    if (this.tutorial && this.ui.classList.contains('tut')) this.guide!.show({ say, pic, gesture: 'none' });
  }

  /** A lesson (training only): why, in a picture and a few words; the game waits for Next. */
  private tutTeach(step: GuideStep): Promise<void> {
    return this.tutorial && this.ui.classList.contains('tut') ? this.guide!.teach(step) : Promise.resolve();
  }

  /**
   * Crib: the rule first, then the player's turn. Two spots are left, the crib
   * on the wrong one: they look for the twin; the finger only comes if they don't.
   */
  private async tutCrib() {
    const { cribPos } = this.p;
    const open = this.crib.openSpots();
    // every other spot has a twin (the crib fits only one): keep the nearest
    const decoy = open.filter((s) => s !== cribPos).sort((a, b) => Math.abs(a - cribPos) - Math.abs(b - cribPos))[0];
    this.crib.ruleOutSpots(open.filter((s) => s !== cribPos && s !== decoy));
    this.crib.moveTo(decoy, true);
    const col = this.crib.clashesAt(decoy)[0] ?? 0;
    const L = this.p.crib[col];
    const { callSign, crib } = this.p.operator;
    await this.tutTeach({ target: this.crib.el, say: `${callSign} always starts with this`, pic: tiles(crib.split(' ')[0]) });
    await this.tutTeach({ target: this.crib.el, say: 'Enigma never turns a letter into itself', pic: stack(L, L, 'bad') + NO });
    if (this.state !== 'crib') return;
    this.guide!.show(
      { target: this.crib.el, say: 'Spot a letter on its twin', gesture: 'none' },
      {
        after: 6000,
        step: () =>
          this.state === 'crib' && this.crib.spot === decoy
            ? { target: this.crib.cellAt(decoy + col), say: 'Same letter? Tap it', pic: stack(L, L, 'bad') + NO }
            : null,
      },
    );
  }

  /** Crib: a twin ruled the wrong spot out (tapped, or a lock that failed), and the crib slid to the last one. */
  private async tutLock(L: string) {
    await this.tutTeach({ target: this.crib.el, say: "A twin: the crib can't sit there", pic: stack(L, L, 'bad') + NO });
    if (this.state !== 'crib') return;
    this.guide!.show(
      { target: this.crib.el, say: 'No twins here: lock it', pic: YES, gesture: 'none' },
      { after: 4000, step: () => (this.state === 'crib' ? { target: this.crib.lockBtn, say: 'Lock it', pic: YES } : null) },
    );
  }

  /** The loop's letters in order round it, back to the first: W–E–R–W. */
  private loopPic(loop: number[]) {
    const edges = loop.map((k) => [this.p.cipher[this.p.cribPos + k], this.p.crib[k]]);
    const path = [...edges[0]];
    const used = new Set([0]);
    while (used.size < edges.length) {
      const at = path[path.length - 1];
      const j = edges.findIndex((e, k) => !used.has(k) && e.includes(at));
      if (j < 0) break;
      used.add(j);
      path.push(edges[j][0] === at ? edges[j][1] : edges[j][0]);
    }
    return path.map((L) => tiles(L)).join(LINK);
  }

  /**
   * Menu: the first time, what a column is and why a loop; then the loop's
   * columns glow and the player links them, the finger following only if they stall.
   */
  private async tutMenu(loop: number[], first = false) {
    const menu = this.menu;
    if (!menu || !loop.length) return;
    const pair = (k: number) => tiles(this.p.cipher[this.p.cribPos + k]) + LINK + tiles(this.p.crib[k]);
    if (first) {
      await this.tutTeach({ target: menu.colEl(loop[0]), say: 'Each column links two letters', pic: pair(loop[0]) });
      await this.tutTeach({ target: menu.el, say: 'A loop lets the Bombe test settings', pic: this.loopPic(loop) });
      if (this.state !== 'menu') return;
    }
    menu.hint(loop);
    const on = (i: number) => menu.colEl(i).classList.contains('on');
    const stray = [...Array(this.p.crib.length).keys()].find((i) => on(i) && !loop.includes(i));
    if (stray !== undefined) return this.guide!.show({ target: menu.colEl(stray), say: 'Not in the loop', pic: NO });
    const next = loop.find((i) => !on(i));
    if (next === undefined) return;
    const done = loop.filter(on).length;
    this.guide!.show(
      { target: menu.el, say: done === 0 ? 'Link the glowing columns' : 'Keep linking', gesture: 'none' },
      {
        after: done === 0 ? 6000 : 4000,
        step: () =>
          this.state === 'menu' && !on(next)
            ? { target: menu.colEl(next), say: done === loop.length - 1 ? 'Close the loop' : 'Tap to link', pic: pair(next) }
            : null,
      },
    );
  }

  /** Turnover: where the middle rotor has to move, what the small letters are, and what testing shows; then the player installs and tests. */
  private async tutTurnover(at: number) {
    const want = this.windowAt(at);
    await this.tutTeach({ target: this.tape.cellAt(at), say: 'The middle rotor has to move here' });
    await this.tutTeach({ target: this.tape.cellAt(at), say: "Small letters: the right rotor's window", pic: tiles(want, 'lit') });
    await this.tutTeach({ target: this.picker?.el, say: 'Each rotor moves it at its own letter. Test one to find out' });
    this.tutRotorNext();
  }

  /** Training, rotor turnover: the next thing to do, after each install, test and use. The finger comes only if they stall. */
  private tutRotorNext() {
    const picker = this.picker;
    if (!this.tutorial || this.state !== 'turnover' || !picker || this.busy) return;
    const at = this.p.turnoverAt ?? 0;
    const right = this.p.key.rotors[2];
    const toRight = (): GuideStep | null =>
      this.state === 'turnover' && !this.busy && this.installed !== right ? { target: picker.button(right), say: `Try rotor ${right}` } : null;
    if (!this.installed) return this.guide!.show({ target: picker.el, say: 'Install a rotor', gesture: 'none' }, { after: 6000, step: toRight });
    if (this.testedWith !== this.installed) return this.guide!.show({ target: picker.testBtn, say: 'Test it' });
    const kicks = this.lastRun.flatMap((s, i) => (s.stepped[1] ? [i] : []));
    if (kicks.includes(at)) return this.guide!.show({ target: picker.useBtn, say: 'Right on the red box: use it', pic: YES });
    const say = !kicks.length ? 'It never moved. Try another rotor' : kicks[0] < at ? 'Too early. Try another rotor' : 'Too late. Try another rotor';
    this.guide!.show({ target: this.tape.cellAt(kicks[0] ?? at), say, gesture: 'none' }, { after: 4000, step: toRight });
  }

  /** The word around message letter i: where it starts, and its letters. */
  private wordAt(i: number) {
    let start = 0;
    for (const w of this.p.plaintext.split(' ')) {
      if (i < start + w.length) return { start, len: w.length };
      start += w.length;
    }
    return { start: i, len: 1 };
  }

  /**
   * Cables: why some letters are wrong (the first time), then the player
   * looks for one (in the crib first, which is known); the finger follows if they stall.
   */
  private async tutPatch() {
    const text = this.decrypt();
    if (text === this.plain) return;
    const { cribPos, crib } = this.p;
    let i = [...text].findIndex((c, k) => k >= cribPos && k < cribPos + crib.length && c !== this.plain[k]);
    if (i < 0) i = [...text].findIndex((c, k) => c !== this.plain[k]);
    if (!this.tutCabled) {
      this.tutCabled = true;
      const k = this.p.missing.length - this.player.size;
      await this.tutTeach({ target: this.tape.el, say: `${k} cables missing: some letters are wrong` });
      if (this.state !== 'patch' || this.decrypt()[i] === this.plain[i]) return;
    }
    const { start, len } = this.wordAt(i);
    const word = [...text.slice(start, start + len)].map((c, k) => tiles(c, start + k === i ? 'bad' : '')).join('');
    this.guide!.show(
      { target: this.tape.el, say: this.player.size ? 'Find another wrong letter' : 'Find a wrong letter', gesture: 'none' },
      {
        after: this.player.size ? 5000 : 6000,
        step: () => (this.state === 'patch' && this.decrypt()[i] !== this.plain[i] ? { target: this.tape.cellAt(i), say: 'Tap the wrong one', pic: word } : null),
      },
    );
  }

  /** Cables: a right cable, and why it mended more than one letter. */
  private async tutFixed(pair: string) {
    await this.tutTeach({ target: this.tape.el, say: `One cable mends every ${pair[0]} and ${pair[1]}`, pic: tiles(pair[0]) + SWAP + tiles(pair[1]) + YES });
    if (this.state === 'patch') void this.tutPatch();
  }

  /** Cables: which letter makes the word read? The player reads it; the finger follows if they stall. */
  private tutOffer(i: number, want: string) {
    const btn = () => [...this.tape.el.querySelectorAll<HTMLButtonElement>('.typo-btn')].find((b) => b.textContent === want) ?? null;
    const { start, len } = this.wordAt(i);
    const asked = [...this.decrypt().slice(start, start + len)].map((c, k) => (start + k === i ? '<b class="gt bad">?</b>' : tiles(c))).join('');
    const word = [...this.plain.slice(start, start + len)].map((c, k) => tiles(c, start + k === i ? 'ok' : '')).join('');
    this.guide!.show(
      { target: btn()?.closest<HTMLElement>('.typo') ?? null, say: 'Which letter reads right?', pic: asked, gesture: 'none' },
      { after: 5000, step: () => (btn()?.isConnected ? { target: btn(), say: 'This one', pic: word } : null) },
    );
  }

  /**
   * Part 2, the first time through: roll to the start, type the key group, roll
   * to what the lamps lit, print. A slip of the finger sends the guide back a step.
   */
  private tutPart2(slip: Part2Slip, p2: Part2, key: string): Part2Help {
    if (this.tutGuided) {
      // a retry is the player's own: the written steps and hints come back
      this.ui.classList.remove('tut');
      return NO_HELP;
    }
    this.tutGuided = true;
    const wheel = (want: string) => {
      const now = windowLetters(this.operator.setting);
      return [0, 1, 2].find((r) => now[r] !== want[r]) ?? 0;
    };
    let at = 0;
    let shown = '';
    let ready = false; // after the lesson
    let stopped = false;
    const show = () => {
      if (!ready || stopped) return;
      const n = at;
      const w = n === 0 ? wheel(p2.clear) : n === 2 ? wheel(key) : -1;
      const sig = `${n}:${w}`;
      if (sig === shown) return;
      shown = sig;
      if (n === 0) this.guide!.show({ target: this.thumbMark(w), say: 'Roll to the start it gives', pic: tiles(p2.clear), gesture: 'roll', dim: false });
      else if (n === 1) this.guide!.show({ target: slip.keyEl, say: 'Type: the lamps light the key', pic: tiles(p2.indicator), gesture: 'none', dim: false });
      else if (n === 2) this.guide!.show({ target: this.thumbMark(w), say: 'Roll to the key the lamps lit', pic: tiles(key, 'lit'), gesture: 'roll', dim: false });
      else this.guide!.show({ target: slip.printBtn, say: 'Key set: print' });
    };
    // why the steps: part 2's key is hidden in the slip, enciphered on a start that is sent in clear
    void this.tutTeach({ target: slip.el, say: 'Part 2 hides its key in these', pic: tiles(p2.clear) + '<i class="ga">·</i>' + tiles(p2.indicator) }).then(() => {
      ready = true;
      show();
    });
    return {
      at: (n) => {
        at = n;
        show();
      },
      stop: () => {
        stopped = true;
        this.guide!.clear();
      },
    };
  }

  /** The end of training: the endings found so far, today's intercept, or part 2 again for another ending. */
  private tutorialEnd(route: Route) {
    this.guide?.clear();
    this.tutSeen.add(ENDING_OF[route]);
    if (!this.tutFinished) {
      this.tutFinished = true;
      setTutored();
      setCoached();
      setPart2Coached();
      track('tutorial_done', { route });
    }
    this.tape.show(false);
    this.hintBar.classList.add('hidden');
    this.state = 'result';
    music('ending');
    const p2 = this.p.part2;
    const go = h('button', { class: 'btn' }, "Today's intercept");
    go.addEventListener('click', leaveTraining);
    const again = h('button', { class: 'btn ghost' }, 'Another ending');
    again.addEventListener('click', () => void this.tutRetry());
    const ends = ENDINGS.map((e) => {
      const found = this.tutSeen.has(e);
      const clip = p2?.clips?.[e];
      const poster = clip?.replace(/\.mp4$/, '.jpg');
      return h(
        'div',
        { class: `tut-end ${found ? 'found' : 'hidden-end'}` },
        poster ? h('img', { src: `clips/${poster}`, alt: '', decoding: 'async' }) : null,
        found ? null : h('span', { class: 'q' }, '?'),
        h('b', {}, ENDING_NAME[e]),
      );
    });
    this.resultEl = h(
      'div',
      { class: 'result tut-done away' },
      h('div', { class: 'head' }, h('span', {}, 'Training')),
      h('div', { class: 'msg' }, this.p.plaintext),
      h('div', { class: 'from-row' }, h('div'), h('div', { class: 'stamp' }, 'BROKEN')),
      h('div', { class: 'tut-ends' }, ...ends),
      h('div', { class: 'actions' }, go, this.tutSeen.size < ENDINGS.length ? again : null),
    );
    this.ui.append(this.resultEl);
    void this.resultEl.offsetWidth;
    this.resultEl.classList.remove('away');
    sfx.stamp();
    this.frameResult(this.resultEl.offsetHeight + 24, true, 1.6);
  }

  /** Training's part 2 again, the player's own way, for another ending. */
  private async tutRetry() {
    const p2 = this.p.part2;
    if (!p2 || this.state !== 'result') return;
    this.resultShot++;
    this.resultEl?.remove();
    this.resultEl = null;
    this.plugDayKey();
    this.hintBar.classList.remove('hidden');
    this.tutorialEnd(await this.part2(p2, false));
  }

  /** The result card's ending line, and (on Reddit) how today's players split. */
  private endingRow(r: DayResult) {
    const p2 = this.p.part2;
    if (!p2 || !r.ending || !r.route) return '';
    const counts = this.social?.stats.endings ? { ...this.social.stats.endings } : undefined;
    // the stats came with the page: count this player's own first ending in
    if (counts && !this.replay && !this.reviewing) counts[r.ending]++;
    const split = counts ? endingSplit(counts) : null;
    // part 2 again, for another ending: a lost day never got a part 2 to retry
    const again = r.route === 'lost' ? null : h('button', { class: 'again', html: icons.restart }, 'Another ending');
    again?.addEventListener('click', () => void this.retryPart2());
    const shown = this.retry ?? { ending: r.ending, route: r.route };
    return h(
      'div',
      { class: 'ending-row' },
      h('b', {}, `${ENDING_NAME[shown.ending]} ending`),
      lineFor(shown.route, p2),
      this.retry ? h('span', { class: 'split' }, `Retry · scored: ${ENDING_NAME[r.ending]}`) : null,
      split ? h('span', { class: 'split' }, `Today: ${split}`) : null,
      again,
    );
  }

  /**
   * Back to part 2 from the result card, to print again and reach another ending.
   * The day's first print stays the scored one, and the one Reddit's split counts.
   */
  private async retryPart2() {
    const p2 = this.p.part2;
    const shown = this.shown;
    if (!p2 || !shown || this.state !== 'result') return;
    this.resultShot++; // a result flight still landing mustn't set the camera orbiting
    this.operator.disable();
    this.pill?.classList.add('hidden');
    this.resultEl?.remove();
    this.resultEl = null;
    // part 2 prints through the day's cables, all of them, as it did after part 1
    this.plugDayKey();
    this.hintBar.classList.remove('hidden');
    track('part2_retry', { day: this.day });
    const route = await this.part2(p2, false);
    this.retry = { ending: ENDING_OF[route], route };
    this.hintBar.classList.add('hidden');
    this.state = 'result';
    this.showResult(shown.best, shown.now);
    this.frameResult(this.resultEl!.offsetHeight + 24, true, 1.6);
  }

  private showResult(best: DayResult, now: DayResult) {
    this.shown = { best, now };
    music('ending');
    const breaks = totalBreaks();
    const rank = rankFor(breaks);
    const streak = currentStreak(this.day);
    const compose = h('div', { class: 'compose', style: 'display:none' });
    // on Reddit, Share asks first: the exact text, who it posts as and where
    const confirm = h('div', { class: 'compose confirm', style: 'display:none' });
    const commentBtn = h('button', { class: this.week ? 'btn ghost' : 'btn' }, 'Comment');
    const inspectBtn = h('button', { class: 'btn ghost' }, 'Inspect');
    const shareLabel = 'Share';
    const shareBtn = h('button', { class: 'btn' }, shareLabel);
    // on Reddit only codebreakers may send on the day's key; the server enforces it too
    const canSend = !(this.social && now.lost);
    // pictures over labels: the trail shows every slip, the stars the helps, a flame the streak
    const tally = h(
      'div',
      { class: 'tally' },
      this.week ? trailMarks(now.trail ?? '') : h('span'),
      h('span', { class: 'time', role: 'img', 'aria-label': `Time ${fmtClock(now.seconds)}` }, fmtClock(now.seconds)),
      h('span', { class: 'streak', role: 'img', title: 'Streak', 'aria-label': `Streak ${streak}`, html: icons.flame }, String(streak)),
    );
    // the rank, a pip for each break between it and the next, and the next one
    const next = rank.next;
    const pips = next
      ? h(
          'span',
          { class: 'pips', role: 'img', 'aria-label': `${next.need} more break${next.need > 1 ? 's' : ''} to ${next.name}` },
          ...Array.from({ length: next.span }, (_, i) => h('i', { class: i < next.span - next.need ? 'on' : '' })),
        )
      : null;
    this.resultEl = h(
      'div',
      { class: 'result away' },
      // the restart icon, as while playing: straight back into the intercept, for another go
      h('div', { class: 'head' }, h('span', {}, this.dateLabel), this.restartButton()),
      h('div', { class: 'msg' }, this.p.plaintext),
      h(
        'div',
        { class: 'from-row' },
        h(
          'div',
          {},
          now.stars
            ? h('div', { class: 'stars', 'aria-label': `${now.stars} of 3 stars` }, '★'.repeat(now.stars), h('span', {}, '★'.repeat(3 - now.stars)))
            : '',
          this.replay && !this.reviewing ? h('div', { class: 'from' }, 'Replay, not scored') : '',
        ),
        h('div', { class: 'stamp' }, now.lost ? 'LOST' : 'BROKEN'),
      ),
      this.endingRow(now),
      tally,
      h(
        'div',
        { class: 'rank' },
        h('b', {}, rank.name),
        next ? h('span', { class: 'to' }, pips, h('span', { class: 'next' }, next.name)) : null,
        best.clean ? h('span', { class: 'clean' }, 'Clean break') : '',
      ),
      this.social ? (this.chatterEl = h('div', { class: 'chatter' })) : '',
      this.week || this.social
        ? h('div', { class: 'actions' }, shareBtn, canSend ? commentBtn : null, inspectBtn)
        : h('div', { class: 'actions' }, commentBtn, inspectBtn),
      compose,
      confirm,
    );
    // spoiler-free summary for the day's Reddit thread
    shareBtn.addEventListener('click', () => {
      if (!this.social) {
        void navigator.clipboard?.writeText(resultSummary(this.day, now, this.week ? this.stages : undefined));
        shareBtn.textContent = 'Copied';
        setTimeout(() => (shareBtn.textContent = shareLabel), 1200);
        return;
      }
      if (confirm.style.display === 'block') {
        confirm.style.display = 'none';
        return;
      }
      const social = this.social;
      shareBtn.disabled = true;
      social
        .sharePreview()
        .then((preview) => {
          compose.style.display = 'none';
          this.buildConfirm(confirm, preview, () => {
            shareBtn.textContent = 'Posted';
            shareBtn.disabled = true;
          });
          confirm.style.display = 'block';
          confirm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          shareBtn.disabled = false;
        })
        .catch((err: Error) => {
          shareBtn.disabled = false;
          this.toast(err.message);
        });
    });
    commentBtn.addEventListener('click', () => {
      confirm.style.display = 'none';
      compose.style.display = compose.style.display === 'none' ? 'block' : 'none';
      if (compose.style.display === 'block') {
        track('coded_comment_open');
        this.buildCompose(compose);
      }
    });
    inspectBtn.addEventListener('click', () => this.minimiseResult());
    this.ui.append(this.resultEl);
    if (this.social) this.renderChatter(this.social.chatter);
    void this.resultEl.offsetWidth; // commit the off-screen state so it slides in
    this.resultEl.classList.remove('away');
    sfx.stamp();
  }

  private buildCompose(box: HTMLElement) {
    if (box.childElementCount) return;
    const out = h('div', { class: 'out' });
    const input = h('input', { maxlength: MAX_CODED, placeholder: 'your message', autocomplete: 'off', spellcheck: 'false' });
    const key: EnigmaKey = { ...this.p.key, plugs: [...this.p.given, ...this.p.missing] };
    const render = () => (out.textContent = encipher(input.value, key));
    input.addEventListener('input', render);
    const note = h(
      'div',
      { class: 'note' },
      this.social
        ? `Posts to the thread as u/${this.social.username ?? 'you'}, enciphered on today's key: only players who finish today's intercept can read it. Letters only.`
        : "Enciphered on today's key. On Reddit it posts to the thread as ciphertext — only today's codebreakers read it in the clear.",
    );
    const label = this.social ? 'Post to thread' : 'Copy ciphertext';
    const send = h('button', { class: this.social ? 'btn' : 'btn ghost' }, label);
    send.addEventListener('click', () => {
      if (!this.social) {
        void navigator.clipboard?.writeText(out.textContent || '');
        send.textContent = 'Copied';
        setTimeout(() => (send.textContent = label), 1200);
        return;
      }
      if (!out.textContent) return this.toast('Write a message first.');
      const social = this.social;
      send.disabled = true;
      send.textContent = 'Posting…';
      social
        .coded(input.value)
        .then((r) => {
          input.value = '';
          render();
          note.textContent = 'Posted to the thread.';
          social.chatter = r.chatter;
          this.renderChatter(r.chatter);
        })
        .catch((err: Error) => this.toast(err.message))
        .finally(() => {
          send.disabled = false;
          send.textContent = label;
        });
    });
    box.append(input, out, note, h('div', { class: 'actions' }, send));
    input.focus();
  }

  /**
   * Share's confirm step on Reddit: the result exactly as it will be posted, as the
   * player, under the post's pinned results comment. Nothing posts until they tap
   * Post; Cancel closes it. If Reddit won't post it as them, they see why and can
   * try again.
   */
  private buildConfirm(box: HTMLElement, preview: SharePreviewResponse, posted: () => void) {
    const label = 'Post';
    const post = h('button', { class: 'btn' }, label);
    const cancel = h('button', { class: 'btn ghost' }, 'Cancel');
    cancel.addEventListener('click', () => (box.style.display = 'none'));
    post.addEventListener('click', () => {
      post.disabled = cancel.disabled = true;
      post.textContent = 'Posting…';
      this.social!.share()
        .then(() => {
          box.style.display = 'none';
          track('result_shared', { day: this.day });
          this.toast('Posted under the pinned results comment.');
          posted();
        })
        .catch((err: Error) => {
          this.toast(err.message);
          post.textContent = label;
          post.disabled = cancel.disabled = false;
        });
    });
    box.replaceChildren(
      h('div', { class: 'k' }, 'Post your result?'),
      h('div', { class: 'preview' }, preview.text),
      h('div', { class: 'note' }, `Posts as u/${preview.username}, as a reply under the pinned Codebreaker results comment. Nothing is posted until you tap Post.`),
      h('div', { class: 'actions' }, post, cancel),
    );
  }

  /** The day's coded comments, read on the day's key (you only see this once you've finished). */
  private renderChatter(list: ChatterItem[]) {
    if (!this.chatterEl) return;
    const lines = list
      .slice(0, 12)
      .map((c) => h('div', { class: 'line' }, h('b', {}, `u/${c.author}`), ` ${decipher(c.groups, this.p.key)}`));
    this.chatterEl.replaceChildren(
      h('div', { class: 'k' }, list.length ? "Hut chatter · decoded on today's key" : 'Hut chatter'),
      ...(lines.length ? lines : [h('div', { class: 'line empty' }, 'No coded comments yet. Send the first one.')]),
    );
  }

  private toast(text: string) {
    const t = h('div', { class: 'toast' }, text);
    this.ui.append(t);
    setTimeout(() => t.remove(), 3200);
  }

  private minimiseResult() {
    this.resultEl?.classList.add('away');
    if (!this.pill) {
      this.pill = h('button', { class: 'btn pill' }, 'Show result');
      this.pill.addEventListener('click', () => {
        this.operate(false);
        this.resultEl?.classList.remove('away');
        this.pill?.classList.add('hidden');
        this.frameResult(this.resultEl!.offsetHeight + 24, true);
      });
      this.ui.append(this.pill);
    }
    this.pill.classList.remove('hidden');
    // the card's gone: bring the machine down into its space, keyboard within reach
    this.frameResult(180, false);
    this.plugDayKey();
    this.operate(true);
    track('machine_inspect', { from: 'result' });
  }

  /**
   * The day's whole key on the plugboard: every cable in (a result read from home
   * never ran the machine), and no stray cable from a free-hand guess.
   */
  private plugDayKey() {
    const key = this.p.key.plugs.map((c) => [...c].sort().join(''));
    for (const c of this.machine.cablePairs()) if (!key.includes(c)) void this.machine.removeCable(c);
    for (const c of key) void this.machine.addCable(c, 'given');
  }

  /** Re-frames the result shot over `bottom` px of UI; the latest call wins if they overlap. */
  private frameResult(bottom: number, autoRotate: boolean, dur = 0.8) {
    const shot = ++this.resultShot;
    void this.stage.fly(SHOTS.result, dur, { top: 20, bottom }).then(() => {
      if (shot === this.resultShot) this.stage.setOrbit(true, autoRotate);
    });
  }

  // ================================================================= frame
  private frame(dt: number) {
    this.machine.update(dt);
    const playing = this.state === 'crib' || this.state === 'menu' || this.state === 'turnover' || this.state === 'patch';
    if (this.state !== this.helpState) {
      this.helpState = this.state;
      this.helpLevel = 0;
    }
    this.helpBtn.classList.toggle('hidden', !playing || this.over || this.helpLevel >= 3 || this.tutorial);
    const label = ['Help', 'More help', 'Do it for me'][this.helpLevel] ?? '';
    if (this.helpBtn.textContent !== label) this.helpBtn.textContent = label;
    if (playing) {
      this.elapsed += dt;
      this.timerEl.textContent = fmtClock(this.elapsed);
    }
    if (this.state === 'home') {
      // the play button rides on the intercept slip inside the lid
      const p = this.stage.project(this.machine.slipAnchor.getWorldPosition(new THREE.Vector3()));
      this.playBtn.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
    }
  }
}
