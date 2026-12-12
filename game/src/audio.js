// All sound is synthesised with WebAudio: dripping water, a low drone that
// rises when a sentry is near, footsteps, chimes for gems, a heavy clunk
// for the exit door. No audio files, nothing to download.

export class VaultAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.droneGain = null;
    this.stepTimer = 0;
  }

  unlock() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    this.startDrone();
    this.scheduleDrips();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  startDrone() {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 55;
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.5;
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    osc.connect(filter); osc2.connect(filter);
    filter.connect(this.droneGain).connect(this.master);
    osc.start(); osc2.start();
    this.droneOsc = osc;
  }

  // Danger 0..1: the drone climbs and swells as a sentry closes in.
  setDanger(level) {
    if (!this.ctx || !this.droneGain) return;
    const t = this.ctx.currentTime;
    this.droneGain.gain.setTargetAtTime(0.035 + level * 0.11, t, 0.15);
    this.droneOsc.frequency.setTargetAtTime(55 + level * 38, t, 0.15);
  }

  scheduleDrips() {
    const drip = () => {
      if (!this.ctx) return;
      this.tone(1400 + Math.random() * 900, 0.09, 'sine', 0.05, 700);
      this.dripTimer = setTimeout(drip, 1800 + Math.random() * 5200);
    };
    this.dripTimer = setTimeout(drip, 1200);
  }

  tone(freq, seconds, type = 'sine', volume = 0.15, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + seconds);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.05);
  }

  noise(seconds, volume = 0.12, freq = 800, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t0);
  }

  footstep(running) {
    this.noise(0.07, running ? 0.10 : 0.055, running ? 520 : 380);
  }

  gem(combo = 0) {
    const base = 880 * Math.pow(1.059, Math.min(combo, 12));
    this.tone(base, 0.22, 'sine', 0.16);
    this.tone(base * 1.5, 0.3, 'sine', 0.10, null, 0.05);
  }

  key() {
    [659, 880, 1318].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.16, null, i * 0.09));
    this.noise(0.12, 0.05, 3200, 0.02);
  }

  oil() {
    this.tone(392, 0.25, 'sine', 0.14, 587);
    this.tone(784, 0.35, 'sine', 0.10, null, 0.12);
  }

  chalk() { this.noise(0.09, 0.07, 2400); }
  dash() { this.noise(0.22, 0.10, 900); }
  bump() { this.tone(90, 0.10, 'sine', 0.10, 55); }
  trap() {
    this.noise(0.16, 0.20, 2600);
    this.tone(220, 0.3, 'sawtooth', 0.12, 70);
  }
  sentryHit() {
    this.tone(196, 0.5, 'sawtooth', 0.18, 49);
    this.noise(0.35, 0.16, 500);
  }
  doorLocked() {
    this.tone(73, 0.28, 'square', 0.10, 55);
    this.noise(0.1, 0.08, 300, 0.03);
  }
  doorOpen() {
    this.noise(0.9, 0.14, 240);
    [261, 392, 523, 784].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.15, null, 0.15 + i * 0.13));
  }
  levelClear() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.16, null, i * 0.11));
  }
  gameOver() {
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.8, 'sine', 0.16, null, i * 0.22));
  }
  uiClick() { this.tone(660, 0.08, 'triangle', 0.10); }
  heartbeat() {
    this.tone(58, 0.14, 'sine', 0.30, 40);
    this.tone(52, 0.12, 'sine', 0.22, 38, 0.18);
  }
}
