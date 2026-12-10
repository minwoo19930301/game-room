// 장독대 수비대 procedural models: geometry helpers, canvas textures, shared materials,
// scenery, guardians (every level) and animals. Built once; the view only places and animates them.
import * as THREE from 'three';
import { MAP, TOWERS } from './data.js?v=1';

// ------------------------------------------------------------------ small math helpers
const V3 = THREE.Vector3;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

// Matrix from position, euler rotation (radians, XYZ) and scale (number or [x,y,z]).
export function M(p = [0, 0, 0], r = [0, 0, 0], s = 1, order = 'XYZ') {
  const sc = Array.isArray(s) ? s : [s, s, s];
  _e.set(r[0], r[1], r[2], order);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new V3(p[0], p[1], p[2]), _q.clone(), new V3(sc[0], sc[1], sc[2]));
}

// Deterministic render-side random numbers (view only, not the sim RNG).
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x, y, z) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

// ------------------------------------------------------------------ geometry helpers
// Normalise any geometry to non-indexed position/normal/uv/color so it can be merged.
// color: hex, THREE.Color, or fn(x, y, z, nx, ny, nz) -> hex|Color, evaluated after the transform.
// jitter: relative brightness noise per vertex position (keeps shared vertices equal, so it stays smooth).
export function part(geo, color = 0xffffff, matrix = null, jitter = 0.05, jitterScale = 9) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (matrix) g.applyMatrix4(matrix);
  const pos = g.attributes.position.array, nor = g.attributes.normal.array;
  const col = new Float32Array(n * 3);
  const fn = typeof color === 'function' ? color : null;
  if (!fn) _c.set(color);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (fn) {
      const v = fn(x, y, z, nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
      if (v && v.isColor) _c.copy(v); else _c.set(v);
    }
    let k = 1;
    if (jitter) k = 1 + (hash3(Math.round(x * jitterScale * 10) / 10, Math.round(y * jitterScale * 10) / 10, Math.round(z * jitterScale * 10) / 10) - 0.5) * 2 * jitter;
    col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Hand-written merge: concatenates position, normal, uv and color of normalised parts.
export function merge(list) {
  const parts = list.filter(Boolean);
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
  const anyPbr = parts.some((g) => g.attributes.pbr);
  const pbr = anyPbr ? new Float32Array(n * 3) : null;
  let o = 0;
  for (const g of parts) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    uv.set(g.attributes.uv.array, o * 2);
    col.set(g.attributes.color.array, o * 3);
    if (pbr) {
      if (g.attributes.pbr) pbr.set(g.attributes.pbr.array, o * 3);
      else for (let i = 0; i < c; i++) pbr.set(PBR.matte, (o + i) * 3);
    }
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (pbr) out.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

// Per-vertex surface presets for the kit material: [roughness, metalness, emission].
export const PBR = {
  matte: [0.88, 0, 0], wood: [0.76, 0, 0], cloth: [0.95, 0, 0], fur: [0.8, 0, 0], stone: [0.86, 0, 0],
  brass: [0.3, 0.88, 0], iron: [0.5, 0.55, 0], glaze: [0.3, 0, 0], tile: [0.55, 0.05, 0],
  coal: [0.9, 0, 1.4], eye: [0.18, 0, 1], glow: [0.6, 0, 1], fruit: [0.38, 0, 0.08], feather: [0.42, 0.08, 0],
};
export function tag(g, preset) {
  const v = typeof preset === 'string' ? PBR[preset] : preset;
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(v, i * 3);
  g.setAttribute('pbr', new THREE.BufferAttribute(a, 3));
  return g;
}
// kit([[geo or [geos], preset], ...]) -> one merged geometry for the kit material
export function kit(groups) {
  const list = [];
  for (const [gs, p] of groups) for (const g of [].concat(gs)) if (g) list.push(tag(g, p));
  return merge(list);
}

// Fake ambient occlusion: darken toward y = y0 (25% at the base, fading out by y0 + h).
export function bakeAO(g, h = 0.3, y0 = 0, amount = 0.25) {
  const pos = g.attributes.position.array, col = g.attributes.color.array;
  for (let i = 0; i < pos.length / 3; i++) {
    const t = Math.min(1, Math.max(0, (pos[i * 3 + 1] - y0) / h));
    const k = 1 - amount * (1 - t * t * (3 - 2 * t));
    col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k;
  }
  g.attributes.color.needsUpdate = true;
  return g;
}

const boxCache = new Map();
// Bevelled box: rounded-rect shape extruded with a bevel. The bevel is inset so the outer size is w x h x d.
export function roundedBox(w, h, d, r = 0.02, seg = 2) {
  const key = [w, h, d, r, seg].join(',');
  if (boxCache.has(key)) return boxCache.get(key);
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const iw = w - 2 * r, ih = h - 2 * r, cr = Math.min(r * 0.6, iw / 2 - 1e-4, ih / 2 - 1e-4);
  const s = new THREE.Shape();
  const x0 = -iw / 2, y0 = -ih / 2;
  if (cr > 1e-4) {
    s.moveTo(x0 + cr, y0);
    s.lineTo(x0 + iw - cr, y0); s.quadraticCurveTo(x0 + iw, y0, x0 + iw, y0 + cr);
    s.lineTo(x0 + iw, y0 + ih - cr); s.quadraticCurveTo(x0 + iw, y0 + ih, x0 + iw - cr, y0 + ih);
    s.lineTo(x0 + cr, y0 + ih); s.quadraticCurveTo(x0, y0 + ih, x0, y0 + ih - cr);
    s.lineTo(x0, y0 + cr); s.quadraticCurveTo(x0, y0, x0 + cr, y0);
  } else {
    s.moveTo(x0, y0); s.lineTo(x0 + iw, y0); s.lineTo(x0 + iw, y0 + ih); s.lineTo(x0, y0 + ih); s.lineTo(x0, y0);
  }
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(1e-4, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: seg, curveSegments: 3,
  });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.computeVertexNormals();
  boxCache.set(key, g);
  return g;
}

// Fillet a 2D polyline profile [[r, y], ...] so turned objects have soft edges.
export function fillet(pts, rad = 0.01, steps = 3) {
  if (pts.length < 3 || rad <= 0) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by);
    const d = Math.min(rad, l1 * 0.45, l2 * 0.45);
    if (d < 1e-5) { out.push(pts[i]); continue; }
    const p0 = [bx + (ax - bx) * d / l1, by + (ay - by) * d / l1];
    const p2 = [bx + (cx - bx) * d / l2, by + (cy - by) * d / l2];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * bx + t * t * p2[0], u * u * p0[1] + 2 * u * t * by + t * t * p2[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// LatheGeometry faces outward only when the profile runs counter-clockwise in the (r, y) plane, e.g. from the
// axis at the bottom out and up. Profiles written top-down (from the top centre outward, then down) came out
// inside-out: the front faces were culled and the camera saw the far inner side. That made the mats read as
// pits, the gong as a dark bowl and the popped lids as black holes (review round 2). Fix the winding here.
export function lathe(profile, segments = 24, rad = 0.012, steps = 3) {
  let pts = fillet(profile, rad, steps).map(([r, y]) => [Math.max(0, r), y]);
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) pts = pts.reverse();
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

// Tube along points with a radius that tapers from r0 to r1.
export function taperTube(points, r0, r1, tubular = 12, radial = 7, closed = true) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new V3(p[0], p[1], p[2])));
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = g.attributes.position;
  const tmp = new V3();
  // TubeGeometry lays rings in order; scale each ring around its curve point.
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    const c = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      tmp.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(idx, tmp.x, tmp.y, tmp.z);
    }
  }
  g.computeVertexNormals();
  if (!closed) return g;
  // caps: small spheres at both ends
  const a = curve.getPointAt(0), b = curve.getPointAt(1);
  const s0 = new THREE.SphereGeometry(r0, radial, 4); s0.translate(a.x, a.y, a.z);
  const s1 = new THREE.SphereGeometry(Math.max(0.002, r1), radial, 4); s1.translate(b.x, b.y, b.z);
  return merge([part(g, 0xffffff, null, 0), part(s0, 0xffffff, null, 0), part(s1, 0xffffff, null, 0)]);
}

// Bend a geometry along x (for chilies, tusks): y += k * x^2.
function bend(g, k) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + k * x * x); }
  g.computeVertexNormals();
  return g;
}

// Displace vertices by a function (x,y,z) -> [dx,dy,dz].
function displace(g, fn) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const d = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  g.computeVertexNormals();
  return g;
}

// A rounded, slightly irregular lump (coal, small stones): a low sphere with smooth jitter.
const lumpCache = new Map();
function lump(seed = 1, ws = 10, hs = 7) {
  const key = (seed % 6) + ':' + ws + 'x' + hs;
  if (!lumpCache.has(key)) {
    const g = new THREE.SphereGeometry(1, ws, hs);
    const r = rng(500 + (seed % 6));
    const amp = [r(), r(), r(), r()];
    lumpCache.set(key, displace(g, (x, y, z) => {
      const k = 0.16 * Math.sin(x * 2.3 + amp[0] * 6) * Math.cos(z * 2.1 + amp[1] * 6) + 0.1 * Math.sin(y * 3.1 + amp[2] * 6);
      return [x * k, y * k - (y < -0.35 ? (y + 0.35) * 0.6 : 0), z * k];
    }));
  }
  return lumpCache.get(key).clone();
}
// Glowing coal colour: hot orange-red in the core and in the seams underneath, dark ash crust outside and on top.
function coalColor(heat) {
  return heat > 0.82 ? mix(0xff5a14, 0xff9a40, (heat - 0.82) / 0.18) : mix(0x2a201c, 0xff5a14, Math.pow(heat / 0.82, 1.6));
}

const col = (hex) => new THREE.Color(hex);
const mix = (a, b, t) => _c2.set(a).lerp(_c.set(b), Math.max(0, Math.min(1, t))).clone();

// ------------------------------------------------------------------ canvas textures
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// value noise for canvas painting
function makeNoise(seed) {
  const r = rng(seed);
  const N = 256, perm = new Uint8Array(512), val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[256 + i] = perm[i];
  const lat = (x, y) => val[perm[(x & 255) + perm[y & 255]]];
  const sm = (t) => t * t * (3 - 2 * t);
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = lat(xi, yi), b = lat(xi + 1, yi), c = lat(xi, yi + 1), d = lat(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  }
  return (x, y, oct = 4, wrap = 0) => {
    let s = 0, amp = 0.5, f = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      if (wrap) {
        // tileable: blend four samples
        const W = wrap * f;
        const u = x * f, v = y * f;
        const a = n2(u, v), b = n2(u - W, v), c = n2(u, v - W), d = n2(u - W, v - W);
        const fx = u / W, fy = v / W;
        s += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy);
      } else s += amp * n2(x * f, y * f);
      tot += amp; amp *= 0.5; f *= 2;
    }
    return s / tot;
  };
}

let TEX = null;
export function textures() {
  if (TEX) return TEX;
  TEX = {};
  const noise = makeNoise(7);
  // grain: tileable 256 px noise. Linear copy for roughness, sRGB near-white copy for albedo.
  {
    const S = 256, c = canvas(S, S), c2 = canvas(S, S), x = c.getContext('2d'), x2 = c2.getContext('2d');
    const id = x.createImageData(S, S), id2 = x2.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const n = noise(i / 32, j / 32, 4, 8);
      const fine = noise(i / 6, j / 6, 2, 256 / 6 | 0) ;
      const v = Math.max(0, Math.min(1, 0.5 + (n - 0.5) * 1.3 + (fine - 0.5) * 0.35));
      const k = (j * S + i) * 4;
      const r = 205 + v * 50; // roughness 0.8 .. 1.0
      id.data[k] = id.data[k + 1] = id.data[k + 2] = r; id.data[k + 3] = 255;
      const a = 222 + v * 33; // albedo multiplier 0.87 .. 1.0
      id2.data[k] = a; id2.data[k + 1] = a * 0.995; id2.data[k + 2] = a * 0.985; id2.data[k + 3] = 255;
    }
    x.putImageData(id, 0, 0); x2.putImageData(id2, 0, 0);
    TEX.grainRough = new THREE.CanvasTexture(c);
    TEX.grainRough.wrapS = TEX.grainRough.wrapT = THREE.RepeatWrapping;
    TEX.grainAlbedo = new THREE.CanvasTexture(c2);
    TEX.grainAlbedo.colorSpace = THREE.SRGBColorSpace;
    TEX.grainAlbedo.wrapS = TEX.grainAlbedo.wrapT = THREE.RepeatWrapping;
    TEX.grainCanvas = c;
  }
  // leaf mass: hundreds of small overlapping leaves; sRGB albedo multiplier plus a linear bump copy
  {
    const S = 256, c = canvas(S, S), x = c.getContext('2d');
    const r = rng(77);
    x.fillStyle = 'rgb(196,188,178)'; x.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) {
      const px = r() * S, py = r() * S, a = r() * Math.PI * 2, l = 7 + r() * 7, v = 205 + r() * 50;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        if (px + ox < -20 || px + ox > S + 20 || py + oy < -20 || py + oy > S + 20) continue;
        x.save(); x.translate(px + ox, py + oy); x.rotate(a);
        x.fillStyle = `rgb(${v | 0},${(v * 0.97) | 0},${(v * 0.92) | 0})`;
        x.beginPath(); x.ellipse(0, 0, l, l * 0.42, 0, 0, Math.PI * 2); x.fill();
        x.strokeStyle = `rgba(60,50,40,0.2)`; x.lineWidth = 0.8;
        x.beginPath(); x.moveTo(-l * 0.9, 0); x.lineTo(l * 0.9, 0); x.stroke();
        x.restore();
      }
    }
    TEX.leaf = new THREE.CanvasTexture(c);
    TEX.leaf.colorSpace = THREE.SRGBColorSpace;
    TEX.leaf.wrapS = TEX.leaf.wrapT = THREE.RepeatWrapping;

    TEX.leafBump = new THREE.CanvasTexture(c);
    TEX.leafBump.wrapS = TEX.leafBump.wrapT = THREE.RepeatWrapping;

  }
  TEX.ground = groundTexture(noise);
  TEX.weave = weaveTexture();
  TEX.face = faceTexture(noise);
  TEX.drumHead = drumHeadTexture(noise);
  TEX.tin = tinTexture();
  TEX.blob = blobTexture();
  return TEX;
}

const TW = 11.6, TD = 7.8;
function groundTexture(noise) {
  const W = 1536, H = Math.round(W * TD / TW);
  const c = canvas(W, H), x = c.getContext('2d');
  const sx = W / TW, sz = H / TD;
  const X = (wx) => (wx + TW / 2) * sx, Z = (wz) => (wz + TD / 2) * sz;
  // base earth with large-scale patches
  x.fillStyle = '#bea585'; // a little greyer than the spec #c9a77c, so straw guardians pop (review round 1)
  x.fillRect(0, 0, W, H);
  const r = rng(11);
  for (let i = 0; i < 90; i++) {
    const px = r() * W, pz = r() * H, rad = 30 + r() * 120;
    const g = x.createRadialGradient(px, pz, 0, px, pz, rad);
    const dark = r() < 0.5;
    g.addColorStop(0, dark ? 'rgba(120,86,52,0.16)' : 'rgba(236,212,170,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(px - rad, pz - rad, rad * 2, rad * 2);
  }
  // wall contact shading along the back and left walls, plus around the platform and well
  const shade = (x0, y0, x1, y1, a) => {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(60,38,22,${a})`); g.addColorStop(1, 'rgba(60,38,22,0)');
    x.fillStyle = g;
  };
  shade(0, Z(-3.54), 0, Z(-3.0), 0.45); x.fillRect(0, 0, W, Z(-3.0));
  shade(X(-5.32), 0, X(-4.8), 0, 0.45); x.fillRect(0, 0, X(-4.8), H);
  const blob = (wx, wz, rad, a) => {
    const g = x.createRadialGradient(X(wx), Z(wz), 0, X(wx), Z(wz), rad * sx);
    g.addColorStop(0, `rgba(60,38,22,${a})`); g.addColorStop(0.6, `rgba(60,38,22,${a * 0.5})`); g.addColorStop(1, 'rgba(60,38,22,0)');
    x.fillStyle = g; x.fillRect(X(wx) - rad * sx, Z(wz) - rad * sx, rad * 2 * sx, rad * 2 * sx);
  };
  { const w = MAP.scenery.find((q) => q.kind === 'well'); blob(w.x, w.z, 0.62, 0.35); } blob(4.8, -3.05, 0.9, 0.25); blob(5.05, 0.15, 0.7, 0.25);
  {
    // soft rectangle shadow under the crock platform
    x.save(); x.filter = `blur(${0.12 * sx}px)`; x.fillStyle = 'rgba(60,38,22,0.35)';
    x.fillRect(X(4.22), Z(0.52), 1.36 * sx, 2.86 * sz); x.restore();
  }
  // path: rim, body, worn centre, all blurred for a soft edge
  const path = () => { x.beginPath(); MAP.path.forEach(([px, pz], i) => (i ? x.lineTo(X(px), Z(pz)) : x.moveTo(X(-6.2), Z(pz)))); };
  x.lineJoin = 'round'; x.lineCap = 'round';
  x.save(); x.filter = `blur(${0.03 * sx}px)`;
  path(); x.strokeStyle = 'rgba(120,88,54,0.45)'; x.lineWidth = 1.06 * sx; x.stroke();
  path(); x.strokeStyle = '#b89568'; x.lineWidth = 0.97 * sx; x.stroke();
  x.restore();
  x.save(); x.filter = `blur(${0.025 * sx}px)`;
  path(); x.strokeStyle = '#d9c08e'; x.lineWidth = 0.88 * sx; x.stroke();
  path(); x.strokeStyle = '#e6d0a2'; x.lineWidth = 0.72 * sx; x.stroke();
  x.restore();
  x.save(); x.filter = `blur(${0.1 * sx}px)`;
  path(); x.strokeStyle = 'rgba(242,226,186,0.75)'; x.lineWidth = 0.4 * sx; x.stroke();
  x.restore();
  // edge stones half sunk along the path rim
  {
    const rs = rng(13);
    for (let i = 0; i < MAP.path.length - 1; i++) {
      const [ax, az] = MAP.path[i], [bx, bz] = MAP.path[i + 1];
      const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let d = 0.2; d < L - 0.2; d += 0.16 + rs() * 0.2) {
        for (const side of [1, -1]) {
          if (rs() < 0.78) continue;
          const off = 0.47 + rs() * 0.04;
          const px = ax + ux * d + uz * off * side, pz = az + uz * d - ux * off * side;
          if (px < -5.3) continue;
          const rr = (0.025 + rs() * 0.025) * sx;
          x.fillStyle = `rgba(${90 + rs() * 40},${80 + rs() * 30},${70 + rs() * 20},0.55)`;
          x.beginPath(); x.ellipse(X(px) + 1.5, Z(pz) + 1.5, rr, rr * 0.7, rs() * 3, 0, Math.PI * 2); x.fill();
          x.fillStyle = `rgba(${150 + rs() * 25},${126 + rs() * 20},${96 + rs() * 18},1)`;
          x.beginPath(); x.ellipse(X(px), Z(pz), rr, rr * 0.7, rs() * 3, 0, Math.PI * 2); x.fill();
          x.fillStyle = 'rgba(255,250,235,0.3)';
          x.beginPath(); x.ellipse(X(px) - rr * 0.25, Z(pz) - rr * 0.25, rr * 0.45, rr * 0.3, 0, 0, Math.PI * 2); x.fill();
        }
      }
    }
  }
  // two faint cart ruts along the path for texture
  x.save(); x.globalAlpha = 0.18; x.strokeStyle = '#a8875c'; x.lineWidth = 0.035 * sx; x.filter = `blur(${0.012 * sx}px)`;
  for (const off of [-0.22, 0.22]) {
    x.beginPath();
    for (let i = 0; i < MAP.path.length - 1; i++) {
      const [ax, az] = MAP.path[i], [bx, bz] = MAP.path[i + 1];
      const L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L;
      const a0 = i === 0 ? -6.2 : ax;
      if (i === 0) x.moveTo(X(a0 + nx * off), Z(az + nz * off));
      x.lineTo(X(bx + nx * off), Z(bz + nz * off));
    }
    x.stroke();
  }
  x.restore();
  // paw prints on the path
  x.fillStyle = 'rgba(150,118,80,0.35)';
  for (let i = 0; i < 70; i++) {
    const s = r() * 19.5;
    let acc = 0, px = 0, pz = 0, ang = 0;
    for (let k = 0; k < MAP.path.length - 1; k++) {
      const [ax, az] = MAP.path[k], [bx, bz] = MAP.path[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (s <= acc + L || k === MAP.path.length - 2) {
        const t = Math.min(1, (s - acc) / L);
        px = ax + (bx - ax) * t; pz = az + (bz - az) * t; ang = Math.atan2(bz - az, bx - ax); break;
      }
      acc += L;
    }
    const lat = (r() - 0.5) * 0.5;
    px += Math.sin(ang) * lat; pz -= Math.cos(ang) * lat;
    x.save(); x.translate(X(px), Z(pz)); x.rotate(ang);
    const u = 0.02 * sx;
    x.beginPath(); x.ellipse(0, 0, u * 1.3, u, 0, 0, Math.PI * 2); x.fill();
    for (let t = -1; t <= 1; t++) { x.beginPath(); x.arc(u * 1.9, t * u * 0.95, u * 0.45, 0, Math.PI * 2); x.fill(); }
    x.restore();
  }
  // worn rings under the mats
  // review round 2: only a soft contact ring on the earth around each straw mat, no dark disc
  for (const m of MAP.mats) {
    const g = x.createRadialGradient(X(m.x), Z(m.z), 0.36 * sx, X(m.x), Z(m.z), 0.54 * sx);
    g.addColorStop(0, 'rgba(90,62,36,0.34)'); g.addColorStop(0.35, 'rgba(90,62,36,0.2)'); g.addColorStop(1, 'rgba(90,62,36,0)');
    x.fillStyle = g; x.beginPath(); x.arc(X(m.x), Z(m.z), 0.55 * sx, 0, Math.PI * 2); x.fill();
  }
  // fallen persimmon leaves and pebbles
  const leafCols = ['#c8762a', '#e0a040', '#b8582a', '#d98b3a'];
  for (let i = 0; i < 46; i++) {
    const near = i < 30;
    const wx = near ? 4.8 + (r() - 0.5) * 3.2 : -5.4 + r() * 10.8, wz = near ? -3.0 + r() * 1.6 : -3.5 + r() * 7;
    if (onPathOrMat(wx, wz, 0.25)) continue;
    x.save(); x.translate(X(wx), Z(wz)); x.rotate(r() * 6.28);
    x.fillStyle = leafCols[i % 4]; x.globalAlpha = 0.8;
    const L = (0.06 + r() * 0.04) * sx;
    x.beginPath(); x.ellipse(0, 0, L, L * 0.45, 0, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(90,50,20,0.5)'; x.lineWidth = 1; x.beginPath(); x.moveTo(-L, 0); x.lineTo(L, 0); x.stroke();
    x.restore();
  }
  for (let i = 0; i < 260; i++) {
    const wx = -5.6 + r() * 11.2, wz = -3.6 + r() * 7.3;
    const onP = onPathOrMat(wx, wz, 0);
    const rad = (0.012 + r() * 0.025) * sx * (onP ? 0.7 : 1);
    x.fillStyle = `rgba(${120 + r() * 50},${100 + r() * 40},${80 + r() * 30},0.55)`;
    x.beginPath(); x.ellipse(X(wx), Z(wz), rad, rad * 0.75, r() * 3, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,245,220,0.35)';
    x.beginPath(); x.arc(X(wx) - rad * 0.3, Z(wz) - rad * 0.3, rad * 0.35, 0, Math.PI * 2); x.fill();
  }
  // painted grass tufts along the walls
  for (let i = 0; i < 180; i++) {
    const along = r();
    const back = i % 2 === 0;
    const wx = back ? -5.3 + along * 11 : -5.25 + r() * 0.35, wz = back ? -3.5 + r() * 0.3 : -3.5 + along * 7.3;
    if (onPathOrMat(wx, wz, 0.2)) continue;
    x.strokeStyle = `rgba(${110 + r() * 40},${135 + r() * 30},${70 + r() * 20},0.6)`;
    x.lineWidth = 1.4;
    for (let b = 0; b < 4; b++) {
      x.beginPath(); x.moveTo(X(wx), Z(wz));
      x.lineTo(X(wx + (r() - 0.5) * 0.08), Z(wz - 0.04 - r() * 0.06)); x.stroke();
    }
  }
  // fine grain over everything
  const id = x.getImageData(0, 0, W, H), d = id.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const n = noise(i / 9, j / 9, 3) - 0.5, f = noise(i / 2.2, j / 2.2, 1) - 0.5;
    const k = 1 + n * 0.12 + f * 0.08;
    const o = (j * W + i) * 4;
    d[o] = Math.min(255, d[o] * k); d[o + 1] = Math.min(255, d[o + 1] * k); d[o + 2] = Math.min(255, d[o + 2] * k);
  }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // bump: same grain, sharper, from a small tiling canvas
  return t;
}

export function onPathOrMat(x, z, pad = 0.3) {
  const P = MAP.path;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 0.45 + pad) return true;
  }
  if (x < -5.3 && z > -2.7 && z < -1.3) return true;
  for (const m of MAP.mats) if (Math.hypot(x - m.x, z - m.z) < 0.4 + pad) return true;
  const b = MAP.base;
  if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return true;
  for (const s of MAP.scenery) if (Math.hypot(x - s.x, z - s.z) < s.r + 0.15 + pad) return true;
  return false;
}

function weaveTexture() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d');
  // Review round 2: straw (#d9b66a) with #b8914a weave lines at about 40% contrast. The old dark brown disc
  // with a darker centre read as a pit or a manhole at the game camera.
  x.fillStyle = '#d9b66a'; x.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  const r = rng(5);
  // concentric coils, each one even stroke with a soft top highlight, and the braid as short slanted ticks
  for (let ring = 0; ring < 11; ring++) {
    const rad = 16 + ring * 21.5;
    const b = 0.97 + r() * 0.06, base = ring % 2 ? [217, 182, 106] : [201, 162, 78];
    x.strokeStyle = `rgb(${base[0] * b | 0},${base[1] * b | 0},${base[2] * b | 0})`;
    x.lineWidth = 18;
    x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.stroke();
    x.strokeStyle = 'rgba(184,145,74,0.6)'; x.lineWidth = 3;
    x.beginPath(); x.arc(cx, cy, rad + 9, 0, Math.PI * 2); x.stroke();
    x.strokeStyle = 'rgba(250,232,180,0.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(cx, cy, rad - 3, 0, Math.PI * 2); x.stroke();
    const n = Math.round(rad * 0.75), dir = ring % 2 ? 1 : -1;
    x.strokeStyle = 'rgba(184,145,74,0.55)'; x.lineWidth = 2.5;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r() * 0.01;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * (rad - 7), cy + Math.sin(a) * (rad - 7));
      x.lineTo(cx + Math.cos(a + dir * 0.03) * (rad + 7), cy + Math.sin(a + dir * 0.03) * (rad + 7)); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function faceTexture(noise) {
  const W = 256, H = 128, c = canvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#c8a878'; x.fillRect(0, 0, W, H);
  // burlap weave
  for (let i = 0; i < W; i += 3) { x.fillStyle = i % 6 ? 'rgba(120,90,50,0.18)' : 'rgba(255,240,210,0.12)'; x.fillRect(i, 0, 1, H); }
  for (let j = 0; j < H; j += 3) { x.fillStyle = j % 6 ? 'rgba(120,90,50,0.16)' : 'rgba(255,240,210,0.1)'; x.fillRect(0, j, W, 1); }
  const fx = W * 0.25, fy = H * 0.52;
  // eyes: dark buttons with a cross stitch
  for (const s of [-1, 1]) {
    x.fillStyle = '#2a1e18'; x.beginPath(); x.arc(fx + s * 13, fy - 6, 5.5, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.7)'; x.beginPath(); x.arc(fx + s * 13 - 1.5, fy - 7.5, 1.6, 0, Math.PI * 2); x.fill();
  }
  // cheeks
  x.fillStyle = 'rgba(214,110,90,0.35)';
  for (const s of [-1, 1]) { x.beginPath(); x.ellipse(fx + s * 20, fy + 4, 5, 3, 0, 0, Math.PI * 2); x.fill(); }
  // stitched smile
  x.strokeStyle = '#3a2418'; x.lineWidth = 2;
  x.beginPath(); x.arc(fx, fy + 1, 11, 0.25 * Math.PI, 0.75 * Math.PI); x.stroke();
  x.lineWidth = 1.4;
  for (let k = 0; k < 5; k++) {
    const a = 0.3 * Math.PI + k * 0.1 * Math.PI;
    const px = fx + Math.cos(a) * 11, py = fy + 1 + Math.sin(a) * 11;
    x.beginPath(); x.moveTo(px, py - 3); x.lineTo(px, py + 3); x.stroke();
  }
  // a seam at the back
  x.strokeStyle = 'rgba(80,55,30,0.6)'; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(W * 0.75, 0); x.lineTo(W * 0.75, H); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function drumHeadTexture(noise) {
  const S = 256, c = canvas(S, S), x = c.getContext('2d');
  const cx = S / 2;
  x.fillStyle = '#f1e6cc'; x.fillRect(0, 0, S, S);
  // leather mottling
  const id = x.getImageData(0, 0, S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const n = noise(i / 18, j / 18, 3) - 0.5;
    const o = (j * S + i) * 4, k = 1 + n * 0.12;
    id.data[o] *= k; id.data[o + 1] *= k; id.data[o + 2] *= k;
  }
  x.putImageData(id, 0, 0);
  const ring = (r0, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(cx, cx, r0, 0, Math.PI * 2); x.stroke(); };
  ring(118, 10, '#25877d'); ring(104, 5, '#c8413a'); ring(96, 2, '#25877d');
  // ring of small petals
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    x.fillStyle = k % 2 ? '#c8413a' : '#25877d';
    x.beginPath(); x.ellipse(cx + Math.cos(a) * 78, cx + Math.sin(a) * 78, 7, 4, a, 0, Math.PI * 2); x.fill();
  }
  ring(56, 4, '#c8413a');
  x.fillStyle = '#e8b44a'; x.beginPath(); x.arc(cx, cx, 16, 0, Math.PI * 2); x.fill();
  ring(16, 3, '#c8413a');
  const g = x.createRadialGradient(cx, cx, 90, cx, cx, 128);
  g.addColorStop(0, 'rgba(90,60,30,0)'); g.addColorStop(1, 'rgba(90,60,30,0.35)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tinTexture() {
  // 256x64 wraps around the can: grey tin with a grid of punched holes. Alpha-free; the emissive copy is black with bright dots.
  const W = 256, H = 64, c = canvas(W, H), e = canvas(W, H), x = c.getContext('2d'), y = e.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, 0);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? '#7c8088' : '#a3a7ad');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(70,50,40,0.25)'; x.fillRect(0, 0, W, 5); x.fillRect(0, H - 5, W, 5);
  y.fillStyle = '#000'; y.fillRect(0, 0, W, H);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 16; i++) {
    const px = i * 16 + (j % 2) * 8 + 4, py = 12 + j * 13;
    x.fillStyle = '#2a2420'; x.beginPath(); x.arc(px, py, 2.6, 0, Math.PI * 2); x.fill();
    const rg = y.createRadialGradient(px, py, 0, px, py, 4.5);
    rg.addColorStop(0, '#ffb060'); rg.addColorStop(0.45, '#ff6a1a'); rg.addColorStop(1, 'rgba(255,90,20,0)'); // orange light through the holes
    y.fillStyle = rg; y.beginPath(); y.arc(px, py, 4.5, 0, Math.PI * 2); y.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const te = new THREE.CanvasTexture(e); te.colorSpace = THREE.SRGBColorSpace;
  return { map: t, emissive: te };
}

function blobTexture() {
  const S = 128, c = canvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.45, 'rgba(0,0,0,0.42)'); g.addColorStop(0.8, 'rgba(0,0,0,0.1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

// ------------------------------------------------------------------ materials
let MAT = null;
// Kit material: roughness, metalness and emission come per vertex from the 'pbr' attribute,
// so a whole guardian or the static yard merges into one mesh and one draw call.
function kitHook(sh) {
  sh.vertexShader = 'attribute vec3 pbr;\nvarying vec3 vPbr;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPbr = pbr;');
  sh.fragmentShader = 'varying vec3 vPbr;\n' + sh.fragmentShader
    .replace('float roughnessFactor = roughness;', 'float roughnessFactor = vPbr.x;')
    .replace('float metalnessFactor = metalness;', 'float metalnessFactor = vPbr.y;')
    .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb * vPbr.z;')
    .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n  radiance *= 1.0 + vPbr.y * 1.8;\n#endif');
}
export function kitMaterial(extra = {}, key = 'kit') {
  const T = textures();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.grainAlbedo, roughnessMap: T.grainRough, roughness: 1, metalness: 0, emissive: 0xffffff, emissiveIntensity: 1, ...extra });
  m.userData.hook = kitHook;
  m.onBeforeCompile = kitHook;
  m.customProgramCacheKey = () => key + (extra.flatShading ? 'F' : '') + (extra.side === THREE.DoubleSide ? 'D' : '');
  return m;
}
export function materials() {
  if (MAT) return MAT;
  const T = textures();
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, map: T.grainAlbedo, roughnessMap: T.grainRough, ...o });
  MAT = {
    matte: std({ roughness: 0.88 }),
    wood: std({ roughness: 0.78 }),
    cloth: std({ roughness: 0.95 }),
    fur: std({ roughness: 0.8 }),
    feather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, map: T.grainAlbedo }),
    brass: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.32, roughnessMap: T.grainRough }),
    tin: new THREE.MeshStandardMaterial({ vertexColors: false, color: 0xffffff, metalness: 0.6, roughness: 0.45, map: T.tin.map, emissiveMap: T.tin.emissive, emissive: 0xffffff, emissiveIntensity: 1.1 }),
    glaze: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 1.0, clearcoatRoughness: 0.15, map: T.grainAlbedo, roughnessMap: T.grainRough }),
    glazeLow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, map: T.grainAlbedo }),
    drumShell: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2, map: T.grainAlbedo }),
    drumShellLow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, map: T.grainAlbedo }),
    drumHead: new THREE.MeshStandardMaterial({ map: T.drumHead, roughness: 0.7, emissive: 0xffd9a0, emissiveIntensity: 0, emissiveMap: T.drumHead }),
    kit: kitMaterial(),
    animal: kitMaterial({ emissiveIntensity: 0.6 }, 'kitA'),
    lantern: kitMaterial({ emissiveIntensity: 0.0 }, 'kitL'),
    face: new THREE.MeshStandardMaterial({ map: T.face, roughness: 0.95 }),
    // no roughness map: the stretched grain made glossy wedge-shaped patches that flickered with the view (review round 1)
    // polygonOffset: without it pale ground-coloured wedges z-fought through the mat top (the reviewers' "seams")
    weave: new THREE.MeshStandardMaterial({ map: T.weave, roughness: 0.95, vertexColors: true, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    ground: new THREE.MeshStandardMaterial({ map: T.ground, roughness: 0.95, roughnessMap: null, bumpMap: T.grainRough, bumpScale: 1.2 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, map: T.grainAlbedo, roughnessMap: T.grainRough, bumpMap: T.grainRough, bumpScale: 2.5 }),
    tile: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05, map: T.grainAlbedo }),
    leaf: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, map: T.leaf, bumpMap: T.leafBump, bumpScale: 1.6 }),
    fruit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, emissive: 0xf07a20, emissiveIntensity: 0.14 }),
  };
  return MAT;
}

// ------------------------------------------------------------------ palette
export const PAL = {
  earth: 0xc9a77c, path: 0xead6aa, soil: [0x8a5a3c, 0x6b4430, 0x4a2e22],
  stones: [0x8a8f96, 0x9aa0a6, 0xa7abae, 0xb3b6b8], tile: 0x3e4651,
  wood: 0x8a5a34, woodDark: 0x5a4030, straw: 0xd9b66a, strawDark: 0xc9a24e,
  glaze: 0x4a2a1a, lip: 0x6b3e26, platform: 0xa9a49a, persimmon: 0xf08a24, canopy: [0xe0a040, 0xc8762a],
  red: 0xc8413a, blue: 0x2f5d9b, glowWarm: 0xffb070, drum: 0xb23a2e, drumHead: 0xf1e6cc, teal: 0x25877d,
  brass: 0xc89b3c, ember: 0xffb347, ember2: 0xff7a2a, chili: 0xd2301f, chiliCap: 0x4f7a2e, clay: 0xa65a3a,
  grass: 0x8fa65a, indigo: 0x3b4f7a, gold: 0xd8b04a, rope: 0xa88a5a, burlap: 0xc8a878,
};

// ------------------------------------------------------------------ shared time uniform and sway materials
export const U = { time: { value: 0 }, wind: { value: 1 } };

// Clone a material with a vertex sway: displacement grows with (y - y0)^2, phase from the instance position.
export function swayMaterial(base, amp, y0 = 0, freq = 1.6, key = 'sway') {
  const m = base.clone();
  const prev = base.userData.hook;
  m.userData.hook = prev;
  m.onBeforeCompile = (sh) => {
    if (prev) prev(sh);
    sh.uniforms.uTime = U.time; sh.uniforms.uWind = U.wind;
    sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(0.0);
      #ifdef USE_INSTANCING
        ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #endif
      float hh = max(0.0, position.y - ${y0.toFixed(3)});
      float sw = sin(uTime * ${freq.toFixed(3)} + ip.x * 1.7 + ip.z * 1.1 + position.x * 0.8) * 0.6 + sin(uTime * ${(freq * 1.73).toFixed(3)} + ip.x * 3.1 + position.z) * 0.3;
      transformed.x += sw * ${amp.toFixed(4)} * uWind * hh * hh;
      transformed.z += sw * ${(amp * 0.6).toFixed(4)} * uWind * hh * hh;`);
  };
  m.customProgramCacheKey = () => key + amp + y0 + freq;
  return m;
}

// Flag cloth: ripples along +x away from the pole.
export function flagMaterial(base) {
  const m = base.clone();
  const prev = base.userData.hook;
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    if (prev) prev(sh);
    sh.uniforms.uTime = U.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float fx = max(0.0, position.x);
      transformed.z += sin(uTime * 7.0 - fx * 28.0) * 0.022 * fx * 6.0;
      transformed.y -= fx * fx * 0.4;`);
  };
  m.customProgramCacheKey = () => 'flag';
  return m;
}

// ------------------------------------------------------------------ scenery
function roundRectShape(w, d, cr) {
  const s = new THREE.Shape(), x0 = -w / 2, y0 = -d / 2;
  s.moveTo(x0 + cr, y0); s.lineTo(x0 + w - cr, y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + cr);
  s.lineTo(x0 + w, y0 + d - cr); s.quadraticCurveTo(x0 + w, y0 + d, x0 + w - cr, y0 + d);
  s.lineTo(x0 + cr, y0 + d); s.quadraticCurveTo(x0, y0 + d, x0, y0 + d - cr);
  s.lineTo(x0, y0 + cr); s.quadraticCurveTo(x0, y0, x0 + cr, y0);
  return s;
}

// Rounded-rect perimeter sampled evenly, with outward normals.
function perimeter(w, d, cr, n) {
  const s = roundRectShape(w, d, cr);
  const pts = s.getSpacedPoints(n);
  pts.pop();
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
    const tx = b.x - a.x, ty = b.y - a.y, L = Math.hypot(tx, ty) || 1;
    // shape is counter-clockwise in x,y; outward normal is (ty, -tx). Shape y maps to world -z.
    out.push({ x: pts[i].x, z: -pts[i].y, nx: ty / L, nz: tx / L });
  }
  return out;
}

// A jittered soil band (one stratum) around the slab.
function strata(inset, yTop, yBot, color, seed) {
  const r = rng(seed);
  const P = perimeter(11.6 - 2 * inset, 7.8 - 2 * inset, 0.3, 260);
  const rows = 4, n = P.length;
  const jit = [];
  for (let j = 0; j <= rows; j++) { jit.push([]); for (let i = 0; i < n; i++) jit[j].push((r() - 0.5) * 0.06); }
  // smooth the jitter a little along the perimeter
  for (const row of jit) for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) row[i] = (row[i] + row[(i + 1) % n] + row[(i - 1 + n) % n]) / 3;
  const pos = [];
  const vtx = (i, j) => {
    const p = P[i % n], y = yTop + (yBot - yTop) * (j / rows);
    const o = jit[j][i % n] - (j === rows ? 0.04 : 0);
    return [p.x + p.nx * o, y + (j > 0 && j < rows ? (r() - 0.5) * 0.02 : 0), p.z + p.nz * o];
  };
  const V = [];
  for (let j = 0; j <= rows; j++) { V.push([]); for (let i = 0; i < n; i++) V[j].push(vtx(i, j)); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const a = V[j][i], b = V[j][(i + 1) % n], c = V[j + 1][i], d = V[j + 1][(i + 1) % n];
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  const c0 = col(color);
  return part(g, (x, y) => mix(c0, 0x2a1a12, Math.max(0, (yTop - y) / (yTop - yBot)) * 0.35), null, 0.08, 5);
}

function buildSlab() {
  const M_ = materials();
  const W = 11.6, D = 7.8, bev = 0.12, depth = 0.5;
  const shape = roundRectShape(W - 2 * bev, D - 2 * bev, 0.22);
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 8 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -(depth - bev), 0);
  // planar UVs for the ground canvas; colours for the soil sides
  const pos = g.attributes.position, uv = g.attributes.uv;
  const colA = new Float32Array(pos.count * 3);
  const earth = col(0xb8946a), soil = col(PAL.soil[0]), grassEdge = col(0x9aa060);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    uv.setXY(i, (x + W / 2) / W, 1 - (z + D / 2) / D);
    let c;
    if (y > -0.02) c = earth.clone().lerp(grassEdge, 0.25);
    else if (y > -0.12) c = earth.clone().lerp(soil, (-y - 0.02) / 0.1);
    else c = soil.clone().multiplyScalar(1 - Math.min(0.3, (-y - 0.12) * 0.6));
    const k = 1 + (hash3(Math.round(x * 6), Math.round(y * 30), Math.round(z * 6)) - 0.5) * 0.12;
    colA[i * 3] = c.r * k; colA[i * 3 + 1] = c.g * k; colA[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
  const groundMat = M_.ground;
  const sideMat = M_.matte;
  const slab = new THREE.Mesh(g, [groundMat, sideMat]);
  slab.receiveShadow = true;
  slab.name = 'slab';
  return { slab, strata: [strata(0.12, -0.5, -0.9, PAL.soil[1], 3), strata(0.26, -0.9, -1.5, PAL.soil[2], 4)] };
}

// Dry-stone walls: hidden core, instanced stones, instanced roof tiles with end discs, ridge.
function buildWalls() {
  const M_ = materials();
  const r = rng(21);
  const out = [];
  const statics = [];
  const segs = [
    // [x0, z0, x1, z1] along the wall centreline
    { a: [-5.8, -3.72], b: [5.8, -3.72] },
    { a: [-5.5, -3.54], b: [-5.5, -2.55] },
    { a: [-5.5, -1.45], b: [-5.5, 3.9] },
  ];
  const T = 0.36, H = 0.62;
  for (const s of segs) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz);
    const cx = (s.a[0] + s.b[0]) / 2, cz = (s.a[1] + s.b[1]) / 2, ang = Math.atan2(dz, dx);
    statics.push(part(roundedBox(L, H, T - 0.06, 0.03), 0x3d372f, M([cx, H / 2, cz], [0, -ang, 0]), 0.1)); // dark earth core reads as deep joints
  }
  // stones
  // rounded field stones: an indexed low sphere with jittered vertices and smooth normals (56 triangles; the icosahedron had 80)
  const stoneGeo = displace(new THREE.SphereGeometry(1, 7, 5), (x, y, z) => { const k = (hash3(Math.round(x * 3), Math.round(y * 3), Math.round(z * 3)) - 0.5) * 0.36; const flat = y > 0.55 ? -(y - 0.55) * 0.5 : y < -0.6 ? -(y + 0.6) * 0.5 : 0; return [x * k, y * k * 0.6 + flat, z * k]; });
  const stones = [];
  for (const s of segs) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L, nx = uz, nz = -ux;
    const inner = nx * -s.a[0] + nz * -s.a[1] > 0 ? 1 : -1;
    for (const side of [1, -1]) {
      // the yard-facing face gets three courses (big footing stones, then smaller and flatter toward the cap)
      // plus small chink stones wedged between them. The outer face is never seen by the camera
      // (landscape or portrait), so it gets no stones: about 3.5k triangles saved.
      if (side !== inner) continue;
      const rows = [[0.12, 1.25, 1.2], [0.33, 1.0, 0.95], [0.5, 0.82, 0.75]];
      const depth = nx * side * (T / 2 - 0.01), depthZ = nz * side * (T / 2 - 0.01);
      rows.forEach(([ry, ws, hs], ri) => {
        let t = (ri % 2) * 0.12 + r() * 0.06;
        while (t < L - 0.05) {
          // review round 1: a wider size range, some long flat slabs, warm and cool stones mixed, more tilt
          const slab = r() < 0.16;
          const w = (0.1 + r() * 0.2) * ws * (slab ? 1.6 : 1);
          const h = (0.065 + r() * 0.075) * hs * (slab ? 0.6 : 1);
          const px = s.a[0] + ux * t + depth, pz = s.a[1] + uz * t + depthZ;
          stones.push({ p: [px, ry + (r() - 0.5) * 0.06, pz], s: [w, h, 0.085 + r() * 0.06], ang: Math.atan2(uz, ux), rot: (r() - 0.5) * (slab ? 0.3 : 1.0), c: Math.floor(r() * 4) });
          // a chink stone in the joint above, now and then
          if (side === inner && ri < 2 && r() < 0.38) {
            const ct = t + w * 0.8;
            stones.push({ p: [s.a[0] + ux * ct + depth * 1.08, ry + 0.1 * hs + 0.02, s.a[1] + uz * ct + depthZ * 1.08], s: [0.045 + r() * 0.03, 0.035 + r() * 0.02, 0.06], ang: Math.atan2(uz, ux), rot: (r() - 0.5) * 1.2, c: Math.floor(r() * 4) });
          }
          t += w * (1.5 + r() * 0.2);
        }
      });
    }
  }
  // wall ends the cameras can see (east end of the back wall, both gate jambs, the front end of the left wall):
  // a column of stones across the end face so the earthen core never shows as a bare box
  const ends = [[0, 'b'], [1, 'b'], [2, 'a'], [2, 'b']];
  for (const [si, which] of ends) {
    const sg = segs[si];
    const dx = sg.b[0] - sg.a[0], dz = sg.b[1] - sg.a[1], L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L, nx = uz, nz = -ux;
    const out = which === 'b' ? 1 : -1;
    const e = which === 'b' ? sg.b : sg.a;
    const ang = Math.atan2(nz, nx);
    [[0.12, 1.2], [0.33, 1.0], [0.5, 0.8]].forEach(([ry, hs], ri) => {
      for (const across of [-1, 1]) {
        const off = across * 0.085 + (ri % 2 ? 0.02 : -0.02);
        stones.push({ p: [e[0] + ux * out * 0.01 + nx * off, ry + (r() - 0.5) * 0.03, e[1] + uz * out * 0.01 + nz * off], s: [0.1 + r() * 0.03, (0.075 + r() * 0.04) * hs, 0.07 + r() * 0.03], ang, rot: (r() - 0.5) * 0.5, c: Math.floor(r() * 4) });
      }
    });
  }
  const im = new THREE.InstancedMesh(stoneGeo, M_.stone, stones.length);
  const tmpC = new THREE.Color();
  stones.forEach((st, i) => {
    const m = M(st.p, [st.rot * 0.4, -st.ang + st.rot, st.rot * 0.3], st.s);
    im.setMatrixAt(i, m);
    tmpC.set(PAL.stones[st.c]).multiplyScalar(0.8 + r() * 0.3);
    const tint = r();
    if (tint < 0.42) tmpC.lerp(_c.set(tint < 0.2 ? 0xa88c62 : 0xb8a27e), 0.55); else if (tint > 0.75) tmpC.lerp(_c.set(0x76828f), 0.45);
    im.setColorAt(i, tmpC);
  });
  // give the stone geometry a white colour attribute so instance colour carries the grey
  stoneGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(stoneGeo.attributes.position.count * 3).fill(1), 3));
  im.castShadow = true; im.receiveShadow = true;
  im.name = 'stones';
  out.push(im);

  // roof tiles (기와): convex half pipes down both slopes, round end discs at the eaves, a ridge on top
  // Review round 2: real 기와 courses. Narrow convex 수키와 (an extruded arc, dome up) over wide concave 암키와
  // troughs (an extruded arc, opening up) set between them, so the cap alternates ridge and trough and each convex
  // row catches a highlight line. Both are solid arcs, so they read from either side. Length runs along x.
  const arcTile = (R, t, a0, a1) => {
    const sh = new THREE.Shape();
    sh.absarc(0, 0, R, a0, a1, false); sh.absarc(0, 0, R - t, a1, a0, true); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false, curveSegments: 8 });
    g.translate(0, 0, -0.15); g.rotateY(Math.PI / 2);
    return part(g, 0xffffff, null, 0);
  };
  const tileGeo = arcTile(0.029, 0.009, 0, Math.PI);
  const troughGeo = arcTile(0.07, 0.008, Math.PI + 0.55, Math.PI * 2 - 0.55);
  // end disc (막새): an open drum plus one outward cap, matching the convex tile
  const discGeo = merge([part(new THREE.CylinderGeometry(0.037, 0.037, 0.022, 10, 1, true), 0xffffff, M([0, 0, 0], [0, 0, Math.PI / 2]), 0), part(new THREE.CircleGeometry(0.037, 10), 0xffffff, M([0.011, 0, 0], [0, Math.PI / 2, 0]), 0)]);
  const tiles = [], discs = [], troughs = [];
  for (const s of segs) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L, nx = uz, nz = -ux;
    const n = Math.floor((L - 0.02) / 0.105);
    for (let k = 0; k <= n; k++) {
      const t = 0.03 + k * ((L - 0.06) / n);
      for (const side of [1, -1]) {
        // slope: from ridge (offset 0, y 0.86) to eave (offset 0.27, y 0.71)
        const off = 0.14, y = 0.79;
        const px = s.a[0] + ux * t + nx * side * off, pz = s.a[1] + uz * t + nz * side * off;
        const yaw = Math.atan2(-(nz * side), nx * side); // pipe length points outward from the ridge
        tiles.push(new THREE.Matrix4().compose(new V3(px, y + 0.012, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -0.5 * 1, 'YXZ')), new V3(1, 1, 1)));
        if (k < n) {
          const t2 = t + (L - 0.06) / n / 2;
          troughs.push(new THREE.Matrix4().compose(new V3(s.a[0] + ux * t2 + nx * side * off, y + 0.044, s.a[1] + uz * t2 + nz * side * off), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -0.5, 'YXZ')), new V3(1, 1, 1)));
        }
        const ex = s.a[0] + ux * t + nx * side * 0.29, ez = s.a[1] + uz * t + nz * side * 0.29;
        // end discs only on the yard side, the only side the camera ever sees
        if (side === (nx * -s.a[0] + nz * -s.a[1] > 0 ? 1 : -1)) discs.push(new THREE.Matrix4().compose(new V3(ex, 0.727, ez), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -0.5, 'YXZ')), new V3(1, 1, 1)));
      }
    }
    // concave under-tiles band, ridge and a white plaster stripe
    const cx = (s.a[0] + s.b[0]) / 2, cz = (s.a[1] + s.b[1]) / 2, ang = Math.atan2(dz, dx);
    for (const side of [1, -1]) {
      const yaw = Math.atan2(-(nz * side), nx * side);
      statics.push(part(roundedBox(0.32, 0.025, L + 0.04, 0.01), 0x3e4651, M([cx + nx * side * 0.14, 0.765, cz + nz * side * 0.14], [0, yaw, -0.5], 1, 'YXZ'), 0.06));
    }
    statics.push(part(roundedBox(L + 0.02, 0.07, 0.1, 0.025), (x, y) => (y > 0.895 ? 0x9aa3ae : 0x56606c), M([cx, 0.875, cz], [0, -ang, 0]), 0.05)); // ridge with a light top edge
    statics.push(part(roundedBox(L + 0.02, 0.05, 0.16, 0.02), 0xe9e2d0, M([cx, 0.83, cz], [0, -ang, 0]), 0.04));
    statics.push(part(roundedBox(L + 0.04, 0.06, 0.36, 0.02), 0x77706a, M([cx, 0.66, cz], [0, -ang, 0]), 0.06));
  }
  const tim = new THREE.InstancedMesh(tileGeo, M_.tile, tiles.length);
  // slightly blue slate (#3e4651 family): convex rows lighter than the troughs, a little per-tile variation
  tiles.forEach((m, i) => { tim.setMatrixAt(i, m); tim.setColorAt(i, tmpC.set(0x4a5462).multiplyScalar(0.92 + r() * 0.16)); });
  // round 2: the cap no longer casts into the shadow map (the wall body already does); it only receives
  tim.castShadow = false; tim.receiveShadow = true; tim.name = 'tiles';
  const trm = new THREE.InstancedMesh(troughGeo, M_.tile, troughs.length);
  troughs.forEach((m, i) => { trm.setMatrixAt(i, m); trm.setColorAt(i, tmpC.set(0x7a8592).multiplyScalar(0.92 + r() * 0.14)); });
  trm.castShadow = false; trm.receiveShadow = true; trm.name = 'tileTroughs';
  const dim = new THREE.InstancedMesh(discGeo, M_.tile, discs.length);
  discs.forEach((m, i) => { dim.setMatrixAt(i, m); dim.setColorAt(i, tmpC.set(0x8a94a0)); });
  dim.name = 'tileEnds';
  out.push(tim, trm, dim);
  return { meshes: out, statics };
}

// Fix the sloped under-tile bands: build them directly instead (called inside buildWalls through statics).

function gateLeaf(width, height, dir) {
  // hinge at origin, leaf extends along +z * dir
  const parts = [];
  const r = rng(dir > 0 ? 31 : 32);
  const zc = (z) => z * dir;
  parts.push(part(roundedBox(0.05, height, 0.05, 0.015), 0x9a6a3e, M([0, height / 2 + 0.03, zc(0.03)])));
  parts.push(part(roundedBox(0.045, height - 0.04, 0.045, 0.014), 0x9a6a3e, M([0, height / 2 + 0.03, zc(width - 0.03)])));
  for (const y of [0.12, height * 0.55, height - 0.04]) parts.push(part(roundedBox(0.04, 0.04, width, 0.013), PAL.wood, M([0.01, y + 0.03, zc(width / 2)])));
  // diagonal brace
  const diag = Math.hypot(width - 0.06, height * 0.43);
  parts.push(part(roundedBox(0.035, 0.035, diag, 0.012), PAL.wood, M([0.012, 0.03 + (0.12 + height * 0.55) / 2, zc(width / 2)], [Math.atan2(height * 0.43, width - 0.06) * dir, 0, 0])));
  // twig lattice: slightly crooked thin sticks
  const twig = new THREE.CylinderGeometry(0.011, 0.014, 1, 5, 2);
  for (let k = 0; k < 9; k++) {
    const z = 0.07 + k * ((width - 0.12) / 8);
    const h = height - 0.02 + r() * 0.08;
    parts.push(part(twig, mix(0xa8804e, 0xc8a26a, r()), M([-0.02, 0.03 + h / 2, zc(z)], [(r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.06], [1, h, 1]), 0.12));
  }
  // rope ties
  const tie = new THREE.TorusGeometry(0.022, 0.008, 5, 10);
  for (let k = 0; k < 9; k += 2) for (const y of [0.15, height * 0.58]) {
    parts.push(part(tie, PAL.rope, M([0, y + 0.03, zc(0.07 + k * ((width - 0.12) / 8))], [0, 0, Math.PI / 2])));
  }
  return bakeAO(merge(parts), 0.25, 0, 0.2);
}

function buildGate() {
  const M_ = materials();
  const H = 0.62, W = 0.53;
  const gA = gateLeaf(W, H, 1), gB = gateLeaf(W, H, -1);
  const left = new THREE.Group(); left.position.set(-5.5, 0, -2.55);
  const right = new THREE.Group(); right.position.set(-5.5, 0, -1.45);
  const mA = new THREE.Mesh(tag(gA, 'wood'), M_.kit), mB = new THREE.Mesh(tag(gB, 'wood'), M_.kit);
  mA.castShadow = mB.castShadow = true;
  left.add(mA); right.add(mB);
  // gate posts and a little tiled lintel roof, raised well above the wall cap (0.86) so the entrance reads
  // from the game camera (review round 1)
  const statics = [];
  for (const z of [-2.6, -1.4]) {
    statics.push(part(roundedBox(0.13, 1.3, 0.13, 0.025), 0x6a4a30, M([-5.5, 0.65, z]), 0.08));
    statics.push(part(roundedBox(0.22, 0.09, 0.22, 0.02), 0x9a948a, M([-5.5, 0.045, z]), 0.08));
  }
  statics.push(part(roundedBox(0.11, 0.1, 1.46, 0.02), 0x8a5a34, M([-5.5, 1.26, -2.0]), 0.06));
  // lintel roof: two sloped tile planes plus ridge and curled ends, in the lighter weathered slate of the wall cap
  for (const sd of [1, -1]) statics.push(part(roundedBox(0.36, 0.03, 1.7, 0.012), 0x4a525e, M([-5.5 + sd * 0.15, 1.35, -2.0], [0, 0, -sd * 0.42]), 0.08));
  statics.push(part(roundedBox(0.09, 0.08, 1.74, 0.025), (x, y) => (y > 1.45 ? 0x9aa3ae : 0x56606c), M([-5.5, 1.43, -2.0]), 0.04));
  for (const z of [-2.87, -1.13]) statics.push(part(new THREE.SphereGeometry(0.05, 10, 6), 0x56606c, M([-5.5, 1.46, z]), 0));
  const pipe = new THREE.CylinderGeometry(0.032, 0.032, 0.36, 6, 1, true, 0, Math.PI);
  for (let k = 0; k < 16; k++) for (const sd of [1, -1]) {
    statics.push(part(pipe, k % 2 ? 0x6c7682 : 0x5d6672, M([-5.5 + sd * 0.15, 1.375, -2.77 + k * 0.103], [0, 0, Math.PI / 2 - sd * 0.42], 1), 0.06));
  }
  // a worn threshold stone where the path runs through the opening
  statics.push(part(roundedBox(0.42, 0.05, 1.0, 0.02), (x, y, z) => mix(0x9c9286, 0xbdb3a2, hash3(Math.round(x * 20), 0, Math.round(z * 20)) * 0.6 + 0.3), M([-5.5, 0.02, -2.0]), 0.06));
  // a carved 장승-like guardian post just inside the gate, so the eye finds the entrance
  {
    const post = MAP.scenery.find((q) => q.kind === 'post'), jx = post.x, jz = post.z;
    statics.push(part(taperTube([[jx, 0, jz], [jx + 0.01, 0.5, jz], [jx, 0.98, jz]], 0.085, 0.07, 10, 10), (x, y) => {
      if (y > 0.84) return 0x2a2420; // dark hat band
      if (y > 0.62 && y < 0.7) return 0x8a2a20; // red-brown eyebrow band
      return mix(0x8a6440, 0xa8835a, (y - 0.1) * 1.2);
    }, null, 0.08));
    statics.push(part(new THREE.CylinderGeometry(0.11, 0.09, 0.08, 10), 0x2a2420, M([jx, 1.0, jz])));
    // big eyes and a long nose facing the yard (+x)
    for (const dz of [-0.035, 0.035]) statics.push(part(new THREE.SphereGeometry(0.022, 8, 6), 0xf1e6cc, M([jx + 0.07, 0.74, jz + dz], [0, 0, 0], [0.5, 1, 1])));
    for (const dz of [-0.035, 0.035]) statics.push(part(new THREE.SphereGeometry(0.012, 6, 5), 0x1a1614, M([jx + 0.082, 0.74, jz + dz])));
    statics.push(part(roundedBox(0.04, 0.12, 0.035, 0.012), 0x9a7048, M([jx + 0.075, 0.66, jz])));
    statics.push(part(roundedBox(0.02, 0.012, 0.08, 0.005), 0x3a2018, M([jx + 0.074, 0.57, jz])));
    statics.push(part(roundedBox(0.2, 0.06, 0.2, 0.02), 0x9a948a, M([jx, 0.03, jz]), 0.08));
  }
  return { left, right, statics };
}

function buildPlatform() {
  const statics = [];
  const r = rng(41);
  const b = MAP.base;
  // review round 1: the goal object was a bare grey tray. Now a dark earthen core (so joints read dark), a slightly
  // inset footing that leaves a shadowed gap at the yard, 18 bevelled flagstones with jittered sizes, heights
  // and warm-grey to ochre tints, moss in a few joints, and a kerb of field stones along the edges.
  statics.push(bakeAO(part(roundedBox(1.16, 0.2, 2.66, 0.05, 3), 0x5e574c, M([4.9, 0.1, 1.95]), 0.1, 6), 0.12, 0, 0.45));
  const cols = 3, rows = 6, cw = 1.2 / cols, rh = 2.7 / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const w = cw - 0.035 - r() * 0.025, d = rh - 0.035 - r() * 0.03, h = 0.05 + r() * 0.025;
    const tint = r();
    const c = tint < 0.35 ? mix(0xb3a68e, 0xa08a66, r()) : tint < 0.8 ? mix(0xb2ada3, 0x9a958b, r()) : mix(0x9aa0a4, 0x8a9096, r());
    statics.push(part(roundedBox(w, h, d, 0.018), c, M([4.3 + cw * (i + 0.5) + (r() - 0.5) * 0.02, 0.2 + h / 2 - 0.005 + (r() - 0.5) * 0.008, 0.6 + rh * (j + 0.5) + (r() - 0.5) * 0.02], [(r() - 0.5) * 0.03, (r() - 0.5) * 0.05, (r() - 0.5) * 0.03]), 0.09, 12));
  }
  // moss tufts in a few joints
  for (let k = 0; k < 9; k++) {
    const i = 1 + Math.floor(r() * (cols - 1)), j = Math.floor(r() * rows);
    statics.push(part(lump(k, 6, 4), mix(0x5f7a34, 0x7d9442, r()), M([4.3 + cw * i, 0.205, 0.6 + rh * (j + r())], [0, r() * 3, 0], [0.03, 0.012, 0.05]), 0.1));
  }
  return { statics };
}

// Crock lathe profiles (three heights) and lids.
export function crockGeometry(H) {
  const prof = [
    [0.0, 0.0], [0.11, 0.0], [0.125, 0.02], [0.155, H * 0.12], [0.195, H * 0.42], [0.2, H * 0.52], [0.188, H * 0.68],
    [0.15, H * 0.84], [0.115, H * 0.92], [0.108, H * 0.95], [0.122, H * 0.97], [0.124, H], [0.112, H * 1.0 + 0.004],
    [0.1, H * 0.97], [0.098, H * 0.86], [0.0, H * 0.86],
  ];
  const g = lathe(prof, 24, 0.01, 2);
  return part(g, (x, y, z, nx, ny, nz) => {
    const rr = Math.hypot(x, z);
    if (rr < 0.101 && y > H * 0.85) return 0x140a06; // dark interior
    if (y < 0.03) return 0x7a4a2e; // unglazed foot
    if (y > H * 0.9) return PAL.lip;
    if (y > H * 0.66 && y < H * 0.72) return 0x5c3622; // shoulder band
    const t = y / H;
    return mix(0x3a2014, PAL.glaze, 0.5 + t * 0.6);
  }, null, 0.06, 14);
}
export function lidGeometry() {
  const prof = [[0, 0.12], [0.022, 0.12], [0.03, 0.11], [0.028, 0.095], [0.06, 0.088], [0.11, 0.06], [0.14, 0.03], [0.152, 0.008], [0.15, -0.004], [0.13, -0.008], [0.1, 0.0], [0, 0.0]];
  return part(lathe(prof, 20, 0.012, 2), (x, y) => (y > 0.09 ? 0x7a4a2e : y < 0.012 ? 0x2e1a10 : mix(PAL.glaze, PAL.lip, y / 0.09)), null, 0.05, 14);
}
export const CROCK_SLOTS = (() => {
  const out = [];
  const hs = [0.44, 0.52, 0.36, 0.44, 0.36, 0.52, 0.52, 0.44, 0.36, 0.44, 0.52, 0.36];
  let k = 0;
  for (let row = 0; row < 6; row++) for (let c = 0; c < 2; c++) {
    out.push({ x: 4.9 + (c === 0 ? -0.22 : 0.22), z: 1.95 + (row - 2.5) * 0.44, h: hs[k++], yaw: (row * 2 + c) * 1.3 });
  }
  // front-left first: z descending, then x ascending
  out.sort((a, b) => b.z - a.z || a.x - b.x);
  return out;
})();

function buildDrum() {
  const M_ = materials();
  const g = new THREE.Group();
  g.position.set(5.05, 0, 0.15);
  g.rotation.y = -0.55;
  const statics = [];
  // stand: two X-frames along the drum axis joined by stretchers
  const legGeo = roundedBox(0.06, 0.8, 0.06, 0.018);
  for (const x of [-0.36, 0.36]) {
    for (const s of [1, -1]) statics.push(part(legGeo, PAL.woodDark, M([x, 0.36, 0], [s * 0.42, 0, 0]), 0.06));
    statics.push(part(roundedBox(0.07, 0.06, 0.5, 0.02), PAL.wood, M([x, 0.04, 0]), 0.05));
    statics.push(part(new THREE.SphereGeometry(0.035, 10, 8), PAL.brass, M([x, 0.36, 0]), 0));
  }
  statics.push(part(roundedBox(0.72, 0.05, 0.05, 0.015), PAL.wood, M([0, 0.12, 0.18]), 0.05));
  statics.push(part(roundedBox(0.72, 0.05, 0.05, 0.015), PAL.wood, M([0, 0.12, -0.18]), 0.05));
  g.updateMatrix();
  const standGeo = bakeAO(merge(statics), 0.3);
  standGeo.applyMatrix4(g.matrix);
  // barrel pivot (for the squash) at its centre, axis along x
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.6, 0);
  g.add(barrel);
  const prof = [[0.295, -0.25], [0.315, -0.2], [0.34, -0.08], [0.345, 0], [0.34, 0.08], [0.315, 0.2], [0.295, 0.25]];
  const shellG = part(lathe(prof, 32, 0.01), (x, y, z) => {
    const a = Math.atan2(x, z);
    const stripe = Math.abs(y) > 0.215 ? 0x7a2420 : PAL.drum;
    return mix(stripe, 0x8a2a22, (Math.sin(a * 6) * 0.5 + 0.5) * 0.15);
  }, M([0, 0, 0], [0, 0, Math.PI / 2]), 0.05);
  const shell = new THREE.Mesh(shellG, M_.drumShell);
  shell.name = 'drumShell';
  shell.castShadow = true;
  barrel.add(shell);
  const hg = [];
  for (const s of [1, -1]) {
    const c = new THREE.CircleGeometry(0.3, 32);
    c.applyMatrix4(M([s * 0.252, 0, 0], [0, s * Math.PI / 2, 0]));
    hg.push(c.toNonIndexed());
  }
  const headGeo = new THREE.BufferGeometry();
  const hp = new Float32Array([...hg[0].attributes.position.array, ...hg[1].attributes.position.array]);
  const hn = new Float32Array([...hg[0].attributes.normal.array, ...hg[1].attributes.normal.array]);
  const hu = new Float32Array([...hg[0].attributes.uv.array, ...hg[1].attributes.uv.array]);
  headGeo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
  headGeo.setAttribute('normal', new THREE.BufferAttribute(hn, 3));
  headGeo.setAttribute('uv', new THREE.BufferAttribute(hu, 2));
  const heads = [new THREE.Mesh(headGeo, M_.drumHead)];
  barrel.add(heads[0]);
  // rims and tacks
  const rim = part(new THREE.TorusGeometry(0.3, 0.014, 6, 36), 0x5a2a20, M([0, 0, 0], [0, Math.PI / 2, 0]), 0);
  const rims = [part(rim, 0x5a2a20, M([0.245, 0, 0])), part(rim, 0x5a2a20, M([-0.245, 0, 0]))];
  const tackGeo = part(new THREE.SphereGeometry(0.014, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), PAL.brass, M([0, 0, 0], [0, 0, -Math.PI / 2]), 0);
  const tackParts = [];
  for (const s of [1, -1]) for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const m = new THREE.Matrix4().makeRotationX(a).multiply(M([s * 0.215, 0.31, 0], [0, 0, Math.PI / 2]));
    tackParts.push(part(new THREE.SphereGeometry(0.014, 8, 5), PAL.brass, m.multiply(M([0, 0, 0], [0, 0, 0], [1, 0.6, 1])), 0));
  }
  // rings round the barrel (brass hoops for hanging)
  for (const s of [1, -1]) tackParts.push(part(new THREE.TorusGeometry(0.035, 0.008, 6, 14), PAL.brass, M([s * 0.12, 0.345, 0], [0, 0, 0]), 0));
  barrel.add(new THREE.Mesh(kit([[rims, 'wood'], [tackParts, 'brass']]), M_.kit));
  // drumstick hanging from the frame on a cord
  const stickPivot = new THREE.Group();
  stickPivot.position.set(0.45, 0.72, 0.0);
  g.add(stickPivot);
  const stickG = merge([
    part(new THREE.CapsuleGeometry(0.018, 0.4, 4, 8), PAL.wood, M([0, -0.24, 0])),
    part(new THREE.SphereGeometry(0.045, 12, 10), 0xd8c6a0, M([0, -0.46, 0])),
    part(new THREE.TorusGeometry(0.02, 0.006, 5, 10), PAL.red, M([0, -0.02, 0], [Math.PI / 2, 0, 0])),
  ]);
  const stick = new THREE.Mesh(tag(stickG, 'wood'), M_.kit);
  stick.castShadow = true;
  stickPivot.add(stick);
  stickPivot.rotation.z = 0.25;
  return { group: g, barrel, heads, stickPivot, shell, standGeo };
}

function buildTree() {
  const M_ = materials();
  const g = new THREE.Group();
  g.position.set(4.8, 0, -3.05);
  const r = rng(51);
  const trunk = [];
  trunk.push(part(taperTube([[0, -0.05, 0], [0.05, 0.5, 0.02], [-0.06, 1.0, 0.05], [0.04, 1.45, 0.0]], 0.13, 0.06, 16, 9), 0x5a4030, null, 0.12, 20));
  const branches = [
    [[0.02, 1.0, 0.04], [0.35, 1.3, 0.15], [0.65, 1.45, 0.25]],
    [[-0.04, 1.1, 0.04], [-0.4, 1.4, 0.2], [-0.6, 1.55, 0.35]],
    [[0.03, 1.35, 0.0], [0.15, 1.7, -0.15], [0.1, 1.95, -0.1]],
  ];
  for (const b of branches) trunk.push(part(taperTube(b, 0.055, 0.025, 10, 6), 0x5e4434, null, 0.1, 20));
  // root flare
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    trunk.push(part(taperTube([[0, 0.25, 0], [Math.cos(a) * 0.14, 0.06, Math.sin(a) * 0.14], [Math.cos(a) * 0.26, -0.02, Math.sin(a) * 0.26]], 0.06, 0.02, 6, 6), 0x54392a, null, 0.1));
  }
  const trunkGeo = bakeAO(merge(trunk), 0.4, 0, 0.3);
  trunkGeo.translate(4.8, 0, -3.05);
  // canopy (review round 1): four large silhouette masses instead of many small balls. The sunlit top is
  // warm ochre, the underside and the core are a deep cool red-brown, and loose leaf cards form the outer shell.
  const clumps = [];
  const C = [[0.42, 1.62, 0.22, 0.6], [-0.48, 1.72, 0.26, 0.56], [0.02, 2.12, -0.12, 0.66], [-0.02, 1.62, 0.52, 0.44]];
  const centre = [0, 1.85, 0.12];
  const bumpy = (s0) => (px, py, pz) => {
    const l = Math.hypot(px, py, pz) || 1;
    const k = 0.13 * Math.sin(px * 4.2 + s0) * Math.sin(py * 3.6 + s0 * 2) * Math.sin(pz * 4.6 + s0 * 3) + 0.07 * Math.sin(px * 8 + s0) * Math.sin(py * 7 + pz * 6 + s0);
    return [px / l * k, py / l * k * 0.8, pz / l * k];
  };
  const leafCol = (tint) => (px, py, pz, nx, ny) => {
    const core = Math.min(1, Math.hypot(px - centre[0], (py - centre[1]) * 1.2, pz - centre[2]) / 0.85);
    const lit = Math.max(0, Math.min(1, 0.32 + ny * 0.72 + nz05(pz) - (py < 1.45 ? 0.3 : 0)));
    const n = (hash3(Math.round(px * 9), Math.round(py * 9), Math.round(pz * 9)) - 0.5) * 0.16;
    const c = mix(0x431810, 0x94401c, lit * 1.6 + n).lerp(_c2.set(0xd6a044), Math.max(0, lit - 0.58) * 1.9 + n);
    return c.multiplyScalar((0.5 + core * 0.55) * tint);
  };
  const nz05 = (pz) => (pz - centre[2]) * 0.25; // the camera side catches a little more light
  C.forEach(([x, y, z, s0], i) => {
    clumps.push(part(displace(new THREE.SphereGeometry(0.5, 18, 12), bumpy(i * 1.9)), leafCol([1, 0.95, 1.04, 0.98][i]), M([x, y, z], [r(), r(), r()], [s0 * 2.1, s0 * 1.75, s0 * 2]), 0.0));
  });
  const canopyMat = swayMaterial(M_.leaf, 0.035, 1.3, 1.1, 'canopy');
  canopyMat.bumpScale = 0.7; // the old 1.6 read as breadcrumbs
  const canopyGeo = merge(clumps);
  {
    // planar projection seen from the camera side: no pinched poles, leaves stay a similar size everywhere
    const P = canopyGeo.attributes.position.array, UV = canopyGeo.attributes.uv.array;
    for (let i = 0; i < P.length / 3; i++) { UV[i * 2] = (P[i * 3] + P[i * 3 + 2] * 0.45) * 0.8; UV[i * 2 + 1] = (P[i * 3 + 1] - P[i * 3 + 2] * 0.7) * 0.8; }
  }
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.name = 'canopy';
  canopy.castShadow = true; canopy.receiveShadow = true;
  g.add(canopy);
  // loose leaves standing out of every clump: they break the smooth blob outline and mix in yellow, red and olive
  {
    const leafG = new THREE.BufferGeometry();
    // base, left, tip, right and a raised crease point: four triangles
    leafG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -0.03, 0.045, 0, 0, 0.1, 0, 0.03, 0.045, 0, 0, 0.05, 0.012], 3));
    leafG.setIndex([0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]);
    leafG.computeVertexNormals();
    const cols = [0xe0a040, 0xc8762a, 0xd4552a, 0xe8c050, 0xb8582a, 0x9a8a3a, 0xe07a30];
    const up = new V3(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    const leaves = [];
    C.forEach(([x, y, z, s0], ci) => {
      const fam = [[0xe0a040, 0xe8c050, 0xc8762a], [0xd4552a, 0xb8582a, 0xe07a30], [0xe0a040, 0xc8762a, 0x9a8a3a]][ci % 3];
      for (let k = 0; k < 140; k++) {
        const a = r() * Math.PI * 2, e = -0.5 + r() * 1.9;
        const n = new V3(Math.cos(a) * Math.cos(e), Math.sin(e) * 0.85, Math.sin(a) * Math.cos(e));
        const pos = new V3(x, y, z).addScaledVector(n, s0 * (0.92 + r() * 0.16)); // on and just outside the mass
        const tng = new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(r() - 0.5);
        const d = n.clone().multiplyScalar(0.75).add(tng).add(new V3(0, -0.25, 0)).normalize();
        q.setFromUnitVectors(up, d);
        q2.setFromAxisAngle(d, r() * Math.PI);
        q.premultiply(q2);
        const sc = 1.3 + r() * 0.7;
        const c = r() < 0.7 ? fam[Math.floor(r() * 3)] : cols[Math.floor(r() * cols.length)];
        const shade = n.y < -0.1 ? 0.5 : n.y < 0.3 ? 0.25 : 0; // leaves under the mass sit in its shade
        leaves.push(part(leafG, (px, py) => mix(c, 0x3a140c, shade), new THREE.Matrix4().compose(pos, q, new V3(sc, sc, sc)), 0.08));
      }
    });
    const lm = swayMaterial(M_.leaf, 0.035, 1.3, 1.1, 'canopyLeaves');
    lm.map = null; lm.bumpMap = null; lm.side = THREE.DoubleSide;
    const leafMesh = new THREE.Mesh(merge(leaves), lm);
    leafMesh.name = 'canopyLeaves';
    leafMesh.castShadow = true;
    g.add(leafMesh);
  }
  // persimmons with calyx caps
  const fruit = [];
  for (let k = 0; k < 14; k++) {
    const c = C[k % C.length];
    // mostly on the camera side and the flanks, where they read against the darker leaves
    const a = (k / 14) * Math.PI * 2.6 + r() * 0.6 + 0.2, e = -0.45 + r() * 0.85;
    const rad = c[3] * 1.02;
    const p = [c[0] + Math.cos(a) * Math.cos(e) * rad * 1.05, c[1] + Math.sin(e) * rad * 0.85, c[2] + Math.abs(Math.sin(a)) * Math.cos(e) * rad];
    fruit.push(part(new THREE.SphereGeometry(0.082, 12, 8), (x, y, z, nx, ny) => mix(0xe0500e, 0xff8a1e, 0.45 + ny * 0.55), M(p, [0, 0, 0], [1, 0.86, 1]), 0.03));
    fruit.push(part(new THREE.ConeGeometry(0.05, 0.022, 5), 0x24301a, M([p[0], p[1] + 0.07, p[2]]), 0));
    fruit.push(part(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 4), 0x3a2a1e, M([p[0], p[1] + 0.1, p[2]]), 0));
  }
  // a few bare twig tips poking out of the leaf masses
  for (let k = 0; k < 7; k++) {
    const c = C[k % C.length];
    const a = r() * Math.PI * 2, e = 0.1 + r() * 0.7;
    const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
    const p0 = [c[0] + d[0] * c[3] * 0.7, c[1] + d[1] * c[3] * 0.7, c[2] + d[2] * c[3] * 0.7];
    const p1 = [c[0] + d[0] * c[3] * 1.22, c[1] + d[1] * c[3] * 1.18 + 0.04, c[2] + d[2] * c[3] * 1.22];
    fruit.push(part(taperTube([p0, [(p0[0] + p1[0]) / 2 + 0.03, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2], p1], 0.014, 0.004, 6, 4), 0x4a3426, null, 0.05));
  }
  const fruitMesh = new THREE.Mesh(merge(fruit), swayMaterial(M_.fruit, 0.035, 1.3, 1.1, 'fruit'));
  fruitMesh.castShadow = true; fruitMesh.name = 'fruit';
  g.add(fruitMesh);
  return { group: g, canopy, trunkGeo };
}

function lanternBody() {
  // 청사초롱: red upper half, blue lower half, dark caps, a hook and a tassel
  const prof = [[0, -0.15], [0.05, -0.15], [0.075, -0.135], [0.09, -0.1], [0.095, 0.0], [0.09, 0.1], [0.075, 0.135], [0.05, 0.15], [0, 0.15]];
  const ribbed = displace(lathe(prof, 32, 0.01), (x, y, z) => { const a = Math.atan2(x, z), k = Math.pow(Math.abs(Math.cos(a * 4)), 12) * 0.08; return [x * k, 0, z * k]; });
  const body = part(ribbed, (x, y, z) => {
    const a = Math.atan2(x, z);
    const rib = Math.pow(Math.abs(Math.cos(a * 4)), 12) > 0.5;
    if (rib) return 0x3a2418;
    return y > 0.004 ? PAL.red : y < -0.004 ? PAL.blue : 0xf0e0c0;
  }, null, 0.03);
  const caps = merge([
    part(new THREE.CylinderGeometry(0.055, 0.06, 0.03, 12), 0x2a1e18, M([0, 0.16, 0])),
    part(new THREE.CylinderGeometry(0.06, 0.055, 0.03, 12), 0x2a1e18, M([0, -0.16, 0])),
    part(new THREE.CylinderGeometry(0.006, 0.006, 0.08, 4), 0x2a1e18, M([0, 0.21, 0])),
    part(new THREE.ConeGeometry(0.022, 0.12, 6), PAL.red, M([0, -0.24, 0], [Math.PI, 0, 0])),
  ]);
  return { body, caps };
}

function buildLanterns() {
  const M_ = materials();
  const { body, caps } = lanternBody();
  const statics = [], bodies = [], pivots = [];
  for (const s of MAP.scenery.filter((q) => q.kind === 'lantern')) {
    statics.push(part(roundedBox(0.07, 1.12, 0.07, 0.018), PAL.woodDark, M([s.x, 0.56, s.z]), 0.06));
    statics.push(part(roundedBox(0.16, 0.06, 0.16, 0.02), 0x8f8a82, M([s.x, 0.03, s.z]), 0.08));
    statics.push(part(roundedBox(0.26, 0.04, 0.04, 0.012), PAL.wood, M([s.x + 0.1, 1.08, s.z])));
    statics.push(part(new THREE.TorusGeometry(0.012, 0.004, 4, 8), 0x2a1e18, M([s.x + 0.2, 1.05, s.z])));
    pivots.push({ x: s.x + 0.2, y: 1.05, z: s.z });
  }
  const postGeo = bakeAO(merge(statics), 0.3);
  const lg = kit([[body, 'glow'], [caps, 'matte']]);
  lg.translate(0, -0.25, 0);
  const groups = pivots.map((p) => {
    const gg = new THREE.Group(); gg.position.set(p.x, p.y, p.z);
    const b = new THREE.Mesh(lg, M_.lantern);
    b.castShadow = true;
    gg.add(b);
    return gg;
  });
  return { postGeo, groups, pivots };
}

function buildWell() {
  const s = MAP.scenery.find((q) => q.kind === 'well');
  const parts = [];
  const prof = [[0.2, 0.32], [0.3, 0.32], [0.33, 0.28], [0.34, 0.02], [0.32, 0], [0.2, 0], [0.2, 0.3]];
  const ring = displace(lathe(prof, 28, 0.02), (x, y, z) => { const k = (hash3(Math.round(Math.atan2(x, z) * 4), Math.round(y * 8), 0) - 0.5) * 0.04; return [x * k, 0, z * k]; });
  parts.push(part(ring, (x, y, z) => {
    const a = Math.atan2(x, z), band = Math.floor(y / 0.08);
    const k = hash3(Math.floor(a * 3 + band * 0.5), band, 1);
    return mix(0x8a8f96, 0xb3b6b8, k);
  }, M([s.x, 0, s.z]), 0.05));
  parts.push(part(new THREE.CircleGeometry(0.2, 20), 0x1c2a2e, M([s.x, 0.2, s.z], [-Math.PI / 2, 0, 0]), 0));
  // a low apron of flat stones so the well sits on the yard
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.2, d = 0.4 + (k % 2) * 0.03;
    parts.push(part(lump(k, 6, 4), mix(0x8a8478, 0xb0aba0, hash3(k, 2, 3)), M([s.x + Math.cos(a) * d, 0.012, s.z + Math.sin(a) * d], [0, a, 0], [0.085, 0.03, 0.06]), 0.06));
  }
  // plank lid over half the well, three planks with nails
  for (let k = 0; k < 3; k++) parts.push(part(roundedBox(0.7, 0.035, 0.12, 0.012), mix(PAL.wood, 0x9a6a3e, k * 0.4), M([s.x, 0.345, s.z - 0.08 + k * 0.125], [0, 0.03 * (k - 1), 0]), 0.1));
  parts.push(part(roundedBox(0.05, 0.03, 0.42, 0.01), PAL.woodDark, M([s.x - 0.25, 0.375, s.z + 0.04])));
  parts.push(part(roundedBox(0.05, 0.03, 0.42, 0.01), PAL.woodDark, M([s.x + 0.25, 0.375, s.z + 0.04])));
  // bucket
  const bprof = [[0, 0], [0.075, 0], [0.09, 0.16], [0.08, 0.16], [0.07, 0.02], [0, 0.02]];
  parts.push(part(lathe(bprof, 14, 0.006), (x, y) => (Math.abs(y - 0.04) < 0.012 || Math.abs(y - 0.13) < 0.012 ? 0x3a3a3a : PAL.wood), M([s.x + 0.4, 0, s.z - 0.2]), 0.08));
  parts.push(part(new THREE.TorusGeometry(0.085, 0.005, 4, 16, Math.PI), 0x3a3a3a, M([s.x + 0.4, 0.16, s.z - 0.2])));
  return bakeAO(merge(parts), 0.25);
}

export function matGeometry() {
  // a low dome (centre 0.02 above the rim) with a rolled rim that catches the key light (review round 2)
  const prof = [[0, 0.07], [0.12, 0.069], [0.24, 0.065], [0.33, 0.058], [0.375, 0.052], [0.4, 0.04], [0.41, 0.022], [0.405, 0.006], [0.39, 0.0], [0, 0.0]];
  const g = part(lathe(prof, 40, 0.012, 2), (x, y) => (y > 0.045 ? 0xffffff : y > 0.012 ? 0xf2dfb4 : 0xb89a6a), null, 0.0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.84 + 0.5, pos.getZ(i) / 0.84 + 0.5);
  return g;
}

// Instanced grass tufts: bent blades, dark base, light tips.
function tuftGeometry() {
  const r = rng(61);
  const pos = [], colA = [];
  const base = col(0x6f8a3c), tip = col(0xd6d488), mid = col(PAL.grass);
  for (let b = 0; b < 7; b++) {
    const a = (b / 7) * Math.PI * 2 + r() * 0.6, lean = 0.05 + r() * 0.07, h = 0.11 + r() * 0.08, w = 0.012 + r() * 0.006;
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = -dz, pz = dx; // blade width direction
    const segs = 3;
    const pts = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, ww = w * (1 - t * 0.9);
      const off = lean * t * t;
      pts.push([[dx * off + px * ww + dx * 0.01, h * t, dz * off + pz * ww + dz * 0.01], [dx * off - px * ww + dx * 0.01, h * t, dz * off - pz * ww + dz * 0.01], t]);
    }
    for (let k = 0; k < segs; k++) {
      const [a0, a1, t0] = pts[k], [b0, b1, t1] = pts[k + 1];
      const c0 = base.clone().lerp(mid, t0 * 1.4).lerp(tip, Math.max(0, t0 - 0.5)), c1 = base.clone().lerp(mid, t1 * 1.4).lerp(tip, Math.max(0, t1 - 0.5));
      // the last segment ends in a point: one triangle instead of two
      const tipTri = k === segs - 1;
      const bm = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2, (b0[2] + b1[2]) / 2];
      const tris = tipTri ? [[a0, c0], [a1, c0], [bm, c1]] : [[a0, c0], [a1, c0], [b0, c1], [b0, c1], [a1, c0], [b1, c1]];
      for (const [p, c] of tris) { pos.push(...p); colA.push(c.r, c.g, c.b); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colA), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.computeVertexNormals();
  // point normals up-ish so the blades light like a soft mass
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) { n.setXYZ(i, n.getX(i) * 0.3, 0.9, n.getZ(i) * 0.3); }
  n.normalize?.();
  return g;
}

export function grassPositions(max) {
  const r = rng(71);
  const out = [];
  let guard = 0;
  while (out.length < max && guard++ < 20000) {
    // bias toward the walls and corners, keep the playfield readable
    let x, z;
    const m = r();
    if (m < 0.35) { x = -5.25 + r() * 10.9; z = -3.48 + r() * 0.5; }
    else if (m < 0.55) { x = -5.28 + r() * 0.55; z = -3.4 + r() * 7.1; }
    else if (m < 0.7) { x = -5.6 + r() * 11.2; z = 3.45 + r() * 0.35; }
    else { x = -5.5 + r() * 11; z = -3.4 + r() * 7.2; }
    if (onPathOrMat(x, z, 0.3)) continue;
    if (x > 5.62 || z > 3.78 || x < -5.62) continue;
    out.push([x, z, r() * Math.PI * 2, 0.7 + r() * 0.6]);
  }
  return out;
}

function buildPebbles() {
  const r = rng(81);
  const geo = lump(4, 6, 4); // smooth jittered stone, like the wall stones (was a flat-shaded icosahedron)
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  const list = [];
  // platform edge pebbles
  for (let k = 0; k < 30; k++) {
    const t = k / 30;
    const per = 2 * (1.2 + 2.7);
    let d = t * per, x, z;
    if (d < 1.2) { x = 4.3 + d; z = 0.55; } else if (d < 3.9) { x = 5.55; z = 0.6 + (d - 1.2); } else if (d < 5.1) { x = 5.5 - (d - 3.9); z = 3.35; } else { x = 4.25; z = 3.3 - (d - 5.1); }
    if (x > 5.5 && z < 0.6) continue;
    list.push([x + (r() - 0.5) * 0.05, z + (r() - 0.5) * 0.05, 0.045 + r() * 0.03]); // a kerb of field stones
  }
  // scattered
  for (let k = 0; k < 45; k++) {
    const x = -5.5 + r() * 11, z = -3.45 + r() * 7.2;
    if (onPathOrMat(x, z, 0.12)) continue;
    list.push([x, z, 0.02 + r() * 0.035]);
  }
  const im = new THREE.InstancedMesh(geo, materials().stone, list.length);
  const c = new THREE.Color();
  list.forEach(([x, z, s], i) => {
    im.setMatrixAt(i, M([x, s * 0.3, z], [r(), r() * 6, r()], [s, s * 0.6, s * 1.1]));
    im.setColorAt(i, c.set(PAL.stones[i % 4]).lerp(_c2.set(i % 3 ? 0xa8946e : 0x8c96a0), 0.35).multiplyScalar(0.85 + r() * 0.2));
  });
  im.receiveShadow = true; im.name = 'pebbles';
  return im;
}

// Everything static in the yard. Returns meshes to add and handles the view animates.
export function buildScenery() {
  const M_ = materials();
  const out = { meshes: [] };
  const slab = buildSlab();
  out.meshes.push(slab.slab);
  const walls = buildWalls();
  out.meshes.push(...walls.meshes);
  const gate = buildGate();
  const platform = buildPlatform();
  out.gate = gate;
  out.meshes.push(gate.left, gate.right);
  out.drum = buildDrum();
  out.meshes.push(out.drum.group);
  out.tree = buildTree();
  out.meshes.push(out.tree.group);
  out.lanterns = buildLanterns();
  out.meshes.push(...out.lanterns.groups);
  // every static piece of the yard in one kit mesh
  const statGeo = kit([
    [bakeAO(merge([...walls.statics, ...platform.statics]), 0.25), 'stone'],
    [bakeAO(merge(gate.statics), 0.25), 'wood'],
    [slab.strata, 'matte'],
    [out.drum.standGeo, 'wood'], [out.tree.trunkGeo, 'wood'], [out.lanterns.postGeo, 'wood'], [buildWell(), 'stone'],
  ]);
  const stat = new THREE.Mesh(statGeo, M_.kit);
  stat.castShadow = true; stat.receiveShadow = true; stat.name = 'yardStatic';
  out.meshes.push(stat);
  out.meshes.push(buildPebbles());
  // crocks: one instanced mesh per height, lids instanced
  const heights = [0.36, 0.44, 0.52];
  out.crockMeshes = heights.map((h) => {
    const im = new THREE.InstancedMesh(crockGeometry(h), M_.glaze, 12);
    im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false;
    return im;
  });
  out.meshes.push(...out.crockMeshes);
  out.lids = new THREE.InstancedMesh(lidGeometry(), M_.glaze, 12);
  out.lids.castShadow = true; out.lids.frustumCulled = false;
  out.meshes.push(out.lids);
  // mats
  out.mats = new THREE.InstancedMesh(matGeometry(), M_.weave, 10);
  MAP.mats.forEach((m, i) => out.mats.setMatrixAt(i, M([m.x, 0.0, m.z], [0, i * 0.7, 0])));
  out.mats.receiveShadow = true;
  out.meshes.push(out.mats);
  // grass (count set by quality tier)
  // double-sided blades keep their up-facing normals on the back face too (three flips them by default, which turned
  // every back-facing blade black)
  const grassBase = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  grassBase.userData.hook = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  const grassMat = swayMaterial(grassBase, 2.2, 0, 1.6, 'grass');
  const gp = grassPositions(200);
  out.grass = new THREE.InstancedMesh(tuftGeometry(), grassMat, gp.length);
  // autumn mix: most tufts green, some turning straw yellow or rusty
  const gc = new THREE.Color(), gr = rng(63);
  gp.forEach(([x, z, a, s], i) => {
    out.grass.setMatrixAt(i, M([x, 0, z], [0, a, 0], [s, s * (0.8 + (i % 5) * 0.08), s]));
    const v = gr();
    gc.set(v < 0.6 ? 0xffffff : v < 0.85 ? 0xf2d9a0 : 0xe8b890).multiplyScalar(0.95 + gr() * 0.15);
    out.grass.setColorAt(i, gc);
  });
  out.grass.receiveShadow = true; out.grass.frustumCulled = false;
  out.meshes.push(out.grass);
  return out;
}

// ------------------------------------------------------------------ guardians
// Each kit is a Group with named children the view animates. Built once per kind and level, then cloned.
function meshOf(geo, mat, name, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name || '';
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

// Straw cape shell with vertical ridges and a jagged hem.
function strawShell(yTop, yBot, rTop, rBot, seed, tipDark = 0.45, segs = 30, base = PAL.straw) {
  const prof = [[rTop, yTop + 0.01], [rTop + 0.01, yTop], [rBot, yBot], [rBot - 0.025, yBot + 0.01], [rTop - 0.015, yTop - 0.01]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const gg = g.toNonIndexed();
  const p = gg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z);
    const q = Math.round((a + Math.PI) / (Math.PI * 2) * segs) % segs;
    const t = (yTop - y) / (yTop - yBot);
    const ridge = 1 + (Math.sin(a * 22) * 0.06 + Math.sin(a * 53 + seed) * 0.03) * (0.3 + t);
    const hem = t > 0.88 ? (hash3(q, seed, 3) - 0.25) * 0.11 : 0;
    p.setXYZ(i, x * ridge, y - hem, z * ridge);
  }
  gg.computeVertexNormals();
  return part(gg, (x, y, z) => {
    const t = (yTop - y) / (yTop - yBot);
    // weathered tips, a shadow band where the layer above overlaps, and strong per-strand streaks
    const strand = 0.8 + 0.32 * hash3(Math.round(Math.atan2(x, z) * 40), 0, seed);
    return mix(base, 0x6e5024, Math.max(0, t - 0.45) * tipDark * 2.2).multiplyScalar(strand * (t < 0.12 ? 0.72 + t * 2.3 : 1));
  }, null, 0.06, 30);
}

function slingshotGeo(x, y, z, scale = 1.5) {
  const pr = [];
  const wood = 0x7a4e2c;
  pr.push(part(new THREE.CylinderGeometry(0.014, 0.016, 0.1, 7), wood, M([0, -0.05, 0])));
  pr.push(part(new THREE.CylinderGeometry(0.011, 0.013, 0.08, 7), wood, M([-0.025, 0.03, 0], [0, 0, 0.55])));
  pr.push(part(new THREE.CylinderGeometry(0.011, 0.013, 0.08, 7), wood, M([0.025, 0.03, 0], [0, 0, -0.55])));
  pr.push(part(new THREE.SphereGeometry(0.016, 7, 6), wood, M([0, 0, 0])));
  pr.push(part(new THREE.TorusGeometry(0.016, 0.005, 4, 8), PAL.red, M([0, -0.03, 0], [Math.PI / 2, 0, 0])));
  const m = M([x, y, z], [0, 0, 0], scale);
  for (const g of pr) g.applyMatrix4(m);
  return pr;
}

function buildSling(level) {
  const M_ = materials();
  const root = new THREE.Group();
  const body = new THREE.Group(); body.name = 'body';
  root.add(body);
  const lean = new THREE.Group(); lean.name = 'lean';
  body.add(lean);
  const wood = [], straw = [], cloth = [];
  const hem = level === 3 ? 0.1 : 0.17;
  // stake base with stones and a straw binding (static, not yawing)
  const base = [];
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.4;
    base.push(part(new THREE.IcosahedronGeometry(0.05, 0), PAL.stones[k], M([Math.cos(a) * 0.08, 0.035, Math.sin(a) * 0.08], [k, k * 2, 0], [1, 0.7, 1.2]), 0.08));
  }
  base.push(part(new THREE.CylinderGeometry(0.04, 0.045, 0.12, 9), PAL.woodDark, M([0, 0.08, 0])));
  // post and crossbar
  wood.push(part(new THREE.CylinderGeometry(0.028, 0.034, 0.66, 9), PAL.wood, M([0, 0.38, 0]), 0.1, 30));
  wood.push(part(new THREE.CylinderGeometry(0.022, 0.024, 0.62, 8), PAL.wood, M([0, 0.5, 0], [0, 0, Math.PI / 2 + 0.04]), 0.1, 30));
  for (const y of [0.2, 0.3]) wood.push(part(new THREE.TorusGeometry(0.035, 0.008, 5, 12), PAL.rope, M([0, y, 0], [Math.PI / 2, 0, 0])));
  // sleeves with straw tufts at the cuffs
  for (const s of [1, -1]) {
    cloth.push(part(new THREE.CylinderGeometry(0.05, 0.062, 0.13, 10, 1), 0xa89270, M([s * 0.24, 0.5, 0], [0, 0, s * Math.PI / 2]), 0.1));
    for (let k = 0; k < 5; k++) straw.push(part(new THREE.ConeGeometry(0.012, 0.07, 4), PAL.straw, M([s * 0.32, 0.5 + (k - 2) * 0.016, (k % 2 - 0.5) * 0.03], [0, 0, -s * (Math.PI / 2 - (k - 2) * 0.25)])));
  }
  // capes
  straw.push(strawShell(0.6, hem, 0.06, level === 3 ? 0.27 : 0.24, 1, 0.7, 34, 0xb8903e));
  straw.push(strawShell(0.62, 0.32, 0.055, 0.215, 2, 0.55, 32, PAL.strawDark));
  straw.push(strawShell(0.64, 0.46, 0.05, 0.17, 3, 0.4, 28, 0xe2c272));
  if (level >= 2) {
    // indigo patch on the front of the cape with stitches
    cloth.push(part(roundedBox(0.09, 0.08, 0.012, 0.004), PAL.indigo, M([0.06, 0.3, 0.205], [-0.36, 0.25, 0.1]), 0.05));
    for (let k = 0; k < 4; k++) cloth.push(part(roundedBox(0.012, 0.004, 0.004, 0.0015), 0xf1e6cc, M([0.03 + k * 0.022, 0.338, 0.198], [-0.36, 0.25, 0]), 0));
  }
  // neck rope (L1); from L2 a teal neckerchief with a knot and two tails, readable from the wide camera
  if (level === 1) straw.push(part(new THREE.TorusGeometry(0.06, 0.014, 6, 14), PAL.rope, M([0, 0.61, 0], [Math.PI / 2, 0, 0])));
  else {
    const sc = level === 3 ? 0x1f7a70 : PAL.teal;
    cloth.push(part(new THREE.TorusGeometry(0.07, 0.026, 8, 20), sc, M([0, 0.6, 0], [Math.PI / 2, 0, 0], [1, 1, 0.8]), 0.06));
    cloth.push(part(new THREE.SphereGeometry(0.03, 10, 8), sc, M([0.03, 0.585, 0.075], [0, 0, 0], [1.1, 0.9, 0.8]), 0.05));
    for (const s of [1, -1]) {
      const tl = new THREE.SphereGeometry(1, 10, 8);
      tl.scale(0.028, 0.075, 0.01);
      cloth.push(part(tl, sc, M([0.03 + s * 0.022, 0.52, 0.09], [0.25, 0, s * 0.3]), 0.06));
    }
    if (level === 3) for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      cloth.push(part(new THREE.SphereGeometry(0.008, 5, 4), PAL.gold, M([Math.sin(a) * 0.092, 0.585, Math.cos(a) * 0.075])));
    }
  }
  // slingshot in the right hand
  wood.push(...slingshotGeo(0.31, 0.56, 0.06));
  if (level >= 2) {
    // second arm holds a pebble pouch
    cloth.push(part(new THREE.SphereGeometry(0.055, 10, 8), 0x8a6a48, M([-0.33, 0.44, 0.04], [0, 0, 0], [1, 1.15, 1]), 0.1));
    cloth.push(part(new THREE.TorusGeometry(0.03, 0.007, 4, 10), PAL.red, M([-0.33, 0.5, 0.04], [Math.PI / 2, 0, 0])));
    cloth.push(part(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 4), 0x5a4030, M([-0.33, 0.52, 0.04])));
  }
  // hat (삿갓) with woven rings and cord bands, on its own pivot so the startled tell can tip it
  const hatParts = [];
  const hatProf = [[0, 0.1], [0.03, 0.095], [0.1, 0.055], [0.215, 0.0], [0.218, -0.012], [0.2, -0.012], [0.09, 0.035], [0, 0.06]];
  hatParts.push(part(lathe(hatProf, 32, 0.008), (x, y, z) => {
    const r = Math.hypot(x, z), a = Math.atan2(x, z);
    const ring = Math.sin(r * 160) > 0 ? 1 : 0.86;
    const spoke = Math.sin(a * 24) > 0.85 ? 0.82 : 1;
    return mix(0xd9b66a, 0xa8823e, y < 0.0 ? 0.6 : 0.15).multiplyScalar(ring * spoke);
  }, null, 0.04));
  const bands = [[0.06, level === 3 ? PAL.gold : PAL.red]];
  if (level >= 2) bands.push([0.035, level === 3 ? PAL.red : PAL.teal]);
  for (const [y, c] of bands) {
    // radius of the hat surface at height y (outer slope between r 0.1 at 0.055 and 0.235 at 0)
    const rr = y >= 0.055 ? 0.1 - (y - 0.055) * 1.75 : 0.1 + (0.055 - y) * (0.115 / 0.055);
    hatParts.push(part(new THREE.TorusGeometry(rr + 0.002, level >= 2 ? 0.014 : 0.015, 5, 24), c, M([0, y + 0.004, 0], [Math.PI / 2, 0, 0])));
  }
  // hat knob: plain wood at L1, a teal knob at L2, gold at L3 (the cue the top-down camera sees)
  // L1 wears a red knob over its red band: one saturated accent that reads from above on tan ground (review round 1)
  hatParts.push(part(new THREE.SphereGeometry(level >= 2 ? 0.026 : 0.024, 10, 8), level === 3 ? PAL.gold : level === 2 ? PAL.teal : PAL.red, M([0, 0.105, 0])));
  for (const s of [1, -1]) hatParts.push(part(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 4), PAL.red, M([s * 0.1, -0.075, 0.02], [0, 0, s * 0.25])));
  const hatG = new THREE.Group(); hatG.name = 'hat'; hatG.position.set(0, 0.8, -0.02); hatG.rotation.x = -0.3;
  hatG.add(meshOf(kit([[hatParts, 'matte']]), M_.kit, 'hatMesh'));
  if (level === 3) {
    // pennant pole on the back
    wood.push(part(new THREE.CylinderGeometry(0.012, 0.014, 0.62, 6), PAL.woodDark, M([-0.05, 0.75, -0.17], [0.12, 0, -0.08])));
    wood.push(part(new THREE.SphereGeometry(0.02, 8, 6), PAL.gold, M([-0.075, 1.06, -0.21])));
    // gold studs round the cape hem
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      cloth.push(part(new THREE.SphereGeometry(0.012, 6, 5), PAL.gold, M([Math.sin(a) * 0.255, 0.2, Math.cos(a) * 0.255])));
    }
  }
  lean.add(meshOf(kit([[bakeAO(merge(base), 0.12), 'stone'], [bakeAO(merge(wood), 0.3), 'wood'], [straw, 'matte'], [cloth, 'cloth']]), M_.kit, 'bodyMesh'));
  const head = meshOf(new THREE.SphereGeometry(0.135, 22, 16), M_.face, 'head');
  head.position.set(0, 0.7, 0);
  lean.add(head);
  lean.add(hatG);
  // band: drawn back on fire
  const band = new THREE.Group(); band.name = 'band'; band.position.set(0.31, 0.6, 0.06); band.scale.setScalar(1.5);
  const bandGeo = merge([
    part(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 4), 0x3a2a22, M([-0.022, 0, -0.025], [Math.PI / 2, 0, 0.4])),
    part(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 4), 0x3a2a22, M([0.022, 0, -0.025], [Math.PI / 2, 0, -0.4])),
    part(roundedBox(0.03, 0.02, 0.012, 0.004), 0x6a4a30, M([0, 0, -0.05])),
    part(new THREE.SphereGeometry(0.014, 7, 5), 0x9a948c, M([0, 0, -0.058])),
  ]);
  band.add(meshOf(tag(bandGeo, 'matte'), M_.kit, 'bandMesh', false));
  lean.add(band);
  if (level === 3) {
    const flag = new THREE.PlaneGeometry(0.2, 0.12, 8, 2);
    flag.translate(0.1, 0, 0);
    const fg = part(flag, (x, y) => (y > 0 ? PAL.red : PAL.blue), null, 0.03);
    const fm = meshOf(tag(fg, 'cloth'), FLAG_MAT(), 'flag', true);
    fm.position.set(-0.07, 0.98, -0.2);
    lean.add(fm);
  }
  root.userData.top = level === 3 ? 1.06 : 0.88;
  return root;
}

function rope(a, b, r = 0.006, color = PAL.rope) {
  const A = new V3(...a), B = new V3(...b);
  const d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, 5);
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new V3(1, 1, 1));
  return part(g, color, m, 0.05);
}

function buildEmber(level) {
  const M_ = materials();
  const root = new THREE.Group();
  const base = [];
  for (let k = 0; k < 5; k++) {
    const a = k * 1.25 + 0.2;
    base.push(part(lump(k, 7, 5), mix(PAL.stones[k % 4], k % 2 ? 0xa8946e : 0x8c96a0, 0.3), M([Math.cos(a) * 0.1, 0.035, Math.sin(a) * 0.1], [k, k * 2, 0], [0.062, 0.042, 0.066]), 0.08));
  }
  base.push(part(roundedBox(0.075, 0.66, 0.075, 0.018), PAL.wood, M([0, 0.36, 0]), 0.1, 30));
  for (const y of [0.16, 0.24, 0.5]) base.push(part(roundedBox(0.09, 0.022, 0.09, 0.008), PAL.rope, M([0, y, 0])));
  if (level === 3) {
    // red rope wrapped round the post
    const pts = [];
    for (let k = 0; k <= 40; k++) { const t = k / 40; pts.push([Math.cos(t * 6 * Math.PI) * 0.05, 0.12 + t * 0.48, Math.sin(t * 6 * Math.PI) * 0.05]); }
    base.push(part(taperTube(pts, 0.009, 0.009, 80, 5), PAL.red, null, 0.03));
  }
  // bracket at the top
  base.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), 0x3a3634, M([0, 0.7, 0]), 0.05));
  root.add(meshOf(tag(bakeAO(merge(base), 0.3), 'wood'), M_.kit, 'base'));
  // spinning hub with ropes, cans and glowing coals
  const spin = new THREE.Group(); spin.name = 'spin'; spin.position.y = 0.72;
  root.add(spin);
  const n = level;
  const hub = [], cans = [], coals = [];
  hub.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10), 0x4a4442, M([0, 0.02, 0])));
  hub.push(part(new THREE.SphereGeometry(0.03, 10, 8), PAL.brass, M([0, 0.05, 0])));
  // crank handle
  hub.push(part(roundedBox(0.012, 0.012, 0.09, 0.004), 0x3a3634, M([0, 0.07, 0.04])));
  hub.push(part(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6), PAL.woodDark, M([0, 0.095, 0.085])));
  if (n >= 2) hub.push(part(roundedBox(0.5, 0.025, 0.03, 0.01), PAL.woodDark, M([0, 0.0, 0], [0, 0, 0])));
  if (n === 3) hub.push(part(roundedBox(0.03, 0.025, 0.25, 0.01), PAL.woodDark, M([0, 0.0, 0.12])));
  const canPos = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const R = 0.35;
    const cx = Math.cos(a) * R, cz = Math.sin(a) * R;
    const top = [Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04];
    const canY = -0.26;
    hub.push(rope(top, [cx, canY + 0.13, cz], 0.006));
    // wire bail over the can
    hub.push(part(new THREE.TorusGeometry(0.075, 0.004, 4, 14, Math.PI), 0x3a3634, M([cx, canY + 0.06, cz], [0, -a, 0])));
    const cg = new THREE.CylinderGeometry(0.09, 0.085, 0.14, 18, 1, true);
    cans.push(part(cg, 0xffffff, M([cx, canY, cz], [0, -a, 0]), 0));
    cans.push(part(new THREE.CircleGeometry(0.085, 16), 0x777777, M([cx, canY - 0.07, cz], [Math.PI / 2, 0, 0]), 0));
    // rolled rim
    hub.push(part(new THREE.TorusGeometry(0.09, 0.007, 5, 18), 0x8a8e94, M([cx, canY + 0.07, cz], [Math.PI / 2, 0, 0])));
    // a domed bed of small rounded coals: glowing core, ash crust on the outer ring (review round 1)
    const bed = [[0, 0, 0.026]];
    for (let j = 0; j < 6; j++) bed.push([0.036, (j / 6) * Math.PI * 2 + 0.3, 0.019]);
    for (let j = 0; j < 9; j++) bed.push([0.062, (j / 9) * Math.PI * 2, 0.017]);
    bed.forEach(([d, b, rr], j) => {
      const lx = cx + Math.cos(b) * d, lz = cz + Math.sin(b) * d, ly = canY + 0.045 + (1 - d / 0.075) * 0.03;
      coals.push(part(lump(j + k * 3, 5, 4), (x, y, z, nx, ny) => {
        const rad = Math.hypot(x - cx, z - cz) / 0.08;
        return coalColor(Math.max(0, Math.min(1, 1.05 - rad * 0.95 - Math.max(0, ny) * 0.25 * rad + (ny < -0.2 ? 0.25 : 0))));
      }, M([lx, ly, lz], [j, j * 1.7, 0], [rr, rr * 0.8, rr]), 0.06, 40));
    });
    canPos.push([cx, canY, cz]);
  }
  spin.add(meshOf(kit([[hub, 'matte'], [coals, 'coal']]), M_.kit, 'hub'));
  const tinMat = M_.tin;
  const canMesh = meshOf(merge(cans), tinMat, 'cans');
  canMesh.material = tinMat;
  spin.add(canMesh);
  root.userData.cans = canPos;
  root.userData.top = 0.82;
  return root;
}

function chiliGeo(len = 0.13, r = 0.022, k = 4) {
  const g = new THREE.CapsuleGeometry(r, len, 4, 8);
  g.rotateZ(Math.PI / 2);
  // taper toward +x (the tip)
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), t = Math.max(0, x / (len / 2 + r));
    const s = 1 - 0.65 * t * t;
    p.setY(i, p.getY(i) * s); p.setZ(i, p.getZ(i) * s);
  }
  bend(g, k);
  return [part(g, (x) => mix(0xa01a10, PAL.chili, 0.6 + x * 3), null, 0.05), part(new THREE.ConeGeometry(r * 1.1, 0.03, 6), PAL.chiliCap, M([-(len / 2 + r) - 0.005, k * 0.0049, 0], [0, 0, Math.PI / 2]), 0.05)];
}

function buildBrazier(level) {
  const M_ = materials();
  const root = new THREE.Group();
  const clay = [], iron = [], coals = [], chili = [];
  // three bent legs
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    const c = Math.cos(a), s = Math.sin(a);
    iron.push(part(taperTube([[c * 0.12, 0.24, s * 0.12], [c * 0.2, 0.14, s * 0.2], [c * 0.25, 0.04, s * 0.25], [c * 0.27, 0.01, s * 0.27]], 0.022, 0.018, 10, 6), 0x3a3330, null, 0.05));
    iron.push(part(new THREE.SphereGeometry(0.03, 8, 6), 0x2e2826, M([c * 0.27, 0.015, s * 0.27], [0, 0, 0], [1, 0.5, 1])));
  }
  // clay bowl with a rolled lip and incised bands
  const prof = [[0.0, 0.2], [0.12, 0.2], [0.2, 0.24], [0.26, 0.32], [0.285, 0.38], [0.295, 0.39], [0.29, 0.405], [0.27, 0.4], [0.24, 0.35], [0.0, 0.33]];
  clay.push(part(lathe(prof, 28, 0.012), (x, y, z) => {
    const r = Math.hypot(x, z);
    if (y > 0.33 && r < 0.265) return mix(0x3a2620, 0x8a3a1a, (y - 0.33) * 14); // scorched inside, warmer toward the glowing rim
    if (Math.abs(y - 0.3) < 0.006 || Math.abs(y - 0.27) < 0.005) return 0x7a3e26;
    return mix(0x8a4a30, PAL.clay, (y - 0.2) * 5);
  }, null, 0.06, 20));
  if (level >= 2) clay.push(part(new THREE.TorusGeometry(0.292, 0.012, 6, 30), level === 3 ? PAL.brass : 0x5a3a28, M([0, 0.39, 0], [Math.PI / 2, 0, 0])));
  // a raised bed of rounded charcoal lumps: dark crust on top, glowing seams underneath and in the gaps (review round 1)
  const r = rng(91 + level);
  const lumps = [];
  for (let ring = 0; ring < 3; ring++) {
    const n = [1, 7, 12][ring], d0 = [0, 0.09, 0.18][ring];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + ring * 0.4 + r() * 0.3, d = d0 + (r() - 0.5) * 0.03;
      const rr = [0.06, 0.052, 0.045][ring] * (0.85 + r() * 0.3);
      lumps.push([Math.cos(a) * d, 0.36 + (0.22 - d) * 0.32 + rr * 0.3, Math.sin(a) * d, rr]);
    }
  }
  lumps.forEach(([x0, y0, z0, rr], k) => {
    coals.push(part(lump(k, 7, 5), (x, y, z, nx, ny) => {
      const seam = 1 - Math.max(0, ny); // sides and underside glow, the top is ash
      const core = 1 - Math.hypot(x, z) / 0.26;
      return coalColor(Math.max(0, Math.min(1, seam * 0.62 + core * 0.3 - 0.2 + (ny < -0.1 ? 0.22 : 0))));
    }, M([x0, y0, z0], [r() * 3, r() * 3, 0], [rr, rr * 0.75, rr]), 0.08, 40));
  });
  // a glowing band just inside the rolled lip lights the bowl's inner wall
  coals.push(part(new THREE.TorusGeometry(0.258, 0.012, 5, 30), 0xb83a12, M([0, 0.375, 0], [Math.PI / 2, 0, 0]), 0));
  // a few small chilies roasting on top, some of them charred
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + r() * 0.5, d = 0.04 + r() * 0.1;
    const charred = k % 3 === 0;
    const [cg, cc] = chiliGeo(0.075 + r() * 0.025, 0.014, 4 + r() * 3);
    if (charred) { const c = cg.attributes.color.array; for (let i = 0; i < c.length; i += 3) { c[i] = c[i] * 0.28 + 0.03; c[i + 1] *= 0.3; c[i + 2] *= 0.3; } }
    const m = M([Math.cos(a) * d, 0.46 + (0.2 - d) * 0.25, Math.sin(a) * d], [r() * 0.5, a + Math.PI / 2, (r() - 0.5) * 0.4]);
    cg.applyMatrix4(m); cc.applyMatrix4(m);
    chili.push(cg, cc);
  }
  const extraWood = [];
  if (level >= 2) {
    // hand fan (부채) on a small post, wafting
    const post = [part(roundedBox(0.035, 0.5, 0.035, 0.01), PAL.woodDark, M([0.3, 0.25, -0.12])), part(new THREE.SphereGeometry(0.025, 8, 6), PAL.brass, M([0.3, 0.51, -0.12]))];
    extraWood.push(...post);
    const fan = new THREE.Group(); fan.name = 'fan'; fan.position.set(0.3, 0.47, -0.12);
    const shp = new THREE.Shape();
    shp.moveTo(0, 0); shp.absarc(0, 0, 0.16, 0.15, Math.PI - 0.15, false); shp.lineTo(0, 0);
    const fg = new THREE.ExtrudeGeometry(shp, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 18 });
    const fparts = [part(fg, (x, y) => {
      const a = Math.atan2(y, x), rr = Math.hypot(x, y);
      if (rr > 0.13) return PAL.red;
      if (rr > 0.115) return PAL.teal;
      return Math.sin(a * 14) > 0.9 ? 0xc9b48a : 0xf1e6cc;
    }, M([0, 0.02, 0], [0, 0, 0]), 0.03)];
    for (let k = 0; k < 9; k++) {
      const a = 0.2 + (k / 8) * (Math.PI - 0.4);
      fparts.push(part(new THREE.CylinderGeometry(0.003, 0.004, 0.15, 3), 0x8a5a34, M([Math.cos(a) * 0.075, 0.02 + Math.sin(a) * 0.075, 0.008], [0, 0, a - Math.PI / 2])));
    }
    fparts.push(part(roundedBox(0.02, 0.1, 0.014, 0.005), PAL.woodDark, M([0, -0.03, 0.003])));
    const fm = meshOf(kit([[fparts, 'cloth']]), M_.kit, 'fanMesh');
    fm.rotation.y = -0.6;
    fan.add(fm);
    root.add(fan);
  }
  if (level === 3) {
    // chili garland strung between two poles
    const g = [];
    for (const x of [-0.3, 0.32]) g.push(part(roundedBox(0.03, 0.72, 0.03, 0.01), PAL.woodDark, M([x, 0.36, 0.2])));
    const pts = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push([-0.3 + t * 0.62, 0.7 - Math.sin(t * Math.PI) * 0.12, 0.2]); }
    g.push(part(taperTube(pts, 0.004, 0.004, 24, 4), PAL.rope, null, 0));
    extraWood.push(...g);
    const gc = [];
    for (let k = 1; k < 8; k++) {
      const t = k / 8, x = -0.3 + t * 0.62, y = 0.7 - Math.sin(t * Math.PI) * 0.12;
      const [cg, cc] = chiliGeo(0.1, 0.018, 3);
      const m = M([x, y - 0.065, 0.2], [0, 0, -Math.PI / 2 + (k % 2 - 0.5) * 0.3]);
      cg.applyMatrix4(m); cc.applyMatrix4(m);
      gc.push(cg, cc);
    }
    root.add(meshOf(kit([[gc, 'glaze']]), GARLAND_MAT(), 'garland'));
  }
  root.add(meshOf(kit([[bakeAO(merge(clay), 0.2), 'matte'], [bakeAO(merge(iron), 0.2), 'iron'], [coals, 'coal'], [chili, 'glaze'], [extraWood, 'wood']]), M_.kit, 'bowl'));
  root.userData.top = 0.6;
  return root;
}

function gongDisc(R) {
  // Review round 2: a raised centre boss and two raised concentric rings, so the key light draws bright arcs,
  // and a lighter brass (about #d8b25a) with only a little warm darkening at the rim (the olive patina read as a cavity).
  const r1 = R * 0.45, r2 = R * 0.72;
  const prof = [[0, 0.056], [0.035, 0.054], [0.06, 0.044], [0.078, 0.026], [0.09, 0.012], [0.105, 0.009],
    [r1 - 0.016, 0.008], [r1, 0.017], [r1 + 0.016, 0.008],
    [r2 - 0.016, 0.006], [r2, 0.015], [r2 + 0.016, 0.006],
    [R * 0.92, 0.004], [R * 0.97, 0.0], [R, -0.012], [R, -0.05], [R - 0.016, -0.055], [R - 0.022, -0.02], [0, -0.03]];
  // colours are evaluated after the 90 degree turn: the disc lies in x-y and z is its depth.
  return part(lathe(prof, 56, 0.004, 2), (x, y, z) => {
    const r = Math.hypot(x, y);
    if (z < -0.025 && r < R - 0.01) return 0x7a5a24;
    const hammered = Math.sin(r * 140) * 0.5 + 0.5;
    if (r < 0.095) return mix(0xe2bc5e, 0xfff0b4, 1 - r / 0.095);
    const d1 = Math.min(Math.abs(r - r1), Math.abs(r - r2));
    if (d1 < 0.008) return 0xf6dc8c;
    if (d1 < 0.02) return 0x9c7630; // a dark groove each side, so the raised rings read at card size
    if (r < 0.11) return 0x9c7630;
    const rim = Math.max(0, (r - R * 0.8) / (R * 0.2));
    return mix(0xcfa64e, 0xe8c66e, 0.3 + hammered * 0.5).lerp(_c2.set(0xa8802e), rim * 0.45);
  }, M([0, 0, 0], [Math.PI / 2, 0, 0]), 0.02, 40);
}

function malletGeo(dir = 1) {
  return merge([
    part(new THREE.CylinderGeometry(0.012, 0.014, 0.3, 7), PAL.wood, M([-dir * 0.15, 0, 0], [0, 0, Math.PI / 2])),
    part(new THREE.SphereGeometry(0.058, 14, 10), 0xf1e6cc, M([-dir * 0.31, 0, 0])),
    part(new THREE.TorusGeometry(0.035, 0.008, 5, 12), PAL.red, M([-dir * 0.27, 0, 0], [0, Math.PI / 2, 0])),
    part(new THREE.SphereGeometry(0.02, 8, 6), PAL.brass, M([0, 0, 0])),
  ]);
}

function buildGong(level) {
  const M_ = materials();
  const root = new THREE.Group();
  const R = level === 1 ? 0.3 : 0.36;
  const px = R + 0.08;
  const fr = [], frB = [];
  const bud = [[0, 0], [0.035, 0.0], [0.04, 0.02], [0.03, 0.035], [0.045, 0.05], [0.04, 0.085], [0.015, 0.115], [0, 0.125]];
  for (const s of [1, -1]) {
    // cloud-shaped foot block, post, lotus-bud finial, corbel under the beam
    fr.push(part(roundedBox(0.13, 0.07, 0.4, 0.03, 3), PAL.woodDark, M([s * px, 0.035, 0]), 0.06));
    fr.push(part(roundedBox(0.1, 0.05, 0.22, 0.02), 0x6a4a34, M([s * px, 0.09, 0]), 0.06));
    // L1 bare wood; from L2 the posts are red lacquer with brass bands, L3 adds gold caps on the feet
    fr.push(part(roundedBox(0.075, 0.86, 0.075, 0.02), level >= 2 ? 0x96302a : PAL.wood, M([s * px, 0.52, 0]), 0.08, 30));
    if (level >= 2) for (const y of [0.16, 0.78]) frB.push(part(roundedBox(0.088, 0.022, 0.088, 0.008), PAL.brass, M([s * px, y, 0]), 0.04));
    if (level === 3) for (const z of [1, -1]) frB.push(part(new THREE.SphereGeometry(0.022, 10, 8), PAL.gold, M([s * px, 0.07, z * 0.17])));
    for (const z of [1, -1]) fr.push(part(roundedBox(0.035, 0.24, 0.035, 0.012), PAL.woodDark, M([s * px, 0.2, z * 0.085], [-z * 0.6, 0, 0])));
    fr.push(part(lathe(bud, 12, 0.006), (x, y) => (y > 0.03 ? PAL.red : PAL.gold), M([s * px, 0.95, 0]), 0.03));
    fr.push(part(roundedBox(0.12, 0.05, 0.06, 0.018), 0x9a6a3e, M([s * (px - 0.06), 0.84, 0], [0, 0, s * 0.5]), 0.06));
  }
  // straight beam between the posts, painted in blocks (단청 colours, no flag motif)
  const L = px * 2 + 0.075;
  fr.push(part(roundedBox(L, 0.075, 0.075, 0.02, 2), (x, y, z) => {
    if (Math.abs(z) < 0.03 && Math.abs(y - 0.89) < 0.03) {
      const k = Math.floor((x + L / 2) / 0.07);
      return [PAL.teal, 0x3f7a3a, PAL.red, 0xe9e2d0][k % 4];
    }
    return 0x8a5a34;
  }, M([0, 0.89, 0]), 0.05, 20));
  if (level === 3) {
    for (const s of [1, -1]) {
      fr.push(part(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 4), PAL.red, M([s * (px + 0.06), 0.87, 0])));
      fr.push(part(lathe([[0, 0], [0.025, -0.01], [0.03, -0.09], [0, -0.1]], 10, 0.005), PAL.red, M([s * (px + 0.06), 0.83, 0])));
      fr.push(part(new THREE.SphereGeometry(0.014, 8, 6), PAL.gold, M([s * (px + 0.06), 0.825, 0])));
      fr.push(part(roundedBox(0.07, 0.02, 0.02, 0.006), 0x8a5a34, M([s * (px + 0.03), 0.92, 0])));
    }
  }
  root.add(meshOf(kit(frB.length ? [[bakeAO(merge(fr), 0.3), 'wood'], [frB, 'brass']] : [[bakeAO(merge(fr), 0.3), 'wood']]), M_.kit, 'frame'));
  // gong on two cords, pivot at the beam
  const gong = new THREE.Group(); gong.name = 'gong'; gong.position.set(0, 0.855, 0);
  const g = [gongDisc(R)];
  const cy = -0.36;
  g.forEach((q) => q.translate(0, cy, 0));
  const disc = merge(g);
  // tilted back about 12 degrees round its own centre, so it mirrors the bright upper sky toward the camera
  disc.translate(0, -cy, 0); disc.rotateX(-0.21); disc.translate(0, cy, 0);
  const cords = [], trim = [];
  for (const s of [1, -1]) cords.push(rope([s * 0.14, 0, 0], [s * 0.08, cy + R * 0.95, -0.01], 0.006, level >= 2 ? PAL.red : PAL.rope));
  if (level === 3) trim.push(part(new THREE.TorusGeometry(R + 0.006, 0.01, 6, 40), PAL.gold, M([0, cy, -0.012])));
  // the disc has its own fully metallic material with a stronger environment, so it catches one clear highlight
  gong.add(meshOf(disc, GONG_MAT(), 'discMetal'));
  gong.add(meshOf(kit([[trim, 'brass'], [cords, 'cloth']]), M_.kit, 'disc'));
  root.add(gong);
  // mallets hinged at the posts
  const m1 = new THREE.Group(); m1.name = 'mallet'; m1.position.set(px - 0.04, 0.855 + cy, 0.11);
  m1.add(meshOf(tag(malletGeo(1), 'cloth'), M_.kit, 'malletMesh'));
  root.add(m1);
  if (level === 3) {
    const m2 = new THREE.Group(); m2.name = 'mallet2'; m2.position.set(-px + 0.04, 0.855 + cy, 0.11);
    m2.add(meshOf(tag(malletGeo(-1), 'cloth'), M_.kit, 'malletMesh2'));
    root.add(m2);
  }
  root.userData.top = 1.0;
  root.userData.R = R;
  return root;
}

let flagMat = null, garlandMat = null;
let gongMat = null;
function GONG_MAT() {
  if (gongMat) return gongMat;
  const T = textures();
  // round 2: metalness 0.7 so the key light still lights the albedo, a stronger environment, and a faint warm glow
  gongMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.28, roughnessMap: T.grainRough, emissive: 0xb07a28, emissiveIntensity: 0.1 });
  gongMat.userData.envBoost = 1.4;
  return gongMat;
}
function FLAG_MAT() { return flagMat || (flagMat = flagMaterial(materials().kit)); }
function GARLAND_MAT() { return garlandMat || (garlandMat = swayMaterial(materials().kit, 0.5, 0.45, 2.2, 'garland')); }
const KITS = {};
export function towerKit(kind, level) {
  const key = kind + level;
  if (!KITS[key]) {
    const b = { sling: buildSling, ember: buildEmber, brazier: buildBrazier, gong: buildGong }[kind];
    KITS[key] = b(level);
  }
  return KITS[key];
}
// A fresh instance sharing geometry and materials.
export function makeTower(kind, level) {
  const src = towerKit(kind, level);
  const g = src.clone(true);
  g.userData = { ...src.userData };
  return g;
}

// ------------------------------------------------------------------ animals
// Each type: parts with a geometry in animal space (forward +z, ground y = 0) or around a pivot.
// The view drives one InstancedMesh per part per type.
function eyePair(x, y, z, r, outward = 0.35) {
  const out = [];
  for (const s of [1, -1]) {
    out.push(part(new THREE.SphereGeometry(r, 10, 8), 0x0c0a0a, M([s * x, y, z]), 0));
    out.push(part(new THREE.SphereGeometry(r * 0.38, 6, 5), 0xffffff, M([s * (x + r * 0.25 * outward), y + r * 0.42, z + r * 0.72]), 0));
  }
  return merge(out);
}

function legGeo(r, len, top, sock, sockFrac = 0.45) {
  // pivot at the hip, leg hangs down to -len
  const g = new THREE.CapsuleGeometry(r, len - 2 * r, 3, 7);
  g.translate(0, -len / 2, 0);
  return part(g, (x, y) => (y < -len * (1 - sockFrac) ? sock : top), null, 0.04);
}

// Round 2: a turned, tapered leg (pivot at the hip, foot at -len) with a hard colour edge where the sock starts.
function taperLeg(r0, r1, len, top, sock, sockFrac = 0.45) {
  const ys = -len * (1 - sockFrac);
  const rs = r1 + (r0 - r1) * (1 - sockFrac);
  const prof = [[0, -len], [r1 * 1.1, -len], [r1 * 1.15, -len + 0.015], [r1, -len + 0.03], [rs, ys - 0.002], [rs, ys + 0.002], [r0, -0.01], [r0 * 0.75, 0.025], [0, 0.035]];
  return part(lathe(prof, 10, 0.006, 1), (x, y) => (y < ys ? sock : top), null, 0.04);
}

function mouseDef() {
  const body = [];
  const fur = 0x9c8f86, belly = 0xd8cfc4, pink = 0xf2a7b0;
  body.push(part(new THREE.SphereGeometry(0.12, 13, 9), (x, y, z, nx, ny) => mix(fur, belly, Math.max(0, -ny - 0.1) * 1.6), M([0, 0.11, -0.03], [0, 0, 0], [1, 0.82, 1.4]), 0.06, 30));
  body.push(part(new THREE.SphereGeometry(0.1, 13, 9), (x, y, z, nx, ny) => mix(fur, belly, Math.max(0, -ny) * 1.2 + Math.max(0, nz(z, 0.24))), M([0, 0.15, 0.16], [0.2, 0, 0], [1, 0.92, 1.12]), 0.05, 30));
  body.push(part(new THREE.ConeGeometry(0.05, 0.1, 10), 0xc8b8ae, M([0, 0.135, 0.26], [Math.PI / 2, 0, 0], [1, 1, 0.9])));
  body.push(part(new THREE.SphereGeometry(0.02, 8, 6), 0xe07a8a, M([0, 0.135, 0.31])));
  for (const s of [1, -1]) {
    body.push(part(new THREE.CylinderGeometry(0.068, 0.068, 0.014, 16), fur, M([s * 0.07, 0.235, 0.12], [Math.PI / 2 - 0.25, 0, s * 0.45])));
    body.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 14), pink, M([s * 0.071, 0.236, 0.127], [Math.PI / 2 - 0.25, 0, s * 0.45])));
    // whiskers
    for (const k of [-1, 1]) body.push(part(new THREE.CylinderGeometry(0.003, 0.003, 0.11, 3), 0x4a403a, M([s * 0.06, 0.14 + k * 0.01, 0.27], [0, 0, s * (Math.PI / 2 + k * 0.15)]), 0));
  }
  const tail = part(taperTube([[0, 0, 0], [0.02, 0.01, -0.1], [-0.04, 0.02, -0.2], [0.03, 0.04, -0.3]], 0.016, 0.005, 14, 5), 0xc89a98, null, 0.03);
  return {
    blob: 0.18, h: 0.26,
    parts: [
      { name: 'body', geo: merge(body), mat: 'fur' },
      { name: 'eyes', geo: eyePair(0.05, 0.175, 0.235, 0.02), mat: 'eye' },
      { name: 'legs', geo: legGeo(0.022, 0.07, fur, pink, 0.5), mat: 'fur', pivots: [[0.06, 0.065, 0.08], [-0.06, 0.065, 0.08], [0.06, 0.065, -0.1], [-0.06, 0.065, -0.1]] },
      { name: 'tail', geo: tail, mat: 'fur', pivots: [[0, 0.08, -0.18]] },
    ],
  };
}
function nz(z, z0) { return (z - z0) * 6; }

function raccoonDef() {
  const fur = 0x6e5a48, dark = 0x2b2420, cream = 0xe8dcc8;
  const body = [];
  body.push(part(new THREE.SphereGeometry(0.17, 20, 13), (x, y, z, nx, ny) => mix(fur, 0x9a8670, Math.max(0, -ny) * 0.9), M([0, 0.2, -0.02], [0, 0, 0], [1, 0.9, 1.15]), 0.07, 25));
  body.push(part(new THREE.SphereGeometry(0.12, 22, 15), (x, y, z, nx, ny, nzz) => {
    // dark mask band across the eyes, cream cheeks and brow
    const band = y > 0.27 && y < 0.33 && nzz > 0.2;
    if (band) return dark;
    if (nzz > 0.55 && y < 0.27) return cream;
    if (y > 0.34 && nzz > 0.4) return 0xcfc2ac;
    return fur;
  }, M([0, 0.3, 0.17], [0, 0, 0], [1.08, 0.92, 1]), 0.05, 30));
  // round 2: a crisp mask band, a thin dark shell over the eye line (vertex colours alone blurred it)
  body.push(part(new THREE.SphereGeometry(0.1215, 28, 3, Math.PI * 0.05, Math.PI * 0.9, 1.3, 0.5), dark, M([0, 0.3, 0.17], [0, 0, 0], [1.085, 0.925, 1.005]), 0.03));
  body.push(part(new THREE.ConeGeometry(0.05, 0.1, 12), cream, M([0, 0.265, 0.3], [Math.PI / 2, 0, 0])));
  body.push(part(new THREE.SphereGeometry(0.022, 8, 6), 0x141010, M([0, 0.268, 0.35])));
  for (const s of [1, -1]) {
    body.push(part(new THREE.ConeGeometry(0.045, 0.08, 8), fur, M([s * 0.075, 0.41, 0.15], [0, 0, -s * 0.35])));
    body.push(part(new THREE.ConeGeometry(0.028, 0.05, 8), 0xe8dcc8, M([s * 0.077, 0.405, 0.165], [0, 0, -s * 0.35])));
  }
  // red bundle (보자기) on the back with a knot and a strap
  // a soft cloth bundle: a squashed sphere gathered up toward the knot, with gold stripes and folds
  const bundle = new THREE.SphereGeometry(0.1, 20, 14);
  displace(bundle, (x, y, z) => {
    const up = Math.max(0, y / 0.1);
    let nx = x * (1.05 - up * 0.35), nzv = z * (0.85 - up * 0.3);
    const ny = y * 0.72 + Math.pow(up, 3) * 0.035;
    const a = Math.atan2(x, z), fold = Math.sin(a * 7) * 0.006 * up;
    nx += Math.sin(a) * fold; nzv += Math.cos(a) * fold;
    return [nx - x, ny - y, nzv - z];
  });
  // colour by height in bundle space (undo the placement): red cloth, darker underneath, a gold border stripe round the belly
  const bundleCol = (X, Y, Z) => {
    const y = (Y - 0.385) * Math.cos(0.2) + (Z + 0.07) * Math.sin(0.2);
    return Math.abs(y + 0.012) < 0.0065 ? 0xe8b840 : mix(PAL.red, 0x8a2420, Math.max(0, -y / 0.07) * 0.55);
  };
  body.push(part(bundle, bundleCol, M([0, 0.385, -0.07], [0.2, 0, 0]), 0.04));
  for (const s of [1, -1]) {
    const ear = new THREE.SphereGeometry(0.026, 12, 8);
    ear.scale(0.75, 1.6, 0.5);
    body.push(part(ear, PAL.red, M([s * 0.032, 0.475, -0.03], [0.4, 0, -s * 0.85]), 0.04));
  }
  body.push(part(new THREE.SphereGeometry(0.026, 12, 9), 0xa8302a, M([0, 0.452, -0.035], [0, 0, 0], [1.2, 0.9, 1]), 0.04));
  body.push(part(new THREE.TorusGeometry(0.16, 0.012, 5, 20), 0xa8302a, M([0, 0.24, 0.03], [0.5, 0, 0], [1, 1.2, 1])));
  // ringed tail
  // bushy ringed tail: a fat lathe teardrop, rings by height, curling up and back
  const tg = lathe([[0, 0], [0.04, 0.02], [0.065, 0.08], [0.07, 0.16], [0.06, 0.23], [0.035, 0.28], [0, 0.3]], 12, 0.02);
  const tail = part(tg, (x, y) => (y > 0.25 ? dark : Math.floor((y + 0.01) / 0.05) % 2 ? dark : 0xb8a080), M([0, 0, 0], [-0.75, 0, 0]), 0.05);
  return {
    blob: 0.24, h: 0.45,
    parts: [
      { name: 'body', geo: merge(body), mat: 'fur' },
      { name: 'eyes', geo: eyePair(0.048, 0.305, 0.28, 0.022), mat: 'eye' },
      { name: 'legs', geo: taperLeg(0.04, 0.022, 0.11, fur, dark, 0.6), mat: 'fur', pivots: [[0.09, 0.1, 0.08], [-0.09, 0.1, 0.08], [0.09, 0.1, -0.1], [-0.09, 0.1, -0.1]] },
      { name: 'tail', geo: tail, mat: 'fur', pivots: [[0, 0.18, -0.17]] },
    ],
  };
}

function hedgehogDef() {
  const body = [];
  const face = 0xe8d6b8;
  body.push(part(new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0xb89a78, M([0, 0.1, 0], [0, 0, 0], [1, 0.6, 1.2]), 0.05));
  body.push(part(new THREE.SphereGeometry(0.085, 12, 9), face, M([0, 0.12, 0.17], [0, 0, 0], [1, 0.95, 1.1]), 0.04));
  body.push(part(new THREE.ConeGeometry(0.045, 0.1, 10), face, M([0, 0.11, 0.27], [Math.PI / 2 + 0.1, 0, 0])));
  body.push(part(new THREE.SphereGeometry(0.022, 8, 6), 0x141010, M([0, 0.105, 0.32])));
  for (const s of [1, -1]) body.push(part(new THREE.SphereGeometry(0.025, 8, 6), 0xc8a888, M([s * 0.06, 0.19, 0.14], [0, 0, 0], [1, 1, 0.5])));
  // spiky shell: an inner dark dome plus merged cone spikes (dark base, light tips), one geometry
  const sp = [];
  sp.push(part(new THREE.SphereGeometry(1, 13, 9), (x, y, z) => mix(0x3a2c22, 0x5a4636, y), M([0, 0, 0], [0, 0, 0], [0.16, 0.14, 0.2]), 0.08));
  const coneG = new THREE.ConeGeometry(0.024, 0.11, 5, 1, true); // open base: it sits inside the shell
  coneG.translate(0, 0.055, 0);
  const rr = rng(17);
  const up = new V3(0, 1, 0);
  for (let k = 0; k < 72; k++) {
    // fibonacci-ish spread over the upper shell, skipping the face side
    const t = (k + 0.5) / 72, phi = Math.acos(1 - t * 1.15), th = k * 2.399963;
    const d = new V3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
    if (d.y < -0.15 || (d.z > 0.75 && d.y < 0.55)) continue;
    const p = new V3(d.x * 0.15, d.y * 0.13, d.z * 0.19);
    const dir = d.clone().add(new V3(0, 0, -0.45)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    const m = new THREE.Matrix4().compose(p, q, new V3(1, 0.8 + rr() * 0.5, 1));
    sp.push(part(coneG, (x, y, z) => {
      const l = Math.hypot(x - p.x, y - p.y, z - p.z);
      return l > 0.065 ? 0xd8c6a4 : mix(0x2e241c, 0x5a4636, l / 0.065);
    }, m, 0.06));
  }
  const shellGeo = merge(sp);
  return {
    blob: 0.22, h: 0.32,
    parts: [
      { name: 'body', geo: merge(body), mat: 'fur' },
      { name: 'shell', geo: shellGeo, mat: 'fur', pivots: [[0, 0.15, -0.04]] },
      { name: 'eyes', geo: eyePair(0.04, 0.155, 0.235, 0.018), mat: 'eye' },
      { name: 'legs', geo: legGeo(0.022, 0.06, 0x8a6a50, 0x5a4030), mat: 'fur', pivots: [[0.08, 0.055, 0.08], [-0.08, 0.055, 0.08], [0.08, 0.055, -0.09], [-0.08, 0.055, -0.09]] },
    ],
  };
}

function crowDef() {
  // Review round 2: near-black body (teal only as a faint top sheen), a wedge tail, a head that narrows into
  // the beak, and wings with four separated primary feathers instead of one wavy slab.
  const blk = 0x22262e, top = 0x2c3038;
  const body = [];
  const bg = new THREE.CapsuleGeometry(0.075, 0.17, 4, 14);
  bg.rotateX(Math.PI / 2);
  body.push(part(bg, (x, y, z, nx, ny) => mix(blk, top, Math.max(0, ny) * 0.6), M([0, 0, -0.01], [0, 0, 0], [1, 0.9, 1]), 0.05));
  body.push(part(new THREE.SphereGeometry(0.066, 12, 9), (x, y, z, nx, ny) => mix(blk, top, Math.max(0, ny) * 0.6), M([0, 0.04, 0.15], [0, 0, 0], [0.9, 0.92, 1.25]), 0.04));
  // the head tapers into a heavy beak
  body.push(part(new THREE.ConeGeometry(0.04, 0.07, 10), blk, M([0, 0.035, 0.225], [Math.PI / 2, 0, 0], [0.85, 1, 0.8]), 0.03));
  body.push(part(new THREE.ConeGeometry(0.026, 0.1, 8), 0xf2c14e, M([0, 0.03, 0.28], [Math.PI / 2, 0, 0], [1, 1, 0.72])));
  // wedge tail
  const ts = new THREE.Shape();
  ts.moveTo(-0.025, 0); ts.lineTo(-0.065, -0.14); ts.lineTo(0, -0.2); ts.lineTo(0.065, -0.14); ts.lineTo(0.025, 0);
  const tg = new THREE.ExtrudeGeometry(ts, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
  body.push(part(tg, blk, M([0, 0.0, -0.14], [-Math.PI / 2 + 0.15, 0, 0]), 0.05));
  // tucked feet
  for (const s of [1, -1]) body.push(part(new THREE.ConeGeometry(0.014, 0.06, 5), 0x6a6a5a, M([s * 0.03, -0.07, -0.02], [-2.4, 0, 0])));
  // wing in shape space: x runs out from the shoulder, y runs back toward the tail
  const ext = { depth: 0.01, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1, curveSegments: 6 };
  const wingParts = [];
  const arm = new THREE.Shape();
  arm.moveTo(0, -0.03); arm.quadraticCurveTo(0.09, -0.05, 0.17, -0.03); arm.lineTo(0.17, 0.05);
  for (let k = 0; k < 4; k++) { const x0 = 0.17 - k * 0.0425, x1 = x0 - 0.0425; arm.quadraticCurveTo((x0 + x1) / 2, 0.095 - k * 0.004, x1, 0.06); }
  arm.lineTo(0, -0.03);
  wingParts.push(part(new THREE.ExtrudeGeometry(arm, ext), (x) => mix(blk, top, 0.3 - x), null, 0.04));
  for (let k = 0; k < 4; k++) {
    const L = 0.17 - k * 0.022, w = 0.034;
    const f = new THREE.Shape();
    f.moveTo(0, -w / 2); f.quadraticCurveTo(L * 0.6, -w * 0.62, L, 0); f.quadraticCurveTo(L * 0.6, w * 0.62, 0, w / 2); f.lineTo(0, -w / 2);
    const fg = new THREE.ExtrudeGeometry(f, { ...ext, depth: 0.007 });
    fg.rotateZ(-0.2 + k * 0.17); fg.translate(0.15 + k * 0.004, -0.005 + k * 0.02, -k * 0.002);
    wingParts.push(part(fg, (x) => mix(blk, 0x15181d, Math.min(1, (x - 0.2) * 4)), null, 0.03));
  }
  const wg = merge(wingParts);
  wg.rotateX(-Math.PI / 2); // shape y (toward the tail) becomes -z
  const wingR = wg;
  const wingL = part(wg, 0xffffff, M([0, 0, 0], [0, 0, 0], [-1, 1, 1]), 0);
  wingL.attributes.color.array.set(wingR.attributes.color.array);
  // mirrored: flip winding by swapping two vertices per triangle
  flipWinding(wingL);
  return {
    blob: 0.18, h: 0.26, flying: true, scale: 1.3,
    parts: [
      { name: 'body', geo: merge(body), mat: 'feather' },
      { name: 'eyes', geo: eyePair(0.04, 0.068, 0.2, 0.015), mat: 'eye' },
      { name: 'wingR', geo: wingR, mat: 'feather', pivots: [[0.05, 0.03, 0.03]] },
      { name: 'wingL', geo: wingL, mat: 'feather', pivots: [[-0.05, 0.03, 0.03]] },
    ],
  };
}
function flipWinding(g) {
  for (const k of ['position', 'normal', 'uv', 'color']) {
    const a = g.attributes[k], s = a.itemSize, arr = a.array;
    for (let i = 0; i < a.count; i += 3) for (let j = 0; j < s; j++) { const t = arr[(i + 1) * s + j]; arr[(i + 1) * s + j] = arr[(i + 2) * s + j]; arr[(i + 2) * s + j] = t; }
  }
  const n = g.attributes.normal.array;
  // the mirror already flipped normals' x via applyMatrix4; keep them as they are
  return g;
}

function foxDef() {
  const orange = 0xe07a35, cream = 0xf4efe6, sock = 0x3a2a22;
  const body = [];
  // slim body: a deformed sphere with a deep chest in front and a tucked waist behind it
  const bg = new THREE.SphereGeometry(1, 22, 14);
  bg.rotateX(Math.PI / 2);
  {
    const p = bg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = (z + 1) / 2;
      const w = 0.082 + 0.02 * bump(t, 0.75, 0.22) - 0.012 * bump(t, 0.38, 0.15);
      const h = (y > 0 ? 0.085 : 0.075 + 0.035 * bump(t, 0.75, 0.2)) - 0.012 * bump(t, 0.38, 0.15);
      p.setXYZ(i, x * w, y * h + 0.01 * bump(t, 0.7, 0.2), z * 0.21);
    }
    bg.computeVertexNormals();
  }
  body.push(part(bg, (x, y, z, nx, ny) => (ny < -0.35 || (z > 0.1 && ny < 0.25) ? cream : mix(orange, 0xb85424, Math.max(0, ny) * 0.5)), M([0, 0.225, -0.02]), 0.05, 30));
  // cream chest ruff and cheek ruffs
  body.push(part(new THREE.SphereGeometry(0.07, 14, 10), cream, M([0, 0.235, 0.135], [0.45, 0, 0], [1.05, 1.25, 0.7]), 0.03));
  // round 2: the cheek wedges are gone; the bib is one soft cream oval merged into the chest
  body.push(part(new THREE.SphereGeometry(0.095, 13, 9), (x, y, z, nx, ny, nzz) => (ny < -0.2 && nzz > 0 ? cream : orange), M([0, 0.31, 0.2], [0, 0, 0], [1, 0.9, 1.05]), 0.04, 30));
  const snout = new THREE.ConeGeometry(0.05, 0.14, 12);
  body.push(part(snout, (x, y, z) => (y < -0.0 ? cream : orange), M([0, 0.285, 0.31], [Math.PI / 2, 0, 0], [1, 1, 0.85]), 0.03));
  body.push(part(new THREE.SphereGeometry(0.02, 8, 6), 0x141010, M([0, 0.29, 0.385])));
  for (const s of [1, -1]) {
    const ear = new THREE.ConeGeometry(0.045, 0.12, 10);
    body.push(part(ear, (x, y) => (y > 0.03 ? sock : orange), M([s * 0.055, 0.42, 0.18], [0.15, 0, -s * 0.25], [1, 1, 0.55]), 0.03));
    body.push(part(new THREE.ConeGeometry(0.03, 0.08, 8), cream, M([s * 0.056, 0.405, 0.192], [0.15, 0, -s * 0.25], [1, 1, 0.4])));
  }
  // round 2: a white tail tip with a sharp edge (two close rings at the colour change)
  const tg = lathe([[0, 0], [0.035, 0.02], [0.062, 0.08], [0.075, 0.15], [0.07, 0.205], [0.066, 0.225], [0.064, 0.229], [0.045, 0.29], [0, 0.33]], 16, 0.012, 1);
  // coloured in lathe space (part() colours after its matrix), then turned back
  const tail = part(tg, (x, y) => (y > 0.227 ? 0xfbf8f2 : mix(orange, 0xc8602a, y * 2)), null, 0.05);
  tail.applyMatrix4(M([0, 0, 0], [-2.0, 0, 0]));
  return {
    blob: 0.26, h: 0.45,
    parts: [
      { name: 'body', geo: merge(body), mat: 'fur' },
      { name: 'eyes', geo: eyePair(0.045, 0.33, 0.27, 0.018), mat: 'eye' },
      { name: 'legs', geo: taperLeg(0.028, 0.017, 0.17, orange, 0x1c1614, 0.5), mat: 'fur', pivots: [[0.055, 0.17, 0.11], [-0.055, 0.17, 0.11], [0.055, 0.17, -0.13], [-0.055, 0.17, -0.13]] },
      { name: 'tail', geo: tail, mat: 'fur', pivots: [[0, 0.24, -0.17]] },
    ],
  };
}

// Boar torso: one smooth deformed sphere (no seams), long axis on z. Deep chest and a high shoulder hump in front,
// a smaller rump behind. boarShape(t, phi) gives the surface point (t: 0 rump .. 1 chest, phi: angle round the body).
const bump = (t, c, w) => Math.exp(-((t - c) * (t - c)) / (w * w));
function boarShape(t, cy, sy) {
  const hw = 0.2 + 0.08 * bump(t, 0.66, 0.28) + 0.025 * bump(t, 0.2, 0.16);
  const hhTop = 0.22 + 0.13 * bump(t, 0.7, 0.22) + 0.02 * bump(t, 0.2, 0.16);
  const hhBot = 0.17 + 0.07 * bump(t, 0.72, 0.2);
  const yc = 0.53 + 0.05 * bump(t, 0.72, 0.26) - 0.05 * (1 - t);
  return [cy * hw, yc + sy * (sy > 0 ? hhTop : hhBot), -0.08 + (t * 2 - 1) * 0.56];
}
function boarTorso() {
  const g = new THREE.SphereGeometry(1, 64, 30);
  g.rotateX(Math.PI / 2); // poles on +-z
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = (z + 1) / 2;
    const [px, py, pz] = boarShape(t, x, y);
    // coarse hair clumps running backward, none on the belly
    const phi = Math.atan2(y, x);
    const top = Math.max(0, Math.min(1, y + 0.4));
    const clump = Math.sin(phi * 19 + z * 5 + hash3(Math.round(phi * 6), Math.round(z * 6), 1) * 4) * 0.5 + 0.5;
    const n = (clump * 0.07 + (hash3(Math.round(x * 9), Math.round(y * 9), Math.round(z * 9)) - 0.5) * 0.03) * top;
    const yc = 0.53 + 0.05 * bump(t, 0.72, 0.26) - 0.05 * (1 - t);
    p.setXYZ(i, px * (1 + n), yc + (py - yc) * (1 + n), pz);
  }
  g.computeVertexNormals();
  return g;
}
// Boar head: a deformed sphere that tapers into the snout (wedge, nose down).
function boarHead() {
  const g = new THREE.SphereGeometry(1, 28, 18);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = (z + 1) / 2; // 0 back of the head, 1 snout
    const taper = 1 - 0.55 * Math.pow(t, 1.6);
    const zz = z * 0.27;
    const drop = -0.16 * Math.pow(t, 2); // the snout points down
    p.setXYZ(i, x * 0.2 * taper * (y > 0 ? 1 : 0.92), y * 0.21 * taper + drop, zz);
  }
  g.computeVertexNormals();
  return g;
}
function boarLeg(len, top, hoof) {
  // turned leg from the hoof (y = -len) up to the hip (y = 0): thigh, slim cannon, fetlock, cloven hoof
  // round 2: the thigh runs up into the body as a rounded ham, so no flat leg top shows where it meets the torso
  const prof = [[0, -len], [0.05, -len], [0.054, -len + 0.06], [0.04, -len + 0.075], [0.036, -len + 0.11], [0.05, -len * 0.45], [0.09, -len * 0.16], [0.1, 0.04], [0.085, 0.13], [0.045, 0.19], [0, 0.2]];
  const g = lathe(prof, 14, 0.012, 2);
  g.scale(0.86, 1, 1.05);
  const leg = part(g, (x, y) => (y < -len + 0.07 ? hoof : y < -len + 0.13 ? mix(hoof, top, 0.5) : top), null, 0.06, 30);
  // the cleft between the two toes and a dew claw behind
  const cleft = part(new THREE.BoxGeometry(0.008, 0.05, 0.05), 0x0a0706, M([0, -len + 0.025, 0.035]), 0);
  const dew = part(new THREE.ConeGeometry(0.014, 0.03, 6), hoof, M([0, -len + 0.09, -0.04], [-2.4, 0, 0]), 0);
  return merge([leg, cleft, dew]);
}

function boarDef(big) {
  const hide = 0x46342a, dark = 0x221813, snout = 0xe8a0a0, ivory = 0xf4ecd8, belly = 0x6e5646;
  const muzzle = big ? 0x9a948c : 0x5e4434;
  const body = [];
  const streak = (x, y, z) => (hash3(Math.round(x * 40), Math.round(y * 9), Math.round(z * 6)) - 0.5) * 0.35;
  // round 2: a belly-to-back value gradient with a lighter top (#6b4a34), so the body has form from above;
  // the scattered tuft flecks are gone (they read as dirt), the mane below carries the bristles
  const topCol = big ? 0x77604c : 0x6b4a34, under = 0x2a1e17;
  const furCol = (x, y, z, nx, ny) => {
    const k = Math.max(0, Math.min(1, ny * 0.5 + 0.5));
    return (k > 0.5 ? mix(hide, topCol, (k - 0.5) * 2) : mix(under, hide, k * 2)).multiplyScalar(1 + streak(x, y, z) * 0.25);
  };
  body.push(part(boarTorso(), furCol, null, 0.05, 25));
  // head at the front of the hump
  const headCol = big
    ? (x, y, z) => (z > 0.66 ? mix(hide, muzzle, Math.min(1, (z - 0.66) * 7)) : mix(hide, topCol, 0.4)) // grey muzzle over the top of the snout, seen from above
    : (x, y, z, nx, ny, nzz) => (z > 0.74 && nzz > 0.2 ? mix(hide, muzzle, Math.min(1, (z - 0.74) * 8)) : mix(hide, topCol, Math.max(0, ny) * 0.6));
  // round 2: head and snout 20% larger, like the stylised small animals
  body.push(part(boarHead(), headCol, M([0, 0.52, 0.58], [0.25, 0, 0], 1.2), 0.05, 25));
  // snout: a short tapered barrel with a pink disc, nostrils and a lip line
  body.push(part(lathe([[0, 0], [0.085, 0], [0.095, 0.05], [0.1, 0.11], [0, 0.12]], 18, 0.012, 2), muzzle, M([0, 0.34, 0.8], [Math.PI / 2 + 0.55, 0, 0], 1.18), 0.04));
  body.push(part(new THREE.CylinderGeometry(0.088, 0.09, 0.022, 20), snout, M([0, 0.268, 0.9], [Math.PI / 2 + 0.55, 0, 0], 1.18), 0.03));
  for (const s of [1, -1]) {
    body.push(part(new THREE.SphereGeometry(0.023, 8, 6), 0x5a2a2a, M([s * 0.04, 0.262, 0.915], [0, 0, 0], [1, 1.3, 0.6])));
    // tusks curve up and out from the lip
    const tusk = taperTube([[0, 0, 0], [s * 0.03, 0.04, 0.05], [s * 0.065, 0.12, 0.06], [s * 0.05, 0.17, 0.035]], 0.026, 0.006, 10, 7);
    body.push(part(tusk, (x, y) => mix(0xd8ccb0, ivory, Math.min(1, (y - 0.28) * 8)), M([s * 0.095, 0.28, 0.79], [0, 0, 0], 1.15), 0.02));
    // ears: leaf shapes, hide outside, pinkish inside, flopped forward
    const ear = new THREE.SphereGeometry(1, 12, 8);
    ear.scale(0.06, 0.11, 0.022);
    body.push(part(ear, hide, M([s * 0.16, 0.74, 0.46], [-0.35, s * 0.3, -s * 0.55], 1.15), 0.05));
    body.push(part(ear.clone(), 0x8a5a4a, M([s * 0.162, 0.735, 0.474], [-0.35, s * 0.3, -s * 0.55], [0.8, 0.86, 0.92]), 0.05));
    // cheek tufts and brow
    for (let k = 0; k < 3; k++) body.push(part(new THREE.ConeGeometry(0.03, 0.11, 6), dark, M([s * (0.17 + k * 0.01), 0.47 - k * 0.04, 0.5 - k * 0.04], [0.3, 0, -s * (1.7 + k * 0.2)]), 0.06));
    // a heavy brow ridge over the set-in eye
    body.push(part(new THREE.CapsuleGeometry(0.024, 0.08, 3, 6), dark, M([s * 0.14, 0.545, 0.7], [0.3, 0, s * 1.3]), 0.04));
  }
  // bristle mane: two staggered rows of thin cones down the spine, lighter tips; plus scattered tufts on the hump
  const r = rng(big ? 91 : 92);
  // round 2: one continuous mane that follows the spine curve (from the torso shape) from the brow to the rump,
  // thick at the hump, with light tips (#8a6a4a) so it reads from above
  const tipCol = big ? 0xb0a898 : 0x8a6a4a;
  for (let k = 0; k < 40; k++) {
    const t = 0.97 - (k / 39) * 0.86;
    const [, yTop, z] = boarShape(t, 0, 1);
    const hump = Math.exp(-((t - 0.7) * (t - 0.7)) / 0.03);
    const h = 0.08 + hump * 0.12 + r() * 0.03;
    for (const sx of [-0.035, 0, 0.035]) {
      const cone = new THREE.ConeGeometry(0.024 - Math.abs(sx) * 0.2, h * (sx ? 0.8 : 1), 5);
      cone.translate(0, h / 2, 0);
      body.push(part(cone, (x, yy) => mix(dark, tipCol, Math.max(0, Math.min(1, ((yy - yTop) / h - 0.25) * 1.5))), M([sx + (r() - 0.5) * 0.015, yTop - 0.035, z + (r() - 0.5) * 0.02], [-0.85 - r() * 0.25, 0, sx * 8]), 0.04));
    }
  }
  if (big) {
    // scar across the face, a grey brow and a notched ear
    // an old scar: one healed, slightly kinked line from brow to cheek
    // round 2: across the top of the head, thicker and pale so it shows from the play camera
    body.push(part(taperTube([[-0.06, 0.78, 0.5], [0.0, 0.79, 0.57], [0.06, 0.76, 0.63], [0.1, 0.71, 0.68]], 0.014, 0.008, 10, 5), 0xd8a090, null, 0));
  }
  // short tail with a tuft
  body.push(part(taperTube([[0, 0.56, -0.62], [0, 0.52, -0.69], [0.015, 0.45, -0.715], [0.025, 0.4, -0.71]], 0.022, 0.009, 10, 6), hide, null, 0.03));
  // a hair tassel at the tip: a few thin splayed strands, not a cone
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05, sp = 0.012 + (k % 2) * 0.008;
    body.push(part(taperTube([[0.025, 0.41, -0.71], [0.025 + Math.cos(a) * sp, 0.37, -0.71 + Math.sin(a) * sp], [0.025 + Math.cos(a) * sp * 2.2, 0.33 - (k % 3) * 0.01, -0.71 + Math.sin(a) * sp * 2.2]], 0.008, 0.002, 6, 4), mix(dark, 0x6e5848, (k % 3) * 0.25), null, 0.03));
  }
  const jaw = part(roundedBox(0.15, 0.05, 0.2, 0.024), muzzle, M([0, -0.03, 0.12], [0.45, 0, 0]), 0.04);
  return {
    blob: big ? 0.68 / 1.35 : 0.5, h: 0.9, scale: big ? 1.35 : 1,
    parts: [
      { name: 'body', geo: merge(body), mat: 'fur' },
      { name: 'eyes', geo: eyePair(0.15, 0.51, 0.7, 0.022), mat: 'eye' },
      { name: 'legs', geo: boarLeg(0.36, 0x3e2a1e, 0x16100c), mat: 'fur', pivots: [[0.17, 0.34, 0.3], [-0.17, 0.34, 0.3], [0.16, 0.34, -0.38], [-0.16, 0.34, -0.38]] },
      { name: 'jaw', geo: jaw, mat: 'fur', pivots: [[0, 0.31, 0.66]] },
    ],
  };
}

const ANIMALS = {};
export function animalDef(type) {
  if (!ANIMALS[type]) {
    const d = { mouse: mouseDef, raccoon: raccoonDef, hedgehog: hedgehogDef, crow: crowDef, fox: foxDef, boar: () => boarDef(false), bigboar: () => boarDef(true) }[type]();
    const body = d.parts.find((p) => p.name === 'body'), eyes = d.parts.find((p) => p.name === 'eyes');
    const skin = body.mat === 'feather' ? 'feather' : 'fur';
    body.geo = kit([[body.geo, skin], [eyes.geo, 'eye']]);
    d.parts = d.parts.filter((p) => p !== eyes);
    for (const p of d.parts) { if (p !== body) tag(p.geo, skin); p.mat = 'animal'; }
    ANIMALS[type] = d;
  }
  return ANIMALS[type];
}

// Coin (엽전): extruded circle with a square hole.
export function coinGeometry() {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.08, 0, Math.PI * 2, false);
  const h = new THREE.Path();
  h.moveTo(-0.022, -0.022); h.lineTo(-0.022, 0.022); h.lineTo(0.022, 0.022); h.lineTo(0.022, -0.022); h.lineTo(-0.022, -0.022);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.015, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 20 });
  g.translate(0, 0, -0.0075);
  return part(g, PAL.brass, null, 0.03);
}

// Stun star (five points), feather card, and a leaf card for set dressing.
export function starGeometry() {
  const s = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2, r = k % 2 ? 0.026 : 0.06;
    if (k === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 });
  g.translate(0, 0, -0.006);
  return part(g, 0xffd24a, null, 0);
}
