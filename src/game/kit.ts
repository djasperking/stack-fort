/**
 * Real 3D characters (Quaternius, from poly.pizza; see public/models/CREDITS.txt).
 *
 * The player and the workers are only a handful, so they use the model as it is: a skinned mesh
 * with its own animation mixer. The horde can be hundreds strong, so each zombie model is "baked":
 * every vertex of every frame of its walk, run, attack, idle and death is worked out once at load
 * and stored in a texture. One instanced mesh per model then draws the whole crowd, each zombie
 * picking its own frame on the GPU.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bytes } from './files';

export type ClipKey = 'idle' | 'walk' | 'run' | 'attack' | 'death' | 'climb' | 'hit';
export interface VatClip {
  start: number;
  n: number;
  loop: boolean;
}
export interface Baked {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  depth: THREE.Material;
  clips: Record<ClipKey, VatClip>;
}
export interface WorkerKit {
  gltf: GLTF;
  /** scale that makes the model the game's human height */
  fit: number;
}

/** One of the cast: a Rocketbox person on the worker's skeleton (tools/people.ts), sharing the worker's moves. */
export interface Person extends WorkerKit {
  clips: Map<string, THREE.AnimationClip>;
}

/** Filled in by loadKit() for the game being opened; empty when the models could not be loaded (the game then draws its own figures). */
export const kit: { people: Map<string, Person>; worker?: WorkerKit; walker?: Baked; walker2?: Baked; brute?: Baked; boss?: Baked; dog?: Baked } = { people: new Map() };

/**
 * Photo-scanned props from Poly Haven (CC0; see tools/convert.ts ?ph): the cannon on its carriage,
 * the stone fort wall pieces by name (e.g. 'wall_thin_straight_01') and the castle gate.
 * Each is missing when its file could not be loaded (the game then builds its own).
 */
export const props: { cannon?: THREE.Group; fort?: Map<string, THREE.Object3D>; gate?: THREE.Group } = {};

type Zed = 'walker' | 'walker2' | 'brute' | 'boss' | 'dog';
const ZEDS: Record<Zed, string> = { walker: 'copzombie', walker2: 'zombiegirl', brute: 'warzombie', boss: 'parasite', dog: 'dog' };
const FOLK = ['folk1', 'folk2', 'folk3', 'folk4', 'folk5', 'folk6', 'folk7', 'folk8'];
const CARS = ['v_french', 'v_lct07', 'v_lct95', 'v_semi', 'v_pickup'];
/** What each game needs: people (p_*.glb), the dead, and things by file name: o_ props, a_ birds, f_ fish and v_ vehicles. */
const NEEDS = {
  fort: { people: ['hero', 'jack', 'smith', 'hauler', 'carrier', 'archer', ...FOLK], dead: ['walker', 'walker2', 'brute', 'boss', 'dog'], things: [] },
  forest: { people: ['hero', 'jack', 'hauler', 'driver', 'sawyer', 'maker', 'carrier', 'tam', ...FOLK], dead: [], things: ['o_wooden_crate_01', 'o_wine_barrel_01', 'o_street_lamp_01', 'o_boulder_01', 'o_tree_stump_01', 'o_wooden_picnic_table', ...CARS] },
  river: { people: ['hero', 'smith', 'hauler', 'driver', 'maker', 'fisher', 'carrier', 'chef', 'tam', 'wren', 'elin', ...FOLK], dead: [], things: ['o_treasure_chest', 'o_wooden_crate_01', 'o_wine_barrel_01', 'o_lifebuoy', 'o_wooden_bucket_01', 'o_wicker_basket_01', 'o_street_lamp_01', 'o_dutch_ship_medium', 'o_boulder_01', 'o_wooden_picnic_table', 'o_ocean_buoy', 'a_duck', 'a_goose', 'f_fish', 'f_shark', ...CARS] },
  town: { people: ['jack', 'smith', 'hauler', 'driver', 'sawyer', 'fisher', 'chef', 'tam', 'archer', 'wren', 'elin', 'soldier', 'soldier2', ...FOLK], dead: ['walker', 'walker2', 'brute', 'boss'], things: ['o_wooden_crate_01', 'o_wine_barrel_01', 'o_wooden_bucket_01', 'o_wicker_basket_01', 'o_boulder_01', 'o_tree_stump_01', ...CARS] },
} satisfies Record<string, { people: string[]; dead: Zed[]; things: string[] }>;
export type GameId = keyof typeof NEEDS;
const things = new Map<string, THREE.Object3D>();
/** A copy of a small thing, standing at a place; null when its file did not load. */
export function thing(name: string, x = 0, y = 0, z = 0, turn = 0, size = 1) {
  const src = things.get(name);
  if (!src) {
    if (import.meta.env.DEV) console.warn(`${name} is not on this game's list (kit.ts)`);
    return null;
  }
  const g = src.clone();
  g.position.set(x, y, z);
  g.rotation.y = turn;
  g.scale.multiplyScalar(size);
  return g;
}

/** The worker's moves for one person: their own hip height, and still fingers (closed for those who hold tools). */
function movesFor(worker: GLTF, scene: THREE.Object3D, grips: boolean) {
  const names = new Set<string>();
  scene.traverse((o) => names.add(o.name));
  const hipsOf = (o: THREE.Object3D) => {
    let y = 0;
    o.traverse((c) => {
      if (!y && /Hips$/.test(c.name)) y = c.position.y;
    });
    return y;
  };
  const k = hipsOf(scene) / (hipsOf(worker.scene) || 1);
  const finger = /Hand(Thumb|Index|Middle|Ring|Pinky)\d/;
  const pose = clipNamed(worker, grips ? 'Chop' : 'Idle');
  for (const t of pose?.tracks ?? []) {
    const [n, p] = t.name.split('.');
    if (finger.test(n) && p === 'quaternion') scene.getObjectByName(n)?.quaternion.fromArray(t.values);
  }
  const out = new Map<string, THREE.AnimationClip>();
  for (const name of ['Idle', 'Walk', 'Run', 'Work', 'Chop', 'CarryIdle', 'CarryWalk', 'Dig']) {
    const c = clipNamed(worker, name)?.clone();
    if (!c) continue;
    c.tracks = c.tracks.filter((t) => {
      const [n, p] = t.name.split('.');
      return names.has(n) && !finger.test(n) && (p === 'quaternion' || /Hips$/.test(n)) && p !== 'scale';
    });
    for (const t of c.tracks) if (t.name.endsWith('.position')) t.values = t.values.map((v) => v * k);
    out.set(name, c);
  }
  return out;
}



const TEX_W = 1024;
export const HUMAN_H = 1.72;

/** A clip by its short name ("Walk"), ignoring the "Armature|" prefixes exporters add. */
export function clipNamed(g: GLTF, name: string) {
  return g.animations
    .filter((a) => a.name.split('|').pop() === name)
    .sort((a, b) => a.name.length - b.name.length)[0];
}

const VAT_GLSL = /* glsl */ `
uniform highp sampler2D uVatPos;
uniform highp sampler2D uVatNrm;
uniform int uVatV;
attribute vec4 aVat;
vec3 vatAt(highp sampler2D t, float f) {
  int i = int(f + 0.5) * uVatV + gl_VertexID;
  return texelFetch(t, ivec2(i % ${TEX_W}, i / ${TEX_W}), 0).xyz;
}
`;

function vatMaterial<M extends THREE.Material>(m: M, pos: THREE.Texture, nrm: THREE.Texture, V: number): M {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uVatPos = { value: pos };
    sh.uniforms.uVatNrm = { value: nrm };
    sh.uniforms.uVatV = { value: V };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VAT_GLSL)
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(vatAt(uVatPos, aVat.x), vatAt(uVatPos, aVat.y), aVat.z);')
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 objectNormal = normalize(mix(vatAt(uVatNrm, aVat.x), vatAt(uVatNrm, aVat.y), aVat.z));\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif',
      );
  };
  return m;
}

/**
 * Bake a skinned model. spec: clip key -> [clip name, frames, loops]. The result stands on y=0,
 * HEIGHT tall in its first clip's first frame, facing +Z like everything else in the game.
 */
export function bake(g: GLTF, spec: Record<ClipKey, [string, number, boolean]>, height: number): Baked {
  const root = g.scene;
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  let V = 0;
  for (const m of meshes) V += m.geometry.attributes.position.count;

  // the geometry itself: uv, colour and triangles (positions come from the texture)
  const uv = new Float32Array(V * 2), col = new Float32Array(V * 3), idx: number[] = [];
  let map: THREE.Texture | null = null;
  let alphaTest = 0, side: THREE.Side = THREE.FrontSide;
  let off = 0;
  for (const m of meshes) {
    const ge = m.geometry, n = ge.attributes.position.count;
    const mt = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    map ??= mt.map ?? null;
    alphaTest = Math.max(alphaTest, mt.alphaTest);
    if (mt.side === THREE.DoubleSide) side = THREE.DoubleSide;
    const u = ge.attributes.uv, c = ge.attributes.color;
    for (let i = 0; i < n; i++) {
      if (u) uv.set([u.getX(i), u.getY(i)], (off + i) * 2);
      const r = mt.color.r * (c ? c.getX(i) : 1), gg = mt.color.g * (c ? c.getY(i) : 1), b = mt.color.b * (c ? c.getZ(i) : 1);
      col.set([r, gg, b], (off + i) * 3);
    }
    if (ge.index) for (let i = 0; i < ge.index.count; i++) idx.push(ge.index.getX(i) + off);
    else for (let i = 0; i < n; i++) idx.push(off + i);
    off += n;
  }

  // sample every frame of every clip
  const keys = Object.keys(spec) as ClipKey[];
  const F = keys.reduce((s, k) => s + spec[k][1], 0);
  const P = new Float32Array(F * V * 3), N = new Float32Array(F * V * 3);
  const mixer = new THREE.AnimationMixer(root);
  const clips = {} as Record<ClipKey, VatClip>;
  let f = 0;
  for (const k of keys) {
    const [name, n, loop] = spec[k];
    const clip = clipNamed(g, name);
    clips[k] = { start: f, n, loop };
    mixer.stopAllAction();
    const act = clip ? mixer.clipAction(clip) : null;
    if (act) {
      act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      act.clampWhenFinished = true;
    }
    for (let s = 0; s < n; s++, f++) {
      if (act && clip) {
        act.reset().play();
        mixer.setTime((loop ? s / n : s / Math.max(1, n - 1)) * clip.duration * (loop ? 1 : 0.999));
      }
      root.updateMatrixWorld(true);
      let o = 0;
      for (const m of meshes) {
        const ge = m.geometry, cnt = ge.attributes.position.count, p = ge.attributes.position, nr = ge.attributes.normal;
        const sk = (m as THREE.SkinnedMesh).isSkinnedMesh ? (m as THREE.SkinnedMesh) : null;
        // each bone's whole journey, from the model's own space to the world, worked out once a frame
        const bones = sk ? sk.skeleton.bones.map((b, i) => new THREE.Matrix4().copy(m.matrixWorld).multiply(sk.bindMatrixInverse).multiply(b.matrixWorld).multiply(sk.skeleton.boneInverses[i]).multiply(sk.bindMatrix).elements) : [m.matrixWorld.elements];
        const si = ge.attributes.skinIndex, sw = ge.attributes.skinWeight;
        for (let i = 0; i < cnt; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = nr.getX(i), b = nr.getY(i), c = nr.getZ(i), at = (f * V + o + i) * 3;
          let X = 0, Y = 0, Z = 0, A = 0, B = 0, C = 0;
          for (let j = 0; j < (sk ? 4 : 1); j++) {
            const w = sk ? sw.getComponent(i, j) : 1;
            if (!w) continue;
            const e = bones[sk ? si.getComponent(i, j) : 0];
            X += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
            Y += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
            Z += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
            A += w * (e[0] * a + e[4] * b + e[8] * c);
            B += w * (e[1] * a + e[5] * b + e[9] * c);
            C += w * (e[2] * a + e[6] * b + e[10] * c);
          }
          const l = Math.hypot(A, B, C) || 1;
          P[at] = X; P[at + 1] = Y; P[at + 2] = Z;
          N[at] = A / l; N[at + 1] = B / l; N[at + 2] = C / l;
        }
        o += cnt;
      }
    }
  }
  mixer.stopAllAction();

  // stand it on the ground at the right height
  const f0 = clips[keys[0]].start;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < V; i++) {
    const y = P[(f0 * V + i) * 3 + 1];
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  const k = height / (hi - lo);
  const rows = Math.ceil((F * V) / TEX_W);
  const tp = new Uint16Array(rows * TEX_W * 4), tn = new Uint16Array(rows * TEX_W * 4);
  const h = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < F * V; i++) {
    tp[i * 4] = h(P[i * 3] * k);
    tp[i * 4 + 1] = h((P[i * 3 + 1] - lo) * k);
    tp[i * 4 + 2] = h(P[i * 3 + 2] * k);
    tn[i * 4] = h(N[i * 3]);
    tn[i * 4 + 1] = h(N[i * 3 + 1]);
    tn[i * 4 + 2] = h(N[i * 3 + 2]);
  }
  const tex = (d: Uint16Array) => {
    const t = new THREE.DataTexture(d, TEX_W, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    t.needsUpdate = true;
    return t;
  };
  const posT = tex(tp), nrmT = tex(tn);

  const geo = new THREE.BufferGeometry();
  const p0 = new Float32Array(V * 3);
  for (let i = 0; i < V; i++) {
    p0[i * 3] = P[(f0 * V + i) * 3] * k;
    p0[i * 3 + 1] = (P[(f0 * V + i) * 3 + 1] - lo) * k;
    p0[i * 3 + 2] = P[(f0 * V + i) * 3 + 2] * k;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(p0, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3).fill(0), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height / 2, 0), height * 2);

  const mat = vatMaterial(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.85, alphaTest, side }), posT, nrmT, V);
  // cut-outs (torn cloth, hair) cast cut-out shadows too
  const depth = vatMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: alphaTest ? map : null, alphaTest, side }), posT, nrmT, V);
  return { geo, mat, depth, clips };
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// a busy server can drop a file now and then: try each one up to three times
async function get(name: string) {
  for (let i = 0; ; i++) {
    try {
      return await loader.parseAsync(await (await bytes(`models/${name}.glb`)).arrayBuffer(), '');
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
}
const asked = new Map<string, Promise<void>>();
/** Once per file: load it and put it to use. A file that will not come is left out, and asked for again next time. */
function once(name: string, use: (g: GLTF) => void | Promise<void>) {
  let p = asked.get(name);
  if (!p)
    asked.set(name, (p = get(name).then(use).catch((e) => {
      asked.delete(name);
      console.warn(`${name} model not loaded`, e);
    })));
  return p;
}
const shade = (o: THREE.Object3D) =>
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true;
  });
/** let the screen draw between two long pieces of work */
const breathe = () => new Promise((r) => setTimeout(r));

// Mixamo motion-captured moves (see tools/convert.ts)
const zed = (walk: string, death: string): Record<ClipKey, [string, number, boolean]> => ({
  idle: ['Idle', 14, true],
  walk: [walk, 18, true],
  run: ['Run', 12, true],
  attack: ['Attack', 22, true],
  death: [death, 16, false],
  climb: ['Climb', 16, false],
  hit: ['Hit', 10, false],
});
const BAKES: Record<Zed, [Record<ClipKey, [string, number, boolean]>, number]> = {
  walker: [zed('Walk', 'Death'), HUMAN_H],
  walker2: [zed('Shamble', 'Death2'), HUMAN_H * 0.95],
  brute: [zed('Walk', 'Death'), HUMAN_H * 1.08],
  boss: [zed('Walk', 'Death'), HUMAN_H * 1.1],
  dog: [{ idle: ['Idle', 10, true], walk: ['Walk', 14, true], run: ['Run', 10, true], attack: ['Headbutt', 10, true], death: ['Death', 12, false], climb: ['Jump_Start', 6, false], hit: ['Idle', 4, false] }, 0.72],
};

/**
 * Load and prepare what one game needs; files another game already brought are not fetched twice.
 * onPart is told how much is done, 0 to 1. Never throws: the game draws its own figure for
 * anything that is missing.
 */
export async function loadKit(game: GameId, onPart: (k: number) => void = () => undefined) {
  const need = NEEDS[game], jobs: Promise<void>[] = [];
  let done = 0;
  const add = (p: Promise<void>) => jobs.push(p.then(() => onPart(++done / jobs.length)));
  const worker = once('worker', (g) => {
    const box = new THREE.Box3().setFromObject(g.scene, true);
    kit.worker = { gltf: g, fit: HUMAN_H / (box.max.y - box.min.y) };
  });
  add(worker);
  for (const n of need.people)
    add(once(`p_${n}`, async (g) => {
      await worker;
      if (kit.worker) kit.people.set(n, { gltf: g, fit: 0.95, clips: movesFor(kit.worker.gltf, g.scene, /hero|jack|smith|fisher|archer|soldier/.test(n)) });
    }));
  for (const k of need.dead)
    add(once(ZEDS[k], async (g) => {
      await breathe();
      kit[k] = bake(g, ...BAKES[k]);
    }));
  for (const n of need.things)
    add(once(n, (g) => {
      shade(g.scene);
      things.set(n.slice(2), g.scene);
    }));
  if (game === 'fort')
    for (const n of ['cannon', 'fort', 'gate'] as const)
      add(once(n, (g) => {
        shade(g.scene);
        // the pieces sit inside the converter's one wrapper group
        const top = g.scene.children.length === 1 ? g.scene.children[0] : g.scene;
        if (n === 'fort') props.fort = new Map(top.children.map((c) => [c.name, c]));
        else props[n] = g.scene;
      }));
  await Promise.all(jobs);
}
