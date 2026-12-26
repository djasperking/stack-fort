/** a phone or tablet: plainer shapes, smaller pictures and fewer of them a second, so it stays cool */
export const PHONE = matchMedia('(pointer: coarse)').matches;
/** side of a shadow picture */
export const SHADOW = PHONE ? 1024 : 2048;
