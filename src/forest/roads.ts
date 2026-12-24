/**
 * The roads of Timber Camp. A highway runs north to south down the east side. The camp street leaves it and runs
 * west past the stalls, with a lorry court to the south for the warehouse docks. Vehicles come from the north and
 * go home to the south. People walk along the market pavement and the highway's footpath, and right out of sight.
 */
import * as THREE from 'three';
import { rbox, rand } from '../game/util';
import { thing } from '../game/kit';
import { paver, rect, curve, arrowX, arrowZ, Route } from '../game/roads';
import { V, signBoard, wood } from './models';

/** the highway, and its lanes south (the camp's side) and north */
const HIGH = [68.8, 75.6], SOUTH = 70.5, NORTH = 73.9;
/** the camp street, and its lanes in and out */
const STREET = [10.7, 16], IN = 12, OUT = 14.65;
/** the lorry court: down one side, back up the other */
const COURT = [48, 64.6], DOWN = 54.5, UP = 60.5;
/** the highway's footpath */
const PATH = [65.8, HIGH[0]];
export const CROSSING = V((PATH[0] + PATH[1]) / 2, (STREET[0] + STREET[1]) / 2);
const TOP = -72, BOTTOM = 94;

export function buildRoads(s: THREE.Scene) {
  const P = paver(s), [h0, h1] = HIGH, [z0, z1] = STREET;
  P.slabs([
    rect(3.2, PATH[1], 6.9, z0), // the market pavement
    rect(PATH[0], PATH[1], -94, 6.9), rect(PATH[0], PATH[1], z1, 94), // the footpath by the highway
  ]);
  P.tar([
    rect(h0, h1, -94, 94), rect(14.6, h0, z0, z1), rect(COURT[0], COURT[1], z1, 41),
    curve(h0, z0, -1, -1, 1.8), curve(h0, z1, -1, 1, 1.8), curve(COURT[0], z1, -1, 1, 1.8),
  ]);
  const paint: THREE.BufferGeometry[] = [], mid = (h0 + h1) / 2, mz = (z0 + z1) / 2;
  for (let z = -92; z < 92; z += 3.6) paint.push(rect(mid - 0.07, mid + 0.07, z, z + 1.8));
  for (const [a, b] of [[-94, z0 - 1.8], [z1 + 1.8, 94]]) paint.push(rect(h0 + 0.2, h0 + 0.32, a, b));
  paint.push(rect(h1 - 0.32, h1 - 0.2, -94, 94));
  for (let x = 31; x < 63; x += 3.6) paint.push(rect(x, x + 1.8, mz - 0.06, mz + 0.06));
  // the crossing over the camp street
  for (let x = PATH[0] + 0.15; x < PATH[1] - 0.3; x += 0.72) paint.push(rect(x, x + 0.4, z0 + 0.15, z1 - 0.15));
  paint.push(rect(PATH[0] - 0.9, PATH[0] - 0.7, mz + 0.1, z1 - 0.3));
  paint.push(...arrowX(46, IN + 0.25, -1), ...arrowX(47, OUT - 0.1, 1), ...arrowZ(DOWN, 19, 1), ...arrowZ(UP + 1.2, 21, -1));
  for (let z = 19; z < 40; z += 2.6) paint.push(rect(COURT[1] - 2.9, COURT[1] - 2.78, z, z + 1.2));
  P.paint(paint);
  P.kerbs([
    [14.6, z0, h0 - 1.8, z0], [h0, -94, h0, z0 - 1.8], [h0, z1 + 1.8, h0, 94], [h1, -94, h1, 94], [COURT[1], z1, COURT[1], 41], [COURT[1], z1, h0 - 1.8, z1],
  ]);
  for (const z of [-58, -40, -22, -4, 26, 44, 62]) {
    const l = thing('street_lamp_01', PATH[0] - 0.35, 0, z);
    if (l) s.add(l);
  }
  const post = new THREE.Mesh(rbox(0.12, 1.9, 0.12, 0.02), wood()), b = signBoard('TIMBER CAMP', 2.1, 0.46);
  post.position.set(63.6, 0.95, 6);
  post.castShadow = true;
  b.position.set(63.6, 1.75, 6.1);
  s.add(post, b);
}

/** the paving in front of the warehouse docks, laid when the timber works are built */
export function buildDockYard(s: THREE.Scene, docks: number[]) {
  const P = paver(s);
  P.tar([rect(40.2, COURT[0], 19, 41)]);
  const lines = docks.flatMap((z) => [z - 2, z + 2]);
  P.paint([...new Set(lines)].map((z) => rect(40.8, 51.5, z - 0.05, z + 0.05)));
}

/** a stretch of a vehicle's way */
export interface Leg { route: Route; rev: boolean }

/** to a warehouse dock: down the court, round to face out, then back up to the door */
export const wayToDock = (x: number, z: number): Leg[] => [
  { route: new Route([V(SOUTH, TOP), V(SOUTH, IN), V(DOWN, IN), V(DOWN, z - 2.6), V(DOWN + 1.4, z), V(58, z)], 4), rev: false },
  { route: new Route([V(58, z), V(x, z)]), rev: true },
];
/** to the bay by the stalls: into the court nose first, then back along the street */
export const wayToBay = (x: number): Leg[] => [
  { route: new Route([V(SOUTH, TOP), V(SOUTH, IN), V(DOWN, IN), V(DOWN, 24)], 4), rev: false },
  { route: new Route([V(DOWN, 24), V(DOWN, OUT), V(36, OUT), V(30, IN), V(x, IN)], 4), rev: true },
];
export const wayFromDock = (from: THREE.Vector3): Leg[] => [
  { route: new Route([from.clone().setY(0), V(UP, from.z), V(UP, OUT), V(SOUTH, OUT), V(SOUTH, BOTTOM)], 3.5), rev: false },
];
export const wayFromBay = (from: THREE.Vector3): Leg[] => [
  { route: new Route([from.clone().setY(0), V(from.x + 5, IN), V(from.x + 11, OUT), V(SOUTH, OUT), V(SOUTH, BOTTOM)], 3.5), rev: false },
];
export const busIn = (x: number) => new Route([V(SOUTH, TOP), V(SOUTH, IN), V(x, IN)], 4);
export const busOut = (x: number) => new Route([V(x, IN), V(x - 4, IN), V(x - 6, (IN + OUT) / 2), V(x - 4, OUT), V(SOUTH, OUT), V(SOUTH, BOTTOM)], 3.5);
/** northbound traffic, just passing */
export const wayPast = () => new Route([V(NORTH, BOTTOM), V(NORTH, -92)]);

/* ------------------------------------------------------------------ people on foot */

/** in from out of sight to the market; `close` starts just down the pavement, for the first few of the day */
export function walkIn(close: boolean): THREE.Vector3[] {
  const j = rand(-0.4, 0.4), x = 66.6 + j, z = 9.3 + j * 0.6;
  if (close) return [V(36, z), V(34.5, z)];
  return Math.random() < 0.5 ? [V(x, -80), V(x, z), V(50, z)] : [V(x, 90), V(x, 16.9), V(x, 9.8), V(50, z)];
}
export function walkOut(stallX: number): THREE.Vector3[] {
  const j = rand(-0.4, 0.4), x = 67.9 + j, z = 10.1 + j * 0.5, out = [V(stallX + 1.45, z), V(x, z)];
  return Math.random() < 0.5 ? [...out, V(x, -80)] : [...out, V(x, 16.9), V(x, 90)];
}
/** standing at the kerb with the street ahead */
export const atKerb = (p: THREE.Vector3, to: THREE.Vector3) => p.x > PATH[0] - 0.6 && ((p.z < 10.8 && p.z > 8.6 && to.z > 15) || (p.z > 16.1 && p.z < 17.5 && to.z < 11));
export const inStreet = (p: THREE.Vector3) => p.x > PATH[0] - 1 && p.z > STREET[0] && p.z < STREET[1];
