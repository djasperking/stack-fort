import * as THREE from 'three';
import { rbox, mat } from './util';
import { brickMaterial, stoneMaterial, surface } from './surfaces';

export type FishKind = 'roach' | 'trout' | 'salmon' | 'pike' | 'sturgeon' | 'smoked' | 'shark' | 'tins' | 'fillet' | 'caviar';
export type Kind = FishKind | 'brick' | 'fire' | 'coin' | 'stone' | 'iron' | 'log' | 'plank' | 'crate';

const coinGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.07, 18);
const MATS: Record<Exclude<Kind, FishKind>, THREE.Material> = {
  brick: brickMaterial(),
  // a fire brick: the same clay, glowing hot
  fire: brickMaterial(0xffc08a, 0xff4a00, 0.55),
  coin: mat(0xffc83a, 0.28, 0.65, 0x6a4200, 0.35),
  stone: stoneMaterial(),
  iron: mat(0x6a4a3e, 0.45, 0.7),
  log: surface(new THREE.MeshStandardMaterial({ color: 0xd8bfa0, roughness: 0.95 }), 'bark'),
  plank: surface(new THREE.MeshStandardMaterial({ color: 0xf0d6b0, roughness: 0.8 }), 'plank'),
  crate: mat(0xb07a45, 0.85),
};
// sawn ends of a log: pale wood
const endGrain = new THREE.MeshStandardMaterial({ color: 0xd9b27a, roughness: 0.85 });
// logs lie along X so they stack crosswise in the arms and on piles
const logGeo = new THREE.CylinderGeometry(0.15, 0.16, 0.95, 12).rotateZ(Math.PI / 2);
const plankGeo = rbox(1.05, 0.065, 0.24, 0.015);

/** the river game's fish are made in river/models.ts and registered here */
const makers = new Map<Kind, () => THREE.Mesh>();
export function registerItem(k: Kind, make: () => THREE.Mesh) {
  makers.set(k, make);
}

export function itemMesh(kind: Kind) {
  const make = makers.get(kind);
  if (make) return make();
  const k = kind as Exclude<Kind, FishKind>;
  if (k === 'log' || k === 'plank') {
    const m = new THREE.Mesh(k === 'log' ? logGeo : plankGeo, k === 'log' ? [MATS.log, endGrain, endGrain] : MATS.plank);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  const m = new THREE.Mesh(k === 'coin' ? coinGeo : k === 'stone' ? rbox(0.42, 0.32, 0.38, 0.09) : k === 'iron' ? rbox(0.3, 0.24, 0.28, 0.08) : k === 'crate' ? rbox(0.7, 0.5, 0.55, 0.03) : rbox(0.5, 0.24, 0.32, 0.05), MATS[k]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export interface Entry {
  k: Kind;
  m: THREE.Mesh;
  /** still flying in: not yet placed in the stack */
  fly: boolean;
}

/**
 * A stack of items: the player's arms, a pile on a pad, a thrower's ammo.
 * Items belong to the stack as soon as they are reserved, even while still flying in,
 * so two things can never fill the same slot.
 */
export class Stack {
  items: Entry[] = [];
  constructor(
    public parent: THREE.Object3D,
    public cap: number,
    public layout: (i: number, out: THREE.Vector3) => THREE.Vector3,
  ) {}

  get count() {
    return this.items.length;
  }
  get room() {
    return this.cap - this.items.length;
  }
  /** Kind on top (what you would pick up next). */
  get top(): Kind | null {
    return this.items.length ? this.items[this.items.length - 1].k : null;
  }

  private static v = new THREE.Vector3();
  slotWorld(i: number, out: THREE.Vector3) {
    this.parent.updateWorldMatrix(true, false);
    return this.parent.localToWorld(this.layout(i, out));
  }

  /** Put an item straight in (no animation). */
  addNow(k: Kind, m: THREE.Mesh = itemMesh(k)) {
    const e: Entry = { k, m, fly: false };
    this.items.push(e);
    this.place(e);
    return e;
  }

  /** Claim a slot for an item that will fly in; call land() when it arrives. */
  reserve(k: Kind, m: THREE.Mesh) {
    const e: Entry = { k, m, fly: true };
    this.items.push(e);
    return e;
  }

  land(e: Entry) {
    if (!this.items.includes(e)) return false;
    e.fly = false;
    this.place(e);
    return true;
  }

  private place(e: Entry) {
    const i = this.items.indexOf(e);
    this.parent.add(e.m);
    this.layout(i, e.m.position);
    e.m.rotation.set(0, (i * 0.37) % 0.08 - 0.04, 0);
  }

  /** Take the top item if it is already in place. */
  pop(filter?: (k: Kind) => boolean): Entry | null {
    const e = this.items[this.items.length - 1];
    if (!e || e.fly || (filter && !filter(e.k))) return null;
    this.items.pop();
    return e;
  }

  /** Re-place every landed item (after slots shift). */
  relayout() {
    for (let i = 0; i < this.items.length; i++) {
      const e = this.items[i];
      if (!e.fly) this.layout(i, e.m.position);
    }
  }

  clear() {
    for (const e of this.items) e.m.removeFromParent();
    this.items.length = 0;
  }

  static get tmp() {
    return Stack.v;
  }
}

/** 2 x 2 columns of bricks, growing upward (the tall towers on pads). */
export function pileLayout(i: number, out: THREE.Vector3) {
  const c = i % 4, l = Math.floor(i / 4);
  return out.set(((c % 2) - 0.5) * 0.54, 0.19 + l * 0.25, (Math.floor(c / 2) - 0.5) * 0.36);
}

/** 3 x 3 columns of coins. */
export function coinLayout(i: number, out: THREE.Vector3) {
  const c = i % 9, l = Math.floor(i / 9);
  return out.set(((c % 3) - 1) * 0.42, 0.1 + l * 0.075, (Math.floor(c / 3) - 1) * 0.42);
}
