// HULLGRAVE — shipbreaking beach map: geometry, collision, line-of-sight, navigation grid and the tide.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, yard level y = 0)
// Graves Reach (fictional): a shipbreaking beach on a grey estuary at stormy dawn. The sea is to the west. Three hull sections
// lie beached in the surf (a tanker midbody in the north, a cargo hull in the middle, a trawler in the south), cut open by the
// torch crews; the dry yard to the east has the cutting shed, a gantry crane, containers, gas cages and the site office.
// The tidal flat slopes down to the west (groundY); the tide rises in stages every round and floods the hulls first.
const HU = 'hull', BH = 'bulkhead', PS = 'plates', SH = 'shed', CT = 'container', CD = 'container2', CR = 'crane', GC = 'gascage', SC = 'scrap',
  OF = 'office', WL = 'wall', FE = 'fence', ED = 'edge', PR = 'propeller', EN = 'engine', AN = 'anchor', WI = 'winch', CH = 'chain', WH = 'wheelhouse',
  BS = 'bowpiece', DR = 'drums';
export const BOXES = [
  // perimeter: yard wall (E), fences (N, S), the waterline edge (W, invisible)
  [22.9, 0, 0.4, 82, 3.2, WL], [0, -40.9, 46, 0.3, 2.4, FE], [0, 40.9, 46, 0.3, 2.4, FE], [-23.3, 0, 0.3, 82, 4, ED],
  // HULL A: tanker midbody (north), stern cut open to the sea, torch-cut doorways, an inner bulkhead
  [-14.75, -31, 15.5, 0.5, 10, HU], [-20.45, -19, 4.1, 0.5, 10, HU], [-13.5, -19, 5, 0.5, 10, HU], [-7.675, -19, 1.85, 0.5, 10, HU],
  [-7, -28.7, 0.5, 4.6, 10, HU], [-7, -21.3, 0.5, 4.6, 10, HU], [-15, -28.975, 0.4, 3.55, 9, BH], [-15, -21.025, 0.4, 3.55, 9, BH],
  [-11, -28.5, 2.2, 1.4, 1.2, PS], [-19.5, -22.5, 1.6, 2.4, 1.0, PS],
  // HULL B: cargo hull (middle), doorways in both sides and the bow, a bulkhead with a hatch
  [-17.2, -6, 8.6, 0.5, 9, HU], [-8.2, -6, 4.4, 0.5, 9, HU], [-20.6, 6, 1.8, 0.5, 9, HU], [-11.7, 6, 11.4, 0.5, 9, HU],
  [-6, -3.7, 0.5, 4.6, 9, HU], [-6, 3.8, 0.5, 4.4, 9, HU], [-14, -3.675, 0.4, 4.15, 8, BH], [-14, 3.575, 0.4, 4.35, 8, BH],
  [-18.5, 3, 2.2, 1.8, 1.6, PS], [-10, -3.5, 1.6, 1.6, 1.1, PS],
  // HULL C: trawler (south)
  [-17.6, 17, 4.8, 0.5, 7, HU], [-10.8, 17, 3.6, 0.5, 7, HU], [-14.5, 26, 11, 0.5, 7, HU], [-9, 18.45, 0.5, 2.9, 7, HU], [-9, 24.45, 0.5, 3.1, 7, HU],
  [-15.5, 22.5, 1.6, 2.2, 1.0, PS],
  // the flat between the hulls: plate stacks, anchor chain, a fallen wheelhouse, an anchor
  [-17, -12.5, 3, 1.4, 1.2, PS], [-11, -14.5, 2, 2, 0.8, CH], [-16, 11.5, 2.4, 1.8, 1.3, PS], [-9.5, 10.5, 2, 2, 0.8, CH],
  [-15, 33, 4.5, 4, 3.6, WH], [-6.5, 35, 2.6, 2.4, 2.2, AN],
  // the high-tide line: winch house, propeller, plates, anchor, engine block, scrap
  [-1, -36.5, 5, 3.6, 3.6, WI], [0, -24, 1.2, 4.2, 4.2, PR], [-1.5, -12.5, 2.6, 4, 1.3, PS], [-2.6, 0, 2.6, 2.4, 2.4, AN],
  [2, 10, 3.6, 2.4, 2.6, EN], [-1, 20.5, 3, 1.8, 1.4, PS], [1, 29.5, 4, 3, 2.2, SC], [4.5, -30, 1.6, 1.6, 1.0, DR], [5, -5, 2.6, 1.4, 1.6, PS], [5.2, 18, 1.6, 1.6, 1.0, DR],
  // YARD: cutting shed (NE), containers, gantry crane legs, gas cages, scrap, site office, a cut bow section
  [15.5, -31, 11, 0.4, 6.5, SH], [21, -26, 0.4, 10, 6.5, SH], [12.2, -21, 4.4, 0.4, 6.5, SH], [19.2, -21, 3.6, 0.4, 6.5, SH],
  [16, -28.4, 3, 1, 1, PS], [13, -24.6, 2, 1.6, 1.2, PS],
  [9, -15, 2.5, 6, 2.6, CT], [16, -14, 6, 2.5, 5.2, CD], [20.5, -8, 2.5, 6, 2.6, CT], [12, 9, 6, 2.5, 2.6, CT], [19, 13, 2.5, 6, 5.2, CD],
  [7, -2.2, 1, 1, 13, CR], [7, 2.2, 1, 1, 13, CR], [20, -2.2, 1, 1, 13, CR], [20, 2.2, 1, 1, 13, CR],
  [13, 0, 2, 1.2, 1.8, GC], [15, 21, 2, 1.2, 1.8, GC], [15, 4.8, 3, 2.6, 2.0, SC], [17, 28, 7, 2.8, 3.0, OF], [9, 23, 3.5, 5, 4, BS], [21.4, 21, 1.6, 1.6, 1.0, DR], [15.6, 15.5, 2, 1.2, 1.8, GC],
];

// ---------- the tidal flat and the tide ----------
// The yard (x >= SHORE_X) is level; west of it the beach falls toward the sea at SLOPE. The tide level L rises in stages each
// round; water depth at a point is L - groundY(x). Wading slows you, deep water drowns you.
export const SHORE_X = 2, SLOPE = 0.09;
export const groundY = (x) => x < SHORE_X ? (x - SHORE_X) * SLOPE : 0;
export const TIDE = [   // [round seconds elapsed, water level]
  [0, -2.6], [15, -1.35], [35, -0.9], [55, -0.5], [75, -0.18],
];
export const TIDE_MOVE = 8;     // seconds for the water to climb to the next stage
export const DEEP = 0.8;        // depth where drowning starts
export const edgeX = (L) => SHORE_X + L / SLOPE;               // where the waterline crosses the beach
export const deepX = (L) => SHORE_X + (L - DEEP) / SLOPE;      // west of this the water is over your chest
export const depthAt = (x, L) => Math.max(0, L - groundY(x));

export const SPAWNS = {
  atk: [[8, -37.5], [10.2, -37.5], [12.4, -37.5], [9, -39.3], [11.4, -39.3]],     // the north end (winch house)
  def: [[8, 37.5], [10.2, 37.5], [12.4, 37.5], [9, 39.3], [11.4, 39.3]],          // the south end (yard gate)
};
// Cover spots the bots fight from (all x/z on open ground next to cover)
export const HOLDS = [
  [-11, -25], [-18.5, -26], [-10, -21.5], [-4.5, -26], [3, -21], [-1, -16], [-18, -15.5], [-9, -17],
  [-10.5, -1.5], [-17, 0], [-4, -4.5], [-4, 4], [-12, 8.5], [-19, 9], [-3.5, 13], [4, 13],
  [-12.5, 21.5], [-17, 20], [-6, 21], [-4, 28], [-10, 31], [-19, 29],
  [11, -24], [7, -22], [12, -11], [18.5, -17.5], [5, -10], [10, -3], [17, -4], [10, 5], [17.5, 7.5], [5, 4],
  [12, 13], [6.5, 20.5], [13, 18], [18, 24.5], [12, 30], [5, 25],
];
export const ROOF = [10, -31, 21, -21];   // the cutting shed (x0, z0, x1, z1)
export const SITES = {};

// ---------- collision data ----------
export const AABBS = BOXES.map(([cx, cz, w, d, h, kind]) => ({
  minX: cx - w / 2, maxX: cx + w / 2, minY: -3, maxY: h, minZ: cz - d / 2, maxZ: cz + d / 2, kind,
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
  // floor: level yard, sloped beach west of SHORE_X
  if (dy < 0) {
    let t = -oy / dy;
    if (ox + dx * t < SHORE_X) { const den = SLOPE * dx - dy; if (den > 1e-6) t = (oy - SLOPE * (ox - SHORE_X)) / den; }
    if (t > 0 && t < best) best = t;
  }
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
const X0 = -23, Z0 = -41, GW = 46, GH = 82;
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
  while (open.length && iter++ < 12000) {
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
export function buildMap(scene) { // fallback when the baked level is missing: flat-shaded boxes on a sloped beach
  const group = new THREE.Group();
  const col = { hull: 0x6a4a36, bulkhead: 0x5a5048, plates: 0x5c4434, shed: 0x7a8288, container: 0x2c5a7a, container2: 0xa84a2a, crane: 0xd8a820, gascage: 0x8a9096,
    scrap: 0x5a4a3a, office: 0xcfc8b8, wall: 0x8a8a84, fence: 0x8a8f90, propeller: 0x9a7a3a, engine: 0x4a5258, anchor: 0x2a2c2e, winch: 0x7a6a50, chain: 0x3a3028,
    wheelhouse: 0xe0dcd0, bowpiece: 0x7a3a2a, drums: 0x2f5f8a };
  const g0 = new THREE.PlaneGeometry(46, 82, 46, 1); g0.rotateX(-Math.PI / 2);
  const pos = g0.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, groundY(pos.getX(i)));
  g0.computeVertexNormals();
  group.add(new THREE.Mesh(g0, new THREE.MeshLambertMaterial({ color: 0x7a7060 })));
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { if (kind === 'edge') continue; const y0 = Math.min(0, groundY(cx - w / 2)) - 0.3, g = new THREE.BoxGeometry(w, h - y0, d); g.translate(cx, (h + y0) / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: col[k] || 0x888888 })));
  scene.add(group);
  return group;
}
const BK_TONE = 0.9, BK_FILL = 0.15;   // backdrop albedo scale, and a constant fill so its shaded faces sit with the baked shade
const RETINT = { bronze_alu: [0.45, 0.36, 0.28] };
// Baked level from Blender (assets/map.glb + lightmap.png), plus the unbaked backdrop (estuary shore, moored hulks, far cranes, hills).
export async function loadBaked(scene, base = 'assets/') {
  try {
    const L = new GLTFLoader();
    const [lv, bk, lmTex, lighting] = await Promise.all([
      L.loadAsync(base + 'map.glb'), L.loadAsync(base + 'backdrop.glb'),
      new THREE.TextureLoader().loadAsync(base + 'lightmap.png'), fetch(base + 'lighting.json').then(r => r.json()),
    ]);
    lmTex.flipY = false; lmTex.channel = 1; lmTex.colorSpace = THREE.SRGBColorSpace;
    const env = scene.environment;
    const LM_LINE = 'reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;';
    const lmCurve = lighting.lm_pow ? sh => { sh.fragmentShader = sh.fragmentShader.replace(LM_LINE,
      `reflectedLight.indirectDiffuse += ${(+lighting.lm_gain || 1).toFixed(4)} * pow( lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI, vec3( ${(+lighting.lm_pow).toFixed(4)} ) );`); } : null;
    lv.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => {
        const glossy = /steel|paint|glass|window|pipe|wet|alu|chrome/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (/^cloth|^windsock|^flag|^tarp/.test(m.name)) return new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: m.color, side: THREE.DoubleSide, emissive: m.color.clone().multiplyScalar(0.55), emissiveMap: m.map });
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        const bm = new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lmCurve ? 1 : lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /glass|window/.test(m.name) ? 0.4 : /wet|alu|chrome/.test(m.name) ? 0.18 : 0.06, combine: THREE.AddOperation });
        if (lmCurve) bm.onBeforeCompile = lmCurve;
        if (RETINT[m.name]) bm.color.multiply(new THREE.Color(...RETINT[m.name]));
        return bm;
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    const toned = new Map();
    bk.scene.traverse(o => {
      if (!o.isMesh) return;
      o.matrixAutoUpdate = false; o.updateMatrix();
      const m = o.material;
      if (!toned.has(m)) {
        const glow = !!(m.emissive && m.emissive.getHex() !== 0); toned.set(m, glow);
        if (!glow && m.color) { m.color.multiplyScalar(BK_TONE); m.envMapIntensity = 0.6; if (m.emissive) { m.emissive.copy(m.color).multiplyScalar(BK_FILL); m.emissiveMap = m.map || null; } }
      }
      if (toned.get(m)) o.material = new THREE.MeshBasicMaterial({ color: m.emissive.clone().multiplyScalar(1.4) });
    });
    scene.add(bk.scene);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
