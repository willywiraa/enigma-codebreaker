// Game flow: home (inspect the machine) → intro → the day's puzzles → finale
// → result. The machine is the stage for every beat.
//
// classic: slide the crib → watch the run → fix 2–3 swapped letters.
// week (prototype): each day chains 2–4 puzzle types in Bletchley's order —
//   crib hunt → menu loop → [the machine run] → rotor turnover → cryptogram —
//   with three mistakes allowed across the whole day before the intercept is lost.
import * as THREE from 'three';
import type { ChatterItem, DayStats, PostedResponse } from '../shared/api';
import { decipher, encipher, MAX_CODED } from '../shared/coded';
import { Enigma, QWERTZ_ROWS, ROTORS, chr, idx, lettersOnly, type EnigmaKey, type KeyStroke, type RotorName } from '../shared/enigma';
import { resultSummary, STAGE_LABEL } from '../shared/progress';
import { msToNextKey, type Mode, type Puzzle, type StageKind } from '../shared/puzzle';
import { isMuted, setMuted, sfx, unlockAudio, whir } from './audio';
import { EnigmaMachine } from './scene/machine';
import { SHOTS, Stage } from './scene/stage';
import { getTimeScale, setTimeScale, wait } from './scene/tween';
import { currentStreak, rankFor, recordResult, resultFor, totalBreaks, type DayResult } from './storage';
import { track } from './track';
import { fmtClock, fmtCountdown, h, icons } from './ui/dom';
import { MenuBoard } from './ui/menu';
import { RotorPicker } from './ui/rotorpick';
import { CribRule, DecryptTape } from './ui/tape';
import { buildInterrogation, clueLabel, type Clue, type Interrogation } from '../shared/interrogation';
import { InterrogationSheet } from './ui/interrogation';
import { coach, dismissCoach } from './ui/coach';
import { isCoached, isExpert, setCoached, setExpert } from './settings';

type State = 'home' | 'intro' | 'interrogate' | 'crib' | 'menu' | 'run' | 'turnover' | 'patch' | 'finale' | 'result';
const CABLES = 10;
const MISTAKES = 3;
const LABEL = STAGE_LABEL;

/** Playing on Reddit: the day's community and its coded thread (null in plain local play). */
export interface Social {
  username: string | null;
  stats: DayStats;
  chatter: ChatterItem[];
  coded(text: string): Promise<PostedResponse>;
  share(): Promise<PostedResponse>;
}
/** The right window letter just after each rotor kicks the middle one over ("Royal Flags Wave Kings Above"). */
const KICK = (r: RotorName) => chr(idx(ROTORS[r].notch) + 1);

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
  private menu: MenuBoard | null = null;
  private picker: RotorPicker | null = null;
  private chatterEl: HTMLElement | null = null;
  private reviewing = false; // opened the result from home, without replaying
  private slip: { no: string; date: string; op: string };
  // interrogation
  private iv: Interrogation;
  private sheet: InterrogationSheet;
  private clues: Clue[] = [];
  // relaxed play (the default) and help
  private expert = isExpert();
  private coaching = !isCoached();
  private helps = 0;
  private slips = 0;
  private helpLevel = 0;
  private helpState: State = 'home';
  private helpBtn!: HTMLButtonElement;

  // dom
  private cluesEl!: HTMLElement;
  private homeTop!: HTMLElement;
  private homeBottom!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private hintBar!: HTMLElement;
  private hintEl!: HTMLElement;
  private stepEls: HTMLElement[] = [];
  private timerEl!: HTMLElement;
  private skipEl!: HTMLElement;
  private readout!: HTMLElement;
  private countdownEl!: HTMLElement;
  private crib: CribRule;
  private tape: DecryptTape;
  private resultEl: HTMLElement | null = null;
  private pill: HTMLElement | null = null;

  constructor(
    private stage: Stage,
    private machine: EnigmaMachine,
    private p: Puzzle,
    private day: number,
    private dateLabel: string,
    private mode: Mode = 'classic',
    private social: Social | null = null,
  ) {
    this.plain = lettersOnly(p.plaintext);
    this.replay = !!resultFor(day);
    this.stages = this.week ? (p.stages ?? ['cryptogram']) : ['crib', 'cryptogram'];
    this.seq = this.week
      ? [...this.stages.filter((s) => s === 'crib' || s === 'menu'), 'run', ...this.stages.filter((s) => s === 'turnover' || s === 'cryptogram')]
      : ['crib', 'run', 'cryptogram'];
    this.slip = { no: `No. ${day + 1}`, date: dateLabel.toUpperCase(), op: p.operator.callSign };
    const startPos = p.cribPos < (p.cipher.length - p.crib.length) / 2 ? p.cipher.length - p.crib.length : 0;
    // week mode hides clashes while dragging: spotting them is the puzzle
    this.crib = new CribRule(p.cipher, p.crib, startPos, `Intercept No. ${day + 1} · from ${p.operator.callSign}`, !this.week);
    this.tape = new DecryptTape(p.plaintext, p.cribPos, p.crib.length, 'Decrypt');
    this.iv = buildInterrogation(p, day, this.stages);
    this.sheet = new InterrogationSheet(this.iv);
    this.sheet.onClue = (c) => this.pinClue(c);
    this.buildHome();
    this.buildHud();
    this.ui.append(this.crib.el, this.tape.el, this.sheet.el);
    this.crib.onDrop = (pos, clashes) => this.onCribDrop(pos, clashes);
    this.tape.onLetterTap = (L) => this.state === 'patch' && this.expert && this.onSocket(L);
    this.tape.onCellTap = (i) => this.state === 'patch' && !this.expert && this.onTypoTap(i);
    this.sheet.onArm = () => {
      if (this.coaching) coach(this.sheet.evidenceEl, 'Read the evidence. One answer can’t be true: tap it.');
    };

    stage.onTap = (ray) => this.onTap(ray);
    stage.onHover = (ray) => {
      const over = !!ray && this.state === 'home' && ray.intersectObject(machine.group, true).length > 0;
      stage.renderer.domElement.style.cursor = over ? 'pointer' : '';
    };
    stage.onFrame((dt) => this.frame(dt));
    // tap anywhere to hurry a cinematic along
    window.addEventListener('pointerdown', () => {
      if (this.state === 'intro' || this.state === 'run' || this.state === 'finale') setTimeScale(Math.max(getTimeScale(), 3.5));
    });
    if (this.replay) machine.setSlip({ ...this.slip, stamp: resultFor(day)?.lost ? 'LOST' : 'BROKEN' });
    this.enterHome(false);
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
    this.homeTop = h(
      'div',
      { class: 'home-top fade' },
      h(
        'div',
        {},
        h('div', { class: 'brand' }, 'CODEBREAKER'),
        h('div', { class: 'issue' }, `Intercept No. ${this.day + 1} · ${this.dateLabel}${this.week ? ' · week prototype' : ''}`),
        h('div', { class: 'credit' }, 'Made by Willy & Felix'),
      ),
      h('div', { class: 'home-tools' }, modeBtn, sound),
    );
    this.countdownEl = h('span', { class: 'v' }, '--:--:--');
    const done = resultFor(this.day);
    const rank = rankFor(totalBreaks());
    this.homeBottom = h(
      'div',
      { class: 'home-bottom fade' },
      h('div', { class: 'inspect-hint' }, 'Drag to inspect · tap the machine to begin'),
      h(
        'div',
        { class: 'docket' },
        h('div', { class: 'from' }, h('b', {}, this.p.operator.callSign), this.p.operator.habit),
        this.week ? h('div', { class: 'plan' }, `Today: ${this.seq.map((s) => LABEL[s]).join(' · ')}`) : null,
        this.social ? this.teaser(!!done) : null,
        h('div', { class: 'stat' }, h('span', { class: 'k' }, done ? (done.lost ? 'Lost after' : 'Broken in') : 'Next key in'), done ? h('span', { class: 'v' }, fmtClock(done.seconds)) : this.countdownEl),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Streak'), h('span', { class: 'v' }, String(currentStreak(this.day)))),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Rank'), h('span', { class: 'v' }, rank.name)),
      ),
    );
    this.playBtn = h(
      'button',
      { class: 'play-anchor fade', 'aria-label': 'Decode the intercept' },
      h('div', { class: 'play-disc', html: icons.play }),
      h('div', { class: 'play-label' }, done ? 'Replay intercept' : 'Decode intercept'),
    );
    this.playBtn.addEventListener('click', () => this.start());
    this.ui.append(this.homeTop, this.homeBottom, this.playBtn);
  }

  /** The day's community on the home docket: who broke it, and the coded thread (locked until you finish). */
  private teaser(done: boolean) {
    const { stats, chatter } = this.social!;
    const n = chatter.length;
    const line = [
      `${stats.breaks.toLocaleString('en-GB')} codebreaker${stats.breaks === 1 ? '' : 's'} broke it today`,
      n ? `${n} coded message${n === 1 ? '' : 's'} in the thread` : '',
    ].filter(Boolean);
    const box = h('div', { class: 'teaser' }, h('div', { class: 'teaser-line' }, line.join(' · ')));
    if (!done) {
      // a taste of the locked thread: you can see it, you can't read it
      for (const c of chatter.slice(0, 2)) box.append(h('div', { class: 'locked' }, h('b', {}, `u/${c.author}`), ` ${c.groups.slice(0, 29)}…`));
      if (n) box.append(h('div', { class: 'teaser-hint' }, 'Break the intercept to read them.'));
    } else {
      const read = h('button', { class: 'btn ghost light thread-btn' }, n ? 'Read the thread' : 'Your result');
      read.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openResultFromHome();
      });
      box.append(read);
    }
    return box;
  }

  /** A returning player reads the result card and thread without replaying. */
  private openResultFromHome() {
    const done = resultFor(this.day);
    if (!done || this.state !== 'home') return;
    this.reviewing = true;
    this.solved = done.lost ? 0 : this.stages.length;
    this.showHome(false);
    this.state = 'result';
    this.showResult(done, done);
    void this.stage.fly(SHOTS.result, 1.2, { top: 20, bottom: this.resultEl!.offsetHeight + 24 }).then(() => this.stage.setOrbit(true, true));
  }

  private enterHome(fly = true) {
    this.state = 'home';
    this.showHome(true);
    const safe = { top: 70, bottom: this.homeBottom.offsetHeight + 24 };
    if (fly) void this.stage.fly(SHOTS.home, 1.4, safe).then(() => this.stage.setOrbit(true));
    else {
      this.stage.setSafeArea(safe.top, safe.bottom);
      void this.stage.fly(SHOTS.home, 0.01).then(() => this.stage.setOrbit(true, false));
    }
  }

  private showHome(on: boolean) {
    for (const el of [this.homeTop, this.homeBottom, this.playBtn]) el.classList.toggle('hidden', !on);
  }

  // ==================================================================== hud
  private buildHud() {
    const names = ['Room 3', ...(this.week ? this.seq.map((s) => LABEL[s]) : ['Crib', 'Machine', 'Cables'])];
    const steps = h('div', { class: 'steps' });
    names.forEach((n, i) => {
      if (i) steps.append(h('i'));
      const s = h('span', {}, n);
      this.stepEls.push(s);
      steps.append(s);
    });
    this.timerEl = h('span', { class: 'timer' }, '0:00');
    this.helpBtn = h('button', { class: 'help-btn hidden' }, 'Help');
    this.helpBtn.addEventListener('click', () => this.help());
    steps.append(this.helpBtn, this.timerEl);
    this.hintEl = h('div', { class: 'hint' });
    this.cluesEl = h('div', { class: 'clues' });
    this.hintBar = h('div', { class: 'hint-bar fade hidden' }, steps, this.hintEl, this.cluesEl);
    this.skipEl = h('div', { class: 'skip-hint fade hidden' }, 'tap to hurry the machine');
    this.readout = h('div', { class: 'readout fade hidden' });
    this.ui.append(this.hintBar, this.skipEl, this.readout);
  }

  private hint(html: string) {
    this.hintEl.innerHTML = html;
    this.hintEl.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }

  /** Marks puzzle step i on (0 = first puzzle step); -1 is the interrogation room. */
  private step(i: number) {
    const on = i + 1;
    this.stepEls.forEach((el, k) => {
      el.classList.toggle('on', k === on);
      el.classList.toggle('done', k < on);
    });
  }

  // ========================================================== interrogation
  private clue<K extends Clue['kind']>(kind: K) {
    return this.clues.find((c) => c.kind === kind) as Extract<Clue, { kind: K }> | undefined;
  }

  private pinClue(c: Clue) {
    this.clues.push(c);
    const strong = c.kind === 'cable' || c.kind === 'rotor';
    this.cluesEl.append(h('div', { class: `clue pinned${strong ? ' strong' : ''}` }, clueLabel(c)));
    track('clue_earned', { kind: c.kind });
    if (c.kind === 'zone') this.crib.setZone(c.from, c.to);
  }

  /** Room 3: question the detainee; clues pin under the hint for the rest of the day. */
  private async interrogate() {
    this.state = 'interrogate';
    this.step(-1);
    this.cinematic(false);
    this.hint('An intruder was caught near the set. Listen: every answer is a clue for the machine.');
    const shown = this.sheet.open();
    await this.stage.fly(SHOTS.crib, 0.9, this.safeFor(this.sheet.el));
    await shown;
    await new Promise<void>((resolve) => (this.sheet.onDone = resolve));
    track('interrogation_done', { clues: this.clues.length, caught: this.sheet.caught });
    await this.stage.fly(SHOTS.crib, 0.8, this.safeFor(this.crib.el));
  }

  /** One line for the stage hints: what the detainee gave away that helps here. */
  private fromDetainee(kind: Clue['kind']) {
    const c = this.clue(kind);
    if (!c) return '';
    if (c.kind === 'zone') return ` The detainee said it starts on a <em>marked letter</em> (${c.from + 1}–${c.to + 1}).`;
    if (c.kind === 'word') return ` The detainee let slip <em>${c.word}</em>: find it in the decrypt.`;
    if (c.kind === 'cable') return ` The detainee's cable <em>${c.pair[0]}–${c.pair[1]}</em> is already in.`;
    return ` The detainee swore rotor <em>${c.rotor}</em> sits on the right.`;
  }

  private stepTo(s: StageKind | 'run') {
    this.step(this.seq.indexOf(s));
  }

  private cinematic(on: boolean) {
    this.skipEl.classList.toggle('hidden', !on);
    if (!on) setTimeScale(1);
  }

  private safeFor(panel: HTMLElement | null) {
    const top = this.hintBar.getBoundingClientRect().bottom + 8;
    const bottom = panel ? panel.offsetHeight + 24 : 30;
    return { top, bottom };
  }

  // ============================================================== the run
  private async start() {
    if (this.state !== 'home') return;
    this.state = 'intro';
    unlockAudio();
    track('intercept_open', { day: this.day, replay: this.replay, expert: this.expert });
    this.sheet.tries = this.expert ? 1 : 2;
    this.timerEl.style.display = this.expert ? '' : 'none';
    this.crib.tapToPlace = !this.expert;
    this.tape.setDefaultNote(this.expert ? 'tap a letter to pick its socket' : 'tap a wrong letter to fix it');
    if (!this.expert) this.crib.setLive(true);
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
    await this.interrogate();
    this.cinematic(true);
    // relaxed: the tape starts on the marked letters, one spot off the answer
    const zone = this.clue('zone');
    if (!this.expert && zone) this.crib.moveTo(zone.from === this.p.cribPos ? zone.to : zone.from);

    if (this.week) return void this.playWeek();

    this.crib.show(true);
    await this.crib.typeIn();
    this.cinematic(false);
    this.state = 'crib';
    this.hint(
      this.expert
        ? `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>. Enigma never turns a letter into itself — slide the tape until no letter sits on its twin.${this.fromDetainee('zone')}`
        : this.relaxedCribHint(),
    );
    this.coachCrib();
  }

  private relaxedCribHint() {
    return `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>. Enigma never turns a letter into itself, so the crib can't sit where a letter lands on its twin (it turns red). Tap a <em>marked letter</em> to try the crib there.`;
  }

  private coachCrib() {
    if (!this.coaching) return;
    const zone = this.clue('zone');
    coach(this.crib.cellAt(zone ? zone.from : this.p.cribPos), 'Tap a marked letter to try the crib there. Red means it can’t sit there.');
  }

  private onCribDrop(pos: number, clashes: number[]) {
    if (this.state !== 'crib') return;
    if (clashes.length) {
      this.misdrops++;
      sfx.clash();
      this.crib.shake();
      track('crib_misdrop', { pos });
      if (this.miss()) return;
      const L = this.p.crib[clashes[0]];
      const parts = [
        `<span class="bad">${L} over ${L}.</span> A letter can't encrypt to itself, so the crib can't sit here.`,
        clashes.length > 1 ? `${clashes.length} clashes.` : '',
        this.stakes(),
      ];
      this.hint(parts.filter(Boolean).join(' '));
      return;
    }
    sfx.lock();
    this.crib.lock();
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
      // the run is a short payoff here, not the show
      setTimeScale(4);
      this.hint(
        this.stages.includes('menu')
          ? `Menu closed. The Bombe runs it against every rotor setting…`
          : this.stages.includes('crib')
            ? `Crib locked at letter ${this.p.cribPos + 1}. The machine tests every rotor setting against it…`
            : `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>. The machine tests every rotor setting against it…`,
      );
    } else this.hint(`No clashes — crib locked at letter ${this.p.cribPos + 1}. The machine tests every rotor setting against it…`);
    await wait(0.7);
    this.crib.show(false);
    await Promise.all([this.stage.fly(SHOTS.rotors, 1.3, this.safeFor(null)), this.machine.openCover(true, 1.1)]);

    // ----- the run: rotors whirl, lamps chatter, a counter races
    const stopWhir = whir();
    this.machine.startSpin();
    this.readout.classList.remove('hidden');
    let flicker = true;
    let lit: string | null = null;
    const chatter = (async () => {
      while (flicker) {
        this.machine.lamp(lit, false);
        lit = chr(Math.floor(Math.random() * 26));
        this.machine.lamp(lit, true);
        if (Math.random() < 0.25) this.machine.pressKey(chr(Math.floor(Math.random() * 26)), 0.05);
        await wait(0.055);
      }
      this.machine.lamp(lit, false);
    })();
    const total = 60 * 17576;
    const t0 = { v: 0 };
    const counter = (async () => {
      const dur = 2.8;
      let t = 0;
      while (t < dur) {
        await wait(0.05);
        t += 0.05;
        t0.v = Math.floor(total * Math.pow(Math.min(1, t / dur), 1.6));
        this.readout.innerHTML = `<div class="big">${t0.v.toLocaleString('en-GB')}</div><div class="small">settings tested</div>`;
      }
    })();
    await counter;
    flicker = false;
    await chatter;
    stopWhir();
    await this.machine.landRotors(key.positions, 1.5);
    sfx.thunk();
    const letters = key.positions.map((p) => chr(p)).join(' ');
    // on a turnover day the right-hand rotor is the puzzle, so keep it hidden
    const names = turnover ? `${key.rotors[0]} · ${key.rotors[1]} · ?` : key.rotors.join(' · ');
    this.readout.innerHTML = `<div class="big">${letters}</div><div class="small">rotors ${names}</div>`;
    this.hint(
      turnover
        ? `<em>Stop.</em> Rotors at <em>${letters}</em> fit the crib, but the right-hand rotor's turnover notch is still unknown. The run also gives up most of the plugboard.`
        : `<em>Stop.</em> Rotors ${names} at <em>${letters}</em> fit the crib. The run also gives up most of the plugboard.`,
    );
    await wait(1.5);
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
      await wait(0.24);
    }
    await Promise.all(plugging);
    // the cable the detainee confessed goes in too, locked like the machine's own
    const told = this.clue('cable');
    if (told && !this.player.has(told.pair)) {
      this.player.add(told.pair);
      await this.machine.addCable(told.pair, 'given');
      sfx.plugIn();
      if (this.week) this.trail += '🟩';
    }
    this.hint(
      told
        ? `<em>${given.length} of ${CABLES}</em> cables recovered, plus <em>${told.pair[0]}–${told.pair[1]}</em> from the detainee. Let the machine read the intercept with them.`
        : `<em>${given.length} of ${CABLES}</em> cables recovered. Let the machine read the intercept with them.`,
    );
    await wait(0.6);

    // ----- the machine types the intercept, lamps spell the partial decrypt
    await this.stage.fly(SHOTS.typing, 1.2, this.safeFor(this.tape.el));
    this.noisy = await this.typeThrough({ ...key, plugs: [...given, ...this.player] }, 0.1, { noRightTurnover: turnover });
    this.cinematic(false);
    track('machine_run_done', { misdrops: this.misdrops });
    if (this.week) return;

    // ----- plugboard beat
    this.state = 'patch';
    this.step(2);
    this.lastCorrect = this.correctCount(this.decrypt());
    await this.stage.fly(SHOTS.plugboard, 1.1, this.safeFor(this.tape.el));
    this.tape.setCables(given.length, this.player.size, CABLES);
    if (this.decrypt() === this.plain) return void this.finale();
    const missing = CABLES - given.length - this.player.size;
    this.hint(
      this.expert
        ? `${missing} cable${missing === 1 ? ' is' : 's are'} still in the box, so some letters come out swapped. The crib must read <em>${this.p.operator.crib}</em> — tap two sockets to cable them.${this.fromDetainee('word')}`
        : this.relaxedPatchHint(missing),
    );
    this.coachPatch();
  }

  private relaxedPatchHint(k: number) {
    return `${k} pair${k === 1 ? '' : 's'} of letters ${k === 1 ? 'is' : 'are'} still swapped. The crib must read <em>${this.p.operator.crib}</em>, so start there: <em>tap a wrong letter</em> and pick what it should read.${this.fromDetainee('word')}`;
  }

  private coachPatch() {
    if (!this.coaching) return;
    const text = this.decrypt();
    const { cribPos, crib } = this.p;
    let i = [...text].findIndex((c, k) => k >= cribPos && k < cribPos + crib.length && c !== this.plain[k]);
    if (i < 0) i = [...text].findIndex((c, k) => c !== this.plain[k]);
    if (i >= 0) coach(this.tape.cellAt(i), 'This letter is wrong. Tap it, then pick what it should read.');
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
        this.hint(
          this.expert
            ? `${this.p.operator.callSign} always sends <em>${this.p.operator.crib}</em>, somewhere in here. Enigma never turns a letter into itself, so slide the tape to the one spot where no letter sits on its twin. Check before you let go: a wrong spot costs one of ${MISTAKES} mistakes.${this.fromDetainee('zone')}`
            : this.relaxedCribHint(),
        );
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
    if (this.coaching) coach(this.menu.colEl(this.menu.findLoop()[0] ?? 0), 'Tap columns to link their two letters. Close a loop to finish.');
    await new Promise<void>((resolve) => {
      this.menu!.onToggle = (on) => (on ? sfx.plugIn() : sfx.plugOut());
      this.menu!.onSolved = (loop) => {
        sfx.lock();
        this.trail += '🟩';
        track('menu_closed', { columns: loop.length });
        resolve();
      };
    });
    this.solved++;
    await wait(1.6); // let the closed loop sink in
    this.menu.show(false);
  }

  /** Rotor turnover: the decrypt turns to noise at the kick; name the right-hand rotor. */
  private async turnoverStage() {
    const at = this.p.turnoverAt ?? 0;
    const right = this.p.key.rotors[2];
    this.state = 'turnover';
    this.stepTo('turnover');
    this.tape.setSubs(this.noisy.map((s) => chr(s.positions[2])));
    this.tape.setNoise(at);
    this.tape.setNote('small letters: right rotor window');
    if (!this.picker) {
      this.picker = new RotorPicker();
      this.tape.attach(this.picker.el);
    }
    this.picker.show(true);
    this.weekStatus();
    this.hint(
      `From letter ${at + 1} it's noise: the middle rotor kicked over there, and the machine missed it. The small letters show the right rotor's window. Which rotor kicks over at that letter?${this.fromDetainee('rotor')}`,
    );
    await this.stage.fly(SHOTS.typing, 0.8, this.safeFor(this.tape.el));
    if (this.coaching) coach(this.tape.cellAt(at), 'The noise starts here. Match its small letter to a rotor in the rule.');
    await new Promise<void>((resolve) => {
      this.picker!.onPick = (r) => {
        if (this.over || this.state !== 'turnover') return;
        track('turnover_pick', { rotor: r, right: r === right });
        if (r === right) {
          this.picker!.mark(r, true);
          sfx.lock();
          this.trail += '🟩';
          return resolve();
        }
        this.picker!.mark(r, false);
        sfx.clash();
        if (this.miss()) return resolve();
        this.hint(`<span class="bad">Not rotor ${r}:</span> it kicks over as the window turns to <em>${KICK(r)}</em>. ${this.stakes()}`);
      };
    });
    if (this.over) return;
    this.solved++;
    this.hint(`Rotor ${right}: it kicks the middle rotor over as its window turns to <em>${KICK(right)}</em>. Reading it again with the right turnover…`);
    await wait(1.2);
    this.picker.show(false);
    this.tape.setSubs(null);
    this.tape.setNoise(null);
    this.tape.setNote(null);
    this.state = 'run';
    this.cinematic(true);
    setTimeScale(2.5);
    await this.typeThrough({ ...this.p.key, plugs: [...this.p.given, ...this.player] }, 0.1);
    this.cinematic(false);
  }

  /** Cryptogram: cable the missing swaps; finale fires from the last right cable. */
  private async cryptogramStage() {
    this.state = 'patch';
    this.stepTo('cryptogram');
    this.weekStatus();
    if (this.decrypt() === this.plain) {
      this.solved++;
      return void this.finale();
    }
    const k = this.p.missing.length - this.player.size;
    this.hint(
      this.expert
        ? `${k} cable${k === 1 ? ' is' : 's are'} missing, so ${k} pair${k === 1 ? '' : 's'} of letters ${k === 1 ? 'is' : 'are'} swapped, both ways round. Start with <em>${this.p.operator.crib}</em>, then read the rest. Tap two sockets to cable a pair.${this.fromDetainee('word')}`
        : this.relaxedPatchHint(k),
    );
    await this.stage.fly(SHOTS.plugboard, 1.1, this.safeFor(this.tape.el));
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

  private helpCrib(lvl: number) {
    const { cribPos, cipher, crib } = this.p;
    const max = cipher.length - crib.length;
    let zone = this.clue('zone');
    if (!zone) {
      const from = Math.max(0, Math.min(max - 3, cribPos - 1));
      zone = { kind: 'zone', from, to: Math.min(max, from + 3) };
      this.clues.push(zone);
      this.crib.setZone(zone.from, zone.to);
    }
    if (lvl === 0) {
      this.crib.pulseZone();
      this.hint(`The crib starts on one of the <em>marked letters</em> (${zone.from + 1}–${zone.to + 1}). Tap each one: the spot with no red letters is it.`);
    } else if (lvl === 1) {
      const others: number[] = [];
      for (let i = zone.from; i <= zone.to; i++) if (i !== cribPos) others.push(i);
      this.crib.ruleOut(others.slice(1));
      this.hint('Two marked letters left. Only one of them has no clashes.');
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
    if (!this.picker?.onPick) return false; // still flying in: the buttons aren't wired yet
    const at = this.p.turnoverAt ?? 0;
    const right = this.p.key.rotors[2];
    if (lvl === 0) {
      const sub = this.noisy[at] ? chr(this.noisy[at].positions[2]) : '';
      this.tape.mark([at], 'hint-cell');
      this.hint(`The noise starts at the marked letter. Its small letter is <em>${sub}</em>. Which rotor has <em>${sub}</em> in the rule above the buttons?`);
    } else if (lvl === 1) {
      const wrong = (['I', 'II', 'III', 'IV', 'V'] as RotorName[]).filter((r) => r !== right);
      this.picker?.ruleOut(wrong.slice(0, 3));
      this.hint('Two rotors left. Check their letters in the rule against the marked letter.');
    } else {
      this.tape.mark([], 'hint-cell');
      this.picker?.onPick?.(right);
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
    if (this.week) setTimeScale(2);
    this.hint(
      lost
        ? `<span class="bad">That's ${MISTAKES} mistakes.</span> The intercept is lost, but here is what it said.`
        : `Every cable is home. Let the machine read the whole message.`,
    );
    // whatever stage it ended in, clear the desk for the read-out
    this.crib.show(false);
    this.menu?.show(false);
    this.picker?.show(false);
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
    await this.typeThrough({ ...this.p.key, plugs: [...this.p.given, ...(lost ? this.p.missing : this.player)] }, 0.12);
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
    };
    if (!this.replay) recordResult(r);
    await wait(0.8);
    this.tape.show(false);
    this.hintBar.classList.add('hidden');
    this.state = 'result';
    this.showResult(this.replay ? resultFor(this.day) ?? r : r, r);
    void this.stage.fly(SHOTS.result, 1.6, { top: 20, bottom: this.resultEl!.offsetHeight + 24 }).then(() => this.stage.setOrbit(true, true));
  }

  private showResult(best: DayResult, now: DayResult) {
    const breaks = totalBreaks();
    const rank = rankFor(breaks);
    const streak = currentStreak(this.day);
    const compose = h('div', { class: 'compose', style: 'display:none' });
    const commentBtn = h('button', { class: this.week ? 'btn ghost' : 'btn' }, 'Send a coded comment');
    const inspectBtn = h('button', { class: 'btn ghost' }, 'Inspect machine');
    const shareLabel = this.social ? 'Post result' : 'Copy result';
    const shareBtn = h('button', { class: 'btn' }, shareLabel);
    // on Reddit only codebreakers may send on the day's key; the server enforces it too
    const canSend = !(this.social && now.lost);
    const relaxed = now.expert === false;
    const stats: [string, string][] = relaxed
      ? [
          ['Time', fmtClock(now.seconds)],
          ['Helps', String(now.helps ?? 0)],
          ['Slips', String(this.slips)],
          ['Streak', String(streak)],
        ]
      : this.week
      ? [
          ['Time', fmtClock(now.seconds)],
          ['Puzzles', `${Math.min(this.solved, this.stages.length)}/${this.stages.length}`],
          ['Mistakes', `${now.wrong ?? 0}/${MISTAKES}`],
          ['Streak', String(streak)],
        ]
      : [
          ['Time', fmtClock(now.seconds)],
          ['Crib misses', String(now.misdrops)],
          ['Wasted cables', String(now.wasted)],
          ['Streak', String(streak)],
        ];
    this.resultEl = h(
      'div',
      { class: 'result away' },
      h('div', { class: 'head' }, h('span', {}, `Intercept No. ${this.day + 1}`), h('span', {}, this.dateLabel)),
      h('div', { class: 'msg' }, this.p.plaintext),
      now.stars
        ? h('div', { class: 'stars', 'aria-label': `${now.stars} of 3 stars` }, '★'.repeat(now.stars), h('span', {}, '★'.repeat(3 - now.stars)))
        : '',
      h(
        'div',
        { class: 'from-row' },
        h('div', { class: 'from' }, `from ${this.p.operator.callSign}`, this.replay && !this.reviewing ? ' · replay, not scored' : ''),
        h('div', { class: 'stamp' }, now.lost ? 'LOST' : 'BROKEN'),
      ),
      h('div', { class: 'stats' }, ...stats.map(([k, v]) => h('div', {}, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
      this.week ? h('div', { class: 'trail', 'aria-label': 'every move, in order' }, now.trail ?? '') : '',
      h(
        'div',
        { class: 'rank' },
        h('b', {}, rank.name),
        rank.next ? ` · ${rank.next.need} more break${rank.next.need > 1 ? 's' : ''} to ${rank.next.name}` : ' · top of the hut',
        best.clean ? h('span', { class: 'clean' }, 'Clean break') : '',
      ),
      this.social ? (this.chatterEl = h('div', { class: 'chatter' })) : '',
      this.week || this.social
        ? h('div', { class: 'actions' }, shareBtn, canSend ? commentBtn : null, inspectBtn)
        : h('div', { class: 'actions' }, commentBtn, inspectBtn),
      compose,
    );
    // spoiler-free summary for the day's Reddit thread
    shareBtn.addEventListener('click', () => {
      if (!this.social) {
        void navigator.clipboard?.writeText(resultSummary(this.day, now, this.week ? this.stages : undefined));
        shareBtn.textContent = 'Copied';
        setTimeout(() => (shareBtn.textContent = shareLabel), 1200);
        return;
      }
      shareBtn.disabled = true;
      shareBtn.textContent = 'Posting…';
      this.social
        .share()
        .then((r) => (shareBtn.textContent = r.asUser ? 'Posted' : 'Posted for you'))
        .catch((err: Error) => {
          shareBtn.textContent = shareLabel;
          shareBtn.disabled = false;
          this.toast(err.message);
        });
    });
    commentBtn.addEventListener('click', () => {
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
          note.textContent = r.asUser ? 'Posted to the thread.' : `Posted to the thread by the app, signed u/${social.username}.`;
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
        this.resultEl?.classList.remove('away');
        this.pill?.classList.add('hidden');
      });
      this.ui.append(this.pill);
    }
    this.pill.classList.remove('hidden');
    track('machine_inspect', { from: 'result' });
  }

  // ================================================================= frame
  private frame(dt: number) {
    this.machine.update(dt);
    const playing = this.state === 'crib' || this.state === 'menu' || this.state === 'turnover' || this.state === 'patch';
    if (this.state !== this.helpState) {
      this.helpState = this.state;
      this.helpLevel = 0;
    }
    this.helpBtn.classList.toggle('hidden', !playing || this.over || this.helpLevel >= 3);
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
      this.countdownEl.textContent = fmtCountdown(msToNextKey());
    }
  }
}
