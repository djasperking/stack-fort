export type StructureKind = 'wall' | 'door' | 'barricade';

export interface StructureDef {
  id: string;
  name: string;
  kind: StructureKind;
  material: 'wood' | 'metal';
  /** Width along the wall, height, thickness (metres). */
  size: [number, number, number];
  hp: number;
  cost: { id: string; qty: number }[];
  /** Material used to repair it (1 unit restores 35%). */
  repairWith: string;
  desc: string;
}

/** Everything you can build at the bunker. Pieces are 2 m wide and snap to a 2 m grid. */
export const STRUCTURES: StructureDef[] = [
  { id: 'wood_wall', name: 'Wood Wall', kind: 'wall', material: 'wood', size: [2, 2.6, 0.22], hp: 300,
    cost: [{ id: 'wood_planks', qty: 3 }, { id: 'nails', qty: 2 }], repairWith: 'wood_planks', desc: 'Cheap plank wall. Blocks movement and sight.' },
  { id: 'wood_door', name: 'Wood Door', kind: 'door', material: 'wood', size: [2, 2.6, 0.22], hp: 240,
    cost: [{ id: 'wood_planks', qty: 3 }, { id: 'nails', qty: 3 }], repairWith: 'wood_planks', desc: 'Press E to open or close. Zombies break closed doors.' },
  { id: 'metal_wall', name: 'Metal Wall', kind: 'wall', material: 'metal', size: [2, 2.6, 0.22], hp: 750,
    cost: [{ id: 'scrap_metal', qty: 4 }, { id: 'nails', qty: 2 }], repairWith: 'scrap_metal', desc: 'Corrugated steel on posts. Much tougher.' },
  { id: 'metal_door', name: 'Metal Door', kind: 'door', material: 'metal', size: [2, 2.6, 0.22], hp: 600,
    cost: [{ id: 'scrap_metal', qty: 4 }, { id: 'wood_planks', qty: 1 }, { id: 'nails', qty: 2 }], repairWith: 'scrap_metal', desc: 'Reinforced door. Press E to open or close.' },
  { id: 'barricade', name: 'Spiked Barricade', kind: 'barricade', material: 'wood', size: [2, 1.2, 0.7], hp: 220,
    cost: [{ id: 'wood_planks', qty: 2 }, { id: 'nails', qty: 2 }], repairWith: 'wood_planks', desc: 'Waist-high stakes. You can see over it; zombies that hit it get hurt.' },
];

export const STRUCTURE: Record<string, StructureDef> = Object.fromEntries(STRUCTURES.map((d) => [d.id, d]));
