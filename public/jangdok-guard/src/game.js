// 장독대 수비대 simulation. Pure: fixed step, seeded random numbers, commands in, events out.
// Imports data.js only. Arrays with stable ids, no Map or Set iteration.
import { DT, sec, MAP, TOWERS, TOWER_KINDS, ENEMIES, WAVES, DIFFICULTY, CONST, SCENARIOS, spotIndex } from './data.js?v=1';

export { DT };

// ---------------------------------------------------------------- path geometry
const SEGS = [];
{
  let acc = 0;
  for (let i = 0; i < MAP.path.length - 1; i++) {
    const [ax, az] = MAP.path[i];
    const [bx, bz] = MAP.path[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    // left-hand normal of the travel direction (x right, z toward the camera, y up)
    SEGS.push({ ax, az, bx, bz, len, s0: acc, dx, dz, nx: dz, nz: -dx, heading: Math.atan2(dx, dz) });
    acc += len;
  }
}
export const PATH_LEN = SEGS.reduce((a, g) => a + g.len, 0);
export const PATH_SEGMENTS = SEGS;

export function pathPoint(s, lat = 0, out = { x: 0, z: 0, heading: 0 }) {
  let g = SEGS[SEGS.length - 1];
  for (let i = 0; i < SEGS.length; i++) {
    if (s < SEGS[i].s0 + SEGS[i].len) { g = SEGS[i]; break; }
  }
  const t = Math.max(0, Math.min(g.len, s - g.s0));
  out.x = g.ax + g.dx * t + g.nx * lat;
  out.z = g.az + g.dz * t + g.nz * lat;
  out.heading = g.heading;
  return out;
}

function bez(x0, cx, t) {
  const [bx, bz] = MAP.crowTarget;
  const az = MAP.crowStartZ, cz = 0;
  const u = 1 - t;
  return [u * u * x0 + 2 * u * t * cx + t * t * bx, u * u * az + 2 * u * t * cz + t * t * bz];
}

export function crowArc(x0, cx) {
  const n = CONST.arcSamples;
  const table = new Array(n);
  table[0] = 0;
  let [px, pz] = bez(x0, cx, 0);
  for (let i = 1; i < n; i++) {
    const [x, z] = bez(x0, cx, i / (n - 1));
    table[i] = table[i - 1] + Math.hypot(x - px, z - pz);
    px = x; pz = z;
  }
  return { table, length: table[n - 1] };
}

function crowPoint(e) {
  const tab = e.arcTable, n = tab.length;
  const a = Math.max(0, Math.min(e.arcLen, e.a));
  let i = 1;
  while (i < n - 1 && tab[i] < a) i++;
  const seg = tab[i] - tab[i - 1];
  const f = seg > 0 ? (a - tab[i - 1]) / seg : 0;
  const t = (i - 1 + f) / (n - 1);
  const [x, z] = bez(e.x0, e.cx, t);
  const [x2, z2] = bez(e.x0, e.cx, Math.min(1, t + 0.01));
  e.x = x; e.z = z; e.y = MAP.crowHeight;
  if (x2 !== x || z2 !== z) e.heading = Math.atan2(x2 - x, z2 - z);
}

// ---------------------------------------------------------------- rng
export function rand(state) {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- helpers
export function towerStats(kind, level) {
  const t = TOWERS[kind];
  if (!t) return null;
  return t.levels[level - 1] || null;
}

export function upgradeCost(kind, level) {
  const next = towerStats(kind, level + 1);
  return next ? next.cost : null;
}

export function remainingDistance(e) {
  return e.flying ? e.arcLen - e.a : PATH_LEN - e.s;
}

export function sellValue(state, spot) {
  const t = state.towers[spot];
  if (!t) return 0;
  if (state.tick - t.lastActionTick < CONST.undoTicks) {
    return t.lastCost + Math.floor(CONST.sellRate * (t.spent - t.lastCost));
  }
  return Math.floor(CONST.sellRate * t.spent);
}

// Every event is { type, ...payload }. The spec's payload field "type" (the animal) on spawn, chased,
// leak and bossIncoming is named enemyType here, because "type" is the event name.
function emit(state, type, payload) {
  const ev = payload || {};
  if ('type' in ev) throw new Error('event payload must not carry a type field: ' + type);
  ev.type = type;
  state.events.push(ev);
}

export function drainEvents(state) {
  const out = state.events;
  state.events = [];
  return out;
}

function updateScore(state) {
  state.score = Math.round(state.scoreRaw * state.diff.mult);
}

function addCoins(state, n) {
  state.coins += n;
  state.stats.earned += n;
}

// ---------------------------------------------------------------- creation
export function createGame({ seed = 1, difficulty = 'normal', scenario = null } = {}) {
  const diff = DIFFICULTY[difficulty];
  if (!diff) throw new Error('unknown difficulty ' + difficulty);
  const state = {
    seed: seed >>> 0,
    rng: seed >>> 0,
    tick: 0,
    difficulty,
    diff,
    phase: 'play',
    coins: diff.coins,
    crocks: diff.crocks,
    crocksMax: diff.crocks,
    scoreRaw: 0,
    score: 0,
    wave: 0,
    countdown: sec(CONST.openingCountdown),
    countdownBlockedByBoss: false,
    countdownFor: 0, // the launched wave whose spawn end already started a countdown
    shortcutUsed: false,
    firstBuild: false,
    spawnQueue: [],
    waves: WAVES.map((w, i) => ({ n: i + 1, total: 0, spawned: 0, alive: 0, leaked: 0, cleared: false, perfect: false, launched: false, launchTick: -1, lastSpawnTick: -1 })),
    enemies: [],
    towers: new Array(MAP.mats.length).fill(null),
    kindReady: { sling: 0, ember: 0, brazier: 0, gong: 0 }, // per kind: tick at which the last sold tower would have been ready
    projectiles: [],
    drum: { meter: 0, max: CONST.drumMax, lockT: 0 },
    nextId: 1,
    events: [],
    stats: {
      chased: 0, leaked: 0, earned: diff.coins, called: 0,
      byType: {},
      dmgByKind: { sling: 0, ember: 0, brazier: 0, gong: 0, drum: 0 },
    },
  };
  for (const k of Object.keys(ENEMIES)) state.stats.byType[k] = { spawned: 0, chased: 0, leaked: 0 };
  if (scenario) applyScenario(state, typeof scenario === 'string' ? SCENARIOS[scenario] : scenario);
  return state;
}

function applyScenario(state, sc) {
  if (!sc) throw new Error('unknown scenario');
  const startWave = sc.startWave || 1;
  for (let n = 1; n < startWave; n++) {
    const w = state.waves[n - 1];
    w.launched = true; w.cleared = true; w.perfect = true;
  }
  state.wave = startWave - 1;
  state.countdownFor = state.wave;
  // Builds are paid from the scenario coins, so set the total first and let the commands spend it.
  if (sc.coins != null) state.coins = sc.coins;
  if (sc.crocks != null) state.crocks = sc.crocks;
  for (const [spotKey, kind, level] of sc.builds || []) {
    const spot = spotIndex(spotKey);
    let r = applyCommand(state, { type: 'build', spot, kind });
    if (!r.ok) throw new Error(`scenario build ${spotKey} ${kind}: ${r.reason}`);
    for (let l = 1; l < (level || 1); l++) {
      r = applyCommand(state, { type: 'upgrade', spot });
      if (!r.ok) throw new Error(`scenario upgrade ${spotKey}: ${r.reason}`);
    }
  }
  // Scenario builds are not refundable in full: treat them as old.
  for (const t of state.towers) if (t) t.lastActionTick = -CONST.undoTicks;
  if (sc.drum != null) state.drum.meter = Math.min(state.drum.max, sc.drum);
  state.firstBuild = true;
  state.countdown = 18;
  state.events = [];
  state.stats.earned = state.coins; // the scenario purse counts as the start
  for (const t of state.towers) if (t) state.stats.earned += t.spent;
}

// ---------------------------------------------------------------- spawning
function launchWave(state) {
  if (state.wave >= WAVES.length) return;
  const n = state.wave + 1;
  state.wave = n;
  const w = state.waves[n - 1];
  w.launched = true;
  w.launchTick = state.tick;
  state.countdown = -1;
  state.shortcutUsed = false;
  const groups = WAVES[n - 1];
  const fresh = [];
  let boss = null;
  for (const [type, count, interval, at] of groups) {
    let offset = at;
    for (let k = 0; k < count; k++) {
      if (k > 0) offset += interval * (1 + (rand(state) * 0.2 - 0.1));
      const lat = rand(state) * 0.24 - 0.12;
      let x0 = 0, cx = 0;
      if (ENEMIES[type].flying) {
        x0 = -4 + rand(state) * 4;
        cx = -0.6 + rand(state) * 1.2;
      }
      fresh.push({ tick: state.tick + sec(offset), type, wave: n, lat, x0, cx });
    }
    if (ENEMIES[type].boss) boss = type;
  }
  w.total = fresh.length;
  // stable merge: earlier entries keep priority on equal ticks
  const merged = state.spawnQueue.concat(fresh.sort((a, b) => a.tick - b.tick));
  state.spawnQueue = stableSortByTick(merged);
  emit(state, 'waveStart', { n, boss: !!boss, groups: groups.map(([type, count]) => ({ type, count })) });
  if (boss) emit(state, 'bossIncoming', { n, enemyType: boss });
}

function stableSortByTick(arr) {
  return arr.map((v, i) => [v, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((p) => p[0]);
}

// Non-boss HP growth per wave. Linear (SPEC 3.4), plus a steeper night slope from CONST.hpLateFrom on
// (review round 2: the maxed yard chased every late animal in the first quarter of the path).
export function waveHpScale(wave) {
  const w = Math.max(1, wave);
  return 1 + CONST.hpPerWave * (w - 1) + (CONST.hpLatePerWave || 0) * Math.max(0, w - (CONST.hpLateFrom || 99) + 1);
}

function makeEnemy(state, type, wave, opt) {
  const def = ENEMIES[type];
  const scale = def.boss ? 1 : waveHpScale(wave);
  const hp = def.hp * scale * state.diff.hp;
  const e = {
    id: state.nextId++, type, wave, hp, maxHp: hp, armour: def.armour, speed: def.speed,
    boss: !!def.boss, flying: !!def.flying,
    s: 0, a: 0, arcLen: 0, arcTable: null, x0: 0, cx: 0, lat: opt.lat || 0,
    x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, heading: 0,
    slow: 0, slowT: 0, slowCand: 0, stunT: 0, burnBy: 0, smoulderT: 0, inSmoulderRing: false,
    dashT: 0, dashCd: 0,
    action: 'walk', actionT: 0, actionTimer: def.boss ? sec(CONST.bossFirstTimer) : 0, nextAction: 'charge',
    hitFlashTick: -100,
  };
  if (e.flying) {
    e.x0 = opt.x0; e.cx = opt.cx;
    const arc = crowArc(e.x0, e.cx);
    e.arcTable = arc.table; e.arcLen = arc.length;
    e.a = opt.a || 0;
    crowPoint(e);
  } else {
    e.s = opt.s || 0;
    const p = pathPoint(e.s, e.lat);
    e.x = p.x; e.z = p.z; e.heading = p.heading;
  }
  e.px = e.x; e.py = e.y; e.pz = e.z;
  return e;
}

function spawnEnemy(state, q) {
  const e = makeEnemy(state, q.type, q.wave, q);
  state.enemies.push(e);
  const w = state.waves[q.wave - 1];
  if (w) { w.spawned++; w.alive++; if (w.spawned === w.total) w.lastSpawnTick = state.tick; }
  state.stats.byType[q.type].spawned++;
  emit(state, 'spawn', { id: e.id, enemyType: e.type, x: e.x, z: e.z, flying: e.flying });
  return e;
}

// Test-only direct spawn. wave 0 keeps it out of the wave bookkeeping.
export function _testSpawn(state, type, where = {}) {
  const opt = typeof where === 'number' ? { s: where } : { ...where };
  if (ENEMIES[type].flying && opt.x0 == null) { opt.x0 = -2; opt.cx = 0; }
  const wave = opt.wave || 0;
  const e = makeEnemy(state, type, wave, opt);
  if (opt.hp != null) { e.hp = opt.hp; e.maxHp = opt.hp; }
  state.enemies.push(e);
  if (wave > 0) {
    const w = state.waves[wave - 1];
    w.alive++; w.spawned++; w.total = Math.max(w.total, w.spawned); w.launched = true;
  }
  return e;
}

// ---------------------------------------------------------------- damage
function findEnemy(state, id) {
  const list = state.enemies;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

function isSlowed(e) { return e.slow > 0 || e.slowT > 0; }

function foxCheck(state, e) {
  if (e.type !== 'fox' || e.hp <= 0) return;
  if (isSlowed(e) || e.stunT > 0) { emit(state, 'foxCough', { id: e.id }); return; }
  if (e.dashCd > 0) return;
  e.dashT = sec(CONST.foxDashSec);
  e.dashCd = sec(CONST.foxDashCd);
  emit(state, 'foxDash', { id: e.id });
}

// Discrete hit with armour. Returns damage dealt.
function armouredHit(e, raw) {
  return Math.max(1, raw - e.armour);
}

function cancelBoss(state, e, by) {
  if (e.action === 'telegraph' || e.action === 'charge' || e.action === 'rear') {
    e.action = 'walk';
    e.actionT = 0;
    e.actionTimer = sec(ENEMIES[e.type].interval);
    emit(state, 'bossCancel', { id: e.id, by });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- commands
export function applyCommand(state, cmd) {
  if (!cmd || typeof cmd !== 'object') return { ok: false, reason: 'bad' };
  if (state.phase !== 'play') return { ok: false, reason: 'over' };
  switch (cmd.type) {
    case 'build': {
      const spot = spotIndex(cmd.spot);
      if (!(spot >= 0 && spot < state.towers.length)) return { ok: false, reason: 'bad' };
      if (!TOWERS[cmd.kind]) return { ok: false, reason: 'bad' };
      if (state.towers[spot]) return { ok: false, reason: 'occupied' };
      const cost = TOWERS[cmd.kind].levels[0].cost;
      if (state.coins < cost) return { ok: false, reason: 'coins' };
      state.coins -= cost;
      const mat = MAP.mats[spot];
      const t = {
        id: state.nextId++, spot, kind: cmd.kind, level: 1, spent: cost, lastCost: cost, lastActionTick: state.tick,
        x: mat.x, z: mat.z,
        // A new tower inherits what was left of the cooldown of the last sold tower of its kind (on any mat),
        // so selling and rebuilding inside the 5 s refund window cannot fire faster (review round 1).
        cooldown: Math.max(0, state.kindReady[cmd.kind] - state.tick), windup: 0, startledT: 0, aimX: mat.x, aimZ: mat.z + 1, staggerT: sec(CONST.staggerEvery), emberT: CONST.emberPeriod,
      };
      state.towers[spot] = t;
      emit(state, 'build', { spot, kind: cmd.kind, towerId: t.id, cost });
      if (!state.firstBuild) {
        state.firstBuild = true;
        if (state.wave === 0 && state.countdown > 0) {
          const c = Math.min(state.countdown, sec(CONST.firstBuildCountdown));
          if (c !== state.countdown) { state.countdown = c; emit(state, 'countdown', { ticks: c }); }
        }
      }
      return { ok: true };
    }
    case 'upgrade': {
      const spot = spotIndex(cmd.spot);
      const t = state.towers[spot];
      if (!t) return { ok: false, reason: 'empty' };
      const cost = upgradeCost(t.kind, t.level);
      if (cost == null) return { ok: false, reason: 'maxLevel' };
      if (state.coins < cost) return { ok: false, reason: 'coins' };
      state.coins -= cost;
      t.level++;
      t.spent += cost;
      t.lastCost = cost;
      t.lastActionTick = state.tick;
      emit(state, 'upgrade', { spot, level: t.level, cost });
      return { ok: true };
    }
    case 'sell': {
      const spot = spotIndex(cmd.spot);
      const t = state.towers[spot];
      if (!t) return { ok: false, reason: 'empty' };
      const undo = state.tick - t.lastActionTick < CONST.undoTicks;
      const refund = sellValue(state, spot);
      state.coins += refund;
      state.kindReady[t.kind] = Math.max(state.kindReady[t.kind], state.tick + (t.cooldown || 0));
      state.towers[spot] = null;
      emit(state, 'sell', { spot, refund, undo });
      return { ok: true };
    }
    case 'callWave': {
      if (!(state.countdown > 0) || state.wave >= WAVES.length) return { ok: false, reason: 'noCountdown' };
      let remain = state.countdown / 60;
      if (state.wave === 0) remain = Math.min(remain, CONST.callCapOpening);
      const bonus = Math.floor(CONST.callPayPerSec * remain);
      addCoins(state, bonus);
      const callScore = Math.floor(CONST.callScorePerSec * remain);
      state.scoreRaw += callScore;
      updateScore(state);
      state.stats.called++;
      emit(state, 'callWave', { bonus, score: callScore });
      launchWave(state);
      return { ok: true, bonus };
    }
    case 'drum': {
      const d = state.drum;
      if (d.meter < d.max) return { ok: false, reason: 'notReady' };
      // A full meter is never spent on an empty yard (review round 1).
      if (!state.enemies.some((e) => e.hp > 0)) return { ok: false, reason: 'empty' };
      const ids = [];
      const stun = sec(CONST.drumStun);
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        ids.push(e.id);
        const dealt = CONST.drumDmg;
        e.hp -= dealt;
        state.stats.dmgByKind.drum += dealt;
        e.hitFlashTick = state.tick;
        emit(state, 'hit', { id: e.id, dmg: dealt, armoured: false, source: 'drum', x: e.x, y: e.y, z: e.z });
        if (e.boss) {
          cancelBoss(state, e, 'drum');
          e.stunT = Math.max(e.stunT, sec(CONST.drumBossStun));
        } else {
          e.stunT = Math.max(e.stunT, stun);
        }
        e.dashT = 0;
        foxCheck(state, e);
      }
      d.meter = 0;
      d.lockT = sec(CONST.drumLock);
      emit(state, 'drum', { ids });
      return { ok: true };
    }
    default:
      return { ok: false, reason: 'bad' };
  }
}

// ---------------------------------------------------------------- step
export function step(state) {
  if (state.phase !== 'play') return;

  for (const e of state.enemies) { e.px = e.x; e.py = e.y; e.pz = e.z; }
  for (const p of state.projectiles) { p.px = p.x; p.py = p.y; p.pz = p.z; }

  // countdown and launch
  if (state.countdown > 0) {
    state.countdown--;
    if (state.countdown === 0) launchWave(state);
  }

  // spawns
  const q = state.spawnQueue;
  let k = 0;
  while (k < q.length && q[k].tick <= state.tick) spawnEnemy(state, q[k++]);
  if (k > 0) q.splice(0, k);

  moveEnemies(state);
  updateTowers(state);
  updateProjectiles(state);
  applyStatus(state);
  resolveDeaths(state);
  waveBookkeeping(state);

  if (state.drum.lockT > 0) state.drum.lockT--;
  updateScore(state);

  if (state.crocks <= 0) {
    state.crocks = 0;
    state.phase = 'lost';
    emit(state, 'lose', { score: state.score, wave: state.wave });
  }
  state.tick++;
}

const PT = { x: 0, z: 0, heading: 0 };

function moveEnemies(state) {
  const list = state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.hp <= 0) continue;
    if (e.dashCd > 0) e.dashCd--;
    let v = 0;
    if (e.boss) v = bossTick(state, e);
    else if (e.stunT > 0) v = 0;
    else if (e.dashT > 0) { v = CONST.foxDashSpeed; e.dashT--; }
    else v = e.speed * (1 - e.slow);
    if (e.stunT > 0) { e.stunT--; v = 0; }
    if (e.flying) {
      e.a += v * DT;
      if (e.a >= e.arcLen) { leak(state, e); continue; }
      crowPoint(e);
    } else {
      e.s += v * DT;
      if (e.s >= PATH_LEN) { leak(state, e); continue; }
      pathPoint(e.s, e.lat, PT);
      e.x = PT.x; e.z = PT.z; e.heading = PT.heading;
    }
  }
}

// Boss action machine. Returns this tick's speed.
function bossTick(state, e) {
  const def = ENEMIES[e.type];
  if (e.stunT > 0) return 0;
  switch (e.action) {
    case 'walk':
      if (e.actionTimer > 0) e.actionTimer--;
      if (e.actionTimer <= 0) {
        const next = def.alternate ? e.nextAction : 'charge';
        if (def.alternate) e.nextAction = next === 'charge' ? 'roar' : 'charge';
        if (next === 'roar') { e.action = 'rear'; e.actionT = sec(CONST.bossRear); }
        else { e.action = 'telegraph'; e.actionT = sec(CONST.bossTelegraph); }
        emit(state, 'bossTelegraph', { id: e.id, action: next });
        return 0;
      }
      return e.speed * (1 - e.slow);
    case 'telegraph':
      if (--e.actionT <= 0) {
        e.action = 'charge';
        e.actionT = sec(CONST.bossCharge);
        emit(state, 'bossCharge', { id: e.id });
      }
      return 0;
    case 'charge': {
      const v = (ENEMIES[e.type].chargeSpeed || CONST.bossChargeSpeed) * (1 - e.slow);
      if (--e.actionT <= 0) { e.action = 'walk'; e.actionTimer = sec(def.interval); }
      return v;
    }
    case 'rear':
      if (--e.actionT <= 0) {
        const ids = [];
        const r2 = CONST.roarRadius * CONST.roarRadius;
        for (const t of state.towers) {
          if (!t) continue;
          const dx = t.x - e.x, dz = t.z - e.z;
          if (dx * dx + dz * dz <= r2) {
            t.startledT = sec(CONST.roarStartle);
            t.windup = 0;
            ids.push(t.id);
          }
        }
        emit(state, 'bossRoar', { id: e.id, towerIds: ids });
        e.action = 'walk';
        e.actionTimer = sec(def.interval);
      }
      return 0;
  }
  return 0;
}

function leak(state, e) {
  const def = ENEMIES[e.type];
  e.hp = 0;
  e.leaked = true;
  state.crocks -= def.leak;
  state.stats.leaked++;
  state.stats.byType[e.type].leaked++;
  const w = state.waves[e.wave - 1];
  if (w) { w.leaked++; w.alive--; }
  emit(state, 'leak', { id: e.id, enemyType: e.type, lost: def.leak, crocks: Math.max(0, state.crocks) });
}

function inRange2(t, e, r) {
  const dx = e.x - t.x, dz = e.z - t.z;
  return dx * dx + dz * dz <= r * r;
}

const TARGETS = [];

function updateTowers(state) {
  const towers = state.towers;
  const list = state.enemies;
  for (let s = 0; s < towers.length; s++) {
    const t = towers[s];
    if (!t) continue;
    if (t.startledT > 0) { t.startledT--; t.windup = 0; continue; }
    const st = TOWERS[t.kind].levels[t.level - 1];
    if (t.kind === 'sling') {
      if (t.cooldown > 0) t.cooldown--;
      if (t.cooldown > 0) continue;
      TARGETS.length = 0;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.hp > 0 && inRange2(t, e, st.range)) TARGETS.push(e);
      }
      if (!TARGETS.length) continue;
      TARGETS.sort((a, b) => remainingDistance(a) - remainingDistance(b) || a.id - b.id);
      const ids = [];
      for (let k = 0; k < st.shots; k++) {
        const e = TARGETS[Math.min(k, TARGETS.length - 1)];
        ids.push(e.id);
        state.projectiles.push({
          id: state.nextId++, from: t.id, targetId: e.id,
          x: t.x, y: 0.75, z: t.z, px: t.x, py: 0.75, pz: t.z, t: 0, dur: CONST.pebbleTicks, dmg: st.dmg,
        });
      }
      t.aimX = TARGETS[0].x; t.aimZ = TARGETS[0].z;
      t.cooldown = sec(st.interval);
      emit(state, 'fire', { towerId: t.id, spot: t.spot, kind: t.kind, targetIds: ids });
    } else if (t.kind === 'ember') {
      if (--t.emberT > 0) {
        if (st.smoulder) markSmoulderRing(t, st, list);
        continue;
      }
      t.emberT = CONST.emberPeriod;
      const ids = [], armouredIds = [];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.hp <= 0 || e.flying || !inRange2(t, e, st.range)) continue;
        const dealt = armouredHit(e, st.tick);
        e.hp -= dealt;
        state.stats.dmgByKind.ember += dealt;
        e.hitFlashTick = state.tick;
        ids.push(e.id);
        if (st.tick - dealt >= 0.4 * st.tick) armouredIds.push(e.id);
        foxCheck(state, e);
      }
      if (st.smoulder) markSmoulderRing(t, st, list);
      if (ids.length) emit(state, 'emberTick', { towerId: t.id, ids, armouredIds });
    } else if (t.kind === 'brazier') {
      const burn = st.burn * DT;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.hp <= 0 || !inRange2(t, e, st.range)) continue;
        e.hp -= burn;
        state.stats.dmgByKind.brazier += burn;
        if (st.slow > e.slowCand) e.slowCand = st.slow;
      }
      if (st.stagger) {
        if (--t.staggerT <= 0) {
          t.staggerT = sec(CONST.staggerEvery);
          const ids = [];
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (e.hp <= 0 || e.flying || e.boss || !inRange2(t, e, st.range)) continue;
            e.s = Math.max(0, e.s - CONST.staggerDist);
            pathPoint(e.s, e.lat, PT);
            e.x = PT.x; e.z = PT.z;
            ids.push(e.id);
          }
          if (ids.length) emit(state, 'stagger', { towerId: t.id, ids });
        }
      }
    } else if (t.kind === 'gong') {
      if (t.windup > 0) {
        if (--t.windup === 0) gongStrike(state, t, st);
        continue;
      }
      if (t.cooldown > 0) { t.cooldown--; continue; }
      let any = false;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.hp > 0 && !e.flying && inRange2(t, e, st.range)) { any = true; break; }
      }
      if (any) {
        t.windup = CONST.gongWindup;
        emit(state, 'windup', { towerId: t.id });
      }
    }
  }
}

function markSmoulderRing(t, st, list) {
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.hp > 0 && !e.flying && inRange2(t, e, st.range)) e.inSmoulderRing = true;
  }
}

function gongStrike(state, t, st) {
  const ids = [];
  const stun = sec(st.stun);
  const list = state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.hp <= 0 || e.flying || !inRange2(t, e, st.range)) continue;
    e.hp -= st.dmg;
    state.stats.dmgByKind.gong += st.dmg;
    e.hitFlashTick = state.tick;
    ids.push(e.id);
    emit(state, 'hit', { id: e.id, dmg: st.dmg, armoured: false, source: 'gong', x: e.x, y: e.y, z: e.z });
    if (e.boss) cancelBoss(state, e, 'gong');
    else { e.stunT = Math.max(e.stunT, stun); e.dashT = 0; }
    foxCheck(state, e);
  }
  t.cooldown = sec(st.interval);
  emit(state, 'strike', { towerId: t.id, spot: t.spot, radius: st.range, ids });
}

function updateProjectiles(state) {
  const ps = state.projectiles;
  let w = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const e = findEnemy(state, p.targetId);
    const alive = e && e.hp > 0;
    const left = p.dur - p.t;
    if (alive) {
      const ty = e.flying ? e.y : 0.25;
      p.x += (e.x - p.x) / left;
      p.y += (ty - p.y) / left;
      p.z += (e.z - p.z) / left;
    }
    p.t++;
    if (p.t >= p.dur) {
      if (alive) {
        const dealt = armouredHit(e, p.dmg);
        e.hp -= dealt;
        state.stats.dmgByKind.sling += dealt;
        e.hitFlashTick = state.tick;
        emit(state, 'hit', { id: e.id, dmg: dealt, armoured: p.dmg - dealt >= 0.4 * p.dmg, source: 'sling', x: e.x, y: e.y, z: e.z });
        foxCheck(state, e);
      } else {
        emit(state, 'fizzle', { x: p.x, z: p.z });
      }
      continue;
    }
    ps[w++] = p;
  }
  ps.length = w;
}

function applyStatus(state) {
  const hold = sec(CONST.slowHold);
  const smoulderTicks = sec(CONST.smoulderSec);
  const smoulderDmg = TOWERS.ember.levels[2].smoulder * DT;
  for (const e of state.enemies) {
    if (e.hp <= 0) { e.slowCand = 0; e.inSmoulderRing = false; continue; }
    if (e.slowCand > 0) {
      const s = e.boss ? e.slowCand * CONST.bossSlowFactor : e.slowCand;
      e.slow = s;
      e.slowT = hold;
      if (e.dashT > 0) e.dashT = 0;
      e.slowCand = 0;
    } else if (e.slowT > 0) {
      if (--e.slowT === 0) e.slow = 0;
    }
    if (e.inSmoulderRing) {
      e.smoulderT = smoulderTicks;
      e.inSmoulderRing = false;
    } else if (e.smoulderT > 0) {
      e.smoulderT--;
      e.hp -= smoulderDmg;
      state.stats.dmgByKind.ember += smoulderDmg;
    }
  }
}

function resolveDeaths(state) {
  const list = state.enemies;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.hp > 0) { list[w++] = e; continue; }
    if (e.leaked) continue;
    const def = ENEMIES[e.type];
    const bounty = def.bounty;
    state.stats.chased++;
    state.stats.byType[e.type].chased++;
    if (bounty) addCoins(state, bounty);
    state.scoreRaw += bounty * CONST.bountyScore + (def.score || 0);
    const d = state.drum;
    if (d.lockT <= 0 && bounty > 0 && d.meter < d.max) {
      d.meter = Math.min(d.max, d.meter + bounty);
      if (d.meter >= d.max) emit(state, 'drumReady', {});
    }
    const wv = state.waves[e.wave - 1];
    if (wv) wv.alive--;
    emit(state, 'chased', { id: e.id, enemyType: e.type, bounty, wave: e.wave, x: e.x, y: e.y, z: e.z });
  }
  list.length = w;
}

// Review round 2: the boss wave holds the countdown only while its boss is in the first half of the path
// and for at most CONST.bossBlockSec after the wave's last spawn. Then the next wave can come (or be called).
function bossBlocks(state, n) {
  const w = state.waves[n - 1];
  if (w.lastSpawnTick >= 0 && state.tick - w.lastSpawnTick >= sec(CONST.bossBlockSec)) return false;
  for (const e of state.enemies) if (e.boss && e.wave === n && e.hp > 0 && e.s < CONST.bossBlockS) return true;
  return false;
}

function waveBookkeeping(state) {
  const total = WAVES.length;
  // clears
  const last = Math.min(state.wave, total - 1);
  for (let i = 0; i < last; i++) {
    const w = state.waves[i];
    if (w.cleared || !w.launched || w.spawned < w.total || w.alive > 0) continue;
    w.cleared = true;
    w.perfect = w.leaked === 0;
    const bonus = CONST.clearBonusBase + CONST.clearBonusPerWave * w.n;
    addCoins(state, bonus);
    if (w.perfect) state.scoreRaw += CONST.perfectScore;
    emit(state, 'waveClear', { n: w.n, bonus, perfect: w.perfect });
  }

  // countdown after the last spawn of the latest wave
  const n = state.wave;
  if (n > 0 && n < total && state.countdown < 0 && state.countdownFor < n) {
    const w = state.waves[n - 1];
    if (w.spawned >= w.total) {
      if (bossBlocks(state, n)) {
        state.countdownBlockedByBoss = true;
      } else {
        state.countdownBlockedByBoss = false;
        state.countdownFor = n;
        state.countdown = sec(state.diff.countdown);
        state.shortcutUsed = false;
        emit(state, 'countdown', { ticks: state.countdown });
      }
    }
  }

  // clear shortcut
  if (n > 0 && state.countdown > 0 && !state.shortcutUsed && state.enemies.length === 0 && state.spawnQueue.length === 0) {
    state.shortcutUsed = true;
    const c = Math.min(state.countdown, sec(CONST.clearShortcut));
    if (c !== state.countdown) { state.countdown = c; emit(state, 'countdown', { ticks: c }); }
  }

  // win
  if (n === total && state.crocks > 0 && state.waves[total - 1].cleared === false) {
    const w = state.waves[total - 1];
    if (w.spawned >= w.total && w.total > 0 && state.enemies.length === 0 && state.spawnQueue.length === 0) {
      w.cleared = true;
      w.perfect = w.leaked === 0;
      if (w.perfect) state.scoreRaw += CONST.perfectScore;
      state.scoreRaw += CONST.crockScore * state.crocks;
      updateScore(state);
      state.phase = 'won';
      emit(state, 'win', { score: state.score, crocks: state.crocks });
    }
  }
}

// ---------------------------------------------------------------- hashing
function canon(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return Number.isFinite(v) ? v.toFixed(5) : 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  const keys = Object.keys(v).filter((k) => k !== 'events' && k !== 'diff').sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}

export function hashState(state) {
  const str = canon(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export { MAP, TOWERS, TOWER_KINDS, ENEMIES, WAVES, DIFFICULTY, CONST, SCENARIOS };
