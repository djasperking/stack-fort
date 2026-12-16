import * as THREE from 'three';
import type { Game } from '../Game';
import { Character, CharLib, STRIDE, type CharLook } from '../world/Characters';
import { buildWeaponModel } from '../world/Models';
import { clamp, damp, dampAngle } from '../core/math';

export interface SurvivorDef {
  id: string;
  name: string;
  role: string;
  look: CharLook;
  gun: 'pistol' | 'shotgun';
  /** What they say when you find them. */
  hello: string;
}

export const SURVIVORS: Record<string, SurvivorDef> = {
  ana: {
    id: 'ana', name: 'Dr. Ana Ruiz', role: 'Medic', gun: 'pistol',
    hello: 'You came! I thought the radio was dead. I can patch you up, just get me out of here.',
    look: { sex: 'female', light: false, hair: 'buns', hairColor: 0x1d1410, shirt: 0xe9ece8, pants: 0x3b5a72, boots: 0x2a2420, sleeves: 2, jacket: false, height: 1.68 },
  },
  marcus: {
    id: 'marcus', name: 'Marcus Cole', role: 'Mechanic', gun: 'shotgun',
    hello: 'About time. Give me a wrench and a working engine and I can fix anything. Lead the way.',
    look: { sex: 'male', light: true, hair: 'buzzed', hairColor: 0x3a2a1a, beard: true, shirt: 0x6b4a2a, pants: 0x2f3a46, boots: 0x3a2a1c, sleeves: 1, jacket: true, height: 1.86 },
  },
};

type SState = 'waiting' | 'following' | 'down' | 'riding';

export class Survivor {
  readonly char: Character;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  state: SState = 'waiting';
  hp = 100;
  downT = 0;
  fireCd = 0;
  shotT = 9;
  gait = Math.random();
  speed = 0;
  aimYaw: number | null = null;
  path: { x: number; z: number }[] | null = null;
  pathIdx = 0;
  repathT = 0;
  stuckT = 0;
  hurtT = 9;
  /** A job that keeps them in one place (Marcus fixing the helicopter). */
  task: { at: THREE.Vector3; pose: string } | null = null;
  /** Spot in the follow formation (metres left/right, back). */
  slot = new THREE.Vector2();
  readonly radius = 0.33;

  constructor(readonly def: SurvivorDef) {
    this.char = new Character(def.look);
    const gun = buildWeaponModel(def.gun);
    this.char.gunGrip.add(gun);
    this.char.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  }
  get name() { return this.def.name; }
  get recruited() { return this.state !== 'waiting'; }
}

/** Survivors you find, who then follow you, shoot zombies, and ride along in vehicles. */
export class SurvivorSystem {
  readonly list: Survivor[] = [];
  near: Survivor | null = null;
  private tmp = new THREE.Vector3();

  constructor(private game: Game) {
    game.events.on('vehicle:exit', () => this.dismount());
  }

  get(id: string) { return this.list.find((s) => s.def.id === id) ?? null; }

  /** Put a survivor in the world, waiting to be found (or already following, when resuming a save). */
  spawn(id: string, at: THREE.Vector3, following = false): Survivor | null {
    if (!CharLib.ready) return null;
    let s = this.get(id);
    if (!s) {
      s = new Survivor(SURVIVORS[id]);
      this.list.push(s);
      this.game.scene.add(s.char.root);
      s.slot.set(this.list.length % 2 ? -1.4 : 1.4, 1.8 + this.list.length * 0.4);
    }
    s.pos.copy(at); s.hp = 100;
    s.state = following ? 'following' : 'waiting';
    s.char.root.visible = true;
    return s;
  }

  recruit(s: Survivor) {
    if (s.state !== 'waiting') return;
    s.state = 'following';
    this.game.story?.say(s.def.name, s.def.role, s.def.hello);
    this.game.events.emit('survivor:joined', s.def.id);
  }

  /** Teleport followers next to the player (after respawn, loading a save). */
  regroup() {
    const p = this.game.player.pos;
    for (const s of this.list) {
      if (s.state === 'waiting') continue;
      if (s.state === 'riding') s.state = 'following';
      s.char.root.visible = true;
      this.placeNear(s, p);
    }
  }

  private placeNear(s: Survivor, p: THREE.Vector3) {
    const w = this.game.world;
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, r = 1.8 + Math.random() * 2;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (w.nav.isFree(x, z)) { s.pos.set(x, 0, z); s.vel.set(0, 0, 0); s.path = null; return; }
    }
    s.pos.set(p.x + 1, 0, p.z + 1);
  }

  private dismount() {
    for (const s of this.list) if (s.state === 'riding') { s.state = 'following'; s.char.root.visible = true; this.placeNear(s, this.game.player.pos); }
  }

  update(dt: number) {
    const g = this.game;
    const p = g.player.pos;
    this.near = null;
    const driving = g.vehicles.driving;
    for (const s of this.list) {
      if (s.state === 'waiting') {
        // waving for help; turn to face you when close
        const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
        if (d < 14) s.yaw = dampAngle(s.yaw, Math.atan2(p.x - s.pos.x, p.z - s.pos.z), 4, dt);
        if (d < 2.8 && !driving && !g.health.dead) this.near = s;
        this.animate(s, dt, d < 14 ? 'call' : 'armsFolded');
        continue;
      }
      if (driving) {
        // they climb in with you
        if (s.state !== 'riding') { s.state = 'riding'; s.char.root.visible = false; }
        s.pos.copy(p);
        continue;
      }
      if (s.state === 'down') {
        s.downT -= dt;
        if (s.downT <= 0) { s.state = 'following'; s.hp = 50; g.ui.toast(`${s.def.name} is back on their feet.`, '#9be37a'); }
        this.animate(s, dt, 'kneel');
        continue;
      }
      s.hp = Math.min(100, s.hp + dt * 1.5);
      if (s.task) {
        // walk to the job, then get to work (and keep shooting anything that comes close)
        const d = Math.hypot(s.task.at.x - s.pos.x, s.task.at.z - s.pos.z);
        if (d > 0.6) { this.follow(s, dt, s.task.at); this.fight(s, dt); this.takeHits(s, dt); this.animate(s, dt, null); }
        else { s.speed = 0; s.yaw = dampAngle(s.yaw, Math.atan2(g.world.helipad.x - s.pos.x, g.world.helipad.z - s.pos.z), 6, dt); this.takeHits(s, dt); this.animate(s, dt, s.task.pose); }
        continue;
      }
      this.follow(s, dt);
      this.fight(s, dt);
      this.takeHits(s, dt);
      this.animate(s, dt, null);
    }
    if (this.near && g.input.pressed('KeyE') && !g.loot.target) this.recruit(this.near);
  }

  private follow(s: Survivor, dt: number, spot?: THREE.Vector3) {
    const g = this.game, w = g.world;
    const p = spot ?? g.player.pos;
    const py = g.player.yaw;
    // formation spot behind the player
    const fx = Math.sin(py), fz = Math.cos(py);
    const tx = spot ? spot.x : p.x - fx * s.slot.y + fz * s.slot.x, tz = spot ? spot.z : p.z - fz * s.slot.y - fx * s.slot.x;
    const dPlayer = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
    // fell far behind (or lost): catch up out of sight
    if (dPlayer > 40) { this.placeNear(s, p); return; }
    let goalX = tx, goalZ = tz;
    if (!spot && !w.nav.isFree(tx, tz)) { goalX = p.x - fx * 1.2; goalZ = p.z - fz * 1.2; }
    const dGoal = Math.hypot(goalX - s.pos.x, goalZ - s.pos.z);
    const want = dGoal < 0.6 ? 0 : dPlayer > 9 ? 6.2 : dGoal > 3 ? 3.7 : 1.6;
    let wx = goalX, wz = goalZ;
    if (!w.col.clear2D(s.pos.x, s.pos.z, goalX, goalZ, 1.0, 0.25)) {
      s.repathT -= dt;
      if (!s.path || s.repathT <= 0) { s.path = w.nav.findPath(s.pos.x, s.pos.z, goalX, goalZ); s.pathIdx = 0; s.repathT = 0.8; }
      if (s.path) {
        while (s.pathIdx < s.path.length - 1 && Math.hypot(s.path[s.pathIdx].x - s.pos.x, s.path[s.pathIdx].z - s.pos.z) < 0.7) s.pathIdx++;
        const wp = s.path[Math.min(s.pathIdx, s.path.length - 1)];
        wx = wp.x; wz = wp.z;
      }
    } else s.path = null;
    let dx = wx - s.pos.x, dz = wz - s.pos.z;
    const l = Math.hypot(dx, dz);
    if (l > 0.001) { dx /= l; dz /= l; }
    s.vel.x = damp(s.vel.x, dx * want, 8, dt);
    s.vel.z = damp(s.vel.z, dz * want, 8, dt);
    const px = s.pos.x, pz = s.pos.z;
    s.pos.x += s.vel.x * dt; s.pos.z += s.vel.z * dt;
    w.col.resolve(s.pos, s.radius, 1.8, 0.35);
    g.vehicles.pushOut(s.pos, s.radius);
    // keep out of the player
    const pp = g.player.pos;
    const ox = s.pos.x - pp.x, oz = s.pos.z - pp.z, od = Math.hypot(ox, oz);
    if (od < 0.7 && od > 1e-3) { s.pos.x = pp.x + (ox / od) * 0.7; s.pos.z = pp.z + (oz / od) * 0.7; }
    s.pos.y = w.col.groundAt(s.pos.x, s.pos.z, 0.25, s.pos.y, 0.4);
    if (dt > 0) { s.vel.x = (s.pos.x - px) / dt; s.vel.z = (s.pos.z - pz) / dt; }
    s.speed = Math.hypot(s.vel.x, s.vel.z);
    if (want > 0 && s.speed < 0.3) { s.stuckT += dt; if (s.stuckT > 4 && dPlayer > 6) { this.placeNear(s, p); s.stuckT = 0; } } else s.stuckT = 0;
    if (s.speed > 0.3 && s.aimYaw === null) s.yaw = dampAngle(s.yaw, Math.atan2(s.vel.x, s.vel.z), 10, dt);
  }

  /** Shoot the nearest zombie they can see. */
  private fight(s: Survivor, dt: number) {
    const g = this.game;
    s.fireCd -= dt; s.shotT += dt;
    let best: (typeof g.zombies.zombies)[number] | null = null, bd = s.def.gun === 'shotgun' ? 14 : 20;
    for (const z of g.zombies.zombies) {
      if (!z.alive) continue;
      const d = Math.hypot(z.pos.x - s.pos.x, z.pos.z - s.pos.z);
      if (d >= bd) continue;
      // only zombies that are a threat (hunting, or close)
      if (z.state !== 'chase' && d > 7) continue;
      if (!g.world.col.clear2D(s.pos.x, s.pos.z, z.pos.x, z.pos.z, 1.3, 0, true)) continue;
      best = z; bd = d;
    }
    if (!best) { s.aimYaw = null; return; }
    s.aimYaw = Math.atan2(best.pos.x - s.pos.x, best.pos.z - s.pos.z);
    s.yaw = dampAngle(s.yaw, s.aimYaw, 12, dt);
    if (s.fireCd > 0) return;
    const shotgun = s.def.gun === 'shotgun';
    s.fireCd = shotgun ? 1.15 : 0.55 + Math.random() * 0.25;
    s.shotT = 0;
    const muzzle = this.tmp.set(s.pos.x + Math.sin(s.yaw) * 0.5, s.pos.y + 1.4, s.pos.z + Math.cos(s.yaw) * 0.5);
    const hitChance = clamp(0.95 - bd * 0.025, 0.45, 0.9);
    const end = new THREE.Vector3(best.pos.x, best.pos.y + 1.2 + (Math.random() - 0.5) * 0.4, best.pos.z);
    if (Math.random() < hitChance) {
      const dir = new THREE.Vector3(best.pos.x - s.pos.x, 0, best.pos.z - s.pos.z).normalize();
      const dmg = shotgun ? clamp(85 - bd * 4, 25, 85) : 26;
      g.zombies.damage(best, dmg, dir, shotgun ? 1.1 : 0.4);
      g.effects.blood(end, dir, shotgun ? 12 : 7);
    } else end.x += (Math.random() - 0.5) * 1.5;
    g.effects.tracer(muzzle.clone(), end);
    g.effects.muzzleFlash(muzzle.clone());
    g.sound.gunshot(shotgun ? 'shotgun' : 'pistol');
    g.zombies.hearNoise(s.pos, shotgun ? 30 : 22, false);
  }

  /** Zombies right next to them claw at them; at zero they go down for a while (never die). */
  private takeHits(s: Survivor, dt: number) {
    const g = this.game;
    s.hurtT += dt;
    for (const z of g.zombies.zombies) {
      if (!z.alive || z.state !== 'chase') continue;
      if (Math.hypot(z.pos.x - s.pos.x, z.pos.z - s.pos.z) > 1.1) continue;
      s.hp -= dt * (z.kind === 'brute' ? 18 : 8);
      if (s.hurtT > 1.2) { s.hurtT = 0; g.sound.hurt(); }
    }
    if (s.hp <= 0) {
      s.state = 'down'; s.downT = 18; s.hp = 0;
      g.ui.toast(`${s.def.name} is down! Keep the zombies off them.`, '#ff8a65');
    }
  }

  private animate(s: Survivor, dt: number, pose: string | null) {
    const c = s.char, a = c.anim;
    c.root.position.copy(s.pos);
    c.root.rotation.y = s.yaw;
    if (pose) {
      a.overlay = damp(a.overlay, 0, 10, dt);
      a.body(pose, this.game.time % a.dur(pose));
    } else {
      const sp = s.speed;
      const pts: [string, number][] = [['idle', 0], ['walk', 1.6], ['jog', 3.7], ['sprint', 6.4]];
      let stride = 0;
      for (let i = 0; i < pts.length; i++) {
        const [name, v] = pts[i];
        const prev = pts[i - 1]?.[1], next = pts[i + 1]?.[1];
        let w = sp <= v ? (prev === undefined ? 1 : clamp((sp - prev) / (v - prev), 0, 1)) : (next === undefined ? 1 : clamp((next - sp) / (next - v), 0, 1));
        if (w <= 0) continue;
        if (name === 'idle') { a.body('idle', this.game.time % a.dur('idle'), w); continue; }
        a.body(name, s.gait * a.dur(name), w);
        stride += (STRIDE[name] ?? 2) * w;
        w = 0;
      }
      if (stride > 0.1) s.gait = (s.gait + (sp * dt) / stride) % 1;
      const aiming = s.aimYaw !== null || s.shotT < 0.4;
      const over = s.shotT < 0.25 ? 'pistolShoot' : aiming ? 'pistolAim' : 'pistolIdle';
      a.overlay = damp(a.overlay, 1, 10, dt);
      a.part(over, 'upper', over === 'pistolShoot' ? s.shotT * 1.6 : this.game.time % a.dur(over), 1);
    }
    a.update(dt, 10);
  }

  prompt(): string | null {
    const s = this.near;
    return s ? `[E] Talk to ${s.def.name} <span class="dim">(${s.def.role})</span>` : null;
  }
}
