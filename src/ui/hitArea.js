// Accessible hit area for a sticker in the WebGL scene: a real <button> laid over
// the sticker's on-screen shape. Clicks only land inside the sticker's projected
// outline (clip-path), and keyboard focus draws a ring that follows that outline.
//
//   const hit = createHitArea(layer, { label: 'Click me', onActivate, onHover });
//   hit.setShape(outline, ring);  // screen points [x, y] in px, relative to the layer
//   hit.setVisible(true);

const SVG = 'http://www.w3.org/2000/svg';

export function createHitArea(layer, { label, onActivate, onHover }) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'sticker-hit';
  el.setAttribute('aria-label', label);
  el.hidden = true;

  // Focus ring: an SVG outline one stepped grid cell outside the sticker's die-cut. Sits in the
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
    /**
     * shape: screen points [x, y] (px) of the sticker's outline, clockwise;
     * ring: the focus-ring outline, a little outside it.
     */
    setShape(shape, ring) {
      const xs = shape.map((p) => p[0]);
      const ys = shape.map((p) => p[1]);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      el.style.transform = `translate(${minX}px, ${minY}px)`;
      el.style.width = `${Math.max(...xs) - minX}px`;
      el.style.height = `${Math.max(...ys) - minY}px`;
      el.style.clipPath = `polygon(${shape.map(([x, y]) => `${(x - minX).toFixed(1)}px ${(y - minY).toFixed(1)}px`).join(', ')})`;
      poly.setAttribute('points', ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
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
