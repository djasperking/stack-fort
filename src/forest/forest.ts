/**
 * Timber Camp: the second game. It starts as one person with an axe, a saw bench and a roadside stall,
 * and grows into a timber industry: up to 50 workers, 20 forklifts, 10 sawmills on conveyor belts,
 * a warehouse with truck docks and a furniture factory, fed by six groves of pines.
 *
 * Everything is bought on price tiles, and most tiles can be bought again (each time a little dearer),
 * so there is always something to save up for. Customers and trucks have patience: keep them waiting
 * and they leave angry, the camp pays for it, and fewer come.
 *
 * It borrows the fort's renderer, controls, sound and on-screen panels (only one game runs at a time)
 * and has its own scene, camera and save.
 */
import * as THREE from 'three';
import type { Game } from '../game/game';
import { Stack, itemMesh, type Kind } from '../game/items';
import { buildWorker, animateRig, PLAYER, WOODCUTTER, HELPER, type Rig } from '../game/characters';
import { BuyPad } from '../game/pads';
import { buildPad, buildGoalArrow } from '../game/models';
import { groundPlane } from '../game/world';
import { Vfx } from '../game/vfx';
import { mat, rbox, clamp, damp, lerp, dampAngle, rand, canvasTex, seeded } from '../game/util';
import {
  V, Tag, Belt, TRUCKS, buildTruck, buildForklift, buildBus, buildSawBench, cutPieces, buildWarehouse, buildFactory, bundleMesh,
  logPileSlots, pineParts, wood, signBoard, type BeltItem, type Cargo, type TruckType,
} from './models';

const SAVE = location.search.includes('debug') ? 'sf.forest.debug' : 'sf.forest';
const near = (a: THREE.Vector3, b: THREE.Vector3, r = 1.15) => Math.hypot(a.x - b.x, a.z - b.z) < r;

/* ------------------------------------------------------------------ the map */

/** six groves: the first is open from the start, the rest are bought */
const GROVES = [
  { x0: -12, x1: 12, z0: -22, z1: -6, n: 34 },
  { x0: 17.5, x1: 31, z0: -22, z1: 2, n: 24 },
  { x0: -32, x1: -15, z0: -22, z1: 2, n: 40 },
  { x0: -14, x1: 14, z0: -46, z1: -26, n: 40 },
  { x0: 16, x1: 40, z0: -46, z1: -26, n: 36 },
  { x0: -40, x1: -16, z0: -46, z1: -26, n: 48 },
  { x0: -48, x1: -36, z0: -46, z1: 10, n: 70 },
];
/** the timber works' sawmills stand in a row south of the log belt */
const MILL_X = (i: number) => -9 + 3.6 * i;
const MILL_Z = 23.2;
/** the warehouse's four truck docks, on its east side */
const DOCK_Z = (i: number) => 22 + 4 * i;
const LOG_DROP = V(-11.2, 1.2);
/** the five saw benches by the stall: the first runs along x, the others along z (logs in from the forest side) */
const SAW_SITES: { c: THREE.Vector3; axis: 'x' | 'z' }[] = [
  { c: V(-1, 3), axis: 'x' },
  { c: V(5.2, -1), axis: 'z' },
  { c: V(8.7, -1), axis: 'z' },
  { c: V(12.2, -1), axis: 'z' },
  { c: V(15.7, -1), axis: 'z' },
];
/** the market in the field east of the camp: fourteen more stalls, three to a row */
const MARKET = (j: number) => V(37 + 9 * (j % 3), 0 - 5 * Math.floor(j / 3));
const MAX_STALLS = 15;
/** the raised conveyor from the saws, snaking over every market stall's drop pad */
const CONVEYOR = [V(1.6, 3.7), V(34.4, 3.7), V(34.4, -21.6), V(43.4, -21.6), V(43.4, 2.4), V(52.4, 2.4), V(52.4, -21.6)];
const SPARE = V(-7.9, 3.4);
const STORE_OUT = V(31, 17.0);
const BUS_STOP = V(38, 13.4);
/** the roadside loading bay's lane */
const LANE_Z = 11.6;
/** fifty in the camp, plus a stall hand for each market stall */
const MAX_WORKERS = 64;

interface Tree {
  x: number;
  z: number;
  grove: number;
  size: number;
  hp: number;
  state: 'stand' | 'fall' | 'stump' | 'grow';
  t: number;
  dir: number;
  shake: number;
  claimed: boolean;
  set: boolean;
}

interface Loose {
  m: THREE.Mesh;
  pos: THREE.Vector3;
  claimed: boolean;
}

/* ------------------------------------------------------------------ people */

type Job = 'jack' | 'porter' | 'hauler' | 'clerk' | 'sawyer' | 'staff';
interface Worker {
  id: number;
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt: number };
  carry: Stack;
  job: Job;
  tree: Tree | null;
  phase: string;
  hitT: number;
  home: THREE.Vector3;
  face: number;
  /** still on the bus */
  riding: boolean;
  /** walking from the bus to their post */
  arriving: boolean;
  slot: number;
  /** why the worker is standing about, shown over their head after a moment */
  status: string;
  idleT: number;
  tag: Tag | null;
  /** the felled log this worker is fetching */
  loot: Loose | null;
  /** stepping round something in the way */
  detour: number;
  /** which saw a porter is fetching from */
  aim: number;
}

interface Saw {
  i: number;
  axis: 'x' | 'z';
  c: THREE.Vector3;
  inPos: THREE.Vector3;
  outPos: THREE.Vector3;
  in: Stack;
  out: Stack;
  blade: THREE.Object3D;
  log: THREE.Mesh;
  planks: THREE.Group;
  rollers: THREE.Mesh[];
  busy: boolean;
  t: number;
  /** planks a forklift or porter has booked */
  resv: number;
  node: number;
}

interface Stall {
  i: number;
  pos: THREE.Vector3;
  padPos: THREE.Vector3;
  stock: Stack;
  /** planks a forklift is bringing */
  incoming: number;
  node: number;
  spawnX: number;
  exitX: number;
  /** where the conveyor passes over its drop pad (-1: it does not) */
  beltS: number;
}

interface Customer {
  stall: Stall;
  /** reached the queue: patience only runs out once they are standing in it */
  queued: boolean;
  patience: number;
  max: number;
  tag: Tag;
  angry: boolean;
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt: number };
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

/* ------------------------------------------------------------------ machines and vehicles */

interface Mill {
  x: number;
  pickS: number;
  outS: number;
  blade: THREE.Object3D;
  rollers: THREE.Mesh[];
  log: THREE.Mesh;
  planks: THREE.Group;
  busy: boolean;
  t: number;
  pending: number;
  /** seconds since the mill last had a log */
  idle: number;
}

interface Dock {
  i: number;
  /** the roadside bay by the stall, rather than one of the warehouse's */
  road: boolean;
  on: boolean;
  truck: Truck | null;
  timer: number;
  pad: THREE.Group;
  padPos: THREE.Vector3;
  node: number;
  z: number;
}

interface Truck {
  g: THREE.Group;
  type: TruckType;
  want: number;
  len: number;
  bedX: number;
  bed: Stack;
  dock: Dock;
  state: 'in' | 'load' | 'out';
  path: { p: THREE.Vector3; rev: boolean }[];
  pos: THREE.Vector3;
  head: number;
  patience: number;
  max: number;
  tag: Tag;
  wheels: THREE.Object3D[];
  /** planks or crates a forklift is already bringing */
  reserved: number;
}

type Dest = { kind: 'stall'; stall: Stall } | { kind: 'factory' } | { kind: 'store' } | { kind: 'truck'; truck: Truck };
interface LiftJob {
  src: 'saw' | 'store' | 'pile';
  saw: number;
  srcNode: number;
  cargo: Cargo;
  n: number;
  taken: number;
  dst: Dest;
}
interface Lift {
  g: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  carriage: THREE.Group;
  wheels: THREE.Object3D[];
  load: Stack;
  node: number;
  path: number[];
  job: LiftJob | null;
  t: number;
  phase: 'idle' | 'toSrc' | 'loading' | 'toDst' | 'unloading';
}

interface Bus {
  g: THREE.Group;
  pos: THREE.Vector3;
  head: number;
  wheels: THREE.Object3D[];
  path: THREE.Vector3[];
  state: 'in' | 'drop' | 'out';
  riders: Worker[];
  t: number;
}

/** the forklifts' road map: stops and the links between them */
const NODES: { p: THREE.Vector3; face?: THREE.Vector3 }[] = [
  { p: V(2.6, 4.7), face: V(2.6, 3) }, // 0 the starter saw's plank pile
  { p: V(5.0, 8.9), face: V(5.0, 7.2) }, // 1 the stall
  { p: V(6.4, 10.8) }, // 2
  { p: V(12, 14.6) }, // 3
  { p: V(18, 14.4), face: V(18, LANE_Z) }, // 4 the roadside bay
  { p: V(24, 15.6) }, // 5
  { p: V(33, 17.6) }, // 6 warehouse north door
  { p: V(33, 22) }, // 7..10 aisles by the docks
  { p: V(33, 26) },
  { p: V(33, 30) },
  { p: V(33, 34) },
  { p: V(38.4, 22), face: V(42, 22) }, // 11..14 dock doors
  { p: V(38.4, 26), face: V(42, 26) },
  { p: V(38.4, 30), face: V(42, 30) },
  { p: V(38.4, 34), face: V(42, 34) },
  { p: V(24.4, 31) }, // 15 warehouse west door
  { p: V(3, 30.2), face: V(3, 31.8) }, // 16 factory intake
  { p: V(33, 39.5) }, // 17 forklift park
  { p: V(-11.2, 4.4), face: V(-11.2, 1.2) }, // 18 the timber works' log pile
];
const LINKS = [[0, 1], [0, 2], [1, 2], [2, 3], [3, 4], [3, 5], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [7, 11], [8, 12], [9, 13], [10, 14], [9, 15], [15, 16], [10, 17], [18, 2]];
const PARK = 17;
// 19..22: in front of the plank piles of saw benches 2-5
for (let i = 1; i < SAW_SITES.length; i++) {
  const x = SAW_SITES[i].c.x;
  NODES.push({ p: V(x, 4.4), face: V(x, 2.6) });
  LINKS.push([18 + i, i === 1 ? 0 : 17 + i]);
}
LINKS.push([19, 1]);
// 23: the market gate; 24..37: beside each market stall's drop pad
NODES.push({ p: V(34, 4.6) });
LINKS.push([23, 5], [23, 4]);
for (let j = 0; j < MAX_STALLS - 1; j++) {
  const m = MARKET(j);
  NODES.push({ p: V(m.x - 2.6, m.z - 1.9), face: V(m.x - 2.6, m.z) });
  if (j % 3) LINKS.push([24 + j, 23 + j]);
  if (j >= 3) LINKS.push([24 + j, 21 + j]);
}
LINKS.push([23, 24]);

/** next stop on the shortest way from each stop to each other stop */
const NEXT: number[][] = (() => {
  const n = NODES.length;
  const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)));
  const nx = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? j : -1)));
  for (const [a, b] of LINKS) {
    const l = NODES[a].p.distanceTo(NODES[b].p);
    d[a][b] = d[b][a] = l;
    nx[a][b] = b;
    nx[b][a] = a;
  }
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (d[i][k] + d[k][j] < d[i][j]) {
          d[i][j] = d[i][k] + d[k][j];
          nx[i][j] = nx[i][k];
        }
  return nx;
})();

/* ------------------------------------------------------------------ the shop */

interface Item {
  id: string;
  name: string;
  text: string;
  max: number;
  cost: (n: number) => number;
  at: (n: number) => THREE.Vector3;
  req: () => boolean;
  buy: (n: number, instant: boolean) => void;
  n: number;
  pad: BuyPad | null;
}

const TUTORIAL = [
  'Walk up to a pine to chop it down, then pick up the logs',
  'Carry the logs to the saw',
  'Take the planks from the saw to your stall',
  'Sell 12 planks. Keep the queue moving: people who wait too long leave angry',
];

/* ================================================================== the game */

export class Forest {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.5, 260);
  running = false;
  time = 0;
  wallet = 0;
  /** how happy customers are with the camp, 0..1: a happy camp draws bigger crowds and tips */
  sat = 0.7;
  private vfx: Vfx;
  private light: THREE.DirectionalLight;
  private camTarget = new THREE.Vector3();
  private frame = 0;

  // the player
  pos = V(0, 8);
  private vel = new THREE.Vector3();
  private yaw = Math.PI;
  private rig: Rig;
  private st = { walk: 0, amt: 0 };
  private carry: Stack;
  private axePower = 1;
  private chainsaw = false;
  private crewSaws = false;
  private hitT = 0;
  private xferT = 0;

  // forest
  private trees: Tree[] = [];
  private trunks: THREE.InstancedMesh;
  private leaves: THREE.InstancedMesh;
  private loose: Loose[] = [];
  private open = [true, false, false, false, false, false, false];
  private ropes: THREE.Group[] = [];

  // the saw benches by the stall
  private saws: Saw[] = [];
  /** logs waiting on the ground beside the first saw when every saw is full */
  private spare = 0;
  private spareMeshes: THREE.Mesh[] = [];
  private spareT = 0;
  private sawEvery = 2.2;
  private perLog = 2;

  // the stalls
  private stalls: Stall[] = [];
  private customers: Customer[] = [];
  private spawnT = 2;
  private queueMax = 8;
  private price = 3;
  private warnT = -99;

  // the timber works
  private yard = false;
  private yardFence: THREE.Group;
  private logPile = 0;
  private pileMeshes: THREE.Mesh[] = [];
  private dropPad: THREE.Group;
  private logBelt: Belt | null = null;
  private plankBelt: Belt | null = null;
  private goodsBelt: Belt | null = null;
  private marketBelt: Belt | null = null;
  private loadT = 0;
  private mills: Mill[] = [];
  private store = { planks: 0, goods: 0, cap: 200 };
  private resv = { plank: 0, good: 0, log: 0 };
  /** logs in the pile kept back for log trucks (not yet booked by a forklift) */
  private keep = 0;
  private keepFlip = false;
  /** haulers and sawyers with nothing to fetch, from the last frame */
  private freeHands = 0;
  private storeLevel = 0;
  private bundles: THREE.Object3D[] = [];
  private crates: THREE.Mesh[] = [];
  private storeTag: Tag | null = null;
  private storePad: THREE.Group;
  private factory = { on: false, level: 0, intake: null as Stack | null, incoming: 0 };
  private seats: THREE.Vector3[] = [];

  // vehicles
  private docks: Dock[] = [];
  private trucks: Truck[] = [];
  private lifts: Lift[] = [];
  private bus: Bus | null = null;

  // people
  private workers: Worker[] = [];
  private nextId = 0;
  private flyers: Flyer[] = [];
  private floats: { tag: Tag; t: number }[] = [];

  // goals
  private items: Item[];
  private tut = 0;
  private stats = { logs: 0, sawn: 0, stocked: 0, sold: 0 };
  private marker = buildGoalArrow();
  private bounds = { x0: -50, x1: 61, z0: -48, z1: 14.6 };
  private moodEl = document.getElementById('mood');
  private moodFill = document.getElementById('mood-fill');
  private moodN = document.getElementById('mood-n');
  private worksEl = document.getElementById('works');
  private worksKey = '';

  constructor(private fort: Game) {
    const s = this.scene;
    s.background = new THREE.Color(0x9fc9d8);
    s.fog = new THREE.Fog(0x9fc9d8, 50, 130);
    s.add(new THREE.HemisphereLight(0xeaf6ff, 0x6a7a45, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -24;
    sc.right = sc.top = 24;
    sc.near = 1;
    sc.far = 80;
    sun.shadow.bias = -0.0004;
    s.add(sun, sun.target);
    this.light = sun;
    this.vfx = new Vfx(s);
    // the saws show the cut: logs are clipped away at the blade and planks appear behind it
    fort.renderer.localClippingEnabled = true;

    this.buildGround();
    const { trunks, leaves } = this.buildTrees();
    this.trunks = trunks;
    this.leaves = leaves;
    this.buildBorder();
    this.buildRopes();

    // the first saw bench, a stack of offcuts beside it, and the spare log pile
    this.addSaw(0, true);
    for (let i = 0; i < 5; i++) {
      const b = itemMesh('plank');
      b.position.set(1.3, 0.14 + i * 0.07, 1.95);
      s.add(b);
    }
    for (let layer = 0, k = 0; layer < 5; layer++)
      for (let i = 0; i < 6 - layer; i++)
        for (const x of [-0.6, 0.6]) {
          const m = itemMesh('log');
          m.position.set(SPARE.x + x, 0.16 + layer * 0.28, SPARE.z + (i - (5 - layer) / 2) * 0.33);
          m.visible = false;
          m.userData.k = k++;
          s.add(m);
          this.spareMeshes.push(m);
        }
    // fill the pile from the bottom layer up
    this.spareMeshes.sort((a, b) => a.position.y - b.position.y || a.userData.k - b.userData.k);

    // the first stall, by the road
    this.addStall(-1, true);

    // the roadside bay and the warehouse docks (their trucks come once they are built)
    const roadPad = buildPad('in');
    roadPad.position.set(18, 0, 13.5);
    roadPad.visible = false;
    s.add(roadPad);
    this.docks.push({ i: 0, road: true, on: false, truck: null, timer: 8, pad: roadPad, padPos: V(18, 13.5), node: 4, z: LANE_Z });
    for (let i = 0; i < 4; i++) {
      const p = buildPad('in');
      const at = V(38.6, DOCK_Z(i) - 1.8);
      p.position.copy(at);
      p.visible = false;
      s.add(p);
      this.docks.push({ i: i + 1, road: false, on: false, truck: null, timer: 4 + i * 3, pad: p, padPos: at, node: 11 + i, z: DOCK_Z(i) });
    }

    // the timber works land, fenced off until it is bought
    this.yardFence = this.buildYardFence();
    this.dropPad = buildPad('in');
    this.dropPad.position.copy(LOG_DROP);
    this.dropPad.visible = false;
    s.add(this.dropPad);
    this.storePad = buildPad('out');
    this.storePad.position.copy(STORE_OUT);
    this.storePad.visible = false;
    s.add(this.storePad);

    // the player, with an axe
    this.rig = buildWorker(PLAYER);
    this.rig.carryMoves = true;
    this.rig.workMove = 'chop';
    this.giveAxe(this.rig);
    s.add(this.rig.root);
    this.carry = new Stack(this.rig.carry, 6, (i, o) =>
      this.carry?.items[0]?.k === 'plank' ? o.set(0, 0.12 + i * 0.075, 0) : o.set(((i % 3) - 1) * 0.32, 0.12 + Math.floor(i / 3) * 0.28, 0),
    );

    this.marker.arrow.renderOrder = 5;
    s.add(this.marker.arrow, this.marker.ring);
    this.items = this.makeItems();
    this.load();
    this.refreshPads();
    this.resize();
    addEventListener('resize', () => this.resize());
    if (location.search.includes('debug')) (window as unknown as { __forest: Forest }).__forest = this;
  }

  /* ---------------------------------------------------------------- building the place */

  private buildGround() {
    const s = this.scene;
    groundPlane(s, 'grass', 220, 190, 6, 0, 0, 0xc8d8a8);
    groundPlane(s, 'dirt', 24, 14, 1, 5.5, 0.01);
    // the main road the travellers and trucks come along, and the truck road down to the warehouse
    groundPlane(s, 'dirt', 58, 8.6, 37, 10.6, 0.012, 0xd8c8a8);
    // the market
    groundPlane(s, 'dirt', 30, 26, 46, -7.5, 0.011, 0xd8c8a8);
    groundPlane(s, 'dirt', 14, 28, 51, 28, 0.013, 0xd8c8a8);
    groundPlane(s, 'sand', 10, 4.5, -1, 3, 0.015, 0xe8d2a0);
    // the timber works yard
    groundPlane(s, 'gravel', 58, 31, 13, 31, 0.009, 0xc8c4b8);
  }

  private buildTrees() {
    const r = seeded(31);
    GROVES.forEach((g, gi) => {
      let tries = 0, n = 0;
      while (n < g.n && tries++ < 3000) {
        const x = g.x0 + r() * (g.x1 - g.x0), z = g.z0 + r() * (g.z1 - g.z0);
        if (this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
        this.trees.push({ x, z, grove: gi, size: 0.8 + r() * 0.45, hp: 4, state: 'stand', t: 0, dir: 0, shake: 0, claimed: false, set: false });
        n++;
      }
    });
    const P = pineParts();
    const tm = new THREE.InstancedMesh(P.trunk, P.bark, this.trees.length);
    const lm = new THREE.InstancedMesh(P.leaves, P.needles, this.trees.length);
    tm.castShadow = lm.castShadow = true;
    tm.receiveShadow = lm.receiveShadow = true;
    const c = new THREE.Color();
    this.trees.forEach((_, i) => lm.setColorAt(i, c.setHSL(0.27 + (r() - 0.5) * 0.05, 0.35 + r() * 0.2, 0.42 + r() * 0.16)));
    this.scene.add(tm, lm);
    return { trunks: tm, leaves: lm };
  }

  /** Thick forest all round the edge, never cut: it closes the world in. */
  private buildBorder() {
    const r = seeded(97);
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 9000 && spots.length < 620; i++) {
      const x = -92 + r() * 196, z = -76 + r() * 146;
      const inside = x > -53 && x < 62 && z > -50 && z < 50;
      const road = z > 5.5 && z < 15 && x > 8;
      if (inside || road) continue;
      if (spots.some(([a, b]) => Math.abs(a - x) < 2.6 && Math.hypot(a - x, b - z) < 2.6)) continue;
      spots.push([x, z, 0.9 + r() * 0.6]);
    }
    const P = pineParts();
    const tm = new THREE.InstancedMesh(P.trunk, P.bark, spots.length);
    const lm = new THREE.InstancedMesh(P.leaves, P.needles, spots.length);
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

  /** Rope fences round each grove that is still for sale. */
  private buildRopes() {
    const post = mat(0x6e4626, 0.9), rope = mat(0xc9b07a, 0.95);
    GROVES.forEach((gr, gi) => {
      const g = new THREE.Group();
      if (gi > 0) {
        const x0 = gr.x0 - 1.2, x1 = gr.x1 + 1.2, z0 = gr.z0 - 1.2, z1 = gr.z1 + 1.2;
        const side = (ax: number, az: number, bx: number, bz: number) => {
          const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 3));
          for (let i = 0; i <= n; i++) {
            const p = new THREE.Mesh(rbox(0.14, 1.1, 0.14, 0.03), post);
            p.position.set(ax + ((bx - ax) * i) / n, 0.55, az + ((bz - az) * i) / n);
            p.castShadow = true;
            g.add(p);
          }
          for (const y of [0.55, 0.95]) {
            const r = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, l, 5), rope);
            r.position.set((ax + bx) / 2, y, (az + bz) / 2);
            if (az === bz) r.rotation.set(0, 0, Math.PI / 2);
            else r.rotation.set(Math.PI / 2, 0, 0);
            g.add(r);
          }
        };
        side(x0, z0, x1, z0);
        side(x0, z1, x1, z1);
        side(x0, z0, x0, z1);
        side(x1, z0, x1, z1);
      }
      this.scene.add(g);
      this.ropes.push(g);
    });
  }

  /** The timber works land: a wire fence and a FOR SALE board until it is bought. */
  private buildYardFence() {
    const g = new THREE.Group();
    const post = mat(0x5a6068, 0.5, 0.3), wire = mat(0x9aa0a8, 0.5, 0.3);
    for (let x = -16; x <= 42; x += 3) {
      const p = new THREE.Mesh(rbox(0.1, 1.6, 0.1, 0.02), post);
      p.position.set(x, 0.8, 16.2);
      g.add(p);
    }
    for (const y of [0.5, 1.0, 1.5]) {
      const w = new THREE.Mesh(rbox(58, 0.03, 0.03, 0.01), wire);
      w.position.set(13, y, 16.2);
      g.add(w);
    }
    const sign = signBoard('TIMBER WORKS LAND · FOR SALE', 6, 0.7);
    sign.position.set(0, 1.9, 16.3);
    g.add(sign);
    this.scene.add(g);
    return g;
  }

  /** A roadside stall: a counter, a striped awning and a sign. */
  private buildStall(at: THREE.Vector3) {
    const g = new THREE.Group();
    const post = mat(0x6e4626, 0.85);
    const counter = new THREE.Mesh(rbox(1.2, 0.95, 2.6, 0.03), wood());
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
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.0), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.9, side: THREE.DoubleSide }));
    awning.rotation.set(-Math.PI / 2, 0.28, Math.PI / 2);
    awning.position.set(0.15, 2.55, 0);
    awning.castShadow = true;
    g.add(awning);
    const sg = signBoard('TIMBER FOR SALE', 2.2, 0.55);
    sg.position.set(0.66, 1.9, 0);
    sg.rotation.y = Math.PI / 2;
    g.add(sg);
    g.position.copy(at);
    this.scene.add(g);
  }

  private giveAxe(rig: Rig) {
    (rig.root.userData.tool as THREE.Object3D | undefined)?.removeFromParent();
    const axe = new THREE.Group();
    axe.position.set(0, rig.handY, 0);
    rig.elbowR.add(axe);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.75, 8), mat(0x8a5a32, 0.8));
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.28;
    const blade = new THREE.Mesh(rbox(0.035, 0.2, 0.17, 0.012), mat(0x8e959e, 0.3, 0.8));
    blade.position.set(0, -0.07, 0.6);
    axe.add(handle, blade);
    rig.root.userData.tool = axe;
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  private giveChainsaw(rig: Rig) {
    (rig.root.userData.tool as THREE.Object3D | undefined)?.removeFromParent();
    const s = new THREE.Group();
    s.position.set(0, rig.handY, 0);
    rig.elbowR.add(s);
    const body = new THREE.Mesh(rbox(0.13, 0.17, 0.3, 0.03), mat(0xe8641c, 0.5, 0.1));
    body.position.z = 0.08;
    const grip = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 6, 14, Math.PI), mat(0x222222, 0.7));
    grip.position.set(0, 0.09, 0.08);
    grip.rotation.y = Math.PI / 2;
    const bar = new THREE.Mesh(rbox(0.035, 0.07, 0.55, 0.012), mat(0xb8bec6, 0.3, 0.8));
    bar.position.set(0, -0.02, 0.48);
    const chain = new THREE.Mesh(rbox(0.028, 0.095, 0.58, 0.02), mat(0x2a2a2a, 0.6, 0.6));
    chain.position.copy(bar.position);
    s.add(body, grip, chain, bar);
    rig.root.userData.tool = s;
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  /* ---------------------------------------------------------------- the shop */

  private lvl(id: string) {
    return this.items?.find((i) => i.id === id)?.n ?? 0;
  }

  private makeItems(): Item[] {
    const tut = () => this.tut >= 4;
    const has = (id: string) => this.lvl(id) > 0;
    const one = (id: string, name: string, cost: number, at: THREE.Vector3, text: string, req: () => boolean, buy: (n: number, i: boolean) => void): Item => ({
      id, name, text, max: 1, cost: () => cost, at: () => at, req, buy, n: 0, pad: null,
    });
    const many = (id: string, name: string, max: number, base: number, grow: number, at: (n: number) => THREE.Vector3, text: string, req: () => boolean, buy: (n: number, i: boolean) => void): Item => ({
      id, name, text, max, cost: (n) => Math.round((base * Math.pow(grow, n)) / 5) * 5, at, req, buy, n: 0, pad: null,
    });
    return [
      one('axe', 'STEEL AXE', 25, V(-3.4, 7.4), 'Pines fall in half the swings', tut, () => (this.axePower = 2)),
      one('pack', 'BIG PACK', 40, V(-1.0, 7.4), 'Carry twice as much', tut, () => (this.carry.cap = 12)),
      many('jack', 'LUMBERJACK', 10, 70, 1.42, () => V(-6.4, 6.4), 'Fells pines and brings the logs in', tut, (n, i) => this.hire('jack', i, n)),
      one('grove2', 'EAST GROVE', 220, V(19, 4.8), 'More pines, and flatbed trucks start coming', () => has('jack'), (_, i) => this.openGrove(1, i)),
      one('bay', 'LOADING BAY', 110, V(12.5, 12.8), 'Trucks back in by the stall to buy planks by the load', () => has('jack'), () => (this.docks[0].on = true)),
      one('chainsaw', 'CHAINSAW', 150, V(-3.4, 10.0), 'Pines come down in seconds', () => has('axe'), () => {
        this.chainsaw = true;
        this.giveChainsaw(this.rig);
      }),
      many('bench', 'SAW BENCH', 4, 260, 1.55, (n) => SAW_SITES[n + 1].c, 'Another saw by the stall: more logs become planks', () => has('jack'), (n, i) => this.addSaw(n + 1, i)),
      many('stall', 'MARKET STALL', MAX_STALLS - 1, 380, 1.32, (n) => MARKET(n), 'Another stall in the market, with a stall hand to stock it: more customers', () => has('queue'), (n, i) => this.addStall(n, i)),
      one('conveyor', 'MARKET CONVEYOR', 600, V(27, 4.8), 'A raised belt carries planks from every saw to the market stalls', () => this.lvl('stall') > 0, (_, i) => this.buildConveyor(i)),
      one('saw2', 'FAST SAWS', 160, V(1.5, 6.2), 'Faster blades on every saw', () => has('jack'), () => (this.sawEvery = 1.3)),
      one('queue', 'BIGGER STALL', 140, V(4.6, 10.2), 'Crowds of 12. Serve them fast or they leave angry', tut, () => (this.queueMax = 12)),
      one('porter', 'PORTER', 180, V(1.8, 9.6), 'Carries planks from the saw to the stall', () => has('saw2'), (n, i) => this.hire('porter', i, n)),
      many('forklift', 'FORKLIFT', 20, 300, 1.22, (n) => (n === 0 ? V(8.8, 12.8) : V(35.5, 41.5)), 'Moves planks and crates to trucks, the stall and the factory', () => (this.lvl('forklift') === 0 ? has('bay') : this.yard), (n, i) => this.buyLift(n, i)),
      one('price', 'FINE PLANKS', 300, V(5.0, 4.4), 'Planks sell for 5 coins', () => has('porter'), () => (this.price = Math.max(this.price, 5))),
      one('pack2', 'LOG SLING', 260, V(-1.0, 9.8), 'Carry 20 at once', () => has('pack') && has('chainsaw'), () => (this.carry.cap = 20)),
      one('grove3', 'WEST GROVE', 400, V(-12, -3), 'Another grove of pines', () => has('grove2'), (_, i) => this.openGrove(2, i)),
      many('hauler', 'LOG HAULER', 10, 90, 1.38, () => V(-8.8, 3.6), 'Gathers felled logs and carries them to the saws', () => this.lvl('jack') >= 2, (n, i) => this.hire('hauler', i, n)),
      many('clerk', 'STALL CLERK', 5, 120, 1.5, () => V(9.8, 4.4), 'Serves the queue faster; people wait longer', () => has('queue'), (n, i) => this.hire('clerk', i, n)),
      one('crewsaws', 'CREW CHAINSAWS', 450, V(-6.4, 9.6), 'Chainsaws for every lumberjack', () => this.lvl('jack') >= 3, () => {
        this.crewSaws = true;
        for (const w of this.workers) if (w.job === 'jack') this.giveChainsaw(w.rig);
      }),
      one('yard', 'TIMBER WORKS', 900, V(0, 14), 'A log conveyor, a sawmill, a warehouse and a truck dock', () => has('forklift') && this.lvl('jack') >= 2, (_, i) => this.buildYard(i)),
      many('mill', 'SAWMILL', 8, 500, 1.5, (n) => V(MILL_X(n + 1) + 1.6, 26.6), 'Another sawmill on the log conveyor, with its sawyer', () => this.yard, (n, i) => this.addMill(n + 1, i)),
      many('store', 'BIGGER WAREHOUSE', 6, 600, 1.6, () => V(24, 22.4), 'Room for 200 more planks and crates', () => this.yard, () => {
        this.storeLevel++;
        this.store.cap = 200 + 200 * this.storeLevel;
      }),
      many('dock', 'TRUCK DOCK', 3, 700, 1.8, (n) => V(45, DOCK_Z(n + 1)), 'Another dock: more trucks, and timber semis come', () => this.yard, (n) => (this.docks[n + 2].on = true)),
      one('saw3', 'TWIN BLADES', 500, V(-3.6, 12.4), 'Three planks from every log', () => this.yard, () => (this.perLog = 3)),
      one('queue2', 'ROADSIDE SIGNS', 600, V(4.6, 12.4), 'Crowds of up to 16', () => has('queue') && has('clerk'), () => (this.queueMax = 16)),
      one('varnish', 'VARNISHED BOARDS', 750, V(-10.4, 6.8), 'Planks sell for 7 coins', () => has('price') && this.yard, () => (this.price = 7)),
      one('saw4', 'STEAM SAWS', 1000, V(-6.0, 2.0), 'Logs fly through every blade', () => has('saw3'), () => (this.sawEvery = 0.8)),
      one('factory', 'FURNITURE FACTORY', 2500, V(3, 38), 'Turns planks into furniture crates worth far more', () => this.mills.length >= 2, (_, i) => this.buildFactoryNow(i)),
      many('fstaff', 'FACTORY WORKER', 15, 150, 1.25, () => V(16.5, 40.5), 'Builds furniture at a bench', () => this.factory.on && this.lvl('fstaff') < 3 + 3 * this.factory.level, (n, i) => this.hire('staff', i, n)),
      many('flevel', 'FACTORY UPGRADE', 4, 2000, 1.9, () => V(-10.2, 37.5), 'Faster benches, dearer furniture, three more benches', () => this.factory.on, () => this.factory.level++),
      one('grove4', 'NORTH FOREST', 1500, V(0, -24), 'A big stand of old pines', () => has('grove2') && has('grove3'), (_, i) => this.openGrove(3, i)),
      one('grove5', 'NORTH-EAST FOREST', 3000, V(22, -24), 'Even more pines', () => has('grove4'), (_, i) => this.openGrove(4, i)),
      one('grove6', 'NORTH-WEST FOREST', 3000, V(-22, -24), 'The last of the old forest', () => has('grove4'), (_, i) => this.openGrove(5, i)),
      one('grove7', 'FAR WEST FOREST', 2000, V(-31.5, 12), 'A long belt of tall pines to the west', () => has('grove3'), (_, i) => this.openGrove(6, i)),
    ];
  }

  private padTitle(it: Item) {
    return it.max > 1 ? `${it.name} ${it.n + 1}/${it.max}` : it.name;
  }

  /** Show a price tile for everything that can be bought now. */
  private refreshPads() {
    for (const it of this.items) {
      const vis = it.n < it.max && it.req();
      if (vis && !it.pad) it.pad = new BuyPad(it.id, this.padTitle(it), it.cost(it.n), it.at(it.n), this.scene);
      if (!it.pad) continue;
      it.pad.group.visible = vis;
      if (vis) {
        const at = it.at(it.n);
        it.pad.pos.copy(at);
        it.pad.group.position.copy(at);
        const title = this.padTitle(it), cost = it.cost(it.n);
        if (title !== it.pad.title || cost !== it.pad.cost) {
          it.pad.title = title;
          it.pad.cost = cost;
          it.pad.draw(true);
        }
      }
    }
  }

  private buyItem(it: Item, instant = false) {
    const n = it.n;
    it.n++;
    it.buy(n, instant);
    if (it.pad) it.pad.paid = 0;
    if (!instant) {
      this.fort.sfx.build();
      this.fort.hud.showBanner(it.max > 1 ? `${it.name} ${n + 1}` : it.name, it.text, 2.4);
      this.save();
    }
    this.refreshPads();
  }

  /* ---------------------------------------------------------------- growing the camp */

  /** A new worker: they arrive on the crew bus (or, when loading a save, are already at work). */
  private hire(job: Job, instant: boolean, slot: number) {
    if (this.workers.length >= MAX_WORKERS) return;
    const look = job === 'jack' ? WOODCUTTER : job === 'staff' || job === 'sawyer' ? PLAYER : HELPER;
    const rig = buildWorker(look);
    rig.carryMoves = true;
    rig.workMove = job === 'jack' ? 'chop' : 'work';
    if (job === 'jack') {
      if (this.crewSaws) this.giveChainsaw(rig);
      else this.giveAxe(rig);
    }
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    const { home, face } = this.post(job, slot);
    const big = job === 'jack' || job === 'hauler';
    const w: Worker = {
      id: this.nextId++, rig, pos: home.clone(), yaw: face, st: { walk: 0, amt: 0 }, job, tree: null, phase: '', hitT: 0, home, face, riding: !instant, arriving: false, slot, status: '', idleT: 0, tag: null, loot: null, detour: 0, aim: 0,
      carry: new Stack(rig.carry, big ? 6 : 10, (i, o) =>
        w.carry.items[0]?.k === 'log' ? o.set(((i % 2) - 0.5) * 0.32, 0.12 + Math.floor(i / 2) * 0.28, 0) : o.set(0, 0.12 + i * 0.075, 0),
      ),
    };
    w.phase = job === 'jack' ? 'go' : job === 'porter' ? 'fetch' : job === 'hauler' ? 'collect' : job === 'staff' ? 'wait' : 'post';
    rig.root.position.copy(w.pos);
    rig.root.visible = instant;
    this.scene.add(rig.root);
    this.workers.push(w);
  }

  /** where each kind of worker stands (or waits) */
  private post(job: Job, slot: number): { home: THREE.Vector3; face: number } {
    switch (job) {
      case 'jack':
        return { home: V(-3 - (slot % 5) * 1.3, 12 + Math.floor(slot / 5) * 1.2), face: Math.PI };
      case 'hauler':
        return { home: V(-8.5 + (slot % 5) * 1.0, -1.2 - Math.floor(slot / 5) * 1.0), face: Math.PI };
      case 'porter':
        return { home: this.stalls[slot] && slot > 0 ? this.stalls[slot].padPos.clone().add(V(0, -1)) : V(1.5, 6.5), face: 0 };
      case 'clerk':
        return { home: V(6.75, 6.1 + slot * 0.55), face: Math.PI / 2 };
      case 'sawyer':
        return { home: V(MILL_X(slot) - 1.3, 21.6), face: Math.PI / 2 };
      case 'staff':
        return { home: (this.seats[slot] ?? V(3, 37)).clone(), face: 0 };
    }
  }

  /** The raised belt from the saws to the market. */
  private buildConveyor(instant: boolean) {
    if (this.marketBelt) return;
    this.marketBelt = new Belt(this.scene, CONVEYOR.map((p) => p.clone()), 2.8, 0.55, 2.7);
    for (const st of this.stalls) if (st.i > 0) st.beltS = this.marketBelt.sAt(st.padPos);
    if (!instant) for (const p of CONVEYOR) this.vfx.dust(p.clone().setY(0.5), 8, 1.5);
  }

  /** Saws load spare planks onto the conveyor; each market stall takes what it needs as they pass over. */
  private updateConveyor(dt: number) {
    const b = this.marketBelt;
    if (!b) return;
    this.loadT += dt;
    if (this.loadT > 0.2) {
      this.loadT = 0;
      // the saw with the most spare planks (a few stay for the porter and the forklifts)
      let best: Saw | null = null;
      for (const sw of this.saws) {
        const spare = sw.out.count - sw.resv - (sw.i === 0 ? 6 : 2);
        if (spare > 0 && b.canInsert(b.sAt(sw.outPos)) && (!best || spare > best.out.count - best.resv)) best = sw;
      }
      if (best) {
        const e = best.out.pop();
        if (e) {
          this.scene.attach(e.m);
          b.insert(e.m, 'plank', b.sAt(best.outPos));
        }
      }
    }
    const want = (st: Stall) => st.stock.room > 0 && st.stock.count + st.incoming < 24;
    for (const st of this.stalls) {
      if (st.beltS < 0 || !want(st)) continue;
      const it = b.items.find((x) => Math.abs(x.s - st.beltS) < 0.3);
      if (it) {
        b.remove(it);
        this.hop(it.m as THREE.Mesh, st.stock, 'plank', 0.3, 0.4);
      }
    }
    // the end of the line drops into the last stall that has room
    b.update(dt, (it) => {
      const st = [...this.stalls].reverse().find((x) => x.beltS >= 0 && x.stock.room > 0);
      if (!st) return false;
      this.hop(it.m as THREE.Mesh, st.stock, 'plank', 0.5, 1.2);
      return true;
    });
  }

  /** A saw bench with its log stack (in) and plank pile (out). */
  private addSaw(i: number, instant: boolean) {
    const site = SAW_SITES[i];
    const c = site.c, alongZ = site.axis === 'z';
    const dir = alongZ ? V(0, 1) : V(1, 0);
    const bench = buildSawBench();
    bench.g.position.copy(c);
    bench.g.rotation.y = alongZ ? -Math.PI / 2 : 0;
    this.scene.add(bench.g);
    const cp = cutPieces(site.axis, alongZ ? c.z : c.x);
    this.scene.add(cp.log, cp.planks);
    const inPos = c.clone().addScaledVector(dir, -3.6), outPos = c.clone().addScaledVector(dir, 3.6);
    const inPad = buildPad('in'), outPad = buildPad('out');
    inPad.position.copy(inPos);
    outPad.position.copy(outPos);
    if (alongZ) inPad.rotation.y = outPad.rotation.y = Math.PI / 2;
    this.scene.add(inPad, outPad);
    this.saws.push({
      i, axis: site.axis, c, inPos, outPos, blade: bench.blade, log: cp.log, planks: cp.planks, rollers: bench.rollers, busy: false, t: 0, resv: 0,
      node: i === 0 ? 0 : 18 + i,
      in: new Stack(inPad, 16, (k, o) => o.set(0, 0.2 + Math.floor(k / 4) * 0.3, ((k % 4) - 1.5) * 0.33)),
      out: new Stack(outPad, 40, (k, o) => o.set(0, 0.1 + Math.floor(k / 2) * 0.07, ((k % 2) - 0.5) * 0.3)),
    });
    if (!instant) this.vfx.dust(c.clone().setY(0.5), 18, 2);
  }

  /** A stall: the first by the camp (j = -1), the rest in the market down the road. */
  private addStall(j: number, instant: boolean) {
    const pos = j < 0 ? V(7.6, 7.2) : MARKET(j);
    this.buildStall(pos);
    const padPos = V(pos.x - 2.6, pos.z);
    const pad = buildPad('in');
    pad.position.copy(padPos);
    this.scene.add(pad);
    const counter = new THREE.Group();
    counter.position.set(pos.x, 0.98, pos.z);
    this.scene.add(counter);
    this.stalls.push({
      i: this.stalls.length, pos, padPos, incoming: 0, beltS: j >= 0 && this.marketBelt ? this.marketBelt.sAt(padPos) : -1, node: j < 0 ? 1 : 24 + j, spawnX: j < 0 ? 46 : 58, exitX: j < 0 ? 48 : 60,
      stock: new Stack(counter, 30, (i, o) => o.set(0, Math.floor(i / 2) * 0.07, ((i % 2) - 0.5) * 0.3 - 0.35)),
    });
    if (j >= 0) this.hire('porter', instant, this.stalls.length - 1);
    if (!instant) this.vfx.dust(pos.clone().setY(0.5), 16, 2);
  }

  private openGrove(k: number, instant: boolean) {
    this.open[k] = true;
    this.ropes[k].visible = false;
    if (!instant) {
      const g = GROVES[k];
      this.vfx.dust(V((g.x0 + g.x1) / 2, Math.max(g.z0, g.z1 - 2), 0.5), 16, 2);
    }
  }

  /** The timber works: a log drop with a conveyor to a row of sawmills, a plank belt into a warehouse, and its first dock. */
  private buildYard(instant: boolean) {
    this.yard = true;
    this.bounds.z1 = 47;
    this.yardFence.visible = false;
    this.dropPad.visible = true;
    this.storePad.visible = true;
    const s = this.scene;
    this.logBelt = new Belt(s, [V(-13.5, 1.2), V(-13.5, 19), V(22.5, 19)], 2.4, 1.1);
    this.plankBelt = new Belt(s, [V(-11.5, 27.6), V(26.6, 27.6)], 2.6, 0.5);
    for (const p of logPileSlots()) {
      const m = itemMesh('log');
      m.position.set(LOG_DROP.x + 2.4 + p.x, p.y, LOG_DROP.z + p.z);
      m.rotation.y = Math.PI / 2;
      m.visible = false;
      s.add(m);
      this.pileMeshes.push(m);
    }
    const wh = buildWarehouse();
    s.add(wh.g);
    for (const p of wh.slots) {
      const b = bundleMesh();
      b.position.copy(p);
      b.visible = false;
      s.add(b);
      this.bundles.push(b);
    }
    for (let i = 0; i < 20; i++) {
      const c = itemMesh('crate');
      c.position.set(35 + (i % 5) * 0.85, 0.37 + Math.floor(i / 10) * 0.52, 31.4 + (Math.floor(i / 5) % 2) * 0.75);
      c.visible = false;
      s.add(c);
      this.crates.push(c);
    }
    this.storeTag = new Tag(s, 4.2);
    this.storeTag.sprite.position.set(33, 5.3, 20);
    this.docks[1].on = true;
    this.addMill(0, instant);
    if (!instant) {
      this.vfx.dust(V(0, 24, 0.5), 30, 4);
      this.fort.hud.showStory(
        'Timber Camp',
        'The Timber Works',
        'Logs dropped at the log pile ride the conveyor to the sawmills; planks ride on into the warehouse, and trucks back up to its docks. Buy more sawmills, docks and forklifts as the trucks come thicker, and keep the lumberjacks felling.',
      );
    }
  }

  private addMill(i: number, instant: boolean) {
    if (!this.logBelt || !this.plankBelt) return;
    const x = MILL_X(i);
    const bench = buildSawBench();
    bench.g.position.set(x, 0, MILL_Z);
    bench.g.rotation.y = -Math.PI / 2;
    this.scene.add(bench.g);
    const cp = cutPieces('z', MILL_Z);
    this.scene.add(cp.log, cp.planks);
    this.mills.push({
      x, pickS: this.logBelt.sAt(V(x, 19)), outS: this.plankBelt.sAt(V(x, 27.6)), blade: bench.blade, rollers: bench.rollers,
      log: cp.log, planks: cp.planks, busy: false, t: 0, pending: 0, idle: 0,
    });
    this.hire('sawyer', instant, i);
    if (!instant) this.vfx.dust(V(x, MILL_Z, 0.5), 18, 2);
  }

  private buildFactoryNow(instant: boolean) {
    const f = buildFactory();
    this.scene.add(f.g);
    this.seats = f.seats;
    const pad = buildPad('in');
    pad.position.set(3, 0, 31.8);
    this.scene.add(pad);
    this.factory.intake = new Stack(pad, 40, (i, o) => o.set(0, 0.1 + Math.floor(i / 2) * 0.07, ((i % 2) - 0.5) * 0.3));
    this.goodsBelt = new Belt(this.scene, [V(13, 34.5), V(26.6, 34.5)], 2.0, 0.85);
    this.factory.on = true;
    if (!instant) this.vfx.dust(V(3, 38, 0.5), 30, 4);
  }

  private buyLift(n: number, instant: boolean) {
    const b = buildForklift();
    const pos = n === 0 ? V(2.6, 4.7) : V(26 + (n % 8) * 1.6, 41.5 + Math.floor(n / 8) * 2.4);
    b.g.position.copy(pos);
    this.scene.add(b.g);
    const load: Stack = new Stack(b.carriage, 16, (i, o) =>
      load.items[0]?.k === 'crate'
        ? o.set(0, 0.3 + i * 0.52, 0.5)
        : load.items[0]?.k === 'log'
          ? o.set(((i % 3) - 1) * 0.33, 0.2 + Math.floor(i / 3) * 0.3, 0.55)
          : o.set(0, 0.06 + Math.floor(i / 2) * 0.07, 0.5 + ((i % 2) - 0.5) * 0.32),
    );
    this.lifts.push({ g: b.g, pos, yaw: Math.PI, carriage: b.carriage, wheels: b.wheels, load, node: n === 0 ? 0 : PARK, path: [], job: null, t: 0, phase: 'idle' });
    if (!instant) this.vfx.sparks(pos.clone().setY(1.2), 12, 3, 0xffd25a);
  }

  /* ---------------------------------------------------------------- frame */

  start() {
    this.running = true;
    this.fort.sfx.unlock();
    this.camTarget.copy(this.pos);
    if (this.tut === 0) {
      this.fort.hud.showBanner('TIMBER CAMP', 'Fell the pines, saw the logs, sell the planks', 2.8);
      setTimeout(
        () =>
          this.fort.hud.showStory(
            'Timber Camp',
            'The Clearing',
            'The road out of the valley runs through the old pine forest. Everyone heading for the coast needs timber. Start with an axe, a saw and a stall by the road, and build it into a timber works: sawmills, conveyors, a warehouse, forklifts, a furniture factory and fifty workers.',
          ),
        3000,
      );
    }
  }

  update(dt: number) {
    this.time += dt;
    this.frame++;
    if (this.running) {
      this.movePlayer(dt);
      this.chop(dt);
      this.interact(dt);
    }
    this.updateTrees(dt);
    this.updateSaw(dt);
    this.updateWorks(dt);
    this.updateConveyor(dt);
    this.updateStall(dt);
    this.updateTrucks(dt);
    this.updateLifts(dt);
    this.updateBus(dt);
    this.updateWorkers(dt);
    this.updateFlyers(dt);
    this.updateFloats(dt);
    if (this.tut < 4) {
      const done = [this.stats.logs > 0, this.stats.sawn > 0, this.stats.stocked > 0, this.stats.sold >= 12][this.tut];
      if (done) {
        this.tut++;
        this.fort.sfx.build();
        if (this.tut === 4) this.fort.hud.showBanner('WELL DONE', 'Price tiles have appeared: grow the camp', 2.6);
        this.refreshPads();
        this.save();
      }
    }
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
    const speed = 6.4;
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

  /** keep people out of trunks, closed groves, the saw benches, the stall and parked trucks */
  private collide(p: THREE.Vector3) {
    const b = this.bounds;
    p.x = clamp(p.x, b.x0, b.x1);
    p.z = clamp(p.z, b.z0, b.z1);
    GROVES.forEach((g, gi) => {
      if (this.open[gi]) return;
      const x0 = g.x0 - 0.9, x1 = g.x1 + 0.9, z0 = g.z0 - 0.9, z1 = g.z1 + 0.9;
      if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1) {
        const dl = p.x - x0, dr = x1 - p.x, dn = p.z - z0, ds = z1 - p.z, m = Math.min(dl, dr, dn, ds);
        if (m === dl) p.x = x0;
        else if (m === dr) p.x = x1;
        else if (m === dn) p.z = z0;
        else p.z = z1;
      }
    });
    for (const t of this.trees) {
      if (t.state !== 'stand' && t.state !== 'grow') continue;
      const dx = p.x - t.x, dz = p.z - t.z;
      if (Math.abs(dx) > 1 || Math.abs(dz) > 1) continue;
      const d = Math.hypot(dx, dz), rr = 0.45 * t.size;
      if (d < rr && d > 1e-4) {
        p.x = t.x + (dx / d) * rr;
        p.z = t.z + (dz / d) * rr;
      }
    }
    const box = (cx: number, cz: number, hx: number, hz: number) => {
      const dx = p.x - cx, dz = p.z - cz;
      if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
        if (hx - Math.abs(dx) < hz - Math.abs(dz)) p.x = cx + Math.sign(dx || 1) * hx;
        else p.z = cz + Math.sign(dz || 1) * hz;
      }
    };
    for (const sw of this.saws) if (sw.axis === 'x') box(sw.c.x, sw.c.z, 2.9, 0.75);
    else box(sw.c.x, sw.c.z, 0.75, 2.9);
    for (const st of this.stalls) box(st.pos.x, st.pos.z, 0.95, 1.6);
    for (const m of this.mills) box(m.x, MILL_Z, 0.6, 2.9);
    for (const t of this.trucks) if (t.state === 'load') box(t.pos.x, t.pos.z, t.len / 2 + 0.1, 1.15);
  }

  /* ---------------------------------------------------------------- trees */

  private nearestTree(from: THREE.Vector3, free = false) {
    let best: Tree | null = null, bd = 1e9;
    for (const t of this.trees) {
      if (t.state !== 'stand' || !this.open[t.grove] || (free && t.claimed)) continue;
      const d = Math.abs(t.x - from.x) + Math.abs(t.z - from.z);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best ? { tree: best, pos: V(best.x, best.z), d: Math.hypot(best.x - from.x, best.z - from.z) } : null;
  }

  /** Swing at the pine you are standing at. */
  private chop(dt: number) {
    const n = this.nearestTree(this.pos);
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.8;
    const at = n && n.d < 1.25 + 0.3 * n.tree.size && !moving && this.carry.room > 0 ? n.tree : null;
    this.rig.work = at ? (this.chainsaw ? 2.2 : 1.25) : 0;
    if (!at) {
      this.hitT = 0;
      return;
    }
    this.yaw = dampAngle(this.yaw, Math.atan2(at.x - this.pos.x, at.z - this.pos.z), 10, dt);
    this.hitT += dt;
    const every = this.chainsaw ? 0.3 : 0.8;
    if (this.hitT >= every) {
      this.hitT -= every;
      this.hit(at, this.chainsaw ? 2 : this.axePower, this.pos, this.chainsaw, true);
    }
  }

  private hit(t: Tree, power: number, from: THREE.Vector3, saw: boolean, loud: boolean) {
    if (t.state !== 'stand') return;
    t.hp -= power;
    t.shake = 1;
    const heard = loud || Math.hypot(from.x - this.pos.x, from.z - this.pos.z) < 14;
    if (heard) {
      if (saw) this.fort.sfx.chainsaw();
      else this.fort.sfx.chip();
      const p = V(t.x + (from.x - t.x) * 0.15, t.z + (from.z - t.z) * 0.15, 0.9);
      this.vfx.sparks(p, 5, 2.2, 0xd8b27a);
    }
    if (t.hp <= 0) {
      t.state = 'fall';
      t.t = 0;
      t.dir = Math.atan2(t.x - from.x, t.z - from.z);
      if (heard) this.fort.sfx.creak();
    }
  }

  private updateTrees(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), axis = new THREE.Vector3();
    let changed = false;
    this.trees.forEach((t, i) => {
      let fall = 0, k = t.size, stump = false;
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
      const still = t.state === 'stand' && t.shake <= 0;
      if (still && t.set) return;
      t.set = still;
      if (t.state === 'stump' && t.t > dt * 1.5) return;
      changed = true;
      const wob = Math.sin(this.time * 40) * 0.03 * t.shake;
      axis.set(Math.cos(t.dir), 0, -Math.sin(t.dir));
      q.setFromAxisAngle(axis, fall + wob).multiply(q2.setFromEuler(e.set(0, i * 2.1, 0)));
      sc.set(k, stump ? 0.09 : k, k);
      m.compose(V(t.x, t.z), q, sc);
      this.trunks.setMatrixAt(i, m);
      if (stump) sc.set(0, 0, 0);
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
    if (Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < 18) {
      this.fort.sfx.thud();
      this.vfx.dust(V(t.x + dx * 2.5 * t.size, t.z + dz * 2.5 * t.size, 0.3), 12, 1.6);
    }
    const n = 3 + Math.round(t.size);
    for (let i = 0; i < n; i++) {
      const d = 0.8 + i * 0.95 * t.size;
      const m = itemMesh('log');
      const pos = V(t.x + dx * d + rand(-0.2, 0.2), t.z + dz * d + rand(-0.2, 0.2), 0.16);
      m.position.copy(pos);
      m.rotation.y = t.dir + Math.PI / 2 + rand(-0.3, 0.3);
      this.scene.add(m);
      this.loose.push({ m, pos, claimed: false });
    }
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

  /** a log flies onto the log pile at the timber works */
  private toPile(m: THREE.Mesh) {
    const from = new THREE.Vector3();
    m.getWorldPosition(from);
    this.scene.attach(m);
    this.logPile++;
    // while a log truck waits, every other log is kept back for it
    if (this.keep < this.logNeed() && (this.keepFlip = !this.keepFlip)) this.keep++;
    this.flyers.push({ m, from, to: () => LOG_DROP.clone().setY(0.4), t: 0, dur: 0.3, h: 0.9, done: () => m.removeFromParent() });
  }

  /** where a carried log should go: the nearest saw with room (an index), or the timber works' log pile (-1) */
  private logGoal(from: THREE.Vector3) {
    let best = -1, bd = 1e9;
    for (const sw of this.saws) {
      if (this.yard ? sw.in.count >= 3 : sw.in.room <= 0) continue;
      const d = from.distanceTo(sw.inPos);
      if (d < bd) {
        bd = d;
        best = sw.i;
      }
    }
    if (this.yard) return best >= 0 && bd < from.distanceTo(LOG_DROP) ? best : -1;
    // every saw is full: the first one's spare pile
    return best >= 0 ? best : 0;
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
    const atIn = this.saws.find((sw) => near(p, sw.inPos) && sw.in.room > 0);
    if (atIn) {
      const e = c.pop((k) => k === 'log');
      if (e) {
        this.hop(e.m, atIn.in, 'log');
        this.stats.sawn++;
        this.fort.sfx.drop(c.count);
      }
    }
    if (this.yard && near(p, LOG_DROP, 1.3)) {
      const e = c.pop((k) => k === 'log');
      if (e) {
        this.toPile(e.m);
        this.stats.sawn++;
        this.fort.sfx.drop(c.count);
      }
    }
    const atOut = this.saws.find((sw) => near(p, sw.outPos));
    if (atOut && c.room > 0 && (c.top === null || c.top === 'plank')) {
      const e = atOut.out.count - atOut.resv > 0 ? atOut.out.pop() : null;
      if (e) {
        this.hop(e.m, c, 'plank', 0.2, 0.7);
        this.fort.sfx.pick(c.count);
      }
    }
    // planks from the warehouse
    if (this.yard && near(p, STORE_OUT) && c.room > 0 && (c.top === null || c.top === 'plank') && this.store.planks - this.resv.plank > 0) {
      this.store.planks--;
      const m = itemMesh('plank');
      m.position.set(STORE_OUT.x, 1.2, STORE_OUT.z + 2);
      this.scene.add(m);
      this.hop(m, c, 'plank', 0.25, 0.8);
      this.fort.sfx.pick(c.count);
    }
    const atStall = this.stalls.find((st) => near(p, st.padPos) && st.stock.room > 0);
    if (atStall) {
      const e = c.pop((k) => k === 'plank');
      if (e) {
        this.hop(e.m, atStall.stock, 'plank', 0.25, 0.8);
        this.stats.stocked++;
        this.fort.sfx.drop(c.count);
      }
    }
    // planks onto a truck at a dock
    for (const d of this.docks) {
      const t = d.truck;
      if (!t || t.state !== 'load' || t.type.cargo === 'good' || !near(p, d.padPos, 1.3) || t.bed.room <= t.reserved) continue;
      const want: Kind = t.type.cargo === 'log' ? 'log' : 'plank';
      const e = c.pop((k) => k === want);
      if (e) {
        this.hop(e.m, t.bed, want, 0.3, 1.0);
        this.fort.sfx.drop(c.count);
      }
    }
    // pay at price tiles
    for (const it of this.items) {
      const bp = it.pad;
      if (!bp || !bp.group.visible || it.n >= it.max || !near(p, bp.pos, 1.0) || this.wallet < 1) continue;
      const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 25)));
      this.wallet -= chunk;
      bp.paid += chunk;
      bp.draw();
      this.fort.sfx.pay();
      if (bp.left <= 0) this.buyItem(it);
    }
  }

  /* ---------------------------------------------------------------- the starter saw */

  private updateSaw(dt: number) {
    // the spare pile feeds the first saw when it has room
    const first = this.saws[0];
    this.spareT += dt;
    if (this.spare > 0 && first.in.room > 0 && this.spareT > 0.45) {
      this.spareT = 0;
      this.spare--;
      const m = itemMesh('log');
      m.position.set(SPARE.x, 1.0, SPARE.z);
      this.scene.add(m);
      this.hop(m, first.in, 'log', 0.4, 0.8);
    }
    const shown = Math.min(this.spareMeshes.length, this.spare);
    this.spareMeshes.forEach((m, i) => (m.visible = i < shown));
    for (const sw of this.saws) this.runSaw(sw, dt);
  }

  /** a log rides through the blade and comes out as planks */
  private runSaw(sw: Saw, dt: number) {
    const at = (d: number) => (sw.axis === 'x' ? V(sw.c.x + d, sw.c.z, 1.1) : V(sw.c.x, sw.c.z + d, 1.1));
    sw.blade.rotation.z -= dt * (sw.busy ? 30 : sw.in.count ? 14 : 3);
    if (sw.busy) {
      sw.t += dt;
      const u = Math.min(1, sw.t / (this.sawEvery * 0.8));
      const d = -2.6 + u * 4.4;
      sw.log.position.copy(at(d));
      sw.planks.position.copy(at(d));
      for (const r of sw.rollers) r.rotation.y -= dt * 12;
      if (Math.abs(d) < 0.5 && near(this.pos, sw.c, 16)) {
        this.fort.sfx.saw();
        if (Math.random() < dt * 40) this.vfx.sparks(at(rand(0.1, 0.3)).setY(1.25), 3, 1.8, 0xe8cf9a);
      }
      if (u >= 1) {
        sw.log.visible = sw.planks.visible = false;
        sw.busy = false;
        for (let i = 0; i < this.perLog; i++) {
          if (sw.out.room <= 0) break;
          const m = itemMesh('plank');
          m.position.copy(at(1.9)).setY(1.1 + i * 0.07);
          this.scene.add(m);
          this.hop(m, sw.out, 'plank', 0.3, 0.6);
        }
        sw.t = 0;
      }
      return;
    }
    sw.t += dt;
    if (sw.t >= this.sawEvery * 0.2 && sw.out.room >= this.perLog) {
      const e = sw.in.pop();
      if (e) {
        e.m.removeFromParent();
        sw.busy = true;
        sw.log.visible = sw.planks.visible = true;
        sw.log.position.copy(at(-2.6));
        sw.planks.position.copy(at(-2.6));
        sw.planks.children.forEach((p, i) => (p.visible = i < this.perLog));
        sw.t = 0;
      }
    }
  }

  /* ---------------------------------------------------------------- the timber works */

  private storeRoom() {
    return this.store.cap - this.store.planks - this.store.goods;
  }

  private updateWorks(dt: number) {
    if (!this.yard || !this.logBelt || !this.plankBelt) return;
    const lb = this.logBelt, pb = this.plankBelt;
    // logs from the pile onto the belt
    if (this.logPile - this.keep - this.resv.log > 0 && lb.canInsert(0)) {
      this.logPile--;
      const m = itemMesh('log');
      this.scene.add(m);
      lb.insert(m, 'log', 0);
    }
    const shown = Math.min(this.pileMeshes.length, this.logPile);
    this.pileMeshes.forEach((m, i) => (m.visible = i < shown));
    // logs no sawmill took go back round to the pile
    lb.update(dt, (it) => {
      it.m.removeFromParent();
      this.logPile++;
      return true;
    });
    // each sawmill takes a log as it passes, cuts it, and puts the planks on the plank belt
    const loud = (x: number) => Math.hypot(x - this.pos.x, MILL_Z - this.pos.z) < 12;
    for (const m of this.mills) {
      m.blade.rotation.z -= dt * (m.busy ? 30 : 8);
      m.idle = m.busy || m.pending ? 0 : m.idle + dt;
      if (m.busy) {
        m.t += dt;
        const u = Math.min(1, m.t / (this.sawEvery * 0.8));
        const z = 20.4 + u * 5.6;
        m.log.position.set(m.x, 1.1, z);
        m.planks.position.set(m.x, 1.1, z);
        for (const r of m.rollers) r.rotation.y -= dt * 12;
        if (Math.abs(z - MILL_Z) < 0.5 && loud(m.x)) {
          this.fort.sfx.saw();
          if (Math.random() < dt * 30) this.vfx.sparks(V(m.x + rand(-0.15, 0.15), MILL_Z + rand(0.1, 0.3), 1.25), 3, 1.8, 0xe8cf9a);
        }
        if (u >= 1) {
          m.busy = false;
          m.log.visible = m.planks.visible = false;
          m.pending = this.perLog;
        }
      } else if (m.pending > 0) {
        if (pb.canInsert(m.outS)) {
          const pl = itemMesh('plank');
          this.scene.add(pl);
          pb.insert(pl, 'plank', m.outS);
          m.pending--;
        }
      } else {
        const it = lb.items.find((x) => Math.abs(x.s - m.pickS) < 0.56);
        if (it) {
          lb.remove(it);
          it.m.removeFromParent();
          m.busy = true;
          m.t = 0;
          m.log.visible = m.planks.visible = true;
          m.planks.children.forEach((p, i) => (p.visible = i < this.perLog));
        }
      }
    }
    // planks and crates go into the warehouse while there is room
    const intoStore = (it: BeltItem) => {
      if (this.storeRoom() <= 0) return false;
      if (it.k === 'plank') this.store.planks++;
      else this.store.goods++;
      it.m.removeFromParent();
      return true;
    };
    pb.update(dt, intoStore);
    this.goodsBelt?.update(dt, intoStore);
    this.updateFactory(dt);
    // the racks fill up as the stock grows
    const per = Math.max(1, Math.ceil(this.store.cap / this.bundles.length));
    const nb = Math.min(this.bundles.length, Math.ceil(this.store.planks / per));
    this.bundles.forEach((b, i) => (b.visible = i < nb));
    const nc = Math.min(this.crates.length, Math.ceil(this.store.goods / Math.max(1, Math.ceil(this.store.cap / 60))));
    this.crates.forEach((c, i) => (c.visible = i < nc));
    this.storeTag?.draw(`PLANKS ${this.store.planks} · CRATES ${this.store.goods}`, (this.store.cap - this.storeRoom()) / this.store.cap, this.storeRoom() <= 0 ? '#ff8a6a' : '#ffffff');
  }

  /** how much a crate of furniture is worth */
  private goodValue() {
    return 30 + 10 * this.factory.level;
  }

  private updateFactory(dt: number) {
    const F = this.factory, belt = this.goodsBelt;
    if (!F.on || !F.intake || !belt) return;
    const every = 9 / (1 + 0.35 * F.level);
    for (const w of this.workers) {
      if (w.job !== 'staff' || w.riding || w.arriving) continue;
      w.rig.work = 0;
      if (w.phase === 'wait' && F.intake.count >= 5) {
        for (let i = 0; i < 5; i++) F.intake.pop()?.m.removeFromParent();
        w.phase = 'make';
        w.hitT = 0;
      } else if (w.phase === 'make') {
        w.rig.work = 1;
        w.hitT += dt;
        if (w.hitT >= every) w.phase = 'ready';
      } else if (w.phase === 'ready' && belt.canInsert(0)) {
        const c = itemMesh('crate');
        this.scene.add(c);
        belt.insert(c, 'good', 0);
        w.phase = 'wait';
      }
    }
  }

  /* ---------------------------------------------------------------- the stall */

  /** the i-th place in a stall's queue: two rows along the roadside, east of the counter */
  private queueSpot(st: Stall, i: number) {
    const per = st.i === 0 ? 10 : 5;
    const row = Math.floor(i / per), k = i % per;
    return V(st.pos.x + 2.0 + k * 1.0, st.pos.z + 0.6 + row * (st.i === 0 ? 1.4 : 1.2));
  }

  private queueCap(st: Stall) {
    return st.i === 0 ? this.queueMax : Math.min(this.queueMax, 10);
  }

  private updateStall(dt: number) {
    const clerks = this.lvl('clerk');
    const waiting = new Map<Stall, number>();
    for (const c of this.customers) if (!c.leaving) waiting.set(c.stall, (waiting.get(c.stall) ?? 0) + 1);
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      // a happy camp draws a big crowd, and every stall draws its own: there are always more buyers than planks
      this.spawnT = (rand(2.4, 4.2) * lerp(2.0, 0.5, this.sat) * (this.queueMax > 12 ? 0.7 : this.queueMax > 8 ? 0.85 : 1)) / (1 + 0.5 * (this.stalls.length - 1));
      let st: Stall | null = null, room = 0;
      for (const s of this.stalls) {
        const r = this.queueCap(s) - (waiting.get(s) ?? 0);
        if (r > room) {
          room = r;
          st = s;
        }
      }
      if (st && this.customers.length < 120) {
        const rig = buildWorker(HELPER);
        rig.carryMoves = true;
        this.dressTraveller(rig);
        const pos = V(st.spawnX, 8.2);
        rig.root.position.copy(pos);
        this.scene.add(rig.root);
        const max = (this.tut < 4 ? 150 : rand(55, 85)) * (1 + 0.15 * clerks);
        this.customers.push({
          stall: st, queued: false, rig, pos, yaw: -Math.PI / 2, st: { walk: 0, amt: 0 }, want: 3 + Math.floor(Math.random() * 6), got: 0, leaving: false, takeT: 0,
          carry: new Stack(rig.carry, 10, (i, o) => o.set(0, 0.12 + i * 0.075, 0)),
          patience: max, max, tag: new Tag(this.scene), angry: false,
        });
      }
    }
    const serveGap = 0.18 / (1 + 0.6 * clerks);
    const qi = new Map<Stall, number>();
    for (const c of [...this.customers]) {
      const st = c.stall;
      let to: THREE.Vector3;
      if (c.leaving) to = V(st.exitX, 8.2);
      else {
        const q = qi.get(st) ?? 0;
        qi.set(st, q + 1);
        to = this.queueSpot(st, q);
        if (!c.queued && near(c.pos, to, 1.5)) c.queued = true;
        if (c.queued) c.patience -= dt;
        if (q === 0 && near(c.pos, to, 0.4)) {
          c.yaw = dampAngle(c.yaw, -Math.PI / 2, 8, dt);
          c.takeT += dt;
          const stock = st.stock;
          if (c.takeT > serveGap && c.got < c.want && stock.count > 0 && (stock.count >= c.want - c.got || c.got > 0)) {
            c.takeT = 0;
            const e = stock.pop();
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
        if (!c.leaving && c.patience <= 0) this.storm(c);
      }
      const d = to.clone().sub(c.pos).setY(0);
      const len = d.length();
      let sp = 0;
      if (len > 0.08) {
        // travellers stride along the road and slow down as they reach the queue
        sp = Math.min(c.angry || len > 8 ? 3.4 : 2.2, len * 2.5);
        d.multiplyScalar(Math.min(1, (sp * dt) / len));
        c.pos.add(d);
        c.yaw = dampAngle(c.yaw, Math.atan2(d.x, d.z), 10, dt);
      }
      const seen = this.inView(c.pos);
      c.rig.root.visible = seen;
      if (seen) animateRig(c.rig, c.st, sp, 2.2, c.carry.count > 0, dt);
      c.rig.root.position.copy(c.pos);
      c.rig.root.rotation.y = c.yaw;
      c.tag.sprite.position.set(c.pos.x, 2.5, c.pos.z);
      c.tag.sprite.visible = seen && (!c.leaving || c.angry);
      if (c.angry) c.tag.draw('ANGRY', null, '#ff6a5a');
      else if (!c.leaving) {
        const n = c.want - c.got;
        c.tag.draw(`${n} PLANK${n > 1 ? 'S' : ''}`, c.patience / c.max);
      }
      if (c.leaving && c.pos.x > st.exitX - 1) {
        this.scene.remove(c.rig.root);
        c.tag.dispose();
        this.customers.splice(this.customers.indexOf(c), 1);
      }
    }
  }

  /** Travellers look different from your crew: a wide hat and a pack on the back. */
  private dressTraveller(rig: Rig) {
    const felt = mat([0x4a3a2a, 0x2e3440, 0x5a4632, 0x3a4a3a][Math.floor(Math.random() * 4)], 0.95);
    const canvasMat = mat([0x8a7a5a, 0x6a5a48, 0x5a6a5a][Math.floor(Math.random() * 3)], 0.95);
    rig.root.updateMatrixWorld(true);
    const head = rig.bone?.('Head'), spine = rig.bone?.('Spine2');
    const rootK = rig.root.getWorldScale(new THREE.Vector3());
    const fix = (bone: THREE.Object3D, g: THREE.Object3D) => {
      const s = bone.getWorldScale(new THREE.Vector3());
      g.scale.setScalar(rootK.x / s.x);
      bone.add(g);
    };
    if (head) {
      const hat = new THREE.Group();
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.02, 18), felt);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.13, 14), felt);
      crown.position.y = 0.07;
      hat.add(brim, crown);
      hat.position.y = (0.17 / Math.max(1e-6, head.getWorldScale(new THREE.Vector3()).y)) * rootK.y;
      fix(head, hat);
    }
    if (spine) {
      const pack = new THREE.Group();
      const bag = new THREE.Mesh(rbox(0.32, 0.4, 0.18, 0.05), canvasMat);
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 10), felt);
      roll.rotation.z = Math.PI / 2;
      roll.position.y = 0.24;
      pack.add(bag, roll);
      pack.position.z = (-0.17 / Math.max(1e-6, spine.getWorldScale(new THREE.Vector3()).z)) * rootK.z;
      fix(spine, pack);
    }
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  /** A traveller gives up waiting: they storm off, word gets round, and the camp pays for it. */
  private storm(c: Customer) {
    c.leaving = c.angry = true;
    // one angry customer matters less when the camp has a whole market of stalls
    this.sat = clamp(this.sat - 0.07 / (1 + 0.3 * (this.stalls.length - 1)), 0, 1);
    this.lose(Math.ceil(c.want * this.price * 0.6), c.pos);
  }

  /** Money lost: shown in red where it happened. */
  private lose(n: number, at: THREE.Vector3) {
    this.wallet = Math.max(0, this.wallet - n);
    this.float(`-${n}`, '#ff5a4a', at);
    this.fort.sfx.ouch();
    if (this.sat < 0.35 && this.time - this.warnT > 35) {
      this.warnT = this.time;
      this.fort.hud.showBanner('CUSTOMERS UNHAPPY', 'Serve them faster or they leave without paying', 2.6);
    }
  }

  private float(text: string, color: string, at: THREE.Vector3) {
    if (!this.inView(at, 30)) return;
    const t = new Tag(this.scene, 1.3);
    t.draw(text, null, color, false);
    t.sprite.position.set(at.x, 2.9, at.z);
    this.floats.push({ tag: t, t: 0 });
  }

  private updateFloats(dt: number) {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      f.tag.sprite.position.y += dt * 0.9;
      f.tag.sprite.material.opacity = 1 - Math.max(0, (f.t - 0.9) / 0.6);
      if (f.t > 1.5) {
        f.tag.dispose();
        this.floats.splice(i, 1);
      }
    }
  }

  /** The traveller pays. Quick service and a happy camp earn tips. */
  private pay(c: Customer) {
    const quick = c.patience / c.max > 0.5;
    const tip = this.sat > 0.8 ? c.want : 0;
    const total = c.want * this.price + tip;
    this.stats.sold += c.want;
    this.sat = clamp(this.sat + (quick ? 0.035 : 0.015), 0, 1);
    this.payCoins(total, c.pos);
    if (tip) this.float(`+${total} TIP`, '#ffd25a', c.pos);
    this.save();
  }

  /** Coins fly to you when you are close by; from far away they go straight to the wallet. */
  private payCoins(total: number, from: THREE.Vector3) {
    if (!near(this.pos, from, 22)) {
      this.wallet += total;
      this.float(`+${total}`, '#ffd25a', from);
      return;
    }
    const n = Math.min(6, total);
    for (let i = 0; i < n; i++) {
      const m = itemMesh('coin');
      m.position.copy(from).setY(1.4);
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
  }

  /* ---------------------------------------------------------------- trucks */

  /** which kinds of truck can come to this dock yet */
  private truckType(d: Dock) {
    const ok = (T: TruckType) => {
      switch (T.name) {
        case 'PICKUP':
          return true;
        case 'FLATBED':
          return this.lvl('grove2') > 0;
        case 'LORRY':
          return this.lvl('forklift') > 0;
        case 'TIMBER SEMI':
          return !d.road && this.lvl('dock') >= 1;
        case 'LOG TRUCK':
          return !d.road && this.yard;
        case 'BOX VAN':
          return !d.road && this.factory.on;
        default:
          return !d.road && this.factory.on && this.factory.level >= 2;
      }
    };
    const pick = (c: Cargo) => TRUCKS.filter((T) => T.cargo === c && ok(T));
    const goods = pick('good'), logs = pick('log'), timber = pick('plank');
    const r = Math.random();
    // log trucks and furniture trucks share the docks with the timber trucks
    const pool = logs.length && r < 0.25 ? logs : goods.length && r < 0.6 ? goods : timber;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** logs the waiting log trucks still need that no forklift has booked */
  private logNeed() {
    let n = 0;
    for (const t of this.trucks) if (t.state === 'load' && t.type.cargo === 'log') n += Math.max(0, t.want - t.bed.count - t.reserved);
    return n;
  }

  private spawnTruck(d: Dock) {
    const T = this.truckType(d);
    // every saw and sawmill the camp adds brings bigger orders
    const want = Math.round(T.want * (1 + 0.08 * (this.saws.length - 1 + this.mills.length)));
    const b = buildTruck(T);
    const crate = T.cargo === 'good';
    const cols = Math.max(1, Math.floor(b.bedL / (crate ? 0.8 : T.cargo === 'log' ? 1.0 : 1.1)));
    const bed = new Stack(b.bedG, want, (i, o) => {
      if (T.cargo === 'log') {
        const per = cols * 5, r = i % per;
        return o.set(-b.bedL / 2 + 0.55 + Math.floor(r / 5) * 1.0, 0.2 + Math.floor(i / per) * 0.3, ((r % 5) - 2) * 0.33);
      }
      if (crate) {
        const per = cols * 2, r = i % per;
        return o.set(-b.bedL / 2 + 0.45 + Math.floor(r / 2) * 0.8, 0.28 + Math.floor(i / per) * 0.52, ((r % 2) - 0.5) * 0.9);
      }
      const per = cols * 3, r = i % per;
      return o.set(-b.bedL / 2 + 0.6 + Math.floor(r / 3) * 1.1, 0.03 + Math.floor(i / per) * 0.07, ((r % 3) - 1) * 0.6);
    });
    let pos: THREE.Vector3, head: number, path: { p: THREE.Vector3; rev: boolean }[];
    if (d.road) {
      pos = V(66, LANE_Z);
      head = 0;
      path = [{ p: V(18 - b.bedX, LANE_Z), rev: true }];
    } else {
      pos = V(70, 13.4);
      head = Math.PI;
      const park = V(40.7 + T.len / 2, d.z);
      path = [
        { p: V(51, 13.4), rev: false },
        { p: V(51, d.z - 3.5), rev: false },
        { p: V(Math.max(56, park.x + T.len / 2 + 2), d.z), rev: false },
        { p: park, rev: true },
      ];
    }
    b.g.position.copy(pos);
    b.g.rotation.y = head;
    this.scene.add(b.g);
    const max = T.pat * lerp(0.85, 1.15, this.sat);
    const t: Truck = {
      g: b.g, type: T, want, len: T.len, bedX: b.bedX, bed, dock: d, state: 'in', path, pos, head, patience: max, max,
      tag: new Tag(this.scene, 2.2), wheels: b.wheels, reserved: 0,
    };
    d.truck = t;
    this.trucks.push(t);
  }

  private updateTrucks(dt: number) {
    this.keep = Math.min(this.keep, this.logNeed());
    for (const d of this.docks) {
      d.pad.visible = d.on;
      if (!d.on || d.truck) continue;
      d.timer -= dt;
      if (d.timer <= 0) this.spawnTruck(d);
    }
    for (const t of [...this.trucks]) {
      const tgt = t.path[0];
      if (tgt) {
        const dx = tgt.p.x - t.pos.x, dz = tgt.p.z - t.pos.z, len = Math.hypot(dx, dz);
        if (len < 0.08) t.path.shift();
        else {
          let sp = tgt.rev ? 3.2 : 7;
          if (t.path.length === 1 && t.state !== 'out') sp = Math.min(sp, len * 1.6 + 0.4);
          const step = Math.min(len, sp * dt);
          t.pos.x += (dx / len) * step;
          t.pos.z += (dz / len) * step;
          const want = Math.atan2(-dz, dx) + (tgt.rev ? Math.PI : 0);
          t.head = dampAngle(t.head, want, 4, dt);
          for (const w of t.wheels) w.rotation.z -= (tgt.rev ? -step : step) / 0.42;
        }
      } else if (t.state === 'in') {
        t.state = 'load';
        if (near(this.pos, t.pos, 20)) this.fort.sfx.horn();
      } else if (t.state === 'out') {
        this.scene.remove(t.g);
        t.tag.dispose();
        this.trucks.splice(this.trucks.indexOf(t), 1);
        continue;
      }
      if (t.state === 'load') t.head = dampAngle(t.head, 0, 4, dt);
      t.g.position.copy(t.pos);
      t.g.rotation.y = t.head;
      if (t.state !== 'out') {
        t.patience -= dt * (t.state === 'load' ? 1 : 0.4);
        if (t.state === 'load' && t.bed.count >= t.want && !t.bed.items.some((e) => e.fly)) this.truckDone(t, true);
        else if (t.patience <= 0) this.truckDone(t, false);
      }
      const seen = this.inView(t.pos, 40);
      const off = t.len / 2 - 0.85;
      t.tag.sprite.position.set(t.pos.x + Math.cos(t.head) * off, 3.3, t.pos.z - Math.sin(t.head) * off);
      t.tag.sprite.visible = seen && (t.state !== 'out' || t.path.length > 1);
      if (t.state === 'out') t.tag.draw(t.bed.count >= t.want ? 'THANKS!' : 'ANGRY', null, t.bed.count >= t.want ? '#8fe07a' : '#ff6a5a');
      else t.tag.draw(`${t.type.name} ${t.bed.count}/${t.want}`, t.patience / t.max);
    }
  }

  /** A truck leaves: full ones pay well; ones that gave up pay for what they got, and the camp pays a penalty. */
  private truckDone(t: Truck, full: boolean) {
    t.state = 'out';
    const d = t.dock;
    d.truck = null;
    d.timer = (d.road ? rand(8, 16) : rand(3, 8)) * lerp(1.6, 0.6, this.sat);
    t.path = d.road
      ? [{ p: V(72, LANE_Z), rev: false }]
      : [{ p: V(55, d.z), rev: false }, { p: V(55, 10.2), rev: false }, { p: V(74, 10.2), rev: false }];
    const per = t.type.cargo === 'good' ? this.goodValue() + 5 : t.type.cargo === 'log' ? this.price : this.price + 1;
    const at = t.pos.clone();
    if (full) {
      const tip = this.sat > 0.8 ? Math.ceil((t.want * per) / 10) : 0;
      this.payCoins(t.want * per + tip, at);
      this.stats.sold += t.want;
      this.sat = clamp(this.sat + 0.04, 0, 1);
      if (near(this.pos, at, 20)) this.fort.sfx.horn();
    } else {
      const got = t.bed.count;
      if (got) this.payCoins(got * per, at);
      this.stats.sold += got;
      this.sat = clamp(this.sat - 0.1, 0, 1);
      this.lose(Math.ceil((t.want - got) * per * 0.4), at);
    }
    this.save();
  }

  /* ---------------------------------------------------------------- forklifts */

  /** Find the most useful delivery for an idle forklift, and book the planks or crates for it. */
  private planJob(): LiftJob | null {
    const avail = (c: Cargo) => (c === 'plank' ? this.store.planks - this.resv.plank : c === 'good' ? this.store.goods - this.resv.good : this.keep);
    const book = (j: LiftJob) => {
      if (j.src === 'store') this.resv[j.cargo] += j.n;
      else if (j.src === 'pile') {
        this.keep -= j.n;
        this.resv.log += j.n;
      } else this.saws[j.saw].resv += j.n;
      if (j.dst.kind === 'truck') j.dst.truck.reserved += j.n;
      if (j.dst.kind === 'stall') j.dst.stall.incoming += j.n;
      if (j.dst.kind === 'factory') this.factory.incoming += j.n;
      return j;
    };
    const cap = (c: Cargo) => (c === 'plank' ? 16 : c === 'log' ? 9 : 4);
    // the saw with the most unbooked planks, if it has at least `min`
    const bestSaw = (min: number) => {
      let best: Saw | null = null;
      for (const sw of this.saws) if (sw.out.count - sw.resv >= min && (!best || sw.out.count - sw.resv > best.out.count - best.resv)) best = sw;
      return best;
    };
    const free = (sw: Saw) => sw.out.count - sw.resv;
    // trucks waiting at the docks come first
    for (const d of this.docks) {
      const t = d.truck;
      if (!t || t.state !== 'load') continue;
      const need = t.want - t.bed.count - t.reserved, c = t.type.cargo;
      if (need <= 0) continue;
      if (c === 'log') {
        if (avail('log') > 0) return book({ src: 'pile', saw: 0, srcNode: 18, cargo: c, n: Math.min(cap(c), need, avail(c)), taken: 0, dst: { kind: 'truck', truck: t } });
        continue;
      }
      if (this.yard && avail(c) > 0) {
        const node = d.road ? 7 : 7 + (d.i - 1);
        return book({ src: 'store', saw: 0, srcNode: node, cargo: c, n: Math.min(cap(c), need, avail(c)), taken: 0, dst: { kind: 'truck', truck: t } });
      }
      const sw = c === 'plank' && d.road ? bestSaw(Math.min(4, need)) : null;
      if (sw) return book({ src: 'saw', saw: sw.i, srcNode: sw.node, cargo: c, n: Math.min(16, need, free(sw)), taken: 0, dst: { kind: 'truck', truck: t } });
    }
    // keep the stalls stocked, the emptiest first
    let st: Stall | null = null, stallNeed = 3;
    for (const s of this.stalls) {
      const n = 14 - s.stock.count - s.incoming;
      if (n > stallNeed) {
        stallNeed = n;
        st = s;
      }
    }
    if (st) {
      if (this.yard && avail('plank') >= 4) return book({ src: 'store', saw: 0, srcNode: 7, cargo: 'plank', n: Math.min(16, stallNeed, avail('plank')), taken: 0, dst: { kind: 'stall', stall: st } });
      const sw = bestSaw(4);
      if (sw) return book({ src: 'saw', saw: sw.i, srcNode: sw.node, cargo: 'plank', n: Math.min(16, stallNeed, free(sw)), taken: 0, dst: { kind: 'stall', stall: st } });
    }
    // feed the factory
    const F = this.factory;
    if (F.on && F.intake && avail('plank') >= 5) {
      const need = 32 - F.intake.count - F.incoming;
      if (need >= 8) return book({ src: 'store', saw: 0, srcNode: 9, cargo: 'plank', n: Math.min(16, need, avail('plank')), taken: 0, dst: { kind: 'factory' } });
    }
    // clear the starter saw's pile into the warehouse
    const full = this.yard && this.storeRoom() > 16 ? bestSaw(8) : null;
    if (full) return book({ src: 'saw', saw: full.i, srcNode: full.node, cargo: 'plank', n: Math.min(16, free(full)), taken: 0, dst: { kind: 'store' } });
    return null;
  }

  /** Give back what a job booked but could not pick up. */
  private unbook(j: LiftJob, left: number) {
    if (j.src === 'store') this.resv[j.cargo] = Math.max(0, this.resv[j.cargo] - left);
    else if (j.src === 'pile') {
      this.resv.log = Math.max(0, this.resv.log - left);
      this.keep += left;
    } else this.saws[j.saw].resv = Math.max(0, this.saws[j.saw].resv - left);
    if (j.dst.kind === 'truck') j.dst.truck.reserved = Math.max(0, j.dst.truck.reserved - left);
    if (j.dst.kind === 'stall') j.dst.stall.incoming = Math.max(0, j.dst.stall.incoming - left);
    if (j.dst.kind === 'factory') this.factory.incoming = Math.max(0, this.factory.incoming - left);
  }

  private dstNode(j: LiftJob) {
    const d = j.dst;
    if (d.kind === 'stall') return d.stall.node;
    if (d.kind === 'factory') return 16;
    if (d.kind === 'store') return j.cargo === 'log' ? 18 : 6;
    return d.truck.dock.node;
  }

  private routeTo(l: Lift, node: number) {
    l.path = [];
    let at = l.node;
    let guard = 0;
    while (at !== node && guard++ < 30) {
      at = NEXT[at][node];
      if (at < 0) break;
      l.path.push(at);
    }
  }

  /** drive along the stops; true once at the last one and facing its way */
  private drive(l: Lift, dt: number) {
    const id = l.path[0];
    if (id === undefined) {
      const face = NODES[l.node].face;
      if (!face) return true;
      const want = Math.atan2(face.x - l.pos.x, face.z - l.pos.z);
      l.yaw = dampAngle(l.yaw, want, 6, dt);
      return Math.abs(Math.atan2(Math.sin(want - l.yaw), Math.cos(want - l.yaw))) < 0.25;
    }
    const to = NODES[id].p;
    const dx = to.x - l.pos.x, dz = to.z - l.pos.z, len = Math.hypot(dx, dz);
    if (len < 0.2) {
      l.node = id;
      l.path.shift();
      return false;
    }
    const want = Math.atan2(dx, dz);
    l.yaw = dampAngle(l.yaw, want, 6, dt);
    const diff = Math.abs(Math.atan2(Math.sin(want - l.yaw), Math.cos(want - l.yaw)));
    const sp = (diff > 1.0 ? 1.0 : 4.6) * Math.min(1, len / 1.5 + 0.4);
    const step = Math.min(len, sp * dt);
    l.pos.x += (dx / len) * step;
    l.pos.z += (dz / len) * step;
    for (const w of l.wheels) w.rotation.x += step / 0.3;
    return false;
  }

  private updateLifts(dt: number) {
    for (const l of this.lifts) {
      l.t += dt;
      const parked = this.drive(l, dt);
      const j = l.job;
      if (!j) {
        if (l.t > 0.4) {
          l.t = 0;
          l.job = this.planJob();
          const home = this.yard ? PARK : 0;
          if (l.job) {
            l.phase = 'toSrc';
            this.routeTo(l, l.job.srcNode);
          } else if (l.node !== home && !l.path.length) this.routeTo(l, home);
        }
      } else if (parked && l.t > 0.08) {
        l.t = 0;
        if (l.phase === 'toSrc') l.phase = 'loading';
        if (l.phase === 'loading') this.loadLift(l, j);
        else if (l.phase === 'toDst') l.phase = 'unloading';
        if (l.phase === 'unloading' && l.job) this.unload(l, l.job);
      }
      const up = l.load.count && l.phase !== 'loading' && l.phase !== 'unloading';
      l.carriage.position.y = damp(l.carriage.position.y, up ? 0.5 : 0.14, 6, dt);
      l.g.position.copy(l.pos);
      l.g.rotation.y = l.yaw;
    }
  }

  /** take one plank or crate onto the forks; once full (or nothing is left) set off */
  private loadLift(l: Lift, j: LiftJob) {
    let got = false;
    if (j.taken < j.n) {
      if (j.src === 'saw') {
        const e = this.saws[j.saw].out.pop();
        if (e) {
          this.hop(e.m, l.load, 'plank', 0.2, 0.5);
          got = true;
        }
      } else if (j.src === 'pile') {
        if (this.logPile > 0) {
          this.logPile--;
          const m = itemMesh('log');
          m.position.set(LOG_DROP.x + 2.4, 0.6, LOG_DROP.z);
          this.scene.add(m);
          this.hop(m, l.load, 'log', 0.3, 0.6);
          got = true;
        }
      } else if ((j.cargo === 'plank' ? this.store.planks : this.store.goods) > 0) {
        if (j.cargo === 'plank') this.store.planks--;
        else this.store.goods--;
        const k: Kind = j.cargo === 'plank' ? 'plank' : 'crate';
        const m = itemMesh(k);
        m.position.copy(l.pos).setY(1.6);
        this.scene.add(m);
        this.hop(m, l.load, k, 0.2, 0.4);
        got = true;
      }
      if (got) {
        j.taken++;
        if (j.src === 'store') this.resv[j.cargo] = Math.max(0, this.resv[j.cargo] - 1);
        else if (j.src === 'pile') this.resv.log = Math.max(0, this.resv.log - 1);
        else this.saws[j.saw].resv = Math.max(0, this.saws[j.saw].resv - 1);
      }
    }
    if (got) return;
    if (j.taken < j.n) {
      this.unbook(j, j.n - j.taken);
      j.n = j.taken;
    }
    if (!l.load.count) {
      l.job = null;
      l.phase = 'idle';
    } else {
      l.phase = 'toDst';
      this.routeTo(l, this.dstNode(j));
    }
  }

  private unload(l: Lift, j: LiftJob) {
    const d = j.dst;
    let target: Stack | null = null;
    if (d.kind === 'stall') target = d.stall.stock.room > 0 ? d.stall.stock : null;
    else if (d.kind === 'factory') target = this.factory.intake && this.factory.intake.room > 0 ? this.factory.intake : null;
    else if (d.kind === 'truck') {
      const t = d.truck;
      if (t.state === 'load' && t.bed.count < t.want) target = t.bed;
      else {
        // the truck left: take the rest back to the warehouse (or the stall)
        t.reserved = 0;
        j.dst = this.yard ? { kind: 'store' } : { kind: 'stall', stall: this.stalls[0] };
        if (j.dst.kind === 'stall') j.dst.stall.incoming += l.load.count;
        this.routeTo(l, this.dstNode(j));
        l.phase = 'toDst';
        return;
      }
    }
    const e = l.load.pop();
    if (!e) {
      l.job = null;
      l.phase = 'idle';
      return;
    }
    if (d.kind === 'store' && e.k === 'log') {
      // logs a log truck did not wait for go back on the pile
      this.logPile++;
      e.m.removeFromParent();
    } else if (d.kind === 'store') {
      if (this.storeRoom() > 0) {
        if (e.k === 'crate') this.store.goods++;
        else this.store.planks++;
        e.m.removeFromParent();
      } else {
        // the warehouse is full: take it to the stall instead
        l.load.addNow(e.k, e.m);
        j.dst = { kind: 'stall', stall: this.stalls[0] };
        this.stalls[0].incoming += l.load.count;
        this.routeTo(l, this.stalls[0].node);
        l.phase = 'toDst';
      }
    } else if (target) {
      this.hop(e.m, target, e.k, 0.3, 0.9);
      if (d.kind === 'truck') d.truck.reserved = Math.max(0, d.truck.reserved - 1);
      if (d.kind === 'stall') d.stall.incoming = Math.max(0, d.stall.incoming - 1);
      if (d.kind === 'factory') this.factory.incoming = Math.max(0, this.factory.incoming - 1);
    } else l.load.addNow(e.k, e.m);
    if (!l.load.count) {
      l.job = null;
      l.phase = 'idle';
    }
  }

  /* ---------------------------------------------------------------- the crew bus */

  private updateBus(dt: number) {
    if (!this.bus) {
      const waiting = this.workers.filter((w) => w.riding);
      if (!waiting.length) return;
      const b = buildBus();
      const pos = V(72, 13.4);
      b.g.position.copy(pos);
      b.g.rotation.y = Math.PI;
      this.scene.add(b.g);
      this.bus = { g: b.g, pos, head: Math.PI, wheels: b.wheels, path: [BUS_STOP.clone()], state: 'in', riders: waiting.slice(0, 10), t: 0 };
    }
    const bus = this.bus;
    const to = bus.path[0];
    if (to) {
      const dx = to.x - bus.pos.x, dz = to.z - bus.pos.z, len = Math.hypot(dx, dz);
      if (len < 0.1) bus.path.shift();
      else {
        const sp = Math.min(8, len * 1.5 + 0.5);
        const step = Math.min(len, sp * dt);
        bus.pos.x += (dx / len) * step;
        bus.pos.z += (dz / len) * step;
        bus.head = dampAngle(bus.head, Math.atan2(-dz, dx), 4, dt);
        for (const w of bus.wheels) w.rotation.z -= step / 0.45;
      }
    } else if (bus.state === 'in') {
      bus.state = 'drop';
      bus.t = 0;
      if (near(this.pos, bus.pos, 25)) this.fort.sfx.horn();
    } else if (bus.state === 'drop') {
      bus.t += dt;
      if (bus.t > 0.35) {
        bus.t = 0;
        const w = bus.riders.shift();
        if (w) {
          w.riding = false;
          w.arriving = true;
          w.pos.set(bus.pos.x - 1.5, 0, bus.pos.z + 1.0);
          w.rig.root.visible = true;
          this.vfx.sparks(w.pos.clone().setY(1.2), 6, 2, 0x7ad36b);
        } else {
          bus.state = 'out';
          bus.path = [V(32, 13.4), V(30, 11.5), V(33, 10.2), V(76, 10.2)];
        }
      }
    } else {
      this.scene.remove(bus.g);
      this.bus = null;
      return;
    }
    bus.g.position.copy(bus.pos);
    bus.g.rotation.y = bus.head;
  }

  /* ---------------------------------------------------------------- workers */

  private walk(w: { pos: THREE.Vector3; yaw: number; detour?: number; id?: number }, to: THREE.Vector3, speed: number, dt: number) {
    const dx = to.x - w.pos.x, dz = to.z - w.pos.z, len = Math.hypot(dx, dz);
    if (len < 0.12) return 0;
    const step = Math.min(len, speed * dt);
    let ux = dx / len, uz = dz / len;
    if (w.detour && w.detour > 0) {
      // step round whatever is in the way, turning the same side each time
      w.detour -= dt;
      const a = ((w.id ?? 0) % 2 ? 1 : -1) * 1.1, c = Math.cos(a), sn = Math.sin(a);
      [ux, uz] = [ux * c - uz * sn, ux * sn + uz * c];
    }
    const x0 = w.pos.x, z0 = w.pos.z;
    w.pos.x += ux * step;
    w.pos.z += uz * step;
    this.collide(w.pos);
    const moved = Math.hypot(w.pos.x - x0, w.pos.z - z0);
    if (w.detour !== undefined && moved < step * 0.35 && step > 1e-3) w.detour = 0.7;
    w.yaw = dampAngle(w.yaw, moved > 1e-4 ? Math.atan2(w.pos.x - x0, w.pos.z - z0) : Math.atan2(ux, uz), 10, dt);
    return speed;
  }

  /** is a point close enough to the camera's view to be worth drawing and animating? */
  private inView(p: THREE.Vector3, r = 34) {
    return Math.abs(p.x - this.camTarget.x) < r && Math.abs(p.z - this.camTarget.z) < r;
  }

  /** drop carried logs at the saw or the log pile, one at a time */
  private dropLogs(w: Worker, dt: number) {
    const goal = this.logGoal(w.pos);
    const sw = goal >= 0 ? this.saws[goal] : null;
    // stand beside the stack on the forest side, not on it; each worker has their own spot
    let spot: THREE.Vector3;
    if (!sw) spot = V(LOG_DROP.x + 0.6 + ((w.id % 4) - 1.5) * 0.66, LOG_DROP.z - 1.3 - (Math.floor(w.id / 4) % 3) * 0.66);
    else if (sw.axis === 'x') spot = V(sw.inPos.x - 0.9 + ((w.id % 4) - 1.5) * 0.66, sw.inPos.z - 1.25 - (Math.floor(w.id / 4) % 3) * 0.66);
    else spot = V(sw.inPos.x - 1.25 - (Math.floor(w.id / 4) % 2) * 0.6, sw.inPos.z - 0.3 + (w.id % 4) * 0.55);
    const sp = this.walk(w, spot, 3.3, dt);
    if (!sp) {
      const pad = sw ? sw.inPos : LOG_DROP;
      w.yaw = dampAngle(w.yaw, Math.atan2(pad.x - w.pos.x, pad.z - w.pos.z), 10, dt);
      w.hitT += dt;
      if (w.hitT > 0.12) {
        w.hitT = 0;
        if (!sw) {
          const e = w.carry.pop();
          if (e) this.toPile(e.m);
        } else if (sw.in.room > 0) {
          const e = w.carry.pop();
          if (e) this.hop(e.m, sw.in, 'log');
        } else if (sw.i === 0 && this.spare < this.spareMeshes.length) {
          const e = w.carry.pop();
          if (e) this.toSpare(e.m);
        } else w.status = 'SAW FULL';
      }
    }
    return sp;
  }

  /** a log flies onto the spare pile beside the starter saw */
  private toSpare(m: THREE.Mesh) {
    const from = new THREE.Vector3();
    m.getWorldPosition(from);
    this.scene.attach(m);
    this.spare++;
    this.flyers.push({ m, from, to: () => SPARE.clone().setY(0.5), t: 0, dur: 0.35, h: 1.0, done: () => m.removeFromParent() });
  }

  /** the nearest felled log no one else is fetching */
  private nearestLoose(from: THREE.Vector3, within = 1e9) {
    let best: Loose | null = null, bd = within;
    for (const l of this.loose) {
      if (l.claimed) continue;
      const d = Math.abs(l.pos.x - from.x) + Math.abs(l.pos.z - from.z);
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    return best;
  }

  private updateWorkers(dt: number) {
    this.freeHands = 0;
    for (const w of this.workers) if ((w.job === 'hauler' || w.job === 'sawyer') && w.idleT > 0.5) this.freeHands++;
    for (const w of this.workers) {
      if (w.riding) continue;
      let sp = 0;
      w.status = '';
      if (w.job !== 'staff') w.rig.work = 0;
      if (w.arriving) {
        sp = this.walk(w, w.home, 3.4, dt);
        if (!sp) w.arriving = false;
      } else if (w.job === 'sawyer') sp = this.updateSawyer(w, dt);
      else if (w.job === 'jack') sp = this.updateJack(w, dt);
      else if (w.job === 'hauler') sp = this.updateHauler(w, dt);
      else if (w.job === 'porter') sp = this.updatePorter(w, dt);
      else {
        // clerks, sawyers and factory workers keep to their posts
        sp = this.walk(w, w.home, 2.5, dt);
        if (!sp) w.yaw = dampAngle(w.yaw, w.face, 8, dt);
        if (w.job === 'clerk') w.rig.work = this.customers.some((c) => !c.leaving && c.got < c.want) ? 1 : 0;
        if (w.job === 'staff' && w.phase === 'wait') w.status = 'NO PLANKS';
      }
      const seen = this.inView(w.pos);
      w.rig.root.visible = seen;
      // workers out of sight are not animated
      if (seen) animateRig(w.rig, w.st, sp, 3.4, w.carry.count > 0, dt);
      w.rig.root.position.copy(w.pos);
      w.rig.root.rotation.y = w.yaw;
      w.idleT = w.status ? w.idleT + dt : 0;
      if (w.idleT > 1.2 && seen) {
        w.tag ??= new Tag(this.scene, 1.5);
        w.tag.draw(w.status, null, '#ffd25a');
        w.tag.sprite.position.set(w.pos.x, 2.55, w.pos.z);
        w.tag.sprite.visible = true;
      } else if (w.tag) w.tag.sprite.visible = false;
    }
    this.spread();
  }

  /** nudge workers who stand too close apart, so they never stand inside each other */
  private spread() {
    const ws = this.workers.filter((w) => !w.riding);
    for (let i = 0; i < ws.length; i++)
      for (let j = i + 1; j < ws.length; j++) {
        const a = ws[i].pos, b = ws[j].pos;
        const dx = b.x - a.x, dz = b.z - a.z;
        if (Math.abs(dx) > 0.6 || Math.abs(dz) > 0.6) continue;
        const d = Math.hypot(dx, dz);
        if (d >= 0.6) continue;
        const push = (0.6 - d) / 2, nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
        ws[i].rig.root.position.copy(a);
        ws[j].rig.root.position.copy(b);
      }
  }

  /** take a felled log lying nearby into a worker's arms */
  private grab(w: Worker, within: number, dt: number) {
    let l = w.loot;
    if (l && (!this.loose.includes(l) || w.carry.room <= 0)) {
      l.claimed = false;
      l = w.loot = null;
    }
    if (!l && w.carry.room > 0) {
      l = this.nearestLoose(w.pos, within);
      if (l) {
        l.claimed = true;
        w.loot = l;
      }
    }
    if (!l) return -1;
    const sp = this.walk(w, l.pos, 3.4, dt);
    if (near(w.pos, l.pos, 1.2)) {
      this.loose.splice(this.loose.indexOf(l), 1);
      this.hop(l.m, w.carry, 'log');
      w.loot = null;
    }
    return sp;
  }

  /** let go of a felled log this worker meant to fetch */
  private letGo(w: Worker) {
    if (w.loot) w.loot.claimed = false;
    w.loot = null;
  }

  /** can the saws take more logs right now (the starter saw's stack, its spare pile, or the timber works' log pile)? */
  private roomForLogs() {
    return this.yard || this.saws.some((sw) => sw.in.room > 0) || this.spare < this.spareMeshes.length;
  }

  private updateJack(w: Worker, dt: number) {
    let sp = 0;
    if (w.phase === 'go') {
      // felled logs nearby come first, as long as the saws have room for them
      if (!w.tree && w.carry.room > 0 && this.roomForLogs() && !this.freeHands && this.nearestLoose(w.pos, 12)) {
        w.phase = 'collect';
        return 0;
      }
      if (!w.tree || w.tree.state !== 'stand') {
        if (w.tree) w.tree.claimed = false;
        w.tree = this.nearestTree(w.pos, true)?.tree ?? null;
        if (w.tree) w.tree.claimed = true;
      }
      if (w.tree) {
        const t = w.tree, a = Math.atan2(w.pos.x - t.x, w.pos.z - t.z);
        sp = this.walk(w, V(t.x + Math.sin(a) * 1.1, t.z + Math.cos(a) * 1.1), 3.3, dt);
        if (!sp) w.phase = 'chop';
      } else {
        // every pine is down or taken: wait at camp until they grow back (or a new grove is bought)
        if (w.carry.count && this.roomForLogs()) w.phase = 'deliver';
        sp = this.walk(w, w.home, 3.0, dt);
        if (!sp) {
          w.status = 'NO TREES';
          w.yaw = dampAngle(w.yaw, w.face, 8, dt);
        }
      }
    } else if (w.phase === 'chop') {
      const t = w.tree;
      if (!t) w.phase = 'go';
      else if (t.state === 'stand') {
        w.rig.work = this.crewSaws ? 2 : 1.1;
        w.yaw = dampAngle(w.yaw, Math.atan2(t.x - w.pos.x, t.z - w.pos.z), 10, dt);
        w.hitT += dt;
        if (w.hitT > (this.crewSaws ? 0.38 : 0.9)) {
          w.hitT = 0;
          this.hit(t, 1, w.pos, this.crewSaws, false);
        }
      } else if (t.state === 'stump') {
        t.claimed = false;
        w.tree = null;
        // when the saws are backed up, leave the logs lying and fell the next pine
        w.phase = this.roomForLogs() && !this.freeHands ? 'collect' : 'go';
      }
    } else if (w.phase === 'collect') {
      sp = this.grab(w, 10, dt);
      if (sp < 0) {
        sp = 0;
        this.letGo(w);
        w.phase = w.carry.count ? 'deliver' : 'go';
      }
    } else {
      sp = this.dropLogs(w, dt);
      if (!w.carry.count) w.phase = 'go';
    }
    return sp;
  }

  private updateHauler(w: Worker, dt: number) {
    let sp = 0;
    if (w.phase === 'collect') {
      sp = w.carry.count || this.roomForLogs() ? this.grab(w, 1e9, dt) : -1;
      if (sp < 0) {
        this.letGo(w);
        if (w.carry.count) w.phase = 'deliver';
        sp = w.carry.count ? 0 : this.walk(w, w.home, 3.0, dt);
        if (!sp && !w.carry.count) w.status = this.roomForLogs() ? 'NO LOGS' : 'SAW FULL';
      }
    } else {
      sp = this.dropLogs(w, dt);
      if (!w.carry.count) w.phase = 'collect';
    }
    return sp;
  }

  /** A sawyer minds their sawmill; when it has had no logs for a while they fetch felled logs for it. */
  private updateSawyer(w: Worker, dt: number) {
    let sp = 0;
    const m = this.mills[w.slot];
    if (w.phase === 'post') {
      sp = this.walk(w, w.home, 2.5, dt);
      if (!sp) w.yaw = dampAngle(w.yaw, w.face, 8, dt);
      // they tend the mill between logs too: only a mill that has stood empty a while leaves them idle
      w.rig.work = m && m.idle < 3 ? 0.8 : 0;
      const starving = m && m.idle >= 3 && this.logPile - this.keep - this.resv.log <= 0 && !this.logBelt?.items.length;
      if (starving) {
        w.hitT += dt;
        if (!sp) w.status = 'NO LOGS';
        if (w.hitT > 4 && this.nearestLoose(w.pos)) {
          w.hitT = 0;
          w.phase = 'collect';
        }
      } else w.hitT = 0;
    } else if (w.phase === 'collect') {
      sp = this.grab(w, 1e9, dt);
      if (sp < 0 || w.carry.count >= 4) {
        sp = Math.max(0, sp);
        this.letGo(w);
        w.phase = w.carry.count ? 'deliver' : 'post';
      }
    } else {
      sp = this.dropLogs(w, dt);
      if (!w.carry.count) w.phase = 'post';
    }
    return sp;
  }

  private updatePorter(w: Worker, dt: number) {
    let sp = 0;
    const stall = this.stalls[w.slot] ?? this.stalls[0];
    if (w.phase === 'fetch') {
      // pick the saw with the most planks to spare, and stick with it until loaded
      let sw = this.saws[w.aim];
      if (!sw || (sw.out.count - sw.resv <= 0 && !w.carry.count)) {
        sw = this.saws.reduce((a, b) => (b.out.count - b.resv > a.out.count - a.resv ? b : a));
        w.aim = sw.i;
      }
      sp = this.walk(w, sw.outPos, 3.4, dt);
      if (near(w.pos, sw.outPos, 0.9)) {
        w.hitT += dt;
        if (w.hitT > 0.08) {
          w.hitT = 0;
          const e = w.carry.room > 0 && sw.out.count - sw.resv > 0 ? sw.out.pop() : null;
          if (e) this.hop(e.m, w.carry, 'plank', 0.2, 0.6);
          else if (w.carry.count >= 4 || (w.carry.count && !sw.in.count && !sw.busy)) w.phase = 'deliver';
        }
      }
    } else {
      sp = this.walk(w, stall.padPos, 3.4, dt);
      if (near(w.pos, stall.padPos, 0.9)) {
        const e = stall.stock.room > 0 ? w.carry.pop() : null;
        if (e) this.hop(e.m, stall.stock, 'plank', 0.25, 0.8);
        if (!w.carry.count) w.phase = 'fetch';
      }
    }
    return sp;
  }

  /* ---------------------------------------------------------------- flying items */

  private updateFlyers(dt: number) {
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt;
      if (f.t < 0) continue;
      const u = Math.min(1, f.t / f.dur);
      f.m.position.lerpVectors(f.from, f.to(), u);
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
    this.light.position.set(this.camTarget.x - 9, 22, this.camTarget.z + 8);
    this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
  }

  /** the next thing to aim for: a tutorial step, or the cheapest price tile on show */
  private goal(): { text: string; at: THREE.Vector3 | null; prog: number | null; num: number } {
    if (this.tut < 4) {
      const at = [
        this.nearestTree(this.pos)?.pos ?? null,
        this.saws[0].inPos,
        this.saws[0].out.count ? this.saws[0].outPos : this.stalls[0].padPos,
        this.stalls[0].stock.count < 4 ? this.saws[0].outPos : null,
      ][this.tut];
      return { text: TUTORIAL[this.tut], at, prog: this.tut === 3 ? Math.min(1, this.stats.sold / 12) : null, num: this.tut + 1 };
    }
    let best: BuyPad | null = null, name = '', text = '';
    for (const it of this.items) {
      const p = it.pad;
      if (p?.group.visible && (!best || p.left < best.left)) {
        best = p;
        name = this.padTitle(it);
        text = it.text;
      }
    }
    const bought = this.items.reduce((a, it) => a + it.n, 0);
    if (!best) return { text: 'The timber works are complete. Keep the saws singing!', at: null, prog: null, num: 5 + bought };
    return { text: `${name}: ${text}`, at: best.pos, prog: best.paid / best.cost, num: 5 + bought };
  }

  private updateHud(dt: number) {
    const h = this.fort.hud;
    h.tick(dt);
    h.setCoins(this.wallet);
    const g = this.goal();
    h.setQuest(g.num, g.text, g.prog);
    if (this.moodEl && this.moodFill && this.moodN) {
      const pct = Math.round(this.sat * 100);
      this.moodFill.style.width = `${pct}%`;
      this.moodFill.style.background = `hsl(${this.sat * 115}, 70%, 50%)`;
      this.moodN.textContent = `${pct}%`;
      this.moodEl.classList.toggle('low', this.sat < 0.35);
    }
    if (this.worksEl && this.frame % 10 === 0) {
      const rows: [string, string][] = [
        ['WORKERS', `${this.workers.length}/${MAX_WORKERS}`],
        ['FORKLIFTS', `${this.lifts.length}/20`],
        ['SAWS', `${this.saws.length + this.mills.length}/14`],
        ['STALLS', `${this.stalls.length}/${MAX_STALLS}`],
      ];
      if (this.yard) rows.push(['WAREHOUSE', `${this.store.cap - this.storeRoom()}/${this.store.cap}`], ['LOG PILE', `${this.logPile}`]);
      const html = rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
      if (html !== this.worksKey) {
        this.worksKey = html;
        this.worksEl.innerHTML = html;
      }
    }
    const at = g.at;
    const mk = this.marker;
    mk.arrow.visible = mk.ring.visible = !!at;
    if (at) {
      mk.arrow.position.set(at.x, 1.4 + Math.abs(Math.sin(this.time * 3.5)) * 0.45 + (this.tut === 0 ? 4.5 : 0), at.z);
      mk.arrow.rotation.y = this.time * 1.5;
      mk.ring.position.set(at.x, 0.09, at.z);
      mk.ring.visible = Math.hypot(at.x - this.pos.x, at.z - this.pos.z) > 1.4;
      const p = at.clone().setY(1).project(this.camera);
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
      const lv: Record<string, number> = {};
      for (const it of this.items) if (it.n) lv[it.id] = it.n;
      localStorage.setItem(
        SAVE,
        JSON.stringify({
          v: 2, t: Date.now(), lv, tut: this.tut, wallet: Math.floor(this.wallet), sold: this.stats.sold, sat: Math.round(this.sat * 100) / 100,
          store: [this.store.planks, this.store.goods], logs: this.logPile, spare: this.spare,
        }),
      );
    } catch {
      /* no storage: progress lasts this visit */
    }
  }

  private load() {
    type Save = { done?: string[]; lv?: Record<string, number>; tut?: number; wallet?: number; sold?: number; sat?: number; store?: number[]; logs?: number; spare?: number };
    let s: Save | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s) return;
    let lv = s.lv ?? {};
    let tut = s.tut ?? 0;
    if (!s.lv && s.done) {
      // the first version kept a list of finished goals
      const done = new Set(s.done);
      lv = {};
      for (const id of done) {
        if (/^jack\d?$/.test(id)) lv.jack = (lv.jack ?? 0) + 1;
        else if (!['chop', 'saw', 'sell', 'cash', 'end'].includes(id)) lv[id] = 1;
      }
      tut = done.has('cash') ? 4 : done.has('sell') ? 3 : done.has('saw') ? 2 : done.has('chop') ? 1 : 0;
    }
    this.tut = Math.min(4, tut);
    for (const it of this.items) {
      const n = Math.min(it.max, lv[it.id] ?? 0);
      for (let i = 0; i < n; i++) this.buyItem(it, true);
    }
    this.wallet = s.wallet ?? 0;
    this.stats.sold = s.sold ?? 0;
    this.sat = s.sat ?? 0.7;
    if (this.yard && s.store) {
      this.store.planks = Math.min(this.store.cap, s.store[0] ?? 0);
      this.store.goods = Math.min(this.store.cap - this.store.planks, s.store[1] ?? 0);
    }
    if (this.yard) this.logPile = s.logs ?? 0;
    this.spare = Math.min(this.spareMeshes.length, s.spare ?? 0);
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
