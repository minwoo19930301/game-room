// 장독대 수비대 audio: Web Audio with copied CC0 recordings (sfx/, credits in sfx/CREDITS.md).
// The context is created lazily on the first user gesture and never in preview.
// Only the brazier crackle is synthesised (short filtered noise pops).

const FILES = [
  'perc/woodblock', 'bowling/ball-drop', 'perc/castanet-roll', 'perc/triangle', 'ui/coin', 'ui/whoosh-ui', 'ui/click',
  'swing/bow-release-2', 'ball/mitt-pop-1', 'perc/snare-rim', 'swing/swoosh-light-1', 'swing/swoosh-light-2',
  'swing/swoosh-light-3', 'perc/crash', 'perc/big-drum-1', 'perc/big-drum-2', 'ui/pop', 'bowling/pin-single', 'ui/fail',
  'swing/rope-creak', 'ui/countdown-tick', 'perc/tambourine', 'swing/swoosh-heavy-1', 'gun/boss-roar', 'kart/crash-1',
  'kart/crash-2', 'ui/fanfare-win', 'crowd/cheer-small', 'ui/sting-lose', 'ui/ding',
];

export function createAudio({ preview = false, muted = false } = {}) {
  let ctx = null, master = null, duck = null, comp = null, noise = null;
  const buf = {};
  let isMuted = !!muted;
  let loaded = 0, failed = 0;
  // render-only RNG for pitch jitter (never the sim's)
  let seed = 0x9e3779b9;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // voice limits: at most 3 starts per 100 ms per sound, plus specific caps
  const starts = {};
  function allow(name, maxN = 3, windowS = 0.1) {
    const now = ctx.currentTime;
    const list = (starts[name] = (starts[name] || []).filter((t) => now - t < windowS));
    if (list.length >= maxN) return false;
    list.push(now);
    return true;
  }
  const lastAt = {};
  function every(key, gap) {
    const now = ctx.currentTime;
    if (lastAt[key] != null && now - lastAt[key] < gap) return false;
    lastAt[key] = now;
    return true;
  }

  function unlock() {
    if (preview) return null;
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3;
    comp.connect(ctx.destination);
    duck = ctx.createGain(); duck.gain.value = 1; duck.connect(comp);
    master = ctx.createGain(); master.gain.value = isMuted ? 0 : 1; master.connect(duck);
    // half a second of white noise for the crackle
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    for (const f of FILES) {
      fetch('sfx/' + f + '.mp3')
        .then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); })
        .then((a) => ctx.decodeAudioData(a))
        .then((b) => { buf[f] = b; loaded++; })
        .catch(() => { failed++; });
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // play(name, gain, rate, delay, opts): opts.lowpass, opts.attack
  function play(name, gain = 0.5, rate = 1, delay = 0, opts = {}) {
    if (!ctx || isMuted) return;
    const b = buf[name];
    if (!b) return;
    if (!opts.noLimit && !allow(name, opts.max || 3, opts.window || 0.1)) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate * (1 + (rnd() * 0.12 - 0.06));
    const g = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    if (opts.attack) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + opts.attack); }
    else g.gain.value = gain;
    let node = src;
    if (opts.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = opts.lowpass; f.Q.value = opts.q || 0.7;
      src.connect(f); node = f;
    }
    node.connect(g); g.connect(master);
    if (opts.fadeAfter) { g.gain.setValueAtTime(gain, t0 + opts.fadeAfter * 0.6); g.gain.linearRampToValueAtTime(0, t0 + opts.fadeAfter); src.start(t0, 0, opts.fadeAfter + 0.02); }
    else src.start(t0);
  }

  function setMuted(m) {
    isMuted = !!m;
    if (master && ctx) master.gain.setTargetAtTime(isMuted ? 0 : 1, ctx.currentTime, 0.02);
  }

  // brazier crackle: 4 + 2 per brazier pops per second (cap 12); each pop is 3 to 15 ms of noise
  // through a 1.5 to 5 kHz bandpass with an exponential decay. The low hiss bed was left out (see README).
  let popAcc = 0;
  function crackle(dt, count, active) {
    if (!ctx || isMuted || !active || count <= 0) { popAcc = 0; return; }
    const rate = Math.min(12, 4 + 2 * count);
    popAcc += dt * rate;
    let n = 0;
    while (popAcc >= 1 && n < 3) {
      popAcc -= 1; n++;
      const t0 = ctx.currentTime + rnd() * 0.05;
      const len = 0.003 + rnd() * 0.012;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1500 + rnd() * 3500; bp.Q.value = 2;
      const g = ctx.createGain();
      const peak = 0.05 + rnd() * 0.07; // the whole bed stays under 0.12
      g.gain.setValueAtTime(peak, t0);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + len + 0.02);
      src.connect(bp); bp.connect(g); g.connect(master);
      src.start(t0, rnd() * 0.45, len + 0.03);
    }
    if (popAcc > 2) popAcc = 0;
  }

  let swooshK = 0;
  const emberLast = {};
  let crowNext = 0;
  function onEvents(events, ctxInfo = {}) {
    if (!ctx || isMuted || !events.length) return;
    // a fast-forward drains hundreds of events at once: play nothing then
    if (events.length > 150) return;
    for (const e of events) {
      switch (e.type) {
        case 'build': play('perc/woodblock', 0.8); play('bowling/ball-drop', 0.5, 1, 0.06); break;
        case 'upgrade': play('perc/castanet-roll', 0.6); play('perc/triangle', 0.5); break;
        case 'sell':
          if (e.undo) { play('ui/coin', 0.6); play('ui/whoosh-ui', 0.35); }
          else { play('ui/coin', 0.6, 0.95); play('ui/coin', 0.6, 1.08, 0.06); }
          break;
        case 'fire': if (e.kind === 'sling') play('swing/bow-release-2', 0.4, 1.25, 0, { max: 4 }); break;
        case 'hit':
          if (e.source === 'sling') {
            if (e.armoured) play('perc/snare-rim', 0.3, 1.4); else play('ball/mitt-pop-1', 0.45);
          }
          break;
        case 'emberTick': {
          const now = ctx.currentTime;
          if (emberLast[e.towerId] != null && now - emberLast[e.towerId] < 0.42) break;
          if (!every('emberGlobal', 1 / 3)) break;
          emberLast[e.towerId] = now;
          play('swing/swoosh-light-' + (1 + (swooshK++ % 3)), 0.15);
          if (e.armouredIds && e.armouredIds.length) play('perc/snare-rim', 0.3, 1.4);
          break;
        }
        case 'stagger': play('ui/whoosh-ui', 0.3, 0.7); break;
        case 'strike': {
          if (!every('gong', 0.3)) break;
          const lv = ctxInfo.levelOf ? ctxInfo.levelOf(e.spot) : 1;
          play('perc/crash', 0.35, lv >= 3 ? 0.4 : 0.45, 0, { lowpass: 1800, q: 0.7, attack: 0.008, noLimit: true });
          play('perc/big-drum-1', 0.35, 1, 0, { noLimit: true });
          break;
        }
        case 'chased':
          play('ui/pop', 0.45);
          if (every('coinChase', 1 / 6)) play('ui/coin', 0.3);
          break;
        case 'leak': play('bowling/pin-single', 0.7); play('ui/fail', 0.4); break;
        case 'waveStart':
          play('perc/big-drum-2', 0.8); play('perc/big-drum-1', 0.55, 1, 0.25);
          play('swing/rope-creak', 0.35, 1, 0, { fadeAfter: 0.5 });
          break;
        case 'callWave': play('perc/big-drum-1', 0.4); play('ui/coin', 0.5); break;
        case 'waveClear': play('perc/tambourine', 0.6); break;
        case 'drumReady': play('perc/triangle', 0.4); break;
        case 'drum':
          play('perc/big-drum-2', 0.9, 1, 0, { noLimit: true }); play('perc/big-drum-2', 0.9, 1, 0.18, { noLimit: true });
          play('swing/swoosh-heavy-1', 0.6);
          break;
        case 'foxDash': play('swing/swoosh-light-2', 0.3, 1.3); break;
        case 'bossIncoming': play('gun/boss-roar', 0.7, 0.75); play('perc/big-drum-2', 0.8); break;
        case 'bossTelegraph': play('kart/crash-2', 0.5); play('kart/crash-2', 0.5, 1, 0.2); break;
        case 'bossCharge': play('kart/crash-1', 0.7); play('swing/swoosh-heavy-1', 0.5, 0.8); break;
        case 'bossCancel': play('bowling/ball-drop', 0.6); break;
        case 'bossRoar': {
          play('gun/boss-roar', 0.8, 0.85);
          const t = ctx.currentTime;
          duck.gain.cancelScheduledValues(t);
          duck.gain.setValueAtTime(0.7, t);
          duck.gain.setValueAtTime(0.7, t + 1);
          duck.gain.linearRampToValueAtTime(1, t + 1.15);
          break;
        }
        case 'win': play('ui/fanfare-win', 0.7); play('crowd/cheer-small', 0.5, 1, 0.4); break;
        case 'lose': play('ui/sting-lose', 0.7); break;
        default: break;
      }
    }
  }

  // per-frame: crow flaps (at most one per 0.6 s), countdown ticks and the crackle
  let lastCd = -1;
  function frame(dt, state, active) {
    if (!ctx || !state) return;
    crackle(dt, active ? state.towers.filter((t) => t && t.kind === 'brazier' && !(t.startledT > 0)).length : 0, active);
    if (!active || isMuted) { lastCd = state.countdown; return; }
    if (state.enemies.some((e) => e.flying && e.hp > 0)) {
      crowNext -= dt;
      if (crowNext <= 0) { play('swing/swoosh-light-3', 0.12, 1.6); crowNext = 0.6 + rnd() * 0.6; }
    }
    const cd = state.countdown;
    if (cd > 0 && lastCd > 0) {
      for (const mark of [180, 120, 60]) if (lastCd > mark && cd <= mark) play('ui/countdown-tick', 0.5);
    }
    lastCd = cd;
  }

  return {
    unlock, play, setMuted, onEvents, frame,
    click: (rate = 1, gain = 0.4) => play('ui/click', gain, rate),
    muted: () => isMuted,
    status: () => ({ ctx: ctx ? ctx.state : null, loaded, failed, files: FILES.length }),
    get ctx() { return ctx; },
  };
}
