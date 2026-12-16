import * as THREE from 'three';
import type { Game } from '../Game';
import { buildHumanoid, type Humanoid } from '../world/Models';
import { clamp, damp, dampAngle, pick, rand } from '../core/math';
import type { Structure } from './BuildSystem';
import { Character, CharLib, STRIDE } from '../world/Characters';

type ZState = 'idle' | 'wander' | 'investigate' | 'chase' | 'dead';

const SKINS = [0x7d8a6a, 0x8a8f78, 0x6f7d66, 0x9a9283, 0x7b7466, 0x86937a];
const SHIRTS = [0x5a4a3a, 0x3d4a5c, 0x6b6b5a, 0x7a3a32, 0x4a5a4a, 0x8a7a5a, 0x3a3a3a, 0x5c4a6a, 0x9a9a8a];
const PANTS = [0x2e3440, 0x4a3f33, 0x3b3b3b, 0x55503f, 0x2b3a4a];

export interface ZombieHit { zombie: Zombie; dist: number; head: boolean; point: THREE.Vector3 }

/** One walking corpse: senses, a small state machine, steering and pathfinding. */
/** walker / runner / brute roam the town; hulk and screamer come with the night hordes. */
export type ZKind = 'walker' | 'runner' | 'brute' | 'hulk' | 'screamer';

const HAIRS_M = ['simpleparted', 'buzzed', null, null];
const HAIRS_F = ['long', 'buns', 'buzzedfemale', 'long'];
const TINTS = [0xb8c4a8, 0xc8c0b0, 0xa8b4a0, 0xc0c8b8, 0xb0a898];

export class Zombie {
  model: Humanoid | null = null;
  char: Character | null = null;
  kind: ZKind = 'walker';
  gait = Math.random();
  attackT = 1;
  animSkip = 0;
  pos = new THREE.Vector3();
  castsShadow = true;
  vel = new THREE.Vector3();
  yaw = Math.random() * Math.PI * 2;
  maxHealth: number;
  health: number;
  state: ZState = 'idle';
  speedMul = rand(0.85, 1.2);
  awareness = 0;
  seesPlayer = false;
  target = new THREE.Vector3();
  lastSeen = new THREE.Vector3();
  home = new THREE.Vector3();
  path: { x: number; z: number }[] | null = null;
  pathIdx = 0;
  repathT = 0;
  directOk = true;
  idleT = rand(0.5, 4);
  senseT = Math.random() * 0.25;
  lostT = 0;
  attackCd = 0;
  windup = -1;
  staggerT = 0;
  knock = new THREE.Vector3();
  deadT = 0;
  fallSign = -1;
  phase = Math.random() * 10;
  groanT = rand(3, 14);
  hitFlash = 0;
  stuckT = 0;
  /** Structure this zombie is beating on. */
  bashing: Structure | null = null;
  bloodDone = false;
  gone = false;
  readonly radius = 0.33;

  constructor(at: THREE.Vector3, kind?: ZKind) {
    const r = Math.random();
    this.kind = kind ?? (r < 0.1 ? 'brute' : r < 0.25 ? 'runner' : 'walker');
    const hpMul = { walker: 1, runner: 0.8, brute: 2.4, hulk: 6.5, screamer: 0.7 }[this.kind];
    this.maxHealth = this.health = Math.round(rand(70, 110) * hpMul);
    if (this.kind === 'brute') this.speedMul = rand(0.62, 0.75);
    if (this.kind === 'hulk') this.speedMul = rand(0.5, 0.58);
    if (this.kind === 'runner') this.speedMul = rand(1.2, 1.3);
    if (this.kind === 'screamer') this.speedMul = rand(1.22, 1.3);
    if (CharLib.ready) {
      const big = this.kind === 'brute' || this.kind === 'hulk';
      const sex = big ? 'male' : this.kind === 'screamer' ? 'female' : Math.random() < 0.55 ? 'male' : 'female';
      this.char = new Character({
        sex, light: Math.random() < 0.55, skinTint: this.kind === 'screamer' ? 0xe4e6dc : this.kind === 'hulk' ? 0x9aa88e : pick(TINTS),
        hair: sex === 'male' ? pick(HAIRS_M) : pick(HAIRS_F), hairColor: pick([0x2a2018, 0x4a3a2a, 0x6a6a6a, 0x1a1a1a, 0x8a6a3a]),
        beard: sex === 'male' && Math.random() < 0.3,
        shirt: pick(SHIRTS), pants: pick(PANTS), boots: pick([0x2a2420, 0x3a3a3a, 0x4a3828]),
        sleeves: pick([0, 1, 1, 2] as const), jacket: Math.random() < 0.3,
        decay: rand(0.55, 1), blood: rand(0.35, 1), tear: rand(0.3, 0.9),
        height: (sex === 'male' ? 1.78 : 1.68) * rand(0.95, 1.05) * (this.kind === 'brute' ? 1.12 : this.kind === 'hulk' ? 1.42 : 1),
        bulk: this.kind === 'brute' ? 1.3 : this.kind === 'hulk' ? 1.75 : 1,
      });
    } else {
      this.model = buildHumanoid({
        skin: pick(SKINS), shirt: pick(SHIRTS), pants: pick(PANTS), shoes: 0x2a2420,
        hair: Math.random() < 0.6 ? pick([0x2a2018, 0x4a3a2a, 0x6a6a6a, 0x1a1a1a]) : undefined,
        zombie: true, torn: 0x4a1c16,
      });
      this.model.root.scale.setScalar(rand(0.93, 1.07));
    }
    this.pos.copy(at);
    this.home.copy(at);
    this.target.copy(at);
  }

  get alive() { return this.state !== 'dead'; }
  get root(): THREE.Object3D { return this.char ? this.char.root : this.model!.root; }
  get scale() { return this.char ? (this.kind === 'brute' ? 1.12 : this.kind === 'hulk' ? 1.42 : 1) : this.model!.root.scale.x; }
}

/** Spawns, updates and senses for every zombie; also answers "did this bullet hit a zombie?". */
export class ZombieManager {
  zombies: Zombie[] = [];
  population = 26;
  kills = 0;
  private respawnT = 10;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(private game: Game) {}

  spawn(at: THREE.Vector3, kind?: ZKind): Zombie {
    const z = new Zombie(at, kind);
    this.game.scene.add(z.root);
    this.zombies.push(z);
    z.root.position.copy(z.pos);
    return z;
  }

  /** A spawn point away from the player, sometimes inside a building (guarding the loot). */
  private spawnPoint(minDist: number, hidden: boolean): THREE.Vector3 | null {
    const { world, player } = this.game;
    for (let i = 0; i < 60; i++) {
      let p: THREE.Vector3;
      if (Math.random() < 0.3) {
        const b = pick(world.buildings);
        const x = rand(b.minX + 1, b.maxX - 1), z = rand(b.minZ + 1, b.maxZ - 1);
        if (!world.nav.isFree(x, z)) continue;
        p = new THREE.Vector3(x, 0, z);
      } else p = world.randomFreePoint();
      const d = p.distanceTo(player.pos);
      if (d < minDist) continue;
      if (hidden && d < 70 && world.col.clear2D(p.x, p.z, player.pos.x, player.pos.z, 1.5, 0, true)) continue;
      return p;
    }
    return null;
  }

  spawnInitial() {
    for (let i = 0; i < this.population; i++) {
      const p = this.spawnPoint(38, false);
      if (p) this.spawn(p);
    }
  }

  /** Remove zombies near a point (used when the player respawns). */
  clearAround(p: THREE.Vector3, r: number) {
    for (const z of this.zombies) if (z.pos.distanceTo(p) < r) this.remove(z);
    this.zombies = this.zombies.filter((z) => z.root.parent);
  }

  private remove(z: Zombie) {
    this.game.scene.remove(z.root);
    z.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    if (z.model) for (const m of z.model.allMats) m.dispose();
    z.char?.dispose();
  }

  get aliveCount() { return this.zombies.filter((z) => z.alive).length; }

  // ---------- senses ----------
  hearNoise(pos: THREE.Vector3, radius: number, fromPlayer: boolean) {
    const { col } = this.game.world;
    for (const z of this.zombies) {
      if (!z.alive) continue;
      const d = Math.hypot(z.pos.x - pos.x, z.pos.z - pos.z);
      if (d > radius) continue;
      const eff = col.clear2D(z.pos.x, z.pos.z, pos.x, pos.z, 1.5, 0, true) ? radius : radius * 0.6; // walls muffle sound
      if (d > eff) continue;
      if (z.state === 'chase') {
        if (fromPlayer && !z.seesPlayer) z.lastSeen.copy(pos);
        continue;
      }
      z.awareness += 0.35 * (1 - d / eff) + 0.1;
      if (fromPlayer && (d < eff * 0.35 || z.awareness >= 1)) {
        this.startChase(z, pos);
      } else {
        z.state = 'investigate';
        const spread = d * 0.15;
        z.target.set(pos.x + rand(-spread, spread), 0, pos.z + rand(-spread, spread));
        z.path = null;
        z.repathT = 0;
        z.idleT = rand(3, 6);
      }
    }
  }

  startChase(z: Zombie, at: THREE.Vector3) {
    if (z.state !== 'chase') {
      this.game.sound.groan(z.pos, true);
      z.groanT = rand(2, 4);
      // a screamer's shriek brings every zombie in earshot running
      if (z.kind === 'screamer') {
        this.game.sound.scream?.(z.pos);
        for (const o of this.zombies) {
          if (o !== z && o.alive && o.state !== 'chase' && o.pos.distanceTo(z.pos) < 55) { o.state = 'investigate'; o.target.copy(at); o.awareness = 0.8; o.path = null; o.repathT = 0; }
        }
      }
    }
    z.state = 'chase';
    z.awareness = 1;
    z.lostT = 0;
    z.lastSeen.copy(at);
    z.path = null;
    z.repathT = 0;
  }

  private sense(z: Zombie, sdt: number) {
    const { player, health, world } = this.game;
    z.seesPlayer = false;
    if (health.dead) { if (z.state === 'chase') z.lostT += sdt; return; }
    const dx = player.pos.x - z.pos.x, dz = player.pos.z - z.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 45) {
      // darkness hides you, unless your flashlight gives you away
      const night = this.game.day.isNight;
      let range = player.crouching ? (night ? 5 : 9) : (night ? 11 : 20);
      if (player.flashlightOn) range = night ? 40 : 32;
      const fwdX = Math.sin(z.yaw), fwdZ = Math.cos(z.yaw);
      const cos = d > 0.01 ? (fwdX * dx + fwdZ * dz) / d : 1;
      const inFov = cos > 0.5 || d < 2.5 || (z.state === 'chase' && cos > -0.2);
      if (d < range && inFov) {
        const h = player.crouching ? 1.0 : 1.5;
        z.seesPlayer = world.col.clear2D(z.pos.x, z.pos.z, player.pos.x, player.pos.z, h);
      }
      if (z.seesPlayer) {
        z.lastSeen.copy(player.pos);
        if (z.state !== 'chase') {
          const gain = (d < 6 ? 3 : 0.5 + 1.6 * (1 - d / range)) * (player.crouching ? 0.6 : 1);
          z.awareness += sdt * gain;
          if (z.awareness >= 1 || d < 3.5) this.startChase(z, player.pos);
          else if (z.state !== 'investigate' && z.awareness > 0.35) {
            // turn toward the half-seen movement
            z.state = 'investigate';
            z.target.copy(player.pos);
            z.path = null;
            z.idleT = rand(2, 4);
          }
        } else z.lostT = 0;
      }
    }
    if (!z.seesPlayer) {
      if (z.state === 'chase') {
        z.lostT += sdt;
        if (z.lostT > 7) {
          z.state = 'investigate';
          z.target.copy(z.lastSeen);
          z.awareness = 0.5;
          z.idleT = rand(3, 6);
        }
      } else z.awareness = Math.max(0, z.awareness - sdt * 0.12);
    }
    // refresh "can I walk straight there?"
    const t = z.state === 'chase' ? (z.seesPlayer ? player.pos : z.lastSeen) : z.target;
    z.directOk = Math.hypot(t.x - z.pos.x, t.z - z.pos.z) < 1 || world.col.clear2D(z.pos.x, z.pos.z, t.x, t.z, 0.6, 0.3);
  }

  // ---------- combat hooks ----------
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): ZombieHit | null {
    let best: ZombieHit | null = null;
    const c = this.tmp;
    const test = (cx: number, cy: number, cz: number, r: number): number => {
      const ox = origin.x - cx, oy = origin.y - cy, oz = origin.z - cz;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const cc = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - cc;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t >= 0 ? t : -1;
    };
    for (const z of this.zombies) {
      if (!z.alive) continue;
      if (z.pos.distanceToSquared(origin) > (maxDist + 2) ** 2) continue;
      const s = z.scale;
      if (z.char) { z.char.bones.head.getWorldPosition(c); c.y += 0.09 * s; }
      else z.model!.head.localToWorld(c.set(0, 0.2, 0.01));
      let t = test(c.x, c.y, c.z, (z.char ? 0.16 : 0.19) * s);
      let head = t >= 0;
      if (t < 0) {
        // body: chest and torso spheres follow the torso lean; legs are spheres at the hips/knees
        const parts: [THREE.Object3D, number, number][] = z.char
          ? [[z.char.bones.chest, 0.05, 0.27], [z.char.bones.spine1, 0, 0.26]]
          : [[z.model!.torso, 0.45, 0.3], [z.model!.torso, 0.15, 0.28]];
        for (const [obj, ly, r] of parts) {
          if (z.char) obj.getWorldPosition(c); else obj.localToWorld(c.set(0, ly, 0));
          const tt = test(c.x, c.y, c.z, r * s * (z.kind === 'brute' ? 1.25 : z.kind === 'hulk' ? 1.5 : 1));
          if (tt >= 0 && (t < 0 || tt < t)) t = tt;
        }
        for (const ly of [0.3, 0.65]) {
          const tt = test(z.pos.x, z.pos.y + ly * s, z.pos.z, 0.24 * s);
          if (tt >= 0 && (t < 0 || tt < t)) t = tt;
        }
        head = false;
      }
      if (t >= 0 && t <= maxDist && (!best || t < best.dist)) {
        best = { zombie: z, dist: t, head, point: origin.clone().addScaledVector(dir, t) };
      }
    }
    return best;
  }

  /** Apply damage. dir = direction of the hit (for knockback / falling). */
  damage(z: Zombie, amount: number, dir: THREE.Vector3, knockback: number) {
    if (!z.alive) return;
    z.health -= amount;
    z.hitFlash = 1;
    if (z.health <= 0) {
      z.state = 'dead';
      z.deadT = 0;
      // fall away from the hit: compare hit direction with facing
      const fwdX = Math.sin(z.yaw), fwdZ = Math.cos(z.yaw);
      z.fallSign = fwdX * dir.x + fwdZ * dir.z > 0 ? 1 : -1;
      this.kills++;
      this.game.onZombieKilled(z);
      return;
    }
    z.staggerT = 0.18 + knockback * 0.18;
    z.knock.set(dir.x, 0, dir.z).normalize().multiplyScalar(knockback * 3);
    z.windup = -1;
    // getting hurt makes them hunt you
    this.startChase(z, this.game.player.pos);
  }

  // ---------- update ----------
  update(dt: number) {
    const { player, health, world, sound } = this.game;
    for (const z of this.zombies) {
      const far = Math.hypot(z.pos.x - player.pos.x, z.pos.z - player.pos.z);
      z.root.visible = far < 85;
      if (z.castsShadow !== far < 35) {
        z.castsShadow = far < 35;
        z.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = z.castsShadow; });
      }
      if (!z.alive) { this.updateDead(z, dt); continue; }

      z.senseT -= dt;
      if (z.senseT <= 0) { this.sense(z, 0.25); z.senseT = 0.22 + Math.random() * 0.06; }
      z.attackCd -= dt;
      z.repathT -= dt;
      z.hitFlash = Math.max(0, z.hitFlash - dt * 5);
      z.groanT -= dt;
      if (z.groanT <= 0) {
        sound.groan(z.pos, z.state === 'chase');
        z.groanT = z.state === 'chase' ? rand(2.5, 5) : rand(7, 16);
      }

      let speed = 0;
      let tx = z.target.x, tz = z.target.z;
      if (z.staggerT > 0) {
        z.staggerT -= dt;
        z.pos.addScaledVector(z.knock, dt);
        z.knock.multiplyScalar(Math.max(0, 1 - dt * 6));
        world.col.resolve(z.pos, z.radius, 1.8, 0.3);
        this.game.vehicles?.pushOut(z.pos, z.radius);
        z.vel.set(0, 0, 0);
      } else if (this.bash(z, dt)) {
        z.vel.x = damp(z.vel.x, 0, 10, dt);
        z.vel.z = damp(z.vel.z, 0, 10, dt);
      } else {
        switch (z.state) {
          case 'idle':
            z.idleT -= dt;
            if (z.idleT <= 0) {
              for (let i = 0; i < 10; i++) {
                const x = z.home.x + rand(-14, 14), zz = z.home.z + rand(-14, 14);
                if (world.nav.isFree(x, zz)) { z.target.set(x, 0, zz); z.state = 'wander'; z.path = null; z.repathT = 0; break; }
              }
              z.idleT = rand(1, 3);
            }
            break;
          case 'wander':
            speed = 0.75;
            if (Math.hypot(tx - z.pos.x, tz - z.pos.z) < 0.8) { z.state = 'idle'; z.idleT = rand(2, 7); speed = 0; }
            break;
          case 'investigate':
            speed = 1.3;
            if (Math.hypot(tx - z.pos.x, tz - z.pos.z) < 1.0) {
              speed = 0;
              z.idleT -= dt; // look around for a bit
              z.yaw += Math.sin(this.game.time * 1.3 + z.phase) * dt * 0.8;
              if (z.idleT <= 0) { z.state = 'idle'; z.idleT = rand(1, 3); z.home.copy(z.pos); }
            }
            break;
          case 'chase': {
            const t = z.seesPlayer ? player.pos : z.lastSeen;
            tx = t.x; tz = t.z;
            const d = Math.hypot(tx - z.pos.x, tz - z.pos.z);
            speed = Math.min(3.4, 2.6 * z.speedMul * (this.game.day.isNight ? 1.08 : 1)); // always slower than your 3.7 m/s jog
            const pd = Math.hypot(player.pos.x - z.pos.x, player.pos.z - z.pos.z);
            const dy = Math.abs(player.pos.y - z.pos.y);
            if (z.windup >= 0) {
              speed = 0.4;
              z.windup += dt;
              if (z.windup >= 0.5) {
                const facing = Math.cos(Math.atan2(player.pos.x - z.pos.x, player.pos.z - z.pos.z) - z.yaw);
                if (!health.dead && pd < 1.95 && dy < 1.7 && facing > 0.3) {
                  health.zombieHit(Math.round(z.kind === 'hulk' ? rand(22, 30) : z.kind === 'brute' ? rand(11, 16) : rand(8, 13)));
                  if (z.kind === 'hulk') this.game.cam.shake(0.5);
                  this.game.effects.blood(this.tmp2.set(player.pos.x, player.pos.y + 1.2, player.pos.z), this.tmp.set(player.pos.x - z.pos.x, 0, player.pos.z - z.pos.z).normalize(), 6);
                }
                z.windup = -1;
                z.attackCd = rand(1.3, 1.8);
              }
            } else if (z.seesPlayer && pd < 1.45 && dy < 1.7 && z.attackCd <= 0 && !health.dead) {
              z.windup = 0;
            } else if (!z.seesPlayer && d < 1.0) speed = 0;
            if (pd < 1.0) speed = Math.min(speed, 0.3);
            break;
          }
        }
        if (speed > 0) this.steer(z, tx, tz, speed, dt);
        else {
          z.vel.x = damp(z.vel.x, 0, 8, dt);
          z.vel.z = damp(z.vel.z, 0, 8, dt);
        }
        z.pos.addScaledVector(z.vel, dt);
        world.col.resolve(z.pos, z.radius, 1.8, 0.3);
        this.game.vehicles?.pushOut(z.pos, z.radius);
      }
      z.pos.y = world.col.groundAt(z.pos.x, z.pos.z, 0.2, z.pos.y, 0.3);
      if (z.bashing) {
        // keep facing the thing being smashed
      } else if (z.state === 'chase' && (z.seesPlayer || z.windup >= 0)) {
        z.yaw = dampAngle(z.yaw, Math.atan2(player.pos.x - z.pos.x, player.pos.z - z.pos.z), 8, dt);
      } else if (z.vel.lengthSq() > 0.05) {
        z.yaw = dampAngle(z.yaw, Math.atan2(z.vel.x, z.vel.z), 5, dt);
      }
      this.animate(z, dt);
    }
    if (this.zombies.some((z) => z.gone)) this.zombies = this.zombies.filter((z) => !z.gone);
    this.separate();

    // keep the town populated
    this.respawnT -= dt;
    if (this.respawnT <= 0) {
      this.respawnT = this.game.day.isNight ? 5 : 8;
      // more of them roam at night
      if (this.aliveCount < this.population * (this.game.day.isNight ? 1.4 : 1)) {
        const p = this.spawnPoint(55, true);
        if (p) this.spawn(p);
      }
    }
  }

  /**
   * A zombie heading somewhere with one of your walls, doors or barricades in
   * the way beats on it until it breaks. Returns true while bashing.
   */
  private bash(z: Zombie, dt: number): boolean {
    const build = this.game.build;
    if (!build.structures.length || (z.state !== 'chase' && z.state !== 'investigate') || (z.windup >= 0 && !z.bashing)) {
      if (z.bashing) { z.bashing = null; z.windup = -1; }
      return false;
    }
    const goal = z.state === 'chase' ? (z.seesPlayer ? this.game.player.pos : z.lastSeen) : z.target;
    const wp = z.path && z.path.length ? z.path[Math.min(z.pathIdx, z.path.length - 1)] : goal;
    let dx = wp.x - z.pos.x, dz = wp.z - z.pos.z;
    const dl = Math.hypot(dx, dz);
    if (dl < 0.3) { z.bashing = null; return false; }
    dx /= dl; dz /= dl;
    // the closest structure right in front, touching distance
    let hit: Structure | null = null;
    let cx = 0, cz = 0;
    for (const s of build.structures) {
      const b = s.box;
      if (!b) continue;
      const px = clamp(z.pos.x, b.minX, b.maxX), pz = clamp(z.pos.z, b.minZ, b.maxZ);
      const ox = px - z.pos.x, oz = pz - z.pos.z;
      const d = Math.hypot(ox, oz);
      if (d > z.radius + 0.3) continue;
      if (d > 0.01 && (ox * dx + oz * dz) / d < 0.35) continue;
      hit = s; cx = px; cz = pz;
      break;
    }
    if (!hit) {
      if (z.bashing) { z.bashing = null; z.windup = -1; }
      return false;
    }
    z.bashing = hit;
    z.yaw = dampAngle(z.yaw, Math.atan2(cx - z.pos.x, cz - z.pos.z), 8, dt);
    if (z.windup >= 0) {
      z.windup += dt;
      if (z.windup >= 0.5) {
        z.windup = -1;
        z.attackCd = rand(1.1, 1.6);
        build.damage(hit, rand(10, 16) * (z.kind === 'hulk' ? 3.5 : z.kind === 'brute' ? 1.6 : 1));
        this.game.sound.hit(this.tmp.set(cx, 1, cz));
        this.game.noise(this.tmp.set(cx, 0, cz), 12, false); // the banging draws others
        if (hit.def.kind === 'barricade') this.damage(z, 6, this.tmp.set(-dx, 0, -dz), 0.2); // spikes
      }
    } else if (z.attackCd <= 0) z.windup = 0;
    return true;
  }

  private steer(z: Zombie, tx: number, tz: number, speed: number, dt: number) {
    const { nav } = this.game.world;
    let wx = tx, wz = tz;
    if (!z.directOk) {
      const goalMoved = !z.path || (() => { const last = z.path![z.path!.length - 1]; return Math.hypot(last.x - tx, last.z - tz) > 2; })();
      if (z.repathT <= 0 && (goalMoved || z.stuckT > 1)) {
        z.path = nav.findPath(z.pos.x, z.pos.z, tx, tz);
        z.pathIdx = 0;
        z.repathT = rand(0.6, 1.2);
        z.stuckT = 0;
      }
      if (z.path) {
        while (z.pathIdx < z.path.length - 1 && Math.hypot(z.path[z.pathIdx].x - z.pos.x, z.path[z.pathIdx].z - z.pos.z) < 0.7) z.pathIdx++;
        const wp = z.path[Math.min(z.pathIdx, z.path.length - 1)];
        wx = wp.x; wz = wp.z;
      }
    } else z.path = null;
    let dx = wx - z.pos.x, dz = wz - z.pos.z;
    const l = Math.hypot(dx, dz);
    if (l > 0.001) { dx /= l; dz /= l; }
    z.vel.x = damp(z.vel.x, dx * speed, 6, dt);
    z.vel.z = damp(z.vel.z, dz * speed, 6, dt);
    // stuck detection (e.g. wandering into a corner)
    if (z.vel.length() < speed * 0.25) z.stuckT += dt; else z.stuckT = Math.max(0, z.stuckT - dt);
    if (z.stuckT > 2.5 && z.state === 'wander') { z.state = 'idle'; z.idleT = 0.5; z.stuckT = 0; }
  }

  private separate() {
    const zs = this.zombies;
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const min = 0.7;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = (min - d) / 2;
          a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
          b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
        }
      }
      // don't walk through the player
      const p = this.game.player.pos;
      const dx = a.pos.x - p.x, dz = a.pos.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.68 && d > 1e-4 && Math.abs(a.pos.y - p.y) < 1.5) {
        a.pos.x = p.x + (dx / d) * 0.68;
        a.pos.z = p.z + (dz / d) * 0.68;
      }
    }
  }

  private animate(z: Zombie, dt: number) {
    if (z.char) { this.animateChar(z, dt); return; }
    const m = z.model!;
    m.root.position.copy(z.pos);
    m.root.rotation.set(0, z.yaw, 0);
    const spd = Math.hypot(z.vel.x, z.vel.z);
    const chasing = z.state === 'chase';
    z.phase += spd * dt * (chasing ? 2.6 : 3.4);
    const amp = Math.min(1, spd / 1.5) * (chasing ? 0.7 : 0.4);
    const s = Math.sin(z.phase);
    m.legL.rotation.x = s * amp;
    m.legR.rotation.x = -s * amp;
    m.body.position.y = Math.abs(Math.cos(z.phase)) * 0.05 * Math.min(1, spd);
    let reach = chasing ? -1.55 : z.state === 'idle' ? -0.35 : -1.2;
    const sway = Math.sin(this.game.time * 2 + z.phase) * 0.12;
    let lean = chasing ? 0.38 : 0.22;
    if (z.windup >= 0) {
      const t = z.windup / 0.5;
      reach = t < 0.6 ? THREE.MathUtils.lerp(-1.5, -2.6, t / 0.6) : THREE.MathUtils.lerp(-2.6, -0.8, (t - 0.6) / 0.4);
      lean = t < 0.6 ? 0.1 : 0.55;
    }
    if (z.staggerT > 0) lean = -0.35;
    m.armL.rotation.set(reach + sway, 0, -0.08);
    m.armR.rotation.set(reach * 0.92 - sway, 0, 0.08);
    m.torso.rotation.x = damp(m.torso.rotation.x, lean, 10, dt);
    m.torso.rotation.z = Math.sin(z.phase * 0.5) * 0.06;
    m.head.rotation.set(0.15, 0, 0.25 + sway);
    const flash = z.hitFlash;
    for (const mat of m.skinMats) mat.emissive.setRGB(flash * 0.6, 0, 0);
  }

  private updateDead(z: Zombie, dt: number) {
    z.deadT += dt;
    if (z.char) {
      const a = z.char.anim;
      z.char.flash(0);
      if (z.deadT < 3) {
        a.overlay = 0;
        // a backward fall uses the death clip; a forward fall plays it turned around
        z.char.root.rotation.y = z.yaw + (z.fallSign > 0 ? Math.PI : 0);
        a.body('death', Math.min(z.deadT * 1.25, a.dur('death') - 0.01));
        a.update(dt, 14);
      }
    } else {
      const m = z.model!;
      const t = clamp(z.deadT / 0.55, 0, 1);
      const e = t * t;
      m.root.rotation.x = z.fallSign * e * (Math.PI / 2);
      m.root.position.y = z.pos.y + 0.13 * e;
      for (const mat of m.skinMats) mat.emissive.setRGB(0, 0, 0);
    }
    const m = { root: z.root };
    if (!z.bloodDone && z.deadT > 0.6) {
      z.bloodDone = true;
      const fx = Math.sin(z.yaw) * z.fallSign * 0.8, fz = Math.cos(z.yaw) * z.fallSign * 0.8;
      this.game.effects.bloodPool(z.pos.x + fx, z.pos.z + fz, rand(0.6, 1.0));
    }
    if (z.deadT > 30) m.root.position.y -= dt * 0.3; // sink away
    if (z.deadT > 36 && !z.gone) {
      this.remove(z);
      z.gone = true;
    }
  }

  // ---------- skinned zombies ----------
  private animateChar(z: Zombie, dt: number) {
    const c = z.char!;
    const a = c.anim;
    c.root.position.copy(z.pos);
    c.root.rotation.set(0, z.yaw, 0);
    c.flash(z.hitFlash);
    // far away: animate less often
    const far = Math.hypot(z.pos.x - this.game.player.pos.x, z.pos.z - this.game.player.pos.z);
    z.animSkip += dt;
    const every = far > 45 ? 0.2 : far > 25 ? 0.066 : 0;
    const spd = Math.hypot(z.vel.x, z.vel.z);
    const run = z.kind === 'runner' ? spd > 1.6 : spd > 2.3;
    const clip = run ? (z.kind === 'runner' && spd > 3.8 ? 'sprint' : 'jog') : 'zWalk';
    const scale = z.scale;
    const stride = (STRIDE[clip] ?? 1.6) * scale * (clip === 'zWalk' ? 1 : 1.05);
    z.gait = (z.gait + (spd * dt) / stride) % 1;
    if (z.animSkip < every) return;
    const adt = z.animSkip;
    z.animSkip = 0;

    // arms: reaching while chasing, the scratch attack when winding up / bashing
    let over = 'zIdle', overT = (this.game.time + z.phase) % a.dur('zIdle'), overW = run ? 1 : 0;
    if (z.windup >= 0) { over = 'zAttack'; overT = Math.min(1, z.windup / 0.5) * a.dur('zAttack') * 0.55; overW = 1; z.attackT = 0; }
    else if (z.attackT < 0.5) { z.attackT += adt; over = 'zAttack'; overT = (0.55 + z.attackT * 0.9) * a.dur('zAttack') * 0.999; overW = 1; }
    if (z.staggerT > 0) { over = 'hitChest'; overT = 0.1; overW = 1; }
    a.overlay = damp(a.overlay, overW, 12, adt);
    a.part(over, 'upper', overT, 1);

    const moveW = clamp(spd / 0.5, 0, 1);
    a.body('zIdle', (this.game.time + z.phase) % a.dur('zIdle'), 1 - moveW);
    if (moveW > 0) a.body(clip, z.gait * a.dur(clip), moveW);
    a.update(adt, 10);
  }
}
