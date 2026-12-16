import type { Game } from '../Game';
import { item, RARITY_COLOR, type ItemDef } from '../data/items';
import { CONTAINERS } from '../data/loot';
import type { Container } from '../world/World';
import type { InvEntry } from '../systems/InventorySystem';
import { MAP_SIZE } from '../world/World';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const PLACE_SUB: Record<string, string> = {
  residential: 'Residential · food, clothes, odds and ends',
  gas_station: 'Gas station · snacks, water, fuel',
  police: 'Police station · weapons and ammo, heavy risk',
  medical: 'Clinic · medical supplies',
  hardware: 'Hardware store · building materials and tools',
};

/** Everything on screen that isn't the 3D world: HUD, minimap, windows, menus. */
export class UIManager {
  private toastT = 0;
  private locT = 0;
  private hitT = 0;
  private lastPlace: string | null = '';
  private mapCtx: CanvasRenderingContext2D;
  private mapFrame = 0;
  lootContainer: Container | null = null;

  constructor(private game: Game) {
    this.mapCtx = $<HTMLCanvasElement>('minimap').getContext('2d')!;
    $('loot-take-all').addEventListener('click', () => this.takeAll());
    $('loot-close').addEventListener('click', () => game.closePanels());
    $('inv-close').addEventListener('click', () => game.closePanels());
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
    (document.querySelector('#vitals .health .fill') as HTMLElement).style.width = `${health.health}%`;
    $('hp-val').textContent = `${Math.ceil(health.health)}`;
    const st = document.querySelector('#vitals .stamina') as HTMLElement;
    (st.querySelector('.fill') as HTMLElement).style.width = `${health.stamina}%`;
    st.classList.toggle('exhausted', health.exhausted);
    $('st-val').textContent = health.exhausted ? 'Winded' : `${Math.round(health.stamina)}`;
    const noisePct = Math.min(100, (player.noise / 20) * 100);
    (document.querySelector('#vitals .noise .fill') as HTMLElement).style.width = `${noisePct}%`;
    $('noise-val').textContent = player.noise > 12 ? 'Loud' : player.noise > 4 ? 'Audible' : player.noise > 0.5 ? 'Soft' : 'Quiet';
    $('weight-val').textContent = `${inv.weight.toFixed(1)} / ${inv.capacity} kg`;
    $('stance').textContent = player.crouching ? 'Crouched' : player.sprinting ? 'Sprinting' : '';

    // weapon panel
    const s = combat.stats;
    const e = combat.entry;
    $('weapon-name').textContent = e ? item(e.id).name : 'Fists';
    const ammo = $('weapon-ammo');
    if (s.kind === 'gun') {
      ammo.innerHTML = `${e?.loaded ?? 0}<small> / ${inv.count(s.ammo)}</small>`;
      ammo.classList.toggle('low', (e?.loaded ?? 0) <= Math.ceil(s.magSize / 4));
    } else {
      ammo.innerHTML = e ? `<small>Durability ${Math.max(0, Math.round(((e.durability ?? 0) / s.durability) * 100))}%</small>` : '<small>Unarmed</small>';
      ammo.classList.remove('low');
    }
    document.querySelectorAll<HTMLElement>('#weapon .slots span').forEach((el) => {
      const slot = Number(el.dataset.slot) as 1 | 2 | 3;
      el.classList.toggle('on', combat.slot === slot);
      el.classList.toggle('has', slot === 1 || !!combat.slots[slot]);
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
    const prompt = loot.prompt();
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
    const b = g.world.insideBuilding(player.pos.x, player.pos.z);
    const place = b ? b.name : null;
    if (place !== this.lastPlace) {
      if (b) this.location(b.name, PLACE_SUB[b.kind] ?? '');
      this.lastPlace = place;
    }

    const mins = Math.floor(g.survived / 60), secs = Math.floor(g.survived % 60);
    $('stats-line').textContent = `${mins}:${secs.toString().padStart(2, '0')} survived · ${g.zombies.kills} killed`;

    if (++this.mapFrame % 3 === 0) this.drawMinimap();
  }

  private drawMinimap() {
    const g = this.game;
    const ctx = this.mapCtx;
    const W = 200, R = 70; // metres shown from centre to edge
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
      ctx.fillStyle = b.kind === 'police' ? '#3d5a80' : b.kind === 'medical' ? '#8a4b4b' : b.kind === 'hardware' ? '#7a6340' : b.kind === 'gas_station' ? '#7a6a3a' : '#5a5a52';
      ctx.fillRect(x0, z0, (b.maxX - b.minX) * scale, (b.maxZ - b.minZ) * scale);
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
    items.forEach((s, i) => {
      const d = item(s.id);
      const row = this.itemRow(d, s.qty, `<button data-i="${i}">Take</button>`);
      row.querySelector('button')!.addEventListener('click', () => this.takeOne(i));
      list.appendChild(row);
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
    const g = this.game;
    const inv = g.inv;
    if ($('inv-panel').classList.contains('hidden')) return;
    const list = $('inv-list');
    list.innerHTML = '';
    const rows = inv.sorted();
    if (!rows.length) list.innerHTML = '<div class="empty">Your backpack is empty.</div>';
    for (const { entry, def } of rows) {
      const btns: string[] = [];
      let tag = '';
      if (def.weapon) {
        const equipped = Object.values(g.combat.slots).includes(entry);
        if (equipped) tag = 'Equipped';
        else btns.push('<button data-a="equip">Equip</button>');
      }
      if (def.heal || def.staminaBoost) btns.push('<button data-a="use">Use</button>');
      if (def.carryBonus) {
        if (inv.equippedPack === def.id) tag = 'Worn';
        else btns.push('<button data-a="wear">Wear</button>');
      }
      btns.push('<button data-a="drop" class="danger">Discard</button>');
      const extra = def.weapon?.kind === 'gun' ? ` · ${entry.loaded ?? 0}/${def.weapon.magSize} loaded`
        : def.weapon?.kind === 'melee' ? ` · ${Math.round(((entry.durability ?? 0) / def.weapon.durability) * 100)}% durability` : '';
      const row = this.itemRow(def, entry.qty, btns.join(''), tag, extra);
      row.addEventListener('mouseenter', () => { $('inv-desc').textContent = def.desc; });
      row.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => this.invAction(entry, b.dataset.a!)));
      list.appendChild(row);
    }
    const pct = Math.min(100, (inv.weight / inv.capacity) * 100);
    const fill = $('inv-weight-fill');
    fill.style.width = `${pct}%`;
    fill.classList.toggle('heavy', pct > 85);
    $('inv-weight-text').textContent = `${inv.weight.toFixed(1)} / ${inv.capacity} kg${pct > 85 ? ' · heavy (slower)' : ''}`;
    $('inv-sub').textContent = `${rows.length} item stacks`;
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

  private itemRow(def: ItemDef, qty: number, buttons: string, tag = '', extra = ''): HTMLElement {
    const row = document.createElement('div');
    row.className = 'item';
    const col = RARITY_COLOR[def.rarity];
    row.innerHTML = `<div class="rar" style="background:${col}"></div>
      <div class="nm"><span style="color:${col}">${def.name}</span> ${tag ? `<span class="tagline">${tag}</span>` : ''}
        <small>${def.rarity[0].toUpperCase() + def.rarity.slice(1)} · ${def.category}${extra}</small></div>
      <div class="q">${qty > 1 ? '×' + qty : ''}</div>
      <div class="w">${(def.weight * qty).toFixed(1)} kg</div>${buttons}`;
    return row;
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
