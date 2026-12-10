// 장독대 수비대 data tables. Pure constants, no imports.
// Times are seconds, distances are tiles. game.js converts seconds to ticks with Math.round(sec * 60).
// [T] values follow SPEC.md section 3 unless a line says "tuned"; the tuning log is in the handoff NOTES.md.
//
// Wave table totals (section 3.5, after review round 2): spans 189.05 s, bounty 2,160 (normal),
// 161 mice, 47 raccoons, 49 crows, 39 hedgehogs, 35 foxes, 1 boar, 1 big boar.
// Wave composition is unchanged; round 2 added 20% to the W13 to W16 group counts.
// Tuned values are marked "tuned: spec X".

export const DT = 1 / 60;
export const sec = (s) => Math.round(s * 60);

export const MAP = {
  slab: { x0: -5.8, x1: 5.8, z0: -3.9, z1: 3.9 },
  backWall: { z: -3.72, thick: 0.36, innerZ: -3.54, h: 0.7 },
  leftWall: { x: -5.5, thick: 0.36, innerX: -5.32, h: 0.7, gateZ0: -2.55, gateZ1: -1.45 },
  path: [[-5.5, -2], [-3, -2], [-3, 1.5], [0, 1.5], [0, -1.5], [2.8, -1.5], [2.8, 1.8], [4.2, 1.8]],
  pathWidth: 0.9,
  pathLength: 19.5,
  base: { x0: 4.3, x1: 5.5, z0: 0.6, z1: 3.3, h: 0.25 },
  crowTarget: [4.9, 1.9],
  crowStartZ: -3.8,
  crowHeight: 1.2,
  matRadius: 0.4,
  // Spot index order A=0 .. J=9.
  mats: [
    { key: 'A', x: -4.2, z: -0.5 },
    { key: 'B', x: -1.5, z: 0.0 },
    { key: 'C', x: -4.3, z: -3.05 },
    { key: 'D', x: 1.4, z: 0.1 },
    { key: 'E', x: -1.5, z: 2.75 },
    { key: 'F', x: 1.4, z: -2.75 },
    { key: 'G', x: 4.15, z: -0.4 },
    { key: 'H', x: 3.5, z: 3.0 },
    { key: 'I', x: -4.15, z: 1.35 },
    { key: 'J', x: -1.5, z: -2.4 },
  ],
  // View-only props; the sim tests check that they clear the mats and the path.
  scenery: [
    { kind: 'lantern', x: -3.9, z: -1.15, r: 0.12 },
    { kind: 'lantern', x: 0.7, z: 2.5, r: 0.12 },
    { kind: 'lantern', x: 3.6, z: -2.6, r: 0.12 },
    { kind: 'tree', x: 4.8, z: -3.05, r: 0.2 },
    { kind: 'drum', x: 5.05, z: 0.15, r: 0.45 },
    // review round 1: moved in from (-4.95, 3.45), where the stone ring cut into the left wall and hung over the slab edge
    { kind: 'well', x: -4.55, z: 3.15, r: 0.36 },
    { kind: 'post', x: -5.0, z: -2.88, r: 0.12 }, // carved guardian post by the gate (review round 1)
  ],
};

export const SPOT_KEYS = MAP.mats.map((m) => m.key);
export function spotIndex(keyOrIndex) {
  if (typeof keyOrIndex === 'number') return keyOrIndex;
  return SPOT_KEYS.indexOf(keyOrIndex);
}

export const TOWER_KINDS = ['sling', 'ember', 'brazier', 'gong'];

// levels[i] is level i+1. cost = price to build (L1) or to upgrade into that level.
export const TOWERS = {
  sling: {
    name: '새총 허수아비', air: true,
    levels: [
      { cost: 50, dmg: 10, interval: 0.833, range: 2.6, shots: 1 },
      { cost: 80, dmg: 12, interval: 0.667, range: 2.8, shots: 1 }, // tuned: spec 16
      { cost: 160, dmg: 22, interval: 0.556, range: 3.0, shots: 2 }, // tuned: spec 24
    ],
  },
  ember: {
    name: '쥐불 깡통', air: false,
    levels: [
      { cost: 70, range: 1.7, tick: 3.6, smoulder: 0 }, // tuned: spec 3.2
      { cost: 100, range: 1.9, tick: 5.8, smoulder: 0 }, // tuned: spec 5.2
      { cost: 190, range: 2.1, tick: 8.9, smoulder: 8 }, // tuned: spec 8
    ],
  },
  brazier: {
    name: '고추 화로', air: true,
    levels: [
      { cost: 60, range: 1.8, slow: 0.3, burn: 5, stagger: false },
      { cost: 90, range: 2.0, slow: 0.4, burn: 10, stagger: false }, // tuned: spec 9
      { cost: 170, range: 2.2, slow: 0.5, burn: 16, stagger: true }, // tuned: spec 15
    ],
  },
  gong: {
    name: '큰 징', air: false,
    levels: [
      { cost: 90, interval: 2.6, range: 2.0, dmg: 28, stun: 0.35 }, // tuned: spec 110 (review round 2: 5 damage per coin against 16 to 27 for the others; a dmg 34 / stun 0.44 buff made balanced normal too safe, median 9 crocks)
      { cost: 130, interval: 2.3, range: 2.2, dmg: 48, stun: 0.5 },
      { cost: 240, interval: 2.0, range: 2.4, dmg: 80, stun: 0.7 },
    ],
  },
};

export const ENEMIES = {
  mouse: { name: '생쥐', hp: 18, speed: 1.7, armour: 0, bounty: 3, leak: 1 },
  raccoon: { name: '너구리', hp: 56, speed: 1.0, armour: 0, bounty: 6, leak: 1 },
  hedgehog: { name: '고슴도치', hp: 110, speed: 0.7, armour: 6, // tuned: spec armour 5
    bounty: 12, leak: 1 },
  crow: { name: '까마귀', hp: 40, speed: 1.2, armour: 0, bounty: 8, leak: 1, flying: true },
  fox: { name: '여우', hp: 110, speed: 1.3, armour: 0, bounty: 11, leak: 1 },
  boar: { name: '멧돼지', hp: 1000, // tuned: spec 1500 (round 1: 1050; round 2: 1000, the W8 boar reached the crocks on 11/20 normal seeds)
    // Review round 1: with HP at the -30% limit the boar still leaked on every seed and difficulty,
    // so its movement was tuned instead. The balanced bot now chases it on easy 20/20 and normal 9/20.
    speed: 0.44, // tuned: spec 0.55
    chargeSpeed: 1.75, // tuned: spec 2.2 (CONST.bossChargeSpeed, still used by the big boar)
    armour: 3, bounty: 150, leak: 3, boss: true,
    interval: 8, // tuned: spec 7
    alternate: false },
  bigboar: { name: '큰 멧돼지', hp: 3500, // tuned: spec 5200 (round 1: 2500, never got past s 11.5; round 2: 3500)
    speed: 0.45, armour: 4, bounty: 0, score: 3000, leak: 5, boss: true, interval: 6, alternate: true },
};

// Each group: [type, count, interval s, at s].
export const WAVES = [
  [['mouse', 6, 1.4, 0]],
  [['raccoon', 6, 1.6, 0]],
  [['mouse', 12, 0.7, 0], ['raccoon', 3, 1.5, 9]],
  [['crow', 4, 1.6, 0], ['mouse', 8, 0.8, 0.4]],
  [['hedgehog', 4, 2.2, 0], ['raccoon', 6, 1.4, 1]],
  [['mouse', 20, 0.45, 0]],
  [['fox', 5, 1.8, 0], ['mouse', 8, 0.8, 2]],
  [['boar', 1, 0, 0], ['mouse', 10, 0.6, 3]],
  [['crow', 8, 1.2, 0], ['hedgehog', 5, 2.0, 2]],
  [['fox', 8, 1.4, 0], ['raccoon', 8, 1.4, 0.7]],
  [['mouse', 8, 0.35, 0], ['mouse', 8, 0.35, 4], ['mouse', 8, 0.35, 8], ['mouse', 8, 0.35, 12]],
  [['hedgehog', 8, 1.6, 0], ['crow', 8, 1.6, 0.8]],
  // W13 to W16: group counts +20% in review round 2 (spec 8/8/8, 14/14, 10/10/10/20, 12/20)
  [['fox', 10, 1.6, 0], ['hedgehog', 10, 1.8, 1], ['raccoon', 10, 1.6, 2]],
  [['crow', 17, 0.9, 0], ['mouse', 17, 0.9, 0.45]],
  [['fox', 12, 1.6, 0], ['crow', 12, 1.6, 0.5], ['hedgehog', 12, 1.6, 1], ['mouse', 24, 0.8, 2]],
  [['bigboar', 1, 0, 0], ['raccoon', 14, 1.5, 2], ['mouse', 24, 0.7, 8]],
];

export const DIFFICULTY = {
  easy: { id: 'easy', label: '쉬움', crocks: 12, coins: 200, hp: 0.8, countdown: 12, mult: 0.8 },
  normal: { id: 'normal', label: '보통', crocks: 10, coins: 160, hp: 1.0, countdown: 12, mult: 1.0 },
  hard: { id: 'hard', label: '어려움', crocks: 8, coins: 140, hp: 1.15, // tuned: spec 1.25
    countdown: 10, mult: 1.3 },
};

export const CONST = {
  hpPerWave: 0.12, // tuned: spec 0.09
  // Review round 2: from W12 on non-boss HP grows a further 0.2 per wave (W12 +0.2 ... W16 +1.0),
  // because the maxed yard chased every late animal in the first quarter of the path.
  hpLateFrom: 12,
  hpLatePerWave: 0.2,
  openingCountdown: 15,
  firstBuildCountdown: 6,
  clearShortcut: 6,
  callCapOpening: 6,
  callPayPerSec: 1, // tuned: spec 2 (review round 2: early calls were free coins)
  callScorePerSec: 10, // review round 2: the rest of the early-call reward is score, not coins
  clearBonusBase: 10,
  clearBonusPerWave: 3,
  perfectScore: 200,
  crockScore: 500,
  bountyScore: 10,
  sellRate: 0.7,
  undoTicks: 300,
  pebbleTicks: 15,
  emberPeriod: 12,
  smoulderSec: 1,
  slowHold: 0.3,
  bossSlowFactor: 0.5,
  staggerEvery: 4,
  staggerDist: 0.4,
  gongWindup: 15,
  foxDashSec: 0.8,
  foxDashSpeed: 2.4,
  foxDashCd: 3,
  bossFirstTimer: 4,
  bossBlockS: 9.75, // review round 2: a boss holds the countdown only in the first half of the path
  bossBlockSec: 15, // and for at most 15 s after its wave's last spawn
  bossTelegraph: 0.8,
  bossCharge: 1.5,
  bossChargeSpeed: 2.2,
  bossRear: 1.0,
  roarRadius: 2.2,
  roarStartle: 1.5,
  drumMax: 100,
  drumDmg: 32, // tuned: spec 30
  drumStun: 2.0,
  drumBossStun: 1.0,
  drumLock: 2.0,
  arcSamples: 64,
};

// Preview scenarios (normal difficulty). Builds use mat letters.
export const SCENARIOS = {
  A: {
    // Changed from the spec: ember A at L1 (spec L2) and coins 600 (spec 700), still leaving 130.
    // With L2 the 240-tick warm-up left fewer than 4 animals on 12 of 40 seeds; with L1, on none.
    startWave: 7, coins: 580, crocks: 9, drum: 80, // round 2: 600 -> 580 for the cheaper gong, still leaving 130
    builds: [['B', 'sling', 2], ['D', 'brazier', 1], ['A', 'ember', 1], ['G', 'gong', 1], ['J', 'sling', 1], ['I', 'sling', 1]],
    bot: [['build', 'F', 'sling'], ['upgrade', 'D'], ['upgrade', 'G'], ['upgrade', 'J']],
  },
  B: {
    startWave: 12, coins: 1610, crocks: 8, drum: 60, // round 2: 1650 -> 1610 for the cheaper gong, still leaving 510
    builds: [['B', 'sling', 3], ['D', 'brazier', 2], ['J', 'sling', 2], ['A', 'ember', 2], ['G', 'gong', 2], ['F', 'sling', 1], ['E', 'gong', 1]],
    bot: [['build', 'C', 'sling'], ['upgrade', 'F'], ['upgrade', 'E']],
  },
};
