/** Small synthesised sound effects (no files to download). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  on = (() => {
    try {
      return localStorage.getItem('sf.sound') !== 'off';
    } catch {
      return true;
    }
  })();
  private last = new Map<string, number>();

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.6;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem('sf.sound', this.on ? 'on' : 'off');
    } catch {
      /* no storage: the choice lasts this visit */
    }
    return this.on;
  }

  /** Avoid a wall of identical sounds. */
  private gate(name: string, gap: number) {
    if (!this.ctx || !this.on) return false;
    const t = this.ctx.currentTime, l = this.last.get(name) ?? -1;
    if (t - l < gap) return false;
    this.last.set(name, t);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, to?: number, delay = 0) {
    const c = this.ctx!, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number) {
    const c = this.ctx!, t = c.currentTime;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf;
    f.type = 'lowpass';
    f.frequency.value = freq;
    g.gain.value = vol;
    s.connect(f).connect(g).connect(this.out!);
    s.start(t);
  }

  pick(n: number) {
    if (this.gate('pick', 0.045)) this.tone(380 + Math.min(n, 36) * 16, 0.07, 'triangle', 0.09);
  }
  drop(n: number) {
    if (this.gate('drop', 0.045)) this.tone(300 - Math.min(n, 30) * 4, 0.07, 'square', 0.035);
  }
  tick() {
    if (this.gate('tick', 0.5)) this.tone(880, 0.12, 'square', 0.05);
  }
  coin() {
    if (!this.gate('coin', 0.05)) return;
    this.tone(1320, 0.06, 'square', 0.03);
    this.tone(1980, 0.12, 'square', 0.025, undefined, 0.05);
  }
  pay() {
    if (this.gate('pay', 0.06)) this.tone(880, 0.05, 'triangle', 0.06, 1100);
  }
  throw() {
    if (this.gate('throw', 0.08)) this.noise(0.12, 0.18, 1400);
  }
  thud() {
    if (this.gate('thud', 0.06)) {
      this.noise(0.18, 0.35, 500);
      this.tone(110, 0.15, 'sine', 0.12, 50);
    }
  }
  groan() {
    if (this.gate('groan', 1.6)) this.tone(110 + Math.random() * 40, 0.7, 'sawtooth', 0.025, 70);
  }
  build() {
    if (!this.gate('build', 0.3)) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.09, undefined, i * 0.08));
  }
  alarm() {
    if (!this.gate('alarm', 0.8)) return;
    this.tone(440, 0.25, 'sawtooth', 0.05, 330);
    this.tone(440, 0.25, 'sawtooth', 0.05, 330, 0.3);
  }
  creak() {
    if (this.gate('creak', 0.5)) {
      this.noise(0.15, 0.12, 900);
      this.tone(180 + Math.random() * 60, 0.18, 'sawtooth', 0.02, 120);
    }
  }
  boom() {
    if (!this.gate('boom', 0.15)) return;
    this.noise(0.5, 0.35, 420);
    this.tone(90, 0.4, 'sine', 0.2, 38);
  }
  /** distant thunder: a long low rumble */
  thunder() {
    if (this.gate('thunder', 2)) this.noise(2.2, 0.5, 110);
  }
  /** a rifle: a crack with a short tail */
  shot() {
    if (!this.gate('shot', 0.07)) return;
    this.noise(0.09, 0.16, 2600);
    this.noise(0.22, 0.09, 700);
  }
  twang() {
    if (this.gate('twang', 0.08)) this.tone(320, 0.14, 'triangle', 0.06, 160);
  }
  flame() {
    if (this.gate('flame', 0.12)) this.noise(0.16, 0.06, 1800);
  }
  chip() {
    if (this.gate('chip', 0.12)) this.tone(900 + Math.random() * 300, 0.06, 'square', 0.025, 500);
  }
  /** the saw biting into a log */
  saw() {
    if (!this.gate('saw', 0.45)) return;
    this.tone(1500, 0.42, 'sawtooth', 0.012, 1150);
    this.noise(0.4, 0.05, 3200);
  }
  chainsaw() {
    if (!this.gate('chainsaw', 0.22)) return;
    this.tone(110, 0.25, 'sawtooth', 0.035, 140);
    this.noise(0.22, 0.08, 2600);
  }
  /** something small dropping into water */
  plop() {
    if (!this.gate('plop', 0.09)) return;
    this.tone(420, 0.13, 'sine', 0.12, 140);
    this.noise(0.16, 0.12, 1500);
  }
  /** the village bell */
  bell() {
    if (!this.gate('bell', 0.5)) return;
    for (let i = 0; i < 3; i++) {
      this.tone(587, 0.9, 'sine', 0.08, undefined, i * 0.55);
      this.tone(1480, 0.5, 'sine', 0.025, undefined, i * 0.55);
    }
  }
  /** a run of rising notes: something rare */
  sparkle() {
    if (!this.gate('sparkle', 0.4)) return;
    [880, 1175, 1480, 1976].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.06, undefined, i * 0.06));
  }
  horn() {
    if (!this.gate('horn', 1)) return;
    this.tone(330, 0.32, 'square', 0.04);
    this.tone(415, 0.32, 'square', 0.03);
  }
  ouch() {
    if (this.gate('ouch', 0.4)) this.tone(260, 0.25, 'square', 0.07, 120);
  }
}
