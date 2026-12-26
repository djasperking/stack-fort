/** Lantern Ford's buildings: each stands in the middle of its square (6 m) and faces +z. */
import * as THREE from 'three';
import { buildHouse, pitchedRoof, type HouseLook } from '../game/nature';
import { surface } from '../game/surfaces';
import { thing } from '../game/kit';
import { mat, part, rbox, seeded, mergeByMaterial } from '../game/util';
import { buildForklift, buildSawBench, signBoard, wood } from '../forest/models';
import { clinic, flats, garage, marketHall, school, stop } from './civic';
import { greatLantern, powerHouse, theatre, waterTower } from './landmarks';
import type { Kind } from './plan';

/** every window in town; they light up at dusk */
export const glass = new THREE.MeshStandardMaterial({ color: 0x3a4450, roughness: 0.35, emissive: 0xffb347, emissiveIntensity: 0 });
/** lamp glass, and the pool of light under each lamp */
export const lampGlass = new THREE.MeshStandardMaterial({ color: 0xffe8b8, emissive: 0xffc060, emissiveIntensity: 0 });

const COTTAGES: HouseLook[] = [
  { wall: 0xf3e6c8, roof: 'thatch', paint: 0x3f6b4a, w: 4.2 },
  { wall: 0xe8d4b4, roof: 'thatch', paint: 0x7a3a2a, frame: true, w: 4.4 },
  { wall: 0xdfe4dc, roof: 'thatch', paint: 0x35566e, w: 4.0 },
  { wall: 0xf0dcc0, roof: 'rooftile', paint: 0x4a5a3a, w: 4.2 },
];
const HOUSES: HouseLook[] = [
  { wall: 0xf2e2c4, roof: 'rooftile', paint: 0x2f5a6a, wing: true, w: 5 },
  { wall: 0xe4d8c8, roof: 'roofgrey', paint: 0x8a3a2c, wing: true, frame: true, w: 5 },
  { wall: 0xd8e0e2, roof: 'roofgrey', paint: 0x3a4a6a, wing: true, w: 5 },
];

const stone = () => surface(new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 1 }), 'stone');
const STRIPES = [0xc8443a, 0x2f7f6a, 0xd9932f];

function hall() {
  const g = new THREE.Group(), w = wood(), trim = mat(0x35566e, 0.7), cream = mat(0xefe4cc, 0.9);
  part(rbox(10.6, 0.5, 8.6, 0.05), mat(0xb9b1a2, 0.95), 0, 0.25, -0.6, g);
  part(rbox(9.4, 4.6, 5.6, 0.06), cream, 0, 2.8, -1.4, g);
  const roof = pitchedRoof(9.4, 5.6, 2.2, 'roofgrey', 0.5);
  roof.position.set(0, 5.1, -1.4);
  g.add(roof);
  for (const s of [-1, 1]) part(rbox(0.12, 2.1, 5.4, 0.02), cream, s * 4.6, 5.4, -1.4, g).scale.set(1, 0.6, 0.5);
  // the porch
  for (const x of [-2.1, -0.75, 0.75, 2.1]) part(new THREE.CylinderGeometry(0.17, 0.2, 3.1, 12), cream, x, 2.05, 2.6, g);
  part(rbox(5.2, 0.4, 1.9, 0.04), trim, 0, 3.75, 2.05, g);
  for (let i = 0; i < 3; i++) part(rbox(4.6 - i * 0.5, 0.17, 0.5, 0.02), mat(0xc6beae, 0.95), 0, 0.09 + i * 0.16, 4.0 - i * 0.42, g);
  part(rbox(1.5, 2.4, 0.12, 0.02), w, 0, 1.75, 1.42, g);
  for (const x of [-3.9, -2.7, 2.7, 3.9]) for (const y of [1.9, 3.9]) {
    part(rbox(0.95, 1.25, 0.12, 0.02), trim, x, y, 1.4, g);
    part(rbox(0.75, 1.05, 0.16, 0.01), glass, x, y, 1.41, g);
  }
  // the clock tower
  part(rbox(2.1, 3.4, 2.1, 0.05), cream, 0, 7.6, -1.0, g);
  part(rbox(2.5, 0.2, 2.5, 0.03), trim, 0, 9.35, -1.0, g);
  part(new THREE.ConeGeometry(1.75, 2.1, 4).rotateY(Math.PI / 4), mat(0x3d4a56, 0.8), 0, 10.5, -1.0, g);
  for (let s = 0; s < 4; s++) {
    const f = new THREE.Group();
    f.rotation.y = (s * Math.PI) / 2;
    f.position.set(0, 8.2, -1.0);
    part(new THREE.CylinderGeometry(0.68, 0.68, 0.08, 24).rotateX(Math.PI / 2), lampGlass, 0, 0, 1.06, f);
    part(rbox(0.07, 0.5, 0.05, 0.01), mat(0x20262c), 0, 0.2, 1.12, f);
    part(rbox(0.36, 0.07, 0.05, 0.01), mat(0x20262c), 0.15, 0, 1.12, f);
    g.add(f);
  }
  part(new THREE.CylinderGeometry(0.035, 0.05, 2.2, 7), mat(0x9aa3ab, 0.4, 0.5), 0, 12.4, -1.0, g);
  part(rbox(1.3, 0.75, 0.04, 0.01), mat(0xe8a33d, 0.8), 0.68, 13.0, -1.0, g);
  const sign = signBoard('TOWN HALL', 3.4, 0.55);
  sign.position.set(0, 4.35, 1.46);
  g.add(sign);
  // the first pump, and somewhere to sit
  part(rbox(0.4, 1.2, 0.4, 0.04), mat(0x35566e, 0.5, 0.3), 4.5, 0.9, 3.6, g);
  part(rbox(0.7, 0.1, 0.1, 0.02), mat(0x35566e, 0.5, 0.3), 4.2, 1.3, 3.6, g);
  return g;
}

function well() {
  const g = new THREE.Group(), st = stone(), w = wood();
  part(new THREE.CylinderGeometry(2.3, 2.3, 0.08, 28), mat(0xb9b1a2, 0.95), 0, 0.05, 0, g);
  part(new THREE.CylinderGeometry(1.05, 1.12, 0.9, 20, 1, true), st, 0, 0.5, 0, g);
  part(new THREE.TorusGeometry(1.0, 0.13, 8, 24).rotateX(Math.PI / 2), st, 0, 0.95, 0, g);
  part(new THREE.CylinderGeometry(0.95, 0.95, 0.05, 20), mat(0x2a5f78, 0.1), 0, 0.6, 0, g);
  for (const x of [-1.0, 1.0]) part(rbox(0.16, 2.2, 0.16, 0.03), w, x, 1.5, 0, g);
  part(new THREE.CylinderGeometry(0.1, 0.1, 2.0, 10).rotateZ(Math.PI / 2), w, 0, 1.9, 0, g);
  const r = pitchedRoof(2.3, 1.9, 0.8, 'rooftile', 0.15);
  r.position.y = 2.5;
  g.add(r);
  for (const [n, x, z] of [['wooden_bucket_01', 1.5, 0.9], ['wooden_bucket_01', -1.4, 1.1]] as const) {
    const b = thing(n, x, 0.08, z, x, 1.1);
    if (b) g.add(b);
  }
  return g;
}

function garden(seed: number) {
  const g = new THREE.Group(), r = seeded(seed), w = wood(), soil = mat(0x5a3f2a, 1);
  const crops = [[0x4f8f3a, 0xd84a34], [0x6aa84a, 0xf0a030], [0x3f7a44, 0xb8d86a], [0x5a9a3a, 0x8a4aa0]];
  const leaf = new THREE.IcosahedronGeometry(0.2, 0), fruit = new THREE.IcosahedronGeometry(0.075, 0);
  for (let i = 0; i < 5; i++) {
    const x = -2 + i, [a, b] = crops[(i + seed) % crops.length];
    part(rbox(0.7, 0.24, 4.5, 0.08), soil, x, 0.1, -0.2, g);
    for (let z = -2.2; z < 1.95; z += 0.5) {
      const l = part(leaf, mat(a, 0.9), x + (r() - 0.5) * 0.1, 0.36, z, g);
      l.scale.setScalar(0.85 + r() * 0.5);
      l.rotation.y = r() * 6;
      part(fruit, mat(b, 0.6), x + 0.14, 0.42, z + 0.1, g);
    }
  }
  // the fence, open at the front, and somebody made of straw
  for (const [x0, z0, x1, z1] of [[-2.8, -2.75, 2.8, -2.75], [-2.8, -2.75, -2.8, 2.6], [2.8, -2.75, 2.8, 2.6], [-2.8, 2.6, -0.8, 2.6], [0.8, 2.6, 2.8, 2.6]]) {
    const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / 1.4);
    for (let i = 0; i <= n; i++) part(rbox(0.1, 0.8, 0.1, 0.02), w, x0 + ((x1 - x0) * i) / n, 0.4, z0 + ((z1 - z0) * i) / n, g);
    for (const y of [0.35, 0.65]) part(rbox(x1 === x0 ? 0.05 : l, 0.08, z1 === z0 ? 0.05 : l, 0.01), w, (x0 + x1) / 2, y, (z0 + z1) / 2, g);
  }
  part(rbox(0.09, 1.7, 0.09, 0.02), w, 0.5, 0.95, -0.4, g);
  part(rbox(1.2, 0.08, 0.08, 0.02), w, 0.5, 1.35, -0.4, g);
  part(rbox(0.5, 0.65, 0.26, 0.1), mat(0x35566e, 0.95), 0.5, 1.2, -0.4, g);
  part(new THREE.SphereGeometry(0.17, 10, 8), mat(0xe0c078, 1), 0.5, 1.75, -0.4, g);
  part(new THREE.ConeGeometry(0.32, 0.32, 12), mat(0xb8893a, 1), 0.5, 1.98, -0.4, g);
  return g;
}

function market() {
  const g = new THREE.Group(), w = wood();
  part(rbox(5.8, 0.07, 5.8, 0.02), mat(0xb5ab98, 0.95), 0, 0.035, 0, g);
  [[-1.5, -1.5, 0], [1.5, -1.5, 1], [-1.6, 1.2, 2]].forEach(([x, z, c]) => {
    for (const a of [-1, 1]) for (const b of [-1, 1]) part(rbox(0.09, 2.1, 0.09, 0.02), w, x + a * 1.1, 1.08, z + b * 0.75, g);
    part(rbox(2.3, 0.1, 1.1, 0.02), w, x, 0.92, z, g);
    part(rbox(2.2, 0.8, 0.08, 0.02), w, x, 0.5, z + 0.5, g);
    for (let i = 0; i < 6; i++) {
      const s = part(rbox(0.44, 0.06, 2.1, 0.02), mat(i % 2 ? 0xf2ead8 : STRIPES[c], 0.85), x - 1.1 + i * 0.44, 2.22, z, g);
      s.rotation.x = 0.16;
    }
    // what is for sale
    for (let i = 0; i < 9; i++) part(new THREE.IcosahedronGeometry(0.11, 0), mat([0xd84a34, 0xe8a030, 0x7ab84a][(i + c) % 3], 0.7), x - 0.85 + (i % 5) * 0.4, 1.04, z - 0.2 + (i > 4 ? 0.35 : 0), g);
  });
  for (const [n, x, z, t] of [['wine_barrel_01', 2.3, 2.2, 0], ['wooden_crate_01', 1.2, 1.6, 0.4], ['wooden_crate_01', 2.2, 1.1, 1.1], ['wicker_basket_01', 0.5, 2.3, 0]] as const) {
    const b = thing(n, x, 0.07, z, t, 1.1);
    if (b) g.add(b);
  }
  return g;
}

function park(seed: number) {
  const g = new THREE.Group(), r = seeded(seed), w = wood(), path = mat(0xcdb98a, 1), hedge = mat(0x3f7038, 1);
  part(rbox(5.9, 0.06, 5.9, 0.02), mat(0x6f9f45, 1), 0, 0.03, 0, g);
  part(rbox(1.0, 0.04, 5.9, 0.01), path, 0, 0.065, 0, g);
  part(rbox(5.9, 0.04, 1.0, 0.01), path, 0, 0.065, 0, g);
  part(new THREE.CylinderGeometry(1.3, 1.3, 0.05, 24), path, 0, 0.075, 0, g);
  // a little fountain
  part(new THREE.CylinderGeometry(0.85, 0.9, 0.4, 20), stone(), 0, 0.25, 0, g);
  part(new THREE.CylinderGeometry(0.72, 0.72, 0.05, 20), mat(0x4aa0bf, 0.1), 0, 0.45, 0, g);
  part(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 10), stone(), 0, 0.8, 0, g);
  part(new THREE.SphereGeometry(0.2, 10, 8), stone(), 0, 1.3, 0, g);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    // round trees, flowers and benches
    const x = a * 1.95, z = b * 1.95;
    part(new THREE.CylinderGeometry(0.1, 0.15, 1.4, 8), w, x, 0.7, z, g);
    for (let i = 0; i < 4; i++) part(new THREE.IcosahedronGeometry(0.55 + r() * 0.25, 1), mat([0x5f9440, 0x6fa348, 0x558a3a][i % 3], 1), x + (r() - 0.5) * 0.7, 1.75 + r() * 0.6, z + (r() - 0.5) * 0.7, g);
    for (let i = 0; i < 7; i++) part(new THREE.IcosahedronGeometry(0.09, 0), mat([0xe85a7a, 0xf2c030, 0xf4f0e8, 0x8a6ad8][Math.floor(r() * 4)], 0.9), a * (0.8 + r() * 0.6), 0.16, b * (0.8 + r() * 1.8), g);
    part(rbox(2.0, 0.55, 0.3, 0.1), hedge, x, 0.3, b * 2.75, g);
  }
  for (const a of [-1, 1]) {
    part(rbox(0.35, 0.07, 1.3, 0.02), w, a * 1.75, 0.45, 0.75, g);
    part(rbox(0.07, 0.45, 1.3, 0.02), w, a * 1.95, 0.7, 0.75, g);
    for (const z of [0.25, 1.25]) part(rbox(0.3, 0.42, 0.07, 0.01), mat(0x2a3038, 0.6), a * 1.75, 0.24, z, g);
  }
  return g;
}

/** the lumber camp: a lean-to with bunks and axes, a chopping block, and room at the front for the logs */
function camp() {
  const g = new THREE.Group(), w = wood(), dirt = mat(0x9a8058, 1), steel = mat(0xb8bec6, 0.35, 0.4), red = mat(0xb03a2a, 0.7);
  part(rbox(5.8, 0.06, 5.8, 0.02), dirt, 0, 0.03, 0, g);
  part(rbox(4.6, 2.3, 0.14, 0.02), w, -0.4, 1.15, -2.6, g);
  for (const x of [-2.6, 1.8]) {
    part(rbox(0.14, 2.0, 2.2, 0.02), w, x, 1.0, -1.5, g);
    part(rbox(0.16, 2.9, 0.16, 0.03), w, x, 1.45, -0.4, g);
  }
  const r = pitchedRoof(5.2, 2.6, 0.9, 'thatch', 0.35);
  r.position.set(-0.4, 2.4, -1.5);
  g.add(r);
  const sign = signBoard('LUMBER CAMP', 2.6, 0.5);
  sign.position.set(-0.4, 2.35, 0.1);
  g.add(sign);
  part(rbox(1.9, 0.35, 0.8, 0.05), mat(0x7a8a5a, 1), -1.4, 0.4, -2.0, g);
  // axes on the wall
  for (const x of [0.2, 0.7, 1.2]) {
    part(new THREE.CylinderGeometry(0.03, 0.035, 0.9, 7), w, x, 1.2, -2.48, g);
    part(rbox(0.24, 0.16, 0.04, 0.01), steel, x + 0.08, 1.6, -2.46, g);
  }
  part(new THREE.CylinderGeometry(0.4, 0.44, 0.5, 14), w, 1.9, 0.3, 1.2, g);
  part(rbox(0.7, 0.5, 0.45, 0.06), red, 2.4, 0.28, -0.1, g);
  const s = thing('tree_stump_01', 2.4, 0.05, 2.4, 1, 0.8);
  if (s) g.add(s);
  return g;
}

/** the sawmill: a long open shed with the saw running down the middle; logs on the left, planks on the right */
function mill() {
  const g = new THREE.Group(), w = wood(), H = 3.4;
  part(rbox(11.6, 0.1, 11.4, 0.02), mat(0xa99a80, 0.95), 0, 0.05, 0, g);
  for (const x of [-4.6, 0, 4.6]) for (const z of [-4.6, 1.4]) part(rbox(0.26, H, 0.26, 0.04), w, x, H / 2, z, g);
  part(rbox(9.4, 2.2, 0.14, 0.02), w, 0, 1.1, -4.7, g);
  const r = pitchedRoof(9.8, 6.2, 1.7, 'rooftile', 0.4);
  r.position.set(0, H, -1.6);
  g.add(r);
  const sign = signBoard('SAWMILL', 3.6, 0.7);
  sign.position.set(0, H + 0.1, 1.85);
  g.add(sign);
  const saw = buildSawBench();
  saw.g.position.set(0, 0.1, -0.2);
  saw.blade.name = 'blade';
  g.add(saw.g);
  // sawdust, and a heap of offcuts
  part(new THREE.ConeGeometry(0.9, 0.6, 14), mat(0xe2c48a, 1), 0.6, 0.35, -2.2, g);
  for (let i = 0; i < 6; i++) part(rbox(0.9, 0.08, 0.16, 0.01), w, 4.2 + (i % 2) * 0.1, 0.15 + i * 0.08, -3.4, g).rotation.y = i * 0.5;
  return g;
}

/** the fishing dock's shed on the bank; the jetty is built out to the water separately */
function dock() {
  const g = new THREE.Group(), w = wood(), blue = mat(0x2f6f95, 0.75), white = mat(0xf0ece0, 0.8);
  part(rbox(5.9, 0.07, 5.9, 0.02), w, 0, 0.035, 0, g);
  part(rbox(3.2, 2.2, 2.2, 0.04), blue, -1.1, 1.15, -1.4, g);
  part(rbox(0.9, 1.7, 0.08, 0.02), white, -1.6, 0.95, -0.28, g);
  part(rbox(0.7, 0.7, 0.08, 0.02), white, -0.4, 1.35, -0.28, g);
  part(rbox(0.55, 0.55, 0.1, 0.01), glass, -0.4, 1.35, -0.27, g);
  const r = pitchedRoof(3.2, 2.2, 1.0, 'roofgrey', 0.3);
  r.position.set(-1.1, 2.25, -1.4);
  g.add(r);
  const sign = signBoard('FRESH FISH', 2.2, 0.45);
  sign.position.set(-1.1, 2.15, -0.2);
  g.add(sign);
  // nets drying on a rack
  const net = new THREE.MeshStandardMaterial({ color: 0x3f8f7a, wireframe: true });
  for (const x of [1.0, 2.7]) part(rbox(0.1, 1.8, 0.1, 0.02), w, x, 0.9, -2.4, g);
  part(rbox(1.9, 0.08, 0.08, 0.02), w, 1.85, 1.75, -2.4, g);
  part(new THREE.PlaneGeometry(1.6, 1.3, 10, 8), net, 1.85, 1.1, -2.36, g);
  for (const [n, x, z] of [['wine_barrel_01', 2.4, -1.3], ['wicker_basket_01', 1.4, -1.2]] as const) {
    const b = thing(n, x, 0.07, z, x, 1.1);
    if (b) g.add(b);
  }
  return g;
}

/** the smokehouse: a brick kiln with a tall chimney, racks of fish and a bench */
function smoke() {
  const g = new THREE.Group(), w = wood(), brick = mat(0x9a5240, 0.95), dark = mat(0x3a3230, 0.9);
  part(rbox(5.9, 0.07, 5.9, 0.02), mat(0xb5ab98, 0.95), 0, 0.035, 0, g);
  part(rbox(4.2, 2.3, 2.6, 0.05), brick, -0.4, 1.2, -1.3, g);
  const r = pitchedRoof(4.2, 2.6, 1.3, 'rooftile', 0.3);
  r.position.set(-0.4, 2.35, -1.3);
  g.add(r);
  part(rbox(0.8, 3.0, 0.8, 0.04), brick, -1.8, 3.4, -1.7, g);
  part(rbox(1.0, 0.2, 1.0, 0.03), dark, -1.8, 4.95, -1.7, g);
  part(rbox(1.5, 1.7, 0.1, 0.02), dark, -1.1, 0.95, 0.02, g);
  part(rbox(1.2, 0.35, 0.12, 0.02), mat(0xff7a1a, 0.6, 0, 0xff5a00, 1.4), -1.1, 0.35, 0.04, g);
  const sign = signBoard('SMOKEHOUSE', 2.4, 0.45);
  sign.position.set(-0.4, 2.3, 0.1);
  g.add(sign);
  // fish hanging on a rack
  const fish = mat(0xc98a3a, 0.45, 0.2);
  for (const x of [0.5, 2.6]) part(rbox(0.1, 1.9, 0.1, 0.02), w, x, 0.95, 1.0, g);
  for (const y of [1.0, 1.8]) {
    part(rbox(2.2, 0.06, 0.06, 0.01), w, 1.55, y, 1.0, g);
    for (let i = 0; i < 8; i++) part(new THREE.SphereGeometry(0.1, 7, 6), fish, 0.72 + i * 0.24, y - 0.28, 1.0, g).scale.set(0.45, 2.3, 0.9);
  }
  part(rbox(1.6, 0.1, 0.7, 0.02), w, -1.6, 0.85, 1.6, g);
  for (const x of [-2.3, -0.9]) part(rbox(0.1, 0.8, 0.6, 0.02), w, x, 0.42, 1.6, g);
  return g;
}

/** the trading post: a raised store with open doors, and a yard in front with a forklift */
function depot() {
  const g = new THREE.Group(), w = wood(), wall = mat(0x8a5a3a, 0.9), steel = mat(0x5a6470, 0.5, 0.3), H = 3.6;
  part(rbox(11.7, 0.1, 11.7, 0.02), mat(0xa8a598, 0.95), 0, 0.05, 0, g);
  part(rbox(10.6, H, 0.2, 0.03), wall, 0, H / 2, -5.4, g);
  for (const x of [-5.3, 5.3]) part(rbox(0.2, H, 5.4, 0.03), wall, x, H / 2, -2.7, g);
  for (const x of [-3.6, 0, 3.6]) {
    part(rbox(1.5, 0.9, 0.1, 0.02), w, x, 2.4, -5.5, g);
    part(rbox(1.3, 0.7, 0.12, 0.01), glass, x, 2.4, -5.52, g);
  }
  for (const x of [-5.3, -1.8, 1.8, 5.3]) part(rbox(0.3, H, 0.3, 0.04), w, x, H / 2, 0, g);
  part(rbox(10.9, 0.5, 0.3, 0.03), w, 0, H - 0.1, 0, g);
  const r = pitchedRoof(10.8, 5.6, 1.7, 'roofgrey', 0.4);
  r.position.set(0, H + 0.1, -2.7);
  g.add(r);
  const sign = signBoard('TRADING POST', 5.4, 0.85);
  sign.position.set(0, H + 0.55, 0.3);
  g.add(sign);
  for (const x of [-3.55, 0, 3.55]) part(rbox(0.1, 0.1, 5.2, 0.01), steel, x, 0.13, -2.7, g);
  // parked, with nobody at the wheel
  const f = buildForklift().g;
  f.traverse((o) => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
    let top: THREE.Object3D = o;
    while (top.parent && top.parent !== f) top = top.parent;
    top.visible = false;
  });
  for (const c of [...f.children]) if (!c.visible) c.removeFromParent();
  f.position.set(4.2, 0.1, 2.6);
  f.rotation.y = -2.4;
  g.add(f);
  return g;
}

/** a guard post: a stout open platform on legs, a ladder, and a fire basket to see by */
function post() {
  const g = new THREE.Group(), w = wood(), dark = mat(0x4a3626, 0.95), D = 3.5;
  part(rbox(4.6, 0.1, 4.6, 0.03), mat(0xb3a078, 0.95), 0, 0.05, 0, g);
  for (const a of [-1, 1]) for (const b of [-1, 1]) part(rbox(0.3, D + 1, 0.3, 0.04), w, a * 1.45, (D + 1) / 2, b * 1.45, g);
  for (const s of [-1, 1]) for (const [y, t] of [[1.7, 0.72], [1.7, -0.72]]) {
    part(rbox(3.7, 0.14, 0.1, 0.02), w, 0, y, s * 1.5, g).rotation.z = t;
    part(rbox(0.1, 0.14, 3.7, 0.02), w, s * 1.5, y, 0, g).rotation.x = t;
  }
  part(rbox(3.5, 0.16, 3.5, 0.03), w, 0, D - 0.08, 0, g);
  for (const s of [-1, 1]) for (const y of [0.42, 0.86]) {
    part(rbox(3.2, 0.2, 0.08, 0.02), w, 0, D + y, s * 1.5, g);
    part(rbox(0.08, 0.2, 3.2, 0.02), w, s * 1.5, D + y, 0, g);
  }
  // the ladder up the front
  for (const x of [-0.28, 0.28]) part(rbox(0.09, 4.1, 0.09, 0.02), dark, x, 1.95, 1.95, g).rotation.x = -0.2;
  for (let i = 0; i < 9; i++) part(rbox(0.56, 0.06, 0.06, 0.01), dark, 0, 0.3 + i * 0.4, 2.29 - i * 0.081, g);
  // the fire basket
  part(new THREE.CylinderGeometry(0.05, 0.07, 1.0, 7), dark, 0, D + 0.5, 0.1, g);
  part(new THREE.CylinderGeometry(0.26, 0.14, 0.32, 9), mat(0x2a2c30, 0.6, 0.4), 0, D + 1.1, 0.1, g);
  part(new THREE.IcosahedronGeometry(0.2, 0), lampGlass, 0, D + 1.3, 0.1, g);
  // sandbags, spare arrows and a flag
  for (let i = 0; i < 5; i++) part(rbox(0.72, 0.26, 0.4, 0.1), mat(0xb8a47c, 1), -1.7 + (i % 3) * 0.78 + (i > 2 ? 0.38 : 0), 0.22 + (i > 2 ? 0.25 : 0), -2.0, g);
  part(new THREE.CylinderGeometry(0.24, 0.2, 0.6, 9), w, 1.9, 0.4, 0.6, g);
  for (let i = 0; i < 6; i++) part(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 5), mat(0xe0c08a, 0.7), 1.9 + Math.cos(i) * 0.12, 0.85, 0.6 + Math.sin(i) * 0.12, g);
  part(new THREE.CylinderGeometry(0.03, 0.04, 2.2, 6), dark, -1.45, D + 1.9, -1.45, g);
  part(rbox(0.9, 0.5, 0.03, 0.01), mat(0x3f6b2e, 0.9), -1.0, D + 2.7, -1.45, g);
  return g;
}

/** the barracks: a long hut behind sandbags, a flag, and straw targets to shoot at */
function barracks() {
  const g = new THREE.Group(), w = wood(), olive = mat(0x59633f, 0.9), dark = mat(0x3d3226, 0.95), sand = mat(0xb8a47c, 1), straw = mat(0xd8b860, 1);
  part(rbox(11.6, 0.1, 11.6, 0.03), mat(0xa89670, 0.95), 0, 0.05, 0, g);
  part(rbox(10.2, 2.7, 4.6, 0.06), w, 0, 1.45, -2.9, g);
  for (const s of [-1, 1]) part(rbox(10.8, 0.16, 3.2, 0.03), olive, 0, 3.45, -2.9 + s * 1.25, g).rotation.x = s * 0.5;
  for (const x of [-5.05, 5.05]) part(new THREE.CylinderGeometry(0.02, 2.3, 1.3, 4, 1).rotateY(Math.PI / 4).scale(0.06, 1, 1.38), w, x, 3.35, -2.9, g);
  part(rbox(1.3, 2.1, 0.12, 0.02), dark, 0, 1.15, -0.58, g);
  for (const x of [-3.6, -1.9, 1.9, 3.6]) part(rbox(0.95, 0.8, 0.1, 0.02), glass, x, 1.75, -0.57, g);
  const sign = signBoard('BARRACKS', 3, 0.62);
  sign.position.set(0, 2.62, -0.42);
  g.add(sign);
  // sandbags along the front, with a way in
  for (const s of [-1, 1]) for (let y = 0; y < 3; y++) for (let i = 0; i < 5 - (y > 1 ? 1 : 0); i++) part(rbox(0.78, 0.27, 0.44, 0.1), sand, s * (1.7 + i * 0.8 + (y % 2) * 0.35), 0.24 + y * 0.25, 5.1, g);
  // the flag
  part(new THREE.CylinderGeometry(0.05, 0.07, 6.4, 7), mat(0xd8d4c8, 0.6), 4.7, 3.2, 1.2, g);
  part(rbox(1.7, 1.0, 0.04, 0.01), mat(0x2f6b4a, 0.9), 3.8, 5.7, 1.2, g);
  part(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 12).rotateX(Math.PI / 2), mat(0xf2c94c, 0.8), 3.8, 5.7, 1.2, g);
  // targets, crates and a rack
  for (const x of [-4.4, -2.9]) {
    part(rbox(0.1, 1.9, 0.1, 0.02), w, x, 0.95, 1.2, g);
    part(new THREE.CylinderGeometry(0.5, 0.5, 0.2, 14).rotateX(Math.PI / 2), straw, x, 1.5, 1.3, g);
    part(new THREE.CylinderGeometry(0.17, 0.17, 0.22, 10).rotateX(Math.PI / 2), mat(0xb8382a, 0.9), x, 1.5, 1.3, g);
  }
  for (const [x, z, y] of [[2.2, 1.1, 0], [3.1, 1.2, 0], [2.6, 1.15, 0.6]]) part(rbox(0.82, 0.56, 0.6, 0.03), olive, x, 0.38 + y, z, g);
  return g;
}

/** the army base: two rounded huts, a watch light, crates under a net, and wire along the front */
function base() {
  const g = new THREE.Group(), steel = mat(0x5d6652, 0.75, 0.25), dark = mat(0x2e332c, 0.9), sand = mat(0xb8a47c, 1), grey = mat(0x8f938c, 0.95);
  part(rbox(11.7, 0.1, 11.7, 0.03), grey, 0, 0.05, 0, g);
  for (const x of [-2.9, 2.9]) {
    part(new THREE.CylinderGeometry(2.4, 2.4, 6.2, 18, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), steel, x, 0.1, -2.4, g);
    part(rbox(1.2, 1.8, 0.12, 0.02), dark, x, 1.0, 0.72, g);
    for (let i = 0; i < 4; i++) part(new THREE.TorusGeometry(2.43, 0.06, 5, 18, Math.PI), dark, x, 0.1, -5 + i * 1.7, g);
  }
  const sign = signBoard('ARMY BASE', 3, 0.62);
  sign.position.set(0, 3.0, 0.9);
  g.add(sign);
  for (const x of [-1.3, 1.3]) part(rbox(0.12, 3.2, 0.12, 0.02), dark, x, 1.6, 0.84, g);
  // the light mast
  part(new THREE.CylinderGeometry(0.08, 0.12, 7.4, 7), dark, 5.1, 3.7, 4.6, g);
  for (const s of [-1, 1]) part(rbox(0.6, 0.42, 0.3, 0.04), lampGlass, 5.1 + s * 0.36, 7.3, 4.7, g);
  // ammunition, fuel and sandbags
  for (const [x, y, z] of [[-4.6, 0, 2.4], [-3.6, 0, 2.5], [-4.1, 0.62, 2.45], [-2.5, 0, 2.6]]) part(rbox(0.92, 0.6, 0.66, 0.03), mat(0x4d5a34, 0.9), x, 0.4 + y, z, g);
  for (const [x, z] of [[2.6, 2.6], [3.3, 2.3], [3.2, 3.1]]) part(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12), mat(0x7c3a24, 0.6, 0.3), x, 0.55, z, g);
  for (const s of [-1, 1]) for (let y = 0; y < 3; y++) for (let i = 0; i < 5; i++) part(rbox(0.78, 0.27, 0.44, 0.1), sand, s * (1.7 + i * 0.8 + (y % 2) * 0.3), 0.24 + y * 0.25, 5.2, g);
  // the star over the door of each hut
  for (const x of [-2.9, 2.9]) part(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 5).rotateX(Math.PI / 2), mat(0xf2ecd8, 0.8), x, 2.15, 0.76, g);
  return g;
}

/** what is left where the Leveller has been: broken beams, slabs and roof boards in a heap */
export function rubble() {
  const g = new THREE.Group(), m = [mat(0x6e5a44, 0.95), mat(0x8d867a, 0.95), mat(0x4a3a2e, 0.95)];
  let s = 7;
  const r = (a: number, b: number) => a + (b - a) * ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 30; i++) {
    const far = Math.sqrt(r(0, 1)) * 2.6, a = r(0, 6.3), beam = i % 3 !== 1, o = part(new THREE.BoxGeometry(beam ? r(1.2, 2.9) : r(0.5, 1.3), beam ? r(0.12, 0.24) : r(0.3, 0.6), beam ? r(0.14, 0.3) : r(0.5, 1.1)), m[i % 3], Math.cos(a) * far, 0.15 + (2.7 - far) * r(0.1, 0.5), Math.sin(a) * far, g);
    o.rotation.set(r(-0.35, 0.35), r(0, 6.3), r(-0.45, 0.45));
  }
  mergeByMaterial(g);
  return g.children.map((c) => c as THREE.Mesh);
}

/** the sniper tower: tall, thin and roofed, with sandbags round the top */
export const NEST = 7.6;
function nest() {
  const g = new THREE.Group(), w = wood(), dark = mat(0x3d3a32, 0.9), sand = mat(0xb8a47c, 1), D = NEST;
  part(rbox(4.4, 0.1, 4.4, 0.03), mat(0x9a917a, 0.95), 0, 0.05, 0, g);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const l = part(rbox(0.28, D + 0.2, 0.28, 0.03), w, a * 1.45, D / 2, b * 1.45, g);
    l.rotation.set(-b * 0.045, 0, a * 0.045);
    part(rbox(0.16, 2.3, 0.16, 0.02), w, a * 1.25, D + 1.1, b * 1.25, g);
  }
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    part(rbox(3.6, 0.13, 0.09, 0.02), w, 0, 1.4 + i * 2.2, s * 1.5, g).rotation.z = i % 2 ? 0.62 : -0.62;
    part(rbox(0.09, 0.13, 3.6, 0.02), w, s * 1.5, 1.4 + i * 2.2, 0, g).rotation.x = i % 2 ? 0.62 : -0.62;
  }
  part(rbox(3.3, 0.18, 3.3, 0.03), w, 0, D - 0.09, 0, g);
  for (const s of [-1, 1]) for (let y = 0; y < 2; y++) for (let i = 0; i < 4; i++) {
    part(rbox(0.76, 0.26, 0.34, 0.1), sand, -1.15 + i * 0.77, D + 0.15 + y * 0.24, s * 1.42, g);
    part(rbox(0.34, 0.26, 0.76, 0.1), sand, s * 1.42, D + 0.15 + y * 0.24, -1.15 + i * 0.77, g);
  }
  part(new THREE.ConeGeometry(2.7, 1.1, 4).rotateY(Math.PI / 4), mat(0x59633f, 0.9), 0, D + 2.75, 0, g);
  part(rbox(0.3, 0.3, 0.3, 0.05), lampGlass, 0, D + 2.0, 0, g);
  for (const x of [-0.28, 0.28]) part(rbox(0.08, D, 0.08, 0.02), dark, x, D / 2, 1.75, g);
  for (let i = 0; i < 17; i++) part(rbox(0.56, 0.06, 0.06, 0.01), dark, 0, 0.3 + i * 0.44, 1.75, g);
  return g;
}

/** the menders' yard: a lean-to with a bench, planks, ladders and a grindstone */
function yard() {
  const g = new THREE.Group(), w = wood(), pale = surface(new THREE.MeshStandardMaterial({ color: 0xf0cf98, roughness: 0.85 }), 'plank');
  part(rbox(5.7, 0.1, 5.7, 0.03), mat(0xb39a6c, 0.95), 0, 0.05, 0, g);
  for (const x of [-2.5, 0, 2.5]) {
    part(rbox(0.2, 3.1, 0.2, 0.03), w, x, 1.55, -2.5, g);
    part(rbox(0.2, 2.5, 0.2, 0.03), w, x, 1.25, 0.1, g);
  }
  part(rbox(5.2, 2.7, 0.12, 0.02), w, 0, 1.4, -2.55, g);
  const r = part(rbox(5.9, 0.14, 3.4, 0.03), mat(0x5c6a4a, 0.9), 0, 3.0, -1.2, g);
  r.rotation.x = 0.22;
  const sign = signBoard("MENDERS' YARD", 3.4, 0.6);
  sign.position.set(0, 2.75, 0.35);
  g.add(sign);
  // the bench, and work on it
  part(rbox(2.6, 0.12, 0.8, 0.02), w, -0.9, 0.9, -1.0, g);
  for (const x of [-2.0, 0.2]) part(rbox(0.12, 0.85, 0.7, 0.02), w, x, 0.45, -1.0, g);
  part(rbox(1.8, 0.07, 0.24, 0.01), pale, -0.9, 1.0, -1.0, g);
  // planks and posts ready to go
  for (let y = 0; y < 4; y++) for (let z = 0; z < 3; z++) part(rbox(2.4 - ((y + z) % 3) * 0.12, 0.11, 0.26, 0.01), pale, 1.3, 0.17 + y * 0.125, 1.4 + z * 0.3, g);
  for (let i = 0; i < 5; i++) part(new THREE.CylinderGeometry(0.13, 0.13, 2.4, 7).rotateZ(Math.PI / 2), w, -1.4, 0.24 + (i > 2 ? 0.23 : 0), 1.5 + (i % 3) * 0.27 + (i > 2 ? 0.13 : 0), g);
  part(new THREE.CylinderGeometry(0.42, 0.42, 0.16, 16).rotateX(Math.PI / 2), mat(0x8f8c86, 0.95), 1.7, 0.85, -0.6, g);
  part(rbox(0.9, 0.12, 0.5, 0.02), w, 1.7, 0.45, -0.6, g);
  for (const x of [-0.25, 0.25]) part(rbox(0.07, 3.0, 0.07, 0.01), w, 2.45 + x * 0.2, 1.4, 0.8 + x * 2, g).rotation.z = 0.14;
  for (let i = 0; i < 6; i++) part(rbox(0.05, 0.05, 1.0, 0.01), w, 2.6 - i * 0.062, 0.35 + i * 0.44, 0.8, g);
  return g;
}

const made = new Map<string, THREE.Group>();
/** a building's looks: the same few shapes again and again, so a whole town is cheap to draw */
export function model(kind: Kind, seed: number, level = 0) {
  const n = kind === 'cottage' ? seed % COTTAGES.length : kind === 'house' ? seed % HOUSES.length : kind === 'garden' || kind === 'park' || kind === 'flats' ? seed % 2 : kind === 'market' && level ? 1 : 0, key = kind + n;
  let g = made.get(key);
  if (!g) {
    g = kind === 'cottage' ? buildHouse(COTTAGES[n], glass) : kind === 'house' ? buildHouse(HOUSES[n], glass) : kind === 'hall' ? hall() : kind === 'well' ? well() : kind === 'garden' ? garden(n + 3) : kind === 'market' ? (n ? marketHall(market(), lampGlass) : market()) : kind === 'park' ? park(n + 5) : { camp, mill, dock, smoke, depot, post, barracks, base, nest, yard, school: () => school(glass), clinic: () => clinic(glass), garage: () => garage(glass), stop: () => stop(glass, lampGlass), flats: () => flats(n, glass), tower: () => waterTower(lampGlass), power: () => powerHouse(glass, lampGlass), stage: () => theatre(glass, lampGlass), lantern: () => greatLantern(glass, lampGlass) }[kind]();
    if (kind === 'cottage') g.position.z = -0.4;
    if (kind === 'house') {
      g.position.z = -0.95;
      g.scale.setScalar(0.95);
    }
    const box = new THREE.Group();
    box.add(g);
    mergeByMaterial(g);
    g = box;
    made.set(key, g);
  }
  return g.clone();
}
