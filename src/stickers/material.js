// Sticker material: a subdivided plane (local XY, +Z = away from the mat) that
// can peel. Everything past a straight axis line is wrapped around a cylinder
// of radius uRadius lying on the sticker (page curl), and past uMaxAngle of
// bend it carries on straight along the tangent: the peeled flap rising off
// the mat, as when a sticker is pulled up by its corner. The axis sits at distance uAxis along uDir; moving uAxis
// down peels more of the sticker.
//
// Layers: the printed top (mode 0) and a couple of paper-edge layers below it
// (mode 1), offset along the bent normal, give the sticker a little thickness
// that follows the curl.

import * as THREE from 'three';

const vertexShader = /* glsl */ `
  uniform float uAxis;
  uniform vec2 uDir;
  uniform float uRadius;
  uniform float uOffset;   // layer offset along the normal (negative = below the print)
  uniform float uMaxAngle; // bend (radians) after which the flap goes straight
  varying vec2 vUv;
  varying vec3 vNormalW;

  const float PI = 3.141592653589793;

  void main() {
    vUv = uv;
    vec2 p = position.xy;
    float d = dot(p, uDir);
    vec2 along = p - d * uDir;           // position along the axis line
    float s = d - uAxis;                 // arc length past the axis
    vec3 pos = vec3(p, 0.0);
    vec3 n = vec3(0.0, 0.0, 1.0);
    if (s > 0.0) {
      float r = uRadius;
      float th = min(s / r, uMaxAngle);
      float dd = uAxis + r * sin(th);
      pos = vec3(along + dd * uDir, r * (1.0 - cos(th)));
      n = vec3(-sin(th) * uDir, cos(th));
      float rest = s - th * r;           // past the bend: straight along the tangent
      pos += rest * vec3(cos(th) * uDir, sin(th));
    }
    pos += n * uOffset;
    vNormalW = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform float uMode;        // 0 printed top, 1 paper edge
  uniform vec3 uEdgeColor;
  uniform vec3 uBackColor;
  uniform vec3 uLightDir;     // world, toward the key light
  uniform float uOpacity;
  uniform float uExposure;
  varying vec2 vUv;
  varying vec3 vNormalW;

  void main() {
    vec4 tex = texture2D(map, vUv);
    if (tex.a < 0.03) discard;
    vec3 N = normalize(vNormalW);
    if (!gl_FrontFacing) N = -N;
    vec3 base = uMode > 0.5 ? uEdgeColor : (gl_FrontFacing ? tex.rgb : uBackColor);
    // Lit so a sticker lying flat comes out at its own colour (shade 1).
    float flatNdl = max(uLightDir.y, 0.2);
    float shade = 0.62 + 0.38 * max(dot(N, uLightDir), 0.0) / flatNdl;
    if (uMode > 0.5) shade *= 0.82;
    vec3 col = base * shade * uExposure;
    // Cap brightness just under the LED signs' bloom threshold, so no fill colour glows.
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col *= min(1.0, 0.53 / max(lum, 1e-4)); // bloom threshold is 0.55
    gl_FragColor = vec4(col, tex.a * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Shared uniforms for every layer of one sticker (they all bend together). */
export function createCurlUniforms({ dir, radius }) {
  return {
    uAxis: { value: 1e3 }, // far past the sticker: flat
    uDir: { value: dir.clone() },
    uRadius: { value: radius },
    uMaxAngle: { value: 2.45 },
    uOpacity: { value: 1 },
  };
}

export function createStickerMaterial({ map, curl, mode, offset, edgeColor, backColor, lightDir }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...curl,
      map: { value: map },
      uMode: { value: mode },
      uOffset: { value: offset },
      uEdgeColor: { value: new THREE.Color(edgeColor) },
      uBackColor: { value: new THREE.Color(backColor) },
      uLightDir: { value: lightDir },
      uExposure: { value: 0.95 },
    },
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
  });
}
