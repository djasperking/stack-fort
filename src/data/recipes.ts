import type { StationKind } from '../world/World';

export type CraftStation = 'hand' | Exclude<StationKind, 'bed'>;

export interface Recipe {
  id: string;
  /** Item made, and how many. */
  output: string;
  qty: number;
  inputs: { id: string; qty: number }[];
  station: CraftStation;
  /** Shown instead of the item name, for things like "Boil water". */
  label?: string;
}

/** Everything you can make. 'hand' recipes work anywhere; the rest need you near that station. */
export const RECIPES: Recipe[] = [
  // by hand
  { id: 'rag_bandage', output: 'rag_bandage', qty: 2, inputs: [{ id: 'cloth', qty: 3 }], station: 'hand' },
  { id: 'splint', output: 'splint', qty: 1, inputs: [{ id: 'wood_planks', qty: 1 }, { id: 'cloth', qty: 2 }], station: 'hand' },

  // workbench
  { id: 'spiked_bat', output: 'spiked_bat', qty: 1, inputs: [{ id: 'baseball_bat', qty: 1 }, { id: 'nails', qty: 2 }], station: 'workbench' },
  { id: 'lead_pipe', output: 'lead_pipe', qty: 1, inputs: [{ id: 'scrap_metal', qty: 3 }, { id: 'duct_tape', qty: 1 }], station: 'workbench' },
  { id: 'repair_kit', output: 'repair_kit', qty: 1, inputs: [{ id: 'scrap_metal', qty: 2 }, { id: 'duct_tape', qty: 1 }], station: 'workbench' },
  { id: 'small_backpack', output: 'small_backpack', qty: 1, inputs: [{ id: 'cloth', qty: 6 }, { id: 'duct_tape', qty: 2 }], station: 'workbench' },
  { id: 'ammo_pistol', output: 'ammo_pistol', qty: 12, inputs: [{ id: 'gunpowder', qty: 1 }, { id: 'scrap_metal', qty: 1 }], station: 'workbench' },
  { id: 'ammo_shell', output: 'ammo_shell', qty: 6, inputs: [{ id: 'gunpowder', qty: 2 }, { id: 'scrap_metal', qty: 1 }], station: 'workbench' },
  { id: 'ammo_rifle', output: 'ammo_rifle', qty: 10, inputs: [{ id: 'gunpowder', qty: 2 }, { id: 'scrap_metal', qty: 2 }], station: 'workbench' },

  // campfire
  { id: 'boil_water', output: 'bottled_water', qty: 1, inputs: [{ id: 'dirty_water', qty: 1 }], station: 'campfire', label: 'Boil Water' },
  { id: 'cook_meat', output: 'cooked_meat', qty: 1, inputs: [{ id: 'raw_meat', qty: 1 }], station: 'campfire', label: 'Cook Meat' },
];

export const STATION_NAME: Record<CraftStation, string> = { hand: 'By hand', workbench: 'Workbench', campfire: 'Campfire' };
