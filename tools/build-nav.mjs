// Builds a walkable grid (multi-floor) for bots from public/map.glb.  node tools/build-nav.mjs
import fs from 'fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP } from '../shared/config.js';
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const buf = fs.readFileSync(new URL('../public/map.glb', import.meta.url));
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
const geos = []; gltf.scene.updateMatrixWorld(true);
gltf.scene.traverse(o => { if (o.isMesh) { const g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position.clone()); g.setIndex(o.geometry.index.clone()); g.applyMatrix4(o.matrixWorld); geos.push(g); } });
const geo = mergeGeometries(geos); geo.boundsTree = new MeshBVH(geo);
const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const rc = new THREE.Raycaster();
const b = MAP.bounds, C = 0.5, X0 = b.minX + 0.75, Z0 = b.minZ + 0.75;
const NX = Math.floor((b.maxX - 0.75 - X0) / C), NZ = Math.floor((b.maxZ - 0.75 - Z0) / C);
const down = new THREE.Vector3(0, -1, 0);
const floors = [];
for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
  const x = X0 + (i + .5) * C, z = Z0 + (k + .5) * C;
  rc.set(new THREE.Vector3(x, 60, z), down); rc.far = 70;
  const hits = rc.intersectObject(mesh).map(h => h.point.y).sort((a, b) => b - a);
  const ys = [];
  for (let h = 0; h < hits.length; h++) { const y = hits[h]; const above = h === 0 ? Infinity : hits[h - 1]; if (y > -0.5 && above - y >= 1.85 && !ys.some(v => Math.abs(v - y) < 0.3)) ys.push(y); }
  floors.push(ys);
}
const id = (i, k) => i * NZ + k;
const cells = [], key = new Map(), edges = [];
const hrc = new THREE.Raycaster(); hrc.firstHitOnly = true;
function node(i, k, y) { const kk = i + ',' + k + ',' + y.toFixed(2); if (key.has(kk)) return [key.get(kk), false]; const n = cells.length; cells.push([+(X0 + (i + .5) * C).toFixed(2), +y.toFixed(2), +(Z0 + (k + .5) * C).toFixed(2), i, k]); edges.push([]); key.set(kk, n); return [n, true]; }
const q = [];
for (const [sx, sz] of [...MAP.spawns.T, ...MAP.spawns.CT]) {
  const i = Math.floor((sx - X0) / C), k = Math.floor((sz - Z0) / C);
  const y = Math.max(...floors[id(i, k)].filter(v => v < 2)); const [n, nw] = node(i, k, y); if (nw) q.push(n);
}
while (q.length) {
  const n = q.pop(); const [x, y, z, i, k] = cells[n];
  for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ni = i + di, nk = k + dk; if (ni < 0 || nk < 0 || ni >= NX || nk >= NZ) continue;
    for (const ny of floors[id(ni, nk)]) {
      if (Math.abs(ny - y) > 0.45) continue;
      let blocked = false;
      for (const hgt of [0.5, 1.2, 1.7]) { for (const side of [-0.3, 0, 0.3]) { hrc.set(new THREE.Vector3(x + (dk ? side : 0), Math.max(y, ny) + hgt, z + (di ? side : 0)), new THREE.Vector3(di, 0, dk)); hrc.far = C; if (hrc.intersectObject(mesh).length) { blocked = true; break; } } if (blocked) break; }
      if (blocked) continue;
      const [m, nw] = node(ni, nk, ny);
      if (!edges[n].includes(m)) edges[n].push(m);
      if (!edges[m].includes(n)) edges[m].push(n);
      if (nw) q.push(m);
    }
  }
}
// clearance: distance (in cells) to the nearest blocked side, so bots keep off walls
const clear = cells.map((c, n) => edges[n].length);
fs.writeFileSync(new URL('../data/nav.json', import.meta.url), JSON.stringify({ C, cells: cells.map(c => [c[0], c[1], c[2]]), edges, clear }));
console.log('nav cells', cells.length);
