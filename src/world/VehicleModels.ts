import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Assets } from '../core/Assets';

/**
 * Vehicle bodies built in code: side profiles extruded with rounded (bevelled) edges, wheel
 * arches cut into the body, tinted glass, lights and separate wheels that can spin and steer.
 * +Z is forward, +Y up, the origin sits on the ground under the middle of the vehicle.
 */
export interface VehicleMesh {
  root: THREE.Group;
  /** Tilts with suspension / banking. */
  body: THREE.Group;
  /** Steering pivots (front) and all wheels (spin around their local X). */
  steer: THREE.Object3D[];
  wheels: THREE.Object3D[];
  wheelRadius: number;
  /** Headlight emitters (turned on at night). */
  lights: THREE.Object3D[];
  /** Paint material (for damage tint). */
  paint: THREE.MeshStandardMaterial;
  /** Helicopter only. */
  rotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
  /** Helicopter only: the blades, hidden until the story repairs them. */
  blades?: THREE.Object3D[];
  /** Where the driver's hips go, in vehicle space. */
  seat: THREE.Vector3;
  /** Where the player stands after getting out, vehicle space. */
  exit: THREE.Vector3;
}

export interface CarOpts {
  color: number;
  /** Wrecks: rust, broken windows, flat tyres, no glow. */
  wreck?: boolean;
  police?: boolean;
  seed?: number;
}

const glassMat = (broken = false) => new THREE.MeshPhysicalMaterial({
  color: 0x0c1217, roughness: broken ? 0.5 : 0.05, metalness: 0.2, transmission: 0, opacity: broken ? 0.55 : 0.92,
  transparent: true, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3,
});
const rubber = () => new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
const chrome = () => new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 1, roughness: 0.22 });
const darkTrim = () => new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.6, metalness: 0.3 });

function paintMat(color: number, wreck: boolean): THREE.MeshStandardMaterial {
  if (wreck && Assets.textures.rusty_metal_02) {
    // faded paint with rust showing through
    const m = Assets.surface('rusty_metal_02', new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35).getHex(), color).clone();
    m.roughness = 0.75; m.metalness = 0.35;
    return m;
  }
  return new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25 });
}

/** Extrude a side profile (x = length, y = height) across the vehicle's width, centred. */
function extrudeSide(shape: THREE.Shape, width: number, bevel = 0.06): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // profile x -> world +z (forward)
  g.computeVertexNormals();
  return g;
}

function wheel(r: number, w: number, flat: boolean): THREE.Group {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28, 1), rubber());
  tyre.rotation.z = Math.PI / 2;
  if (flat) { tyre.scale.set(1, 1, 0.82); tyre.position.y = -r * 0.1; }
  const side = new THREE.Mesh(new THREE.TorusGeometry(r * 0.82, r * 0.17, 8, 28), rubber());
  side.rotation.y = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 1.02, 18), chrome());
  rim.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.2, w * 1.08, 10), darkTrim());
  hub.rotation.z = Math.PI / 2;
  // spokes so the spin is visible
  const spokes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const s = new THREE.BoxGeometry(w * 1.05, r * 0.12, r * 0.9);
    s.rotateX((i / 5) * Math.PI);
    spokes.push(s);
  }
  const sp = new THREE.Mesh(mergeGeometries(spokes)!, darkTrim());
  g.add(tyre, side, rim, hub, sp);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

/** Sedan or pickup. */
export function buildCar(type: 'sedan' | 'pickup', o: CarOpts): VehicleMesh {
  const wreck = !!o.wreck;
  const paint = paintMat(o.color, wreck);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const W = type === 'pickup' ? 1.95 : 1.82;
  const L = type === 'pickup' ? 5.2 : 4.6;
  const r = type === 'pickup' ? 0.43 : 0.36;
  const axle = type === 'pickup' ? 1.6 : 1.42;
  const floor = type === 'pickup' ? 0.42 : 0.3;
  const belt = type === 'pickup' ? 1.18 : 0.98;
  const h = L / 2;

  // lower body with wheel arches
  const s = new THREE.Shape();
  const arch = r + 0.08;
  s.moveTo(-h, floor);
  s.lineTo(-axle - arch, floor);
  s.absarc(-axle, floor, arch, Math.PI, 0, true);
  s.lineTo(axle - arch, floor);
  s.absarc(axle, floor, arch, Math.PI, 0, true);
  s.lineTo(h - 0.05, floor);
  s.quadraticCurveTo(h + 0.06, floor + 0.2, h, belt - 0.12);                  // front bumper curve
  s.quadraticCurveTo(h - 0.05, belt - 0.04, h - 0.35, belt - 0.02);           // nose
  s.lineTo(type === 'pickup' ? h - 1.45 : h - 1.5, belt);                     // hood
  if (type === 'pickup') {
    s.lineTo(-0.45, belt);                                                     // back of the cab
    s.lineTo(-0.45, 0.84);                                                     // down to the bed floor
    s.lineTo(-h + 0.05, 0.84);
  } else {
    s.lineTo(-h + 1.1, belt);
    s.quadraticCurveTo(-h + 0.2, belt + 0.02, -h, belt - 0.12);               // trunk
  }
  s.quadraticCurveTo(-h - 0.06, floor + 0.25, -h + 0.05, floor);
  const lower = new THREE.Mesh(extrudeSide(s, W), paint);
  body.add(lower);

  // cabin: glass greenhouse with a painted roof and pillars
  const cabFront = type === 'pickup' ? h - 1.5 : h - 1.55;
  const cabRear = type === 'pickup' ? -0.45 : -h + 1.15;
  const roofH = type === 'pickup' ? 1.9 : 1.45;
  const gs = new THREE.Shape();
  gs.moveTo(cabFront, belt);
  gs.lineTo(cabFront - 0.75, roofH - 0.03);
  gs.lineTo(cabRear + (type === 'pickup' ? 0.08 : 0.6), roofH - 0.03);
  gs.lineTo(cabRear, belt);
  const glass = new THREE.Mesh(extrudeSide(gs, W - 0.14, 0.04), glassMat(wreck && Math.random() < 0.5));
  body.add(glass);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W - 0.12, 0.07, (cabFront - 0.75) - (cabRear + (type === 'pickup' ? 0.08 : 0.6)) + 0.08), paint);
  roof.position.set(0, roofH, ((cabFront - 0.75) + (cabRear + (type === 'pickup' ? 0.08 : 0.6))) / 2);
  body.add(roof);
  const pillar = (z0: number, y0: number, z1: number, y1: number) => {
    for (const sx of [-1, 1]) {
      const len = Math.hypot(z1 - z0, y1 - y0);
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, len, 0.09), paint);
      p.position.set(sx * (W / 2 - 0.08), (y0 + y1) / 2, (z0 + z1) / 2);
      p.rotation.x = Math.atan2(z1 - z0, y1 - y0);
      body.add(p);
    }
  };
  pillar(cabFront, belt, cabFront - 0.75, roofH);
  pillar(cabRear, belt, cabRear + (type === 'pickup' ? 0.08 : 0.6), roofH);
  if (type === 'sedan') pillar((cabFront + cabRear) / 2 - 0.05, belt, (cabFront + cabRear) / 2 - 0.05, roofH);

  // pickup bed: open box behind the cab
  if (type === 'pickup') {
    const bedM = darkTrim();
    const bedLen = h - 0.05 - 0.5;
    const bedZ = (-0.5 + (-h + 0.05)) / 2;
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.05, bedLen), bedM);
    bedFloor.position.set(0, 0.86, bedZ); body.add(bedFloor);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(W - 0.08, 0.38, 0.06), paint);
    tail.position.set(0, 1.0, -h + 0.06); body.add(tail);
    // bed sides with a rounded top rail
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.38, bedLen + 0.02), paint);
      side.position.set(sx * (W / 2 - 0.035), 1.0, bedZ); body.add(side);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, bedLen + 0.02, 8), paint);
      rail.rotation.x = Math.PI / 2; rail.position.set(sx * (W / 2 - 0.035), 1.19, bedZ); body.add(rail);
    }
    // spare tyre and a jerrycan in the bed
    const spare = wheel(r * 0.95, 0.24, false);
    spare.rotation.z = Math.PI / 2; spare.position.set(-0.3, 0.98, bedZ - 0.3); body.add(spare);
    const can = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.42, 0.32), new THREE.MeshStandardMaterial({ color: 0x8a2a1c, roughness: 0.55, metalness: 0.3 }));
    can.position.set(0.55, 1.06, bedZ + 0.5); body.add(can);
  }

  // bumpers, grille, lights, mirrors, handles
  const trim = darkTrim();
  const bumper = (z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.16, 0.16), wreck ? trim : chrome()); b.position.set(0, floor + 0.14, z); body.add(b); };
  bumper(h + 0.02); bumper(-h - 0.02);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.22, 0.04), trim);
  grille.position.set(0, belt - 0.32, h + 0.02); body.add(grille);
  const lights: THREE.Object3D[] = [];
  const headM = new THREE.MeshStandardMaterial({ color: 0xf4f0e0, emissive: 0xfff2cc, emissiveIntensity: wreck ? 0 : 0.4, roughness: 0.2 });
  const tailM = new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff2010, emissiveIntensity: wreck ? 0 : 0.25, roughness: 0.3 });
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.05), headM);
    hl.position.set(sx * (W / 2 - 0.3), belt - 0.26, h + 0.01); body.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.05), tailM);
    tl.position.set(sx * (W / 2 - 0.12), belt - 0.25, -h - 0.01); body.add(tl);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.18), trim);
    mirror.position.set(sx * (W / 2 + 0.06), belt + 0.12, cabFront - 0.1); body.add(mirror);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 0.16), wreck ? trim : chrome());
    handle.position.set(sx * (W / 2 + 0.005), belt - 0.12, (cabFront + cabRear) / 2 + 0.2); body.add(handle);
  }
  if (!wreck) {
    for (const sx of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff2d0, 0, 38, 0.5, 0.5, 1.4);
      spot.position.set(sx * (W / 2 - 0.3), belt - 0.26, h + 0.1);
      spot.target.position.set(sx * 0.6, 0, h + 14);
      body.add(spot, spot.target);
      lights.push(spot);
    }
  }
  if (o.police) {
    const bar = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xaa1010, emissive: 0xff2020, emissiveIntensity: wreck ? 0 : 0.6 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x1030aa, emissive: 0x2040ff, emissiveIntensity: wreck ? 0 : 0.6 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.22), red); a.position.x = -0.3;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.22), blue); b.position.x = 0.3;
    bar.add(a, b); bar.position.set(0, roofH + 0.08, roof.position.z); body.add(bar);
    const door = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.4, metalness: 0.3 });
    for (const sx of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.42, 1.7), door);
      panel.position.set(sx * (W / 2 + 0.01), floor + 0.45, (cabFront + cabRear) / 2); body.add(panel);
    }
  }

  // wheels
  const steer: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  for (const z of [axle, -axle]) for (const sx of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (W / 2 - 0.16), r, z);
    const wh = wheel(r, 0.26, wreck && Math.random() < 0.4);
    pivot.add(wh);
    root.add(pivot);
    wheels.push(wh);
    if (z > 0) steer.push(pivot);
  }
  body.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return {
    root, body, steer, wheels, wheelRadius: r, lights, paint,
    seat: new THREE.Vector3(-0.42, type === 'pickup' ? 0.95 : 0.66, (cabFront + cabRear) / 2 - 0.12),
    exit: new THREE.Vector3(-W / 2 - 0.9, 0, (cabFront + cabRear) / 2),
  };
}

/** Dirt bike. */
export function buildBike(color: number): VehicleMesh {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.3, roughness: 0.35, clearcoat: 0.7 });
  const frameM = darkTrim();
  const metal = chrome();
  const r = 0.36, wb = 0.72;
  const tube = (pts: [number, number, number][], rad: number, m: THREE.Material) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const t = new THREE.Mesh(new THREE.TubeGeometry(c, 16, rad, 8), m);
    body.add(t);
    return t;
  };
  // frame
  tube([[0, r + 0.05, -0.1], [0, 0.82, 0.1], [0, 0.98, 0.42]], 0.03, frameM);
  tube([[0, r + 0.05, -0.1], [0, 0.55, 0.32], [0, 0.98, 0.45]], 0.03, frameM);
  tube([[0, 0.82, 0.1], [0, 0.88, -0.45], [0, 0.78, -0.7]], 0.025, frameM);
  // swingarm
  for (const sx of [-1, 1]) tube([[sx * 0.07, r + 0.04, -0.05], [sx * 0.07, r, -wb]], 0.022, frameM);
  // forks
  for (const sx of [-1, 1]) tube([[sx * 0.08, 1.05, 0.48], [sx * 0.08, r, wb]], 0.028, metal);
  // tank and side panels
  const ts = new THREE.Shape();
  ts.moveTo(-0.25, 0); ts.quadraticCurveTo(-0.1, 0.22, 0.25, 0.18); ts.quadraticCurveTo(0.4, 0.1, 0.32, -0.04); ts.lineTo(-0.25, -0.04);
  const tank = new THREE.Mesh(extrudeSide(ts, 0.3, 0.05), paint);
  tank.position.set(0, 0.86, 0.15); body.add(tank);
  const fender = (z: number, len: number) => { const f = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, len), paint); f.position.set(0, r + 0.42, z); body.add(f); };
  fender(wb + 0.08, 0.6); fender(-wb - 0.1, 0.55);
  // seat
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.7), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 }));
  seat.position.set(0, 0.95, -0.3); body.add(seat);
  // engine block and exhaust
  const eng = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.34), new THREE.MeshStandardMaterial({ color: 0x55595d, metalness: 0.7, roughness: 0.45 }));
  eng.position.set(0, 0.5, 0.08); body.add(eng);
  tube([[0.12, 0.5, 0.25], [0.18, 0.42, 0], [0.16, 0.75, -0.45], [0.16, 0.8, -0.75]], 0.04, metal);
  // handlebar and headlight
  tube([[-0.36, 1.12, 0.42], [0, 1.08, 0.48], [0.36, 1.12, 0.42]], 0.016, frameM);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14), new THREE.MeshStandardMaterial({ color: 0xf4f0e0, emissive: 0xfff2cc, emissiveIntensity: 0.4 }));
  head.rotation.x = Math.PI / 2; head.position.set(0, 0.98, 0.6); body.add(head);
  const spot = new THREE.SpotLight(0xfff2d0, 0, 30, 0.45, 0.5, 1.4);
  spot.position.set(0, 0.98, 0.65); spot.target.position.set(0, 0, 12);
  body.add(spot, spot.target);
  const steer: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  for (const z of [wb, -wb]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, r, z);
    const wh = wheel(r, 0.12, false);
    pivot.add(wh); root.add(pivot); wheels.push(wh);
    if (z > 0) steer.push(pivot);
  }
  body.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; });
  return { root, body, steer, wheels, wheelRadius: r, lights: [spot], paint, seat: new THREE.Vector3(0, 1.07, -0.32), exit: new THREE.Vector3(-0.9, 0, 0) };
}

/** Rescue helicopter. */
export function buildHelicopter(): VehicleMesh {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xe8e6e0, metalness: 0.35, roughness: 0.38, clearcoat: 0.6 });
  const stripe = new THREE.MeshPhysicalMaterial({ color: 0xc8261e, metalness: 0.3, roughness: 0.4, clearcoat: 0.6 });
  const trim = darkTrim();
  // fuselage: a lathe teardrop lying along +Z
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const rad = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.95 * (1 - t * 0.25) + 0.02;
    prof.push(new THREE.Vector2(rad, -2.0 + t * 4.4));
  }
  const fus = new THREE.LatheGeometry(prof, 28);
  fus.rotateX(Math.PI / 2);
  fus.scale(0.95, 0.9, 1);
  const fuselage = new THREE.Mesh(fus, paint);
  fuselage.position.y = 1.35;
  body.add(fuselage);
  // red band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.35, 28, 1, true), stripe);
  band.rotation.x = Math.PI / 2; band.scale.set(0.97, 1, 0.9); band.position.set(0, 1.35, -0.6); body.add(band);
  // cockpit glass
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.88, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2.2), glassMat());
  glass.rotation.x = Math.PI / 2 - 0.5; glass.scale.set(0.95, 0.9, 1.05); glass.position.set(0, 1.5, 1.35); body.add(glass);
  // tail boom and fins
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 4.2, 14), paint);
  boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.6, -3.9); body.add(boom);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.1, 0.7), stripe);
  fin.position.set(0, 2.1, -5.85); fin.rotation.x = -0.35; body.add(fin);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.4), paint);
  stab.position.set(0, 1.62, -5.3); body.add(stab);
  // engine cowling and mast
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 1.6), paint);
  cowl.position.set(0, 2.25, -0.5); body.add(cowl);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.5, 10), trim);
  mast.position.set(0, 2.65, -0.3); body.add(mast);
  // skids
  const metal = chrome();
  for (const sx of [-1, 1]) {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.4, 10), metal);
    skid.rotation.x = Math.PI / 2; skid.position.set(sx * 0.95, 0.06, 0.1); body.add(skid);
    for (const z of [0.9, -0.7]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), metal);
      strut.position.set(sx * 0.78, 0.4, z); strut.rotation.z = sx * 0.45; body.add(strut);
    }
  }
  // main rotor
  const rotor = new THREE.Group();
  rotor.position.set(0, 2.92, -0.3);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), trim);
  rotor.add(hub);
  const blades: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 5.2), trim);
    b.position.z = 2.7; const arm = new THREE.Group(); arm.rotation.y = (i / 4) * Math.PI * 2; arm.add(b);
    rotor.add(arm); blades.push(arm);
  }
  body.add(rotor);
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.12, 2.15, -5.95);
  for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.1, 0.12), trim); b.rotation.x = i * Math.PI / 2; tailRotor.add(b); }
  body.add(tailRotor);
  // "RESCUE" decal
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!; g.fillStyle = '#c8261e'; g.font = 'bold 46px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RESCUE', 128, 34);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  for (const sx of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5 }));
    d.position.set(sx * 0.93, 1.25, -1.6); d.rotation.y = sx * Math.PI / 2; body.add(d);
  }
  const spot = new THREE.SpotLight(0xfff2d0, 0, 60, 0.4, 0.5, 1.2);
  spot.position.set(0, 0.6, 1.6); spot.target.position.set(0, -8, 10);
  body.add(spot, spot.target);
  body.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return { root, body, steer: [], wheels: [], wheelRadius: 1, lights: [spot], paint, rotor, tailRotor, blades, seat: new THREE.Vector3(0.38, 1.12, 0.85), exit: new THREE.Vector3(-2, 0, 0.5) };
}
