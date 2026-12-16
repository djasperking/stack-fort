import type { Game } from '../Game';
import { item, RARITY_COLOR, type ItemDef } from '../data/items';
import { CONTAINERS } from '../data/loot';
import type { Container } from '../world/World';
import type { InvEntry } from '../systems/InventorySystem';
import { MAP_SIZE } from '../world/World';
import { STATION_NAME, type Recipe, type CraftStation } from '../data/recipes';
import { TOOLS } from '../systems/BuildSystem';
import { icon, itemIcon } from './icons';

type InvTab = 'bag' | 'craft' | 'status';
const FILTERS: [string, string][] = [['all', 'All'], ['weapons', 'Weapons'], ['ammo', 'Ammo'], ['medical', 'Medical'], ['food', 'Food & drink'], ['material', 'Materials'], ['gear', 'Gear']];
const usable = (d: ItemDef) => !!(d.heal || d.staminaBoost || d.food || d.water || d.rest || d.stopsBleeding || d.fixesSprain || (d.infection && d.infection < 0) || d.repair);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const PLACE_SUB: Record<string, string> = {
  residential: 'Residential · food, clothes, odds and ends',
  gas_station: 'Gas station · snacks, water, fuel',
  police: 'Police station · weapons and ammo, heavy risk',
  medical: 'Clinic · medical supplies',
  hardware: 'Hardware store · building materials and tools',
  bunker: 'Your bunker · press B to build defenses around it',
  airfield: 'Airfield · the way out, heavily infested',
  farm: 'Farm · food, tools, animals nearby',
};

/** Everything on screen that isn't the 3D world: HUD, minimap, windows, menus. */
export class UIManager {
  private toastT = 0;
  private locT = 0;
  private hitT = 0;
  private lastPlace: string | null = '';
  private mapCtx: CanvasRenderingContext2D;
  private mapFrame = 0;
  private condFrame = 0;
  lootContainer: Container | null = null;
  invTab: InvTab = 'bag';
  private invFilter = 'all';

  constructor(private game: Game) {
    this.mapCtx = $<HTMLCanvasElement>('minimap').getContext('2d')!;
    $('loot-take-all').addEventListener('click', () => this.takeAll());
    $('loot-close').addEventListener('click', () => game.closePanels());
    $('inv-close').addEventListener('click', () => game.closePanels());
    document.querySelectorAll<HTMLButtonElement>('#inv-panel [data-tab]').forEach((b) => b.addEventListener('click', () => {
      this.invTab = b.dataset.tab as InvTab;
      this.renderInventory();
    }));
  }

  showHud(v: boolean) { $('hud').classList.toggle('hidden', !v); }

  toast(msg: string, color = '#e8e2d0') {
    const t = $('toast');
    t.textContent = msg;
    t.style.color = color;
    t.classList.add('show');
    this.toastT = 2.6;
  }

  location(name: string, sub: string) {
    const l = $('location');
    l.querySelector('.name')!.textContent = name;
    l.querySelector('.sub')!.textContent = sub;
    l.classList.add('show');
    this.locT = 3.5;
  }

  feed(id: string, qty: number) {
    const d = item(id);
    const el = document.createElement('div');
    el.style.borderColor = RARITY_COLOR[d.rarity];
    el.innerHTML = `+${qty > 1 ? qty + ' ' : ''}<span style="color:${RARITY_COLOR[d.rarity]}">${d.name}</span>`;
    const feed = $('feed');
    feed.appendChild(el);
    while (feed.children.length > 6) feed.removeChild(feed.firstChild!);
    setTimeout(() => el.remove(), 4000);
  }

  private buildBarKey = '';
  /** The row of build pieces shown in build mode, with costs (green if you can afford it). */
  private updateBuildBar() {
    const g = this.game;
    const bar = $('buildbar');
    if (!g.build.active) { if (!bar.classList.contains('hidden')) { bar.classList.add('hidden'); this.buildBarKey = ''; } return; }
    const key = `${g.build.toolIdx}|${g.inv.entries.map((e) => e.id + e.qty).join(',')}`;
    if (key === this.buildBarKey) return;
    this.buildBarKey = key;
    bar.classList.remove('hidden');
    bar.innerHTML = TOOLS.map((t, i) => {
      const on = i === g.build.toolIdx ? ' on' : '';
      if (typeof t === 'string') return `<div class="tool${on}"><kbd>${i + 1}</kbd><b>${t === 'repair' ? 'Repair' : 'Dismantle'}</b><small>${t === 'repair' ? '1 material: +35%' : 'Refunds half'}</small></div>`;
      const ok = t.cost.every((c) => g.inv.count(c.id) >= c.qty);
      const cost = t.cost.map((c) => `${c.qty} ${item(c.id).name.replace('Box of ', '')}`).join(' · ');
      return `<div class="tool${on}${ok ? '' : ' poor'}"><kbd>${i + 1}</kbd><b>${t.name}</b><small>${cost}</small></div>`;
    }).join('') + '<div class="hint"><kbd>R</kbd> rotate · <kbd>B</kbd> exit</div>';
  }

  /** Black screen fade (0..1), used for sleeping. */
  fade(v: number) { $('fade').style.opacity = String(v); }

  hitmarker(head: boolean, kill: boolean) {
    const h = $('hitmarker');
    h.classList.toggle('head', head || kill);
    this.hitT = kill ? 0.35 : 0.18;
  }

  // ---------- per-frame HUD ----------
  update(dt: number) {
    const g = this.game;
    const { health, player, combat, inv, loot } = g;

    $('vignette').style.opacity = String(Math.max(health.hurtFlash, health.health < 30 ? 0.35 + Math.sin(g.time * 4) * 0.1 : 0));
    (document.querySelector('#status .health .fill') as HTMLElement).style.width = `${health.health}%`;
    (document.querySelector('#status .health .ghost') as HTMLElement).style.width = `${health.health}%`;
    $('hp-val').textContent = `${Math.ceil(health.health)}`;
    const st = document.querySelector('#status .stamina') as HTMLElement;
    (st.querySelector('.fill') as HTMLElement).style.width = `${health.stamina}%`;
    st.classList.toggle('exhausted', health.exhausted);
    $('st-val').textContent = health.exhausted ? 'Winded' : `${Math.round(health.stamina)}`;
    const noisePct = Math.min(100, (player.noise / 20) * 100);
    (document.querySelector('#survival .noise .fill') as HTMLElement).style.width = `${noisePct}%`;
    $('noise-val').textContent = player.noise > 12 ? 'Loud' : player.noise > 4 ? 'Audible' : player.noise > 0.5 ? 'Soft' : 'Quiet';
    $('weight-val').textContent = `${inv.weight.toFixed(1)}/${inv.capacity}`;
    const carry = Math.min(100, (inv.weight / inv.capacity) * 100);
    $('carry-fill').style.width = `${carry}%`;
    document.querySelector('#survival .carry')!.classList.toggle('heavy', carry > 85);
    for (const [id, v] of [['need-food', health.food], ['need-water', health.water], ['need-rest', health.rest]] as [string, number][]) {
      const el = $(id);
      (el.querySelector('.fill') as HTMLElement).style.width = `${v}%`;
      (el.querySelector('.val') as HTMLElement).textContent = `${Math.round(v)}`;
      el.classList.toggle('low', v < 25 && v >= 8);
      el.classList.toggle('crit', v < 8);
    }
    if (++this.condFrame % 10 === 0) {
      const html = health.conditions().map((c) => `<span class="${c.tone}">${c.label}</span>`).join('');
      const ce = $('conditions');
      if (ce.dataset.v !== html) { ce.innerHTML = html; ce.dataset.v = html; }
      const ck = $('clock');
      ck.textContent = g.day.label;
      ck.classList.toggle('night', g.day.isNight);
      const w = g.weather?.state ?? 'clear';
      const wIc = g.day.isNight && (w === 'clear' || w === 'cloudy') ? 'moon' : w === 'clear' ? 'sun' : w === 'cloudy' ? 'cloud' : w === 'rain' ? 'rain' : 'storm';
      $('weather-ic').style.setProperty('--ic', `url(${icon(wIc)})`);
      $('weather-txt').textContent = g.weather?.label ?? 'Clear';
      const bp = player.pos.y > 3 ? null : g.world.insideBuilding(player.pos.x, player.pos.z);
      $('place-name').textContent = bp ? bp.name : g.world.inBuildZone(player.pos.x, player.pos.z, 0) ? 'Your bunker' : 'Hollow Creek';
    }
    $('stance').textContent = player.crouching ? 'Crouched' : player.sprinting ? 'Sprinting' : '';

    // weapon panel
    const s = combat.stats;
    const e = combat.entry;
    $('weapon-name').textContent = e ? item(e.id).name : 'Fists';
    const wkey = e ? e.id : 'fist';
    const wic = $('weapon-icon');
    if (wic.dataset.v !== wkey) { wic.dataset.v = wkey; wic.style.setProperty('--ic', `url(${e ? itemIcon(e.id) : icon('fist')})`); }
    const maxDur = 'durability' in s ? s.durability : 0;
    const durPct = e && maxDur ? Math.max(0, ((e.durability ?? maxDur) / maxDur) * 100) : 100;
    const durEl = $('weapon-dur');
    durEl.style.width = `${durPct}%`;
    durEl.classList.toggle('warn', durPct < 50 && durPct >= 20);
    durEl.classList.toggle('bad', durPct < 20);
    $('weapon-dur-val').textContent = e && maxDur ? `${Math.round(durPct)}%` : e ? 'Firearm' : '';
    const ammo = $('weapon-ammo');
    if (s.kind === 'gun') {
      ammo.innerHTML = `${e?.loaded ?? 0}<small> / ${inv.count(s.ammo)}</small>`;
      ammo.classList.toggle('low', (e?.loaded ?? 0) <= Math.ceil(s.magSize / 4));
    } else {
      ammo.innerHTML = e ? '<small>Melee</small>' : '<small>Unarmed</small>';
      ammo.classList.remove('low');
    }
    document.querySelectorAll<HTMLElement>('#weapon .slots span').forEach((el) => {
      const slot = Number(el.dataset.slot) as 1 | 2 | 3;
      el.classList.toggle('on', combat.slot === slot);
      el.classList.toggle('has', slot === 1 || !!combat.slots[slot]);
      const se2 = combat.slots[slot];
      const k = se2 ? se2.id : slot === 1 ? 'fist' : '';
      if (el.dataset.v !== k) { el.dataset.v = k; (el.querySelector('i') as HTMLElement).style.setProperty('--ic', k ? `url(${se2 ? itemIcon(se2.id) : icon('fist')})` : 'none'); }
    });

    // crosshair
    const ch = $('crosshair');
    if (g.cam.mode === 'top') { ch.style.left = `${g.input.mouseX}px`; ch.style.top = `${g.input.mouseY}px`; }
    else if (ch.style.left) { ch.style.left = ''; ch.style.top = ''; }
    const gap = 6 + combat.spread * 260;
    const lines = ch.querySelectorAll('i');
    (lines[0] as HTMLElement).style.left = `${-gap - 8}px`;
    (lines[1] as HTMLElement).style.left = `${gap}px`;
    (lines[2] as HTMLElement).style.top = `${-gap - 8}px`;
    (lines[3] as HTMLElement).style.top = `${gap}px`;
    ch.style.opacity = g.uiOpen || health.dead ? '0' : combat.holdingGun ? '1' : '0.5';

    // prompts / progress
    const prompt = g.build.active ? g.build.prompt() : g.vehicles.driving ? g.vehicles.prompt() : loot.prompt() ?? g.survivors.prompt() ?? g.interact.prompt() ?? g.vehicles.prompt() ?? g.animals.prompt() ?? g.build.prompt();
    this.updateBuildBar();
    const pe = $('prompt');
    if (prompt !== pe.dataset.v) { pe.innerHTML = prompt ?? ''; pe.dataset.v = prompt ?? ''; }
    const se = $('search');
    se.style.display = loot.searching ? 'block' : 'none';
    (se.querySelector('.fill') as HTMLElement).style.width = `${loot.progress * 100}%`;
    const re = $('reload');
    re.style.display = combat.reloading > 0 ? 'block' : 'none';
    (re.querySelector('.fill') as HTMLElement).style.width = `${combat.reloadProgress * 100}%`;

    // timers
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').classList.remove('show'); }
    if (this.locT > 0) { this.locT -= dt; if (this.locT <= 0) $('location').classList.remove('show'); }
    this.hitT = Math.max(0, this.hitT - dt);
    $('hitmarker').style.opacity = String(Math.min(1, this.hitT * 6));

    // entering a named place
    const b = player.pos.y > 3 ? null : g.world.insideBuilding(player.pos.x, player.pos.z);
    const place = b ? b.name : null;
    if (place !== this.lastPlace) {
      if (b) this.location(b.name, PLACE_SUB[b.kind] ?? '');
      this.lastPlace = place;
    }

    const mins = Math.floor(g.survived / 60), secs = Math.floor(g.survived % 60);
    $('stats-line').textContent = `${mins}:${secs.toString().padStart(2, '0')} survived · ${g.zombies.kills} killed`;

    if (++this.mapFrame % 3 === 0) this.drawMinimap();
    this.updateCompass();
  }

  private compassBuilt = false;
  /** Heading strip: N/E/S/W and degree ticks sliding under a centre mark. */
  private updateCompass() {
    const strip = $('compass-strip');
    const PX = 2.2; // pixels per degree
    if (!this.compassBuilt) {
      this.compassBuilt = true;
      const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
      let html = '';
      for (let d = -360; d <= 720; d += 15) {
        const n = ((d % 360) + 360) % 360;
        html += names[n] ? `<span class="${n % 90 === 0 ? 'c' : ''}" style="left:${(d + 360) * PX}px">${names[n]}</span>` : `<span class="t" style="left:${(d + 360) * PX}px">|</span>`;
      }
      strip.innerHTML = html;
    }
    // heading in degrees, 0 = north (-z), 90 = east (+x)
    const f = this.game.cam.forward;
    const deg = ((Math.atan2(f.x, -f.z) * 180) / Math.PI + 360) % 360;
    strip.style.transform = `translateX(${115 - (deg + 360) * PX}px)`;
  }

  private drawMinimap() {
    const g = this.game;
    const ctx = this.mapCtx;
    const W = 220, R = 70; // metres shown from centre to edge
    const scale = W / 2 / R;
    const p = g.player.pos;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.translate(W / 2, W / 2);
    // north-up map, so the camera direction is drawn as a view cone
    const toMap = (x: number, z: number) => [(x - p.x) * scale, (z - p.z) * scale] as const;
    ctx.fillStyle = 'rgba(60, 64, 60, 0.9)';
    for (const r of g.world.roads) {
      const [x0, z0] = toMap(r.minX, r.minZ);
      ctx.fillRect(x0, z0, (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);
    }
    for (const b of g.world.buildings) {
      const [x0, z0] = toMap(b.minX, b.minZ);
      ctx.fillStyle = b.kind === 'bunker' ? '#8a8a6a' : b.kind === 'police' ? '#3d5a80' : b.kind === 'medical' ? '#8a4b4b' : b.kind === 'hardware' ? '#7a6340' : b.kind === 'gas_station' ? '#7a6a3a' : '#5a5a52';
      ctx.fillRect(x0, z0, (b.maxX - b.minX) * scale, (b.maxZ - b.minZ) * scale);
    }
    // your camp
    {
      const [x, z] = toMap(g.world.camp.x, g.world.camp.z);
      ctx.fillStyle = '#ff9a3a';
      ctx.beginPath(); ctx.moveTo(x, z - 6); ctx.lineTo(x + 5, z + 4); ctx.lineTo(x - 5, z + 4); ctx.closePath(); ctx.fill();
    }
    // build zone and what you've built
    {
      const bz = g.world.buildZone;
      const [x0, z0] = toMap(bz.minX, bz.minZ);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(217, 164, 65, 0.7)';
      ctx.strokeRect(x0, z0, (bz.maxX - bz.minX) * scale, (bz.maxZ - bz.minZ) * scale);
      ctx.setLineDash([]);
      for (const s of g.build.structures) {
        const b = s.box ?? { minX: s.x - 0.2, maxX: s.x + 0.2, minZ: s.z - 0.2, maxZ: s.z + 0.2 };
        const [sx, sz] = toMap(b.minX, b.minZ);
        ctx.fillStyle = s.def.kind === 'door' ? (s.open ? '#6a8f5a' : '#c9a227') : s.def.material === 'metal' ? '#9aa4ad' : '#a07c4e';
        ctx.fillRect(sx, sz, Math.max(2, (b.maxX - b.minX) * scale), Math.max(2, (b.maxZ - b.minZ) * scale));
      }
    }
    // nearby unsearched containers you've walked close to are hinted as dots
    for (const c of g.world.containers) {
      const d = Math.hypot(c.pos.x - p.x, c.pos.z - p.z);
      if (d > 25) continue;
      const [x, z] = toMap(c.pos.x, c.pos.z);
      ctx.fillStyle = c.searched ? 'rgba(150,150,150,0.5)' : '#e0b04a';
      ctx.fillRect(x - 1.5, z - 1.5, 3, 3);
    }
    // zombies that are hunting you show up (you can hear them)
    for (const z of g.zombies.zombies) {
      if (!z.alive || z.state !== 'chase') continue;
      const [x, y] = toMap(z.pos.x, z.pos.z);
      if (Math.hypot(x, y) > W / 2) continue;
      ctx.fillStyle = '#e0453a';
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    // survivors with you
    for (const s of g.survivors.list) {
      if (s.state === 'riding') continue;
      const [x, y] = toMap(s.pos.x, s.pos.z);
      if (Math.hypot(x, y) > W / 2) continue;
      ctx.fillStyle = s.recruited ? '#7fd3ff' : '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    // story objective: a gold diamond, pinned to the edge when it's off the map
    const tgt = g.story.markerTarget;
    if (tgt) {
      let [x, y] = toMap(tgt.x, tgt.z);
      const r = Math.hypot(x, y), lim = W / 2 - 9;
      const edge = r > lim;
      if (edge) { x *= lim / r; y *= lim / r; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffc35a'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5;
      const sz = edge ? 5 : 6.5;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz); ctx.strokeRect(-sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    // map edge
    const [ex, ez] = toMap(-MAP_SIZE / 2, -MAP_SIZE / 2);
    ctx.strokeStyle = 'rgba(200, 80, 60, 0.6)';
    ctx.strokeRect(ex, ez, MAP_SIZE * scale, MAP_SIZE * scale);
    // view cone + player arrow
    const a = Math.atan2(g.cam.forward.x, -g.cam.forward.z); // 0 = north (-z)
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(232, 226, 208, 0.12)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 40, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8e2d0';
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // ---------- loot window ----------
  openLoot(c: Container) {
    this.lootContainer = c;
    $('loot-title').textContent = CONTAINERS[c.kind].label;
    $('loot-sub').textContent = c.place;
    $('loot-panel').classList.remove('hidden');
    this.renderLoot();
  }

  renderLoot() {
    const c = this.lootContainer;
    if (!c) return;
    const list = $('loot-list');
    list.innerHTML = '';
    const items = c.items ?? [];
    if (!items.length) list.innerHTML = '<div class="empty">Nothing useful here.</div>';
    list.className = 'list lootgrid';
    items.forEach((s, i) => {
      const d = item(s.id);
      const col = RARITY_COLOR[d.rarity];
      const tile = document.createElement('div');
      tile.className = 'ltile';
      tile.style.setProperty('--rar', col);
      tile.style.animationDelay = `${i * 60}ms`;
      tile.innerHTML = `<i style="--ic:url(${itemIcon(d.id)})"></i><div class="ln"><b style="color:${col}">${d.name}</b><small>${d.rarity} · ${(d.weight * s.qty).toFixed(1)} kg</small></div>${s.qty > 1 ? `<span class="qty">×${s.qty}</span>` : ''}<button>Take</button>`;
      tile.addEventListener('click', () => this.takeOne(i));
      list.appendChild(tile);
    });
    const inv = this.game.inv;
    $('loot-weight').textContent = `Carrying ${inv.weight.toFixed(1)} / ${inv.capacity} kg`;
  }

  private takeOne(i: number) {
    const c = this.lootContainer;
    if (!c?.items) return;
    const s = c.items[i];
    if (!s) return;
    const got = this.game.inv.add(s.id, s.qty);
    if (got <= 0) { this.toast('Too heavy! Drop something or find a bigger backpack.', '#ff8a65'); return; }
    s.qty -= got;
    if (s.qty <= 0) c.items.splice(i, 1);
    this.game.onPickedUp(s.id, got);
    if (got < s.qty + got && s.qty > 0) this.toast('You can only carry part of that.', '#ff8a65');
    this.renderLoot();
  }

  takeAll() {
    const c = this.lootContainer;
    if (!c?.items) return;
    const before = c.items.length;
    const taken = this.game.inv.takeAll(c.items);
    for (const t of taken) this.game.onPickedUp(t.id, t.qty);
    if (c.items.length && (taken.length < before || c.items.length)) this.toast('Too heavy to take everything.', '#ff8a65');
    this.renderLoot();
    if (!c.items.length) this.game.closePanels();
  }

  closeLoot() {
    this.lootContainer = null;
    $('loot-panel').classList.add('hidden');
  }

  // ---------- inventory window ----------
  openInventory() {
    $('inv-panel').classList.remove('hidden');
    this.renderInventory();
  }

  closeInventory() { $('inv-panel').classList.add('hidden'); }

  renderInventory() {
    if ($('inv-panel').classList.contains('hidden')) return;
    document.querySelectorAll<HTMLButtonElement>('#inv-panel [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.invTab));
    const inv = this.game.inv;
    const pct = Math.min(100, (inv.weight / inv.capacity) * 100);
    const fill = $('inv-weight-fill');
    fill.style.width = `${pct}%`;
    fill.classList.toggle('heavy', pct > 85);
    $('inv-weight-text').textContent = `${inv.weight.toFixed(1)} / ${inv.capacity} kg${pct > 85 ? ' · heavy (slower)' : ''}`;
    $('inv-filters').innerHTML = '';
    $('inv-desc').textContent = 'Hover an item for details.';
    if (this.invTab === 'craft') this.renderCrafting();
    else if (this.invTab === 'status') this.renderStatus();
    else this.renderBag();
  }

  private selected: object | null = null;

  /** Backpack: equipment slots, a grid of item tiles, and a detail card for the selected item. */
  private renderBag() {
    const g = this.game;
    const inv = g.inv;
    const fl = $('inv-filters');
    for (const [id, label] of FILTERS) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('on', this.invFilter === id);
      b.addEventListener('click', () => { this.invFilter = id; this.renderInventory(); });
      fl.appendChild(b);
    }
    const match = (d: ItemDef) => this.invFilter === 'all' || (this.invFilter === 'weapons' ? !!d.weapon : d.category === this.invFilter);
    const list = $('inv-list');
    list.innerHTML = '';
    list.className = 'list bag';
    const all = inv.sorted();
    const rows = all.filter((r) => match(r.def));

    // equipment strip
    const eq = document.createElement('div');
    eq.className = 'equip';
    const slotTile = (label: string, id: string | null, key: string) =>
      `<div class="eslot${id ? ' full' : ''}"><i style="--ic:url(${id ? itemIcon(id) : icon(key)})"></i><span>${label}</span><b>${id ? item(id).name : 'Empty'}</b></div>`;
    eq.innerHTML = slotTile('Melee · 1', g.combat.slots[1]?.id ?? null, 'fist') + slotTile('Primary · 2', g.combat.slots[2]?.id ?? null, 'service_pistol')
      + slotTile('Secondary · 3', g.combat.slots[3]?.id ?? null, 'hunting_rifle') + slotTile('Backpack', inv.equippedPack ?? null, 'small_backpack');
    list.appendChild(eq);

    const grid = document.createElement('div');
    grid.className = 'grid';
    if (!rows.length) grid.innerHTML = `<div class="empty">${all.length ? 'Nothing of that kind.' : 'Your backpack is empty.'}</div>`;
    if (!rows.some((r) => r.entry === this.selected)) this.selected = rows[0]?.entry ?? null;
    for (const { entry, def } of rows) {
      const tile = document.createElement('div');
      const col = RARITY_COLOR[def.rarity];
      const equipped = Object.values(g.combat.slots).includes(entry) || inv.equippedPack === def.id;
      tile.className = `tile${entry === this.selected ? ' sel' : ''}${equipped ? ' eq' : ''}`;
      tile.style.setProperty('--rar', col);
      tile.innerHTML = `<i style="--ic:url(${itemIcon(def.id)})"></i>${entry.qty > 1 ? `<span class="qty">${entry.qty}</span>` : ''}${equipped ? '<span class="eqb">E</span>' : ''}<span class="wt">${(def.weight * entry.qty).toFixed(1)}</span>`;
      tile.title = def.name;
      tile.addEventListener('click', () => { this.selected = entry; this.renderInventory(); });
      tile.addEventListener('dblclick', () => {
        if (usable(def)) this.invAction(entry, 'use');
        else if (def.weapon && !equipped) this.invAction(entry, 'equip');
        else if (def.carryBonus && !equipped) this.invAction(entry, 'wear');
      });
      grid.appendChild(tile);
    }
    // a few empty cells so it reads as a grid
    for (let k = rows.length; k < Math.max(24, Math.ceil(rows.length / 6) * 6); k++) grid.insertAdjacentHTML('beforeend', '<div class="tile empty-cell"></div>');
    list.appendChild(grid);

    // detail card
    const sel = rows.find((r) => r.entry === this.selected);
    const det = document.createElement('div');
    det.className = 'detail';
    if (sel) {
      const { entry, def } = sel;
      const col = RARITY_COLOR[def.rarity];
      const btns: string[] = [];
      const equipped = Object.values(g.combat.slots).includes(entry);
      if (def.weapon && !equipped) btns.push('<button data-a="equip" class="primary">Equip</button>');
      if (usable(def)) btns.push(`<button data-a="use" class="primary">${def.category === 'food' ? (def.water && !def.food ? 'Drink' : 'Eat') : 'Use'}</button>`);
      if (def.carryBonus && inv.equippedPack !== def.id) btns.push('<button data-a="wear" class="primary">Wear</button>');
      btns.push('<button data-a="drop" class="danger">Discard</button>');
      const stats: string[] = [];
      const w = def.weapon;
      if (w?.kind === 'gun') stats.push(`Damage ${w.damage}${w.pellets > 1 ? ` ×${w.pellets}` : ''}`, `Magazine ${entry.loaded ?? 0}/${w.magSize}`, `Range ${w.range} m`);
      if (w?.kind === 'melee') stats.push(`Damage ${w.damage}`, `Durability ${Math.round(((entry.durability ?? 0) / w.durability) * 100)}%`);
      if (def.food) stats.push(`Food +${def.food}`);
      if (def.water) stats.push(`Water ${def.water > 0 ? '+' : ''}${def.water}`);
      if (def.heal) stats.push(`Heals ${def.heal}`);
      if (def.carryBonus) stats.push(`Carry +${def.carryBonus} kg`);
      det.style.setProperty('--rar', col);
      det.innerHTML = `<div class="big"><i style="--ic:url(${itemIcon(def.id)})"></i></div>
        <div class="dname" style="color:${col}">${def.name}</div>
        <div class="dmeta">${def.rarity[0].toUpperCase() + def.rarity.slice(1)} · ${def.category} · ${entry.qty > 1 ? entry.qty + ' × ' : ''}${def.weight} kg</div>
        <p>${def.desc}</p>
        ${stats.length ? `<div class="dstats">${stats.map((x) => `<span>${x}</span>`).join('')}</div>` : ''}
        <div class="dbtns">${btns.join('')}</div>`;
      det.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => this.invAction(entry, b.dataset.a!)));
    } else det.innerHTML = '<p class="dim">Select an item.</p>';
    list.appendChild(det);
    $('inv-desc').textContent = 'Click an item to inspect · double-click to use or equip';
    $('inv-sub').textContent = `${all.length} item stacks`;
  }

  private renderCrafting() {
    const g = this.game;
    const list = $('inv-list');
    list.className = 'list';
    list.innerHTML = '';
    const here: CraftStation[] = ['hand', 'workbench', 'campfire'];
    const atStation = here.filter((s) => s !== 'hand' && g.interact.canUseStation(s));
    $('inv-sub').textContent = atStation.length ? `At the ${atStation.map((s) => STATION_NAME[s].toLowerCase()).join(' and ')}` : 'Workbench and campfire recipes need you at your camp';
    for (const st of here) {
      const usableHere = g.interact.canUseStation(st);
      const h = document.createElement('div');
      h.className = 'section-h';
      h.textContent = STATION_NAME[st] + (usableHere ? '' : ' · go to your camp');
      list.appendChild(h);
      for (const r of g.interact.recipesFor(st)) list.appendChild(this.recipeRow(r, usableHere));
    }
  }

  private recipeRow(r: Recipe, stationOk: boolean): HTMLElement {
    const g = this.game;
    const def = item(r.output);
    const n = g.interact.craftable(r);
    const row = document.createElement('div');
    row.className = 'item recipe' + (stationOk && n > 0 ? '' : ' locked');
    const col = RARITY_COLOR[def.rarity];
    const needs = r.inputs.map((i) => {
      const have = g.inv.count(i.id);
      return `<b class="${have >= i.qty ? '' : 'miss'}">${i.qty}× ${item(i.id).name} (${have})</b>`;
    }).join(' · ');
    row.innerHTML = `<div class="rar" style="background:${col}"></div>
      <div class="nm"><span style="color:${col}">${r.label ?? def.name}</span>${r.qty > 1 ? ` <span class="tagline">×${r.qty}</span>` : ''}
        <small class="need-list">${needs}</small></div>
      <button ${stationOk && n > 0 ? '' : 'disabled'}>Craft</button>`;
    row.addEventListener('mouseenter', () => { $('inv-desc').textContent = def.desc; });
    row.querySelector('button')!.addEventListener('click', () => { if (g.interact.craft(r)) this.renderInventory(); });
    return row;
  }

  private renderStatus() {
    const g = this.game;
    const h = g.health;
    const list = $('inv-list');
    list.className = 'list';
    $('inv-sub').textContent = g.day.label;
    const bar = (label: string, v: number, color: string, text = `${Math.round(v)}%`) =>
      `<span>${label}</span><div class="bar"><div class="fill" style="width:${v}%;background:${color}"></div></div><span class="v">${text}</span>`;
    const conds = h.conditions();
    list.innerHTML = `<div class="section-h">Body</div><div class="status-grid">
        ${bar('Health', h.health, '#d1493f', `${Math.ceil(h.health)}`)}
        ${bar('Food', h.food, '#8fae6a')}${bar('Water', h.water, '#5fa8d3')}${bar('Rest', h.rest, '#a08fd8')}
        ${bar('Infection', h.infection, '#b5a33a')}
      </div>
      <div class="section-h">Conditions</div>
      ${conds.length ? conds.map((c) => `<div class="cond ${c.tone}">${c.label}<small>${c.hint}</small></div>`).join('') : '<div class="empty">You feel fine.</div>'}
      <div class="section-h">Tips</div>
      <div class="cond">Your camp is the orange triangle on the minimap.<small>Sleep at the bedroll, cook and boil water at the campfire, craft at the workbench.</small></div>`;
  }

  private invAction(entry: InvEntry, action: string) {
    const g = this.game;
    const def = item(entry.id);
    switch (action) {
      case 'equip': g.combat.equip(entry); this.toast(`Equipped ${def.name}`); break;
      case 'use': g.useItem(entry); break;
      case 'wear': g.inv.equippedPack = def.id; g.inv.onChange(); this.toast(`Wearing ${def.name}: carry limit ${g.inv.capacity} kg`); break;
      case 'drop': {
        if (def.carryBonus && g.inv.equippedPack === def.id) {
          const without = g.inv.weight - def.weight;
          if (without > 30) { this.toast('Too much gear to take that backpack off.', '#ff8a65'); return; }
        }
        g.inv.removeEntry(entry);
        this.toast(`Discarded ${def.name}`);
        break;
      }
    }
    this.renderInventory();
  }

  // ---------- overlays ----------
  showDeath(text: string) {
    $('death-stats').innerHTML = text;
    $('death-screen').classList.remove('hidden');
  }
  hideDeath() { $('death-screen').classList.add('hidden'); }
  showPause(v: boolean) { $('pause-screen').classList.toggle('hidden', !v); }
  hideStart() { $('start-screen').classList.add('hidden'); }
}
