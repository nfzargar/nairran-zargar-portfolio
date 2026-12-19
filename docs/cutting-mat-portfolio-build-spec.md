# Cutting Mat Portfolio: Build Spec for Claude Code

Owner: Nairran Zargar (CS major, Design minor, Knox College). Goal: a portfolio for creative technologist and product design internships. Written 2026-12-19.

Build in order. Finish and check each phase before starting the next. Do not add features that are not in this document. If something is marked OPEN, use the stated default and leave a `TODO(nairran)` comment instead of asking or inventing content.

## Concept in one paragraph

A desk scene. A green self-healing cutting mat with two vintage amber dot-matrix LED signs on it. The visitor clicks a "click me" sticker, the camera tips from a front view to a top-down view, and the mat fills the screen with stickers. Plain lowercase text stickers are the links. Picture stickers (his own stuff) are decoration only. No page scrolling on the main screen; everything is click-based. Case studies open as readable paper sheets over the mat.

## Stack

- Vite + vanilla JS (no framework unless a phase truly needs it). Deploy on Vercel.
- CSS 3D transforms for the camera move. Canvas 2D for the LED signs. No Three.js for v1.
- Mobile must work. Respect `prefers-reduced-motion`.
- Assets in `/public/stickers/`, `/public/projects/`.

## Design rules (apply to every phase)

1. Clickable means plain lowercase text on a paper or tape background: `projects`, `about`, `resume`, `talk to me`. These get a hover lift (a few px), a soft growing shadow and a slight tilt. Keep it subtle.
2. Decoration stickers (Hot Wheels car, food, Clash of Clans, fragrance, paint) are never clickable, no hover effect, no pointer cursor. They are small and lower contrast than the clickable ones.
3. Add scraps and clutter (paper offcuts, tape bits, ruler edge) as pure decoration, same rules as rule 2. The mat should look used, not clean.
4. No brand logos or copyrighted artwork. Stickers are his own photos (cutout with white border) or his own drawings.
5. A visitor who skips the click-me sticker must still be able to reach the work (see phase 7 fallback).

## Phase 0: Setup

- Vite project, folder structure, Vercel deploy of a blank page, a `README.md` that links to this spec.
- CSS variables for colors, a font stack, and one breakpoint for mobile.
- Done when: blank page is live on a Vercel URL.

## Phase 1: First screen (static, no clicks yet)

- Full-viewport gradient background. OPEN: exact colors. Default: a muted two-color gradient that sits well with a green mat.
- Mat in the center, about 80% of the screen, with grid lines and measurement marks like a real cutting mat. OPEN: what shows in the side borders. Default: the gradient.
- Two LED signs on the mat, each with a dark housing and amber dots (reference: a classic 5x7 dot-matrix scroller, amber on black):
  - Big sign: his name. Default text: `NAIRRAN ZARGAR`. OPEN: whether to use the full name `Nairran Farooq Zargar`; if used, it must fit without scrolling on mobile. Static, does not scroll.
  - Small sign, below or beside it: the one-liner, scrolling right to left in a loop. OPEN: the sentence. Placeholder: `CS + DESIGN STUDENT BUILDING INTERACTIVE THINGS`. Keep final text to about 8 to 10 words and a speed where the whole sentence is readable in one pass.
- Build the LED renderer as a reusable function: `renderLed(canvas, text, options)` with a small bitmap font, dot size, gap, on/off colors, and a soft glow on lit dots.
- Reduced motion: the one-liner shows static (wrapped if needed), no scrolling.
- Done when: both signs look like the reference photo, the text is legible at desktop and phone widths, and the scroll loops without a jump.

## Phase 2: Click-me sticker and camera move

- A "click me" sticker in the bottom right area of the first screen. Make it obvious: big enough, a slight wiggle or pulse.
- On click, the scene transitions from front view to top-down. Implement with CSS `perspective` and a `rotateX` transform on the scene wrapper, with easing. About 1 second.
- During the transition the LED signs tilt away or fade out gracefully (decide in implementation; keep it simple). After it, the top-down mat is shown.
- Keyboard accessible (button element, focus ring, Enter/Space).
- Reduced motion: skip the animation, cut straight to top-down.
- Done when: the move is smooth at 60 fps on a normal laptop and can be triggered by keyboard.

## Phase 3: Top-down mat and stickers

- Place stickers on the mat in a hand-arranged (not random) layout. Positions are percentages so it scales.
- Clickable stickers: `projects`, `about`, `resume` (also reachable from about, see phase 5), `talk to me`. OPEN: whether `resume` and `talk to me` get their own sticker or live inside `about`. Default: only `projects` and `about` as stickers, with resume and contact inside about, plus a small always-visible email and LinkedIn label on the mat edge. Build the stickers as data so adding one is one line.
- Fourth sticker for his art and play work. OPEN: name (ideas: `explorations`, `fuckery`, `having fun`). Default label: `explorations`. Leave it linking to a placeholder panel until phase 6.
- Decoration stickers: five to six PNGs with transparent backgrounds. Use placeholder images until he supplies real ones: Hot Wheels car, food, Clash of Clans (own drawing, e.g. a coin or barbarian face), fragrance bottle, paint.
- Hover lift on clickable stickers only (design rule 1).
- Done when: the mat looks lived-in, the clickable stickers are clearly distinguishable from decoration, and it works on a phone-sized screen (stickers reflow or scale, nothing overlaps the clickable ones).

## Phase 4: Notepad and case study sheets

- Clicking `projects` slides in a notepad over the mat listing the projects as lines. Projects: `Ballr`, `Walking Through` (the 3D Whitcomb Art Center, a.k.a. WAC), `X Journal`. Two strong entries beat three thin ones: it is fine to ship with the third marked "coming soon".
- Clicking a line opens a case study sheet: a large sheet of paper that slides up over the mat, the mat dims behind it. Normal reading width, real typography, images, a close button, Escape to close, scroll inside the sheet only.
- Case study content is loaded from one markdown or JSON file per project in `/content/projects/`, so text can be edited without touching code.
- Case study template (use for all three): title, one-line summary, role and tools, problem, process, result, links (live demo, repo), images. Use placeholder text; do not invent facts or numbers. `TODO(nairran)` for anything not provided.
- Done when: a sheet opens, reads well on desktop and phone, and closes by button, Escape and clicking the dimmed mat.

## Phase 5: About, contact and resume

- `about` opens a sheet in the same style: his story, a photo, and underneath a `resume` download button (PDF in `/public/`) and contact links (email, LinkedIn, GitHub). OPEN: the story text, he is writing it. Use clearly marked placeholder copy.
- Small always-visible contact label at the mat edge (email and LinkedIn), so contact never needs hunting.
- Done when: the resume downloads, the links open correctly, and the sheet matches the case study style.

## Phase 6: Explorations panel

- Same sheet or notepad pattern, showing a grid of his artwork and experiments (images with short captions). Content from `/content/explorations/`.
- Done when: it works with three to six placeholder items. This is the lowest priority phase: skip it for the first deploy if time is short.

## Phase 7: Fallbacks, accessibility, polish, ship

- Plain-HTML fallback: a visually hidden or small "skip the intro" link that goes straight to the top-down view, and a no-JS or text-only list of the projects, about and contact links.
- Accessibility: all clickable stickers are real buttons or links with labels, visible focus states, sufficient contrast on LED signs and sheets, alt text on content images (decoration images get empty alt).
- Performance: stickers as optimized WebP, target a first-load total under about 2 MB.
- Test on a real phone, a laptop and a large monitor.
- Meta tags, favicon, and an Open Graph image (a screenshot of the first screen).
- Done when: it is live on a Vercel URL, the Ballr case study and about are real (not placeholder), and every link works. Ship that, then improve.

## What he still has to provide

- The one-liner sentence and the final decision on the name sign.
- Sticker photos and drawings, five to six.
- About text and the Ballr case study (then Walking Through and X Journal).
- The name of the explorations section.
- Gradient colors if he has a preference.

## Working rule

When a phase hits a problem, do not change the concept. Time-box the problem, try at least two different approaches, and report what was tried before proposing a different design.
