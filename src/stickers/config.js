// Sticker look. Change the font here: point `url` at your own typeface (any
// format the browser can load: woff2, woff, ttf, otf) and set `family` to a
// unique name. Everything else adapts to the new font's measurements.
// Peel residue (the torn paper left on the mat when "click me" is peeled).
// false: none is drawn, created or rendered. Set to true to bring it back.
export const RESIDUE_ENABLED = false;

export const STICKER_FONT = {
  family: 'Sticker Display',
  url: '/fonts/BagelFatOne-Latin.woff2', // Bagel Fat One, SIL OFL 1.1 (see BagelFatOne-OFL.txt)
  weight: '400',
  // Blob the letterforms like the references (blur + threshold). 0 = the font as drawn.
  goo: 0.05, // blur radius as a fraction of the font size
  gooThreshold: 0.42, // below 0.5 fattens the letters a little
};

export const STICKER_STYLE = {
  ink: '#121212', // letters
  stroke: '#1a1a1a', // thin die-cut line
  paper: '#f4f0e6', // faint paper edge outside the stroke, and the sticker's back
  side: '#cfc8b8', // the paper's cut side (thickness)
  dilate: 0.3, // die-cut margin around the letters, as a fraction of the font size
  grid: 0.17, // stepped-notch grid size, as a fraction of the font size
  cellFill: 0.35, // how much of a grid cell the margin must cover to switch it on
  lineHeight: 0.86, // stacked words: baseline to baseline, as a fraction of the font size
};

// --- Palette ---------------------------------------------------------------
// Every sticker colour lives here. Rules (checked in dev by stickers/palette.js):
//   1. clickable stickers never share a colour with decorative ones;
//   2. with eight stickers or fewer, every sticker has its own colour;
//   3. past eight, a colour may repeat only between stickers that are far apart.
// No blue: it disappears on the blue mat. Fills are capped under the LED bloom
// threshold in the material, so light colours (off-white) never glow.
export const STICKER_PALETTE = {
  hotPink: '#ff4fc8',
  lime: '#b8f03c',
  offWhite: '#f1ede2',
  yellow: '#ffd43b',
  orange: '#ff8a24',
  lilac: '#c3a2ff',
  tealMint: '#3fe0c5',
  tomato: '#f2452f',
};
// Colours reserved for clickable stickers (rule 1).
export const CLICKABLE_COLORS = ['hotPink', 'lime', 'offWhite', 'yellow'];

// --- Stickers -----------------------------------------------------------------
// size: the world size of one font em, as a fraction of the mat's width, so a
// sticker is the same physical size in both views. Biggest to smallest:
// projects/about > click me > roles (each its own size) > back.
// Roles: graphic 0.027 > creative technologist 0.024 > interactive 0.021 > product 0.018.
//
// front: where it sits in the resting front view, in screen space (NDC: x right,
// y up, -1..1), cast onto the mat. yaw: rotation on the mat, radians.
// top: where it sits in the top view, as a fraction of the mat's half width (u,
// right) and half depth (v, down the screen).

export const CLICK_STICKER = { text: 'click me', color: 'hotPink', size: 0.03, front: { x: 0.42, y: -0.44, yaw: -0.08 } };

export const TOP_STICKERS = {
  projects: { text: 'projects', color: 'lime', size: 0.0368, top: { u: -0.2, v: -0.12, yaw: -0.05 } },
  about: { text: 'about', color: 'offWhite', size: 0.0353, top: { u: 0.3, v: -0.04, yaw: 0.07 } },
  back: { text: 'back', color: 'yellow', size: 0.027, top: { u: -0.8, v: -0.72, yaw: 0.06 } },
};

// Decorative role stickers: not clickable, read out from a visually hidden
// paragraph. One line per role.
export const ROLES = [
  { text: 'creative technologist', color: 'orange', size: 0.024, front: { x: 0.02, y: -0.76, yaw: 0.05 } },
  { text: 'interactive designer', color: 'lilac', size: 0.021, front: { x: -0.68, y: -0.15, yaw: -0.07 } },
  { text: 'product designer', color: 'tealMint', size: 0.018, front: { x: 0.78, y: -0.22, yaw: 0.09 } },
  { text: 'graphic designer', color: 'tomato', size: 0.027, front: { x: -0.36, y: -0.42, yaw: -0.04 } },
];
