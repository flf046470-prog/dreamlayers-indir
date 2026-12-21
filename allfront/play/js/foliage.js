// ALLFRONT foliage realism: the source maps carry trees as solid low-poly crowns. At map load every
// crown gets a shell of alpha-cut leaf / needle cards scattered over its surface (one InstancedMesh per
// crown material), the crown itself is darkened into an inner-shadow core, and everything sways in the wind.
import * as THREE from './three.module.js';

const LEAF = /^(leaf|olive_leaf|bougainvillea)$/i, NEEDLE = /(pine|needle|cypress|foliage)/i, SKIP = /(bark|trunk|palm|canopy|grass)/i;
const wind = { value: 0 };
const texCache = {};
function tex(url) {
  if (!texCache[url]) { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texCache[url] = t; }
  return texCache[url];
}
function windify(mat, amp) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wp = instanceMatrix[3].xyz;
      #else
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
      #endif
      float ph = wp.x * 0.21 + wp.z * 0.17;
      float sw = sin(uWind * 1.3 + ph) * 0.6 + sin(uWind * 2.9 + ph * 1.7) * 0.25;
      #ifdef USE_INSTANCING
        transformed.xz += vec2(sw, sw * 0.6) * ${amp.toFixed(3)} * (uv.y + 0.2);
      #else
        transformed.xz += vec2(sw, sw * 0.6) * ${amp.toFixed(3)} * 0.25 * clamp(wp.y * 0.08, 0.0, 1.0);
      #endif`);
  };
  mat.customProgramCacheKey = () => 'af-wind-' + amp;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3();
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _r = new THREE.Vector3(), _up = new THREE.Vector3(0, 0, 1);

// roots: objects the map just added; base: asset url prefix of ALLFRONT's own assets ('assets/')
const coreCache = {};
function coreTex(url) {
  if (!coreCache[url]) { const t = tex(url).clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.needsUpdate = true; coreCache[url] = t; }
  return coreCache[url];
}

export function enhanceFoliage(roots, scene, { budget = 16000, lowSpec = false } = {}) {
  const crowns = [];
  for (const r of roots) r.traverse?.((o) => {
    if (!o.isMesh || !o.material || o.isInstancedMesh) return;
    const nm = o.material.name || '';
    if (SKIP.test(nm)) return;
    if (LEAF.test(nm) || NEEDLE.test(nm)) crowns.push(o);
  });
  if (!crowns.length) return [];
  // world-space triangle list per crown, with area
  let total = 0;
  const jobs = crowns.map((o) => {
    o.updateWorldMatrix(true, false);
    const g = o.geometry, pos = g.attributes.position, idx = g.index, tris = [];
    const n = idx ? idx.count / 3 : pos.count / 3;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const i0 = idx ? idx.getX(i * 3) : i * 3, i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1, i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
      _a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld); _b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld); _c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
      const ar = _n.subVectors(_b, _a).cross(_r.subVectors(_c, _a)).length() * 0.5;
      if (ar < 1e-5) continue;
      area += ar; tris.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z, area);
    }
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const d = _p.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld).setY(0).length();
    const w = area / Math.max(1, d / 25) ** 2;               // near (playable) trees get the card budget first
    total += w;
    return { o, tris, area, w, nt: tris.length / 10 };
  });
  const out = [];
  const plane = new THREE.PlaneGeometry(1, 1); plane.translate(0, 0.5, 0);
  for (const j of jobs) {
    const o = j.o, src = o.material, isLeaf = LEAF.test(src.name);
    // crown core: darker, rougher - it now reads as the shadowed inside of the canopy
    const core = src.clone(); core.color = (src.color || new THREE.Color(0x4a6a3a)).clone().multiplyScalar(src.map ? 0.8 : 0.62);
    core.map = coreTex(LEAF.test(src.name) ? 'assets/leaf_card.png' : 'assets/needle_card.png'); if (!src.map) core.color.multiplyScalar(1.5);
    core.roughness = 0.95; core.metalness = 0; windify(core, 0.06); o.material = core;
    if (!j.nt) continue;
    const meanTri = j.area / j.nt, size = THREE.MathUtils.clamp(Math.sqrt(meanTri) * (isLeaf ? 1.6 : 1.7), 0.4, isLeaf ? 3.0 : 2.2);
    let count = Math.round(j.area / (size * size * (isLeaf ? 0.11 : 0.16)));
    count = Math.min(count, Math.round(budget * j.w / total) + 40, lowSpec ? 3000 : 9000);
    if (count < 4) continue;
    const mat = new THREE.MeshStandardMaterial({
      map: tex(isLeaf ? 'assets/leaf_card.png' : 'assets/needle_card.png'), alphaTest: 0.45, side: THREE.DoubleSide,
      color: (src.color || new THREE.Color(0x5a7a40)).clone().multiplyScalar(isLeaf ? 1.25 : (src.map ? 0.95 : 1.0)), roughness: 0.82, metalness: 0,
    });
    windify(mat, isLeaf ? 0.08 : 0.05);
    const im = new THREE.InstancedMesh(plane, mat, count);
    im.name = 'af_foliage_' + src.name; im.castShadow = false; im.receiveShadow = false;
    const T = j.tris, col = new THREE.Color();
    for (let k = 0; k < count; k++) {
      // area-weighted triangle pick (binary search on the cumulative area)
      const x = Math.random() * j.area; let lo = 0, hi = j.nt - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (T[mid * 10 + 9] < x) lo = mid + 1; else hi = mid; }
      const b = lo * 10;
      _a.set(T[b], T[b + 1], T[b + 2]); _b.set(T[b + 3], T[b + 4], T[b + 5]); _c.set(T[b + 6], T[b + 7], T[b + 8]);
      let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      _p.copy(_a).addScaledVector(_r.subVectors(_b, _a), u).addScaledVector(_n.subVectors(_c, _a), v);
      _n.subVectors(_b, _a).cross(_r.subVectors(_c, _a)).normalize();
      const sz = size * (0.7 + Math.random() * 0.6);
      _p.addScaledVector(_n, -sz * 0.18);                       // root the card just inside the crown
      // card stands out of the surface: its up axis leans along the normal, its face turned at random
      _r.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.1).add(_n).normalize();
      _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _r);
      _q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2));
      _s.set(sz, sz, sz); _m.compose(_p, _q, _s); im.setMatrixAt(k, _m);
      // per-card hue/brightness jitter, sun side brighter
      const l = (isLeaf ? 0.78 : 0.85) + Math.random() * (isLeaf ? 0.34 : 0.2) + Math.max(0, _n.y) * 0.12;
      col.setRGB(l * (0.95 + Math.random() * 0.1), l, l * (0.9 + Math.random() * 0.12)); im.setColorAt(k, col);
    }
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere(); im.frustumCulled = true;
    scene.add(im); out.push(im);
  }
  return out;
}

export function tickFoliage(t) { wind.value = t; }
