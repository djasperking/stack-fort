import * as THREE from 'three';
import { seeded } from '../core/math';

/**
 * Leaf, needle and grass textures drawn at startup with transparent gaps, so
 * tree crowns and grass tufts get ragged, natural silhouettes instead of
 * solid shapes. Poly Haven's tree models are millions of polygons, far too
 * heavy for a game, so trees are built from these cards.
 */
function makeCanvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function foliageMaterial(color: number, seed: number, needles = false): THREE.MeshStandardMaterial {
  const rnd = seeded(seed * 977);
  const tex = makeCanvas(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    const n = needles ? 1400 : 520;
    for (let i = 0; i < n; i++) {
      const x = rnd() * s, y = rnd() * s;
      const shade = 0.55 + rnd() * 0.6;
      g.fillStyle = `rgba(${Math.round(255 * shade)},${Math.round(255 * shade)},${Math.round(255 * shade)},1)`;
      g.save();
      g.translate(x, y);
      g.rotate(rnd() * Math.PI * 2);
      if (needles) g.fillRect(-1, -9, 2, 18);
      else {
        g.beginPath();
        g.ellipse(0, 0, 4 + rnd() * 4, 2 + rnd() * 2.5, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  });
  const m = new THREE.MeshStandardMaterial({ color, map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  return m;
}

export function grassMaterial(): THREE.MeshStandardMaterial {
  const rnd = seeded(4242);
  const tex = makeCanvas(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s, h = s * (0.35 + rnd() * 0.6), w = 2 + rnd() * 3;
      const lean = (rnd() - 0.5) * 40;
      const shade = 0.5 + rnd() * 0.55;
      const grad = g.createLinearGradient(0, s, 0, s - h);
      grad.addColorStop(0, `rgba(${Math.round(140 * shade)},${Math.round(150 * shade)},${Math.round(110 * shade)},1)`);
      grad.addColorStop(1, `rgba(${Math.round(255 * shade)},${Math.round(250 * shade)},${Math.round(200 * shade)},1)`);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x - w, s);
      g.quadraticCurveTo(x + lean * 0.3, s - h * 0.6, x + lean, s - h);
      g.quadraticCurveTo(x + lean * 0.3 + w * 0.3, s - h * 0.6, x + w, s);
      g.fill();
    }
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return new THREE.MeshStandardMaterial({ color: 0x8a8f5a, map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 });
}
