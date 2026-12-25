/** The big things a town builds when it can: a water tower, a power house, a theatre, and the Great Lantern. */
import * as THREE from 'three';
import { pitchedRoof } from '../game/nature';
import { surface } from '../game/surfaces';
import { mat, part, rbox } from '../game/util';
import { signBoard, wood } from '../forest/models';

type G = THREE.Group;
const brick = (c = 0xffffff) => surface(new THREE.MeshStandardMaterial({ color: c, roughness: 1 }), 'brick');
const stone = (c = 0xe0d9cc) => surface(new THREE.MeshStandardMaterial({ color: c, roughness: 1 }), 'stone');
/** a bar from one point to another */
const strut = (g: G, m: THREE.Material, a: [number, number, number], b: [number, number, number], r: number) => {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), o = part(new THREE.CylinderGeometry(r, r, d.length(), 8), m, (p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, g);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
};
const bush = (g: G, x: number, z: number, r = 0.5) => {
  for (let i = 0; i < 4; i++) part(new THREE.IcosahedronGeometry(r * (0.7 + (i % 3) * 0.15), 1), mat([0x5f9440, 0x6fa348, 0x558a3a][i % 3], 1), x + Math.cos(i * 1.7) * r * 0.5, r * 0.7 + (i % 2) * r * 0.4, z + Math.sin(i * 1.7) * r * 0.5, g);
};

/** a wooden tank on iron legs */
export function waterTower(lamp: THREE.Material) {
  const g = new THREE.Group(), iron = mat(0x37505c, 0.5, 0.4), w = wood(), st = stone(), hoop = mat(0x2a2f34, 0.5, 0.5);
  part(rbox(5.8, 0.08, 5.8, 0.02), mat(0x7fa650, 1), 0, 0.04, 0, g);
  part(new THREE.CylinderGeometry(2.5, 2.6, 0.16, 28), mat(0xbdb5a4, 0.95), 0, 0.12, 0, g);
  const H = 7.4, foot = 2.0, top = 1.45, leg = (s: number, y: number): [number, number, number] => {
    const a = Math.PI / 4 + (s * Math.PI) / 2, r = (foot + (top - foot) * (y / H)) * Math.SQRT2 * 0.92;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  for (let s = 0; s < 4; s++) {
    part(rbox(0.7, 0.4, 0.7, 0.05), st, leg(s, 0)[0], 0.3, leg(s, 0)[2], g);
    strut(g, iron, leg(s, 0.3), leg(s, H), 0.13);
    for (const [a, b] of [[0.5, 3.8], [3.8, 7.1]]) {
      strut(g, iron, leg(s, b), leg(s + 1, b), 0.07);
      strut(g, iron, leg(s, a), leg(s + 1, b), 0.045);
      strut(g, iron, leg(s + 1, a), leg(s, b), 0.045);
    }
  }
  part(new THREE.CylinderGeometry(0.16, 0.16, H, 10), iron, 0, H / 2, 0, g);
  part(new THREE.CylinderGeometry(2.7, 2.7, 0.18, 28), w, 0, H + 0.05, 0, g);
  // the tank, with its hoops, and a rail to walk round it
  part(new THREE.CylinderGeometry(2.05, 2.15, 3.3, 24), w, 0, H + 1.8, 0, g);
  for (const y of [0.5, 1.4, 2.3, 3.2]) part(new THREE.TorusGeometry(2.12 - y * 0.02, 0.05, 6, 32).rotateX(Math.PI / 2), hoop, 0, H + y, 0, g);
  part(new THREE.ConeGeometry(2.5, 1.6, 24), mat(0x7a3a2c, 0.8), 0, H + 4.25, 0, g);
  part(new THREE.SphereGeometry(0.17, 10, 8), lamp, 0, H + 5.12, 0, g);
  part(new THREE.TorusGeometry(2.65, 0.035, 5, 36).rotateX(Math.PI / 2), iron, 0, H + 0.95, 0, g);
  for (let i = 0; i < 14; i++) part(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 5), iron, Math.cos((i / 14) * 6.283) * 2.65, H + 0.55, Math.sin((i / 14) * 6.283) * 2.65, g);
  // a ladder up the front, and a tap at the bottom
  for (const x of [-0.22, 0.22]) strut(g, iron, [x, 0.2, 2.35], [x, H + 0.9, 2.62], 0.03);
  for (let i = 0; i < 19; i++) part(rbox(0.44, 0.035, 0.035, 0.005), iron, 0, 0.5 + i * 0.4, 2.36 + i * 0.0135, g);
  part(rbox(1.3, 0.5, 0.7, 0.05), st, -1.3, 0.42, 2.0, g);
  part(rbox(1.1, 0.06, 0.5, 0.01), mat(0x4fa3c8, 0.2, 0.1), -1.3, 0.66, 2.0, g);
  const sign = signBoard('LANTERN FORD', 3.0, 0.55);
  sign.position.set(0, H + 2.0, 2.16);
  g.add(sign);
  return g;
}

/** a brick engine hall with tall windows, two chimneys and the wires that leave it */
export function powerHouse(glass: THREE.Material, lamp: THREE.Material) {
  const g = new THREE.Group(), b = brick(0xf0d4c2), st = stone(), iron = mat(0x39434b, 0.5, 0.45), cream = mat(0xf2ead8, 0.8), copper = mat(0xb8703a, 0.35, 0.7);
  part(rbox(11.7, 0.1, 11.7, 0.02), mat(0xa09a8c, 0.95), 0, 0.05, 0, g);
  part(rbox(8.2, 5.2, 5.6, 0.06), b, -1.2, 2.6, -2.2, g);
  part(rbox(8.4, 0.7, 5.8, 0.05), st, -1.2, 0.35, -2.2, g);
  part(rbox(8.5, 0.3, 5.9, 0.04), cream, -1.2, 5.2, -2.2, g);
  const r = pitchedRoof(8.2, 5.6, 1.7, 'roofgrey', 0.35);
  r.position.set(-1.2, 5.3, -2.2);
  g.add(r);
  for (const x of [-4.2, -2.7, 0.3, 1.8]) {
    part(rbox(1.0, 2.9, 0.12, 0.02), cream, x, 2.7, 0.62, g);
    part(rbox(0.82, 2.7, 0.16, 0.01), glass, x, 2.7, 0.63, g);
    part(new THREE.CylinderGeometry(0.41, 0.41, 0.16, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), glass, x, 4.05, 0.63, g);
    for (const y of [1.9, 2.8, 3.7]) part(rbox(0.82, 0.05, 0.19, 0.01), iron, x, y, 0.63, g);
  }
  part(rbox(1.7, 2.5, 0.16, 0.02), mat(0x2f5a4a, 0.6), -1.2, 1.4, 0.64, g);
  part(rbox(2.0, 0.2, 0.3, 0.02), cream, -1.2, 2.75, 0.68, g);
  const sign = signBoard('POWER HOUSE', 3.0, 0.5);
  sign.position.set(-1.2, 4.55, 0.7);
  g.add(sign);
  for (const [x, h] of [[-3.6, 10.5], [-1.4, 9.4]]) {
    part(new THREE.CylinderGeometry(0.42, 0.62, h, 16), b, x, h / 2, -4.0, g);
    part(new THREE.CylinderGeometry(0.56, 0.5, 0.5, 16), st, x, h, -4.0, g);
  }
  // the boiler outside, with its pipes
  part(new THREE.CylinderGeometry(1.15, 1.15, 4.2, 22).rotateX(Math.PI / 2), copper, 4.3, 1.75, -1.6, g);
  for (const z of [-3.2, -1.6, 0]) part(new THREE.TorusGeometry(1.17, 0.06, 6, 28), iron, 4.3, 1.75, z, g);
  for (const z of [-3, -0.2]) part(rbox(1.9, 0.9, 0.5, 0.04), st, 4.3, 0.5, z, g);
  part(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 18).rotateX(Math.PI / 2), iron, 4.3, 1.75, 0.55, g);
  strut(g, copper, [4.3, 2.8, -2.4], [4.3, 4.2, -2.4], 0.17);
  strut(g, copper, [4.3, 4.2, -2.4], [2.6, 4.2, -2.4], 0.17);
  // a flywheel turning in the yard behind a rail
  const wheel = new THREE.Group();
  wheel.name = 'blade';
  part(new THREE.TorusGeometry(1.15, 0.12, 10, 36), iron, 0, 0, 0, wheel);
  for (let i = 0; i < 6; i++) part(rbox(0.09, 2.2, 0.09, 0.01), iron, 0, 0, 0, wheel).rotation.z = (i * Math.PI) / 6;
  part(new THREE.CylinderGeometry(0.2, 0.2, 0.4, 12).rotateX(Math.PI / 2), copper, 0, 0, 0, wheel);
  wheel.position.set(-3.6, 1.5, 2.6);
  g.add(wheel);
  for (const x of [-4.0, -3.2]) part(rbox(0.2, 1.5, 0.3, 0.02), st, x, 0.8, 2.25, g);
  // poles and wires
  for (const x of [1.4, 5.0]) {
    part(new THREE.CylinderGeometry(0.09, 0.13, 6.4, 8), wood(), x, 3.2, 4.2, g);
    part(rbox(0.12, 0.12, 1.7, 0.02), wood(), x, 5.9, 4.2, g);
    for (const z of [-0.7, 0, 0.7]) part(new THREE.CylinderGeometry(0.06, 0.08, 0.2, 8), cream, x, 6.06, 4.2 + z, g);
    part(new THREE.SphereGeometry(0.16, 10, 8), lamp, x, 5.4, 4.5, g);
  }
  for (const z of [-0.7, 0, 0.7]) {
    strut(g, iron, [1.4, 6.12, 4.2 + z], [5.0, 6.12, 4.2 + z], 0.018);
    strut(g, iron, [1.4, 6.12, 4.2 + z], [0.4, 5.1, 0.6 + z * 0.5], 0.018);
  }
  for (let i = 0; i < 7; i++) part(new THREE.CylinderGeometry(0.17, 0.17, 1.9, 8).rotateZ(Math.PI / 2), wood(), -1.0, 0.27 + (i > 3 ? 0.3 : 0), 3.6 + (i % 4) * 0.35 + (i > 3 ? 0.17 : 0), g);
  return g;
}

/** a small theatre: columns, a striped canopy, posters and lamps all round the sign */
export function theatre(glass: THREE.Material, lamp: THREE.Material) {
  const g = new THREE.Group(), wall = mat(0xf0dfc6, 0.85), red = mat(0xa8322c, 0.6), gold = mat(0xd9a63a, 0.35, 0.6), white = mat(0xf8f3e8, 0.75), st = stone();
  part(rbox(11.7, 0.09, 11.7, 0.02), mat(0xc4b79f, 0.95), 0, 0.045, 0, g);
  part(rbox(9.6, 6.0, 7.2, 0.06), wall, 0, 3.0, -1.9, g);
  part(rbox(9.8, 0.7, 7.4, 0.05), st, 0, 0.35, -1.9, g);
  part(rbox(6.4, 2.6, 4.0, 0.05), wall, 0, 7.2, -3.3, g);
  part(rbox(6.8, 0.3, 4.4, 0.04), red, 0, 8.6, -3.3, g);
  const r = pitchedRoof(9.6, 7.2, 1.9, 'rooftile', 0.35);
  r.position.set(0, 6.0, -1.9);
  g.add(r);
  // the front: steps, four columns and a gable
  for (let i = 0; i < 3; i++) part(rbox(8.6 - i * 0.5, 0.18, 1.7 - i * 0.4, 0.02), st, 0, 0.15 + i * 0.17, 2.9 - i * 0.2, g);
  for (const x of [-3.3, -1.25, 1.25, 3.3]) {
    part(new THREE.CylinderGeometry(0.27, 0.32, 4.6, 16), white, x, 2.9, 2.7, g);
    part(rbox(0.8, 0.22, 0.8, 0.03), white, x, 5.2, 2.7, g);
    part(rbox(0.78, 0.24, 0.78, 0.03), white, x, 0.7, 2.7, g);
  }
  part(rbox(8.0, 0.55, 1.4, 0.04), white, 0, 5.55, 2.3, g);
  const gable = new THREE.Shape([new THREE.Vector2(-4.1, 0), new THREE.Vector2(4.1, 0), new THREE.Vector2(0, 1.75)]);
  part(new THREE.ExtrudeGeometry(gable, { depth: 0.5, bevelEnabled: false }), white, 0, 5.8, 2.4, g);
  part(new THREE.TorusGeometry(0.42, 0.09, 8, 24), gold, -0.4, 6.45, 2.95, g);
  part(new THREE.TorusGeometry(0.42, 0.09, 8, 24), gold, 0.4, 6.6, 2.95, g);
  for (const x of [-2.3, 0, 2.3]) {
    part(rbox(1.35, 2.7, 0.14, 0.02), red, x, 1.95, 1.72, g);
    part(rbox(0.5, 1.2, 0.18, 0.01), glass, x - 0.3, 2.3, 1.72, g);
    part(rbox(0.5, 1.2, 0.18, 0.01), glass, x + 0.3, 2.3, 1.72, g);
  }
  const sign = signBoard('THEATRE', 3.6, 0.7);
  sign.position.set(0, 4.35, 3.15);
  g.add(sign);
  for (let i = 0; i < 12; i++) for (const y of [3.92, 4.78]) part(new THREE.SphereGeometry(0.075, 8, 6), lamp, -1.98 + i * 0.36, y, 3.17, g);
  for (const s of [-1, 1]) {
    // posters and long windows
    part(rbox(1.0, 1.5, 0.08, 0.01), gold, s * 4.25, 2.1, 1.74, g);
    part(rbox(0.85, 1.35, 0.1, 0.01), mat(s < 0 ? 0x2f6f8a : 0x8a3a6a, 0.8), s * 4.25, 2.1, 1.75, g);
    part(new THREE.CircleGeometry(0.26, 18), mat(0xf2d28a, 0.8), s * 4.25, 2.3, 1.81, g);
    for (const z of [-4.2, -2.4, -0.6]) part(rbox(0.14, 2.4, 0.8, 0.01), glass, s * 4.8, 3.2, z, g);
    part(new THREE.CylinderGeometry(0.05, 0.08, 3.0, 8), mat(0x2a2f34, 0.5, 0.4), s * 5.1, 1.5, 4.6, g);
    part(new THREE.SphereGeometry(0.25, 12, 9), lamp, s * 5.1, 3.15, 4.6, g);
    bush(g, s * 3.6, 4.9, 0.55);
  }
  part(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 6), mat(0x9aa3ab, 0.4, 0.5), 0, 9.6, -3.3, g);
  part(rbox(1.0, 0.55, 0.04, 0.01), red, 0.52, 10.2, -3.3, g);
  return g;
}

/** how high the light of the Great Lantern stands */
export const LIGHT = 19.6;
/** a stone tower with a room of glass at the top: the whole valley sees it */
export function greatLantern(glass: THREE.Material, lamp: THREE.Material) {
  const g = new THREE.Group(), white = mat(0xeee6d4, 0.85), red = mat(0xa8392e, 0.75), st = stone(0xf2ece0), dark = mat(0xb9ad98, 0.9), iron = mat(0x24343c, 0.45, 0.5), gold = mat(0xe0ac3c, 0.3, 0.7), w = wood();
  part(rbox(11.7, 0.09, 11.7, 0.02), mat(0x7fa650, 1), 0, 0.045, 0, g);
  part(new THREE.CylinderGeometry(5.4, 5.6, 0.3, 40), dark, 0, 0.2, 0, g);
  part(new THREE.CylinderGeometry(4.4, 4.6, 0.35, 40), st, 0, 0.5, 0, g);
  part(new THREE.CylinderGeometry(3.0, 3.35, 3.4, 12), st, 0, 2.3, 0, g);
  part(new THREE.CylinderGeometry(1.75, 2.75, 12.6, 24), white, 0, 10.2, 0, g);
  for (const y of [6.1, 10.3, 14.5]) part(new THREE.CylinderGeometry(2.79 - ((y + 0.95 - 3.9) / 12.6), 2.79 - ((y - 0.95 - 3.9) / 12.6), 1.9, 24), red, 0, y, 0, g);
  for (const [y, r] of [[4.05, 3.15], [8.2, 2.5], [12.4, 2.18]]) part(new THREE.CylinderGeometry(r, r + 0.08, 0.32, 24), dark, 0, y, 0, g);
  // a door, and windows winding up with the stairs
  part(rbox(1.5, 2.3, 0.4, 0.04), w, 0, 1.75, 3.05, g);
  part(rbox(2.0, 0.3, 0.7, 0.03), dark, 0, 3.05, 3.05, g);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.95 + 0.5, y = 5.2 + i * 1.18, r = 2.75 - ((y - 3.9) / 12.6) * 1.0, o = new THREE.Group();
    o.rotation.y = a;
    part(rbox(0.66, 1.0, 0.2, 0.03), dark, 0, y, r - 0.06, o);
    part(rbox(0.46, 0.8, 0.26, 0.01), glass, 0, y, r - 0.05, o);
    g.add(o);
  }
  // the gallery and the glass room
  part(new THREE.CylinderGeometry(2.75, 1.9, 0.9, 24), dark, 0, 16.9, 0, g);
  part(new THREE.CylinderGeometry(2.85, 2.85, 0.16, 28), iron, 0, 17.4, 0, g);
  part(new THREE.TorusGeometry(2.75, 0.05, 6, 40).rotateX(Math.PI / 2), iron, 0, 18.35, 0, g);
  for (let i = 0; i < 20; i++) part(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 5), iron, Math.cos((i / 20) * 6.283) * 2.75, 17.9, Math.sin((i / 20) * 6.283) * 2.75, g);
  part(new THREE.CylinderGeometry(1.55, 1.6, 0.6, 12), iron, 0, 17.7, 0, g);
  part(new THREE.CylinderGeometry(1.05, 1.05, 2.5, 16), lamp, 0, LIGHT - 0.4, 0, g);
  for (let i = 0; i < 12; i++) part(rbox(0.09, 2.9, 0.09, 0.01), iron, Math.cos((i / 12) * 6.283) * 1.5, LIGHT - 0.4, Math.sin((i / 12) * 6.283) * 1.5, g);
  for (const y of [-0.4, 0.4]) part(new THREE.TorusGeometry(1.5, 0.045, 6, 24).rotateX(Math.PI / 2), iron, 0, LIGHT + y, 0, g);
  part(new THREE.CylinderGeometry(0.4, 2.1, 1.5, 12), mat(0x2f6a5c, 0.45, 0.4), 0, 21.35, 0, g);
  part(new THREE.SphereGeometry(0.48, 16, 12), gold, 0, 22.4, 0, g);
  part(new THREE.ConeGeometry(0.1, 1.5, 8), gold, 0, 23.4, 0, g);
  // lamps, seats and flowers round the foot
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * 4.9, z = Math.sin(a) * 4.9;
    part(new THREE.CylinderGeometry(0.05, 0.08, 1.7, 8), iron, x, 1.2, z, g);
    part(new THREE.SphereGeometry(0.2, 10, 8), lamp, x, 2.15, z, g);
  }
  for (const [x, z] of [[-5.1, -5.1], [5.1, -5.1], [-5.1, 5.1], [5.1, 5.1]]) bush(g, x, z, 0.6);
  const sign = signBoard('THE GREAT LANTERN', 3.4, 0.5);
  sign.position.set(0, 3.75, 3.3);
  g.add(sign);
  return g;
}
