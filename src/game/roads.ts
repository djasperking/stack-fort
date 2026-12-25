/**
 * Roads, and what moves along them: shared by Timber Camp and River Landing.
 * `paver` lays tarmac, paving and paint; a `Route` is a way through the roads with rounded corners;
 * `Traffic` drives vehicles along routes, keeps them from running into each other, and stops them for people.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, mat, pick, rand } from './util';
import { V, buildTruck, type TruckType } from '../forest/models';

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

type Pt = [number, number];
const flat = (pts: Pt[]) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))));
export const rect = (x0: number, x1: number, z0: number, z1: number) => flat([[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
/** the rounded inside of a junction: sx, sz point away from its corner */
export const curve = (x: number, z: number, sx: number, sz: number, r = 3) => {
  const pts: Pt[] = [[x, z]];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8, w = 1 - u;
    pts.push([x + sx * r * w * w, z + sz * r * u * u]);
  }
  return flat(pts);
};
/** a painted arrow, pointing north (-1) or south (1) */
export const arrowZ = (x: number, z: number, d: number) => [
  rect(x - 0.1, x + 0.1, z - 0.8, z + 0.8), flat([[x - 0.42, z + d * 0.5], [x + 0.42, z + d * 0.5], [x, z + d * 1.35]]),
];
/** the same, pointing west (-1) or east (1) */
export const arrowX = (x: number, z: number, d: number) => [
  rect(x - 0.8, x + 0.8, z - 0.1, z + 0.1), flat([[x + d * 0.5, z - 0.42], [x + d * 0.5, z + 0.42], [x + d * 1.35, z]]),
];

let looks: { tar: THREE.Material; slab: THREE.Material; paint: THREE.Material } | null = null;
export function paver(s: THREE.Object3D) {
  if (!looks) {
    const tar = speckled('#54565a', ['#46484c', '#63666a', '#5b5d61', '#3e4043', '#74777a'], 9000, false);
    tar.repeat.set(1 / 5, 1 / 5);
    const slab = speckled('#b9b0a0', ['#aba291', '#c8c0b1', '#a39a8a', '#beb5a4'], 3000, true);
    slab.repeat.set(1 / 4, 1 / 4);
    // the corners are drawn in either direction
    const side = THREE.DoubleSide;
    looks = {
      slab: new THREE.MeshStandardMaterial({ map: slab, roughness: 0.95, side }),
      tar: new THREE.MeshStandardMaterial({ map: tar, roughness: 0.93, side }),
      paint: new THREE.MeshStandardMaterial({ color: 0xf0ecdf, roughness: 0.8, side }),
    };
  }
  const lay = (list: THREE.BufferGeometry[], y: number, m: THREE.Material) => {
    const o = new THREE.Mesh(mergeGeometries(list.map((g) => g.toNonIndexed()))!.rotateX(-Math.PI / 2), m), n = o.geometry.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    o.position.y = y;
    o.receiveShadow = true;
    s.add(o);
  };
  const L = looks;
  return {
    slabs: (list: THREE.BufferGeometry[]) => lay(list, 0.022, L.slab),
    tar: (list: THREE.BufferGeometry[]) => lay(list, 0.028, L.tar),
    paint: (list: THREE.BufferGeometry[]) => lay(list, 0.036, L.paint),
    /** kerb stones between pairs of points along x or z */
    kerbs: (runs: [number, number, number, number][]) => {
      const k = new THREE.Mesh(mergeGeometries(runs.map(([x0, z0, x1, z1]) => new THREE.BoxGeometry(Math.max(0.16, x1 - x0), 0.1, Math.max(0.16, z1 - z0)).translate((x0 + x1) / 2, 0.05, (z0 + z1) / 2)))!, mat(0xc9c3b6, 0.9));
      k.receiveShadow = true;
      s.add(k);
    },
  };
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

export interface Ride {
  g: THREE.Object3D;
  wheels: THREE.Object3D[];
  len: number;
  pos: THREE.Vector3;
  route: Route;
  /** how far along the route, and how fast */
  s: number;
  v: number;
  /** backing up */
  rev: boolean;
  /** the way it moves */
  dir: THREE.Vector3;
  wait: number;
}

const A = new THREE.Vector3(), B = new THREE.Vector3();

export class Traffic {
  rides: Ride[] = [];
  /** people (and forklifts) who might be in the road */
  walkers: THREE.Vector3[] = [];
  /** how far to the side somebody has to be for a vehicle to drive on */
  room = 1.5;
  private through: Ride[] = [];
  private t = 3;
  /** kinds and way: what passes by on the main road, and along which route */
  constructor(private scene: THREE.Scene, private kinds: TruckType[], private way: () => Route) {}

  add(g: THREE.Object3D, wheels: THREE.Object3D[], len: number, route: Route): Ride {
    const r: Ride = { g, wheels, len, pos: new THREE.Vector3(), route, s: 0, v: 6, rev: false, dir: V(-1, 0), wait: 0 };
    this.rides.push(r);
    this.place(r);
    return r;
  }
  /** the next stretch of its way, forwards or backing up */
  turn(r: Ride, route: Route, rev = false) {
    r.route = route;
    r.rev = rev;
    r.s = r.v = r.wait = 0;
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
    r.g.rotation.y = Math.atan2(-r.dir.z, r.dir.x) + (r.rev ? Math.PI : 0);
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
      if (ahead > 0 && ahead < r.len / 2 + 3 && side < this.room) return true;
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
    let want = Math.max(Math.min(3.6, top), top - turn * 6);
    if (stops) want = Math.min(want, left * 1.3 + 0.4);
    // two that wait for each other: after a while one goes first
    const stuck = this.blocked(r);
    r.wait = stuck ? r.wait + dt : Math.max(0, r.wait - dt * 2);
    if (stuck && r.wait < 4) want = 0;
    r.v += Math.max(-26 * dt, Math.min(7 * dt, want - r.v));
    const s = Math.min(left, Math.max(0, r.v) * dt);
    r.s += s;
    for (const w of r.wheels) w.rotation.z -= (r.rev ? -s : s) / 0.4;
    this.place(r);
    return r.route.len - r.s;
  }

  /** is it safe for someone at the kerb to step out at this crossing? */
  clear(x: number, z: number, near = 13) {
    return !this.rides.some((r) => r.v > 0.5 && Math.hypot(r.pos.x - x, r.pos.z - z) < near && (x - r.pos.x) * r.dir.x + (z - r.pos.z) * r.dir.z > -r.len / 2 - 3);
  }

  /** other people's traffic, passing by */
  update(dt: number) {
    if ((this.t -= dt) <= 0 && this.through.length < 2) {
      this.t = rand(7, 16);
      const T = pick(this.kinds), b = buildTruck({ ...T, body: pick([0xb8463a, 0xe8e2d2, 0x3a5a86, 0x5a7a4a, 0xd9a21f, 0x55606a]), sign: undefined });
      this.scene.add(b.g);
      this.through.push(this.add(b.g, b.wheels, T.len, this.way()));
    }
    for (const r of [...this.through])
      if (this.drive(r, dt, 10, false) < 0.1) {
        this.remove(r);
        this.through.splice(this.through.indexOf(r), 1);
      }
  }
}
