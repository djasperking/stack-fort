import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

/** a stamp of every model and picture, so a changed one gets a new address (see src/game/files.ts) */
const stamps: Record<string, string> = {};
for (const d of ['models', 'textures', 'fx'])
  for (const f of readdirSync(`public/${d}`)) if (/\.(glb|webp|jpg|png)$/.test(f)) stamps[`${d}/${f}`] = createHash('sha1').update(readFileSync(`public/${d}/${f}`)).digest('hex').slice(0, 8);

/** The build that goes online (npm run deploy). The 3D library is a file of its own, as it seldom changes. */
export default defineConfig({
  base: './',
  define: { __FILES__: JSON.stringify(stamps) },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules/ }] } } },
  },
});
