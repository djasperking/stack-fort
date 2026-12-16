import { item, RARITY_ORDER, type Rarity } from './items';

/** Kinds of searchable containers in the world. */
export type ContainerKind =
  | 'kitchen_cabinet' | 'fridge' | 'wardrobe' | 'desk' | 'medicine_cabinet' | 'medical_shelf'
  | 'locker' | 'gun_locker' | 'toolbox' | 'metal_shelf' | 'crate' | 'car_trunk' | 'counter' | 'dumpster';

/** Kinds of places. Each shifts loot quality. */
export type LocationKind = 'residential' | 'gas_station' | 'police' | 'medical' | 'hardware' | 'street' | 'bunker' | 'airfield' | 'farm';

export interface LootEntry { id: string; w: number; min?: number; max?: number }
export interface ContainerSpec {
  label: string;
  searchTime: number; // seconds
  rolls: [number, number]; // min/max item stacks
  emptyChance: number;
  table: LootEntry[];
}

export const CONTAINERS: Record<ContainerKind, ContainerSpec> = {
  kitchen_cabinet: { label: 'Kitchen Cabinet', searchTime: 1.6, rolls: [1, 3], emptyChance: 0.15, table: [
    { id: 'canned_beans', w: 30, max: 2 }, { id: 'bottled_water', w: 18, max: 2 }, { id: 'energy_bar', w: 12, max: 2 },
    { id: 'chips', w: 12, max: 2 }, { id: 'coffee', w: 8 }, { id: 'dirty_water', w: 10, max: 2 }, { id: 'disinfectant', w: 3 },
    { id: 'kitchen_knife', w: 10 }, { id: 'cloth', w: 10, max: 3 }, { id: 'duct_tape', w: 6 }, { id: 'battery', w: 5 },
    { id: 'bandage', w: 6 }, { id: 'nails', w: 4 } ] },
  fridge: { label: 'Fridge', searchTime: 1.2, rolls: [1, 2], emptyChance: 0.35, table: [
    { id: 'bottled_water', w: 30, max: 3 }, { id: 'soda', w: 18, max: 2 }, { id: 'raw_meat', w: 20, max: 2 }, { id: 'canned_beans', w: 12 },
    { id: 'energy_bar', w: 8 }, { id: 'field_ration', w: 2 } ] },
  wardrobe: { label: 'Wardrobe', searchTime: 2.0, rolls: [1, 3], emptyChance: 0.2, table: [
    { id: 'cloth', w: 35, min: 1, max: 4 }, { id: 'baseball_bat', w: 8 }, { id: 'small_backpack', w: 7 }, { id: 'hiking_pack', w: 2 },
    { id: 'flashlight', w: 5 }, { id: 'ammo_pistol', w: 4, min: 4, max: 10 }, { id: 'service_pistol', w: 1.2 }, { id: 'painkillers', w: 6 } ] },
  desk: { label: 'Desk', searchTime: 1.5, rolls: [1, 2], emptyChance: 0.25, table: [
    { id: 'battery', w: 20, max: 2 }, { id: 'electronics', w: 14 }, { id: 'painkillers', w: 10 }, { id: 'copper_wire', w: 8 },
    { id: 'flashlight', w: 6 }, { id: 'duct_tape', w: 8 }, { id: 'ammo_pistol', w: 6, min: 3, max: 9 }, { id: 'circuit_board', w: 2 } ] },
  medicine_cabinet: { label: 'Medicine Cabinet', searchTime: 1.3, rolls: [1, 2], emptyChance: 0.2, table: [
    { id: 'bandage', w: 40, max: 3 }, { id: 'painkillers', w: 25, max: 2 }, { id: 'disinfectant', w: 14 }, { id: 'antibiotics', w: 6 },
    { id: 'first_aid_kit', w: 6 } ] },
  medical_shelf: { label: 'Medical Supplies', searchTime: 2.2, rolls: [2, 4], emptyChance: 0.05, table: [
    { id: 'bandage', w: 35, min: 1, max: 4 }, { id: 'painkillers', w: 25, max: 3 }, { id: 'first_aid_kit', w: 16 }, { id: 'trauma_kit', w: 4 },
    { id: 'antibiotics', w: 14, max: 2 }, { id: 'disinfectant', w: 16, max: 2 }, { id: 'splint', w: 8 }, { id: 'cloth', w: 10, max: 3 } ] },
  locker: { label: 'Locker', searchTime: 1.8, rolls: [1, 3], emptyChance: 0.15, table: [
    { id: 'ammo_pistol', w: 25, min: 6, max: 18 }, { id: 'nightstick', w: 10 }, { id: 'flashlight', w: 12 }, { id: 'bandage', w: 14, max: 2 },
    { id: 'ammo_shell', w: 8, min: 3, max: 8 }, { id: 'energy_bar', w: 10 }, { id: 'coffee', w: 8 }, { id: 'small_backpack', w: 5 } ] },
  gun_locker: { label: 'Gun Locker', searchTime: 3.0, rolls: [2, 3], emptyChance: 0.0, table: [
    { id: 'ammo_pistol', w: 25, min: 10, max: 30 }, { id: 'ammo_shell', w: 18, min: 4, max: 12 }, { id: 'ammo_magnum', w: 10, min: 4, max: 12 },
    { id: 'ammo_rifle', w: 10, min: 5, max: 20 }, { id: 'service_pistol', w: 14 }, { id: 'revolver', w: 7 }, { id: 'pump_shotgun', w: 8 },
    { id: 'hunting_rifle', w: 3 }, { id: 'patrol_carbine', w: 1.2 } ] },
  toolbox: { label: 'Toolbox', searchTime: 1.6, rolls: [1, 3], emptyChance: 0.1, table: [
    { id: 'nails', w: 30, max: 3 }, { id: 'duct_tape', w: 18 }, { id: 'copper_wire', w: 16, max: 2 }, { id: 'scrap_metal', w: 16, max: 2 },
    { id: 'crowbar', w: 7 }, { id: 'electronics', w: 7 }, { id: 'lead_pipe', w: 5 }, { id: 'repair_kit', w: 6 }, { id: 'gunpowder', w: 3 } ] },
  metal_shelf: { label: 'Storage Shelf', searchTime: 2.4, rolls: [2, 4], emptyChance: 0.05, table: [
    { id: 'wood_planks', w: 30, min: 1, max: 4 }, { id: 'scrap_metal', w: 26, min: 1, max: 3 }, { id: 'nails', w: 20, max: 3 },
    { id: 'copper_wire', w: 14, max: 3 }, { id: 'fuel_can', w: 6 }, { id: 'battery', w: 8, max: 2 }, { id: 'crowbar', w: 4 },
    { id: 'fire_axe', w: 1.5 }, { id: 'generator_parts', w: 1.2 }, { id: 'circuit_board', w: 1.5 } ] },
  crate: { label: 'Supply Crate', searchTime: 2.0, rolls: [1, 3], emptyChance: 0.1, table: [
    { id: 'scrap_metal', w: 20, max: 3 }, { id: 'wood_planks', w: 20, max: 3 }, { id: 'gunpowder', w: 6, max: 3 },
    { id: 'ammo_shell', w: 6, min: 2, max: 6 }, { id: 'ammo_pistol', w: 8, min: 4, max: 12 }, { id: 'field_ration', w: 4 }, { id: 'lead_pipe', w: 6 } ] },
  car_trunk: { label: 'Car Trunk', searchTime: 2.2, rolls: [1, 2], emptyChance: 0.3, table: [
    { id: 'fuel_can', w: 18 }, { id: 'scrap_metal', w: 20, max: 2 }, { id: 'bottled_water', w: 15 }, { id: 'bandage', w: 10 },
    { id: 'crowbar', w: 6 }, { id: 'ammo_shell', w: 5, min: 2, max: 6 }, { id: 'duct_tape', w: 10 }, { id: 'small_backpack', w: 4 } ] },
  counter: { label: 'Shop Counter', searchTime: 1.5, rolls: [1, 3], emptyChance: 0.1, table: [
    { id: 'energy_bar', w: 22, max: 3 }, { id: 'bottled_water', w: 20, max: 2 }, { id: 'chips', w: 16, max: 3 }, { id: 'soda', w: 16, max: 2 },
    { id: 'coffee', w: 8 }, { id: 'painkillers', w: 10 }, { id: 'battery', w: 14, max: 2 },
    { id: 'flashlight', w: 6 }, { id: 'duct_tape', w: 8 } ] },
  dumpster: { label: 'Dumpster', searchTime: 2.0, rolls: [1, 2], emptyChance: 0.35, table: [
    { id: 'scrap_metal', w: 30, max: 2 }, { id: 'cloth', w: 25, max: 2 }, { id: 'wood_planks', w: 20 }, { id: 'lead_pipe', w: 6 },
    { id: 'canned_beans', w: 6 }, { id: 'dirty_water', w: 10 }, { id: 'chips', w: 6 } ] },
};

/** How much a location boosts rare-and-better items (and its display name). */
export const LOCATION_TIER: Record<LocationKind, number> = {
  street: 0, bunker: 0.3, residential: 0.15, gas_station: 0.25, medical: 0.6, hardware: 0.6, police: 0.9, airfield: 0.8, farm: 0.2,
};

const RARITY_BOOST: Record<Rarity, number> = { common: 0, uncommon: 0.4, rare: 1, epic: 1.6, legendary: 2.2 };

export interface ItemStack { id: string; qty: number }

/** Roll loot for a container at a location. */
export function rollLoot(kind: ContainerKind, location: LocationKind, rng: () => number = Math.random): ItemStack[] {
  const spec = CONTAINERS[kind];
  if (rng() < spec.emptyChance) return [];
  const tier = LOCATION_TIER[location];
  const weighted = spec.table.map((e) => {
    const r = item(e.id).rarity;
    return { e, w: e.w * (1 + tier * RARITY_BOOST[r]) };
  });
  const total = weighted.reduce((s, x) => s + x.w, 0);
  const n = spec.rolls[0] + Math.floor(rng() * (spec.rolls[1] - spec.rolls[0] + 1));
  const out: ItemStack[] = [];
  for (let i = 0; i < n; i++) {
    let r = rng() * total;
    let chosen = weighted[0].e;
    for (const x of weighted) {
      r -= x.w;
      if (r <= 0) { chosen = x.e; break; }
    }
    const min = chosen.min ?? 1;
    const max = chosen.max ?? min;
    const qty = min + Math.floor(rng() * (max - min + 1));
    const existing = out.find((s) => s.id === chosen.id);
    const def = item(chosen.id);
    if (existing && def.maxStack > 1) existing.qty += qty;
    else if (!existing || def.maxStack > 1) out.push({ id: chosen.id, qty });
  }
  return out.sort((a, b) => RARITY_ORDER.indexOf(item(b.id).rarity) - RARITY_ORDER.indexOf(item(a.id).rarity));
}
