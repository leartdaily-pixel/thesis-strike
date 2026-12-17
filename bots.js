// Server-side bots: walk the precomputed nav grid, see through the real map geometry,
// aim with limited turn speed and reaction time, and miss sometimes (hard but fair).
import fs from 'fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GAME, WEAPONS, MAP, PLAYER, inSite } from './shared/config.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
const NAV = JSON.parse(fs.readFileSync(new URL('./data/nav.json', import.meta.url)));
let world = null;
export async function loadWorld() {
  const buf = fs.readFileSync(new URL('./public/map.glb', import.meta.url));
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
  const geos = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh && !o.material.transparent) { const g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position.clone()); g.setIndex(o.geometry.index.clone()); g.applyMatrix4(o.matrixWorld); geos.push(g); } });
  const geo = mergeGeometries(geos); geo.boundsTree = new MeshBVH(geo);
  world = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  console.log('bots: world loaded,', NAV.cells.length, 'nav cells');
}

const rc = new THREE.Raycaster(); rc.firstHitOnly = true;
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
function los(a, b, smokes) {
  if (!world) return false;
  _o.set(a[0], a[1], a[2]); _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _d.length(); if (len < 1e-3) return true; _d.divideScalar(len);
  rc.set(_o, _d); rc.far = len - 0.2;
  if (rc.intersectObject(world).length) return false;
  for (const s of smokes) { // smoke blocks sight
    const t = Math.max(0, Math.min(len, (s.p[0] - a[0]) * _d.x + (s.p[1] + 1.5 - a[1]) * _d.y + (s.p[2] - a[2]) * _d.z));
    const cx = a[0] + _d.x * t - s.p[0], cy = a[1] + _d.y * t - s.p[1] - 1.5, cz = a[2] + _d.z * t - s.p[2];
    if (cx * cx + cy * cy + cz * cz < 3.8 * 3.8) return false;
  }
  return true;
}

// ---- nav helpers
const cellsByCol = new Map();
NAV.cells.forEach((c, i) => { const k = Math.round(c[0] * 2) + ',' + Math.round(c[2] * 2); if (!cellsByCol.has(k)) cellsByCol.set(k, []); cellsByCol.get(k).push(i); });
function nearestCell(p) {
  let best = -1, bd = Infinity;
  for (let r = 0; r < 8 && best < 0; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    const list = cellsByCol.get(Math.round(p[0] * 2 + dx) + ',' + Math.round(p[2] * 2 + dz)); if (!list) continue;
    for (const i of list) { const c = NAV.cells[i]; const d = (c[0] - p[0]) ** 2 + ((c[1] - p[1]) * 3) ** 2 + (c[2] - p[2]) ** 2; if (d < bd) { bd = d; best = i; } }
  }
  return best;
}
function astar(from, to) {
  if (from < 0 || to < 0) return null;
  const C = NAV.cells, open = new Map([[from, 0]]), g = new Map([[from, 0]]), came = new Map();
  const h = i => Math.hypot(C[i][0] - C[to][0], C[i][1] - C[to][1], C[i][2] - C[to][2]);
  const heap = [[h(from), from]];
  let iter = 0;
  while (heap.length && iter++ < 60000) {
    // small binary heap
    let cur = heap[0][1]; const last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } }
    if (!open.has(cur)) continue; open.delete(cur);
    if (cur === to) { const path = [cur]; while (came.has(cur)) { cur = came.get(cur); path.push(cur); } return path.reverse(); }
    const gc = g.get(cur);
    for (const n of NAV.edges[cur]) {
      const wall = NAV.clear[n] < 4 ? 0.6 : 0; // prefer open floor, away from walls
      const ng = gc + 0.5 + wall;
      if (ng < (g.get(n) ?? Infinity)) { g.set(n, ng); came.set(n, cur); open.set(n, ng); const f = ng + h(n); heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } }
    }
  }
  return null;
}
function randomNear(x, y, z, r) {
  for (let t = 0; t < 20; t++) { const c = nearestCell([x + (Math.random() - 0.5) * 2 * r, y, z + (Math.random() - 0.5) * 2 * r]); if (c >= 0 && Math.abs(NAV.cells[c][1] - y) < 1.5) return c; }
  return nearestCell([x, y, z]);
}

const NAMES = ['Kiet', 'Bao', 'Minh', 'Tuan', 'Linh', 'Huy', 'Nam', 'Phong', 'Duy', 'Khoa', 'Vy', 'Long'];
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export function makeBotSocket() { return { readyState: 3, send() {}, terminate() {}, ping() {}, isBot: true }; }
export function botName(room) { const used = new Set([...room.players.values()].map(p => p.name)); const n = NAMES.find(n => !used.has('BOT ' + n)) || ('' + Math.floor(Math.random() * 99)); return 'BOT ' + n; }

// Called every server tick for each bot.
export function botThink(room, b, dt, t) {
  const ai = b.ai || (b.ai = { path: null, pi: 0, goal: null, target: null, seenAt: 0, reactAt: 0, nextLook: 0, burst: 0, repath: 0, stuck: 0, lastPos: null, heard: null, blindUntil: 0, plan: Math.random() < 0.5 ? 'A' : 'B' });
  if (!b.alive) { ai.path = null; ai.target = null; return; }
  if (room.phase === 'freeze') { ai.path = null; botBuy(room, b); return; }
  if (room.phase === 'over' || room.phase === 'matchover') { b.moving = false; }
  if (!b.weapon || b.weapon === 'pistol') b.weapon = b.inv.primary || b.inv.secondary;
  const w = WEAPONS[b.weapon];
  const eye = [b.pos[0], b.pos[1] + (b.crouch ? 1.1 : 1.6), b.pos[2]];
  const smokes = room.activeSmokes ? room.activeSmokes(t) : [];

  // ---- look for enemies (5 times a second)
  if (t >= ai.nextLook) {
    ai.nextLook = t + 0.2;
    let best = null, bd = Infinity;
    for (const e of room.players.values()) {
      if (!e.alive || e.team === b.team || e.team === 'SPEC') continue;
      const d = Math.hypot(e.pos[0] - b.pos[0], e.pos[1] - b.pos[1], e.pos[2] - b.pos[2]);
      if (d > 70) continue;
      // field of view ~ 150 degrees unless very close or recently heard
      const ang = Math.atan2(-(e.pos[0] - b.pos[0]), -(e.pos[2] - b.pos[2]));
      if (Math.abs(angDiff(ang, b.yaw)) > 1.3 && d > 4 && !(ai.heard && t - ai.heard.t < 2)) continue;
      const head = [e.pos[0], e.pos[1] + (e.crouch ? 1.2 : 1.6), e.pos[2]], chest = [e.pos[0], e.pos[1] + 1.1, e.pos[2]];
      if (los(eye, head, smokes) || los(eye, chest, smokes)) { if (d < bd) { bd = d; best = e; } }
    }
    if (t < ai.blindUntil) best = null;
    if (best) {
      if (ai.target !== best) { ai.target = best; ai.reactAt = t + 0.32 + Math.random() * 0.22; } // human-like reaction time
      ai.seenAt = t; ai.lastSeen = best.pos.slice();
    } else if (ai.target && t - ai.seenAt > 0.6) { ai.target = null; }
  }

  // ---- combat
  let wantMove = true;
  if (ai.target && ai.target.alive) {
    const e = ai.target;
    const dx = e.pos[0] - b.pos[0], dz = e.pos[2] - b.pos[2], dy = (e.pos[1] + 1.2) - eye[1];
    const d = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(-dx, -dz), wantPitch = Math.atan2(dy, d);
    const turn = 5.5 * dt; // rad per tick limit
    const dyaw = angDiff(wantYaw, b.yaw);
    b.yaw += Math.max(-turn, Math.min(turn, dyaw));
    b.pitch += Math.max(-turn, Math.min(turn, wantPitch - b.pitch));
    if (w.slot === 1 && b.inv.primary) b.weapon = b.inv.primary;
    // stop and shoot when close to on-target and reaction time passed
    const onTarget = Math.abs(dyaw) < 0.08;
    if (t > ai.reactAt && onTarget && room.phase !== 'freeze') {
      wantMove = d > 28 && w.range > 60 ? false : Math.random() < 0.15; // mostly stand still to shoot accurately
      b.crouch = d > 20 && Math.random() < 0.02 ? true : b.crouch;
      botShoot(room, b, e, d, t);
    }
    if (!onTarget) wantMove = false;
  } else {
    b.crouch = false;
    if (ai.heard && t - ai.heard.t < 3 && !ai.target) { // turn toward noises
      const want = Math.atan2(-(ai.heard.p[0] - b.pos[0]), -(ai.heard.p[2] - b.pos[2]));
      b.yaw += Math.max(-3 * dt, Math.min(3 * dt, angDiff(want, b.yaw)));
    }
  }

  // ---- objective
  if (room.phase === 'live' || room.phase === 'planted' || room.phase === 'warmup') {
    const bomb = room.bomb;
    // planting / defusing
    if (b.team === 'T' && bomb?.carrier === b.id && room.phase === 'live' && inSite(b.pos[0], b.pos[1], b.pos[2]) && !ai.target) {
      wantMove = false; if (!b.plantStart) room.onMessage(b, { type: 'plantStart' });
    }
    if (b.team === 'CT' && room.phase === 'planted' && bomb && Math.hypot(bomb.pos[0] - b.pos[0], bomb.pos[2] - b.pos[2]) < 1.6 && Math.abs(bomb.pos[1] - b.pos[1]) < 1.5 && !ai.target) {
      wantMove = false; if (!b.defuseStart) room.onMessage(b, { type: 'defuseStart' });
    }
    if (ai.target && (b.plantStart || b.defuseStart)) { b.plantStart = 0; b.defuseStart = 0; }
    if (b.plantStart || b.defuseStart) wantMove = false;

    // choose a goal
    if (!ai.goal || t > ai.repath || (ai.path && ai.pi >= ai.path.length)) {
      let gx, gy, gz, spread = 3;
      const site = MAP.sites[ai.plan];
      if (room.phase === 'warmup') { const s = MAP.sites[Math.random() < 0.5 ? 'A' : 'B']; [gx, gy, gz] = [s.x, s.y, s.z]; spread = 10; }
      else if (bomb?.state === 'planted') { [gx, gy, gz] = bomb.pos; spread = b.team === 'CT' ? 0.4 : 5; }
      else if (bomb?.state === 'dropped' && b.team === 'T') { [gx, gy, gz] = bomb.pos; spread = 0.4; }
      else if (b.team === 'T') { [gx, gy, gz] = [site.x, site.y, site.z]; spread = bomb?.carrier === b.id ? 1.5 : 5; }
      else { [gx, gy, gz] = [site.x, site.y, site.z]; spread = 6; }
      if (ai.lastSeen && !ai.target && t - ai.seenAt < 6 && room.phase !== 'planted') { [gx, gy, gz] = ai.lastSeen; spread = 1; }
      const goal = randomNear(gx, gy, gz, spread);
      const path = astar(nearestCell(b.pos), goal);
      ai.goal = goal; ai.path = path; ai.pi = 1; ai.repath = t + 6 + Math.random() * 4;
      if (!path) ai.repath = t + 1;
    }
  }

  // ---- movement along the path
  b.moving = false;
  if (wantMove && ai.path && ai.pi < ai.path.length && room.phase !== 'over' && room.phase !== 'matchover') {
    let c = NAV.cells[ai.path[ai.pi]];
    let dx = c[0] - b.pos[0], dz = c[2] - b.pos[2];
    while (Math.hypot(dx, dz) < 0.35 && ai.pi < ai.path.length - 1) { ai.pi++; c = NAV.cells[ai.path[ai.pi]]; dx = c[0] - b.pos[0]; dz = c[2] - b.pos[2]; }
    const d = Math.hypot(dx, dz);
    const speed = PLAYER.runSpeed * (w.speed || 1) * 0.9 * (b.crouch ? PLAYER.crouchMul : 1);
    if (d > 0.05) {
      const step = Math.min(d, speed * dt);
      b.pos[0] += dx / d * step; b.pos[2] += dz / d * step;
      b.pos[1] += (c[1] - b.pos[1]) * Math.min(1, step / Math.max(d, 0.01));
      b.moving = true;
      if (!ai.target) { const want = Math.atan2(-dx, -dz); b.yaw += Math.max(-6 * dt, Math.min(6 * dt, angDiff(want, b.yaw))); b.pitch *= 0.9; }
    } else ai.pi++;
    // unstick
    if (ai.lastPos && Math.hypot(b.pos[0] - ai.lastPos[0], b.pos[2] - ai.lastPos[2]) < 0.01) { if (++ai.stuck > 30) { ai.stuck = 0; ai.repath = 0; } } else ai.stuck = 0;
    ai.lastPos = b.pos.slice();
  }
  if (room.bomb?.carrier === b.id) room.bomb.pos = b.pos.slice();
  if (room.bomb?.state === 'dropped' && b.team === 'T' && Math.hypot(room.bomb.pos[0] - b.pos[0], room.bomb.pos[2] - b.pos[2]) < 1.6) room.onMessage(b, { type: 'state', p: b.pos, yaw: b.yaw, pitch: b.pitch, w: b.weapon, mv: 0 });
}

function botShoot(room, b, e, d, t) {
  const w = WEAPONS[b.weapon];
  if (!w || w.melee || w.nade) return;
  b.ammo = b.ammo || {};
  const a = b.ammo[b.weapon] || (b.ammo[b.weapon] = { mag: w.mag, reloadAt: 0 });
  if (a.reloadAt) { if (t < a.reloadAt) return; a.mag = w.mag; a.reloadAt = 0; b.reloading = false; }
  if (a.mag <= 0) { a.reloadAt = t + w.reload; b.reloading = true; return; }
  if (t - (b.lastShot[b.weapon] || 0) < Math.max(w.rate, w.auto ? w.rate * 1.25 : 0.28)) return;
  if (w.auto) { b.burst = (b.burst || 0) + 1; if (b.burst > 6 + Math.random() * 4) { b.burst = 0; b.lastShot[b.weapon] = t + 0.25; return; } } // short bursts
  b.lastShot[b.weapon] = t; a.mag--;
  // hit chance: good up close, falls off with range, worse when either is moving, spray gets worse
  let p = 0.78 - d / 90;
  if (e.moving) p *= 0.8;
  if (b.moving) p *= 0.55;
  if (w.auto) p *= Math.max(0.55, 1 - (b.burst || 0) * 0.05);
  if (w.pellets) p = d < 12 ? 0.8 : 0.35;
  if (w.scope) p = Math.min(0.85, p + 0.2);
  p = Math.max(0.12, Math.min(0.8, p));
  const eye = [b.pos[0], b.pos[1] + 1.6, b.pos[2]];
  const hit = Math.random() < p;
  const zone = hit ? (Math.random() < 0.13 ? 'head' : Math.random() < 0.25 ? 'legs' : 'body') : null;
  const end = hit ? [e.pos[0], e.pos[1] + (zone === 'head' ? 1.65 : zone === 'legs' ? 0.5 : 1.15), e.pos[2]]
    : [e.pos[0] + (Math.random() - 0.5) * 1.6, e.pos[1] + 0.4 + Math.random() * 1.6, e.pos[2] + (Math.random() - 0.5) * 1.6];
  room.broadcast({ type: 'shot', id: b.id, w: b.weapon, o: eye, e: end });
  if (hit) {
    let dmg = w.damage * (zone === 'head' ? w.head : zone === 'legs' ? 0.75 : 1) * (w.pellets ? Math.max(1, Math.round(w.pellets * (d < 8 ? 0.7 : 0.35))) : 1);
    if (w.falloff < 1) dmg *= 1 - (1 - w.falloff) * Math.min(1, d / w.range);
    room.damage(e, b, dmg, b.weapon, zone);
  }
}

export function botBuy(room, b) {
  if (b.boughtRound === room.round) return;
  b.boughtRound = room.round;
  const buy = id => room.onMessage(b, { type: 'buy', item: id });
  const m = b.money;
  if (m >= 3900) { buy(b.team === 'T' || Math.random() < 0.8 ? 'rifle' : 'sniper'); buy('armor'); }
  else if (m >= 2900) buy('rifle');
  else if (m >= 2250) { buy('smg'); buy('armor'); }
  else if (m >= 1250 && room.round > 1) buy('smg');
  else if (m >= 700 && room.round > 1) buy('deagle');
  if (b.team === 'CT' && b.money >= 400) buy('kit');
  b.weapon = b.inv.primary || b.inv.secondary;
}

export function botHear(room, pos, by) {
  for (const b of room.players.values()) {
    if (!b.isBot || !b.alive || b.team === by.team) continue;
    if (Math.hypot(pos[0] - b.pos[0], pos[2] - b.pos[2]) < 35) (b.ai || (b.ai = {})).heard = { p: pos, t: performance.now() / 1000 };
  }
}
export function botFlash(room, pos) {
  const t = performance.now() / 1000;
  for (const b of room.players.values()) {
    if (!b.isBot || !b.alive) continue;
    const eye = [b.pos[0], b.pos[1] + 1.6, b.pos[2]];
    const d = Math.hypot(pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2]);
    if (d < 20 && los(eye, pos, [])) (b.ai || (b.ai = {})).blindUntil = t + 2.5 * (1 - d / 25);
  }
}
