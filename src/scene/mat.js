// Desk and cutting mat.
//
// Desk: a huge matte warm-paper plane with faint noise; the scene fog fades it
// into a dusty sage background toward the horizon.
//
// Mat: a finite 32 x 16 inch self-healing vinyl slab (thin, small rounded
// corners, a slightly darker side edge) in a mid blueprint blue. Fully matte:
// roughness 0.95, no metalness, no specular. Markings are printed into the
// albedo, so they never glow. The mat is modelled in centimetres and scaled to
// world units by setLayout(), so the grid and rulers always match its size.
//
// Markings: a large grid, a soft-white dot every DOT_SPACING_CM joined by thin
// lines, a fainter fine grid under it (FINE_DIVISIONS per large cell), and
// ruler ticks only in narrow border bands: cm along the top (far) edge, inches
// down the left. Dots and lines fade out with distance (fwidth).

import * as THREE from 'three';

const MAT_LONG_CM = 81.28; // 32 in
const MAT_SHORT_CM = 40.64; // 16 in
// Mat width as a fraction of the layout width (1 = edge to edge of the fitted
// area). Narrower shows a strip of desk left and right; the mat stays centred,
// its depth, grid size and top edge don't change.
const MAT_WIDTH = 0.92;
const THICK_CM = 0.3;
const BEVEL_CM = 0.08;
const TOP_CM = THICK_CM + BEVEL_CM; // height of the top surface
const CORNER_CM = 1.0;
const BAND_CM = 2.6; // ruler band along the top and left edges
const EDGE_CM = 1.0; // plain border along the right and bottom edges
// Grid: distance between dots (cm, measured from the ruler's 0) and dot size.
// Thin lines run dot to dot, so the line spacing is the dot spacing.
const DOT_SPACING_CM = 5;
const DOT_RADIUS_CM = 0.13;
const DOT_OPACITY = 0.5;
const LINE_OPACITY = 0.24; // grid lines, soft white
const LINE_WIDTH_CM = 0.05; // printed width; on screen it stays 0.6-1 px and under the dot width
// Fine grid under the large one: each large cell splits into FINE_DIVISIONS x FINE_DIVISIONS.
// Set FINE_OPACITY to 0 to switch it off.
const FINE_DIVISIONS = 5;
const FINE_OPACITY = 0.12;
const FINE_WIDTH_CM = 0.025; // printed width; on screen it stays 0.5-0.75 px

// ---------------------------------------------------------------- desk ----

const DESK_GLSL = /* glsl */ `
  varying vec3 vDeskPos;
  float deskHash(vec2 p) {
    p = fract(p * vec2(233.34, 851.73));
    p += dot(p, p + 23.45);
    return fract(p.x * p.y);
  }
  float deskNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(deskHash(i), deskHash(i + vec2(1, 0)), u.x),
               mix(deskHash(i + vec2(0, 1)), deskHash(i + vec2(1, 1)), u.x), u.y);
  }
  vec3 deskSurface(vec3 base) {
    vec2 p = vDeskPos.xz;
    float fw = length(fwidth(p));
    float grain = (deskHash(floor(p * 160.0)) - 0.5) * (1.0 - smoothstep(0.004, 0.03, fw));
    float fibre = deskNoise(p * 3.0) - 0.5;
    return base * (1.0 + grain * 0.05 + fibre * 0.035);
  }
`;

function createDesk(color) {
  const geometry = new THREE.PlaneGeometry(400, 400);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    roughness: 1,
    metalness: 0,
    specularIntensity: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDeskPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeskPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DESK_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = deskSurface(diffuseColor.rgb);');
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

// ----------------------------------------------------------------- mat ----

const MAT_GLSL = /* glsl */ `
  varying vec3 vMatLocal;   // mat centimetres: x right, z toward the viewer
  uniform vec2 uMatSize;    // (width, depth) in cm
  uniform vec3 uLineColor;

  float matHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Dot grid: one soft-white dot every DOT_SPACING_CM. Antialiased with fwidth;
  // dots never shrink below ~0.6 px and fade out once they're under ~15 px
  // apart (scaled with the spacing), so the distance doesn't shimmer.
  float matDots(vec2 g) {
    float spacing = ${DOT_SPACING_CM.toFixed(3)};
    vec2 dq = g - floor(g / spacing + 0.5) * spacing;   // offset from the nearest dot, cm
    vec2 fw = max(fwidth(g), vec2(1e-6));               // cm per pixel
    float px = max(fw.x, fw.y);
    float r = max(${DOT_RADIUS_CM.toFixed(3)}, 0.6 * px);  // printed radius, cm
    float e = length(dq);
    float a = clamp((r - e) / max(fwidth(e), 1e-6) + 0.5, 0.0, 1.0);
    float fade = 1.0 - smoothstep(0.04, 0.11, px / spacing);
    return a * fade;
  }

  // Thin lines through the dots, every DOT_SPACING_CM. Antialiased in screen pixels,
  // kept between 0.6 and 1 px wide (and never wider than a dot), and faded with
  // fwidth as the cells get small, so the distance doesn't shimmer.
  float matGridLines(vec2 g) {
    float spacing = ${DOT_SPACING_CM.toFixed(3)};
    vec2 fw = max(fwidth(g), vec2(1e-6));               // cm per pixel, per axis
    vec2 dPx = abs(g - floor(g / spacing + 0.5) * spacing) / fw;
    vec2 dotPx = vec2(${(DOT_RADIUS_CM * 2).toFixed(3)}) / fw;
    vec2 wPx = min(clamp(vec2(${LINE_WIDTH_CM.toFixed(3)}) / fw, vec2(0.6), vec2(1.0)), dotPx * 0.6);
    vec2 l = clamp(wPx * 0.5 + 0.5 - dPx, 0.0, 1.0);
    l *= 1.0 - smoothstep(vec2(0.04), vec2(0.11), fw / spacing);
    return max(l.x, l.y);
  }

  // Fine grid: FINE_DIVISIONS lines per large cell, thinner than the large lines.
  // Fades out once its cells drop under ~12 px (fwidth), so there's no shimmer or moiré.
  float matFineLines(vec2 g) {
    float spacing = ${(DOT_SPACING_CM / FINE_DIVISIONS).toFixed(4)};
    vec2 fw = max(fwidth(g), vec2(1e-6));
    vec2 dPx = abs(g - floor(g / spacing + 0.5) * spacing) / fw;
    vec2 wPx = clamp(vec2(${FINE_WIDTH_CM.toFixed(3)}) / fw, vec2(0.5), vec2(0.75));
    vec2 l = clamp(wPx * 0.5 + 0.5 - dPx, 0.0, 1.0);
    l *= 1.0 - smoothstep(vec2(0.08), vec2(0.2), fw / spacing);
    return max(l.x, l.y);
  }

  vec3 matSurface(vec3 base) {
    // uv: cm from the left edge and from the far (top) edge.
    vec2 uv = vec2(vMatLocal.x + uMatSize.x * 0.5, vMatLocal.z + uMatSize.y * 0.5);
    vec2 g = uv - vec2(${BAND_CM.toFixed(2)});                // grid starts inside the ruler bands
    vec2 gSize = uMatSize - vec2(${(BAND_CM + EDGE_CM).toFixed(2)});
    float inGrid = step(-0.2, g.x) * step(-0.2, g.y) * step(g.x, gSize.x + 0.2) * step(g.y, gSize.y + 0.2);

    float ink = max(matDots(g) * ${DOT_OPACITY.toFixed(3)}, matGridLines(g) * ${LINE_OPACITY.toFixed(3)});
    // Fine grid, also faded out completely toward the far edge of the mat.
    float farFade = smoothstep(0.0, 0.45, uv.y / uMatSize.y);
    ink = max(ink, matFineLines(g) * ${FINE_OPACITY.toFixed(3)} * farFade);
    ink *= inGrid;
    vec3 col = mix(base, uLineColor, ink);

    // Fine vinyl grain.
    float fw = length(fwidth(uv));
    col *= 1.0 + (matHash(floor(uv * 40.0)) - 0.5) * 0.05 * (1.0 - smoothstep(0.02, 0.12, fw));

    // Slight darkening right at the edges.
    float edge = min(min(uv.x, uMatSize.x - uv.x), min(uv.y, uMatSize.y - uv.y));
    col *= 1.0 - 0.12 * (1.0 - smoothstep(0.0, 1.6, edge));
    return col;
  }
`;

/** Rounded-rectangle outline in cm, centred on the origin (shape +y = far). */
function roundedRect(w, d, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/**
 * Ruler band texture. 'cm' runs along the top edge (ticks rise from the band's
 * inner edge, numbers every 5 cm); 'in' runs down the left edge (numbers every inch).
 * Ticks start where the grid starts, so 0 lines up with the first grid line.
 */
function rulerTexture(kind, lengthCm, maxAnisotropy) {
  const pxPerCm = 48;
  const bandPx = Math.round(BAND_CM * pxPerCm);
  const runPx = Math.round(lengthCm * pxPerCm);
  const c = document.createElement('canvas');
  c.width = kind === 'cm' ? runPx : bandPx;
  c.height = kind === 'cm' ? bandPx : runPx;
  const g = c.getContext('2d');
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineWidth = 2;
  g.font = `${Math.round(pxPerCm * 0.55)}px ui-monospace, Menlo, Consolas, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const start = BAND_CM * pxPerCm;
  const usable = lengthCm - BAND_CM - EDGE_CM;
  const tick = (t, len) => {
    g.beginPath();
    if (kind === 'cm') {
      g.moveTo(t, bandPx);
      g.lineTo(t, bandPx - len);
    } else {
      g.moveTo(bandPx, t);
      g.lineTo(bandPx - len, t);
    }
    g.stroke();
  };

  if (kind === 'cm') {
    const n = Math.floor(usable * 2 + 1e-6);
    for (let i = 0; i <= n; i++) {
      const cm = i / 2;
      const t = start + cm * pxPerCm;
      tick(t, i % 2 ? bandPx * 0.14 : cm % 5 === 0 ? bandPx * 0.42 : bandPx * 0.26);
      if (cm > 0 && cm % 5 === 0) g.fillText(String(cm), t, bandPx * 0.3);
    }
  } else {
    const inPx = 2.54 * pxPerCm;
    const n = Math.floor((usable / 2.54) * 8 + 1e-6);
    for (let i = 0; i <= n; i++) {
      const t = start + (i / 8) * inPx;
      const len = i % 8 === 0 ? 0.42 : i % 4 === 0 ? 0.3 : i % 2 === 0 ? 0.2 : 0.12;
      tick(t, bandPx * len);
      if (i > 0 && i % 8 === 0) g.fillText(String(i / 8), bandPx * 0.3, t);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Soft contact shadow for a w x d cm mat. Returns the texture and the plane size
 * (cm) it must be drawn at. Uses shadowBlur (not ctx.filter) so Safari matches.
 */
function contactShadow(w, d) {
  const pad = 5; // cm of blur room around the mat
  const pxPerCm = 6;
  const c = document.createElement('canvas');
  c.width = Math.round((w + pad * 2) * pxPerCm);
  c.height = Math.round((d + pad * 2) * pxPerCm);
  const g = c.getContext('2d');
  const off = c.width + 100; // draw the shape off-canvas; only its shadow lands
  g.shadowColor = '#000';
  g.shadowBlur = 2.2 * pxPerCm;
  g.shadowOffsetX = off;
  g.fillStyle = '#000';
  g.beginPath();
  g.roundRect(pad * pxPerCm - off, pad * pxPerCm, w * pxPerCm, d * pxPerCm, CORNER_CM * pxPerCm);
  g.fill();
  return { texture: new THREE.CanvasTexture(c), width: w + pad * 2, depth: d + pad * 2 };
}

export function createDeskAndMat({ deskColor, matColor, edgeColor, lineColor = '#eef2f7', maxAnisotropy = 1 }) {
  const root = new THREE.Group();
  const desk = createDesk(deskColor);
  root.add(desk.mesh);

  const matGroup = new THREE.Group(); // centimetres; scaled to world units by setLayout
  root.add(matGroup);

  const matSize = new THREE.Vector2(MAT_LONG_CM, MAT_SHORT_CM);
  const flat = { roughness: 0.95, metalness: 0, specularIntensity: 0 };
  const topMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(matColor), ...flat });
  topMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMatSize = { value: matSize };
    shader.uniforms.uLineColor = { value: new THREE.Color(lineColor) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMatLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMatLocal = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${MAT_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = matSurface(diffuseColor.rgb);');
  };
  const sideMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(edgeColor), ...flat });

  let built = null; // { meshes, disposables }, rebuilt when the orientation changes
  let orientation = '';

  function clear() {
    if (!built) return;
    built.meshes.forEach((m) => matGroup.remove(m));
    built.disposables.forEach((d) => d.dispose());
    built = null;
  }

  function build(longAxis) {
    clear();
    const w = (longAxis === 'x' ? MAT_LONG_CM : MAT_SHORT_CM) * MAT_WIDTH;
    const d = longAxis === 'x' ? MAT_SHORT_CM : MAT_LONG_CM;
    matSize.set(w, d);
    const meshes = [];
    const disposables = [];

    // Slab: rounded rectangle extruded upward, small bevel on the edges.
    const slabGeo = new THREE.ExtrudeGeometry(roundedRect(w, d, CORNER_CM), {
      depth: THICK_CM - BEVEL_CM,
      bevelEnabled: true,
      bevelThickness: BEVEL_CM,
      bevelSize: BEVEL_CM,
      bevelOffset: -BEVEL_CM,
      bevelSegments: 2,
      curveSegments: 6,
    });
    slabGeo.rotateX(-Math.PI / 2); // shape +y -> far (-z), extrusion -> up
    slabGeo.translate(0, BEVEL_CM, 0);
    const slab = new THREE.Mesh(slabGeo, [topMat, sideMat]);
    slab.receiveShadow = true;
    meshes.push(slab);
    disposables.push(slabGeo);

    // Ruler bands, printed on the top surface.
    const rulerMaterial = (tex) =>
      new THREE.MeshPhysicalMaterial({
        map: tex,
        color: lineColor,
        transparent: true,
        opacity: 0.55,
        roughness: 1,
        metalness: 0,
        specularIntensity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    const band = (kind, pw, pd, x, z) => {
      const tex = rulerTexture(kind, kind === 'cm' ? w : d, maxAnisotropy);
      const mat = rulerMaterial(tex);
      const geo = new THREE.PlaneGeometry(pw, pd);
      geo.rotateX(-Math.PI / 2); // canvas top -> far side
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, TOP_CM + 0.005, z);
      m.receiveShadow = true;
      meshes.push(m);
      disposables.push(tex, mat, geo);
    };
    band('cm', w, BAND_CM, 0, -d / 2 + BAND_CM / 2);
    band('in', BAND_CM, d, -w / 2 + BAND_CM / 2, 0);

    // Soft contact shadow on the desk, nudged away from the key light (upper left).
    const sh = contactShadow(w, d);
    const shMat = new THREE.MeshBasicMaterial({
      map: sh.texture,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const shGeo = new THREE.PlaneGeometry(sh.width, sh.depth);
    shGeo.rotateX(-Math.PI / 2);
    const contact = new THREE.Mesh(shGeo, shMat);
    contact.position.set(0.4, 0.01, 0.5);
    meshes.push(contact);
    disposables.push(sh.texture, shMat, shGeo);

    meshes.forEach((m) => matGroup.add(m));
    built = { meshes, disposables };
  }

  let scale = 1;
  return {
    mesh: root,
    /** Height of the mat's top surface in world units (the rig stands on it). */
    get topY() {
      return TOP_CM * scale;
    },
    /** The mat's footprint in world units: centre (x, z), width (x) and depth (z). */
    get rect() {
      return { x: 0, z: matGroup.position.z, width: matSize.x * scale, depth: matSize.y * scale };
    },
    /** Width / depth of the mat for a given orientation, as a ratio. */
    ratio: MAT_SHORT_CM / MAT_LONG_CM,
    /**
     * Size and place the mat.
     *   width     world width of the mat (x)
     *   longAxis  'x' = landscape (32 x 16), 'z' = portrait (16 x 32)
     *   centerZ   world z of the mat's centre
     */
    setLayout({ width, longAxis, centerZ }) {
      if (longAxis !== orientation) {
        orientation = longAxis;
        build(longAxis);
      }
      scale = width / (matSize.x / MAT_WIDTH); // world units per cm (unchanged by MAT_WIDTH)
      matGroup.scale.setScalar(scale);
      matGroup.position.set(0, 0, centerZ);
    },
    dispose() {
      root.removeFromParent();
      clear();
      desk.dispose();
      topMat.dispose();
      sideMat.dispose();
    },
  };
}
