// Thesis Strike: browser client.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { GAME, PLAYER, WEAPONS, SHOP, MAP, NADES, inSite } from '/shared/config.js';
import * as SFX from './audio.js';
import { createSoldier, setSoldierGun, animateSoldier, gunMesh, grenadeMesh, createSiteMarker, createBomb, makeLabel } from './models.js';
import { createSky, createTrees } from './scenery.js';
import { texturedMaterial } from './textures.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;
const nowS = () => performance.now() / 1000;

// ---------------------------------------------------------------- settings
const settings = {
  sens: +(localStorage.getItem('sens') ?? 1),
  vol: +(localStorage.getItem('vol') ?? 0.6),
  quality: localStorage.getItem('quality') || 'medium',
};
settings.shadows = settings.quality !== 'low';
for (const [a, b] of [['sens', 'sens2'], ['vol', 'vol2']]) {
  for (const id of [a, b]) {
    $(id).value = settings[a];
    $(id).addEventListener('input', e => {
      settings[a] = +e.target.value; localStorage.setItem(a, settings[a]);
      $(a).value = $(b).value = settings[a];
      if (a === 'vol') SFX.setVolume(settings.vol);
    });
  }
}
$('quality').value = settings.quality;
$('quality').addEventListener('change', e => { localStorage.setItem('quality', e.target.value); location.reload(); });
$('name').value = localStorage.getItem('name') || '';
const urlRoom = new URLSearchParams(location.search).get('room');
$('room').value = urlRoom || localStorage.getItem('room') || '';

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(settings.quality === 'low' ? 0.75 : settings.quality === 'high' ? Math.min(devicePixelRatio, 1.5) : 1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = settings.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
const SKY = 0xcfe4f5;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 120, 520);
createSky(scene);
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 2000);
camera.rotation.order = 'YXZ';
scene.add(camera);

const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6c7a4a, 1.25); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe9c8, 2.8);
sun.position.set(-40, 80, 30); sun.target.position.set(-20, 0, -8);
sun.castShadow = settings.shadows;
sun.shadow.mapSize.setScalar(settings.quality === 'high' ? 2048 : 1024);
Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 220 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

// viewmodel scene (drawn on top, never clips into walls)
const viewScene = new THREE.Scene();
const viewCam = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.01, 10);
viewScene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.8));
const vlight = new THREE.DirectionalLight(0xffffff, 1.5); vlight.position.set(1, 2, 1); viewScene.add(vlight);
const viewRoot = new THREE.Group(); viewScene.add(viewRoot);
{ // reflections so metal parts read as metal
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  viewScene.environment = env; scene.environment = env; scene.environmentIntensity = 0.6;
}
const flashLight = new THREE.PointLight(0xffc070, 0, 8); scene.add(flashLight);
const muzzleFlash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.95 }));
muzzleFlash.scale.set(1, 1, 2.5); muzzleFlash.visible = false; viewScene.add(muzzleFlash);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = viewCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix(); viewCam.updateProjectionMatrix();
});

// ---------------------------------------------------------------- map
const colliders = [];   // BVH meshes for movement
const shootables = [];  // BVH meshes for bullets (no glass)
let mapLoaded = false, radarBg = null;
const sitePos = {};

function geoOf(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', o.geometry.attributes.position.clone());
  if (o.geometry.index) g.setIndex(o.geometry.index.clone());
  else g.setIndex([...Array(g.attributes.position.count).keys()]);
  g.applyMatrix4(o.matrixWorld);
  return g;
}
function bvhMesh(geos) {
  const g = mergeGeometries(geos);
  g.boundsTree = new MeshBVH(g);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}
const rc = new THREE.Raycaster(); rc.firstHitOnly = true;
function castFirst(meshes, origin, dir, far) {
  rc.set(origin, dir); rc.far = far;
  let best = null;
  for (const m of meshes) { const h = rc.intersectObject(m)[0]; if (h && (!best || h.distance < best.distance)) best = h; }
  return best;
}
function groundY(x, z, fromY = 2.5) {
  const h = castFirst(colliders, new V3(x, fromY, z), new V3(0, -1, 0), 20);
  return h ? h.point.y : 0;
}

async function loadMap() {
  const gltf = await new GLTFLoader().loadAsync('map.glb', e => {
    if (e.total) $('loadStatus').textContent = `Loading map… ${Math.round(e.loaded / e.total * 100)}%`;
  });
  $('loadStatus').textContent = 'Building collision…';
  await new Promise(r => setTimeout(r, 30));
  const map = gltf.scene;
  map.updateMatrixWorld(true);
  const all = [], opaque = [];
  map.traverse(o => {
    if (!o.isMesh) return;
    o.material = texturedMaterial(o.material);
    if (o.material.transparent) { o.renderOrder = 2; }
    else { o.castShadow = true; o.receiveShadow = true; }
    const g = geoOf(o); all.push(g); if (!o.material.transparent) opaque.push(g);
  });
  scene.add(map);
  const mapCol = bvhMesh(all); colliders.push(mapCol);
  shootables.push(bvhMesh(opaque));

  const crateGeos = [];
  // boundary barriers (visual cue; movement is clamped)
  const b = MAP.bounds, barMat = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.95 });
  const stripe = new THREE.MeshBasicMaterial({ color: 0xd04a2a });
  const wall = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1), cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 1.1, 0.5), barMat); m.position.set(cx, 0.55, cz); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    m.castShadow = m.receiveShadow = true; scene.add(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.52), stripe); s.position.set(cx, 0.85, cz); s.rotation.copy(m.rotation); scene.add(s);
    m.updateMatrixWorld(); crateGeos.push(geoOf(m));
  };
  wall(b.minX, b.minZ, b.maxX, b.minZ); wall(b.maxX, b.minZ, b.maxX, b.maxZ); wall(b.maxX, b.maxZ, b.minX, b.maxZ); wall(b.minX, b.maxZ, b.minX, b.minZ);
  // low-poly trees & bushes on open ground (same layout for every player)
  const avoid = [...MAP.spawns.T, ...MAP.spawns.CT].map(([x, z]) => [x, z, 3.5]).concat(Object.values(MAP.sites).filter(s => s.y < 2).map(s => [s.x, s.z, s.r + 1]));
  const up = new V3(0, 1, 0), down = new V3(0, -1, 0);
  const isOpen = (x, z) => {
    for (const [dx, dz] of [[0, 0], [2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]]) {
      const h = castFirst([mapCol], new V3(x + dx, 60, z + dz), down, 80);
      if (!h || h.point.y > 0.4) return false;
    }
    return !castFirst([mapCol], new V3(x, 0.5, z), up, 40);
  };
  const trees = createTrees(scene, { bounds: MAP.bounds, isOpen, avoid });
  for (const g of trees.collisionGeos) { const gg = new THREE.BufferGeometry(); gg.setAttribute('position', g.attributes.position); gg.setIndex(g.index); crateGeos.push(gg); }
  const props = bvhMesh(crateGeos); colliders.push(props); shootables.push(props);

  for (const [k, s] of Object.entries(MAP.sites)) {
    const y = groundY(s.x, s.z, s.y + 2.5);
    const m = createSiteMarker(k, s.r); m.position.set(s.x, y + 0.03, s.z); scene.add(m);
    sitePos[k] = new V3(s.x, y, s.z);
  }
  buildRadar();
  mapLoaded = true;
  $('loadStatus').textContent = 'Ready. Pick a team to join.';
}

function buildRadar() {
  const b = MAP.bounds, S = 512;
  const w = b.maxX - b.minX, h = b.maxZ - b.minZ, m = Math.max(w, h);
  const cam = new THREE.OrthographicCamera(-m / 2, m / 2, m / 2, -m / 2, 1, 200);
  cam.position.set((b.minX + b.maxX) / 2, 120, (b.minZ + b.maxZ) / 2); cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z);
  const rt = new THREE.WebGLRenderTarget(S, S);
  const fog = scene.fog; scene.fog = null;
  renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null);
  scene.fog = fog;
  const px = new Uint8Array(S * S * 4); renderer.readRenderTargetPixels(rt, 0, 0, S, S, px);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const si = ((S - 1 - y) * S + x) * 4, di = (y * S + x) * 4;
    img.data[di] = px[si] * 0.75; img.data[di + 1] = px[si + 1] * 0.75; img.data[di + 2] = px[si + 2] * 0.75; img.data[di + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  rt.dispose();
  radarBg = { canvas: c, cx: cam.position.x, cz: cam.position.z, m };
}

// ---------------------------------------------------------------- local player state
const me = {
  id: 0, team: 'SPEC', alive: false, hp: 100, armor: 0, money: 0, inv: { primary: null, secondary: 'pistol', kit: false },
  pos: new V3(-20, 2, 0), vel: new V3(), onGround: false, crouch: false, crouchAmt: 0, yaw: 0, pitch: 0,
  weapon: 'knife', lastWeapon: 'pistol', ammo: {}, reloadEnd: 0, deployEnd: 0, nextFire: 0, shotsFired: 0, lastShot: 0,
  recoil: 0, recoilYaw: 0, scoped: 0, bomb: false, action: null, actionStart: 0, stepAcc: 0, wasOnGround: true,
};
window.__game = { me, get remotes() { return remotes; }, get phase() { return game.phase; }, get game() { return game; }, fire() { fireQueued = true; }, equip(id) { equipId(id); }, buy(id) { buy(id); }, reload() { startReload(); }, get nades() { return nades; }, get smokes() { return smokes; }, key(code, down) { keys[code] = down; if (code === 'KeyE') down ? startAction() : stopAction(); } };

const keys = {};
let pointerLocked = false, chatOpen = false, buyOpen = false, menuOpen = true, fireHeld = false, fireQueued = false;

// ---------------------------------------------------------------- input
addEventListener('keydown', e => {
  if (chatOpen) {
    if (e.code === 'Enter') { const t = $('chatInput').value.trim(); if (t) send({ type: 'chat', text: t }); closeChat(); }
    else if (e.code === 'Escape') closeChat();
    return;
  }
  if (menuOpen && !buyOpen) return;
  if (e.code === 'Tab') { e.preventDefault(); $('scoreboard').classList.remove('hidden'); renderScoreboard(); return; }
  if (buyOpen) {
    if (e.code === 'KeyB' || e.code === 'Escape') closeBuy();
    const n = parseInt(e.key); if (n >= 1 && n <= SHOP.length) buy(SHOP[n - 1].id);
    return;
  }
  keys[e.code] = true;
  switch (e.code) {
    case 'Digit1': equip('primary'); break;
    case 'Digit2': equip('secondary'); break;
    case 'Digit3': equip('knife'); break;
    case 'Digit4': cycleNade(); break;
    case 'KeyQ': equipId(me.lastWeapon); break;
    case 'KeyR': startReload(); break;
    case 'KeyB': openBuy(); break;
    case 'KeyG': send({ type: 'drop' }); break;
    case 'KeyM': openTeamMenu(); break;
    case 'KeyE': startAction(); break;
    case 'Enter': case 'KeyY': e.preventDefault(); openChat(); break;
    case 'Space': e.preventDefault(); break;
  }
  if (e.code === 'ControlLeft' || e.code === 'KeyC') e.preventDefault();
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Tab') $('scoreboard').classList.add('hidden');
  if (e.code === 'KeyE') stopAction();
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; fireHeld = false; stopAction(); });
canvas.addEventListener('mousedown', e => {
  if (!pointerLocked) { if (!menuOpen) lock(); return; }
  if (e.button === 0) { fireHeld = true; fireQueued = true; }
  if (e.button === 2) { if (WEAPONS[me.weapon]?.nade) { fireQueued = true; lobThrow = true; } else toggleScope(); }
});
addEventListener('mouseup', e => { if (e.button === 0) { fireHeld = false; } });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => {
  if (!pointerLocked) return;
  const order = ['primary', 'secondary', 'knife', 'nade'].filter(s => (s !== 'primary' || me.inv.primary) && (s !== 'nade' || nadeList().length));
  const cur = order.indexOf(slotOf(me.weapon));
  equip(order[(cur + (e.deltaY > 0 ? 1 : -1) + order.length) % order.length]);
});
addEventListener('mousemove', e => {
  if (!pointerLocked) return;
  const k = 0.0022 * settings.sens * (camera.fov / 80);
  if (!spectating()) {
    me.yaw -= e.movementX * k;
    me.pitch = clamp(me.pitch - e.movementY * k, -1.55, 1.55);
  } else { freeCam.yaw -= e.movementX * k; freeCam.pitch = clamp(freeCam.pitch - e.movementY * k, -1.55, 1.55); }
});
function lock() { canvas.requestPointerLock?.()?.catch?.(() => {}); }
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (pointerLocked) { $('pause').classList.add('hidden'); menuOpen = false; }
  else if (!buyOpen && !chatOpen && $('teamMenu').classList.contains('hidden') && connected) {
    $('inviteUrl').textContent = inviteUrl(); $('pause').classList.remove('hidden'); menuOpen = true; fireHeld = false;
  }
});
$('resume').onclick = () => { $('pause').classList.add('hidden'); menuOpen = false; lock(); };
for (const b of document.querySelectorAll('#botPanel button')) b.onclick = () => send({ type: b.dataset.bot === 'add' ? 'addBot' : 'removeBot', team: b.dataset.team });
$('pauseTeam').onclick = () => { $('pause').classList.add('hidden'); openTeamMenu(); };

function openChat() { chatOpen = true; $('chat').classList.add('open'); $('chatInput').classList.remove('hidden'); $('chatInput').value = ''; setTimeout(() => $('chatInput').focus(), 0); for (const k in keys) keys[k] = false; }
function closeChat() { chatOpen = false; $('chat').classList.remove('open'); $('chatInput').classList.add('hidden'); $('chatInput').blur(); canvas.focus(); }
function openTeamMenu() { menuOpen = true; document.exitPointerLock(); $('teamMenu').classList.remove('hidden'); }
for (const b of document.querySelectorAll('#teamMenu button')) b.onclick = () => { send({ type: 'team', team: b.dataset.team }); $('teamMenu').classList.add('hidden'); menuOpen = false; lock(); };

// ---------------------------------------------------------------- buy menu
function canBuyNow() { return me.alive && (game.phase === 'warmup' || game.phase === 'over' || (['freeze', 'live'].includes(game.phase) && game.buyLeft > 0)); }
function openBuy() {
  if (!canBuyNow()) { showInfo(me.alive ? 'Buy time is over' : 'You can only buy while alive'); return; }
  buyOpen = true; menuOpen = true; document.exitPointerLock(); renderBuy(); $('buy').classList.remove('hidden');
}
function closeBuy() { buyOpen = false; menuOpen = false; $('buy').classList.add('hidden'); lock(); }
function renderBuy() {
  $('buyMoney').textContent = `· $${me.money}${game.phase === 'warmup' ? ' (warmup: free)' : ''}`;
  const list = $('buyList'); list.innerHTML = '';
  SHOP.forEach((s, i) => {
    if (s.team && s.team !== me.team) return;
    const price = s.price ?? WEAPONS[s.id].price;
    const owned = s.id === 'armor' ? me.armor >= 100 : s.id === 'kit' ? me.inv.kit : WEAPONS[s.id]?.nade ? (me.inv.nades?.[s.id] || 0) >= WEAPONS[s.id].max : (me.inv.primary === s.id || me.inv.secondary === s.id);
    const b = document.createElement('button');
    b.innerHTML = `<span><span class="k">${i + 1}</span>${s.label}</span><span class="p">$${price}</span>`;
    if (owned) b.classList.add('owned');
    b.disabled = game.phase !== 'warmup' && price > me.money;
    b.onclick = () => buy(s.id);
    list.appendChild(b);
  });
}
function buy(id) { send({ type: 'buy', item: id }); }

// ---------------------------------------------------------------- weapons
const slotOf = w => (w === 'knife' ? 'knife' : WEAPONS[w]?.nade ? 'nade' : WEAPONS[w]?.slot === 1 ? 'primary' : 'secondary');
let lobThrow = false;
const nadeList = () => NADES.filter(k => (me.inv.nades?.[k] || 0) > 0);
function cycleNade() {
  const l = nadeList(); if (!l.length) return;
  const i = l.indexOf(me.weapon);
  equipId(l[(i + 1) % l.length]);
}
function equip(slot) {
  if (slot === 'nade') return cycleNade();
  const id = slot === 'knife' ? 'knife' : me.inv[slot];
  if (id) equipId(id);
}
function hasWeapon(id) { return id === 'knife' || id === me.inv.primary || id === me.inv.secondary || (WEAPONS[id]?.nade && me.inv.nades?.[id] > 0); }
function equipId(id) {
  if (!id || id === me.weapon || !me.alive) return;
  if (!hasWeapon(id)) return;
  if (!WEAPONS[me.weapon]?.nade && me.weapon) me.lastWeapon = me.weapon;
  me.weapon = id;
  if (WEAPONS[id].nade) SFX.play('pin');
  me.reloadEnd = 0; me.deployEnd = nowS() + (id === 'knife' ? 0.25 : 0.55); me.scoped = 0; me.shotsFired = 0;
  buildViewModel();
}
function refillAmmo() { for (const [id, w] of Object.entries(WEAPONS)) me.ammo[id] = { mag: w.mag, reserve: w.reserve }; }
function startReload() {
  const w = WEAPONS[me.weapon], a = me.ammo[me.weapon];
  if (!w || !me.alive || w.melee || w.nade || me.reloadEnd || !a || a.mag >= w.mag || a.reserve <= 0) return;
  me.reloadEnd = nowS() + w.reload; me.reloadStart = nowS(); me.reloadSfx = 0; me.scoped = 0;
}
function finishReload() {
  const w = WEAPONS[me.weapon], a = me.ammo[me.weapon];
  const n = Math.min(w.mag - a.mag, a.reserve); a.mag += n; a.reserve -= n; me.reloadEnd = 0;
}
function toggleScope() {
  if (!WEAPONS[me.weapon]?.scope || me.reloadEnd) return;
  me.scoped = (me.scoped + 1) % 3;
}

const viewModel = { gun: null, kick: 0, bob: 0, pose: null };
// where each weapon sits in front of the camera: [x, y, z] and rotation [x, y, z]
const VM_POSE = {
  knife: { p: [0.2, -0.2, -0.36], r: [0, 0.05, -0.12] },
  he: { p: [0.16, -0.17, -0.32], r: [0, 0, 0] }, flash: { p: [0.16, -0.17, -0.32], r: [0, 0, 0] }, smoke: { p: [0.16, -0.17, -0.32], r: [0, 0, 0] },
  pistol: { p: [0.14, -0.15, -0.38], r: [0, 0.02, 0] },
  deagle: { p: [0.14, -0.16, -0.39], r: [0, 0.02, 0] },
  smg: { p: [0.14, -0.16, -0.32], r: [0, 0.03, 0] },
  shotgun: { p: [0.15, -0.165, -0.28], r: [0, 0.03, 0] },
  rifle: { p: [0.15, -0.165, -0.3], r: [0, 0.03, 0] },
  sniper: { p: [0.15, -0.17, -0.28], r: [0, 0.03, 0] },
};
function limb(g, from, to, size, color) {
  const a = new V3(...from), b = new V3(...to), len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, len), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b); g.add(m); return m;
}
function buildViewModel() {
  if (viewModel.gun) viewRoot.remove(viewModel.gun);
  if (!me.weapon || !WEAPONS[me.weapon]) return;
  const g = new THREE.Group();
  const gun = gunMesh(me.weapon, true); g.add(gun);
  const sleeve = me.team === 'CT' ? 0x2f4a6d : 0x9a7b4f, glove = 0x2a2723;
  const knife = me.weapon === 'knife', nade = !!WEAPONS[me.weapon].nade;
  // knife is held upright: handle in the fist, blade pointing up and slightly forward
  if (knife) gun.rotation.x = 1.3;
  // right hand wraps the grip, forearm runs back to the lower right of the screen
  const grip = knife || nade ? [0, 0, 0] : [0, -0.035, 0.02];
  const hand = new THREE.Mesh(new THREE.BoxGeometry(knife ? 0.045 : 0.04, knife ? 0.075 : 0.05, knife ? 0.05 : 0.065), new THREE.MeshStandardMaterial({ color: glove, roughness: 0.9 }));
  hand.position.set(...grip); if (nade) hand.position.set(0.01, -0.035, 0.01); g.add(hand);
  limb(g, [grip[0] + 0.01, grip[1] - 0.03, grip[2] + 0.03], [0.07, -0.2, 0.3], 0.05, sleeve);
  // left hand supports two-handed weapons
  const fore = { smg: [0, -0.04, -0.2], shotgun: [0, 0.005, -0.3], rifle: [0, 0.01, -0.33], sniper: [0, -0.01, -0.25], pistol: [-0.005, -0.04, 0.0], deagle: [-0.005, -0.04, 0.0] }[me.weapon];
  viewModel.lh = null;
  if (fore) {
    const lg = new THREE.Group(); lg.position.set(fore[0] - 0.02, fore[1] - 0.02, fore[2]); g.add(lg);
    const lh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.07), new THREE.MeshStandardMaterial({ color: glove, roughness: 0.9 })); lg.add(lh);
    limb(lg, [-0.01, -0.02, 0.03], [-0.18 - fore[0], -0.22 - fore[1], 0.2 - fore[2]], 0.05, sleeve);
    viewModel.lh = lg; viewModel.lhHome = lg.position.clone();
  }
  viewRoot.add(g); viewModel.gun = g; viewModel.muzzle = gun.getObjectByName('muzzle');
  viewModel.mag = gun.getObjectByName('mag'); viewModel.magDropped = false;
  viewModel.pose = VM_POSE[me.weapon] || VM_POSE.pistol;
}

// effects pools
const tracers = [], impacts = [], puffs = [];
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.85 });
function addTracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a, b]);
  const l = new THREE.Line(g, tracerMat); scene.add(l); tracers.push({ obj: l, t: 0.06 });
}
const decalGeo = new THREE.CircleGeometry(0.045, 8), decalMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false });
function addImpact(hit) {
  const d = new THREE.Mesh(decalGeo, decalMat);
  const n = hit.face ? hit.face.normal.clone() : new V3(0, 1, 0);
  if (n.dot(rc.ray.direction) > 0) n.negate();
  d.position.copy(hit.point).addScaledVector(n, 0.01); d.lookAt(d.position.clone().add(n));
  scene.add(d); impacts.push(d);
  if (impacts.length > 80) scene.remove(impacts.shift());
  addPuff(hit.point, 0xbbb2a0, 0.15);
}
const puffGeo = new THREE.SphereGeometry(1, 6, 6);
function addPuff(p, color, size, life = 0.25) {
  const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  m.position.copy(p); m.scale.setScalar(size * 0.3); scene.add(m); puffs.push({ obj: m, t: life, life, size });
}

function randomCone(dir, spread) {
  if (spread <= 0) return dir.clone();
  const r = spread * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
  const up = Math.abs(dir.y) > 0.99 ? new V3(1, 0, 0) : new V3(0, 1, 0);
  const u = new V3().crossVectors(dir, up).normalize(), v = new V3().crossVectors(u, dir).normalize();
  return dir.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
}

const _ray = new THREE.Ray(), _box = new THREE.Box3(), _sph = new THREE.Sphere(), _tmp = new V3();
function hitPlayers(origin, dir, maxDist) {
  _ray.set(origin, dir);
  let best = null;
  for (const r of remotes.values()) {
    if (!r.alive || r.team === me.team || r.team === 'SPEC' || !r.model.visible) continue;
    const p = r.model.position, H = r.crouch ? 1.3 : 1.8, k = H / 1.8;
    const zones = [
      ['head', () => { _sph.set(_tmp.set(p.x, p.y + H - 0.14, p.z), 0.17); return _ray.intersectSphere(_sph, new V3()); }],
      ['body', () => { _box.min.set(p.x - 0.26, p.y + 0.86 * k, p.z - 0.26); _box.max.set(p.x + 0.26, p.y + H - 0.3, p.z + 0.26); return _ray.intersectBox(_box, new V3()); }],
      ['legs', () => { _box.min.set(p.x - 0.22, p.y, p.z - 0.22); _box.max.set(p.x + 0.22, p.y + 0.86 * k, p.z + 0.22); return _ray.intersectBox(_box, new V3()); }],
    ];
    for (const [zone, f] of zones) {
      const pt = f(); if (!pt) continue;
      const d = pt.distanceTo(origin);
      if (d < maxDist && (!best || d < best.dist)) best = { id: r.id, zone, dist: d, point: pt, r };
    }
  }
  return best;
}

function tryFire() {
  const t = nowS();
  const w = WEAPONS[me.weapon];
  if (!me.alive || game.phase === 'freeze' || t < me.deployEnd || me.reloadEnd || me.action) return;
  if (!fireHeld && !fireQueued) return;
  if (!w.auto && !fireQueued) return;
  if (t < me.nextFire) return;
  if (w.nade) {
    // throw on release of the button (hold to cook the wind-up), right button = short lob
    if (fireHeld && !lobThrow) return;
    fireQueued = false; throwNade(lobThrow); lobThrow = false; me.nextFire = t + 0.8; return;
  }
  fireQueued = false;
  const a = me.ammo[me.weapon];
  if (!w.melee) {
    if (a.mag <= 0) { SFX.play('empty'); me.nextFire = t + 0.25; if (a.reserve > 0) startReload(); return; }
    a.mag--;
  }
  me.nextFire = t + w.rate;
  if (t - me.lastShot > w.rate * 2.2) me.shotsFired = 0;
  me.lastShot = t;

  const origin = camera.getWorldPosition(new V3());
  const fwd = camera.getWorldDirection(new V3());
  const hSpeed = Math.hypot(me.vel.x, me.vel.z);
  let spread = w.scope && me.scoped ? w.scopedSpread : w.spread;
  spread += w.moveSpread * Math.min(1, hSpeed / (PLAYER.runSpeed * 0.6)) + (me.onGround ? 0 : 0.1);
  if (me.crouch && me.onGround) spread *= 0.75;
  if (w.auto) spread += Math.min(me.shotsFired, 12) * w.recoil * 0.25;

  const hits = []; let end = null;
  const pellets = w.pellets || 1;
  for (let i = 0; i < pellets; i++) {
    const dir = randomCone(fwd, spread);
    const wall = castFirst(shootables, origin, dir, w.range);
    const wallDist = wall ? wall.distance : w.range;
    const ph = hitPlayers(origin, dir, wallDist);
    let pt;
    if (ph) {
      pt = ph.point;
      const back = w.melee && Math.abs(angleDiff(ph.r.yaw, me.yaw)) < 1.0;
      hits.push({ id: ph.id, zone: ph.zone, back });
      addPuff(pt, 0xaa1111, 0.25, 0.3);
    } else if (wall) { pt = wall.point; if (!w.melee) addImpact(wall); else SFX.play('impact'); }
    else pt = origin.clone().addScaledVector(dir, w.range);
    if (!end) end = pt;
    if (!w.melee && (i === 0 || pellets > 1) && i < 4) {
      const mz = viewMuzzleWorld();
      addTracer(mz, pt);
    }
  }
  send({ type: 'shoot', w: me.weapon, o: r2(origin), e: r2(end), hits });
  SFX.play(w.melee ? 'knife' : 'shot', null, { w: me.weapon });
  me.shotsFired++;
  // recoil
  if (!w.melee) {
    me.recoil += w.recoil * (w.auto ? (me.shotsFired < 4 ? 0.7 : 1.1) : 1.6);
    me.recoilYaw += (Math.random() - 0.5) * w.recoil * (me.shotsFired > 6 ? 1.6 : 0.5);
    viewModel.kick = 1; flashLight.intensity = 6; muzzleFlash.visible = true;
    muzzleFlash.rotation.z = Math.random() * 6;
    if (viewModel.muzzle) viewModel.muzzle.getWorldPosition(muzzleFlash.position);
    setTimeout(() => { muzzleFlash.visible = false; }, 40);
  } else viewModel.kick = 0.6;
  if (a && a.mag === 0 && a.reserve > 0 && !w.melee) setTimeout(startReload, 250);
}
const r2 = v => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];
function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
function viewMuzzleWorld() {
  // approximate world-space muzzle: slightly right/below the camera
  const v = new V3(0.18, -0.15, -0.6).applyQuaternion(camera.quaternion);
  return camera.getWorldPosition(new V3()).add(v);
}

// ---------------------------------------------------------------- plant / defuse
function canPlant() { return me.alive && me.bomb && game.phase === 'live' && me.onGround && !!inSite(me.pos.x, me.pos.y, me.pos.z); }
function canDefuse() { return me.alive && me.team === 'CT' && game.phase === 'planted' && game.bomb && new V3(...game.bomb.p).distanceTo(me.pos) < 2.0; }
function startAction() {
  if (me.action) return;
  if (canPlant()) { me.action = 'plant'; me.actionStart = nowS(); send({ type: 'plantStart' }); SFX.play('plant'); equipId(me.inv.secondary); }
  else if (canDefuse()) { me.action = 'defuse'; me.actionStart = nowS(); send({ type: 'defuseStart' }); SFX.play('defuse'); }
}
function stopAction() {
  if (!me.action) return;
  send({ type: me.action === 'plant' ? 'plantCancel' : 'defuseCancel' });
  me.action = null; $('progress').classList.add('hidden');
}

// ---------------------------------------------------------------- physics
const seg = new THREE.Line3(), sbox = new THREE.Box3(), triPt = new V3(), capPt = new V3(), seg0 = new V3();
function playerHeight() { return THREE.MathUtils.lerp(PLAYER.height, PLAYER.crouchHeight, me.crouchAmt); }
function capsuleCollide(segment, r) {
  for (const col of colliders) {
    sbox.makeEmpty(); sbox.expandByPoint(segment.start); sbox.expandByPoint(segment.end);
    sbox.min.addScalar(-r); sbox.max.addScalar(r);
    col.geometry.boundsTree.shapecast({
      intersectsBounds: b => b.intersectsBox(sbox),
      intersectsTriangle: tri => {
        const d = tri.closestPointToSegment(segment, triPt, capPt);
        if (d < r && d > 1e-6) {
          const depth = r - d, dir = capPt.sub(triPt).normalize();
          segment.start.addScaledVector(dir, depth); segment.end.addScaledVector(dir, depth);
        }
      },
    });
  }
}
function canStand() {
  const r = PLAYER.radius - 0.03;
  const s = new THREE.Line3(new V3(me.pos.x, me.pos.y + PLAYER.crouchHeight - r, me.pos.z), new V3(me.pos.x, me.pos.y + PLAYER.height - r, me.pos.z));
  let blocked = false;
  for (const col of colliders) {
    sbox.makeEmpty(); sbox.expandByPoint(s.start); sbox.expandByPoint(s.end); sbox.min.addScalar(-r); sbox.max.addScalar(r);
    col.geometry.boundsTree.shapecast({ intersectsBounds: b => b.intersectsBox(sbox), intersectsTriangle: tri => { if (tri.closestPointToSegment(s, triPt, capPt) < r) { blocked = true; return true; } } });
  }
  return !blocked;
}
function physicsStep(dt, wish) {
  const w = WEAPONS[me.weapon];
  let speed = PLAYER.runSpeed * (w?.speed ?? 1) * (me.scoped ? 0.55 : 1);
  if (keys.ShiftLeft || keys.ShiftRight) speed *= PLAYER.walkMul;
  if (me.crouch) speed *= PLAYER.crouchMul;
  const accel = me.onGround ? 11 : 1.8;
  const f = Math.min(1, accel * dt);
  me.vel.x += (wish.x * speed - me.vel.x) * f;
  me.vel.z += (wish.z * speed - me.vel.z) * f;
  me.vel.y = Math.max(-30, me.vel.y - PLAYER.gravity * dt);
  me.pos.addScaledVector(me.vel, dt);
  const r = PLAYER.radius, h = playerHeight();
  seg.start.set(me.pos.x, me.pos.y + r, me.pos.z); seg.end.set(me.pos.x, me.pos.y + h - r, me.pos.z);
  seg0.copy(seg.start);
  capsuleCollide(seg, r);
  const delta = seg.start.clone().sub(seg0);
  me.onGround = delta.y > Math.abs(dt * me.vel.y * 0.25);
  const off = Math.max(0, delta.length() - 1e-5);
  delta.normalize().multiplyScalar(off);
  me.pos.add(delta);
  if (!me.onGround) { delta.normalize(); me.vel.addScaledVector(delta, -delta.dot(me.vel)); }
  else me.vel.y = 0;
  const b = MAP.bounds;
  me.pos.x = clamp(me.pos.x, b.minX + 0.6, b.maxX - 0.6); me.pos.z = clamp(me.pos.z, b.minZ + 0.6, b.maxZ - 0.6);
}
function updateLocal(dt) {
  if (!me.alive) return;
  const frozen = game.phase === 'freeze' || chatOpen || !!me.action;
  // crouch
  const wantCrouch = !chatOpen && (keys.ControlLeft || keys.KeyC || me.action === 'defuse' || me.action === 'plant');
  if (wantCrouch) me.crouch = true; else if (me.crouch && canStand()) me.crouch = false;
  me.crouchAmt = clamp(me.crouchAmt + (me.crouch ? 1 : -1) * dt * 8, 0, 1);
  // wish dir
  const wish = new V3();
  if (!frozen) {
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    if (keys.KeyW) { wish.x += fx; wish.z += fz; }
    if (keys.KeyS) { wish.x -= fx; wish.z -= fz; }
    if (keys.KeyD) { wish.x -= fz; wish.z += fx; }
    if (keys.KeyA) { wish.x += fz; wish.z -= fx; }
    if (wish.lengthSq() > 0) wish.normalize();
    if (keys.Space && me.onGround) { me.vel.y = PLAYER.jumpSpeed; me.onGround = false; }
  }
  const steps = 5;
  for (let i = 0; i < steps; i++) physicsStep(dt / steps, wish);
  // landing & footsteps
  if (me.onGround && !me.wasOnGround) SFX.play('land');
  me.wasOnGround = me.onGround;
  const hs = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround && hs > 3.6 && !me.crouch) { me.stepAcc += hs * dt; if (me.stepAcc > 2.4) { me.stepAcc = 0; SFX.play('step', null, { g: 0.18 }); } }
  // weapon timers
  if (me.reloadEnd && nowS() >= me.reloadEnd) finishReload();
  tryFire();
  // recoil recovery
  if (nowS() - me.lastShot > 0.12) { const k = Math.exp(-dt * 7); me.recoil *= k; me.recoilYaw *= k; }
  // action progress
  if (me.action) {
    const dur = me.action === 'plant' ? GAME.plantTime : (me.inv.kit ? GAME.defuseTimeKit : GAME.defuseTime);
    const p = (nowS() - me.actionStart) / dur;
    $('progress').classList.remove('hidden'); $('progressLabel').textContent = me.action === 'plant' ? 'Planting the charge…' : 'Defusing…';
    $('progressFill').style.width = `${Math.min(100, p * 100)}%`;
    if ((me.action === 'plant' && !canPlant() && game.phase !== 'planted') || (me.action === 'defuse' && !canDefuse())) stopAction();
    if (p > 1.4) stopAction();
  }
}

// ---------------------------------------------------------------- remote players
const remotes = new Map();
const corpses = [];
function getRemote(s) {
  let r = remotes.get(s.id);
  if (!r) {
    r = { id: s.id, buf: [], model: null, team: null, label: null, stepAcc: 0, lastPos: new V3(), speed: 0, yaw: 0, pitch: 0, crouch: false, alive: false, spotted: 0 };
    remotes.set(s.id, r);
  }
  if (r.team !== s.t) {
    if (r.model) scene.remove(r.model);
    r.team = s.t; r.model = createSoldier(s.t === 'CT' ? 'CT' : 'T'); r.model.userData.gunId = null; scene.add(r.model);
    r.model.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    r.label = null;
  }
  if (r.name !== s.n || !r.label) {
    r.name = s.n;
    if (r.label) r.model.remove(r.label);
    r.label = makeLabel(s.n, s.t === 'CT' ? '#8cc8ff' : '#ffc060'); r.label.position.y = 2.15; r.model.add(r.label);
  }
  return r;
}
function interpRemotes(dt) {
  const rt = performance.now() - 130;
  for (const r of remotes.values()) {
    const b = r.buf; if (!b.length) continue;
    while (b.length > 2 && b[1].t <= rt) b.shift();
    let a = b[0], c = b[1] || b[0];
    const k = c.t === a.t ? 1 : clamp((rt - a.t) / (c.t - a.t), 0, 1);
    const p = new V3(...a.p).lerp(new V3(...c.p), k);
    const prev = r.model.position.clone();
    r.model.position.copy(p);
    r.yaw = a.y + angleDiff(c.y, a.y) * k; r.pitch = a.x + (c.x - a.x) * k;
    r.model.rotation.y = r.yaw;
    r.crouch = !!c.c; r.alive = !!c.a;
    const sp = dt > 0 ? Math.hypot(p.x - prev.x, p.z - prev.z) / dt : 0;
    r.speed = THREE.MathUtils.lerp(r.speed, Math.min(sp, 8), 0.2);
    const isSpecTarget = spectating() && specTarget() === r;
    r.model.visible = r.alive && r.team !== 'SPEC' && !isSpecTarget;
    if (r.label) r.label.visible = r.team === me.team || me.team === 'SPEC';
    if (r.model.visible) {
      setSoldierGun(r.model, WEAPONS[c.w] ? c.w : 'pistol');
      r.model.userData.gunHolder.rotation.z = THREE.MathUtils.lerp(r.model.userData.gunHolder.rotation.z, c.rl ? 0.7 : 0, Math.min(1, dt * 10));
      if (c.rl && !r.wasRl) SFX.play('reload', [p.x, p.y + 1.2, p.z], { d: WEAPONS[c.w]?.reload || 2 });
      r.wasRl = !!c.rl;
      animateSoldier(r.model, dt, r.speed, r.crouch, r.pitch);
      r.model.userData.pack.visible = !!c.bm && (me.team === 'T' || me.team === 'SPEC');
      // footsteps
      if (r.speed > 3.6 && !c.wk && !r.crouch) { r.stepAcc += r.speed * dt; if (r.stepAcc > 2.4) { r.stepAcc = 0; SFX.play('step', [p.x, p.y, p.z], { g: 0.5 }); } }
    }
  }
}
function addCorpse(victimId, pos) {
  const r = remotes.get(victimId);
  const team = r ? r.team : me.team;
  const c = createSoldier(team === 'CT' ? 'CT' : 'T');
  c.position.set(...pos); c.rotation.y = r ? r.yaw : me.yaw;
  c.userData.fall = 0; scene.add(c); corpses.push(c);
}
function clearCorpses() { for (const c of corpses) scene.remove(c); corpses.length = 0; }

// ---------------------------------------------------------------- spectating
const freeCam = { pos: new V3(-20, 30, 50), yaw: 0, pitch: -0.5 };
let specIdx = 0;
function spectating() { return !me.alive; }
function specTarget() {
  if (me.team === 'SPEC') return null;
  const list = [...remotes.values()].filter(r => r.alive && r.team === me.team);
  if (!list.length) return null;
  return list[((specIdx % list.length) + list.length) % list.length];
}
canvas.addEventListener('mousedown', e => { if (spectating() && pointerLocked) specIdx += e.button === 2 ? -1 : 1; });

// ---------------------------------------------------------------- networking
let ws = null, connected = false, lastStateSend = 0, ping = 0;
const game = { phase: 'warmup', tl: 0, tlAt: 0, score: { T: 0, CT: 0 }, round: 0, bomb: null, players: [], buyLeft: 0 };
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function inviteUrl() { const r = $('room').value.trim() || 'main'; return `${location.origin}/?room=${encodeURIComponent(r)}`; }

function connect(team) {
  const name = $('name').value.trim() || `Player${Math.floor(Math.random() * 900 + 100)}`;
  const room = $('room').value.trim() || 'main';
  localStorage.setItem('name', name); localStorage.setItem('room', room);
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  let cid = sessionStorage.getItem('cid');
  if (!cid) { cid = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('cid', cid); }
  ws.onopen = () => { connected = true; send({ type: 'join', name, room, team: me.team !== 'SPEC' ? me.team : team, cid }); showCenter('', '', 0); };
  ws.onclose = () => {
    connected = false; me.alive = false;
    for (const r of remotes.values()) scene.remove(r.model); remotes.clear();
    showCenter('Connection lost', 'Reconnecting…', 999);
    setTimeout(() => connect(team), 2000);
  };
  ws.onmessage = e => onMsg(JSON.parse(e.data));
}
setInterval(() => send({ type: 'ping', t: performance.now() }), 2000);
setInterval(() => {
  if (!me.alive) return;
  send({ type: 'state', p: r2(me.pos), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), c: me.crouch ? 1 : 0, w: me.weapon, mv: Math.hypot(me.vel.x, me.vel.z) > 0.5 ? 1 : 0, wk: (keys.ShiftLeft || keys.ShiftRight) ? 1 : 0, rl: me.reloadEnd ? 1 : 0 });
}, 1000 / GAME.tickRate);

function onMsg(m) {
  switch (m.type) {
    case 'welcome': me.id = m.id; break;
    case 'owner': $('botPanel').classList.toggle('hidden', m.id !== me.id); break;
    case 'full': alert('Room is full'); break;
    case 'private':
      me.team = m.team; me.money = m.money; me.inv = m.inv; me.hp = m.hp; me.armor = m.armor; me.bomb = m.bomb;
      if (!m.alive && me.alive) me.alive = false;
      if (me.alive && !hasWeapon(me.weapon)) { const back = hasWeapon(me.lastWeapon) ? me.lastWeapon : (me.inv.primary || me.inv.secondary); me.weapon = ''; equipId(back); }
      if (buyOpen) renderBuy();
      break;
    case 'spawn':
      me.alive = true; me.pos.set(...m.pos); me.vel.set(0, 0, 0); me.yaw = m.yaw; me.pitch = 0; me.hp = m.hp; me.armor = m.armor; me.inv = m.inv;
      me.crouch = false; me.crouchAmt = 0; me.action = null; me.recoil = me.recoilYaw = 0; me.scoped = 0;
      refillAmmo(); me.weapon = ''; equipId(me.inv.primary || me.inv.secondary);
      $('damageFlash').style.opacity = 0;
      break;
    case 'bought': SFX.play('buy'); me.inv = m.inv; me.armor = m.armor;
      if (WEAPONS[m.item] && !WEAPONS[m.item].nade) { me.ammo[m.item] = { mag: WEAPONS[m.item].mag, reserve: WEAPONS[m.item].reserve }; equipId(m.item); }
      if (buyOpen) renderBuy();
      break;
    case 'hurt': {
      const dmg = me.hp - m.hp; me.hp = m.hp; me.armor = m.armor;
      SFX.play('hurt');
      $('damageFlash').style.transition = 'none'; $('damageFlash').style.opacity = Math.min(1, 0.3 + dmg / 60);
      requestAnimationFrame(() => { $('damageFlash').style.transition = 'opacity .6s'; $('damageFlash').style.opacity = 0; });
      if (m.from) {
        const ang = Math.atan2(m.from[0] - me.pos.x, m.from[2] - me.pos.z);
        const rel = -(ang - (me.yaw + Math.PI));
        const d = $('dmgDir'); d.style.transition = 'none'; d.style.transform = `rotate(${rel}rad)`; d.style.opacity = 1;
        requestAnimationFrame(() => { d.style.transition = 'opacity .9s'; d.style.opacity = 0; });
      }
      me.recoil += 0.02; // aim punch
      break;
    }
    case 'hitConfirm': {
      SFX.play('hit', null, { head: m.head });
      const h = $('hitmarker'); h.classList.add('show'); h.style.filter = m.head ? 'drop-shadow(0 0 3px red)' : '';
      setTimeout(() => h.classList.remove('show'), 90);
      break;
    }
    case 'kill': {
      const name = id => { if (id === me.id) return { n: 'You', t: me.team }; const p = game.players.find(q => q.id === id); return p ? { n: p.n, t: p.t } : { n: '?', t: 'SPEC' }; };
      const v = name(m.victim), k = m.killer ? name(m.killer) : null;
      const wn = WEAPONS[m.weapon]?.name || (m.weapon === 'bomb' ? 'Charge' : m.weapon === 'fall' ? 'Fall' : m.weapon);
      const div = document.createElement('div');
      div.innerHTML = `${k ? `<span class="c${k.t}">${esc(k.n)}</span> ` : ''}[${esc(wn)}${m.head ? ' ✹' : ''}] <span class="c${v.t}">${esc(v.n)}</span>`;
      if (m.killer === me.id || m.victim === me.id) div.classList.add('mine');
      $('killfeed').prepend(div); setTimeout(() => div.remove(), 7000);
      while ($('killfeed').children.length > 6) $('killfeed').lastChild.remove();
      addCorpse(m.victim, m.pos);
      if (m.victim === me.id) { me.alive = false; me.action = null; $('progress').classList.add('hidden'); SFX.play('death'); freeCam.pos.set(me.pos.x, me.pos.y + 2.5, me.pos.z); freeCam.yaw = me.yaw; freeCam.pitch = -0.4; }
      break;
    }
    case 'shot': {
      const r = remotes.get(m.id);
      SFX.play(m.w === 'knife' ? 'knife' : 'shot', m.o, { w: m.w });
      if (m.w !== 'knife' && m.o && m.e) {
        const o = r ? r.model.position.clone().add(new V3(0, r.crouch ? 1.0 : 1.5, 0)) : new V3(...m.o);
        addTracer(o, new V3(...m.e));
        addPuff(o.clone().add(new V3(-Math.sin(r?.yaw || 0) * 0.6, 0, -Math.cos(r?.yaw || 0) * 0.6)), 0xffd080, 0.25, 0.06);
      }
      break;
    }
    case 'round':
      clearCorpses(); clearNades(); for (const d of impacts) scene.remove(d); impacts.length = 0;
      showCenter(`Round ${m.round}`, 'Buy phase. Press B to buy.', 3); SFX.play('roundStart');
      break;
    case 'live': showCenter('GO!', me.team === 'T' ? 'Plant the charge on site A or B' : me.team === 'CT' ? 'Defend sites A and B' : '', 1.5); break;
    case 'roundEnd': {
      const won = m.winner === me.team;
      const title = m.match ? `${m.winner === 'T' ? 'ATTACKERS' : 'DEFENDERS'} WIN THE MATCH` : `${m.winner === 'T' ? 'Attackers' : 'Defenders'} win the round`;
      showCenter(title, m.reason, m.match ? 10 : 5, m.winner === 'T' ? '#f0a020' : '#5fb0ff');
      if (me.team !== 'SPEC') SFX.play(won ? 'win' : 'lose');
      stopAction();
      break;
    }
    case 'planted':
      showCenter('The charge has been planted', `Site ${m.site}`, 3, '#ff5050'); SFX.play('plant', m.pos);
      if (m.by === me.id) { me.action = null; $('progress').classList.add('hidden'); }
      break;
    case 'defused': showCenter('Charge defused', '', 3, '#5fb0ff'); me.action = null; $('progress').classList.add('hidden'); break;
    case 'explode': explode(new V3(...m.pos)); break;
    case 'sound': SFX.play(m.s === 'plantStart' ? 'plant' : 'defuse', m.pos); break;
    case 'info': showInfo(m.text); break;
    case 'chat': addChat(m.from, m.text, m.team); break;
    case 'pong': ping = Math.round(performance.now() - m.t); break;
    case 'snap': onSnap(m); break;
    case 'nade': spawnNade(m); break;
    case 'nadeDet': detonateNade(m.id, new V3(...m.p), m.w); break;
  }
}
let clockOff = null;
function onSnap(m) {
  const now = performance.now();
  if (m.ts != null) { const o = now - m.ts; clockOff = clockOff == null || o < clockOff ? o : clockOff + (o - clockOff) * 0.02; }
  const t = m.ts != null ? m.ts + clockOff : now;
  game.phase = m.ph; game.tl = m.tl; game.tlAt = nowS(); game.score = m.sc; game.round = m.r; game.bomb = m.bomb; game.players = m.pl; game.buyLeft = m.bt;
  const seen = new Set();
  for (const s of m.pl) {
    if (s.id === me.id) { me.kills = s.k; me.deaths = s.d; continue; }
    seen.add(s.id);
    const r = getRemote(s);
    r.buf.push({ t, p: s.p, y: s.y, x: s.x, c: s.c, w: s.w, a: s.a, wk: s.wk, bm: s.bm, rl: s.rl });
    if (r.buf.length > 30) r.buf.shift();
  }
  for (const [id, r] of remotes) if (!seen.has(id)) { scene.remove(r.model); remotes.delete(id); }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function addChat(from, text, team) {
  const d = document.createElement('div');
  d.innerHTML = from ? `<b class="c${team}">${esc(from)}:</b> ${esc(text)}` : `<i style="color:#bbb">${esc(text)}</i>`;
  $('chatLog').appendChild(d);
  while ($('chatLog').children.length > 8) $('chatLog').firstChild.remove();
}
function showInfo(t) { addChat('', t); }
let centerUntil = 0;
function showCenter(title, sub = '', secs = 3, color = '#fff') {
  $('center').textContent = title; $('center').style.color = color; $('sub').textContent = sub; centerUntil = nowS() + secs;
}

// ---------------------------------------------------------------- bomb visuals & explosion
const bombModel = createBomb(); bombModel.visible = false; scene.add(bombModel);
let nextBeep = 0;
function updateBomb() {
  const b = game.bomb;
  if (!b || b.s === 'carried' || b.s === 'exploded') { bombModel.visible = false; return; }
  bombModel.visible = true;
  bombModel.position.set(b.p[0], b.p[1] + 0.02, b.p[2]);
  const { led, light } = bombModel.userData;
  if (b.s === 'planted') {
    const left = game.tl - (nowS() - game.tlAt);
    const interval = Math.max(0.12, 1.0 * left / GAME.bombTime);
    if (nowS() > nextBeep) { nextBeep = nowS() + interval; SFX.play('beep', b.p); led.material.color.set(0xff2222); light.intensity = 3; setTimeout(() => { led.material.color.set(0x330000); light.intensity = 0; }, 90); }
  } else { light.intensity = 0; led.material.color.set(0x330000); }
}
const explosions = [];
function explode(p) {
  SFX.play('explode', [p.x, p.y, p.z]);
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9 }));
  m.position.copy(p); scene.add(m);
  const l = new THREE.PointLight(0xffa040, 80, 60); l.position.copy(p).add(new V3(0, 2, 0)); scene.add(l);
  explosions.push({ m, l, t: 0 });
  shake = Math.max(0, 1 - camera.position.distanceTo(p) / 60) * 0.6;
}
let shake = 0;

// ---------------------------------------------------------------- HUD
const radarCtx = $('radar').getContext('2d');
let spotTimer = 0;
function updateSpotting() {
  if (!me.alive) return;
  const eye = camera.getWorldPosition(new V3());
  for (const r of remotes.values()) {
    if (!r.alive || r.team === me.team) continue;
    const target = r.model.position.clone().add(new V3(0, 1.3, 0));
    const dir = target.clone().sub(eye); const d = dir.length(); dir.normalize();
    const fwd = camera.getWorldDirection(new V3());
    if (fwd.dot(dir) < 0.3) continue;
    const h = castFirst(shootables, eye, dir, d);
    if (!h && !smokeBlocks(eye, target)) r.spotted = nowS();
  }
}
function drawRadar() {
  const c = radarCtx, W = 200;
  c.clearRect(0, 0, W, W);
  if (!radarBg) return;
  const toR = (x, z) => [((x - radarBg.cx) / radarBg.m + 0.5) * W, ((z - radarBg.cz) / radarBg.m + 0.5) * W];
  c.globalAlpha = 0.85; c.drawImage(radarBg.canvas, 0, 0, W, W); c.globalAlpha = 1;
  c.font = 'bold 16px sans-serif'; c.fillStyle = '#ff8050'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [k, s] of Object.entries(MAP.sites)) { const [x, y] = toR(s.x, s.z); c.fillText(k, x, y); }
  const dot = (x, z, col, r = 3.5) => { const [px, py] = toR(x, z); c.fillStyle = col; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); };
  for (const r of remotes.values()) {
    if (!r.alive) continue;
    const p = r.model.position;
    if (r.team === me.team) dot(p.x, p.z, r.team === 'T' ? '#ffb030' : '#5fb0ff');
    else if (me.team === 'SPEC' || nowS() - r.spotted < 1.5) dot(p.x, p.z, '#ff3030');
  }
  const b = game.bomb;
  if (b && (me.team === 'T' || b.s === 'planted' || me.team === 'SPEC') && b.s !== 'exploded') { const [x, y] = toR(b.p[0], b.p[2]); c.fillStyle = b.s === 'planted' ? '#ff2020' : '#ff9090'; c.fillRect(x - 3, y - 3, 6, 6); }
  if (me.alive) {
    const [x, y] = toR(me.pos.x, me.pos.z);
    c.save(); c.translate(x, y); c.rotate(-me.yaw); c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(0, -7); c.lineTo(4.5, 5); c.lineTo(-4.5, 5); c.closePath(); c.fill(); c.restore();
  }
}
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function updateHUD() {
  const left = game.tl - (nowS() - game.tlAt);
  $('scT').textContent = game.score.T; $('scCT').textContent = game.score.CT;
  const ph = game.phase;
  $('timer').textContent = ph === 'warmup' && !game.tl ? '--:--' : fmtTime(left);
  $('timer').classList.toggle('red', ph === 'planted' || (ph === 'live' && left < 10));
  $('phase').textContent = { warmup: game.tl ? 'match starting' : 'warmup', freeze: `round ${game.round} · buy time`, live: `round ${game.round}`, planted: 'charge planted', over: 'round over', matchover: 'match over' }[ph] || ph;
  const aliveT = game.players.filter(p => p.t === 'T' && p.a).length, aliveCT = game.players.filter(p => p.t === 'CT' && p.a).length;
  $('alive').innerHTML = `<span class="cT">T alive ${aliveT}</span> · <span class="cCT">CT alive ${aliveCT}</span>`;
  $('hp').textContent = me.alive ? me.hp : 0; $('armor').textContent = me.armor; $('money').textContent = me.money;
  $('bombIcon').classList.toggle('hidden', !me.bomb || !me.alive);
  const w = WEAPONS[me.weapon];
  $('weaponName').textContent = w ? w.name : '';
  const a = me.ammo[me.weapon];
  $('ammo').textContent = w && !w.melee && a ? (me.reloadEnd ? '…' : a.mag) : '–';
  $('reserve').textContent = w && !w.melee && a ? `/ ${a.reserve}` : '';
  $('slots').innerHTML = [['1', me.inv.primary], ['2', me.inv.secondary], ['3', 'knife']].filter(s => s[1]).map(([k, id]) => `<span class="${id === me.weapon ? 'on' : ''}">${k} ${WEAPONS[id].name}</span>`).join('')
    + (nadeList().length ? `<br>4 ${nadeList().map(id => `<span class="${id === me.weapon ? 'on' : ''}">${WEAPONS[id].name}${me.inv.nades[id] > 1 ? ' ×' + me.inv.nades[id] : ''}</span>`).join('')}` : '');
  if (w?.nade) { $('ammo').textContent = me.inv.nades?.[me.weapon] || 0; $('reserve').textContent = ' L: throw · R: lob'; }
  if (nowS() > centerUntil) { $('center').textContent = ''; $('sub').textContent = ''; }
  if (ph === 'warmup' && nowS() > centerUntil) {
    $('sub').textContent = game.tl ? `Match starts in ${Math.ceil(left)}…` : 'Warmup: waiting for at least one player on each team. Free buys, instant respawn.';
  }
  // hints
  let hint = '';
  if (me.alive && !me.action) {
    if (canPlant()) hint = 'Hold E to plant the charge';
    else if (canDefuse()) hint = `Hold E to defuse${me.inv.kit ? ' (kit)' : ''}`;
    else if (me.bomb && game.phase === 'live') hint = 'You carry the charge: plant it on site A or B';
  }
  $('hint').textContent = hint;
  // spectating label
  const st = spectating() ? specTarget() : null;
  $('spec').classList.toggle('hidden', !spectating());
  $('spec').textContent = me.team === 'SPEC' ? 'Spectating (free camera: WASD + mouse). Press M to join a team.' : st ? `Spectating ${st.name} · click to switch` : 'You are dead. Free camera until next round.';
  // crosshair gap from spread
  const hs = Math.hypot(me.vel.x, me.vel.z);
  const gap = 4 + (w && !w.melee && !w.nade ? (w.moveSpread * Math.min(1, hs / 3.6) * 300 + (me.onGround ? 0 : 12) + me.shotsFired * w.recoil * 30 * (nowS() - me.lastShot < 0.3 ? 1 : 0)) : 0);
  const ch = $('crosshair').children;
  ch[0].style.left = `${-gap - 8}px`; ch[1].style.left = `${gap}px`; ch[2].style.top = `${-gap - 8}px`; ch[3].style.top = `${gap}px`;
  $('crosshair').style.display = me.scoped || !me.alive ? 'none' : '';
  $('scope').style.display = me.scoped && me.alive ? 'block' : 'none';
  $('net').textContent = `${ping} ms · ${fps} fps`;
}
function renderScoreboard() {
  const rows = team => {
    const list = game.players.filter(p => p.t === team).sort((a, b) => b.k - a.k);
    return `<tr><th>${team === 'T' ? 'Attackers' : 'Defenders'} · ${game.score[team]}</th><th>K</th><th>D</th><th>${team === me.team ? '$' : ''}</th></tr>` +
      list.map(p => `<tr class="${p.a ? '' : 'dead'} ${p.id === me.id ? 'me' : ''}"><td>${esc(p.n)}${p.bm && me.team === 'T' ? ' ●' : ''}</td><td>${p.k}</td><td>${p.d}</td><td>${team === me.team ? '$' + p.$ : ''}</td></tr>`).join('');
  };
  $('sbT').innerHTML = rows('T'); $('sbCT').innerHTML = rows('CT');
  const specs = game.players.filter(p => p.t === 'SPEC').map(p => esc(p.n));
  $('sbSpec').textContent = specs.length ? `Spectators: ${specs.join(', ')}` : '';
  $('sbTitle').textContent = `Round ${game.round} · first to ${GAME.roundsToWin} · room "${$('room').value.trim() || 'main'}"`;
}

// ---------------------------------------------------------------- camera
function updateCamera(dt) {
  const st = spectating() ? specTarget() : null;
  let fov = 80;
  if (me.alive) {
    const eye = THREE.MathUtils.lerp(PLAYER.eye, PLAYER.crouchEye, me.crouchAmt);
    camera.position.set(me.pos.x, me.pos.y + eye, me.pos.z);
    camera.rotation.set(clamp(me.pitch + me.recoil, -1.55, 1.55), me.yaw + me.recoilYaw, 0);
    if (me.scoped) fov = me.scoped === 1 ? 32 : 12;
  } else if (st) {
    camera.position.copy(st.model.position).add(new V3(0, st.crouch ? PLAYER.crouchEye : PLAYER.eye, 0));
    camera.rotation.set(st.pitch, st.yaw, 0);
  } else {
    // free fly camera
    const f = new V3(-Math.sin(freeCam.yaw) * Math.cos(freeCam.pitch), Math.sin(freeCam.pitch), -Math.cos(freeCam.yaw) * Math.cos(freeCam.pitch));
    const rgt = new V3(Math.cos(freeCam.yaw), 0, -Math.sin(freeCam.yaw));
    const sp = (keys.ShiftLeft ? 25 : 12) * dt;
    if (!chatOpen) {
      if (keys.KeyW) freeCam.pos.addScaledVector(f, sp); if (keys.KeyS) freeCam.pos.addScaledVector(f, -sp);
      if (keys.KeyD) freeCam.pos.addScaledVector(rgt, sp); if (keys.KeyA) freeCam.pos.addScaledVector(rgt, -sp);
      if (keys.Space) freeCam.pos.y += sp;
    }
    camera.position.copy(freeCam.pos); camera.rotation.set(freeCam.pitch, freeCam.yaw, 0);
  }
  if (shake > 0) { camera.rotation.x += (Math.random() - 0.5) * shake * 0.1; camera.rotation.y += (Math.random() - 0.5) * shake * 0.1; shake = Math.max(0, shake - dt * 0.8); }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const fwd = camera.getWorldDirection(new V3());
  SFX.updateListener(camera.position, fwd);
}
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function updateViewModel(dt) {
  const g = viewModel.gun; if (!g) return;
  g.visible = me.alive && !me.scoped && !(WEAPONS[me.weapon]?.nade && nowS() < (me.thrownAt || 0) + 0.35);
  const P = viewModel.pose;
  const hs = Math.hypot(me.vel.x, me.vel.z);
  viewModel.bob += dt * hs * 1.6 * (me.onGround ? 1 : 0);
  const bobA = Math.min(1, hs / 6) * 0.01;
  viewModel.kick = Math.max(0, viewModel.kick - dt * 10);
  const deploying = nowS() < me.deployEnd ? (me.deployEnd - nowS()) * 2 : 0;
  const w = WEAPONS[me.weapon] || {};
  const melee = w.melee;
  // ---- reload: tilt the gun, drop the magazine, left hand brings a fresh one, slap it in
  let tiltX = 0, tiltZ = 0, dropY = 0, shiftX = 0;
  const lh = viewModel.lh, mag = viewModel.mag;
  if (lh) lh.position.copy(viewModel.lhHome);
  if (mag) { mag.position.set(0, 0, 0); mag.visible = true; }
  if (me.reloadEnd && w.reload) {
    const k = clamp((nowS() - me.reloadStart) / w.reload, 0, 1);
    const inOut = smooth(0, 0.18, k) * (1 - smooth(0.82, 1, k));
    tiltZ = -inOut * 0.75; tiltX = -inOut * 0.18; dropY = -inOut * 0.03; shiftX = -inOut * 0.05;
    if (me.weapon === 'shotgun') {
      // feed shells: left hand dips under the receiver repeatedly
      if (lh) { const c = Math.max(0, Math.sin(k * Math.PI * 8)) * inOut; lh.position.y -= c * 0.05; lh.position.z += 0.18 * inOut; }
      const shell = Math.floor(k * 4); if (shell > (me.reloadSfx || 0) && k < 0.9) { me.reloadSfx = shell; SFX.play('magIn'); }
    } else if (mag) {
      // 0.18-0.42 old mag falls; 0.42-0.62 hand fetches new mag; 0.62-0.72 insert
      if (k > 0.18 && k < 0.42) { const f = smooth(0.18, 0.42, k); mag.position.y = -0.35 * f * f; mag.visible = f < 0.95; if (!me.reloadSfx) { me.reloadSfx = 1; SFX.play('magOut'); } }
      else if (k >= 0.42 && k < 0.72) { const f = smooth(0.42, 0.7, k); mag.position.y = -0.22 * (1 - f); mag.position.x = -0.03 * (1 - f); if (k > 0.68 && me.reloadSfx < 2) { me.reloadSfx = 2; SFX.play('magIn'); } }
      if (lh) {
        const toMag = smooth(0.3, 0.5, k) * (1 - smooth(0.68, 0.8, k));
        const mp = new V3(0, -0.06, -0.1);
        lh.position.lerp(new V3(mp.x - 0.03, mp.y + mag.position.y - 0.03, mp.z), toMag);
      }
      if (k > 0.8 && me.reloadSfx < 3) { me.reloadSfx = 3; SFX.play('bolt'); }
    }
  }
  // ---- grenade wind-up / throw
  let throwPose = 0;
  if (w.nade && fireHeld && !me.thrownAt) throwPose = 0;
  if (w.nade && nowS() < (me.thrownAt || 0) + 0.35) throwPose = 1;
  const kz = melee ? -viewModel.kick * 0.12 : viewModel.kick * 0.04;
  g.position.set(P.p[0] + shiftX + Math.cos(viewModel.bob) * bobA, P.p[1] + Math.abs(Math.sin(viewModel.bob)) * bobA - dropY - deploying * 0.12 - throwPose * 0.2, P.p[2] + kz);
  // knife: a diagonal slash (swing across and down)
  const slash = melee ? viewModel.kick : 0;
  g.rotation.set(P.r[0] + (melee ? -slash * 0.9 : viewModel.kick * 0.1) - tiltX - deploying * 0.8, P.r[1] + slash * 0.9, P.r[2] + tiltZ + slash * 0.6);
}

// ---------------------------------------------------------------- grenades
const nades = new Map(), smokes = [];
const NADE_R = 0.07, NADE_G = 14, NADE_STEP = 1 / 120;
const _cp = {}, _np = new V3();
function throwNade(lob) {
  const id = me.weapon, w = WEAPONS[id];
  if (!(me.inv.nades?.[id] > 0)) return;
  const eye = camera.getWorldPosition(new V3()), fwd = camera.getWorldDirection(new V3());
  const start = eye.clone().addScaledVector(fwd, 0.35).add(new V3(0, -0.1, 0));
  // don't start inside a wall
  const wall = castFirst(colliders, eye, fwd, 0.5); if (wall) start.copy(eye);
  const v = fwd.clone().multiplyScalar(lob ? 7 : 16).add(new V3(0, lob ? 2.5 : 2, 0)).addScaledVector(me.vel, 0.8);
  send({ type: 'throw', w: id, p: r2(start), v: r2(v) });
  SFX.play('throw');
  me.inv.nades[id]--; me.thrownAt = nowS();
  setTimeout(() => { me.thrownAt = 0; if (me.weapon === id && !(me.inv.nades[id] > 0)) { const l = nadeList(); me.weapon = ''; equipId(l[0] || (hasWeapon(me.lastWeapon) ? me.lastWeapon : me.inv.primary || me.inv.secondary)); } }, 350);
}
function spawnNade(m) {
  const mesh = grenadeMesh(m.w); scene.add(mesh);
  mesh.scale.setScalar(1.3);
  nades.set(m.id, { id: m.id, owner: m.owner, w: m.w, pos: new V3(...m.p), vel: new V3(...m.v), t: 0, acc: 0, last: performance.now(), mesh, still: 0, done: false });
  mesh.position.set(...m.p);
}
function nadeStep(n) {
  n.vel.y -= NADE_G * NADE_STEP;
  n.pos.addScaledVector(n.vel, NADE_STEP);
  for (const col of colliders) {
    const hit = col.geometry.boundsTree.closestPointToPoint(n.pos, _cp, 0, NADE_R);
    if (!hit || hit.distance >= NADE_R) continue;
    const nrm = _np.copy(n.pos).sub(hit.point);
    if (nrm.lengthSq() < 1e-10) nrm.set(0, 1, 0); nrm.normalize();
    n.pos.copy(hit.point).addScaledVector(nrm, NADE_R + 1e-3);
    const vn = n.vel.dot(nrm);
    if (vn < 0) {
      if (vn < -1.5) SFX.play('bounce', [n.pos.x, n.pos.y, n.pos.z], { g: Math.min(1, -vn / 8) });
      n.vel.addScaledVector(nrm, -vn * 1.45);           // restitution 0.45
      const vt = n.vel.clone().addScaledVector(nrm, -n.vel.dot(nrm));
      n.vel.addScaledVector(vt, -0.25);                 // friction
    }
  }
  if (n.pos.y < -10) n.vel.set(0, 0, 0);
}
function updateNades(dt) {
  for (const n of nades.values()) {
    if (n.done) continue;
    // advance by wall-clock time (not the capped frame dt) so slow PCs see the same timing
    const realDt = Math.min(0.5, (performance.now() - n.last) / 1000); n.last = performance.now();
    n.acc += realDt; n.t += realDt;
    while (n.acc >= NADE_STEP) { n.acc -= NADE_STEP; nadeStep(n); }
    n.mesh.position.copy(n.pos);
    n.mesh.rotation.x += n.vel.length() * dt * 2; n.mesh.rotation.z += n.vel.length() * dt;
    n.still = n.vel.length() < 0.4 ? n.still + realDt : 0;
    const w = WEAPONS[n.w];
    const ready = n.w === 'smoke' ? (n.t > w.fuse && n.still > 0.25) || n.t > 4 : n.t > w.fuse;
    if (ready && n.owner === me.id && !n.sent) {
      n.sent = true;
      const msg = { type: 'nadeDet', id: n.id, p: r2(n.pos) };
      if (n.w === 'he') msg.hits = heHits(n.pos);
      send(msg);
    }
    if (n.t > 8 && !n.sent) detonateNade(n.id, n.pos, n.w); // owner left: clean up
  }
  // smokes
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i]; s.t += dt;
    const grow = Math.min(1, s.t / 1.2), fade = s.t > s.life ? Math.max(0, 1 - (s.t - s.life) / 2.5) : 1;
    s.r = WEAPONS.smoke.radius * grow * (0.6 + 0.4 * fade);
    for (const p of s.puffs) {
      p.sprite.position.copy(s.pos).addScaledVector(p.dir, s.r * p.dist).add(new V3(0, s.r * 0.35 + Math.sin(s.t * 0.4 + p.ph) * 0.15, 0));
      p.sprite.material.opacity = 0.92 * fade; p.sprite.material.rotation = p.ph + s.t * 0.05;
      p.sprite.scale.setScalar(p.size * (0.5 + 0.5 * grow));
    }
    if (fade <= 0) { for (const p of s.puffs) { scene.remove(p.sprite); p.sprite.material.dispose(); } smokes.splice(i, 1); }
  }
  // flash overlay fades
  if (flashT > 0) { flashT = Math.max(0, flashT - dt); $('flash').style.opacity = Math.min(1, flashT / 1.2) * flashMax; }
}
function heHits(pos) {
  const hits = [], w = WEAPONS.he;
  const test = (id, p) => {
    const c = p.clone().add(new V3(0, 1, 0)), d = c.distanceTo(pos);
    if (d > w.radius) return;
    const from = pos.clone().add(new V3(0, 0.15, 0)), dir = c.clone().sub(from), len = dir.length(); dir.normalize();
    if (!castFirst(shootables, from, dir, len - 0.3)) hits.push({ id });
  };
  if (me.alive) test(me.id, me.pos);
  for (const r of remotes.values()) if (r.alive) test(r.id, r.model.position);
  return hits;
}
let flashT = 0, flashMax = 0;
const smokeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
})();
function detonateNade(id, pos, type) {
  const n = nades.get(id);
  if (n) { if (n.done) return; n.done = true; scene.remove(n.mesh); setTimeout(() => nades.delete(id), 5000); }
  type = type || n?.w;
  const P = [pos.x, pos.y, pos.z];
  if (type === 'he') {
    SFX.play('he', P);
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.9 }));
    m.position.copy(pos); scene.add(m);
    const l = new THREE.PointLight(0xffa040, 40, 25); l.position.copy(pos).add(new V3(0, 1, 0)); scene.add(l);
    explosions.push({ m, l, t: 0, small: true });
    for (let i = 0; i < 6; i++) addPuff(pos.clone().add(new V3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2)), 0x55504a, 1.2, 1.2);
    shake = Math.max(shake, Math.max(0, 1 - camera.position.distanceTo(pos) / 25) * 0.5);
  } else if (type === 'flash') {
    SFX.play('flashbang', P);
    const l = new THREE.PointLight(0xffffff, 120, 30); l.position.copy(pos); scene.add(l); setTimeout(() => scene.remove(l), 80);
    const eye = camera.getWorldPosition(new V3());
    const dir = pos.clone().sub(eye), d = dir.length(); dir.normalize();
    if (d < WEAPONS.flash.radius && !castFirst(shootables, eye, dir, d - 0.2) && !smokeBlocks(eye, pos)) {
      const facing = camera.getWorldDirection(new V3()).dot(dir);
      const amount = (facing > 0.5 ? 1 : facing > 0 ? 0.75 : 0.35) * (1 - d / WEAPONS.flash.radius * 0.6);
      flashMax = 1; flashT = Math.max(flashT, amount * 4.5);
      $('flash').style.opacity = 1;
      SFX.play('ring', null, { d: amount * 3 });
    }
  } else if (type === 'smoke') {
    SFX.play('smoke', P);
    const puffs = [];
    for (let i = 0; i < 34; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: new THREE.Color().setHSL(0.6, 0.04, 0.72 + Math.random() * 0.12), transparent: true, depthWrite: false, opacity: 0 }));
      const dir = new V3(Math.random() - 0.5, (Math.random() - 0.3) * 0.7, Math.random() - 0.5).normalize();
      sprite.renderOrder = 3; scene.add(sprite);
      puffs.push({ sprite, dir, dist: Math.random() * 0.75, size: 3.2 + Math.random() * 2.2, ph: Math.random() * 6 });
    }
    smokes.push({ pos: pos.clone(), t: 0, life: WEAPONS.smoke.smokeTime, r: 0, puffs });
  }
}
function clearNades() {
  for (const n of nades.values()) scene.remove(n.mesh); nades.clear();
  for (const s of smokes) for (const p of s.puffs) scene.remove(p.sprite); smokes.length = 0;
}
function smokeBlocks(a, b) {
  if (!smokes.length) return false;
  const line = new THREE.Line3(a, b), cp = new V3();
  for (const s of smokes) { line.closestPointToPoint(s.pos.clone().add(new V3(0, s.r * 0.35, 0)), true, cp); if (cp.distanceTo(s.pos) < s.r * 0.85) return true; }
  return false;
}

// ---------------------------------------------------------------- main loop
let hudT = 0;
// ambient occlusion (contact shadows in corners) on Medium/High
let composer = null;
if (settings.quality !== 'low') {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  ao.updateGtaoMaterial({ radius: 0.6, distanceFallOff: 1, thickness: 1, scale: 1.2, samples: settings.quality === 'high' ? 16 : 8 });
  ao.blendIntensity = 0.85;
  composer.addPass(ao);
  composer.addPass(new OutputPass());
  addEventListener('resize', () => composer.setSize(innerWidth, innerHeight));
}
let last = performance.now(), fps = 0, frames = 0, fpsT = 0;
function loop() {
  requestAnimationFrame(loop);
  const t = performance.now();
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  frames++; fpsT += dt; if (fpsT > 1) { fps = frames; frames = 0; fpsT = 0; }
  if (!mapLoaded) return;
  updateLocal(dt);
  interpRemotes(dt);
  updateCamera(dt);
  updateViewModel(dt);
  updateBomb();
  updateNades(dt);
  spotTimer -= dt; if (spotTimer < 0) { spotTimer = 0.2; updateSpotting(); }
  // effects
  for (let i = tracers.length - 1; i >= 0; i--) { const tr = tracers[i]; tr.t -= dt; if (tr.t <= 0) { scene.remove(tr.obj); tr.obj.geometry.dispose(); tracers.splice(i, 1); } }
  for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.t -= dt; const k = 1 - p.t / p.life; p.obj.scale.setScalar(p.size * (0.3 + k)); p.obj.material.opacity = 0.8 * (1 - k); if (p.t <= 0) { scene.remove(p.obj); p.obj.material.dispose(); puffs.splice(i, 1); } }
  for (let i = explosions.length - 1; i >= 0; i--) { const e = explosions[i]; e.t += dt; e.m.scale.setScalar(1 + e.t * (e.small ? 14 : 30)); e.m.material.opacity = Math.max(0, 0.9 - e.t * (e.small ? 2.5 : 0.8)); e.l.intensity = Math.max(0, (e.small ? 40 : 80) - e.t * (e.small ? 120 : 70)); if (e.t > 1.2) { scene.remove(e.m, e.l); explosions.splice(i, 1); } }
  for (const c of corpses) { if (c.userData.fall < 1) { c.userData.fall = Math.min(1, c.userData.fall + dt * 3); c.rotation.x = -c.userData.fall * Math.PI / 2; c.position.y = c.position.y; } }
  flashLight.intensity = Math.max(0, flashLight.intensity - dt * 120);
  flashLight.position.copy(camera.position);
  hudT -= dt; if (hudT <= 0) { hudT = 0.1; updateHUD(); drawRadar(); }
  renderer.clear();
  if (composer) composer.render(); else renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(viewScene, viewCam);
}

// ---------------------------------------------------------------- start
for (const b of document.querySelectorAll('#menu button.team')) {
  b.onclick = () => {
    if (!mapLoaded) return;
    SFX.initAudio();
    $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
    menuOpen = false;
    connect(b.dataset.team);
    lock();
  };
}
loadMap().catch(e => { console.error(e); $('loadStatus').textContent = 'Failed to load map: ' + e.message; });
loop();
