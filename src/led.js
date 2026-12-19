// Dot-matrix LED renderer: 5x7 amber-on-black, like a classic scrolling sign.
//
//   renderLed(canvas, text, options)       draw once (static sign)
//   createLedScroller(canvas, text, opts)  right-to-left looping marquee
//
// Text is uppercased. "\n" makes a new line. Unknown characters render as "?".

const GLYPH_ROWS = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11100 10010 10001 10001 10001 10010 11100',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 10001 11001 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 10001 01010 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  ',': '00000 00000 00000 00000 01100 00100 01000',
  '!': '00100 00100 00100 00100 00100 00000 00100',
  '?': '01110 10001 00001 00010 00100 00000 00100',
  "'": '01100 00100 01000 00000 00000 00000 00000',
  '&': '01100 10010 10100 01000 10101 10010 01101',
  '/': '00000 00001 00010 00100 01000 10000 00000',
  ':': '00000 01100 01100 00000 01100 01100 00000',
  '@': '01110 10001 00001 01101 10101 10101 01110',
};

const GLYPH_H = 7;
const GLYPH_W = 5;

// Each glyph becomes 5 column bitmasks (bit r = row r lit).
const GLYPHS = Object.fromEntries(
  Object.entries(GLYPH_ROWS).map(([ch, spec]) => {
    const rows = spec.split(' ');
    const cols = [];
    for (let c = 0; c < GLYPH_W; c++) {
      let bits = 0;
      for (let r = 0; r < GLYPH_H; r++) if (rows[r][c] === '1') bits |= 1 << r;
      cols.push(bits);
    }
    return [ch, cols];
  })
);

/** Column bitmasks for one line of text, with one blank column between characters. */
export function textToColumns(line) {
  const out = [];
  [...line.toUpperCase()].forEach((ch, i) => {
    if (i > 0) out.push(0);
    out.push(...(GLYPHS[ch] ?? GLYPHS['?']));
  });
  return out;
}

/** Width in dots of a line of text (no padding). */
export function textWidth(line) {
  return line.length ? line.length * (GLYPH_W + 1) - 1 : 0;
}

/** Greedy word wrap so each line fits in `maxCols` dots. */
export function wrapText(text, maxCols) {
  const maxChars = Math.max(1, Math.floor((maxCols + 1) / (GLYPH_W + 1)));
  const lines = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= maxChars || !cur) cur = next;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

const DEFAULTS = {
  pitch: 8, // CSS px from one dot centre to the next
  dot: 0.74, // dot diameter as a fraction of pitch
  on: '#ffb000',
  off: '#2b2016',
  bg: '#0c0b0a',
  glow: true,
  padX: 2, // blank dot columns left/right
  padY: 1, // blank dot rows top/bottom
  lineGap: 2, // blank dot rows between lines
  cols: null, // display width in dots; null = fit the text
  align: 'center', // 'center' | 'left' (ignored when scrolling)
  scroll: null, // { offset, gap } when used as a marquee
};

// Per-canvas cache of the unlit background and the glowing-dot sprite.
const cache = new WeakMap();

function spriteKey({ pitch, dot, on, off, bg, glow }, dpr) {
  return [pitch, dot, on, off, bg, glow, dpr].join('|');
}

function buildSprites({ pitch, dot, on, glow }, dpr) {
  // Lit dot: bright core plus a soft halo that spills a little onto neighbours.
  const size = Math.ceil(pitch * 2 * dpr);
  const lit = document.createElement('canvas');
  lit.width = lit.height = size;
  const g = lit.getContext('2d');
  const c = size / 2;
  const r = (pitch * dot * dpr) / 2;
  if (glow) {
    const halo = g.createRadialGradient(c, c, r * 0.6, c, c, size / 2);
    halo.addColorStop(0, withAlpha(on, 0.35));
    halo.addColorStop(1, withAlpha(on, 0));
    g.fillStyle = halo;
    g.fillRect(0, 0, size, size);
  }
  const core = g.createRadialGradient(c - r * 0.25, c - r * 0.25, 0, c, c, r);
  core.addColorStop(0, '#fff1c4');
  core.addColorStop(0.35, on);
  core.addColorStop(1, shade(on, 0.78));
  g.fillStyle = core;
  g.beginPath();
  g.arc(c, c, r, 0, Math.PI * 2);
  g.fill();
  return { lit, size };
}

function drawBackground(ctx, cols, rows, { pitch, dot, off, bg }, dpr) {
  const w = cols * pitch * dpr;
  const h = rows * pitch * dpr;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = off;
  const r = (pitch * dot * dpr) / 2;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.beginPath();
      ctx.arc((x + 0.5) * pitch * dpr, (y + 0.5) * pitch * dpr, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draw `text` on `canvas` as a dot-matrix sign. Sizes the canvas itself
 * (CSS size = cols*pitch by rows*pitch). Returns { cols, rows, width, height }.
 */
export function renderLed(canvas, text, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const { pitch, padX, padY, lineGap, scroll } = opts;
  const dpr = window.devicePixelRatio || 1;

  const lines = String(text).split('\n');
  const lineCols = lines.map(textToColumns);
  const contentW = Math.max(...lineCols.map((c) => c.length));
  const cols = opts.cols ?? contentW + padX * 2;
  const rows = lines.length * GLYPH_H + (lines.length - 1) * lineGap + padY * 2;

  // Resize only when needed (resizing clears and is slow).
  const pxW = Math.round(cols * pitch * dpr);
  const pxH = Math.round(rows * pitch * dpr);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
    canvas.style.width = `${cols * pitch}px`;
    canvas.style.height = `${rows * pitch}px`;
  }

  // Cached layers: the unlit grid and the lit-dot sprite.
  let entry = cache.get(canvas);
  const bgKey = `${spriteKey(opts, dpr)}|${cols}x${rows}`;
  if (!entry || entry.bgKey !== bgKey) {
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = pxW;
    bgCanvas.height = pxH;
    drawBackground(bgCanvas.getContext('2d'), cols, rows, opts, dpr);
    entry = { bgKey, bgCanvas, ...buildSprites(opts, dpr) };
    cache.set(canvas, entry);
  }

  const ctx = canvas.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(entry.bgCanvas, 0, 0);
  ctx.globalCompositeOperation = opts.glow ? 'lighter' : 'source-over';

  const p = pitch * dpr;
  const half = entry.size / 2;
  const drawCol = (bits, x, top) => {
    for (let r = 0; r < GLYPH_H; r++) {
      if (bits & (1 << r)) {
        ctx.drawImage(entry.lit, (x + 0.5) * p - half, (top + r + 0.5) * p - half);
      }
    }
  };

  lineCols.forEach((colsOfLine, i) => {
    const top = padY + i * (GLYPH_H + lineGap);
    if (scroll) {
      // Marquee: the strip is text + gap, tiled, so the loop never jumps.
      const strip = colsOfLine.length + scroll.gap;
      for (let x = padX; x < cols - padX; x++) {
        const src = (((x - padX + scroll.offset) % strip) + strip) % strip;
        if (src < colsOfLine.length) drawCol(colsOfLine[src], x, top);
      }
    } else {
      const start =
        opts.align === 'left' ? padX : Math.floor((cols - colsOfLine.length) / 2);
      colsOfLine.forEach((bits, j) => drawCol(bits, start + j, top));
    }
  });

  ctx.globalCompositeOperation = 'source-over';
  return { cols, rows, width: cols * pitch, height: rows * pitch };
}

/**
 * Right-to-left looping marquee. `speed` is in dot columns per second
 * (6 columns = one character). Moves in whole columns, like real hardware.
 * Returns { stop() }.
 */
export function createLedScroller(canvas, text, options = {}) {
  const { speed = 36, gap, ...rest } = options;
  const line = String(text).replace(/\n/g, ' ');
  const len = textToColumns(line).length;
  const cols = rest.cols ?? 80;
  const stripGap = gap ?? Math.max(18, Math.floor(cols / 3));
  const strip = len + stripGap;

  let raf = 0;
  let t0 = null;
  let last = -1;
  const frame = (t) => {
    if (t0 === null) t0 = t;
    const offset = Math.floor(((t - t0) / 1000) * speed) % strip;
    if (offset !== last) {
      last = offset;
      renderLed(canvas, line, { ...rest, cols, scroll: { offset, gap: stripGap } });
    }
    raf = requestAnimationFrame(frame);
  };
  renderLed(canvas, line, { ...rest, cols, scroll: { offset: 0, gap: stripGap } });
  raf = requestAnimationFrame(frame);
  return { stop: () => cancelAnimationFrame(raf) };
}

// --- colour helpers (hex only) ---
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function withAlpha(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function shade(hex, k) {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
}
