// Stylised textures for the thesis model: clean, bright, low-res pixel textures
// (BattleBit-like look) projected in world space, because the FBX has no UVs.
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function canvas(n = 128) { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; }
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
// sprinkle single pixels of slightly lighter/darker tone (pixel-art grain)
function grain(g, n, r, count, h, s, l, spread) {
  for (let i = 0; i < count; i++) { g.fillStyle = hsl(h, s, l + (r() - 0.5) * spread); g.fillRect(Math.floor(r() * n), Math.floor(r() * n), 1, 1); }
}

const MAKERS = {
  brick() { // 2 m tile -> 64 px per metre; bricks 16 x 5 px
    const [c, g] = canvas(), r = rng(11), n = 128;
    g.fillStyle = hsl(30, 22, 74); g.fillRect(0, 0, n, n); // mortar
    const bh = 5, bw = 16;
    for (let row = 0; row * bh < n; row++) for (let col = -1; col * bw < n; col++) {
      const off = row % 2 ? bw / 2 : 0;
      const pick = r();
      const [h, s, l] = pick < 0.15 ? [8, 50, 34] : pick < 0.3 ? [18, 62, 50] : [10, 60, 37 + r() * 5];
      g.fillStyle = hsl(h, s, l); g.fillRect(col * bw + off + 1, row * bh + 1, bw - 1, bh - 1);
      g.fillStyle = hsl(h, s, l + 7); g.fillRect(col * bw + off + 1, row * bh + 1, bw - 1, 1); // top highlight
    }
    return c;
  },
  concrete() { // board-formed concrete with tie holes, 3.6 m tile
    const [c, g] = canvas(), r = rng(17), n = 128;
    g.fillStyle = hsl(40, 6, 72); g.fillRect(0, 0, n, n);
    grain(g, n, r, 1400, 40, 6, 72, 7);
    const pw = 64, ph = 32;
    g.fillStyle = hsl(40, 6, 60);
    for (let x = 0; x < n; x += pw) g.fillRect(x, 0, 1, n);
    for (let y = 0; y < n; y += ph) g.fillRect(0, y, n, 1);
    g.fillStyle = hsl(40, 6, 45);
    for (let x = 0; x < n; x += pw) for (let y = 0; y < n; y += ph) for (const fx of [12, 32, 52]) for (const fy of [9, 23]) g.fillRect(x + fx, y + fy, 2, 2);
    return c;
  },
  aluminium() { // brushed aluminium panels, 3 m tile
    const [c, g] = canvas(), r = rng(29), n = 128;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) { g.fillStyle = hsl(210, 10, 78 + r() * 8); g.fillRect(i * 64, j * 32, 64, 32); }
    for (let y = 0; y < n; y++) { g.fillStyle = `rgba(255,255,255,${r() * 0.12})`; g.fillRect(0, y, n, 1); }
    g.fillStyle = hsl(210, 12, 48);
    for (let i = 0; i <= 2; i++) g.fillRect(i * 64, 0, 1, n);
    for (let j = 0; j <= 4; j++) g.fillRect(0, j * 32, n, 1);
    return c;
  },
  darkSteel() { // painted structural steel
    const [c, g] = canvas(64), r = rng(31), n = 64;
    g.fillStyle = hsl(212, 14, 30); g.fillRect(0, 0, n, n);
    grain(g, n, r, 300, 212, 14, 30, 6);
    return c;
  },
  copper() { // copper cladding bands, 2 m tile
    const [c, g] = canvas(), r = rng(23), n = 128, bh = 16;
    for (let b = 0; b < n / bh; b++) {
      const l = 46 + r() * 8;
      for (let y = 0; y < bh; y++) { g.fillStyle = hsl(22, 70, l + 14 - y * 1.6); g.fillRect(0, b * bh + y, n, 1); }
      g.fillStyle = hsl(18, 60, 26); g.fillRect(0, b * bh, n, 1);
    }
    g.fillStyle = hsl(18, 60, 32); for (let x = 0; x < n; x += 32) g.fillRect(x, 0, 1, n);
    return c;
  },
  paving() { // light concrete paving, 3 m tile
    const [c, g] = canvas(), r = rng(19), n = 128, k = 4, s = n / k;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { g.fillStyle = hsl(38, 8, 76 + r() * 6); g.fillRect(i * s, j * s, s, s); }
    grain(g, n, r, 900, 38, 8, 78, 8);
    g.fillStyle = hsl(38, 8, 56);
    for (let i = 0; i <= k; i++) { g.fillRect(i * s, 0, 1, n); g.fillRect(0, i * s, n, 1); }
    return c;
  },
  grass() { // 4 m tile
    const [c, g] = canvas(), r = rng(21), n = 128;
    g.fillStyle = hsl(95, 48, 38); g.fillRect(0, 0, n, n);
    for (let i = 0; i < 40; i++) { g.fillStyle = hsl(90 + r() * 14, 46, 33 + r() * 10); const s = 6 + r() * 16; g.fillRect(r() * n, r() * n, s, s); }
    grain(g, n, r, 3500, 95, 50, 40, 16);
    return c;
  },
};

const cache = {};
function tex(kind) {
  if (cache[kind]) return cache[kind];
  const t = new THREE.CanvasTexture(MAKERS[kind]());
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  return (cache[kind] = t);
}

// FBX material name -> surface. The FBX colours were placeholders; the reference render shows the real materials.
export const MATERIAL_MAP = {
  Color_A02: { kind: 'brick', scale: 2.0, rough: 0.9 },              // old brick buildings
  _Color_D03_1: { kind: 'concrete', scale: 3.6, rough: 0.9 },        // board-formed concrete walls, columns, slabs
  Color_C02: { kind: 'concrete', scale: 3.6, rough: 0.9 },
  Color_I01: { kind: 'aluminium', scale: 3.0, rough: 0.35, metal: 0.55 }, // brushed aluminium cladding
  steel_frame: { kind: 'darkSteel', scale: 1.5, rough: 0.55, metal: 0.4 }, // thin beams, frames, mullions
  Color_M00: { kind: 'copper', scale: 2.0, rough: 0.35, metal: 0.7 }, // the wavy copper tube
  _Color_M00_3: { kind: 'paving', scale: 3.0, rough: 0.9 },          // ground slabs / paving
  _Color_M00_4: { kind: 'paving', scale: 3.0, rough: 0.9 },
  Color_E07: { kind: 'grass', scale: 4.0, rough: 1.0 },              // landscape
};

export function texturedMaterial(original) {
  const name = original.name;
  if (original.transparent) {
    return new THREE.MeshStandardMaterial({ name, color: name === 'glass' ? 0x5d86a3 : 0x7fa4bd, roughness: 0.05, metalness: 0.5, envMapIntensity: 1.6, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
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
        vec3 tw = pow(abs(normalize(vTriNrm)), vec3(6.0)); tw /= (tw.x + tw.y + tw.z);
        vec4 tX = texture2D(triMap, vTriPos.zy * triScale);
        vec4 tY = texture2D(triMap, vTriPos.xz * triScale);
        vec4 tZ = texture2D(triMap, vTriPos.xy * triScale);
        diffuseColor *= tX * tw.x + tY * tw.y + tZ * tw.z;
        // cheap contact darkening near the ground
        diffuseColor.rgb *= mix(0.8, 1.0, clamp((vTriPos.y + 0.2) / 1.6, 0.0, 1.0));`);
  };
  m.customProgramCacheKey = () => 'tri2-' + spec.kind;
  return m;
}
