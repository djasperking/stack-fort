import * as THREE from 'three';
import type { Game } from '../Game';
import { clamp, damp, pick } from '../core/math';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm';
const LABEL: Record<Weather, string> = { clear: 'Clear', cloudy: 'Overcast', rain: 'Rain', storm: 'Storm' };
/** How much each weather dims the sun and thickens the haze. */
const DIM: Record<Weather, number> = { clear: 0, cloudy: 0.45, rain: 0.65, storm: 0.8 };
const RAIN: Record<Weather, number> = { clear: 0, cloudy: 0, rain: 0.6, storm: 1 };

/**
 * Weather that drifts every few in-game hours: clear, overcast, rain and storms.
 * Rain is a cloud of falling streaks around the camera; storms add lightning
 * flashes and thunder. Rain also covers your footsteps a little.
 */
export class WeatherSystem {
  state: Weather = 'clear';
  /** 0..1 eased amounts. */
  dim = 0;
  rain = 0;
  private nextChange = 3; // in-game hours until the weather may change
  private streaks: THREE.LineSegments;
  private positions: Float32Array;
  private readonly N = 2600;
  private flash = 0;
  private flashT = 8;
  readonly lightning = new THREE.HemisphereLight(0xdfe8ff, 0x404050, 0);

  constructor(private game: Game) {
    this.positions = new Float32Array(this.N * 6);
    for (let i = 0; i < this.N; i++) this.seed(i, true);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xaebfd4, transparent: true, opacity: 0, depthWrite: false, fog: true });
    this.streaks = new THREE.LineSegments(geo, mat);
    this.streaks.frustumCulled = false;
    game.scene.add(this.streaks, this.lightning);
  }

  get label() { return LABEL[this.state]; }
  /** Footstep noise multiplier (rain masks sound). */
  get noiseMul() { return 1 - this.rain * 0.3; }

  set(w: Weather) { this.state = w; this.nextChange = 2 + Math.random() * 4; }

  private seed(i: number, anywhere: boolean) {
    const c = this.game.camera.position;
    const x = c.x + (Math.random() - 0.5) * 40, z = c.z + (Math.random() - 0.5) * 40;
    const y = anywhere ? c.y - 10 + Math.random() * 26 : c.y + 12 + Math.random() * 4;
    const o = i * 6;
    this.positions[o] = x; this.positions[o + 1] = y; this.positions[o + 2] = z;
    this.positions[o + 3] = x + 0.04; this.positions[o + 4] = y - 0.55; this.positions[o + 5] = z + 0.02;
  }

  update(dt: number) {
    const g = this.game;
    this.nextChange -= dt * g.day.hoursPerSecond;
    if (this.nextChange <= 0) {
      const next: Record<Weather, Weather[]> = {
        clear: ['clear', 'clear', 'cloudy'], cloudy: ['clear', 'cloudy', 'rain'], rain: ['cloudy', 'rain', 'storm'], storm: ['rain', 'cloudy'],
      };
      const prev = this.state;
      this.set(pick(next[this.state]));
      if (this.state !== prev && g.state === 'playing') {
        const msg: Record<Weather, string> = { clear: 'The sky clears.', cloudy: 'Clouds roll in.', rain: 'It starts to rain. The noise covers your footsteps.', storm: 'A storm breaks over the town.' };
        g.ui.toast(msg[this.state], '#9cc7ff');
      }
    }
    this.dim = damp(this.dim, DIM[this.state], 0.4, dt);
    this.rain = damp(this.rain, RAIN[this.state], 0.5, dt);

    // falling streaks around the camera
    const mat = this.streaks.material as THREE.LineBasicMaterial;
    mat.opacity = clamp(this.rain * 0.55, 0, 0.55);
    this.streaks.visible = this.rain > 0.02;
    if (this.streaks.visible) {
      const c = g.camera.position;
      const fall = (14 + this.rain * 8) * dt;
      const wind = this.rain * 2.5 * dt;
      const active = Math.floor(this.N * this.rain);
      const p = this.positions;
      for (let i = 0; i < this.N; i++) {
        const o = i * 6;
        if (i >= active) { p[o + 1] = p[o + 4] = -999; continue; }
        p[o + 1] -= fall; p[o + 4] -= fall; p[o] += wind; p[o + 3] += wind;
        if (p[o + 1] < Math.max(0, c.y - 12) || Math.abs(p[o] - c.x) > 22 || Math.abs(p[o + 2] - c.z) > 22) this.seed(i, false);
      }
      (this.streaks.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // lightning
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.state === 'storm') {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flashT = 6 + Math.random() * 14;
        this.flash = 1;
        setTimeout(() => g.sound.thunder?.(), 400 + Math.random() * 1500);
      }
    }
    this.lightning.intensity = this.flash * (Math.random() < 0.7 ? 3 : 0.5);
  }
}
