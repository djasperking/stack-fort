/**
 * Timber Camp: the second game. Fell pines in the forest round a clearing, carry the logs to the
 * sawmill, take the planks to the roadside stall and sell them to the travellers queueing there.
 * Coins buy a better axe, a bigger pack, lumberjacks and a porter, faster saws and new groves.
 *
 * It borrows the fort's renderer, controls, sound and on-screen panels (only one game runs at a
 * time) and has its own scene, camera and save.
 */
import * as THREE from 'three';
import type { Game } from '../game/game';
import { Stack, itemMesh, type Kind } from '../game/items';
import { buildWorker, animateRig, PLAYER, WOODCUTTER, HELPER, type Rig } from '../game/characters';
import { BuyPad } from '../game/pads';
import { buildPad, buildGoalArrow } from '../game/models';
import { groundPlane } from '../game/world';
import { Vfx } from '../game/vfx';
import { surface } from '../game/surfaces';
import { mat, rbox, clamp, damp, dampAngle, rand, canvasTex, seeded, mergeByMaterial } from '../game/util';

const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
const SAVE = location.search.includes('debug') ? 'sf.forest.debug' : 'sf.forest';
const near = (a: THREE.Vector3, b: THREE.Vector3, r = 1.15) => Math.hypot(a.x - b.x, a.z - b.z) < r;

/* ------------------------------------------------------------------ trees */

/** the three groves: the north one is open from the start, east and west are bought */
const GROVES = [
  { x0: -12, x1: 12, z0: -22, z1: -5, n: 34 },
  { x0: 15, x1: 30, z0: -20, z1: 4, n: 26 },
  { x0: -30, x1: -15, z0: -20, z1: 4, n: 26 },
];

interface Tree {
  x: number;
  z: number;
  grove: number;
  /** full-grown size */
  size: number;
  hp: number;
  state: 'stand' | 'fall' | 'stump' | 'grow';
  t: number;
  /** direction it falls in */
  dir: number;
  shake: number;
  /** a lumberjack is on its way to it */
  claimed: boolean;
}

/** Pine needles painted on a canvas: dark green with lighter strokes. */
function needleTexture() {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = '#2d4a2a';
    c.fillRect(0, 0, 256, 256);
    const r = seeded(5);
    for (let i = 0; i < 2600; i++) {
      const x = r() * 256, y = r() * 256, l = 6 + r() * 12;
      const g = 60 + r() * 70;
      c.strokeStyle = `rgba(${g * 0.55},${g + 30},${g * 0.5},${0.35 + r() * 0.4})`;
      c.lineWidth = 1 + r();
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (r() - 0.5) * 6, y + l);
      c.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

/** A pine: a tapering trunk and five drooping tiers of needles. Geometry stands at the origin. */
function pineParts() {
  const trunk = new THREE.CylinderGeometry(0.13, 0.27, 4.6, 10).translate(0, 2.3, 0);
  const tiers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const k = i / 4;
    const r = 1.7 - k * 1.15, h = 1.5 - k * 0.35;
    const c = new THREE.ConeGeometry(r, h, 11, 2, true).translate(0, 1.9 + i * 0.82, 0);
    // droop the outer rim and roughen it so tiers do not look like perfect cones
    const p = c.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), z = p.getZ(j), d = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      const wob = 1 + Math.sin(a * 5 + i * 1.7) * 0.08;
      p.setXYZ(j, x * wob, p.getY(j) - (d / r) * 0.22, z * wob);
    }
    c.computeVertexNormals();
    tiers.push(c);
  }
  // merge the tiers
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const g of tiers) {
    const n = g.toNonIndexed();
    pos.push(...(n.attributes.position.array as Float32Array));
    nor.push(...(n.attributes.normal.array as Float32Array));
    uv.push(...(n.attributes.uv.array as Float32Array));
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { trunk, leaves };
}

/* ------------------------------------------------------------------ quests */

interface Quest {
  id: string;
  text: string;
  title?: string;
  cost?: number;
  at?: THREE.Vector3;
  pad?: BuyPad;
  target?: () => THREE.Vector3 | null;
  done?: () => boolean;
  unlock?: (instant: boolean) => void;
}

interface Worker {
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt?: number };
  carry: Stack;
  job: 'jack' | 'porter';
  tree: Tree | null;
  phase: 'go' | 'chop' | 'collect' | 'deliver' | 'fetch';
  hitT: number;
}

interface Customer {
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt?: number };
  want: number;
  got: number;
  carry: Stack;
  leaving: boolean;
  takeT: number;
}

interface Flyer {
  m: THREE.Object3D;
  from: THREE.Vector3;
  to: () => THREE.Vector3;
  t: number;
  dur: number;
  h: number;
  done: () => void;
}

/* ================================================================== the game */

export class Forest {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.5, 220);
  running = false;
  time = 0;
  wallet = 0;
  private vfx: Vfx;
  private light: THREE.DirectionalLight;
  private camTarget = new THREE.Vector3();

  // the player
  pos = V(0, 8);
  private vel = new THREE.Vector3();
  private yaw = Math.PI;
  private rig: Rig;
  private st = { walk: 0, amt: 0 };
  private carry: Stack;
  private axePower = 1;
  private hitT = 0;
  private xferT = 0;

  // trees and logs on the ground
  private trees: Tree[] = [];
  private trunks: THREE.InstancedMesh;
  private leaves: THREE.InstancedMesh;
  private loose: { m: THREE.Mesh; pos: THREE.Vector3 }[] = [];
  private open = [true, false, false];
  private ropes: THREE.Group[] = [];

  // sawmill
  private sawIn: Stack;
  private sawOut: Stack;
  private sawInPos = V(-4.6, 3);
  private sawOutPos = V(2.6, 3);
  private blade: THREE.Object3D;
  private sawLog: THREE.Mesh | null = null;
  private sawT = 0;
  private sawEvery = 2.2;
  private perLog = 2;

  // stall
  private stock: Stack;
  private stallPadPos = V(5.0, 7.2);
  private stallPos = V(7.6, 7.2);
  private customers: Customer[] = [];
  private spawnT = 2;
  private queueMax = 4;
  private price = 3;

  private workers: Worker[] = [];
  private flyers: Flyer[] = [];
  private quests: Quest[];
  private qi = 0;
  private done = new Set<string>();
  private stats = { logs: 0, sawn: 0, stocked: 0, sold: 0 };
  private marker = buildGoalArrow();
  private bounds = { x0: -13.2, x1: 13.2, z0: -22.5, z1: 13.5 };

  constructor(private fort: Game) {
    const s = this.scene;
    s.background = new THREE.Color(0x9fc9d8);
    s.fog = new THREE.Fog(0x9fc9d8, 45, 110);
    s.add(new THREE.HemisphereLight(0xeaf6ff, 0x6a7a45, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -22;
    sc.right = sc.top = 22;
    sc.near = 1;
    sc.far = 70;
    sun.shadow.bias = -0.0004;
    s.add(sun, sun.target);
    this.light = sun;
    this.vfx = new Vfx(s);

    this.buildGround();
    const { trunks, leaves } = this.buildTrees();
    this.trunks = trunks;
    this.leaves = leaves;
    this.buildBorder();
    this.buildRopes();

    // the sawmill
    const mill = this.buildMill();
    this.blade = mill.blade;
    const inPad = buildPad('in');
    inPad.position.copy(this.sawInPos);
    const outPad = buildPad('out');
    outPad.position.copy(this.sawOutPos);
    s.add(inPad, outPad);
    this.sawIn = new Stack(inPad, 24, (i, o) => o.set(0, 0.2 + Math.floor(i / 3) * 0.3, ((i % 3) - 1) * 0.33));
    this.sawOut = new Stack(outPad, 40, (i, o) => o.set(0, 0.1 + Math.floor(i / 2) * 0.07, ((i % 2) - 0.5) * 0.3));

    // the stall
    this.buildStall();
    const stallPad = buildPad('in');
    stallPad.position.copy(this.stallPadPos);
    s.add(stallPad);
    const counter = new THREE.Group();
    counter.position.set(this.stallPos.x, 0.98, this.stallPos.z);
    s.add(counter);
    this.stock = new Stack(counter, 30, (i, o) => o.set(0, Math.floor(i / 2) * 0.07, ((i % 2) - 0.5) * 0.3 - 0.35));

    // the player, with an axe
    this.rig = buildWorker(PLAYER);
    this.rig.carryMoves = true;
    this.rig.workMove = 'chop';
    this.giveAxe(this.rig);
    s.add(this.rig.root);
    this.carry = new Stack(this.rig.carry, 6, (i, o) => o.set(0, 0.12 + i * (this.carry?.items[0]?.k === 'plank' ? 0.075 : 0.3), 0));

    this.marker.arrow.renderOrder = 5;
    s.add(this.marker.arrow, this.marker.ring);
    this.quests = this.makeQuests();
    this.load();
    this.refreshPads();
    this.resize();
    addEventListener('resize', () => this.resize());
    if (location.search.includes('debug')) (window as unknown as { __forest: Forest }).__forest = this;
  }

  /* ---------------------------------------------------------------- building the place */

  private buildGround() {
    const s = this.scene;
    groundPlane(s, 'grass', 160, 140, 0, -6, 0, 0xc8d8a8);
    groundPlane(s, 'dirt', 24, 14, 1, 5.5, 0.01);
    // the road the travellers come along
    groundPlane(s, 'dirt', 40, 3.4, 30, 8.2, 0.012, 0xd8c8a8);
    // sawdust round the mill
    groundPlane(s, 'sand', 10, 4.5, -1, 3, 0.015, 0xe8d2a0);
  }

  private treeMats() {
    const bark = surface(new THREE.MeshStandardMaterial({ color: 0xcfb69a, roughness: 0.95 }), 'bark');
    const needles = new THREE.MeshStandardMaterial({ map: needleTexture(), roughness: 0.9, side: THREE.DoubleSide });
    needles.name = 'needles';
    return { bark, needles };
  }

  private buildTrees() {
    const r = seeded(31);
    GROVES.forEach((g, gi) => {
      let tries = 0;
      while (this.trees.filter((t) => t.grove === gi).length < g.n && tries++ < 2000) {
        const x = g.x0 + r() * (g.x1 - g.x0), z = g.z0 + r() * (g.z1 - g.z0);
        if (this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
        const size = 0.8 + r() * 0.45;
        this.trees.push({ x, z, grove: gi, size, hp: 4, state: 'stand', t: 0, dir: 0, shake: 0, claimed: false });
      }
    });
    const { trunk, leaves } = pineParts();
    const { bark, needles } = this.treeMats();
    const tm = new THREE.InstancedMesh(trunk, bark, this.trees.length);
    const lm = new THREE.InstancedMesh(leaves, needles, this.trees.length);
    tm.castShadow = lm.castShadow = true;
    tm.receiveShadow = lm.receiveShadow = true;
    const c = new THREE.Color();
    this.trees.forEach((t, i) => {
      lm.setColorAt(i, c.setHSL(0.27 + (r() - 0.5) * 0.05, 0.35 + r() * 0.2, 0.42 + r() * 0.16));
    });
    this.scene.add(tm, lm);
    return { trunks: tm, leaves: lm };
  }

  /** Thick forest all round the edge, never cut: it closes the world in. */
  private buildBorder() {
    const r = seeded(97);
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 2400 && spots.length < 260; i++) {
      const x = -58 + r() * 116, z = -48 + r() * 72;
      const inside = x > -31.5 && x < 31.5 && z > -23 && z < 15;
      const road = z > 6 && z < 10.5 && x > 8;
      if (inside || road) continue;
      if (spots.some(([a, b]) => Math.hypot(a - x, b - z) < 2.6)) continue;
      spots.push([x, z, 0.9 + r() * 0.6]);
    }
    const { trunk, leaves } = pineParts();
    const { bark, needles } = this.treeMats();
    const tm = new THREE.InstancedMesh(trunk, bark, spots.length);
    const lm = new THREE.InstancedMesh(leaves, needles, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    spots.forEach(([x, z, k], i) => {
      q.setFromEuler(e.set(0, r() * 6, 0));
      m.compose(V(x, z), q, new THREE.Vector3(k, k, k));
      tm.setMatrixAt(i, m);
      lm.setMatrixAt(i, m);
      lm.setColorAt(i, c.setHSL(0.27 + (r() - 0.5) * 0.05, 0.3 + r() * 0.2, 0.36 + r() * 0.14));
    });
    tm.castShadow = lm.castShadow = true;
    this.scene.add(tm, lm);
  }

  /** Rope fences closing off the east and west groves until they are bought. */
  private buildRopes() {
    const post = mat(0x6e4626, 0.9), rope = mat(0xc9b07a, 0.95);
    for (const x of [14, -14]) {
      const g = new THREE.Group();
      for (let z = -22; z <= 6; z += 2.8) {
        const p = new THREE.Mesh(rbox(0.14, 1.1, 0.14, 0.03), post);
        p.position.set(x, 0.55, z);
        p.castShadow = true;
        g.add(p);
      }
      for (const y of [0.55, 0.95]) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 28, 5), rope);
        l.rotation.x = Math.PI / 2;
        l.position.set(x, y, -8);
        g.add(l);
      }
      this.scene.add(g);
      this.ropes.push(g);
    }
  }

  /** An open shed over a long saw bench with a big round blade. */
  private buildMill() {
    const g = new THREE.Group();
    const planks = surface(new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.9 }), 'plank');
    const post = mat(0x6e4626, 0.85), iron = mat(0x3a3836, 0.6, 0.6);
    for (const [x, z] of [[-3, -1.3], [3, -1.3], [-3, 1.3], [3, 1.3]]) {
      const p = new THREE.Mesh(rbox(0.22, 3.0, 0.22, 0.03), post);
      p.position.set(x, 1.5, z);
      p.castShadow = true;
      g.add(p);
    }
    // sloping plank roof
    const roof = new THREE.Mesh(rbox(6.8, 0.12, 3.4, 0.02), planks);
    roof.position.set(0, 3.15, 0);
    roof.rotation.x = 0.16;
    roof.castShadow = true;
    g.add(roof);
    for (const x of [-3, 3]) {
      const b = new THREE.Mesh(rbox(0.16, 0.18, 2.9, 0.02), post);
      b.position.set(x, 3.0, 0);
      g.add(b);
    }
    // the bench: logs ride along it from the west, planks come off the east end
    const bench = new THREE.Mesh(rbox(5.2, 0.16, 0.8, 0.02), planks);
    bench.position.set(0, 0.86, 0);
    bench.castShadow = bench.receiveShadow = true;
    g.add(bench);
    for (const x of [-2.3, 2.3]) for (const z of [-0.3, 0.3]) {
      const l = new THREE.Mesh(rbox(0.12, 0.8, 0.12, 0.02), post);
      l.position.set(x, 0.4, z);
      g.add(l);
    }
    // the saw: a steel disc with teeth, half above the bench, in an iron housing
    const blade = new THREE.Group();
    blade.position.set(0, 0.92, 0);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 32), mat(0xb8bec6, 0.25, 0.9));
    disc.rotation.x = Math.PI / 2;
    blade.add(disc);
    for (let i = 0; i < 24; i++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.08, 4), mat(0x9aa0a8, 0.3, 0.9));
      const a = (i / 24) * Math.PI * 2;
      tooth.position.set(Math.cos(a) * 0.53, Math.sin(a) * 0.53, 0);
      tooth.rotation.z = a - Math.PI / 2;
      blade.add(tooth);
    }
    g.add(blade);
    const housing = new THREE.Mesh(rbox(0.3, 0.7, 0.5, 0.04), iron);
    housing.position.set(0, 0.45, 0);
    g.add(housing);
    // a stack of finished boards and some offcuts for the look
    for (let i = 0; i < 5; i++) {
      const b = itemMesh('plank');
      b.position.set(2.2, 0.05 + i * 0.07, -1.0);
      g.add(b);
    }
    g.position.set(-1, 0, 3);
    mergeByMaterial(g);
    this.scene.add(g);
    // the blade spins on its own, so it is moved out of the merged group
    return { blade };
  }

  /** A roadside stall: a counter, a striped awning and a sign. */
  private buildStall() {
    const g = new THREE.Group();
    const planks = surface(new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.9 }), 'plank');
    const post = mat(0x6e4626, 0.85);
    const counter = new THREE.Mesh(rbox(1.2, 0.95, 2.6, 0.03), planks);
    counter.position.y = 0.48;
    counter.castShadow = counter.receiveShadow = true;
    g.add(counter);
    for (const [x, z] of [[-0.6, -1.3], [0.6, -1.3], [-0.6, 1.3], [0.6, 1.3]]) {
      const p = new THREE.Mesh(rbox(0.1, 2.5, 0.1, 0.02), post);
      p.position.set(x, 1.25, z);
      g.add(p);
    }
    const stripes = canvasTex(64, 64, (c) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#f2e8d2' : '#c8452f';
        c.fillRect(i * 8, 0, 8, 64);
      }
    });
    stripes.wrapS = THREE.RepeatWrapping;
    stripes.repeat.set(1, 1);
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.0), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.9, side: THREE.DoubleSide }));
    awning.rotation.set(-Math.PI / 2, 0.28, Math.PI / 2);
    awning.position.set(0.15, 2.55, 0);
    awning.castShadow = true;
    g.add(awning);
    const sign = canvasTex(256, 64, (c) => {
      c.fillStyle = '#4a2f1a';
      c.fillRect(0, 0, 256, 64);
      c.fillStyle = '#ffd98a';
      c.font = "800 40px 'Barlow Condensed', sans-serif";
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('TIMBER FOR SALE', 128, 34);
    });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshBasicMaterial({ map: sign }));
    sg.position.set(0.66, 1.9, 0);
    sg.rotation.y = Math.PI / 2;
    g.add(sg);
    g.position.copy(this.stallPos);
    this.scene.add(g);
  }

  private giveAxe(rig: Rig) {
    const axe = new THREE.Group();
    axe.position.set(0, rig.handY, 0);
    rig.elbowR.add(axe);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.75, 8), mat(0x8a5a32, 0.8));
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.28;
    const blade = new THREE.Mesh(rbox(0.035, 0.2, 0.17, 0.012), mat(0x8e959e, 0.3, 0.8));
    blade.position.set(0, -0.07, 0.6);
    axe.add(handle, blade);
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  /* ---------------------------------------------------------------- goals and upgrades */

  private makeQuests(): Quest[] {
    const pine = () => this.nearestTree(this.pos, true)?.pos ?? null;
    return [
      { id: 'chop', text: 'Walk up to a pine to chop it down, then pick up the logs', target: pine, done: () => this.stats.logs > 0 },
      { id: 'saw', text: 'Carry the logs to the sawmill', target: () => this.sawInPos, done: () => this.stats.sawn > 0 },
      { id: 'sell', text: 'Take the planks from the saw to your stall', target: () => (this.sawOut.count ? this.sawOutPos : this.stallPadPos), done: () => this.stats.stocked > 0 },
      { id: 'cash', text: 'Travellers buy planks: sell 12', target: () => (this.stock.count < 4 ? this.sawOutPos : null), done: () => this.stats.sold >= 12 },
      { id: 'axe', title: 'STEEL AXE', cost: 25, at: V(-3.4, 7.4), text: 'Buy a steel axe: pines fall in half the swings', unlock: () => (this.axePower = 2) },
      { id: 'pack', title: 'BIG PACK', cost: 40, at: V(-1.0, 7.4), text: 'Carry twice as much', unlock: () => (this.carry.cap = 12) },
      { id: 'jack', title: 'LUMBERJACK', cost: 70, at: V(-6.4, 6.4), text: 'Hire a lumberjack: fells pines and brings the logs in', unlock: (i) => this.hire('jack', i) },
      { id: 'saw2', title: 'FAST SAW', cost: 90, at: V(1.5, 6.2), text: 'A faster blade: logs go through the saw quicker', unlock: () => (this.sawEvery = 1.3) },
      { id: 'queue', title: 'BIGGER STALL', cost: 80, at: V(4.6, 10.2), text: 'More travellers stop at a bigger stall', unlock: () => (this.queueMax = 7) },
      { id: 'porter', title: 'PORTER', cost: 120, at: V(1.8, 9.6), text: 'Hire a porter: carries planks from the saw to the stall', unlock: (i) => this.hire('porter', i) },
      { id: 'grove2', title: 'EAST GROVE', cost: 150, at: V(12, -3), text: 'Buy the east grove: more pines to fell', unlock: (i) => this.openGrove(1, i) },
      { id: 'price', title: 'FINE PLANKS', cost: 180, at: V(5.0, 4.4), text: 'Plane the boards smooth: planks sell for 5 coins', unlock: () => (this.price = 5) },
      { id: 'jack2', title: 'LUMBERJACK', cost: 200, at: V(-8.4, 6.6), text: 'Hire a second lumberjack', unlock: (i) => this.hire('jack', i) },
      { id: 'pack2', title: 'LOG SLING', cost: 160, at: V(-1.0, 9.8), text: 'A log sling: carry 20 at once', unlock: () => (this.carry.cap = 20) },
      { id: 'grove3', title: 'WEST GROVE', cost: 260, at: V(-12, -3), text: 'Buy the west grove', unlock: (i) => this.openGrove(2, i) },
      { id: 'saw3', title: 'TWIN BLADES', cost: 300, at: V(-3.6, 9.8), text: 'Twin blades: three planks from every log', unlock: () => (this.perLog = 3) },
      { id: 'jack3', title: 'LUMBERJACK', cost: 320, at: V(-10.4, 6.6), text: 'Hire a third lumberjack', unlock: (i) => this.hire('jack', i) },
      { id: 'queue2', title: 'ROADSIDE SIGNS', cost: 420, at: V(4.6, 12.0), text: 'Signs down the road: up to 10 travellers queue', unlock: () => (this.queueMax = 10) },
      { id: 'varnish', title: 'VARNISHED BOARDS', cost: 600, at: V(5.0, 2.4), text: 'Varnished boards: planks sell for 7 coins', unlock: () => (this.price = 7) },
      { id: 'saw4', title: 'STEAM SAW', cost: 900, at: V(-6.0, 2.4), text: 'A steam saw: logs fly through the blade', unlock: () => (this.sawEvery = 0.8) },
      { id: 'end', text: 'The camp is thriving. Keep the saw singing!' },
    ];
  }

  private get quest() {
    return this.quests[this.qi];
  }

  /** The price tiles of the current goal and the next one lie on the ground. */
  private refreshPads() {
    let shown = 0;
    for (let i = 0; i < this.quests.length; i++) {
      const q = this.quests[i];
      if (!q.cost) continue;
      if (!q.pad) q.pad = new BuyPad(q.id, q.title!, q.cost, q.at!, this.scene);
      const vis = !this.done.has(q.id) && i >= this.qi && this.qi >= 4 && shown < 2;
      q.pad.group.visible = vis;
      if (vis) shown++;
    }
  }

  private complete(q: Quest, instant = false) {
    if (this.done.has(q.id)) return;
    this.done.add(q.id);
    q.unlock?.(instant);
    if (q.pad) q.pad.group.visible = false;
    const next = this.quests.findIndex((x) => !this.done.has(x.id));
    this.qi = next < 0 ? this.quests.length - 1 : next;
    if (!instant) {
      this.fort.sfx.build();
      if (q.title) this.fort.hud.showBanner(q.title, q.text, 2.6);
      this.save();
    }
    this.refreshPads();
  }

  private hire(job: 'jack' | 'porter', instant: boolean) {
    const rig = buildWorker(job === 'jack' ? WOODCUTTER : HELPER);
    rig.carryMoves = true;
    rig.workMove = 'chop';
    if (job === 'jack') this.giveAxe(rig);
    const home = job === 'jack' ? V(-6 - this.workers.length * 1.2, 6.2) : V(1.5, 6.5);
    rig.root.position.copy(home);
    this.scene.add(rig.root);
    const w: Worker = {
      rig, pos: home, yaw: 0, st: { walk: 0 }, job, tree: null, phase: job === 'jack' ? 'go' : 'fetch', hitT: 0,
      carry: new Stack(rig.carry, job === 'jack' ? 6 : 10, (i, o) => o.set(0, 0.12 + i * (job === 'jack' ? 0.3 : 0.075), 0)),
    };
    this.workers.push(w);
    if (!instant) this.vfx.sparks(home.clone().setY(1.2), 12, 3, 0x7ad36b);
  }

  private openGrove(k: number, instant: boolean) {
    this.open[k] = true;
    const rope = this.ropes[k - 1];
    rope.visible = false;
    if (k === 1) this.bounds.x1 = 30.5;
    if (k === 2) this.bounds.x0 = -30.5;
    if (!instant) this.vfx.dust(V(k === 1 ? 14 : -14, -8, 0.5), 14, 1.4);
  }

  /* ---------------------------------------------------------------- frame */

  start() {
    this.running = true;
    this.fort.sfx.unlock();
    this.camTarget.copy(this.pos);
    if (this.qi === 0) {
      this.fort.hud.showBanner('TIMBER CAMP', 'Fell the pines, saw the logs, sell the planks', 2.8);
      setTimeout(
        () =>
          this.fort.hud.showStory(
            'Timber Camp',
            'The Clearing',
            'The road out of the valley runs through the old pine forest. Everyone heading for the coast needs timber: for carts, for roofs, for barricades. You have an axe, a saw shed and a stall by the road. Fell the pines, saw them into planks and sell them to the travellers.',
          ),
        3000,
      );
    }
  }

  update(dt: number) {
    this.time += dt;
    if (this.running) {
      this.movePlayer(dt);
      this.chop(dt);
      this.interact(dt);
    }
    this.updateTrees(dt);
    this.updateSaw(dt);
    this.updateStall(dt);
    this.updateWorkers(dt);
    this.updateFlyers(dt);
    const q = this.quest;
    if (q.done?.() && !q.cost && q.id !== 'end') this.complete(q);
    this.vfx.update(dt, this.time, this.camera, this.camTarget);
    this.updateCamera(dt);
    this.updateHud(dt);
  }

  render() {
    this.fort.renderer.toneMappingExposure = 1.05;
    this.fort.renderer.render(this.scene, this.camera);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private camOffset() {
    return this.camera.aspect < 0.9 ? V(4.2, 14.5, 19) : V(6.5, 14, 18);
  }

  private movePlayer(dt: number) {
    const mv = this.fort.input.move;
    const off = this.camOffset();
    const fl = Math.hypot(off.x, off.z);
    const f = { x: -off.x / fl, z: -off.z / fl };
    const r = { x: -f.z, z: f.x };
    const speed = 6.2;
    this.vel.x = damp(this.vel.x, (r.x * mv.x + f.x * mv.y) * speed, 16, dt);
    this.vel.z = damp(this.vel.z, (r.z * mv.x + f.z * mv.y) * speed, 16, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.collide(this.pos);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.3) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 14, dt);
    animateRig(this.rig, this.st, sp, speed, this.carry.count > 0, dt);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  /** keep people inside the open ground and out of trunks, the shed and the stall */
  private collide(p: THREE.Vector3) {
    const b = this.bounds;
    p.x = clamp(p.x, b.x0, b.x1);
    p.z = clamp(p.z, b.z0, b.z1);
    // a closed grove's rope line
    if (!this.open[1]) p.x = Math.min(p.x, 13.6);
    if (!this.open[2]) p.x = Math.max(p.x, -13.6);
    for (const t of this.trees) {
      if (t.state !== 'stand' && t.state !== 'grow') continue;
      const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz), rr = 0.45 * t.size;
      if (d < rr && d > 1e-4) {
        p.x = t.x + (dx / d) * rr;
        p.z = t.z + (dz / d) * rr;
      }
    }
    // the saw bench and the stall counter are boxes
    const box = (cx: number, cz: number, hx: number, hz: number) => {
      const dx = p.x - cx, dz = p.z - cz;
      if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
        if (hx - Math.abs(dx) < hz - Math.abs(dz)) p.x = cx + Math.sign(dx || 1) * hx;
        else p.z = cz + Math.sign(dz || 1) * hz;
      }
    };
    box(-1, 3, 2.9, 0.75);
    box(this.stallPos.x, this.stallPos.z, 0.95, 1.6);
  }

  /* ---------------------------------------------------------------- trees */

  private treePos(t: Tree) {
    return V(t.x, t.z);
  }

  private nearestTree(from: THREE.Vector3, free = false) {
    let best: Tree | null = null, bd = 1e9;
    for (const t of this.trees) {
      if (t.state !== 'stand' || !this.open[t.grove] || (free && t.claimed)) continue;
      const d = Math.hypot(t.x - from.x, t.z - from.z);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best ? { tree: best, pos: this.treePos(best), d: bd } : null;
  }

  /** Swing at the pine you are standing at. */
  private chop(dt: number) {
    const n = this.nearestTree(this.pos);
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.8;
    const at = n && n.d < 1.25 + 0.3 * n.tree.size && !moving && this.carry.room > 0 ? n.tree : null;
    this.rig.work = at ? 1.25 : 0;
    if (!at) {
      this.hitT = 0;
      return;
    }
    this.yaw = dampAngle(this.yaw, Math.atan2(at.x - this.pos.x, at.z - this.pos.z), 10, dt);
    this.hitT += dt;
    if (this.hitT >= 0.8) {
      this.hitT -= 0.8;
      this.hit(at, this.axePower, this.pos);
    }
  }

  private hit(t: Tree, power: number, from: THREE.Vector3) {
    if (t.state !== 'stand') return;
    t.hp -= power;
    t.shake = 1;
    this.fort.sfx.chip();
    const p = V(t.x + (from.x - t.x) * 0.15, t.z + (from.z - t.z) * 0.15, 0.9);
    this.vfx.dust(p, 2, 0.35);
    this.vfx.sparks(p, 6, 2.2, 0xd8b27a);
    if (t.hp <= 0) {
      t.state = 'fall';
      t.t = 0;
      // it falls away from whoever cut it
      t.dir = Math.atan2(t.x - from.x, t.z - from.z);
      this.fort.sfx.creak();
    }
  }

  private updateTrees(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), axis = new THREE.Vector3();
    let changed = false;
    this.trees.forEach((t, i) => {
      let fall = 0, k = t.size, leaf = 1, stump = false;
      if (t.state === 'fall') {
        t.t += dt;
        const u = Math.min(1, t.t / 1.3);
        fall = u * u * (Math.PI / 2) * 0.98;
        if (u >= 1) {
          this.landed(t);
          t.state = 'stump';
          t.t = 0;
        }
      } else if (t.state === 'stump') {
        t.t += dt;
        stump = true;
        if (t.t > 40) {
          t.state = 'grow';
          t.t = 0;
        }
      } else if (t.state === 'grow') {
        t.t += dt;
        const u = Math.min(1, t.t / 25);
        k = t.size * (0.12 + 0.88 * u);
        if (u >= 1) {
          t.state = 'stand';
          t.hp = 4;
          t.claimed = false;
        }
      }
      t.shake = Math.max(0, t.shake - dt * 4);
      if (t.state === 'stand' && t.shake <= 0 && fall === 0) {
        if (!(t as Tree & { set?: boolean }).set) (t as Tree & { set?: boolean }).set = true;
        else return;
      }
      changed = true;
      (t as Tree & { set?: boolean }).set = t.state === 'stand' && t.shake <= 0;
      const wob = Math.sin(this.time * 40) * 0.03 * t.shake;
      axis.set(Math.cos(t.dir), 0, -Math.sin(t.dir));
      q.setFromAxisAngle(axis, fall + wob);
      q.multiply(new THREE.Quaternion().setFromEuler(e.set(0, i * 2.1, 0)));
      sc.set(k, stump ? 0.09 : k, k);
      m.compose(V(t.x, t.z), q, sc);
      this.trunks.setMatrixAt(i, m);
      if (stump || leaf === 0) sc.set(0, 0, 0);
      else sc.set(k, k, k);
      m.compose(V(t.x, t.z), q, sc);
      this.leaves.setMatrixAt(i, m);
    });
    if (changed) {
      this.trunks.instanceMatrix.needsUpdate = true;
      this.leaves.instanceMatrix.needsUpdate = true;
    }
  }

  /** The pine hits the ground: a thump, dust, and logs lying where the trunk fell. */
  private landed(t: Tree) {
    const dx = Math.sin(t.dir), dz = Math.cos(t.dir);
    this.fort.sfx.thud();
    this.vfx.dust(V(t.x + dx * 2.5 * t.size, t.z + dz * 2.5 * t.size, 0.3), 14, 1.6);
    const n = 3 + Math.round(t.size);
    for (let i = 0; i < n; i++) {
      const d = 0.8 + i * 0.95 * t.size;
      const m = itemMesh('log');
      const pos = V(t.x + dx * d + rand(-0.2, 0.2), t.z + dz * d + rand(-0.2, 0.2), 0.16);
      m.position.copy(pos);
      m.rotation.y = t.dir + Math.PI / 2 + rand(-0.3, 0.3);
      this.scene.add(m);
      this.loose.push({ m, pos });
    }
    // the stump spot is free for lumberjacks again once it regrows
  }

  /* ---------------------------------------------------------------- carrying */

  private hop(m: THREE.Mesh, st: Stack, k: Kind, dur = 0.25, h = 0.9) {
    const from = new THREE.Vector3();
    m.getWorldPosition(from);
    this.scene.attach(m);
    const e = st.reserve(k, m);
    const idx = st.items.length - 1;
    this.flyers.push({
      m, from, to: () => st.slotWorld(Math.min(idx, st.items.length - 1), new THREE.Vector3()), t: 0, dur, h,
      done: () => st.land(e),
    });
  }

  private interact(dt: number) {
    this.xferT += dt;
    if (this.xferT < 0.06) return;
    this.xferT = 0;
    const p = this.pos, c = this.carry;
    // logs on the ground jump into your arms
    if (c.room > 0 && (c.top === null || c.top === 'log')) {
      const i = this.loose.findIndex((l) => near(p, l.pos, 1.7));
      if (i >= 0) {
        const l = this.loose.splice(i, 1)[0];
        this.hop(l.m, c, 'log');
        this.stats.logs++;
        this.fort.sfx.pick(c.count);
      }
    }
    // logs onto the saw's pile
    if (near(p, this.sawInPos) && this.sawIn.room > 0) {
      const e = c.pop((k) => k === 'log');
      if (e) {
        this.hop(e.m, this.sawIn, 'log');
        this.stats.sawn++;
        this.fort.sfx.drop(c.count);
      }
    }
    // planks off the saw
    if (near(p, this.sawOutPos) && c.room > 0 && (c.top === null || c.top === 'plank')) {
      const e = this.sawOut.pop();
      if (e) {
        this.hop(e.m, c, 'plank', 0.2, 0.7);
        this.fort.sfx.pick(c.count);
      }
    }
    // planks onto the stall
    if (near(p, this.stallPadPos) && this.stock.room > 0) {
      const e = c.pop((k) => k === 'plank');
      if (e) {
        this.hop(e.m, this.stock, 'plank', 0.25, 0.8);
        this.stats.stocked++;
        this.fort.sfx.drop(c.count);
      }
    }
    // pay at price tiles
    for (const q of this.quests) {
      const bp = q.pad;
      if (!bp || !bp.group.visible || this.done.has(q.id) || !near(p, bp.pos, 1.0) || this.wallet < 1) continue;
      const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 25)));
      this.wallet -= chunk;
      bp.paid += chunk;
      bp.draw();
      this.fort.sfx.pay();
      if (bp.left <= 0) this.complete(q);
    }
  }

  /* ---------------------------------------------------------------- the saw */

  private updateSaw(dt: number) {
    const sawing = !!this.sawLog || this.sawIn.count > 0;
    this.blade.rotation.z -= dt * (sawing ? 24 : 4);
    if (this.sawLog) {
      // the log rides along the bench through the blade
      this.sawT += dt;
      const u = Math.min(1, this.sawT / (this.sawEvery * 0.8));
      this.sawLog.position.set(-3.4 + u * 4.6, 1.1, 3);
      if (Math.random() < dt * 30) this.vfx.dust(V(-1 + rand(-0.1, 0.3), 3 + rand(-0.3, 0.3), 1.0), 1, 0.25);
      if (u >= 1) {
        this.sawLog.removeFromParent();
        this.sawLog = null;
        for (let i = 0; i < this.perLog; i++) {
          if (this.sawOut.room <= 0) break;
          const m = itemMesh('plank');
          m.position.set(1.4, 1.1, 3);
          this.scene.add(m);
          this.hop(m, this.sawOut, 'plank', 0.3, 0.6);
        }
        this.sawT = 0;
      }
      return;
    }
    this.sawT += dt;
    if (this.sawT >= this.sawEvery * 0.2 && this.sawOut.room >= this.perLog) {
      const e = this.sawIn.pop();
      if (e) {
        this.scene.attach(e.m);
        e.m.rotation.set(0, 0, 0);
        this.sawLog = e.m;
        this.sawT = 0;
      }
    }
  }

  /* ---------------------------------------------------------------- the stall */

  private queueSpot(i: number) {
    return V(this.stallPos.x + 2.0 + i * 1.15, this.stallPos.z + 0.6);
  }

  private updateStall(dt: number) {
    const waiting = this.customers.filter((c) => !c.leaving);
    this.spawnT -= dt;
    if (this.spawnT <= 0 && waiting.length < this.queueMax) {
      this.spawnT = rand(3.5, 7) * (this.queueMax > 7 ? 0.45 : this.queueMax > 4 ? 0.7 : 1);
      const rig = buildWorker(HELPER);
      rig.carryMoves = true;
      this.dressTraveller(rig);
      const pos = V(46, 8.2);
      rig.root.position.copy(pos);
      this.scene.add(rig.root);
      this.customers.push({
        rig, pos, yaw: -Math.PI / 2, st: { walk: 0 }, want: 2 + Math.floor(Math.random() * 4), got: 0, leaving: false, takeT: 0,
        carry: new Stack(rig.carry, 10, (i, o) => o.set(0, 0.12 + i * 0.075, 0)),
      });
    }
    let qi = 0;
    for (const c of [...this.customers]) {
      let to: THREE.Vector3;
      if (c.leaving) to = V(48, 8.2);
      else {
        to = this.queueSpot(qi);
        // the one at the front buys once the stall has enough planks
        if (qi === 0 && near(c.pos, to, 0.4)) {
          c.yaw = dampAngle(c.yaw, -Math.PI / 2, 8, dt);
          c.takeT += dt;
          if (c.takeT > 0.18 && c.got < c.want && this.stock.count > 0 && (this.stock.count >= c.want - c.got || c.got > 0)) {
            c.takeT = 0;
            const e = this.stock.pop();
            if (e) {
              this.hop(e.m, c.carry, 'plank', 0.25, 0.6);
              c.got++;
            }
          }
          if (c.got >= c.want) {
            c.leaving = true;
            this.pay(c);
          }
        }
        qi++;
      }
      const d = to.clone().sub(c.pos).setY(0);
      const len = d.length();
      let sp = 0;
      if (len > 0.08) {
        sp = Math.min(2.2, len * 2.5);
        d.multiplyScalar(Math.min(1, (sp * dt) / len));
        c.pos.add(d);
        c.yaw = dampAngle(c.yaw, Math.atan2(d.x, d.z), 10, dt);
      }
      animateRig(c.rig, c.st, sp, 2.2, c.carry.count > 0, dt);
      c.rig.root.position.copy(c.pos);
      c.rig.root.rotation.y = c.yaw;
      if (c.leaving && c.pos.x > 47) {
        this.scene.remove(c.rig.root);
        this.customers.splice(this.customers.indexOf(c), 1);
      }
    }
  }

  /** Travellers look different from your crew: dyed clothes, a wide hat and a pack on the back. */
  private dressTraveller(rig: Rig) {
    const felt = mat([0x4a3a2a, 0x2e3440, 0x5a4632, 0x3a4a3a][Math.floor(Math.random() * 4)], 0.95);
    const canvasMat = mat([0x8a7a5a, 0x6a5a48, 0x5a6a5a][Math.floor(Math.random() * 3)], 0.95);
    rig.root.updateMatrixWorld(true);
    const head = rig.bone?.('Head'), spine = rig.bone?.('Spine2');
    const fix = (bone: THREE.Object3D, g: THREE.Object3D) => {
      // undo the bone's own scale so the gear is sized in metres
      const s = new THREE.Vector3();
      bone.getWorldScale(s);
      const r = new THREE.Vector3();
      rig.root.getWorldScale(r);
      g.scale.setScalar(r.x / s.x);
      bone.add(g);
      g.traverse((o) => (o.userData.gear = true));
    };
    if (head) {
      const hat = new THREE.Group();
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.02, 18), felt);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.13, 14), felt);
      crown.position.y = 0.07;
      hat.add(brim, crown);
      hat.position.y = 0.17 * (1 / Math.max(1e-6, head.getWorldScale(new THREE.Vector3()).y)) * rig.root.getWorldScale(new THREE.Vector3()).y;
      fix(head, hat);
    }
    if (spine) {
      const pack = new THREE.Group();
      const bag = new THREE.Mesh(rbox(0.32, 0.4, 0.18, 0.05), canvasMat);
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 10), felt);
      roll.rotation.z = Math.PI / 2;
      roll.position.y = 0.24;
      pack.add(bag, roll);
      pack.position.z = -0.17 * (1 / Math.max(1e-6, spine.getWorldScale(new THREE.Vector3()).z)) * rig.root.getWorldScale(new THREE.Vector3()).z;
      fix(spine, pack);
    }
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  /** The traveller pays: coins fly from them to you. */
  private pay(c: Customer) {
    const total = c.want * this.price;
    this.stats.sold += c.want;
    const n = Math.min(6, total);
    for (let i = 0; i < n; i++) {
      const m = itemMesh('coin');
      m.position.copy(c.pos).setY(1.4);
      this.scene.add(m);
      const share = i === n - 1 ? total - Math.floor(total / n) * (n - 1) : Math.floor(total / n);
      this.flyers.push({
        m, from: m.position.clone(), to: () => this.pos.clone().setY(1.3), t: -i * 0.07, dur: 0.55, h: 1.6,
        done: () => {
          m.removeFromParent();
          this.wallet += share;
          this.fort.sfx.coin();
        },
      });
    }
    this.save();
  }

  /* ---------------------------------------------------------------- workers */

  private walk(w: { pos: THREE.Vector3; yaw: number }, to: THREE.Vector3, speed: number, dt: number) {
    const d = to.clone().sub(w.pos).setY(0);
    const len = d.length();
    if (len < 0.12) return 0;
    d.multiplyScalar(Math.min(1, (speed * dt) / len));
    w.pos.add(d);
    w.yaw = dampAngle(w.yaw, Math.atan2(d.x, d.z), 10, dt);
    this.collide(w.pos);
    return speed;
  }

  private updateWorkers(dt: number) {
    for (const w of this.workers) {
      let sp = 0;
      w.rig.work = 0;
      if (w.job === 'jack') {
        if (w.phase === 'go') {
          if (!w.tree || w.tree.state !== 'stand') {
            if (w.tree) w.tree.claimed = false;
            const n = this.nearestTree(w.pos, true);
            w.tree = n?.tree ?? null;
            if (w.tree) w.tree.claimed = true;
          }
          if (w.tree) {
            const t = w.tree, a = Math.atan2(w.pos.x - t.x, w.pos.z - t.z);
            const spot = V(t.x + Math.sin(a) * 1.1, t.z + Math.cos(a) * 1.1);
            sp = this.walk(w, spot, 3.2, dt);
            if (!sp) w.phase = 'chop';
          }
        } else if (w.phase === 'chop') {
          const t = w.tree;
          if (!t) w.phase = 'go';
          else if (t.state === 'stand') {
            w.rig.work = 1.1;
            w.yaw = dampAngle(w.yaw, Math.atan2(t.x - w.pos.x, t.z - w.pos.z), 10, dt);
            w.hitT += dt;
            if (w.hitT > 0.9) {
              w.hitT = 0;
              this.hit(t, 1, w.pos);
            }
          } else if (t.state === 'stump') {
            t.claimed = false;
            w.tree = null;
            w.phase = 'collect';
          }
        } else if (w.phase === 'collect') {
          // pick up the logs lying nearest, then carry them in
          let best = -1, bd = 1e9;
          this.loose.forEach((l, i) => {
            const d = l.pos.distanceTo(w.pos);
            if (d < bd) {
              bd = d;
              best = i;
            }
          });
          if (best < 0 || w.carry.room <= 0 || bd > 9) w.phase = w.carry.count ? 'deliver' : 'go';
          else {
            const l = this.loose[best];
            sp = this.walk(w, l.pos, 3.2, dt);
            if (near(w.pos, l.pos, 1.2)) {
              this.loose.splice(best, 1);
              this.hop(l.m, w.carry, 'log');
            }
          }
        } else if (w.phase === 'deliver') {
          sp = this.walk(w, this.sawInPos, 3.2, dt);
          if (near(w.pos, this.sawInPos, 0.9)) {
            const e = this.sawIn.room > 0 ? w.carry.pop() : null;
            if (e) this.hop(e.m, this.sawIn, 'log');
            if (!w.carry.count) w.phase = 'go';
          }
        }
      } else {
        // the porter: saw to stall and back
        if (w.phase === 'fetch') {
          sp = this.walk(w, this.sawOutPos, 3.4, dt);
          if (near(w.pos, this.sawOutPos, 0.9)) {
            const e = w.carry.room > 0 ? this.sawOut.pop() : null;
            if (e) this.hop(e.m, w.carry, 'plank', 0.2, 0.6);
            else if (w.carry.count >= 4 || (w.carry.count && !this.sawIn.count && !this.sawLog)) w.phase = 'deliver';
          }
        } else {
          sp = this.walk(w, this.stallPadPos, 3.4, dt);
          if (near(w.pos, this.stallPadPos, 0.9)) {
            const e = this.stock.room > 0 ? w.carry.pop() : null;
            if (e) this.hop(e.m, this.stock, 'plank', 0.25, 0.8);
            if (!w.carry.count) w.phase = 'fetch';
          }
        }
      }
      animateRig(w.rig, w.st, sp, 3.4, w.carry.count > 0, dt);
      w.rig.root.position.copy(w.pos);
      w.rig.root.rotation.y = w.yaw;
    }
  }

  /* ---------------------------------------------------------------- flying items */

  private updateFlyers(dt: number) {
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt;
      if (f.t < 0) continue;
      const u = Math.min(1, f.t / f.dur);
      const to = f.to();
      f.m.position.lerpVectors(f.from, to, u);
      f.m.position.y += Math.sin(u * Math.PI) * f.h;
      if (u >= 1) {
        this.flyers.splice(i, 1);
        f.done();
      }
    }
  }

  /* ---------------------------------------------------------------- camera and panels */

  private updateCamera(dt: number) {
    const want = this.running ? this.pos : V(Math.sin(this.time * 0.15) * 4 - 2, -1);
    this.camTarget.x = damp(this.camTarget.x, want.x, 5, dt);
    this.camTarget.z = damp(this.camTarget.z, want.z - 1.5, 5, dt);
    this.camera.position.copy(this.camTarget).add(this.camOffset());
    this.camera.lookAt(this.camTarget);
    this.light.position.set(this.camTarget.x - 9, 20, this.camTarget.z + 8);
    this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
  }

  private goal(): THREE.Vector3 | null {
    const q = this.quest;
    if (q.cost && q.pad) return q.pad.pos;
    return q.target?.() ?? null;
  }

  private updateHud(dt: number) {
    const h = this.fort.hud;
    h.tick(dt);
    h.setCoins(this.wallet);
    const q = this.quest;
    let prog: number | null = null;
    if (q.cost && q.pad) prog = q.pad.paid / q.cost;
    if (q.id === 'cash') prog = Math.min(1, this.stats.sold / 12);
    h.setQuest(this.qi + 1, q.text, prog);
    const g = this.goal();
    const mk = this.marker;
    mk.arrow.visible = mk.ring.visible = !!g;
    if (g) {
      mk.arrow.position.set(g.x, 1.4 + Math.abs(Math.sin(this.time * 3.5)) * 0.45 + (q.id === 'chop' ? 4.5 : 0), g.z);
      mk.arrow.rotation.y = this.time * 1.5;
      mk.ring.position.set(g.x, 0.09, g.z);
      mk.ring.visible = Math.hypot(g.x - this.pos.x, g.z - this.pos.z) > 1.4;
      const p = g.clone().setY(1).project(this.camera);
      const off = p.z > 1 || Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.88;
      if (off) {
        let x = p.x, y = p.y;
        if (p.z > 1) {
          x = -x;
          y = -y;
        }
        const k = Math.max(Math.abs(x) / 0.85, Math.abs(y) / 0.78);
        x /= k;
        y /= k;
        h.setEdge(((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight, Math.atan2(-y, x), true);
      } else h.setEdge(0, 0, 0, false);
    } else h.setEdge(0, 0, 0, false);
  }

  /* ---------------------------------------------------------------- save */

  save() {
    try {
      localStorage.setItem(SAVE, JSON.stringify({ v: 1, t: Date.now(), done: [...this.done], wallet: Math.floor(this.wallet), sold: this.stats.sold }));
    } catch {
      /* no storage: progress lasts this visit */
    }
  }

  private load() {
    let s: { done?: string[]; wallet?: number; sold?: number } | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s) return;
    const done = new Set(s.done ?? []);
    for (const q of this.quests) if (done.has(q.id)) this.complete(q, true);
    this.wallet = s.wallet ?? 0;
    this.stats.sold = s.sold ?? 0;
    if (done.has('chop')) this.stats.logs = 1;
    if (done.has('saw')) this.stats.sawn = 1;
    if (done.has('sell')) this.stats.stocked = 1;
  }

  static get hasSave() {
    try {
      return !!localStorage.getItem(SAVE);
    } catch {
      return false;
    }
  }

  static reset() {
    try {
      localStorage.removeItem(SAVE);
    } catch {
      /* nothing saved */
    }
  }
}
