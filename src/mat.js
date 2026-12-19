// Self-healing cutting mat: grid, 45° guide lines and ruler marks, drawn on canvas.
// Redraws when the element resizes so lines stay crisp at any size or zoom.

export function drawMat(canvas) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  const green = v('--mat-green');
  const line = v('--mat-line');
  const strong = v('--mat-line-strong');
  const mono = v('--font-mono');

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = green;
  ctx.fillRect(0, 0, w, h);

  // Grid area sits inside a border that carries the numbers.
  const small = w < 640;
  const border = Math.max(small ? 22 : 24, Math.min(w, h) * 0.045);
  const innerW = w - border * 2;
  const innerH = h - border * 2;
  const target = small ? 16 : 24;
  const nx = Math.max(4, Math.round(innerW / target));
  const cell = innerW / nx;
  const ny = Math.max(4, Math.floor(innerH / cell));
  const left = border;
  const top = (h - ny * cell) / 2;
  const right = left + nx * cell;
  const bottom = top + ny * cell;

  // Snap to device pixels so 1px lines don't blur.
  const snap = (x) => (Math.round(x * dpr) + 0.5) / dpr;

  // 45° guide lines from the bottom-left corner, clipped to the grid.
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.setLineDash([cell * 0.5, cell * 0.25]);
  const d = Math.max(right - left, bottom - top);
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left + d, bottom - d);
  ctx.moveTo(right, bottom);
  ctx.lineTo(right - d, bottom - d);
  ctx.stroke();
  ctx.restore();

  // Minor grid every cell, major every 5.
  const gridLines = (major) => {
    ctx.beginPath();
    for (let i = 0; i <= nx; i++) {
      if ((i % 5 === 0) !== major) continue;
      const x = snap(left + i * cell);
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let j = 0; j <= ny; j++) {
      if ((j % 5 === 0) !== major) continue;
      const y = snap(top + j * cell);
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  };
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  gridLines(false);
  ctx.strokeStyle = strong;
  ctx.lineWidth = 1.25;
  gridLines(true);

  // Ruler ticks in the border: long at 5s, short at each cell, tiny at halves.
  ctx.strokeStyle = strong;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const tick = (i) => (i % 5 === 0 ? border * 0.42 : i % 1 === 0 ? border * 0.26 : border * 0.14);
  for (let i = 0; i <= nx; i += 0.5) {
    const x = snap(left + i * cell);
    const t = tick(i);
    ctx.moveTo(x, top);
    ctx.lineTo(x, top - t);
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, bottom + t);
  }
  for (let j = 0; j <= ny; j += 0.5) {
    const y = snap(top + j * cell);
    const t = tick(j);
    ctx.moveTo(left, y);
    ctx.lineTo(left - t, y);
    ctx.moveTo(right, y);
    ctx.lineTo(right + t, y);
  }
  ctx.stroke();

  // Numbers along the top and left edges.
  const fontPx = Math.max(8, Math.min(11, cell * 0.45));
  ctx.font = `${fontPx}px ${mono}`;
  ctx.fillStyle = strong;
  const every = small ? 5 : cell < 22 ? 2 : 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let i = every; i < nx; i += every) {
    ctx.fillText(String(i), left + i * cell, top - border * 0.46);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let j = every; j < ny; j += every) {
    ctx.fillText(String(j), left - border * 0.48, top + j * cell);
  }
}

/** Draw now and again whenever the canvas changes size. */
export function mountMat(canvas) {
  let queued = false;
  const redraw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      drawMat(canvas);
    });
  };
  new ResizeObserver(redraw).observe(canvas);
  redraw();
}
