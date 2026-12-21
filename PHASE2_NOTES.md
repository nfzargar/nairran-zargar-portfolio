# Phase 2 notes

Branch: `phase-2` (not merged, not deployed). Desktop only for now.

## Stage 1: sticker generator

**Done.** `makeSticker(text, fill, options)` in `src/stickers/generator.js`.

- **Font:** Bagel Fat One (SIL OFL 1.1), the closest open font to the references' heavy, rounded, blobby lettering. Subset to Latin as WOFF2 (22 KB) in `public/fonts/`, license alongside.
  - The font is one config entry: `STICKER_FONT` in `src/stickers/config.js`. To use your own typeface, drop the file in `public/fonts/` and change `url`.
  - On top of the font, the letters are blurred and thresholded (`goo`, `gooThreshold`) so they melt into blobs like the references. Set `goo: 0` to use the font exactly as drawn.
- **Die-cut:** the letter mask is dilated (`dilate`), then snapped to a coarse grid (`grid`, `cellFill`), giving stepped notches. Holes are filled, so the cut is one solid shape. A thin dark cut line (`stroke`) runs along it, with a faint paper edge (`paper`) just outside.
- **3D:**
  - The art is a texture on a subdivided plane.
  - Two paper-edge layers sit under it for thickness, offset along the bent normal, so the thickness follows the curl.
  - A soft contact shadow (the cut shape, blurred) is offset away from the key light.
  - A hidden residue layer is used in Stage 3.
- **Brightness:** sticker brightness is capped just under the LED signs' bloom threshold. Bright fills (yellow) were glowing, and bloom belongs to the signs, so the stickers adapt instead.
- **Dev tool:** `?stickertest` (dev server only) lays sample stickers on the mat.

## Stage 2: click-me sticker

**Done.**

- **"click me":** hot pink, bottom right of the first screen, about 20% of the screen width.
  - Placed in screen space: `FRONT_STICKERS` in `src/experience.js` holds the NDC position and half-width. It's then cast onto the mat, so it stays in the same spot on screen at any window size.
  - Wiggle: every 4.2 s, a 0.8 s small twist plus a slight corner lift ("peel me"). Hover or keyboard focus lifts the corner a bit more.
- **"creative technologist":** orange (a different colour from the pink), bottom left, decorative only. It's not focusable, and the text is in a visually hidden paragraph for screen readers.
- **Accessibility:** each clickable sticker is a real `<button>` over the canvas (`src/ui/hitArea.js`).
  - It's clipped to the sticker's projected outline every frame and has a descriptive `aria-label`.
  - Keyboard focus shows a dashed paper-white ring with a dark halo that follows the sticker's outline. It reads on both the mat and the sticker, and the dashes march only when motion is allowed.

## Stage 3: peel

**Done.** 0.9 s (`PEEL_TIME`).

- **Shader:** the vertex shader wraps everything past a moving axis line around a cylinder.
  - Past ~140° of bend (`uMaxAngle`), the paper carries on straight along the tangent, so the peeled part is a rising flap.
  - Decision: I tried a pure page curl first (the paper rolls all the way over and lies flipped). It looked like a shelf sticking out past the sticker, so the flap model replaced it.
- **Timing:** the axis sweeps from the near-right corner (`peelDir`) over the first 75%. From 50% the sticker is pulled up and back over itself, the way a hand peels, and it fades out from 55%.
- **What's left behind:** a faint pale adhesive outline of the die-cut, plus three tiny torn scraps (two paper, one pink) at the corner the peel started from. These fade in as the sticker comes off. The contact shadow fades out.
- **Dev tool:** `window.__setPeel(k)` (dev server only) freezes the peel at any point, for checking frames.
