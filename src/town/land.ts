/** The ground Lantern Ford stands on: the river in its bed, the forest, the log wall with its gate, and the streets. */
import * as THREE from 'three';
import { groundPlane } from '../game/world';
import { waterMaterial } from '../game/vfx';
import { firParts, firTint } from '../game/nature';
import { surface } from '../game/surfaces';
import { thing } from '../game/kit';
import { paver, rect, curve } from '../game/roads';
import { canvasTex, mat, part, rbox, seeded, mergeByMaterial } from '../game/util';
import { signBoard, wood } from '../forest/models';
import { lampGlass } from './models';
import { CELL, GATE_X, H, HALF_X, HALF_Z, RIVER, W, at, cellAt, idx, inside, riverX, wet, type Plan } from './plan';

/** the wall stands a little way outside the last squares */
export const WALL_X = HALF_X + 1.6, WALL_Z = HALF_Z + 1.6;
const EDGE = 210;

/** a strip down the valley: for every step along z, the points across it as [x, height] */
function strip(points: (z: number) => [number, number][], tile: number) {
  const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  let n = 0, rows = 0;
  for (let z = -EDGE; z <= EDGE; z += 3, rows++) {
    const row = points(z);
    n = row.length;
    for (const [x, y] of row) {
      pos.push(x, y, z);
      uv.push(x / tile, -z / tile);
    }
  }
  for (let r = 0; r < rows - 1; r++)
    for (let i = 0; i < n - 1; i++) {
      const a = r * n + i, b = a + n;
      ix.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

export class Land {
  water: ReturnType<typeof waterMaterial>;
  private streets = new THREE.Group();
  private trunks!: THREE.InstancedMesh;
  private leaves!: THREE.InstancedMesh;
  /** the trees inside the wall, by square: they come down when something is built there */
  private trees: { x: number; z: number; s: number; r: number; k: number; up: boolean }[] = [];
  /** felled trees: how far they have grown back (below 0: still falling), and which way they fell */
  private cut = new Map<number, { g: number; to: number }>();
  private inTown: number[] = [];
  private pools: THREE.InstancedMesh;
  private poolMat: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    // borrow the shared ground pictures, laid by the metre
    const ground = (kind: 'grass' | 'sand', tint: number) => {
      const p = groundPlane(scene, kind, 1, 1, 0, 0, 0, tint), m = p.material as THREE.MeshStandardMaterial;
      p.removeFromParent();
      m.map!.repeat.set(1, 1);
      m.map!.offset.set(0, 0);
      return m;
    };
    const grass = ground('grass', 0xd8cfae), sand = ground('sand', 0x9c9078), lip = RIVER + 1.6;
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.Mesh(g, m);
      o.receiveShadow = true;
      scene.add(o);
      return o;
    };
    put(strip((z) => [[-EDGE - 60, 0], [riverX(z) - lip, 0]], 9), grass);
    put(strip((z) => [[riverX(z) + lip, 0], [EDGE + 60, 0]], 9), grass);
    put(strip((z) => { const x = riverX(z); return [[x - lip, 0], [x - RIVER, -0.35], [x - RIVER + 2, -1.6], [x + RIVER - 2, -1.6], [x + RIVER, -0.35], [x + lip, 0]]; }, 6), sand);
    this.water = waterMaterial(renderer);
    const w = this.water.m;
    w.normalMap!.repeat.set(1, 1);
    w.color.set(0x1b6680);
    w.opacity = 0.86;
    w.roughness = 0.14;
    put(strip((z) => [[riverX(z) - RIVER - 0.4, -0.42], [riverX(z) + RIVER + 0.4, -0.42]], 16), w).receiveShadow = false;

    scene.add(this.streets);
    this.poolMat = new THREE.MeshBasicMaterial({
      map: canvasTex(128, 128, (c) => {
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,205,120,1)');
        g.addColorStop(0.4, 'rgba(255,180,80,0.45)');
        g.addColorStop(1, 'rgba(255,160,60,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, 128, 128);
      }),
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2), this.poolMat, W * H);
    this.pools.count = 0;
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 3;
    scene.add(this.pools);
    this.wall();
    this.forest();
    this.roadOut();
  }

  /** 0 by day, 1 in the middle of the night */
  night(k: number) {
    this.poolMat.opacity = k * 0.55;
    this.pools.visible = k > 0.02;
  }

  private forest() {
    const r = seeded(41), spots: typeof this.trees = [];
    const clear = (x: number, z: number, d: number) => spots.every((t) => Math.abs(t.x - x) > d || Math.hypot(t.x - x, t.z - z) > d);
    // woods inside the wall: thick in the corners, thin towards the hall
    for (let k = 0; k < W * H; k++) {
      const p = at(k);
      // the edge of the great forest comes in over the west wall
      const west = k % W < 3;
      if (wet(k) || (!west && Math.hypot(p.x + 26, p.z - 14) < 40)) continue;
      const thick = west ? 1 : Math.sin(p.x * 0.09 + 2) + Math.cos(p.z * 0.11 - p.x * 0.04);
      const n = thick > 0.75 ? 3 : thick > 0.1 ? 1 : 0;
      for (let i = 0; i < n; i++) spots.push({ x: p.x + (r() - 0.5) * 4.6, z: p.z + (r() - 0.5) * 4.6, s: 0.6 + r() * 0.45, r: r() * 6, k, up: true });
    }
    // the great forest to the west, and trees all round the valley
    for (let i = 0, n = 0; i < 9000 && n < 900; i++) {
      const west = r() < 0.6, x = west ? -WALL_X - 13 - r() * 95 : -150 + r() * 300, z = -150 + r() * 300;
      const out = Math.max(Math.abs(x) - WALL_X, Math.abs(z) - WALL_Z);
      if (out < 13 || Math.abs(x - riverX(z)) < RIVER + 4 || (z > 0 && Math.abs(x - GATE_X) < 8) || !clear(x, z, west ? 3 : 4)) continue;
      spots.push({ x, z, s: 0.85 + r() * 0.75, r: r() * 6, k: -1, up: true });
      n++;
    }
    this.trees = spots;
    this.inTown = spots.map((_, i) => i).filter((i) => spots[i].k >= 0);
    const P = firParts(), c = new THREE.Color();
    this.trunks = new THREE.InstancedMesh(P.trunk, P.bark, spots.length);
    this.leaves = new THREE.InstancedMesh(P.leaves, P.needles, spots.length);
    spots.forEach((_, i) => {
      this.stand(i);
      this.leaves.setColorAt(i, firTint(c, r(), r()));
    });
    for (const m of [this.trunks, this.leaves]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
    }
  }
  private stand(i: number) {
    const t = this.trees[i], c = t.up ? this.cut.get(i) : undefined, s = t.up ? t.s * (c ? Math.max(0.0001, c.g < 0 ? 1 : c.g) : 1) : 0.0001;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t.r, 0));
    if (c && c.g < 0) {
      // over it goes, slowly and then all at once
      const f = Math.min(1, (c.g + 3) / 1.6);
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(c.to), 0, -Math.sin(c.to)), f * f * 1.5));
    }
    const m = new THREE.Matrix4().compose(new THREE.Vector3(t.x, 0, t.z), q, new THREE.Vector3(s, s, s));
    this.trunks.setMatrixAt(i, m);
    this.leaves.setMatrixAt(i, m);
  }
  /** the trees big enough to cut within so many squares */
  timber(k: number, reach: number) {
    const i = k % W, j = Math.floor(k / W);
    return this.inTown.filter((n) => {
      const t = this.trees[n];
      return t.up && !((this.cut.get(n)?.g ?? 1) < 0.7) && Math.abs((t.k % W) - i) <= reach && Math.abs(Math.floor(t.k / W) - j) <= reach;
    });
  }
  tree(n: number) {
    return this.trees[n];
  }
  standing(n: number) {
    return this.trees[n].up && (this.cut.get(n)?.g ?? 1) >= 0.7;
  }
  /** cut one down, falling away from whoever cut it */
  fell(n: number, to = Math.random() * 6) {
    this.cut.set(n, { g: -3, to });
  }
  /** trees falling, and growing back over a day */
  tick(dt: number) {
    if (!this.cut.size) return;
    for (const [n, c] of this.cut) {
      const was = c.g;
      c.g += c.g < 0 ? dt : dt / 150;
      if (was < 0 && c.g >= 0) c.g = 0.001;
      if (c.g >= 1) this.cut.delete(n);
      this.stand(n);
    }
    this.trunks.instanceMatrix.needsUpdate = this.leaves.instanceMatrix.needsUpdate = true;
  }
  /** from high up the shadows under a thousand trees cost a great deal and show very little */
  shade(on: boolean) {
    this.leaves.castShadow = this.trunks.castShadow = on;
  }
  /** fell the trees on squares that are built on, and let them grow back where nothing stands */
  clearings(plan: Plan) {
    let any = false;
    this.trees.forEach((t, i) => {
      if (t.k < 0) return;
      const up = plan.free(t.k);
      if (up === t.up) return;
      t.up = up;
      this.stand(i);
      any = true;
    });
    if (any) this.trunks.instanceMatrix.needsUpdate = this.leaves.instanceMatrix.needsUpdate = true;
  }

  private wall() {
    const logs: THREE.Matrix4[] = [], bars: THREE.Matrix4[] = [], r = seeded(7), q = new THREE.Quaternion(), e = new THREE.Euler();
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.56);
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
        if (z > 0 && z0 === z1 && Math.abs(x - GATE_X) < 3.3) continue;
        const river = z0 === z1 ? Math.abs(x - riverX(z)) : 99;
        if (river < RIVER + 0.4) {
          if (i % 2) bars.push(new THREE.Matrix4().makeTranslation(x, 0.1, z));
          continue;
        }
        q.setFromEuler(e.set((r() - 0.5) * 0.05, r() * 6, (r() - 0.5) * 0.05));
        const k = 0.92 + r() * 0.2;
        logs.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, k, 1)));
      }
    };
    run(-WALL_X, -WALL_Z, WALL_X, -WALL_Z);
    run(-WALL_X, WALL_Z, WALL_X, WALL_Z);
    run(-WALL_X, -WALL_Z, -WALL_X, WALL_Z);
    run(WALL_X, -WALL_Z, WALL_X, WALL_Z);
    const all = (g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[]) => {
      const o = new THREE.InstancedMesh(g, m, list.length);
      list.forEach((x, i) => o.setMatrixAt(i, x));
      o.castShadow = o.receiveShadow = true;
      this.scene.add(o);
    };
    const bark = surface(new THREE.MeshStandardMaterial({ color: 0xffdcb4, roughness: 0.95 }), 'bark');
    all(new THREE.CylinderGeometry(0.27, 0.3, 2.7, 7).translate(0, 1.35, 0), bark, logs);
    all(new THREE.ConeGeometry(0.27, 0.5, 7).translate(0, 2.95, 0), mat(0xc79b66, 0.95), logs.map((m) => m.clone().scale(new THREE.Vector3(1, 1, 1))));
    all(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6), mat(0x4a5058, 0.6, 0.5), bars);

    // watchtowers at the corners and the gate
    const w = wood();
    const tower = (x: number, z: number, h: number) => {
      const g = new THREE.Group();
      for (const a of [-1, 1]) for (const b of [-1, 1]) part(rbox(0.26, h, 0.26, 0.04), w, a * 1.1, h / 2, b * 1.1, g);
      part(rbox(2.9, 0.16, 2.9, 0.03), w, 0, h - 1.5, 0, g);
      for (const s of [-1, 1]) {
        part(rbox(2.7, 0.7, 0.1, 0.02), w, 0, h - 1.05, s * 1.3, g);
        part(rbox(0.1, 0.7, 2.7, 0.02), w, s * 1.3, h - 1.05, 0, g);
      }
      part(new THREE.ConeGeometry(2.3, 1.3, 4).rotateY(Math.PI / 4), mat(0x5a4636, 0.95), 0, h + 0.6, 0, g);
      part(rbox(0.3, 0.4, 0.3, 0.05), lampGlass, 0, h - 0.25, 0, g);
      mergeByMaterial(g);
      g.position.set(x, 0, z);
      this.scene.add(g);
    };
    for (const a of [-1, 1]) for (const b of [-1, 1]) tower(a * (WALL_X - 1.4), b * (WALL_Z - 1.4), 5.6);
    for (const s of [-1, 1]) tower(GATE_X + s * 4.7, WALL_Z, 5);
    const g = new THREE.Group();
    part(rbox(6.6, 0.4, 0.4, 0.05), w, 0, 4.3, 0, g);
    mergeByMaterial(g);
    const sign = signBoard('LANTERN FORD', 5, 0.8);
    sign.position.set(0, 4.95, 0.25);
    const back = sign.clone();
    back.rotation.y = Math.PI;
    back.position.z = -0.25;
    g.add(sign, back);
    g.position.set(GATE_X, 0, WALL_Z);
    this.scene.add(g);
  }

  /** the old road south, out past the forest */
  private roadOut() {
    const P = paver(this.scene), x = GATE_X, z0 = HALF_Z;
    P.slabs([rect(x - 2.7, x + 2.7, z0, WALL_Z + 3)]);
    P.tar([rect(x - 2.1, x + 2.1, z0, EDGE)]);
    const dash = [];
    for (let z = z0 + 1; z < EDGE; z += 3) dash.push(rect(x - 0.07, x + 0.07, z, z + 1.4));
    P.paint(dash);
    for (const [n, a, b, s] of [['boulder_01', -9, 12, 1.6], ['boulder_01', 8, 22, 1.2], ['tree_stump_01', -7, 27, 1]] as const) {
      const o = thing(n, x + a, 0, WALL_Z + b, a, s);
      if (o) this.scene.add(o);
    }
  }

  /** draw every street afresh: corners, junctions, bridges and lamps follow from which squares have roads */
  pave(plan: Plan) {
    this.streets.traverse((o) => (o as THREE.Mesh).isMesh && !o.userData.shared && (o as THREE.Mesh).geometry.dispose());
    this.streets.clear();
    const slabs: THREE.BufferGeometry[] = [], tar: THREE.BufferGeometry[] = [], paint: THREE.BufferGeometry[] = [], w = wood();
    const T = 2.1, E = CELL / 2, bridges = new THREE.Group(), lamps: THREE.Vector3[] = [];
    for (let k = 0; k < W * H; k++) {
      if (!plan.road[k]) continue;
      const p = at(k), i = k % W, j = Math.floor(k / W), { x, z } = p;
      const has = (a: number, b: number) => (inside(i + a, j + b) ? !!plan.road[idx(i + a, j + b)] : k === idx(Math.round((GATE_X + HALF_X) / CELL - 0.5), H - 1) && b === 1);
      const n = has(0, -1), e = has(1, 0), s = has(0, 1), o = has(-1, 0), links = +n + +e + +s + +o;
      slabs.push(rect(x - E, x + E, z - E, z + E));
      tar.push(rect(x - T, x + T, z - T, z + T));
      if (n) tar.push(rect(x - T, x + T, z - E, z - T));
      if (s) tar.push(rect(x - T, x + T, z + T, z + E));
      if (e) tar.push(rect(x + T, x + E, z - T, z + T));
      if (o) tar.push(rect(x - E, x - T, z - T, z + T));
      for (const [u, v, a, b] of [[e, n, 1, -1], [e, s, 1, 1], [o, n, -1, -1], [o, s, -1, 1]] as const) if (u && v) tar.push(curve(x + a * T, z + b * T, a, b, 0.9));
      const ns = n && s && !e && !o, ew = e && o && !n && !s;
      if (ns || (links === 1 && (n || s))) for (const d of [-2.2, 0.8]) paint.push(rect(x - 0.06, x + 0.06, z + d, z + d + 1.4));
      if (ew || (links === 1 && (e || o))) for (const d of [-2.2, 0.8]) paint.push(rect(x + d, x + d + 1.4, z - 0.06, z + 0.06));
      // zebra crossings where streets meet
      if (links >= 3) for (let d = -1.85; d < 1.8; d += 0.62) {
        if (n) paint.push(rect(x + d, x + d + 0.34, z - E + 0.05, z - T - 0.1));
        if (s) paint.push(rect(x + d, x + d + 0.34, z + T + 0.1, z + E - 0.05));
        if (e) paint.push(rect(x + T + 0.1, x + E - 0.05, z + d, z + d + 0.34));
        if (o) paint.push(rect(x - E + 0.05, x - T - 0.1, z + d, z + d + 0.34));
      }
      if (this.over(p.x, p.z)) {
        part(rbox(CELL + 0.02, 0.3, CELL + 0.02, 0.02), w, x, -0.14, z, bridges);
        for (const a of [-1, 1]) for (const b of [-1, 1]) part(new THREE.CylinderGeometry(0.22, 0.26, 1.9, 8), w, x + a * 2.2, -1.1, z + b * 2.2, bridges);
        for (const [open, a, b] of [[n, 0, -1], [s, 0, 1], [e, 1, 0], [o, -1, 0]] as const) {
          if (open) continue;
          for (const y of [0.55, 0.95]) part(rbox(b ? CELL : 0.09, 0.1, a ? CELL : 0.09, 0.02), w, x + a * 2.9, y, z + b * 2.9, bridges);
          for (const d of [-2.4, 0, 2.4]) part(rbox(0.16, 1.1, 0.16, 0.03), w, x + a * 2.9 + (b ? d : 0), 0.55, z + b * 2.9 + (a ? d : 0), bridges);
        }
      } else if ((i + j) % 3 === 0 && links < 3) lamps.push(new THREE.Vector3(x + (e || o ? 0 : 2.72), 0, z + (e || o ? -2.72 : 2.72)));
    }
    const P = paver(this.streets);
    if (slabs.length) P.slabs(slabs);
    if (tar.length) P.tar(tar);
    if (paint.length) P.paint(paint);
    mergeByMaterial(bridges);
    this.streets.add(bridges);
    const post = new THREE.InstancedMesh(LAMP.post, mat(0x2a3038, 0.6, 0.3), lamps.length || 1), bulb = new THREE.InstancedMesh(LAMP.bulb, lampGlass, lamps.length || 1), m = new THREE.Matrix4();
    lamps.forEach((l, i) => {
      m.makeTranslation(l.x, 0, l.z);
      post.setMatrixAt(i, m);
      bulb.setMatrixAt(i, m);
      this.pools.setMatrixAt(i, m.setPosition(l.x, 0.06, l.z));
    });
    post.count = bulb.count = this.pools.count = lamps.length;
    post.castShadow = true;
    for (const o of [post, bulb]) {
      o.userData.shared = true;
      o.frustumCulled = false;
      this.streets.add(o);
    }
    this.pools.instanceMatrix.needsUpdate = true;
  }
  /** is any part of this square over the river's bed? */
  private over(x: number, z: number) {
    return wet(cellAt(x, z));
  }
}

const LAMP = (() => {
  const g = new THREE.Group(), m = mat(0x2a3038, 0.6, 0.3);
  part(new THREE.CylinderGeometry(0.05, 0.09, 2.9, 8), m, 0, 1.45, 0, g);
  part(new THREE.CylinderGeometry(0.17, 0.2, 0.25, 8), m, 0, 0.12, 0, g);
  part(new THREE.ConeGeometry(0.28, 0.25, 8), m, 0, 3.42, 0, g);
  mergeByMaterial(g);
  return { post: (g.children[0] as THREE.Mesh).geometry, bulb: new THREE.CylinderGeometry(0.17, 0.12, 0.4, 8).translate(0, 3.1, 0) };
})();
