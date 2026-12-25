/**
 * The town's buses. A garage sends them round every bus stop from early morning till evening; people with a
 * long way to go walk to the nearest stop, wait, ride, and walk on from the stop nearest to where they are going.
 */
import * as THREE from 'three';
import { Route, type Ride } from '../game/roads';
import { mat, part, rand, rbox } from '../game/util';
import { V, signBoard } from '../forest/models';
import { doorOf, lane, type Agent, type Folk } from './folk';
import { type Building, type Plan } from './plan';

/** coins for a ride; children go free */
export const FARE = 2, SEATS = 16, SIZE = 0.8;
const FIRST = 5.4, LAST = 19.6;

/** a town bus, facing +x */
export function townBus() {
  const g = new THREE.Group(), red = mat(0xc23a2c, 0.42, 0.15), cream = mat(0xf4ead2, 0.5, 0.1), pane = mat(0x1e2a38, 0.08, 0.6), black = mat(0x1d1f22, 0.85), steel = mat(0xb8bec4, 0.3, 0.6);
  part(rbox(7.0, 1.35, 2.3, 0.18), red, 0, 1.12, 0, g);
  part(rbox(6.9, 1.15, 2.2, 0.2), cream, 0, 2.2, 0, g);
  part(rbox(6.5, 0.16, 2.0, 0.07), red, 0, 2.84, 0, g);
  part(rbox(7.06, 0.1, 2.36, 0.02), steel, 0, 1.68, 0, g);
  for (let i = 0; i < 5; i++) part(rbox(0.98, 0.72, 2.26, 0.04), pane, -2.62 + i * 1.12, 2.22, 0, g);
  part(rbox(0.8, 1.75, 2.36, 0.04), pane, 2.82, 1.6, 0, g);
  part(rbox(0.06, 0.95, 1.95, 0.03), pane, 3.46, 2.18, 0, g);
  for (const z of [-0.8, 0.8]) {
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 14).rotateZ(Math.PI / 2), mat(0xfff2c8, 0.2, 0, 0xffe0a0, 0.7), 3.52, 0.95, z, g);
    part(rbox(0.05, 0.16, 0.3, 0.02), mat(0xff5a40, 0.4, 0, 0xff2010, 0.5), -3.51, 1.0, z, g);
  }
  part(rbox(0.12, 0.22, 2.2, 0.03), steel, 3.5, 0.6, 0, g);
  const sign = signBoard('LANTERN FORD', 2.6, 0.32);
  for (const s of [1, -1]) {
    const o = sign.clone();
    o.position.set(-0.4, 1.3, s * 1.17);
    o.rotation.y = s > 0 ? 0 : Math.PI;
    g.add(o);
  }
  const front = signBoard('TOWN', 1.1, 0.26);
  front.position.set(3.52, 2.74, 0);
  front.rotation.y = Math.PI / 2;
  g.add(front);
  const wheels: THREE.Object3D[] = [];
  for (const x of [2.1, -2.2])
    for (const z of [-1.0, 1.0]) {
      const w = new THREE.Group();
      w.position.set(x, 0.45, z);
      part(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 18).rotateX(Math.PI / 2), black, 0, 0, 0, w);
      part(new THREE.CylinderGeometry(0.2, 0.2, 0.33, 10).rotateX(Math.PI / 2), steel, 0, 0, 0, w);
      g.add(w);
      wheels.push(w);
    }
  g.scale.setScalar(SIZE);
  return { g, wheels };
}

/** one garage's way round: its stops in order, and how far along the way each of them is */
interface Line { garage: Building; stops: Building[]; at: number[]; route: Route; key: string }
interface Bus {
  line: Line;
  g: THREE.Group;
  wheels: THREE.Object3D[];
  /** null while it stands in the garage */
  ride: Ride | null;
  slot: number;
  /** the next stop, how long it still stands at one, and how long until it may set out */
  next: number;
  halt: number;
  rest: number;
  on: Agent[];
  /** done for the day, and driving straight back to the garage */
  late: boolean;
}

export class Buses {
  list: Bus[] = [];
  private lines: Line[] = [];
  private open = false;
  /** how many rides there have been */
  rides = 0;
  onFare: (coins: number, at: THREE.Vector3) => void = () => undefined;
  /** no buses while the dead are at the wall */
  shut = () => false;

  constructor(private scene: THREE.Scene, private plan: Plan, private folk: Folk) {
    folk.lift = (from, to, far) => this.find(from, to, far);
  }

  /** the streets, the stops or the garages changed */
  rethink() {
    const P = this.plan, stops = P.list.filter((b) => b.kind === 'stop' && b.linked), old = this.lines;
    this.lines = [];
    for (const garage of P.list) {
      if (garage.kind !== 'garage' || !garage.linked || !(P.staff.get(garage) ?? 0) || !stops.length) continue;
      // always on to the nearest stop not yet called at
      const order = [garage], left = [...stops], legs: number[][] = [];
      while (left.length) {
        const here = order[order.length - 1];
        let best = 0, way: number[] = [];
        left.forEach((s, i) => {
          const p = P.path(here.road, s.road);
          if (p.length && (!way.length || p.length < way.length)) {
            way = p;
            best = i;
          }
        });
        if (!way.length) break;
        legs.push(way);
        order.push(left.splice(best, 1)[0]);
      }
      legs.push(P.path(order[order.length - 1].road, garage.road));
      const key = legs.map((l) => l.join()).join('|') + order.map((b) => b.k).join();
      const was = old.find((l) => l.garage === garage && l.key === key);
      if (was) {
        this.lines.push(was);
        continue;
      }
      const pts: THREE.Vector3[] = [], at = [0];
      for (const l of legs) {
        for (const p of l.length > 1 ? lane(l, 1.05) : []) if (!pts.length || pts[pts.length - 1].distanceTo(p) > 0.05) pts.push(p);
        at.push(pts.length > 1 ? new Route(pts, 2).len : 0);
      }
      if (pts.length < 2) continue;
      this.lines.push({ garage, stops: order, at, route: new Route(pts, 2), key });
    }
    // every garage has its own buses; those whose way has changed start again
    for (const b of [...this.list]) if (!this.lines.includes(b.line) || b.slot > b.line.garage.level + 1) this.scrap(b);
    for (const line of this.lines)
      for (let slot = 0; slot <= line.garage.level + 1; slot++) {
        if (this.list.some((b) => b.line === line && b.slot === slot)) continue;
        const { g, wheels } = townBus(), b: Bus = { line, g, wheels, ride: null, slot, next: 0, halt: 0, rest: this.gap(line, slot), on: [], late: false };
        this.scene.add(g);
        this.park(b);
        this.list.push(b);
      }
  }
  /** the buses set out one after another, evenly spread round the way */
  private gap(l: Line, slot: number) {
    return 1 + (slot * l.route.len) / 7 / (l.garage.level + 2);
  }
  private park(b: Bus) {
    const G = b.line.garage, t = (G.turn * Math.PI) / 2;
    b.g.position.copy(this.plan.middle(G)).add(V([-3.6, 0, 3.6][b.slot], 0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), t));
    b.g.position.y = 0.1;
    b.g.rotation.y = t - Math.PI / 2;
  }
  private off(b: Bus, a: Agent) {
    b.on.splice(b.on.indexOf(a), 1);
    if (a.st === 'ride') this.folk.alight(a);
  }
  private home(b: Bus) {
    for (const a of [...b.on]) this.off(b, a);
    if (b.ride) this.folk.traffic.remove(b.ride);
    b.ride = null;
    b.late = false;
  }
  /** in for the night */
  private sleep(b: Bus) {
    this.home(b);
    this.scene.add(b.g);
    this.park(b);
    b.rest = this.gap(b.line, b.slot);
  }
  private scrap(b: Bus) {
    this.home(b);
    b.g.removeFromParent();
    this.list.splice(this.list.indexOf(b), 1);
  }

  /** the two stops that save most walking between two squares of road, if a bus is worth the wait */
  private find(from: number, to: number, far: number) {
    if (!this.open || far < 8) return null;
    let best: { on: Building; off: Building } | null = null, least = far * 0.7;
    const P = this.plan, A = new Map<Building, number>(), B = new Map<Building, number>();
    for (const l of this.lines) {
      for (const s of l.stops) {
        if (!A.has(s)) A.set(s, P.path(from, s.road).length || 999);
        if (!B.has(s)) B.set(s, P.path(s.road, to).length || 999);
      }
      for (const on of l.stops) for (const off of l.stops) {
        const d = A.get(on)! + B.get(off)!;
        if (on !== off && d < least) {
          least = d;
          best = { on, off };
        }
      }
    }
    return best;
  }
  /** how many people are waiting at a stop */
  waiting(s: Building) {
    return this.folk.agents.filter((a) => a.st === 'wait' && a.ride?.on === s).length;
  }

  update(dt: number, hour: number) {
    this.open = hour > FIRST && hour < LAST - 1.4 && !this.shut();
    const run = hour > FIRST && hour < LAST && !this.shut();
    for (const b of this.list) {
      const { line } = b;
      if (!b.ride) {
        if (!this.open || !line.garage.linked) continue;
        if ((b.rest -= dt) > 0) continue;
        b.ride = this.folk.traffic.add(b.g, b.wheels, 7 * SIZE, line.route);
        b.next = 0;
        b.halt = 1.5;
        this.scene.add(b.g);
      }
      const r = b.ride, last = line.at.length - 1;
      for (const a of [...b.on]) if (a.st !== 'ride') b.on.splice(b.on.indexOf(a), 1);
      if (b.halt > 0) {
        r.v = 0;
        if ((b.halt -= dt) > 0) continue;
        const s = line.stops[b.next % last], way = !run && !b.on.length ? this.plan.path(s.road, line.garage.road) : [];
        if (way.length > 1) {
          this.folk.traffic.turn(r, new Route([r.pos.clone(), ...lane(way, 1.05)], 2));
          b.late = true;
        } else if (run) this.board(b, s);
        b.next++;
      }
      if (b.late) {
        if (this.folk.traffic.drive(r, dt, 12, true) < 0.5) this.sleep(b);
        continue;
      }
      const left = Math.min(line.at[b.next], line.route.len) - r.s;
      if (left < 0.35) {
        // back at the garage: round again, or in for the night
        if (b.next === last) {
          for (const a of [...b.on]) if (a.ride?.off === line.garage || !run) this.off(b, a);
          b.next = 0;
          r.s = 0;
          if (!run) {
            this.sleep(b);
            continue;
          }
        } else for (const a of [...b.on]) if (a.ride?.off === line.stops[b.next]) this.off(b, a);
        b.halt = this.waiting(line.stops[b.next]) ? 2 : 1;
        continue;
      }
      this.folk.traffic.drive(r, dt, Math.min(12, left * 1.5 + 0.8), false);
      for (const a of b.on) a.pos.set(r.pos.x, 0, r.pos.z);
    }
  }
  private board(b: Bus, s: Building) {
    let paid = 0;
    for (const a of this.folk.agents) {
      if (b.on.length >= SEATS) break;
      if (a.st !== 'wait' || a.ride?.on !== s || !b.line.stops.includes(a.ride.off)) continue;
      a.st = 'ride';
      b.on.push(a);
      this.rides++;
      if (!a.who.kid && !this.plan.fx.freeBus) paid += FARE;
    }
    if (paid) this.onFare(paid, b.g.position);
  }
  /** where somebody stands to wait: a few steps either side of the shelter, by the road */
  static spot(plan: Plan, s: Building) {
    return doorOf(plan, s).add(V(rand(-1.8, 1.8), rand(-0.7, 0.1)).applyAxisAngle(new THREE.Vector3(0, 1, 0), (s.turn * Math.PI) / 2)).setY(0);
  }
}
