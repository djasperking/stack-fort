/**
 * Firs and village houses, shared by the three games.
 *
 * A fir is a bark-covered trunk ringed by tiers of drooping boughs. Each bough is a folded card with a
 * picture of a real scanned fir on it (made by tools/trees.ts), so a whole tree costs about as much to draw
 * as the plain cones it replaced. The houses are simple shapes covered in scanned plaster, tile, slate and thatch.
 */
import { picture } from './files';
import { PHONE } from './device';
import * as THREE from 'three';
import { surface } from './surfaces';
import { mat, rbox, part, seeded, mergeByMaterial } from './util';

const load = (f: string, srgb: boolean, repeat = false) => {
  const t = picture(`fx/${f}.jpg`);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

/* ------------------------------------------------------------------ firs */

export interface Fir { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry; bark: THREE.Material; needles: THREE.Material }
let fir: Fir | null = null;

/** A fir about 5.9 m tall standing at the origin. */
export function firParts(): Fir {
  if (fir) return fir;
  const r = seeded(12);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const TIERS = PHONE ? 7 : 9, TOP = 5.3;
  for (let i = 0; i < TIERS; i++) {
    const k = i / (TIERS - 1), y = 2.15 + k ** 0.85 * 2.95, len = 1.42 * (1 - k) ** 0.9 + 0.7, n = i < TIERS - 5 ? 8 - Number(PHONE) : i < TIERS - 2 ? 6 : 5;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + i * 0.83 + (r() - 0.5) * 0.3, L = len * (0.88 + r() * 0.24), half = L * 0.56;
      // every bough hangs, the low ones most
      const rise = L * (-0.62 + k * 0.22) + (r() - 0.5) * 0.12, y0 = y + (r() - 0.5) * 0.18;
      const c = Math.cos(a), s = Math.sin(a), at = pos.length / 3, sag = half * 0.5;
      for (const [d, w] of [[0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]]) {
        const x = c * d * L - s * w * half, z = s * d * L + c * w * half, h = y0 + rise * d - Math.abs(w) * sag;
        pos.push(x, h, z);
        // lit as one soft round shape instead of as flat cards
        const nl = Math.hypot(x, 1.1, z);
        nor.push(x / nl, 1.1 / nl, z / nl);
        uv.push(0.5 + w * 0.5, d);
        const v = (d ? 1 : 0.42) * (0.82 + k * 0.18);
        col.push(v, v, v);
      }
      for (const o of [0, 1]) idx.push(at + o, at + o + 3, at + o + 1, at + o + 1, at + o + 3, at + o + 4);
    }
  }
  // the leader: two crossed cards standing on top
  for (const a of [0.4, 0.4 + Math.PI / 2]) {
    const at = pos.length / 3, c = Math.cos(a) * 0.48, s = Math.sin(a) * 0.48;
    for (const [w, h] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      pos.push(c * w, TOP - 0.6 + h * 1.15, s * w);
      nor.push(0, 1, 0);
      uv.push(0.5 + w * 0.5, h);
      col.push(1, 1, 1);
    }
    idx.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  }
  // a dark heart, so nobody sees daylight through the middle
  const heart = new THREE.ConeGeometry(0.62, 3.2, 7, 1, true).translate(0, 2.95, 0), hp = heart.attributes.position, hn = heart.attributes.normal, h0 = pos.length / 3;
  for (let i = 0; i < hp.count; i++) {
    pos.push(hp.getX(i), hp.getY(i), hp.getZ(i));
    nor.push(hn.getX(i), hn.getY(i), hn.getZ(i));
    uv.push(0.5, 0.32);
    col.push(0.3, 0.32, 0.3);
  }
  for (const i of heart.index!.array) idx.push(h0 + i);
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  leaves.setIndex(idx);

  const needles = new THREE.MeshStandardMaterial({
    map: load('bough_col', true), alphaMap: load('bough_cut', false), alphaTest: 0.36, vertexColors: true,
    color: new THREE.Color(1.5, 2.05, 1.75), roughness: 0.85, side: THREE.DoubleSide,
  });
  needles.name = 'needles';
  // both sides of a bough take the light the same way
  needles.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  const trunk = new THREE.CylinderGeometry(0.15, 0.27, 4.6, 9).translate(0, 2.3, 0);
  return (fir = { trunk, leaves, bark: surface(new THREE.MeshStandardMaterial({ color: 0xcfb69a, roughness: 0.95 }), 'bark'), needles });
}

/** Each tree its own shade of green; r is a random number from 0 to 1. */
export const firTint = (c: THREE.Color, r: number, r2: number) => c.setRGB(0.66 + r * 0.24, 0.78 + r2 * 0.24, 0.72 + (1 - r) * 0.3);

/* ------------------------------------------------------------------ houses */

export type Roof = 'rooftile' | 'roofgrey' | 'thatch';
const scans = new Map<string, THREE.MeshStandardMaterial>();
/** A scanned surface laid flat by texture coordinates measured in metres. */
function scan(name: Roof | 'plaster', metres: number, tint: number, boost = 1) {
  const key = name + tint;
  let m = scans.get(key);
  if (!m) {
    const t = ['col', 'nrm', 'rgh'].map((k) => {
      const x = load(`${name}_${k}`, k === 'col', true);
      x.repeat.set(1 / metres, 1 / metres);
      return x;
    });
    m = new THREE.MeshStandardMaterial({ map: t[0], normalMap: t[1], roughnessMap: t[2], color: new THREE.Color(tint).multiplyScalar(boost) });
    m.name = key;
    scans.set(key, m);
  }
  return m;
}
const roofMat = (r: Roof) => (r === 'rooftile' ? scan(r, 2.6, 0xffffff, 1.1) : r === 'roofgrey' ? scan(r, 2.4, 0xe4ecff, 1.25) : scan(r, 2.2, 0xffd9a0, 2.6));

/** a slab whose picture is measured in metres, its top running up towards -z */
function slab(w: number, t: number, d: number) {
  const g = new THREE.BoxGeometry(w, t, d), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (Math.abs(n.getX(i)) > 0.5 ? d : w), uv.getY(i) * (Math.abs(n.getY(i)) > 0.5 ? d : t));
  return g;
}

/** A pitched roof along x: `d` deep under the eaves, ridge `rise` above them. The origin is the middle at eaves height. */
export function pitchedRoof(w: number, d: number, rise: number, roof: Roof, over = 0.35) {
  const g = new THREE.Group(), m = roofMat(roof), thick = roof === 'thatch' ? 0.3 : 0.12;
  const pitch = Math.atan2(rise, d / 2), run = d / 2 / Math.cos(pitch) + over;
  for (const s of [0, Math.PI]) {
    const half = new THREE.Group();
    half.rotation.y = s;
    const p = part(slab(w + over * 2, thick, run), m, 0, rise - Math.sin(pitch) * (run / 2) + thick * 0.42, Math.cos(pitch) * (run / 2), half);
    p.rotation.x = pitch;
    g.add(half);
  }
  const cap = part(new THREE.CylinderGeometry(thick * 0.75, thick * 0.75, w + over * 2 + 0.06, 8).rotateZ(Math.PI / 2), m, 0, rise + thick * 0.55, 0, g);
  cap.scale.y = 0.8;
  return g;
}

/** Plastered walls with gable ends, along x. */
function walls(w: number, h: number, d: number, rise: number, m: THREE.Material) {
  const s = new THREE.Shape([[-d / 2, 0], [d / 2, 0], [d / 2, h], [0, h + rise], [-d / 2, h]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2), m);
}

export interface HouseLook { wall: number; roof: Roof; paint: number; frame?: boolean; wing?: boolean; w?: number }

/** A village house, its door facing +z. `glass` is shared, so the whole village can light up at once. */
export function buildHouse(o: HouseLook, glass: THREE.Material) {
  const g = new THREE.Group();
  const W = o.w ?? 4.6, D = 3.5, H = 2.45, R = o.roof === 'thatch' ? 2.1 : 1.65;
  const plaster = scan('plaster', 3.2, o.wall, 1.3), paint = mat(o.paint, 0.7);
  const stone = surface(new THREE.MeshStandardMaterial({ color: 0xe6e0d6, roughness: 1 }), 'stone');
  const brick = surface(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 'brick');
  const beam = surface(new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 0.95 }), 'plank');
  const put = (w: THREE.Mesh, at: THREE.Object3D) => {
    w.castShadow = w.receiveShadow = true;
    at.add(w);
  };
  const window = (x: number, y: number, z: number, at: THREE.Object3D, k = 1) => {
    part(rbox(0.72 * k, 0.86 * k, 0.05, 0.01), glass, x, y, z, at);
    for (const s of [-1, 1]) {
      part(rbox(0.07, 0.98 * k, 0.1, 0.01), paint, x + s * 0.38 * k, y, z + 0.02, at);
      part(rbox(0.86 * k, 0.07, 0.12, 0.01), paint, x, y + s * 0.46 * k, z + 0.03, at);
      part(rbox(0.36 * k, 0.94 * k, 0.05, 0.01), paint, x + s * 0.61 * k, y, z + 0.03, at);
    }
    part(rbox(0.04, 0.86 * k, 0.07, 0.01), paint, x, y, z + 0.02, at);
    part(rbox(0.72 * k, 0.04, 0.07, 0.01), paint, x, y + 0.08, z + 0.02, at);
  };
  put(walls(W, H, D, R, plaster), g);
  part(rbox(W + 0.16, 0.5, D + 0.16, 0.05), stone, 0, 0.25, 0, g);
  const roof = pitchedRoof(W, D, R, o.roof);
  roof.position.y = H;
  g.add(roof);
  // chimney with two pots
  part(rbox(0.62, 2.1, 0.62, 0.02), brick, W / 2 - 0.8, H + R - 0.25, -0.55, g);
  part(rbox(0.76, 0.14, 0.76, 0.02), stone, W / 2 - 0.8, H + R + 0.82, -0.55, g);
  for (const s of [-0.15, 0.15]) part(new THREE.CylinderGeometry(0.09, 0.12, 0.3, 10), mat(0xa8583a, 0.9), W / 2 - 0.8 + s, H + R + 1.02, -0.55, g);
  // front: door with a stone step and a small canopy, windows with shutters
  const F = D / 2, dx = o.wing ? W / 4 + 0.1 : 0;
  part(rbox(1.02, 1.86, 0.1, 0.02), beam, dx, 1.05, F + 0.02, g);
  part(rbox(0.82, 1.72, 0.12, 0.02), paint, dx, 1, F + 0.05, g);
  part(new THREE.SphereGeometry(0.045, 8, 6), mat(0xd8b060, 0.35, 0.7), dx + 0.3, 1, F + 0.14, g);
  part(rbox(1.3, 0.16, 0.6, 0.03), stone, dx, 0.08, F + 0.35, g);
  const canopy = part(slab(1.4, 0.08, 0.75), roofMat(o.roof), dx, 2.2, F + 0.33, g);
  canopy.rotation.x = 0.5;
  if (!o.wing) for (const s of [-1, 1]) window(s * (W / 2 - 0.95), 1.45, F, g);
  if (o.frame) {
    for (const x of [-W / 2 + 0.08, W / 2 - 0.08]) part(rbox(0.17, H - 0.4, 0.1, 0.01), beam, x, H / 2 + 0.25, F + 0.02, g);
    part(rbox(W, 0.16, 0.1, 0.01), beam, 0, H - 0.1, F + 0.02, g);
    for (const s of [-1, 1]) {
      const b = part(rbox(0.13, 1.05, 0.08, 0.01), beam, s * (W / 2 - 0.35), H - 0.52, F + 0.015, g);
      b.rotation.z = -s * 0.5;
    }
  }
  // gable-end windows
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.rotation.y = (s * Math.PI) / 2;
    e.position.x = (s * W) / 2;
    window(0, H + 0.35, 0, e, 0.72);
    g.add(e);
  }
  if (o.wing) {
    const w = new THREE.Group(), wd = 2.3, wl = 2.6;
    w.position.set(-W / 4 - 0.1, 0, F);
    const body = new THREE.Group();
    body.rotation.y = -Math.PI / 2;
    body.position.z = wl / 2 - 0.9;
    put(walls(wl, H - 0.25, wd, 1.25, plaster), body);
    const r2 = pitchedRoof(wl + 1.2, wd, 1.25, o.roof, 0.28);
    r2.position.set(-0.6, H - 0.25, 0);
    body.add(r2);
    w.add(body);
    part(rbox(wd + 0.14, 0.5, wl + 0.1, 0.05), stone, 0, 0.25, wl / 2 - 0.87, w);
    window(0, 1.4, wl - 0.9, w);
    g.add(w);
  }
  flatten(g);
  return g;
}

/** Bring every part up to one level and join those that share a material: a house is a handful of draws. */
function flatten(g: THREE.Group) {
  g.updateMatrixWorld(true);
  const all: THREE.Mesh[] = [];
  g.traverse((o) => (o as THREE.Mesh).isMesh && all.push(o as THREE.Mesh));
  for (const m of all) {
    const w = m.matrixWorld.clone();
    m.removeFromParent();
    w.decompose(m.position, m.quaternion, m.scale);
    g.add(m);
  }
  for (const c of g.children.slice()) if (!(c as THREE.Mesh).isMesh) g.remove(c);
  mergeByMaterial(g);
}
