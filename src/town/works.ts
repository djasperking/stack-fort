/**
 * The town's businesses. Timber: lumber camps fell trees, sawmills cut planks. Fish: docks and their boats
 * land the catch, smokehouses cure it. Pickups carry goods from one to the next and into store, at the town
 * hall or a trading post, and buyers' lorries come in at the gate to fetch them. Nothing waits for a click.
 */
import * as THREE from 'three';
import { Route, type Ride } from '../game/roads';
import { itemMesh } from '../game/items';
import { clamp, dampAngle, mat, mergeByMaterial, part, pick, rand } from '../game/util';
import type { Vfx } from '../game/vfx';
import { surface } from '../game/surfaces';
import { TRUCKS, Tag, V, buildTruck, type TruckType } from '../forest/models';
import { buildBoat, buildJetty } from '../river/models';
import { lane, type Folk, type Job } from './folk';
import type { Land } from './land';
import { ALL_GOODS, CELL, DAY, GATE, GATE_X, GOODS, H, HALF_Z, LEARNED, SPEC, W, at, idx, inside, priceOf, riverX, wet, type Building, type Good, type Kind, type Plan } from './plan';

/** a vehicle on an errand: there, a stop, and back again */
interface Trip {
  ride: Ride;
  cells: number[];
  stop: number;
  wait: number;
  done: boolean;
  /** where it comes from and goes to; `from` is null for a buyer from outside */
  from: Building | null;
  to: Building;
  act: () => void;
  bed: THREE.Object3D | null;
  line?: 'timber' | 'fish';
}
interface Boat {
  g: THREE.Group;
  net: THREE.Object3D;
  jetty: THREE.Object3D;
  home: THREE.Vector3;
  /** which way the river lies: 1 east, -1 west */
  side: number;
  z0: number;
  z1: number;
  to: THREE.Vector3;
  st: 'home' | 'out' | 'fish' | 'back';
  t: number;
  yaw: number;
}
/** what a building's own day has looked like */
interface Shop { full: boolean; prog: number; wait: number; trip: Trip | null; coming: number; tag: string }

const LOAD = 12, HEAP = 30;
const UP = new THREE.Vector3(0, 1, 0);
/** where people stand to work: x, z, and the point they face */
const PLACES: Partial<Record<Kind, [number, number, number, number][]>> = {
  mill: [[-1.6, 1.0, -1.6, -0.2], [1.7, 1.0, 1.7, -0.2], [-2.6, -1.4, -2.6, -0.2], [2.6, -1.4, 2.6, -0.2], [-3.9, 3.4, -5, 3.4]],
  smoke: [[-1.6, 2.3, -1.6, 1.4], [1.5, 1.7, 1.5, 1.0], [-0.2, 0.9, -1.1, 0]],
  depot: [[-3.4, 1.4, -3.4, -2], [0, 1.3, 0, -2], [2.4, 1.6, 3.4, -2]],
  yard: [[-1.6, -0.2, -1.6, -1], [-0.3, -0.2, -0.3, -1], [1.7, 0.2, 1.7, -0.6]],
  garage: [[-1.8, 2.6, -3.6, 1], [1.8, 2.2, 3.6, 0.6]],
  power: [[-2.2, 2.6, -1.6, 2.2], [3.1, 0.4, 1.4, 0], [-0.2, 2.9, 0, 3.6]],
  camp: [[1.9, 2.0, 1.9, 1.2], [1.1, 1.2, 1.9, 1.2]],
};
/** where goods are stacked: x, z of the first pile, the step to the next, and how many */
type Heap = [number, number, number, number, number];
const HEAPS: Partial<Record<Kind, { in?: Heap; out?: Heap; stock?: [Good, Heap][] }>> = {
  camp: { out: [-1.7, 1.7, 0, 0, 1] },
  mill: { in: [-4.2, 3.4, 0, 0, 1], out: [2.4, 3.6, 1.35, 0, 3] },
  dock: { out: [0.6, 0.9, 0.8, 0, 3] },
  smoke: { in: [-2.4, 2.6, 0, 0, 1], out: [0.9, 2.5, 0.8, 0, 3] },
  hall: { stock: [['log', [-4.4, 5.0, 0, 0, 1]], ['plank', [-2.4, 5.1, 0, 0, 1]], ['fish', [2.7, 5.0, 0, 0, 1]], ['smoked', [3.6, 5.0, 0, 0, 1]]] },
  depot: { stock: [['log', [-4.4, -1.3, 0, -1.3, 3]], ['plank', [-2.6, -1.2, 0, -1.3, 3]], ['plank', [-1.0, -1.2, 0, -1.3, 3]], ['fish', [0.9, -1.0, 0, -0.75, 6]], ['smoked', [2.6, -1.0, 0, -0.75, 6]]] },
};
/** how many goods one drawn piece stands for, how many lie side by side, and how high each layer is */
const PIECE: Record<Good, { n: number; high: number; tall: number }> = { log: { n: 1.6, high: 0.3, tall: 5 }, plank: { n: 4, high: 0.42, tall: 3 }, fish: { n: 4, high: 0.3, tall: 4 }, smoked: { n: 4, high: 0.3, tall: 4 } };

const crate = (fish: number, box: number) => {
  const g = new THREE.Group();
  part(new THREE.BoxGeometry(0.66, 0.06, 0.5), mat(box, 0.8), 0, 0.03, 0, g);
  for (const s of [-1, 1]) {
    part(new THREE.BoxGeometry(0.66, 0.24, 0.05), mat(box, 0.8), 0, 0.14, s * 0.23, g);
    part(new THREE.BoxGeometry(0.05, 0.24, 0.5), mat(box, 0.8), s * 0.31, 0.14, 0, g);
  }
  for (let i = 0; i < 4; i++) part(new THREE.SphereGeometry(0.09, 6, 5), mat(fish, 0.35, 0.3), -0.2 + i * 0.13, 0.22, (i % 2) * 0.06 - 0.03, g).scale.set(0.7, 0.55, 2);
  mergeByMaterial(g);
  return g;
};
const bundle = () => {
  const g = new THREE.Group();
  const pale = surface(new THREE.MeshStandardMaterial({ color: 0xf0cf98, roughness: 0.85 }), 'plank');
  for (let y = 0; y < 3; y++) for (let z = 0; z < 4; z++) part(new THREE.BoxGeometry(1.2 - ((y + z) % 3) * 0.04, 0.11, 0.22), pale, 0, 0.06 + y * 0.125, -0.36 + z * 0.24, g);
  for (const x of [-0.35, 0.35]) part(new THREE.BoxGeometry(0.05, 0.4, 0.97), mat(0x2a2c30, 0.6), x, 0.2, 0, g);
  mergeByMaterial(g);
  return g;
};

export class Works {
  private shops = new Map<Building, Shop>();
  private trips: Trip[] = [];
  private boats = new Map<Building, Boat>();
  private shapes: Record<Good, THREE.Object3D>;
  private heaps: { mesh: THREE.InstancedMesh; good: Good; local: THREE.Matrix4 }[] = [];
  private pops: { tag: Tag; t: number }[] = [];
  private slow = 0;
  private buyT = 8;
  private readonly most = matchMedia('(pointer: coarse)').matches ? 5 : 11;
  private smokeT = 0;
  day = 0;
  /** no buyers while the dead are at the wall */
  shut = () => false;
  /** coins from a sale, and which business earned them */
  onSale: (line: 'timber' | 'fish', coins: number, at: THREE.Vector3) => void = () => undefined;
  near = (_: THREE.Vector3) => true;

  constructor(private scene: THREE.Scene, private plan: Plan, private folk: Folk, private land: Land, private vfx: Vfx) {
    const log = new THREE.Group(), l = itemMesh('log');
    l.position.set(0, 0.16, 0);
    l.scale.set(1.5, 1, 1);
    log.add(l);
    this.shapes = { log, plank: bundle(), fish: crate(0xb8cbd6, 0x3a7fae), smoked: crate(0xe09a3a, 0xc9a06a) };
    for (const good of ALL_GOODS) {
      const o = this.shapes[good];
      o.updateMatrixWorld(true);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        const mesh = new THREE.InstancedMesh(m.geometry, m.material, 420);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        this.heaps.push({ mesh, good, local: m.matrixWorld.clone() });
      });
    }
    folk.job = (b, n, kid) => this.place(b, n, kid);
  }

  shop(b: Building) {
    let s = this.shops.get(b);
    if (!s) this.shops.set(b, (s = { full: false, prog: 0, wait: 0, trip: null, coming: 0, tag: '' }));
    return s;
  }
  /** why a workplace has stopped, or nothing */
  trouble(b: Building) {
    return this.shops.get(b)?.tag ?? '';
  }

  /* ---------------------------------------------------------------- when the town changes */

  rethink() {
    const P = this.plan, here = new Set(P.list);
    for (const b of this.shops.keys()) if (!here.has(b)) this.shops.delete(b);
    for (const [b, o] of this.boats)
      if (!here.has(b)) {
        o.g.removeFromParent();
        o.jetty.removeFromParent();
        this.boats.delete(b);
      }
    for (const b of P.list) if (b.kind === 'dock' && !this.boats.has(b)) this.launch(b);
    for (const [b, o] of this.boats) this.waters(b, o);
    for (const t of [...this.trips]) if (!here.has(t.to) || (t.from && !here.has(t.from)) || t.cells.some((k) => !P.road[k])) this.finish(t);
  }

  private launch(b: Building) {
    const p = at(b.k), side = p.x < riverX(p.z) ? 1 : -1, end = riverX(p.z) - side * 4.1, from = p.x + side * 2.6;
    const jetty = buildJetty(0, -Math.abs(end - from), 1.7);
    jetty.position.set(from, 0.08, p.z);
    jetty.rotation.y = (-side * Math.PI) / 2;
    this.scene.add(jetty);
    const boat = buildBoat(pick([0xb8463a, 0x2f6f95, 0x3f7a4a, 0xd9a21f]));
    const home = V(end - side * 1.6, p.z + 2.1, -0.36);
    boat.g.position.copy(home);
    this.scene.add(boat.g);
    this.boats.set(b, { g: boat.g, net: boat.net, jetty, home, side, z0: 0, z1: 0, to: home.clone(), st: 'home', t: rand(2, 6), yaw: side > 0 ? 0 : Math.PI });
  }
  /** how far a boat can go up and down the river before a bridge */
  private waters(b: Building, o: Boat) {
    const j = Math.floor(b.k / W), bridge = (r: number) => {
      for (let i = 0; i < W; i++) if (this.plan.road[idx(i, r)] && wet(idx(i, r))) return true;
      return false;
    };
    const go = (d: number) => {
      let r = j;
      while (inside(0, r + d) && Math.abs(r + d - j) <= 5 && r + d > 0 && r + d < H - 1 && !bridge(r + d)) r += d;
      return at(idx(0, r)).z;
    };
    o.z0 = go(-1);
    o.z1 = go(1);
  }

  /** where somebody works next: a place to stand, which way to face, and for how long */
  private place(b: Building, n: number, kid = false): Job | null {
    const P = this.plan, mid = P.middle(b), turn = (b.turn * Math.PI) / 2;
    if (b.kind === 'school' || b.kind === 'clinic') {
      // lessons and the doctor's rooms are indoors; children come out to play in between
      const door = V(0, b.kind === 'school' ? -0.5 : 1).applyAxisAngle(UP, turn).add(mid);
      if (Math.random() < (kid ? 0.5 : 0.6)) return { pos: door, yaw: turn + Math.PI, act: 'idle', t: rand(8, 15), hide: true };
      const [x, z] = b.kind === 'clinic' ? pick([[0, 1.9], [1.3, 1.8]]) : pick([[-1.6, 1.4], [-1.2, 3.2], [0, 2.2], [0.4, 4], [1.6, 3], [1.5, 1.2], [-3.4, 4.5], [3.6, 4.4], [-3.4, 1]]);
      return { pos: V(x + rand(-0.5, 0.5), z + rand(-0.4, 0.4)).applyAxisAngle(UP, turn).add(mid), yaw: rand(-3, 3), act: 'idle', t: kid ? rand(0.6, 3) : rand(5, 10), run: kid };
    }
    if (b.kind === 'camp' && (n > 0 || Math.random() < 0.6)) {
      const taken = new Set(this.folk.agents.map((a) => a.job?.tree));
      const list = this.land.timber(b.k, SPEC.camp.reach!).filter((i) => !taken.has(i) && this.land.standing(i) && this.open(b, this.land.tree(i)));
      if (list.length) {
        const i = pick(list), t = this.land.tree(i), d = V(mid.x - t.x, mid.z - t.z).normalize();
        return { pos: V(t.x + d.x * 0.95, t.z + d.z * 0.95), yaw: Math.atan2(-d.x, -d.z), act: 'attack', t: rand(12, 20), tree: i };
      }
    }
    if (b.kind === 'dock') {
      const o = this.boats.get(b);
      if (!o) return null;
      const x = mid.x + o.side * (3.4 + (n % 3) * 1.9), s = n % 2 ? 1 : -1;
      return { pos: V(x, mid.z + s * 0.45, 0.08), yaw: s > 0 ? 0 : Math.PI, act: 'idle', t: rand(15, 28), rod: true };
    }
    const list = PLACES[b.kind];
    if (!list) return null;
    const [x, z, fx, fz] = list[n % list.length], q = V(x, z).applyAxisAngle(UP, turn), f = V(fx, fz).applyAxisAngle(UP, turn);
    return { pos: q.clone().add(mid), yaw: Math.atan2(f.x - q.x, f.z - q.z), act: 'attack', t: rand(9, 18) };
  }
  /** can somebody walk straight from the camp to this tree? */
  private open(b: Building, t: { x: number; z: number }) {
    const m = this.plan.middle(b), n = Math.ceil(Math.hypot(t.x - m.x, t.z - m.z) / 1.5);
    for (let i = 1; i <= n; i++) {
      const x = m.x + ((t.x - m.x) * i) / n, z = m.z + ((t.z - m.z) * i) / n, k = idx(clamp(Math.floor((x + (W * CELL) / 2) / CELL), 0, W - 1), clamp(Math.floor((z + HALF_Z) / CELL), 0, H - 1));
      const o = this.plan.on[k];
      if ((o && o !== b) || wet(k)) return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------- errands */

  private send(T: TruckType, k: number, cells: number[], from: Building | null, to: Building, act: () => void, cargo?: [Good, number]) {
    const b = buildTruck({ ...T, len: T.len }), out = cells.length > 1 ? lane(cells, 1.05) : [], back = cells.length > 1 ? lane([...cells].reverse(), 1.05) : [];
    b.g.scale.setScalar(k);
    this.scene.add(b.g);
    const there = from ? out : [V(GATE_X + 1.05, 125), ...(out.length ? out : [V(GATE_X + 1.05, HALF_Z - 3)])];
    const home = from ? back : [...(back.length ? back : [V(GATE_X - 1.05, HALF_Z - 3)]), V(GATE_X - 1.05, 125)];
    const ride = this.folk.traffic.add(b.g, b.wheels, T.len * k, new Route([...there, ...home], 2));
    if (cargo) this.fill(b.bedG, b.bedL, cargo[0], cargo[1]);
    const t: Trip = { ride, cells, stop: new Route(there, 2).len - 1.2, wait: 0, done: false, from, to, act, bed: b.bedG };
    this.trips.push(t);
    return t;
  }
  private fill(bed: THREE.Object3D, long: number, good: Good, n: number) {
    bed.clear();
    const s = good === 'log' || good === 'plank' ? 1.3 : 0.72, across = Math.max(1, Math.floor(long / s)), all = Math.min(across * 4, Math.ceil(n / PIECE[good].n));
    for (let i = 0; i < all; i++) {
      const o = this.shapes[good].clone(), row = Math.floor(i / across), two = good === 'fish' || good === 'smoked';
      o.position.set(((i % across) - (across - 1) / 2) * s, (two ? Math.floor(row / 2) : good === 'log' ? Math.floor(row / 3) : row) * PIECE[good].high, two ? (row % 2 ? 0.3 : -0.3) : good === 'log' ? ((row % 3) - 1) * 0.36 : 0);
      bed.add(o);
    }
  }
  private finish(t: Trip) {
    if (!t.done) {
      t.done = true;
      t.act();
    }
    if (t.from) {
      const s = this.shops.get(t.from);
      if (s?.trip === t) s.trip = null;
    }
    this.folk.traffic.remove(t.ride);
    this.trips.splice(this.trips.indexOf(t), 1);
  }

  /** the nearest of these buildings by road that has room */
  private nearest(b: Building, list: Building[]) {
    let best: { to: Building; cells: number[] } | null = null;
    for (const to of list) {
      if (!to.linked) continue;
      const cells = this.plan.path(b.road, to.road);
      if (cells.length && (!best || cells.length < best.cells.length)) best = { to, cells };
    }
    return best;
  }
  private dispatch(b: Building, s: Shop) {
    const good = SPEC[b.kind].to!, n = Math.min(LOAD, Math.floor(b.out)), P = this.plan;
    const next = P.list.filter((o) => SPEC[o.kind].from === good && (P.staff.get(o) ?? 0) > 0 && o.in + this.shop(o).coming + n <= HEAP);
    const room = (o: Building) => SPEC[o.kind].room! - P.held(o) - this.shop(o).coming >= n;
    const w = this.nearest(b, next) ?? this.nearest(b, P.list.filter((o) => SPEC[o.kind].room && room(o)));
    if (!w) return false;
    const { to, cells } = w, S = this.shop(to);
    b.out -= n;
    S.coming += n;
    const act = () => {
      S.coming -= n;
      if (SPEC[to.kind].from === good) to.in += n;
      else to.stock[good] += n;
    };
    // next door, or a very busy town: carried round by hand
    if (s.trip || cells.length < 2 || this.trips.filter((t) => t.from).length >= this.most) act();
    else s.trip = this.send({ ...TRUCKS[0], sign: undefined, body: GOODS[good].line === 'timber' ? 0x8a5a2a : 0x2f6f95 }, 0.84, cells, b, to, act, [good, n]);
    return true;
  }

  /** a buyer: takes what one line of business has in store, the best of it first */
  private buyer() {
    const P = this.plan, stores = P.list.filter((b) => SPEC[b.kind].room && b.linked && (b.kind === 'hall' || (P.staff.get(b) ?? 0) > 0));
    let best: { b: Building; line: 'timber' | 'fish'; n: number } | null = null;
    for (const b of stores)
      for (const line of ['timber', 'fish'] as const) {
        const n = ALL_GOODS.reduce((a, g) => a + (GOODS[g].line === line ? b.stock[g] : 0), 0);
        if (n >= 6 && !this.trips.some((t) => !t.from && t.to === b && !t.done && t.line === line) && (!best || n > best.n)) best = { b, line, n };
      }
    if (!best) return false;
    const { b, line } = best, big = b.kind === 'depot', cells = P.path(idx(GATE, H - 1), b.road);
    if (!cells.length) return false;
    const T = line === 'timber' ? { ...TRUCKS[big ? 2 : 1], len: big ? 7.4 : 6, body: pick([0xb8322a, 0xd9a21f, 0x3a6b3a]) } : { ...TRUCKS[4], len: big ? 6.6 : 5.6, body: pick([0xe8e4dc, 0xd8e6ee]), sign: 'HARROW FISH CO' };
    const trip = this.send(T, 0.86, cells, null, b, () => {
      let left = big ? 80 : 24, coins = 0, main: Good = line === 'timber' ? 'plank' : 'smoked', took = 0;
      for (const g of (line === 'timber' ? ['plank', 'log'] : ['smoked', 'fish']) as Good[]) {
        const n = Math.min(left, b.stock[g]);
        if (!n) continue;
        if (!took) main = g;
        took += n;
        b.stock[g] -= n;
        left -= n;
        coins += n * priceOf(g, this.day) * (big ? 1.2 : 1) * P.fx.sale;
      }
      if (!coins) return;
      if (line === 'timber' && trip.bed) this.fill(trip.bed, T.len * 0.5, main, took);
      const p = P.middle(b);
      this.onSale(line, coins, p);
      const tag = new Tag(this.scene);
      tag.draw(`+${Math.round(coins)}`, null, '#ffe08a');
      tag.sprite.position.copy(p).setY(6);
      this.pops.push({ tag, t: 0 });
      this.vfx.sparks(p.clone().setY(2.5), 8, 2, 0xffd25a);
    });
    trip.line = line;
    return true;
  }

  /* ---------------------------------------------------------------- every frame */

  update(dt: number, hour: number) {
    const P = this.plan, open = hour > 7 && hour < 18, T = this.folk.traffic;
    for (const b of P.list) {
      const S = SPEC[b.kind];
      if (!S.to) continue;
      const s = this.shop(b), men = P.staff.get(b) ?? 0;
      s.tag = !b.linked ? '' : !men ? 'NO WORKERS' : s.full && b.out >= HEAP - 0.5 ? 'STORES FULL' : '';
      if (!b.linked || !men || !open || b.out >= HEAP) continue;
      let make = (men * S.each! * dt * (1 + LEARNED * clamp(P.learn + P.fx.learn, 0, 1.2)) * P.fx.work) / (DAY * (11 / 24));
      if (S.from) {
        make = Math.min(make, b.in);
        b.in -= make;
      }
      b.out += make;
      if (b.kind === 'camp' && (s.prog += make) >= 5) {
        const jacks = this.folk.agents.filter((a) => a.who.job === b && a.st === 'work' && a.job?.tree !== undefined && !a.path.length && this.land.standing(a.job.tree)), list = this.land.timber(b.k, S.reach!);
        if (!list.length) {
          b.out -= make;
          s.prog = 5;
          s.tag = 'NO TREES';
          continue;
        }
        s.prog -= 5;
        const a = jacks.length ? pick(jacks) : null, n = a ? a.job!.tree! : pick(list);
        // it falls away from whoever swung the axe
        this.land.fell(n, a ? a.yaw : undefined);
        if (a) a.t = Math.min(a.t, 1.2);
        const t = this.land.tree(n);
        if (this.near(V(t.x, t.z))) this.vfx.dust(V(t.x, t.z), 6, 2);
      }
    }
    if ((this.slow -= dt) <= 0) {
      this.slow = 1;
      for (const b of P.list) {
        if (!SPEC[b.kind].to || !b.linked) continue;
        const s = this.shop(b);
        s.wait = b.out >= 1 ? s.wait + 1 : 0;
        // while the pickup is out, what piles up is carried round by hand
        if (s.trip ? b.out >= LOAD * 1.8 : b.out >= LOAD || (b.out >= 2 && s.wait > 25)) {
          s.full = !this.dispatch(b, s);
          if (!s.full) s.wait = 0;
        }
      }
      this.stack();
    }
    if ((this.buyT -= dt) <= 0) {
      const posts = P.list.filter((b) => b.kind === 'depot').length;
      this.buyT = hour > 6 && hour < 20 && !this.shut() && this.trips.filter((t) => !t.from).length < 3 + posts * 2 && this.buyer() ? rand(9, 14) / (1 + posts * 0.7) : 2;
    }
    for (const t of [...this.trips]) {
      const left = t.stop - t.ride.s;
      if (!t.done && left < 0.3) {
        t.wait += dt;
        if (t.wait > (t.from ? 1.6 : 3)) {
          t.done = true;
          if (t.from && t.bed) t.bed.clear();
          t.act();
        }
        continue;
      }
      if (T.drive(t.ride, dt, t.done ? 7.5 : Math.min(8.5, left * 1.4 + 0.6), false) < 0.3) this.finish(t);
    }
    for (const [b, o] of this.boats) this.sail(b, o, dt, open);
    for (const p of [...this.pops]) {
      p.t += dt;
      p.tag.sprite.position.y += dt * 1.3;
      if (p.t > 2.4) {
        p.tag.dispose();
        this.pops.splice(this.pops.indexOf(p), 1);
      }
    }
    if ((this.smokeT -= dt) <= 0) {
      this.smokeT = 0.3;
      for (const b of P.list) {
        if (b.kind !== 'smoke' || !open || !(P.staff.get(b) ?? 0) || b.in <= 0) continue;
        const p = V(-1.8, -1.7).applyAxisAngle(UP, (b.turn * Math.PI) / 2).add(P.middle(b));
        if (this.near(p)) this.vfx.smoke(p.setY(5.1), 1, 1.1, 0.6, 2.8);
      }
    }
  }
  /** labels keep their size on screen however far away the view is */
  labels(size: number) {
    for (const p of this.pops) p.tag.sprite.scale.set(size * 1.2, size * 0.45, 1);
  }

  private sail(b: Building, o: Boat, dt: number, open: boolean) {
    const p = o.g.position, men = this.plan.staff.get(b) ?? 0, go = open && men > 1 && b.linked;
    o.t -= dt;
    if (o.st === 'home' && go && o.t <= 0) {
      const z = rand(o.z0, o.z1);
      o.to.set(riverX(z) + rand(-1.8, 1.8), p.y, z);
      o.st = 'out';
    } else if (o.st === 'fish' && (o.t <= 0 || !go)) {
      o.to.copy(o.home);
      o.st = 'back';
    }
    if (o.st === 'out' || o.st === 'back') {
      // along the middle of the river, then in to the jetty
      const dz = o.to.z - p.z, near = Math.abs(dz) < (o.st === 'back' ? 0.5 : 3.5), slip = Math.abs(p.x - riverX(p.z)) > 2.2 ? 0.7 : 2.5, x = near ? o.to.x : riverX(p.z + Math.sign(dz) * 2), dx = x - p.x, len = Math.hypot(dx, near ? dz : slip), v = 2.4 * dt;
      if (Math.hypot(o.to.x - p.x, dz) < 0.25) {
        o.t = o.st === 'out' ? rand(10, 18) : rand(4, 8);
        o.st = o.st === 'out' ? 'fish' : 'home';
      } else {
        const ax = dx / (len || 1), az = (near ? dz : Math.sign(dz) * slip) / (len || 1);
        p.x += ax * v;
        p.z += az * v;
        o.yaw = dampAngle(o.yaw, Math.atan2(-az, ax), 2.5, dt);
      }
    } else if (o.st === 'home') o.yaw = dampAngle(o.yaw, o.side > 0 ? 0 : Math.PI, 1.5, dt);
    o.net.position.y = o.st === 'fish' ? 0.1 + Math.sin(o.t * 1.4) * 0.35 : 1.4;
    o.g.rotation.set(Math.sin(o.t * 1.7) * 0.03, o.yaw, Math.sin(o.t * 1.1) * 0.025);
  }
  /** the crew of each boat that is out: where they stand and which way they look */
  crews(each: (p: THREE.Vector3, yaw: number, look: number) => void) {
    for (const o of this.boats.values()) {
      if (o.st === 'home') continue;
      const q = V(-1.05, 0.25).applyAxisAngle(UP, o.yaw).add(o.g.position);
      q.y += 0.6;
      each(q, o.yaw - Math.PI / 2, 0);
    }
  }

  private stack() {
    const lists: Record<Good, THREE.Matrix4[]> = { log: [], plank: [], fish: [], smoked: [] };
    const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const pile = (b: Building, good: Good, n: number, [x, z, sx, sz, piles]: Heap) => {
      const { n: each, high, tall } = PIECE[good], mid = this.plan.middle(b), turn = (b.turn * Math.PI) / 2, all = Math.min(Math.ceil(n / each - 0.01), good === 'log' ? piles * 15 : piles * tall);
      q.setFromAxisAngle(UP, turn);
      for (let i = 0; i < all; i++) {
        let y: number, px: number, pz: number;
        if (good === 'log') {
          // a stack that narrows towards the top: 5, 4, 3, 2, 1
          const p = Math.floor(i / 15);
          let r = i % 15, row = 0;
          while (r >= 5 - row) r -= 5 - row++;
          y = row * 0.29;
          px = x + p * sx;
          pz = z + p * sz + (r - (4 - row) / 2) * 0.34;
        } else {
          const p = i % piles;
          y = Math.floor(i / piles) * high;
          px = x + p * sx;
          pz = z + p * sz;
        }
        const v = V(px, pz).applyAxisAngle(UP, turn).add(mid);
        v.y = y + 0.1;
        lists[good].push(new THREE.Matrix4().compose(v, q, one));
      }
    };
    for (const b of this.plan.list) {
      const h = HEAPS[b.kind], S = SPEC[b.kind];
      if (!h) continue;
      if (h.in) pile(b, S.from!, b.in, h.in);
      if (h.out) pile(b, S.to!, b.out, h.out);
      const share: Partial<Record<Good, number>> = {};
      for (const [g] of h.stock ?? []) share[g] = (share[g] ?? 0) + 1;
      for (const [g, o] of h.stock ?? []) pile(b, g, b.stock[g] / share[g]!, o);
    }
    const m = new THREE.Matrix4();
    for (const h of this.heaps) {
      const l = lists[h.good];
      h.mesh.count = Math.min(420, l.length);
      for (let i = 0; i < h.mesh.count; i++) h.mesh.setMatrixAt(i, m.multiplyMatrices(l[i], h.local));
      h.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  shade(on: boolean) {
    for (const h of this.heaps) h.mesh.castShadow = on;
  }
}
