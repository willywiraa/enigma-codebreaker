// All sound is synthesised — no audio files to ship.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = localStorage.getItem('cb.muted') === '1';

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('cb.muted', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.8;
}

/** Must be called from a user gesture. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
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
