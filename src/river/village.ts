/**
 * What the fishing is for. Wren's mother, Elin, went out on the last ferry to fetch the doctors from
 * the coast, and the flood closed the river behind her. Six chapters, three tasks each: every one gives
 * her one more way to find the way home, and what is built stays built.
 */
import * as THREE from 'three';
import { buildWorker, animateRig, FOLK, roleOf, type Rig } from '../game/characters';
import { thing } from '../game/kit';
import type { Who } from '../game/story';
import type { Vfx } from '../game/vfx';
import { mat, rbox, mergeByMaterial, part, pick, rand, damp } from '../game/util';
import { V, dressTraveller, wood } from '../forest/models';
import { windowMat } from './models';

export type TaskId =
  | 'land' | 'sell' | 'haul' | 'trout' | 'salmon' | 'pike' | 'sturgeon' | 'relic' | 'gold' | 'shoal' | 'fisher' | 'gear' | 'king';
export interface Task {
  id: TaskId;
  label: string;
  n: number;
  hint: string;
}
export interface Chapter {
  title: string;
  /** told when the chapter opens */
  intro: string;
  /** who tells the opening, and who the ending */
  by: [Who, Who];
  tasks: Task[];
  /** what a treasure chest holds while this chapter needs it */
  relic?: string;
  /** told when it is done, and what it changes for good */
  done: string;
  perk: string;
  coins: number;
  /** where the camera looks to see what was built */
  look: THREE.Vector3;
}

const DOCK_X = 5;
export const CHAPTERS: Chapter[] = [
  {
    title: 'A Hungry Village',
    by: ['tam', 'wren'],
    intro: 'Look over there, Rowan. Not one lit window. When the flood took the ferry it took the market, the bell and the road to the coast. My Elin was aboard. There are still folk in that village, and they have eaten nettles since spring. We start with supper.',
    tasks: [
      { id: 'land', label: 'LAND FISH', n: 12, hint: 'The village is hungry: land 12 fish yourself' },
      { id: 'sell', label: 'SELL FISH', n: 15, hint: 'Sell 15 fish so the traders keep coming' },
      { id: 'haul', label: 'BIG HAUL', n: 3, hint: 'Land 3 fish in one cast for a haul bonus. MORE HOOKS will help' },
    ],
    done: 'There are lights in the windows! I counted eleven. Someone waved, so I waved, and we kept on until Grandpa said my arm would fall off. If Mum is out there, she can see somebody is home now.',
    perk: 'More customers come down the road',
    coins: 50,
    look: V(3, -38),
  },
  {
    title: 'The Lost Bell',
    by: ['tam', 'tam'],
    intro: 'On foggy nights I found this landing with my eyes shut, by the bell. The flood broke it, and the pieces went into the sexton\'s chests, and the chests went into the river. They still float about. Hook them, and she will ring again.',
    relic: 'BELL PIECE',
    tasks: [
      { id: 'relic', label: 'BELL PIECES', n: 3, hint: 'Hook the floating chests: 3 hold pieces of the bell' },
      { id: 'shoal', label: 'FRENZIES', n: 2, hint: 'When a SHOAL churns the water, steer your hook into it' },
      { id: 'trout', label: 'TROUT', n: 14, hint: 'Land 14 trout. They keep a little further out' },
    ],
    done: 'Hear that? Forty years I steered by that sound. It rings by itself now when a shoal comes up the river, and nobody can tell me why. Elin would know it anywhere. If she can hear it, she knows which way is home.',
    perk: 'The bell rings, and shoals come more often',
    coins: 100,
    look: V(6, -39),
  },
  {
    title: 'Lantern Night',
    by: ['wren', 'hero'],
    intro: 'Mum used to hang lanterns right across the water, one for every person who was away. She said a golden fish came to look at them. Grandpa says that is only a story. Could you catch one? Just to show him. Then you can let it go.',
    tasks: [
      { id: 'gold', label: 'GOLDEN FISH', n: 2, hint: 'Prove Wren right: golden fish show themselves now and then. They dart away, then tire: catch them then' },
      { id: 'salmon', label: 'SALMON', n: 12, hint: 'Land 12 salmon from mid river. LONGER LINE reaches them' },
      { id: 'haul', label: 'BIG HAUL', n: 6, hint: 'Land 6 fish in one cast. A frenzy doubles your hooks' },
    ],
    done: 'Wren lit the first one herself and would not say who it was for. By midnight both banks had hung one for everybody they were missing, and the whole river shone. Tam looked at the golden fish for a long time. Then he said sorry to it.',
    perk: 'Golden fish come more often',
    coins: 200,
    look: V(0, -14),
  },
  {
    title: 'The Ferry',
    by: ['tam', 'tam'],
    intro: 'That keel you cut me is finished. What she needs now is a heart. The old ferry\'s engine, her wheel and her nameplate are still out there, down where the pike are. Bring me those and I will take the wheel again. I swore I never would.',
    relic: 'FERRY PART',
    tasks: [
      { id: 'relic', label: 'FERRY PARTS', n: 3, hint: 'Hook the floating chests: 3 hold parts of the old ferry' },
      { id: 'pike', label: 'PIKE', n: 10, hint: 'Land 10 pike. Ease off when they run' },
      { id: 'fisher', label: 'FISHERS', n: 6, hint: 'Hire 6 fishers so the landing can spare you' },
    ],
    done: 'We named her the Wren. You should have seen my granddaughter\'s face. I have crossed eleven times today, and on every one I looked downriver. Old habit. There was a letter in the last basket, Rowan. It is from the coast. It is in Elin\'s hand.',
    perk: 'The ferry brings more customers',
    coins: 500,
    look: V(DOCK_X, -22),
  },
  {
    title: 'The Dark Water',
    by: ['hero', 'wren'],
    intro: 'The letter says they are alive, all of them, waiting at the coast. No captain will bring them up in the dark. The lighthouse is out, and something huge moves in the deep channel. Tam mapped its path once, then tore the map up and threw it in. We need that map.',
    relic: 'MAP SCRAP',
    tasks: [
      { id: 'relic', label: 'MAP SCRAPS', n: 3, hint: 'Hook the floating chests: 3 hold scraps of Tam\'s map' },
      { id: 'sturgeon', label: 'STURGEON', n: 6, hint: 'Land 6 sturgeon from the deep. LONGER LINE reaches them' },
      { id: 'haul', label: 'BIG HAUL', n: 9, hint: 'Land 9 fish in one cast, in a frenzy' },
    ],
    done: 'The lighthouse is on! It goes all the way round and comes back to us. And I saw him, Rowan. A back as long as a boat, rolling over in the light. He was not scary. He looked old. He looked like he was waiting too.',
    perk: 'The light keeps thieving pike away more often',
    coins: 1200,
    look: V(-14, -39),
  },
  {
    title: 'The Old King',
    by: ['tam', 'elin'],
    intro: 'I told everyone he sank my ferry. It was not true. I was going too fast in the dark, and he was only there. My grandfather called him the Old King. He has kept that channel ever since, and no boat will pass him. Bring him to me, gently. I have something to say to him.',
    tasks: [
      { id: 'gear', label: 'READY', n: 3, hint: 'Get ready for him: LONGER LINE 3, STRONGER LINE 4 and a NET BOAT' },
      { id: 'gold', label: 'GOLDEN FISH', n: 5, hint: 'Catch 5 golden fish: Tam says the King follows them' },
      { id: 'king', label: 'OLD KING', n: 1, hint: 'Land the Old King. When he runs, let him run' },
    ],
    done: 'I saw the light first, then all the lanterns, and then I heard the bell. Someone small was running down the jetty with her arms out. They tell me you did this, Rowan, one fish at a time. Thank you for keeping a light on. We are home.',
    perk: 'Festival prices: every fish sells for 25% more',
    coins: 4000,
    look: V(-28, -24),
  },
];

const FAR = -36;
const glow = (hex: number) => new THREE.MeshBasicMaterial({ color: hex });

export class Village {
  private folk: { rig: Rig; x: number; z: number; st: { walk: number; amt: number }; t: number; face: number }[] = [];
  private bell: THREE.Object3D | null = null;
  private ringT = 0;
  private ferry: { g: THREE.Group; z: number; dir: number; wait: number } | null = null;
  private beam: THREE.Object3D | null = null;
  private party = 0;
  private boomT = 0;

  private birds: { g: THREE.Object3D; p: THREE.Vector3; yaw: number; want: number; t: number }[] = [];
  private floats: THREE.Object3D[] = [];
  private ship: THREE.Object3D | null = null;

  constructor(private scene: THREE.Scene, private vfx: Vfx, private boom: () => void) {
    // Tam and Wren keep watch by the landing from the first day
    this.stand('tam', 3.3, -5.6, 2.9);
    this.stand('wren', 4.2, -6.0, 3.3);
    // ducks and geese that mind their own business
    for (let i = 0; i < 8; i++) {
      const g = thing(i % 3 === 2 ? 'goose' : 'duck');
      if (!g) break;
      scene.add(g);
      this.birds.push({ g, p: V(rand(-26, 26), rand(-20, -10)), yaw: rand(0, 6), want: rand(0, 6), t: 0 });
    }
    for (const [x, z] of [[-30, -17], [-31, -29], [31, -28], [38, -16]]) this.set('ocean_buoy', x, -0.75, z, 0, 0.8) && this.floats.push(scene.children[scene.children.length - 1]);
    // the landing's clutter
    this.set('lifebuoy', 1.32, 0.35, -9.2, Math.PI / 2, 0.8);
    this.set('wooden_bucket_01', -1.9, 0, -6.4, 0.6);
    this.set('wicker_basket_01', -2.7, 0, -6.5, 1.1, 1.5);
    for (const [x, z] of [[-13, 21.6], [-12.1, 21.9], [-12.6, 22.5], [17, 21.8], [17.9, 21.9]]) this.set('wine_barrel_01', x, 0, z, x);
    for (const [x, z, r] of [[-10.2, 21.9, 0.3], [-9.2, 22.3, 1.2], [19.4, 22, 0.2], [28, 21.8, 1.4]]) this.set('wooden_crate_01', x, 0, z, r, 1.2);
    this.set('wooden_picnic_table', -4.5, 0, 22.2, 1.5);
    for (const x of [-19, 7, 24, 41]) this.set('street_lamp_01', x, 0, 21.6, 0);
    for (const [x, z, r, k] of [[-37, -6.4, 0, 1.5], [-23.5, -5.9, 2, 0.8], [36.5, -6.2, 1, 1.3], [44, -5.6, 4, 1.8], [-27, FAR - 1, 3, 1.6], [20, FAR - 0.8, 1, 1.2], [36, FAR - 1.4, 5, 2]]) this.set('boulder_01', x, -0.25, z, r, k);
  }

  private set(name: string, x: number, y: number, z: number, turn = 0, size = 1) {
    const g = thing(name, x, y, z, turn, size);
    if (g) this.scene.add(g);
    return !!g;
  }

  /** somebody who stays where they are, and turns to look about */
  stand(who: string, x: number, z: number, face: number) {
    const rig = buildWorker(roleOf(who));
    rig.root.position.set(x, 0, z);
    rig.root.rotation.y = face;
    this.scene.add(rig.root);
    this.folk.push({ rig, x, z, st: { walk: 0, amt: 0 }, t: rand(0, 6), face });
  }

  build(i: number, instant: boolean) {
    [() => this.lights(), () => this.tower(), () => this.lanterns(), () => this.sail(), () => this.lighthouse(), () => this.festival(instant)][i]?.();
  }

  ring() {
    if (this.bell) this.ringT = 3.5;
    return !!this.bell;
  }

  private lights() {
    windowMat.color.set(0xffe2a0);
    windowMat.emissive.set(0xffb840);
    windowMat.emissiveIntensity = 1.1;
    const lamp = glow(0xffe2a0);
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const x = -22 + i * 6.4;
      part(rbox(0.12, 2.3, 0.12, 0.02), mat(0x2e3440, 0.7), x, 1.15, FAR - 1.6, g);
      part(new THREE.SphereGeometry(0.24, 10, 8), lamp, x, 2.4, FAR - 1.6, g).castShadow = false;
    }
    mergeByMaterial(g);
    this.scene.add(g);
    for (const [x, z] of [[-1.5, -37.6], [2.2, -37.4], [3.3, -37.9], [8, -37.5]]) {
      const rig = buildWorker(FOLK);
      dressTraveller(rig);
      rig.root.position.set(x, 0, z);
      this.scene.add(rig.root);
      this.folk.push({ rig, x, z, st: { walk: 0, amt: 0 }, t: rand(0, 6), face: 0 });
    }
  }

  private tower() {
    const g = new THREE.Group();
    for (const x of [-1, 1]) for (const z of [-1, 1]) part(rbox(0.24, 5, 0.24, 0.03), wood(), x, 2.5, z, g);
    for (const y of [1.6, 3.4]) for (const z of [-1, 1]) part(rbox(2.2, 0.18, 0.14, 0.02), wood(), 0, y, z, g);
    part(new THREE.ConeGeometry(2.1, 1.7, 4).rotateY(Math.PI / 4), mat(0x9a4a3a, 0.85), 0, 5.8, 0, g);
    mergeByMaterial(g);
    const bell = new THREE.Group();
    part(new THREE.CylinderGeometry(0.3, 0.75, 1.1, 16).translate(0, -0.65, 0), mat(0xe0b040, 0.25, 0.85), 0, 0, 0, bell);
    bell.position.y = 5;
    g.add(bell);
    this.bell = bell;
    g.position.set(6, 0, FAR - 4);
    this.scene.add(g);
    this.ringT = 4;
  }

  private lanterns() {
    const g = new THREE.Group();
    const cols = [0xffc860, 0xff8a5a, 0xffe2a0].map(glow);
    const run = (a: THREE.Vector3, b: THREE.Vector3) => {
      const n = Math.round(a.distanceTo(b) / 1.3);
      for (let i = 1; i < n; i++) {
        const u = i / n, p = a.clone().lerp(b, u);
        part(new THREE.SphereGeometry(0.17, 8, 6), cols[i % 3], p.x, p.y - Math.sin(u * Math.PI) * 0.8, p.z, g).castShadow = false;
      }
    };
    const pole = (x: number, z: number) => {
      part(rbox(0.13, 3.4, 0.13, 0.02), wood(), x, 1.7, z, g);
      return new THREE.Vector3(x, 3.4, z);
    };
    // along our bank, down the jetty, and all the way along theirs
    const near = [-32, -22, -11, -2.6, 2.6, 13.5, 20.5, 27.5].map((x) => pole(x, -7.4));
    for (let i = 1; i < near.length; i++) run(near[i - 1], near[i]);
    for (const x of [-1.25, 1.25]) run(new THREE.Vector3(x * 2, 3.4, -7.4), pole(x, -12.9));
    const far = Array.from({ length: 8 }, (_, i) => pole(-24 + i * 7.6, FAR - 0.9));
    for (let i = 1; i < far.length; i++) run(far[i - 1], far[i]);
    mergeByMaterial(g);
    this.scene.add(g);
  }

  private sail() {
    const g = new THREE.Group();
    part(rbox(2.9, 0.45, 4.8, 0.12), mat(0x2f6fa5, 0.5), 0, 0.1, 0, g);
    part(rbox(2.6, 0.08, 4.5, 0.02), wood(), 0, 0.36, 0, g);
    for (const x of [-1.3, 1.3]) part(rbox(0.07, 0.6, 4.4, 0.02), mat(0xf0ece0, 0.7), x, 0.75, 0, g);
    part(rbox(1.2, 1.5, 1.1, 0.05), mat(0xf0ece0, 0.7), 0, 1.15, 0, g);
    part(rbox(1.5, 0.12, 1.4, 0.03), mat(0xc8452f, 0.6), 0, 1.96, 0, g);
    part(new THREE.CylinderGeometry(0.16, 0.18, 0.9, 10), mat(0x2e3440, 0.6), 0, 2.4, 0, g);
    mergeByMaterial(g);
    for (const [x, z] of [[-0.7, 1.5], [0.6, 1.7], [0.5, -1.6]]) {
      const rig = buildWorker(FOLK);
      dressTraveller(rig);
      animateRig(rig, { walk: 0, amt: 0 }, 0, 3, false, 0.05);
      rig.root.position.set(x, 0.4, z);
      g.add(rig.root);
    }
    const dock = new THREE.Group();
    part(rbox(2.6, 0.12, 1.8, 0.02), wood(), DOCK_X, -0.04, -7.7, dock);
    part(rbox(2.6, 0.12, 1.8, 0.02), wood(), DOCK_X, -0.04, FAR + 0.7, dock);
    this.scene.add(g, dock);
    this.ferry = { g, z: -24, dir: 1, wait: 0 };
  }

  private lighthouse() {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const r = 1.5 - i * 0.16;
      part(new THREE.CylinderGeometry(r - 0.16, r, 1.6, 18), mat(i % 2 ? 0xc8452f : 0xf2efe6, 0.8), 0, 0.8 + i * 1.6, 0, g);
    }
    part(new THREE.CylinderGeometry(1.1, 1.1, 0.16, 18), mat(0x2e3440, 0.6), 0, 8.05, 0, g);
    part(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 12), glow(0xfff0b0), 0, 8.6, 0, g).castShadow = false;
    part(new THREE.ConeGeometry(0.95, 0.9, 18), mat(0xc8452f, 0.7), 0, 9.5, 0, g);
    mergeByMaterial(g);
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(2.4, 26, 16, 1, true).rotateZ(Math.PI / 2).translate(13, 0, 0),
      new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 8.6;
    beam.scale.x = -1;
    this.beam = new THREE.Group().add(beam);
    g.add(this.beam);
    g.position.set(-14, 0, FAR - 3.4);
    this.scene.add(g);
  }

  private festival(instant: boolean) {
    this.party = instant ? 1 : 26;
    // the ship from the coast, and Elin, home
    const ship = thing('dutch_ship_medium', instant ? -32 : -64, -0.9, -26, 0, 0.55);
    if (ship) {
      this.scene.add(ship);
      this.ship = ship;
    }
    this.stand('elin', 4.9, -5.5, 3.6);
  }

  update(dt: number, time: number, busy: (z: number) => boolean) {
    for (const f of this.folk) {
      f.t += dt;
      // they shuffle about, and hop when there is something to celebrate
      const joy = this.party > 1 || this.ringT > 0;
      animateRig(f.rig, f.st, 0, 3, false, dt);
      f.rig.root.position.y = joy ? Math.abs(Math.sin(f.t * 6)) * 0.35 : 0;
      f.rig.root.rotation.y = f.face + Math.sin(f.t * 0.5) * 0.35;
    }
    for (const b of this.birds) {
      b.t -= dt;
      if (b.t <= 0) {
        b.t = rand(3, 8);
        b.want = Math.atan2(rand(-26, 26) - b.p.x, rand(-22, -9.5) - b.p.z);
      }
      b.yaw += Math.atan2(Math.sin(b.want - b.yaw), Math.cos(b.want - b.yaw)) * Math.min(1, dt * 1.2);
      b.p.x += Math.sin(b.yaw) * 0.45 * dt;
      b.p.z = Math.min(-8.6, Math.max(FAR + 2, b.p.z + Math.cos(b.yaw) * 0.45 * dt));
      b.g.position.set(b.p.x, -0.42 + Math.sin(time * 2 + b.p.x) * 0.02, b.p.z);
      b.g.rotation.y = b.yaw;
    }
    this.floats.forEach((g, i) => g.rotation.set(Math.sin(time * 0.9 + i) * 0.09, 0, Math.cos(time * 1.1 + i) * 0.09));
    if (this.ship) {
      this.ship.position.x = damp(this.ship.position.x, -32, 0.35, dt);
      this.ship.rotation.x = Math.sin(time * 0.6) * 0.02;
    }
    if (this.bell) {
      this.ringT -= dt;
      this.bell.rotation.z = damp(this.bell.rotation.z, this.ringT > 0 ? Math.sin(time * 6) * 0.6 : 0, 8, dt);
    }
    if (this.beam) this.beam.rotation.y = time * 0.5;
    const F = this.ferry;
    if (F) {
      if (F.wait > 0) F.wait -= dt;
      else if (!busy(F.z + F.dir * 3.4)) {
        F.z += F.dir * 2.1 * dt;
        if (Math.random() < dt * 3) this.vfx.splash(DOCK_X + rand(-1, 1), F.z - F.dir * 2.6, 0.7);
        if (F.z > -11.2 || F.z < FAR + 4) {
          F.dir *= -1;
          F.z = Math.max(FAR + 4, Math.min(-11.2, F.z));
          F.wait = 6;
        }
      }
      F.g.position.set(DOCK_X, -0.2 + Math.sin(time * 1.2) * 0.05, F.z);
    }
    if (this.party > 0) {
      if (this.party > 1) this.party = Math.max(1, this.party - dt);
      this.boomT -= dt;
      if (this.boomT <= 0) {
        this.boomT = this.party > 1 ? rand(0.25, 0.6) : rand(5, 9);
        const at = new THREE.Vector3(rand(-32, 14), rand(4, 8), FAR + rand(-3, 8));
        for (let i = 0; i < 3; i++) this.vfx.sparks(at, 16, rand(4, 8), pick([0xff5a5a, 0xffd25a, 0x6ad0ff, 0x8fe07a, 0xd08aff]));
        if (this.party > 1) this.boom();
      }
    }
  }
}

/** a small iron-bound chest that bobs in the river */
export function buildChest() {
  const real = thing('treasure_chest', 0, -0.12, 0, 0, 1.15);
  if (real) return new THREE.Group().add(real);
  const g = new THREE.Group();
  part(rbox(1.0, 0.5, 0.66, 0.05), mat(0x7a4a22, 0.8), 0, 0.2, 0, g);
  part(new THREE.CylinderGeometry(0.33, 0.33, 1.0, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), mat(0x8a5a2a, 0.8), 0, 0.45, 0, g);
  for (const x of [-0.36, 0.36]) part(rbox(0.1, 0.62, 0.72, 0.02), mat(0xe0b040, 0.3, 0.8), x, 0.27, 0, g);
  part(rbox(0.18, 0.22, 0.08, 0.02), mat(0xe0b040, 0.3, 0.8), 0, 0.4, 0.35, g);
  mergeByMaterial(g);
  return g;
}
