/**
 * The roads of River Landing, and everything that moves along them.
 * A main road runs past the south of the landing. Two side roads join it: one brings vans and lorries in to
 * their yards, the other takes them out again. A paved market street, pavements and a crossing are for people
 * on foot, who walk in from the south lane or the west and leave the same way, right out of sight.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, rbox, mat, pick, rand } from '../game/util';
import { thing } from '../game/kit';
import { V, buildTruck, signBoard, wood, type TruckType } from '../forest/models';

/** the main road's two lanes: west on the landing's side, east on the far side */
const WEST = 32.3, EAST = 35.7;
const MAIN = [30.6, 37.4];
/** the side roads: in on the east, out on the west */
const IN_X = 84, OUT_X = 25;
/** the footpath beside the way out */
const PATH = [18.4, 22.3];
const FAR_EAST = 122, FAR_WEST = -88;

/* ------------------------------------------------------------------ the ground */

function speckled(base: string, dots: string[], n: number, slabs: boolean) {
  const t = canvasTex(512, 512, (c) => {
    c.fillStyle = base;
    c.fillRect(0, 0, 512, 512);
    if (slabs)
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          c.fillStyle = pick(dots) + '55';
          c.fillRect(i * 128, j * 128, 128, 128);
        }
    for (let i = 0; i < n; i++) {
      c.fillStyle = pick(dots) + (slabs ? '66' : 'aa');
      const s = 1 + Math.random() * 2.2;
      c.fillRect(Math.random() * 512, Math.random() * 512, s, s);
    }
    if (slabs) {
      c.strokeStyle = '#7d766a';
      c.lineWidth = 4;
      for (let i = 0; i <= 4; i++)
        for (let j = 0; j < 4; j++) {
          c.strokeRect(((i + (j % 2) / 2) % 4) * 128, j * 128, 128, 128);
        }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildRoads(s: THREE.Scene) {
  const flat = (pts: [number, number][]) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))));
  const rect = (x0: number, x1: number, z0: number, z1: number) => flat([[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
  /** the rounded inside of a junction: sx, sz point away from its corner */
  const curve = (x: number, z: number, sx: number, sz: number, r = 3) => {
    const pts: [number, number][] = [[x, z]];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8, w = 1 - u;
      pts.push([x + sx * r * w * w, z + sz * r * u * u]);
    }
    return flat(pts);
  };
  const lay = (list: THREE.BufferGeometry[], y: number, m: THREE.Material) => {
    const o = new THREE.Mesh(mergeGeometries(list.map((g) => g.toNonIndexed()))!.rotateX(-Math.PI / 2), m);
    // the corners are drawn in either direction
    m.side = THREE.DoubleSide;
    const n = o.geometry.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    o.position.y = y;
    o.receiveShadow = true;
    s.add(o);
  };
  const tar = speckled('#54565a', ['#46484c', '#63666a', '#5b5d61', '#3e4043', '#74777a'], 9000, false);
  tar.repeat.set(1 / 5, 1 / 5);
  const slab = speckled('#b9b0a0', ['#aba291', '#c8c0b1', '#a39a8a', '#beb5a4'], 3000, true);
  slab.repeat.set(1 / 4, 1 / 4);

  const i0 = IN_X - 2.9, i1 = IN_X + 2.9, o0 = OUT_X - 2.7, o1 = OUT_X + 2.7;
  lay([
    rect(2, 45.5, 9.3, 12.4), // the market street
    rect(PATH[0], PATH[1], 12.4, MAIN[0]), rect(PATH[0], PATH[1], MAIN[1], 74), // the footpath, both sides of the road
    rect(-130, PATH[0], 28.9, MAIN[0]), rect(o1, i0, 28.9, MAIN[0]),
  ], 0.022, new THREE.MeshStandardMaterial({ map: slab, roughness: 0.95 }));
  lay([
    rect(-130, 145, MAIN[0], MAIN[1]),
    rect(i0, i1, 13.9, MAIN[0]), rect(o0, o1, 12.4, MAIN[0]),
    rect(o1, 45, 12.4, 21.4), rect(45, i0, 14.1, 19.6), // the van yard and its road
    rect(o1, i0, 21.9, 28.9), // the lorry yard
    curve(o0, MAIN[0], -1, -1, 2.2), curve(o1, MAIN[0], 1, -1, 1.7), curve(i0, MAIN[0], -1, -1, 1.7), curve(i1, MAIN[0], 1, -1),
    curve(45, 19.6, 1, 1, 1.8), curve(i0, 19.6, -1, 1, 1.8),
  ], 0.028, new THREE.MeshStandardMaterial({ map: tar, roughness: 0.93 }));

  // the paint: dashes down the middle, lines at the edges, the crossing, the bays
  const paint: THREE.BufferGeometry[] = [], mid = (MAIN[0] + MAIN[1]) / 2;
  const crossing = (x: number) => x > PATH[0] - 1.4 && x < PATH[1] + 1.2;
  for (let x = -128; x < 144; x += 3.6) if (!crossing(x) && !crossing(x + 1.8)) paint.push(rect(x, x + 1.8, mid - 0.07, mid + 0.07));
  const edges: [number, number][] = [[-130, PATH[0] - 0.8], [PATH[1] + 0.8, o0 - 2.2], [o1 + 1.7, i0 - 1.7], [i1 + 3, 145]];
  for (const [a, b] of edges) if (b > a) paint.push(rect(a, b, MAIN[0] + 0.2, MAIN[0] + 0.32));
  for (const [a, b] of [[-130, PATH[0] - 0.8], [PATH[1] + 0.8, 145]]) paint.push(rect(a, b, MAIN[1] - 0.32, MAIN[1] - 0.2));
  for (let z = MAIN[0] + 0.45; z < MAIN[1] - 0.4; z += 0.98) paint.push(rect(PATH[0], PATH[1], z, z + 0.5));
  for (const x of [PATH[1] + 0.9, PATH[0] - 1.1]) paint.push(x > 20 ? rect(x, x + 0.22, MAIN[0] + 0.4, mid - 0.2) : rect(x, x + 0.22, mid + 0.2, MAIN[1] - 0.4));
  for (const z of [12.6, 15.3, 18.3, 21.2]) paint.push(rect(31, 39, z - 0.05, z + 0.05));
  for (let z = 14; z < 28; z += 2.6) paint.push(rect(IN_X - 0.06, IN_X + 0.06, z, z + 1.2));
  // arrows: this way in, that way out
  const arrow = (x: number, z: number, d: number) => {
    paint.push(rect(x - 0.1, x + 0.1, z - 0.8, z + 0.8));
    paint.push(flat([[x - 0.42, z + d * 0.5], [x + 0.42, z + d * 0.5], [x, z + d * 1.35]]));
  };
  arrow(IN_X + 1.4, 25.5, -1);
  arrow(OUT_X, 25.2, 1);
  arrow(OUT_X, 17, 1);
  lay(paint, 0.036, new THREE.MeshStandardMaterial({ color: 0xf0ecdf, roughness: 0.8 }));

  // kerbs, left open where the roads meet
  const kerb: THREE.BufferGeometry[] = [];
  const stone = (x0: number, x1: number, z: number) => kerb.push(new THREE.BoxGeometry(x1 - x0, 0.1, 0.16).translate((x0 + x1) / 2, 0.05, z));
  stone(-130, PATH[0], MAIN[0]);
  stone(o1 + 1.7, i0 - 1.7, MAIN[0]);
  stone(i1 + 3, 145, MAIN[0]);
  stone(-130, PATH[0], MAIN[1]);
  stone(PATH[1], 145, MAIN[1]);
  stone(2, PATH[0], 12.4);
  const k = new THREE.Mesh(mergeGeometries(kerb)!, mat(0xc9c3b6, 0.9));
  k.receiveShadow = true;
  s.add(k);

  for (const x of [-62, -44, -26, -8, 10, 36, 54, 72, 92]) {
    const l = thing('street_lamp_01', x, 0, 29.15);
    if (l) s.add(l);
  }
  for (const [text, x, z] of [['RIVER LANDING', 90.5, 28.9], ['WAY OUT', 29.6, 20.6]] as const) {
    const post = new THREE.Mesh(rbox(0.12, 1.9, 0.12, 0.02), wood()), b = signBoard(text, 2.1, 0.46);
    post.position.set(x, 0.95, z);
    post.castShadow = true;
    b.position.set(x, 1.75, z + 0.1);
    s.add(post, b);
  }
}

/* ------------------------------------------------------------------ vehicles */

/** a way through the roads: straight runs joined by rounded corners */
export class Route {
  private p: THREE.Vector3[] = [];
  private d: number[] = [0];
  constructor(pts: THREE.Vector3[], r = 5) {
    this.p.push(pts[0].clone());
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], k = Math.min(r, a.distanceTo(b) / 2, b.distanceTo(c) / 2);
      const from = b.clone().addScaledVector(a.clone().sub(b).normalize(), k), to = b.clone().addScaledVector(c.clone().sub(b).normalize(), k);
      for (let j = 0; j <= 10; j++) {
        const u = j / 10, w = 1 - u;
        this.p.push(new THREE.Vector3().addScaledVector(from, w * w).addScaledVector(b, 2 * u * w).addScaledVector(to, u * u));
      }
    }
    this.p.push(pts[pts.length - 1].clone());
    for (let i = 1; i < this.p.length; i++) this.d.push(this.d[i - 1] + this.p[i].distanceTo(this.p[i - 1]));
  }
  get len() {
    return this.d[this.d.length - 1];
  }
  /** a point along it; past either end it carries straight on */
  at(s: number, out: THREE.Vector3) {
    let i = 1;
    while (i < this.d.length - 1 && this.d[i] < s) i++;
    const n = this.d[i] - this.d[i - 1] || 1;
    return out.lerpVectors(this.p[i - 1], this.p[i], (s - this.d[i - 1]) / n);
  }
}

export interface Ride { g: THREE.Object3D; wheels: THREE.Object3D[]; len: number; pos: THREE.Vector3; route: Route; s: number; v: number; dir: THREE.Vector3; wait: number }

const A = new THREE.Vector3(), B = new THREE.Vector3();

export class Traffic {
  rides: Ride[] = [];
  /** people who might be in the road */
  walkers: THREE.Vector3[] = [];
  private through: Ride[] = [];
  private t = 3;
  constructor(private scene: THREE.Scene, private kinds: TruckType[]) {}

  /** in along the main road, up the side road, and along a yard to a parking place */
  wayIn(x: number, z: number) {
    return z < 21
      ? new Route([V(FAR_EAST, WEST), V(IN_X, WEST), V(IN_X, 16.8), V(49, 16.8), V(43, z), V(x, z)])
      : new Route([V(FAR_EAST, WEST), V(IN_X, WEST), V(IN_X, z), V(x, z)]);
  }
  wayOut(from: THREE.Vector3) {
    return new Route([from.clone().setY(0), V(OUT_X, from.z), V(OUT_X, WEST), V(FAR_WEST, WEST)], 4.5);
  }

  add(g: THREE.Object3D, wheels: THREE.Object3D[], len: number, route: Route): Ride {
    const r: Ride = { g, wheels, len, pos: new THREE.Vector3(), route, s: 0, v: 6, dir: V(-1, 0), wait: 0 };
    this.rides.push(r);
    this.place(r);
    return r;
  }
  remove(r: Ride) {
    this.scene.remove(r.g);
    this.rides.splice(this.rides.indexOf(r), 1);
  }

  private place(r: Ride) {
    r.route.at(r.s, r.pos);
    const h = r.len * 0.3;
    r.route.at(r.s + h, A);
    r.route.at(r.s - h, B);
    r.dir.copy(A).sub(B).normalize();
    r.g.position.copy(r.pos);
    r.g.rotation.y = Math.atan2(-r.dir.z, r.dir.x);
  }

  /** is something in the way of the next few metres? */
  private blocked(r: Ride) {
    for (const o of this.rides) {
      if (o === r) continue;
      const dx = o.pos.x - r.pos.x, dz = o.pos.z - r.pos.z, ahead = dx * r.dir.x + dz * r.dir.z, side = Math.abs(dx * r.dir.z - dz * r.dir.x);
      if (ahead > 0 && ahead < (r.len + o.len) / 2 + 1.6 && side < 1.7) return true;
    }
    for (const p of this.walkers) {
      const dx = p.x - r.pos.x, dz = p.z - r.pos.z, ahead = dx * r.dir.x + dz * r.dir.z, side = Math.abs(dx * r.dir.z - dz * r.dir.x);
      if (ahead > 0 && ahead < r.len / 2 + 3 && side < 1.5) return true;
    }
    return false;
  }

  /** moves it on and says how far it still has to go */
  drive(r: Ride, dt: number, top: number, stops: boolean) {
    const left = r.route.len - r.s;
    if (left <= 0.02) return 0;
    r.route.at(Math.min(r.route.len, r.s + 3.5), A);
    // slower round the corners
    const turn = Math.abs((A.x - r.pos.x) * r.dir.z - (A.z - r.pos.z) * r.dir.x);
    let want = Math.max(3.6, top - turn * 6);
    if (stops) want = Math.min(want, left * 1.3 + 0.4);
    // two that wait for each other: after a while one goes first
    const stuck = this.blocked(r);
    r.wait = stuck ? r.wait + dt : Math.max(0, r.wait - dt * 2);
    if (stuck && r.wait < 4) want = 0;
    r.v += Math.max(-26 * dt, Math.min(7 * dt, want - r.v));
    const s = Math.min(left, Math.max(0, r.v) * dt);
    r.s += s;
    for (const w of r.wheels) w.rotation.z -= s / 0.4;
    this.place(r);
    return r.route.len - r.s;
  }

  /** is it safe for someone at the kerb to step out? */
  clear() {
    return !this.rides.some((r) => r.v > 0.5 && r.pos.z > 29 && (PATH[0] - r.pos.x) * r.dir.x > -r.len / 2 - 4 && Math.abs(r.pos.x - 20) < 13);
  }

  /** other people's traffic, passing by */
  update(dt: number) {
    if ((this.t -= dt) <= 0 && this.through.length < 2) {
      this.t = rand(7, 16);
      const T = pick(this.kinds), b = buildTruck({ ...T, body: pick([0xb8463a, 0xe8e2d2, 0x3a5a86, 0x5a7a4a, 0xd9a21f, 0x55606a]), sign: undefined });
      this.scene.add(b.g);
      this.through.push(this.add(b.g, b.wheels, T.len, new Route([V(FAR_WEST, EAST), V(FAR_EAST, EAST)])));
    }
    for (const r of [...this.through])
      if (this.drive(r, dt, 10, false) < 0.1) {
        this.remove(r);
        this.through.splice(this.through.indexOf(r), 1);
      }
  }
}

/* ------------------------------------------------------------------ people on foot */

/** the way in from out of sight to the market street; `near` starts at the footpath, for the first few of the day */
export function walkIn(near: boolean): THREE.Vector3[] {
  const j = rand(-0.5, 0.5), x = 19.3 + j;
  if (near) return [V(x, 25), V(x, 10.6 + j)];
  if (Math.random() < 0.55) return [V(x, 64), V(x, 38.2), V(x, 29.8), V(x, 10.6 + j)];
  return [V(-78, 29.3 + j * 0.5), V(x, 29.3 + j * 0.5), V(x, 10.6 + j)];
}
/** and home again */
export function walkOut(tableX: number): THREE.Vector3[] {
  const j = rand(-0.4, 0.4), x = 21.2 + j, out = [V(tableX + 1.45, 11.8 + j * 0.8), V(x, 11.8 + j * 0.8)];
  if (Math.random() < 0.55) return [...out, V(x, 29.8), V(x, 38.2), V(x, 64)];
  return [...out, V(x, 30.1 + j * 0.4), V(-78, 30.1 + j * 0.4)];
}
/** standing at the kerb with the road ahead */
export const atKerb = (p: THREE.Vector3, to: THREE.Vector3) => p.x > 17 && p.x < 23 && ((p.z < 30.4 && p.z > 29.4 && to.z > 37) || (p.z > 37.5 && p.z < 38.6 && to.z < 31));
