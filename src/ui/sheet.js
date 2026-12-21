// Paper sheet: a real HTML dialog laid over the mat.
//
// Opening, the mirror of closing: a WebGL paper ball of the sheet (its text
// wrapped round it) arcs in from off the left edge with a slight spin, lands
// with a squash and a contact shadow, and unfolds flat (the crumple run
// backwards) into exactly the HTML sheet's place, which takes over on the last
// frame. Closing: the HTML is swapped for the same WebGL copy, which crumples
// into a ball and is tossed off the right edge (see overlay.js). The mat stays
// at full brightness behind it; Escape, the close button and clicking the mat
// outside the sheet all close it. Focus moves into the sheet
// and back to whatever opened it, and the page behind is inert meanwhile.
//
// Reduced motion: no arc, unfold or crumple; the sheet just appears and goes.

import { SECTIONS } from '../sections.js';

const ARC_MS = 400; // entry: the ball's flight in from the left...
const UNFOLD_MS = 600; // ...then it opens out flat (under 1.1 s in all)
const SQUASH_MS = 140; // landing squash, at the start of the unfold
// The sheet lies flat on the mat: only a thin, tight contact shadow at its edge
// (CSS px). The CSS and the WebGL entry both use this, so they match exactly.
const CONTACT_SHADOW = { blur: 1.5, y: 1, alpha: 0.22 };
const CRUMPLE_MS = 520;
const THROW_MS = 520;
const THROW_AT = 0.62; // the throw starts this far into the crumple

export function createSheet({ root, overlay, reduced, inertTargets, animate }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.hidden = true;

  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  const { blur, y, alpha } = CONTACT_SHADOW;
  wrap.style.filter = `drop-shadow(0 ${y}px ${blur}px rgba(0, 0, 0, ${alpha}))`;
  wrap.hidden = true;

  const sheet = document.createElement('section');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.tabIndex = -1;
  const paper = document.createElement('div');
  paper.className = 'sheet-paper';
  paper.append(sheet);
  wrap.append(paper);
  root.append(backdrop, wrap);

  let state = 'closed'; // closed | opening | open | closing
  let opener = null;
  let pendingClose = false;

  function render(name) {
    const sec = SECTIONS[name];
    const id = `sheet-title-${name}`;
    sheet.setAttribute('aria-labelledby', id);
    sheet.innerHTML = '';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sheet-close';
    close.textContent = 'close';
    close.setAttribute('aria-label', `Close ${sec.title}`);
    close.addEventListener('click', () => requestClose());
    const h = document.createElement('h2');
    h.id = id;
    h.textContent = sec.title;
    const body = document.createElement('div');
    body.className = 'sheet-body';
    for (const b of sec.blocks) {
      if (b.p) {
        const p = document.createElement('p');
        p.textContent = b.p;
        body.append(p);
      } else if (b.list) {
        const ul = document.createElement('ul');
        for (const item of b.list) {
          const li = document.createElement('li');
          const t = document.createElement('h3');
          t.textContent = item.title;
          const d = document.createElement('p');
          d.textContent = item.text;
          li.append(t, d);
          ul.append(li);
        }
        body.append(ul);
      }
    }
    sheet.append(close, h, body);
    return close;
  }

  // --- open -------------------------------------------------------------
  async function open(name, from) {
    if (state !== 'closed') return;
    state = 'opening';
    opener = from ?? document.activeElement;
    const close = render(name);
    inertTargets().forEach((el) => (el.inert = true));
    backdrop.hidden = false;
    wrap.hidden = false;
    document.addEventListener('keydown', onKey);

    if (!reduced()) await arcInAndUnfold();
    state = 'open';
    close.focus({ preventScroll: true });
    if (pendingClose) requestClose();
  }

  async function arcInAndUnfold() {
    // Lay the HTML sheet out unseen, paint its WebGL copy from it, and fly that in.
    wrap.style.visibility = 'hidden';
    const rect = sheet.getBoundingClientRect();
    const host = root.getBoundingClientRect();
    const canvas = paintSheet(sheet, rect);
    const ball = overlay.uncrumple(
      canvas,
      { left: rect.left - host.left, top: rect.top - host.top, width: rect.width, height: rect.height },
      { shadowBlur: CONTACT_SHADOW.blur, shadowY: CONTACT_SHADOW.y, shadowAlpha: CONTACT_SHADOW.alpha }
    );
    ball.set(0, 1);
    const arc = ARC_MS / 1000;
    const total = (ARC_MS + UNFOLD_MS) / 1000;
    await animate(total, (t) => {
      const ms = t * total * 1000;
      const fly = Math.min(1, ms / ARC_MS);
      const u = Math.max(0, (ms - ARC_MS) / UNFOLD_MS); // 0..1 through the unfold
      const k = 1 - u * u * (3 - 2 * u); // crumple 1 -> 0, eased
      const sq = Math.max(0, ms - ARC_MS) < SQUASH_MS ? Math.sin((Math.PI * (ms - ARC_MS)) / SQUASH_MS) : 0;
      ball.set(1 - (1 - fly) ** 1.4, ms < arc * 1000 ? 1 : k, fly >= 1 ? sq : 0);
      // Last frame: the flat WebGL sheet and the HTML are identical; show the HTML.
      if (t >= 1) wrap.style.visibility = '';
    });
    // Drop the WebGL copy a frame later, once the HTML has been drawn.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    overlay.clearBall();
  }

  // --- close ------------------------------------------------------------
  function requestClose() {
    if (state === 'opening') {
      pendingClose = true;
      return;
    }
    if (state !== 'open') return;
    pendingClose = false;
    void closeSheet();
  }

  async function closeSheet() {
    state = 'closing';
    document.removeEventListener('keydown', onKey);
    const restore = () => {
      inertTargets().forEach((el) => (el.inert = false));
      if (opener?.isConnected && !opener.hidden) opener.focus({ preventScroll: true });
    };

    if (reduced()) {
      wrap.hidden = true;
      backdrop.hidden = true;
      restore();
      state = 'closed';
      return;
    }

    // Swap the HTML for the WebGL paper (same place, same look) and crumple it.
    const rect = sheet.getBoundingClientRect();
    const host = root.getBoundingClientRect();
    const canvas = paintSheet(sheet, rect);
    const ballCtl = overlay.crumple(canvas, {
      left: rect.left - host.left,
      top: rect.top - host.top,
      width: rect.width,
      height: rect.height,
    });
    ballCtl.set(0, 0);
    wrap.hidden = true;
    backdrop.hidden = true;

    const total = (CRUMPLE_MS * THROW_AT + THROW_MS) / 1000;
    await animate(total, (k) => {
      const t = k * total * 1000;
      const c = Math.min(1, t / CRUMPLE_MS);
      const th = Math.max(0, Math.min(1, (t - CRUMPLE_MS * THROW_AT) / THROW_MS));
      ballCtl.set(1 - (1 - c) ** 2, th * th * (3 - 2 * th) * 0.35 + th * 0.65);
    });
    overlay.clearBall();
    // Back to the sticker once the ball is gone (its focus ring would sit on top of it).
    restore();
    state = 'closed';
  }

  // --- keys: Escape closes, Tab stays inside the sheet ---------------------
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      requestClose();
    } else if (e.key === 'Tab') {
      const focusables = [...sheet.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
  backdrop.addEventListener('click', () => requestClose());

  return {
    open,
    close: requestClose,
    get state() {
      return state;
    },
    dispose() {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      wrap.remove();
    },
  };
}

/**
 * Paint the sheet onto a canvas for the crumple: paper, then every text line
 * where the browser laid it out (Range client rects), in the same fonts.
 */
function paintSheet(sheet, rect) {
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(rect.width * scale));
  c.height = Math.max(1, Math.round(rect.height * scale));
  const g = c.getContext('2d');
  g.scale(scale, scale);
  const cs = getComputedStyle(sheet);
  g.fillStyle = cs.backgroundColor || '#f6f2ea';
  g.fillRect(0, 0, rect.width, rect.height);

  // Rules and outlines: element borders (list dividers, the close button's pill).
  for (const el of sheet.querySelectorAll('*')) {
    const st = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const x = r.left - rect.left;
    const y = r.top - rect.top;
    const bt = parseFloat(st.borderTopWidth);
    const bb = parseFloat(st.borderBottomWidth);
    const radius = parseFloat(st.borderTopLeftRadius);
    if (bt > 0 && radius > 0) {
      g.strokeStyle = st.borderTopColor;
      g.lineWidth = bt;
      g.beginPath();
      g.roundRect(x + bt / 2, y + bt / 2, r.width - bt, r.height - bt, Math.min(radius, r.height / 2));
      g.stroke();
      continue;
    }
    g.fillStyle = st.borderTopColor;
    if (bt > 0) g.fillRect(x, y, r.width, bt);
    g.fillStyle = st.borderBottomColor;
    if (bb > 0) g.fillRect(x, y + r.height - bb, r.width, bb);
  }

  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    if (!text.trim()) continue;
    const st = getComputedStyle(node.parentElement);
    g.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    g.fillStyle = st.color;
    g.textBaseline = 'alphabetic';
    // Walk the words, grouping them by the line box they landed in.
    const words = [...text.matchAll(/\S+/g)];
    let line = '';
    let lineRect = null;
    const flush = () => {
      if (!line || !lineRect) return;
      const fs = parseFloat(st.fontSize);
      const base = lineRect.top - rect.top + (lineRect.height + fs * 0.7) / 2;
      g.fillText(line, lineRect.left - rect.left, base);
    };
    for (const w of words) {
      range.setStart(node, w.index);
      range.setEnd(node, w.index + w[0].length);
      const r = range.getBoundingClientRect();
      if (lineRect && Math.abs(r.top - lineRect.top) < 2) {
        line += ` ${w[0]}`;
      } else {
        flush();
        line = w[0];
        lineRect = r;
      }
    }
    flush();
  }

  // The hairline paper edge (the sheet's inset box-shadow).
  const edge = cs.getPropertyValue('--paper-edge').trim();
  if (edge) {
    g.strokeStyle = edge;
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, rect.width - 1, rect.height - 1);
  }
  return c;
}
