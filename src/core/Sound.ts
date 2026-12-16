import * as THREE from 'three';

/**
 * All sound effects are synthesised live with the Web Audio API, so there are
 * no audio files. Sounds placed in the world get quieter with distance and pan
 * left/right relative to the camera.
 */
export class SoundSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private listenerPos = new THREE.Vector3();
  private listenerYaw = 0;
  muted = false;

  /** Must be called from a user gesture (click). */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.5;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setListener(pos: THREE.Vector3, yaw: number) {
    this.listenerPos.copy(pos);
    this.listenerYaw = yaw;
  }

  /** Returns an output node routed with distance attenuation + panning, or null if inaudible. */
  private out(pos: THREE.Vector3 | null, vol: number, range = 40): AudioNode | null {
    if (!this.ctx || this.muted) return null;
    let gain = vol;
    let pan = 0;
    if (pos) {
      const dx = pos.x - this.listenerPos.x;
      const dz = pos.z - this.listenerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > range) return null;
      gain *= Math.pow(1 - d / range, 1.6);
      // camera right vector = (cos yaw, -sin yaw) for yaw around +Y with forward (-sin, -cos)
      const rx = Math.cos(this.listenerYaw), rz = -Math.sin(this.listenerYaw);
      pan = d > 0.01 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) * 0.8 : 0;
    }
    if (gain < 0.003) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.master);
    return g;
  }

  private noise(dest: AudioNode, t: number, dur: number, filter: BiquadFilterType, freq: number, q = 1, attack = 0.002, peak = 1) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
    return f;
  }

  private tone(dest: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, dur: number, peak = 1) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  /** Distant rolling thunder. */
  // ---------- vehicle engine: a continuous drone whose pitch follows speed ----------
  private eng: { osc: OscillatorNode; osc2: OscillatorNode; chop: OscillatorNode; chopGain: GainNode; gain: GainNode; filt: BiquadFilterNode; kind: string } | null = null;
  private engSeen = 0;

  engineStart(kind: string) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.noise(this.master, t, 0.5, 'lowpass', 300, 1, 0.01, 0.5); // starter crank
    this.stopEngine();
    const gain = ctx.createGain(); gain.gain.value = 0;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 600;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    const osc2 = ctx.createOscillator(); osc2.type = 'square';
    // helicopter "thwop": amplitude-modulate with a low oscillator
    const chop = ctx.createOscillator(); chop.type = 'sine'; chop.frequency.value = 0;
    const chopGain = ctx.createGain(); chopGain.gain.value = 0;
    chop.connect(chopGain).connect(gain.gain);
    osc.connect(filt); osc2.connect(filt); filt.connect(gain).connect(this.master);
    osc.start(); osc2.start(); chop.start();
    this.eng = { osc, osc2, chop, chopGain, gain, filt, kind };
  }

  /** Call every frame while driving: load 0..1, rotor 0..1 (helicopter). */
  engine(kind: string, load: number, rotor: number) {
    if (!this.ctx) return;
    if (!this.eng || this.eng.kind !== kind) this.engineStart(kind);
    const e = this.eng; if (!e) return;
    this.engSeen = this.ctx.currentTime;
    const t = this.ctx.currentTime;
    if (kind === 'heli') {
      e.osc.frequency.setTargetAtTime(38 + rotor * 30, t, 0.2);
      e.osc2.frequency.setTargetAtTime(110 + rotor * 90, t, 0.2);
      e.chop.frequency.setTargetAtTime(2 + rotor * 13, t, 0.3);
      e.chopGain.gain.setTargetAtTime(0.09 * rotor, t, 0.2);
      e.filt.frequency.setTargetAtTime(400 + rotor * 500, t, 0.2);
      e.gain.gain.setTargetAtTime(0.03 + rotor * 0.09, t, 0.2);
    } else {
      const base = kind === 'bike' ? 70 : 42;
      e.osc.frequency.setTargetAtTime(base + load * base * 2.6, t, 0.08);
      e.osc2.frequency.setTargetAtTime((base + load * base * 2.6) * 0.5, t, 0.08);
      e.filt.frequency.setTargetAtTime(380 + load * 1400, t, 0.1);
      e.gain.gain.setTargetAtTime(0.05 + load * 0.05, t, 0.1);
    }
  }

  stopEngine() {
    if (!this.eng || !this.ctx) return;
    const e = this.eng; this.eng = null;
    e.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    setTimeout(() => { e.osc.stop(); e.osc2.stop(); e.chop.stop(); }, 800);
  }

  /** Stops the engine drone if nobody has called engine() for a moment. */
  tickEngine() { if (this.eng && this.ctx && this.ctx.currentTime - this.engSeen > 0.25) this.stopEngine(); }

  thunder() {
    const o = this.out(null, 0.9);
    if (!o) return;
    const t = this.ctx!.currentTime;
    this.noise(o, t, 3.2, 'lowpass', 160, 0.6, 0.25, 1.4);
    this.noise(o, t + 0.3, 2.4, 'lowpass', 90, 0.8, 0.4, 1.0);
  }

  gunshot(kind: string) {
    const o = this.out(null, 1);
    if (!o) return;
    const t = this.ctx!.currentTime;
    const heavy = kind === 'shotgun' || kind === 'rifle' || kind === 'revolver';
    this.noise(o, t, heavy ? 0.5 : 0.28, 'lowpass', heavy ? 2200 : 3200, 0.7, 0.001, 1.2);
    this.noise(o, t, 0.06, 'highpass', 2500, 0.5, 0.0005, 0.6);
    this.tone(o, t, 'sine', heavy ? 120 : 160, 40, heavy ? 0.3 : 0.18, 0.9);
  }

  dryFire() {
    const o = this.out(null, 0.4);
    if (!o) return;
    this.noise(o, this.ctx!.currentTime, 0.03, 'bandpass', 3000, 4);
  }

  reload() {
    const o = this.out(null, 0.35);
    if (!o) return;
    const t = this.ctx!.currentTime;
    this.noise(o, t, 0.05, 'bandpass', 1800, 3);
    this.noise(o, t + 0.25, 0.06, 'bandpass', 2400, 3);
  }

  swing() {
    const o = this.out(null, 0.35);
    if (!o) return;
    const f = this.noise(o, this.ctx!.currentTime, 0.18, 'bandpass', 600, 1.5, 0.04, 0.8);
    f.frequency.exponentialRampToValueAtTime(1600, this.ctx!.currentTime + 0.15);
  }

  hit(pos: THREE.Vector3) {
    const o = this.out(pos, 0.7, 30);
    if (!o) return;
    const t = this.ctx!.currentTime;
    this.noise(o, t, 0.12, 'lowpass', 700, 1, 0.001, 1);
    this.tone(o, t, 'sine', 140, 60, 0.1, 0.8);
  }

  footstep(vol: number) {
    const o = this.out(null, vol);
    if (!o) return;
    this.noise(o, this.ctx!.currentTime, 0.07, 'lowpass', 420 + Math.random() * 200, 1, 0.003, 0.9);
  }

  /** Screamer: a long rising shriek, heard from far away. */
  scream(pos: THREE.Vector3) {
    const o = this.out(pos, 0.7, 90);
    if (!o) return;
    const ctx = this.ctx!, t = ctx.currentTime, dur = 1.6;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, t); osc.frequency.exponentialRampToValueAtTime(1500, t + 0.5); osc.frequency.exponentialRampToValueAtTime(900, t + dur);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 11; const lg = ctx.createGain(); lg.gain.value = 60;
    lfo.connect(lg).connect(osc.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.4;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.12); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(f).connect(g).connect(o);
    osc.start(t); lfo.start(t); osc.stop(t + dur); lfo.stop(t + dur);
  }

  /** Radio: a burst of static when a transmission starts. */
  radio() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.noise(this.master, t, 0.35, 'bandpass', 1800, 0.8, 0.005, 0.35);
    this.noise(this.master, t + 0.05, 0.12, 'highpass', 3000, 1, 0.002, 0.2);
  }

  /** A low horn for a new horde wave. */
  horn() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f0 of [110, 165]) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(f0, t); osc.frequency.linearRampToValueAtTime(f0 * 0.94, t + 2.4);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.4); g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
      osc.connect(f).connect(g).connect(this.master); osc.start(t); osc.stop(t + 2.7);
    }
  }

  groan(pos: THREE.Vector3, angry: boolean) {
    const o = this.out(pos, angry ? 0.5 : 0.3, 32);
    if (!o) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const dur = 0.8 + Math.random() * 0.8;
    const base = (angry ? 95 : 75) + Math.random() * 30;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * (0.7 + Math.random() * 0.2), t + dur);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5 + Math.random() * 6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = base * 0.06;
    lfo.connect(lfoGain).connect(osc.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = angry ? 700 : 450;
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.8, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(f).connect(g).connect(o);
    osc.start(t); lfo.start(t);
    osc.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }

  hurt() {
    const o = this.out(null, 0.5);
    if (!o) return;
    const t = this.ctx!.currentTime;
    this.tone(o, t, 'triangle', 220, 110, 0.25, 0.7);
    this.noise(o, t, 0.15, 'lowpass', 900, 1, 0.005, 0.5);
  }

  pickup() {
    const o = this.out(null, 0.3);
    if (!o) return;
    const t = this.ctx!.currentTime;
    this.tone(o, t, 'sine', 660, 990, 0.09, 0.6);
  }

  rummage() {
    const o = this.out(null, 0.18);
    if (!o) return;
    this.noise(o, this.ctx!.currentTime, 0.12, 'bandpass', 1200 + Math.random() * 1500, 2, 0.01, 0.8);
  }

  click() {
    const o = this.out(null, 0.3);
    if (!o) return;
    this.tone(o, this.ctx!.currentTime, 'square', 1200, 800, 0.03, 0.4);
  }
}
