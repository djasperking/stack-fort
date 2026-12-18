import * as THREE from 'three';
import { rbox, mat, part } from './util';
import { buildWorker, ARCHER, type Rig } from './characters';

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
const IRON = () => mat(0x41464e, 0.45, 0.75);
const ROPE = () => mat(0xc9b07a, 0.95);

/** Spoked wooden wheel with an iron tyre, axle along X. */
function wheel(r: number, w: number, parent: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tyre = part(new THREE.TorusGeometry(r, 0.05, 8, 24), IRON(), 0, 0, 0, g);
  tyre.rotation.y = Math.PI / 2;
  const rim = part(new THREE.TorusGeometry(r - 0.06, 0.045, 6, 24), WOOD_DARK(), 0, 0, 0, g);
  rim.rotation.y = Math.PI / 2;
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
    beam(V(x, 0.45, 0.55), V(x, 1.75, -0.25), 0.13, wood, g);
    beam(V(x, 0.45, -0.85), V(x, 1.75, -0.25), 0.13, wood, g);
  }
  // stop beam with a rope pad
  part(rbox(1.15, 0.16, 0.16, 0.04), wood, 0, 1.72, -0.25, g);
  part(new THREE.CylinderGeometry(0.13, 0.13, 0.42, 10), ROPE(), 0, 1.72, -0.12, g).rotation.z = Math.PI / 2;
  // twisted rope bundle the arm pivots in
  const bundle = part(new THREE.CylinderGeometry(0.17, 0.17, 1.0, 12), ROPE(), 0, 0.62, 0.35, g);
  bundle.rotation.z = Math.PI / 2;
  for (const x of [-0.42, 0.42]) part(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12), iron, x, 0.62, 0.35, g).rotation.z = Math.PI / 2;
  // arm: rests pointing back (+Z), whips up and over toward -Z
  const arm = new THREE.Group();
  arm.position.set(0, 0.62, 0.35);
  g.add(arm);
  part(rbox(0.15, 0.15, 1.7, 0.04), wood, 0, 0, 0.78, arm);
  for (const z of [0.3, 0.9, 1.4]) part(rbox(0.18, 0.18, 0.06, 0.02), iron, 0, 0, z, arm);
  const cup = new THREE.Group();
  cup.position.set(0, 0.1, 1.6);
  arm.add(cup);
  part(new THREE.SphereGeometry(0.27, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), dark, 0, 0.17, 0, cup).scale.set(1, 0.7, 1);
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
  part(new THREE.CylinderGeometry(0.75, 0.85, 0.22, 18), dark, 0, 0.11, 0, g);
  part(new THREE.CylinderGeometry(0.22, 0.3, 0.75, 12), wood, 0, 0.55, 0, g);
  part(new THREE.CylinderGeometry(0.35, 0.35, 0.08, 16), iron, 0, 0.92, 0, g);
  const top = new THREE.Group();
  top.position.y = 1.05;
  top.rotation.x = -0.08;
  g.add(top);
  // stock
  part(rbox(0.22, 0.16, 2.1, 0.04), wood, 0, 0, 0.1, top);
  part(rbox(0.06, 0.04, 2.0, 0.01), iron, 0, 0.09, 0.1, top);
  // bow frame and arms
  part(rbox(0.5, 0.36, 0.26, 0.05), dark, 0, 0.02, -0.72, top);
  for (const s of [-1, 1]) {
    const a = part(new THREE.CylinderGeometry(0.035, 0.07, 1.05, 8), wood, s * 0.5, 0.05, -0.62, top);
    a.rotation.z = (s * Math.PI) / 2;
    a.rotation.y = s * 0.38;
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.4, 10), ROPE(), s * 0.2, 0.02, -0.72, top);
  }
  // string and bolt ride on the slider (pulled back = loaded)
  const slide = new THREE.Group();
  top.add(slide);
  const sMat = mat(0xe8dcc0, 0.9);
  const tipL = V(-0.96, 0.05, -0.43), tipR = V(0.96, 0.05, -0.43), nock = V(0, 0.1, 0.45);
  const sl = beam(tipL, nock, 0.025, sMat, slide);
  const sr = beam(tipR, nock, 0.025, sMat, slide);
  const bolt = new THREE.Group();
  bolt.position.set(0, 0.14, -0.1);
  slide.add(bolt);
  part(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), mat(0x8c5f35, 0.7), 0, 0, 0, bolt).rotation.x = Math.PI / 2;
  const tip = part(new THREE.ConeGeometry(0.07, 0.24, 8), iron, 0, 0, -0.74, bolt);
  tip.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) part(rbox(0.16, 0.02, 0.2, 0.005), mat(0xd9483a, 0.8), s * 0.06, 0, 0.55, bolt).rotation.z = s * 0.6;
  // crank at the back
  const crank = part(new THREE.TorusGeometry(0.16, 0.03, 6, 14), iron, 0, 0, 1.12, top);
  crank.rotation.y = Math.PI / 2;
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
function cannon(): WeaponModel {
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
  if (type === 'archer') return archer();
  return type === 'catapult' ? catapult() : type === 'ballista' ? ballista() : type === 'cannon' ? cannon() : flamer();
}

/** Ballista bolt in flight (points along -Z). */
export function boltMesh() {
  const g = new THREE.Group();
  part(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), mat(0x8c5f35, 0.7), 0, 0, 0, g).rotation.x = Math.PI / 2;
  const tip = part(new THREE.ConeGeometry(0.07, 0.24, 8), IRON(), 0, 0, -0.74, g);
  tip.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) part(rbox(0.16, 0.02, 0.2, 0.005), mat(0xd9483a, 0.8), s * 0.06, 0, 0.55, g).rotation.z = s * 0.6;
  return g;
}

const ballGeo = new THREE.SphereGeometry(0.2, 14, 10);
export function cannonBall(fire: boolean) {
  const m = new THREE.Mesh(ballGeo, fire ? mat(0x3a2216, 0.5, 0.5, 0xff5a00, 1.6) : mat(0x24272b, 0.35, 0.85));
  m.castShadow = true;
  return m;
}
