// BLACKDAMP level: the baked mine (two lightmaps: power off / power on), the walk grid from layout.js,
// circle collision, grid line of sight, A* paths, swinging air doors, the cage and its gate.
import * as THREE from './three.module.js';
import { GLTFLoader } from './GLTFLoader.js';
import { LAYOUT } from './layout.js';

export const L = LAYOUT;
export const CELL = L.cell, X0 = L.x0, Z0 = L.z0, NX = L.nx, NZ = L.nz;
export const REG = L.regions;
export const regionByName = Object.fromEntries(REG.map((r, i) => [r.name, Object.assign(r, { idx: i })]));

// ---------- grid ----------
export const grid = new Int16Array(NX * NZ);            // region index + 1, 0 = rock
{ let k = 0; const R = L.rle; for (let i = 0; i < R.length; i += 2) { grid.fill(R[i], k, k + R[i + 1]); k += R[i + 1]; } }
const WALK = new Set(['road', 'room', 'door', 'work', 'face']);
const walkBase = new Uint8Array(NX * NZ);
for (let k = 0; k < grid.length; k++) { const g = grid[k]; walkBase[k] = g > 0 && WALK.has(REG[g - 1].kind) ? 1 : 0; }
export const state = { cageHere: true, power: 0, doors: {} };
// each dynamic door leaf sits in a 'door' region of the grid (state.doors is keyed by that region's name)
export const doorRegion = Object.fromEntries(L.doors.map(d => {
  const cx = (d.x0 + d.x1) / 2, r = REG.find(r => r.kind === 'door' && cx >= r.x0 && cx <= r.x1 && d.z >= r.z0 && d.z <= r.z1);
  return [d.id, r ? r.name : null];
}));
export const ij = (x, z) => [Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL)];
export const cellX = (i) => X0 + (i + 0.5) * CELL, cellZ = (j) => Z0 + (j + 0.5) * CELL;
export function regionAt(x, z) { const [i, j] = ij(x, z); if (i < 0 || j < 0 || i >= NX || j >= NZ) return null; const g = grid[j * NX + i]; return g ? REG[g - 1] : null; }
// blocked for walking: rock, the shaft (unless the cage is at the landing), shut doors (forDoor: the creature can force them)
export function blockedCell(i, j, throughDoors = false) {
  if (i < 0 || j < 0 || i >= NX || j >= NZ) return true;
  const k = j * NX + i, g = grid[k];
  if (!g) return true;
  const r = REG[g - 1];
  if (r.kind === 'cage') return !state.cageHere;   // the yard shutter: passable only when raised
  if (!walkBase[k]) return true;
  if (!throughDoors && state.doors[r.name] && state.doors[r.name].open < 0.6) return true;
  return false;
}
export const walkable = (x, z, throughDoors = false) => { const [i, j] = ij(x, z); return !blockedCell(i, j, throughDoors); };

// solid props the grid does not know about (x0, z0, x1, z1)
export const PROPS = [
  [-5.2, -7.1, -4.0, -6.1],
  [-3.8, -7.2, -2.6, -6.2],
  [-5.4, 5.9, -4.2, 6.9],
  [-3.9, 6.0, -2.7, 7.0],
  [-1.0, 5.2, 2.6, 7.6],
  [3.7, -7.9, 5.9, -7.0],
  [0.6, -7.9, 2.0, -6.5],
  [21.7, -1.95, 22.3, -1.45],
  [46.7, -1.95, 47.3, -1.45],
  [60.2, -1.95, 60.8, -1.45],
  [43.75, 1.35, 44.25, 1.85],
  [9.6, -11.8, 18.0, -8.6],
  [12.4, -14.95, 15.6, -14.0],
  [17.8, -14.9, 19.8, -13.7],
  [8.05, -8.0, 8.6, -5.4],
  [18.2, -5.4, 19.7, -3.6],
  [27.55, -20.45, 30.45, -17.55],
  [27.55, -14.45, 30.45, -11.55],
  [34.55, -20.45, 37.45, -17.55],
  [34.55, -14.45, 37.45, -11.55],
  [40.2, -12.6, 41.8, -11.4],
  [40.2, -16.6, 41.8, -15.4],
  [42.4, -4.55, 43.6, -3.85],
  [50.5, -9.0, 53.5, -8.0],
  [55.0, -9.0, 58.0, -8.0],
  [71.0, -12.0, 71.9, -5.0],
  [64.0, -8.2, 69.0, -7.2],
  [62.1, -13.9, 65.1, -12.9],
  [12.3, 7.0, 14.7, 8.0],
  [18.2, 3.05, 20.0, 5.5],
  [8.02, 8.0, 9.0, 11.4],
  [25.3, 4.17, 27.1, 5.03],
  [24.55, 8.9, 25.45, 9.5],
  [23.0, 15.2, 27.4, 16.7],
  [29.78, 19.78, 30.22, 20.22],
  [31.38, 19.78, 31.82, 20.22],
  [32.98, 19.78, 33.42, 20.22],
  [30.5, 26.3, 33.5, 26.7],
  [36.5, 26.3, 39.5, 26.7],
  [45.8, 28.6, 47.9, 29.9],
  [56.4, 23.8, 59.6, 24.2],
  [64.4, 23.8, 67.6, 24.2],
  [72.4, 23.8, 75.6, 24.2],
  [57.8, 42.2, 58.2, 45.8],
  [73.8, 42.2, 74.2, 45.8],
  [64.2, 36.3, 67.8, 36.7],
  [64.2, 51.3, 67.8, 51.7],
  [56.25, 34.25, 56.95, 34.95],
  [56.25, 53.05, 56.95, 53.75],
  [75.05, 34.25, 75.75, 34.95],
  [75.05, 53.05, 75.75, 53.75],
  [44.3, 41.8, 45.7, 43.2],
  [44.3, 46.8, 45.7, 48.2],
  [49.6, 44.1, 51.4, 45.9],
  [53.6, 50.6, 54.4, 51.4],
  [46.0, 51.2, 49.0, 51.6],
  [40.0, 38.7, 40.3, 49.3],
  [79.55, 38.05, 80.45, 38.95],
  [83.05, 38.05, 83.95, 38.95],
  [86.55, 38.05, 87.45, 38.95],
  [79.55, 41.05, 80.45, 41.95],
  [79.55, 49.55, 80.45, 50.45],
  [83.55, 50.05, 84.45, 50.95],
  [87.55, 50.05, 88.45, 50.95],
  [90.6, 40.0, 91.4, 48.0],
  [77.8, 50.9, 78.6, 51.5],
  [91.5, 36.55, 92.9, 37.45],
  [100.0, 17.3, 102.4, 18.2],
  [100.1, 29.7, 101.5, 30.7],
];

// cells a prop touches (with a margin): the path search keeps clear of them, so the creature does not try gaps it cannot fit
const propCell = new Uint8Array(NX * NZ);
function rebuildPropCells() { propCell.fill(0); for (const b of PROPS) {   // a cell is shut when its centre is inside the prop grown by 0.15 m (thin props grow to the nearest cell centre)
  const ex = b[2] - b[0] < CELL ? CELL / 2 : 0.15, ez = b[3] - b[1] < CELL ? CELL / 2 : 0.15;
  for (let j = 0; j < NZ; j++) { const z = Z0 + (j + 0.5) * CELL; if (z < b[1] - ez || z > b[3] + ez) continue;
    for (let i = 0; i < NX; i++) { const x = X0 + (i + 0.5) * CELL; if (x >= b[0] - ex && x <= b[2] + ex) propCell[j * NX + i] = 1; } }
} }
rebuildPropCells();
const pathBlocked = (i, j, thr) => blockedCell(i, j, thr) || propCell[j * NX + i] === 1;
// circle vs blocked cells and props: returns the pushed-out position
export function collide(x, z, r, throughDoors = false) {
  for (let it = 0; it < 3; it++) {
    const i0 = Math.floor((x - r - X0) / CELL), i1 = Math.floor((x + r - X0) / CELL), j0 = Math.floor((z - r - Z0) / CELL), j1 = Math.floor((z + r - Z0) / CELL);
    let moved = false;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!blockedCell(i, j, throughDoors)) continue;
      const cx0 = X0 + i * CELL, cz0 = Z0 + j * CELL;
      const px = Math.max(cx0, Math.min(x, cx0 + CELL)), pz = Math.max(cz0, Math.min(z, cz0 + CELL));
      let dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-6) { dx = x - (cx0 + CELL / 2); dz = z - (cz0 + CELL / 2); d = Math.hypot(dx, dz) || 1; x = cx0 + CELL / 2 + dx / d * (CELL * 0.71 + r); z = cz0 + CELL / 2 + dz / d * (CELL * 0.71 + r); }
        else { x = px + dx / d * r; z = pz + dz / d * r; }
        moved = true;
      }
    }
    for (const b of PROPS) {
      const px = Math.max(b[0], Math.min(x, b[2])), pz = Math.max(b[1], Math.min(z, b[3]));
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-6) {   // centre inside: leave by the nearest side
          const o = [x - b[0], b[2] - x, z - b[1], b[3] - z], m = Math.min(...o), k = o.indexOf(m);
          if (k === 0) x = b[0] - r; else if (k === 1) x = b[2] + r; else if (k === 2) z = b[1] - r; else z = b[3] + r;
        } else { x = px + dx / d * r; z = pz + dz / d * r; }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x, z };
}

// line of sight over the grid (eye height above the props); sampled every quarter cell
export function lineClear(ax, az, bx, bz, throughDoors = false) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (CELL * 0.5));
  for (let k = 1; k < n; k++) {
    const t = k / n, [i, j] = ij(ax + (bx - ax) * t, az + (bz - az) * t);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return false;
    const g = grid[j * NX + i]; if (!g) return false;
    const r = REG[g - 1];
    if (r.kind === 'pit' || r.kind === 'tank' || (r.kind === 'cage' && state.cageHere)) continue;   // open water / glass you can see across
    if (!walkBase[j * NX + i]) return false;
    if (!throughDoors && state.doors[r.name] && state.doors[r.name].open < 0.4) return false;
  }
  return true;
}
// distance along a ray to the first wall (for the lamp beam / camera placement)
export function rayDist(x, z, dx, dz, max = 30) {
  const step = CELL * 0.4;
  for (let t = step; t < max; t += step) if (!walkable(x + dx * t, z + dz * t, false) && !regionIsOpen(x + dx * t, z + dz * t)) return t;
  return max;
}
function regionIsOpen(x, z) { const r = regionAt(x, z); return !!r && (r.kind === 'pit' || (r.kind === 'cage' && state.cageHere)); }

// ---------- A* on the grid (8-connected, no corner cutting) ----------
const gScore = new Float32Array(NX * NZ), came = new Int32Array(NX * NZ), stamp = new Uint32Array(NX * NZ), closedS = new Uint32Array(NX * NZ);
let curStamp = 0;
const heap = { a: [], f: [] };
function hpush(k, f) { const A = heap.a, F = heap.f; A.push(k); F.push(f); let i = A.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (F[p] <= F[i]) break; [A[p], A[i]] = [A[i], A[p]]; [F[p], F[i]] = [F[i], F[p]]; i = p; } }
function hpop() { const A = heap.a, F = heap.f, top = A[0], lastA = A.pop(), lastF = F.pop(); if (A.length) { A[0] = lastA; F[0] = lastF; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < A.length && F[l] < F[m]) m = l; if (r < A.length && F[r] < F[m]) m = r; if (m === i) break; [A[m], A[i]] = [A[i], A[m]]; [F[m], F[i]] = [F[i], F[m]]; i = m; } } return top; }
function nearestOpen(i, j, throughDoors) {
  if (!pathBlocked(i, j, throughDoors)) return [i, j];
  for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && !pathBlocked(i + di, j + dj, throughDoors)) return [i + di, j + dj];
  return null;
}
// cost(k) lets the caller steer (e.g. the creature avoids a burning flare): extra cost per cell
export function findPath(fx, fz, tx, tz, opts = {}) {
  const thr = opts.throughDoors !== false, extra = opts.cost || null, maxN = opts.maxNodes || 40000;
  const s = nearestOpen(...ij(fx, fz), thr), t = nearestOpen(...ij(tx, tz), thr);
  if (!s || !t) return null;
  curStamp++; heap.a.length = 0; heap.f.length = 0;
  const sk = s[1] * NX + s[0], tk = t[1] * NX + t[0];
  gScore[sk] = 0; stamp[sk] = curStamp; came[sk] = -1; hpush(sk, 0);
  let n = 0, found = false;
  while (heap.a.length && n++ < maxN) {
    const k = hpop(); if (closedS[k] === curStamp) continue; closedS[k] = curStamp;
    if (k === tk) { found = true; break; }
    const i = k % NX, j = (k - i) / NX;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (pathBlocked(ni, nj, thr)) continue;
      if (di && dj && (pathBlocked(i + di, j, thr) || pathBlocked(i, j + dj, thr))) continue;
      const nk = nj * NX + ni; if (closedS[nk] === curStamp) continue;
      let c = (di && dj ? 1.4142 : 1);
      const g = grid[nk], r = REG[g - 1];
      if (state.doors[r.name] && state.doors[r.name].open < 0.6) c += 6;   // forcing a door costs time
      if (extra) c += extra(ni, nj);
      const ng = gScore[k] + c;
      if (stamp[nk] !== curStamp || ng < gScore[nk]) {
        stamp[nk] = curStamp; gScore[nk] = ng; came[nk] = k;
        const hx = Math.abs(ni - t[0]), hz = Math.abs(nj - t[1]);
        hpush(nk, ng + (hx + hz) + (1.4142 - 2) * Math.min(hx, hz));
      }
    }
  }
  if (!found) return null;
  const cells = []; for (let k = tk; k !== -1; k = came[k]) cells.push(k);
  cells.reverse();
  // string pulling: keep a waypoint only where the straight line is blocked
  const pts = cells.map(k => [cellX(k % NX), cellZ(Math.floor(k / NX))]);
  const out = [pts[0]]; let a = 0;
  for (let b = 2; b < pts.length; b++) {
    if (!clearWide(pts[a], pts[b], thr)) { out.push(pts[b - 1]); a = b - 1; }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function clearWide(a, b, thr) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 1e-3) return true;
  const nx = -(b[1] - a[1]) / d * 0.3, nz = (b[0] - a[0]) / d * 0.3;
  for (const o of [0, 1, -1]) {
    const ax = a[0] + nx * o, az = a[1] + nz * o, bx = b[0] + nx * o, bz = b[1] + nz * o;
    const n = Math.ceil(d / (CELL * 0.5));
    for (let k = 1; k < n; k++) { const t = k / n, [i, j] = ij(ax + (bx - ax) * t, az + (bz - az) * t); if (pathBlocked(i, j, thr)) return false; }
  }
  return true;
}
// a random walkable point in a region (for roaming)
export function randomPointIn(r, rnd) {
  for (let k = 0; k < 40; k++) {
    const x = r.x0 + 0.5 + rnd() * (r.x1 - r.x0 - 1), z = r.z0 + 0.5 + rnd() * (r.z1 - r.z0 - 1);
    if (walkable(x, z, true)) return [x, z];
  }
  return [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
}

// ---------- the baked mine ----------
export const lm = { power: { value: 0 }, flick: { value: 1 } };   // shared uniforms: 0 = emergency lighting only, 1 = mains on
export const level = { root: null, chunks: [], doors: {}, cage: null, gate: null, water: null, glass: [], emerg: [], lighting: null, meshes: [] };
const LM_CHUNK = /* glsl */`
#if defined( RE_IndirectDiffuse )
  #ifdef USE_LIGHTMAP
    // baked light with a gentle curve (gain * x^pow) that lifts the dim tunnel walls without blowing out the fittings
    vec3 lmOff = uLmCurve.x * pow( texture2D( lightMap, vLightMapUv ).rgb * uLmOff, vec3( uLmCurve.y ) );
    vec3 lmOn = uLmCurve.z * pow( texture2D( lightMap2, vLightMapUv ).rgb * uLmOn, vec3( uLmCurve.w ) );
    irradiance += mix( lmOff, lmOn, clamp( uPower * uFlick, 0.0, 1.0 ) ) * 3.14159265;
  #endif
  #if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
    iblIrradiance += getIBLIrradiance( geometryNormal );
  #endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  #ifdef USE_ANISOTROPY
    radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
  #else
    radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
  #endif
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif
`;
// jellyfish tanks: glowing bells drifting up through violet water (world-space, so no UVs are needed)
export const jellyTime = { value: 0 };
function jellyMaterial() {
  return new THREE.ShaderMaterial({
    name: 'lamp_jelly', uniforms: { uT: jellyTime },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uT; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec2 p = vec2(atan(vW.z - 45.0, vW.x - 47.0) * 3.0 + vW.x * 1.7 + vW.z * 1.3, vW.y);
        vec3 col = mix(vec3(0.004, 0.008, 0.03), vec3(0.03, 0.012, 0.07), smoothstep(0.4, 2.8, vW.y));
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          vec2 q = p * (1.2 + fk * 0.5) + vec2(fk * 3.7, -uT * (0.12 + fk * 0.05));
          vec2 c = floor(q), f = fract(q) - 0.5;
          float r = h(c + fk);
          if (r > 0.55) {
            vec2 o = f - vec2((h(c + 7.0) - 0.5) * 0.4, (h(c + 3.0) - 0.5) * 0.3 + 0.05 * sin(uT * 2.0 + r * 20.0));
            float bell = smoothstep(0.2, 0.1, length(o * vec2(1.0, 1.6))) * step(-0.04, o.y);
            float ten = smoothstep(0.035, 0.0, abs(o.x + 0.03 * sin(o.y * 30.0 + uT * 3.0))) * step(o.y, 0.0) * smoothstep(-0.45, 0.0, o.y);
            vec3 jc = mix(vec3(1.0, 0.45, 0.62), vec3(0.45, 0.95, 0.9), h(c + 11.0));
            col += jc * (bell * 0.55 + ten * 0.22) / (1.0 + fk * 0.8);
          }
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
export async function loadLevel(scene, base = 'assets/', onProgress) {
  const loader = new GLTFLoader(), TL = new THREE.TextureLoader();
  const [gl, lmOff, lmOn, lighting] = await Promise.all([
    loader.loadAsync(base + 'map.glb', e => onProgress && e.total && onProgress(e.loaded / e.total)),
    TL.loadAsync(base + 'lightmap_off.png'), TL.loadAsync(base + 'lightmap_on.png'),
    fetch(base + 'lighting.json').then(r => r.json()),
  ]);
  for (const t of [lmOff, lmOn]) { t.flipY = false; t.channel = 1; t.colorSpace = THREE.SRGBColorSpace; }
  level.lighting = lighting;
  const uni = { lightMap2: { value: lmOn }, uLmOff: { value: lighting.lm_scale_off }, uLmOn: { value: lighting.lm_scale_on }, uPower: lm.power, uFlick: lm.flick,
    uLmCurve: { value: new THREE.Vector4(lighting.lm_gain_off ?? 2.5, lighting.lm_pow_off ?? 0.8, lighting.lm_gain_on ?? 3.4, lighting.lm_pow_on ?? 0.7) } };
  level.lmUniforms = uni;
  const patch = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.fragmentShader = 'uniform sampler2D lightMap2; uniform float uLmOff, uLmOn, uPower, uFlick; uniform vec4 uLmCurve;\n' + sh.fragmentShader.replace('#include <lights_fragment_maps>', LM_CHUNK);
  };
  const convCache = new Map();
  const conv = (m) => {
    if (convCache.has(m)) return convCache.get(m);
    const n = m.name || '';
    let out;
    if (n === 'lamp_glass') { out = new THREE.MeshBasicMaterial({ name: n, color: 0x110f0c }); level.glass.push(out); }
    else if (n.startsWith('lamp_jelly')) { out = jellyMaterial(); }
    else if (/^lamp_(view|aqua|yard)/.test(n)) {   // tank life support and the street: on their own supply, always lit
      out = new THREE.MeshBasicMaterial({ name: n, map: m.map || m.emissiveMap || null, color: m.emissive && m.emissive.getHex() ? m.emissive.clone() : (m.color || new THREE.Color(1, 1, 1)) });
      if (out.map) out.color.setRGB(1, 1, 1).multiplyScalar(n === 'lamp_view' ? 0.85 : 1);
    }
    else if (n === 'glass' || /^fx_glass/.test(n)) { out = new THREE.MeshBasicMaterial({ name: n, color: 0x2a8a8c, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); }
    else if (/^lamp_(emerg|red|exit)/.test(n)) { out = new THREE.MeshBasicMaterial({ name: n, color: m.emissive && m.emissive.getHex() ? m.emissive.clone().multiplyScalar(1.6) : m.color }); level.emerg.push(out); }
    else if (n === 'water') { out = new THREE.MeshStandardMaterial({ name: n, color: 0x06171b, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.82 }); }
    else {
      out = m.isMeshStandardMaterial ? m : new THREE.MeshStandardMaterial({ name: n, map: m.map, color: m.color });
      out.lightMap = lmOff; out.lightMapIntensity = 1;
      out.metalness = Math.min(out.metalness, /chrome|brass/.test(n) ? 0.55 : 0.3);   // no environment map down here: keep metals from going black
      out.envMap = null;
      if (out.normalMap) out.normalScale.set(1, 1);
      out.onBeforeCompile = patch; out.customProgramCacheKey = () => 'aq-lm2';
      if (/signs|tokens|chalkboard|plan_|paper/.test(n)) out.roughness = Math.max(out.roughness, 0.7);
    }
    convCache.set(m, out); return out;
  };
  const root = gl.scene; level.root = root;
  const dyn = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.castShadow = true; o.receiveShadow = true;
    if (/^dyn_/.test(o.name) || (o.parent && /^dyn_/.test(o.parent.name))) dyn.push(o);
    else if (/^fx_water/.test(o.name) || (o.parent && /^fx_water/.test(o.parent.name))) { level.water = o; o.castShadow = false; o.receiveShadow = false; }
    else if (/^fx_glass/.test(o.name) || (o.parent && /^fx_glass/.test(o.parent.name))) { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; level.tankGlass = o; }
    else { level.chunks.push(o); o.matrixAutoUpdate = false; o.updateMatrix(); }
    level.meshes.push(o);
  });
  scene.add(root);
  // chunk centres for distance culling
  for (const c of level.chunks) { c.geometry.computeBoundingSphere(); c.userData.c = c.geometry.boundingSphere.center.clone().applyMatrix4(c.matrixWorld); c.userData.r = c.geometry.boundingSphere.radius; }
  // dynamic pieces: doors swing about their hinge, the cage and gate slide in the shaft
  const byName = (re) => { const out = []; root.traverse(o => { if (re.test(o.name)) out.push(o); }); return out; };
  for (const d of L.doors) {
    const obj = byName(new RegExp('^dyn_door_' + d.id + '$'))[0]; if (!obj) continue;
    const hx = d.hinge === 'w' ? d.x0 + 0.08 : d.x1 - 0.08;
    const pivot = new THREE.Group(); pivot.position.set(hx, 0, d.z); obj.parent.add(pivot);
    obj.position.sub(pivot.position); pivot.add(obj);
    level.doors[d.id] = { d, pivot, obj, open: 0, target: 0, sign: d.hinge === 'w' ? 1 : -1, bangT: 0, reg: doorRegion[d.id] };
    if (doorRegion[d.id]) state.doors[doorRegion[d.id]] = level.doors[d.id];
  }
  level.cage = byName(/^dyn_shutter$/)[0] || null;   // the roller shutter onto the yard
  level.gate = null;
  rebuildPropCells();
  if (level.cage) level.cage.userData.y0 = level.cage.position.y;
  if (level.gate) level.gate.userData.y0 = level.gate.position.y;
  setPower(0, 1);
  return level;
}
// swing doors toward their target (door leaves open away from the hinge side, 100 degrees)
export function updateDoors(dt) {
  jellyTime.value += dt;
  for (const k in level.doors) {
    const D = level.doors[k];
    const sp = D.forced ? 3.5 : 1.6;
    D.open += Math.sign(D.target - D.open) * Math.min(Math.abs(D.target - D.open), dt * sp);
    D.pivot.rotation.y = D.sign * D.open * 1.75;
    if (D.forced && D.open >= D.target - 1e-3) D.forced = false;
    D.bangT -= dt;
  }
}
export function setPower(p, flick = 1) {
  lm.power.value = p; lm.flick.value = flick;
  const v = Math.max(0, Math.min(1, p * flick));
  for (const m of level.glass) m.color.setRGB(0.07 + v * 1.0, 0.06 + v * 0.86, 0.05 + v * 0.62);
}
// distance culling of chunks (the mine is closed: far chunks are hidden behind rock anyway)
export function cullChunks(px, pz, far = 60) {
  for (const c of level.chunks) { const u = c.userData; c.visible = Math.hypot(u.c.x - px, u.c.z - pz) - u.r < far; }
}
// cage height in the shaft (0 = at the landing); the gate drops to close the landing while the cage is away
// shutter opening in metres (0 = down and locked, 4 = fully rolled up); passable once it is above head height
export function setCage(y) {
  state.cageHere = y > 2.1;
  if (!level.cage) return;
  level.cage.position.y = level.cage.userData.y0 + Math.min(y, 3.9);
  level.cage.scale.y = 1;
  level.cage.visible = y < 3.85;
}
