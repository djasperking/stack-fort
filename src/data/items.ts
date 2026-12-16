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
  /** Survival effects when used (Phase 2). */
  food?: number;
  water?: number;
  rest?: number;
  /** Raises (+) or lowers (-) infection. */
  infection?: number;
  stopsBleeding?: boolean;
  fixesSprain?: boolean;
  /** Restores this much of the equipped melee weapon's durability (0..1). */
  repair?: number;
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
  { id: 'spiked_bat', name: 'Spiked Bat', category: 'melee', rarity: 'rare', weight: 1.3, maxStack: 1,
    desc: 'A bat with nails through it. Crafted.',
    weapon: { kind: 'melee', damage: 44, range: 2.2, arcDeg: 110, cooldown: 0.64, stamina: 12, knockback: 1.9, durability: 70, look: 'bat' } },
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
  { id: 'bandage', name: 'Bandage', category: 'medical', rarity: 'common', weight: 0.1, maxStack: 10, heal: 15, stopsBleeding: true, desc: 'Stops bleeding. Restores 15 health.' },
  { id: 'rag_bandage', name: 'Rag Bandage', category: 'medical', rarity: 'common', weight: 0.1, maxStack: 10, heal: 5, stopsBleeding: true, desc: 'Torn cloth. Stops bleeding, restores 5 health.' },
  { id: 'splint', name: 'Splint', category: 'medical', rarity: 'uncommon', weight: 0.5, maxStack: 3, fixesSprain: true, desc: 'Fixes a sprained ankle.' },
  { id: 'painkillers', name: 'Painkillers', category: 'medical', rarity: 'uncommon', weight: 0.1, maxStack: 5, heal: 10, staminaBoost: 50, desc: 'Restores 10 health and 50 stamina.' },
  { id: 'disinfectant', name: 'Disinfectant', category: 'medical', rarity: 'uncommon', weight: 0.3, maxStack: 4, infection: -25, stopsBleeding: true, desc: 'Cleans a wound: stops bleeding, lowers infection by 25.' },
  { id: 'antibiotics', name: 'Antibiotics', category: 'medical', rarity: 'rare', weight: 0.1, maxStack: 5, infection: -60, desc: 'Fights infection: lowers it by 60.' },
  { id: 'first_aid_kit', name: 'First Aid Kit', category: 'medical', rarity: 'rare', weight: 0.8, maxStack: 3, heal: 45, stopsBleeding: true, desc: 'Stops bleeding. Restores 45 health.' },
  { id: 'trauma_kit', name: 'Trauma Kit', category: 'medical', rarity: 'epic', weight: 1.2, maxStack: 2, heal: 100, stopsBleeding: true, fixesSprain: true, infection: -20, desc: 'Treats everything: full health, stops bleeding, fixes sprains.' },

  // ---- Food ----
  { id: 'canned_beans', name: 'Canned Beans', category: 'food', rarity: 'common', weight: 0.4, maxStack: 6, food: 35, desc: 'Filling. Food +35.' },
  { id: 'chips', name: 'Bag of Chips', category: 'food', rarity: 'common', weight: 0.1, maxStack: 6, food: 12, water: -4, desc: 'Salty. Food +12, water −4.' },
  { id: 'energy_bar', name: 'Energy Bar', category: 'food', rarity: 'common', weight: 0.1, maxStack: 10, food: 12, staminaBoost: 35, desc: 'Food +12, stamina +35.' },
  { id: 'raw_meat', name: 'Raw Meat', category: 'food', rarity: 'common', weight: 0.5, maxStack: 4, food: 20, infection: 18, desc: 'Risky raw. Cook it at a campfire.' },
  { id: 'cooked_meat', name: 'Cooked Meat', category: 'food', rarity: 'uncommon', weight: 0.4, maxStack: 4, food: 45, heal: 5, desc: 'Food +45, health +5.' },
  { id: 'field_ration', name: 'Field Ration', category: 'food', rarity: 'rare', weight: 0.6, maxStack: 4, food: 55, water: 10, staminaBoost: 40, desc: 'Military meal. Food +55, water +10.' },
  { id: 'bottled_water', name: 'Bottled Water', category: 'food', rarity: 'common', weight: 0.5, maxStack: 6, water: 45, staminaBoost: 15, desc: 'Water +45.' },
  { id: 'soda', name: 'Can of Soda', category: 'food', rarity: 'common', weight: 0.35, maxStack: 6, water: 25, staminaBoost: 25, desc: 'Water +25, stamina +25.' },
  { id: 'dirty_water', name: 'Dirty Water', category: 'food', rarity: 'common', weight: 0.5, maxStack: 6, water: 30, infection: 12, desc: 'Boil it at a campfire first, or risk infection.' },
  { id: 'coffee', name: 'Instant Coffee', category: 'food', rarity: 'uncommon', weight: 0.1, maxStack: 6, rest: 25, water: -3, desc: 'Rest +25. Keeps you going.' },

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
  { id: 'car_battery', name: 'Car Battery', category: 'material', rarity: 'epic', weight: 6.0, maxStack: 1, desc: 'Story item. A charged 12-volt battery: enough to start the pickup at your bunker.' },
  { id: 'rotor_blades', name: 'Rotor Blades', category: 'material', rarity: 'legendary', weight: 9.0, maxStack: 1, desc: 'Story item. Replacement main-rotor blades for the rescue helicopter.' },
  { id: 'generator_parts', name: 'Generator Parts', category: 'material', rarity: 'epic', weight: 3.0, maxStack: 3, desc: 'Rare components for building a generator.' },

  // ---- Gear ----
  { id: 'repair_kit', name: 'Repair Kit', category: 'gear', rarity: 'uncommon', weight: 0.6, maxStack: 3, repair: 0.5, desc: 'Restores half the durability of your melee weapon.' },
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
