/**
 * River Landing: stand on the jetty and steer the hook through the river to catch fish, sell them
 * at the tables by the road, and grow the landing into a fishery with fishers, carriers, net boats,
 * a fish belt, a smokehouse, an ice house and vans. Something very old lives in the deep water.
 */
import * as THREE from 'three';
import { SHADOW } from '../game/device';
import type { Stage } from '../game/stage';
import { Stack, itemMesh, type FishKind, type Kind } from '../game/items';
import { buildHouse, type HouseLook } from '../game/nature';
import { buildWorker, animateRig, FOLK, MINER, PLAYER, roleOf, type Look, type Rig } from '../game/characters';
import { BuyPad } from '../game/pads';
import { buildPad, buildGoalArrow } from '../game/models';
import { groundPlane } from '../game/world';
import { Vfx, waterMaterial } from '../game/vfx';
import { Batcher } from '../game/batch';
import { purse } from '../game/purse';
import { mat, rbox, clamp, damp, lerp, dampAngle, rand, pick, seeded } from '../game/util';
import { V, Tag, Belt, buildTruck, pineParts, firTint, dressTraveller, signBoard, type TruckType } from '../forest/models';
import { buildRoads, walkIn, walkOut, atKerb, wayIn, wayOut, wayPast, CROSSING } from './roads';
import { Traffic, type Ride } from '../game/roads';
import { Works, DEPOT, DEPOT_PAD, PLANTS, WX, buildShelter, type Good, type Order } from './works';
import {
  FISH, swimmer, tintedSkin, buildJetty, buildCrateBox, buildFishTable, buildBoat, buildPunt, buildTrawler, buildSmokehouse, buildIceHouse, buildHook, buildRod,
  windowMat,
} from './models';
import { CHAPTERS, Village, buildChest, type TaskId } from './village';

const SAVE = location.search.includes('debug') ? 'sf.river.debug' : 'sf.river';
const near = (a: THREE.Vector3, b: THREE.Vector3, r = 1.15) => Math.hypot(a.x - b.x, a.z - b.z) < r;

/* ------------------------------------------------------------------ the map: the river runs along x, north of the bank */

const BANK = -7;
const FAR = -36;
const WATER_Y = -0.28;
/** the player's jetty and where the line is cast from */
const CAST = V(0, -11.8);
const LINE0 = V(0, -13);
/** the fishers' jetties, two people on each */
const FJ = [-7, -13, -19, -25, -31];
/** the boats' piers */
const BJ = [10, 17, 24, 31];
const CRATE_Z = -5.7;
const MAIN_Z = -3.6;
const TURN_X = 3;
const BELT_Z = 4;
const TABLE = (i: number) => V(6 + 2.9 * i, 5.6);
const MAX_TABLES = 10;
const WALK_Z = 10.2;
/** where new workers come walking up the footpath */
const ARRIVE = () => V(20.2, 46);
const ICE = V(38.6, 4.2);
const ICE_PAD = V(37.6, 8);
const BAY = (i: number) => V(36, 13.8 + 3 * i);
const DROP = V(-2.2, -5.2);
const MAX_FISHERS = 20, MAX_CARRIERS = 16;
/** the first ten fish from the jetties, the rest from punts moored off the ends of them */
const PUNT_Z = -13.3;

const VANS: TruckType[] = [
  { name: 'FISH VAN', want: 12, len: 4.7, body: 0x2f7fb0, pat: 110, cargo: 'good', box: true, model: 'french', size: 4.7, sign: 'FRESH FISH' },
  { name: 'ICE LORRY', want: 26, len: 6.6, body: 0xe8eef0, pat: 170, cargo: 'good', box: true, model: 'lct07', size: 6, sign: 'ICE & FISH' },
  { name: 'HARBOUR TRUCK', want: 48, len: 8.8, body: 0x2f8f6a, pat: 250, cargo: 'good', box: true, model: 'lct95', size: 6, sign: 'HARBOUR CO' },
];
const FISHER: Look = { ...MINER, vest: 0x2f7fb0, hat: 0xf2d24a, shirt: 0x49606e, as: 'fisher' };

/** how far a swimming fish rolls its flank towards the camera, so you can tell what it is from above */
const LEAN = 0.35;

interface Swim {
  k: FishKind;
  m: THREE.Mesh;
  p: THREE.Vector3;
  yaw: number;
  want: number;
  turnT: number;
  zone: number;
  /** on the hook: how far behind it */
  held: number;
  king?: boolean;
  /** hunts whatever is on your hook, and can be landed on a strong line */
  shark?: { left: number; fed: boolean; warned: boolean };
  /** how big it grew, against the usual */
  size: number;
  /** the golden fish: darts away, then tires */
  gold?: { dash: number; tired: number; left: number };
  /** came with a shoal: goes when the frenzy is over */
  extra?: boolean;
  /** hooked in a frenzy: does not fight */
  calm?: boolean;
}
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
interface Crate {
  pos: THREE.Vector3;
  stock: Stack;
  resv: number;
  belt: Belt | null;
  beltS: number;
  t: number;
}
interface Table {
  pos: THREE.Vector3;
  stock: Stack;
  beltS: number;
}
interface Customer {
  table: Table;
  /** the way still to walk: in to the market, or home and out of sight */
  path: THREE.Vector3[];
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
  /** a particular fish, or null for any */
  only: FishKind | null;
  /** will ask for one kind on reaching the table, if there is a choice */
  fussy: boolean;
  got: number;
  worth: number;
  carry: Stack;
  leaving: boolean;
  t: number;
}
interface Fisher {
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt: number };
  path: THREE.Vector3[];
  crate: Crate;
  punt: boolean;
  float: THREE.Object3D;
  rod: THREE.Object3D;
  t: number;
}
interface Carrier {
  id: number;
  rig: Rig;
  pos: THREE.Vector3;
  yaw: number;
  st: { walk: number; amt: number };
  carry: Stack;
  src: Crate | 'store' | 'goods' | null;
  dst: Table | Van | Order | 'store' | null;
  /** the one kind this armful is for, or null for any */
  k: FishKind | null;
  n: number;
  t: number;
  wait: number;
}
interface Boat {
  g: THREE.Group;
  net: THREE.Group;
  load: Stack;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  yaw: number;
  path: THREE.Vector3[];
  state: 'out' | 'unload';
  /** a trawler: a far bigger catch, from deeper water */
  big: boolean;
  crate: Crate;
  t: number;
}
interface Van {
  ride: Ride;
  g: THREE.Group;
  type: TruckType;
  pos: THREE.Vector3;
  bay: number;
  want: number;
  got: number;
  worth: number;
  reserved: number;
  patience: number;
  max: number;
  state: 'in' | 'load' | 'out';
  tag: Tag;
  wheels: THREE.Object3D[];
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

const TUTORIAL = [
  'Walk to the end of the jetty and stop on the pad to cast your line',
  'Steer the hook into the fish',
  'Bring the hook back to the jetty to land your catch',
  'Carry the fish to the table by the road and sell 5',
];

/** fish by depth of water: near the bank, mid river, the deep channel */
const ZONES: { z0: number; z1: number; mix: [FishKind, number][] }[] = [
  { z0: -14.5, z1: -20, mix: [['roach', 0.68], ['trout', 0.32]] },
  { z0: -20, z1: -26, mix: [['roach', 0.2], ['trout', 0.4], ['salmon', 0.3], ['pike', 0.1]] },
  { z0: -26, z1: -34, mix: [['trout', 0.2], ['salmon', 0.4], ['pike', 0.25], ['sturgeon', 0.15]] },
];
/** a usual fish of each kind, in kilos */
const KILOS: Record<FishKind, number> = { roach: 0.4, trout: 1.1, salmon: 4.5, pike: 6, sturgeon: 24, smoked: 1, shark: 180, tins: 1, fillet: 1, caviar: 1 };
/** the two that fight alone: everything else lets go of the hook */
const big = (f?: Swim) => !!f && !!(f.king || f.shark);
/** what a line must hold before a shark will stay on it */
const SHARK_LINE = 3;
const GOLD = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 0.85, roughness: 0.22, emissive: 0xffa010, emissiveIntensity: 0.55, side: THREE.DoubleSide });
const roll = (mix: [FishKind, number][]) => {
  let r = Math.random();
  for (const [k, p] of mix) if ((r -= p) <= 0) return k;
  return mix[0][0];
};

export class River {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.5, 260);
  running = false;
  time = 0;
  /** coins: the same wallet in every game */
  get wallet() {
    return purse.coins;
  }
  set wallet(n: number) {
    purse.coins = n;
  }
  sat = 0.7;
  private batch = new Batcher(this.scene);
  vfx: Vfx;
  works: Works;
  traffic: Traffic;
  /** how long the landing has been open today */
  private openT = 0;
  private light: THREE.DirectionalLight;
  private water: ReturnType<typeof waterMaterial>;
  private camTarget = V(0, 0);
  private zoom = 0;
  private frame = 0;

  // the player
  pos = V(0, 0.5);
  private vel = V(0, 0);
  private yaw = Math.PI;
  private rig: Rig;
  private st = { walk: 0, amt: 0 };
  carry: Stack;
  private rod = buildRod();

  // fishing
  fishing = false;
  hook = V(0, -17);
  private hv = V(0, 0);
  private hookG = buildHook();
  private line: THREE.Line;
  private castT = 0;
  private standT = 0;
  private tension = 0;
  private surge = 0;
  private surgeT = 2;
  private safeT = 0;
  private hookTag: Tag;
  swim: Swim[] = [];
  /** fish on their way in to replace those caught */
  private due: { zone: number; t: number }[] = [];
  private caught: Swim[] = [];
  private drift: { g: THREE.Object3D; p: THREE.Vector3; v: number }[] = [];
  private reach = 8;
  private hooks = 2;
  private lineK = 1;
  private bait = 0;
  king: Swim | null = null;
  private kingDone = false;
  private trophy: THREE.Object3D | null = null;

  // surprises on the river
  private shoal: { p: THREE.Vector3; t: number; tag: Tag } | null = null;
  private shoalT = 18;
  private foam: THREE.Mesh;
  /** seconds of feeding frenzy left: twice the hooks, and the fish come to you */
  frenzy = 0;
  private goldT = 45;
  private chest: { g: THREE.Object3D; p: THREE.Vector3; held: boolean; t: number; tag: Tag } | null = null;
  private chestT = 12;
  private thief: { m: THREE.Mesh; p: THREE.Vector3; yaw: number; gone: boolean; t: number; tag: Tag } | null = null;
  private thiefSeen = false;
  private thiefSkin: THREE.MeshStandardMaterial | null = null;
  /** did you ease off for the whole of this run? */
  private slip = 0;
  private boost = 0;
  private perfects = 0;

  // what it is all for
  ch = 0;
  private c: Partial<Record<TaskId, number>> = {};
  private rec: Partial<Record<FishKind, number>> = {};
  private village: Village;
  private look: { at: THREE.Vector3; t: number } | null = null;

  // the landing
  tables: Table[] = [];
  customers: Customer[] = [];
  private crates: Crate[] = [];
  fishers: Fisher[] = [];
  private jetties = [{ x: 0, w: 0.85, z: -12.5 }];
  carriers: Carrier[] = [];
  boats: Boat[] = [];
  vans: Van[] = [];
  private bayT = [6, 14, 22];
  private bays: THREE.Object3D[] = [];
  private main: Belt | null = null;
  private side: Belt | null = null;
  private smokeS = -1;
  private smokeT = 0;
  store = new Map<FishKind, number>();
  private storeCap = 0;
  private storeResv = 0;
  private shareN = 0;
  private shelf: THREE.Mesh[] = [];
  private storeTag: Tag | null = null;
  private dropPad: THREE.Group;
  private spawnT = 1;
  private queueMax = 3;
  price = 1;
  private xferT = 0;
  private warnT = -99;
  private flyers: Flyer[] = [];
  private floats: { tag: Tag; t: number }[] = [];

  tut = 0;
  stats = { landed: 0, sold: 0, best: 0, sharks: 0 };
  private sharkT = 50;
  private sharkTag: Tag | null = null;
  items: Item[];
  private marker = buildGoalArrow();
  private saveT = 0;
  private worksKey = '';
  private el = (id: string) => document.getElementById(id)!;

  constructor(private fort: Stage) {
    const s = this.scene;
    s.background = new THREE.Color(0xb4d8e8);
    s.fog = new THREE.Fog(0xb4d8e8, 55, 135);
    s.add(new THREE.HemisphereLight(0xeaf6ff, 0x7a8a6a, 1.55));
    const sun = new THREE.DirectionalLight(0xfff0d0, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW, SHADOW);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -24;
    sc.right = sc.top = 24;
    sc.near = 1;
    sc.far = 80;
    sun.shadow.bias = -0.0004;
    s.add(sun, sun.target);
    this.light = sun;
    this.vfx = new Vfx(s);
    this.water = waterMaterial(fort.renderer);
    this.buildLand();
    this.village = new Village(s, this.vfx, () => fort.sfx.boom());
    this.traffic = new Traffic(s, VANS, wayPast);
    this.works = new Works(this);
    const stop = buildShelter();
    stop.position.set(3, 0, 28.3);
    s.add(stop);
    this.foam = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    this.foam.rotation.x = -Math.PI / 2;
    this.foam.position.y = WATER_Y + 0.05;
    this.foam.visible = false;
    s.add(this.foam);

    // the player's jetty, pad and first table
    s.add(buildJetty(BANK + 0.3, -12.9, 2.1));
    const pad = buildPad('in');
    pad.position.set(CAST.x, -0.03, CAST.z);
    s.add(pad);
    this.dropPad = buildPad('in');
    this.dropPad.position.copy(DROP);
    this.dropPad.visible = false;
    s.add(this.dropPad);
    this.addTable(0, true);

    this.rig = buildWorker(PLAYER);
    this.rig.carryMoves = true;
    s.add(this.rig.root);
    this.carry = new Stack(this.rig.carry, 6, (i, o) => o.set(((i % 2) - 0.5) * 0.12, 0.1 + i * 0.15, (i % 2) * 0.1));
    this.rig.root.add(this.rod.g);
    this.rod.g.visible = false;

    s.add(this.hookG.g);
    this.hookG.g.visible = false;
    this.line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(13 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    s.add(this.line);
    this.hookTag = new Tag(s, 2.0);
    this.hookTag.sprite.visible = false;

    ZONES.forEach((_, zi) => {
      for (let i = 0; i < [34, 26, 22][zi]; i++) this.addFish(zi, true);
    });
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 2.2, 9).rotateX(Math.PI / 2), pineParts().bark);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 6), pineParts().bark);
      b.position.set(0.1, 0.35, 0.3);
      b.rotation.z = -0.5;
      m.castShadow = b.castShadow = true;
      g.add(m, b);
      s.add(g);
      this.drift.push({ g, p: V(-40 + i * 17 + rand(-4, 4), -17 - i * 3.2, WATER_Y + 0.05), v: rand(0.7, 1.2) });
    }

    s.add(this.marker.arrow, this.marker.ring);
    this.marker.arrow.renderOrder = 5;
    this.items = this.makeItems();
    this.load();
    this.refreshPads();
    this.resize();
    addEventListener('resize', () => this.resize());
    if (location.search.includes('debug')) (window as unknown as { __river: River }).__river = this;
  }

  /* ---------------------------------------------------------------- the place */

  private buildLand() {
    const s = this.scene;
    // the south bank, the far bank, and the river bed between them
    groundPlane(s, 'grass', 280, 90, 5, BANK + 45, 0, 0xc8d8a8);
    groundPlane(s, 'grass', 220, 60, 5, FAR - 30, 0, 0xb8cc98);
    groundPlane(s, 'gravel', 220, FAR - BANK < 0 ? BANK - FAR + 4 : 34, 5, (BANK + FAR) / 2, -1.5, 0x5f7f78);
    groundPlane(s, 'sand', 86, 5.6, 2, BANK + 2.6, 0.008, 0xe8d8b0);
    groundPlane(s, 'dirt', 60, 6.4, 24, 5.6, 0.01, 0xd8c8a8);
    groundPlane(s, 'dirt', 100, 13, 24, 14.6, 0.012, 0xd0c0a0);
    groundPlane(s, 'dirt', 16, 13, -8.5, 4.5, 0.011, 0xd8c8a8);
    // the works yard, and the lorry road along the south
    groundPlane(s, 'dirt', 42, 16, 59, 1.6, 0.009, 0xd0c4ac);
    groundPlane(s, 'dirt', 68, 18, 54, 20, 0.0125, 0xc4b69a);
    buildRoads(s);
    const bank = mat(0x8a7450, 0.98);
    for (const [z, r] of [[BANK, 0.35], [FAR, -0.35]]) {
      const m = new THREE.Mesh(rbox(220, 1.7, 0.7, 0.1), bank);
      m.position.set(5, -0.86, z);
      m.rotation.x = r * 0.4;
      m.receiveShadow = true;
      s.add(m);
    }
    const w = new THREE.Mesh(new THREE.PlaneGeometry(220, BANK - FAR), this.water.m);
    this.water.m.normalMap!.repeat.set(30, 4);
    this.water.m.color.set(0x2a7f96);
    this.water.m.opacity = 0.5;
    this.water.m.roughness = 0.12;
    this.water.m.depthWrite = false;
    this.water.m.envMapIntensity = 0.75;
    w.rotation.x = -Math.PI / 2;
    w.position.set(5, WATER_Y, (BANK + FAR) / 2);
    w.receiveShadow = true;
    s.add(w);

    const r = seeded(77);
    const P = pineParts();
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 5000 && spots.length < 300; i++) {
      const x = -95 + r() * 215, z = r() < 0.5 ? FAR - 6 - r() * 34 : 40.5 + r() * 24;
      const village = z < FAR && z > FAR - 15 && x > -24 && x < 34;
      const side = r() < 0.25;
      const at: [number, number, number] = side ? [x < 5 ? -40 - r() * 40 : 62 + r() * 36, BANK + 3 + r() * 14, 0] : [x, z, 0];
      if (village || (at[1] > 40 && at[0] > 15.5 && at[0] < 25) || (at[1] > 6 && at[1] < 40) || (at[1] > -8 && at[1] < 10 && at[0] > 38 && at[0] < 82)) continue;
      if (spots.some(([a, b]) => Math.hypot(a - at[0], b - at[1]) < 2.8)) continue;
      at[2] = 0.8 + r() * 0.6;
      spots.push(at);
    }
    const tm = new THREE.InstancedMesh(P.trunk, P.bark, spots.length), lm = new THREE.InstancedMesh(P.leaves, P.needles, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    spots.forEach(([x, z, k], i) => {
      m.compose(V(x, z), q.setFromEuler(e.set(0, r() * 6, 0)), new THREE.Vector3(k, k, k));
      tm.setMatrixAt(i, m);
      lm.setMatrixAt(i, m);
      lm.setColorAt(i, firTint(c, r(), r()));
    });
    lm.castShadow = true;
    s.add(tm, lm);
    // the village across the water
    const village: [number, HouseLook][] = [
      [-18, { wall: 0xfff0d0, roof: 'rooftile', paint: 0x2f5d50, frame: true }], [-9, { wall: 0xe4eef4, roof: 'roofgrey', paint: 0x2b4a78, wing: true, w: 5.4 }],
      [1, { wall: 0xffdcb0, roof: 'thatch', paint: 0x6b2f26, frame: true, w: 5 }], [11, { wall: 0xf2f4e6, roof: 'rooftile', paint: 0x3a6a86, wing: true, w: 5.4 }],
      [21, { wall: 0xffe8c4, roof: 'roofgrey', paint: 0x7a2f2a, frame: true }], [30, { wall: 0xe8f0f0, roof: 'thatch', paint: 0x35604a }],
    ];
    village.forEach(([x, look], i) => {
      const g = buildHouse(look, windowMat);
      g.position.set(x, 0, FAR - 6 - (i % 2) * 3.4);
      g.rotation.y = (i % 3) * 0.12 - 0.1;
      s.add(g);
    });
    // reeds and stones along both banks
    const reed = mat(0x7f9a3e, 0.9), rock = mat(0x8d8f8c, 0.95);
    const rg = new THREE.ConeGeometry(0.05, 1.3, 4).translate(0, 0.5, 0), sg = new THREE.DodecahedronGeometry(0.45, 0);
    const reeds = new THREE.InstancedMesh(rg, reed, 420), rocks = new THREE.InstancedMesh(sg, rock, 90);
    for (let i = 0; i < 420; i++) {
      const cx = -60 + Math.floor(i / 10) * 3.1 + (i % 2) * 0.4, north = Math.floor(i / 10) % 2 === 0;
      const clear = !north && cx > -34 && cx < 36;
      const z = north || clear ? FAR + 0.7 + r() * 0.9 : BANK - 0.7 - r() * 0.8;
      m.compose(V(cx + r() * 1.4, z, -0.4), q.setFromEuler(e.set((r() - 0.5) * 0.3, r() * 3, (r() - 0.5) * 0.3)), new THREE.Vector3(1, 0.7 + r() * 0.7, 1));
      reeds.setMatrixAt(i, m);
    }
    for (let i = 0; i < 90; i++) {
      const k = 0.5 + r() * 0.9, north = i % 2 === 0;
      m.compose(V(-60 + r() * 130, north ? FAR + 0.4 + r() * 0.8 : BANK - 0.3 - r() * 0.4, -0.35), q.setFromEuler(e.set(r() * 3, r() * 3, 0)), new THREE.Vector3(k, k * 0.7, k));
      rocks.setMatrixAt(i, m);
    }
    reeds.castShadow = rocks.castShadow = true;
    s.add(reeds, rocks);
  }

  private addTable(i: number, instant: boolean) {
    const pos = TABLE(i);
    const g = buildFishTable();
    g.position.copy(pos);
    this.scene.add(g);
    const top = new THREE.Group();
    top.position.set(pos.x, 0.83, pos.z);
    this.scene.add(top);
    this.tables.push({ pos, stock: new Stack(top, 16, (k, o) => o.set(((k % 4) - 1.5) * 0.56, Math.floor(k / 8) * 0.14, (Math.floor((k % 8) / 4) - 0.5) * 0.46)), beltS: this.main ? this.main.sAt(V(pos.x, BELT_Z)) : 0 });
    if (!instant) this.vfx.dust(pos.clone().setY(0.5), 14, 2);
  }

  private addCrate(x: number) {
    const pos = V(x, CRATE_Z);
    const g = buildCrateBox();
    g.position.copy(pos);
    this.scene.add(g);
    const c: Crate = { pos, stock: new Stack(g, 24, (i, o) => o.set(((i % 3) - 1) * 0.42, 0.2 + Math.floor(i / 6) * 0.12, (Math.floor((i % 6) / 3) - 0.5) * 0.4)), resv: 0, belt: null, beltS: 0, t: 0 };
    this.crates.push(c);
    this.linkCrate(c);
    return c;
  }

  /** once the belt is built, every crate tips its fish onto the run beside it */
  private linkCrate(c: Crate) {
    c.belt = c.pos.x < TURN_X ? this.main : this.side;
    if (c.belt) c.beltS = c.belt.sAt(V(c.pos.x, MAIN_Z));
  }

  private addFish(zi: number, anywhere = false) {
    const Z = ZONES[zi], k = roll(Z.mix);
    const m = swimmer(k);
    // now and then a really big one
    const s = Math.random() < 0.07 ? rand(1.35, 1.6) : rand(0.82, 1.15);
    m.scale.setScalar(s);
    this.scene.add(m);
    const right = Math.random() < 0.5;
    const f: Swim = { k, m, p: V(anywhere ? rand(-24, 24) : right ? 27 : -27, rand(Z.z1, Z.z0), WATER_Y - 0.16), yaw: right ? Math.PI : 0, want: right ? Math.PI : 0, turnT: rand(1, 6), zone: zi, held: -1, size: s };
    this.swim.push(f);
    return f;
  }

  /* ---------------------------------------------------------------- the shop */

  lvl(id: string) {
    return this.items?.find((i) => i.id === id)?.n ?? 0;
  }

  private makeItems(): Item[] {
    const tut = () => this.tut >= 4;
    const has = (id: string, n = 1) => this.lvl(id) >= n;
    /** price tiles stand in a grid west of the tables */
    const slot = (c: number, r: number) => V(-3.4 - c * 2.6, 0.4 + r * 2.6);
    const I = (id: string, name: string, max: number, base: number, k: number, at: THREE.Vector3 | ((n: number) => THREE.Vector3), text: string, req: () => boolean, buy: (n: number, i: boolean) => void): Item => ({
      id, name, text, max, cost: (n) => Math.round((base * k ** n) / 5) * 5, at: at instanceof THREE.Vector3 ? () => at : at, req, buy, n: 0, pad: null,
    });
    return [
      I('hooks', 'MORE HOOKS', 5, 25, 2.5, slot(0, 0), 'One more fish on the line each cast', tut, () => this.hooks++),
      I('basket', 'BIGGER BASKET', 3, 45, 3.2, slot(1, 0), 'Carry more fish at once', tut, () => (this.carry.cap = [10, 16, 24][this.lvl('basket') - 1])),
      I('reach', 'LONGER LINE', 3, 70, 4.5, slot(2, 0), 'Reach deeper water, where the big fish are', tut, () => (this.reach = [12, 17, 22][this.lvl('reach') - 1])),
      I('line', 'STRONGER LINE', 4, 60, 4.6, slot(3, 0), 'Holds bigger fish when they pull', () => has('reach'), () => (this.lineK = [1.5, 2.2, 3.1, 4.4][this.lvl('line') - 1])),
      I('bait', 'BETTER BAIT', 3, 80, 3, slot(4, 0), 'Fish come to your hook', () => has('hooks', 2), () => this.bait++),
      I('fisher', 'FISHER', MAX_FISHERS, 75, 1.33, slot(0, 1), 'Fishes all day from the west jetties, and later from punts out on the river', tut, (n, i) => this.hireFisher(n, i)),
      I('carrier', 'CARRIER', MAX_CARRIERS, 85, 1.26, slot(1, 1), 'Fills empty tables, clears full crates, and loads the vans and lorries', () => has('fisher'), (n, i) => this.hireCarrier(n, i)),
      I('rods', 'BETTER RODS', 4, 180, 2.7, slot(2, 1), 'Your fishers land fish faster, and better ones', () => has('fisher', 2), () => 0),
      I('queue', 'LONGER QUEUES', 2, 130, 4, slot(3, 1), 'More people can queue at each table', tut, () => this.queueMax++),
      I('price', 'CRUSHED ICE', 4, 190, 2.9, slot(4, 1), 'Fresher fish sells for 20% more', () => has('queue'), () => this.setPrice()),
      I('table', 'FISH TABLE', MAX_TABLES - 1, 210, 1.45, (n) => TABLE(n + 1), 'Another table by the road: more customers come', () => has('queue'), (n, i) => this.addTable(n + 1, i)),
      I('belt', 'FISH BELT', 1, 650, 1, slot(0, 2), 'Carries every catch from the crates to the tables', () => has('fisher', 3), (_, i) => this.buildBelts(i)),
      I('beltfast', 'FAST BELT', 1, 900, 1, slot(1, 2), 'The fish belt runs faster', () => has('belt') && has('boat'), () => {
        if (this.main) this.main.speed = 4;
        if (this.side) this.side.speed = 4;
      }),
      I('boat', 'NET BOAT', 4, 520, 2.4, (n) => V(BJ[n], 0.3), 'Trawls the deep channel and comes back full', () => has('fisher', 2), (n, i) => this.addBoat(n, i)),
      I('trawl', 'BIG TRAWLER', 4, 5000, 1.8, (n) => V(BJ[n], 0.3), 'A net boat twice the size: more than twice the catch, from the deep', () => this.boats.length > this.lvl('trawl') && has('net'), (n) => this.addTrawler(n)),
      I('net', 'BIGGER NETS', 4, 480, 2.7, slot(2, 2), 'Every boat brings home more fish', () => has('boat'), () => 0),
      I('smoke', 'SMOKEHOUSE', 5, 750, 2.3, V(6, 0.3), 'Smokes trout and salmon on the belt: worth far more', () => has('belt'), (n, i) => this.buildSmoke(n, i)),
      I('ice', 'ICE HOUSE', 1, 950, 1, V(ICE.x, 6), 'Keeps spare fish cold, and brings vans that buy by the load', () => has('belt') && has('table', 2), (_, i) => this.buildIce(i)),
      I('cold', 'MORE COLD ROOM', 4, 550, 2.4, slot(3, 2), 'Room for 80 more fish in the ice house', () => has('ice'), () => (this.storeCap += 80)),
      I('bay', 'VAN BAY', 2, 850, 3.5, slot(4, 2), 'Another bay: more vans, and bigger ones', () => has('ice'), (n) => this.addBay(n + 1)),
      I('depot', 'WAREHOUSE', 1, 3000, 1, V(DEPOT.x, 6), 'Storage for packed goods. Goods are sold at the market, to the vans, and to lorries that come for big orders', () => has('ice') && has('boat'), (_, i) => this.works.buildDepot(i)),
      I('cannery', 'CANNERY', 1, 4000, 1, V(WX[0], 6), 'What roach are for: two of them make a tray of tins', () => has('depot'), (_, i) => this.works.buildPlant(0, i)),
      I('fillets', 'FILLET HOUSE', 1, 7500, 1, V(WX[1], 6), 'What pike are for: boned, boxed and put on ice', () => has('cannery'), (_, i) => this.works.buildPlant(1, i)),
      I('caviar', 'CAVIAR ROOM', 1, 15000, 1, V(WX[2], 6), 'What sturgeon are for: the most precious thing in the river', () => has('fillets'), (_, i) => this.works.buildPlant(2, i)),
      ...PLANTS.map((T, i) => I(T.crew, ['CANNERY WORKER', 'FILLETER', 'CAVIAR PACKER'][i], 2, 1500 + 1500 * i, 1.8, V(WX[i] + 1.4, 10.3), 'One more pair of hands at the benches', () => has(T.id), (_, q) => this.works.hire(i, q))),
      I('room', 'BIGGER WAREHOUSE', 4, 2000, 1.9, V(48.4, 10.9), 'Room for 40 more boxes', () => has('cannery'), () => (this.works.cap += 40)),
      I('lorry', 'BIGGER LORRIES', 2, 4500, 2.4, V(60.4, 10.3), 'Bigger orders, worth far more', () => has('cannery'), () => this.works.tier++),
      I('lane', 'SECOND LORRY LANE', 1, 6000, 1, V(67.9, 10.3), 'Load two lorries at once', () => has('fillets'), () => this.works.addLane(1)),
      I('office', 'SALES OFFICE', 1, 12000, 1, V(76.4, 6), 'Accepts the orders you can fill at once, for a better price', () => has('lorry') && has('lane'), (_, i) => this.buildOffice(i)),
    ];
  }

  private title(it: Item) {
    return it.max > 1 && it.n ? `${it.name} ${it.n + 1}` : it.name;
  }

  private refreshPads() {
    for (const it of this.items) {
      const vis = it.n < it.max && it.req();
      if (vis && !it.pad) it.pad = new BuyPad(it.id, this.title(it), it.cost(it.n), it.at(it.n), this.scene);
      if (!it.pad) continue;
      it.pad.group.visible = vis;
      if (!vis) continue;
      it.pad.pos.copy(it.at(it.n));
      it.pad.group.position.copy(it.pad.pos);
      const title = this.title(it), cost = it.cost(it.n);
      if (title !== it.pad.title || cost !== it.pad.cost) {
        it.pad.title = title;
        it.pad.cost = cost;
        it.pad.draw(true);
      }
    }
  }

  buyItem(it: Item, instant = false) {
    const n = it.n++;
    it.buy(n, instant);
    if (it.pad) it.pad.paid = 0;
    if (!instant) {
      this.fort.sfx.build();
      this.fort.hud.showBanner(it.max > 1 ? `${it.name} ${n + 1}` : it.name, it.text, 2.4);
      this.tell(it.id, n);
      this.save();
    }
    this.checkKing(instant);
    this.refreshPads();
  }

  /** the story, told as the landing grows */
  private tell(id: string, n: number) {
    const story: Record<string, [string, string]> = {
      'fisher0': ['A Second Rod', 'Old Tam used to fish this bank before the ferry closed. He has asked for one thing: a place on a jetty, and a fair price for what he lands.'],
      'boat0': ['The First Boat', 'She was sunk in the reeds for eleven years. Now she floats again. The village across the water came out to watch her go.'],
      'belt0': ['The Fish Belt', 'No more buckets up the bank. The children have already asked if they can ride it. They cannot.'],
      'smoke0': ['Smoke on the River', 'Alder chips, a slow fire and patience. People can smell it from the coast road, and they are turning off to find it.'],
      'depot0': ['The First Order', 'A letter came with the bus: the Harbour Inn wants fish by the box, every week, and they will send a lorry. We have never had somewhere to put a box, let alone a week of them. Now we do.'],
      'cannery0': ['Nothing Wasted', 'Nobody would give a coin for a roach. Two of them in a tin, with a little oil and a red label, and a ship will take a hundred. Seven people from the village started this morning.'],
      'caviar0': ['Black Pearls', 'Tam opened the first tin with his pocket knife, tasted it, and said nothing for a long time. Then he asked what we were charging, and laughed until he had to sit down.'],
      'reach1': ['The Deep Channel', 'Past the middle of the river the bottom drops away. Tam says something lives down there. He says it took his best net, and his boat hook, and did not hurry.'],
    };
    const st = story[id + n];
    if (st) setTimeout(() => this.fort.hud.showStory('River Landing', st[0], st[1]), 2600);
  }

  private hireFisher(n: number, instant: boolean) {
    const jx = FJ[Math.floor(n / 2) % FJ.length], punt = n >= 2 * FJ.length;
    if (punt && n % 2 === 0) {
      const b = buildPunt([0x2f7fb0, 0xc8452f, 0x2f8f6a, 0xd9a21f, 0x7a5a8a][(n / 2) % 5]);
      b.position.set(jx, 0, PUNT_Z);
      this.scene.add(b);
      if (!instant) this.vfx.splash(jx, PUNT_Z, 2.5);
    }
    if (!punt && n % 2 === 0) {
      const j = buildJetty(BANK + 0.3, -11.6, 2.3);
      j.position.x = jx;
      this.scene.add(j);
      this.jetties.push({ x: jx, w: 0.95, z: -11.2 });
      this.addCrate(jx);
      if (!instant) this.vfx.splash(jx, -9, 2);
    }
    const rig = buildWorker(FISHER);
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    const rod = buildRod();
    rig.root.add(rod.g);
    const sx = n % 2 ? 0.6 : -0.6;
    const post = punt ? V(jx + sx * 2.3, PUNT_Z) : V(jx + sx, -10.9);
    const pos = instant ? post.clone() : ARRIVE();
    rig.root.position.copy(pos);
    this.scene.add(rig.root);
    const fl = buildHook();
    fl.ring.visible = false;
    fl.g.scale.setScalar(0.75);
    fl.g.position.set(post.x + sx * 0.9, WATER_Y, post.z - (punt ? 5 : 3.4));
    fl.g.visible = instant;
    this.scene.add(fl.g);
    const crate = this.crates.find((c) => c.pos.x === jx)!;
    this.fishers.push({ rig, pos, yaw: Math.PI, st: { walk: 0, amt: 0 }, path: instant ? [] : [V(20.2, WALK_Z + 1), V(jx + sx, WALK_Z), V(jx + sx, -7), ...(punt ? [V(jx + sx * 0.3, -11.4)] : []), post], crate, punt, float: fl.g, rod: rod.g, t: rand(0, 3) });
    rod.g.visible = instant;
  }

  private hireCarrier(n: number, instant: boolean) {
    const rig = buildWorker(roleOf('carrier'));
    rig.carryMoves = true;
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    const pos = instant ? V(-2 + n * 0.8, 2.2) : ARRIVE();
    this.scene.add(rig.root);
    this.carriers.push({ id: n, rig, pos, yaw: 0, st: { walk: 0, amt: 0 }, carry: new Stack(rig.carry, 8, (i, o) => o.set(((i % 2) - 0.5) * 0.12, 0.1 + i * 0.15, (i % 2) * 0.1)), src: null, dst: null, k: null, n: 0, t: 0, wait: 0 });
  }

  private buildBelts(instant: boolean) {
    const look = { rail: 0x3f9fd0, frame: 0x24506a, tint: 0xa8d8f0 };
    this.main = new Belt(this.scene, [V(-33, MAIN_Z), V(TURN_X, MAIN_Z), V(TURN_X, BELT_Z), V(ICE.x - 4, BELT_Z)], 2.4, 0.62, 0.72, look);
    this.side = new Belt(this.scene, [V(BJ[3] + 1.5, MAIN_Z), V(TURN_X + 0.6, MAIN_Z)], 2.4, 0.62, 0.72, look);
    for (const c of this.crates) this.linkCrate(c);
    for (const t of this.tables) t.beltS = this.main.sAt(V(t.pos.x, BELT_Z));
    this.smokeS = this.main.sAt(V(TURN_X, 0.4));
    this.dropPad.visible = true;
    if (!instant) this.vfx.dust(V(TURN_X, 0, 0.5), 26, 3);
  }

  private buildSmoke(n: number, instant: boolean) {
    if (n > 0) return;
    const g = buildSmokehouse();
    g.position.set(TURN_X, 0, 0.4);
    this.scene.add(g);
    this.village.stand('chef', TURN_X + 2.6, 2.6, 0.3);
    if (!instant) this.vfx.dust(V(TURN_X, 0.4, 0.5), 26, 3);
  }

  private buildIce(instant: boolean) {
    this.storeCap = 80;
    const b = buildIceHouse();
    b.g.position.set(ICE.x, 0, ICE.z);
    this.scene.add(b.g);
    for (const p of b.slots) {
      const m = itemMesh('trout');
      m.position.copy(p).add(b.g.position);
      m.rotation.y = 0.2;
      m.visible = false;
      this.scene.add(m);
      this.shelf.push(m);
    }
    const pad = buildPad('out');
    pad.position.copy(ICE_PAD);
    this.scene.add(pad);
    this.storeTag = new Tag(this.scene, 2.6);
    this.storeTag.sprite.position.set(ICE.x, 4, ICE.z + 1);
    this.addBay(0);
    if (!instant) this.vfx.dust(V(ICE.x, ICE.z, 0.5), 30, 4);
  }

  private addBay(i: number) {
    const p = buildPad('in');
    p.position.copy(BAY(i)).add(V(4.1, 0));
    this.scene.add(p);
    this.bays.push(p);
  }

  private addBoat(n: number, instant: boolean) {
    const x = BJ[n];
    const j = buildJetty(BANK + 0.3, -11, 1.5);
    j.position.x = x;
    this.scene.add(j);
    this.jetties.push({ x, w: 0.55, z: -10.6 });
    const crate = this.addCrate(x);
    const b = buildBoat([0xc8452f, 0x2f6fa5, 0x2f8f6a, 0xd9a21f][n]);
    const home = V(x + 2.1, -10);
    this.scene.add(b.g);
    this.boats.push({
      g: b.g, net: b.net, home, pos: home.clone(), yaw: Math.PI / 2, path: [], state: 'unload', big: false, crate, t: 0,
      load: new Stack(b.load, 40, (i, o) => o.set(((i % 2) - 0.5) * 0.5, 0.06 + Math.floor(i / 6) * 0.12, (Math.floor((i % 6) / 2) - 1) * 0.34)),
    });
    if (!instant) this.vfx.splash(home.x, home.z, 3);
  }

  /** the net boat makes way for a trawler at the same jetty */
  private addTrawler(n: number) {
    const b = this.boats[n], t = buildTrawler([0xc8452f, 0x2f6fa5, 0x2f8f6a, 0xd9a21f][n]);
    b.load.clear();
    b.g.removeFromParent();
    this.scene.add(t.g);
    b.g = t.g;
    b.net = t.net;
    b.big = true;
    b.home.x = BJ[n] + 2.35;
    b.load = new Stack(t.load, 120, (i, o) => o.set(((i % 3) - 1) * 0.55, 0.06 + Math.floor(i / 12) * 0.12, (Math.floor((i % 12) / 3) - 1.5) * 0.42));
  }

  private buildOffice(instant: boolean) {
    const g = buildHouse({ wall: 0xf2f4e6, roof: 'roofgrey', paint: 0x24506a, w: 5 }, windowMat);
    g.position.set(77.4, 0, 3);
    this.scene.add(g);
    const s = signBoard('SALES OFFICE', 2.4, 0.42);
    s.position.set(77.4, 2.75, 5.2);
    this.scene.add(s);
    this.works.office = true;
    if (!instant) this.vfx.dust(V(77.4, 4, 0.5), 30, 4);
  }

  /* ------------------------------------------------ what the works need from the landing */

  get sfx() {
    return this.fort.sfx;
  }
  sees(p: THREE.Vector3, r: number) {
    return this.batch.sees(p, r);
  }
  close(p: THREE.Vector3, r: number) {
    return near(this.pos, p, r);
  }
  stand(who: string, x: number, z: number, face: number) {
    this.village.stand(who, x, z, face);
  }
  banner(title: string, text: string) {
    this.fort.hud.showBanner(title, text, 2.8);
  }
  sold(n: number) {
    this.stats.sold += n;
    this.bump('sell', n);
  }
  /** fish in the ice house that no carrier has been promised, and no works is living on */
  spare() {
    let n = -this.storeResv;
    for (const [k, v] of this.store) n += Math.max(0, v - (this.works.keeps(k) ? 30 : this.works.needs(k)));
    return Math.max(0, n);
  }
  /** something thrown aboard: gone when it lands */
  fly(m: THREE.Mesh, to: () => THREE.Vector3) {
    const from = new THREE.Vector3();
    m.updateWorldMatrix(true, false);
    m.getWorldPosition(from);
    this.scene.attach(m);
    this.flyers.push({ m, from, to, t: 0, dur: 0.35, h: 0.7, done: () => m.removeFromParent() });
  }

  /* ---------------------------------------------------------------- the frame */

  start() {
    this.running = true;
    this.fort.sfx.unlock();
    this.camTarget.copy(this.pos);
    if (this.tut === 0) {
      this.fort.hud.showBanner('RIVER LANDING', 'Bring the village across the water back to life', 2.8);
      setTimeout(() => this.fort.hud.showStory('River Landing', 'The Old Jetty', 'The road ends here, at a jetty with no ferry. Old Tam is waiting, and Wren is already at the edge, looking downriver, where her mother went. I do not know how you bring somebody home. But the river is full of fish, and I have a rod and a table. It is a start.',
            'hero'), 3000);
    }
  }

  update(dt: number) {
    this.time += dt;
    this.frame++;
    if (this.running) {
      if (this.look) {
        this.look.t -= dt;
        if (this.look.t <= 0) this.look = null;
      } else {
        if (this.fishing) this.fish(dt);
        else this.walkPlayer(dt);
        this.interact(dt);
        this.updateRiver(dt);
        this.checkChapter();
      }
    }
    this.updateFish(dt);
    this.village.update(dt, this.time, (z) => this.boats.some((b) => Math.abs(b.pos.x - 5) < 4 && Math.abs(b.pos.z - z) < 3.4));
    this.updateFishers(dt);
    this.updateBoats(dt);
    this.updateBelts(dt);
    this.updateCarriers(dt);
    this.updateCustomers(dt);
    this.updateVans(dt);
    this.traffic.update(dt);
    this.works.update(dt);
    this.updateFlyers(dt);
    if (this.tut < 4) {
      const done = [this.fishing, this.caught.length > 0, this.stats.landed > 0, this.stats.sold >= 5][this.tut];
      if (done) {
        this.tut++;
        this.fort.sfx.build();
        if (this.tut === 4) this.fort.hud.showBanner('CHAPTER 1', CHAPTERS[0].title, 2.8);
        if (this.tut === 4) this.openChapter(3000);
        this.refreshPads();
        this.save();
      }
    }
    this.saveT += dt;
    if (this.saveT > 20) {
      this.saveT = 0;
      if (this.running) this.save();
    }
    this.water.tick(this.time, 0);
    this.water.m.roughness = 0.12;
    this.vfx.update(dt, this.time, this.camera, this.camTarget);
    this.updateCamera(dt);
    this.updateHud(dt);
  }

  render() {
    this.fort.renderer.toneMappingExposure = 1.05;
    this.batch.update(this.camera);
    this.fort.renderer.render(this.scene, this.camera);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private camOffset() {
    return this.camera.aspect < 0.9 ? V(4.2, 19, 14.5) : V(6.5, 18, 14);
  }

  /** the stick, turned to the way the camera looks */
  private stick() {
    const mv = this.fort.input.move, off = this.camOffset(), fl = Math.hypot(off.x, off.z);
    const f = { x: -off.x / fl, z: -off.z / fl };
    return { x: -f.z * mv.x + f.x * mv.y, z: f.x * mv.x + f.z * mv.y };
  }

  private walkPlayer(dt: number) {
    const mv = this.stick(), speed = 6.4;
    this.vel.x = damp(this.vel.x, mv.x * speed, 16, dt);
    this.vel.z = damp(this.vel.z, mv.z * speed, 16, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.collide(this.pos);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.3) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 14, dt);
    animateRig(this.rig, this.st, sp, speed, this.carry.count > 0, dt);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    // stop on the pad with a free hand and the line goes out
    const ready = near(this.pos, CAST, 1.1) && sp < 0.4 && Math.hypot(mv.x, mv.z) < 0.1;
    this.standT = ready ? this.standT + dt : 0;
    if (this.standT > 0.55 && this.carry.room > 0) this.cast();
  }

  /** nobody walks on water: only along the jetties */
  private collide(p: THREE.Vector3) {
    p.x = clamp(p.x, -36, 87);
    p.z = clamp(p.z, -13, 39);
    if (p.z < BANK + 0.4) {
      const j = this.jetties.find((q) => Math.abs(p.x - q.x) < q.w + 0.5);
      if (j && (p.z < BANK - 0.1 || Math.abs(p.x - j.x) < j.w)) {
        p.x = clamp(p.x, j.x - j.w, j.x + j.w);
        p.z = Math.max(p.z, j.z);
      } else p.z = BANK + 0.4;
    }
    for (const t of this.tables) {
      const dx = p.x - t.pos.x, dz = p.z - t.pos.z;
      if (Math.abs(dx) < 1.5 && Math.abs(dz) < 0.85) {
        if (1.5 - Math.abs(dx) < 0.85 - Math.abs(dz)) p.x = t.pos.x + Math.sign(dx || 1) * 1.5;
        else p.z = t.pos.z + Math.sign(dz || 1) * 0.85;
      }
    }
  }

  /* ---------------------------------------------------------------- fishing */

  private cast() {
    this.fishing = true;
    this.castT = 0;
    this.standT = 0;
    this.tension = 0;
    this.surge = 0;
    this.surgeT = 1.6;
    this.safeT = 0;
    this.frenzy = this.boost = this.perfects = 0;
    this.thiefSeen = false;
    this.hook.set(LINE0.x, 0, LINE0.z - 4.2);
    this.hv.set(0, 0, 0);
    this.rod.g.visible = this.line.visible = true;
    this.fort.sfx.throw();
  }

  /** You steer the hook. Fish it touches are caught; big ones pull, and pulling back then strains the line. */
  private fish(dt: number) {
    this.castT += dt;
    const flying = this.castT < 0.6;
    const cap = this.hookCap();
    this.yaw = dampAngle(this.yaw, Math.atan2(this.hook.x - this.pos.x, this.hook.z - this.pos.z), 8, dt);
    this.vel.set(0, 0, 0);
    this.pos.x = damp(this.pos.x, CAST.x, 6, dt);
    this.pos.z = damp(this.pos.z, CAST.z, 6, dt);
    animateRig(this.rig, this.st, 0, 6, false, dt);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    const hg = this.hookG;
    hg.g.visible = true;
    if (flying) {
      const u = this.castT / 0.6, tip = this.rod.tip.getWorldPosition(new THREE.Vector3());
      hg.g.position.lerpVectors(tip, V(this.hook.x, this.hook.z, WATER_Y), u);
      hg.g.position.y += Math.sin(u * Math.PI) * 1.6;
      if (u + dt / 0.6 >= 1) {
        this.vfx.splash(this.hook.x, this.hook.z, 1);
        this.fort.sfx.plop();
      }
      this.drawLine();
      return;
    }
    const mv = this.stick(), pulling = Math.hypot(mv.x, mv.z) > 0.25;
    const pull = this.caught.reduce((a, f) => a + (f.king ? 2.9 : f.shark ? FISH.shark.pull : f.calm ? 0.02 : FISH[f.k].pull * f.size), 0);
    if (this.frenzy > 0) {
      this.frenzy -= dt;
      this.surge = this.tension = 0;
      if (this.frenzy <= 0) this.endFrenzy();
    }
    // big fish run in bursts
    if (pull > 0.3 && this.frenzy <= 0) {
      this.surgeT -= dt;
      if (this.surge > 0) {
        this.surge -= dt;
        if (pulling) this.slip += dt;
        if (this.surge <= 0 && this.slip < 0.4) {
          // eased off in time: the fish tires and comes in fast
          this.boost = 1.4;
          this.perfects++;
          this.fort.sfx.sparkle();
          this.float('PERFECT!', '#ffd25a', this.hook.clone());
        }
      }
      else if (this.surgeT <= 0) {
        this.surge = rand(0.8, 1.3);
        this.slip = 0;
        this.fort.sfx.creak();
        this.surgeT = this.surge + rand(1.3, 2.2);
      }
    } else this.surge = 0;
    const run = this.surge > 0;
    const strain = pull / this.lineK;
    if (run && pulling) this.tension += dt * (0.5 + 1.1 * strain) * Math.min(1, strain * 2.6);
    else this.tension -= dt * 0.7;
    this.tension = Math.max(0, this.tension);
    if (this.tension >= 1) {
      this.snap();
      return;
    }
    this.boost -= dt;
    const speed = (6.2 / (1 + 0.32 * strain)) * (this.boost > 0 ? 1.55 : 1) * (this.chest?.held ? 0.85 : 1);
    // a running fish drags the hook back towards deep water
    const drag = run ? Math.min(3.4, 1.3 + strain * 1.5) : 0;
    const dx = this.hook.x - LINE0.x, dz = this.hook.z - LINE0.z, d = Math.hypot(dx, dz) || 1;
    this.hv.x = damp(this.hv.x, mv.x * speed * (run ? 0.35 : 1) + (dx / d) * drag + Math.sin(this.time * 7) * (run ? 2 : 0), 7, dt);
    this.hv.z = damp(this.hv.z, mv.z * speed * (run ? 0.35 : 1) + (dz / d) * drag, 7, dt);
    this.hook.x += this.hv.x * dt;
    this.hook.z = Math.min(LINE0.z + 0.5, this.hook.z + this.hv.z * dt);
    const nx = this.hook.x - LINE0.x, nz = this.hook.z - LINE0.z, nd = Math.hypot(nx, nz);
    if (nd > this.reach) {
      this.hook.x = LINE0.x + (nx / nd) * this.reach;
      this.hook.z = LINE0.z + (nz / nd) * this.reach;
    }
    this.hook.z = Math.max(this.hook.z, FAR + 1.6);
    hg.g.position.set(this.hook.x, WATER_Y + Math.sin(this.time * 3) * 0.04 - (run ? 0.12 : 0), this.hook.z);
    if (run && Math.random() < dt * 9) this.vfx.splash(this.hook.x + rand(-0.5, 0.5), this.hook.z + rand(-0.5, 0.5), 0.8);

    // bites
    this.safeT -= dt;
    for (const f of this.swim) {
      if (f.held >= 0 || (this.caught.length >= cap && !big(f)) || big(this.caught[0]) || f.shark?.fed) continue;
      const r = 0.42 + FISH[f.k].len * (f.king ? 1.2 : 0.42);
      if (Math.hypot(f.p.x - this.hook.x, f.p.z - this.hook.z) < r) {
        if (f.shark && this.lineK < SHARK_LINE) {
          this.sharkBite(f);
          continue;
        }
        // when the Old King takes the hook, everything else lets go
        if (big(f)) for (const o of this.caught.splice(0)) this.free(o);
        f.calm = this.frenzy > 0 && !big(f);
        f.held = this.caught.length;
        this.caught.push(f);
        this.vfx.splash(f.p.x, f.p.z, big(f) ? 3 : 1);
        this.fort.sfx.plop();
        this.fort.sfx.pick(this.caught.length * 5);
        this.float(f.king ? 'THE OLD KING!' : f.shark ? 'SHARK ON THE LINE!' : f.gold ? 'GOLDEN FISH!' : f.size > 1.3 ? `BIG ${FISH[f.k].name}!` : FISH[f.k].name, f.gold || f.size > 1.3 ? '#ffd25a' : '#ffffff', V(f.p.x, f.p.z));
        if (f.gold) this.fort.sfx.sparkle();
        if (big(f)) {
          this.surgeT = 0.3;
          break;
        }
      }
    }
    // driftwood knocks a fish loose
    for (const w of this.drift)
      if (this.safeT <= 0 && this.caught.length && Math.hypot(w.p.x - this.hook.x, w.p.z - this.hook.z) < 1.05) {
        this.safeT = 1.8;
        this.tension = Math.min(0.9, this.tension + 0.25);
        this.fort.sfx.thud();
        this.vfx.splash(this.hook.x, this.hook.z, 1.6);
        if (big(this.caught[0])) continue;
        this.free(this.caught.pop()!);
        this.float('LOST ONE', '#ff8a6a', this.hook.clone());
      }
    // the line and its message
    const t = this.hookTag;
    t.sprite.visible = true;
    t.sprite.position.set(this.hook.x, 1.5, this.hook.z);
    if (this.frenzy > 0) t.draw(`FRENZY ${this.caught.length}/${cap}`, this.frenzy / 8, '#ffd25a');
    else if (this.thief && !this.thief.gone) t.draw('PIKE! GET HOME', this.tension > 0.05 ? 1 - this.tension : null, '#ff6a5a');
    else if (run) t.draw(pulling ? 'LET GO!' : 'GOOD, WAIT', 1 - this.tension, pulling ? '#ff6a5a' : '#8fe07a');
    else if (this.tension > 0.05) t.draw('PULL!', 1 - this.tension, '#8fe07a');
    else if (this.caught.length >= cap) t.draw('BRING IT IN', null, '#8fe07a');
    else t.draw(`HOOKS ${this.caught.length}/${cap}`, null);
    this.drawLine();
    if (this.castT > 1.1 && d < 1.7) this.landCatch();
  }

  private drawLine() {
    const tip = this.rod.tip.getWorldPosition(new THREE.Vector3()), h = this.hookG.g.position;
    const p = this.line.geometry.attributes.position as THREE.BufferAttribute;
    const sag = (1 - this.tension) * 0.9;
    for (let i = 0; i < 13; i++) {
      const u = i / 12;
      p.setXYZ(i, lerp(tip.x, h.x, u), lerp(tip.y, h.y + 0.3, u) - Math.sin(u * Math.PI) * sag, lerp(tip.z, h.z, u));
    }
    p.needsUpdate = true;
    (this.line.material as THREE.LineBasicMaterial).color.setHSL(0, this.tension, 1 - this.tension * 0.45);
  }

  private free(f: Swim) {
    f.held = -1;
    f.calm = false;
    f.want = f.yaw = Math.random() * 6;
    f.turnT = 3;
  }

  private stopFishing() {
    if (this.frenzy > 0) this.endFrenzy();
    if (this.chest) this.chest.held = false;
    this.fishing = false;
    this.tension = this.surge = 0;
    this.caught.length = 0;
    this.standT = -0.6;
    this.rod.g.visible = this.line.visible = this.hookG.g.visible = this.hookTag.sprite.visible = false;
  }

  private snap() {
    this.fort.sfx.twang();
    this.fort.sfx.ouch();
    this.float('THE LINE SNAPPED', '#ff6a5a', this.hook.clone());
    this.vfx.splash(this.hook.x, this.hook.z, 2.5);
    for (const f of this.caught) this.free(f);
    this.stopFishing();
  }

  private landCatch() {
    const n = this.caught.filter((f) => !big(f)).length;
    let bonus = 0, worth = 0;
    const news: [string, string][] = [];
    for (const f of [...this.caught]) {
      if (f.king) {
        this.landKing(f);
        continue;
      }
      if (f.shark) {
        this.landShark(f);
        continue;
      }
      const val = FISH[f.k].value * this.price;
      worth += val;
      if (f.gold) {
        bonus += 30 + val * 1.5 * (1 + this.ch);
        news.push(['GOLDEN FISH!', 'The village will not believe it']);
        this.bump('gold');
        this.vfx.sparks(f.p.clone().setY(0.6), 24, 5, 0xffd25a);
        this.removeFish(f);
        continue;
      }
      const kg = Math.round(KILOS[f.k] * f.size ** 3 * 10) / 10, best = this.rec[f.k] ?? 0;
      if (f.size > 1.3) bonus += val * 2;
      if (kg > best) {
        this.rec[f.k] = kg;
        if (!best) news.push([`FIRST ${FISH[f.k].name}`, `${kg} kg`]);
        else if (f.size > 1.15) news.push(['NEW RECORD', `${FISH[f.k].name.toLowerCase()}, ${kg} kg`]);
      }
      this.bump('land');
      if (f.k === 'trout' || f.k === 'salmon' || f.k === 'pike' || f.k === 'sturgeon') this.bump(f.k);
      // no room left in the basket: sold on the jetty
      if (this.carry.room <= 0) {
        bonus += val;
        this.stats.landed++;
        this.removeFish(f);
        if (!f.extra) this.due.push({ zone: f.zone, t: 2.5 });
        continue;
      }
      const m = itemMesh(f.k);
      m.position.copy(f.p);
      this.scene.add(m);
      this.hop(m, this.carry, f.k, 0.45, 1.6);
      this.stats.landed++;
      this.stats.best = Math.max(this.stats.best, FISH[f.k].value);
      this.removeFish(f);
      if (!f.extra) this.due.push({ zone: f.zone, t: 2.5 });
    }
    this.bump('haul', n, true);
    if (n >= 3) {
      bonus += worth * 0.07 * (n - 2);
      news.unshift([`HAUL OF ${n}!`, '']);
    }
    bonus = Math.round(bonus * (1 + 0.15 * Math.min(4, this.perfects)));
    if (this.perfects && n) bonus += Math.round(worth * 0.1 * Math.min(4, this.perfects));
    const gift = this.chest?.held ? this.openChest() : null;
    if (gift) news.unshift(gift);
    if (news.length && !big(this.caught[0])) this.fort.hud.showBanner(news[0][0], [bonus ? `+${bonus} coins` : '', news[0][1], news[1]?.join(' ') ?? ''].filter(Boolean).join(' · '), 2);
    if (n >= 3 && !gift) this.fort.sfx.build();
    if (this.caught.length) {
      this.vfx.splash(this.hook.x, this.hook.z, 1.6);
      this.fort.sfx.plop();
    }
    this.stopFishing();
    if (bonus) this.payCoins(bonus, this.pos.clone());
  }

  private removeFish(f: Swim) {
    f.m.removeFromParent();
    this.swim.splice(this.swim.indexOf(f), 1);
  }

  /** The Old King shows himself once the line is strong and long enough to reach and hold him. */
  private checkKing(quiet: boolean) {
    if (this.king || this.kingDone || this.ch < 5 || this.lvl('reach') < 3 || this.lvl('line') < 4 || this.boats.length < 1) return;
    const m = swimmer('sturgeon');
    m.scale.set(2.6, 2.6, 2.9);
    this.scene.add(m);
    this.king = { k: 'sturgeon', m, p: V(-20, -31, WATER_Y - 0.5), yaw: 0, want: 0, turnT: 5, zone: 2, held: -1, size: 1, king: true };
    this.swim.push(this.king);
    if (!quiet) this.fort.hud.showBanner('THE OLD KING IS HERE', 'Steer your hook to the giant in the deep water', 4);
  }

  private landKing(f: Swim) {
    this.removeFish(f);
    this.king = null;
    this.kingDone = true;
    this.stats.best = 9999;
    this.bump('king');
    this.wallet += 5000;
    this.buildTrophy();
    this.fort.sfx.build();
    this.vfx.splash(this.hook.x, this.hook.z, 4);
    this.fort.hud.showBanner('YOU LANDED THE OLD KING', 'The whole village came to see', 5);
    this.save();
  }

  /** a golden likeness on two posts by the road */
  private buildTrophy() {
    if (this.trophy) return;
    const g = new THREE.Group();
    const m = new THREE.Mesh(swimmer('sturgeon').geometry, mat(0xe0b040, 0.25, 0.85));
    m.scale.setScalar(2.2);
    m.position.y = 2.7;
    m.castShadow = true;
    g.add(m);
    for (const x of [-1.2, 1.2]) {
      const p = new THREE.Mesh(rbox(0.16, 2.5, 0.16, 0.02), mat(0x5a3c22, 0.9));
      p.position.set(x, 1.25, 0);
      p.castShadow = true;
      g.add(p);
    }
    g.position.set(-1, 0, 9.4);
    this.scene.add(g);
    this.trophy = g;
  }

  /* ---------------------------------------------------------------- surprises */

  private hookCap() {
    return this.frenzy > 0 ? this.hooks * 2 : Math.min(this.hooks, this.carry.room);
  }

  /** somewhere on the water your line can reach */
  private spot(k0: number, k1: number) {
    const a = rand(-0.95, 0.95), r = rand(k0, k1) * this.reach;
    return V(LINE0.x + Math.sin(a) * r, Math.max(FAR + 3, LINE0.z - Math.cos(a) * r));
  }

  private updateRiver(dt: number) {
    if (this.tut < 4) return;
    // a shoal at the surface: put the hook in it
    const S = this.shoal;
    if (S) {
      S.t -= dt;
      this.foam.position.set(S.p.x, WATER_Y + 0.05, S.p.z);
      this.foam.scale.setScalar(1 + Math.sin(this.time * 6) * 0.08);
      if (Math.random() < dt * 14) this.vfx.splash(S.p.x + rand(-1.6, 1.6), S.p.z + rand(-1.6, 1.6), 0.8);
      S.tag.sprite.position.set(S.p.x, 1.9, S.p.z);
      S.tag.draw('SHOAL!', S.t / 26, '#ffd25a');
      if (this.fishing && this.castT > 0.6 && !big(this.caught[0]) && Math.hypot(this.hook.x - S.p.x, this.hook.z - S.p.z) < 2) this.startFrenzy(S.p);
      if (S.t <= 0) this.endShoal();
    } else if (this.frenzy <= 0 && (this.shoalT -= dt) <= 0) {
      this.shoal = { p: this.spot(0.5, 0.85), t: 26, tag: new Tag(this.scene, 2.2) };
      this.foam.visible = true;
      if (this.village.ring()) this.fort.sfx.bell();
      else this.fort.sfx.sparkle();
    }
    // the golden fish
    const old = this.swim.find((f) => f.gold && f.gold.left <= 0 && f.held < 0);
    if (old) this.removeFish(old);
    if (!this.swim.some((f) => f.gold) && (this.goldT -= dt) <= 0) {
      this.goldT = this.ch > 2 ? rand(30, 50) : rand(50, 80);
      const f = this.addFish(this.reach > 15 ? 1 : 0, true);
      f.p.copy(this.spot(0.6, 0.9)).setY(WATER_Y - 0.1);
      f.k = 'salmon';
      f.m.geometry = swimmer('salmon').geometry;
      f.m.material = GOLD;
      f.size = 1.15;
      f.m.scale.setScalar(1.15);
      f.extra = true;
      f.gold = { dash: 0, tired: 0, left: 45 };
      this.fort.sfx.sparkle();
      this.float('A GOLDEN FISH!', '#ffd25a', V(f.p.x, f.p.z));
    }
    // a chest, sooner when the story needs what is in it
    const C = CHAPTERS[this.ch], need = !!C?.relic && this.done('relic') < 3;
    const K = this.chest;
    if (K) {
      if (!K.held) K.t -= dt;
      const over = Math.hypot(K.p.x - this.hook.x, K.p.z - this.hook.z);
      if (this.fishing && this.castT > 0.6 && !K.held && over < 1.1) {
        K.held = true;
        this.fort.sfx.thud();
        this.float('TREASURE!', '#ffd25a', K.p.clone());
      }
      if (K.held) {
        K.p.x = damp(K.p.x, this.hook.x + (this.hook.x - LINE0.x) * 0.08, 8, dt);
        K.p.z = damp(K.p.z, this.hook.z - 0.9, 8, dt);
      }
      K.g.position.set(K.p.x, WATER_Y - 0.02 + Math.sin(this.time * 2) * 0.06, K.p.z);
      K.g.rotation.set(Math.sin(this.time * 1.7) * 0.12, Math.sin(this.time * 0.4) * 0.6, Math.cos(this.time * 1.3) * 0.1);
      K.tag.sprite.position.set(K.p.x, 1.6, K.p.z);
      K.tag.sprite.visible = !K.held;
      K.tag.draw(need ? C.relic! : 'CHEST', null, '#ffd25a');
      if (K.t <= 0 && !need) this.dropChest();
    } else if ((this.chestT -= dt) <= 0) {
      const g = buildChest();
      this.scene.add(g);
      this.chest = { g, p: this.spot(0.55, 0.9), held: false, t: 50, tag: new Tag(this.scene, 2) };
    }
    this.updateThief(dt);
    this.updateShark(dt);
  }

  private endShoal() {
    this.shoal?.tag.dispose();
    this.shoal = null;
    this.foam.visible = false;
    this.shoalT = this.ch > 1 ? rand(22, 34) : rand(32, 46);
  }

  private startFrenzy(at: THREE.Vector3) {
    this.endShoal();
    this.frenzy = 8;
    this.surge = this.tension = 0;
    this.bump('shoal');
    for (let i = 0; i < 22; i++) {
      const a = rand(0, 6.28), r = rand(3, 7), z = clamp(at.z + Math.sin(a) * r, FAR + 3, -14.5);
      const f = this.addFish(z > -20 ? 0 : z > -26 ? 1 : 2, true);
      f.p.x = at.x + Math.cos(a) * r;
      f.p.z = z;
      f.extra = true;
    }
    this.fort.sfx.build();
    this.fort.hud.showBanner('FEEDING FRENZY', 'Twice the hooks: grab all you can', 1.8);
  }

  private endFrenzy() {
    this.frenzy = 0;
    // the rest of the shoal slips away
    for (const f of [...this.swim]) if (f.extra && !f.gold && f.held < 0) this.removeFish(f);
  }

  /** It wanders until the hook is close, darts off, and then has to rest: that is the moment. */
  private steerGold(f: Swim, dt: number) {
    const G = f.gold!;
    G.left -= dt;
    G.dash -= dt;
    G.tired -= dt;
    if (Math.random() < dt * 4) this.vfx.sparks(V(f.p.x, f.p.z, 0), 1, 0.8, 0xffd25a);
    const hx = this.hook.x - f.p.x, hz = this.hook.z - f.p.z;
    if (this.fishing && G.dash <= 0 && G.tired <= 0 && Math.hypot(hx, hz) < 3) {
      G.dash = 0.6;
      G.tired = 3;
      f.want = Math.atan2(hz, -hx) + rand(-0.6, 0.6);
      f.turnT = 1;
      this.vfx.splash(f.p.x, f.p.z, 1.2);
    }
    // never out of your reach for long
    const ox = f.p.x - LINE0.x, oz = f.p.z - LINE0.z;
    if (Math.hypot(ox, oz) > this.reach - 0.8 || f.p.z < FAR + 3) f.want = Math.atan2(oz, -ox);
    else if (f.p.z > -15) f.want = Math.PI / 2 + Math.sin(this.time) * 0.8;
    f.m.visible = G.left > 2 || Math.sin(this.time * 20) > 0;
    return G.dash > 0 ? 6.5 : G.tired > 0 ? 0.5 : 1.5;
  }

  private dropChest() {
    this.chest!.g.removeFromParent();
    this.chest!.tag.dispose();
    this.chest = null;
    const C = CHAPTERS[this.ch];
    this.chestT = C?.relic && this.done('relic') < 3 ? rand(12, 20) : rand(45, 70);
  }

  private openChest(): [string, string] {
    const C = CHAPTERS[this.ch], need = C?.relic && this.done('relic') < 3;
    this.fort.sfx.sparkle();
    this.vfx.sparks(this.pos.clone().setY(1), 20, 5, 0xffd25a);
    if (need) this.bump('relic');
    const coins = Math.round((need ? 10 : 35) * (1 + this.ch) * this.price);
    this.wallet += coins;
    this.dropChest();
    return need ? [`${C.relic} ${this.done('relic')}/3`, `and ${coins} coins`] : ['TREASURE', `${coins} coins from the chest`];
  }

  /** A big pike that wants your catch. Get home before it reaches the hook. */
  private updateThief(dt: number) {
    const T = this.thief, prey = this.caught[this.caught.length - 1];
    if (!T) {
      const odds = this.ch < 1 ? 0 : this.ch > 4 ? 0.07 : 0.13;
      const d = Math.hypot(this.hook.x - LINE0.x, this.hook.z - LINE0.z);
      if (!this.fishing || this.thiefSeen || this.frenzy > 0 || this.caught.length < 2 || big(prey) || this.swim.some((f) => f.shark) || d < 5 || Math.random() > dt * odds) return;
      this.thiefSeen = true;
      const m = swimmer('pike');
      m.material = this.thiefSkin ??= tintedSkin('pike', 0xff7a66);
      m.scale.setScalar(1.9);
      this.scene.add(m);
      const p = V(this.hook.x + (Math.random() < 0.5 ? -7 : 7), Math.max(FAR + 2, this.hook.z - 5), WATER_Y - 0.15);
      this.thief = { m, p, yaw: 0, gone: false, t: 9, tag: new Tag(this.scene, 1.6) };
      this.fort.sfx.alarm();
      return;
    }
    T.t -= dt;
    if (!T.gone && (!this.fishing || !prey || big(prey) || this.frenzy > 0 || T.t < 0)) {
      T.gone = true;
      T.t = 3;
      if (!this.fishing) this.float('GOT AWAY!', '#8fe07a', this.pos.clone());
    }
    const to = T.gone ? V(T.p.x + 5, FAR) : prey.p;
    const dx = to.x - T.p.x, dz = to.z - T.p.z, l = Math.hypot(dx, dz) || 1, sp = T.gone ? 5 : 3.5;
    T.p.x += (dx / l) * sp * dt;
    T.p.z += (dz / l) * sp * dt;
    T.yaw = dampAngle(T.yaw, Math.atan2(-dz, dx), 6, dt);
    T.m.position.copy(T.p);
    T.m.rotation.y = T.yaw + Math.sin(this.time * 14) * 0.2;
    T.m.rotation.x = -LEAN * Math.cos(T.yaw);
    T.tag.sprite.visible = !T.gone;
    T.tag.sprite.position.set(T.p.x, 1.3, T.p.z);
    T.tag.draw('THIEF', null, '#ff6a5a');
    if (Math.random() < dt * 7) this.vfx.splash(T.p.x, T.p.z, 0.8);
    if (!T.gone && l < 0.9) {
      this.caught.pop();
      this.removeFish(prey);
      if (!prey.extra) this.due.push({ zone: prey.zone, t: 2.5 });
      this.float('STOLEN!', '#ff6a5a', this.hook.clone());
      this.fort.sfx.ouch();
      this.vfx.splash(T.p.x, T.p.z, 2);
      T.gone = true;
      T.t = 3;
    }
    if (T.gone && T.t <= 0) {
      T.m.removeFromParent();
      T.tag.dispose();
      this.thief = null;
    }
  }

  /** Now and then a bull shark comes up from the sea. It swims for your catch: feed it, outrun it, or hook it. */
  private updateShark(dt: number) {
    const f = this.swim.find((q) => q.shark);
    if (!f) {
      if (this.lvl('reach') < 2 || (this.sharkT -= dt) > 0) return;
      this.sharkT = rand(75, 130);
      const m = swimmer('shark'), side = Math.random() < 0.5 ? 1 : -1;
      this.scene.add(m);
      this.swim.push({ k: 'shark', m, p: V(side * 26, rand(-30, -24), WATER_Y - 0.3), yaw: side > 0 ? Math.PI : 0, want: side > 0 ? Math.PI : 0, turnT: 4, zone: 2, held: -1, size: 1, shark: { left: 55, fed: false, warned: false } });
      this.sharkTag = new Tag(this.scene, 2.3);
      this.fort.sfx.alarm();
      const strong = this.lineK >= SHARK_LINE;
      this.fort.hud.showBanner('SHARK IN THE CHANNEL', strong ? 'Your line can hold it. Hook it if you dare' : 'It wants your catch. A stronger line could land it', 3);
      return;
    }
    const S = f.shark!;
    if (f.held < 0) S.left -= dt;
    if (Math.random() < dt * 3) this.vfx.splash(f.p.x + Math.cos(f.yaw) * 0.4, f.p.z - Math.sin(f.yaw) * 0.4, 0.5);
    const t = this.sharkTag!;
    t.sprite.visible = f.held < 0 && !S.fed;
    t.sprite.position.set(f.p.x, 2, f.p.z);
    t.draw(this.lineK >= SHARK_LINE ? 'SHARK! HOOK IT' : 'SHARK!', S.left / 55, '#ff6a5a');
    if (S.left <= 0 && f.held < 0) {
      this.removeFish(f);
      this.dropShark();
    }
  }

  private dropShark() {
    this.sharkTag?.dispose();
    this.sharkTag = null;
  }

  private steerShark(f: Swim) {
    const S = f.shark!, dx = this.hook.x - f.p.x, dz = this.hook.z - f.p.z, d = Math.hypot(dx, dz);
    if (S.fed) return 4;
    // it smells what is on your hook from a long way off
    if (this.fishing && this.castT > 0.6 && this.caught.length && !big(this.caught[0]) && d < 13) {
      f.want = Math.atan2(-dz, dx);
      if (!S.warned && d < 9) {
        S.warned = true;
        this.fort.sfx.alarm();
      }
      return 3.5;
    }
    return 1.7;
  }

  /** a line too weak for it: the shark simply takes everything */
  private sharkBite(f: Swim) {
    const S = f.shark!;
    S.fed = true;
    S.left = Math.min(S.left, 6);
    f.want = f.yaw + Math.PI * 0.8;
    f.turnT = 6;
    for (const o of this.caught.splice(0)) {
      this.removeFish(o);
      if (!o.extra) this.due.push({ zone: o.zone, t: 2.5 });
    }
    this.tension = Math.min(0.9, this.tension + 0.4);
    this.vfx.splash(f.p.x, f.p.z, 3.5);
    this.fort.sfx.ouch();
    this.float('THE SHARK TOOK IT ALL', '#ff6a5a', this.hook.clone());
  }

  private landShark(f: Swim) {
    this.removeFish(f);
    this.dropShark();
    const first = !this.stats.sharks++, boxes = this.works.plants.length > 1 ? 12 : 0;
    const coins = Math.round((FISH.shark.value * (1 + this.ch) * this.price) / 5) * 5;
    this.wallet += coins;
    if (boxes) this.works.add('fillet' as Good, boxes);
    this.fort.sfx.build();
    this.vfx.splash(this.hook.x, this.hook.z, 4);
    this.fort.hud.showBanner('YOU LANDED A SHARK', `${Math.round(rand(140, 230))} kg · +${coins} coins${boxes ? ` · ${boxes} boxes of fillets for the warehouse` : ''}`, 4);
    if (first) {
      this.buildSharkFrame();
      setTimeout(() => this.fort.hud.showStory('River Landing', 'Teeth', 'Bull sharks come up from the sea when the river is warm, Tam says. He has seen it twice. He measured this one with his own two arms, and then he measured it again. We hung it by the jetty so nobody can call him a liar.', 'tam'), 3200);
    }
    this.save();
  }

  /** the first one hangs by the jetty for good */
  private buildSharkFrame() {
    const g = new THREE.Group(), post = mat(0x5a3c22, 0.9);
    for (const x of [-0.95, 0.95]) {
      const p = new THREE.Mesh(rbox(0.16, 3.3, 0.16, 0.02), post);
      p.position.set(x, 1.65, 0);
      g.add(p);
    }
    const b = new THREE.Mesh(rbox(2.3, 0.18, 0.18, 0.02), post);
    b.position.y = 3.3;
    const m = itemMesh('shark');
    m.geometry = swimmer('shark').geometry;
    m.rotation.set(0, -Math.PI / 2, -Math.PI / 2 + 0.05);
    m.scale.setScalar(0.88);
    m.position.y = 1.72;
    g.add(b, m);
    g.traverse((o) => (o.castShadow = true));
    g.position.set(5.6, 0, -5.4);
    this.scene.add(g);
  }

  /* ---------------------------------------------------------------- the story */

  private bump(id: TaskId, n = 1, best = false) {
    this.c[id] = best ? Math.max(this.c[id] ?? 0, n) : (this.c[id] ?? 0) + n;
  }

  private done(id: TaskId) {
    const n = CHAPTERS[this.ch]?.tasks.find((t) => t.id === id)?.n ?? 1;
    const have = id === 'fisher' ? this.fishers.length : id === 'king' ? Number(this.kingDone) : id === 'gear' ? Number(this.lvl('reach') >= 3) + Number(this.lvl('line') >= 4) + Number(this.boats.length > 0) : this.c[id] ?? 0;
    return Math.min(n, have);
  }

  private setPrice() {
    this.price = (1 + 0.2 * this.lvl('price')) * (this.ch >= CHAPTERS.length ? 1.25 : 1);
  }

  private openChapter(after: number) {
    const C = CHAPTERS[this.ch];
    if (C) setTimeout(() => this.fort.hud.showStory(`Chapter ${this.ch + 1} of ${CHAPTERS.length}`, C.title, C.intro, C.by[0]), after);
  }

  /** all three tasks done: look across the water and see what it brought back */
  private checkChapter() {
    const C = CHAPTERS[this.ch];
    if (this.tut < 4 || this.fishing || !C || C.tasks.some((t) => this.done(t.id) < t.n)) return;
    this.village.build(this.ch, false);
    this.look = { at: C.look, t: 5 };
    this.wallet += C.coins;
    this.ch++;
    this.c = {};
    this.setPrice();
    this.fort.sfx.build();
    if (this.ch === 2) this.fort.sfx.bell();
    this.fort.hud.showBanner(C.title.toUpperCase(), `${C.perk} · +${C.coins} coins`, 4.6);
    this.fort.hud.showStory(C.title, ['Lights Across the Water', 'The Sound of Home', 'One for Everybody Away', 'A Letter From the Coast', 'The Light Comes Round', 'Home'][this.ch - 1], C.done, C.by[1]);
    this.openChapter(6000);
    this.checkKing(false);
    this.save();
  }

  private updateFish(dt: number) {
    for (const d of [...this.due])
      if ((d.t -= dt) <= 0) {
        this.due.splice(this.due.indexOf(d), 1);
        this.addFish(d.zone);
      }
    const lure = this.fishing && this.castT > 0.6 && this.caught.length < this.hookCap() ? (this.frenzy > 0 ? 9 : [1.5, 2.6, 3.7, 5][this.bait]) : 0;
    for (const f of this.swim) {
      const T = FISH[f.k];
      if (f.held >= 0) {
        // on the hook: trailing behind it, thrashing when it runs
        const a = Math.atan2(this.hook.x - LINE0.x, this.hook.z - LINE0.z) + (f.held % 2 ? 1 : -1) * Math.ceil(f.held / 2) * 0.55;
        const r = 0.5 + T.len * (f.king ? 1.3 : f.shark ? 0.42 : 0.5);
        const to = V(this.hook.x + Math.sin(a) * r, this.hook.z + Math.cos(a) * r);
        f.p.x = damp(f.p.x, to.x, 9, dt);
        f.p.z = damp(f.p.z, to.z, 9, dt);
        f.yaw = dampAngle(f.yaw, Math.atan2(-(this.hook.z - f.p.z), this.hook.x - f.p.x), 10, dt);
        f.m.position.set(f.p.x, WATER_Y - 0.12, f.p.z);
        f.m.rotation.y = f.yaw + Math.sin(this.time * (this.surge > 0 ? 26 : 9) + f.held) * (this.surge > 0 ? 0.6 : 0.2);
        f.m.rotation.x = -LEAN * Math.cos(f.yaw);
        continue;
      }
      f.turnT -= dt;
      if (f.turnT <= 0) {
        f.turnT = rand(2, 7);
        // the further from the landing, the likelier they turn back towards it
        f.want = (Math.random() < 0.5 - f.p.x / (f.king ? 26 : 50) ? 0 : Math.PI) + rand(-0.7, 0.7);
      }
      const Z = ZONES[f.zone];
      if (f.p.x > 27) f.want = Math.PI;
      if (f.p.x < -27) f.want = 0;
      if (f.p.z < (f.king ? -33.5 : Z.z1)) f.want = Math.cos(f.want) > 0 ? -0.5 : Math.PI + 0.5;
      if (f.p.z > Z.z0) f.want = Math.cos(f.want) > 0 ? 0.5 : Math.PI - 0.5;
      let sp = T.speed * (f.king ? 0.8 : 1);
      if (f.gold) sp = this.steerGold(f, dt);
      else if (f.shark) sp = this.steerShark(f);
      else if (lure && !big(f)) {
        const dx = this.hook.x - f.p.x, dz = this.hook.z - f.p.z;
        if (Math.hypot(dx, dz) < lure) {
          f.want = Math.atan2(-dz, dx);
          sp *= this.frenzy > 0 ? 3 : 1.3;
        }
      }
      f.yaw = dampAngle(f.yaw, f.want, 2.6, dt);
      f.p.x += Math.cos(f.yaw) * sp * dt;
      f.p.z -= Math.sin(f.yaw) * sp * dt;
      f.m.position.copy(f.p);
      f.m.rotation.y = f.yaw + Math.sin(this.time * (5 + sp * 3) + f.p.y * 9 + f.zone) * 0.16;
      f.m.rotation.x = -LEAN * Math.cos(f.yaw);
    }
    for (const w of this.drift) {
      w.p.x += w.v * dt;
      if (w.p.x > 44) {
        w.p.x = -44;
        w.p.z = rand(-32, -17);
      }
      w.g.position.set(w.p.x, w.p.y + Math.sin(this.time * 1.4 + w.v * 9) * 0.05, w.p.z);
      w.g.rotation.set(0, w.v * 4 + this.time * 0.12, 0);
    }
  }

  /* ---------------------------------------------------------------- hands, pads and money */

  hop(m: THREE.Mesh, st: Stack, k: Kind, dur = 0.25, h = 0.9) {
    const from = new THREE.Vector3();
    m.updateWorldMatrix(true, false);
    m.getWorldPosition(from);
    this.scene.attach(m);
    const e = st.reserve(k, m);
    this.flyers.push({ m, from, to: () => st.slotWorld(Math.max(0, st.items.indexOf(e)), new THREE.Vector3()), t: 0, dur, h, done: () => (st.land(e) ? undefined : m.removeFromParent()) });
  }

  private storeCount() {
    let n = 0;
    for (const v of this.store.values()) n += v;
    return n;
  }

  /** one fish out of the ice house, as a mesh at its door */
  fromStore(only?: FishKind | null) {
    let kinds = [...this.store].filter(([k, n]) => n > 0 && (!only || k === only));
    if (!kinds.length) return null;
    // the works' own fish are the last to go
    const free = kinds.filter(([k, n]) => !this.works.keeps(k) && n > this.works.needs(k));
    if (!only && free.length) kinds = free;
    const k = pick(kinds)[0];
    this.store.set(k, this.store.get(k)! - 1);
    const m = itemMesh(k);
    m.userData.k = k;
    m.position.set(ICE_PAD.x, 1.1, ICE_PAD.z - 1.6);
    this.scene.add(m);
    return { k, m };
  }

  private interact(dt: number) {
    if (this.fishing) return;
    this.xferT += dt;
    if (this.xferT < 0.07) return;
    this.xferT = 0;
    const p = this.pos, c = this.carry;
    if (this.works.interact(p, c)) return;
    const table = this.tables.find((t) => Math.abs(p.x - t.pos.x) < 1.7 && Math.abs(p.z - t.pos.z) < 1.5 && t.stock.room > 0);
    if (table) {
      const e = c.pop();
      if (e) {
        this.hop(e.m, table.stock, e.k);
        this.fort.sfx.drop(c.count);
      }
    } else if (this.main && near(p, DROP) && this.main.canInsert(this.main.sAt(V(DROP.x, MAIN_Z)))) {
      const e = c.pop();
      if (e) {
        this.scene.add(e.m);
        this.share(e.m, e.k as FishKind);
        this.main.insert(e.m, e.k, this.main.sAt(V(DROP.x, MAIN_Z)));
        this.fort.sfx.drop(c.count);
      }
    }
    const van = this.vans.find((v) => v.state === 'load' && near(p, BAY(v.bay).add(V(4.1, 0))) && v.got + v.reserved < v.want);
    if (van) {
      const e = c.pop();
      if (e) this.intoVan(e.m, e.k as FishKind, van);
    }
    // help yourself from a crate or the ice house
    if (c.room > 0 && !van) {
      const cr = this.crates.find((q) => near(p, q.pos, 1.3) && q.stock.count > q.resv);
      const e = cr?.stock.pop();
      if (e) {
        this.hop(e.m, c, e.k);
        this.fort.sfx.pick(c.count);
      } else if (this.storeCap && near(p, ICE_PAD) && this.storeCount() > this.storeResv) {
        const f = this.fromStore(this.works.wanted(c));
        if (f) {
          this.hop(f.m, c, f.k);
          this.fort.sfx.pick(c.count);
        }
      }
    }
    for (const it of this.items) {
      const bp = it.pad;
      if (!bp || !bp.group.visible || it.n >= it.max || !near(p, bp.pos, 1.0) || this.wallet < 1) continue;
      const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 22)));
      this.wallet -= chunk;
      bp.paid += chunk;
      bp.draw();
      this.fort.sfx.pay();
      if (bp.left <= 0) this.buyItem(it);
    }
  }

  payCoins(total: number, from: THREE.Vector3) {
    if (!near(this.pos, from, 22) || this.fishing) {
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

  lose(n: number, at: THREE.Vector3) {
    this.wallet = Math.max(0, this.wallet - n);
    this.float(`-${n}`, '#ff5a4a', at);
    this.fort.sfx.ouch();
    if (this.sat < 0.35 && this.time - this.warnT > 35) {
      this.warnT = this.time;
      this.fort.hud.showBanner('CUSTOMERS UNHAPPY', 'Serve them faster or they leave without paying', 2.6);
    }
  }

  private float(text: string, color: string, at: THREE.Vector3) {
    if (Math.abs(at.x - this.camTarget.x) > 30 || Math.abs(at.z - this.camTarget.z) > 30) return;
    const t = new Tag(this.scene, 1.7);
    t.draw(text, null, color, false);
    t.sprite.position.set(at.x, 2.6, at.z);
    this.floats.push({ tag: t, t: 0 });
  }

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

  /* ---------------------------------------------------------------- the crew */

  step(w: { pos: THREE.Vector3; yaw: number }, to: THREE.Vector3, speed: number, dt: number) {
    const dx = to.x - w.pos.x, dz = to.z - w.pos.z, len = Math.hypot(dx, dz);
    if (len < 0.1) return 0;
    const s = Math.min(len, speed * dt);
    w.pos.x += (dx / len) * s;
    w.pos.z += (dz / len) * s;
    w.yaw = dampAngle(w.yaw, Math.atan2(dx, dz), 10, dt);
    return speed;
  }

  pose(w: { rig: Rig; pos: THREE.Vector3; yaw: number; st: { walk: number; amt: number } }, sp: number, holding: boolean, dt: number) {
    const seen = this.batch.sees(w.pos, 3.5);
    w.rig.root.visible = seen;
    if (seen) animateRig(w.rig, w.st, sp, 3.2, holding, dt);
    w.rig.root.position.copy(w.pos);
    w.rig.root.rotation.y = w.yaw;
  }

  private updateFishers(dt: number) {
    const L = this.lvl('rods');
    const every = 5.2 / (1 + 0.4 * L);
    const mix: [FishKind, number][] = [['roach', 0.62 - L * 0.08], ['trout', 0.3 + L * 0.02], ['salmon', 0.08 + L * 0.06]];
    // out in the punts the water is deeper
    const deep: [FishKind, number][] = [['roach', 0.4 - L * 0.06], ['trout', 0.3], ['salmon', 0.18 + L * 0.03], ['pike', 0.1 + L * 0.02], ['sturgeon', 0.02 + L * 0.01]];
    this.fishers.forEach((w, i) => {
      let sp = 0;
      if (w.path.length) {
        sp = this.step(w, w.path[0], 4, dt);
        if (!sp) w.path.shift();
        if (!w.path.length) w.float.visible = w.rod.visible = true;
      } else {
        w.yaw = dampAngle(w.yaw, Math.PI, 6, dt);
        const full = w.crate.stock.room <= 0;
        if (!full) w.t += dt;
        const bite = every - w.t;
        w.float.position.y = WATER_Y + Math.sin(this.time * 2.2 + i) * 0.03 - (bite < 0.5 ? Math.abs(Math.sin(this.time * 18)) * 0.16 : 0);
        if (w.t >= every) {
          w.t = rand(-0.5, 0.4);
          const k = roll(w.punt ? deep : mix), m = itemMesh(k);
          m.position.copy(w.float.position);
          this.scene.add(m);
          if (this.batch.sees(w.pos, 4)) this.vfx.splash(w.float.position.x, w.float.position.z, 0.8);
          this.hop(m, w.crate.stock, k, w.punt ? 1.1 : 0.8, w.punt ? 4 : 2.6);
        }
      }
      this.pose(w, sp, false, dt);
    });
  }

  private updateBoats(dt: number) {
    const size = 8 + 4 * this.lvl('net');
    this.boats.forEach((b, i) => {
      if (b.state === 'unload') {
        b.t -= dt;
        if (b.load.count) {
          if (b.t <= 0 && b.crate.stock.room > 0) {
            b.t = b.big ? 0.09 : 0.16;
            const e = b.load.pop();
            if (e) this.hop(e.m, b.crate.stock, e.k, 0.4, 1.3);
          }
        } else if (b.t <= -1.2) {
          // out to the channel, round, and home again
          b.state = 'out';
          const z = -18 - ((i * 3.3) % 11), x = b.home.x;
          b.path = [V(x + 1, -15), V(x + 13, z - 3), V(x + 4, z - 6), V(x - 12, z - 4), V(x - 14, z), V(x - 2, -16.5), b.home.clone()];
        }
      } else {
        const to = b.path[0];
        const dx = to.x - b.pos.x, dz = to.z - b.pos.z, d = Math.hypot(dx, dz);
        const last = b.path.length === 1;
        if (d < (last ? 0.12 : 1.4)) {
          b.path.shift();
          // the net comes up full on the way round
          if (b.path.length === 3) {
            for (let k = 0, n = b.big ? Math.round(size * 2.4) : size; k < n; k++) b.load.addNow(roll(ZONES[(b.big ? k % 2 : k % 3) ? 1 : 2].mix));
            this.vfx.splash(b.pos.x, b.pos.z, 2);
          }
          if (!b.path.length) {
            b.state = 'unload';
            b.t = 0.6;
          }
        } else {
          const want = last ? Math.PI / 2 : Math.atan2(-dz, dx);
          if (!last || d > 2) b.yaw = dampAngle(b.yaw, Math.atan2(-dz, dx), 1.8, dt);
          else b.yaw = dampAngle(b.yaw, want, 2.5, dt);
          const s = Math.min(d, (last ? Math.min(3.4, 0.5 + d) : b.big ? 4.1 : 3.6) * dt);
          b.pos.x += (dx / d) * s;
          b.pos.z += (dz / d) * s;
          if (Math.random() < dt * 5 && this.batch.sees(b.pos, 4)) this.vfx.splash(b.pos.x - Math.cos(b.yaw) * (b.big ? 3.5 : 2.2), b.pos.z + Math.sin(b.yaw) * (b.big ? 3.5 : 2.2), b.big ? 1.1 : 0.7);
        }
      }
      if (b.state === 'unload') b.yaw = dampAngle(b.yaw, Math.PI / 2, 2.5, dt);
      b.g.position.set(b.pos.x, WATER_Y + 0.12 + Math.sin(this.time * 1.3 + i) * 0.05, b.pos.z);
      b.g.rotation.set(Math.sin(this.time * 1.1 + i * 2) * 0.03, b.yaw, Math.sin(this.time * 0.9 + i) * 0.02);
      const down = b.path.length > 3 && b.path.length < 6;
      b.net.position.y = damp(b.net.position.y, down ? 0.1 : b.big ? 2.4 : 1.4, 2, dt);
      b.net.position.x = damp(b.net.position.x, (down ? -3.0 : -2.0) - (b.big ? 1.2 : 0), 2, dt);
    });
  }

  /** The ice house gets its fair share of what goes on the belt: the tables let those fish pass. */
  private share(m: THREE.Object3D, k: FishKind) {
    const full = this.storeCount() / (this.storeCap || 1);
    this.shareN += !this.storeCap ? 0 : full < 0.3 ? 0.5 : full < 0.7 ? 0.34 : 0.2;
    m.userData.ice = this.shareN >= 1 || (!!this.storeCap && this.works.short(k));
    if (this.shareN >= 1) this.shareN--;
  }

  private updateBelts(dt: number) {
    const mb = this.main, sb = this.side;
    this.smokeT -= dt;
    if (mb && sb) {
      // while the boats' fish wait to join, the west crates leave every other place on the belt free
      const last = sb.items[sb.items.length - 1];
      const waiting = !!last && last.s > sb.len - 1;
      for (const c of this.crates) {
        c.t += dt;
        if (!c.belt || c.t < 0.3 || !c.stock.count || !c.belt.canInsert(c.beltS)) continue;
        if (waiting && c.belt === mb && mb.items.some((x) => Math.abs(x.s - c.beltS) < mb.gap * 2.05)) continue;
        const e = c.stock.pop();
        if (!e) continue;
        c.t = 0;
        this.scene.add(e.m);
        this.share(e.m, e.k as FishKind);
        c.belt.insert(e.m, e.k, c.beltS);
      }
      const joinS = mb.sAt(V(TURN_X, MAIN_Z + 0.5));
      sb.update(dt, (it) => {
        if (!mb.canInsert(joinS)) return false;
        mb.insert(it.m, it.k, joinS);
        return true;
      });
      // the smokehouse
      const L = this.lvl('smoke');
      if (L && this.smokeT <= 0) {
        // some trout and salmon stay fresh, for the orders that ask for them
        const fresh = (k: string) => this.works.needs(k as FishKind) > (this.store.get(k as FishKind) ?? 0);
        const it = mb.items.find((x) => Math.abs(x.s - this.smokeS) < 0.35 && !fresh(x.k) && (x.k === 'trout' || x.k === 'salmon' || (x.k === 'roach' && !this.works.keeps('roach'))));
        if (it) {
          this.smokeT = 2.2 / L;
          const m = itemMesh('smoked');
          m.userData.ice = it.m.userData.ice || (!!this.storeCap && this.works.short('smoked'));
          this.scene.add(m);
          it.m.removeFromParent();
          it.m = m;
          it.k = 'smoked';
        }
      }
      if (L && Math.random() < dt * 5 && this.batch.sees(V(TURN_X, 0), 5)) this.vfx.smoke(V(TURN_X + 0.75, -0.4, 4), 1, 0.9, 0.75, 2.2);
      // each table takes a fish as it passes, unless a table further along is shorter
      const room = this.storeCount() < this.storeCap;
      for (let ti = 0; ti < this.tables.length; ti++) {
        const t = this.tables[ti];
        if (t.stock.count >= 12) continue;
        if (this.tables.some((o, oi) => oi > ti && o.stock.count + 2 <= t.stock.count)) continue;
        const it = mb.items.find((x) => Math.abs(x.s - t.beltS) < 0.2 && !(x.m.userData.ice && room));
        if (!it) continue;
        mb.remove(it);
        this.hop(it.m as THREE.Mesh, t.stock, it.k as Kind, 0.4, 0.4);
      }
      mb.update(dt, (it) => {
        if (!this.storeCap || this.storeCount() >= this.storeCap) return false;
        this.store.set(it.k as FishKind, (this.store.get(it.k as FishKind) ?? 0) + 1);
        it.m.removeFromParent();
        return true;
      });
    }
    if (this.storeCap) {
      const n = this.storeCount();
      const per = this.storeCap / this.shelf.length;
      this.shelf.forEach((m, i) => (m.visible = n > i * per));
      this.storeTag?.draw(`FISH ${n}/${this.storeCap}`, n / this.storeCap);
    }
  }

  /**
   * There is always something to carry. In turn: orders for the lorries, the vans, tables that are running
   * out (from the fullest crate, or the ice house), and crates the belt cannot keep up with.
   */
  private findJob(w: Carrier) {
    const take = (src: Carrier['src'], dst: Carrier['dst'], n: number, k: FishKind | null = null) => {
      [w.src, w.dst, w.n, w.k, w.wait] = [src, dst, n, k, 0];
      if (src === 'store') this.storeResv += n;
      else if (src && typeof src === 'object') src.resv += n;
      return true;
    };
    const order = () => {
      const j = this.works.job(this.storeCount() - this.storeResv);
      if (!j) return false;
      this.works.book(j.o, j.k, j.n);
      return take(j.from, j.o, j.n, j.k);
    };
    // packed goods the lorries have not asked for: the vans and the market sell them too
    const spare = this.works.surplus((k) => this.carriers.reduce((a, c) => a + (c.src === 'goods' && c.k === k ? c.n : 0), 0));
    const packs = spare && spare.n >= 3 ? spare : null;
    const van = () => {
      const v = this.vans.find((q) => q.state === 'load' && q.want - q.got - q.reserved > 0), have = this.spare();
      if (v && packs && (packs.n > have || Math.random() < 0.5)) {
        const n = Math.min(8, packs.n, v.want - v.got - v.reserved);
        v.reserved += n;
        return take('goods', v, n, packs.k);
      }
      if (!v || !have) return false;
      const n = Math.min(8, have, v.want - v.got - v.reserved);
      v.reserved += n;
      return take('store', v, n);
    };
    const crate = this.crates.reduce<Crate | null>((a, b) => (b.stock.count - b.resv > (a ? a.stock.count - a.resv : 0) ? b : a), null);
    const waiting = crate ? crate.stock.count - crate.resv : 0;
    const table = () => {
      const due = (t: Table) => t.stock.count + this.carriers.reduce((a, c) => a + (c.dst === t ? c.n + c.carry.count : 0), 0);
      const t = this.tables.reduce((a, b) => (due(b) < due(a) ? b : a)), low = due(t);
      if (packs && low < 9 && (packs.n > 16 || Math.random() < 0.5)) return take('goods', t, Math.min(8, packs.n), packs.k);
      if (crate && waiting >= (this.main ? 3 : 1) && low < (this.main ? 9 : 14)) return take(crate, t, Math.min(8, waiting));
      // the ice house helps out only when it can spare it
      if (this.main && low < 4 && this.spare() > 24) return take('store', t, 8);
      return false;
    };
    const clear = () => !!this.main && waiting >= 12 && this.storeCount() < this.storeCap && take(crate, 'store', 8);
    // half of them look to the lorries first, half to the vans
    const jobs = w.id % 2 ? [van, order, table, clear] : [order, van, table, clear];
    return jobs.some((j) => j());
  }

  private updateCarriers(dt: number) {
    for (const w of this.carriers) {
      let sp = 0;
      w.t += dt;
      const off = ((w.id % 3) - 1) * 0.6;
      if (!w.src && !w.dst) {
        if (!this.findJob(w)) {
          const rest = this.storeCap ? V(31 + (w.id % 5) * 0.9, 8.6 + Math.floor(w.id / 5)) : V(-2 + (w.id % 8) * 0.8, 2.2 + Math.floor(w.id / 8));
          sp = this.step(w, rest, 2.6, dt);
        }
      } else if (w.src) {
        const at = w.src === 'store' ? V(ICE_PAD.x + off, ICE_PAD.z) : w.src === 'goods' ? V(DEPOT_PAD.x + off, DEPOT_PAD.z) : V(w.src.pos.x + off, w.src.pos.z + 0.95);
        sp = this.step(w, at, 3.8, dt);
        if (!sp && w.t > 0.13) {
          w.t = 0;
          if (w.n > 0) {
            let got = false;
            if (typeof w.src === 'string') {
              const m = w.src === 'goods' ? this.works.take(w.k as Good) : this.fromStore(w.k)?.m;
              if (m) {
                this.hop(m, w.carry, (m.userData.k as FishKind) ?? w.k, 0.25, 0.7);
                got = true;
              }
              if (w.src === 'store') this.storeResv--;
            } else {
              const e = w.src.stock.pop();
              if (e) {
                this.hop(e.m, w.carry, e.k, 0.25, 0.7);
                got = true;
              }
              // an item still in the air: try it again next time
              if (!e && w.src.stock.count && (w.wait += 0.13) < 2) continue;
              w.src.resv--;
            }
            w.n--;
            if (!got && w.dst && typeof w.dst === 'object') {
              if ('order' in w.dst) this.works.book(w.dst, w.k!, -1);
              else if ('want' in w.dst) w.dst.reserved--;
            }
          }
          if (w.n <= 0) {
            w.src = null;
            w.wait = 0;
            if (!w.carry.count) w.dst = null;
          }
        }
      } else if (w.dst) {
        let d = w.dst;
        // it left without this armful: back into the cold, or onto the shelf
        if (typeof d === 'object' && 'state' in d && d.state === 'out') d = w.dst = 'store';
        const drop = () => {
          if (w.t <= 0.13) return null;
          w.t = 0;
          return w.carry.pop();
        };
        if (d === 'store') {
          const shelf = !!w.k && this.works.packed(w.k);
          sp = this.step(w, shelf ? DEPOT_PAD : ICE_PAD, 3.8, dt);
          const e = sp ? null : drop();
          if (e) {
            this.works.putBack(e.k as FishKind);
            e.m.removeFromParent();
          }
        } else if ('order' in d) {
          sp = this.step(w, this.works.padOf(d).add(V(0, off)), 3.8, dt);
          // the lorry may still be backing in
          const e = sp || d.state !== 'load' ? null : drop();
          if (e) {
            this.works.book(d, e.k as FishKind, -1);
            this.works.load(d, e.k as FishKind, e.m);
          }
        } else if ('want' in d) {
          sp = this.step(w, BAY(d.bay).add(V(4.1 + off, 0)), 3.8, dt);
          const e = sp ? null : drop();
          if (e) {
            d.reserved--;
            this.intoVan(e.m, e.k as FishKind, d);
          }
        } else {
          // the back of the table, out of the customers' way
          sp = this.step(w, V(d.pos.x + off * 1.1, d.pos.z - 1.25), 3.8, dt);
          if (!sp && w.t > 0.13) {
            if (d.stock.room > 0) {
              const e = drop();
              if (e) this.hop(e.m, d.stock, e.k, 0.25, 0.6);
              w.wait = 0;
            } else if ((w.wait += w.t) > 3) {
              w.wait = w.t = 0;
              w.dst = this.tables.reduce((a, b) => (b.stock.count < a.stock.count ? b : a));
            }
          }
        }
        if (!w.carry.count) w.dst = null;
      }
      this.pose(w, sp, w.carry.count > 0, dt);
    }
  }

  /* ---------------------------------------------------------------- customers */

  private updateCustomers(dt: number) {
    const waiting = new Map<Table, number>();
    let coming = 0;
    for (const c of this.customers) {
      if (c.leaving) continue;
      if (c.path.length) coming++;
      else waiting.set(c.table, (waiting.get(c.table) ?? 0) + 1);
    }
    this.openT += dt;
    /** the shortest line, or the fullest table among equals */
    const shortest = () => {
      let tb = this.tables[0], best = 1e9;
      for (const t of this.tables) {
        const n = waiting.get(t) ?? 0;
        // a full line only when every line is full
        const score = n - Math.min(t.stock.count, 8) / 4 + (n >= this.queueMax ? 100 : 0);
        if (score < best) {
          best = score;
          tb = t;
        }
      }
      return tb;
    };
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = (rand(1.6, 2.8) * lerp(2, 0.55, this.sat) * [1, 0.85, 0.7][this.queueMax - 3]) / (1 + 0.55 * (this.tables.length - 1)) / (1 + (this.ch > 0 ? 0.12 : 0) + (this.ch > 3 ? 0.18 : 0));
      // it is a fair walk from the road, so as many set out as there will be room for
      const free = this.tables.reduce((a, t) => a + Math.max(0, this.queueMax - (waiting.get(t) ?? 0)), 0);
      if (free && coming < free + Math.floor(this.tables.length * 0.6) && this.customers.length < 90) {
        const path = walkIn(this.tut < 4 || this.openT < 14);
        const rig = buildWorker({ ...FOLK, vest: pick([0x8a5a3a, 0x4a6a8a, 0x6a7a4a, 0x9a4a4a, 0x7a5a8a]), shirt: pick([0xd8cbb0, 0x9fb0b8, 0xc09a6a]), skin: pick([0xe6b089, 0xc98d62, 0x9a6a48]) });
        rig.carryMoves = true;
        dressTraveller(rig);
        this.scene.add(rig.root);
        const max = this.tut < 4 ? 170 : rand(65, 100);
        this.customers.push({
          table: this.tables[0], path: path.slice(1), queued: false, rig, pos: path[0].clone(), yaw: Math.PI, st: { walk: 0, amt: 0 }, only: null, fussy: this.tut >= 4 && Math.random() < 0.3, want: 2 + Math.floor(Math.random() * 4),
          got: 0, worth: 0, leaving: false, t: 0, carry: new Stack(rig.carry, 6, (i, o) => o.set(0, 0.1 + i * 0.14, 0)), patience: max, max, tag: new Tag(this.scene, 1.35), angry: false,
        });
      }
    }
    const qi = new Map<Table, number>(), road = this.traffic.clear(CROSSING.x, CROSSING.z);
    this.traffic.walkers.length = 0;
    this.traffic.walkers.push(this.pos);
    for (const c of [...this.customers]) {
      if (c.pos.z > 30.4 && c.pos.z < 37.6) this.traffic.walkers.push(c.pos);
      if (c.path.length && near(c.pos, c.path[0], 0.35)) {
        c.path.shift();
        if (!c.path.length && !c.leaving) {
          c.table = shortest();
          waiting.set(c.table, (waiting.get(c.table) ?? 0) + 1);
        }
      }
      const t = c.table;
      let to: THREE.Vector3;
      if (c.path.length) to = atKerb(c.pos, c.path[0]) && !road ? c.pos : c.path[0];
      else if (c.leaving) to = c.pos;
      else {
        const q = qi.get(t) ?? 0;
        qi.set(t, q + 1);
        const spot = V(t.pos.x, 7.0 + q * 0.85);
        to = !c.queued && Math.abs(c.pos.x - spot.x) > 0.5 ? V(spot.x, WALK_Z) : spot;
        if (near(c.pos, spot, 0.6)) c.queued = true;
        if (c.queued) c.patience -= dt;
        if (q === 0 && near(c.pos, spot, 0.4)) {
          c.yaw = dampAngle(c.yaw, Math.PI, 8, dt);
          c.t += dt;
          const here = t.stock.items.filter((e) => !e.fly).map((e) => e.k as FishKind);
          if (c.fussy && here.length) {
            // choosing at the table, from what lies on it: nobody holds up the line for a fish that is not there
            c.fussy = false;
            if (new Set(here).size > 1) {
              const k = (c.only = pick([...new Set(here)]));
              c.want = Math.min(1 + Math.floor(Math.random() * 2), here.filter((x) => x === k).length);
            }
          }
          if (c.only && c.got < c.want && !here.includes(c.only)) c.only = null; // it went elsewhere: any fish will do
          if (c.t > 0.16 && c.got < c.want) {
            c.t = 0;
            const i = t.stock.items.findIndex((e) => !e.fly && (!c.only || e.k === c.only));
            if (i >= 0) {
              const e = t.stock.items.splice(i, 1)[0];
              t.stock.relayout();
              this.hop(e.m, c.carry, e.k, 0.3, 0.6);
              c.got++;
              c.worth += FISH[e.k as FishKind].value * (c.only ? 1.3 : 1);
            }
          }
          if (c.got >= c.want) {
            c.leaving = true;
            c.path = walkOut(t.pos.x);
            const quick = c.patience / c.max > 0.5;
            this.sat = clamp(this.sat + (quick ? 0.035 : 0.015), 0, 1);
            this.stats.sold += c.want;
            this.bump('sell', c.want);
            this.payCoins(Math.round(c.worth * this.price * (this.sat > 0.8 ? 1.1 : 1)), c.pos);
          }
        }
        if (!c.leaving && c.patience <= 0) {
          c.leaving = c.angry = true;
          c.path = walkOut(t.pos.x);
          this.sat = clamp(this.sat - 0.07 / (1 + 0.3 * (this.tables.length - 1)), 0, 1);
          this.lose(Math.ceil(c.want * 3 * this.price), c.pos);
        }
      }
      const len = Math.hypot(to.x - c.pos.x, to.z - c.pos.z);
      const sp = len > 0.1 ? this.step(c, to, Math.min(c.angry || len > 8 ? 3.6 : 2.3, c.path.length ? 9 : len * 2.5 + 0.2), dt) : 0;
      this.pose(c, sp, c.carry.count > 0, dt);
      c.tag.sprite.position.set(c.pos.x, 2.5, c.pos.z);
      c.tag.sprite.visible = c.rig.root.visible && (c.leaving ? c.angry : !c.path.length);
      if (c.angry) c.tag.draw('ANGRY', null, '#ff6a5a');
      else if (!c.leaving) c.tag.draw(`${c.want - c.got} ${c.only ? FISH[c.only].name : 'FISH'}`, c.patience / c.max, c.only ? '#ffd25a' : '#ffffff');
      if (c.leaving && !c.path.length) {
        this.scene.remove(c.rig.root);
        c.tag.dispose();
        this.customers.splice(this.customers.indexOf(c), 1);
      }
    }
  }

  /* ---------------------------------------------------------------- vans */

  private intoVan(m: THREE.Mesh, k: FishKind, v: Van) {
    v.got++;
    v.worth += FISH[k].value;
    const from = new THREE.Vector3();
    m.updateWorldMatrix(true, false);
    m.getWorldPosition(from);
    this.scene.attach(m);
    this.flyers.push({ m, from, to: () => v.pos.clone().add(V(v.type.len / 2 - 0.4, 0, 1.4)), t: 0, dur: 0.35, h: 0.7, done: () => m.removeFromParent() });
  }

  private updateVans(dt: number) {
    this.bays.forEach((_, bay) => {
      if (this.vans.some((v) => v.bay === bay)) return;
      this.bayT[bay] -= dt;
      if (this.bayT[bay] > 0) return;
      const T = VANS[Math.floor(Math.random() * Math.min(VANS.length, 1 + this.lvl('bay') + (this.boats.length > 1 ? 1 : 0)))];
      const b = buildTruck(T);
      const max = T.pat * lerp(0.85, 1.15, this.sat);
      this.scene.add(b.g);
      const ride = this.traffic.add(b.g, b.wheels, T.len, wayIn(BAY(bay).x + 2.7 - T.len / 2, BAY(bay).z));
      this.vans.push({ g: b.g, ride, type: T, pos: ride.pos, bay, want: T.want, got: 0, worth: 0, reserved: 0, patience: max, max, state: 'in', tag: new Tag(this.scene, 2.2), wheels: b.wheels });
    });
    for (const v of [...this.vans]) {
      // they park with the back doors by the loading pad
      const d = v.state === 'load' ? 0 : this.traffic.drive(v.ride, dt, v.state === 'in' ? 13 : 10, v.state === 'in');
      if (v.state === 'in' && d < 0.06) {
        v.state = 'load';
        if (near(this.pos, v.pos, 20)) this.fort.sfx.horn();
      }
      if (v.state === 'load') {
        v.patience -= dt;
        const full = v.got >= v.want;
        if (full || v.patience <= 0) {
          v.state = 'out';
          this.traffic.turn(v.ride, wayOut(v.pos));
          this.bayT[v.bay] = rand(5, 11) * lerp(1.6, 0.6, this.sat);
          if (v.got) this.payCoins(Math.round(v.worth * this.price * (full ? 1.25 : 0.9)), v.pos.clone());
          this.stats.sold += v.got;
          this.bump('sell', v.got);
          this.sat = clamp(this.sat + (full ? 0.04 : -0.08), 0, 1);
          if (!full) this.lose((v.want - v.got) * 2, v.pos.clone());
        }
      }
      v.tag.sprite.position.set(v.pos.x, 3.7, v.pos.z);
      v.tag.sprite.visible = this.batch.sees(v.pos, 5);
      if (v.state === 'out') v.tag.draw(v.got >= v.want ? 'THANKS!' : 'ANGRY', null, v.got >= v.want ? '#8fe07a' : '#ff6a5a');
      else v.tag.draw(`${v.type.name} ${v.got}/${v.want}`, v.patience / v.max);
      if (v.state === 'out' && d < 0.5) {
        this.traffic.remove(v.ride);
        v.tag.dispose();
        this.vans.splice(this.vans.indexOf(v), 1);
      }
    }
  }

  /* ---------------------------------------------------------------- camera and panels */

  private stockRows(): [string, string][] {
    return this.works.open ? [['WAREHOUSE', `${this.works.count()}/${this.works.cap}`], ['ORDERS SENT', `${this.works.done}`]] : [];
  }

  private updateCamera(dt: number) {
    const want = this.look ? this.look.at : this.fishing ? V(lerp(this.pos.x, this.hook.x, 0.72), lerp(this.pos.z, this.hook.z, 0.72)) : this.running ? this.pos : V(Math.sin(this.time * 0.15) * 4, -5);
    const ease = this.look ? 2.6 : 5;
    this.camTarget.x = damp(this.camTarget.x, want.x, ease, dt);
    this.camTarget.z = damp(this.camTarget.z, want.z - 1.5, ease, dt);
    this.zoom = damp(this.zoom, this.fishing ? 1 : 0, 3, dt);
    this.camera.position.copy(this.camTarget).addScaledVector(this.camOffset(), 1 - this.zoom * 0.1);
    this.camera.lookAt(this.camTarget);
    this.light.position.set(this.camTarget.x - 9, 22, this.camTarget.z + 8);
    this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
  }

  private goal(): { text: string; at: THREE.Vector3 | null; prog: number | null; num: number } {
    if (this.tut < 4) {
      const nearest = this.swim.reduce((a, f) => (Math.hypot(f.p.x - this.hook.x, f.p.z - this.hook.z) < Math.hypot(a.p.x - this.hook.x, a.p.z - this.hook.z) ? f : a));
      const at = this.carry.count === 0 && this.tables[0].stock.count === 0 && this.tut === 3 ? CAST : [CAST, nearest.p, LINE0, this.tables[0].pos][this.tut];
      // told to steer or land the hook, but the line is in: cast again first
      const again = !this.fishing && (this.tut === 1 || this.tut === 2);
      return { text: again ? TUTORIAL[0] : TUTORIAL[this.tut], at: again ? CAST : at, prog: this.tut === 3 ? Math.min(1, this.stats.sold / 5) : null, num: this.tut + 1 };
    }
    const bought = this.items.reduce((a, it) => a + it.n, 0);
    let best: Item | null = null;
    for (const it of this.items) if (it.pad?.group.visible && (!best || it.pad.left < best.pad!.left)) best = it;
    if (this.ch < CHAPTERS.length) {
      const C = CHAPTERS[this.ch], T = C.tasks.find((t) => this.done(t.id) < t.n);
      // the arrow helps with the next step: an upgrade you can pay for, a full basket to empty, or the jetty
      const full = this.carry.room <= 0 || (this.carry.count > 0 && T?.id === 'sell');
      const at = best && best.pad!.left <= this.wallet ? best.pad!.pos : full ? (this.main ? DROP : this.tables[0].pos) : CAST;
      return { text: T ? T.hint : C.title, at: this.look ? null : at, prog: T ? this.done(T.id) / T.n : 1, num: this.ch + 1 };
    }
    if (this.king && (!best || best.pad!.left > this.wallet)) return { text: 'Land the Old King. Steer your hook to the giant in the deep water', at: CAST, prog: null, num: 5 + bought };
    if (!best) return { text: this.kingDone ? 'The landing is complete and the Old King is a legend' : 'The landing is complete', at: null, prog: null, num: 5 + bought };
    return { text: `${this.title(best)}: ${best.text}`, at: best.pad!.pos, prog: best.pad!.paid / best.pad!.cost, num: 5 + bought };
  }

  private updateHud(dt: number) {
    this.works.hud(this.running);
    const h = this.fort.hud;
    h.tick(dt);
    h.setCoins(this.wallet);
    const g = this.goal();
    h.setQuest(g.num, g.text, g.prog);
    const pct = Math.round(this.sat * 100), fill = this.el('mood-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = `hsl(${this.sat * 115}, 70%, 50%)`;
    this.el('mood-n').textContent = `${pct}%`;
    this.el('mood').classList.toggle('low', this.sat < 0.35);
    if (this.frame % 10 === 0) {
      const C = this.tut >= 4 ? CHAPTERS[this.ch] : undefined;
      const rows: [string, string][] = C ? [
        ...C.tasks.map((t): [string, string] => [t.label, this.done(t.id) >= t.n ? 'DONE' : `${this.done(t.id)}/${t.n}`]),
        ['BASKET', `${this.carry.count}/${this.carry.cap}`],
        ['CHAPTER', `${this.ch + 1}/${CHAPTERS.length}`],
        ['SOLD', `${this.stats.sold}`],
        ...this.stockRows(),
      ] : [
        ['BASKET', `${this.carry.count}/${this.carry.cap}`],
        ['TABLES', `${this.tables.length}/${MAX_TABLES}`],
        ['FISHERS', `${this.fishers.length}/${MAX_FISHERS}`],
        ['CARRIERS', `${this.carriers.length}/${MAX_CARRIERS}`],
        ['BOATS', `${this.boats.length}/4`],
        ['SOLD', `${this.stats.sold}`],
        ...this.stockRows(),
      ];
      const html = rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
      if (html !== this.worksKey) this.el('works').innerHTML = this.worksKey = html;
    }
    const at = this.fishing && this.tut >= 4 ? null : g.at, mk = this.marker;
    mk.arrow.visible = mk.ring.visible = !!at;
    if (!at) return h.setEdge(0, 0, 0, false);
    mk.arrow.position.set(at.x, 1.4 + Math.abs(Math.sin(this.time * 3.5)) * 0.45 + (this.tut === 3 ? 1.6 : 0), at.z);
    mk.arrow.rotation.y = this.time * 1.5;
    mk.ring.position.set(at.x, 0.09, at.z);
    mk.ring.visible = Math.hypot(at.x - this.pos.x, at.z - this.pos.z) > 1.4;
    const p = at.clone().setY(1).project(this.camera);
    if (p.z <= 1 && Math.abs(p.x) <= 0.92 && Math.abs(p.y) <= 0.88) return h.setEdge(0, 0, 0, false);
    let x = p.x, y = p.y;
    if (p.z > 1) {
      x = -x;
      y = -y;
    }
    const k = Math.max(Math.abs(x) / 0.85, Math.abs(y) / 0.72);
    x /= k;
    y /= k;
    h.setEdge(((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight, Math.atan2(-y, x), true);
  }

  /* ---------------------------------------------------------------- save */

  save() {
    if (!this.running) return;
    purse.save();
    try {
      const lv: Record<string, number> = {};
      for (const it of this.items) if (it.n) lv[it.id] = it.n;
      localStorage.setItem(SAVE, JSON.stringify({ v: 1, t: Date.now(), lv, tut: this.tut, sat: Math.round(this.sat * 100) / 100, stats: this.stats, store: Object.fromEntries(this.store), goods: Object.fromEntries(this.works.goods), king: this.kingDone, ch: this.ch, c: this.c, rec: this.rec }));
    } catch {
      /* no storage: progress lasts this visit */
    }
  }

  private load() {
    type Save = { lv?: Record<string, number>; tut?: number; sat?: number; stats?: { landed: number; sold: number; best: number }; store?: Record<string, number>; goods?: Record<string, number>; king?: boolean; ch?: number; c?: Partial<Record<TaskId, number>>; rec?: Partial<Record<FishKind, number>> };
    let s: Save | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s) return;
    this.tut = Math.min(4, s.tut ?? 0);
    this.kingDone = !!s.king;
    this.ch = clamp(s.ch ?? 0, 0, CHAPTERS.length);
    this.c = s.c ?? {};
    this.rec = s.rec ?? {};
    for (let i = 0; i < this.ch; i++) this.village.build(i, true);
    if (this.kingDone) this.buildTrophy();
    // the belt and ice house first: other things join onto them
    const order = [...this.items].sort((a, b) => Number(b.id === 'belt' || b.id === 'ice') - Number(a.id === 'belt' || a.id === 'ice') || Number(a.id === 'trawl') - Number(b.id === 'trawl'));
    for (const it of order) for (let i = 0, n = Math.min(it.max, s.lv?.[it.id] ?? 0); i < n; i++) this.buyItem(it, true);
    this.sat = s.sat ?? 0.7;
    Object.assign(this.stats, s.stats);
    if (this.storeCap) for (const [k, n] of Object.entries(s.store ?? {})) if (k in FISH) this.store.set(k as FishKind, Math.max(0, n));
    if (this.works.open) for (const [k, n] of Object.entries(s.goods ?? {})) if (k in FISH) this.works.goods.set(k as Good, Math.max(0, n));
    if (this.stats.sharks) this.buildSharkFrame();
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
