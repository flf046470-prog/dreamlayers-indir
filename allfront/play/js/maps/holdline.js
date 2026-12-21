// HOLDLINE — Harbor Yard map: geometry, collision, line-of-sight and navigation grid.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, floor y = 0)
const W = 'wall', C = 'container', K = 'crate', B = 'block', R = 'barrels', L = 'pallets';
export const BOXES = [
  // perimeter
  [0, -22.5, 66, 1, 7, W], [0, 22.5, 66, 1, 7, W], [-32.5, 0, 1, 46, 7, W], [32.5, 0, 1, 46, 7, W],
  // west office block (splits A-lane / mid) and east block (splits mid / B-lane)
  [-9, 4, 10, 12, 5, B], [8, 8, 8, 12, 5, B],
  // warehouse (B site) walls with doors: south 19-22, west z -11..-8, north 24-27
  [16, -1, 6, 0.6, 5, W], [27, -1, 10, 0.6, 5, W],
  [13, -14, 0.6, 6, 5, W], [13, -4.5, 0.6, 7, 5, W],
  [18.5, -17, 11, 0.6, 5, W], [29.5, -17, 5, 0.6, 5, W],
  // defender spawn screen walls (gap -4..4 to mid)
  [-8, -14, 8, 0.6, 3.2, W], [8.5, -14, 9, 0.6, 3.2, W],
  // B site interior
  [22, -9, 2, 2, 1.2, K], [25, -6, 1.4, 1.4, 1.4, K], [18, -13, 6, 1, 2.4, C], [27.5, -12, 1, 4, 2.4, C],
  // A site
  [-22, -10, 6, 2.5, 2.6, C], [-17.5, -5.5, 2.5, 6, 2.6, C], [-26, -5, 1.5, 1.5, 1.2, K], [-24.5, -15, 2, 2, 1.2, K],
  // mid
  [0, 7, 1.5, 1.5, 1.2, K], [-1.5, -4, 2, 1, 1.1, K], [-1.5, 0.5, 5, 2.5, 2.6, C], [1.75, 4.5, 4.5, 2.5, 2.6, C], [2.5, -9, 2.5, 5, 2.6, C],
  // west lane
  [-24, 10, 2.5, 6, 2.6, C], [-19, 3, 1.5, 1.5, 1.2, K], [-28, -0.5, 2, 2, 1.2, K],
  // east lane
  [21, 8, 6, 2.5, 2.6, C], [16, 3, 1.5, 1.5, 1.2, K], [27, 4, 2, 2, 1.4, K],
  // spawns
  [-6, 17, 3, 1, 1.2, K], [6, 17, 3, 1, 1.2, K], [-6, -19, 2, 2, 1.2, K], [8, -19, 3, 1, 1.2, K],
  // props (barrel clusters, pallet stacks)
  [-30.6, 20.6, 2.2, 2.2, 1.0, R], [30.6, -20.6, 2.2, 2.2, 1.0, R], [-30.6, -20.6, 2.2, 2.2, 1.0, R], [30.4, 14, 1.6, 2.4, 1.0, R],
  [-15, 11.5, 1.3, 1.3, 0.9, L], [12.6, 2.2, 1.3, 1.3, 1.2, L], [-12, -20.8, 2.4, 1.3, 0.75, L], [18, 20.8, 2.6, 1.3, 1.05, L],
];

export const SITES = { A: { x: -22, z: -7, r: 4.2 }, B: { x: 23, z: -8.5, r: 4.2 } };
export const SPAWNS = {
  atk: [[0, 19.5], [-2, 20.5], [2, 20.5], [-3.5, 19], [3.5, 19]],
  def: [[0, -19.5], [-2, -20.5], [2, -20.5], [-3.5, -18.5], [3.5, -18.5]],
};
// Defender hold points, attacker post-plant spots
export const HOLDS = {
  A: [[-20, -13], [-14.5, -9], [-27, -9]],
  B: [[20, -6], [26, -10], [17, -9]],
  mid: [[0, -12], [-2, -16]],
};
// Attackers gather here before executing onto a site
export const STAGES = { A: [[-24, 15.5], [-21.5, 16.5], [-1.5, 14.5]], B: [[21, 12], [23.5, 12.5], [2, 14.5]] };
export const ROOF = [13, -17, 32, -1]; // warehouse roof extents (x0,z0,x1,z1)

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
const X0 = -32, Z0 = -22, GW = 64, GH = 44;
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

export function buildMap(scene) {
  const group = new THREE.Group();
  const lambert = (map, extra = {}) => new THREE.MeshLambertMaterial({ map, ...extra });
  // ground
  const gTex = TEX.ground(); gTex.repeat.set(16, 11);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(66, 46), lambert(gTex));
  ground.rotation.x = -Math.PI / 2; group.add(ground);

  const buckets = { wall: [], block: [], crate: [], c0: [], c1: [], c2: [], c3: [] };
  let ci = 0;
  for (const [cx, cz, w, d, h, kind] of BOXES) {
    let geo, key;
    if (kind === R || kind === L) { geo = new THREE.BoxGeometry(w, h, d); key = 'crate'; }
    else if (kind === C) { geo = boxGeo(w, h, d, Math.max(w, d) > 4 ? 3 : 2.6); key = 'c' + (ci++ % 4); }
    else if (kind === K) { geo = new THREE.BoxGeometry(w, h, d); key = 'crate'; }
    else if (kind === B) { geo = boxGeo(w, h, d, 5); key = 'block'; }
    else { geo = boxGeo(w, h, d, 4); key = 'wall'; }
    geo.translate(cx, h / 2, cz); buckets[key].push(geo);
  }
  const conCols = ['#b8452c', '#2f6b9a', '#3f7d5c', '#d29a2a'];
  const mats = {
    wall: lambert(TEX.wall()), block: lambert(TEX.block()), crate: lambert(TEX.crate()),
    c0: lambert(TEX.container(conCols[0])), c1: lambert(TEX.container(conCols[1])), c2: lambert(TEX.container(conCols[2])), c3: lambert(TEX.container(conCols[3])),
  };
  for (const k in buckets) if (buckets[k].length) group.add(new THREE.Mesh(mergeGeometries(buckets[k]), mats[k]));

  // contact shadows under every box (cheap fake AO)
  const shTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, false);
  const shGeos = [];
  for (const [cx, cz, w, d, h, kind] of BOXES) {
    if (kind === W && (w > 30 || d > 30)) continue;
    const p = new THREE.PlaneGeometry(w + 1.4, d + 1.4); p.rotateX(-Math.PI / 2); p.translate(cx, 0.01, cz); shGeos.push(p);
  }
  group.add(new THREE.Mesh(mergeGeometries(shGeos), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false })));

  // warehouse roof (visual only) + light strips
  const [rx0, rz0, rx1, rz1] = ROOF;
  const roof = new THREE.Mesh(boxGeo(rx1 - rx0, 0.3, rz1 - rz0, 4), lambert(TEX.wall(), { color: 0x8a8a8a }));
  roof.position.set((rx0 + rx1) / 2, 5.15, (rz0 + rz1) / 2); group.add(roof);
  for (let i = 0; i < 3; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 12), new THREE.MeshBasicMaterial({ color: 0xfff2d0 }));
    strip.position.set(17 + i * 5, 4.95, -9); group.add(strip);
  }
  const wl = new THREE.PointLight(0xffe7c0, 18, 16, 1.6); wl.position.set(22, 4, -9); group.add(wl);

  addSiteMarkers(group);
  // harbour backdrop: cranes and distant water beyond the walls
  const crane = new THREE.MeshLambertMaterial({ color: 0xc8a032 });
  const cGeos = [];
  for (const [x, z] of [[-20, -40], [8, -44], [36, -30]]) {
    for (const ox of [-3, 3]) for (const oz of [-3, 3]) { const g = new THREE.BoxGeometry(0.6, 26, 0.6); g.translate(x + ox, 13, z + oz); cGeos.push(g); }
    const top = new THREE.BoxGeometry(1.2, 1.4, 34); top.translate(x, 26, z + 6); cGeos.push(top);
    const cab = new THREE.BoxGeometry(4, 3, 4); cab.translate(x, 23.5, z); cGeos.push(cab);
  }
  group.add(new THREE.Mesh(mergeGeometries(cGeos), crane));
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ color: 0x24495e }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.6; group.add(sea);
  // skyline of stacked containers outside the yard
  const outGeos = [[], [], [], []];
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2, r = 46 + rnd() * 40, x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r;
    const stack = 1 + Math.floor(rnd() * 4);
    for (let s = 0; s < stack; s++) { const g = new THREE.BoxGeometry(6, 2.6, 2.5); g.rotateY(a); g.translate(x, 1.3 + s * 2.6, z); outGeos[(i + s) % 4].push(g); }
  }
  outGeos.forEach((gs, i) => group.add(new THREE.Mesh(mergeGeometries(gs), mats['c' + i])));

  scene.add(group);
  return group;
}

function addSiteMarkers(group) {
  // site markers painted on the floor
  for (const [name, s] of Object.entries(SITES)) {
    const t = canvasTex(512, 512, (g, w, h) => {
      g.strokeStyle = 'rgba(230,60,40,.75)'; g.lineWidth = 14; g.setLineDash([40, 22]);
      g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, 7); g.stroke();
      g.setLineDash([]); g.fillStyle = 'rgba(230,60,40,.8)'; g.font = 'bold 300px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(name, w / 2, h / 2 + 16);
    }, false);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.r * 2, s.r * 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(s.x, 0.02, s.z); group.add(m);
  }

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
        const glossy = /glass|frame|darkmetal/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        if (emissive) return new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
        return new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.map ? 0xffffff : m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale,
          envMap: glossy ? env : null, reflectivity: /glass/.test(m.name) ? 0.35 : 0.12, combine: THREE.AddOperation });
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    bk.scene.traverse(o => { if (o.isMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); if (/glass/.test(o.material.name)) { o.material = new THREE.MeshStandardMaterial({ color: 0x1d3b4c, roughness: 0.15, metalness: 0.1 }); } } });
    scene.add(bk.scene);
    const group = new THREE.Group(); addSiteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}
