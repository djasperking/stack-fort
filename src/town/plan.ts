/**
 * Lantern Ford's plan: the town as a grid of squares, and what each kind of building gives and costs.
 * Nothing here draws anything, so the rules can be read (and checked) on their own.
 */
import { V } from '../forest/models';

/** metres to a square, and the size of the town inside the fence */
export const CELL = 6, W = 26, H = 20;
export const HALF_X = (W * CELL) / 2, HALF_Z = (H * CELL) / 2;
export const idx = (i: number, j: number) => j * W + i;
export const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H;
export const cx = (i: number) => (i + 0.5) * CELL - HALF_X;
export const cz = (j: number) => (j + 0.5) * CELL - HALF_Z;
export const at = (k: number) => V(cx(k % W), cz(Math.floor(k / W)));
export const cellAt = (x: number, z: number) => {
  const i = Math.floor((x + HALF_X) / CELL), j = Math.floor((z + HALF_Z) / CELL);
  return inside(i, j) ? idx(i, j) : -1;
};
export const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
export const around = (k: number) => {
  const i = k % W, j = Math.floor(k / W);
  return STEPS.filter(([a, b]) => inside(i + a, j + b)).map(([a, b]) => idx(i + a, j + b));
};

/** the river: the middle of it at any z, and half its width from bank to bank */
export const riverX = (z: number) => 22 + Math.sin(z * 0.032) * 9 + Math.sin(z * 0.075 + 1.3) * 2.2;
export const RIVER = 7.6;
export const wet = (k: number) => {
  const p = at(k);
  return Math.abs(p.x - riverX(p.z)) < RIVER + CELL * 0.42;
};
/** the road out of town: the column the south gate stands on */
export const GATE = 8;
export const GATE_X = cx(GATE);

export type Kind = 'hall' | 'cottage' | 'house' | 'well' | 'garden' | 'market' | 'park';
export interface Spec {
  name: string;
  text: string;
  cost: number;
  /** coins a day to keep it going */
  keep: number;
  /** squares along each side */
  size: number;
  /** people who can live there */
  beds?: number;
  /** how many people it serves, and how far away (in squares) they may live */
  serves?: number;
  reach?: number;
}
export const SPEC: Record<Kind, Spec> = {
  hall: { name: 'Town hall', text: 'The council, the stores and the first pump.', cost: 0, keep: 0, size: 2, serves: 12, reach: 7 },
  cottage: { name: 'Cottage', text: 'A home for 4 people.', cost: 120, keep: 0, size: 1, beds: 4 },
  house: { name: 'Family house', text: 'A home for 9 people.', cost: 320, keep: 0, size: 1, beds: 9 },
  well: { name: 'Well', text: 'Clean water for 30 people nearby.', cost: 150, keep: 6, size: 1, serves: 30, reach: 6 },
  garden: { name: 'Vegetable garden', text: 'Food for 14 people, anywhere in town.', cost: 120, keep: 8, size: 1, serves: 14 },
  market: { name: 'Market', text: 'Shops for 50 people nearby. Every visit earns a coin.', cost: 350, keep: 18, size: 1, serves: 50, reach: 9 },
  park: { name: 'Park', text: 'Somewhere green to sit, for 40 people nearby.', cost: 200, keep: 14, size: 1, serves: 40, reach: 7 },
};
export const ROAD_COST = 8, BRIDGE_COST = 60, ROAD_KEEP = 0.2, TAX = 13;

export type Need = 'water' | 'food' | 'shop' | 'park';
export const NEEDS: Record<Need, { from: Kind; worth: number; short: string }> = {
  water: { from: 'well', worth: 25, short: 'NO WATER' },
  food: { from: 'garden', worth: 25, short: 'HUNGRY' },
  shop: { from: 'market', worth: 15, short: 'NO MARKET' },
  park: { from: 'park', worth: 15, short: 'NO PARK' },
};
export interface Person { name: string; look: number }
export interface Building {
  kind: Kind;
  /** its north-west square */
  k: number;
  /** quarter turns: 0 faces south */
  turn: number;
  seed: number;
  people: Person[];
  /** the road it is reached from, or -1 */
  road: number;
  linked: boolean;
  has: Record<Need, boolean>;
  happy: number;
  /** people on their way to live here */
  due: number;
}

export class Plan {
  road = new Uint8Array(W * H);
  /** which building stands on a square */
  on: (Building | null)[] = new Array(W * H).fill(null);
  list: Building[] = [];
  /** roads joined to the south gate */
  joined = new Uint8Array(W * H);

  cells(kind: Kind, k: number) {
    const n = SPEC[kind].size, i = k % W, j = Math.floor(k / W), out: number[] = [];
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) out.push(inside(i + a, j + b) ? idx(i + a, j + b) : -1);
    return out;
  }
  free(k: number) {
    return k >= 0 && !this.road[k] && !this.on[k];
  }
  canRoad(k: number) {
    return this.free(k);
  }
  canBuild(kind: Kind, k: number) {
    return this.cells(kind, k).every((c) => this.free(c) && !wet(c));
  }
  /** a square with a road beside it, where a building would be reached */
  byRoad(k: number) {
    return around(k).some((n) => this.road[n]);
  }
  middle(b: Building) {
    const n = SPEC[b.kind].size;
    return at(b.k).add(V(((n - 1) * CELL) / 2, ((n - 1) * CELL) / 2));
  }

  add(kind: Kind, k: number, seed = Math.floor(Math.random() * 1e6)): Building {
    const b: Building = { kind, k, turn: 0, seed, people: [], road: -1, linked: false, has: { water: false, food: false, shop: false, park: false }, happy: 50, due: 0 };
    for (const c of this.cells(kind, k)) this.on[c] = b;
    this.list.push(b);
    this.relink();
    return b;
  }
  remove(b: Building) {
    for (const c of this.cells(b.kind, b.k)) this.on[c] = null;
    this.list.splice(this.list.indexOf(b), 1);
  }

  /** which roads reach the gate, and which road each building opens on to */
  relink() {
    this.joined.fill(0);
    const start = idx(GATE, H - 1), todo = this.road[start] ? [start] : [];
    if (todo.length) this.joined[start] = 1;
    for (let k = todo.pop(); k !== undefined; k = todo.pop())
      for (const n of around(k))
        if (this.road[n] && !this.joined[n]) {
          this.joined[n] = 1;
          todo.push(n);
        }
    for (const b of this.list) {
      const mine = this.cells(b.kind, b.k);
      let best = -1, turn = b.turn;
      for (const c of mine)
        STEPS.forEach(([a, d], s) => {
          const i = (c % W) + a, j = Math.floor(c / W) + d;
          if (!inside(i, j)) return;
          const n = idx(i, j);
          if (!this.road[n] || (best >= 0 && (this.joined[best] || !this.joined[n]))) return;
          best = n;
          // north, east, south, west: turned from facing south
          turn = [2, 1, 0, 3][s];
        });
      b.road = best;
      b.turn = turn;
      b.linked = best >= 0 && !!this.joined[best];
    }
  }

  /** along the roads from one square to another, both ends included; empty when there is no way */
  path(from: number, to: number): number[] {
    if (from < 0 || to < 0 || !this.road[from] || !this.road[to]) return [];
    const back = new Int32Array(W * H).fill(-1), todo = [to];
    back[to] = to;
    for (let q = 0; q < todo.length && back[from] < 0; q++)
      for (const n of around(todo[q]))
        if (this.road[n] && back[n] < 0) {
          back[n] = todo[q];
          todo.push(n);
        }
    if (back[from] < 0) return [];
    const out = [from];
    while (out[out.length - 1] !== to) out.push(back[out[out.length - 1]]);
    return out;
  }

  get people() {
    return this.list.reduce((a, b) => a + b.people.length, 0);
  }
  get beds() {
    return this.list.reduce((a, b) => a + (SPEC[b.kind].beds ?? 0), 0);
  }
  count(kind: Kind) {
    return this.list.filter((b) => b.kind === kind).length;
  }

  /** Share out water, food, shops and parks: the nearest homes first. `poor`: the town is in debt. */
  serve(poor: boolean) {
    const homes = this.list.filter((b) => SPEC[b.kind].beds);
    for (const h of homes) h.has = { water: false, food: false, shop: false, park: false };
    const need = (h: Building) => Math.max(1, h.people.length + h.due);
    // food is carried all over town, oldest homes first
    let food = this.list.reduce((a, b) => a + (b.kind === 'garden' && b.linked ? SPEC.garden.serves! : b.kind === 'hall' ? 12 : 0), 0);
    for (const h of homes) {
      if (!h.linked) continue;
      h.has.food = food >= need(h);
      food -= need(h);
    }
    for (const n of ['water', 'shop', 'park'] as const)
      for (const b of this.list) {
        if (!(b.kind === NEEDS[n].from || (n === 'water' && b.kind === 'hall')) || !b.linked) continue;
        const { serves, reach } = SPEC[b.kind], p = this.middle(b);
        let left = serves!;
        const near = homes.map((h) => ({ h, d: this.middle(h).distanceTo(p) })).filter((o) => !o.h.has[n] && o.h.linked && o.d <= (reach! + 0.5) * CELL).sort((a, c) => a.d - c.d);
        for (const { h } of near)
          if (left >= need(h)) {
            left -= need(h);
            h.has[n] = true;
          }
      }
    for (const h of homes) this.target.set(h, this.wish(h, poor));
  }
  /** what each home's happiness is heading for */
  target = new Map<Building, number>();
  private wish(h: Building, poor: boolean) {
    if (!h.linked) return 5;
    let s = 20;
    for (const n of Object.keys(NEEDS) as Need[]) if (h.has[n]) s += NEEDS[n].worth;
    return Math.max(0, s - (poor ? 15 : 0));
  }
  get happy() {
    let s = 0, n = 0;
    for (const b of this.list) {
      s += b.happy * b.people.length;
      n += b.people.length;
    }
    return n ? s / n : 50;
  }
  /** coins in and out over a whole day, market visits apart */
  get taxes() {
    return this.list.reduce((a, b) => a + (b.people.length * TAX * b.happy) / 100, 0);
  }
  get upkeep() {
    return this.list.reduce((a, b) => a + SPEC[b.kind].keep, 0) + this.road.reduce((a, b) => a + b, 0) * ROAD_KEEP;
  }
}
