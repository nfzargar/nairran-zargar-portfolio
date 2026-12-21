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
import { RESIDUE_ENABLED, STICKER_FONT, STICKER_STYLE } from './config.js';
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
// Paper, cream to light grey. This layer is unlit, so every tone is pre-dimmed to
// at most ~0.5 linear luminance: under the 0.55 bloom threshold, like the stickers.
const PAPER_TONES = ['#b8b1a2', '#b5afa3', '#b1ada5', '#b6b0a5', '#afaba4'];
const FIBRE = [196, 190, 178]; // loose fibres at torn edges: a touch lighter
const HIGHLIGHT = [200, 195, 184]; // the lifted end of a curl catching the light

/** A repeating paper-grain fill: the tone, speckled, with faint fibres through it. */
function grainPattern(g, tone, rand) {
  const n = 96;
  const c = canvas(n, n);
  const x = c.getContext('2d');
  x.fillStyle = tone;
  x.fillRect(0, 0, n, n);
  const img = x.getImageData(0, 0, n, n);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (rand() - 0.55) * 14;
    d[i] += v;
    d[i + 1] += v;
    d[i + 2] += v;
  }
  x.putImageData(img, 0, 0);
  x.lineWidth = 0.7;
  for (let i = 0; i < 46; i++) {
    x.strokeStyle = rand() < 0.45 ? 'rgba(255,250,240,0.07)' : 'rgba(60,52,40,0.09)';
    const px = rand() * n;
    const py = rand() * n;
    const a = rand() * Math.PI;
    const l = 4 + rand() * 12;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a + 0.4) * l * 0.5, py + Math.sin(a + 0.4) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  return g.createPattern(c, 'repeat');
}

/**
 * What's left on the mat when the paper sticker is peeled: the bits of paper that
 * tore off and stayed stuck, as if they'd need a fingernail to scrape away.
 *   - 4 larger torn patches of thin paper, with grain and a few thin spots the
 *     mat's blue shows through
 *   - 10 long, thin torn strips (3:1 to 8:1), some along the pull and some across
 *     it; three curl up at one end (lighter lifted edge, thin soft shadow under it)
 *   - clusters of crumbs and rolled pills along the die-cut edge and at the corners
 * Every edge is torn: noise-displaced, with a fringe of lighter fibres. A few
 * pieces keep a thin edge of the sticker's colour. Fixed seed: identical each peel.
 */
function drawResidue(a, fill, peelDir) {
  const rand = seeded(RESIDUE_SEED);
  const rr = (lo, hi) => lo + (hi - lo) * rand();
  const s = Math.min(0.75, 1400 / Math.max(a.W, a.H));
  const c = canvas(Math.ceil(a.W * s), Math.ceil(a.H * s));
  const g = c.getContext('2d');
  g.scale(s, s);
  const G = a.G;
  const px = 1 / s; // one canvas pixel, in art units
  const rgba = ([r, gg, b], al) => `rgba(${r},${gg},${b},${al})`;
  const tones = PAPER_TONES.map((t) => grainPattern(g, t, rand));

  // The pull, in canvas space (peelDir is x right, y up; canvas y runs down).
  const pull = Math.atan2(-peelDir.y, peelDir.x);
  const along = ([x, y]) => x * peelDir.x - y * peelDir.y;
  const clampX = (x) => Math.min(a.W - G * 0.6, Math.max(G * 0.6, x));
  const clampY = (y) => Math.min(a.H - G * 0.6, Math.max(G * 0.6, y));

  // Inside the die-cut: the cells, ranked from where the peel began to where it ended.
  const cells = [];
  for (let y = 0; y < a.rows; y++) for (let x = 0; x < a.cols; x++) if (a.on[y * a.cols + x]) cells.push([(x + 0.5) * G, (y + 0.5) * G]);
  cells.sort((p, q) => along(q) - along(p));
  const cellIn = (lo, hi) => cells[Math.floor(rr(lo, hi) * (cells.length - 1))];
  const corners = traceOutline(a.on, a.cols, a.rows).map(([x, y]) => [x * G, y * G]);
  corners.sort((p, q) => along(q) - along(p));
  const edges = a.edges.map((e) => [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2]);

  // A torn outline: walk the rough polygon in small steps, pushing each point in
  // or out along the edge normal by smoothed noise plus fine jitter. Each vertex
  // may carry its own amplitude for the edge that leaves it.
  function torn(poly, amp, step = G * 0.045) {
    const out = [];
    let v = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0, e = amp] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L;
      const ny = dx / L;
      const n = Math.max(2, Math.ceil(L / step));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        v = v * 0.72 + rr(-1, 1) * 0.55;
        const d = (v + rr(-0.4, 0.4)) * e;
        out.push([x0 + dx * t + nx * d, y0 + dy * t + ny * d, nx, ny]);
      }
    }
    return out;
  }
  const trace = (pts) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  const centroid = (pts) => {
    let x = 0;
    let y = 0;
    for (const p of pts) {
      x += p[0];
      y += p[1];
    }
    return [x / pts.length, y / pts.length];
  };

  // Feathered fringe: short, fine, lighter fibres poking out of a torn edge.
  function fringe(pts, cx, cy, len) {
    g.save();
    g.lineCap = 'round';
    g.lineWidth = px * 0.9;
    for (const [x, y, nx, ny] of pts) {
      if (rand() < 0.4) continue;
      const out = (x - cx) * nx + (y - cy) * ny >= 0 ? 1 : -1;
      const l = len * rr(0.25, 1);
      const t = rr(-0.7, 0.7);
      const fx = nx * out * Math.cos(t) - ny * out * Math.sin(t);
      const fy = nx * out * Math.sin(t) + ny * out * Math.cos(t);
      g.strokeStyle = rgba(FIBRE, rr(0.3, 0.75));
      g.beginPath();
      g.moveTo(x - fx * l * 0.3, y - fy * l * 0.3);
      g.quadraticCurveTo(x + fx * l * 0.5 + rr(-1, 1) * l * 0.2, y + fy * l * 0.5 + rr(-1, 1) * l * 0.2, x + fx * l, y + fy * l);
      g.stroke();
    }
    g.restore();
  }

  // One piece of paper: a thin contact shadow, the grained fill, then (inside it)
  // any thin spots, a lighter torn rim and a run of the sticker's colour; then fibres.
  function piece(pts, { tone = 0, pink = 0, thin = 0, fibre = G * 0.07, inside } = {}) {
    const [cx, cy] = centroid(pts);
    g.save();
    g.filter = `blur(${Math.max(px, G * 0.022)}px)`;
    g.fillStyle = 'rgba(0,0,0,0.34)';
    g.translate(G * 0.022, G * 0.032);
    trace(pts);
    g.fill();
    g.restore();

    g.fillStyle = tones[tone % tones.length];
    trace(pts);
    g.fill();

    g.save();
    trace(pts);
    g.clip();
    // Mottling: paper never lies quite evenly.
    g.filter = `blur(${G * 0.12}px)`;
    for (let i = 0; i < 5; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(70,60,48,0.06)' : 'rgba(255,250,240,0.04)';
      g.beginPath();
      g.arc(cx + rr(-1, 1) * G * 0.6, cy + rr(-1, 1) * G * 0.4, G * rr(0.15, 0.4), 0, Math.PI * 2);
      g.fill();
    }
    // Thin spots: the paper split in its thickness, and the blue shows through.
    if (thin) {
      g.globalCompositeOperation = 'destination-out';
      g.filter = `blur(${G * 0.05}px)`;
      for (let i = 0; i < thin; i++) {
        const sx = cx + rr(-1, 1) * G * 0.9;
        const sy = cy + rr(-1, 1) * G * 0.5;
        const r = G * rr(0.2, 0.45);
        g.fillStyle = `rgba(0,0,0,${rr(0.35, 0.6)})`;
        trace(torn(Array.from({ length: 7 }, (_, k) => {
          const an = (k / 7) * Math.PI * 2;
          return [sx + Math.cos(an) * r * rr(0.6, 1), sy + Math.sin(an) * r * rr(0.4, 0.8)];
        }), r * 0.12, r * 0.25));
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
    g.filter = 'none';
    // Torn rim: exposed fibres read a little lighter than the face.
    g.strokeStyle = rgba(FIBRE, 0.5);
    g.lineWidth = px * 2;
    trace(pts);
    g.stroke();
    if (pink) {
      // A run of the edge still carries a sliver of the sticker's printed face.
      const n = pts.length;
      const from = Math.floor(rr(0, n));
      g.strokeStyle = fill;
      g.lineWidth = G * 0.11;
      g.lineJoin = 'round';
      g.beginPath();
      for (let k = 0; k < Math.floor(n * pink); k++) {
        const [x, y] = pts[(from + k) % n];
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    if (inside) inside();
    g.restore();
    fringe(pts, cx, cy, fibre);
  }

  // --- 1. larger torn patches of thin paper (4), mostly where the tear started ---
  [cellIn(0, 0.25), cellIn(0.15, 0.4), cellIn(0.45, 0.65), cellIn(0.8, 1)].forEach(([x0, y0], i) => {
    const x = clampX(x0);
    const y = clampY(y0);
    const rx = G * rr(1.7, 2.6);
    const ry = rx * rr(0.5, 0.8);
    const rot = rr(0, Math.PI);
    const n = 11;
    const poly = Array.from({ length: n }, (_, k) => {
      const an = (k / n) * Math.PI * 2;
      const r = rr(0.55, 1);
      const lx = Math.cos(an) * rx * r;
      const ly = Math.sin(an) * ry * r;
      return [x + lx * Math.cos(rot) - ly * Math.sin(rot), y + lx * Math.sin(rot) + ly * Math.cos(rot)];
    });
    piece(torn(poly, G * 0.09), { tone: i, pink: i === 0 ? 0.3 : 0, thin: 2 + (i % 3), fibre: G * 0.09 });
  });

  // --- 2. long, thin torn strips (10), along and across the pull; 3 curl up ---
  for (let i = 0; i < 10; i++) {
    const [x0, y0] = cellIn(i < 6 ? 0 : 0.4, i < 6 ? 0.6 : 1);
    const x = clampX(x0);
    const y = clampY(y0);
    const L = G * rr(2.0, 4.6);
    const w = L / rr(3, 8);
    const ang = (i % 2 ? pull : pull + Math.PI / 2) + rr(-0.35, 0.35);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const at = (u, v) => [x + ca * u - sa * v, y + sa * u + ca * v];
    const m = 5;
    const top = [];
    const bot = [];
    for (let k = 0; k <= m; k++) {
      const u = (k / m - 0.5) * L;
      top.push([...at(u, -w * 0.5 * rr(0.6, 1.1)), w * 0.1]);
      bot.push([...at(u, w * 0.5 * rr(0.6, 1.1)), w * 0.1]);
    }
    top[m][2] = w * 0.35; // the ends tore across: rougher than the long sides
    bot[0][2] = w * 0.35;
    const pts = torn([...top, ...bot.reverse()], w * 0.1, Math.min(G * 0.045, w * 0.3));
    const curl = i === 1 || i === 4 || i === 8;
    if (curl) {
      // The lifted end throws a thin soft shadow a little further out.
      const [ex, ey] = at(L * 0.42, 0);
      g.save();
      g.filter = `blur(${G * 0.05}px)`;
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.beginPath();
      g.ellipse(ex + G * 0.07, ey + G * 0.09, L * 0.14, w * 0.6, ang, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    piece(pts, {
      tone: i + 1,
      pink: i === 3 || i === 7 ? 0.25 : 0,
      fibre: G * 0.06,
      inside: curl
        ? () => {
            // Lit, lifted end: a gradient to a lighter edge, with a faint crease.
            const [ax, ay] = at(L * 0.2, 0);
            const [bx, by] = at(L * 0.5, 0);
            const gr = g.createLinearGradient(ax, ay, bx, by);
            gr.addColorStop(0, rgba(HIGHLIGHT, 0));
            gr.addColorStop(1, rgba(HIGHLIGHT, 0.7));
            g.fillStyle = gr;
            g.fillRect(x - L, y - L, L * 2, L * 2);
            const [c0x, c0y] = at(L * 0.22, -w);
            const [c1x, c1y] = at(L * 0.22, w);
            g.strokeStyle = 'rgba(40,34,26,0.16)';
            g.lineWidth = px * 1.5;
            g.beginPath();
            g.moveTo(c0x, c0y);
            g.lineTo(c1x, c1y);
            g.stroke();
          }
        : undefined,
    });
  }

  // --- 3. crumbs and rolled pills, clustered at the corners and along the cut ---
  const spots = [corners[0], corners[1], corners[corners.length - 1], corners[corners.length - 2]];
  for (let i = 0; i < 4; i++) spots.push(edges[Math.floor(rand() * edges.length)]);
  for (const [sx, sy] of spots) {
    const count = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < count; k++) {
      const x = clampX(sx + rr(-1, 1) * G * 0.35);
      const y = clampY(sy + rr(-1, 1) * G * 0.35);
      const rx = G * rr(0.035, 0.1);
      const ry = rx * rr(0.5, 0.85);
      const rot = rr(0, Math.PI);
      g.save();
      g.filter = `blur(${Math.max(px * 0.7, rx * 0.35)}px)`;
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.beginPath();
      g.ellipse(x + rx * 0.35, y + rx * 0.45, rx, ry, rot, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // Rolled: lit on the side toward the key light (up and left), darker beneath.
      const gr = g.createRadialGradient(x - rx * 0.35, y - ry * 0.4, 0, x, y, rx * 1.1);
      gr.addColorStop(0, rgba(FIBRE, 1));
      gr.addColorStop(0.6, PAPER_TONES[k % PAPER_TONES.length]);
      gr.addColorStop(1, '#8f897e');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      g.fill();
    }
    // A couple of stray fibres in each cluster.
    g.lineCap = 'round';
    g.lineWidth = px * 0.9;
    for (let k = 0; k < 3; k++) {
      const x = sx + rr(-1, 1) * G * 0.4;
      const y = sy + rr(-1, 1) * G * 0.4;
      const an = rr(0, Math.PI * 2);
      const l = G * rr(0.1, 0.25);
      g.strokeStyle = rgba(FIBRE, rr(0.4, 0.7));
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(an + 0.6) * l * 0.6, y + Math.sin(an + 0.6) * l * 0.6, x + Math.cos(an) * l, y + Math.sin(an) * l);
      g.stroke();
    }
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

  // Residue (hidden until peeled). Only built when RESIDUE_ENABLED; otherwise null.
  let residue = null;
  if (RESIDUE_ENABLED) {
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
    residue = new THREE.Mesh(residueGeo, residueMat);
    residue.position.y = 0.0015;
    residue.renderOrder = 1;
    residue.visible = false;
    root.add(residue);
    disposables.push(residueMat, residueGeo);
  }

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
