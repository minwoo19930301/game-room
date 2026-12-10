// 장독대 수비대 effects: pooled billboard particles, ground decals (rings, discs, blob shadows),
// ember ribbons, HP pills, 3D stun stars and coins. Immediate mode: layers are refilled every frame.
import * as THREE from 'three';
import { coinGeometry, starGeometry, materials, textures, rng } from './models.js?v=1';

// ------------------------------------------------------------------ atlas (4 x 4 cells of 128 px)
export const CELL = { puff: 0, smoke: 1, spark: 2, dot: 3, drop: 4, streak: 5, feather: 6, leaf: 7, glow: 8, ring: 9, dust: 10, star: 11, chunk: 12, flame: 13 };
function atlas() {
  const S = 512, C = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const R = rng(3);
  const cell = (i, fn) => { x.save(); x.translate((i % 4) * C, Math.floor(i / 4) * C); fn(); x.restore(); };
  const radial = (cx, cy, r, stops) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); stops.forEach(([o, s]) => g.addColorStop(o, s)); return g; };
  cell(CELL.puff, () => { x.fillStyle = radial(64, 64, 62, [[0, 'rgba(255,255,255,1)'], [0.45, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C); });
  cell(CELL.smoke, () => {
    for (let k = 0; k < 9; k++) {
      const px = 36 + R() * 56, py = 36 + R() * 56, r = 18 + R() * 22;
      x.fillStyle = radial(px, py, r, [[0, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C);
    }
  });
  cell(CELL.spark, () => {
    x.fillStyle = radial(64, 64, 30, [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C);
    x.fillStyle = '#fff';
    for (const [w, h] of [[58, 5], [5, 58]]) { x.beginPath(); x.ellipse(64, 64, w, h, 0, 0, Math.PI * 2); x.fill(); }
  });
  cell(CELL.dot, () => { x.fillStyle = radial(64, 64, 40, [[0, 'rgba(255,255,255,1)'], [0.7, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C); });
  cell(CELL.drop, () => {
    x.fillStyle = '#ffffff'; x.strokeStyle = 'rgba(60,70,80,0.9)'; x.lineWidth = 6;
    x.beginPath(); x.moveTo(64, 14); x.bezierCurveTo(90, 60, 96, 76, 64, 108); x.bezierCurveTo(32, 76, 38, 60, 64, 14); x.fill(); x.stroke();
  });
  cell(CELL.streak, () => { const g = x.createLinearGradient(0, 0, C, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.8, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(64, 64, 62, 7, 0, 0, Math.PI * 2); x.fill(); });
  cell(CELL.feather, () => {
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(64, 10); x.quadraticCurveTo(98, 60, 64, 118); x.quadraticCurveTo(30, 60, 64, 10); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 3; x.beginPath(); x.moveTo(64, 14); x.lineTo(64, 120); x.stroke();
    for (let k = 0; k < 8; k++) { x.beginPath(); x.moveTo(64, 30 + k * 10); x.lineTo(64 + (k % 2 ? 20 : -20), 22 + k * 10); x.stroke(); }
  });
  cell(CELL.leaf, () => {
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(64, 8); x.bezierCurveTo(112, 40, 100, 100, 64, 120); x.bezierCurveTo(28, 100, 16, 40, 64, 8); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.3)'; x.lineWidth = 3; x.beginPath(); x.moveTo(64, 12); x.lineTo(64, 118); x.stroke();
  });
  cell(CELL.glow, () => { x.fillStyle = radial(64, 64, 64, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.16)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C); });
  cell(CELL.ring, () => { x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.stroke(); });
  cell(CELL.dust, () => {
    for (let k = 0; k < 14; k++) {
      const px = 30 + R() * 68, py = 40 + R() * 56, r = 10 + R() * 20;
      x.fillStyle = radial(px, py, r, [[0, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, C, C);
    }
  });
  cell(CELL.star, () => {
    x.fillStyle = '#fff'; x.beginPath();
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, r = k % 2 ? 22 : 54; x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
    x.fill();
  });
  // a soft teardrop flame: white core fading to the edge, tip at the top (tinted per instance)
  cell(CELL.flame, () => {
    x.save(); x.beginPath(); x.moveTo(64, 6); x.bezierCurveTo(84, 44, 104, 72, 96, 96); x.bezierCurveTo(90, 118, 38, 118, 32, 96); x.bezierCurveTo(24, 72, 44, 44, 64, 6); x.clip();
    const g = x.createRadialGradient(64, 92, 2, 64, 80, 60);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, C, C); x.restore();
  });
  cell(CELL.chunk, () => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(40, 30); x.lineTo(96, 40); x.lineTo(90, 96); x.lineTo(34, 88); x.fill(); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const FOG_V = '#include <fog_pars_vertex>';
const FOG_F = '#include <fog_pars_fragment>';

function instGeo(base, attrs, max) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('uv', base.attributes.uv);
  const out = {};
  for (const [name, size] of attrs) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
    out[name] = a;
  }
  g.instanceCount = 0;
  return { g, a: out };
}

// Billboard layer: camera-facing quads from the atlas.
function billboardLayer(max, additive, tex) {
  const { g, a } = instGeo(new THREE.PlaneGeometry(1, 1), [['iA', 4], ['iB', 4], ['iC', 4]], max);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]),
    vertexShader: `attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; varying vec2 vUv; varying vec4 vCol;
      #include <common>
      ${FOG_V}
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(iA.xyz, 1.0);
        float c = cos(iA.w), s = sin(iA.w);
        vec2 p = position.xy * iB.xy;
        mvPosition.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y);
        gl_Position = projectionMatrix * mvPosition;
        vec2 cxy = vec2(mod(iB.z, 4.0), floor(iB.z / 4.0 + 0.001));
        vUv = vec2((cxy.x + uv.x) / 4.0, 1.0 - (cxy.y + 1.0 - uv.y) / 4.0);
        vCol = iC;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vCol;
      #include <common>
      ${FOG_F}
      void main(){
        vec4 t = texture2D(map, vUv);
        vec4 c = vec4(vCol.rgb * t.rgb, vCol.a * t.a);
        if (c.a < 0.004) discard;
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  mat.uniforms.map.value = tex;
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = additive ? 12 : 10;
  let n = 0;
  return {
    mesh, max,
    begin() { n = 0; },
    // x,y,z, sx, sy, rot, cell, r,g,b,a
    add(x, y, z, sx, sy, rot, cell, r, gg, b, al) {
      if (n >= max) return;
      a.iA.setXYZW(n, x, y, z, rot); a.iB.setXYZW(n, sx, sy, cell, 0); a.iC.setXYZW(n, r, gg, b, al);
      n++;
    },
    end() {
      g.instanceCount = n;
      for (const k in a) { a[k].needsUpdate = true; a[k].clearUpdateRanges?.(); a[k].addUpdateRange?.(0, n * a[k].itemSize); }
    },
    count: () => n,
  };
}

// Ground decals: rings, discs and dashed range circles, plus blob shadows (multiply-like dark).
function decalLayer(max, mode, tex) {
  const base = new THREE.PlaneGeometry(2, 2);
  base.rotateX(-Math.PI / 2);
  const { g, a } = instGeo(base, [['iA', 4], ['iB', 4], ['iC', 4]], max);
  const blob = mode === 'blob';
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: tex || null } }]),
    vertexShader: `attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; varying vec2 vUv; varying vec4 vCol; varying vec4 vShape; varying vec2 vW;
      #include <common>
      ${FOG_V}
      void main(){
        vec3 p = vec3(position.x * iA.w + iA.x, iA.y, position.z * iA.w + iA.z);
        vW = p.xz;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vUv = uv; vCol = iB; vShape = iC;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying vec4 vShape; varying vec2 vW;
      #include <common>
      ${FOG_F}
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float d = length(p);
        ${blob ? `
        float al = texture2D(map, vUv).a * vCol.a;
        gl_FragColor = vec4(vCol.rgb, al);` : `
        float inner = vShape.x, soft = max(0.004, vShape.y);
        float ring = smoothstep(inner - soft, inner, d) * (1.0 - smoothstep(1.0 - soft, 1.0, d));
        if (vShape.z > 0.5) { float ang = atan(p.y, p.x); ring *= step(0.45, fract(ang / 6.2831853 * vShape.z)); }
        float fill = (1.0 - smoothstep(1.0 - soft, 1.0, d)) * vShape.w;
        // every ground decal stays on the slab: big rings (the drum wave) fade out at its edge instead of drawing over the sky
        float edge = min(5.8 - abs(vW.x), 3.9 - abs(vW.y));
        float al = max(ring, fill) * vCol.a * smoothstep(0.0, 0.3, edge);
        if (al < 0.003) discard;
        gl_FragColor = vec4(vCol.rgb, al);`}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
    blending: mode === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = blob ? 2 : mode === 'add' ? 11 : 3;
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    // x, y, z, radius, r,g,b,a, inner (0..1), soft, dashes, fill
    add(x, y, z, rad, r, gg, b, al, inner = 0.85, soft = 0.05, dash = 0, fill = 0) {
      if (n >= max) return;
      a.iA.setXYZW(n, x, y, z, rad); a.iB.setXYZW(n, r, gg, b, al); a.iC.setXYZW(n, inner, soft, dash, fill);
      n++;
    },
    end() { g.instanceCount = n; for (const k in a) a[k].needsUpdate = true; },
  };
}

// Ribbons: additive vertical strips for the ember cans.
function ribbonLayer(maxVerts) {
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colA = new THREE.BufferAttribute(new Float32Array(maxVerts * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('color', colA);
  g.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: `attribute vec4 color; varying vec4 vCol;
      #include <common>
      ${FOG_V}
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; vCol = color;
      #include <fog_vertex>
      }`,
    fragmentShader: `varying vec4 vCol;
      #include <common>
      ${FOG_F}
      void main(){ gl_FragColor = vCol;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  let n = 0;
  const put = (x, y, z, r, gg, b, a) => {
    if (n >= maxVerts) return;
    pos.setXYZ(n, x, y, z); colA.setXYZW(n, r, gg, b, a); n++;
  };
  return {
    mesh,
    begin() { n = 0; },
    // pts: [{x,y,z}] oldest first; width w, colour rgb, alpha at head
    strip(pts, w, r, gg, b, a) {
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const t0 = i / (pts.length - 1), t1 = (i + 1) / (pts.length - 1);
        const a0 = a * t0 * t0, a1 = a * t1 * t1, w0 = w * (0.3 + 0.7 * t0), w1 = w * (0.3 + 0.7 * t1);
        put(p.x, p.y - w0, p.z, r, gg, b, a0); put(p.x, p.y + w0, p.z, r, gg, b, a0); put(q.x, q.y - w1, q.z, r, gg, b, a1);
        put(q.x, q.y - w1, q.z, r, gg, b, a1); put(p.x, p.y + w0, p.z, r, gg, b, a0); put(q.x, q.y + w1, q.z, r, gg, b, a1);
      }
    },
    end() { g.setDrawRange(0, n); pos.needsUpdate = true; colA.needsUpdate = true; },
  };
}

// HP pills: cream capsule with a coloured fill.
function pillLayer(max) {
  const { g, a } = instGeo(new THREE.PlaneGeometry(1, 1), [['iA', 4], ['iB', 4]], max);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: `attribute vec4 iA; attribute vec4 iB; varying vec2 vUv; varying vec4 vB; varying float vFill;
      #include <common>
      ${FOG_V}
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(iA.xyz, 1.0);
        mvPosition.xy += position.xy * vec2(iB.y, iB.y * 0.24);
        gl_Position = projectionMatrix * mvPosition;
        vUv = uv; vFill = iA.w; vB = iB;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec2 vUv; varying vec4 vB; varying float vFill;
      #include <common>
      ${FOG_F}
      float sdPill(vec2 p, vec2 h){ vec2 q = abs(p) - h + vec2(h.y); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - h.y; }
      void main(){
        vec2 p = (vUv - 0.5) * vec2(1.0, 0.24);
        float d = sdPill(p, vec2(0.5, 0.12));
        float inner = sdPill(p, vec2(0.44, 0.07));
        float aa = 0.012;
        float outer = 1.0 - smoothstep(-aa, 0.0, d);
        if (outer < 0.01) discard;
        vec3 ink = vec3(0.012, 0.04, 0.045);
        vec3 cream = vec3(1.0, 0.95, 0.81);
        vec3 c = mix(ink, cream, 1.0 - smoothstep(-0.03 - aa, -0.03, d));
        float fx = (vUv.x - 0.06) / 0.88;
        vec3 good = vec3(0.16, 0.52, 0.10), mid = vec3(0.75, 0.35, 0.04), bad = vec3(0.69, 0.09, 0.025);
        vec3 fc = vFill > 0.5 ? mix(mid, good, (vFill - 0.5) * 2.0) : mix(bad, mid, vFill * 2.0);
        float infill = (1.0 - smoothstep(-aa, 0.0, inner)) * step(fx, vFill);
        c = mix(c, fc, infill);
        gl_FragColor = vec4(c, outer * vB.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, depthTest: true, fog: true,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    add(x, y, z, fill, alpha, width = 0.36) { if (n >= max) return; a.iA.setXYZW(n, x, y, z, fill); a.iB.setXYZW(n, alpha, width, 0, 0); n++; },
    end() { g.instanceCount = n; for (const k in a) a[k].needsUpdate = true; },
  };
}

// Instanced 3D props filled per frame (stars, coins, pebbles).
function propLayer(geo, mat, max, shadow = false) {
  const im = new THREE.InstancedMesh(geo, mat, max);
  im.count = 0; im.frustumCulled = false; im.castShadow = shadow;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  let n = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  return {
    mesh: im,
    begin() { n = 0; },
    add(x, y, z, rx, ry, rz, sc) {
      if (n >= max) return;
      e.set(rx, ry, rz); q.setFromEuler(e); p.set(x, y, z); s.set(sc, sc, sc);
      im.setMatrixAt(n++, m.compose(p, q, s));
    },
    end() { im.count = n; im.instanceMatrix.needsUpdate = true; im.visible = n > 0; },
  };
}

// ------------------------------------------------------------------ the fx system
export function createFx(scene) {
  const T = textures();
  const tex = atlas();
  const add = billboardLayer(600, true, tex);
  const norm = billboardLayer(600, false, tex);
  const decals = decalLayer(160, 'norm');
  const decalsAdd = decalLayer(64, 'add');
  const blobs = decalLayer(160, 'blob', T.blob);
  const ribbons = ribbonLayer(3600);
  const pills = pillLayer(120);
  const starMat = new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xffb020, emissiveIntensity: 0.7, roughness: 0.35, metalness: 0.2 });
  const stars = propLayer(starGeometry(), starMat, 200);
  const coinMat = materials().brass;
  const coins = propLayer(coinGeometry(), coinMat, 64);
  const pebbleGeo = new THREE.IcosahedronGeometry(0.035, 1);
  pebbleGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pebbleGeo.attributes.position.count * 3).fill(0.62), 3));
  const pebbles = propLayer(pebbleGeo, materials().stone, 64);
  Object.entries({ blobs, decals, decalsAdd, norm, add, ribbons, pills, stars, coins, pebbles }).forEach(([k, o]) => (o.mesh.name = 'fx.' + k));
  for (const o of [blobs, decals, decalsAdd, norm, add, ribbons, pills]) scene.add(o.mesh);
  for (const o of [stars, coins, pebbles]) scene.add(o.mesh);

  const R = rng(99);
  const parts = [];
  let cap = 400;
  const coinList = [];
  const ringList = [];
  const C = new THREE.Color();

  // persistent particle
  function spawn(o) {
    if (parts.length >= cap) parts.shift();
    parts.push({
      x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, g: o.g || 0, drag: o.drag ?? 1.5,
      life: o.life || 0.6, age: 0, s0: o.s0 ?? 0.2, s1: o.s1 ?? o.s0 ?? 0.2, sy: o.sy || 1, r: o.r ?? 1, gg: o.gg ?? 1, b: o.b ?? 1,
      a0: o.a0 ?? 1, a1: o.a1 ?? 0, cell: o.cell ?? CELL.puff, rot: o.rot ?? R() * 6.28, vr: o.vr ?? (R() - 0.5) * 2, add: !!o.add, floor: o.floor ?? 0.01,
    });
  }
  const hex = (h, k = 1) => { C.set(h); return { r: C.r * k, gg: C.g * k, b: C.b * k }; };

  const api = {
    add, norm, decals, decalsAdd, blobs, ribbons, pills, stars, coins, pebbles, rand: R, hex,
    setCap(n) { cap = n; while (parts.length > cap) parts.shift(); },
    count: () => parts.length,
    clear() { parts.length = 0; coinList.length = 0; ringList.length = 0; },
    spawn,
    puff(x, y, z, o = {}) {
      const n = o.n || 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R() * 0.5, sp = (o.speed ?? 0.6) * (0.6 + R() * 0.6);
        spawn({ x, y, z, vx: Math.cos(a) * sp, vy: (o.up ?? 0.25) * (0.5 + R()), vz: Math.sin(a) * sp, drag: 3, life: (o.life || 0.6) * (0.7 + R() * 0.6),
          s0: (o.size || 0.16) * (0.7 + R() * 0.5), s1: (o.size || 0.16) * 1.9, ...hex(o.color ?? 0xcfb088, o.k ?? 1), a0: o.alpha ?? 0.7, a1: 0, cell: o.cell ?? CELL.dust, add: !!o.add });
      }
    },
    sparks(x, y, z, color, n = 6, o = {}) {
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, sp = (o.speed ?? 1.6) * (0.5 + R());
        spawn({ x, y, z, vx: Math.cos(a) * sp, vy: 0.6 + R() * 1.4, vz: Math.sin(a) * sp, g: -5, drag: 1.2, life: 0.25 + R() * 0.25, s0: o.size ?? 0.09, s1: 0.02, ...hex(color, o.k ?? 2.2), a0: 1, a1: 0, cell: CELL.spark, add: true });
      }
    },
    sparkleSpiral(x, z, y0 = 0.1) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 4, r = 0.36;
        spawn({ x: x + Math.cos(a) * r, y: y0 + i * 0.05, z: z + Math.sin(a) * r, vx: -Math.sin(a) * 0.5, vy: 0.5, vz: Math.cos(a) * 0.5, drag: 1, life: 0.7 + i * 0.02, s0: 0.12, s1: 0.03, ...hex(0xffd24a, 2.4), a0: 1, a1: 0, cell: CELL.spark, add: true });
      }
    },
    // hold: the ring keeps its full alpha until this fraction of its life, then fades (review round 2, drum wave)
    ring(x, z, r0, r1, dur, color, alpha = 0.8, add = true, width = 0.12, y = 0.03, hold = 0, linear = false) {
      ringList.push({ x, z, r0, r1, dur, t: 0, ...hex(color, add ? 1.8 : 1), alpha, add, width, y, hold, linear });
      if (ringList.length > 24) ringList.shift();
    },
    coin(x, y, z) { coinList.push({ x, y, z, t: 0 }); if (coinList.length > 64) coinList.shift(); },
    update(dt, camera) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) { parts.splice(i, 1); continue; }
        const d = Math.exp(-p.drag * dt);
        p.vx *= d; p.vz *= d; p.vy = p.vy * d + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floor) { p.y = p.floor; p.vy = Math.abs(p.vy) * 0.3; }
        p.rot += p.vr * dt;
      }
      for (let i = ringList.length - 1; i >= 0; i--) { ringList[i].t += dt; if (ringList[i].t >= ringList[i].dur) ringList.splice(i, 1); }
      for (let i = coinList.length - 1; i >= 0; i--) { coinList[i].t += dt; if (coinList[i].t > 0.7) coinList.splice(i, 1); }
    },
    // write persistent things into the layers (called after the view has added its own per-frame items)
    flush() {
      for (const p of parts) {
        const t = p.age / p.life;
        const s = p.s0 + (p.s1 - p.s0) * t;
        const a = p.a0 + (p.a1 - p.a0) * t;
        (p.add ? add : norm).add(p.x, p.y, p.z, s, s * p.sy, p.rot, p.cell, p.r, p.gg, p.b, a);
      }
      for (const r of ringList) {
        const t = r.t / r.dur, e = r.linear ? t : 1 - (1 - t) * (1 - t);
        const rad = r.r0 + (r.r1 - r.r0) * e;
        const w = Math.min(0.9, r.width / Math.max(0.05, rad));
        const fade = r.hold ? (t < r.hold ? 1 : 1 - (t - r.hold) / (1 - r.hold)) : 1 - t;
        (r.add ? decalsAdd : decals).add(r.x, r.y, r.z, rad, r.r, r.gg, r.b, r.alpha * fade, 1 - w, w * 0.5, 0, 0);
      }
      for (const c of coinList) {
        const t = c.t / 0.7;
        const y = c.y + Math.min(1, t * 2.5) * 0.35;
        const s = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
        coins.add(c.x, y, c.z, 0, c.t * 14, 0, 1.3 * s);
        add.add(c.x, y, c.z, 0.35 * s, 0.35 * s, c.t * 3, CELL.glow, 1.0, 0.8, 0.35, 0.5 * s);
      }
    },
    begin() { for (const o of [add, norm, decals, decalsAdd, blobs, ribbons, pills, stars, coins, pebbles]) o.begin(); },
    end() { for (const o of [add, norm, decals, decalsAdd, blobs, ribbons, pills, stars, coins, pebbles]) o.end(); },
  };
  return api;
}
