// Converts the thesis FBX into a compact, merged GLB (meters, one mesh per material).
// Usage: node --max-old-space-size=8000 tools/build-map.mjs "path/to/map.fbx" public/map.glb
import fs from 'fs';
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };
globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then(r => { this.result = r; this.onloadend && this.onloadend(); }); } readAsDataURL(b){ b.arrayBuffer().then(r=>{this.result='data:application/octet-stream;base64,'+Buffer.from(r).toString('base64'); this.onloadend&&this.onloadend();}); } };
const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
const { mergeGeometries, mergeVertices } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
THREE.TextureLoader.prototype.load = () => new THREE.Texture();

const [src, out] = process.argv.slice(2);
const buf = fs.readFileSync(src);
const fbx = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const S = 0.001; // FBX is in millimetres -> metres
fbx.scale.setScalar(S);
fbx.updateMatrixWorld(true);

const byMat = new Map();
fbx.traverse(o => {
  if (!o.isMesh) return;
  const mats = [].concat(o.material);
  let g = o.geometry.clone();
  g.applyMatrix4(o.matrixWorld);
  const groups = (g.groups.length && mats.length > 1) ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.attributes.position.count, materialIndex: 0 }];
  if (g.index) g = g.toNonIndexed();
  for (const gr of groups) {
    const m = mats[gr.materialIndex] || mats[0];
    const pos = g.attributes.position.array.slice(gr.start * 3, (gr.start + gr.count) * 3);
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (!byMat.has(m.name)) byMat.set(m.name, { m, parts: [] });
    byMat.get(m.name).parts.push(part);
  }
});

const scene = new THREE.Scene();
for (const [name, { m, parts }] of byMat) {
  let g = mergeGeometries(parts);
  g.computeVertexNormals(); // flat normals (non-indexed)
  g = mergeVertices(g, 1e-4); // merges only verts sharing position AND normal
  const transparent = m.opacity < 0.99;
  const mat = new THREE.MeshStandardMaterial({ name, color: m.color, roughness: 0.85, metalness: 0.0, transparent, opacity: m.opacity, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = name;
  scene.add(mesh);
  console.log(name, 'tris', g.index.count / 3);
}
const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
fs.writeFileSync(out, Buffer.from(glb));
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
