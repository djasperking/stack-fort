/**
 * Keeps the three games and the shared wallet the same on every device of a signed-in player.
 *
 * Games: each save carries the time it was made. If only one side changed since the last sync, that
 * side wins; if both did, the newer one does. The first time a device joins an account, the save
 * with more progress wins, so a quick try on a new phone never replaces a long game.
 *
 * Coins: the account stores what each device has added or spent, and the balance is the sum.
 * Sending the same number twice is harmless, and coins earned on two devices both count.
 */
import { Cloud, type CloudSave } from './cloud';
import { purse } from './purse';

export type GameId = 'fort' | 'forest' | 'river' | 'town';
type Save = Record<string, unknown>;
interface Slot {
  t: number;
  /** null: started over, nothing saved since */
  s: Save | null;
}
export interface Bundle {
  v: 3;
  games: Record<GameId, Slot>;
  coins: Record<string, number>;
}
interface Marks {
  uid: string;
  dev: string;
  /** false until the first sync has finished */
  joined?: boolean;
  /** each game's save time when last in step with the account */
  t: Record<GameId, number>;
  /** when a game was last started over */
  gone: Partial<Record<GameId, number>>;
  /** coins from the account's other devices, already counted in this wallet */
  others: number;
}

const KEYS: Record<GameId, string> = { fort: 'sf.save', forest: 'sf.forest', river: 'sf.river', town: 'sf.town' };
const IDS = Object.keys(KEYS) as GameId[];
const MARKS = 'sf.sync';
/** the database may return a save with its fields in another order */
const plain = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const round = (n: number) => Math.round(n * 100) / 100;

function read<T>(k: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null');
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* no storage: nothing to keep in step */
  }
}
const newMarks = (uid: string): Marks => ({
  uid,
  dev: Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join(''),
  t: { fort: 0, forest: 0, river: 0, town: 0 },
  gone: {},
  others: 0,
});

/** how far along a save is, to compare two that were never in step */
function progress(s: Save | null) {
  if (!s) return -1;
  const lv = s.lv && !Array.isArray(s.lv) ? Object.values(s.lv as Record<string, number>).reduce((a, b) => a + b, 0) : 0;
  return ((s.done as unknown[] | undefined)?.length ?? 0) + lv + Number(s.tut ?? 0) + (s.king ? 5 : 0) + Number(s.ch ?? 0) * 4 + Number(s.tale ?? 0) * 2 + Number(s.goal ?? 0) * 4 + Number(s.pop ?? 0) / 10 + Number(s.wave ?? 0) / 1000;
}

const slotOf = (g: GameId, m: Marks | null): Slot => {
  const s = read<Save>(KEYS[g]);
  return s ? { t: Number(s.t) || 0, s } : { t: m?.gone[g] ?? 0, s: null };
};

export class Sync {
  private busy: Promise<boolean> | null = null;
  private last: CloudSave<Bundle> | null = null;

  constructor(private cloud: Cloud) {}

  /** Remember that a game was started over, so the account's copy does not bring it back. */
  reset(g: GameId) {
    const m = read<Marks>(MARKS);
    if (m) write(MARKS, { ...m, gone: { ...m.gone, [g]: Date.now() } });
  }

  private merge(remote: Bundle | null, m: Marks, first: boolean, playing: GameId | null) {
    const take: GameId[] = [];
    const games = {} as Record<GameId, Slot>;
    for (const g of IDS) {
      const L = slotOf(g, m), R = remote?.games?.[g] ?? { t: 0, s: null };
      let mine: boolean;
      // an older copy of the page does not know the newest game: that is no reason to lose it
      if (g === playing || (remote && !remote.games?.[g])) mine = true;
      else if (first) {
        const d = progress(L.s) - progress(R.s);
        mine = d > 0 || (d === 0 && L.t >= R.t);
      } else mine = R.t === m.t[g] || (L.t !== m.t[g] && L.t >= R.t);
      games[g] = mine ? L : R;
      if (!mine) take.push(g);
    }
    const coins = { ...(remote?.coins ?? {}) };
    delete coins[m.dev];
    const others = round(Object.values(coins).reduce((a, b) => a + (Number(b) || 0), 0));
    purse.save();
    coins[m.dev] = round(purse.coins - m.others);
    return { data: { v: 3, games, coins } as Bundle, take, others };
  }

  /**
   * Bring this device and the account in step. Resolves true when a save on this device was replaced
   * by a newer one, so the start screen must be reloaded. Throws when there is no connection.
   */
  run(playing: GameId | null): Promise<boolean> {
    return (this.busy ??= this.once(playing).finally(() => (this.busy = null)));
  }

  private async once(playing: GameId | null): Promise<boolean> {
    for (let tries = 0; tries < 4; tries++) {
      const remote = await this.cloud.load<Bundle>();
      const uid = this.cloud.uid;
      if (!uid) return false;
      let m = read<Marks>(MARKS);
      // someone else's games are still here (their sign-in ran out): this account starts from its own copy
      if (m && m.uid !== uid) {
        if (playing) return false;
        this.clear();
        m = null;
      }
      const first = !m?.joined;
      // joining an account may swap saves, which must not happen under a running game
      if (first && playing) return false;
      if (!m) {
        // keep this device's number before sending, so an interrupted first sync never counts its coins twice
        m = newMarks(uid);
        write(MARKS, m);
      }
      const { data, take, others } = this.merge(remote?.data ?? null, m, first, playing);
      const same = remote && plain(remote.data) === plain(data);
      const updated = same ? remote.updated : await this.cloud.put(data, remote?.updated ?? null);
      if (updated === null) continue; // another device saved in between: look again
      this.last = { data, updated };
      const now = read<Marks>(MARKS) ?? m;
      for (const g of take) write(KEYS[g], data.games[g].s);
      purse.coins = Math.max(0, purse.coins + others - m.others);
      purse.save();
      const t = {} as Record<GameId, number>;
      for (const g of IDS) {
        t[g] = data.games[g].t;
        if (take.includes(g)) now.gone[g] = data.games[g].s ? undefined : t[g];
      }
      write(MARKS, { ...now, uid, dev: m.dev, joined: true, t, others });
      return take.length > 0;
    }
    throw new Error('busy');
  }

  /** The page is closing: one last send. If another device saved since, it is ignored and the next visit sorts it out. */
  leave(playing: GameId | null) {
    const m = read<Marks>(MARKS);
    if (!this.last || !m?.joined || m.uid !== this.cloud.uid) return;
    const { data } = this.merge(this.last.data, m, false, playing);
    if (plain(data) !== plain(this.last.data)) this.cloud.putLast(data, this.last.updated);
  }

  /** Take the games and coins off this device (they stay in the account). */
  clear() {
    for (const g of IDS) write(KEYS[g], null);
    write(MARKS, null);
    this.last = null;
    purse.coins = 0;
    purse.save();
  }
}
