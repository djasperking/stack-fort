import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CollisionWorld } from './Collision';
import { NavGrid } from './NavGrid';
import { CONTAINERS, type ContainerKind, type ItemStack, type LocationKind } from '../data/loot';
import { seeded } from '../core/math';
import { Assets, worldUVBox, worldUVPlane } from '../core/Assets';
import { foliageMaterial, grassMaterial } from './Foliage';
import { buildCar } from './VehicleModels';
import { flattenStatic } from '../core/mergeGroup';

export const MAP_SIZE = 320;
export const HALF = MAP_SIZE / 2;
const WALL_T = 0.3;
const DOOR_H = 2.4;

/** Things at the camp you use rather than search: craft, cook, sleep. */
export type StationKind = 'workbench' | 'campfire' | 'bed';
export interface Station { kind: StationKind; pos: THREE.Vector3; label: string }

export interface Container {
  id: number;
  kind: ContainerKind;
  location: LocationKind;
  place: string;
  /** Where the player should stand-ish; used for distance checks. */
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
  mats: THREE.MeshStandardMaterial[];
  /** Inside a building (hidden sooner when the player is far). */
  indoor: boolean;
  searched: boolean;
  items: ItemStack[] | null;
  /** Story items waiting in this container (added when it's searched). */
  extra?: ItemStack[];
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
  new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
const S = (id: string, tint = 0xffffff, fallback = 0x888888, extra: THREE.MeshStandardMaterialParameters = {}) =>
  Assets.surface(id, tint, fallback, extra);
let cardboard: THREE.MeshStandardMaterial | null = null;
/** Brown corrugated cardboard (shared). */
function cardboardMaterial(): THREE.MeshStandardMaterial {
  if (!cardboard) cardboard = Assets.surface('wooden_rough_planks', 0xd8b080, 0xa07c4e, { roughness: 1, metalness: 0 });
  return cardboard;
}
const lighten = (c: number, k: number) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), k).getHex();

/** Builds the town of Hollow Creek: ground, roads, buildings, props, loot containers. */
export class World {
  readonly group = new THREE.Group();
  readonly col = new CollisionWorld();
  readonly nav = new NavGrid(MAP_SIZE);
  readonly containers: Container[] = [];
  readonly stations: Station[] = [];
  /** Centre of the survivor camp (home until the bunker arrives). */
  readonly camp = new THREE.Vector3(-84, 0, -14);
  /** Where you can build: a plot around the bunker. It never moves, so what you build stays. */
  readonly buildZone = { minX: -98, maxX: -66, minZ: -42, maxZ: -8 };
  inBuildZone(x: number, z: number, margin = 0) {
    const b = this.buildZone;
    return x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin;
  }
  private fire: { light: THREE.PointLight; flames: THREE.Mesh[] } | null = null;
  readonly buildings: Building[] = [];
  readonly roads: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  readonly playerSpawn = new THREE.Vector3(-82, 0, 2.5);
  /** Story locations used by the quest, vehicle and survivor systems. */
  readonly helipad = new THREE.Vector3(128, 0, 26);
  readonly pickupSpot = new THREE.Vector3(-74, 0, -21);
  readonly bikeSpot = new THREE.Vector3(-104, 0, 109.5);
  readonly radioSpot = new THREE.Vector3(-86.6, 0, -28.6);
  runway = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  apron = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private rng = seeded(1337);
  private shared = {
    trunk: S('pine_bark', 0xb0a090, 0x4a3628),
    leaves: [foliageMaterial(0x4f6e32, 1), foliageMaterial(0x5d7a36, 2), foliageMaterial(0x41602e, 3), foliageMaterial(0x6e8038, 4)],
    needles: [foliageMaterial(0x34482c, 5, true), foliageMaterial(0x3c5030, 6, true)],
    deadLeaves: foliageMaterial(0x7a6438, 7),
    glass: mat(0x10161c, { roughness: 0.06, metalness: 0.9 }),
    frame: S('weathered_planks', 0xd8d2c4, 0xb0aaa0),
    boards: S('wooden_rough_planks', 0xc8b8a0, 0x6a5038),
    metal: S('rusty_metal_02', 0xb8bcc0, 0x555b60),
    darkMetal: S('rusty_metal_02', 0x606468, 0x2c2f33),
    tire: mat(0x161616),
    road: S('worn_asphalt', 0xd0d0d0, 0x2e2f31),
    line: mat(0xb8a75a, { roughness: 0.8 }),
    concrete: S('cracked_concrete', 0xa8a8a4, 0x6a6863),
    sidewalk: S('cracked_concrete', 0xd8d8d4, 0x7d7b75),
    plinth: S('concrete_block_wall', 0x8a8a86, 0x5a5a56),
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
    this.buildCamp();
    this.buildTrees();
    this.buildStreetDetail();
    this.buildBorder();
    this.nav.build(this.col, 0.35);
    this.mergeStatic();
  }

  /**
   * Combine all static scenery (walls, trees, posts...) that share a material into
   * one mesh each. Thousands of boxes become a few dozen draw calls.
   */
  private mergeStatic() {
    const groups = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    const merged: THREE.Mesh[] = [];
    this.group.updateMatrixWorld(true);
    for (const child of [...this.group.children]) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material) || (mesh as THREE.InstancedMesh).isInstancedMesh) continue;
      const m = mesh.material as THREE.MeshStandardMaterial;
      if (m.transparent || m.userData.noMerge || m.vertexColors || !mesh.geometry.attributes.normal) continue;
      let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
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
      out.castShadow = !m.alphaTest; // foliage cards cast shadows via their own depth material below
      if (m.alphaTest) { out.castShadow = true; out.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: m.map, alphaTest: m.alphaTest }); }
      out.receiveShadow = true;
      this.group.add(out);
    }
  }

  // ---------- helpers ----------
  private box(sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number, shadow = true): THREE.Mesh {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const tile = (m as THREE.MeshStandardMaterial).userData?.tile;
    if (tile) worldUVBox(geo, sx, sy, sz, tile);
    const mesh = new THREE.Mesh(geo, m);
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
    const inR = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) => x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin;
    return this.roads.some(inR) || inR(this.runway) || inR(this.apron);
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
      const k = 0.8 + n * 0.12;
      // mostly green, with drier patches where the noise dips
      c.setRGB(k * (0.86 - n * 0.06), k * (1.02 + n * 0.03), k * (0.74 - n * 0.04));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    worldUVPlane(geo as unknown as THREE.PlaneGeometry, MAP_SIZE + 80, MAP_SIZE + 80, 5);
    const gm = Assets.textures.sparse_grass
      ? S('sparse_grass', 0xb4cc8c, 0, { vertexColors: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x46502e, roughness: 1 });
    const ground = new THREE.Mesh(geo, gm);
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  private flat(minX: number, maxX: number, minZ: number, maxZ: number, m: THREE.Material, y: number) {
    const geo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
    const tile = (m as THREE.MeshStandardMaterial).userData?.tile;
    if (tile) worldUVPlane(geo, maxX - minX, maxZ - minZ, tile);
    const mesh = new THREE.Mesh(geo, m);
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
    // lane out to Miller Farm
    this.roads.push({ minX: -126, maxX: -W, minZ: 100, maxZ: 105 });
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
    this.buildAirfield();
  }

  /** Runway, apron and helipad east of town. */
  private buildAirfield() {
    const conc = this.shared.concrete;
    // runway (kept clear of trees by registering it like a road, but drawn in concrete)
    this.flat(140, 154, -130, 130, conc, 0.018);
    this.runway = { minX: 140, maxX: 154, minZ: -130, maxZ: 130 };
    const white = mat(0xe8e6df, { roughness: 0.7 });
    for (let z = -120; z < 120; z += 12) this.flat(146.7, 147.3, z, z + 6, white, 0.024);
    for (const zz of [-126, 122]) for (let i = 0; i < 6; i++) this.flat(141.5 + i * 2.1, 142.6 + i * 2.1, zz, zz + 4, white, 0.024); // threshold bars
    // apron in front of the hangar, joined to the main road
    this.flat(114, 140, -44, 40, conc, 0.017);
    this.apron = { minX: 114, maxX: 140, minZ: -44, maxZ: 40 };
    // helipad
    const pad = new THREE.Mesh(new THREE.CircleGeometry(7, 40), S('concrete_floor_worn_001', 0xc8c8c4, 0x7a7a76));
    pad.rotation.x = -Math.PI / 2; pad.position.set(this.helipad.x, 0.03, this.helipad.z); pad.receiveShadow = true;
    this.group.add(pad);
    const yellow = mat(0xe0b02a, { roughness: 0.6 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.1, 48), yellow);
    ring.rotation.x = -Math.PI / 2; ring.position.set(this.helipad.x, 0.035, this.helipad.z);
    this.group.add(ring);
    const hx = this.helipad.x, hz = this.helipad.z;
    this.flat(hx - 1.8, hx - 1.1, hz - 2.4, hz + 2.4, yellow, 0.036);
    this.flat(hx + 1.1, hx + 1.8, hz - 2.4, hz + 2.4, yellow, 0.036);
    this.flat(hx - 1.1, hx + 1.1, hz - 0.35, hz + 0.35, yellow, 0.036);
    // windsock
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 5, 8), this.shared.metal);
    pole.position.set(156, 2.5, 30); this.group.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.8, 12, 1, true), mat(0xe8662a, { side: THREE.DoubleSide, roughness: 0.8 }));
    sock.rotation.z = Math.PI / 2 - 0.25; sock.position.set(156.9, 4.7, 30); this.group.add(sock);
    this.col.addCentered(156, 0, 30, 0.2, 5, 0.2, false);
    // fuel tanks behind the hangar
    this.instances('propane_tank', { height: 0.55 }, [[116, -46.5, 0], [116.6, -46.6, 1], [117.2, -46.4, 2]], [0.35, 0.55, 0.35]);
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
          place(c - 0.6, c + 0.6, 1.15, 2.1, this.shared.glass, WALL_T + 0.02, false);
          place(c - 0.68, c + 0.68, 1.07, 1.15, this.shared.frame, WALL_T + 0.1, false);   // sill
          place(c - 0.68, c + 0.68, 2.1, 2.18, this.shared.frame, WALL_T + 0.1, false);    // lintel
          place(c - 0.68, c - 0.6, 1.15, 2.1, this.shared.frame, WALL_T + 0.1, false);
          place(c + 0.6, c + 0.68, 1.15, 2.1, this.shared.frame, WALL_T + 0.1, false);
          if (this.rng() < 0.45) {
            // boarded up: planks across the outside of the window
            for (const [y, tilt] of [[1.35, 0.12], [1.62, -0.08], [1.9, 0.1]] as [number, number][]) {
              if (this.rng() < 0.2) continue;
              const plank = this.box(axis === 'x' ? 1.5 : 0.04, 0.16, axis === 'x' ? 0.04 : 1.5, this.shared.boards, axis === 'x' ? c : fixed, y, axis === 'x' ? fixed : c, false);
              for (const sgn of [-1, 1]) {
                const pl = plank.clone();
                pl.position[axis === 'x' ? 'z' : 'x'] = fixed + sgn * (WALL_T / 2 + 0.04);
                pl.rotation[axis === 'x' ? 'z' : 'x'] = tilt * sgn;
                this.group.add(pl);
              }
              this.group.remove(plank);
            }
          }
        }
      }
    }
    for (const g of sorted) place(g.c - g.w / 2, g.c + g.w / 2, DOOR_H, h, m, WALL_T, true);
  }

  private buildBuilding(def: BuildingDef) {
    const { x, z, w, d, h } = def;
    const wallTex = def.kind === 'hardware' ? 'red_brick_03' : def.kind === 'airfield' && def.h > 5 ? 'rusty_corrugated_iron' : def.kind === 'police' || def.kind === 'medical' || def.kind === 'bunker' || def.kind === 'airfield' ? 'concrete_block_wall' : def.kind === 'residential' || def.kind === 'farm' ? 'weathered_planks' : 'worn_plaster_wall';
    const wallM = S(wallTex, def.kind === 'hardware' ? 0xd8c8c0 : lighten(def.wall, 0.55), def.wall);
    const minX = x - w / 2, maxX = x + w / 2, minZ = z - d / 2, maxZ = z + d / 2;
    const gapsFor = (side: Side) => def.doors.filter((dd) => dd.side === side)
      .map((dd) => ({ c: (side === 'n' || side === 's' ? x : z) + dd.at, w: dd.width }));
    this.wallLine('x', minZ, minX - WALL_T / 2, maxX + WALL_T / 2, h, gapsFor('n'), wallM, true);
    this.wallLine('x', maxZ, minX - WALL_T / 2, maxX + WALL_T / 2, h, gapsFor('s'), wallM, true);
    this.wallLine('z', minX, minZ + WALL_T / 2, maxZ - WALL_T / 2, h, gapsFor('w'), wallM, true);
    this.wallLine('z', maxX, minZ + WALL_T / 2, maxZ - WALL_T / 2, h, gapsFor('e'), wallM, true);

    const innerM = S('worn_plaster_wall', lighten(def.wall, 0.6), def.wall);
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
    this.flat(minX, maxX, minZ, maxZ, def.kind === 'residential'
      ? S('wood_planks_dirt', 0xd8ccc0, def.floor) : S('concrete_floor_worn_001', 0xc8c8c4, def.floor), 0.03);
    // concrete foundation strip
    this.box(w + 0.5, 0.22, 0.12, this.shared.plinth, x, 0, minZ - 0.2, false);
    this.box(w + 0.5, 0.22, 0.12, this.shared.plinth, x, 0, maxZ + 0.2, false);
    this.box(0.12, 0.22, d + 0.3, this.shared.plinth, minX - 0.2, 0, z, false);
    this.box(0.12, 0.22, d + 0.3, this.shared.plinth, maxX + 0.2, 0, z, false);
    // door frames
    for (const dd of def.doors) {
      const along = dd.side === 'n' || dd.side === 's';
      const c = (along ? x : z) + dd.at;
      const fixed = dd.side === 'n' ? minZ : dd.side === 's' ? maxZ : dd.side === 'w' ? minX : maxX;
      for (const sgn of [-1, 1]) {
        const p = c + sgn * (dd.width / 2 + 0.05);
        if (along) this.box(0.1, DOOR_H, WALL_T + 0.1, this.shared.frame, p, 0, fixed, false);
        else this.box(WALL_T + 0.1, DOOR_H, 0.1, this.shared.frame, fixed, 0, p, false);
      }
      if (along) this.box(dd.width + 0.2, 0.12, WALL_T + 0.1, this.shared.frame, c, DOOR_H, fixed, false);
      else this.box(WALL_T + 0.1, 0.12, dd.width + 0.2, this.shared.frame, fixed, DOOR_H, c, false);
    }

    // roof (fades out when the player walks inside)
    const roofMats: THREE.MeshStandardMaterial[] = [];
    const roofM = (def.pitched ? S('roof_tiles', lighten(def.roof, 0.35), def.roof) : S('rusty_corrugated_iron', 0x9a9890, def.roof)).clone();
    roofM.transparent = true;
    roofM.opacity = 1;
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
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
      geo.computeVertexNormals();
      const pr = new THREE.Mesh(geo, roofM);
      pr.position.set(x, h + 0.3, z);
      pr.castShadow = true;
      pr.renderOrder = 2;
      this.group.add(pr);
    } else {
      // parapet
      const trimM = S('concrete_block_wall', 0x7a7a76, def.wall).clone();
      trimM.transparent = true;
      trimM.opacity = 1;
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
    (mesh.material as THREE.MeshStandardMaterial).userData.noMerge = true;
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
      flattenStatic(built.group);
      mesh = built.group;
      mats = built.mats;
      size = built.size;
      mesh.position.set(x, 0, z);
      mesh.rotation.y = rot;
      const indoor = !!this.insideBuilding(x, z);
      mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = !indoor; o.receiveShadow = true; } });
      this.group.add(mesh);
      const turned = Math.abs(Math.sin(rot)) > 0.5;
      const sx = turned ? size[2] : size[0], sz = turned ? size[0] : size[2];
      this.col.add(x - sx / 2, 0, z - sz / 2, x + sx / 2, size[1], z + sz / 2);
    }
    // interaction point: a little in front of the container
    const front = existing ? 0 : size[2] / 2 + 0.35;
    const pos = new THREE.Vector3(x + Math.sin(rot) * front, 0, z + Math.cos(rot) * front);
    this.containers.push({ id: this.nextContainerId++, kind, location, place, pos, mesh, mats, indoor: !!this.insideBuilding(x, z), searched: false, items: null });
  }

  // ---------- outdoor props ----------
  private buildGasCanopy() {
    const m = S('worn_plaster_wall', 0xe0dcd0, 0xb9b3a5);
    const stripe = S('rusty_metal_02', 0xc05040, 0xa8442f);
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

  /** Place many copies of a downloaded model cheaply (one draw call per model part). */
  private instances(id: string, fit: { size?: number; height?: number }, list: [number, number, number, number?][], collide?: [number, number, number]): boolean {
    if (!list.length) return true;
    const f = Assets.fitted(id, fit);
    if (!f) return false;
    f.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    f.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const place = new THREE.Matrix4(), out = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    for (const m of meshes) {
      const inst = new THREE.InstancedMesh(m.geometry, m.material, list.length);
      list.forEach(([x, z, r, s = 1], i) => {
        place.compose(pos.set(x, 0, z), q.setFromAxisAngle(Y, r), sc.setScalar(s));
        inst.setMatrixAt(i, out.multiplyMatrices(place, m.matrixWorld));
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
    }
    if (collide) for (const [x, z, , s = 1] of list) this.col.addCentered(x, 0, z, collide[0] * s, collide[1] * s, collide[2] * s, false);
    return true;
  }

  private makeCar(x: number, z: number, rot: number, color: number, police = false) {
    // abandoned car: a proper body (see VehicleModels) with rust, broken glass and flat tyres
    const type = !police && this.rng() < 0.3 ? 'pickup' : 'sedan';
    const v = buildCar(type, { color, wreck: true, police, seed: x * 31 + z });
    const g = v.root;
    g.position.set(x, 0, z);
    g.rotation.y = rot + Math.PI / 2; // models face +Z; these placements face +X
    v.body.rotation.z = (this.rng() - 0.5) * 0.05;
    v.steer[0].rotation.y = (this.rng() - 0.5) * 0.5;
    v.steer[1].rotation.y = v.steer[0].rotation.y;
    this.group.add(g);
    // collision: approximate rotated car with boxes along its length
    const dirX = Math.cos(rot), dirZ = -Math.sin(rot);
    const half = type === 'pickup' ? 1.7 : 1.4;
    for (const t of [-half, 0, half]) {
      const cx = x + dirX * t, cz = z + dirZ * t;
      this.col.add(cx - 0.92, 0, cz - 0.92, cx + 0.92, 1.05, cz + 0.92, false);
    }
    this.col.add(x - 0.8, 1.05, z - 0.8, x + 0.8, type === 'pickup' ? 1.9 : 1.45, z + 0.8, false);
    // trunk / bed at the back
    const tx = x - dirX * (half + 1.2), tz = z - dirZ * (half + 1.2);
    this.addContainer('car_trunk', tx, tz, 0, 'street', 'Wrecked Car', g, [v.paint]);
  }


  private buildCars() {
    const cars: [number, number, number, number, boolean?][] = [
      [-68, -2.5, 0.15, 0x5c6b73], [-45, 2.2, 3.0, 0x7a3b2e], [-12, -2.4, 0.4, 0x3f5c45], [14, 2.6, 2.9, 0x8a8170],
      [2.5, 28, 1.6, 0x34475e], [-2.2, -32, -1.4, 0x6d6f3a], [72, 1.8, 0.05, 0x4d4d4d], [-24, 7.9, 0, 0x8f6a3a],
      [36, -12, 1.57, 0xf0f0f0, true], [42, -12, 1.4, 0xf0f0f0, true], [50, 22, 1.57, 0x5d3a5c], [-2.6, 62, -1.6, 0x3a3a3a],
      [-88, 2.4, 3.1, 0x55624a], [24, -2.6, 0.2, 0x2f3d55],
    ];
    for (const [x, z, r, c, p] of cars) this.makeCar(x, z, r, c, p);
    // tarp-covered cars in driveways and lots
    this.instances('covered_car', { size: 4.4 }, [[58, 28, 0.05], [-44, 12, 1.5], [33, 12, -0.1]], [2.2, 1.5, 2.2]);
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
    // barrels
    const barrels: [number, number, number][] = [[-31.5, 27, 0], [-31, 28.4, 1], [66, 51, 2], [54, -26, 0.5], [55, -25.2, 3], [-75.5, 58, 1], [12, -8, 0], [-7.5, 40, 2]];
    if (!this.instances('Barrel_01', { height: 0.95 }, barrels, [0.66, 0.95, 0.66])) {
      for (const [x, z] of barrels) { this.box(0.6, 0.95, 0.6, this.shared.metal, x, 0, z); this.col.addCentered(x, 0, z, 0.66, 0.95, 0.66, false); }
    }
    // debris: tyres, bin bags, trash cans, jerrycans, boxes, utility boxes
    this.instances('old_tyre', { size: 0.75 }, [[-66, -5.6, 0.3], [-43, 5.8, 1], [16, 6, 2], [69, 52, 0], [-29.5, 31.6, 1.2], [-86, 6, 0.4], [12, -6.4, 2.2]]);
    this.instances('trashbag', { size: 0.6 }, [[-31.5, 31, 0], [-28.5, 31.4, 1], [66.5, 56, 2], [51.5, -41.5, 0.4], [-18, -65.5, 1], [-26, -13.6, 2], [-50, 16, 0.3], [25.5, 18.5, 1.1]]);
    this.instances('metal_trash_can', { height: 0.9 }, [[-26.5, -14, 0], [-49, 16.3, 1], [24.5, 18.2, 2], [-11, -48.4, 0.5]], [0.55, 0.9, 0.55]);
    const can = mat(0x8a1c14, { roughness: 0.5, metalness: 0.4 });
    for (const [x, z] of [[-27.5, 12.4], [-21.2, 13.1], [56, 30], [-71, 61]]) this.box(0.35, 0.45, 0.17, can, x, 0, z);
    const card = cardboardMaterial();
    for (const [x, z, s] of [[44.5, 37.8, 0.55], [45.2, 38.2, 0.45], [60, 38, 0.6], [-19, 19.5, 0.5], [41.5, -24.6, 0.5]]) this.box(s, s * 0.75, s * 0.8, card, x, 0, z).rotation.y = x;
    this.instances('utility_box_01', { height: 1.3 }, [[7.2, 7.2, Math.PI], [-7.2, -7.2, 0], [-41, 7.6, Math.PI]], [0.8, 1.3, 0.5]);
    this.instances('sofa_02', { size: 1.9 }, [[-27, -13.2, Math.PI + 0.3]], [1.9, 0.8, 0.9]);
    this.instances('portable_generator', { size: 0.8 }, [[65.5, 43, 0.6]], [0.8, 0.6, 0.6]);
    this.instances('wooden_military_crate', { size: 1.1 }, [[53.6, -23.8, 0.2], [53.8, -22.6, 0.1]], [1.1, 0.5, 0.6]);

    // wooden fences around the house yards
    const fenceM = S('weathered_planks', 0xbfb0a0, 0x6a5038);
    const fence = (x1: number, z1: number, x2: number, z2: number) => {
      const horizontal = z1 === z2;
      const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      for (const y of [0.35, 0.85]) {
        if (horizontal) this.box(len, 0.12, 0.05, fenceM, cx, y, cz); else this.box(0.05, 0.12, len, fenceM, cx, y, cz);
      }
      for (let t = 0; t <= len; t += 0.5) {
        if (this.rng() < 0.12) continue; // missing slats
        const px = horizontal ? Math.min(x1, x2) + t : x1, pz = horizontal ? z1 : Math.min(z1, z2) + t;
        const h = 1.0 + this.rng() * 0.15;
        if (horizontal) this.box(0.14, h, 0.03, fenceM, px, 0, pz + 0.04); else this.box(0.03, h, 0.14, fenceM, px + 0.04, 0, pz);
      }
      if (horizontal) this.col.add(Math.min(x1, x2), 0, z1 - 0.08, Math.max(x1, x2), 1.1, z1 + 0.08, false);
      else this.col.add(x1 - 0.08, 0, Math.min(z1, z2), x1 + 0.08, 1.1, Math.max(z1, z2), false);
    };
    fence(-40, -32, -20, -32); fence(-40, -32, -40, -24); fence(-20, -32, -20, -24);
    fence(-64, 34, -46, 34); fence(-64, 34, -64, 26);
    fence(21, 36, 40, 36); fence(40, 36, 40, 28);
    // shed near the west fields
    const shedM = S('weathered_planks', 0xa89888, 0x5f4a3a);
    this.box(4, 2.6, 0.2, shedM, -72, 0, 62); this.col.add(-74, 0, 61.9, -70, 2.6, 62.1);
    this.box(0.2, 2.6, 3, shedM, -74, 0, 60.5); this.col.add(-74.1, 0, 59, -73.9, 2.6, 62);
    this.box(0.2, 2.6, 3, shedM, -70, 0, 60.5); this.col.add(-70.1, 0, 59, -69.9, 2.6, 62);
    this.box(4.4, 0.15, 3.6, S('rusty_corrugated_iron', 0x9a9890, 0x45362b), -72, 2.6, 60.5);
  }

  private tree(x: number, z: number, scale: number) {
    const dead = this.rng() < 0.15;
    const h = (2.4 + this.rng() * 1.6) * scale;
    const trunkGeo = new THREE.CylinderGeometry(0.12 * scale, 0.24 * scale, h, 9, 3);
    const uv = trunkGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, (uv.getY(i) * h) / 1.2);
    // slightly crooked trunk
    const p = trunkGeo.attributes.position as THREE.BufferAttribute;
    const bendX = (this.rng() - 0.5) * 0.3, bendZ = (this.rng() - 0.5) * 0.3;
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) + h / 2) / h;
      p.setX(i, p.getX(i) + bendX * t * t);
      p.setZ(i, p.getZ(i) + bendZ * t * t);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, this.shared.trunk);
    trunk.position.set(x, h / 2, z);
    trunk.castShadow = true;
    this.group.add(trunk);
    this.col.addCentered(x, 0, z, 0.4 * scale, h, 0.4 * scale, false);
    const tx = x + bendX, tz = z + bendZ;
    if (dead) {
      // bare branches
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * scale, 0.07 * scale, 1.3 * scale, 5), this.shared.trunk);
        b.position.set(tx, h * (0.6 + i * 0.1), tz);
        b.rotation.set((this.rng() - 0.5) * 2, this.rng() * 6, (this.rng() - 0.5) * 2);
        b.castShadow = true;
        this.group.add(b);
      }
      return;
    }
    const conifer = this.rng() < 0.55;
    if (conifer) {
      const m = this.shared.needles[Math.floor(this.rng() * this.shared.needles.length)];
      const layers = 5;
      for (let i = 0; i < layers; i++) {
        const r = (2.0 - i * 0.33) * scale;
        const geo = new THREE.ConeGeometry(r, 1.7 * scale, 10, 1, true);
        const cuv = geo.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < cuv.count; k++) cuv.setXY(k, cuv.getX(k) * 3, cuv.getY(k) * 1.2);
        const cone = new THREE.Mesh(geo, m);
        cone.position.set(tx, h * 0.45 + i * 0.85 * scale + 0.9 * scale, tz);
        cone.rotation.y = this.rng() * 3;
        cone.castShadow = true;
        this.group.add(cone);
      }
    } else {
      const m = this.rng() < 0.25 ? this.shared.deadLeaves : this.shared.leaves[Math.floor(this.rng() * this.shared.leaves.length)];
      const blobs = 5 + Math.floor(this.rng() * 3);
      for (let i = 0; i < blobs; i++) {
        const geo = new THREE.IcosahedronGeometry((0.9 + this.rng() * 0.6) * scale, 1);
        const blob = new THREE.Mesh(geo, m);
        const a = this.rng() * Math.PI * 2, rr = this.rng() * 1.1 * scale;
        blob.position.set(tx + Math.cos(a) * rr, h + (this.rng() - 0.2) * 1.2 * scale, tz + Math.sin(a) * rr);
        blob.scale.set(1, 0.8, 1);
        blob.rotation.set(this.rng() * 3, this.rng() * 3, 0);
        blob.castShadow = true;
        this.group.add(blob);
      }
    }
  }

  /** A small survivor camp by the spawn: workbench, campfire and a bedroll under a tarp. */
  private buildCamp() {
    const { x: cx, z: cz } = this.camp;
    const wood = S('weathered_planks', 0xcab8a0, 0x7a5a3c);
    // workbench
    const wx = cx + 3.2, wz = cz;
    this.box(1.8, 0.08, 0.85, wood, wx, 0.86, wz);
    for (const [lx, lz] of [[-0.82, -0.36], [0.82, -0.36], [-0.82, 0.36], [0.82, 0.36]]) this.box(0.09, 0.86, 0.09, wood, wx + lx, 0, wz + lz);
    this.box(1.7, 0.05, 0.75, wood, wx, 0.25, wz);
    this.box(0.18, 0.14, 0.12, this.shared.darkMetal, wx - 0.7, 0.94, wz + 0.3);
    const tb = Assets.fitted('metal_toolbox', { size: 0.55 });
    if (tb) { tb.position.set(wx + 0.45, 0.94, wz - 0.1); tb.rotation.y = 0.3; this.group.add(tb); }
    this.box(0.5, 0.03, 0.35, wood, wx - 0.2, 0.94, wz - 0.1);
    this.col.add(wx - 0.92, 0, wz - 0.45, wx + 0.92, 0.94, wz + 0.45, false);
    this.stations.push({ kind: 'workbench', pos: new THREE.Vector3(wx, 0, wz), label: 'Workbench' });

    // campfire: stone ring, logs, flames and a flickering light
    const fx = cx - 0.5, fz = cz + 2.2;
    const stone = S('cracked_concrete', 0x8a8680, 0x5a5650);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), stone);
      st.position.set(fx + Math.cos(a) * 0.55, 0.08, fz + Math.sin(a) * 0.55);
      st.rotation.set(i, i * 2, 0);
      st.scale.y = 0.7;
      this.group.add(st);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 7), this.shared.trunk);
      log.position.set(fx, 0.12, fz);
      log.rotation.set(Math.PI / 2 - 0.35, (i / 3) * Math.PI * 2, 0, 'YXZ');
      this.group.add(log);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    flameMat.userData.noMerge = true;
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.16 - i * 0.03, 0.6 - i * 0.12, 7), flameMat);
      f.position.set(fx + (i - 1) * 0.08, 0.32, fz + (i % 2) * 0.06);
      this.group.add(f);
      flames.push(f);
    }
    const light = new THREE.PointLight(0xff8a3a, 6, 16, 1.6);
    light.position.set(fx, 0.9, fz);
    this.group.add(light);
    this.fire = { light, flames };
    this.stations.push({ kind: 'campfire', pos: new THREE.Vector3(fx, 0, fz), label: 'Campfire' });

    // a cot inside the bunker
    const bx = cx - 2.6, bz = -24.4;
    const frameM = this.shared.darkMetal;
    this.box(0.9, 0.08, 2.0, frameM, bx, 0.38, bz, false);
    for (const [lx, lz] of [[-0.4, -0.95], [0.4, -0.95], [-0.4, 0.95], [0.4, 0.95]]) this.box(0.05, 0.38, 0.05, frameM, bx + lx, 0, bz + lz, false);
    this.box(0.82, 0.12, 1.9, mat(0x3d4a36, { roughness: 1 }), bx, 0.46, bz, false);
    this.box(0.6, 0.1, 0.32, mat(0x8a8270, { roughness: 1 }), bx, 0.58, bz - 0.72, false);
    this.col.add(bx - 0.45, 0, bz - 1, bx + 0.45, 0.6, bz + 1, false);
    this.stations.push({ kind: 'bed', pos: new THREE.Vector3(bx, 0, bz), label: 'Cot' });

    // a few supplies lying around
    this.addContainer('crate', cx + 1.2, cz - 2.6, 0.2, 'street', 'Camp Supplies');
    this.instances('wooden_military_crate', { size: 1.0 }, [[cx + 5, cz - 1.6, 1.4]], [1.0, 0.5, 0.6]);
  }

  private buildTrees() {
    let placed = 0;
    const blocked = (x: number, z: number, m: number) =>
      this.nearRoad(x, z, m) || this.insideBuilding(x, z, m + 1.5) || Math.hypot(x - this.camp.x, z - this.camp.z) < 7 || this.inBuildZone(x, z, 2) ||
      this.col.boxes.some((b) => x > b.minX - m && x < b.maxX + m && z > b.minZ - m && z < b.maxZ + m);
    for (let i = 0; i < 4000 && placed < 280; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 6);
      const z = (this.rng() * 2 - 1) * (HALF - 6);
      if (blocked(x, z, 2.5)) continue;
      if (Math.hypot(x - this.playerSpawn.x, z - this.playerSpawn.z) < 8 || Math.hypot(x - this.camp.x, z - this.camp.z) < 9 || this.inBuildZone(x, z, 3)) continue;
      this.tree(x, z, 0.8 + this.rng() * 0.6);
      placed++;
    }
    // shrubs and rocks
    const shrubs: [number, number, number, number][] = [];
    const rocks: [number, number, number, number][] = [];
    for (let i = 0; i < 800 && shrubs.length < 110; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 4), z = (this.rng() * 2 - 1) * (HALF - 4);
      if (blocked(x, z, 1.2)) continue;
      shrubs.push([x, z, this.rng() * 6, 0.7 + this.rng() * 0.7]);
    }
    for (let i = 0; i < 300 && rocks.length < 22; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 4), z = (this.rng() * 2 - 1) * (HALF - 4);
      if (blocked(x, z, 2)) continue;
      rocks.push([x, z, this.rng() * 6, 0.5 + this.rng() * 0.9]);
    }
    const ferns: [number, number, number, number][] = [];
    for (const [x, z, , s] of shrubs) for (let i = 0; i < 2; i++) ferns.push([x + (this.rng() - 0.5) * 1.4 * s, z + (this.rng() - 0.5) * 1.4 * s, this.rng() * 6.3, s * (0.9 + this.rng() * 0.6)]);
    if (this.instances('fern_02', { size: 1.3 }, ferns)) shrubs.length = 0;
    for (const [x, z, r, s] of shrubs) {
      const bushM = this.shared.leaves[Math.floor(r) % this.shared.leaves.length];
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry((0.45 + this.rng() * 0.25) * s, 1), bushM);
        b.position.set(x + (this.rng() - 0.5) * 0.7 * s, 0.35 * s, z + (this.rng() - 0.5) * 0.7 * s);
        b.scale.y = 0.75;
        b.castShadow = true;
        this.group.add(b);
      }
    }
    const rockM = S('cracked_concrete', 0x9a948a, 0x6a6660);
    for (const [x, z, r, s] of rocks) {
      const geo = new THREE.DodecahedronGeometry(0.5 * s, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const k = 0.8 + Math.sin(p.getX(i) * 9 + r) * 0.1 + Math.cos(p.getZ(i) * 7) * 0.1;
        p.setXYZ(i, p.getX(i) * k * 1.3, p.getY(i) * k * 0.6, p.getZ(i) * k);
      }
      geo.computeVertexNormals();
      const rock = new THREE.Mesh(geo, rockM);
      rock.position.set(x, 0.12 * s, z);
      rock.rotation.y = r;
      rock.castShadow = true; rock.receiveShadow = true;
      this.group.add(rock);
      this.col.addCentered(x, 0, z, 0.9 * s, 0.4 * s, 0.7 * s, false);
    }
    // grass tufts: thousands of instanced crossed cards
    const quad = new THREE.PlaneGeometry(1, 0.7);
    quad.translate(0, 0.35, 0);
    const q2 = quad.clone().rotateY(Math.PI / 2);
    const tuft = mergeGeometries([quad, q2])!;
    const tufts: THREE.Matrix4[] = [];
    const tmp = new THREE.Object3D();
    for (let i = 0; i < 40000 && tufts.length < 15000; i++) {
      const x = (this.rng() * 2 - 1) * (HALF + 6), z = (this.rng() * 2 - 1) * (HALF + 6);
      if (this.nearRoad(x, z, 1.8) || this.insideBuilding(x, z, 0.8) || Math.hypot(x - this.camp.x, z - this.camp.z) < 5) continue;
      // clumped: skip some areas
      if (Math.sin(x * 0.11) * Math.cos(z * 0.13) + Math.sin((x + z) * 0.05) < -0.4) continue;
      tmp.position.set(x, 0, z);
      tmp.rotation.set(0, this.rng() * Math.PI, 0);
      const s = 0.5 + this.rng() * 0.7;
      tmp.scale.set(s * (0.8 + this.rng() * 0.5), s, s);
      tmp.updateMatrix();
      tufts.push(tmp.matrix.clone());
    }
    const grass = new THREE.InstancedMesh(tuft, grassMaterial(), tufts.length);
    tufts.forEach((m, i) => grass.setMatrixAt(i, m));
    grass.receiveShadow = true;
    grass.computeBoundingSphere();
    this.group.add(grass);
    // patches of leaf litter and dirt
    const dirt = S('forest_ground_04', 0xb8b0a0, 0x3a3428, { transparent: false });
    for (let i = 0; i < 12; i++) {
      const x = (this.rng() * 2 - 1) * (HALF - 10), z = (this.rng() * 2 - 1) * (HALF - 10);
      if (this.nearRoad(x, z, 2) || this.insideBuilding(x, z, 2)) continue;
      const r = 1.6 + this.rng() * 2.6;
      const geo = new THREE.CircleGeometry(r, 14);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let k = 1; k < pos.count; k++) { const f = 0.7 + this.rng() * 0.45; pos.setXY(k, pos.getX(k) * f, pos.getY(k) * f); }
      const cuv = geo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < cuv.count; k++) cuv.setXY(k, (cuv.getX(k) * r * 2) / 4, (cuv.getY(k) * r * 2) / 4);
      geo.rotateX(-Math.PI / 2);
      const patch = new THREE.Mesh(geo, dirt);
      patch.position.set(x, 0.008 + i * 0.0003, z);
      patch.receiveShadow = true;
      this.group.add(patch);
    }
  }

  /** Street dressing: lamps, utility poles and wires, signs, carts, barriers, hydrants, rubble and weeds in the cracks. */
  private buildStreetDetail() {
    const free = (x: number, z: number, m: number) => !this.insideBuilding(x, z, m) &&
      !this.col.boxes.some((b) => x > b.minX - m && x < b.maxX + m && z > b.minZ - m && z < b.maxZ + m);

    // weeds pushing through the asphalt and sidewalks
    // (weed model is ~17k triangles, so only a few dozen; grass cards below do the bulk)
    const weeds: [number, number, number, number][] = [];
    for (let i = 0; i < 4000 && weeds.length < 36; i++) {
      const r = this.roads[Math.floor(this.rng() * this.roads.length)];
      const edge = this.rng() < 0.7;
      const alongX = r.maxX - r.minX > r.maxZ - r.minZ;
      let x = r.minX + this.rng() * (r.maxX - r.minX), z = r.minZ + this.rng() * (r.maxZ - r.minZ);
      if (edge) { if (alongX) z = this.rng() < 0.5 ? r.minZ - 1.5 + this.rng() * 1.9 : r.maxZ - 0.4 + this.rng() * 1.9; else x = this.rng() < 0.5 ? r.minX - 1.5 + this.rng() * 1.9 : r.maxX - 0.4 + this.rng() * 1.9; }
      if (!free(x, z, 0.3)) continue;
      weeds.push([x, z, this.rng() * 6.3, 0.7 + this.rng() * 0.8]);
    }
    this.instances('weed_plant_02', { size: 0.55 }, weeds);
    // grass cards in the cracks too
    const quad = new THREE.PlaneGeometry(1, 0.5); quad.translate(0, 0.25, 0);
    const tuft = mergeGeometries([quad, quad.clone().rotateY(Math.PI / 2)])!;
    const cracks: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < 6000 && cracks.length < 1600; i++) {
      const r = this.roads[Math.floor(this.rng() * this.roads.length)];
      const x = r.minX - 1.6 + this.rng() * (r.maxX - r.minX + 3.2), z = r.minZ - 1.6 + this.rng() * (r.maxZ - r.minZ + 3.2);
      if (!free(x, z, 0.2) || Math.sin(x * 0.9 + z * 0.3) < 0.2) continue;
      o.position.set(x, 0.02, z); o.rotation.set(0, this.rng() * 3, 0); o.scale.setScalar(0.35 + this.rng() * 0.45); o.updateMatrix();
      cracks.push(o.matrix.clone());
    }
    const crackGrass = new THREE.InstancedMesh(tuft, grassMaterial(), cracks.length);
    cracks.forEach((m, i) => crackGrass.setMatrixAt(i, m));
    crackGrass.computeBoundingSphere();
    this.group.add(crackGrass);

    // fire hydrants on corners, concrete barriers across lanes, carts and trolleys by the shops
    this.instances('fire_hydrant', { height: 0.8 }, [[-6.9, -9, 0], [6.9, 11, 2], [-34, -6.9, 1], [29, 6.9, 3], [-6.9, 44, 0.4], [6.9, -58, 1.2]], [0.35, 0.8, 0.35]);
    this.instances('concrete_road_barrier_02', { size: 1.6 }, [[-3.4, 70, 0], [-1.7, 70.4, 0.1], [0.2, 70.1, -0.05], [79, -2.5, 1.57], [79.3, -0.8, 1.5], [26, -45, 0.8], [27.4, -43.9, 0.7], [-60, 3.2, 0.2]], [1.6, 1.1, 0.5]);
    this.instances('hand_truck', { height: 1.4 }, [[44, 38.4, 0.5], [-27.8, 19.6, 2.4]], [0.6, 1.4, 0.6]);
    this.instances('industrial_storage_cart', { size: 1.6 }, [[47.5, 38.6, 0.1], [57, 37.8, 3.2]], [1.6, 1.4, 1.1]);
    this.instances('plastic_crate_02', { size: 0.5 }, [[46.4, 38.2, 0.3], [46.5, 38.9, 1.2], [-20.6, 19.4, 0.4], [-20.3, 19.6, 2], [-29.5, 13, 0.2]]);
    this.instances('wooden_crate_02', { size: 1.15 }, [[43, 37.6, 0.1], [-71.8, 58.6, 1.5]], [1.15, 0.47, 0.55]);
    this.instances('propane_tank', { height: 0.55 }, [[-17.6, 19.8, 0], [-17.2, 19.9, 1], [-16.8, 19.7, 2], [61.5, 37.4, 0.4]], [0.35, 0.55, 0.35]);
    this.instances('tree_stump_01', { size: 1.3 }, [[-58, -40, 0.4], [70, -60, 1.5], [-80, 46, 2.2], [18, 60, 1]], [1, 0.4, 1]);
    this.instances('WetFloorSign_01', { height: 0.62 }, [[-15, -52, 0.6]]);
    for (const [x, z, r, tip] of [[-29.8, 11.6, 0.3, 0], [-26.8, 9.4, 2.2, 1.3], [-18.4, 9.9, 4.0, 0], [49.5, 14.2, 1.1, 0], [53, 18.6, 3.6, 1.45], [60.5, 10.6, 0.2, 0]] as [number, number, number, number][]) this.shoppingCart(x, z, r, tip);

    // street lamps (Poly Haven model), falling back to simple poles
    const lamps: [number, number, number][] = [];
    for (let x = -90; x <= 90; x += 24) {
      if (Math.abs(x) < 8) continue;
      for (const side of [-1, 1]) lamps.push([x, side * 6.4, side > 0 ? Math.PI : 0]);
    }
    if (!this.instances('street_lamp_01', { height: 4.3 }, lamps, [0.3, 4.3, 0.3])) {
      const pole = S('rusty_metal_02', 0x7a8084, 0x3a3d40);
      for (const [x, z] of lamps) {
        const g = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 4.3, 10), pole);
        g.position.set(x, 2.15, z); g.castShadow = true; this.group.add(g);
        this.col.addCentered(x, 0, z, 0.25, 4.3, 0.25, false);
      }
    }

    // wooden utility poles with sagging power lines along the north side of the main road
    const poleM = S('pine_bark', 0x9a8a78, 0x4a3a2c);
    const armM = S('weathered_planks', 0xa09080, 0x5a4a38);
    const ins = mat(0x4a5a48, { roughness: 0.35 });
    const wireM = mat(0x161616, { roughness: 0.6 });
    const poles: [number, number][] = [];
    for (let x = -96; x <= 96; x += 32) if (Math.abs(x) > 10) poles.push([x + 4, -9.2]);
    for (let z = -88; z <= 88; z += 32) if (Math.abs(z) > 12) poles.push([9.2, z + 4]);
    const H = 8.2;
    const tops: THREE.Vector3[][] = [];
    for (const [x, z] of poles) {
      const tilt = (this.rng() - 0.5) * 0.06;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, H, 10), poleM);
      p.position.set(x, H / 2, z); p.rotation.z = tilt; p.castShadow = true; this.group.add(p);
      const alongX = Math.abs(z) > 8.9 && Math.abs(z) < 9.5;
      const arm = this.box(alongX ? 0.12 : 2.2, 0.12, alongX ? 2.2 : 0.12, armM, x, H - 0.75, z);
      arm.castShadow = true;
      const ends: THREE.Vector3[] = [];
      for (const k of [-0.95, 0, 0.95]) {
        const ix = alongX ? x : x + k, iz = alongX ? z + k : z;
        this.box(0.08, 0.16, 0.08, ins, ix, H - 0.63, iz, false);
        ends.push(new THREE.Vector3(ix, H - 0.47, iz));
      }
      tops.push(ends);
      this.box(0.4, 0.55, 0.4, mat(0x6b7075, { metalness: 0.6, roughness: 0.5 }), x + (alongX ? 0.28 : 0), H - 2.2, z + (alongX ? 0 : 0.28), false); // transformer
      this.col.addCentered(x, 0, z, 0.32, H, 0.32, false);
    }
    const wire = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
      const pts: THREE.Vector3[] = [];
      for (let t = 0; t <= 1.0001; t += 1 / 16) pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0)));
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.012, 4), wireM);
      this.group.add(m);
    };
    const linked = (i: number, j: number) => Math.hypot(poles[i][0] - poles[j][0], poles[i][1] - poles[j][1]) < 34;
    for (let i = 0; i + 1 < poles.length; i++) if (linked(i, i + 1)) for (let k = 0; k < 3; k++) wire(tops[i][k], tops[i + 1][k], 0.55 + this.rng() * 0.35);

    // road signs
    const signs: [number, number, number, string][] = [[-6.8, -7.2, Math.PI / 4, 'stop'], [6.8, 7.2, -Math.PI * 0.75, 'stop'], [-40, -7.1, 0, 'MAPLE ST'], [9, -40, Math.PI / 2, 'CLINIC RD'], [70, 7.2, Math.PI, '35'], [-70, -7.2, 0, '35'], [7.2, 70, -Math.PI / 2, 'ROAD CLOSED']];
    for (const [x, z, r, t] of signs) this.roadSign(x, z, r, t);

    // rubble and broken masonry around the worst-hit buildings
    const rubbleM = S('cracked_concrete', 0xa49e94, 0x6a6660);
    const brickM = S('red_brick_03', 0xc8b0a0, 0x7a4a3a);
    const chunk = new THREE.DodecahedronGeometry(0.22, 0);
    const brick = new THREE.BoxGeometry(0.22, 0.07, 0.1);
    const piles: [number, number, number][] = [[-37.5, -14.5, 1.4], [-22.6, -26, 1.1], [31, -24.6, 1.2], [46.4, -24.8, 0.9], [-24.5, -48.6, 1.3], [-62, 17, 1], [44, 38.8, 0.8], [22.5, 30.8, 0.9], [-4, 18, 0.7], [3.5, -36, 0.8]];
    const cm: THREE.Matrix4[] = [], bm: THREE.Matrix4[] = [];
    for (const [px, pz, s] of piles) {
      for (let i = 0; i < 26 * s; i++) {
        const a = this.rng() * 6.28, d = Math.sqrt(this.rng()) * 1.3 * s;
        const h = Math.max(0, (1 - d / (1.3 * s)) * 0.35 * s);
        o.position.set(px + Math.cos(a) * d, h * this.rng(), pz + Math.sin(a) * d);
        o.rotation.set(this.rng() * 6, this.rng() * 6, this.rng() * 6);
        const sc = 0.4 + this.rng() * 1.1;
        o.scale.set(sc * (0.8 + this.rng() * 0.6), sc * 0.6, sc);
        o.updateMatrix();
        (this.rng() < 0.35 ? bm : cm).push(o.matrix.clone());
      }
    }
    for (const [geo, m, list] of [[chunk, rubbleM, cm], [brick, brickM, bm]] as [THREE.BufferGeometry, THREE.Material, THREE.Matrix4[]][]) {
      const im = new THREE.InstancedMesh(geo, m, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  /** Wire shopping cart: basket of thin chrome bars on a wheeled frame. tip > 0 lays it on its side. */
  private shoppingCart(x: number, z: number, r: number, tip: number) {
    const parts: THREE.BufferGeometry[] = [];
    const bar = (w: number, h: number, d: number, px: number, py: number, pz: number, rx = 0) => {
      const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(px, py, pz); parts.push(g);
    };
    const L = 0.9, W = 0.55, B = 0.42, T = 0.95;
    for (let i = 0; i <= 8; i++) { const zz = -L / 2 + (L * i) / 8; bar(0.012, T - B, 0.012, -W / 2, (T + B) / 2, zz); bar(0.012, T - B, 0.012, W / 2, (T + B) / 2, zz); }
    for (let i = 0; i <= 5; i++) { const xx = -W / 2 + (W * i) / 5; bar(0.012, T - B, 0.012, xx, (T + B) / 2, L / 2); bar(0.012, T - B, 0.012, xx, (T + B) / 2, -L / 2); bar(0.012, 0.012, L, xx, B, 0); }
    for (const y of [B, (B + T) / 2, T]) { bar(W, 0.015, 0.015, 0, y, L / 2); bar(W, 0.015, 0.015, 0, y, -L / 2); bar(0.015, 0.015, L, -W / 2, y, 0); bar(0.015, 0.015, L, W / 2, y, 0); }
    bar(W + 0.06, 0.03, 0.03, 0, T + 0.12, -L / 2 - 0.12); // handle
    for (const sx of [-1, 1]) { bar(0.02, 0.2, 0.02, sx * (W / 2 + 0.02), T + 0.02, -L / 2 - 0.06, 0.6); bar(0.025, B - 0.1, 0.025, sx * W * 0.42, (B + 0.1) / 2, L * 0.42); bar(0.025, B - 0.1, 0.025, sx * W * 0.42, (B + 0.1) / 2, -L * 0.42); }
    bar(W * 0.84, 0.02, 0.02, 0, 0.1, L * 0.42); bar(W * 0.84, 0.02, 0.02, 0, 0.1, -L * 0.42); bar(0.02, 0.02, L * 0.84, 0, 0.12, 0);
    const frame = new THREE.Mesh(mergeGeometries(parts)!, mat(0xb8bec4, { metalness: 0.9, roughness: 0.38 }));
    const wheelM = mat(0x1c1c1c, { roughness: 0.8 });
    const g = new THREE.Group();
    g.add(frame);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12), wheelM);
      w.rotation.z = Math.PI / 2; w.position.set(sx * W * 0.42, 0.05, sz * L * 0.42); g.add(w);
    }
    g.traverse((m) => { m.castShadow = true; });
    g.position.set(x, 0, z); g.rotation.y = r;
    if (tip) { g.rotation.z = tip; g.position.y = 0.29; }
    this.group.add(g);
    this.col.addCentered(x, 0, z, 0.8, 1, 0.8, false);
  }

  /** Metal sign on a post: a stop sign, a speed limit number, or white-on-green street/road text. */
  private roadSign(x: number, z: number, r: number, text: string) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const stop = text === 'stop', limit = /^\d+$/.test(text), closed = text === 'ROAD CLOSED';
    let w = 0.75, h = 0.75;
    if (stop) {
      g.fillStyle = '#b3261e'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(128 + Math.cos(a) * 124, 128 + Math.sin(a) * 124); }
      g.fill(); g.strokeStyle = '#eee'; g.lineWidth = 8; g.stroke();
      g.fillStyle = '#f4f4f4'; g.font = 'bold 72px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 128, 132);
    } else if (limit) {
      h = 0.9; w = 0.65;
      g.fillStyle = '#ecebe4'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(10, 10, 236, 236);
      g.fillStyle = '#111'; g.textAlign = 'center'; g.font = 'bold 30px Arial'; g.fillText('SPEED', 128, 58); g.fillText('LIMIT', 128, 92); g.font = 'bold 110px Arial'; g.fillText(text, 128, 210);
    } else {
      w = closed ? 1.2 : 1.1; h = closed ? 0.4 : 0.26;
      g.fillStyle = closed ? '#e08a1e' : '#1d6a3a'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = closed ? '#111' : '#eee'; g.lineWidth = 10; g.strokeRect(8, 8, 240, 240);
      g.fillStyle = closed ? '#111' : '#f4f4f4'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 44px Arial'; g.fillText(text, 128, 132);
    }
    // grime
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(60,45,30,${this.rng() * 0.12})`; g.fillRect(this.rng() * 256, this.rng() * 256, 2 + this.rng() * 12, 2 + this.rng() * 8); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const grp = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 8), mat(0x8a9096, { metalness: 0.8, roughness: 0.45 }));
    post.position.y = 1.2; grp.add(post);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: stop, alphaTest: stop ? 0.5 : 0, roughness: 0.55, metalness: 0.3 }));
    face.position.set(0, 2.4 - h / 2, 0.035);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(0x7a8086, { metalness: 0.7, roughness: 0.5 }));
    back.position.set(0, 2.4 - h / 2, 0.03); back.rotation.y = Math.PI;
    if (stop) back.visible = false;
    grp.add(face, back);
    grp.traverse((m) => { m.castShadow = true; });
    grp.position.set(x, 0, z); grp.rotation.set(0, r, (this.rng() - 0.5) * 0.08);
    this.group.add(grp);
    this.col.addCentered(x, 0, z, 0.12, 2.4, 0.12, false);
  }

  private buildBorder() {
    // invisible walls + a dense tree line + a chain-link fence at the edge of the map
    const e = HALF;
    this.col.add(-e - 2, 0, -e - 2, e + 2, 6, -e);
    this.col.add(-e - 2, 0, e, e + 2, 6, e + 2);
    this.col.add(-e - 2, 0, -e, -e, 6, e);
    this.col.add(e, 0, -e, e + 2, 6, e);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.strokeStyle = '#ffffff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8a9096, map: tex, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.5 });
    fenceMat.userData.noMerge = true;
    const postM = this.shared.metal;
    const sides: [number, number, number, number][] = [[-e, -e, e, -e], [-e, e, e, e], [-e, -e, -e, e], [e, -e, e, e]];
    for (const [x1, z1, x2, z2] of sides) {
      const horizontal = z1 === z2;
      const len = horizontal ? x2 - x1 : z2 - z1;
      const geo = new THREE.PlaneGeometry(len, 2.4);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 0.12, (uv.getY(i) * 2.4) / 0.12);
      const panel = new THREE.Mesh(geo, fenceMat);
      panel.position.set((x1 + x2) / 2, 1.2, (z1 + z2) / 2);
      if (!horizontal) panel.rotation.y = Math.PI / 2;
      this.group.add(panel);
      for (let t = 0; t <= len; t += 4) {
        this.box(0.08, 2.6, 0.08, postM, horizontal ? x1 + t : x1, 0, horizontal ? z1 : z1 + t, false);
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
    if (this.fire) {
      const t = performance.now() / 1000;
      this.fire.light.intensity = 5 + Math.sin(t * 13) * 0.8 + Math.sin(t * 29) * 0.6;
      this.fire.flames.forEach((f, i) => { f.scale.set(1, 0.85 + Math.sin(t * (9 + i * 4) + i) * 0.2, 1); });
    }
    // furniture far away is hidden in the haze anyway: skip drawing it
    this.cullT -= dt;
    if (this.cullT <= 0) {
      this.cullT = 0.25;
      for (const c of this.containers) {
        const d = Math.hypot(c.pos.x - playerPos.x, c.pos.z - playerPos.z);
        c.mesh.visible = c.kind === 'car_trunk' || d < (c.indoor ? 38 : 75);
      }
    }
  }
  private cullT = 0;
}

// ---------- container meshes ----------
function buildContainerMesh(kind: ContainerKind): { group: THREE.Group; mats: THREE.MeshStandardMaterial[]; size: [number, number, number] } {
  const g = new THREE.Group();
  const mats: THREE.MeshStandardMaterial[] = [];
  // every container gets its own material copies so it can glow when targeted
  const T = (id: string, tint: number, fallback: number) => { const m = Assets.surface(id, tint, fallback).clone(); mats.push(m); return m; };
  const M = (c: number, extra: THREE.MeshStandardMaterialParameters = {}) => { const m = mat(c, extra); mats.push(m); return m; };
  const add = (sx: number, sy: number, sz: number, m: THREE.MeshStandardMaterial, x: number, y: number, z: number) => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    if (m.userData.tile) worldUVBox(geo, sx, sy, sz, Math.min(m.userData.tile, 1.5));
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y + sy / 2, z);
    g.add(mesh);
  };
  /** Real model squeezed to exactly fit w×h×d (returns false if not downloaded). */
  const model = (id: string, w: number, h: number, d: number, x = 0, y = 0, z = 0, rot = 0): boolean => {
    const m = Assets.model(id);
    if (!m) return false;
    const holder = new THREE.Group();
    holder.add(m);
    m.rotation.y = rot;
    const box = new THREE.Box3().setFromObject(holder);
    const s = box.getSize(new THREE.Vector3());
    holder.scale.set(w / s.x, h / s.y, d / s.z);
    const c = box.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -box.min.y, -c.z);
    holder.position.set(x, y, z);
    holder.traverse((o) => {
      const me = o as THREE.Mesh;
      if (me.isMesh) { me.material = (me.material as THREE.MeshStandardMaterial).clone(); mats.push(me.material as THREE.MeshStandardMaterial); }
    });
    g.add(holder);
    return true;
  };
  const prop = (id: string, size: number, x: number, y: number, z: number, rot = 0) => {
    const f = Assets.fitted(id, { size });
    if (!f) return;
    f.position.set(x, y, z);
    f.rotation.y = rot;
    g.add(f);
  };
  let size: [number, number, number];
  switch (kind) {
    case 'kitchen_cabinet': {
      size = [1.6, 0.95, 0.6];
      const wood = T('weathered_planks', 0xd8cdb8, 0x7a5a3c), top = T('concrete_floor_worn_001', 0xb8b4ac, 0x9a9a94);
      const door = T('weathered_planks', 0xb8a890, 0x6a4c32);
      add(1.6, 0.9, 0.6, wood, 0, 0, 0); add(1.64, 0.05, 0.64, top, 0, 0.9, 0);
      add(0.74, 0.74, 0.02, door, -0.4, 0.08, 0.31); add(0.74, 0.74, 0.02, door, 0.4, 0.08, 0.31);
      add(0.12, 0.02, 0.03, M(0x888888, { metalness: 0.8, roughness: 0.3 }), -0.1, 0.72, 0.33);
      add(0.12, 0.02, 0.03, M(0x888888, { metalness: 0.8, roughness: 0.3 }), 0.1, 0.72, 0.33);
      prop('russian_food_cans_01', 0.28, 0.45, 0.95, 0);
      break;
    }
    case 'fridge': {
      size = [0.8, 1.8, 0.7];
      const w = T('rusty_metal_02', 0xf2efe6, 0xd9d6cc);
      add(0.8, 1.8, 0.7, w, 0, 0, 0);
      add(0.03, 0.45, 0.04, M(0x8a8a8a, { metalness: 0.8, roughness: 0.3 }), 0.32, 1.05, 0.37);
      add(0.03, 0.3, 0.04, M(0x8a8a8a, { metalness: 0.8, roughness: 0.3 }), 0.32, 0.55, 0.37);
      add(0.78, 0.015, 0.02, M(0x333333), 0, 1.2, 0.36);
      break;
    }
    case 'wardrobe':
      size = [1.2, 2.0, 0.6];
      if (!model('painted_wooden_cabinet', 1.2, 2.0, 0.6)) add(1.2, 2.0, 0.6, T('weathered_planks', 0x8a7060, 0x4e3626), 0, 0, 0);
      break;
    case 'desk':
      size = [1.4, 0.78, 0.7];
      if (!model('metal_office_desk', 1.4, 0.78, 0.7)) add(1.4, 0.78, 0.7, T('weathered_planks', 0xc0a888, 0x80603f), 0, 0, 0);
      add(0.32, 0.22, 0.26, cardboardMaterial(), -0.35, 0.78, -0.05);
      break;
    case 'medicine_cabinet': {
      size = [0.8, 1.4, 0.45];
      add(0.8, 1.4, 0.45, T('rusty_metal_02', 0xf4f2ec, 0xe6e6e0), 0, 0, 0);
      add(0.3, 0.07, 0.02, M(0xb0302a), 0, 1.06, 0.23); add(0.07, 0.3, 0.02, M(0xb0302a), 0, 0.945, 0.23);
      prop('medical_box', 0.42, 0, 1.4, 0);
      break;
    }
    case 'medical_shelf':
      size = [1.8, 1.9, 0.5];
      if (!model('steel_frame_shelves_01', 1.8, 1.9, 0.5)) add(1.8, 1.9, 0.5, T('rusty_metal_02', 0xd0d4d8, 0xc8cdd0), 0, 0, 0);
      prop('medical_box', 0.45, -0.45, 0.02, 0, 0.2);
      prop('medical_box', 0.45, 0.35, 1.9, 0, -0.3);
      add(0.42, 0.32, 0.36, cardboardMaterial(), 0.45, 0.02, 0);
      break;
    case 'locker': {
      size = [0.6, 1.9, 0.5];
      const m = T('rusty_metal_02', 0x8a9cae, 0x4a5a6a);
      add(0.6, 1.9, 0.5, m, 0, 0, 0);
      for (let i = 0; i < 4; i++) add(0.36, 0.025, 0.02, M(0x1e252c), 0, 1.45 + i * 0.07, 0.26);
      add(0.03, 0.12, 0.03, M(0x999999, { metalness: 0.8, roughness: 0.3 }), 0.22, 1.0, 0.27);
      break;
    }
    case 'gun_locker': {
      size = [1.0, 1.9, 0.55];
      add(1.0, 1.9, 0.55, T('rusty_metal_02', 0x6e7e5e, 0x2f3d2c), 0, 0, 0);
      add(1.0, 0.08, 0.57, M(0xc9a227, { roughness: 0.6 }), 0, 1.62, 0);
      add(0.02, 1.7, 0.02, M(0x1a1a1a), 0, 0.1, 0.285);
      add(0.12, 0.12, 0.05, M(0x999999, { metalness: 0.8, roughness: 0.3 }), 0.3, 1.0, 0.29);
      prop('ammo_box', 0.38, 0, 1.9, 0, 0.3);
      break;
    }
    case 'toolbox': {
      size = [1.6, 1.1, 0.7];
      const w = T('wooden_rough_planks', 0xc0a888, 0x6b5136);
      add(1.6, 0.08, 0.7, w, 0, 0.82, 0);
      for (const [lx, lz] of [[-0.74, -0.3], [0.74, -0.3], [-0.74, 0.3], [0.74, 0.3]]) add(0.08, 0.82, 0.08, w, lx, 0, lz);
      add(1.5, 0.04, 0.6, w, 0, 0.2, 0);
      if (!Assets.models.metal_toolbox) add(0.6, 0.22, 0.3, M(0xb3322a, { metalness: 0.3 }), 0.2, 0.9, 0);
      else prop('metal_toolbox', 0.6, 0.2, 0.9, 0, 0.2);
      add(0.32, 0.4, 0.16, M(0x8a1c14, { roughness: 0.5, metalness: 0.4 }), -0.45, 0.24, 0);
      break;
    }
    case 'metal_shelf':
      size = [2.2, 2.0, 0.6];
      if (!model('steel_frame_shelves_01', 2.2, 2.0, 0.6)) add(2.2, 2.0, 0.6, T('rusty_metal_02', 0xb0b4b8, 0x6e7378), 0, 0, 0);
      add(0.5, 0.38, 0.42, cardboardMaterial(), -0.6, 0.02, 0);
      add(0.45, 0.34, 0.4, cardboardMaterial(), 0.15, 0.02, 0);
      add(0.55, 0.4, 0.45, cardboardMaterial(), 0.5, 2.0, 0);
      add(0.32, 0.42, 0.16, M(0x8a1c14, { roughness: 0.5, metalness: 0.4 }), 0.75, 0.02, 0);
      break;
    case 'crate':
      size = [1.0, 0.9, 1.0];
      if (!model('wooden_crate_01', 1.0, 0.9, 1.0)) add(1.0, 0.9, 1.0, T('wooden_rough_planks', 0xc8b090, 0x8a6a42), 0, 0, 0);
      break;
    case 'counter': {
      size = [2.2, 1.0, 0.7];
      add(2.2, 0.95, 0.7, T('weathered_planks', 0xa89480, 0x5a4a3e), 0, 0, 0);
      add(2.24, 0.05, 0.74, T('concrete_floor_worn_001', 0xa8a8a4, 0x8c8c88), 0, 0.95, 0);
      add(0.4, 0.22, 0.35, M(0x2a2a2a, { roughness: 0.5 }), 0.6, 1.0, 0);
      add(0.3, 0.12, 0.02, M(0x223322, { emissive: 0x0a140a }), 0.6, 1.14, -0.18);
      prop('russian_food_cans_01', 0.3, -0.5, 1.0, 0, 0.8);
      break;
    }
    case 'dumpster': {
      size = [2.0, 1.3, 1.2];
      const m = T('rusty_metal_02', 0x5e7e62, 0x2e5a3a);
      add(2.0, 1.15, 1.2, m, 0, 0.05, 0);
      add(2.04, 0.08, 1.24, T('rusty_metal_02', 0x40584a, 0x223f2a), 0, 1.2, 0);
      for (const lx of [-0.8, 0.8]) for (const lz of [-0.45, 0.45]) add(0.12, 0.08, 0.12, M(0x111111), lx, 0, lz);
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
    name: 'Hollow Creek Airfield Hangar', kind: 'airfield', x: 126, z: -24, w: 22, d: 16, h: 7.5, sign: 'HOLLOW CREEK AIRFIELD', signColor: '#cfe3ff',
    doors: [{ side: 'e', at: 0, width: 7 }, { side: 'w', at: -4, width: 1.8 }],
    wall: 0x8a9096, roof: 0x5a6066, floor: 0x77716a,
    containers: [['toolbox', -9, -6.4, 0], ['metal_shelf', -4, -6.6, 0], ['metal_shelf', 2, -6.6, 0], ['locker', -10.3, 3, Math.PI / 2],
      ['crate', 6, 5.5, 0.2], ['crate', 7.6, 5.2, 0.1], ['toolbox', 0, 6.6, Math.PI], ['gun_locker', -10.3, 6, Math.PI / 2]],
  },
  {
    name: 'Airfield Office', kind: 'airfield', x: 121, z: 8, w: 9, d: 7, h: 3.4,
    doors: [{ side: 'e', at: 0, width: 1.6 }],
    wall: 0xb0aaa0, roof: 0x4a4f52, floor: 0x6b6460,
    containers: [['desk', -2.5, -2.4, 0], ['locker', 3.6, -2.3, 0], ['medicine_cabinet', -4.2, 1.5, Math.PI / 2], ['desk', 1, 2.4, Math.PI]],
  },
  {
    name: 'Miller Farmhouse', kind: 'residential', x: -132, z: 90, w: 11, d: 9, h: 3.2, pitched: true,
    doors: [{ side: 's', at: 2, width: 1.6 }],
    wall: 0xb8a890, roof: 0x6a3a2a, floor: 0x6b5139,
    containers: [['kitchen_cabinet', -3, -3.9, 0], ['fridge', -4.7, -3.9, 0], ['wardrobe', 4, 3.9, Math.PI], ['desk', 4.6, -1.5, -Math.PI / 2]],
  },
  {
    name: 'Miller Barn', kind: 'farm', x: -108, z: 118, w: 16, d: 12, h: 6, pitched: true,
    doors: [{ side: 'n', at: 0, width: 4 }],
    wall: 0x8a3a2a, roof: 0x4a3a32, floor: 0x6a5a48,
    containers: [['toolbox', -6.6, -4.9, 0], ['crate', 6, 4.5, 0.3], ['metal_shelf', -2, 5.3, Math.PI], ['crate', 4.6, 4.8, 0]],
  },
  {
    name: 'The Bunker', kind: 'bunker', x: -84, z: -26, w: 10, d: 7, h: 2.9,
    doors: [{ side: 's', at: 0, width: 1.6 }],
    wall: 0x9a9a94, roof: 0x55524c, floor: 0x6a6862,
    containers: [['metal_shelf', -2.4, -2.95, 0], ['locker', 4.35, -2.2, -Math.PI / 2], ['crate', 3.9, 2.6, 0]],
  },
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
