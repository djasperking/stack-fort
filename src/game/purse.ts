/**
 * The one wallet shared by all three games. It lives outside their saves, so starting one game
 * over keeps the coins. The first time it is used it adds up what each game had saved before.
 */
const DEBUG = location.search.includes('debug') ? '.debug' : '';
const KEY = `sf.wallet${DEBUG}`;
const OLD = ['sf.save', 'sf.forest', 'sf.river'].map((k) => k + DEBUG);

function stored(): number | null {
  try {
    const raw = localStorage.getItem(KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

function fromOldSaves() {
  let sum = 0;
  for (const k of OLD) {
    try {
      const n = Number(JSON.parse(localStorage.getItem(k) ?? 'null')?.wallet);
      if (Number.isFinite(n) && n > 0) sum += n;
    } catch {
      /* no such save, or not readable */
    }
  }
  return sum;
}

class Purse {
  coins: number;
  /** what storage held when we last looked: the difference is what this tab earned or spent */
  private base: number;

  constructor() {
    const s = stored();
    this.base = s ?? 0;
    this.coins = s ?? fromOldSaves();
    if (s === null) this.save();
  }

  /** Write the coins earned or spent here, on top of whatever another open tab has saved. */
  save() {
    const n = Math.max(0, Math.round(((stored() ?? this.base) + this.coins - this.base) * 100) / 100);
    this.coins = this.base = n;
    try {
      localStorage.setItem(KEY, String(n));
    } catch {
      /* no storage: the coins last this visit */
    }
  }
}

export const purse = new Purse();
