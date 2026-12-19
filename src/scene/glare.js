// Pointer sun: the mouse acts as a distant light (like the sun) for the chrome
// parts and the LED cover only. The mat is not lit by it, so it never washes out.
//
// The sun direction is the view ray under the cursor mirrored off the signs'
// front plane, so on the front faces the glint sits right under the cursor and
// slides across the chrome as the mouse moves. index.js updates it each frame.

import * as THREE from 'three';

export const glare = {
  dirWorld: new THREE.Vector3(0, 0.3, 1).normalize(), // toward the sun
  dirView: new THREE.Vector3(0, 0, 1),
  // Sun brightness, 0..1. index.js keeps it at 0 until the pointer first moves,
  // so there is no glint before the visitor has placed the sun.
  intensity: { value: 0 },
};

const sharedDir = { value: glare.dirView };
const FRONT = new THREE.Vector3(0, 0, 1);

/** Aim the sun from a camera ray (the ray under the cursor). */
export function setSunFromRay(rayDirection, camera) {
  glare.dirWorld.copy(rayDirection).reflect(FRONT).normalize();
  glare.dirView.copy(glare.dirWorld).transformDirection(camera.matrixWorldInverse);
}

/**
 * Add a sun glint to a MeshStandardMaterial.
 *   power     tightness of the glint (higher = smaller, sharper)
 *   strength  brightness of the glint
 */
export function addGlare(material, { power = 300, strength = 1.6 } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sharedDir;
    shader.uniforms.uGlarePower = { value: power };
    shader.uniforms.uGlareStrength = { value: strength };
    shader.uniforms.uSunIntensity = glare.intensity;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uSunDir;\nuniform float uGlarePower;\nuniform float uGlareStrength;\nuniform float uSunIntensity;'
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        {
          vec3 gL = normalize(uSunDir);
          vec3 gV = normalize(vViewPosition);
          float gNH = max(dot(normal, normalize(gL + gV)), 0.0);
          float gNL = max(dot(normal, gL), 0.0);
          // Sharp glint plus a broad soft sheen around it.
          float g = (pow(gNH, uGlarePower) + 0.08 * pow(gNH, uGlarePower * 0.05)) * gNL;
          outgoingLight += diffuseColor.rgb * g * uGlareStrength * uSunIntensity;
        }
        #include <opaque_fragment>`
      );
  };
  material.needsUpdate = true;
  return material;
}
