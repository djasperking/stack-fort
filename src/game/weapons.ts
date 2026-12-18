import * as THREE from 'three';
import { rbox, mat, part, mergeByMaterial } from './util';
import { buildWorker, ARCHER, type Rig } from './characters';
import { props } from './kit';
import { surface } from './surfaces';

/** The four weapon types. Every model faces -Z (toward the horde) when its group has no rotation. */
export type WType = 'catapult' | 'ballista' | 'cannon' | 'flamer' | 'archer';

export interface WeaponModel {
  group: THREE.Group;
  /** swing: 1 right after firing, eases to 0; firing: flamethrower is spraying */
  pose: (swing: number, time: number, firing: boolean) => void;
  /** where shots leave from, in the space of the part that aims */
  muzzle: THREE.Vector3;
  /** the part that turns to aim (the whole group if absent) */
  turret?: THREE.Object3D;
}

const WOOD = () => mat(0xa8713f, 0.78);
const WOOD_DARK = () => mat(0x6e4626, 0.85);
const IRON = () => {
  const m = mat(0x3a3836, 0.72, 0.65);
  m.name = 'iron';
  m.envMapIntensity = 0.35;
  return m;
};
const LEATHER = () => {
  const m = mat(0x5b3a22, 0.65);
  m.name = 'leather'; // named, so the scene dresser leaves it as leather, not wood
  return m;
};

/** Twisted hemp rope: strands wound at an angle, drawn once on a canvas. */
let ropeTex: THREE.CanvasTexture | null = null;
function ropeTexture() {
  if (ropeTex) return ropeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#8a6e45';
  x.fillRect(0, 0, 128, 128);
  // each strand a band at 45 degrees, light in the middle and dark at its edges
  for (let i = -128; i < 256; i += 16) {
    const g = x.createLinearGradient(i, 0, i + 16, 0);
    g.addColorStop(0, '#4f3c22');
    g.addColorStop(0.45, '#d8bf8c');
    g.addColorStop(0.6, '#c2a571');
    g.addColorStop(1, '#4f3c22');
    x.save();
    x.translate(64, 64);
    x.rotate(Math.PI / 4);
    x.translate(-64, -64);
    x.fillStyle = g;
    x.fillRect(i, -64, 16, 256);
    x.restore();
  }
  // fibres
  for (let i = 0; i < 500; i++) {
    x.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,240,200' : '40,28,14'},0.25)`;
    const px = Math.random() * 128, py = Math.random() * 128;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + 4, py + 4);
    x.stroke();
  }
  ropeTex = new THREE.CanvasTexture(c);
  ropeTex.colorSpace = THREE.SRGBColorSpace;
  ropeTex.wrapS = ropeTex.wrapT = THREE.RepeatWrapping;
  ropeTex.anisotropy = 4;
  return ropeTex;
}
/** rope wound around a cylinder: `turns` strands around, `along` repeats down its length */
const ROPE = (turns = 4, along = 3) => {
  const t = ropeTexture().clone();
  t.repeat.set(turns, along);
  t.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, bumpMap: t, bumpScale: 2 });
  m.name = 'rope';
  return m;
};

/** a round-headed iron bolt or rivet */
function rivet(parent: THREE.Object3D, x: number, y: number, z: number, r = 0.035) {
  return part(new THREE.SphereGeometry(r, 8, 6), IRON(), x, y, z, parent);
}
/** an iron strap wrapped round a square beam of thickness t at a point along it */
function strap(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, t: number, k: number) {
  const p = a.clone().lerp(b, k);
  const o = part(rbox(t + 0.03, 0.05, t + 0.03, 0.01), IRON(), 0, 0, 0, parent);
  o.position.copy(p);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}

/** Spoked wooden wheel with an iron tyre, axle along X. */
function wheel(r: number, w: number, parent: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  // a flat forged iron band shrunk onto the wooden rim, with nail heads
  const tyre = part(new THREE.CylinderGeometry(r + 0.012, r + 0.012, w * 0.85, 28, 1, true), IRON(), 0, 0, 0, g);
  (tyre.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  tyre.rotation.z = Math.PI / 2;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    part(new THREE.SphereGeometry(0.016, 6, 4), IRON(), 0, Math.cos(a) * (r + 0.012), Math.sin(a) * (r + 0.012), g);
  }
  const rim = part(new THREE.TorusGeometry(r - 0.045, 0.05, 6, 24), WOOD_DARK(), 0, 0, 0, g);
  rim.rotation.y = Math.PI / 2;
  rim.scale.z = 1.5;
  const hub = part(new THREE.CylinderGeometry(0.1, 0.1, w, 10), IRON(), 0, 0, 0, g);
  hub.rotation.z = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const s = part(rbox(0.04, r * 2 - 0.12, 0.05, 0.01), WOOD(), 0, 0, 0, g);
    s.rotation.x = (i / 8) * Math.PI;
  }
  parent.add(g);
  return g;
}

/** Beam between two points. */
function beam(a: THREE.Vector3, b: THREE.Vector3, t: number, m: THREE.Material, parent: THREE.Object3D) {
  const len = a.distanceTo(b);
  const o = part(rbox(t, len, t, Math.min(0.03, t / 3)), m, 0, 0, 0, parent);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Wheeled siege catapult: twisted-rope pivot, A-frame uprights, padded stop beam, sling bucket. */
function catapult(): WeaponModel {
  const g = new THREE.Group();
  const wood = WOOD(), dark = WOOD_DARK(), iron = IRON();
  // base frame
  for (const x of [-0.55, 0.55]) part(rbox(0.16, 0.16, 2.0, 0.04), dark, x, 0.42, 0, g);
  for (const z of [-0.85, 0, 0.85]) part(rbox(1.26, 0.14, 0.14, 0.04), dark, 0, 0.42, z, g);
  for (const z of [-0.7, 0.7]) {
    wheel(0.36, 0.14, g, -0.72, 0.36, z);
    wheel(0.36, 0.14, g, 0.72, 0.36, z);
  }
  // uprights and braces
  for (const x of [-0.5, 0.5]) {
    for (const [a, b] of [[V(x, 0.45, 0.55), V(x, 1.75, -0.25)], [V(x, 0.45, -0.85), V(x, 1.75, -0.25)]]) {
      beam(a, b, 0.13, wood, g);
      strap(g, a, b, 0.13, 0.12);
      strap(g, a, b, 0.13, 0.88);
    }
    // iron plates and bolts where the beams meet the frame
    for (const z of [-0.85, 0, 0.85]) {
      part(rbox(0.2, 0.2, 0.02, 0.005), iron, x, 0.42, z + 0.08, g);
      rivet(g, x, 0.42, z + 0.1);
    }
  }
  // stop beam with a leather pad stuffed with straw, lashed on with rope
  part(rbox(1.15, 0.16, 0.16, 0.04), wood, 0, 1.72, -0.25, g);
  part(new THREE.CylinderGeometry(0.13, 0.13, 0.46, 12), LEATHER(), 0, 1.72, -0.12, g).rotation.z = Math.PI / 2;
  for (const x of [-0.2, 0.2]) part(new THREE.TorusGeometry(0.135, 0.022, 6, 14), ROPE(6, 1), x, 1.72, -0.12, g).rotation.y = Math.PI / 2;
  // twisted rope skein the arm is wedged in, between iron-bound winches
  const bundle = part(new THREE.CylinderGeometry(0.17, 0.17, 1.0, 16), ROPE(5, 6), 0, 0.62, 0.35, g);
  bundle.rotation.z = Math.PI / 2;
  for (const x of [-0.42, 0.42]) {
    part(new THREE.CylinderGeometry(0.21, 0.21, 0.08, 16), iron, x, 0.62, 0.35, g).rotation.z = Math.PI / 2;
    // winch handle bars through the hub
    const bar = part(rbox(0.05, 0.62, 0.05, 0.01), wood, x * 1.18, 0.62, 0.35, g);
    bar.rotation.x = 0.6;
  }
  // arm: rests pointing back (+Z), whips up and over toward -Z
  const arm = new THREE.Group();
  arm.position.set(0, 0.62, 0.35);
  g.add(arm);
  part(rbox(0.15, 0.15, 1.7, 0.04), wood, 0, 0, 0.78, arm);
  for (const z of [0.3, 0.9, 1.4]) {
    part(rbox(0.18, 0.18, 0.06, 0.02), iron, 0, 0, z, arm);
    rivet(arm, 0.09, 0, z, 0.025);
    rivet(arm, -0.09, 0, z, 0.025);
  }
  // the bucket: a wooden bowl on an iron ring, held by four straps
  const cup = new THREE.Group();
  cup.position.set(0, 0.1, 1.6);
  arm.add(cup);
  const bowl = part(new THREE.CylinderGeometry(0.3, 0.2, 0.18, 14, 1, true), dark, 0, 0.12, 0, cup);
  (bowl.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  part(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 14), dark, 0, 0.03, 0, cup);
  part(new THREE.TorusGeometry(0.3, 0.02, 6, 20), iron, 0, 0.21, 0, cup).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) {
    const s = part(rbox(0.04, 0.2, 0.012, 0.004), iron, Math.cos((i * Math.PI) / 2) * 0.26, 0.11, Math.sin((i * Math.PI) / 2) * 0.26, cup);
    s.rotation.y = -(i * Math.PI) / 2 + Math.PI / 2;
  }
  arm.rotation.x = 0.12;
  return {
    group: g,
    muzzle: V(0, 2.3, -0.6),
    pose: (s) => {
      arm.rotation.x = s > 0.7 ? 0.12 - (1 - (s - 0.7) / 0.3) * 2.2 : 0.12 - (s / 0.7) * 2.08;
    },
  };
}

/** Giant crossbow on a turntable: curved bow arms, taut string, a loaded bolt. */
function ballista(): WeaponModel {
  const g = new THREE.Group();
  const wood = WOOD(), dark = WOOD_DARK(), iron = IRON();
  // a tripod of heavy timbers with cross braces, an iron turntable on top
  const top0 = V(0, 0.92, 0);
  const feet = [0, 1, 2].map((i) => V(Math.sin((i / 3) * Math.PI * 2) * 0.85, 0, Math.cos((i / 3) * Math.PI * 2) * 0.85));
  for (const f of feet) {
    beam(f, top0, 0.13, dark, g);
    strap(g, f, top0, 0.13, 0.8);
    part(rbox(0.22, 0.06, 0.22, 0.01), dark, f.x, 0.03, f.z, g);
  }
  for (let i = 0; i < 3; i++) beam(feet[i].clone().lerp(top0, 0.45), feet[(i + 1) % 3].clone().lerp(top0, 0.45), 0.07, wood, g);
  part(new THREE.CylinderGeometry(0.2, 0.24, 0.18, 12), dark, 0, 0.86, 0, g);
  part(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 18), iron, 0, 0.95, 0, g);
  for (let i = 0; i < 8; i++) rivet(g, Math.cos((i / 8) * Math.PI * 2) * 0.28, 0.985, Math.sin((i / 8) * Math.PI * 2) * 0.28, 0.025);
  const top = new THREE.Group();
  top.position.y = 1.05;
  top.rotation.x = -0.08;
  g.add(top);
  // stock
  part(rbox(0.22, 0.16, 2.1, 0.04), wood, 0, 0, 0.1, top);
  part(rbox(0.06, 0.04, 2.0, 0.01), iron, 0, 0.09, 0.1, top);
  // bow frame and arms
  // the spring frame: two upright rope skeins (the torsion springs) in an iron-bound box
  part(rbox(0.62, 0.08, 0.3, 0.02), dark, 0, 0.24, -0.72, top);
  part(rbox(0.62, 0.08, 0.3, 0.02), dark, 0, -0.2, -0.72, top);
  for (const s of [-1, 1]) {
    part(new THREE.CylinderGeometry(0.085, 0.085, 0.38, 14), ROPE(4, 3), s * 0.2, 0.02, -0.72, top);
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14), iron, s * 0.2, 0.29, -0.72, top);
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14), iron, s * 0.2, -0.25, -0.72, top);
    part(rbox(0.06, 0.5, 0.32, 0.01), wood, s * 0.33, 0.02, -0.72, top);
    // bow arm comes out of the skein and curves back, tapering to the tip
    const c = new THREE.CatmullRomCurve3([V(s * 0.2, 0.05, -0.72), V(s * 0.55, 0.05, -0.64), V(s * 0.82, 0.05, -0.5), V(s * 0.96, 0.05, -0.43)]);
    const arm = part(new THREE.TubeGeometry(c, 10, 0.045, 7), wood, 0, 0, 0, top);
    arm.castShadow = true;
    part(new THREE.SphereGeometry(0.04, 8, 6), iron, s * 0.96, 0.05, -0.43, top);
  }
  // string and bolt ride on the slider (pulled back = loaded)
  const slide = new THREE.Group();
  top.add(slide);
  const sMat = mat(0xe8dcc0, 0.9);
  const tipL = V(-0.96, 0.05, -0.43), tipR = V(0.96, 0.05, -0.43), nock = V(0, 0.1, 0.45);
  const sl = beam(tipL, nock, 0.025, sMat, slide);
  const sr = beam(tipR, nock, 0.025, sMat, slide);
  sl.userData.keep = sr.userData.keep = true;
  const bolt = new THREE.Group();
  bolt.position.set(0, 0.14, -0.1);
  slide.add(bolt);
  part(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), mat(0x8c5f35, 0.7), 0, 0, 0, bolt).rotation.x = Math.PI / 2;
  const tip = part(new THREE.ConeGeometry(0.07, 0.24, 8), iron, 0, 0, -0.74, bolt);
  tip.rotation.x = -Math.PI / 2;
  // three wooden flights, like a real bolt's
  for (let i = 0; i < 3; i++) part(rbox(0.1, 0.012, 0.22, 0.003), mat(0xcbb48a, 0.85), 0, 0, 0.5, bolt).rotation.z = (i * Math.PI) / 3;
  // crank at the back
  // winch at the back: an axle with spoked handles on both sides
  const crank = new THREE.Group();
  crank.position.set(0, 0, 1.08);
  top.add(crank);
  part(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 10), dark, 0, 0, 0, crank).rotation.z = Math.PI / 2;
  for (const x of [-0.22, 0.22])
    for (let i = 0; i < 4; i++) {
      const sp = part(rbox(0.035, 0.36, 0.035, 0.008), wood, x, 0, 0, crank);
      sp.rotation.x = (i * Math.PI) / 4;
    }
  return {
    group: g,
    muzzle: V(0, 1.2, -1.0),
    pose: (s, t) => {
      // string snaps forward, then is cranked back and a new bolt is laid on
      const k = s > 0.6 ? 0 : 1 - s / 0.6;
      const pull = k * 0.55;
      sl.scale.y = sr.scale.y = 0.7 + k * 0.3;
      slide.position.z = pull - 0.55;
      bolt.visible = s < 0.35;
      crank.rotation.x = t * (s > 0 ? 12 : 0);
    },
  };
}

/** Bronze-and-iron field cannon on a two-wheel carriage. */
/**
 * The photo-scanned cast-iron cannon on its four-wheeled wooden carriage, up on a plank gun deck so
 * it fires over the fence. It rolls back on its wheels when it fires.
 */
function realCannon(src: THREE.Group): WeaponModel {
  const g = new THREE.Group();
  const deckH = 0.42;
  // the deck: heavy planks on posts, with a ramp at the back for the loaders
  const planks = surface(new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.9 }), 'plank');
  const post = WOOD_DARK();
  part(rbox(2.3, 0.12, 2.9, 0.02), planks, 0, deckH - 0.06, 0.15, g).receiveShadow = true;
  for (const [x, z] of [[-1.05, -1.2], [1.05, -1.2], [-1.05, 1.5], [1.05, 1.5]]) part(rbox(0.16, deckH, 0.16, 0.02), post, x, deckH / 2 - 0.06, z, g);
  part(rbox(2.32, 0.14, 0.1, 0.02), post, 0, deckH - 0.1, -1.36, g);
  const ramp = part(rbox(1.1, 0.07, 1.0, 0.02), planks, 0, deckH / 2 - 0.02, 2.0, g);
  ramp.rotation.x = -0.42;
  const turret = new THREE.Group();
  turret.position.y = deckH;
  g.add(turret);
  const gun = src.clone(true);
  // the model's barrel points along +Z; the game aims along -Z
  gun.rotation.y = Math.PI;
  const S = 1.3;
  gun.scale.setScalar(S);
  gun.position.z = 0.55;
  turret.add(gun);
  return {
    group: g,
    turret,
    muzzle: V(0, deckH + 0.62 * S, 0.55 - 1.62 * S),
    pose: (s) => {
      // the shot throws the carriage back; the crew runs it forward again
      const k = s > 0.85 ? (1 - s) / 0.15 : s / 0.85;
      gun.position.z = 0.55 + k * 0.42;
      gun.rotation.x = -k * 0.03;
    },
  };
}

function cannon(): WeaponModel {
  if (props.cannon) return realCannon(props.cannon);
  const g = new THREE.Group();
  const dark = WOOD_DARK(), iron = mat(0x2f3338, 0.38, 0.85), brass = mat(0xb8893a, 0.35, 0.8);
  // carriage cheeks, angled trail resting on the ground behind
  for (const x of [-0.3, 0.3]) {
    const c = part(rbox(0.12, 0.42, 1.7, 0.04), dark, x, 0.55, 0.45, g);
    c.rotation.x = -0.28;
  }
  part(rbox(0.6, 0.12, 0.3, 0.03), dark, 0, 0.32, 1.15, g);
  const axle = part(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 8), iron, 0, 0.55, -0.1, g);
  axle.rotation.z = Math.PI / 2;
  wheel(0.55, 0.16, g, -0.62, 0.55, -0.1);
  wheel(0.55, 0.16, g, 0.62, 0.55, -0.1);
  // barrel (recoils back along +Z)
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.95, 0);
  barrel.rotation.x = 0.32;
  g.add(barrel);
  const tube = part(new THREE.CylinderGeometry(0.17, 0.25, 1.9, 18), iron, 0, 0, -0.35, barrel);
  tube.rotation.x = Math.PI / 2;
  for (const [z, r] of [[-1.28, 0.21], [-0.6, 0.22], [0.2, 0.27]] as const) {
    const band = part(new THREE.TorusGeometry(r, 0.035, 6, 18), brass, 0, 0, z, barrel);
    band.castShadow = false;
  }
  const mouth = part(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14), mat(0x0b0b0b, 1), 0, 0, -1.31, barrel);
  mouth.rotation.x = Math.PI / 2;
  part(new THREE.SphereGeometry(0.26, 14, 10), iron, 0, 0, 0.62, barrel);
  part(new THREE.SphereGeometry(0.09, 10, 8), iron, 0, 0, 0.92, barrel);
  const trun = part(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 10), iron, 0, 0, 0, barrel);
  trun.rotation.z = Math.PI / 2;
  // ammo stack beside it
  for (const [x, z] of [[0.75, 0.9], [0.95, 0.9], [0.85, 1.07]]) part(new THREE.SphereGeometry(0.11, 10, 8), iron, x, 0.11, z, g);
  part(new THREE.SphereGeometry(0.11, 10, 8), iron, 0.85, 0.27, 0.96, g);
  return {
    group: g,
    muzzle: V(0, 1.4, -1.35),
    pose: (s) => {
      const k = s > 0.8 ? (1 - s) / 0.2 : s / 0.8;
      barrel.position.z = k * 0.32;
      barrel.rotation.x = 0.32 + k * 0.08;
    },
  };
}

/** Flamethrower tower: fuel tanks, pressure gauge, swivelling nozzle with a pilot flame. */
function flamer(): WeaponModel {
  const g = new THREE.Group();
  const steel = mat(0x6c747e, 0.4, 0.7), dark = mat(0x30353b, 0.5, 0.6), red = mat(0xb3261e, 0.45, 0.3);
  part(rbox(1.5, 0.2, 1.5, 0.05), dark, 0, 0.1, 0, g);
  for (const x of [-0.42, 0.42]) {
    part(new THREE.CylinderGeometry(0.28, 0.28, 1.15, 16), red, x, 0.8, 0.38, g);
    part(new THREE.SphereGeometry(0.28, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red, x, 1.37, 0.38, g);
    for (const y of [0.45, 1.15]) part(new THREE.TorusGeometry(0.29, 0.025, 6, 18), steel, x, y, 0.38, g).rotation.x = Math.PI / 2;
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), steel, x, 1.68, 0.38, g);
  }
  const gauge = part(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 16), mat(0xf1efe8, 0.4), 0, 1.25, 0.72, g);
  gauge.rotation.x = Math.PI / 2;
  part(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 10), steel, 0, 0.75, -0.25, g);
  // swivel head and nozzle
  const head = new THREE.Group();
  head.position.set(0, 1.4, -0.25);
  g.add(head);
  part(new THREE.SphereGeometry(0.17, 12, 10), steel, 0, 0, 0, head);
  const pipe = part(new THREE.CylinderGeometry(0.07, 0.09, 0.95, 12), dark, 0, -0.05, -0.48, head);
  pipe.rotation.x = Math.PI / 2 + 0.12;
  const nz = part(new THREE.CylinderGeometry(0.11, 0.08, 0.16, 12), steel, 0, -0.1, -0.95, head);
  nz.rotation.x = Math.PI / 2;
  const pilot = part(new THREE.ConeGeometry(0.06, 0.2, 8), mat(0x6fb6ff, 0.3, 0, 0x2a7aff, 2.5), 0, -0.02, -1.08, head);
  pilot.rotation.x = -Math.PI / 2;
  pilot.userData.keep = true;
  pilot.castShadow = false;
  const glow = new THREE.PointLight(0xff7a1a, 0, 6, 2);
  glow.position.set(0, -0.1, -1.6);
  head.add(glow);
  return {
    group: g,
    muzzle: V(0, 1.3, -1.3),
    pose: (_s, t, firing) => {
      pilot.scale.setScalar(1 + Math.sin(t * 40) * 0.2);
      glow.intensity = firing ? 5 + Math.sin(t * 31) * 2 : 0;
      head.rotation.x = firing ? Math.sin(t * 9) * 0.04 : 0;
    },
  };
}

/** Wooden lookout tower with an archer on top who draws and looses arrows. */
function archer(): WeaponModel {
  const g = new THREE.Group();
  const wood = WOOD(), dark = WOOD_DARK();
  for (const [x, z] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) part(rbox(0.13, 1.85, 0.13, 0.03), dark, x, 0.92, z, g);
  for (const y of [0.5, 1.2]) {
    beam(V(-0.55, y, -0.55), V(0.55, y + 0.5, -0.55), 0.07, wood, g);
    beam(V(-0.55, y, 0.55), V(0.55, y + 0.5, 0.55), 0.07, wood, g);
  }
  part(rbox(1.45, 0.12, 1.45, 0.03), wood, 0, 1.86, 0, g);
  for (const [x, z, w, d] of [[0, -0.7, 1.45, 0.06], [-0.7, 0, 0.06, 1.45], [0.7, 0, 0.06, 1.45]]) part(rbox(w, 0.08, d, 0.02), wood, x, 2.35, z, g);
  for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) part(rbox(0.08, 0.5, 0.08, 0.02), dark, x, 2.12, z, g);
  // ladder at the back
  for (const x of [-0.2, 0.2]) beam(V(x, 0, 1.05), V(x, 1.9, 0.62), 0.06, dark, g);
  for (let i = 1; i < 7; i++) {
    const k = i / 7;
    part(rbox(0.42, 0.04, 0.04, 0.01), wood, 0, 1.9 * k, 1.05 - 0.43 * k, g);
  }
  // the archer turns on the platform
  const turret = new THREE.Group();
  turret.position.y = 1.92;
  g.add(turret);
  const rig = buildWorker(ARCHER);
  rig.root.rotation.y = Math.PI;
  rig.root.scale.setScalar(0.95);
  turret.add(rig.root);
  if (rig.bone && rig.mix) return modelArcher(g, turret, rig, dark);
  const bow = part(new THREE.TorusGeometry(0.45, 0.025, 6, 18, Math.PI * 0.9), dark, 0, -0.3, 0.05, rig.elbowL);
  bow.rotation.set(0, Math.PI / 2, Math.PI / 2 + Math.PI * 0.05);
  const quiver = part(new THREE.CylinderGeometry(0.08, 0.07, 0.5, 10), mat(0x7a4a24, 0.8), 0.1, 1.35, -0.2, rig.body);
  quiver.rotation.z = 0.3;
  rig.armL.rotation.set(-1.45, 0, 0.12);
  return {
    group: g,
    turret,
    muzzle: V(0, 1.45, -0.6),
    pose: (s) => {
      // right hand draws the string back, then looses
      const draw = s > 0.75 ? 0 : 1 - s / 0.75;
      rig.armR.rotation.x = -1.45 + draw * 0.1;
      rig.elbowR.rotation.x = -draw * 1.5;
      rig.armR.rotation.z = -0.1;
    },
  };
}

/**
 * The real (Mixamo) archer: there is no bow animation, so the arm bones are aimed by hand each frame.
 * The left arm holds the bow out at the target; the right hand draws the string to the cheek and lets go.
 * Directions are in the turret's space, where the archer faces -Z and his right side is +X.
 */
function modelArcher(g: THREE.Group, turret: THREE.Group, rig: Rig, wood: THREE.Material): WeaponModel {
  const B = rig.bone!;
  const bones = {
    spine: B('Spine2', 'Spine1'), armL: B('LeftArm'), foreL: B('LeftForeArm'), handL: B('LeftHand'),
    armR: B('RightArm'), foreR: B('RightForeArm'), handR: B('RightHand'), head: B('Head'),
  };
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const b of Object.values(bones)) rest.set(b, b.quaternion.clone());
  // the bow: a tall arc held upright, belly toward the target, with a string
  const bow = new THREE.Group();
  // grip in the fist, limbs curving back toward the archer to tips with a slight recurve
  const H = 0.46, D = 0.16;
  for (const sy of [1, -1]) {
    const c = new THREE.CubicBezierCurve3(V(0, 0, 0), V(0, sy * H * 0.5, 0.02), V(0, sy * H * 0.95, D * 0.8), V(0, sy * H, D));
    const limb = new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.017, 6), wood);
    limb.castShadow = true;
    bow.add(limb);
  }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.11, 8), mat(0x3a2414, 0.9));
  bow.add(grip);
  turret.add(bow);
  const tipA = new THREE.Vector3(), tipB = new THREE.Vector3();
  const strGeo = new THREE.BufferGeometry().setFromPoints([tipA, tipA, tipB]);
  const string = new THREE.Line(strGeo, new THREE.LineBasicMaterial({ color: 0xe8e2d0 }));
  string.frustumCulled = false;
  turret.add(string);
  const arrow = arrowMesh();
  arrow.scale.setScalar(0.62);
  turret.add(arrow);

  const a = new THREE.Vector3(), b = new THREE.Vector3(), cur = new THREE.Vector3(), want = new THREE.Vector3();
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), tq = new THREE.Quaternion();
  /** turn a bone so it points from itself to its child along dir (turret space) */
  const aim = (bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) => {
    bone.updateWorldMatrix(true, true);
    bone.getWorldPosition(a);
    child.getWorldPosition(b);
    cur.subVectors(b, a).normalize();
    turret.getWorldQuaternion(tq);
    want.copy(dir).normalize().applyQuaternion(tq);
    q.setFromUnitVectors(cur, want);
    bone.getWorldQuaternion(pq);
    pq.premultiply(q);
    bone.parent!.getWorldQuaternion(q);
    bone.quaternion.copy(q.invert().multiply(pq));
  };
  const loc = (o: THREE.Object3D, out: THREE.Vector3) => turret.worldToLocal(o.getWorldPosition(out));
  const dUpR = new THREE.Vector3(), dForeR = new THREE.Vector3();
  const handL = new THREE.Vector3(), handR = new THREE.Vector3(), cheek = new THREE.Vector3();

  return {
    group: g,
    turret,
    muzzle: V(0, 1.45, -0.6),
    pose: (s) => {
      // pulled back at rest, a quick snap forward when the arrow goes, then nocks and draws again
      const draw = s > 0.75 ? 0 : 1 - s / 0.75;
      for (const [bn, r] of rest) bn.quaternion.copy(r);
      // stand side-on to the target, as archers do
      bones.spine.rotateY(0.55);
      // bow arm straight out at the target, a little high
      aim(bones.armL, bones.foreL, V(0.12, 0.1, -1));
      aim(bones.foreL, bones.handL, V(0.1, 0.1, -1));
      // draw arm: elbow comes back level with the shoulder, hand to the cheek
      dUpR.set(0.05, 0.05, -1).lerp(V(0.55, 0.12, 0.85), draw);
      aim(bones.armR, bones.foreR, dUpR);
      loc(bones.head, cheek).add(V(0.02, 0.03, -0.06));
      loc(bones.foreR, a);
      dForeR.subVectors(cheek, a);
      dForeR.lerp(V(0, 0.05, -1), 1 - draw);
      aim(bones.foreR, bones.handR, dForeR);
      bones.head.rotateY(-0.5);
      // the bow sits in the left fist, the string runs from tip to right hand to tip
      loc(bones.handL, handL);
      loc(bones.handR, handR);
      bow.position.copy(handL);
      tipA.set(handL.x, handL.y + H, handL.z + D);
      tipB.set(handL.x, handL.y - H, handL.z + D);
      const nock = draw > 0.05 ? handR : V(handL.x, handL.y, handL.z + D);
      const p = strGeo.attributes.position as THREE.BufferAttribute;
      p.setXYZ(0, tipA.x, tipA.y, tipA.z);
      p.setXYZ(1, nock.x, nock.y, nock.z);
      p.setXYZ(2, tipB.x, tipB.y, tipB.z);
      p.needsUpdate = true;
      // the nocked arrow lies from the string to the bow
      arrow.visible = draw > 0.15;
      arrow.position.copy(nock).lerp(handL, 0.5);
      arrow.lookAt(turret.localToWorld(a.copy(nock).multiplyScalar(2).sub(handL)));
    },
  };
}

/** Arrow in flight (points along -Z). */
export function arrowMesh() {
  const g = new THREE.Group();
  part(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 6), mat(0xc79a5a, 0.7), 0, 0, 0, g).rotation.x = Math.PI / 2;
  const tip = part(new THREE.ConeGeometry(0.04, 0.12, 6), IRON(), 0, 0, -0.45, g);
  tip.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) part(rbox(0.1, 0.01, 0.14, 0.004), mat(0xf2f2f2, 0.8), s * 0.04, 0, 0.34, g).rotation.z = s * 0.5;
  return g;
}

export function buildWeapon(type: WType): WeaponModel {
  const w = type === 'archer' ? archer() : type === 'catapult' ? catapult() : type === 'ballista' ? ballista() : type === 'cannon' ? cannon() : flamer();
  mergeByMaterial(w.group);
  return w;
}

/** Ballista bolt in flight (points along -Z). */
export function boltMesh() {
  const g = new THREE.Group();
  part(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), mat(0x8c5f35, 0.7), 0, 0, 0, g).rotation.x = Math.PI / 2;
  const tip = part(new THREE.ConeGeometry(0.07, 0.24, 8), IRON(), 0, 0, -0.74, g);
  tip.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 3; i++) part(rbox(0.1, 0.012, 0.22, 0.003), mat(0xcbb48a, 0.85), 0, 0, 0.5, g).rotation.z = (i * Math.PI) / 3;
  return g;
}

const ballGeo = new THREE.SphereGeometry(0.2, 14, 10);
export function cannonBall(fire: boolean) {
  const m = new THREE.Mesh(ballGeo, fire ? mat(0x3a2216, 0.5, 0.5, 0xff5a00, 1.6) : mat(0x24272b, 0.35, 0.85));
  m.castShadow = true;
  return m;
}
