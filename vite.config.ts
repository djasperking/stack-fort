import { defineConfig, type Plugin } from 'vite';
import { networkInterfaces } from 'node:os';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

/** /__lan tells the game which address a phone on the same Wi-Fi should open. */
function lanAddress(): Plugin {
  return {
    name: 'stack-fort-lan',
    configureServer(server) {
      server.middlewares.use('/__lan', (_req, res) => {
        const ips: string[] = [];
        for (const list of Object.values(networkInterfaces())) {
          for (const a of list ?? []) {
            if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) ips.push(a.address);
          }
        }
        ips.sort((a, b) => Number(!a.startsWith('192.168.')) - Number(!b.startsWith('192.168.')));
        const port = server.config.server.port ?? 5273;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ urls: ips.map((ip) => `http://${ip}:${port}/`) }));
      });
    },
  };
}

/**
 * Dev only: the asset converter (tools/convert.html) posts finished files here and they are
 * written into public/ (models into raw/, then run tools/squeeze.mjs). Only plain names under models/ and fx/ are accepted.
 */
function saveAsset(): Plugin {
  return {
    name: 'stack-fort-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save', (req, res) => {
        const f = new URL(req.url ?? '', 'http://x').searchParams.get('f') ?? '';
        if (req.method !== 'POST' || !/^(models|fx)\/[a-z0-9_]+\.(glb|png|jpg|webp)$/.test(f)) {
          res.statusCode = 400;
          res.end('bad');
          return;
        }
        const parts: Buffer[] = [];
        req.on('data', (c: Buffer) => parts.push(c));
        req.on('end', () => {
          // full-size models wait in raw/ for tools/squeeze.mjs
          const out = f.startsWith('models/') ? resolve('raw', f) : resolve(server.config.publicDir, f);
          mkdirSync(dirname(out), { recursive: true });
          writeFileSync(out, Buffer.concat(parts));
          res.end(String(Buffer.concat(parts).length));
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [lanAddress(), saveAsset()],
  server: { port: 5273, strictPort: true, host: true },
});
