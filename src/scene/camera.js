// Camera: a low front view looking slightly down at the rig, and a straight
// top-down view of the mat. setView tweens between them. Pointer parallax is
// a tiny orbit around the target (under 2°), off with reduced motion.

import * as THREE from 'three';

// Camera above the target, looking down. Steep enough that the desk fills most of
// the frame and little empty space shows above the signs.
const FRONT_ELEVATION = THREE.MathUtils.degToRad(25); // camera tilt (lower = flatter)
// Framing reference: the signs sit on screen where they would with a 38° camera
// aimed at TARGET_HEIGHT, whatever FRONT_ELEVATION is.
const FRAMING_ELEVATION = THREE.MathUtils.degToRad(38);
const RIG_SCREEN_WIDTH = 0.76; // the rig fills ~76% of the screen width
const RIG_SCREEN_HEIGHT = 0.44; // ...or at most 44% of the screen height
// Aim below the rig, so the signs sit in the upper part of the frame and the mat
// fills the lower part, but never so low that the top of the name sign leaves the
// frame: the aim rises until the rig's top is at or below TOP_LIMIT.
const TARGET_HEIGHT = 0.05; // fraction of the rig height
const TOP_LIMIT = 0.8; // NDC y (1 = top edge of the screen)
const TOP_MARGIN = 1.06; // top view: a little desk around the mat
const PARALLAX_YAW = THREE.MathUtils.degToRad(1.6);
const PARALLAX_PITCH = THREE.MathUtils.degToRad(0.9);

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createCameraRig({ reducedMotion }) {
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 300);
  const probe = new THREE.PerspectiveCamera(); // for framing in poseFor

  let bounds = { width: 10, height: 3, depth: 0.3 };
  let topFrame = null; // { x, z, width, depth } of the mat, for the top view
  let view = 'front';
  let tween = null; // { from, to, start, duration }
  const pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };

  const pointer = new THREE.Vector2(); // -1..1
  const parallax = new THREE.Vector2(); // smoothed

  /** Distance at which a box of (w, h) fills the given screen fractions. */
  function fitDistance(w, h, fracW, fracH) {
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    return Math.max(w / fracW / (2 * Math.tan(hfov / 2)), h / fracH / (2 * Math.tan(vfov / 2)));
  }

  function poseFor(name) {
    if (name === 'top') {
      // Straight down at the whole mat (set by setTopFrame), far edge at the top of the screen.
      const f = topFrame ?? { x: 0, z: bounds.height * 0.6, width: bounds.width * 1.5, depth: bounds.width * 0.9 };
      const d = fitDistance(f.width * TOP_MARGIN, f.depth * TOP_MARGIN, 1, 1);
      const target = new THREE.Vector3(f.x, 0, f.z);
      return { pos: target.clone().add(new THREE.Vector3(0, d, 0)), target, up: new THREE.Vector3(0, 0, -1) };
    }
    const d = fitDistance(bounds.width, bounds.height, RIG_SCREEN_WIDTH, RIG_SCREEN_HEIGHT) + bounds.depth;
    probe.fov = camera.fov;
    probe.aspect = camera.aspect;
    probe.updateProjectionMatrix();
    const top = new THREE.Vector3(0, bounds.height, bounds.depth / 2);
    const offsetAt = (elev) => new THREE.Vector3(0, Math.sin(elev) * d, Math.cos(elev) * d);
    // Screen height (NDC y) of the rig's top for a given elevation and aim height.
    const topAt = (elev, y) => {
      const target = new THREE.Vector3(0, y, 0);
      probe.position.copy(target).add(offsetAt(elev));
      probe.lookAt(target);
      probe.updateMatrixWorld();
      return top.clone().project(probe).y;
    };
    // Aim height that puts the rig's top at screen height ndcY (topY falls as the aim rises).
    const aimFor = (elev, ndcY) => {
      let lo = -bounds.height * 2;
      let hi = bounds.height * 2;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (topAt(elev, mid) > ndcY) lo = mid;
        else hi = mid;
      }
      return hi;
    };

    // Where the rig's top sits on screen: set by the reference framing, aim at
    // TARGET_HEIGHT from FRAMING_ELEVATION, kept at or below TOP_LIMIT.
    const screenTop = Math.min(topAt(FRAMING_ELEVATION, bounds.height * TARGET_HEIGHT), TOP_LIMIT);
    // The actual camera can be flatter or steeper; aim so the signs stay put on screen.
    const target = new THREE.Vector3(0, aimFor(FRONT_ELEVATION, screenTop), 0);
    return { pos: target.clone().add(offsetAt(FRONT_ELEVATION)), target, up: new THREE.Vector3(0, 1, 0) };
  }

  function setPose(p) {
    pose.pos.copy(p.pos);
    pose.target.copy(p.target);
    pose.up.copy(p.up);
  }

  /** Move to 'front' or 'top'. Animated unless { animate: false } or reduced motion. */
  function setView(name, { animate = true, duration = 1000 } = {}) {
    view = name;
    const to = poseFor(name);
    if (!animate || reducedMotion()) {
      tween = null;
      setPose(to);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      tween = {
        from: { pos: pose.pos.clone(), target: pose.target.clone(), up: pose.up.clone() },
        to,
        start: performance.now(),
        duration,
        resolve,
      };
    });
  }

  /** The area the top view frames (the mat). */
  function setTopFrame(f) {
    topFrame = f;
    if (tween) tween.to = poseFor(view);
    else if (view === 'top') setPose(poseFor('top'));
  }

  function setBounds(b) {
    bounds = b;
    if (!tween) setPose(poseFor(view));
  }

  function resize(aspect) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (tween) tween.to = poseFor(view);
    else setPose(poseFor(view));
  }

  function onPointer(e) {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  }
  window.addEventListener('pointermove', onPointer, { passive: true });

  const offset = new THREE.Vector3();
  const right = new THREE.Vector3();
  function update(now) {
    if (tween) {
      const t = Math.min(1, (now - tween.start) / tween.duration);
      const k = easeInOutCubic(t);
      pose.pos.lerpVectors(tween.from.pos, tween.to.pos, k);
      pose.target.lerpVectors(tween.from.target, tween.to.target, k);
      pose.up.lerpVectors(tween.from.up, tween.to.up, k).normalize();
      if (t === 1) {
        tween.resolve();
        tween = null;
      }
    }

    // Parallax only in the front view, eased toward the pointer.
    const enabled = view === 'front' && !tween && !reducedMotion();
    parallax.lerp(enabled ? pointer : new THREE.Vector2(), 0.06);

    offset.subVectors(pose.pos, pose.target);
    offset.applyAxisAngle(pose.up, -parallax.x * PARALLAX_YAW);
    right.crossVectors(pose.up, offset).normalize();
    offset.applyAxisAngle(right, -parallax.y * PARALLAX_PITCH);

    camera.position.copy(pose.target).add(offset);
    camera.up.copy(pose.up);
    camera.lookAt(pose.target);
  }

  return {
    camera,
    setView,
    setBounds,
    setTopFrame,
    resize,
    update,
    get view() {
      return view;
    },
    get moving() {
      return tween !== null;
    },
    /** The resting front pose (no parallax), for layout. */
    frontPose() {
      return poseFor('front');
    },
    get distance() {
      return pose.pos.distanceTo(pose.target);
    },
    dispose() {
      window.removeEventListener('pointermove', onPointer);
    },
  };
}
