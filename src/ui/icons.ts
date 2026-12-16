/** Game icons (game-icons.net, CC BY 3.0 — see docs/ASSETS.md). White glyphs, tinted with CSS masks. */
export function itemIcon(id: string): string {
  if (id.startsWith('ammo_')) return '/ui/icons/ammo.svg';
  if (id === 'car_battery') return '/ui/icons/battery.svg';
  if (id === 'rotor_blades') return '/ui/icons/repair.svg';
  return `/ui/icons/${id}.svg`;
}
export const icon = (name: string) => `/ui/icons/${name}.svg`;
/** `style` attribute value that sets the --ic mask variable. */
export const icStyle = (url: string) => `--ic:url(${url})`;
