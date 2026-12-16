// COLDSTAR level: the baked zone (two lightmaps: station mains off / on), the walk grid from layout.js,
// circle collision, grid line of sight, A* paths, swinging doors and the sliding vehicle gate.
import * as THREE from './three.module.js';
import { GLTFLoader } from './GLTFLoader.js';
import { LAYOUT } from './layout.js';
import { PROPS } from './props.js';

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
export const state = { cageHere: false, power: 0, doors: {} };
// each dynamic door leaf sits in a 'door' region of the grid (state.doors is keyed by that region's name)
export const doorRegion = Object.fromEntries(L.doors.map(d => {
  const cx = d.axis === 'z' ? d.x : (d.x0 + d.x1) / 2, cz = d.axis === 'z' ? (d.z0 + d.z1) / 2 : d.z;
  const r = REG.find(r => r.kind === 'door' && cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1);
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

// solid props the grid does not know about (x0, z0, x1, z1): written by the Blender build
export { PROPS };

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
    if (r.kind === 'fence' || r.kind === 'cage') continue;   // chain-link: you can see through it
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
function regionIsOpen(x, z) { const r = regionAt(x, z); return !!r && (r.kind === 'fence' || r.kind === 'cage'); }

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
export const level = { root: null, chunks: [], doors: {}, gate: null, water: null, glass: [], emerg: [], lighting: null, meshes: [] };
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
// trees and the fence are not in the lightmaps: the build writes moonlight + floodlight into their vertex colours,
// which go in as indirect light (so the torch still lights them on top)
function vcolMaterial(m, n) {
  const out = new THREE.MeshLambertMaterial({ name: n, map: m.map || null, color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
    alphaTest: /chainlink|needles/.test(n) ? 0.45 : 0, transparent: false });
  if (/chainlink|wire/.test(n)) out.color.setRGB(0.42, 0.44, 0.45);
  out.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse += vColor.rgb * diffuseColor.rgb * 0.9;');
  };
  out.customProgramCacheKey = () => 'vcol';
  return out;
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
    uLmCurve: { value: new THREE.Vector4(lighting.lm_gain_off ?? 2.5, lighting.lm_pow_off ?? 0.8, lighting.lm_gain_on ?? 1.9, lighting.lm_pow_on ?? 0.85) } };
  level.lmUniforms = uni;
  const patch = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.fragmentShader = 'uniform sampler2D lightMap2; uniform float uLmOff, uLmOn, uPower, uFlick; uniform vec4 uLmCurve;\n' + sh.fragmentShader.replace('#include <lights_fragment_maps>', LM_CHUNK);
  };
  const swapMap = [];
  let vcol = false;
  const conv = (m) => {
    const key = vcol ? 'v' : 'l';
    if (!m.userData.conv) m.userData.conv = {};
    if (m.userData.conv[key]) return m.userData.conv[key];
    const n = m.name || '';
    let out;
    if (n === 'lamp_glass') { out = new THREE.MeshBasicMaterial({ name: n, color: 0x110f0c }); level.glass.push(out); }
    else if (vcol) { out = vcolMaterial(m, n); }
    else if (/^lamp_(treeline|ridge|crt|term|sodium|beacon|fire)/.test(n)) {   // the backdrop and the screens: on their own supply, always lit
      out = new THREE.MeshBasicMaterial({ name: n, map: m.map || m.emissiveMap || null, color: m.emissive && m.emissive.getHex() ? m.emissive.clone() : (m.color || new THREE.Color(1, 1, 1)) });
      if (out.map) out.color.setRGB(1, 1, 1).multiplyScalar(n === 'lamp_ridge' ? 0.7 : 1);
      if (n === 'lamp_ridge') { out.fog = false; level.ridge = out; }
      if (n === 'lamp_fire') level.fire = out;
    }
    else if (n === 'night') { out = new THREE.MeshBasicMaterial({ name: n, color: 0x06080b }); }
    else if (n === 'ice') { out = new THREE.MeshStandardMaterial({ name: n, color: 0x9fb8c8, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }); out.lightMap = lmOff; out.onBeforeCompile = patch; out.customProgramCacheKey = () => 'hf-lm2'; }
    else if (n === 'glass' || /^fx_glass/.test(n)) { out = new THREE.MeshBasicMaterial({ name: n, color: 0x2a8a8c, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); }
    else if (/^lamp_(emerg|red|exit)/.test(n)) { out = new THREE.MeshBasicMaterial({ name: n, color: m.emissive && m.emissive.getHex() ? m.emissive.clone().multiplyScalar(1.6) : m.color }); level.emerg.push(out); }
    else if (n === 'water') { out = new THREE.MeshStandardMaterial({ name: n, color: 0x080b09, roughness: 0.06, metalness: 0.0, transparent: true, opacity: 0.88 }); }
    else {
      out = m.isMeshStandardMaterial ? m : new THREE.MeshStandardMaterial({ name: n, map: m.map, color: m.color });
      out.lightMap = lmOff; out.lightMapIntensity = 1;
      out.metalness = Math.min(out.metalness, /chrome|brass/.test(n) ? 0.55 : 0.3);   // no environment map down here: keep metals from going black
      out.envMap = null;
      if (out.normalMap) out.normalScale.set(1, 1);
      out.onBeforeCompile = patch; out.customProgramCacheKey = () => 'hf-lm2';
      if (/signs|tokens|chalkboard|plan_|paper/.test(n)) out.roughness = Math.max(out.roughness, 0.7);
      if (/^(conc_ext|rock)$/.test(n)) swapMap.push(out);   // the weathered exterior concrete reads as rust: use the plain concrete
    }
    m.userData.conv[key] = out; return out;
  };
  const root = gl.scene; level.root = root;
  const dyn = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    const fxName = /^fx_/.test(o.name) ? o.name : o.parent && /^fx_/.test(o.parent.name) ? o.parent.name : '';
    vcol = /^fx_(trees|fence)/.test(fxName) && !!o.geometry.attributes.color;
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.castShadow = true; o.receiveShadow = true;
    if (vcol) { o.castShadow = false; o.receiveShadow = false; level.chunks.push(o); o.matrixAutoUpdate = false; o.updateMatrix(); level.meshes.push(o); return; }
    if (/^fx_roof/.test(fxName)) { o.castShadow = false; o.receiveShadow = false; }
    if (/^dyn_/.test(o.name) || (o.parent && /^dyn_/.test(o.parent.name))) dyn.push(o);
    else if (/^fx_water/.test(o.name) || (o.parent && /^fx_water/.test(o.parent.name))) { level.water = o; o.castShadow = false; o.receiveShadow = false; }
        else { level.chunks.push(o); o.matrixAutoUpdate = false; o.updateMatrix(); }
    level.meshes.push(o);
  });
  scene.add(root);
  { let plain = null; root.traverse(o => { if (o.isMesh && !plain) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m.name === 'concrete_c' && m.map) plain = m.map; } });
    if (plain) for (const m of swapMap) { m.map = plain; m.color.setRGB(0.78, 0.79, 0.76); m.needsUpdate = true; } }
  // chunk centres for distance culling
  for (const c of level.chunks) { c.geometry.computeBoundingSphere(); c.userData.c = c.geometry.boundingSphere.center.clone().applyMatrix4(c.matrixWorld); c.userData.r = c.geometry.boundingSphere.radius; }
  // dynamic pieces: doors swing about their hinge, the cage and gate slide in the shaft
  const byName = (re) => { const out = []; root.traverse(o => { if (re.test(o.name)) out.push(o); }); return out; };
  for (const d of L.doors) {
    const obj = byName(new RegExp('^dyn_door_' + d.id + '$'))[0]; if (!obj) continue;
    const zd = d.axis === 'z';
    const px = zd ? d.x : d.hinge === 'w' ? d.x0 + 0.08 : d.x1 - 0.08, pz = zd ? (d.hinge === 'n' ? d.z0 + 0.08 : d.z1 - 0.08) : d.z;
    const pivot = new THREE.Group(); pivot.position.set(px, 0, pz); obj.parent.add(pivot);
    obj.position.sub(pivot.position); pivot.add(obj);
    d.cx = zd ? d.x : (d.x0 + d.x1) / 2; d.cz = zd ? (d.z0 + d.z1) / 2 : d.z;
    level.doors[d.id] = { d, pivot, obj, open: 0, target: 0, sign: (zd ? d.hinge === 'n' : d.hinge === 'w') ? 1 : -1, bangT: 0, reg: doorRegion[d.id] };
    if (doorRegion[d.id]) state.doors[doorRegion[d.id]] = level.doors[d.id];
  }
  level.gate = byName(/^dyn_gate$/)[0] || null;   // the gondola door slides along its track
  if (level.gate) level.gate.userData.p0 = level.gate.position.clone();
  rebuildPropCells();
  setPower(0, 1);
  return level;
}
// swing doors toward their target (door leaves open away from the hinge side, 100 degrees)
export function updateDoors(dt) {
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
// gondola door: 0 = shut, 1 = slid fully open (L.gateSlide metres); the gap is passable from 0.8
export function setGate(k) {
  state.cageHere = k > 0.8;
  const [dx, dz] = L.gateSlide || [6.1, 0], t = Math.max(0, Math.min(1, k));
  if (level.gate) { const p = level.gate.userData.p0; level.gate.position.set(p.x + dx * t, p.y, p.z + dz * t); }
}
