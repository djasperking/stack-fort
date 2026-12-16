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
import { UIManager } from './ui/UIManager';
import { item } from './data/items';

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

    // overcast late-afternoon mood
    const fogColor = 0x6d777a;
    this.scene.background = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(fogColor, 0.0135);
    this.scene.add(new THREE.HemisphereLight(0xaab8c0, 0x3a3226, 1.25));
    this.sun = new THREE.DirectionalLight(0xffd6a8, 1.9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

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
    this.inv.onChange = () => this.ui.renderInventory();

    this.player.spawn(this.world.playerSpawn, Math.PI / 2);
    this.giveStartingKit();
    this.zombies.spawnInitial();

    this.input.onKey = (code) => this.onKey(code);
    this.input.onLockChange = () => this.updatePause();
    document.getElementById('start-btn')!.addEventListener('click', () => this.start());
    document.getElementById('resume-btn')!.addEventListener('click', () => { this.sound.unlock(); this.input.requestLock(); });
    document.getElementById('respawn-btn')!.addEventListener('click', () => this.respawn());
    this.renderer.domElement.addEventListener('click', () => {
      if (this.state === 'playing' && !this.uiOpen && !this.health.dead) this.input.requestLock();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.exposeDebugApi();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.sound.unlock();
    this.state = 'playing';
    this.ui.hideStart();
    this.ui.showHud(true);
    this.input.requestLock();
    this.ui.location('Hollow Creek', 'Outskirts · scavenge, stay quiet, survive');
  }

  get paused(): boolean {
    return this.state !== 'playing' || (!this.debug && !this.input.locked && !this.uiOpen && !this.health.dead);
  }

  private updatePause() {
    this.ui.showPause(this.state === 'playing' && this.paused);
  }

  private onKey(code: string) {
    if (this.state !== 'playing' || this.health.dead) return;
    if (code === 'Tab') {
      if (this.uiOpen === 'inventory') this.closePanels();
      else { if (this.uiOpen) this.closePanels(false); this.openPanel('inventory'); }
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
    if (relock) this.input.requestLock();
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
    if (!def.heal && !def.staminaBoost) return;
    const needHeal = def.heal && this.health.health < this.health.maxHealth;
    const needSt = def.staminaBoost && this.health.stamina < this.health.maxStamina - 5;
    if (!needHeal && !needSt) { this.ui.toast(`You don't need ${def.name} right now.`); return; }
    if (def.heal) this.health.heal(def.heal);
    if (def.staminaBoost) this.health.restoreStamina(def.staminaBoost);
    entry.qty--;
    if (entry.qty <= 0) this.inv.removeEntry(entry); else this.inv.onChange();
    this.sound.pickup();
    this.ui.toast(`Used ${def.name}`, '#9be37a');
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
    this.ui.showDeath(`Survived ${mins}:${secs.toString().padStart(2, '0')}<br>Zombies killed: ${this.zombies.kills}<br>Containers searched: ${this.loot.searchedCount}`);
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
    this.input.requestLock();
    this.ui.location('Hollow Creek', 'Another survivor tries their luck');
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
    const dt = Math.min(0.05, this.clock.getDelta());
    if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    if (!this.paused) this.update(dt);
    this.input.endFrame();
    this.renderer.render(this.scene, this.camera);
  }

  update(dt: number) {
    this.time += dt;
    if (!this.health.dead) this.survived += dt;
    this.health.update(dt);
    this.player.update(dt);
    this.combat.update(dt);
    this.cam.update(dt);
    this.loot.update(dt);
    this.zombies.update(dt);
    this.effects.update(dt);
    this.world.update(dt, this.player.pos);
    if (this.health.dead) this.player.model.root.rotation.x = Math.min(Math.PI / 2, this.player.model.root.rotation.x + dt * 4);
    else this.player.model.root.rotation.x = 0;
    // keep the sun's shadow box centred on the player
    const p = this.player.pos;
    this.sun.position.set(p.x - 30, 55, p.z + 22);
    this.sun.target.position.set(p.x, 0, p.z);
    this.sound.setListener(this.camera.position, this.cam.yaw);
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
      state() {
        return {
          pos: g.player.pos.toArray().map((v) => +v.toFixed(2)),
          health: g.health.health, stamina: +g.health.stamina.toFixed(1),
          crouching: g.player.crouching, sprinting: g.player.sprinting, grounded: g.player.grounded,
          weapon: g.combat.entry?.id ?? 'fists', ammo: g.combat.ammoText(),
          zombies: g.zombies.zombies.length, alive: g.zombies.aliveCount, kills: g.zombies.kills,
          weight: +g.inv.weight.toFixed(2), capacity: g.inv.capacity, uiOpen: g.uiOpen, fps: Math.round(g.fps),
        };
      },
    };
    (window as unknown as { __ls: typeof api }).__ls = api;
  }
}
