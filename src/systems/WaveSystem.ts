import * as THREE from 'three';
import type { Game } from '../Game';
import type { Zombie, ZKind } from './ZombieAI';

export type WaveDef = Partial<Record<ZKind, number>>;

/**
 * Hordes: groups of zombies that spawn out of sight around a place (your bunker, the airfield)
 * and all hunt you at once. A wave ends when it's wiped out; then a short breather.
 */
export class WaveSystem {
  private waves: WaveDef[] = [];
  private center = new THREE.Vector3();
  private radius = 50;
  index = -1;
  private members: Zombie[] = [];
  private queue: ZKind[] = [];
  private spawnT = 0;
  private breakT = 0;
  private waveT = 0;
  private huntT = 0;
  active = false;
  done = false;
  label = '';

  constructor(private game: Game) {}

  /** Start a run of waves around `center`. */
  run(waves: WaveDef[], center: THREE.Vector3, radius = 50) {
    this.waves = waves;
    this.center.copy(center);
    this.radius = radius;
    this.index = -1;
    this.members = [];
    this.active = true;
    this.done = false;
    this.breakT = 4;
  }

  stop() { this.active = false; this.label = ''; }

  get alive() { return this.members.filter((z) => z.alive).length + this.queue.length; }

  private next() {
    this.index++;
    if (this.index >= this.waves.length) { this.active = false; this.done = true; this.label = ''; this.game.events.emit('waves:done'); return; }
    const w = this.waves[this.index];
    this.queue = [];
    for (const [k, n] of Object.entries(w) as [ZKind, number][]) for (let i = 0; i < n; i++) this.queue.push(k);
    this.queue.sort(() => Math.random() - 0.5);
    this.members = [];
    this.spawnT = 0;
    this.waveT = 0;
    const g = this.game;
    g.sound.horn();
    g.ui.location(`Wave ${this.index + 1} of ${this.waves.length}`, w.hulk ? 'Something huge is coming' : w.screamer ? 'Screamers among them: kill them fast' : 'Here they come');
  }

  private spawnPoint(): THREE.Vector3 | null {
    const w = this.game.world, p = this.game.player.pos;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = this.radius * (0.8 + Math.random() * 0.4);
      const x = this.center.x + Math.cos(a) * r, z = this.center.z + Math.sin(a) * r;
      if (Math.abs(x) > 155 || Math.abs(z) > 155) continue;
      if (!w.nav.isFree(x, z) || w.insideBuilding(x, z)) continue;
      if (Math.hypot(x - p.x, z - p.z) < 28) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return null;
  }

  update(dt: number) {
    if (!this.active) return;
    const g = this.game;
    if (this.index < 0 || (this.queue.length === 0 && this.members.every((z) => !z.alive))) {
      // between waves
      if (this.breakT > 0) {
        this.breakT -= dt;
        this.label = this.index < 0 ? `The horde is coming · ${Math.ceil(this.breakT)}s` : `Wave ${this.index + 2} in ${Math.ceil(this.breakT)}s`;
        if (this.index + 1 >= this.waves.length) { this.breakT = 0; }
        return;
      }
      this.next();
      if (!this.active) return;
      this.breakT = 14;
    }
    this.waveT += dt;
    // trickle the wave in a few at a time
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0) {
      this.spawnT = 0.7;
      for (let i = 0; i < 3 && this.queue.length; i++) {
        const at = this.spawnPoint();
        if (!at) break;
        const z = g.zombies.spawn(at, this.queue.pop()!);
        g.zombies.startChase(z, g.player.pos);
        this.members.push(z);
      }
    }
    // they always know where you are
    this.huntT -= dt;
    if (this.huntT <= 0) {
      this.huntT = 2.5;
      for (const z of this.members) if (z.alive) g.zombies.startChase(z, g.player.pos);
    }
    // stragglers stuck somewhere don't hold the wave up forever
    if (this.waveT > 150 && this.queue.length === 0) {
      const left = this.members.filter((z) => z.alive);
      if (left.length <= 3) this.members = [];
    }
    this.label = `Wave ${this.index + 1}/${this.waves.length} · ${this.alive} left`;
  }
}
