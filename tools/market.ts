/**
 * Dev-only: makes the fish, shark and road vehicles. Open tools/market.html (?save to write the files).
 *  - fish: Sherman Denton's 1896 plates (public domain, raw/fishpics) wrapped round rounded bodies; the
 *    sturgeon's picture is a side view of a CC-BY model
 *  - shark and vehicles: CC-BY models from raw/objaverse, joined into a few meshes with one picture sheet each
 * Sources and authors are in public/models/CREDITS.txt.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const q = new URLSearchParams(location.search), only = q.get('only')?.split(',');
const log = (s: string) => (document.getElementById('log')!.textContent += s + '\n');
const L = new GLTFLoader();
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });

function shot(o: THREE.Object3D, from: [number, number, number], name: string) {
  r.setSize(400, 250);
  r.setClearColor(0x7f9db0, 1);
  const s = new THREE.Scene();
  s.add(o, new THREE.HemisphereLight(0xffffff, 0x99a0aa, 2.4));
  const d = new THREE.DirectionalLight(0xffffff, 2.4);
  d.position.set(3, 6, 4);
  s.add(d);
  const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), k = b.getSize(new THREE.Vector3()).length();
  const cam = new THREE.PerspectiveCamera(30, 1.6, k / 100, k * 10);
  cam.position.copy(c).add(new THREE.Vector3(...from).normalize().multiplyScalar(k * 1.6));
  cam.lookAt(c);
  r.render(s, cam);
  const e = document.createElement('div'), i = new Image();
  e.style.cssText = 'display:inline-block';
  i.src = r.domElement.toDataURL('image/jpeg');
  e.append(i, document.createElement('br'), name);
  document.body.append(e);
}
async function save(f: string, o: THREE.Object3D) {
  const b = (await new GLTFExporter().parseAsync(o, { binary: true })) as ArrayBuffer;
  if (q.has('save')) await fetch('/__save?f=models/' + f, { method: 'POST', body: b });
  log(`${f} ${(b.byteLength / 1024).toFixed(0)} KB`);
}
const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, x: c.getContext('2d', { willReadFrequently: true })! };
};
const sheet = (c: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.userData.mimeType = 'image/webp';
  return t;
};

/* ------------------------------------------------------------------ fish */

const CW = 512, CH = 256;
/** cut the fish out of its white page: the biggest thing on it, head turned to the right */
function cutOut(im: HTMLImageElement) {
  const w = im.naturalWidth, h = im.naturalHeight, { c, x } = canvas(w, h);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, w, h), p = d.data, page = new Uint8Array(w * h), todo: number[] = [];
  const white = (i: number) => Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]) > 238;
  for (let i = 0; i < w; i++) todo.push(i, i + (h - 1) * w);
  for (let i = 0; i < h; i++) todo.push(i * w, i * w + w - 1);
  while (todo.length) {
    const i = todo.pop()!;
    if (i < 0 || i >= w * h || page[i] || !white(i)) continue;
    page[i] = 1;
    if (i % w) todo.push(i - 1);
    if (i % w < w - 1) todo.push(i + 1);
    todo.push(i - w, i + w);
  }
  const lab = new Int32Array(w * h);
  let best = 0, bn = 0, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (page[s] || lab[s]) continue;
    id++;
    let n = 0;
    todo.push(s);
    while (todo.length) {
      const i = todo.pop()!;
      if (i < 0 || i >= w * h || page[i] || lab[i]) continue;
      lab[i] = id;
      n++;
      if (i % w) todo.push(i - 1);
      if (i % w < w - 1) todo.push(i + 1);
      todo.push(i - w, i + w);
    }
    if (n > bn) [best, bn] = [id, n];
  }
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < w * h; i++) {
    if (lab[i] !== best) p[i * 4 + 3] = 0;
    else {
      x0 = Math.min(x0, i % w);
      x1 = Math.max(x1, i % w);
      y0 = Math.min(y0, Math.floor(i / w));
      y1 = Math.max(y1, Math.floor(i / w));
    }
  }
  x.putImageData(d, 0, 0);
  const o = canvas(x1 - x0 + 1, y1 - y0 + 1);
  o.x.translate(o.c.width, 0);
  o.x.scale(-1, 1);
  o.x.drawImage(c, -x0, -y0);
  return o.c;
}

/** the sturgeon (and anything else in 3D) seen flat from the side, head to the right */
async function sideOf(f: string) {
  const g = (await L.loadAsync(`/raw/objaverse/${f}.glb`)).scene, b = new THREE.Box3().setFromObject(g), z = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  r.setSize(960, Math.round((960 * z.y) / z.z));
  r.setClearColor(0, 0);
  const s = new THREE.Scene();
  s.add(g, new THREE.HemisphereLight(0xffffff, 0xbfc4c8, 3.4));
  const d = new THREE.DirectionalLight(0xffffff, 1.6);
  d.position.set(-2, 2, 0.5);
  s.add(d);
  const cam = new THREE.OrthographicCamera(-z.z / 2, z.z / 2, z.y / 2, -z.y / 2, 0, 10);
  cam.position.set(c.x - 5, c.y, c.z);
  cam.lookAt(c);
  r.render(s, cam);
  const o = canvas(r.domElement.width, r.domElement.height);
  o.x.drawImage(r.domElement, 0, 0);
  return o.c;
}

async function fish() {
  const cells: [string, HTMLCanvasElement, string][] = [];
  for (const n of ['roach', 'trout', 'salmon', 'pike']) {
    const im = new Image();
    im.src = `/raw/fishpics/${n}.png`;
    await im.decode();
    cells.push([n, cutOut(im), n === 'roach' ? 'brightness(0.95) contrast(1.2) saturate(0.9)' : 'brightness(0.86) contrast(1.3) saturate(1.9)']);
  }
  cells.push(['sturgeon', await sideOf('sturgeon'), 'contrast(1.15)']);
  cells.push(['smoked', cells[2][1], 'sepia(0.9) saturate(2.4) hue-rotate(-12deg) brightness(0.95)']);
  const S = canvas(CW * 2, CH * 4), root = new THREE.Group();
  const boxes: { n: string; ox: number; oy: number; w: number; h: number }[] = [];
  cells.forEach(([n, c, filter], i) => {
    const w = CW - 12, h = Math.round((w * c.height) / c.width), ox = (i % 2) * CW + 6, oy = Math.floor(i / 2) * CH + Math.round((CH - h) / 2);
    S.x.filter = filter;
    // a wide blurred copy underneath, so edges never pick up the page
    S.x.drawImage(c, ox, oy, w, h);
    boxes.push({ n, ox, oy, w, h });
  });
  S.x.filter = 'none';
  const mat = new THREE.MeshStandardMaterial({ map: sheet(S.c), roughness: 0.42, metalness: 0.05, alphaTest: 0.5, side: THREE.DoubleSide });
  mat.name = 'fish';
  const A = S.x.getImageData(0, 0, S.c.width, S.c.height).data, at = (x: number, y: number) => A[(y * S.c.width + x) * 4 + 3] > 128;
  for (const { n, ox, oy, w, h } of boxes) {
    // how far each point is from the outline (two sweeps)
    const D = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) D[y * w + x] = at(ox + x, oy + y) ? 1e4 : 0;
    const go = (x: number, y: number, dx: number, dy: number, c: number) => {
      const X = x + dx, Y = y + dy, v = X < 0 || Y < 0 || X >= w || Y >= h ? 0 : D[Y * w + X];
      if (v + c < D[y * w + x]) D[y * w + x] = v + c;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const [a, b, c] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.41], [1, -1, 1.41]]) go(x, y, a, b, c);
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) for (const [a, b, c] of [[1, 0, 1], [0, 1, 1], [1, 1, 1.41], [-1, 1, 1.41]]) go(x, y, a, b, c);
    const deep = D.reduce((a, b) => Math.max(a, b), 0);
    const COLS = 20, ROWS = 7, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= COLS; i++) {
        const x = Math.min(w - 1, Math.round((i / COLS) * (w - 1)));
        let t = 0, b = h - 1;
        while (t < h - 1 && !at(ox + x, oy + t)) t++;
        while (b > t && !at(ox + x, oy + b)) b--;
        if (t >= h - 1) t = b = Math.round(h / 2);
        for (let j = 0; j <= ROWS; j++) {
          const y = Math.round(t + ((b - t) * (0.5 - 0.5 * Math.cos((j / ROWS) * Math.PI)))), e = D[y * w + x] / deep;
          // full in the body, paper-thin in the fins
          const z = j === 0 || j === ROWS ? 0 : (Math.sqrt(1 - (1 - Math.min(1, e)) ** 2) * Math.min(1, e * 2.4) * deep * 0.72) / w;
          pos.push(x / w - 0.5, (h / 2 - y) / w, side * z);
          uv.push((ox + x + 0.5) / S.c.width, (oy + y + 0.5) / S.c.height);
        }
      }
      for (let i = 0; i < COLS; i++)
        for (let j = 0; j < ROWS; j++) {
          const a = base + i * (ROWS + 1) + j, b2 = a + ROWS + 1;
          if (side > 0) idx.push(a, a + 1, b2, b2, a + 1, b2 + 1);
          else idx.push(a, b2, a + 1, b2, b2 + 1, a + 1);
        }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g = mergeVertices(g, 1e-5);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.name = n;
    root.add(m);
    log(`${n}: ${g.index!.count / 3} triangles, ${(h / w).toFixed(2)} high`);
    shot(m.clone(), [0.5, 1.1, 1.3], n);
  }
  document.body.append(S.c);
  await save('f_fish.glb', root);
}

async function shark() {
  const g = (await L.loadAsync('/raw/objaverse/white.glb')).scene;
  g.updateMatrixWorld(true);
  let src!: THREE.Mesh;
  g.traverse((o) => (o as THREE.Mesh).isMesh && (src = o as THREE.Mesh));
  // frozen in its swimming pose
  const geo = src.geometry.clone(), P = geo.attributes.position, v = new THREE.Vector3();
  const flat = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) src.getVertexPosition(i, v).applyMatrix4(src.matrixWorld).toArray(flat, i * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(flat, 3));
  geo.computeVertexNormals();
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
  geo.rotateY(Math.PI / 2 * Number(q.get('turn') ?? -1));
  geo.computeBoundingBox();
  const b = geo.boundingBox!, z = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -c.y, -c.z).scale(1 / z.x, 1 / z.x, 1 / z.x);
  const im = (src.material as THREE.MeshStandardMaterial).map!.image as ImageBitmap, s = canvas(512, 512);
  s.x.drawImage(im, 0, 0, 512, 512);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: sheet(s.c), roughness: 0.5 }));
  m.name = 'shark';
  shot(m.clone(), [0.4, 1.1, 1.3], 'shark (nose should be right)');
  await save('f_shark.glb', m);
}

/* ------------------------------------------------------------------ vehicles */

interface V { turn: number; paint: RegExp; glass: RegExp; drop: RegExp; wheel: RegExp; box?: RegExp; cab?: RegExp }
const INSIDE = /interior|inner|doorcard|steering|gearknob|dashboard|seats|engine|numberplate|badge|decals|cargobox_inner|glass_turn|headlights_glass|brakelights_glass|turnsignals_glass|stoplights|stioplights|turnsignal_glass|reverselights|spare/i;
const CARS: Record<string, V> = {
  lct95: { turn: 0, paint: /bodycolor/, glass: /GLASS_CLEAN/, drop: INSIDE, wheel: /^wheel/i, box: /cargo/i, cab: /^(body_|windshield|headlights|sweepers|door_|bottom_ucb|bumper_front|grill|sidemirror)/i },
  lct07: { turn: Math.PI, paint: /^BODY_BODY/, glass: /^GLASS/, drop: /interior|LIGHTS_GLASS/, wheel: /^wheel/i },
  french: { turn: Math.PI, paint: /^$/, glass: /^glass/, drop: /void|decals/, wheel: /^wheel/i },
  semi: { turn: Math.PI / 2, paint: /^(front_mat|middle|back_mat|mud_guards|boxes)/i, glass: /^$/, drop: /stupids|mini_lights|top_lights/i, wheel: /^wheel/i },
  pickup: { turn: Math.PI, paint: /_body_0$|body_body/i, glass: /GLASS_CLEAN/, drop: INSIDE, wheel: /^wheel/i },
};
async function cars() {
  for (const [n, C] of Object.entries(CARS)) {
    if (only && !only.includes(n)) continue;
    const g = (await L.loadAsync(`/raw/objaverse/${n}.glb`)).scene;
    g.rotation.y += C.turn;
    g.updateMatrixWorld(true);
    const all: THREE.Mesh[] = [];
    g.traverse((o) => (o as THREE.Mesh).isMesh && !C.drop.test(o.name) && all.push(o as THREE.Mesh));
    const box = new THREE.Box3();
    for (const m of all) if (!/mirror/i.test(m.name)) box.expandByObject(m);
    const z = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), k = 1 / z.x;
    // one sheet: a square for each picture, a small patch for each plain colour
    const pics = new Map<string, number>(), S = canvas(1024, 1024), std = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;
    const keyOf = (m: THREE.Mesh) => (std(m).map ? std(m).map!.source.uuid : '') + std(m).color.getHexString();
    const rest = all.filter((m) => !C.paint.test(m.name) && !C.glass.test(m.name));
    for (const m of rest) if (!pics.has(keyOf(m))) pics.set(keyOf(m), pics.size);
    const G = Math.ceil(Math.sqrt(pics.size)), cell = 1024 / G;
    for (const m of rest) {
      const i = pics.get(keyOf(m))!, X = (i % G) * cell, Y = Math.floor(i / G) * cell, map = std(m).map;
      S.x.globalCompositeOperation = 'source-over';
      S.x.fillStyle = '#' + (n === 'semi' && !/wheel/i.test(m.name) ? 'b4bac0' : std(m).color.getHexString());
      S.x.fillRect(X, Y, cell, cell);
      if (map) {
        S.x.globalCompositeOperation = 'multiply';
        S.x.drawImage(map.image as ImageBitmap, X, Y, cell, cell);
      }
    }
    const geoOf = (m: THREE.Mesh) => {
      let e = m.geometry.clone();
      for (const a of Object.keys(e.attributes)) if (!['position', 'normal', 'uv'].includes(a)) e.deleteAttribute(a);
      if (e.index) e = e.toNonIndexed() as typeof e;
      e.applyMatrix4(m.matrixWorld).translate(-mid.x, -box.min.y, -mid.z).scale(k, k, k);
      if (!e.attributes.uv) e.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(e.attributes.position.count * 2), 2));
      const uv = e.attributes.uv, i = pics.get(keyOf(m));
      if (i !== undefined) for (let v = 0; v < uv.count; v++) {
        const fr = (t: number) => THREE.MathUtils.clamp(t < 0 || t > 1 ? t - Math.floor(t) : t, 0.004, 0.996);
        uv.setXY(v, ((i % G) + fr(uv.getX(v))) / G, (Math.floor(i / G) + fr(uv.getY(v))) / G);
      }
      return e;
    };
    const M = {
      paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.15 }),
      rest: new THREE.MeshStandardMaterial({ map: sheet(S.c), roughness: 0.6, metalness: 0.1 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1e2a38, roughness: 0.08, metalness: 0.6 }),
    };
    // the French van's body is a picture: painted by tinting it
    const root = new THREE.Group(), parts = new Map<string, THREE.BufferGeometry[]>();
    const put = (key: string, e: THREE.BufferGeometry) => parts.set(key, [...(parts.get(key) ?? []), e]);
    const wheels = new Map<string, THREE.BufferGeometry[]>();
    for (const m of all) {
      const e = geoOf(m);
      if (C.wheel.test(m.name)) {
        const w = /^wheel_([a-z]+_[a-z]_\d|[a-z]_[a-z]|[a-z0-9]+)/i.exec(m.name)![1];
        wheels.set(w, [...(wheels.get(w) ?? []), e]);
        continue;
      }
      const where = C.box?.test(m.name) ? 'box' : C.cab?.test(m.name) ? 'cab' : C.cab ? 'frame' : 'body';
      put(`${where}_${C.paint.test(m.name) || (n === 'french' && /^body/.test(m.name)) ? (n === 'french' ? 'tint' : 'paint') : C.glass.test(m.name) ? 'glass' : 'rest'}`, e);
    }
    const mesh = (name: string, list: THREE.BufferGeometry[], mt: THREE.Material) => {
      const o = new THREE.Mesh(mergeVertices(mergeGeometries(list)!, 1e-5), mt);
      o.name = name;
      root.add(o);
      return o;
    };
    for (const [key, list] of parts) mesh(key, list, key.endsWith('glass') ? M.glass : key.endsWith('paint') ? M.paint : M.rest);
    for (const [w, list] of wheels) {
      const e = mergeGeometries(list)!;
      e.computeBoundingBox();
      const c = e.boundingBox!.getCenter(new THREE.Vector3());
      const o = mesh(`wheel_${w.toLowerCase()}`, [e.translate(-c.x, -c.y, -c.z)], M.rest);
      o.position.copy(c);
    }
    let t = 0;
    root.traverse((o) => (t += (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.index!.count / 3 : 0));
    log(`${n}: ${Math.round(t)} triangles, high ${(z.y * k).toFixed(3)}, wide ${(z.z * k).toFixed(3)}; ${root.children.map((c) => c.name + (c.name.startsWith('wheel') ? `@${c.position.toArray().map((v) => v.toFixed(3))}` : '')).join(' ')}`);
    shot(root.clone(), [1.1, 0.6, 1], n);
    await save(`v_${n}.glb`, root);
  }
}
(async () => {
  if (!only || only.includes('fish')) await fish();
  if (!only || only.includes('shark')) await shark();
  await cars();
  log('done');
})().catch((e) => log('ERROR ' + (e.stack ?? e)));
