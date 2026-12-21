// NIGHTSAFE — Varden Deposit map: collision (static boxes + doors), line-of-sight, navigation grid, fallback geometry, baked level.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';
import * as LY from './nightsafe_layout.js';
export * from './nightsafe_layout.js';

export const BOXES = LY.BOXES;
export const ROOF = [-18, -22, 44, 32];   // directed cameras stay under ceilings in this box (outdoor areas excepted by ROOMS.out)
export const SITES = {};

// ---------- collision data ----------
export const AABBS = BOXES.map(([cx, cz, w, d, h, kind]) => ({ minX: cx - w / 2, maxX: cx + w / 2, minY: 0, maxY: h, minZ: cz - d / 2, maxZ: cz + d / 2, kind }));
// doors: each has an AABB that only counts while the door is closed (open = 0..1 slide amount, solid below 0.6)
export const DOOR_STATE = {};
for (const d of LY.DOORS) DOOR_STATE[d.id] = { ...d, open: 0, target: 0, box: { minX: d.x - d.w / 2, maxX: d.x + d.w / 2, minY: 0, maxY: d.h, minZ: d.z - d.d / 2, maxZ: d.z + d.d / 2, kind: 'door', id: d.id } };
const solidDoors = () => Object.values(DOOR_STATE).filter(d => d.open < 0.6).map(d => d.box);
let _solid = AABBS.slice();
export function refreshDoors() { _solid = AABBS.concat(solidDoors()); }
refreshDoors();
export function doorAt(x, z, r = 1.2) {
  let best = null, bd = r;
  for (const d of Object.values(DOOR_STATE)) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; best = d; } }
  return best;
}
export function roomAt(x, z) { for (const r of LY.ROOMS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r; return null; }

// Ray vs all solid boxes. Returns distance to nearest hit or maxD.
export function rayMap(ox, oy, oz, dx, dy, dz, maxD = 200) {
  let best = maxD;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  for (const b of _solid) {
    let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(tmin, 0);
  }
  if (dy < 0) { const t = -oy / dy; if (t < best) best = t; }
  return best;
}
export function lineClear(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-4) return true;
  return rayMap(a.x, a.y, a.z, dx / L, dy / L, dz / L, L) >= L - 0.05;
}
// Push a circle (x,z,r) out of all solid boxes. Low props (< 0.5 m) still block: no vaulting in this game.
export function collide(x, z, r) {
  for (let pass = 0; pass < 2; pass++) {
    for (const b of _solid) {
      if (x < b.minX - r - 0.01 || x > b.maxX + r + 0.01 || z < b.minZ - r - 0.01 || z > b.maxZ + r + 0.01) continue;
      const nx = Math.max(b.minX, Math.min(x, b.maxX)), nz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const ddx = x - nx, ddz = z - nz, d2 = ddx * ddx + ddz * ddz;
      if (d2 < r * r) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (r - d) / d; x += ddx * p; z += ddz * p; }
        else {
          const pens = [x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z];
          const m = pens.indexOf(Math.min(...pens));
          if (m === 0) x = b.minX - r; else if (m === 1) x = b.maxX + r; else if (m === 2) z = b.minZ - r; else z = b.maxZ + r;
        }
      }
    }
  }
  return { x, z };
}

// ---------- navigation grid + A* (0.5 m cells; doors count as open, bots wait at closed ones) ----------
const CS = 0.5, X0 = LY.BOUNDS.x0, Z0 = LY.BOUNDS.z0, GW = Math.ceil((LY.BOUNDS.x1 - X0) / CS), GH = Math.ceil((LY.BOUNDS.z1 - Z0) / CS);
const blocked = new Uint8Array(GW * GH);
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
  const x = X0 + (i + 0.5) * CS, z = Z0 + (j + 0.5) * CS;
  blocked[j * GW + i] = AABBS.some(b => x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4) ? 1 : 0;
}
// outside the walls: the lake and the bluff
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
  const x = X0 + (i + 0.5) * CS, z = Z0 + (j + 0.5) * CS;
  if (!roomAt(x, z)) blocked[j * GW + i] = 1;
}
const cell = (x, z) => [Math.max(0, Math.min(GW - 1, Math.floor((x - X0) / CS))), Math.max(0, Math.min(GH - 1, Math.floor((z - Z0) / CS)))];
function nearestFree(i, j) {
  if (!blocked[j * GW + i]) return [i, j];
  for (let r = 1; r < 10; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < GW && b < GH && !blocked[b * GW + a]) return [a, b];
  }
  return [i, j];
}
export function walkable(x, z) { const [i, j] = cell(x, z); return !blocked[j * GW + i]; }
export function findPath(fx, fz, tx, tz) {
  const [si, sj] = nearestFree(...cell(fx, fz)), [ti, tj] = nearestFree(...cell(tx, tz));
  const N = GW * GH, g = new Float32Array(N).fill(1e9), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const start = sj * GW + si, goal = tj * GW + ti;
  const heap = [[0, start]]; g[start] = 0;
  const push = (it) => { heap.push(it); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const h = (k) => { const i = k % GW, j = (k / GW) | 0; const a = Math.abs(i - ti), b = Math.abs(j - tj); return Math.max(a, b) + 0.414 * Math.min(a, b); };
  let iter = 0;
  while (heap.length && iter++ < 40000) {
    const [, k] = pop();
    if (k === goal) break;
    if (closed[k]) continue; closed[k] = 1;
    const i = k % GW, j = (k / GW) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
      const nk = b * GW + a;
      if (blocked[nk] || closed[nk]) continue;
      if (di && dj && (blocked[j * GW + a] || blocked[b * GW + i])) continue;
      const ng = g[k] + (di && dj ? 1.414 : 1);
      if (ng < g[nk]) { g[nk] = ng; came[nk] = k; push([ng + h(nk), nk]); }
    }
  }
  if (came[goal] < 0 && goal !== start) return [{ x: tx, z: tz }];
  const pts = [];
  for (let k = goal; k >= 0 && k !== start; k = came[k]) pts.push({ x: X0 + ((k % GW) + 0.5) * CS, z: Z0 + (((k / GW) | 0) + 0.5) * CS });
  pts.reverse();
  const out = []; let cur = { x: fx, z: fz }, idx = 0;
  while (idx < pts.length) {
    let far = idx;
    for (let q = Math.min(pts.length - 1, idx + 40); q > idx; q--) {
      if (clearStatic(cur, pts[q])) { far = q; break; }
    }
    out.push(pts[far]); cur = pts[far]; idx = far + 1;
  }
  out.push({ x: tx, z: tz });
  return out;
}
// string-pulling only against static geometry (doors are handled by the bots)
function rayStatic(ox, oz, dx, dz, maxD) {
  let best = maxD; const ix = 1 / dx, iz = 1 / dz;
  for (const b of AABBS) {
    let t1 = (b.minX - 0.3 - ox) * ix, t2 = (b.maxX + 0.3 - ox) * ix;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (b.minZ - 0.3 - oz) * iz; t2 = (b.maxZ + 0.3 - oz) * iz;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(tmin, 0);
  }
  return best;
}
function clearStatic(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if (L < 1e-3) return true;
  if (rayStatic(a.x, a.z, dx / L, dz / L, L) < L - 0.05) return false;
  const n = Math.ceil(L / CS); for (let s = 1; s < n; s++) if (!walkable(a.x + dx * s / n, a.z + dz * s / n)) return false;
  return true;
}

// ---------- fallback geometry (no baked level) ----------
const COL = { yardwall: 0x6b6862, ext: 0x8c8478, wall: 0xcfc6b4, hallwall: 0xd9cfb8, vaultwall: 0x6d7378, rockwall: 0x5b5a55, stone: 0x77726a, rock: 0x4c4a45,
  quay: 0x8a8680, van: 0x2a2e36, skip: 0x2f5a3a, pallet: 0x9a7a4a, racking: 0x3a5a8a, crate: 0x8a6a3a, forklift: 0xd8a020, table: 0x7a6a5a, lockers: 0x5a6a7a,
  bench: 0x6a4a2a, consoles: 0x2a2c30, servers: 0x1c1e22, cabinet: 0x8a8e92, desk: 0x5a3a22, shelves: 0x6a4a2a, safe: 0x3a3c40, counter: 0x4a2a18,
  column: 0xe0d8c4, infodesk: 0x4a2a18, rope: 0xb08a3a, booth: 0x5a4a3a, boxes: 0xb08a48, cage: 0x8a8a8a, trolley: 0x7a7a7a, nets: 0x5a6a4a };
export function buildMap(scene) {
  const group = new THREE.Group();
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(LY.BOUNDS.x1 - LY.BOUNDS.x0, LY.BOUNDS.z1 - LY.BOUNDS.z0), new THREE.MeshLambertMaterial({ color: 0x5a5650 }));
  fl.rotation.x = -Math.PI / 2; fl.position.set((LY.BOUNDS.x0 + LY.BOUNDS.x1) / 2, 0, (LY.BOUNDS.z0 + LY.BOUNDS.z1) / 2); group.add(fl);
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, h / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: COL[k] || 0x888888 })));
  scene.add(group);
  return group;
}

// ---------- baked level (Blender): map.glb + lightmap.png + lighting.json ----------
export async function loadBaked(scene, base = 'assets/') {
  try {
    const L = new GLTFLoader();
    const [lv, lmTex, lighting] = await Promise.all([
      L.loadAsync(base + 'map.glb'), new THREE.TextureLoader().loadAsync(base + 'lightmap.png'), fetch(base + 'lighting.json').then(r => r.json()),
    ]);
    lmTex.flipY = false; lmTex.channel = 1; lmTex.colorSpace = THREE.SRGBColorSpace;
    const env = scene.environment;
    const LM_LINE = 'reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;';
    const lmCurve = lighting.lm_pow ? sh => { sh.fragmentShader = sh.fragmentShader.replace(LM_LINE,
      `reflectedLight.indirectDiffuse += ${(+lighting.lm_gain || 1).toFixed(4)} * pow( lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI, vec3( ${(+lighting.lm_pow).toFixed(4)} ) );`); } : null;
    const dyn = {};
    lv.scene.traverse(o => {
      if (o.name && o.name.startsWith('dyn_')) dyn[o.name.slice(4)] = o;
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => {
        const glossy = /steel|brass|marble|glass|chrome|wet|lacquer|terrazzo|polish/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (/^fx_glass|^glass_sky/.test(m.name)) return new THREE.MeshBasicMaterial({ name: m.name, color: 0x9fb4c8, transparent: true, opacity: 0.16, envMap: env, reflectivity: 0.6, combine: THREE.AddOperation, depthWrite: false });
        if (/^water/.test(m.name)) return new THREE.MeshBasicMaterial({ name: m.name, color: 0x0a1820, envMap: env, reflectivity: 0.5, combine: THREE.AddOperation });
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        const bm = new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lmCurve ? 1 : lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /brass|chrome/.test(m.name) ? 0.3 : /marble|terrazzo|polish|lacquer/.test(m.name) ? 0.12 : 0.06, combine: THREE.AddOperation });
        if (lmCurve) bm.onBeforeCompile = lmCurve;
        return bm;
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      if (!o.name.startsWith('dyn_') && !(o.parent && o.parent.name.startsWith('dyn_'))) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    });
    scene.add(lv.scene);
    return { lighting, dyn, root: lv.scene };
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
