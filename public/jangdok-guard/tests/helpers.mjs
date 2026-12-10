// Shared test helpers (not a test file).
import { createGame, step, applyCommand, drainEvents, _testSpawn, pathPoint, PATH_LEN } from '../src/game.js?v=1';
import { createBot } from '../src/bot.js?v=1';
import { TOWERS, MAP, spotIndex } from '../src/data.js?v=1';

export const MAX_TICKS = 60 * 60 * 12; // 12 sim minutes: a run that long is a bug

// Steps n ticks (stops early when the game ends). Returns every event drained on the way.
export function run(state, ticks, keepEvents = true) {
  const out = [];
  for (let i = 0; i < ticks && state.phase === 'play'; i++) {
    step(state);
    const ev = drainEvents(state);
    if (keepEvents) for (const e of ev) { e.tick = state.tick - 1; out.push(e); }
  }
  return out;
}

// Steps until pred(state) is true. Throws instead of spinning when the game ends or maxTicks pass,
// because node:test cannot interrupt a synchronous loop.
export function runUntil(state, pred, maxTicks = 60 * 60 * 3, out = null) {
  for (let i = 0; i < maxTicks; i++) {
    if (pred(state)) return out;
    if (state.phase !== 'play') throw new Error(`runUntil: game ended (${state.phase}) at tick ${state.tick}`);
    const ev = run(state, 1);
    if (out) out.push(...ev);
  }
  if (pred(state)) return out;
  throw new Error(`runUntil: condition not met within ${maxTicks} ticks`);
}

// Replays a command log [{tick, cmd}] from a fresh game until tick `until` (or the end).
export function replay(seed, diff, log, until = MAX_TICKS) {
  const s = createGame({ seed, difficulty: diff });
  let k = 0;
  while (s.tick < until && s.phase === 'play') {
    while (k < log.length && log[k].tick === s.tick) applyCommand(s, log[k++].cmd);
    step(s);
    drainEvents(s);
  }
  return s;
}

// Builds and upgrades through commands. Adds the coins it needs so tests stay focused.
export function place(state, spot, kind, level = 1) {
  spot = spotIndex(spot);
  const need = TOWERS[kind].levels.slice(0, level).reduce((a, l) => a + l.cost, 0);
  state.coins += need;
  let r = applyCommand(state, { type: 'build', spot, kind });
  if (!r.ok) throw new Error('place build ' + r.reason);
  for (let l = 1; l < level; l++) {
    r = applyCommand(state, { type: 'upgrade', spot });
    if (!r.ok) throw new Error('place upgrade ' + r.reason);
  }
  drainEvents(state);
  return state.towers[spot];
}

export function spawnTest(state, type, where) {
  return _testSpawn(state, type, where);
}

// A quiet board for unit tests: no countdown, so no wave ever launches.
export function quietGame(opts = {}) {
  const s = createGame({ seed: 1, ...opts });
  s.countdown = -1;
  s.firstBuild = true;
  s.countdownFor = 99;
  return s;
}

// Full bot run. Returns a compact summary for tests and the balance report.
export function runBot({ seed = 1, difficulty = 'normal', bot = {}, thinkEvery = 30, maxTicks = MAX_TICKS, record = false } = {}) {
  const s = createGame({ seed, difficulty });
  const b = createBot(bot);
  const log = [];
  const coinsAtWave = [];
  const leakedAt = [];
  let drums = 0, cmds = 0;
  const bossMaxS = {}; // per boss type: the furthest path distance reached
  while (s.phase === 'play' && s.tick < maxTicks) {
    if (s.tick % thinkEvery === 0) {
      const cmd = b.think(s);
      if (cmd) {
        const r = applyCommand(s, cmd);
        if (r.ok) {
          cmds++;
          if (cmd.type === 'drum') drums++;
          if (record) log.push({ tick: s.tick, cmd });
        }
      }
    }
    step(s);
    const ev = drainEvents(s);
    for (const e of ev) {
      if (e.type === 'waveStart') coinsAtWave[e.n] = s.coins;
    }
    for (const e of s.enemies) if (e.boss) bossMaxS[e.type] = Math.max(bossMaxS[e.type] || 0, e.s);
  }
  for (const w of s.waves) leakedAt.push(w.leaked);
  return {
    state: s, seed, difficulty,
    result: s.phase, crocks: s.crocks, wave: s.wave, ticks: s.tick, seconds: s.tick / 60,
    earned: s.stats.earned, coinsAtWave, leakedAt, drums, cmds, log, bossMaxS,
    bossLeaked: { boar: s.stats.byType.boar.leaked, bigboar: s.stats.byType.bigboar.leaked },
    lostAtWave: s.phase === 'lost' ? s.wave : null,
  };
}

// Path distances s whose centreline point lies within r of a mat (sampled every 0.05).
export function sInRange(spot, r) {
  const m = MAP.mats[spotIndex(spot)];
  const out = [];
  for (let s = 0; s < PATH_LEN; s += 0.05) {
    const p = pathPoint(s);
    if (Math.hypot(p.x - m.x, p.z - m.z) <= r) out.push(+s.toFixed(2));
  }
  return out;
}

// Pins an enemy in place (a long stun) so range tests do not depend on walking speed.
export function pin(e) { e.stunT = 1e6; return e; }
