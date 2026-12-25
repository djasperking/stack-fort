import * as THREE from 'three';
import { zombieGeometries, dogGeometry, bearGeometry, patchZombieMaterial } from './characters';
import { rand, pick, dampAngle } from './util';
import { kit, type Baked, type ClipKey } from './kit';

/** One instanced mesh drawing every zombie that uses one baked model. */
export class Crowd {
  mesh: THREE.InstancedMesh;
  vat: THREE.InstancedBufferAttribute;
  n = 0;
  constructor(readonly b: Baked, readonly max: number, scene: THREE.Scene) {
    this.vat = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.vat.setUsage(THREE.DynamicDrawUsage);
    const geo = b.geo.clone();
    geo.setAttribute('aVat', this.vat);
    this.mesh = new THREE.InstancedMesh(geo, b.mat, max);
    this.mesh.customDepthMaterial = b.depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, c);
    scene.add(this.mesh);
  }
  /** Put one zombie in: clip, how far through it (0..1, wraps for loops), its matrix and tint. */
  add(clip: ClipKey, u: number, m: THREE.Matrix4, c: THREE.Color) {
    if (this.n >= this.max) return;
    const cl = this.b.clips[clip];
    let fa: number, fb: number, t: number;
    if (cl.loop) {
      const x = (((u % 1) + 1) % 1) * cl.n;
      fa = Math.floor(x);
      fb = (fa + 1) % cl.n;
      t = x - fa;
    } else {
      const x = Math.min(1, Math.max(0, u)) * (cl.n - 1);
      fa = Math.floor(x);
      fb = Math.min(cl.n - 1, fa + 1);
      t = x - fa;
    }
    const a = this.vat.array as Float32Array, i = this.n++;
    a[i * 4] = cl.start + fa;
    a[i * 4 + 1] = cl.start + fb;
    a[i * 4 + 2] = t;
    this.mesh.setMatrixAt(i, m);
    this.mesh.setColorAt(i, c);
  }
  flush() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.vat.needsUpdate = true;
    this.n = 0;
  }
}

export const ZKind = { Walker: 0, Brute: 1, Giant: 2, Dog: 3, Wolf: 4, Bear: 5 } as const;
export type ZKind = (typeof ZKind)[keyof typeof ZKind];

export interface Zed {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  kind: ZKind;
  /** the wave's boss */
  boss: boolean;
  skinC: number;
  shirtC: number;
  scale: number;
  /** >0 while falling over */
  dying: number;
  phase: number;
  /** where along the fence this one is heading */
  tx: number;
  inside: boolean;
  /** bricks already flying at it */
  incoming: number;
  surge: boolean;
  hitFlash: number;
  /** walking this frame (legs swing) */
  moving: boolean;
  /** leaning on the fence (arms pound it) */
  atFence: boolean;
  /** which of the zombie models an ordinary walker wears */
  look: number;
  /** which wall it attacks: 0 north, 1 west (out of the pond), 2 east */
  side: number;
  /** metres still to go to its wall */
  gap: number;
  /** running the last stretch at the wall */
  sprint: boolean;
  /** will try to climb a wall that is not stone */
  climber: boolean;
  climbT: number;
  /** 0..1 while going up and over the wall */
  climbing: number;
  /** >0 while reeling from a hit */
  stagger: number;
  /** 0..1 rising out of the pond */
  rise: number;
}

/** The west wall, and the way into the fort from each side. */
export const WEST_X = -9;
const INWARD = [[0, 1], [1, 0], [-1, 0]];

/** How deep the pond is at (x, z): zombies wade through it waist-deep, shallower near the bank. */
function wade(x: number, z: number) {
  const e = ((x + 19.5) / 8) ** 2 + ((z + 3) / 10.8) ** 2;
  return e < 1 ? Math.min(0.85, (1 - e) * 3) : 0;
}

const SHIRTS = [0x5b84e8, 0xd95454, 0x4fae66, 0xdca43b, 0x9566cc, 0x6f7c8c, 0xd7dde4, 0x3c9ea0, 0xe07fb0, 0x8c6a4a];
const MAX = 560;
const MAXD = 200;
const MAXB = 40;
/** per kind: scale, health, speed, skin tint */
const BEAST: Record<number, [() => number, number, () => number, number]> = {
  3: [() => rand(1.0, 1.2), 2, () => rand(2.3, 2.9), 0xffffff],
  4: [() => rand(1.3, 1.45), 6, () => rand(2.7, 3.2), 0xc4ccd6],
  5: [() => rand(1.9, 2.15), 75, () => rand(1.3, 1.6), 0xffffff],
};

/** The horde outside the fence: hundreds of zombies, drawn as two instanced meshes. */
export class Horde {
  list: Zed[] = [];
  body: THREE.InstancedMesh;
  shirt: THREE.InstancedMesh;
  dogs: THREE.InstancedMesh;
  bears: THREE.InstancedMesh;
  minX = -8.6;
  maxX = 8.6;
  readonly fenceZ = -12;
  readonly backZ = -33;
  /** a gap in the fence, if it has been broken */
  breach: { x: number; w: number } | null = null;
  /** how many are leaning on the fence right now */
  pressing = 0;
  pressX = 0;
  /** tar pits: anything walking through moves at a crawl */
  slow: { x0: number; x1: number; z0: number; z1: number }[] = [];
  /** the east wall line (moves as yards open) */
  eastX = 9;
  /** false once the walls are stone: nothing can climb them */
  climbable = true;

  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private grid = new Map<number, number[]>();
  private anim: THREE.InstancedBufferAttribute;
  private dogAnim: THREE.InstancedBufferAttribute;
  private bearAnim: THREE.InstancedBufferAttribute;
  private t = 0;
  /** the real models, when they loaded: walkers (two looks), brutes and giants, dogs and wolves */
  private crowds: Crowd[] | null = null;

  constructor(scene: THREE.Scene) {
    const g = zombieGeometries();
    // per-zombie animation: walk phase, walk amount, arm pound, head loll
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.anim.setUsage(THREE.DynamicDrawUsage);
    g.body.setAttribute('aAnim', this.anim);
    g.shirt.setAttribute('aAnim', this.anim);
    this.body = new THREE.InstancedMesh(g.body, patchZombieMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })), MAX);
    this.shirt = new THREE.InstancedMesh(g.shirt, patchZombieMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), MAX);
    for (const m of [this.body, this.shirt]) {
      m.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
    // zombie dogs: their own mesh and animation
    this.dogAnim = new THREE.InstancedBufferAttribute(new Float32Array(MAXD * 4), 4);
    this.dogAnim.setUsage(THREE.DynamicDrawUsage);
    const dg = dogGeometry();
    dg.setAttribute('aAnim', this.dogAnim);
    this.dogs = new THREE.InstancedMesh(dg, patchZombieMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), MAXD);
    this.dogs.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    this.dogs.castShadow = this.dogs.receiveShadow = true;
    this.dogs.frustumCulled = false;
    this.dogs.count = 0;
    this.dogs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.dogs);
    // instance colours must exist before first draw
    for (let i = 0; i < MAX; i++) {
      this.body.setColorAt(i, this.c.set(0xffffff));
      this.shirt.setColorAt(i, this.c.set(pick(SHIRTS)));
    }
    for (let i = 0; i < MAXD; i++) this.dogs.setColorAt(i, this.c.set(0xffffff));
    // zombie bears
    this.bearAnim = new THREE.InstancedBufferAttribute(new Float32Array(MAXB * 4), 4);
    this.bearAnim.setUsage(THREE.DynamicDrawUsage);
    const bg = bearGeometry();
    bg.setAttribute('aAnim', this.bearAnim);
    this.bears = new THREE.InstancedMesh(bg, patchZombieMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })), MAXB);
    this.bears.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    this.bears.castShadow = this.bears.receiveShadow = true;
    this.bears.frustumCulled = false;
    this.bears.count = 0;
    this.bears.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.bears);
    for (let i = 0; i < MAXB; i++) this.bears.setColorAt(i, this.c.set(0xffffff));
    if (kit.walker && kit.walker2 && kit.brute && kit.boss && kit.dog) {
      // walkers: the cop or the girl; brutes and giants: the soldier; bosses: the parasite
      this.crowds = [
        new Crowd(kit.walker, MAX, scene),
        new Crowd(kit.walker2, MAX, scene),
        new Crowd(kit.brute, MAX, scene),
        new Crowd(kit.dog, MAXD, scene),
        new Crowd(kit.boss, 12, scene),
      ];
    }
  }

  get alive() {
    let n = 0;
    for (const z of this.list) if (!z.dying) n++;
    return n;
  }

  spawn(kind: ZKind = ZKind.Walker, surge = false, near = false, side = 0) {
    if (this.list.length >= MAX) return null;
    const beast = BEAST[kind];
    if ((kind === ZKind.Dog || kind === ZKind.Wolf) && this.list.filter((q) => q.kind === ZKind.Dog || q.kind === ZKind.Wolf).length >= MAXD) return null;
    if (kind === ZKind.Bear && this.list.filter((q) => q.kind === ZKind.Bear).length >= MAXB) return null;
    const scale = beast ? beast[0]() : kind === ZKind.Giant ? 2.4 : kind === ZKind.Brute ? 1.4 : rand(1.0, 1.15);
    const hp = beast ? beast[1] : kind === ZKind.Giant ? 160 : kind === ZKind.Brute ? 12 : 3;
    const z: Zed = {
      x: side === 1 ? rand(-21, -15) : side === 2 ? this.eastX + rand(11, 15) : rand(this.minX + 0.5, this.maxX - 0.5),
      z: side ? rand(-9.5, 3.5) : near ? rand(this.fenceZ - 14, this.fenceZ - 1) : rand(this.backZ + 6, this.backZ + 10),
      yaw: 0,
      speed: beast ? beast[2]() : kind === ZKind.Giant ? 0.75 : kind === ZKind.Brute ? rand(0.8, 0.95) : rand(0.85, 1.35) * (surge ? 1.1 : 1),
      hp,
      maxHp: hp,
      kind,
      boss: false,
      skinC: beast ? beast[3] : kind === ZKind.Walker ? 0xffffff : kind === ZKind.Giant ? 0xe0a090 : 0xd6c2b2,
      shirtC: kind === ZKind.Giant ? 0x1e1a1a : kind === ZKind.Brute ? 0x8e2a2a : pick(SHIRTS),
      scale,
      dying: 0,
      phase: rand(0, 10),
      tx: side ? rand(-10.8, 4.8) : rand(this.minX + 0.6, this.maxX - 0.6),
      inside: false,
      incoming: 0,
      surge,
      hitFlash: 0,
      moving: true,
      atFence: false,
      look: Math.random() < 0.55 ? 0 : 1,
      side,
      gap: 99,
      sprint: false,
      climber: kind === ZKind.Walker && Math.random() < 0.3,
      climbT: 0,
      climbing: 0,
      stagger: 0,
      // the west ones wade up out of the pond
      rise: side === 1 ? 0 : 1,
    };
    this.list.push(z);
    return z;
  }

  /** Damage everything within r of (x, z). Returns the ones that died. */
  hitAt(x: number, z: number, r: number, dmg: number, mult?: (q: Zed) => number) {
    const dead: Zed[] = [];
    for (const q of this.list) {
      if (q.dying) continue;
      const rr = r + q.scale * 0.25;
      const dx = q.x - x, dz = q.z - z;
      if (dx * dx + dz * dz > rr * rr) continue;
      q.hp -= dmg * (mult ? mult(q) : 1);
      q.hitFlash = 0.15;
      if (q.hp > 0) this.knock(q, dmg);
      if (q.hp <= 0) {
        q.dying = 0.001;
        dead.push(q);
        // knocked back away from the hit
        const d = Math.hypot(dx, dz) || 1;
        q.x += (dx / d) * 0.3;
        q.z += (dz / d) * 0.3;
      }
    }
    return dead;
  }

  /** Damage everything along a line (a ballista bolt goes straight through). */
  hitLine(x0: number, z0: number, x1: number, z1: number, w: number, dmg: number, mult?: (q: Zed) => number) {
    const dead: Zed[] = [];
    const lx = x1 - x0, lz = z1 - z0, l2 = lx * lx + lz * lz || 1;
    for (const q of this.list) {
      if (q.dying) continue;
      const t = Math.max(0, Math.min(1, ((q.x - x0) * lx + (q.z - z0) * lz) / l2));
      const dx = q.x - (x0 + lx * t), dz = q.z - (z0 + lz * t), rr = w + q.scale * 0.22;
      if (dx * dx + dz * dz > rr * rr) continue;
      q.hp -= dmg * (mult ? mult(q) : 1);
      q.hitFlash = 0.15;
      if (q.hp > 0) this.knock(q, dmg);
      if (q.hp <= 0) {
        q.dying = 0.001;
        dead.push(q);
      }
    }
    return dead;
  }

  /** A hit that does not kill: it reels and is shoved back from the wall (big ones barely move). */
  private knock(q: Zed, dmg: number) {
    if (q.climbing) return;
    const heavy = q.boss || q.kind === ZKind.Giant || q.kind === ZKind.Bear;
    const push = Math.min(heavy ? 0.15 : 0.9, dmg * (heavy ? 0.01 : 0.12));
    q.stagger = Math.max(q.stagger, heavy ? 0.12 : 0.38);
    if (q.inside) {
      q.x -= Math.sin(q.yaw) * push;
      q.z -= Math.cos(q.yaw) * push;
    } else {
      const [nx, nz] = INWARD[q.side];
      q.x -= nx * push;
      q.z -= nz * push;
    }
  }

  /** Damage everything inside a cone (flamethrower). */
  hitCone(x: number, z: number, fx: number, fz: number, range: number, cosHalf: number, dmg: number, mult?: (q: Zed) => number) {
    const dead: Zed[] = [];
    for (const q of this.list) {
      if (q.dying) continue;
      const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz);
      if (d > range || d < 0.01 || (dx * fx + dz * fz) / d < cosHalf) continue;
      q.hp -= dmg * (mult ? mult(q) : 1);
      q.hitFlash = 0.1;
      if (q.hp <= 0) {
        q.dying = 0.001;
        dead.push(q);
      }
    }
    return dead;
  }

  /** Best target for a thrower at (x, z): anything inside the fort first, then whoever is closest to the fence. */
  pickTarget(x: number, z: number, range: number) {
    let best: Zed | null = null, bestScore = -1e9;
    for (const q of this.list) {
      if (q.dying || q.incoming >= q.hp) continue;
      const d = Math.hypot(q.x - x, q.z - z);
      if (d > range) continue;
      const score = q.inside ? 1000 - d : -q.gap * 2 - d * 0.25 + (q.kind === ZKind.Giant ? 6 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = q;
      }
    }
    return best;
  }

  private cell(x: number, z: number) {
    return (Math.floor(x / 0.9) + 500) * 10000 + (Math.floor(z / 0.9) + 500);
  }

  update(dt: number, player: { pos: THREE.Vector3 }, yard: { maxX: number }, onTouch: (z: Zed) => void) {
    const fz = this.fenceZ;
    const br = this.breach;
    this.pressing = 0;
    this.t += dt;
    let px = 0;

    const eastX = this.eastX;
    let insideNow = 0;
    for (const q of this.list) if (q.inside && !q.dying) insideNow++;

    for (const q of this.list) {
      if (q.dying) {
        q.dying += dt;
        continue;
      }
      q.hitFlash = Math.max(0, q.hitFlash - dt);
      if (q.rise < 1) q.rise = Math.min(1, q.rise + dt * 0.6);
      if (q.stagger > 0) {
        q.stagger -= dt;
        q.moving = false;
        continue;
      }
      const [nx, nz] = INWARD[q.side];
      if (q.climbing > 0) {
        // up and over the wall, dropping down on the inside
        q.climbing += dt / 1.4;
        q.x += nx * dt * 1.6;
        q.z += nz * dt * 1.6;
        q.moving = true;
        if (q.climbing >= 1) {
          q.climbing = 0;
          q.inside = true;
          q.atFence = false;
          insideNow++;
        }
        continue;
      }
      let sp = q.speed;
      if (q.inside) {
        // in the fort: run you down
        const dx = player.pos.x - q.x, dz = player.pos.z - q.z, d = Math.hypot(dx, dz);
        sp *= 1.55;
        q.sprint = true;
        q.moving = d > 0.05;
        if (q.moving) {
          const step = Math.min(d, sp * dt);
          q.x += (dx / d) * step;
          q.z += (dz / d) * step;
          q.yaw = dampAngle(q.yaw, Math.atan2(dx, dz), 6, dt);
          q.phase += dt * sp * (q.kind >= ZKind.Dog ? 5.5 : 4.2);
        }
        q.x = Math.max(-8.5, Math.min(yard.maxX - 0.3, q.x));
        q.z = Math.max(fz + 0.3, Math.min(5.4, q.z));
        if (Math.hypot(player.pos.x - q.x, player.pos.z - q.z) < 0.75 + q.scale * 0.15) onTouch(q);
        continue;
      }
      // outside: work along its own wall. u runs along the wall, w towards it; the wall is at W
      const s = q.side;
      let u = s === 0 ? q.x : q.z;
      let w = s === 0 ? q.z : s === 1 ? q.x : -q.x;
      const W = s === 0 ? fz : s === 1 ? WEST_X : -eastX;
      const lo = s === 0 ? this.minX : -11.4, hi = s === 0 ? this.maxX : 5.4;
      const gapOpen = s === 0 ? br : null;
      let tu: number, tw: number;
      if (gapOpen && Math.abs(u - gapOpen.x) < gapOpen.w + 1.5 && w > W - 4) {
        tu = gapOpen.x;
        tw = W + 3;
      } else {
        tu = q.tx;
        tw = W - 0.45;
      }
      const du = tu - u, dw = tw - w, d = Math.hypot(du, dw);
      q.gap = Math.max(0, W - w);
      // the last few metres they break into a run at the wall; before that, heavy lurching steps
      q.sprint = q.kind < ZKind.Dog && q.gap < 6 && q.gap > 0.9 && q.rise >= 1;
      if (q.kind < ZKind.Dog) sp *= q.sprint ? 1.75 : 0.65 + 0.7 * Math.max(0, Math.sin(q.phase * 0.5));
      if (q.rise < 1) sp *= 0.35;
      for (const sl of this.slow) if (q.x > sl.x0 && q.x < sl.x1 && q.z > sl.z0 && q.z < sl.z1) sp *= 0.3;
      q.moving = d > 0.05;
      if (q.moving) {
        const step = Math.min(d, sp * dt);
        u += (du / d) * step;
        w += (dw / d) * step;
        q.phase += dt * sp * (q.kind === ZKind.Bear ? 3.2 : q.kind >= ZKind.Dog ? 5.5 : 4.2);
      } else {
        q.phase += dt * 1.5;
      }
      const canPass = !!gapOpen && Math.abs(u - gapOpen.x) < gapOpen.w;
      if (!canPass && w > W - 0.42 * q.scale) w = W - 0.42 * q.scale;
      if (canPass && w > W + 0.4) q.inside = true;
      q.atFence = w > W - 0.5 * q.scale - 0.15 && !canPass;
      if (s === 0 && w > W - 1.1 && !canPass) {
        this.pressing += q.kind === ZKind.Giant ? 8 : q.kind === ZKind.Brute ? 2 : 1;
        px += u;
      }
      u = Math.max(lo + 0.3, Math.min(hi - 0.3, u));
      // climbers haul themselves over a wall that is not stone
      if (q.atFence && q.climber && this.climbable) {
        q.climbT += dt;
        if (q.climbT > 3.5 && insideNow < 8) {
          q.climbing = 0.001;
          insideNow++;
        }
      }
      if (s === 0) {
        q.x = u;
        q.z = w;
      } else if (s === 1) {
        q.x = w;
        q.z = u;
      } else {
        q.x = -w;
        q.z = u;
      }
      // face where it is going, or the wall it is beating on
      const wx = s === 0 ? du : s === 1 ? dw : -dw, wz = s === 0 ? dw : du;
      const face = q.atFence || !q.moving ? Math.atan2(nx, nz) : Math.atan2(wx, wz);
      q.yaw = dampAngle(q.yaw, face, 5, dt);
    }
    this.pressX = this.pressing ? px / Math.max(1, this.pressing) : 0;
    this.separate();

    // remove fallen bodies
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].dying > 0.75) {
        const last = this.list.length - 1;
        if (i !== last) this.list[i] = this.list[last];
        this.list.pop();
      }
    }
    this.draw();
  }

  /** Push zombies apart so they pile up into a crowd instead of one spot. */
  private separate() {
    const grid = this.grid;
    grid.clear();
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      if (L[i].dying) continue;
      const k = this.cell(L[i].x, L[i].z);
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(i);
    }
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.dying) continue;
      const cx = Math.floor(a.x / 0.9), cz = Math.floor(a.z / 0.9);
      for (let ox = -1; ox <= 1; ox++)
        for (let oz = -1; oz <= 1; oz++) {
          const list = grid.get((cx + ox + 500) * 10000 + (cz + oz + 500));
          if (!list) continue;
          for (const j of list) {
            if (j <= i) continue;
            const b = L[j];
            const min = 0.34 * (a.scale + b.scale);
            const dx = b.x - a.x, dz = b.z - a.z;
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min || d2 < 1e-6) continue;
            const d = Math.sqrt(d2), push = (min - d) * 0.5;
            const nx = dx / d, nz = dz / d;
            const wa = b.scale / (a.scale + b.scale), wb = 1 - wa;
            a.x -= nx * push * wa * 2;
            a.z -= nz * push * wa * 2;
            b.x += nx * push * wb * 2;
            b.z += nz * push * wb * 2;
          }
        }
    }
  }

  private draw() {
    const { m4, q, e, p, s, c } = this;
    const white = new THREE.Color(0xffffff);
    let hi = 0, di = 0, bi = 0;
    const cr = this.crowds;
    for (const z of this.list) {
      const dog = z.kind >= ZKind.Dog;
      if (cr && z.kind !== ZKind.Bear) {
        // a real model: upright, its own animation does the walking, punching and falling
        const crowd = dog ? cr[3] : z.boss ? cr[4] : z.kind === ZKind.Walker ? cr[z.look] : cr[2];
        let sc = z.scale, clip: ClipKey, u: number, y = -(1 - z.rise) * 1.9 - (z.side === 1 && !z.inside ? wade(z.x, z.z) : 0);
        if (z.dying) {
          clip = 'death';
          u = z.dying / 0.5;
          if (z.dying > 0.5) sc *= Math.max(0.01, 1 - (z.dying - 0.5) / 0.25);
        } else if (z.climbing > 0) {
          clip = 'climb';
          u = z.climbing;
          y = Math.sin(Math.min(1, z.climbing) * Math.PI) * 1.5;
        } else if (z.stagger > 0) {
          clip = 'hit';
          u = 1 - z.stagger / 0.38;
        } else if (z.atFence) {
          clip = 'attack';
          u = this.t * (dog ? 1.6 : 0.9) + z.phase * 0.17;
        } else if (z.moving) {
          clip = dog || z.sprint ? 'run' : 'walk';
          u = z.phase / (Math.PI * 2) * (z.sprint && !dog ? 0.6 : 1);
        } else {
          clip = 'idle';
          u = this.t * 0.4 + z.phase * 0.1;
        }
        if (z.hitFlash > 0) sc *= 1.06;
        e.set(0, z.yaw, 0);
        q.setFromEuler(e);
        p.set(z.x, y, z.z);
        s.set(sc, sc, sc);
        m4.compose(p, q, s);
        // each one a slightly different shade of rot
        const shade = 0.78 + 0.22 * Math.abs(Math.sin(z.tx * 12.9898 + z.speed * 78.233));
        c.set(z.kind === ZKind.Wolf ? 0xaab4c0 : z.boss ? 0xffb0a0 : 0xffffff).multiplyScalar(z.boss ? 1 : shade);
        if (z.hitFlash > 0) c.multiplyScalar(2.6);
        crowd.add(clip, u, m4, c);
        continue;
      }
      const sw = Math.sin(z.phase);
      // lumbering: hunched forward, rolling side to side, shoving when at the fence
      const shove = z.atFence ? Math.max(0, Math.sin(this.t * (dog ? 9 : 5) + z.phase)) : 0;
      let tilt = dog ? -shove * 0.2 : 0.12 + shove * 0.18, roll = dog ? 0 : sw * 0.13, y = Math.abs(sw) * (dog ? 0.04 : 0.07) * z.scale, sc = z.scale;
      if (z.dying) {
        const t = Math.min(1, z.dying / 0.3);
        if (dog) roll = 1.5 * t;
        else tilt = -1.5 * t;
        y = 0;
        if (z.dying > 0.5) sc *= Math.max(0.01, 1 - (z.dying - 0.5) / 0.25);
      }
      if (z.hitFlash > 0) sc *= 1.06;
      e.set(tilt, z.yaw + (dog ? 0 : sw * 0.06), z.dying && !dog ? 0 : roll);
      q.setFromEuler(e);
      p.set(z.x, y - (1 - z.rise) * 2.2 - (z.side === 1 && !z.inside ? wade(z.x, z.z) : 0), z.z);
      s.set(sc, sc, sc);
      m4.compose(p, q, s);
      const flash = z.hitFlash > 0 ? 0.55 : 0;
      if (dog) {
        const bear = z.kind === ZKind.Bear;
        const i = bear ? bi : di;
        if (i >= (bear ? MAXB : MAXD)) continue;
        const a = (bear ? this.bearAnim : this.dogAnim).array as Float32Array;
        a[i * 4] = z.phase;
        a[i * 4 + 1] = z.dying ? 0 : z.moving ? 1 : 0.2;
        a[i * 4 + 2] = z.dying ? 0 : z.atFence ? Math.max(0, Math.sin(this.t * (bear ? 4 : 9) + z.phase)) : 0;
        a[i * 4 + 3] = this.t * (bear ? 3 : 9) + z.phase;
        const mesh = bear ? this.bears : this.dogs;
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, c.set(z.skinC).lerp(white, flash));
        if (bear) bi++;
        else di++;
      } else {
        const a = this.anim.array as Float32Array;
        a[hi * 4] = z.phase;
        a[hi * 4 + 1] = z.dying ? 0 : z.moving ? 1 : 0.25;
        a[hi * 4 + 2] = z.dying ? 0 : z.atFence ? Math.sin(this.t * 5 + z.phase) : Math.sin(z.phase * 0.3) * 0.25;
        a[hi * 4 + 3] = Math.sin(z.phase * 0.23) * 0.18;
        this.body.setMatrixAt(hi, m4);
        this.shirt.setMatrixAt(hi, m4);
        this.body.setColorAt(hi, c.set(z.skinC).lerp(white, flash));
        this.shirt.setColorAt(hi, c.set(z.shirtC).lerp(white, flash));
        hi++;
      }
    }
    if (cr) for (const k of cr) k.flush();
    this.body.count = this.shirt.count = hi;
    this.dogs.count = di;
    this.bears.count = bi;
    for (const m of [this.body, this.shirt, this.dogs, this.bears]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
    this.anim.needsUpdate = true;
    this.dogAnim.needsUpdate = true;
    this.bearAnim.needsUpdate = true;
  }
}
