import * as THREE from 'three';
import { Assets } from '../core/Assets';
import { mergeGroup } from '../core/mergeGroup';

// ---------- generated textures (shared) ----------
const texCache: Record<string, THREE.CanvasTexture> = {};

function canvasTex(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true): THREE.CanvasTexture {
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (texCache[key] = t);
}

/** Woven fabric: fine noise and thread lines, grey so the material colour tints it. */
const fabricTex = () => canvasTex('fabric', 256, (g, s) => {
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, s, s);
  const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    const p = i / 4, x = p % s, y = (p / s) | 0;
    const weave = ((x % 4 < 2) !== (y % 4 < 2) ? 10 : -10);
    const n = (Math.random() - 0.5) * 40 + weave;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // wear and dirt
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(60,50,40,${Math.random() * 0.15})`;
    g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 4 + Math.random() * 22, 0, Math.PI * 2); g.fill();
  }
});

/** Same fabric with dried blood and tears, for zombie clothes. */
const bloodyFabricTex = () => canvasTex('bloodyFabric', 256, (g, s) => {
  g.drawImage(fabricTex().image as HTMLCanvasElement, 0, 0);
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * s, y = Math.random() * s, r = 6 + Math.random() * 30;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(70,8,6,0.85)'); grad.addColorStop(1, 'rgba(70,8,6,0)');
    g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 10; i++) { // drips
    g.strokeStyle = 'rgba(60,6,4,0.7)'; g.lineWidth = 1 + Math.random() * 3;
    const x = Math.random() * s, y = Math.random() * s;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 6, y + 20 + Math.random() * 50); g.stroke();
  }
  for (let i = 0; i < 6; i++) { // tears showing dark
    g.fillStyle = 'rgba(20,15,12,0.9)';
    g.save(); g.translate(Math.random() * s, Math.random() * s); g.rotate(Math.random() * 3);
    g.fillRect(-12, -2, 24 + Math.random() * 20, 3 + Math.random() * 4); g.restore();
  }
});

/** Skin: subtle pores and colour variation (living) or blotches and veins (zombie). */
const skinTex = (zombie: boolean) => canvasTex(zombie ? 'zskin' : 'skin', 256, (g, s) => {
  g.fillStyle = '#e0e0e0'; g.fillRect(0, 0, s, s);
  const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * (zombie ? 30 : 14);
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  if (zombie) {
    for (let i = 0; i < 30; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 5 + Math.random() * 25;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const col = Math.random() < 0.4 ? '90,20,25' : Math.random() < 0.5 ? '60,70,50' : '120,100,80';
      grad.addColorStop(0, `rgba(${col},0.55)`); grad.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(50,60,80,0.35)';
    for (let i = 0; i < 25; i++) {
      g.lineWidth = 0.5 + Math.random();
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 18; y += (Math.random() - 0.5) * 18; g.lineTo(x, y); }
      g.stroke();
    }
  }
});

/** Leather/rubber for boots and straps. */
const leatherTex = () => canvasTex('leather', 128, (g, s) => {
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 600; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1);
  }
});

// ---------- humanoid ----------
/** A person built from smooth shapes. Faces +Z. Limbs are pivot groups so code can animate them. */
export interface Humanoid {
  root: THREE.Group;
  body: THREE.Group; // everything above the feet; lowered for crouching
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group;
  hand: THREE.Group; // right hand attach point
  skinMats: THREE.MeshStandardMaterial[];
  allMats: THREE.MeshStandardMaterial[];
}

export interface HumanoidLook {
  skin: number; shirt: number; pants: number; shoes: number;
  hair?: number; backpack?: number; zombie?: boolean; torn?: number;
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const me = new THREE.Mesh(geo, m);
  me.position.set(x, y, z);
  me.scale.set(sx, sy, sz);
  me.castShadow = true;
  me.receiveShadow = true;
  return me;
}
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
const sphere = (r: number) => new THREE.SphereGeometry(r, 14, 10);
function roundedBox(w: number, h: number, d: number): THREE.BufferGeometry {
  // a box with softened edges: sphere-projected corners
  const g = new THREE.BoxGeometry(w, h, d, 4, 4, 4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const r = Math.min(w, h, d) * 0.3;
  const inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const c = new THREE.Vector3(Math.max(-inner.x, Math.min(inner.x, v.x)), Math.max(-inner.y, Math.min(inner.y, v.y)), Math.max(-inner.z, Math.min(inner.z, v.z)));
    const dir = v.clone().sub(c);
    if (dir.lengthSq() > 1e-8) v.copy(c).add(dir.normalize().multiplyScalar(r));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function buildHumanoid(look: HumanoidLook): Humanoid {
  const allMats: THREE.MeshStandardMaterial[] = [];
  const M = (c: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...extra });
    allMats.push(m); return m;
  };
  const z = !!look.zombie;
  const cloth = z ? bloodyFabricTex() : fabricTex();
  const skin = M(look.skin, { map: skinTex(z), roughness: z ? 0.6 : 0.65 });
  const shirt = M(look.shirt, { map: cloth, roughness: 0.95 });
  const pants = M(look.pants, { map: cloth, roughness: 0.95 });
  const shoes = M(look.shoes, { map: leatherTex(), roughness: 0.6 });

  const root = new THREE.Group();
  root.rotation.order = 'YXZ'; // yaw first, then tilt (so falling is relative to facing)
  const body = new THREE.Group();
  root.add(body);

  // legs: pivot at the hip
  const mkLeg = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.92, 0);
    g.add(mesh(capsule(0.085, 0.3), pants, 0, -0.22, 0));            // thigh
    g.add(mesh(capsule(0.068, 0.32), pants, 0, -0.62, 0.005));        // shin
    g.add(mesh(roundedBox(0.12, 0.1, 0.27), shoes, 0, -0.875, 0.045)); // boot
    body.add(g);
    return g;
  };
  const legL = mkLeg(0.1), legR = mkLeg(-0.1);

  const torso = new THREE.Group();
  torso.position.set(0, 0.92, 0);
  body.add(torso);
  torso.add(mesh(roundedBox(0.34, 0.2, 0.22), pants, 0, 0.06, 0));            // hips
  torso.add(mesh(capsule(0.16, 0.26), shirt, 0, 0.38, 0, 1.2, 1, 0.72));      // chest
  torso.add(mesh(capsule(0.07, 0.32), shirt, 0, 0.56, 0, 1, 1, 1).rotateZ(Math.PI / 2)); // shoulders
  torso.add(mesh(new THREE.TorusGeometry(0.06, 0.025, 6, 12), shirt, 0, 0.64, 0, 1, 1, 1).rotateX(Math.PI / 2)); // collar
  if (look.backpack !== undefined) {
    const bp = M(look.backpack, { map: fabricTex(), roughness: 0.9 });
    const strap = M(0x2a2620, { map: leatherTex() });
    torso.add(mesh(roundedBox(0.32, 0.42, 0.17), bp, 0, 0.38, -0.2));
    torso.add(mesh(roundedBox(0.26, 0.16, 0.08), bp, 0, 0.22, -0.3));
    torso.add(mesh(roundedBox(0.28, 0.1, 0.18), bp, 0, 0.62, -0.19));    // rolled mat on top
    torso.add(mesh(new THREE.BoxGeometry(0.04, 0.4, 0.02), strap, 0.1, 0.4, 0.12));
    torso.add(mesh(new THREE.BoxGeometry(0.04, 0.4, 0.02), strap, -0.1, 0.4, 0.12));
  }

  const head = new THREE.Group();
  head.position.set(0, 0.64, 0);
  torso.add(head);
  head.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), skin, 0, 0.04, 0)); // neck
  head.add(mesh(sphere(0.105), skin, 0, 0.19, 0.01, 0.95, 1.18, 1.05));              // skull
  head.add(mesh(sphere(0.06), skin, 0, 0.13, 0.04, 1.2, 0.9, 1));                    // jaw
  head.add(mesh(new THREE.ConeGeometry(0.02, 0.05, 6), skin, 0, 0.18, 0.115).rotateX(Math.PI / 2)); // nose
  head.add(mesh(sphere(0.025), skin, 0.1, 0.18, 0, 0.5, 1, 0.8));                    // ears
  head.add(mesh(sphere(0.025), skin, -0.1, 0.18, 0, 0.5, 1, 0.8));
  const eyeM = z ? M(0xe8dcae, { emissive: 0xffc870, emissiveIntensity: 0.9, roughness: 0.3 }) : M(0x1e1a16, { roughness: 0.2 });
  head.add(mesh(sphere(0.017), eyeM, 0.04, 0.205, 0.095));
  head.add(mesh(sphere(0.017), eyeM, -0.04, 0.205, 0.095));
  const brow = M(z ? 0x2a2420 : look.hair ?? 0x2a1d14);
  head.add(mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), brow, 0.04, 0.232, 0.1));
  head.add(mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), brow, -0.04, 0.232, 0.1));
  if (z) head.add(mesh(new THREE.BoxGeometry(0.06, 0.018, 0.02), M(0x2a0808), 0, 0.125, 0.09)); // gaping mouth
  if (look.hair !== undefined) {
    const hair = M(look.hair, { map: fabricTex(), roughness: 0.9 });
    const cap = new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    head.add(mesh(cap, hair, 0, 0.21, -0.005, 0.98, 1.15, 1.08));
  }

  const mkArm = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.56, 0);
    torso.add(g);
    g.add(mesh(capsule(0.058, 0.22), shirt, 0, -0.15, 0));     // upper arm (sleeve)
    g.add(mesh(capsule(0.048, 0.22), z ? skin : shirt, 0, -0.42, 0)); // forearm (zombie sleeves torn off)
    g.add(mesh(roundedBox(0.07, 0.1, 0.045), skin, 0, -0.6, 0.01)); // hand
    return g;
  };
  const armL = mkArm(0.22), armR = mkArm(-0.22);
  const hand = new THREE.Group();
  hand.position.set(0, -0.62, 0.02);
  armR.add(hand);

  mergeGroup(root);
  return { root, body, torso, head, armL, armR, legL, legR, hand, skinMats: [skin], allMats };
}

// ---------- weapons ----------
const WEAPON_MODEL: Record<string, { id: string; length: number; flip?: boolean }> = {
  pistol: { id: 'service_pistol', length: 0.22 },
  revolver: { id: 'service_pistol', length: 0.26 },
  rifle: { id: 'bolt_action_rifle_7_62', length: 1.1 },
  machete: { id: 'machete', length: 0.62 },
  crowbar: { id: 'crowbar_01', length: 0.75 },
  axe: { id: 'wooden_axe', length: 0.85 },
};
const muzzles: Record<string, number> = { pistol: 0.2, revolver: 0.3, shotgun: 0.7, rifle: 0.82, carbine: 0.6 };

/** Muzzle offset along +Z for each gun look (updated when a real model is used). */
export const MUZZLE = muzzles;

/** Weapon models point along +Z with the grip near the origin. Uses a real model when downloaded. */
export function buildWeaponModel(look: string): THREE.Group {
  const spec = WEAPON_MODEL[look];
  const src = spec ? Assets.model(spec.id) : null;
  if (spec && src) {
    const g = new THREE.Group();
    const box = new THREE.Box3().setFromObject(src);
    const size = box.getSize(new THREE.Vector3());
    // rotate so the longest axis runs along Z
    if (size.x >= size.y && size.x >= size.z) src.rotation.y = Math.PI / 2;
    else if (size.y >= size.x && size.y >= size.z) src.rotation.x = Math.PI / 2;
    if (spec.flip) src.rotation.y += Math.PI;
    const holder = new THREE.Group();
    holder.add(src);
    const b2 = new THREE.Box3().setFromObject(holder);
    const s2 = b2.getSize(new THREE.Vector3());
    const k = spec.length / s2.z;
    holder.scale.setScalar(k);
    const c = b2.getCenter(new THREE.Vector3()).multiplyScalar(k);
    // grip a quarter of the way along
    holder.position.set(-c.x, -c.y, -c.z + spec.length * 0.25);
    holder.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    g.add(holder);
    if (look in muzzles) muzzles[look] = spec.length * 0.75;
    return g;
  }
  return buildFallbackWeapon(look);
}

function buildFallbackWeapon(look: string): THREE.Group {
  const g = new THREE.Group();
  const P = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, zz: number) => g.add(mesh(new THREE.BoxGeometry(sx, sy, sz), m, x, y, zz));
  const metal = new THREE.MeshStandardMaterial({ color: 0x2e3135, metalness: 0.8, roughness: 0.35 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xa0a6ac, metalness: 0.9, roughness: 0.25 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4528, roughness: 0.7, map: fabricTex() });
  const grip = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.8 });
  switch (look) {
    case 'knife': P(0.03, 0.035, 0.11, grip, 0, 0, 0); P(0.008, 0.04, 0.18, steel, 0, 0.004, 0.14); break;
    case 'pipe': g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.75, 10).rotateX(Math.PI / 2), metal, 0, 0, 0.27)); break;
    case 'bat':
      g.add(mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.35, 10).rotateX(Math.PI / 2), wood, 0, 0, 0.08));
      g.add(mesh(new THREE.CylinderGeometry(0.024, 0.036, 0.5, 10).rotateX(Math.PI / 2), wood, 0, 0, 0.48));
      break;
    case 'crowbar': P(0.025, 0.025, 0.7, metal, 0, 0, 0.25); P(0.025, 0.1, 0.025, metal, 0, 0.04, 0.6); break;
    case 'machete': P(0.035, 0.035, 0.13, grip, 0, 0, 0); P(0.008, 0.07, 0.48, steel, 0, 0.01, 0.31); break;
    case 'axe': P(0.035, 0.035, 0.85, wood, 0, 0, 0.32); P(0.025, 0.22, 0.12, new THREE.MeshStandardMaterial({ color: 0x9e2a20, metalness: 0.5, roughness: 0.5 }), 0, 0.06, 0.68); break;
    case 'pistol': P(0.035, 0.11, 0.045, grip, 0, -0.04, 0); P(0.035, 0.05, 0.2, metal, 0, 0.03, 0.07); break;
    case 'revolver': P(0.035, 0.11, 0.045, wood, 0, -0.04, 0); P(0.05, 0.06, 0.07, metal, 0, 0.035, 0.05); P(0.022, 0.022, 0.2, metal, 0, 0.045, 0.17); break;
    case 'shotgun':
      P(0.05, 0.11, 0.3, wood, 0, -0.03, -0.2); P(0.05, 0.065, 0.3, metal, 0, 0.02, 0.1);
      g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8).rotateX(Math.PI / 2), metal, 0, 0.045, 0.46));
      P(0.045, 0.045, 0.2, wood, 0, -0.005, 0.38);
      break;
    case 'rifle':
      P(0.05, 0.11, 0.35, wood, 0, -0.03, -0.22); P(0.05, 0.06, 0.5, wood, 0, 0.01, 0.2);
      g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 8).rotateX(Math.PI / 2), metal, 0, 0.05, 0.6));
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 8).rotateX(Math.PI / 2), metal, 0, 0.1, 0.12));
      break;
    case 'carbine':
      P(0.045, 0.09, 0.25, metal, 0, -0.01, -0.2); P(0.055, 0.085, 0.45, metal, 0, 0.02, 0.15);
      P(0.035, 0.15, 0.06, metal, 0, -0.1, 0.12); P(0.025, 0.025, 0.22, metal, 0, 0.03, 0.48);
      break;
  }
  return g;
}
