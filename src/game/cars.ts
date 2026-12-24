/**
 * Real vans and lorries (CC-BY models, see public/models/CREDITS.txt; prepared by tools/market.ts).
 * Every model is one unit long, faces +x and stands on y = 0, with its paint, trim, glass and wheels apart, so
 * one cab can pull a closed box, an open plank bed or, with the tractor, a long trailer.
 */
import * as THREE from 'three';
import { thing } from './kit';
import { surface } from './surfaces';
import { mat, rbox, part, mergeByMaterial } from './util';

export type CarModel = 'french' | 'lct07' | 'lct95' | 'semi' | 'pickup';
export interface CarSpec {
  model: CarModel;
  /** metres from bumper to back doors */
  len: number;
  /** how big the cab is: the length the model would have at its own proportions */
  size: number;
  color: number;
  /** a closed box; otherwise an open bed (the van, the ice lorry and the pickup are as they come) */
  box?: boolean;
  /** painted on the sides of the box */
  sign?: string;
}

const paints = new Map<string, THREE.Material>();
function painted(base: THREE.MeshStandardMaterial, model: string, color: number, tint: boolean) {
  const key = `${model}${color}${tint}`;
  let m = paints.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = base.clone();
    m.color.set(color);
    // the old van's panels are a grey picture: tinted, and brightened back up
    if (tint) m.color.multiplyScalar(1.9);
    paints.set(key, m);
  }
  return m;
}

const signs = new Map<string, THREE.Material>();
function sign(text: string, dark: boolean) {
  const key = text + dark;
  let m = signs.get(key);
  if (!m) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const x = c.getContext('2d')!;
    let fs = 84;
    do x.font = `800 ${fs}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
    while (x.measureText(text).width > 500 && (fs -= 4) > 20);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = dark ? '#23303c' : '#ffffff';
    x.fillText(text, 256, 52);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    signs.set(key, (m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })));
  }
  return m;
}

/** null when the model did not load (the game then draws its own plain lorry) */
export function buildCar(o: CarSpec) {
  const src = thing(o.model);
  if (!src) return null;
  const g = new THREE.Group(), L = o.len, S = o.size, wheels: THREE.Object3D[] = [];
  const all: THREE.Mesh[] = [];
  src.traverse((m) => (m as THREE.Mesh).isMesh && all.push(m as THREE.Mesh));
  // the lorry's back half stretches to the length asked for; its cab never does
  const split = o.model === 'lct95', semi = o.model === 'semi';
  const a = split ? (L - 0.32 * S) / 0.68 : semi ? S : L, b = split ? -L / 2 + 0.5 * a : semi ? L / 2 - S / 2 : 0, ox = L / 2 - S / 2;
  for (const m of all) {
    const n = m.name;
    if (n.startsWith('box') && !o.box) continue;
    const w = n.startsWith('wheel'), cab = split && (n.startsWith('cab') || (w && m.position.x > 0));
    const x = w ? m.position.x : 0;
    if (w) m.position.set(cab ? ox + x * S : a * x + b, m.position.y * S, m.position.z * S);
    else m.position.x = cab ? ox : b;
    m.scale.set(cab || w ? S : a, S, S);
    if (n.endsWith('paint') || n.endsWith('tint')) m.material = painted(m.material as THREE.MeshStandardMaterial, o.model, o.color, n.endsWith('tint'));
    g.add(m);
    if (w) wheels.push(m);
  }
  const paint = mat(o.color, 0.45, 0.15), dark = mat(0x26292e, 0.75, 0.2), deck = surface(new THREE.MeshStandardMaterial({ color: 0xd9b98c, roughness: 0.85 }), 'plank');
  const extra = new THREE.Group();
  let bedL = 0.36 * L, bedX = -0.285 * L, bedY = 0.155 * S, half = 0, signY = 0, signX = 0, signL = 0;
  if (o.model === 'french') [half, signY, signX, signL] = [0.236 * S, 0.4 * S, -0.17 * L, 0.46 * L];
  if (o.model === 'lct07') [half, signY, signX, signL] = [0.19 * S, 0.3 * S, -0.14 * L, 0.55 * L];
  if (split) {
    const back = L / 2 - 0.34 * S;
    [bedL, bedX, bedY] = [back + L / 2, (back - L / 2) / 2, 0.175 * S];
    [half, signY, signX, signL] = [0.18 * S, 0.31 * S, bedX, bedL * 0.8];
    if (!o.box) bed(0.18 * S * 2, false);
    // a longer lorry has a second axle at the back
    if (L > 8.4) for (const w of wheels.slice()) if (w.position.x < 0) {
      const c = w.clone();
      c.position.x += 0.145 * S;
      g.add(c);
      wheels.push(c);
    }
  }
  if (semi) {
    const back = L / 2 - 0.66 * S;
    [bedL, bedX, bedY] = [back + L / 2, (back - L / 2) / 2, 1.14];
    for (const w of wheels.slice()) if (/b_[lr]_1/.test(w.name)) for (const x of [1.0, 2.1]) {
      const c = w.clone();
      c.position.x = -L / 2 + x;
      g.add(c);
      wheels.push(c);
    }
    bed(2.1, true);
    [half, signY, signX, signL] = [1.06, 2.35, bedX, bedL * 0.7];
  }
  function bed(w: number, trailer: boolean) {
    const y = bedY;
    part(rbox(bedL, 0.1, w, 0.02), o.box ? dark : deck, bedX, y - 0.05, 0, extra);
    part(rbox(bedL - 0.3, 0.16, w * 0.45, 0.02), dark, bedX, y - 0.18, 0, extra);
    if (o.box) return void part(rbox(bedL, 2.2, w, 0.04), paint, bedX, y + 1.12, 0, extra);
    for (const s of [-1, 1]) {
      part(rbox(bedL, 0.2, 0.06, 0.01), paint, bedX, y + 0.08, (s * w) / 2, extra);
      for (let x = 0.5; x < bedL; x += trailer ? 1.7 : 1.3) part(rbox(0.07, 0.75, 0.07, 0.01), dark, bedX - bedL / 2 + x, y + 0.36, (s * w) / 2, extra);
    }
    part(rbox(0.08, trailer ? 1.3 : 0.9, w, 0.02), dark, bedX + bedL / 2, y + (trailer ? 0.65 : 0.45), 0, extra);
  }
  mergeByMaterial(extra);
  g.add(extra);
  if (o.sign && half) {
    const light = new THREE.Color(o.color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.62;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(signL, (signL * 96) / 512), sign(o.sign, light));
      p.position.set(signX, signY, s * (half + 0.012));
      if (s < 0) p.rotation.y = Math.PI;
      g.add(p);
    }
  }
  const bedG = new THREE.Group();
  bedG.position.set(bedX, bedY, 0);
  bedG.visible = !(o.box || o.model === 'french' || o.model === 'lct07');
  g.add(bedG);
  return { g, bedG, bedL, bedX, wheels };
}
