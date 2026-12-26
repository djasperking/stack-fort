/**
 * The soldiers of Lantern Ford. Three belong to the town hall from the first day; every barracks adds its own.
 * They walk the streets in peace, gather behind the marked wall at dusk, and go to meet whatever gets in.
 */
import * as THREE from 'three';
import { Crowd } from '../game/horde';
import { bake, clipNamed, kit, type Person as Cast } from '../game/kit';
import { clamp, dampAngle, mat, mergeByMaterial, part, pick, rand, rbox } from '../game/util';
import type { Vfx } from '../game/vfx';
import { V } from '../forest/models';
import { Dots, doorOf, lane, type Folk } from './folk';
import type { Mark } from './siege';
import { PIECES, WALL_X, WALL_Z } from './wall';
import { NEST } from './models';
import { riverX, troops, type Building, type Plan } from './plan';

export interface Foe extends Mark { st: string; look: number; piece: number }
export interface Soldier {
  base: Building;
  slot: number;
  pos: THREE.Vector3;
  path: THREE.Vector3[];
  yaw: number;
  phase: number;
  hp: number;
  /** seconds since they fell, or 0 */
  down: number;
  cool: number;
  aim: number;
  think: number;
  foe: Foe | null;
  walking: boolean;
  look: number;
  /** army soldiers in armour, and snipers who stay up on their tower */
  kind: 'plain' | 'army' | 'sniper';
}
interface Shot { from: THREE.Vector3; to: THREE.Vector3; t: number }

/** the hall's own squad, how much one of them can take, how far they shoot and how often */
export const SQUAD = 3;
const HP = 16, RANGE = 15, EVERY = 1.05, OUT = 45, FAR = 75, SLOW = 3.2;
const full = (s: Soldier) => (s.kind === 'army' ? HP * 2.2 : HP);
const M = new THREE.Matrix4(), HAND = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0), P = new THREE.Vector3(), GREY = new THREE.Color(0x6f7a62), KHAKI = new THREE.Color(0xc6cda2).multiplyScalar(1.4), LIT = new THREE.Color(0xc6cda2).multiplyScalar(3), GREEN = new THREE.Color(0x86986a).multiplyScalar(1.2), GREENLIT = new THREE.Color(0x9aae7c).multiplyScalar(2.6);
type Pose = 'idle' | 'walk' | 'attack';

export class Soldiers {
  list: Soldier[] = [];
  private crowds: (Crowd | null)[] = [];
  private grips: Record<Pose, THREE.Matrix4[]>[] = [];
  private rifles: THREE.InstancedMesh[] = [];
  private tracers: THREE.InstancedMesh;
  private flash: THREE.InstancedMesh;
  private shots: Shot[] = [];
  private dots: Dots;
  private time = 0;
  /** how many of the hall's squad, and after them the army, are out scouting */
  away = 0;
  near = (_: THREE.Vector3) => true;
  bang: () => void = () => undefined;
  strike: (o: Mark, hurt: number) => void = () => undefined;
  onFall: () => void = () => undefined;

  constructor(private scene: THREE.Scene, private plan: Plan, private folk: Folk, private vfx: Vfx) {
    this.dots = new Dots(scene, 70);
    for (const n of ['soldier', 'soldier2']) {
      const p = kit.people.get(n) ?? kit.people.get('archer');
      if (!p) {
        this.crowds.push(null);
        continue;
      }
      this.shoulder(p);
      const box = new THREE.Box3().setFromObject(p.gltf.scene, true), g = { ...p.gltf, animations: [...p.clips.values()] };
      const still: [string, number, boolean] = ['CarryIdle', 1, true];
      this.crowds.push(new Crowd(bake(g, { idle: ['CarryIdle', 10, true], walk: ['CarryWalk', 14, true], attack: ['Rifle', 8, true], run: still, death: still, climb: still, hit: still }, (box.max.y - box.min.y) * p.fit), 60, scene));
      this.grips.push({ idle: this.hold(p, 'CarryIdle', 10), walk: this.hold(p, 'CarryWalk', 14), attack: this.hold(p, 'Rifle', 8) });
    }
    // the rifle: its grip at the middle of everything, the barrel along +z
    const g = new THREE.Group(), steel = mat(0x26292c, 0.45, 0.5), stock = mat(0x4b4a38, 0.8);
    part(rbox(0.05, 0.085, 0.36, 0.012), steel, 0, 0.055, 0.06, g);
    part(rbox(0.045, 0.1, 0.24, 0.015), stock, 0, 0.03, -0.24, g);
    part(rbox(0.055, 0.065, 0.27, 0.015), stock, 0, 0.055, 0.36, g);
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6).rotateX(Math.PI / 2), steel, 0, 0.06, 0.62, g);
    part(rbox(0.03, 0.17, 0.065, 0.01), steel, 0, -0.06, 0.13, g).rotation.x = -0.25;
    part(rbox(0.035, 0.1, 0.045, 0.01), stock, 0, -0.02, 0, g);
    part(rbox(0.02, 0.05, 0.16, 0.006), steel, 0, 0.125, 0.06, g);
    mergeByMaterial(g);
    for (const c of g.children) this.rifles.push(this.many((c as THREE.Mesh).geometry, (c as THREE.Mesh).material as THREE.Material, 120));
    const hot = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.tracers = this.many(new THREE.BoxGeometry(0.035, 0.035, 1), hot, 60);
    this.flash = this.many(new THREE.OctahedronGeometry(0.17, 0).scale(1, 1, 1.9), hot, 60);
  }
  private many(g: THREE.BufferGeometry, m: THREE.Material, n: number) {
    const o = new THREE.InstancedMesh(g, m, n);
    o.count = 0;
    o.frustumCulled = false;
    this.scene.add(o);
    return o;
  }
  private bones(p: Cast) {
    const l: THREE.Object3D[] = [];
    p.gltf.scene.traverse((c) => (c as THREE.Bone).isBone && l.push(c));
    return { l, bone: (n: string) => l.find((c) => c.name.endsWith(n))! };
  }
  /** a rifle at the shoulder: both arms are bent by hand to where the hands have to be, with a kick at each shot */
  private shoulder(p: Cast) {
    const root = p.gltf.scene, { l, bone } = this.bones(p), idle = p.clips.get('CarryIdle') ?? p.clips.get('Idle');
    if (!idle || !bone('RightArm')) return;
    const mix = new THREE.AnimationMixer(root);
    mix.clipAction(idle).play();
    mix.setTime(0.01);
    root.updateMatrixWorld(true);
    const rest = l.map((b) => b.quaternion.clone()), at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()), q = new THREE.Quaternion(), w = new THREE.Quaternion();
    const point = (o: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3) => {
      root.updateMatrixWorld(true);
      const a = at(o);
      q.setFromUnitVectors(at(child).sub(a).normalize(), to.clone().sub(a).normalize());
      o.getWorldQuaternion(w).premultiply(q);
      o.parent!.getWorldQuaternion(q);
      o.quaternion.copy(q.invert().multiply(w));
      root.updateMatrixWorld(true);
    };
    const reach = (S: string, to: THREE.Vector3, elbow: THREE.Vector3) => {
      const u = bone(S + 'Arm'), f = bone(S + 'ForeArm'), h = bone(S + 'Hand'), a = at(u), m = at(f), A = a.distanceTo(m), B = m.distanceTo(at(h)), d = to.clone().sub(a), D = Math.min(d.length(), (A + B) * 0.985);
      d.normalize();
      const along = (A * A - B * B + D * D) / (2 * D), off = Math.sqrt(Math.max(0, A * A - along * along)), side = elbow.clone().addScaledVector(d, -elbow.dot(d)).normalize();
      point(u, f, a.clone().addScaledVector(d, along).addScaledVector(side, off));
      point(f, h, to);
    };
    const N = 8, times: number[] = [], turns: number[][] = l.map(() => []);
    for (let s = 0; s <= N; s++) {
      const kick = s === 1 ? 0.05 : s === 2 ? 0.025 : 0;
      l.forEach((o, i) => o.quaternion.copy(rest[i]));
      root.updateMatrixWorld(true);
      const r = at(bone('RightArm')), k = 1 / p.fit;
      reach('Right', r.clone().add(V(0.09 * k, (0.24 - kick) * k, 0.0)), V(-0.7, -0.1, -1));
      reach('Left', r.clone().add(V(0.13 * k, (0.56 - kick) * k, 0.03 * k)), V(0.5, 0, -1));
      times.push(s / N);
      l.forEach((o, i) => turns[i].push(...o.quaternion.toArray()));
    }
    l.forEach((o, i) => o.quaternion.copy(rest[i]));
    mix.stopAllAction();
    mix.uncacheRoot(root);
    p.clips.set('Rifle', new THREE.AnimationClip('Rifle', 1, l.map((o, i) => new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, turns[i]))));
  }
  /** where the rifle lies in both hands, for each frame of a move */
  private hold(p: Cast, name: string, n: number) {
    const root = p.gltf.scene, { bone } = this.bones(p), clip = clipNamed({ ...p.gltf, animations: [...p.clips.values()] }, name), out: THREE.Matrix4[] = [];
    if (!clip) return out;
    const mix = new THREE.AnimationMixer(root), act = mix.clipAction(clip), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let s = 0; s < n; s++) {
      act.reset().play();
      mix.setTime((s / n) * clip.duration);
      root.updateMatrixWorld(true);
      bone('RightHand').getWorldPosition(a).multiplyScalar(p.fit);
      bone('LeftHand').getWorldPosition(b).multiplyScalar(p.fit);
      const f = b.clone().sub(a).normalize(), x = UP.clone().cross(f).normalize(), y = f.clone().cross(x);
      out.push(new THREE.Matrix4().makeBasis(x, y, f).setPosition(a.addScaledVector(f, 0.06).addScaledVector(name === 'Rifle' ? UP : f, 0.03)));
    }
    mix.stopAllAction();
    mix.uncacheRoot(root);
    return out;
  }

  /** soldiers who can fight now */
  get fit() {
    return this.list.filter((s) => !s.down).length;
  }
  /** as many as the hall and the barracks have */
  private muster() {
    const want = new Map<Building, number>();
    for (const b of this.plan.list) if (b.kind === 'hall') want.set(b, Math.max(0, SQUAD - this.away));
    else if (troops(b.kind) && b.linked) want.set(b, this.plan.staff.get(b) ?? 0);
    let gone = this.away - SQUAD;
    for (const [b, n] of want) if (gone > 0 && b.kind === 'base') {
      want.set(b, Math.max(0, n - gone));
      gone -= n;
    }
    this.list = this.list.filter((s) => s.slot < (want.get(s.base) ?? 0));
    for (const [b, n] of want)
      for (let i = 0; i < n; i++)
        if (!this.list.some((s) => s.base === b && s.slot === i)) this.list.push({ base: b, slot: i, pos: b.kind === 'nest' ? this.plan.middle(b).add(V(i ? 0.6 : -0.6, i ? -0.5 : 0.5)).setY(NEST) : doorOf(this.plan, b).add(V(rand(-1.5, 1.5), rand(-1, 1))), kind: b.kind === 'nest' ? 'sniper' : b.kind === 'base' ? 'army' : 'plain', path: [], yaw: rand(0, 6), phase: Math.random(), hp: b.kind === 'base' ? HP * 2.2 : HP, down: 0, cool: rand(0, 1), aim: 0, think: rand(0, 3), foe: null, walking: false, look: (i + b.k) % 3 === 1 ? 1 : 0 });
  }
  /** the soldier nearest a spot, on this side of the river, for the dead to go at */
  at(x: number, z: number, far: number) {
    const bank = Math.sign(x - riverX(z));
    let best: Soldier | null = null, d = far;
    for (const s of this.list) {
      const e = Math.hypot(s.pos.x - x, s.pos.z - z);
      if (!s.down && s.kind !== 'sniper' && e < d && Math.sign(s.pos.x - riverX(s.pos.z)) === bank) {
        d = e;
        best = s;
      }
    }
    return best;
  }
  hit(s: Soldier, n: number) {
    if (s.down || s.kind === 'sniper' || (s.hp -= n) > 0) return;
    s.down = 0.001;
    s.foe = null;
    s.path = [];
    if (this.near(s.pos)) this.vfx.blood(V(s.pos.x, s.pos.z, 1), 6, 1);
    this.onFall();
  }
  private head(s: Soldier, to: THREE.Vector3) {
    const same = Math.sign(s.pos.x - riverX(s.pos.z)) === Math.sign(to.x - riverX(to.z));
    // already on the way there
    const end = s.path[s.path.length - 1];
    if (end && end.distanceTo(to) < 6) return;
    s.path = same && s.pos.distanceTo(to) < 24 ? [to] : this.folk.way(s.pos, to);
    // no walking back to the last corner first
    while (s.path.length > 1 && s.pos.distanceTo(s.path[1]) < s.path[0].distanceTo(s.path[1]) + 1.5) s.path.shift();
  }

  update(dt: number, foes: Foe[], spots: number[], dusk: boolean) {
    this.time += dt;
    this.muster();
    for (const s of [...this.shots]) if ((s.t += dt) > 0.1) this.shots.splice(this.shots.indexOf(s), 1);
    for (const s of this.list) {
      if (s.down) {
        // carried off and patched up
        if ((s.down += dt) > OUT) {
          s.down = 0;
          s.hp = full(s);
          s.pos.copy(doorOf(this.plan, s.base));
        }
        continue;
      }
      if (!foes.length) s.hp = Math.min(full(s), s.hp + dt * 0.4);
      s.aim -= dt;
      s.cool -= dt;
      s.walking = false;
      if (s.foe && (s.foe.down || s.foe.st === 'flee' || !foes.includes(s.foe))) s.foe = null;
      if (s.kind === 'sniper') {
        this.snipe(s, foes, dt);
        continue;
      }
      if ((s.think -= dt) <= 0) {
        s.think = foes.length ? rand(0.5, 0.9) : rand(5, 12);
        this.choose(s, foes, spots, dusk);
      }
      const f = s.foe, d = f ? Math.hypot(f.x - s.pos.x, f.z - s.pos.z) : 1e9;
      if (f && d < RANGE) {
        s.path = [];
        s.yaw = dampAngle(s.yaw, Math.atan2(f.x - s.pos.x, f.z - s.pos.z), 10, dt);
        s.aim = 0.4;
        // give ground when they come too close
        if (d < 4 && f.st !== 'bash') {
          const x = s.pos.x - ((f.x - s.pos.x) / d) * dt * 0.9, z = s.pos.z - ((f.z - s.pos.z) / d) * dt * 0.9;
          if (Math.abs(x) < WALL_X - 1.5 && Math.abs(z) < WALL_Z - 1.5) s.pos.set(x, 0, z);
        }
        if (s.cool <= 0) this.shoot(s, f);
        continue;
      }
      const to = s.path[0];
      if (!to) continue;
      const v = foes.length || dusk ? 3.4 : 1.3, dx = to.x - s.pos.x, dz = to.z - s.pos.z, len = Math.hypot(dx, dz);
      s.walking = true;
      s.phase += dt * (v > 2 ? 1.45 : 0.75);
      if (len <= v * dt + 0.05) {
        s.pos.set(to.x, 0, to.z);
        s.path.shift();
      } else {
        s.pos.x += (dx / len) * v * dt;
        s.pos.z += (dz / len) * v * dt;
        s.yaw = dampAngle(s.yaw, Math.atan2(dx, dz), 9, dt);
      }
    }
  }
  /** up on the tower: the biggest thing in sight, then the nearest */
  private snipe(s: Soldier, foes: Foe[], dt: number) {
    if ((s.think -= dt) <= 0) {
      s.think = rand(0.3, 0.6);
      let low = 1e9;
      s.foe = null;
      for (const f of foes) {
        const d = Math.hypot(f.x - s.pos.x, f.z - s.pos.z);
        if (f.down || f.st === 'flee' || d > FAR) continue;
        const e = d - Math.min(f.hp, 300) * 0.8 + this.list.filter((o) => o !== s && o.kind === 'sniper' && o.foe === f && f.hp < 10).length * 60;
        if (e < low) {
          low = e;
          s.foe = f;
        }
      }
    }
    const f = s.foe;
    if (!f) {
      s.yaw += Math.sin(this.time * 0.3 + s.slot * 2) * dt * 0.25;
      return;
    }
    s.yaw = dampAngle(s.yaw, Math.atan2(f.x - s.pos.x, f.z - s.pos.z), 7, dt);
    s.aim = 0.4;
    if (s.cool <= 0) this.shoot(s, f);
  }
  private choose(s: Soldier, foes: Foe[], spots: number[], dusk: boolean) {
    let best: Foe | null = null, low = 1e9;
    for (const f of foes) {
      if (f.down || f.st === 'flee') continue;
      const p = PIECES[f.piece], out = p.nx ? (f.x - p.x) * p.nx : (f.z - p.z) * p.nz, inn = f.st === 'in' || f.st === 'smash';
      if (!inn && out > 13) continue;
      const e = Math.hypot(f.x - s.pos.x, f.z - s.pos.z) - (inn ? 50 : 0) + this.list.filter((o) => o !== s && o.foe === f).length * (f.look > 1 || f.hp > 30 ? 1 : 5);
      if (e < low) {
        low = e;
        best = f;
      }
    }
    s.foe = best;
    const behind = (i: number, back: number) => {
      const p = PIECES[i], o = (((s.slot * 5 + s.base.k) % 9) - 4) * 1.1;
      return V(p.x - p.nx * back + (p.nx ? 0 : o), p.z - p.nz * back + (p.nz ? 0 : o));
    };
    if (best) {
      const inn = best.st === 'in' || best.st === 'smash';
      if (Math.hypot(best.x - s.pos.x, best.z - s.pos.z) > RANGE - 1) this.head(s, inn ? V(best.x + rand(-2, 2), best.z + rand(-2, 2)) : behind(best.piece, 6));
      return;
    }
    if (spots.length && dusk) {
      const to = behind(spots[(s.slot + s.base.k) % spots.length], 7);
      if (to.distanceTo(s.pos) > 2) this.head(s, to);
      else s.yaw = Math.atan2(PIECES[spots[(s.slot + s.base.k) % spots.length]].nx, PIECES[spots[(s.slot + s.base.k) % spots.length]].nz);
      return;
    }
    if (s.path.length || Math.random() < 0.25) return;
    // a walk through the streets, not too far from where they are
    const roads: number[] = [];
    this.plan.joined.forEach((r, k) => r && roads.push(k));
    if (!roads.length) return;
    const from = this.folk.nearRoad(s.pos), way = this.plan.path(from, pick(roads)).slice(0, 14);
    if (way.length > 1) s.path = lane(way, 1.9);
  }
  private shoot(s: Soldier, f: Foe) {
    s.cool = ((s.kind === 'sniper' ? SLOW : EVERY) / this.plan.fx.shots) * rand(0.9, 1.15);
    const big = f.look > 1 || f.hp > 30, from = V(s.pos.x + Math.sin(s.yaw) * 1, s.pos.z + Math.cos(s.yaw) * 1, s.pos.y + 1.42), to = V(f.x + rand(-0.12, 0.12), f.z + rand(-0.12, 0.12), big ? 2 : 1.25);
    this.shots.push({ from, to, t: 0 });
    if (this.near(s.pos)) this.bang();
    this.strike(f, s.kind === 'sniper' ? (s.base.level ? 11 : 7) : (s.kind === 'army' ? 2 : 1) + (s.base.level ? 1 : 0));
  }

  shade(on: boolean) {
    this.dots.far = !on;
    for (const c of this.crowds) if (c) c.mesh.castShadow = on;
  }
  draw(sees: (p: THREE.Vector3, r: number) => boolean, dark = false) {
    let guns = 0, lines = 0;
    for (const s of this.list) {
      if (s.down > 14 || !sees(s.pos, 2)) continue;
      Q.setFromAxisAngle(UP, s.yaw);
      P.copy(s.pos);
      if (s.down) {
        // knocked flat on their back
        Q.multiply(Q2.setFromAxisAngle(SIDE, -Math.PI / 2 * clamp(s.down * 2.2, 0, 1)));
        P.y = 0.18;
      }
      M.compose(P, Q, ONE);
      if (this.dots.far) {
        this.dots.add(M, GREY);
        continue;
      }
      const pose: Pose = s.down ? 'idle' : s.aim > 0 ? 'attack' : s.walking ? 'walk' : 'idle', u = pose === 'attack' ? clamp(1 - s.cool / (s.kind === 'sniper' ? SLOW : EVERY), 0, 0.99) : pose === 'walk' ? s.phase : this.time * 0.2 + s.slot * 0.3;
      this.crowds[s.look]?.add(pose, u, M, s.kind === 'plain' ? (dark ? LIT : KHAKI) : dark ? GREENLIT : GREEN);
      const g = this.grips[s.look]?.[pose];
      if (g?.length && guns < 120) {
        HAND.multiplyMatrices(M, g[Math.floor((((u % 1) + 1) % 1) * g.length)]);
        for (const r of this.rifles) r.setMatrixAt(guns, HAND);
        guns++;
      }
    }
    for (const s of this.shots) {
      if (lines >= 60) break;
      const d = P.copy(s.to).sub(s.from), len = d.length(), k = s.t / 0.1;
      Q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
      this.tracers.setMatrixAt(lines, M.compose(s.from.clone().addScaledVector(d, len * (0.3 + k * 0.5)), Q, new THREE.Vector3(1, 1, Math.min(5, len * 0.5))));
      this.flash.setMatrixAt(lines++, M.compose(s.from, Q, new THREE.Vector3(1, 1, 1).multiplyScalar(Math.max(0.01, 1.3 - k * 1.3))));
    }
    for (const r of this.rifles) r.count = guns;
    this.tracers.count = this.flash.count = lines;
    for (const o of [...this.rifles, this.tracers, this.flash]) o.instanceMatrix.needsUpdate = true;
    for (const c of this.crowds) c?.flush();
    this.dots.flush();
  }
}
