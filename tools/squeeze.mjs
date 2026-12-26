/**
 * Makes the 3D models small enough for a phone: fewer triangles, smaller pictures and packed
 * numbers (EXT_meshopt_compression). Reads the full-size files from raw/models (not in git; put
 * new ones from tools/convert.html there) and writes public/models.
 *   node tools/squeeze.mjs [name ...]      needs python with Pillow for the pictures
 */
import { readFileSync, writeFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
await Promise.all([E.ready, S.ready]);

const IN = 'raw/models/', OUT = 'public/models/', tmp = mkdtempSync(join(tmpdir(), 'squeeze-'));
/** [name, share of the triangles kept, how far the shape may move, widest picture] */
const RULES = [
  [/^worker/, 0.2, 0.02, 256], [/^p_/, 0.5, 0.012, 512], [/^(copz|zombieg)/, 0.55, 0.012, 512], [/^(warz|parasite)/, 0.42, 0.012, 512],
  [/^dog/, 0.8, 0.01, 512], [/^v_/, 0.38, 0.01, 512], [/^cannon/, 0.3, 0.01, 512], [/^gate/, 0.5, 0.008, 512], [/^fort/, 0.6, 0.008, 512],
  [/^(a_|f_)/, 1, 0, 512], [/^o_dutch/, 0.45, 0.008, 512], [/^o_/, 0.6, 0.01, 256],
];
const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function squeeze(file) {
  const [, keep, err, wide] = RULES.find(([r]) => r.test(file));
  const d = readFileSync(IN + file), jl = d.readUInt32LE(12), j = JSON.parse(d.subarray(20, 20 + jl)), bin = d.subarray(28 + jl);
  const read = (i) => {
    const a = j.accessors[i], T = TYPE[a.componentType], n = SIZE[a.type], v = j.bufferViews[a.bufferView], out = new T(a.count * n), w = T.BYTES_PER_ELEMENT, st = v.byteStride || w * n;
    const dv = new DataView(bin.buffer, bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0));
    const get = { 1: 'getUint8', 2: 'getUint16', 4: T === Float32Array ? 'getFloat32' : 'getUint32' }[w];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[get](k * st + c * w, true);
    return out;
  };
  const views = [], accs = [], chunks = [];
  let at = 0, soft = 0;
  const push = (buf) => {
    const o = at;
    chunks.push(buf, Buffer.alloc((4 - (buf.length % 4)) % 4));
    at += buf.length + ((4 - (buf.length % 4)) % 4);
    return o;
  };
  /** one list of numbers; bits: how exactly floats are kept */
  const put = (data, type, { bits = 0, index = false, normalized, plain } = {}) => {
    const n = SIZE[type], count = data.length / n, C = Number(Object.keys(TYPE).find((k) => data instanceof TYPE[k]));
    const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), stride = data.byteLength / count, a = { bufferView: views.length, componentType: C, count, type };
    if (normalized) a.normalized = true;
    if (C === 5126 && n < 5) {
      a.min = Array(n).fill(Infinity);
      a.max = Array(n).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        a.min[i % n] = Math.min(a.min[i % n], data[i]);
        a.max[i % n] = Math.max(a.max[i % n], data[i]);
      }
    }
    if (plain || (!index && stride % 4)) views.push({ buffer: 0, byteOffset: push(Buffer.from(raw)), byteLength: raw.length });
    else {
      const src = bits ? E.encodeFilterExp(data, count, stride, bits, 'SharedComponent') : raw, mode = index ? 'TRIANGLES' : 'ATTRIBUTES';
      const enc = Buffer.from(E.encodeGltfBuffer(src, count, stride, mode));
      const x = { buffer: 0, byteOffset: push(enc), byteLength: enc.length, byteStride: stride, count, mode };
      if (bits) x.filter = 'EXPONENTIAL';
      views.push({ buffer: 1, byteOffset: soft, byteLength: raw.length, ...(index ? {} : { byteStride: stride }), extensions: { EXT_meshopt_compression: x } });
      soft += raw.length + ((4 - (raw.length % 4)) % 4);
    }
    return accs.push(a) - 1;
  };

  let before = 0, after = 0;
  for (const m of j.meshes) for (const p of m.primitives) {
    const names = Object.keys(p.attributes), att = Object.fromEntries(names.map((n) => [n, read(p.attributes[n])]));
    let idx = Uint32Array.from(read(p.indices));
    const V = att.POSITION.length / 3;
    before += idx.length / 3;
    if (keep < 1 && idx.length > 150) {
      const x = new Float32Array(V * 5);
      for (let i = 0; i < V; i++) x.set([att.NORMAL[i * 3], att.NORMAL[i * 3 + 1], att.NORMAL[i * 3 + 2], att.TEXCOORD_0[i * 2], att.TEXCOORD_0[i * 2 + 1]], i * 5);
      [idx] = S.simplifyWithAttributes(idx, att.POSITION, 3, x, 5, [0.4, 0.4, 0.4, 1, 1], null, Math.floor((idx.length * keep) / 3) * 3, err);
    }
    after += idx.length / 3;
    // the order a graphics chip likes, and only the points still in use
    const [remap, used] = E.reorderMesh(idx, true, true);
    const out = {};
    for (const n of names) {
      if (n === 'TEXCOORD_1') continue;
      const a = j.accessors[p.attributes[n]], k = SIZE[a.type], src = att[n], to = new src.constructor(used * k);
      for (let i = 0; i < V; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < k; c++) to[remap[i] * k + c] = src[i * k + c];
      out[n] = put(to, a.type, { bits: src instanceof Float32Array ? { POSITION: 14, NORMAL: 8, TEXCOORD_0: 13 }[n] ?? 9 : 0, normalized: a.normalized });
    }
    p.attributes = out;
    p.indices = put(used < 65536 ? Uint16Array.from(idx) : idx, 'SCALAR', { index: true });
  }
  for (const s of j.skins ?? []) s.inverseBindMatrices = put(read(s.inverseBindMatrices), 'MAT4', { plain: true });
  // the horde is baked frame by frame when the game loads, so half the keys and only the used moves will do
  const horde = /^(copz|zombieg|warz|parasite)/.test(file), drop = /^copz|^warz|^para/.test(file) ? /Shamble|Punch|Crawl|Death2/ : /\|?Walk$|Punch|Crawl|Death$/;
  if (horde) j.animations = j.animations.filter((a) => !drop.test(a.name));
  // all keys of one kind lie together in one packed list
  const pools = new Map(), pool = (data, type, bits) => {
    const key = type + bits, p = pools.get(key) ?? pools.set(key, { type, bits, all: [], n: 0 }).get(key), n = SIZE[type], a = { bufferView: key, byteOffset: p.n * 4, componentType: 5126, count: data.length / n, type };
    if (n === 1) [a.min, a.max] = [[Math.min(...data)], [Math.max(...data)]];
    p.all.push(data);
    p.n += data.length;
    return accs.push(a) - 1;
  };
  const times = new Map(), REST = { rotation: [0, 0, 0, 1], translation: [0, 0, 0], scale: [1, 1, 1] };
  for (const a of j.animations ?? []) {
    const samplers = [], end = Math.max(...a.samplers.map((s) => j.accessors[s.input].max[0]));
    a.channels = a.channels.filter((c) => {
      const s = a.samplers[c.sampler], acc = j.accessors[s.output], n = SIZE[acc.type], path = c.target.path;
      let t = read(s.input), v = read(s.output);
      if (s.interpolation === 'CUBICSPLINE') throw new Error('curved keys');
      const rest = j.nodes[c.target.node][path] ?? REST[path];
      let still = true;
      for (let i = n; still && i < v.length; i++) if (Math.abs(v[i] - v[i % n]) > 1e-4) still = false;
      // a part that never moves from where it already is needs no keys at all
      if (still && path !== 'rotation' && rest.every((x, i) => Math.abs(x - v[i]) < 1e-3 * Math.max(1, Math.abs(x)))) return false;
      if (still) [t, v] = [Float32Array.of(0, end), Float32Array.from([...v.slice(0, n), ...v.slice(0, n)])];
      else if (horde && t.length > 12) {
        const on = [...t.keys()].filter((i) => i % 2 === 0 || i === t.length - 1);
        v = Float32Array.from(on.flatMap((i) => [...v.slice(i * n, i * n + n)]));
        t = Float32Array.from(on.map((i) => t[i]));
      }
      const key = t.join();
      if (!times.has(key)) times.set(key, pool(t, 'SCALAR', 20));
      c.sampler = samplers.push({ input: times.get(key), output: pool(v, acc.type, n === 4 ? 12 : 15), interpolation: s.interpolation }) - 1;
      return true;
    });
    a.samplers = samplers;
  }
  for (const [key, p] of pools) {
    const all = new Float32Array(p.n);
    let o = 0;
    for (const x of p.all) {
      all.set(x, o);
      o += x.length;
    }
    put(all, p.type, { bits: p.bits });
    accs.pop();
    delete views[views.length - 1].byteStride;
    for (const a of accs) if (a.bufferView === key) a.bufferView = views.length - 1;
  }
  const pics = (j.images ?? []).map((im, i) => {
    const v = j.bufferViews[im.bufferView], was = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), f = join(tmp, `${i}`);
    writeFileSync(f, was);
    return { im, was, f };
  });
  if (pics.length) {
    const r = spawnSync('python', ['-c', `from PIL import Image;import sys
w=${wide}
for f in sys.argv[1:]:
    x=Image.open(f);x=x.resize((w,round(x.size[1]*w/x.size[0])),Image.LANCZOS) if x.size[0]>w else x
    x.save(f+'.webp','WEBP',quality=82,method=6)`, ...pics.map((p) => p.f)]);
    if (r.status !== 0) throw new Error(`${file}: ${r.error ?? r.stderr}`);
  }
  for (const { im, was, f } of pics) {
    const now = readFileSync(f + '.webp'), use = now.length < was.length ? now : was;
    if (use === now) im.mimeType = 'image/webp';
    views.push({ buffer: 0, byteOffset: push(use), byteLength: use.length });
    im.bufferView = views.length - 1;
  }
  for (const t of j.textures ?? []) {
    const s = t.extensions?.EXT_texture_webp?.source ?? t.source;
    if (j.images[s].mimeType === 'image/webp') {
      delete t.source;
      t.extensions = { ...t.extensions, EXT_texture_webp: { source: s } };
    }
  }
  j.accessors = accs;
  j.bufferViews = views;
  j.buffers = [{ byteLength: at }, { byteLength: soft, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  const need = ['EXT_meshopt_compression', ...(j.textures?.some((t) => t.extensions?.EXT_texture_webp) ? ['EXT_texture_webp'] : [])];
  j.extensionsUsed = [...new Set([...(j.extensionsUsed ?? []), ...need])];
  j.extensionsRequired = [...new Set([...(j.extensionsRequired ?? []), ...need])];
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20), bh = Buffer.alloc(8);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + js.length + at, 8);
  head.writeUInt32LE(js.length, 12);
  head.write('JSON', 16);
  bh.writeUInt32LE(at, 0);
  bh.write('BIN\0', 4);
  const out = Buffer.concat([head, js, bh, ...chunks]);
  writeFileSync(OUT + file, out);
  console.log(file.padEnd(28), `${(d.length / 1024) | 0}K -> ${(out.length / 1024) | 0}K`, `triangles ${before} -> ${after}`);
  return [d.length, out.length];
}
const only = process.argv.slice(2), t = [0, 0];
for (const f of readdirSync(IN)) if (f.endsWith('.glb') && (!only.length || only.some((o) => f.startsWith(o)))) squeeze(f).forEach((x, i) => (t[i] += x));
console.log((t[0] / 1e6).toFixed(1), 'MB ->', (t[1] / 1e6).toFixed(1), 'MB');
