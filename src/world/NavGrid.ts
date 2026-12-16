import type { CollisionWorld } from './Collision';

/**
 * Walkability grid over the map + A* pathfinding, so zombies can find their
 * way around buildings and through doorways instead of walking into walls.
 */
export class NavGrid {
  readonly cell = 0.5;
  readonly n: number;
  readonly origin: number;
  blocked: Uint8Array;
  /** Cells covered by player-built structures: walkable for planning, but costly (zombies would have to break through). */
  soft: Uint8Array;
  private g: Float32Array;
  private came: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;

  constructor(readonly size: number) {
    this.n = Math.round(size / this.cell);
    this.origin = -size / 2;
    const N = this.n * this.n;
    this.blocked = new Uint8Array(N);
    this.soft = new Uint8Array(N);
    this.g = new Float32Array(N);
    this.came = new Int32Array(N);
    this.stamp = new Uint32Array(N);
    this.closed = new Uint32Array(N);
  }

  build(col: CollisionWorld, inflate: number) {
    const { n, cell, origin } = this;
    for (const b of col.boxes) {
      if (b.maxY < 0.5 || b.minY > 1.5) continue; // too low to block or overhead
      const x0 = Math.max(0, Math.floor((b.minX - inflate - origin) / cell));
      const x1 = Math.min(n - 1, Math.floor((b.maxX + inflate - origin) / cell));
      const z0 = Math.max(0, Math.floor((b.minZ - inflate - origin) / cell));
      const z1 = Math.min(n - 1, Math.floor((b.maxZ + inflate - origin) / cell));
      for (let z = z0; z <= z1; z++) {
        const cz = origin + (z + 0.5) * cell;
        if (cz < b.minZ - inflate || cz > b.maxZ + inflate) continue;
        for (let x = x0; x <= x1; x++) {
          const cx = origin + (x + 0.5) * cell;
          if (cx < b.minX - inflate || cx > b.maxX + inflate) continue;
          this.blocked[z * n + x] = 1;
        }
      }
    }
  }

  /** Mark the cells under structures (player walls, doors, barricades). */
  setSoft(boxes: { minX: number; maxX: number; minZ: number; maxZ: number }[], inflate: number) {
    this.soft.fill(0);
    const { n, cell, origin } = this;
    for (const b of boxes) {
      const x0 = Math.max(0, Math.floor((b.minX - inflate - origin) / cell)), x1 = Math.min(n - 1, Math.floor((b.maxX + inflate - origin) / cell));
      const z0 = Math.max(0, Math.floor((b.minZ - inflate - origin) / cell)), z1 = Math.min(n - 1, Math.floor((b.maxZ + inflate - origin) / cell));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.soft[z * n + x] = 1;
    }
  }

  toCell(v: number) { return Math.max(0, Math.min(this.n - 1, Math.floor((v - this.origin) / this.cell))); }
  toWorld(c: number) { return this.origin + (c + 0.5) * this.cell; }
  isFree(x: number, z: number) { return !this.blocked[this.toCell(z) * this.n + this.toCell(x)]; }

  /** Nearest walkable cell index around (cx, cz), searching outward. */
  private nearestFree(cx: number, cz: number): number {
    const n = this.n;
    if (!this.blocked[cz * n + cx]) return cz * n + cx;
    for (let r = 1; r < 8; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= n || z >= n) continue;
        if (!this.blocked[z * n + x]) return z * n + x;
      }
    }
    return -1;
  }

  /** Straight walkable line between two cells (grid sampling). */
  private lineFree(a: number, b: number): boolean {
    const n = this.n;
    const ax = a % n, az = (a / n) | 0, bx = b % n, bz = (b / n) | 0;
    const steps = Math.max(Math.abs(bx - ax), Math.abs(bz - az)) * 2;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = Math.round(ax + (bx - ax) * t), z = Math.round(az + (bz - az) * t);
      if (this.blocked[z * n + x] || this.soft[z * n + x]) return false;
    }
    return true;
  }

  /** A* path from (sx,sz) to (tx,tz). Returns world-space waypoints (excluding start) or null. */
  findPath(sx: number, sz: number, tx: number, tz: number, maxNodes = 7000): { x: number; z: number }[] | null {
    const n = this.n;
    const start = this.nearestFree(this.toCell(sx), this.toCell(sz));
    const goal = this.nearestFree(this.toCell(tx), this.toCell(tz));
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [{ x: tx, z: tz }];
    const gen = ++this.gen;
    const gx = goal % n, gz = (goal / n) | 0;
    const h = (i: number) => {
      const dx = Math.abs((i % n) - gx), dz = Math.abs(((i / n) | 0) - gz);
      return (dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz)) * 1.05;
    };
    // binary heap of [f, idx]
    const heapF: number[] = [];
    const heapI: number[] = [];
    const push = (f: number, i: number) => {
      let k = heapF.length;
      heapF.push(f); heapI.push(i);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapF[p] <= heapF[k]) break;
        [heapF[p], heapF[k]] = [heapF[k], heapF[p]];
        [heapI[p], heapI[k]] = [heapI[k], heapI[p]];
        k = p;
      }
    };
    const pop = (): number => {
      const top = heapI[0];
      const lf = heapF.pop()!, li = heapI.pop()!;
      if (heapF.length) {
        heapF[0] = lf; heapI[0] = li;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heapF.length && heapF[l] < heapF[m]) m = l;
          if (r < heapF.length && heapF[r] < heapF[m]) m = r;
          if (m === k) break;
          [heapF[m], heapF[k]] = [heapF[k], heapF[m]];
          [heapI[m], heapI[k]] = [heapI[k], heapI[m]];
          k = m;
        }
      }
      return top;
    };
    this.stamp[start] = gen;
    this.g[start] = 0;
    this.came[start] = -1;
    push(h(start), start);
    let expanded = 0;
    let found = false;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    while (heapF.length) {
      const cur = pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      if (cur === goal) { found = true; break; }
      if (++expanded > maxNodes) break;
      const cx = cur % n, cz = (cur / n) | 0;
      for (const [dx, dz, cost] of DIRS) {
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= n || z >= n) continue;
        const ni = z * n + x;
        if (this.blocked[ni] || this.closed[ni] === gen) continue;
        if (dx && dz && (this.blocked[cz * n + x] || this.blocked[z * n + cx])) continue; // no corner cutting
        // breaking through a structure is slow: go around unless the detour is long
        const ng = this.g[cur] + cost + (this.soft[ni] ? 14 : 0);
        if (this.stamp[ni] !== gen || ng < this.g[ni]) {
          this.stamp[ni] = gen;
          this.g[ni] = ng;
          this.came[ni] = cur;
          push(ng + h(ni), ni);
        }
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let c = goal; c !== -1; c = this.came[c]) cells.push(c);
    cells.reverse();
    // string-pull: keep only the waypoints needed
    const out: { x: number; z: number }[] = [];
    let anchor = 0;
    for (let i = 2; i < cells.length; i++) {
      if (!this.lineFree(cells[anchor], cells[i])) {
        anchor = i - 1;
        out.push({ x: this.toWorld(cells[anchor] % n), z: this.toWorld((cells[anchor] / n) | 0) });
      }
    }
    out.push({ x: tx, z: tz });
    return out;
  }
}
