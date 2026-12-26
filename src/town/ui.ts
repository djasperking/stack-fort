/** The mayor's desk: the build bar, the town's figures, the clock and the card about whatever is selected. */
import { ROAD_COST, SPEC, type Kind } from './plan';

export type Tool = Kind | 'road' | 'remove' | null;
const TOOLS: [Exclude<Tool, null>, string][] = [
  ['road', 'Road'], ['remove', 'Remove'], ['cottage', 'Cottage'], ['house', 'Family house'], ['well', 'Well'], ['garden', 'Garden'], ['market', 'Market'], ['park', 'Park'],
  ['school', 'School'], ['clinic', 'Clinic'], ['stop', 'Bus stop'], ['garage', 'Bus garage'],
  ['camp', 'Lumber camp'], ['mill', 'Sawmill'], ['dock', 'Fishing dock'], ['smoke', 'Smokehouse'], ['depot', 'Trading post'], ['post', 'Guard post'], ['barracks', 'Barracks'], ['base', 'Army base'], ['nest', 'Sniper tower'], ['yard', "Menders' yard"],
];
const ICON: Record<string, string> = {
  road: '<path d="M10 42 20 6h8l10 36z" fill="#63666a"/><path d="M24 9v6M24 20v7M24 32v8" stroke="#f0ecdf" stroke-width="2.4"/>',
  remove: '<path d="M14 16h20l-2 24H16z" fill="none" stroke="#ff9a7a" stroke-width="3" stroke-linejoin="round"/><path d="M10 16h28M20 16v-5h8v5M21 23v11M27 23v11" stroke="#ff9a7a" stroke-width="3" stroke-linecap="round"/>',
};
const make = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.innerHTML = html;
  return e;
};
export const safe = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Figures { people: number; beds: number; happy: number; food: number; fed: number; working: number; jobs: number; perDay: number; wall: number; title: string; pupils: number; kids: number; ill: number; day: number; hour: number }

export class Desk {
  private root = make('div');
  private left = make('div', 't-left');
  private stats = make('button', 't-stats');
  private hall = make('button', 't-hall hidden');
  /** pictures of the buildings, by kind */
  art: Partial<Record<Kind, string>> = {};
  /** a finger is down on the card, so it must not be redrawn under it */
  private busy = false;
  private clock = make('div', 't-clock', '<b></b><span></span>');
  private bar = make('div', 't-bar');
  private card = make('div', 't-card hidden');
  private watch = make('button', 't-watch hidden');
  private lead = make('div', 't-guide hidden');
  private scout = make('button', 't-hall hidden');
  private raise = make('button', 't-raise hidden');
  private note = make('div', 't-note');
  private noteT = 0;
  private keys: Record<string, string> = {};
  onTool: (t: Tool) => void = () => undefined;
  onSpeed: (n: number) => void = () => undefined;
  onView: (zoom: number, turn: number) => void = () => undefined;
  onCard: (act: string) => void = () => undefined;

  constructor() {
    this.root.id = 'town';
    const speeds = this.clock.querySelector('span')!;
    for (const [n, label, sign] of [[0, 'Pause', 'II'], [1, 'Normal speed', '1x'], [3, 'Fast', '3x']] as const) {
      const b = make('button', '', sign) as HTMLButtonElement;
      b.setAttribute('aria-label', label);
      b.dataset.n = String(n);
      b.onclick = () => this.onSpeed(n);
      speeds.append(b);
    }
    for (const [id, name] of TOOLS) {
      const b = make('button', '', `<i>${ICON[id] ? `<svg viewBox="0 0 48 48">${ICON[id]}</svg>` : ''}</i><b>${name}</b><small>${id === 'remove' ? 'half back' : (id === 'road' ? ROAD_COST : SPEC[id].cost) + ' coins'}</small>`) as HTMLButtonElement;
      b.dataset.id = id;
      b.onclick = () => this.onTool(b.getAttribute('aria-pressed') === 'true' ? null : id);
      this.bar.append(b);
    }
    const view = make('div', 't-view');
    for (const [label, sign, z, r] of [['Zoom in', '+', 0.72, 0], ['Zoom out', '−', 1.4, 0], ['Turn the view', '↻', 1, Math.PI / 4]] as const) {
      const b = make('button', '', sign);
      b.setAttribute('aria-label', label);
      b.onclick = () => this.onView(z, r);
      view.append(b);
    }
    this.stats.setAttribute('aria-label', 'Town money and figures');
    this.stats.onclick = () => this.onCard('money');
    this.hall.onclick = () => this.onCard('council');
    this.scout.onclick = () => this.onCard('scouts');
    this.left.append(this.stats, this.hall, this.scout);
    this.watch.onclick = () => this.onCard('watch');
    this.raise.onclick = () => this.onCard('raise');
    this.raise.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.lead.setAttribute('role', 'status');
    this.root.append(this.left, this.clock, this.watch, this.raise, view, this.lead, this.note, this.card, this.bar);
    this.card.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act;
      if (act) this.onCard(act);
    });
    this.card.addEventListener('pointerdown', () => (this.busy = true));
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => (this.busy = false), true);
    this.card.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    // a finger on the desk is not a finger on the town
    for (const ev of ['pointerdown', 'wheel']) for (const e of [this.bar, this.card, this.left, this.clock, this.watch, view]) e.addEventListener(ev, (x) => x.stopPropagation());
    // let the build bar slide sideways although the page itself never scrolls
    this.bar.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    document.getElementById('hud')!.append(this.root);
  }

  /** the building the mayor's present job calls for: brought into view, with a glow */
  hint(id: Kind | null) {
    if (this.keys.hint === String(id)) return;
    this.keys.hint = String(id);
    for (const b of this.bar.querySelectorAll<HTMLElement>('button')) {
      const on = b.dataset.id === id;
      b.classList.toggle('hint', on);
      if (on) this.bar.scrollTo({ left: b.offsetLeft - this.bar.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' });
    }
  }
  /** the first moves: what to do now, with everything else on the bar locked; null when the town is the mayor's own */
  guide(id: Kind | null, title = '', text = '', road = false) {
    this.root.classList.toggle('guided', !!id);
    this.lead.classList.toggle('hidden', !id);
    if (id) this.set('lead', this.lead, `<b>${title}</b><span>${text}</span>`);
    const key = `${id}${road}`;
    if (this.keys.locks === key) return;
    this.keys.locks = key;
    for (const b of this.bar.querySelectorAll<HTMLElement>('button')) {
      const off = !!id && b.dataset.id !== id && !(road && b.dataset.id === 'road');
      b.classList.toggle('locked', off);
      b.setAttribute('aria-disabled', String(off));
    }
  }
  /** buildings a small town may not have yet say how big it has to be */
  ranks(shut: Partial<Record<Kind, string>>) {
    for (const [id, text] of Object.entries(shut)) {
      const b = this.bar.querySelector<HTMLElement>(`[data-id=${id}]`);
      if (!b) continue;
      b.classList.toggle('early', !!text);
      const s = b.querySelector('small')!, want = text || `${SPEC[id as Kind].cost} coins`;
      if (s.textContent !== want) s.textContent = want;
    }
  }
  /** the way to the scouts; it lights up until the first party has gone */
  scouts(note: string, shown: boolean, call: boolean) {
    this.scout.classList.toggle('hidden', !shown);
    this.scout.classList.toggle('now', call);
    this.set('scout', this.scout, `Scouts${note ? `<small>${note}</small>` : ''}`);
  }
  /** while the view stays with the Leveller the figures step aside, on a small screen */
  alarm(on: boolean) {
    this.root.classList.toggle('alarm', on);
  }
  /** one button to put every ruin right */
  rebuild(text: string) {
    this.raise.classList.toggle('hidden', !text);
    if (text) this.set('raise', this.raise, text);
  }
  picture(id: Kind, url: string) {
    this.art[id] = url;
    const i = this.bar.querySelector<HTMLElement>(`[data-id=${id}] i`);
    if (i) i.style.backgroundImage = `url(${url})`;
  }
  tool(t: Tool) {
    this.root.classList.toggle('laying', !!t);
    for (const b of this.bar.querySelectorAll<HTMLElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.id === t));
  }
  funds(coins: number) {
    for (const b of this.bar.querySelectorAll<HTMLElement>('button')) {
      const id = b.dataset.id as Exclude<Tool, null>;
      b.classList.toggle('short', id !== 'remove' && coins < (id === 'road' ? ROAD_COST : SPEC[id].cost));
    }
  }
  speed(n: number) {
    for (const b of this.clock.querySelectorAll<HTMLElement>('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.n) === n));
  }
  figures(f: Figures) {
    const h = Math.floor(f.hour), m = Math.floor((f.hour % 1) * 6) * 10, row = (k: string, v: string, bad = false) => `<p${bad ? ' class="bad"' : ''}><span>${k}</span><b>${v}</b></p>`;
    this.set('stats', this.stats, row('People', `${f.people} / ${f.beds}`) + row('Happy', `${Math.round(f.happy)}%`, f.people > 0 && f.happy < 45) + row('Food for', `${f.food}`, f.food < f.fed) + row('Working', `${f.working} / ${f.jobs}`, f.jobs > 0 && f.working < f.jobs * 0.6) + row('Each day', `${f.perDay >= 0 ? '+' : ''}${Math.round(f.perDay)}`, f.perDay < 0) + (f.kids ? row('At school', `${f.pupils} / ${f.kids}`) : '') + (f.ill ? row('Ill', `${f.ill}`, f.ill > f.people * 0.08) : '') + row('Wall', `${Math.round(f.wall * 100)}%`, f.wall < 0.8) + '<em>Money and taxes</em>');
    this.set('clock', this.clock.querySelector('b')!, `<i>${f.title}</i>Day ${f.day} <small>${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</small>`);
  }
  /** when the dead are next expected; tapping it goes to where they will come */
  alert(text: string, now: boolean) {
    this.watch.classList.toggle('hidden', !text);
    this.watch.classList.toggle('now', now);
    this.set('watch', this.watch, text);
  }
  show(html: string | null, wide = false) {
    this.card.classList.toggle('hidden', html === null);
    this.card.classList.toggle('wide', wide);
    if (html !== null && !this.busy) this.set('card', this.card, `<button class="x soft" data-act="done" aria-label="Close">✕</button>${html}`);
  }
  top() {
    this.card.scrollTop = 0;
  }
  /** the way to the council; it lights up when somebody is waiting */
  council(calls: string, shown: boolean) {
    this.hall.classList.toggle('hidden', !shown);
    this.hall.classList.toggle('now', !!calls);
    this.set('hall', this.hall, `Council${calls ? `<small>${calls}</small>` : ''}`);
  }
  say(text: string, bad = false) {
    this.note.textContent = text;
    this.note.classList.toggle('bad', bad);
    this.note.classList.add('on');
    this.noteT = 3.4;
  }
  tick(dt: number) {
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.note.classList.remove('on');
  }
  private set(k: string, e: Element, html: string) {
    if (this.keys[k] === html) return;
    this.keys[k] = html;
    e.innerHTML = html;
  }
}
