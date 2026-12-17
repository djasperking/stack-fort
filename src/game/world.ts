import * as THREE from 'three';
import { pineGeometries, buildCrate } from './models';
import { mat, seeded, canvasTex, rbox, part } from './util';

/** The four yards, west to east. Each one opens up as a new level begins, joined onto the last. */
export const YARDS = [[-9, 9], [9, 25], [25, 41], [41, 57]] as const;
export const YARD_NAMES = ['THE YARD', 'EAST YARD', 'STONE YARD', 'THE OUTPOST'];

/** The quarry outside the south gate: where the miners stand, and the conveyor that carries stone in. */
export const MINER_X = [-1.2, 1.2, -3.6, 3.6, -6, 6];
const MOUND = { x: 0, z: 17.6, rx: 7.4, rz: 3.3 };
export const minerZ = (x: number) => MOUND.z - MOUND.rz * Math.sqrt(Math.max(0, 1 - (x / MOUND.rx) ** 2)) - 0.7;

/** Fence pieces, so parts can appear when the fort grows or vanish when the horde breaks through. */
type Tag = string;

interface Log { x: number; z: number; h: number; tag: Tag; lean: number }

const SEGMENTS: [Tag, number, number, number, number][] = [['west', -9, -12, -9, 6], ['fieldW', -9, -34, -9, -12]];
YARDS.forEach(([a, b], k) => {
  SEGMENTS.push([`front${k}`, a, -12, b, -12], [`south${k}`, a, 6, b, 6], [`wall${k}`, b, -12, b, 6], [`field${k}`, b, -34, b, -12]);
});

/** One stretch of the front fence with its own wood integrity. */
export interface Section {
  tag: string;
  x0: number;
  x1: number;
  hp: number;
  max: number;
  bg: THREE.Sprite;
  fill: THREE.Sprite;
}

interface FLog extends Log {
  sec: number;
  shade: number;
}

const WOOD = [0xb8723d, 0xcc8a4e, 0xc27e45];
const STONE = [0x9a9890, 0xaeaba2, 0x8c8a84];

export class Fence {
  logs: FLog[] = [];
  mesh: THREE.InstancedMesh;
  shown = new Set<Tag>(['front0', 'west', 'south0', 'wall0', 'fieldW', 'field0']);
  sections: Section[] = [];
  /** section that has been broken through, if any */
  broken: Section | null = null;
  /** 0 plain logs, 1 thick logs, 2 iron bands, 3 stone wall */
  level = 0;
  bands: THREE.Group;
  spikes: THREE.InstancedMesh;
  /** 0 none, 1 wooden stakes, 2 steel spikes */
  spikeLevel = 0;
  private spikePts: { x: number; tag: Tag; tilt: number; h: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private dark = new THREE.Color(0x3b2a1e);

  constructor(scene: THREE.Scene) {
    const r = seeded(7);
    // front sections, about 3 m each
    const bar = (color: number) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false }));
      sp.renderOrder = 12;
      sp.visible = false;
      scene.add(sp);
      return sp;
    };
    for (const [tag, a, b, n] of YARDS.map(([a, b], k) => [`front${k}`, a, b, k === 0 ? 6 : 5] as const)) {
      for (let i = 0; i < n; i++) {
        const fill = bar(0x5bd16b);
        fill.center.set(0, 0.5);
        fill.renderOrder = 13;
        this.sections.push({ tag, x0: a + ((b - a) * i) / n, x1: a + ((b - a) * (i + 1)) / n, hp: 100, max: 100, bg: bar(0x1d2129), fill });
      }
    }
    for (const [tag, ax, az, bx, bz] of SEGMENTS) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 0.36);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const field = tag.startsWith('field');
        const x = ax + (bx - ax) * t;
        if (tag === 'south0' && (Math.abs(x) < 1.7 || (x > -8.75 && x < -7.65))) continue;
        const sec = tag.startsWith('front') ? this.sections.findIndex((q) => q.tag === tag && x >= q.x0 - 0.01 && x <= q.x1 + 0.01) : -1;
        this.logs.push({ x, z: az + (bz - az) * t, h: (field ? 1.5 : 0.85) + r() * 0.14, tag, lean: (r() - 0.5) * 0.06, sec, shade: i % 3 });
      }
    }
    const geo = new THREE.CapsuleGeometry(0.17, 1, 3, 8).translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), this.logs.length);
    this.logs.forEach((l, i) => this.mesh.setColorAt(i, this.c.set(WOOD[l.shade])));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    // iron bands across the front (yard side), shown at wood level 2
    this.bands = new THREE.Group();
    const iron = mat(0x3d434c, 0.45, 0.7);
    for (const [x0, x1, tag] of YARDS.map(([a, b], k) => [a, b, `front${k}`] as const)) {
      for (const y of [0.3, 0.68]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.09, 0.05), iron);
        b.position.set((x0 + x1) / 2, y, -11.8);
        b.userData.tag = tag;
        b.castShadow = true;
        this.bands.add(b);
      }
    }
    this.bands.visible = false;
    scene.add(this.bands);
    // sharpened stakes angled out at the horde, in front of every front fence
    for (const [x0, x1, tag] of YARDS.map(([a, b], k) => [a, b, `front${k}`] as const))
      for (let x = x0 + 0.3; x < x1 - 0.2; x += 0.62) this.spikePts.push({ x: x + (r() - 0.5) * 0.15, tag, tilt: 0.75 + r() * 0.3, h: 0.9 + r() * 0.3 });
    const sg = new THREE.ConeGeometry(0.09, 1, 6).translate(0, 0.5, 0);
    this.spikes = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2 }), this.spikePts.length);
    this.spikes.castShadow = true;
    scene.add(this.spikes);
    this.refresh();
  }

  setLevel(level: number) {
    this.level = level;
    const max = [100, 180, 300, 480][level];
    for (const s of this.sections) {
      const k = s.hp / s.max;
      s.max = max;
      s.hp = max * k;
    }
    this.refresh();
  }

  /** Lean and darken damaged logs; knock a broken section flat. */
  refresh() {
    const thick = this.level >= 3 ? 1.4 : this.level >= 1 ? 1.22 : 1;
    const stone = this.level >= 3;
    this.logs.forEach((l, i) => {
      const vis = this.shown.has(l.tag);
      const sec = l.sec >= 0 ? this.sections[l.sec] : null;
      const dmg = sec ? 1 - sec.hp / sec.max : 0;
      const down = sec && sec === this.broken;
      // pushed in toward the yard as it weakens, each log a bit differently
      const push = down ? 1.35 + l.lean * 4 : dmg * (0.25 + Math.abs(l.lean) * 5);
      const sc = vis ? (l.sec >= 0 ? thick : 1) : 0.0001;
      this.e.set(l.lean + push, 0, l.lean * 0.5 + (down ? l.lean * 6 : dmg * l.lean * 3));
      this.q.setFromEuler(this.e);
      this.v.set(l.x, -0.12, l.z + (down ? 0.2 : 0));
      this.s.set(sc, l.h * sc * (down ? 0.85 : 1), sc);
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.c.set(stone && l.sec >= 0 ? STONE[l.shade] : WOOD[l.shade]).lerp(this.dark, Math.min(0.75, dmg * 0.8)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.bands.visible = this.level === 2;
    this.spikePts.forEach((p, i) => {
      const on = this.spikeLevel > 0 && this.shown.has(p.tag);
      this.e.set(-p.tilt, 0, 0);
      this.q.setFromEuler(this.e);
      this.v.set(p.x, 0, -12.35);
      const k = on ? 1 : 0.0001;
      this.s.set(k * (this.spikeLevel > 1 ? 1.1 : 1.3), p.h * k, k * (this.spikeLevel > 1 ? 1.1 : 1.3));
      this.m.compose(this.v, this.q, this.s);
      this.spikes.setMatrixAt(i, this.m);
      this.spikes.setColorAt(i, this.c.set(this.spikeLevel > 1 ? 0xb9c2cc : 0xd8a86a));
    });
    this.spikes.instanceMatrix.needsUpdate = true;
    if (this.spikes.instanceColor) this.spikes.instanceColor.needsUpdate = true;
    for (const b of this.bands.children) b.visible = this.shown.has(b.userData.tag);
    for (const s of this.sections) this.drawBar(s);
  }

  drawBar(s: Section) {
    const show = this.shown.has(s.tag) && s.hp < s.max * 0.98 && s !== this.broken;
    s.bg.visible = s.fill.visible = show;
    if (!show) return;
    const cx = (s.x0 + s.x1) / 2, w = (s.x1 - s.x0) * 0.7, k = Math.max(0, s.hp / s.max);
    s.bg.position.set(cx, 1.65, -12);
    s.bg.scale.set(w + 0.12, 0.26, 1);
    s.fill.position.set(cx - w / 2, 1.65, -12);
    s.fill.scale.set(Math.max(0.001, w * k), 0.16, 1);
    (s.fill.material as THREE.SpriteMaterial).color.setHex(k > 0.6 ? 0x5bd16b : k > 0.3 ? 0xffc23a : 0xff4a3a);
  }
}

/** Ground, fences, forest, rocks, pond: everything that does not move. */
export class World {
  fence: Fence;
  yards: THREE.Mesh[] = [];
  /** how many yards are open */
  open = 1;
  /** trees and rocks standing where each later yard goes; cleared when it opens */
  lockedTrees: THREE.InstancedMesh[][] = [[], [], [], []];
  lockedRocks: (THREE.InstancedMesh | null)[] = [null, null, null, null];
  private bubbles: { m: THREE.Mesh; t: number; x0: number; x1: number }[] = [];
  private scene: THREE.Scene;

  get expanded() {
    return this.open > 1;
  }

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const flat = (w: number, d: number, color: number, x: number, z: number, y: number, rough = 0.95) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, rough));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    flat(300, 260, 0x6dbf4c, 20, 0, 0);
    // the horde's field: trampled dirt
    flat(66, 22.5, 0xbc9a6c, 24, -23, 0.008);
    // the yards: packed sand, then gravel at the quarry, then red earth at the outpost
    const ground = [0xeed39f, 0xeed39f, 0xd6d0c2, 0xe4b98a];
    YARDS.forEach(([a, b], k) => {
      const y = flat(b - a, 18, ground[k], (a + b) / 2, -3, 0.012);
      y.visible = k === 0;
      this.yards.push(y);
    });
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
    const locked: { x: number; z: number; s: number }[][] = [[], [], [], []];
    for (let i = 0; i < 2200 && free.length < 330; i++) {
      const x = -48 + r() * 135, z = -30 + r() * 62;
      if (x > -13.5 && x < 13.5 && z > 5.5 && z < 26) continue;
      const inFort = x > -10.5 && x < 58.5 && z > -36 && z < 7.5;
      const inPond = ((x + 19.5) / 9.5) ** 2 + ((z + 3) / 12.5) ** 2 < 1;
      if (inPond) continue;
      const k = YARDS.findIndex(([a, b]) => x > a + 0.6 && x < b - 0.6);
      if (k > 0 && z > -11.4 && z < 5.4) {
        if (locked[k].length < 26 && r() < 0.6) locked[k].push({ x, z, s: 0.75 + r() * 0.4 });
        continue;
      }
      if (inFort) continue;
      free.push({ x, z, s: 0.8 + r() * 0.6 });
    }
    this.addTrees(scene, free);
    for (let k = 1; k < 4; k++) this.lockedTrees[k] = this.addTrees(scene, locked[k]);

    // rock band behind the horde, and rocks filling the field of each future yard
    const rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa3abb5, roughness: 0.85, flatShading: true });
    const band: THREE.Matrix4[] = [];
    const field: THREE.Matrix4[][] = [[], [], [], []];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let x = -12; x <= 61; x += 1.5)
      for (let z = -44; z <= -34.5; z += 1.5) {
        e.set(r() * 3, r() * 3, r() * 3);
        const s = 0.8 + r() * 0.6;
        band.push(m.clone().compose(new THREE.Vector3(x + r() * 0.6, 0.3, z + r() * 0.6), q.setFromEuler(e).clone(), new THREE.Vector3(s, s * 0.9, s)));
      }
    for (let k = 1; k < 4; k++)
      for (let x = YARDS[k][0] + 1; x <= YARDS[k][1] - 1; x += 1.45)
        for (let z = -33.5; z <= -12.8; z += 1.45) {
          e.set(r() * 3, r() * 3, r() * 3);
          const s = 0.72 + r() * 0.25;
          field[k].push(m.clone().compose(new THREE.Vector3(x + r() * 0.3, 0.35, z + r() * 0.3), q.setFromEuler(e).clone(), new THREE.Vector3(s, s, s)));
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
    for (let k = 1; k < 4; k++) this.lockedRocks[k] = inst(field[k]);

    // crates and props outside the fence
    this.buildQuarry(scene);
    for (const [x, z, ry] of [[-10.4, 4.6, 0.2], [-10.6, 3.3, -0.3], [-10.2, 3.9, 0.6], [59.6, 5.2, 0.1], [-12, 9.5, 0.4], [30, 7.6, 0.7]]) {
      const c = buildCrate();
      c.position.set(x, 0, z);
      c.rotation.y = ry;
      c.scale.setScalar(0.8);
      scene.add(c);
    }
  }

  mound!: THREE.InstancedMesh;
  private moundBase: { p: THREE.Vector3; q: THREE.Quaternion; s: number }[] = [];
  private signTex!: THREE.CanvasTexture;
  private signShown = '';

  /** Gravel pit outside the south gate, a big rock mound the miners dig into, and a reserve board. */
  private buildQuarry(scene: THREE.Scene) {
    const r = seeded(77);
    const plane = (w: number, d: number, color: number, x: number, z: number, y: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, 0.95));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      scene.add(m);
    };
    plane(21, 17, 0xb4ab9b, 0, 14.6, 0.011);
    plane(3.4, 3, 0xa88e69, 0, 7.4, 0.014);
    plane(15, 7.5, 0x958c7e, 0, 17.6, 0.016);
    // gate: two posts, a beam and a sign
    const wood = mat(0x7a4f2c, 0.85);
    for (const x of [-1.9, 1.9]) part(rbox(0.32, 2.9, 0.32, 0.05), wood, x, 1.45, 6, scene);
    part(rbox(4.3, 0.3, 0.3, 0.05), wood, 0, 2.8, 6, scene);
    const gateTex = canvasTex(256, 64, (c) => {
      c.fillStyle = '#5a3a1e';
      c.fillRect(0, 0, 256, 64);
      c.fillStyle = '#ffd34a';
      c.font = '900 40px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('QUARRY', 128, 34);
    });
    const gs = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: gateTex }));
    gs.position.set(0, 2.8, 6.17);
    gs.rotation.x = -0.35;
    scene.add(gs);
    // rock mound: the reserve, shrinking as it is mined
    const geo = new THREE.DodecahedronGeometry(0.9, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa39a8c, roughness: 0.9, flatShading: true });
    const e = new THREE.Euler();
    for (let i = 0; i < 90; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      const x = MOUND.x + Math.cos(a) * d * MOUND.rx, z = MOUND.z + Math.sin(a) * d * MOUND.rz;
      e.set(r() * 3, r() * 3, r() * 3);
      this.moundBase.push({ p: new THREE.Vector3(x, 0.3 + (1 - d) * 2.4, z), q: new THREE.Quaternion().setFromEuler(e), s: 0.9 + (1 - d) * 1.5 + r() * 0.4 });
    }
    this.mound = new THREE.InstancedMesh(geo, rockMat, this.moundBase.length);
    this.mound.castShadow = this.mound.receiveShadow = true;
    scene.add(this.mound);
    this.setMound(1);
    // cliffs around the pit
    const cliff: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const put = (x: number, z: number, s: number) => {
      e.set(r() * 3, r() * 3, r() * 3);
      cliff.push(m.clone().compose(new THREE.Vector3(x, s * 0.35, z), q.setFromEuler(e).clone(), new THREE.Vector3(s, s * 1.1, s)));
    };
    for (let x = -11; x <= 11; x += 1.6) put(x + r() * 0.5, 22.8 + r(), 1.6 + r() * 1.2);
    for (let z = 7.5; z <= 22; z += 1.5) {
      put(-11 - r() * 0.6, z, 1.1 + r() * 0.8);
      put(11 + r() * 0.6, z, 1.1 + r() * 0.8);
    }
    const im = new THREE.InstancedMesh(geo, rockMat, cliff.length);
    cliff.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = im.receiveShadow = true;
    scene.add(im);
    // reserve board
    this.signTex = canvasTex(256, 128, () => undefined);
    part(rbox(0.14, 2.2, 0.14, 0.03), wood, -9.4, 1.1, 9.2, scene);
    part(rbox(0.14, 2.2, 0.14, 0.03), wood, -7.4, 1.1, 9.2, scene);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), new THREE.MeshBasicMaterial({ map: this.signTex }));
    board.position.set(-8.4, 1.75, 9.3);
    board.rotation.x = -0.3;
    scene.add(board);
    this.setReserve(10000, false);
  }

  /** k: 1 full, 0 dug out. */
  setMound(k: number) {
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const f = 0.25 + 0.75 * k;
    this.moundBase.forEach((b, i) => {
      v.set(b.p.x, b.p.y * f, b.p.z);
      const s = b.s * (0.45 + 0.55 * k);
      m.compose(v, b.q, sc.set(s, s * 0.8, s));
      this.mound.setMatrixAt(i, m);
    });
    this.mound.instanceMatrix.needsUpdate = true;
  }

  setReserve(n: number, owned: boolean) {
    const txt = owned ? Math.max(0, Math.floor(n)).toLocaleString('en-US') : 'FOR SALE';
    if (txt === this.signShown) return;
    this.signShown = txt;
    const c = (this.signTex.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = '#4a3019';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#2c1c0e';
    c.lineWidth = 8;
    c.strokeRect(4, 4, 248, 120);
    c.textAlign = 'center';
    c.fillStyle = '#e8d6b0';
    c.font = '800 24px system-ui, sans-serif';
    c.fillText('STONE RESERVE', 128, 40);
    c.fillStyle = n > 0 || !owned ? '#ffd34a' : '#ff5a4a';
    c.font = '900 44px system-ui, sans-serif';
    c.fillText(txt, 128, 98);
    this.signTex.needsUpdate = true;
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

  /** Open yard k: its fences go up, the wall it shares with the last yard comes down, trees and rocks are cleared. */
  openYard(k: number) {
    this.open = Math.max(this.open, k + 1);
    this.yards[k].visible = true;
    for (const t of [`front${k}`, `south${k}`, `wall${k}`, `field${k}`]) this.fence.shown.add(t);
    this.fence.shown.delete(`wall${k - 1}`);
    this.fence.shown.delete(`field${k - 1}`);
    this.fence.refresh();
    for (const im of this.lockedTrees[k]) im.visible = false;
    if (this.lockedRocks[k]) this.lockedRocks[k]!.visible = false;
  }

  /** Bubbling tar spread in front of yard k's fence. */
  addTar(k: number) {
    const [a, b] = YARDS[k];
    const g = new THREE.Group();
    const tar = mat(0x17130f, 0.12, 0.35);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(b - a - 0.6, 3.4), tar);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set((a + b) / 2, 0.025, -14.1);
    pool.receiveShadow = true;
    g.add(pool);
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(b - a - 0.2, 3.8), mat(0x4a3b2c, 0.9));
    rim.rotation.x = -Math.PI / 2;
    rim.position.set((a + b) / 2, 0.02, -14.1);
    g.add(rim);
    // glossy lumps
    const r = seeded(100 + k);
    for (let i = 0; i < 14; i++) {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(0.3 + r() * 0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), tar);
      blob.scale.y = 0.25;
      blob.position.set(a + 0.6 + r() * (b - a - 1.2), 0.02, -15.6 + r() * 3);
      g.add(blob);
    }
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mat(0x241d16, 0.08, 0.4));
      g.add(m);
      this.bubbles.push({ m, t: r() * 2, x0: a + 0.5, x1: b - 0.5 });
    }
    this.scene.add(g);
  }

  update(dt: number) {
    for (const b of this.bubbles) {
      b.t += dt * 0.7;
      if (b.t >= 1) {
        b.t = 0;
        b.m.position.set(b.x0 + Math.random() * (b.x1 - b.x0), 0.02, -15.6 + Math.random() * 3);
      }
      const k = Math.sin(b.t * Math.PI);
      b.m.scale.set(k + 0.01, k * 0.8 + 0.01, k + 0.01);
    }
  }
}
