/** River Landing models: fish, jetties, the fish tables, boats, the smokehouse and the ice house. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerItem, type FishKind } from '../game/items';
import { mat, rbox, canvasTex, mergeByMaterial, part } from '../game/util';
import { thing } from '../game/kit';
import { signBoard, wood } from '../forest/models';

export interface FishType {
  k: FishKind;
  name: string;
  /** coins on the table */
  value: number;
  len: number;
  back: number;
  side: number;
  belly: number;
  /** how hard it pulls */
  pull: number;
  speed: number;
}
export const FISH: Record<FishKind, FishType> = {
  roach: { k: 'roach', name: 'ROACH', value: 4, len: 0.62, back: 0x5f7a86, side: 0xc8d4d6, belly: 0xf3f3ea, pull: 0, speed: 0.8 },
  trout: { k: 'trout', name: 'TROUT', value: 7, len: 0.8, back: 0x5a6a2e, side: 0xd9a35a, belly: 0xf2dfb8, pull: 0.2, speed: 1.1 },
  salmon: { k: 'salmon', name: 'SALMON', value: 14, len: 1.05, back: 0x3a5a78, side: 0xf08a72, belly: 0xffd9cc, pull: 0.55, speed: 1.4 },
  pike: { k: 'pike', name: 'PIKE', value: 20, len: 1.3, back: 0x2f4a24, side: 0x7fa040, belly: 0xe6e8b0, pull: 0.85, speed: 1.7 },
  sturgeon: { k: 'sturgeon', name: 'STURGEON', value: 45, len: 1.75, back: 0x2c3038, side: 0x6a7280, belly: 0xc9ccd2, pull: 1.35, speed: 1.2 },
  smoked: { k: 'smoked', name: 'SMOKED', value: 20, len: 0.8, back: 0x6e3a12, side: 0xc27a24, belly: 0xe8a845, pull: 0, speed: 0 },
  shark: { k: 'shark', name: 'SHARK', value: 300, len: 3.1, back: 0x4a5560, side: 0x8a949c, belly: 0xe8ecee, pull: 2.5, speed: 1.6 },
  // what the works make of them
  tins: { k: 'tins', name: 'TINNED ROACH', value: 17, len: 0.5, back: 0, side: 0, belly: 0, pull: 0, speed: 0 },
  fillet: { k: 'fillet', name: 'PIKE FILLETS', value: 46, len: 0.5, back: 0, side: 0, belly: 0, pull: 0, speed: 0 },
  caviar: { k: 'caviar', name: 'CAVIAR', value: 120, len: 0.5, back: 0, side: 0, belly: 0, pull: 0, speed: 0 },
};

const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.1, side: THREE.DoubleSide });

/** A fish swimming along +x: a tapering body, a forked tail, fins and eyes, in one mesh. */
function fishGeometry(t: FishType) {
  const L = t.len, H = L * (t.k === 'pike' || t.k === 'sturgeon' ? 0.2 : 0.32), W = H * 0.72;
  const back = new THREE.Color(t.back), side = new THREE.Color(t.side), belly = new THREE.Color(t.belly), v = new THREE.Color();
  const paint = (g: THREE.BufferGeometry, by: (x: number, y: number) => THREE.Color) => {
    const n = g.index ? g.toNonIndexed() : g;
    const p = n.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) by(p.getX(i), p.getY(i)).toArray(c, i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(c, 3));
    n.deleteAttribute('uv');
    return n;
  };
  const body = new THREE.SphereGeometry(0.5, 16, 10);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    // slimmer towards the tail
    const k = x < 0 ? 1 - Math.pow(-x * 2, 1.4) * 0.45 : 1;
    p.setXYZ(i, x * L * 0.86, p.getY(i) * H * k, p.getZ(i) * W * k);
  }
  body.computeVertexNormals();
  const tone = (_x: number, y: number) => {
    const h = y / (H * 0.5);
    return h > 0.25 ? v.copy(side).lerp(back, Math.min(1, (h - 0.25) * 2.2)) : v.copy(side).lerp(belly, Math.min(1, (0.25 - h) * 1.3));
  };
  const fin = (pts: [number, number, number][]) => {
    const g = new THREE.BufferGeometry();
    const a: number[] = [];
    for (let i = 1; i < pts.length - 1; i++) a.push(...pts[0], ...pts[i], ...pts[i + 1]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    g.computeVertexNormals();
    return paint(g, () => v.copy(back));
  };
  const x0 = -L * 0.36;
  const parts = [
    paint(body, tone),
    fin([[x0, 0, 0], [-L * 0.58, H * 0.62, 0], [-L * 0.5, 0, 0], [-L * 0.58, -H * 0.62, 0]]),
    // a flat tail too, so it shows from above
    fin([[x0, 0, 0], [-L * 0.56, 0, W * 0.7], [-L * 0.5, 0, 0], [-L * 0.56, 0, -W * 0.7]]),
    fin([[L * 0.1, H * 0.42, 0], [-L * 0.16, H * 0.82, 0], [-L * 0.22, H * 0.34, 0]]),
    fin([[L * 0.2, -H * 0.1, W * 0.4], [L * 0.02, -H * 0.2, W * 1.1], [L * 0.02, -H * 0.15, W * 0.35]]),
    fin([[L * 0.2, -H * 0.1, -W * 0.4], [L * 0.02, -H * 0.2, -W * 1.1], [L * 0.02, -H * 0.15, -W * 0.35]]),
    ...[-1, 1].map((s) => paint(new THREE.SphereGeometry(H * 0.09, 6, 5).translate(L * 0.31, H * 0.12, s * W * 0.32), () => v.set(0x111111))),
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** The real fish: Sherman Denton's 1896 plates wrapped round light bodies (tools/market.ts); null when they did not load. */
let real: Map<string, THREE.Mesh> | null = null;
function realFish(k: FishKind) {
  if (!real?.size) {
    real = new Map();
    for (const n of ['fish', 'shark']) thing(n)?.traverse((o) => (o as THREE.Mesh).isMesh && real!.set(o.name, o as THREE.Mesh));
  }
  return real.get(k);
}
const shape = (k: FishKind) => {
  const r = realFish(k), L = FISH[k].len;
  return r ? r.geometry.clone().scale(L * 1.08, L * 1.08, L * 1.08) : fishGeometry(FISH[k]);
};
const skin = (k: FishKind) => (realFish(k)?.material as THREE.MeshStandardMaterial | undefined) ?? fishMat;
/** the same skin in another colour */
export function tintedSkin(k: FishKind, color: number) {
  const m = skin(k).clone();
  m.color.set(color);
  return m;
}

/** Water dulls everything, so a swimming fish wears its colour more loudly than one on the table. */
const wetColor: Record<FishKind, number> = { roach: 0xe4f0ff, trout: 0xffa04a, salmon: 0xff7058, pike: 0xb4f03c, sturgeon: 0x8fa6e8, smoked: 0xffffff, shark: 0xb4c0c8, tins: 0, fillet: 0, caviar: 0 };
const wet = new Map<FishKind, THREE.Material>();
function wetSkin(k: FishKind) {
  let m = wet.get(k);
  if (!m) {
    const base = skin(k), w = base.clone();
    if (base.map) {
      w.color.set(wetColor[k]).multiplyScalar(1.9);
      w.emissiveMap = base.map;
      w.emissive.set(wetColor[k]);
      w.emissiveIntensity = 0.28;
    }
    wet.set(k, (m = w));
  }
  return m;
}

const swimGeo = new Map<FishKind, THREE.BufferGeometry>();
const flatGeo = new Map<FishKind, THREE.BufferGeometry>();
/** a fish the right way up, for the river */
export function swimmer(k: FishKind) {
  let g = swimGeo.get(k);
  if (!g) swimGeo.set(k, (g = shape(k)));
  const m = new THREE.Mesh(g, wetSkin(k));
  // turned about its own length first, so it can show its flank to the camera
  m.rotation.order = 'YXZ';
  m.receiveShadow = true;
  return m;
}
/** The packed goods: a tray of tins, a box of fillets on ice, a crate of caviar. One shape and one material each. */
const packMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
const packs = new Map<FishKind, THREE.BufferGeometry>();
function packGeometry(k: 'tins' | 'fillet' | 'caviar') {
  const all: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number, x: number, y: number, z: number) => {
    const n = g.index ? g.toNonIndexed() : g.clone(), c = new THREE.Color(hex), a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    n.deleteAttribute('uv');
    all.push(n.translate(x, y, z));
  };
  const tin = (r: number, h: number, side: number, lid: number, x: number, y: number, z: number) => {
    add(new THREE.CylinderGeometry(r, r, h * 0.76, 14, 1, true), side, x, y, z);
    add(new THREE.CylinderGeometry(r * 1.03, r * 1.03, h * 0.12, 14), lid, x, y + h * 0.44, z);
    add(new THREE.CylinderGeometry(r * 1.03, r * 1.03, h * 0.12, 14), lid, x, y - h * 0.44, z);
  };
  if (k === 'tins') {
    add(rbox(0.56, 0.07, 0.4, 0.01), 0xb98a52, 0, -0.06, 0);
    for (let i = 0; i < 6; i++) tin(0.085, 0.14, 0xd8402c, 0xd8dde2, ((i % 3) - 1) * 0.175, 0.04, (Math.floor(i / 3) - 0.5) * 0.18);
  } else if (k === 'fillet') {
    add(rbox(0.58, 0.13, 0.42, 0.03), 0xf6f8f8, 0, -0.03, 0);
    add(rbox(0.5, 0.05, 0.34, 0.01), 0xcfeaf4, 0, 0.04, 0);
    for (let i = 0; i < 3; i++) add(rbox(0.4, 0.05, 0.085, 0.02), 0xffa288, 0, 0.075, (i - 1) * 0.105);
  } else {
    add(rbox(0.56, 0.1, 0.4, 0.015), 0x6a4a2a, 0, -0.05, 0);
    for (let i = 0; i < 4; i++) tin(0.105, 0.1, 0x1f3a8a, 0xf0c040, ((i % 2) - 0.5) * 0.25, 0.05, (Math.floor(i / 2) - 0.5) * 0.19);
  }
  return mergeGeometries(all)!;
}
for (const k of ['tins', 'fillet', 'caviar'] as const)
  registerItem(k, () => {
    let g = packs.get(k);
    if (!g) packs.set(k, (g = packGeometry(k)));
    const m = new THREE.Mesh(g, packMat);
    m.castShadow = m.receiveShadow = true;
    return m;
  });
for (const k of (Object.keys(FISH) as FishKind[]).filter((x) => !['tins', 'fillet', 'caviar'].includes(x)))
  registerItem(k, () => {
    // caught fish lie on their sides
    let g = flatGeo.get(k);
    if (!g) flatGeo.set(k, (g = shape(k).rotateX(-Math.PI / 2 + 0.12)));
    const m = new THREE.Mesh(g, skin(k));
    m.castShadow = m.receiveShadow = true;
    return m;
  });

const post = () => mat(0x5a3c22, 0.9);

/** A timber jetty running north from the bank at z0 to z1. The deck is level with the ground. */
export function buildJetty(z0: number, z1: number, w: number) {
  const g = new THREE.Group();
  const l = z0 - z1, n = Math.round(l / 0.36);
  for (let i = 0; i < n; i++) part(rbox(w, 0.09, 0.32, 0.015), wood(), 0, -0.03, z0 - (i + 0.5) * (l / n), g);
  for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
    part(rbox(0.12, 0.16, l, 0.02), post(), x, -0.15, (z0 + z1) / 2, g);
    for (let z = z0 - 0.4; z >= z1 + 0.1; z -= (l - 0.6) / Math.max(1, Math.round(l / 2.4))) part(new THREE.CylinderGeometry(0.1, 0.12, 2, 9), post(), x + Math.sign(x) * 0.1, -0.55, z, g);
  }
  mergeByMaterial(g);
  return g;
}

/** An open crate on the bank for the catch. */
export function buildCrateBox() {
  const g = new THREE.Group();
  part(rbox(1.5, 0.08, 1.0, 0.02), wood(), 0, 0.1, 0, g);
  for (const z of [-0.5, 0.5]) part(rbox(1.5, 0.42, 0.06, 0.015), wood(), 0, 0.3, z, g);
  for (const x of [-0.75, 0.75]) part(rbox(0.06, 0.42, 1.0, 0.015), wood(), x, 0.3, 0, g);
  mergeByMaterial(g);
  return g;
}

let stripes: THREE.Texture | null = null;
/** A fish table: crushed ice on a low counter, a chute from the belt behind, and a blue canopy. */
export function buildFishTable() {
  const g = new THREE.Group();
  const steel = mat(0x9fb4c2, 0.4, 0.3), ice = mat(0xe9f6fb, 0.35, 0, 0x9fd0e6, 0.12);
  part(rbox(2.5, 0.1, 1.25, 0.03), steel, 0, 0.66, 0, g);
  part(rbox(2.36, 0.08, 1.1, 0.03), ice, 0, 0.73, 0, g);
  for (const x of [-1.15, 1.15]) for (const z of [-0.52, 0.52]) part(rbox(0.09, 0.62, 0.09, 0.01), post(), x, 0.31, z, g);
  const chute = part(rbox(1.1, 0.04, 0.95, 0.01), steel, 0, 0.82, -0.95, g);
  chute.rotation.x = 0.1;
  for (const x of [-1.25, 1.25]) for (const z of [-1.4, -0.7]) part(rbox(0.09, 2.4, 0.09, 0.02), post(), x, 1.2, z, g);
  stripes ??= canvasTex(64, 64, (c) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? '#f2efe4' : '#2f7fb0';
      c.fillRect(i * 8, 0, 8, 64);
    }
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1.0), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.9, side: THREE.DoubleSide }));
  top.rotation.x = -Math.PI / 2 + 0.12;
  top.position.set(0, 2.34, -1.05);
  top.castShadow = true;
  g.add(top);
  const s = signBoard('FRESH FISH', 1.7, 0.42);
  s.position.set(0, 2.5, -0.62);
  g.add(s);
  mergeByMaterial(g);
  return g;
}

/** A flat punt for two fishers, lying along x: they stand at its ends. The deck is level with the jetties. */
export function buildPunt(color: number) {
  const g = new THREE.Group(), paint = mat(color, 0.6);
  part(rbox(4.0, 0.12, 1.25, 0.04), wood(), 0, -0.08, 0, g);
  for (const z of [-0.66, 0.66]) part(rbox(4.2, 0.42, 0.1, 0.03), paint, 0, -0.08, z, g);
  for (const x of [-2.1, 2.1]) part(rbox(0.12, 0.42, 1.36, 0.03), paint, x, -0.08, 0, g).rotation.z = Math.sign(x) * -0.4;
  part(rbox(0.36, 0.1, 1.2, 0.02), wood(), 0, 0.12, 0, g);
  part(rbox(0.6, 0.3, 0.45, 0.03), mat(0x2f7fb0, 0.6), 0, 0.3, 0.1, g);
  mergeByMaterial(g);
  return g;
}

/** A deep-water trawler, bow towards +x: twice the boat, with a tall wheelhouse, a gantry and two nets. */
export function buildTrawler(color: number) {
  const g = new THREE.Group(), paint = mat(color, 0.5), white = mat(0xf0ece0, 0.7), glass = mat(0x1e2a38, 0.08, 0.6), steel = mat(0x8a949c, 0.4, 0.5);
  const sh = new THREE.Shape();
  sh.moveTo(-3.4, -1.15);
  sh.lineTo(1.4, -1.25);
  sh.quadraticCurveTo(3.1, -0.95, 4.2, 0);
  sh.quadraticCurveTo(3.1, 0.95, 1.4, 1.25);
  sh.lineTo(-3.4, 1.15);
  const hull = (d: number) => new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.08, bevelSegments: 1 }).rotateX(-Math.PI / 2);
  part(hull(0.4), mat(0x5a2018, 0.7), 0, -0.4, 0, g).scale.set(0.95, 1, 0.92);
  part(hull(0.85), paint, 0, 0, 0, g);
  part(new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.93, 1, 0.88), wood(), 0, 0.93, 0, g);
  part(new THREE.ExtrudeGeometry(sh, { depth: 0.09, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(1.03, 1, 1.05), white, 0, 0.72, 0, g);
  part(rbox(1.7, 1.2, 1.6, 0.06), white, 1.15, 1.55, 0, g);
  part(rbox(1.3, 1.0, 1.4, 0.06), white, 1.25, 2.6, 0, g);
  part(rbox(1.6, 0.12, 1.8, 0.03), paint, 1.25, 3.14, 0, g);
  part(rbox(0.04, 0.5, 1.15, 0.02), glass, 1.92, 2.72, 0, g);
  for (const z of [-0.71, 0.71]) part(rbox(0.9, 0.45, 0.04, 0.02), glass, 1.25, 2.72, z, g);
  for (const z of [-0.81, 0.81]) for (const x of [0.75, 1.5]) part(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 14).rotateX(Math.PI / 2), glass, x, 1.65, z, g);
  part(new THREE.CylinderGeometry(0.16, 0.18, 0.9, 12), paint, 0.55, 3.1, 0, g);
  part(new THREE.CylinderGeometry(0.03, 0.04, 1.5, 7), steel, 1.5, 3.9, 0, g);
  part(rbox(0.1, 0.08, 0.9, 0.02), steel, 1.5, 4.0, 0, g);
  // the gantry over the stern
  for (const z of [-0.95, 0.95]) part(rbox(0.14, 2.3, 0.14, 0.02), steel, -2.9, 2.05, z, g);
  part(rbox(0.16, 0.16, 2.1, 0.02), steel, -2.9, 3.2, 0, g);
  part(new THREE.CylinderGeometry(0.26, 0.26, 1.2, 14).rotateX(Math.PI / 2), mat(0x3a4048, 0.6, 0.4), -2.4, 1.2, 0, g);
  for (const s of [-1, 1]) part(new THREE.TorusGeometry(0.22, 0.06, 8, 16), mat(0xe8641c, 0.6), 0.35, 1.7, s * 0.84, g);
  mergeByMaterial(g);
  const net = new THREE.Group(), twine = new THREE.MeshStandardMaterial({ color: 0x3f8f7a, wireframe: true });
  for (const z of [-0.5, 0.5]) net.add(new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), twine).translateZ(z));
  net.position.set(-3.1, 2.4, 0);
  g.add(net);
  const load = new THREE.Group();
  load.position.set(-1.1, 1.0, 0);
  g.add(load);
  return { g, net, load };
}

/** A small net boat, bow towards +x. */
export function buildBoat(color: number) {
  const g = new THREE.Group();
  const sh = new THREE.Shape();
  sh.moveTo(-2.1, -0.75);
  sh.lineTo(0.9, -0.85);
  sh.quadraticCurveTo(2.0, -0.6, 2.6, 0);
  sh.quadraticCurveTo(2.0, 0.6, 0.9, 0.85);
  sh.lineTo(-2.1, 0.75);
  const hull = new THREE.ExtrudeGeometry(sh, { depth: 0.75, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.06, bevelSegments: 1 }).rotateX(-Math.PI / 2);
  part(hull, mat(color, 0.5), 0, -0.25, 0, g);
  const deck = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.92, 1, 0.86);
  part(deck, wood(), 0, 0.55, 0, g);
  part(rbox(1.1, 1.1, 1.1, 0.06), mat(0xf0ece0, 0.7), 0.35, 1.12, 0, g);
  part(rbox(1.3, 0.1, 1.3, 0.03), mat(color, 0.5), 0.35, 1.72, 0, g);
  part(rbox(0.04, 0.4, 0.8, 0.02), mat(0x1e2a38, 0.08, 0.6), 0.92, 1.3, 0, g);
  part(rbox(0.6, 0.4, 0.04, 0.02), mat(0x1e2a38, 0.08, 0.6), 0.35, 1.3, 0.56, g);
  part(new THREE.CylinderGeometry(0.04, 0.05, 2.0, 7), post(), -1.0, 1.6, 0, g);
  const boom = part(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 7), post(), -1.5, 2.2, 0, g);
  boom.rotation.z = 1.0;
  part(new THREE.TorusGeometry(0.2, 0.06, 8, 16), mat(0xe8641c, 0.6), 0.35, 1.05, 0.58, g);
  mergeByMaterial(g);
  const net = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshStandardMaterial({ color: 0x5f8f8a, wireframe: true }));
  net.add(mesh);
  net.position.set(-2.0, 1.4, 0);
  g.add(net);
  const load = new THREE.Group();
  load.position.set(-1.15, 0.62, 0);
  g.add(load);
  return { g, net, load };
}

/** The smokehouse stands over the belt: open at both ends (along z), with a chimney. */
export function buildSmokehouse() {
  const g = new THREE.Group();
  const w = wood(), roof = mat(0x4a3a34, 0.85);
  for (const x of [-1.15, 1.15]) part(rbox(0.16, 2.2, 3.0, 0.03), w, x, 1.1, 0, g);
  for (const z of [-1.42, 1.42]) part(rbox(2.3, 0.75, 0.14, 0.03), w, 0, 1.85, z, g);
  for (const s of [-1, 1]) {
    const r = part(rbox(1.75, 0.12, 3.5, 0.03), roof, s * 0.72, 2.62, 0, g);
    r.rotation.z = -s * 0.55;
  }
  part(rbox(0.5, 1.4, 0.5, 0.03), mat(0x8a4a3a, 0.9), 0.75, 3.1, -0.8, g);
  const s = signBoard('SMOKEHOUSE', 1.9, 0.45);
  s.position.set(0, 1.9, 1.51);
  g.add(s);
  const glow = part(rbox(0.7, 0.3, 2.2, 0.05), mat(0xff7a1a, 0.6, 0, 0xff5a00, 1.6), 0, 0.2, 0, g);
  glow.castShadow = false;
  mergeByMaterial(g);
  return g;
}

/** The ice house: an open-fronted cold store with blue ice and shelves for the fish. Front towards +z. */
export function buildIceHouse() {
  const g = new THREE.Group();
  const wall = mat(0xdfe9ee, 0.7), blue = mat(0x3f86ad, 0.6), ice = mat(0xbfe8f7, 0.12, 0.05, 0x5fb8dc, 0.18);
  part(rbox(6.4, 0.1, 4.6, 0.02), mat(0x9aa8b0, 0.8), 0, 0.03, 0, g);
  part(rbox(6.4, 2.9, 0.18, 0.02), wall, 0, 1.45, -2.2, g);
  part(rbox(0.18, 2.9, 4.4, 0.02), wall, 3.1, 1.45, 0, g);
  part(rbox(0.18, 2.9, 2.2, 0.02), wall, -3.1, 1.45, 1.1, g);
  for (const x of [-3.0, 3.0]) part(rbox(0.18, 2.9, 0.18, 0.02), blue, x, 1.45, 2.1, g);
  part(rbox(6.6, 0.16, 2.0, 0.03), blue, 0, 2.98, -1.3, g);
  part(rbox(6.6, 0.5, 0.14, 0.02), blue, 0, 2.7, 2.15, g);
  const s = signBoard('ICE HOUSE', 3.0, 0.46);
  s.position.set(0, 2.7, 2.24);
  g.add(s);
  for (let i = 0; i < 5; i++) part(rbox(0.8, 0.5, 0.5, 0.05), ice, 2.4, 0.33 + (i % 3) * 0.5, -1.6 + Math.floor(i / 3) * 0.6, g);
  const slots: THREE.Vector3[] = [];
  for (const z of [-1.6, -0.4])
    for (const y of [0.45, 1.05, 1.65]) {
      part(rbox(4.2, 0.07, 0.95, 0.02), wood(), -0.4, y - 0.08, z, g);
      for (let i = 0; i < 6; i++) slots.push(new THREE.Vector3(-2.1 + i * 0.68, y, z));
    }
  slots.sort((a, b) => a.y - b.y);
  for (const x of [-2.4, 1.6]) for (const z of [-1.6, -0.4]) part(rbox(0.08, 1.7, 0.08, 0.01), post(), x, 0.85, z, g);
  mergeByMaterial(g);
  return { g, slots };
}

/** the village's windows: dark until its first supper */
export const windowMat = new THREE.MeshStandardMaterial({ color: 0x3a4450, roughness: 0.4 });
/** A cottage for the far bank. */
/** The hook with its red and white float, sized to be seen from above. */
export function buildHook() {
  const g = new THREE.Group();
  part(new THREE.SphereGeometry(0.17, 14, 10), mat(0xe03a2a, 0.35), 0, 0.12, 0, g);
  part(new THREE.CylinderGeometry(0.175, 0.175, 0.07, 14), mat(0xf6f6f0, 0.4), 0, 0.1, 0, g);
  part(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 6), mat(0xf6f6f0, 0.4), 0, 0.38, 0, g);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 30), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  g.add(ring);
  return { g, ring };
}

/** a rod held out over the water: the group's origin is the holder's feet, facing +z */
export function buildRod() {
  const g = new THREE.Group();
  const r = part(new THREE.CylinderGeometry(0.012, 0.035, 2.5, 7).translate(0, 1.25, 0), mat(0x8a5a2a, 0.6), 0.22, 1.05, 0.3, g);
  r.rotation.x = 0.95;
  const tip = new THREE.Object3D();
  tip.position.set(0.22, 1.05 + Math.cos(0.95) * 2.5, 0.3 + Math.sin(0.95) * 2.5);
  g.add(tip);
  return { g, tip };
}
