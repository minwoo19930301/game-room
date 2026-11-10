// 디제이 신스: 샘플이나 외부 음원 없이 WebAudio 로 EDM 소리를 만듭니다. 다른 파일을 불러오지 않습니다.
//
//   const deck = createDeck(ctx, track, { destination, owned });  // 트랙 한 번 재생(멈추면 버립니다)
//   deck.start(0);  deck.trigger(leadEvent, when);  deck.fx.sweep(endTime);  deck.stop();
//   const stop = previewDrop(ctx, track, { destination });         // 레코드 고르기에서 드롭 미리듣기
//   const buf = await renderOffline(track, { fromBeat, seconds }); // 검사용 오프라인 렌더
//
// 소리 길
//   드럼 ───────────────────────────────┐
//   악기 → 펌프(사이드체인 더킹) ─────────┼→ DJ 하이패스 → DJ 로우패스 → 톤 → 글루 컴프 → 리미터 → 소프트 클립 → 출력
//   잔향·딜레이·코러스(보내기) → 펌프 ───┘                    (→ 초저역 컷 → 중저역 정리 → 공기감 셸프)
// 사이드체인은 킥이 칠 때마다 펌프 버스의 음량을 순간 낮췄다가 박자에 맞춰 되돌리는 방식입니다.
//
// 기계음처럼 들리지 않게 하는 장치
//   - 톱니파는 위상을 돌린 파형 16개 중 하나로 시작합니다. 겹친 톱니가 매번 같은 위상에서 출발하면 소리가 납작하고 '삐-' 하게 들립니다.
//   - 슈퍼소 겹침은 가운데로 몰리고 바깥으로 벌어지는 고르지 않은 간격에 아주 작은 흔들림을 섞습니다(아날로그 신스처럼).
//   - 하이햇·크래시·라이드·클랩·킥 어택은 금속 배음까지 섞어 미리 한 번 그려 둔 버퍼를 틉니다(노드 수도 줄어 가볍습니다).
//   - 패드·슈퍼소·플럭·피아노는 스테레오 코러스와 미리 지연(pre-delay)을 둔 긴 홀 잔향으로 공간을 넓힙니다.
//   - 보내기 효과는 모두 원음과 나란히 붙습니다. 원음 길에는 지연이 없어서 판정 시계와 박자가 그대로입니다.

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ───────────── 공용 재료 ─────────────
const cache = new WeakMap();
function store(ctx) { let s = cache.get(ctx); if (!s) { s = {}; cache.set(ctx, s); } return s; }
function noiseBuf(ctx) {
  const s = store(ctx);
  if (!s.noise) {
    const n = Math.floor(ctx.sampleRate * 2);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let x = 1234567 + c * 7654321;
      for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; d[i] = x / 0x3fffffff - 1; }
    }
    s.noise = b;
  }
  return s.noise;
}
function crackleBuf(ctx) {
  const s = store(ctx);
  if (!s.crackle) {
    const n = Math.floor(ctx.sampleRate * 3);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    let x = 99991;
    const R = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        lp += ((R() * 2 - 1) - lp) * 0.08;
        d[i] = lp * 0.18; // 옅은 쉬익 소리
        if (R() < 0.00045) { const amp = 0.3 + R() * 0.7, len = 8 + Math.floor(R() * 40); for (let k = 0; k < len && i + k < n; k++) d[i + k] += amp * (1 - k / len) * (R() * 2 - 1); }
      }
    }
    s.crackle = b;
  }
  return s.crackle;
}
function impulse(ctx, sec = 2.4, decay = 3.2, pre = 0) {
  const s = store(ctx);
  const key = `ir${sec}/${decay}/${pre}`;
  if (!s[key]) {
    const sr = ctx.sampleRate;
    const n = Math.floor(sr * sec);
    const b = ctx.createBuffer(2, n, sr);
    const p0 = Math.floor(sr * pre);
    // 초기 반사: 좌우가 서로 다른 짧은 메아리 몇 개
    const ER = [[0.0079, 0.42], [0.0131, 0.33], [0.0197, 0.3], [0.0263, 0.24], [0.0347, 0.2], [0.0431, 0.16], [0.0523, 0.12]];
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let x = 777 + c * 991, lp = 0, lp2 = 0;
      for (let i = p0; i < n; i++) {
        x = (x * 1103515245 + 12345) & 0x7fffffff;
        const w = x / 0x3fffffff - 1, k = (i - p0) / (n - p0);
        // 시간이 지날수록 고역이 먼저 사라집니다(실제 홀처럼).
        const a = 0.62 - 0.52 * Math.sqrt(k);
        lp += (w - lp) * a; lp2 += (lp - lp2) * Math.min(1, a * 1.6);
        const fade = i - p0 < sr * 0.02 ? (i - p0) / (sr * 0.02) : 1;
        d[i] = lp2 * Math.pow(1 - k, decay) * fade * 1.3;
      }
      if (pre > 0) for (const [t, g] of ER) { const i = p0 + Math.floor(sr * (t * (c ? 1.13 : 0.91))); if (i < n) d[i] += g * (c ? -1 : 1); }
    }
    s[key] = b;
  }
  return s[key];
}
// 위상을 돌린 톱니파(대역 제한 배음 합). 같은 음을 여러 겹 쌓아도 매번 다른 위상에서 시작하게 합니다.
const SAW_PHASES = 16;
function sawWave(ctx, k) {
  let m = pwCache.get(ctx);
  if (!m) { m = new Map(); pwCache.set(ctx, m); }
  const key = 'saw' + k;
  if (!m.has(key)) {
    const N = 512, re = new Float32Array(N + 1), im = new Float32Array(N + 1);
    const ph = (k / SAW_PHASES) * Math.PI * 2;
    for (let h = 1; h <= N; h++) { const a = ((h % 2 ? 1 : -1) * 2) / (Math.PI * h); re[h] = a * Math.sin(h * ph); im[h] = a * Math.cos(h * ph); }
    m.set(key, ctx.createPeriodicWave(re, im));
  }
  return m.get(key);
}
// 미리 그려 두는 타악기 버퍼. 한 번만 계산하고 같은 오디오 컨텍스트에서 계속 다시 씁니다.
function biquadFn(type, f, q, sr) {
  const w = (2 * Math.PI * f) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; } else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; } else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
  const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
function drawn(ctx, key, sec, fill) {
  const s = store(ctx);
  if (!s[key]) {
    const sr = ctx.sampleRate, n = Math.floor(sr * sec);
    const b = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      let x = 4242 + c * 31337;
      const R = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x3fffffff - 1; };
      fill(b.getChannelData(c), sr, c, R);
    }
    // 최고값 1로 맞춥니다.
    let pk = 0;
    for (let c = 0; c < 2; c++) for (const v of b.getChannelData(c)) pk = Math.max(pk, Math.abs(v));
    if (pk > 0) for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] /= pk; }
    s[key] = b;
  }
  return s[key];
}
// 808 계열 금속 배음(사각파 여섯 개)
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];
const sq = (ph) => (ph % 1 < 0.5 ? 1 : -1);
function hatBuf(ctx, open) {
  return drawn(ctx, open ? 'hatO' : 'hatC', open ? 0.9 : 0.22, (d, sr, c, R) => {
    const hp = biquadFn('hp', 7000, 0.75, sr), hp2 = biquadFn('hp', 5200, 0.6, sr), bp = biquadFn('bp', 10500, 1.1, sr);
    const dk = Math.exp(-1 / ((open ? 0.32 : 0.045) * sr));
    let e = 1;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < 6; k++) m += sq(t * METAL[k] * (c ? 1.004 : 1));
      const raw = m * 0.12 + R() * 0.7;
      const y = hp(hp2(raw));
      d[i] = (y + bp(y) * 0.8) * e * Math.min(1, i / (sr * 0.0006));
      e *= dk;
    }
  });
}
function cymbalBuf(ctx, kind) {
  const ride = kind === 'ride';
  return drawn(ctx, kind, ride ? 1.4 : 2.4, (d, sr, c, R) => {
    // 비정수 배음 여러 개 + 노이즈. 높은 배음일수록 빨리 사라집니다.
    let x = 99 + c * 7;
    const r = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    const P = Array.from({ length: ride ? 16 : 24 }, () => { const f = (ride ? 2400 : 3000) + r() * (ride ? 7000 : 9500); return [f, (ride ? 0.25 + r() * 0.9 : 0.35 + r() * 1.3) * (ride ? 0.6 : 0.55), r() * 6.28, 0.4 + r() * 0.6]; });
    if (ride) P.push([3150, 0.5, 0, 0.6], [4750, 0.5, 0, 0.35], [6300, 0.5, 0, 0.25]);
    // 부분음마다 (cos, sin) 를 회전시키고 진폭에 감쇠 계수를 곱해 나갑니다.
    const n = P.length, re = new Float64Array(n), im = new Float64Array(n), cw = new Float64Array(n), sw = new Float64Array(n), amp = new Float64Array(n), dk = new Float64Array(n);
    P.forEach(([f, dec, ph, g], k) => { re[k] = Math.cos(ph); im[k] = Math.sin(ph); cw[k] = Math.cos((2 * Math.PI * f) / sr); sw[k] = Math.sin((2 * Math.PI * f) / sr); amp[k] = g; dk[k] = Math.exp(-1 / (dec * sr)); });
    const hp = biquadFn('hp', ride ? 3800 : 3200, 0.7, sr), hpm = biquadFn('hp', 2600, 0.7, sr);
    const nk = Math.exp(-1 / ((ride ? 0.18 : 0.75) * sr)), tk = Math.exp(-1 / (0.02 * sr));
    let ne = 1, te = 1;
    for (let i = 0; i < d.length; i++) {
      let m = 0;
      for (let k = 0; k < n; k++) { const a = re[k] * cw[k] - im[k] * sw[k]; im[k] = re[k] * sw[k] + im[k] * cw[k]; re[k] = a; m += amp[k] * im[k]; amp[k] *= dk[k]; }
      const nz = hp(R()) * (ride ? 0.35 : 1.0) * ne;
      ne *= nk;
      const att = Math.min(1, i / (sr * 0.0015));
      d[i] = (hpm(m) * (ride ? 0.16 : 0.07) + nz * 0.8) * att * (1 + 1.6 * te);
      te *= tk;
    }
  });
}
function clapBuf(ctx) {
  return drawn(ctx, 'clap', 0.6, (d, sr, c, R) => {
    const bp = biquadFn('bp', 1150, 1.0, sr), bp2 = biquadFn('bp', 2400, 1.3, sr), hp = biquadFn('hp', 650, 0.7, sr);
    // 손뼉 여러 장이 조금씩 어긋나 맞부딪치는 모양. 좌우 채널은 어긋남이 달라 넓게 들립니다.
    const hits = c ? [0, 0.0094, 0.0201, 0.0297] : [0, 0.0112, 0.0215, 0.0318];
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      let env = 0;
      for (let k = 0; k < hits.length; k++) {
        const dt = t - hits[k];
        if (dt >= 0) env = Math.max(env, (k === hits.length - 1 ? 1 : 0.85) * Math.exp(-dt / (k === hits.length - 1 ? 0.085 : 0.0042)));
      }
      const n = hp(R());
      d[i] = (bp(n) * 1.0 + bp2(n) * 0.45) * env;
    }
  });
}
function clickBuf(ctx) {
  return drawn(ctx, 'click', 0.04, (d, sr, c, R) => {
    const hp = biquadFn('hp', 2200, 0.7, sr), bp = biquadFn('bp', 3600, 1.4, sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, n = hp(R());
      d[i] = (n * 0.6 + bp(n) * 0.9 + Math.sin(2 * Math.PI * 3100 * t) * 0.5 * Math.exp(-t / 0.002)) * Math.exp(-t / 0.005);
    }
  });
}
function shaperCurve(ctx, drive) {
  const s = store(ctx);
  const key = 'sh' + drive;
  if (!s[key]) {
    const c = new Float32Array(2048);
    const k = Math.tanh(drive);
    for (let i = 0; i < 2048; i++) { const x = (i / 2047) * 2 - 1; c[i] = Math.tanh(x * drive) / k; }
    s[key] = c;
  }
  return s[key];
}
const pwCache = new WeakMap();
function wave(ctx, key, amps) {
  let m = pwCache.get(ctx);
  if (!m) { m = new Map(); pwCache.set(ctx, m); }
  if (!m.has(key)) {
    const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => (im[i + 1] = a));
    m.set(key, ctx.createPeriodicWave(re, im));
  }
  return m.get(key);
}
const PIANO_AMPS = [1, 0.55, 0.32, 0.2, 0.14, 0.09, 0.06, 0.04, 0.028, 0.018, 0.012];
const FORMANTS = {
  a: [[850, 1220, 2810], [1, 0.55, 0.32]],
  o: [[590, 920, 2710], [1, 0.5, 0.2]],
  e: [[610, 1900, 2700], [1, 0.6, 0.32]],
  i: [[330, 2600, 3300], [1, 0.42, 0.28]],
  u: [[370, 950, 2670], [1, 0.32, 0.14]],
};

// 미리 그린 타악기 버퍼(최고값 1)의 음량. 예전 합성 소리와 같은 크기로 맞췄습니다.
const CLICK_GAIN = 0.5, CLAP_GAIN = 0.58, HAT_C_GAIN = 0.52, HAT_O_GAIN = 0.6, CRASH_GAIN = 0.5, RIDE_GAIN = 0.11;

// ───────────── 엔진 ─────────────
/**
 * 재생 한 번(트랙 한 곡이나 미리듣기 하나)마다 만드는 소리 엔진.
 * @param {{ctx: BaseAudioContext, destination?: AudioNode, bpm?: number, presets?: object, tone?: number, volume?: number, lite?: boolean}} o
 *   lite: 휴대폰처럼 느린 기기에서 슈퍼소 겹침 수를 3개로 줄여 오디오 부하를 낮춥니다(소리 크기는 같게 맞춤).
 */
export function createEngine({ ctx, destination, bpm = 128, presets = {}, tone = 20000, volume = 1, trim = 0.5, lite = false } = {}) {
  const spb = 60 / bpm;
  const now = () => ctx.currentTime;
  const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const F = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

  // 마스터 체인
  const mix = G(trim); // 악기를 모두 더한 뒤 리미터 앞에서 충분히 낮춥니다(뭉개짐 방지)
  const djHP = F('highpass', 12, 0.7);
  const djLP = F('lowpass', 21000, 0.7);
  const toneLP = F('lowpass', tone, 0.5);
  // 음색 정리(지연 없는 필터만): 들리지 않는 초저역은 덜고, 웅웅대는 중저역을 살짝 파고, 맨 위에 공기감을 얹습니다.
  const rumble = F('highpass', 26, 0.7);
  const mud = F('peaking', 320, 0.9); mud.gain.value = -2;
  const air = F('highshelf', 8500, 0.7); air.gain.value = 3.5;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16; glue.knee.value = 8; glue.ratio.value = 2.4; glue.attack.value = 0.012; glue.release.value = 0.2;
  const makeup = G(1.25);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.12;
  // 마지막 안전장치: 부드럽게 눌러 최고값이 0.9(-0.9 dBFS)를 넘지 않게 합니다.
  const clip = ctx.createWaveShaper();
  { const c = new Float32Array(4096); for (let i = 0; i < 4096; i++) { const x = (i / 4095) * 2 - 1; c[i] = 0.9 * Math.tanh(x * 1.1) / Math.tanh(1.1); } clip.curve = c; }
  const master = G(volume);
  mix.connect(djHP); djHP.connect(djLP); djLP.connect(toneLP); toneLP.connect(rumble); rumble.connect(mud); mud.connect(air); air.connect(glue); glue.connect(makeup); makeup.connect(limiter); limiter.connect(clip); clip.connect(master);
  master.connect(destination || ctx.destination);

  // 버스
  const drums = G(1); drums.connect(mix);
  const fxBus = G(1); fxBus.connect(mix);
  const pump = G(1); pump.connect(mix);
  // 잔향: 25ms 미리 지연을 둔 긴 홀. 보내기 길에만 있어서 원음 박자는 그대로입니다.
  const verb = ctx.createConvolver(); verb.buffer = lite ? impulse(ctx, 2.4, 3.2) : impulse(ctx, 2.7, 2.4, 0.025);
  const verbIn = G(1), verbOut = G(lite ? 0.55 : 0.6);
  const verbHP = F('highpass', 280, 0.6), verbLP = F('lowpass', 9000, 0.5);
  verbIn.connect(verbHP); verbHP.connect(verbLP); verbLP.connect(verb); verb.connect(verbOut); verbOut.connect(pump);
  // 스테레오 코러스(보내기): 좌우에 길이가 다른 짧은 지연을 천천히 흔들어 넓고 두꺼운 소리를 만듭니다. 가벼운 모드에선 끕니다.
  hatBuf(ctx, false); hatBuf(ctx, true); clapBuf(ctx); clickBuf(ctx); cymbalBuf(ctx, 'crash'); cymbalBuf(ctx, 'ride');
  const lfos = [];
  let choIn = null;
  if (!lite) {
    choIn = G(1);
    const choHP = F('highpass', 220, 0.6), cL = ctx.createDelay(0.1), cR = ctx.createDelay(0.1), cm = ctx.createChannelMerger(2), choOut = G(1);
    cL.delayTime.value = 0.0135; cR.delayTime.value = 0.0195;
    [[cL, 0.31, 0.0028], [cR, 0.43, 0.0034]].forEach(([dl, hz, depth], i) => {
      const l = ctx.createOscillator(), g = G(depth);
      l.frequency.value = hz; l.start(ctx.currentTime + i * 0.37);
      l.connect(g); g.connect(dl.delayTime); lfos.push(l);
    });
    choIn.connect(choHP); choHP.connect(cL); choHP.connect(cR);
    cL.connect(cm, 0, 0); cR.connect(cm, 0, 1); cm.connect(choOut); choOut.connect(pump);
  }
  // 핑퐁 딜레이(점 8분음표)
  const dlyIn = G(1), dlyL = ctx.createDelay(2), dlyR = ctx.createDelay(2), fb = G(0.36), damp = F('lowpass', 3200, 0.5), dlyHP = F('highpass', 380, 0.6);
  const merge = ctx.createChannelMerger(2), dlyOut = G(0.42);
  dlyL.delayTime.value = dlyR.delayTime.value = Math.min(1.9, spb * 0.75);
  dlyIn.connect(dlyHP); dlyHP.connect(dlyL); dlyL.connect(dlyR); dlyR.connect(damp); damp.connect(fb); fb.connect(dlyL);
  dlyL.connect(merge, 0, 0); dlyR.connect(merge, 0, 1); merge.connect(dlyOut); dlyOut.connect(pump);

  const sends = (node, o, bus = pump) => {
    node.connect(o.bus === 'fx' ? fxBus : o.bus === 'drums' ? drums : bus);
    if (o.verb) { const g = G(o.verb); node.connect(g); g.connect(verbIn); }
    if (o.dly) { const g = G(o.dly); node.connect(g); g.connect(dlyIn); }
    if (o.cho && choIn) { const g = G(o.cho); node.connect(g); g.connect(choIn); }
  };
  const ramp = (p, v, t, tc) => p.setTargetAtTime(v, t, tc);
  // 사람 손맛용 작은 흔들림(정해진 수열이라 렌더할 때마다 같습니다)
  let seed = 20251110;
  const jit = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const playBuf = (buf, t, stop, rate = 1) => {
    const s = ctx.createBufferSource();
    s.buffer = buf; s.playbackRate.value = rate;
    s.start(t); if (stop) s.stop(stop);
    return s;
  };
  // 'saw~' 는 위상을 돌린 톱니 중 하나를 고릅니다(정해진 순서라 렌더 결과는 매번 같습니다).
  // 화음·선율 악기만 씁니다. 베이스는 사인 서브와 위상이 맞아야 음마다 저음 크기가 같으므로 보통 톱니를 씁니다.
  let phase = 0;
  const osc = (type, f, t, stop, det = 0) => {
    const o = ctx.createOscillator();
    if (type === 'piano') o.setPeriodicWave(wave(ctx, 'piano', PIANO_AMPS));
    else if (type === 'saw~') { phase = (phase + 7) % SAW_PHASES; o.setPeriodicWave(sawWave(ctx, phase)); }
    else o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (det) o.detune.setValueAtTime(det, t);
    o.start(t); o.stop(stop);
    return o;
  };
  const noiseSrc = (t, stop, rate = 1) => {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf(ctx);
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(t, Math.random() * 1.5); s.stop(stop);
    return s;
  };
  // 붙임→유지→놓기 엔벨로프. 끝나는 시각을 돌려줍니다.
  const adsr = (p, t, peak, a, d, s, dur, r) => {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    if (d > 0 && s < 1) p.setTargetAtTime(peak * s, t + a, d / 3);
    const off = t + Math.max(dur, a + 0.005);
    p.setTargetAtTime(0, off, Math.max(0.004, r / 4.6));
    return off + r * 1.4 + 0.02;
  };
  const perc = (p, t, peak, a, dec) => {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    p.setTargetAtTime(0, t + a, Math.max(0.003, dec / 4.6));
    return t + a + dec * 1.5 + 0.02;
  };

  // ── 사이드체인 더킹 ──
  function duck(t, depth = 0.6) {
    if (!depth) return;
    const g = pump.gain;
    g.setTargetAtTime(1 - depth, t, 0.004);
    g.setTargetAtTime(1, t + 0.028, spb * 0.15);
  }

  // ───────────── 드럼 ─────────────
  const KICKS = {
    house: { f0: 165, f1: 50, pt: 0.065, dec: 0.36, click: 0.32, drive: 1.6, gain: 0.95 },
    big: { f0: 230, f1: 49, pt: 0.085, dec: 0.5, click: 0.5, drive: 2.6, gain: 1 },
    soft: { f0: 120, f1: 52, pt: 0.06, dec: 0.3, click: 0.1, drive: 1.2, gain: 0.8, lp: 900 },
    dnb: { f0: 210, f1: 56, pt: 0.045, dec: 0.27, click: 0.45, drive: 1.8, gain: 0.95 },
    sub: { f0: 140, f1: 46, pt: 0.05, dec: 0.8, click: 0.15, drive: 1.8, gain: 0.95 },
    hard: { f0: 330, f1: 55, pt: 0.1, dec: 0.4, click: 0.55, drive: 7, gain: 0.78, lp: 3800, hold: 0.16 },
  };
  function kick(t, o) {
    const K = KICKS[o.type] || KICKS.house;
    const f1 = o.tune || K.f1;
    const end = t + K.dec * 1.6 + 0.05;
    const s = osc('sine', K.f0, t, end);
    s.frequency.exponentialRampToValueAtTime(f1 * 1.04, t + K.pt);
    s.frequency.setTargetAtTime(f1 * 0.94, t + K.pt + (K.hold || 0), 0.12);
    const pre = G(1), sh = ctx.createWaveShaper();
    sh.curve = shaperCurve(ctx, K.drive);
    const amp = G(0);
    const v = (o.v ?? 0.9) * K.gain;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(v, t + 0.0025);
    amp.gain.setValueAtTime(v, t + 0.02 + (K.hold || 0));
    amp.gain.setTargetAtTime(0, t + 0.02 + (K.hold || 0), K.dec / 4.2);
    s.connect(pre); pre.connect(sh);
    let tail = sh;
    if (K.lp) { const lp = F('lowpass', K.lp, 0.7); sh.connect(lp); tail = lp; }
    tail.connect(amp); amp.connect(drums);
    if (K.click) {
      // 어택: 미리 그린 클릭(노이즈 + 짧은 금속성 톡)
      const n = playBuf(clickBuf(ctx), t, t + 0.04), g = G(K.click * v * CLICK_GAIN);
      n.connect(g); g.connect(drums);
    }
    // 몸통: 킥 바로 뒤 짧은 저중역 '퍽'(150~250Hz)을 얹어 작은 스피커에서도 킥이 들리게 합니다.
    if (!lite && o.type !== 'soft') {
      const kn = osc('sine', f1 * 3.1, t, t + 0.09), kg = G(0);
      kn.frequency.exponentialRampToValueAtTime(f1 * 2.2, t + 0.05);
      perc(kg.gain, t, 0.16 * v, 0.001, 0.045);
      kn.connect(kg); kg.connect(drums);
    }
    duck(t, o.sc || 0);
  }
  function snare(t, o) {
    const v = o.v ?? 0.85;
    const n = noiseSrc(t, t + 0.4), bp = F('bandpass', o.f || 1900, 0.75), hp = F('highpass', 600, 0.7), g = G(0);
    const end = perc(g.gain, t, 0.8 * v, 0.001, o.dec || 0.17);
    n.connect(hp); hp.connect(bp); bp.connect(g);
    const s = osc('triangle', 210, t, end), sg = G(0);
    s.frequency.exponentialRampToValueAtTime(165, t + 0.06);
    perc(sg.gain, t, 0.62 * v, 0.001, 0.09);
    s.connect(sg);
    const out = G(1); g.connect(out); sg.connect(out);
    sends(out, { verb: o.verb ?? 0.12, bus: 'drums' });
  }
  function clap(t, o) {
    const v = (o.v ?? 0.85) * (0.95 + jit() * 0.1);
    const n = playBuf(clapBuf(ctx), t, t + 0.65, 0.97 + jit() * 0.06), g = G(0);
    const p = g.gain, peak = v * CLAP_GAIN;
    p.setValueAtTime(peak, t);
    p.setValueAtTime(peak, t + 0.034);
    p.setTargetAtTime(0, t + 0.034, (o.dec || 0.16) / 3.4);
    n.connect(g);
    sends(g, { verb: o.verb ?? 0.24, bus: 'drums' });
  }
  // 박 위치로 세기·밝기를 살짝 바꾸고(뒷박 강조), 매번 조금씩 다르게 칩니다.
  const groove = (o) => { const fr = (((o.b ?? 0) % 1) + 1) % 1; return Math.abs(fr - 0.5) < 0.01 ? 1.04 : fr < 0.01 ? 0.97 : 0.9; };
  function hat(t, o, open) {
    const acc = groove(o), hum = 0.94 + jit() * 0.12;
    const v = (o.v ?? 0.8) * (open ? 0.85 : 1) * acc * hum;
    const dec = open ? (o.dec || 0.26) : (o.dec || 0.042);
    const n = playBuf(hatBuf(ctx, open), t, t + dec * 1.8 + 0.05, (0.985 + jit() * 0.03) * (acc > 1 ? 1.01 : 1)), g = G(0);
    perc(g.gain, t, (open ? HAT_O_GAIN : HAT_C_GAIN) * v, 0.0005, dec * 1.25);
    n.connect(g);
    const pan = ctx.createStereoPanner(); pan.pan.value = o.pan ?? 0.18;
    g.connect(pan);
    sends(pan, { verb: open ? 0.08 : 0.02, bus: 'drums' });
  }
  function crash(t, o) {
    const v = o.v ?? 0.8;
    const dec = o.dec || 1.9;
    const n = playBuf(cymbalBuf(ctx, 'crash'), t, t + Math.min(2.4, dec * 1.6)), g = G(0);
    g.gain.setValueAtTime(CRASH_GAIN * v, t);
    g.gain.setTargetAtTime(0, t + 0.05, dec / 3);
    n.connect(g);
    sends(g, { verb: 0.25, bus: 'drums' });
  }
  function ride(t, o) {
    const v = (o.v ?? 0.7) * groove(o) * (0.94 + jit() * 0.12);
    const n = playBuf(cymbalBuf(ctx, 'ride'), t, t + 0.9), g = G(0);
    g.gain.setValueAtTime(RIDE_GAIN * v, t);
    g.gain.setTargetAtTime(0, t + 0.02, 0.16);
    n.connect(g);
    const pan = ctx.createStereoPanner(); pan.pan.value = -0.25;
    g.connect(pan); pan.connect(drums);
  }
  function shaker(t, o) {
    const v = o.v ?? 0.6;
    const n = noiseSrc(t, t + 0.12), bp = F('bandpass', 6800, 1.4), g = G(0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.17 * v, t + 0.012); g.gain.setTargetAtTime(0, t + 0.014, 0.014);
    n.connect(bp); bp.connect(g);
    const pan = ctx.createStereoPanner(); pan.pan.value = -0.35; g.connect(pan); pan.connect(drums);
  }
  function rim(t, o) {
    const v = o.v ?? 0.7;
    const s = osc('triangle', 1650, t, t + 0.06), g = G(0);
    perc(g.gain, t, 0.22 * v, 0.0005, 0.03);
    const n = noiseSrc(t, t + 0.04), bp = F('bandpass', 3200, 1.5), ng = G(0);
    perc(ng.gain, t, 0.25 * v, 0.0005, 0.018);
    s.connect(g); n.connect(bp); bp.connect(ng);
    const out = G(1); g.connect(out); ng.connect(out);
    sends(out, { verb: o.verb ?? 0.18, bus: 'drums' });
  }
  function tonal(t, o, f0, f1, dec, gain, type = 'sine') {
    const v = o.v ?? 0.8;
    const s = osc(type, f0, t, t + dec * 1.6 + 0.05), g = G(0);
    s.frequency.exponentialRampToValueAtTime(f1, t + Math.min(0.08, dec * 0.4));
    perc(g.gain, t, gain * v, 0.001, dec);
    s.connect(g);
    const pan = ctx.createStereoPanner(); pan.pan.value = o.pan ?? 0;
    g.connect(pan);
    sends(pan, { verb: o.verb ?? 0.12, bus: 'drums' });
  }
  const DRUMS = {
    kick, snare, clap,
    hat: (t, o) => hat(t, o, false),
    ohat: (t, o) => hat(t, o, true),
    crash, ride, shaker, rim,
    conga: (t, o) => tonal(t, o, (o.f || 330) * 1.25, o.f || 330, 0.16, 0.36, 'sine'),
    tom: (t, o) => tonal(t, o, (o.f || 140) * 1.6, o.f || 140, 0.3, 0.55, 'sine'),
    snap: (t, o) => { rim(t, { ...o, v: (o.v ?? 0.7) * 0.6 }); clap(t, { ...o, v: (o.v ?? 0.7) * 0.45, dec: 0.06, verb: 0.3 }); },
    duck: (t, o) => duck(t, o.sc || 0.5),
  };

  // ───────────── 음 악기 ─────────────
  // 슈퍼소: 음마다 톱니 여러 개를 살짝 어긋나게 겹치고 좌우로 퍼뜨립니다.
  function saw(ms, t, dur, o) {
    const v = o.v ?? 0.8;
    const n = lite ? Math.min(3, o.voices ?? 5) : o.voices ?? 5, det = o.det ?? 24, width = o.width ?? 0.75;
    const a = o.a ?? 0.012, r = o.r ?? 0.2;
    const lp = F('lowpass', o.cut ?? 7000, o.q ?? 0.8);
    if (o.cutEnv) {
      lp.frequency.setValueAtTime((o.cut ?? 7000) * 0.25, t);
      lp.frequency.exponentialRampToValueAtTime(o.cut ?? 7000, t + o.cutEnv);
      lp.frequency.setTargetAtTime((o.cut ?? 7000) * 0.55, t + o.cutEnv, 0.35);
    }
    const hp = F('highpass', o.hp ?? 160, 0.6);
    const amp = G(0);
    const peak = v * (o.level ?? 0.2) / Math.sqrt(ms.length);
    let end;
    // 겹침 간격: 가운데는 촘촘, 바깥은 넓게(지수 1.4) + 음마다 조금씩 다른 흔들림
    const spread = (k) => { if (n === 1) return 0; const x = (k / (n - 1)) * 2 - 1; return Math.sign(x) * Math.pow(Math.abs(x), 1.4); };
    if (o.gate) end = gate(amp.gain, t, dur, o.gate, peak, r);
    else end = adsr(amp.gain, t, peak, a, o.d ?? 0.25, o.s ?? 0.85, dur, r);
    const L = ctx.createStereoPanner(), R = ctx.createStereoPanner(), C = G(1);
    L.pan.value = -width; R.pan.value = width;
    // 겹침 수를 줄였을 때(lite)도 전체 에너지가 같도록 옆 목소리를 키웁니다.
    const side = 0.26 * Math.sqrt(Math.max(1, (o.voices ?? 5) - 1) / Math.max(1, n - 1));
    for (const m of ms) {
      const f = midiToFreq(m);
      for (let k = 0; k < n; k++) {
        const d = k === (n >> 1) ? 0 : spread(k) * det + (jit() - 0.5) * det * 0.12;
        const os = osc('saw~', f, t + (k * 0.0007), end, d);
        if (o.bend) { os.detune.setValueAtTime(d + o.bend, t); os.detune.linearRampToValueAtTime(d, t + (o.bendT ?? 0.11)); }
        const g = G(k === (n >> 1) ? 0.4 : side);
        os.connect(g);
        g.connect(k === (n >> 1) ? C : k % 2 ? L : R);
      }
    }
    L.connect(hp); R.connect(hp); C.connect(hp); hp.connect(lp);
    let tail = lp;
    if (o.wob) {
      // 퓨처베이스식 음량 흔들기
      const w = G(1 - (o.wobDepth ?? 0.6) / 2), lfo = ctx.createOscillator(), lg = G((o.wobDepth ?? 0.6) / 2);
      lfo.type = 'sine'; lfo.frequency.value = o.wob / spb; lfo.start(t); lfo.stop(end);
      lfo.connect(lg); lg.connect(w.gain); lp.connect(w); tail = w;
    }
    tail.connect(amp);
    sends(amp, { cho: 0.45, ...o });
  }
  // 트랜스 게이트: 16분음표마다 켜고 끕니다(문자열 '1'은 켜짐, '.'은 꺼짐)
  function gate(p, t, dur, pat, peak, r) {
    const step = spb / 4;
    p.setValueAtTime(0, t);
    const steps = Math.max(1, Math.round(dur / step));
    for (let i = 0; i < steps; i++) {
      const on = pat[i % pat.length] !== '.';
      const s = t + i * step;
      if (on) { p.setTargetAtTime(peak, s, 0.004); p.setTargetAtTime(peak * 0.15, s + step * 0.62, 0.012); }
      else p.setTargetAtTime(0, s, 0.008);
    }
    p.setTargetAtTime(0, t + dur, r / 4.6);
    return t + dur + r * 1.4 + 0.02;
  }
  function pluck(ms, t, dur, o) {
    const v = o.v ?? 0.8;
    const cut = o.cut ?? 4200, dec = o.dec ?? 0.32;
    for (const m of ms) {
      const f = midiToFreq(m);
      const end = t + Math.min(dur + 0.1, dec * 2.4) + 0.08;
      const a = osc('saw~', f, t, end, -7), b = osc(o.wave2 || 'square', f, t, end, 7);
      const ga = G(0.5), gb = G(o.mix2 ?? 0.3);
      const lp = F('lowpass', cut, o.q ?? 2.2);
      lp.frequency.setValueAtTime(cut, t);
      lp.frequency.setTargetAtTime(Math.max(180, cut * 0.1), t + 0.004, (o.cutDec ?? 0.075));
      const amp = G(0);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(v * (o.level ?? 0.24) / Math.sqrt(ms.length), t + 0.002);
      amp.gain.setTargetAtTime(0, t + 0.003, dec / 3.2);
      if (dur < dec * 2.2) amp.gain.setTargetAtTime(0, t + dur, 0.03);
      a.connect(ga); b.connect(gb); ga.connect(lp); gb.connect(lp); lp.connect(amp);
      const pan = ctx.createStereoPanner(); pan.pan.value = o.pan ?? 0;
      amp.connect(pan);
      sends(pan, { cho: 0.4, ...o });
    }
  }
  function piano(ms, t, dur, o) {
    const v = o.v ?? 0.7;
    for (const m of ms) {
      const f = midiToFreq(m);
      const life = Math.max(0.8, 3.2 - (m - 48) * 0.035);
      const stop = t + Math.min(dur + 0.45, life) + 0.1;
      const a = osc('piano', f, t, stop, -1.5), b = osc('piano', f, t, stop, 1.8);
      const lp = F('lowpass', 1, 0.6);
      const bright = o.cut ?? 3600;
      lp.frequency.setValueAtTime(Math.min(16000, bright * (0.7 + v * 0.6)), t);
      lp.frequency.setTargetAtTime(Math.max(400, f * 2.2), t + 0.01, 0.35);
      const amp = G(0);
      const peak = v * (o.level ?? 0.2) / Math.sqrt(ms.length);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(peak, t + 0.004);
      amp.gain.setTargetAtTime(peak * 0.35, t + 0.005, 0.18);
      amp.gain.setTargetAtTime(0, t + 0.3, life / 4);
      amp.gain.setTargetAtTime(0, t + Math.max(0.05, dur), 0.08);
      const ga = G(0.5), gb = G(0.5);
      a.connect(ga); b.connect(gb); ga.connect(lp); gb.connect(lp); lp.connect(amp);
      // 해머 소리
      const n = noiseSrc(t, t + 0.04), nb = F('bandpass', Math.min(5000, f * 4), 1.2), ng = G(0);
      perc(ng.gain, t, peak * 0.22, 0.001, 0.02);
      n.connect(nb); nb.connect(ng); ng.connect(amp);
      const pan = ctx.createStereoPanner(); pan.pan.value = Math.max(-0.5, Math.min(0.5, (m - 64) / 40));
      amp.connect(pan);
      sends(pan, { cho: 0.18, ...o });
    }
  }
  // 로즈 전자피아노(로파이)
  function keys(ms, t, dur, o) {
    const v = o.v ?? 0.7;
    for (const m of ms) {
      const f = midiToFreq(m);
      const stop = t + dur + 0.5;
      const a = osc('sine', f, t, stop), b = osc('sine', f * 2, t, stop, 3), c = osc('sine', f * 7.02, t, t + 0.3);
      const ga = G(0.7), gb = G(0), gc = G(0);
      perc(gb.gain, t, 0.35, 0.002, 0.5);
      perc(gc.gain, t, 0.07 * v, 0.001, 0.08);
      const amp = G(0);
      const peak = v * (o.level ?? 0.26) / Math.sqrt(ms.length);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(peak, t + 0.004);
      amp.gain.setTargetAtTime(peak * 0.5, t + 0.005, 0.4);
      amp.gain.setTargetAtTime(0, t + dur, 0.09);
      const trem = ctx.createOscillator(), tg = G(0.12), tw = G(0.88);
      trem.frequency.value = 4.6; trem.start(t); trem.stop(stop);
      trem.connect(tg); tg.connect(tw.gain);
      a.connect(ga); b.connect(gb); c.connect(gc); ga.connect(tw); gb.connect(tw); gc.connect(tw);
      tw.connect(amp);
      const pan = ctx.createStereoPanner(); pan.pan.value = ((m % 5) - 2) * 0.12;
      amp.connect(pan);
      sends(pan, { cho: 0.35, ...o });
    }
  }
  function pad(ms, t, dur, o) {
    const v = o.v ?? 0.6;
    const a = o.a ?? 0.5, r = o.r ?? 1.0;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.12) / Math.sqrt(ms.length), a, 0.5, 0.9, dur, r);
    const cut = o.cut ?? 1600;
    const lp = F('lowpass', cut, 0.6);
    // 붙는 동안 필터가 천천히 열려 숨 쉬듯 들어옵니다.
    lp.frequency.setValueAtTime(cut * 0.45, t);
    lp.frequency.setTargetAtTime(cut, t, Math.max(0.05, a * 0.8));
    const L = ctx.createStereoPanner(), R = ctx.createStereoPanner();
    L.pan.value = -0.75; R.pan.value = 0.75;
    for (const m of ms) {
      const f = midiToFreq(m);
      [-10, 0, 11].forEach((d, k) => { const os = osc(o.wave || 'saw~', f, t, end, d); const g = G(0.33); os.connect(g); g.connect(k === 1 ? lp : k ? R : L); });
    }
    L.connect(lp); R.connect(lp); lp.connect(amp);
    sends(amp, { verb: 0.35, cho: 0.65, ...o });
  }
  function bell(ms, t, dur, o) {
    const v = o.v ?? 0.6;
    for (const m of ms) {
      const f = midiToFreq(m);
      const end = t + 1.6;
      const amp = G(0);
      perc(amp.gain, t, v * (o.level ?? 0.13) / Math.sqrt(ms.length), 0.001, o.dec ?? 1.1);
      [[1, 1], [2.76, 0.32], [5.4, 0.12], [8.93, 0.05]].forEach(([k, g0]) => {
        const os = osc('sine', f * k, t, end), g = G(0);
        perc(g.gain, t, g0, 0.001, (o.dec ?? 1.1) / k);
        os.connect(g); g.connect(amp);
      });
      const pan = ctx.createStereoPanner(); pan.pan.value = o.pan ?? ((m % 3) - 1) * 0.3;
      amp.connect(pan);
      sends(pan, { verb: 0.3, dly: 0.2, cho: 0.15, ...o });
    }
  }
  // 저음: 사인 서브(+살짝 찌그러뜨림)
  function sub(ms, t, dur, o) {
    const m = ms[0], f = midiToFreq(m);
    const v = o.v ?? 0.85;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.5), o.a ?? 0.006, 0.1, o.s ?? 0.92, dur, o.r ?? 0.05);
    const s = osc('sine', f, t, end);
    if (o.glide != null) { s.frequency.setValueAtTime(midiToFreq(o.glide), t); s.frequency.exponentialRampToValueAtTime(f, t + 0.07); }
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, o.drive ?? 1.3);
    s.connect(sh); sh.connect(amp);
    sends(amp, { ...o, verb: 0, dly: 0 });
  }
  function b808(ms, t, dur, o) {
    const m = ms[0], f = midiToFreq(m);
    const v = o.v ?? 0.9;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.55), 0.004, 0.6, 0.75, dur, 0.12);
    const s = osc('sine', f * 2.2, t, end);
    s.frequency.exponentialRampToValueAtTime(f, t + 0.035);
    if (o.glide != null) { s.frequency.setValueAtTime(midiToFreq(o.glide), t + 0.035); s.frequency.exponentialRampToValueAtTime(f, t + 0.12); }
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 2.2);
    const lp = F('lowpass', 900, 0.7);
    s.connect(sh); sh.connect(lp); lp.connect(amp);
    sends(amp, { ...o, verb: 0, dly: 0 });
  }
  // 리스 베이스: 어긋난 톱니 둘 + 서브, 천천히 움직이는 필터
  function reese(ms, t, dur, o) {
    const m = ms[0], f = midiToFreq(m);
    const v = o.v ?? 0.8;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.3), 0.01, 0.2, 0.9, dur, 0.08);
    const a = osc('sawtooth', f, t, end, -16), b = osc('sawtooth', f, t, end, 15), s = osc('sine', f, t, end);
    const lp = F('lowpass', o.cut ?? 650, 1.6);
    const lfo = ctx.createOscillator(), lg = G(o.cutMod ?? 320);
    lfo.frequency.value = o.lfo ?? 0.7; lfo.start(t); lfo.stop(end);
    lfo.connect(lg); lg.connect(lp.frequency);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 1.8);
    const ga = G(0.36), gb = G(0.36), gs = G(0.9);
    a.connect(ga); b.connect(gb); ga.connect(sh); gb.connect(sh); sh.connect(lp); lp.connect(amp);
    s.connect(gs); gs.connect(amp);
    sends(amp, { ...o, verb: 0, dly: 0 });
  }
  // 플럭 베이스(하우스·신스웨이브)
  function pbass(ms, t, dur, o) {
    const m = ms[0], f = midiToFreq(m);
    const v = o.v ?? 0.8;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.34), 0.004, o.dec ?? 0.22, o.s ?? 0.35, dur, 0.05);
    const a = osc('sawtooth', f, t, end, -5), b = osc('square', f, t, end, 6), s = osc('sine', f, t, end);
    const lp = F('lowpass', o.cut ?? 1800, 2.5);
    lp.frequency.setValueAtTime(o.cut ?? 1800, t);
    lp.frequency.setTargetAtTime(Math.max(140, f * 2), t + 0.004, o.cutDec ?? 0.06);
    const ga = G(0.33), gb = G(0.22), gs = G(0.8);
    a.connect(ga); b.connect(gb); ga.connect(lp); gb.connect(lp); lp.connect(amp); s.connect(gs); gs.connect(amp);
    sends(amp, { ...o, verb: 0, dly: 0 });
  }
  // 일렉트로 그롤: 찌그러뜨린 톱니 묶음 + 요동치는 공명 필터
  function growl(ms, t, dur, o) {
    const m = ms[0], f = midiToFreq(m);
    const v = o.v ?? 0.85;
    const amp = G(0);
    const end = adsr(amp.gain, t, v * (o.level ?? 0.26), 0.004, 0.15, 0.8, dur, 0.04);
    const mixg = G(1);
    [-12, 0, 11].forEach((d) => { const os = osc('sawtooth', f, t, end, d); const g = G(0.3); os.connect(g); g.connect(mixg); });
    const sq = osc('square', f / 2, t, end), sg = G(0.25); sq.connect(sg); sg.connect(mixg);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 3);
    const lp = F('lowpass', 400, o.q ?? 7);
    const hi = o.cut ?? 3200;
    lp.frequency.setValueAtTime(380, t);
    lp.frequency.exponentialRampToValueAtTime(hi, t + Math.min(0.09, dur * 0.4));
    lp.frequency.setTargetAtTime(520, t + Math.min(0.09, dur * 0.4), Math.max(0.03, dur * 0.35));
    const s = osc('sine', f / (f > 120 ? 2 : 1), t, end), ssg = G(o.subLevel ?? 0.55);
    mixg.connect(sh); sh.connect(lp); lp.connect(amp); s.connect(ssg); ssg.connect(amp);
    sends(amp, o);
  }
  // 보컬 찹: 톱니를 모음 포먼트 필터로 깎아 사람 목소리처럼 들리게 합니다.
  function chop(ms, t, dur, o) {
    const v = o.v ?? 0.8;
    for (const m of ms) {
      const f = midiToFreq(m);
      const end = t + dur + (o.r ?? 0.06) * 1.6 + 0.03;
      const src = G(1);
      const a = osc('saw~', f, t, end), b = osc('saw~', f * 1.003, t, end);
      a.detune.setValueAtTime(o.scoop ?? -70, t); a.detune.linearRampToValueAtTime(0, t + 0.045);
      b.detune.setValueAtTime(o.scoop ?? -70, t); b.detune.linearRampToValueAtTime(0, t + 0.045);
      if (dur > 0.22) {
        const lfo = ctx.createOscillator(), lg = G(0);
        lfo.frequency.value = 5.4; lfo.start(t); lfo.stop(end);
        lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(14, t + 0.25);
        lfo.connect(lg); lg.connect(a.detune); lg.connect(b.detune);
      }
      const ga = G(0.6), gb = G(0.4);
      a.connect(ga); b.connect(gb); ga.connect(src); gb.connect(src);
      const n = noiseSrc(t, end), ng = G(0.035); n.connect(ng); ng.connect(src);
      const fmt = G(1);
      const v1 = FORMANTS[o.vowel || 'a'] || FORMANTS.a, v2 = o.to ? (FORMANTS[o.to] || v1) : null;
      for (let i = 0; i < 3; i++) {
        const bp = F('bandpass', v1[0][i], [5, 7, 9][i]);
        if (v2) bp.frequency.linearRampToValueAtTime(v2[0][i], t + Math.max(0.06, dur * 0.85));
        const g = G(v1[1][i] * [3.4, 4.4, 5.2][i]);
        src.connect(bp); bp.connect(g); g.connect(fmt);
      }
      const body = F('lowpass', Math.min(1400, f * 2.5), 0.7), bg = G(0.22);
      src.connect(body); body.connect(bg); bg.connect(fmt);
      const amp = G(0);
      adsr(amp.gain, t, v * (o.level ?? 0.3) / Math.sqrt(ms.length), 0.007, 0.12, 0.88, dur, o.r ?? 0.06);
      fmt.connect(amp);
      const pan = ctx.createStereoPanner(); pan.pan.value = o.pan ?? 0;
      amp.connect(pan);
      sends(pan, { verb: 0.22, dly: 0.16, cho: 0.22, ...o });
    }
  }
  // 신스 리드: 톱니 둘 + 사각파, 늦게 들어오는 비브라토, 미끄러지기
  function lead(ms, t, dur, o) {
    const v = o.v ?? 0.8;
    const m = ms[0], f = midiToFreq(m);
    const end = t + dur + (o.r ?? 0.12) * 1.6 + 0.03;
    const mixg = G(1);
    const parts = [['saw~', -9, 0.4], ['saw~', 9, 0.4], [o.wave2 || 'square', o.sub ? -1200 : 0, o.sub ? 0.35 : 0.22]];
    const oscs = parts.map(([ty, d, g0]) => { const os = osc(ty, f, t, end, d); const g = G(g0); os.connect(g); g.connect(mixg); return [os, d]; });
    if (o.glide != null) for (const [os] of oscs) { os.frequency.setValueAtTime(midiToFreq(o.glide), t); os.frequency.exponentialRampToValueAtTime(f, t + 0.06); }
    if (dur > 0.25) {
      const lfo = ctx.createOscillator(), lg = G(0);
      lfo.frequency.value = o.vib ?? 5.6; lfo.start(t); lfo.stop(end);
      lg.gain.setValueAtTime(0, t + 0.15); lg.gain.linearRampToValueAtTime(o.vibDepth ?? 16, t + 0.4);
      lfo.connect(lg); for (const [os] of oscs) lg.connect(os.detune);
    }
    const lp = F('lowpass', o.cut ?? 5200, o.q ?? 1.2);
    lp.frequency.setValueAtTime((o.cut ?? 5200) * 0.4, t);
    lp.frequency.exponentialRampToValueAtTime(o.cut ?? 5200, t + 0.03);
    lp.frequency.setTargetAtTime((o.cut ?? 5200) * 0.7, t + 0.05, 0.2);
    const amp = G(0);
    adsr(amp.gain, t, v * (o.level ?? 0.22), o.a ?? 0.006, 0.2, o.s ?? 0.85, dur, o.r ?? 0.12);
    mixg.connect(lp); lp.connect(amp);
    sends(amp, { verb: 0.2, dly: 0.22, cho: 0.2, ...o });
  }
  // 빅룸 리드: 짧고 굵은 스탭
  function stab(ms, t, dur, o) {
    const v = o.v ?? 0.9;
    for (const m of ms) {
      const f = midiToFreq(m);
      const life = Math.min(dur, o.dec ?? 0.22);
      const end = t + life + 0.25;
      const mixg = G(1);
      [[-18, 0.3], [0, 0.35], [17, 0.3]].forEach(([d, g0]) => { const os = osc('saw~', f, t, end, d); const g = G(g0); os.connect(g); g.connect(mixg); });
      const sq = osc('square', f * 2, t, end, 4), sg = G(0.12); sq.connect(sg); sg.connect(mixg);
      const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 2);
      const hp = F('highpass', 200, 0.7), lp = F('lowpass', o.cut ?? 6500, 1);
      const amp = G(0);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(v * (o.level ?? 0.2) / Math.sqrt(ms.length), t + 0.003);
      amp.gain.setTargetAtTime(v * (o.level ?? 0.2) * 0.6 / Math.sqrt(ms.length), t + 0.01, 0.08);
      amp.gain.setTargetAtTime(0, t + life, 0.035);
      mixg.connect(sh); sh.connect(hp); hp.connect(lp); lp.connect(amp);
      sends(amp, { verb: 0.32, cho: 0.2, ...o });
    }
  }
  const VOICES = { saw, pluck, piano, keys, pad, bell, sub, b808, reese, pbass, growl, chop, lead, stab };

  // ───────────── 효과음 ─────────────
  function riser(t, dur, o) {
    const v = o.v ?? 0.8;
    const n = noiseSrc(t, t + dur + 0.05), bp = F('bandpass', 350, 1.6), g = G(0);
    bp.frequency.setValueAtTime(350, t); bp.frequency.exponentialRampToValueAtTime(o.top ?? 9000, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * v, t + dur * 0.97); g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    n.connect(bp); bp.connect(g);
    const s = osc('sawtooth', 110, t, t + dur + 0.05), lp = F('lowpass', 1800, 1), sg = G(0);
    s.frequency.exponentialRampToValueAtTime(o.pitchTop ?? 1100, t + dur);
    sg.gain.setValueAtTime(0.0001, t); sg.gain.exponentialRampToValueAtTime(0.05 * v, t + dur * 0.97); sg.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    s.connect(lp); lp.connect(sg);
    const out = G(1); g.connect(out); sg.connect(out);
    sends(out, { bus: 'fx', verb: 0.3 });
  }
  function reverse(t, dur, o) {
    const v = o.v ?? 0.8;
    const n = noiseSrc(t, t + dur + 0.02), hp = F('highpass', 2600, 0.7), g = G(0);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3 * v, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.012);
    n.connect(hp); hp.connect(g);
    sends(g, { bus: 'fx', verb: 0.2 });
  }
  function impact(t, dur, o) {
    const v = o.v ?? 0.9;
    const s = osc('sine', 82, t, t + 1.8), g = G(0);
    s.frequency.exponentialRampToValueAtTime(31, t + 1.2);
    perc(g.gain, t, 0.55 * v, 0.003, 1.2);
    s.connect(g); g.connect(drums);
    const n = noiseSrc(t, t + 2), lp = F('lowpass', 5000, 0.7), ng = G(0);
    lp.frequency.setValueAtTime(6000, t); lp.frequency.exponentialRampToValueAtTime(220, t + 1.4);
    perc(ng.gain, t, 0.28 * v, 0.002, 1.4);
    n.connect(lp); lp.connect(ng);
    sends(ng, { bus: 'fx', verb: 0.45 });
  }
  function downlifter(t, dur, o) {
    const v = o.v ?? 0.7;
    const n = noiseSrc(t, t + dur + 0.05), bp = F('bandpass', 7000, 1.4), g = G(0);
    bp.frequency.setValueAtTime(7000, t); bp.frequency.exponentialRampToValueAtTime(260, t + dur);
    perc(g.gain, t, 0.26 * v, 0.01, dur);
    n.connect(bp); bp.connect(g);
    sends(g, { bus: 'fx', verb: 0.35 });
  }
  function crackle(t, dur, o) {
    const s = ctx.createBufferSource();
    s.buffer = crackleBuf(ctx); s.loop = true;
    const g = G(0), hp = F('highpass', 900, 0.6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32 * (o.v ?? 0.7), t + 0.4);
    g.gain.setValueAtTime(0.32 * (o.v ?? 0.7), t + Math.max(0.5, dur - 0.5)); g.gain.linearRampToValueAtTime(0, t + dur);
    s.start(t); s.stop(t + dur + 0.05);
    s.connect(hp); hp.connect(g); g.connect(fxBus);
  }
  // 턴테이블 스크래치: 목소리 같은 톱니를 빠르게 앞뒤로 긁는 소리
  function scratch(t, dur, o) {
    const v = o.v ?? 0.85;
    const len = Math.max(0.12, Math.min(0.26, dur || 0.18));
    const a = osc('sawtooth', 240, t, t + len + 0.05), n = noiseSrc(t, t + len + 0.05, 1.3);
    const fr = a.frequency;
    fr.setValueAtTime(140, t); fr.exponentialRampToValueAtTime(720, t + len * 0.32);
    fr.exponentialRampToValueAtTime(180, t + len * 0.62); fr.exponentialRampToValueAtTime(560, t + len * 0.9);
    const bp = F('bandpass', 1300, 1.3), bp2 = F('bandpass', 2400, 2);
    bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(2200, t + len * 0.32); bp.frequency.exponentialRampToValueAtTime(900, t + len * 0.62); bp.frequency.exponentialRampToValueAtTime(1900, t + len * 0.9);
    const g = G(0), p = g.gain;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(0.32 * v, t + 0.012); p.linearRampToValueAtTime(0.06 * v, t + len * 0.48);
    p.linearRampToValueAtTime(0.28 * v, t + len * 0.6); p.linearRampToValueAtTime(0, t + len);
    const ag = G(0.6), ng = G(0.5);
    a.connect(ag); ag.connect(bp); n.connect(ng); ng.connect(bp2); bp.connect(g); bp2.connect(g);
    sends(g, { bus: 'fx', verb: 0.08 });
  }
  const FX = { riser, reverse, impact, downlifter, crackle, scratch };

  // ── 이벤트 재생 ──
  function play(e, t) {
    if (e.k === 'd') { const f = DRUMS[e.i]; if (f) f(t, e); return; }
    if (e.k === 'x') { const f = FX[e.i]; if (f) f(t, (e.d || 1) * spb, e); return; }
    const P = presets[e.i] || { voice: e.i };
    const f = VOICES[P.voice];
    if (!f) return;
    // 화음·선율 세기를 아주 조금씩 흔들어 사람이 친 것처럼 만듭니다(시각은 건드리지 않습니다).
    const v = e.v != null && e.k === 'c' ? e.v * (0.95 + jit() * 0.08) : e.v;
    const o = e.o ? { ...P, ...e.o, v } : { ...P, v };
    if (e.k === 'c') f(e.ms, t, e.d * spb, o);
    else f([e.m], t, e.d * spb, e.gl != null ? { ...o, glide: e.gl } : o);
  }

  // ── DJ 필터(플레이어가 누르고 있는 동안) ──
  let wob = null;
  const fx = {
    /** 빌드업: 하이패스를 끝 시각까지 올립니다. */
    sweep(until) {
      const t = now(), f = djHP.frequency, q = djHP.Q;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.max(12, f.value), t);
      f.exponentialRampToValueAtTime(1500, Math.max(t + 0.3, until));
      q.cancelScheduledValues(t); q.setValueAtTime(q.value, t); q.linearRampToValueAtTime(4.5, Math.max(t + 0.3, until));
    },
    /** 브레이크: 로우패스를 박자에 맞춰 흔듭니다. */
    wobble() {
      const t = now(), f = djLP.frequency;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.min(21000, f.value), t); f.exponentialRampToValueAtTime(1300, t + 0.25);
      djLP.Q.cancelScheduledValues(t); djLP.Q.setValueAtTime(djLP.Q.value, t); djLP.Q.linearRampToValueAtTime(7, t + 0.25);
      if (!wob) {
        const l = ctx.createOscillator(), lg = G(0);
        l.type = 'sine'; l.frequency.value = 1 / spb; l.start(t);
        lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(950, t + 0.3);
        l.connect(lg); lg.connect(f);
        wob = { l, lg };
      }
    },
    /** 손을 떼면 원래 소리로 돌아갑니다. */
    release(fast = false) {
      const t = now();
      for (const [p, v] of [[djHP.frequency, 12], [djLP.frequency, 21000]]) { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.exponentialRampToValueAtTime(v, t + (fast ? 0.03 : 0.22)); }
      for (const p of [djHP.Q, djLP.Q]) { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0.7, t + 0.15); }
      if (wob) { const w = wob; wob = null; w.lg.gain.setTargetAtTime(0, t, 0.04); w.l.stop(t + 0.3); }
    },
    /** 실패: 테이프가 멈추듯 어둡게 가라앉습니다. */
    powerDown() {
      const t = now(), f = djLP.frequency;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.min(21000, f.value), t); f.exponentialRampToValueAtTime(140, t + 1.1);
      master.gain.setTargetAtTime(0, t + 0.5, 0.3);
      const s = osc('sawtooth', 220, t, t + 1.2), g = G(0), lp = F('lowpass', 1200, 1);
      s.frequency.exponentialRampToValueAtTime(30, t + 1.1);
      perc(g.gain, t, 0.12, 0.01, 1);
      s.connect(lp); lp.connect(g); g.connect(fxBus);
    },
  };

  /** 재생이 끝난 뒤 계속 도는 코러스 LFO 등을 멈춥니다. */
  function dispose(at = ctx.currentTime) {
    for (const l of lfos.splice(0)) { try { l.stop(at); } catch (e) {} }
    if (wob) { try { wob.l.stop(at); } catch (e) {} wob = null; }
  }

  return { ctx, spb, master, fx, play, duck, dispose, drums: DRUMS, voices: VOICES, effects: FX, nodes: { mix, djHP, djLP, glue, limiter, pump } };
}

// ───────────── 덱(트랙 재생기) ─────────────
const LOOK = 0.16;
/**
 * @param {BaseAudioContext} ctx
 * @param {object} track tracks.js 의 buildTrack 결과(events, bpm, beats, presets)
 * @param {{destination?: AudioNode, owned?: Set<number>, gain?: number, onEnd?: Function, interval?: number, lite?: boolean}} o
 */
export function createDeck(ctx, track, { destination, owned = new Set(), gain = 1, onEnd, interval = 25, lite = false } = {}) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(destination || ctx.destination);
  const eng = createEngine({ ctx, destination: out, bpm: track.bpm, presets: track.presets, tone: track.tone || 20000, lite });
  const spb = 60 / track.bpm, ev = track.events;
  let t0 = 0, idx = 0, timer = 0, ended = false, stopped = false, stopAt = Infinity;
  function pump() {
    const nowT = ctx.currentTime, horizon = Math.min(nowT + LOOK, stopAt);
    while (idx < ev.length) {
      const e = ev[idx], t = t0 + e.b * spb;
      if (t > horizon) break;
      idx++;
      if (e.k === 'L' && owned.has(e.id)) continue;
      if (t < nowT - 0.015) continue;
      eng.play(e, Math.max(t, nowT));
    }
    if (!ended && nowT > t0 + track.beats * spb + 1.5) { ended = true; if (onEnd) onEnd(); }
  }
  const deck = {
    ctx, eng, spb, track, owned,
    fx: eng.fx,
    get startTime() { return t0; },
    /** fromBeat 박부터 at(오디오 시각)에 시작합니다. */
    start(fromBeat = 0, at = ctx.currentTime + 0.12, { fadeIn = 0.015, until = Infinity } = {}) {
      t0 = at - fromBeat * spb;
      stopAt = until;
      idx = 0;
      while (idx < ev.length && ev[idx].b < fromBeat - 1e-6) idx++;
      out.gain.cancelScheduledValues(at);
      out.gain.setValueAtTime(0, at);
      out.gain.linearRampToValueAtTime(gain, at + fadeIn);
      clearInterval(timer);
      timer = setInterval(pump, interval);
      pump();
      return t0;
    },
    stop(fade = 0.05) {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + fade);
      setTimeout(() => { try { out.disconnect(); } catch (e) {} eng.dispose(); }, (fade + 0.5) * 1000);
    },
    fadeOut(sec) { const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + sec); },
    beatTime(b) { return t0 + b * spb; },
    beatAt(t) { return (t - t0) / spb; },
    /** 플레이어가 친 음: when(오디오 시각)에 그 이벤트를 연주합니다. */
    trigger(e, when) { if (!stopped) eng.play(e, Math.max(when, ctx.currentTime)); },
    sfx(name, when = ctx.currentTime, o = {}) { if (!stopped) eng.play({ k: 'x', i: name, d: o.d || 0.5, v: o.v ?? 0.85 }, Math.max(when, ctx.currentTime)); },
    get stopped() { return stopped; },
  };
  return deck;
}

/** 레코드 고르기용 미리듣기: 드롭 첫 박부터 seconds 초 동안 틀고 부드럽게 줄입니다. 멈추는 함수를 돌려줍니다. */
export function previewDrop(ctx, track, { destination, seconds = 11, onEnd, lite = false } = {}) {
  const deck = createDeck(ctx, track, { destination, gain: 0.85, lite });
  const from = Math.max(0, track.previewBeat - 4);
  const at = ctx.currentTime + 0.06;
  deck.start(from, at, { fadeIn: 0.35, until: at + seconds + 0.2 });
  const t1 = setTimeout(() => deck.fadeOut(1.2), Math.max(0, seconds - 1.2) * 1000);
  const t2 = setTimeout(() => { deck.stop(0.05); if (onEnd) onEnd(); }, seconds * 1000 + 300);
  return () => { clearTimeout(t1); clearTimeout(t2); deck.stop(0.12); };
}

/** 오프라인 렌더(검사용). 지정한 구간을 AudioBuffer 로 돌려줍니다. */
export async function renderOffline(track, { fromBeat = 0, seconds = 8, sampleRate = 44100, owned, filter, trim, lite = false } = {}) {
  const ctx = new OfflineAudioContext(2, Math.ceil(sampleRate * seconds), sampleRate);
  const eng = createEngine({ ctx, bpm: track.bpm, presets: track.presets, tone: track.tone || 20000, lite, ...(trim ? { trim } : {}) });
  const spb = 60 / track.bpm;
  const t0 = -fromBeat * spb;
  const until = fromBeat + seconds / spb;
  for (const e of track.events) {
    if (e.b < fromBeat - 1e-6 || e.b > until) continue;
    if (owned && e.k === 'L' && owned.has(e.id)) continue;
    if (filter && !filter(e)) continue;
    eng.play(e, Math.max(0, t0 + e.b * spb));
  }
  return ctx.startRendering();
}

/** 렌더 결과 측정: 최고값, RMS(dBFS), 대역별 에너지 비율 */
export function measure(buf) {
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  let peak = 0, sum = 0, nan = 0;
  for (let i = 0; i < L.length; i++) {
    const a = L[i], b = R[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) { nan++; continue; }
    peak = Math.max(peak, Math.abs(a), Math.abs(b));
    sum += a * a + b * b;
  }
  const rms = Math.sqrt(sum / (2 * L.length));
  // 단순 1극 필터로 저·중·고역 에너지를 나눠 봅니다.
  const sr = buf.sampleRate;
  const k = (fc) => 1 - Math.exp((-2 * Math.PI * fc) / sr);
  const kL = k(150), kH = k(4000);
  let lo = 0, hi = 0, mid = 0, l1 = 0, h1 = 0;
  for (let i = 0; i < L.length; i++) {
    const x = (L[i] + R[i]) / 2;
    l1 += (x - l1) * kL;
    h1 += (x - h1) * kH;
    const low = l1, high = x - h1, md = x - low - high;
    lo += low * low; hi += high * high; mid += md * md;
  }
  const tot = lo + mid + hi || 1;
  const db = (v) => (v > 0 ? 20 * Math.log10(v) : -120);
  return { peak: +peak.toFixed(4), peakDb: +db(peak).toFixed(2), rmsDb: +db(rms).toFixed(2), nan, low: +(lo / tot).toFixed(3), mid: +(mid / tot).toFixed(3), high: +(hi / tot).toFixed(3) };
}
