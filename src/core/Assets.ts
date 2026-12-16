import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { ASSETS } from '../data/assetList.js';

const BASE = '/assets';

interface TexSet { map: THREE.Texture; normal: THREE.Texture; arm: THREE.Texture | null }

/** How many metres one copy of each surface texture covers (baked into geometry UVs). */
const TILE: Record<string, number> = {
  worn_asphalt: 6, sparse_grass: 5, cracked_concrete: 4, worn_plaster_wall: 3, weathered_planks: 2.5,
  concrete_block_wall: 3, red_brick_03: 2.5, roof_tiles: 3, rusty_corrugated_iron: 2.5, wood_planks_dirt: 2.5,
  concrete_floor_worn_001: 3, rusty_metal_02: 1.5, wooden_rough_planks: 1.5, forest_ground_04: 4, pine_bark: 1.2,
};

/**
 * Loads the downloaded Poly Haven textures, models and sky before the game starts.
 * Everything is optional: if a file is missing the game falls back to plain colours.
 */
export class Assets {
  static textures: Record<string, TexSet> = {};
  static models: Record<string, THREE.Object3D> = {};
  static sky: THREE.Texture | null = null;
  private static mats = new Map<string, THREE.MeshStandardMaterial>();

  static async load(onProgress: (p: number) => void) {
    const tl = new THREE.TextureLoader();
    const gl = new GLTFLoader();
    const jobs: Promise<void>[] = [];
    let done = 0;
    const total = ASSETS.textures.length + ASSETS.models.length + 1;
    const tick = () => onProgress(++done / total);

    const loadTex = (url: string, srgb: boolean) => new Promise<THREE.Texture | null>((res) => {
      tl.load(url, (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        res(t);
      }, undefined, () => res(null));
    });

    for (const id of ASSETS.textures) {
      jobs.push((async () => {
        const [map, normal, arm] = await Promise.all([
          loadTex(`${BASE}/textures/${id}/diff.jpg`, true),
          loadTex(`${BASE}/textures/${id}/nor.jpg`, false),
          loadTex(`${BASE}/textures/${id}/arm.jpg`, false),
        ]);
        if (map && normal) this.textures[id] = { map, normal, arm };
        tick();
      })());
    }
    for (const id of ASSETS.models) {
      jobs.push(new Promise<void>((res) => {
        gl.load(`${BASE}/models/${id}/${id}.gltf`, (g) => {
          g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
          });
          this.models[id] = g.scene;
          tick(); res();
        }, undefined, () => { tick(); res(); });
      }));
    }
    jobs.push(new Promise<void>((res) => {
      new HDRLoader().load(`${BASE}/sky/${ASSETS.sky}.hdr`, (t) => {
        t.mapping = THREE.EquirectangularReflectionMapping;
        this.sky = t;
        tick(); res();
      }, undefined, () => { tick(); res(); });
    }));
    await Promise.all(jobs);
    const missing = ASSETS.textures.length - Object.keys(this.textures).length + ASSETS.models.length - Object.keys(this.models).length;
    if (missing > 0) console.info(`[assets] ${missing} assets not found; run "npm run assets". Using fallback colours.`);
  }

  /**
   * A realistic surface material. `tint` multiplies the photo colour (use it for paint colours).
   * Falls back to a flat colour if the texture isn't downloaded.
   */
  static surface(id: string, tint = 0xffffff, fallback = 0x888888, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const key = `${id}|${tint}|${JSON.stringify(extra)}`;
    const cached = this.mats.get(key);
    if (cached) return cached;
    const t = this.textures[id];
    let m: THREE.MeshStandardMaterial;
    if (t) {
      m = new THREE.MeshStandardMaterial({
        map: t.map, normalMap: t.normal, color: tint,
        roughnessMap: t.arm ?? undefined, aoMap: t.arm ?? undefined, metalnessMap: t.arm ?? undefined,
        roughness: 1, metalness: t.arm ? 1 : 0, ...extra,
      });
      m.userData.tile = TILE[id] ?? 2;
    } else {
      m = new THREE.MeshStandardMaterial({ color: fallback, roughness: 0.9, ...extra });
    }
    this.mats.set(key, m);
    return m;
  }

  /** A copy of a model (geometry and materials shared), or null if not downloaded. */
  static model(id: string): THREE.Object3D | null {
    const src = this.models[id];
    return src ? src.clone(true) : null;
  }

  /**
   * A model scaled so its largest horizontal size is `size` metres, sitting on the ground,
   * centred on the origin.
   */
  static fitted(id: string, opts: { size?: number; height?: number }): THREE.Object3D | null {
    const m = this.model(id);
    if (!m) return null;
    const box = new THREE.Box3().setFromObject(m);
    const s = box.getSize(new THREE.Vector3());
    const k = opts.height ? opts.height / s.y : opts.size ? opts.size / Math.max(s.x, s.z) : 1;
    m.scale.multiplyScalar(k);
    const c = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
    const holder = new THREE.Group();
    m.position.set(-c.x, -box.min.y * k, -c.z);
    holder.add(m);
    return holder;
  }
}

/** Rescale a box geometry's UVs so textures keep real-world size on every face. */
export function worldUVBox(geo: THREE.BoxGeometry, sx: number, sy: number, sz: number, tile: number) {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // face order: +x, -x, +y, -y, +z, -z ; 4 vertices each
  const dims: [number, number][] = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) {
    const [w, h] = dims[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * w) / tile, (uv.getY(k) * h) / tile);
    }
  }
  uv.needsUpdate = true;
}

export function worldUVPlane(geo: THREE.PlaneGeometry, w: number, h: number, tile: number) {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) * w) / tile, (uv.getY(k) * h) / tile);
  uv.needsUpdate = true;
}
