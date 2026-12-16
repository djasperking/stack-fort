import * as THREE from 'three';

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, ...extra });

function part(sx: number, sy: number, sz: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** A blocky low-poly person. Faces +Z. Limbs are pivot groups so code can animate them. */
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

export function buildHumanoid(look: HumanoidLook): Humanoid {
  const allMats: THREE.MeshStandardMaterial[] = [];
  const M = (c: number, extra: THREE.MeshStandardMaterialParameters = {}) => { const m = mat(c, extra); allMats.push(m); return m; };
  const skin = M(look.skin), shirt = M(look.shirt), pants = M(look.pants), shoes = M(look.shoes);
  const root = new THREE.Group();
  root.rotation.order = 'YXZ'; // yaw first, then tilt (so falling is relative to facing)
  const body = new THREE.Group();
  root.add(body);

  const mkLeg = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.92, 0);
    g.add(part(0.18, 0.84, 0.2, pants, 0, -0.42, 0));
    g.add(part(0.2, 0.1, 0.3, shoes, 0, -0.87, 0.04));
    body.add(g);
    return g;
  };
  const legL = mkLeg(0.12), legR = mkLeg(-0.12);

  const torso = new THREE.Group();
  torso.position.set(0, 0.92, 0);
  body.add(torso);
  torso.add(part(0.46, 0.64, 0.26, shirt, 0, 0.32, 0));
  torso.add(part(0.44, 0.12, 0.24, pants, 0, 0.04, 0)); // belt line
  if (look.torn !== undefined) torso.add(part(0.2, 0.18, 0.27, M(look.torn), 0.08, 0.2, 0.005));
  if (look.backpack !== undefined) {
    const bp = M(look.backpack);
    torso.add(part(0.38, 0.46, 0.18, bp, 0, 0.36, -0.22));
    torso.add(part(0.3, 0.12, 0.06, M(0x2a2a22), 0, 0.16, -0.32));
  }

  const head = new THREE.Group();
  head.position.set(0, 0.66, 0);
  torso.add(head);
  head.add(part(0.1, 0.08, 0.1, skin, 0, 0.03, 0));
  head.add(part(0.27, 0.29, 0.27, skin, 0, 0.2, 0.01));
  if (look.hair !== undefined) {
    const hair = M(look.hair);
    head.add(part(0.29, 0.1, 0.29, hair, 0, 0.36, 0));
    head.add(part(0.29, 0.16, 0.06, hair, 0, 0.27, -0.12));
  }
  if (look.zombie) {
    const eye = M(0xffd27a, { emissive: 0xffb347, emissiveIntensity: 1.4 });
    head.add(part(0.05, 0.035, 0.02, eye, 0.06, 0.24, 0.15));
    head.add(part(0.05, 0.035, 0.02, eye, -0.06, 0.24, 0.15));
    head.add(part(0.12, 0.04, 0.02, M(0x3a1414), 0, 0.12, 0.15));
  } else {
    const eye = M(0x1a1a1a);
    head.add(part(0.04, 0.04, 0.02, eye, 0.06, 0.23, 0.15));
    head.add(part(0.04, 0.04, 0.02, eye, -0.06, 0.23, 0.15));
  }

  const mkArm = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.58, 0);
    torso.add(g);
    g.add(part(0.13, 0.36, 0.15, shirt, 0, -0.17, 0));
    g.add(part(0.12, 0.32, 0.13, skin, 0, -0.5, 0));
    return g;
  };
  const armL = mkArm(0.3), armR = mkArm(-0.3);
  const hand = new THREE.Group();
  hand.position.set(0, -0.66, 0.02);
  armR.add(hand);

  return { root, body, torso, head, armL, armR, legL, legR, hand, skinMats: [skin], allMats };
}

/** Weapon models are built pointing along +Z with the grip at the origin. */
export function buildWeaponModel(look: string): THREE.Group {
  const g = new THREE.Group();
  const metal = mat(0x3c3f44, { metalness: 0.6, roughness: 0.4 });
  const steel = mat(0x9aa0a6, { metalness: 0.7, roughness: 0.3 });
  const wood = mat(0x7a5232);
  const grip = mat(0x222222);
  switch (look) {
    case 'knife':
      g.add(part(0.04, 0.04, 0.12, grip, 0, 0, 0.0));
      g.add(part(0.015, 0.05, 0.2, steel, 0, 0.005, 0.15));
      break;
    case 'pipe':
      g.add(part(0.05, 0.05, 0.75, mat(0x5d6166, { metalness: 0.5 }), 0, 0, 0.27));
      g.add(part(0.08, 0.08, 0.08, mat(0x4a4d52, { metalness: 0.5 }), 0, 0, 0.62));
      break;
    case 'bat':
      g.add(part(0.045, 0.045, 0.35, wood, 0, 0, 0.08));
      g.add(part(0.075, 0.075, 0.5, wood, 0, 0, 0.48));
      break;
    case 'crowbar':
      g.add(part(0.035, 0.035, 0.7, mat(0x8a2d22, { metalness: 0.4 }), 0, 0, 0.25));
      g.add(part(0.035, 0.12, 0.035, mat(0x8a2d22, { metalness: 0.4 }), 0, 0.05, 0.6));
      break;
    case 'machete':
      g.add(part(0.04, 0.04, 0.14, grip, 0, 0, 0));
      g.add(part(0.012, 0.08, 0.5, steel, 0, 0.01, 0.32));
      break;
    case 'axe':
      g.add(part(0.045, 0.045, 0.85, wood, 0, 0, 0.32));
      g.add(part(0.03, 0.24, 0.14, mat(0xb3261e, { metalness: 0.4 }), 0, 0.06, 0.68));
      break;
    case 'pistol':
      g.add(part(0.04, 0.12, 0.05, grip, 0, -0.04, 0));
      g.add(part(0.045, 0.06, 0.22, metal, 0, 0.04, 0.07));
      break;
    case 'revolver':
      g.add(part(0.04, 0.12, 0.05, wood, 0, -0.04, 0));
      g.add(part(0.06, 0.07, 0.08, metal, 0, 0.04, 0.05));
      g.add(part(0.03, 0.03, 0.22, metal, 0, 0.05, 0.18));
      break;
    case 'shotgun':
      g.add(part(0.06, 0.12, 0.3, wood, 0, -0.03, -0.2));
      g.add(part(0.06, 0.07, 0.3, metal, 0, 0.02, 0.1));
      g.add(part(0.04, 0.04, 0.45, metal, 0, 0.04, 0.45));
      g.add(part(0.05, 0.05, 0.22, wood, 0, -0.01, 0.38));
      break;
    case 'rifle':
      g.add(part(0.06, 0.12, 0.35, wood, 0, -0.03, -0.22));
      g.add(part(0.06, 0.07, 0.5, wood, 0, 0.01, 0.2));
      g.add(part(0.03, 0.03, 0.4, metal, 0, 0.05, 0.6));
      g.add(part(0.05, 0.05, 0.22, metal, 0, 0.11, 0.12));
      break;
    case 'carbine':
      g.add(part(0.05, 0.1, 0.25, metal, 0, -0.01, -0.2));
      g.add(part(0.06, 0.09, 0.45, metal, 0, 0.02, 0.15));
      g.add(part(0.04, 0.16, 0.07, metal, 0, -0.1, 0.12));
      g.add(part(0.03, 0.03, 0.22, metal, 0, 0.03, 0.48));
      break;
  }
  return g;
}

/** Muzzle offset along +Z for each gun look. */
export const MUZZLE: Record<string, number> = { pistol: 0.2, revolver: 0.3, shotgun: 0.7, rifle: 0.82, carbine: 0.6 };
