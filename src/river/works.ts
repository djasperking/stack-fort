/**
 * The works at River Landing: what each fish is really for.
 *   roach -> the cannery -> tins          pike -> the fillet house -> boxes of fillets
 *   sturgeon -> the caviar room -> caviar (trout and salmon are smoked over the belt, or sold fresh)
 * A feed belt brings each works its own fish from the ice house, crews work it at their benches, and a second
 * belt takes the packed goods to the warehouse. Shops, inns and ships send in orders; a lorry comes for every
 * one you accept, and it has to be loaded with exactly what was asked for before its time is up.
 */
import * as THREE from 'three';
import { Stack, itemMesh, type FishKind } from '../game/items';
import { buildWorker, roleOf, type Rig } from '../game/characters';
import { buildPad } from '../game/models';
import { mat, rbox, part, mergeByMaterial, clamp, lerp, rand, pick } from '../game/util';
import { surface } from '../game/surfaces';
import { thing } from '../game/kit';
import { V, Tag, Belt, buildTruck, signBoard, wood, type TruckType } from '../forest/models';
import { FISH } from './models';
import type { River } from './river';

export const DEPOT = V(47, 4.2);
export const DEPOT_PAD = V(48, 8);
export const WX = [55.5, 63, 70.5];
const WZ = 4.2;
const FEED_Z = -1;
const OUT_Z = 7.3;
/** where the lorries for orders stand, and the pad behind each */
const LANE = (i: number) => V(55, 23.6 + 3.3 * i);
export const LANE_PAD = (i: number) => LANE(i).add(V(1.3, 0));

export type Good = 'tins' | 'fillet' | 'caviar';
export const GOODS: Good[] = ['tins', 'fillet', 'caviar'];
interface PlantType { id: string; crew: string; name: string; takes: FishKind; per: number; makes: Good; secs: number; wall: number; trim: number; role: string }
export const PLANTS: PlantType[] = [
  { id: 'cannery', crew: 'canners', name: 'CANNERY', takes: 'roach', per: 2, makes: 'tins', secs: 3.6, wall: 0xb8674a, trim: 0x8a2f24, role: 'maker' },
  { id: 'fillets', crew: 'cutters', name: 'FILLET HOUSE', takes: 'pike', per: 1, makes: 'fillet', secs: 4.6, wall: 0xdfeae6, trim: 0x2f8f7a, role: 'chef' },
  { id: 'caviar', crew: 'packers', name: 'CAVIAR ROOM', takes: 'sturgeon', per: 1, makes: 'caviar', secs: 7, wall: 0xe9e6f2, trim: 0x2c3f78, role: 'chef' },
];
const BENCHES = 4;

interface Hand { rig: Rig; pos: THREE.Vector3; yaw: number; st: { walk: number; amt: number }; bench: THREE.Vector3; busy: boolean; t: number; onBench: THREE.Mesh | null }
interface Plant { T: PlantType; x: number; intake: Stack; out: Stack; beltS: number; outS: number; hands: Hand[]; tag: Tag; pad: THREE.Vector3; made: number }
export interface Line { k: FishKind; n: number }
interface Offer { id: number; who: string; lines: Line[]; pay: number; secs: number; left: number; tier: number }
export interface Order extends Offer {
  order: true;
  lane: number;
  g: THREE.Group;
  wheels: THREE.Object3D[];
  pos: THREE.Vector3;
  len: number;
  state: 'in' | 'load' | 'out';
  got: Map<FishKind, number>;
  resv: Map<FishKind, number>;
  won: boolean;
  tag: Tag;
}

const LORRIES: TruckType[] = [
  { name: 'LORRY', want: 0, len: 6.6, body: 0, pat: 0, cargo: 'good', box: true, model: 'lct07', size: 6 },
  { name: 'LORRY', want: 0, len: 8.8, body: 0, pat: 0, cargo: 'good', box: true, model: 'lct95', size: 6 },
  { name: 'LORRY', want: 0, len: 12, body: 0, pat: 0, cargo: 'good', box: true, semi: true, model: 'semi', size: 6 },
];
const BUYERS: [string, number][] = [
  ['GRAND HOTEL', 0x7a2230], ['HARBOUR INN', 0x24506a], ['COAST MARKET', 0xe8e2d2], ['CASTLE KITCHEN', 0x55606a],
  ['TIMBER CAMP', 0x3a6b3a], ['NIGHT TRAIN', 0x20283c], ['LIGHTHOUSE CAFE', 0xd9a21f], ['SCHOOL KITCHENS', 0x2f7fb0],
];

/* ------------------------------------------------------------------ buildings */

const brickWall = (tint: number) => surface(new THREE.MeshStandardMaterial({ color: tint, roughness: 0.95 }), 'brick');

function buildDepot() {
  const g = new THREE.Group();
  const wall = surface(new THREE.MeshStandardMaterial({ color: 0xe8c890, roughness: 0.9 }), 'plank'), trim = mat(0xb8741f, 0.6), steel = mat(0x5a6672, 0.5, 0.4);
  part(rbox(6.4, 0.1, 4.6, 0.02), mat(0x9a948a, 0.9), 0, 0.03, 0, g);
  part(rbox(6.4, 2.9, 0.18, 0.02), wall, 0, 1.45, -2.2, g);
  part(rbox(0.18, 2.9, 4.4, 0.02), wall, -3.1, 1.45, 0, g);
  part(rbox(0.18, 2.9, 1.6, 0.02), wall, 3.1, 1.45, -1.4, g);
  for (const x of [-3.0, 3.0]) part(rbox(0.18, 2.9, 0.18, 0.02), trim, x, 1.45, 2.1, g);
  part(rbox(6.6, 0.16, 1.7, 0.03), trim, 0, 2.98, -1.45, g);
  part(rbox(6.6, 0.5, 0.14, 0.02), trim, 0, 2.7, 2.15, g);
  const s = signBoard('WAREHOUSE', 3.0, 0.46);
  s.position.set(0, 2.7, 2.24);
  g.add(s);
  const slots: THREE.Vector3[][] = [[], [], []];
  for (let c = 0; c < 3; c++) {
    const x = -1.95 + c * 1.95;
    for (const y of [0.35, 1.05, 1.75]) {
      part(rbox(1.75, 0.06, 1.5, 0.01), wood(), x, y - 0.03, -1.2, g);
      for (let i = 0; i < 6; i++) slots[c].push(V(x + ((i % 3) - 1) * 0.56, -1.55 + Math.floor(i / 3) * 0.66, y));
    }
    for (const dx of [-0.88, 0.88]) for (const z of [-1.9, -0.5]) part(rbox(0.07, 2.1, 0.07, 0.01), steel, x + dx, 1.05, z, g);
  }
  mergeByMaterial(g);
  return { g, slots };
}

function buildPlant(T: PlantType) {
  const g = new THREE.Group();
  const wall = T.makes === 'tins' ? brickWall(T.wall) : mat(T.wall, 0.75), trim = mat(T.trim, 0.55), steel = mat(0xb4c0c8, 0.35, 0.5), dark = mat(0x3a4048, 0.6, 0.4);
  part(rbox(6.4, 0.1, 4.6, 0.02), mat(T.makes === 'tins' ? 0x8f8880 : 0xc4ccd0, 0.8), 0, 0.03, 0, g);
  // a hatch in the back wall lets the fish in from the feed belt
  for (const s of [-1, 1]) part(rbox(2.4, 2.2, 0.18, 0.02), wall, s * 2.0, 1.1, -2.2, g);
  part(rbox(1.7, 0.6, 0.18, 0.02), wall, 0, 0.3, -2.2, g);
  part(rbox(1.7, 0.18, 0.24, 0.02), trim, 0, 2.1, -2.2, g);
  part(rbox(0.18, 2.2, 4.4, 0.02), wall, -3.1, 1.1, 0, g);
  part(rbox(0.18, 0.9, 4.4, 0.02), wall, 3.1, 0.45, 0, g);
  part(rbox(6.5, 0.1, 0.3, 0.02), trim, 0, 2.24, -2.2, g);
  for (const x of [-3.0, 3.0]) part(rbox(0.18, 2.9, 0.18, 0.02), trim, x, 1.45, 2.1, g);
  part(rbox(6.6, 0.5, 0.14, 0.02), trim, 0, 2.7, 2.15, g);
  const s = signBoard(T.name, 3.2, 0.46);
  s.position.set(0, 2.7, 2.24);
  g.add(s);
  const slide = part(rbox(1.2, 0.05, 1.5, 0.01), steel, 0, 0.78, -2.0, g);
  slide.rotation.x = 0.2;
  part(rbox(1.5, 0.5, 0.9, 0.03), steel, 0, 0.3, -1.35, g);
  for (let i = 0; i < BENCHES; i++) {
    const x = -2.1 + i * 1.4;
    part(rbox(1.15, 0.07, 0.75, 0.02), steel, x, 0.86, 0.45, g);
    for (const dx of [-0.5, 0.5]) for (const dz of [-0.3, 0.3]) part(rbox(0.06, 0.82, 0.06, 0.01), dark, x + dx, 0.43, 0.45 + dz, g);
    part(rbox(0.4, 0.03, 0.3, 0.01), mat(T.makes === 'tins' ? 0x8a94a0 : 0xf4f4ee, 0.5), x + 0.3, 0.91, 0.45, g);
  }
  if (T.makes === 'tins') {
    // the retort that cooks the tins, with its chimney
    part(new THREE.CylinderGeometry(0.55, 0.55, 1.5, 20), steel, 2.35, 0.95, -1.3, g);
    part(new THREE.SphereGeometry(0.55, 18, 8, 0, 6.29, 0, 1.57), steel, 2.35, 1.7, -1.3, g);
    part(new THREE.CylinderGeometry(0.11, 0.11, 1.9, 10), dark, 2.35, 2.9, -1.3, g);
    part(rbox(0.5, 0.3, 0.06, 0.02), mat(0xff7a1a, 0.6, 0, 0xff5a00, 1.6), 2.35, 0.5, -0.74, g).castShadow = false;
  } else {
    const ice = mat(0xbfe8f7, 0.12, 0.05, 0x5fb8dc, 0.18);
    part(rbox(0.95, 1.7, 0.75, 0.04), T.makes === 'fillet' ? steel : mat(0x24305a, 0.4, 0.3), 2.45, 0.9, -1.6, g);
    part(rbox(0.75, 1.3, 0.04, 0.02), ice, 2.45, 0.95, -1.21, g);
    if (T.makes === 'caviar') part(rbox(6.6, 0.07, 0.16, 0.01), mat(0xe0b040, 0.3, 0.8), 0, 2.99, 2.15, g);
  }
  mergeByMaterial(g);
  return g;
}

/** An order board on two posts. */
function buildBoard() {
  const g = new THREE.Group(), post = mat(0x5a3c22, 0.9), paper = mat(0xf4ecd8, 0.95);
  for (const x of [-0.85, 0.85]) part(rbox(0.11, 2.0, 0.11, 0.02), post, x, 1, 0, g);
  part(rbox(1.9, 1.05, 0.08, 0.02), wood(), 0, 1.35, 0, g);
  for (let i = 0; i < 6; i++) part(rbox(0.4, 0.36, 0.02, 0.005), paper, -0.58 + (i % 3) * 0.58, 1.6 - Math.floor(i / 3) * 0.46, 0.05, g).rotation.z = ((i * 37) % 7) * 0.02 - 0.06;
  const s = signBoard('ORDERS', 1.5, 0.34);
  s.position.set(0, 2.08, 0.05);
  g.add(s);
  mergeByMaterial(g);
  return g;
}

/** A roof on posts by the road, where the bus puts people down. */
export function buildShelter() {
  const g = new THREE.Group(), post = mat(0x24506a, 0.5, 0.2);
  for (const x of [-1.2, 1.2]) part(rbox(0.1, 2.3, 0.1, 0.02), post, x, 1.15, -0.6, g);
  part(rbox(2.8, 0.1, 1.9, 0.03), mat(0x3f86ad, 0.5), 0, 2.35, 0, g);
  part(rbox(2.4, 1.3, 0.05, 0.01), mat(0xbfdcea, 0.15, 0.2), 0, 1.3, -0.62, g);
  part(rbox(2.0, 0.08, 0.42, 0.02), wood(), 0, 0.48, -0.3, g);
  const s = signBoard('BUS STOP', 1.4, 0.3);
  s.position.set(0, 2.55, 0.9);
  g.add(s);
  mergeByMaterial(g);
  return g;
}

/* ------------------------------------------------------------------ the works */

/** what an order pays when you accept it yourself */
const BONUS = (pay: number) => Math.round((pay * 1.2) / 5) * 5;

export class Works {
  open = false;
  goods = new Map<Good, number>();
  cap = 0;
  plants: Plant[] = [];
  offers: Offer[] = [];
  orders: Order[] = [];
  /** the biggest lorry that will come, lanes to stand in, and whether the office answers by itself */
  tier = 0;
  lanes = 1;
  office = false;
  done = 0;
  private feed: Belt | null = null;
  private out: Belt | null = null;
  private feedT = 0;
  private feedI = 0;
  private offerT = 4;
  private officeT = 0;
  private nextId = 1;
  private shelf: THREE.Mesh[][] = [];
  private tag: Tag | null = null;
  private el: HTMLElement;
  private shown = false;
  private key = '';

  constructor(private r: River) {
    // the order book: a button under the others, and the cards it opens
    document.getElementById('orders')?.remove();
    const el = (this.el = document.createElement('div'));
    el.id = 'orders';
    el.innerHTML = '<button type="button" id="ord-btn" aria-expanded="false"></button><div id="ord-list"></div>';
    document.getElementById('hud')!.append(el);
    el.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      e.preventDefault();
      if (b.id === 'ord-btn') this.show(!this.shown);
      else this.accept(Number(b.dataset.id));
    });
  }

  private show(on: boolean) {
    this.shown = on;
    this.key = '';
    this.el.classList.toggle('open', on);
    this.el.querySelector('#ord-btn')!.setAttribute('aria-expanded', String(on));
  }

  /* ---------------------------------------------------------------- buying them */

  buildDepot(instant: boolean) {
    const s = this.r.scene, b = buildDepot();
    this.open = true;
    this.cap = 40;
    b.g.position.copy(DEPOT);
    s.add(b.g);
    this.shelf = b.slots.map((list, c) => list.map((p) => {
      const m = itemMesh(GOODS[c]);
      m.position.copy(p).add(DEPOT);
      m.visible = false;
      s.add(m);
      return m;
    }));
    const pad = buildPad('out');
    pad.position.copy(DEPOT_PAD);
    s.add(pad);
    const board = buildBoard();
    board.position.set(52.6, 0, 9.4);
    board.rotation.y = -0.15;
    s.add(board);
    this.r.stand('maker', 54, 9.3, 0.2);
    this.tag = new Tag(s, 2.6);
    this.tag.sprite.position.set(DEPOT.x, 4, DEPOT.z + 1);
    this.addLane(0);
    for (const x of [44.2, 57.4]) {
      const l = thing('street_lamp_01', x, 0, 21.9);
      if (l) s.add(l);
    }
    if (!instant) this.r.vfx.dust(DEPOT.clone().setY(0.5), 30, 4);
  }

  addLane(i: number) {
    const pad = buildPad('in');
    pad.position.copy(LANE_PAD(i));
    this.r.scene.add(pad);
    const line = mat(0xf2ead2, 0.9);
    for (const z of [-1.55, 1.55]) {
      const m = new THREE.Mesh(rbox(12.5, 0.02, 0.1, 0.005), line);
      m.position.copy(LANE(i)).add(V(-6.2, z, 0.025));
      m.receiveShadow = true;
      this.r.scene.add(m);
    }
    this.lanes = i + 1;
  }

  buildPlant(i: number, instant: boolean) {
    const T = PLANTS[i], x = WX[i], s = this.r.scene;
    if (!this.feed) {
      const look = { rail: 0x3f9fd0, frame: 0x24506a, tint: 0xa8d8f0 };
      this.feed = new Belt(s, [V(40, 1.3), V(40, FEED_Z), V(WX[2] + 2, FEED_Z)], 2.6, 0.8, 0.72, look);
      this.out = new Belt(s, [V(WX[2] + 2.6, OUT_Z), V(51.9, OUT_Z), V(51.9, 4.6), V(50, 4.6)], 2.4, 0.8, 0.72, { rail: 0xe0a02a, frame: 0x6a4a1c, tint: 0xf2dcae });
    }
    const g = buildPlant(T);
    g.position.set(x, 0, WZ);
    s.add(g);
    const at = (z: number, y: number) => {
      const p = new THREE.Group();
      p.position.set(x, y, WZ + z);
      s.add(p);
      return p;
    };
    const pad = V(x - 1.5, 9.1);
    const pm = buildPad('in');
    pm.position.copy(pad);
    s.add(pm);
    this.plants.push({
      T, x, pad, hands: [], made: 0,
      intake: new Stack(at(-1.35, 0.55), 12, (k, o) => o.set(((k % 4) - 1.5) * 0.34, 0.08 + Math.floor(k / 4) * 0.13, 0)),
      out: new Stack(at(1.55, 0), 6, (k, o) => o.set((k - 2.5) * 0.62, 0.2, 0)),
      beltS: this.feed.sAt(V(x, FEED_Z)), outS: this.out!.sAt(V(x, OUT_Z)), tag: new Tag(s, 2.5),
    });
    this.plants[this.plants.length - 1].tag.sprite.position.set(x, 4.1, WZ + 1);
    for (let k = 0; k < 2; k++) this.hire(i, instant);
    if (!instant) this.r.vfx.dust(V(x, WZ, 0.5), 30, 4);
  }

  hire(i: number, instant: boolean) {
    const P = this.plants[i];
    if (!P || P.hands.length >= BENCHES) return;
    const rig = buildWorker(roleOf(P.T.role));
    rig.workMove = 'work';
    rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    // the middle benches first
    const n = [1, 2, 0, 3][P.hands.length], bench = V(P.x - 2.1 + n * 1.4, WZ + 0.45, 0.93);
    const pos = instant ? V(bench.x, WZ - 0.32) : V(P.x, WZ + 3.6);
    this.r.scene.add(rig.root);
    P.hands.push({ rig, pos, yaw: 0, st: { walk: 0, amt: 0 }, bench, busy: false, t: rand(0, 1), onBench: null });
  }

  /* ---------------------------------------------------------------- stock */

  count() {
    let n = 0;
    for (const v of this.goods.values()) n += v;
    return n;
  }
  add(k: Good, n: number) {
    this.goods.set(k, (this.goods.get(k) ?? 0) + n);
  }
  packed(k: FishKind) {
    return this.isGood(k);
  }
  private isGood(k: FishKind): k is Good {
    return (GOODS as string[]).includes(k);
  }
  /** a fish some works lives on: the vans and tables leave it for them */
  keeps(k: FishKind) {
    return this.plants.some((P) => P.T.takes === k);
  }
  /** how many of this fish the lorries are still waiting for */
  needs(k: FishKind) {
    let n = 0;
    for (const o of this.orders) if (o.state !== 'out') for (const l of o.lines) if (l.k === k) n += this.left(o, k);
    return this.isGood(k) ? 0 : n;
  }
  /** the packed goods with most to spare, once the lorries' share and a small reserve are set aside */
  surplus(leaving: (k: FishKind) => number): { k: Good; n: number } | null {
    let best: { k: Good; n: number } | null = null;
    const keep = Math.floor((this.cap / Math.max(1, this.plants.length)) * 0.25);
    for (const [k, have] of this.goods) {
      let n = have - keep - leaving(k);
      for (const o of this.orders) if (o.state !== 'out') n -= Math.max(0, this.left(o, k));
      if (n > (best?.n ?? 0)) best = { k, n };
    }
    return best;
  }
  /** each works has its own share of the shelves, so one cannot crowd out the others */
  private roomFor(P: Plant) {
    const k = P.T.makes, coming = this.out!.items.filter((e) => e.k === k).length + P.out.count + P.hands.filter((h) => h.busy).length;
    return (this.goods.get(k) ?? 0) + coming < Math.floor(this.cap / this.plants.length);
  }
  /** do the works or the lorries want more of this fish than the ice house holds? */
  short(k: FishKind) {
    const n = this.r.store.get(k) ?? 0;
    return (this.keeps(k) && n < 12) || n < this.needs(k);
  }
  have(k: FishKind) {
    return this.isGood(k) ? this.goods.get(k) ?? 0 : this.r.store.get(k) ?? 0;
  }
  /** one packed box out of the warehouse, as a mesh at its door */
  take(k: Good) {
    const n = this.goods.get(k) ?? 0;
    if (n < 1) return null;
    this.goods.set(k, n - 1);
    const m = itemMesh(k);
    m.position.set(DEPOT_PAD.x, 1.1, DEPOT_PAD.z - 1.6);
    this.r.scene.add(m);
    return m;
  }
  putBack(k: FishKind) {
    if (this.isGood(k)) this.add(k, 1);
    else this.r.store.set(k, (this.r.store.get(k) ?? 0) + 1);
  }

  /* ---------------------------------------------------------------- orders */

  left(o: Order, k: FishKind) {
    const L = o.lines.find((l) => l.k === k);
    return L ? L.n - (o.got.get(k) ?? 0) - (o.resv.get(k) ?? 0) : 0;
  }
  /** the next armful a carrier could take to a lorry */
  job(spare: number): { o: Order; k: FishKind; n: number; from: 'goods' | 'store' } | null {
    for (const o of this.orders) {
      if (o.state === 'out') continue;
      for (const { k } of o.lines) {
        const good = this.isGood(k), n = Math.min(8, this.left(o, k), this.have(k), good ? 8 : spare);
        if (n > 0) return { o, k, n, from: good ? 'goods' : 'store' };
      }
    }
    return null;
  }
  book(o: Order, k: FishKind, n: number) {
    o.resv.set(k, Math.max(0, (o.resv.get(k) ?? 0) + n));
  }
  load(o: Order, k: FishKind, m: THREE.Mesh) {
    o.got.set(k, (o.got.get(k) ?? 0) + 1);
    this.r.fly(m, () => o.pos.clone().add(V(o.len / 2 - 0.5, 0, 1.5)));
  }
  padOf(o: Order) {
    return LANE_PAD(o.lane);
  }

  private makeOffer() {
    const tier = Math.floor(Math.random() * (this.tier + 1)), big = [1, 1.9, 3.4][tier];
    const raw: FishKind[] = (['trout', 'salmon'] as FishKind[]).concat(this.r.lvl('smoke') ? ['smoked'] : []);
    const packed = this.plants.map((P) => P.T.makes as FishKind);
    const kinds = new Set<FishKind>();
    if (packed.length) kinds.add(pick(packed));
    const want = Math.min(raw.length + packed.length, tier === 0 ? 1 + Number(Math.random() < 0.6) : 2 + Number(Math.random() < 0.5));
    while (kinds.size < want) kinds.add(pick(Math.random() < 0.55 && packed.length ? packed : raw));
    const base: Partial<Record<FishKind, number>> = { trout: 9, salmon: 6, smoked: 8, tins: 8, fillet: 5, caviar: 3 };
    const lines = [...kinds].map((k) => ({ k, n: Math.max(2, Math.round((base[k] ?? 5) * big * rand(0.75, 1.25) * (kinds.size > 2 ? 0.75 : 1))) }));
    const worth = lines.reduce((a, l) => a + FISH[l.k].value * l.n, 0);
    const busy = new Set([...this.offers, ...this.orders].map((o) => o.who)), who = pick(BUYERS.filter(([n]) => !busy.has(n)))[0];
    this.offers.push({ id: this.nextId++, who, lines, pay: Math.round((worth * this.r.price * rand(1.45, 1.8)) / 5) * 5, secs: Math.round(150 + 50 * tier + rand(0, 40)), left: 80, tier });
    if (this.offers.length === 1 && !this.office) this.r.sfx.bell();
  }

  /** how much of an offer could be loaded this minute, 0 to 1 */
  private ready(o: Offer) {
    let a = 0, b = 0;
    for (const l of o.lines) {
      a += Math.min(l.n, this.have(l.k));
      b += l.n;
    }
    return a / b;
  }

  /** a lorry sent for by you or the office pays more than one that simply turns up */
  accept(id: number, own = true) {
    const i = this.offers.findIndex((o) => o.id === id);
    const lane = Array.from({ length: this.lanes }, (_, k) => k).find((k) => !this.orders.some((o) => o.lane === k && !(o.state === 'out' && o.pos.x < 34)));
    if (i < 0 || lane === undefined) return;
    const O = this.offers.splice(i, 1)[0], T = LORRIES[O.tier];
    if (own) O.pay = BONUS(O.pay);
    const b = buildTruck({ ...T, body: BUYERS.find(([n]) => n === O.who)![1], sign: O.who });
    b.g.rotation.y = Math.PI;
    this.r.scene.add(b.g);
    this.orders.push({ ...O, left: O.secs, order: true, lane, g: b.g, wheels: b.wheels, pos: V(104, LANE(lane).z), len: T.len, state: 'in', got: new Map(), resv: new Map(), won: false, tag: new Tag(this.r.scene, 2.5) });
    this.key = '';
    this.r.sfx.pay();
    if (own && !this.office && innerWidth > 700) this.show(true);
    if (!own) this.r.banner('LORRY ON ITS WAY', `${O.who.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())} is coming for ${O.lines.map((l) => `${l.n} ${FISH[l.k].name.toLowerCase()}`).join(', ')}`);
  }

  /** the player's hands: load what a lorry still needs, or feed a works */
  interact(p: THREE.Vector3, carry: Stack) {
    if (!this.open) return false;
    const close = (q: THREE.Vector3, r = 1.15) => Math.hypot(p.x - q.x, p.z - q.z) < r;
    const grab = (ok: (k: FishKind) => boolean) => {
      let i = carry.items.length - 1;
      while (i >= 0 && (carry.items[i].fly || !ok(carry.items[i].k as FishKind))) i--;
      if (i < 0) return null;
      const e = carry.items.splice(i, 1)[0];
      carry.relayout();
      return e;
    };
    for (const o of this.orders)
      if (o.state === 'load' && close(LANE_PAD(o.lane), 1.3)) {
        const e = grab((k) => (o.lines.find((l) => l.k === k)?.n ?? 0) > (o.got.get(k) ?? 0));
        if (e) {
          this.load(o, e.k as FishKind, e.m);
          this.r.sfx.drop(carry.count);
        }
        return true;
      }
    for (const P of this.plants)
      if (close(P.pad) && P.intake.room > 0) {
        const e = grab((k) => k === P.T.takes);
        if (e) {
          this.r.hop(e.m, P.intake, e.k, 0.45, 1.6);
          this.r.sfx.drop(carry.count);
          return true;
        }
      }
    if (close(DEPOT_PAD)) {
      const o = carry.room > 0 ? this.orders.find((q) => q.state !== 'out' && q.lines.some((l) => this.isGood(l.k) && this.left(q, l.k) - carry.items.filter((e) => e.k === l.k).length > 0 && this.have(l.k) > 0)) : undefined;
      if (o) {
        const k = o.lines.find((l) => this.isGood(l.k) && this.left(o, l.k) - carry.items.filter((e) => e.k === l.k).length > 0 && this.have(l.k) > 0)!.k as Good, m = this.take(k);
        if (m) {
          this.r.hop(m, carry, k);
          this.r.sfx.pick(carry.count);
        }
      } else {
        const e = grab((k) => this.isGood(k) && !this.orders.some((q) => q.state !== 'out' && this.left(q, k) > 0));
        if (e) {
          this.putBack(e.k as FishKind);
          e.m.removeFromParent();
        }
      }
      return true;
    }
    return false;
  }

  /** a raw fish an order is waiting for: what you pick up first at the ice house */
  wanted(carry: Stack): FishKind | null {
    for (const o of this.orders) for (const l of o.lines) if (o.state !== 'out' && !this.isGood(l.k) && this.left(o, l.k) > carry.items.filter((e) => e.k === l.k).length && this.have(l.k) > 0) return l.k;
    return null;
  }

  /* ---------------------------------------------------------------- the frame */

  update(dt: number) {
    if (!this.open) return;
    this.updateFeed(dt);
    for (const P of this.plants) this.updatePlant(P, dt);
    const full = this.count() >= this.cap;
    this.out?.update(dt, (it) => {
      this.goods.set(it.k as Good, (this.goods.get(it.k as Good) ?? 0) + 1);
      it.m.removeFromParent();
      return true;
    });
    this.updateOrders(dt);
    const n = this.count();
    this.tag!.draw(`${full ? 'FULL' : 'STORE'} ${n}/${this.cap}`, n / this.cap, full ? '#ff8a6a' : '#ffffff');
    this.shelf.forEach((list, c) => {
      const have = this.goods.get(GOODS[c]) ?? 0;
      list.forEach((m, i) => (m.visible = have > (i * this.cap) / 3 / list.length));
    });
  }

  private updateFeed(dt: number) {
    const F = this.feed;
    if (!F) return;
    this.feedT -= dt;
    if (this.feedT <= 0 && F.canInsert(0)) {
      for (let j = 0; j < this.plants.length; j++) {
        const P = this.plants[(this.feedI + j) % this.plants.length], k = P.T.takes;
        const coming = P.intake.count + F.items.filter((it) => it.k === k).length;
        // never more than the ice house can spare
        if (coming >= 10 || this.have(k) < 1) continue;
        const f = this.r.fromStore(k);
        if (!f) continue;
        F.insert(f.m, k, 0);
        this.feedT = 0.35;
        this.feedI = (this.feedI + j + 1) % this.plants.length;
        break;
      }
    }
    for (const P of this.plants) {
      if (P.intake.room <= 0) continue;
      const it = F.items.find((x) => x.k === P.T.takes && Math.abs(x.s - P.beltS) < 0.25);
      if (!it) continue;
      F.remove(it);
      this.r.hop(it.m as THREE.Mesh, P.intake, P.T.takes, 0.5, 0.9);
    }
    F.update(dt, (it) => {
      // missed its works: back to the cold
      this.putBack(it.k as FishKind);
      it.m.removeFromParent();
      return true;
    });
  }

  private updatePlant(P: Plant, dt: number) {
    const seen = this.r.sees(V(P.x, WZ), 6);
    let idle = 0;
    for (const h of P.hands) {
      let sp = 0;
      const post = V(h.bench.x, WZ - 0.32);
      if (Math.hypot(h.pos.x - post.x, h.pos.z - post.z) > 0.12) {
        // in by the side of the benches
        const to = h.pos.z > WZ + 0.9 ? V(P.x + 2.75, WZ + 0.8) : Math.abs(h.pos.x - post.x) > 0.12 && h.pos.z > WZ - 0.2 ? V(P.x + 2.75, WZ - 0.35) : post;
        sp = this.r.step(h, to, 2.4, dt);
      } else {
        h.yaw = 0;
        if (!h.busy && this.roomFor(P) && P.out.room > P.hands.filter((q) => q.busy).length && P.intake.items.filter((e) => !e.fly).length >= P.T.per) {
          for (let i = 0; i < P.T.per; i++) {
            const at = P.intake.items.findIndex((e) => !e.fly), e = P.intake.items.splice(at, 1)[0];
            if (i) e.m.removeFromParent();
            else {
              this.r.scene.attach(e.m);
              h.onBench = e.m;
              e.m.position.copy(h.bench).y += 0.06;
              e.m.rotation.set(0, 0.15, 0);
            }
          }
          P.intake.relayout();
          h.busy = true;
          h.t = 0;
        }
        if (h.busy) {
          h.t += dt;
          if (h.t >= P.T.secs) {
            h.busy = false;
            h.onBench?.removeFromParent();
            h.onBench = null;
            P.made++;
            const m = itemMesh(P.T.makes);
            m.position.copy(h.bench);
            this.r.scene.add(m);
            this.r.hop(m, P.out, P.T.makes, 0.45, 0.7);
          }
        } else idle++;
      }
      h.rig.work = h.busy ? 0.9 : 0;
      this.r.pose(h, sp, false, dt);
    }
    if (P.out.count && this.out!.canInsert(P.outS)) {
      const i = P.out.items.findIndex((e) => !e.fly);
      if (i >= 0) {
        const e = P.out.items.splice(i, 1)[0];
        P.out.relayout();
        this.r.scene.add(e.m);
        this.out!.insert(e.m, e.k, P.outS);
      }
    }
    if (P.T.makes === 'tins' && seen && Math.random() < dt * 4 * (P.hands.length - idle)) this.r.vfx.smoke(V(P.x + 2.35, WZ - 1.3, 3.9), 1, 0.5, 0.95, 1.6);
    P.tag.sprite.visible = seen;
    if (!seen) return;
    const n = P.intake.count, name = FISH[P.T.takes].name;
    if (idle === P.hands.length && !this.roomFor(P)) P.tag.draw('SHELF IS FULL', null, '#ff8a6a');
    else if (idle === P.hands.length && n < P.T.per) P.tag.draw(`NEEDS ${name}`, null, '#ffd25a');
    else P.tag.draw(`${name} TO ${P.T.makes === 'fillet' ? 'FILLETS' : P.T.makes.toUpperCase()}`, n / 12, '#8fe07a');
  }

  private updateOrders(dt: number) {
    this.offerT -= dt;
    if (this.offerT <= 0) {
      this.offerT = rand(16, 26) * lerp(1.4, 0.8, this.r.sat);
      if (this.offers.length < 3) this.makeOffer();
    }
    for (const o of [...this.offers]) if ((o.left -= dt) <= 0) this.offers.splice(this.offers.indexOf(o), 1);
    if (this.office && (this.officeT -= dt) <= 0) {
      // the office takes the order it can best fill, and does not promise what is not there
      this.officeT = 3;
      const best = this.offers.reduce<Offer | null>((a, o) => (this.ready(o) > (a ? this.ready(a) : 0.34) ? o : a), null);
      if (best) this.accept(best.id);
    }
    if (!this.office && this.r.lvl('carrier') > 0) {
      // left alone for a while, a lorry comes anyway, if most of its load is on the shelves
      const o = this.offers.find((q) => q.left < 64 && this.ready(q) >= 0.6);
      if (o) this.accept(o.id, false);
    }
    for (const o of [...this.orders]) {
      const tx = o.state === 'out' ? -76 : LANE(o.lane).x - o.len / 2, d = o.pos.x - tx;
      const s = o.state === 'load' ? 0 : Math.min(Math.max(0, d), (o.state === 'in' ? Math.min(11, d * 1.2 + 0.4) : 8) * dt);
      o.pos.x -= s;
      for (const w of o.wheels) w.rotation.z -= s / 0.4;
      if (o.state === 'in' && d < 0.06) {
        o.state = 'load';
        if (this.r.close(o.pos, 24)) this.r.sfx.horn();
      }
      const total = o.lines.reduce((a, l) => a + l.n, 0), got = o.lines.reduce((a, l) => a + (o.got.get(l.k) ?? 0), 0);
      if (o.state !== 'out') {
        o.left -= dt;
        if (got >= total || o.left <= 0) this.send(o, got, total);
      }
      o.g.position.copy(o.pos);
      o.tag.sprite.position.set(o.pos.x, 4, o.pos.z);
      o.tag.sprite.visible = this.r.sees(o.pos, 7) && o.pos.x > 0;
      if (o.state === 'out') o.tag.draw(o.won ? 'DELIVERED!' : 'TOO LATE', null, o.won ? '#8fe07a' : '#ff6a5a');
      else o.tag.draw(`${o.who} ${got}/${total}`, o.left / o.secs);
      if (o.state === 'out' && d < 0.5) {
        this.r.scene.remove(o.g);
        o.tag.dispose();
        this.orders.splice(this.orders.indexOf(o), 1);
      }
    }
  }

  private send(o: Order, got: number, total: number) {
    o.state = 'out';
    o.won = got >= total;
    const at = o.pos.clone();
    if (o.won) {
      const quick = o.left / o.secs > 0.4;
      this.done++;
      this.r.sat = clamp(this.r.sat + 0.06, 0, 1);
      this.r.payCoins(Math.round(o.pay * (quick ? 1.15 : 1)), at);
      this.r.sfx.build();
      if (this.r.close(at, 24) || !this.office) this.r.banner('ORDER DELIVERED', `${o.who.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())} paid ${Math.round(o.pay * (quick ? 1.15 : 1))} coins${quick ? ', with a bonus for speed' : ''}`);
    } else {
      // they take what there is, for less
      this.r.sat = clamp(this.r.sat - 0.07, 0, 1);
      if (got) this.r.payCoins(Math.round((o.pay * got * 0.55) / total), at);
      else this.r.lose(Math.round(o.pay * 0.08), at);
      if (!this.office) this.r.banner('ORDER LATE', 'They left with only part of it, and paid less');
    }
    this.r.sold(got);
  }

  /** the order book on screen */
  hud(on: boolean) {
    this.el.classList.toggle('on', on && this.open);
    if (!on || !this.open) return;
    const name = (l: Line, n: string) => `<li>${FISH[l.k].name}<b>${n}</b></li>`;
    const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const live = this.orders.filter((o) => o.state !== 'out');
    const free = this.lanes > live.length;
    const btn = this.office ? `ORDERS <b>${live.length}</b>` : `ORDERS <b>${this.offers.length}</b>`;
    const list = !this.shown ? '' : [
      ...live.map((o) => `<div class="ord live"><h4>${o.who}<i>${time(Math.max(0, o.left))}</i></h4><ul>${o.lines.map((l) => name(l, `${o.got.get(l.k) ?? 0}/${l.n}`)).join('')}</ul><p>${o.state === 'in' ? 'Lorry on its way' : 'Loading in the yard'} · ${o.pay} coins</p></div>`),
      ...this.offers.map((o) => `<div class="ord"><h4>${o.who}</h4><ul>${o.lines.map((l) => name(l, `${l.n}${this.have(l.k) >= l.n ? '' : ` <em>have ${this.have(l.k)}</em>`}`)).join('')}</ul>${this.office ? '<p>The sales office is handling this</p>' : `<button type="button" data-id="${o.id}"${free ? '' : ' disabled'}>${free ? `Accept now for ${BONUS(o.pay)} coins` : 'Lorry yard is full'}</button>`}</div>`),
    ].join('') || '<p class="none">No orders yet. The next one will ring the bell.</p>';
    const key = btn + list;
    if (key === this.key) return;
    this.key = key;
    this.el.querySelector('#ord-btn')!.innerHTML = btn;
    this.el.querySelector('#ord-btn')!.classList.toggle('new', !this.office && this.offers.length > 0 && !live.length);
    this.el.querySelector('#ord-list')!.innerHTML = list;
  }
}
