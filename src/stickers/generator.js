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

/**
 * Outline of a grid shape as one closed loop of cell-corner points (the longest
 * loop if there are several), interior on the right, collinear points dropped.
 */
function traceOutline(on, cols, rows) {
  const isOn = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && on[y * cols + x] === 1;
  const next = new Map(); // "x,y" -> [x, y] of the next corner
  const key = (x, y) => `${x},${y}`;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!isOn(x, y)) continue;
      if (!isOn(x, y - 1)) next.set(key(x, y), [x + 1, y]); // top, left to right
      if (!isOn(x + 1, y)) next.set(key(x + 1, y), [x + 1, y + 1]); // right, downwards
      if (!isOn(x, y + 1)) next.set(key(x + 1, y + 1), [x, y + 1]); // bottom, right to left
      if (!isOn(x - 1, y)) next.set(key(x, y + 1), [x, y]); // left, upwards
    }
  }
  let best = [];
  const seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let k = start;
    while (!seen.has(k) && next.has(k)) {
      seen.add(k);
      const [x, y] = k.split(',').map(Number);
      loop.push([x, y]);
      const n = next.get(k);
      k = key(n[0], n[1]);
    }
    if (loop.length > best.length) best = loop;
  }
  // Drop points in the middle of straight runs.
  return best.filter((p, i) => {
    const a = best[(i - 1 + best.length) % best.length];
    const b = best[(i + 1) % best.length];
    return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
  });
}

/** The grid shape grown by one cell all round (8-neighbourhood). */
function growCells(on, cols, rows) {
  const out = new Uint8Array(on.length);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy++) {
        for (let dx = -1; dx <= 1 && !v; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < cols && yy < rows && on[yy * cols + xx]) v = 1;
        }
      }
      out[y * cols + x] = v;
    }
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

  // One word per line, stacked and centred with a tight line height.
  const lines = text.trim().split(/\s+/);
  const measure = (px) => {
    probe.font = fontAt(px);
    const ms = lines.map((l) => probe.measureText(l));
    const widths = ms.map((m) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
    const asc = ms[0].actualBoundingBoxAscent;
    const desc = ms[ms.length - 1].actualBoundingBoxDescent;
    const advance = px * st.lineHeight;
    return { ms, widths, textW: Math.max(...widths), asc, advance, textH: asc + advance * (lines.length - 1) + desc };
  };
  // Fit the font size so the canvas stays within MAX_CANVAS both ways.
  const padFrac = st.dilate + st.grid * 2.5;
  const m0 = measure(BASE_FONT_PX);
  const fit = (size) => Math.floor((MAX_CANVAS / (size / BASE_FONT_PX + 2 * padFrac)) * 0.98);
  const fontPx = Math.min(BASE_FONT_PX, fit(m0.textW), fit(m0.textH));
  const tm = measure(fontPx);

  const G = Math.max(4, Math.round(st.grid * fontPx)); // grid cell, px
  const pad = fontPx * padFrac;
  const cols = Math.ceil((tm.textW + 2 * pad) / G);
  const rows = Math.ceil((tm.textH + 2 * pad) / G);
  const W = cols * G;
  const H = rows * G;
  const top = (H - tm.textH) / 2 + tm.asc; // first baseline
  const placed = lines.map((l, i) => ({
    text: l,
    x: (W - tm.widths[i]) / 2 + tm.ms[i].actualBoundingBoxLeft,
    y: top + i * tm.advance,
  }));

  const textCanvas = (strokeW = 0) => {
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.font = fontAt(fontPx);
    g.textBaseline = 'alphabetic';
    g.fillStyle = g.strokeStyle = '#000';
    g.lineJoin = 'round';
    g.lineWidth = strokeW;
    for (const l of placed) {
      g.fillText(l.text, l.x, l.y);
      if (strokeW > 0) g.strokeText(l.text, l.x, l.y);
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

  return { art, W, H, G, cols, rows, on, edges, fillCells, edgePx, fontPx };
}

/** Soft contact shadow: the die-cut shape, blurred. */
function drawShadow(a) {
  const s = 0.25;
  const blurPx = Math.max(1.5, a.G * s * 0.45); // tight: flat vinyl, not a thick card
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

/** Small seeded random generator (mulberry32): the same seed always gives the same residue. */
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const RESIDUE_SEED = 20261221;
// Paper white, pre-dimmed: this layer is unlit, and full white would cross the LED
// bloom threshold. Matches the stickers' brightness cap.
const SCRAP_PAPER = '#bcb8b0'; // ~0.5 linear, under the 0.55 bloom threshold

/**
 * What's left on the mat after peeling: a patchy, uneven adhesive ghost with
 * gaps and a broken outline, and 14 torn scraps (corner pieces, slivers along
 * the cut, curled bits, rolled crumbs) clustered where the peel began and
 * ended, each with a tiny contact shadow. Fixed seed: identical every peel.
 */
function drawResidue(a, fill, peelDir) {
  const rand = seeded(RESIDUE_SEED);
  const rr = (lo, hi) => lo + (hi - lo) * rand();
  const s = Math.min(0.75, 1400 / Math.max(a.W, a.H));
  const c = canvas(Math.ceil(a.W * s), Math.ceil(a.H * s));
  const g = c.getContext('2d');
  g.scale(s, s);
  const G = a.G;

  // --- adhesive ghost: soft patches inside the cut, with gaps ---
  g.save();
  g.beginPath();
  for (let y = 0; y < a.rows; y++) for (let x = 0; x < a.cols; x++) if (a.on[y * a.cols + x]) g.rect(x * G, y * G, G, G);
  g.clip();
  // A faint film over the whole cut...
  g.fillStyle = 'rgba(236,241,255,0.045)';
  g.fillRect(0, 0, a.W, a.H);
  // ...thicker in irregular blotches (torn-looking polygons, not circles)...
  const blotch = (x, y, r) => {
    g.beginPath();
    const n = 9;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2;
      const rad = r * rr(0.45, 1);
      g.lineTo(x + Math.cos(ang) * rad, y + Math.sin(ang) * rad * rr(0.5, 0.9));
    }
    g.closePath();
  };
  g.filter = `blur(${G * 0.08}px)`;
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(236,241,255,${rr(0.02, 0.06)})`;
    blotch(rr(0, a.W), rr(0, a.H), G * rr(0.25, 0.9));
    g.fill();
  }
  // ...and streaky gaps where the glue came away with the sticker.
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    g.save();
    g.translate(rr(0, a.W), rr(0, a.H));
    g.rotate(rr(-0.5, 0.5) + (peelDir.y > 0 ? 0.5 : -0.5)); // roughly along the pull
    g.scale(rr(1.5, 3), 1);
    g.fillStyle = `rgba(0,0,0,${rr(0.6, 1)})`;
    blotch(0, 0, G * rr(0.25, 0.7));
    g.fill();
    g.restore();
  }
  g.restore();
  g.filter = 'none';

  // Broken outline along the cut: glue squeezed out at the edge, in uneven runs.
  g.lineCap = 'round';
  for (const [ax, ay, bx, by] of a.edges) {
    if (rand() < 0.22) continue; // gap
    g.strokeStyle = `rgba(242,246,255,${rr(0.12, 0.32)})`;
    g.lineWidth = G * rr(0.08, 0.22);
    const t0 = rr(0, 0.25);
    const t1 = rr(0.7, 1);
    g.beginPath();
    g.moveTo(ax + (bx - ax) * t0, ay + (by - ay) * t0);
    g.lineTo(ax + (bx - ax) * t1, ay + (by - ay) * t1);
    g.stroke();
  }

  // --- where the peel began and ended: outline corners ranked along peelDir ---
  // peelDir is in sticker space (x right, y up); canvas y runs down.
  const along = ([x, y]) => x * peelDir.x - y * peelDir.y;
  const corners = traceOutline(a.on, a.cols, a.rows).map(([x, y]) => [x * G, y * G]);
  const byPeel = [...corners].sort((p, q) => along(q) - along(p));
  const startC = byPeel.slice(0, 3);
  const endC = byPeel.slice(-3);
  const centre = [a.W / 2, a.H / 2];
  const edgeMid = (e) => [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2, e[0] === e[2] ? 'v' : 'h'];
  const edgesBy = [...a.edges].map(edgeMid).sort((p, q) => along(q) - along(p));
  const nearStart = edgesBy.slice(0, Math.max(4, Math.floor(edgesBy.length * 0.18)));
  const nearEnd = edgesBy.slice(-Math.max(4, Math.floor(edgesBy.length * 0.12)));
  // Each scrap takes its own spot: shuffle the candidate edges once, then walk them.
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  shuffle(nearStart);
  shuffle(nearEnd);
  let si = 0;
  let ei = 0;
  const pick = (arr) => (arr === nearStart ? nearStart[si++ % nearStart.length] : nearEnd[ei++ % nearEnd.length]);

  // Each scrap: draw its shape twice, first as a tiny soft shadow, then the paper.
  function scrap(path, color, curl = 0) {
    g.save();
    g.fillStyle = 'rgba(0,0,0,0.38)';
    g.filter = `blur(${Math.max(0.6, G * 0.04)}px)`;
    g.translate(G * 0.05, G * 0.06);
    path();
    g.fill();
    g.restore();
    g.fillStyle = color;
    path();
    g.fill();
    if (curl) {
      // Curled bit: a lighter band where it lifts and a darker crease, matte.
      g.save();
      path();
      g.clip();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = G * 0.08 * curl;
      g.stroke();
      g.restore();
    }
  }
  const jagged = (pts, amp) => {
    g.beginPath();
    pts.forEach(([x, y], i) => {
      const jx = x + rr(-amp, amp);
      const jy = y + rr(-amp, amp);
      if (i === 0) g.moveTo(jx, jy);
      else g.lineTo(jx, jy);
    });
    g.closePath();
  };
  const colorFor = (i) => (i % 3 === 1 ? fill : SCRAP_PAPER);

  // 1. Torn corner pieces (3): the corner stays, torn off along a jagged line.
  [startC[0], startC[1], endC[endC.length - 1]].forEach((p, i) => {
    if (!p) return;
    const dx = Math.sign(centre[0] - p[0]) || 1;
    const dy = Math.sign(centre[1] - p[1]) || 1;
    const l1 = G * rr(1.1, 1.8);
    const l2 = G * rr(0.9, 1.5);
    scrap(() => {
      const pts = [p, [p[0] + dx * l1, p[1]]];
      const steps = 4;
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        pts.push([p[0] + dx * l1 * (1 - t) + rr(0, G * 0.25) * dx, p[1] + dy * l2 * t + rr(0, G * 0.25) * dy]);
      }
      pts.push([p[0], p[1] + dy * l2]);
      jagged(pts, G * 0.05);
    }, colorFor(i));
  });

  // 2. Slivers along the cut (5): thin strips lying along the edge, half over it.
  for (let i = 0; i < 5; i++) {
    const [x, y, dir] = pick(i < 3 ? nearStart : nearEnd);
    const len = G * rr(0.9, 1.9);
    const th = G * rr(0.13, 0.28);
    const ang = (dir === 'h' ? 0 : Math.PI / 2) + rr(-0.25, 0.25);
    const ox = x + rr(-0.3, 0.3) * G;
    const oy = y + rr(-0.3, 0.3) * G;
    scrap(() => {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pts = [];
      const n = 6;
      for (let k = 0; k <= n; k++) {
        const t = (k / n - 0.5) * len;
        pts.push([ox + ca * t - sa * th * rr(0.2, 1), oy + sa * t + ca * th * rr(0.2, 1)]);
      }
      for (let k = n; k >= 0; k--) {
        const t = (k / n - 0.5) * len;
        pts.push([ox + ca * t + sa * th * rr(0.1, 0.6), oy + sa * t - ca * th * rr(0.1, 0.6)]);
      }
      jagged(pts, th * 0.15);
    }, colorFor(i + 1));
  }

  // 3. Curled bits (3): small torn flakes with a lifted, lighter edge.
  for (let i = 0; i < 3; i++) {
    const [x, y] = pick(i < 2 ? nearStart : nearEnd);
    const r = G * rr(0.32, 0.55);
    const ox = x + rr(-0.5, 0.5) * G;
    const oy = y + rr(-0.5, 0.5) * G;
    scrap(() => {
      const pts = [];
      const n = 7;
      const rot = rr(0, Math.PI * 2);
      for (let k = 0; k < n; k++) {
        const ang = rot + (k / n) * Math.PI * 2;
        const rad = r * rr(0.5, 1.1);
        pts.push([ox + Math.cos(ang) * rad, oy + Math.sin(ang) * rad * 0.7]);
      }
      jagged(pts, r * 0.08);
    }, colorFor(i), 1);
  }

  // 4. Rolled crumbs (3): tiny rolled-up balls of glue and paper.
  for (let i = 0; i < 3; i++) {
    const [x, y] = pick(i < 2 ? nearStart : nearEnd);
    const r = G * rr(0.11, 0.18);
    const ox = x + rr(-0.6, 0.6) * G;
    const oy = y + rr(-0.6, 0.6) * G;
    scrap(() => {
      g.beginPath();
      g.ellipse(ox, oy, r * 1.4, r, rr(0, Math.PI), 0, Math.PI * 2);
    }, colorFor(i + 2), 0.6);
  }

  g.filter = 'none';
  return c;
}

// ---------------------------------------------------------------- sticker ----

/**
 * Build a sticker.
 *   text      the label (keep it short; lowercase reads best in this font)
 *   fill      CSS colour of the flat fill
 *            (multi-word text is stacked one word per line)
 *   options   em          world size of one font em (sets the sticker's size; default 0.1)
 *             lightDir    world direction toward the key light (Vector3, shared)
 *             thickness   world thickness of the vinyl (default 0.3% of the width)
 *             peelDir     sticker-space direction the peel travels toward (Vector2)
 * Returns { root, width, height, curl, setLift, setShadowOpacity, residue, outline(), dispose() }.
 */
export function makeSticker(text, fill, options = {}) {
  const {
    em = 0.1,
    lightDir = new THREE.Vector3(-0.4, 0.8, 0.45).normalize(),
    peelDir = new THREE.Vector2(0.86, -0.5).normalize(),
    maxAnisotropy = 8,
  } = options;

  const a = drawStickerArt(text, fill);
  const width = (em * a.W) / a.fontPx;
  const height = (width * a.H) / a.W;
  const thickness = options.thickness ?? width * 0.003; // a hairline edge: flat vinyl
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
  flat.position.y = thickness + width * 0.0005;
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

  // Hit-area shape: the die-cut outline itself, and a stepped ring one grid cell
  // outside it for the focus ring (root space; canvas rows run toward the viewer).
  const toLocal = ([c, r]) => new THREE.Vector3(((c * a.G) / a.W - 0.5) * width, 0, ((r * a.G) / a.H - 0.5) * height);
  const outlineLocal = traceOutline(a.on, a.cols, a.rows).map(toLocal);
  const ringLocal = traceOutline(growCells(a.on, a.cols, a.rows), a.cols, a.rows).map(toLocal);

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
    /** World points of the die-cut outline (which: 'outline' or 'ring'), for screen hit areas. */
    outline(which = 'outline', target = []) {
      root.updateWorldMatrix(true, false);
      const pts = which === 'ring' ? ringLocal : outlineLocal;
      target.length = pts.length;
      pts.forEach((c, i) => {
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
