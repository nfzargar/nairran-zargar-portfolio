// Screen-space WebGL overlay drawn on top of the scene (after the bloom/output
// pass): a dim over the mat while a sheet is open, and the paper ball a sheet
// crumples into when it closes.
//
// Units are CSS pixels, origin at the top-left of the canvas, y down (the camera
// flips it), so HTML rects map straight across.
//
// The crumple: the sheet becomes a subdivided plane textured to look like it.
// The vertex shader moves each vertex from the flat sheet toward a point on a
// noisy sphere (polar mapping: the middle of the sheet faces the viewer, the
// edges and corners wrap round the back), with creases that peak mid-way. The
// fragment shader flat-shades every facet from screen-space derivatives, so
// the folds read as sharp paper creases.

import * as THREE from 'three';

const crumpleVert = /* glsl */ `
  uniform float uK;        // 0 flat sheet, 1 ball
  uniform vec2 uSize;      // sheet size, px
  uniform float uRadius;   // ball radius, px
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vView;

  const float PI = 3.141592653589793;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
                   mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
                   mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // Ridged noise: sharp folds rather than soft bumps.
  float ridged(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += a * (1.0 - abs(noise(p) * 2.0 - 1.0));
      p *= 2.13;
      a *= 0.5;
    }
    return s;
  }

  void main() {
    vUv = uv;
    vec3 flatP = vec3(position.xy, 0.0);
    float k = uK;

    // Polar mapping onto the ball.
    float rr = length(position.xy / (0.5 * uSize)) / 1.41421356;   // 0 centre, 1 corners
    float phi = atan(position.y * uSize.x, position.x * uSize.y);
    float th = min(rr * PI * 1.06, PI);
    vec3 dir = vec3(sin(th) * cos(phi), sin(th) * sin(phi), cos(th));
    float lump = ridged(dir * 2.2 + uSeed);
    vec3 ball = dir * uRadius * (0.72 + 0.55 * lump);

    // Creases on the way: strongest half-way through, along random folds.
    float c = ridged(vec3(position.xy / uSize * 3.0, uSeed * 1.7));
    vec3 creaseDir = normalize(vec3(noise(vec3(position.xy * 0.004, uSeed)) - 0.5,
                                    noise(vec3(position.xy * 0.004, uSeed + 9.0)) - 0.5, 0.9));
    float shrink = mix(1.0, 0.55, k);
    float ck = min(k * 1.3, 1.0);
    vec3 crease = creaseDir * (c - 0.45) * min(uSize.x, uSize.y) * 0.22 * sin(PI * ck) * smoothstep(0.0, 0.35, k);

    // The sheet pulls in toward its middle as it balls up.
    float kk = smoothstep(0.0, 1.0, k);
    vec3 p = mix(flatP * shrink, ball, kk) + crease * (1.0 - kk * 0.6);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vView = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const crumpleFrag = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 uBack;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vView;

  void main() {
    // Flat facets: the normal of each triangle, from screen-space derivatives.
    vec3 N = normalize(cross(dFdx(vView), dFdy(vView)));
    if (N.z < 0.0) N = -N;
    vec3 L = normalize(vec3(-0.45, -0.55, 0.7)); // upper left (view y runs down the screen here)
    float diff = max(dot(N, L), 0.0);
    // The y-down camera mirrors the winding (three.js already undoes the mesh's
    // own y flip), so the side facing the viewer reports as the back face.
    vec3 base = gl_FrontFacing ? uBack : texture2D(map, vUv).rgb;
    // Lit so the flat sheet (N facing the viewer) comes out at its own colour,
    // matching the HTML it replaces; facets turned away get darker.
    float flatDiff = L.z;
    vec3 col = base * min(1.08, 0.5 + 0.5 * diff / flatDiff);
    gl_FragColor = vec4(col, uOpacity);
    #include <colorspace_fragment>
  }
`;

export function createOverlay(api) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 0, 1, -4000, 4000);

  // Dim over the whole scene.
  const dimMat = new THREE.MeshBasicMaterial({
    color: '#0a1428',
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide, // the y-down camera mirrors winding
  });
  const dim = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dimMat);
  dim.renderOrder = 0;
  scene.add(dim);

  let ball = null;

  function size() {
    const w = api.container.clientWidth;
    const h = api.container.clientHeight;
    // px, y down: top = 0, bottom = h.
    camera.left = 0;
    camera.right = w;
    camera.top = 0;
    camera.bottom = h;
    camera.updateProjectionMatrix();
    dim.position.set(w / 2, h / 2, -3000);
    dim.scale.set(w, h, 1);
  }
  size();
  const offLayout = api.onLayout(size);

  /** The paper: the sheet's texture on a subdivided plane at the sheet's screen rect. */
  function makeBall(canvas, rect) {
    clearBall();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = api.maxAnisotropy;
    const w = rect.width;
    const h = rect.height;
    const seg = 64;
    const geo = new THREE.PlaneGeometry(w, h, seg, Math.round((seg * h) / w));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: tex },
        uK: { value: 0 },
        uSize: { value: new THREE.Vector2(w, h) },
        uRadius: { value: Math.sqrt(w * h) * 0.2 },
        uSeed: { value: Math.random() * 10 },
        uBack: { value: new THREE.Color('#ece6da') },
        uOpacity: { value: 1 },
      },
      vertexShader: crumpleVert,
      fragmentShader: crumpleFrag,
      side: THREE.DoubleSide,
      transparent: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    // Camera y runs down, so mirror the mesh's y to keep the sheet upright.
    mesh.scale.set(1, -1, 1);
    const cx = rect.left + w / 2;
    const cy = rect.top + h / 2;
    mesh.position.set(cx, cy, 0);
    scene.add(mesh);
    ball = { mesh, geo, mat, tex, shadow: null };
    return { mesh, mat, cx, cy };
  }
  function clearBall() {
    if (!ball) return;
    scene.remove(ball.mesh);
    ball.geo.dispose();
    ball.mat.dispose();
    ball.tex.dispose();
    if (ball.shadow) {
      scene.remove(ball.shadow);
      ball.shadow.traverse((o) => {
        o.geometry.dispose();
        o.material.map.dispose();
        o.material.dispose();
      });
    }
    ball = null;
  }

  const offRender = api.onAfterRender((renderer) => {
    if (dimMat.opacity <= 0.001 && !ball) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.autoClear = auto;
  });

  return {
    /** Dim amount, 0..1. */
    setDim(v) {
      dimMat.opacity = 0.5 * v;
    },
    /**
     * Start a paper ball from a sheet: texture canvas and its screen rect (px).
     * Returns { set(k, toss) } to drive it: k 0..1 crumples, toss 0..1 throws it off.
     */
    crumple(canvas, rect) {
      const { mesh, mat, cx, cy } = makeBall(canvas, rect);

      const vw = api.container.clientWidth;
      const vh = api.container.clientHeight;
      const r = mat.uniforms.uRadius.value;
      const endX = vw + r * 2.5; // off the right edge...
      const endY = vh * 0.85; // ...low down, after a little arc
      const spin = (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random());
      return {
        set(k, toss) {
          mat.uniforms.uK.value = k;
          mesh.rotation.set(0.6 * k + 1.5 * toss, -0.4 * k, 0.5 * k + spin * toss);
          // Throw: across to the right edge, up a little and then down.
          const x = cx + (endX - cx) * toss;
          const y = cy + (endY - cy) * toss * toss - vh * 0.18 * Math.sin(Math.PI * toss);
          mesh.position.set(x, y, 0);
        },
      };
    },
    /**
     * The entry, the exit's mirror: a paper ball of the sheet arcs in from off
     * the left edge, lands at the sheet's centre with a squash and a contact
     * shadow, then unfolds flat into exactly the HTML sheet's place and look.
     * Returns { set(fly, k, squash) }: fly 0..1 is the arc, k the crumple
     * (1 ball .. 0 flat), squash 0..1 a landing bump.
     */
    uncrumple(canvas, rect, { shadowBlur = 6, shadowY = 4, shadowAlpha = 0.3 } = {}) {
      const { mesh, mat, cx, cy } = makeBall(canvas, rect);
      const w = rect.width;
      const h = rect.height;
      const vh = api.container.clientHeight;
      const r = mat.uniforms.uRadius.value;
      const startX = -r * 2.5; // off the left edge...
      const startY = cy + vh * 0.2; // ...a little low, rising over an arc
      const spin = -2.2; // radians over the flight: a slight spin

      // Contact shadow: the HTML sheet's drop-shadow as a texture, so it matches on
      // the last frame; squeezed down to the ball's footprint while it's a ball.
      const pad = Math.ceil(shadowBlur * 3);
      const sc = document.createElement('canvas');
      sc.width = Math.ceil(w + pad * 2);
      sc.height = Math.ceil(h + pad * 2);
      const sg = sc.getContext('2d');
      const off = sc.width + 50;
      sg.shadowColor = `rgba(0,0,0,${shadowAlpha})`;
      sg.shadowBlur = shadowBlur;
      sg.shadowOffsetX = off;
      sg.fillStyle = '#000';
      sg.fillRect(pad - off, pad, w, h);
      const stex = new THREE.CanvasTexture(sc);
      const smat = new THREE.MeshBasicMaterial({
        map: stex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(sc.width, sc.height), smat);
      shadow.renderOrder = 0.5; // over the dim, under the paper
      shadow.position.set(cx, cy + shadowY, -1);
      // While it's a ball: a soft round shadow of its own.
      const bc = document.createElement('canvas');
      bc.width = bc.height = 128;
      const bg = bc.getContext('2d');
      const grad = bg.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(0,0,0,0.75)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.45)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      bg.fillStyle = grad;
      bg.fillRect(0, 0, 128, 128);
      const btex = new THREE.CanvasTexture(bc);
      const bmat = smat.clone();
      bmat.map = btex;
      const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bmat);
      ballShadow.renderOrder = 0.5;
      shadow.add(ballShadow); // disposed with it (see clearBall)
      ballShadow.position.set(0, -shadowY, 0);
      scene.add(shadow);
      ball.shadow = shadow;

      return {
        set(fly, k, squash = 0) {
          mat.uniforms.uK.value = k;
          const left = 1 - fly;
          mesh.rotation.set(0.6 * k + 0.8 * left, -0.4 * k, 0.5 * k + spin * left);
          // Arc in: from off the left edge, up and over, down onto the landing spot.
          const x = startX + (cx - startX) * fly;
          const y = startY + (cy - startY) * fly - vh * 0.22 * Math.sin(Math.PI * fly);
          mesh.position.set(x, y, 0);
          // Landing squash: wider and flatter for a moment.
          const sq = 0.14 * squash;
          mesh.scale.set(1 + sq, -(1 - sq), 1);

          // Shadows: a soft round one under the ball (offset while it's in the air,
          // growing with the paper as it opens), then the sheet's own drop-shadow,
          // only once the paper is nearly flat over it.
          const air = fly < 1 ? Math.sin(Math.PI * fly) : 0;
          const open = 1 - k; // 0 ball .. 1 flat
          const bw = 2.3 * r + (w - 2.3 * r) * open * 0.6;
          const bh = 1.9 * r + (h - 1.9 * r) * open * 0.6;
          ballShadow.scale.set(bw * (1 + 0.15 * sq), bh, 1);
          ballShadow.position.set(x - cx + 14 * air, y - cy - shadowY + 0.25 * r + 30 * air, 0);
          bmat.opacity = fly ** 3 * (1 - 0.6 * air) * Math.min(1, k * 4);
          smat.opacity = 1 - Math.min(1, k / 0.2);
        },
      };
    },
    clearBall,
    dispose() {
      offLayout();
      offRender();
      clearBall();
      dim.geometry.dispose();
      dimMat.dispose();
    },
  };
}
