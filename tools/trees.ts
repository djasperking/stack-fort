/**
 * Dev-only: photographs a real scanned fir (Poly Haven fir_sapling, CC0), flat from the side, as the bough
 * picture the game's firs are built from, and shrinks the house surfaces (raw/polyhaven/tex).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const log = (s: string) => (document.getElementById('log')!.textContent += s + '\n');
const post = async (f: string, c: HTMLCanvasElement, type: string, k: number) => {
  const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), type, k));
  const r = await fetch('/__save?f=' + f, { method: 'POST', body: b });
  log(`${f} ${r.status} ${(b.size / 1024).toFixed(0)} KB`);
};
const show = (c: HTMLCanvasElement) => document.body.append(c);

async function bough() {
  const g = (await new GLTFLoader().loadAsync('/raw/polyhaven/fir_sapling/fir_sapling_1k.gltf')).scene;
  const firs = g.children.slice();
  firs.forEach((o) => {
    const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
    let n = 0;
    o.traverse((c) => (n += (c as THREE.Mesh).isMesh ? (c as THREE.Mesh).geometry.attributes.position.count : 0));
    log(`${o.name}: ${s.toArray().map((v) => v.toFixed(2))} ${n} points`);
  });
  const W = 512, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, W);
  const shot = (o: THREE.Object3D, flat: boolean) => {
    const s = new THREE.Scene();
    s.add(o);
    o.position.set(0, 0, 0);
    const b = new THREE.Box3().setFromObject(o), z = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    if (flat) s.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    else {
      s.add(new THREE.HemisphereLight(0xffffff, 0xb0b0a0, 3.1));
      const d = new THREE.DirectionalLight(0xffffff, 1.4);
      d.position.set(0.4, 1, 1);
      s.add(d);
    }
    const cam = new THREE.OrthographicCamera(-z.x / 2, z.x / 2, z.y / 2, -z.y / 2, 0, 20);
    cam.position.set(c.x, c.y, 10);
    r.setClearColor(0, 0);
    r.render(s, cam);
    const k = document.createElement('canvas');
    k.width = k.height = W;
    k.getContext('2d')!.drawImage(r.domElement, 0, 0);
    return k;
  };
  if (!location.search.includes('save')) {
    for (const o of firs) show(shot(o, false));
    return;
  }
  // several firs in one, turned about the stem: a full bough
  const o = new THREE.Group();
  for (const [i, turn] of [[0, 0], [0, 1.3], [0, 2.5], [1, 0.4], [2, 1.1], [2, 2.2], [1, 2]]) {
    const f = firs[i].clone(), h = new THREE.Box3().setFromObject(f).getSize(new THREE.Vector3()).y;
    f.scale.multiplyScalar(1.3 / h);
    f.position.set(0, 0, 0);
    o.add(new THREE.Group().add(f));
    o.children[o.children.length - 1].rotation.y = turn;
  }
  const col = shot(o, false), a = shot(o, true);
  // fill the gaps with the average green, so nothing dark bleeds in round the needles
  const cx = col.getContext('2d')!, px = cx.getImageData(0, 0, W, W), av = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < px.data.length; i += 4)
    if (px.data[i + 3] > 200) {
      for (let k = 0; k < 3; k++) av[k] += px.data[i + k];
      n++;
    }
  for (let i = 0; i < px.data.length; i += 4) {
    const f = px.data[i + 3] / 255;
    for (let k = 0; k < 3; k++) px.data[i + k] = px.data[i + k] * f + (av[k] / n) * (1 - f);
    px.data[i + 3] = 255;
  }
  cx.putImageData(px, 0, 0);
  const ax = a.getContext('2d')!;
  ax.globalCompositeOperation = 'destination-over';
  ax.fillStyle = '#000';
  ax.fillRect(0, 0, W, W);
  show(col);
  show(a);
  await post('fx/bough_col.jpg', col, 'image/jpeg', 0.88);
  await post('fx/bough_cut.jpg', a, 'image/jpeg', 0.85);
}

async function walls() {
  for (const [src, out] of [['clay_roof_tiles_02', 'rooftile'], ['grey_roof_tiles_02', 'roofgrey'], ['thatch_roof_angled', 'thatch'], ['white_rough_plaster', 'plaster']])
    for (const k of ['col', 'nrm', 'rgh']) {
      const im = new Image();
      im.src = `/raw/polyhaven/tex/${src}_${k}.jpg`;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = c.height = k === 'rgh' ? 256 : 512;
      const x = c.getContext('2d')!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, 0, 0, c.width, c.width);
      if (k === "col") show(c);
      if (location.search.includes('save')) await post(`fx/${out}_${k}.jpg`, c, 'image/jpeg', 0.85);
    }
}
(async () => {
  await bough();
  await walls();
  log('done');
})().catch((e) => log('ERROR ' + e));
