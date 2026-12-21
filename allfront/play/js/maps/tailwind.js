// TAILWIND — regional airfield map: geometry, collision, line-of-sight, navigation grid and the escort route.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, apron level y = 0)
// A regional airfield at golden hour. The attackers start on the south apron by a parked high-wing plane and must
// escort an aircraft tug and its cargo dolly up the taxiway: past the fuel farm (W), between the control tower and the
// terminal, round the fire station and into Hangar 3 at the north end, where the defenders hold.
const FE = 'fence', BL = 'blastwall', HW = 'hangarwall', OF = 'office', K = 'crate', C = 'bagcart', TU = 'truck', ULD = 'uld', TW = 'tower',
  TM = 'terminal', FT = 'fueltank', W = 'bund', BR = 'barrier', PL = 'plane', SH = 'shed', FS = 'firestation', DR = 'drums', ST = 'stairs';
export const BOXES = [
  // perimeter: fences (S, W, E), blast wall behind the fire station, fence stub east of the hangar
  [0, 40.2, 44.9, 0.3, 2.4, FE], [-22.3, 0, 0.3, 80.6, 2.4, FE], [22.3, 0, 0.3, 80.6, 2.4, FE], [-13, -40.3, 18.6, 0.6, 4, BL], [21.25, -30, 1.9, 0.3, 2.4, FE],
  // HANGAR 3 (route end): back wall, side walls, front walls either side of the 11.6 m door
  [8, -40.2, 24.4, 0.4, 12, HW], [-4, -35, 0.4, 10.4, 12, HW], [20, -35, 0.4, 10.4, 12, HW], [-1, -30, 6.4, 0.4, 12, HW], [17, -30, 6.4, 0.4, 12, HW],
  [-2.2, -38.2, 3.2, 3.6, 3.0, OF], [1.2, -38.6, 1.6, 1.6, 1.4, K], [17.6, -38.4, 2.6, 1.4, 1.3, K], [17.8, -33.2, 1.2, 1.2, 1.2, K], [-2.4, -32.4, 1.4, 0.8, 1.0, C],
  // north: fire station, fuel bowser, radio shed, ULD containers, crates, barrier
  [-15, -22, 10, 6, 6.5, FS], [0, -21, 2.5, 6, 2.6, TU], [3.5, -25.5, 3, 3, 3, SH], [16, -20, 2.4, 2.4, 1.8, ULD], [16, -23.2, 2.4, 2.4, 1.8, ULD],
  [-2, -27, 1.4, 1.4, 1.4, K], [-20, -15, 1.4, 1.4, 1.4, K], [14, -11, 1.4, 1.4, 1.4, K], [-4, -15, 3, 0.8, 1.0, BR], [-20.6, -30, 1.6, 1.6, 1.0, DR], [20.6, -14, 1.6, 1.6, 1.0, DR],
  // mid: control tower (W) and terminal (E), barrier, baggage carts, drums
  [-17.5, -8, 6, 6, 14, TW], [13.5, 4, 11, 10, 7, TM], [6, -4, 3, 0.8, 1.0, BR], [-3.5, 4, 3, 1.4, 1.1, C], [-20.6, 4, 1.6, 1.6, 1.0, DR],
  // south: fuel farm with bund wall (W), ULDs, stairs truck, parked plane, apron barriers
  [-17, 20, 8, 3, 3.2, FT], [-17, 25, 8, 3, 3.2, FT], [-17, 16.6, 9, 0.4, 1.0, W], [5, 13, 2.4, 2.4, 1.8, ULD], [12, 28, 2.4, 2.4, 1.8, ULD], [15, 28, 2.4, 2.4, 1.8, ULD],
  [16, 19, 2, 5, 3, ST], [-12, 29, 1.6, 8, 2.2, PL], [-5, 36, 3, 0.8, 1.0, BR], [5, 36, 3, 0.8, 1.0, BR],
  // sightline breakers: apron blast walls, catering truck, mid shed, ULD by the fuel bowser
  [6.5, 25, 3.6, 0.6, 3, BL], [-5, 27, 3.2, 0.6, 3, BL], [5.5, 20.5, 2.4, 5, 3.0, TU], [-1, 1, 3, 3, 2.8, SH], [5.5, -19, 2.4, 2.4, 2.0, ULD],
];

// The escort route (taxiway centre line), start to finish; checkpoints at a third and two thirds add time to the clock
export const ROUTE = [[0, 33], [0, 18], [-10, 10], [-10, -4], [2, -10], [10, -16], [10, -28], [8, -35.5]];
const SEG = []; let LEN = 0;
for (let i = 0; i < ROUTE.length - 1; i++) { const [ax, az] = ROUTE[i], [bx, bz] = ROUTE[i + 1], l = Math.hypot(bx - ax, bz - az); SEG.push({ ax, az, bx, bz, l, s0: LEN }); LEN += l; }
export const ROUTE_LEN = LEN;
export const CHECKPOINTS = [LEN / 3, LEN * 2 / 3];
export function routeAt(s) {   // position and heading (yaw, facing along the route) at distance s
  s = Math.max(0, Math.min(LEN, s));
  for (const g of SEG) if (s <= g.s0 + g.l + 1e-6) { const t = (s - g.s0) / g.l; return { x: g.ax + (g.bx - g.ax) * t, z: g.az + (g.bz - g.az) * t, yaw: Math.atan2(-(g.bx - g.ax), -(g.bz - g.az)) }; }
  const g = SEG[SEG.length - 1]; return { x: g.bx, z: g.bz, yaw: Math.atan2(-(g.bx - g.ax), -(g.bz - g.az)) };
}
export function routeProject(x, z) {   // nearest route distance to a point
  let best = 0, bd = 1e9;
  for (const g of SEG) { const dx = g.bx - g.ax, dz = g.bz - g.az; const t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / (g.l * g.l)));
    const px = g.ax + dx * t, pz = g.az + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = g.s0 + t * g.l; } }
  return best;
}
export const SPAWNS = {
  atk: [[0, 38.5], [-2.2, 38.5], [2.2, 38.5], [-8, 37.5], [8, 37.5]],
  def: [[-14, -34], [-16.5, -34.5], [-11.5, -34.5], [-14, -37], [-18, -37]],
};
// Cover spots the defenders pick from, ahead of the tug
export const HOLDS = [[-6, 14], [4, 9], [-14, 4], [3, -2], [-6, -10], [6, -13], [13.5, -14], [3.5, -19], [13, -25], [6, -31], [16, -34], [0, -34], [-7, 2], [8, 20], [-7, 24]];
export const ROOF = [-3.8, -40, 19.8, -30.2]; // hangar interior (x0, z0, x1, z1): cameras stay under its roof
export const SITES = {};   // no plant sites in this mode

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
export function buildMap(scene) { // fallback when the baked level is missing: flat-shaded boxes
  const group = new THREE.Group();
  const col = { fence: 0x8a8f90, blastwall: 0x9a968c, hangarwall: 0x7e8a92, office: 0xd8d2c4, crate: 0x8a6a3a, bagcart: 0x3a5a7a, truck: 0xd8c040, uld: 0xb8bcc0,
    tower: 0xd8d4c8, terminal: 0xcfc8b8, fueltank: 0xe8e8e0, bund: 0xa8a49a, barrier: 0xd8d4c8, plane: 0xf0f0f0, shed: 0xb8a888, firestation: 0xb84a3a, drums: 0x2f5f8a, stairs: 0xd0d0d0 };
  const ap = new THREE.Mesh(new THREE.PlaneGeometry(46, 82), new THREE.MeshLambertMaterial({ color: 0x6a6a68 })); ap.rotation.x = -Math.PI / 2; group.add(ap);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ color: 0x6b7044 })); grass.rotation.x = -Math.PI / 2; grass.position.y = -0.02; group.add(grass);
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, h / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: col[k] || 0x888888 })));
  addRouteMarkers(group);
  scene.add(group);
  return group;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// checkpoint and finish decals on the taxiway (the yellow centre line itself is baked into the apron)
function addRouteMarkers(group) {
  const mk = (label, s, col) => {
    const p = routeAt(s);
    const t = canvasTex(512, 256, (g, w, h) => {
      g.fillStyle = col; g.fillRect(0, 0, w, 26); g.fillRect(0, h - 26, w, 26);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 120px Arial'; g.fillText(label, w / 2, h / 2 + 6);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.6), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.85 }));
    m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, p.yaw, 0);
    m.position.set(p.x, 0.03, p.z); m.renderOrder = 2; group.add(m);
  };
  mk('CP 1', CHECKPOINTS[0], 'rgba(255,200,40,.95)'); mk('CP 2', CHECKPOINTS[1], 'rgba(255,200,40,.95)');
}
const BK_TONE = 0.9, BK_FILL = 0.15;   // backdrop albedo scale, and a constant fill so its shaded faces sit with the baked shade
const RETINT = {};
// Baked level from Blender (assets/map.glb + lightmap.png), plus the unbaked backdrop (runway, trees, hills, parked aircraft).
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
        const glossy = /steel|paint|tank|glass|window|pipe|plate|wet|alu/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (/^cloth|^windsock|^flag|^tarp/.test(m.name)) return new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: m.color, side: THREE.DoubleSide, emissive: m.color.clone().multiplyScalar(0.55), emissiveMap: m.map });
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        const bm = new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lmCurve ? 1 : lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /glass|window/.test(m.name) ? 0.4 : /tank|alu/.test(m.name) ? 0.18 : 0.08, combine: THREE.AddOperation });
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
    const group = new THREE.Group(); addRouteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
