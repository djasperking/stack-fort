import type { Game } from '../Game';

/**
 * Player health and stamina. (Hunger, thirst and fatigue join in Phase 2.)
 */
export class HealthAndSurvivalSystem {
  maxHealth = 100;
  health = 100;
  maxStamina = 100;
  stamina = 100;
  /** When stamina hits zero you're winded and can't sprint until it recovers a bit. */
  exhausted = false;
  private regenDelay = 0;
  /** 0..1 flash amount for the damage vignette. */
  hurtFlash = 0;
  dead = false;

  constructor(private game: Game) {}

  reset() {
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.dead = false;
    this.hurtFlash = 0;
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

  damage(amount: number) {
    if (this.dead) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.35 + amount / 40);
    this.game.sound.hurt();
    this.game.cam.shake(0.25 + amount / 60);
    this.game.loot.interrupt();
    if (this.health <= 0) {
      this.dead = true;
      this.game.onPlayerDeath();
    }
  }

  heal(amount: number) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  restoreStamina(amount: number) {
    this.stamina = Math.min(this.maxStamina, this.stamina + amount);
    if (this.stamina > 25) this.exhausted = false;
  }

  update(dt: number) {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.2);
    if (this.regenDelay > 0) this.regenDelay -= dt;
    else this.stamina = Math.min(this.maxStamina, this.stamina + 16 * dt);
    if (this.exhausted && this.stamina > 25) this.exhausted = false;
  }
}
