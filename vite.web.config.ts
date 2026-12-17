import { defineConfig, type Plugin } from 'vite';

/**
 * Build for publishing online: the 3D library (three.js) is not bundled but loaded from the
 * jsDelivr CDN through an import map, so the published files are only the game's own code.
 * Run with: npx vite build --config vite.web.config.ts
 */
const THREE = 'https://cdn.jsdelivr.net/npm/three@0.187.0/';

function importMap(): Plugin {
  return {
    name: 'stack-fort-import-map',
    transformIndexHtml: () => [
      {
        tag: 'script',
        attrs: { type: 'importmap' },
        children: JSON.stringify({ imports: { three: `${THREE}build/three.module.js`, 'three/addons/': `${THREE}examples/jsm/` } }),
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig({
  base: './',
  plugins: [importMap()],
  build: {
    outDir: 'dist',
    minify: false,
    rolldownOptions: { external: [/^three(\/.*)?$/] },
  },
});
