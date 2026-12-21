// Phase 2: the stickers on the mat and what they do.
//   const exp = await createExperience(sceneApi);
//   exp.dispose();
//
// Front view: a "click me" sticker (bottom right, clickable, wiggles) and a
// "creative technologist" sticker (bottom left, decorative).

import * as THREE from 'three';
import { loadStickerFont, makeSticker } from './stickers/generator.js';
import { STICKER_COLORS } from './stickers/config.js';
import { createHitArea } from './ui/hitArea.js';

// Front-view placement in screen space (NDC of the resting front view):
// centre x, y and the sticker's half-width as a fraction of the screen width.
const FRONT_STICKERS = {
  click: { text: 'click me', fill: STICKER_COLORS.pink, x: 0.58, y: -0.64, half: 0.2, yaw: -0.08 },
  tech: { text: 'creative technologist', fill: STICKER_COLORS.orange, x: -0.52, y: -0.62, half: 0.27, yaw: 0.05 },
};

const WIGGLE_EVERY = 4.2; // s between wiggles
const WIGGLE_LENGTH = 0.8; // s

const ease = (k) => 1 - Math.exp(-k);

export async function createExperience(api) {
  await loadStickerFont();
  const reduced = api.reducedMotion;
  const cleanup = [];

  // Hit areas live in a layer over the canvas.
  const layer = document.createElement('div');
  layer.className = 'sticker-layer';
  api.container.after(layer);

  /** Make a sticker that sits at a screen position of the front view. */
  function frontSticker(spec) {
    const s = makeSticker(spec.text, spec.fill, {
      width: 1,
      lightDir: api.lightDir,
      maxAnisotropy: api.maxAnisotropy,
    });
    s.spec = spec;
    api.scene.add(s.root);
    return s;
  }
  function placeFront(s) {
    const { x, y, half, yaw } = s.spec;
    const p = api.frontGroundAt(x, y);
    const l = api.frontGroundAt(x - half, y);
    const r = api.frontGroundAt(x + half, y);
    if (!p || !l || !r) return;
    s.root.position.copy(p);
    s.root.scale.setScalar(l.distanceTo(r) / s.width);
    s.baseYaw = yaw;
    s.root.rotation.y = yaw;
  }

  const click = frontSticker(FRONT_STICKERS.click);
  const tech = frontSticker(FRONT_STICKERS.tech);
  const layout = () => [click, tech].forEach(placeFront);
  layout();
  cleanup.push(api.onLayout(layout));

  // --- click me: hit area, hover, wiggle ---
  let clickHover = 0;
  let clickHoverTarget = 0;
  const clickHit = createHitArea(layer, {
    label: 'Click me: peel the sticker off and look down at the mat',
    onActivate: () => startPeel(),
    onHover: (on) => (clickHoverTarget = on ? 1 : 0),
  });
  clickHit.setVisible(true);

  function startPeel() {
    // Stage 3.
  }

  // --- screen projection for hit areas ---
  const corners = [];
  const v = new THREE.Vector3();
  function project(sticker, hit) {
    const w = api.container.clientWidth;
    const h = api.container.clientHeight;
    sticker.corners(corners);
    hit.setQuad(
      corners.map((c) => {
        v.copy(c).project(api.camera);
        return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
      })
    );
  }

  cleanup.push(
    api.onFrame((dt, now) => {
      const t = now / 1000;
      clickHover = reduced() ? clickHoverTarget : clickHover + (clickHoverTarget - clickHover) * ease(dt * 12);

      // Gentle wiggle every few seconds: a small twist and the corner lifting, as if
      // it wants to be peeled. Hovering or focusing lifts the corner a little more.
      let wiggle = 0;
      if (!reduced()) {
        const phase = t % WIGGLE_EVERY;
        if (phase < WIGGLE_LENGTH) wiggle = Math.sin((Math.PI * phase) / WIGGLE_LENGTH);
      }
      click.root.rotation.y = click.baseYaw + 0.035 * Math.sin(t * 17) * wiggle;
      click.setCurl(0.03 * wiggle + 0.075 * clickHover);

      project(click, clickHit);
    })
  );

  return {
    dispose() {
      cleanup.forEach((fn) => fn());
      clickHit.dispose();
      layer.remove();
      click.dispose();
      tech.dispose();
    },
  };
}
