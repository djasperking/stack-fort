/**
 * The story, told in short chapter cards: one as each level begins, and one at the end.
 * The people of a valley town hold out in an old brickworks while the dead roll in.
 */
export interface Chapter {
  tag: string;
  title: string;
  text: string;
}

export const CHAPTERS: Chapter[] = [
  {
    tag: 'Chapter 1',
    title: 'The Brickworks',
    text: 'The town fell three nights ago. A handful of us made it up the hill to the old brickworks, with its press and its quarry. The dead follow noise, and the noise is coming this way. Get the catapults working. Hold the fence.',
  },
  {
    tag: 'Chapter 2',
    title: 'Smoke in the Valley',
    text: 'We broke through into the old timber yard. From up here there is smoke over the valley: cooking fires. Someone else is still alive out there. A scout post would let us see them, and see what is coming for us.',
  },
  {
    tag: 'Chapter 3',
    title: 'Stone',
    text: 'The people we brought in say the dead are gathering by the thousand in the low fields. Wood will not hold what is coming. There is stone in the quarry and masons among us now. We build a castle.',
  },
  {
    tag: 'Chapter 4',
    title: 'The Outpost',
    text: 'The radio at the old outpost works. A convoy will come for us, but it is days away. Everything that walks in this valley is heading for our walls. Make every wall and every shot count.',
  },
  {
    tag: 'Epilogue',
    title: 'Engines on the Road',
    text: 'The giant horde broke on the walls. On the fifth morning we heard engines on the valley road. Everyone we brought in walked out through the gate. We held.',
  },
];

/** names for the survivors you bring in */
export const NAMES = ['Mara', 'Tomas', 'Old Ruth', 'Eli', 'Nadia', 'Bram', 'Sofia', 'Jonah', 'Ines', 'Callum', 'Dee', 'Pavel', 'Hana', 'Owen', 'Lucia', 'Femi'];
