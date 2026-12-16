/** Messages between the phone controller and the game (relayed by the dev server). */
export interface PadMsg {
  /** Phone session id, so the game can tell controllers apart. */
  id: string;
  /** Left stick, -1..1 (x right, y forward). */
  mx: number;
  my: number;
  /** Look drag since the last message, in screen pixels (already sensitivity-scaled). */
  lx: number;
  ly: number;
  /** Keys / mouse buttons held right now: 'KeyE', 'ShiftLeft', 'Mouse0', 'Mouse2'... */
  held: string[];
  /** Edge presses since the last message: key codes, 'Mouse0', or actions like 'start', 'takeAll', 'zoomIn'. */
  taps: string[];
}

export interface GameStatus {
  state: 'menu' | 'playing' | 'dead' | string;
  hp: number;
  stamina: number;
  weapon: string;
  ammo: string;
  panel: string | null;
  crouching: boolean;
  sprinting: boolean;
  prompt: string;
  /** 'pickup' | 'bike' | 'heli' while in a vehicle. */
  vehicle: string | null;
  /** Which phone currently drives the game. */
  driver: string | null;
}
