// Scene assembly: desk, mat, sign rig, lights, fog, render loop.
//   const scene = createScene(container, { name, oneLiner });
//   scene.setView('top', { animate: true });   // phase 2
//   scene.dispose();

import * as THREE from 'three';
import { textWidth, wrapText } from '../font.js';
import { createRenderer } from './renderer.js';
import { createCameraRig } from './camera.js';
import { createDeskAndMat } from './mat.js';
import { createLedSign, createHousingMaterial, ledUniforms } from './ledSign.js';
import { createRig } from './rig.js';
import { createStudioEnvironment } from './environment.js';
import { addGlare, glare, setSunFromRay } from './glare.js';

const NAME_PITCH = 0.1; // world units per LED dot
const LINE_PITCH = 0.06;
const LINE_WIDTH = 0.78; // one-liner face width as a fraction of the name sign
// Where the one-liner's left end sits under the name sign (0 = left end, 0.5 = middle).
const LINE_START = 0.5;
const LINE_START_NARROW = 0.3;
const SCROLL_SPEED = 36; // dot columns per second (6 columns = 1 character)
const SCROLL_SPEED_NARROW = 24; // slower when only a few characters show at once
const NARROW = 640; // px, keep in sync with styles.css
// The mouse acts as the sun for the chrome glare.
const POINTER_EASE = 8; // per second; how quickly the sun follows the mouse
const SUN_FADE = 3; // per second; the sun fades in after the first pointer move
const SUN_STRENGTH = 0.6; // brightness of the mouse glare (1 = original)
// Empty desk left and right of the mat, as a fraction of the view width at the signs.
const MAT_MARGIN = 0.03;
// Gap between the name sign's bottom edge and the mat's far edge, in screen units (NDC, 2 = full height).
const MAT_UNDER_NAME = 0.03;

// Soft round falloff, white in the middle, transparent at the edge.
function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function cssColor(name) {
  return new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
}

export function createScene(container, { name, oneLiner }) {
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => reducedQuery.matches;
  const mobile = () =>
    window.matchMedia('(pointer: coarse)').matches || container.clientWidth <= NARROW;

  const colors = { on: cssColor('--led-on'), off: cssColor('--led-off'), bg: cssColor('--led-bg') };
  const fogColor = cssColor('--desk-far');

  // --- renderer, scene, camera ---
  const r = createRenderer(container, { bloom: !mobile() }); // bloom off by default on mobile
  const scene = new THREE.Scene();
  scene.background = fogColor;
  scene.fog = new THREE.Fog(fogColor, 10, 40);
  const cam = createCameraRig({ reducedMotion: reduced });
  r.setScene(scene, cam.camera);

  // Reflections: a neutral grey dome, so nothing tints the chrome. Full strength
  // on chrome (set per material), faint on everything else.
  const envTex = createStudioEnvironment(r.renderer, {
    sky: new THREE.Color('#c2c3bf'),
    ground: new THREE.Color('#5f5e5a'),
  });
  scene.environment = envTex;
  scene.environmentIntensity = 0.22;

  // --- lights ---
  // Gentle neutral fill: grey below, not mat-coloured, so no blue bounce on the signs.
  const fill = new THREE.HemisphereLight('#f3f2ee', '#6f6e69', 0.6);
  scene.add(fill);

  const key = new THREE.DirectionalLight('#fff3e4', 1.9);
  key.castShadow = true;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = mobile() ? 4 : 8; // soft edges (PCF)
  scene.add(key, key.target);

  // Very faint red cast on the mat in front of each face. A soft additive decal
  // rather than a light, so it never puts red glints on the chrome.
  const glowTex = radialTexture();
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: colors.on,
    transparent: true,
    opacity: 0.03, // red on blue reads purple, so keep it very faint
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  glowGeo.rotateX(-Math.PI / 2);
  // The rig and its mat glow share one group.
  const pivot = new THREE.Group();
  scene.add(pivot);
  const glows = [0, 1].map(() => {
    const m = new THREE.Mesh(glowGeo, glowMat);
    m.renderOrder = 1;
    pivot.add(m);
    return m;
  });

  // --- desk + mat ---
  const mat = createDeskAndMat({
    deskColor: cssColor('--desk'),
    matColor: cssColor('--mat-blue'),
    edgeColor: cssColor('--mat-edge'),
    maxAnisotropy: r.renderer.capabilities.getMaxAnisotropy(),
  });
  scene.add(mat.mesh);
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  // Size the mat from the resting front view: its far edge lands just under the
  // name sign on screen, its near edge runs off the bottom of the screen, and a
  // little desk shows left and right at the signs' depth. Landscape (32 x 16) on
  // wide screens, portrait (16 x 32) on tall ones.
  const layoutCam = new THREE.PerspectiveCamera();
  const signPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const nameBox = new THREE.Box3();
  const nameBottom = new THREE.Vector3();
  const cast = (x, y, plane) => {
    raycaster.setFromCamera(ndc.set(x, y), layoutCam);
    return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  };
  function layoutMat() {
    if (!signs) return;
    const pose = cam.frontPose();
    layoutCam.copy(cam.camera);
    layoutCam.position.copy(pose.pos);
    layoutCam.up.copy(pose.up);
    layoutCam.lookAt(pose.target);
    layoutCam.updateMatrixWorld();

    // Screen height of the name sign's bottom edge, then the desk point just below it.
    signs.rig.group.updateWorldMatrix(true, true);
    nameBox.setFromObject(signs.name.group);
    nameBottom.set(0, nameBox.min.y, nameBox.max.z).project(layoutCam);
    const under = cast(0, nameBottom.y - MAT_UNDER_NAME, groundPlane);
    const left = cast(-1, 0, signPlane);
    const right = cast(1, 0, signPlane);
    const bottom = cast(0, -1, groundPlane);
    if (!left || !right || !bottom || !under) return;

    const viewW = right.x - left.x;
    const rigBack = -signs.rig.depth / 2;
    const farZ = Math.min(under.z, rigBack - viewW * 0.01); // never in front of the posts
    const nearZ = bottom.z + viewW * 0.02; // just past the bottom of the screen
    const needed = nearZ - farZ;
    const landscape = container.clientWidth >= container.clientHeight;
    // Wide enough for the margins and deep enough to span far edge to screen bottom.
    let width = viewW * (1 - 2 * MAT_MARGIN);
    width = landscape ? Math.max(width, needed / mat.ratio) : Math.max(width, needed * mat.ratio);
    mat.setLayout({ width, longAxis: landscape ? 'x' : 'z', centerZ: farZ + (landscape ? width * mat.ratio : width / mat.ratio) / 2 });
    pivot.position.y = mat.topY; // the rig stands on the mat
    cam.setTopFrame(mat.rect);
  }

  // Desk point under a screen position in the resting front view (NDC, -1..1, y up).
  // Used to place things on the mat where they'll show up on the first screen.
  const matTopPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function frontGroundAt(x, y) {
    matTopPlane.constant = -mat.topY;
    return cast(x, y, matTopPlane);
  }

  // --- sign fade (for the top view): opacity 0..1 and a slight backward tilt ---
  let signsFade = 1;
  function setSignsFade(f, tilt = 0) {
    signsFade = f;
    pivot.rotation.x = -tilt;
    pivot.visible = f > 0.002;
    ledUniforms.uFade.value = f;
    glowMat.opacity = 0.03 * f;
    key.shadow.intensity = f;
    const fading = f < 0.999;
    pivot.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m === glowMat) continue;
        m.transparent = fading;
        if (!m.isShaderMaterial) m.opacity = f;
      }
    });
  }

  // --- hooks for the sticker layer ---
  const frameHooks = new Set();
  const layoutHooks = new Set();
  const afterHooks = new Set();

  // --- materials shared by signs and rig ---
  const materials = {
    housing: addGlare(createHousingMaterial(envTex), { power: 320, strength: 1.6 }),
    // Posts and brackets: satin steel, a little less mirror-like than the housings.
    metal: addGlare(
      new THREE.MeshStandardMaterial({ color: '#d6d8db', roughness: 0.26, metalness: 1, envMap: envTex }),
      { power: 120, strength: 1.2 }
    ),
    bolt: addGlare(
      new THREE.MeshStandardMaterial({ color: '#f0f1f2', roughness: 0.18, metalness: 1, envMap: envTex }),
      { power: 260, strength: 1.6 }
    ),
  };

  // --- signs + rig (rebuilt when the layout changes) ---
  let signs = null;
  let layoutKey = '';

  function buildSigns() {
    const narrow = container.clientWidth < NARROW;
    const key_ = `${narrow}|${reduced()}`;
    if (key_ === layoutKey) return;
    layoutKey = key_;

    if (signs) {
      signs.rig.dispose();
      signs.name.dispose();
      signs.line.dispose();
    }

    // Name: static, never scrolls; two lines on narrow screens.
    const nameSign = createLedSign({
      text: narrow ? name.split(' ').join('\n') : name,
      pitch: NAME_PITCH,
      depth: 0.32,
      colors,
      housingMaterial: materials.housing,
    });

    // One-liner: marquee, or static wrapped text with reduced motion.
    const cols = Math.floor((nameSign.width * LINE_WIDTH) / LINE_PITCH);
    // Static: keep the same face width, but shrink the dots if the longest word wouldn't fit.
    const faceW = cols * LINE_PITCH;
    const longest = Math.max(...oneLiner.split(/\s+/).map(textWidth));
    const staticPitch = Math.min(LINE_PITCH, faceW / (longest + 4));
    const staticCols = Math.floor(faceW / staticPitch);
    const lineSign = reduced()
      ? createLedSign({
          text: wrapText(oneLiner, staticCols - 4),
          pitch: staticPitch,
          cols: staticCols,
          depth: 0.26,
          colors,
          housingMaterial: materials.housing,
        })
      : createLedSign({
          text: oneLiner,
          scroll: true,
          pitch: LINE_PITCH,
          cols,
          speed: cols / 6 < 16 ? SCROLL_SPEED_NARROW : SCROLL_SPEED,
          depth: 0.26,
          colors,
          housingMaterial: materials.housing,
        });

    const rig = createRig({
      name: nameSign,
      line: lineSign,
      lineStart: narrow ? LINE_START_NARROW : LINE_START,
      materials,
    });
    pivot.add(rig.group);
    signs = { name: nameSign, line: lineSign, rig };

    // Key light and its shadow camera follow the rig.
    const s = rig.width * 0.75;
    // Upper left and mostly overhead: short shadows, no hot spot on the housings' top edges.
    key.position.set(-rig.width * 0.5, rig.height * 3.6, rig.width * 0.3);
    key.target.position.set(0, 0, 0);
    ledUniforms.uLightDir.value.copy(key.position).normalize(); // face shader's bevels and highlights
    Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.5, far: rig.width * 3 });
    key.shadow.camera.updateProjectionMatrix();
    const size = mobile() ? 1024 : 2048;
    if (key.shadow.mapSize.x !== size) {
      key.shadow.mapSize.set(size, size);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }

    rig.faces.forEach((f, i) => {
      glows[i].position.set(f.x, 0.003, f.z + f.h * 0.5);
      glows[i].scale.set(f.w * 1.1, 1, f.h * 1.6);
    });

    cam.setBounds({ width: rig.width, height: rig.height, depth: rig.depth });
  }

  // --- size ---
  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    r.setSize(w, h);
    buildSigns();
    cam.resize(w / h);
    layoutMat();
    if (signsFade < 1) setSignsFade(signsFade, -pivot.rotation.x); // rebuilt signs pick up the fade
    layoutHooks.forEach((fn) => fn());
    // Fade the desk into the sage background toward the horizon; the mat stays clear.
    fogBase = cam.distance;
    applyFog();
  }
  // The fog is for the front view's horizon. Looking down there is no horizon, so
  // it's pushed away as the camera tips over (the front view keeps it as it was).
  let fogBase = 1;
  let fogAway = 1;
  const lookDir = new THREE.Vector3();
  function applyFog() {
    cam.camera.getWorldDirection(lookDir);
    const down = THREE.MathUtils.smoothstep(-lookDir.y, 0.55, 0.9); // front view is ~0.42
    fogAway = 1 + 60 * down;
    scene.fog.near = fogBase * 1.4 * fogAway;
    scene.fog.far = fogBase * 5 * fogAway;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  const onReducedChange = () => resize();
  reducedQuery.addEventListener('change', onReducedChange);
  resize();
  cam.setView('front', { animate: false });

  // --- pointer: the mouse is the sun for the chrome glare ---
  const pointer = new THREE.Vector2(-0.45, -0.5); // -1..1, y down; default light up and left
  const pointerTarget = pointer.clone();
  let sunTarget = 0; // no glint until the visitor moves the pointer
  const onPointer = (e) => {
    sunTarget = SUN_STRENGTH;
    pointerTarget.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  // Dev only: ?pointer=x,y (-1..1) starts the pointer there, for screenshots and testing.
  if (import.meta.env.DEV) {
    const q = new URLSearchParams(location.search).get('pointer');
    if (q) {
      const [x, y] = q.split(',').map(Number);
      pointer.set(x, y);
      pointerTarget.set(x, y);
      sunTarget = glare.intensity.value = SUN_STRENGTH;
    }
  }

  // --- loop (paused while the tab is hidden) ---
  const t0 = performance.now();
  let last = t0;
  let raf = 0;
  let running = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    // rAF timestamps can be slightly older than performance.now(), so clamp at 0.
    const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    pointer.lerp(pointerTarget, 1 - Math.exp(-dt * POINTER_EASE));
    glare.intensity.value += (sunTarget - glare.intensity.value) * (1 - Math.exp(-dt * SUN_FADE));

    cam.update(now);
    signs?.line.update((now - t0) / 1000);

    // Sun direction from the ray under the cursor.
    cam.camera.updateMatrixWorld();
    ndc.set(pointer.x, -pointer.y);
    raycaster.setFromCamera(ndc, cam.camera);
    setSunFromRay(raycaster.ray.direction, cam.camera);

    applyFog();
    frameHooks.forEach((fn) => fn(dt, now));
    r.render(scene, cam.camera);
    afterHooks.forEach((fn) => fn(r.renderer));
  }
  function start() {
    if (running) return;
    running = true;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVisibility);
  if (!document.hidden) start();

  return {
    setView: cam.setView,
    get view() {
      return cam.view;
    },
    scene,
    camera: cam.camera,
    container,
    reducedMotion: reduced,
    maxAnisotropy: r.renderer.capabilities.getMaxAnisotropy(),
    /** World direction toward the key light (shared, updated with the layout). */
    lightDir: ledUniforms.uLightDir.value,
    get matTopY() {
      return mat.topY;
    },
    get matRect() {
      return mat.rect;
    },
    frontGroundAt,
    setSignsFade,
    /** World bounds of each mesh of the signs and their rig (none while they're hidden). */
    signsBoxes() {
      const boxes = [];
      if (!pivot.visible || !signs) return boxes;
      signs.rig.group.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) boxes.push(new THREE.Box3().setFromObject(o));
      });
      return boxes;
    },
    /** Run fn(dt, now) every frame, after the camera moves and before rendering. */
    onFrame(fn) {
      frameHooks.add(fn);
      return () => frameHooks.delete(fn);
    },
    /** Run fn(renderer) after the scene is drawn, to draw overlays on top. */
    onAfterRender(fn) {
      afterHooks.add(fn);
      return () => afterHooks.delete(fn);
    },
    /** Run fn() after every layout (resize, reduced-motion change). */
    onLayout(fn) {
      layoutHooks.add(fn);
      return () => layoutHooks.delete(fn);
    },
    dispose() {
      frameHooks.clear();
      layoutHooks.clear();
      afterHooks.clear();
      stop();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
      reducedQuery.removeEventListener('change', onReducedChange);
      document.removeEventListener('visibilitychange', onVisibility);
      cam.dispose();
      if (signs) {
        signs.rig.dispose();
        signs.name.dispose();
        signs.line.dispose();
      }
      mat.dispose();
      glowTex.dispose();
      glowMat.dispose();
      glowGeo.dispose();
      materials.housing.map?.dispose();
      Object.values(materials).forEach((m) => m.dispose());
      envTex.dispose();
      key.shadow.map?.dispose();
      r.dispose();
    },
  };
}
