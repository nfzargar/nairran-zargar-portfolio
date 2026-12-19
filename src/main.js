import './styles.css';
import { renderLed, createLedScroller, textWidth, wrapText } from './led.js';
import { mountMat } from './mat.js';

// TODO(nairran): decide on the full name "NAIRRAN FAROOQ ZARGAR". If used, it
// wraps onto lines on narrow screens so it never scrolls.
const NAME = 'NAIRRAN ZARGAR';
// TODO(nairran): final one-liner, about 8 to 10 words.
const ONE_LINER = 'CS + DESIGN STUDENT BUILDING INTERACTIVE THINGS';

const LED = {
  on: '#ffb000',
  off: '#2b2016',
  bg: '#0c0b0a',
};
// Dot columns per second (6 columns = 1 character). Slower when the sign shows
// only a few characters at once (phones), so the sentence reads in one pass.
const SCROLL_SPEED = 36;
const SCROLL_SPEED_NARROW = 24;

const mat = document.querySelector('.mat');
const matCanvas = document.querySelector('.mat__surface');
const nameCanvas = document.querySelector('#led-name');
const lineCanvas = document.querySelector('#led-line');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

document.querySelector('#name-text').textContent = titleCase(NAME);
document.querySelector('#line-text').textContent = ONE_LINER.toLowerCase();

mountMat(matCanvas);

let scroller = null;

function layoutSigns() {
  const rect = mat.getBoundingClientRect();
  // Housing padding (both sides) comes out of the available width.
  const housingPad = 2 * parseFloat(getComputedStyle(nameCanvas.parentElement).paddingLeft);
  const avail = Math.min(rect.width * 0.82, 980) - housingPad;
  const maxNameH = rect.height * 0.32;

  // Name sign: one line if the dots stay big enough, otherwise one word per line.
  const pad = 2;
  const oneLinePitch = avail / (textWidth(NAME) + pad * 2);
  let nameText = NAME;
  let pitch = oneLinePitch;
  if (oneLinePitch < 6) {
    nameText = NAME.split(' ').join('\n');
    const widest = Math.max(...nameText.split('\n').map(textWidth));
    pitch = avail / (widest + pad * 2);
  }
  const nameRows = nameText.split('\n').length * 9 + 1;
  pitch = Math.min(pitch, maxNameH / nameRows, 12);

  const name = renderLed(nameCanvas, nameText, { ...LED, pitch, padX: pad });

  // One-liner sign: same width as the name sign, smaller dots.
  const linePitch = Math.min(Math.max(pitch * 0.58, 3.5), 6.5);
  const cols = Math.floor(name.width / linePitch);

  scroller?.stop();
  scroller = null;
  if (reducedMotion.matches) {
    renderLed(lineCanvas, wrapText(ONE_LINER, cols - 4), {
      ...LED,
      pitch: linePitch,
      cols,
      lineGap: 3,
    });
  } else {
    scroller = createLedScroller(lineCanvas, ONE_LINER, {
      ...LED,
      pitch: linePitch,
      cols,
      speed: cols / 6 < 16 ? SCROLL_SPEED_NARROW : SCROLL_SPEED,
    });
  }
}

let queued = false;
function queueLayout() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    layoutSigns();
  });
}

new ResizeObserver(queueLayout).observe(mat);
reducedMotion.addEventListener('change', queueLayout);
document.fonts?.ready.then(queueLayout);

function titleCase(s) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
