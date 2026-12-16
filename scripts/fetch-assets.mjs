// Downloads the game's free CC0 assets from Poly Haven (https://polyhaven.com) into public/assets.
// Run with:  npm run assets
// Files already present are skipped, so it is safe to run again.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '../src/data/assetList.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const UA = { 'User-Agent': 'last-shelter-asset-fetch' };

async function exists(p) { try { await access(p); return true; } catch { return false; } }
async function fetchJson(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
async function download(url, dest) {
  if (await exists(dest)) return 0;
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  return buf.length;
}

let total = 0;
for (const id of ASSETS.textures) {
  const f = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  for (const [map, name] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['arm', 'arm']]) {
    if (!f[map]) continue;
    total += await download(f[map]['1k'].jpg.url, join(ROOT, 'textures', id, `${name}.jpg`));
  }
  console.log('texture', id);
}
for (const id of ASSETS.models) {
  const f = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  const g = f.gltf['1k'].gltf;
  total += await download(g.url, join(ROOT, 'models', id, `${id}.gltf`));
  for (const [rel, inc] of Object.entries(g.include ?? {})) total += await download(inc.url, join(ROOT, 'models', id, rel));
  console.log('model', id);
}
{
  const f = await fetchJson(`https://api.polyhaven.com/files/${ASSETS.sky}`);
  total += await download(f.hdri['2k'].hdr.url, join(ROOT, 'sky', `${ASSETS.sky}.hdr`));
  console.log('sky', ASSETS.sky);
}
console.log(`Done. Downloaded ${(total / 1e6).toFixed(1)} MB.`);
