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
