import * as THREE from 'three';
import type { Game } from '../Game';
import { clamp } from '../core/math';

const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * The clock and the light. One in-game hour lasts one real minute, so a full
 * day is 24 minutes. The sun rises in the east around 06:00 and sets in the
 * west around 18:00; nights are dark blue moonlight, where a flashlight helps
 * you see but also lets zombies see you from far away.
 */
export class DayNightSystem {
  /** Hours since the start of day 1 (day 1 starts at 08:00). */
  totalHours = 8;
  readonly hoursPerSecond = 1 / 60;
  /** 0 at night .. 1 in full daylight. */
  daylight = 1;
  private sunDir = new THREE.Vector3();
  private fogDay = new THREE.Color(0xa9bcd0);
  private fogDusk = new THREE.Color(0xc48a62);
  private fogNight = new THREE.Color(0x0b1220);
  private sunDay = new THREE.Color(0xfff0dc);
  private sunLow = new THREE.Color(0xff9348);
  private moon = new THREE.Color(0x8fa6d8);
  private fogRain = new THREE.Color();
  private wasNight = false;

  constructor(
    private game: Game,
    private sun: THREE.DirectionalLight,
    private hemi: THREE.HemisphereLight,
    private base: { hemi: number; env: number; bg: number },
  ) {}

  get day() { return Math.floor(this.totalHours / 24) + 1; }
  get hour() { return this.totalHours % 24; }
  get isNight() { return this.daylight < 0.25; }
  /** "Day 2 · 21:40" */
  get label() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `Day ${this.day} · ${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }

  reset() { this.totalHours = 8; this.wasNight = false; }

  advance(hours: number) { this.totalHours += hours; }

  /** Hours until the next given clock time. */
  hoursUntil(clock: number) { return ((clock - this.hour) % 24 + 24) % 24; }

  update(dt: number) {
    this.totalHours += dt * this.hoursPerSecond;
    this.applyLight();
    const night = this.isNight;
    if (night !== this.wasNight) {
      this.wasNight = night;
      if (this.game.state === 'playing') {
        this.game.ui.toast(night ? 'Night falls. The dead are restless. Use your flashlight sparingly.' : 'Dawn. The streets are a little safer.',
          night ? '#8fa6d8' : '#e8d29a');
      }
    }
  }

  /** Place the sun (or moon) and set the colours of light, sky and fog for the current hour. */
  applyLight() {
    const h = this.hour;
    // sun path: rises east (+x) at 6, highest at 12 (to the south), sets west at 18
    const a = ((h - 6) / 12) * Math.PI;
    const elev = Math.sin(a);
    this.sunDir.set(Math.cos(a), Math.max(elev, 0.05) * 1.1, 0.45).normalize();
    this.daylight = smooth(-0.06, 0.22, elev);
    const low = 1 - smooth(0.05, 0.45, elev); // warm light near the horizon

    const scene = this.game.scene;
    const p = this.game.player.pos;
    if (elev > -0.02) {
      this.sun.color.copy(this.sunDay).lerp(this.sunLow, low);
      this.sun.intensity = 3.1 * smooth(-0.02, 0.2, elev);
      this.sun.position.set(p.x + this.sunDir.x * 70, this.sunDir.y * 70, p.z + this.sunDir.z * 70);
    } else {
      // moonlight from high in the north-west
      this.sun.color.copy(this.moon);
      this.sun.intensity = 0.5;
      this.sun.position.set(p.x - 30, 60, p.z - 25);
    }
    this.sun.target.position.set(p.x, 0, p.z);

    const wd = this.game.weather?.dim ?? 0;
    this.sun.intensity *= 1 - wd * 0.8;
    const d = this.daylight;
    this.hemi.intensity = this.base.hemi * (0.12 + 0.88 * d);
    this.hemi.color.setHex(0xbcd3f0).lerp(this.moon, 1 - d);
    scene.environmentIntensity = this.base.env * (0.08 + 0.92 * d);
    scene.backgroundIntensity = this.base.bg * (0.03 + 0.97 * d);
    const fog = scene.fog as THREE.FogExp2;
    fog.color.copy(this.fogNight).lerp(this.fogDay, d).lerp(this.fogDusk, low * d * 0.6);
    fog.color.lerp(this.fogRain.copy(fog.color).multiplyScalar(0.62), wd);
    fog.density = 0.0055 + (1 - d) * 0.012 + low * d * 0.003 + wd * 0.011;
    scene.backgroundIntensity *= 1 - wd * 0.55;
    scene.environmentIntensity *= 1 - wd * 0.35;
    if (!(scene.background as THREE.Texture)?.isTexture && scene.background instanceof THREE.Color) scene.background.copy(fog.color);
    this.game.renderer.toneMappingExposure = 1.0 + (1 - d) * 0.35;
  }
}
