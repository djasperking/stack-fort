import * as THREE from 'three';
import { PHONE } from './device';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];

export function dampAngle(a: number, b: number, k: number, dt: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-k * dt));
}

export function easeOutBack(t: number) {
  const c1 = 1.9, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** Seeded random numbers, so the scenery is the same every time. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const geoCache = new Map<string, THREE.BufferGeometry>();
/** Rounded box (shared and cached: never modify the result). */
export function rbox(w: number, h: number, d: number, r = 0.06, seg = 2) {
  const k = `${w},${h},${d},${r},${seg}`;
  let g = geoCache.get(k);
  if (!g) {
    const rr = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
    // on a phone, edges too fine to see stay square: 12 triangles in place of 300
    g = PHONE && rr < 0.05 ? (new THREE.BoxGeometry(w, h, d).toNonIndexed() as RoundedBoxGeometry) : new RoundedBoxGeometry(w, h, d, PHONE ? 1 : seg, rr);
    geoCache.set(k, g);
  }
  return g;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, rough = 0.7, metal = 0, emissive = 0, ei = 1) {
  const k = `${color}|${rough}|${metal}|${emissive}|${ei}`;
  let m = matCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei });
    matCache.set(k, m);
  }
  return m;
}

export function part(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  parent?.add(o);
  return o;
}

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  draw(c);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** A flat textured square lying on the ground. */
export function decal(tex: THREE.Texture, size: number, y = 0.075) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.renderOrder = 2;
  return m;
}

/**
 * Fewer draws: in every group, plain mesh children that share a material are merged into one mesh.
 * Groups keep their own transforms, so parts that swing as a group still swing. Meshes the game
 * changes one by one (userData.keep), skinned or instanced meshes and lines are left alone.
 */
export function mergeByMaterial(root: THREE.Object3D) {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => groups.push(o));
  for (const parent of groups) {
    const by = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of parent.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) continue;
      if (m.children.length || m.userData.keep || Array.isArray(m.material) || !m.visible) continue;
      const list = by.get(m.material as THREE.Material) ?? [];
      list.push(m);
      by.set(m.material as THREE.Material, list);
    }
    for (const [material, list] of by) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        m.updateMatrix();
        let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g = g.applyMatrix4(m.matrix);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.morphAttributes = {};
        return g;
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      for (const m of list) parent.remove(m);
      const one = new THREE.Mesh(merged, material);
      one.castShadow = list.some((m) => m.castShadow);
      one.receiveShadow = true;
      parent.add(one);
    }
  }
}
