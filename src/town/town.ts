/**
 * Lantern Ford: the town game. You are the mayor, looking down on a small walled town with a river through it,
 * a great forest beside it and the dead outside. You lay streets, homes, wells, gardens, markets and parks;
 * families drive in when there is somewhere worth living, and go about their days.
 *
 * They work in the town's own timber and fish businesses (works.ts), which pay for everything else.
 *
 * The dead come for them by night, every other night; guards and menders hold the wall (siege.ts).
 *
 * As it grows it wants a school, a clinic and buses (buses.ts), taller homes and a proper market hall.
 *
 * From 60 people it elects a council (council.ts), which votes on laws and big plans; a finance team keeps the books.
 * The last of the big plans is the Great Lantern, and the last of the story is the night everything outside sees it.
 */
import * as THREE from 'three';
import { PHONE, SHADOW } from '../game/device';
import type { Stage } from '../game/stage';
import { Batcher } from '../game/batch';
import { Vfx } from '../game/vfx';
import { clamp, damp, easeOutBack, lerp, pick, rand } from '../game/util';
import { Tag, V } from '../forest/models';
import type { Who } from '../game/story';
import { ALL_GOODS, BRIDGE_COST, CELL, DAY, GATE, GOODS, GROWN, GROWN_LATE, H, HALF_X, HALF_Z, HALL_COST, HALL_SERVES, LEARNED, NEEDS, Plan, RATES, ROAD_COST, SCHOOL_AGE, SPEC, TITLES, W, WAGE, armed, RANK, troops, at, cellAt, cx, cz, grown, idx, priceOf, riverX, wet, type Building, type Kind, type Need } from './plan';
import { Land } from './land';
import { Works } from './works';
import { Buses } from './buses';
import { COUNCIL_AT, Council, type Host } from './council';
import { LIGHT } from './landmarks';
import { Siege, type SavedSiege } from './siege';
import { LEVELS, PIECES, SIDES } from './wall';
import { Folk, Outside, PEOPLE, doorOf, family, someone, type Agent } from './folk';
import { glass, lampGlass, model, rubble } from './models';
import { PARTY, PLACES, Scouts, tale, type Find, type SavedScouts } from './scouts';
import { Desk, safe, type Tool } from './ui';

const SAVE = location.search.includes('debug') ? 'sf.town.debug' : 'sf.town';
/** the hour the first morning starts, and what the town chest holds */
const MORNING = 7.5, START = 900;
const HALL = idx(8, 10);

/** the day's accounts */
const LINES = ['taxes', 'timber', 'fish', 'market', 'wages', 'upkeep', 'fares', 'council'] as const;
type Books = Record<(typeof LINES)[number], number>;
const clean = (): Books => ({ taxes: 0, timber: 0, fish: 0, market: 0, wages: 0, upkeep: 0, fares: 0, council: 0 });

/** a camp is not worth building with fewer trees than this around it */
const TREES = 10;
/** coins to put a stretch of wall or a broken building right at once, for each hundredth of the damage */
const PATCH = 0.7, REBUILD = 0.004, ARROWS = 250, RIFLES = 700;
/** coins for one more bus, and how many people a town needs before it may build flats */
const BUS = 350, FLATS_AT = 60;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const works = (t: Town, k: Kind) => t.plan.list.filter((b) => b.kind === k && b.linked).length;

interface Goal { id: string; tool?: Kind; text: string; why?: string; done: (t: Town) => number; coins: number; story?: [string, string, string, Who] }
const homes = (t: Town) => t.plan.list.filter((b) => SPEC[b.kind].beds && b.linked);
/** the mayor's first jobs; `done` runs from 0 to 1 */
const GOALS: Goal[] = [
  { id: 'homes', tool: 'cottage', text: 'Build 3 cottages beside the road', why: 'Families move in, and every one of them pays taxes', done: (t) => homes(t).length / 3, coins: 150, story: ['The first week', 'Three Doors', 'Three doors that close, Rowan. You should have heard them last night, opening and shutting them, just to hear the latch. Now they will be wanting water.', 'tam'] },
  { id: 'well', tool: 'well', text: 'Dig a well near the homes', why: 'Nobody stays long without clean water', done: (t) => t.plan.count('well'), coins: 100 },
  { id: 'garden', tool: 'garden', text: 'Plant a vegetable garden by the road', why: 'Food for the families on their way here', done: (t) => t.plan.count('garden'), coins: 150 },
  { id: 'camp', tool: 'camp', text: 'Build a lumber camp by a road near the trees', why: 'Your first business: it cuts logs, and lorries buy them', done: (t) => works(t, 'camp'), coins: 350, story: ['Work to do', 'Listen to That', 'Hear it? Axes. Proper work, with a wage at the end of the day. I went round this morning and nobody was sitting on their doorstep. Give them a saw next, Rowan. Planks are worth a lot more than logs.', 'wren'] },
  { id: 'mill', tool: 'mill', text: 'Build a sawmill to turn the logs into planks', why: 'A plank sells for more than twice as much as a log', done: (t) => works(t, 'mill'), coins: 350 },
  { id: 'homes6', tool: 'cottage', text: 'Build 3 more cottages, for the people who will work', why: 'More people means more workers and more taxes', done: (t) => homes(t).length / 6, coins: 400 },
  { id: 'market', tool: 'market', text: 'Open a market for the town', why: 'Every visit puts a coin in the town chest', done: (t) => t.plan.count('market'), coins: 300 },
  { id: 'post', tool: 'post', text: 'Build a guard post near the wall, by the homes', why: 'The dead will find this place. Be ready for them', done: (t) => works(t, 'post'), coins: 600, story: ['On the wall', 'Three Good Archers', 'I have three who can hit a bucket at forty paces, and a platform to stand them on. It is a start. They sleep by day, so tell the children to be quiet near their doors. When the red mark shows on the wall, that is where the dead will come.', 'archer'] },
  { id: 'p12', text: 'Welcome 12 people to town', done: (t) => t.plan.people / 12, coins: 150, story: ['Word gets round', 'We Counted Twice', 'Twelve! We counted twice because Bo kept moving. Somebody asked me who the mayor is, and I said it is Rowan, and they said, is Rowan any good? I said we will see.', 'wren'] },
  { id: 'sold', text: 'Earn 100 coins from sales in one day', done: (t) => t.sales / 100, coins: 200 },
  { id: 'held', text: 'Hold the wall through a night attack', done: (t) => t.siege.held, coins: 500, story: ['Morning', 'Still Here', 'They came, and we are still here. I walked the whole wall at first light and counted the logs. People had left bread at the foot of the guard post. Nobody said who. More will come, Rowan, and stronger. But last night they learned that we are not easy.', 'archer'] },
  { id: 'scout', text: 'Send the scouts out to look for supplies: tap Scouts', done: (t) => (t.scouts.trips ? 1 : 0), coins: 200 },
  { id: 'park', tool: 'park', text: 'Make a park near the homes', done: (t) => t.plan.count('park'), coins: 150 },
  { id: 'bridge', text: 'Bridge the river: drag a road across it, and build a home on the far bank', done: (t) => t.plan.list.filter((b) => SPEC[b.kind].beds && b.linked && at(b.k).x > riverX(at(b.k).z)).length, coins: 300, story: ['Over the water', 'The Far Bank', 'I carried people over this river for forty years, and today I walked it. Did not get my boots wet. I am not sure how I feel about it. Come and stand on it with me.', 'tam'] },
  { id: 'barracks', tool: 'barracks', text: 'Build a barracks, to have soldiers in the streets', done: (t) => works(t, 'barracks'), coins: 300 },
  { id: 'yard', tool: 'yard', text: "Build a menders' yard to keep the wall in repair", done: (t) => works(t, 'yard'), coins: 300 },
  { id: 'dock', tool: 'dock', text: 'Build a fishing dock on the river bank', done: (t) => works(t, 'dock'), coins: 200, story: ['The river again', 'Boats on the Water', 'I thought I had seen the last boat on this river. This morning I untied one. The young ones asked me what to do if they fell in. I said, get wet. We will want a smokehouse, or the catch sells for next to nothing.', 'tam'] },
  { id: 'smoke', tool: 'smoke', text: 'Build a smokehouse for the catch', done: (t) => works(t, 'smoke'), coins: 250 },
  { id: 'depot', tool: 'depot', text: 'Open a trading post, so the big lorries come', done: (t) => works(t, 'depot'), coins: 300, story: ['The first big lorry', 'Somebody Out There', 'A driver from Harrow leaned out of the cab and asked for forty planks, as if it were an ordinary day. There are other towns, Rowan. They are building too. And now they know our name.', 'elin'] },
  { id: 'slain', text: 'Bring down a giant. They come at any hour', done: (t) => t.siege.slain, coins: 600, story: ['It fell over', 'Bigger Than the Shed', 'I saw it from the window. It was bigger than the shed. The soldiers stood in the road in front of our house and did not move, and it came all the way up the street, and then it fell over. The ground jumped. I have decided I am going to be a soldier. Or drive the bus.', 'wren'] },
  { id: 's500', text: 'Earn 500 coins from sales in one day', done: (t) => t.sales / 500, coins: 400 },
  { id: 'p40', text: 'Grow to 40 people', done: (t) => t.plan.people / 40, coins: 400, story: ['From the wall', 'They Can Smell Supper', 'Forty people cook a lot of supper. I count more of the dead along the logs every evening, and they lean on them now. The wall will hold for a while, Mayor. A while is not the same as always.', 'archer'] },
  { id: 'nest', tool: 'nest', text: 'Build a sniper tower. Snipers see half the town and go for the biggest first', done: (t) => works(t, 'nest'), coins: 400 },
  { id: 'base', tool: 'base', text: 'Build an army base, for soldiers in armour', done: (t) => works(t, 'base'), coins: 700, story: ['Boots on the road', 'Real Ones This Time', 'Six of them came down from Coldwater with their own armour and their own kettle. They looked at my archers, and my archers looked at them, and then somebody passed the kettle round. I will sleep tonight, Mayor. First time in a while.', 'archer'] },
  { id: 'happy', text: 'Make 40 people at least 85% happy', done: (t) => Math.min(t.plan.people / 40, t.plan.happy / 85), coins: 400 },
  { id: 'school', tool: 'school', text: 'Build a school near the homes', done: (t) => works(t, 'school'), coins: 500, story: ['The first bell', 'Twenty Pairs of Boots', 'I rang the bell myself this morning. Twenty pairs of boots came up the road, and one goat. Half of them have never held a pencil. By spring they will be reading the notices to their parents. Teach them well, Rowan. Everything we build, they get to keep.', 'elin'] },
  { id: 'clinic', tool: 'clinic', text: 'Open a clinic, so the ill see a doctor', done: (t) => works(t, 'clinic'), coins: 500, story: ['A door with a green cross', 'A Clean Room', 'One clean room, two beds, and a woman from Harrow who knows what she is doing. Old Silas walked in this morning holding his back and walked out again standing up straight. I have carried people miles for less than that.', 'tam'] },
  { id: 'pupils', text: 'Have 12 children at school', done: (t) => t.plan.pupils / 12, coins: 400 },
  { id: 'bus', tool: 'garage', text: 'Build a bus garage, and a bus stop by the homes', done: (t) => (works(t, 'garage') ? 0.5 : 0) + (works(t, 'stop') ? 0.5 : 0), coins: 500, story: ['All aboard', 'The Number One', 'It is red, it is loud, and it is only ever a little bit late. I rode it all the way round, twice. People wave at it! Put a stop near the far homes and another by the school, and nobody has to walk across town in the rain.', 'wren'] },
  { id: 'rides', text: 'Give 50 bus rides', done: (t) => t.buses.rides / 50, coins: 600 },
  { id: 'p80', text: 'Grow to 80 people', done: (t) => t.plan.people / 80, coins: 1000, story: ['Lantern Ford', 'A Real Town', 'Eighty people, and I do not know all their names any more. That is what makes it a town. They have a school and a doctor and a bus, and now they are asking for a say in things. So would I, I think. Soon we will have to give them one.', 'hero'] },
  { id: 'council', text: 'Give the town a council: tap Council and call the first election', done: (t) => (t.council.open ? 1 : t.council.poll >= 0 ? 0.5 : 0), coins: 800, story: ['The first council', 'Five Chairs', 'I put out five chairs, and then I sat in every one of them to see what it was like. They argued about ducks for an hour. It was wonderful, Rowan. Nobody has argued about ducks since before the bell stopped.', 'elin'] },
  { id: 'law', text: 'Get a law through the council', done: (t) => t.council.laws.length, coins: 500 },
  { id: 'team', text: 'Hire a finance team: Council, then Finance', done: (t) => t.council.seated / 3, coins: 800, story: ['The counting room', 'It Adds Up', 'You were keeping the town money in a boot, Rowan. I am not cross. I am only saying that there is now a ledger, and a person whose whole job is the ledger, and that the boot is yours again.', 'tam'] },
  { id: 's1500', text: 'Earn 1,500 coins from sales in one day', done: (t) => t.sales / 1500, coins: 1500 },
  { id: 'brace', text: 'Brace the whole wall: tap the wall to see how', done: (t) => t.siege.level, coins: 500 },
  { id: 'hall', text: 'Tap a market and build a market hall over it', done: (t) => t.plan.list.filter((b) => b.kind === 'market' && b.level).length, coins: 600 },
  { id: 'flats', text: 'Tap a family house and turn it into town flats', done: (t) => t.plan.count('flats'), coins: 600 },
  { id: 'tower', text: 'Build a water tower: Council, then Big plans', done: (t) => t.council.built('tower') ? 1 : 0, coins: 800 },
  { id: 'kept', text: 'Keep a promise you made before an election', done: (t) => t.council.keptAll, coins: 1000 },
  { id: 'held8', text: 'Hold the wall through 8 night attacks', done: (t) => t.siege.held / 8, coins: 2000, story: ['Eight nights', 'The Lamps Stayed Lit', 'I used to lie awake and listen to them. Last night I slept, Rowan. All the way through. When I woke up the lamps were still lit and someone was singing on the wall. I think that is what safe sounds like.', 'elin'] },
  { id: 'tall', text: 'Bring down The Leveller. Its wounds stay with it from one visit to the next', done: (t) => t.siege.felled, coins: 3000 },
  { id: 'learn', text: 'Teach the town: reach 60% learning', done: (t) => t.plan.learn / 0.6, coins: 1500 },
  { id: 'power', text: 'Build a power house: Council, then Big plans', done: (t) => t.council.built('power') ? 1 : 0, coins: 1500, story: ['A switch on the wall', 'Click', 'There is a switch, and you press it, and there is a light. I pressed it forty-one times. Then I was asked to stop. Mum says that when she was my age nobody even noticed it.', 'wren'] },
  { id: 'stage', text: 'Build a theatre: Council, then Big plans', done: (t) => t.council.built('stage') ? 1 : 0, coins: 1500 },
  { id: 'lantern', text: 'Build the Great Lantern: Council, then Big plans', done: (t) => t.council.built('lantern') ? 1 : 0, coins: 1000, story: ['The Great Lantern', 'Where There Is a Light', 'I told Wren once to wait where there is a light. She waited three years, on a wall, with a candle. Now look at it. There are people on every road in this valley tonight, and all of them can see where to go. So can the dead. Isla says they have all turned round. Every one. They will be here tomorrow night.', 'elin'] },
  { id: 'long', text: 'Hold the wall through the Long Night', done: (t) => (t.siege.long === 2 ? 1 : 0), coins: 10000, story: ['The end of the story', 'Morning in Lantern Ford', 'They came from everywhere, and they broke on the wall like rain. When the sun came up there was nothing moving out there but the grass. Nobody cheered. We just stood along the wall, all of us, and looked at how far we could see. Then somebody opened the bakery. They asked me if I will stand again next time. I said I would think about it. I have thought about it. Yes.', 'hero'] },
  { id: 'roads', text: 'Open all 5 roads out of the valley: Council, then Big plans', done: (t) => t.council.roads / 5, coins: 5000 },
  { id: 'p160', text: 'Grow to 160 people', done: (t) => t.plan.people / 160, coins: 3000, story: ['The lamps, from the hill', 'You Can See It From Harrow', 'The driver from Harrow says you can see our lamps from the top of the pass now. A whole hill of them. She said people stop there on the road, just to look. Mayor, I do not think we are hiding any more.', 'hero'] },
];
/** how many of them a new mayor is walked through, one at a time and nothing else */
const GUIDE = 8;
/** before the first moves were laid down, and before the Leveller */
const OLD6 = ['homes', 'well', 'garden', 'p12', 'post', 'market', 'held', 'park', 'bridge', 'barracks', 'yard', 'camp', 'mill', 'dock', 'smoke', 'depot', 'slain', 's500', 'p40', 'happy', 'school', 'clinic', 'pupils', 'bus', 'rides', 'p80', 'council', 'law', 'team', 's1500', 'brace', 'hall', 'flats', 'tower', 'kept', 'held8', 'learn', 'power', 'stage', 'lantern', 'long', 'roads', 'p160'];
/** and before there were soldiers */
const OLD5 = ['homes', 'well', 'garden', 'p12', 'market', 'park', 'bridge', 'camp', 'mill', 'dock', 'smoke', 'depot', 'post', 'yard', 'held', 's500', 'p40', 'happy', 'school', 'clinic', 'pupils', 'bus', 'rides', 'p80', 'council', 'law', 'team', 's1500', 'brace', 'hall', 'flats', 'tower', 'kept', 'held8', 'learn', 'power', 'stage', 'lantern', 'long', 'roads', 'p160'];
/** and before there was a council */
const OLD4 = ['homes', 'well', 'garden', 'p12', 'market', 'park', 'bridge', 'camp', 'mill', 'dock', 'smoke', 'depot', 'post', 'yard', 'held', 's500', 'p40', 'happy', 'school', 'clinic', 'pupils', 'bus', 'rides', 'p80', 's1500', 'brace', 'hall', 'flats', 'held8', 'learn', 'p160'];
/** and before there were schools and buses */
const OLD3 = ['homes', 'well', 'garden', 'p12', 'market', 'park', 'bridge', 'camp', 'mill', 'dock', 'smoke', 'depot', 'post', 'yard', 'held', 's500', 'p40', 'happy', 'p80', 's1500', 'brace', 'held8'];
/** the order of the goals before there were businesses, to bring older saves along */
/** and before there were raids */
const OLD2 = ['homes', 'well', 'garden', 'p12', 'market', 'park', 'bridge', 'camp', 'mill', 'dock', 'smoke', 'depot', 's500', 'p40', 'happy', 'p80', 's1500'];
const OLD = ['homes', 'well', 'garden', 'p12', 'market', 'park', 'bridge', 'p40', 'happy', 'p80'];

interface View { b: Building; g: THREE.Group; t: number; tag: Tag | null; blade: THREE.Object3D | null }

export class Town implements Host {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 1, 700);
  plan = new Plan();
  fund = START;
  private land: Land;
  private folk: Folk;
  private outside: Outside;
  private works: Works;
  siege: Siege;
  buses: Buses;
  scouts: Scouts;
  private scouting = false;
  council: Council;
  /** the council's card is open */
  private meeting = false;
  private beam: THREE.Group | null = null;
  private beamMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, vertexColors: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  /** seconds of fireworks left */
  private party = 0;
  /** which of the town's names it has earned so far */
  private title = 0;
  /** the first jobs are being done one by one, and nothing else can be built yet */
  private led = true;
  private arrow = new THREE.Group();
  private target = -1;
  /** how hard the ground is shaking, and whether the view stays with the Leveller */
  private shake = 0;
  private watching = false;
  /** the stretch of wall being looked at, or -1 */
  private piece = -1;
  private alight = 0;
  /** today's accounts so far, and yesterday's */
  private books = clean();
  private before = clean();
  private skip = new Set<string>();
  private money = false;
  private desk = new Desk();
  private batch = new Batcher(this.scene);
  private vfx: Vfx;
  private sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  private sky = new THREE.HemisphereLight(0xeaf6ff, 0x6a7a45, 1.5);
  private views = new Map<Building, View>();
  private ruins: THREE.InstancedMesh[] = [];
  private running = false;
  private time = 0;
  /** days since the start, and part of a day */
  private clock = MORNING / 24;
  private speed = 1;
  private goal = 0;
  private saveT = 0;
  private slowT = 0;
  private hudT = 0;
  private arriveT = 3;
  private leaveT = 12;
  private poor = false;
  private smokeT = 0;

  /* the view */
  private look = V(-24, 12);
  private want = V(-24, 12);
  private dist = 74;
  private wantDist = 74;
  private yaw = 0.62;
  private wantYaw = 0.62;
  private follow: Agent | null = null;
  private shadowR = 0;

  /* building things */
  private tool: Tool = null;
  private hover = -1;
  private ghost: THREE.Group | null = null;
  private ghostFor = '';
  private tiles: THREE.InstancedMesh;
  private tileMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  private spots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private picked: Building | null = null;
  /** roads being drawn: the square it started on, and the line so far */
  private from = -1;
  private line: number[] = [];
  private fingers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; id: number; moved: boolean; draw: boolean } | null = null;
  private keys = new Set<string>();
  private pics: THREE.WebGLRenderTarget | null = null;
  private picT = 0;

  constructor(private fort: Stage) {
    const s = this.scene, sun = this.sun;
    s.background = new THREE.Color(0xa9cfdc);
    s.fog = new THREE.Fog(0xa9cfdc, 150, 420);
    s.add(this.sky, sun, sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW, SHADOW);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.06;
    this.vfx = new Vfx(s);
    this.land = new Land(s, fort.renderer);

    const tile = new THREE.PlaneGeometry(CELL - 0.3, CELL - 0.3).rotateX(-Math.PI / 2);
    this.tiles = new THREE.InstancedMesh(tile, this.tileMat, W * H);
    this.spots = new THREE.InstancedMesh(tile, new THREE.MeshBasicMaterial({ color: 0xbfe89a, transparent: true, opacity: 0.32, depthWrite: false }), W * H);
    for (const m of [this.spots, this.tiles]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 4;
      m.position.y = 0.09;
      s.add(m);
    }
    this.tiles.position.y = 0.12;
    for (let i = 0; i < W * H; i++) this.tiles.setColorAt(i, new THREE.Color(1, 1, 1));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 5;
    this.ring.position.y = 0.14;
    this.ring.visible = false;
    s.add(this.ring);
    // a big arrow over the square where the next building should go
    const gold = new THREE.MeshBasicMaterial({ color: 0xffc21a, fog: false, toneMapped: false });
    this.arrow.add(new THREE.Mesh(new THREE.ConeGeometry(1.7, 2.6, 4).rotateX(Math.PI).translate(0, 1.3, 0), gold), new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.6, 1.1).rotateY(Math.PI / 4).translate(0, 3.8, 0), gold));
    this.arrow.visible = false;
    s.add(this.arrow);

    this.folk = new Folk(s, this.plan);
    this.outside = new Outside(s);
    this.folk.onVisit = (b, p) => {
      if (b.kind === 'clinic') return this.cure(p);
      if (b.kind !== 'market') return;
      const n = (b.level ? 3 : 1) * this.plan.fx.visit;
      this.fund += n;
      this.books.market += n;
      if (this.dist < 90) this.vfx.sparks(p.clone().setY(1.9), 3, 1.2, 0xffd25a);
    };
    this.folk.onArrive = (home, who) => {
      home.due = Math.max(0, home.due - who.length);
      if (!this.plan.list.includes(home)) return;
      home.people.push(...who);
      this.desk.say(who.length > 1 ? `${who[0].name} and family moved in` : `${who[0].name} moved in`);
      this.plan.serve(this.poor);
      if (home.people.length === who.length) home.happy = Math.max(45, this.plan.target.get(home) ?? 45);
    };
    this.works = new Works(s, this.plan, this.folk, this.land, this.vfx);
    this.works.near = (p) => this.dist < 130 && this.batch.sees(p, 6);
    this.works.onSale = (line, coins) => {
      this.fund += coins;
      this.books[line] += coins;
      this.fort.sfx.coin();
    };
    this.folk.crews = (each) => this.works.crews(each);
    this.siege = new Siege(s, this.plan, this.folk, this.outside, this.land, this.vfx);
    this.works.shut = () => this.siege.active;
    const day = this.folk.job;
    this.folk.job = (b, n) => troops(b.kind) ? { pos: doorOf(this.plan, b), yaw: 0, act: 'idle', t: 30, hide: true } : (b.kind === 'yard' && this.siege.place(n)) || day(b, n);
    this.buses = new Buses(s, this.plan, this.folk);
    this.buses.shut = () => this.siege.active;
    this.buses.onFare = (n, p) => {
      this.fund += n;
      this.books.fares += n;
      if (this.dist < 90) this.vfx.sparks(p.clone().setY(2.6), 3, 1.2, 0xffd25a);
    };
    this.folk.wait = (b) => Buses.spot(this.plan, b);
    this.scouts = new Scouts(this.plan);
    this.scouts.onBack = (f) => this.unload(f);
    this.council = new Council(this);
    this.raids();
    this.wire();
    if (!this.load()) {
      this.found();
      this.siege.restore();
    }
    this.council.reckon();
    this.refresh();
    this.resize();
    addEventListener('resize', () => this.resize());
    if (location.search.includes('debug')) (window as unknown as { __town: Town }).__town = this;
  }

  /** what the town hears and sees of the attacks */
  private raids() {
    const S = this.siege, fx = this.fort.sfx;
    S.near = (p) => this.dist < 150 && this.batch.sees(p, 4);
    S.sound = (n) => (n === 'crack' ? fx.boom() : fx[n]());
    S.onChange = () => {
      this.plan.relink();
      this.plan.employ();
      this.folk.rethink();
      this.buses.rethink();
      this.plan.serve(this.poor);
    };
    S.men.bang = () => fx.shot();
    S.men.onFall = () => this.desk.say(this.plan.count('clinic') ? 'A soldier is down, and on the way to the clinic' : 'A soldier is down', true);
    S.onGiant = (g, what, side, coins) => {
      if (what === 'comes') {
        this.fort.hud.showBanner(g.name.toUpperCase(), `It is coming for the ${SIDES[side]} wall. Everybody indoors!`, 4);
        this.desk.say(`${g.name} has been seen by the ${SIDES[side]} wall`, true);
      } else if (what === 'dead') {
        this.fund += coins;
        fx.pay();
        fx.boom();
        this.fort.hud.showBanner(`${g.name.toUpperCase()} IS DEAD`, `The town gives ${coins} coins`, 3.6);
        this.save();
      } else this.desk.say(`${g.name} went back into the trees. It will be back`, true);
    };
    S.onStomp = (power, x, z) => {
      const d = Math.hypot(x - this.look.x, z - this.look.z);
      this.shake = Math.min(1.6, Math.max(this.shake, power * clamp(1.25 - d / (60 + this.dist), 0, 1)));
      if (d < 130) fx.thud();
    };
    S.onTall = (what, wrecked, coins) => {
      const hud = this.fort.hud, all = this.plan.list.length - 1;
      if (what === 'soon') {
        fx.boom();
        this.shake = 1;
        hud.showBanner('THE GROUND SHOOK', 'Something very big has seen the town', 3.6);
        setTimeout(() => hud.showStory('From the wall', S.felled ? 'Another One' : 'The Leveller', S.felled ? 'There is another one, Mayor, and it is bigger. It was standing on the ridge this morning, looking at our lamps. You know what it can do. You also know that it can fall.' : 'It is taller than the houses, Mayor. It stood on the ridge this morning and looked at us for an hour. They call it the Leveller, because of what it leaves. No wall stops it. It will be here the day after tomorrow. Every barracks and every guard post you can build before then will count.', 'archer'), 3000);
      } else if (what === 'comes') {
        hud.showBanner('THE LEVELLER', 'Everybody indoors! Every gun in town, to the wall!', 4.4);
        this.setTool(null);
        this.watching = true;
        this.wantDist = this.camera.aspect < 0.9 ? 92 : 78;
      } else {
        this.watching = false;
        this.fund += coins;
        const hurt = wrecked && this.plan.people > 12 ? this.fall(Math.round(this.plan.people * 0.1)) : 0;
        if (what === 'dead') {
          this.party = 16;
          fx.pay();
          fx.boom();
          hud.showBanner('THE LEVELLER HAS FALLEN', `The town gives ${coins.toLocaleString('en')} coins`, 5);
          setTimeout(() => hud.showStory('The day it fell', 'Bigger Than Anything', 'I felt it in my feet when it came down. All the cups fell off the shelf. Then nobody made a sound, and then everybody did. We are going to need a very big hole, Rowan.', 'wren'), 5200);
        } else {
          // the next town over sends what it can
          const help = Math.round(S.heaps.reduce((a, b) => a + this.fixCost(b), 0) * 0.6);
          this.fund = Math.max(this.fund, 0) + help;
          fx.groan();
          hud.showBanner('THE LEVELLER IS GONE', `It flattened ${wrecked} of ${all} buildings`, 5);
          setTimeout(() => hud.showStory('The morning after', 'We Have Done This Before', `Well. We started with one hall and a road, and we still have those. Harrow has sent ${help.toLocaleString('en')} coins, and everybody who can hold a hammer is out in the street already. It will all be up again in a couple of days, sooner if you pay for it. And Rowan: it was limping. Those wounds will not heal before it comes back.`, 'tam'), 5200);
        }
        if (hurt) setTimeout(() => this.desk.say(`${hurt} people were hurt`, true), 1500);
      }
      this.save();
    };
    S.onBreak = (i) => this.desk.say(`They are through the ${SIDES[PIECES[i].side]} wall!`, true);
    S.onHall = () => {
      const n = Math.round(Math.min(600, Math.max(0, this.fund) * 0.12));
      this.fund -= n;
      this.desk.say(`They broke into the town hall: ${n} coins lost`, true);
    };
    S.onEnd = (won, killed, wrecked) => {
      const n = won ? 20 + killed * 6 + (S.great ? 250 + this.plan.people * 3 : 0) : 0;
      this.fund += n;
      if (!won) this.council.lost++;
      if (won && this.siege.long === 2 && this.goal < GOALS.length) this.party = 14;
      if (!won && this.plan.people > 12) {
        const hurt = this.fall(2 + Math.floor(Math.random() * 3) + wrecked);
        setTimeout(() => this.desk.say(`${hurt} people were hurt. ${this.plan.count('clinic') ? 'The clinic will see to them' : 'There is no doctor to see them'}`, true), 3800);
      }
      if (won) {
        fx.build();
        this.fort.hud.showBanner(S.great ? 'THE GREAT HORDE IS BROKEN' : 'THE WALL HELD', `${killed} of the dead stopped. The town gives ${n} coins`, 3.4);
      } else this.fort.hud.showBanner('THEY GOT IN', `${wrecked ? `${wrecked} building${wrecked > 1 ? 's' : ''} wrecked` : 'The buildings are safe'}. The wall needs mending`, 3.6);
      this.save();
    };
  }

  /** the scouts are home */
  private unload(f: Find) {
    const P = this.plan, got: string[] = [];
    let coins = f.coins;
    for (const [g, n] of f.goods) {
      // what the stores cannot hold is sold at the gate
      const room = P.list.reduce((a, b) => a + (SPEC[b.kind].room && !b.down ? SPEC[b.kind].room! - P.held(b) : 0), 0), k = clamp(Math.floor(room), 0, n);
      if (k) {
        this.give(g, k);
        got.push(`${k} ${GOODS[g].name}`);
      }
      coins += Math.round((n - k) * GOODS[g].price);
    }
    if (f.people) {
      const n = Math.min(f.people, P.beds - P.people);
      if (n > 0) {
        this.welcome(n);
        got.push(`${n} new people`);
      }
      // the rest are put on the lorry to Harrow, who are glad to have them
      coins += (f.people - Math.max(0, n)) * 40;
    }
    if (f.arms) {
      const b = this.scouts.squad();
      if (b) {
        b.level = 1;
        got.push(`better weapons for the ${lower(SPEC[b.kind].name)}`);
      } else coins += 400;
    }
    this.fund += coins;
    got.unshift(`${coins} coins`);
    if (f.bad) {
      this.fall(1);
      this.fort.sfx.groan();
      this.fort.hud.showBanner('AMBUSHED', `At ${lower(f.place.name)}. One is hurt. They saved ${got.join(', ')}`, 4.4);
    } else {
      this.fort.sfx.pay();
      this.fort.hud.showBanner('THE SCOUTS ARE BACK', got.join(', '), 4.4);
      setTimeout(() => this.desk.say(tale()), 4600);
    }
    const hall = P.list.find((b) => b.kind === 'hall');
    if (hall) this.folk.drive([], hall, true);
    this.save();
  }
  /** a new town: the road from the gate, and the hall at the end of it */
  private found() {
    for (let j = 12; j < H; j++) this.plan.road[idx(GATE, j)] = 1;
    for (let i = 4; i <= 13; i++) this.plan.road[idx(i, 12)] = 1;
    this.raise(this.plan.add('hall', HALL, 0), true);
  }

  start() {
    this.running = true;
    this.fort.sfx.unlock();
    this.want.set(-24, 0, 12);
    this.wantDist = this.camera.aspect < 0.9 ? 96 : 74;
    this.wantYaw = 0.62;
    this.desk.speed(this.speed);
    if (!this.goal && this.plan.list.length === 1) {
      this.fort.hud.showBanner('LANTERN FORD', 'Your town, Mayor. Build somewhere worth living', 2.8);
      setTimeout(() => this.fort.hud.showStory('Your first day', 'Mayor Rowan', 'They put it to a vote in the yard, and nobody else put a hand up. So I am the mayor of one hall, one pump and a road. The wall is up, the river is clean, and there are families out there with nowhere to sleep. I will do this one step at a time. First, three cottages: press the button that glows, then the square under the arrow.', 'hero'), 2600);
    }
  }

  /* ---------------------------------------------------------------- the plan and what stands on it */

  private raise(b: Building, instant = false) {
    const g = model(b.kind, b.seed, b.level);
    g.position.copy(this.plan.middle(b));
    g.rotation.y = (b.turn * Math.PI) / 2;
    if (b.kind === 'post') {
      // firelight round the foot of it
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), this.land.poolMat);
      pool.position.y = 0.16;
      pool.renderOrder = 3;
      g.add(pool);
    }
    if (b.kind === 'lantern') {
      // two long arms of light that go round all night
      const beam = new THREE.Group(), L = 95;
      for (const s of [0, Math.PI]) {
        // one cone inside another, each fading to nothing at the far end
        for (const [r, k] of [[7.5, 0.4], [4.2, 0.6]]) {
          const cone = new THREE.CylinderGeometry(r, 0.7, L, 24, 10, true).translate(0, L / 2, 0), at = cone.attributes.position, c = new Float32Array(at.count * 3);
          for (let i = 0; i < at.count; i++) c.fill(k * (1 - at.getY(i) / L) ** 2, i * 3, i * 3 + 3);
          cone.setAttribute('color', new THREE.BufferAttribute(c, 3));
          const m = new THREE.Mesh(cone.rotateX(Math.PI / 2 + 0.06), this.beamMat);
          m.rotation.y = s;
          beam.add(m);
        }
      }
      beam.position.y = LIGHT;
      g.add(beam);
      this.beam = beam;
    }
    this.scene.add(g);
    this.views.set(b, { b, g, t: instant ? 1 : 0, tag: null, blade: g.getObjectByName('blade') ?? null });
  }
  private lower(b: Building) {
    const v = this.views.get(b);
    v?.g.removeFromParent();
    v?.tag?.dispose();
    this.views.delete(b);
    if (this.picked === b) this.select(null);
    if (b.kind === 'lantern') this.beam = null;
  }
  /** something was built or cleared: redraw the streets and work out who can reach what */
  private refresh() {
    this.plan.relink();
    this.land.pave(this.plan);
    this.land.clearings(this.plan);
    for (const v of this.views.values()) v.g.rotation.y = (v.b.turn * Math.PI) / 2;
    this.plan.employ();
    this.folk.rethink();
    this.works.rethink();
    this.buses.rethink();
    this.plan.serve(this.poor);
    this.mark();
  }

  private roadCost(cells: number[]) {
    return cells.reduce((a, k) => a + (this.plan.road[k] ? 0 : wet(k) ? BRIDGE_COST : ROAD_COST), 0);
  }
  private layRoad(cells: number[]) {
    const fresh = cells.filter((k) => this.plan.canRoad(k));
    if (!fresh.length) return;
    const cost = this.roadCost(fresh);
    if (cost > this.fund) return this.refuse(`That road costs ${cost} coins`);
    this.fund -= cost;
    for (const k of fresh) {
      this.plan.road[k] = 1;
      this.vfx.dust(at(k), 2, 1.4);
    }
    this.fort.sfx.thud();
    this.refresh();
    this.save();
  }
  private build(kind: Kind, k: number) {
    const spot = this.plan.fit(kind, k);
    if (spot < 0) return this.refuse(k >= 0 && wet(k) ? 'Only a road can cross the river' : kind === 'dock' && this.plan.free(k) ? 'A dock has to stand on the river bank' : SPEC[kind].size > 1 && this.plan.free(k) ? 'It needs four empty squares' : 'There is something here already');
    if (this.council.agreed.includes(kind) && this.plan.count(kind)) return this.refuse('The town has one already');
    if (kind === 'camp' && this.land.timber(spot, SPEC.camp.reach!).length < TREES) return this.refuse('There are too few trees here');
    k = spot;
    const cost = SPEC[kind].cost;
    if (cost > this.fund) return this.refuse(`${kind === 'lantern' ? '' : 'A '}${SPEC[kind].name.toLowerCase()} costs ${cost} coins`);
    this.fund -= cost;
    const b = this.plan.add(kind, k);
    this.raise(b);
    this.vfx.dust(this.plan.middle(b), 12, 2.2);
    this.fort.sfx.build();
    this.refresh();
    if (this.guided) this.goals();
    if (b.kind === 'lantern' || b.kind === 'stage' || b.kind === 'power' || b.kind === 'tower') {
      this.party = b.kind === 'lantern' ? 14 : 6;
      this.council.cheer = Math.min(15, this.council.cheer + 8);
      this.setTool(null);
      this.fort.hud.showBanner(SPEC[kind].name.toUpperCase(), 'The whole town came out to watch', 3);
    }
    if (!b.linked) this.desk.say('It needs a road that leads to the gate', true);
    this.save();
  }
  private refuse(why: string) {
    this.desk.say(why, true);
    this.fort.sfx.creak();
  }
  private clear(k: number) {
    const was = this.fund, b = k >= 0 ? this.plan.on[k] : null;
    if (b) {
      if (b.kind === 'hall') return this.refuse('The town hall stays where it is');
      for (const p of b.people) this.folk.leave(p, b);
      this.fund += SPEC[b.kind].cost / 2;
      this.vfx.dust(this.plan.middle(b), 14, 2.4);
      this.lower(b);
      this.plan.remove(b);
      for (const h of this.plan.list) for (const p of h.people) if (p.job === b) p.job = null;
    } else if (k >= 0 && this.plan.road[k]) {
      if (k === idx(GATE, H - 1)) return this.refuse('This is the only way in');
      this.fund += (wet(k) ? BRIDGE_COST : ROAD_COST) / 2;
      this.plan.road[k] = 0;
      this.vfx.dust(at(k), 6, 1.6);
    } else return;
    this.fort.sfx.thud();
    this.fort.sfx.coin();
    this.desk.say(`+${Math.round(this.fund - was)} coins back`);
    this.refresh();
    this.save();
  }
  /** what a building can be turned into, for how much, and why not yet */
  private next(b: Building): { label: string; cost: number; why?: string } | null {
    if (b.down) return null;
    if (b.kind === 'cottage') return { label: 'Make it a family house', cost: SPEC.house.cost - SPEC.cottage.cost };
    if (b.kind === 'house') return { label: 'Turn it into town flats', cost: SPEC.flats.cost - SPEC.house.cost, why: this.plan.people < FLATS_AT ? `Flats need a town of ${FLATS_AT} people` : undefined };
    if (b.kind === 'market' && !b.level) return { label: 'Build a market hall', cost: HALL_COST };
    if (b.kind === 'garage' && !b.level) return { label: 'Buy a third bus', cost: BUS };
    return null;
  }
  private upgrade(b: Building) {
    const u = this.next(b);
    if (!u) return;
    if (u.why) return this.refuse(u.why);
    if (u.cost > this.fund) return this.refuse(`That costs ${u.cost} coins`);
    this.fund -= u.cost;
    if (b.kind === 'garage') {
      b.level++;
      this.fort.sfx.build();
      this.refresh();
      this.card();
      this.save();
      return;
    }
    const v = this.views.get(b);
    v?.g.removeFromParent();
    v?.tag?.dispose();
    if (b.kind === 'market') b.level = 1;
    else b.kind = b.kind === 'cottage' ? 'house' : 'flats';
    this.raise(b);
    this.vfx.dust(this.plan.middle(b), 12, 2.2);
    this.fort.sfx.build();
    this.refresh();
    this.select(b);
    this.save();
  }

  /* ---------------------------------------------------------------- choosing and pointing */

  /** what the mayor has to do now, while the first moves last */
  private get guided() {
    return this.led && this.goal < GUIDE ? GOALS[this.goal] : null;
  }
  /** the best place for the building the guide asks for */
  private best(kind: Kind) {
    const P = this.plan, homes = P.list.filter((b) => SPEC[b.kind].beds), by = homes.length ? homes : P.list, mid = by.reduce((a, b) => a.add(P.middle(b)), V(0, 0)).divideScalar(by.length), camp = P.list.find((b) => b.kind === 'camp');
    let best = -1, low = 1e9;
    for (let k = 0; k < W * H; k++) {
      if (!P.canBuild(kind, k) || !P.front(kind, k).linked) continue;
      const p = P.middle({ kind, k });
      let n = p.distanceTo(kind === 'mill' && camp ? P.middle(camp) : mid);
      if (kind === 'camp') {
        const trees = this.land.timber(k, SPEC.camp.reach!).length;
        if (trees < TREES) continue;
        n -= trees * 2;
      } else if (kind === 'post') n = Math.min(...PIECES.filter((o) => !o.safe).map((o) => Math.hypot(o.x - p.x, o.z - p.z))) * 2 + n * 0.5;
      if (n < low) [best, low] = [k, n];
    }
    return best;
  }
  /** the banner that says what to do, the locks on everything else, and the arrow in the street */
  private lead() {
    const g = this.guided, kind = g?.tool ?? null;
    this.target = kind && this.tool === kind ? this.best(kind) : -1;
    if (!g || !kind) {
      this.desk.guide(null);
      return;
    }
    // money never stands in the way of the first moves
    this.fund = Math.max(this.fund, SPEC[kind].cost);
    const road = !this.tool && this.best(kind) < 0, name = lower(SPEC[kind].name);
    this.desk.guide(kind, `Step ${this.goal + 1} of ${GUIDE}: ${g.text}`, this.tool === kind ? `Now tap the square under the yellow arrow` : road ? 'There is no room by the road. Draw a road first' : `${g.why}. Tap the glowing ${name} button`, road || this.tool === 'road');
  }

  private setTool(t: Tool) {
    const g = this.guided;
    const early = t && t !== 'road' && t !== 'remove' ? RANK[t] : 0;
    if (early && this.title < early) return this.refuse(`Your town has to be a ${lower(TITLES[early][1])} first: ${TITLES[early][0]} people`);
    if (t && g && t !== g.tool && !(t === 'road' && this.best(g.tool!) < 0)) return this.refuse(`Not yet. First: ${lower(g.text)}`);
    this.tool = t;
    this.hover = this.from = -1;
    this.line = [];
    this.desk.tool(t);
    this.fort.sfx.tick();
    this.select(null);
    this.mark();
    if (t) {
      const small = t === 'road' ? `Drag to draw. ${ROAD_COST} coins a square` : t === 'remove' ? 'Tap to clear. Half the price back' : t === 'camp' ? 'Tap a green square near trees' : t === 'dock' ? 'Tap a green square on the bank' : 'Tap a green square';
      const text = t === 'road' ? `Drag to draw a road: ${ROAD_COST} coins a square, ${BRIDGE_COST} over water.` : t === 'remove' ? 'Tap a road or a building to clear it. You get half its price back.' : SPEC[t].text;
      this.desk.show(`<h4>${t === 'road' ? 'Road' : t === 'remove' ? 'Remove' : SPEC[t].name}</h4><p class="small">${small}</p><p>${text}</p>${t !== 'road' && t !== 'remove' ? `<p class="dim">${t === 'camp' ? 'Tap a green square, beside a road and near trees.' : t === 'dock' ? 'Tap a green square, beside a road on the river bank.' : 'Tap a green square beside a road.'}</p>` : ''}<button data-act="done">Done</button>`);
    }
    if (g) this.lead();
    if (t && t !== 'road' && t !== 'remove') this.showSpot();
  }
  /** if no square for the building in hand is on screen, go to the nearest one */
  private showSpot() {
    if (!this.green.length) return this.desk.say(this.tool === 'camp' || this.tool === 'dock' ? 'No good place yet. Bring a road nearer first' : 'No free square beside a road. Draw a road first', true);
    if (this.target >= 0) {
      this.want.copy(at(this.target));
      this.wantDist = Math.min(this.wantDist, 84);
      return this.hold();
    }
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3();
    let best = -1, d = Infinity;
    for (const k of this.green) {
      p.copy(at(k));
      const e = p.distanceTo(this.look);
      p.project(this.camera);
      if (Math.abs(p.x) < 0.8 && p.y < 0.55 && p.y > -0.5) return;
      if (e < d) [best, d] = [k, e];
    }
    this.want.copy(at(best));
    this.hold();
  }
  private select(b: Building | null, who: Agent | null = null, piece = -1) {
    this.picked = b;
    this.piece = piece;
    this.follow = who;
    this.money = this.meeting = this.scouting = false;
    if (!b && !who && piece < 0 && !this.tool) this.desk.show(null);
    this.card();
    this.mark();
  }
  private card() {
    const b = this.picked, a = this.follow;
    if (this.meeting) this.desk.show(this.council.card(), true);
    else if (this.scouting) this.desk.show(this.scouts.card(this.clock, this.title, this.siege.active, this.siege.tall >= 0 && this.siege.tall - this.clock < 0.8 ? 'The Leveller is on its way. Every gun is needed here.' : this.siege.next === Math.floor(this.clock) ? 'An attack is coming tonight. Be sure they are back by nine.' : ''), true);
    else if (this.money) this.accounts();
    else if (this.piece >= 0) this.wallCard(this.piece);
    else if (a) {
      const place = a.to ? SPEC[a.to.kind].name.toLowerCase() : 'streets';
      const doing = a.going ? 'Packing to leave town' : a.homeward ? 'On the way home' : a.st === 'stay' ? `At the ${place}` : a.st === 'work' ? (a.to?.kind === 'post' ? 'On guard' : a.job?.far ? 'Out mending' : a.who.kid ? (a.job?.hide ? 'In a lesson' : 'Out to play') : 'At work') : a.st === 'wait' ? 'Waiting for the bus' : a.st === 'ride' ? `On the bus to the ${place}` : a.st === 'in' ? (a.who.sick ? 'Ill in bed' : 'At home') : `Walking to the ${place}`;
      this.desk.show(`<h4>${safe(a.who.name)}</h4><p>${a.who.kid ? `${a.who.kid < GROWN - 5 ? 'A child' : 'Nearly grown up'}. ` : a.who.job ? `Works at the ${lower(SPEC[a.who.job.kind].name)}. ` : ''}${doing}</p><p class="dim">“${this.thought(a)}”</p><button data-act="done">Close</button>`);
    } else if (b) {
      const S = SPEC[b.kind];
      let body = `<p>${S.text}</p>`;
      if (S.beds) {
        const who = b.people.map((p) => p.name).join(', ');
        body = `<p>${b.people.length} of ${S.beds} beds taken${who ? `: ${safe(who)}` : ''}</p>` + (b.people.some((p) => p.kid || p.sick) ? `<p>${[b.people.length - grown(b) ? `${b.people.length - grown(b)} ${b.people.length - grown(b) > 1 ? 'children' : 'child'}` : '', b.people.some((p) => p.sick) ? `<span class="warn">${b.people.filter((p) => p.sick).length} ill</span>` : ''].filter(Boolean).join(', ')}</p>` : '') + (b.people.length ? `<p>${Math.round(b.happy)}% happy</p>` : '') + `<ul>${(Object.keys(NEEDS) as Need[]).filter((n) => this.plan.wants(b, n)).map((n) => `<li class="${b.has[n] ? 'ok' : 'no'}">${{ water: 'Water', food: 'Food', shop: 'Market nearby', park: 'Park nearby', work: 'Enough work', school: 'School for the children', clinic: 'A doctor' }[n]}</li>`).join('')}</ul>`;
      }
      if (armed(b.kind) || b.kind === 'yard') body += this.guardCard(b);
      else if (b.kind === 'school' || b.kind === 'clinic' || b.kind === 'garage' || b.kind === 'stop') body += this.civicCard(b);
      else if (S.jobs) {
        const men = this.plan.staff.get(b) ?? 0, stop = this.works.trouble(b);
        body += `<p>${men} of ${S.jobs} workers</p>`;
        if (S.to) body += `<p>${S.from ? `${Math.floor(b.in)} ${GOODS[S.from].name} waiting, ` : ''}${Math.floor(b.out)} ${GOODS[S.to].name} ready to go</p>`;
        if (b.kind === 'camp') body += `<p>${this.land.timber(b.k, S.reach!).length} trees to cut nearby</p>`;
        if (stop) body += `<p class="warn">${{ 'NO WORKERS': 'Nobody works here. The town needs more people.', 'STORES FULL': 'The stores are full. A trading post holds more.', 'NO TREES': 'Every tree nearby is down. They are growing back.' }[stop]}</p>`;
      }
      if (b.kind === 'market' && b.level) body = `<p>A hall full of shops for ${HALL_SERVES} people nearby. Every visit earns 3 coins.</p>`;
      if (S.room) body += `<p>In store: ${ALL_GOODS.map((g) => `${Math.floor(b.stock[g])} ${GOODS[g].name}`).join(', ')}. Room for ${S.room}.</p>`;
      if (b.down) body = '<p class="warn">The dead wrecked it. It is no use until it is mended.</p>';
      else if (b.hurt > 1) body += `<p class="warn">Damaged: ${Math.round(b.hurt)}%</p>`;
      if (!b.linked && !b.down) body += '<p class="warn">No road to the gate</p>';
      if (S.keep) body += `<p class="dim">Costs ${S.keep} coins a day to run.</p>`;
      const up = this.next(b);
      this.desk.show(`<h4>${b.kind === 'market' && b.level ? 'Market hall' : S.name}</h4>${body}<div>${b.hurt > 1 ? `<button data-act="fix">Mend it now · ${this.fixCost(b)}</button>` : ''}${armed(b.kind) && !b.level && !b.down ? `<button data-act="arrows">${b.kind === 'post' ? `Steel arrows · ${ARROWS}` : `Better rifles · ${RIFLES}`}</button>` : ''}${up ? `<button data-act="up">${up.label} · ${up.cost}</button>` : ''}${b.kind !== 'hall' ? '<button data-act="clear" class="soft">Remove</button>' : ''}<button data-act="done" class="soft">Close</button></div>`);
    }
  }
  private fixCost(b: Building) {
    return Math.max(5, Math.round(SPEC[b.kind].cost * REBUILD * Math.min(100, b.hurt) * (this.clock < this.siege.ruin ? 0.5 : 1)));
  }
  private patchCost(i: number) {
    return Math.max(5, Math.round((this.siege.max - PIECES[i].hp) * PATCH));
  }
  private civicCard(b: Building) {
    const P = this.plan, men = P.staff.get(b) ?? 0, S = SPEC[b.kind], none = men ? '' : '<p class="warn">Nobody works here. The town needs more people.</p>';
    const all = P.list.flatMap((h) => h.people);
    if (b.kind === 'school') return `<p>${men} of ${S.jobs} teachers</p>${none}<p>${all.filter((p) => p.school === b && (p.kid ?? 0) >= SCHOOL_AGE).length} children have lessons here</p><p>Learning ${Math.round(P.learn * 100)}%: everyone who makes things makes ${Math.round(P.learn * LEARNED * 100)}% more.</p>`;
    if (b.kind === 'clinic') return `<p>${men} of ${S.jobs} doctors and nurses</p>${none}<p>${all.filter((p) => p.care === b).length} people can come here. ${all.filter((p) => p.care === b && p.sick).length || 'None'} of them ill today.</p>`;
    if (b.kind === 'stop') return P.line.includes(b) ? `<p>${this.buses.waiting(b)} waiting now. A ride costs 2 coins, and children go free.</p>` : `<p class="warn">${P.count('garage') ? 'No bus comes yet: the garage needs drivers and a road.' : 'No bus comes yet. Build a bus garage.'}</p>`;
    return `<p>${men} of ${S.jobs} drivers, ${b.level + 2} buses</p>${none}${P.count('stop') ? `<p>${this.buses.rides} rides so far</p>` : '<p class="warn">There is nowhere for the bus to stop yet. Build a bus stop by the homes.</p>'}`;
  }
  private guardCard(b: Building) {
    const men = this.plan.staff.get(b) ?? 0, S = this.siege;
    if (b.kind === 'post') return `<p>${men} of ${SPEC.post.jobs} guards${b.level ? ', with steel arrows' : ''}</p>${men ? '' : '<p class="warn">Nobody keeps watch here. The town needs more people.</p>'}`;
    if (b.kind === 'nest') return `<p>${men} of ${SPEC.nest.jobs} snipers${b.level ? ', with heavy rifles' : ''}</p>${men ? '' : '<p class="warn">Nobody is up there. The town needs more people.</p>'}`;
    if (b.kind === 'barracks' || b.kind === 'base') return `<p>${men} of ${SPEC[b.kind].jobs} soldiers${b.level ? ', with better rifles' : ''}. ${S.men.fit} fit to fight in the whole town.</p>${men ? '' : '<p class="warn">Nobody has joined up. The town needs more people.</p>'}`;
    const n = S.damage().length;
    return `<p>${men} of ${SPEC.yard.jobs} menders</p><p>${n ? `${n} thing${n > 1 ? 's' : ''} to mend` : 'Nothing needs mending'}. ${Math.floor(S.planks)} planks in store.</p>${!men ? '<p class="warn">Nobody works here. The town needs more people.</p>' : S.dry && n ? '<p class="warn">No planks, so the work goes slowly. A sawmill makes them.</p>' : ''}`;
  }
  private wallCard(i: number) {
    const S = this.siege, p = PIECES[i], f = Math.round((p.hp / S.max) * 100), up = LEVELS[S.level + 1];
    this.desk.show(`<h4>The ${SIDES[p.side]} wall</h4>${S.spots.includes(i) ? `<p class="warn">${S.active ? 'They are here now.' : `About ${S.size} of the dead will come here tonight. A guard post close by can stop them.`}</p>` : ''}<p>${p.hp <= 0 ? '<span class="warn">This stretch is down</span>' : `This stretch: ${f}%`}</p><p>The whole wall: ${Math.round(S.wall * 100)}%</p><p class="dim">${LEVELS[S.level].name}.${up ? ` Next: ${lower(up.name)}, ${Math.round((up.max / S.max - 1) * 100)}% stronger.` : ' It does not get stronger than this.'}</p><div>${f < 99 ? `<button data-act="patch">Mend it now · ${this.patchCost(i)}</button>` : ''}${up ? `<button data-act="brace">${LEVELS[S.level].next} · ${up.cost}</button>` : ''}<button data-act="done" class="soft">Close</button></div>`);
  }
  /** pay for something at once; false when the chest is too light */
  private pay(cost: number) {
    if (cost > this.fund) {
      this.refuse(`That costs ${cost} coins`);
      return false;
    }
    this.fund -= cost;
    this.books.upkeep -= cost;
    this.fort.sfx.build();
    return true;
  }
  /** what came in and went out, today's prices, and the taxes */
  private accounts() {
    const now = this.books, was = this.before, day = Math.floor(this.clock), names: Books | Record<string, string> = { taxes: 'Taxes', timber: 'Timber', fish: 'Fish', market: 'Market', wages: 'Wages', upkeep: 'Running costs', fares: 'Bus fares', council: 'Council and finance' };
    const c = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n)}`, sum = (o: Books) => LINES.reduce((a, l) => a + o[l], 0);
    const rows = (['taxes', 'timber', 'fish', 'market', 'fares', 'wages', 'upkeep', 'council'] as const).filter((l) => (l !== 'fares' || this.plan.count('garage')) && (l !== 'council' || this.council.open)).map((l) => `<tr><td>${names[l]}</td><td>${c(was[l])}</td><td>${c(now[l])}</td></tr>`).join('');
    const prices = ALL_GOODS.map((g) => {
      const p = priceOf(g, day), up = p >= priceOf(g, day - 1);
      return `<tr><td>${GOODS[g].name.charAt(0).toUpperCase() + GOODS[g].name.slice(1)}</td><td class="${up ? 'up' : 'warn'}">${up ? '▲' : '▼'} ${p.toFixed(1)}</td></tr>`;
    }).join('');
    const up = TITLES[this.title + 1];
    const weak = this.council.weak;
    this.desk.show(`<h4>Town money</h4><p>${TITLES[this.title][1]} of ${this.plan.people} people.${up ? ` At ${up[0]} it becomes a ${lower(up[1])}, and gains ${up[2]} coins.` : ''}</p><table><tr class="dim"><td></td><td>Yesterday</td><td>Today</td></tr>${rows}<tr class="sum"><td>Total</td><td>${c(sum(was))}</td><td>${c(sum(now))}</td></tr></table><h5>Taxes</h5><div>${RATES.map((r, i) => `<button data-act="tax${i}" aria-pressed="${i === this.plan.rate}"${weak && i ? ' disabled' : ''}>${r.name}</button>`).join('')}</div><p class="dim">${weak ? 'The town voted for low taxes until the next election.' : ['People like it, and the chest gets less.', 'Nobody minds.', 'More coins, but people are less happy.'][this.plan.rate]}</p><h5>Buyers pay today</h5><table>${prices}</table><div><button data-act="done" class="soft">Close</button></div>`);
  }
  /** the better of yesterday's sales and today's so far */
  get sales() {
    return Math.max(this.books.timber + this.books.fish, this.before.timber + this.before.fish);
  }
  private thought(a: Agent) {
    const h = a.home.has;
    if (this.siege.long === 1) return 'Everybody is on the wall tonight. Everybody.';
    if (this.council.voting(this.clock)) return ['I have voted. I am not telling you who for.', 'There is a queue at the hall. I love a queue.', 'My mother says I am too young to vote. I am forty.'][Math.floor(a.speed * 97) % 3];
    if (a.home.down) return 'They wrecked my home. Everything I had was in there.';
    if (!a.home.linked) return 'Nobody can get to my front door.';
    if (this.plan.fear > 5) return 'I did not sleep. They got in, and they could do it again.';
    if (a.who.sick) return h.clinic ? 'I do not feel well. I am off to see the doctor.' : 'I have not been well for days, and there is no doctor.';
    if (a.who.kid) return a.who.school ? ['I can write my whole name now.', 'I went down the slide eleven times.', 'When I grow up I am going to drive the bus.', 'We learned about the sea today. It is like the river, but all the way.'][Math.floor(a.speed * 97) % 4] : this.plan.count('school') ? 'The school is full, or too far away for me.' : 'There is nothing to do all day.';
    if (!h.water) return 'I carry water across half the town every morning.';
    if (!h.food) return 'Supper was very small last night.';
    if (!h.work) return 'I would take any work going.';
    if (!h.shop) return 'It would be good to have a market near home.';
    if (!h.park) return 'I wish there were somewhere green to sit.';
    return ['I like it here. I had forgotten what that felt like.', 'You can hear them outside at night, but the wall is good.', 'The lamps come on one by one. I always stop to watch.', 'The bus driver knows everybody by name.', 'You can smell the sawdust from my window. I like it.'][Math.floor(a.speed * 97) % 5];
  }

  /** where the building in hand would make sense */
  private green: number[] = [];
  /** a fingertip is wider than a square: take the nearest green one when it lands just beside it */
  private near(k: number, x: number, y: number) {
    if (!PHONE || this.green.includes(k)) return k;
    const p = this.ground(x, y);
    let best = k, d = CELL * 1.7;
    for (const c of this.green) {
      const e = at(c).distanceTo(p);
      if (e < d) [best, d] = [c, e];
    }
    return best;
  }
  private put(m: THREE.InstancedMesh, cells: number[]) {
    const x = new THREE.Matrix4();
    cells.forEach((k, i) => m.setMatrixAt(i, x.setPosition(at(k))));
    m.count = cells.length;
    m.instanceMatrix.needsUpdate = true;
  }
  /** the coloured squares under the pointer, the reach of a building, and where building makes sense */
  private mark() {
    const t = this.tool, p = this.plan, build = t && t !== 'road' && t !== 'remove' ? t : null;
    const free: number[] = [];
    if (build) {
      const ok = new Set<number>();
      for (let k = 0; k < W * H; k++) {
        if (!p.canBuild(build, k) || !p.front(build, k).linked || (build === 'camp' && this.land.timber(k, SPEC.camp.reach!).length < TREES)) continue;
        for (const c of p.cells(build, k)) ok.add(c);
      }
      free.push(...ok);
    }
    const spot = build ? p.fit(build, this.hover) : -1;
    this.put(this.spots, free);
    this.green = free;
    let cells: number[] = [], good = () => true;
    if (this.line.length) {
      cells = this.line;
      good = () => this.roadCost(this.line.filter((k) => p.canRoad(k))) <= this.fund;
    } else if (this.hover >= 0 && t) {
      if (build) {
        cells = spot >= 0 ? p.cells(build, spot) : [this.hover];
        good = () => spot >= 0 && this.fund >= SPEC[build].cost && (build !== 'camp' || this.land.timber(spot, SPEC.camp.reach!).length >= TREES);
      } else if (t === 'remove') {
        const b = p.on[this.hover];
        cells = b ? p.cells(b.kind, b.k) : p.road[this.hover] ? [this.hover] : [];
        good = () => false;
      } else cells = [this.hover];
    } else if (this.picked) cells = p.cells(this.picked.kind, this.picked.k);
    this.put(this.tiles, cells);
    this.tileMat.color.set(!t ? 0xffe08a : good() ? 0x8fe05a : 0xff5a46);
    const kind = build ?? this.picked?.kind, S = kind ? SPEC[kind] : null, mid = build ? (spot >= 0 ? p.middle({ kind: build, k: spot }) : null) : this.picked ? p.middle(this.picked) : null;
    const wall = this.piece >= 0 ? PIECES[this.piece] : null;
    this.ring.visible = !!(S?.reach && mid) || !!wall;
    if (this.ring.visible) {
      const r = wall ? wall.long * 0.6 : (S!.reach! + 0.5) * CELL, c = wall ?? mid!;
      this.ring.position.set(c.x, 0.14, c.z);
      this.ring.scale.set(r, 1, r);
    }
    // the building itself, before it is paid for
    const key = build && this.hover >= 0 ? build : '';
    if (key !== this.ghostFor) {
      this.ghost?.removeFromParent();
      this.ghost = key ? model(build!, 0) : null;
      if (this.ghost) this.scene.add(this.ghost);
      this.ghostFor = key;
    }
    if (this.ghost) {
      this.ghost.visible = spot >= 0;
      if (spot >= 0) {
        this.ghost.position.copy(p.middle({ kind: build!, k: spot }));
        this.ghost.rotation.y = (p.front(build!, spot).turn * Math.PI) / 2;
      }
    }
  }

  private ray = new THREE.Raycaster();
  private ground(x: number, y: number) {
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    const { origin: o, direction: d } = this.ray.ray, t = d.y < -0.02 ? -o.y / d.y : 400;
    return o.clone().addScaledVector(d, Math.min(t, 600)).setY(0);
  }
  private cellOf(x: number, y: number) {
    const p = this.ground(x, y);
    return cellAt(p.x, p.z);
  }
  /** squares in a line, then round one corner */
  private track(a: number, b: number) {
    const out = [a];
    let i = a % W, j = Math.floor(a / W);
    const i1 = b % W, j1 = Math.floor(b / W), across = Math.abs(i1 - i) >= Math.abs(j1 - j);
    const go = (x: boolean) => {
      while (x ? i !== i1 : j !== j1) {
        if (x) i += Math.sign(i1 - i);
        else j += Math.sign(j1 - j);
        out.push(idx(i, j));
      }
    };
    go(across);
    go(!across);
    return out;
  }

  private tap(x: number, y: number) {
    const k = this.cellOf(x, y), t = this.tool;
    if (t === 'remove') return this.clear(k);
    if (t && t !== 'road') {
      const n = this.near(k, x, y);
      return void (n >= 0 && this.build(t, n));
    }
    // a person, if the tap is near one and the view is close enough to see them
    if (this.dist < 100) {
      let best: Agent | null = null, d = 24;
      const p = new THREE.Vector3();
      for (const a of this.folk.agents) {
        if (a.st === 'in') continue;
        p.copy(a.pos).setY(0.9).project(this.camera);
        const e = Math.hypot(((p.x + 1) / 2) * innerWidth - x, ((1 - p.y) / 2) * innerHeight - y);
        if (p.z < 1 && e < d) {
          d = e;
          best = a;
        }
      }
      if (best) {
        this.fort.sfx.tick();
        return this.select(null, best);
      }
    }
    const b = k >= 0 ? this.plan.on[k] : null, wall = k < 0 ? this.siege.touched(this.ground(x, y)) : -1;
    if (wall >= 0) {
      this.fort.sfx.tick();
      return this.select(null, null, wall);
    }
    if (b) this.fort.sfx.tick();
    this.select(b);
  }

  private wire() {
    const el = this.fort.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (!this.running) return;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size === 1) {
        const draw = this.tool === 'road' && e.button === 0;
        this.press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, draw };
        if (draw) {
          this.from = this.cellOf(e.clientX, e.clientY);
          this.line = this.from >= 0 ? [this.from] : [];
          this.mark();
        }
      } else {
        // a second finger means moving the view, not drawing
        this.press = null;
        this.line = [];
        this.from = -1;
        this.mark();
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.running) return;
      const f = this.fingers.get(e.pointerId);
      if (!f) {
        if (e.pointerType === 'mouse' && this.tool) this.point(this.cellOf(e.clientX, e.clientY));
        return;
      }
      const was = { ...f }, others = [...this.fingers].filter(([id]) => id !== e.pointerId);
      if (others.length) {
        const o = others[0][1], a = Math.hypot(was.x - o.x, was.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        f.x = e.clientX;
        f.y = e.clientY;
        if (a > 10 && b > 10) this.zoom(a / b);
        let turn = Math.atan2(e.clientY - o.y, e.clientX - o.x) - Math.atan2(was.y - o.y, was.x - o.x);
        if (Math.abs(turn) > Math.PI) turn -= Math.sign(turn) * Math.PI * 2;
        this.yaw = this.wantYaw = this.wantYaw + turn;
        this.pan((was.x + o.x) / 2, (was.y + o.y) / 2, (f.x + o.x) / 2, (f.y + o.y) / 2);
        return;
      }
      const p = this.press;
      f.x = e.clientX;
      f.y = e.clientY;
      if (!p) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 9) p.moved = true;
      if (p.draw) {
        const k = this.cellOf(e.clientX, e.clientY);
        if (this.from >= 0 && k >= 0) {
          this.line = this.track(this.from, k);
          this.mark();
        }
      } else if (p.moved) this.pan(was.x, was.y, e.clientX, e.clientY);
    });
    const up = (e: PointerEvent, ok: boolean) => {
      if (!this.fingers.delete(e.pointerId) || !this.running) return;
      const p = this.press;
      if (p?.id !== e.pointerId) return;
      this.press = null;
      if (p.draw) {
        const line = this.line;
        this.line = [];
        this.from = -1;
        if (ok) this.layRoad(line);
        this.mark();
      } else if (ok && !p.moved && e.button === 0) this.tap(e.clientX, e.clientY);
    };
    el.addEventListener('pointerup', (e) => up(e, true));
    el.addEventListener('pointercancel', (e) => up(e, false));
    el.addEventListener('wheel', (e) => {
      if (!this.running) return;
      e.preventDefault();
      const p = this.ground(e.clientX, e.clientY), k = Math.exp(clamp(e.deltaY, -160, 160) * 0.0016), was = this.wantDist;
      this.zoom(k);
      // towards the pointer
      this.want.lerp(p, clamp(1 - this.wantDist / was, -0.4, 0.4));
      this.hold();
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (!this.running || (e.target as HTMLElement).tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code === 'Escape') this.tool ? this.setTool(null) : this.select(null);
      if (e.code === 'Space') {
        e.preventDefault();
        this.setSpeed(this.speed ? 0 : 1);
      }
      if (e.code === 'KeyQ' || e.code === 'KeyE') this.wantYaw += e.code === 'KeyQ' ? 0.4 : -0.4;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    const D = this.desk;
    D.onTool = (t) => {
      this.setTool(t);
      if (!t) this.desk.show(null);
    };
    D.onSpeed = (n) => this.setSpeed(n);
    D.onView = (z, r) => {
      this.zoom(z);
      this.wantYaw += r;
    };
    D.onCard = (act) => {
      const b = this.picked;
      if (act === 'money') {
        const on = !this.money;
        this.setTool(null);
        this.money = on;
        if (on) this.card();
        else this.desk.show(null);
      } else if (act === 'council') {
        const on = !this.meeting;
        this.setTool(null);
        this.meeting = on;
        if (on) this.card();
        else this.desk.show(null);
      } else if (act === 'scouts') {
        const on = !this.scouting;
        this.setTool(null);
        this.scouting = on;
        if (on) this.card();
        else this.desk.show(null);
      } else if (act.startsWith('go:')) {
        const i = Number(act.slice(3)), why = this.scouts.why(i, this.clock, this.title, this.siege.active);
        if (why) return this.refuse(why);
        this.scouts.send(i, this.clock);
        this.siege.men.away = this.scouts.out.length * PARTY;
        this.fort.sfx.build();
        const hall = this.plan.list.find((o) => o.kind === 'hall');
        if (hall) this.folk.drive([], hall, true);
        this.desk.say(`Three scouts are off to ${lower(PLACES[i].name)}`);
        this.select(null);
        this.save();
      } else if (act.startsWith('c:')) {
        const r = this.council.act(act.slice(2));
        if (r === 'gone') return;
        if (r === 'ok') this.fort.sfx.tick();
        else if (r !== 'no') this.refuse(r);
        this.plan.serve(this.poor);
        this.card();
        if (act.startsWith('c:tab')) this.desk.top();
        this.save();
      } else if (act.startsWith('tax')) {
        const to = Number(act[3]);
        if (this.council.weak && to) return;
        // people remember a rise for longer than a cut
        if (to !== this.plan.rate) for (const g of ['timber', 'river', 'wall', 'home'] as const) this.council.trust[g] = clamp(this.council.trust[g] + (to > this.plan.rate ? -7 : 3) * Math.abs(to - this.plan.rate), 0, 100);
        this.plan.rate = to;
        this.plan.serve(this.poor);
        this.fort.sfx.tick();
        this.card();
        this.save();
      } else if (act === 'watch') {
        // go and look at where the trouble is
        const S = this.siege, i = S.spots[0] ?? PIECES.reduce((a, p, n) => (!p.safe && (a < 0 || p.hp < PIECES[a].hp) ? n : a), -1), p = PIECES[i];
        this.setTool(null);
        if (S.giant) {
          this.watching = S.giant.giant?.name === 'The Leveller';
          this.select(null);
          this.want.set(S.giant.x, 0, S.giant.z);
          this.hold();
          this.wantDist = Math.min(this.wantDist, 55);
          return;
        }
        this.want.set(p.x - p.nx * 8, 0, p.z - p.nz * 8);
        this.wantDist = Math.min(this.wantDist, 80);
        this.select(null, null, i);
      } else if (act === 'patch' && this.piece >= 0) {
        if (this.pay(this.patchCost(this.piece))) this.siege.repair(this.piece);
        this.card();
        this.save();
      } else if (act === 'raise') {
        const S = this.siege;
        // as many as the chest will bear, homes first
        const l: Building[] = [];
        let cost = 0;
        for (const h of S.heaps) {
          const n = this.fixCost(h);
          if (cost + n > this.fund) continue;
          cost += n;
          l.push(h);
        }
        if (!l.length) return this.refuse('There are no coins to rebuild with');
        this.pay(cost);
        this.siege.raise(l);
        this.desk.say(l.length > 1 ? `${l.length} buildings stand again` : 'It stands again');
        this.save();
      } else if (act === 'brace') {
        if (this.pay(LEVELS[this.siege.level + 1].cost)) {
          this.siege.brace();
          this.desk.say('The whole wall is stronger');
        }
        this.card();
        this.save();
      } else if (act === 'fix' && b) {
        if (this.pay(this.fixCost(b))) this.siege.fix(b);
        this.card();
        this.save();
      } else if (act === 'arrows' && b) {
        if (this.pay(b.kind === 'post' ? ARROWS : RIFLES)) b.level = 1;
        this.card();
        this.save();
      } else if (act === 'up' && b) this.upgrade(b);
      else if (act === 'clear' && b) this.clear(b.k);
      else {
        this.tool = null;
        this.desk.tool(null);
        this.hover = -1;
        this.select(null);
      }
    };
  }
  private setSpeed(n: number) {
    this.speed = n;
    this.desk.speed(n);
  }
  private point(k: number) {
    if (k === this.hover) return;
    this.hover = k;
    this.mark();
  }
  private zoom(k: number) {
    this.wantDist = clamp(this.wantDist * k, 20, 250);
  }
  private pan(x0: number, y0: number, x1: number, y1: number) {
    this.watching = false;
    const a = this.ground(x0, y0), b = this.ground(x1, y1);
    this.follow = null;
    this.want.add(a.sub(b).clampLength(0, 60));
    this.hold();
    this.look.copy(this.want);
  }
  private hold() {
    this.want.set(clamp(this.want.x, -HALF_X - 12, HALF_X + 12), 0, clamp(this.want.z, -HALF_Z - 12, HALF_Z + 20));
  }

  /* ---------------------------------------------------------------- every frame */

  private get hour() {
    return (this.clock % 1) * 24;
  }
  update(dt: number) {
    this.time += dt;
    // the nights go by faster than the days
    const fast = this.running ? this.speed : 1, night = this.hour < 5.5 || this.hour > 22;
    let left = dt * fast;
    while (left > 1e-6) {
      const d = Math.min(left, 0.05);
      left -= d;
      if (this.running) this.live(d, night);
      this.folk.update(d, this.hour);
      this.outside.update(d);
      this.works.update(d, this.hour);
      this.buses.update(d, this.hour);
      if (this.running) this.siege.update(d, this.clock);
      this.land.gate(this.siege.gate(this.hour), d);
      this.land.tick(d);
    }
    if (!this.running) {
      this.wantYaw += dt * 0.03;
      this.wantDist = 120;
    }
    this.grow(dt);
    this.light();
    this.land.water.tick(this.time, 0);
    this.view(dt);
    this.vfx.update(dt, this.time, this.camera, this.look);
    if (this.running) this.panels(dt);
    if (this.picT < 5 && this.time > [1.5, 3, 6, 15, 40][this.picT]) {
      this.picT++;
      this.portraits();
    }
  }

  /** the town itself: money, moods, and who comes and goes */
  private live(dt: number, night: boolean) {
    this.clock += (dt / DAY) * (night ? (this.siege.active ? 0.55 : 1.6) : 1);
    const P = this.plan;
    P.fear -= Math.sign(P.fear) * Math.min(Math.abs(P.fear), dt * 0.04);
    const B = this.books, k = dt / DAY, tax = P.taxes * k, wage = P.working * WAGE * k, keep = P.upkeep * k, extra = this.council.open ? P.fx.cost * k : 0;
    B.taxes += tax;
    B.wages -= wage;
    B.upkeep -= keep;
    B.council -= extra;
    this.fund += tax - wage - keep - extra;
    this.council.live(k);
    if (Math.floor(this.clock) !== this.works.day) {
      this.works.day = Math.floor(this.clock);
      this.before = B;
      this.books = clean();
      this.morning();
      this.council.morning(this.works.day);
      this.plan.reshuffle();
      this.buses.rethink();
    }
    if ((this.slowT -= dt) <= 0) {
      this.slowT = 1;
      const poor = this.fund < 0;
      if (poor && !this.poor) this.desk.say('The town is in debt, and people are worried', true);
      this.poor = poor;
      this.scouts.update(this.clock, this.siege.active);
      this.siege.men.away = this.scouts.out.length * PARTY;
      this.council.look(this.clock);
      this.council.reckon();
      this.land.regrow = P.fx.trees;
      this.folk.voting = this.council.voting(this.clock);
      if (this.council.built('lantern') && !this.siege.long && !this.siege.active) {
        // everything out there has seen it
        this.siege.long = 1;
        this.siege.next = Math.floor(this.clock) + 1;
        this.siege.spots = [];
      }
      P.employ();
      this.buses.rethink();
      P.serve(poor);
      const kids = P.kids;
      P.learn = clamp(P.learn + ((kids ? P.pupils / kids : P.learn) - P.learn) * (0.16 / DAY), 0, 1);
      this.name();
      for (const [b, want] of P.target) if (b.people.length) b.happy += clamp(want - b.happy, -1.2, 1.2);
      this.goals();
      if (!this.guided && (P.people >= 8 || works(this, 'post')) && this.siege.arm(Math.floor(this.clock))) {
        this.fort.sfx.alarm();
        setTimeout(() => this.fort.hud.showStory('Tomorrow night', 'They Have Found Us', 'There are tracks all along the outside of the wall, Mayor, and they stop where the houses are closest. They can smell supper. I think we have until tomorrow night. There are three soldiers at the hall, and that is not many. Put a guard post near the homes. On the day they come, I will mark the wall in red. And something bigger is walking about out there. I have only seen its feet.', 'archer'), 5200);
      }
    }
    if ((this.arriveT -= dt) <= 0) {
      this.arriveT = rand(4, 8) / P.fx.grow;
      const open = P.list.filter((b) => SPEC[b.kind].beds && b.linked && b.people.length + b.due < SPEC[b.kind].beds! && (P.target.get(b) ?? 0) >= 40);
      if (open.length && (P.people < 8 || P.happy > 42) && this.folk.carsOut < 4 && !this.siege.active) {
        const home = pick(open), n = Math.min(SPEC[home.kind].beds! - home.people.length - home.due, 1 + Math.floor(Math.random() * 4)), who = family(n);
        if (this.folk.drive(who, home)) home.due += n;
      }
    }
    if ((this.leaveT -= dt) <= 0) {
      this.leaveT = 9;
      const sad = P.list.filter((b) => b.people.length && b.happy < 28);
      if (sad.length && this.clock > this.siege.ruin) {
        const h = pick(sad), who = h.people.splice(0, 1 + Math.floor(Math.random() * 3)), why = h.down ? 'their home is wrecked' : !h.linked ? 'no road home' : !h.has.food ? 'not enough food' : !h.has.water ? 'no water' : P.wants(h, 'clinic') && !h.has.clinic ? 'no doctor' : P.fear > 5 ? 'afraid of the dead' : 'nothing for them here';
        for (const p of who) this.folk.leave(p, h);
        this.desk.say(`${who[0].name} left town: ${why}`, true);
      }
    }
    if ((this.saveT -= dt) <= 0) {
      this.saveT = 8;
      this.save();
    }
  }
  /** some people fall ill, or are hurt */
  fall(n: number) {
    const well = this.plan.list.flatMap((h) => h.people.filter((p) => !p.sick));
    let i = 0;
    for (; i < n && well.length; i++) well.splice(Math.floor(Math.random() * well.length), 1)[0].sick = 4;
    return i;
  }
  /** the doctor has seen whoever is standing here */
  private cure(at: THREE.Vector3) {
    const a = this.folk.agents.find((o) => o.pos === at);
    if (!a?.who.sick) return;
    a.who.sick = 0;
    if (this.dist < 90) this.vfx.sparks(at.clone().setY(1.9), 5, 1.2, 0x7af0b0);
  }
  /* what the council can ask of the town */
  held(g: keyof typeof GOODS) {
    return this.plan.list.reduce((a, b) => a + (SPEC[b.kind].room ? b.stock[g] : 0), 0);
  }
  give(g: keyof typeof GOODS, n: number) {
    let left = -n;
    for (const b of this.plan.list) {
      if (!SPEC[b.kind].room) continue;
      const k = Math.min(left, b.stock[g]);
      b.stock[g] -= k;
      left -= k;
    }
  }
  welcome(n: number) {
    const homes = this.plan.list.filter((b) => SPEC[b.kind].beds && b.linked && !b.down).sort(() => Math.random() - 0.5);
    for (const p of family(n)) {
      const h = homes.find((b) => b.people.length + b.due < SPEC[b.kind].beds!);
      if (!h) return;
      h.people.push(p);
      this.folk.live(p, h);
    }
  }
  tell(text: string, bad = false) {
    this.desk.say(text, bad);
  }
  cheer(title: string, sub: string, good: boolean) {
    this.fort.hud.showBanner(title, sub, 4.2);
    if (good) this.party = 7;
    (good ? this.fort.sfx.pay : this.fort.sfx.groan).call(this.fort.sfx);
    this.save();
  }
  place(k: Kind) {
    this.setTool(k);
  }
  picture(k: Kind) {
    return this.desk.art[k] ?? '';
  }
  /** a new day: children grow, babies are born, and the ill get better or are joined by others */
  private morning() {
    const P = this.plan, news: string[] = [];
    // about a fifth of a settled town is children
    let born = P.kids < P.people * 0.22 ? Math.min(4, Math.ceil(P.people / 30)) : 0;
    const beds = (h: Building) => SPEC[h.kind].beds! - h.people.length - h.due;
    for (const h of [...P.list].sort(() => Math.random() - 0.5)) {
      if (!h.people.length) continue;
      for (const p of h.people) {
        if (p.sick) p.sick = Math.max(0, p.sick - (h.has.clinic ? 4 : 1));
        else if ((P.asks || P.count('clinic')) && Math.random() < (0.012 + (h.has.water ? 0 : 0.03) + (h.has.clinic ? 0 : 0.02)) * P.fx.ill) p.sick = 4;
        if (!p.kid) continue;
        p.kid++;
        if (p.kid === SCHOOL_AGE) this.folk.live(p, h);
        if (p.kid >= (p.school ? GROWN : GROWN_LATE)) {
          p.kid = 0;
          news.push(p.school ? `${p.name} has finished school` : `${p.name} has grown up`);
        }
      }
      if (born && P.people > 16 && h.linked && !h.down && h.happy > 65 && grown(h) > 1 && Math.random() < 0.4) {
        if (beds(h) < 1) {
          // in a full town with few children, somebody grown up goes out into the world and makes room
          if (beds(h) < 0 || h.due || grown(h) < 3 || P.kids > P.people * 0.15) continue;
          let i = h.people.length - 1;
          while (h.people[i].kid) i--;
          const [p] = h.people.splice(i, 1);
          this.folk.leave(p, h);
          p.job = null;
          news.push(`${p.name} has gone to work in Harrow`);
        }
        born--;
        const baby = someone(1), a = h.people.find((p) => !p.kid)!;
        h.people.push(baby);
        news.unshift(`${a.name} has a baby: ${baby.name}`);
      }
    }
    if (P.asks && Math.floor(this.clock) % 9 === 5) {
      const n = this.fall(Math.ceil(P.people * (P.count('clinic') ? 0.08 : 0.16)));
      news.unshift(`A fever is going round: ${n} people are ill`);
    }
    if (news[0]) this.desk.say(news[0], news[0].startsWith('A fever'));
  }
  /** a town that has grown enough is called something better */
  private name() {
    const n = TITLES.reduce((a, t, i) => (this.plan.people >= t[0] ? i : a), 0);
    if (n <= this.title) return;
    this.title = n;
    const [, what, coins] = TITLES[n];
    this.fund += coins;
    this.fort.sfx.pay();
    setTimeout(() => this.fort.hud.showBanner(`A ${what.toUpperCase()} NOW`, `${this.plan.people} people live here. The chest gains ${coins} coins`, 3), 1200);
    if (n === 1) setTimeout(() => this.fort.hud.showStory('Outside', 'What They Left Behind', 'There is a whole country out there with nobody using it, Mayor. Lend me three soldiers and the truck. Farms, lorries, that light on Radio Hill. Tap Scouts and tell us where to go. Only remember that while we are out there, we are not on your wall.', 'archer'), 5200);
    if (n === 2) setTimeout(() => this.fort.hud.showStory('A village now', 'They Will Come in Hundreds', 'We are big enough to be seen from the hills, and that cuts both ways. From now on some nights will bring a great horde: runners, and brutes wrapped in iron, from more than one side. But the army at Coldwater has heard of us too. You can build an army base now, and a tower for snipers. Do not wait, Mayor.', 'archer'), 5200);
    this.save();
  }
  private goals() {
    // jobs done before the goals were put in a new order are not asked for twice
    while (this.goal < GOALS.length && this.skip.has(GOALS[this.goal].id)) this.goal++;
    const g = GOALS[this.goal], led = this.guided;
    this.desk.hint(g?.tool ?? null);
    if (led || this.target >= 0) this.lead();
    if (!g || g.done(this) < 1) return;
    this.goal++;
    if (led) this.setTool(null);
    if (led && !this.guided) {
      this.fund += g.coins;
      this.led = false;
      this.lead();
      this.desk.hint(GOALS[this.goal].tool ?? null);
      this.fort.sfx.pay();
      this.party = 7;
      this.fort.hud.showBanner('THE TOWN IS YOURS, MAYOR', `Everything can be built now. The chest gains ${g.coins} coins`, 4);
      if (g.story) setTimeout(() => this.fort.hud.showStory(...g.story!), 4200);
      return this.save();
    }
    if (led) this.desk.hint(GOALS[this.goal].tool ?? null);
    this.fund += g.coins;
    this.fort.sfx.pay();
    this.fort.hud.showBanner('WELL DONE, MAYOR', `The town chest gains ${g.coins} coins`, 2.4);
    if (g.story) setTimeout(() => this.fort.hud.showStory(...g.story!), 2600);
    this.save();
  }

  /** new buildings rise out of the ground; homes with a problem say so */
  private grow(dt: number) {
    if (this.beam) {
      this.beam.rotation.y += dt * 0.35;
      this.beamMat.opacity = Math.min(0.2, lampGlass.emissiveIntensity * 0.08);
      this.beam.visible = this.beamMat.opacity > 0.01;
    }
    if (this.party > 0) {
      const was = this.party;
      this.party -= dt;
      if (Math.floor(was * 2.2) !== Math.floor(this.party * 2.2)) this.vfx.sparks(V(cx(8) + rand(-20, 26), cz(10) + rand(-20, 20)).setY(rand(18, 28)), 34, 9, pick([0xffd25a, 0xff7a5a, 0x7ad0ff, 0x9af08a, 0xff9ad0]));
    }
    const smoke = (this.smokeT -= dt) <= 0;
    if (smoke) this.smokeT = 0.35;
    const lit: Building[] = [], heaps: Building[] = [];
    for (const v of this.views.values()) {
      if (v.t < 1) {
        v.t = Math.min(1, v.t + dt / 0.8);
        v.g.scale.set(1, v.t < 1 ? Math.max(0.03, easeOutBack(v.t)) : 1, 1);
      }
      const b = v.b, S = SPEC[b.kind];
      if (v.t >= 1) {
        // a wrecked building sags and smokes
        v.g.scale.y = !b.down ? 1 : b.hurt > 100 ? 0.03 : 0.66;
        v.g.rotation.z = b.down ? (b.hurt > 100 ? 0 : 0.075) : 0;
        if (b.down && smoke && this.dist < 150 && Math.random() < 0.7) this.vfx.smoke(v.g.position.clone().add(V(rand(-1.5, 1.5), rand(-1.5, 1.5), 2.6)), 1, 1.5, 0.3, 2.6);
      }
      if (b.people.length) lit.push(b);
      // the menders and the neighbours carry the heap away bit by bit
      if (b.down && (b.hurt > 100 || this.siege.ruin > this.clock)) heaps.push(b);
      let text = '';
      if (b.down) text = 'WRECKED';
      else if (!b.linked) text = 'NO ROAD';
      else if (armed(b.kind) || b.kind === 'yard' || b.kind === 'school' || b.kind === 'clinic' || b.kind === 'garage' || b.kind === 'power') text = this.plan.staff.get(b) ? '' : b.kind === 'post' ? 'NO GUARDS' : troops(b.kind) ? 'NO SOLDIERS' : 'NO WORKERS';
      else if (S.beds && b.people.length) {
        const n = (Object.keys(NEEDS) as Need[]).find((k) => !b.has[k] && (NEEDS[k].worth > 20 || ((k === 'school' || k === 'clinic') && this.plan.wants(b, k))));
        if (n) text = NEEDS[n].short;
      } else if (S.jobs) text = this.works.trouble(b);
      if (b.kind === 'power' && v.blade && this.plan.staff.get(b)) {
        v.blade.rotation.z -= dt * 3;
        if (smoke && this.dist < 170) this.vfx.smoke(V(-3.6, -4).applyAxisAngle(new THREE.Vector3(0, 1, 0), v.g.rotation.y).add(v.g.position).setY(10.8), 1, 1.3, 0.55, 3);
      } else if (v.blade && this.hour > 7 && this.hour < 18 && b.in > 0 && this.plan.staff.get(b)) v.blade.rotation.z -= dt * 14;
      if (text && !v.tag) v.tag = new Tag(this.scene);
      if (v.tag) {
        const w = clamp(this.dist * 0.042, 1.6, 6);
        v.tag.sprite.visible = !!text && this.running && this.dist < 190;
        v.tag.sprite.scale.set(w, w * 0.375, 1);
        v.tag.sprite.position.copy(v.g.position).setY(b.kind === 'hall' ? 13 : b.kind === 'flats' ? 12.4 : b.kind === 'power' ? 12 : S.size > 1 ? 7 : 5.4);
        if (text) v.tag.draw(text, null, '#ffb08a');
      }
    }
    if (heaps.length && !this.ruins.length)
      this.ruins = rubble().map((m) => {
        const o = new THREE.InstancedMesh(m.geometry, m.material, 160);
        o.frustumCulled = false;
        o.castShadow = o.receiveShadow = true;
        this.scene.add(o);
        return o;
      });
    if (this.ruins.length) {
      const n = Math.min(160, heaps.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < n; i++) {
        const b = heaps[i], w = SPEC[b.kind].size > 1 ? 1.9 : 1;
        m.compose(this.plan.middle(b), q.setFromAxisAngle(up, b.seed % 7), s.set(w, (w > 1 ? 1.6 : 1.15) * clamp(b.hurt / 110, 0.2, 1), w));
        for (const r of this.ruins) r.setMatrixAt(i, m);
      }
      for (const r of this.ruins) {
        r.count = n;
        r.instanceMatrix.needsUpdate = true;
      }
    }
    // somebody is cooking
    if (smoke && lit.length && this.dist < 130) {
      const v = this.views.get(pick(lit))!, tall = v.b.kind === 'flats', p = V(tall ? 1.5 : v.b.kind === 'house' ? 1.6 : 1.3, tall ? -1 : -0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), v.g.rotation.y).add(v.g.position);
      this.vfx.smoke(p.setY(tall ? 12 : 5.1), 1, 0.9, 0.75, 2.4);
    }
  }

  /** coins a day as things stand: sales count as they went yesterday, or today if that is better */
  private get perDay() {
    return this.plan.taxes - this.plan.upkeep - this.plan.working * WAGE + this.sales - (this.council.open ? this.plan.fx.cost : 0);
  }

  private light() {
    const h = this.hour, day = clamp(Math.min((h - 5.2) / 2, (20.6 - h) / 2), 0, 1), k = day * day * (3 - 2 * day), low = k * (1 - Math.min(1, Math.abs(Math.min(h - 7, 19 - h)) / 2.5)) * (h < 9 || h > 16.5 ? 1 : 0);
    // on the night of a raid the moon is out, so the wall can be seen
    this.alight += ((this.siege.active ? 1 : 0) - this.alight) * 0.02;
    this.sun.intensity = lerp(0.55 + this.alight * 0.75, 2.5, k);
    this.sun.color.setRGB(1, 0.93, 0.82).lerp(new THREE.Color(1, 0.62, 0.36), low * 0.6).lerp(new THREE.Color(0.5, 0.62, 1), 1 - k);
    this.sky.intensity = lerp(0.62 + this.alight * 0.5, 1.5, k);
    this.sky.color.setRGB(0.92, 0.96, 1).lerp(new THREE.Color(0.35, 0.45, 0.8), 1 - k);
    const sky = this.scene.background as THREE.Color;
    sky.setRGB(0.4, 0.62, 0.72).lerp(new THREE.Color(0.02, 0.035, 0.08), 1 - k);
    (this.scene.fog as THREE.Fog).color.copy(sky);
    glass.emissiveIntensity = (1 - k) * 1.5;
    lampGlass.emissiveIntensity = (1 - k) * 2.6;
    this.land.night(1 - k);
    // the sun goes over from east to west
    const a = lerp(-0.7, 0.7, clamp((h - 6) / 14, 0, 1)), r = this.shadowR;
    this.sun.target.position.copy(this.look);
    this.sun.position.set(this.look.x - Math.sin(a) * r * 1.6, r * 1.7, this.look.z + r * 0.9);
  }

  private view(dt: number) {
    const k = this.keys, sp = this.dist * 0.75 * dt, x = +(k.has('KeyD') || k.has('ArrowRight')) - +(k.has('KeyA') || k.has('ArrowLeft')), y = +(k.has('KeyS') || k.has('ArrowDown')) - +(k.has('KeyW') || k.has('ArrowUp'));
    if (x || y) {
      this.follow = null;
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.want.x += (x * c + y * s) * sp;
      this.want.z += (y * c - x * s) * sp;
      this.hold();
    }
    if (this.follow) {
      if (this.folk.agents.includes(this.follow)) this.want.copy(this.follow.st === 'in' ? doorOf(this.plan, this.follow.home) : this.follow.pos);
      else this.select(null);
    }
    if (this.watching && this.siege.giant) this.want.set(clamp(this.siege.giant.x, -HALF_X, HALF_X), 0, clamp(this.siege.giant.z, -HALF_Z, HALF_Z));
    this.look.x = damp(this.look.x, this.want.x, 10, dt);
    this.look.z = damp(this.look.z, this.want.z, 10, dt);
    this.dist = damp(this.dist, this.wantDist, 9, dt);
    this.yaw = damp(this.yaw, this.wantYaw, 9, dt);
    const D = this.dist, pitch = lerp(0.6, 1.0, clamp((D - 20) / 150, 0, 1)), flat = Math.cos(pitch) * D, C = this.camera;
    C.position.set(this.look.x + Math.sin(this.yaw) * flat, Math.sin(pitch) * D + 1, this.look.z + Math.cos(this.yaw) * flat);
    C.lookAt(this.look.x, 1, this.look.z);
    if (this.shake > 0.01) {
      const n = this.shake * D * 0.012, w = this.time * 47;
      C.position.x += Math.sin(w) * n;
      C.position.y += Math.sin(w * 1.37 + 1) * n;
      C.position.z += Math.cos(w * 0.91) * n;
      this.shake *= Math.exp(-5 * dt);
    }
    this.arrow.visible = this.target >= 0;
    if (this.arrow.visible) {
      const n = clamp(D / 60, 0.8, 1.7);
      const kind = this.guided?.tool;
      if (kind) this.arrow.position.copy(this.plan.middle({ kind, k: this.target })).setY(1.2 + Math.abs(Math.sin(this.time * 3.4)) * 1.8 * n);
      this.arrow.scale.setScalar(n);
      this.arrow.rotation.y = this.time * 1.4;
    }
    C.near = Math.max(1, D * 0.12);
    C.far = D + 420;
    C.updateProjectionMatrix();
    const f = this.scene.fog as THREE.Fog;
    f.near = D + 70;
    f.far = D + 330;
    for (const o of [this.land, this.folk, this.outside, this.works, this.siege]) o.shade(D < 150);
    const r = clamp(D * 0.72, 26, 120);
    if (Math.abs(r - this.shadowR) > this.shadowR * 0.08) {
      this.shadowR = r;
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 1;
      c.far = r * 5;
      c.updateProjectionMatrix();
    }
  }

  private panels(dt: number) {
    this.desk.tick(dt);
    this.fort.hud.tick(dt);
    if ((this.hudT -= dt) > 0) return;
    this.hudT = 0.25;
    const P = this.plan, g = GOALS[this.goal];
    this.fort.hud.setCoins(Math.max(0, this.fund));
    if (g) this.fort.hud.setQuest(this.goal + 1, g.text, clamp(g.done(this), 0, 1));
    else this.fort.hud.setQuest(GOALS.length, 'The town is yours. Keep it growing', null);
    const food = P.list.reduce((a, b) => a + (b.kind === 'garden' && b.linked ? SPEC.garden.serves! : b.kind === 'hall' ? 12 : 0), 0) + P.supper;
    this.desk.figures({ people: P.people, beds: P.beds, happy: P.happy, food, fed: P.people, working: P.working, jobs: P.jobs, perDay: this.perDay, wall: this.siege.wall, title: TITLES[this.title][1], pupils: P.pupils, kids: P.asks || P.count('school') ? P.kids : 0, ill: P.ill, day: Math.floor(this.clock) + 1, hour: this.hour });
    this.desk.funds(this.fund);
    this.desk.council(this.council.calls, this.council.open || P.people >= COUNCIL_AT / 2);
    if (this.picked || this.follow || this.money || this.meeting || this.scouting || this.piece >= 0) this.card();
    const size = clamp(this.dist * 0.042, 1.6, 6), S = this.siege, nights = S.next - Math.floor(this.clock);
    this.works.labels(size);
    this.siege.labels(size);
    this.desk.scouts(this.scouts.out.length ? `Back at ${String(Math.floor((Math.min(...this.scouts.out.map((o) => o.back)) % 1) * 24)).padStart(2, '0')}:00` : this.scouts.trips ? '' : 'Ready to go', this.title >= 1 && !this.guided, !this.scouts.trips);
    this.desk.ranks(Object.fromEntries(Object.entries(RANK).map(([k, n]) => [k, this.title < n! ? `at ${TITLES[n!][0]} people` : ''])));
    const heaps = S.active ? [] : S.heaps, cost = heaps.reduce((a, b) => a + this.fixCost(b), 0);
    this.desk.alarm(S.active && this.watching);
    this.desk.rebuild(heaps.length < 2 ? '' : cost <= this.fund ? `Rebuild all ${heaps.length} · ${cost} coins` : `Rebuild what we can · ${heaps.length} down`);
    const tall = Math.ceil(S.tall - this.clock - 0.02), near = S.tall >= 0 && !S.active && S.tall - this.clock < 1.6;
    this.desk.alert(S.next < 0 ? '' : near ? (this.clock > S.tall || Math.floor(S.tall) === Math.floor(this.clock) ? 'The Leveller comes today' : tall <= 2 ? 'The Leveller comes tomorrow' : '') : S.giant ? `${S.giant.giant!.name} is here` : S.long === 1 && !S.active ? (nights <= 0 ? 'The Long Night is tonight' : nights === 1 ? 'The Long Night is tomorrow' : `The Long Night: ${nights} nights`) : S.active ? `${S.left} of the dead to stop` : S.grand && nights <= 1 ? `GREAT HORDE ${nights <= 0 ? 'tonight' : 'tomorrow night'}` : nights <= 0 ? `Attack tonight: ${S.spots.length > 1 ? `${S.spots.length} places` : `${SIDES[PIECES[S.spots[0]]?.side ?? 0]} wall`}` : nights === 1 ? 'Attack tomorrow night' : `Attack in ${nights} nights`, S.active || nights <= 0 || near || (S.grand && nights === 1));
  }

  render() {
    const b = this.batch;
    b.look(this.camera);
    this.land.draw(this.camera, (p, r) => b.sees(p, r));
    this.folk.draw((p, r) => b.sees(p, r));
    this.outside.draw((p, r) => b.sees(p, r));
    this.siege.draw((p, r) => b.sees(p, r), this.hour);
    b.update(this.camera);
    this.fort.renderer.toneMappingExposure = 1.05;
    this.fort.renderer.render(this.scene, this.camera);
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** little pictures of the buildings for the build bar, taken from the models themselves */
  private portraits() {
    const r = this.fort.renderer, N = 144, s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 1, 90), sun = new THREE.DirectionalLight(0xfff1d6, 3);
    this.pics ??= new THREE.WebGLRenderTarget(N, N, { samples: 4 });
    sun.position.set(-4, 9, 7);
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a8a70, 2), sun);
    const px = new Uint8Array(N * N * 4), cv = document.createElement('canvas'), c = cv.getContext('2d')!, clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    cv.width = cv.height = N;
    const e0 = glass.emissiveIntensity;
    glass.emissiveIntensity = 0;
    for (const kind of ['cottage', 'house', 'well', 'garden', 'market', 'park', 'camp', 'mill', 'dock', 'smoke', 'depot', 'post', 'barracks', 'base', 'nest', 'yard', 'school', 'clinic', 'garage', 'stop', 'tower', 'power', 'stage', 'lantern'] as const) {
      const g = model(kind, 0), d = kind === 'lantern' ? 58 : kind === 'tower' ? 36 : kind === 'power' || kind === 'stage' ? 37 : SPEC[kind].size > 1 ? 32 : kind === 'clinic' || kind === 'stop' ? 17 : kind === 'well' ? 11 : kind === 'post' ? 19 : kind === 'nest' ? 32 : kind === 'cottage' || kind === 'house' ? 16 : 15;
      s.add(g);
      cam.position.set(d * 0.52, d * 0.6, d * 0.72);
      cam.lookAt(0, kind === 'lantern' ? 11 : kind === 'tower' ? 6 : kind === 'power' || kind === 'stage' ? 3.8 : SPEC[kind].size > 1 ? 2 : kind === 'cottage' || kind === 'house' ? 1.7 : kind === 'post' ? 2.5 : kind === 'nest' ? 5 : kind === 'clinic' ? 1.6 : kind === 'stop' ? 1.2 : 0.8, 0);
      r.setRenderTarget(this.pics);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(s, cam);
      r.readRenderTargetPixels(this.pics, 0, 0, N, N, px);
      const im = c.createImageData(N, N);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const a = ((N - 1 - y) * N + x) * 4, b = (y * N + x) * 4;
          for (let i = 0; i < 3; i++) im.data[b + i] = Math.pow(px[a + i] / 255, 1 / 2.2) * 255;
          im.data[b + 3] = px[a + 3];
        }
      c.putImageData(im, 0, 0);
      this.desk.picture(kind, cv.toDataURL());
      s.remove(g);
    }
    glass.emissiveIntensity = e0;
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
  }

  /* ---------------------------------------------------------------- saving */

  save() {
    if (!this.running) return;
    const roads: number[] = [];
    this.plan.road.forEach((r, k) => r && roads.push(k));
    const b = this.plan.list.map((o) => [o.kind, o.k, o.seed, Math.round(o.happy), o.people.map((p) => [Math.max(0, PEOPLE.indexOf(p.name)), p.look, ...(p.kid || p.sick ? [p.kid ?? 0] : []), ...(p.sick ? [p.sick] : [])]), Math.round(o.in), Math.round(o.out), ALL_GOODS.map((g) => Math.round(o.stock[g])), ...(o.hurt || o.level ? [[Math.round(o.hurt), +o.down, o.level]] : [])]);
    try {
      localStorage.setItem(SAVE, JSON.stringify({ v: 7, scouts: this.scouts.saved, led: this.led ? 1 : 0, council: this.council.saved, learn: Math.round(this.plan.learn * 1000) / 1000, rides: this.buses.rides, title: this.title, siege: this.siege.saved, fear: Math.round(this.plan.fear), t: Date.now(), fund: Math.round(this.fund * 10) / 10, clock: Math.round(this.clock * 1e4) / 1e4, goal: this.goal, skip: [...this.skip], rate: this.plan.rate, books: [LINES.map((l) => Math.round(this.books[l])), LINES.map((l) => Math.round(this.before[l]))], pop: this.plan.people, roads, b }));
    } catch {
      /* no storage */
    }
  }
  private load() {
    type Saved = { v?: number; scouts?: SavedScouts; led?: number; skip?: string[]; rate?: number; books?: number[][]; fund?: number; clock?: number; goal?: number; roads?: number[]; b?: [Kind, number, number, number, [number, number, number?, number?][], number?, number?, number[]?, number[]?][]; siege?: SavedSiege; fear?: number; learn?: number; rides?: number; title?: number; council?: unknown };
    let s: Saved | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    } catch {
      s = null;
    }
    if (!s?.b?.some((o) => o[0] === 'hall')) return false;
    this.fund = Number(s.fund) || 0;
    this.clock = Number(s.clock) || MORNING / 24;
    this.goal = clamp(Number(s.goal) || 0, 0, GOALS.length);
    this.skip = new Set(s.skip ?? []);
    if ((s.v ?? 1) < 2) {
      this.skip = new Set(OLD.slice(0, this.goal));
      this.goal = Math.min(this.goal, 7);
    } else if (s.v === 2) {
      this.skip = new Set([...this.skip, ...OLD2.slice(0, this.goal)]);
      this.goal = Math.min(this.goal, 12);
    } else if (s.v === 3) {
      this.skip = new Set([...this.skip, ...OLD3.slice(0, this.goal)]);
      this.goal = 0;
      while (this.goal < GOALS.length && this.skip.has(GOALS[this.goal].id)) this.goal++;
    }
    if (s.v === 4 || s.v === 5) {
      this.skip = new Set([...this.skip, ...(s.v === 4 ? OLD4 : OLD5).slice(0, this.goal)]);
      this.goal = 0;
      while (this.goal < GOALS.length && this.skip.has(GOALS[this.goal].id)) this.goal++;
    }
    if (s.v === 6) {
      this.skip = new Set([...this.skip, ...OLD6.slice(0, this.goal)]);
      this.goal = 0;
    }
    if ((s.v ?? 1) < 7) {
      // a town that is already going needs no showing round
      for (const id of ['homes6', 'sold']) this.skip.add(id);
      while (this.goal < GOALS.length && this.skip.has(GOALS[this.goal].id)) this.goal++;
    }
    this.led = !!s.led;
    this.scouts.restore(s.scouts);
    this.council.restore(s.council, Math.floor(this.clock));
    this.plan.learn = clamp(Number(s.learn) || 0, 0, 1);
    this.buses.rides = Number(s.rides) || 0;
    this.siege.restore(s.siege);
    this.plan.fear = Number(s.fear) || 0;
    this.plan.rate = clamp(s.rate ?? 1, 0, 2);
    this.works.day = Math.floor(this.clock);
    s.books?.forEach((o, i) => LINES.forEach((l, n) => ((i ? this.before : this.books)[l] = Number(o[n]) || 0)));
    for (const k of s.roads ?? []) if (k >= 0 && k < W * H) this.plan.road[k] = 1;
    for (const [kind, k, seed, happy, who, made, ready, stock, hurt] of s.b) {
      if (!SPEC[kind] || !this.plan.canBuild(kind, k)) continue;
      const b = this.plan.add(kind, k, seed);
      b.happy = happy;
      // towns from before there were children find that some of their people are young
      b.people = who.map(([n, look, kid, sick], i) => ({ name: PEOPLE[n % PEOPLE.length], look, kid: kid || ((s!.v ?? 1) < 4 && i % 4 === 3 ? 4 + ((k + i) % 8) : 0), sick: sick ?? 0 }));
      b.in = made ?? 0;
      b.out = ready ?? 0;
      ALL_GOODS.forEach((g, i) => (b.stock[g] = stock?.[i] ?? 0));
      b.hurt = hurt?.[0] ?? 0;
      b.down = !!hurt?.[1];
      b.level = hurt?.[2] ?? 0;
      this.raise(b, true);
    }
    this.plan.relink();
    this.plan.employ();
    this.title = s.title ?? TITLES.reduce((a, t, i) => (this.plan.people >= t[0] ? i : a), 0);
    for (const b of this.plan.list) for (const p of b.people) if (!p.kid || p.kid >= SCHOOL_AGE) this.folk.live(p, b);
    return true;
  }
  static get hasSave() {
    try {
      return !!localStorage.getItem(SAVE);
    } catch {
      return false;
    }
  }
  static reset() {
    try {
      localStorage.removeItem(SAVE);
    } catch {
      /* nothing saved */
    }
  }
}
