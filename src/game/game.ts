import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { World, YARDS, YARD_NAMES, MINER_X, minerZ, buildGatehouse, type Section } from './world';
import { CHAPTERS, NAMES } from './story';
import { Horde, ZKind, WEST_X, type Zed } from './horde';
import { Input } from './input';
import { Sfx } from './audio';
import { Vfx, waterMaterial } from './vfx';
import { Hud } from './hud';
import { Cloud } from './cloud';
import { Stack, itemMesh, pileLayout, coinLayout, type Kind } from './items';
import { buildPress, buildFurnace, buildPad, buildWarnSign, buildGoalArrow } from './models';
import { buildWeapon, boltMesh, cannonBall, arrowMesh, type WType, type WeaponModel } from './weapons';
import { buildWorker, animateRig, HELPER, MINER, WOODCUTTER, type Rig } from './characters';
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
  m: THREE.Object3D;
  spear?: boolean;
  w: WType;
  th: Thrower;
  dmg: number;
  r: number;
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
  speed = 5.2;
  cap = 60;
  constructor(
    public pts: THREE.Vector3[],
    public target: Thrower | null,
    public src: { belts: Belt[] },
    tex: THREE.Texture,
    public sink?: (k: Kind, m: THREE.Mesh) => boolean,
  ) {
    const belt = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 });
    const steel = mat(0x5d636b, 0.45, 0.7), guard = mat(0xe0a21c, 0.5, 0.3), roller = mat(0xa9b0b8, 0.3, 0.85), foot = mat(0x33373d, 0.7, 0.5);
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
      // steel bed
      const base = new THREE.Mesh(rbox(0.66, 0.1, len + 0.66, 0.02), steel);
      base.position.y = 0.09;
      base.receiveShadow = true;
      seg.add(base);
      // rubber belt
      const g = new THREE.PlaneGeometry(0.56, len + 0.6);
      const uv = g.getAttribute('uv');
      for (let j = 0; j < uv.count; j++) uv.setY(j, uv.getY(j) * (len + 0.6) * 1.4);
      const top = new THREE.Mesh(g, belt);
      top.rotation.x = -Math.PI / 2;
      top.rotation.z = Math.PI;
      top.position.y = 0.165;
      top.receiveShadow = true;
      seg.add(top);
      // C-channel side frames with yellow guard lips
      for (const sd of [-1, 1]) {
        const ch = new THREE.Mesh(rbox(0.05, 0.2, len + 0.7, 0.01), steel);
        ch.position.set(sd * 0.33, 0.12, 0);
        ch.castShadow = true;
        seg.add(ch);
        const lip = new THREE.Mesh(rbox(0.09, 0.04, len + 0.7, 0.01), guard);
        lip.position.set(sd * 0.33, 0.235, 0);
        seg.add(lip);
      }
      // roller axle ends along both frames, and feet under the frame
      const ends: THREE.BufferGeometry[] = [], feet: THREE.BufferGeometry[] = [];
      for (let d = -len / 2; d <= len / 2 + 1e-3; d += 0.5) {
        for (const sd of [-1, 1]) ends.push(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8).rotateZ(Math.PI / 2).translate(sd * 0.37, 0.14, d));
      }
      for (let d = -len / 2; d <= len / 2 + 1e-3; d += 1.5) {
        for (const sd of [-1, 1]) feet.push(rbox(0.14, 0.05, 0.18, 0.01).translate(sd * 0.36, 0.025, d));
      }
      seg.add(new THREE.Mesh(mergeGeometries(ends)!, roller), new THREE.Mesh(mergeGeometries(feet)!, foot));
    }
    // a drum at each end of the run, and a motor box at the start
    for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]] as const) {
      const yaw = Math.atan2(p.x - q.x, p.z - q.z);
      const dr = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 14), roller);
      dr.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
      dr.position.set(p.x + Math.sin(yaw) * 0.3, 0.12, p.z + Math.cos(yaw) * 0.3);
      this.group.add(dr);
    }
    const yaw0 = Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z);
    const motor = new THREE.Mesh(rbox(0.26, 0.26, 0.34, 0.04), mat(0x2f6fd6, 0.5, 0.3));
    motor.position.set(pts[0].x + Math.cos(yaw0) * 0.5, 0.15, pts[0].z - Math.sin(yaw0) * 0.5);
    motor.rotation.y = yaw0;
    motor.castShadow = true;
    this.group.add(motor);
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
    return this.active && this.items.length < this.cap && (this.items.length === 0 || this.items[this.items.length - 1].s > 0.52);
  }

  push(k: Kind, m: THREE.Mesh) {
    this.items.push({ k, m, s: 0 });
  }

  /** Drop an item on part-way along (items stay ordered, front first). */
  pushAt(k: Kind, m: THREE.Mesh, s: number) {
    let i = 0;
    while (i < this.items.length && this.items[i].s > s) i++;
    this.items.splice(i, 0, { k, m, s });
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
    if (!first || first.s < this.total - 1e-3) return;
    if (this.sink) {
      if (this.sink(first.k, first.m)) this.items.shift();
    } else if (this.target && this.target.pile.room > 0) {
      this.items.shift();
      game.hop(first.m, this.target.pile, first.k, 0.18, 0.8);
    }
  }
}

const WSPEC: Record<WType, { rate: number; range: number }> = {
  catapult: { rate: 0.36, range: 30 },
  archer: { rate: 0.5, range: 24 },
  ballista: { rate: 0.34, range: 32 },
  cannon: { rate: 1.25, range: 34 },
  flamer: { rate: 0, range: 8.5 },
};

const WNAME: Record<WType, string> = { catapult: 'Catapult', ballista: 'Ballista', cannon: 'Cannon', flamer: 'Flamethrower', archer: 'Archer tower' };

/** Coins for the next upgrade level, times the current level. */
const UP_BASE: Record<WType, number> = { catapult: 60, archer: 50, ballista: 110, cannon: 150, flamer: 150 };

/** A weapon on the fence line: takes bricks from its pad as ammo and fires into the horde. */
class Thrower {
  model: WeaponModel;
  pad = buildPad('in');
  pile: Stack;
  active = false;
  cool = 0;
  swing = 0;
  aim = 0;
  /** flamethrower: seconds of fuel left, and whether it is burning a fire brick */
  fuel = 0;
  hot = false;
  firing = false;
  /** upgrade level 1-5: harder hits, faster reload, longer reach */
  lvl = 1;
  up!: BuyPad;
  badge: THREE.Sprite | null = null;
  get range() {
    return WSPEC[this.type].range + (this.lvl - 1) * (this.type === 'flamer' ? 0.8 : 2);
  }
  get power() {
    return 1 + (this.lvl - 1) * 0.4;
  }
  constructor(public id: string, public type: WType, public pos: THREE.Vector3, public padPos: THREE.Vector3, scene: THREE.Scene) {
    this.model = buildWeapon(type);
    this.model.group.position.copy(pos);
    this.pad.position.copy(padPos);
    this.pile = new Stack(this.pad, 48, pileLayout);
    scene.add(this.model.group, this.pad);
    this.model.group.visible = this.pad.visible = false;
  }

  update(dt: number, game: Game) {
    this.cool -= dt;
    this.swing = Math.max(0, this.swing - dt * (this.type === 'cannon' ? 1.6 : this.type === 'archer' ? 2.4 : 4.2));
    this.model.pose(this.swing, game.time, this.firing);
    const aimer = this.model.turret ?? this.model.group;
    aimer.rotation.y = dampAngle(aimer.rotation.y, this.aim, 9, dt);
    if (this.type === 'flamer') return this.flame(dt, game);
    const free = this.type === 'archer';
    if (this.cool > 0 || (!free && this.pile.count === 0)) return;
    const t = game.horde.pickTarget(this.pos.x, this.pos.z, this.range);
    if (!t) return;
    const e = free ? { k: 'brick' as Kind, m: null } : this.pile.pop();
    if (!e) return;
    this.aim = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
    this.swing = 1;
    this.cool = WSPEC[this.type].rate * game.reloadK * (1 - (this.lvl - 1) * 0.1);
    // archers shoot slowly with plain arrows when the spears run out
    if (free && game.spears <= 0) this.cool *= 1.7;
    game.launch(e.k, e.m, this, t);
  }

  private flame(dt: number, game: Game) {
    if (this.fuel <= 0) {
      const e = this.pile.pop();
      if (e) {
        e.m.removeFromParent();
        this.fuel = e.k === 'fire' ? 4 : 2.2;
        this.hot = e.k === 'fire';
      }
    }
    const t = this.fuel > 0 ? game.horde.pickTarget(this.pos.x, this.pos.z, this.range) : null;
    this.firing = !!t;
    if (!t) return;
    this.aim = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
    this.fuel -= dt;
    game.spray(this, dt);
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
  interval = 0.5;
  rr = 0;
  made = 0;
  cuts = 0;
  constructor(public pos: THREE.Vector3, public padPos: THREE.Vector3, scene: THREE.Scene, public active = true) {
    this.model.group.position.copy(pos);
    this.pad.position.copy(padPos);
    this.pile = new Stack(this.pad, 64, pileLayout);
    this.warn.visible = false;
    scene.add(this.model.group, this.pad, this.warn);
    this.model.group.visible = this.pad.visible = active;
  }

  update(dt: number, game: Game) {
    this.t += dt;
    const k = this.t / this.interval;
    this.model.piston.position.y = 1.75 - Math.max(0, Math.sin(Math.min(1, k) * Math.PI)) * 0.35;
    const full = (this.pile.room === 0 && !this.belts.some((b) => b.canAccept())) || (this.cuts === 0 && game.stone < 1);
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
    // each block of stone is cut into three bricks
    if (this.cuts === 0) {
      game.stone--;
      this.cuts = 3;
    }
    this.cuts--;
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
  interval = 0.3;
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
  /** iron that must be in stock before coins are accepted */
  needIron = 0;
  constructor(public id: string, public title: string, public cost: number, public pos: THREE.Vector3, scene: THREE.Scene) {
    this.tex = canvasTex(256, 256, () => undefined);
    this.canvas = this.tex.image as HTMLCanvasElement;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.04;
    plane.renderOrder = 3;
    this.fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.62),
      new THREE.MeshBasicMaterial({ color: 0xe8a33d, transparent: true, opacity: 0.4, depthWrite: false }),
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

  draw(force = false) {
    const left = this.left;
    if (!force && left === this.shownLeft) return;
    this.shownLeft = left;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, 256, 256);
    // dark plate with thin amber corner marks; title above, price below
    c.fillStyle = 'rgba(14, 16, 20, 0.72)';
    roundRect(c, 10, 10, 236, 236, 18);
    c.fill();
    c.strokeStyle = '#e8a33d';
    c.lineWidth = 5;
    c.lineCap = 'square';
    for (const [x, y, dx, dy] of [[18, 18, 1, 1], [238, 18, -1, 1], [18, 238, 1, -1], [238, 238, -1, -1]]) {
      c.beginPath();
      c.moveTo(x, y + dy * 34);
      c.lineTo(x, y);
      c.lineTo(x + dx * 34, y);
      c.stroke();
    }
    const F = "'Barlow Condensed', 'Arial Narrow', sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#c9ced4';
    let fs = 30;
    c.font = `700 ${fs}px ${F}`;
    const title = this.title.toUpperCase();
    while (c.measureText(title).width > 200 && fs > 16) c.font = `700 ${--fs}px ${F}`;
    c.fillText(title, 128, 76);
    c.fillStyle = 'rgba(255, 255, 255, 0.12)';
    c.fillRect(48, 104, 160, 2);
    // price with a flat coin
    c.font = `800 72px ${F}`;
    const txt = String(left);
    const w = c.measureText(txt).width;
    const cx = 128 - (w + 40) / 2 + 13;
    c.fillStyle = '#d9a441';
    c.beginPath();
    c.arc(cx, 166, 13, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#b58224';
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.textAlign = 'left';
    c.fillText(txt, cx + 24, 170);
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
  /** which level (1-4) the goal belongs to */
  lvl?: number;
  /** boss horde of this level */
  boss?: number;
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
  /** player account and cloud saves (does nothing when no project is configured or nobody is signed in) */
  cloud = new Cloud();
  fx: Fx;
  /** survivors brought in: they live in the yard and earn coins */
  villagers = 0;
  private folk: { rig: Rig; pos: THREE.Vector3; to: THREE.Vector3; st: { walk: number; amt?: number }; wait: number; yaw: number }[] = [];
  /** a survivor out by the quarry, waiting to be fetched, then following you in */
  private survivor: { rig: Rig; pos: THREE.Vector3; name: string; follow: boolean; st: { walk: number; amt?: number }; yaw: number; beacon: THREE.Mesh } | null = null;
  private rescues = 0;
  private folkPay = 0;
  private scoutPost: THREE.Group | null = null;
  private scoutSaid = false;
  /** picture effects: smoke, fire, blood, rain */
  vfx: Vfx;
  private water: ReturnType<typeof waterMaterial>;
  /** 0 clear .. 1 storm, easing toward stormTo */
  private storm = 0;
  private stormTo = 0;
  private flash = 0;
  private hemi!: THREE.HemisphereLight;
  private skyClear = new THREE.Color(0x8fd0f2);
  private skyStorm = new THREE.Color(0x56626c);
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

  wallet = 25;
  stats = { delivered: 0, collected: 0, baked: 0, kills: 0 };
  private fenceRefreshT = 0;
  helpers: Helper[];
  helperSpeed = 3.4;
  /** stone in the fort's store, waiting for the presses */
  stone = 40;
  /** iron ore from the quarry: needed for the higher weapon upgrades */
  iron = 0;
  /** logs from the lumber camp, and spears made from them for the archers */
  wood = 0;
  spears = 0;
  private stoneUse = 0;
  lumberOn = false;
  private sawT = 0;
  cutters: { rig: Rig; x: number; z: number; tree: number; t: number; hits: number; active: boolean; st: { walk: number; amt?: number } }[] = [];
  /** stone still in the ground at the quarry */
  reserve = 10000;
  quarryOn = false;
  /** quarry size: 0 = 10,000, 1 = +100,000, 2 = +1,000,000 */
  digTier = 0;
  pickK = 0.75;
  miners: { rig: Rig; x: number; z: number; active: boolean; t: number; hits: number; st: { walk: number; amt?: number } }[] = [];
  qbelt!: Belt;
  dig: BuyPad;
  /** attack waves */
  wave = 0;
  /** which walls this wave attacks: 0 north, 1 west, 2 east */
  waveSides = [0];
  eastTower!: Thrower;
  waveLeft = 0;
  inWave = false;
  calm = 10;
  private waveSize = 1;
  private waveT = 0;
  private bossZ: Zed | null = null;
  private upT: Thrower | null = null;
  private lastTick = 0;
  private bossCleared = false;
  private emptyWarned = false;
  presses: Press[];
  /** weapon upgrades */
  powerK = 1;
  reloadK = 1;
  /** damage per second the fence spikes do to anything leaning on them */
  spikeDps = 0;
  private bossLive = false;
  private shake = 0;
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
    this.hemi = new THREE.HemisphereLight(0xe8f6ff, 0x8a7a55, 1.55);
    s.add(this.hemi);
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
    this.vfx = new Vfx(s);
    this.water = waterMaterial(r);
    this.world.pond.material = this.water.m;
    this.hud.onUpgrade = () => this.tryUpgrade();
    this.input = new Input(canvas, document.getElementById('joy')!, document.getElementById('knob')!);

    s.add(this.rig.root);
    this.rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    this.carry = new Stack(this.rig.carry, 12, (i, out) => out.set(this.sway * i * i * 0.0035, i * 0.25 + 0.12, -Math.abs(this.sway) * i * i * 0.002));

    this.beltTex = canvasTex(64, 64, (c) => {
      // worn black rubber with a raised cleat across it
      c.fillStyle = '#26282c';
      c.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 160; i++) {
        c.fillStyle = Math.random() < 0.5 ? '#2e3136' : '#1f2124';
        c.fillRect(Math.random() * 64, Math.random() * 64, 2, 1);
      }
      c.fillStyle = '#3a3d43';
      c.fillRect(0, 26, 64, 9);
      c.fillStyle = '#4a4e55';
      c.fillRect(0, 26, 64, 2);
      c.fillStyle = '#17181a';
      c.fillRect(0, 35, 64, 2);
    });
    this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping;

    // stations (built hidden; quests reveal them)
    this.press = new Press(V(-6.2, 2.2), V(-3.55, 2.2), s);
    const press2 = new Press(V(27, 2.2), V(29.65, 2.2), s, false);
    const press3 = new Press(V(43, 2.2), V(45.65, 2.2), s, false);
    press2.interval = press3.interval = 0.32;
    this.presses = [this.press, press2, press3];
    const W = (id: string, type: WType, x: number) => new Thrower(id, type, V(x, -10.5), V(x, -8.3), s);
    const t1 = W('t1', 'catapult', -4.5), t2 = W('t2', 'catapult', 4.5), t3 = W('t3', 'catapult', 13.5), t4 = W('t4', 'ballista', 20.2);
    const t5 = W('t5', 'cannon', 29.5), t6 = W('t6', 'ballista', 36.5), t7 = W('t7', 'flamer', 45.5), t8 = W('t8', 'cannon', 52.5);
    const A = (id: string, x: number) => new Thrower(id, 'archer', V(x, -11.0), V(x, -9), s);
    // towers on the side walls, for the attacks from the pond and from the east
    const tw = new Thrower('tw', 'archer', V(-7.9, -3.4), V(-7.9, -5.6), s);
    const te = new Thrower('te', 'archer', V(23.9, -3.4), V(23.9, -5.6), s);
    this.throwers = [t1, t2, t3, t4, t5, t6, t7, t8, A('a1', -7.6), A('a2', 0), A('a3', 11), A('a4', 23.6), A('a5', 33), A('a6', 49), tw, te];
    this.eastTower = te;
    for (const t of this.throwers) {
      const at = t.type === 'archer' ? V(t.pos.x, -6.9) : V(t.pos.x + 2, -8.3);
      t.up = new BuyPad('up-' + t.id, 'UPGRADE', 1, at, s);
      this.priceUp(t);
    }
    this.furnace = new Furnace(V(19.4, 2.6), V(16.75, 2.6), V(22.2, 2.6), s);
    const p1 = this.press, f = this.furnace, tx = this.beltTex;
    this.belts = [
      new Belt([V(-6.2, 1.0), V(-6.2, -8.3), V(-5.45, -8.3)], t1, p1, tx),
      new Belt([V(-5.35, 1.0), V(-5.35, -1.6), V(4.5, -1.6), V(4.5, -7.35)], t2, p1, tx),
      new Belt([V(19.0, 1.3), V(19.0, -2.0), V(13.5, -2.0), V(13.5, -7.35)], t3, f, tx),
      new Belt([V(20.2, 1.3), V(20.2, -7.35)], t4, f, tx),
      new Belt([V(27, 1.0), V(27, -8.3), V(28.55, -8.3)], t5, press2, tx),
      new Belt([V(27.85, 1.0), V(27.85, -1.6), V(36.5, -1.6), V(36.5, -7.35)], t6, press2, tx),
      new Belt([V(43, 1.0), V(43, -8.3), V(44.55, -8.3)], t7, press3, tx),
      new Belt([V(43.85, 1.0), V(43.85, -1.6), V(52.5, -1.6), V(52.5, -7.35)], t8, press3, tx),
    ];
    for (const b of this.belts) s.add(b.group);
    // quarry conveyor: along the front of the rock mound, then north through the fence to the press
    this.qbelt = new Belt([V(6.8, 12.8), V(-8.2, 12.8), V(-8.2, 2.2), V(-7.55, 2.2)], null, { belts: [] }, tx, (_k, m) => {
      if (this.stone >= 500) return false;
      m.removeFromParent();
      this.stone++;
      return true;
    });
    this.qbelt.cap = 120;
    s.add(this.qbelt.group);
    this.miners = MINER_X.map((x) => {
      const rig = buildWorker(MINER);
      // pickaxe in the right hand
      const pick = new THREE.Group();
      pick.position.set(0, rig.handY, 0);
      rig.elbowR.add(pick);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.85, 8), mat(0x8a5a32, 0.8));
      handle.rotation.x = Math.PI / 2;
      handle.position.z = 0.3;
      const head = new THREE.Mesh(rbox(0.06, 0.62, 0.07, 0.02), mat(0x50565e, 0.4, 0.7));
      head.position.z = 0.7;
      head.rotation.x = 0.25;
      pick.add(handle, head);
      // head lamp
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), mat(0xfff3b0, 0.3, 0, 0xffe680, 2));
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(0, rig.headTop - 0.1, 0.2);
      rig.head.add(lamp);
      rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      rig.root.visible = false;
      const z = minerZ(x);
      rig.root.position.set(x, 0, z);
      s.add(rig.root);
      return { rig, x, z, active: false, t: Math.random(), hits: 0, st: { walk: 0 } };
    });
    this.cutters = [V(16.6, 8), V(16.6, 9.8), V(16.6, 11.6)].map((p) => {
      const rig = buildWorker(WOODCUTTER);
      // axe in the right hand
      const axe = new THREE.Group();
      axe.position.set(0, rig.handY, 0);
      rig.elbowR.add(axe);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.8, 8), mat(0x8a5a32, 0.8));
      handle.rotation.x = Math.PI / 2;
      handle.position.z = 0.3;
      const blade = new THREE.Mesh(rbox(0.04, 0.24, 0.2, 0.015), mat(0x8e959e, 0.3, 0.8));
      blade.position.set(0, -0.08, 0.64);
      axe.add(handle, blade);
      rig.root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      rig.root.visible = false;
      rig.root.position.copy(p);
      s.add(rig.root);
      return { rig, x: p.x, z: p.z, tree: -1, t: 0, hits: 0, active: false, st: { walk: 0 } };
    });
    this.dig = new BuyPad('dig', 'DIG DEEPER', 200, V(6.6, 7.9), s);
    this.coinPads = [0, 17, 33, 49].map((x) => new CoinPad(V(x, -9.4), s));
    this.repair = new BuyPad('repair', 'REPAIR', 15, V(0, -5.6), s);

    this.marker.arrow.renderOrder = 5;
    s.add(this.marker.arrow, this.marker.ring);

    this.helpers = [V(-1.5, 3.4), V(12.2, 3.4), V(32.2, 3.2), V(48.5, 3.2)].map((home) => {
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
    // a starter pile so there is something to carry straight away
    for (let i = 0; i < 8; i++) this.press.pile.addNow('brick');
    // the first wave is already at the fence when you arrive
    for (let i = 0; i < 26; i++) this.horde.spawn(ZKind.Walker, true, true);
    this.wave = 1;
    this.inWave = true;
    this.waveSize = 30;
    this.waveLeft = 4;

    // metal reflects the sky (the pond's painted sky), or iron looks like flat paint
    const sky = (this.water.m as THREE.MeshStandardMaterial).envMap;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.isMeshStandardMaterial && !m.envMap && (m.metalness > 0.3 || m.metalnessMap)) {
        m.envMap = sky;
        if (m.name !== 'iron') m.envMapIntensity = 0.7;
      }
    });
    this.load();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.debug();
  }

  /* ---------------------------------------------------------------- quests */

  private makeQuests(): Quest[] {
    const [t1, t2, t3, t4, t5, t6, t7, t8, a1, a2, a3, a4, a5, a6, tw, te] = this.throwers;
    const [b1, b2, b3, b4, b5, b6, b7, b8] = this.belts;
    const [, press2, press3] = this.presses;
    const reveal = (o: Thrower | Belt | Furnace | Press) => (instant: boolean) => this.reveal(o, instant);
    const boss = (id: string, lvl: number, text: string, x: number): Quest => ({
      id, text, boss: lvl, target: () => V(x, -16), start: () => this.startBoss(lvl), done: () => this.bossCleared,
      unlock: (i) => this.levelDone(lvl, i),
    });
    const miner = (id: string, n: number, cost: number, x: number, z: number): Quest => ({
      id, title: 'HIRE MINER', cost, at: V(x, z), text: 'Hire another miner for the quarry', unlock: (i) => this.hireMiner(n, i),
    });
    const archer = (id: string, a: Thrower, cost: number, text = 'Build an archer tower'): Quest => ({
      id, title: 'ARCHER', cost, at: V(a.pos.x, -6.6), text, unlock: reveal(a),
    });
    const L1: Quest[] = [
      { id: 'pick', text: 'Pick up bricks from the press', target: () => this.press.padPos, done: () => this.carry.count > 0 || this.stats.delivered > 0 },
      { id: 'load', text: 'Load the catapult with bricks', target: () => t1.padPos, done: () => this.stats.delivered > 0 },
      { id: 'cash', text: 'Kill zombies: their coins fly to you', target: () => t1.pos, done: () => this.stats.collected > 0 },
      {
        id: 'quarry', title: 'QUARRY', cost: 15, at: V(0, 10.2), text: 'Go out the south gate and buy the quarry',
        unlock: (i) => this.openQuarry(i),
      },
      { id: 'b1', title: 'CONVEYOR', cost: 20, at: V(-3.4, -4.2), text: 'Buy a conveyor to feed the catapult', unlock: reveal(b1) },
      miner('miner2', 1, 40, -3.3, 10.2),
      { id: 't2', title: 'CATAPULT', cost: 40, at: t2.padPos, text: 'Build a second catapult', unlock: reveal(t2) },
      { id: 'tw', title: 'WEST TOWER', cost: 45, at: tw.padPos, text: 'Scouts saw the dead crawl out of the pond: build a west tower', unlock: reveal(tw) },
      archer('archer1', a1, 50, 'Build an archer tower: arrows, no bricks needed'),
      {
        id: 'lumber', title: 'LUMBER CAMP', cost: 60, at: V(7.9, 8.6), text: 'Buy the lumber camp: spears for the archers',
        unlock: (i) => this.openLumber(i),
      },
      { id: 'b2', title: 'CONVEYOR', cost: 60, at: V(1.5, 0.4), text: 'Conveyor to the new catapult', unlock: reveal(b2) },
      { id: 'helper', title: 'HIRE HELPER', cost: 70, at: V(-1.5, 4.0), text: 'Hire a helper to carry bricks', unlock: (i) => this.hire(0, i) },
      { id: 'arms', title: 'STRONG ARMS', cost: 60, at: V(4.5, 3.4), text: 'Carry twice as many bricks', unlock: () => (this.carry.cap = 24) },
      miner('miner3', 2, 70, 3.3, 10.2),
      { id: 'wood1', title: 'THICK LOGS', cost: 80, at: V(-2.2, -6.4), text: 'Stronger wood: thicker fence logs', unlock: (i) => this.upgradeWood(1, i) },
      { id: 'tar1', title: 'TAR PIT', cost: 70, at: V(2.8, -4.4), text: 'Pour a tar pit: it slows the horde', unlock: (i) => this.pourTar(0, i) },
      archer('archer2', a2, 90),
      { id: 'press', title: 'FAST PRESS', cost: 90, at: V(-1.2, 1.6), text: 'Make the press work faster', unlock: () => (this.press.interval = 0.28) },
      boss('boss1', 1, 'Level 1: survive the horde!', 0),
    ];
    const L2: Quest[] = [
      { id: 'expand', title: 'NEW YARD', cost: 150, at: V(7.3, 1.5), text: 'Open the East Yard', unlock: (i) => this.openYard(1, i) },
      { id: 'te', title: 'EAST TOWER', cost: 120, at: te.padPos, text: 'The east is open now: build a tower on the east wall', unlock: reveal(te) },
      { id: 'scout', title: 'SCOUT POST', cost: 100, at: V(5.6, 3.6), text: 'Build a scout post: see what is coming, spot survivors', unlock: (i) => this.buildScout(i) },
      { id: 'furnace', title: 'FURNACE', cost: 80, at: V(16.75, 2.6), text: 'Build a furnace for fire bricks', unlock: reveal(this.furnace) },
      { id: 'bake', text: 'Carry bricks into the furnace', target: () => this.furnace.inPos, done: () => this.stats.baked > 0 },
      { id: 't3', title: 'CATAPULT', cost: 100, at: t3.padPos, text: 'Build a catapult in the new yard', unlock: reveal(t3) },
      miner('miner4', 3, 120, -6.6, 10.2),
      { id: 'cutter2', title: 'WOODCUTTER', cost: 110, at: V(14, 10.6), text: 'Hire a second woodcutter', unlock: (i) => this.hireCutter(1, i) },
      archer('archer3', a3, 120),
      { id: 'helper2', title: 'HIRE HELPER', cost: 140, at: V(12.2, 3.8), text: 'Hire a second helper', unlock: (i) => this.hire(1, i) },
      { id: 'b3', title: 'FIRE BELT', cost: 90, at: V(16.3, -4.6), text: 'Conveyor from the furnace', unlock: reveal(b3) },
      {
        id: 'picks', title: 'STEEL PICKS', cost: 150, at: V(6.6, 10.2), text: 'Miners dig almost twice as fast',
        unlock: (i) => {
          this.pickK = 1.2;
          if (!i) this.hud.showBanner('STEEL PICKS!', 'Miners dig almost twice as fast');
        },
      },
      { id: 'spikes', title: 'SPIKES', cost: 120, at: V(10.8, -0.6), text: 'Sharp stakes that stab zombies at the fence', unlock: (i) => this.setSpikes(1, i) },
      archer('archer4', a4, 160),
      { id: 'wood2', title: 'IRON BANDS', cost: 180, at: V(-2.2, -6.4), text: 'Strongest wood: iron-banded fence', unlock: (i) => this.upgradeWood(2, i) },
      { id: 't4', title: 'BALLISTA', cost: 150, at: t4.padPos, text: 'Build a ballista: bolts pierce the crowd', unlock: reveal(t4) },
      { id: 'b4', title: 'FIRE BELT', cost: 130, at: V(22.6, -4.6), text: 'Fire conveyor to the ballista', unlock: reveal(b4) },
      {
        id: 'helperUp', title: 'FAST HELPERS', cost: 160, at: V(-1.5, 4.0), text: 'Upgrade helpers: faster, carry more',
        unlock: (i) => {
          this.helperSpeed = 4.8;
          for (const h of this.helpers) h.carry.cap = 16;
          if (!i) this.hud.showBanner('HELPERS UPGRADED', 'Faster legs, bigger loads');
        },
      },
      { id: 'tar2', title: 'TAR PIT', cost: 140, at: V(22.8, -7.6), text: 'Tar pit in front of the East Yard', unlock: (i) => this.pourTar(1, i) },
      boss('boss', 2, 'Level 2: hold off the Big Horde!', 8),
    ];
    const L3: Quest[] = [
      { id: 'expand2', title: 'STONE YARD', cost: 260, at: V(23.4, -1.0), text: 'Open the Stone Yard', unlock: (i) => this.openYard(2, i) },
      { id: 'press2', title: 'BRICK PRESS', cost: 180, at: V(27, 2.2), text: 'Build a second brick press', unlock: reveal(press2) },
      { id: 't5', title: 'CANNON', cost: 240, at: t5.padPos, text: 'Build a cannon: huge blasts', unlock: reveal(t5) },
      { id: 'b5', title: 'CONVEYOR', cost: 150, at: V(30.2, -4.5), text: 'Conveyor to the cannon', unlock: reveal(b5) },
      miner('miner5', 4, 200, -3.3, 7.9),
      { id: 'cutter3', title: 'WOODCUTTER', cost: 190, at: V(14, 8.2), text: 'Hire a third woodcutter', unlock: (i) => this.hireCutter(2, i) },
      { id: 't6', title: 'BALLISTA', cost: 220, at: t6.padPos, text: 'Build a second ballista', unlock: reveal(t6) },
      { id: 'b6', title: 'CONVEYOR', cost: 180, at: V(33, -4.2), text: 'Conveyor to the ballista', unlock: reveal(b6) },
      { id: 'helper3', title: 'HIRE HELPER', cost: 200, at: V(32.2, 3.8), text: 'Hire a helper for the Stone Yard', unlock: (i) => this.hire(2, i) },
      archer('archer5', a5, 220),
      { id: 'wood3', title: 'STONE WALL', cost: 320, at: V(34.5, 1.0), text: 'Rebuild the fence in stone', unlock: (i) => this.upgradeWood(3, i) },
      { id: 'gatehouse', title: 'GATEHOUSE', cost: 280, at: V(2.6, 4.4), text: 'Build a stone gatehouse: villagers earn half as much again', unlock: (i) => this.buildGate(i) },
      { id: 'tar3', title: 'TAR PIT', cost: 200, at: V(38.6, -5.0), text: 'Tar pit in front of the Stone Yard', unlock: (i) => this.pourTar(2, i) },
      {
        id: 'power', title: 'HEAVY AMMO', cost: 300, at: V(31.8, 0.4), text: 'Every weapon hits 50% harder',
        unlock: (i) => {
          this.powerK = 1.5;
          if (!i) this.hud.showBanner('HEAVY AMMO!', 'Every weapon hits harder');
        },
      },
      boss('boss3', 3, 'Level 3: the Stone Yard horde is coming!', 24),
    ];
    const L4: Quest[] = [
      { id: 'expand3', title: 'THE OUTPOST', cost: 400, at: V(39.4, -1.0), text: 'Open the Outpost', unlock: (i) => this.openYard(3, i) },
      { id: 'press3', title: 'BRICK PRESS', cost: 260, at: V(43, 2.2), text: 'Build a third brick press', unlock: reveal(press3) },
      { id: 't7', title: 'FLAMETHROWER', cost: 320, at: t7.padPos, text: 'Build a flamethrower: burns everything close', unlock: reveal(t7) },
      { id: 'b7', title: 'CONVEYOR', cost: 200, at: V(46.2, -4.5), text: 'Conveyor to the flamethrower', unlock: reveal(b7) },
      miner('miner6', 5, 300, 3.3, 7.9),
      { id: 'helper4', title: 'HIRE HELPER', cost: 260, at: V(48.5, 3.8), text: 'Hire a helper for the Outpost', unlock: (i) => this.hire(3, i) },
      { id: 't8', title: 'CANNON', cost: 360, at: t8.padPos, text: 'Build a second cannon', unlock: reveal(t8) },
      { id: 'b8', title: 'CONVEYOR', cost: 240, at: V(49, -4.2), text: 'Conveyor to the cannon', unlock: reveal(b8) },
      archer('archer6', a6, 280),
      { id: 'spikes2', title: 'STEEL SPIKES', cost: 380, at: V(54.6, -5.2), text: 'Steel spikes: deadlier stakes', unlock: (i) => this.setSpikes(2, i) },
      { id: 'towers', title: 'CASTLE TOWERS', cost: 420, at: V(51.6, 1.0), text: 'Stone towers on the wall corners: the wall holds a quarter more', unlock: (i) => this.buildTowers(i) },
      {
        id: 'reload', title: 'FAST RELOAD', cost: 420, at: V(47.8, 0.4), text: 'Every weapon fires faster',
        unlock: (i) => {
          this.reloadK = 0.65;
          if (!i) this.hud.showBanner('FAST RELOAD!', 'Every weapon fires faster');
        },
      },
      { id: 'tar4', title: 'TAR PIT', cost: 260, at: V(54.6, -1.0), text: 'Tar pit in front of the Outpost', unlock: (i) => this.pourTar(3, i) },
      boss('boss4', 4, 'Final level: the Giant Horde!', 40),
      {
        id: 'end', text: 'You won! The fort is safe',
        start: () => {
          this.hud.showBanner('YOU WON!', 'All four levels held. The horde is beaten', 5);
          setTimeout(() => this.tellChapter(4), 4500);
          this.sfx.build();
          for (let i = 0; i < 6; i++) this.fx.emit(this.pos.clone().setY(1.5), [0xffd34a, 0x5bbcf0, 0xff7417][i % 3], 20, 6, 1.2, 1.3, -10, 8);
        },
      },
    ];
    [L1, L2, L3, L4].forEach((L, i) => L.forEach((q) => (q.lvl = i + 1)));
    return [...L1, ...L2, ...L3, ...L4];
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

  private reveal(o: Thrower | Belt | Furnace | Press, instant: boolean) {
    const objs: THREE.Object3D[] =
      o instanceof Thrower ? (o.type === 'archer' ? [o.model.group] : [o.model.group, o.pad]) : o instanceof Belt ? [o.group] : o instanceof Press ? [o.model.group, o.pad] : [o.model.group, o.inPad, o.outPad];
    o.active = true;
    for (const g of objs) {
      g.visible = true;
      if (!instant) this.popIn(g);
    }
    if (o instanceof Belt) o.src.belts.push(o);
    if (!instant) {
      const p = o instanceof Belt ? o.pts[1] : o.pos;
      this.fx.emit(V(p.x, p.z, 0.6), 0xffe37a, 26, 5, 0.9, 1.3, -12, 6);
    }
  }

  /** Open the next area: it joins onto the fort and the horde spreads along its fence. */
  private openYard(k: number, instant: boolean) {
    this.world.openYard(k);
    this.horde.maxX = YARDS[k][1] - 0.4;
    // the east tower moves out to the new east wall
    if (k >= 1) {
      const t = this.eastTower, x = YARDS[k][1] - 1.1;
      t.pos.x = t.padPos.x = x;
      t.model.group.position.x = x;
      t.pad.position.x = x;
      t.up.group.position.x = x + 2;
    }
    this.coinPads[k].active = true;
    if (!instant) {
      this.hud.showBanner(`LEVEL ${k + 1}: ${YARD_NAMES[k]}`, 'A new area joins the fort', 3);
      const [a, b] = YARDS[k];
      for (let i = 0; i < 40; i++) this.fx.emit(V(rand(a + 1, b - 1), rand(-33, 5)), 0xb5bcc6, 3, 3, 0.8, 2.5, 4, 5);
      for (let i = 0; i < 40; i++) this.horde.spawn();
    }
  }

  private pourTar(k: number, instant: boolean) {
    this.world.addTar(k);
    const [a, b] = YARDS[k];
    this.horde.slow.push({ x0: a, x1: b, z0: -15.9, z1: -12.2 });
    if (!instant) {
      this.hud.showBanner('TAR PIT!', 'Zombies wading through it slow to a crawl');
      this.fx.emit(V((a + b) / 2, -14, 0.4), 0x1d1712, 30, 4, 0.9, 1.6, -12, 4);
    }
  }

  private setSpikes(level: number, instant: boolean) {
    const f = this.world.fence;
    f.spikeLevel = level;
    f.refresh();
    this.spikeDps = [0, 0.6, 1.6][level];
    if (!instant) this.hud.showBanner(level === 1 ? 'SPIKES!' : 'STEEL SPIKES!', 'Zombies pushing on the fence get stabbed');
  }

  private levelDone(lvl: number, instant: boolean) {
    this.bossLive = false;
    this.bossCleared = false;
    if (instant || lvl >= 4) return;
    this.hud.showBanner(`LEVEL ${lvl} COMPLETE!`, `Next: ${YARD_NAMES[lvl]}`, 3.4);
    setTimeout(() => this.tellChapter(lvl), 3600);
    for (let i = 0; i < 5; i++) this.fx.emit(this.pos.clone().setY(1.5), [0xffd34a, 0x5bbcf0, 0x59d36b][i % 3], 18, 6, 1.2, 1.3, -10, 8);
  }

  private popIn(o: THREE.Object3D) {
    o.scale.setScalar(0.01);
    this.pops.push({ o, t: 0 });
  }

  /** A boss quest: the next wave is the level's big horde, and it comes soon. */
  private startBoss(lvl: number) {
    const at = BOSS_WAVE[lvl - 1];
    if (this.wave + 1 < at) {
      this.hud.showBanner(`HOLD OUT UNTIL WAVE ${at}`, `Then the ${lvl === 4 ? 'giant horde' : `level ${lvl} horde`} comes. Build up while you can`, 3.4);
      return;
    }
    if (!this.inWave) this.calm = Math.min(this.calm, 8);
    this.hud.showBanner(lvl === 4 ? 'THE GIANT HORDE IS COMING' : `LEVEL ${lvl} HORDE IS COMING`, 'Load every weapon', 3);
  }

  /** The level's big horde, if the next wave is it: each level needs enough waves held first. */
  private hordeDue(next = this.wave) {
    const lvl = this.quest.boss;
    return lvl && next >= BOSS_WAVE[lvl - 1] ? lvl : 0;
  }

  private openQuarry(instant: boolean) {
    this.quarryOn = true;
    this.qbelt.active = true;
    this.qbelt.group.visible = true;
    this.hireMiner(0, instant);
    if (!instant) {
      this.popIn(this.qbelt.group);
      this.hud.showBanner('QUARRY BOUGHT!', 'Miners dig stone and the belt carries it to the press', 3);
    }
  }

  private openLumber(instant: boolean) {
    this.lumberOn = true;
    this.world.lumber.visible = true;
    this.hireCutter(0, instant);
    if (!instant) {
      this.popIn(this.world.lumber);
      this.hud.showBanner('LUMBER CAMP!', 'Logs become spears: archers hit animals three times harder', 3.2);
    }
  }

  private hireCutter(i: number, instant: boolean) {
    const c = this.cutters[i];
    c.active = true;
    c.rig.root.visible = true;
    if (!instant) {
      this.popIn(c.rig.root);
      this.hud.showBanner('WOODCUTTER HIRED!', 'More logs for spears');
      this.fx.emit(V(c.x, c.z, 1), 0xb8322a, 20, 4, 0.8, 1.2, -10, 5);
    }
  }

  /** Woodcutters walk to a standing tree, chop it down, and the log goes to the sawmill. */
  private updateLumber(dt: number) {
    const W = this.world;
    // trees: shake when hit, topple when felled, grow back later
    for (const tr of W.grove) {
      if (tr.shake > 0) {
        tr.shake = Math.max(0, tr.shake - dt);
        tr.g.rotation.x = Math.sin(tr.shake * 60) * tr.shake * 0.15;
      }
      if (tr.fall > 0) {
        tr.fall += dt;
        const k = Math.min(1, tr.fall / 1.3);
        tr.g.rotation.z = k * k * 1.5;
        if (tr.fall > 2.6) {
          tr.fall = 0;
          tr.g.visible = false;
          tr.regrow = 50;
        }
      } else if (tr.regrow > 0) {
        tr.regrow -= dt;
        if (tr.regrow <= 0) {
          tr.g.visible = true;
          tr.g.rotation.set(0, 0, 0);
          tr.g.scale.setScalar(0.2);
        }
      } else if (!tr.up && tr.g.visible) {
        const s = Math.min(1, tr.g.scale.x + dt * 0.12);
        tr.g.scale.setScalar(s);
        if (s >= 1) {
          tr.up = true;
          tr.hp = 5;
        }
      }
    }
    if (!this.lumberOn) return;
    for (const c of this.cutters) {
      if (!c.active) continue;
      const r = c.rig;
      let tr = W.grove[c.tree];
      if (!tr || !tr.up) {
        if (tr) tr.claimed = false;
        let best = -1, bd = 1e9;
        W.grove.forEach((q, i) => {
          if (!q.up || q.claimed) return;
          const d = Math.hypot(q.x - c.x, q.z - c.z);
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        c.tree = best;
        tr = W.grove[best];
        if (tr) tr.claimed = true;
      }
      if (!tr) {
        animateRig(r, c.st, 0, 2, false, dt);
        continue;
      }
      const sx = tr.x - 1.05, sz = tr.z + 0.45;
      const dx = sx - c.x, dz = sz - c.z, d = Math.hypot(dx, dz);
      if (d > 0.08) {
        const step = Math.min(d, 1.7 * dt);
        c.x += (dx / d) * step;
        c.z += (dz / d) * step;
        r.root.position.set(c.x, 0, c.z);
        r.root.rotation.y = dampAngle(r.root.rotation.y, Math.atan2(dx, dz), 8, dt);
        r.work = 0;
        animateRig(r, c.st, 1.7, 2, false, dt);
        r.armR.rotation.x = -0.4;
        continue;
      }
      r.work = 0.6;
      animateRig(r, c.st, 0, 2, false, dt);
      r.root.rotation.y = dampAngle(r.root.rotation.y, Math.atan2(tr.x - c.x, tr.z - c.z), 8, dt);
      c.t += dt * 0.6;
      const ph = c.t % 1;
      // wind up over the shoulder, swing hard into the trunk
      r.armR.rotation.x = ph < 0.55 ? -0.4 - (ph / 0.55) * 2.3 : ph < 0.68 ? -2.7 + ((ph - 0.55) / 0.13) * 2.4 : -0.3 - (1 - ph) * 0.3;
      r.armR.rotation.z = -0.5;
      r.armL.rotation.x = r.armR.rotation.x * 0.8;
      r.body.rotation.y = ph > 0.55 && ph < 0.8 ? -0.35 : 0.2;
      const hits = Math.floor(c.t - 0.68);
      if (hits > c.hits) {
        c.hits = hits;
        tr.hp--;
        tr.shake = 0.3;
        this.fx.emit(V(tr.x, tr.z - 0.25, 0.6), 0xd8b07a, 5, 2.5, 0.5, 0.9, -14, 3);
        if (this.running && Math.hypot(this.pos.x - c.x, this.pos.z - c.z) < 10) this.sfx.chip();
        if (tr.hp <= 0) {
          tr.up = false;
          tr.claimed = false;
          tr.fall = 0.001;
          // the log rolls off to the sawmill
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 10), mat(0x7b5232, 0.9));
          log.rotation.x = Math.PI / 2;
          log.position.set(tr.x, 0.4, tr.z);
          this.scene.add(log);
          this.fly(log, () => V(W.lumber.position.x - 2.1, W.lumber.position.z, 0.4), 1.1, 1.8, () => {
            log.removeFromParent();
            this.wood++;
          }, 1.2);
        }
      }
    }
    // the sawmill turns each log into four spears
    W.setLogs(this.wood);
    const working = this.wood > 0 && this.spears < 400;
    if (working) {
      this.sawT += dt;
      W.saw.rotation.x += dt * 30;
      if (this.sawT > 2.4) {
        this.sawT = 0;
        this.wood--;
        this.spears += 4;
        this.fx.emit(V(W.lumber.position.x, W.lumber.position.z, 0.9), 0xe8c890, 8, 3, 0.5, 0.8, -12, 3);
      }
    }
  }

  private hireMiner(i: number, instant: boolean) {
    const m = this.miners[i];
    m.active = true;
    m.rig.root.visible = true;
    if (!instant) {
      this.popIn(m.rig.root);
      this.hud.showBanner('MINER HIRED!', 'More stone for the presses');
      this.fx.emit(V(m.x, m.z, 1), 0x2f6fd6, 20, 4, 0.8, 1.2, -10, 5);
    }
  }

  /** Miners swing at the rock; each strike cuts a block of stone onto the belt. */
  private updateMiners(dt: number) {
    if (!this.quarryOn) return;
    for (const m of this.miners) {
      if (!m.active) continue;
      const working = this.reserve > 0;
      if (working) m.t += dt * this.pickK;
      const ph = m.t % 1;
      const r = m.rig;
      // raise the pick, bring it down hard, recover
      const ax = !working ? -0.2 : ph < 0.55 ? -0.3 - (ph / 0.55) * 2.5 : ph < 0.68 ? -2.8 + ((ph - 0.55) / 0.13) * 2.6 : -0.2 - (1 - ph) * 0.2;
      r.armR.rotation.x = ax;
      r.armL.rotation.x = ax * 0.9;
      r.work = working ? this.pickK : 0;
      if (r.mix) animateRig(r, m.st, 0, 2, false, dt);
      r.armL.rotation.z = -0.35;
      r.elbowR.rotation.x = r.elbowL.rotation.x = -0.3;
      r.body.rotation.x = ph > 0.55 && ph < 0.8 && working ? 0.28 : 0.05;
      const hits = Math.floor(m.t - 0.68);
      if (hits > m.hits) {
        m.hits = hits;
        if (this.reserve <= 0) continue;
        this.reserve--;
        this.fx.emit(V(m.x, m.z + 1.1, 0.5), 0xb9b0a1, 4, 2.5, 0.5, 1, -14, 3);
        if (this.running && Math.hypot(this.pos.x - m.x, this.pos.z - m.z) < 9) this.sfx.chip();
        if (Math.random() < 0.08) {
          // a lump of iron ore: goes to the ore pile by the board
          const ore = itemMesh('iron');
          ore.position.set(m.x, 0.9, m.z + 0.5);
          this.scene.add(ore);
          this.fly(ore, () => V(-8.4, 8.6, 0.3), 0.6, 1.6, () => {
            ore.removeFromParent();
            this.iron++;
            this.fx.emit(V(-8.4, 8.6, 0.4), 0xd9773a, 4, 2, 0.4, 0.8, -10, 2);
          });
          continue;
        }
        const st = itemMesh('stone');
        st.position.set(m.x, 0.9, m.z + 0.5);
        this.scene.add(st);
        const sAt = 6.8 - m.x;
        this.fly(st, () => V(m.x, 12.8, 0.3), 0.35, 1.0, () => {
          st.rotation.set(0, 0, 0);
          this.qbelt.pushAt('stone', st, sAt);
        });
      }
    }
    // the reserve: shown on the board, shrinking the mound, and a deeper dig when it runs low
    this.world.setReserve(this.reserve, true);
    const size = [10000, 100000, 1000000][this.digTier];
    this.world.setMound(Math.min(1, this.reserve / size));
    const low = this.reserve < size * 0.1 && this.digTier < 2;
    if (low && !this.dig.group.visible) {
      this.dig.cost = [200, 700][this.digTier];
      this.dig.paid = 0;
      this.dig.done = false;
      this.dig.draw(true);
      this.dig.group.visible = true;
      this.popIn(this.dig.group);
    }
    if (this.reserve <= 0 && !this.emptyWarned) {
      this.emptyWarned = true;
      this.hud.showBanner('THE QUARRY IS EMPTY!', this.digTier < 2 ? 'Pay to dig deeper' : 'Every last stone has been dug out', 3);
    }
  }

  private digDeeper() {
    this.digTier++;
    this.reserve += [10000, 100000, 1000000][this.digTier];
    this.emptyWarned = false;
    this.hud.showBanner('DUG DEEPER!', `${[10000, 100000, 1000000][this.digTier].toLocaleString('en-US')} more stone to mine`, 3);
    for (let i = 0; i < 20; i++) this.fx.emit(V(rand(-6, 6), rand(15, 20), 1), 0xa39a8c, 3, 4, 0.9, 1.5, -10, 6);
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

  launch(k: Kind, m: THREE.Mesh | null, th: Thrower, t: Zed) {
    const fire = k === 'fire', P = this.powerK * th.power;
    let spear = false;
    const aimer = th.model.turret ?? th.model.group;
    aimer.updateWorldMatrix(true, true);
    const from = aimer.localToWorld(th.model.muzzle.clone());
    const dist = Math.hypot(t.x - th.pos.x, t.z - th.pos.z);
    let proj: THREE.Object3D = m!, dur: number, h: number, dmg: number, r: number;
    if (th.type === 'archer') {
      spear = this.spears > 0;
      if (spear) this.spears--;
      proj = arrowMesh();
      if (spear) proj.scale.set(1.5, 1.5, 1.7);
      dur = 0.22 + dist * 0.016;
      h = 0.8 + dist * 0.05;
      dmg = (spear ? 2.5 : 1) * P;
      r = 0.4;
      this.scene.add(proj);
      this.sfx.twang();
    } else if (th.type === 'catapult') {
      this.scene.attach(m!);
      dur = 0.35 + dist * 0.016;
      h = 2.2 + dist * 0.16;
      dmg = (fire ? 3 : 1) * P;
      r = fire ? 1.9 : 0.75;
      this.sfx.throw();
    } else {
      // the brick is the ammo: it goes into the breech and a bolt or ball comes out
      m!.removeFromParent();
      if (th.type === 'ballista') {
        proj = boltMesh();
        dur = 0.16 + dist * 0.011;
        h = 0.5;
        dmg = (fire ? 4 : 2) * P;
        r = 0.45;
        this.sfx.twang();
      } else {
        proj = cannonBall(fire);
        dur = 0.55 + dist * 0.02;
        h = 3 + dist * 0.13;
        dmg = (fire ? 7 : 4) * P;
        r = fire ? 3.2 : 2.5;
        this.sfx.boom();
        this.shake = Math.max(this.shake, 0.18);
        this.vfx.muzzle(from);
      }
      this.scene.add(proj);
    }
    // lead the target a little
    const lead = t.inside ? 0.4 : 1;
    const to = V(t.x + Math.sin(t.yaw) * t.speed * dur * lead * 0.6, t.z + Math.cos(t.yaw) * t.speed * dur * lead * 0.6, 0.2);
    if (t.inside) to.z = Math.min(to.z, 9);
    else if (t.side === 0) to.z = Math.min(to.z, this.horde.fenceZ - 0.3);
    else if (t.side === 1) to.x = Math.min(to.x, WEST_X - 0.3);
    else to.x = Math.max(to.x, this.horde.eastX + 0.3);
    proj.position.copy(from);
    t.incoming += dmg;
    this.shots.push({ m: proj, from, to, t: 0, dur, h, k, target: t, w: th.type, th, dmg, r, spear });
  }

  private impact(s: Shot) {
    s.target.incoming = Math.max(0, s.target.incoming - s.dmg);
    const fire = s.k === 'fire';
    let dead: Zed[];
    if (s.w === 'ballista') {
      // the bolt carries on through everything in its path
      const dx = s.to.x - s.th.pos.x, dz = s.to.z - s.th.pos.z, d = Math.hypot(dx, dz) || 1;
      dead = this.horde.hitLine(s.th.pos.x, s.th.pos.z, s.to.x + (dx / d) * 3.5, s.to.z + (dz / d) * 3.5, 0.4, s.dmg, this.vs(s.w, s.k, false));
      this.fx.emit(s.to, 0x9b6b3d, 5, 2.5, 0.5, 0.8, -14, 3);
      this.vfx.dust(s.to, 3, 0.8);
    } else {
      dead = this.horde.hitAt(s.to.x, s.to.z, s.r, s.dmg, this.vs(s.w, s.k, !!s.spear));
      if (s.w === 'cannon') {
        this.fx.emit(s.to, 0x8a6b4a, 14, 5, 0.9, 1.1, -14, 7);
        this.vfx.explosion(s.to, fire ? 1.25 : 1);
        this.shake = Math.max(this.shake, 0.12);
      } else if (s.w === 'archer') {
        this.vfx.blood(s.to.clone().setY(1), 3, 0.6);
      } else {
        this.fx.emit(s.to, 0xd9452e, fire ? 4 : 6, 3.5, 0.6, 0.8, -16, 4);
        if (fire) {
          this.vfx.fire(s.to, 10, 1.1);
          this.vfx.smoke(s.to.clone().setY(0.5), 3, 1.2, 0.3);
          this.vfx.burn(s.to.x, s.to.z, 1.6);
        } else this.vfx.dust(s.to, 5, 1.1);
      }
    }
    s.m.removeFromParent();
    if (s.w !== 'archer') this.sfx.thud();
    for (const z of dead) this.dropCoins(z);
  }

  /**
   * What works on what: spears tear into animals, fire burns the walking dead, and bosses and
   * bears shrug off light weapons (only cannons and ballistas hit them at full strength).
   */
  private vs(w: WType, k: Kind, spear: boolean) {
    return (q: Zed) => {
      const beast = q.kind >= ZKind.Dog;
      let m = 1;
      if (spear && beast) m *= 3;
      if (k === 'fire' && !beast) m *= 1.4;
      if (q.boss || q.kind === ZKind.Bear) {
        const heavy = w === 'cannon' || w === 'ballista' || (spear && q.kind === ZKind.Bear);
        if (!heavy) m *= Math.max(0.35, 1 - this.wave * 0.07);
      }
      return m;
    };
  }

  /** Flamethrower: burns everything in a cone in front of it. */
  spray(th: Thrower, dt: number) {
    const fx = -Math.sin(th.aim), fz = -Math.cos(th.aim);
    const dead = this.horde.hitCone(th.pos.x, th.pos.z, fx, fz, th.range, 0.93, (th.hot ? 5 : 3.2) * this.powerK * th.power * dt, this.vs('flamer', th.hot ? 'fire' : 'brick', false));
    for (const z of dead) this.dropCoins(z);
    th.model.group.updateWorldMatrix(true, true);
    const from = th.model.group.localToWorld(th.model.muzzle.clone());
    this.vfx.flame(from, fx, fz, 11);
    this.sfx.flame();
  }

  private dropCoins(z: Zed) {
    this.stats.kills++;
    if (z.kind !== ZKind.Bear) this.vfx.blood(tmp3.set(z.x, 1.1 * z.scale, z.z), z.boss ? 18 : 6, z.boss ? 2 : 1);
    if (z.boss) this.vfx.explosion(tmp3.set(z.x, 0.3, z.z), 1.4);
    // a boss pays out big, and more each wave
    const value = z.boss ? 150 + this.wave * 25 : z.kind === ZKind.Giant ? 60 : z.kind === ZKind.Bear ? 15 : z.kind === ZKind.Brute ? 8 : z.kind === ZKind.Wolf ? 5 : z.kind === ZKind.Dog ? 3 : 2;
    // the coins fly straight to you
    const n = Math.min(value, z.boss ? 18 : z.kind === ZKind.Walker || z.kind === ZKind.Dog ? 2 : 5);
    if (z.boss) this.hud.showBanner('BOSS DOWN', `+${value} coins`, 2.2);
    const busy = this.flyers.length > 220 && !z.boss;
    const get = (v: number) => {
      this.wallet += v;
      this.stats.collected += v;
      this.sfx.coin();
    };
    for (let i = 0; i < n; i++) {
      const v = Math.floor(value / n) + (i < value % n ? 1 : 0);
      if (busy) {
        get(v);
        continue;
      }
      const m = itemMesh('coin');
      m.position.set(z.x + rand(-0.3, 0.3), 0.4, z.z + rand(-0.3, 0.3));
      this.scene.add(m);
      const d = Math.hypot(this.pos.x - z.x, this.pos.z - z.z);
      this.fly(m, () => this.pos.clone().setY(1.3), 0.6 + Math.min(1, d / 30) + rand(0, 0.2), 4.2, () => {
        m.removeFromParent();
        get(v);
      }, 0.25 + i * 0.06);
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
    // the south gate pulls you through when you walk at it, from either side
    const ax = Math.abs(this.pos.x);
    const goingOut = this.pos.z > 2.8 && this.pos.z < 6.2 && this.vel.z > 0.4;
    const comingIn = this.pos.z > 5.8 && this.pos.z < 8.2 && this.vel.z < -0.4;
    if (ax < 7 && ax > 0.4 && (goingOut || comingIn)) this.pos.x = damp(this.pos.x, 0, 7, dt);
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
    return YARDS[this.world.open - 1][1] - 0.45;
  }

  private collide(p = this.pos) {
    if (p.z > 6.05) {
      // out in the quarry
      p.x = clamp(p.x, -9.4, this.lumberOn ? 16.6 : 9.4);
      p.z = clamp(p.z, 6.05, p.x > 10 ? 12.2 : 12.3);
      if (p.z < 6.7 && Math.abs(p.x) > 1.5) p.z = 6.7;
    } else {
      p.x = clamp(p.x, -8.55, this.yardMaxX());
      // the south gate is the way out
      p.z = clamp(p.z, -11.4, Math.abs(p.x) < 1.5 ? 6.5 : 5.45);
    }
    const solids: [THREE.Vector3, number][] = [];
    for (const pr of this.presses) if (pr.active) solids.push([pr.pos, 1.45]);
    if (this.furnace.active) solids.push([this.furnace.pos, 1.5]);
    if (this.lumberOn) solids.push([this.world.lumber.position, 1.5]);
    if (this.scoutPost) solids.push([this.scoutPost.position, 1.0]);
    if (this.world.gatehouse) for (const t of GATE_TOWERS) solids.push([t, 1.5]);
    for (const t of this.throwers) if (t.active) solids.push([t.pos, t.type === 'archer' ? 0.85 : 1.1]);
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

  /* ---------------------------------------------------------------- castle, scouts and people */

  private tellChapter(i: number) {
    const c = CHAPTERS[i];
    if (c) this.hud.showStory(c.tag, c.title, c.text);
  }

  /** A tall lookout of poles with a thatched roof and a flag, in the first yard. */
  private buildScout(instant: boolean) {
    if (this.scoutPost) return;
    const g = new THREE.Group();
    const wood = mat(0x7a4f2c, 0.85), dark = mat(0x5a3a22, 0.9);
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.2, 8), dark);
      p.position.set(x * 0.85, 2.1, z * 0.85);
      p.rotation.set(z * 0.05, 0, -x * 0.05);
      p.castShadow = true;
      g.add(p);
    }
    for (const y of [1.2, 2.4]) {
      for (const [x, z, ry] of [[0, -0.52, 0], [0, 0.52, 0], [-0.52, 0, Math.PI / 2], [0.52, 0, Math.PI / 2]] as const) {
        const b = new THREE.Mesh(rbox(1.1, 0.08, 0.08, 0.02), wood);
        b.position.set(x, y, z);
        b.rotation.y = ry;
        g.add(b);
      }
    }
    const deck = new THREE.Mesh(rbox(1.5, 0.12, 1.5, 0.03), wood);
    deck.position.y = 3.5;
    deck.castShadow = true;
    g.add(deck);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.9, 4), mat(0xb59a5a, 0.95));
    roof.position.y = 4.65;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.4, 6), dark);
    pole.position.y = 5.6;
    g.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), new THREE.MeshStandardMaterial({ color: 0xd9452e, roughness: 0.8, side: THREE.DoubleSide }));
    flag.position.set(0.36, 6.05, 0);
    flag.name = 'flag';
    g.add(flag);
    // the lookout, watching the valley
    const rig = buildWorker(HELPER);
    rig.root.position.y = 3.56;
    rig.root.rotation.y = Math.PI;
    g.add(rig.root);
    g.userData.rig = rig;
    g.userData.walk = 0;
    g.position.set(7.2, 0, 4.4);
    this.scene.add(g);
    this.scoutPost = g;
    if (!instant) {
      this.popIn(g);
      this.hud.showBanner('SCOUT POST BUILT!', 'The scout reports each wave and spots survivors', 3);
    }
  }

  private buildGate(instant: boolean) {
    const g = buildGatehouse(this.world, this.scene);
    if (g && !instant) {
      this.popIn(g);
      this.shake = 0.3;
      this.vfx.dust(V(0, 6, 0.4), 12, 1.6);
      this.hud.showBanner('GATEHOUSE BUILT!', 'Villagers feel safe: they earn half as much again', 3);
    }
  }

  private buildTowers(instant: boolean) {
    this.world.fence.setTowers(true);
    if (!instant) {
      this.shake = 0.3;
      this.hud.showBanner('CASTLE TOWERS!', 'Every stretch of wall holds a quarter more', 3);
    }
  }

  /** What the next wave holds, as the scout sees it. */
  private scoutReport() {
    this.scoutSaid = true;
    const sides = [0];
    if (this.doneIds.has('tw')) sides.push(1);
    if (this.doneIds.has('te')) sides.push(2);
    const names = sides.map((k) => ['the north', 'the pond', 'the east'][k]);
    const from = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    const w = this.wave + 1, lvl = this.hordeDue(w);
    const n = lvl ? [90, 175, 245, 330][lvl - 1] : Math.min(260, 20 + w * 8 + (this.world.open - 1) * 20) + (w >= 4 ? Math.min(10, Math.floor((w - 2) / 2)) : 0);
    const extra = lvl ? ', the whole horde of this valley' : w >= 10 ? ', with a giant leading them' : w >= 4 ? ', bears among them' : '';
    const storm = w >= 3 && w % 3 === 0 ? ' A storm is coming with them.' : '';
    this.hud.showBanner('SCOUT REPORT', `About ${n} dead from ${from}${extra}.${storm}`, 4.5);
  }

  /** A survivor turns up out by the quarry. Walk to them and they follow you in through the gate. */
  private spawnSurvivor() {
    if (this.survivor || this.inWave) return;
    const spots = [V(-8.6, 11.6), V(8.6, 11.8), V(-8.5, 7.4), V(8.6, 7.3)];
    const pos = spots[this.rescues % spots.length].clone();
    const rig = buildWorker(HELPER);
    this.tint(rig, this.rescues);
    rig.root.position.copy(pos);
    this.scene.add(rig.root);
    // a pale shaft of light so they can be found
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.7, 9, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    beacon.position.set(pos.x, 4.5, pos.z);
    this.scene.add(beacon);
    const name = NAMES[this.rescues % NAMES.length];
    this.rescues++;
    this.survivor = { rig, pos, name, follow: false, st: { walk: 0 }, yaw: 0, beacon };
    this.hud.showBanner('SURVIVOR SPOTTED!', `The scout sees ${name} hiding by the quarry. Go out the south gate and bring them in`, 4.5);
  }

  /** Each person a slightly different shade, so the builder model does not look like one man many times over. */
  private tint(rig: Rig, i: number) {
    const shades = [0xffffff, 0xe6ecff, 0xfff0dc, 0xe8ffe8, 0xffe6e6, 0xf0e6ff];
    rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      (m.material as THREE.MeshStandardMaterial).color.setHex(shades[i % shades.length]);
    });
  }

  private addVillager(at: THREE.Vector3, rig?: Rig) {
    this.villagers++;
    // only a few walk about; the rest are busy indoors
    if (this.folk.length >= 8) {
      if (rig) this.scene.remove(rig.root);
      return;
    }
    if (!rig) {
      rig = buildWorker(HELPER);
      this.tint(rig, this.villagers);
      this.scene.add(rig.root);
    }
    this.folk.push({ rig, pos: at.clone(), to: at.clone(), st: { walk: 0 }, wait: rand(0, 3), yaw: 0 });
  }

  private updatePeople(dt: number) {
    // the scout's flag flaps; the lookout stands watch
    if (this.scoutPost) {
      const flag = this.scoutPost.getObjectByName('flag');
      if (flag) flag.rotation.y = Math.sin(this.time * 3) * 0.35;
      const r = this.scoutPost.userData.rig as Rig;
      animateRig(r, this.scoutPost.userData as { walk: number }, 0, 2, false, dt);
    }
    // villagers earn coins
    if (this.villagers > 0) {
      this.folkPay += dt;
      if (this.folkPay >= 10) {
        this.folkPay -= 10;
        this.wallet += this.villagers * 2 * (this.world.gatehouse ? 1.5 : 1);
      }
    }
    // they wander about the open yards
    for (const f of this.folk) {
      const d = tmp4.subVectors(f.to, f.pos).setY(0);
      const len = d.length();
      let sp = 0;
      if (len > 0.2) {
        sp = 1.3;
        d.multiplyScalar(Math.min(1, (sp * dt) / len));
        f.pos.add(d);
        f.yaw = dampAngle(f.yaw, Math.atan2(d.x, d.z), 8, dt);
        this.collide(f.pos);
      } else if ((f.wait -= dt) <= 0) {
        f.wait = rand(2, 7);
        f.to.set(rand(-7, this.yardMaxX() - 1), 0, rand(-7.5, 4.5));
      }
      animateRig(f.rig, f.st, sp, 2, false, dt);
      f.rig.root.position.copy(f.pos);
      f.rig.root.rotation.y = f.yaw;
    }
    const sv = this.survivor;
    if (!sv) return;
    (sv.beacon.material as THREE.MeshBasicMaterial).opacity = sv.follow ? 0 : 0.16 + Math.sin(this.time * 3) * 0.06;
    let sp = 0;
    if (!sv.follow) {
      if (this.pos.distanceTo(sv.pos) < 2.2) {
        sv.follow = true;
        this.hud.showBanner(`${sv.name.toUpperCase()} IS WITH YOU`, 'Lead them in through the south gate', 2.6);
      }
    } else {
      // keep a step behind you; outside, head for the gate before turning in
      const want = tmp4.copy(this.pos);
      if (sv.pos.z > 6 && this.pos.z < 6.4) want.set(0, 0, Math.abs(sv.pos.x) > 0.8 ? 7.4 : 4.5);
      const d = want.sub(sv.pos).setY(0);
      const len = d.length();
      if (len > 1.3) {
        sp = Math.min(6.2, 2 + len * 1.6);
        d.multiplyScalar(Math.min(1, (sp * dt) / len));
        sv.pos.add(d);
        sv.yaw = dampAngle(sv.yaw, Math.atan2(d.x, d.z), 10, dt);
        this.collide(sv.pos);
      }
      if (sv.pos.z < 4.8) {
        // safe inside: they join the fort
        const reward = 25 + 15 * this.world.open;
        this.wallet += reward;
        this.scene.remove(sv.beacon);
        this.addVillager(sv.pos, sv.rig);
        this.survivor = null;
        this.sfx.build();
        this.vfx.sparks(sv.pos.clone().setY(1.5), 14, 3, 0xffd34a);
        this.hud.showBanner('SURVIVOR RESCUED!', `${sv.name} joins the fort (+${reward} coins). Villagers earn coins for you`, 3.2);
        this.save();
        return;
      }
    }
    animateRig(sv.rig, sv.st, sp, 6, false, dt);
    sv.rig.root.position.copy(sv.pos);
    sv.rig.root.rotation.y = sv.yaw;
  }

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
      this.hud.showBanner(['', 'THICK LOGS!', 'IRON BANDS!', 'STONE WALL!'][level], 'The fence can take a lot more punishment');
      for (const s of this.world.fence.sections) {
        if (this.world.fence.shown.has(s.tag)) this.fx.emit(V((s.x0 + s.x1) / 2, this.horde.fenceZ, 0.8), [0, 0xc27e45, 0x5d646e, 0xa7a49b][level], 8, 3, 0.8, 1.2, -10, 4);
      }
    }
  }

  /** Where a helper's load is most needed: the furnace when it runs low (red bricks only), else the emptiest catapult. */
  private neediest(kind: Kind | null, from: THREE.Vector3) {
    const f = this.furnace;
    if (kind === 'brick' && f.active && f.input.count < 6 && from.distanceTo(f.inPos) < 22) return { st: f.input, at: f.inPos };
    let best: Thrower | null = null, bs = 1e9;
    for (const t of this.throwers) {
      if (!t.active || t.type === 'archer' || t.pile.room <= 0) continue;
      const sc = t.pile.count + from.distanceTo(t.padPos) * 0.5;
      if (sc < bs) {
        bs = sc;
        best = t;
      }
    }
    return best ? { st: best.pile, at: best.padPos } : null;
  }

  /** Helpers fetch bricks from the press (or fire bricks from the furnace) and keep the catapults full. */
  private updateHelpers(dt: number) {
    for (const h of this.helpers) {
      if (!h.active) continue;
      // leave a few bricks on the pile for the player
      // nearest pile with bricks to spare (a few are left on press piles for the player)
      let src: { st: Stack; at: THREE.Vector3 } | null = null;
      let bd = 1e9;
      for (const [st, at, min] of [
        ...this.presses.filter((pr) => pr.active).map((pr) => [pr.pile, pr.padPos, 3] as const),
        ...(this.furnace.active ? [[this.furnace.output, this.furnace.outPos, 0] as const] : []),
      ]) {
        const d = h.pos.distanceTo(at);
        if (st.count > min && d < bd) {
          bd = d;
          src = { st, at };
        }
      }
      let target: THREE.Vector3 = h.home;
      if (h.goal === 'get') {
        const mismatch = src && h.carry.count > 0 && src.st.top !== h.carry.top;
        if (h.carry.room === 0 || (h.carry.count > 0 && (!src || mismatch))) h.goal = 'give';
        else if (src) target = src.at;
      }
      if (h.goal === 'give') {
        if (!h.dest || h.dest.st.room === 0) h.dest = this.neediest(h.carry.top, h.pos);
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
          else h.dest = this.neediest(h.carry.top === 'brick' ? null : h.carry.top, h.pos);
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
    if (this.xferT < 0.04) return;
    this.xferT = 0;
    const p = this.pos;

    // pick up from piles
    const sources: Stack[] = [];
    for (const pr of this.presses) if (pr.active && near(p, pr.padPos)) sources.push(pr.pile);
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
      if (!t.active || t.type === 'archer' || !near(p, t.padPos) || t.pile.room <= 0) continue;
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
    if (this.dig.group.visible) pads.push(this.dig);
    for (const t of this.throwers) if (t.up.group.visible) pads.push(t.up);
    for (const bp of pads) {
      if (bp.done || !near(p, bp.pos, 1.0) || this.wallet < 1 || bp.needIron > this.iron) continue;
      const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 25)));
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

  /* ---------------------------------------------------------------- weapon upgrades */

  /** Price tiles are drawn on canvases: redraw them once the web font has arrived. */
  redrawPads() {
    for (const q of this.quests) q.pad?.draw(true);
    for (const t of this.throwers) t.up.draw(true);
    this.repair.draw(true);
    this.dig.draw(true);
  }

  private priceUp(t: Thrower) {
    const next = t.lvl + 1;
    t.up.cost = UP_BASE[t.type] * t.lvl;
    t.up.needIron = [0, 0, 0, 8, 20, 40][next] ?? 0;
    t.up.paid = 0;
    t.up.done = false;
    this.titleUp(t);
    t.up.draw(true);
  }

  private titleUp(t: Thrower) {
    const bp = t.up, next = t.lvl + 1;
    const title = bp.needIron > this.iron ? `LV${next}: NEED ${bp.needIron} IRON` : bp.needIron ? `LV${next} +${bp.needIron} IRON` : `UPGRADE LV${next}`;
    if (title !== bp.title) {
      bp.title = title;
      bp.draw(true);
    }
  }

  /** Stand next to a built weapon and an Upgrade button shows its price; nothing is spent until you tap it. */
  private updateUpPads() {
    let best: Thrower | null = null, bd = 3.6;
    for (const t of this.throwers) {
      t.up.group.visible = false;
      if (!t.active || t.lvl >= 5) continue;
      const d = Math.min(Math.hypot(this.pos.x - t.pos.x, this.pos.z - t.pos.z), t.type === 'archer' ? 99 : Math.hypot(this.pos.x - t.padPos.x, this.pos.z - t.padPos.z));
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    this.upT = this.running ? best : null;
    const t = this.upT;
    if (!t) {
      this.hud.setUpgrade(null, 0, 0, false);
      return;
    }
    const cost = t.up.cost, iron = t.up.needIron;
    this.hud.setUpgrade(`${WNAME[t.type]} \u00b7 Lv ${t.lvl + 1}`, cost, iron, this.wallet >= cost && this.iron >= iron);
  }

  private tryUpgrade() {
    const t = this.upT;
    if (!t) return;
    const cost = t.up.cost, iron = t.up.needIron;
    if (this.wallet < cost || this.iron < iron) {
      this.hud.showBanner(this.iron < iron ? 'NEED MORE IRON' : 'NOT ENOUGH COINS', this.iron < iron ? `${iron} iron from the quarry` : `${cost} coins`, 1.6);
      return;
    }
    this.wallet -= cost;
    this.upgradeWeapon(t, false);
  }

  private upgradeWeapon(t: Thrower, instant: boolean) {
    if (!instant) this.iron = Math.max(0, this.iron - t.up.needIron);
    t.lvl++;
    t.model.group.scale.setScalar(1 + (t.lvl - 1) * 0.05);
    // a level badge above the weapon
    if (!t.badge) {
      t.badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(128, 48, () => undefined), depthTest: false }));
      t.badge.scale.set(1.5, 0.56, 1);
      t.badge.renderOrder = 12;
      t.badge.position.set(t.pos.x, t.type === 'archer' ? 5.2 : 3.4, t.pos.z);
      this.scene.add(t.badge);
    }
    const tex = t.badge.material.map as THREE.CanvasTexture;
    const c = (tex.image as HTMLCanvasElement).getContext('2d')!;
    c.clearRect(0, 0, 128, 48);
    c.fillStyle = 'rgba(14, 16, 20, 0.8)';
    roundRect(c, 4, 4, 120, 40, 10);
    c.fill();
    c.fillStyle = '#e8a33d';
    c.font = "700 26px 'Barlow Condensed', 'Arial Narrow', sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('LV ' + t.lvl, 64, 26);
    tex.needsUpdate = true;
    if (t.lvl < 5) this.priceUp(t);
    else t.up.group.visible = false;
    if (!instant) {
      this.hud.showBanner(`${WNAME[t.type].toUpperCase()} LEVEL ${t.lvl}`, 'Hits harder, fires faster, reaches further', 2.2);
      this.fx.emit(t.pos.clone().setY(1.5), 0xffd34a, 30, 5, 0.9, 1.2, -10, 6);
      this.sfx.build();
      this.save();
    }
  }

  private buy(bp: BuyPad) {
    this.fx.emit(bp.pos.clone().setY(0.3), 0xffd34a, 30, 5, 0.9, 1.2, -12, 6);
    bp.group.visible = false;
    const up = this.throwers.find((t) => t.up === bp);
    if (up) {
      this.upgradeWeapon(up, false);
      return;
    }
    if (bp === this.repair) {
      this.fixFence();
      return;
    }
    if (bp === this.dig) {
      this.digDeeper();
      return;
    }
    // any goal's tile, not only the current one
    const q = this.quests.find((x) => x.pad === bp);
    if (q) this.completeQuest(false, q);
  }

  /* ---------------------------------------------------------------- fence */

  /** Zombies leaning on a section wear its wood down; the wood slowly recovers when left alone. */
  private updateFence(dt: number) {
    const h = this.horde, f = this.world.fence;
    const secs = f.sections.filter((q) => f.shown.has(q.tag));
    const press = new Map<Section, number>();
    for (const z of h.list) {
      if (z.dying || z.inside || z.side !== 0 || z.z < h.fenceZ - 1.2) continue;
      const sec = secs.find((q) => z.x >= q.x0 && z.x < q.x1);
      if (sec) press.set(sec, (press.get(sec) ?? 0) + (z.kind === ZKind.Giant ? 12 : z.kind === ZKind.Brute ? 3 : z.kind === ZKind.Bear ? 4 : z.kind === ZKind.Wolf ? 1.2 : z.kind === ZKind.Dog ? 0.8 : 1.3 * z.scale));
    }
    const armor = [1, 0.7, 0.45, 0.3][f.level];
    let changed = false;
    for (const sec of secs) {
      if (sec === f.broken) continue;
      const p = press.get(sec) ?? 0;
      const before = sec.hp;
      if (p > 5) {
        sec.hp -= (p - 5) * 1.1 * armor * dt;
        if (Math.random() < dt * (p - 5) * 0.25) {
          this.fx.emit(V(rand(sec.x0, sec.x1), h.fenceZ + 0.2, 0.8), 0xb8723d, 2, 2.5, 0.6, 0.9, -12, 3);
          this.sfx.creak();
        }
      } else if (p < 3 && sec.hp < sec.max) {
        // stone from the quarry patches the logs; without it they barely recover
        const fast = this.stone >= 1;
        const add = (fast ? 5 : 2) * dt;
        sec.hp += add;
        if (fast) {
          this.stoneUse += add / 12;
          if (this.stoneUse >= 1) {
            this.stoneUse -= 1;
            this.stone--;
          }
        }
      }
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
    // the repair tile appears right behind the hole
    this.repair.pos.set(clamp(x, -6, YARDS[this.world.open - 1][1] - 2.5), 0, -5.2);
    this.repair.group.position.copy(this.repair.pos);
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
    const used = Math.min(25, Math.floor(this.stone));
    this.stone -= used;
    this.hud.showBanner('FENCE REPAIRED', used ? `${used} stone used` : '', 1.8);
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
    if (this.running) this.updateWaves(dt);
    h.eastX = this.yardMaxX() + 0.45;
    h.climbable = this.world.fence.level < 3;
    h.update(dt, { pos: this.pos }, { maxX: this.yardMaxX() }, (z) => this.hitPlayer(z));
    // spikes stab anything leaning on the fence
    if (this.spikeDps > 0) {
      for (const z of h.list) {
        if (z.dying || !z.atFence || z.side !== 0) continue;
        z.hp -= this.spikeDps * dt;
        if (z.hp <= 0) {
          z.dying = 0.001;
          this.fx.emit(V(z.x, z.z, 0.8), 0x7a1f1a, 4, 2, 0.5, 0.9, -14, 3);
          this.dropCoins(z);
        }
      }
    }
  }

  /** Attacks come in waves with a break between them; each level ends with a big horde, and the last one ends the game. */
  private updateWaves(dt: number) {
    const h = this.horde;
    if (!this.inWave) {
      if (this.quest.id === 'end') return;
      this.calm -= dt;
      if (this.scoutPost && !this.scoutSaid && this.calm < 21 && this.calm > 4) this.scoutReport();
      if (this.calm <= 0) this.startWave();
      return;
    }
    if (this.waveLeft > 0) {
      this.spawnAcc += dt * 3.5;
      while (this.spawnAcc >= 1 && this.waveLeft > 0) {
        this.spawnAcc -= 1;
        this.waveLeft--;
        const w = this.wave;
        const brute = Math.min(0.22, 0.03 + w * 0.012);
        const dog = w >= 2 ? Math.min(0.25, 0.08 + w * 0.015) : 0;
        const wolf = w >= 3 ? Math.min(0.12, (w - 2) * 0.02) : 0;
        const r = Math.random();
        if (r < wolf) {
          // wolves hunt in packs of three
          const lead = this.spawnFoe(ZKind.Wolf);
          for (let k = 0; k < 2 && lead; k++) {
            const m = this.spawnFoe(ZKind.Wolf);
            if (m) {
              m.side = lead.side;
              m.rise = lead.rise;
              m.x = lead.side ? lead.x + rand(-1, 1) : clamp(lead.x + rand(-1.2, 1.2), h.minX + 0.5, h.maxX - 0.5);
              m.z = lead.z + rand(-1, 1);
              m.tx = lead.tx + rand(-1, 1);
            }
          }
        } else this.spawnFoe(r < wolf + dog ? ZKind.Dog : r < wolf + dog + brute ? ZKind.Brute : ZKind.Walker);
      }
    } else {
      // the wave is over when it is beaten, or after a minute (stragglers stay at the fence)
      this.waveT += dt;
      if (!h.list.some((z) => z.surge && !z.dying) || (this.waveT > 100 && !this.bossLive)) {
        for (const z of h.list) z.surge = false;
        this.endWave();
      }
    }
  }

  /** Storm light: dark sky, rain, lightning and thunder; and the water's ripples. */
  private updateWeather(dt: number) {
    this.storm += (this.stormTo - this.storm) * Math.min(1, dt * 0.35);
    const k = this.storm;
    if (k > 0.6 && Math.random() < dt * 0.12) {
      this.flash = 1;
      setTimeout(() => this.sfx.thunder(), 300 + Math.random() * 1500);
    }
    this.flash = Math.max(0, this.flash - dt * 5);
    const f = this.flash > 0.5 || (this.flash > 0.2 && this.flash < 0.35) ? this.flash : 0;
    this.light.intensity = 2.5 * (1 - 0.72 * k) + f * 3;
    this.hemi.intensity = 1.55 * (1 - 0.42 * k) + f * 2;
    this.renderer.toneMappingExposure = 1.05 - 0.17 * k;
    const sky = this.scene.background as THREE.Color;
    sky.copy(this.skyClear).lerp(this.skyStorm, k);
    if (f) sky.lerp(new THREE.Color(0xdfe8f5), f * 0.6);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(sky);
    fog.near = 55 - 30 * k;
    fog.far = 120 - 45 * k;
    this.vfx.rain = k;
    this.water.tick(this.time, k);
  }

  private startWave() {
    this.wave++;
    this.inWave = true;
    this.waveSides = [0];
    if (this.doneIds.has('tw')) this.waveSides.push(1);
    if (this.doneIds.has('te')) this.waveSides.push(2);
    this.waveT = 0;
    const lvl = this.hordeDue();
    if (lvl) {
      this.bossLive = true;
      const [n, brutes, big] = [[80, 7, 0], [150, 20, 1], [210, 30, 2], [280, 42, 4]][lvl - 1];
      // no boss before wave 10: an early level horde brings extra brutes instead
      const giants = this.wave >= 10 ? big : 0;
      for (let i = 0; i < brutes + (big - giants) * 4; i++) this.spawnFoe(ZKind.Brute);
      for (let i = 0; i < lvl * 3; i++) this.spawnFoe(ZKind.Bear);
      for (let i = 0; i < giants; i++) this.spawnBoss(250 + lvl * 300, i === 0);
      this.waveLeft = n;
      this.waveSize = n + brutes + (big - giants) * 4 + giants + lvl * 3;
      this.hud.showBanner(lvl === 4 ? 'THE GIANT HORDE!' : `LEVEL ${lvl} HORDE!`, 'Hold the fence', 3);
    } else {
      const open = this.world.open;
      this.waveLeft = Math.min(260, 20 + this.wave * 8 + (open - 1) * 20);
      this.waveSize = this.waveLeft;
      // from wave 10 every wave has its boss, and from wave 4 bears come too
      const boss = this.wave >= 10 ? 1 : 0;
      if (boss) this.spawnBoss(40 + this.wave * 40 + (open - 1) * 60, true);
      const bears = this.wave >= 4 ? Math.min(10, Math.floor((this.wave - 2) / 2)) : 0;
      for (let i = 0; i < bears; i++) this.spawnFoe(ZKind.Bear);
      this.waveSize += boss + bears;
      this.hud.showBanner(`WAVE ${this.wave}`, `From ${this.sideNames()}!`, 2.4);
    }
    // every third wave comes in with a storm
    this.stormTo = this.wave >= 3 && this.wave % 3 === 0 ? 1 : 0;
    this.sfx.alarm();
  }

  /** One member of a wave: every wave they are a little tougher and faster. */
  /** Which wall the next zombie goes for: the north always, the flanks once their towers stand. */
  private pickSide() {
    const s = this.waveSides;
    if (s.length === 1 || Math.random() < 0.5) return 0;
    return s[1 + Math.floor(Math.random() * (s.length - 1))];
  }

  private spawnFoe(kind: ZKind) {
    const z = this.horde.spawn(kind, true, false, this.pickSide());
    if (!z) return null;
    const w = Math.max(0, this.wave - 1);
    z.hp = z.maxHp = Math.ceil(z.hp * (1 + w * 0.1));
    z.speed *= Math.min(1.35, 1 + w * 0.02);
    return z;
  }

  /** A giant leading the wave: huge, tough, and worth a lot of coins. */
  private spawnBoss(hp: number, announce: boolean) {
    const z = this.horde.spawn(ZKind.Giant, true);
    if (!z) return;
    z.boss = true;
    z.hp = z.maxHp = hp;
    if (announce) this.bossZ = z;
  }

  private sideNames() {
    const n = this.waveSides.map((k) => ['the north', 'the pond', 'the east'][k]);
    return n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }

  private endWave() {
    this.inWave = false;
    this.calm = 30;
    if (this.bossLive) {
      this.bossCleared = true;
      return;
    }
    this.hud.showBanner(`WAVE ${this.wave} BEATEN!`, `Next wave in ${this.calm} seconds`, 2.4);
    this.scoutSaid = false;
    if (this.scoutPost && this.wave % 2 === 0 && !this.survivor) setTimeout(() => this.spawnSurvivor(), 3200);
  }

  /* ---------------------------------------------------------------- frame */

  update(dt: number) {
    this.time += dt;
    if (this.running) {
      this.movePlayer(dt);
      this.interact(dt);
    }
    for (const pr of this.presses) if (pr.active) pr.update(dt, this);
    this.world.update(dt);
    if (this.furnace.active) this.furnace.update(dt, this);
    for (const b of this.belts) if (b.active) b.update(dt, this);
    this.beltTex.offset.y -= dt * 5.2 * 1.4;
    for (const t of this.throwers) if (t.active) t.update(dt, this);
    this.updateHelpers(dt);
    this.updatePeople(dt);
    this.updateMiners(dt);
    this.updateLumber(dt);
    this.updateUpPads();
    if (this.qbelt.active) this.qbelt.update(dt, this);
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
    this.updateWeather(dt);
    this.vfx.update(dt, this.time, this.camera, this.camTarget);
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
      const prev = tmp.copy(s.m.position);
      s.m.position.lerpVectors(s.from, s.to, t);
      s.m.position.y += s.h * 4 * t * (1 - t);
      if (s.w === 'ballista' || s.w === 'archer') s.m.lookAt(prev);
      else {
        s.m.rotation.x += dt * 9;
        s.m.rotation.z += dt * 5;
      }
      if (s.k === 'fire' && s.w !== 'ballista' && s.w !== 'archer' && Math.random() < 0.8) this.vfx.ember(s.m.position);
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
    if (this.dig.group.visible && this.reserve <= 0) return this.dig.pos;
    const sv = this.survivor;
    if (sv && !this.inWave) return sv.follow ? (sv.pos.z > 5.6 ? tmp4.set(0, 0, 3) : null) : sv.pos;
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
    // in the yards look ahead at the horde; out in the quarry look at the miners
    const want = tmp3.set(this.pos.x + 0.3, 0, this.pos.z > 5 ? this.pos.z + 1.5 : Math.max(this.pos.z - 6, -16));
    if (!this.running) want.set(0 + Math.sin(this.time * 0.15) * 3, 0, -5);
    this.camTarget.x = damp(this.camTarget.x, want.x, 5, dt);
    this.camTarget.z = damp(this.camTarget.z, want.z, 5, dt);
    this.camera.position.copy(this.camTarget).add(off);
    this.camera.lookAt(this.camTarget);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.camera.position.x += rand(-1, 1) * this.shake;
      this.camera.position.y += rand(-1, 1) * this.shake;
    }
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
    const waitFor = q.boss && !this.bossLive ? BOSS_WAVE[q.boss - 1] : 0;
    const early = waitFor && this.wave + 1 < waitFor;
    const text = repairing ? 'The fence is broken: repair it!' : early ? `Hold out until wave ${waitFor}: then the ${q.boss === 4 ? 'giant horde' : `level ${q.boss} horde`} comes` : q.text;
    let prog: number | null = null;
    if (!repairing && q.cost && q.pad) prog = q.pad.paid / q.cost;
    if (!repairing && early) prog = clamp(this.wave / (waitFor - 1), 0, 1);
    if (!repairing && q.boss && this.bossLive && this.inWave) {
      const left = this.horde.list.filter((z) => z.surge && !z.dying).length + this.waveLeft;
      prog = clamp(1 - left / this.waveSize, 0, 1);
    }
    const lvl = q.lvl ?? 4;
    const wv = q.id === 'end' ? 'ALL WAVES BEATEN' : this.inWave ? `WAVE ${this.wave}` : `NEXT WAVE ${Math.ceil(this.calm)}s`;
    h.setLevel(`LEVEL ${lvl} · ${YARD_NAMES[lvl - 1]} · ${wv}`);
    if (q.id === 'end') h.setWave('ALL WAVES BEATEN', '', null, false);
    else if (this.inWave) {
      const left = this.horde.list.filter((z) => z.surge && !z.dying).length + this.waveLeft;
      h.setWave(q.boss && this.bossLive ? `LEVEL ${q.boss} HORDE` : `WAVE ${this.wave}`, `${left} left · ${this.waveSides.map((k) => ['north', 'west', 'east'][k]).join(' · ')}`, clamp(1 - left / Math.max(1, this.waveSize), 0, 1), false);
    } else {
      const sec = Math.ceil(this.calm);
      h.setWave(`WAVE ${this.wave + 1} IN ${sec}`, this.hordeDue(this.wave + 1) ? 'The level horde is next!' : 'Get the weapons loaded', 1 - this.calm / 30, sec <= 5);
      if (sec <= 5 && sec !== this.lastTick && this.running) {
        this.lastTick = sec;
        this.sfx.tick();
      }
    }
    h.setStone(this.stone, this.quarryOn ? this.reserve : null);
    h.setStock(this.iron, this.spears, this.villagers);
    const b = this.bossZ;
    if (b && (b.dying || !this.horde.list.includes(b))) this.bossZ = null;
    h.setBoss(this.bossZ ? this.bossZ.hp / this.bossZ.maxHp : null);
    h.setQuest(this.quests.filter((x) => x.lvl === lvl && this.doneIds.has(x.id)).length + 1, text, prog);
    const wood = this.woodPct();
    h.setFence(wood < 90 || this.horde.breach ? wood : null);

    // goal arrow
    const g = this.running ? this.goal() : null;
    const mk = this.marker;
    mk.arrow.visible = mk.ring.visible = !!g;
    if (g) {
      const over = this.quest.boss ? 0 : 1.1;
      mk.arrow.position.set(g.x, over + 0.6 + Math.abs(Math.sin(this.time * 3.5)) * 0.45, g.z);
      mk.arrow.rotation.y = this.time * 1.5;
      mk.arrow.visible = !this.quest.boss || repairing;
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
    if (this.qi === 0) {
      this.hud.showBanner('HOLD THE FORT', 'Feed the catapults, stop the horde', 2.8);
      setTimeout(() => this.tellChapter(0), 3000);
    }
    this.refreshPads();
  }

  /* ---------------------------------------------------------------- save */

  save() {
    const data = {
      v: 2, t: Date.now(), done: [...this.doneIds], wallet: Math.floor(this.wallet), kills: this.stats.kills,
      stone: this.stone, reserve: this.reserve, dig: this.digTier, wave: this.wave,
      iron: this.iron, wood: this.wood, spears: this.spears, lv: this.throwers.map((t) => t.lvl), folk: this.villagers,
    };
    Game.writeLocal(data);
    this.cloud.queue(data);
  }

  /** The save kept in this browser, or null. */
  static readLocal(): Record<string, unknown> | null {
    try {
      return JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      return null;
    }
  }

  static writeLocal(data: Record<string, unknown>) {
    try {
      localStorage.setItem(SAVE, JSON.stringify(data));
    } catch {
      /* no storage here: progress lasts this visit */
    }
  }

  private load() {
    let s: { v: number; qi?: number; done?: string[]; wallet: number; kills: number; stone?: number; reserve?: number; dig?: number; wave?: number; iron?: number; wood?: number; spears?: number; lv?: number[]; folk?: number } | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s) return;
    // saves from before helpers and wood upgrades listed progress by position
    const OLD = ['pick', 'load', 'cash', 'b1', 't2', 'b2', 'arms', 'press', 'expand', 'furnace', 'bake', 't3', 'b3', 't4', 'b4', 'boss', 'end'];
    const done = new Set(s.v === 1 ? OLD.slice(0, s.qi ?? 0) : s.v === 2 ? (s.done ?? []) : []);
    // saves from before levels: anyone already in the East Yard has beaten level 1
    if (done.has('expand')) done.add('boss1');
    // buildings added later to a level already beaten come free, so nobody is sent back a level
    for (const [id, after] of [['scout', 'boss'], ['gatehouse', 'boss3'], ['towers', 'boss4']]) if (done.has(after)) done.add(id);
    for (const q of this.quests) if (done.has(q.id)) this.completeQuest(true, q);
    if (done.has('load')) this.stats.delivered = 1;
    if (done.has('cash')) this.stats.collected = 1;
    this.wallet = s.wallet ?? 0;
    // nobody gets stuck short of the quarry
    if (!done.has('quarry')) this.wallet = Math.max(this.wallet, 15);
    this.stats.kills = s.kills ?? 0;
    this.stone = s.stone ?? 80;
    this.reserve = s.reserve ?? 10000;
    this.digTier = s.dig ?? 0;
    this.wave = s.wave ?? this.wave;
    this.iron = s.iron ?? 0;
    this.wood = s.wood ?? 0;
    this.spears = s.spears ?? 0;
    for (let i = 0; i < (s.folk ?? 0); i++) this.addVillager(V(rand(-6, 6), rand(-6, 3)));
    (s.lv ?? []).forEach((n, i) => {
      const t = this.throwers[i];
      while (t && t.lvl < Math.min(5, n)) this.upgradeWeapon(t, true);
    });
    if (this.quest.id === 'end') {
      // the game was won: no more waves
      this.inWave = false;
      for (const z of this.horde.list) z.dying = 0.6;
    }
  }

  static reset() {
    try {
      localStorage.removeItem(SAVE);
    } catch {
      /* nothing saved */
    }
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
const tmp4 = new THREE.Vector3();
/** each level's big horde comes no sooner than this wave */
const BOSS_WAVE = [6, 14, 24, 36];
const GATE_TOWERS = [new THREE.Vector3(-2.65, 0, 6), new THREE.Vector3(2.65, 0, 6)];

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

  /** Jet of flame particles that rise as they fly. */
  spray(at: THREE.Vector3, dx: number, dz: number, n: number, speed: number) {
    const cols = [0xffe15a, 0xffa21a, 0xff5a1a];
    for (let i = 0; i < n && this.live.length < 420; i++) {
      const color = cols[i % 3];
      let m = this.mats.get(color);
      if (!m) this.mats.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: color, emissiveIntensity: 0.8 })));
      const mesh = this.free.pop() ?? new THREE.Mesh(this.geo, m);
      mesh.material = m;
      mesh.position.copy(at);
      const s = speed * rand(0.7, 1.1);
      const life = rand(0.45, 0.7);
      this.live.push({ m: mesh, v: new THREE.Vector3(dx * s + rand(-1.4, 1.4), rand(-0.6, 0.9), dz * s + rand(-1.4, 1.4)), life, max: life, g: 2.5, s: rand(1.6, 2.6) });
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
