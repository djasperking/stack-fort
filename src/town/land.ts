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
import { PIECES, WALL_X, WALL_Z, pieceAt } from './wall';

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
  /** the wall's logs, with the stretch each belongs to, and what is added to make it stronger */
  private logs: { x: number; z: number; q: THREE.Quaternion; k: number; piece: number; luck: number; turn: number }[] = [];
  private stakes: THREE.InstancedMesh[] = [];
  private rails!: THREE.InstancedMesh;
  private footing!: THREE.InstancedMesh;
  private doors: THREE.Group[] = [];
  private ajar = 1;
  private pools: THREE.InstancedMesh;
  poolMat: THREE.MeshBasicMaterial;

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
    this.stood = new Float32Array(spots.length * 16);
    this.tints = new Float32Array(spots.length * 3);
    this.trunks = new THREE.InstancedMesh(P.trunk, P.bark, spots.length);
    this.leaves = new THREE.InstancedMesh(P.leaves, P.needles, spots.length);
    spots.forEach((_, i) => {
      this.stand(i);
      firTint(c, r(), r()).toArray(this.tints, i * 3);
      this.leaves.setColorAt(i, c);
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
    m.toArray(this.stood, i * 16);
    this.moved = true;
  }
  /** where every tree stands and its shade of green; only the ones on screen are handed to the graphics chip */
  private stood!: Float32Array;
  private tints!: Float32Array;
  private moved = true;
  private seen = new THREE.Matrix4();
  private spot = new THREE.Vector3();
  draw(camera: THREE.Camera, sees: (p: THREE.Vector3, r: number) => boolean) {
    // (the lens changes with the zoom as well)
    const now = this.spot4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.moved && this.seen.equals(now)) return;
    this.seen.copy(now);
    this.moved = false;
    const at = this.leaves.instanceMatrix.array as Float32Array, on = this.trunks.instanceMatrix.array as Float32Array, tint = this.leaves.instanceColor!.array as Float32Array;
    let n = 0;
    this.trees.forEach((t, i) => {
      // (the margin keeps the shadows of trees just off the edge)
      if (!t.up || !sees(this.spot.set(t.x, 3, t.z), 9)) return;
      for (let j = 0; j < 16; j++) at[n * 16 + j] = on[n * 16 + j] = this.stood[i * 16 + j];
      for (let j = 0; j < 3; j++) tint[n * 3 + j] = this.tints[i * 3 + j];
      n++;
    });
    this.leaves.count = this.trunks.count = n;
    this.leaves.instanceMatrix.needsUpdate = this.trunks.instanceMatrix.needsUpdate = this.leaves.instanceColor!.needsUpdate = true;
  }
  private spot4 = new THREE.Matrix4();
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
  regrow = 1;
  tick(dt: number) {
    if (!this.cut.size) return;
    for (const [n, c] of this.cut) {
      const was = c.g;
      c.g += c.g < 0 ? dt : (dt * this.regrow) / 150;
      if (was < 0 && c.g >= 0) c.g = 0.001;
      if (c.g >= 1) this.cut.delete(n);
      this.stand(n);
    }
  }
  /** from high up the shadows under a thousand trees cost a great deal and show very little */
  shade(on: boolean) {
    this.leaves.castShadow = this.trunks.castShadow = on;
  }
  /** fell the trees on squares that are built on, and let them grow back where nothing stands */
  clearings(plan: Plan) {
    this.trees.forEach((t, i) => {
      if (t.k < 0) return;
      const up = plan.free(t.k);
      if (up === t.up) return;
      t.up = up;
      this.stand(i);
    });
  }

  private wall() {
    const bars: THREE.Matrix4[] = [], r = seeded(7), e = new THREE.Euler();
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
        this.logs.push({ x, z, q: new THREE.Quaternion().setFromEuler(e.set((r() - 0.5) * 0.05, r() * 6, (r() - 0.5) * 0.05)), k: 0.92 + r() * 0.2, piece: pieceAt(x, z), luck: r(), turn: r() - 0.5 });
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
      return o;
    };
    const bark = surface(new THREE.MeshStandardMaterial({ color: 0xffdcb4, roughness: 0.95 }), 'bark');
    const logs = this.logs.map(() => new THREE.Matrix4()), none = PIECES.map(() => new THREE.Matrix4().makeScale(0, 0, 0));
    this.stakes.push(all(new THREE.CylinderGeometry(0.27, 0.3, 2.7, 7).translate(0, 1.35, 0), bark, logs));
    this.stakes.push(all(new THREE.ConeGeometry(0.27, 0.5, 7).translate(0, 2.95, 0), mat(0xc79b66, 0.95), logs));
    // braces and a footing, laid along x for a stretch twelve metres long
    const brace = new THREE.Group(), beam = wood();
    for (const y of [0.9, 2.05]) for (const s of [-1, 1]) part(new THREE.BoxGeometry(12, 0.2, 0.14), beam, 0, y, s * 0.36, brace);
    for (const x of [-4.3, 0, 4.3]) part(new THREE.BoxGeometry(0.22, 2.5, 0.2), beam, x, 1.0, 1.15, brace).rotation.x = -0.72;
    mergeByMaterial(brace);
    this.rails = all((brace.children[0] as THREE.Mesh).geometry, beam, none);
    this.footing = all(new THREE.BoxGeometry(12, 1.0, 1.15).translate(0, 0.45, 0), surface(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 'stone'), none);
    for (const o of [...this.stakes, this.rails, this.footing]) o.frustumCulled = false;
    PIECES.forEach((_, i) => this.wound(i, 1, 0));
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
    // the gates themselves: two leaves of planks, hung from the towers
    for (const s of [-1, 1]) {
      const d = new THREE.Group();
      for (let i = 0; i < 6; i++) part(rbox(0.48, 3.3 + (i % 2) * 0.12, 0.13, 0.02), w, -s * (0.27 + i * 0.5), 1.75, 0, d);
      for (const y of [0.7, 2.7]) part(rbox(2.95, 0.2, 0.1, 0.02), mat(0x3a4048, 0.6, 0.4), -s * 1.5, y, 0.1, d);
      mergeByMaterial(d);
      d.position.set(GATE_X + s * 3.12, 0, WALL_Z);
      this.scene.add(d);
      this.doors.push(d);
    }
    this.gate(1, 9);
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

  /** swing the gates towards open (1) or shut (0) */
  gate(to: number, dt: number) {
    if (this.ajar === to && dt < 1) return;
    this.ajar += Math.max(-dt / 1.3, Math.min(dt / 1.3, to - this.ajar));
    const a = this.ajar * this.ajar * (3 - 2 * this.ajar) * 1.5;
    this.doors.forEach((d, i) => (d.rotation.y = i ? -a : a));
  }

  /** a stretch of wall as it stands now: `f` is what is left of it, `level` how it has been strengthened */
  wound(i: number, f: number, level: number) {
    const p = PIECES[i], m = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), axis = new THREE.Vector3(-p.nz, 0, p.nx), up = new THREE.Vector3(0, 1, 0);
    this.logs.forEach((l, n) => {
      if (l.piece !== i) return;
      // the unlucky logs go first: they lean in, and when the stretch falls they lie flat
      const bad = Math.max(0, 1 - f - l.luck * 0.55), lean = f <= 0 ? 1.32 + l.luck * 0.2 : bad * 0.75;
      q.setFromAxisAngle(axis, lean).multiply(l.q);
      if (f <= 0) q.premultiply(new THREE.Quaternion().setFromAxisAngle(up, l.turn * 1.3));
      m.compose(v.set(l.x, f <= 0 ? 0.15 + l.luck * 0.35 : 0, l.z), q, s.set(1, f <= 0 ? l.k * (0.55 + l.luck * 0.45) : l.k * (1 - bad * 0.25), 1));
      for (const o of this.stakes) o.setMatrixAt(n, m);
    });
    const show = (o: THREE.InstancedMesh, on: boolean) => {
      q.setFromAxisAngle(up, Math.atan2(-p.nx, -p.nz));
      o.setMatrixAt(i, on ? m.compose(v.set(p.x, 0, p.z), q, s.set(p.long / 12, 1, 1)) : m.makeScale(0, 0, 0));
    };
    show(this.rails, level > 0 && f > 0.3 && !p.safe);
    show(this.footing, level > 1 && f > 0 && !p.safe);
    for (const o of [...this.stakes, this.rails, this.footing]) o.instanceMatrix.needsUpdate = true;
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
