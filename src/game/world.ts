import * as THREE from 'three';
import { pineGeometries, buildCrate } from './models';
import { mat, seeded } from './util';

/** Fence pieces, so parts can appear when the fort grows or vanish when the horde breaks through. */
type Tag = 'front1' | 'front2' | 'west' | 'south1' | 'divider' | 'east2' | 'south2' | 'fieldW' | 'fieldDiv' | 'fieldE2';

interface Log { x: number; z: number; h: number; tag: Tag; lean: number }

const SEGMENTS: [Tag, number, number, number, number][] = [
  ['front1', -9, -12, 9, -12],
  ['front2', 9, -12, 25, -12],
  ['west', -9, -12, -9, 6],
  ['south1', -9, 6, 9, 6],
  ['divider', 9, -12, 9, 6],
  ['east2', 25, -12, 25, 6],
  ['south2', 9, 6, 25, 6],
  ['fieldW', -9, -34, -9, -12],
  ['fieldDiv', 9, -34, 9, -12],
  ['fieldE2', 25, -34, 25, -12],
];

class Fence {
  logs: Log[] = [];
  mesh: THREE.InstancedMesh;
  shown = new Set<Tag>(['front1', 'west', 'south1', 'divider', 'fieldW', 'fieldDiv']);
  breachX: number | null = null;
  /** 0..1, how far the breach logs have fallen */
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const r = seeded(7);
    for (const [tag, ax, az, bx, bz] of SEGMENTS) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 0.36);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const field = tag.startsWith('field');
        this.logs.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, h: (field ? 1.5 : 0.8) + r() * 0.14, tag, lean: (r() - 0.5) * 0.06 });
      }
    }
    const geo = new THREE.CapsuleGeometry(0.17, 1, 3, 8).translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), this.logs.length);
    const c = new THREE.Color();
    this.logs.forEach((l, i) => this.mesh.setColorAt(i, c.set(i % 3 === 0 ? 0xb8723d : i % 3 === 1 ? 0xcc8a4e : 0xc27e45)));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.refresh();
  }

  refresh() {
    this.logs.forEach((l, i) => {
      let vis = this.shown.has(l.tag);
      let fall = 0;
      if (vis && this.breachX !== null && (l.tag === 'front1' || l.tag === 'front2') && Math.abs(l.x - this.breachX) < 1.3) {
        fall = 1;
      }
      const sc = vis ? 1 : 0.0001;
      this.e.set(l.lean - fall * 1.35, 0, l.lean * 0.5);
      this.q.setFromEuler(this.e);
      this.v.set(l.x, -0.12, l.z);
      this.s.set(sc, l.h * sc, sc);
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Ground, fences, forest, rocks, pond: everything that does not move. */
export class World {
  fence: Fence;
  yard2: THREE.Mesh;
  /** trees and rocks standing where the new yard goes; cleared when it opens */
  lockedTrees: THREE.InstancedMesh[] = [];
  lockedRocks: THREE.InstancedMesh;
  expanded = false;

  constructor(scene: THREE.Scene) {
    const flat = (w: number, d: number, color: number, x: number, z: number, y: number, rough = 0.95) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, rough));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    flat(260, 260, 0x6dbf4c, 0, 0, 0);
    // the horde's field: trampled dirt
    flat(34, 22.5, 0xbc9a6c, 8, -23, 0.008);
    // the fort yard: packed sand
    flat(18, 18, 0xeed39f, 0, -3, 0.012);
    this.yard2 = flat(16, 18, 0xeed39f, 17, -3, 0.012);
    this.yard2.visible = false;
    // pond to the west
    const pond = new THREE.Mesh(new THREE.CircleGeometry(8, 40), mat(0x2f6a96, 0.15, 0.1));
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(1, 1.35, 1);
    pond.position.set(-19.5, 0.02, -3);
    scene.add(pond);
    const shore = new THREE.Mesh(new THREE.RingGeometry(8, 8.9, 40), mat(0xe3c58f, 0.95));
    shore.rotation.x = -Math.PI / 2;
    shore.scale.set(1, 1.35, 1);
    shore.position.set(-19.5, 0.015, -3);
    shore.receiveShadow = true;
    scene.add(shore);

    this.fence = new Fence(scene);

    // forest around the fort
    const r = seeded(42);
    const free: { x: number; z: number; s: number }[] = [];
    const locked: { x: number; z: number; s: number }[] = [];
    for (let i = 0; i < 900 && free.length < 230; i++) {
      const x = -48 + r() * 100, z = -30 + r() * 62;
      const inFort = x > -10.5 && x < 26.5 && z > -36 && z < 7.5;
      const inPond = ((x + 19.5) / 9.5) ** 2 + ((z + 3) / 12.5) ** 2 < 1;
      if (inPond) continue;
      if (x > 9.6 && x < 24.4 && z > -11.4 && z < 5.4) {
        if (locked.length < 26 && r() < 0.6) locked.push({ x, z, s: 0.75 + r() * 0.4 });
        continue;
      }
      if (inFort) continue;
      free.push({ x, z, s: 0.8 + r() * 0.6 });
    }
    this.addTrees(scene, free);
    this.lockedTrees = this.addTrees(scene, locked);

    // rock band behind the horde, and rocks filling the field of the future yard
    const rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa3abb5, roughness: 0.85, flatShading: true });
    const band: THREE.Matrix4[] = [], field: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let x = -12; x <= 30; x += 1.5)
      for (let z = -44; z <= -34.5; z += 1.5) {
        e.set(r() * 3, r() * 3, r() * 3);
        const s = 0.8 + r() * 0.6;
        band.push(m.clone().compose(new THREE.Vector3(x + r() * 0.6, 0.3, z + r() * 0.6), q.setFromEuler(e).clone(), new THREE.Vector3(s, s * 0.9, s)));
      }
    for (let x = 10; x <= 24; x += 1.45)
      for (let z = -33.5; z <= -12.8; z += 1.45) {
        e.set(r() * 3, r() * 3, r() * 3);
        const s = 0.72 + r() * 0.25;
        field.push(m.clone().compose(new THREE.Vector3(x + r() * 0.3, 0.35, z + r() * 0.3), q.setFromEuler(e).clone(), new THREE.Vector3(s, s, s)));
      }
    const inst = (list: THREE.Matrix4[]) => {
      const im = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
      return im;
    };
    inst(band);
    this.lockedRocks = inst(field);

    // crates and props outside the fence
    for (const [x, z, ry] of [[-10.4, 4.6, 0.2], [-10.6, 3.3, -0.3], [-10.2, 3.9, 0.6], [10.6, 5.2, 0.1], [-6, 7.4, 0.4]]) {
      const c = buildCrate();
      c.position.set(x, 0, z);
      c.rotation.y = ry;
      c.scale.setScalar(0.8);
      scene.add(c);
    }
  }

  private addTrees(scene: THREE.Scene, pts: { x: number; z: number; s: number }[]) {
    const g = pineGeometries();
    const trunk = new THREE.InstancedMesh(g.trunk, mat(0x7b5232, 0.9), pts.length);
    const leaves = new THREE.InstancedMesh(g.leaves, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, flatShading: true }), pts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    pts.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.x * 1.7 + p.z);
      m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
      trunk.setMatrixAt(i, m);
      leaves.setMatrixAt(i, m);
      leaves.setColorAt(i, c.setHSL(0.31 + ((i * 37) % 10) / 200, 0.55, 0.38 + ((i * 13) % 10) / 100));
    });
    for (const im of [trunk, leaves]) {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    }
    return [trunk, leaves];
  }

  /** Open the second yard: new fences go up, the divider comes down, trees and rocks are cleared. */
  expand() {
    this.expanded = true;
    this.yard2.visible = true;
    for (const t of ['front2', 'east2', 'south2', 'fieldE2'] as Tag[]) this.fence.shown.add(t);
    this.fence.shown.delete('divider');
    this.fence.shown.delete('fieldDiv');
    this.fence.refresh();
    for (const im of this.lockedTrees) im.visible = false;
    this.lockedRocks.visible = false;
  }

  setBreach(x: number | null) {
    this.fence.breachX = x;
    this.fence.refresh();
  }
}
