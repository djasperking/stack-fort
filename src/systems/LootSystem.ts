import * as THREE from 'three';
import type { Game } from '../Game';
import { CONTAINERS, rollLoot } from '../data/loot';
import type { Container } from '../world/World';

/**
 * Finds the container you're looking at, runs the hold-E search (which takes
 * time and makes noise), rolls location-based loot, and opens the loot window.
 */
export class LootSystem {
  target: Container | null = null;
  searching: Container | null = null;
  progress = 0;
  searchedCount = 0;
  private rummageT = 0;
  private highlighted: Container | null = null;
  private tmp = new THREE.Vector3();

  constructor(private game: Game) {}

  interrupt() {
    if (this.searching) {
      this.searching = null;
      this.progress = 0;
      this.game.ui.toast('Search interrupted!', '#ff8a65');
    }
  }

  private findTarget(): Container | null {
    const { player, cam, world } = this.game;
    let best: Container | null = null;
    let bestScore = -Infinity;
    const fx = cam.forward.x, fz = cam.forward.z;
    const fl = Math.hypot(fx, fz) || 1;
    for (const c of world.containers) {
      const cp = c.mesh.getWorldPosition(this.tmp);
      // distance to the container body or its front interaction point, whichever is closer
      const d = Math.min(
        Math.hypot(c.pos.x - player.pos.x, c.pos.z - player.pos.z),
        Math.hypot(cp.x - player.pos.x, cp.z - player.pos.z) - 0.5,
      );
      if (d > 1.6) continue;
      if (Math.abs(player.pos.y - c.pos.y) > 1.6) continue;
      const dx = cp.x - player.pos.x, dz = cp.z - player.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      const facing = (dx * fx + dz * fz) / (dl * fl);
      if (facing < 0.1 && d > 0.6) continue;
      // can't search through a wall
      if (!world.col.clear2D(player.pos.x, player.pos.z, c.pos.x, c.pos.z, 1.4, 0, true)) continue;
      const score = facing * 2 - d;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  update(dt: number) {
    const g = this.game;
    const { input, player } = g;
    if (g.health.dead || g.uiOpen) {
      this.searching = null;
      this.progress = 0;
      this.target = null;
      this.setHighlight(null);
      return;
    }
    this.target = this.findTarget();
    this.setHighlight(this.target);

    if (this.searching) {
      const c = this.searching;
      const d = Math.hypot(c.pos.x - player.pos.x, c.pos.z - player.pos.z);
      if (!input.down('KeyE') || d > 2.6 || this.target !== c) {
        this.searching = null;
        this.progress = 0;
        return;
      }
      const spec = CONTAINERS[c.kind];
      this.progress += dt / spec.searchTime;
      this.rummageT -= dt;
      if (this.rummageT <= 0) {
        this.rummageT = 0.45;
        g.sound.rummage();
        g.noise(player.pos, player.crouching ? 2.5 : 4.5, true);
      }
      if (this.progress >= 1) {
        this.searching = null;
        this.progress = 0;
        this.open(c);
      }
      return;
    }

    if (this.target && input.pressed('KeyE')) {
      if (this.target.searched) this.open(this.target);
      else { this.searching = this.target; this.progress = 0; this.rummageT = 0; }
    }
  }

  private open(c: Container) {
    if (!c.items) {
      c.items = rollLoot(c.kind, c.location);
      this.searchedCount++;
    }
    if (c.extra?.length) { c.items.unshift(...c.extra); c.extra = undefined; }
    c.searched = true;
    this.game.openLoot(c);
  }

  private setHighlight(c: Container | null) {
    if (c === this.highlighted) return;
    if (this.highlighted) for (const m of this.highlighted.mats) m.emissive.setHex(0x000000);
    this.highlighted = c;
    if (c) for (const m of c.mats) m.emissive.setHex(c.searched ? 0x151515 : 0x3a2a08);
  }

  prompt(): string | null {
    const c = this.target;
    if (!c || this.game.uiOpen) return null;
    const label = CONTAINERS[c.kind].label;
    if (this.searching) return `Searching ${label}…`;
    if (c.searched) return `[E] Open ${label} <span class="dim">(${c.items?.length ? `${c.items.length} left` : 'empty'})</span>`;
    return `[Hold E] Search ${label}`;
  }
}
