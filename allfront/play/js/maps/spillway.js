// SPILLWAY — hydroelectric dam yard map: geometry, collision, line-of-sight and navigation grid.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, yard level y = 0)
// The downstream yard of a concrete dam in a pine gorge, early morning: the turbine hall (target A, roofed) to the west, the spillway
// gate-control yard (target B) to the east, a switchyard in mid, the dam toe and access tunnel (defender spawn) to the north and the
// river road (attacker spawn) to the south.
const D = 'damtoe', G = 'guardrail', HW = 'hallwall', GN = 'generator', DK = 'desk', SP = 'spool', K = 'crate', C = 'cart', B = 'building',
  W = 'cwall', TR = 'transformer', CH = 'ctrlhouse', HO = 'hoist', TK = 'tank', BR = 'barrier', SW = 'switchhouse', TU = 'truck', PS = 'pipestack',
  DR = 'drums', KI = 'kiosk', PT = 'portal';
export const BOXES = [
  // edges: dam toe wall (N), river guardrail (S), yard walls (W/E)
  [0, -20.4, 48.8, 0.6, 6, D], [0, 20.2, 48.8, 0.3, 1.0, G], [-24.3, 0, 0.3, 40.2, 1.1, G], [24.3, 0, 0.3, 40.2, 1.1, G],
  // access tunnel portal in the dam toe (defender spawn)
  [-4.6, -19.4, 1.2, 1.4, 6, PT], [4.6, -19.4, 1.2, 1.4, 6, PT],
  // TURBINE HALL (target A): walls with a roller door (S), a side door (E) and a rear door (N); two generators inside
  [-19.375, -17, 9.55, 0.5, 9, HW], [-11.575, -17, 1.65, 0.5, 9, HW],
  [-21.825, -5, 4.65, 0.5, 9, HW], [-13.625, -5, 5.75, 0.5, 9, HW],
  [-11, -14.725, 0.5, 5.05, 9, HW], [-11, -7.275, 0.5, 5.05, 9, HW],
  [-20.4, -12.2, 3.4, 3.4, 2.6, GN], [-15.0, -12.2, 3.4, 3.4, 2.6, GN],
  [-21.6, -7.0, 2.6, 1.0, 1.1, DK], [-12.7, -15.4, 1.4, 1.4, 1.3, SP], [-12.6, -6.4, 1.2, 1.2, 1.2, K], [-18.2, -7.4, 1.6, 0.8, 1.0, C],
  // A approach: office south of the yard, store shed to the west, guard kiosk toward mid
  [-13.5, 2.2, 7, 2.4, 5.5, B], [-22, 1.5, 4.5, 2.5, 4.5, B], [-9.5, -0.5, 2.5, 4, 4.2, KI],
  // SPILLWAY GATE CONTROL (target B): control house, gate hoist, a transformer, cable spool and crates
  [21.6, -11.6, 4, 5, 4.2, CH], [21.4, -2.6, 3, 2.4, 2.4, HO], [15, -8.6, 2.6, 1.6, 2.6, TR], [13.4, -2.6, 1.2, 2.6, 1.1, K], [17.2, -1.2, 1.2, 1.2, 1.2, SP],
  // B boundaries: south workshop, connector wall + kiosk toward mid
  [13.5, 2.2, 7, 2.4, 5.5, B], [10.5, -8.5, 0.6, 3, 2.6, W], [9.5, -0.5, 2.5, 4, 4.2, KI],
  // north-east garage and the forecourt walls in front of the tunnel (gap -3.5..3.5 to mid)
  [19, -16.5, 10, 6, 6.5, B], [-6, -12, 5, 0.6, 2.6, W], [6, -12, 5, 0.6, 2.6, W],
  // mid switchyard: switchgear house, transformer, oil tank, jersey barriers
  [0, -5, 3.4, 3, 4.2, SW], [-4.5, -2.5, 1.8, 1.8, 2.2, TR], [4.6, -3.2, 1.6, 1.6, 2.0, TK], [-6, 2.2, 3, 0.8, 1.0, BR], [6, 2.6, 3, 0.8, 1.0, BR],
  // south: office and warehouse, the yard gatehouse
  [-9, 8, 5, 5, 6, B], [9, 8, 5, 5, 6, B], [0, 10, 9, 3, 3.2, B],
  // west lane / east lane: service trucks, crates, oil drums
  [-20, 9, 2.5, 6, 2.4, TU], [-15, 5.4, 1.4, 1.4, 1.4, K], [-22.6, 4.8, 1.6, 1.6, 1.0, DR],
  [19, 9, 2.5, 6, 2.4, TU], [15, 5.4, 1.4, 1.4, 1.4, K], [22.6, 4.8, 1.6, 1.6, 1.0, DR],
  // north: pipe stack by the garage, crates
  [10.5, -15.5, 1.2, 5, 2.6, PS], [-9, -17.6, 1.4, 1.4, 1.2, K], [16.5, -12.4, 2.4, 1.2, 1.2, K],
  // river road (attacker spawn): jersey barriers, drums, a cable spool, a pipe stack
  [-5, 16, 3, 0.8, 1.0, BR], [5, 16, 3, 0.8, 1.0, BR], [-22.4, 18.4, 2, 2, 1.0, DR], [22.4, 18.4, 2, 2, 1.0, DR],
  [-13, 15, 1.6, 1.6, 1.4, SP], [13.5, 15.5, 2.5, 2.5, 2.4, PS],
];

// Targets: both must be destroyed for the attackers to win the round
export const SITES = { A: { x: -15.2, z: -8.4, r: 2.2, name: 'Turbine hall' }, B: { x: 17.6, z: -6.2, r: 2.2, name: 'Gate control' } };
export const SPAWNS = {
  atk: [[0, 18], [-2, 19], [2, 19], [-3.4, 17.6], [3.4, 17.6]],
  def: [[0, -17.5], [-2, -18.4], [2, -18.4], [-3.6, -16.4], [3.6, -16.4]],
};
// Defender hold points around each target
export const HOLDS = {
  A: [[-21.4, -9.2], [-12.4, -10.9], [-13.4, -15.6]],
  B: [[16.5, -10.8], [12.2, -5.6], [22.4, -6.4]],
  mid: [[0, -9], [-2.6, -14.5], [2.6, -14.5]],
};
// Attackers gather here before pushing onto a target
export const STAGES = { A: [[-21.5, 13.5], [-16, 12], [-4, 5.2]], B: [[21.5, 13.5], [16, 12], [4, 5.2]] };
// Smoke targets that cut defender sightlines onto each target
export const SMOKES = { A: [[-18, -3.6], [-9.4, -11]], B: [[16.5, -10.5], [11.4, -5]] };
export const ROOF = [-24.15, -17.25, -10.75, -4.75]; // turbine hall interior (x0, z0, x1, z1): cameras stay under its roof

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
// ---------- spillway water effects: jet spray off the flip bucket, mist over the plunge pool, drifting foam on the basin ----------
export const FX = { chute: null, spray: null, mist: null, foam: null, t: 0 };
const LIP = { x0: 25.6, x1: 43.8, y: -2.0, z: -10.4 };   // flip-bucket lip of the chute (game coords)
function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
function foamTex(N, alpha) {   // tileable foam lace (alpha=false) or a soft-edged oval mask (alpha=true)
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N);
  const blobs = []; for (let i = 0; i < 90; i++) blobs.push([Math.random() * N, Math.random() * N, 4 + Math.random() * 18]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v;
    if (alpha) { const dx = (x / N - 0.5) * 2, dy = (y / N - 0.5) * 2, d = Math.hypot(dx * 1.0, dy * 1.0); v = Math.max(0, Math.min(1, (1 - d) * 1.6)) * (0.75 + 0.25 * Math.sin(x * 0.11) * Math.sin(y * 0.07)); }
    else {
      v = 0; for (const [bx, by, br] of blobs) { let dx = Math.abs(x - bx), dy = Math.abs(y - by); dx = Math.min(dx, N - dx); dy = Math.min(dy, N - dy); const d = Math.hypot(dx, dy) / br; if (d < 1) v = Math.max(v, 1 - d); }
      v = Math.min(1, Math.pow(v, 0.6) * 1.15) * (0.7 + 0.3 * Math.sin(x * 0.4 + y * 0.23));
    }
    const i = (y * N + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = alpha ? 255 * v : 200 + 55 * v; im.data[i + 3] = alpha ? 255 : 255 * v;
  }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function particles(n, size, opacity) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: softDot(), vertexColors: true, transparent: true, opacity, depthWrite: false, sizeAttenuation: true, fog: true }));
  p.frustumCulled = false; p.userData = { v: new Float32Array(n * 3), age: Float32Array.from({ length: n }, () => -Math.random() * 3), life: new Float32Array(n).fill(1) }; return p;
}
function buildSpray(scene) {
  FX.spray = particles(260, 2.4, 0.85); FX.mist = particles(90, 9.0, 0.5); scene.add(FX.spray, FX.mist);
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(22, 30), new THREE.MeshBasicMaterial({ map: foamTex(256, false), alphaMap: foamTex(128, true), transparent: true, depthWrite: false, color: 0xe8f0f0, fog: true }));
  pl.material.map.repeat.set(2, 2.6); pl.rotation.x = -Math.PI / 2; pl.position.set(34.8, -4.95, 4.0); pl.renderOrder = 1; scene.add(pl); FX.foam = pl.material;
}
function respawn(P, i, mist) {
  const ud = P.userData, pos = P.geometry.attributes.position.array, v = ud.v, k = i * 3;
  if (mist) { pos[k] = 28 + Math.random() * 14; pos[k + 1] = -4.5 + Math.random(); pos[k + 2] = -2 + Math.random() * 14; v[k] = (Math.random() - 0.5) * 0.6; v[k + 1] = 0.6 + Math.random() * 0.9; v[k + 2] = 0.6 + Math.random() * 1.2; ud.life[i] = 5 + Math.random() * 4; }
  else { pos[k] = LIP.x0 + Math.random() * (LIP.x1 - LIP.x0); pos[k + 1] = LIP.y + Math.random() * 0.6; pos[k + 2] = LIP.z + Math.random() * 0.8; v[k] = (Math.random() - 0.5) * 1.6; v[k + 1] = 5 + Math.random() * 4.5; v[k + 2] = 8 + Math.random() * 6; ud.life[i] = 1.4 + Math.random() * 1.2; }
  ud.age[i] = 0;
}
function stepParticles(P, dt, mist) {
  const ud = P.userData, pos = P.geometry.attributes.position.array, col = P.geometry.attributes.color.array, v = ud.v, n = ud.age.length;
  for (let i = 0; i < n; i++) {
    ud.age[i] += dt; if (ud.age[i] < 0) { col[i * 4 + 3] = 0; continue; }   // staggered start
    if (ud.age[i] > ud.life[i]) respawn(P, i, mist);
    const k = i * 3, f = ud.age[i] / ud.life[i];
    if (!mist) { v[k + 1] -= 9.8 * dt * 0.8; v[k] *= 1 - 0.3 * dt; v[k + 2] *= 1 - 0.25 * dt; }
    pos[k] += v[k] * dt; pos[k + 1] += v[k + 1] * dt; pos[k + 2] += v[k + 2] * dt;
    if (!mist && pos[k + 1] < -4.8) { pos[k + 1] = -4.8; v[k + 1] = Math.abs(v[k + 1]) * 0.15; }
    const a = mist ? Math.sin(Math.PI * Math.min(1, f)) * 0.55 : (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85) * 0.9;
    col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 0.95; col[i * 4 + 3] = Math.max(0, a);
  }
  P.geometry.attributes.position.needsUpdate = true; P.geometry.attributes.color.needsUpdate = true;
}
export function waterFx(dt) {
  FX.t += dt;
  if (SEA.mesh) { const nm = SEA.mesh.material.normalMap; nm.offset.x += dt * 0.004; nm.offset.y += dt * 0.0025; }
  if (FX.chute) FX.chute.map.offset.y += dt * 1.6;
  if (FX.foam) { FX.foam.map.offset.y -= dt * 0.05; FX.foam.map.offset.x = 0.03 * Math.sin(FX.t * 0.3); }
  if (FX.spray) { stepParticles(FX.spray, dt, false); stepParticles(FX.mist, dt, true); }
}
const BK_TONE = 0.9, BK_FILL = 0.15;   // backdrop albedo scale, and a constant fill so its shaded faces sit with the baked shade
const RETINT = {};   // per-material albedo fixes for the baked level (none needed here)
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
          envMap: glossy ? env : null, reflectivity: /glass|window/.test(m.name) ? 0.4 : /tank/.test(m.name) ? 0.18 : /wet/.test(m.name) ? 0.035 : 0.08, combine: THREE.AddOperation });
        if (lmCurve) bm.onBeforeCompile = lmCurve;
        if (RETINT[m.name]) bm.color.multiply(new THREE.Color(...RETINT[m.name]));
        return bm;
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      if (!Array.isArray(o.material) && o.material.name === 'helideck') fitUV(o.geometry);
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    let water = null; const toned = new Map();   // the backdrop is lit in real time: tone it and give it a shade fill to sit with the baked level (materials are shared: once each, remembering which glowed)
    bk.scene.traverse(o => {
      if (!o.isMesh) return;
      o.matrixAutoUpdate = false; o.updateMatrix();
      const m = o.material, n = m.name || '';
      if (!toned.has(m)) {
        const glow = !!(m.emissive && m.emissive.getHex() !== 0); toned.set(m, glow);
        if (!glow && m.color) { m.color.multiplyScalar(BK_TONE); m.envMapIntensity = 0.6; if (m.emissive) { m.emissive.copy(m.color).multiplyScalar(BK_FILL); m.emissiveMap = m.map || null; } }
      }
      if (/sea/.test(n)) {   // river, basin and reservoir share one water material (one scrolling normal map)
        water ||= new THREE.MeshStandardMaterial({ name: 'water', color: 0x173a3a, roughness: 0.3, metalness: 0.0, envMapIntensity: 1.1, normalMap: waveNormals(), normalScale: new THREE.Vector2(0.4, 0.4) });
        o.material = water; if (!SEA.mesh) SEA.mesh = o;
      } else if (/^foam/.test(n)) {   // white water down the chute: unlit (it is bright in any light), its texture scrolled down the slope
        if (!FX.chute) { FX.chute = new THREE.MeshBasicMaterial({ name: n, map: m.map, color: 0xd8e2e2 }); FX.chute.map.wrapS = FX.chute.map.wrapT = THREE.RepeatWrapping; }
        o.material = FX.chute;
      }
      else if (toned.get(m)) o.material = new THREE.MeshBasicMaterial({ color: m.emissive.clone().multiplyScalar(1.4) });
    });
    scene.add(bk.scene);
    if (FX.chute) buildSpray(scene);
    const group = new THREE.Group(); addSiteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
