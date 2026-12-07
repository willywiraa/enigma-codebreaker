// The game's sound: the machine's own sounds, synthesised as they happen, and
// the background music, three tracks made for the game (public/music, readied by
// `npm run music`), one at a time, quietly underneath.
import loops from './music.json';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = localStorage.getItem('cb.muted') === '1';
const LEVEL = 0.8;

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('cb.muted', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : LEVEL;
  void sync(); // muted, the music stops; back on, it starts again
}

function open(c: AudioContext): AudioContext {
  ctx = c;
  master = c.createGain();
  master.gain.value = muted ? 0 : LEVEL;
  master.connect(c.destination);
  musicBus = c.createGain();
  musicBus.gain.value = MUSIC_LEVEL;
  musicBus.connect(master);
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  void sync();
  return c;
}

/** Must be called from a user gesture. */
export function unlockAudio() {
  const c = ctx ?? open(new AudioContext());
  if (c.state === 'suspended' && !document.hidden) void c.resume();
}

/**
 * Sound starts with the first tap or key anywhere. (A finger's press can't start
 * it on a phone, only its lift: so the lift counts, and the click after it.)
 */
export function unlockOnGesture() {
  const events = ['pointerup', 'click', 'keydown'] as const;
  const wake = () => {
    unlockAudio();
    if (ctx?.state === 'running') for (const e of events) removeEventListener(e, wake, true);
  };
  for (const e of events) addEventListener(e, wake, true);
}

/**
 * Sound before the first tap, where the browser allows it (most wait for one):
 * the start screen's music from the moment the game opens. A context that isn't
 * allowed to run is closed again, so no sound queues up for the first tap.
 */
export async function tryAutoplay() {
  if (ctx) return;
  const c = new AudioContext();
  if (c.state !== 'running') await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 250))]);
  if (c.state === 'running' && !ctx) open(c);
  else void c.close();
}

// a hidden page (another tab, the app in the background) goes quiet, and picks up where it was
document.addEventListener('visibilitychange', () => {
  if (!ctx || ctx.state === 'closed') return;
  if (document.hidden) void ctx.suspend();
  else void ctx.resume();
});

// ================================================================= music
// One track at a time, looping for as long as the player stays: from a moment
// near its end back to one near its start that sounds the same (music.json,
// found by `npm run music`), the two crossfaded so the join never shows.

export type Track = keyof typeof loops;
type Loop = (typeof loops)[Track];
/** The music's level under the machine's own sounds (the tracks are as loud as the clips). */
const MUSIC_LEVEL = 0.4;
const FADE_IN = 3;
const FADE_OUT = 1.5;
/** The track that usually follows each: fetched while this one plays. */
const NEXT: Record<Track, Track | null> = { start: 'gameplay', gameplay: 'ending', ending: null };

let wanted: Track | null = null;
let playing: { track: Track; src: AudioBufferSourceNode; gain: GainNode } | null = null;
let asked = 0;
const files = new Map<Track, Promise<ArrayBuffer>>();
/** The one track kept decoded (a decoded track is big: about 30 MB). */
let decodedTrack: { track: Track; ready: Promise<Seamed> } | null = null;

interface Seamed {
  buf: AudioBuffer;
  /** Where the loop runs, in seconds. */
  start: number;
  end: number;
}

/** The music to play now (null: none). It fades over from what was playing. */
export function music(track: Track | null) {
  wanted = track;
  if (track) void fetched(track).catch(() => {}); // on its way, even before the first tap
  void sync();
}

function fetched(t: Track): Promise<ArrayBuffer> {
  let f = files.get(t);
  if (!f) {
    f = fetch(`music/${t}.m4a`).then((r) => {
      if (!r.ok) throw new Error(`music/${t}.m4a: ${r.status}`);
      return r.arrayBuffer();
    });
    f.catch(() => files.delete(t)); // asked for again, it tries again
    files.set(t, f);
  }
  return f;
}

function decoded(t: Track): Promise<Seamed> {
  if (decodedTrack?.track !== t) {
    const c = ctx!;
    // decoding takes the bytes it's given, so it gets a copy
    const ready = fetched(t).then((bytes) => c.decodeAudioData(bytes.slice(0))).then((buf) => seam(buf, loops[t]));
    ready.catch(() => decodedTrack?.ready === ready && (decodedTrack = null));
    decodedTrack = { track: t, ready };
  }
  return decodedTrack.ready;
}

/**
 * The loop's join, made in place: the late moment crossfades into the early one,
 * and from the end of the crossfade it carries on from the early one as if it had
 * never left. (The shipped file may start a few ms late or early after decoding,
 * but both moments move together.)
 */
function seam(buf: AudioBuffer, loop: Loop): Seamed {
  const r = buf.sampleRate;
  const a = Math.round(loop.a * r);
  const b = Math.round(loop.b * r);
  const n = Math.min(Math.round(loop.x * r), buf.length - b);
  const straight = loop.curve === 'gain';
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const gone = straight ? 1 - t : Math.cos((t * Math.PI) / 2);
      const come = straight ? t : Math.sin((t * Math.PI) / 2);
      d[b + i] = d[b + i]! * gone + d[a + i]! * come;
    }
  }
  return { buf, start: (a + n) / r, end: (b + n) / r };
}

/** Brings what's playing in line with what's wanted. */
async function sync() {
  const turn = ++asked;
  const want = muted ? null : wanted;
  if (!ctx || !musicBus || playing?.track === want) return;
  if (playing) fadeOut(playing);
  playing = null;
  if (!want) return;
  let loop: Seamed;
  try {
    loop = await decoded(want);
  } catch (err) {
    console.warn('No music:', err);
    return;
  }
  if (turn !== asked || !ctx || !musicBus) return; // something else was asked for meanwhile
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = loop.buf;
  src.loop = true;
  src.loopStart = loop.start;
  src.loopEnd = loop.end;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(1, t + FADE_IN);
  src.connect(gain).connect(musicBus);
  src.start(t);
  playing = { track: want, src, gain };
  const next = NEXT[want];
  if (next) void fetched(next).catch(() => {});
}

/** For checking while developing: the sound's state and the music playing. */
export function soundState() {
  return { context: ctx?.state ?? 'none', track: playing?.track ?? null, wanted, muted, at: playing ? ctx!.currentTime : 0 };
}

function fadeOut(p: { src: AudioBufferSourceNode; gain: GainNode }) {
  const t = ctx!.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setValueAtTime(p.gain.gain.value, t);
  p.gain.gain.linearRampToValueAtTime(0, t + FADE_OUT);
  p.src.stop(t + FADE_OUT + 0.05);
}

function burst(freq: number, q: number, dur: number, gain: number, when = 0) {
  if (!ctx || !master || !noiseBuf) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.02);
}

function tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', when = 0, slide = 0) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  key() {
    burst(2600, 3, 0.05, 0.5);
    tone(140, 0.07, 0.35, 'triangle', 0, 0.6);
  },
  step() {
    burst(5200, 6, 0.025, 0.25);
  },
  lamp() {
    tone(2200, 0.05, 0.03, 'sine');
  },
  type() {
    burst(3400, 2, 0.035, 0.32);
    burst(900, 4, 0.04, 0.18, 0.012);
  },
  slide() {
    burst(1800, 8, 0.03, 0.12);
  },
  clash() {
    tone(110, 0.22, 0.2, 'sawtooth', 0, 0.8);
    burst(400, 2, 0.12, 0.18);
  },
  lock() {
    tone(180, 0.18, 0.4, 'triangle', 0, 0.5);
    burst(1200, 3, 0.08, 0.4);
  },
  plugIn() {
    tone(220, 0.12, 0.35, 'triangle', 0, 0.55);
    burst(3000, 5, 0.04, 0.3, 0.02);
  },
  plugOut() {
    burst(2400, 4, 0.05, 0.3);
    tone(160, 0.08, 0.2, 'triangle', 0, 1.6);
  },
  thunk() {
    tone(90, 0.35, 0.6, 'sine', 0, 0.5);
    burst(700, 1.5, 0.18, 0.4);
  },
  /** A rotor dropping onto the spindle: a short brass click, lighter than the middle rotor's thunk. */
  seat() {
    burst(2800, 5, 0.03, 0.3);
    tone(160, 0.12, 0.28, 'triangle', 0.015, 0.7);
  },
  /** A wheel coming round onto its letter: a bright tick, pitched by wheel so a run of them climbs. */
  detent(i = 0) {
    burst(3000 + i * 450, 6, 0.03, 0.3);
  },
  wake() {
    tone(55, 1.2, 0.25, 'sawtooth', 0, 2);
    tone(110, 1.2, 0.1, 'sine', 0.1, 2);
  },
  success() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 1.6 - i * 0.2, 0.18, 'sine', i * 0.09));
    tone(261.6, 2.2, 0.12, 'triangle', 0);
  },
  stamp() {
    tone(70, 0.3, 0.7, 'sine', 0, 0.6);
    burst(500, 1, 0.2, 0.5);
  },
  /** Wings: a few soft beats of air. */
  flap() {
    for (let i = 0; i < 4; i++) burst(480 + i * 50, 1.2, 0.07, 0.24, i * 0.09);
  },
  /** A gull's cry: a rasping, falling call, twice. */
  squawk() {
    tone(1150, 0.22, 0.1, 'sawtooth', 0, 0.62);
    tone(1050, 0.3, 0.09, 'sawtooth', 0.26, 0.55);
  },
  /** A cat's mew: up, then down. */
  mew() {
    tone(520, 0.16, 0.1, 'triangle', 0, 1.6);
    tone(830, 0.32, 0.09, 'triangle', 0.15, 0.6);
  },
  /** A pigeon's coo: a soft, throaty roll, down and back up. */
  coo() {
    tone(410, 0.2, 0.13, 'sine', 0, 0.78);
    tone(320, 0.42, 0.13, 'sine', 0.2, 1.2);
    tone(160, 0.42, 0.05, 'triangle', 0.2, 1.2);
  },
};

/** Continuous Bombe whir; returns a stop function that winds it down. */
export function whir(): () => void {
  if (!ctx || !master || !noiseBuf) return () => {};
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(1400, t + 1.2);
  bp.Q.value = 2.5;
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(40, t);
  o.frequency.exponentialRampToValueAtTime(95, t + 1.2);
  const og = ctx.createGain();
  og.gain.value = 0.05;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.5);
  src.connect(bp).connect(g);
  o.connect(og).connect(g);
  g.connect(master);
  src.start();
  o.start();
  // ticking relays
  let alive = true;
  const tick = () => {
    if (!alive) return;
    burst(4200 + Math.random() * 1500, 8, 0.02, 0.18);
    setTimeout(tick, 35 + Math.random() * 40);
  };
  tick();
  return () => {
    alive = false;
    if (!ctx) return;
    const n = ctx.currentTime;
    bp.frequency.cancelScheduledValues(n);
    bp.frequency.setValueAtTime(bp.frequency.value, n);
    bp.frequency.exponentialRampToValueAtTime(200, n + 0.8);
    o.frequency.cancelScheduledValues(n);
    o.frequency.setValueAtTime(o.frequency.value, n);
    o.frequency.exponentialRampToValueAtTime(30, n + 0.8);
    g.gain.cancelScheduledValues(n);
    g.gain.setValueAtTime(g.gain.value, n);
    g.gain.exponentialRampToValueAtTime(0.0001, n + 0.9);
    src.stop(n + 1);
    o.stop(n + 1);
  };
}
