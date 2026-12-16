import type { Game } from '../Game';
import type { Station, StationKind } from '../world/World';
import { RECIPES, type Recipe, type CraftStation } from '../data/recipes';
import { item } from '../data/items';

/**
 * The camp: using the workbench and campfire (they open the crafting tab),
 * sleeping at the bedroll, and crafting itself.
 */
export class InteractSystem {
  target: Station | null = null;
  /** 0..1 while the sleep fade plays. */
  sleepT = -1;
  private sleepHours = 0;
  private slept = 0;

  constructor(private game: Game) {}

  /** Station of this kind within reach (4 m), if any. */
  near(kind: StationKind, reach = 4): Station | null {
    const p = this.game.player.pos;
    return this.game.world.stations.find((s) => s.kind === kind && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < reach) ?? null;
  }

  canUseStation(station: CraftStation) { return station === 'hand' || !!this.near(station); }

  /** How many times a recipe can be made from what's in the backpack. */
  craftable(r: Recipe): number {
    return Math.min(...r.inputs.map((i) => Math.floor(this.game.inv.count(i.id) / i.qty)));
  }

  craft(r: Recipe): boolean {
    const g = this.game;
    if (!this.canUseStation(r.station)) { g.ui.toast(`You need to be at a ${r.station} for that.`, '#ff8a65'); return false; }
    if (this.craftable(r) < 1) { g.ui.toast('Missing materials.', '#ff8a65'); return false; }
    // check the result will fit once the inputs are used up
    const freed = r.inputs.reduce((s, i) => s + item(i.id).weight * i.qty, 0);
    const added = item(r.output).weight * r.qty;
    if (g.inv.weight - freed + added > g.inv.capacity + 1e-6) { g.ui.toast('Too heavy to carry the result.', '#ff8a65'); return false; }
    for (const i of r.inputs) g.inv.remove(i.id, i.qty);
    g.inv.add(r.output, r.qty);
    g.combat.autoEquip();
    g.sound.rummage();
    g.noise(g.player.pos, r.station === 'workbench' ? 6 : 2.5, true);
    g.ui.toast(`Made ${r.qty > 1 ? r.qty + '× ' : ''}${r.label ?? item(r.output).name}`, '#9be37a');
    return true;
  }

  recipesFor(station: CraftStation | 'all'): Recipe[] {
    return station === 'all' ? RECIPES : RECIPES.filter((r) => r.station === station);
  }

  interrupt() {
    if (this.sleepT >= 0) {
      this.sleepT = -1;
      this.game.ui.fade(0);
      this.game.ui.toast(`Woken up after ${this.slept.toFixed(1)} h!`, '#ff6b5a');
    }
  }

  get sleeping() { return this.sleepT >= 0; }

  private trySleep() {
    const g = this.game;
    const h = g.health;
    const threat = g.zombies.zombies.some((z) => z.alive && (z.state === 'chase' || z.state === 'investigate') &&
      Math.hypot(z.pos.x - g.player.pos.x, z.pos.z - g.player.pos.z) < 30);
    if (threat) { g.ui.toast("You can't sleep with zombies this close.", '#ff8a65'); return; }
    if (h.bleeding) { g.ui.toast('Stop the bleeding before you sleep.', '#ff8a65'); return; }
    const toMorning = g.day.isNight ? g.day.hoursUntil(7) : 0;
    const toRested = (100 - h.rest) / 14;
    const hours = Math.min(9, Math.max(toMorning, toRested));
    if (hours < 0.75) { g.ui.toast("You're not tired."); return; }
    this.sleepHours = hours;
    this.slept = 0;
    this.sleepT = 0;
    g.player.flashlightOn = false;
  }

  update(dt: number) {
    const g = this.game;
    if (this.sleepT >= 0) {
      // time rushes by over 3 seconds while the screen goes dark
      const step = Math.min(dt / 3, 1 - this.sleepT);
      this.sleepT += step;
      const hrs = this.sleepHours * step;
      g.day.advance(hrs);
      g.health.sleep(hrs);
      this.slept += hrs;
      g.ui.fade(Math.min(1, Math.sin(this.sleepT * Math.PI) * 2.2));
      if (this.sleepT >= 1) {
        this.sleepT = -1;
        g.ui.fade(0);
        g.ui.toast(`Slept ${this.slept.toFixed(1)} h. ${g.day.label}`, '#9be37a');
      }
      return;
    }
    this.target = null;
    if (g.health.dead || g.uiOpen || g.loot.target) return;
    const p = g.player.pos;
    let best = 2.3;
    for (const s of g.world.stations) {
      const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);
      if (d < best) { best = d; this.target = s; }
    }
    if (this.target && g.input.pressed('KeyE')) {
      if (this.target.kind === 'bed') this.trySleep();
      else g.openCrafting(this.target.kind);
    }
  }

  prompt(): string | null {
    const t = this.target;
    if (!t || this.game.uiOpen) return null;
    if (t.kind === 'bed') return `[E] Sleep <span class="dim">(rest ${Math.round(this.game.health.rest)}%)</span>`;
    if (t.kind === 'workbench') return '[E] Use Workbench <span class="dim">(craft and repair)</span>';
    return '[E] Use Campfire <span class="dim">(cook and boil water)</span>';
  }
}
