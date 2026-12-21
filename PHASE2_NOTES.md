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
- **Dev tool, now removed:** during this stage, a dev-only `?stickertest` URL laid sample stickers on the mat for checking. Stage 2 replaced it with the real stickers.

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

## Stage 4: camera tip

**Done.**

- **The tip:** at 80% of the peel (`TIP_AT`), the camera tweens to straight top-down in 1 s through `setView('top')`, using the camera's existing ease-in-out cubic.
  - The top view frames the whole mat, with the far edge at the top of the screen (`cam.setTopFrame(mat.rect)`). The front view is unchanged.
- **The signs:** they lean back slightly (`SIGN_TILT`, 0.14 rad) and fade over the first 75% of the tip.
  - This needed a `uFade` uniform on the LED face shader. At 1 it renders exactly as before.
  - Housing, metal and bolt materials turn transparent only while fading. The glow decal and the key light's shadow fade with them. At 0 the rig is hidden.
- **"back":** a small yellow sticker, top-left of the mat. Top-view stickers are hidden in the front view and drop onto the mat (0.28 s) once the camera arrives.
  - Decision: yellow, not blue. Blue on the blue mat was low-contrast.
- **Reverse:** "back" lifts off, the camera returns, the signs fade back in, and "click me" re-sticks itself (the peel played backwards). Its residue fades as it goes down.
- **Focus:** after the tip, focus moves to "back"; after returning, to "click me". Hidden buttons can't be focused.
- **Skip link:** it now goes through the same state change, instantly. "click me" is peeled, the signs are hidden and "back" is shown, so the scene is never in a half state.
- **Hit areas:** they use the die-cut's bounding box, not the texture's padded quad, so the focus ring hugs the sticker.
- **Timing:** all tweens run on wall-clock time, like the camera, so slow frames can't put the sign fade out of step with the camera.

## Stage 5: test stickers

**Done.**

- **"projects":** lime, left of the mat centre.
- **"about":** pink, right of the mat centre.
  - Decision: pink, not orange, because orange is already "creative technologist" just below.
- **Placement:** in mat coordinates (`TOP_STICKERS`), so they stay in place at any window size.
- **Tab order:** projects, about, back. After the tip, focus goes to "projects".
- **Hover (or keyboard focus):** a few pixels of lift with a small twist and roll.
  - Seen straight down, a vertical lift barely shows, so the sticker also slides slightly toward the light, while its shadow stays on the mat, drifts the other way and darkens.

## Stage 6: sheets

**Done, with the shader crumple (no fallback needed).**

- **The sheet:** real HTML (`src/ui/sheet.js`), a `role="dialog"` with `aria-modal` and `aria-labelledby` pointing at its title.
  - Reading width is 42rem (~62ch lines). Height fits the content up to the viewport, then it scrolls inside.
  - The close button reads "close", with the aria-label "Close projects".
  - The title is set in the sticker font.
  - Placeholder copy lives in `src/sections.js`.
- **Open (~1.2 s):** the sheet is tossed in folded in half from the bottom-right edge, spinning, with a big soft shadow while in the air (0.48 s). It lands slightly askew with a tight shadow, then unfolds flat over 0.7 s while straightening.
  - The fold is a CSS 3D flap: an `aria-hidden`, inert copy of the left half, swung over the real sheet, which is clipped to its right half until the flap lands.
- **Dim:** the mat dims in WebGL (an overlay pass drawn after the scene, `src/ui/overlay.js`). A transparent HTML backdrop catches clicks.
- **Close:** Escape, the close button or a click on the dimmed mat. A close requested mid-open runs as soon as the sheet lands.
- **Crumple:** on close, the HTML is swapped for a WebGL copy of the sheet.
  - The copy is painted to a canvas where the browser laid out every text line (Range rects), plus the rules and the close pill, so the swap doesn't show.
  - In the vertex shader, a subdivided plane is pulled toward a noisy ridged sphere (polar mapping: the middle faces you, the edges wrap round the back), with creases that peak half-way.
  - Facets are flat-shaded from screen-space derivatives.
  - The ball then arcs off the right edge of the screen. About 0.85 s in total, while the dim lifts.
  - Attempts: the first showed blank paper (a mirrored-winding bug picked the plain back face) and too-sharp creases on frame one. The second fixed both and matches the HTML on the first frame. It looks right, so I kept it rather than falling back to slide-and-fade.
- **Focus:** it moves to the close button on open and stays inside the sheet (Tab and Shift+Tab wrap; the stickers and skip link are `inert` meanwhile). On close it returns to the sticker that opened the sheet, once the ball has gone.
- **Dev tool:** `window.__clock` (dev server only) overrides the tween clock, to step through the crumple frame by frame.

## Stage 7: finish

**Done.**

- **Reduced motion** (`prefers-reduced-motion: reduce`):
  - Every transition is an instant cut: peel, camera tip, sign fade, sticker pop-in, back, sheet toss, unfold and crumple, and the dim.
  - No wiggle, and hover changes without easing. The focus ring's dashes don't march.
  - Checked with Playwright: zero running animations through the whole flow.
- **Focus:**
  - The views move focus to the next view's first sticker: "projects" after the tip, "click me" after back.
  - Sheets move focus to their close button, trap Tab inside, make the page behind `inert`, and return focus to the sticker that opened them.
  - Hidden stickers aren't focusable. During transitions the stickers are `aria-disabled`, rather than removed, so focus isn't lost.
- **Hidden tab:** rendering already paused when the tab is hidden (Phase 1). All Phase 2 work runs inside that frame loop, so it pauses too. The tweens run on wall-clock time, so a transition interrupted by a hidden tab just lands on its end state when you come back.
- **Build:** passes. A full run on the production build (`vite preview`) logged no console errors or warnings.
  - Added a favicon (inline SVG) to fix the only 404.
  - Vite still warns that the JS chunk is over 500 kB. That's three.js, and it predates Phase 2.

### Fixes found in this stage

- **Fog:** the desk fog was set from the front camera's distance, so it washed out the top view. Badly so with reduced motion, whose front framing is closer. The fog now moves away as the camera tips past ~35° down. The front view (25°) keeps exactly the fog it had.
- **Sheet hiding:** the sheet wrapper's `display: grid` overrode `[hidden]`, so a closed sheet stayed on screen. Fixed with an explicit `[hidden] { display: none }`.

## Decisions, at a glance

- Playwright lives in the session scratchpad, not in `package.json`, so the project gains no dependency.
- Front-view stickers are placed in screen space (they stay put on screen at any size). Top-view stickers are placed in mat space.
- Colours: click me is pink, creative technologist orange, projects lime, about pink, back yellow.
- "click me" re-sticks itself when you come back to the front view, so the first screen is always the same.
- The skip link goes to the top view through the same state change as the peel, just instant.
- Nothing in the front view changed: signs, mat, lighting and camera.
  - The LED face got a `uFade` uniform (1 = unchanged).
  - The camera's top pose now frames the mat.
  - The fog only changes when looking down.

## Unfinished / for later

- **Real content:** `src/sections.js` holds placeholder copy, in a shape (title, paragraphs, a list of projects) that's easy to swap.
- **Custom typeface:** drop the file in `public/fonts/` and point `STICKER_FONT.url` at it. If the custom face is already blobby, set `goo: 0`.
- **Mobile / narrow screens:** not done (desktop only, as asked). Sticker sizes and the sheet width are untested below ~1000 px. Touch has no hover state.
- **Resizing mid-transition:** layouts re-place stickers on resize, but resizing during a peel or tip wasn't tested beyond the camera re-targeting its tween.
- **Crumple texture:** the copy of the sheet is painted from the first screen of the sheet. If someone scrolls a long sheet before closing, the ball shows the top of it, not what they were reading. Fine with the placeholders; worth a look once real content makes sheets scroll.
- **Bundle size:** three.js could be split out with a manual chunk if load time matters.

---

# Revision round

## R1: sticker look, colour and placement

**Done.**

- **Thinner:** the paper-edge layers sit at a quarter of their old offset (thickness 0.3% of the width, was 1.2%), so only a hairline edge shows. The contact shadow's blur is about a third of what it was, and its offset scales with the thinner paper. They read as flat vinyl.
- **One word per line:**
  - The generator splits on spaces and stacks the words, centred, with a line height of 0.86 (`STICKER_STYLE.lineHeight`).
  - The die-cut is built from the stacked mask, so it hugs the whole stack.
  - Hit areas follow the traced die-cut outline itself (clicks just outside the shape no longer count). The focus ring is the same outline grown by one grid cell, a stepped echo of the cut.
  - aria-labels are unchanged; they were already written per sticker.
- **Sizes:** each sticker has one `size` in config: the world size of a font em, as a fraction of the mat width. A sticker is then the same physical size in both views, whatever its word count.
  - "projects" 0.0368 and "about" 0.0353 are exactly their previous sizes (measured: they were 20% and 15% of the mat width).
  - Then "click me" 0.030, "creative technologist" 0.024, and "back" 0.015, the smallest.
- **Placement:** "click me" moved from NDC (0.58, -0.64) to (0.42, -0.44), and "creative technologist" from (-0.52, -0.62) to (-0.36, -0.42). That's up 10% of the viewport height and in 8% of the width.
  - Checked at 1440×900 and 1920×1080: both stickers sit clear of the signs, the posts and each other.
  - "about" (top view) moved slightly up and right, so it stays clear of the peel residue.
- **Colours:** one palette, `STICKER_PALETTE` in `src/stickers/config.js`.
  - Clickable colours are listed in `CLICKABLE_COLORS`.
  - The rules are checked in dev by `src/stickers/palette.js`, which warns in the console if one breaks.
  - Blue is gone.
  - Final assignments, used as given: click me hot pink `#ff4fc8`, projects lime `#b8f03c`, about off-white `#f1ede2`, back yellow `#ffd43b`, creative technologist orange `#ff8a24`, interactive designer lilac `#c3a2ff`, product designer teal-mint `#3fe0c5`, graphic designer tomato `#f2452f`.
  - Clickable stickers (pink, lime, off-white, yellow) and decorative ones (orange, lilac, teal-mint, tomato) never overlap.
  - Teal-mint is clearly bluer than the lime. Orange was pushed a little toward amber so it stays apart from tomato.
- **Brightness:** the material's luminance cap went from 0.50 to 0.53, still under the bloom threshold of 0.55.
  - At 0.50, off-white came out a dull grey. At 0.53 it reads as light off-white and doesn't glow.
  - Other fills are below the cap anyway, so they're unchanged.

## R2: role stickers

**Done.**

- **Config:** roles are the `ROLES` list in `src/stickers/config.js`, one line each (text, colour, size, front-view spot, yaw). "creative technologist" is the first entry, so every role works the same way.
- **Accessibility:** roles get no button, no focus and no hover. Their text is joined into the visually hidden `#roles-text` paragraph: "Creative technologist, Interactive designer, Product designer, Graphic designer".
- **Like "creative technologist":** each role is placed in the front view's screen space, so it sits on the mat. It shows in the top view wherever it physically lands.
- **Sizes, all different:**

  | Role | Size | Colour |
  |---|---|---|
  | graphic designer | 0.027 | tomato |
  | creative technologist | 0.024 | orange |
  | interactive designer | 0.021 | lilac |
  | product designer | 0.018 | teal-mint |

  All sit under "click me" (0.030) and over "back" (0.015).
- **Rotations:** between -0.07 and +0.09 rad.
- **Placement:**
  - "interactive designer": left of the signs, under the name sign's overhang.
  - "product designer": right, below the end of the one-liner.
  - "graphic designer": bottom centre, between the two front stickers.
- **Collisions:** checked with `window.__collisions()` (dev only). It compares the screen rectangles of every visible sticker's die-cut, plus each sign mesh's box in the front view, with an 8 px margin. It reports nothing in either view at 1440×900 or 1920×1080.
  - A first version used one box round the whole rig. That flagged stickers that were visibly clear, because the box covers the empty mat beside the one-liner. It now checks each mesh.

## R3: heavier peel residue

**Done.** It's all in `drawResidue` in `src/stickers/generator.js`.

- **Adhesive ghost:**
  - A faint film over the whole die-cut, thickened by about 90 small irregular blotches.
  - About 26 streaky gaps where the glue came away, running roughly along the pull. An earlier pass used round soft patches, which read as bubbles, so they were replaced.
  - A broken, uneven glue line along the cut, with about a fifth of the edge left clean.
- **Scraps (14):** 3 torn corner pieces, 5 slivers lying along and over the cut, 3 curled flakes with a lighter lifted edge, and 3 rolled crumbs.
  - They cluster at the outline corners and edges where the peel began (near right) and ended (far left).
  - Each scrap takes its own spot, so none hide each other.
  - Paper white and pink, matte, each drawn over its own tiny blurred contact shadow, so they look stuck down.
- **Fixed seed:** a seeded generator (mulberry32, `RESIDUE_SEED`). The residue is one layer, drawn once, so every peel leaves exactly the same marks and they never pile up.
- **Re-sticking:** once peeled, the residue stays at full strength. When "click me" sticks itself back down, it covers the middle, and the outline, slivers and corner bits stay visible round the edge.
- **Brightness:** the layer is unlit (basic material), and full paper white crossed the LED bloom threshold and glowed. Paper-white scraps are drawn at `#bcb8b0` (~0.5 linear), the same cap as the stickers. Pink is the sticker's own fill.

## R4: sheet entry

**Done.** The toss-and-fold CSS flap entry is gone, code and CSS. The sheet now enters as the mirror of its exit.

- **Ball:** the same WebGL copy the exit uses (the sheet painted where the browser laid out its text, on the same crumple shader). The HTML sheet is laid out unseen first, so the copy has its exact text, size and place.
- **Arc (0.4 s):** from off the left edge, on a parabola (rising, then down), with a slight spin (-2.2 rad over the flight).
- **Landing:** a 0.14 s squash (14% wider and flatter). A soft round contact shadow follows the ball and gets darker as it comes down.
- **Unfold (0.6 s):** the crumple shader runs in reverse (crumple progress 1 to 0, eased). The creases fade out on their own as progress reaches 0, and the ball's rotation unwinds to flat at the same time.
- **Swap:** the sheet-shaped shadow (a texture of the wrap's CSS `drop-shadow(0 4px 6px rgba(0,0,0,.3))`) fades in only as the paper lies nearly flat over it.
  - On the final frame the flat WebGL sheet and its shadow exactly match the HTML, which is shown in that frame. The WebGL copy is removed two frames later, so the swap doesn't show.
  - Total 1.0 s. The mat dims in as before (0.32 s, at the same time).
- **First attempt:** the shadow was the sheet's rectangle squeezed to the ball's size, and it read as a dark box round the ball. It was replaced by the separate round ball shadow described above.
- **Unchanged:**
  - The exit code path: only the mesh setup moved into a shared `makeBall` in `src/ui/overlay.js`.
  - Close requests mid-entry wait for the landing, then run (tested).
  - Focus handling.
  - Reduced motion: the sheet still cuts in instantly (tested).

## R5: final checks

Checked against the production build (`npm run build` + `vite preview`), at 1440×900 and 1920×1080.

- **Front view:** click me, creative technologist, interactive, product and graphic designer. No overlaps with each other or the signs (the dev `__collisions()` check returns none at both sizes).
- **Top view:** projects, about, back, the roles, and the residue where click me was. The focus ring follows the die-cut.
- **Colour rules, checked in screenshots of both views:**
  - 8 stickers, 8 different colours.
  - Clickable stickers (hot pink, lime, off-white, yellow) share none with the decorative ones (orange, lilac, teal-mint, tomato).
  - No blue.
  - The dev palette check (`src/stickers/palette.js`) logs nothing.
- **Round trip:** click me → top view → projects → sheet arcs in and unfolds → Escape → crumple exits right. Focus goes back to "Projects".
- **Reduced motion:** the view cuts, the sheet appears instantly, focus lands on "close", and Escape closes it with focus restored.
- **Console:** no errors or warnings in any run.
- **Build:** clean. The only output is Vite's existing chunk-size notice for the three.js bundle, which was there before this round.

### Not done / open
- Code-splitting three.js to silence the chunk-size notice is out of scope here.
- Section text is still placeholder copy.
- Desktop only, as specified. Mobile layouts were not checked.

# Revision round 2

## Stage 1: front view placement

**Done.** "creative technologist" and "graphic designer" swapped their front-view spots in `src/stickers/config.js`.

- **creative technologist** now sits in the large foreground spot, bottom centre (x 0.02, y -0.76).
- **graphic designer** now sits at the left (x -0.36, y -0.42).
- **Unchanged:** each keeps its own size, colour and small tilt.
- **Overlaps:** none with each other or the signs, at 1440×900 or 1920×1080 (`__collisions()` returns none in both views). No offsets needed adjusting.
- **Top view:** the role stickers are physically on the mat, and the top view looks down at the same mat. So these two appear in their swapped places there too, with no overlaps. Nothing else in the top view changed.

## Stage 2: back sticker

**Done.** "back" went from size 0.015 to 0.027, 1.8× larger.

- **Placement:** unchanged, top-left (u -0.8, v -0.72). It stays clear of the ruler.
- **Size:** still smaller than "projects" (0.0368) and "about" (0.0353).
- **Hit area:** the clickable area and focus ring follow its die-cut, so the tap target grew with it.
- **Overlaps:** none at 1440×900 or 1920×1080.
- **Size rule:** the earlier rule that no two decorative stickers share a size isn't affected. "back" is clickable, and its 0.027 matching "graphic designer" is allowed.

## Stage 3: paper-like peel residue

**Done.** `drawResidue` in `src/stickers/generator.js` was rewritten. The translucent adhesive film, its blotches and the glue line along the cut are all gone. What's left is paper that tore off and stayed stuck.

- **Torn patches (4) of thin paper:**
  - Irregular, jagged outlines, mostly where the tear began.
  - Grained, lightly mottled, with 2–4 thin spots each where the blue shows through. The thin spots are partial cut-outs with soft torn edges.
- **Strips (10):**
  - Long and thin, from 3:1 to 8:1, with varied widths.
  - They alternate between running along the pull and across it, with a little random angle.
  - The ends are torn rougher than the long sides.
  - Three curl up at one end. Each curled end has a gradient to a lighter edge, a faint crease where it bends, and a thin soft shadow thrown a little further out.
- **Torn edges everywhere:**
  - Every outline is walked in small steps and pushed in and out along its normal by smoothed noise plus fine jitter.
  - Each edge gets a slightly lighter torn rim and a fringe of short, curved, lighter fibres poking outward.
- **Crumbs:** clusters of 3–6 tiny rolled pills at four outline corners and at four points on the die-cut edge. Each is shaded like a rolled ball (lit toward the key light) with its own small shadow, plus a few stray fibres.
- **Material:**
  - Matte paper in five tones from cream to light grey. Every piece is filled with a procedural grain pattern: speckle noise plus faint fibres, not flat colour.
  - Each piece has a thin contact shadow.
  - Three pieces keep a thin edge of the sticker's pink.
  - Every tone is at or under ~0.5 linear luminance, under the 0.55 bloom threshold. Nothing glows.
- **Fixed seed:** unchanged. The texture is drawn once, so every peel leaves identical residue that never builds up.
- **Re-sticking:** when "click me" sticks back down, the residue still shows round its edges.
- **Sizing:** a first pass used smaller pieces, which looked like scattered specks from the front camera. Patches (1.7–2.6 cells across) and strips (2–4.6 cells long) were enlarged until they read as a torn label.

## Stage 4: finish

Checked against the production build (`npm run build` + `vite preview`).

- **Build:** clean. The three.js chunk-size notice was ignored as instructed.
- **Normal motion, 1440×900 and 1920×1080:**
  - Both views render, with no overlaps (`__collisions()` empty in both views).
  - Full round trip works: click me → top view → projects → the sheet arcs in → Escape → the crumple exits right, and focus returns to "Projects".
  - No console errors or warnings.
- **Reduced motion:** the view cuts, the sheet appears instantly with focus on "close", Escape closes it with focus restored, and there are no console errors.

### Noted, not changed
- **The front view frames a larger mat under reduced motion.** With reduced motion the second LED sign shows its text as a static four-line block instead of scrolling (Phase 2 behaviour). The rig is taller, so the camera frames a larger mat.
  - The front-view stickers keep their screen spots, so on the mat, and therefore in the top view, the roles and the residue sit in different places from the animated version.
  - Nothing overlaps in either view. Fixing it would mean changing the signs or the camera, which this round rules out.
- **The collision check is strict in that mode.** Under reduced motion, `__collisions()` reports click me within its 8 px safety gap of creative technologist (3 px) and product designer (5 px). The check compares rectangles projected from 3D bounds, which reach well past the stepped die-cuts; the screenshots show clear gaps of tens of pixels.
  - Small offset nudges didn't change the reported gap, so they were reverted, and Stage 1 stays a pure swap.

# Residue removal test

**Done.** The peel residue is switched off behind one flag. The code is kept.

- **The flag:** `RESIDUE_ENABLED` in `src/stickers/config.js`, set to `false`. Setting it to `true` brings the residue back exactly as it was in revision 2, stage 3.
- **When it's off:**
  - `makeSticker` (`src/stickers/generator.js`) doesn't draw the residue texture or create its material, geometry or mesh. `sticker.residue` is `null`.
  - The peel in `src/experience.js` skips the residue lines when there's none. Nothing is created, added to the scene or rendered.
  - With the flag a build-time constant, Vite drops the residue drawing code from the production bundle altogether.
- **Unchanged:** the peel itself (curl, lift, fade, contact-shadow fade), the camera tip, and the re-stick on "back".
- **Verified on the production build** (1440×900 at 2× pixel density):
  - Peeled "click me" → top view: the mat where the sticker was is clean.
  - "back" → front view: "click me" is stuck back down with clean mat round it.
  - Nothing appeared during the peel either.
  - Build clean, no console errors.
