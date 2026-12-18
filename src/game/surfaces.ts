/**
 * Real surfaces: photo-scanned bark, planks, brick and rock from Poly Haven (CC0),
 * see public/textures/CREDITS.txt.
 *
 * Most of the fort is made of simple shapes with no texture coordinates worth using, so the
 * surfaces are projected onto each part from three sides ("triplanar" mapping) in the part's
 * own space: the grain stays put when a catapult arm swings or a tower turns. Colour, roughness
 * and bumps (normal map) all come from the scans.
 */
import * as THREE from 'three';

export type Surface = 'bark' | 'plank' | 'brick' | 'stone';
const FILES: Record<Surface, string> = { bark: 'bark_brown_02', plank: 'brown_planks_03', brick: 'red_brick_03', stone: 'rock_wall_08' };
/** how many times each scan repeats per metre */
const SCALE: Record<Surface, number> = { bark: 0.9, plank: 0.55, brick: 0.45, stone: 0.4 };

interface Set3 {
  col: THREE.Texture;
  nrm: THREE.Texture;
  rgh: THREE.Texture;
}
const sets = new Map<Surface, Set3>();
const loader = new THREE.TextureLoader();

function set(s: Surface): Set3 {
  let t = sets.get(s);
  if (t) return t;
  const base = `${import.meta.env.BASE_URL}textures/${FILES[s]}_`;
  const load = (k: string, srgb: boolean) => {
    const tex = loader.load(base + k + '.jpg');
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  t = { col: load('col', true), nrm: load('nrm', false), rgh: load('rgh', false) };
  sets.set(s, t);
  return t;
}

const TP_VERT = /* glsl */ `
varying vec3 vTpPos;
varying vec3 vTpN;
varying vec3 vTpX;
varying vec3 vTpY;
varying vec3 vTpZ;
`;
const TP_FRAG = /* glsl */ `
uniform sampler2D tpCol;
uniform sampler2D tpNrm;
uniform sampler2D tpRgh;
uniform float tpScale;
uniform float tpBump;
varying vec3 vTpPos;
varying vec3 vTpN;
varying vec3 vTpX;
varying vec3 vTpY;
varying vec3 vTpZ;
vec3 tpW() {
  vec3 b = pow(abs(normalize(vTpN)), vec3(4.0));
  return b / (b.x + b.y + b.z);
}
vec4 tpSample(sampler2D t, vec3 w) {
  vec3 p = vTpPos * tpScale;
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
}
`;

/** Put a scanned surface on a standard material. Keeps the material's colour as a tint. */
export function surface(m: THREE.MeshStandardMaterial, s: Surface, bump = 1) {
  if (m.userData.tp) {
    setSurface(m, s);
    return m;
  }
  const t = set(s);
  const u = {
    tpCol: { value: t.col },
    tpNrm: { value: t.nrm },
    tpRgh: { value: t.rgh },
    tpScale: { value: SCALE[s] },
    tpBump: { value: bump },
  };
  m.userData.tp = u;
  m.userData.surface = s;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + TP_VERT)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vTpPos = transformed;
        vTpN = objectNormal;
        mat3 tpM = normalMatrix;
        #ifdef USE_INSTANCING
        tpM = tpM * mat3(instanceMatrix);
        #endif
        vTpX = tpM * vec3(1.0, 0.0, 0.0);
        vTpY = tpM * vec3(0.0, 1.0, 0.0);
        vTpZ = tpM * vec3(0.0, 0.0, 1.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TP_FRAG)
      .replace('#include <map_fragment>', 'vec3 tpWt = tpW();\ndiffuseColor.rgb *= tpSample(tpCol, tpWt).rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tpSample(tpRgh, tpWt).g * 1.4;')
      .replace(
        '#include <normal_fragment_maps>',
        `{
          // bumps from the scan, projected the same three ways and turned into view space
          vec3 p = vTpPos * tpScale;
          vec3 ln = normalize(vTpN);
          vec3 nx = texture2D(tpNrm, p.zy).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(tpNrm, p.xz).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(tpNrm, p.xy).xyz * 2.0 - 1.0;
          nx = vec3(nx.xy * tpBump + ln.zy, abs(nx.z) * ln.x);
          ny = vec3(ny.xy * tpBump + ln.xz, abs(ny.z) * ln.y);
          nz = vec3(nz.xy * tpBump + ln.xy, abs(nz.z) * ln.z);
          vec3 lN = normalize(nx.zyx * tpWt.x + ny.xzy * tpWt.y + nz.xyz * tpWt.z);
          vec3 vN = normalize(lN.x * vTpX + lN.y * vTpY + lN.z * vTpZ);
          normal = normalize(mix(normal, faceDirection * vN, 0.85));
        }`,
      );
  };
  m.customProgramCacheKey = () => 'tp';
  m.needsUpdate = true;
  return m;
}

/** Swap the scan on a material that already has one (the fence going from wood to stone). */
export function setSurface(m: THREE.Material, s: Surface) {
  const u = m.userData.tp;
  if (!u || m.userData.surface === s) return;
  const t = set(s);
  u.tpCol.value = t.col;
  u.tpNrm.value = t.nrm;
  u.tpRgh.value = t.rgh;
  u.tpScale.value = SCALE[s];
  m.userData.surface = s;
}

/** One real brick, cut out of the brick wall scan, on every face of a carried brick. */
export function brickMaterial(tint = 0xffffff, emissive = 0, ei = 0) {
  const t = set('brick');
  const crop = (src: THREE.Texture) => {
    const c = src.clone();
    c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping;
    c.repeat.set(0.16, 0.052);
    c.offset.set(0.405, 0.858);
    return c;
  };
  return new THREE.MeshStandardMaterial({
    color: tint, map: crop(t.col), normalMap: crop(t.nrm), roughnessMap: crop(t.rgh), roughness: 1,
    emissive, emissiveIntensity: ei,
  });
}

/** A rough chunk of the rock scan for quarried stone. */
export function stoneMaterial() {
  const t = set('stone');
  const c = (src: THREE.Texture) => {
    const x = src.clone();
    x.repeat.set(0.3, 0.3);
    return x;
  };
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(0xe8e4dc).multiplyScalar(1.3), map: c(t.col), normalMap: c(t.nrm), roughnessMap: c(t.rgh), roughness: 1 });
}

/**
 * Go over everything already built and give plain-coloured parts a real surface, by their colour:
 * browns become wood (dark ones bark, lighter ones sawn planks), plain greys become rock.
 * Skips anything with its own texture, vertex colours, a custom shader, or a name (the 3D models).
 */
export function dressScene(root: THREE.Object3D) {
  const seen = new WeakSet<THREE.Material>();
  const hsl = { h: 0, s: 0, l: 0 };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const raw of list) {
      if (seen.has(raw)) continue;
      seen.add(raw);
      const m = raw as THREE.MeshStandardMaterial;
      if (!m.isMeshStandardMaterial || m.map || m.vertexColors || m.name || m.userData.tp || m.userData.plain || m.transparent) continue;
      if (m.metalness > 0.3 || m.emissiveIntensity > 0.05 && m.emissive.getHex() !== 0) continue;
      m.color.getHSL(hsl, THREE.SRGBColorSpace);
      const deg = hsl.h * 360;
      // (bright paint, like the press's yellow, is left as paint)
      if (deg >= 12 && deg <= 45 && hsl.s > 0.2 && hsl.s < 0.7 && hsl.l > 0.1 && hsl.l < 0.62) {
        // wood: keep a lighter version of its colour as a tint so painted parts still differ
        const bark = hsl.l < 0.4;
        m.color.setHSL(hsl.h, hsl.s * 0.35, Math.min(0.95, 0.55 + hsl.l * 0.9), THREE.SRGBColorSpace);
        surface(m, bark ? 'bark' : 'plank');
      } else if (hsl.s < 0.14 && hsl.l > 0.4 && hsl.l < 0.8 && m.roughness >= 0.8) {
        m.color.setHSL(hsl.h, hsl.s, Math.min(1, hsl.l + 0.3), THREE.SRGBColorSpace).multiplyScalar(1.35);
        surface(m, 'stone');
      }
    }
  });
}
