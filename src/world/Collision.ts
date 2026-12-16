import * as THREE from 'three';

/** An axis-aligned solid box in the world (walls, cars, furniture...). */
export interface Box {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  /** Blocks line of sight (walls do, low crates don't). */
  sight: boolean;
  /** Set for player-built structures (so zombies know what they bumped into). */
  owner?: unknown;
}

export interface RayHit { dist: number; point: THREE.Vector3; normal: THREE.Vector3 }

/**
 * Static collision world. Characters are vertical cylinders; the world is
 * boxes. Also answers line-of-sight and bullet ray questions.
 */
export class CollisionWorld {
  boxes: Box[] = [];

  add(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, sight = maxY > 1.4): Box {
    const b: Box = { minX, minY, minZ, maxX, maxY, maxZ, sight };
    this.boxes.push(b);
    return b;
  }

  remove(b: Box) {
    const i = this.boxes.indexOf(b);
    if (i >= 0) this.boxes.splice(i, 1);
  }

  /** Adds a box from a centre + size (optionally rotated by 90° multiples). */
  addCentered(x: number, y: number, z: number, sx: number, sy: number, sz: number, sight?: boolean): Box {
    return this.add(x - sx / 2, y, z - sz / 2, x + sx / 2, y + sy, z + sz / 2, sight);
  }

  /** Push a cylinder (pos = feet) out of every box it overlaps. Boxes low enough to step onto are ignored. */
  resolve(pos: THREE.Vector3, r: number, h: number, step: number): boolean {
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.boxes) {
        if (pos.x + r < b.minX || pos.x - r > b.maxX || pos.z + r < b.minZ || pos.z - r > b.maxZ) continue;
        if (b.maxY <= pos.y + step || b.minY >= pos.y + h) continue;
        const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        let dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const push = r - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          // centre inside the box: push out along the shallowest axis
          const pl = pos.x - b.minX, pr = b.maxX - pos.x, pb = pos.z - b.minZ, pf = b.maxZ - pos.z;
          const m = Math.min(pl, pr, pb, pf);
          if (m === pl) pos.x = b.minX - r; else if (m === pr) pos.x = b.maxX + r;
          else if (m === pb) pos.z = b.minZ - r; else pos.z = b.maxZ + r;
          dx = dz = 0;
        }
      }
    }
    return hit;
  }

  /** Highest surface under the cylinder that the character could be standing on. */
  groundAt(x: number, z: number, r: number, y: number, step: number): number {
    let g = 0;
    for (const b of this.boxes) {
      if (x + r < b.minX || x - r > b.maxX || z + r < b.minZ || z - r > b.maxZ) continue;
      if (b.maxY <= y + step && b.maxY > g) g = b.maxY;
    }
    return g;
  }

  /** 3D ray against boxes (slab test). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
    let best = maxDist;
    let bestBox: Box | null = null;
    let bestAxis = 0;
    const ix = 1 / (dir.x || 1e-9), iy = 1 / (dir.y || 1e-9), iz = 1 / (dir.z || 1e-9);
    for (const b of this.boxes) {
      let t1 = (b.minX - origin.x) * ix, t2 = (b.maxX - origin.x) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2), axis = 0;
      t1 = (b.minY - origin.y) * iy; t2 = (b.maxY - origin.y) * iy;
      let n = Math.min(t1, t2);
      if (n > tmin) { tmin = n; axis = 1; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (b.minZ - origin.z) * iz; t2 = (b.maxZ - origin.z) * iz;
      n = Math.min(t1, t2);
      if (n > tmin) { tmin = n; axis = 2; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax < Math.max(tmin, 0) || tmin > best) continue;
      if (tmin < 0) continue; // ray starts inside this box: ignore
      best = tmin;
      bestBox = b;
      bestAxis = axis;
    }
    // ground plane
    if (dir.y < 0) {
      const tg = -origin.y / dir.y;
      if (tg >= 0 && tg < best) {
        return { dist: tg, point: origin.clone().addScaledVector(dir, tg), normal: new THREE.Vector3(0, 1, 0) };
      }
    }
    if (!bestBox) return null;
    const normal = new THREE.Vector3();
    if (bestAxis === 0) normal.x = -Math.sign(dir.x);
    else if (bestAxis === 1) normal.y = -Math.sign(dir.y);
    else normal.z = -Math.sign(dir.z);
    return { dist: best, point: origin.clone().addScaledVector(dir, best), normal };
  }

  /**
   * Is the straight line between two points clear at a given height?
   * Used for zombie sight (height ~1.5) and walkability (inflate by body radius).
   */
  clear2D(ax: number, az: number, bx: number, bz: number, height: number, inflate = 0, sightOnly = false): boolean {
    const dx = bx - ax, dz = bz - az;
    const ix = 1 / dx, iz = 1 / dz;
    for (const b of this.boxes) {
      if (sightOnly && !b.sight) continue;
      if (b.minY > height || b.maxY < height) continue;
      const minX = b.minX - inflate, maxX = b.maxX + inflate, minZ = b.minZ - inflate, maxZ = b.maxZ + inflate;
      let t1 = (minX - ax) * ix, t2 = (maxX - ax) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      if (!isFinite(ix)) { if (ax < minX || ax > maxX) continue; tmin = -Infinity; tmax = Infinity; }
      if (isFinite(iz)) {
        t1 = (minZ - az) * iz; t2 = (maxZ - az) * iz;
        tmin = Math.max(tmin, Math.min(t1, t2));
        tmax = Math.min(tmax, Math.max(t1, t2));
      } else if (az < minZ || az > maxZ) continue;
      if (tmax >= tmin && tmax > 0.0001 && tmin < 0.9999) return false;
    }
    return true;
  }
}
