// Sticker generator.
//
//   await loadStickerFont();
//   const s = makeSticker('click me', '#ff6fd8', { width: 2, lightDir });
//   scene.add(s.root);
//
// Art (2D canvas): black blobby letters (the font, blurred and thresholded so
// the shapes melt together), on a saturated flat fill whose die-cut outline is
// the letter mask dilated and then snapped to a coarse grid, so the edge steps
// in notches. A thin dark stroke runs along the cut, with a faint paper edge
// just outside it.
//
// 3D: the art as a texture on a subdivided plane (so it can peel, see
// material.js), two paper-edge layers under it for thickness, a soft contact
// shadow on the mat, and a hidden residue layer (pale adhesive outline and a few
// torn paper scraps) that shows once the sticker is peeled off.

import * as THREE from 'three';
import { STICKER_FONT, STICKER_STYLE } from './config.js';
import { createCurlUniforms, createStickerMaterial } from './material.js';

const MAX_CANVAS = 2048;
const BASE_FONT_PX = 200;

// ------------------------------------------------------------------ font ----

let fontReady = null;
let fontFamily = '"Arial Black", "Helvetica Neue", sans-serif';

/** Load the sticker font once. Resolves true when ready (false: fallback font). */
export function loadStickerFont() {
  if (!fontReady) {
    const face = new FontFace(STICKER_FONT.family, `url(${STICKER_FONT.url})`, {
      weight: STICKER_FONT.weight,
    });
    fontReady = face
      .load()
      .then((f) => {
        document.fonts.add(f);
        fontFamily = `"${STICKER_FONT.family}", ${fontFamily}`;
        return true;
      })
      .catch((err) => {
        console.warn('Sticker font failed to load, using a fallback.', err);
        return false;
      });
  }
  return fontReady;
}

// -------------------------------------------------------------- mask ops ----

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function alphaOf(c) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const a = new Float32Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3] / 255;
  return a;
}

/** Separable box blur, run three times (close to a gaussian). */
function blur(a, w, h, r) {
  r = Math.max(1, Math.round(r));
  const tmp = new Float32Array(a.length);
  let src = a.slice();
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      const row = y * w;
      for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / (2 * r + 1);
        acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        src[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
  return src;
}

function threshold(a, t, soft = 0.05) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const v = (a[i] - (t - soft)) / (2 * soft);
    out[i] = v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
  }
  return out;
}

// ------------------------------------------------------------------- art ----

/**
 * Draw the sticker art. Returns the art canvas plus the die-cut grid, which the
 * shadow and residue layers reuse.
 */
function drawStickerArt(text, fill) {
  const st = STICKER_STYLE;
  const probe = canvas(8, 8).getContext('2d');
  const fontAt = (px) => `${STICKER_FONT.weight} ${px}px ${fontFamily}`;

  // Fit the font size so the canvas stays within MAX_CANVAS.
  probe.font = fontAt(BASE_FONT_PX);
  let m = probe.measureText(text);
  const w0 = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const padFrac = st.dilate + st.grid * 2.5;
  const fontPx = Math.min(BASE_FONT_PX, Math.floor((MAX_CANVAS / (w0 / BASE_FONT_PX + 2 * padFrac)) * 0.98));
  probe.font = fontAt(fontPx);
  m = probe.measureText(text);
  const textW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const asc = m.actualBoundingBoxAscent;
  const desc = m.actualBoundingBoxDescent;

  const G = Math.max(4, Math.round(st.grid * fontPx)); // grid cell, px
  const pad = fontPx * padFrac;
  const cols = Math.ceil((textW + 2 * pad) / G);
  const rows = Math.ceil((asc + desc + 2 * pad) / G);
  const W = cols * G;
  const H = rows * G;
  const x0 = (W - textW) / 2 + m.actualBoundingBoxLeft;
  const y0 = (H - (asc + desc)) / 2 + asc;

  const textCanvas = (strokeW = 0) => {
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.font = fontAt(fontPx);
    g.textBaseline = 'alphabetic';
    g.fillStyle = g.strokeStyle = '#000';
    g.fillText(text, x0, y0);
    if (strokeW > 0) {
      g.lineJoin = 'round';
      g.lineWidth = strokeW;
      g.strokeText(text, x0, y0);
    }
    return c;
  };

  // Letters: blobbed.
  let ink = alphaOf(textCanvas());
  if (STICKER_FONT.goo > 0) ink = threshold(blur(ink, W, H, (STICKER_FONT.goo * fontPx) / 2), STICKER_FONT.gooThreshold);

  // Die-cut: dilate the letters, then snap to the grid.
  const grown = alphaOf(textCanvas(st.dilate * fontPx * 2));
  const on = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let cover = 0;
      let inked = false;
      for (let y = cy * G; y < (cy + 1) * G; y++) {
        for (let x = cx * G; x < (cx + 1) * G; x++) {
          cover += grown[y * W + x];
          if (ink[y * W + x] > 0.5) inked = true;
        }
      }
      on[cy * cols + cx] = inked || cover / (G * G) > st.cellFill ? 1 : 0;
    }
  }
  // Fill holes: any off cell the outside can't reach becomes part of the sticker.
  const outside = new Uint8Array(cols * rows);
  const stack = [];
  for (let x = 0; x < cols; x++) stack.push(x, (rows - 1) * cols + x);
  for (let y = 0; y < rows; y++) stack.push(y * cols, y * cols + cols - 1);
  while (stack.length) {
    const i = stack.pop();
    if (outside[i] || on[i]) continue;
    outside[i] = 1;
    const x = i % cols;
    const y = (i / cols) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < cols - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - cols);
    if (y < rows - 1) stack.push(i + cols);
  }
  for (let i = 0; i < on.length; i++) if (!outside[i]) on[i] = 1;

  // Boundary edges of the cell shape, in px.
  const isOn = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && on[y * cols + x] === 1;
  const edges = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!isOn(x, y)) continue;
      const l = x * G;
      const t = y * G;
      if (!isOn(x, y - 1)) edges.push([l, t, l + G, t]);
      if (!isOn(x, y + 1)) edges.push([l, t + G, l + G, t + G]);
      if (!isOn(x - 1, y)) edges.push([l, t, l, t + G]);
      if (!isOn(x + 1, y)) edges.push([l + G, t, l + G, t + G]);
    }
  }
  const fillCells = (g, grow = 0) => {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (on[y * cols + x]) g.fillRect(x * G - grow, y * G - grow, G + grow * 2, G + grow * 2);
      }
    }
  };

  // Compose.
  const art = canvas(W, H);
  const g = art.getContext('2d');
  const edgePx = Math.max(2, Math.round(fontPx * 0.016));
  g.fillStyle = st.paper; // faint paper edge outside the cut line
  g.globalAlpha = 0.6;
  fillCells(g, edgePx);
  g.globalAlpha = 1;
  g.fillStyle = fill;
  fillCells(g, 0.5);

  // Fine paper grain over the fill.
  const grain = canvas(128, 128);
  const gg = grain.getContext('2d');
  const gd = gg.createImageData(128, 128);
  for (let i = 0; i < gd.data.length; i += 4) {
    const v = Math.random() * 255;
    gd.data[i] = gd.data[i + 1] = gd.data[i + 2] = v;
    gd.data[i + 3] = 255;
  }
  gg.putImageData(gd, 0, 0);
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = 0.045;
  g.fillStyle = g.createPattern(grain, 'repeat');
  g.fillRect(0, 0, W, H);
  g.restore();

  // Thin dark cut line.
  g.strokeStyle = st.stroke;
  g.lineWidth = Math.max(2, fontPx * 0.014);
  g.lineCap = 'square';
  g.beginPath();
  for (const [ax, ay, bx, by] of edges) {
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
  }
  g.stroke();

  // Letters.
  const inkCanvas = canvas(W, H);
  const ig = inkCanvas.getContext('2d');
  const id = ig.createImageData(W, H);
  const inkRGB = new THREE.Color(st.ink);
  const [ir, igc, ib] = [inkRGB.r, inkRGB.g, inkRGB.b].map((v) => Math.round(v * 255));
  for (let i = 0; i < ink.length; i++) {
    id.data[i * 4] = ir;
    id.data[i * 4 + 1] = igc;
    id.data[i * 4 + 2] = ib;
    id.data[i * 4 + 3] = Math.round(ink[i] * 255);
  }
  ig.putImageData(id, 0, 0);
  g.drawImage(inkCanvas, 0, 0);

  return { art, W, H, G, cols, rows, on, edges, fillCells, edgePx };
}

/** Soft contact shadow: the die-cut shape, blurred. */
function drawShadow(a) {
  const s = 0.25;
  const blurPx = Math.max(4, a.G * s * 1.2);
  const m = Math.ceil(blurPx * 3);
  const c = canvas(Math.ceil(a.W * s) + m * 2, Math.ceil(a.H * s) + m * 2);
  const g = c.getContext('2d');
  const off = c.width + 50;
  g.shadowColor = '#000';
  g.shadowBlur = blurPx;
  g.shadowOffsetX = off;
  g.translate(m - off, m);
  g.scale(s, s);
  g.fillStyle = '#000';
  a.fillCells(g, 0);
  return { canvas: c, scaleX: c.width / (a.W * s), scaleY: c.height / (a.H * s) };
}

/**
 * What's left on the mat after peeling: a pale adhesive haze and outline, and a
 * few tiny torn paper scraps along the edge where the peel started.
 */
function drawResidue(a, fill, peelDir) {
  const s = 0.5;
  const c = canvas(Math.ceil(a.W * s), Math.ceil(a.H * s));
  const g = c.getContext('2d');
  g.scale(s, s);
  g.fillStyle = 'rgba(255,255,255,0.012)';
  a.fillCells(g, 0);
  g.strokeStyle = 'rgba(245,248,255,0.2)';
  g.lineWidth = Math.max(3, a.G * 0.16);
  g.lineJoin = 'round';
  g.beginPath();
  for (const [ax, ay, bx, by] of a.edges) {
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
  }
  g.stroke();

  // Scraps: on the cut edge, nearest the corner the peel started from.
  // peelDir is in sticker space (x right, y up); canvas y runs down.
  const score = ([ax, ay, bx, by]) => ((ax + bx) / 2) * peelDir.x - ((ay + by) / 2) * peelDir.y;
  const ranked = [...a.edges].sort((p, q) => score(q) - score(p));
  const picks = [ranked[0], ranked[Math.floor(ranked.length * 0.04)], ranked[Math.floor(ranked.length * 0.09)]];
  picks.forEach((e, i) => {
    if (!e) return;
    const cx = (e[0] + e[2]) / 2;
    const cy = (e[1] + e[3]) / 2;
    const r = a.G * (0.5 + 0.2 * i);
    g.fillStyle = i === 1 ? fill : '#f7f3ea';
    g.globalAlpha = 0.95;
    g.beginPath();
    const n = 7;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + i;
      const rr = r * (0.55 + 0.45 * Math.abs(Math.sin(k * 2.3 + i * 1.7)));
      const px = cx + Math.cos(ang) * rr;
      const py = cy + Math.sin(ang) * rr * 0.75;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  });
  g.globalAlpha = 1;
  return c;
}

// ---------------------------------------------------------------- sticker ----

/**
 * Build a sticker.
 *   text      the label (keep it short; lowercase reads best in this font)
 *   fill      CSS colour of the flat fill
 *   options   width       world width of the sticker
 *             lightDir    world direction toward the key light (Vector3, shared)
 *             thickness   world thickness of the paper (default 1.2% of the width)
 *             peelDir     sticker-space direction the peel travels toward (Vector2)
 * Returns { root, width, height, curl, setLift, setShadowOpacity, residue, corners(), dispose() }.
 */
export function makeSticker(text, fill, options = {}) {
  const {
    width = 1,
    lightDir = new THREE.Vector3(-0.4, 0.8, 0.45).normalize(),
    thickness = width * 0.012,
    peelDir = new THREE.Vector2(0.86, -0.5).normalize(),
    maxAnisotropy = 8,
  } = options;

  const a = drawStickerArt(text, fill);
  const height = (width * a.H) / a.W;
  const disposables = [];
  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAnisotropy;
    disposables.push(t);
    return t;
  };

  const root = new THREE.Group(); // on the mat; yaw goes here
  const lift = new THREE.Group(); // hover lift and tilt
  root.add(lift);

  // Contact shadow (stays on the mat).
  const sh = drawShadow(a);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: tex(sh.canvas),
    color: '#000',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  shadowMat.map.colorSpace = THREE.NoColorSpace;
  const shadowGeo = new THREE.PlaneGeometry(width * sh.scaleX, height * sh.scaleY);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(thickness * 0.9, 0.001, -thickness * 0.5); // away from the key light
  shadow.renderOrder = 1;
  root.add(shadow);
  disposables.push(shadowMat, shadowGeo);

  // Residue (hidden until peeled).
  const residueMat = new THREE.MeshBasicMaterial({
    map: tex(drawResidue(a, fill, peelDir)),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const residueGeo = new THREE.PlaneGeometry(width, height);
  residueGeo.rotateX(-Math.PI / 2);
  const residue = new THREE.Mesh(residueGeo, residueMat);
  residue.position.y = 0.0015;
  residue.renderOrder = 1;
  residue.visible = false;
  root.add(residue);
  disposables.push(residueMat, residueGeo);

  // The sticker itself: printed top plus two paper-edge layers, all curling together.
  const segX = 72;
  const segY = Math.max(10, Math.round((segX * height) / width));
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  disposables.push(geo);
  const curl = createCurlUniforms({ dir: peelDir, radius: Math.min(width, height) * 0.16 });
  const artTex = tex(a.art);
  const flat = new THREE.Group();
  flat.rotation.x = -Math.PI / 2; // lie on the mat: local +Z = up
  flat.position.y = thickness + 0.002;
  lift.add(flat);
  [0, -thickness * 0.5, -thickness].forEach((offset, i) => {
    const mat = createStickerMaterial({
      map: artTex,
      curl,
      mode: i === 0 ? 0 : 1,
      offset,
      edgeColor: STICKER_STYLE.side,
      backColor: STICKER_STYLE.paper,
      lightDir,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 4 - i;
    flat.add(mesh);
    disposables.push(mat);
  });

  // Peel range: the axis distances where the sticker starts and finishes peeling.
  const hw = width / 2;
  const hh = height / 2;
  const ds = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => x * peelDir.x + y * peelDir.y);
  const dMax = Math.max(...ds);
  const dMin = Math.min(...ds);

  // Hit-area corners: the die-cut's bounding box (the texture has clear padding).
  let c0 = a.cols, c1 = 0, r0 = a.rows, r1 = 0;
  for (let y = 0; y < a.rows; y++) {
    for (let x = 0; x < a.cols; x++) {
      if (!a.on[y * a.cols + x]) continue;
      c0 = Math.min(c0, x);
      c1 = Math.max(c1, x + 1);
      r0 = Math.min(r0, y);
      r1 = Math.max(r1, y + 1);
    }
  }
  const ux = (c) => ((c * a.G) / a.W - 0.5) * width; // root x
  const uz = (r) => ((r * a.G) / a.H - 0.5) * height; // root z (canvas rows run toward the viewer)
  const cornerLocal = [
    new THREE.Vector3(ux(c0), 0, uz(r0)),
    new THREE.Vector3(ux(c1), 0, uz(r0)),
    new THREE.Vector3(ux(c1), 0, uz(r1)),
    new THREE.Vector3(ux(c0), 0, uz(r1)),
  ];

  return {
    root,
    lift,
    flat,
    width,
    height,
    thickness,
    curl,
    peelDir,
    residue,
    shadow,
    dMin,
    dMax,
    /** Peel axis from 0 (flat) to 1 (axis at the last edge: the whole sticker is off the mat). */
    setCurl(k) {
      curl.uAxis.value = k <= 0 ? 1e3 : dMax - (dMax - dMin) * k;
    },
    setOpacity(o) {
      curl.uOpacity.value = o;
    },
    /** World corners of the sticker (on the mat), for screen hit areas. */
    corners(target = []) {
      root.updateWorldMatrix(true, false);
      cornerLocal.forEach((c, i) => {
        target[i] = (target[i] ?? new THREE.Vector3()).copy(c).applyMatrix4(root.matrixWorld);
      });
      return target;
    },
    dispose() {
      root.removeFromParent();
      disposables.forEach((d) => d.dispose());
    },
  };
}
