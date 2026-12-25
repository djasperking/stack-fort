/**
 * Lantern Ford's plan: the town as a grid of squares, and what each kind of building gives and costs.
 * Nothing here draws anything, so the rules can be read (and checked) on their own.
 */
import { V } from '../forest/models';
import { clamp } from '../game/util';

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

/** how many seconds of play a day lasts */
export const DAY = 160;

export type Kind = 'hall' | 'cottage' | 'house' | 'well' | 'garden' | 'market' | 'park' | 'camp' | 'mill' | 'dock' | 'smoke' | 'depot' | 'post' | 'yard';
export type Good = 'log' | 'plank' | 'fish' | 'smoked';
export const GOODS: Record<Good, { name: string; price: number; line: 'timber' | 'fish' }> = {
  log: { name: 'logs', price: 3, line: 'timber' },
  plank: { name: 'planks', price: 8, line: 'timber' },
  fish: { name: 'fish', price: 4, line: 'fish' },
  smoked: { name: 'smoked fish', price: 9, line: 'fish' },
};
export const ALL_GOODS = Object.keys(GOODS) as Good[];
/** what a buyer pays today: prices rise and fall a little from day to day */
export const priceOf = (g: Good, day: number) => {
  const p = ALL_GOODS.indexOf(g) * 1.9;
  return GOODS[g].price * (1 + 0.16 * Math.sin(day * 1.1 + p) + 0.1 * Math.sin(day * 2.7 + p * 2));
};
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
  /** people who can work there */
  jobs?: number;
  /** what the work turns into what, and how much one worker makes in a day */
  from?: Good;
  to?: Good;
  each?: number;
  /** goods it can store until a buyer comes */
  room?: number;
}
export const SPEC: Record<Kind, Spec> = {
  hall: { name: 'Town hall', text: 'The council, the stores and the first pump.', cost: 0, keep: 0, size: 2, serves: 12, reach: 7, room: 40 },
  cottage: { name: 'Cottage', text: 'A home for 4 people.', cost: 120, keep: 0, size: 1, beds: 4 },
  house: { name: 'Family house', text: 'A home for 9 people.', cost: 320, keep: 0, size: 1, beds: 9 },
  well: { name: 'Well', text: 'Clean water for 30 people nearby.', cost: 150, keep: 6, size: 1, serves: 30, reach: 6 },
  garden: { name: 'Vegetable garden', text: 'Food for 14 people, anywhere in town.', cost: 120, keep: 8, size: 1, serves: 14 },
  market: { name: 'Market', text: 'Shops for 50 people nearby. Every visit earns a coin.', cost: 350, keep: 18, size: 1, serves: 50, reach: 9 },
  park: { name: 'Park', text: 'Somewhere green to sit, for 40 people nearby.', cost: 200, keep: 14, size: 1, serves: 40, reach: 7 },
  camp: { name: 'Lumber camp', text: 'Fells the trees around it. They grow back in time.', cost: 250, keep: 8, size: 1, reach: 3, jobs: 4, to: 'log', each: 10 },
  mill: { name: 'Sawmill', text: 'Saws logs into planks, worth more than twice as much.', cost: 450, keep: 16, size: 2, jobs: 5, from: 'log', to: 'plank', each: 10 },
  dock: { name: 'Fishing dock', text: 'Catches fish to sell, and helps to feed the town.', cost: 300, keep: 10, size: 1, jobs: 4, to: 'fish', each: 9 },
  smoke: { name: 'Smokehouse', text: 'Smokes fish so it keeps, and sells for more than twice as much.', cost: 400, keep: 14, size: 1, jobs: 3, from: 'fish', to: 'smoked', each: 13 },
  depot: { name: 'Trading post', text: 'Stores 200 goods. Big lorries come here and pay a fifth more.', cost: 500, keep: 20, size: 2, jobs: 3, room: 200 },
  post: { name: 'Guard post', text: 'Three guards with bows keep watch here from dusk till dawn.', cost: 300, keep: 12, size: 1, reach: 5, jobs: 3 },
  yard: { name: "Menders' yard", text: 'Mends the wall and broken buildings by day, with planks from the town stores.', cost: 350, keep: 12, size: 1, jobs: 3 },
};
/** coins a day to everyone with a job */
export const WAGE = 8;
/** low, fair and high: coins a head each day, and what it does to people's mood */
export const RATES = [{ name: 'Low', tax: 8, mood: 6 }, { name: 'Fair', tax: 13, mood: 0 }, { name: 'High', tax: 18, mood: -20 }];
/** fish a dock worker brings home for the town's own tables */
const SUPPER = 3;
export const ROAD_COST = 8, BRIDGE_COST = 60, ROAD_KEEP = 0.2;

export type Need = 'water' | 'food' | 'shop' | 'park' | 'work';
export const NEEDS: Record<Need, { from: Kind; worth: number; short: string }> = {
  water: { from: 'well', worth: 25, short: 'NO WATER' },
  food: { from: 'garden', worth: 25, short: 'HUNGRY' },
  shop: { from: 'market', worth: 14, short: 'NO MARKET' },
  park: { from: 'park', worth: 14, short: 'NO PARK' },
  work: { from: 'camp', worth: 14, short: 'NO WORK' },
};
export interface Person { name: string; look: number; job?: Building | null }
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
  /** goods waiting to be worked on, goods ready to go, and what is in store */
  in: number;
  out: number;
  stock: Record<Good, number>;
  /** how badly the dead have damaged it, 0 to 100, and whether it is out of use until that is put right */
  hurt: number;
  down: boolean;
  /** a guard post with better arrows */
  level: number;
}
const nothing = () => ({ water: false, food: false, shop: false, park: false, work: false });

export class Plan {
  road = new Uint8Array(W * H);
  /** which building stands on a square */
  on: (Building | null)[] = new Array(W * H).fill(null);
  list: Building[] = [];
  /** roads joined to the south gate */
  joined = new Uint8Array(W * H);

  cells(kind: Kind, k: number) {
    if (kind === 'dock') return [k, this.shore(k)];
    const n = SPEC[kind].size, i = k % W, j = Math.floor(k / W), out: number[] = [];
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) out.push(inside(i + a, j + b) ? idx(i + a, j + b) : -1);
    return out;
  }
  /** the square of river a dock would reach into, or -1 */
  shore(k: number) {
    if (k < 0 || wet(k)) return -1;
    const p = at(k), i = k % W, a = p.x < riverX(p.z) ? 1 : -1;
    const n = inside(i + a, 0) ? k + a : -1;
    return n >= 0 && wet(n) ? n : -1;
  }
  free(k: number) {
    return k >= 0 && !this.road[k] && !this.on[k];
  }
  canRoad(k: number) {
    return this.free(k);
  }
  canBuild(kind: Kind, k: number) {
    return this.cells(kind, k).every((c, i) => this.free(c) && (!wet(c) || (kind === 'dock' && i === 1)));
  }
  /** where a building goes when this square is chosen: the square nearest the corner that fits, beside a road if possible */
  fit(kind: Kind, k: number) {
    if (k < 0) return -1;
    const n = SPEC[kind].size, i = k % W, j = Math.floor(k / W);
    let best = -1;
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        if (!inside(i - a, j - b)) continue;
        const c = idx(i - a, j - b);
        if (!this.canBuild(kind, c)) continue;
        if (this.front(kind, c).linked) return c;
        if (best < 0) best = c;
      }
    return best;
  }
  /** the road a building opens on to, and which way that turns it */
  front(kind: Kind, k: number, was = 0) {
    let road = -1, turn = was;
    for (const c of kind === 'dock' ? [k] : this.cells(kind, k))
      STEPS.forEach(([a, d], s) => {
        const i = (c % W) + a, j = Math.floor(c / W) + d;
        if (!inside(i, j)) return;
        const n = idx(i, j);
        if (!this.road[n] || (road >= 0 && (this.joined[road] || !this.joined[n]))) return;
        road = n;
        // north, east, south, west: turned from facing south
        turn = [2, 1, 0, 3][s];
      });
    return { road, turn, linked: road >= 0 && !!this.joined[road] };
  }
  /** a square with a road beside it, where a building would be reached */
  byRoad(k: number) {
    return around(k).some((n) => this.road[n]);
  }
  middle(b: { kind: Kind; k: number }) {
    const n = SPEC[b.kind].size;
    return at(b.k).add(V(((n - 1) * CELL) / 2, ((n - 1) * CELL) / 2));
  }

  add(kind: Kind, k: number, seed = Math.floor(Math.random() * 1e6)): Building {
    const b: Building = { kind, k, turn: 0, seed, people: [], road: -1, linked: false, has: nothing(), happy: 50, due: 0, in: 0, out: 0, stock: { log: 0, plank: 0, fish: 0, smoked: 0 }, hurt: 0, down: false, level: 0 };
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
      Object.assign(b, this.front(b.kind, b.k, b.turn));
      if (b.down) b.linked = false;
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
    for (const h of homes) h.has = nothing();
    const need = (h: Building) => Math.max(1, h.people.length + h.due);
    // food is carried all over town, oldest homes first
    let food = this.list.reduce((a, b) => a + (b.kind === 'garden' && b.linked ? SPEC.garden.serves! : b.kind === 'hall' ? 12 : 0), 0) + this.supper;
    const idle = this.people < 20;
    for (const h of homes) {
      if (!h.linked) continue;
      h.has.food = food >= need(h);
      food -= need(h);
      // a small town keeps everyone busy; a bigger one needs jobs for four in ten
      h.has.work = idle || !h.people.length || h.people.filter((p) => p.job).length >= h.people.length * 0.4;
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
  /** what people remember of the last raid: above 0 they are frightened, below it they are proud */
  fear = 0;
  private wish(h: Building, poor: boolean) {
    if (h.down) return 15;
    if (!h.linked) return 5;
    let s = 8 + RATES[this.rate].mood;
    for (const n of Object.keys(NEEDS) as Need[]) if (h.has[n]) s += NEEDS[n].worth;
    return clamp(s - (poor ? 15 : 0) - this.fear, 0, 100);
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
    return this.list.reduce((a, b) => a + (b.people.length * RATES[this.rate].tax * b.happy) / 100, 0);
  }
  get upkeep() {
    return this.list.reduce((a, b) => a + SPEC[b.kind].keep, 0) + this.road.reduce((a, b) => a + b, 0) * ROAD_KEEP;
  }

  /* ---------------------------------------------------------------- work */

  /** which tax the council asks for: see RATES */
  rate = 1;
  /** who works where, counted each time jobs are handed out */
  staff = new Map<Building, number>();
  get supper() {
    let n = 0;
    for (const [b, s] of this.staff) if (b.kind === 'dock') n += s * SUPPER;
    return n;
  }
  get jobs() {
    return this.list.reduce((a, b) => a + (b.linked ? (SPEC[b.kind].jobs ?? 0) : 0), 0);
  }
  get working() {
    let n = 0;
    for (const s of this.staff.values()) n += s;
    return n;
  }
  /** once a night, while everyone but the guards sleeps, jobs go to whoever now lives nearest */
  reshuffle() {
    for (const h of this.list) for (const p of h.people) if (p.job?.kind !== 'post') p.job = null;
    this.employ();
  }
  /** hand out the free jobs: guards first, then the emptiest workplace, to somebody near whose home needs the work */
  employ() {
    const S = this.staff, open = this.list.filter((b) => SPEC[b.kind].jobs && b.linked), here = new Set(open);
    S.clear();
    for (const b of open) S.set(b, 0);
    const idle: { p: Person; h: Building }[] = [];
    for (const h of this.list)
      for (const p of h.people) {
        if (p.job && (!here.has(p.job) || !h.linked || S.get(p.job)! >= SPEC[p.job.kind].jobs!)) p.job = null;
        if (p.job) S.set(p.job, S.get(p.job)! + 1);
        else if (h.linked) idle.push({ p, h });
      }
    // the wall comes before everything: with nobody free, guards are called from wherever has most hands
    let short = open.reduce((a, b) => a + (b.kind === 'post' ? SPEC.post.jobs! - S.get(b)! : 0), 0) - idle.length;
    for (; short > 0; short--) {
      const from = open.filter((b) => b.kind !== 'post' && S.get(b)! > 0).sort((a, b) => S.get(b)! / SPEC[b.kind].jobs! - S.get(a)! / SPEC[a.kind].jobs!)[0];
      if (!from) break;
      for (const h of this.list) {
        const p = h.people.find((o) => o.job === from);
        if (!p) continue;
        p.job = null;
        idle.push({ p, h });
        break;
      }
      S.set(from, S.get(from)! - 1);
    }
    while (idle.length) {
      let b: Building | null = null, low = 1;
      for (const o of open) {
        const full = S.get(o)! / SPEC[o.kind].jobs!, f = full < 1 && o.kind === 'post' ? full - 1 : full;
        if (f < low) {
          low = f;
          b = o;
        }
      }
      if (!b) return;
      const at0 = this.middle(b);
      let best = 0, d = 1e9;
      idle.forEach(({ h }, i) => {
        const e = this.middle(h).distanceTo(at0) + (h.people.filter((p) => p.job).length >= h.people.length * 0.4 ? 36 : 0);
        if (e < d) {
          d = e;
          best = i;
        }
      });
      idle[best].p.job = b;
      idle.splice(best, 1);
      S.set(b, S.get(b)! + 1);
    }
  }
  held(b: Building) {
    return ALL_GOODS.reduce((a, g) => a + b.stock[g], 0);
  }
}
