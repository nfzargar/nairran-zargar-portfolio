// WebGL renderer: ACES tone mapping, sRGB output, soft shadows, pixel ratio
// capped at 2. Optional subtle bloom (UnrealBloomPass) for the LED dots.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function createRenderer(container, { bloom = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // softened via light.shadow.radius
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  let composer = null;
  let bloomPass = null;

  function setScene(scene, camera) {
    if (!bloom) return;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    // Very light and tight: only the hot cores of lit dots pass the threshold.
    bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.12, 0.12, 0.55);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  function setSize(w, h) {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
    }
  }

  function render(scene, camera) {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function dispose() {
    composer?.renderTarget1.dispose();
    composer?.renderTarget2.dispose();
    bloomPass?.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  return { renderer, setScene, setSize, render, dispose };
}
