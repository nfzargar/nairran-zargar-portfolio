// Reflection environment for the chrome parts: a neutral grey dome, lighter
// above and darker below, so the chrome stays untinted. No light panels:
// the only bright highlight on the chrome is the mouse sun (glare.js).
// Baked once with PMREM.

import * as THREE from 'three';

export function createStudioEnvironment(renderer, { sky, ground }) {
  const env = new THREE.Scene();
  const disposables = [];

  const domeGeo = new THREE.SphereGeometry(50, 48, 24);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uSky: { value: sky.clone() },
      uGround: { value: ground.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSky;
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = mix(uGround, uSky, smoothstep(-0.15, 0.35, y));
        col *= 0.8 + 0.4 * smoothstep(0.2, 1.0, y); // a little brighter overhead
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  disposables.push(domeGeo, domeMat);
  env.add(new THREE.Mesh(domeGeo, domeMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  disposables.forEach((d) => d.dispose());
  return texture;
}
