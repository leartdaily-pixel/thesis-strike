// Tactical 5v5 server: static files + WebSocket game rooms.
import express from 'express';
import compression from 'compression';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { GAME, WEAPONS, SHOP, MAP, PLAYER, NADES, inSite } from './shared/config.js';
let nadeSeq = 1;
import { loadWorld, botThink, makeBotSocket, botName, botHear, botFlash } from './bots.js';
loadWorld().catch(e => console.error('bots disabled:', e.message));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.use(compression());
app.use('/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use('/three-mesh-bvh', express.static(path.join(__dirname, 'node_modules/three-mesh-bvh')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/rooms', (req, res) => res.json([...rooms.values()].map(r => ({ id: r.id, players: r.players.size }))));

const server = createServer(app);
const wss = new WebSocketServer({ server });
const rooms = new Map();
let nextId = 1;

const now = () => performance.now() / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const clampMoney = m => Math.max(0, Math.min(GAME.maxMoney, m));
const other = t => (t === 'T' ? 'CT' : 'T');

class Room {
  constructor(id) {
    this.id = id;
    this.players = new Map();
    this.score = { T: 0, CT: 0 };
    this.round = 0;
    this.phase = 'warmup'; // warmup | freeze | live | planted | over | matchover
    this.phaseEnd = 0;
    this.roundStart = 0;
    this.lossStreak = { T: 0, CT: 0 };
    this.bomb = null; // { state:'carried'|'dropped'|'planted', carrier, pos, site, explodeAt }
    this.lastWinner = null;
    this.interval = setInterval(() => this.tick(), 1000 / GAME.tickRate);
  }

  teamCount(t) { let n = 0; for (const p of this.players.values()) if (p.team === t) n++; return n; }
  broadcast(msg, except) { const s = JSON.stringify(msg); for (const p of this.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); }
  get ownerId() { for (const p of this.players.values()) if (!p.isBot) return p.id; return 0; }
  activeSmokes(t) { const out = []; for (const n of (this.nades || new Map()).values()) if (n.type === 'smoke' && n.det && t - n.det < 17) out.push({ p: n.p }); return out; }
  addBot(team) {
    if (this.teamCount(team) >= GAME.maxPerTeam) return;
    const b = this.addPlayer(makeBotSocket(), botName(this), team);
    b.isBot = true; this.sendOwnerInfo();
  }
  removeBot(team) { const b = [...this.players.values()].reverse().find(p => p.isBot && (!team || p.team === team)); if (b) { this.removePlayer(b); this.sendOwnerInfo(); } }
  sendOwnerInfo() { this.broadcast({ type: 'owner', id: this.ownerId }); }
  send(p, msg) { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); }
  chat(text) { this.broadcast({ type: 'chat', from: '', text }); }

  pickTeam(want) {
    const t = this.teamCount('T'), c = this.teamCount('CT');
    if (want === 'T' && t < GAME.maxPerTeam) return 'T';
    if (want === 'CT' && c < GAME.maxPerTeam) return 'CT';
    if (t >= GAME.maxPerTeam && c >= GAME.maxPerTeam) return 'SPEC';
    return t <= c ? 'T' : 'CT';
  }

  addPlayer(ws, name, want, cid, carry) {
    const p = {
      id: nextId++, ws, cid, name: (String(name || 'Player').replace(/[<>&"]/g, '').trim().slice(0, 16)) || 'Player',
      team: 'SPEC', alive: false, hp: 100, armor: 0, money: GAME.startMoney,
      inv: { primary: null, secondary: 'pistol', kit: false, nades: {} }, pos: [0, 0, 0], yaw: 0, pitch: 0, crouch: false, weapon: 'pistol',
      kills: 0, deaths: 0, lastShot: {}, respawnAt: 0, plantStart: 0, defuseStart: 0,
    };
    if (carry) { p.money = carry.money; p.kills = carry.kills; p.deaths = carry.deaths; }
    this.players.set(p.id, p);
    this.send(p, { type: 'welcome', id: p.id, room: this.id });
    setTimeout(() => this.sendOwnerInfo(), 50);
    this.setTeam(p, want);
    this.chat(`${p.name} joined`);
    return p;
  }

  setTeam(p, want) {
    if (p.team === want) return;
    const old = p.team; p.team = 'SPEC';
    const team = this.pickTeam(want);
    if (p.alive) this.kill(p, null, 'suicide', false, true);
    p.team = team; p.alive = false;
    p.inv = { primary: null, secondary: 'pistol', kit: false, nades: {} }; p.armor = 0;
    if (this.bomb && this.bomb.carrier === p.id) this.dropBomb(p);
    if (team !== 'SPEC' && (this.phase === 'warmup' || this.phase === 'matchover')) p.respawnAt = now() + 0.5;
    else if (team !== 'SPEC' && this.phase === 'freeze') this.spawn(p);
    if (old !== 'SPEC' || team !== 'SPEC') this.chat(`${p.name} is now ${team === 'SPEC' ? 'spectating' : team === 'T' ? 'on the Attackers (T)' : 'on the Defenders (CT)'}`);
    this.sendPrivate(p);
    this.checkStart();
  }

  removePlayer(p, quiet = false) {
    if (!this.players.has(p.id)) return;
    if (this.bomb && this.bomb.carrier === p.id) this.dropBomb(p);
    this.players.delete(p.id);
    if (!quiet) this.chat(`${p.name} left`);
    if (![...this.players.values()].some(p => !p.isBot)) { for (const b of [...this.players.values()]) this.players.delete(b.id); }
    this.sendOwnerInfo();
    if (this.players.size === 0) { clearInterval(this.interval); rooms.delete(this.id); return; }
    this.checkRoundEnd();
    this.checkStart();
  }

  spawnPoint(p) {
    const list = MAP.spawns[p.team];
    const mates = [...this.players.values()].filter(q => q.team === p.team);
    const i = mates.indexOf(p) % list.length;
    return [list[i][0], 0.3, list[i][1]];
  }

  spawn(p) {
    if (p.team === 'SPEC') return;
    p.alive = true; p.hp = PLAYER.maxHp; p.pos = this.spawnPoint(p);
    p.yaw = Math.atan2(-(-20 - p.pos[0]), -(-8 - p.pos[2])); // face the middle of the map
    p.plantStart = p.defuseStart = 0;
    this.send(p, { type: 'spawn', pos: p.pos, yaw: p.yaw, inv: p.inv, hp: p.hp, armor: p.armor });
  }

  sendPrivate(p) {
    this.send(p, { type: 'private', team: p.team, money: p.money, inv: p.inv, hp: p.hp, armor: p.armor, alive: p.alive, bomb: this.bomb?.carrier === p.id });
  }

  checkStart() {
    const ready = this.teamCount('T') > 0 && this.teamCount('CT') > 0;
    if (this.phase === 'warmup' && ready && !this.warmupEnd) {
      this.warmupEnd = now() + 10;
      this.chat('Both teams have players. Match starts in 10 seconds!');
    }
    if (this.phase === 'warmup' && !ready) this.warmupEnd = 0;
    if (!ready && this.phase !== 'warmup' && this.phase !== 'matchover') {
      // Everyone on one side left: back to warmup
      this.phase = 'warmup'; this.warmupEnd = 0; this.bomb = null;
      this.score = { T: 0, CT: 0 }; this.round = 0;
      for (const p of this.players.values()) { if (!p.alive && p.team !== 'SPEC') p.respawnAt = now() + 1; }
      this.chat('Not enough players: back to warmup.');
    }
  }

  startMatch() {
    this.score = { T: 0, CT: 0 }; this.round = 0; this.lossStreak = { T: 0, CT: 0 };
    for (const p of this.players.values()) {
      p.money = GAME.startMoney; p.kills = 0; p.deaths = 0; p.armor = 0;
      p.inv = { primary: null, secondary: 'pistol', kit: false, nades: {} };
    }
    this.startRound();
  }

  startRound() {
    this.round++;
    this.phase = 'freeze'; this.roundStart = now(); this.phaseEnd = now() + GAME.freezeTime;
    this.bomb = null;
    const ts = [];
    for (const p of this.players.values()) {
      if (p.team === 'SPEC') continue;
      if (!p.alive) { p.inv = { primary: null, secondary: 'pistol', kit: false, nades: {} }; p.armor = 0; }
      p.inv.kit = p.team === 'CT' ? p.inv.kit : false;
      this.spawn(p);
      if (p.team === 'T') ts.push(p);
    }
    if (ts.length) { const c = ts[Math.floor(Math.random() * ts.length)]; this.bomb = { state: 'carried', carrier: c.id, pos: c.pos.slice() }; }
    this.broadcast({ type: 'round', round: this.round, score: this.score });
    for (const p of this.players.values()) this.sendPrivate(p);
  }

  endRound(winner, reason) {
    if (this.phase === 'over' || this.phase === 'matchover') return;
    this.score[winner]++;
    const loser = other(winner);
    this.lossStreak[winner] = 0;
    for (const p of this.players.values()) {
      if (p.team === winner) p.money = clampMoney(p.money + GAME.winMoney);
      else if (p.team === loser) p.money = clampMoney(p.money + GAME.lossMoney[Math.min(this.lossStreak[loser], 4)]);
    }
    this.lossStreak[loser]++;
    this.lastWinner = winner;
    const matchWon = this.score[winner] >= GAME.roundsToWin;
    this.phase = matchWon ? 'matchover' : 'over';
    this.phaseEnd = now() + (matchWon ? 12 : GAME.roundEndTime);
    this.broadcast({ type: 'roundEnd', winner, reason, score: this.score, match: matchWon });
    for (const p of this.players.values()) this.sendPrivate(p);
  }

  alive(team) { return [...this.players.values()].filter(p => p.team === team && p.alive); }

  checkRoundEnd() {
    if (!['live', 'planted', 'freeze'].includes(this.phase)) return;
    const t = this.alive('T').length, c = this.alive('CT').length;
    if (this.phase === 'planted') { if (c === 0) this.endRound('T', 'All defenders eliminated'); return; }
    if (t === 0) this.endRound('CT', 'All attackers eliminated');
    else if (c === 0) this.endRound('T', 'All defenders eliminated');
  }

  kill(victim, killer, weapon, head, silent) {
    if (!victim.alive) return;
    victim.alive = false; victim.hp = 0; victim.deaths++;
    victim.inv.primary = null; victim.armor = 0; victim.inv.kit = false; victim.inv.nades = {};
    if (this.bomb && this.bomb.carrier === victim.id) this.dropBomb(victim);
    if (killer && killer !== victim) {
      if (killer.team !== victim.team) { killer.kills++; killer.money = clampMoney(killer.money + (WEAPONS[weapon]?.kill ?? 300)); }
      else killer.money = clampMoney(killer.money - 300);
      this.sendPrivate(killer);
    }
    if (!silent) this.broadcast({ type: 'kill', killer: killer?.id ?? null, victim: victim.id, weapon, head, pos: victim.pos });
    this.sendPrivate(victim);
    if (this.phase === 'warmup' || this.phase === 'matchover') victim.respawnAt = now() + GAME.warmupRespawn;
    this.checkRoundEnd();
  }

  dropBomb(p) {
    if (!this.bomb || this.bomb.carrier !== p.id) return;
    this.bomb = { state: 'dropped', carrier: null, pos: [p.pos[0], p.pos[1], p.pos[2]] };
    this.broadcast({ type: 'info', text: `${p.name} dropped the charge` });
    this.sendPrivate(p);
  }

  damage(victim, attacker, amount, weapon, zone) {
    if (!victim.alive) return;
    let dmg = amount, armorHit = 0;
    if (victim.armor > 0 && zone !== 'legs' && !WEAPONS[weapon]?.melee) {
      dmg = amount * 0.55; armorHit = Math.min(victim.armor, amount * 0.25);
      victim.armor = Math.max(0, Math.round(victim.armor - armorHit));
    }
    dmg = Math.max(1, Math.round(dmg));
    victim.hp -= dmg;
    this.send(victim, { type: 'hurt', hp: Math.max(0, victim.hp), armor: victim.armor, from: attacker ? attacker.pos : null });
    if (attacker && attacker !== victim) this.send(attacker, { type: 'hitConfirm', head: zone === 'head', dmg });
    if (victim.hp <= 0) this.kill(victim, attacker, weapon, zone === 'head');
  }

  // --- messages -------------------------------------------------------
  onMessage(p, m) {
    switch (m.type) {
      case 'state': {
        if (!p.alive || !Array.isArray(m.p)) return;
        const np = m.p.slice(0, 3).map(Number);
        if (np.some(v => !Number.isFinite(v))) return;
        if (this.phase === 'freeze') { np[0] = p.pos[0]; np[2] = p.pos[2]; }
        const b = MAP.bounds;
        np[0] = Math.max(b.minX, Math.min(b.maxX, np[0])); np[2] = Math.max(b.minZ, Math.min(b.maxZ, np[2]));
        p.pos = np; p.yaw = +m.yaw || 0; p.pitch = +m.pitch || 0; p.crouch = !!m.c;
        if (WEAPONS[m.w]) p.weapon = m.w;
        p.moving = !!m.mv; p.walk = !!m.wk; p.reloading = !!m.rl;
        if (np[1] < -20) this.kill(p, null, 'fall');
        // bomb pickup
        if (this.bomb?.state === 'dropped' && p.team === 'T' && dist(p.pos, this.bomb.pos) < 1.6) {
          this.bomb = { state: 'carried', carrier: p.id, pos: p.pos.slice() };
          this.broadcast({ type: 'info', text: `${p.name} picked up the charge` });
          this.sendPrivate(p);
        }
        if (this.bomb?.carrier === p.id) this.bomb.pos = p.pos.slice();
        // cancel plant/defuse if moved away
        if (p.plantStart && !inSite(p.pos[0], p.pos[1], p.pos[2])) p.plantStart = 0;
        if (p.defuseStart && this.bomb?.pos && dist(p.pos, this.bomb.pos) > 2.5) { p.defuseStart = 0; }
        break;
      }
      case 'shoot': {
        const w = WEAPONS[m.w];
        if (!p.alive || !w || this.phase === 'freeze') return;
        if (m.w !== 'knife' && m.w !== p.inv.primary && m.w !== p.inv.secondary) return;
        const t = now();
        if (t - (p.lastShot[m.w] || 0) < w.rate * 0.75) return;
        p.lastShot[m.w] = t;
        this.broadcast({ type: 'shot', id: p.id, w: m.w, o: m.o, e: m.e }, p);
        botHear(this, p.pos, p);
        const hits = Array.isArray(m.hits) ? m.hits.slice(0, w.pellets || 1) : [];
        for (const h of hits) {
          const v = this.players.get(h.id);
          if (!v || !v.alive || v.team === p.team) continue;
          const d = dist(p.pos, v.pos);
          if (d > w.range + 3) continue;
          const zone = ['head', 'body', 'legs'].includes(h.zone) ? h.zone : 'body';
          let dmg = w.damage * (zone === 'head' ? w.head : zone === 'legs' ? 0.75 : 1);
          if (!w.melee && w.falloff < 1) dmg *= 1 - (1 - w.falloff) * Math.min(1, d / w.range);
          if (m.w === 'knife' && h.back) dmg = 180;
          this.damage(v, p, dmg, m.w, zone);
        }
        break;
      }
      case 'buy': {
        if (p.team === 'SPEC') return;
        if (!p.alive) return this.send(p, { type: 'info', text: 'You can only buy while alive' });
        const canBuy = this.phase === 'warmup' || this.phase === 'over' || (['freeze', 'live'].includes(this.phase) && now() - this.roundStart < GAME.buyTime);
        if (!canBuy) return this.send(p, { type: 'info', text: 'Buy time is over' });
        const item = SHOP.find(s => s.id === m.item); if (!item) return;
        if (item.team && item.team !== p.team) return;
        const price = item.price ?? WEAPONS[item.id].price;
        if (p.money < price && this.phase !== 'warmup') return this.send(p, { type: 'info', text: 'Not enough money' });
        if (item.id === 'armor') { if (p.armor >= 100) return; p.armor = 100; }
        else if (item.id === 'kit') { if (p.inv.kit) return; p.inv.kit = true; }
        else if (WEAPONS[item.id].nade) {
          const n = p.inv.nades[item.id] || 0, total = NADES.reduce((a, k) => a + (p.inv.nades[k] || 0), 0);
          if (n >= WEAPONS[item.id].max || total >= 4) return this.send(p, { type: 'info', text: 'You cannot carry more of that' });
          p.inv.nades[item.id] = n + 1;
        }
        else if (WEAPONS[item.id].slot === 1) p.inv.primary = item.id;
        else p.inv.secondary = item.id;
        if (this.phase !== 'warmup') p.money -= price;
        this.send(p, { type: 'bought', item: item.id, inv: p.inv, armor: p.armor });
        this.sendPrivate(p);
        break;
      }
      case 'throw': {
        const w = WEAPONS[m.w];
        if (!p.alive || !w?.nade || this.phase === 'freeze' || !(p.inv.nades[m.w] > 0)) return;
        if (!Array.isArray(m.p) || !Array.isArray(m.v) || [...m.p, ...m.v].some(v => !Number.isFinite(v))) return;
        if (Math.hypot(m.p[0] - p.pos[0], m.p[2] - p.pos[2]) > 3) return;
        p.inv.nades[m.w]--;
        const id = nadeSeq++;
        this.nades = this.nades || new Map();
        this.nades.set(id, { owner: p.id, type: m.w, t: now() });
        this.broadcast({ type: 'nade', id, owner: p.id, w: m.w, p: m.p, v: m.v });
        this.sendPrivate(p);
        break;
      }
      case 'nadeDet': {
        const n = this.nades?.get(m.id);
        if (!n || n.owner !== p.id || n.done || !Array.isArray(m.p)) return;
        n.done = true; n.det = now(); n.p = m.p;
        if (n.type === 'flash') botFlash(this, m.p);
        this.broadcast({ type: 'nadeDet', id: m.id, w: n.type, p: m.p });
        if (n.type === 'he' && Array.isArray(m.hits)) {
          const w = WEAPONS.he;
          for (const h of m.hits.slice(0, 12)) {
            const v = this.players.get(h.id); if (!v || !v.alive) continue;
            const d = dist(m.p, [v.pos[0], v.pos[1] + 1, v.pos[2]]);
            if (d > w.radius) continue;
            if (v.team === p.team && v !== p) continue; // no team damage from grenades
            this.damage(v, p, w.damage * (1 - d / w.radius) ** 1.3, 'he', 'body');
          }
        }
        setTimeout(() => this.nades?.delete(m.id), 30000);
        break;
      }
      case 'addBot': if (p.id === this.ownerId) this.addBot(m.team === 'CT' ? 'CT' : 'T'); break;
      case 'removeBot': if (p.id === this.ownerId) this.removeBot(m.team); break;
      case 'team': this.setTeam(p, m.team === 'T' || m.team === 'CT' ? m.team : 'SPEC'); break;
      case 'drop': if (this.bomb?.carrier === p.id) this.dropBomb(p); break;
      case 'plantStart': {
        if (!p.alive || this.phase !== 'live' || this.bomb?.carrier !== p.id) return;
        if (!inSite(p.pos[0], p.pos[1], p.pos[2])) return this.send(p, { type: 'info', text: 'You must be on a bomb site (A or B) to plant' });
        p.plantStart = now(); this.broadcast({ type: 'sound', s: 'plantStart', pos: p.pos });
        break;
      }
      case 'plantCancel': p.plantStart = 0; break;
      case 'defuseStart': {
        if (!p.alive || p.team !== 'CT' || this.phase !== 'planted') return;
        if (dist(p.pos, this.bomb.pos) > 2.2) return;
        p.defuseStart = now(); this.broadcast({ type: 'sound', s: 'defuseStart', pos: p.pos });
        this.broadcast({ type: 'info', text: `${p.name} is defusing${p.inv.kit ? ' with a kit' : ''}!` });
        break;
      }
      case 'defuseCancel': p.defuseStart = 0; break;
      case 'chat': {
        const text = String(m.text || '').replace(/[<>]/g, '').slice(0, 140).trim();
        if (text) this.broadcast({ type: 'chat', from: p.name, team: p.team, text });
        break;
      }
      case 'ping': this.send(p, { type: 'pong', t: m.t }); break;
    }
  }

  // --- tick -----------------------------------------------------------
  tick() {
    const t = now();
    // respawns (warmup / match over)
    if (this.phase === 'warmup' || this.phase === 'matchover') {
      for (const p of this.players.values()) if (!p.alive && p.team !== 'SPEC' && p.respawnAt && t >= p.respawnAt) { p.respawnAt = 0; p.inv.primary = p.inv.primary || null; this.spawn(p); }
    }
    if (this.phase === 'warmup' && this.warmupEnd && t >= this.warmupEnd) { this.warmupEnd = 0; this.startMatch(); }
    else if (this.phase === 'freeze' && t >= this.phaseEnd) { this.phase = 'live'; this.phaseEnd = this.roundStart + GAME.freezeTime + GAME.roundTime; this.broadcast({ type: 'live' }); }
    else if (this.phase === 'live' && t >= this.phaseEnd) this.endRound('CT', 'Time ran out');
    else if (this.phase === 'over' && t >= this.phaseEnd) this.startRound();
    else if (this.phase === 'matchover' && t >= this.phaseEnd) { this.chat('New match starting!'); this.phase = 'warmup'; this.warmupEnd = 0; this.checkStart(); if (this.phase === 'warmup' && this.warmupEnd) this.warmupEnd = now() + 3; }

    // bots
    const dtb = 1 / GAME.tickRate;
    for (const p of this.players.values()) if (p.isBot) { try { botThink(this, p, dtb, t); } catch (e) { console.error('bot', e); } }
    // planting
    for (const p of this.players.values()) {
      if (p.plantStart && t - p.plantStart >= GAME.plantTime) {
        p.plantStart = 0;
        if (p.alive && this.phase === 'live' && this.bomb?.carrier === p.id) {
          const site = inSite(p.pos[0], p.pos[1], p.pos[2]);
          if (site) {
            this.bomb = { state: 'planted', carrier: null, pos: p.pos.slice(), site, explodeAt: t + GAME.bombTime };
            this.phase = 'planted'; this.phaseEnd = this.bomb.explodeAt;
            p.money = clampMoney(p.money + GAME.plantMoney); this.sendPrivate(p);
            this.broadcast({ type: 'planted', site, pos: p.pos, by: p.id });
          }
        }
      }
      if (p.defuseStart && t - p.defuseStart >= (p.inv.kit ? GAME.defuseTimeKit : GAME.defuseTime)) {
        p.defuseStart = 0;
        if (p.alive && this.phase === 'planted') {
          this.bomb.state = 'defused';
          this.broadcast({ type: 'defused', by: p.id });
          this.endRound('CT', `${p.name} defused the charge`);
        }
      }
    }
    if (this.phase === 'planted' && t >= this.bomb.explodeAt) {
      this.bomb.state = 'exploded';
      this.broadcast({ type: 'explode', pos: this.bomb.pos });
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const d = dist(p.pos, this.bomb.pos);
        if (d < GAME.bombRadius) this.damage(p, null, GAME.bombDamage * (1 - d / GAME.bombRadius) ** 1.6, 'bomb', 'body');
      }
      this.phase = 'live';
      this.endRound('T', 'The charge detonated');
    }

    // snapshot
    const players = [];
    for (const p of this.players.values()) {
      players.push({ id: p.id, n: p.name, t: p.team, a: p.alive ? 1 : 0, p: p.pos.map(v => Math.round(v * 100) / 100), y: Math.round(p.yaw * 1000) / 1000, x: Math.round(p.pitch * 1000) / 1000, c: p.crouch ? 1 : 0, w: p.weapon, mv: p.moving ? 1 : 0, wk: p.walk ? 1 : 0, rl: p.reloading ? 1 : 0, bt: p.isBot ? 1 : 0, k: p.kills, d: p.deaths, pl: p.plantStart ? 1 : 0, df: p.defuseStart ? 1 : 0, bm: this.bomb?.carrier === p.id ? 1 : 0, $: p.money });
    }
    let timeLeft = 0;
    if (this.phase === 'warmup') timeLeft = this.warmupEnd ? this.warmupEnd - t : 0;
    else timeLeft = Math.max(0, this.phaseEnd - t);
    const snap = JSON.stringify({ type: 'snap', ts: Math.round(performance.now()), ph: this.phase, tl: Math.round(timeLeft * 10) / 10, sc: this.score, r: this.round, bt: Math.max(0, GAME.buyTime - (t - this.roundStart)), bomb: this.bomb ? { s: this.bomb.state, c: this.bomb.carrier, p: this.bomb.pos, site: this.bomb.site } : null, pl: players });
    for (const p of this.players.values()) if (p.ws.readyState === 1) p.ws.send(snap);
  }
}

// Drop sockets that stopped answering (closed laptops, lost Wi-Fi) so they don't linger as ghosts.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 5000);

wss.on('connection', (ws) => {
  let room = null, player = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!player) {
      if (m.type !== 'join') return;
      const id = String(m.room || 'main').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'main';
      room = rooms.get(id) || new Room(id); rooms.set(id, room);
      if (room.players.size >= GAME.maxPerTeam * 2 + 4) { ws.send(JSON.stringify({ type: 'full' })); return ws.close(); }
      // Same browser reconnecting: remove its old player first (no duplicate character).
      const cid = String(m.cid || '').slice(0, 40);
      let carry = null;
      if (cid) for (const old of room.players.values()) if (old.cid === cid) {
        carry = { team: old.team, money: old.money, kills: old.kills, deaths: old.deaths };
        old.replaced = true; room.removePlayer(old, true); try { old.ws.terminate(); } catch {}
      }
      if (!rooms.has(id)) { room = new Room(id); rooms.set(id, room); }
      player = room.addPlayer(ws, m.name, carry?.team && carry.team !== 'SPEC' ? carry.team : m.team, cid, carry);
      return;
    }
    room.onMessage(player, m);
  });
  ws.on('close', () => { if (room && player && !player.replaced) room.removePlayer(player); });
});

server.listen(PORT, () => console.log(`Server running: http://localhost:${PORT}`));
