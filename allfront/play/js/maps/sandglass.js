// SANDGLASS — desert caravan town map: geometry, collision, line-of-sight and navigation grid.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, street level y = 0)
// A caravan town on the edge of the dunes at midday: mud-brick houses with flat roofs, a minaret courtyard (vault A), the souk with carpet
// stalls (vault B), a domed shrine in mid, the caravan road (attacker spawn, west and east gates = exfil) to the south and the kasbah
// wall (defender spawn) to the north.
const E = 'parapet', H = 'house', W = 'wall', T = 'minaret', F = 'shrine', S = 'stall', C = 'cart', K = 'crate', N = 'jars', O = 'truck', V = 'palm', R = 'stack', L = 'bench', Q = 'well';
export const BOXES = [
  // edges: kasbah wall (N), caravan-road parapet (S), town parapets (W/E)
  [0, -20.4, 48.8, 0.6, 4.5, W], [0, 20.2, 48.8, 0.3, 1.0, E], [-24.3, 0, 0.3, 40.2, 1.1, E], [24.3, 0, 0.3, 40.2, 1.1, E],
  // north-west and north-east houses
  [-18, -16, 12, 7, 8, H], [19, -16.5, 10, 6, 6.5, H],
  // kasbah forecourt walls (gap -3.5..3.5 to mid)
  [-6, -12, 5, 0.6, 2.6, W], [6, -12, 5, 0.6, 2.6, W],
  // VAULT A: minaret courtyard with a well, a sack cart and clay jars
  [-20.5, -8.5, 3.4, 3.4, 18, T], [-15.4, -1.4, 1.8, 1.8, 0.95, Q], [-15.8, -7.0, 2.8, 1.4, 1.4, C], [-13.4, -3.6, 1.2, 1.2, 1.0, N],
  // A boundaries: south house, west house, connector wall + tea house toward mid
  [-13.5, 2.2, 7, 2.4, 5.5, H], [-22, 1.5, 4.5, 2.5, 4.5, H], [-10.5, -8.5, 0.6, 3, 2.6, W], [-9.5, -0.5, 2.5, 4, 4.2, H],
  // VAULT B: the souk — two carpet stalls, a spice cart, crates
  [21.4, -8, 3, 2.4, 2.3, S], [21.4, -2, 3, 2.4, 2.3, S], [15, -8.6, 2.6, 1.4, 1.4, C], [13.4, -2.6, 1.2, 2.6, 1.1, K], [17.2, -1.2, 1.2, 1.2, 1.2, K],
  // B boundaries: south house, connector wall + spice shop toward mid
  [13.5, 2.2, 7, 2.4, 5.5, H], [10.5, -8.5, 0.6, 3, 2.6, W], [9.5, -0.5, 2.5, 4, 4.2, H],
  // mid: domed shrine, palm planter, crates, low benches
  [0, -5, 3, 3, 4.2, F], [-4.5, -2.5, 1.6, 1.6, 1.0, V], [4.6, -3.2, 1.4, 1.4, 1.2, K], [-6, 2.2, 3, 1.0, 1.0, L], [6, 2.6, 3, 1.0, 1.0, L],
  // south: two houses and the caravanserai gatehouse
  [-9, 8, 5, 5, 6, H], [9, 8, 5, 5, 6, H], [0, 10, 9, 3, 3.2, H],
  // west lane / east lane: old pickup trucks, crates, clay jars
  [-20, 9, 2.5, 6, 2.2, O], [-15, 5.4, 1.4, 1.4, 1.4, K], [-22.6, 4.8, 1.6, 1.6, 1.0, N],
  [19, 9, 2.5, 6, 2.2, O], [15, 5.4, 1.4, 1.4, 1.4, K], [22.6, 4.8, 1.6, 1.6, 1.0, N],
  // north: palm-log stack by the NE house, crates
  [10.5, -15.5, 1.2, 5, 2.6, R], [-9, -17.5, 1.4, 1.4, 1.2, K], [16.5, -12.4, 2.4, 1.2, 1.2, K],
  // caravan road (attacker spawn): goods crates, jar piles, bench, drum stack
  [-5, 16, 3, 1, 1.2, K], [5, 16, 3, 1, 1.2, K], [-22.4, 18.4, 2, 2, 1.0, N], [22.4, 18.4, 2, 2, 1.0, N],
  [-13, 15, 4, 1.3, 1.0, L], [13.5, 15.5, 2.5, 2.5, 2.4, R],
];

// Vaults: where the intel case waits at round start (one is announced each round)
export const SITES = { A: { x: -16.6, z: -4.2, r: 2.2, name: 'Minaret' }, B: { x: 16, z: -5, r: 2.2, name: 'Souk' } };
// Exfil gates: an attacker carrying the case into either ring wins the round
export const EXFIL = [{ x: -18.6, z: 15.4, r: 2.6, name: 'West gate' }, { x: 18.6, z: 15.4, r: 2.6, name: 'East gate' }];
export const SPAWNS = {
  atk: [[0, 18], [-2, 19], [2, 19], [-3.4, 17.6], [3.4, 17.6]],
  def: [[0, -17.5], [-2, -18.6], [2, -18.6], [-3.6, -16.4], [3.6, -16.4]],
};
// Defender hold points around each vault
export const HOLDS = {
  A: [[-17, -10.5], [-12.2, -4.6], [-21.6, -3.5]],
  B: [[16.5, -10.8], [12.2, -5.6], [22.4, -4.8]],
  mid: [[0, -9], [-2.6, -14.5], [2.6, -14.5]],
};
// Defenders fall back here to cut off a runner heading for a gate
export const INTERCEPT = { 0: [[-17.5, 3.6], [-12, 6.5], [-6.5, 12.5]], 1: [[17.5, 3.6], [12, 6.5], [6.5, 12.5]] };
// Attackers gather here before pushing onto the active vault
export const STAGES = { A: [[-21.5, 13.5], [-16, 12], [-4, 5.2]], B: [[21.5, 13.5], [16, 12], [4, 5.2]] };
// Smoke targets that cut defender sightlines onto each vault
export const SMOKES = { A: [[-16.5, -10], [-11.4, -5]], B: [[16.5, -10.5], [11.4, -5]] };
export const ROOF = [0, 0, 0, 0]; // open streets: no roofed area

// ---------- collision data ----------
export const AABBS = BOXES.map(([cx, cz, w, d, h, kind]) => ({
  minX: cx - w / 2, maxX: cx + w / 2, minY: 0, maxY: h, minZ: cz - d / 2, maxZ: cz + d / 2, kind,
}));

// Ray vs all boxes. Returns distance to nearest hit or Infinity.
export function rayMap(ox, oy, oz, dx, dy, dz, maxD = 200) {
  let best = maxD;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  for (const b of AABBS) {
    let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(tmin, 0);
  }
  // floor
  if (dy < 0) { const t = -oy / dy; if (t < best) best = t; }
  return best;
}

export function lineClear(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-4) return true;
  return rayMap(a.x, a.y, a.z, dx / L, dy / L, dz / L, L) >= L - 0.05;
}

// Push a circle (x,z,r) out of all boxes taller than knee height. Returns corrected {x,z}.
export function collide(x, z, r) {
  for (let pass = 0; pass < 2; pass++) {
    for (const b of AABBS) {
      const nx = Math.max(b.minX, Math.min(x, b.maxX));
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const ddx = x - nx, ddz = z - nz, d2 = ddx * ddx + ddz * ddz;
      if (d2 < r * r) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (r - d) / d; x += ddx * p; z += ddz * p; }
        else { // centre inside: push out along smallest axis
          const pens = [x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z];
          const m = pens.indexOf(Math.min(...pens));
          if (m === 0) x = b.minX - r; else if (m === 1) x = b.maxX + r; else if (m === 2) z = b.minZ - r; else z = b.maxZ + r;
        }
      }
    }
  }
  return { x, z };
}

// ---------- navigation grid + A* ----------
const X0 = -25, Z0 = -21, GW = 50, GH = 42;
const blocked = new Uint8Array(GW * GH);
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
  const x = X0 + i + 0.5, z = Z0 + j + 0.5;
  blocked[j * GW + i] = AABBS.some(b => x > b.minX - 0.45 && x < b.maxX + 0.45 && z > b.minZ - 0.45 && z < b.maxZ + 0.45) ? 1 : 0;
}
const cell = (x, z) => [Math.max(0, Math.min(GW - 1, Math.floor(x - X0))), Math.max(0, Math.min(GH - 1, Math.floor(z - Z0)))];
function nearestFree(i, j) {
  if (!blocked[j * GW + i]) return [i, j];
  for (let r = 1; r < 6; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < GW && b < GH && !blocked[b * GW + a]) return [a, b];
  }
  return [i, j];
}
export function findPath(fx, fz, tx, tz) {
  const [si, sj] = nearestFree(...cell(fx, fz)), [ti, tj] = nearestFree(...cell(tx, tz));
  const N = GW * GH, g = new Float32Array(N).fill(1e9), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const open = [[0, sj * GW + si]]; g[sj * GW + si] = 0;
  const goal = tj * GW + ti;
  const h = (k) => { const i = k % GW, j = (k / GW) | 0; const a = Math.abs(i - ti), b = Math.abs(j - tj); return Math.max(a, b) + 0.414 * Math.min(a, b); };
  let iter = 0;
  while (open.length && iter++ < 4000) {
    let bi = 0; for (let q = 1; q < open.length; q++) if (open[q][0] < open[bi][0]) bi = q;
    const [, k] = open.splice(bi, 1)[0];
    if (k === goal) break;
    if (closed[k]) continue; closed[k] = 1;
    const i = k % GW, j = (k / GW) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
      const nk = b * GW + a;
      if (blocked[nk] || closed[nk]) continue;
      if (di && dj && (blocked[j * GW + a] || blocked[b * GW + i])) continue; // no corner cutting
      const ng = g[k] + (di && dj ? 1.414 : 1);
      if (ng < g[nk]) { g[nk] = ng; came[nk] = k; open.push([ng + h(nk), nk]); }
    }
  }
  if (came[goal] < 0 && goal !== sj * GW + si) return [{ x: tx, z: tz }];
  const pts = [];
  for (let k = goal; k >= 0 && k !== sj * GW + si; k = came[k]) pts.push({ x: X0 + (k % GW) + 0.5, z: Z0 + ((k / GW) | 0) + 0.5 });
  pts.reverse();
  // string-pulling: drop waypoints that are directly reachable
  const out = []; let cur = { x: fx, z: fz }, idx = 0;
  while (idx < pts.length) {
    let far = idx;
    for (let q = pts.length - 1; q > idx; q--) {
      if (lineClear({ x: cur.x, y: 0.5, z: cur.z }, { x: pts[q].x, y: 0.5, z: pts[q].z }) && clearWide(cur, pts[q])) { far = q; break; }
    }
    out.push(pts[far]); cur = pts[far]; idx = far + 1;
  }
  out.push({ x: tx, z: tz });
  return out;
}
function clearWide(a, b) { // check two offset lines so bots don't scrape corners
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, px = -dz / L * 0.35, pz = dx / L * 0.35;
  return lineClear({ x: a.x + px, y: 0.5, z: a.z + pz }, { x: b.x + px, y: 0.5, z: b.z + pz }) &&
         lineClear({ x: a.x - px, y: 0.5, z: a.z - pz }, { x: b.x - px, y: 0.5, z: b.z - pz });
}

// ---------- fallback + baked level ----------
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function buildMap(scene) { // fallback when the baked level is missing: flat-shaded boxes
  const group = new THREE.Group();
  const col = { rail: 0xd8b020, block: 0xd8d4c8, derrick: 0xc84a2a, machine: 0x506070, pipes: 0x8a8a7a, tank: 0xb8bcc0, rack: 0x6a7480, module: 0xd0c8b4, container: 0x2f6b9a, cabin: 0xe0dccf, crate: 0x8a6a45, pedestal: 0xd8b020, drums: 0x2a5a8a, wall: 0x8a8e92 };
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(49, 41), new THREE.MeshLambertMaterial({ color: 0x6e6e6a })); deck.rotation.x = -Math.PI / 2; group.add(deck);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ color: 0x1d3b4c })); sea.rotation.x = -Math.PI / 2; sea.position.y = -24; group.add(sea);
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, h / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: col[k] || 0x888888 })));
  addSiteMarkers(group);
  scene.add(group);
  return group;
}

function addSiteMarkers(group) {
  for (const [k, s] of Object.entries(SITES)) {
    const t = canvasTex(512, 512, (g, w, h) => {
      g.strokeStyle = 'rgba(255,200,40,.85)'; g.lineWidth = 12; g.setLineDash([36, 22]);
      g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, 7); g.stroke();
      g.setLineDash([]); g.fillStyle = 'rgba(255,200,40,.85)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 220px Arial'; g.fillText(k, w / 2, h / 2 - 10);
      g.font = 'bold 52px Arial'; g.fillText(s.name.toUpperCase(), w / 2, h - 70);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry((s.r + 0.6) * 2, (s.r + 0.6) * 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(s.x, 0.03, s.z); m.renderOrder = 2; group.add(m);
  }
}

// Baked level from Blender (assets/map.glb + lightmap.png), plus the unbaked backdrop (rig legs, sea, distant platforms).
export const SEA = { mesh: null };
const BK_TONE = 0.9, BK_FILL = 0.15;   // backdrop albedo scale, and a constant fill so its shaded faces sit with the baked shade
const RETINT = { ground: [1.55, 1.75, 2.1] };   // per-material albedo fixes for the baked level (the rocky base ground reads too dark and red)   // backdrop albedo scale (noon sun on limewash reads too hot next to the lightmapped level)
// tiling wave normal map for the sea (sum of sines + noise), scrolled in game.js
function waveNormals() {
  const N = 256, h = new Float32Array(N * N);
  const waves = [[3, 1, 0.5], [1, 4, 0.35], [5, -2, 0.22], [-7, 3, 0.15], [11, 6, 0.08], [-13, -9, 0.06]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0; for (const [kx, ky, a] of waves) v += a * Math.sin((kx * x + ky * y) / N * Math.PI * 2 + kx);
    h[y * N + x] = v;
  }
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    const nx = -dx * 2, ny = -dy * 2, nz = 1, L = Math.hypot(nx, ny, nz), i = (y * N + x) * 4;
    im.data[i] = (nx / L * 0.5 + 0.5) * 255; im.data[i + 1] = (ny / L * 0.5 + 0.5) * 255; im.data[i + 2] = (nz / L * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 70, 1 / 70); t.anisotropy = 16; return t;
}
export async function loadBaked(scene, base = 'assets/') {
  // the helideck marking is one painted square: stretch its UVs over the deck instead of tiling
  function fitUV(g) {
    const P = g.attributes.position, U = g.attributes.uv; if (!U) return;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let i = 0; i < P.count; i++) U.setXY(i, (P.getX(i) - x0) / (x1 - x0), (P.getZ(i) - z0) / (z1 - z0));
    U.needsUpdate = true;
  }
  try {
    const L = new GLTFLoader();
    const [lv, bk, lmTex, lighting] = await Promise.all([
      L.loadAsync(base + 'map.glb'), L.loadAsync(base + 'backdrop.glb'),
      new THREE.TextureLoader().loadAsync(base + 'lightmap.png'), fetch(base + 'lighting.json').then(r => r.json()),
    ]);
    lmTex.flipY = false; lmTex.channel = 1; lmTex.colorSpace = THREE.SRGBColorSpace;
    const env = scene.environment;
    const TINT = { lamp: 0xffd9a0, lantern: 0xffc070 };
    // optional curve on the baked light, gain * x^pow: lifts the shade without blowing out sunlit sand
    const LM_LINE = 'reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;';
    const lmCurve = lighting.lm_pow ? sh => { sh.fragmentShader = sh.fragmentShader.replace(LM_LINE,
      `reflectedLight.indirectDiffuse += ${(+lighting.lm_gain || 1).toFixed(4)} * pow( lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI, vec3( ${(+lighting.lm_pow).toFixed(4)} ) );`); } : null;
    lv.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => {
        const glossy = /steel|paint|tank|glass|window|pipe|plate|wet/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (/^cloth|^rope|^palm_leaf|^leaf|^flag|^tarp/.test(m.name)) return new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: m.color, side: THREE.DoubleSide, emissive: m.color.clone().multiplyScalar(/^cloth|^flag|^tarp/.test(m.name) ? 0.55 : 0.22), emissiveMap: m.map });
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: TINT[m.name] !== undefined ? new THREE.Color(TINT[m.name]) : m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        const bm = new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lmCurve ? 1 : lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /glass|window/.test(m.name) ? 0.4 : /tank/.test(m.name) ? 0.18 : 0.08, combine: THREE.AddOperation });
        if (lmCurve) bm.onBeforeCompile = lmCurve;
        if (RETINT[m.name]) bm.color.multiply(new THREE.Color(...RETINT[m.name]));
        return bm;
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      if (!Array.isArray(o.material) && o.material.name === 'helideck') fitUV(o.geometry);
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    const toned = new Map();   // the backdrop is lit in real time: tone it and give it a shade fill to sit with the baked level (materials are shared: once each, remembering which glowed)
    bk.scene.traverse(o => {
      if (!o.isMesh) return;
      o.matrixAutoUpdate = false; o.updateMatrix();
      const m = o.material, n = m.name || '';
      if (!toned.has(m)) {
        const glow = !!(m.emissive && m.emissive.getHex() !== 0); toned.set(m, glow);
        if (!glow && m.color) { m.color.multiplyScalar(BK_TONE); m.envMapIntensity = 0.6; if (m.emissive) { m.emissive.copy(m.color).multiplyScalar(BK_FILL); m.emissiveMap = m.map || null; } }
      }
      if (/sea/.test(n)) { o.material = new THREE.MeshStandardMaterial({ name: n, color: 0x163646, roughness: 0.34, metalness: 0.0, envMapIntensity: 1.1, normalMap: waveNormals(), normalScale: new THREE.Vector2(0.4, 0.4) }); SEA.mesh = o; }
      else if (toned.get(m)) o.material = new THREE.MeshBasicMaterial({ color: m.emissive.clone().multiplyScalar(1.4) });
    });
    scene.add(bk.scene);
    const group = new THREE.Group(); addSiteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
