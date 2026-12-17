import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox, mat, part, canvasTex, roundRect, decal } from './util';

/* ------------------------------------------------------------------ worker */

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  carry: THREE.Group;
}

/** The player: a chunky builder in a hard hat and safety vest. Faces +Z. */
export function buildWorker(): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = mat(0xf3c29b, 0.8);
  const pants = mat(0x2f4472, 0.8);
  const boot = mat(0x4b3323, 0.9);
  const shirt = mat(0x55657a, 0.8);
  const vest = mat(0xff7417, 0.55);
  const strip = mat(0xfff7b0, 0.3, 0, 0x8a8455, 0.5);
  const hat = mat(0xffcb2e, 0.32);
  const dark = mat(0x1c1c22, 0.5);

  const leg = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.62, 0);
    body.add(g);
    part(rbox(0.22, 0.5, 0.24, 0.08), pants, 0, -0.25, 0, g);
    part(rbox(0.25, 0.16, 0.36, 0.06), boot, 0, -0.54, 0.04, g);
    return g;
  };
  const legL = leg(0.15), legR = leg(-0.15);
  part(rbox(0.54, 0.22, 0.32, 0.08), pants, 0, 0.68, 0, body);
  part(rbox(0.56, 0.6, 0.34, 0.13), shirt, 0, 1.02, 0, body);
  part(rbox(0.62, 0.46, 0.39, 0.13), vest, 0, 0.99, 0, body);
  part(rbox(0.63, 0.06, 0.4, 0.02), strip, 0, 0.9, 0, body);
  part(rbox(0.63, 0.06, 0.4, 0.02), strip, 0, 1.08, 0, body);

  const head = new THREE.Group();
  head.position.set(0, 1.32, 0);
  body.add(head);
  part(rbox(0.42, 0.4, 0.38, 0.15), skin, 0, 0.18, 0, head);
  part(rbox(0.06, 0.09, 0.02, 0.01), dark, 0.09, 0.2, 0.19, head);
  part(rbox(0.06, 0.09, 0.02, 0.01), dark, -0.09, 0.2, 0.19, head);
  part(rbox(0.12, 0.03, 0.02, 0.01), mat(0xb05a4a, 0.6), 0, 0.09, 0.19, head);
  part(new THREE.SphereGeometry(0.245, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hat, 0, 0.32, 0, head);
  part(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 24), hat, 0, 0.33, 0.04, head);

  const arm = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 1.22, 0);
    body.add(g);
    part(rbox(0.17, 0.46, 0.19, 0.07), shirt, 0, -0.21, 0, g);
    part(rbox(0.15, 0.14, 0.15, 0.06), skin, 0, -0.47, 0, g);
    return g;
  };
  const armL = arm(0.38), armR = arm(-0.38);

  const carry = new THREE.Group();
  carry.position.set(0, 0.88, 0.5);
  body.add(carry);
  return { root, body, head, legL, legR, armL, armR, carry };
}

/* ------------------------------------------------------------------ zombies */

function tinted(g: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0, rx = 0) {
  const c = g.clone();
  c.applyMatrix4(new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z));
  const col = new THREE.Color(hex);
  const n = c.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
  }
  c.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return c;
}

/** Zombie as two merged meshes (body and shirt) so hundreds can be drawn at once. Faces +Z. */
export function zombieGeometries() {
  const skin = 0xa9c98e, skin2 = 0x93b37b, pants = 0x48536e, dark = 0x2b2b30, hair = 0x4a3828;
  const body = mergeGeometries([
    tinted(rbox(0.2, 0.6, 0.22, 0.07), pants, 0.13, 0.32, 0),
    tinted(rbox(0.2, 0.6, 0.22, 0.07), pants, -0.13, 0.32, 0),
    tinted(rbox(0.22, 0.1, 0.3, 0.04), dark, 0.13, 0.05, 0.04),
    tinted(rbox(0.22, 0.1, 0.3, 0.04), dark, -0.13, 0.05, 0.04),
    tinted(rbox(0.14, 0.14, 0.56, 0.06), skin2, 0.34, 1.16, 0.24),
    tinted(rbox(0.14, 0.14, 0.56, 0.06), skin2, -0.34, 1.16, 0.24),
    tinted(rbox(0.15, 0.16, 0.13, 0.05), skin, 0.34, 1.16, 0.55),
    tinted(rbox(0.15, 0.16, 0.13, 0.05), skin, -0.34, 1.16, 0.55),
    tinted(rbox(0.42, 0.42, 0.4, 0.15), skin, 0, 1.5, 0.03, 0.18),
    tinted(rbox(0.44, 0.1, 0.42, 0.05), hair, 0, 1.71, 0.0, 0.18),
    tinted(rbox(0.08, 0.08, 0.03, 0.01), 0xfff27a, 0.09, 1.53, 0.25),
    tinted(rbox(0.08, 0.08, 0.03, 0.01), 0xfff27a, -0.09, 1.53, 0.25),
    tinted(rbox(0.17, 0.045, 0.03, 0.01), 0x5a1f1f, 0, 1.4, 0.24),
  ])!;
  const shirt = mergeGeometries([
    tinted(rbox(0.56, 0.62, 0.32, 0.11), 0xffffff, 0, 0.96, 0),
    tinted(rbox(0.3, 0.16, 0.34, 0.05), 0xdddddd, 0, 1.22, 0),
  ])!;
  return { body, shirt };
}

/* ------------------------------------------------------------------ machines */

/** Brick press: hopper on top, a stamping piston, and a chute out to the +X side. */
export function buildPress() {
  const g = new THREE.Group();
  const yellow = mat(0xf6b42b, 0.45), grey = mat(0x5d6672, 0.75), steel = mat(0xc9d2dc, 0.25, 0.8), dark = mat(0x2c3138, 0.7);
  part(rbox(2.5, 0.3, 2.3, 0.08), grey, 0, 0.15, 0, g);
  part(rbox(2.0, 1.4, 1.8, 0.16), yellow, 0, 1.0, 0, g);
  for (let i = -2; i <= 2; i++) {
    const s = part(rbox(0.16, 0.4, 0.02, 0.01), dark, i * 0.38, 0.42, 0.91, g);
    s.rotation.z = 0.6;
  }
  const hop = part(new THREE.CylinderGeometry(1.0, 0.55, 0.8, 4, 1), grey, 0, 2.1, 0, g);
  hop.rotation.y = Math.PI / 4;
  part(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 4, 1), mat(0xb4563a, 0.9), 0, 2.42, 0, g).rotation.y = Math.PI / 4;
  // piston that stamps each brick
  const piston = new THREE.Group();
  piston.position.set(0.55, 1.75, 0);
  g.add(piston);
  part(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 14), steel, 0, 0.3, 0, piston);
  part(rbox(0.5, 0.18, 0.5, 0.05), dark, 0, 0.7, 0, piston);
  // chute
  const chute = part(rbox(0.9, 0.12, 0.8, 0.04), grey, 1.25, 0.62, 0, g);
  chute.rotation.z = -0.35;
  // light
  const lamp = part(new THREE.SphereGeometry(0.12, 12, 8), mat(0x3dff7a, 0.3, 0, 0x1aff5a, 1.5), -0.7, 1.78, 0.6, g);
  return { group: g, piston, lamp };
}

/** Kiln that bakes red bricks into burning fire bricks. */
export function buildFurnace() {
  const g = new THREE.Group();
  const brick = mat(0xa94c37, 0.85), stone = mat(0x6d6f78, 0.8), glow = mat(0xff8a1a, 0.4, 0, 0xff5a00, 2.2);
  part(rbox(2.5, 0.3, 2.5, 0.08), stone, 0, 0.15, 0, g);
  part(new THREE.CylinderGeometry(1.05, 1.25, 1.7, 22), brick, 0, 1.15, 0, g);
  part(new THREE.SphereGeometry(1.05, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), brick, 0, 2.0, 0, g);
  part(new THREE.CylinderGeometry(0.22, 0.26, 1.1, 14), stone, 0.45, 2.9, -0.3, g);
  const mouth = part(rbox(0.9, 0.7, 0.3, 0.1), mat(0x2a1a14, 0.9), 0, 0.95, 1.05, g);
  mouth.castShadow = false;
  part(rbox(0.7, 0.5, 0.05, 0.08), glow, 0, 0.95, 1.21, g);
  const light = new THREE.PointLight(0xff7a2a, 6, 7, 2);
  light.position.set(0, 1.1, 1.8);
  g.add(light);
  return { group: g, light };
}

/** Catapult on a workbench. The arm swings up and over toward -Z when it fires. */
export function buildThrower() {
  const g = new THREE.Group();
  const wood = mat(0xc98a4b, 0.75), woodDark = mat(0x8a5a32, 0.8), metal = mat(0x56606c, 0.5, 0.5);
  for (const [x, z] of [[-0.62, -0.38], [0.62, -0.38], [-0.62, 0.38], [0.62, 0.38]]) part(rbox(0.13, 0.62, 0.13, 0.03), woodDark, x, 0.31, z, g);
  part(rbox(1.5, 0.14, 0.95, 0.05), wood, 0, 0.67, 0, g);
  part(rbox(0.5, 0.36, 0.5, 0.06), metal, 0, 0.92, 0.05, g);
  part(new THREE.TorusGeometry(0.16, 0.05, 8, 16), metal, 0.32, 1.0, 0.05, g).rotation.y = Math.PI / 2;
  const arm = new THREE.Group();
  arm.position.set(0, 1.08, 0.05);
  g.add(arm);
  part(rbox(0.15, 0.15, 1.45, 0.05), wood, 0, 0, 0.62, arm);
  const cup = new THREE.Group();
  cup.position.set(0, 0.08, 1.3);
  arm.add(cup);
  part(new THREE.CylinderGeometry(0.3, 0.2, 0.16, 14, 1, true), metal, 0, 0, 0, cup);
  part(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 14), metal, 0, -0.07, 0, cup);
  arm.rotation.x = 0.22;
  return { group: g, arm, cup };
}

/* ------------------------------------------------------------------ pads, signs, markers */

const iconCache = new Map<string, THREE.Texture>();
function padIcon(kind: 'in' | 'out' | 'coin' | 'fire') {
  let t = iconCache.get(kind);
  if (t) return t;
  t = canvasTex(256, 256, (c) => {
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 14;
    c.lineCap = 'round';
    // corner brackets
    for (const [x, y, dx, dy] of [[24, 24, 1, 1], [232, 24, -1, 1], [24, 232, 1, -1], [232, 232, -1, -1]]) {
      c.beginPath();
      c.moveTo(x, y + dy * 44);
      c.lineTo(x, y);
      c.lineTo(x + dx * 44, y);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,0.9)';
    if (kind === 'coin') {
      c.fillStyle = '#ffd34a';
      c.beginPath();
      c.arc(128, 128, 46, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#c98a12';
      c.font = 'bold 60px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', 128, 132);
    } else {
      // brick + arrow
      c.fillStyle = kind === 'fire' ? '#ff9a2a' : '#e2553e';
      roundRect(c, 78, 104, 100, 50, 10);
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.9)';
      c.lineWidth = 12;
      c.beginPath();
      const up = kind === 'out';
      c.moveTo(128, up ? 92 : 60);
      c.lineTo(128, up ? 60 : 92);
      c.moveTo(108, up ? 76 : 76);
      c.lineTo(128, up ? 56 : 96);
      c.lineTo(148, 76);
      c.stroke();
    }
  });
  iconCache.set(kind, t);
  return t;
}

/** Square pad on the ground where items are picked up or dropped off. */
export function buildPad(kind: 'in' | 'out' | 'coin' | 'fire') {
  const g = new THREE.Group();
  const col = kind === 'coin' ? 0x3c8f5a : kind === 'in' ? 0x3f7fb3 : 0x56606e;
  const base = part(rbox(1.8, 0.06, 1.8, 0.025), mat(col, 0.7), 0, 0.03, 0, g);
  base.castShadow = false;
  g.add(decal(padIcon(kind), 1.75, 0.065));
  return g;
}

let warnTex: THREE.Texture | null = null;
/** Yellow "!" sign shown over a pile that is full. */
export function buildWarnSign() {
  warnTex ??= canvasTex(128, 128, (c) => {
    c.fillStyle = '#ffcf26';
    c.strokeStyle = '#d62c1a';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(64, 10);
    c.lineTo(120, 112);
    c.lineTo(8, 112);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#1a1a1a';
    c.font = 'bold 72px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('!', 64, 100);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: warnTex, depthTest: false }));
  s.scale.set(1.1, 1.1, 1);
  s.renderOrder = 10;
  return s;
}

/** Bouncing arrow over the current goal. */
export function buildGoalArrow() {
  const g = new THREE.Group();
  const m = mat(0xffd23a, 0.35, 0, 0xffa800, 0.6);
  const head = part(new THREE.ConeGeometry(0.55, 0.8, 4), m, 0, 0.4, 0, g);
  head.rotation.x = Math.PI;
  head.rotation.y = Math.PI / 4;
  part(rbox(0.28, 0.6, 0.28, 0.06), m, 0, 1.05, 0, g);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = false));
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.05, 40),
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  return { arrow: g, ring };
}

/* ------------------------------------------------------------------ scenery */

export function pineGeometries() {
  const trunk = new THREE.CylinderGeometry(0.16, 0.22, 0.9, 8).translate(0, 0.45, 0);
  const c1 = new THREE.ConeGeometry(1.25, 1.5, 9).translate(0, 1.45, 0);
  const c2 = new THREE.ConeGeometry(1.0, 1.3, 9).translate(0, 2.15, 0);
  const c3 = new THREE.ConeGeometry(0.7, 1.1, 9).translate(0, 2.8, 0);
  const leaves = mergeGeometries([c1, c2, c3])!;
  return { trunk, leaves };
}

export function buildCrate() {
  const g = new THREE.Group();
  const w = mat(0xb07a45, 0.85), d = mat(0x7d5530, 0.9);
  part(rbox(1, 1, 1, 0.05), w, 0, 0.5, 0, g);
  for (const s of [-1, 1]) {
    const a = part(rbox(1.3, 0.12, 0.04, 0.02), d, 0, 0.5, s * 0.51, g);
    a.rotation.z = Math.PI / 4;
    const b = part(rbox(0.04, 0.12, 1.3, 0.02), d, s * 0.51, 0.5, 0, g);
    b.rotation.x = Math.PI / 4;
  }
  return g;
}
