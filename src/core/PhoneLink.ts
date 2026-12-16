/// <reference types="vite/client" />
import type { Game } from '../Game';
import type { GameStatus, PadMsg } from '../pad/protocol';

const STALE_MS = 2000;

/**
 * Receives a phone controller's input (see pad.html) and feeds it into Input as if it came
 * from the keyboard and mouse: stick -> analog movement, drag -> mouse look, buttons -> keys.
 * Sends a small status (health, weapon, prompt) back so the phone can show it.
 * Only works under the dev server, which relays the messages.
 */
export class PhoneLink {
  driver: string | null = null;
  private last = 0;
  private statusT = 0;

  constructor(private game: Game) {
    const hot = import.meta.hot;
    if (!hot) return;
    hot.on('ls:pad', (m: PadMsg) => this.receive(m));
    // show the address the phone should open on the start screen
    fetch('/__ls/lan').then((r) => r.json()).then((d: { urls: string[] }) => {
      if (!d.urls?.length) return;
      document.getElementById('phone-url')!.textContent = d.urls[0];
      document.getElementById('phone-hint')!.classList.remove('hidden');
    }).catch(() => {});
  }

  /** A phone sent input in the last two seconds. */
  get active() { return this.driver !== null && performance.now() - this.last < STALE_MS; }

  private receive(m: PadMsg) {
    const now = performance.now();
    if (this.driver && this.driver !== m.id && now - this.last < STALE_MS) return; // another phone has it
    if (this.driver !== m.id) {
      this.driver = m.id;
      this.game.ui.toast('Phone controller connected', '#9be37a');
    }
    this.last = now;
    const g = this.game, input = g.input;

    input.padMoveX = m.mx;
    input.padMoveY = m.my;
    input.mouseDX += m.lx;
    input.mouseDY += m.ly;
    input.padKeys.clear();
    input.padButtons.clear();
    for (const h of m.held) {
      if (h.startsWith('Mouse')) input.padButtons.add(Number(h.slice(5)));
      else input.padKeys.add(h);
    }
    for (const t of m.taps) {
      if (t === 'start') {
        g.sound.unlock();
        if (g.state === 'menu') { g.start(); g.setView('third', false); } // stick + drag-to-look suit the behind-the-player camera
        else if (g.health.dead) g.respawn();
        continue;
      }
      if (t === 'takeAll') { if (g.uiOpen === 'loot') g.ui.takeAll(); continue; }
      if (t.startsWith('Mouse')) input.click(Number(t.slice(5)));
      else input.tap(t);
    }
  }

  update(dt: number) {
    const hot = import.meta.hot;
    if (!hot) return;
    // the phone went quiet: let go of everything so the player doesn't keep running
    if (this.driver && performance.now() - this.last > 500) {
      const input = this.game.input;
      input.padMoveX = input.padMoveY = 0;
      input.padKeys.clear();
      input.padButtons.clear();
    }
    this.statusT -= dt;
    if (this.statusT > 0) return;
    this.statusT = 0.25;
    const g = this.game;
    const txt = (id: string) => document.getElementById(id)?.textContent?.trim() ?? '';
    const s: GameStatus = {
      state: g.health.dead ? 'dead' : g.state,
      hp: g.health.health,
      stamina: g.health.stamina,
      weapon: txt('weapon-name'),
      ammo: /\d/.test(txt('weapon-ammo')) ? txt('weapon-ammo').replace(/\s+/g, '') : '',
      panel: g.uiOpen,
      crouching: g.player.crouching,
      sprinting: g.player.sprinting,
      prompt: txt('prompt'),
      vehicle: g.vehicles?.driving?.kind ?? null,
      driver: this.active ? this.driver : null,
    };
    hot.send('ls:game', s);
  }
}
