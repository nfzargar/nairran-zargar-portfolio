// Accessible hit area for a sticker in the WebGL scene: a real <button> laid over
// the sticker's on-screen shape. Clicks only land inside the sticker's projected
// outline (clip-path), and keyboard focus draws a ring that follows that outline.
//
//   const hit = createHitArea(layer, { label: 'Click me', onActivate, onHover });
//   hit.setQuad(points);  // 4 screen points [x, y] in px, relative to the layer
//   hit.setVisible(true);

const SVG = 'http://www.w3.org/2000/svg';
const RING_GAP = 7; // px between the sticker and its focus ring

export function createHitArea(layer, { label, onActivate, onHover }) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'sticker-hit';
  el.setAttribute('aria-label', label);
  el.hidden = true;

  // Focus ring: an SVG outline of the sticker quad, grown by RING_GAP. Sits in the
  // layer (not inside the button) so the button's clip-path doesn't cut it off.
  const ring = document.createElementNS(SVG, 'svg');
  ring.setAttribute('class', 'sticker-ring');
  ring.setAttribute('aria-hidden', 'true');
  const poly = document.createElementNS(SVG, 'polygon');
  ring.appendChild(poly);
  layer.append(el, ring);

  let hovered = false;
  let focused = false;
  const report = () => onHover?.(hovered || focused);
  el.addEventListener('click', () => {
    if (el.getAttribute('aria-disabled') !== 'true') onActivate?.();
  });
  el.addEventListener('pointerenter', () => ((hovered = true), report()));
  el.addEventListener('pointerleave', () => ((hovered = false), report()));
  el.addEventListener('focus', () => {
    focused = el.matches(':focus-visible');
    ring.classList.toggle('is-focused', focused);
    report();
  });
  el.addEventListener('blur', () => {
    focused = false;
    ring.classList.remove('is-focused');
    report();
  });

  return {
    el,
    /** points: 4 screen corners [x, y] in px, in order around the sticker. */
    setQuad(points) {
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const w = Math.max(...xs) - minX;
      const h = Math.max(...ys) - minY;
      el.style.transform = `translate(${minX}px, ${minY}px)`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.clipPath = `polygon(${points.map(([x, y]) => `${x - minX}px ${y - minY}px`).join(', ')})`;

      // Ring: grow the quad away from its centre by RING_GAP.
      const cx = xs.reduce((a, b) => a + b, 0) / 4;
      const cy = ys.reduce((a, b) => a + b, 0) / 4;
      const grown = points.map(([x, y]) => {
        const dx = x - cx;
        const dy = y - cy;
        const len = Math.hypot(dx, dy) || 1;
        return [x + (dx / len) * RING_GAP * 1.4, y + (dy / len) * RING_GAP * 1.4];
      });
      poly.setAttribute('points', grown.map((p) => p.join(',')).join(' '));
    },
    setVisible(v) {
      el.hidden = !v;
      ring.style.display = v ? '' : 'none';
      if (!v && (hovered || focused)) {
        hovered = focused = false;
        ring.classList.remove('is-focused');
        report();
      }
    },
    /** Ignore activation (e.g. while a transition runs) without dropping focus. */
    setDisabled(d) {
      el.setAttribute('aria-disabled', d ? 'true' : 'false');
      el.classList.toggle('is-busy', d);
    },
    get disabled() {
      return el.getAttribute('aria-disabled') === 'true';
    },
    focus() {
      el.focus({ preventScroll: true });
    },
    dispose() {
      el.remove();
      ring.remove();
    },
  };
}
