import { defineConfig, type Plugin } from 'vite';
import { networkInterfaces } from 'node:os';

/**
 * Phone controller relay. The phone page (pad.html) and the game page both hold the dev
 * server's live-reload socket; the phone sends 'ls:pad' messages and the game sends
 * 'ls:game' status back. This plugin just forwards each message to every open page.
 * /__ls/lan tells the game which address the phone should open.
 */
function phonePad(): Plugin {
  return {
    name: 'last-shelter-phone-pad',
    configureServer(server) {
      for (const ev of ['ls:pad', 'ls:game']) {
        server.ws.on(ev, (data) => server.ws.send(ev, data));
      }
      server.middlewares.use('/__ls/lan', (_req, res) => {
        const ips: string[] = [];
        for (const list of Object.values(networkInterfaces())) {
          for (const a of list ?? []) {
            if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) ips.push(a.address);
          }
        }
        // home Wi-Fi ranges first
        ips.sort((a, b) => Number(!a.startsWith('192.168.')) - Number(!b.startsWith('192.168.')));
        const port = server.config.server.port ?? 5273;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ urls: ips.map((ip) => `http://${ip}:${port}/pad.html`) }));
      });
    },
  };
}

export default defineConfig({
  plugins: [phonePad()],
  server: {
    port: 5273,
    strictPort: true,
    host: true, // listen on the home network so a phone can connect
  },
  build: {
    rollupOptions: { input: { main: 'index.html', pad: 'pad.html' } },
  },
});
