import { defineConfig, type Plugin } from 'vite';
import { networkInterfaces } from 'node:os';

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

export default defineConfig({
  plugins: [lanAddress()],
  server: { port: 5273, strictPort: true, host: true },
});
