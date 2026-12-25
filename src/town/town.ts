/**
 * Lantern Ford: the town game. You are the mayor, looking down on a small walled town with a river through it,
 * a great forest beside it and the dead outside. You lay streets, homes, wells, gardens, markets and parks;
 * families drive in when there is somewhere worth living, and go about their days.
 *
 * Stage 1 of five. The timber yard, the fishery, attacks, the council and the finance office come later.
 */
import * as THREE from 'three';
import type { Game } from '../game/game';
import { Batcher } from '../game/batch';
import { Vfx } from '../game/vfx';
import { clamp, damp, easeOutBack, lerp, pick, rand } from '../game/util';
import { Tag, V } from '../forest/models';
import type { Who } from '../game/story';
import { BRIDGE_COST, CELL, GATE, H, HALF_X, HALF_Z, NEEDS, Plan, ROAD_COST, SPEC, W, around, at, cellAt, idx, riverX, wet, type Building, type Kind, type Need } from './plan';
import { Land } from './land';
import { Folk, Outside, PEOPLE, doorOf, someone, type Agent } from './folk';
import { glass, lampGlass, model } from './models';
import { Desk, safe, type Tool } from './ui';

const SAVE = location.search.includes('debug') ? 'sf.town.debug' : 'sf.town';
/** seconds of play in one day, and the hour the first morning starts */
const DAY = 160, MORNING = 7.5, START = 900;
const HALL = idx(8, 10);

interface Goal { text: string; done: (t: Town) => number; coins: number; story?: [string, string, string, Who] }
const homes = (t: Town) => t.plan.list.filter((b) => SPEC[b.kind].beds && b.linked);
/** the mayor's first jobs; `done` runs from 0 to 1 */
const GOALS: Goal[] = [
  { text: 'Build 3 cottages beside the road', done: (t) => homes(t).length / 3, coins: 100, story: ['The first week', 'Three Doors', 'Three doors that close, Rowan. You should have heard them last night, opening and shutting them, just to hear the latch. Now they will be wanting water.', 'tam'] },
  { text: 'Dig a well near the homes', done: (t) => t.plan.count('well'), coins: 80 },
  { text: 'Plant a vegetable garden by the road', done: (t) => t.plan.count('garden'), coins: 100 },
  { text: 'Welcome 12 people to town', done: (t) => t.plan.people / 12, coins: 150, story: ['Word gets round', 'We Counted Twice', 'Twelve! We counted twice because Bo kept moving. Somebody asked me who the mayor is, and I said it is Rowan, and they said, is Rowan any good? I said we will see.', 'wren'] },
  { text: 'Open a market for the town', done: (t) => t.plan.count('market'), coins: 150 },
  { text: 'Make a park near the homes', done: (t) => t.plan.count('park'), coins: 150 },
  { text: 'Bridge the river: drag a road across it, and build a home on the far bank', done: (t) => t.plan.list.filter((b) => SPEC[b.kind].beds && b.linked && at(b.k).x > riverX(at(b.k).z)).length, coins: 300, story: ['Over the water', 'The Far Bank', 'I carried people over this river for forty years, and today I walked it. Did not get my boots wet. I am not sure how I feel about it. Come and stand on it with me.', 'tam'] },
  { text: 'Grow to 40 people', done: (t) => t.plan.people / 40, coins: 400, story: ['From the wall', 'They Can Smell Supper', 'Forty people cook a lot of supper. I count more of the dead along the logs every evening, and they lean on them now. The wall will hold for a while, Mayor. A while is not the same as always.', 'archer'] },
  { text: 'Make 40 people at least 85% happy', done: (t) => Math.min(t.plan.people / 40, t.plan.happy / 85), coins: 400 },
  { text: 'Grow to 80 people', done: (t) => t.plan.people / 80, coins: 1000, story: ['Lantern Ford', 'A Real Town', 'Eighty people, and I do not know all their names any more. That is what makes it a town. They are asking for work, for a school, for a say in things. So am I, I think. Let us give them one.', 'hero'] },
];

interface View { b: Building; g: THREE.Group; t: number; tag: Tag | null }

export class Town {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 1, 700);
  plan = new Plan();
  fund = START;
  private land: Land;
  private folk: Folk;
  private outside: Outside;
  private desk = new Desk();
  private batch = new Batcher(this.scene);
  private vfx: Vfx;
  private sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  private sky = new THREE.HemisphereLight(0xeaf6ff, 0x6a7a45, 1.5);
  private views = new Map<Building, View>();
  private running = false;
  private time = 0;
  /** days since the start, and part of a day */
  private clock = MORNING / 24;
  private speed = 1;
  private goal = 0;
  private saveT = 0;
  private slowT = 0;
  private hudT = 0;
  private arriveT = 3;
  private leaveT = 12;
  private poor = false;
  private smokeT = 0;

  /* the view */
  private look = V(-24, 12);
  private want = V(-24, 12);
  private dist = 74;
  private wantDist = 74;
  private yaw = 0.62;
  private wantYaw = 0.62;
  private follow: Agent | null = null;
  private shadowR = 0;

  /* building things */
  private tool: Tool = null;
  private hover = -1;
  private ghost: THREE.Group | null = null;
  private ghostFor = '';
  private tiles: THREE.InstancedMesh;
  private tileMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  private spots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private picked: Building | null = null;
  /** roads being drawn: the square it started on, and the line so far */
  private from = -1;
  private line: number[] = [];
  private fingers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; id: number; moved: boolean; draw: boolean } | null = null;
  private keys = new Set<string>();
  private pics: THREE.WebGLRenderTarget | null = null;
  private picT = 0;

  constructor(private fort: Game) {
    const s = this.scene, sun = this.sun;
    s.background = new THREE.Color(0xa9cfdc);
    s.fog = new THREE.Fog(0xa9cfdc, 150, 420);
    s.add(this.sky, sun, sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.06;
    this.vfx = new Vfx(s);
    this.land = new Land(s, fort.renderer);

    const tile = new THREE.PlaneGeometry(CELL - 0.3, CELL - 0.3).rotateX(-Math.PI / 2);
    this.tiles = new THREE.InstancedMesh(tile, this.tileMat, W * H);
    this.spots = new THREE.InstancedMesh(tile, new THREE.MeshBasicMaterial({ color: 0xbfe89a, transparent: true, opacity: 0.17, depthWrite: false }), W * H);
    for (const m of [this.spots, this.tiles]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 4;
      m.position.y = 0.09;
      s.add(m);
    }
    this.tiles.position.y = 0.12;
    for (let i = 0; i < W * H; i++) this.tiles.setColorAt(i, new THREE.Color(1, 1, 1));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 5;
    this.ring.position.y = 0.14;
    this.ring.visible = false;
    s.add(this.ring);

    this.folk = new Folk(s, this.plan);
    this.outside = new Outside(s);
    this.folk.onVisit = (b, p) => {
      if (b.kind !== 'market') return;
      this.fund++;
      if (this.dist < 90) this.vfx.sparks(p.clone().setY(1.9), 3, 1.2, 0xffd25a);
    };
    this.folk.onArrive = (home, who) => {
      home.due = Math.max(0, home.due - who.length);
      if (!this.plan.list.includes(home)) return;
      home.people.push(...who);
      this.desk.say(who.length > 1 ? `${who[0].name} and family moved in` : `${who[0].name} moved in`);
      this.plan.serve(this.poor);
      if (home.people.length === who.length) home.happy = Math.max(45, this.plan.target.get(home) ?? 45);
    };
    this.wire();
    if (!this.load()) this.found();
    this.refresh();
    this.resize();
    addEventListener('resize', () => this.resize());
    if (location.search.includes('debug')) (window as unknown as { __town: Town }).__town = this;
  }

  /** a new town: the road from the gate, and the hall at the end of it */
  private found() {
    for (let j = 12; j < H; j++) this.plan.road[idx(GATE, j)] = 1;
    for (let i = 4; i <= 13; i++) this.plan.road[idx(i, 12)] = 1;
    this.raise(this.plan.add('hall', HALL, 0), true);
  }

  start() {
    this.running = true;
    this.fort.sfx.unlock();
    this.want.set(-24, 0, 12);
    this.wantDist = this.camera.aspect < 0.9 ? 96 : 74;
    this.wantYaw = 0.62;
    this.desk.speed(this.speed);
    if (!this.goal && this.plan.list.length === 1) {
      this.fort.hud.showBanner('LANTERN FORD', 'Your town, Mayor. Build somewhere worth living', 2.8);
      setTimeout(() => this.fort.hud.showStory('Your first day', 'Mayor Rowan', 'They put it to a vote in the yard, and nobody else put a hand up. So I am the mayor of one hall, one pump and a road. The wall is up, the river is clean, and there are families out there with nowhere to sleep. Pick a cottage from the bar below and set it down beside the road.', 'hero'), 2600);
    }
  }

  /* ---------------------------------------------------------------- the plan and what stands on it */

  private raise(b: Building, instant = false) {
    const g = model(b.kind, b.seed);
    g.position.copy(this.plan.middle(b));
    g.rotation.y = (b.turn * Math.PI) / 2;
    this.scene.add(g);
    this.views.set(b, { b, g, t: instant ? 1 : 0, tag: null });
  }
  private lower(b: Building) {
    const v = this.views.get(b);
    v?.g.removeFromParent();
    v?.tag?.dispose();
    this.views.delete(b);
    if (this.picked === b) this.select(null);
  }
  /** something was built or cleared: redraw the streets and work out who can reach what */
  private refresh() {
    this.plan.relink();
    this.land.pave(this.plan);
    this.land.clearings(this.plan);
    for (const v of this.views.values()) v.g.rotation.y = (v.b.turn * Math.PI) / 2;
    this.folk.rethink();
    this.plan.serve(this.poor);
    this.mark();
  }

  private roadCost(cells: number[]) {
    return cells.reduce((a, k) => a + (this.plan.road[k] ? 0 : wet(k) ? BRIDGE_COST : ROAD_COST), 0);
  }
  private layRoad(cells: number[]) {
    const fresh = cells.filter((k) => this.plan.canRoad(k));
    if (!fresh.length) return;
    const cost = this.roadCost(fresh);
    if (cost > this.fund) return this.refuse(`That road costs ${cost} coins`);
    this.fund -= cost;
    for (const k of fresh) {
      this.plan.road[k] = 1;
      this.vfx.dust(at(k), 2, 1.4);
    }
    this.fort.sfx.thud();
    this.refresh();
    this.save();
  }
  private build(kind: Kind, k: number) {
    if (!this.plan.canBuild(kind, k)) return this.refuse(k >= 0 && wet(k) ? 'Only a road can cross the river' : 'There is something here already');
    const cost = SPEC[kind].cost;
    if (cost > this.fund) return this.refuse(`A ${SPEC[kind].name.toLowerCase()} costs ${cost} coins`);
    this.fund -= cost;
    const b = this.plan.add(kind, k);
    this.raise(b);
    this.vfx.dust(this.plan.middle(b), 12, 2.2);
    this.fort.sfx.build();
    this.refresh();
    if (!b.linked) this.desk.say('It needs a road that leads to the gate', true);
    this.save();
  }
  private refuse(why: string) {
    this.desk.say(why, true);
    this.fort.sfx.creak();
  }
  private clear(k: number) {
    const b = k >= 0 ? this.plan.on[k] : null;
    if (b) {
      if (b.kind === 'hall') return this.refuse('The town hall stays where it is');
      for (const p of b.people) this.folk.leave(p, b);
      this.fund += SPEC[b.kind].cost / 2;
      this.vfx.dust(this.plan.middle(b), 14, 2.4);
      this.lower(b);
      this.plan.remove(b);
    } else if (k >= 0 && this.plan.road[k]) {
      if (k === idx(GATE, H - 1)) return this.refuse('This is the only way in');
      this.fund += (wet(k) ? BRIDGE_COST : ROAD_COST) / 2;
      this.plan.road[k] = 0;
      this.vfx.dust(at(k), 6, 1.6);
    } else return;
    this.fort.sfx.thud();
    this.refresh();
    this.save();
  }
  private upgrade(b: Building) {
    const cost = SPEC.house.cost - SPEC.cottage.cost;
    if (cost > this.fund) return this.refuse(`That costs ${cost} coins`);
    this.fund -= cost;
    const v = this.views.get(b);
    v?.g.removeFromParent();
    v?.tag?.dispose();
    b.kind = 'house';
    this.raise(b);
    this.vfx.dust(this.plan.middle(b), 12, 2.2);
    this.fort.sfx.build();
    this.refresh();
    this.select(b);
    this.save();
  }

  /* ---------------------------------------------------------------- choosing and pointing */

  private setTool(t: Tool) {
    this.tool = t;
    this.hover = this.from = -1;
    this.line = [];
    this.desk.tool(t);
    this.fort.sfx.tick();
    this.select(null);
    this.mark();
    if (t) {
      const text = t === 'road' ? `Drag to draw a road: ${ROAD_COST} coins a square, ${BRIDGE_COST} over water.` : t === 'remove' ? 'Tap a road or a building to clear it. You get half its price back.' : SPEC[t].text;
      this.desk.show(`<h4>${t === 'road' ? 'Road' : t === 'remove' ? 'Remove' : SPEC[t].name}</h4><p>${text}</p>${t !== 'road' && t !== 'remove' ? '<p class="dim">Tap a green square beside a road.</p>' : ''}<button data-act="done">Done</button>`);
    }
  }
  private select(b: Building | null, who: Agent | null = null) {
    this.picked = b;
    this.follow = who;
    if (!b && !who && !this.tool) this.desk.show(null);
    this.card();
    this.mark();
  }
  private card() {
    const b = this.picked, a = this.follow;
    if (a) {
      const place = a.to ? SPEC[a.to.kind].name.toLowerCase() : 'streets';
      const doing = a.st === 'gone' ? 'Leaving town' : a.homeward ? 'On the way home' : a.st === 'stay' ? `At the ${place}` : a.st === 'in' ? 'At home' : `Walking to the ${place}`;
      this.desk.show(`<h4>${safe(a.who.name)}</h4><p>${doing}</p><p class="dim">“${this.thought(a)}”</p><button data-act="done">Close</button>`);
    } else if (b) {
      const S = SPEC[b.kind];
      let body = `<p>${S.text}</p>`;
      if (S.beds) {
        const who = b.people.map((p) => p.name).join(', ');
        body = `<p>${b.people.length} of ${S.beds} beds taken${who ? `: ${safe(who)}` : ''}</p>` + (b.people.length ? `<p>${Math.round(b.happy)}% happy</p>` : '') + `<ul>${(Object.keys(NEEDS) as Need[]).map((n) => `<li class="${b.has[n] ? 'ok' : 'no'}">${{ water: 'Water', food: 'Food', shop: 'Market nearby', park: 'Park nearby' }[n]}</li>`).join('')}</ul>`;
      }
      if (!b.linked) body += '<p class="warn">No road to the gate</p>';
      if (S.keep) body += `<p class="dim">Costs ${S.keep} coins a day to run.</p>`;
      this.desk.show(`<h4>${S.name}</h4>${body}<div>${b.kind === 'cottage' ? `<button data-act="up">Make it a family house · ${SPEC.house.cost - SPEC.cottage.cost}</button>` : ''}${b.kind !== 'hall' ? '<button data-act="clear" class="soft">Remove</button>' : ''}<button data-act="done" class="soft">Close</button></div>`);
    }
  }
  private thought(a: Agent) {
    const h = a.home.has;
    if (!a.home.linked) return 'Nobody can get to my front door.';
    if (!h.water) return 'I carry water across half the town every morning.';
    if (!h.food) return 'Supper was very small last night.';
    if (!h.shop) return 'It would be good to have a market near home.';
    if (!h.park) return 'I wish there were somewhere green to sit.';
    return ['I like it here. I had forgotten what that felt like.', 'You can hear them outside at night, but the wall is good.', 'The lamps come on one by one. I always stop to watch.', 'Somebody should open a school.', 'I heard they want to put boats on the river.'][Math.floor(a.speed * 97) % 5];
  }

  private put(m: THREE.InstancedMesh, cells: number[]) {
    const x = new THREE.Matrix4();
    cells.forEach((k, i) => m.setMatrixAt(i, x.setPosition(at(k))));
    m.count = cells.length;
    m.instanceMatrix.needsUpdate = true;
  }
  /** the coloured squares under the pointer, the reach of a building, and where building makes sense */
  private mark() {
    const t = this.tool, p = this.plan, build = t && t !== 'road' && t !== 'remove' ? t : null;
    const free: number[] = [];
    if (build) for (let k = 0; k < W * H; k++) if (p.canBuild(build, k) && around(k).some((n) => p.joined[n])) free.push(k);
    this.put(this.spots, free);
    let cells: number[] = [], good = () => true;
    if (this.line.length) {
      cells = this.line;
      good = () => this.roadCost(this.line.filter((k) => p.canRoad(k))) <= this.fund;
    } else if (this.hover >= 0 && t) {
      if (build) {
        cells = p.cells(build, this.hover).filter((k) => k >= 0);
        good = () => p.canBuild(build, this.hover) && this.fund >= SPEC[build].cost;
      } else if (t === 'remove') {
        const b = p.on[this.hover];
        cells = b ? p.cells(b.kind, b.k) : p.road[this.hover] ? [this.hover] : [];
        good = () => false;
      } else cells = [this.hover];
    } else if (this.picked) cells = p.cells(this.picked.kind, this.picked.k);
    this.put(this.tiles, cells);
    this.tileMat.color.set(!t ? 0xffe08a : good() ? 0x8fe05a : 0xff5a46);
    const kind = build ?? this.picked?.kind, S = kind ? SPEC[kind] : null, mid = build ? (this.hover >= 0 ? at(this.hover) : null) : this.picked ? p.middle(this.picked) : null;
    this.ring.visible = !!(S?.reach && mid);
    if (this.ring.visible) {
      const r = (S!.reach! + 0.5) * CELL;
      this.ring.position.set(mid!.x, 0.14, mid!.z);
      this.ring.scale.set(r, 1, r);
    }
    // the building itself, before it is paid for
    const key = build && this.hover >= 0 ? build : '';
    if (key !== this.ghostFor) {
      this.ghost?.removeFromParent();
      this.ghost = key ? model(build!, 0) : null;
      if (this.ghost) this.scene.add(this.ghost);
      this.ghostFor = key;
    }
    if (this.ghost) {
      this.ghost.position.copy(at(this.hover));
      this.ghost.visible = p.canBuild(build!, this.hover);
      const i = [2, 1, 0, 3].findIndex((_, s) => {
        const [a, d] = [[0, -1], [1, 0], [0, 1], [-1, 0]][s], x = (this.hover % W) + a, y = Math.floor(this.hover / W) + d;
        return x >= 0 && y >= 0 && x < W && y < H && p.road[idx(x, y)];
      });
      this.ghost.rotation.y = ((i < 0 ? 0 : [2, 1, 0, 3][i]) * Math.PI) / 2;
    }
  }

  private ray = new THREE.Raycaster();
  private ground(x: number, y: number) {
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    const { origin: o, direction: d } = this.ray.ray, t = d.y < -0.02 ? -o.y / d.y : 400;
    return o.clone().addScaledVector(d, Math.min(t, 600)).setY(0);
  }
  private cellOf(x: number, y: number) {
    const p = this.ground(x, y);
    return cellAt(p.x, p.z);
  }
  /** squares in a line, then round one corner */
  private track(a: number, b: number) {
    const out = [a];
    let i = a % W, j = Math.floor(a / W);
    const i1 = b % W, j1 = Math.floor(b / W), across = Math.abs(i1 - i) >= Math.abs(j1 - j);
    const go = (x: boolean) => {
      while (x ? i !== i1 : j !== j1) {
        if (x) i += Math.sign(i1 - i);
        else j += Math.sign(j1 - j);
        out.push(idx(i, j));
      }
    };
    go(across);
    go(!across);
    return out;
  }

  private tap(x: number, y: number) {
    const k = this.cellOf(x, y), t = this.tool;
    if (t === 'remove') return this.clear(k);
    if (t && t !== 'road') return void (k >= 0 && this.build(t, k));
    // a person, if the tap is near one and the view is close enough to see them
    if (this.dist < 100) {
      let best: Agent | null = null, d = 24;
      const p = new THREE.Vector3();
      for (const a of this.folk.agents) {
        if (a.st === 'in') continue;
        p.copy(a.pos).setY(0.9).project(this.camera);
        const e = Math.hypot(((p.x + 1) / 2) * innerWidth - x, ((1 - p.y) / 2) * innerHeight - y);
        if (p.z < 1 && e < d) {
          d = e;
          best = a;
        }
      }
      if (best) {
        this.fort.sfx.tick();
        return this.select(null, best);
      }
    }
    const b = k >= 0 ? this.plan.on[k] : null;
    if (b) this.fort.sfx.tick();
    this.select(b);
  }

  private wire() {
    const el = this.fort.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (!this.running) return;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size === 1) {
        const draw = this.tool === 'road' && e.button === 0;
        this.press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, draw };
        if (draw) {
          this.from = this.cellOf(e.clientX, e.clientY);
          this.line = this.from >= 0 ? [this.from] : [];
          this.mark();
        }
      } else {
        // a second finger means moving the view, not drawing
        this.press = null;
        this.line = [];
        this.from = -1;
        this.mark();
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.running) return;
      const f = this.fingers.get(e.pointerId);
      if (!f) {
        if (e.pointerType === 'mouse' && this.tool) this.point(this.cellOf(e.clientX, e.clientY));
        return;
      }
      const was = { ...f }, others = [...this.fingers].filter(([id]) => id !== e.pointerId);
      if (others.length) {
        const o = others[0][1], a = Math.hypot(was.x - o.x, was.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        f.x = e.clientX;
        f.y = e.clientY;
        if (a > 10 && b > 10) this.zoom(a / b);
        let turn = Math.atan2(e.clientY - o.y, e.clientX - o.x) - Math.atan2(was.y - o.y, was.x - o.x);
        if (Math.abs(turn) > Math.PI) turn -= Math.sign(turn) * Math.PI * 2;
        this.yaw = this.wantYaw = this.wantYaw + turn;
        this.pan((was.x + o.x) / 2, (was.y + o.y) / 2, (f.x + o.x) / 2, (f.y + o.y) / 2);
        return;
      }
      const p = this.press;
      f.x = e.clientX;
      f.y = e.clientY;
      if (!p) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 9) p.moved = true;
      if (p.draw) {
        const k = this.cellOf(e.clientX, e.clientY);
        if (this.from >= 0 && k >= 0) {
          this.line = this.track(this.from, k);
          this.mark();
        }
      } else if (p.moved) this.pan(was.x, was.y, e.clientX, e.clientY);
    });
    const up = (e: PointerEvent, ok: boolean) => {
      if (!this.fingers.delete(e.pointerId) || !this.running) return;
      const p = this.press;
      if (p?.id !== e.pointerId) return;
      this.press = null;
      if (p.draw) {
        const line = this.line;
        this.line = [];
        this.from = -1;
        if (ok) this.layRoad(line);
        this.mark();
      } else if (ok && !p.moved && e.button === 0) this.tap(e.clientX, e.clientY);
    };
    el.addEventListener('pointerup', (e) => up(e, true));
    el.addEventListener('pointercancel', (e) => up(e, false));
    el.addEventListener('wheel', (e) => {
      if (!this.running) return;
      e.preventDefault();
      const p = this.ground(e.clientX, e.clientY), k = Math.exp(clamp(e.deltaY, -160, 160) * 0.0016), was = this.wantDist;
      this.zoom(k);
      // towards the pointer
      this.want.lerp(p, clamp(1 - this.wantDist / was, -0.4, 0.4));
      this.hold();
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (!this.running || (e.target as HTMLElement).tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code === 'Escape') this.tool ? this.setTool(null) : this.select(null);
      if (e.code === 'Space') {
        e.preventDefault();
        this.setSpeed(this.speed ? 0 : 1);
      }
      if (e.code === 'KeyQ' || e.code === 'KeyE') this.wantYaw += e.code === 'KeyQ' ? 0.4 : -0.4;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    const D = this.desk;
    D.onTool = (t) => {
      this.setTool(t);
      if (!t) this.desk.show(null);
    };
    D.onSpeed = (n) => this.setSpeed(n);
    D.onView = (z, r) => {
      this.zoom(z);
      this.wantYaw += r;
    };
    D.onCard = (act) => {
      const b = this.picked;
      if (act === 'up' && b) this.upgrade(b);
      else if (act === 'clear' && b) this.clear(b.k);
      else {
        this.tool = null;
        this.desk.tool(null);
        this.hover = -1;
        this.select(null);
      }
    };
  }
  private setSpeed(n: number) {
    this.speed = n;
    this.desk.speed(n);
  }
  private point(k: number) {
    if (k === this.hover) return;
    this.hover = k;
    this.mark();
  }
  private zoom(k: number) {
    this.wantDist = clamp(this.wantDist * k, 20, 250);
  }
  private pan(x0: number, y0: number, x1: number, y1: number) {
    const a = this.ground(x0, y0), b = this.ground(x1, y1);
    this.follow = null;
    this.want.add(a.sub(b).clampLength(0, 60));
    this.hold();
    this.look.copy(this.want);
  }
  private hold() {
    this.want.set(clamp(this.want.x, -HALF_X - 12, HALF_X + 12), 0, clamp(this.want.z, -HALF_Z - 12, HALF_Z + 20));
  }

  /* ---------------------------------------------------------------- every frame */

  private get hour() {
    return (this.clock % 1) * 24;
  }
  update(dt: number) {
    this.time += dt;
    // the nights go by faster than the days
    const fast = this.running ? this.speed : 1, night = this.hour < 5.5 || this.hour > 22;
    let left = dt * fast;
    while (left > 1e-6) {
      const d = Math.min(left, 0.05);
      left -= d;
      if (this.running) this.live(d, night);
      this.folk.update(d, this.hour);
      this.outside.update(d);
    }
    if (!this.running) {
      this.wantYaw += dt * 0.03;
      this.wantDist = 120;
    }
    this.grow(dt);
    this.light();
    this.land.water.tick(this.time, 0);
    this.view(dt);
    this.vfx.update(dt, this.time, this.camera, this.look);
    if (this.running) this.panels(dt);
    if (this.picT < 5 && this.time > [1.5, 3, 6, 15, 40][this.picT]) {
      this.picT++;
      this.portraits();
    }
  }

  /** the town itself: money, moods, and who comes and goes */
  private live(dt: number, night: boolean) {
    this.clock += (dt / DAY) * (night ? 1.6 : 1);
    const P = this.plan;
    this.fund += ((P.taxes - P.upkeep) * dt) / DAY;
    if ((this.slowT -= dt) <= 0) {
      this.slowT = 1;
      const poor = this.fund < 0;
      if (poor && !this.poor) this.desk.say('The town is in debt, and people are worried', true);
      this.poor = poor;
      P.serve(poor);
      for (const [b, want] of P.target) if (b.people.length) b.happy += clamp(want - b.happy, -1.2, 1.2);
      this.goals();
    }
    if ((this.arriveT -= dt) <= 0) {
      this.arriveT = rand(4, 8);
      const open = P.list.filter((b) => SPEC[b.kind].beds && b.linked && b.people.length + b.due < SPEC[b.kind].beds! && (P.target.get(b) ?? 0) >= 40);
      if (open.length && (P.people < 8 || P.happy > 42) && this.folk.carsOut < 4) {
        const home = pick(open), n = Math.min(SPEC[home.kind].beds! - home.people.length - home.due, 1 + Math.floor(Math.random() * 4)), who = Array.from({ length: n }, someone);
        if (this.folk.drive(who, home)) home.due += n;
      }
    }
    if ((this.leaveT -= dt) <= 0) {
      this.leaveT = 9;
      const sad = P.list.filter((b) => b.people.length && b.happy < 28);
      if (sad.length) {
        const h = pick(sad), who = h.people.splice(0, 1 + Math.floor(Math.random() * 3)), why = !h.linked ? 'no road home' : !h.has.food ? 'not enough food' : !h.has.water ? 'no water' : 'nothing for them here';
        for (const p of who) this.folk.leave(p, h);
        this.desk.say(`${who[0].name} left town: ${why}`, true);
      }
    }
    if ((this.saveT -= dt) <= 0) {
      this.saveT = 8;
      this.save();
    }
  }
  private goals() {
    const g = GOALS[this.goal];
    if (!g || g.done(this) < 1) return;
    this.goal++;
    this.fund += g.coins;
    this.fort.sfx.pay();
    this.fort.hud.showBanner('WELL DONE, MAYOR', `The town chest gains ${g.coins} coins`, 2.4);
    if (g.story) setTimeout(() => this.fort.hud.showStory(...g.story!), 2600);
    this.save();
  }

  /** new buildings rise out of the ground; homes with a problem say so */
  private grow(dt: number) {
    const smoke = (this.smokeT -= dt) <= 0;
    if (smoke) this.smokeT = 0.35;
    const lit: Building[] = [];
    for (const v of this.views.values()) {
      if (v.t < 1) {
        v.t = Math.min(1, v.t + dt / 0.8);
        v.g.scale.set(1, v.t < 1 ? Math.max(0.03, easeOutBack(v.t)) : 1, 1);
      }
      const b = v.b, S = SPEC[b.kind];
      if (b.people.length) lit.push(b);
      let text = '';
      if (!b.linked) text = 'NO ROAD';
      else if (S.beds && b.people.length) {
        const n = (Object.keys(NEEDS) as Need[]).find((k) => !b.has[k] && NEEDS[k].worth > 20);
        if (n) text = NEEDS[n].short;
      }
      if (text && !v.tag) v.tag = new Tag(this.scene);
      if (v.tag) {
        const w = clamp(this.dist * 0.042, 1.6, 6);
        v.tag.sprite.visible = !!text && this.running && this.dist < 190;
        v.tag.sprite.scale.set(w, w * 0.375, 1);
        v.tag.sprite.position.copy(v.g.position).setY(b.kind === 'hall' ? 13 : 5.4);
        if (text) v.tag.draw(text, null, '#ffb08a');
      }
    }
    // somebody is cooking
    if (smoke && lit.length && this.dist < 130) {
      const v = this.views.get(pick(lit))!, p = V(v.b.kind === 'house' ? 1.6 : 1.3, -0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), v.g.rotation.y).add(v.g.position);
      this.vfx.smoke(p.setY(5.1), 1, 0.9, 0.75, 2.4);
    }
  }

  private light() {
    const h = this.hour, day = clamp(Math.min((h - 5.2) / 2, (20.6 - h) / 2), 0, 1), k = day * day * (3 - 2 * day), low = k * (1 - Math.min(1, Math.abs(Math.min(h - 7, 19 - h)) / 2.5)) * (h < 9 || h > 16.5 ? 1 : 0);
    this.sun.intensity = lerp(0.55, 2.5, k);
    this.sun.color.setRGB(1, 0.93, 0.82).lerp(new THREE.Color(1, 0.62, 0.36), low * 0.6).lerp(new THREE.Color(0.5, 0.62, 1), 1 - k);
    this.sky.intensity = lerp(0.62, 1.5, k);
    this.sky.color.setRGB(0.92, 0.96, 1).lerp(new THREE.Color(0.35, 0.45, 0.8), 1 - k);
    const sky = this.scene.background as THREE.Color;
    sky.setRGB(0.4, 0.62, 0.72).lerp(new THREE.Color(0.02, 0.035, 0.08), 1 - k);
    (this.scene.fog as THREE.Fog).color.copy(sky);
    glass.emissiveIntensity = (1 - k) * 1.5;
    lampGlass.emissiveIntensity = (1 - k) * 2.6;
    this.land.night(1 - k);
    // the sun goes over from east to west
    const a = lerp(-0.7, 0.7, clamp((h - 6) / 14, 0, 1)), r = this.shadowR;
    this.sun.target.position.copy(this.look);
    this.sun.position.set(this.look.x - Math.sin(a) * r * 1.6, r * 1.7, this.look.z + r * 0.9);
  }

  private view(dt: number) {
    const k = this.keys, sp = this.dist * 0.75 * dt, x = +(k.has('KeyD') || k.has('ArrowRight')) - +(k.has('KeyA') || k.has('ArrowLeft')), y = +(k.has('KeyS') || k.has('ArrowDown')) - +(k.has('KeyW') || k.has('ArrowUp'));
    if (x || y) {
      this.follow = null;
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.want.x += (x * c + y * s) * sp;
      this.want.z += (y * c - x * s) * sp;
      this.hold();
    }
    if (this.follow) {
      if (this.folk.agents.includes(this.follow)) this.want.copy(this.follow.st === 'in' ? doorOf(this.plan, this.follow.home) : this.follow.pos);
      else this.select(null);
    }
    this.look.x = damp(this.look.x, this.want.x, 10, dt);
    this.look.z = damp(this.look.z, this.want.z, 10, dt);
    this.dist = damp(this.dist, this.wantDist, 9, dt);
    this.yaw = damp(this.yaw, this.wantYaw, 9, dt);
    const D = this.dist, pitch = lerp(0.6, 1.0, clamp((D - 20) / 150, 0, 1)), flat = Math.cos(pitch) * D, C = this.camera;
    C.position.set(this.look.x + Math.sin(this.yaw) * flat, Math.sin(pitch) * D + 1, this.look.z + Math.cos(this.yaw) * flat);
    C.lookAt(this.look.x, 1, this.look.z);
    C.near = Math.max(1, D * 0.12);
    C.far = D + 420;
    C.updateProjectionMatrix();
    const f = this.scene.fog as THREE.Fog;
    f.near = D + 70;
    f.far = D + 330;
    for (const o of [this.land, this.folk, this.outside]) o.shade(D < 150);
    const r = clamp(D * 0.72, 26, 120);
    if (Math.abs(r - this.shadowR) > this.shadowR * 0.08) {
      this.shadowR = r;
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 1;
      c.far = r * 5;
      c.updateProjectionMatrix();
    }
  }

  private panels(dt: number) {
    this.desk.tick(dt);
    this.fort.hud.tick(dt);
    if ((this.hudT -= dt) > 0) return;
    this.hudT = 0.25;
    const P = this.plan, g = GOALS[this.goal];
    this.fort.hud.setCoins(Math.max(0, this.fund));
    if (g) this.fort.hud.setQuest(this.goal + 1, g.text, clamp(g.done(this), 0, 1));
    else this.fort.hud.setQuest(GOALS.length, 'The town is yours. Keep it growing', null);
    const food = P.list.reduce((a, b) => a + (b.kind === 'garden' && b.linked ? SPEC.garden.serves! : b.kind === 'hall' ? 12 : 0), 0);
    this.desk.figures({ people: P.people, beds: P.beds, happy: P.happy, food, fed: P.people, perDay: P.taxes - P.upkeep, day: Math.floor(this.clock) + 1, hour: this.hour });
    this.desk.funds(this.fund);
    if (this.picked || this.follow) this.card();
  }

  render() {
    const b = this.batch;
    b.look(this.camera);
    this.folk.draw((p, r) => b.sees(p, r));
    this.outside.draw((p, r) => b.sees(p, r));
    b.update(this.camera);
    this.fort.renderer.toneMappingExposure = 1.05;
    this.fort.renderer.render(this.scene, this.camera);
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** little pictures of the buildings for the build bar, taken from the models themselves */
  private portraits() {
    const r = this.fort.renderer, N = 144, s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 1, 60), sun = new THREE.DirectionalLight(0xfff1d6, 3);
    this.pics ??= new THREE.WebGLRenderTarget(N, N, { samples: 4 });
    sun.position.set(-4, 9, 7);
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a8a70, 2), sun);
    const px = new Uint8Array(N * N * 4), cv = document.createElement('canvas'), c = cv.getContext('2d')!, clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    cv.width = cv.height = N;
    const e0 = glass.emissiveIntensity;
    glass.emissiveIntensity = 0;
    for (const kind of ['cottage', 'house', 'well', 'garden', 'market', 'park'] as const) {
      const g = model(kind, 0), d = kind === 'well' ? 11 : kind === 'cottage' || kind === 'house' ? 16 : 15;
      s.add(g);
      cam.position.set(d * 0.52, d * 0.6, d * 0.72);
      cam.lookAt(0, kind === 'cottage' || kind === 'house' ? 1.7 : 0.8, 0);
      r.setRenderTarget(this.pics);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(s, cam);
      r.readRenderTargetPixels(this.pics, 0, 0, N, N, px);
      const im = c.createImageData(N, N);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const a = ((N - 1 - y) * N + x) * 4, b = (y * N + x) * 4;
          for (let i = 0; i < 3; i++) im.data[b + i] = Math.pow(px[a + i] / 255, 1 / 2.2) * 255;
          im.data[b + 3] = px[a + 3];
        }
      c.putImageData(im, 0, 0);
      this.desk.picture(kind, cv.toDataURL());
      s.remove(g);
    }
    glass.emissiveIntensity = e0;
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
  }

  /* ---------------------------------------------------------------- saving */

  save() {
    if (!this.running) return;
    const roads: number[] = [];
    this.plan.road.forEach((r, k) => r && roads.push(k));
    const b = this.plan.list.map((o) => [o.kind, o.k, o.seed, Math.round(o.happy), o.people.map((p) => [Math.max(0, PEOPLE.indexOf(p.name)), p.look])]);
    try {
      localStorage.setItem(SAVE, JSON.stringify({ v: 1, t: Date.now(), fund: Math.round(this.fund * 10) / 10, clock: Math.round(this.clock * 1e4) / 1e4, goal: this.goal, pop: this.plan.people, roads, b }));
    } catch {
      /* no storage */
    }
  }
  private load() {
    type Saved = { fund?: number; clock?: number; goal?: number; roads?: number[]; b?: [Kind, number, number, number, [number, number][]][] };
    let s: Saved | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s?.b?.some((o) => o[0] === 'hall')) return false;
    this.fund = Number(s.fund) || 0;
    this.clock = Number(s.clock) || MORNING / 24;
    this.goal = clamp(Number(s.goal) || 0, 0, GOALS.length);
    for (const k of s.roads ?? []) if (k >= 0 && k < W * H) this.plan.road[k] = 1;
    for (const [kind, k, seed, happy, who] of s.b) {
      if (!SPEC[kind] || !this.plan.canBuild(kind, k)) continue;
      const b = this.plan.add(kind, k, seed);
      b.happy = happy;
      b.people = who.map(([n, look]) => ({ name: PEOPLE[n % PEOPLE.length], look }));
      this.raise(b, true);
    }
    this.plan.relink();
    for (const b of this.plan.list) for (const p of b.people) this.folk.live(p, b);
    return true;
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
