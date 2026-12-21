// Dev check for the colour rules in config.js. Returns a list of problems
// (empty when all is well). `stickers`: [{ name, color, clickable, position }]
// with positions in world units; `near` is the distance under which two
// stickers count as near each other.

import { CLICKABLE_COLORS, STICKER_PALETTE } from './config.js';

export function checkPalette(stickers, near) {
  const problems = [];
  for (const s of stickers) {
    if (!STICKER_PALETTE[s.color]) problems.push(`${s.name}: "${s.color}" is not in the palette`);
    if (s.clickable !== CLICKABLE_COLORS.includes(s.color)) {
      problems.push(`${s.name}: ${s.clickable ? 'clickable' : 'decorative'} sticker uses a ${s.clickable ? 'decorative' : 'clickable'} colour`);
    }
  }
  for (let i = 0; i < stickers.length; i++) {
    for (let j = i + 1; j < stickers.length; j++) {
      const a = stickers[i];
      const b = stickers[j];
      if (a.color !== b.color) continue;
      if (stickers.length <= 8) problems.push(`${a.name} and ${b.name} share ${a.color} (8 stickers or fewer: all different)`);
      else if (a.position.distanceTo(b.position) < near) problems.push(`${a.name} and ${b.name} share ${a.color} and are near each other`);
    }
  }
  return problems;
}
