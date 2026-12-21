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
import { createOverlay } from './ui/overlay.js';
import { createSheet } from './ui/sheet.js';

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
const TIP_AT = 0.8; // the camera starts tipping over during the last 20% of the peel
const TIP_TIME = 1.0; // s, front view to top-down
const SIGN_TILT = 0.14; // rad the signs lean back as they fade
const POP_TIME = 0.28; // s, top-view stickers appearing

// Top-view stickers, placed on the mat: centre as a fraction of the mat's half
// width (u, right) and half depth (v, down the screen), width as a fraction of the mat width.
const TOP_STICKERS = {
  projects: { text: 'projects', fill: STICKER_COLORS.lime, u: -0.2, v: -0.12, frac: 0.2, yaw: -0.05 },
  about: { text: 'about', fill: STICKER_COLORS.pink, u: 0.24, v: 0.06, frac: 0.15, yaw: 0.07 },
  back: { text: 'back', fill: STICKER_COLORS.yellow, u: -0.8, v: -0.72, frac: 0.085, yaw: 0.06 },
};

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

  /** Top-view stickers sit at fixed spots on the mat. */
  function placeTop(s) {
    const { u, v, frac, yaw } = s.spec;
    const m = api.matRect;
    s.root.position.set(m.x + (u * m.width) / 2, api.matTopY, m.z + (v * m.depth) / 2);
    s.root.scale.setScalar((frac * m.width) / s.width);
    s.baseYaw = yaw;
    s.root.rotation.y = yaw;
  }

  const click = frontSticker(FRONT_STICKERS.click);
  const tech = frontSticker(FRONT_STICKERS.tech);
  const projects = frontSticker(TOP_STICKERS.projects);
  const about = frontSticker(TOP_STICKERS.about);
  const back = frontSticker(TOP_STICKERS.back);
  const topStickers = [projects, about, back]; // tab order
  const layout = () => {
    [click, tech].forEach(placeFront);
    topStickers.forEach(placeTop);
  };
  layout();
  cleanup.push(api.onLayout(layout));

  // --- tweens, run from the frame loop (reduced motion: jump to the end) ---
  // Dev only: window.__clock (ms) overrides the tween clock, to step through frames.
  const clock = () => (import.meta.env.DEV && window.__clock != null ? window.__clock : performance.now());
  const tweens = new Set();
  function animate(seconds, fn) {
    return new Promise((resolve) => {
      if (reduced() || seconds <= 0) {
        fn(1);
        resolve();
        return;
      }
      tweens.add({ start: clock(), seconds, fn, resolve });
    });
  }
  // Wall-clock time (like the camera tween), so slow frames don't put them out of step.
  function runTweens(now) {
    for (const tw of tweens) {
      const k = clamp01((now - tw.start) / 1000 / tw.seconds);
      tw.fn(k);
      if (k >= 1) {
        tweens.delete(tw);
        tw.resolve();
      }
    }
  }

  // --- top-view stickers: hidden until the camera arrives, then they pop on ---
  const hover = new Map(); // sticker -> { v, target }
  const hits = new Map(); // sticker -> hit area
  function addTopHit(s, label, onActivate) {
    const h = { v: 0, target: 0 };
    hover.set(s, h);
    const hit = createHitArea(layer, { label, onActivate, onHover: (on) => (h.target = on ? 1 : 0) });
    hits.set(s, hit);
  }
  addTopHit(projects, 'Projects', () => openSection('projects', projects));
  addTopHit(about, 'About', () => openSection('about', about));
  addTopHit(back, 'Back to the front view', () => setView('front'));
  function openSection(name, sticker) {
    if (busy || view !== 'top') return;
    sheet.open(name, hits.get(sticker).el);
  }
  function setTopShown(k) {
    for (const s of topStickers) {
      s.root.visible = k > 0;
      s.setOpacity(k);
      s.shown = k;
      // Slapped on: drops from slightly above and settles.
      s.popY = s.width * 0.25 * (1 - easeOutCubic(k));
    }
  }
  setTopShown(0);

  // --- sheets ---
  const overlay = createOverlay(api);
  const sheet = createSheet({
    root: api.container.parentElement,
    overlay,
    reduced,
    animate,
    inertTargets: () => [layer, document.querySelector('.skip-link')].filter(Boolean),
  });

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
  function startPeel() {
    setView('top');
  }

  // --- views ---
  let view = 'front';
  let busy = false;
  const allHits = () => [clickHit, ...hits.values()];
  /** Signs: fade with a slight backward lean (0 = gone). */
  const setSigns = (f) => api.setSignsFade(f, SIGN_TILT * (1 - f));

  async function setView(name, { animate: animated = true } = {}) {
    if (name === view || busy) return;
    const instant = !animated || reduced();
    busy = true;
    allHits().forEach((h) => h.setDisabled(true));
    const hadFocus = layer.contains(document.activeElement);
    view = name;

    if (name === 'top') {
      peeling = true;
      const run = (seconds, fn) => (instant ? (fn(1), Promise.resolve()) : animate(seconds, fn));
      // Peel; the camera tips over and the signs fade during its last 20%.
      const peelDone = run(PEEL_TIME, setPeel);
      if (!instant) await animate(PEEL_TIME * TIP_AT, () => {});
      clickHit.setVisible(false);
      const camDone = api.setView('top', { animate: !instant, duration: TIP_TIME * 1000 });
      const signsDone = run(TIP_TIME * 0.75, (k) => setSigns(1 - smooth(k)));
      await Promise.all([peelDone, camDone, signsDone]);
      peeling = false;
      topStickers.forEach((s) => hits.get(s).setVisible(true));
      await run(POP_TIME, setTopShown);
    } else {
      // Back: the top stickers lift off, the camera returns, the signs come back
      // and "click me" sticks itself back down.
      const run = (seconds, fn) => (instant ? (fn(1), Promise.resolve()) : animate(seconds, fn));
      topStickers.forEach((s) => hits.get(s).setVisible(false));
      await run(POP_TIME * 0.7, (k) => setTopShown(1 - k));
      peeling = true;
      const camDone = api.setView('front', { animate: !instant, duration: TIP_TIME * 1000 });
      const signsDone = (async () => {
        if (!instant) await animate(TIP_TIME * 0.25, () => {});
        await run(TIP_TIME * 0.75, (k) => setSigns(smooth(k)));
      })();
      await camDone;
      await run(PEEL_TIME, (k) => setPeel(1 - k));
      await signsDone;
      peeling = false;
      clickHit.setVisible(true);
    }

    allHits().forEach((h) => h.setDisabled(false));
    busy = false;
    // Keep keyboard users where the action is.
    if (hadFocus || name === 'top') (name === 'top' ? hits.get(topStickers[0]) : clickHit).focus();
  }
  if (import.meta.env.DEV) window.__setPeel = (k) => ((peeling = true), setPeel(k));

  // Screen-space hit areas and hover for the top-view stickers.
  function updateTopStickers(dt) {
    for (const s of topStickers) {
      const h = hover.get(s);
      h.v = reduced() ? h.target : h.v + (h.target - h.v) * ease(dt * 14);
      // Hover: lift a few pixels toward the light (away from its shadow) and tilt a touch.
      const lift = s.width * 0.028 * h.v;
      s.lift.position.set(-lift * 0.6, (s.popY ?? 0) + lift, -lift * 0.5);
      s.lift.rotation.set(0.05 * h.v, -0.035 * h.v, 0.06 * h.v);
      // The shadow stays on the mat: it drifts out the other way and spreads.
      s.shadowBase ??= s.shadow.position.clone();
      s.shadow.position.set(s.shadowBase.x + lift * 0.5, s.shadowBase.y, s.shadowBase.z + lift * 0.4);
      s.shadow.scale.setScalar(1 + 0.05 * h.v);
      s.shadow.material.opacity = (0.42 + 0.18 * h.v) * s.shown;
      if (s.root.visible) project(s, hits.get(s));
    }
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
      runTweens(clock());
      updateTopStickers(dt);
      if (!peeling && peel === 0) {
        click.root.rotation.y = click.baseYaw + 0.035 * Math.sin(t * 17) * wiggle;
        click.setCurl(0.03 * wiggle + 0.075 * clickHover);
        project(click, clickHit);
      }
    })
  );

  return {
    setView,
    get view() {
      return view;
    },
    dispose() {
      sheet.dispose();
      overlay.dispose();
      cleanup.forEach((fn) => fn());
      allHits().forEach((h) => h.dispose());
      layer.remove();
      [click, tech, ...topStickers].forEach((s) => s.dispose());
      tweens.clear();
    },
  };
}
