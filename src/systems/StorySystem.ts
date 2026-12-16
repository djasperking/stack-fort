import * as THREE from 'three';
import type { Game } from '../Game';
import type { Vehicle } from './VehicleSystem';
import type { WaveDef } from './WaveSystem';

/** A line of radio / spoken dialogue. */
interface Line { who: string; role: string; text: string }

interface Objective {
  text: string;
  done: () => boolean;
  /** Where the marker points while this objective is open. */
  at?: () => THREE.Vector3 | null;
}

interface Step {
  chapter: number;
  objectives?: Objective[];
  /** Radio lines played when the step starts; the step waits for them. */
  radio?: Line[];
  enter?: () => void;
  /** Extra completion test (default: every objective done and the radio finished). */
  done?: () => boolean;
  /** Repeat side effects when resuming a saved game at or past this step. */
  restore?: () => void;
}

const CHAPTERS = ['Wake Up', 'Signal', 'Survivors', 'The Long Night', 'Spare Parts', 'Lift Off'];
const REYES = { who: 'Capt. Reyes', role: 'Pilot · radio' };
const SAVE = 'ls.story';

/**
 * The storyline: six chapters of objectives with radio messages, a marker that points the way,
 * and a save so you can continue after closing the game.
 */
export class StorySystem {
  step = 0;
  private steps: Step[] = [];
  private entered = -1;
  private queue: Line[] = [];
  private lineT = 0;
  private lineDur = 0;
  private typed = 0;
  private checkT = 0;
  private beacon: THREE.Mesh;
  private target: THREE.Vector3 | null = null;
  private repairT = -1;
  private skipTo = -1;
  private flags = new Set<string>();
  finished = false;

  constructor(private game: Game) {
    const w = game.world;
    const v = () => game.vehicles;
    const at = (x: number, z: number) => () => new THREE.Vector3(x, 0, z);
    const has = (id: string) => () => game.inv.has(id);
    const surv = (id: string) => game.survivors.get(id);
    const buildingAt = (name: string) => () => {
      const b = w.buildings.find((q) => (q as unknown as { name?: string }).name === name);
      return b ? new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2) : null;
    };

    // beacon: a soft column of light over the objective
    const geo = new THREE.CylinderGeometry(0.9, 0.9, 60, 20, 1, true);
    geo.translate(0, 30, 0);
    this.beacon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffc35a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.beacon.visible = false;
    this.beacon.renderOrder = 5;
    game.scene.add(this.beacon);

    this.steps = [
      // ---- 1. Wake Up ----
      { chapter: 0, objectives: [{ text: 'Get to your bunker and check the radio', done: () => this.near(w.radioSpot, 3.2), at: () => w.radioSpot }] },
      {
        chapter: 0,
        radio: [
          { ...REYES, text: '…anyone on this channel? This is Captain Elena Reyes, Hollow Creek airfield. Please respond.' },
          { ...REYES, text: 'You hear me? Thank God. I set my rescue chopper down at the airfield when the town fell. The rotor\'s wrecked.' },
          { ...REYES, text: 'I can fly us out of here, but I can\'t reach the airfield on foot, and I can\'t fix the bird alone.' },
          { ...REYES, text: 'There\'s a pickup by your bunker. Dead battery, empty tank. Hardware store has batteries, the Fuel Stop has gas. Get it running.' },
        ],
      },
      // ---- 2. Signal ----
      {
        chapter: 1,
        enter: () => {
          this.plant('Ironworks Hardware', 'car_battery');
          this.plant('Fuel Stop', 'fuel_can');
          const p = v().get('pickup'); p.lock = 'Dead battery and an empty tank. Find a car battery and a fuel can.';
        },
        restore: () => { const p = v().get('pickup'); p.lock = 'Dead battery and an empty tank. Find a car battery and a fuel can.'; },
        objectives: [
          { text: 'Find a car battery · Ironworks Hardware', done: () => has('car_battery')() || this.flags.has('truck'), at: buildingAt('Ironworks Hardware') },
          { text: 'Find a fuel can · Fuel Stop', done: () => has('fuel_can')() || this.flags.has('truck'), at: buildingAt('Fuel Stop') },
          { text: 'Fix the pickup truck at your bunker', done: () => this.flags.has('truck'), at: () => v().get('pickup').pos },
        ],
      },
      {
        chapter: 1,
        restore: () => { v().get('pickup').lock = null; },
        radio: [
          { ...REYES, text: 'I hear an engine! Nice work. Now listen: two more voices answered on this channel last night.' },
          { ...REYES, text: 'A doctor, Ana Ruiz, is trapped in the clinic. And a mechanic, Marcus Cole, barricaded himself in the police station.' },
          { ...REYES, text: 'Marcus can fix my rotor. Ana can keep you alive. Bring them both home.' },
        ],
      },
      // ---- 3. Survivors ----
      {
        chapter: 2,
        enter: () => {
          this.spawnSurvivor('ana', 'Hollow Creek Clinic', ['runner', 'walker', 'walker', 'walker']);
          this.spawnSurvivor('marcus', 'Hollow Creek Police', ['brute', 'walker', 'walker', 'runner', 'walker']);
        },
        objectives: [
          { text: 'Rescue Dr. Ana Ruiz · Hollow Creek Clinic', done: () => !!surv('ana')?.recruited, at: () => surv('ana')?.pos ?? buildingAt('Hollow Creek Clinic')() },
          { text: 'Rescue Marcus Cole · Hollow Creek Police', done: () => !!surv('marcus')?.recruited, at: () => surv('marcus')?.pos ?? buildingAt('Hollow Creek Police')() },
        ],
        restore: () => { /* survivors re-spawn in enter() */ },
      },
      {
        chapter: 2,
        restore: () => this.followers(),
        radio: [
          { who: 'Marcus Cole', role: 'Mechanic', text: 'Hear that? That\'s not a few stragglers. Something big is moving through town.' },
          { ...REYES, text: 'I see it from the tower. A horde, hundreds of them, heading your way at nightfall. Get back to the bunker and dig in.' },
        ],
      },
      // ---- 4. The Long Night ----
      {
        chapter: 3,
        restore: () => this.followers(),
        objectives: [{ text: 'Get back to your bunker', done: () => w.inBuildZone(game.player.pos.x, game.player.pos.z, 2), at: () => w.radioSpot }],
      },
      {
        chapter: 3,
        restore: () => this.followers(),
        enter: () => {
          this.flags.delete('night');
          game.ui.toast('Build defences now: press B (Build on the phone). Walls and doors buy you time.', '#ffd27a');
        },
        objectives: [{ text: 'Prepare defences · the horde arrives at nightfall', done: () => this.flags.has('night') }],
      },
      {
        chapter: 3,
        restore: () => this.followers(),
        enter: () => this.horde([{ walker: 10, runner: 3 }, { walker: 12, runner: 5, screamer: 1, brute: 2 }, { walker: 14, runner: 6, brute: 3, screamer: 2, hulk: 1 }], w.radioSpot, 48),
        objectives: [{ text: 'Survive the horde', done: () => game.waves.done }],
      },
      {
        chapter: 3,
        restore: () => this.followers(),
        enter: () => { this.flags.delete('dawn'); },
        done: () => this.flags.has('dawn') && !this.queue.length,
        radio: [
          { who: 'Dr. Ana Ruiz', role: 'Medic', text: 'We made it… we actually made it to morning.' },
          { ...REYES, text: 'Still with me? Good. The spare rotor blades are in the airfield hangar, but the place is crawling with them.' },
          { who: 'Marcus Cole', role: 'Mechanic', text: 'Get me those blades and get me to the chopper. I\'ll have her flying in under a minute.' },
        ],
      },
      // ---- 5. Spare Parts ----
      {
        chapter: 4,
        restore: () => this.followers(),
        enter: () => {
          this.plant('Hollow Creek Airfield Hangar', 'rotor_blades');
          const hz = new THREE.Vector3(126, 0, -24);
          for (const k of ['hulk', 'brute', 'walker', 'walker', 'runner', 'walker', 'walker', 'runner'] as const) {
            const p = this.freeNear(hz, 4, 14);
            if (p) game.zombies.spawn(p, k);
          }
        },
        objectives: [
          { text: 'Drive to the airfield', done: () => game.player.pos.x > 105 || has('rotor_blades')(), at: at(120, -10) },
          { text: 'Get the rotor blades · airfield hangar', done: has('rotor_blades'), at: buildingAt('Hollow Creek Airfield Hangar') },
        ],
      },
      {
        chapter: 4,
        restore: () => this.followers(),
        objectives: [{ text: 'Bring the blades and Marcus to the helicopter', done: () => this.near(w.helipad, 9) && !!surv('marcus') && surv('marcus')!.pos.distanceTo(w.helipad) < 14 && has('rotor_blades')(), at: () => w.helipad }],
      },
      // ---- 6. Lift Off ----
      {
        chapter: 5,
        restore: () => { this.followers(); v().setBlades(true); v().get('heli').lock = null; },
        enter: () => {
          game.inv.remove('rotor_blades', 1);
          this.repairT = 50;
          const m = game.survivors.get('marcus');
          if (m) m.task = { at: new THREE.Vector3(w.helipad.x + 1.6, 0, w.helipad.z + 0.8), pose: 'kneel' };
          this.say('Marcus Cole', 'Mechanic', 'Blades are going on. Fifty seconds! Keep them off me!');
          this.horde([{ walker: 10, runner: 6, screamer: 1 }, { walker: 10, runner: 6, brute: 2, hulk: 1 }], w.helipad, 46);
        },
        objectives: [{ text: 'Defend Marcus while he fits the rotor', done: () => this.repairT === 0 }],
      },
      {
        chapter: 5,
        restore: () => { this.followers(); v().setBlades(true); v().get('heli').lock = null; },
        enter: () => {
          v().setBlades(true);
          v().get('heli').lock = null;
          const m = game.survivors.get('marcus'); if (m) m.task = null;
          game.waves.stop();
        },
        radio: [
          { who: 'Marcus Cole', role: 'Mechanic', text: 'Done! She\'s whole again. Everybody in!' },
          { ...REYES, text: 'You\'re flying, I\'m navigating. Get in, wind her up and climb. Don\'t look down.' },
        ],
        objectives: [
          { text: 'Get into the helicopter', done: () => v().driving?.kind === 'heli', at: () => v().get('heli').pos },
          { text: 'Take off and climb above 60 m', done: () => v().driving?.kind === 'heli' && v().get('heli').pos.y > 60 },
        ],
      },
      { chapter: 5, enter: () => this.ending() },
    ];

    game.events.on('vehicle:hit', () => { /* reserved */ });
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
      if (s && !s.done && typeof s.step === 'number' && s.step < this.steps.length - 1) { this.skipTo = Math.min(s.step, this.steps.length - 1); for (const f of s.flags ?? []) this.flags.add(f); }
    } catch { /* fresh start */ }
  }

  /** A saved story to continue? (Shown on the home screen.) */
  static saved(): { chapter: string; step: number } | null {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
      if (!s || !s.step || s.done || s.step >= 14) return null;
      return { chapter: s.chapterName ?? '', step: s.step };
    } catch { return null; }
  }
  static clearSave() { localStorage.removeItem(SAVE); }

  private save() {
    if (this.finished) return;
    const s = this.steps[this.step];
    localStorage.setItem(SAVE, JSON.stringify({ step: this.step, flags: [...this.flags], chapterName: `Chapter ${(s?.chapter ?? 0) + 1} · ${CHAPTERS[s?.chapter ?? 0]}` }));
  }

  /** Called once the game starts. */
  begin() {
    if (this.skipTo > 0) {
      // resume: replay side effects of finished steps without their radio
      for (let i = 0; i < this.skipTo; i++) this.steps[i].restore?.();
      this.step = this.skipTo;
      this.game.ui.location(`Chapter ${this.steps[this.step].chapter + 1}`, CHAPTERS[this.steps[this.step].chapter]);
    }
    this.skipTo = -1;
    this.render();
  }

  // ---------- helpers ----------
  private near(p: THREE.Vector3, r: number) {
    const q = this.game.player.pos;
    return Math.hypot(p.x - q.x, p.z - q.z) < r;
  }

  private freeNear(c: THREE.Vector3, rMin: number, rMax: number) {
    const w = this.game.world;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (w.nav.isFree(x, z)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  }

  /** Put a story item into a container in the named building (it shows up when searched). */
  private plant(place: string, id: string) {
    if (this.game.inv.has(id)) return;
    const cs = this.game.world.containers.filter((c) => c.place === place);
    if (!cs.length) return;
    if (cs.some((c) => c.extra?.some((s) => s.id === id) || c.items?.some((s) => s.id === id))) return;
    const c = cs[Math.floor(Math.random() * cs.length)];
    if (c.items) c.items.unshift({ id, qty: 1 });
    else (c.extra ??= []).push({ id, qty: 1 });
  }

  private spawnSurvivor(id: string, place: string, guards: ('walker' | 'runner' | 'brute')[]) {
    const g = this.game;
    if (g.survivors.get(id)?.recruited) return;
    const b = g.world.buildings.find((q) => (q as unknown as { name?: string }).name === place);
    if (!b) return;
    const c = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    const inside = this.freeNear(c, 0, 2.5) ?? c;
    g.survivors.spawn(id, inside);
    for (const k of guards) { const p = this.freeNear(c, 6, 13); if (p) g.zombies.spawn(p, k); }
  }

  private followers() {
    const g = this.game;
    for (const id of ['ana', 'marcus']) if (!g.survivors.get(id)?.recruited) g.survivors.spawn(id, g.player.pos, true);
    g.survivors.regroup();
  }

  private horde(waves: WaveDef[], center: THREE.Vector3, r: number) { this.game.waves.run(waves, center, r); }

  /** The pickup: called when you try to drive it while it's locked. Returns true if it's now fixed. */
  tryUnlock(v: Vehicle): boolean {
    const g = this.game;
    if (v.kind !== 'pickup' || this.flags.has('truck')) return false;
    const bat = g.inv.has('car_battery'), fuel = g.inv.has('fuel_can');
    if (!bat || !fuel) {
      g.ui.toast(!bat && !fuel ? 'It needs a car battery and a fuel can.' : !bat ? 'Still needs a car battery.' : 'Still needs a fuel can.', '#ffb36b');
      return false;
    }
    g.inv.remove('car_battery', 1); g.inv.remove('fuel_can', 1);
    v.lock = null; v.fuel = 1;
    this.flags.add('truck');
    g.ui.toast('Battery in, tank full. The pickup roars to life!', '#9be37a');
    return true;
  }

  /** Someone talks (not over the radio). */
  say(who: string, role: string, text: string) { this.queue.push({ who, role, text }); }

  onRespawn() {
    // the story survives death: put back what you lost and bring your people
    this.entered = -1;
    this.game.waves.stop();
    if (this.repairT > 0) this.repairT = 50;
    this.followersIfAny();
  }
  private followersIfAny() { if (this.game.survivors.list.some((s) => s.recruited)) this.game.survivors.regroup(); }

  // ---------- update ----------
  update(dt: number) {
    const g = this.game;
    if (g.state !== 'playing' || this.finished) { this.beacon.visible = false; return; }
    const s = this.steps[this.step];
    if (!s) return;
    if (this.entered !== this.step) {
      this.entered = this.step;
      s.enter?.();
      if (s.radio) for (const l of s.radio) this.queue.push(l);
      if (this.step > 0 && this.steps[this.step - 1].chapter !== s.chapter) g.ui.location(`Chapter ${s.chapter + 1}`, CHAPTERS[s.chapter]);
      this.save();
      this.render();
    }
    this.updateRadio(dt);

    // story clock: the night arrives on cue, and dawn after the horde
    const h = g.day.hour;
    if (this.stepIs('Prepare defences')) {
      if (h >= 20 || h < 5) this.flags.add('night');
      else g.day.advance(dt * 0.05); // ~3 minutes to get ready from midday
    }
    if (this.step > 0 && this.steps[this.step - 1].objectives?.[0]?.text === 'Survive the horde' && !this.flags.has('dawn')) {
      if (h >= 6 && h < 19) this.flags.add('dawn');
      else g.day.advance(dt * 0.25);
    }
    // repair countdown
    if (this.repairT > 0) {
      const m = g.survivors.get('marcus');
      if (m && m.state !== 'down') this.repairT = Math.max(0, this.repairT - dt);
    }

    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.25;
      const objsDone = (s.objectives ?? []).every((o) => o.done());
      const complete = s.done ? s.done() : objsDone && this.queue.length === 0 && this.lineDur === 0;
      if (complete) {
        if (s.objectives?.length) g.sound.pickup();
        this.step++;
        if (this.step >= this.steps.length) this.step = this.steps.length - 1;
      }
      this.render();
    }
    this.updateMarker(dt);
  }

  private stepIs(prefix: string) { return !!this.steps[this.step]?.objectives?.[0]?.text.startsWith(prefix); }

  // ---------- radio ----------
  private updateRadio(dt: number) {
    const el = document.getElementById('radio')!;
    if (this.lineDur === 0 && this.queue.length) {
      const l = this.queue[0];
      this.lineT = 0; this.typed = 0;
      this.lineDur = 2.2 + l.text.length * 0.045;
      el.querySelector('.r-who')!.textContent = l.who;
      el.querySelector('.r-role')!.textContent = l.role;
      el.querySelector('.r-ava')!.textContent = l.who.replace(/^(Capt\.|Dr\.)\s*/, '').split(' ').map((w) => w[0]).join('').slice(0, 2);
      el.classList.toggle('radio', l.role.includes('radio'));
      el.classList.add('show');
      if (l.role.includes('radio')) this.game.sound.radio();
    }
    if (this.lineDur > 0) {
      const l = this.queue[0];
      this.lineT += dt;
      const n = Math.min(l.text.length, Math.floor(this.lineT * 55));
      if (n !== this.typed) { this.typed = n; el.querySelector('.r-text')!.textContent = l.text.slice(0, n); }
      const skip = this.game.input.pressed('Enter');
      if (this.lineT >= this.lineDur || (skip && this.lineT > 0.4)) {
        this.queue.shift();
        this.lineDur = 0;
        if (!this.queue.length) el.classList.remove('show');
      }
    }
  }

  // ---------- HUD ----------
  private render() {
    const s = this.steps[this.step];
    const box = document.getElementById('objective')!;
    if (!s || this.finished) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.querySelector('.o-ch')!.textContent = `Chapter ${s.chapter + 1} · ${CHAPTERS[s.chapter]}`;
    const objs = s.objectives ?? [];
    const list = box.querySelector('.o-list')!;
    let html = objs.map((o) => `<li class="${o.done() ? 'done' : ''}">${o.text}</li>`).join('');
    if (!objs.length) html = `<li class="radio-wait">Listen to the radio…</li>`;
    const g = this.game;
    if (g.waves.active && g.waves.label) html += `<li class="wave">${g.waves.label}</li>`;
    if (this.stepIs('Prepare defences')) {
      const h = g.day.hour, left = h < 20 && h >= 5 ? 20 - h : 0;
      html += `<li class="wave">Nightfall in ${Math.floor(left)}h ${String(Math.floor((left % 1) * 60)).padStart(2, '0')}m</li>`;
    }
    if (this.repairT > 0) html += `<li class="wave">Repairs: ${Math.ceil(this.repairT)}s left${g.survivors.get('marcus')?.state === 'down' ? ' (Marcus is down!)' : ''}</li>`;
    if (list.innerHTML !== html) list.innerHTML = html;
    const d = box.querySelector('.o-dist') as HTMLElement;
    d.textContent = this.target ? `${Math.round(Math.hypot(this.target.x - g.player.pos.x, this.target.z - g.player.pos.z))} m` : '';
  }

  private updateMarker(dt: number) {
    const s = this.steps[this.step];
    const open = s?.objectives?.find((o) => !o.done() && o.at);
    this.target = open?.at?.() ?? null;
    const b = this.beacon;
    if (!this.target) { b.visible = false; return; }
    const g = this.game;
    const d = Math.hypot(this.target.x - g.player.pos.x, this.target.z - g.player.pos.z);
    b.visible = d > 6;
    b.position.set(this.target.x, 0, this.target.z);
    const m = b.material as THREE.MeshBasicMaterial;
    m.opacity = THREE.MathUtils.clamp(d / 60, 0.06, 0.2) * (0.85 + Math.sin(g.time * 2.5) * 0.15);
    void dt;
  }

  /** Where the minimap should point. */
  get markerTarget() { return this.target; }

  private ending() {
    if (this.finished) return;
    this.finished = true;
    const g = this.game;
    localStorage.setItem(SAVE, JSON.stringify({ step: 0, flags: [], done: true }));
    const mins = Math.floor(g.survived / 60);
    document.getElementById('end-stats')!.textContent = `${g.zombies.kills} zombies killed · ${mins} minutes survived · ${g.survivors.list.filter((s) => s.recruited).length} survivors rescued`;
    document.getElementById('ending')!.classList.remove('hidden');
    g.input.exitLock();
  }
}
