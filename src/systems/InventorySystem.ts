import { item, type ItemDef } from '../data/items';
import type { ItemStack } from '../data/loot';

export const BASE_CARRY = 30; // kg

export interface InvEntry {
  id: string;
  qty: number;
  /** Melee durability left (for melee weapons only). */
  durability?: number;
  /** Rounds loaded in a gun's magazine. */
  loaded?: number;
}

/**
 * The backpack: item stacks, total weight vs carry limit, equipped backpack.
 * Weapons carry their own state (durability / loaded rounds) per entry.
 */
export class InventorySystem {
  entries: InvEntry[] = [];
  equippedPack: string | null = null;
  onChange: () => void = () => {};

  get capacity(): number {
    return BASE_CARRY + (this.equippedPack ? item(this.equippedPack).carryBonus ?? 0 : 0);
  }

  get weight(): number {
    return this.entries.reduce((s, e) => s + item(e.id).weight * e.qty, 0);
  }

  count(id: string): number {
    return this.entries.filter((e) => e.id === id).reduce((s, e) => s + e.qty, 0);
  }

  has(id: string) { return this.count(id) > 0; }

  /** How many units of an item fit under the weight limit. */
  fitCount(id: string): number {
    const w = item(id).weight;
    if (w <= 0) return Infinity;
    return Math.max(0, Math.floor((this.capacity - this.weight + 1e-6) / w));
  }

  /** Adds up to qty; returns how many were actually added (weight-limited). */
  add(id: string, qty: number, extra: Partial<InvEntry> = {}): number {
    const def = item(id);
    const n = Math.min(qty, this.fitCount(id));
    if (n <= 0) return 0;
    let left = n;
    if (def.maxStack > 1) {
      for (const e of this.entries) {
        if (e.id !== id || e.qty >= def.maxStack) continue;
        const put = Math.min(left, def.maxStack - e.qty);
        e.qty += put;
        left -= put;
        if (!left) break;
      }
    }
    while (left > 0) {
      const put = Math.min(left, def.maxStack);
      const entry: InvEntry = { id, qty: put, ...extra };
      if (def.weapon?.kind === 'melee' && entry.durability === undefined) entry.durability = def.weapon.durability;
      if (def.weapon?.kind === 'gun' && entry.loaded === undefined) entry.loaded = 0;
      this.entries.push(entry);
      left -= put;
    }
    this.onChange();
    return n;
  }

  /** Removes qty units of an item (from any stacks); returns how many were removed. */
  remove(id: string, qty: number): number {
    let left = qty;
    for (let i = this.entries.length - 1; i >= 0 && left > 0; i--) {
      const e = this.entries[i];
      if (e.id !== id) continue;
      const take = Math.min(left, e.qty);
      e.qty -= take;
      left -= take;
      if (e.qty <= 0) this.entries.splice(i, 1);
    }
    if (this.equippedPack && !this.has(this.equippedPack)) this.equippedPack = null;
    if (left !== qty) this.onChange();
    return qty - left;
  }

  removeEntry(entry: InvEntry) {
    const i = this.entries.indexOf(entry);
    if (i >= 0) this.entries.splice(i, 1);
    if (this.equippedPack && !this.has(this.equippedPack)) this.equippedPack = null;
    this.onChange();
  }

  /** Grouped & sorted view for the UI. */
  sorted(): { entry: InvEntry; def: ItemDef }[] {
    const order = ['melee', 'gun', 'ammo', 'medical', 'food', 'gear', 'material'];
    return this.entries
      .map((entry) => ({ entry, def: item(entry.id) }))
      .sort((a, b) => order.indexOf(a.def.category) - order.indexOf(b.def.category) || a.def.name.localeCompare(b.def.name));
  }

  /** Take everything that fits from a loot list. Returns what was taken. */
  takeAll(stacks: ItemStack[]): { id: string; qty: number }[] {
    const taken: { id: string; qty: number }[] = [];
    for (const s of stacks) {
      const n = this.add(s.id, s.qty);
      if (n > 0) { taken.push({ id: s.id, qty: n }); s.qty -= n; }
    }
    for (let i = stacks.length - 1; i >= 0; i--) if (stacks[i].qty <= 0) stacks.splice(i, 1);
    return taken;
  }
}
