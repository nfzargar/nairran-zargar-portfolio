// Paper sheet: a real HTML dialog laid over the mat.
//
// Opening: the sheet arrives folded in half, tossed in from the edge of the
// screen; it lands with a shadow and unfolds flat (the left half is a 3D flap,
// a hidden copy of the content, that swings over). Closing: the HTML is swapped
// for a WebGL copy that crumples into a paper ball and is tossed off screen
// (see overlay.js). The mat behind dims while it's open; Escape, the close
// button and clicking the dimmed mat all close it. Focus moves into the sheet
// and back to whatever opened it, and the page behind is inert meanwhile.
//
// Reduced motion: no toss, unfold or crumple; the sheet just appears and goes.

import { SECTIONS } from '../sections.js';

const TOSS_MS = 480;
const UNFOLD_MS = 700;
const DIM_MS = 320;
const CRUMPLE_MS = 520;
const THROW_MS = 520;
const THROW_AT = 0.62; // the throw starts this far into the crumple

export function createSheet({ root, overlay, reduced, inertTargets, animate }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.hidden = true;

  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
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
  let running = [];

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

    if (reduced()) {
      overlay.setDim(1);
    } else {
      const dimDone = animate(DIM_MS / 1000, (k) => overlay.setDim(k));
      await tossAndUnfold();
      await dimDone;
    }
    state = 'open';
    close.focus({ preventScroll: true });
    if (pendingClose) requestClose();
  }

  async function tossAndUnfold() {
    // Folded: only the right half of the real sheet shows, with the flap (a copy
    // of the left half, aria-hidden) folded over on top of it.
    const flap = document.createElement('div');
    flap.className = 'sheet-flap';
    flap.setAttribute('aria-hidden', 'true');
    const front = document.createElement('div');
    front.className = 'sheet-flap-front';
    const copy = sheet.cloneNode(true);
    copy.removeAttribute('role');
    copy.removeAttribute('aria-modal');
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    copy.inert = true;
    copy.style.width = `${sheet.offsetWidth}px`;
    copy.style.height = `${sheet.offsetHeight}px`;
    front.append(copy);
    const back = document.createElement('div');
    back.className = 'sheet-flap-back';
    flap.append(front, back);
    paper.append(flap);

    sheet.style.clipPath = 'inset(0 0 0 50%)';
    flap.style.transform = 'perspective(1800px) rotateY(180deg)';

    // Toss in from the bottom-right edge of the screen, spinning, high in the air
    // (big soft shadow), and land (tight shadow).
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const toss = wrap.animate(
      [
        {
          transform: `translate(${vw * 0.55}px, ${vh * 0.75}px) rotate(-38deg) scale(1.12)`,
          filter: 'drop-shadow(0 46px 38px rgba(0, 0, 0, 0.28))',
        },
        {
          transform: 'translate(0, 0) rotate(-2.5deg) scale(1)',
          filter: 'drop-shadow(0 5px 7px rgba(0, 0, 0, 0.32))',
        },
      ],
      { duration: TOSS_MS, easing: 'cubic-bezier(0.18, 0.7, 0.3, 1)', fill: 'forwards' }
    );
    running = [toss];
    await toss.finished.catch(() => {});

    // Unfold: the flap swings over, the paper straightens as it settles.
    const unfold = flap.animate(
      [{ transform: 'perspective(1800px) rotateY(180deg)' }, { transform: 'perspective(1800px) rotateY(0deg)' }],
      { duration: UNFOLD_MS, easing: 'cubic-bezier(0.55, 0, 0.25, 1)', fill: 'forwards' }
    );
    const settle = wrap.animate(
      [
        { transform: 'rotate(-2.5deg)', filter: 'drop-shadow(0 5px 7px rgba(0, 0, 0, 0.32))' },
        { transform: 'rotate(0deg)', filter: 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.3))' },
      ],
      { duration: UNFOLD_MS, easing: 'ease-in-out', fill: 'forwards' }
    );
    running = [unfold, settle];
    await unfold.finished.catch(() => {});
    running.forEach((a) => a.cancel());
    toss.cancel();
    running = [];
    flap.remove();
    sheet.style.clipPath = '';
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
      overlay.setDim(0);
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
      overlay.setDim(1 - Math.min(1, t / (DIM_MS * 1.4)));
    });
    overlay.clearBall();
    overlay.setDim(0);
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
      running.forEach((a) => a.cancel());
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
  return c;
}
