// Low-poly trees, bushes, gradient sky and clouds (BattleBit-like stylised scenery).
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function createSky(scene) {
  const geo = new THREE.SphereGeometry(900, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3d7fd6) }, horizon: { value: new THREE.Color(0xcfe4f5) }, ground: { value: new THREE.Color(0x9fb6a0) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(geo, mat); sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  // clouds: flattened clusters of white icosahedrons
  const r = rng(77), cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false, emissive: 0x9aa8b8 });
  const ico = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 18; i++) {
    const c = new THREE.Group();
    const a = r() * Math.PI * 2, d = 250 + r() * 350;
    c.position.set(Math.cos(a) * d, 110 + r() * 70, Math.sin(a) * d);
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(ico, cloudMat);
      m.position.set((k - 2) * (12 + r() * 6), r() * 6, (r() - 0.5) * 14);
      m.scale.set(14 + r() * 10, 7 + r() * 5, 12 + r() * 8);
      c.add(m);
    }
    scene.add(c);
  }
  return sky;
}

// Places trees on open ground. Deterministic so every player gets the same forest.
// isOpen(x, z) must return true where the ground is free (no building above or nearby).
export function createTrees(scene, { bounds, isOpen, avoid, seed = 1234 }) {
  const r = rng(seed);
  const trees = [], bushes = [];
  const tryPlace = (list, n, minX, maxX, minZ, maxZ, gap, inside) => {
    let tries = 0;
    while (list.length < n && tries++ < n * 40) {
      const x = minX + r() * (maxX - minX), z = minZ + r() * (maxZ - minZ);
      if (inside && (x < bounds.minX + 1.5 || x > bounds.maxX - 1.5 || z < bounds.minZ + 1.5 || z > bounds.maxZ - 1.5)) continue;
      if (!inside && x > bounds.minX - 2 && x < bounds.maxX + 2 && z > bounds.minZ - 2 && z < bounds.maxZ + 2) continue;
      if (avoid.some(([ax, az, ar]) => (x - ax) ** 2 + (z - az) ** 2 < ar * ar)) continue;
      if ([...trees, ...bushes].some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < gap * gap)) continue;
      if (!isOpen(x, z)) continue;
      list.push({ x, z, s: 0.8 + r() * 0.6, rot: r() * Math.PI * 2, kind: r() < 0.35 ? 'pine' : 'round', inside });
    }
  };
  const b = bounds;
  tryPlace(trees, 34, b.minX, b.maxX, b.minZ, b.maxZ, 5, true);
  tryPlace(bushes, 50, b.minX, b.maxX, b.minZ, b.maxZ, 2.2, true);
  tryPlace(trees, 140, b.minX - 70, b.maxX + 70, b.minZ - 70, b.maxZ + 70, 6, false);

  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.2, 1, 10, 3); trunkGeo.translate(0, 0.5, 0);
  { const p = trunkGeo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * 3.1) * 0.03); } trunkGeo.computeVertexNormals(); }
  // lumpy, smooth-shaded foliage blobs
  const roundGeo = new THREE.IcosahedronGeometry(1, 2);
  { const p = roundGeo.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = 1 + 0.09 * Math.sin(v.x * 7.3 + v.y * 3.1) + 0.07 * Math.sin(v.z * 9.1 - v.x * 2.3) + 0.05 * Math.sin(v.y * 13.7); v.multiplyScalar(n); v.y *= v.y < 0 ? 0.75 : 1; p.setXYZ(i, v.x, v.y, v.z); } roundGeo.computeVertexNormals(); }
  const coneGeo = new THREE.ConeGeometry(1, 1, 14, 2, true); coneGeo.translate(0, 0.5, 0);
  { const p = coneGeo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0.05) { const a = Math.atan2(p.getZ(i), p.getX(i)); const r = 1 + 0.12 * Math.sin(a * 7); p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r); p.setY(i, y - 0.08 * Math.abs(Math.sin(a * 7))); } } coneGeo.computeVertexNormals(); }
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5e4330, roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
  const treesAll = trees;
  const nRound = treesAll.filter(t => t.kind === 'round').length * 6 + bushes.length * 3;
  const nCone = treesAll.filter(t => t.kind === 'pine').length * 5;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treesAll.length);
  const rounds = new THREE.InstancedMesh(roundGeo, leafMat, nRound);
  const cones = new THREE.InstancedMesh(coneGeo, leafMat, nCone);
  for (const im of [trunks, rounds, cones]) { im.castShadow = true; im.receiveShadow = true; }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  const greens = [0x4f9a35, 0x5aa83c, 0x3f8a32, 0x6fb24a, 0x2f7a3a];
  let ti = 0, ri = 0, ci = 0;
  const collide = [];
  const put = (im, i, x, y, z, sx, sy, sz, rot, color) => {
    e.set(0, rot, 0); q.setFromEuler(e); m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)); im.setMatrixAt(i, m4);
    if (color != null) im.setColorAt(i, col.set(color));
  };
  for (const t of treesAll) {
    const s = t.s * (t.inside ? 1 : 1.3);
    const h = (t.kind === 'pine' ? 2.2 : 2.6) * s;
    put(trunks, ti++, t.x, -0.05, t.z, s, h + 0.4, s, t.rot);
    if (t.inside) collide.push({ x: t.x, z: t.z, r: 0.24 * s, h: h + 1 });
    if (t.kind === 'round') {
      for (let k = 0; k < 6; k++) {
        const a = t.rot + k * 1.05, rr = k === 0 ? 0 : (0.75 + (k % 2) * 0.25) * s;
        const sc = (k === 0 ? 1.6 : 1.05 + (k % 3) * 0.15) * s;
        put(rounds, ri++, t.x + Math.cos(a) * rr, h + (k === 0 ? 1.1 : 0.35 + (k % 2) * 0.6) * s, t.z + Math.sin(a) * rr, sc, sc * 0.85, sc, a, greens[(ti + k) % greens.length]);
      }
    } else {
      for (let k = 0; k < 5; k++) {
        const w = (1.6 - k * 0.3) * s;
        put(cones, ci++, t.x, h * 0.35 + k * 0.85 * s, t.z, w, 1.5 * s, w, t.rot + k, greens[(ti + k + 2) % greens.length] - 0x081008);
      }
    }
  }
  for (const bsh of bushes) {
    for (let k = 0; k < 3; k++) {
      const sc = (0.5 + k * 0.12) * bsh.s;
      put(rounds, ri++, bsh.x + Math.cos(bsh.rot + k * 2) * 0.4, 0.3 * bsh.s, bsh.z + Math.sin(bsh.rot + k * 2) * 0.4, sc * 1.2, sc * 0.8, sc, bsh.rot + k, greens[(ri + k) % greens.length]);
    }
  }
  for (const im of [trunks, rounds, cones]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; scene.add(im); }

  // collision boxes for the trunks inside the play area
  const geos = collide.map(c => { const g = new THREE.BoxGeometry(c.r * 2, c.h, c.r * 2); g.translate(c.x, c.h / 2, c.z); return g; });
  return { collisionGeos: geos, count: trees.length, bushes: bushes.length };
}
