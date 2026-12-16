// Packs the CC0 Quaternius animations the game uses into public/assets/chars/anims.json.
// Rotation tracks only (plus pelvis height), finger and scale tracks dropped, values rounded.
import fs from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
globalThis.self = globalThis; globalThis.window = globalThis;
const D = '.downloads';
const ab = (p) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const UAL1 = { Idle_Loop: 'idle', Walk_Loop: 'walk', Jog_Fwd_Loop: 'jog', Sprint_Loop: 'sprint', Crouch_Idle_Loop: 'crouchIdle', Crouch_Fwd_Loop: 'crouchWalk',
  Jump_Start: 'jumpStart', Jump_Loop: 'jumpLoop', Jump_Land: 'jumpLand', Pistol_Idle_Loop: 'pistolIdle', Pistol_Aim_Neutral: 'pistolAim', Pistol_Shoot: 'pistolShoot',
  Pistol_Reload: 'pistolReload', Punch_Jab: 'punch', Sword_Attack: 'swing', Sword_Idle: 'meleeIdle', Hit_Chest: 'hitChest', Hit_Head: 'hitHead', Death01: 'death',
  Interact: 'interact', PickUp_Table: 'pickup', Fixing_Kneeling: 'kneel', Driving_Loop: 'drive', Sitting_Idle_Loop: 'sit', Idle_Talking_Loop: 'talk' };
const UAL2 = { Zombie_Idle_Loop: 'zIdle', Zombie_Walk_Fwd_Loop: 'zWalk', Zombie_Scratch: 'zAttack', Hit_Knockback: 'knockback', Consume: 'consume',
  Melee_Hook: 'hook', Sword_Regular_A: 'swingA', Sword_Regular_B: 'swingB', Chest_Open: 'chestOpen', Walk_Carry_Loop: 'carry', TreeChopping_Loop: 'chop', Idle_FoldArms_Loop: 'armsFolded', Idle_Rail_Call: 'call', OverhandThrow: 'throw' };
const keep = (n) => !/(index|middle|pinky|ring|thumb)_0[2-4]|leaf|_end_|\.scale$/.test(n) && (/\.quaternion$/.test(n) || /^pelvis\.position$/.test(n));
const out = {};
const add = (clip, name) => {
  const tracks = clip.tracks.filter((t) => keep(t.name)).map((t) => {
    const r = t.name.endsWith('position') ? 1000 : 10000;
    return { n: t.name, t: Array.from(t.times, (v) => Math.round(v * 1000) / 1000), v: Array.from(t.values, (v) => Math.round(v * r) / r) };
  });
  out[name] = { d: +clip.duration.toFixed(3), tracks };
};
const fbx = new FBXLoader().parse(ab(`${D}/ual1/Animation Library[Standard]/Unreal Engine/AL_Standard.fbx`), '');
for (const c of fbx.animations) { const k = c.name.replace('Rig|', ''); if (UAL1[k]) add(c, UAL1[k]); }
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab(`${D}/ual2/Universal Animation Library 2 [Standard]/Unreal-Godot/UAL2_Standard.glb`), '', res, rej));
for (const c of gltf.animations) if (UAL2[c.name]) add(c, UAL2[c.name]);
fs.mkdirSync('public/assets/chars', { recursive: true });
fs.writeFileSync('public/assets/chars/anims.json', JSON.stringify(out));
console.log(Object.keys(out).length, 'clips', (fs.statSync('public/assets/chars/anims.json').size / 1024 | 0) + ' KB', 'missing:', [...Object.values(UAL1), ...Object.values(UAL2)].filter((k) => !out[k]));
