export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type ItemCategory = 'melee' | 'gun' | 'ammo' | 'medical' | 'food' | 'material' | 'gear';

export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#c9c9c9',
  uncommon: '#6fd46a',
  rare: '#4fa3ff',
  epic: '#b56dff',
  legendary: '#ffb627',
};

export interface MeleeStats {
  kind: 'melee';
  damage: number;
  range: number;
  arcDeg: number;
  cooldown: number;
  stamina: number;
  knockback: number;
  durability: number; // hits before breaking; Infinity for fists
  look: 'fists' | 'knife' | 'pipe' | 'bat' | 'crowbar' | 'machete' | 'axe';
}

export interface GunStats {
  kind: 'gun';
  slot: 2 | 3;
  damage: number;
  pellets: number;
  hipSpread: number; // radians
  aimSpread: number;
  fireInterval: number; // seconds between shots
  magSize: number;
  reloadTime: number;
  ammo: string; // item id
  range: number;
  noise: number; // metres zombies can hear it
  auto: boolean;
  recoil: number;
  look: 'pistol' | 'revolver' | 'shotgun' | 'rifle' | 'carbine';
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  weight: number; // kg per unit
  maxStack: number;
  desc: string;
  heal?: number;
  staminaBoost?: number;
  carryBonus?: number; // backpacks
  weapon?: MeleeStats | GunStats;
}

const defs: ItemDef[] = [
  // ---- Melee ----
  { id: 'kitchen_knife', name: 'Kitchen Knife', category: 'melee', rarity: 'common', weight: 0.3, maxStack: 1,
    desc: 'Quick, quiet, short reach.',
    weapon: { kind: 'melee', damage: 22, range: 1.7, arcDeg: 70, cooldown: 0.38, stamina: 6, knockback: 0.4, durability: 45, look: 'knife' } },
  { id: 'lead_pipe', name: 'Lead Pipe', category: 'melee', rarity: 'common', weight: 1.6, maxStack: 1,
    desc: 'Heavy and dependable.',
    weapon: { kind: 'melee', damage: 34, range: 2.1, arcDeg: 95, cooldown: 0.7, stamina: 12, knockback: 1.4, durability: 70, look: 'pipe' } },
  { id: 'baseball_bat', name: 'Baseball Bat', category: 'melee', rarity: 'common', weight: 1.1, maxStack: 1,
    desc: 'Wide swings, good knockback.',
    weapon: { kind: 'melee', damage: 30, range: 2.2, arcDeg: 110, cooldown: 0.62, stamina: 11, knockback: 1.8, durability: 55, look: 'bat' } },
  { id: 'nightstick', name: 'Nightstick', category: 'melee', rarity: 'uncommon', weight: 0.7, maxStack: 1,
    desc: 'Fast, light, sturdy.',
    weapon: { kind: 'melee', damage: 26, range: 1.9, arcDeg: 90, cooldown: 0.45, stamina: 7, knockback: 1.1, durability: 110, look: 'pipe' } },
  { id: 'crowbar', name: 'Crowbar', category: 'melee', rarity: 'uncommon', weight: 1.4, maxStack: 1,
    desc: 'Hits hard. Will pry things open one day.',
    weapon: { kind: 'melee', damage: 40, range: 2.0, arcDeg: 90, cooldown: 0.68, stamina: 12, knockback: 1.3, durability: 140, look: 'crowbar' } },
  { id: 'machete', name: 'Machete', category: 'melee', rarity: 'rare', weight: 0.9, maxStack: 1,
    desc: 'Clean, fast cuts.',
    weapon: { kind: 'melee', damage: 52, range: 2.1, arcDeg: 100, cooldown: 0.5, stamina: 9, knockback: 0.8, durability: 90, look: 'machete' } },
  { id: 'fire_axe', name: 'Fire Axe', category: 'melee', rarity: 'epic', weight: 2.6, maxStack: 1,
    desc: 'Slow. Ends arguments.',
    weapon: { kind: 'melee', damage: 95, range: 2.4, arcDeg: 100, cooldown: 1.0, stamina: 20, knockback: 2.2, durability: 120, look: 'axe' } },

  // ---- Guns ----
  { id: 'service_pistol', name: 'Service Pistol', category: 'gun', rarity: 'uncommon', weight: 0.9, maxStack: 1,
    desc: 'Reliable sidearm. Uses pistol rounds.',
    weapon: { kind: 'gun', slot: 2, damage: 34, pellets: 1, hipSpread: 0.045, aimSpread: 0.012, fireInterval: 0.22, magSize: 12, reloadTime: 1.5, ammo: 'ammo_pistol', range: 70, noise: 38, auto: false, recoil: 0.025, look: 'pistol' } },
  { id: 'revolver', name: 'Heavy Revolver', category: 'gun', rarity: 'rare', weight: 1.3, maxStack: 1,
    desc: 'Six shots that each count.',
    weapon: { kind: 'gun', slot: 2, damage: 70, pellets: 1, hipSpread: 0.05, aimSpread: 0.008, fireInterval: 0.55, magSize: 6, reloadTime: 2.4, ammo: 'ammo_magnum', range: 80, noise: 48, auto: false, recoil: 0.06, look: 'revolver' } },
  { id: 'pump_shotgun', name: 'Pump Shotgun', category: 'gun', rarity: 'rare', weight: 3.4, maxStack: 1,
    desc: 'Devastating up close.',
    weapon: { kind: 'gun', slot: 3, damage: 16, pellets: 8, hipSpread: 0.11, aimSpread: 0.075, fireInterval: 0.85, magSize: 6, reloadTime: 2.8, ammo: 'ammo_shell', range: 30, noise: 55, auto: false, recoil: 0.08, look: 'shotgun' } },
  { id: 'hunting_rifle', name: 'Hunting Rifle', category: 'gun', rarity: 'epic', weight: 3.8, maxStack: 1,
    desc: 'Precise and powerful. Bolt action.',
    weapon: { kind: 'gun', slot: 3, damage: 110, pellets: 1, hipSpread: 0.07, aimSpread: 0.002, fireInterval: 1.1, magSize: 5, reloadTime: 2.6, ammo: 'ammo_rifle', range: 140, noise: 65, auto: false, recoil: 0.09, look: 'rifle' } },
  { id: 'patrol_carbine', name: 'Patrol Carbine', category: 'gun', rarity: 'legendary', weight: 3.1, maxStack: 1,
    desc: 'Fully automatic. Loud. Hungry for ammo.',
    weapon: { kind: 'gun', slot: 3, damage: 32, pellets: 1, hipSpread: 0.05, aimSpread: 0.014, fireInterval: 0.095, magSize: 30, reloadTime: 2.2, ammo: 'ammo_rifle', range: 100, noise: 55, auto: true, recoil: 0.018, look: 'carbine' } },

  // ---- Ammo ----
  { id: 'ammo_pistol', name: 'Pistol Rounds', category: 'ammo', rarity: 'common', weight: 0.012, maxStack: 90, desc: 'For the Service Pistol.' },
  { id: 'ammo_magnum', name: 'Magnum Rounds', category: 'ammo', rarity: 'uncommon', weight: 0.02, maxStack: 48, desc: 'For the Heavy Revolver.' },
  { id: 'ammo_shell', name: 'Shotgun Shells', category: 'ammo', rarity: 'uncommon', weight: 0.04, maxStack: 40, desc: 'For the Pump Shotgun.' },
  { id: 'ammo_rifle', name: 'Rifle Rounds', category: 'ammo', rarity: 'rare', weight: 0.02, maxStack: 90, desc: 'For rifles and carbines.' },

  // ---- Medical ----
  { id: 'bandage', name: 'Bandage', category: 'medical', rarity: 'common', weight: 0.1, maxStack: 10, heal: 15, desc: 'Restores 15 health.' },
  { id: 'painkillers', name: 'Painkillers', category: 'medical', rarity: 'uncommon', weight: 0.1, maxStack: 5, heal: 10, staminaBoost: 50, desc: 'Restores 10 health and 50 stamina.' },
  { id: 'first_aid_kit', name: 'First Aid Kit', category: 'medical', rarity: 'rare', weight: 0.8, maxStack: 3, heal: 45, desc: 'Restores 45 health.' },
  { id: 'trauma_kit', name: 'Trauma Kit', category: 'medical', rarity: 'epic', weight: 1.2, maxStack: 2, heal: 100, desc: 'Fully restores health.' },

  // ---- Food ----
  { id: 'canned_beans', name: 'Canned Beans', category: 'food', rarity: 'common', weight: 0.4, maxStack: 6, heal: 4, desc: 'Filling. Restores 4 health.' },
  { id: 'bottled_water', name: 'Bottled Water', category: 'food', rarity: 'common', weight: 0.5, maxStack: 6, heal: 2, staminaBoost: 25, desc: 'Restores 25 stamina.' },
  { id: 'energy_bar', name: 'Energy Bar', category: 'food', rarity: 'common', weight: 0.1, maxStack: 10, heal: 3, staminaBoost: 35, desc: 'Restores 35 stamina.' },
  { id: 'field_ration', name: 'Field Ration', category: 'food', rarity: 'rare', weight: 0.6, maxStack: 4, heal: 12, staminaBoost: 60, desc: 'Military meal. Restores 12 health and 60 stamina.' },

  // ---- Materials (for building & crafting phases) ----
  { id: 'scrap_metal', name: 'Scrap Metal', category: 'material', rarity: 'common', weight: 0.8, maxStack: 20, desc: 'Building material.' },
  { id: 'wood_planks', name: 'Wood Planks', category: 'material', rarity: 'common', weight: 1.0, maxStack: 20, desc: 'Building material.' },
  { id: 'nails', name: 'Box of Nails', category: 'material', rarity: 'common', weight: 0.3, maxStack: 20, desc: 'Building material.' },
  { id: 'cloth', name: 'Cloth', category: 'material', rarity: 'common', weight: 0.1, maxStack: 20, desc: 'Crafting material.' },
  { id: 'duct_tape', name: 'Duct Tape', category: 'material', rarity: 'uncommon', weight: 0.2, maxStack: 10, desc: 'Fixes almost anything.' },
  { id: 'copper_wire', name: 'Copper Wire', category: 'material', rarity: 'uncommon', weight: 0.3, maxStack: 20, desc: 'Needed for power systems.' },
  { id: 'battery', name: 'Battery', category: 'material', rarity: 'uncommon', weight: 0.2, maxStack: 10, desc: 'Stores a little power.' },
  { id: 'electronics', name: 'Electronic Parts', category: 'material', rarity: 'uncommon', weight: 0.3, maxStack: 10, desc: 'For cameras and turrets.' },
  { id: 'fuel_can', name: 'Fuel Can', category: 'material', rarity: 'uncommon', weight: 4.0, maxStack: 3, desc: 'Generator fuel. Heavy.' },
  { id: 'gunpowder', name: 'Gunpowder', category: 'material', rarity: 'rare', weight: 0.2, maxStack: 20, desc: 'For crafting ammo.' },
  { id: 'circuit_board', name: 'Circuit Board', category: 'material', rarity: 'rare', weight: 0.2, maxStack: 5, desc: 'Core of any automated defense.' },
  { id: 'generator_parts', name: 'Generator Parts', category: 'material', rarity: 'epic', weight: 3.0, maxStack: 3, desc: 'Rare components for building a generator.' },

  // ---- Gear ----
  { id: 'flashlight', name: 'Flashlight', category: 'gear', rarity: 'uncommon', weight: 0.4, maxStack: 1, desc: 'Press F to toggle. Light can be seen.' },
  { id: 'small_backpack', name: 'Small Backpack', category: 'gear', rarity: 'uncommon', weight: 0.8, maxStack: 1, carryBonus: 10, desc: 'Equip for +10 kg carry capacity.' },
  { id: 'hiking_pack', name: 'Hiking Pack', category: 'gear', rarity: 'rare', weight: 1.4, maxStack: 1, carryBonus: 22, desc: 'Equip for +22 kg carry capacity.' },
];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(defs.map((d) => [d.id, d]));

export function item(id: string): ItemDef {
  const d = ITEMS[id];
  if (!d) throw new Error(`Unknown item ${id}`);
  return d;
}

export const FISTS: MeleeStats = {
  kind: 'melee', damage: 12, range: 1.5, arcDeg: 70, cooldown: 0.42, stamina: 7, knockback: 0.6, durability: Infinity, look: 'fists',
};
