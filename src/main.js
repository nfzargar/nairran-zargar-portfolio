import './styles.css';
import { createScene } from './scene/index.js';
import { createExperience } from './experience.js';

// TODO(nairran): decide on the full name "NAIRRAN FAROOQ ZARGAR".
// On narrow screens the name sign splits onto two lines.
const NAME = 'NAIRRAN ZARGAR';
// One-liner on the small sign (shown in capitals there), the screen-reader text
// and the static reduced-motion sign all use this.
const ONE_LINER = 'Current obsession: a real art building, in the browser.';

document.querySelector('#name-text').textContent = titleCase(NAME);
document.querySelector('#line-text').textContent = ONE_LINER;

let scene = null;
let experience = null;
try {
  scene = createScene(document.querySelector('#stage'), { name: NAME, oneLiner: ONE_LINER });
  createExperience(scene).then((e) => (experience = e));
} catch (err) {
  // No WebGL: show the name and one-liner as plain text instead.
  console.error(err);
  document.documentElement.classList.add('no-webgl');
}

/** Move to 'front' or 'top' (with the stickers and signs in step). */
export function setView(view, options) {
  if (experience) return experience.setView(view, options);
  return scene ? scene.setView(view, options) : Promise.resolve();
}

// Skip link: straight to the top-down view, no animation.
document.querySelector('.skip-link').addEventListener('click', (e) => {
  e.preventDefault();
  setView('top', { animate: false });
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    experience?.dispose();
    scene?.dispose();
  });
}

function titleCase(s) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
