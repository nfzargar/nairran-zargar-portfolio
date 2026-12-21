// Sticker look. Change the font here: point `url` at your own typeface (any
// format the browser can load: woff2, woff, ttf, otf) and set `family` to a
// unique name. Everything else adapts to the new font's measurements.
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
};

// Sticker fills (saturated flat colours, like the references).
export const STICKER_COLORS = {
  pink: '#ff6fd8',
  blue: '#4f6bff',
  yellow: '#ffd43b',
  orange: '#ff6a2c',
  lime: '#b8f03c',
};
