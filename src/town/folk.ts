/** Who moves about in Lantern Ford: the townspeople and their days, the families who drive in, and the dead outside. */
import * as THREE from 'three';
import { Crowd } from '../game/horde';
import { bake, clipNamed, kit, type ClipKey, type Person as Cast } from '../game/kit';
import { mat, mergeByMaterial, part, rbox } from '../game/util';
import { Route, Traffic, type Ride } from '../game/roads';
import { dampAngle, pick, rand } from '../game/util';
import { TRUCKS, V, buildTruck, wood } from '../forest/models';
import { NAMES } from '../game/story';
import { WALL_X, WALL_Z } from './wall';
import { GATE, GATE_X, GROWN, armed, troops, H, HALF_Z, RIVER, SCHOOL_AGE, SPEC, at, idx, riverX, type Building, type Kind, type Person, type Plan } from './plan';

export const PEOPLE = [...NAMES, 'Alma', 'Bo', 'Cato', 'Dov', 'Esme', 'Finn', 'Greta', 'Hugo', 'Iris', 'Jude', 'Kit', 'Lena', 'Milo', 'Noor', 'Otto', 'Petra', 'Quinn', 'Rosa', 'Silas', 'Thea', 'Uma', 'Vik', 'Willa', 'Yara', 'Zeb', 'Ada', 'Basil', 'Cora'];
const LOOKS = ['folk1', 'folk2', 'folk3', 'folk4', 'folk5', 'folk6', 'folk7', 'folk8', 'elin', 'tam', 'wren'];
/** what people wear at work */
const TRADES: Partial<Record<Kind, string>> = { camp: 'jack', mill: 'sawyer', dock: 'fisher', smoke: 'chef', depot: 'hauler', post: 'archer', yard: 'smith', garage: 'driver', power: 'smith' };
/** most work is done by day; the guards sleep then, and leave for their posts in the afternoon */
const shift = (b: Building, hour: number) => (troops(b.kind) ? true : b.kind === 'post' ? hour > 15.5 || hour < 5.8 : hour > 5 && hour < 17.6);
const setOff = (b: Building, hour: number) => (troops(b.kind) ? true : b.kind === 'post' ? hour > 15.5 || hour < 2 : hour > 5 && hour < 16);
/** where somebody has to be by day: at work, at lessons, or with the doctor */
const duty = (p: Person) => (p.sick ? null : p.kid ? (p.school ?? null) : (p.job ?? null));
const onDuty = (p: Person, b: Building, hour: number) => (p.kid ? hour > 5.5 && hour < 14.6 : shift(b, hour));
/** children are smaller, and grow */
const tall = (p: Person) => (p.kid ? 0.56 + 0.3 * Math.min(1, p.kid / GROWN) : 1);
export const someone = (kid?: number): Person => ({ name: pick(PEOPLE), look: Math.floor(Math.random() * LOOKS.length), ...(kid ? { kid } : {}) });
/** a family: one or two grown-ups, and mostly children after that */
export const family = (n: number) => Array.from({ length: n }, (_, i) => someone(i > 1 && Math.random() < 0.75 ? Math.floor(rand(SCHOOL_AGE, GROWN - 2)) : undefined));

/** points along a way through the streets, `side` metres to the right of the middle */
export function lane(cells: number[], side: number) {
  const p = cells.map(at), out: THREE.Vector3[] = [];
  const right = (a: THREE.Vector3, b: THREE.Vector3) => V(Math.sign(a.z - b.z) * side, Math.sign(b.x - a.x) * side);
  p.forEach((c, i) => {
    const a = i ? right(p[i - 1], c) : null, b = i < p.length - 1 ? right(c, p[i + 1]) : null, q = c.clone();
    if (a) q.add(a);
    if (b && !(a && a.equals(b))) q.add(b);
    out.push(q);
  });
  return out;
}

/** which way a building's door looks */
const DOOR = [V(0, 1), V(1, 0), V(0, -1), V(-1, 0)];
export const doorOf = (plan: Plan, b: Building) => plan.middle(b).addScaledVector(DOOR[b.turn], SPEC[b.kind].size * 3 - 0.7);

/** a turn of work: where to stand, which way to face, what to do and for how long */
export interface Job { pos: THREE.Vector3; yaw: number; act: ClipKey; t: number; tree?: number; rod?: boolean; /** away from the workplace: walk there by the streets */ far?: boolean; /** indoors, out of sight */ hide?: boolean; /** goes there at a run */ run?: boolean }

export interface Agent {
  who: Person;
  home: Building;
  pos: THREE.Vector3;
  yaw: number;
  path: THREE.Vector3[];
  /** indoors, on the way somewhere, spending time there, at work, at a bus stop, or on the bus */
  st: 'in' | 'walk' | 'stay' | 'work' | 'wait' | 'ride';
  /** packing: they go home, and a van takes them away */
  going?: boolean;
  /** the stops where they mean to get on and off */
  ride: { on: Building; off: Building } | null;
  job: Job | null;
  t: number;
  to: Building | null;
  homeward: boolean;
  phase: number;
  speed: number;
}

interface Car {
  ride: Ride;
  cells: number[];
  stop: number;
  wait: number;
  who: Person[];
  home: Building;
  dropped: boolean;
  /** it comes to fetch people, not to bring them */
  away: boolean;
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), HAND = new THREE.Matrix4(), WHITE = new THREE.Color(1, 1, 1);

/** people seen from high up: a few plain shapes, for next to nothing */
export class Dots {
  private mesh: THREE.InstancedMesh;
  private n = 0;
  far = false;
  constructor(scene: THREE.Scene, max: number) {
    const g = new THREE.Group(), m = mat(0xffffff, 0.95);
    part(new THREE.CylinderGeometry(0.2, 0.15, 0.8, 5), m, 0, 0.4, 0, g);
    part(new THREE.CylinderGeometry(0.17, 0.27, 0.68, 6), m, 0, 1.1, 0, g);
    part(new THREE.IcosahedronGeometry(0.17, 0), m, 0, 1.6, 0, g);
    mergeByMaterial(g);
    this.mesh = new THREE.InstancedMesh((g.children[0] as THREE.Mesh).geometry, m, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, c);
    scene.add(this.mesh);
  }
  add(m: THREE.Matrix4, c: THREE.Color) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n++, c);
  }
  flush() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
    this.n = 0;
  }
}
const COATS = [0x3a3a40, 0x4a5a6a, 0x6a5440, 0x37424e, 0x7a4a3a, 0x50583c, 0x5a4a62, 0x2f5560, 0x8a6a4a, 0x3f4a3a, 0x9a8a72].map((c) => new THREE.Color(c));
const CLOTHES: Record<string, THREE.Color> = { jack: new THREE.Color(0xa03a2a), sawyer: new THREE.Color(0xd9c02a), fisher: new THREE.Color(0x5a4634), chef: new THREE.Color(0xf0f0ea), hauler: new THREE.Color(0xd9722a), archer: new THREE.Color(0x4f6a48), smith: new THREE.Color(0x8a5a3a), driver: new THREE.Color(0x2f4a7a) };
export const DEAD = new THREE.Color(0x5a6048);

export class Folk {
  private dots: Dots;
  agents: Agent[] = [];
  private crowds: (Crowd | null)[] = [];
  private trades = new Map<string, Crowd>();
  private axes: THREE.InstancedMesh[] = [];
  private swing: THREE.Matrix4[] = [];
  private rods: THREE.InstancedMesh;
  private rodAt = new THREE.Matrix4();
  traffic: Traffic;
  /** finds somebody their next turn of work */
  job: (b: Building, n: number, kid?: boolean) => Job | null = () => null;
  /** the bus stops worth using between two squares of road that lie `far` squares apart */
  lift: (from: number, to: number, far: number) => { on: Building; off: Building } | null = () => null;
  /** a place to wait at a stop */
  wait: (s: Building) => THREE.Vector3 = (s) => doorOf(this.plan, s);
  /** people drawn who are not townsfolk on foot: the crews of the boats */
  crews: (each: (p: THREE.Vector3, yaw: number) => void) => void = () => undefined;
  private cars: Car[] = [];
  private vans = new Set<Building>();
  /** the alarm has gone: everyone but guards and soldiers runs home and stays there */
  hide = false;
  /** phones draw fewer people out of doors */
  readonly max = matchMedia('(pointer: coarse)').matches ? 70 : 170;
  onVisit: (b: Building, at: THREE.Vector3) => void = () => undefined;
  onArrive: (home: Building, who: Person[]) => void = () => undefined;

  constructor(private scene: THREE.Scene, private plan: Plan) {
    this.dots = new Dots(scene, this.max + 20);
    this.traffic = new Traffic(scene, [], () => new Route([V(0, 0), V(1, 0)]));
    // the pavements here run close beside the road
    this.traffic.room = 1.2;
    for (const l of LOOKS) {
      const p = kit.people.get(l);
      if (!p) {
        this.crowds.push(null);
        continue;
      }
      this.crowds.push(this.crowd(p, null, this.max));
    }
    for (const t of new Set(Object.values(TRADES))) {
      const p = kit.people.get(t!);
      if (p) this.trades.set(t!, this.crowd(p, t === 'jack' ? 'Chop' : 'Work', 60));
    }
    // an axe for every lumberjack, held where their hands are in each part of the swing
    const jack = kit.people.get('jack'), axe = new THREE.Group();
    if (jack) this.swing = this.hands(jack, 'Chop', 18);
    part(new THREE.CylinderGeometry(0.02, 0.024, 0.86, 7), wood(), 0, 0.12, 0, axe);
    part(rbox(0.045, 0.15, 0.26, 0.01), mat(0xc4cad2, 0.3, 0.5), 0, 0.5, 0.07, axe);
    this.axes = axe.children.map((c) => this.tool((c as THREE.Mesh).geometry.clone().applyMatrix4((c.updateMatrix(), c.matrix)), (c as THREE.Mesh).material as THREE.Material));
    const rod = part(new THREE.CylinderGeometry(0.012, 0.03, 2.6, 6).translate(0, 1.3, 0), mat(0x8a5a2a, 0.6), 0.2, 0.95, 0.22);
    rod.rotation.x = 0.95;
    rod.updateMatrix();
    this.rodAt.copy(rod.matrix);
    this.rods = this.tool(rod.geometry, rod.material as THREE.Material);
  }

  crowd(p: Cast, act: string | null, max: number) {
    const box = new THREE.Box3().setFromObject(p.gltf.scene, true), still: [string, number, boolean] = ['Idle', 1, true];
    const b = bake({ ...p.gltf, animations: [...p.clips.values()] }, { idle: ['Idle', 10, true], walk: ['Walk', 14, true], run: still, attack: act ? [act, 18, true] : still, death: still, climb: still, hit: still }, (box.max.y - box.min.y) * p.fit);
    return new Crowd(b, max, this.scene);
  }
  private tool(g: THREE.BufferGeometry, m: THREE.Material) {
    const o = new THREE.InstancedMesh(g, m, 80);
    o.count = 0;
    o.frustumCulled = false;
    o.castShadow = true;
    this.scene.add(o);
    return o;
  }
  /** where a long tool lies in both hands, for each frame of a move */
  private hands(p: Cast, name: string, n: number) {
    const root = p.gltf.scene, clip = clipNamed({ ...p.gltf, animations: [...p.clips.values()] }, name), out: THREE.Matrix4[] = [];
    let l: THREE.Object3D | null = null, r: THREE.Object3D | null = null;
    root.traverse((o) => {
      if (/LeftHand$/.test(o.name)) l = o;
      if (/RightHand$/.test(o.name)) r = o;
    });
    if (!clip || !l || !r) return out;
    const mix = new THREE.AnimationMixer(root), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const act = mix.clipAction(clip);
    for (let s = 0; s < n; s++) {
      act.reset().play();
      mix.setTime((s / n) * clip.duration);
      root.updateMatrixWorld(true);
      (l as THREE.Object3D).getWorldPosition(a).multiplyScalar(p.fit);
      (r as THREE.Object3D).getWorldPosition(b).multiplyScalar(p.fit);
      const d = b.clone().sub(a).normalize();
      out.push(new THREE.Matrix4().compose(b.clone().addScaledVector(d, 0.05), q.setFromUnitVectors(UP, d), one));
    }
    mix.stopAllAction();
    return out;
  }

  live(who: Person, home: Building, pos?: THREE.Vector3) {
    if (this.agents.length >= this.max) return null;
    const a: Agent = { who, home, pos: pos ?? doorOf(this.plan, home), yaw: 0, path: [], st: 'in', ride: null, job: null, t: rand(1, 14), to: null, homeward: false, phase: rand(0, 1), speed: rand(1.25, 1.7) };
    if (pos) {
      a.st = 'walk';
      if (!this.go(a, home, true)) this.inside(a);
    }
    this.agents.push(a);
    return a;
  }
  /** someone's home changed or went: they pack up */
  leave(who: Person, home: Building) {
    this.vans.add(home);
    const a = this.agents.find((o) => o.who === who);
    if (!a) return;
    // nobody sets out on foot among the dead: they go home and pack, and a van comes for them
    who.job = null;
    a.going = true;
    if (a.st === 'in') this.agents.splice(this.agents.indexOf(a), 1);
  }

  private go(a: Agent, b: Building, homeward = false, bus = true): boolean {
    const there = a.st === 'stay' || (a.st === 'work' && !a.job?.far), from = a.to && there ? a.to.road : a.st === 'in' ? a.home.road : this.nearRoad(a.pos), way = this.plan.path(from, b.road);
    if (!way.length) return false;
    const lift = bus ? this.lift(from, b.road, way.length) : null;
    a.ride = null;
    if (lift) {
      const walk = this.plan.path(from, lift.on.road), door = a.st === 'in' ? doorOf(this.plan, a.home) : there && a.to ? doorOf(this.plan, a.to) : null;
      a.path = [...(door ? [door] : []), ...(walk.length > 1 ? lane(walk, 2.55) : []), this.wait(lift.on)];
      a.ride = lift;
      a.to = b;
      a.homeward = homeward;
      a.job = null;
      a.st = 'walk';
      return true;
    }
    a.path = way.length > 1 ? lane(way, 2.55) : [];
    if (a.st === 'in' || (there && a.to)) a.path.unshift(doorOf(this.plan, a.st === 'in' ? a.home : a.to!));
    a.path.push(doorOf(this.plan, b));
    if (!homeward && b.kind !== 'hall' && !SPEC[b.kind].beds && !SPEC[b.kind].jobs) a.path.push(this.plan.middle(b).add(this.spot(b)));
    a.to = b;
    a.homeward = homeward;
    a.job = null;
    a.st = 'walk';
    return true;
  }
  /** off the bus, and on by foot */
  alight(a: Agent) {
    const s = a.ride?.off, to = a.to && this.plan.list.includes(a.to) ? a.to : a.home;
    if (s && this.plan.list.includes(s) && a.pos.distanceTo(this.plan.middle(s)) < 14) a.pos.copy(this.wait(s));
    a.st = 'walk';
    a.to = null;
    a.t = 0;
    if (!this.go(a, to, a.homeward || to === a.home, false)) this.inside(a);
  }
  /** to a job some way off: along the streets as far as they go, then straight across */
  way(from: THREE.Vector3, to: THREE.Vector3) {
    if (from.distanceTo(to) < 14) return [to.clone()];
    const cells = this.plan.path(this.nearRoad(from), this.nearRoad(to));
    return [...(cells.length > 1 ? lane(cells, 2.55) : []), to.clone()];
  }
  /** a place to stand that is not inside the stalls, the well or the flower beds */
  /** it is election day, and everyone has somewhere to be */
  voting = false;
  private spot(b: Building) {
    if (b.kind === 'stage') return V(rand(-3.5, 3.5), rand(3.6, 5.2)).applyAxisAngle(UP, (b.turn * Math.PI) / 2);
    if (b.kind === 'lantern') {
      const t = rand(0, 6.28);
      return V(Math.cos(t) * 4.1, Math.sin(t) * 4.1);
    }
    if (b.kind === 'well') {
      const t = rand(0, 6.28);
      return V(Math.cos(t) * 1.7, Math.sin(t) * 1.7);
    }
    const [x, z] = b.kind === 'park' ? pick([[0, 2], [0, -2], [2, 0], [-2, 0], [0.5, 1.5]]) : b.kind === 'garden' ? pick([[-0.5, 1.9], [0.5, 1.9], [-1.5, 0], [1.5, -1]]) : pick([[0, 0.2], [0, 2], [1.3, 0.2], [-1.4, 0], [1.4, -0.4]]);
    return V(x + rand(-0.25, 0.25), z + rand(-0.25, 0.25)).applyAxisAngle(UP, (b.turn * Math.PI) / 2);
  }
  nearRoad(p: THREE.Vector3) {
    let best = -1, d = 1e9;
    this.plan.road.forEach((r, k) => {
      if (!r) return;
      const q = at(k), e = Math.hypot(q.x - p.x, q.z - p.z);
      if (e < d) {
        d = e;
        best = k;
      }
    });
    return best;
  }

  /** the streets changed: nobody walks on through a road or building that has gone */
  rethink() {
    for (const a of [...this.agents]) {
      if (a.st === 'ride') continue;
      if (a.to && !this.plan.list.includes(a.to)) a.to = null;
      if ((a.st === 'stay' || a.st === 'work') && !a.to) this.inside(a);
      // a tree or a place at the bench may have gone
      else if (a.st === 'work') {
        a.job = null;
        a.path = [];
        a.t = 0;
      }
      if (a.st === 'walk' || a.st === 'wait') {
        a.st = 'walk';
        const to = a.to ?? a.home;
        a.to = null;
        if (!this.go(a, to, to === a.home)) this.inside(a);
      }
    }
    for (const c of [...this.cars]) if (c.cells.some((k) => !this.plan.road[k])) this.drop(c, true);
  }
  private inside(a: Agent) {
    if (a.going) this.agents.splice(this.agents.indexOf(a), 1);
    a.st = 'in';
    a.job = a.ride = null;
    a.to = null;
    a.t = rand(4, 16);
    a.pos.copy(doorOf(this.plan, a.home));
  }

  /* ---------------------------------------------------------------- the family car */

  get carsOut() {
    return this.cars.length;
  }
  /** a family drives in to its new home; false when there is no way there */
  drive(who: Person[], home: Building, away = false) {
    const cells = this.plan.path(idx(GATE, H - 1), home.road);
    if (!cells.length) return false;
    const T = { ...pick(TRUCKS.filter((t) => t.name === 'PICKUP' || t.name === 'BOX VAN')), sign: undefined, body: pick([0xb8463a, 0xe8e2d2, 0x3a5a86, 0x5a7a4a, 0xd9a21f, 0x55606a]) }, b = buildTruck(T), k = 0.84;
    b.g.scale.setScalar(k);
    this.scene.add(b.g);
    const there = [V(GATE_X + 1.05, 150), ...(cells.length > 1 ? lane(cells, 1.05) : [V(GATE_X + 1.05, HALF_Z - 3)])];
    const back = [...(cells.length > 1 ? lane([...cells].reverse(), 1.05) : [V(GATE_X - 1.05, HALF_Z - 3)]), V(GATE_X - 1.05, 150)];
    const ride = this.traffic.add(b.g, b.wheels, T.len * k, new Route([...there, ...back], 2));
    this.cars.push({ ride, cells, stop: new Route(there, 2).len - 1.2, wait: 0, who, home, dropped: false, away });
    return true;
  }
  private drop(c: Car, gone: boolean) {
    if (!c.dropped) {
      c.dropped = true;
      if (!c.away) this.onArrive(c.home, c.who);
      if (this.plan.list.includes(c.home)) for (const w of c.who) if (!w.kid || w.kid >= SCHOOL_AGE) this.live(w, c.home, gone ? undefined : c.ride.pos.clone().add(V(rand(-1.5, 1.5), rand(-1.5, 1.5))));
    }
    if (gone) {
      this.traffic.remove(c.ride);
      this.cars.splice(this.cars.indexOf(c), 1);
    }
  }

  shade(on: boolean) {
    this.dots.far = !on;
    for (const c of [...this.crowds, ...this.trades.values()]) if (c) c.mesh.castShadow = on;
  }

  /* ---------------------------------------------------------------- a day in town */

  /** at work: go from one turn of work to the next until it is time to stop */
  private toil(a: Agent, dt: number, hour: number) {
    const b = a.to, first = a.path[0];
    if (!b || duty(a.who) !== b || !onDuty(a.who, b, hour) || (this.hide && !armed(b.kind))) {
      if (!this.go(a, a.home, true)) this.inside(a);
      return;
    }
    if (first) {
      const dx = first.x - a.pos.x, dz = first.z - a.pos.z, len = Math.hypot(dx, dz), step = (a.job?.far || a.job?.run ? 2.5 : 1.35) * dt;
      a.phase += a.job?.run ? dt * 2 : dt;
      if (len <= step + 0.03) {
        a.pos.copy(first);
        a.path.shift();
        a.phase = Math.random();
      } else {
        a.pos.x += (dx / len) * step;
        a.pos.z += (dz / len) * step;
        a.pos.y += (first.y - a.pos.y) * Math.min(1, dt * 3);
        a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 9, dt);
      }
      return;
    }
    a.phase += dt * (a.job?.act === 'attack' ? 0.62 : 0.25);
    if (a.job) a.yaw = dampAngle(a.yaw, a.job.yaw, 7, dt);
    if ((a.t -= dt) > 0) return;
    const mates = this.agents.filter((o) => o.who.job === b);
    a.job = this.job(b, mates.indexOf(a), !!a.who.kid);
    a.t = a.job?.t ?? 4;
    if (a.job && a.job.pos.distanceTo(a.pos) > 0.1) a.path = a.job.far ? this.way(a.pos, a.job.pos) : [a.job.pos.clone()];
  }

  /** is somebody about to step out in front of something that is moving? */
  private gives(p: THREE.Vector3, vx: number, vz: number) {
    for (const r of this.traffic.rides) {
      if (r.v < 1.2) continue;
      const dx = p.x - r.pos.x, dz = p.z - r.pos.z;
      if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
      const ahead = dx * r.dir.x + dz * r.dir.z, side = dx * r.dir.z - dz * r.dir.x;
      if (ahead < -r.len / 2 - 0.5 || ahead > r.len / 2 + 1.5 + r.v || Math.abs(side) < 1.2 || Math.abs(side) > 2.3) continue;
      if ((vx * r.dir.z - vz * r.dir.x) * Math.sign(side) < -0.35) return true;
    }
    return false;
  }

  update(dt: number, hour: number) {
    const day = hour > 6.5 && hour < 19.5, T = this.traffic;
    T.walkers.length = 0;
    if (!this.hide && this.cars.length < 5)
      for (const h of this.vans) {
        this.vans.delete(h);
        if (h.road >= 0) this.drive([], h, true);
        break;
      }
    for (const a of [...this.agents]) {
      const watch = !!a.who.job && armed(a.who.job.kind) && !a.going;
      if ((a.going || (this.hide && !watch)) && !a.homeward && (a.st === 'walk' || a.st === 'stay' || a.st === 'wait' || (a.going && a.st === 'work'))) {
        if (!this.go(a, a.home, true, false)) this.inside(a);
      }
      // when the light goes everyone turns for home, and nobody dawdles
      if (!day && a.st === 'walk' && !a.homeward && !(hour > 5 && hour < 12) && !(a.to && a.to === duty(a.who) && onDuty(a.who, a.to, hour)) && Math.random() < dt * 0.6) {
        a.to = null;
        if (!this.go(a, a.home, true)) this.inside(a);
      }
      if (a.st === 'work') {
        this.toil(a, dt, hour);
        continue;
      }
      if (a.st === 'ride') continue;
      if (a.st === 'wait') {
        a.phase += dt * 0.3;
        // the bus is late, or full: on foot, then
        if ((a.t -= day ? dt : dt * 6) <= 0) {
          const to = a.to ?? a.home;
          a.st = 'walk';
          a.to = null;
          if (!this.go(a, to, a.homeward, false)) this.inside(a);
        }
        continue;
      }
      const pace = a.speed * (this.hide ? 2 : !day && a.homeward ? 1.5 : a.to && a.to === duty(a.who) ? 1.7 : 1);
      a.phase += dt * (a.st === 'walk' ? pace * 0.72 : 0.3);
      if (a.st === 'walk') {
        const to = a.path[0];
        if (!to) {
          if (a.ride) {
            a.st = 'wait';
            a.t = 55;
            a.yaw = ((a.ride.on.turn * Math.PI) / 2);
          } else if (a.homeward) this.inside(a);
          else if (a.to && a.to === duty(a.who)) {
            a.st = 'work';
            a.t = 0;
          }
          else {
            a.st = 'stay';
            a.t = rand(7, 16);
            if (a.to) this.onVisit(a.to, a.pos);
          }
          continue;
        }
        const dx = to.x - a.pos.x, dz = to.z - a.pos.z, len = Math.hypot(dx, dz), step = pace * dt;
        if (len <= step + 0.05) {
          a.pos.set(to.x, 0, to.z);
          a.path.shift();
        } else if (this.gives(a.pos, dx / len, dz / len)) {
          // stand at the kerb until it has gone by
          a.phase -= dt * pace * 0.72;
          continue;
        } else {
          a.pos.x += (dx / len) * step;
          a.pos.z += (dz / len) * step;
          a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 9, dt);
        }
        T.walkers.push(a.pos);
        continue;
      }
      if ((a.t -= dt) > 0) continue;
      if (this.hide && !watch) {
        a.t = rand(1, 5);
        continue;
      }
      // work comes first
      const job = duty(a.who);
      if (job?.linked && (a.who.kid ? hour > 5.5 && hour < 11 : setOff(job, hour)) && this.go(a, job)) continue;
      // the ill stay in bed, or go and see the doctor
      if (a.who.sick) {
        const c = a.who.care;
        if (a.st === 'in' && day && c?.linked && this.go(a, c)) continue;
        if (a.st !== 'in' && !this.go(a, a.home, true)) this.inside(a);
        else a.t = rand(5, 12);
        continue;
      }
      if (a.st === 'stay' && (!day || Math.random() < 0.55)) {
        if (!this.go(a, a.home, true)) this.inside(a);
      } else if (day) {
        const w: [Building, number][] = [];
        for (const b of this.plan.list) {
          if (!b.linked || b === a.home || b === a.to || SPEC[b.kind].jobs) continue;
          const k = { hall: this.voting ? 14 : 0.7, cottage: 0.12, house: 0.12, well: 1, garden: 1, market: 2.2, park: 2, camp: 0, mill: 0, dock: 0, smoke: 0, depot: 0, post: 0, barracks: 0, base: 0, nest: 0, yard: 0, school: 0, clinic: 0, garage: 0, stop: 0, flats: 0.12, tower: 0, power: 0, stage: hour > 14 ? 5 : 0.8, lantern: 2.2 }[b.kind], d = this.plan.middle(b).distanceTo(a.pos);
          w.push([b, k / (1 + d / 30)]);
        }
        let r = Math.random() * w.reduce((s, o) => s + o[1], 0);
        const to = w.find((o) => (r -= o[1]) <= 0)?.[0];
        if (!to || !this.go(a, to)) a.t = rand(6, 14);
      } else a.t = rand(3, 12);
    }
    for (const c of [...this.cars]) {
      const left = c.stop - c.ride.s;
      if (!c.dropped && left < 0.3) {
        c.wait += dt;
        if (c.wait > 1.2) this.drop(c, false);
        continue;
      }
      if (c.dropped && c.wait < 3) {
        c.wait += dt;
        continue;
      }
      if (T.drive(c.ride, dt, c.dropped ? 7.5 : Math.min(9, left * 1.4 + 0.6), false) < 0.3) this.drop(c, true);
    }
  }

  draw(sees: (p: THREE.Vector3, r: number) => boolean) {
    let axes = 0, rods = 0;
    const rod = () => {
      if (rods < 80) this.rods.setMatrixAt(rods++, HAND.multiplyMatrices(M, this.rodAt));
    };
    for (const a of this.agents) {
      if (a.st === 'work' && a.to) {
        // guards on duty are drawn up on their post, and soldiers wherever they are
        if (armed(a.to.kind) || a.job?.hide && !a.path.length || !sees(a.pos, 1.5)) continue;
        const trade = a.who.kid ? '' : (TRADES[a.to.kind] ?? ''), walk = a.path.length > 0, act = walk ? 'walk' : (a.job?.act ?? 'idle');
        Q.setFromAxisAngle(UP, a.yaw);
        M.compose(a.pos, Q, S.setScalar(tall(a.who)));
        if (this.dots.far) {
          this.dots.add(M, CLOTHES[trade] ?? COATS[a.who.look % COATS.length]);
          continue;
        }
        (this.trades.get(trade) ?? this.crowds[a.who.look % LOOKS.length])?.add(act, a.phase, M, WHITE);
        if (trade === 'jack' && act === 'attack' && this.swing.length && axes < 80) {
          HAND.multiplyMatrices(M, this.swing[Math.floor((((a.phase % 1) + 1) % 1) * this.swing.length)]);
          for (const o of this.axes) o.setMatrixAt(axes, HAND);
          axes++;
        }
        if (a.job?.rod && !walk) rod();
        continue;
      }
      if (a.st === 'in' || a.st === 'ride' || (a.st === 'stay' && (a.to?.kind === 'hall' || a.to?.kind === 'clinic' || (a.to && SPEC[a.to.kind].beds))) || !sees(a.pos, 1.5)) continue;
      Q.setFromAxisAngle(UP, a.yaw);
      M.compose(a.pos, Q, S.setScalar(tall(a.who)));
      if (this.dots.far) this.dots.add(M, COATS[a.who.look % COATS.length]);
      else this.crowds[a.who.look % LOOKS.length]?.add(a.st === 'stay' || a.st === 'wait' ? 'idle' : 'walk', a.phase, M, WHITE);
    }
    S.setScalar(1);
    this.crews((p, yaw) => {
      if (!sees(p, 1.5)) return;
      Q.setFromAxisAngle(UP, yaw);
      M.compose(p, Q, S);
      if (this.dots.far) return this.dots.add(M, CLOTHES.fisher);
      this.trades.get('fisher')?.add('idle', p.x * 0.1, M, WHITE);
      rod();
    });
    for (const c of this.crowds) c?.flush();
    for (const c of this.trades.values()) c.flush();
    this.dots.flush();
    for (const o of this.axes) o.count = axes;
    this.rods.count = rods;
    for (const o of [...this.axes, this.rods]) o.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ outside the wall */

interface Dead { side: number; x: number; z: number; tx: number; tz: number; yaw: number; t: number; phase: number; v: number; look: number; at: boolean; hp: number; coming: number; down: number }

/** The dead who wander outside the logs. For now they can only look in. */
export class Outside {
  list: Dead[] = [];
  private crowds: (Crowd | null)[];
  private dots: Dots;
  private tints = [0xffffff, 0xd8e0c8, 0xe8d8d0].map((c) => new THREE.Color(c));
  constructor(scene: THREE.Scene, n = 54) {
    this.dots = new Dots(scene, n);
    this.crowds = [kit.walker, kit.walker2].map((b) => (b ? new Crowd(b, n, scene) : null));
    for (let i = 0; i < n; i++) {
      const d: Dead = { side: i % 4, x: 0, z: 0, tx: 0, tz: 0, yaw: rand(0, 6), t: 0, phase: rand(0, 1), v: rand(0.35, 0.75), look: i % 2, at: false, hp: 3, coming: 0, down: 0 };
      this.aim(d);
      d.x = d.tx;
      d.z = d.tz;
      this.aim(d);
      this.list.push(d);
    }
  }
  shade(on: boolean) {
    this.dots.far = !on;
    for (const c of this.crowds) if (c) c.mesh.castShadow = on;
  }
  private aim(d: Dead) {
    d.at = Math.random() < 0.35;
    for (let i = 0; i < 30; i++) {
      const off = d.at ? 0.85 : rand(3, 12), along = rand(-1, 1);
      if (d.side < 2) {
        d.tx = (d.side ? 1 : -1) * (WALL_X + off);
        d.tz = along * (WALL_Z - 2);
        return;
      }
      d.tz = (d.side === 2 ? -1 : 1) * (WALL_Z + off);
      d.tx = along * (WALL_X - 2);
      const mid = riverX(d.tz), bank = Math.sign(d.tx - mid);
      // nobody wades the river or stands in the gateway
      if (Math.abs(d.tx - mid) > RIVER + 5 && (!d.x || bank === Math.sign(d.x - mid)) && !(d.side === 3 && d.at && Math.abs(d.tx - GATE_X) < 8)) return;
    }
  }
  update(dt: number) {
    for (const d of this.list) {
      if (d.down) {
        // shot by the guards; before long another comes out of the trees in its place
        if ((d.down += dt) > 7) {
          d.down = 0;
          d.hp = 3;
          this.aim(d);
          const out = rand(28, 45);
          d.x = d.side < 2 ? (d.side ? 1 : -1) * (WALL_X + out) : d.tx;
          d.z = d.side < 2 ? d.tz : (d.side === 2 ? -1 : 1) * (WALL_Z + out);
        }
        continue;
      }
      const dx = d.tx - d.x, dz = d.tz - d.z, len = Math.hypot(dx, dz);
      if (len < 0.2) {
        d.t -= dt;
        d.phase += dt * (d.at ? 0.45 : 0.25);
        if (d.at) d.yaw = dampAngle(d.yaw, d.side < 2 ? (d.side ? -Math.PI / 2 : Math.PI / 2) : d.side === 2 ? 0 : Math.PI, 5, dt);
        if (d.t <= 0) {
          this.aim(d);
          d.t = rand(3, 11);
        }
        continue;
      }
      d.x += (dx / len) * d.v * dt;
      d.z += (dz / len) * d.v * dt;
      d.phase += dt * d.v * 0.75;
      d.yaw = dampAngle(d.yaw, Math.atan2(dx, dz), 4, dt);
    }
  }
  draw(sees: (p: THREE.Vector3, r: number) => boolean) {
    const p = new THREE.Vector3();
    this.list.forEach((d, i) => {
      if (!sees(p.set(d.x, 0, d.z), 1.5)) return;
      const still = Math.hypot(d.tx - d.x, d.tz - d.z) < 0.2;
      Q.setFromAxisAngle(UP, d.yaw);
      M.compose(p.setY(d.down > 5 ? -(d.down - 5) * 0.4 : 0), Q, S);
      if (d.down) {
        if (!this.dots.far) this.crowds[d.look]?.add('death', Math.min(1, d.down / 1.3), M, this.tints[i % 3]);
      } else if (this.dots.far) this.dots.add(M, DEAD);
      else this.crowds[d.look]?.add(still ? (d.at ? 'attack' : 'idle') : 'walk', d.phase, M, this.tints[i % 3]);
    });
    this.dots.flush();
    for (const c of this.crowds) c?.flush();
  }
}
