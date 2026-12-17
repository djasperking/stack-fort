import * as THREE from 'three';
import { World, type Section } from './world';
import { Horde, ZKind, type Zed } from './horde';
import { Input } from './input';
import { Sfx } from './audio';
import { Hud } from './hud';
import { Stack, itemMesh, pileLayout, coinLayout, type Kind } from './items';
import { buildPress, buildFurnace, buildThrower, buildPad, buildWarnSign, buildGoalArrow } from './models';
import { buildWorker, animateRig, HELPER, type Rig } from './characters';
import { canvasTex, roundRect, clamp, damp, dampAngle, easeOutBack, rand, mat, rbox } from './util';

const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
const tmp = new THREE.Vector3();
/** test runs (?debug) keep their own save so they never touch the real one */
const SAVE = location.search.includes('debug') ? 'sf.save.debug' : 'sf.save';

/* ================================================================== pieces */

interface Flyer {
  m: THREE.Object3D;
  from: THREE.Vector3;
  to: () => THREE.Vector3;
  t: number;
  dur: number;
  h: number;
  spin: number;
  done: () => void;
}

interface Shot {
  m: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  h: number;
  k: Kind;
  target: Zed;
}

interface Bit {
  m: THREE.Mesh;
  v: THREE.Vector3;
  life: number;
  max: number;
  g: number;
  s: number;
}

const near = (p: THREE.Vector3, c: THREE.Vector3, half = 0.95) => Math.abs(p.x - c.x) < half && Math.abs(p.z - c.z) < half;

/** A conveyor belt that carries items along a path to a catapult. */
class Belt {
  group = new THREE.Group();
  items: { k: Kind; m: THREE.Mesh; s: number }[] = [];
  lens: number[] = [];
  total = 0;
  active = false;
  speed = 2.6;
  constructor(public pts: THREE.Vector3[], public target: Thrower, tex: THREE.Texture) {
    const belt = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const rail = mat(0x5bbcf0, 0.4);
    const frame = mat(0x3a414c, 0.7);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = a.distanceTo(b);
      this.lens.push(len);
      this.total += len;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const seg = new THREE.Group();
      seg.position.set(mid.x, 0, mid.z);
      seg.rotation.y = yaw;
      this.group.add(seg);
      const base = new THREE.Mesh(rbox(0.74, 0.16, len + 0.74, 0.05), frame);
      base.position.y = 0.08;
      base.receiveShadow = true;
      seg.add(base);
      const g = new THREE.PlaneGeometry(0.58, len + 0.6);
      const uv = g.getAttribute('uv');
      for (let j = 0; j < uv.count; j++) uv.setY(j, uv.getY(j) * (len + 0.6) * 1.4);
      const top = new THREE.Mesh(g, belt);
      top.rotation.x = -Math.PI / 2;
      top.rotation.z = Math.PI;
      top.position.y = 0.165;
      top.receiveShadow = true;
      seg.add(top);
      for (const s of [-1, 1]) {
        const r = new THREE.Mesh(rbox(0.08, 0.1, len + 0.7, 0.03), rail);
        r.position.set(s * 0.34, 0.21, 0);
        seg.add(r);
      }
    }
    this.group.visible = false;
  }

  pointAt(s: number, out: THREE.Vector3) {
    let d = s;
    for (let i = 0; i < this.lens.length; i++) {
      if (d <= this.lens[i] || i === this.lens.length - 1) {
        return out.lerpVectors(this.pts[i], this.pts[i + 1], clamp(d / this.lens[i], 0, 1));
      }
      d -= this.lens[i];
    }
    return out.copy(this.pts[this.pts.length - 1]);
  }

  canAccept() {
    return this.active && this.items.length < 60 && (this.items.length === 0 || this.items[this.items.length - 1].s > 0.52);
  }

  push(k: Kind, m: THREE.Mesh) {
    this.items.push({ k, m, s: 0 });
  }

  update(dt: number, game: Game) {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const max = i === 0 ? this.total : this.items[i - 1].s - 0.5;
      it.s = Math.min(Math.max(it.s, Math.min(it.s + this.speed * dt, max)), this.total);
      this.pointAt(it.s, it.m.position);
      it.m.position.y = 0.3;
      const a = this.pointAt(Math.min(this.total, it.s + 0.05), tmp);
      it.m.rotation.set(0, Math.atan2(a.x - it.m.position.x, a.z - it.m.position.z) + Math.PI / 2, 0);
    }
    const first = this.items[0];
    if (first && first.s >= this.total - 1e-3 && this.target.pile.room > 0) {
      this.items.shift();
      game.hop(first.m, this.target.pile, first.k, 0.25, 0.8);
    }
  }
}

/** Catapult on the fence line: takes bricks from its pad and lobs them into the horde. */
class Thrower {
  model = buildThrower();
  pad = buildPad('in');
  pile: Stack;
  active = false;
  cool = 0;
  swing = 0;
  aim = Math.PI;
  rate = 0.55;
  constructor(public id: string, public pos: THREE.Vector3, public padPos: THREE.Vector3, scene: THREE.Scene) {
    this.model.group.position.copy(pos);
    this.pad.position.copy(padPos);
    this.pile = new Stack(this.pad, 48, pileLayout);
    scene.add(this.model.group, this.pad);
    this.model.group.visible = this.pad.visible = false;
  }

  update(dt: number, game: Game) {
    this.cool -= dt;
    this.swing = Math.max(0, this.swing - dt * 2.2);
    // the arm whips over, then settles back
    const s = this.swing;
    this.model.arm.rotation.x = s > 0.7 ? 0.22 - (1 - (s - 0.7) / 0.3) * 2.3 : 0.22 - (s / 0.7) * 2.08;
    this.model.group.rotation.y = dampAngle(this.model.group.rotation.y, this.aim, 6, dt);
    if (this.cool > 0 || this.pile.count === 0) return;
    const t = game.horde.pickTarget(this.pos.x, this.pos.z, 30);
    if (!t) return;
    const e = this.pile.pop();
    if (!e) return;
    this.aim = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
    this.swing = 1;
    this.cool = this.rate;
    game.launch(e.k, e.m, this, t);
  }
}

/** Machine that makes bricks: onto its belts first, onto its pile when the belts are full. */
class Press {
  model = buildPress();
  pad = buildPad('out');
  pile: Stack;
  belts: Belt[] = [];
  warn = buildWarnSign();
  t = 0;
  interval = 0.8;
  rr = 0;
  made = 0;
  constructor(public pos: THREE.Vector3, public padPos: THREE.Vector3, scene: THREE.Scene) {
    this.model.group.position.copy(pos);
    this.pad.position.copy(padPos);
    this.pile = new Stack(this.pad, 64, pileLayout);
    this.warn.visible = false;
    scene.add(this.model.group, this.pad, this.warn);
  }

  update(dt: number, game: Game) {
    this.t += dt;
    const k = this.t / this.interval;
    this.model.piston.position.y = 1.75 - Math.max(0, Math.sin(Math.min(1, k) * Math.PI)) * 0.35;
    const full = this.pile.room === 0 && !this.belts.some((b) => b.canAccept());
    this.warn.visible = full;
    if (full) {
      this.warn.position.set(this.padPos.x, 0.19 + Math.ceil(this.pile.count / 4) * 0.25 + 0.9 + Math.sin(game.time * 5) * 0.12, this.padPos.z);
    }
    (this.model.lamp.material as THREE.MeshStandardMaterial).emissive.setHex(full ? 0xff2a1a : 0x1aff5a);
    if (this.t < this.interval) return;
    if (full) {
      this.t = this.interval;
      return;
    }
    this.t = 0;
    const m = itemMesh('brick');
    // every third brick lands on the pile so there is always some to carry
    this.made++;
    const toPile = this.made % 3 === 0 && this.pile.room > 0;
    // belts first, taking turns
    for (let i = 0; i < (toPile ? 0 : this.belts.length); i++) {
      const b = this.belts[(this.rr + i) % this.belts.length];
      if (b.canAccept()) {
        this.rr = (this.rr + i + 1) % this.belts.length;
        game.scene.add(m);
        b.push('brick', m);
        b.pointAt(0, m.position);
        m.position.y = 0.3;
        return;
      }
    }
    game.scene.add(m);
    m.position.set(this.pos.x + 1.1, 0.9, this.pos.z);
    game.hop(m, this.pile, 'brick', 0.3, 1.2);
    game.fx.emit(V(this.pos.x, this.pos.z, 2.6), 0xd9c7a8, 2, 1.2, 0.8, 1.4, 2, 2.5);
  }
}

/** Kiln: red bricks in, fire bricks out. */
class Furnace {
  model = buildFurnace();
  inPad = buildPad('in');
  outPad = buildPad('fire');
  input: Stack;
  output: Stack;
  belts: Belt[] = [];
  active = false;
  t = 0;
  interval = 0.5;
  rr = 0;
  constructor(public pos: THREE.Vector3, public inPos: THREE.Vector3, public outPos: THREE.Vector3, scene: THREE.Scene) {
    this.model.group.position.copy(pos);
    this.model.group.rotation.y = 0;
    this.inPad.position.copy(inPos);
    this.outPad.position.copy(outPos);
    this.input = new Stack(this.inPad, 48, pileLayout);
    this.output = new Stack(this.outPad, 64, pileLayout);
    scene.add(this.model.group, this.inPad, this.outPad);
    this.model.group.visible = this.inPad.visible = this.outPad.visible = false;
  }

  update(dt: number, game: Game) {
    this.model.light.intensity = 5 + Math.sin(game.time * 9) * 1.2 + (this.input.count ? 3 : 0);
    if (Math.random() < dt * 3) game.fx.emit(V(this.pos.x + 0.45, this.pos.z - 0.3, 3.5), 0x8a8a8a, 1, 0.6, 1.6, 2.2, 1.5, 1.5);
    this.t += dt;
    if (this.t < this.interval || this.input.count === 0) return;
    const e = this.input.pop();
    if (!e) return;
    this.t = 0;
    e.m.removeFromParent();
    game.stats.baked++;
    const m = itemMesh('fire');
    for (let i = 0; i < this.belts.length; i++) {
      const b = this.belts[(this.rr + i) % this.belts.length];
      if (b.canAccept()) {
        this.rr = (this.rr + i + 1) % this.belts.length;
        game.scene.add(m);
        b.push('fire', m);
        b.pointAt(0, m.position);
        return;
      }
    }
    if (this.output.room > 0) {
      game.scene.add(m);
      m.position.set(this.pos.x + 1, 1, this.pos.z);
      game.hop(m, this.output, 'fire', 0.3, 1.2);
    } else {
      this.input.addNow('brick', e.m);
      game.stats.baked--;
    }
  }
}

/** Where the coins from killed zombies land, inside the fence. */
class CoinPad {
  pad = buildPad('coin');
  value = 0;
  stack: Stack;
  active = false;
  constructor(public pos: THREE.Vector3, scene: THREE.Scene) {
    this.pad.position.copy(pos);
    this.stack = new Stack(this.pad, 81, coinLayout);
    scene.add(this.pad);
    this.pad.visible = false;
  }
  add(v: number, m: THREE.Mesh) {
    this.value += v;
    if (this.stack.count < 81) this.stack.addNow('coin', m);
    else m.removeFromParent();
  }
}

/** Price tile on the ground: stand on it to pay. */
class BuyPad {
  group = new THREE.Group();
  paid = 0;
  private tex: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private shownLeft = -1;
  private fill: THREE.Mesh;
  done = false;
  constructor(public id: string, public title: string, public cost: number, public pos: THREE.Vector3, scene: THREE.Scene) {
    this.tex = canvasTex(256, 256, () => undefined);
    this.canvas = this.tex.image as HTMLCanvasElement;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.04;
    plane.renderOrder = 3;
    this.fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.62),
      new THREE.MeshBasicMaterial({ color: 0x59d36b, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.y = 0.03;
    this.fill.renderOrder = 2;
    this.group.add(this.fill, plane);
    this.group.position.copy(pos);
    this.group.visible = false;
    scene.add(this.group);
    this.draw();
  }

  get left() {
    return Math.max(0, this.cost - this.paid);
  }

  draw() {
    const left = this.left;
    if (left === this.shownLeft) return;
    this.shownLeft = left;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, 256, 256);
    c.fillStyle = 'rgba(52, 38, 22, 0.55)';
    roundRect(c, 14, 14, 228, 228, 26);
    c.fill();
    c.strokeStyle = '#fff';
    c.lineWidth = 12;
    c.lineCap = 'round';
    for (const [x, y, dx, dy] of [[22, 22, 1, 1], [234, 22, -1, 1], [22, 234, 1, -1], [234, 234, -1, -1]]) {
      c.beginPath();
      c.moveTo(x, y + dy * 46);
      c.lineTo(x, y);
      c.lineTo(x + dx * 46, y);
      c.stroke();
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.font = '800 30px system-ui, sans-serif';
    c.fillText(this.title, 128, 72);
    // coin + price
    c.font = '900 64px system-ui, sans-serif';
    const txt = String(left);
    const w = c.measureText(txt).width;
    const cx = 128 - (w + 48) / 2 + 20;
    c.fillStyle = '#ffd34a';
    c.beginPath();
    c.arc(cx, 150, 21, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#c98a12';
    c.font = '900 26px system-ui, sans-serif';
    c.fillText('$', cx, 152);
    c.fillStyle = '#fff';
    c.font = '900 64px system-ui, sans-serif';
    c.textAlign = 'left';
    c.fillText(txt, cx + 30, 154);
    this.tex.needsUpdate = true;
    const p = this.paid / this.cost;
    this.fill.scale.set(1, Math.max(0.001, p), 1);
    this.fill.position.z = (1 - p) * 0.81;
  }
}

interface Helper {
  rig: Rig;
  pos: THREE.Vector3;
  home: THREE.Vector3;
  yaw: number;
  walk: number;
  carry: Stack;
  active: boolean;
  goal: 'get' | 'give';
  dest: { st: Stack; at: THREE.Vector3 } | null;
  tick: number;
}

/* ================================================================== quests */

interface Quest {
  id: string;
  text: string;
  /** buy quests: price tile */
  title?: string;
  cost?: number;
  at?: THREE.Vector3;
  pad?: BuyPad;
  target?: () => THREE.Vector3;
  done?: () => boolean;
  unlock?: (instant: boolean) => void;
  start?: () => void;
}

/* ================================================================== game */

export class Game {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.5, 220);
  renderer: THREE.WebGLRenderer;
  world: World;
  horde: Horde;
  input: Input;
  sfx = new Sfx();
  hud = new Hud();
  fx: Fx;
  time = 0;
  running = false;

  rig: Rig = buildWorker();
  pos = V(0, 0);
  vel = new THREE.Vector3();
  yaw = Math.PI;
  carry: Stack;
  sway = 0;
  walk = 0;
  invuln = 0;

  wallet = 0;
  stats = { delivered: 0, collected: 0, baked: 0, kills: 0 };
  private fenceRefreshT = 0;
  helpers: Helper[];
  helperSpeed = 3.8;
  repair: BuyPad;

  press: Press;
  furnace: Furnace;
  throwers: Thrower[];
  belts: Belt[];
  coinPads: CoinPad[];
  quests: Quest[];
  qi = 0;
  doneIds = new Set<string>();
  bought = 0;

  private flyers: Flyer[] = [];
  private shots: Shot[] = [];
  private pops: { o: THREE.Object3D; t: number }[] = [];
  private xferT = 0;
  private pendingBuys: { bp: BuyPad; t: number }[] = [];
  private spawnAcc = 0;
  surgeQueue = 0;
  private surgeT = 0;
  private bossStarted = false;
  private saveT = 0;
  private marker = buildGoalArrow();
  private light: THREE.DirectionalLight;
  private beltTex: THREE.Texture;
  private camTarget = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.renderer = r;

    const s = this.scene;
    s.background = new THREE.Color(0x8fd0f2);
    s.fog = new THREE.Fog(0x8fd0f2, 55, 120);
    s.add(new THREE.HemisphereLight(0xe8f6ff, 0x8a7a55, 1.55));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
    sun.position.set(-9, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -26;
    sun.shadow.camera.right = sun.shadow.camera.top = 26;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 70;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    s.add(sun, sun.target);
    this.light = sun;

    this.world = new World(s);
    this.horde = new Horde(s);
    this.fx = new Fx(s);
    this.input = new Input(canvas, document.getElementById('joy')!, document.getElementById('knob')!);

    s.add(this.rig.root);
    this.rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    this.carry = new Stack(this.rig.carry, 12, (i, out) => out.set(this.sway * i * i * 0.0035, i * 0.25 + 0.12, -Math.abs(this.sway) * i * i * 0.002));

    this.beltTex = canvasTex(64, 64, (c) => {
      c.fillStyle = '#2b3038';
      c.fillRect(0, 0, 64, 64);
      c.fillStyle = '#3f4652';
      c.fillRect(0, 0, 64, 20);
      c.fillStyle = '#5bbcf0';
      c.fillRect(28, 26, 8, 8);
    });
    this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping;

    // stations (built hidden; quests reveal them)
    this.press = new Press(V(-6.2, 2.2), V(-3.55, 2.2), s);
    const t1 = new Thrower('t1', V(-4.5, -10.5), V(-4.5, -8.3), s);
    const t2 = new Thrower('t2', V(4.5, -10.5), V(4.5, -8.3), s);
    const t3 = new Thrower('t3', V(13.5, -10.5), V(13.5, -8.3), s);
    const t4 = new Thrower('t4', V(20.2, -10.5), V(20.2, -8.3), s);
    this.throwers = [t1, t2, t3, t4];
    this.furnace = new Furnace(V(19.4, 2.6), V(16.75, 2.6), V(22.2, 2.6), s);
    const b1 = new Belt([V(-6.2, 1.0), V(-6.2, -8.3), V(-5.45, -8.3)], t1, this.beltTex);
    const b2 = new Belt([V(-5.35, 1.0), V(-5.35, -1.6), V(4.5, -1.6), V(4.5, -7.35)], t2, this.beltTex);
    const b3 = new Belt([V(19.0, 1.3), V(19.0, -2.0), V(13.5, -2.0), V(13.5, -7.35)], t3, this.beltTex);
    const b4 = new Belt([V(20.2, 1.3), V(20.2, -7.35)], t4, this.beltTex);
    this.belts = [b1, b2, b3, b4];
    for (const b of this.belts) s.add(b.group);
    this.coinPads = [new CoinPad(V(0, -9.4), s), new CoinPad(V(17, -9.4), s)];
    this.repair = new BuyPad('repair', 'REPAIR', 15, V(0, -5.6), s);

    this.marker.arrow.renderOrder = 5;
    s.add(this.marker.arrow, this.marker.ring);

    this.helpers = [V(-1.5, 3.4), V(12.2, 3.4)].map((home) => {
      const rig = buildWorker(HELPER);
      rig.root.visible = false;
      s.add(rig.root);
      const h: Helper = { rig, pos: home.clone(), home, yaw: Math.PI, walk: 0, carry: null!, active: false, goal: 'get', dest: null, tick: 0 };
      h.carry = new Stack(rig.carry, 8, (i, out) => out.set(0, i * 0.25 + 0.12, 0));
      return h;
    });
    this.quests = this.makeQuests();
    this.reveal(t1, true);
    this.coinPads[0].active = true;
    this.coinPads[0].pad.visible = true;
    // a starter pile so there is something to carry straight away
    for (let i = 0; i < 8; i++) this.press.pile.addNow('brick');
    for (let i = 0; i < 70; i++) this.horde.spawn(ZKind.Walker, false, true);

    this.load();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.debug();
  }

  /* ---------------------------------------------------------------- quests */

  private makeQuests(): Quest[] {
    const [t1, t2, t3, t4] = this.throwers;
    const [b1, b2, b3, b4] = this.belts;
    const reveal = (o: Thrower | Belt | Furnace) => (instant: boolean) => this.reveal(o, instant);
    return [
      { id: 'pick', text: 'Pick up bricks from the press', target: () => this.press.padPos, done: () => this.carry.count > 0 || this.stats.delivered > 0 },
      { id: 'load', text: 'Load the catapult with bricks', target: () => t1.padPos, done: () => this.stats.delivered > 0 },
      { id: 'cash', text: 'Collect the coins from the horde', target: () => this.coinPads[0].pos, done: () => this.stats.collected > 0 },
      { id: 'b1', title: 'CONVEYOR', cost: 20, at: V(-3.4, -4.2), text: 'Buy a conveyor to feed the catapult', unlock: reveal(b1) },
      { id: 't2', title: 'CATAPULT', cost: 40, at: t2.padPos, text: 'Build a second catapult', unlock: reveal(t2) },
      { id: 'b2', title: 'CONVEYOR', cost: 60, at: V(1.5, 0.4), text: 'Conveyor to the new catapult', unlock: reveal(b2) },
      { id: 'helper', title: 'HIRE HELPER', cost: 70, at: V(-1.5, 4.0), text: 'Hire a helper to carry bricks', unlock: (i) => this.hire(0, i) },
      {
        id: 'arms', title: 'STRONG ARMS', cost: 60, at: V(4.5, 3.4), text: 'Carry twice as many bricks',
        unlock: () => (this.carry.cap = 24),
      },
      {
        id: 'wood1', title: 'THICK LOGS', cost: 80, at: V(-2.2, -6.4), text: 'Stronger wood: thicker fence logs',
        unlock: (i) => this.upgradeWood(1, i),
      },
      {
        id: 'press', title: 'FAST PRESS', cost: 90, at: V(-3.5, 4.5), text: 'Make the press work faster',
        unlock: () => (this.press.interval = 0.42),
      },
      {
        id: 'expand', title: 'NEW YARD', cost: 150, at: V(7.3, 1.5), text: 'Expand the fort',
        unlock: (instant) => {
          this.world.expand();
          this.horde.maxX = 24.6;
          this.coinPads[1].active = true;
          this.coinPads[1].pad.visible = true;
          if (!instant) {
            this.hud.showBanner('NEW YARD!', 'The fort just got bigger');
            for (let i = 0; i < 40; i++) this.fx.emit(V(rand(10, 24), rand(-33, 9)), 0xb5bcc6, 3, 3, 0.8, 2.5, 4, 5);
            for (let i = 0; i < 40; i++) this.horde.spawn();
          }
        },
      },
      { id: 'furnace', title: 'FURNACE', cost: 80, at: V(16.75, 2.6), text: 'Build a furnace for fire bricks', unlock: reveal(this.furnace) },
      { id: 'bake', text: 'Carry bricks into the furnace', target: () => this.furnace.inPos, done: () => this.stats.baked > 0 },
      { id: 't3', title: 'CATAPULT', cost: 100, at: t3.padPos, text: 'Build a catapult in the new yard', unlock: reveal(t3) },
      { id: 'helper2', title: 'HIRE HELPER', cost: 140, at: V(12.2, 3.8), text: 'Hire a second helper', unlock: (i) => this.hire(1, i) },
      { id: 'b3', title: 'FIRE BELT', cost: 90, at: V(16.3, -4.6), text: 'Conveyor from the furnace', unlock: reveal(b3) },
      {
        id: 'wood2', title: 'IRON BANDS', cost: 180, at: V(-2.2, -6.4), text: 'Strongest wood: iron-banded fence',
        unlock: (i) => this.upgradeWood(2, i),
      },
      { id: 't4', title: 'CATAPULT', cost: 130, at: t4.padPos, text: 'Build a fourth catapult', unlock: reveal(t4) },
      { id: 'b4', title: 'FIRE BELT', cost: 130, at: V(22.6, -4.6), text: 'Second fire conveyor', unlock: reveal(b4) },
      {
        id: 'helperUp', title: 'FAST HELPERS', cost: 160, at: V(-1.5, 4.0), text: 'Upgrade helpers: faster, carry more',
        unlock: (i) => {
          this.helperSpeed = 5.6;
          for (const h of this.helpers) h.carry.cap = 16;
          if (!i) this.hud.showBanner('HELPERS UPGRADED', 'Faster legs, bigger loads');
        },
      },
      {
        id: 'boss', text: 'Hold off the Big Horde!', target: () => V(8, -16),
        start: () => this.startBoss(),
        done: () => this.bossStarted && this.surgeQueue === 0 && !this.horde.list.some((z) => z.surge && !z.dying),
      },
      {
        id: 'end', text: 'The fort holds! Keep the horde back',
        start: () => {
          this.hud.showBanner('FORT SECURED!', 'You beat the Big Horde. More waves are coming', 4);
          this.sfx.build();
          for (let i = 0; i < 6; i++) this.fx.emit(this.pos.clone().setY(1.5), [0xffd34a, 0x5bbcf0, 0xff7417][i % 3], 20, 6, 1.2, 1.3, -10, 8);
        },
      },
    ];
  }

  private get quest() {
    return this.quests[this.qi];
  }

  /** Price tiles: the current goal and the next one are on the ground. */
  private refreshPads() {
    let shown = 0;
    for (let i = 0; i < this.quests.length; i++) {
      const q = this.quests[i];
      if (!q.cost) continue;
      if (!q.pad) q.pad = new BuyPad(q.id, q.title!, q.cost, q.at!, this.scene);
      const vis = !this.doneIds.has(q.id) && i >= this.qi && this.qi >= 3 && shown < 2 && !q.pad.done;
      if (vis && !q.pad.group.visible) this.popIn(q.pad.group);
      q.pad.group.visible = vis;
      if (vis) shown++;
      if (i >= this.qi && q.cost) {
        // only the next two tiles in order
      }
    }
  }

  private completeQuest(instant = false, q = this.quest) {
    if (this.doneIds.has(q.id)) return;
    this.doneIds.add(q.id);
    q.unlock?.(instant);
    if (q.cost) {
      this.bought++;
      q.pad ??= new BuyPad(q.id, q.title!, q.cost, q.at!, this.scene);
      q.pad.done = true;
      q.pad.group.visible = false;
    }
    const next = this.quests.findIndex((x) => !this.doneIds.has(x.id));
    this.qi = next < 0 ? this.quests.length - 1 : next;
    if (!instant) {
      this.sfx.build();
      this.save();
      this.quest.start?.();
    }
    this.refreshPads();
  }

  private reveal(o: Thrower | Belt | Furnace, instant: boolean) {
    const objs: THREE.Object3D[] =
      o instanceof Thrower ? [o.model.group, o.pad] : o instanceof Belt ? [o.group] : [o.model.group, o.inPad, o.outPad];
    o.active = true;
    for (const g of objs) {
      g.visible = true;
      if (!instant) this.popIn(g);
    }
    if (o instanceof Belt) {
      if (o.target === this.throwers[0] || o.target === this.throwers[1]) this.press.belts.push(o);
      else this.furnace.belts.push(o);
    }
    if (!instant) {
      const p = o instanceof Belt ? o.pts[1] : o instanceof Thrower ? o.pos : o.pos;
      this.fx.emit(V(p.x, p.z, 0.6), 0xffe37a, 26, 5, 0.9, 1.3, -12, 6);
    }
  }

  private popIn(o: THREE.Object3D) {
    o.scale.setScalar(0.01);
    this.pops.push({ o, t: 0 });
  }

  private startBoss() {
    if (this.bossStarted) return;
    this.bossStarted = true;
    this.hud.showBanner('THE BIG HORDE!', 'Keep every catapult loaded', 3.4);
    this.sfx.alarm();
    this.surgeQueue = 150;
    for (let i = 0; i < 18; i++) this.horde.spawn(ZKind.Brute, true);
    this.horde.spawn(ZKind.Giant, true);
  }

  /* ---------------------------------------------------------------- moving things */

  /** Animate an item from where it is into a stack slot. */
  hop(m: THREE.Mesh, into: Stack, k: Kind, dur: number, h: number, after?: () => void) {
    const e = into.reserve(k, m);
    const idx = () => into.items.indexOf(e);
    this.scene.attach(m);
    this.flyers.push({
      m,
      from: m.position.clone(),
      to: () => into.slotWorld(Math.max(0, idx()), tmp),
      t: 0,
      dur,
      h,
      spin: k === 'coin' ? 8 : 0,
      done: () => {
        into.land(e);
        after?.();
      },
    });
  }

  /** Fly something to a moving point and then call done (removes nothing by itself). */
  fly(m: THREE.Object3D, to: () => THREE.Vector3, dur: number, h: number, done: () => void, delay = 0) {
    this.scene.attach(m);
    this.flyers.push({ m, from: m.position.clone(), to, t: -delay, dur, h, spin: 10, done });
  }

  launch(k: Kind, m: THREE.Mesh, th: Thrower, t: Zed) {
    this.scene.attach(m);
    const from = th.pos.clone().add(new THREE.Vector3(-Math.sin(th.aim) * 0.6, 2.4, -Math.cos(th.aim) * 0.6));
    const dist = Math.hypot(t.x - th.pos.x, t.z - th.pos.z);
    const dur = 0.5 + dist * 0.022;
    // lead the target a little
    const lead = t.inside ? 0.4 : 1;
    const to = V(t.x + Math.sin(t.yaw) * t.speed * dur * lead * 0.6, t.z + Math.cos(t.yaw) * t.speed * dur * lead * 0.6, 0.2);
    to.z = Math.min(to.z, t.inside ? 9 : this.horde.fenceZ - 0.3);
    m.position.copy(from);
    const dmg = k === 'fire' ? 3 : 1;
    t.incoming += dmg;
    this.shots.push({ m, from, to, t: 0, dur, h: 2.2 + dist * 0.16, k, target: t });
    this.sfx.throw();
  }

  private impact(s: Shot) {
    s.target.incoming = Math.max(0, s.target.incoming - (s.k === 'fire' ? 3 : 1));
    const fire = s.k === 'fire';
    const dead = this.horde.hitAt(s.to.x, s.to.z, fire ? 1.9 : 0.75, fire ? 3 : 1);
    this.fx.emit(s.to, fire ? 0xff8a1a : 0xd9452e, fire ? 14 : 6, fire ? 5 : 3.5, 0.6, 1, -16, 4);
    this.fx.emit(s.to, 0xcbb38c, 4, 2, 0.5, 1.6, -4, 1.5);
    s.m.removeFromParent();
    this.sfx.thud();
    for (const z of dead) this.dropCoins(z);
  }

  private dropCoins(z: Zed) {
    this.stats.kills++;
    const value = z.kind === ZKind.Giant ? 60 : z.kind === ZKind.Brute ? 6 : 1;
    const pads = this.coinPads.filter((p) => p.active);
    const pad = pads.reduce((a, b) => (Math.abs(b.pos.x - z.x) < Math.abs(a.pos.x - z.x) ? b : a));
    const n = Math.min(value, z.kind === ZKind.Walker ? 2 : 5);
    const busy = this.flyers.length > 220;
    for (let i = 0; i < n; i++) {
      const v = Math.floor(value / n) + (i < value % n ? 1 : 0);
      if (busy) {
        pad.value += v;
        continue;
      }
      const m = itemMesh('coin');
      m.position.set(z.x + rand(-0.3, 0.3), 0.4, z.z + rand(-0.3, 0.3));
      this.scene.add(m);
      this.fly(m, () => pad.pos.clone().setY(0.6), 0.75 + rand(0, 0.25), 4.2, () => pad.add(v, m), 0.25 + i * 0.06);
    }
    if (Math.random() < 0.3) this.sfx.groan();
  }

  /* ---------------------------------------------------------------- player */

  private movePlayer(dt: number) {
    const mv = this.input.move;
    // camera-relative directions on the ground
    const off = this.camOffset();
    const fx = -off.x, fz = -off.z, fl = Math.hypot(fx, fz);
    const f = { x: fx / fl, z: fz / fl };
    const r = { x: -f.z, z: f.x };
    const speed = 6.4;
    const wx = (r.x * mv.x + f.x * mv.y) * speed, wz = (r.z * mv.x + f.z * mv.y) * speed;
    this.vel.x = damp(this.vel.x, wx, 16, dt);
    this.vel.z = damp(this.vel.z, wz, 16, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.collide();
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.3) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 14, dt);
    this.invuln = Math.max(0, this.invuln - dt);

    // animation
    const rig = this.rig;
    const amt = clamp(sp / speed, 0, 1);
    animateRig(rig, this, sp, speed, this.carry.count > 0, dt);
    rig.root.position.copy(this.pos);
    rig.root.rotation.y = this.yaw;
    rig.root.visible = this.invuln <= 0 || Math.floor(this.time * 14) % 2 === 0;
    // the tower of bricks bends a little as you run
    this.sway = damp(this.sway, -amt * 1.0 * Math.sign(Math.sin(this.walk * 0.5)) * 0.15 + (sp > 0.3 ? 0 : 0), 6, dt);
    const lean = damp(rig.carry.rotation.x, -amt * 0.08, 6, dt);
    rig.carry.rotation.x = lean;
    this.carry.relayout();
  }

  private yardMaxX() {
    return this.world.expanded ? 24.55 : 8.55;
  }

  private collide(p = this.pos) {
    p.x = clamp(p.x, -8.55, this.yardMaxX());
    p.z = clamp(p.z, -11.4, 5.45);
    const solids: [THREE.Vector3, number][] = [[this.press.pos, 1.45]];
    if (this.furnace.active) solids.push([this.furnace.pos, 1.5]);
    for (const t of this.throwers) if (t.active) solids.push([t.pos, 0.95]);
    for (const [c, r] of solids) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
      if (d < r && d > 1e-4) {
        p.x = c.x + (dx / d) * r;
        p.z = c.z + (dz / d) * r;
      }
    }
  }

  private hitPlayer(z: Zed) {
    if (this.invuln > 0) return;
    this.invuln = 1.4;
    this.sfx.ouch();
    this.hud.flash();
    const dx = this.pos.x - z.x, dz = this.pos.z - z.z, d = Math.hypot(dx, dz) || 1;
    this.vel.set((dx / d) * 14, 0, (dz / d) * 14);
    // you drop what you were carrying
    for (const e of this.carry.items) {
      this.scene.attach(e.m);
      const m = e.m;
      this.fly(m, () => V(m.position.x + rand(-2, 2), m.position.z + rand(-2, 2), 0.1), 0.5, 1.5, () => {
        this.fx.emit(m.position, 0xd9452e, 3, 2, 0.4);
        m.removeFromParent();
      });
    }
    this.carry.items.length = 0;
  }

  /* ---------------------------------------------------------------- helpers */

  private hire(i: number, instant: boolean) {
    const h = this.helpers[i];
    h.active = true;
    h.pos.copy(h.home);
    h.rig.root.visible = true;
    h.rig.root.position.copy(h.pos);
    if (!instant) {
      this.popIn(h.rig.root);
      this.hud.showBanner('HELPER HIRED!', 'They carry bricks to the catapults for you');
      this.fx.emit(h.pos.clone().setY(1), 0x2fb35a, 24, 4, 0.8, 1.2, -10, 5);
    }
  }

  private upgradeWood(level: number, instant: boolean) {
    this.world.fence.setLevel(level);
    if (!instant) {
      this.hud.showBanner(level === 1 ? 'THICK LOGS!' : 'IRON BANDS!', 'The fence can take a lot more punishment');
      for (const s of this.world.fence.sections) {
        if (this.world.fence.shown.has(s.tag)) this.fx.emit(V((s.x0 + s.x1) / 2, this.horde.fenceZ, 0.8), level === 1 ? 0xc27e45 : 0x5d646e, 8, 3, 0.8, 1.2, -10, 4);
      }
    }
  }

  /** Where a helper's load is most needed: the furnace when it runs low (red bricks only), else the emptiest catapult. */
  private neediest(kind: Kind | null) {
    const f = this.furnace;
    if (kind === 'brick' && f.active && f.input.count < 6) return { st: f.input, at: f.inPos };
    let best: Thrower | null = null;
    for (const t of this.throwers) if (t.active && t.pile.room > 0 && (!best || t.pile.count < best.pile.count)) best = t;
    return best ? { st: best.pile, at: best.padPos } : null;
  }

  /** Helpers fetch bricks from the press (or fire bricks from the furnace) and keep the catapults full. */
  private updateHelpers(dt: number) {
    for (const h of this.helpers) {
      if (!h.active) continue;
      // leave a few bricks on the pile for the player
      const src =
        this.press.pile.count > 3 ? { st: this.press.pile, at: this.press.padPos }
        : this.furnace.active && this.furnace.output.count > 0 ? { st: this.furnace.output, at: this.furnace.outPos }
        : null;
      let target: THREE.Vector3 = h.home;
      if (h.goal === 'get') {
        const mismatch = src && h.carry.count > 0 && src.st.top !== h.carry.top;
        if (h.carry.room === 0 || (h.carry.count > 0 && (!src || mismatch))) h.goal = 'give';
        else if (src) target = src.at;
      }
      if (h.goal === 'give') {
        if (!h.dest || h.dest.st.room === 0) h.dest = this.neediest(h.carry.top);
        if (h.carry.count === 0) {
          h.goal = 'get';
          h.dest = null;
          if (src) target = src.at;
        } else if (h.dest) target = h.dest.at;
      }
      const dx = target.x - h.pos.x, dz = target.z - h.pos.z, d = Math.hypot(dx, dz);
      let sp = 0;
      if (d > 0.3) {
        const step = Math.min(d, this.helperSpeed * dt);
        h.pos.x += (dx / d) * step;
        h.pos.z += (dz / d) * step;
        sp = this.helperSpeed;
        h.yaw = dampAngle(h.yaw, Math.atan2(dx, dz), 10, dt);
      }
      this.collide(h.pos);
      h.tick += dt;
      if (h.tick >= 0.08) {
        h.tick = 0;
        if (h.goal === 'get' && src && near(h.pos, src.at) && h.carry.room > 0) {
          const want = h.carry.top;
          const e = src.st.pop((k) => want === null || k === want);
          if (e) this.hop(e.m, h.carry, e.k, 0.22, 0.9);
        } else if (h.goal === 'give' && h.dest && near(h.pos, h.dest.at) && h.dest.st.room > 0) {
          const e = h.carry.pop((k) => h.dest!.st !== this.furnace.input || k === 'brick');
          if (e) this.hop(e.m, h.dest.st, e.k, 0.22, 1.0);
          else h.dest = this.neediest(h.carry.top === 'brick' ? null : h.carry.top);
        }
      }
      animateRig(h.rig, h, sp, this.helperSpeed, h.carry.count > 0, dt);
      h.rig.root.position.copy(h.pos);
      h.rig.root.rotation.y = h.yaw;
    }
  }

  /* ---------------------------------------------------------------- standing on pads */

  private interact(dt: number) {
    this.xferT += dt;
    if (this.xferT < 0.055) return;
    this.xferT = 0;
    const p = this.pos;

    // pick up from piles
    const sources: Stack[] = [];
    if (near(p, this.press.padPos)) sources.push(this.press.pile);
    if (this.furnace.active && near(p, this.furnace.outPos)) sources.push(this.furnace.output);
    for (const src of sources) {
      if (this.carry.room <= 0) break;
      const want = this.carry.top;
      const e = src.pop((k) => want === null || k === want);
      if (e) {
        this.hop(e.m, this.carry, e.k, 0.22, 0.9);
        this.sfx.pick(this.carry.count);
      }
    }

    // drop off at catapults and the furnace
    for (const t of this.throwers) {
      if (!t.active || !near(p, t.padPos) || t.pile.room <= 0) continue;
      const e = this.carry.pop();
      if (e) {
        this.stats.delivered++;
        this.hop(e.m, t.pile, e.k, 0.22, 1.0);
        this.sfx.drop(this.carry.count);
      }
    }
    if (this.furnace.active && near(p, this.furnace.inPos) && this.furnace.input.room > 0) {
      const e = this.carry.pop((k) => k === 'brick');
      if (e) {
        this.hop(e.m, this.furnace.input, e.k, 0.22, 1.0);
        this.sfx.drop(this.carry.count);
      }
    }

    // scoop up coins
    for (const cp of this.coinPads) {
      if (!cp.active || !near(p, cp.pos) || cp.value <= 0) continue;
      const n = Math.min(cp.value, Math.max(1, Math.ceil(cp.value / 18)));
      cp.value -= n;
      let m: THREE.Mesh;
      const e = cp.stack.count > Math.min(cp.value, 81) ? cp.stack.pop() : null;
      if (e) m = e.m;
      else {
        m = itemMesh('coin');
        m.position.copy(cp.pos).setY(0.3);
        this.scene.add(m);
      }
      while (cp.stack.count > Math.min(cp.value, 81)) cp.stack.pop()?.m.removeFromParent();
      this.fly(m, () => this.pos.clone().setY(1.3), 0.25, 1.2, () => {
        m.removeFromParent();
        this.wallet += n;
        this.stats.collected += n;
        this.sfx.coin();
      });
    }

    // pay at price tiles
    const pads: BuyPad[] = this.quests.filter((q) => q.pad?.group.visible).map((q) => q.pad!);
    if (this.repair.group.visible) pads.push(this.repair);
    for (const bp of pads) {
      if (bp.done || !near(p, bp.pos, 1.0) || this.wallet < 1) continue;
      const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 40)));
      this.wallet -= chunk;
      bp.paid += chunk;
      bp.draw();
      const m = itemMesh('coin');
      m.position.copy(p).setY(1.3);
      this.scene.add(m);
      this.fly(m, () => bp.pos.clone().setY(0.1), 0.22, 1.1, () => m.removeFromParent());
      this.sfx.pay();
      if (bp.left === 0) {
        bp.done = true;
        this.pendingBuys.push({ bp, t: 0.25 });
      }
    }
  }

  private buy(bp: BuyPad) {
    this.fx.emit(bp.pos.clone().setY(0.3), 0xffd34a, 30, 5, 0.9, 1.2, -12, 6);
    bp.group.visible = false;
    if (bp === this.repair) {
      this.fixFence();
      return;
    }
    const q = this.quest;
    if (q.pad === bp) this.completeQuest();
  }

  /* ---------------------------------------------------------------- fence */

  /** Zombies leaning on a section wear its wood down; the wood slowly recovers when left alone. */
  private updateFence(dt: number) {
    const h = this.horde, f = this.world.fence;
    const secs = f.sections.filter((q) => f.shown.has(q.tag));
    const press = new Map<Section, number>();
    for (const z of h.list) {
      if (z.dying || z.inside || z.z < h.fenceZ - 1.2) continue;
      const sec = secs.find((q) => z.x >= q.x0 && z.x < q.x1);
      if (sec) press.set(sec, (press.get(sec) ?? 0) + (z.kind === ZKind.Giant ? 16 : z.kind === ZKind.Brute ? 3.5 : 1.3 * z.scale));
    }
    const armor = [1, 0.7, 0.45][f.level];
    let changed = false;
    for (const sec of secs) {
      if (sec === f.broken) continue;
      const p = press.get(sec) ?? 0;
      const before = sec.hp;
      if (p > 12) {
        sec.hp -= (p - 12) * 1.6 * armor * dt;
        if (Math.random() < dt * (p - 12) * 0.25) {
          this.fx.emit(V(rand(sec.x0, sec.x1), h.fenceZ + 0.2, 0.8), 0xb8723d, 2, 2.5, 0.6, 0.9, -12, 3);
          this.sfx.creak();
        }
      } else if (p < 10) sec.hp += 3 * dt;
      sec.hp = clamp(sec.hp, 0, sec.max);
      if (Math.abs(sec.hp - before) > 1e-4) changed = true;
      if (sec.hp <= 0 && !f.broken) this.breakSection(sec);
    }
    this.fenceRefreshT += dt;
    if (changed && this.fenceRefreshT > 0.15) {
      this.fenceRefreshT = 0;
      f.refresh();
    }
  }

  private breakSection(sec: Section) {
    const f = this.world.fence, h = this.horde;
    f.broken = sec;
    const x = (sec.x0 + sec.x1) / 2;
    h.breach = { x, w: (sec.x1 - sec.x0) / 2 };
    f.refresh();
    this.repair.paid = 0;
    this.repair.done = false;
    this.repair.draw();
    this.popIn(this.repair.group);
    this.repair.group.visible = true;
    this.hud.showBanner('THE WOOD GAVE WAY!', 'Pay to repair it, and watch out', 3);
    this.sfx.alarm();
    this.fx.emit(V(x, h.fenceZ, 0.6), 0xc27e45, 30, 5, 0.9, 1.6, -12, 5);
  }

  private fixFence() {
    const f = this.world.fence;
    for (const s of f.sections) s.hp = s.max;
    f.broken = null;
    this.horde.breach = null;
    this.repair.group.visible = false;
    f.refresh();
    this.hud.showBanner('FENCE REPAIRED', '', 1.8);
  }

  /** Weakest section, as a percentage. */
  private woodPct() {
    const f = this.world.fence;
    let k = 1;
    for (const s of f.sections) if (f.shown.has(s.tag)) k = Math.min(k, s.hp / s.max);
    return k * 100;
  }

  /* ---------------------------------------------------------------- horde */

  private updateHorde(dt: number) {
    const h = this.horde;
    const cap = this.world.expanded ? 400 : 230;
    const want = Math.min(cap, 90 + this.bought * 16);
    const brute = Math.min(0.14, 0.02 + this.bought * 0.011);
    this.spawnAcc += dt * (this.surgeQueue > 0 ? 18 : 5);
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.surgeQueue > 0) {
        this.surgeQueue--;
        h.spawn(Math.random() < 0.12 ? ZKind.Brute : ZKind.Walker, true);
      } else if (h.alive < want) {
        h.spawn(Math.random() < brute ? ZKind.Brute : ZKind.Walker);
      }
    }
    // regular surges once the fort is going
    if (this.doneIds.has('t2') && !this.bossStarted) {
      this.surgeT += dt;
      if (this.surgeT > 95) {
        this.surgeT = 0;
        this.surgeQueue += 24 + this.bought * 5;
        this.hud.showBanner('HERE THEY COME!', 'A surge is heading for the fence');
        this.sfx.alarm();
      }
    }
    // endless mode after the big horde
    if (this.quest.id === 'end') {
      this.surgeT += dt;
      if (this.surgeT > 70) {
        this.surgeT = 0;
        this.surgeQueue += 60 + Math.floor(this.time / 60) * 4;
        this.hud.showBanner('HERE THEY COME!', 'Another wave');
        this.sfx.alarm();
      }
    }
    h.update(dt, { pos: this.pos }, { maxX: this.yardMaxX() }, (z) => this.hitPlayer(z));
  }

  /* ---------------------------------------------------------------- frame */

  update(dt: number) {
    this.time += dt;
    if (this.running) {
      this.movePlayer(dt);
      this.interact(dt);
    }
    this.press.update(dt, this);
    if (this.furnace.active) this.furnace.update(dt, this);
    for (const b of this.belts) if (b.active) b.update(dt, this);
    this.beltTex.offset.y -= dt * 1.9;
    for (const t of this.throwers) if (t.active) t.update(dt, this);
    this.updateHelpers(dt);
    this.updateShots(dt);
    this.updateFlyers(dt);
    this.updatePops(dt);
    for (let i = this.pendingBuys.length - 1; i >= 0; i--) {
      const b = this.pendingBuys[i];
      b.t -= dt;
      if (b.t <= 0) {
        this.pendingBuys.splice(i, 1);
        this.buy(b.bp);
      }
    }
    this.fx.update(dt);
    this.updateHorde(dt);
    this.updateFence(dt);
    this.updateQuest();
    this.updateCamera(dt);
    this.updateHud(dt);
    this.saveT += dt;
    if (this.saveT > 4) {
      this.saveT = 0;
      this.save();
    }
  }

  private updateShots(dt: number) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.t += dt / s.dur;
      const t = Math.min(1, s.t);
      s.m.position.lerpVectors(s.from, s.to, t);
      s.m.position.y += s.h * 4 * t * (1 - t);
      s.m.rotation.x += dt * 9;
      s.m.rotation.z += dt * 5;
      if (s.k === 'fire' && Math.random() < 0.5) this.fx.emit(s.m.position, 0xffa21a, 1, 0.4, 0.3, 0.8, 1, 0.4);
      if (s.t >= 1) {
        this.shots.splice(i, 1);
        this.impact(s);
      }
    }
  }

  private updateFlyers(dt: number) {
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt / f.dur;
      if (f.t <= 0) continue;
      const t = Math.min(1, f.t);
      const to = f.to();
      f.m.position.lerpVectors(f.from, to, t);
      f.m.position.y += f.h * 4 * t * (1 - t);
      if (f.spin) f.m.rotation.y += dt * f.spin;
      if (f.t >= 1) {
        this.flyers.splice(i, 1);
        f.done();
      }
    }
  }

  private updatePops(dt: number) {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.t += dt / 0.5;
      p.o.scale.setScalar(Math.max(0.01, easeOutBack(Math.min(1, p.t))));
      if (p.t >= 1) {
        p.o.scale.setScalar(1);
        this.pops.splice(i, 1);
      }
    }
  }

  private updateQuest() {
    const q = this.quest;
    if (q.done?.() && !q.cost && q.id !== 'end') this.completeQuest();
  }

  private goal(): THREE.Vector3 | null {
    if (this.repair.group.visible) return this.repair.pos;
    const q = this.quest;
    if (q.cost && q.pad) return q.pad.pos;
    return q.target?.() ?? null;
  }

  camOffset() {
    const portrait = this.camera.aspect < 0.9;
    return portrait ? tmp2.set(3.6, 15.5, 10.2) : tmp2.set(5.5, 14, 10);
  }

  private updateCamera(dt: number) {
    const off = this.camOffset();
    const want = tmp3.set(this.pos.x + 0.3, 0, Math.max(this.pos.z - 4.2, -12.5));
    if (!this.running) want.set(0 + Math.sin(this.time * 0.15) * 3, 0, -5);
    this.camTarget.x = damp(this.camTarget.x, want.x, 5, dt);
    this.camTarget.z = damp(this.camTarget.z, want.z, 5, dt);
    this.camera.position.copy(this.camTarget).add(off);
    this.camera.lookAt(this.camTarget);
    // keep the sun's shadow box on the action
    this.light.position.set(this.camTarget.x - 9, 20, this.camTarget.z + 8);
    this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
  }

  private updateHud(dt: number) {
    const h = this.hud;
    h.tick(dt);
    h.setCoins(this.wallet);
    const q = this.quest;
    const repairing = this.repair.group.visible;
    const text = repairing ? 'The fence is broken: repair it!' : q.text;
    let prog: number | null = null;
    if (!repairing && q.cost && q.pad) prog = q.pad.paid / q.cost;
    if (!repairing && q.id === 'boss' && this.bossStarted) {
      const left = this.horde.list.filter((z) => z.surge && !z.dying).length + this.surgeQueue;
      prog = 1 - left / 170;
    }
    h.setQuest(Math.min(this.doneIds.size + 1, this.quests.length), text, prog);
    const wood = this.woodPct();
    h.setFence(wood < 90 || this.horde.breach ? wood : null);

    // goal arrow
    const g = this.running ? this.goal() : null;
    const mk = this.marker;
    mk.arrow.visible = mk.ring.visible = !!g;
    if (g) {
      const over = this.quest.id === 'boss' ? 0 : 1.1;
      mk.arrow.position.set(g.x, over + 0.6 + Math.abs(Math.sin(this.time * 3.5)) * 0.45, g.z);
      mk.arrow.rotation.y = this.time * 1.5;
      mk.arrow.visible = this.quest.id !== 'boss' || repairing;
      mk.ring.position.set(g.x, 0.09, g.z);
      mk.ring.scale.setScalar(1 + Math.sin(this.time * 4) * 0.06);
      mk.ring.visible = mk.arrow.visible && Math.hypot(g.x - this.pos.x, g.z - this.pos.z) > 1.4;
      // off-screen pointer
      const p = tmp3.copy(g).setY(1).project(this.camera);
      const off = p.z > 1 || Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.88;
      if (off && mk.arrow.visible) {
        let x = p.x, y = p.y;
        if (p.z > 1) {
          x = -x;
          y = -y;
        }
        const k = Math.max(Math.abs(x) / 0.85, Math.abs(y) / 0.78);
        x /= k;
        y /= k;
        const W = innerWidth, H = innerHeight;
        h.setEdge(((x + 1) / 2) * W, ((1 - y) / 2) * H, Math.atan2(-y, x), true);
      } else h.setEdge(0, 0, 0, false);
    } else h.setEdge(0, 0, 0, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.camera.aspect < 0.9 ? 50 : 42;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.running = true;
    this.sfx.unlock();
    this.camTarget.set(this.pos.x, 0, this.pos.z);
    if (this.qi === 0) this.hud.showBanner('HOLD THE FORT', 'Feed the catapults, stop the horde', 2.8);
    if (this.quest.id === 'boss') this.startBoss();
    this.refreshPads();
  }

  /* ---------------------------------------------------------------- save */

  save() {
    localStorage.setItem(SAVE, JSON.stringify({ v: 2, done: [...this.doneIds], wallet: Math.floor(this.wallet), kills: this.stats.kills }));
  }

  private load() {
    let s: { v: number; qi?: number; done?: string[]; wallet: number; kills: number } | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s) return;
    // saves from before helpers and wood upgrades listed progress by position
    const OLD = ['pick', 'load', 'cash', 'b1', 't2', 'b2', 'arms', 'press', 'expand', 'furnace', 'bake', 't3', 'b3', 't4', 'b4', 'boss', 'end'];
    const done = new Set(s.v === 1 ? OLD.slice(0, s.qi ?? 0) : s.v === 2 ? (s.done ?? []) : []);
    for (const q of this.quests) if (done.has(q.id)) this.completeQuest(true, q);
    if (done.has('load')) this.stats.delivered = 1;
    if (done.has('cash')) this.stats.collected = 1;
    this.wallet = s.wallet ?? 0;
    this.stats.kills = s.kills ?? 0;
  }

  static reset() {
    localStorage.removeItem(SAVE);
  }

  get hasSave() {
    return this.doneIds.size > 0;
  }

  private debug() {
    if (!location.search.includes('debug')) return;
    (window as unknown as { __sf: unknown }).__sf = {
      game: this,
      tp: (x: number, z: number) => this.pos.set(x, 0, z),
      coins: (n: number) => (this.wallet += n),
      skip: () => this.completeQuest(),
    };
  }
}

const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();

/* ================================================================== particles */

class Fx {
  private live: Bit[] = [];
  private free: THREE.Mesh[] = [];
  private geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private mats = new Map<number, THREE.MeshStandardMaterial>();
  constructor(private scene: THREE.Scene) {}

  /** Little cubes that burst out and fall. */
  emit(at: THREE.Vector3, color: number, n: number, speed: number, life = 0.6, size = 1, g = -14, up = 4) {
    let m = this.mats.get(color);
    if (!m) this.mats.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.7 })));
    for (let i = 0; i < n && this.live.length < 420; i++) {
      const mesh = this.free.pop() ?? new THREE.Mesh(this.geo, m);
      mesh.material = m;
      mesh.position.copy(at);
      mesh.rotation.set(rand(0, 3), rand(0, 3), 0);
      const a = rand(0, Math.PI * 2), s = speed * rand(0.4, 1);
      this.live.push({ m: mesh, v: new THREE.Vector3(Math.cos(a) * s, up * rand(0.6, 1.2), Math.sin(a) * s), life, max: life, g, s: size * rand(0.7, 1.3) });
      this.scene.add(mesh);
    }
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.m.removeFromParent();
        this.free.push(b.m);
        this.live.splice(i, 1);
        continue;
      }
      b.v.y += b.g * dt;
      b.m.position.addScaledVector(b.v, dt);
      if (b.m.position.y < 0.05) {
        b.m.position.y = 0.05;
        b.v.multiplyScalar(0.5);
        b.v.y = Math.abs(b.v.y) * 0.3;
      }
      b.m.rotation.x += dt * 6;
      b.m.scale.setScalar(b.s * Math.min(1, (b.life / b.max) * 2));
    }
  }
}
