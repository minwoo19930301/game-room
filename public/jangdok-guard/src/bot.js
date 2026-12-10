// 장독대 수비대 scripted AI. Plays only through applyCommand-style commands.
// think(state) returns one command or null. Pure: no globals, no clocks.
import { TOWERS, SCENARIOS, spotIndex } from './data.js?v=1';
import { upgradeCost, remainingDistance } from './game.js?v=1';

// Plan lists are [T]: section 13 allows reordering them.
export const PLANS = {
  // Tuned from the spec list: the gong moved from G to D (it covers 8 tiles of path there and cancels
  // boar charges mid-board), G takes a sling for the last run, H a brazier, and C moved to the end.
  balanced: [
    ['build', 'B', 'sling'], ['build', 'J', 'sling'], ['build', 'A', 'ember'], ['upgrade', 'B'],
    ['build', 'D', 'gong'], ['build', 'G', 'sling'], ['upgrade', 'J'], ['build', 'H', 'brazier'],
    ['upgrade', 'A'], ['build', 'F', 'sling'], ['upgrade', 'D'], ['build', 'E', 'gong'],
    ['upgrade', 'G'], ['upgrade', 'B'], ['upgrade', 'J'], ['build', 'I', 'ember'], ['build', 'C', 'sling'],
  ],
  'preview-A': SCENARIOS.A.bot,
  'preview-B': SCENARIOS.B.bot,
};

const ONLY_ORDER = ['B', 'D', 'A', 'J', 'G', 'C', 'F', 'E', 'I', 'H'].map(spotIndex);

function cost(state, item) {
  if (item.type === 'build') return TOWERS[item.kind].levels[0].cost;
  const t = state.towers[item.spot];
  return t ? upgradeCost(t.kind, t.level) : null;
}

function valid(state, item) {
  const t = state.towers[item.spot];
  if (item.type === 'build') return !t;
  return !!t && upgradeCost(t.kind, t.level) != null;
}

// Lowest level first, lowest spot index first.
function lowestUpgrade(state) {
  let best = null;
  for (const t of state.towers) {
    if (!t || t.level >= 3) continue;
    if (!best || t.level < best.level) best = t;
  }
  return best ? { type: 'upgrade', spot: best.spot } : null;
}

export function createBot({ plan = 'balanced', drum = true, callEarly = false, kinds = null, list = null, lead = null } = {}) {
  const source = list || PLANS[plan] || [];
  const items = source.map(([type, spot, kind]) => ({ type, spot: spotIndex(spot), kind }));
  const announce = lead != null ? lead : plan.startsWith('preview') ? 36 : 0;
  let idx = 0;

  function nextItem(state) {
    if (plan === 'none') return null;
    if (plan === 'only') {
      const kind = kinds && kinds[0];
      for (const s of ONLY_ORDER) if (!state.towers[s]) return { type: 'build', spot: s, kind };
      return lowestUpgrade(state);
    }
    while (idx < items.length && !valid(state, items[idx])) idx++;
    if (idx < items.length) return items[idx];
    return lowestUpgrade(state);
  }

  const bot = {
    plan,
    intent: null,
    think(state) {
      if (state.phase !== 'play') return null;
      // 1. drum
      if (drum && state.drum.meter >= state.drum.max && drumWanted(state)) return { type: 'drum' };
      // 2. plan
      const item = nextItem(state);
      if (item) {
        const c = cost(state, item);
        if (c != null && state.coins >= c) {
          if (announce > 0) {
            if (!bot.intent || bot.intent.spot !== item.spot) {
              bot.intent = { spot: item.spot, untilTick: state.tick + announce };
              return null;
            }
            if (state.tick < bot.intent.untilTick) return null;
          }
          bot.intent = null;
          if (item === items[idx]) idx++;
          return item.type === 'build' ? { type: 'build', spot: item.spot, kind: item.kind } : { type: 'upgrade', spot: item.spot };
        }
      }
      // 3. early call
      if (callEarly && state.countdown > 180 && state.wave > 0) {
        let alive = 0, boss = false;
        for (const e of state.enemies) { if (e.hp > 0) { alive++; if (e.boss) boss = true; } }
        if (alive < 6 && !boss) return { type: 'callWave' };
      }
      return null;
    },
  };
  return bot;
}

function drumWanted(state) {
  let alive = 0;
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    alive++;
    const rem = remainingDistance(e);
    if (e.boss && rem <= 6) return true;
    // a charging boss is the best moment: the drum cancels the charge (added in review round 1,
    // when the boar was slowed and no longer reached 6 tiles inside the 26 s preview loop)
    if (e.boss && e.action === 'charge') return true;
    if (rem <= 2.5 && state.crocks <= 3) return true;
  }
  return alive >= 8;
}
