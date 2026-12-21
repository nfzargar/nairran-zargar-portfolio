// Phase 2: the stickers on the mat and what they do.
//   const exp = await createExperience(sceneApi);
//   exp.dispose();
//
// Front view: a "click me" sticker (clickable, wiggles) and decorative role
// stickers. Top view: "projects", "about" and "back". All set in stickers/config.js.

import * as THREE from 'three';
import { loadStickerFont, makeSticker } from './stickers/generator.js';
import { CLICK_STICKER, ROLES, STICKER_PALETTE, TOP_STICKERS } from './stickers/config.js';
import { checkPalette } from './stickers/palette.js';
import { createHitArea } from './ui/hitArea.js';
import { createOverlay } from './ui/overlay.js';
import { createSheet } from './ui/sheet.js';

const WIGGLE_EVERY = 4.2; // s between wiggles
const WIGGLE_LENGTH = 0.8; // s
const PEEL_TIME = 0.9; // s
const PEEL_CURL_END = 0.75; // the curl sweeps the sticker over this part of the peel...
const PEEL_LIFT_START = 0.5; // ...while it lifts away and fades from here to the end
const TIP_AT = 0.8; // the camera starts tipping over during the last 20% of the peel
const TIP_TIME = 1.0; // s, front view to top-down
const SIGN_TILT = 0.14; // rad the signs lean back as they fade
const POP_TIME = 0.28; // s, top-view stickers appearing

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

  /** Build a sticker from its config entry (built at 1 world unit per em, then scaled). */
  function sticker(name, spec, clickable) {
    const s = makeSticker(spec.text, STICKER_PALETTE[spec.color], {
      em: 1,
      lightDir: api.lightDir,
      maxAnisotropy: api.maxAnisotropy,
    });
    Object.assign(s, { name, spec, clickable });
    api.scene.add(s.root);
    return s;
  }
  /** Size from the mat; position from the front view's screen (front) or the mat (top). */
  function place(s) {
    const m = api.matRect;
    s.root.scale.setScalar(s.spec.size * m.width);
    if (s.spec.front) {
      const { x, y, yaw } = s.spec.front;
      const p = api.frontGroundAt(x, y);
      if (p) s.root.position.copy(p);
      s.baseYaw = yaw;
    } else {
      const { u, v, yaw } = s.spec.top;
      s.root.position.set(m.x + (u * m.width) / 2, api.matTopY, m.z + (v * m.depth) / 2);
      s.baseYaw = yaw;
    }
    s.root.rotation.y = s.baseYaw;
  }

  const click = sticker('click me', CLICK_STICKER, true);
  const roles = ROLES.map((r) => sticker(r.text, r, false));
  const projects = sticker('projects', TOP_STICKERS.projects, true);
  const about = sticker('about', TOP_STICKERS.about, true);
  const back = sticker('back', TOP_STICKERS.back, true);
  const topStickers = [projects, about, back]; // tab order
  const all = [click, ...roles, ...topStickers];
  const layout = () => all.forEach(place);

  // Screen readers get the roles from a visually hidden paragraph.
  const rolesText = document.querySelector('#roles-text');
  if (rolesText) rolesText.textContent = ROLES.map((r) => r.text[0].toUpperCase() + r.text.slice(1)).join(', ');

  layout();
  cleanup.push(api.onLayout(layout));

  if (import.meta.env.DEV) {
    const problems = checkPalette(
      all.map((s) => ({ name: s.name, color: s.spec.color, clickable: s.clickable, position: s.root.position })),
      0.25
    );
    problems.forEach((p) => console.warn(`Sticker colours: ${p}`));
    window.__stickers = all;
    // window.__collisions(): screen-rect overlaps between visible stickers and the signs.
    window.__collisions = () => {
      const rects = all
        .filter((s) => s.root.visible && s.lift.visible)
        .map((s) => {
          const p = toScreen(s.outline('outline', []));
          const xs = p.map((q) => q[0]);
          const ys = p.map((q) => q[1]);
          return { name: s.name, l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
        });
      for (const box of api.signsBoxes()) {
        const c = [];
        for (const x of [box.min.x, box.max.x])
          for (const y of [box.min.y, box.max.y])
            for (const z of [box.min.z, box.max.z]) c.push(new THREE.Vector3(x, y, z));
        const p = toScreen(c);
        const xs = p.map((q) => q[0]);
        const ys = p.map((q) => q[1]);
        rects.push({ name: 'signs', l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) });
      }
      const hits = [];
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i];
          const b = rects[j];
          if (a.name === 'signs' && b.name === 'signs') continue;
          const gap = Math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b);
          if (gap < 8) hits.push(`${a.name} / ${b.name} (gap ${Math.round(gap)}px)`);
        }
      return hits;
    };
  }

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
  let residueShown = 0;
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
    // The residue appears as it comes off and then stays, even after "click me"
    // sticks itself back down (it shows round the edge). One layer, fixed seed:
    // identical every time, never piling up.
    // Only when RESIDUE_ENABLED (sticker config); otherwise there is none.
    if (click.residue) {
      residueShown = Math.max(residueShown, smooth(clamp01(k / 0.55)));
      click.residue.visible = residueShown > 0;
      click.residue.material.opacity = residueShown;
    }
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

  // --- screen projection for hit areas: the die-cut outline and its focus ring ---
  const pts = [];
  const v = new THREE.Vector3();
  function toScreen(points) {
    const w = api.container.clientWidth;
    const h = api.container.clientHeight;
    return points.map((c) => {
      v.copy(c).project(api.camera);
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    });
  }
  function project(sticker, hit) {
    const shape = toScreen(sticker.outline('outline', pts));
    hit.setShape(shape, toScreen(sticker.outline('ring', pts)));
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
      all.forEach((s) => s.dispose());
      tweens.clear();
    },
  };
}
