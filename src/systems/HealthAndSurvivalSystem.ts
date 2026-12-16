import type { Game } from '../Game';
import { item } from '../data/items';

/** Needs drain per in-game hour (a game hour is one real minute). */
const DRAIN = { food: 4, water: 6, rest: 5 };
const SLEEP_DRAIN = { food: 2, water: 3 };
const REST_PER_SLEEP_HOUR = 14;

export interface Condition { label: string; tone: 'warn' | 'bad'; hint: string }

/**
 * Health, stamina and the survival needs: food, water, rest.
 * Injuries: bleeding (drains health until bandaged), sprained ankle (slow, no
 * sprinting until splinted or healed) and infection (from bites, raw meat and
 * dirty water; becomes a fever, then drains health).
 */
export class HealthAndSurvivalSystem {
  maxHealth = 100;
  health = 100;
  stamina = 100;
  /** When stamina hits zero you're winded and can't sprint until it recovers a bit. */
  exhausted = false;
  private regenDelay = 0;
  /** 0..1 flash amount for the damage vignette. */
  hurtFlash = 0;
  dead = false;
  deathCause = '';

  food = 85;
  water = 80;
  rest = 90;
  bleeding = false;
  private bleedT = 0;
  /** Game hours left until a sprain heals by itself (0 = not sprained). */
  sprain = 0;
  /** 0..100 */
  infection = 0;
  private warnT = 20;

  constructor(private game: Game) {}

  reset() {
    this.health = this.maxHealth;
    this.food = 85; this.water = 80; this.rest = 90;
    this.bleeding = false; this.sprain = 0; this.infection = 0;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.dead = false;
    this.deathCause = '';
    this.hurtFlash = 0;
    this.warnT = 20;
  }

  /** Tiredness caps how much stamina you can have. */
  get maxStamina(): number { return this.rest < 8 ? 40 : this.rest < 25 ? 70 : 100; }
  get sprained() { return this.sprain > 0; }
  get fever() { return this.infection >= 50; }

  /** Current problems, worst first, with what to do about them. */
  conditions(): Condition[] {
    const out: Condition[] = [];
    if (this.bleeding) out.push({ label: 'Bleeding', tone: 'bad', hint: 'Losing health. Use a bandage, rag bandage, disinfectant or first aid kit.' });
    if (this.infection >= 100) out.push({ label: 'Severe infection', tone: 'bad', hint: 'Losing health. Take antibiotics now.' });
    if (this.food <= 0) out.push({ label: 'Starving', tone: 'bad', hint: 'Losing health. Eat something.' });
    if (this.water <= 0) out.push({ label: 'Dehydrated', tone: 'bad', hint: 'Losing health. Drink something.' });
    if (this.rest < 8) out.push({ label: 'Exhausted', tone: 'bad', hint: 'Stamina capped at 40. Sleep at a bedroll or drink coffee.' });
    if (this.infection < 100 && this.fever) out.push({ label: 'Fever', tone: 'bad', hint: 'Infection is spreading and stamina recovers slowly. Take antibiotics or disinfectant.' });
    if (this.sprained) out.push({ label: 'Sprained ankle', tone: 'warn', hint: `Slower and can't sprint. Use a splint, or wait about ${Math.ceil(this.sprain)} h.` });
    if (this.infection > 0 && !this.fever) out.push({ label: 'Infected wound', tone: 'warn', hint: 'Infection grows over time. Use disinfectant or antibiotics.' });
    if (this.food > 0 && this.food < 20) out.push({ label: 'Hungry', tone: 'warn', hint: 'Stamina recovers slower. Eat something.' });
    if (this.water > 0 && this.water < 20) out.push({ label: 'Thirsty', tone: 'warn', hint: 'Stamina recovers slower. Drink something.' });
    if (this.rest >= 8 && this.rest < 25) out.push({ label: 'Tired', tone: 'warn', hint: 'Stamina capped at 70. Sleep at a bedroll or drink coffee.' });
    return out;
  }

  /** Spend stamina; returns false (and spends nothing) if there isn't enough. */
  spend(amount: number, allowPartial = false): boolean {
    if (this.stamina < amount && !allowPartial) return false;
    this.stamina = Math.max(0, this.stamina - amount);
    this.regenDelay = 0.9;
    if (this.stamina <= 0) this.exhausted = true;
    return true;
  }

  drain(perSecond: number, dt: number) {
    this.stamina = Math.max(0, this.stamina - perSecond * dt);
    this.regenDelay = 0.6;
    if (this.stamina <= 0) this.exhausted = true;
  }

  damage(amount: number, cause = 'Killed by the dead') {
    if (this.dead) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.35 + amount / 40);
    this.game.sound.hurt();
    this.game.cam.shake(0.25 + amount / 60);
    this.game.loot.interrupt();
    this.game.interact.interrupt();
    if (this.health <= 0) this.die(cause);
  }

  /** A zombie's hit: damage plus a chance of bleeding, a bite infection, or a sprain. */
  zombieHit(amount: number) {
    this.damage(amount);
    this.game.player.hurt();
    if (this.dead) return;
    if (!this.bleeding && Math.random() < 0.3) {
      this.bleeding = true;
      this.bleedT = 0;
      this.game.ui.toast('You are bleeding! Use a bandage.', '#ff6b5a');
    }
    if (Math.random() < 0.14) {
      const was = this.infection;
      this.infection = Math.min(100, this.infection + 12 + Math.random() * 13);
      if (was === 0) this.game.ui.toast('Bitten. The wound looks infected.', '#e0b84f');
    }
    if (!this.sprained && Math.random() < 0.08) { this.sprain = 4; this.game.ui.toast('You twisted your ankle.', '#e0b84f'); }
  }

  /** A hard landing (falling speed in m/s). */
  landed(speed: number) {
    if (speed < 11) return;
    this.damage(Math.round((speed - 10) * 6), 'Fell');
    if (!this.dead && !this.sprained) { this.sprain = 4; this.game.ui.toast('You twisted your ankle.', '#e0b84f'); }
  }

  private die(cause: string) {
    if (this.dead) return;
    this.health = 0;
    this.dead = true;
    this.deathCause = cause;
    this.game.onPlayerDeath();
  }

  /** Slow health loss from needs and injuries (no screen shake). */
  private wither(amount: number, cause: string) {
    if (this.dead) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) this.die(cause);
  }

  heal(amount: number) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  restoreStamina(amount: number) {
    this.stamina = Math.min(this.maxStamina, this.stamina + amount);
    if (this.stamina > 25) this.exhausted = false;
  }

  /** Would using this item do anything right now? Returns why not, or null if it helps. */
  whyUseless(id: string): string | null {
    const d = item(id);
    const helps =
      (d.heal && this.health < this.maxHealth) || (d.staminaBoost && this.stamina < this.maxStamina - 5) ||
      (d.food && d.food > 0 && this.food < 97) || (d.water && d.water > 0 && this.water < 97) || (d.rest && this.rest < 97) ||
      (d.stopsBleeding && this.bleeding) || (d.fixesSprain && this.sprained) || (d.infection && d.infection < 0 && this.infection > 0);
    return helps ? null : `You don't need ${d.name} right now.`;
  }

  /** Apply an item's effects. */
  apply(id: string) {
    const d = item(id);
    if (d.heal) this.heal(d.heal);
    if (d.food) this.food = Math.max(0, Math.min(100, this.food + d.food));
    if (d.water) this.water = Math.max(0, Math.min(100, this.water + d.water));
    if (d.rest) this.rest = Math.min(100, this.rest + d.rest);
    if (d.staminaBoost) this.restoreStamina(d.staminaBoost);
    if (d.stopsBleeding) this.bleeding = false;
    if (d.fixesSprain) this.sprain = 0;
    if (d.infection && d.infection < 0) this.infection = Math.max(0, this.infection + d.infection);
    else if (d.infection && Math.random() < 0.6) {
      // risky food or water: usually makes you sick
      this.infection = Math.min(100, this.infection + d.infection);
      this.game.ui.toast('That made you feel sick.', '#e0b84f');
    }
  }

  /** Sleep for some game hours: needs drain slowly, rest refills, sprains heal. */
  sleep(hours: number) {
    this.food = Math.max(0, this.food - SLEEP_DRAIN.food * hours);
    this.water = Math.max(0, this.water - SLEEP_DRAIN.water * hours);
    this.rest = Math.min(100, this.rest + REST_PER_SLEEP_HOUR * hours);
    this.sprain = Math.max(0, this.sprain - hours * 1.5);
    if (!this.bleeding) this.heal(hours * 2.5);
    if (this.infection > 0) this.infection = Math.min(100, this.infection + hours * 2);
    this.stamina = this.maxStamina;
    this.exhausted = false;
  }

  update(dt: number) {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.2);
    if (this.dead) return;
    const hours = dt * this.game.day.hoursPerSecond;

    // needs
    this.food = Math.max(0, this.food - DRAIN.food * hours);
    this.water = Math.max(0, this.water - DRAIN.water * hours * (this.game.player.sprinting ? 2 : 1));
    this.rest = Math.max(0, this.rest - DRAIN.rest * hours);
    if (this.food <= 0) this.wither(0.25 * dt, 'Starved');
    if (this.water <= 0) this.wither(0.35 * dt, 'Died of thirst');

    // injuries
    if (this.bleeding) {
      this.wither(0.8 * dt, 'Bled out');
      this.bleedT += dt;
      if (this.bleedT > 90) { this.bleeding = false; this.game.ui.toast('The bleeding stopped on its own.'); }
    }
    if (this.sprain > 0) {
      this.sprain = Math.max(0, this.sprain - hours);
      if (this.sprain === 0) this.game.ui.toast('Your ankle feels better.', '#9be37a');
    }
    if (this.infection > 0) {
      this.infection = Math.min(100, this.infection + 2 * hours);
      if (this.infection >= 100) this.wither(0.3 * dt, 'Succumbed to infection');
    }

    // stamina
    if (this.stamina > this.maxStamina) this.stamina = this.maxStamina;
    let regen = 16;
    if (this.food < 20) regen *= 0.6;
    if (this.water < 20) regen *= 0.6;
    if (this.fever) regen *= 0.5;
    if (this.regenDelay > 0) this.regenDelay -= dt;
    else this.stamina = Math.min(this.maxStamina, this.stamina + regen * dt);
    if (this.exhausted && this.stamina > Math.min(25, this.maxStamina * 0.5)) this.exhausted = false;

    // a reminder every so often while something is wrong
    this.warnT -= dt;
    if (this.warnT <= 0) {
      this.warnT = 40;
      const c = this.conditions()[0];
      if (c) this.game.ui.toast(`${c.label}: ${c.hint}`, c.tone === 'bad' ? '#ff6b5a' : '#e0b84f');
    }
  }
}
