/** The buildings a town gets once it is more than houses and work: school, clinic, buses, flats and a market hall. */
import * as THREE from 'three';
import { pitchedRoof } from '../game/nature';
import { surface } from '../game/surfaces';
import { mat, part, rbox } from '../game/util';
import { signBoard, wood } from '../forest/models';

type G = THREE.Group;
const brick = (c = 0xffffff) => surface(new THREE.MeshStandardMaterial({ color: c, roughness: 1 }), 'brick');
const stone = () => surface(new THREE.MeshStandardMaterial({ color: 0xe0d9cc, roughness: 1 }), 'stone');
/** a window in a white frame, looking along +z */
const pane = (g: G, glass: THREE.Material, x: number, y: number, z: number, w = 0.8, h = 1.05, frame = 0xf4efe2) => {
  part(rbox(w + 0.18, h + 0.18, 0.1, 0.02), mat(frame, 0.7), x, y, z, g);
  part(rbox(w, h, 0.14, 0.01), glass, x, y, z + 0.01, g);
  part(rbox(0.05, h, 0.17, 0.01), mat(frame, 0.7), x, y, z + 0.01, g);
  part(rbox(w, 0.05, 0.17, 0.01), mat(frame, 0.7), x, y + h * 0.12, z + 0.01, g);
};
const door = (g: G, x: number, z: number, c: number, w = 1.1, h = 2) => {
  part(rbox(w + 0.22, h + 0.14, 0.1, 0.02), mat(0xf4efe2, 0.7), x, h / 2 + 0.1, z, g);
  part(rbox(w, h, 0.16, 0.02), mat(c, 0.6), x, h / 2 + 0.05, z, g);
  part(new THREE.SphereGeometry(0.05, 8, 6), mat(0xd8b060, 0.35, 0.7), x + w * 0.35, h * 0.5, z + 0.12, g);
};

/** brick, with a bell tower, and a yard full of things to climb on */
export function school(glass: THREE.Material) {
  const g = new THREE.Group(), b = brick(0xffe8d8), st = stone(), w = wood(), blue = mat(0x2f6fa5, 0.6), yellow = mat(0xf0b929, 0.6), red = mat(0xd0452f, 0.6), white = mat(0xf6f2e8, 0.8);
  part(rbox(11.7, 0.08, 11.7, 0.02), mat(0x7fa650, 1), 0, 0.04, 0, g);
  part(rbox(10.8, 0.05, 5.6, 0.02), mat(0xb9705a, 0.95), 0, 0.085, 2.7, g);
  part(rbox(10.4, 3.1, 3.9, 0.05), b, 0, 1.6, -3.3, g);
  part(rbox(10.6, 0.5, 4.1, 0.05), st, 0, 0.25, -3.3, g);
  const r = pitchedRoof(10.4, 3.9, 1.7, 'roofgrey', 0.35);
  r.position.set(0, 3.1, -3.3);
  g.add(r);
  for (const s of [-1, 1]) part(rbox(0.16, 1.5, 3.0, 0.02), b, s * 5.12, 3.4, -3.3, g).scale.set(1, 0.7, 0.6);
  for (const x of [-4.2, -2.9, 2.9, 4.2]) pane(g, glass, x, 1.75, -1.33, 0.85, 1.35);
  // the porch, and the bell above it
  part(rbox(2.5, 4.3, 1.7, 0.05), b, 0, 2.15, -1.7, g);
  door(g, 0, -0.82, 0x2f6fa5, 1.4, 2.1);
  part(rbox(2.9, 0.18, 2.1, 0.03), white, 0, 4.35, -1.7, g);
  for (const a of [-1, 1]) for (const c of [-1, 1]) part(rbox(0.17, 1.4, 0.17, 0.02), white, a * 0.85, 5.1, -1.7 + c * 0.6, g);
  part(new THREE.CylinderGeometry(0.16, 0.36, 0.5, 14), mat(0xd9a63a, 0.3, 0.7), 0, 5.2, -1.7, g);
  part(new THREE.SphereGeometry(0.1, 8, 6), mat(0x8a6a2a, 0.4, 0.6), 0, 4.92, -1.7, g);
  part(new THREE.ConeGeometry(1.75, 1.4, 4).rotateY(Math.PI / 4), mat(0x3d4a56, 0.8), 0, 6.45, -1.7, g);
  const sign = signBoard('SCHOOL', 2.1, 0.5);
  sign.position.set(0, 2.95, -0.82);
  g.add(sign);
  // swings
  for (const x of [-5.0, -2.5]) for (const s of [-1, 1]) part(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), red, x, 1.18, 2.5 + s * 0.45, g).rotation.x = s * -0.36;
  part(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8).rotateZ(Math.PI / 2), red, -3.75, 2.3, 2.5, g);
  for (const x of [-4.35, -3.15]) {
    for (const s of [-0.22, 0.22]) part(new THREE.CylinderGeometry(0.015, 0.015, 1.75, 4), mat(0x55595f, 0.5, 0.5), x + s, 1.42, 2.5, g);
    part(rbox(0.52, 0.06, 0.24, 0.02), w, x, 0.55, 2.5, g);
  }
  // the slide
  for (const x of [3.2, 3.9]) part(rbox(0.08, 1.9, 0.08, 0.02), blue, x, 0.95, 0.6, g);
  for (let i = 0; i < 5; i++) part(rbox(0.7, 0.06, 0.08, 0.01), blue, 3.55, 0.35 + i * 0.35, 0.55, g);
  part(rbox(0.8, 0.08, 0.7, 0.02), blue, 3.55, 1.75, 0.95, g);
  const slide = part(rbox(0.7, 0.07, 2.7, 0.02), yellow, 3.55, 1.0, 2.35, g);
  slide.rotation.x = 0.58;
  for (const x of [3.2, 3.9]) part(rbox(0.05, 0.22, 2.7, 0.01), yellow, x, 1.1, 2.35, g).rotation.x = 0.58;
  // hopscotch
  for (let i = 0; i < 6; i++) for (const s of i % 2 ? [-0.32, 0.32] : [0]) part(rbox(0.56, 0.02, 0.56, 0.005), i % 2 ? yellow : white, s, 0.115, 1.0 + i * 0.6, g);
  // a low fence round the front
  for (const [x, l] of [[-3.7, 4.0], [3.7, 4.0]]) {
    for (const y of [0.4, 0.75]) part(rbox(l, 0.07, 0.06, 0.01), white, x, y, 5.6, g);
    for (let i = 0; i <= 10; i++) part(rbox(0.09, 0.95, 0.05, 0.01), white, x - l / 2 + (i * l) / 10, 0.5, 5.6, g);
  }
  return g;
}

export function clinic(glass: THREE.Material) {
  const g = new THREE.Group(), wall = mat(0xf4f1ea, 0.85), green = mat(0x2f9a6a, 0.6), st = stone(), w = wood();
  part(rbox(5.8, 0.08, 5.8, 0.02), mat(0xc6bfae, 0.95), 0, 0.04, 0, g);
  part(rbox(5.2, 3.0, 3.3, 0.05), wall, 0, 1.5, -1.1, g);
  part(rbox(5.35, 0.45, 3.45, 0.04), st, 0, 0.22, -1.1, g);
  part(rbox(5.26, 0.22, 3.36, 0.02), green, 0, 2.72, -1.1, g);
  const r = pitchedRoof(5.2, 3.3, 1.3, 'rooftile', 0.3);
  r.position.set(0, 3.0, -1.1);
  g.add(r);
  door(g, 0, 0.58, 0x2f9a6a, 1.15, 2.0);
  for (const x of [-1.75, 1.75]) pane(g, glass, x, 1.55, 0.56, 0.95, 1.1);
  // a porch, and the green cross that says there is a doctor
  for (const x of [-1.0, 1.0]) part(rbox(0.14, 2.35, 0.14, 0.02), w, x, 1.2, 1.55, g);
  part(rbox(2.5, 0.12, 1.3, 0.03), green, 0, 2.42, 1.1, g);
  const cross = mat(0x35c98a, 0.4, 0, 0x1fa86a, 0.9);
  part(new THREE.CylinderGeometry(0.75, 0.75, 0.12, 28).rotateX(Math.PI / 2), wall, 0, 3.35, 1.35, g);
  part(rbox(0.32, 1.05, 0.16, 0.03), cross, 0, 3.35, 1.4, g);
  part(rbox(1.05, 0.32, 0.16, 0.03), cross, 0, 3.35, 1.4, g);
  part(rbox(0.12, 1.1, 0.12, 0.02), w, 0, 2.7, 1.3, g);
  const sign = signBoard('CLINIC', 1.6, 0.36);
  sign.position.set(0, 2.42, 1.77);
  g.add(sign);
  // a bench for those who are waiting, and herbs in boxes
  part(rbox(1.5, 0.08, 0.4, 0.02), w, -1.9, 0.5, 1.4, g);
  for (const x of [-2.5, -1.3]) part(rbox(0.08, 0.45, 0.36, 0.01), w, x, 0.25, 1.4, g);
  part(rbox(1.5, 0.4, 0.5, 0.03), w, 1.95, 0.27, 1.3, g);
  for (let i = 0; i < 6; i++) part(new THREE.IcosahedronGeometry(0.17, 0), mat([0x5f9a4a, 0x7ab85a, 0x9a8ad0][i % 3], 0.9), 1.4 + i * 0.22, 0.56, 1.3, g);
  return g;
}

/** an open shed the buses stand in, facing the street */
export function garage(glass: THREE.Material) {
  const g = new THREE.Group(), w = wood(), b = brick(0xf0dccb), yellow = mat(0xf0c23a, 0.7), H = 3.7;
  part(rbox(11.7, 0.1, 11.7, 0.02), mat(0x8e8f92, 0.95), 0, 0.05, 0, g);
  part(rbox(11.2, H, 0.25, 0.03), b, 0, H / 2, -5.3, g);
  for (const x of [-5.5, 5.5]) part(rbox(0.25, H, 5.6, 0.03), b, x, H / 2, -2.5, g);
  for (const x of [-1.85, 1.85]) part(rbox(0.26, H, 0.26, 0.03), w, x, H / 2, 0.2, g);
  part(rbox(11.4, 0.75, 0.3, 0.03), mat(0xc23a2c, 0.6), 0, H - 0.15, 0.3, g);
  const r = pitchedRoof(11.2, 5.9, 1.5, 'roofgrey', 0.35);
  r.position.set(0, H + 0.1, -2.5);
  g.add(r);
  const sign = signBoard('BUS GARAGE', 4.6, 0.7);
  sign.position.set(0, H + 0.45, 0.95);
  g.add(sign);
  for (const x of [-3.6, 0, 3.6]) {
    part(rbox(1.4, 0.8, 0.12, 0.01), glass, x, 2.6, -5.44, g);
    for (const s of [-1.35, 1.35]) part(rbox(0.1, 0.02, 7.2, 0.005), yellow, x + s, 0.11, 0.6, g);
  }
  // tyres, a pump and oil
  for (let i = 0; i < 3; i++) part(new THREE.TorusGeometry(0.33, 0.13, 8, 16).rotateX(Math.PI / 2), mat(0x1d1f22, 0.9), 5.1, 0.24 + i * 0.24, 3.0, g);
  part(rbox(0.55, 1.4, 0.45, 0.06), mat(0xc23a2c, 0.5), -5.2, 0.8, 3.2, g);
  part(rbox(0.4, 0.35, 0.47, 0.02), mat(0xf4ead2, 0.5), -5.2, 1.2, 3.2, g);
  return g;
}

/** a shelter on a small square of paving, with a bench, a sign and a tree */
export function stop(glass: THREE.Material, lamp: THREE.Material) {
  const g = new THREE.Group(), w = wood(), red = mat(0xc23a2c, 0.55), steel = mat(0x4a5058, 0.5, 0.4), leaf = [0x5f9440, 0x6fa348, 0x558a3a];
  part(rbox(5.9, 0.07, 5.9, 0.02), mat(0x7fa650, 1), 0, 0.035, 0, g);
  part(rbox(5.9, 0.05, 2.7, 0.02), mat(0xc0b8a6, 0.95), 0, 0.07, 1.6, g);
  for (const x of [-1.6, 1.6]) for (const z of [0.4, 1.7]) part(rbox(0.12, 2.4, 0.12, 0.02), red, x, 1.25, z, g);
  part(rbox(3.8, 0.14, 2.0, 0.05), red, 0, 2.5, 1.05, g);
  part(rbox(3.1, 1.5, 0.06, 0.01), glass, 0, 1.45, 0.4, g);
  for (const x of [-1.6, 1.6]) part(rbox(0.06, 1.5, 1.1, 0.01), glass, x, 1.45, 1.05, g);
  part(rbox(2.6, 0.09, 0.42, 0.02), w, 0, 0.55, 0.75, g);
  for (const x of [-1.1, 1.1]) part(rbox(0.1, 0.5, 0.36, 0.02), steel, x, 0.3, 0.75, g);
  const sign = signBoard('BUS STOP', 1.9, 0.36);
  sign.position.set(0, 2.5, 2.07);
  g.add(sign);
  part(new THREE.CylinderGeometry(0.045, 0.055, 3.0, 8), steel, 2.5, 1.5, 2.4, g);
  part(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 24).rotateX(Math.PI / 2), red, 2.5, 2.95, 2.4, g);
  part(new THREE.CylinderGeometry(0.28, 0.28, 0.09, 20).rotateX(Math.PI / 2), lamp, 2.5, 2.95, 2.4, g);
  for (const [x, z, k] of [[-1.9, -1.6, 1], [1.7, -1.9, 0.85]]) {
    part(new THREE.CylinderGeometry(0.11, 0.17, 1.7 * k, 8), w, x, 0.85 * k, z, g);
    for (let i = 0; i < 5; i++) part(new THREE.IcosahedronGeometry(0.72 * k, 1), mat(leaf[i % 3], 1), x + Math.cos(i * 2.4) * 0.45, (2.0 + (i % 3) * 0.35) * k, z + Math.sin(i * 2.4) * 0.45, g);
  }
  for (let i = 0; i < 9; i++) part(new THREE.IcosahedronGeometry(0.11, 0), mat([0xe85a7a, 0xf2c030, 0xf4f0e8][i % 3], 0.9), -0.7 + (i % 5) * 0.35, 0.16, -1.2 - (i > 4 ? 0.4 : 0), g);
  return g;
}

/** four floors under one roof, shops' awnings at the bottom and washing at the top */
export function flats(n: number, glass: THREE.Material) {
  const g = new THREE.Group(), [tint, trim, paint] = [[0xffe2cf, 0xf2ead8, 0x2f5a6a], [0xe9e4da, 0xffffff, 0x8a3a2c]][n], b = brick(tint), st = stone(), edge = mat(trim, 0.8), F = 2.35, W = 5.0, D = 4.3, z = -0.55;
  part(rbox(5.8, 0.07, 5.8, 0.02), mat(0xb5ab98, 0.95), 0, 0.035, 0, g);
  part(rbox(W, F * 4, D, 0.05), b, 0, F * 2, z, g);
  part(rbox(W + 0.12, 0.6, D + 0.12, 0.04), st, 0, 0.3, z, g);
  for (let f = 1; f <= 4; f++) part(rbox(W + 0.16, 0.14, D + 0.16, 0.02), edge, 0, F * f, z, g);
  const r = pitchedRoof(W, D, 1.7, n ? 'roofgrey' : 'rooftile', 0.25);
  r.position.set(0, F * 4 + 0.05, z);
  g.add(r);
  const front = z + D / 2;
  for (let f = 0; f < 4; f++)
    for (const x of [-1.65, 0, 1.65]) {
      if (!f && !x) continue;
      pane(g, glass, x, F * f + 1.3, front, 0.75, 1.05, trim);
      const back = new THREE.Group();
      back.rotation.y = Math.PI;
      back.position.z = z * 2;
      pane(back, glass, x, F * f + 1.3, front, 0.75, 1.05, trim);
      g.add(back);
    }
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.rotation.y = (s * Math.PI) / 2;
    e.position.set((s * W) / 2, 0, z);
    for (let f = 0; f < 4; f++) for (const x of [-1, 1]) pane(e, glass, x, F * f + 1.3, 0, 0.65, 0.95, trim);
    g.add(e);
  }
  door(g, 0, front, paint, 1.0, 1.85);
  // balconies
  for (const [f, x] of [[1, -1.65], [2, 1.65], [3, -1.65], [1, 1.65], [3, 1.65], [2, -1.65]]) {
    part(rbox(1.35, 0.1, 0.75, 0.02), edge, x, F * f + 0.08, front + 0.36, g);
    part(rbox(1.35, 0.06, 0.05, 0.01), mat(paint, 0.6), x, F * f + 0.85, front + 0.71, g);
    for (let i = 0; i < 6; i++) part(rbox(0.04, 0.75, 0.04, 0.01), mat(paint, 0.6), x - 0.63 + i * 0.252, F * f + 0.48, front + 0.71, g);
    for (let i = 0; i < 4; i++) part(new THREE.IcosahedronGeometry(0.12, 0), mat([0xe85a7a, 0x5f9440, 0xf2c030][i % 3], 0.9), x - 0.4 + i * 0.26, F * f + 0.95, front + 0.7, g);
  }
  for (const x of [-1.65, 1.65]) part(rbox(1.3, 0.08, 0.7, 0.02), mat(paint, 0.8), x, 2.0, front + 0.3, g).rotation.x = 0.35;
  for (const x of [-1.5, 1.5]) part(rbox(0.7, 1.3, 0.6, 0.02), b, x, F * 4 + 1.6, z - 0.5, g);
  return g;
}

/** the market when it has grown up: iron posts and a glass roof over the stalls */
export function marketHall(stalls: G, lamp: THREE.Material) {
  const g = new THREE.Group(), iron = mat(0x24554a, 0.5, 0.3), cream = mat(0xf4ead2, 0.75);
  g.add(stalls);
  for (const x of [-2.8, 0, 2.8]) for (const z of [-2.8, 2.8]) {
    if (!x && z > 0) continue;
    part(new THREE.CylinderGeometry(0.1, 0.13, 3.6, 10), iron, x, 1.8, z, g);
    part(rbox(0.34, 0.3, 0.34, 0.03), iron, x, 0.15, z, g);
  }
  for (const s of [-1, 1]) {
    part(rbox(5.9, 0.34, 0.16, 0.02), iron, 0, 3.6, s * 2.8, g);
    part(rbox(0.16, 0.34, 5.9, 0.02), iron, s * 2.8, 3.6, 0, g);
  }
  const pale = new THREE.MeshStandardMaterial({ color: 0xcfe6ea, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.38, side: THREE.DoubleSide });
  // the barrel of the roof
  const arch = new THREE.CylinderGeometry(3.0, 3.0, 5.9, 20, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  part(arch, pale, 0, 0, 0, g).castShadow = false;
  const top = g.children[g.children.length - 1];
  top.scale.set(1, 0.55, 1);
  top.position.y = 3.7;
  for (let i = 0; i < 6; i++) {
    const rib = part(new THREE.TorusGeometry(3.0, 0.06, 6, 24, Math.PI), iron, 0, 3.7, -2.9 + i * 1.16, g);
    rib.scale.set(1, 0.55, 1);
  }
  part(rbox(0.14, 0.12, 5.9, 0.02), iron, 0, 5.36, 0, g);
  const sign = signBoard('MARKET HALL', 3.4, 0.62);
  sign.position.set(0, 4.0, 2.99);
  g.add(sign);
  part(rbox(3.6, 0.78, 0.08, 0.02), cream, 0, 4.0, 2.93, g);
  for (const x of [-1.4, 1.4]) part(new THREE.SphereGeometry(0.17, 12, 8), lamp, x, 3.25, 0, g);
  return g;
}
