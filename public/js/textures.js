// Procedural textures + triplanar materials for the thesis model.
// The FBX has no UVs, so textures are projected in world space (triplanar).
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function canvas(n = 512) { const c = document.createElement('canvas'); c.width = c.height = n; return [c, c.getContext('2d')]; }
function noiseLayer(g, n, r, amount, size = 1) {
  const img = g.getImageData(0, 0, n, n), d = img.data;
  for (let y = 0; y < n; y += size) for (let x = 0; x < n; x += size) {
    const v = (r() - 0.5) * amount;
    for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
      const i = ((y + yy) * n + (x + xx)) * 4; d[i] += v; d[i + 1] += v; d[i + 2] += v;
    }
  }
  g.putImageData(img, 0, 0);
}
function blotches(g, n, r, count, colors, rmin, rmax) {
  for (let i = 0; i < count; i++) {
    const x = r() * n, y = r() * n, rad = rmin + r() * (rmax - rmin);
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    const c = colors[Math.floor(r() * colors.length)];
    grad.addColorStop(0, c); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); }
  }
}

const MAKERS = {
  brick() { // 2 m tile: bricks 0.25 x 0.075 m with mortar
    const [c, g] = canvas(), r = rng(11), n = 512;
    g.fillStyle = '#b9ab98'; g.fillRect(0, 0, n, n);
    const rows = 26, cols = 8, bh = n / rows, bw = n / cols, m = 3;
    for (let row = 0; row < rows; row++) for (let col = -1; col < cols; col++) {
      const off = row % 2 ? bw / 2 : 0;
      const h = 14 + r() * 10, s = 42 + r() * 14, l = 32 + r() * 14;
      g.fillStyle = `hsl(${h},${s}%,${l}%)`;
      g.fillRect(col * bw + off + m / 2, row * bh + m / 2, bw - m, bh - m);
    }
    noiseLayer(g, n, r, 26, 2);
    blotches(g, n, r, 40, ['rgba(40,25,15,0.12)', 'rgba(255,240,220,0.08)'], 20, 90);
    return c;
  },
  concrete() { // 3 m tile
    const [c, g] = canvas(), r = rng(5), n = 512;
    g.fillStyle = '#a7a59f'; g.fillRect(0, 0, n, n);
    blotches(g, n, r, 120, ['rgba(80,78,72,0.10)', 'rgba(230,228,220,0.10)'], 15, 80);
    noiseLayer(g, n, r, 22, 1);
    g.fillStyle = 'rgba(40,40,40,0.35)';
    for (let i = 0; i < 300; i++) { g.beginPath(); g.arc(r() * n, r() * n, r() * 1.6 + 0.3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(60,60,60,0.35)'; g.lineWidth = 2; g.strokeRect(1, 1, n - 2, n - 2); // formwork joints
    return c;
  },
  plaster() { // render / stucco walls, 3 m tile
    const [c, g] = canvas(), r = rng(7), n = 512;
    g.fillStyle = '#d8c9ae'; g.fillRect(0, 0, n, n);
    blotches(g, n, r, 90, ['rgba(150,130,100,0.10)', 'rgba(255,250,235,0.12)'], 20, 120);
    noiseLayer(g, n, r, 18, 1);
    return c;
  },
  wood() { // timber boards, 2 m tile
    const [c, g] = canvas(), r = rng(3), n = 512;
    const boards = 8, bw = n / boards;
    for (let b = 0; b < boards; b++) {
      const h = 26 + r() * 6, l = 34 + r() * 12;
      g.fillStyle = `hsl(${h},48%,${l}%)`; g.fillRect(b * bw, 0, bw, n);
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(60,35,15,${0.15 + r() * 0.2})`; g.lineWidth = 1 + r() * 2;
        g.beginPath(); let x = b * bw + r() * bw; g.moveTo(x, 0);
        for (let y = 0; y <= n; y += 32) { x += (r() - 0.5) * 4; g.lineTo(x, y); } g.stroke();
      }
      if (r() < 0.5) { g.fillStyle = 'rgba(50,28,10,0.5)'; g.beginPath(); g.ellipse(b * bw + r() * bw, r() * n, 4, 9, 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(30,15,5,0.6)'; g.fillRect(b * bw, 0, 2, n);
      const cut = r() * n; g.fillRect(b * bw, cut, bw, 2);
    }
    noiseLayer(g, n, r, 14, 1);
    return c;
  },
  steel() { // painted steel, 1.5 m tile
    const [c, g] = canvas(), r = rng(9), n = 512;
    g.fillStyle = '#5d6672'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < n; i += 2) { g.fillStyle = `rgba(255,255,255,${r() * 0.05})`; g.fillRect(0, i, n, 1); }
    blotches(g, n, r, 30, ['rgba(110,70,40,0.18)', 'rgba(20,20,25,0.15)'], 8, 50);
    noiseLayer(g, n, r, 10, 1);
    return c;
  },
  metalSheet() { // corrugated cladding, 1.5 m tile
    const [c, g] = canvas(), r = rng(13), n = 512;
    for (let x = 0; x < n; x++) { const v = 150 + Math.sin(x / n * Math.PI * 2 * 16) * 35; g.fillStyle = `rgb(${v},${v + 4},${v + 10})`; g.fillRect(x, 0, 1, n); }
    blotches(g, n, r, 25, ['rgba(60,60,60,0.12)', 'rgba(255,255,255,0.08)'], 20, 90);
    noiseLayer(g, n, r, 10, 1);
    return c;
  },
  grass() { // 4 m tile
    const [c, g] = canvas(), r = rng(21), n = 512;
    g.fillStyle = '#4f6b2e'; g.fillRect(0, 0, n, n);
    blotches(g, n, r, 160, ['rgba(90,120,50,0.25)', 'rgba(40,55,20,0.25)', 'rgba(120,110,60,0.15)'], 10, 60);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `hsla(${70 + r() * 30},${40 + r() * 20}%,${20 + r() * 25}%,0.6)`; g.fillRect(r() * n, r() * n, 1, 2 + r() * 3); }
    return c;
  },
  boardConcrete() { // board-formed / tie-hole concrete, 3.6 m tile: panels 1.8 x 0.9 m
    const [c, g] = canvas(), r = rng(17), n = 512;
    g.fillStyle = '#9b9993'; g.fillRect(0, 0, n, n);
    blotches(g, n, r, 110, ['rgba(70,68,62,0.09)', 'rgba(235,232,225,0.10)'], 15, 90);
    for (let y = 0; y < n; y += n / 32) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.04})`; g.fillRect(0, y, n, 1); } // board grain
    noiseLayer(g, n, r, 16, 1);
    const pw = n / 2, ph = n / 4;
    g.strokeStyle = 'rgba(55,55,52,0.55)'; g.lineWidth = 2;
    for (let x = 0; x <= n; x += pw) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, n); g.stroke(); }
    for (let y = 0; y <= n; y += ph) { g.beginPath(); g.moveTo(0, y); g.lineTo(n, y); g.stroke(); }
    g.fillStyle = 'rgba(45,45,42,0.75)';
    for (let x = 0; x < n; x += pw) for (let y = 0; y < n; y += ph) for (const fx of [0.17, 0.5, 0.83]) for (const fy of [0.25, 0.75]) { g.beginPath(); g.arc(x + fx * pw, y + fy * ph, 4, 0, 7); g.fill(); }
    return c;
  },
  paving() { // concrete paving slabs, 3 m tile
    const [c, g] = canvas(), r = rng(19), n = 512;
    const k = 4, s = n / k;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const l = 66 + r() * 8; g.fillStyle = `hsl(40,4%,${l}%)`; g.fillRect(i * s, j * s, s, s); }
    blotches(g, n, r, 80, ['rgba(60,60,60,0.08)', 'rgba(255,255,255,0.08)'], 10, 60);
    noiseLayer(g, n, r, 18, 1);
    g.strokeStyle = 'rgba(70,70,70,0.6)'; g.lineWidth = 3;
    for (let i = 0; i <= k; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, n); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(n, i * s); g.stroke(); }
    return c;
  },
  copper() { // copper cladding bands, 2 m tile
    const [c, g] = canvas(), r = rng(23), n = 512;
    const bands = 8, bh = n / bands;
    for (let b = 0; b < bands; b++) {
      const grad = g.createLinearGradient(0, b * bh, 0, (b + 1) * bh);
      const l = 38 + r() * 10;
      grad.addColorStop(0, `hsl(20,62%,${l + 14}%)`); grad.addColorStop(0.5, `hsl(19,58%,${l}%)`); grad.addColorStop(1, `hsl(17,55%,${l - 12}%)`);
      g.fillStyle = grad; g.fillRect(0, b * bh, n, bh);
      g.fillStyle = 'rgba(40,15,5,0.6)'; g.fillRect(0, b * bh, n, 2);
    }
    for (let x = 0; x < n; x += n / 4) { g.fillStyle = 'rgba(40,15,5,0.4)'; g.fillRect(x, 0, 2, n); }
    blotches(g, n, r, 25, ['rgba(255,200,160,0.10)', 'rgba(60,30,15,0.12)'], 10, 60);
    noiseLayer(g, n, r, 8, 1);
    return c;
  },
  aluminium() { // brushed aluminium panels, 3 m tile
    const [c, g] = canvas(), r = rng(29), n = 512;
    const k = 2, s = n / k;
    for (let i = 0; i < k; i++) for (let j = 0; j < k * 2; j++) { const l = 72 + r() * 8; g.fillStyle = `hsl(210,5%,${l}%)`; g.fillRect(i * s, j * s / 2, s, s / 2); }
    for (let y = 0; y < n; y++) { g.fillStyle = `rgba(255,255,255,${r() * 0.06})`; g.fillRect(0, y, n, 1); }
    g.strokeStyle = 'rgba(40,45,50,0.7)'; g.lineWidth = 3;
    for (let i = 0; i <= k; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, n); g.stroke(); }
    for (let j = 0; j <= k * 2; j++) { g.beginPath(); g.moveTo(0, j * s / 2); g.lineTo(n, j * s / 2); g.stroke(); }
    return c;
  },
  darkSteel() { // dark painted structural steel, 1.5 m tile
    const [c, g] = canvas(), r = rng(31), n = 512;
    g.fillStyle = '#2f3338'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < n; i += 2) { g.fillStyle = `rgba(255,255,255,${r() * 0.035})`; g.fillRect(0, i, n, 1); }
    blotches(g, n, r, 20, ['rgba(0,0,0,0.15)', 'rgba(120,125,130,0.08)'], 8, 50);
    noiseLayer(g, n, r, 8, 1);
    return c;
  },
  glass() {
    const [c, g] = canvas(64), n = 64;
    g.fillStyle = '#8fb3c9'; g.fillRect(0, 0, n, n);
    return c;
  },
};

const cache = {};
function tex(kind) {
  if (cache[kind]) return cache[kind];
  const t = new THREE.CanvasTexture(MAKERS[kind]());
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (cache[kind] = t);
}

// Material name in the FBX -> surface type. The FBX colours were placeholders for these materials.
export const MATERIAL_MAP = {
  Color_A02: { kind: 'brick', scale: 2.0, rough: 0.9 },              // old brick buildings
  _Color_D03_1: { kind: 'boardConcrete', scale: 3.6, rough: 0.9 },   // board-formed concrete walls, columns, slabs
  Color_C02: { kind: 'boardConcrete', scale: 3.6, rough: 0.9 },
  Color_I01: { kind: 'aluminium', scale: 3.0, rough: 0.32, metal: 0.75 }, // brushed aluminium cladding
  steel_frame: { kind: 'darkSteel', scale: 1.5, rough: 0.5, metal: 0.6 }, // thin beams, frames, mullions
  Color_M00: { kind: 'copper', scale: 2.0, rough: 0.3, metal: 0.85 }, // the wavy copper tube
  _Color_M00_3: { kind: 'paving', scale: 3.0, rough: 0.9 },          // ground slabs / paving
  _Color_M00_4: { kind: 'paving', scale: 3.0, rough: 0.9 },
  Color_E07: { kind: 'grass', scale: 4.0, rough: 1.0 },              // landscape
};

export function texturedMaterial(original) {
  const name = original.name;
  if (original.transparent) {
    return new THREE.MeshStandardMaterial({ name, color: name === 'glass' ? 0x4c6272 : 0x6f8796, roughness: 0.05, metalness: 0.6, envMapIntensity: 1.5, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  }
  const spec = MATERIAL_MAP[name];
  if (!spec) return original;
  const m = new THREE.MeshStandardMaterial({ name, color: 0xffffff, roughness: spec.rough, metalness: spec.metal || 0, side: THREE.DoubleSide });
  const map = tex(spec.kind), scale = 1 / spec.scale;
  m.onBeforeCompile = sh => {
    sh.uniforms.triMap = { value: map };
    sh.uniforms.triScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTriPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTriNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D triMap;\nuniform float triScale;\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;')
      .replace('#include <map_fragment>', `
        vec3 tw = pow(abs(normalize(vTriNrm)), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        vec4 tX = texture2D(triMap, vTriPos.zy * triScale);
        vec4 tY = texture2D(triMap, vTriPos.xz * triScale);
        vec4 tZ = texture2D(triMap, vTriPos.xy * triScale);
        diffuseColor *= tX * tw.x + tY * tw.y + tZ * tw.z;`);
  };
  m.customProgramCacheKey = () => 'tri-' + spec.kind;
  return m;
}
