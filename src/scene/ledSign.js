// LED sign modelled on an indoor dot-matrix module.
// Housing: polished chrome with bevelled edges, corner screws, vent
// slots on top, a cable gland on the back, panel seams and faint scuffs.
// Face: a ShaderMaterial that draws a black mask plate with a bevelled hole in
// front of every LED, translucent red domes behind it and a smoked acrylic
// cover, all from a 1-pixel-per-LED bitmap, so it stays sharp at any pixel
// ratio. Scrolling moves a uniform.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLYPH_H, textToColumns } from '../font.js';
import { glare } from './glare.js';

/** Shared by every sign. index.js points uLightDir at the key light. */
export const ledUniforms = {
  uLightDir: { value: new THREE.Vector3(-0.4, 0.8, 0.45).normalize() },
  uFade: { value: 1 }, // 1 = fully shown; the scene fades the signs out for the top view
};

const FACE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FACE_FRAG = /* glsl */ `
  uniform sampler2D uBitmap;  // R > 0.5 = lit; height == uGrid.y; row 0 = top
  uniform vec2 uGrid;         // display size in dots (cols, rows)
  uniform float uBitmapCols;  // bitmap width in dots
  uniform float uScroll;      // 1 = marquee: tile the bitmap horizontally
  uniform float uOffset;      // marquee offset in whole columns
  uniform float uPadX;        // blank columns at each end while scrolling
  uniform vec3 uOn;           // lit LED red
  uniform vec3 uOff;          // unlit dome red
  uniform vec3 uMask;         // mask plate
  uniform float uIntensity;   // lit brightness
  uniform float uFade;        // sign opacity (top view fade)
  uniform float uGlow;        // tight halo strength
  uniform float uSeed;        // per-sign random seed
  uniform vec3 uLightDir;     // world direction toward the key light
  uniform vec3 uSunDir;       // world direction toward the pointer sun
  uniform float uSunIntensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  const float HOLE = 0.44;   // mask hole radius (cell = 1)
  const float BEVEL = 0.06;  // bevel band just outside the hole
  const float DOME = 0.35;   // LED dome radius

  float hash(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float lit(vec2 cell) {
    if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uGrid.x || cell.y >= uGrid.y) return 0.0;
    float x = cell.x;
    if (uScroll > 0.5) {
      if (cell.x < uPadX || cell.x >= uGrid.x - uPadX) return 0.0;
      x = mod(cell.x - uPadX + uOffset, uBitmapCols);
    }
    float row = uGrid.y - 1.0 - cell.y;
    return step(0.5, texture2D(uBitmap, vec2((x + 0.5) / uBitmapCols, (row + 0.5) / uGrid.y)).r);
  }

  void main() {
    vec2 p = vUv * uGrid;
    vec2 cell = floor(p);
    vec2 f = p - cell - 0.5;
    float d = length(f);
    float aa = fwidth(d) * 0.75;
    // Fine detail (bevels, highlights) fades out when a dot is only a few pixels wide,
    // so small signs don't sparkle.
    float detail = 1.0 - smoothstep(0.07, 0.2, fwidth(d));

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uLightDir); // signs are axis-aligned, so face space = world space
    float facing = clamp(dot(N, V), 0.0, 1.0);
    float l = lit(cell);

    // --- mask plate with a bevelled hole (procedural bevel normal) ---
    float plate = 0.55 + 0.45 * clamp(L.z, 0.0, 1.0);
    vec3 col = uMask * plate;
    vec2 dir = f / max(d, 1e-4);
    vec3 bevelN = normalize(vec3(-dir * 1.1, 1.0)); // slopes down into the hole
    float bevelLight = clamp(dot(bevelN, L), 0.0, 1.0);
    float ring = smoothstep(HOLE - aa, HOLE + aa, d) * (1.0 - smoothstep(HOLE + BEVEL - aa, HOLE + BEVEL + aa, d));
    vec3 bevelCol = mix(vec3(0.0015), vec3(0.03), bevelLight * bevelLight);
    col = mix(col, bevelCol, ring * detail);

    // --- inside the hole: dark recess, then the LED dome ---
    float inHole = 1.0 - smoothstep(HOLE - aa, HOLE + aa, d);
    float domeMask = 1.0 - smoothstep(DOME - aa, DOME + aa, d);
    float h = sqrt(max(0.0, 1.0 - (d * d) / (DOME * DOME)));
    vec3 domeN = normalize(vec3(f / DOME, h));

    // Unlit: dark translucent red, a touch lighter where the dome is thickest.
    vec3 unlit = uOff * (0.55 + 0.75 * h);
    // Tiny glossy highlight on the dome.
    float spec = pow(clamp(dot(reflect(-L, domeN), V), 0.0, 1.0), 60.0) * detail;

    // Lit: saturated red edge, hotter orange-red core. Never pink or white.
    float var = 1.0 + (hash(cell + uSeed) - 0.5) * 0.1;      // +-5% per LED
    float angleDim = mix(0.6, 1.0, pow(facing, 0.7));        // dimmer at steep angles
    vec3 hot = vec3(1.0, 0.28, 0.05);
    vec3 litCol = mix(uOn, hot, smoothstep(DOME * 0.7, 0.0, d) * 0.6) * uIntensity * var * angleDim;

    vec3 dome = mix(unlit, litCol, l) + vec3(spec) * mix(0.3, 0.08, l);
    vec3 hole = mix(uMask * 0.2, dome, domeMask);
    col = mix(col, hole, inHole);

    // --- glow: tight around each lit dot, plus a faint wash on the mask ---
    float g = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 c = cell + vec2(float(i), float(j));
        float dd = length(p - c - 0.5);
        g += lit(c) * (exp(-dd * dd * 16.0) * 0.6 + exp(-dd * dd * 2.2) * 0.06);
      }
    }
    col += uOn * g * uGlow * angleDim * (1.0 - domeMask * l);

    // --- smoked acrylic cover: faint fresnel and a soft sheen that moves with the view ---
    vec3 R = reflect(-V, N);
    float sheen = smoothstep(0.22, 0.0, abs(vUv.x * 0.3 + vUv.y * 0.9 + R.x * 0.9 + R.y * 0.6 - 0.75));
    float fres = pow(1.0 - facing, 4.0);
    col = col * 0.95 + vec3(0.02, 0.021, 0.023) * (sheen + fres * 2.0) + vec3(0.0015);

    // Pointer sun reflecting off the cover: a glint under the cursor with a soft halo.
    vec3 gL = normalize(uSunDir);
    float gNH = max(dot(N, normalize(gL + V)), 0.0);
    col += vec3(0.92, 0.94, 0.97) * (pow(gNH, 2500.0) * 0.5 + pow(gNH, 200.0) * 0.05 + pow(gNH, 25.0) * 0.015) * uSunIntensity;

    gl_FragColor = vec4(col, uFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** 1-pixel-per-LED texture (RGBA, R = lit). rows[r][c] truthy = lit. */
function bitmapTexture(cols, rows, isLit) {
  const data = new Uint8Array(cols * rows * 4);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = isLit(c, r) ? 255 : 0;
      const i = (r * cols + c) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Bitmap for static text: lines centred in a grid of `cols` (or fitted). */
function staticBitmap(lines, { padX, padY, lineGap, cols }) {
  const lineCols = lines.map(textToColumns);
  const contentW = Math.max(...lineCols.map((c) => c.length));
  const gridCols = cols ?? contentW + padX * 2;
  const gridRows = lines.length * GLYPH_H + (lines.length - 1) * lineGap + padY * 2;
  const tex = bitmapTexture(gridCols, gridRows, (c, r) => {
    const rr = r - padY;
    const li = Math.floor(rr / (GLYPH_H + lineGap));
    const gy = rr - li * (GLYPH_H + lineGap);
    if (rr < 0 || li >= lines.length || gy >= GLYPH_H) return false;
    const colsOfLine = lineCols[li];
    const start = Math.floor((gridCols - colsOfLine.length) / 2);
    const bits = colsOfLine[c - start];
    return bits != null && (bits >> gy) & 1;
  });
  return { tex, gridCols, gridRows, bitmapCols: gridCols };
}

/** Bitmap for a marquee: the text plus a gap, tiled by the shader. */
function scrollBitmap(text, { padY, cols, gap }) {
  const colsOfText = textToColumns(text);
  const stripGap = gap ?? Math.max(18, Math.floor(cols / 3));
  const strip = colsOfText.length + stripGap;
  const gridRows = GLYPH_H + padY * 2;
  const tex = bitmapTexture(strip, gridRows, (c, r) => {
    const gy = r - padY;
    const bits = colsOfText[c];
    return gy >= 0 && gy < GLYPH_H && bits != null && (bits >> gy) & 1;
  });
  return { tex, gridCols: cols, gridRows, bitmapCols: strip };
}

// --- housing material: chrome with a few faint scuffs ---
let scuffTex = null;
function scuffTexture() {
  if (scuffTex) return scuffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(210,210,210)';
  g.fillRect(0, 0, 512, 512);
  // Box UVs stretch along long faces, so keep marks short horizontally.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const light = rnd() < 0.6;
    g.strokeStyle = light ? `rgba(255,255,255,${0.25 + rnd() * 0.3})` : `rgba(120,120,120,${0.2 + rnd() * 0.2})`;
    g.lineWidth = 0.6 + rnd() * 1.2;
    const x = rnd() * 512;
    const y = rnd() * 512;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 30);
    g.stroke();
  }
  scuffTex = new THREE.CanvasTexture(c);
  scuffTex.colorSpace = THREE.SRGBColorSpace;
  scuffTex.anisotropy = 4;
  return scuffTex;
}

/** Polished chrome for the housings. Scuffs live in the roughness so they show as dull marks. */
export function createHousingMaterial(envMap) {
  return new THREE.MeshStandardMaterial({
    color: '#eceef0',
    metalness: 1.0,
    roughness: 0.14,
    roughnessMap: scuffTexture(),
    envMap,
    envMapIntensity: 1.0,
  });
}

/**
 * Build a sign.
 *   text      string; "\n" for lines (static) or one line (scroll)
 *   scroll    true for a right-to-left marquee
 *   pitch     world units per dot
 *   cols      display width in dots (required when scrolling)
 *   colors    { on, off, bg } as THREE.Color (bg = mask plate)
 * Returns { group, width, height, depth, faceZ, update(seconds), dispose() }.
 * The group's origin is the centre of the housing; the face looks down +Z.
 */
export function createLedSign({
  text,
  scroll = false,
  pitch,
  cols = null,
  padX = 2,
  padY = 1,
  lineGap = 2,
  speed = 36,
  border = pitch * 1.4,
  depth = 0.3,
  colors,
  housingMaterial,
}) {
  const bm = scroll
    ? scrollBitmap(text, { padY, cols })
    : staticBitmap(String(text).split('\n'), { padX, padY, lineGap, cols });

  const faceW = bm.gridCols * pitch;
  const faceH = bm.gridRows * pitch;
  const width = faceW + border * 2;
  const height = faceH + border * 2;
  const recess = Math.min(0.045, border * 0.45);
  const radius = Math.min(0.05, border * 0.45);

  const group = new THREE.Group();
  const disposables = [bm.tex];
  const add = (geo, mat, { shadow = true } = {}) => {
    disposables.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const detailMats = {
    black: new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.9 }),
    screw: new THREE.MeshStandardMaterial({ color: '#4a4a4b', roughness: 0.4, metalness: 0.85 }),
    gland: new THREE.MeshStandardMaterial({ color: '#1a1a1b', roughness: 0.55, metalness: 0.1 }),
  };
  disposables.push(...Object.values(detailMats));

  // Housing body, set back by the recess depth.
  add(new RoundedBoxGeometry(width, height, depth - recess, 4, radius), housingMaterial).position.z = -recess / 2;

  // Front bezel: four bars that stand proud of the face, so the face is recessed.
  const front = depth / 2 - recess;
  const bars = [
    [width, border, 0, (faceH + border) / 2],
    [width, border, 0, -(faceH + border) / 2],
    [border, faceH + 0.002, -(faceW + border) / 2, 0],
    [border, faceH + 0.002, (faceW + border) / 2, 0],
  ];
  for (const [w, h, x, y] of bars) {
    const g = new RoundedBoxGeometry(w, h, recess * 2, 2, Math.min(radius, h * 0.4, w * 0.4));
    add(g, housingMaterial).position.set(x, y, front);
  }

  // Panel seams: thin dark lines around the sides where front and back panels meet.
  const seamT = 0.0025;
  const seam = (z) => {
    const inW = width - radius * 2;
    const inH = height - radius * 2;
    for (const [w, h, x, y] of [
      [inW, seamT, 0, height / 2],
      [inW, seamT, 0, -height / 2],
      [seamT, inH, -width / 2, 0],
      [seamT, inH, width / 2, 0],
    ]) {
      add(new THREE.BoxGeometry(w, h, 0.004), detailMats.black, { shadow: false }).position.set(x, y, z);
    }
  };
  seam(front - recess * 0.5);
  seam(-depth / 2 + Math.min(0.05, depth * 0.2));

  // Corner screws on the bezel, each with a slot.
  const screwR = Math.min(0.018, border * 0.2);
  const screwGeo = new THREE.CylinderGeometry(screwR, screwR * 1.05, 0.008, 20);
  screwGeo.rotateX(Math.PI / 2);
  const slotGeo = new THREE.BoxGeometry(screwR * 1.4, screwR * 0.28, 0.003);
  disposables.push(screwGeo, slotGeo);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const x = sx * (width / 2 - border / 2);
      const y = sy * (height / 2 - border / 2);
      const z = front + recess + 0.003;
      const screw = new THREE.Mesh(screwGeo, detailMats.screw);
      screw.position.set(x, y, z);
      const slot = new THREE.Mesh(slotGeo, detailMats.black);
      slot.position.set(x, y, z + 0.004);
      slot.rotation.z = sx * sy * 0.6;
      group.add(screw, slot);
    }
  }

  // Vent slots across the top.
  const slotW = 0.045;
  const slotStep = 0.09;
  const ventSpan = width * 0.7;
  const nSlots = Math.max(4, Math.floor(ventSpan / slotStep));
  const ventGeo = new RoundedBoxGeometry(slotW, 0.004, depth * 0.42, 1, 0.0015);
  disposables.push(ventGeo);
  const vents = new THREE.InstancedMesh(ventGeo, detailMats.black, nSlots);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < nSlots; i++) {
    m4.makeTranslation(-((nSlots - 1) * slotStep) / 2 + i * slotStep, height / 2 + 0.001, -recess / 2);
    vents.setMatrixAt(i, m4);
  }
  group.add(vents);

  // Cable gland on the back: hex nut plus a domed cap.
  const nutGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 6);
  nutGeo.rotateX(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.03, 0.04, 0.045, 20);
  capGeo.rotateX(Math.PI / 2);
  const gx = width * 0.36;
  const back = -depth / 2;
  add(nutGeo, detailMats.gland).position.set(gx, 0, back - 0.015);
  add(capGeo, detailMats.gland).position.set(gx, 0, back - 0.05);

  // LED face.
  const faceMat = new THREE.ShaderMaterial({
    vertexShader: FACE_VERT,
    fragmentShader: FACE_FRAG,
    uniforms: {
      uBitmap: { value: bm.tex },
      uGrid: { value: new THREE.Vector2(bm.gridCols, bm.gridRows) },
      uBitmapCols: { value: bm.bitmapCols },
      uScroll: { value: scroll ? 1 : 0 },
      uOffset: { value: 0 },
      uPadX: { value: padX },
      uOn: { value: colors.on.clone() },
      uOff: { value: colors.off.clone() },
      uMask: { value: colors.bg.clone() },
      uIntensity: { value: 1.5 },
      uGlow: { value: 0.5 },
      uSeed: { value: Math.random() * 100 },
      uLightDir: ledUniforms.uLightDir,
      uFade: ledUniforms.uFade,
      uSunDir: { value: glare.dirWorld },
      uSunIntensity: glare.intensity,
    },
  });
  disposables.push(faceMat);
  const face = add(new THREE.PlaneGeometry(faceW, faceH), faceMat, { shadow: false });
  face.position.z = front + 0.001;

  // Marquee: whole-column steps, wrapping on the strip length, so the loop never jumps.
  let last = -1;
  const update = (seconds) => {
    if (!scroll) return;
    const offset = Math.floor(seconds * speed) % bm.bitmapCols;
    if (offset !== last) faceMat.uniforms.uOffset.value = last = offset;
  };

  return {
    group,
    width,
    height,
    depth,
    faceZ: front,
    update,
    dispose() {
      group.removeFromParent();
      vents.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
