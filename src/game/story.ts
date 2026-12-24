/**
 * One story runs through all three games. Rowan, the player, holds the brickworks (Stack Fort),
 * rebuilds the valley (Timber Camp) and brings the river back to life (River Landing), so that
 * Wren's mother, lost with the last ferry, can find her way home. Tam is Wren's grandfather.
 */
export type Who = 'hero' | 'archer' | 'tam' | 'wren' | 'elin';
/** who is speaking, for the picture and the name on the card */
export const SPEAKER: Record<Who, string> = { hero: 'Rowan', archer: 'Isla', tam: 'Tam', wren: 'Wren', elin: 'Elin' };
export interface Chapter {
  tag: string;
  title: string;
  text: string;
  who: Who;
}

export const CHAPTERS: Chapter[] = [
  {
    tag: 'Chapter 1',
    title: 'The Night the Bell Stopped',
    who: 'hero',
    text: 'I was mending a gate when the bell across the river went quiet. By dark the town was gone. Eleven of us climbed the hill to the old brickworks. The dead follow noise, and we are about to make a great deal of it. Load the catapults. Hold the fence.',
  },
  {
    tag: 'Chapter 2',
    title: 'Smoke in the Valley',
    who: 'archer',
    text: 'Rowan, come up here and look. Smoke, over the low fields. That is not a house burning, that is somebody cooking supper. We are not the last. Build me a scout post and I will find them all.',
  },
  {
    tag: 'Chapter 3',
    title: 'The Girl at the Gate',
    who: 'wren',
    text: 'Grandpa Tam says we can stop walking now. My name is Wren. My mum went out on the last ferry to fetch the doctors, and she said to wait where there is a light. Is your wall strong? It is only wood. Could you make it out of stone?',
  },
  {
    tag: 'Chapter 4',
    title: 'Everything We Have',
    who: 'tam',
    text: 'The radio at the outpost still works. There is a convoy, but it is days away, and every dead thing in this valley is walking toward us. I ran a ferry for forty years. You learn one thing: you do not turn back in the middle. Hold on.',
  },
  {
    tag: 'Epilogue',
    title: 'Engines on the Road',
    who: 'hero',
    text: 'On the fifth morning the field was still, and we heard engines on the valley road. Everyone we had brought in walked out through the gate into the sun. Everyone but Wren. She stood on the wall, looking the other way, at the river.',
  },
];

/** What the planks of Timber Camp became: told as the count of planks sold climbs. */
export const TIMBER: (Chapter & { sold: number; coins: number })[] = [
  {
    sold: 60, coins: 60, tag: 'The first roof', title: 'Somewhere Dry', who: 'tam',
    text: 'Your first planks went to the widow Hana. She has slept under a cart since spring. It rained last night, and she lay awake the whole of it, just to listen to it not landing on her.',
  },
  {
    sold: 300, coins: 250, tag: 'The school', title: 'Fourteen Desks', who: 'wren',
    text: 'We have a school! It smells like your forest. There are fourteen desks and nine of us, and Grandpa says the empty ones are not sad, they are early.',
  },
  {
    sold: 1000, coins: 700, tag: 'The infirmary', title: 'A Door That Closes', who: 'archer',
    text: 'I hung up my bow today. They needed hands at the infirmary more than eyes on the wall. Eight beds, Rowan, and a door that closes. I had forgotten how quiet a room can be.',
  },
  {
    sold: 2500, coins: 1800, tag: 'The river road', title: 'As Far as the Water', who: 'hero',
    text: 'The road runs all the way to the river now, planked where it floods. Wren walked the whole length on the first morning. She did not say what she was looking for. She did not have to.',
  },
  {
    sold: 6000, coins: 5000, tag: 'The keel', title: 'The Straightest Pine', who: 'tam',
    text: 'I asked for the straightest pine you had, and you did not ask me why. It is a keel, Rowan. I am too old to build another ferry. I seem to be building one anyway. Come down to the landing when you are ready.',
  },
];

/** names for the survivors you bring in */
export const NAMES = ['Mara', 'Tomas', 'Old Ruth', 'Eli', 'Nadia', 'Bram', 'Sofia', 'Jonah', 'Ines', 'Callum', 'Dee', 'Pavel', 'Hana', 'Owen', 'Lucia', 'Femi'];
