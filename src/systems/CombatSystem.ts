import * as THREE from 'three';
import type { Game } from '../Game';
import { FISTS, item, type GunStats, type MeleeStats } from '../data/items';
import type { InvEntry } from './InventorySystem';

export type Slot = 1 | 2 | 3;

/** Melee swings, guns, reloading, weapon slots. */
export class CombatSystem {
  slot: Slot = 1;
  slots: Record<Slot, InvEntry | null> = { 1: null, 2: null, 3: null };
  private cooldown = 0;
  reloading = 0;
  private reloadTotal = 0;
  private pendingSwing: { t: number; stats: MeleeStats; weak: boolean } | null = null;
  /** Extra spread from firing quickly. */
  bloom = 0;
  shotsFired = 0;
  private origin = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private muzzle = new THREE.Vector3();

  constructor(private game: Game) {}

  get entry(): InvEntry | null { return this.slots[this.slot]; }

  get stats(): MeleeStats | GunStats {
    const e = this.entry;
    if (!e) return FISTS;
    return item(e.id).weapon!;
  }

  get holdingGun() { return this.stats.kind === 'gun'; }

  get isAiming() {
    const g = this.game;
    return this.holdingGun && !g.health.dead && !g.uiOpen && !g.build.active && g.input.mouseDown(2) && this.reloading <= 0;
  }

  get reloadProgress() { return this.reloading > 0 ? 1 - this.reloading / this.reloadTotal : 0; }

  /** Current crosshair spread (radians). */
  get spread(): number {
    const s = this.stats;
    if (s.kind !== 'gun') return 0.02;
    const aim = this.game.cam.aim;
    let base = THREE.MathUtils.lerp(s.hipSpread, s.aimSpread, aim);
    if (this.game.player.speed > 0.5) base *= 1.6;
    if (this.game.player.crouching) base *= 0.75;
    return base + this.bloom;
  }

  /** Put a weapon from the inventory into its slot and switch to it. */
  equip(entry: InvEntry) {
    const w = item(entry.id).weapon;
    if (!w) return;
    const slot: Slot = w.kind === 'melee' ? 1 : w.slot;
    this.slots[slot] = entry;
    this.switchTo(slot);
  }

  switchTo(slot: Slot) {
    if (this.slot === slot) return;
    this.slot = slot;
    this.reloading = 0;
    this.pendingSwing = null;
    this.cooldown = Math.max(this.cooldown, 0.3);
    this.game.sound.click();
  }

  /** Auto-fill empty slots with the best weapons in the inventory. */
  autoEquip() {
    const inv = this.game.inv;
    for (const s of [1, 2, 3] as Slot[]) {
      if (this.slots[s] && inv.entries.includes(this.slots[s]!)) continue;
      this.slots[s] = null;
      let best: InvEntry | null = null;
      let bestDmg = -1;
      for (const e of inv.entries) {
        const w = item(e.id).weapon;
        if (!w) continue;
        const es: Slot = w.kind === 'melee' ? 1 : w.slot;
        if (es !== s) continue;
        const dps = w.kind === 'melee' ? w.damage / w.cooldown : (w.damage * w.pellets) / w.fireInterval;
        if (dps > bestDmg) { bestDmg = dps; best = e; }
      }
      this.slots[s] = best;
    }
  }

  update(dt: number) {
    const g = this.game;
    const { input } = g;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 0.25);
    // weapons that left the inventory (discarded / broke) leave their slot
    for (const s of [1, 2, 3] as Slot[]) if (this.slots[s] && !g.inv.entries.includes(this.slots[s]!)) this.slots[s] = null;

    if (!g.health.dead && !g.uiOpen && !g.build.active) {
      if (input.pressed('Digit1')) this.switchTo(1);
      if (input.pressed('Digit2')) { if (this.slots[2]) this.switchTo(2); else g.ui.toast('No sidearm. Police lockers and wardrobes may have one.'); }
      if (input.pressed('Digit3')) { if (this.slots[3]) this.switchTo(3); else g.ui.toast('No long gun. Try the police armory.'); }
    }

    const stats = this.stats;
    g.player.setWeaponLook(stats.look, stats.kind === 'gun');

    // reload in progress
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this.finishReload();
    }

    // pending melee impact
    if (this.pendingSwing) {
      this.pendingSwing.t -= dt;
      if (this.pendingSwing.t <= 0) {
        this.resolveSwing(this.pendingSwing.stats, this.pendingSwing.weak);
        this.pendingSwing = null;
      }
    }

    if (g.health.dead || g.uiOpen || g.build.active) return;

    if (stats.kind === 'gun') {
      const trigger = stats.auto ? input.mouseDown(0) : input.mousePressed(0);
      if (trigger) this.fire(stats);
      if (input.pressed('KeyR')) this.startReload();
    } else if (input.mouseDown(0) && this.cooldown <= 0) {
      this.swing(stats);
    }
  }

  // ---------- melee ----------
  private swing(stats: MeleeStats) {
    const g = this.game;
    const weak = !g.health.spend(stats.stamina);
    if (weak) g.health.spend(stats.stamina, true);
    this.cooldown = stats.cooldown * (weak ? 1.5 : 1);
    g.player.playSwing(Math.min(0.6, this.cooldown * 0.95));
    g.sound.swing();
    this.pendingSwing = { t: Math.min(0.2, this.cooldown * 0.35), stats, weak };
  }

  private resolveSwing(stats: MeleeStats, weak: boolean) {
    const g = this.game;
    const p = g.player.pos;
    const fwdX = Math.sin(g.player.yaw), fwdZ = Math.cos(g.player.yaw);
    const half = (stats.arcDeg / 2) * (Math.PI / 180);
    const targets = g.zombies.zombies
      .filter((z) => z.alive && Math.abs(z.pos.y - p.y) < 1.6)
      .map((z) => ({ z, d: Math.hypot(z.pos.x - p.x, z.pos.z - p.z) }))
      .filter(({ z, d }) => {
        if (d > stats.range + z.radius) return false;
        const a = Math.acos(Math.max(-1, Math.min(1, ((z.pos.x - p.x) * fwdX + (z.pos.z - p.z) * fwdZ) / Math.max(d, 0.001))));
        return a < half || d < 0.8;
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    const hitAnimal = g.animals.melee(p, fwdX, fwdZ, stats.range, half, stats.damage * (weak ? 0.5 : 1));
    if (!targets.length) { if (hitAnimal) { g.sound.hit(p); g.cam.shake(0.1); } return; }
    let dmg = stats.damage * (weak ? 0.5 : 1);
    if (g.player.crouching && targets[0].z.state !== 'chase') dmg *= 2; // sneak attack
    for (const { z } of targets) {
      const dir = new THREE.Vector3(z.pos.x - p.x, 0, z.pos.z - p.z).normalize();
      g.zombies.damage(z, dmg, dir, stats.knockback * (weak ? 0.5 : 1));
      g.effects.blood(new THREE.Vector3(z.pos.x, z.pos.y + 1.3, z.pos.z), dir, 8);
      g.sound.hit(z.pos);
    }
    g.cam.shake(0.12);
    g.noise(p, 5, true);
    // durability
    const e = this.entry;
    if (e && e.durability !== undefined && isFinite(e.durability)) {
      e.durability -= 1;
      if (e.durability <= 0) {
        g.inv.removeEntry(e);
        this.slots[1] = null;
        g.ui.toast(`Your ${item(e.id).name} broke!`, '#ff8a65');
      }
    }
  }

  // ---------- guns ----------
  private fire(stats: GunStats) {
    const g = this.game;
    const e = this.entry!;
    if (this.cooldown > 0 || this.reloading > 0) return;
    if ((e.loaded ?? 0) <= 0) {
      g.sound.dryFire();
      this.cooldown = 0.25;
      if (g.inv.count(stats.ammo) > 0) this.startReload();
      else g.ui.toast(`Out of ${item(stats.ammo).name}`);
      return;
    }
    e.loaded!--;
    this.shotsFired++;
    this.cooldown = stats.fireInterval;
    const spread = this.spread;
    const cam = g.cam;
    cam.rayOrigin(this.origin);
    g.player.muzzleWorld(this.muzzle);
    const fwd = cam.forward;
    const right = cam.right;
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const hitZombies = new Map<object, { dmg: number; dir: THREE.Vector3; point: THREE.Vector3; head: boolean }>();
    for (let i = 0; i < stats.pellets; i++) {
      // random point in a cone
      const r = spread * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
      this.dir.copy(fwd).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      const wall = g.world.col.raycast(this.origin, this.dir, stats.range);
      const zh = g.zombies.raycast(this.origin, this.dir, wall ? wall.dist : stats.range);
      const ah = g.animals.raycast(this.origin, this.dir, zh ? zh.dist : wall ? wall.dist : stats.range);
      let end: THREE.Vector3;
      if (ah) {
        end = ah.point;
        g.animals.damage(ah.animal, stats.damage * (stats.pellets > 1 ? 0.8 : 1), this.dir.clone());
        g.ui.hitmarker(false, !ah.animal.alive);
      } else if (zh) {
        end = zh.point;
        const falloff = stats.pellets > 1 ? THREE.MathUtils.clamp(1.25 - zh.dist / stats.range, 0.25, 1) : 1;
        const dmg = stats.damage * falloff * (zh.head ? 2.5 : 1);
        const prev = hitZombies.get(zh.zombie);
        if (prev) { prev.dmg += dmg; prev.head ||= zh.head; }
        else hitZombies.set(zh.zombie, { dmg, dir: this.dir.clone(), point: zh.point, head: zh.head });
      } else if (wall) {
        end = wall.point;
        g.effects.impact(wall.point, wall.normal);
      } else {
        end = this.origin.clone().addScaledVector(this.dir, stats.range);
      }
      g.effects.tracer(this.muzzle, end);
    }
    for (const [z, h] of hitZombies) {
      const zombie = g.zombies.zombies.find((q) => q === z)!;
      g.zombies.damage(zombie, h.dmg, h.dir, stats.pellets > 1 ? 1.2 : 0.5);
      g.effects.blood(h.point, h.dir, h.head ? 16 : 9);
      g.ui.hitmarker(h.head, !zombie.alive);
    }
    g.effects.muzzleFlash(this.muzzle);
    g.sound.gunshot(stats.look);
    g.noise(g.player.pos, stats.noise, true);
    g.player.playKick();
    cam.kick(stats.recoil * (cam.aim > 0.5 ? 0.6 : 1));
    cam.shake(stats.recoil * 2);
    this.bloom = Math.min(0.12, this.bloom + stats.recoil * 0.5);
  }

  startReload() {
    const g = this.game;
    const s = this.stats;
    const e = this.entry;
    if (s.kind !== 'gun' || !e || this.reloading > 0) return;
    if ((e.loaded ?? 0) >= s.magSize) return;
    if (g.inv.count(s.ammo) <= 0) { g.ui.toast(`No ${item(s.ammo).name} left`); return; }
    this.reloading = this.reloadTotal = s.reloadTime;
    g.sound.reload();
  }

  private finishReload() {
    const g = this.game;
    const s = this.stats;
    const e = this.entry;
    if (s.kind !== 'gun' || !e) return;
    const need = s.magSize - (e.loaded ?? 0);
    const got = g.inv.remove(s.ammo, need);
    e.loaded = (e.loaded ?? 0) + got;
    g.sound.reload();
  }

  /** "12 / 36" style readout for the HUD. */
  ammoText(): string {
    const s = this.stats;
    if (s.kind !== 'gun') {
      const e = this.entry;
      if (!e) return '';
      return `${Math.max(0, e.durability ?? 0)} / ${s.durability}`;
    }
    return `${this.entry?.loaded ?? 0} / ${this.game.inv.count(s.ammo)}`;
  }
}
