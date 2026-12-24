/**
 * The roads of River Landing, and everything that moves along them.
 * A main road runs past the south of the landing. Two side roads join it: one brings vans and lorries in to
 * their yards, the other takes them out again. A paved market street, pavements and a crossing are for people
 * on foot, who walk in from the south lane or the west and leave the same way, right out of sight.
 */
import * as THREE from 'three';
import { rbox, rand } from '../game/util';
import { thing } from '../game/kit';
import { paver, rect, curve, arrowZ, Route } from '../game/roads';
import { V, signBoard, wood } from '../forest/models';

/** the main road's two lanes: west on the landing's side, east on the far side */
const WEST = 32.3, EAST = 35.7;
const MAIN = [30.6, 37.4];
/** the side roads: in on the east, out on the west */
const IN_X = 84, OUT_X = 25;
/** the footpath beside the way out */
const PATH = [18.4, 22.3];
const FAR_EAST = 122, FAR_WEST = -88;

export function buildRoads(s: THREE.Scene) {
  const P = paver(s);
  const i0 = IN_X - 2.9, i1 = IN_X + 2.9, o0 = OUT_X - 2.7, o1 = OUT_X + 2.7;
  P.slabs([
    rect(2, 45.5, 9.3, 12.4), // the market street
    rect(PATH[0], PATH[1], 12.4, MAIN[0]), rect(PATH[0], PATH[1], MAIN[1], 74), // the footpath, both sides of the road
    rect(-130, PATH[0], 28.9, MAIN[0]), rect(o1, i0, 28.9, MAIN[0]),
  ]);
  P.tar([
    rect(-130, 145, MAIN[0], MAIN[1]),
    rect(i0, i1, 13.9, MAIN[0]), rect(o0, o1, 12.4, MAIN[0]),
    rect(o1, 45, 12.4, 21.4), rect(45, i0, 14.1, 19.6), // the van yard and its road
    rect(o1, i0, 21.9, 28.9), // the lorry yard
    curve(o0, MAIN[0], -1, -1, 2.2), curve(o1, MAIN[0], 1, -1, 1.7), curve(i0, MAIN[0], -1, -1, 1.7), curve(i1, MAIN[0], 1, -1),
    curve(45, 19.6, 1, 1, 1.8), curve(i0, 19.6, -1, 1, 1.8),
  ]);

  // the paint: dashes down the middle, lines at the edges, the crossing, the bays
  const paint: THREE.BufferGeometry[] = [], mid = (MAIN[0] + MAIN[1]) / 2;
  const crossing = (x: number) => x > PATH[0] - 1.4 && x < PATH[1] + 1.2;
  for (let x = -128; x < 144; x += 3.6) if (!crossing(x) && !crossing(x + 1.8)) paint.push(rect(x, x + 1.8, mid - 0.07, mid + 0.07));
  const edges: [number, number][] = [[-130, PATH[0] - 0.8], [PATH[1] + 0.8, o0 - 2.2], [o1 + 1.7, i0 - 1.7], [i1 + 3, 145]];
  for (const [a, b] of edges) if (b > a) paint.push(rect(a, b, MAIN[0] + 0.2, MAIN[0] + 0.32));
  for (const [a, b] of [[-130, PATH[0] - 0.8], [PATH[1] + 0.8, 145]]) paint.push(rect(a, b, MAIN[1] - 0.32, MAIN[1] - 0.2));
  for (let z = MAIN[0] + 0.45; z < MAIN[1] - 0.4; z += 0.98) paint.push(rect(PATH[0], PATH[1], z, z + 0.5));
  for (const x of [PATH[1] + 0.9, PATH[0] - 1.1]) paint.push(x > 20 ? rect(x, x + 0.22, MAIN[0] + 0.4, mid - 0.2) : rect(x, x + 0.22, mid + 0.2, MAIN[1] - 0.4));
  for (const z of [12.6, 15.3, 18.3, 21.2]) paint.push(rect(31, 39, z - 0.05, z + 0.05));
  for (let z = 14; z < 28; z += 2.6) paint.push(rect(IN_X - 0.06, IN_X + 0.06, z, z + 1.2));
  // arrows: this way in, that way out
  paint.push(...arrowZ(IN_X + 1.4, 25.5, -1));
  paint.push(...arrowZ(OUT_X, 25.2, 1));
  paint.push(...arrowZ(OUT_X, 17, 1));
  P.paint(paint);

  // kerbs, left open where the roads meet
  P.kerbs(([
    [-130, PATH[0], MAIN[0]], [o1 + 1.7, i0 - 1.7, MAIN[0]], [i1 + 3, 145, MAIN[0]], [-130, PATH[0], MAIN[1]], [PATH[1], 145, MAIN[1]], [2, PATH[0], 12.4],
  ] as const).map(([a, c, z]) => [a, z, c, z]));

  for (const x of [-62, -44, -26, -8, 10, 36, 54, 72, 92]) {
    const l = thing('street_lamp_01', x, 0, 29.15);
    if (l) s.add(l);
  }
  for (const [text, x, z] of [['RIVER LANDING', 90.5, 28.9], ['WAY OUT', 29.6, 20.6]] as const) {
    const post = new THREE.Mesh(rbox(0.12, 1.9, 0.12, 0.02), wood()), b = signBoard(text, 2.1, 0.46);
    post.position.set(x, 0.95, z);
    post.castShadow = true;
    b.position.set(x, 1.75, z + 0.1);
    s.add(post, b);
  }
}

/** in along the main road, up the side road, and along a yard to a parking place */
export const wayIn = (x: number, z: number) =>
  z < 21
    ? new Route([V(FAR_EAST, WEST), V(IN_X, WEST), V(IN_X, 16.8), V(49, 16.8), V(43, z), V(x, z)])
    : new Route([V(FAR_EAST, WEST), V(IN_X, WEST), V(IN_X, z), V(x, z)]);
export const wayOut = (from: THREE.Vector3) => new Route([from.clone().setY(0), V(OUT_X, from.z), V(OUT_X, WEST), V(FAR_WEST, WEST)], 4.5);
export const wayPast = () => new Route([V(FAR_WEST, EAST), V(FAR_EAST, EAST)]);
/** the middle of the crossing */
export const CROSSING = V((PATH[0] + PATH[1]) / 2, (MAIN[0] + MAIN[1]) / 2);

/* ------------------------------------------------------------------ people on foot */

/** the way in from out of sight to the market street; `near` starts at the footpath, for the first few of the day */
export function walkIn(near: boolean): THREE.Vector3[] {
  const j = rand(-0.5, 0.5), x = 19.3 + j;
  if (near) return [V(x, 25), V(x, 10.6 + j)];
  if (Math.random() < 0.55) return [V(x, 64), V(x, 38.2), V(x, 29.8), V(x, 10.6 + j)];
  return [V(-78, 29.3 + j * 0.5), V(x, 29.3 + j * 0.5), V(x, 10.6 + j)];
}
/** and home again */
export function walkOut(tableX: number): THREE.Vector3[] {
  const j = rand(-0.4, 0.4), x = 21.2 + j, out = [V(tableX + 1.45, 11.8 + j * 0.8), V(x, 11.8 + j * 0.8)];
  if (Math.random() < 0.55) return [...out, V(x, 29.8), V(x, 38.2), V(x, 64)];
  return [...out, V(x, 30.1 + j * 0.4), V(-78, 30.1 + j * 0.4)];
}
/** standing at the kerb with the road ahead */
export const atKerb = (p: THREE.Vector3, to: THREE.Vector3) => p.x > 17 && p.x < 23 && ((p.z < 30.4 && p.z > 29.4 && to.z > 37) || (p.z > 37.5 && p.z < 38.6 && to.z < 31));
