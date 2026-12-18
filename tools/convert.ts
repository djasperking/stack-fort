/**
 * Dev-only asset converter: turns the raw Mixamo FBX downloads (raw/, not committed) into small
 * game files in public/models, and the Kenney particle pictures into public/fx.
 * Open http://127.0.0.1:5273/tools/convert.html?inspect to list what is in each file,
 * or ?run to convert everything.
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const logEl = document.getElementById('log')!;
const log = (s: string) => {
  logEl.textContent += s + '\n';
  console.log(s);
};
const fbx = new FBXLoader();
export const loadFbx = (p: string) => fbx.loadAsync('/raw/' + p.split('/').map(encodeURIComponent).join('/'));

async function inspect() {
  for (const f of ['Pete.fbx', 'Copzombie_death.fbx', 'Warzombie_crawl.fbx', 'Zombiegirl_dying.fbx', 'Parasite_climb.fbx', 'zombie_pack/walking.fbx']) {
    const o = await loadFbx(f);
    const box = new THREE.Box3().setFromObject(o);
    log(`== ${f}  height ${(box.max.y - box.min.y).toFixed(1)}  clips ${o.animations.map((a) => `${a.name}(${a.duration.toFixed(2)}s,${a.tracks.length})`).join(' ')}`);
    o.traverse((c) => {
      const m = c as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      log(`  mesh ${m.name} skinned=${!!m.isSkinnedMesh} verts=${m.geometry.attributes.position.count} groups=${m.geometry.groups.length} idx=${!!m.geometry.index}`);
      for (const mt of mats as THREE.MeshPhongMaterial[])
        log(`    mat ${mt.name} ${mt.type} map=${mt.map ? `${mt.map.image?.width}x${mt.map.image?.height}` : '-'} normal=${!!mt.normalMap} transp=${mt.transparent} alphaMap=${!!mt.alphaMap} opacity=${mt.opacity}`);
    });
    const bones: string[] = [];
    o.traverse((c) => (c as THREE.Bone).isBone && bones.push(c.name));
    log(`  bones ${bones.length}: ${bones.slice(0, 4).join(',')}...  track0 ${o.animations[0]?.tracks[0]?.name}`);
  }
}

if (location.search.includes('inspect')) inspect().catch((e) => log('ERROR ' + e));

async function bones() {
  for (const f of ['Pete.fbx', 'Copzombie_death.fbx', 'Zombiegirl_dying.fbx']) {
    const o = await loadFbx(f);
    const all: THREE.Bone[] = [];
    o.traverse((c) => (c as THREE.Bone).isBone && all.push(c as THREE.Bone));
    const hips = all.filter((b) => /Hips$/.test(b.name));
    const used = new Set<THREE.Bone>();
    o.traverse((c) => (c as THREE.SkinnedMesh).isSkinnedMesh && (c as THREE.SkinnedMesh).skeleton.bones.forEach((b) => used.add(b)));
    log(`== ${f}: bones ${all.length}, hips ${hips.length} parents ${hips.map((h) => h.parent?.type + ':' + h.parent?.name).join(' | ')}, used by skins ${used.size}, hips used ${hips.filter((h) => used.has(h)).length}, children of hips ${hips.map((h) => h.children.length).join(',')}`);
    const top = o.children.map((c) => `${c.type}:${c.name}`).join(', ');
    log('  top: ' + top);
  }
}
if (location.search.includes('bones')) bones().catch((e) => log('ERROR ' + e));

// ---------------------------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------------------------
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';

async function save(f: string, data: ArrayBuffer | Blob) {
  const r = await fetch('/__save?f=' + f, { method: 'POST', body: data });
  log(`  saved ${f}: ${((Number(await r.text()) || 0) / 1024).toFixed(0)} KB`);
}

/** wait until every texture of the object has its picture loaded */
async function texturesReady(o: THREE.Object3D) {
  const texs: THREE.Texture[] = [];
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhongMaterial[])
      for (const t of [mt.map, mt.alphaMap]) if (t) texs.push(t);
  });
  const ok = (t: THREE.Texture) => !!(t.image && (t.image.naturalWidth || t.image.width));
  for (let i = 0; i < 300 && !texs.every(ok); i++) await new Promise((r) => setTimeout(r, 100));
  log(`  pictures: ${texs.filter(ok).length} of ${texs.length} loaded`);
}

/**
 * Put every material's picture into one square sheet (cells in a grid), move each part's UVs onto
 * its cell, and give all parts one material. Cut-out parts (hair, torn cloth) keep their holes in
 * the sheet's alpha.
 */
function atlas(o: THREE.Object3D, size: number) {
  const mats: THREE.MeshPhongMaterial[] = [];
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhongMaterial[]) if (!mats.includes(mt)) mats.push(mt);
  });
  const g = Math.ceil(Math.sqrt(mats.length)), cell = size / g;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = cell;
  const tx = tmp.getContext('2d', { willReadFrequently: true })!;
  let cut = false;
  mats.forEach((mt, i) => {
    const x = (i % g) * cell, y = Math.floor(i / g) * cell;
    tx.clearRect(0, 0, cell, cell);
    if (mt.map?.image) tx.drawImage(mt.map.image, 0, 0, cell, cell);
    else {
      tx.fillStyle = '#' + mt.color.getHexString();
      tx.fillRect(0, 0, cell, cell);
    }
    const px = tx.getImageData(0, 0, cell, cell);
    if (mt.alphaMap?.image) {
      const ac = document.createElement('canvas');
      ac.width = ac.height = cell;
      const ax = ac.getContext('2d', { willReadFrequently: true })!;
      ax.drawImage(mt.alphaMap.image, 0, 0, cell, cell);
      const a = ax.getImageData(0, 0, cell, cell).data;
      for (let p = 0; p < a.length; p += 4) px.data[p + 3] = a[p];
      cut = true;
    } else for (let p = 3; p < px.data.length; p += 4) px.data[p] = 255;
    cx.putImageData(px, x, y);
  });
  (window as unknown as { sheet: HTMLCanvasElement }).sheet = cv;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.userData.mimeType = 'image/webp';
  const out = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, alphaTest: cut ? 0.5 : 0, side: cut ? THREE.DoubleSide : THREE.FrontSide });
  out.name = 'atlas';
  const remap = (uv: THREE.BufferAttribute, from: number, count: number, mi: number) => {
    const ox = (mi % g) / g, oy = Math.floor(mi / g) / g;
    for (let v = from; v < from + count; v++) {
      let u = uv.getX(v), w = uv.getY(v);
      if (u < 0 || u > 1) u -= Math.floor(u);
      if (w < 0 || w > 1) w -= Math.floor(w);
      // FBX UVs have v pointing up; the sheet is drawn top-down and flipY is off
      uv.setXY(v, ox + u / g, oy + (1 - w) / g);
    }
  };
  let before = 0, after = 0;
  o.traverse((c) => {
    const m = c as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    const ge = m.geometry;
    const uv = ge.attributes.uv as THREE.BufferAttribute;
    const list = Array.isArray(m.material) ? m.material : [m.material];
    if (ge.groups.length && Array.isArray(m.material)) for (const gr of ge.groups) remap(uv, gr.start, gr.count, mats.indexOf(list[gr.materialIndex ?? 0] as THREE.MeshPhongMaterial));
    else remap(uv, 0, uv.count, mats.indexOf(list[0] as THREE.MeshPhongMaterial));
    ge.clearGroups();
    for (const k of Object.keys(ge.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) ge.deleteAttribute(k);
    before += ge.attributes.position.count;
    const merged = mergeVertices(ge, 1e-4);
    after += merged.attributes.position.count;
    m.geometry = merged;
    m.material = out;
  });
  log(`  ${mats.length} materials -> one ${size}px sheet${cut ? ' with cut-outs' : ''}; points ${before} -> ${after}`);
  return out;
}

const prefixOf = (o: THREE.Object3D) => {
  let p = 'mixamorig';
  o.traverse((c) => {
    const m = /^(mixamorig\d*)Hips$/.exec(c.name);
    if (m && (c as THREE.Bone).isBone) p = m[1];
  });
  return p;
};
const hipsY = (o: THREE.Object3D) => {
  let y = 0;
  o.traverse((c) => {
    if (!y && (c as THREE.Bone).isBone && /Hips$/.test(c.name)) y = c.position.y;
  });
  return y;
};

/**
 * A move from a Mixamo file, made ready for a character: bone names changed to the character's,
 * the hips kept in place (the game moves the body), and the hip height scaled to the character.
 */
async function move(file: string, name: string, target: THREE.Object3D, opts: { inPlace?: boolean } = {}) {
  const src = file.endsWith('#self') ? target : await loadFbx(file);
  const clip = src.animations.find((a) => a.tracks.length > 0)!.clone();
  clip.name = name;
  const tp = prefixOf(target), sk = hipsY(src) || hipsY(target), k = hipsY(target) / sk;
  const names = new Set<string>();
  target.traverse((c) => names.add(c.name));
  clip.tracks = clip.tracks.filter((t) => {
    t.name = t.name.replace(/^mixamorig\d*/, tp);
    return names.has(t.name.split('.')[0]);
  });
  for (const t of clip.tracks) {
    if (!/Hips\.position$/.test(t.name)) continue;
    const v = t.values;
    const x0 = v[0], z0 = v[2];
    for (let i = 0; i < v.length; i += 3) {
      if (opts.inPlace !== false) {
        v[i] = x0;
        v[i + 2] = z0;
      }
      v[i] = (v[i] - x0) * k + x0;
      v[i + 1] *= k;
      v[i + 2] = (v[i + 2] - z0) * k + z0;
    }
  }
  return clip;
}

/** Fewer points: keep about `keep` of each part (meshoptimizer; skin weights stay with their points). */
async function simplify(o: THREE.Object3D, keep: number) {
  const meshes: THREE.Mesh[] = [];
  o.traverse((c) => (c as THREE.Mesh).isMesh && meshes.push(c as THREE.Mesh));
  let before = 0, after = 0;
  const mod = new SimplifyModifier();
  for (const m of meshes) {
    const n = m.geometry.attributes.position.count;
    before += n;
    if (n > 400) m.geometry = await mod.modify(m.geometry, Math.floor(n * (1 - keep)));
    m.geometry.computeBoundingSphere();
    after += m.geometry.attributes.position.count;
  }
  log(`  simplified: points ${before} -> ${after}`);
}

/** All skinned parts into one skinned mesh (one draw instead of one per part). */
function mergeSkinned(o: THREE.Object3D) {
  const meshes: THREE.SkinnedMesh[] = [];
  o.traverse((c) => (c as THREE.SkinnedMesh).isSkinnedMesh && meshes.push(c as THREE.SkinnedMesh));
  if (meshes.length < 2) return;
  const bones: THREE.Bone[] = [], inv: THREE.Matrix4[] = [];
  const b0 = meshes[0].bindMatrix;
  for (const m of meshes) {
    if (!m.bindMatrix.equals(b0) || !m.matrix.equals(meshes[0].matrix)) log('  WARNING: parts bound differently: ' + m.name);
    m.skeleton.bones.forEach((b, j) => {
      if (!bones.includes(b)) {
        bones.push(b);
        inv.push(m.skeleton.boneInverses[j].clone());
      }
    });
  }
  const geos = meshes.map((m) => {
    const g = m.geometry.clone();
    const si = g.attributes.skinIndex;
    for (let i = 0; i < si.count; i++)
      for (let k = 0; k < 4; k++) si.setComponent(i, k, bones.indexOf(m.skeleton.bones[si.getComponent(i, k)]));
    return g;
  });
  const merged = mergeGeometries(geos)!;
  const sm = new THREE.SkinnedMesh(merged, meshes[0].material);
  sm.name = 'body';
  sm.position.copy(meshes[0].position);
  sm.quaternion.copy(meshes[0].quaternion);
  sm.scale.copy(meshes[0].scale);
  meshes[0].parent!.add(sm);
  sm.bind(new THREE.Skeleton(bones, inv), b0.clone());
  for (const m of meshes) m.removeFromParent();
  log(`  ${meshes.length} parts merged into one (${merged.attributes.position.count} points, ${bones.length} bones)`);
}

async function character(out: string, file: string, size: number, moves: [string, string, { inPlace?: boolean }?][], keep = 0.5, drop: RegExp | null = null) {
  log(`== ${out} from ${file}`);
  const o = await loadFbx(file);
  await texturesReady(o);
  if (drop) {
    const gone: THREE.Object3D[] = [];
    o.traverse((c) => (c as THREE.Mesh).isMesh && drop.test(c.name) && gone.push(c));
    gone.forEach((c) => c.removeFromParent());
    log(`  dropped ${gone.map((c) => c.name).join(', ')}`);
  }
  const self = o.animations.find((a) => a.tracks.length > 0);
  if (self) self.name = '__self';
  atlas(o, size);
  await simplify(o, keep);
  mergeSkinned(o);
  const clips: THREE.AnimationClip[] = [];
  for (const [f, name, opt] of moves) clips.push(await move(f, name, o, opt));
  o.animations = [];
  o.scale.setScalar(0.01);
  o.updateMatrixWorld(true);
  const glb = (await new GLTFExporter().parseAsync(o, { binary: true, animations: clips })) as ArrayBuffer;
  log(`  moves: ${clips.map((c) => `${c.name} ${c.duration.toFixed(1)}s`).join(', ')}`);
  await save(`models/${out}.glb`, glb);
}

const Z = 'zombie_pack/';
const zombieMoves = (self: [string, string]): [string, string][] => [
  [Z + 'zombie idle.fbx', 'Idle'],
  [Z + 'walking.fbx', 'Walk'],
  [Z + 'walking (2).fbx', 'Shamble'],
  [Z + 'zombie running.fbx', 'Run'],
  [Z + 'zombie attack.fbx', 'Attack'],
  [Z + 'zombie punching.fbx', 'Punch'],
  [Z + 'zombie reaction hit.fbx', 'Hit'],
  ['Copzombie_death.fbx', 'Death'],
  ['Parasite_climb.fbx', 'Climb'],
  ['Warzombie_crawl.fbx', 'Crawl'],
  self,
].filter((m, i, a) => a.findIndex((n) => n[1] === m[1]) === i) as [string, string][];

async function run() {
  const only = new URLSearchParams(location.search).get('only');
  const want = (n: string) => !only || only.split(',').includes(n);
  const A = 'axe_pack/', F = 'farming_pack/';
  if (want('worker'))
    await character('worker', 'Pete.fbx', 1024, [
      [A + 'unarmed idle.fbx', 'Idle'],
      [A + 'unarmed walk forward.fbx', 'Walk'],
      [A + 'unarmed run forward.fbx', 'Run'],
      [A + 'standing melee attack downward.fbx', 'Work'],
      [A + 'standing melee attack horizontal.fbx', 'Chop'],
      [F + 'box idle.fbx', 'CarryIdle'],
      [F + 'holding walk.fbx', 'CarryWalk'],
      [F + 'dig and plant seeds.fbx', 'Dig'],
    ], 0.3, /Eyelashes/);
  if (want('copzombie')) await character('copzombie', 'Copzombie_death.fbx', 1024, zombieMoves(['Copzombie_death.fbx', 'Death']));
  if (want('zombiegirl')) await character('zombiegirl', 'Zombiegirl_dying.fbx', 1024, zombieMoves(['Zombiegirl_dying.fbx', 'Death2']));
  if (want('warzombie')) await character('warzombie', 'Warzombie_crawl.fbx', 1024, zombieMoves(['Warzombie_crawl.fbx', 'Crawl']));
  if (want('parasite')) await character('parasite', 'Parasite_climb.fbx', 1024, zombieMoves(['Parasite_climb.fbx', 'Climb']));
  log('done');
}
if (location.search.includes('run')) run().catch((e) => log('ERROR ' + (e?.stack ?? e)));

// ---------------------------------------------------------------------------------------------
// Effects sheet: 16 Kenney particle pictures (CC0) in a 4x4 grid. The order is the cell number
// used by src/game/vfx.ts.
// ---------------------------------------------------------------------------------------------
export const FX_CELLS = [
  'smoke_01', 'smoke_04', 'smoke_07', 'fire_01',
  'flame_03', 'flame_05', 'spark_01', 'spark_04',
  'flare_01', 'light_01', 'circle_05', 'dirt_01',
  'dirt_03', 'scorch_01', 'scorch_03', 'magic_01',
];
async function fxSheet() {
  const cell = 256, cv = document.createElement('canvas');
  cv.width = cv.height = cell * 4;
  const cx = cv.getContext('2d')!;
  for (let i = 0; i < FX_CELLS.length; i++) {
    const im = new Image();
    im.src = `/raw/fx/${FX_CELLS[i]}.png`;
    await im.decode();
    cx.drawImage(im, (i % 4) * cell, Math.floor(i / 4) * cell, cell, cell);
  }
  cv.style.width = '512px';
  cv.style.background = '#345';
  document.body.appendChild(cv);
  const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/webp', 0.9));
  await save('fx/sheet.webp', blob);
  log('done');
}
if (location.search.includes('fx')) fxSheet().catch((e) => log('ERROR ' + e));

// ---------------------------------------------------------------------------------------------
// Poly Haven models (CC0): the cannon, the stone fort wall kit and the castle gate, from
// raw/polyhaven/<name>/<name>_1k.gltf into one small .glb each with smaller pictures.
// The cannon's rig is dropped (its parts are kept as plain meshes, the barrel on its own);
// each wall piece is moved to the origin so the game can place it.
// ---------------------------------------------------------------------------------------------
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
async function polyHaven() {
  const gl = new GLTFLoader();
  const jobs: [string, string, number][] = [['cannon_01', 'cannon', 512], ['modular_fort_01', 'fort', 512], ['large_castle_door', 'gate', 512]];
  for (const [src, out, size] of jobs) {
    log(src);
    const g = await gl.loadAsync(`/raw/polyhaven/${src}/${src}_1k.gltf`);
    g.scene.updateMatrixWorld(true);
    const root = new THREE.Group();
    const meshes: THREE.Mesh[] = [];
    g.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    // each piece is a node holding one or more meshes (one per material): keep them together by name
    const pieceOf = (m: THREE.Object3D) => {
      let o = m;
      while (o.parent && o.parent !== g.scene && !o.parent.name.startsWith('rig_')) o = o.parent;
      return o;
    };
    const pieces = new Map<string, THREE.Group>();
    for (const m of meshes) {
      const top = src === 'cannon_01' ? m : pieceOf(m);
      const name = top.name.replace(src + '_', '');
      let grp = pieces.get(name);
      if (!grp) {
        grp = new THREE.Group();
        grp.name = name;
        // the gate's doors keep their hinge places (the game sets each wall piece's place itself)
        if (src !== 'cannon_01') grp.position.copy(top.position), grp.quaternion.copy(top.quaternion);
        pieces.set(name, grp);
        root.add(grp);
      }
      const geo = m.geometry.clone();
      geo.deleteAttribute('skinIndex');
      geo.deleteAttribute('skinWeight');
      // the cannon's parts keep their places; wall pieces and gate parts sit at their own origin
      if (src === 'cannon_01') geo.applyMatrix4(m.matrixWorld);
      else if (m !== top) geo.applyMatrix4(m.matrix);
      grp.add(new THREE.Mesh(geo, m.material));
    }
    for (const [n, grp] of pieces) log(`  ${n}: ${grp.children.length} parts`);
    const glb = (await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: size })) as ArrayBuffer;
    await save(`models/${out}.glb`, glb);
  }
  log('done');
}
if (location.search.includes('ph')) polyHaven().catch((e) => log('ERROR ' + (e?.stack ?? e)));
