// Procedural low-poly models: soldiers, weapons, crates, bomb, site markers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
// rounded, bevelled boxes everywhere: smoother, cleaner silhouettes
const RB = new Map();
function rbox(w, h, d) { const k = [w, h, d].map(v => v.toFixed(3)).join(); if (!RB.has(k)) RB.set(k, new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.1)); return RB.get(k); }

const TEAM_STYLE = {
  T: { shirt: 0x9a7b4f, pants: 0x4a4436, vest: 0x5b4a32, head: 0x2b2b2b, band: 0xc0392b, skin: 0xc8a07a },
  CT: { shirt: 0x2f4a6d, pants: 0x1f2a38, vest: 0x22313f, head: 0x1b2633, band: 0x3fa9f5, skin: 0xd2a982 },
};

const box = (w, h, d, color, rough = 0.9) => {
  const m = new THREE.Mesh(rbox(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: rough }));
  m.castShadow = true;
  return m;
};

// ---- weapons: low-poly but recognisable silhouettes. Forward is -Z, origin = where the right hand grips.
const GM = {};
function gmat(key) {
  if (GM[key]) return GM[key];
  const spec = {
    metal: { color: 0x2b2e33, roughness: 0.38, metalness: 0.75 },
    dark: { color: 0x17181a, roughness: 0.7, metalness: 0.2 },
    polymer: { color: 0x222426, roughness: 0.85, metalness: 0.05 },
    tan: { color: 0x8a7553, roughness: 0.85 },
    wood: { color: 0x6e4325, roughness: 0.65 },
    steel: { color: 0xb9bec4, roughness: 0.22, metalness: 0.95 },
    glass: { color: 0x3a6b8a, roughness: 0.05, metalness: 0.5, emissive: 0x0a1a24 },
    rubber: { color: 0x111111, roughness: 0.95 },
    brass: { color: 0xb08d3c, roughness: 0.35, metalness: 0.9 },
  }[key];
  return (GM[key] = new THREE.MeshStandardMaterial(spec));
}
function part(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, gmat(mat)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m;
}
const B = (g, w, h, d, mat, x, y, z, rx, ry, rz) => part(g, rbox(w, h, d), mat, x, y, z, rx, ry, rz);
// cylinder along Z
const C = (g, r, len, mat, x, y, z, seg = 10, r2) => part(g, new THREE.CylinderGeometry(r2 ?? r, r, len, seg), mat, x, y, z, Math.PI / 2);
// magazine sub-group (animated during reload)
function M(g) { let m = g.getObjectByName('mag'); if (!m) { m = new THREE.Group(); m.name = 'mag'; g.add(m); } return m; }
function muzzle(g, z, y = 0) { const o = new THREE.Object3D(); o.position.set(0, y, z); o.name = 'muzzle'; g.add(o); }

const BUILD = {
  pistol(g) {
    B(g, 0.03, 0.034, 0.19, 'metal', 0, 0.062, -0.075);             // slide
    for (let i = 0; i < 5; i++) B(g, 0.031, 0.026, 0.004, 'dark', 0, 0.062, 0.0 - i * 0.008); // serrations
    B(g, 0.028, 0.024, 0.16, 'polymer', 0, 0.034, -0.065);           // frame
    C(g, 0.007, 0.012, 'dark', 0, 0.064, -0.172);                    // barrel tip
    B(g, 0.03, 0.105, 0.048, 'polymer', 0, -0.02, 0.012, -0.28);     // grip
    B(M(g), 0.031, 0.02, 0.05, 'dark', 0, -0.07, 0.03, -0.28);          // magazine base
    B(g, 0.006, 0.006, 0.05, 'polymer', 0, 0.012, -0.03);            // trigger guard bottom
    B(g, 0.006, 0.022, 0.006, 'polymer', 0, 0.022, -0.056);
    B(g, 0.004, 0.016, 0.004, 'dark', 0, 0.018, -0.018, 0.3);        // trigger
    B(g, 0.004, 0.01, 0.006, 'dark', 0, 0.083, -0.16);               // front sight
    B(g, 0.022, 0.01, 0.006, 'dark', 0, 0.083, 0.012);               // rear sight
    muzzle(g, -0.18, 0.064);
  },
  deagle(g) {
    B(g, 0.036, 0.045, 0.25, 'steel', 0, 0.07, -0.1);
    B(g, 0.02, 0.02, 0.25, 'steel', 0, 0.096, -0.1);                 // top rib
    for (let i = 0; i < 6; i++) B(g, 0.037, 0.034, 0.004, 'metal', 0, 0.07, 0.01 - i * 0.008);
    B(g, 0.032, 0.03, 0.2, 'metal', 0, 0.035, -0.08);
    C(g, 0.009, 0.015, 'dark', 0, 0.072, -0.228);
    B(g, 0.034, 0.115, 0.055, 'rubber', 0, -0.025, 0.018, -0.25);
    B(M(g), 0.03, 0.018, 0.05, 'metal', 0, -0.082, 0.034, -0.25);
    B(g, 0.006, 0.006, 0.06, 'metal', 0, 0.012, -0.035);
    B(g, 0.006, 0.026, 0.006, 'metal', 0, 0.022, -0.064);
    B(g, 0.004, 0.016, 0.004, 'dark', 0, 0.018, -0.022, 0.3);
    B(g, 0.005, 0.014, 0.008, 'dark', 0, 0.112, -0.21);
    muzzle(g, -0.235, 0.072);
  },
  smg(g) {
    B(g, 0.045, 0.07, 0.26, 'polymer', 0, 0.05, -0.08);              // receiver
    B(g, 0.02, 0.014, 0.2, 'dark', 0, 0.092, -0.08);                 // rail
    C(g, 0.022, 0.16, 'dark', 0, 0.055, -0.29, 12);                  // suppressor
    B(g, 0.006, 0.024, 0.01, 'dark', 0, 0.11, -0.17);                // front sight
    B(g, 0.016, 0.024, 0.01, 'dark', 0, 0.11, 0.02);
    B(M(g), 0.03, 0.2, 0.04, 'metal', 0, -0.075, -0.1, 0.05);           // long straight mag
    B(g, 0.035, 0.1, 0.045, 'polymer', 0, -0.03, 0.03, -0.25);       // grip
    B(g, 0.006, 0.006, 0.05, 'polymer', 0, 0.0, -0.01);
    B(g, 0.03, 0.06, 0.03, 'polymer', 0, -0.015, -0.2);              // front grip
    B(g, 0.01, 0.01, 0.2, 'metal', 0.016, 0.06, 0.13);               // wire stock
    B(g, 0.01, 0.01, 0.2, 'metal', -0.016, 0.06, 0.13);
    B(g, 0.045, 0.07, 0.012, 'rubber', 0, 0.045, 0.23);
    muzzle(g, -0.38, 0.055);
  },
  shotgun(g) {
    B(g, 0.05, 0.075, 0.2, 'metal', 0, 0.045, -0.06);                // receiver
    C(g, 0.014, 0.5, 'metal', 0, 0.07, -0.41);                       // barrel
    C(g, 0.013, 0.38, 'dark', 0, 0.035, -0.35);                      // mag tube
    B(g, 0.05, 0.05, 0.17, 'wood', 0, 0.038, -0.3);                  // pump
    for (let i = 0; i < 4; i++) B(g, 0.052, 0.052, 0.008, 'dark', 0, 0.038, -0.24 - i * 0.035);
    part(g, new THREE.SphereGeometry(0.005, 6, 6), 'brass', 0, 0.086, -0.65); // bead sight
    B(g, 0.038, 0.1, 0.05, 'wood', 0, -0.03, 0.06, -0.45);           // grip
    B(g, 0.042, 0.075, 0.24, 'wood', 0, -0.01, 0.2, 0.12);           // stock
    B(g, 0.045, 0.09, 0.02, 'rubber', 0, -0.025, 0.32, 0.12);
    B(g, 0.006, 0.006, 0.05, 'metal', 0, 0.0, -0.01);
    muzzle(g, -0.67, 0.07);
  },
  rifle(g) {
    B(g, 0.05, 0.075, 0.3, 'metal', 0, 0.045, -0.06);                // receiver
    B(g, 0.03, 0.016, 0.42, 'dark', 0, 0.09, -0.15);                 // top rail
    for (let i = 0; i < 12; i++) B(g, 0.032, 0.006, 0.012, 'metal', 0, 0.1, 0.04 - i * 0.034);
    B(g, 0.06, 0.07, 0.25, 'tan', 0, 0.05, -0.33);                   // handguard
    for (let i = 0; i < 4; i++) B(g, 0.062, 0.012, 0.03, 'dark', 0, 0.05, -0.25 - i * 0.055); // vents
    C(g, 0.011, 0.2, 'metal', 0, 0.055, -0.55);                      // barrel
    C(g, 0.017, 0.05, 'dark', 0, 0.055, -0.665, 6);                  // muzzle brake
    B(g, 0.008, 0.045, 0.01, 'dark', 0, 0.107, -0.44);               // front sight post
    B(g, 0.03, 0.03, 0.02, 'dark', 0, 0.11, 0.06);                   // rear sight
    // curved magazine
    B(M(g), 0.03, 0.07, 0.06, 'metal', 0, -0.025, -0.12, 0.1);
    B(M(g), 0.03, 0.07, 0.06, 'metal', 0, -0.088, -0.105, 0.3);
    B(M(g), 0.03, 0.06, 0.06, 'metal', 0, -0.14, -0.08, 0.5);
    B(g, 0.036, 0.1, 0.045, 'polymer', 0, -0.03, 0.05, -0.35);       // grip
    B(g, 0.006, 0.006, 0.06, 'metal', 0, 0.0, 0.0);
    B(g, 0.04, 0.03, 0.12, 'tan', 0, 0.06, 0.15);                    // stock tube
    B(g, 0.045, 0.085, 0.12, 'tan', 0, 0.035, 0.24);                 // stock
    B(g, 0.047, 0.095, 0.02, 'rubber', 0, 0.033, 0.305);
    muzzle(g, -0.7, 0.055);
  },
  sniper(g) {
    B(g, 0.05, 0.065, 0.28, 'metal', 0, 0.04, -0.05);
    C(g, 0.015, 0.55, 'metal', 0, 0.05, -0.46, 10, 0.012);           // tapered barrel
    for (let i = 0; i < 3; i++) B(g, 0.004, 0.032, 0.4, 'dark', 0, 0.05, -0.4 - 0 * i, 0, 0, i * Math.PI / 3); // flutes
    C(g, 0.02, 0.06, 'dark', 0, 0.05, -0.76, 8);                     // brake
    B(g, 0.06, 0.07, 0.32, 'polymer', 0, 0.01, -0.24);               // fore stock
    // scope
    C(g, 0.018, 0.26, 'dark', 0, 0.125, -0.08, 14);
    C(g, 0.027, 0.07, 'dark', 0, 0.125, -0.23, 14, 0.019);
    C(g, 0.024, 0.05, 'dark', 0, 0.125, 0.07, 14, 0.019);
    part(g, new THREE.CircleGeometry(0.024, 14), 'glass', 0, 0.125, -0.266, 0, Math.PI);
    B(g, 0.02, 0.02, 0.025, 'dark', 0, 0.152, -0.08);                // turret
    B(g, 0.024, 0.045, 0.02, 'metal', 0, 0.09, -0.15);               // rings
    B(g, 0.024, 0.045, 0.02, 'metal', 0, 0.09, 0.01);
    // bolt
    C(g, 0.006, 0.05, 'steel', 0.035, 0.05, 0.02).rotation.set(0, 0, Math.PI / 2);
    part(g, new THREE.SphereGeometry(0.011, 8, 8), 'steel', 0.06, 0.05, 0.02);
    B(M(g), 0.035, 0.08, 0.05, 'metal', 0, -0.03, -0.12);              // box mag
    B(g, 0.04, 0.1, 0.05, 'polymer', 0, -0.035, 0.06, -0.3);         // grip
    B(g, 0.045, 0.09, 0.26, 'polymer', 0, 0.0, 0.21);                // stock
    B(g, 0.03, 0.03, 0.12, 'polymer', 0, 0.06, 0.2);                 // cheek rest
    B(g, 0.048, 0.11, 0.025, 'rubber', 0, -0.005, 0.35);
    B(g, 0.006, 0.006, 0.05, 'metal', 0, -0.01, 0.0);
    muzzle(g, -0.8, 0.05);
  },
  knife(g) {
    // handle along Z through the grip point; blade forward (-Z), edge down
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.012); shape.lineTo(0.15, 0.012); shape.lineTo(0.185, 0.03);  // spine + clip point
    shape.lineTo(0.2, 0.004); shape.quadraticCurveTo(0.17, -0.022, 0.12, -0.02); shape.lineTo(0, -0.016); shape.lineTo(0, 0.012);
    const blade = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.001, bevelSegments: 1 });
    blade.translate(0, 0, -0.002); blade.rotateY(Math.PI / 2);   // shape X -> -Z
    part(g, blade, 'steel', 0, 0.0, -0.065);
    B(g, 0.02, 0.05, 0.012, 'metal', 0, 0.0, -0.06);                 // guard
    C(g, 0.014, 0.11, 'rubber', 0, 0, 0.0, 8);                       // handle
    for (let i = 0; i < 4; i++) C(g, 0.0155, 0.006, 'dark', 0, 0, -0.035 + i * 0.022, 8);
    C(g, 0.016, 0.014, 'metal', 0, 0, 0.062, 8);                     // pommel
  },
};

function grenadeBody(g, type) {
  const col = { he: 0x3f4f2c, flash: 0x6c7378, smoke: 0x4a5560 }[type];
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, metalness: 0.2 });
  const body = type === 'he' ? new THREE.SphereGeometry(0.035, 10, 8) : new THREE.CylinderGeometry(0.03, 0.03, 0.09, 10);
  const b = new THREE.Mesh(body, mat); if (type === 'he') b.scale.y = 1.2; b.castShadow = true; g.add(b);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(type === 'he' ? 0.036 : 0.031, type === 'he' ? 0.036 : 0.031, 0.01, 10), new THREE.MeshStandardMaterial({ color: type === 'flash' ? 0xe0e0e0 : type === 'smoke' ? 0x9aa6b0 : 0xb0902c }));
  band.position.y = type === 'he' ? 0 : 0.025; g.add(band);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.02, 8), gmat('metal')); top.position.y = type === 'he' ? 0.048 : 0.055; g.add(top);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.07, 0.012), gmat('steel')); lever.position.set(0.02, type === 'he' ? 0.02 : 0.03, 0); lever.rotation.z = -0.15; g.add(lever);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.002, 4, 10), gmat('steel')); ring.position.set(-0.016, type === 'he' ? 0.058 : 0.065, 0); g.add(ring);
}
export function grenadeMesh(type) { const g = new THREE.Group(); grenadeBody(g, type); return g; }
BUILD.he = g => grenadeBody(g, 'he');
BUILD.flash = g => grenadeBody(g, 'flash');
BUILD.smoke = g => grenadeBody(g, 'smoke');

export function gunMesh(w, forView = false) {
  const g = new THREE.Group();
  (BUILD[w] || BUILD.pistol)(g);
  if (forView) g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return g;
}

// ---- soldiers: jointed rig (hips > thighs > shins, shoulders > upper arms > forearms) with 2-bone IK arms
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), DOWN = new THREE.Vector3(0, -1, 0);
function seg(len, w, d, color, rough = 0.85) { const g = new THREE.Group(); const m = box(w, len, d, color, rough); m.position.y = -len / 2; g.add(m); g.userData.len = len; return g; }
export function createSoldier(team) {
  const s = TEAM_STYLE[team] || TEAM_STYLE.T;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.92; body.add(hips);
  const pelvis = box(0.36, 0.16, 0.22, s.pants); pelvis.position.y = 0.02; hips.add(pelvis);
  const belt = box(0.38, 0.05, 0.24, 0x2a241c); belt.position.y = 0.1; hips.add(belt);
  const legs = [];
  for (const x of [-0.1, 0.1]) {
    const thigh = seg(0.44, 0.15, 0.17, s.pants); thigh.position.set(x, -0.02, 0); hips.add(thigh);
    const pad = box(0.13, 0.1, 0.06, s.vest); pad.position.set(0, -0.47, -0.08); thigh.add(pad); // knee pad
    const shin = seg(0.42, 0.13, 0.15, s.pants); shin.position.y = -0.44; thigh.add(shin);
    const boot = box(0.14, 0.1, 0.27, 0x1d1b18); boot.position.set(0, -0.44, -0.045); shin.add(boot);
    legs.push({ thigh, shin });
  }
  const torso = new THREE.Group(); torso.position.y = 0.12; hips.add(torso);
  const chest = box(0.42, 0.5, 0.24, s.shirt); chest.position.y = 0.27; torso.add(chest);
  const vest = box(0.45, 0.36, 0.29, s.vest); vest.position.y = 0.3; torso.add(vest);
  for (const x of [-0.12, 0, 0.12]) { const pouch = box(0.1, 0.11, 0.05, s.vest); pouch.position.set(x, 0.2, -0.165); torso.add(pouch); }
  const collar = box(0.26, 0.06, 0.2, s.vest); collar.position.y = 0.52; torso.add(collar);
  const neck = box(0.1, 0.08, 0.1, s.skin); neck.position.y = 0.57; torso.add(neck);
  const head = new THREE.Group(); head.position.y = 0.7; torso.add(head);
  const skull = box(0.2, 0.23, 0.22, team === 'T' ? 0x2b2a28 : s.skin, 0.8); head.add(skull); // T: balaclava
  if (team === 'T') { const eyes = box(0.16, 0.045, 0.02, s.skin); eyes.position.set(0, 0.03, -0.11); head.add(eyes); }
  const helm = box(0.25, 0.12, 0.27, s.head, 0.55); helm.position.y = 0.11; head.add(helm);
  const brim = box(0.25, 0.025, 0.06, s.head, 0.55); brim.position.set(0, 0.06, -0.14); head.add(brim);
  if (team !== 'T') { const gog = box(0.2, 0.05, 0.03, 0x15191c, 0.2); gog.position.set(0, 0.03, -0.115); head.add(gog); }
  const arms = [];
  for (const x of [-0.26, 0.26]) {
    const sh = new THREE.Group(); sh.position.set(x, 0.46, 0); torso.add(sh);
    const shoulderPad = box(0.14, 0.09, 0.16, s.vest); sh.add(shoulderPad);
    const upper = seg(0.29, 0.11, 0.12, s.shirt); sh.add(upper);
    const band = box(0.12, 0.05, 0.13, s.band); band.position.y = -0.08; upper.add(band);
    const fore = seg(0.27, 0.095, 0.1, s.shirt); fore.position.y = -0.29; upper.add(fore);
    const glove = box(0.09, 0.1, 0.1, 0x262320); glove.position.y = -0.3; fore.add(glove);
    arms.push({ sh, upper, fore, side: Math.sign(x) });
  }
  const gunHolder = new THREE.Group(); gunHolder.position.set(0.1, 0.34, -0.36); torso.add(gunHolder);
  const pack = box(0.3, 0.32, 0.14, 0x7a1f1f); pack.position.set(0, 0.32, 0.21); pack.visible = false; torso.add(pack);
  root.userData = { body, hips, torso, head, legs, arms, gunHolder, pack, gun: null, gunId: null, walk: 0, crouch: 0 };
  return root;
}

// left-hand support point per weapon, in gun space
const FOREGRIP = { smg: [0, -0.04, -0.2], shotgun: [0, 0.0, -0.3], rifle: [0, 0.01, -0.33], sniper: [0, -0.01, -0.25], pistol: [-0.01, -0.03, 0.0], deagle: [-0.01, -0.03, 0.0] };
export function setSoldierGun(s, w) {
  const u = s.userData; if (u.gunId === w) return;
  if (u.gun) u.gunHolder.remove(u.gun);
  u.gun = gunMesh(w); u.gunHolder.add(u.gun); u.gunId = w;
  u.gripR = new THREE.Vector3(0, -0.04, 0.03);
  u.gripL = FOREGRIP[w] ? new THREE.Vector3(...FOREGRIP[w]) : null;
}

// two-bone IK: rotate upper/fore so the hand reaches `target` (torso space); elbow bends down and outward
function solveArm(arm, target, torso) {
  const L1 = arm.upper.userData.len, L2 = arm.fore.userData.len + 0.05;
  const sp = arm.sh.position;
  const to = _v1.copy(target).sub(sp); let d = to.length();
  d = Math.min(d, L1 + L2 - 1e-3);
  const dir = to.normalize();
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const a = Math.acos(cosA);
  const pole = _v2.set(arm.side * 0.6, -1, 0.15).normalize();
  const bendAxis = new THREE.Vector3().crossVectors(dir, pole).normalize();
  const upperDir = dir.clone().applyAxisAngle(bendAxis, -a);
  arm.upper.quaternion.setFromUnitVectors(DOWN, upperDir);
  const elbow = upperDir.clone().multiplyScalar(L1);
  const foreDir = dir.clone().multiplyScalar(d).sub(elbow).normalize();
  const local = foreDir.applyQuaternion(_q.copy(arm.upper.quaternion).invert());
  arm.fore.quaternion.setFromUnitVectors(DOWN, local);
}

export function animateSoldier(s, dt, speed, crouch, pitch) {
  const u = s.userData;
  const k = Math.min(1, speed / 5);
  u.walk += dt * (3 + speed * 1.6) * (k > 0.05 ? 1 : 0);
  u.crouch = THREE.MathUtils.lerp(u.crouch, crouch ? 1 : 0, Math.min(1, dt * 12));
  const c = u.crouch;
  u.hips.position.y = 0.92 - c * 0.34 + Math.abs(Math.sin(u.walk)) * 0.03 * k;
  u.legs.forEach((l, i) => {
    const ph = u.walk + (i ? Math.PI : 0);
    const swing = Math.sin(ph) * 0.55 * k;                         // + = forward
    const lift = Math.max(0, Math.cos(ph)) * 0.9 * k;               // knee bends while the leg swings forward
    l.thigh.rotation.x = swing + c * (i ? 1.0 : 1.35);
    l.shin.rotation.x = -lift - c * (i ? 1.7 : 1.25);
  });
  u.torso.rotation.x = c * 0.2;
  u.torso.rotation.y = 0;
  u.head.rotation.x = -pitch * 0.5;
  // aim: the gun follows the view pitch, arms reach it
  u.gunHolder.rotation.x = pitch;
  u.gunHolder.updateMatrix();
  const gm = u.gunHolder.matrix;
  if (u.gripR) solveArm(u.arms[1], u.gripR.clone().applyMatrix4(gm), u.torso);
  const left = u.gripL ? u.gripL.clone().applyMatrix4(gm) : u.gripR.clone().applyMatrix4(gm).add(new THREE.Vector3(-0.06, -0.02, 0.02));
  solveArm(u.arms[0], left, u.torso);
}

let crateTex = null;
function makeCrateTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8a6a3f'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(60,40,20,${0.1 + Math.random() * 0.15})`; g.fillRect(0, i * 16 + Math.random() * 4, 128, 2); }
  g.strokeStyle = '#4d3820'; g.lineWidth = 10; g.strokeRect(5, 5, 118, 118);
  g.lineWidth = 8; g.beginPath(); g.moveTo(8, 8); g.lineTo(120, 120); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export function createCrate(sx, sy, sz) {
  crateTex = crateTex || makeCrateTexture();
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.9 }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function createSiteMarker(letter, r) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,90,40,0.85)'; g.lineWidth = 8; g.setLineDash([18, 12]);
  g.beginPath(); g.arc(128, 128, 118, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(255,90,40,0.75)'; g.font = 'bold 120px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(letter, 128, 136);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function createBomb() {
  const g = new THREE.Group();
  const b = box(0.36, 0.14, 0.26, 0x3b3b2e); b.position.y = 0.07; g.add(b);
  const panel = box(0.18, 0.02, 0.12, 0x111111); panel.position.set(-0.04, 0.15, 0); g.add(panel);
  for (let i = 0; i < 3; i++) { const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 8), new THREE.MeshStandardMaterial({ color: 0xa33 })); cyl.rotation.z = Math.PI / 2; cyl.position.set(0, 0.17, -0.09 + i * 0.09); g.add(cyl); }
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
  led.position.set(0.12, 0.17, 0); g.add(led);
  const light = new THREE.PointLight(0xff2020, 0, 5); light.position.set(0.12, 0.35, 0); g.add(light);
  g.userData = { led, light };
  return g;
}

export function makeLabel(text, color = '#7CFC9A') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(text, 128, 32);
  g.fillStyle = color; g.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.0, 0.25, 1); s.renderOrder = 999;
  return s;
}
