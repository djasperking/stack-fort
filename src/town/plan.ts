/**
 * Lantern Ford's plan: the town as a grid of squares, and what each kind of building gives and costs.
 * Nothing here draws anything, so the rules can be read (and checked) on their own.
 */
import type * as THREE from 'three';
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

export type Kind = 'hall' | 'cottage' | 'house' | 'well' | 'garden' | 'market' | 'park' | 'camp' | 'mill' | 'dock' | 'smoke' | 'depot' | 'post' | 'barracks' | 'base' | 'nest' | 'yard' | 'school' | 'clinic' | 'garage' | 'stop' | 'flats' | 'tower' | 'power' | 'stage' | 'lantern';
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
  hall: { name: 'Town hall', text: 'The council, the stores, the first pump and a squad of three soldiers.', cost: 0, keep: 0, size: 2, serves: 12, reach: 7, room: 40 },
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
  barracks: { name: 'Barracks', text: 'Five soldiers with rifles. They walk the streets by day and go to meet anything that gets in.', cost: 500, keep: 20, size: 2, jobs: 5 },
  base: { name: 'Army base', text: 'Six military soldiers in armour. Each shot does twice the harm, and they can take twice the punishment.', cost: 1300, keep: 45, size: 2, jobs: 6 },
  nest: { name: 'Sniper tower', text: 'Two snipers, day and night. They see most of the way across town, and shoot the biggest thing first.', cost: 700, keep: 22, size: 1, reach: 12, jobs: 2 },
  yard: { name: "Menders' yard", text: 'Mends the wall and broken buildings by day, with planks from the town stores.', cost: 350, keep: 12, size: 1, jobs: 3 },
  school: { name: 'School', text: 'Lessons for 40 children nearby. What they learn makes everybody better at their work.', cost: 700, keep: 26, size: 2, serves: 40, reach: 8, jobs: 3 },
  clinic: { name: 'Clinic', text: 'A doctor for 80 people nearby. The ill are well again by the next morning.', cost: 600, keep: 24, size: 1, serves: 80, reach: 8, jobs: 2 },
  garage: { name: 'Bus garage', text: 'Runs two buses round every bus stop in town. Build at least one stop.', cost: 500, keep: 20, size: 2, jobs: 2 },
  stop: { name: 'Bus stop', text: 'People living near a stop can use a school, clinic, market or park near any other stop.', cost: 80, keep: 2, size: 1, reach: 4 },
  flats: { name: 'Town flats', text: 'Homes for 18 people.', cost: 1000, keep: 6, size: 1, beds: 18 },
  tower: { name: 'Water tower', text: 'Clean water for every home on a road, all over town.', cost: 3000, keep: 25, size: 1 },
  power: { name: 'Power house', text: 'While it runs, every workplace makes a fifth more.', cost: 5000, keep: 60, size: 2, jobs: 3 },
  stage: { name: 'Theatre', text: 'A play every evening. The whole town is happier for it.', cost: 4500, keep: 40, size: 2 },
  lantern: { name: 'The Great Lantern', text: 'It can be seen from the top of the pass. People are happier, guards see further, and families follow it here.', cost: 12000, keep: 50, size: 2 },
};
/** a market with its hall built serves more people, and they spend more */
export const HALL_SERVES = 120, HALL_COST = 900;
/** those who keep the town safe: they get people first, and stay out when the alarm goes */
export const armed = (k: Kind) => k === 'post' || troops(k);
/** soldiers by trade, on duty at any hour */
export const troops = (k: Kind) => k === 'barracks' || k === 'base' || k === 'nest';
/** what a town has to be called before it may build these */
export const RANK: Partial<Record<Kind, number>> = { base: 2, nest: 2 };
/** what a town is called as it grows, how many people that takes, and what the new name brings */
export const TITLES: [number, string, number][] = [[0, 'Camp', 0], [12, 'Hamlet', 100], [30, 'Village', 250], [60, 'Small town', 600], [100, 'Market town', 1200], [160, 'Great town', 2500], [240, 'City', 5000]];
/** a child goes to school from this many days old, and is grown up at this many (later without lessons) */
export const SCHOOL_AGE = 3, GROWN = 18, GROWN_LATE = 26;
/** how much better a town that has learned everything works */
export const LEARNED = 0.3;
/** coins a day to everyone with a job */
export const WAGE = 8;
/** low, fair and high: coins a head each day, and what it does to people's mood */
export const RATES = [{ name: 'Low', tax: 8, mood: 6 }, { name: 'Fair', tax: 13, mood: 0 }, { name: 'High', tax: 18, mood: -20 }];
/** fish a dock worker brings home for the town's own tables */
const SUPPER = 3;
export const ROAD_COST = 8, BRIDGE_COST = 60, ROAD_KEEP = 0.2;

export type Need = 'water' | 'food' | 'shop' | 'park' | 'work' | 'school' | 'clinic';
export const NEEDS: Record<Need, { from: Kind; worth: number; short: string }> = {
  water: { from: 'well', worth: 25, short: 'NO WATER' },
  food: { from: 'garden', worth: 25, short: 'HUNGRY' },
  shop: { from: 'market', worth: 14, short: 'NO MARKET' },
  park: { from: 'park', worth: 14, short: 'NO PARK' },
  work: { from: 'camp', worth: 14, short: 'NO WORK' },
  school: { from: 'school', worth: 14, short: 'NO SCHOOL' },
  clinic: { from: 'clinic', worth: 12, short: 'NO CLINIC' },
};
export interface Person { name: string; look: number; job?: Building | null;
  /** a child's age in days; grown-ups have none */
  kid?: number;
  /** days of illness left */
  sick?: number;
  /** where a child has lessons, or an ill person sees the doctor */
  school?: Building | null; care?: Building | null }
export const grown = (h: { people: Person[] }) => h.people.filter((p) => !p.kid).length;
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
  /** a guard post with better arrows, a market with its hall, or how many extra buses a garage has */
  level: number;
}
const nothing = () => ({ water: false, food: false, shop: false, park: false, work: false, school: false, clinic: false });

/** what the council, the budgets and the big plans change; the rest of the town reads these */
export interface Fx {
  work: number; sale: number; tax: number; keep: number; mood: number; grow: number; food: number; trees: number; learn: number; shots: number; mend: number; visit: number; ill: number; freeBus: boolean;
  /** coins a day, on top of the ordinary running costs */
  cost: number;
}
export const plain = (): Fx => ({ work: 1, sale: 1, tax: 1, keep: 1, mood: 0, grow: 1, food: 0, trees: 1, learn: 0, shots: 1, mend: 1, visit: 1, ill: 1, freeBus: false, cost: 0 });

export class Plan {
  /** what the council, the budgets and the big plans change */
  fx = plain();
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

  /** the bus stops and garages on the line, or none when no bus runs */
  get line() {
    if (!this.list.some((b) => b.kind === 'garage' && b.linked && (this.staff.get(b) ?? 0) > 0)) return [];
    const all = this.list.filter((b) => (b.kind === 'stop' || b.kind === 'garage') && b.linked);
    return all.some((b) => b.kind === 'stop') ? all : [];
  }
  /** a bigger town expects a school and a clinic; a small one is glad of them */
  get asks() {
    return this.people >= 45;
  }
  wants(h: Building, n: Need) {
    return n === 'school' ? h.people.some((p) => p.kid) && (this.asks || !!this.count('school')) : n === 'clinic' ? this.asks || !!this.count('clinic') : true;
  }
  serves(b: Building) {
    return b.kind === 'market' && b.level ? HALL_SERVES : SPEC[b.kind].serves!;
  }

  /** Share out water, food, shops and parks: the nearest homes first. `poor`: the town is in debt. */
  serve(poor: boolean) {
    const homes = this.list.filter((b) => SPEC[b.kind].beds);
    for (const h of homes) {
      h.has = nothing();
      for (const p of h.people) p.school = p.care = null;
    }
    const need = (h: Building) => Math.max(1, h.people.length + h.due);
    // food is carried all over town, oldest homes first
    let food = this.list.reduce((a, b) => a + (b.kind === 'garden' && b.linked ? SPEC.garden.serves! : b.kind === 'hall' ? 12 : 0), 0) + this.supper + this.fx.food;
    const idle = this.people < 20;
    for (const h of homes) {
      if (!h.linked) continue;
      h.has.food = food >= need(h);
      food -= need(h);
      // a small town keeps everyone busy; a bigger one needs jobs for four in ten
      h.has.work = idle || !h.people.length || h.people.filter((p) => p.job || p.sick).length >= grown(h) * 0.4;
    }
    const line = this.line.map((b) => this.middle(b)), byBus = (p: THREE.Vector3) => line.some((s) => s.distanceTo(p) <= (SPEC.stop.reach! + 0.5) * CELL);
    const stops = new Set(homes.filter((h) => line.length && byBus(this.middle(h))));
    if (this.list.some((b) => b.kind === 'tower' && b.linked)) for (const h of homes) h.has.water = h.linked;
    for (const n of ['water', 'shop', 'park', 'school', 'clinic'] as const)
      for (const b of this.list) {
        if (!(b.kind === NEEDS[n].from || (n === 'water' && b.kind === 'hall')) || !b.linked) continue;
        if (SPEC[b.kind].jobs && !this.staff.get(b)) continue;
        const { reach } = SPEC[b.kind], p = this.middle(b), bus = n !== 'water' && line.length > 0 && byBus(p);
        const size = (h: Building) => (n === 'school' ? h.people.filter((o) => o.kid).length : need(h));
        let left = this.serves(b);
        const near = homes.map((h) => ({ h, d: this.middle(h).distanceTo(p) })).filter((o) => !o.h.has[n] && o.h.linked && (o.d <= (reach! + 0.5) * CELL || (bus && stops.has(o.h)))).sort((a, c) => a.d - c.d);
        for (const { h } of near)
          if (left >= size(h)) {
            left -= size(h);
            h.has[n] = true;
            if (n === 'school') for (const o of h.people) o.school = b;
            if (n === 'clinic') for (const o of h.people) o.care = b;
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
    let s = 8 + RATES[this.rate].mood + this.fx.mood;
    for (const n of Object.keys(NEEDS) as Need[]) 
      // a school and a clinic are missed more than they are praised
      if (n === 'school' || n === 'clinic') s += h.has[n] ? 5 : this.wants(h, n) ? -NEEDS[n].worth : 0;
      else if (h.has[n]) s += NEEDS[n].worth;
    if (h.people.some((p) => (p.sick ?? 0) > 1)) s -= 8;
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
    return this.list.reduce((a, b) => a + (b.people.length * RATES[this.rate].tax * b.happy) / 100, 0) * this.fx.tax;
  }
  get upkeep() {
    return (this.list.reduce((a, b) => a + SPEC[b.kind].keep, 0) + this.road.reduce((a, b) => a + b, 0) * ROAD_KEEP) * this.fx.keep;
  }

  /* ---------------------------------------------------------------- work */

  /** what the town has learned, 0 to 1 */
  learn = 0;
  get kids() {
    return this.list.reduce((a, b) => a + b.people.length - grown(b), 0);
  }
  get pupils() {
    let n = 0;
    for (const b of this.list) for (const p of b.people) if (p.school && (p.kid ?? 0) >= SCHOOL_AGE) n++;
    return n;
  }
  get ill() {
    let n = 0;
    for (const b of this.list) for (const p of b.people) if (p.sick) n++;
    return n;
  }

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
    for (const h of this.list) for (const p of h.people) if (!p.job || !armed(p.job.kind)) p.job = null;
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
        if (p.kid || p.sick) p.job = null;
        if (p.job && (!here.has(p.job) || !h.linked || S.get(p.job)! >= SPEC[p.job.kind].jobs!)) p.job = null;
        if (p.job) S.set(p.job, S.get(p.job)! + 1);
        else if (h.linked && !p.kid && !p.sick) idle.push({ p, h });
      }
    // the wall comes before everything: with nobody free, guards are called from wherever has most hands
    let short = open.reduce((a, b) => a + (armed(b.kind) ? SPEC[b.kind].jobs! - S.get(b)! : 0), 0) - idle.length;
    for (; short > 0; short--) {
      const from = open.filter((b) => !armed(b.kind) && S.get(b)! > 0).sort((a, b) => S.get(b)! / SPEC[b.kind].jobs! - S.get(a)! / SPEC[a.kind].jobs!)[0];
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
        const full = S.get(o)! / SPEC[o.kind].jobs!, f = full < 1 && armed(o.kind) ? full - 1 : full;
        if (f < low) {
          low = f;
          b = o;
        }
      }
      if (!b) return;
      const at0 = this.middle(b);
      let best = 0, d = 1e9;
      idle.forEach(({ h }, i) => {
        const e = this.middle(h).distanceTo(at0) + (h.people.filter((p) => p.job).length >= grown(h) * 0.4 ? 36 : 0);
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
