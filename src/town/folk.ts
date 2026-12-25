/** Who moves about in Lantern Ford: the townspeople and their days, the families who drive in, and the dead outside. */
import * as THREE from 'three';
import { Crowd } from '../game/horde';
import { bake, kit } from '../game/kit';
import { Route, Traffic, type Ride } from '../game/roads';
import { dampAngle, pick, rand } from '../game/util';
import { TRUCKS, V, buildTruck } from '../forest/models';
import { NAMES } from '../game/story';
import { WALL_X, WALL_Z } from './land';
import { GATE, GATE_X, H, HALF_Z, RIVER, SPEC, at, idx, riverX, type Building, type Person, type Plan } from './plan';

export const PEOPLE = [...NAMES, 'Alma', 'Bo', 'Cato', 'Dov', 'Esme', 'Finn', 'Greta', 'Hugo', 'Iris', 'Jude', 'Kit', 'Lena', 'Milo', 'Noor', 'Otto', 'Petra', 'Quinn', 'Rosa', 'Silas', 'Thea', 'Uma', 'Vik', 'Willa', 'Yara', 'Zeb', 'Ada', 'Basil', 'Cora'];
const LOOKS = ['folk1', 'folk2', 'folk3', 'folk4', 'folk5', 'folk6', 'folk7', 'folk8', 'elin', 'tam', 'wren'];
export const someone = (): Person => ({ name: pick(PEOPLE), look: Math.floor(Math.random() * LOOKS.length) });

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

export interface Agent {
  who: Person;
  home: Building;
  pos: THREE.Vector3;
  yaw: number;
  path: THREE.Vector3[];
  /** indoors, on the way somewhere, spending time there, or leaving town */
  st: 'in' | 'walk' | 'stay' | 'gone';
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
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), WHITE = new THREE.Color(1, 1, 1);

export class Folk {
  agents: Agent[] = [];
  private crowds: (Crowd | null)[] = [];
  private traffic: Traffic;
  private cars: Car[] = [];
  /** phones draw fewer people out of doors */
  readonly max = matchMedia('(pointer: coarse)').matches ? 70 : 170;
  onVisit: (b: Building, at: THREE.Vector3) => void = () => undefined;
  onArrive: (home: Building, who: Person[]) => void = () => undefined;

  constructor(private scene: THREE.Scene, private plan: Plan) {
    this.traffic = new Traffic(scene, [], () => new Route([V(0, 0), V(1, 0)]));
    for (const l of LOOKS) {
      const p = kit.people.get(l);
      if (!p) {
        this.crowds.push(null);
        continue;
      }
      const box = new THREE.Box3().setFromObject(p.gltf.scene, true), still: [string, number, boolean] = ['Idle', 1, true];
      const b = bake({ ...p.gltf, animations: [...p.clips.values()] }, { idle: ['Idle', 10, true], walk: ['Walk', 14, true], run: still, attack: still, death: still, climb: still, hit: still }, (box.max.y - box.min.y) * p.fit);
      this.crowds.push(new Crowd(b, this.max, scene));
    }
  }

  live(who: Person, home: Building, pos?: THREE.Vector3) {
    if (this.agents.length >= this.max) return null;
    const a: Agent = { who, home, pos: pos ?? doorOf(this.plan, home), yaw: 0, path: [], st: 'in', t: rand(1, 14), to: null, homeward: false, phase: rand(0, 1), speed: rand(1.25, 1.7) };
    if (pos) {
      a.st = 'walk';
      if (!this.go(a, home, true)) this.inside(a);
    }
    this.agents.push(a);
    return a;
  }
  /** someone's home changed or went: they pack up */
  leave(who: Person, home: Building) {
    const a = this.agents.find((o) => o.who === who);
    if (!a) return;
    const from = home.road >= 0 ? home.road : idx(GATE, H - 1), way = this.plan.path(from, idx(GATE, H - 1));
    a.path = [...lane(way, 2.55), V(GATE_X + 2, HALF_Z + 6), V(GATE_X + 2, 150)];
    a.st = 'gone';
    a.to = null;
  }

  private go(a: Agent, b: Building, homeward = false) {
    const from = a.to && a.st === 'stay' ? a.to.road : a.st === 'in' ? a.home.road : this.nearRoad(a.pos), way = this.plan.path(from, b.road);
    if (!way.length) return false;
    a.path = way.length > 1 ? lane(way, 2.55) : [];
    if (a.st === 'in' || a.st === 'stay') a.path.unshift(doorOf(this.plan, a.st === 'in' ? a.home : a.to!));
    a.path.push(doorOf(this.plan, b));
    if (!homeward && b.kind !== 'hall' && !SPEC[b.kind].beds) a.path.push(this.plan.middle(b).add(this.spot(b)));
    a.to = b;
    a.homeward = homeward;
    a.st = 'walk';
    return true;
  }
  /** a place to stand that is not inside the stalls, the well or the flower beds */
  private spot(b: Building) {
    if (b.kind === 'well') {
      const t = rand(0, 6.28);
      return V(Math.cos(t) * 1.7, Math.sin(t) * 1.7);
    }
    const [x, z] = b.kind === 'park' ? pick([[0, 2], [0, -2], [2, 0], [-2, 0], [0.5, 1.5]]) : b.kind === 'garden' ? pick([[-0.5, 1.9], [0.5, 1.9], [-1.5, 0], [1.5, -1]]) : pick([[0, 0.2], [0, 2], [1.3, 0.2], [-1.4, 0], [1.4, -0.4]]);
    return V(x + rand(-0.25, 0.25), z + rand(-0.25, 0.25)).applyAxisAngle(UP, (b.turn * Math.PI) / 2);
  }
  private nearRoad(p: THREE.Vector3) {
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
    for (const a of this.agents) {
      if (a.st === 'gone') continue;
      if (a.to && !this.plan.list.includes(a.to)) a.to = null;
      if (a.st === 'stay' && !a.to) this.inside(a);
      if (a.st === 'walk') {
        const to = a.to ?? a.home;
        a.to = null;
        if (!this.go(a, to, to === a.home)) this.inside(a);
      }
    }
    for (const c of [...this.cars]) if (c.cells.some((k) => !this.plan.road[k])) this.drop(c, true);
  }
  private inside(a: Agent) {
    a.st = 'in';
    a.to = null;
    a.t = rand(4, 16);
    a.pos.copy(doorOf(this.plan, a.home));
  }

  /* ---------------------------------------------------------------- the family car */

  get carsOut() {
    return this.cars.length;
  }
  /** a family drives in to its new home; false when there is no way there */
  drive(who: Person[], home: Building) {
    const cells = this.plan.path(idx(GATE, H - 1), home.road);
    if (!cells.length) return false;
    const T = { ...pick(TRUCKS.filter((t) => t.name === 'PICKUP' || t.name === 'BOX VAN')), sign: undefined, body: pick([0xb8463a, 0xe8e2d2, 0x3a5a86, 0x5a7a4a, 0xd9a21f, 0x55606a]) }, b = buildTruck(T), k = 0.84;
    b.g.scale.setScalar(k);
    this.scene.add(b.g);
    const there = [V(GATE_X + 1.05, 150), ...(cells.length > 1 ? lane(cells, 1.05) : [V(GATE_X + 1.05, HALF_Z - 3)])];
    const back = [...(cells.length > 1 ? lane([...cells].reverse(), 1.05) : [V(GATE_X - 1.05, HALF_Z - 3)]), V(GATE_X - 1.05, 150)];
    const ride = this.traffic.add(b.g, b.wheels, T.len * k, new Route([...there, ...back], 2));
    this.cars.push({ ride, cells, stop: new Route(there, 2).len - 1.2, wait: 0, who, home, dropped: false });
    return true;
  }
  private drop(c: Car, gone: boolean) {
    if (!c.dropped) {
      c.dropped = true;
      this.onArrive(c.home, c.who);
      if (this.plan.list.includes(c.home)) for (const w of c.who) this.live(w, c.home, gone ? undefined : c.ride.pos.clone().add(V(rand(-1.5, 1.5), rand(-1.5, 1.5))));
    }
    if (gone) {
      this.traffic.remove(c.ride);
      this.cars.splice(this.cars.indexOf(c), 1);
    }
  }

  shade(on: boolean) {
    for (const c of this.crowds) if (c) c.mesh.castShadow = on;
  }

  /* ---------------------------------------------------------------- a day in town */

  update(dt: number, hour: number) {
    const day = hour > 6.5 && hour < 19.5, T = this.traffic;
    T.walkers.length = 0;
    for (const a of [...this.agents]) {
      // when the light goes everyone turns for home, and nobody dawdles
      if (!day && a.st === 'walk' && !a.homeward && Math.random() < dt * 0.6) {
        a.to = null;
        if (!this.go(a, a.home, true)) this.inside(a);
      }
      const pace = a.speed * (!day && a.homeward ? 1.5 : 1);
      a.phase += dt * (a.st === 'walk' || a.st === 'gone' ? pace * 0.72 : 0.3);
      if (a.st === 'walk' || a.st === 'gone') {
        const to = a.path[0];
        if (!to) {
          if (a.st === 'gone') this.agents.splice(this.agents.indexOf(a), 1);
          else if (a.homeward) this.inside(a);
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
        } else {
          a.pos.x += (dx / len) * step;
          a.pos.z += (dz / len) * step;
          a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 9, dt);
        }
        T.walkers.push(a.pos);
        continue;
      }
      if ((a.t -= dt) > 0) continue;
      if (a.st === 'stay' && (!day || Math.random() < 0.55)) {
        if (!this.go(a, a.home, true)) this.inside(a);
      } else if (day) {
        const w: [Building, number][] = [];
        for (const b of this.plan.list) {
          if (!b.linked || b === a.home || b === a.to) continue;
          const k = { hall: 0.7, cottage: 0.12, house: 0.12, well: 1, garden: 1, market: 2.2, park: 2 }[b.kind], d = this.plan.middle(b).distanceTo(a.pos);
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
    for (const a of this.agents) {
      if (a.st === 'in' || (a.st === 'stay' && (a.to?.kind === 'hall' || (a.to && SPEC[a.to.kind].beds))) || !sees(a.pos, 1.5)) continue;
      Q.setFromAxisAngle(UP, a.yaw);
      M.compose(a.pos, Q, S);
      this.crowds[a.who.look % LOOKS.length]?.add(a.st === 'stay' ? 'idle' : 'walk', a.phase, M, WHITE);
    }
    for (const c of this.crowds) c?.flush();
  }
}

/* ------------------------------------------------------------------ outside the wall */

interface Dead { side: number; x: number; z: number; tx: number; tz: number; yaw: number; t: number; phase: number; v: number; look: number; at: boolean }

/** The dead who wander outside the logs. For now they can only look in. */
export class Outside {
  private list: Dead[] = [];
  private crowds: (Crowd | null)[];
  private tints = [0xffffff, 0xd8e0c8, 0xe8d8d0].map((c) => new THREE.Color(c));
  constructor(scene: THREE.Scene, n = 54) {
    this.crowds = [kit.walker, kit.walker2].map((b) => (b ? new Crowd(b, n, scene) : null));
    for (let i = 0; i < n; i++) {
      const d: Dead = { side: i % 4, x: 0, z: 0, tx: 0, tz: 0, yaw: rand(0, 6), t: 0, phase: rand(0, 1), v: rand(0.35, 0.75), look: i % 2, at: false };
      this.aim(d);
      d.x = d.tx;
      d.z = d.tz;
      this.aim(d);
      this.list.push(d);
    }
  }
  shade(on: boolean) {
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
      M.compose(p, Q, S);
      this.crowds[d.look]?.add(still ? (d.at ? 'attack' : 'idle') : 'walk', d.phase, M, this.tints[i % 3]);
    });
    for (const c of this.crowds) c?.flush();
  }
}
