// Procedural low-poly models: soldiers, weapons, crates, bomb, site markers.
import * as THREE from 'three';

const TEAM_STYLE = {
  T: { shirt: 0x9a7b4f, pants: 0x4a4436, vest: 0x5b4a32, head: 0x2b2b2b, band: 0xc0392b, skin: 0xc8a07a },
  CT: { shirt: 0x2f4a6d, pants: 0x1f2a38, vest: 0x22313f, head: 0x1b2633, band: 0x3fa9f5, skin: 0xd2a982 },
};

const box = (w, h, d, color, rough = 0.9) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: rough }));
  m.castShadow = true;
  return m;
};

export function gunMesh(w, forView = false) {
  const g = new THREE.Group();
  const dark = 0x2c2f34, mid = 0x4a4e55, wood = 0x7a5530;
  const L = { pistol: 0.2, deagle: 0.26, smg: 0.42, shotgun: 0.75, rifle: 0.72, sniper: 0.95, knife: 0.22 }[w] || 0.4;
  if (w === 'knife') {
    const blade = box(0.025, 0.04, 0.2, 0xcfd3d6, 0.3); blade.position.z = -0.12; g.add(blade);
    const handle = box(0.03, 0.035, 0.1, 0x222222); handle.position.z = 0.02; g.add(handle);
  } else {
    const body = box(0.05, 0.08, L * 0.6, dark, 0.6); body.position.z = -L * 0.2; g.add(body);
    const barrel = box(0.025, 0.025, L * 0.5, mid, 0.5); barrel.position.set(0, 0.02, -L * 0.65); g.add(barrel);
    const grip = box(0.04, 0.1, 0.05, dark); grip.position.set(0, -0.07, 0.0); grip.rotation.x = -0.25; g.add(grip);
    if (L > 0.3) {
      const stock = box(0.045, 0.08, 0.2, w === 'shotgun' || w === 'sniper' ? wood : dark); stock.position.set(0, -0.01, 0.17); g.add(stock);
      const mag = box(0.035, 0.12, 0.05, mid); mag.position.set(0, -0.09, -L * 0.25); mag.rotation.x = 0.2; g.add(mag);
    }
    if (w === 'sniper') { const scope = box(0.04, 0.04, 0.26, 0x111111, 0.3); scope.position.set(0, 0.075, -0.2); g.add(scope); }
    if (w === 'shotgun') { const pump = box(0.05, 0.05, 0.18, wood); pump.position.set(0, -0.025, -L * 0.55); g.add(pump); }
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, -L * 0.9 - 0.02); muzzle.name = 'muzzle'; g.add(muzzle);
  }
  if (forView) g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.material.depthTest = true; } });
  return g;
}

export function createSoldier(team) {
  const s = TEAM_STYLE[team] || TEAM_STYLE.T;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.9; body.add(hips);
  const legL = new THREE.Group(), legR = new THREE.Group();
  for (const [leg, x] of [[legL, -0.11], [legR, 0.11]]) {
    leg.position.set(x, 0, 0);
    const m = box(0.16, 0.86, 0.18, s.pants); m.position.y = -0.43; leg.add(m);
    const boot = box(0.17, 0.1, 0.26, 0x1a1a1a); boot.position.set(0, -0.85, -0.04); leg.add(boot);
    hips.add(leg);
  }
  const torso = new THREE.Group(); torso.position.y = 0; hips.add(torso);
  const chest = box(0.44, 0.58, 0.26, s.shirt); chest.position.y = 0.3; torso.add(chest);
  const vest = box(0.47, 0.4, 0.3, s.vest); vest.position.y = 0.33; torso.add(vest);
  const head = new THREE.Group(); head.position.y = 0.72; torso.add(head);
  const skull = box(0.22, 0.25, 0.24, s.skin); head.add(skull);
  const helm = box(0.26, 0.12, 0.28, s.head); helm.position.y = 0.11; head.add(helm);
  const visor = box(0.2, 0.05, 0.02, 0x111111, 0.2); visor.position.set(0, 0.03, -0.125); head.add(visor);
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.29, 0.52, 0); armR.position.set(0.29, 0.52, 0);
  for (const arm of [armL, armR]) { const a = box(0.12, 0.55, 0.13, s.shirt); a.position.y = -0.25; arm.add(a); const band = box(0.13, 0.06, 0.14, s.band); band.position.y = -0.08; arm.add(band); torso.add(arm); }
  armR.rotation.x = -1.2; armL.rotation.set(-1.3, 0, 0.5);
  const gunHolder = new THREE.Group(); gunHolder.position.set(0.08, 0.32, -0.42); torso.add(gunHolder);
  const pack = box(0.3, 0.3, 0.14, 0x7a1f1f); pack.position.set(0, 0.35, 0.22); pack.visible = false; torso.add(pack);
  root.userData = { body, hips, torso, head, legL, legR, armL, armR, gunHolder, pack, gun: null, gunId: null, walk: 0 };
  return root;
}

export function setSoldierGun(s, w) {
  const u = s.userData; if (u.gunId === w) return;
  if (u.gun) u.gunHolder.remove(u.gun);
  u.gun = gunMesh(w); u.gunHolder.add(u.gun); u.gunId = w;
}

export function animateSoldier(s, dt, speed, crouch, pitch) {
  const u = s.userData;
  u.walk += dt * speed * 2.2;
  const sw = Math.sin(u.walk) * Math.min(1, speed / 4) * 0.7;
  u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
  const c = crouch ? 1 : 0;
  u.crouch = THREE.MathUtils.lerp(u.crouch ?? 0, c, Math.min(1, dt * 12));
  u.hips.position.y = 0.9 - u.crouch * 0.38;
  u.legL.rotation.x += u.crouch * -0.9; u.legR.rotation.x += u.crouch * -0.6;
  u.torso.rotation.x = -pitch * 0.5 + u.crouch * 0.15;
  u.head.rotation.x = -pitch * 0.4;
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
