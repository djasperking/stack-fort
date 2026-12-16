import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Game } from '../Game';
import type { Vehicle } from './VehicleSystem';
import { clamp, damp, dampAngle } from '../core/math';

export type AnimalKind = 'deer' | 'stag' | 'fox' | 'wolf' | 'cow';

interface Spec {
  /** Height of the model's top (antlers / ears) in metres. */
  height: number;
  hp: number;
  walk: number; run: number;
  /** Hit sphere: radius and height of its centre. */
  r: number; cy: number;
  /** Distance at which it notices you. */
  wary: number;
  meat: number; hide: number;
  clips: { idle: string; idle2: string; eat: string; walk: string; run: string; death: string; attack: string; hit: string };
}

const DEER_CLIPS = { idle: 'Idle', idle2: 'Idle_Headlow', eat: 'Eating', walk: 'Walk', run: 'Gallop', death: 'Death', attack: 'Attack_Headbutt', hit: 'Idle_HitReact_Left' };
const CANID_CLIPS = { idle: 'Idle', idle2: 'Idle_2', eat: 'Eating', walk: 'Walk', run: 'Gallop', death: 'Death', attack: 'Attack', hit: 'Idle_HitReact_Left' };
const SPECS: Record<AnimalKind, Spec> = {
  deer: { height: 1.45, hp: 55, walk: 1.2, run: 9, r: 0.55, cy: 0.95, wary: 20, meat: 3, hide: 2, clips: DEER_CLIPS },
  stag: { height: 2.0, hp: 85, walk: 1.3, run: 9.5, r: 0.65, cy: 1.05, wary: 24, meat: 4, hide: 2, clips: DEER_CLIPS },
  cow: { height: 1.55, hp: 120, walk: 0.9, run: 4.5, r: 0.8, cy: 0.9, wary: 4, meat: 5, hide: 3, clips: DEER_CLIPS },
  fox: { height: 0.55, hp: 25, walk: 1.4, run: 8, r: 0.32, cy: 0.3, wary: 14, meat: 1, hide: 1, clips: CANID_CLIPS },
  wolf: { height: 0.95, hp: 70, walk: 1.5, run: 7.2, r: 0.45, cy: 0.55, wary: 30, meat: 2, hide: 2, clips: CANID_CLIPS },
};

type AState = 'idle' | 'graze' | 'wander' | 'flee' | 'hunt' | 'attack' | 'dead';

class Animal {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions = new Map<string, THREE.AnimationAction>();
  current: THREE.AnimationAction | null = null;
  pos = new THREE.Vector3();
  yaw = Math.random() * Math.PI * 2;
  speed = 0;
  state: AState = 'idle';
  stateT = Math.random() * 4;
  target = new THREE.Vector3();
  hp: number;
  attackCd = 0;
  hitT = 9;
  deadT = 0;
  butchered = false;
  home = new THREE.Vector3();
  pack: Animal[] = [];
  readonly spec: Spec;

  constructor(readonly kind: AnimalKind, src: THREE.Object3D, clips: THREE.AnimationClip[], scale: number) {
    this.spec = SPECS[kind];
    this.hp = this.spec.hp;
    this.root = SkeletonUtils.clone(src);
    this.root.scale.setScalar(scale);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
        // fur reads as soft and matte, with a slightly varied coat per animal
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.roughness = 0.95; mat.metalness = 0;
        if (!/eye|nose|hoove|horn/i.test(mat.name)) mat.color.offsetHSL((Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.06);
        m.material = mat;
      }
    });
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const c of clips) if (!c.name.includes('|')) this.actions.set(c.name, this.mixer.clipAction(c));
    this.play(this.spec.clips.idle, 0);
  }

  get alive() { return this.state !== 'dead'; }

  play(name: string, fade = 0.3, once = false, timeScale = 1) {
    const a = this.actions.get(name);
    if (!a) return;
    a.timeScale = timeScale;
    if (this.current === a) return;
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.play();
    if (this.current) a.crossFadeFrom(this.current, fade, false);
    this.current = a;
  }
}

/** Wildlife: herds of deer, foxes, farm cows, and wolf packs that hunt at night. You can hunt them all for meat and hide. */
export class AnimalSystem {
  readonly list: Animal[] = [];
  near: Animal | null = null;
  private src = new Map<AnimalKind, { scene: THREE.Object3D; clips: THREE.AnimationClip[]; scale: number }>();
  private ready = false;
  private tmp = new THREE.Vector3();

  constructor(private game: Game) {
    game.events.on('vehicle:hit', (v: Vehicle, sp: number) => this.runOver(v, sp));
    this.load();
  }

  private async load() {
    const gl = new GLTFLoader();
    const kinds: AnimalKind[] = ['deer', 'stag', 'fox', 'wolf', 'cow'];
    try {
      await Promise.all(kinds.map(async (k) => {
        const g = await gl.loadAsync(`/assets/animals/${k}.glb`);
        g.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g.scene);
        const h = Math.max(1e-4, box.max.y - box.min.y);
        this.src.set(k, { scene: g.scene, clips: g.animations, scale: SPECS[k].height / h });
      }));
    } catch (e) { console.warn('Animals failed to load', e); return; }
    this.ready = true;
    this.populate();
  }

  private spawn(kind: AnimalKind, at: THREE.Vector3): Animal | null {
    const s = this.src.get(kind);
    if (!s) return null;
    const a = new Animal(kind, s.scene, s.clips, s.scale);
    a.pos.copy(at); a.home.copy(at); a.target.copy(at);
    a.root.position.copy(at);
    this.game.scene.add(a.root);
    this.list.push(a);
    return a;
  }

  /** A free spot out in the countryside, away from the town centre. */
  private wildPoint(minR: number, around?: THREE.Vector3, spread = 0): THREE.Vector3 | null {
    const w = this.game.world;
    for (let i = 0; i < 80; i++) {
      let x: number, z: number;
      if (around) { const a = Math.random() * Math.PI * 2, r = Math.random() * spread; x = around.x + Math.cos(a) * r; z = around.z + Math.sin(a) * r; }
      else { x = (Math.random() - 0.5) * 300; z = (Math.random() - 0.5) * 300; if (Math.hypot(x, z) < minR) continue; }
      if (Math.abs(x) > 152 || Math.abs(z) > 152) continue;
      if (!w.nav.isFree(x, z) || w.insideBuilding(x, z, 2)) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return null;
  }

  private populate() {
    const herd = (kind: AnimalKind, n: number, minR: number, spread: number) => {
      const c = this.wildPoint(minR);
      if (!c) return [];
      const out: Animal[] = [];
      for (let i = 0; i < n; i++) { const p = this.wildPoint(0, c, spread); if (p) { const a = this.spawn(kind, p); if (a) out.push(a); } }
      for (const a of out) a.pack = out;
      return out;
    };
    for (let i = 0; i < 3; i++) herd('deer', 3 + (i % 2), 90, 8);
    for (let i = 0; i < 2; i++) herd('stag', 1, 95, 0);
    for (let i = 0; i < 4; i++) herd('fox', 1, 70, 0);
    for (let i = 0; i < 2; i++) herd('wolf', 3, 110, 5);
    // the Millers' cows, still grazing by the barn
    const barn = new THREE.Vector3(-112, 0, 134);
    for (let i = 0; i < 5; i++) { const p = this.wildPoint(0, barn, 10); if (p) this.spawn('cow', p); }
  }

  // ---------- combat hooks ----------
  /** Melee: hit animals in the swing arc. */
  melee(p: THREE.Vector3, fwdX: number, fwdZ: number, range: number, halfArc: number, dmg: number): boolean {
    let any = false;
    for (const a of this.list) {
      if (!a.alive) continue;
      const dx = a.pos.x - p.x, dz = a.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > range + a.spec.r) continue;
      const ang = Math.acos(clamp((dx * fwdX + dz * fwdZ) / Math.max(d, 1e-3), -1, 1));
      if (ang > halfArc && d > 0.9) continue;
      this.damage(a, dmg, new THREE.Vector3(dx, 0, dz).normalize());
      any = true;
    }
    return any;
  }

  /** Bullets: the nearest animal along the ray (sphere test). */
  raycast(o: THREE.Vector3, dir: THREE.Vector3, maxDist: number): { animal: Animal; dist: number; point: THREE.Vector3 } | null {
    let best: { animal: Animal; dist: number; point: THREE.Vector3 } | null = null;
    for (const a of this.list) {
      if (!a.alive) continue;
      const c = this.tmp.set(a.pos.x, a.pos.y + a.spec.cy, a.pos.z);
      const t = c.clone().sub(o).dot(dir);
      if (t < 0 || t > maxDist) continue;
      const closest = o.clone().addScaledVector(dir, t);
      if (closest.distanceTo(c) > a.spec.r + 0.1) continue;
      if (!best || t < best.dist) best = { animal: a, dist: t, point: closest };
    }
    return best;
  }

  damage(a: Animal, dmg: number, dir: THREE.Vector3) {
    if (!a.alive) return;
    const g = this.game;
    a.hp -= dmg;
    a.hitT = 0;
    g.effects.blood(new THREE.Vector3(a.pos.x, a.pos.y + a.spec.cy, a.pos.z), dir, 6);
    if (a.hp <= 0) {
      a.state = 'dead'; a.deadT = 0; a.speed = 0;
      a.play(a.spec.clips.death, 0.15, true);
      g.events.emit('animal:killed', a.kind);
      return;
    }
    // wolves fight back; everything else bolts (the whole herd with it)
    if (a.kind === 'wolf') { for (const m of a.pack.length ? a.pack : [a]) if (m.alive) m.state = 'hunt'; }
    else for (const m of a.pack.length ? a.pack : [a]) if (m.alive) this.flee(m, g.player.pos);
  }

  private runOver(v: Vehicle, sp: number) {
    const f = v.fwd;
    for (const a of this.list) {
      if (!a.alive) continue;
      for (const [off, r] of v.spec.circles) {
        const cx = v.pos.x + f.x * off, cz = v.pos.z + f.z * off;
        if (Math.hypot(a.pos.x - cx, a.pos.z - cz) < r + a.spec.r) { this.damage(a, sp * 10, new THREE.Vector3(a.pos.x - cx, 0, a.pos.z - cz).normalize()); break; }
      }
    }
  }

  private flee(a: Animal, from: THREE.Vector3) {
    if (a.kind === 'cow') { // cows just amble off a few metres
      a.state = 'wander'; a.stateT = 4;
      const dx = a.pos.x - from.x, dz = a.pos.z - from.z, l = Math.hypot(dx, dz) || 1;
      a.target.set(a.pos.x + (dx / l) * 6, 0, a.pos.z + (dz / l) * 6);
      return;
    }
    a.state = 'flee'; a.stateT = 6 + Math.random() * 3;
    const dx = a.pos.x - from.x, dz = a.pos.z - from.z, l = Math.hypot(dx, dz) || 1;
    a.target.set(clamp(a.pos.x + (dx / l) * 45, -150, 150), 0, clamp(a.pos.z + (dz / l) * 45, -150, 150));
  }

  // ---------- update ----------
  update(dt: number) {
    if (!this.ready) return;
    const g = this.game;
    const p = g.player.pos;
    this.near = null;
    let nearD = 2.6;
    const night = g.day.isNight;
    for (const a of this.list) {
      const d = Math.hypot(a.pos.x - p.x, a.pos.z - p.z);
      a.root.visible = d < 120 && !(a.butchered && a.deadT > 3);
      if (!a.root.visible) continue;
      if (!a.alive) {
        a.deadT += dt;
        if (a.butchered) { a.root.position.y = -Math.min(1, a.deadT * 0.3); if (a.deadT > 3) a.root.visible = false; }
        else if (d < nearD && !g.vehicles.driving) { nearD = d; this.near = a; }
        a.mixer.update(dt);
        continue;
      }
      this.think(a, dt, d, night);
      this.move(a, dt);
      if (d < 90) a.mixer.update(dt);
      a.root.position.copy(a.pos);
      a.root.rotation.y = a.yaw;
    }
    if (this.near && g.input.pressed('KeyE') && !g.loot.target && !g.vehicles.near) this.butcher(this.near);
  }

  private think(a: Animal, dt: number, d: number, night: boolean) {
    const g = this.game, p = g.player.pos, s = a.spec, c = s.clips;
    a.stateT -= dt;
    a.hitT += dt;
    a.attackCd -= dt;
    const loud = g.player.noise > 6 || g.player.sprinting || !!g.vehicles.driving;
    const alert = d < (loud ? s.wary * 1.6 : s.wary) && !g.health.dead;

    if (a.kind === 'wolf') {
      // wolves stalk you at night, or when you wander into their territory
      if (a.state !== 'hunt' && !g.health.dead && !g.vehicles.driving && ((night && d < 45) || d < 16)) for (const m of a.pack.length ? a.pack : [a]) if (m.alive) m.state = 'hunt';
      if (a.state === 'hunt') {
        if (g.health.dead || g.vehicles.driving || d > 70) { a.state = 'wander'; a.stateT = 2; return; }
        if (a.hp < s.hp * 0.3) { this.flee(a, p); return; }
        a.target.copy(p);
        if (d < 1.7) {
          a.speed = 0;
          a.yaw = dampAngle(a.yaw, Math.atan2(p.x - a.pos.x, p.z - a.pos.z), 10, dt);
          if (a.attackCd <= 0) {
            a.attackCd = 1.4;
            a.play(c.attack, 0.1, true);
            setTimeout(() => {
              if (!a.alive || g.health.dead) return;
              if (Math.hypot(a.pos.x - g.player.pos.x, a.pos.z - g.player.pos.z) < 2.1) { g.health.damage(7 + Math.random() * 5); g.player.hurt(); }
            }, 350);
          } else if (a.attackCd < 0.8) a.play(c.idle, 0.2);
        } else {
          a.speed = damp(a.speed, d < 8 ? s.run * 0.85 : s.run, 3, dt);
          a.play(c.run, 0.2, false, a.speed / 6);
        }
        return;
      }
    } else if (alert && a.state !== 'flee' && a.kind !== 'cow') {
      for (const m of a.pack.length ? a.pack : [a]) if (m.alive && m.state !== 'flee') this.flee(m, p);
    }

    switch (a.state) {
      case 'flee':
        a.speed = damp(a.speed, s.run, 2.5, dt);
        a.play(c.run, 0.2, false, a.speed / 6.5);
        if (a.stateT <= 0 || Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z) < 2) { a.state = 'idle'; a.stateT = 2 + Math.random() * 3; }
        break;
      case 'wander':
        a.speed = damp(a.speed, s.walk, 3, dt);
        a.play(c.walk, 0.3, false, a.speed / s.walk);
        if (a.stateT <= 0 || Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z) < 0.8) { a.state = Math.random() < 0.6 ? 'graze' : 'idle'; a.stateT = 4 + Math.random() * 8; }
        break;
      case 'graze':
        a.speed = damp(a.speed, 0, 5, dt);
        a.play(c.eat, 0.4);
        if (a.stateT <= 0) this.pickWander(a);
        break;
      default:
        a.speed = damp(a.speed, 0, 5, dt);
        a.play(Math.sin(a.home.x + g.time * 0.1) > 0.3 ? c.idle2 : c.idle, 0.4);
        if (a.stateT <= 0) this.pickWander(a);
    }
  }

  private pickWander(a: Animal) {
    const w = this.game.world;
    const range = a.kind === 'cow' ? 10 : 18;
    for (let i = 0; i < 10; i++) {
      const x = a.home.x + (Math.random() - 0.5) * range * 2, z = a.home.z + (Math.random() - 0.5) * range * 2;
      if (w.nav.isFree(x, z)) { a.target.set(x, 0, z); break; }
    }
    a.state = 'wander'; a.stateT = 12;
  }

  private move(a: Animal, dt: number) {
    if (a.speed < 0.02) return;
    const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z;
    if (Math.hypot(dx, dz) > 0.2) a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), a.speed > 4 ? 5 : 3, dt);
    const px = a.pos.x, pz = a.pos.z;
    a.pos.x += Math.sin(a.yaw) * a.speed * dt;
    a.pos.z += Math.cos(a.yaw) * a.speed * dt;
    this.game.world.col.resolve(a.pos, a.spec.r * 0.8, 1.2, 0.3);
    this.game.vehicles.pushOut(a.pos, a.spec.r * 0.8);
    a.pos.x = clamp(a.pos.x, -155, 155); a.pos.z = clamp(a.pos.z, -155, 155);
    // ran into something: pick a new way
    const moved = Math.hypot(a.pos.x - px, a.pos.z - pz);
    if (moved < a.speed * dt * 0.3 && a.state !== 'hunt') { a.yaw += Math.PI * (0.5 + Math.random() * 0.5); a.target.set(a.pos.x + Math.sin(a.yaw) * 15, 0, a.pos.z + Math.cos(a.yaw) * 15); }
  }

  private butcher(a: Animal) {
    const g = this.game;
    a.butchered = true; a.deadT = 0;
    const meat = g.inv.add('raw_meat', a.spec.meat);
    const hide = g.inv.add('cloth', a.spec.hide);
    g.onPickedUp('raw_meat', a.spec.meat);
    if (hide) g.ui.feed('cloth', a.spec.hide);
    if (!meat) g.ui.toast('Too heavy to carry the meat.', '#ff8a65');
    g.sound.rummage();
    g.events.emit('animal:butchered', a.kind);
  }

  prompt(): string | null {
    const a = this.near;
    if (!a) return null;
    const name = a.kind === 'stag' ? 'stag' : a.kind;
    return `[E] Butcher ${name} <span class="dim">(meat and hide)</span>`;
  }
}
