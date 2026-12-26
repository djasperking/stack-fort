/**
 * The dead come for Lantern Ford. A raid is known about from the morning: it makes for the stretch of wall
 * nearest somebody's home. Guards at their posts shoot from dusk till dawn; a stretch that is beaten down lets
 * the dead in, to wreck whatever stands closest, and then it is up to the soldiers (soldiers.ts). At any hour of
 * the day or night a giant may come, with a few of the dead at its heels. By day the menders put it all right again, with the town's planks.
 */
import * as THREE from 'three';
import { Crowd } from '../game/horde';
import { clipNamed, kit, type Person as Cast } from '../game/kit';
import { clamp, dampAngle, mat, mergeByMaterial, part, pick, rand } from '../game/util';
import type { Vfx } from '../game/vfx';
import { Tag, V, wood } from '../forest/models';
import { DEAD, Dots, type Folk, type Job, type Outside } from './folk';
import type { Land } from './land';
import { Soldiers } from './soldiers';
import { LEVELS, PIECES, WALL_X, WALL_Z, pieceAt } from './wall';
import { CELL, DAY, GATE_X, SPEC, armed, cellAt, riverX, wet, type Building, type Plan } from './plan';

/** anything an arrow can be loosed at */
export interface Mark { x: number; z: number; hp: number; coming: number; down: number }
interface Raider extends Mark {
  yaw: number;
  /** 0 and 1 the common dead, 2 a brute, 3 the great one */
  look: number;
  speed: number;
  hits: number;
  phase: number;
  st: 'come' | 'bash' | 'in' | 'smash' | 'flee';
  piece: number;
  /** still striking at a soldier */
  fists: number;
  off: number;
  deep: number;
  prey: Building | null;
  size: number;
  giant: Giant | null;
  full: number;
}
/** the great ones, who come when they please */
export interface Giant { name: string; look: number; size: number; hp: number; speed: number; hits: number }
export const GIANTS: Giant[] = [
  { name: 'The Butcher', look: 2, size: 2.1, hp: 1, speed: 1.2, hits: 13 },
  { name: 'The Pale King', look: 3, size: 2, hp: 1.15, speed: 1.3, hits: 15 },
  { name: 'Mother Bones', look: 1, size: 1.95, hp: 0.75, speed: 1.75, hits: 10 },
  { name: 'The Constable', look: 0, size: 2.25, hp: 1.3, speed: 1.05, hits: 17 },
];
/** and the one that is taller than the houses: it walks through the wall and the river, and leaves very little standing */
export const TALL: Giant = { name: 'The Leveller', look: 3, size: 5.4, hp: 1, speed: 3.6, hits: 0 };
/** the share of a town that it cannot get at, and how badly it leaves the rest (past 100 there is only a heap) */
const SPARED = 0.18, HEAP = 120;
interface Arrow { from: THREE.Vector3; to: Mark; t: number; time: number; hurt: number; last: THREE.Vector3 }
interface Guard { cool: number; yaw: number; busy: number }
interface Damage { pos: THREE.Vector3; yaw: number; piece: number; b: Building | null }
export interface SavedSiege { hp?: number[][]; lvl?: number; next?: number; rank?: number; held?: number; spots?: number[]; long?: number; boss?: number; slain?: number; tall?: number[] }

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), P0 = new THREE.Vector3(), AHEAD = new THREE.Vector3(0, 0, 1), HAND = new THREE.Matrix4(), WHITE = new THREE.Color(1, 1, 1), GREEN = new THREE.Color(0x4f6a48), PALE = new THREE.Color(2.3, 2.2, 1.9), ASH = new THREE.Color(1.25, 0.95, 0.85);
/** where the guards stand on top of their post */
export const DECK = 3.5;
const STAND = [[-0.85, 0.8], [0.85, 0.8], [0, -0.85]];
/** seconds between one guard's arrows; how much a mender puts right in a day; how much one plank mends */
const LOOSE = 2.1, MEND = 100, PER_PLANK = 9;
const MOST = matchMedia('(pointer: coarse)').matches ? 60 : 110;

export class Siege {
  level = 0;
  /** the day whose night the next raid falls on, or -1 while they have not found the town */
  next = -1;
  /** how hard they come: up each time the wall holds, down when it does not */
  rank = 0;
  held = 0;
  /** the last great night, when everything sees the Lantern: 0 not yet, 1 they are coming, 2 it is over */
  long = 0;
  /** the stretches they will make for */
  spots: number[] = [];
  active = false;
  /** when the next giant comes, or -1; how many have been brought down; and the one that is here */
  boss = -1;
  slain = 0;
  giant: Raider | null = null;
  men: Soldiers;
  /** when the Leveller is due, or -1; what is left of its strength; how often it has come, and been killed */
  tall = -1;
  private might = 1;
  visits = 0;
  felled = 0;
  /** until then the whole town lends a hand with the ruins, and nobody leaves */
  ruin = 0;
  private clock = 0;
  private spare = new Set<Building>();
  private blow = 60;
  /** the heavy footfalls and the blows, for the ground to shake */
  onStomp: (power: number, x: number, z: number) => void = () => undefined;
  onTall: (what: 'soon' | 'comes' | 'gone' | 'dead', wrecked: number, coins: number) => void = () => undefined;
  /** this is a great horde */
  great = false;
  private hunt = false;
  private last: Giant | null = null;
  private bar: Tag;
  onGiant: (g: Giant, what: 'comes' | 'dead' | 'gone', side: number, coins: number) => void = () => undefined;
  /** the menders have no planks */
  dry = false;
  private raiders: Raider[] = [];
  private queue: { t: number; r: Raider }[] = [];
  private t = 0;
  private killed = 0;
  private broke = 0;
  private wrecked = 0;
  private guards = new Map<Building, Guard[]>();
  private arrows: Arrow[] = [];
  private shafts: THREE.InstancedMesh;
  private bows: THREE.InstancedMesh | null = null;
  private crowds: (Crowd | null)[];
  private archers: Crowd | null = null;
  private bowAt: THREE.Matrix4[] = [];
  private bowIdle = new THREE.Matrix4();
  private dots: Dots;
  private shown = PIECES.map(() => 1);
  private signs: { tag: Tag; strip: THREE.Mesh }[] = [];
  private torn = new Map<number, Tag>();
  private red = new THREE.MeshBasicMaterial({ color: 0xff3a24, transparent: true, opacity: 0.4, depthWrite: false });
  private groanT = 0;
  private time = 0;

  near = (_: THREE.Vector3) => true;
  sound: (s: 'alarm' | 'twang' | 'groan' | 'crack') => void = () => undefined;
  /** something was wrecked or put right, so the town has to think again */
  onChange: () => void = () => undefined;
  onHall: () => void = () => undefined;
  onBreak: (piece: number) => void = () => undefined;
  onEnd: (won: boolean, killed: number, wrecked: number) => void = () => undefined;

  constructor(private scene: THREE.Scene, private plan: Plan, private folk: Folk, private outside: Outside, private land: Land, private vfx: Vfx) {
    const n = MOST + 24;
    this.men = new Soldiers(scene, plan, folk, vfx);
    this.men.strike = (o, hurt) => this.strike(o, hurt);
    this.men.near = (p) => this.near(p);
    this.bar = new Tag(scene);
    this.bar.sprite.visible = false;
    this.dots = new Dots(scene, n + 60);
    this.crowds = [kit.walker, kit.walker2, kit.brute, kit.boss].map((b, i) => (b ? new Crowd(b, i < 2 ? n : i === 2 ? 22 : 3, scene) : null));
    const shaft = new THREE.Group(), m = mat(0xe0c08a, 0.7);
    part(new THREE.CylinderGeometry(0.028, 0.028, 0.95, 5).rotateX(Math.PI / 2), m, 0, 0, 0, shaft);
    part(new THREE.ConeGeometry(0.06, 0.16, 5).rotateX(Math.PI / 2), m, 0, 0, 0.5, shaft);
    mergeByMaterial(shaft);
    this.shafts = this.many((shaft.children[0] as THREE.Mesh).geometry, m, 140);
    const who = kit.people.get('archer');
    if (who) {
      this.pose(who);
      this.archers = folk.crowd(who, 'Bow', 60);
      // a bow standing upright, its tips curving back towards the archer
      const bow = new THREE.Group(), w = wood();
      for (const s of [1, -1]) {
        const c = new THREE.CubicBezierCurve3(V(0, 0, 0), V(0, -0.02, s * 0.26), V(0, -0.13, s * 0.5), V(0, -0.16, s * 0.54));
        part(new THREE.TubeGeometry(c, 8, 0.022, 5), w, 0, 0, 0, bow);
      }
      mergeByMaterial(bow);
      this.bows = this.many((bow.children[0] as THREE.Mesh).geometry, w, 60);
    }
  }
  private many(g: THREE.BufferGeometry, m: THREE.Material, n: number) {
    const o = new THREE.InstancedMesh(g, m, n);
    o.count = 0;
    o.frustumCulled = false;
    this.scene.add(o);
    return o;
  }

  /**
   * There is no bow among the cast's moves, so the arm bones are aimed by hand for each step of one shot:
   * the left arm holds the bow at the target, the right draws the string to the cheek and lets go.
   */
  private pose(p: Cast) {
    const root = p.gltf.scene, bones: THREE.Object3D[] = [];
    root.traverse((c) => {
      if ((c as THREE.Bone).isBone) bones.push(c);
    });
    const bone = (n: string) => bones.find((c) => c.name.endsWith(n));
    const spine = bone('Spine2') ?? bone('Spine1'), armL = bone('LeftArm'), foreL = bone('LeftForeArm'), handL = bone('LeftHand'), armR = bone('RightArm'), foreR = bone('RightForeArm'), handR = bone('RightHand'), head = bone('Head');
    const idle = clipNamed({ ...p.gltf, animations: [...p.clips.values()] }, 'Idle');
    if (!spine || !armL || !foreL || !handL || !armR || !foreR || !handR || !head || !idle) return;
    const mix = new THREE.AnimationMixer(root);
    mix.clipAction(idle).play();
    mix.setTime(0.01);
    root.updateMatrixWorld(true);
    const rest = bones.map((b) => b.quaternion.clone()), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), w = new THREE.Quaternion();
    const hand = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).multiplyScalar(p.fit);
    this.bowIdle.makeTranslation(hand(handL));
    const aim = (o: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) => {
      root.updateMatrixWorld(true);
      o.getWorldPosition(a);
      child.getWorldPosition(b);
      q.setFromUnitVectors(b.sub(a).normalize(), dir.clone().normalize());
      o.getWorldQuaternion(w).premultiply(q);
      o.parent!.getWorldQuaternion(q);
      o.quaternion.copy(q.invert().multiply(w));
      root.updateMatrixWorld(true);
    };
    const N = 14, times: number[] = [], turns: number[][] = bones.map(() => []);
    for (let s = 0; s <= N; s++) {
      // let go, reach for the next arrow, then draw
      const u = s / N, draw = u < 0.15 ? 0 : Math.min(1, (u - 0.15) / 0.55);
      bones.forEach((o, i) => o.quaternion.copy(rest[i]));
      spine.rotateY(0.55);
      aim(armL, foreL, V(-0.12, 1, 0.02));
      aim(foreL, handL, V(-0.1, 1, 0.02));
      aim(armR, foreR, V(-0.05, 1, 0.05).lerp(V(-0.55, -0.85, 0.12), draw));
      head.getWorldPosition(b);
      foreR.getWorldPosition(a);
      const cheek = b.clone().add(V(-0.02, 0.06, 0.03)).sub(a).normalize();
      aim(foreR, handR, cheek.lerp(V(0, 1, 0.05), 1 - draw));
      head.rotateY(-0.5);
      root.updateMatrixWorld(true);
      times.push(u);
      bones.forEach((o, i) => turns[i].push(...o.quaternion.toArray()));
      if (s < N) this.bowAt.push(new THREE.Matrix4().makeTranslation(hand(handL)));
    }
    bones.forEach((o, i) => o.quaternion.copy(rest[i]));
    mix.stopAllAction();
    mix.uncacheRoot(root);
    p.clips.set('Bow', new THREE.AnimationClip('Bow', 1, bones.map((o, i) => new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, turns[i]))));
  }

  /* ---------------------------------------------------------------- the wall */

  get max() {
    return LEVELS[this.level].max;
  }
  /** the state of the whole wall, 0 to 1 */
  get wall() {
    const l = PIECES.filter((p) => !p.safe);
    return l.reduce((a, p) => a + p.hp, 0) / (l.length * this.max);
  }
  /** how many are still to be dealt with */
  get left() {
    return this.queue.length + this.raiders.filter((r) => !r.down && r.st !== 'flee').length;
  }
  /** show a stretch as it is; small changes wait until there is something to see */
  private show(i: number, always = false) {
    const p = PIECES[i], f = clamp(p.hp / this.max, 0, 1), was = this.shown[i];
    if (!always && Math.abs(f - was) < 0.06 && f > 0 === was > 0 && !(f >= 1 && was < 1)) return;
    this.shown[i] = f;
    this.land.wound(i, f, this.level);
    let t = this.torn.get(i);
    if (f <= 0 && !t) {
      this.torn.set(i, (t = new Tag(this.scene)));
      t.draw('WALL DOWN', null, '#ff7a5a');
      t.sprite.position.set(p.x, 4.4, p.z);
    } else if (f > 0 && t) {
      t.dispose();
      this.torn.delete(i);
    }
  }
  /** stronger all round, and whole again */
  brace() {
    this.level++;
    PIECES.forEach((p, i) => {
      p.hp = this.max;
      this.show(i, true);
      if (!p.safe && this.near(V(p.x, p.z))) this.vfx.dust(V(p.x, p.z), 4, 2);
    });
  }
  repair(i: number) {
    PIECES[i].hp = this.max;
    this.show(i, true);
    this.vfx.dust(V(PIECES[i].x, PIECES[i].z), 8, 2);
  }
  /** as it was saved; with nothing saved, a whole wall */
  restore(s: SavedSiege = {}) {
    this.level = clamp(Math.floor(s.lvl ?? 0), 0, LEVELS.length - 1);
    for (const p of PIECES) p.hp = this.max;
    for (const [i, hp] of s.hp ?? []) if (PIECES[i]) PIECES[i].hp = clamp(hp, 0, this.max);
    this.next = s.next ?? -1;
    this.rank = s.rank ?? 0;
    this.held = s.held ?? 0;
    this.long = s.long ?? 0;
    this.boss = s.boss ?? -1;
    this.slain = s.slain ?? 0;
    [this.tall, this.might, this.visits, this.felled, this.ruin] = [-1, 1, 0, 0, 0].map((n, i) => s.tall?.[i] ?? n);
    this.spots = (s.spots ?? []).filter((i) => PIECES[i] && !PIECES[i].safe);
    PIECES.forEach((_, i) => this.show(i, true));
    this.sign();
  }
  get saved(): SavedSiege {
    return { hp: PIECES.map((p, i) => [i, Math.round(p.hp)]).filter(([, hp]) => hp < this.max), lvl: this.level, next: this.next, rank: this.rank, held: this.held, spots: this.spots, long: this.long, boss: Math.round(this.boss * 100) / 100, slain: this.slain, tall: [this.tall, this.might, this.visits, this.felled, this.ruin].map((n) => Math.round(n * 100) / 100) };
  }

  /* ---------------------------------------------------------------- when they come, and where */

  /** the first raid is on the next night but one, so there is time to get ready */
  arm(day: number) {
    if (this.next >= 0) return false;
    this.next = day + 1;
    return true;
  }
  /** towards the smell of supper: the stretch of wall nearest somebody's home */
  private aim() {
    const homes = this.plan.list.filter((b) => b.people.length), n = this.long === 1 ? 3 : +this.grand + 1 + +(this.rank >= 4) + +(this.rank >= 9);
    this.spots = [];
    for (let tries = 0; tries < 12 && this.spots.length < n; tries++) {
      const p = homes.length ? this.plan.middle(pick(homes)) : V(-30, 10), bank = Math.sign(p.x - riverX(p.z));
      let best = -1, d = 1e9;
      PIECES.forEach((o, i) => {
        if (o.safe || Math.sign(o.x - riverX(o.z)) !== bank) return;
        const e = Math.hypot(o.x - p.x, o.z - p.z) + rand(0, 9);
        if (e < d) {
          d = e;
          best = i;
        }
      });
      if (best >= 0 && this.spots.every((s) => Math.abs(s - best) > 2)) this.spots.push(best);
    }
    this.sign();
  }
  /** a red strip along the wall, and a word over it, wherever they are heading */
  private sign() {
    for (const s of this.signs) {
      s.tag.dispose();
      s.strip.removeFromParent();
      s.strip.geometry.dispose();
    }
    this.signs = this.spots.map((i) => {
      const p = PIECES[i], tag = new Tag(this.scene), strip = new THREE.Mesh(new THREE.PlaneGeometry(p.nx ? 7 : p.long * 1.6, p.nx ? p.long * 1.6 : 7).rotateX(-Math.PI / 2), this.red);
      strip.position.set(p.x + p.nx * 4, 0.12, p.z + p.nz * 4);
      strip.renderOrder = 4;
      this.scene.add(strip);
      tag.draw('ATTACK HERE', null, '#ff7a5a');
      tag.sprite.position.set(p.x, 6, p.z);
      return { tag, strip };
    });
  }
  /** a grown town draws a great horde every third night or so, and a big one oftener */
  get grand() {
    const n = this.next % 3;
    return this.long !== 1 && this.next >= 0 && this.plan.people >= 30 && (n === 0 || (n === 1 && this.plan.people >= 100));
  }
  /** how many are coming, for a town of this size */
  get size() {
    const n = Math.min(MOST, 10 + this.rank * 3.2, 7 + this.plan.people * 0.5);
    return Math.round(this.long === 1 ? Math.min(MOST, Math.max(40, n * 1.5)) : this.grand ? Math.min(MOST, Math.max(30, n * 1.9, this.plan.people * 0.6)) : n);
  }
  private begin() {
    if (!this.spots.length) this.aim();
    if (!this.spots.length) return;
    this.active = true;
    this.hunt = false;
    this.t = this.killed = this.broke = this.wrecked = 0;
    const n = this.size, grand = (this.great = this.grand), boss = this.long === 1 || this.rank % 5 === 4 || (grand && this.plan.people >= 60);
    this.send(n, Math.min(16, (this.rank < 2 ? 0 : Math.floor(this.rank / 2)) + (grand ? 4 : 0)), boss ? this.who() : null, 10 + n * 0.2, 22);
    this.sound('alarm');
  }
  /** a giant is on its way, with a few of the others behind it */
  private roam() {
    const kept = this.spots;
    this.aim();
    if (!this.spots.length) return;
    this.active = this.hunt = true;
    this.t = this.killed = this.broke = this.wrecked = 0;
    const g = this.who(), at = this.spots.slice(0, 1);
    this.spots = at;
    this.send(Math.round(Math.min(18, 5 + this.rank * 0.8)), 0, g, 9, 0);
    this.spots = kept;
    this.sign();
    this.sound('alarm');
    this.onGiant(g, 'comes', PIECES[at[0]].side, 0);
  }
  /** the Leveller is seen a day and more before it comes, and only a town worth the walk is */
  private stalk(clock: number) {
    const day = Math.floor(clock), hour = (clock % 1) * 24, small = this.plan.people < 22 || this.plan.list.length < 11;
    if (this.tall < 0) {
      // the first time, not before there is a village and it has had a few nights to learn in
      if (this.plan.people < 30 || clock < 3.4) return;
      this.tall = day + (hour < 9 ? 1 : 2) + 10 / 24;
      this.onTall('soon', 0, 0);
      return;
    }
    if (clock < this.tall || this.time < 15) return;
    // it walks by day, when there is no better sport about
    if (small || this.long === 1 || hour > 15) {
      this.tall = day + 1 + 10 / 24;
      return;
    }
    const kept = this.spots;
    this.aim();
    const i = this.spots[0], p = PIECES[i];
    this.spots = kept;
    this.sign();
    if (!p) return;
    this.active = this.hunt = true;
    this.t = this.killed = this.broke = this.wrecked = 0;
    // were the town to be put away in the middle of it, it counts as having been
    this.tall = day + 7 + 10 / 24;
    this.ruin = clock + 3;
    // something is always left to begin again with: water, food, two homes, a few guns
    const l = this.plan.list.filter((b) => b.kind !== 'hall' && !b.down), some = (f: (b: Building) => boolean, n: number) => l.filter(f).sort((a, b) => b.people.length - a.people.length).slice(0, n);
    this.spare = new Set([...some((b) => b.kind === 'well', 1), ...some((b) => b.kind === 'garden', 1), ...some((b) => !!SPEC[b.kind].beds, 2), ...some((b) => b.kind === 'base' || b.kind === 'barracks', 1)]);
    for (const b of [...l].sort(() => Math.random() - 0.5)) if (this.spare.size < l.length * SPARED) this.spare.add(b);
    this.blow = clamp(48 + l.length * 0.8, 55, 105);
    const full = Math.round((640 + this.plan.people * 11 + this.rank * 25) * (1 + this.felled * 0.35)), hp = Math.round(full * this.might);
    this.giant = {
      x: p.x + p.nx * 62, z: p.z + p.nz * 62, hp, full, coming: 0, down: 0, yaw: Math.atan2(-p.nx, -p.nz), look: TALL.look, speed: TALL.speed, hits: 0, phase: 0, st: 'come', piece: i, fists: 0, off: 0, deep: 0, prey: null, size: TALL.size, giant: TALL,
    };
    this.raiders.push(this.giant);
    this.sound('alarm');
    this.onTall('comes', 0, 0);
  }
  /** one step, or one blow, of the Leveller */
  private tread(r: Raider, dt: number) {
    const p = PIECES[r.piece], was = r.phase;
    let tx = p.x - p.nx * 4, tz = p.z - p.nz * 4, near = 1, v = r.speed;
    if (r.st === 'flee') {
      v = 6.5;
      tx = p.x + p.nx * 75;
      tz = p.z + p.nz * 75;
      if (Math.hypot(tx - r.x, tz - r.z) < 2) return this.gone(r);
    } else if (r.st !== 'come') {
      if (!r.prey || r.prey.down || !this.plan.list.includes(r.prey)) {
        r.prey = this.victim(r);
        r.st = 'in';
      }
      if (!r.prey || this.t > 250) {
        r.st = 'flee';
        return;
      }
      const m = this.plan.middle(r.prey);
      tx = m.x;
      tz = m.z;
      near = SPEC[r.prey.kind].size * 3 + 1.5;
    }
    const dx = tx - r.x, dz = tz - r.z, len = Math.hypot(dx, dz);
    r.yaw = dampAngle(r.yaw, Math.atan2(dx, dz), 4, dt);
    if (len > near + v * dt) {
      r.x += (dx / len) * v * dt;
      r.z += (dz / len) * v * dt;
      r.phase += (dt * v * 0.8) / r.size;
      if (Math.floor(r.phase * 2) !== Math.floor(was * 2)) {
        this.onStomp(0.35, r.x, r.z);
        if (this.near(P0.set(r.x, 0, r.z))) this.vfx.dust(V(r.x, r.z), 5, 2.4);
        this.pound(r.x, r.z, 5, 40);
      }
      // the wall might as well not be there
      for (let i = 0; i < PIECES.length; i++) {
        const o = PIECES[i];
        if (!o.safe && o.hp > 0 && Math.hypot(o.x - r.x, o.z - r.z) < 8) {
          o.hp = 0;
          this.show(i);
          this.sound('crack');
          this.vfx.dust(V(o.x, o.z), 14, 3);
          this.onStomp(0.8, r.x, r.z);
        }
      }
      return;
    }
    if (r.st === 'come' || r.st === 'in') {
      r.st = r.st === 'come' ? 'in' : 'smash';
      r.phase = 0;
      return;
    }
    r.phase += dt * 0.62;
    if (Math.floor(r.phase + 0.5) === Math.floor(was + 0.5)) return;
    this.onStomp(1, tx, tz);
    this.sound('crack');
    this.vfx.dust(V(tx, tz), 16, 3.6);
    this.vfx.sparks(V(tx, tz, 2), 14, 8);
    this.pound(tx, tz, 9.5, this.blow);
  }
  /** everything close to where a foot or a fist comes down */
  private pound(x: number, z: number, far: number, n: number) {
    let fell = 0;
    for (const b of this.plan.list) {
      if (b.down || b.kind === 'hall') continue;
      const m = this.plan.middle(b), d = Math.hypot(m.x - x, m.z - z) - (SPEC[b.kind].size - 1) * 3;
      if (d > far) continue;
      const hurt = n * (d < 3 ? 1 : 0.65);
      if (this.spare.has(b)) {
        b.hurt = Math.max(b.hurt, Math.min(55, b.hurt + hurt * 0.4));
        continue;
      }
      if ((b.hurt += hurt) < 100) continue;
      b.hurt = HEAP;
      b.down = true;
      fell++;
      this.vfx.dust(m, 18, 3.4);
    }
    for (const s of this.men.list) if (!s.down && Math.hypot(s.pos.x - x, s.pos.z - z) < far - 2) this.men.hit(s, n * 0.18);
    if (!fell) return;
    this.wrecked += fell;
    this.onChange();
  }
  /** the nearest thing still standing, on either bank */
  private victim(r: Raider) {
    let best: Building | null = null, d = 1e9;
    for (const b of this.plan.list) {
      if (b.down || b.kind === 'hall' || this.spare.has(b)) continue;
      const m = this.plan.middle(b), e = Math.hypot(m.x - r.x, m.z - r.z);
      if (e < d) [best, d] = [b, e];
    }
    return best;
  }
  /** what is heaped up, homes and wells first */
  get heaps() {
    const rank = (b: Building) => (SPEC[b.kind].beds ? 0 : b.kind === 'well' || b.kind === 'garden' ? 1 : armed(b.kind) ? 2 : 3);
    return this.plan.list.filter((b) => b.down).sort((a, b) => rank(a) - rank(b));
  }
  /** never the same one twice running */
  private who() {
    const g = pick(GIANTS.filter((o) => o !== this.last));
    return (this.last = g);
  }
  private send(n: number, brutes: number, giant: Giant | null, over: number, late: number) {
    for (let i = 0; i < n; i++) {
      const g = giant && i === n - 1 ? giant : null, look = g ? g.look : i < brutes ? 2 : Math.random() < 0.5 ? 0 : 1, s = this.spots[i % this.spots.length];
      // the stretch itself or one beside it on the same side
      const by = [s, s, s - 1, s + 1].filter((k) => PIECES[k] && !PIECES[k].safe && PIECES[k].side === PIECES[s].side), k = g ? s : pick(by), p = PIECES[k], out = rand(38, 54), along = rand(-15, 15);
      this.queue.push({
        t: g ? late : rand(0, over),
        r: {
          x: p.x + p.nx * out + (p.nx ? 0 : along), z: p.z + p.nz * out + (p.nz ? 0 : along), hp: g ? Math.round((50 + this.plan.people * 0.65 + this.rank * 7) * g.hp) : Math.round([5, 5, 20][look] * (1 + this.rank * 0.05)), coming: 0, down: 0, yaw: Math.atan2(-p.nx, -p.nz), look,
          speed: g ? g.speed : look === 2 ? rand(0.95, 1.1) : rand(1.1, 1.6), hits: g ? g.hits : look === 2 ? 3 : 0.85, phase: Math.random(), st: 'come', piece: k, fists: 0, off: rand(-0.45, 0.45) * p.long, deep: rand(0.75, 2), prey: null, size: g ? g.size : look === 2 ? 1.15 : 1, giant: g, full: 0,
        },
      });
    }
    // a great horde brings runners, and one in four of its brutes is wrapped in iron
    if (this.great && !this.hunt)
      this.queue.forEach(({ r }, i) => {
        if (r.giant) return;
        if (r.look === 2 && i % 4 === 0) {
          r.size = 1.5;
          r.hp = Math.round(r.hp * 2.6);
          r.hits = 5;
        } else if (r.look < 2 && i % 4 === 1) r.speed = rand(2.2, 2.8);
      });
    for (const q of this.queue) q.r.full = q.r.hp;
    this.queue.sort((a, b) => a.t - b.t);
  }
  private finish(day: number) {
    this.active = false;
    this.queue = [];
    this.boss = Math.max(this.boss, day + rand(0.5, 1));
    if (this.hunt) {
      // the giant is dead, or it has had enough
      this.hunt = false;
      if (this.clock < this.ruin && this.giant?.giant === TALL) {
        const g = this.giant;
        g.st = 'flee';
        this.giant = null;
        this.visits++;
        // it goes away hurt, and does not get over all of it
        this.might = clamp(g.hp / g.full + 0.2, 0.3, 1);
        this.after(day);
        this.onTall('gone', this.heaps.length, 0);
        return;
      }
      if (this.giant) {
        this.plan.fear = Math.max(this.plan.fear, 10);
        this.onGiant(this.giant.giant!, 'gone', 0, 0);
      }
      this.giant = null;
      this.boss = day + rand(2, 4.6);
      return;
    }
    this.giant = null;
    const won = !this.broke;
    if (won) {
      this.held++;
      this.rank++;
      if (this.long === 1) this.long = 2;
    } else this.rank = Math.max(0, this.rank - 2);
    this.plan.fear = won ? -4 : 16;
    // a quiet night in between at first; later they come every night
    this.next += this.rank < 5 ? 2 : 1;
    this.spots = [];
    this.sign();
    this.onEnd(won, this.killed, this.wrecked);
  }

  /** a day or two of peace for the town to stand up again */
  private after(clock: number) {
    const day = Math.floor(clock);
    this.boss = Math.max(this.boss, clock + rand(2.5, 4));
    if (this.long === 1) return;
    this.next = Math.max(this.next, day + 2);
    this.spots = [];
    this.sign();
  }

  /* ---------------------------------------------------------------- every frame */

  update(dt: number, clock: number) {
    this.run(dt, clock);
    const hour = (clock % 1) * 24;
    this.men.update(dt, this.active ? this.raiders : [], this.spots, this.next === Math.floor(clock) && hour > 18.5);
    this.folk.hide = this.active;
  }
  private run(dt: number, clock: number) {
    const day = Math.floor(clock), hour = (clock % 1) * 24, dark = hour > 19.5 || hour < 6;
    this.time += dt;
    this.t += dt;
    this.clock = clock;
    if (this.next >= 0 && !this.active) this.stalk(clock);
    if (this.next >= 0 && !this.active) {
      if (day === this.next && hour > 6 && !this.spots.length) this.aim();
      if (clock >= this.next + 21 / 24) {
        if (clock < this.next + 1 + 3 / 24) this.begin();
        // the town was put away in the middle of one: they try again
        else this.next = day;
      }
    }
    if (this.next >= 0 && !this.active) {
      if (this.boss < 0) this.boss = clock + rand(0.9, 1.8);
      // it does not come on the evening of a raid, nor to a town that has only just been opened again
      if (clock >= this.boss) {
        if (this.time < 15) this.boss = clock + rand(0.15, 0.4);
        else if (!(day === this.next && hour > 17) && this.long !== 1) this.roam();
      }
    }
    if (this.active) {
      while (this.queue.length && this.queue[0].t <= this.t) {
        const r = this.queue.shift()!.r;
        this.raiders.push(r);
        if (r.giant) this.giant = r;
      }
      const dawn = this.hunt ? (this.t > 170 && this.giant?.giant !== TALL) || (this.t > 3 && !this.giant) : hour > 5.6 && hour < 20;
      if (dawn) for (const r of this.raiders) if (!r.down) r.st = 'flee';
      if (dawn || !this.left) this.finish(clock);
      if ((this.groanT -= dt) <= 0) {
        this.groanT = rand(2, 5);
        if (this.raiders.some((r) => !r.down && this.near(P0.set(r.x, 0, r.z)))) this.sound('groan');
      }
    }
    for (const r of [...this.raiders]) this.walk(r, dt);
    this.watch(dt, dark);
    this.fly(dt);
    this.dry = false;
    if (clock < this.ruin && !this.active && hour > 7 && hour < 18) this.rally(dt);
    if (hour > 7 && hour < 18) this.mend(dt);
  }

  private gone(r: Raider) {
    this.raiders.splice(this.raiders.indexOf(r), 1);
  }
  private walk(r: Raider, dt: number) {
    if (r.down) {
      if ((r.down += dt) > 7) this.gone(r);
      return;
    }
    if (r.giant === TALL) return this.tread(r, dt);
    r.fists -= dt;
    const p = PIECES[r.piece], inTown = Math.abs(r.x) < WALL_X && Math.abs(r.z) < WALL_Z;
    let tx = p.x + p.nx * r.deep + (p.nx ? 0 : r.off), tz = p.z + p.nz * r.deep + (p.nz ? 0 : r.off), near = 0.15, v = r.speed;
    if (r.st === 'flee') {
      // back the way they came, as soon as it is light
      v = 2.3;
      const out = inTown ? 1.5 : 46;
      tx = p.x + p.nx * out + (p.nx ? 0 : r.off);
      tz = p.z + p.nz * out + (p.nz ? 0 : r.off);
      if (!inTown && Math.hypot(tx - r.x, tz - r.z) < 1) return this.gone(r);
    } else if ((r.st === 'in' || r.st === 'smash') && inTown && this.men.at(r.x, r.z, r.giant ? 13 : 9)) {
      // somebody to go for
      const m = this.men.at(r.x, r.z, 13)!;
      tx = m.pos.x;
      tz = m.pos.z;
      // the great ones charge
      v *= r.giant ? 1.8 : 1.15;
      if (Math.hypot(tx - r.x, tz - r.z) < 0.9 + r.size * 0.5) {
        r.phase += dt * 0.7;
        r.yaw = dampAngle(r.yaw, Math.atan2(tx - r.x, tz - r.z), 8, dt);
        r.fists = 0.3;
        this.men.hit(m, r.hits * (r.giant ? 0.8 : 1.6) * dt);
        return;
      }
      r.st = 'in';
      r.prey = null;
    } else if (r.st === 'bash') {
      if (p.hp <= 0) r.st = 'in';
      else {
        r.phase += dt * 0.55;
        r.yaw = dampAngle(r.yaw, Math.atan2(-p.nx, -p.nz), 6, dt);
        p.hp = Math.max(0, p.hp - r.hits * dt);
        this.show(r.piece);
        if (p.hp <= 0) {
          this.broke++;
          this.sound('crack');
          for (const o of [-4, 0, 4]) this.vfx.dust(V(p.x + (p.nx ? 0 : o), p.z + (p.nz ? 0 : o)), 9, 2.6);
          this.onBreak(r.piece);
        }
        return;
      }
    } else if (r.st === 'in') {
      if (!inTown && !r.prey) {
        tx = p.x - p.nx * 2.5 + (p.nx ? 0 : r.off * 0.8);
        tz = p.z - p.nz * 2.5 + (p.nz ? 0 : r.off * 0.8);
      } else {
        if (!r.prey || r.prey.down || !this.plan.list.includes(r.prey)) r.prey = this.prey(r);
        if (!r.prey) {
          r.st = 'flee';
          return;
        }
        const m = this.plan.middle(r.prey);
        tx = m.x;
        tz = m.z;
        near = SPEC[r.prey.kind].size * 3 - 0.5;
      }
    } else if (r.st === 'smash') {
      const b = r.prey;
      if (!b || b.down || !this.plan.list.includes(b)) {
        r.prey = null;
        r.st = 'in';
        return;
      }
      r.phase += dt * 0.55;
      this.hurt(b, r.hits * dt * (b.kind === 'hall' ? 1 : 3));
      return;
    }
    const dx = tx - r.x, dz = tz - r.z, len = Math.hypot(dx, dz);
    if (len <= near + v * dt) {
      if (r.st === 'come') r.st = 'bash';
      else if (r.st === 'in' && r.prey) r.st = 'smash';
      return;
    }
    let nx = r.x + (dx / len) * v * dt;
    const nz = r.z + (dz / len) * v * dt, k = inTown ? cellAt(nx + (dx / len) * 0.4, nz + (dz / len) * 0.4) : -1;
    if (k >= 0) {
      const b = this.plan.on[k];
      // whatever is in the way gets it first
      if (b && b !== r.prey && !b.down && r.st === 'in') {
        r.prey = b;
        r.st = 'smash';
        return;
      }
      if (wet(k) && !this.plan.road[k]) nx += Math.sign(r.x - riverX(r.z)) * v * dt * 1.2;
    }
    r.x = nx;
    r.z = nz;
    r.phase += dt * v * 0.62;
    r.yaw = dampAngle(r.yaw, Math.atan2(dx, dz), 5, dt);
  }
  /** the nearest thing standing on this side of the river */
  private prey(r: Raider) {
    const bank = Math.sign(r.x - riverX(r.z));
    let best: Building | null = null, d = 70;
    for (const b of this.plan.list) {
      const m = this.plan.middle(b), e = Math.hypot(m.x - r.x, m.z - r.z);
      if (!b.down && e < d && Math.sign(m.x - riverX(m.z)) === bank) {
        d = e;
        best = b;
      }
    }
    return best;
  }
  private hurt(b: Building, n: number) {
    b.hurt += n;
    if (b.hurt < 100) return;
    if (b.kind === 'hall') {
      // the hall is too big to pull down, but they get into the chest
      b.hurt = 0;
      this.onHall();
      return;
    }
    b.hurt = 100;
    b.down = true;
    this.wrecked++;
    this.sound('crack');
    this.vfx.dust(this.plan.middle(b), 16, 2.8);
    this.onChange();
  }

  /* ---------------------------------------------------------------- the guards */

  /** guards on duty at a post */
  private duty(b: Building) {
    return b.linked ? (this.plan.staff.get(b) ?? 0) : 0;
  }
  private watch(dt: number, dark: boolean) {
    for (const b of this.guards.keys()) if (!this.plan.list.includes(b)) this.guards.delete(b);
    for (const b of this.plan.list) {
      if (b.kind !== 'post') continue;
      let g = this.guards.get(b);
      if (!g) this.guards.set(b, (g = STAND.map((_, i) => ({ cool: rand(0, LOOSE), yaw: i * 2, busy: 0 }))));
      const n = this.duty(b), m = this.plan.middle(b);
      if (!n || !(dark || this.active)) continue;
      for (let i = 0; i < n && i < g.length; i++) {
        const o = g[i];
        o.busy -= dt;
        o.cool -= dt;
        if (o.cool > LOOSE * 0.8) continue;
        const t = this.target(m, i);
        if (!t) {
          o.cool = Math.max(o.cool, LOOSE * 0.5);
          o.yaw += Math.sin(this.time * 0.4 + i * 2) * dt * 0.3;
          continue;
        }
        o.busy = LOOSE * 0.5;
        o.yaw = dampAngle(o.yaw, Math.atan2(t.x - m.x, t.z - m.z), 9, dt);
        if (o.cool > 0) continue;
        o.cool = (LOOSE / this.plan.fx.shots) * rand(0.95, 1.1);
        o.busy = LOOSE * 0.5;
        const from = V(m.x + STAND[i][0] + Math.sin(o.yaw) * 0.6, m.z + STAND[i][1] + Math.cos(o.yaw) * 0.6, DECK + 1.4), far = Math.hypot(t.x - from.x, t.z - from.z), hurt = b.level ? 2 : 1;
        t.coming += hurt;
        this.arrows.push({ from, to: t, t: 0, time: far / 30, hurt, last: from.clone() });
        if (this.near(m)) this.sound('twang');
      }
    }
  }
  /** the one nearest the wall that is not already as good as shot */
  private target(m: THREE.Vector3, i: number): Mark | null {
    const R = (SPEC.post.reach! + 0.5) * CELL;
    let best: Mark | null = null, d = 1e9;
    for (const r of this.raiders) {
      if (r.down || r.coming >= r.hp || r.st === 'flee' || Math.hypot(r.x - m.x, r.z - m.z) > R) continue;
      const p = PIECES[r.piece], e = r.st === 'in' || r.st === 'smash' ? -10 : Math.abs(p.nx ? r.x - p.x : r.z - p.z) + (r.look > 1 ? 3 : 0) + (Math.abs(r.off * 7 + i * 3) % 2);
      if (e < d) {
        d = e;
        best = r;
      }
    }
    if (best || this.active) return best;
    for (const o of this.outside.list) if (!o.down && o.coming < o.hp && Math.hypot(o.x - m.x, o.z - m.z) < R - 6) return o;
    return null;
  }
  private fly(dt: number) {
    for (const a of [...this.arrows]) {
      a.t += dt;
      if (a.t < a.time) continue;
      this.arrows.splice(this.arrows.indexOf(a), 1);
      const o = a.to;
      o.coming = Math.max(0, o.coming - a.hurt);
      this.strike(o, a.hurt);
    }
  }
  private strike(o: Mark, hurt: number) {
    if (o.down) return;
    o.hp -= hurt;
    if (this.near(P0.set(o.x, 0, o.z))) this.vfx.blood(V(o.x, o.z, 1.2), 3, 0.7);
    if (o.hp > 0) return;
    o.down = 0.001;
    if (this.raiders.includes(o as Raider)) this.killed++;
    if (o !== this.giant) return;
    const g = this.giant!.giant!;
    this.giant = null;
    this.slain++;
    this.plan.fear = Math.min(this.plan.fear, -3);
    if (g === TALL) {
      this.felled++;
      this.visits++;
      this.might = 1;
      this.tall = Math.floor(this.clock) + 9 + 10 / 24;
      this.after(this.clock);
      for (let i = 0; i < 8; i++) this.vfx.dust(V(o.x + rand(-7, 7), o.z + rand(-7, 7)), 12, 3.4);
      this.onStomp(1.6, o.x, o.z);
      return this.onTall('dead', this.wrecked, 1500 + this.plan.people * 12 + this.felled * 500);
    }
    for (let i = 0; i < 3; i++) this.vfx.dust(V(o.x + rand(-1, 1), o.z + rand(-1, 1)), 8, 2.4);
    this.onGiant(g, 'dead', 0, 150 + this.rank * 25 + this.plan.people);
  }

  /* ---------------------------------------------------------------- the menders */

  /** everything that needs putting right, the worst first */
  damage(): Damage[] {
    const out: (Damage & { n: number })[] = [];
    PIECES.forEach((p, i) => {
      if (p.safe || p.hp >= this.max - 0.5) return;
      const o = ((i * 37) % 7) - 3;
      out.push({ pos: V(p.x - p.nx * 1.1 + (p.nx ? 0 : o), p.z - p.nz * 1.1 + (p.nz ? 0 : o)), yaw: Math.atan2(p.nx, p.nz), piece: i, b: null, n: p.hp <= 0 ? -1 : 0.4 + (p.hp / this.max) * 0.5 });
    });
    for (const b of this.plan.list) {
      if (b.hurt <= 0 || b.kind === 'hall') continue;
      const m = this.plan.middle(b), d = V(0, 1).applyAxisAngle(UP, (b.turn * Math.PI) / 2);
      out.push({ pos: m.addScaledVector(d, SPEC[b.kind].size * 3 - 0.4), yaw: Math.atan2(-d.x, -d.z), piece: -1, b, n: b.down ? 0 : 0.35 });
    }
    return out.sort((a, b) => a.n - b.n);
  }
  /** where a mender goes next, or nothing when all is well */
  place(n: number): Job | null {
    const l = this.damage();
    if (!l.length) return null;
    const d = l[Math.floor(n / 3) % l.length], side = V(((n % 3) - 1) * 1.1, 0).applyAxisAngle(UP, d.yaw);
    return { pos: d.pos.clone().add(side), yaw: d.yaw, act: 'attack', t: rand(7, 12), far: true };
  }
  private mend(dt: number) {
    let men = 0;
    for (const b of this.plan.list) if (b.kind === 'yard' && b.linked) men += this.plan.staff.get(b) ?? 0;
    if (!men) return;
    const l = this.damage().slice(0, Math.max(1, Math.ceil(men / 3)));
    if (!l.length) return;
    let work = (men * MEND * this.plan.fx.mend * dt) / (DAY * (11 / 24));
    const want = work / PER_PLANK, store = this.plan.list.filter((b) => SPEC[b.kind].room && b.stock.plank > 0.01).sort((a, b) => b.stock.plank - a.stock.plank)[0];
    if (store) store.stock.plank = Math.max(0, store.stock.plank - want);
    else {
      // with nothing but what they find lying about, it goes slowly
      this.dry = true;
      work *= 0.35;
    }
    for (const d of l) {
      const n = work / l.length;
      if (d.b) {
        d.b.hurt = Math.max(0, d.b.hurt - n);
        if (!d.b.hurt && d.b.down) this.fix(d.b);
      } else {
        const p = PIECES[d.piece];
        p.hp = Math.min(this.max, p.hp + n);
        if (p.hp >= this.max - 0.5) p.hp = this.max;
        this.show(d.piece);
      }
    }
  }
  /** for a while after the Leveller everybody helps: the ruins are up again within two days, planks or no planks */
  private rally(dt: number) {
    const l = this.heaps;
    if (!l.length) return;
    let work = (Math.max(9, this.plan.list.length * 0.8) * HEAP * dt) / (DAY * (11 / 24) * 2);
    for (const b of l.slice(0, 5)) {
      const n = Math.min(work / 3, b.hurt);
      b.hurt -= n;
      if (b.hurt <= 0.01) this.fix(b);
      if ((work -= n) <= 0) break;
    }
  }
  /** several at once, paid for */
  raise(l: Building[]) {
    for (const b of l) {
      b.hurt = 0;
      b.down = false;
      this.vfx.dust(this.plan.middle(b), 8, 2.2);
    }
    this.onChange();
  }
  /** a building is whole again */
  fix(b: Building) {
    b.hurt = 0;
    b.down = false;
    this.vfx.dust(this.plan.middle(b), 12, 2.2);
    this.onChange();
  }

  /* ---------------------------------------------------------------- drawing */

  shade(on: boolean) {
    this.dots.far = !on;
    this.men.shade(on);
    for (const c of [...this.crowds, this.archers]) if (c) c.mesh.castShadow = on;
  }
  labels(size: number) {
    const g = this.giant, big = g?.giant === TALL ? 1.6 : 1;
    this.bar.sprite.visible = !!g;
    if (g) {
      this.bar.draw(g.giant!.name.toUpperCase(), g.hp / g.full, '#ff8a6a');
      this.bar.sprite.position.set(g.x, g.size * 1.75 + 1.4, g.z);
      this.bar.sprite.scale.set(size * 1.3 * big, size * 0.49 * big, 1);
    }
    this.red.opacity = 0.32 + Math.sin(this.time * 4) * 0.1;
    for (const s of this.signs) s.tag.sprite.scale.set(size * 1.15, size * 0.43, 1);
    for (const t of this.torn.values()) t.sprite.scale.set(size, size * 0.375, 1);
  }
  draw(sees: (p: THREE.Vector3, r: number) => boolean, hour: number) {
    // a little brighter after dark than they ought to be, so that the fight can be followed
    const dusk = hour > 19.5 || hour < 5.5, tint = dusk ? PALE : WHITE;
    this.men.draw(sees, dusk);
    const p = P0;
    for (const r of this.raiders) {
      if (!sees(p.set(r.x, 0, r.z), 2 * r.size)) continue;
      Q.setFromAxisAngle(UP, r.yaw);
      M.compose(p.setY(r.down > 5 ? -(r.down - 5) * 0.4 : 0), Q, S.setScalar(r.size));
      if (this.dots.far) {
        if (!r.down) this.dots.add(M, DEAD);
      } else if (r.down) this.crowds[r.look]?.add('death', Math.min(1, r.down / 1.3), M, tint);
      else this.crowds[r.look]?.add(r.st === 'bash' || r.st === 'smash' || r.fists > 0 ? 'attack' : r.st === 'flee' && r.giant !== TALL ? 'run' : 'walk', r.phase, M, r.giant === TALL ? (dusk ? PALE : ASH) : tint);
    }
    let bows = 0;
    const night = hour > 20 || hour < 5.8;
    S.setScalar(1);
    for (const [b, g] of this.guards) {
      const m = this.plan.middle(b);
      if (b.down || !sees(m, 6)) continue;
      // those still walking to work are not up there yet
      const up = night || this.active ? this.duty(b) : this.folk.agents.filter((a) => a.st === 'work' && a.to === b).length;
      for (let i = 0; i < up && i < g.length; i++) {
        const o = g[i];
        Q.setFromAxisAngle(UP, o.yaw);
        M.compose(p.set(m.x + STAND[i][0], DECK, m.z + STAND[i][1]), Q, S);
        if (this.dots.far) {
          this.dots.add(M, GREEN);
          continue;
        }
        const busy = o.busy > 0, u = clamp(1 - o.cool / LOOSE, 0, 0.92);
        this.archers?.add(busy ? 'attack' : 'idle', busy ? u : this.time * 0.2 + i * 0.3, M, WHITE);
        if (this.bows && bows < 60) this.bows.setMatrixAt(bows++, HAND.multiplyMatrices(M, busy && this.bowAt.length ? this.bowAt[Math.floor(u * this.bowAt.length)] : this.bowIdle));
      }
    }
    if (this.bows) {
      this.bows.count = bows;
      this.bows.instanceMatrix.needsUpdate = true;
    }
    let n = 0;
    for (const a of this.arrows) {
      if (n >= 140) break;
      const k = Math.min(1, a.t / a.time), arc = Math.sin(k * Math.PI) * a.time * 1.5;
      p.set(a.from.x + (a.to.x - a.from.x) * k, a.from.y + (1.2 - a.from.y) * k + arc, a.from.z + (a.to.z - a.from.z) * k);
      const d = p.clone().sub(a.last);
      if (d.lengthSq() < 1e-6) d.set(a.to.x - a.from.x, 1, a.to.z - a.from.z);
      Q.setFromUnitVectors(AHEAD, d.normalize());
      a.last.copy(p);
      this.shafts.setMatrixAt(n++, M.compose(p, Q, S));
    }
    this.shafts.count = n;
    this.shafts.instanceMatrix.needsUpdate = true;
    for (const c of this.crowds) c?.flush();
    this.archers?.flush();
    this.dots.flush();
  }

  /** the gates stand open by day, and at night only for somebody coming through */
  gate(hour: number) {
    if (!this.active && hour > 5.5 && hour < 20) return 1;
    const by = (p: THREE.Vector3) => Math.abs(p.x - GATE_X) < 4 && Math.abs(p.z - WALL_Z) < 17;
    return this.folk.traffic.rides.some((r) => by(r.pos)) ? 1 : 0;
  }
  /** planks the menders could use */
  get planks() {
    return this.plan.list.reduce((a, b) => a + (SPEC[b.kind].room ? b.stock.plank : 0), 0);
  }
  /** the stretch a tap was meant for */
  touched(p: THREE.Vector3) {
    const i = pieceAt(p.x, p.z);
    return i >= 0 && !PIECES[i].safe ? i : -1;
  }
}
