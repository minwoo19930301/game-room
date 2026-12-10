// Portraits for the build menu, the tower menu and the next-wave chip.
// Each model is rendered once at startup into a corner of the main canvas and copied to a 2D canvas
// in the same task (the drawing buffer is still valid then), so tone mapping and the environment match the yard.
import * as THREE from 'three';
import { makeTower, animalDef, materials } from './models.js?v=1';

export function renderPortraits(view, { size = 112, towers = ['sling', 'ember', 'brazier', 'gong'], animals = ['mouse', 'raccoon', 'hedgehog', 'crow', 'fox', 'boar', 'bigboar'] } = {}) {
  const r = view.renderer;
  const out = { tower: {}, animal: {} };
  const scene = new THREE.Scene();
  scene.environment = view.scene.environment;
  const hemi = new THREE.HemisphereLight(0xfff0d8, 0x6b5640, 1.0);
  const key = new THREE.DirectionalLight(0xffe2b8, 2.6);
  key.position.set(2, 4, 4);
  const rim = new THREE.DirectionalLight(0xbcd0ff, 0.8);
  rim.position.set(-3, 2, -3);
  scene.add(hemi, key, rim);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
  const dpr = r.getPixelRatio();
  const dev = Math.round(size * dpr);
  const canvasH = r.domElement.height;
  const prevClear = new THREE.Color();
  r.getClearColor(prevClear);
  const prevAlpha = r.getClearAlpha();
  const prevExp = r.toneMappingExposure;
  const prevShadow = r.shadowMap.enabled;
  r.shadowMap.enabled = false;
  r.toneMappingExposure = 1.05;
  r.setScissorTest(true);
  r.setViewport(0, 0, size, size);
  r.setScissor(0, 0, size, size);
  r.setClearColor(0xf3e4c2, 1);
  const box = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3();

  function shoot(obj, { pitch = 0.32, yaw = 0.55, fill = 0.86, lift = 0 } = {}) {
    scene.add(obj);
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    box.getCenter(c); box.getSize(sz);
    c.y += lift * sz.y;
    const rad = Math.max(sz.x, sz.y, sz.z) * 0.62;
    const dist = rad / Math.sin((camera.fov * Math.PI / 180) / 2) * (1 / fill) * 0.92;
    camera.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * dist, c.y + Math.sin(pitch) * dist, c.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(c);
    camera.updateProjectionMatrix();
    r.clear();
    r.render(scene, camera);
    const cv = document.createElement('canvas');
    cv.width = cv.height = dev;
    cv.getContext('2d').drawImage(r.domElement, 0, canvasH - dev, dev, dev, 0, 0, dev, dev);
    scene.remove(obj);
    return cv.toDataURL('image/png');
  }

  try {
    for (const k of towers) for (let l = 1; l <= 3; l++) {
      const g = makeTower(k, l);
      out.tower[k + l] = shoot(g, { pitch: 0.3, yaw: k === 'gong' ? 0.25 : 0.5, fill: 0.95, lift: 0.04 });
    }
    const MAT = materials();
    for (const t of animals) {
      const def = animalDef(t);
      const g = new THREE.Group();
      for (const p of def.parts) {
        const piv = p.pivots || [[0, 0, 0]];
        for (const pv of piv) {
          const m = new THREE.Mesh(p.geo, MAT.animal);
          m.position.set(pv[0], pv[1], pv[2]);
          g.add(m);
        }
      }
      if (def.scale) g.scale.setScalar(def.scale);
      out.animal[t] = shoot(g, { pitch: 0.28, yaw: 0.9, fill: t === 'crow' ? 1.0 : 1.08 });
    }
  } finally {
    r.setScissorTest(false);
    r.setClearColor(prevClear, prevAlpha);
    r.toneMappingExposure = prevExp;
    r.shadowMap.enabled = prevShadow;
    r.setViewport(0, 0, r.domElement.width / dpr, r.domElement.height / dpr);
  }
  return out;
}
