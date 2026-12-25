/** The log wall round Lantern Ford, as the stretches it is damaged and mended in. Nothing here draws anything. */
import { GATE_X, HALF_X, HALF_Z, RIVER, riverX } from './plan';

/** the wall stands a little way outside the last squares */
export const WALL_X = HALF_X + 1.6, WALL_Z = HALF_Z + 1.6;

export interface Piece {
  /** the middle of it, and which way is out */
  x: number;
  z: number;
  nx: number;
  nz: number;
  long: number;
  /** 0 west, 1 east, 2 north, 3 south */
  side: number;
  /** the gate and the river bars are never attacked */
  safe: boolean;
  hp: number;
}
export const SIDES = ['west', 'east', 'north', 'south'];
/** plain logs, braced logs, logs on a stone footing: how much a stretch can take, and what the work costs */
export const LEVELS = [
  { name: 'Plain logs', max: 100, cost: 0, next: 'Brace the whole wall' },
  { name: 'Braced logs', max: 170, cost: 1200, next: 'Lay a stone footing' },
  { name: 'Logs on a stone footing', max: 270, cost: 3500, next: '' },
];

export const PIECES: Piece[] = [];
for (let side = 0; side < 4; side++) {
  const half = side < 2 ? WALL_Z : WALL_X, n = side < 2 ? 10 : 13, long = (half * 2) / n;
  for (let i = 0; i < n; i++) {
    const a = -half + (i + 0.5) * long, x = side === 0 ? -WALL_X : side === 1 ? WALL_X : a, z = side === 2 ? -WALL_Z : side === 3 ? WALL_Z : a;
    const safe = side > 1 && (Math.abs(x - riverX(z)) < RIVER + long / 2 + 1 || (side === 3 && Math.abs(x - GATE_X) < long / 2 + 3));
    PIECES.push({ x, z, nx: side === 0 ? -1 : side === 1 ? 1 : 0, nz: side === 2 ? -1 : side === 3 ? 1 : 0, long, side, safe, hp: 100 });
  }
}
/** the stretch nearest a spot, or -1 when the spot is well away from the wall */
export function pieceAt(x: number, z: number, far = 4) {
  let best = -1, d = far;
  PIECES.forEach((p, i) => {
    const along = Math.max(0, Math.abs(p.nx ? z - p.z : x - p.x) - p.long / 2), e = Math.max(along, Math.abs(p.nx ? x - p.x : z - p.z));
    if (e < d) {
      d = e;
      best = i;
    }
  });
  return best;
}
