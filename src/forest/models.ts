/**
 * Timber Camp models: pines, saw benches, conveyor belts, trucks, forklifts, the crew bus,
 * the warehouse and the furniture factory. All built from simple shapes and the shared wood,
 * bark and steel surfaces.
 */
import * as THREE from 'three';
import { itemMesh } from '../game/items';
import { surface } from '../game/surfaces';
import { buildWorker, roleOf, type Rig } from '../game/characters';
import { mat, rbox, clamp, canvasTex, seeded, roundRect, mergeByMaterial } from '../game/util';

export const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);

let woodM: THREE.Material | null = null;
/** sawn boards, with the shared wood-grain surface */
export function wood() {
  return (woodM ??= surface(new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.9 }), 'plank'));
}

function adder(g: THREE.Object3D) {
  return (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
}

/* ------------------------------------------------------------------ pines */

/** Pine needles painted on a canvas: dark green with lighter strokes. */
function needleTexture() {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = '#2d4a2a';
    c.fillRect(0, 0, 256, 256);
    const r = seeded(5);
    for (let i = 0; i < 2600; i++) {
      const x = r() * 256, y = r() * 256, l = 6 + r() * 12;
      const g = 60 + r() * 70;
      c.strokeStyle = `rgba(${g * 0.55},${g + 30},${g * 0.5},${0.35 + r() * 0.4})`;
      c.lineWidth = 1 + r();
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (r() - 0.5) * 6, y + l);
      c.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

let pine: { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry; bark: THREE.Material; needles: THREE.Material } | null = null;
/** A pine: a tapering trunk and five drooping tiers of needles. Geometry stands at the origin. */
export function pineParts() {
  if (pine) return pine;
  const trunk = new THREE.CylinderGeometry(0.13, 0.27, 4.6, 10).translate(0, 2.3, 0);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (let i = 0; i < 5; i++) {
    const k = i / 4;
    const r = 1.7 - k * 1.15, h = 1.5 - k * 0.35;
    const c = new THREE.ConeGeometry(r, h, 11, 2, true).translate(0, 1.9 + i * 0.82, 0);
    // droop the outer rim and roughen it so tiers do not look like perfect cones
    const p = c.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), z = p.getZ(j), d = Math.hypot(x, z);
      const wob = 1 + Math.sin(Math.atan2(z, x) * 5 + i * 1.7) * 0.08;
      p.setXYZ(j, x * wob, p.getY(j) - (d / r) * 0.22, z * wob);
    }
    c.computeVertexNormals();
    const n = c.toNonIndexed();
    pos.push(...(n.attributes.position.array as Float32Array));
    nor.push(...(n.attributes.normal.array as Float32Array));
    uv.push(...(n.attributes.uv.array as Float32Array));
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const bark = surface(new THREE.MeshStandardMaterial({ color: 0xcfb69a, roughness: 0.95 }), 'bark');
  const needles = new THREE.MeshStandardMaterial({ map: needleTexture(), roughness: 0.9, side: THREE.DoubleSide });
  needles.name = 'needles';
  return (pine = { trunk, leaves, bark, needles });
}

/* ------------------------------------------------------------------ signs over heads */

/** A small sign: a few words and, if given, a patience bar that runs from green to red. */
export class Tag {
  sprite: THREE.Sprite;
  private c: HTMLCanvasElement;
  private tex: THREE.CanvasTexture;
  private key = '';
  constructor(scene: THREE.Scene, w = 1.25) {
    this.c = document.createElement('canvas');
    this.c.width = 192;
    this.c.height = 72;
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, transparent: true }));
    this.sprite.scale.set(w, w * 0.375, 1);
    this.sprite.renderOrder = 6;
    scene.add(this.sprite);
  }
  draw(text: string, p: number | null, color = '#ffffff', plate = true) {
    const q = p === null ? -1 : Math.round(clamp(p, 0, 1) * 24);
    const key = `${text}|${q}|${color}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.c.getContext('2d')!;
    c.clearRect(0, 0, 192, 72);
    if (plate) {
      c.fillStyle = 'rgba(14, 16, 20, 0.78)';
      roundRect(c, 4, 4, 184, 64, 14);
      c.fill();
    }
    let fs = 32;
    c.font = `800 ${fs}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
    while (c.measureText(text).width > 172 && fs > 18) c.font = `800 ${--fs}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (!plate) {
      c.lineWidth = 6;
      c.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      c.strokeText(text, 96, 37);
    }
    c.fillStyle = color;
    c.fillText(text, 96, p === null ? 37 : 28);
    if (p !== null) {
      c.fillStyle = 'rgba(255, 255, 255, 0.15)';
      roundRect(c, 20, 48, 152, 10, 5);
      c.fill();
      if (q > 0) {
        c.fillStyle = `hsl(${(q / 24) * 115}, 75%, 50%)`;
        roundRect(c, 20, 48, Math.max(10, (152 * q) / 24), 10, 5);
        c.fill();
      }
    }
    this.tex.needsUpdate = true;
  }
  dispose() {
    this.sprite.removeFromParent();
    this.tex.dispose();
    this.sprite.material.dispose();
  }
}

/** A big painted sign board (for the warehouse and the factory). */
export function signBoard(text: string, w: number, h: number) {
  const tex = canvasTex(512, Math.round((512 * h) / w), (c) => {
    c.fillStyle = '#2a2e34';
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.fillStyle = '#ffd98a';
    c.font = `800 ${Math.round(c.canvas.height * 0.62)}px 'Barlow Condensed', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 256, c.canvas.height * 0.54);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}

/* ------------------------------------------------------------------ the saw bench */

/**
 * An open-air saw bench, built along +x with the blade at the origin: a roller table, a big guarded
 * blade, a motor with a belt and a control box. The log runs from -x to +x.
 */
export function buildSawBench() {
  const g = new THREE.Group();
  const add = adder(g);
  const steel = mat(0x7a828c, 0.45, 0.3), dark = mat(0x3a3d42, 0.6, 0.25), orange = mat(0xe07a1f, 0.5, 0.1), yellow = mat(0xe8b923, 0.55, 0.05);
  add(rbox(6.4, 0.1, 2.6, 0.02), wood(), 0, 0.05, 0);
  for (const z of [-0.36, 0.36]) {
    add(rbox(5.4, 0.1, 0.08, 0.01), steel, 0, 0.88, z);
    for (const x of [-2.5, -1.2, 1.2, 2.5]) add(rbox(0.08, 0.8, 0.08, 0.01), steel, x, 0.45, z);
  }
  // rollers the log rides on (they turn while a log goes through)
  const rollers: THREE.Mesh[] = [];
  for (let x = -2.45; x <= 2.5; x += 0.42) {
    if (Math.abs(x) < 0.4) continue;
    const r = add(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 10), mat(0xb0b6be, 0.35, 0.35), x, 0.9, 0);
    r.rotation.x = Math.PI / 2;
    r.userData.keep = true;
    rollers.push(r);
  }
  // the blade stands up through a slot in the table
  const blade = new THREE.Group();
  blade.position.set(0, 0.72, 0);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.025, 40), mat(0xd8dde3, 0.3, 0.35));
  disc.rotation.x = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 16), dark);
  hub.rotation.x = Math.PI / 2;
  blade.add(disc, hub);
  for (let i = 0; i < 30; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.09, 4), mat(0xb8bec6, 0.3, 0.4));
    const a = (i / 30) * Math.PI * 2;
    tooth.position.set(Math.cos(a) * 0.65, Math.sin(a) * 0.65, 0);
    tooth.rotation.z = a - Math.PI / 2;
    blade.add(tooth);
  }
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(rbox(0.9, 0.05, 0.03, 0.005), mat(0x5a6068, 0.4, 0.3));
    s.rotation.z = (i * Math.PI) / 3;
    blade.add(s);
  }
  blade.traverse((o) => {
    o.userData.keep = true;
    o.castShadow = true;
  });
  g.add(blade);
  // orange guard: an arch over the blade, open at the sides so the cut shows
  for (const z of [-0.07, 0.07]) {
    const guard = add(new THREE.TorusGeometry(0.76, 0.035, 6, 28, Math.PI * 0.8), orange, 0, 0.72, z);
    guard.rotation.z = Math.PI * 0.1;
  }
  const motor = add(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 16), yellow, -0.7, 0.3, 0.6);
  motor.rotation.x = Math.PI / 2;
  const belt = add(rbox(0.06, 0.7, 0.04, 0.01), dark, -0.35, 0.5, 0.45);
  belt.rotation.z = -0.95;
  add(rbox(0.06, 0.95, 0.06, 0.01), steel, -1.6, 0.5, 0.75);
  add(rbox(0.3, 0.4, 0.18, 0.03), yellow, -1.6, 1.15, 0.75);
  const btn = add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), mat(0xd02020, 0.4, 0, 0xa00000, 0.4), -1.6, 1.2, 0.85);
  btn.rotation.x = Math.PI / 2;
  mergeByMaterial(g);
  return { g, blade, rollers };
}

const cutMats = new Map<string, { log: THREE.Material[]; plank: THREE.Material }>();
/**
 * The log being cut and the planks coming out of it, clipped at the blade so the part before the blade
 * is still a log and the part past it is boards. `axis` is the way the log travels; `at` is the blade's
 * world coordinate along it.
 */
export function cutPieces(axis: 'x' | 'z', at: number) {
  const key = `${axis}${at}`;
  let m = cutMats.get(key);
  if (!m) {
    const n = axis === 'x' ? V(1, 0) : V(0, 0);
    if (axis === 'z') n.set(0, 0, 1);
    const before = new THREE.Plane(n.clone().negate(), at), after = new THREE.Plane(n.clone(), -at);
    // copies keep the wood-grain shader, which clone() leaves behind
    const copy = (src: THREE.Material, p: THREE.Plane) => {
      const c = src.clone();
      c.onBeforeCompile = src.onBeforeCompile;
      c.customProgramCacheKey = src.customProgramCacheKey;
      c.clippingPlanes = [p];
      return c;
    };
    m = {
      log: (itemMesh('log').material as THREE.Material[]).map((x) => copy(x, before)),
      plank: copy(itemMesh('plank').material as THREE.Material, after),
    };
    cutMats.set(key, m);
  }
  const log = itemMesh('log');
  log.material = m.log;
  const planks = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const p = itemMesh('plank');
    p.material = m.plank;
    p.scale.set(0.9, 1, 1.15);
    p.position.y = -0.08 + i * 0.075;
    planks.add(p);
  }
  if (axis === 'z') log.rotation.y = planks.rotation.y = Math.PI / 2;
  log.visible = planks.visible = false;
  return { log, planks };
}

/* ------------------------------------------------------------------ conveyor belts */

let beltTex: THREE.Texture | null = null;
function beltTexture() {
  if (beltTex) return beltTex;
  const t = canvasTex(64, 64, (c) => {
    c.fillStyle = '#25272b';
    c.fillRect(0, 0, 64, 64);
    // raised chevron cleats so the movement shows
    c.strokeStyle = '#3d4046';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(4, 44);
    c.lineTo(32, 20);
    c.lineTo(60, 44);
    c.stroke();
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (beltTex = t);
}

export interface BeltItem {
  m: THREE.Object3D;
  s: number;
  k: string;
}

/**
 * A conveyor belt along a path of straight runs. Items ride it in order and queue up behind each other;
 * the one at the end waits until `accept` lets it off.
 */
export class Belt {
  items: BeltItem[] = [];
  len = 0;
  private segs: { a: THREE.Vector3; d: THREE.Vector3; s0: number; l: number }[] = [];
  private texs: THREE.Texture[] = [];
  moving = false;
  constructor(
    scene: THREE.Scene,
    pts: THREE.Vector3[],
    public speed = 2.2,
    public gap = 1.05,
    public h = 0.72,
    /** colours for a belt that should stand out: side rails, frame, and a tint for the belt itself */
    look?: { rail: number; frame: number; tint: number },
  ) {
    const steel = mat(look?.rail ?? 0x7a828c, 0.45, 0.3), dark = mat(look?.frame ?? 0x3a3d42, 0.6, 0.25);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = b.clone().sub(a).setY(0);
      const l = d.length();
      d.normalize();
      this.segs.push({ a, d, s0: this.len, l });
      this.len += l;
      const g = new THREE.Group();
      g.position.copy(a).add(b).multiplyScalar(0.5);
      g.rotation.y = Math.atan2(d.x, d.z);
      const add = adder(g);
      const t = beltTexture().clone();
      t.needsUpdate = true;
      t.repeat.set(1, l / 1.0);
      this.texs.push(t);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(0.9, l + 0.9), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, color: look?.tint ?? 0xffffff }));
      top.rotation.x = -Math.PI / 2;
      top.position.y = h;
      top.receiveShadow = true;
      g.add(top);
      add(rbox(0.9, 0.12, l + 0.9, 0.02), dark, 0, h - 0.08, 0);
      for (const x of [-0.5, 0.5]) add(rbox(0.06, 0.14, l + 0.9, 0.01), steel, x, h + 0.02, 0);
      for (let z = -l / 2; z <= l / 2 + 0.01; z += 2.4) for (const x of [-0.42, 0.42]) add(rbox(0.07, h - 0.1, 0.07, 0.01), steel, x, (h - 0.1) / 2, z);
      mergeByMaterial(g);
      scene.add(g);
    }
  }

  /** a point on the belt, s metres from its start */
  at(s: number, out = new THREE.Vector3()) {
    const sg = this.seg(s);
    return out.copy(sg.a).addScaledVector(sg.d, clamp(s - sg.s0, 0, sg.l)).setY(this.h + 0.12);
  }

  private seg(s: number) {
    for (const sg of this.segs) if (s <= sg.s0 + sg.l + 1e-4) return sg;
    return this.segs[this.segs.length - 1];
  }

  /** how far along the belt a point on it is (for the runs along x or z) */
  sAt(p: THREE.Vector3) {
    let best = 0, bd = 1e9;
    for (const sg of this.segs) {
      const t = clamp(p.clone().sub(sg.a).dot(sg.d), 0, sg.l);
      const q = sg.a.clone().addScaledVector(sg.d, t);
      const d = q.distanceTo(p.clone().setY(sg.a.y));
      if (d < bd) {
        bd = d;
        best = sg.s0 + t;
      }
    }
    return best;
  }

  canInsert(s: number) {
    return this.items.every((it) => Math.abs(it.s - s) >= this.gap * 0.98);
  }

  insert(m: THREE.Object3D, k: string, s: number) {
    const it = { m, s, k };
    this.items.push(it);
    this.items.sort((a, b) => a.s - b.s);
    this.place(it);
    return it;
  }

  remove(it: BeltItem) {
    const i = this.items.indexOf(it);
    if (i >= 0) this.items.splice(i, 1);
  }

  private place(it: BeltItem) {
    this.at(it.s, it.m.position);
    const d = this.seg(it.s).d;
    it.m.rotation.set(0, Math.atan2(d.x, d.z), 0);
  }

  /** move everything along; `accept` says whether the item at the end can come off */
  update(dt: number, accept: (it: BeltItem) => boolean) {
    this.moving = false;
    let limit = this.len;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (i === this.items.length - 1 && it.s >= this.len - 0.02 && accept(it)) {
        this.items.splice(i, 1);
        limit = this.len;
        continue;
      }
      const s = Math.min(it.s + this.speed * dt, limit);
      if (s > it.s + 1e-4) this.moving = true;
      it.s = Math.max(it.s, s);
      this.place(it);
      limit = it.s - this.gap;
    }
    if (this.moving || !this.items.length) for (const t of this.texs) t.offset.y += (this.speed * dt) / 1.0;
  }
}

/* ------------------------------------------------------------------ vehicles */

export type Cargo = 'plank' | 'good' | 'log';
export interface TruckType {
  name: string;
  want: number;
  len: number;
  body: number;
  pat: number;
  cargo: Cargo;
  box?: boolean;
  semi?: boolean;
}
export const TRUCKS: TruckType[] = [
  { name: 'PICKUP', want: 12, len: 4.4, body: 0x2f6fa5, pat: 95, cargo: 'plank' },
  { name: 'FLATBED', want: 24, len: 6.2, body: 0xb8322a, pat: 130, cargo: 'plank' },
  { name: 'LORRY', want: 40, len: 8.4, body: 0xd9a21f, pat: 175, cargo: 'plank' },
  { name: 'TIMBER SEMI', want: 80, len: 11.5, body: 0x3a6b3a, pat: 240, cargo: 'plank', semi: true },
  { name: 'BOX VAN', want: 8, len: 6.2, body: 0xe8e4dc, pat: 140, cargo: 'good', box: true },
  { name: 'FURNITURE TRUCK', want: 18, len: 8.6, body: 0x6b4fa0, pat: 200, cargo: 'good', box: true },
  { name: 'LOG TRUCK', want: 30, len: 9.4, body: 0x5a3d24, pat: 190, cargo: 'log' },
];

/** A truck facing +x: cab at the front, a bed (or a closed box) behind. */
export function buildTruck(T: TruckType) {
  const L = T.len;
  const g = new THREE.Group();
  const add = adder(g);
  const paint = mat(T.body, 0.45, 0.3), black = mat(0x1d1f22, 0.85), chrome = mat(0xc0c4c8, 0.25, 0.9);
  const glass = mat(0x1e2a38, 0.08, 0.6), deckM = wood();
  const cabL = T.semi ? 2.3 : 1.7, gapL = T.semi ? 0.5 : 0.15;
  const bedL = L - cabL - gapL, bedX = -L / 2 + bedL / 2;
  add(rbox(L, 0.22, 1.5, 0.04), black, 0, 0.58, 0);
  const cabX = L / 2 - cabL / 2;
  add(rbox(cabL, T.semi ? 1.7 : 1.35, 2.0, 0.12), paint, cabX, T.semi ? 1.52 : 1.35, 0);
  add(rbox(0.05, 0.55, 1.7, 0.02), glass, L / 2 + 0.01, T.semi ? 1.9 : 1.66, 0);
  add(rbox(0.8, 0.45, 2.02, 0.02), glass, cabX + 0.15, T.semi ? 1.92 : 1.68, 0);
  add(rbox(0.05, 0.4, 1.3, 0.02), chrome, L / 2 + 0.02, 0.98, 0);
  add(rbox(0.14, 0.22, 2.04, 0.04), black, L / 2 + 0.04, 0.62, 0);
  for (const z of [-0.78, 0.78]) add(rbox(0.04, 0.16, 0.26, 0.02), mat(0xfff2c0, 0.3, 0, 0xfff2c0, 0.6), L / 2 + 0.03, 1.0, z);
  if (T.semi) for (const z of [-0.6, 0.6]) add(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), chrome, cabX - cabL / 2 - 0.05, 2.0, z);
  // the bed: a plank deck with low sides and a headboard; vans get a closed box over it
  add(rbox(bedL, 0.12, 2.0, 0.02), T.semi ? paint : deckM, bedX, 0.78, 0);
  if (T.box) {
    add(rbox(bedL, 2.0, 2.1, 0.05), paint, bedX, 1.84, 0);
    const stripe = add(rbox(bedL * 0.9, 0.18, 2.12, 0.01), mat(0x2a2e34, 0.6), bedX, 1.6, 0);
    stripe.castShadow = false;
  } else {
    for (const z of [-0.97, 0.97]) add(rbox(bedL, 0.34, 0.06, 0.01), paint, bedX, 1.0, z);
    add(rbox(0.06, 0.34, 2.0, 0.01), paint, -L / 2 + 0.03, 1.0, 0);
    add(rbox(0.08, 1.1, 2.0, 0.02), black, bedX + bedL / 2 + 0.04, 1.35, 0);
    if (T.semi) for (let x = -bedL / 2 + 1; x < bedL / 2; x += 2.2) for (const z of [-0.98, 0.98]) add(rbox(0.08, 1.0, 0.08, 0.01), black, bedX + x, 1.3, z);
  }
  const axles = T.semi
    ? [L / 2 - 1.0, L / 2 - 2.3, -L / 2 + 1.0, -L / 2 + 2.1, -L / 2 + 3.2]
    : L > 8
      ? [L / 2 - 0.9, -L / 2 + 1.0, -L / 2 + 2.15]
      : [L / 2 - 0.85, -L / 2 + 1.0];
  const wheels: THREE.Object3D[] = [];
  for (const x of axles)
    for (const z of [-0.88, 0.88]) {
      const w = new THREE.Group();
      w.position.set(x, 0.42, z);
      const tyre = add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18), black, 0, 0, 0, w);
      tyre.rotation.x = Math.PI / 2;
      const hub = add(new THREE.CylinderGeometry(0.2, 0.2, 0.32, 10), chrome, 0, 0, 0, w);
      hub.rotation.x = Math.PI / 2;
      g.add(w);
      wheels.push(w);
    }
  const bedG = new THREE.Group();
  bedG.position.set(bedX, 0.84, 0);
  bedG.visible = !T.box;
  g.add(bedG);
  return { g, bedG, bedL, bedX, wheels };
}

/** One of the cast at the wheel: hips and knees bent, hands forward. False when the people did not load. */
function seatDriver(g: THREE.Group) {
  const rig = buildWorker(roleOf('driver'));
  if (!rig.person || !rig.bone) return false;
  rig.mix?.stopAllAction();
  rig.root.updateMatrixWorld(true);
  const turn = (name: string, x: number, y: number) => {
    const b = rig.bone!(name), w = b.getWorldQuaternion(new THREE.Quaternion()), up = b.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(up.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, 'XYZ')).multiply(w)));
    b.updateMatrixWorld(true);
  };
  for (const [s, k] of [['Left', 1], ['Right', -1]] as const) {
    turn(`${s}UpLeg`, -1.45, 0);
    turn(`${s}Leg`, 1.35, 0);
    turn(`${s}Arm`, 0.6, -1.25 * k);
  }
  rig.root.position.set(0, 0.1, -0.42);
  g.add(rig.root);
  return true;
}

/** A yellow forklift facing +z, with a seated driver and a fork carriage that lifts. */
export function buildForklift() {
  const g = new THREE.Group();
  const add = adder(g);
  const yellow = mat(0xf0b419, 0.5, 0.2), dark = mat(0x26282c, 0.7, 0.4), black = mat(0x151617, 0.85), steel = mat(0x8a9098, 0.4, 0.4);
  add(rbox(1.15, 0.6, 1.7, 0.1), yellow, 0, 0.58, -0.1);
  add(rbox(1.15, 0.6, 0.38, 0.1), dark, 0, 0.78, -0.98);
  add(rbox(0.5, 0.12, 0.45, 0.03), black, 0, 0.93, -0.35);
  add(rbox(0.5, 0.45, 0.1, 0.03), black, 0, 1.16, -0.6);
  for (const x of [-0.52, 0.52]) for (const z of [0.45, -0.75]) add(rbox(0.06, 1.25, 0.06, 0.01), dark, x, 1.5, z);
  add(rbox(1.15, 0.06, 1.3, 0.02), dark, 0, 2.12, -0.15);
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), mat(0xff8a1a, 0.4, 0, 0xff6a00, 0.8), 0, 2.2, -0.6);
  const wheel = add(new THREE.TorusGeometry(0.14, 0.02, 6, 16), black, 0, 1.18, 0.12);
  wheel.rotation.x = -0.9;
  // a simple seated driver in a hard hat and a hi-vis vest
  const seated = seatDriver(g);
  const doll = seated ? new THREE.Group() : g;
  add(rbox(0.42, 0.5, 0.26, 0.08), mat(0xff7417, 0.7), 0, 1.25, -0.38, doll);
  add(new THREE.SphereGeometry(0.13, 12, 10), mat(0xd9a27a, 0.8), 0, 1.65, -0.36, doll);
  add(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xffcb2e, 0.5), 0, 1.7, -0.36, doll);
  for (const x of [-0.25, 0.25]) {
    const arm = add(rbox(0.1, 0.42, 0.1, 0.03), mat(0x4d6a8a, 0.8), x, 1.25, -0.12, doll);
    arm.rotation.x = -1.0;
  }
  // the mast and the fork carriage
  for (const x of [-0.3, 0.3]) add(rbox(0.08, 2.0, 0.1, 0.01), steel, x, 1.1, 0.82);
  add(rbox(0.7, 0.08, 0.1, 0.01), steel, 0, 2.08, 0.82);
  const carriage = new THREE.Group();
  carriage.position.set(0, 0.14, 0.9);
  g.add(carriage);
  add(rbox(0.75, 0.45, 0.05, 0.01), dark, 0, 0.24, 0, carriage);
  for (const x of [-0.22, 0.22]) add(rbox(0.1, 0.05, 1.0, 0.01), steel, x, 0, 0.5, carriage);
  const wheels: THREE.Object3D[] = [];
  for (const [z, r] of [[0.45, 0.32], [-0.8, 0.26]])
    for (const x of [-0.5, 0.5]) {
      const w = new THREE.Group();
      w.position.set(x, r, z);
      const tyre = add(new THREE.CylinderGeometry(r, r, 0.22, 16), black, 0, 0, 0, w);
      tyre.rotation.z = Math.PI / 2;
      g.add(w);
      wheels.push(w);
    }
  return { g, carriage, wheels };
}

/** The crew bus that brings new workers, facing +x. */
export function buildBus() {
  const g = new THREE.Group();
  const add = adder(g);
  const white = mat(0xeeeae2, 0.45, 0.2), blue = mat(0x2a5a9a, 0.45, 0.2), glass = mat(0x1e2a38, 0.08, 0.6), black = mat(0x1d1f22, 0.85);
  add(rbox(7.0, 2.3, 2.3, 0.25), white, 0, 1.65, 0);
  add(rbox(7.04, 0.3, 2.34, 0.02), blue, 0, 1.0, 0);
  add(rbox(6.0, 0.7, 2.34, 0.05), glass, -0.3, 2.15, 0);
  add(rbox(0.05, 1.0, 2.0, 0.02), glass, 3.51, 2.05, 0);
  const sign = signBoard('CREW BUS', 2.2, 0.4);
  sign.position.set(0, 2.65, 1.18);
  g.add(sign);
  const sign2 = sign.clone();
  sign2.position.z = -1.18;
  sign2.rotation.y = Math.PI;
  g.add(sign2);
  const wheels: THREE.Object3D[] = [];
  for (const x of [2.3, -2.3])
    for (const z of [-1.0, 1.0]) {
      const w = new THREE.Group();
      w.position.set(x, 0.45, z);
      const tyre = add(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 18), black, 0, 0, 0, w);
      tyre.rotation.x = Math.PI / 2;
      g.add(w);
      wheels.push(w);
    }
  return { g, wheels };
}

/* ------------------------------------------------------------------ buildings */

/** A wooden crate of furniture, sized to ride a belt or a forklift. */
export function crateMesh() {
  const g = new THREE.Mesh(rbox(0.7, 0.5, 0.55, 0.03), mat(0xb07a45, 0.85));
  g.castShadow = g.receiveShadow = true;
  return g;
}

/**
 * The warehouse: a concrete floor, low walls with a door in the north and south sides, openings in the
 * west wall for the belts and four dock doors in the east wall, an open roof frame so the stock shows,
 * and pallet racks. Spans x 26..40, z 20..36.
 */
export function buildWarehouse() {
  const g = new THREE.Group();
  const add = adder(g);
  const concrete = mat(0x9a9890, 0.95), wall = mat(0x8a5a3a, 0.85), steel = mat(0x5a6470, 0.5, 0.3), orange = mat(0xd8641c, 0.55);
  add(rbox(14, 0.12, 16, 0.02), concrete, 33, 0.06, 28);
  const H = 2.4;
  // north wall with a door at x 31..35 and a gap at 26..27.2 for the log belt; south wall with a door at 31..35
  add(rbox(3.8, H, 0.25, 0.03), wall, 29.1, H / 2, 20);
  add(rbox(5, H, 0.25, 0.03), wall, 28.5, H / 2, 36);
  for (const z of [20, 36]) add(rbox(5, H, 0.25, 0.03), wall, 37.5, H / 2, z);
  // west wall, with gaps for the belts (z 27.6, 34.5) and the west door (z 31)
  for (const [z0, z1] of [[20, 26.8], [28.4, 30], [32, 33.7]]) add(rbox(0.25, H, z1 - z0, 0.03), wall, 26, H / 2, (z0 + z1) / 2);
  add(rbox(0.25, H, 0.7, 0.03), wall, 26, H / 2, 35.65);
  // east wall: posts between four dock doors at z 22, 26, 30, 34
  for (const z of [20.2, 24, 28, 32, 35.8]) add(rbox(0.3, H + 0.6, 0.6, 0.03), wall, 40, (H + 0.6) / 2, z);
  for (const z of [22, 26, 30, 34]) {
    const lip = add(rbox(0.9, 0.1, 2.6, 0.02), orange, 40.4, 0.66, z);
    lip.castShadow = false;
  }
  // roof frame: steel trusses only, so you can see in
  for (let z = 20; z <= 36.01; z += 4) add(rbox(14.4, 0.16, 0.16, 0.02), steel, 33, H + 0.75, z);
  for (const x of [26, 33, 40]) add(rbox(0.16, 0.16, 16.2, 0.02), steel, x, H + 0.75, 28);
  for (const [x, z] of [[26, 20], [26, 36], [40, 20], [40, 36]]) add(rbox(0.2, H + 0.75, 0.2, 0.02), steel, x, (H + 0.75) / 2, z);
  // pallet racks between the dock aisles
  const slots: THREE.Vector3[] = [];
  for (const z of [24, 28, 32]) {
    for (const x of [27.6, 31.4]) for (const dz of [-0.6, 0.6]) add(rbox(0.08, 2.3, 0.08, 0.01), orange, x, 1.15, z + dz);
    for (const y of [0.25, 1.05, 1.85]) {
      for (const dz of [-0.6, 0.6]) add(rbox(3.9, 0.08, 0.08, 0.01), orange, 29.5, y, z + dz);
      for (const x of [28.25, 29.5, 30.75]) slots.push(V(x, z, y + 0.05));
    }
  }
  const sign = signBoard('WAREHOUSE', 5, 0.9);
  sign.position.set(33, H + 1.25, 19.85);
  sign.rotation.y = Math.PI;
  g.add(sign);
  const sign2 = signBoard('WAREHOUSE', 5, 0.9);
  sign2.position.set(33, H + 1.25, 36.15);
  g.add(sign2);
  mergeByMaterial(g);
  return { g, slots };
}

/** A bundle of boards strapped together, for the warehouse racks. */
export function bundleMesh() {
  const g = new THREE.Group();
  const b = new THREE.Mesh(rbox(1.1, 0.5, 1.0, 0.02), wood());
  b.position.y = 0.25;
  b.castShadow = b.receiveShadow = true;
  g.add(b);
  for (const x of [-0.3, 0.3]) {
    const s = new THREE.Mesh(rbox(0.05, 0.52, 1.02, 0.01), mat(0x2a2c30, 0.6));
    s.position.set(x, 0.25, 0);
    g.add(s);
  }
  return g;
}

/**
 * The furniture factory: a concrete hall with low walls and an open roof frame, and fifteen work benches.
 * Spans x -8..14, z 33..43; planks come in on the north side, crates leave on the east belt.
 */
export function buildFactory() {
  const g = new THREE.Group();
  const add = adder(g);
  const concrete = mat(0x9a9890, 0.95), brick = mat(0x9a4a3a, 0.85), steel = mat(0x5a6470, 0.5, 0.3);
  add(rbox(22, 0.12, 10, 0.02), concrete, 3, 0.06, 38);
  const H = 2.2;
  add(rbox(22, H, 0.25, 0.03), brick, 3, H / 2, 43);
  add(rbox(0.25, H, 10, 0.03), brick, -8, H / 2, 38);
  // north wall with an opening for the intake (x 0..6)
  add(rbox(8, H, 0.25, 0.03), brick, -4, H / 2, 33);
  add(rbox(8, H, 0.25, 0.03), brick, 10, H / 2, 33);
  // east wall with an opening for the belt
  add(rbox(0.25, H, 8.6, 0.03), brick, 14, H / 2, 38.7);
  for (let x = -8; x <= 14.01; x += 5.5) add(rbox(0.16, 0.16, 10.2, 0.02), steel, x, H + 0.8, 38);
  add(rbox(22.4, 0.16, 0.16, 0.02), steel, 3, H + 0.8, 33);
  add(rbox(22.4, 0.16, 0.16, 0.02), steel, 3, H + 0.8, 43);
  for (const [x, z] of [[-8, 33], [-8, 43], [14, 33], [14, 43]]) add(rbox(0.2, H + 0.8, 0.2, 0.02), steel, x, (H + 0.8) / 2, z);
  // benches: 5 across, 3 deep; the worker stands on the north side of each
  const seats: THREE.Vector3[] = [];
  const top = wood(), legs = mat(0x5a4632, 0.9), vice = mat(0x3a6ea5, 0.5, 0.2);
  for (const z of [36.2, 38.8, 41.4])
    for (const x of [-5, -1, 3, 7, 11]) {
      add(rbox(2.2, 0.08, 0.9, 0.02), top, x, 0.9, z);
      for (const dx of [-1, 1]) for (const dz of [-0.35, 0.35]) add(rbox(0.08, 0.86, 0.08, 0.01), legs, x + dx, 0.45, z + dz);
      add(rbox(0.22, 0.16, 0.2, 0.02), vice, x + 0.8, 1.0, z);
      // a half-built chair on each bench
      add(rbox(0.45, 0.06, 0.45, 0.01), top, x - 0.3, 1.2, z);
      for (const [cx, cz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) add(rbox(0.05, 0.3, 0.05, 0.01), legs, x - 0.3 + cx, 1.0, z + cz);
      seats.push(V(x, z - 0.8));
    }
  const sign = signBoard('FURNITURE FACTORY', 7, 0.8);
  sign.position.set(-4, H + 0.55, 32.85);
  sign.rotation.y = Math.PI;
  g.add(sign);
  mergeByMaterial(g);
  return { g, seats };
}

/** A pile of logs at the log drop, built up to the given count (max 30 shown). */
export function logPileSlots() {
  const out: THREE.Vector3[] = [];
  for (let row = 0; row < 4; row++) {
    const n = 4 - row;
    for (let layer = 0; layer < n; layer++) for (let k = 0; k < 2; k++) out.push(V(k * 1.0 - 0.5, (layer - (n - 1) / 2) * 0.32, 0.16 + row * 0.27));
  }
  return out;
}

/* ------------------------------------------------------------------ customers */

/** Travellers look different from your crew: a wide hat and a pack on the back. */
export function dressTraveller(rig: Rig) {
  // the cast already look like themselves
  if (rig.person) return;
  const felt = mat([0x4a3a2a, 0x2e3440, 0x5a4632, 0x3a4a3a][Math.floor(Math.random() * 4)], 0.95);
  const canvasMat = mat([0x8a7a5a, 0x6a5a48, 0x5a6a5a][Math.floor(Math.random() * 3)], 0.95);
  rig.root.updateMatrixWorld(true);
  const head = rig.bone?.('Head'), spine = rig.bone?.('Spine2');
  const rootK = rig.root.getWorldScale(new THREE.Vector3());
  const fix = (bone: THREE.Object3D, g: THREE.Object3D) => {
    const s = bone.getWorldScale(new THREE.Vector3());
    g.scale.setScalar(rootK.x / s.x);
    bone.add(g);
  };
  if (head) {
    const hat = new THREE.Group();
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.02, 18), felt);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.13, 14), felt);
    crown.position.y = 0.07;
    hat.add(brim, crown);
    hat.position.y = (0.17 / Math.max(1e-6, head.getWorldScale(new THREE.Vector3()).y)) * rootK.y;
    fix(head, hat);
  }
  if (spine) {
    const pack = new THREE.Group();
    const bag = new THREE.Mesh(rbox(0.32, 0.4, 0.18, 0.05), canvasMat);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 10), felt);
    roll.rotation.z = Math.PI / 2;
    roll.position.y = 0.24;
    pack.add(bag, roll);
    pack.position.z = (-0.17 / Math.max(1e-6, spine.getWorldScale(new THREE.Vector3()).z)) * rootK.z;
    fix(spine, pack);
  }
  rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
}
