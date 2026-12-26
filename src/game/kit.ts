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

/** Filled in by loadKit(); empty when the models could not be loaded (the game then draws its own figures). */
export const kit: { people: Map<string, Person>; worker?: WorkerKit; walker?: Baked; walker2?: Baked; brute?: Baked; boss?: Baked; dog?: Baked } = { people: new Map() };

/**
 * Photo-scanned props from Poly Haven (CC0; see tools/convert.ts ?ph): the cannon on its carriage,
 * the stone fort wall pieces by name (e.g. 'wall_thin_straight_01') and the castle gate.
 * Each is missing when its file could not be loaded (the game then builds its own).
 */
export const props: { cannon?: THREE.Group; fort?: Map<string, THREE.Object3D>; gate?: THREE.Group } = {};

const PEOPLE = ['hero', 'jack', 'smith', 'hauler', 'driver', 'sawyer', 'maker', 'fisher', 'carrier', 'chef', 'tam', 'archer', 'wren', 'elin', 'soldier', 'soldier2', 'folk1', 'folk2', 'folk3', 'folk4', 'folk5', 'folk6', 'folk7', 'folk8'];
/** small things to stand about the place, by file name (o_*.glb), birds (a_*.glb), fish (f_*.glb) and vehicles (v_*.glb) */
const THINGS = ['o_treasure_chest', 'o_wooden_crate_01', 'o_wine_barrel_01', 'o_lifebuoy', 'o_wooden_bucket_01', 'o_wicker_basket_01', 'o_street_lamp_01', 'o_dutch_ship_medium', 'o_boulder_01', 'o_tree_stump_01', 'o_wooden_picnic_table', 'o_ocean_buoy', 'a_duck', 'a_goose', 'f_fish', 'f_shark', 'v_french', 'v_lct07', 'v_lct95', 'v_semi', 'v_pickup'];
const things = new Map<string, THREE.Object3D>();
/** A copy of a small thing, standing at a place; null when its file did not load. */
export function thing(name: string, x = 0, y = 0, z = 0, turn = 0, size = 1) {
  const src = things.get(name);
  if (!src) return null;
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
  const v = new THREE.Vector3(), a = new THREE.Vector3();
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
        const ge = m.geometry, cnt = ge.attributes.position.count;
        const sk = (m as THREE.SkinnedMesh).isSkinnedMesh ? (m as THREE.SkinnedMesh) : null;
        for (let i = 0; i < cnt; i++) {
          v.fromBufferAttribute(ge.attributes.position as THREE.BufferAttribute, i);
          a.fromBufferAttribute(ge.attributes.normal as THREE.BufferAttribute, i).add(v);
          if (sk) {
            sk.applyBoneTransform(i, v);
            sk.applyBoneTransform(i, a);
          }
          v.applyMatrix4(m.matrixWorld);
          a.applyMatrix4(m.matrixWorld).sub(v).normalize();
          const at = (f * V + o + i) * 3;
          P[at] = v.x; P[at + 1] = v.y; P[at + 2] = v.z;
          N[at] = a.x; N[at + 1] = a.y; N[at + 2] = a.z;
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

/** Load and prepare every model. Never throws: on any failure the game keeps its own figures. */
export async function loadKit() {
  const base = `${import.meta.env.BASE_URL}models/`;
  const loader = new GLTFLoader();
  // a busy server can drop a file now and then: try each one up to three times
  const get = async (f: string) => {
    for (let i = 0; ; i++) {
      try {
        return await loader.loadAsync(base + f);
      } catch (e) {
        if (i >= 2) throw e;
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
  };
  const shade = (o: THREE.Object3D) =>
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true;
    });
  const propsLoad = Promise.all(
    (['cannon', 'fort', 'gate'] as const).map(async (n) => {
      try {
        const g = await get(n + '.glb');
        shade(g.scene);
        // the pieces sit inside the converter's one wrapper group
        const top = g.scene.children.length === 1 ? g.scene.children[0] : g.scene;
        if (n === 'fort') props.fort = new Map(top.children.map((c) => [c.name, c]));
        else props[n] = g.scene;
      } catch (e) {
        console.warn(`${n} model not loaded`, e);
      }
    }),
  );
  const soft = async (n: string) => {
    try {
      return await get(n + '.glb');
    } catch (e) {
      console.warn(`${n} model not loaded`, e);
      return null;
    }
  };
  const castLoad = Promise.all(PEOPLE.map((p) => soft('p_' + p)));
  const thingsLoad = Promise.all(
    THINGS.map(async (n) => {
      const g = await soft(n);
      if (!g) return;
      shade(g.scene);
      things.set(n.slice(2), g.scene);
    }),
  );
  try {
    const [worker, cop, girl, war, para, dog] = await Promise.all(
      ['worker.glb', 'copzombie.glb', 'zombiegirl.glb', 'warzombie.glb', 'parasite.glb', 'dog.glb'].map(get),
    );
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
    kit.walker = bake(cop, zed('Walk', 'Death'), HUMAN_H);
    kit.walker2 = bake(girl, zed('Shamble', 'Death2'), HUMAN_H * 0.95);
    kit.brute = bake(war, zed('Walk', 'Death'), HUMAN_H * 1.08);
    kit.boss = bake(para, zed('Walk', 'Death'), HUMAN_H * 1.1);
    kit.dog = bake(dog, { idle: ['Idle', 10, true], walk: ['Walk', 14, true], run: ['Run', 10, true], attack: ['Headbutt', 10, true], death: ['Death', 12, false], climb: ['Jump_Start', 6, false], hit: ['Idle', 4, false] }, 0.72);
    const box = new THREE.Box3().setFromObject(worker.scene, true);
    kit.worker = { gltf: worker, fit: HUMAN_H / (box.max.y - box.min.y) };
    (await castLoad).forEach((g, i) => {
      if (g) kit.people.set(PEOPLE[i], { gltf: g, fit: 0.95, clips: movesFor(worker, g.scene, /hero|jack|smith|fisher|archer|soldier/.test(PEOPLE[i])) });
    });
  } catch (e) {
    console.warn('3D models not loaded; using built-in figures', e);
    kit.people.clear();
    for (const k of ['worker', 'walker', 'walker2', 'brute', 'boss', 'dog'] as const) delete kit[k];
  }
  await Promise.all([propsLoad, thingsLoad]);
}
