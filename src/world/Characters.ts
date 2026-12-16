import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/*
 * Skinned, animated people (CC0 Quaternius "Universal Base Characters" + "Universal Animation Library" 1 & 2).
 * Clothing is painted on in a shader from each vertex's skin weights (legs -> trousers, torso/arms -> shirt,
 * feet -> boots), so every survivor and zombie can wear different colours, sleeve lengths, tears and blood.
 */

const BASE = '/assets/chars';
export type Sex = 'male' | 'female';
export type Part = 'lower' | 'upper';

const LOWER = /^(pelvis|thigh_[lr]|calf_[lr]|foot_[lr]|ball_[lr])\./;

interface ClipSet { lower: Record<string, THREE.AnimationClip>; upper: Record<string, THREE.AnimationClip>; dur: Record<string, number> }
interface BaseChar { scene: THREE.Object3D; scale: number; fwdYaw: number; height: number }

/** Metres travelled per loop cycle, measured from the foot motion so feet don't slide. */
export const STRIDE: Record<string, number> = {};

export const CharLib = {
  ready: false,
  bases: {} as Record<Sex, BaseChar>,
  hair: {} as Record<string, THREE.Object3D>,
  clips: {} as Record<Sex, ClipSet>,
  skinTex: {} as Record<string, THREE.Texture>,

  async load(onProgress?: (p: number) => void) {
    const gl = new GLTFLoader();
    const tl = new THREE.TextureLoader();
    const files = ['male', 'female', 'hair_simpleparted', 'hair_long', 'hair_buzzed', 'hair_buns', 'hair_beard', 'hair_buzzedfemale'];
    let done = 0;
    const total = files.length + 3;
    const tick = () => onProgress?.(++done / total);
    try {
      const [gltfs, anims, light] = await Promise.all([
        Promise.all(files.map((f) => gl.loadAsync(`${BASE}/${f}.gltf`).then((g) => { tick(); return g; }))),
        fetch(`${BASE}/anims.json`).then((r) => r.json()).then((j) => { tick(); return j as Record<string, { d: number; tracks: { n: string; t: number[]; v: number[] }[] }>; }),
        Promise.all(['T_Superhero_Male_Ligh.jpg', 'T_Superhero_Female_Light_BaseColor.jpg'].map((u) => tl.loadAsync(`${BASE}/${u}`).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t; }))),
      ]);
      tick();
      files.forEach((f, i) => {
        const s = gltfs[i].scene;
        if (f === 'male' || f === 'female') this.bases[f] = measure(s);
        else this.hair[f.replace('hair_', '')] = s;
      });
      this.skinTex.maleLight = light[0];
      this.skinTex.femaleLight = light[1];
      for (const sex of ['male', 'female'] as Sex[]) {
        const pelvis = this.bases[sex].scene.getObjectByName('pelvis')!;
        const k = pelvis.position.z / 0.9167; // animation rig hip height -> this body's
        const set: ClipSet = { lower: {}, upper: {}, dur: {} };
        for (const [name, c] of Object.entries(anims)) {
          const tracks = c.tracks.filter((t) => !t.n.startsWith('root.')).map((t) => {
            if (t.n.endsWith('.position')) return new THREE.VectorKeyframeTrack(t.n, t.t, t.v.map((v) => v * k));
            return new THREE.QuaternionKeyframeTrack(t.n, t.t, t.v);
          });
          set.lower[name] = new THREE.AnimationClip(name + ':lo', c.d, tracks.filter((t) => LOWER.test(t.name)));
          set.upper[name] = new THREE.AnimationClip(name + ':up', c.d, tracks.filter((t) => !LOWER.test(t.name)));
          set.dur[name] = c.d;
        }
        this.clips[sex] = set;
      }
      measureStrides(this.bases.male, this.clips.male);
      this.ready = true;
    } catch (e) {
      console.warn('Characters failed to load; using simple figures.', e);
    }
    tick();
  },
};

function measure(scene: THREE.Object3D): BaseChar {
  scene.updateMatrixWorld(true);
  const p = (n: string) => scene.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
  const head = p('Head'), foot = p('foot_l'), ball = p('ball_l');
  const height = head.y + 0.2 - Math.min(foot.y, 0);
  const fwd = ball.sub(foot);
  return { scene, scale: 1, fwdYaw: Math.atan2(fwd.x, fwd.z), height };
}

/** Sample the gait loops and measure how far a planted foot travels per cycle. */
function measureStrides(base: BaseChar, set: ClipSet) {
  const model = SkeletonUtils.clone(base.scene);
  const mixer = new THREE.AnimationMixer(model);
  const foot = model.getObjectByName('foot_l')!, pelvis = model.getObjectByName('pelvis')!;
  const fw = new THREE.Vector3(Math.sin(base.fwdYaw), 0, Math.cos(base.fwdYaw));
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const name of ['walk', 'jog', 'sprint', 'crouchWalk', 'zWalk', 'carry']) {
    if (!set.lower[name]) continue;
    const act = mixer.clipAction(set.lower[name]);
    act.play();
    const d = set.dur[name];
    // Ground speed of the clip: how fast the planted foot slides backward under the pelvis
    // while it is on the ground. Distance per loop = that speed x clip length, so moving the
    // body at speed s means advancing the clip at s / stride loops per second: no foot slide.
    const N = 120;
    const fs: number[] = [], ys: number[] = [];
    for (let i = 0; i < N; i++) {
      act.time = (i / N) * d;
      mixer.update(0);
      model.updateMatrixWorld(true);
      foot.getWorldPosition(a); pelvis.getWorldPosition(b);
      fs.push(a.clone().sub(b).dot(fw));
      ys.push(a.y);
    }
    act.stop();
    mixer.uncacheAction(set.lower[name]);
    const minY = Math.min(...ys);
    const v: number[] = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if (ys[i] < minY + 0.025 && ys[j] < minY + 0.025) v.push(-(fs[j] - fs[i]) / (d / N));
    }
    v.sort((x, y) => x - y);
    const ground = v.length >= 3 ? v[Math.floor(v.length / 2)] : 0;
    const lo = Math.min(...fs), hi = Math.max(...fs);
    STRIDE[name] = ground > 0.2 ? ground * d : Math.max(0.6, 2 * (hi - lo));
  }
}

// ---------- clothing shader ----------
const GROUPS: [string, RegExp][] = [
  ['leg', /^(pelvis|thigh_|calf_)/], ['torso', /^(spine_|clavicle_)/], ['upper', /^upperarm_/], ['lower', /^lowerarm_/],
  ['foot', /^(foot_|ball_)/], ['hand', /^(hand_|index|middle|pinky|ring|thumb)/], ['head', /^(neck|Head)/],
];
const clothAttrCache = new WeakMap<THREE.BufferGeometry, true>();

function addClothAttributes(mesh: THREE.SkinnedMesh) {
  const geo = mesh.geometry;
  if (clothAttrCache.has(geo)) return;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const grp = names.map((n) => GROUPS.findIndex(([, re]) => re.test(n)));
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, pos = geo.attributes.position;
  const n = pos.count;
  const a1 = new Float32Array(n * 4), a2 = new Float32Array(n * 4);
  // height fraction in the rest pose
  const v = new THREE.Vector3();
  let minY = Infinity, maxY = -Infinity;
  const ys = new Float32Array(n);
  mesh.updateMatrixWorld(true);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); ys[i] = v.y; minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
  for (let i = 0; i < n; i++) {
    const w = [0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < 4; k++) { const g = grp[si.getComponent(i, k)]; if (g >= 0) w[g] += sw.getComponent(i, k); }
    a1.set([w[0], w[1], w[2], w[3]], i * 4);
    a2.set([w[4], w[5], w[6], (ys[i] - minY) / (maxY - minY)], i * 4);
  }
  geo.setAttribute('aCloth', new THREE.BufferAttribute(a1, 4));
  geo.setAttribute('aCloth2', new THREE.BufferAttribute(a2, 4));
  clothAttrCache.set(geo, true);
}

export interface ClothUniforms {
  uShirt: { value: THREE.Color }; uPants: { value: THREE.Color }; uBoots: { value: THREE.Color }; uSkinTint: { value: THREE.Color };
  uSleeve: { value: THREE.Vector2 }; uWaist: { value: number }; uBootTop: { value: number };
  uDecay: { value: number }; uBlood: { value: number }; uTear: { value: number }; uSeed: { value: number }; uJacket: { value: number };
}

const NOISE = /* glsl */ `
float lsHash(vec3 p){ p = fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float lsNoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(lsHash(i+vec3(0,0,0)),lsHash(i+vec3(1,0,0)),f.x),mix(lsHash(i+vec3(0,1,0)),lsHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(lsHash(i+vec3(0,0,1)),lsHash(i+vec3(1,0,1)),f.x),mix(lsHash(i+vec3(0,1,1)),lsHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float lsFbm(vec3 p){ return lsNoise(p)*0.5+lsNoise(p*2.03)*0.25+lsNoise(p*4.11)*0.125+lsNoise(p*8.3)*0.0625; }
`;

function clothMaterial(src: THREE.MeshStandardMaterial, u: ClothUniforms): THREE.MeshStandardMaterial {
  const m = src.clone();
  m.userData.cloth = u;
  m.customProgramCacheKey = () => 'ls-cloth';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCloth; attribute vec4 aCloth2; varying vec4 vCloth; varying vec4 vCloth2; varying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = aCloth; vCloth2 = aCloth2; vRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vCloth; varying vec4 vCloth2; varying vec3 vRest;
uniform vec3 uShirt, uPants, uBoots, uSkinTint; uniform vec2 uSleeve; uniform float uWaist, uBootTop, uDecay, uBlood, uTear, uSeed, uJacket;
float lsCloth = 0.0; float lsBoot = 0.0;
${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float y = vCloth2.w;
  vec3 rp = vRest * 9.0 + uSeed;
  float leg = vCloth.x, torso = vCloth.y, upArm = vCloth.z, loArm = vCloth.w, foot = vCloth2.x;
  float boot = max(step(0.5, foot), step(0.5, leg) * (1.0 - smoothstep(uBootTop - 0.004, uBootTop + 0.004, y)));
  float pants = step(0.5, leg + foot) * (1.0 - boot);
  pants = max(pants, step(0.5, torso) * (1.0 - smoothstep(uWaist - 0.006, uWaist + 0.006, y)));
  float shirt = step(0.5, torso) * (1.0 - pants);
  // sleeves: x = upper arm covered, y = forearm covered
  shirt = max(shirt, step(0.5, upArm) * uSleeve.x);
  shirt = max(shirt, step(0.5, loArm) * uSleeve.y * (1.0 - step(0.5, vCloth2.y)));
  // ragged holes on the dead
  float tear = step(1.0 - uTear * 0.55, lsFbm(rp * 0.6 + 3.1));
  shirt *= 1.0 - tear; pants *= 1.0 - tear * step(0.6, lsNoise(rp * 0.4));
  float n = lsFbm(rp * 3.0);
  float weave = 0.9 + 0.1 * lsNoise(rp * 40.0);
  vec3 shirtC = uShirt * (0.78 + 0.35 * n) * weave;
  // a jacket: darker panels and a zip line down the front
  shirtC = mix(shirtC, shirtC * 0.72, uJacket * step(0.6, lsNoise(rp * 1.5)));
  vec3 pantsC = uPants * (0.75 + 0.4 * n) * weave;
  pantsC *= 1.0 - 0.25 * smoothstep(0.55, 0.9, lsNoise(rp * 1.2 + 7.0)); // dirt patches
  vec3 bootC = uBoots * (0.7 + 0.45 * lsFbm(rp * 5.0));
  vec3 skin = diffuseColor.rgb * uSkinTint;
  // rot: blotchy, veiny skin
  float rot = lsFbm(rp * 1.7 + 11.0);
  skin = mix(skin, skin * vec3(0.72, 0.8, 0.62) * (0.7 + 0.5 * rot), uDecay);
  skin = mix(skin, vec3(0.18, 0.1, 0.09), uDecay * smoothstep(0.62, 0.8, lsFbm(rp * 4.0)) * 0.7);
  vec3 col = skin;
  col = mix(col, pantsC, pants);
  col = mix(col, shirtC, shirt);
  col = mix(col, bootC, boot);
  // blood: splashes, heavier on hands and around the mouth/chest
  float bl = smoothstep(0.58, 0.7, lsFbm(rp * 1.3 + 21.0) + vCloth2.y * 0.25 + step(0.8, y) * 0.1 * uDecay);
  col = mix(col, vec3(0.22, 0.02, 0.02) * (0.6 + 0.6 * n), bl * uBlood);
  diffuseColor.rgb = col;
  lsCloth = max(max(shirt, pants), boot);
  lsBoot = boot;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.93, 0.55, lsBoot), lsCloth);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, lsCloth * 0.85));');
  };
  return m;
}

// ---------- animation blending ----------
/**
 * Every clip is split into a lower body (hips and legs) and upper body part. Each frame the owner says which
 * clips it wants, at what time and weight; weights ease toward that so poses blend instead of popping.
 * An upper-body overlay (aiming, reloading, swinging, hit reactions) replaces the locomotion arms.
 */
export class Animator {
  readonly mixer: THREE.AnimationMixer;
  private acts = new Map<string, { a: THREE.AnimationAction; part: Part; w: number; want: number; time: number }>();
  /** 0..1: how much the upper-body overlay replaces the locomotion upper body. */
  overlay = 0;

  constructor(root: THREE.Object3D, private set: ClipSet) {
    this.mixer = new THREE.AnimationMixer(root);
  }

  dur(name: string) { return this.set.dur[name] ?? 1; }

  private get(name: string, part: Part) {
    const key = name + '|' + part;
    let e = this.acts.get(key);
    if (!e) {
      const a = this.mixer.clipAction(this.set[part][name]);
      a.play();
      a.paused = true;
      a.setEffectiveWeight(0);
      e = { a, part, w: 0, want: 0, time: 0 };
      this.acts.set(key, e);
    }
    return e;
  }

  /** Want a clip on one part this frame (time in seconds into the clip). */
  part(name: string, part: Part, time: number, weight = 1) {
    if (!this.set.dur[name] || weight <= 0) return;
    const e = this.get(name, part);
    e.want += weight;
    e.time = time;
  }

  /** Want a clip on the whole body; its upper half yields to the overlay. */
  body(name: string, time: number, weight = 1) {
    this.part(name, 'lower', time, weight);
    this.part(name, 'upper', time, weight * (1 - this.overlay));
  }

  /** Apply wanted poses. rate: how fast weights ease (per second). */
  update(dt: number, rate = 12) {
    const k = 1 - Math.exp(-rate * dt);
    const sum = { lower: 0, upper: 0 };
    for (const e of this.acts.values()) {
      e.w += (e.want - e.w) * k;
      if (e.want === 0 && e.w < 0.004) e.w = 0;
      sum[e.part] += e.w;
    }
    for (const e of this.acts.values()) {
      const w = sum[e.part] > 0 ? e.w / sum[e.part] : 0;
      e.a.enabled = w > 0;
      e.a.setEffectiveWeight(w);
      if (w > 0) e.a.time = e.time;
      e.want = 0;
    }
    this.mixer.update(0);
  }

  /** Snap to the wanted poses at once (no easing). */
  snap() { for (const e of this.acts.values()) e.w = e.want; this.update(0); }
}

// ---------- characters ----------
export interface CharLook {
  sex: Sex;
  light?: boolean;
  skinTint?: number;
  hair?: string | null;
  hairColor?: number;
  beard?: boolean;
  shirt: number; pants: number; boots: number;
  /** 0 = vest, 1 = short sleeves, 2 = long sleeves */
  sleeves?: 0 | 1 | 2;
  jacket?: boolean;
  /** 0..1 how dead they look */
  decay?: number;
  blood?: number;
  tear?: number;
  height?: number;
  /** Width multiplier (big zombies). */
  bulk?: number;
}

export class Character {
  readonly root = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly anim: Animator;
  readonly bones: Record<'head' | 'neck' | 'chest' | 'spine' | 'hips' | 'handR' | 'handL' | 'spine1', THREE.Object3D>;
  /** Pistol / rifle attach point in the right hand: +Z points out of the barrel. */
  readonly gunGrip = new THREE.Object3D();
  /** Melee attach point: +Z runs up the blade out of the top of the fist. */
  readonly meleeGrip = new THREE.Object3D();
  /** Back attach point (backpack). */
  readonly back = new THREE.Object3D();
  readonly mats: THREE.MeshStandardMaterial[] = [];
  readonly uniforms: ClothUniforms;
  readonly sex: Sex;

  constructor(look: CharLook) {
    const base = CharLib.bases[look.sex];
    this.sex = look.sex;
    this.model = SkeletonUtils.clone(base.scene);
    const holder = new THREE.Group();
    holder.add(this.model);
    holder.rotation.y = -base.fwdYaw;
    const h = look.height ?? (look.sex === 'male' ? 1.8 : 1.7);
    const k = h / base.height;
    const bulk = look.bulk ?? 1;
    holder.scale.set(k * bulk, k, k * bulk);
    this.root.add(holder);
    this.root.rotation.order = 'YXZ';

    const u: ClothUniforms = {
      uShirt: { value: new THREE.Color(look.shirt) }, uPants: { value: new THREE.Color(look.pants) }, uBoots: { value: new THREE.Color(look.boots) },
      uSkinTint: { value: new THREE.Color(look.skinTint ?? 0xffffff) },
      uSleeve: { value: new THREE.Vector2((look.sleeves ?? 1) >= 1 ? 1 : 0, (look.sleeves ?? 1) >= 2 ? 1 : 0) },
      uWaist: { value: 0.535 }, uBootTop: { value: 0.085 },
      uDecay: { value: look.decay ?? 0 }, uBlood: { value: look.blood ?? 0 }, uTear: { value: look.tear ?? 0 },
      uSeed: { value: Math.random() * 50 }, uJacket: { value: look.jacket ? 1 : 0 },
    };
    this.uniforms = u;

    let body: THREE.SkinnedMesh | null = null;
    this.model.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      sm.castShadow = true; sm.receiveShadow = true;
      sm.frustumCulled = false;
      const mat = sm.material as THREE.MeshStandardMaterial;
      if (/^super/i.test(sm.name)) {
        body = sm;
        addClothAttributes(sm);
        const cm = clothMaterial(mat, u);
        if (look.light) cm.map = CharLib.skinTex[look.sex === 'male' ? 'maleLight' : 'femaleLight'];
        sm.material = cm;
        this.mats.push(cm);
      } else if (/eyes/i.test(sm.name) && (look.decay ?? 0) > 0.5) {
        const em = mat.clone();
        em.color.set(0xd8d0a0);
        em.emissive = new THREE.Color(0x5a4a10);
        sm.material = em;
      }
    });

    // hair: rebind its skin to this body's skeleton
    const addHair = (id: string | null | undefined, color: number) => {
      if (!id || !CharLib.hair[id] || !body) return;
      const src = SkeletonUtils.clone(CharLib.hair[id]);
      src.updateMatrixWorld(true);
      src.traverse((o) => {
        const hm = o as THREE.SkinnedMesh;
        if (!hm.isSkinnedMesh) return;
        const bones = hm.skeleton.bones.map((b) => this.model.getObjectByName(b.name) as THREE.Bone);
        const mesh = new THREE.SkinnedMesh(hm.geometry, (hm.material as THREE.MeshStandardMaterial).clone());
        (mesh.material as THREE.MeshStandardMaterial).color.set(color);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        body!.parent!.add(mesh);
        mesh.bind(new THREE.Skeleton(bones, hm.skeleton.boneInverses), hm.bindMatrix);
      });
    };
    addHair(look.hair, look.hairColor ?? 0x3a2a1c);
    if (look.beard) addHair('beard', look.hairColor ?? 0x3a2a1c);

    const B = (n: string) => this.model.getObjectByName(n)!;
    this.bones = { head: B('Head'), neck: B('neck_01'), chest: B('spine_03'), spine: B('spine_02'), spine1: B('spine_01'), hips: B('pelvis'), handR: B('hand_r'), handL: B('hand_l') };
    this.anim = new Animator(this.model, CharLib.clips[look.sex]);
    this.makeAttachPoints();
  }

  /** Put the grips and backpack mount on the bones, calibrated in a pistol-aim pose. */
  private makeAttachPoints() {
    const a = this.anim;
    a.body('pistolAim', 0);
    a.snap();
    this.root.updateMatrixWorld(true);
    const hand = this.bones.handR;
    const wp = hand.getWorldPosition(new THREE.Vector3());
    // the grip sits in the palm, a little toward the fingers
    const fingers = this.model.getObjectByName('middle_01_r')!.getWorldPosition(new THREE.Vector3());
    const palm = wp.clone().lerp(fingers, 0.55);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    // gun: barrel points where the character faces (+Z of root)
    this.gunGrip.position.copy(palm);
    this.gunGrip.quaternion.copy(rootQ);
    this.root.parent?.updateMatrixWorld(true);
    this.root.add(this.gunGrip);
    hand.attach(this.gunGrip);
    // melee: same palm, blade pointing up out of the fist (+Z up), slightly forward
    this.meleeGrip.position.copy(palm);
    this.meleeGrip.quaternion.copy(rootQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.35, 0, 0)));
    this.root.add(this.meleeGrip);
    hand.attach(this.meleeGrip);
    // back: behind the upper spine
    a.body('idle', 0);
    a.snap();
    this.root.updateMatrixWorld(true);
    const chest = this.bones.chest.getWorldPosition(new THREE.Vector3());
    this.back.position.copy(chest).add(new THREE.Vector3(0, -0.05, -0.17).applyQuaternion(rootQ));
    this.back.quaternion.copy(rootQ);
    this.root.add(this.back);
    this.bones.chest.attach(this.back);
  }

  setShadows(on: boolean) { this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = on; }); }

  /** Red flash when hurt. */
  /** Brief hit tint: a faint warm darkening, not a solid red overlay. */
  flash(v: number) { const k = Math.min(1, v) * 0.12; for (const m of this.mats) m.emissive.setRGB(k, k * 0.08, k * 0.05); }

  dispose() {
    for (const m of this.mats) m.dispose();
    this.anim.mixer.stopAllAction();
  }
}

/** A modern hiking pack, built to sit on Character.back (+Z is away from the wearer's back). */
export function buildBackpack(color = 0x4a5a3a): THREE.Group {
  const g = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.8 });
  const rounded = (w: number, h: number, d: number, r: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2); shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r); shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2); shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r); shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 6 });
    geo.translate(0, 0, -d / 2);
    return geo;
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh); return mesh;
  };
  add(rounded(0.32, 0.46, 0.14, 0.07), fabric, 0, 0, -0.1);                 // main bag
  add(rounded(0.24, 0.2, 0.06, 0.05), fabric, 0, -0.08, -0.22);             // front pocket
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 12).rotateZ(Math.PI / 2), dark, 0, 0.27, -0.1); // bedroll on top
  for (const x of [-0.19, 0.19]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x3a6a9a, roughness: 0.4 }), x, -0.08, -0.1); // bottles
  for (const x of [-0.1, 0.1]) add(new THREE.BoxGeometry(0.045, 0.42, 0.015), dark, x, 0.02, 0.01);        // straps
  return g;
}
