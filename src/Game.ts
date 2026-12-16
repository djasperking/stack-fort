import * as THREE from 'three';
import { Input } from './core/Input';
import { SoundSystem } from './core/Sound';
import { World, type Container } from './world/World';
import { PlayerController } from './systems/PlayerController';
import { CameraController } from './systems/CameraController';
import { ZombieManager, type Zombie } from './systems/ZombieAI';
import { CombatSystem } from './systems/CombatSystem';
import { LootSystem } from './systems/LootSystem';
import { InventorySystem, type InvEntry } from './systems/InventorySystem';
import { HealthAndSurvivalSystem } from './systems/HealthAndSurvivalSystem';
import { Effects } from './systems/Effects';
import { DayNightSystem } from './systems/DayNightSystem';
import { InteractSystem } from './systems/InteractSystem';
import { BuildSystem } from './systems/BuildSystem';
import { WeatherSystem } from './systems/WeatherSystem';
import { PhoneLink } from './core/PhoneLink';
import { VehicleSystem } from './systems/VehicleSystem';
import { Events } from './core/Events';
import { SurvivorSystem } from './systems/SurvivorSystem';
import { WaveSystem } from './systems/WaveSystem';
import { StorySystem } from './systems/StorySystem';
import { AnimalSystem } from './systems/AnimalSystem';
import { STRUCTURE } from './data/structures';
import type { StationKind } from './world/World';
import { UIManager } from './ui/UIManager';
import { item } from './data/items';
import { Assets } from './core/Assets';
import { PostFX, type Quality } from './core/PostFX';
import type { ViewMode } from './systems/CameraController';

type PanelKind = 'loot' | 'inventory';

/** Owns the renderer and every system, and runs the main loop. */
export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 400);
  readonly input: Input;
  readonly sound = new SoundSystem();
  readonly world: World;
  readonly inv = new InventorySystem();
  readonly health: HealthAndSurvivalSystem;
  readonly player: PlayerController;
  readonly cam: CameraController;
  readonly zombies: ZombieManager;
  readonly combat: CombatSystem;
  readonly loot: LootSystem;
  readonly effects: Effects;
  readonly ui: UIManager;
  private sun: THREE.DirectionalLight;
  readonly post: PostFX;
  readonly day: DayNightSystem;
  readonly interact: InteractSystem;
  readonly build: BuildSystem;
  readonly weather: WeatherSystem;
  readonly phone: PhoneLink;
  readonly events = new Events();
  readonly vehicles: VehicleSystem;
  readonly survivors: SurvivorSystem;
  readonly waves: WaveSystem;
  readonly story: StorySystem;
  readonly animals: AnimalSystem;
  private autoT = 0;
  private clock = new THREE.Timer();
  state: 'menu' | 'playing' = 'menu';
  uiOpen: PanelKind | null = null;
  /** ?debug in the URL: the game keeps running without mouse capture (for automated play-testing). */
  readonly debug = new URLSearchParams(location.search).has('debug');
  time = 0;
  survived = 0;
  fps = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // sunny, hazy afternoon lit by a real sky photo when available
    const fogColor = 0xa9bcd0;
    this.scene.fog = new THREE.FogExp2(fogColor, 0.006);
    let hemi = 1.25;
    if (Assets.sky) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromEquirectangular(Assets.sky).texture;
      this.scene.environmentIntensity = 0.85;
      this.scene.background = Assets.sky;
      this.scene.backgroundIntensity = 1.0;
      this.scene.backgroundBlurriness = 0.0;
      pmrem.dispose();
      hemi = 0.35;
    } else this.scene.background = new THREE.Color(fogColor);
    const hemiLight = new THREE.HemisphereLight(0xbcd3f0, 0x5a4c38, hemi);
    this.scene.add(hemiLight);
    this.sun = new THREE.DirectionalLight(0xffd6a8, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.input = new Input(this.renderer.domElement);
    this.world = new World(this.scene);
    this.health = new HealthAndSurvivalSystem(this);
    this.player = new PlayerController(this);
    this.cam = new CameraController(this);
    this.zombies = new ZombieManager(this);
    this.combat = new CombatSystem(this);
    this.loot = new LootSystem(this);
    this.effects = new Effects(this.scene);
    this.ui = new UIManager(this);
    this.day = new DayNightSystem(this, this.sun, hemiLight, { hemi, env: 0.85, bg: 1.0 });
    this.interact = new InteractSystem(this);
    this.build = new BuildSystem(this);
    this.weather = new WeatherSystem(this);
    this.phone = new PhoneLink(this);
    this.vehicles = new VehicleSystem(this);
    this.survivors = new SurvivorSystem(this);
    this.waves = new WaveSystem(this);
    this.animals = new AnimalSystem(this);
    this.story = new StorySystem(this);
    this.inv.onChange = () => this.ui.renderInventory();

    this.player.spawn(this.world.playerSpawn, Math.PI / 2);
    this.giveStartingKit();
    this.zombies.spawnInitial();

    this.input.onKey = (code) => this.onKey(code);
    this.input.onLockChange = () => this.updatePause();
    document.getElementById('start-btn')!.addEventListener('click', () => this.start());
    document.getElementById('resume-btn')!.addEventListener('click', () => { this.sound.unlock(); this.manualPause = false; this.capture(); this.updatePause(); });
    document.getElementById('respawn-btn')!.addEventListener('click', () => this.respawn());
    document.getElementById('end-roam')!.addEventListener('click', () => { document.getElementById('ending')!.classList.add('hidden'); this.manualPause = false; this.capture(); this.updatePause(); });
    document.getElementById('end-menu')!.addEventListener('click', () => location.reload());
    document.getElementById('newgame-btn')!.addEventListener('click', () => { StorySystem.clearSave(); location.reload(); });
    document.querySelectorAll<HTMLButtonElement>('[data-view-toggle]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setView(this.cam.mode === 'top' ? 'third' : 'top', false);
    }));
    this.renderer.domElement.addEventListener('click', () => {
      if (this.state === 'playing' && !this.uiOpen && !this.health.dead) { this.manualPause = false; this.capture(); this.updatePause(); }
    });
    window.addEventListener('blur', () => { if (this.cam.mode === 'top' && this.state === 'playing') { this.manualPause = true; this.updatePause(); } });
    this.setView(this.cam.mode, false);
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.exposeDebugApi();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.post?.resize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.sound.unlock();
    this.state = 'playing';
    this.ui.hideStart();
    this.ui.showHud(true);
    this.manualPause = false;
    this.capture();
    if (this.storyStarted) return;
    this.storyStarted = true;
    this.ui.location('Chapter 1', 'Wake Up');
    this.story.begin();
  }
  private storyStarted = false;

  /** Overhead view has no captured mouse, so Esc / leaving the window pauses instead. */
  private manualPause = false;

  /** In control of the game right now (mouse captured, or overhead view and not paused). */
  private get engaged() { return this.input.locked || this.phone.active || (this.cam.mode === 'top' && !this.manualPause); }

  get paused(): boolean {
    return this.state !== 'playing' || (!this.debug && !this.engaged && !this.uiOpen && !this.health.dead);
  }

  /** Capture the mouse when playing behind the shoulder; overhead keeps a free cursor. */
  private capture() { if (this.cam.mode === 'third') this.input.requestLock(); }

  /** Switch between behind-the-shoulder and overhead view (remembered for next time). */
  setView(mode: ViewMode, announce = true) {
    this.cam.mode = mode;
    localStorage.setItem('ls.view2', mode);
    this.input.free = mode === 'top';
    document.body.classList.toggle('topdown', mode === 'top');
    document.querySelectorAll<HTMLButtonElement>('[data-view-toggle]').forEach((b) => {
      b.textContent = mode === 'top' ? 'Camera: tactical overhead' : 'Camera: third person';
    });
    if (mode === 'top') { this.input.exitLock(); this.manualPause = false; }
    if (mode === 'third') { this.cam.pitch = -0.12; }
    if (announce) this.ui.toast(mode === 'top' ? 'Tactical camera: aim with the mouse cursor (V to switch back)' : 'Third-person camera · mouse wheel to zoom · V for tactical');
    this.updatePause();
  }

  private updatePause() {
    this.ui.showPause(this.state === 'playing' && this.paused);
  }

  private onKey(code: string) {
    if (this.state !== 'playing' || this.health.dead) return;
    if (code === 'KeyP') {
      const order: Quality[] = ['low', 'medium', 'high'];
      const next = order[(order.indexOf(this.post.quality) + 1) % 3];
      this.post.setQuality(next);
      localStorage.setItem('ls.qualityChosen', '1');
      this.ui.toast(`Graphics quality: ${next}`);
      return;
    }
    if (code === 'KeyB' && !this.uiOpen) { this.build.toggle(); return; }
    if (code === 'KeyV' && !this.uiOpen) {
      const wasPaused = this.paused;
      this.setView(this.cam.mode === 'top' ? 'third' : 'top');
      if (!wasPaused && this.cam.mode === 'third') this.input.requestLock();
      return;
    }
    if (code === 'Escape' && !this.uiOpen && this.cam.mode === 'top') {
      this.manualPause = !this.manualPause;
      this.updatePause();
      return;
    }
    if (code === 'Tab') {
      if (this.uiOpen === 'inventory') this.closePanels();
      else { if (this.uiOpen) this.closePanels(false); this.ui.invTab = 'bag'; this.openPanel('inventory'); }
    } else if (code === 'Escape' && this.uiOpen) {
      this.closePanels();
    } else if (this.uiOpen === 'loot' && (code === 'KeyE' || code === 'Escape')) {
      this.closePanels();
    } else if (this.uiOpen === 'loot' && code === 'KeyF') {
      this.ui.takeAll();
    }
  }

  private openPanel(kind: PanelKind) {
    this.uiOpen = kind;
    if (kind === 'inventory') this.ui.openInventory();
    this.input.exitLock();
    this.updatePause();
  }

  openLoot(c: Container) {
    this.ui.openLoot(c);
    this.openPanel('loot');
  }

  closePanels(relock = true) {
    this.ui.closeLoot();
    this.ui.closeInventory();
    this.uiOpen = null;
    if (relock) this.capture();
    this.updatePause();
    // the E that closed the loot window must not start a new search
    this.input.endFrame();
  }

  noise(pos: THREE.Vector3, radius: number, fromPlayer: boolean) {
    if (fromPlayer) this.player.noise = Math.max(this.player.noise, radius);
    this.zombies.hearNoise(pos, radius, fromPlayer);
  }

  useItem(entry: InvEntry) {
    const def = item(entry.id);
    if (def.repair) {
      const melee = this.combat.slots[1];
      const stats = melee ? item(melee.id).weapon : null;
      if (!melee || !stats || stats.kind !== 'melee') { this.ui.toast('Equip a melee weapon to repair it.'); return; }
      if ((melee.durability ?? 0) >= stats.durability) { this.ui.toast(`${item(melee.id).name} doesn't need repairs.`); return; }
      melee.durability = Math.min(stats.durability, (melee.durability ?? 0) + stats.durability * def.repair);
      this.ui.toast(`Repaired ${item(melee.id).name}`, '#9be37a');
    } else {
      const why = this.health.whyUseless(entry.id);
      if (why) { this.ui.toast(why); return; }
      this.health.apply(entry.id);
      this.ui.toast(`Used ${def.name}`, '#9be37a');
    }
    entry.qty--;
    if (entry.qty <= 0) this.inv.removeEntry(entry); else this.inv.onChange();
    this.sound.pickup();
  }

  /** Open the backpack on the crafting tab (from a workbench or campfire). */
  openCrafting(_station: StationKind) {
    if (this.uiOpen) this.closePanels(false);
    this.ui.invTab = 'craft';
    this.openPanel('inventory');
  }

  onPickedUp(id: string, qty: number) {
    const def = item(id);
    this.ui.feed(id, qty);
    this.sound.pickup();
    if (def.weapon) {
      const before = { ...this.combat.slots };
      this.combat.autoEquip();
      const slot = def.weapon.kind === 'melee' ? 1 : def.weapon.slot;
      if (before[slot] !== this.combat.slots[slot]) this.ui.toast(`${def.name} ready in slot ${slot}`);
    }
    if (def.carryBonus && (!this.inv.equippedPack || (item(this.inv.equippedPack).carryBonus ?? 0) < def.carryBonus)) {
      this.inv.equippedPack = def.id;
      this.ui.toast(`Wearing ${def.name}: carry limit ${this.inv.capacity} kg`, '#9be37a');
    }
    if (id === 'flashlight' && this.inv.count('flashlight') === qty) this.ui.toast('Flashlight found. Press F to toggle it.');
  }

  onZombieKilled(_z: Zombie) {
    // XP hooks arrive in Phase 6
  }

  onPlayerDeath() {
    this.loot.interrupt();
    if (this.uiOpen) this.closePanels(false);
    this.input.exitLock();
    const mins = Math.floor(this.survived / 60), secs = Math.floor(this.survived % 60);
    this.ui.showDeath(`${this.health.deathCause}<br>${this.day.label} · survived ${mins}:${secs.toString().padStart(2, '0')}<br>Zombies killed: ${this.zombies.kills}<br>Containers searched: ${this.loot.searchedCount}`);
  }

  respawn() {
    this.ui.hideDeath();
    this.health.reset();
    this.inv.entries = [];
    this.inv.equippedPack = null;
    this.combat.slots = { 1: null, 2: null, 3: null };
    this.combat.slot = 1;
    this.giveStartingKit();
    this.player.spawn(this.world.playerSpawn, Math.PI / 2);
    this.player.flashlightOn = false;
    this.cam.yaw = -Math.PI / 2;
    this.cam.pitch = -0.12;
    this.zombies.clearAround(this.world.playerSpawn, 40);
    this.survived = 0;
    this.sound.unlock();
    this.manualPause = false;
    this.capture();
    this.ui.location('Hollow Creek', 'Another try. Your friends are waiting.');
    this.vehicles.driving = null;
    this.story.onRespawn();
  }

  private giveStartingKit() {
    this.inv.add('baseball_bat', 1);
    this.inv.add('service_pistol', 1, { loaded: 12 });
    this.inv.add('ammo_pistol', 12);
    this.inv.add('bandage', 2);
    this.inv.add('bottled_water', 1);
    this.combat.autoEquip();
    this.combat.slot = 1;
  }

  private frame() {
    this.clock.update();
    const realDt = this.clock.getDelta();
    const dt = Math.min(0.05, realDt);
    if (realDt > 0) this.fps = this.fps * 0.9 + (1 / realDt) * 0.1;
    // first time on a new machine: step graphics down until it runs smoothly
    if (this.state === 'playing' && !localStorage.getItem('ls.qualityChosen')) {
      this.autoT += dt;
      if (this.autoT > 5) {
        this.autoT = 0;
        if (this.fps < 34 && this.post.quality !== 'low') {
          this.post.setQuality(this.post.quality === 'high' ? 'medium' : 'low');
          this.ui.toast(`Graphics set to ${this.post.quality} for smoother play (P to change)`);
        } else localStorage.setItem('ls.qualityChosen', '1');
      }
    }
    this.phone.update(realDt);
    if (this.state === 'menu') this.menuCamera(realDt);
    if (!this.paused) this.update(dt);
    this.updatePause();
    this.input.endFrame();
    this.post.render(this.time, this.health.hurtFlash);
  }

  private menuT = 0;
  /** Home screen backdrop: a slow, high drift over the town in late-afternoon light. */
  private menuCamera(dt: number) {
    this.menuT += Math.min(dt, 0.1);
    const a = -0.6 + this.menuT * 0.018;
    const c = this.camera;
    c.position.set(-40 + Math.cos(a) * 70, 24 + Math.sin(this.menuT * 0.05) * 2, -5 + Math.sin(a) * 70);
    c.lookAt(-45 + Math.cos(a + 0.9) * 18, 2, -5 + Math.sin(a + 0.9) * 18);
    this.sound.setListener(c.position, 0);
  }

  update(dt: number) {
    this.time += dt;
    if (!this.health.dead) this.survived += dt;
    this.day.update(dt);
    this.health.update(dt);
    this.vehicles.update(dt);
    const driving = !!this.vehicles.driving;
    this.player.update(dt);
    if (!driving) this.combat.update(dt);
    this.cam.update(dt);
    if (!driving) {
      this.loot.update(dt);
      this.interact.update(dt);
      this.build.update(dt);
    } else { this.loot.target = null; this.interact.target = null; }
    this.weather.update(dt);
    this.zombies.update(dt);
    this.survivors.update(dt);
    this.waves.update(dt);
    this.animals.update(dt);
    this.story.update(dt);
    this.effects.update(dt);
    this.world.update(dt, this.player.pos);
    if (!this.player.char) {
      if (this.health.dead) this.player.root.rotation.x = Math.min(Math.PI / 2, this.player.root.rotation.x + dt * 4);
      else this.player.root.rotation.x = 0;
    }
    this.sound.setListener(this.camera.position, this.cam.moveYaw);
    this.sound.tickEngine();
    this.ui.update(dt);
  }

  /** Hooks for automated play-testing from the browser console. */
  private exposeDebugApi() {
    const g = this;
    const api = {
      game: g,
      hold(code: string, ms: number) {
        g.input.virtualKeys.add(code);
        return new Promise((r) => setTimeout(() => { g.input.virtualKeys.delete(code); r(true); }, ms));
      },
      tap(code: string) { g.input.tap(code); },
      mouse(button: number, ms: number) {
        g.input.click(button);
        g.input.virtualButtons.add(button);
        return new Promise((r) => setTimeout(() => { g.input.virtualButtons.delete(button); r(true); }, ms));
      },
      look(dx: number, dy: number) { g.input.mouseDX += dx; g.input.mouseDY += dy; },
      teleport(x: number, z: number, camYaw?: number) {
        g.player.pos.set(x, 0, z);
        if (camYaw !== undefined) g.cam.yaw = camYaw;
      },
      face(x: number, z: number) {
        const dx = x - g.player.pos.x, dz = z - g.player.pos.z;
        g.cam.yaw = Math.atan2(-dx, -dz);
      },
      build(id: string, x: number, z: number, rot: 0 | 1 = 0) { return g.build.place(STRUCTURE[id], x, z, rot, true); },
      weather(w: 'clear' | 'cloudy' | 'rain' | 'storm') { g.weather.set(w); g.weather.dim = 0; g.weather.rain = 0; },
      story(step: number) { (g.story as unknown as { step: number }).step = step; },
      setHour(h: number) { g.day.totalHours = Math.floor(g.day.totalHours / 24) * 24 + h; },
      state() {
        return {
          pos: g.player.pos.toArray().map((v) => +v.toFixed(2)),
          health: g.health.health, stamina: +g.health.stamina.toFixed(1),
          crouching: g.player.crouching, sprinting: g.player.sprinting, grounded: g.player.grounded,
          weapon: g.combat.entry?.id ?? 'fists', ammo: g.combat.ammoText(),
          zombies: g.zombies.zombies.length, alive: g.zombies.aliveCount, kills: g.zombies.kills,
          clock: g.day.label, food: Math.round(g.health.food), water: Math.round(g.health.water), rest: Math.round(g.health.rest),
          conditions: g.health.conditions().map((c) => c.label),
          weight: +g.inv.weight.toFixed(2), capacity: g.inv.capacity, uiOpen: g.uiOpen, fps: Math.round(g.fps),
        };
      },
    };
    (window as unknown as { __ls: typeof api }).__ls = api;
  }
}
