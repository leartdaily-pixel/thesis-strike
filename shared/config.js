// Shared between server and browser. All distances in metres, times in seconds.
export const GAME = {
  maxPerTeam: 5,
  roundsToWin: 8,          // first team to 8 rounds wins the match
  freezeTime: 6,           // can't move at round start (buy time)
  buyTime: 30,             // buy menu open this long after round start
  roundTime: 115,          // 1:55
  bombTime: 40,
  plantTime: 3.2,
  defuseTime: 7,
  defuseTimeKit: 3.5,
  roundEndTime: 6,
  warmupRespawn: 3,
  startMoney: 800,
  maxMoney: 16000,
  winMoney: 3250,
  lossMoney: [1400, 1900, 2400, 2900, 3400],
  plantMoney: 300,
  bombRadius: 22,
  bombDamage: 450,
  tickRate: 30,
};

export const PLAYER = {
  radius: 0.35, height: 1.8, crouchHeight: 1.25, eye: 1.65, crouchEye: 1.1,
  runSpeed: 6.0, walkMul: 0.52, crouchMul: 0.4, jumpSpeed: 5.6, gravity: 18,
  maxHp: 100,
};

// Original weapon set (names are our own).
export const WEAPONS = {
  knife:   { name: 'Knife', slot: 3, damage: 45, head: 1.5, rate: 0.55, auto: true, range: 2.2, mag: 0, reserve: 0, reload: 0, spread: 0, moveSpread: 0, recoil: 0, speed: 1.0, price: 0, kill: 1500, melee: true },
  pistol:  { name: 'Hornet P9', slot: 2, damage: 32, head: 4, rate: 0.16, auto: false, range: 120, falloff: 0.6, mag: 12, reserve: 48, reload: 2.1, spread: 0.008, moveSpread: 0.035, recoil: 0.018, speed: 0.98, price: 0, kill: 300 },
  deagle:  { name: 'Bison .50', slot: 2, damage: 58, head: 4, rate: 0.32, auto: false, range: 150, falloff: 0.75, mag: 7, reserve: 35, reload: 2.2, spread: 0.006, moveSpread: 0.08, recoil: 0.06, speed: 0.96, price: 700, kill: 300 },
  smg:     { name: 'Kestrel SMG', slot: 1, damage: 26, head: 4, rate: 0.075, auto: true, range: 80, falloff: 0.5, mag: 30, reserve: 120, reload: 2.4, spread: 0.018, moveSpread: 0.03, recoil: 0.012, speed: 0.96, price: 1250, kill: 600 },
  shotgun: { name: 'Mauler 12', slot: 1, damage: 22, pellets: 8, head: 2, rate: 0.85, auto: false, range: 30, falloff: 0.25, mag: 7, reserve: 32, reload: 3.0, spread: 0.06, moveSpread: 0.02, recoil: 0.06, speed: 0.92, price: 1100, kill: 900 },
  rifle:   { name: 'Talon AR', slot: 1, damage: 35, head: 4, rate: 0.1, auto: true, range: 200, falloff: 0.9, mag: 30, reserve: 90, reload: 2.5, spread: 0.004, moveSpread: 0.09, recoil: 0.016, speed: 0.86, price: 2900, kill: 300 },
  sniper:  { name: 'Heron LR', slot: 1, damage: 115, head: 4, rate: 1.45, auto: false, range: 400, falloff: 1, mag: 5, reserve: 30, reload: 3.4, spread: 0.09, scopedSpread: 0.0004, moveSpread: 0.12, recoil: 0.08, speed: 0.8, price: 4750, kill: 100, scope: true },
  he:      { name: 'HE grenade', slot: 4, nade: true, price: 300, max: 1, damage: 98, radius: 8.5, fuse: 1.6, kill: 300, speed: 1 },
  flash:   { name: 'Flashbang', slot: 4, nade: true, price: 200, max: 2, radius: 25, fuse: 1.5, kill: 300, speed: 1 },
  smoke:   { name: 'Smoke grenade', slot: 4, nade: true, price: 300, max: 1, radius: 4.5, fuse: 1.8, smokeTime: 16, kill: 300, speed: 1 },
};

export const NADES = ['he', 'flash', 'smoke'];

export const SHOP = [
  { id: 'deagle', label: 'Bison .50 pistol' },
  { id: 'smg', label: 'Kestrel SMG' },
  { id: 'shotgun', label: 'Mauler 12 shotgun' },
  { id: 'rifle', label: 'Talon AR rifle' },
  { id: 'sniper', label: 'Heron LR sniper' },
  { id: 'he', label: 'HE grenade' },
  { id: 'flash', label: 'Flashbang (max 2)' },
  { id: 'smoke', label: 'Smoke grenade' },
  { id: 'armor', label: 'Kevlar + helmet', price: 1000 },
  { id: 'kit', label: 'Defuse kit (CT)', price: 400, team: 'CT' },
];

export const ZONE_MUL = { head: 1, body: 1, legs: 0.75 }; // head multiplier comes from weapon.head

// Gameplay layout placed on the thesis model (metres, Y up). Ground level is y = 0.
export const MAP = {
  bounds: { minX: -62, maxX: 24, minZ: -60, maxZ: 44 },
  // chosen so the two spawns have no line of sight to each other (checked against the map geometry)
  spawns: {
    T: [[-58, 38.5], [-56, 38.5], [-54, 38.5], [-58, 36.5], [-56, 36.5]],
    CT: [[13.5, -52], [11.5, -52], [9.5, -52], [13.5, -54], [11.5, -54]],
  },
  // Site A: ground floor inside the main block. Site B: 4th floor (y ~ 15 m).
  sites: {
    A: { x: -3, y: 0, z: -19, r: 6.5 },
    B: { x: -12.25, y: 15.04, z: -14.25, r: 4.5 },
  },
};

export function inSite(x, y, z) {
  for (const [name, s] of Object.entries(MAP.sites)) {
    if ((x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r && Math.abs(y - s.y) < 2.2) return name;
  }
  return null;
}
