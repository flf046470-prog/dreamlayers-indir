// NORTHGATE — arctic research station map: geometry, collision, line-of-sight and navigation grid.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, ground y = 0)
// Kinds: W snow berm (perimeter), M station walls / sheds, C shipping container, T fuel tank, R radar base,
//        K crates / lab benches, V snowcat, B concrete barrier (waist-high), L lattice mast
const W = 'berm', M = 'module', C = 'container', T = 'tank', R = 'radar', K = 'crate', V = 'snowcat', B = 'barrier', L = 'mast';
export const CEIL = 3.4;
export const BOXES = [
  // snow berms around the compound
  [0, -24.5, 69, 1, 2.6, W], [0, 24.5, 69, 1, 2.6, W], [-34.5, 0, 1, 50, 2.6, W], [34.5, 0, 1, 50, 2.6, W],
  // main station hall (mid): doors N, S, E, W; centre partition breaks the straight N-S line
  [-5.1, -7, 7.8, 0.3, 3.4, M], [5.1, -7, 7.8, 0.3, 3.4, M], [-5.1, 4, 7.8, 0.3, 3.4, M], [5.1, 4, 7.8, 0.3, 3.4, M],
  [-9, -4.75, 0.3, 4.5, 3.4, M], [-9, 1.75, 0.3, 4.5, 3.4, M], [9, -4.75, 0.3, 4.5, 3.4, M], [9, 1.75, 0.3, 4.5, 3.4, M],
  [0, -1.5, 4.2, 0.3, 2.6, M], [-5.5, -4.6, 3, 0.8, 1.0, K], [5.5, 1.6, 3, 0.8, 1.0, K], [-6.2, 2.9, 1.6, 0.8, 1.9, K], [6.2, -5.9, 1.6, 0.8, 1.9, K],
  // west: fuel farm and container yard
  [-21, -3, 3.2, 3.2, 4, T], [-16.5, -3, 3.2, 3.2, 4, T], [-21, 2, 3.2, 3.2, 4, T],
  [-27, 6, 6, 2.5, 2.6, C], [-17, 9.5, 2.5, 6, 2.6, C], [-25, 13.5, 6, 2.5, 5.2, C], [-30.5, -6, 2.5, 6, 2.6, C],
  [-12.5, 10, 1.3, 1.3, 1.3, K], [-12.6, 11.4, 1.1, 1.1, 1.1, K], [-28.5, 0, 3, 0.6, 1.0, B], [-12.5, -11, 3, 0.6, 1.0, B],
  // east: radar dome, generator shed, snowcats, containers
  [22, -3, 6, 6, 2.4, R], [14.5, -10.5, 4, 3, 3, M], [16, 7, 2.4, 4.2, 2.4, V], [28, 1, 4.2, 2.4, 2.4, V],
  [27, 9, 6, 2.5, 2.6, C], [19, 13.5, 2.5, 6, 5.2, C], [30.5, -6, 2.5, 6, 2.6, C], [12.5, -11, 3, 0.6, 1.0, B], [13, 10.6, 1.3, 1.3, 1.3, K],
  // north: helipad huts, comms building, mast, cover
  [-31, -21.5, 4, 3, 3, M], [31, -21.5, 4, 3, 3, M], [0, -22.5, 10, 3, 3.6, M], [8, -17, 1.2, 1.2, 12, L],
  [-21, -19.5, 1.4, 1.4, 1.4, K], [-20, -13, 3, 0.6, 1.0, B], [21, -19.5, 1.4, 1.4, 1.4, K], [20, -13, 3, 0.6, 1.0, B],
  [-5, -13.5, 5, 2.4, 2.6, C], [6, -13, 2.5, 5, 2.6, C],
  // south: vehicle hangar (attacker spawn) and approach cover
  [-7, 21.8, 0.3, 4.4, 4.5, M], [7, 21.8, 0.3, 4.4, 4.5, M],
  [-2.5, 12, 6, 2.5, 2.6, C], [10.5, 15.5, 2.5, 6, 2.6, C], [-10.5, 16, 2.5, 6, 2.6, C], [4.5, 9, 1.3, 1.3, 1.3, K],
  [-6, 8, 3, 0.6, 1.0, B], [7.5, 6.8, 3, 0.6, 1.0, B],
];

// Helipads (the "sites"): the VIP must reach one of them
export const SITES = { A: { x: -26, z: -17, r: 3.4, name: 'West Pad' }, B: { x: 26, z: -17, r: 3.4, name: 'East Pad' } };
export const VIP_SPAWN = [0, 21.2];
export const SPAWNS = {
  atk: [[0, 19], [-2.2, 19.6], [2.2, 19.6], [-4, 18.8], [4, 18.8]],
  def: [[0, -18.5], [-2.2, -18], [2.2, -18], [-4, -18.6], [4, -18.6]],
};
// Defender posts
export const HOLDS = {
  A: [[-23.5, -13], [-17.5, -15], [-13, -8.5]],
  B: [[23.5, -13], [17.5, -15], [13, -8.5]],
  mid: [[0, -9.5], [-2.5, -11]],
};
// Escorts gather here (out of sight) before the push
export const STAGES = { A: [[-22.5, 9], [-20, 12.5], [-27.5, 9.5]], B: [[23, 11], [22, 7.5], [27.5, 12]] };
export const ROOF = [-9, -7, 9, 4]; // main hall interior (director keeps cameras below its roof)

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
const X0 = -35, Z0 = -25, GW = 70, GH = 50;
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
  while (open.length && iter++ < 6000) {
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

// ---------- procedural textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function speckle(g, w, h, n, a, light = false) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = light ? `rgba(255,255,255,${rnd() * a})` : `rgba(0,0,0,${rnd() * a})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
  }
}
const TEX = {
  ground: () => canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#8c8578'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, 0.18); speckle(g, w, h, 3000, 0.12, true);
    g.strokeStyle = 'rgba(40,36,30,.45)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(30,25,20,${0.05 + rnd() * 0.08})`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 60, 10 + rnd() * 40, rnd() * 3, 0, 7); g.fill(); }
  }),
  wall: () => canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#b9ab95'; g.fillRect(0, 0, w, h);
    const bh = 32, bw = 96;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const x = c * bw + (r % 2) * bw / 2, l = 150 + rnd() * 40;
      g.fillStyle = `rgb(${l + 30},${l + 14},${l - 8})`; g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
    }
    speckle(g, w, h, 6000, 0.15);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,30,20,.25)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }),
  block: () => canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d9d2c3'; g.fillRect(0, 0, w, h); speckle(g, w, h, 7000, 0.12);
    g.fillStyle = 'rgba(70,90,110,.9)'; for (let i = 0; i < 2; i++) g.fillRect(70 + i * 230, 140, 140, 150);
    g.strokeStyle = '#6b6457'; g.lineWidth = 8; for (let i = 0; i < 2; i++) g.strokeRect(70 + i * 230, 140, 140, 150);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, h - 40, w, 40);
  }),
  crate: () => canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9a6b3c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(60,35,15,${0.15 + rnd() * 0.2})`; g.fillRect(0, i * 32, w, 2); }
    speckle(g, w, h, 2500, 0.2);
    g.strokeStyle = '#5c3b1c'; g.lineWidth = 18; g.strokeRect(9, 9, w - 18, h - 18);
    g.beginPath(); g.moveTo(14, 14); g.lineTo(w - 14, h - 14); g.stroke();
  }, false),
  container: (col) => canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 5, h); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 7, 0, 3, h); }
    speckle(g, w, h, 4000, 0.18);
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(110,55,25,${0.1 + rnd() * 0.25})`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 6, 10 + rnd() * 50); }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
  }),
};

// Box geometry with UVs scaled to world size (so textures tile at constant density)
function boxGeo(w, h, d, s) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const k = f * 4 + v; uv.setXY(k, uv.getX(k) * dims[f][0] / s, uv.getY(k) * dims[f][1] / s);
  }
  return g;
}

export function buildMap(scene) { // fallback when the baked level is missing: flat-shaded boxes
  const group = new THREE.Group();
  const col = { berm: 0xe8edf2, module: 0xb3362c, container: 0x3e6f8f, tank: 0xd6d2c4, radar: 0x9aa0a6, crate: 0x8a6a45, snowcat: 0xd8891c, barrier: 0xa9a49a, mast: 0x9a2a22 };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), new THREE.MeshLambertMaterial({ color: 0xeef2f6 })); floor.rotation.x = -Math.PI / 2; group.add(floor);
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, h / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: col[k] || 0x888888 })));
  addSiteMarkers(group);
  scene.add(group);
  return group;
}

function addSiteMarkers(group) {
  // helipads get their painted H from Blender; add a soft green extraction ring + pad name for readability
  const ring = (x, z, r, color, label) => {
    const t = canvasTex(512, 512, (g, w, h) => {
      g.strokeStyle = color; g.lineWidth = 12; g.setLineDash([36, 22]);
      g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, 7); g.stroke();
      if (label) { g.setLineDash([]); g.fillStyle = color; g.font = 'bold 64px Arial'; g.textAlign = 'center'; g.fillText(label, w / 2, h - 52); }
    }, false);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, z); m.renderOrder = 2; group.add(m);
  };
  for (const s of Object.values(SITES)) ring(s.x, s.z, s.r + 0.6, 'rgba(70,230,150,.75)', s.name.toUpperCase());
}

// Baked level from Blender (assets/map.glb + lightmap.png). Static surfaces use albedo × baked GI.
export async function loadBaked(scene, base = 'assets/') {
  try {
    const L = new GLTFLoader();
    const [lv, bk, lmTex, lighting] = await Promise.all([
      L.loadAsync(base + 'map.glb'), L.loadAsync(base + 'backdrop.glb'),
      new THREE.TextureLoader().loadAsync(base + 'lightmap.png'), fetch(base + 'lighting.json').then(r => r.json()),
    ]);
    lmTex.flipY = false; lmTex.channel = 1; lmTex.colorSpace = THREE.SRGBColorSpace;
    const env = scene.environment;
    lv.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => {
        const glossy = /steel|darkmetal|glass|tank|snowcat|radome/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        return new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /glass/.test(m.name) ? 0.35 : 0.08, combine: THREE.AddOperation });
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    bk.scene.traverse(o => {
      if (!o.isMesh) return;
      o.matrixAutoUpdate = false; o.updateMatrix();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => /^ice/.test(m.name)
        ? new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.12, metalness: 0.1, envMap: env })
        : new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: m.map ? (/^rock/.test(m.name) ? 0x4c5056 : 0xf2f5f8) : m.color }));
      o.material = Array.isArray(o.material) ? conv : conv[0];
    });
    scene.add(bk.scene);
    const group = new THREE.Group(); addSiteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
