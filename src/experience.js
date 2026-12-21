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
const PEEL_TIME = 0.9; // s
const PEEL_CURL_END = 0.75; // the curl sweeps the sticker over this part of the peel...
const PEEL_LIFT_START = 0.5; // ...while it lifts away and fades from here to the end

const ease = (k) => 1 - Math.exp(-k);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const easeOutCubic = (x) => 1 - (1 - x) ** 3;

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

  // --- tweens, run from the frame loop (reduced motion: jump to the end) ---
  const tweens = new Set();
  function animate(seconds, fn) {
    return new Promise((resolve) => {
      if (reduced() || seconds <= 0) {
        fn(1);
        resolve();
        return;
      }
      tweens.add({ t: 0, seconds, fn, resolve });
    });
  }
  function runTweens(dt) {
    for (const tw of tweens) {
      tw.t += dt;
      const k = clamp01(tw.t / tw.seconds);
      tw.fn(k);
      if (k >= 1) {
        tweens.delete(tw);
        tw.resolve();
      }
    }
  }

  // --- click me: hit area, hover, wiggle ---
  let clickHover = 0;
  let clickHoverTarget = 0;
  const clickHit = createHitArea(layer, {
    label: 'Click me: peel the sticker off and look down at the mat',
    onActivate: () => startPeel(),
    onHover: (on) => (clickHoverTarget = on ? 1 : 0),
  });
  clickHit.setVisible(true);

  // Peel state: 0 stuck down, 1 gone. While peeling the wiggle and hover stop.
  let peel = 0;
  let peeling = false;
  const liftDir = new THREE.Vector3();
  /** Pose the click-me sticker at peel progress k (0..1). */
  function setPeel(k) {
    peel = k;
    const c = 1 - (1 - clamp01(k / PEEL_CURL_END)) ** 1.6; // quick start, settles as it lets go
    const l = easeOutCubic(clamp01((k - PEEL_LIFT_START) / (1 - PEEL_LIFT_START)));
    click.setCurl(c * 0.92); // the last edge lets go as it lifts
    // Pulled up and back over itself, the way a hand peels from the corner
    // (root space: flat x -> x, flat y -> -z).
    liftDir.set(click.peelDir.x, 0, -click.peelDir.y).multiplyScalar(-click.width * 0.25 * l);
    click.lift.position.set(liftDir.x, click.width * 0.3 * l, liftDir.z);
    click.lift.rotation.set(0.25 * l, 0, 0.15 * l);
    click.setOpacity(1 - smooth(clamp01((k - 0.55) / 0.4)));
    click.shadow.material.opacity = 0.42 * (1 - smooth(clamp01(k / 0.6)));
    click.residue.visible = k > 0;
    click.residue.material.opacity = smooth(clamp01(k / 0.55));
    click.lift.visible = k < 1;
  }
  async function startPeel() {
    if (peeling || peel > 0) return;
    peeling = true;
    clickHit.setDisabled(true);
    await animate(PEEL_TIME, setPeel);
    clickHit.setVisible(false);
    peeling = false;
  }
  if (import.meta.env.DEV) window.__setPeel = (k) => ((peeling = true), setPeel(k));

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
      runTweens(dt);
      if (!peeling && peel === 0) {
        click.root.rotation.y = click.baseYaw + 0.035 * Math.sin(t * 17) * wiggle;
        click.setCurl(0.03 * wiggle + 0.075 * clickHover);
        project(click, clickHit);
      }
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
