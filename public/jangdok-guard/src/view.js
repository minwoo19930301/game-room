// 장독대 수비대 view: three.js scene, lighting keyframes, camera framing, sync from sim state and events.
// The view only reads state and events. It never changes the rules.
import * as THREE from 'three';
import { MAP, TOWERS, WAVES, ENEMIES } from './data.js?v=1';
import { buildScenery, makeTower, animalDef, materials, CROCK_SLOTS, U, rng, M } from './models.js?v=1';
import { createFx, CELL } from './fx.js?v=1';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - (1 - t) * (1 - t);
const easeIO = (t) => t * t * (3 - 2 * t);
function angLerp(a, b, t) { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }

// ------------------------------------------------------------------ lighting keyframes (SPEC 5.3)
const KEYS = [
  // Review round 1: sky is a screen-space gradient (top of the frame = warm horizon glow, bottom = cool depth),
  // the rim is a warm-white back light by day so straw silhouettes catch an edge, and K3 is a real night.
  { sky: [0xf6d7b4, 0x9fbdd0], key: [0xffd9a8, 2.4], el: 38, az: 35, hemi: [0xffe6c4, 0x6b5640, 0.85], rim: [0xfff0d8, 0.6], fog: [0xefe1c6, 24, 50], lantern: 0, exp: 1.05, env: 0.45 },
  { sky: [0xf4b47e, 0x8aa2c2], key: [0xffb070, 2.1], el: 20, az: 70, hemi: [0xffd2a8, 0x5a4636, 0.75], rim: [0xffe2c0, 0.6], fog: [0xe7c3a2, 24, 50], lantern: 0.4, exp: 1.05, env: 0.4 },
  { sky: [0xec9c86, 0x5a6fa8], key: [0xffc89a, 1.4], el: 14, az: 80, hemi: [0xc9d4ef, 0x4b3f3a, 0.7], rim: [0xd8dcff, 0.5], fog: [0x8fa0bd, 26, 56], lantern: 1.0, exp: 1.1, env: 0.32 },
  { sky: [0x343a78, 0x141c3c], key: [0x9db0e0, 0.38], el: 48, az: -30, hemi: [0x5a6a9c, 0x221e2a, 0.55], rim: [0x9fb8ff, 0.5], fog: [0x2e3a62, 26, 60], lantern: 1.0, exp: 0.95, env: 0.12 },
  { sky: [0xffd29a, 0xe8b8b0], key: [0xffcf9a, 2.6], el: 12, az: 120, hemi: [0xffe2c4, 0x6b5640, 0.9], rim: [0xfff0d8, 0.5], fog: [0xf6dcc0, 24, 50], lantern: 0, exp: 1.05, env: 0.45 },
];
function keyFor(state) {
  if (!state) return 0;
  if (state.phase === 'won') return 4;
  const w = state.wave;
  if (w <= 4) return 0;
  if (w <= 7) return 1;
  if (w <= 10) return 2;
  return 3;
}

const TIERS = {
  high: { dpr: 2, shadow: 2048, soft: true, lights: 3, clearcoat: 2, particles: 400, grass: 200, trail: 20, smoke: 10, aa: true },
  medium: { dpr: 1.5, shadow: 1024, soft: false, lights: 1, clearcoat: 1, particles: 200, grass: 80, trail: 12, smoke: 6, aa: true },
  low: { dpr: 1, shadow: 0, soft: false, lights: 0, clearcoat: 0, particles: 100, grass: 0, trail: 8, smoke: 4, aa: false },
};

const BLOB_R = { mouse: 0.18, raccoon: 0.24, hedgehog: 0.22, fox: 0.26, boar: 0.5, bigboar: 0.68, crow: 0.18 };
const POOL = { mouse: 40, raccoon: 16, hedgehog: 16, crow: 16, fox: 12, boar: 1, bigboar: 1 };
const GAIT = { mouse: 12, raccoon: 5, hedgehog: 4, crow: 6, fox: 7, boar: 3, bigboar: 3 };

export function createView(canvas, opts = {}) {
  const preview = !!opts.preview;
  let tierName = opts.tier || 'high';
  let tier = TIERS[tierName];
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const R = rng(1234);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.aa, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xefe1c6, 24, 50);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 200);

  // ---------------------------------------------------------------- environment map made at run time
  {
    const pm = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    const sg = new THREE.SphereGeometry(10, 32, 16);
    const c = new Float32Array(sg.attributes.position.count * 3);
    const top = new THREE.Color(0xa89c8c), hor = new THREE.Color(0xb8a890), bot = new THREE.Color(0x4a3a2c), tmp = new THREE.Color();
    for (let i = 0; i < sg.attributes.position.count; i++) {
      const y = sg.attributes.position.getY(i) / 10;
      if (y > 0) tmp.copy(hor).lerp(top, Math.pow(y, 0.6)); else tmp.copy(hor).lerp(bot, Math.pow(-y, 0.5));
      c.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    sg.setAttribute('color', new THREE.BufferAttribute(c, 3));
    env.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const box = (x, y, z, w, h, k, col) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    };
    box(4, 7, 3, 3.2, 2.2, 7, 0xffe2b8);
    box(-6, 4, -3, 3, 1.8, 3, 0xbfd4ff);
    box(0, 3.5, 8, 5, 1.0, 2.2, 0xffffff);
    scene.environment = pm.fromScene(env, 0.035).texture;
    pm.dispose();
  }

  // ---------------------------------------------------------------- sky and lights
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec2 uRes; varying vec3 vP;
      void main(){
        // a vertical gradient in screen space (the camera looks down, so a world-space sky showed one flat colour)
        vec2 uv = gl_FragCoord.xy / uRes;
        float t = smoothstep(0.0, 1.0, uv.y);
        vec3 c = mix(bottom, top, t * t * (3.0 - 2.0 * t));
        // soft radial vignette toward the corners
        vec2 q = (uv - vec2(0.5, 0.55)) * vec2(uRes.x / uRes.y * 0.75, 1.0);
        c *= 1.0 - 0.22 * smoothstep(0.3, 1.0, length(q));
        gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), skyMat);
  sky.renderOrder = -10;
  scene.add(sky);
  // a large soft shadow under the floating slab grounds the diorama against the sky
  {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(17, 12.5), new THREE.MeshBasicMaterial({ map: t, color: 0x10141c, transparent: true, depthWrite: false, fog: false }));
    under.rotation.x = -Math.PI / 2; under.position.set(0.15, -1.6, 0.6); under.renderOrder = -9;
    scene.add(under);
  }

  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.castShadow = true;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 3;
  const sc = key.shadow.camera;
  sc.left = -7; sc.right = 7; sc.top = 5; sc.bottom = -5; sc.near = 1; sc.far = 50;
  scene.add(key, key.target);
  const hemi = new THREE.HemisphereLight(0xffe6c4, 0x6b5640, 0.85);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(0x9fb8ff, 0.3);
  {
    const az = 215 * Math.PI / 180, el = 30 * Math.PI / 180;
    rim.position.set(Math.sin(az) * Math.cos(el) * 20, Math.sin(el) * 20, Math.cos(az) * Math.cos(el) * 20);
  }
  scene.add(rim);

  // ---------------------------------------------------------------- scenery
  const S = buildScenery();
  for (const m of S.meshes) scene.add(m);
  const MAT = materials();
  const lanternLights = S.lanterns.pivots.map((p, i) => {
    const l = new THREE.PointLight(0xffb070, 0, 4.5, 1.6);
    l.position.set(p.x, p.y - 0.25, p.z);
    scene.add(l);
    return l;
  });
  const fx = createFx(scene);

  // crocks
  const crockState = CROCK_SLOTS.map((s, i) => ({ ...s, on: true, pop: -1, rest: null }));
  let crocksMax = -1;
  // the soy surface inside every crock: near-black brown, a little glossy but with almost no environment
  // reflection, sitting a few cm under the rim with a dark inner-neck band. Without it the glazed (clearcoat)
  // interior floor mirrored the sky as a white disc at night (review round 1).
  const soy = (() => {
    const disc = new THREE.CircleGeometry(0.1, 20); disc.rotateX(-Math.PI / 2);
    const band = new THREE.CylinderGeometry(0.101, 0.099, 1, 20, 1, true); band.translate(0, 0.5, 0);
    const g = mergeSimple([disc, band]);
    const m = new THREE.MeshStandardMaterial({ color: 0x1c0e06, roughness: 0.22, metalness: 0, envMapIntensity: 0.08, side: THREE.DoubleSide });
    m.userData.noEnv = true;
    const im = new THREE.InstancedMesh(g, m, 12);
    im.name = 'soy'; im.count = 0; im.frustumCulled = false;
    scene.add(im);
    return im;
  })();
  function mergeSimple(list) {
    const pos = [], nor = [];
    for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return out;
  }
  function layoutCrocks(max) {
    crocksMax = max;
    const counts = [0, 0, 0];
    let nSoy = 0;
    const hIndex = (h) => (h < 0.4 ? 0 : h < 0.48 ? 1 : 2);
    for (let i = 0; i < 12; i++) {
      const s = CROCK_SLOTS[i];
      if (i >= max) continue;
      const k = hIndex(s.h);
      S.crockMeshes[k].setMatrixAt(counts[k]++, M([s.x, 0.25, s.z], [0, s.yaw, 0]));
      const H = [0.36, 0.44, 0.52][k];
      soy.setMatrixAt(nSoy++, M([s.x, 0.25 + H * 0.86 + 0.012, s.z], [0, 0, 0], [1, H * 0.1, 1]));
    }
    soy.count = nSoy; soy.instanceMatrix.needsUpdate = true;
    S.crockMeshes.forEach((m, k) => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; m.visible = counts[k] > 0; });
    crockState.forEach((c, i) => { c.on = i < max; c.pop = -1; c.rest = null; });
    shadowDirty = true;
  }

  // ---------------------------------------------------------------- animals: one instanced mesh per part per type
  const animalMeshes = {};
  const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
  for (const type of Object.keys(POOL)) {
    const def = animalDef(type);
    animalMeshes[type] = def.parts.map((p) => {
      const per = p.pivots ? p.pivots.length : 1;
      const mat = MAT.animal;
      const im = new THREE.InstancedMesh(p.geo, mat, POOL[type] * per);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < POOL[type] * per; i++) im.setColorAt(i, _c.setRGB(1, 1, 1));
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.frustumCulled = false; im.visible = false; im.name = type + '.' + p.name;
      scene.add(im);
      return { ...p, im, per, n: 0 };
    });
  }

  // ---------------------------------------------------------------- state mirrored by the view
  const towers = new Array(10).fill(null); // { id, kind, level, group, t, anim, ... }
  const recs = new Map(); // enemy id -> visual record (render-only bookkeeping)
  let lastState = null;
  let time = 0;
  let keyIndex = -1, keyFrom = null, keyT = 1, keyForced = null;
  const cur = { sky: [new THREE.Color(), new THREE.Color()], key: new THREE.Color(), keyI: 2.4, el: 38, az: 35, hemiS: new THREE.Color(), hemiG: new THREE.Color(), hemiI: 0.85, rim: 0.3, rimC: new THREE.Color(), fog: new THREE.Color(), fogN: 24, fogF: 50, lantern: 0, exp: 1.05, env: 0.45 };
  let shadowDirty = true, frameNo = 0;
  let shake = 0, shakeT = 0;
  let drumAnim = -1, drumMeter = 0, drumFull = false;
  let lanternSwing = 0;
  let windBurst = 0;
  let drumWave = -1; // seconds since the drum, while its dust front crosses the yard
  let gateOpen = 0, gateTarget = 0;
  let firstSync = true, lidSilent = true;
  const fallingLeaves = [];
  for (let i = 0; i < 6; i++) fallingLeaves.push({ t: R() * 6, x: 0, y: 0, z: 0 });

  // camera
  const cam = { yaw: 0, yawTarget: 0, dist: 20, distTarget: 20, portrait: false, title: false, titleK: 1, sway: !reduced, debug: null, offY: 0, target: new THREE.Vector3(0, 0, 0.2), pitch: 55 * Math.PI / 180, previewFit: preview };
  let W = 1, H = 1;

  // ---------------------------------------------------------------- lighting
  function applyKey(k, t) {
    const A = keyFrom, B = KEYS[k];
    const mixC = (out, a, b) => out.set(a).lerp(_c.set(b), t);
    if (!A) { keyFrom = B; }
    const a = keyFrom;
    mixC(cur.sky[0], a.sky[0], B.sky[0]); mixC(cur.sky[1], a.sky[1], B.sky[1]);
    mixC(cur.key, a.key[0], B.key[0]); cur.keyI = lerp(a.key[1], B.key[1], t);
    cur.el = lerp(a.el, B.el, t); cur.az = angLerp(a.az * Math.PI / 180, B.az * Math.PI / 180, t) * 180 / Math.PI;
    mixC(cur.hemiS, a.hemi[0], B.hemi[0]); mixC(cur.hemiG, a.hemi[1], B.hemi[1]); cur.hemiI = Math.max(0.55, lerp(a.hemi[2], B.hemi[2], t));
    mixC(cur.rimC, a.rim[0], B.rim[0]); cur.rim = lerp(a.rim[1], B.rim[1], t);
    mixC(cur.fog, a.fog[0], B.fog[0]); cur.fogN = lerp(a.fog[1], B.fog[1], t); cur.fogF = lerp(a.fog[2], B.fog[2], t);
    cur.lantern = lerp(a.lantern, B.lantern, t); cur.exp = lerp(a.exp, B.exp, t); cur.env = lerp(a.env, B.env, t);
  }
  function setKeyTarget(k, instant) {
    if (k === keyIndex) return;
    // freeze the current blend as the new start
    keyFrom = keyIndex < 0 || instant ? KEYS[k] : {
      sky: [cur.sky[0].getHex(), cur.sky[1].getHex()], key: [cur.key.getHex(), cur.keyI], el: cur.el, az: cur.az,
      hemi: [cur.hemiS.getHex(), cur.hemiG.getHex(), cur.hemiI], rim: [cur.rimC.getHex(), cur.rim], fog: [cur.fog.getHex(), cur.fogN, cur.fogF], lantern: cur.lantern, exp: cur.exp, env: cur.env,
    };
    keyIndex = k; keyT = instant ? 1 : 0;
    applyKey(k, keyT);
  }
  let dimLose = 0, exposurePulse = 0;
  function updateLights(dt) {
    if (keyT < 1) {
      keyT = Math.min(1, keyT + dt / 2);
      applyKey(keyIndex, easeIO(keyT));
      if (frameNo % 4 === 0) shadowDirty = true;
    }
    const dim = 1 - 0.2 * dimLose;
    skyMat.uniforms.top.value.copy(cur.sky[0]).multiplyScalar(dim);
    skyMat.uniforms.bottom.value.copy(cur.sky[1]).multiplyScalar(dim);
    key.color.copy(cur.key); key.intensity = cur.keyI * dim;
    const el = cur.el * Math.PI / 180, az = cur.az * Math.PI / 180;
    key.target.position.set(0, 0, 0);
    // azimuth is measured from +z (the camera side) toward +x
    key.position.set(Math.sin(az) * Math.cos(el) * 22, Math.sin(el) * 22, Math.cos(az) * Math.cos(el) * 22);
    hemi.color.copy(cur.hemiS); hemi.groundColor.copy(cur.hemiG); hemi.intensity = Math.max(0.55, cur.hemiI * dim);
    rim.intensity = cur.rim; rim.color.copy(cur.rimC);
    // fog distances are tuned for the landscape framing (camera about 24 units out); scale with the real distance
    const fk = Math.max(1, (cam.debug ? cam.dist : cam.dist * cam.titleK) / 24);
    scene.fog.color.copy(cur.fog).multiplyScalar(dim); scene.fog.near = cur.fogN * fk; scene.fog.far = cur.fogF * fk;
    exposurePulse = Math.max(0, exposurePulse - dt / 0.35);
    renderer.toneMappingExposure = cur.exp * (1 + 0.16 * exposurePulse * exposurePulse);
    if (frameNo % 30 === 0) collectEnvMats();
    for (const m of envMats) if (!m.userData.noEnv) m.envMapIntensity = cur.env * (m.metalness > 0.5 ? 2.6 : m.isMeshPhysicalMaterial ? 0.8 : 1) * (m.userData.envBoost || 1);
    const night = clamp((cur.lantern - 0.3) / 0.7, 0, 1);
    const moon = clamp((0.9 - cur.keyI) / 0.5, 0, 1); // 0 by day and at dusk, 1 under the K3 moon
    // the darker mats would read as holes under the moon (worst on low, which has no lantern lights): a faint lift
    if (!MAT.weave.emissiveMap) { MAT.weave.emissiveMap = MAT.weave.map; MAT.weave.emissive.set(0x6a5034); MAT.weave.needsUpdate = true; }
    MAT.weave.emissiveIntensity = moon * (tier.lights ? 0.22 : 0.4);
    MAT.lantern.emissiveIntensity = 0.15 + cur.lantern * 1.6;
    MAT.animal.emissiveIntensity = 0.6 + night * 1.2;
    MAT.glaze.emissive.set(0x6b3e26).multiplyScalar(keyIndex === 3 ? 0.15 * Math.min(1, keyT * 2) : 0);
    MAT.glazeLow.emissive.copy(MAT.glaze.emissive);
    // night (K3) lanterns carve warm pools in the yard: brighter and a little wider than at dusk
    lanternLights.forEach((l, i) => { l.intensity = cur.lantern * (4.5 + 4 * moon) * (1 + Math.sin(time * 9 + i * 2) * 0.04); l.distance = 4.5 + 1.5 * moon; });
  }
  // every standard material in the scene follows the keyframe's environment intensity, including the
  // per-object clones (canopy, fruit, grass, flags, garlands) made by the sway shaders; re-collected twice a second
  const envMats = new Set(Object.values(MAT).filter((m) => m && m.isMeshStandardMaterial));
  function collectEnvMats() {
    scene.traverse((o) => { const ms = o.material; if (!ms) return; for (const m of Array.isArray(ms) ? ms : [ms]) if (m.isMeshStandardMaterial) envMats.add(m); });
  }

  // ---------------------------------------------------------------- quality
  function setQuality(name) {
    tierName = TIERS[name] ? name : 'high';
    tier = TIERS[tierName];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preview ? Math.min(1.5, tier.dpr) : tier.dpr));
    renderer.shadowMap.enabled = tier.shadow > 0;
    renderer.shadowMap.type = tier.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    key.castShadow = tier.shadow > 0;
    if (tier.shadow && key.shadow.mapSize.x !== tier.shadow) {
      key.shadow.mapSize.set(tier.shadow, tier.shadow);
      if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
    }
    // lights stay in the scene; visibility picks the tier (one recompile on change)
    lanternLights.forEach((l, i) => { l.visible = tier.lights === 3 || (tier.lights === 1 && i === 1); });
    const glaze = tier.clearcoat >= 1 ? MAT.glaze : MAT.glazeLow;
    S.crockMeshes.forEach((m) => (m.material = glaze)); S.lids.material = glaze;
    S.drum.shell.material = tier.clearcoat >= 2 ? MAT.drumShell : MAT.drumShellLow;
    S.grass.count = tier.grass; S.grass.visible = tier.grass > 0;
    fx.setCap(tier.particles);
    // all materials need the shadow and light defines refreshed
    scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
    shadowDirty = true;
    resize();
  }

  // ---------------------------------------------------------------- camera framing
  const corners = [];
  for (const x of [-5.9, 5.9]) for (const z of [-3.95, 3.95]) for (const y of [-0.5, 0.8]) corners.push(new THREE.Vector3(x, y, z));
  const _v = new THREE.Vector3();
  function placeCamera(dist, yaw, pitch, target) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    camera.position.set(target.x + Math.sin(yaw) * cp * dist, target.y + sp * dist, target.z + Math.cos(yaw) * cp * dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
  }
  function reserves() {
    if (preview) return { top: 0, bottom: 0, side: 0 };
    if (cam.portrait) return { top: 112, bottom: 120, side: 0 };
    // phone landscape (height < 500): the HUD moves into side columns, so the board takes the full height
    if (H < 500) return { top: 12, bottom: 12, side: 112 };
    return { top: 64, bottom: 96, side: 0 };
  }
  // Binary search for the distance that fits the slab box in the usable band, then shift the view vertically.
  function fitDistance(yaw) {
    const res = reserves();
    const margin = 0.06;
    const availH = Math.max(80, H - res.top - res.bottom);
    // portrait is width-bound and has no HUD on the sides, so the slab may run closer to the edges there
    const widthFrac = preview ? 0.72 : (1 - 2 * (cam.portrait ? 0.025 : margin)) * (W - 2 * res.side) / W;
    let lo = 5, hi = 120;
    camera.clearViewOffset();
    camera.aspect = W / H; camera.updateProjectionMatrix();
    let box = null;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      placeCamera(mid, yaw, cam.pitch, cam.target);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const c of corners) {
        _v.copy(c).project(camera);
        x0 = Math.min(x0, _v.x); x1 = Math.max(x1, _v.x); y0 = Math.min(y0, _v.y); y1 = Math.max(y1, _v.y);
      }
      const wPx = (x1 - x0) / 2 * W, hPx = (y1 - y0) / 2 * H;
      const ok = wPx <= W * widthFrac && hPx <= availH * (1 - 2 * (res.side ? 0.02 : margin));
      if (ok) { hi = mid; box = { y0, y1 }; } else lo = mid;
    }
    // vertical offset (pixels) that centres the box inside the band
    let offY = 0;
    if (box) {
      const cy = ((box.y0 + box.y1) / 2 * -0.5 + 0.5) * H; // box centre in px from the top
      const bandC = res.top + availH / 2;
      offY = cy - bandC;
    }
    return { dist: hi, offY };
  }
  let fit = { dist: 20, offY: 0 };
  function resize() {
    W = canvas.clientWidth || window.innerWidth; H = canvas.clientHeight || window.innerHeight;
    renderer.setSize(W, H, false);
    { const pr = renderer.getPixelRatio(); skyMat.uniforms.uRes.value.set(W * pr, H * pr); }
    const portrait = W / H < 0.8;
    if (portrait !== cam.portrait || firstResize) {
      cam.portrait = portrait;
      cam.yawTarget = portrait ? Math.PI / 2 : 0;
      if (firstResize) cam.yaw = cam.yawTarget;
    }
    fit = fitDistance(cam.yawTarget);
    cam.distTarget = fit.dist;
    if (firstResize) { cam.dist = fit.dist; cam.offY = fit.offY; }
    firstResize = false;
    shadowDirty = true;
  }
  let firstResize = true;

  function updateCamera(dt) {
    const k = 1 - Math.exp(-dt / 0.15);
    cam.yaw = lerp(cam.yaw, cam.yawTarget, k);
    cam.dist = lerp(cam.dist, cam.distTarget, k);
    cam.offY = lerp(cam.offY, fit.offY, k);
    cam.titleK = lerp(cam.titleK, cam.title ? 1.15 : 1, 1 - Math.exp(-dt / 0.25));
    camera.aspect = W / H;
    if (cam.debug) {
      const d = cam.debug;
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      placeCamera(d.dist, d.yaw, d.pitch, new THREE.Vector3(d.x, d.y, d.z));
      return;
    }
    let yaw = cam.yaw;
    if (cam.sway) yaw += Math.sin(time * TAU / 18) * (1 * Math.PI / 180);
    if (preview) yaw += Math.sin(time * TAU / 20) * (4 * Math.PI / 180);
    camera.setViewOffset(W, H, 0, cam.offY, W, H);
    camera.updateProjectionMatrix();
    placeCamera(cam.dist * cam.titleK, yaw, cam.pitch, cam.target);
    if (shake > 0 && !reduced) {
      shakeT += dt;
      const a = shake * Math.max(0, 1 - shakeT / 0.25);
      if (shakeT > 0.25) shake = 0;
      camera.position.x += Math.sin(time * 71) * a;
      camera.position.y += Math.sin(time * 53 + 1) * a * 0.6;
      camera.updateMatrixWorld(true);
    }
  }
  function addShake(a) { if (reduced) return; shake = Math.min(0.06, a); shakeT = 0; }

  // ---------------------------------------------------------------- towers
  function makeTowerVis(st, anim) {
    const g = makeTower(st.kind, st.level);
    const m = MAP.mats[st.spot];
    const holder = new THREE.Group();
    holder.position.set(m.x, 0.05, m.z);
    holder.add(g);
    scene.add(holder);
    const v = {
      id: st.id, kind: st.kind, level: st.level, spot: st.spot, holder, g, t: 0, anim: anim || null, animT: 0,
      yaw: Math.atan2(st.aimX - m.x, st.aimZ - m.z) || 0, lean: 0, recoil: 0, spin: 0, spinRate: 0.6, wob: 0, wobT: 9, strikeT: 9, startled: 0,
      trails: [], pendingLevel: 0, smokeAcc: 0, fanT: R() * 6,
    };
    if (st.kind === 'gong') v.yaw = 0.25 * (m.x > 0 ? -1 : 1);
    if (st.kind === 'brazier') v.yaw = R() * TAU;
    bindParts(v);
    return v;
  }
  function bindParts(v) {
    const g = v.g;
    v.body = g.getObjectByName('body');
    v.leanG = g.getObjectByName('lean');
    v.band = g.getObjectByName('band');
    v.hat = g.getObjectByName('hat');
    v.spinG = g.getObjectByName('spin');
    v.fan = g.getObjectByName('fan');
    v.gong = g.getObjectByName('gong');
    v.mallet = g.getObjectByName('mallet');
    v.mallet2 = g.getObjectByName('mallet2');
    v.cans = g.userData.cans || null;
    v.trails = v.cans ? v.cans.map(() => []) : [];
    if (v.kind !== 'sling') g.rotation.y = v.yaw;
  }
  function swapLevel(v, level) {
    v.holder.remove(v.g);
    v.g = makeTower(v.kind, level);
    v.holder.add(v.g);
    v.level = level;
    bindParts(v);
    shadowDirty = true;
  }
  function removeTowerVis(v) { scene.remove(v.holder); }

  function syncTowers(state, silent) {
    for (let s = 0; s < 10; s++) {
      const st = state.towers[s];
      let v = towers[s];
      if (v && (!st || st.id !== v.id || st.kind !== v.kind)) {
        towers[s] = null;
        if (silent) removeTowerVis(v);
        else { v.anim = 'sell'; v.animT = 0; sellers.push(v); fx.puff(v.holder.position.x, 0.1, v.holder.position.z, { n: 8, size: 0.18 }); }
        v = null;
      }
      if (st && !v) {
        v = towers[s] = makeTowerVis(st, silent ? null : 'build');
        shadowDirty = true;
        if (!silent) { v.holder.position.y = 1.25; }
      }
      if (st && v && st.level !== v.level && v.pendingLevel !== st.level) {
        if (silent) swapLevel(v, st.level);
        else { v.anim = 'upgrade'; v.animT = 0; v.pendingLevel = st.level; fx.sparkleSpiral(v.holder.position.x, v.holder.position.z); }
      }
    }
  }
  const sellers = [];

  function animateTowers(state, dt) {
    for (let i = sellers.length - 1; i >= 0; i--) {
      const v = sellers[i];
      v.animT += dt;
      const t = Math.min(1, v.animT / 0.3);
      v.holder.position.y = 0.05 - t * 0.5;
      v.holder.scale.setScalar(1 - t * 0.6);
      if (t >= 1) { removeTowerVis(v); sellers.splice(i, 1); shadowDirty = true; }
    }
    for (let s = 0; s < 10; s++) {
      const v = towers[s];
      if (!v) continue;
      const st = state && state.towers[s];
      const m = MAP.mats[s];
      const h = v.holder;
      // build / upgrade animations
      let sx = 1, sy = 1, extraY = 0, spinY = 0;
      if (v.anim === 'build') {
        v.animT += dt;
        const t = v.animT;
        if (t < 0.18) { const k = t / 0.18; extraY = 1.2 * (1 - k * k); }
        else {
          const k = Math.min(1, (t - 0.18) / 0.35);
          if (t - dt < 0.18) { fx.puff(m.x, 0.06, m.z, { n: 8, size: 0.16, speed: 1.1, up: 0.15 }); shadowDirty = true; }
          // squash to (1.15, 0.7), overshoot to 1.08, settle
          const sq = k < 0.3 ? lerp(0.7, 1.08, k / 0.3) : k < 0.6 ? lerp(1.08, 0.97, (k - 0.3) / 0.3) : lerp(0.97, 1, (k - 0.6) / 0.4);
          sy = sq; sx = 1 + (1 - sq) * 0.5;
          if (k >= 1) { v.anim = null; shadowDirty = true; }
        }
      } else if (v.anim === 'upgrade') {
        v.animT += dt;
        const k = Math.min(1, v.animT / 0.4);
        extraY = Math.sin(k * Math.PI) * 0.15;
        spinY = easeIO(k) * TAU;
        if (k >= 0.5 && v.pendingLevel && v.level !== v.pendingLevel) swapLevel(v, v.pendingLevel);
        if (k >= 1) { v.anim = null; v.pendingLevel = 0; shadowDirty = true; }
      }
      // startled: squash to 0.85 with a shiver, three grey drops
      const startled = st && st.startledT > 0;
      v.startled = lerp(v.startled, startled ? 1 : 0, 1 - Math.exp(-dt / 0.08));
      if (v.startled > 0.02) {
        sy *= 1 - 0.15 * v.startled; sx *= 1 + 0.06 * v.startled;
        h.position.x = m.x + Math.sin(time * 60) * 0.015 * v.startled;
        const top = (v.g.userData.top || 0.9) + 0.1;
        for (let k = 0; k < 3; k++) {
          const a = time * 2 + k * 2.1;
          fx.norm.add(m.x + Math.cos(a) * 0.18, top + 0.06 * Math.sin(time * 6 + k), m.z + Math.sin(a) * 0.1, 0.09, 0.11, 0, CELL.drop, 0.78, 0.82, 0.86, 0.9 * v.startled);
        }
      } else h.position.x = m.x;
      h.position.y = 0.05 + extraY + (v.anim === 'build' && v.animT < 0.18 ? 0 : 0);
      if (v.anim === 'build' && v.animT < 0.18) h.position.y = 0.05 + extraY;
      h.scale.set(sx, sy, sx);
      h.rotation.y = spinY;

      if (!st) continue;
      const stats = TOWERS[st.kind].levels[st.level - 1];
      if (v.kind === 'sling') {
        const want = Math.atan2(st.aimX - m.x, st.aimZ - m.z);
        v.yaw = angLerp(v.yaw, want, 1 - Math.exp(-10 * dt));
        v.body.rotation.y = v.yaw;
        v.recoil = Math.max(0, v.recoil - dt / 0.12);
        v.leanG.rotation.x = -6 * Math.PI / 180 * v.recoil;
        // band draws back as the cooldown runs out, snaps on fire
        const cd = st.cooldown / Math.max(1, Math.round(stats.interval * 60));
        const pull = v.recoil > 0 ? 0 : clamp(1 - cd, 0, 1);
        if (v.band) v.band.position.z = 0.06 - 0.1 * easeIO(pull);
        if (v.hat) { v.hat.rotation.x = lerp(v.hat.rotation.x, startled ? 0.55 : -0.3, 1 - Math.exp(-dt / 0.08)); v.hat.position.y = 0.8 - 0.08 * v.startled; v.hat.position.z = -0.02 + 0.06 * v.startled; }
      } else if (v.kind === 'ember') {
        let active = false;
        if (!startled) for (const e of state.enemies) { if (!e.flying && e.hp > 0 && Math.hypot(e.x - m.x, e.z - m.z) <= stats.range) { active = true; break; } }
        v.active = active;
        v.spinRate = lerp(v.spinRate, startled ? 0.1 : active ? 2.4 : 0.6, 1 - Math.exp(-dt * 2.5));
        v.spin += v.spinRate * TAU * dt;
        v.spinG.rotation.y = -v.spin;
        v.flare = Math.max(0, (v.flare || 0) - dt / 0.2);
        // trails from the can world positions
        const segN = tier.trail;
        const c = Math.cos(-v.spin + v.g.rotation.y), sN = Math.sin(-v.spin + v.g.rotation.y);
        v.cans.forEach((p, k) => {
          // rotate (p.x, p.z) by the spin about y
          const ang = -v.spin + v.g.rotation.y;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const wx = m.x + p[0] * ca + p[2] * sa, wz = m.z - p[0] * sa + p[2] * ca, wy = 0.05 + 0.72 + p[1] + 0.03;
          const tr = v.trails[k];
          tr.push({ x: wx, y: wy, z: wz });
          while (tr.length > segN) tr.shift();
          const heat = 0.5 + 0.5 * clamp((v.spinRate - 0.6) / 1.8, 0, 1) + (v.flare || 0) * 0.6;
          if (tr.length > 2) fx.ribbons.strip(tr, 0.045, 1.0 * heat, 0.36 * heat, 0.06 * heat, 0.75);
          fx.add.add(wx, wy, wz, 0.42, 0.42, 0, CELL.glow, 1.0 * heat, 0.45 * heat, 0.12 * heat, 0.45);
          // a small flickering flame over the coals and a warm glow on the ground under the can
          const fl = 0.85 + 0.15 * Math.sin(time * 23 + k * 2.1 + s) + 0.08 * Math.sin(time * 37 + k);
          fx.add.add(wx, wy + 0.09 * fl, wz, 0.13, 0.2 * fl, 0, CELL.flame, 1.0 * heat, 0.42 * heat, 0.1 * heat, 0.8);
          fx.decalsAdd.add(wx, 0.02, wz, 0.32, 1.0, 0.42, 0.12, 0.28 * heat, 0, 0.9, 0, 1);
          if (st.level === 3 && R() < dt * 10) fx.spawn({ x: wx, y: wy - 0.05, z: wz, vx: (R() - 0.5) * 0.2, vy: -0.2, vz: (R() - 0.5) * 0.2, g: -3, drag: 0.5, life: 0.5, s0: 0.05, s1: 0.01, r: 2.4, gg: 1.2, b: 0.3, a0: 1, a1: 0, cell: CELL.spark, add: true });
        });
        if (active) fx.decals.add(m.x, 0.025, m.z, stats.range, 1.0, 0.45, 0.12, 0.3 + 0.08 * Math.sin(time * 8), 0.95, 0.04, 0, 0.12);
      } else if (v.kind === 'brazier') {
        // smoke drifting outward to the radius: the smoke disc is the area
        // round 2: by day (K0, K1) twice the smoke at a higher alpha, a cool grey that reads on the tan earth,
        // with warm-tinted puffs low by the bowl. At dusk and night the old density already reads.
        const day = keyIndex <= 1;
        const n = tier.smoke * (day ? 2 : 1);
        v.smokeAcc += dt * n / 1.6;
        while (v.smokeAcc >= 1) {
          v.smokeAcc -= 1;
          const a = R() * TAU, sp = stats.range / 1.6 * (0.6 + R() * 0.5);
          const warm = R() < 0.35;
          fx.spawn({ x: m.x + Math.cos(a) * 0.1, y: warm ? 0.42 : 0.5, z: m.z + Math.sin(a) * 0.1, vx: Math.cos(a) * sp * (warm ? 0.5 : 1), vy: 0.08, vz: Math.sin(a) * sp * (warm ? 0.5 : 1), drag: 0.4, life: warm ? 0.9 : 1.6, s0: 0.3, s1: warm ? 0.6 : 0.9,
            r: warm ? 0.98 : day ? 0.86 : 0.95, gg: warm ? 0.7 : day ? 0.84 : 0.86, b: warm ? 0.56 : day ? 0.86 : 0.8, a0: day ? 0.75 : 0.5, a1: 0, cell: CELL.smoke, add: false, floor: 0.15 });
        }
        fx.add.add(m.x, 0.5, m.z, 0.62, 0.62, 0, CELL.glow, 1.0, 0.42, 0.12, 0.38 + 0.08 * Math.sin(time * 11 + s));
        // two or three low flickering flames over the coals and a slow rise of sparks
        for (let k = 0; k < 3; k++) {
          const a = k * 2.1 + s, fl = 0.8 + 0.2 * Math.sin(time * (17 + k * 5) + a) + 0.1 * Math.sin(time * 41 + k);
          if (k === 2 && fl < 0.85) continue;
          fx.add.add(m.x + Math.cos(a) * 0.07, 0.5 + 0.06 * fl, m.z + Math.sin(a) * 0.07, 0.14, 0.22 * fl, Math.sin(time * 3 + a) * 0.15, CELL.flame, 1.0, 0.38, 0.08, 0.7);
        }
        fx.decalsAdd.add(m.x, 0.02, m.z, 0.55, 1.0, 0.42, 0.14, 0.2, 0, 0.9, 0, 1);
        if (R() < dt * 7) fx.spawn({ x: m.x + (R() - 0.5) * 0.25, y: 0.5, z: m.z + (R() - 0.5) * 0.25, vx: (R() - 0.5) * 0.15, vy: 0.45 + R() * 0.35, vz: (R() - 0.5) * 0.15, g: 0, drag: 0.4, life: 0.9, s0: 0.045, s1: 0.012, r: 2.5, gg: 1.0, b: 0.25, a0: 1, a1: 0, cell: CELL.spark, add: true });
        if (v.fan) { v.fanT += dt; v.fan.rotation.y = Math.sin(v.fanT * 5) * 0.6; }
      } else if (v.kind === 'gong') {
        // round 2: in portrait the camera looks along -x, so the disc turns a quarter to face it (view only)
        v.g.rotation.y = v.yaw + (cam.portrait ? Math.PI / 2 : 0);
        v.wobT += dt; v.strikeT += dt;
        const wob = v.wobT < 0.6 ? Math.sin(v.wobT * 30) * 0.16 * (1 - v.wobT / 0.6) : 0;
        v.gong.rotation.x = wob;
        v.gong.rotation.z = wob * 0.3;
        // windup from state: mallet swings back during the 15-tick windup; forward hit after the strike
        const wind = st.windup > 0 ? 1 - st.windup / 15 : 0;
        const back = st.windup > 0 ? easeIO(wind) * 1.0 : Math.max(0, 1 - v.strikeT / 0.06) * 0 + (v.strikeT < 0.2 ? -0.05 * (1 - v.strikeT / 0.2) : 0);
        if (v.mallet) v.mallet.rotation.y = back + 0.08;
        if (v.mallet2) v.mallet2.rotation.y = -back - 0.08;
      }
    }
  }

  // ---------------------------------------------------------------- enemies
  function syncEnemies(state, alpha, silent) {
    const seen = frameNo;
    for (const e of state.enemies) {
      let r = recs.get(e.id);
      if (!r) {
        r = { id: e.id, type: e.type, phase: R() * TAU, heading: e.heading, x: e.x, y: e.y, z: e.z, hp: e.hp, flash: 0, squash: 0, bristle: 0, mode: 'alive', t: 0, burn: 0, ring: R() };
        recs.set(e.id, r);
      }
      r.seen = seen;
      r.e = e;
      if (r.mode !== 'alive') continue;
      r.x = lerp(e.px, e.x, alpha); r.y = lerp(e.py, e.y, alpha); r.z = lerp(e.pz, e.z, alpha);
      if (e.hp < r.hp - 0.01) { r.burn = Math.min(1, r.burn + 0.25); }
      r.hp = e.hp;
    }
    for (const [id, r] of recs) {
      if (r.seen !== seen && r.mode === 'alive') recs.delete(id);
    }
  }

  const PORTRAIT_BOOST = { mouse: 1.35, hedgehog: 1.15, crow: 1.15, raccoon: 1.1 };
  // Small boards (portrait phones, landscape phones) get the boost; it fades out between 44 and 56 px per tile.
  const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
  let pptKey = '', boostK = 0;
  function smallBoardK() {
    const key = W + 'x' + H + ':' + camera.position.x.toFixed(1) + camera.position.z.toFixed(1) + camera.position.y.toFixed(1);
    if (key === pptKey) return boostK;
    pptKey = key;
    _pa.set(-0.5, 0, 0.2).project(camera); _pb.set(0.5, 0, 0.2).project(camera);
    const ax = (_pa.x * 0.5 + 0.5) * W, ay = (-_pa.y * 0.5 + 0.5) * H, bx = (_pb.x * 0.5 + 0.5) * W, by = (-_pb.y * 0.5 + 0.5) * H;
    _pa.set(0, 0, -0.3).project(camera); _pb.set(0, 0, 0.7).project(camera);
    const cx = (_pa.x * 0.5 + 0.5) * W, cy = (-_pa.y * 0.5 + 0.5) * H, dx = (_pb.x * 0.5 + 0.5) * W, dy = (-_pb.y * 0.5 + 0.5) * H;
    const ppt = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(dx - cx, dy - cy));
    boostK = cam.portrait ? 1 : Math.min(1, Math.max(0, (56 - ppt) / 12));
    return boostK;
  }
  function drawEnemies(state, dt) {
    const bk = smallBoardK();
    for (const type in animalMeshes) for (const p of animalMeshes[type]) p.n = 0;
    const drumReady = state && state.drum.meter >= state.drum.max;
    for (const [id, r] of recs) {
      const e = r.e;
      const def = animalDef(r.type);
      // portrait phones draw the board at about 43 px per tile, so the small animals get a view-only size boost
      const boost = 1 + ((PORTRAIT_BOOST[r.type] || 1) - 1) * bk;
      const base = (def.scale || 1) * boost;
      r.flash = Math.max(0, r.flash - dt);
      r.squash = Math.max(0, r.squash - dt / 0.12);
      r.bristle = Math.max(0, r.bristle - dt / 0.15);
      r.burn = Math.max(0, r.burn - dt * 1.5);
      let x = r.x, y = r.y, z = r.z, sc = base, lift = 0, flipX = 0, alphaS = 1, stretch = 1, pitchX = 0, rollZ = 0;
      const moving = e && r.mode === 'alive' && e.stunT <= 0 && !(e.boss && (e.action === 'telegraph' || e.action === 'rear'));
      const speedK = e && e.dashT > 0 ? 1.8 : e && e.boss && e.action === 'charge' ? 2.0 : e && e.slow > 0 ? 1 - e.slow * 0.8 : 1;
      if (moving) r.phase += dt * GAIT[r.type] * TAU * speedK;
      if (r.mode === 'alive' && e) {
        r.heading = angLerp(r.heading, e.heading, 1 - Math.exp(-dt * 10));
      }
      if (r.mode === 'chased') {
        r.t += dt;
        const t = r.t;
        if (t < 0.35) { const k = t / 0.35; lift = Math.sin(k * Math.PI) * 0.35; flipX = k * TAU; }
        else {
          const k = Math.min(1, (t - 0.35) / 0.6);
          x -= Math.sin(r.heading) * k * 0.9; z -= Math.cos(r.heading) * k * 0.9;
          sc = base * (1 - k);
          r.phase += dt * GAIT[r.type] * TAU * 1.6;
          if (k >= 1) { recs.delete(id); continue; }
        }
      } else if (r.mode === 'leak') {
        r.t += dt;
        const k = Math.min(1, r.t / 0.35);
        sc = base * (1 - k);
        lift = k * 0.2;
        if (k >= 1) { recs.delete(id); continue; }
      }
      // gait: bob, roll and squash and stretch
      const ph = r.phase;
      let bob = 0, roll = 0, sq = 0;
      if (r.type === 'mouse') { bob = Math.abs(Math.sin(ph)) * 0.02; roll = Math.sin(ph) * 0.06; sq = Math.sin(ph * 2) * 0.05; }
      else if (r.type === 'raccoon') { bob = Math.abs(Math.sin(ph)) * 0.025; roll = Math.sin(ph) * 6 * Math.PI / 180; sq = Math.sin(ph * 2) * 0.04; }
      else if (r.type === 'hedgehog') { bob = Math.abs(Math.sin(ph)) * 0.02; sq = Math.sin(ph * 2) * 0.05; }
      else if (r.type === 'fox') { bob = Math.abs(Math.sin(ph)) * 0.035; sq = Math.sin(ph * 2) * 0.05; roll = Math.sin(ph) * 0.03; }
      else if (r.type === 'crow') { bob = Math.sin(time * 2 + r.ring * 6) * 0.08; }
      else { bob = Math.abs(Math.sin(ph)) * 0.03; sq = Math.sin(ph * 2) * 0.03; roll = Math.sin(ph) * 0.03; }
      if (!moving && r.mode === 'alive') { sq *= 0.2; bob *= 0.3; }
      // reactions
      if (e && r.mode === 'alive') {
        if (e.dashT > 0) stretch = 1.25;
        if (e.boss) {
          if (e.action === 'charge') pitchX = 10 * Math.PI / 180;
          if (e.action === 'rear') { const k = 1 - e.actionT / 60; pitchX = -25 * Math.PI / 180 * Math.min(1, k * 4); }
          if (e.action === 'telegraph') { rollZ = Math.sin(time * 30) * 0.03; }
        }
      }
      const hitSq = r.squash > 0 ? 1 - 0.1 * r.squash : 1;
      const sy = (1 + sq) * hitSq, sxz = (1 - sq * 0.5) * (2 - hitSq);
      const wob = r.cancel > 0 ? Math.sin(r.cancel * 40) * 0.12 * r.cancel : 0;
      if (r.cancel > 0) r.cancel = Math.max(0, r.cancel - dt);
      // base matrix: position, heading, flip, roll, pitch, scale
      _e.set(pitchX + flipX, r.heading, roll + rollZ + wob, 'YXZ');
      _q.setFromEuler(_e);
      let gy = r.type === 'crow' ? y + bob : bob + lift;
      let px = x, pz = z;
      if (pitchX < 0) {
        // rotate about the hind feet (local z = -0.4) so the rump stays on the ground
        const hz = -0.4 * sc, a = -pitchX;
        const dz = hz - hz * Math.cos(a), dy = -hz * Math.sin(a);
        gy += dy;
        px += Math.sin(r.heading) * dz; pz += Math.cos(r.heading) * dz;
      }
      _p.set(px, gy, pz);
      _s.set(sc * sxz, sc * sy, sc * sxz * stretch);
      _m.compose(_p, _q, _s);
      // colour: hit flash white, slowed or burning red tint
      let cr = 1, cg = 1, cb = 1;
      if (r.flash > 0 || (r.mode === 'chased' && r.t < 0.08)) { cr = cg = cb = 3.2; }
      else {
        const red = (e && e.slow > 0 ? 0.15 : 0) + r.burn * 0.25;
        cr = 1 + red; cg = 1 - red * 0.35; cb = 1 - red * 0.4;
      }
      const parts = animalMeshes[r.type];
      const pool = POOL[r.type];
      for (const p of parts) {
        if (p.n >= pool * p.per) continue;
        if (!p.pivots) {
          let mm = _m;
          if (p.name === 'shell' && r.bristle > 0) { /* handled below via pivots */ }
          p.im.setMatrixAt(p.n, mm);
          p.im.setColorAt(p.n, _c.setRGB(cr, cg, cb));
          p.n++;
          continue;
        }
        for (let k = 0; k < p.pivots.length; k++) {
          const pv = p.pivots[k];
          let rx = 0, ry = 0, rz = 0, ps = 1;
          if (p.name === 'legs') {
            const side = k % 2 ? -1 : 1, front = k < 2;
            const off = (front ? 0 : Math.PI) + (side > 0 ? 0 : Math.PI);
            rx = Math.sin(ph + off) * (r.type === 'boar' || r.type === 'bigboar' ? 0.45 : 0.7) * (moving ? 1 : 0.1);
            if (e && e.boss && e.action === 'telegraph' && front) rx = Math.sin(time * 18 + side) * 0.7;
            if (e && e.boss && e.action === 'rear' && front) rx = -0.9;
            if (r.type === 'crow') rx = 0;
          } else if (p.name === 'tail') {
            ry = Math.sin(ph * 0.5) * 0.35; rx = Math.sin(ph) * 0.1;
            if (e && e.dashT > 0) rx = 0.6;
          } else if (p.name === 'wingR' || p.name === 'wingL') {
            const s = p.name === 'wingR' ? -1 : 1;
            rz = s * Math.sin(time * 6 * TAU + r.ring * 6) * 35 * Math.PI / 180;
          } else if (p.name === 'shell') {
            ps = 1 + r.bristle * 0.1 + Math.sin(ph * 2) * 0.02;
          } else if (p.name === 'jaw') {
            rx = e && e.boss && e.action === 'rear' ? 0.5 : e && e.boss && e.action === 'telegraph' ? Math.abs(Math.sin(time * 14)) * 0.15 : 0;
          }
          _e.set(rx, ry, rz);
          _q.setFromEuler(_e);
          _m2.compose(_p.set(pv[0], pv[1], pv[2]), _q, _s.set(ps, ps, ps));
          _m2.premultiply(_m);
          p.im.setMatrixAt(p.n, _m2);
          p.im.setColorAt(p.n, _c.setRGB(cr, cg, cb));
          p.n++;
        }
      }
      // blob shadow (crows shrink with height)
      const br = BLOB_R[r.type] * (r.type === 'crow' ? 0.6 : 1) * (sc / base) * boost;
      fx.blobs.add(x, 0.012, z, br * 1.25, 0.08, 0.05, 0.03, r.type === 'crow' ? 0.5 : 0.9);
      if (r.mode !== 'alive' || !e) continue;
      // HP pill after the first damage
      if (e.hp < e.maxHp - 0.01) {
        const top = def.h * base + (r.type === 'crow' ? y : 0) + 0.16;
        fx.pills.add(x, top, z, clamp(e.hp / e.maxHp, 0, 1), 1, e.boss ? 0.6 * base : 0.34);
      }
      // stun stars
      if (e.stunT > 0) {
        const top = def.h * base + (r.type === 'crow' ? y : 0) + 0.05;
        for (let k = 0; k < 3; k++) {
          const a = time * 5 + k * TAU / 3;
          // bigger, lit 3D stars that read at the wide camera (review round 1)
          fx.stars.add(x + Math.cos(a) * 0.22 * base, top + 0.04 + Math.sin(time * 7 + k) * 0.03, z + Math.sin(a) * 0.22 * base, 0.3, a * 2, 0, 1.7 * (e.boss ? 1.5 : 1));
        }
      }
      // fox dash speed lines and a tail streak
      if (e.dashT > 0) {
        for (let k = 0; k < 3; k++) {
          const off = (k - 1) * 0.08;
          fx.norm.add(x - Math.sin(r.heading) * (0.35 + k * 0.05) + Math.cos(r.heading) * off, 0.2 + k * 0.06, z - Math.cos(r.heading) * (0.35 + k * 0.05) - Math.sin(r.heading) * off, 0.4, 0.05, -r.heading + Math.PI / 2, CELL.streak, 1, 1, 1, 0.7);
        }
      }
      // smoulder embers
      if (e.smoulderT > 0 && R() < dt * 12) fx.spawn({ x: x + (R() - 0.5) * 0.15, y: 0.15, z: z + (R() - 0.5) * 0.15, vy: 0.5, g: 0, drag: 0.5, life: 0.4, s0: 0.05, s1: 0.01, r: 2.5, gg: 1.0, b: 0.3, a0: 1, a1: 0, cell: CELL.spark, add: true });
      // boss telegraph: red snort puffs and dust kicks; charge: dust trail
      if (e.boss) {
        const fwdX = Math.sin(r.heading), fwdZ = Math.cos(r.heading);
        if (e.action === 'telegraph' && R() < dt * 14) {
          fx.spawn({ x: x + fwdX * 0.8 * base, y: 0.4 * base, z: z + fwdZ * 0.8 * base, vx: fwdX * 0.8 + (R() - 0.5) * 0.3, vy: 0.2, vz: fwdZ * 0.8 + (R() - 0.5) * 0.3, drag: 2, life: 0.5, s0: 0.12, s1: 0.35, r: 0.95, gg: 0.45, b: 0.4, a0: 0.7, a1: 0, cell: CELL.puff });
          fx.spawn({ x: x + fwdX * 0.3 * base, y: 0.05, z: z + fwdZ * 0.3 * base, vx: -fwdX * 0.6 + (R() - 0.5) * 0.5, vy: 0.5, vz: -fwdZ * 0.6 + (R() - 0.5) * 0.5, g: -3, drag: 2, life: 0.5, s0: 0.1, s1: 0.3, r: 0.8, gg: 0.68, b: 0.5, a0: 0.7, a1: 0, cell: CELL.dust });
        }
        if (e.action === 'charge' && R() < dt * 30) fx.spawn({ x: x - fwdX * 0.5 * base + (R() - 0.5) * 0.4, y: 0.06, z: z - fwdZ * 0.5 * base + (R() - 0.5) * 0.4, vy: 0.3, drag: 2, life: 0.7, s0: 0.2, s1: 0.5, r: 0.82, gg: 0.7, b: 0.55, a0: 0.6, a1: 0, cell: CELL.dust });
      }
      // drum ghost hint: a soft gold ring pulses under every animal
      if (drumReady) {
        const k = 0.5 + 0.5 * Math.sin(time * TAU * 1.2);
        fx.decals.add(x, 0.02, z, BLOB_R[r.type] * 1.6 * base, 1.0, 0.72, 0.18, 0.45 + 0.35 * k, 0.78, 0.12, 0, 0.1);
      }
    }
    for (const type in animalMeshes) for (const p of animalMeshes[type]) {
      p.im.count = p.n; p.im.visible = p.n > 0;
      if (p.n) { p.im.instanceMatrix.needsUpdate = true; p.im.instanceColor.needsUpdate = true; }
    }
  }

  // ---------------------------------------------------------------- per-frame scenery animation
  function animateScenery(state, dt) {
    // gate: open while a wave is spawning, close 1 s after its last spawn
    if (state) {
      let open = false;
      for (const w of state.waves) {
        if (!w.launched || w.cleared) continue;
        if (w.spawned < w.total) open = true;
        else if (w.lastSpawnTick >= 0 && state.tick - w.lastSpawnTick < 60) open = true;
      }
      gateTarget = open ? 1 : 0;
    }
    const gk = gateTarget > gateOpen ? dt / 0.4 : dt / 0.5;
    gateOpen = gateTarget > gateOpen ? Math.min(gateTarget, gateOpen + gk) : Math.max(gateTarget, gateOpen - gk);
    const ga = easeIO(gateOpen) * 70 * Math.PI / 180;
    S.gate.left.rotation.y = -ga;
    S.gate.right.rotation.y = ga;
    // crocks and lids
    if (state) {
      if (state.crocksMax !== crocksMax) layoutCrocks(state.crocksMax);
      const lost = state.crocksMax - Math.max(0, state.crocks);
      crockState.forEach((c, i) => {
        if (i >= crocksMax) return;
        const shouldOn = i >= lost;
        if (c.on && !shouldOn) { c.on = false; c.pop = lidSilent ? 9 : 0; c.rest = restPose(i); }
        if (!c.on && shouldOn) { c.on = true; c.pop = -1; }
      });
    }
    let n = 0;
    crockState.forEach((c, i) => {
      if (i >= crocksMax) return;
      if (c.on) {
        S.lids.setMatrixAt(n++, M([c.x, 0.25 + c.h + 0.003, c.z], [0, c.yaw, 0]));
      } else {
        c.pop = c.pop < 0 ? 9 : c.pop + dt;
        const k = Math.min(1, c.pop / 0.7);
        const rest = c.rest;
        const px = lerp(c.x, rest.x, k), pz = lerp(c.z, rest.z, k);
        const py = lerp(0.25 + c.h, rest.y, k) + Math.sin(k * Math.PI) * 0.4;
        const spin = k * 1.5 * TAU;
        S.lids.setMatrixAt(n++, M([px, py, pz], [rest.tilt * k, c.yaw + spin, rest.roll * k], 1, 'XZY')); // spin about the lid's own axis, then lean
        if (k >= 1 && !c.landed) { c.landed = true; shadowDirty = true; }
        if (k < 1) c.landed = false;
      }
    });
    S.lids.count = n; S.lids.instanceMatrix.needsUpdate = true;
    // round 2: the drum turns a quarter in portrait so a head faces the camera there too (view only)
    S.drum.group.rotation.y = -0.55 + (cam.portrait ? Math.PI / 2 : 0);
    // drum head glow and stick
    if (state) { drumMeter = state.drum.meter / state.drum.max; drumFull = state.drum.meter >= state.drum.max; }
    const pulse = drumFull ? 0.5 + 0.5 * Math.sin(time * TAU * 1.2) : 0;
    MAT.drumHead.emissiveIntensity = drumMeter * 0.35 + pulse * 0.25;
    if (drumAnim >= 0) {
      drumAnim += dt;
      const k = drumAnim;
      S.drum.stickPivot.rotation.z = k < 0.08 ? lerp(0.25, -0.9, k / 0.08) : lerp(-0.9, 0.25, Math.min(1, (k - 0.08) / 0.5));
      const sq = k < 0.1 ? 0.92 : lerp(0.92, 1, Math.min(1, (k - 0.1) / 0.15));
      S.drum.barrel.scale.set(1, sq, 2 - sq);
      if (k > 0.8) drumAnim = -1;
    } else {
      S.drum.stickPivot.rotation.z = 0.25 + Math.sin(time * 1.3) * 0.03;
      S.drum.barrel.scale.set(1, 1, 1);
    }
    // lanterns: gentle sway, a bigger swing after the drum
    lanternSwing = Math.max(0, lanternSwing - dt * 0.6);
    S.lanterns.groups.forEach((g, i) => {
      g.rotation.z = Math.sin(time * 1.4 + i) * (0.03 + lanternSwing * 0.3);
      g.rotation.x = Math.sin(time * 1.1 + i * 2) * (0.02 + lanternSwing * 0.2);
      const p = S.lanterns.pivots[i];
      const glow = cur.lantern;
      if (glow > 0.01) {
        const gx = p.x + Math.sin(g.rotation.z) * 0.25, gz = p.z - Math.sin(g.rotation.x) * 0.25;
        fx.add.add(gx, p.y - 0.25, gz, 0.7, 0.7, 0, CELL.glow, 1.0 * glow, 0.62 * glow, 0.3 * glow, 0.8);
        fx.decalsAdd.add(gx, 0.02, gz, 0.9, 1.0, 0.6, 0.3, 0.22 * glow, 0, 0.9, 0, 1);
      }
    });
    // wind gust after the drum shivers the canopy
    windBurst = Math.max(0, windBurst - dt);
    U.wind.value = 1 + windBurst * 3;
    // falling persimmon leaves (high tier)
    if (tierName === 'high') {
      for (const L of fallingLeaves) {
        L.t += dt;
        const cyc = L.t % 6;
        if (cyc < dt) { L.x = 4.8 + (R() - 0.5) * 1.2; L.z = -3.0 + (R() - 0.5) * 0.8; L.y = 2.0; L.ph = R() * 6; }
        const y = Math.max(0.02, (L.y || 2) - cyc * 0.45);
        const sway = Math.sin(cyc * 2.5 + (L.ph || 0)) * 0.25;
        fx.norm.add((L.x || 4.8) + sway, y, (L.z || -3) + cyc * 0.12, 0.12, 0.12, cyc * 3 + (L.ph || 0), CELL.leaf, 0.9, 0.48, 0.15, y > 0.03 ? 1 : Math.max(0, 1 - (cyc - 4.4)));
      }
    }
    // mats: empty ones breathe a soft yellow ring
    for (let s = 0; s < 10; s++) {
      if (state && state.towers[s]) continue;
      const m = MAP.mats[s];
      // round 2: the ring sits on the earth just outside the straw rim, where yellow still reads
      const a = 0.3 + 0.25 * (0.5 + 0.5 * Math.sin(time * TAU / 2 + s * 0.4));
      fx.decals.add(m.x, 0.016, m.z, 0.5, 1.0, 0.8, 0.35, a, 0.84, 0.05, 0, 0);
    }
    // guardian contact shadows
    for (let s = 0; s < 10; s++) {
      const v = towers[s];
      if (!v) continue;
      const m = MAP.mats[s];
      fx.blobs.add(m.x, 0.06, m.z, 0.36 * 1.25, 0.08, 0.05, 0.03, 0.7 * v.holder.scale.x);
    }
    // cursor ring from the bot intent
    cursorMesh.visible = cursor.spot >= 0;
    if (cursor.spot >= 0) {
      const m = MAP.mats[cursor.spot];
      const bob = Math.sin(time * 6) * 0.02;
      cursorMesh.position.set(m.x, 0.09 + bob, m.z);
      cursorMesh.rotation.y = time * 0.8;
      fx.decalsAdd.add(m.x, 0.03, m.z, 0.62, 1.0, 0.7, 0.25, 0.3 + 0.1 * Math.sin(time * 6), 0.55, 0.4, 0, 0);
    }
    // flight line (review round 2): during the countdown before a crow wave, 12 pale feather cards float
    // along the central crow arc at the crows' height, each yawed along the arc and with a small dot shadow.
    // The line breaks where it crosses a guardian's mat. Gone once the wave launches.
    if (state) {
      const crowWave = (n) => n >= 1 && n <= 16 && WAVES[n - 1].some((g) => g[0] === 'crow');
      const want = state.countdown > 0 && crowWave(state.wave + 1) ? 1 : 0;
      flight = lerp(flight, want, 1 - Math.exp(-dt / 0.3));
      if (flight > 0.01) {
        const N = 12, march = (time * 0.12) % 1;
        const vm = camera.matrixWorldInverse.elements;
        for (let k = 0; k < N; k++) {
          const t = (k + 0.5 + march) / (N + 0.5);
          const u = 1 - t;
          const bx = u * u * -2 + t * t * 4.9, bz = u * u * -3.8 + t * t * 1.9;
          let gap = false;
          for (let i = 0; i < MAP.mats.length && !gap; i++) {
            if (!state.towers[i]) continue;
            const m = MAP.mats[i];
            if (Math.hypot(bx - m.x, bz - m.z) < MAP.matRadius + 0.12) gap = true;
          }
          if (gap) continue;
          const fade = flight * Math.min(1, t * 5) * Math.min(1, (1 - t) * 6);
          // arc tangent in world xz, turned into a view-space angle for the billboard
          const tx = 2 * u * 2 + 2 * t * 4.9, tz = 2 * u * 3.8 + 2 * t * 1.9;
          const vx = vm[0] * tx + vm[8] * tz, vy = vm[1] * tx + vm[9] * tz;
          const rot = Math.atan2(-vx, vy) + Math.sin(time * 1.7 + k * 1.3) * 0.12;
          const y = 1.2 + Math.sin(time * 2 + k) * 0.04;
          fx.norm.add(bx, y, bz, 0.12, 0.24, rot, CELL.feather, 0.27, 0.26, 0.26, 0.65 * fade);
          fx.blobs.add(bx, 0.013, bz, 0.06, 0.06, 0.05, 0.08, 0.5 * fade);
        }
      }
    }
  }
  let flight = 0;
  const cursor = { spot: -1 };
  const cursorMesh = (() => {
    const g = new THREE.TorusGeometry(0.46, 0.028, 10, 64);
    g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffcb58, emissive: 0xffb020, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1 }));
    m.visible = false;
    scene.add(m);
    return m;
  })();
  function restPose(i) {
    // Review round 2: popped lids land top-up in neat piles of up to 4 on the ground in front of the platform,
    // front-left pile first, so the glazed dome faces the camera. Lids on edge showed their dark undersides.
    const pile = Math.floor(i / 4), level = i % 4;
    const jx = (R() - 0.5) * 0.04, jz = (R() - 0.5) * 0.04;
    return { x: 4.5 + pile * 0.4 + jx, y: 0.008 + level * 0.034, z: 3.56 + jz, tilt: 0.1 + R() * 0.1, roll: (R() - 0.5) * 0.12 };
  }

  // ---------------------------------------------------------------- projectiles (pebbles)
  // screen-space angle of a world direction, for billboards that lie along a motion (streaks, feathers)
  function viewAngle(x, y, z) {
    const e = camera.matrixWorldInverse.elements;
    return Math.atan2(e[1] * x + e[5] * y + e[9] * z, e[0] * x + e[4] * y + e[8] * z);
  }
  function drawProjectiles(state, alpha) {
    for (const p of state.projectiles) {
      const x = lerp(p.px, p.x, alpha), y = lerp(p.py, p.y, alpha), z = lerp(p.pz, p.z, alpha);
      // round 2: a 0.06 pebble with a 0.25 streak laid along its flight in screen space
      fx.pebbles.add(x, y, z, p.t, p.t * 0.7, 0, 1.7);
      const dx = p.x - p.px, dy = p.y - p.py, dz = p.z - p.pz, l = Math.hypot(dx, dy, dz) || 1;
      const ux = dx / l, uy = dy / l, uz = dz / l;
      fx.norm.add(x - ux * 0.12, y - uy * 0.12, z - uz * 0.12, 0.25, 0.05, viewAngle(ux, uy, uz), CELL.streak, 1, 0.97, 0.9, 0.75);
    }
  }

  // ---------------------------------------------------------------- events
  function onEvents(events, silent = false) {
    if (!events || !events.length) return;
    // a fast-forward drains thousands of events; only the last few frames' worth are drawn
    const heavy = events.length > 120;
    for (const ev of events) {
      if (silent) continue;
      switch (ev.type) {
        case 'hit': {
          const r = recs.get(ev.id);
          if (r) { r.flash = 0.07; r.squash = 1; if (ev.armoured) r.bristle = 1; }
          if (!heavy) {
            const grey = ev.armoured;
            // bigger sparks with a short white core flash and a little dust kick (review round 1)
            fx.sparks(ev.x, (ev.y || 0) + 0.2, ev.z, grey ? 0xb8bcc0 : 0xffb347, grey ? 7 : 6, { k: grey ? 1.6 : 2.2, size: 0.16 });
            fx.spawn({ x: ev.x, y: (ev.y || 0) + 0.22, z: ev.z, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: 0.07, s0: 0.42, s1: 0.3, r: 1.6, gg: 1.5, b: 1.3, a0: 1, a1: 0.4, cell: CELL.glow, add: true });
            if (!(ev.y > 0.5)) fx.spawn({ x: ev.x, y: 0.06, z: ev.z, vx: (R() - 0.5) * 0.4, vy: 0.2, vz: (R() - 0.5) * 0.4, drag: 2, life: 0.45, s0: 0.12, s1: 0.32, r: 0.86, gg: 0.76, b: 0.6, a0: 0.45, a1: 0, cell: CELL.dust, floor: 0.04 });
            if (ev.source === 'sling') {
              fx.puff(ev.x, (ev.y || 0) + 0.15, ev.z, { n: 3, size: 0.08, speed: 0.4, color: 0xf0e6d0 });
              // round 2: a star-shaped spark of 0.25 world size, so a hit reads at the play camera
              fx.spawn({ x: ev.x, y: (ev.y || 0) + 0.24, z: ev.z, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: 0.14, s0: 0.25, s1: 0.32, r: grey ? 1.4 : 2.0, gg: grey ? 1.45 : 1.5, b: grey ? 1.5 : 0.8, a0: 1, a1: 0, cell: CELL.star, add: true, vr: 0 });
            }
          }
          break;
        }
        case 'emberTick': {
          const v = towers.find((t) => t && t.id === ev.towerId);
          if (v) v.flare = 1;
          for (const id of ev.ids) { const r = recs.get(id); if (r) { r.flash = 0.05; r.squash = 0.6; } }
          for (const id of ev.armouredIds || []) {
            const r = recs.get(id);
            if (r && (!r.sparkT || time - r.sparkT > 0.4)) { r.sparkT = time; r.bristle = 1; if (!heavy) fx.sparks(r.x, 0.25, r.z, 0xb8bcc0, 5, { k: 1.5 }); }
          }
          break;
        }
        case 'fire': {
          const v = towers[ev.spot];
          if (v) v.recoil = 1;
          break;
        }
        case 'fizzle': if (!heavy) fx.puff(ev.x, 0.05, ev.z, { n: 4, size: 0.1, speed: 0.4 }); break;
        case 'strike': {
          const v = towers[ev.spot];
          if (v) { v.wobT = 0; v.strikeT = 0; }
          const m = MAP.mats[ev.spot];
          // a double ring with a darker leading edge, a slower ground ripple behind it, and a flash on the disc
          fx.ring(m.x, m.z, 0.25, ev.radius, 0.26, 0x5a3c10, 0.6, false, 0.1);
          fx.ring(m.x, m.z, 0.2, ev.radius * 0.94, 0.3, 0xf0c060, 1.0, false, 0.26, 0.03, 0.4);
          // round 2: a short skirt of ground dust thrown out under the brass ring
          if (!heavy) for (let k = 0; k < 14; k++) {
            const a = (k / 14) * TAU + R() * 0.3;
            fx.spawn({ x: m.x + Math.cos(a) * 0.45, y: 0.06, z: m.z + Math.sin(a) * 0.45, vx: Math.cos(a) * ev.radius * 1.6, vy: 0.25, vz: Math.sin(a) * ev.radius * 1.6, drag: 3.2, life: 0.6, s0: 0.16, s1: 0.42, r: 0.84, gg: 0.74, b: 0.58, a0: 0.6, a1: 0, cell: CELL.dust, floor: 0.04 });
          }
          fx.ring(m.x, m.z, 0.2, ev.radius, 0.3, 0xa06a10, 0.35, true, 0.08);
          fx.ring(m.x, m.z, 0.15, ev.radius * 0.8, 0.55, 0xd8c8a8, 0.3, false, 0.3);
          fx.spawn({ x: m.x, y: 0.5, z: m.z + 0.05, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: 0.16, s0: 0.9, s1: 0.5, r: 1.6, gg: 1.25, b: 0.6, a0: 0.9, a1: 0, cell: CELL.glow, add: true });
          if (!heavy) fx.sparks(m.x, 0.55, m.z + 0.1, 0xffd27a, 8, { speed: 1.2 });
          break;
        }
        case 'stagger': {
          const m = MAP.mats[towers.findIndex((t) => t && t.id === ev.towerId)] || null;
          if (m) for (let k = 0; k < 12; k++) {
            const a = (k / 12) * TAU;
            fx.spawn({ x: m.x, y: 0.45, z: m.z, vx: Math.cos(a) * 2.2, vy: 0.2, vz: Math.sin(a) * 2.2, drag: 2.2, life: 1.0, s0: 0.3, s1: 0.8, r: 0.95, gg: 0.82, b: 0.72, a0: 0.55, a1: 0, cell: CELL.smoke, floor: 0.15 });
          }
          for (const id of ev.ids) { const r = recs.get(id); if (r) r.squash = 1; }
          break;
        }
        case 'foxCough': { const r = recs.get(ev.id); if (r) fx.puff(r.x, 0.3, r.z, { n: 4, size: 0.12, color: 0xa0a0a0, speed: 0.3, alpha: 0.6, cell: CELL.puff }); break; }
        case 'bossCancel': { const r = recs.get(ev.id); if (r) { r.cancel = 0.5; fx.puff(r.x, 0.1, r.z, { n: 12, size: 0.3, speed: 1.4, up: 0.3 }); } break; }
        case 'bossRoar': {
          const r = recs.get(ev.id);
          if (r) { fx.ring(r.x, r.z, 0.3, 2.2, 0.6, 0x9a948c, 0.75, false, 0.35); for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU; fx.spawn({ x: r.x + Math.cos(a) * 0.5, y: 0.08, z: r.z + Math.sin(a) * 0.5, vx: Math.cos(a) * 3, vy: 0.3, vz: Math.sin(a) * 3, drag: 2, life: 0.8, s0: 0.25, s1: 0.6, r: 0.7, gg: 0.68, b: 0.64, a0: 0.6, a1: 0, cell: CELL.dust }); } }
          addShake(0.06);
          break;
        }
        case 'chased': {
          const r = recs.get(ev.id);
          if (r) { r.mode = 'chased'; r.t = 0; r.x = ev.x; r.z = ev.z; r.y = ev.y; }
          if (!heavy) {
            fx.puff(ev.x, 0.08, ev.z, { n: 8, size: 0.14, speed: 0.9 });
            fx.coin(ev.x, (ev.y || 0) + 0.3, ev.z);
          }
          break;
        }
        case 'leak': {
          const r = recs.get(ev.id);
          if (r) { r.mode = 'leak'; r.t = 0; }
          if (ev.lost >= 3) addShake(0.05);
          break;
        }
        case 'build': case 'upgrade': case 'sell': shadowDirty = true; break;
        case 'spawn': {
          // a small dust puff at the gate for every ground animal that comes in
          if (!ev.flying) fx.spawn({ x: -5.35, y: 0.08, z: -2.0 + (R() - 0.5) * 0.4, vx: 0.6 + R() * 0.5, vy: 0.25, vz: (R() - 0.5) * 0.5, drag: 2.5, life: 0.6, s0: 0.12, s1: 0.35, r: 0.86, gg: 0.76, b: 0.6, a0: 0.5, a1: 0, cell: CELL.dust });
          break;
        }
        case 'waveStart': {
          for (let k = 0; k < 12; k++) fx.spawn({ x: -5.4, y: 0.1, z: -2.0 + (R() - 0.5) * 0.8, vx: 0.8 + R() * 1.2, vy: 0.3, vz: (R() - 0.5) * 0.8, drag: 2.5, life: 0.8, s0: 0.15, s1: 0.45, r: 0.86, gg: 0.76, b: 0.6, a0: 0.6, a1: 0, cell: CELL.dust });
          break;
        }
        case 'drum': {
          drumAnim = 0; lanternSwing = 1; windBurst = 1.2;
          // round 2: two layers that reach the far corner of the slab (about 11.6 from the drum) in 0.45 s and
          // hold their alpha to 70% of the way: a normal-blend brown dust band 0.3 wide just behind an additive
          // cream core. Dust kicks up along the front as it passes (drumWave in the frame loop), animals flash white.
          fx.ring(5.05, 0.15, 0.3, 11.4, 0.45, 0x8a6a44, 0.75, false, 0.3, 0.025, 0.7, true);
          fx.ring(5.05, 0.15, 0.45, 11.7, 0.45, 0xfff0d0, 0.8, true, 0.12, 0.03, 0.7, true);
          drumWave = 0;
          for (const id of ev.ids || []) { const r = recs.get(id); if (r) { r.flash = 0.08; r.squash = 1; } }
          if (!reduced) exposurePulse = 1;
          addShake(0.06);
          break;
        }
        case 'win': {
          glintT = 0;
          for (let k = 0; k < 40; k++) { const gold = k % 3 !== 0; fx.spawn({ x: -4 + R() * 9, y: 3 + R() * 1.5, z: -3 + R() * 6, vx: (R() - 0.5) * 0.4, vy: -0.6, vz: (R() - 0.5) * 0.4, g: 0, drag: 0.2, life: 4 + R() * 2, s0: 0.16, s1: 0.14, r: gold ? 0.95 : 0.94, gg: gold ? 0.66 : 0.42, b: gold ? 0.16 : 0.1, a0: 1, a1: 0.7, cell: CELL.leaf, add: false, vr: (R() - 0.5) * 6 }); }
          break;
        }
        case 'lose': loseT = 0; break;
        case 'waveClear': glintT = 0; break;
        default: break;
      }
    }
  }
  let loseT = -1;
  let glintT = -1;
  // lids glint left to right on screen (a specular sweep)
  function drawGlint(dt) {
    if (glintT < 0) return;
    glintT += dt;
    const order = crockState.map((c, i) => ({ c, i, sx: api.project(c.x, 0.25 + c.h, c.z).x })).filter((o) => o.i < crocksMax && o.c.on).sort((a, b) => a.sx - b.sx);
    order.forEach((o, k) => {
      const t = glintT - k * 0.06;
      if (t < 0 || t > 0.35) return;
      const a = Math.sin((t / 0.35) * Math.PI);
      const c = o.c;
      fx.add.add(c.x + 0.05, 0.25 + c.h + 0.11, c.z + 0.05, 0.32 * a, 0.32 * a, t * 4, CELL.spark, 2.2, 2.0, 1.6, a);
    });
    if (glintT > order.length * 0.06 + 0.4) glintT = -1;
  }

  // ---------------------------------------------------------------- frame
  let lastNow = 0;
  const frameTimes = [];
  function sync(state, alpha = 1, silent = false) {
    lastState = state;
    if (!state) return;
    if (keyForced == null) setKeyTarget(keyFor(state), firstSync);
    else setKeyTarget(keyForced, firstSync);
    syncTowers(state, silent || firstSync);
    syncEnemies(state, alpha, silent);
    lastAlpha = alpha;
    firstSync = false;
  }
  let lastAlpha = 1;

  function render(dtIn) {
    const now = performance.now();
    const dt = dtIn != null ? dtIn : Math.min(0.1, lastNow ? (now - lastNow) / 1000 : 1 / 60);
    if (lastNow) { frameTimes.push(now - lastNow); if (frameTimes.length > 240) frameTimes.shift(); }
    lastNow = now;
    time += dt; frameNo++;
    U.time.value = time;
    const state = lastState;
    if (loseT >= 0) { loseT += dt; dimLose = Math.min(1, loseT / 1.0); } else dimLose = 0;
    if (state && state.phase === 'play' && loseT >= 0) { loseT = -1; }
    updateLights(dt);
    updateCamera(dt);
    fx.begin();
    if (state) {
      animateTowers(state, dt);
      drawEnemies(state, dt);
      drawProjectiles(state, lastAlpha);
    }
    animateScenery(state, dt);
    drawGlint(dt);
    // HUD overlay hook (range rings, hover glow): immediate-mode decals added every frame
    if (api.overlay) api.overlay(fx, time, dt);
    // drum wave: kick dust up along the front as it crosses the yard (round 2)
    if (drumWave >= 0) {
      drumWave += dt;
      const k = Math.min(1, drumWave / 0.45), rad = 0.45 + (11.4 - 0.45) * k;
      const per = tier.particles >= 400 ? 3 : 2;
      for (let i = 0; i < per; i++) {
        for (let tries = 0; tries < 6; tries++) {
          const a = R() * TAU, x = 5.05 + Math.cos(a) * rad, z = 0.15 + Math.sin(a) * rad;
          if (Math.abs(x) > 5.5 || Math.abs(z) > 3.6) continue;
          fx.spawn({ x, y: 0.06, z, vx: Math.cos(a) * 1.4, vy: 0.5 + R() * 0.3, vz: Math.sin(a) * 1.4, drag: 2.5, life: 0.65, s0: 0.22, s1: 0.6, r: 0.82, gg: 0.71, b: 0.55, a0: 0.7, a1: 0, cell: CELL.dust, floor: 0.04 });
          break;
        }
      }
      if (k >= 1) drumWave = -1;
    }
    fx.update(dt, camera);
    fx.flush();
    fx.end();
    if (state) lidSilent = false;
    if (shadowDirty || (tierName === 'high' && frameNo % 8 === 0)) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    const shadowFrame = renderer.shadowMap.needsUpdate && renderer.shadowMap.enabled;
    renderer.info.reset();
    renderer.render(scene, camera);
    const info = renderer.info.render;
    if (shadowFrame) lastShadowInfo = { calls: info.calls, triangles: info.triangles };
    else lastInfo = { calls: info.calls, triangles: info.triangles };
  }
  let lastInfo = { calls: 0, triangles: 0 }, lastShadowInfo = { calls: 0, triangles: 0 };

  window.addEventListener('resize', resize);
  setQuality(tierName);
  resize();
  setKeyTarget(0, true);

  const api = {
    renderer, scene, camera, fx,
    sync, render, onEvents, resize,
    setQuality, quality: () => tierName,
    setTitle(b) { cam.title = !!b; },
    setCursor(spot) { cursor.spot = spot == null ? -1 : spot; },
    forceKey(k) { keyForced = k; if (k != null) setKeyTarget(k, true); },
    // reset view bookkeeping (new run): towers, animals, lids rebuild silently on the next sync
    reset() {
      for (let s = 0; s < 10; s++) if (towers[s]) { removeTowerVis(towers[s]); towers[s] = null; }
      recs.clear(); fx.clear(); firstSync = true; lidSilent = true; crocksMax = -1; keyIndex = -1; loseT = -1;
    },
    project(x, y, z) { _v.set(x, y, z).project(camera); return { x: (_v.x * 0.5 + 0.5) * W, y: (-_v.y * 0.5 + 0.5) * H }; },
    stats() {
      const sorted = frameTimes.slice().sort((a, b) => a - b);
      const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
      return { calls: lastInfo.calls, triangles: lastInfo.triangles, shadowFrameCalls: lastShadowInfo.calls, shadowFrameTriangles: lastShadowInfo.triangles, frameMedianMs: +med.toFixed(2), frameAvgMs: +avg.toFixed(2), p95Ms: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(2), tier: tierName, particles: fx.count(), programs: renderer.info.programs.length, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    },
    resetFrameTimes() { frameTimes.length = 0; },
    // debug camera: focus on a point. yaw 0 looks from +z; pitch in degrees.
    cam: {
      focus(x, z, dist = 3, pitchDeg = 35, yawDeg = 0, y = 0.4) { cam.debug = { x, y, z, dist, pitch: pitchDeg * Math.PI / 180, yaw: yawDeg * Math.PI / 180 }; return cam.debug; },
      reset() { cam.debug = null; return true; },
      sway(b) { cam.sway = !!b; },
      get() { return { dist: cam.dist, yaw: cam.yaw, portrait: cam.portrait, offY: cam.offY, debug: cam.debug }; },
    },
  };
  return api;
}
