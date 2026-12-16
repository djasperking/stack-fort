import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CollisionWorld } from './Collision';
import { NavGrid } from './NavGrid';
import { CONTAINERS, type ContainerKind, type ItemStack, type LocationKind } from '../data/loot';
import { seeded } from '../core/math';

export const MAP_SIZE = 200;
const HALF = MAP_SIZE / 2;
const WALL_T = 0.3;
const DOOR_H = 2.4;

export interface Container {
  id: number;
  kind: ContainerKind;
  location: LocationKind;
  place: string;
  /** Where the player should stand-ish; used for distance checks. */
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
  mats: THREE.MeshStandardMaterial[];
  searched: boolean;
  items: ItemStack[] | null;
}

export interface Building {
  name: string;
  kind: LocationKind;
  minX: number; maxX: number; minZ: number; maxZ: number;
  roofMats: THREE.MeshStandardMaterial[];
  roofOpacity: number;
}

type Side = 'n' | 's' | 'e' | 'w';
interface DoorDef { side: Side; at: number; width: number }
interface InnerWallDef { x1: number; z1: number; x2: number; z2: number; doorAt?: number; doorWidth?: number }
type Placement = [ContainerKind, number, number, number]; // kind, local x, local z, rotation (0 faces +z)
interface BuildingDef {
  name: string; kind: LocationKind;
  x: number; z: number; w: number; d: number; h: number;
  doors: DoorDef[]; inner?: InnerWallDef[];
  wall: number; roof: number; floor: number;
  pitched?: boolean; sign?: string; signColor?: string;
  containers: Placement[];
}

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });

/** Builds the town of Hollow Creek: ground, roads, buildings, props, loot containers. */
export class World {
  readonly group = new THREE.Group();
  readonly col = new CollisionWorld();
  readonly nav = new NavGrid(MAP_SIZE);
  readonly containers: Container[] = [];
  readonly buildings: Building[] = [];
  readonly roads: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  readonly playerSpawn = new THREE.Vector3(-82, 0, 2.5);
  private rng = seeded(1337);
  private shared = {
    trunk: mat(0x4a3628),
    leaves: [mat(0x3d5a2e), mat(0x4b6631), mat(0x34502a), mat(0x5a6b30)],
    deadLeaves: mat(0x6b5a35),
    glass: mat(0x1b2733, { roughness: 0.2, metalness: 0.3, emissive: 0x0a1118 }),
    metal: mat(0x555b60, { metalness: 0.4, roughness: 0.6 }),
    darkMetal: mat(0x2c2f33, { metalness: 0.4, roughness: 0.6 }),
    tire: mat(0x161616),
    road: mat(0x2e2f31),
    line: mat(0xb8a75a),
    concrete: mat(0x6a6863),
    sidewalk: mat(0x7d7b75),
  };
  private nextContainerId = 1;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildGround();
    this.buildRoads();
    for (const def of BUILDINGS) this.buildBuilding(def);
    this.buildGasCanopy();
    this.buildCars();
    this.buildProps();
    this.buildTrees();
    this.buildBorder();
    this.nav.build(this.col, 0.35);
    this.mergeStatic();
  }

  /**
   * Combine all static scenery (walls, trees, posts...) that share a material into
   * one mesh each. Thousands of boxes become a few dozen draw calls.
   */
  private mergeStatic() {
    const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const merged: THREE.Mesh[] = [];
    this.group.updateMatrixWorld(true);
    for (const child of [...this.group.children]) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) continue;
      const m = mesh.material as THREE.MeshStandardMaterial;
      if (m.transparent || m.map || m.vertexColors || !mesh.geometry.attributes.normal) continue;
      let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
      geo.applyMatrix4(mesh.matrixWorld);
      if (!groups.has(m)) groups.set(m, []);
      groups.get(m)!.push(geo);
      merged.push(mesh);
      if (mesh.geometry !== geo) mesh.geometry.dispose();
      geo = null!;
    }
    for (const mesh of merged) this.group.remove(mesh);
    for (const [m, geos] of groups) {
      const big = mergeGeometries(geos, false);
      if (!big) continue;
      const out = new THREE.Mesh(big, m);
      out.castShadow = true;
      out.receiveShadow = true;
      this.group.add(out);
    }
  }

  // ---------- helpers ----------
  private box(sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number, shadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(x, y + sy / 2, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  /** Is a world point inside a building footprint (with margin)? */
  insideBuilding(x: number, z: number, margin = 0): Building | null {
    for (const b of this.buildings) {
      if (x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin) return b;
    }
    return null;
  }

  private nearRoad(x: number, z: number, margin: number) {
    return this.roads.some((r) => x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin);
  }

  /** Random walkable point (for zombie spawns / wandering). */
  randomFreePoint(rng = Math.random, outside = false): THREE.Vector3 {
    for (let i = 0; i < 200; i++) {
      const x = (rng() * 2 - 1) * (HALF - 8);
      const z = (rng() * 2 - 1) * (HALF - 8);
      if (!this.nav.isFree(x, z)) continue;
      if (outside && this.insideBuilding(x, z, 1)) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(0, 0, 0);
  }

  // ---------- ground & roads ----------
  private buildGround() {
    const geo = new THREE.PlaneGeometry(MAP_SIZE + 80, MAP_SIZE + 80, 70, 70);
    geo.rotateX(-Math.PI / 2);
    const colors: number[] = [];
    const pos = geo.attributes.position;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const n = Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.21 + z * 0.13) * 0.5 + (this.rng() - 0.5) * 0.6;
      c.setHSL(0.2 + n * 0.02, 0.28 + n * 0.05, 0.2 + n * 0.035);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  private flat(minX: number, maxX: number, minZ: number, maxZ: number, m: THREE.Material, y: number) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((minX + maxX) / 2, y, (minZ + maxZ) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildRoads() {
    const W = 5;
    // main east-west road and north-south road
    this.roads.push({ minX: -HALF, maxX: HALF, minZ: -W, maxZ: W });
    this.roads.push({ minX: -W, maxX: W, minZ: -HALF, maxZ: HALF });
    // side street to the clinic
    this.roads.push({ minX: -40, maxX: -W, minZ: -46, maxZ: -41 });
    for (const r of this.roads) {
      this.flat(r.minX - 1.6, r.maxX + 1.6, r.minZ - 1.6, r.maxZ + 1.6, this.shared.sidewalk, 0.012);
    }
    for (const r of this.roads) this.flat(r.minX, r.maxX, r.minZ, r.maxZ, this.shared.road, 0.02);
    // dashed centre lines
    for (let x = -HALF + 2; x < HALF; x += 6) if (Math.abs(x) > 6) this.flat(x, x + 3, -0.08, 0.08, this.shared.line, 0.025);
    for (let z = -HALF + 2; z < HALF; z += 6) if (Math.abs(z) > 6) this.flat(-0.08, 0.08, z, z + 3, this.shared.line, 0.025);
    // parking lots
    this.flat(28, 50, -22, -6.6, this.shared.concrete, 0.016);
    this.flat(38, 64, 7, 36, this.shared.concrete, 0.016);
    this.flat(-34, -14, 6.6, 19, this.shared.concrete, 0.016);
  }

  // ---------- buildings ----------
  private wallLine(axis: 'x' | 'z', fixed: number, from: number, to: number, h: number,
    gaps: { c: number; w: number }[], m: THREE.Material, windows: boolean) {
    const sorted = [...gaps].sort((a, b) => a.c - b.c);
    const solids: [number, number][] = [];
    let cur = from;
    for (const g of sorted) {
      const a = g.c - g.w / 2, b = g.c + g.w / 2;
      if (a > cur) solids.push([cur, a]);
      cur = Math.max(cur, b);
    }
    if (to > cur) solids.push([cur, to]);
    const place = (a: number, b: number, y0: number, y1: number, mm: THREE.Material, thick: number, collide: boolean) => {
      const L = b - a, c = (a + b) / 2;
      if (L < 0.02) return;
      if (axis === 'x') {
        this.box(L, y1 - y0, thick, mm, c, y0, fixed);
        if (collide) this.col.add(a, y0, fixed - thick / 2, b, y1, fixed + thick / 2);
      } else {
        this.box(thick, y1 - y0, L, mm, fixed, y0, c);
        if (collide) this.col.add(fixed - thick / 2, y0, a, fixed + thick / 2, y1, b);
      }
    };
    for (const [a, b] of solids) {
      place(a, b, 0, h, m, WALL_T, true);
      const L = b - a;
      if (windows && L > 2.8) {
        const count = Math.floor(L / 3.2);
        for (let i = 0; i < count; i++) {
          const c = a + (L / count) * (i + 0.5);
          place(c - 0.6, c + 0.6, 1.15, 2.1, this.shared.glass, WALL_T + 0.06, false);
        }
      }
    }
    for (const g of sorted) place(g.c - g.w / 2, g.c + g.w / 2, DOOR_H, h, m, WALL_T, true);
  }

  private buildBuilding(def: BuildingDef) {
    const { x, z, w, d, h } = def;
    const wallM = mat(def.wall);
    const minX = x - w / 2, maxX = x + w / 2, minZ = z - d / 2, maxZ = z + d / 2;
    const gapsFor = (side: Side) => def.doors.filter((dd) => dd.side === side)
      .map((dd) => ({ c: (side === 'n' || side === 's' ? x : z) + dd.at, w: dd.width }));
    this.wallLine('x', minZ, minX - WALL_T / 2, maxX + WALL_T / 2, h, gapsFor('n'), wallM, true);
    this.wallLine('x', maxZ, minX - WALL_T / 2, maxX + WALL_T / 2, h, gapsFor('s'), wallM, true);
    this.wallLine('z', minX, minZ + WALL_T / 2, maxZ - WALL_T / 2, h, gapsFor('w'), wallM, true);
    this.wallLine('z', maxX, minZ + WALL_T / 2, maxZ - WALL_T / 2, h, gapsFor('e'), wallM, true);

    const innerM = mat(new THREE.Color(def.wall).multiplyScalar(0.85).getHex());
    for (const iw of def.inner ?? []) {
      const gaps = iw.doorAt !== undefined ? [{ c: 0, w: iw.doorWidth ?? 1.8 }] : [];
      if (iw.z1 === iw.z2) {
        const a = x + Math.min(iw.x1, iw.x2), b = x + Math.max(iw.x1, iw.x2);
        if (gaps.length) gaps[0].c = a + iw.doorAt!;
        this.wallLine('x', z + iw.z1, a, b, h, gaps, innerM, false);
      } else {
        const a = z + Math.min(iw.z1, iw.z2), b = z + Math.max(iw.z1, iw.z2);
        if (gaps.length) gaps[0].c = a + iw.doorAt!;
        this.wallLine('z', x + iw.x1, a, b, h, gaps, innerM, false);
      }
    }

    // floor
    this.flat(minX, maxX, minZ, maxZ, mat(def.floor), 0.03);

    // roof (fades out when the player walks inside)
    const roofMats: THREE.MeshStandardMaterial[] = [];
    const roofM = mat(def.roof, { transparent: true, opacity: 1 });
    roofMats.push(roofM);
    const slab = this.box(w + 0.8, 0.3, d + 0.8, roofM, x, h, z);
    slab.renderOrder = 2;
    if (def.pitched) {
      const ridge = 2.0;
      const shape = new THREE.Shape();
      shape.moveTo(-(d + 0.8) / 2, 0);
      shape.lineTo((d + 0.8) / 2, 0);
      shape.lineTo(0, ridge);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w + 0.8, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.translate(-(w + 0.8) / 2, 0, 0);
      const pr = new THREE.Mesh(geo, roofM);
      pr.position.set(x, h + 0.3, z);
      pr.castShadow = true;
      pr.renderOrder = 2;
      this.group.add(pr);
    } else {
      // parapet
      const trimM = mat(new THREE.Color(def.wall).multiplyScalar(0.7).getHex(), { transparent: true, opacity: 1 });
      roofMats.push(trimM);
      this.box(w + 0.8, 0.5, 0.3, trimM, x, h + 0.3, minZ - 0.25).renderOrder = 2;
      this.box(w + 0.8, 0.5, 0.3, trimM, x, h + 0.3, maxZ + 0.25).renderOrder = 2;
      this.box(0.3, 0.5, d + 0.2, trimM, minX - 0.25, h + 0.3, z).renderOrder = 2;
      this.box(0.3, 0.5, d + 0.2, trimM, maxX + 0.25, h + 0.3, z).renderOrder = 2;
    }

    if (def.sign) this.addSign(def, def.doors[0]);

    this.buildings.push({ name: def.name, kind: def.kind, minX, maxX, minZ, maxZ, roofMats, roofOpacity: 1 });

    for (const [kind, lx, lz, rot] of def.containers) this.addContainer(kind, x + lx, z + lz, rot, def.kind, def.name);
  }

  private addSign(def: BuildingDef, door: DoorDef) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 112;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#1d1f22';
    g.fillRect(0, 0, 512, 112);
    g.strokeStyle = def.signColor ?? '#d8cfa8';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 500, 100);
    g.fillStyle = def.signColor ?? '#d8cfa8';
    g.font = 'bold 54px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(def.sign!, 256, 60);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const signW = Math.min(def.w * 0.8, 6);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(signW, signW * 112 / 512),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: 0x222222, emissiveMap: tex }));
    const y = def.h - 0.45;
    const off = WALL_T / 2 + 0.03;
    const { x, z, w, d } = def;
    switch (door.side) {
      case 's': mesh.position.set(x + door.at, y, z + d / 2 + off); break;
      case 'n': mesh.position.set(x + door.at, y, z - d / 2 - off); mesh.rotation.y = Math.PI; break;
      case 'e': mesh.position.set(x + w / 2 + off, y, z + door.at); mesh.rotation.y = Math.PI / 2; break;
      case 'w': mesh.position.set(x - w / 2 - off, y, z + door.at); mesh.rotation.y = -Math.PI / 2; break;
    }
    this.group.add(mesh);
  }

  // ---------- containers ----------
  addContainer(kind: ContainerKind, x: number, z: number, rot: number, location: LocationKind, place: string, existing?: THREE.Object3D, existingMats?: THREE.MeshStandardMaterial[]) {
    let mesh: THREE.Object3D;
    let mats: THREE.MeshStandardMaterial[];
    let size: [number, number, number] = [1, 1, 1];
    if (existing) {
      mesh = existing;
      mats = existingMats ?? [];
    } else {
      const built = buildContainerMesh(kind);
      mesh = built.group;
      mats = built.mats;
      size = built.size;
      mesh.position.set(x, 0, z);
      mesh.rotation.y = rot;
      mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(mesh);
      const turned = Math.abs(Math.sin(rot)) > 0.5;
      const sx = turned ? size[2] : size[0], sz = turned ? size[0] : size[2];
      this.col.add(x - sx / 2, 0, z - sz / 2, x + sx / 2, size[1], z + sz / 2);
    }
    // interaction point: a little in front of the container
    const front = existing ? 0 : size[2] / 2 + 0.35;
    const pos = new THREE.Vector3(x + Math.sin(rot) * front, 0, z + Math.cos(rot) * front);
    this.containers.push({ id: this.nextContainerId++, kind, location, place, pos, mesh, mats, searched: false, items: null });
  }

  // ---------- outdoor props ----------
  private buildGasCanopy() {
    const m = mat(0xb9b3a5);
    const stripe = mat(0xa8442f);
    const cx = -24, cz = 12.5;
    for (const [px, pz] of [[-5, -2.2], [5, -2.2], [-5, 2.2], [5, 2.2]]) {
      this.box(0.35, 4.2, 0.35, m, cx + px, 0, cz + pz);
      this.col.addCentered(cx + px, 0, cz + pz, 0.35, 4.2, 0.35, false);
    }
    this.box(12, 0.4, 6.5, m, cx, 4.2, cz);
    this.box(12.1, 0.25, 6.6, stripe, cx, 4.35, cz);
    for (const px of [-2.5, 2.5]) {
      this.box(0.9, 1.5, 0.6, stripe, cx + px, 0, cz);
      this.box(0.7, 0.25, 0.5, mat(0x222222, { emissive: 0x334422 }), cx + px, 1.1, cz + 0.06);
      this.col.addCentered(cx + px, 0, cz, 0.9, 1.5, 0.6);
    }
  }

  private makeCar(x: number, z: number, rot: number, color: number, police = false) {
    const g = new THREE.Group();
    const body = mat(color, { roughness: 0.7, metalness: 0.2 });
    const rust = mat(0x6b4630);
    const mats = [body];
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true; mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(4.2, 0.65, 1.8), body, 0, 0.7, 0);
    add(new THREE.BoxGeometry(2.2, 0.6, 1.65), police ? mat(0xe8e8e8) : body, -0.2, 1.32, 0);
    add(new THREE.BoxGeometry(2.0, 0.5, 1.68), this.shared.glass, -0.2, 1.3, 0);
    add(new THREE.BoxGeometry(0.9, 0.3, 1.0), rust, 1.2, 1.05, 0.25);
    if (police) {
      add(new THREE.BoxGeometry(0.3, 0.15, 1.1), mat(0x2244aa, { emissive: 0x112266 }), -0.2, 1.7, 0);
      add(new THREE.BoxGeometry(4.22, 0.2, 1.82), mat(0x111111), 0, 0.75, 0);
    }
    const wheel = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 10);
    wheel.rotateX(Math.PI / 2);
    for (const [wx, wz] of [[1.35, 0.85], [-1.35, 0.85], [1.35, -0.85], [-1.35, -0.85]]) add(wheel, this.shared.tire, wx, 0.38, wz);
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    this.group.add(g);
    // collision: approximate rotated car with up to 3 boxes along its length
    const dirX = Math.cos(rot), dirZ = -Math.sin(rot);
    for (const t of [-1.4, 0, 1.4]) {
      const cx = x + dirX * t, cz = z + dirZ * t;
      this.col.add(cx - 0.9, 0, cz - 0.9, cx + 0.9, 1.05, cz + 0.9, false);
    }
    this.col.add(x + dirX * -0.2 - 0.8, 1.05, z + dirZ * -0.2 - 0.8, x + dirX * -0.2 + 0.8, 1.62, z + dirZ * -0.2 + 0.8, false);
    // trunk at the back (-x local)
    const tx = x - dirX * 2.6, tz = z - dirZ * 2.6;
    this.addContainer('car_trunk', tx, tz, 0, 'street', 'Wrecked Car', g, mats);
  }

  private buildCars() {
    const cars: [number, number, number, number, boolean?][] = [
      [-68, -2.5, 0.15, 0x5c6b73], [-45, 2.2, 3.0, 0x7a3b2e], [-12, -2.4, 0.4, 0x3f5c45], [14, 2.6, 2.9, 0x8a8170],
      [2.5, 28, 1.6, 0x34475e], [-2.2, -32, -1.4, 0x6d6f3a], [72, 1.8, 0.05, 0x4d4d4d], [-24, 7.9, 0, 0x8f6a3a],
      [36, -12, 1.57, 0xf0f0f0, true], [42, -12, 1.4, 0xf0f0f0, true], [50, 22, 1.57, 0x5d3a5c], [-2.6, 62, -1.6, 0x3a3a3a],
      [-88, 2.4, 3.1, 0x55624a], [24, -2.6, 0.2, 0x2f3d55],
    ];
    for (const [x, z, r, c, p] of cars) this.makeCar(x, z, r, c, p);
  }

  private buildProps() {
    // dumpsters (searchable)
    for (const [x, z, r] of [[-30, 30, Math.PI], [68, 54, -Math.PI / 2], [50, -40, 0], [-16, -64, Math.PI]] as [number, number, number][]) {
      this.addContainer('dumpster', x, z, r, 'street', 'Dumpster');
    }
    // supply crates outside police and hardware
    for (const [x, z, loc, place] of [[52, -24, 'police', 'Precinct Yard'], [41, 50, 'hardware', 'Hardware Yard'], [-72, 60.3, 'residential', 'Old Shed']] as [number, number, LocationKind, string][]) {
      this.addContainer('crate', x, z, 0, loc, place);
    }
    // street lights
    const pole = mat(0x3a3d40);
    const bulb = mat(0xffe6a8, { emissive: 0xffc870, emissiveIntensity: 0.9 });
    for (let x = -90; x <= 90; x += 24) {
      if (Math.abs(x) < 8) continue;
      for (const side of [-1, 1]) {
        const z = side * 6.4;
        this.box(0.18, 5.5, 0.18, pole, x, 0, z);
        this.box(0.12, 0.12, 1.4, pole, x, 5.4, z - side * 0.7);
        this.box(0.35, 0.12, 0.5, bulb, x, 5.3, z - side * 1.3, false);
        this.col.addCentered(x, 0, z, 0.2, 5.5, 0.2, false);
      }
    }
    // barrels & rubble clusters
    const barrelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.95, 10);
    const barrelMats = [mat(0x5b3b2a), mat(0x3e5262), mat(0x6e6a2e)];
    const barrels: [number, number][] = [[-31.5, 27], [-31, 28.4], [66, 51], [54, -26], [55, -25.2], [-75.5, 58], [12, -8], [-7.5, 40]];
    for (const [x, z] of barrels) {
      const m = new THREE.Mesh(barrelGeo, barrelMats[Math.floor(this.rng() * 3)]);
      m.position.set(x, 0.475, z);
      m.castShadow = true;
      this.group.add(m);
      this.col.addCentered(x, 0, z, 0.66, 0.95, 0.66, false);
    }
    // wooden fences around the house yards
    const fenceM = mat(0x6a5038);
    const fence = (x1: number, z1: number, x2: number, z2: number) => {
      const horizontal = z1 === z2;
      const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      for (const y of [0.35, 0.85]) {
        if (horizontal) this.box(len, 0.12, 0.08, fenceM, cx, y, cz); else this.box(0.08, 0.12, len, fenceM, cx, y, cz);
      }
      for (let t = 0; t <= len; t += 2) {
        const px = horizontal ? Math.min(x1, x2) + t : x1, pz = horizontal ? z1 : Math.min(z1, z2) + t;
        this.box(0.14, 1.1, 0.14, fenceM, px, 0, pz);
      }
      if (horizontal) this.col.add(Math.min(x1, x2), 0, z1 - 0.08, Math.max(x1, x2), 1.1, z1 + 0.08, false);
      else this.col.add(x1 - 0.08, 0, Math.min(z1, z2), x1 + 0.08, 1.1, Math.max(z1, z2), false);
    };
    fence(-40, -32, -20, -32); fence(-40, -32, -40, -24); fence(-20, -32, -20, -24);
    fence(-64, 34, -46, 34); fence(-64, 34, -64, 26);
    fence(21, 36, 40, 36); fence(40, 36, 40, 28);
    // shed near the west fields
    const shedM = mat(0x5f4a3a);
    this.box(4, 2.6, 0.2, shedM, -72, 0, 62); this.col.add(-74, 0, 61.9, -70, 2.6, 62.1);
    this.box(0.2, 2.6, 3, shedM, -74, 0, 60.5); this.col.add(-74.1, 0, 59, -73.9, 2.6, 62);
    this.box(0.2, 2.6, 3, shedM, -70, 0, 60.5); this.col.add(-70.1, 0, 59, -69.9, 2.6, 62);
    this.box(4.4, 0.15, 3.6, mat(0x45362b), -72, 2.6, 60.5);
  }

  private tree(x: number, z: number, scale: number) {
    const dead = this.rng() < 0.18;
    const h = (2.2 + this.rng() * 1.4) * scale;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * scale, 0.22 * scale, h, 6), this.shared.trunk);
    trunk.position.set(x, h / 2, z);
    trunk.castShadow = true;
    this.group.add(trunk);
    this.col.addCentered(x, 0, z, 0.4 * scale, h, 0.4 * scale, false);
    if (dead) return;
    const m = this.shared.leaves[Math.floor(this.rng() * this.shared.leaves.length)];
    const conifer = this.rng() < 0.55;
    if (conifer) {
      for (let i = 0; i < 3; i++) {
        const r = (1.7 - i * 0.4) * scale;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, 1.9 * scale, 7), m);
        cone.position.set(x, h * 0.55 + i * 1.05 * scale + 0.9 * scale, z);
        cone.rotation.y = this.rng() * 3;
        cone.castShadow = true;
        this.group.add(cone);
      }
    } else {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * scale, 0), this.rng() < 0.3 ? this.shared.deadLeaves : m);
      blob.position.set(x, h + 0.8 * scale, z);
      blob.scale.y = 0.85;
      blob.rotation.set(this.rng(), this.rng(), 0);
      blob.castShadow = true;
      this.group.add(blob);
    }
  }

  private buildTrees() {
    let placed = 0;
    for (let i = 0; i < 2000 && placed < 140; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 6);
      const z = (this.rng() * 2 - 1) * (HALF - 6);
      if (this.nearRoad(x, z, 3.5)) continue;
      if (this.insideBuilding(x, z, 5)) continue;
      if (this.col.boxes.some((b) => x > b.minX - 2.5 && x < b.maxX + 2.5 && z > b.minZ - 2.5 && z < b.maxZ + 2.5)) continue;
      if (Math.hypot(x - this.playerSpawn.x, z - this.playerSpawn.z) < 8) continue;
      this.tree(x, z, 0.8 + this.rng() * 0.6);
      placed++;
    }
    // bushes (no collision)
    const bushM = mat(0x3e5530);
    for (let i = 0; i < 90; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 4), z = (this.rng() * 2 - 1) * (HALF - 4);
      if (this.nearRoad(x, z, 1) || this.insideBuilding(x, z, 1)) continue;
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 + this.rng() * 0.5, 0), bushM);
      b.position.set(x, 0.35, z);
      b.scale.y = 0.7;
      this.group.add(b);
    }
  }

  private buildBorder() {
    // invisible walls + a dense tree line + a chain-link fence at the edge of the map
    const e = HALF;
    this.col.add(-e - 2, 0, -e - 2, e + 2, 6, -e);
    this.col.add(-e - 2, 0, e, e + 2, 6, e + 2);
    this.col.add(-e - 2, 0, -e, -e, 6, e);
    this.col.add(e, 0, -e, e + 2, 6, e);
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8a9096, transparent: true, opacity: 0.35, side: THREE.DoubleSide, metalness: 0.5 });
    const postM = this.shared.metal;
    const sides: [number, number, number, number][] = [[-e, -e, e, -e], [-e, e, e, e], [-e, -e, -e, e], [e, -e, e, e]];
    for (const [x1, z1, x2, z2] of sides) {
      const horizontal = z1 === z2;
      const len = horizontal ? x2 - x1 : z2 - z1;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.4), fenceMat);
      panel.position.set((x1 + x2) / 2, 1.2, (z1 + z2) / 2);
      if (!horizontal) panel.rotation.y = Math.PI / 2;
      this.group.add(panel);
      for (let t = 0; t <= len; t += 4) {
        this.box(0.1, 2.6, 0.1, postM, horizontal ? x1 + t : x1, 0, horizontal ? z1 : z1 + t, false);
      }
    }
    for (let i = 0; i < 160; i++) {
      const t = (this.rng() * 2 - 1) * (e + 10);
      const off = e + 3 + this.rng() * 12;
      const side = Math.floor(this.rng() * 4);
      const [x, z] = side === 0 ? [t, -off] : side === 1 ? [t, off] : side === 2 ? [-off, t] : [off, t];
      this.tree(x, z, 1.1 + this.rng() * 0.6);
    }
  }

  /** Fade roofs of the building the player is in, so the camera can see inside. */
  update(dt: number, playerPos: THREE.Vector3) {
    const inside = this.insideBuilding(playerPos.x, playerPos.z, 0.2);
    for (const b of this.buildings) {
      const target = b === inside ? 0 : 1;
      b.roofOpacity += (target - b.roofOpacity) * Math.min(1, dt * 6);
      for (const m of b.roofMats) {
        m.opacity = b.roofOpacity;
        m.depthWrite = b.roofOpacity > 0.95;
        m.visible = b.roofOpacity > 0.02;
      }
    }
  }
}

// ---------- container meshes ----------
function buildContainerMesh(kind: ContainerKind): { group: THREE.Group; mats: THREE.MeshStandardMaterial[]; size: [number, number, number] } {
  const g = new THREE.Group();
  const mats: THREE.MeshStandardMaterial[] = [];
  const M = (c: number, extra: THREE.MeshStandardMaterialParameters = {}) => { const m = mat(c, extra); mats.push(m); return m; };
  const add = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(x, y + sy / 2, z);
    g.add(mesh);
  };
  let size: [number, number, number];
  switch (kind) {
    case 'kitchen_cabinet': {
      size = [1.6, 0.95, 0.6];
      const wood = M(0x7a5a3c), top = M(0x9a9a94);
      add(1.6, 0.9, 0.6, wood, 0, 0, 0); add(1.64, 0.06, 0.64, top, 0, 0.9, 0);
      add(0.7, 0.7, 0.02, M(0x6a4c32), -0.4, 0.1, 0.31); add(0.7, 0.7, 0.02, M(0x6a4c32), 0.4, 0.1, 0.31);
      break;
    }
    case 'fridge': {
      size = [0.8, 1.8, 0.7];
      const w = M(0xd9d6cc);
      add(0.8, 1.8, 0.7, w, 0, 0, 0); add(0.04, 0.5, 0.05, M(0x777777), 0.3, 1.0, 0.37);
      add(0.78, 0.02, 0.02, M(0x999999), 0, 1.15, 0.36);
      break;
    }
    case 'wardrobe': {
      size = [1.2, 2.0, 0.6];
      add(1.2, 2.0, 0.6, M(0x4e3626), 0, 0, 0); add(0.02, 1.8, 0.02, M(0x2c1e14), 0, 0.1, 0.31);
      add(0.05, 0.2, 0.04, M(0xb89b5e), -0.1, 1.0, 0.32); add(0.05, 0.2, 0.04, M(0xb89b5e), 0.1, 1.0, 0.32);
      break;
    }
    case 'desk': {
      size = [1.4, 0.78, 0.7];
      const w = M(0x80603f);
      add(1.4, 0.06, 0.7, w, 0, 0.72, 0); add(0.06, 0.72, 0.66, w, -0.67, 0, 0); add(0.45, 0.72, 0.66, w, 0.47, 0, 0);
      add(0.4, 0.28, 0.3, M(0x2a2c2e), -0.2, 0.78, -0.1);
      break;
    }
    case 'medicine_cabinet': {
      size = [0.8, 1.4, 0.45];
      add(0.8, 1.4, 0.45, M(0xe6e6e0), 0, 0, 0);
      add(0.3, 0.08, 0.02, M(0xc0392b), 0, 1.05, 0.23); add(0.08, 0.3, 0.02, M(0xc0392b), 0, 0.94, 0.23);
      break;
    }
    case 'medical_shelf': {
      size = [1.8, 1.9, 0.5];
      const f = M(0xc8cdd0);
      add(1.8, 0.05, 0.5, f, 0, 0.0, 0); add(1.8, 0.05, 0.5, f, 0, 0.65, 0); add(1.8, 0.05, 0.5, f, 0, 1.3, 0); add(1.8, 0.05, 0.5, f, 0, 1.85, 0);
      add(0.05, 1.9, 0.5, f, -0.88, 0, 0); add(0.05, 1.9, 0.5, f, 0.88, 0, 0);
      const box1 = M(0xf2f2f2), box2 = M(0x5d9bc9);
      add(0.4, 0.3, 0.35, box1, -0.5, 0.05, 0); add(0.3, 0.25, 0.3, box2, 0.3, 0.7, 0); add(0.5, 0.3, 0.35, box1, 0.2, 1.35, 0);
      add(0.2, 0.3, 0.3, M(0xc0392b), -0.4, 1.35, 0);
      break;
    }
    case 'locker': {
      size = [0.6, 1.9, 0.5];
      add(0.6, 1.9, 0.5, M(0x4a5a6a, { metalness: 0.4 }), 0, 0, 0);
      for (let i = 0; i < 3; i++) add(0.4, 0.03, 0.02, M(0x2b3540), 0, 1.5 + i * 0.08, 0.26);
      break;
    }
    case 'gun_locker': {
      size = [1.0, 1.9, 0.55];
      add(1.0, 1.9, 0.55, M(0x2f3d2c, { metalness: 0.5 }), 0, 0, 0);
      add(1.0, 0.1, 0.57, M(0xc9a227), 0, 1.6, 0);
      add(0.12, 0.12, 0.05, M(0x999999, { metalness: 0.8 }), 0.3, 1.0, 0.29);
      break;
    }
    case 'toolbox': {
      size = [1.6, 1.1, 0.7];
      const w = M(0x6b5136);
      add(1.6, 0.08, 0.7, w, 0, 0.82, 0); add(0.08, 0.82, 0.08, w, -0.74, 0, -0.3); add(0.08, 0.82, 0.08, w, 0.74, 0, -0.3);
      add(0.08, 0.82, 0.08, w, -0.74, 0, 0.3); add(0.08, 0.82, 0.08, w, 0.74, 0, 0.3);
      add(0.6, 0.22, 0.3, M(0xb3322a, { metalness: 0.3 }), 0.2, 0.9, 0);
      break;
    }
    case 'metal_shelf': {
      size = [2.2, 2.0, 0.6];
      const f = M(0x6e7378, { metalness: 0.5 });
      for (const y of [0, 0.66, 1.32, 1.95]) add(2.2, 0.05, 0.6, f, 0, y, 0);
      add(0.05, 2.0, 0.05, f, -1.08, 0, -0.28); add(0.05, 2.0, 0.05, f, 1.08, 0, -0.28);
      add(0.05, 2.0, 0.05, f, -1.08, 0, 0.28); add(0.05, 2.0, 0.05, f, 1.08, 0, 0.28);
      const card = M(0xa07c4e);
      add(0.6, 0.45, 0.45, card, -0.6, 0.05, 0); add(0.5, 0.35, 0.4, card, 0.5, 0.71, 0); add(0.7, 0.4, 0.45, card, 0, 1.37, 0);
      add(0.3, 0.5, 0.3, M(0xb03a2e), 0.7, 0.05, 0);
      break;
    }
    case 'crate': {
      size = [1.0, 0.9, 1.0];
      add(1.0, 0.9, 1.0, M(0x8a6a42), 0, 0, 0);
      add(1.02, 0.1, 1.02, M(0x5e472c), 0, 0.4, 0);
      break;
    }
    case 'counter': {
      size = [2.2, 1.0, 0.7];
      add(2.2, 0.95, 0.7, M(0x5a4a3e), 0, 0, 0); add(2.24, 0.05, 0.74, M(0x8c8c88), 0, 0.95, 0);
      add(0.4, 0.25, 0.35, M(0x2a2a2a), 0.6, 1.0, 0); add(0.3, 0.12, 0.02, M(0x335544, { emissive: 0x112211 }), 0.6, 1.12, -0.18);
      break;
    }
    case 'dumpster': {
      size = [2.0, 1.3, 1.2];
      add(2.0, 1.2, 1.2, M(0x2e5a3a, { metalness: 0.3 }), 0, 0, 0); add(2.04, 0.1, 1.24, M(0x223f2a), 0, 1.2, 0);
      break;
    }
    default:
      size = [1, 1, 1];
      add(1, 1, 1, M(0x888888), 0, 0, 0);
  }
  return { group: g, mats, size };
}

// ---------- town layout ----------
const BUILDINGS: BuildingDef[] = [
  {
    name: 'Maple Street House', kind: 'residential', x: -30, z: -20, w: 12, d: 10, h: 3.2,
    doors: [{ side: 's', at: -2, width: 2 }, { side: 'n', at: 3, width: 1.8 }],
    inner: [{ x1: 1, z1: -5, x2: 1, z2: 5, doorAt: 5, doorWidth: 2 }],
    wall: 0xa59784, roof: 0x5b3a32, floor: 0x6b5139, pitched: true,
    containers: [['kitchen_cabinet', -3.5, -4.25, 0], ['fridge', -5.3, -4.3, 0], ['wardrobe', 4.5, -4.35, 0], ['desk', 5.1, 2, -Math.PI / 2]],
  },
  {
    name: 'Birchwood House', kind: 'residential', x: -55, z: 22, w: 11, d: 10, h: 3.2,
    doors: [{ side: 'n', at: 1.5, width: 2 }],
    inner: [{ x1: -5.5, z1: 1, x2: 5.5, z2: 1, doorAt: 3, doorWidth: 2 }],
    wall: 0x8f9a8a, roof: 0x3f4a55, floor: 0x5e4a36, pitched: true,
    containers: [['kitchen_cabinet', 3.4, -4.25, 0], ['fridge', 4.95, -2.5, -Math.PI / 2], ['wardrobe', -4.0, 4.35, Math.PI], ['medicine_cabinet', 4.95, 3.5, -Math.PI / 2]],
  },
  {
    name: 'Cedar Lane House', kind: 'residential', x: 30, z: 24, w: 12, d: 9, h: 3.2,
    doors: [{ side: 'n', at: -3, width: 2 }, { side: 'e', at: 1.5, width: 1.8 }],
    inner: [{ x1: 0, z1: -4.5, x2: 0, z2: 4.5, doorAt: 6, doorWidth: 2 }],
    wall: 0xb0a27a, roof: 0x6a4e36, floor: 0x6f573f, pitched: true,
    containers: [['kitchen_cabinet', -3, 3.85, Math.PI], ['fridge', -5.4, 3.9, Math.PI], ['wardrobe', 3.5, 3.85, Math.PI], ['desk', 3.6, -3.65, 0]],
  },
  {
    name: 'Fuel Stop', kind: 'gas_station', x: -24, z: 24, w: 11, d: 8, h: 3.6, sign: 'FUEL STOP', signColor: '#e2b04a',
    doors: [{ side: 'n', at: 0, width: 2.2 }],
    wall: 0xc9c1ae, roof: 0x7a2f24, floor: 0x9b9890,
    containers: [['counter', -2.5, -1.2, Math.PI], ['metal_shelf', 2.4, 3.35, Math.PI], ['metal_shelf', -2.5, 3.35, Math.PI], ['kitchen_cabinet', 4.8, -1, -Math.PI / 2]],
  },
  {
    name: 'Hollow Creek Police', kind: 'police', x: 38, z: -32, w: 18, d: 14, h: 3.8, sign: 'POLICE', signColor: '#9ec3ff',
    doors: [{ side: 's', at: -3, width: 2.2 }],
    inner: [
      { x1: -9, z1: 0, x2: 9, z2: 0, doorAt: 6, doorWidth: 2 },
      { x1: 3, z1: -7, x2: 3, z2: 0, doorAt: 3.5, doorWidth: 1.8 },
    ],
    wall: 0x8c9196, roof: 0x3b3f44, floor: 0x5d6166,
    containers: [
      ['desk', -6, 3.5, Math.PI], ['desk', 2, 4.5, Math.PI], ['locker', -8.4, -2, Math.PI / 2], ['locker', -8.4, -3, Math.PI / 2],
      ['locker', -8.4, -4, Math.PI / 2], ['desk', -2, -5.8, 0], ['gun_locker', 6, -6.4, 0], ['gun_locker', 8.35, -3, -Math.PI / 2],
    ],
  },
  {
    name: 'Hollow Creek Clinic', kind: 'medical', x: -16, z: -55, w: 16, d: 12, h: 3.6, sign: 'CLINIC', signColor: '#ff8a80',
    doors: [{ side: 's', at: 4, width: 2.2 }],
    inner: [{ x1: -2, z1: -6, x2: -2, z2: 6, doorAt: 3, doorWidth: 2 }],
    wall: 0xd7d4cc, roof: 0x5d6a70, floor: 0x9fb0b0,
    containers: [
      ['desk', 3, -3, Math.PI], ['medicine_cabinet', 7.55, 2, -Math.PI / 2], ['medical_shelf', -5, 5.4, Math.PI],
      ['medical_shelf', -7.4, 0, Math.PI / 2], ['medicine_cabinet', -3.5, -5.5, 0],
    ],
  },
  {
    name: 'Ironworks Hardware', kind: 'hardware', x: 54, z: 46, w: 20, d: 14, h: 4.2, sign: 'IRONWORKS HARDWARE', signColor: '#f0c674',
    doors: [{ side: 'n', at: -4, width: 3 }, { side: 'e', at: 3, width: 2 }],
    wall: 0x8a6e52, roof: 0x4a4f42, floor: 0x77716a,
    containers: [
      ['counter', -6, -3.5, Math.PI], ['metal_shelf', -6, 2, 0], ['metal_shelf', 0, 2, 0], ['metal_shelf', 5, 2, 0],
      ['metal_shelf', 0, 6.3, Math.PI], ['toolbox', 6, -5.9, 0], ['toolbox', -8.9, 4, Math.PI / 2], ['metal_shelf', 6, 6.3, Math.PI],
    ],
  },
];

export const CONTAINER_LABEL = (k: ContainerKind) => CONTAINERS[k].label;
