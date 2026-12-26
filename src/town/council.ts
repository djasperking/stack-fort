/**
 * Who runs Lantern Ford besides the mayor: five elected councillors from four groups, the laws they vote on,
 * the big plans they must agree to, the three people in the finance office, loans, budgets, and the
 * matters townspeople bring to the mayor's door. Nothing here draws anything: the town asks for a card's text.
 */
import { file } from '../game/files';
import { clamp, pick, rand } from '../game/util';
import { armed, GOODS, SPEC, plain, type Fx, type Good, type Kind, type Plan } from './plan';
import { safe } from './ui';
import { PEOPLE } from './folk';

export type Group = 'timber' | 'river' | 'wall' | 'home';
export const GROUPS: Group[] = ['timber', 'river', 'wall', 'home'];
const GROUP: Record<Group, { name: string; wants: string; colour: string }> = {
  timber: { name: 'Timber Guild', wants: 'work and trade', colour: '#d98a3a' },
  river: { name: 'River Folk', wants: 'the river and fair prices', colour: '#4fa3c8' },
  wall: { name: 'Wall Watch', wants: 'a strong wall', colour: '#8fae5a' },
  home: { name: 'Hearth and Home', wants: 'a good life for families', colour: '#d97a9a' },
};
/** the people the story knows sit in their group's first chair */
const FIRST: Partial<Record<Group, [string, string]>> = { river: ['Tam', 'tam'], wall: ['Isla', 'archer'], home: ['Elin', 'elin'] };

/** -2 (hates it) to 2 (loves it): timber, river, wall, home */
type Views = [number, number, number, number];
interface Law { id: string; name: string; text: string; views: Views; head?: number; flat?: number; fx: (x: Fx) => void }
const LAWS: Law[] = [
  { id: 'long', name: 'Longer working days', text: 'Workplaces make 20% more. Everyone is tired.', views: [2, 1, 0, -2], fx: (x) => ((x.work += 0.2), (x.mood -= 10)) },
  { id: 'rest', name: 'A day of rest', text: 'People are much happier. Workplaces make 12% less.', views: [-1, 0, 0, 2], fx: (x) => ((x.work -= 0.12), (x.mood += 9)) },
  { id: 'night', name: 'Evening classes', text: 'Grown-ups learn too: 20% more learning in everything made.', views: [1, 0, -1, 2], head: 0.6, fx: (x) => (x.learn += 0.2) },
  { id: 'bus', name: 'Free buses', text: 'No fares, and people like it.', views: [0, -1, 0, 2], flat: 20, fx: (x) => ((x.freeBus = true), (x.mood += 4)) },
  { id: 'trees', name: 'Plant two for every one', text: 'Felled trees grow back twice as fast.', views: [2, 1, -1, 0], flat: 45, fx: (x) => (x.trees *= 2) },
  { id: 'drill', name: 'Everybody trains', text: 'Guards shoot 30% faster. Nobody enjoys the drills.', views: [0, 0, 2, -1], flat: 20, fx: (x) => ((x.shots += 0.3), (x.mood -= 4)) },
  { id: 'supper', name: 'Free suppers', text: 'Food for 20 more, and a warm room for everybody.', views: [-1, 1, 0, 2], head: 0.9, fx: (x) => ((x.food += 20), (x.mood += 7)) },
  { id: 'open', name: 'The open gate', text: 'Families arrive twice as fast. A few bring illness.', views: [1, 1, -2, 1], flat: 15, fx: (x) => ((x.grow *= 2), (x.ill *= 1.5)) },
  { id: 'fair', name: 'Market days', text: 'Every market visit earns twice as much.', views: [1, 2, -1, 0], flat: 35, fx: (x) => (x.visit *= 2) },
];
const MOST_LAWS = 3;

/** buildings the council has to agree to; the town can have one of each */
export const PLANS: { kind: Kind; views: Views; text: string }[] = [
  { kind: 'tower', views: [0, 1, 1, 1], text: 'Clean water for every home on a road, however far away.' },
  { kind: 'power', views: [2, 1, 0, 0], text: 'Every workplace makes 20% more.' },
  { kind: 'stage', views: [-1, 0, 0, 2], text: 'The whole town is happier, and has somewhere to go.' },
  { kind: 'lantern', views: [1, 2, -2, 1], text: 'A light the whole valley can see. Everybody will come to it. Everybody, and everything.' },
];

/** the roads out of the valley, opened one after another; each brings buyers who pay more */
const ROADS: { name: string; cost: number; text: string }[] = [
  { name: 'The Harrow bridge', cost: 6000, text: 'It has been down since the first winter. Their carts go round by the hills.' },
  { name: 'The pass road', cost: 10000, text: 'Eleven miles of fallen rock, and a village on the other side that nobody has heard from.' },
  { name: 'Saltmarsh harbour', cost: 16000, text: 'There is a crane there, and boats, and four families keeping the light on.' },
  { name: 'The old railway', cost: 24000, text: 'The rails are good. It only needs sleepers, a tunnel dug out, and somebody brave.' },
  { name: 'The city gates', cost: 36000, text: 'Nobody has opened them for three years. Someone inside has started to ring a bell.' },
];
const ROAD_PAYS = 0.06, FEAST_EVERY = 5;

type Job = 'treasurer' | 'trader' | 'auditor';
const JOBS: Record<Job, { name: string; does: (n: number) => string }> = {
  treasurer: { name: 'Treasurer', does: (n) => `Savings earn ${(n * 0.3).toFixed(1)}% a day, and loans cost less` },
  trader: { name: 'Trade agent', does: (n) => `Buyers pay ${n * 5}% more` },
  auditor: { name: 'Auditor', does: (n) => `Running costs ${n * 6}% lower, and nobody steals` },
};
const ALL_JOBS = Object.keys(JOBS) as Job[];
/** quirk: 0 none, 1 cheap but light-fingered, 2 to 5 well liked by a group */
interface Officer { name: string; skill: number; quirk: number }

const SPENDS = [
  { id: 'care', name: 'School and doctors', less: 'Slower learning, more illness', more: 'Faster learning, half the illness' },
  { id: 'guard', name: 'Wall and guards', less: 'Guards shoot slower', more: 'Guards shoot and menders mend faster' },
  { id: 'street', name: 'Streets and parks', less: 'People are less happy', more: 'Happier people, and more arrive' },
];

interface Seat { name: string; group: Group; face: string; quirk: number; ask: { kind: Kind; n: number } | null }
const ASKS: Record<Group, Kind[]> = { timber: ['camp', 'mill', 'depot'], river: ['dock', 'smoke', 'stop', 'market'], wall: ['post', 'barracks', 'base', 'nest', 'yard'], home: ['park', 'garden', 'well', 'school', 'clinic'] };

interface Pledge { id: string; text: (t: Host) => string; ok?: (t: Host) => boolean; from: (t: Host) => number; done: (t: Host, from: number) => boolean }
const PLEDGES: Pledge[] = [
  { id: 'park', text: () => 'Two more parks', from: (t) => t.plan.count('park'), done: (t, n) => t.plan.count('park') >= n + 2 },
  { id: 'people', text: () => 'Homes for 12 more people', from: (t) => t.plan.beds, done: (t, n) => t.plan.beds >= n + 12 },
  { id: 'happy', text: () => 'At least 80% happy on election day', from: () => 0, done: (t) => t.plan.happy >= 80 },
  { id: 'tax', text: () => 'No high taxes', ok: (t) => t.plan.rate < 2, from: () => 0, done: () => true },
  { id: 'wall', text: () => 'Nothing gets through the wall', from: (t) => t.council.lost, done: (t, n) => t.council.lost <= n },
  { id: 'post', text: () => 'One more guard post', from: (t) => t.plan.count('post'), done: (t, n) => t.plan.count('post') > n },
  { id: 'debt', text: () => '1,000 coins in the chest on election day', from: () => 0, done: (t) => t.fund >= 1000 },
];

/** what a choice does. Coins and people grow with the town. */
interface Does { coins?: number; mood?: number; fear?: number; ill?: number; learn?: number; people?: number; goods?: [Good, number]; trust?: Partial<Record<Group, number>>; say: string }
interface Choice { label: string; does: Does; risk?: { chance: number; does: Does } }
interface Matter { id: string; who: string; title: string; text: string; when?: (t: Host) => boolean; pick: Choice[] }
/** the last choice is what happens when the mayor says nothing */
const MATTERS: Matter[] = [
  { id: 'harrow', who: 'A rider from Harrow', title: 'Harrow is burning', text: 'Half of Harrow burned last night. They are asking for forty planks, and they cannot pay for them.', when: (t) => t.held('plank') >= 40, pick: [
    { label: 'Send the planks', does: { goods: ['plank', -40], mood: 6, trust: { home: 8, timber: -3 }, say: 'Harrow will not forget it' }, risk: { chance: 0.4, does: { goods: ['plank', -40], coins: 500, mood: 6, trust: { home: 8 }, say: 'Harrow sent back a cart of tools and coins to say thank you' } } },
    { label: 'Sell them cheaply', does: { goods: ['plank', -40], coins: 160, trust: { timber: 4, home: -3 }, say: 'Forty planks went to Harrow' } },
    { label: 'We need them here', does: { trust: { timber: 3, home: -6 }, mood: -3, say: 'The rider went home with nothing' } } ] },
  { id: 'wedding', who: 'Two very nervous people', title: 'A wedding', text: 'They met on the number one bus. They would like to be married in the square, and to invite the whole town.', pick: [
    { label: 'Pay for the party', does: { coins: -200, mood: 10, trust: { home: 6 }, say: 'They danced until the lamps went out' } },
    { label: 'Give them your blessing', does: { mood: 3, say: 'It was a small wedding, and a good one' } } ] },
  { id: 'den', who: 'The school bell-ringer', title: 'A hole under the wall', text: 'The children have dug a tunnel under the wall to get to the blackberries. It is a very good tunnel. That is the trouble.', when: (t) => t.plan.kids > 5, pick: [
    { label: 'Fill it with stone', does: { coins: -120, trust: { wall: 8 }, say: 'The tunnel is gone. The children are not speaking to you' } },
    { label: 'Put a gate on it', does: { coins: -60, mood: 4, trust: { wall: -6, home: 5 }, say: 'There was blackberry pie for everyone' }, risk: { chance: 0.25, does: { coins: -60, fear: 10, ill: 2, trust: { wall: -10 }, say: 'Something came in by the tunnel. Two people were hurt' } } },
    { label: 'Pretend you did not see', does: { trust: { wall: -8 }, mood: 2, say: 'Isla found the tunnel, and asked who knew' } } ] },
  { id: 'strike', who: 'Eleven loggers with folded arms', title: 'Sore hands', text: 'They have put the axes down. They want gloves, a hot dinner and somebody to say thank you.', when: (t) => t.plan.count('camp') > 0, pick: [
    { label: 'Gloves, dinner and thanks', does: { coins: -250, trust: { timber: 14 }, mood: 2, say: 'The axes started again before dinner was over' } },
    { label: 'Go and work a day with them', does: { trust: { timber: 9, river: -2 }, say: 'You cannot lift your arms, but they liked it' } },
    { label: 'Tell them to get on with it', does: { trust: { timber: -14 }, mood: -4, say: 'They went back to work. Slowly' } } ] },
  { id: 'otters', who: 'Tam, with wet boots', title: 'Otters', text: 'There are otters under the dock. They are eating our fish. I have not seen an otter in nine years and I would not like to be the one who chases them off.', when: (t) => t.plan.count('dock') > 0, pick: [
    { label: 'Leave them be', does: { goods: ['fish', -20], mood: 7, trust: { river: 8 }, say: 'Half the town came to look at the otters' } },
    { label: 'Move them upriver', does: { coins: -100, trust: { river: 2 }, say: 'The otters moved upriver, complaining' } } ] },
  { id: 'stranger', who: 'The night guard', title: 'Someone at the gate', text: 'A man came out of the dark with four children behind him. One of them is coughing. The Wall Watch wants to wait until morning.', when: (t) => t.plan.beds - t.plan.people > 4, pick: [
    { label: 'Open the gate now', does: { people: 5, mood: 4, trust: { home: 8, wall: -6 }, say: 'Five more for supper' }, risk: { chance: 0.35, does: { people: 5, ill: 4, trust: { home: 6, wall: -8 }, say: 'They are safe, but the cough is going round' } } },
    { label: 'Send the doctor out first', does: { coins: -150, people: 5, trust: { home: 5, wall: 5 }, say: 'All five are well, and all five are in' } },
    { label: 'Wait for the morning', does: { trust: { wall: 6, home: -8 }, mood: -3, say: 'In the morning there was nobody there' } } ] },
  { id: 'band', who: 'A woman with a trombone', title: 'The town band', text: 'We have a trombone, two fiddles and a boy who hits things. We practise at six every morning. There have been letters.', pick: [
    { label: 'Buy them a drum', does: { coins: -150, mood: 6, say: 'The band is louder now, and somehow better' } },
    { label: 'Ask them to play at noon', does: { mood: 3, trust: { home: 3 }, say: 'The band plays at noon. Everybody slept in' } } ] },
  { id: 'merchant', who: 'A man with very clean shoes', title: 'A wonderful offer', text: 'Four hundred coins today, he says, and he will bring back a thousand by the end of the week. He will not say how.', when: (t) => t.fund > 900, pick: [
    { label: 'Give him the 400', does: { coins: -400, trust: { timber: -4, river: -4 }, say: 'Nobody has seen the man with the clean shoes since' }, risk: { chance: 0.35, does: { coins: 600, say: 'He came back! With a thousand coins, and no shoes at all' } } },
    { label: 'Show him the gate', does: { trust: { river: 3 }, say: 'He left. He seemed to be in a hurry' } } ] },
  { id: 'thief', who: 'The storekeeper', title: 'Bread is going missing', text: 'Two loaves a night. We watched, and it is a boy of nine. He is taking it to somebody. He will not tell us who.', pick: [
    { label: 'Follow him', does: { people: 1, mood: 5, trust: { home: 7 }, say: 'It was his grandmother, too proud to ask. She has a bed now' } },
    { label: 'Leave a third loaf out', does: { mood: 4, trust: { home: 4 }, say: 'In the morning there was a drawing where the bread had been' } },
    { label: 'Lock the store', does: { trust: { home: -7, wall: 2 }, say: 'The bread is safe' } } ] },
  { id: 'watch', who: 'Isla', title: 'Tired eyes', text: 'My people have been on that wall every night for weeks. They will not complain, so I am doing it for them. A stove, Mayor. And a night off.', when: (t) => t.plan.count('post') > 0, pick: [
    { label: 'A stove in every post', does: { coins: -300, trust: { wall: 15 }, say: 'You can smell toast from the wall' } },
    { label: 'Ask for volunteers', does: { trust: { wall: 7, home: -3 }, say: 'Forty people put their hands up' } },
    { label: 'Not this month', does: { trust: { wall: -10 }, say: 'Isla nodded, and said nothing' } } ] },
  { id: 'book', who: 'The oldest woman in town', title: 'Everything I remember', text: 'I am ninety-one and I know how to make soap, set a bone and read the weather. Somebody had better write it down.', pick: [
    { label: 'Print it for everyone', does: { coins: -350, learn: 0.08, mood: 2, trust: { home: 5 }, say: 'There is one in every house. Chapter four is about soap' } },
    { label: 'Send the children to write', does: { learn: 0.03, mood: 2, say: 'It took nine children four days' } } ] },
  { id: 'nets', who: 'Three fishermen and a net', title: 'Whose bank is it?', text: 'The loggers have stacked their timber on the bank where the nets are dried. Both sides say they were there first.', when: (t) => t.plan.count('dock') > 0 && t.plan.count('camp') > 0, pick: [
    { label: 'It belongs to the nets', does: { trust: { river: 12, timber: -9 }, say: 'The nets are back on the bank' } },
    { label: 'It belongs to the timber', does: { trust: { timber: 12, river: -9 }, say: 'The nets are drying on the school fence' } },
    { label: 'Build racks for both', does: { coins: -300, trust: { timber: 5, river: 5 }, say: 'Both sides say they won' } } ] },
  { id: 'comet', who: 'Wren', title: 'A light in the sky', text: 'There is a star with a tail. I am the only one who has seen it because everybody is asleep. Can we put the lamps out tonight, just for an hour? Please?', pick: [
    { label: 'Put out the lamps', does: { mood: 9, fear: 3, trust: { wall: -5, home: 6 }, say: 'The whole town lay down in the road and looked up' } },
    { label: 'Keep the lamps lit', does: { trust: { wall: 4 }, say: 'Wren drew it for you instead' } } ] },
];

/** the days between one election and the next, and from a lost one to the next chance */
const TERM = 10, AGAIN = 4;
/** the town asks for a council at this size */
export const COUNCIL_AT = 60;
export type Tab = 'town' | 'laws' | 'plans' | 'money';

/** what the council needs to know of the town, and can do to it */
export interface Host {
  plan: Plan;
  fund: number;
  council: Council;
  held(g: Good): number;
  /** from the stores; what is not there is not taken */
  give(g: Good, n: number): void;
  fall(n: number): number;
  welcome(n: number): void;
  tell(text: string, bad?: boolean): void;
  cheer(title: string, sub: string, good: boolean): void;
  place(k: Kind): void;
  picture(k: Kind): string;
}
interface Vote { what: string; yes: string[]; no: string[]; need: number }
interface Saved { s: [number | string, number, number, (string | number)[]?][]; tr: number[]; laws: string[]; ok: string[]; poll: number; term: number; pl: [string, number, number] | null; kept: number; keptN: number; weak: number; lost: number; team: (([number, number, number]) | null)[]; sp: number[]; loan: number[]; cheer: number; m: [string, number] | null; mt: number; seen: string[]; voted: number; sup: number; old?: [string, number, number] | null; roads?: number; feast?: number }

const code = (n: string) => PEOPLE.indexOf(n);
const coins = (n: number) => Math.round(n).toLocaleString('en-GB');

export class Council {
  seats: Seat[] = [];
  trust: Record<Group, number> = { timber: 50, river: 50, wall: 50, home: 50 };
  laws: string[] = [];
  /** the big plans they have said yes to */
  agreed: Kind[] = [];
  /** the day of the next election, or -1 before the first has been called; and how many there have been */
  poll = -1;
  term = 0;
  pledge: { id: string; from: number; broken: boolean } | null = null;
  /** how the last promise ended: 1 kept, -1 broken; and how many were kept */
  kept = 0;
  keptAll = 0;
  /** the mayor lost the last vote */
  weak = false;
  /** raids that got through */
  lost = 0;
  team: Record<Job, Officer | null> = { treasurer: null, trader: null, auditor: null };
  private offers: Partial<Record<Job, Officer[]>> = {};
  /** 0 thrifty, 1 normal, 2 generous */
  spend = [1, 1, 1];
  loan = { left: 0, day: 0 };
  /** a good or bad mood that wears off */
  cheer = 0;
  matter: { id: string; day: number } | null = null;
  private later = false;
  private nextMatter = 0;
  private seen: string[] = [];
  private voted = -1;
  private supper = -1;
  /** how many of the valley's roads are open again, and the day of the last festival */
  roads = 0;
  private feast = -9;
  tab: Tab = 'town';
  private last: Vote | null = null;
  private day = 0;
  constructor(private t: Host) {}

  get open() {
    return this.term > 0;
  }
  /** people go to the town hall to vote */
  voting(clock: number) {
    return this.poll === Math.floor(clock) && (clock % 1) * 24 > 7;
  }
  /** something is waiting for the mayor */
  get calls(): string {
    return this.matter ? 'Someone to see you' : this.poll >= 0 && this.day >= this.poll - 1 && !this.pledge ? 'Make a promise' : !this.term && this.poll < 0 && this.t.plan.people >= COUNCIL_AT ? 'Call an election' : '';
  }
  get seated() {
    return ALL_JOBS.filter((j) => this.team[j]).length;
  }
  built(k: Kind) {
    return this.t.plan.list.some((b) => b.kind === k && b.linked);
  }
  private wage(o: Officer) {
    return Math.round(o.skill * (18 + this.t.plan.people * 0.25) * (o.quirk === 1 ? 0.5 : 1));
  }
  /** what a loan costs, as part of what is borrowed */
  private get interest() {
    return 0.2 - (this.team.treasurer?.skill ?? 0) * 0.04;
  }
  private spendCost(i: number, level = this.spend[i]) {
    const P = this.t.plan, n = level - 1;
    if (!n) return 0;
    const men = P.list.reduce((a, b) => a + (armed(b.kind) || b.kind === 'yard' ? (P.staff.get(b) ?? 0) : 0), 0);
    return Math.round([P.people * (n > 0 ? 1 : -0.4), men * (n > 0 ? 14 : -5), P.people * (n > 0 ? 1.2 : -0.4)][i]);
  }

  /** work out what everything the council does comes to */
  reckon() {
    const x = plain(), P = this.t.plan, n = P.people, T = this.team;
    for (const l of LAWS) {
      if (!this.laws.includes(l.id)) continue;
      l.fx(x);
      x.cost += (l.flat ?? 0) + (l.head ?? 0) * n;
    }
    this.spend.forEach((s, i) => {
      x.cost += this.spendCost(i);
      if (s === 1) return;
      const up = s > 1;
      if (i === 0) {
        x.learn += up ? 0.1 : -0.1;
        x.ill *= up ? 0.5 : 1.6;
      } else if (i === 1) {
        x.shots += up ? 0.25 : -0.2;
        x.mend *= up ? 1.6 : 0.7;
      } else {
        x.mood += up ? 5 : -7;
        x.grow *= up ? 1.4 : 0.8;
      }
    });
    for (const j of ALL_JOBS) if (T[j]) x.cost += this.wage(T[j]!);
    if (T.trader) x.sale += T.trader.skill * 0.05;
    x.sale += this.roads * ROAD_PAYS;
    if (T.auditor) x.keep -= T.auditor.skill * 0.06;
    if (T.treasurer) x.cost -= Math.min(20000, Math.max(0, this.t.fund)) * T.treasurer.skill * 0.003;
    if (this.built('power') && P.list.some((b) => b.kind === 'power' && P.staff.get(b))) x.work += 0.2;
    if (this.built('stage')) x.mood += 7;
    if (this.built('lantern')) {
      x.mood += 8;
      x.shots += 0.25;
      x.grow *= 1.5;
    }
    x.mood += this.cheer;
    P.fx = x;
  }
  live(days: number) {
    this.cheer -= Math.sign(this.cheer) * Math.min(Math.abs(this.cheer), days * 3);
    if (this.t.plan.rate === 2) for (const p of [this.pledge, this.old]) if (p?.id === 'tax') p.broken = true;
  }

  /* ---------------------------------------------------------------- the calendar */

  /** the first thing each morning */
  morning(day: number) {
    this.day = day;
    const t = this.t, P = t.plan;
    this.offers = {};
    // people drift back to how they feel about the town itself
    for (const g of GROUPS) this.trust[g] += (50 + (P.happy - 65) * 0.4 - this.trust[g]) * 0.09;
    if (this.matter && day > this.matter.day + 1) this.settle(-1);
    if (!this.open) return;
    if (this.loan.left > 0) {
      const n = Math.min(this.loan.left, this.loan.day);
      t.fund -= n;
      this.loan.left -= n;
      if (this.loan.left < 1) {
        this.loan.left = 0;
        t.tell('The loan is paid off');
      }
    }
    for (const j of ALL_JOBS) {
      const o = this.team[j];
      if (o?.quirk === 1 && Math.random() < (this.team.auditor && j !== 'auditor' ? 0.02 : 0.07)) {
        const n = this.team.auditor && j !== 'auditor' ? 0 : Math.round(Math.min(2500, Math.max(0, t.fund) * 0.1));
        t.fund -= n;
        this.team[j] = null;
        t.tell(n ? `${o.name} the ${JOBS[j].name.toLowerCase()} has gone, and so have ${coins(n)} coins` : `The auditor caught ${o.name} with a hand in the chest`, true);
      }
    }
    for (const s of this.seats) {
      if (!s.ask && Math.random() < 0.3) this.ask(s);
    }
    if (day === this.poll - 1) t.tell('The election is tomorrow. The town wants a promise from you');
    if (day === this.poll) t.tell('Election day: people are voting at the town hall');
    if (!this.matter && day >= this.nextMatter && day !== this.poll) {
      let l = MATTERS.filter((m) => !this.seen.includes(m.id) && (!m.when || m.when(t)));
      if (!l.length) {
        this.seen = this.seen.slice(-3);
        l = MATTERS.filter((m) => !this.seen.includes(m.id) && (!m.when || m.when(t)));
      }
      if (l.length) {
        const m = pick(l);
        this.matter = { id: m.id, day };
        this.later = false;
        this.seen.push(m.id);
        t.tell(`${m.who}: "${m.title}"`);
      }
    }
  }
  private ask(s: Seat) {
    const kind = pick(ASKS[s.group]);
    s.ask = { kind, n: this.t.plan.count(kind) + 1 };
  }
  /** every second or so: has somebody been given what they asked for? */
  look(clock: number) {
    this.day = Math.floor(clock);
    for (const s of this.seats)
      if (s.ask && this.t.plan.count(s.ask.kind) >= s.ask.n) {
        s.ask = null;
        this.feel(s.group, 14);
        this.t.tell(`${s.name} thanks you. The ${GROUP[s.group].name} trusts you more`);
      }
    if (this.poll >= 0 && clock >= this.poll + 18 / 24) this.count();
  }
  private feel(g: Group, n: number) {
    // the more they trust you already, the harder it is to win more
    this.trust[g] = clamp(this.trust[g] + (n > 0 ? n * Math.min(1, (100 - this.trust[g]) / 45) : n), 0, 100);
  }

  /* ---------------------------------------------------------------- elections */

  /** how strong each group is just now, from the town itself */
  private strength(): Record<Group, number> {
    const P = this.t.plan, at = (...k: Kind[]) => P.list.reduce((a, b) => a + (k.includes(b.kind) ? (P.staff.get(b) ?? 0) : 0), 0);
    return { timber: 8 + at('camp', 'mill', 'depot', 'power'), river: 8 + at('dock', 'smoke') * 1.2, wall: 8 + at('post', 'barracks', 'base', 'nest', 'yard') * 1.2 + Math.max(0, P.fear) * 1.5, home: 8 + P.kids * 0.5 + P.count('park') * 1.5 };
  }
  /** what share of the town would vote for the mayor today */
  get standing() {
    const P = this.t.plan, avg = GROUPS.reduce((a, g) => a + this.trust[g], 0) / 4;
    return clamp(40 + (P.happy - 50) * 0.5 + (avg - 50) * 0.4 + (this.pledge && !this.pledge.broken ? 4 : 0) + (this.term ? 0 : 10) - (this.t.fund < 0 ? 12 : 0) - Math.max(0, P.fear) * 0.4, 3, 97);
  }
  private count() {
    const t = this.t, s = this.strength(), votes = GROUPS.map((g) => s[g] * rand(0.75, 1.3)), won = GROUPS.map(() => 0);
    for (let i = 0; i < 5; i++) {
      let best = 0;
      GROUPS.forEach((_, g) => votes[g] / (won[g] + 1) > votes[best] / (won[best] + 1) && (best = g));
      won[best]++;
    }
    const used = new Set(['Tam', 'Isla', 'Elin', 'Wren', ...ALL_JOBS.map((j) => this.team[j]?.name ?? '')]), trade: Record<Group, Kind[]> = { timber: ['camp', 'mill', 'depot'], river: ['dock', 'smoke'], wall: ['post', 'barracks', 'base', 'nest', 'yard'], home: ['school', 'clinic', 'garage'] };
    this.seats = [];
    GROUPS.forEach((group, g) => {
      const all = t.plan.list.flatMap((h) => h.people.filter((p) => !p.kid)), own = all.filter((p) => p.job && trade[group].includes(p.job.kind));
      for (let i = 0; i < won[g]; i++) {
        const first = i ? undefined : FIRST[group], name = first?.[0] ?? this.somebody(used, own.map((p) => p.name));
        used.add(name);
        this.seats.push({ name, group, face: first?.[1] ?? '', quirk: Math.round(rand(-9, 9)), ask: null });
      }
    });
    for (const o of this.seats) if (Math.random() < 0.5) this.ask(o);
    // was the last promise kept?
    this.kept = 0;
    let word = '';
    const p = this.pledge;
    // a promise made for this vote is judged at the next one
    if (this.old) {
      this.kept = this.oldDone();
      word = this.kept > 0 ? ' You kept your promise.' : ' You broke your promise.';
      if (this.kept > 0) this.keptAll++;
      for (const g of GROUPS) this.feel(g, this.kept * 6);
    }
    const share = Math.round(clamp(this.standing + this.kept * (this.kept > 0 ? 7 : 11) + rand(-3, 3), 3, 97));
    this.old = p;
    this.pledge = null;
    this.term++;
    this.weak = share < 50;
    this.poll = this.day + (this.weak ? AGAIN : TERM);
    if (this.weak) {
      t.plan.rate = 0;
      t.cheer('THE TOWN SAID NO', `${share}% for you.${word} Taxes go down, and you have ${AGAIN} days to win them back`, false);
    } else {
      const gift = 200 + t.plan.people * 4;
      t.fund += gift;
      this.cheer = Math.min(12, this.cheer + 6);
      t.cheer(this.term === 1 ? 'THE FIRST COUNCIL' : 'YOU ARE STILL THE MAYOR', `${share}% for you.${word} The town gives ${coins(gift)} coins`, true);
    }
    this.nextMatter = Math.min(this.nextMatter || 1e9, this.day + 1);
  }
  /** the promise that got the mayor elected, to be judged at the next vote */
  private old: { id: string; from: number; broken: boolean } | null = null;
  private oldDone() {
    const o = this.old!, d = PLEDGES.find((p) => p.id === o.id);
    return !o.broken && d?.done(this.t, o.from) ? 1 : -1;
  }
  private somebody(used: Set<string>, first: string[] = []) {
    const l = first.filter((n) => !used.has(n)), all = this.t.plan.list.flatMap((h) => h.people.filter((p) => !p.kid).map((p) => p.name)).filter((n) => !used.has(n));
    return l.length ? pick(l) : all.length ? pick(all) : (PEOPLE.find((n) => !used.has(n)) ?? PEOPLE[0]);
  }

  /* ---------------------------------------------------------------- votes */

  private lean(s: Seat, v: Views) {
    return v[GROUPS.indexOf(s.group)] * 13 + (this.trust[s.group] - 48) * 0.6 + s.quirk;
  }
  private get need() {
    return this.weak ? 4 : 3;
  }
  private vote(what: string, v: Views) {
    const yes: string[] = [], no: string[] = [];
    for (const s of this.seats) (this.lean(s, v) > 8 || (this.lean(s, v) > -8 && Math.random() < 0.5 + this.lean(s, v) / 20) ? yes : no).push(s.name);
    this.voted = this.day;
    this.last = { what, yes, no, need: this.need };
    return yes.length >= this.need;
  }
  /** what the councillors are likely to say */
  private odds(v: Views) {
    let y = 0, n = 0;
    for (const s of this.seats) {
      const l = this.lean(s, v);
      if (l > 8) y++;
      else if (l < -8) n++;
    }
    const m = this.seats.length - y - n;
    return `<p class="odds"><b class="up">${y} for</b>${m ? `<b>${m} not sure</b>` : ''}${n ? `<b class="warn">${n} against</b>` : ''}</p>`;
  }

  /* ---------------------------------------------------------------- what the mayor does */

  /** a button on the council's card; true when something changed */
  act(a: string): 'ok' | 'no' | string {
    const [what, x, y] = a.split(':'), t = this.t;
    const pay = (n: number) => {
      if (n > t.fund) return false;
      t.fund -= n;
      return true;
    };
    if (what === 'tab') {
      this.tab = x as Tab;
      this.last = null;
    } else if (what === 'call') {
      if (t.plan.people < COUNCIL_AT) return `The town needs ${COUNCIL_AT} people first`;
      this.poll = this.day + 1;
      t.tell('Election tomorrow! Make them a promise');
    } else if (what === 'pledge') {
      const p = PLEDGES.find((o) => o.id === x);
      if (!p || this.pledge) return 'no';
      this.pledge = { id: p.id, from: p.from(t), broken: false };
    } else if (what === 'law') {
      const l = LAWS.find((o) => o.id === x);
      if (!l) return 'no';
      if (this.laws.includes(l.id)) {
        this.laws = this.laws.filter((o) => o !== l.id);
        l.views.forEach((v, i) => this.feel(GROUPS[i], -v * 3));
        this.last = null;
      } else {
        if (this.voted === this.day) return 'The council meets once a day';
        if (this.laws.length >= MOST_LAWS) return `The town keeps ${MOST_LAWS} laws at a time. End one first`;
        if (this.vote(l.name, l.views)) {
          this.laws.push(l.id);
          l.views.forEach((v, i) => this.feel(GROUPS[i], v * 3));
        }
      }
    } else if (what === 'plan') {
      const p = PLANS.find((o) => o.kind === x);
      if (!p) return 'no';
      if (this.agreed.includes(p.kind)) {
        t.place(p.kind);
        return 'gone';
      }
      if (this.voted === this.day) return 'The council meets once a day';
      if (this.vote(SPEC[p.kind].name, p.views)) this.agreed.push(p.kind);
    } else if (what === 'later' || what === 'see') this.later = what === 'later';
    else if (what === 'supper') {
      if (this.supper === this.day) return 'They are still full from today';
      if (!pay(this.supperCost)) return `That costs ${this.supperCost} coins`;
      this.supper = this.day;
      for (const g of GROUPS) if (this.seats.some((s) => s.group === g)) this.feel(g, 7);
      t.tell('A long supper, and a few old quarrels put away');
    } else if (what === 'road') {
      const r = ROADS[this.roads];
      if (!r) return 'no';
      if (!pay(r.cost)) return `That costs ${coins(r.cost)} coins`;
      this.roads++;
      this.cheer = Math.min(15, this.cheer + 6);
      t.cheer(`${r.name.toUpperCase()} IS OPEN`, `Buyers pay ${Math.round(this.roads * ROAD_PAYS * 100)}% more than before the roads opened`, true);
    } else if (what === 'feast') {
      if (this.day < this.feast + FEAST_EVERY) return 'Everyone is still tired from the last one';
      if (!pay(this.feastCost)) return `That costs ${coins(this.feastCost)} coins`;
      this.feast = this.day;
      this.cheer = Math.min(15, this.cheer + 12);
      for (const g of GROUPS) this.feel(g, 6);
      t.cheer('FESTIVAL DAY', 'Lanterns in every window, and nobody goes to bed', true);
    } else if (what === 'hire') {
      const j = x as Job, o = this.offers[j]?.[Number(y)];
      if (!o) return 'no';
      this.team[j] = o;
      if (o.quirk > 1) this.feel(GROUPS[o.quirk - 2], 8);
      delete this.offers[j];
    } else if (what === 'fire') this.team[x as Job] = null;
    else if (what === 'spend') this.spend[Number(x)] = Number(y);
    else if (what === 'loan') {
      const n = Number(x);
      if (this.loan.left > 0) return 'Pay back the first loan before the next';
      t.fund += n;
      this.loan.left = Math.round(n * (1 + this.interest));
      this.loan.day = Math.ceil(this.loan.left / 10);
    } else if (what === 'repay') {
      if (!pay(this.loan.left)) return `That costs ${coins(this.loan.left)} coins`;
      this.loan.left = 0;
    } else if (what === 'choose') {
      const c = this.now?.pick[Number(x)];
      if (!c) return 'no';
      const n = this.scaled(c.does.coins ?? 0);
      if (n < 0 && t.fund < -n) return `That costs ${coins(-n)} coins`;
      this.settle(Number(x));
    } else return 'no';
    this.reckon();
    return 'ok';
  }
  private get supperCost() {
    return 100 + Math.round(this.t.plan.people / 10) * 20;
  }
  private get feastCost() {
    return 300 + Math.round(this.t.plan.people / 5) * 60;
  }
  private get now() {
    return MATTERS.find((m) => m.id === this.matter?.id);
  }
  /** a bigger town deals in bigger sums */
  private scaled(n: number) {
    return Math.round((n * clamp(this.t.plan.people / 70, 0.8, 3)) / 10) * 10;
  }
  private settle(i: number) {
    const m = this.now, t = this.t;
    this.matter = null;
    this.nextMatter = this.day + 2 + Math.floor(Math.random() * 2);
    const c = m?.pick.at(i);
    if (!c) return;
    const d = c.risk && Math.random() < c.risk.chance ? c.risk.does : c.does;
    if (d.coins) t.fund += this.scaled(d.coins);
    if (d.mood) this.cheer = clamp(this.cheer + d.mood, -15, 15);
    if (d.fear) t.plan.fear = Math.min(20, t.plan.fear + d.fear);
    if (d.ill) t.fall(d.ill);
    if (d.learn) t.plan.learn = Math.min(1, t.plan.learn + d.learn);
    if (d.goods) t.give(...d.goods);
    if (d.people) t.welcome(d.people);
    for (const g of GROUPS) if (d.trust?.[g]) this.feel(g, d.trust[g]!);
    t.tell(d.say, (d.mood ?? 0) < 0 || !!d.ill || !!d.fear);
  }

  /* ---------------------------------------------------------------- the card */

  card(): string {
    const tabs: [Tab, string][] = [['town', 'Council'], ['laws', 'Laws'], ['plans', 'Big plans'], ['money', 'Finance']];
    const head = `<nav>${tabs.map(([id, n]) => `<button data-act="c:tab:${id}" aria-pressed="${id === this.tab}">${n}</button>`).join('')}</nav>`;
    const foot = '<div><button data-act="done" class="soft">Close</button></div>';
    if (this.matter && this.now && !this.later) return this.matterCard();
    if (!this.open) return `<h4>The town council</h4>${this.first()}${foot}`;
    return `${this.matter ? `<div><button data-act="c:see">${this.now?.who} is waiting</button></div>` : ''}${head}` + { town: () => this.townTab(), laws: () => this.lawTab(), plans: () => this.planTab(), money: () => this.moneyTab() }[this.tab]() + foot;
  }
  private first() {
    const n = this.t.plan.people;
    if (this.poll >= 0) return `<p>The first election is ${this.poll > this.day ? 'tomorrow' : 'today, until six in the evening'}. The town chooses five councillors, and says whether it wants you as its mayor.</p>${this.promise()}`;
    return `<p>Five councillors, chosen by the town. They vote on laws and big plans, and they help you to run the money.</p>${n < COUNCIL_AT ? `<p class="dim">The town will want this when ${COUNCIL_AT} people live here. There are ${n} now.</p>` : '<div><button data-act="c:call">Call the first election</button></div>'}`;
  }
  private promise() {
    if (this.pledge) return `<p>Your promise: <b>${PLEDGES.find((p) => p.id === this.pledge!.id)?.text(this.t)}</b>. The town will check at the election after this one.</p>`;
    const l = PLEDGES.filter((p) => !p.ok || p.ok(this.t)), at = (this.term * 3) % l.length, three = [0, 1, 2].map((i) => l[(at + i) % l.length]);
    return `<h5>What do you promise them?</h5><div>${three.map((p) => `<button data-act="c:pledge:${p.id}">${p.text(this.t)}</button>`).join('')}</div><p class="dim">A promise wins votes. The town checks at the next election whether you kept it.</p>`;
  }
  private result() {
    const v = this.last;
    if (!v) return '';
    const ok = v.yes.length >= v.need, names = (l: string[]) => l.map(safe).join(', ');
    return `<p class="vote ${ok ? 'won' : 'lost'}"><b>${v.what}: ${ok ? 'agreed' : 'turned down'}, ${v.yes.length} to ${v.no.length}</b>${v.yes.length ? `<br>For: ${names(v.yes)}` : ''}${v.no.length ? `<br>Against: ${names(v.no)}` : ''}</p>`;
  }
  private townTab() {
    const soon = this.poll - this.day, old = this.old && PLEDGES.find((p) => p.id === this.old!.id);
    const seats = this.seats.map((s) => `<li>${s.face ? `<img src="${file(`fx/face_${s.face}.webp`)}" alt="">` : `<i style="background:${GROUP[s.group].colour}">${safe(s.name.replace(/^Old /, '')[0])}</i>`}<span><b>${safe(s.name)}</b> <small style="color:${GROUP[s.group].colour}">${GROUP[s.group].name}</small>${s.ask ? `<br><small>Asks for: ${s.ask.n > 1 ? 'another' : 'a'} ${SPEC[s.ask.kind].name.toLowerCase()}</small>` : ''}</span></li>`).join('');
    const bars = GROUPS.map((g) => `<p class="bar"><span>${GROUP[g].name}</span><u><s style="width:${Math.round(this.trust[g])}%;background:${GROUP[g].colour}"></s></u></p>`).join('');
    return `${this.weak ? `<p class="warn">The town voted against you. Laws need four votes now, and taxes stay low until the next election.</p>` : ''}<p>Next election: <b>${soon <= 0 ? 'today' : soon === 1 ? 'tomorrow' : `in ${soon} days`}</b>. If it were today, about ${Math.round(this.standing)}% would choose you.</p>${old ? `<p>Your promise: ${old.text(this.t)} ${this.oldDone() > 0 ? '<span class="up">(on course)</span>' : '<span class="warn">(not yet kept)</span>'}</p>` : ''}${soon <= 1 ? this.promise() : ''}<ul class="seats">${seats}</ul><h5>How much they trust you</h5>${bars}<div><button data-act="c:supper"${this.supper === this.day ? ' disabled' : ''}>Supper with the council · ${this.supperCost}</button></div>`;
  }
  private price(l: Law) {
    const n = Math.round((l.flat ?? 0) + (l.head ?? 0) * this.t.plan.people);
    return n ? ` ${n} coins a day.` : '';
  }
  private lawTab() {
    const on = LAWS.filter((l) => this.laws.includes(l.id)), off = LAWS.filter((l) => !on.includes(l)), met = this.voted === this.day;
    return `${this.result()}<p class="dim">${met ? 'The council has met today. It meets again tomorrow.' : `One vote a day. A law needs ${this.need} of the 5.`} ${on.length} of ${MOST_LAWS} laws in use.</p>${on.map((l) => `<section class="on"><b>${l.name}</b><p>${l.text}${this.price(l)}</p><button data-act="c:law:${l.id}" class="soft">End this law</button></section>`).join('')}${off.map((l) => `<section><b>${l.name}</b><p>${l.text}${this.price(l)}</p>${this.odds(l.views)}<button data-act="c:law:${l.id}"${met || on.length >= MOST_LAWS ? ' disabled' : ''}>Put it to the vote</button></section>`).join('')}`;
  }
  private planTab() {
    const road = ROADS[this.roads], rest = this.feast + FEAST_EVERY - this.day;
    const met = this.voted === this.day;
    return `${this.result()}<p class="dim">${met ? 'The council has met today. It meets again tomorrow.' : `The council votes first: ${this.need} of the 5 must agree. Then you pay and choose the place.`}</p>${PLANS.map((p) => {
      const S = SPEC[p.kind], here = this.t.plan.count(p.kind) > 0, ok = this.agreed.includes(p.kind), pic = this.t.picture(p.kind);
      return `<section${here ? ' class="on"' : ''}>${pic ? `<img src="${pic}" alt="">` : ''}<b>${S.name}</b><p>${p.text}${S.jobs ? ` Needs ${S.jobs} workers.` : ''}</p>${here ? '<p class="up">Built</p>' : ok ? `<button data-act="c:plan:${p.kind}">Choose a place · ${coins(S.cost)}</button>` : `${this.odds(p.views)}<button data-act="c:plan:${p.kind}"${met ? ' disabled' : ''}>Ask the council</button><small>Costs ${coins(S.cost)}</small>`}</section>`;
    }).join('')}<h5>Roads out of the valley</h5>${this.roads ? `<p>${this.roads} of ${ROADS.length} open. Buyers pay ${Math.round(this.roads * ROAD_PAYS * 100)}% more.</p>` : ''}${road ? `<section><b>${road.name}</b><p>${road.text} Buyers will pay ${Math.round(ROAD_PAYS * 100)}% more.</p><button data-act="c:road">Open it · ${coins(road.cost)}</button></section>` : '<p class="up">Every road is open again.</p>'}<h5>For no reason at all</h5><section><b>A town festival</b><p>Music, lanterns and too much cake. Everyone is happier for days.</p><button data-act="c:feast"${rest > 0 ? ' disabled' : ''}>${rest > 0 ? `Again in ${rest} day${rest > 1 ? 's' : ''}` : `Hold a festival · ${coins(this.feastCost)}`}</button></section>`;
  }
  private candidates(j: Job) {
    let l = this.offers[j];
    if (!l) {
      const used = new Set([...this.seats.map((s) => s.name), ...ALL_JOBS.flatMap((o) => [this.team[o]?.name ?? '', ...(this.offers[o] ?? []).map((c) => c.name)])]);
      l = [1 + Math.floor(Math.random() * 2), 2 + Math.floor(Math.random() * 2)].map((skill, i) => {
        const name = this.somebody(used);
        used.add(name);
        return { name, skill, quirk: i && Math.random() < 0.35 ? 1 : Math.random() < 0.5 ? 2 + Math.floor(Math.random() * 4) : 0 };
      });
      this.offers[j] = l;
    }
    return l;
  }
  private person(o: Officer, j: Job) {
    return `<b>${safe(o.name)}</b> <small>${'★'.repeat(o.skill)}${'☆'.repeat(3 - o.skill)}</small><p>${JOBS[j].does(o.skill)}. ${this.wage(o)} coins a day.${o.quirk === 1 ? ' <span class="warn">Cheap. People say to count the spoons.</span>' : o.quirk > 1 ? ` The ${GROUP[GROUPS[o.quirk - 2]].name} likes them.` : ''}</p>`;
  }
  private moneyTab() {
    const L = this.loan, sizes = [1000, 3000, 8000].filter((_, i) => this.t.plan.people >= [0, 80, 120][i]);
    return `<h5>The finance team</h5>${ALL_JOBS.map((j) => {
      const o = this.team[j];
      return o ? `<section class="on"><small>${JOBS[j].name}</small><br>${this.person(o, j)}<button data-act="c:fire:${j}" class="soft">Let them go</button></section>` : `<section><small>${JOBS[j].name}: choose one</small>${this.candidates(j).map((c, i) => `<div class="man"><span>${this.person(c, j)}</span><button data-act="c:hire:${j}:${i}">Hire</button></div>`).join('')}</section>`;
    }).join('')}<h5>What the town spends on</h5>${SPENDS.map((s, i) => `<section><b>${s.name}</b><div>${['Less', 'Normal', 'More'].map((n, k) => `<button data-act="c:spend:${i}:${k}" aria-pressed="${k === this.spend[i]}">${n}</button>`).join('')}</div><p class="dim">${[s.less, 'As it is', s.more][this.spend[i]]}. ${this.spendCost(i) ? `${this.spendCost(i) > 0 ? 'Costs' : 'Saves'} ${Math.abs(this.spendCost(i))} a day.` : ''}</p></section>`).join('')}<h5>Loans from Harrow</h5>${L.left ? `<p>${coins(L.left)} coins still to pay, ${coins(L.day)} each morning.</p><div><button data-act="c:repay">Pay it all back · ${coins(L.left)}</button></div>` : `<p class="dim">Paid back over 10 days, with ${Math.round(this.interest * 100)}% on top.</p><div>${sizes.map((n) => `<button data-act="c:loan:${n}">Borrow ${coins(n)}</button>`).join('')}</div>`}`;
  }
  private matterCard() {
    const m = this.now!;
    return `<small>${m.who}</small><h4>${m.title}</h4><p>${m.text}</p><div class="picks">${m.pick.map((c, i) => {
      const n = this.scaled(c.does.coins ?? 0), g = c.does.goods;
      const note = [n ? `${n > 0 ? '+' : ''}${coins(n)} coins` : '', g ? `${g[1]} ${GOODS[g[0]].name}` : '', c.risk ? 'could go another way' : ''].filter(Boolean).join(', ');
      return `<button data-act="c:choose:${i}">${c.label}${note ? `<small>${note}</small>` : ''}</button>`;
    }).join('')}</div><div><button data-act="c:later" class="soft">Decide later</button></div>`;
  }

  /* ---------------------------------------------------------------- saving */

  get saved(): Saved {
    const p = (o: { id: string; from: number; broken: boolean } | null): [string, number, number] | null => o && [o.id, o.from, +o.broken];
    const face = (s: Seat) => (s.face ? s.name : code(s.name));
    return {
      s: this.seats.map((s) => [face(s), GROUPS.indexOf(s.group), s.quirk, ...(s.ask ? [[s.ask.kind, s.ask.n]] : [])] as Saved['s'][number]), tr: GROUPS.map((g) => Math.round(this.trust[g])), laws: this.laws, ok: this.agreed, poll: this.poll, term: this.term, pl: p(this.pledge), old: p(this.old),
      kept: this.kept, keptN: this.keptAll, weak: +this.weak, lost: this.lost, team: ALL_JOBS.map((j) => (this.team[j] ? [code(this.team[j]!.name), this.team[j]!.skill, this.team[j]!.quirk] : null)), sp: this.spend, loan: [Math.round(this.loan.left), this.loan.day], cheer: Math.round(this.cheer), m: this.matter && [this.matter.id, this.matter.day], mt: this.nextMatter, seen: this.seen, voted: this.voted, sup: this.supper, roads: this.roads, feast: this.feast,
    };
  }
  restore(raw: unknown, day: number) {
    this.day = day;
    const s = raw as Saved | undefined;
    if (!s) return;
    const who = (n: number | string) => (typeof n === 'string' ? n : (PEOPLE[n] ?? PEOPLE[0])), p = (o?: [string, number, number] | null) => (o ? { id: o[0], from: o[1], broken: !!o[2] } : null);
    this.seats = (s.s ?? []).map(([n, g, quirk, ask]) => ({ name: who(n), group: GROUPS[g] ?? 'home', quirk, face: typeof n === 'string' ? (FIRST[GROUPS[g]]?.[1] ?? '') : '', ask: ask && SPEC[ask[0] as Kind] ? { kind: ask[0] as Kind, n: Number(ask[1]) } : null }));
    GROUPS.forEach((g, i) => (this.trust[g] = clamp(Number(s.tr?.[i] ?? 50), 0, 100)));
    this.laws = (s.laws ?? []).filter((id) => LAWS.some((l) => l.id === id));
    this.agreed = (s.ok ?? []).filter((k) => PLANS.some((o) => o.kind === k)) as Kind[];
    this.poll = s.poll ?? -1;
    this.term = s.term ?? 0;
    this.pledge = p(s.pl);
    this.old = p(s.old);
    this.kept = s.kept ?? 0;
    this.keptAll = s.keptN ?? 0;
    this.weak = !!s.weak;
    this.lost = s.lost ?? 0;
    ALL_JOBS.forEach((j, i) => {
      const o = s.team?.[i];
      this.team[j] = o ? { name: who(o[0]), skill: clamp(o[1], 1, 3), quirk: o[2] } : null;
    });
    this.spend = [0, 1, 2].map((i) => clamp(Number(s.sp?.[i] ?? 1), 0, 2));
    this.loan = { left: s.loan?.[0] ?? 0, day: s.loan?.[1] ?? 0 };
    this.cheer = s.cheer ?? 0;
    this.matter = s.m && MATTERS.some((m) => m.id === s.m![0]) ? { id: s.m[0], day: s.m[1] } : null;
    this.nextMatter = s.mt ?? 0;
    this.seen = s.seen ?? [];
    this.voted = s.voted ?? -1;
    this.supper = s.sup ?? -1;
    this.roads = clamp(s.roads ?? 0, 0, ROADS.length);
    this.feast = s.feast ?? -9;
  }
}
