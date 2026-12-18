import { surface, setSurface } from './surfaces';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pineGeometries, buildCrate } from './models';
import { props } from './kit';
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

// tints over the bark and rock scans
const WOOD = [0xe6c8a8, 0xf4dcc0, 0xd9b896];
const STONE = [0xe8e6e0, 0xf6f4ee, 0xd8d6d0];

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
  /** the stone wall (fence level 3): one castle wall piece per front section, from the Poly Haven fort kit */
  private stones: { sec: Section; g: THREE.Object3D; mats: THREE.MeshStandardMaterial[]; base: THREE.Color[] }[] = [];
  private stoneGroup: THREE.Group | null = null;
  /** round stone towers on the front corners (the CASTLE TOWERS upgrade) */
  private towers: { x: number; g: THREE.Object3D }[] = [];
  towersOn = false;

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
    this.mesh = new THREE.InstancedMesh(geo, surface(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), 'bark'), this.logs.length);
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
    this.buildStones(scene);
    this.buildTowers(scene);
    this.refresh();
  }

  private buildTowers(scene: THREE.Scene) {
    const src = props.fort?.get('tower_round');
    if (!src) return;
    // at the yard corners, nudged clear of the archer towers beside them
    for (const x of [-9.5, 9, 25.6, 41, 57.5]) {
      const g = towerAt(src, 0.17, x, -12.2, 0.225);
      g.visible = false;
      scene.add(g);
      this.towers.push({ x, g });
    }
  }

  /** the towers make every stretch of wall a quarter stronger */
  setTowers(on: boolean) {
    this.towersOn = on;
    this.setLevel(this.level);
  }

  private buildStones(scene: THREE.Scene) {
    const src = props.fort?.get('wall_thin_straight_01');
    if (!src) return;
    const box = new THREE.Box3().setFromObject(src);
    const size = box.getSize(new THREE.Vector3());
    const H = 1.75, k = H / size.y;
    this.stoneGroup = new THREE.Group();
    this.stoneGroup.visible = false;
    scene.add(this.stoneGroup);
    for (const sec of this.sections) {
      const g = src.clone(true);
      g.position.set(0, 0, 0);
      g.quaternion.identity();
      // the piece's length runs along its Z: turn it to run along the fence (X), centred on the fence line
      g.rotation.y = Math.PI / 2;
      g.scale.set(k, k, (sec.x1 - sec.x0 + 0.02) / size.z);
      g.position.set(sec.x0 - 0.01, 0, -12 + (size.x * k) / 2);
      const mats: THREE.MeshStandardMaterial[] = [];
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.material = (m.material as THREE.MeshStandardMaterial).clone();
        mats.push(m.material as THREE.MeshStandardMaterial);
        m.castShadow = m.receiveShadow = true;
      });
      this.stones.push({ sec, g, mats, base: mats.map((m) => m.color.clone()) });
      this.stoneGroup.add(g);
    }
  }

  setLevel(level: number) {
    this.level = level;
    const max = [100, 180, 300, 480][level] * (this.towersOn ? 1.25 : 1);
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
    // with the fort kit, the front becomes real stone wall pieces and the logs elsewhere stay wood
    const walls = stone && !!this.stoneGroup;
    setSurface(this.mesh.material as THREE.Material, stone && !walls ? 'stone' : 'bark');
    if (this.stoneGroup) this.stoneGroup.visible = walls;
    for (const t of this.towers) {
      // a tower stands where an open yard's front wall ends
      const near = YARDS.some(([a, b], k) => this.shown.has(`front${k}`) && t.x >= a - 1 && t.x <= b + 1);
      t.g.visible = this.towersOn && near;
    }
    if (walls)
      for (const st of this.stones) {
        const s = st.sec;
        st.g.visible = this.shown.has(s.tag);
        const dmg = 1 - s.hp / s.max;
        // a breached stretch is knocked down to a low stump; damage darkens and soots the stone
        st.g.scale.y = st.g.scale.x * (s === this.broken ? 0.3 : 1);
        st.mats.forEach((m, i) => m.color.copy(st.base[i]).lerp(this.dark, Math.min(0.6, dmg * 0.7)));
      }
    this.logs.forEach((l, i) => {
      const vis = this.shown.has(l.tag);
      const sec = l.sec >= 0 ? this.sections[l.sec] : null;
      const dmg = sec ? 1 - sec.hp / sec.max : 0;
      const down = sec && sec === this.broken;
      // pushed in toward the yard as it weakens, each log a bit differently
      const push = down ? 1.35 + l.lean * 4 : dmg * (0.25 + Math.abs(l.lean) * 5);
      const sc = vis && !(walls && l.sec >= 0) ? (l.sec >= 0 ? thick : 1) : 0.0001;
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
    const y = this.level >= 3 && this.stoneGroup ? 2.1 : 1.65;
    s.bg.position.set(cx, y, -12);
    s.bg.scale.set(w + 0.12, 0.26, 1);
    s.fill.position.set(cx - w / 2, y, -12);
    s.fill.scale.set(Math.max(0.001, w * k), 0.16, 1);
    (s.fill.material as THREE.SpriteMaterial).color.setHex(k > 0.6 ? 0x5bd16b : k > 0.3 ? 0xffc23a : 0xff4a3a);
  }
}

/* ------------------------------------------------------------------ painted ground */

export type Ground = 'grass' | 'dirt' | 'sand' | 'gravel' | 'red';
const groundCache = new Map<Ground, THREE.CanvasTexture>();

/** A tiling 512 px texture: soft patches, then grass blades, cracks, pebbles or grit on top. */
function groundTex(kind: Ground) {
  let t = groundCache.get(kind);
  if (t) return t;
  const r = seeded(kind.length * 977 + kind.charCodeAt(0));
  const P: Record<Ground, { base: string; patches: string[]; grit: string[] }> = {
    grass: { base: '#5a9b3e', patches: ['#4c8a33', '#69ad48', '#77b752', '#538f38', '#7a9a45'], grit: ['#3f7a2b', '#86c45d', '#9ccf6a', '#4a8a30'] },
    dirt: { base: '#a3825a', patches: ['#8b6a46', '#b5916a', '#97754e', '#7d6143', '#ad8c62'], grit: ['#6f5539', '#c4a57c', '#8f8a80', '#5e4630'] },
    sand: { base: '#e0c28c', patches: ['#d2b07a', '#ead1a1', '#c9a56d', '#e6c996'], grit: ['#b8955f', '#f2dcb2', '#a89a86', '#9c7d52'] },
    gravel: { base: '#a39a8a', patches: ['#948b7c', '#b3aa9a', '#8a8274', '#aaa292'], grit: ['#cfc8bb', '#6f685d', '#bab3a6', '#57514a'] },
    red: { base: '#cc9b6a', patches: ['#b9845a', '#d9ab7c', '#a8744d', '#c4915f'], grit: ['#8f5f3c', '#e6c09a', '#9a8f84', '#7a4f32'] },
  };
  const k = P[kind];
  t = canvasTex(512, 512, (c) => {
    c.fillStyle = k.base;
    c.fillRect(0, 0, 512, 512);
    // soft patches, drawn on all sides so the tile repeats without seams
    for (let i = 0; i < 150; i++) {
      const x = r() * 512, y = r() * 512, rad = 18 + r() * 70, col = k.patches[Math.floor(r() * k.patches.length)];
      for (const dx of [-512, 0, 512])
        for (const dy of [-512, 0, 512]) {
          const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
          g.addColorStop(0, col + 'aa');
          g.addColorStop(1, col + '00');
          c.fillStyle = g;
          c.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
        }
    }
    if (kind === 'grass') {
      c.lineCap = 'round';
      for (let i = 0; i < 11000; i++) {
        const x = r() * 512, y = r() * 512, len = 3 + r() * 6, a = -Math.PI / 2 + (r() - 0.5) * 0.9;
        c.strokeStyle = k.grit[Math.floor(r() * k.grit.length)];
        c.globalAlpha = 0.35 + r() * 0.45;
        c.lineWidth = 0.8 + r() * 1.1;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        c.stroke();
      }
      for (let i = 0; i < 50; i++) {
        c.globalAlpha = 0.9;
        c.fillStyle = r() < 0.5 ? '#f4f0d8' : '#f2d34a';
        c.beginPath();
        c.arc(r() * 512, r() * 512, 1.6, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      // fine grit
      for (let i = 0; i < 7000; i++) {
        c.globalAlpha = 0.25 + r() * 0.35;
        c.fillStyle = k.grit[Math.floor(r() * k.grit.length)];
        c.fillRect(r() * 512, r() * 512, 1 + r() * 1.5, 1 + r() * 1.5);
      }
      // cracks in dry ground
      if (kind === 'dirt' || kind === 'red' || kind === 'sand') {
        c.strokeStyle = kind === 'sand' ? '#b8955f' : '#5e452e';
        for (let i = 0; i < (kind === 'sand' ? 10 : 34); i++) {
          let x = r() * 512, y = r() * 512, a = r() * Math.PI * 2;
          c.globalAlpha = 0.3 + r() * 0.3;
          c.lineWidth = 0.8 + r() * 1.4;
          c.beginPath();
          c.moveTo(x, y);
          for (let j = 0; j < 6; j++) {
            a += (r() - 0.5) * 1.3;
            x += Math.cos(a) * (6 + r() * 12);
            y += Math.sin(a) * (6 + r() * 12);
            c.lineTo(x, y);
          }
          c.stroke();
        }
      }
      // pebbles and stones with a lit top and a shadow
      const n = kind === 'gravel' ? 2600 : kind === 'dirt' ? 700 : 380;
      for (let i = 0; i < n; i++) {
        const x = r() * 512, y = r() * 512, rad = kind === 'gravel' ? 1.5 + r() * 3.5 : 1 + r() * 3;
        c.globalAlpha = 0.5;
        c.fillStyle = '#00000055';
        c.beginPath();
        c.ellipse(x + 1, y + 1.2, rad, rad * 0.75, 0, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 0.9;
        c.fillStyle = k.grit[Math.floor(r() * k.grit.length)];
        c.beginPath();
        c.ellipse(x, y, rad, rad * 0.75, r() * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  groundCache.set(kind, t);
  return t;
}

/** A flat textured patch of ground, the pattern about 7 m across. */
export function groundPlane(scene: THREE.Scene, kind: Ground, w: number, d: number, x: number, z: number, y: number, tint = 0xffffff, tile = 7) {
  const tex = groundTex(kind).clone();
  tex.needsUpdate = true;
  tex.repeat.set(w / tile, d / tile);
  tex.offset.set((x - w / 2) / tile, (z - d / 2) / tile);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: tex, color: tint, roughness: 0.97 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

/** Ground, fences, forest, rocks, pond: everything that does not move. */
export class World {
  fence: Fence;
  /** the pond's surface (its material is swapped for moving water by the game) */
  pond!: THREE.Mesh;
  yards: THREE.Mesh[] = [];
  /** how many yards are open */
  open = 1;
  /** the wooden south gate (posts and beam), replaced by the stone gatehouse */
  private oldGate: THREE.Object3D[] = [];
  private gateSign!: THREE.Mesh;
  gatehouse: THREE.Group | null = null;
  setGatehouse(g: THREE.Group) {
    this.gatehouse = g;
    for (const o of this.oldGate) o.visible = false;
    this.gateSign.position.y = 3.95;
    this.gateSign.rotation.x = -0.2;
  }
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
    groundPlane(scene, 'grass', 300, 260, 20, 0, 0, 0xffffff, 9);
    // the horde's field: trampled dirt
    groundPlane(scene, 'dirt', 66, 22.5, 24, -23, 0.008);
    // the yards: packed sand, then gravel at the quarry, then red earth at the outpost
    const ground: Ground[] = ['sand', 'sand', 'gravel', 'red'];
    YARDS.forEach(([a, b], k) => {
      const y = groundPlane(scene, ground[k], b - a, 18, (a + b) / 2, -3, 0.012);
      y.visible = k === 0;
      this.yards.push(y);
    });
    // pond to the west
    const pond = new THREE.Mesh(new THREE.CircleGeometry(8, 40), mat(0x2f6a96, 0.15, 0.1));
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(1, 1.35, 1);
    pond.position.set(-19.5, 0.02, -3);
    scene.add(pond);
    this.pond = pond;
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
      if (x > 9 && x < 24.5 && z > 5.5 && z < 15) continue;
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
    this.addTufts(scene);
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
    groundPlane(scene, 'gravel', 21, 17, 0, 14.6, 0.011);
    groundPlane(scene, 'dirt', 3.4, 3, 0, 7.4, 0.014);
    groundPlane(scene, 'gravel', 15, 7.5, 0, 17.6, 0.016, 0xc9c1b4);
    // gate: two posts, a beam and a sign
    const wood = mat(0x7a4f2c, 0.85);
    for (const x of [-1.9, 1.9]) this.oldGate.push(part(rbox(0.32, 2.9, 0.32, 0.05), wood, x, 1.45, 6, scene));
    this.oldGate.push(part(rbox(4.3, 0.3, 0.3, 0.05), wood, 0, 2.8, 6, scene));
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
    this.gateSign = gs;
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
      if (z > 16.5) put(11 + r() * 0.6, z, 1.1 + r() * 0.8);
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
    this.buildLumber(scene);
  }

  /** trees of the lumber camp: felled by the woodcutters, then they grow back */
  grove: { g: THREE.Group; x: number; z: number; hp: number; up: boolean; fall: number; regrow: number; shake: number; claimed: boolean }[] = [];
  lumber = new THREE.Group();
  saw!: THREE.Mesh;
  logPile!: THREE.Group;

  private buildLumber(scene: THREE.Scene) {
    const r = seeded(31);
    groundPlane(scene, 'dirt', 15, 7.6, 16.8, 9.6, 0.012, 0xb59a7a);
    const g = pineGeometries();
    const trunkM = mat(0x7b5232, 0.9);
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3f7a36, roughness: 0.75, flatShading: true });
    const stumpGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.32, 10);
    const stumpM = mat(0xc89a62, 0.8);
    for (const x0 of [18.4, 20.2, 22]) {
      for (let i = 0; i < 4; i++) {
        const x = x0 + (r() - 0.5) * 0.4;
        const zz = 7.4 + i * 1.65 + (x0 === 20.2 ? 0.8 : 0) + (r() - 0.5) * 0.3;
        const stump = new THREE.Mesh(stumpGeo, stumpM);
        stump.position.set(x, 0.16, zz);
        stump.castShadow = stump.receiveShadow = true;
        scene.add(stump);
        const tree = new THREE.Group();
        const s = 0.85 + r() * 0.3;
        tree.scale.setScalar(s);
        tree.position.set(x, 0, zz);
        const tr = new THREE.Mesh(g.trunk, trunkM), lv = new THREE.Mesh(g.leaves, leafM);
        tr.castShadow = lv.castShadow = true;
        tree.add(tr, lv);
        scene.add(tree);
        this.grove.push({ g: tree, x, z: zz, hp: 5, up: true, fall: 0, regrow: 0, shake: 0, claimed: false });
      }
    }
    // sawmill: a roofed bench with a big circular saw, and a pile of logs beside it
    const L = this.lumber;
    L.position.set(11.6, 0, 7.6);
    const wood = mat(0x7a4f2c, 0.85), dark = mat(0x4a3220, 0.9), steel = mat(0xc9ced4, 0.25, 0.9);
    part(rbox(2.6, 0.7, 1.1, 0.06), wood, 0, 0.35, 0, L);
    for (const [x, z] of [[-1.2, -0.5], [1.2, -0.5], [-1.2, 0.5], [1.2, 0.5]]) part(rbox(0.14, 2.3, 0.14, 0.03), dark, x, 1.15, z, L);
    const roof = part(rbox(3.1, 0.12, 1.7, 0.03), mat(0x8a3a2a, 0.7), 0, 2.35, 0, L);
    roof.rotation.x = 0.12;
    this.saw = part(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 24), steel, 0, 0.82, 0, L);
    this.saw.rotation.z = Math.PI / 2;
    const log = part(new THREE.CylinderGeometry(0.17, 0.17, 1.6, 10), trunkM, 0.55, 0.88, 0, L);
    log.rotation.z = Math.PI / 2;
    this.logPile = new THREE.Group();
    this.logPile.position.set(-2.1, 0, 0.1);
    L.add(this.logPile);
    // finished spears leaning on a rack
    for (let i = 0; i < 6; i++) {
      const sp = part(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 6), mat(0xa77a4a, 0.8), 1.55 + i * 0.12, 0.85, -0.45, L);
      sp.rotation.z = -0.25;
      const tip = part(new THREE.ConeGeometry(0.05, 0.18, 6), steel, 1.55 + i * 0.12 - 0.21, 1.72, -0.45, L);
      tip.rotation.z = -0.25;
    }
    const signTex = canvasTex(256, 64, (c) => {
      c.fillStyle = '#5a3a1e';
      c.fillRect(0, 0, 256, 64);
      c.fillStyle = '#ffd34a';
      c.font = '900 32px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('SAWMILL', 128, 34);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), new THREE.MeshBasicMaterial({ map: signTex }));
    sign.position.set(0, 2.05, 0.87);
    L.add(sign);
    L.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    L.visible = false;
    scene.add(L);
  }

  /** Logs waiting at the sawmill, drawn as a small stack. */
  setLogs(n: number) {
    const want = Math.min(9, n);
    while (this.logPile.children.length > want) this.logPile.children.pop();
    while (this.logPile.children.length < want) {
      const i = this.logPile.children.length;
      const row = i < 4 ? 0 : i < 7 ? 1 : 2, k = i < 4 ? i : i < 7 ? i - 4 : i - 7;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 10), mat(0x7b5232, 0.9));
      m.rotation.x = Math.PI / 2;
      m.position.set((k - (row === 0 ? 1.5 : row === 1 ? 1 : 0.5)) * 0.33, 0.16 + row * 0.28, 0);
      m.castShadow = true;
      this.logPile.add(m);
    }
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

  /** Clumps of long grass scattered over the meadow. */
  private addTufts(scene: THREE.Scene) {
    const r = seeded(9);
    const blade = (a: number) => new THREE.ConeGeometry(0.05, 0.5, 3).translate(0, 0.25, 0).rotateZ(Math.sin(a) * 0.35).rotateX(Math.cos(a) * 0.35);
    const geo = mergeGeometries([0, 1.3, 2.6, 3.9, 5.2].map(blade))!;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < 6000 && pts.length < 1800; i++) {
      const x = -45 + r() * 130, z = -46 + r() * 90;
      if (x > -10 && x < 58 && z > -36 && z < 7) continue;
      if (x > -12.5 && x < 12.5 && z > 5 && z < 25) continue;
      if (x > 9 && x < 24 && z > 5.5 && z < 14) continue;
      if (((x + 19.5) / 9) ** 2 + ((z + 3) / 12) ** 2 < 1) continue;
      pts.push([x, z, 0.6 + r() * 0.9]);
    }
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), pts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    pts.forEach(([x, z, sc], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), x * 3 + z);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sc, sc * (0.8 + ((i * 7) % 5) / 10), sc));
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.setHSL(0.24 + ((i * 13) % 10) / 120, 0.5, 0.3 + ((i * 29) % 10) / 60));
    });
    im.receiveShadow = true;
    scene.add(im);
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

/** A round stone tower from the fort kit, scaled by k, standing at (x, z). */
function towerAt(src: THREE.Object3D, k: number, x: number, z: number, ky = k) {
  const g = src.clone(true);
  g.quaternion.identity();
  g.scale.set(k, ky, k);
  g.position.set(x, 0, z);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  return g;
}

/** The stone gatehouse at the south gate: the castle gate between two squat round towers. */
export function buildGatehouse(world: World, scene: THREE.Scene) {
  if (world.gatehouse || !props.gate) return;
  const g = new THREE.Group();
  const gate = props.gate.clone(true);
  gate.scale.setScalar(1.2);
  // both doors swing out toward the quarry
  gate.traverse((o) => {
    if (o.name === 'left') o.rotation.y = -1.35;
    if (o.name === 'right') o.rotation.y = 1.35;
  });
  g.add(gate);
  const tower = props.fort?.get('tower_round');
  if (tower) for (const s of [-1, 1]) g.add(towerAt(tower, 0.18, s * 2.65, 0, 0.33));
  // a stone battlement across the top of the gate, between the towers
  const wall = props.fort?.get('wall_thin_straight_01');
  if (wall) {
    const box = new THREE.Box3().setFromObject(wall);
    const size = box.getSize(new THREE.Vector3());
    const w = wall.clone(true);
    w.position.set(-1.3, 3.35, 0.3);
    w.quaternion.identity();
    w.rotation.y = Math.PI / 2;
    w.scale.set(0.6 / size.x, 0.95 / size.y, 2.6 / size.z);
    w.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    g.add(w);
  }
  g.position.set(0, 0, 6);
  scene.add(g);
  world.setGatehouse(g);
  return g;
}
