/**
 * The scouts: three soldiers and a truck, out through the gate to see what the old world left behind. While they
 * are away they are not on the wall, and the further they go the more there is to find, and to go wrong.
 */
import { DAY, GOODS, SPEC, type Good, type Plan } from './plan';
import { pick } from '../game/util';

export const PARTY = 3;
interface Place {
  name: string;
  text: string;
  hours: number;
  risk: number;
  coins: number;
  goods: Partial<Record<Good, number>>;
  /** people waiting to be found, and whether there are arms to bring home */
  people?: number;
  arms?: boolean;
  /** which title the town must have */
  rank: number;
}
export const PLACES: Place[] = [
  { name: 'Marrow Farm', text: 'Barns, a woodpile, and nobody home.', hours: 4, risk: 0.06, coins: 90, goods: { log: 14, smoked: 8 }, rank: 1 },
  { name: 'The jam on Harrow Road', text: 'Two hundred cars that never got anywhere.', hours: 6, risk: 0.16, coins: 240, goods: { plank: 10 }, rank: 1 },
  { name: 'Radio Hill', text: 'Somebody up there is still flashing a lamp.', hours: 8, risk: 0.22, coins: 120, goods: {}, people: 4, rank: 1 },
  { name: 'The drowned timber yard', text: 'Sawn planks by the stack, if the water is down.', hours: 10, risk: 0.28, coins: 160, goods: { plank: 40 }, rank: 2 },
  { name: 'The army stores at Coldwater', text: 'Rifles, steel arrows and tins. It is full of the dead.', hours: 13, risk: 0.42, coins: 500, goods: { smoked: 12 }, arms: true, rank: 2 },
];
export interface Find { place: Place; bad: boolean; coins: number; goods: [Good, number][]; people: number; arms: boolean }
export interface SavedScouts { out?: number[][]; seen?: number[]; trips?: number }

export class Scouts {
  /** parties on the road: which place, and when they are due back */
  out: { i: number; back: number }[] = [];
  /** when each place is worth another visit */
  private seen = PLACES.map(() => 0);
  trips = 0;
  onBack: (f: Find) => void = () => undefined;

  constructor(private plan: Plan) {}
  /** one party from the hall, and another once there is an army */
  get parties() {
    return 1 + +this.army;
  }
  private get army() {
    return this.plan.list.some((b) => b.kind === 'base' && b.linked && (this.plan.staff.get(b) ?? 0) >= PARTY);
  }
  risk(p: Place) {
    return p.risk * (this.army ? 0.5 : 1);
  }
  private worth() {
    return Math.min(2.4, 1 + this.plan.people / 70);
  }
  /** why they cannot go, or nothing */
  why(i: number, clock: number, rank: number, active: boolean) {
    if (rank < PLACES[i].rank) return 'The town has to grow first';
    if (active) return 'Not while the dead are here';
    if (this.out.some((o) => o.i === i)) return 'They are there now';
    if (this.out.length >= this.parties) return 'The scouts are out already';
    if (this.seen[i] > clock) return 'Picked clean for now';
    return '';
  }
  send(i: number, clock: number) {
    this.out.push({ i, back: clock + PLACES[i].hours / 24 });
    this.trips++;
  }
  update(clock: number, active: boolean) {
    // nobody opens the gate to them in the middle of a raid
    if (active) return;
    for (const o of [...this.out]) {
      if (clock < o.back) continue;
      this.out.splice(this.out.indexOf(o), 1);
      this.seen[o.i] = clock + 2;
      const place = PLACES[o.i], bad = Math.random() < this.risk(place), k = this.worth() * (bad ? 0.4 : 1) * (0.85 + Math.random() * 0.3);
      this.onBack({
        place, bad, coins: Math.round(place.coins * k), goods: (Object.entries(place.goods) as [Good, number][]).map(([g, n]) => [g, Math.round(n * k)]), people: bad ? 0 : (place.people ?? 0), arms: !bad && !!place.arms,
      });
    }
  }
  card(clock: number, rank: number, active: boolean, risky: string) {
    const at = (t: number) => {
      const h = (t % 1) * 24;
      return `${String(Math.floor(h)).padStart(2, '0')}:00`;
    };
    return `<h4>Scouting</h4><p>Three soldiers and a truck go out to look for anything the town can use. While they are away they cannot fight.${this.army ? ' With an army behind them the danger is halved.' : ' An army base sends a second party, and halves the danger.'}</p>${risky ? `<p class="warn">${risky}</p>` : ''}${this.out.map((o) => `<p class="up">At ${PLACES[o.i].name}. Back at ${at(o.back)}.</p>`).join('')}` +
      PLACES.map((p, i) => {
        const why = this.why(i, clock, rank, active), k = this.worth(), loot = [`${Math.round(p.coins * k)} coins`, ...(Object.entries(p.goods) as [Good, number][]).map(([g, n]) => `${Math.round(n * k)} ${GOODS[g].name}`), ...(p.people ? [`up to ${p.people} people`] : []), ...(p.arms ? ['better weapons for one squad'] : [])];
        return `<h5>${p.name}</h5><p>${p.text}</p><p class="dim">Gone ${p.hours} hours (about ${Math.round((p.hours / 24) * DAY)} seconds of play). Danger ${Math.round(this.risk(p) * 100)}%. About ${loot.join(', ')}.</p>${why ? `<p class="dim">${why}</p>` : `<div><button data-act="go:${i}">Send the scouts</button></div>`}`;
      }).join('') + '<div><button data-act="done" class="soft">Close</button></div>';
  }
  /** a squad whose weapons can still be made better */
  squad() {
    const l = this.plan.list.filter((b) => (b.kind === 'base' || b.kind === 'nest' || b.kind === 'barracks' || b.kind === 'post') && !b.level && !b.down);
    return l.sort((a, b) => SPEC[b.kind].cost - SPEC[a.kind].cost)[0] ?? null;
  }
  get saved(): SavedScouts {
    return { out: this.out.map((o) => [o.i, Math.round(o.back * 1000) / 1000]), seen: this.seen.map((n) => Math.round(n * 100) / 100), trips: this.trips };
  }
  restore(s: SavedScouts = {}) {
    this.out = (s.out ?? []).filter((o) => PLACES[o[0]]).map(([i, back]) => ({ i, back }));
    this.seen = PLACES.map((_, i) => s.seen?.[i] ?? 0);
    this.trips = s.trips ?? 0;
  }
}
/** what they say when they are back */
export const TALES = ['Everybody back, nobody bitten.', 'They were singing when they came through the gate.', 'The truck will never be the same again.', 'They say there is more where that came from.'];
export const tale = () => pick(TALES);
