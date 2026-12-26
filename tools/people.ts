/**
 * Dev-only converter for the cast (Microsoft Rocketbox avatars and animals, MIT) and the small
 * Poly Haven props (CC0). Open http://127.0.0.1:5273/tools/people.html?people, ?animals or ?props
 * (&only=a,b for some of them).
 *
 * Every person is rebuilt on the Mixamo worker's skeleton: posed into its T-pose, their bones given
 * its names and its resting directions. All of them can then play the same motion-captured clips.
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';

const logEl = document.getElementById('log')!;
const log = (s: string) => {
  logEl.textContent += s + '\n';
  (window as unknown as { __log: string }).__log = logEl.textContent!;
};
const q = new URLSearchParams(location.search);
const only = q.get('only')?.split(',');

async function save(f: string, data: ArrayBuffer) {
  const r = await fetch('/__save?f=' + f, { method: 'POST', body: data });
  log(`  saved ${f}: ${((Number(await r.text()) || 0) / 1024).toFixed(0)} KB`);
}

/** which avatar plays whom */
export const CAST: Record<string, string> = {
  hero: 'Delivery_Male_01', jack: 'Construction_Male_01', smith: 'Construction_Male_02', hauler: 'Construction_Male_04',
  driver: 'Construction_Male_07', sawyer: 'Construction_Male_08', maker: 'Construction_Female_01', fisher: 'Gardener_Male_01',
  carrier: 'Wood_Male_01', chef: 'Chef_Female_01', tam: 'Male_Adult_05', archer: 'Female_Adult_04', wren: 'Female_Child_01',
  elin: 'Female_Adult_13', soldier: 'Military_Male_01', soldier2: 'Military_Female_01',
  folk1: 'Male_Adult_07', folk2: 'Male_Adult_13', folk3: 'Male_Adult_04', folk4: 'Male_Adult_14',
  folk5: 'Female_Adult_14', folk6: 'Female_Adult_15', folk7: 'Female_Adult_06', folk8: 'Female_Adult_07',
};

async function loadRocket(name: string) {
  const man = new THREE.LoadingManager();
  man.setURLModifier((u) => (/\.tga$/i.test(u) ? `/raw/rocket/c/${name}/${u.split(/[\\/]/).pop()}` : u));
  man.addHandler(/\.tga$/i, new TGALoader(man));
  const o = await new FBXLoader(man).loadAsync(`/raw/rocket/c/${name}/${name}.fbx`);
  const mats = new Set<THREE.MeshPhongMaterial>();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x as THREE.MeshPhongMaterial);
  });
  const ok = (m: THREE.MeshPhongMaterial) => !m.map || !!(m.map.image as { data?: unknown } | null)?.data;
  for (let i = 0; i < 200 && ![...mats].every(ok); i++) await new Promise((r) => setTimeout(r, 100));
  return { o, mats: [...mats] };
}

/** one sheet for all of a model's pictures */
function sheetOf(mats: THREE.MeshPhongMaterial[], size: number) {
  const g = Math.ceil(Math.sqrt(mats.length)), cell = size / g;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const cx = cv.getContext('2d')!;
  let cut = false;
  mats.forEach((m, i) => {
    const im = m.map?.image as { data: Uint8Array; width: number; height: number } | undefined;
    if (!im?.data) {
      log(`  no picture for ${m.name}`);
      return;
    }
    const see = /opac/i.test(m.name + m.map!.name);
    const px = new Uint8ClampedArray(im.data);
    if (see) cut = true;
    else for (let p = 3; p < px.length; p += 4) px[p] = 255;
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    c.getContext('2d')!.putImageData(new ImageData(px, im.width, im.height), 0, 0);
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(c, (i % g) * cell, Math.floor(i / g) * cell, cell, cell);
  });
  document.body.appendChild(cv).style.width = '160px';
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.userData.mimeType = 'image/webp';
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, alphaTest: cut ? 0.4 : 0, side: cut ? THREE.DoubleSide : THREE.FrontSide });
  mat.name = 'person';
  return { mat, uv: (mi: number, u: number, v: number): [number, number] => [((mi % g) + THREE.MathUtils.clamp(u - Math.floor(u), 0.002, 0.998)) / g, (Math.floor(mi / g) + THREE.MathUtils.clamp(1 - (v - Math.floor(v)), 0.002, 0.998)) / g] };
}

/** every triangle corner in world space, with its bones by name */
interface Soup { pos: number[]; nrm: number[]; uv: number[]; si: number[]; sw: number[] }

const SIDE = (s: string, S: string): [string, string][] => [
  [`${s}_Clavicle`, `${S}Shoulder`], [`${s}_UpperArm`, `${S}Arm`], [`${s}_Forearm`, `${S}ForeArm`], [`${s}_Hand`, `${S}Hand`],
  [`${s}_Thigh`, `${S}UpLeg`], [`${s}_Calf`, `${S}Leg`], [`${s}_Foot`, `${S}Foot`], [`${s}_Toe0`, `${S}ToeBase`],
  ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].flatMap((f, i): [string, string][] => ['', '1', '2'].map((j, k) => [`${s}_Finger${i}${j}`, `${S}Hand${f}${k + 1}`])),
];
const MAP = new Map<string, string>([
  ['Pelvis', 'Hips'], ['Spine', 'Spine'], ['Spine1', 'Spine1'], ['Spine2', 'Spine2'], ['Neck', 'Neck'], ['Head', 'Head'], ...SIDE('L', 'Left'), ...SIDE('R', 'Right'),
]);
/** bones turned to point the way the worker's do in the T-pose */
const AIM = /(Arm|ForeArm|Hand(Index|Middle|Ring|Pinky)[12]|UpLeg|Leg)$/;

async function people() {
  const pete = await new FBXLoader().loadAsync('/raw/Pete.fbx');
  pete.updateMatrixWorld(true);
  const P = new Map<string, { o: THREE.Bone; p: THREE.Vector3; q: THREE.Quaternion; up: string | null }>();
  let pre = '';
  pete.traverse((c) => {
    const m = /^(mixamorig\d*)(.+)$/.exec(c.name);
    if (!m || !(c as THREE.Bone).isBone || P.has(m[2])) return;
    pre = m[1];
    const up = /^mixamorig\d*(.+)$/.exec(c.parent!.name)?.[1] ?? null;
    P.set(m[2], { o: c as THREE.Bone, p: c.getWorldPosition(new THREE.Vector3()), q: c.getWorldQuaternion(new THREE.Quaternion()), up });
  });
  const hp = P.get('Hips')!.o.parent!.getWorldQuaternion(new THREE.Quaternion());
  log(`worker: ${P.size} bones, prefix ${pre}, root turn ${hp.toArray().map((v) => v.toFixed(2))}`);

  for (const [id, name] of Object.entries(CAST)) {
    if (only && !only.includes(id)) continue;
    log(`== ${id} (${name})`);
    const { o, mats } = await loadRocket(name);
    o.updateMatrixWorld(true);
    // their bones by the worker's names
    const T = new Map<string, { p: THREE.Vector3; to: THREE.Vector3; d: THREE.Quaternion }>();
    const own = new Map<string, THREE.Object3D>();
    const short = (n: string) => n.replace(/^Bip\d+[_ ]?/, '').replace(/ /g, '_');
    o.traverse((c) => {
      const m = MAP.get(short(c.name));
      if ((c as THREE.Bone).isBone && m && !own.has(m) && P.has(m)) own.set(m, c);
    });
    const order = [...P.keys()].filter((k) => own.has(k));
    log(`  matched ${order.length} bones; missing ${[...MAP.values()].filter((k) => !own.has(k)).join(',') || 'none'}`);
    const upOf = (k: string) => {
      let u = P.get(k)!.up;
      while (u && !own.has(u)) u = P.get(u)?.up ?? null;
      return u;
    };
    const at = (k: string) => own.get(k)!.getWorldPosition(new THREE.Vector3());
    for (const k of order) {
      const u = upOf(k), U = u ? T.get(u)! : null, p = at(k);
      const to = U ? p.clone().sub(U.p).applyQuaternion(U.d).add(U.to) : p.clone();
      const d = U ? U.d.clone() : new THREE.Quaternion();
      if (AIM.test(k)) {
        const kid = order.find((c) => upOf(c) === k && !/Thumb/.test(c) && (k.endsWith('Hand') ? /Middle1/.test(c) : true));
        if (kid) {
          const have = at(kid).sub(p).applyQuaternion(d).normalize(), want = P.get(kid)!.p.clone().sub(P.get(k)!.p).normalize();
          d.premultiply(new THREE.Quaternion().setFromUnitVectors(have, want));
        }
      }
      T.set(k, { p, to, d });
    }
    const { mat, uv } = sheetOf(mats, 1024);
    const S: Soup = { pos: [], nrm: [], uv: [], si: [], sw: [] };
    const v = new THREE.Vector3(), n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), sum = new THREE.Vector3(), sn = new THREE.Vector3();
    o.traverse((c) => {
      const m = c as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      const g = m.geometry, list = Array.isArray(m.material) ? m.material : [m.material];
      const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
      const names = m.skeleton.bones.map((bn) => {
        let x: THREE.Object3D | null = bn;
        while (x) {
          const k = MAP.get(short(x.name));
          if (k && own.has(k)) return order.indexOf(k);
          x = x.parent;
        }
        return 0;
      });
      const N = g.index ? g.index.count : g.attributes.position.count;
      const groups = g.groups.length ? g.groups : [{ start: 0, count: N, materialIndex: 0 }];
      for (const gr of groups) {
        const mi = mats.indexOf(list[gr.materialIndex ?? 0] as THREE.MeshPhongMaterial);
        for (let i = gr.start; i < Math.min(N, gr.start + gr.count); i++) {
          const j = g.index ? g.index.getX(i) : i;
          v.fromBufferAttribute(g.attributes.position, j).applyMatrix4(m.matrixWorld);
          n.fromBufferAttribute(g.attributes.normal, j).applyMatrix3(nm);
          const w = new Map<number, number>();
          for (let k = 0; k < 4; k++) {
            const sw = g.attributes.skinWeight.getComponent(j, k);
            if (sw > 0) w.set(names[g.attributes.skinIndex.getComponent(j, k)], (w.get(names[g.attributes.skinIndex.getComponent(j, k)]) ?? 0) + sw);
          }
          let tot = 0;
          for (const x of w.values()) tot += x;
          if (!tot) w.set(0, (tot = 1));
          sum.set(0, 0, 0);
          sn.set(0, 0, 0);
          const idx = [0, 0, 0, 0], wt = [0, 0, 0, 0];
          let k = 0;
          for (const [bi, x] of w) {
            const t = T.get(order[bi])!, f = x / tot;
            sum.add(a.copy(v).sub(t.p).applyQuaternion(t.d).add(t.to).multiplyScalar(f));
            sn.add(b.copy(n).applyQuaternion(t.d).multiplyScalar(f));
            idx[k] = bi;
            wt[k++] = f;
          }
          sn.normalize();
          S.pos.push(sum.x, sum.y, sum.z);
          S.nrm.push(sn.x, sn.y, sn.z);
          S.uv.push(...uv(mi, g.attributes.uv.getX(j), g.attributes.uv.getY(j)));
          S.si.push(...idx);
          S.sw.push(...wt);
        }
      }
    });
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(S.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(S.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(S.uv, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(S.si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(S.sw, 4));
    geo = mergeVertices(geo, 1e-4);
    const full = geo.attributes.position.count, aim = Number(q.get('points') ?? 2600);
    if (full > aim * 1.1) geo = await new SimplifyModifier().modify(geo, full - aim);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    log(`  points ${full} -> ${geo.attributes.position.count}, triangles ${geo.index!.count / 3}, ${bb.min.y.toFixed(1)}..${bb.max.y.toFixed(1)} high, arms ${(bb.max.x - bb.min.x).toFixed(0)} wide`);
    // the worker's skeleton at this person's size
    const root = new THREE.Group();
    root.name = id;
    const bones = order.map((k) => {
      const x = new THREE.Bone();
      x.name = pre + k;
      return x;
    });
    order.forEach((k, i) => {
      const u = upOf(k), qk = P.get(k)!.q, to = T.get(k)!.to;
      if (!u) {
        root.add(bones[i]);
        bones[i].position.copy(to);
        bones[i].quaternion.copy(qk);
        return;
      }
      const inv = P.get(u)!.q.clone().invert();
      bones[order.indexOf(u)].add(bones[i]);
      bones[i].position.copy(to).sub(T.get(u)!.to).applyQuaternion(inv);
      bones[i].quaternion.copy(inv).multiply(qk);
    });
    root.updateMatrixWorld(true);
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = 'body';
    root.add(sm);
    sm.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
    root.scale.setScalar(0.01);
    root.updateMatrixWorld(true);
    await save(`models/p_${id}.glb`, (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer);
  }
}

async function animals() {
  for (const [id, name, len] of [['duck', 'Bird_Duck_Male_01', 0.55], ['goose', 'Bird_Goose_White_01', 0.85]] as const) {
    if (only && !only.includes(id)) continue;
    const { o, mats } = await loadRocket(name);
    o.updateMatrixWorld(true);
    const { mat, uv } = sheetOf(mats, 512);
    const geos: THREE.BufferGeometry[] = [];
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, ...uv(0, g.attributes.uv.getX(i), g.attributes.uv.getY(i)));
      g.clearGroups();
      g.applyMatrix4(m.matrixWorld);
      geos.push(g);
    });
    const g = mergeVertices(mergeGeometries(geos)!, 1e-4);
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    g.scale(len / Math.max(s.x, s.z), len / Math.max(s.x, s.z), len / Math.max(s.x, s.z));
    log(`== ${id}: ${g.attributes.position.count} points, size ${s.toArray().map((x) => x.toFixed(0))}`);
    mat.side = THREE.DoubleSide;
    await save(`models/a_${id}.glb`, (await new GLTFExporter().parseAsync(new THREE.Mesh(g, mat), { binary: true })) as ArrayBuffer);
  }
}

/** name, points to keep, picture size */
const PROPS: [string, number, number][] = [
  ['treasure_chest', 1800, 512], ['wooden_crate_01', 900, 256], ['wine_barrel_01', 900, 256], ['lifebuoy', 900, 256], ['wooden_bucket_01', 700, 256],
  ['wicker_basket_01', 1100, 256], ['street_lamp_01', 1200, 256], ['dutch_ship_medium', 6500, 512], ['boulder_01', 700, 512], ['rock_moss_set_01', 2200, 512],
  ['tree_stump_01', 900, 256], ['wooden_lantern_01', 900, 256], ['WoodenTable_01', 600, 256], ['wooden_picnic_table', 900, 256], ['hatchet', 700, 256], ['ocean_buoy', 1200, 256],
];
async function props() {
  for (const [name, keep, size] of PROPS) {
    if (only && !only.includes(name)) continue;
    const g = await new GLTFLoader().loadAsync(`/raw/polyhaven/${name}/${name}_1k.gltf`);
    g.scene.updateMatrixWorld(true);
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
    let full = 0;
    g.scene.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const x = m.geometry.clone();
      for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k);
      x.applyMatrix4(m.matrixWorld);
      full += x.attributes.position.count;
      const mt = m.material as THREE.Material;
      by.set(mt, [...(by.get(mt) ?? []), x]);
    });
    const root = new THREE.Group();
    root.name = name;
    let after = 0;
    for (const [m, l] of by) {
      let x = l.length > 1 ? mergeGeometries(l)! : l[0];
      if (/boulder|rock/.test(name)) {
        // scanned rocks: hard edges in the normals stop the simplifier, so smooth them over
        x.deleteAttribute('normal');
        x = mergeVertices(x, 1e-4);
        x.computeVertexNormals();
      }
      const n = x.attributes.position.count, k = Math.floor((n / full) * keep);
      if (n > k * 1.1 && n > 200) x = await new SimplifyModifier().modify(x, n - k);
      after += x.attributes.position.count;
      const sm = m as THREE.MeshStandardMaterial;
      for (const t of [sm.map, sm.normalMap, sm.roughnessMap, sm.metalnessMap, sm.aoMap]) if (t) t.userData.mimeType = 'image/webp';
      root.add(new THREE.Mesh(x, m));
    }
    const s = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    log(`== ${name}: ${by.size} materials, points ${full} -> ${after}, size ${s.toArray().map((x) => x.toFixed(2))}`);
    await save(`models/o_${name.toLowerCase()}.glb`, (await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: size })) as ArrayBuffer);
  }
}

(async () => {
  if (q.has('people')) await people();
  if (q.has('animals')) await animals();
  if (q.has('props')) await props();
  log('done');
})().catch((e) => log('ERROR ' + (e?.stack ?? e)));
