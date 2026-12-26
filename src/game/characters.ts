import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox, mat, part, damp } from './util';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { kit, clipNamed } from './kit';

/* ================================================================== builder (player and helpers) */

export interface Look {
  vest: number;
  hat: number;
  shirt: number;
  pants: number;
  skin: number;
  hair: number;
  glove: number;
  /** who plays this part (see kit.people); 'folk' is anybody from the town */
  as?: string;
}
export const PLAYER: Look = { vest: 0xff7417, hat: 0xffcb2e, shirt: 0x4d6a8a, pants: 0x2f4472, skin: 0xe6b089, hair: 0x3b2a1e, glove: 0x8a6a3a, as: 'hero' };
export const MINER: Look = { vest: 0x2f6fd6, hat: 0xf2c230, shirt: 0x5c5f66, pants: 0x34302b, skin: 0xc98d62, hair: 0x2a1e16, glove: 0x6b5a44, as: 'smith' };
export const ARCHER: Look = { vest: 0x3f6b2e, hat: 0x6b4a2a, shirt: 0x7a5a36, pants: 0x4a3a2a, skin: 0xe0a982, hair: 0x5a3a1e, glove: 0x5a3e24, as: 'archer' };
export const WOODCUTTER: Look = { vest: 0xb8322a, hat: 0x3a5a2a, shirt: 0x8a2a22, pants: 0x3a3a46, skin: 0xd9a27a, hair: 0x6a3a1e, glove: 0x5a3e24, as: 'jack' };
export const HELPER: Look = { vest: 0x2fb35a, hat: 0xf3f3f3, shirt: 0x6b4f3a, pants: 0x3a3f4a, skin: 0x9a6a48, hair: 0x1d1612, glove: 0x5a4a3a, as: 'hauler' };
/** customers, villagers, survivors: ordinary people of the valley */
export const FOLK: Look = { ...HELPER, as: 'folk' };
export const roleOf = (as: string, base: Look = HELPER): Look => ({ ...base, as });

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  carry: THREE.Group;
  /** set when the rig is the real model: its animations */
  mix?: THREE.AnimationMixer;
  acts?: Record<string, THREE.AnimationAction>;
  cur?: string;
  /** swinging a tool: swings per second (0 = not working) */
  work?: number;
  /** where a tool sits in the hand, relative to elbowR */
  handY: number;
  /** height of the top of the head above the head group */
  headTop: number;
  /** use the carrying walk and idle when holding something (the real model only) */
  carryMoves?: boolean;
  /** which work move to swing: 'work' (overhead) or 'chop' (side swing at a trunk) */
  workMove?: 'work' | 'chop';
  /** set when a real person from the cast plays this rig */
  person?: string;
  /** the real model's bones by name ending (e.g. 'LeftForeArm') */
  bone?: (...names: string[]) => THREE.Object3D;
}

/** A group on a bone that cancels the bone's rest rotation and scale, so things attach in plain metres. */
function attachTo(bone: THREE.Object3D) {
  const g = new THREE.Group();
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  bone.matrixWorld.decompose(p, q, s);
  g.quaternion.copy(q).invert();
  g.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
  bone.add(g);
  return g;
}

/** The worker model, dressed in a job's colours. */
function buildModelWorker(look: Look): Rig {
  const who = look.as === 'folk' ? `folk${1 + Math.floor(Math.random() * 8)}` : look.as;
  const person = who ? kit.people.get(who) : undefined;
  if (import.meta.env.DEV && who && !person) console.warn(`${who} is not on this game's list (kit.ts)`);
  const k = person ?? kit.worker!;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const model = SkeletonUtils.clone(k.gltf.scene);
  model.scale.setScalar(k.fit);
  const box = new THREE.Box3().setFromObject(k.gltf.scene, true);
  model.position.y = -box.min.y * k.fit;
  body.add(model);
  const paint: Record<string, number> = { Shirt: look.vest, UnderShirt: look.shirt, Pants: look.pants, Skin: look.skin, Hair: look.hair, Boots: 0x3a2a1c };
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const src = m.material as THREE.MeshStandardMaterial;
    const c = person ? undefined : paint[src.name];
    if (c !== undefined) {
      m.material = src.clone();
      (m.material as THREE.MeshStandardMaterial).color.set(c);
    }
    m.frustumCulled = false;
  });
  body.updateMatrixWorld(true);
  // the loader drops dots from names ("Fist.R" becomes "FistR")
  // Mixamo bones are "mixamorig1RightHand" and so on: match on the end of the name
  const bone = (...names: string[]) => {
    let hit: THREE.Object3D | undefined;
    for (const n of names)
      model.traverse((o) => {
        if (!hit && (o as THREE.Bone).isBone && o.name.replace(/[.\s]/g, '').endsWith(n.replace(/[.\s]/g, ''))) hit = o;
      });
    return hit ?? model;
  };
  const head = attachTo(bone('Head'));
  const hand = attachTo(bone('RightHand', 'Fist.R'));
  // how high the head goes above its bone, for the hat
  const hp = new THREE.Vector3();
  bone('Head').getWorldPosition(hp);
  hp.sub(body.getWorldPosition(new THREE.Vector3()));
  const top = (box.max.y - box.min.y) * k.fit - hp.y;
  const mix = new THREE.AnimationMixer(model);
  const acts: Record<string, THREE.AnimationAction> = {};
  for (const [key, name] of [['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run'], ['work', 'Work'], ['chop', 'Chop'], ['cidle', 'CarryIdle'], ['cwalk', 'CarryWalk']] as const) {
    const c = person ? person.clips.get(name) : clipNamed(k.gltf, name);
    if (c) acts[key] = mix.clipAction(c);
  }
  acts.idle?.play();
  const carry = new THREE.Group();
  carry.position.set(0, 1.0, 0.42);
  body.add(carry);
  const dummy = () => new THREE.Group();
  return {
    root, body, head, carry,
    legL: dummy(), legR: dummy(), kneeL: dummy(), kneeR: dummy(),
    armL: dummy(), armR: dummy(), elbowL: dummy(), elbowR: hand,
    mix, acts, cur: 'idle', work: 0, handY: 0, headTop: top, bone, person: person ? who : undefined,
  };
}

const capCache = new Map<string, THREE.BufferGeometry>();
function cap(r: number, len: number, rad = 12, caps = 4) {
  const k = `${r},${len},${rad},${caps}`;
  let g = capCache.get(k);
  if (!g) capCache.set(k, (g = new THREE.CapsuleGeometry(r, len, caps, rad)));
  return g;
}
const sph = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);

/** A builder with real proportions: hips, knees, shoulders and elbows that bend. Faces +Z. */
export function buildWorker(look: Look = PLAYER): Rig {
  if (kit.worker) return buildModelWorker(look);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = mat(look.skin, 0.7), pants = mat(look.pants, 0.85), shirt = mat(look.shirt, 0.85);
  const vest = mat(look.vest, 0.55), hat = mat(look.hat, 0.3), hair = mat(look.hair, 0.9);
  const boot = mat(0x4a3322, 0.8), sole = mat(0x1d1a18, 0.9), glove = mat(look.glove, 0.85);
  const strip = mat(0xf2f6d0, 0.25, 0.2, 0x8a8a70, 0.6);
  const white = mat(0xf7f4ee, 0.4), dark = mat(0x1a1614, 0.4);

  const leg = (x: number) => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.83, 0);
    body.add(hip);
    part(cap(0.094, 0.24), pants, 0, -0.17, 0, hip);
    const knee = new THREE.Group();
    knee.position.y = -0.37;
    hip.add(knee);
    part(cap(0.078, 0.22), pants, 0, -0.15, 0, knee);
    part(rbox(0.15, 0.13, 0.28, 0.05), boot, 0, -0.37, 0.05, knee);
    part(rbox(0.16, 0.04, 0.3, 0.015), sole, 0, -0.435, 0.05, knee);
    return { hip, knee };
  };
  const L = leg(0.11), R = leg(-0.11);
  part(rbox(0.34, 0.2, 0.22, 0.08), pants, 0, 0.98, 0, body);
  part(rbox(0.35, 0.05, 0.23, 0.02), mat(0x3a2a1c, 0.6), 0, 1.07, 0, body);
  part(cap(0.16, 0.26), shirt, 0, 1.3, 0, body).scale.set(1.3, 1, 0.85);
  part(cap(0.168, 0.2), vest, 0, 1.27, 0, body).scale.set(1.32, 1, 0.9);
  for (const y of [1.19, 1.33]) {
    part(new THREE.CylinderGeometry(0.171, 0.171, 0.035, 24, 1, true), strip, 0, y, 0, body).scale.set(1.33, 1, 0.91);
  }
  part(rbox(0.09, 0.08, 0.03, 0.01), mat(look.vest, 0.7), 0.09, 1.25, 0.155, body);
  for (const x of [0.23, -0.23]) part(sph(0.085), shirt, x, 1.44, 0, body);
  part(new THREE.CylinderGeometry(0.055, 0.06, 0.12, 12), skin, 0, 1.55, 0, body);

  const head = new THREE.Group();
  head.position.set(0, 1.58, 0.01);
  body.add(head);
  part(sph(0.118, 20, 16), skin, 0, 0.12, 0, head).scale.set(0.92, 1.08, 1);
  part(rbox(0.15, 0.08, 0.12, 0.04), skin, 0, 0.04, 0.025, head);
  const nose = part(cap(0.022, 0.03, 8), skin, 0, 0.115, 0.112, head);
  nose.rotation.x = Math.PI / 2.4;
  for (const s of [1, -1]) {
    part(sph(0.032, 10, 8), skin, s * 0.11, 0.12, 0, head).scale.set(0.5, 1, 0.8);
    part(sph(0.02, 10, 8), white, s * 0.042, 0.145, 0.098, head);
    part(sph(0.012, 8, 6), dark, s * 0.042, 0.145, 0.114, head);
    part(rbox(0.05, 0.013, 0.016, 0.005), hair, s * 0.042, 0.176, 0.106, head);
  }
  part(rbox(0.06, 0.012, 0.01, 0.004), mat(0xa55a4a, 0.6), 0, 0.065, 0.1, head);
  part(sph(0.12, 16, 10), hair, 0, 0.13, -0.025, head).scale.set(0.97, 0.75, 0.92);
  part(new THREE.SphereGeometry(0.135, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), hat, 0, 0.18, 0, head).scale.set(1, 0.9, 1.1);
  part(new THREE.CylinderGeometry(0.16, 0.16, 0.016, 26), hat, 0, 0.185, 0.03, head).scale.set(1, 1, 1.18);
  part(rbox(0.035, 0.025, 0.26, 0.01), hat, 0, 0.3, 0, head);

  const arm = (x: number) => {
    const sh = new THREE.Group();
    sh.position.set(x, 1.43, 0);
    body.add(sh);
    part(cap(0.058, 0.2), shirt, 0, -0.15, 0, sh);
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    part(cap(0.05, 0.18), skin, 0, -0.12, 0, el);
    part(rbox(0.08, 0.1, 0.065, 0.03), glove, 0, -0.29, 0, el);
    return { sh, el };
  };
  const AL = arm(0.26), AR = arm(-0.26);

  const carry = new THREE.Group();
  carry.position.set(0, 1.02, 0.42);
  body.add(carry);
  // everything above the hips sits a little lower: shorter, human-length legs
  for (const o of body.children) if (o !== L.hip && o !== R.hip) o.position.y -= 0.1;
  root.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return {
    root, body, head, carry,
    legL: L.hip, legR: R.hip, kneeL: L.knee, kneeR: R.knee,
    armL: AL.sh, armR: AR.sh, elbowL: AL.el, elbowR: AR.el,
    handY: -0.29, headTop: 0.23,
  };
}

/**
 * Walk / run / carry animation for a builder. The stride eases in and out instead of snapping,
 * knees bend as each leg swings through, the hips bob twice a stride and the shoulders twist
 * against the legs.
 */
export function animateRig(rig: Rig, st: { walk: number; amt?: number }, speed: number, maxSpeed: number, holding: boolean, dt: number) {
  st.amt = damp(st.amt ?? 0, Math.min(1, speed / maxSpeed), 6, dt);
  const amt = st.amt;
  if (rig.mix && rig.acts) {
    // the model's own animations, blended as the pace changes
    const A = rig.acts;
    const carry = holding && rig.carryMoves && A.cwalk;
    const workKey = rig.workMove === 'chop' && A.chop ? 'chop' : 'work';
    const want = speed > 3.4 && !carry ? 'run' : speed > 0.15 ? (carry ? 'cwalk' : 'walk') : rig.work ? workKey : carry ? 'cidle' : 'idle';
    if (want !== rig.cur && A[want]) {
      const from = rig.cur ? A[rig.cur] : undefined;
      A[want].reset().setEffectiveWeight(1).play();
      if (from) from.crossFadeTo(A[want], 0.2, false);
      rig.cur = want;
    }
    if (A.walk) A.walk.timeScale = Math.min(1.7, Math.max(0.6, speed / 1.5));
    if (A.run) A.run.timeScale = Math.min(1.4, Math.max(0.75, speed / 5));
    if (A.work && rig.work) A.work.timeScale = A.work.getClip().duration * rig.work;
    if (A.chop && rig.work) A.chop.timeScale = A.chop.getClip().duration * rig.work;
    if (A.cwalk) A.cwalk.timeScale = Math.min(1.6, Math.max(0.6, speed / 1.4));
    rig.mix.update(dt);
    return;
  }
  st.walk += dt * (3.4 + speed * 1.45) * (0.35 + 0.65 * amt);
  const sw = Math.sin(st.walk), cw = Math.cos(st.walk);
  const ease = (v: number, to: number) => damp(v, to, 18, dt);
  rig.legL.rotation.x = ease(rig.legL.rotation.x, sw * 0.58 * amt);
  rig.legR.rotation.x = ease(rig.legR.rotation.x, -sw * 0.58 * amt);
  // a knee folds while its leg swings forward, and straightens to take the weight
  rig.kneeL.rotation.x = ease(rig.kneeL.rotation.x, (Math.max(0, cw) * 1.0 + 0.06) * amt);
  rig.kneeR.rotation.x = ease(rig.kneeR.rotation.x, (Math.max(0, -cw) * 1.0 + 0.06) * amt);
  const hold = -1.2;
  rig.armL.rotation.x = damp(rig.armL.rotation.x, holding ? hold : -sw * 0.48 * amt, 12, dt);
  rig.armR.rotation.x = damp(rig.armR.rotation.x, holding ? hold : sw * 0.48 * amt, 12, dt);
  rig.elbowL.rotation.x = damp(rig.elbowL.rotation.x, holding ? -0.55 : -0.2 - Math.max(0, -sw) * 0.35 * amt, 12, dt);
  rig.elbowR.rotation.x = damp(rig.elbowR.rotation.x, holding ? -0.55 : -0.2 - Math.max(0, sw) * 0.35 * amt, 12, dt);
  rig.armL.rotation.z = damp(rig.armL.rotation.z, holding ? -0.1 : 0.07, 10, dt);
  rig.armR.rotation.z = damp(rig.armR.rotation.z, holding ? 0.1 : -0.07, 10, dt);
  rig.body.position.y = (Math.cos(st.walk * 2) * 0.022 - 0.012) * amt;
  rig.body.rotation.x = damp(rig.body.rotation.x, amt * 0.08 - (holding ? 0.04 : 0), 8, dt);
  rig.body.rotation.y = damp(rig.body.rotation.y, sw * 0.07 * amt, 12, dt);
  rig.body.rotation.z = sw * 0.025 * amt;
  rig.head.rotation.x = -amt * 0.05;
  rig.head.rotation.y = -sw * 0.06 * amt;
}

/* ================================================================== zombies */

const hash = (x: number, y: number, z: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

interface Place { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }

/** One body part: positioned, coloured per vertex (with blotchy skin), tagged with the bone that moves it. */
function piece(g: THREE.BufferGeometry, hex: number, bone: number, p: Place, mottle = 0, blood = 0) {
  // every part un-indexed so they can all be merged into one mesh
  const c = g.index ? g.toNonIndexed() : g.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0)),
    new THREE.Vector3(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1),
  );
  c.applyMatrix4(m);
  const pos = c.getAttribute('position');
  const n = pos.count;
  const col = new Float32Array(n * 3), bones = new Float32Array(n);
  const base = new THREE.Color(hex), gore = new THREE.Color(0x6e1a14), v = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = hash(Math.round(x * 9), Math.round(y * 9), Math.round(z * 9));
    v.copy(base).multiplyScalar(1 - mottle + k * mottle * 2);
    if (blood && hash(Math.round(x * 5), Math.round(y * 5), Math.round(z * 5)) > 1 - blood) v.copy(gore);
    col[i * 3] = v.r;
    col[i * 3 + 1] = v.g;
    col[i * 3 + 2] = v.b;
    bones[i] = bone;
  }
  c.setAttribute('color', new THREE.BufferAttribute(col, 3));
  c.setAttribute('aBone', new THREE.BufferAttribute(bones, 1));
  return c;
}

/**
 * Big, hunched, muscular zombie (about 1.95 m), split into a body mesh and a shirt mesh
 * (the shirt takes a colour per zombie). Faces +Z. Bones: 0 torso, 1/2 legs, 3/4 arms, 5 head.
 */
export function zombieGeometries() {
  const skin = 0x8ea57a, skinD = 0x6c8360, pants = 0x3b4256, dark = 0x26252a, hairC = 0x2b2520, wound = 0x5e1712;
  const C = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 9);
  const S = (r: number) => new THREE.SphereGeometry(r, 11, 8);
  const B = (w: number, h: number, d: number, r = 0.03) => rbox(w, h, d, r, 1);
  const parts: THREE.BufferGeometry[] = [];
  for (const [side, bone] of [[1, 1], [-1, 2]] as const) {
    const x = side * 0.16;
    parts.push(piece(C(0.115, 0.32), pants, bone, { x, y: 0.74 }, 0.08));
    parts.push(piece(C(0.1, 0.2), pants, bone, { x, y: 0.42 }, 0.1, side > 0 ? 0.15 : 0));
    parts.push(piece(C(0.08, 0.14), skinD, bone, { x, y: 0.2 }, 0.25));
    parts.push(piece(B(0.17, 0.11, 0.32), dark, bone, { x, y: 0.06, z: 0.06 }));
  }
  parts.push(piece(B(0.44, 0.24, 0.28, 0.09), pants, 0, { y: 0.98 }, 0.08));
  // bare belly under a torn shirt, thick neck
  parts.push(piece(S(0.18), skin, 0, { y: 1.1, z: 0.07, sx: 1.25, sy: 0.6, sz: 0.85 }, 0.3));
  parts.push(piece(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 10), skin, 0, { y: 1.6, z: 0.15, rx: 0.5 }, 0.3));
  // arms: huge shoulders and biceps reaching forward
  for (const [side, bone] of [[1, 3], [-1, 4]] as const) {
    const x = side * 0.36;
    parts.push(piece(S(0.125), skin, bone, { x, y: 1.5, z: 0.08 }, 0.3));
    parts.push(piece(C(0.092, 0.24), skin, bone, { x: side * 0.38, y: 1.45, z: 0.27, rx: 1.3 }, 0.3));
    parts.push(piece(S(0.095), skin, bone, { x: side * 0.38, y: 1.5, z: 0.27, sx: 1, sy: 0.9, sz: 1.2 }, 0.3));
    parts.push(piece(C(0.078, 0.25), skinD, bone, { x: side * 0.39, y: 1.42, z: 0.6, rx: 1.48 }, 0.3, side < 0 ? 0.12 : 0));
    parts.push(piece(B(0.13, 0.08, 0.15), skin, bone, { x: side * 0.39, y: 1.39, z: 0.82 }, 0.3));
    for (let f = -1; f <= 1; f++) {
      parts.push(piece(C(0.02, 0.07), skinD, bone, { x: side * 0.39 + f * 0.04, y: 1.35, z: 0.9, rx: 2.3 }, 0.2));
    }
    parts.push(piece(S(0.04), wound, bone, { x: side * 0.45, y: 1.44, z: 0.55, sx: 0.5 }));
  }
  // head: heavy brow, sunken glowing eyes, open jaw with teeth, patchy hair
  const H = 5;
  parts.push(piece(S(0.14), skin, H, { y: 1.75, z: 0.21, sx: 0.95, sy: 1.02, sz: 1.05 }, 0.35));
  parts.push(piece(B(0.25, 0.05, 0.08, 0.02), skinD, H, { y: 1.8, z: 0.33 }, 0.2));
  for (const s of [1, -1]) {
    parts.push(piece(S(0.036), 0x140f0f, H, { x: s * 0.052, y: 1.765, z: 0.325 }));
    parts.push(piece(S(0.016), 0xfff59a, H, { x: s * 0.052, y: 1.765, z: 0.352 }));
    parts.push(piece(S(0.035), skinD, H, { x: s * 0.135, y: 1.75, z: 0.2, sx: 0.45 }, 0.2));
  }
  parts.push(piece(C(0.022, 0.035), skinD, H, { y: 1.73, z: 0.36, rx: 1.3 }));
  parts.push(piece(B(0.15, 0.05, 0.05, 0.015), 0x2a0e0c, H, { y: 1.665, z: 0.33 }));
  parts.push(piece(B(0.12, 0.018, 0.02, 0.006), 0xe8dcb5, H, { y: 1.688, z: 0.352 }));
  parts.push(piece(B(0.17, 0.05, 0.13), skin, H, { y: 1.625, z: 0.28, rx: 0.35 }, 0.3));
  parts.push(piece(S(0.08), hairC, H, { x: 0.05, y: 1.86, z: 0.17, sx: 1, sy: 0.35, sz: 1.2 }));
  parts.push(piece(S(0.07), hairC, H, { x: -0.07, y: 1.82, z: 0.1, sx: 1, sy: 0.4, sz: 1 }));
  const body = mergeGeometries(parts)!;

  // shirt: torn, blood-stained, takes each zombie's own colour
  const shirt = mergeGeometries([
    piece(C(0.21, 0.26), 0xffffff, 0, { y: 1.33, z: 0.05, rx: 0.22, sx: 1.5, sz: 0.95 }, 0.12, 0.18),
    piece(S(0.14), 0xffffff, 0, { y: 1.55, z: 0.06, sx: 2.1, sy: 0.55, sz: 1.05 }, 0.12, 0.12),
  ])!;
  return { body, shirt };
}

/**
 * Zombie dog (about 0.8 m at the head), faces +Z. Bones: 6-9 legs (front left, front right,
 * back left, back right), 10 tail, 11 head.
 */
export function dogGeometry() {
  const fur = 0x6f6252, furD = 0x4b4136, rib = 0xd8ccb2, gore = 0x6e1a14;
  const C = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 8);
  const S = (r: number) => new THREE.SphereGeometry(r, 10, 8);
  const B = (w: number, h: number, d: number, r = 0.02) => rbox(w, h, d, r, 1);
  const parts: THREE.BufferGeometry[] = [];
  // lean body, deep chest, ribs showing through torn hide
  parts.push(piece(C(0.15, 0.5), fur, 0, { y: 0.58, rx: Math.PI / 2, sx: 0.85 }, 0.35, 0.1));
  parts.push(piece(S(0.19), fur, 0, { y: 0.6, z: 0.25, sx: 0.85, sy: 1, sz: 1.1 }, 0.35, 0.12));
  for (let i = 0; i < 4; i++) {
    for (const sd of [1, -1]) parts.push(piece(C(0.018, 0.14), rib, 0, { x: sd * 0.135, y: 0.56, z: 0.18 - i * 0.075, rz: sd * 0.3 }));
  }
  parts.push(piece(S(0.07), gore, 0, { x: 0.12, y: 0.6, z: 0.05, sx: 0.5 }));
  parts.push(piece(S(0.06), gore, 0, { x: -0.1, y: 0.64, z: -0.2, sx: 0.5 }));
  // spine ridge
  for (let i = 0; i < 6; i++) parts.push(piece(S(0.03), furD, 0, { y: 0.74 - Math.abs(i - 2) * 0.01, z: 0.3 - i * 0.12 }));
  // legs
  for (const [x, z, bone] of [[0.12, 0.34, 6], [-0.12, 0.34, 7], [0.12, -0.36, 8], [-0.12, -0.36, 9]] as const) {
    const back = z < 0 ? 1 : 0;
    parts.push(piece(C(0.06, 0.18), fur, bone, { x, y: 0.4, z: z - back * 0.04, rx: back * 0.35 }, 0.3));
    parts.push(piece(C(0.04, 0.2), furD, bone, { x, y: 0.18, z }, 0.3));
    parts.push(piece(B(0.08, 0.05, 0.12), 0x2a2420, bone, { x, y: 0.03, z: z + 0.03 }));
  }
  // tail
  parts.push(piece(C(0.03, 0.28), furD, 10, { y: 0.6, z: -0.6, rx: -2.3 }, 0.2));
  // head: neck, skull, long snout, open jaw, teeth, glowing eyes, torn ears
  parts.push(piece(C(0.08, 0.16), fur, 11, { y: 0.7, z: 0.45, rx: 1.0 }, 0.3));
  parts.push(piece(S(0.12), fur, 11, { y: 0.8, z: 0.58, sx: 0.9, sy: 0.85, sz: 1 }, 0.3));
  parts.push(piece(B(0.12, 0.09, 0.2, 0.03), furD, 11, { y: 0.77, z: 0.73 }, 0.2));
  parts.push(piece(S(0.03), 0x161210, 11, { y: 0.79, z: 0.84 }));
  parts.push(piece(B(0.1, 0.035, 0.16), 0x3a1210, 11, { y: 0.69, z: 0.71, rx: 0.4 }));
  for (const sd of [1, -1]) {
    parts.push(piece(B(0.012, 0.04, 0.012, 0.004), 0xf0e6c8, 11, { x: sd * 0.04, y: 0.725, z: 0.8 }));
    parts.push(piece(S(0.024), 0xffd23a, 11, { x: sd * 0.055, y: 0.83, z: 0.67 }));
    parts.push(piece(new THREE.ConeGeometry(0.04, 0.11, 5), furD, 11, { x: sd * 0.07, y: 0.93, z: 0.53, rz: -sd * 0.3 }));
  }
  return mergeGeometries(parts)!;
}

/**
 * Zombie bear: same skeleton as the dog (bones 6-9 legs, 10 tail, 11 head) so it shares the
 * animation, but massive: thick legs with claws, a big hump, a broad head with an open jaw.
 * Drawn at about twice the dog's size.
 */
export function bearGeometry() {
  const fur = 0x5c3f2a, furD = 0x3e2a1c, gore = 0x6e1a14, bone = 0xd8ccb2, claw = 0xe8e0c8;
  const C = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 9);
  const S = (r: number) => new THREE.SphereGeometry(r, 12, 9);
  const B = (w: number, h: number, d: number, r = 0.02) => rbox(w, h, d, r, 1);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(piece(C(0.24, 0.42), fur, 0, { y: 0.6, rx: Math.PI / 2, sx: 0.95 }, 0.3, 0.08));
  parts.push(piece(S(0.25), fur, 0, { y: 0.74, z: 0.18, sx: 1.05, sy: 0.95, sz: 1 }, 0.3, 0.1));
  parts.push(piece(S(0.2), fur, 0, { y: 0.66, z: -0.28, sx: 1.05 }, 0.3));
  // torn flank showing ribs, wounds
  for (let i = 0; i < 3; i++) parts.push(piece(C(0.02, 0.16), bone, 0, { x: 0.215, y: 0.6, z: 0.1 - i * 0.08, rz: 0.25 }));
  parts.push(piece(S(0.09), gore, 0, { x: 0.2, y: 0.6, z: 0.02, sx: 0.4, sy: 1.1 }));
  parts.push(piece(S(0.07), gore, 0, { x: -0.21, y: 0.7, z: -0.15, sx: 0.4 }));
  // legs: thick, with paws and claws
  for (const [x, z, b] of [[0.15, 0.34, 6], [-0.15, 0.34, 7], [0.15, -0.36, 8], [-0.15, -0.36, 9]] as const) {
    parts.push(piece(C(0.095, 0.2), fur, b, { x, y: 0.38, z }, 0.3));
    parts.push(piece(C(0.08, 0.14), furD, b, { x, y: 0.15, z }, 0.3));
    parts.push(piece(B(0.15, 0.07, 0.17, 0.03), furD, b, { x, y: 0.035, z: z + 0.03 }));
    for (let f = -1; f <= 1; f++) parts.push(piece(new THREE.ConeGeometry(0.014, 0.06, 4), claw, b, { x: x + f * 0.04, y: 0.03, z: z + 0.13, rx: Math.PI / 2 }));
  }
  parts.push(piece(S(0.06), furD, 10, { y: 0.68, z: -0.5 }));
  // head
  parts.push(piece(C(0.13, 0.1), fur, 11, { y: 0.72, z: 0.42, rx: 1.2 }, 0.3));
  parts.push(piece(S(0.17), fur, 11, { y: 0.8, z: 0.58, sx: 1.05, sy: 0.9 }, 0.3));
  parts.push(piece(B(0.15, 0.11, 0.16, 0.04), 0x8a6a4c, 11, { y: 0.74, z: 0.73 }, 0.2));
  parts.push(piece(S(0.035), 0x141010, 11, { y: 0.78, z: 0.82 }));
  parts.push(piece(B(0.13, 0.04, 0.14), 0x3a1210, 11, { y: 0.66, z: 0.7, rx: 0.45 }));
  for (const sd of [1, -1]) {
    parts.push(piece(B(0.015, 0.05, 0.015, 0.004), claw, 11, { x: sd * 0.05, y: 0.69, z: 0.79 }));
    parts.push(piece(S(0.026), 0xff3a1a, 11, { x: sd * 0.07, y: 0.85, z: 0.7 }));
    parts.push(piece(S(0.05), furD, 11, { x: sd * 0.12, y: 0.95, z: 0.54, sz: 0.5 }));
  }
  parts.push(piece(S(0.04), gore, 11, { x: -0.1, y: 0.86, z: 0.62, sx: 0.5 }));
  return mergeGeometries(parts)!;
}

const ZOMBIE_GLSL = /* glsl */ `
attribute float aBone;
attribute vec4 aAnim;
mat3 zRotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 zRotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
mat3 zRotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 zBone(out vec3 piv) {
  piv = vec3(0.);
  if (aBone > 0.5 && aBone < 2.5) {
    float side = aBone < 1.5 ? 1. : -1.;
    piv = vec3(0., .95, 0.);
    return zRotX(sin(aAnim.x) * .62 * aAnim.y * side);
  }
  if (aBone > 2.5 && aBone < 4.5) {
    float side = aBone < 3.5 ? 1. : -1.;
    piv = vec3(side * .36, 1.5, .08);
    float pound = aAnim.z * (side > 0. ? 1. : -1.);
    return zRotX(-max(0., pound) * .9 + sin(aAnim.x * .5 + side) * .14 * aAnim.y);
  }
  if (aBone > 4.5 && aBone < 5.5) {
    piv = vec3(0., 1.6, .15);
    return zRotZ(aAnim.w) * zRotX(sin(aAnim.x) * .07);
  }
  if (aBone > 5.5 && aBone < 9.5) {
    float b = floor(aBone + .5);
    float front = b < 7.5 ? 1. : -1.;
    float ph = (b == 6. || b == 9.) ? 0. : 3.14159;
    piv = vec3(0., .5, .36 * front);
    return zRotX(sin(aAnim.x + ph) * .8 * aAnim.y);
  }
  if (aBone > 9.5 && aBone < 10.5) {
    piv = vec3(0., .64, -.45);
    return zRotY(sin(aAnim.w) * .7);
  }
  if (aBone > 10.5) {
    piv = vec3(0., .66, .42);
    return zRotX(aAnim.z * .45 + sin(aAnim.x * 2.) * .07 * aAnim.y);
  }
  return mat3(1.);
}
`;

/** Make a material bend legs, arms and head per zombie (instanced attribute aAnim). */
export function patchZombieMaterial(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + ZOMBIE_GLSL)
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 zPn; mat3 zMn = zBone(zPn);\nvec3 objectNormal = zMn * vec3( normal );\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif',
      )
      .replace('#include <begin_vertex>', 'vec3 zPv; mat3 zMv = zBone(zPv);\nvec3 transformed = zMv * (position - zPv) + zPv;');
  };
  m.customProgramCacheKey = () => 'zombie-bones';
  return m;
}
