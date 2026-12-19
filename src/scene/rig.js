// Sign rig: the name sign on top, the one-liner below and offset to the right
// (it starts under the middle of the name sign and runs past its right end).
// Two posts on feet stand behind both signs, in the stretch where the signs
// overlap, and hold each sign on a bracket. Every box has a small bevel.
// The rig stands on the mat (y = 0) and is centred on x = 0.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function createRig({ name, line, lineStart = 0.5, materials }) {
  const group = new THREE.Group();
  const disposables = [];

  const box = (w, h, d, mat, bevel = 0.012) => {
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(bevel, w * 0.45, h * 0.45, d * 0.45));
    disposables.push(g);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const boltGeo = new THREE.CylinderGeometry(0.026, 0.03, 0.022, 20);
  disposables.push(boltGeo);
  // A bolt head on a face pointing along `axis` ('x' or 'z').
  const bolt = (x, y, z, axis = 'z', sign = 1) => {
    const m = new THREE.Mesh(boltGeo, materials.bolt);
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    else m.rotation.z = Math.PI / 2;
    m.position.set(x, y, z);
    m.position[axis] += sign * 0.011;
    m.castShadow = true;
    group.add(m);
  };

  const postW = 0.14;
  const footH = 0.06;
  const lineBottom = 0.42; // clearance between the mat and the one-liner
  const gap = 0.3; // between the one-liner and the name sign

  // Signs, in rig coordinates before centring. Name sign centred on x = 0.
  const nameL = -name.width / 2;
  const nameR = name.width / 2;
  const lineL = nameL + name.width * lineStart;
  const lineR = lineL + line.width;
  const lineX = (lineL + lineR) / 2;
  const lineY = lineBottom + line.height / 2;
  const nameBottom = lineBottom + line.height + gap;
  const nameY = nameBottom + name.height / 2;
  line.group.position.set(lineX, lineY, 0);
  name.group.position.set(0, nameY, 0);
  group.add(line.group, name.group);

  // Posts behind the signs, near each end of the overlap.
  const depth = Math.max(name.depth, line.depth);
  const overlapL = Math.max(nameL, lineL);
  const overlapR = Math.min(nameR, lineR);
  const inset = (overlapR - overlapL) * 0.14;
  const postZ = -depth / 2 - 0.09 - postW / 2;
  const postTop = nameY + name.height * 0.3;

  for (const x of [overlapL + inset, overlapR - inset]) {
    // Foot: wide flat plate, deeper than wide so it looks stable.
    box(postW * 3.2, footH, postW * 4.6, materials.metal, 0.018).position.set(x, footH / 2, postZ);
    // Collar, post and cap.
    box(postW * 1.6, 0.06, postW * 1.6, materials.metal, 0.012).position.set(x, footH + 0.03, postZ);
    box(postW, postTop - footH, postW, materials.metal, 0.02).position.set(x, (postTop + footH) / 2, postZ);
    box(postW * 1.3, 0.04, postW * 1.3, materials.metal, 0.012).position.set(x, postTop + 0.02, postZ);

    // Brackets: an arm from the post forward to a plate on each sign's back, bolted at the post.
    for (const [sign, y] of [
      [name, nameY],
      [line, lineY],
    ]) {
      const back = -sign.depth / 2;
      const armLen = back - (postZ + postW / 2) + 0.02;
      box(postW * 0.8, 0.1, armLen, materials.metal, 0.01).position.set(x, y, postZ + postW / 2 + armLen / 2 - 0.01);
      box(postW * 2.2, Math.min(0.3, sign.height * 0.6), 0.025, materials.metal, 0.008).position.set(x, y, back - 0.0125);
      bolt(x - postW / 2, y, postZ, 'x', -1);
      bolt(x + postW / 2, y, postZ, 'x', 1);
    }
  }

  // Centre the rig on x = 0.
  const minX = Math.min(nameL, lineL);
  const maxX = Math.max(nameR, lineR);
  group.position.x = -(minX + maxX) / 2;

  return {
    group,
    width: maxX - minX,
    height: nameBottom + name.height,
    depth: depth + 0.3,
    // World-space centres of the two faces, for the red glow lights.
    faces: [
      { x: group.position.x, y: nameY, z: name.faceZ, w: name.width, h: name.height },
      { x: lineX + group.position.x, y: lineY, z: line.faceZ, w: line.width, h: line.height },
    ],
    dispose() {
      group.removeFromParent();
      disposables.forEach((d) => d.dispose());
    },
  };
}
