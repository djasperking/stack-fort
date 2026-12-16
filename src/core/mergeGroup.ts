import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Fuse sibling meshes that share a material into one mesh, everywhere in a
 * tree. A character or a piece of furniture built from 20 small parts then
 * costs the graphics card a handful of draws instead of 20. Moving parts
 * (arms, legs, head) stay separate because only siblings are fused.
 */
export function mergeGroup(root: THREE.Object3D) {
  const parents: THREE.Object3D[] = [];
  root.traverse((o) => parents.push(o));
  for (const parent of parents) {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of parent.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length || Array.isArray(m.material) || (m as THREE.SkinnedMesh).isSkinnedMesh) continue;
      const list = byMat.get(m.material) ?? [];
      list.push(m);
      byMat.set(m.material, list);
    }
    for (const [material, list] of byMat) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) {
        m.updateMatrix();
        let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
        geo.morphAttributes = {};
        geo = geo.applyMatrix4(m.matrix);
        geos.push(geo);
      }
      const merged = mergeGeometries(geos);
      if (!merged) continue;
      const out = new THREE.Mesh(merged, material);
      out.castShadow = list.some((m) => m.castShadow);
      out.receiveShadow = list.some((m) => m.receiveShadow);
      for (const m of list) parent.remove(m);
      parent.add(out);
    }
  }
}

/** Collapse a whole static model (any nesting) into one mesh per material. */
export function flattenStatic(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  let shadow = false;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const list = byMat.get(m.material) ?? [];
    list.push(geo);
    byMat.set(m.material, list);
    shadow ||= m.castShadow;
  });
  for (const c of [...root.children]) root.remove(c);
  for (const [material, geos] of byMat) {
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    const out = new THREE.Mesh(merged, material);
    out.castShadow = shadow;
    out.receiveShadow = true;
    root.add(out);
  }
}
