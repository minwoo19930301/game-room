// Balance report (not a test). Run: node public/jangdok-guard/tests/balance.mjs [seeds=20] [--detail]
// Prints per difficulty and bot variant: wins, crocks left, run length, coins at wave starts, leaks per wave,
// then per-seed rows (seeds 1..3) for each difficulty with gold over time and the waves that leaked.
import { runBot } from './helpers.mjs';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) || 20);
const detail = args.includes('--detail');
const seeds = Array.from({ length: N }, (_, i) => i + 1);

const VARIANTS = [
  ['balanced normal', { difficulty: 'normal', bot: { plan: 'balanced' } }],
  ['balanced normal, no drum', { difficulty: 'normal', bot: { plan: 'balanced', drum: false } }],
  ['balanced easy', { difficulty: 'easy', bot: { plan: 'balanced' } }],
  ['balanced hard', { difficulty: 'hard', bot: { plan: 'balanced' } }],
  ['balanced normal, early calls', { difficulty: 'normal', bot: { plan: 'balanced', callEarly: true } }],
  ['none normal', { difficulty: 'normal', bot: { plan: 'none' } }],
  ['only sling', { difficulty: 'normal', bot: { plan: 'only', kinds: ['sling'] } }],
  ['only ember', { difficulty: 'normal', bot: { plan: 'only', kinds: ['ember'] } }],
  ['only brazier', { difficulty: 'normal', bot: { plan: 'only', kinds: ['brazier'] } }],
  ['only gong', { difficulty: 'normal', bot: { plan: 'only', kinds: ['gong'] } }],
];

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
const pad = (s, n) => String(s).padEnd(n);

const t0 = Date.now();
console.log(`seeds 1..${N}\n`);
console.log(pad('variant', 30) + pad('wins', 7) + pad('crocks med/min/max', 20) + pad('lost at waves', 26) + pad('run s med', 10) + 'earned/3550');
const all = {};
for (const [name, opt] of VARIANTS) {
  const rs = seeds.map((seed) => runBot({ seed, ...opt }));
  all[name] = rs;
  const wins = rs.filter((r) => r.result === 'won');
  const crocks = rs.map((r) => r.crocks);
  const lost = rs.filter((r) => r.result === 'lost').map((r) => r.lostAtWave);
  const lostStr = lost.length ? `${Math.min(...lost)}..${Math.max(...lost)} (med ${med(lost)})` : '-';
  const runS = wins.length ? med(wins.map((r) => r.seconds)).toFixed(0) : '-';
  const eco = med(rs.map((r) => r.earned / 3550)).toFixed(2);
  console.log(pad(name, 30) + pad(`${wins.length}/${N}`, 7) + pad(`${med(crocks)}/${Math.min(...crocks)}/${Math.max(...crocks)}`, 20) + pad(lostStr, 26) + pad(runS, 10) + eco);
}

function waveTable(name) {
  const rs = all[name];
  console.log(`\n${name}: per wave, total leaks over ${N} seeds and median coins at the wave start`);
  const line1 = [], line2 = [];
  for (let w = 1; w <= 16; w++) {
    line1.push(String(rs.reduce((a, r) => a + (r.leakedAt[w - 1] || 0), 0)).padStart(5));
    const c = rs.map((r) => r.coinsAtWave[w]).filter((v) => v != null);
    line2.push(String(c.length ? med(c) : '-').padStart(5));
  }
  console.log('wave  ' + Array.from({ length: 16 }, (_, i) => String(i + 1).padStart(5)).join(''));
  console.log('leaks ' + line1.join(''));
  console.log('coins ' + line2.join(''));
}
for (const name of ['balanced normal', 'balanced normal, no drum', 'balanced easy', 'balanced hard', 'only sling', 'only brazier']) waveTable(name);

// Per seed, per difficulty: result, crocks left, coins at each wave start (gold over time), waves that leaked.
console.log('\nper seed (balanced bot): result, crocks left, run s, coins at wave starts W1..W16, leaks by wave');
for (const difficulty of ['easy', 'normal', 'hard']) {
  for (const seed of seeds.slice(0, Math.min(3, N))) {
    const r = runBot({ seed, difficulty, bot: { plan: 'balanced' } });
    const coins = Array.from({ length: 16 }, (_, i) => r.coinsAtWave[i + 1] ?? '-').join(' ');
    const leaks = r.leakedAt.map((n, i) => (n ? `W${i + 1}x${n}` : '')).filter(Boolean).join(' ') || 'none';
    console.log(`${pad(difficulty, 7)} seed ${pad(seed, 3)} ${pad(r.result, 5)} crocks ${pad(r.crocks, 3)} ${pad(r.seconds.toFixed(0) + 's', 5)} coins [${coins}] leaks ${leaks}`);
  }
}

// Review round 2 targets: pressure belongs late, and early calls must cost something.
{
  const bal = all['balanced normal'], hard = all['balanced hard'], early = all['balanced normal, early calls'];
  const reach = (rs) => rs.filter((r) => r.bossLeaked.boar > 0).length;
  const lateLeakSeeds = bal.filter((r) => r.leakedAt.slice(11, 16).some((n) => n > 0)).length;
  const bigS = bal.filter((r) => r.bossMaxS.bigboar != null).map((r) => r.bossMaxS.bigboar);
  console.log('\nround 2 targets');
  console.log(`W8 boar reaches the crocks: normal ${reach(bal)}/${N} (target <= 30%), hard ${reach(hard)}/${N}`);
  console.log(`big boar max s, balanced normal: median ${med(bigS).toFixed(1)} (target >= 14), min ${Math.min(...bigS).toFixed(1)}, max ${Math.max(...bigS).toFixed(1)}`);
  console.log(`seeds with a leak in W12..W16, balanced normal: ${lateLeakSeeds}/${N} (target >= 1)`);
  console.log(`early calls: median crocks ${med(early.map((r) => r.crocks))} vs ${med(bal.map((r) => r.crocks))} without (target <=), earned/3550 ${med(early.map((r) => r.earned / 3550)).toFixed(2)} (target <= 0.75), run ${med(early.filter((r) => r.result === 'won').map((r) => r.seconds)).toFixed(0)} s (target >= 270)`);
}

if (detail) {
  console.log('\nper seed, balanced normal: seed result crocks seconds drums');
  for (const r of all['balanced normal']) console.log(r.seed, r.result, r.crocks, r.seconds.toFixed(0), r.drums);
}
console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
