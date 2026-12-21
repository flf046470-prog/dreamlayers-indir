// FORGEPOINT — steel foundry hall map: geometry, collision, line-of-sight and navigation grid.
import * as THREE from '../three.module.js';
import { mergeGeometries } from '../BufferGeometryUtils.js';
import { GLTFLoader } from '../GLTFLoader.js';

// Boxes: [cx, cz, w, d, h, kind]  (x = east, z = south, units = metres, floor y = 0, the whole foundry hall is under a roof)
// The layout is mirror-symmetric in x: team 0 spawns in the west bay, team 1 in the east bay.
// Kinds: W outer wall, P brick partition, F blast furnace, L ladle on its stand, I ingot stacks / casting moulds (waist-high),
//        O steel coils, K crates, B control booth, C steel columns, X roller conveyor, R steel racks
const W = 'wall', P = 'brick', F = 'furnace', L = 'ladle', I = 'ingot', O = 'coil', K = 'crate', B = 'booth', C = 'column', X = 'conveyor', R = 'rack';
export const CEIL = 8;
export const BOXES = [
  // outer walls
  [0, -16.5, 45, 1, 8, W], [0, 16.5, 45, 1, 8, W], [-22.5, 0, 1, 34, 8, W], [22.5, 0, 1, 34, 8, W],
  // brick partitions split the hall into three lanes (casting floor / furnace / coil yard)
  [-13, -6, 8, 0.6, 4, P], [0, -6, 6, 0.6, 4, P], [13, -6, 8, 0.6, 4, P],
  [-13, 6, 8, 0.6, 4, P], [0, 6, 6, 0.6, 4, P], [13, 6, 8, 0.6, 4, P],
  [-9, -6, 0.7, 0.7, 8, C], [9, -6, 0.7, 0.7, 8, C], [-17, -6, 0.7, 0.7, 8, C], [17, -6, 0.7, 0.7, 8, C],
  [-9, 6, 0.7, 0.7, 8, C], [9, 6, 0.7, 0.7, 8, C], [-17, 6, 0.7, 0.7, 8, C], [17, 6, 0.7, 0.7, 8, C],
  // furnace lane: the blast furnace in the middle, coils and moulds, spawn cover
  [0, 0, 5, 5, 7, F],
  [-8.5, -2.6, 1.6, 1.6, 1.5, O], [8.5, -2.6, 1.6, 1.6, 1.5, O], [-9, 3, 2.4, 1.2, 1.1, I], [9, 3, 2.4, 1.2, 1.1, I],
  [-16, -2, 1.4, 1.4, 1.4, K], [16, -2, 1.4, 1.4, 1.4, K], [-15, 2.4, 2.4, 1.2, 1.2, I], [15, 2.4, 2.4, 1.2, 1.2, I],
  // casting floor (north): ladle, casting moulds, ingot stacks, racks, crates
  [0, -11.5, 2.8, 2.8, 2.6, L],
  [-7, -10, 2.6, 1.4, 0.9, I], [7, -10, 2.6, 1.4, 0.9, I], [-12, -13.5, 1.8, 1.2, 1.2, I], [12, -13.5, 1.8, 1.2, 1.2, I],
  [-5, -14.8, 3, 1, 2.2, R], [5, -14.8, 3, 1, 2.2, R], [-18, -10, 1.4, 1.4, 1.4, K], [18, -10, 1.4, 1.4, 1.4, K],
  // coil yard (south): roller conveyor, coils, control booth, crates
  [0, 10.5, 8, 1.2, 1.0, X], [-8, 9.5, 1.6, 1.6, 1.5, O], [8, 9.5, 1.6, 1.6, 1.5, O], [-10.5, 13, 1.6, 1.6, 1.5, O], [10.5, 13, 1.6, 1.6, 1.5, O],
  [0, 14.8, 4.4, 2, 2.8, B], [-17, 12, 1.4, 1.4, 1.4, K], [17, 12, 1.4, 1.4, 1.4, K], [-14, 9, 2.4, 1.2, 1.2, I], [14, 9, 2.4, 1.2, 1.2, I],
];

export const SITES = {};   // no objective sites: gun-progression team deathmatch
// many spawn points per team; respawns pick a safe one (far from and out of sight of enemies)
export const SPAWNS = {
  0: [[-20.5, -2], [-20.5, 0], [-20.5, 2], [-19.5, -4], [-19.5, 4], [-20.5, -11], [-20.5, 11], [-19, -14], [-19, 14], [-14, -11.5], [-14, 12.5]],
};
SPAWNS[1] = SPAWNS[0].map(([x, z]) => [-x, z]);
// roam points bots patrol between when nobody is in sight (lane, x)
export const ROAM = [
  [-10, -11], [10, -11], [0, -8.4], [-14, -8.5], [14, -8.5], [-3, -12.5], [3, -12.5],
  [-6, 0], [6, 0], [0, -4.2], [0, 4.2], [-12, 0], [12, 0],
  [-6, 12.5], [6, 12.5], [0, 8.2], [-14, 11], [14, 11], [-4, 12.8], [4, 12.8],
];
export const ROOF = [-22, -16, 22, 16]; // the whole foundry is indoors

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
const X0 = -23, Z0 = -17, GW = 46, GH = 34;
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
  const col = { wall: 0x7a6a5e, brick: 0x8a4a36, column: 0x4a5058, furnace: 0x3a3a3c, ladle: 0x5a5048, ingot: 0x6a6e74, coil: 0x9aa0a8, crate: 0x8a6a45, booth: 0x6a7a6a, conveyor: 0x505458, rack: 0x8a5a2a };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), new THREE.MeshLambertMaterial({ color: 0x8c8a84 })); floor.rotation.x = -Math.PI / 2; group.add(floor);
  const byKind = {};
  for (const [cx, cz, w, d, h, kind] of BOXES) { const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, h / 2, cz); (byKind[kind] ||= []).push(g); }
  for (const [k, gs] of Object.entries(byKind)) group.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshLambertMaterial({ color: col[k] || 0x888888 })));
  addSiteMarkers(group);
  scene.add(group);
  return group;
}

function addSiteMarkers(group) {
  // painted site letter + name ring so the site edge reads in VR
  const ring = (x, z, r, color, label) => {
    const t = canvasTex(512, 512, (g, w, h) => {
      g.strokeStyle = color; g.lineWidth = 12; g.setLineDash([36, 22]);
      g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, 7); g.stroke();
      if (label) { g.setLineDash([]); g.fillStyle = color; g.font = 'bold 64px Arial'; g.textAlign = 'center'; g.fillText(label, w / 2, h - 52); }
    }, false);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, z); m.renderOrder = 2; group.add(m);
  };
  for (const [k, s] of Object.entries(SITES)) ring(s.x, s.z, s.r + 0.6, 'rgba(255,196,64,.8)', s.name.toUpperCase());
}

// Baked level from Blender (assets/map.glb + lightmap.png). Static surfaces use albedo × baked GI.
export async function loadBaked(scene, base = 'assets/') {
  try {
    const L = new GLTFLoader();
    const [lv, bk, lmTex, lighting] = await Promise.all([
      L.loadAsync(base + 'map.glb'), Promise.resolve(null),
      new THREE.TextureLoader().loadAsync(base + 'lightmap.png'), fetch(base + 'lighting.json').then(r => r.json()),
    ]);
    lmTex.flipY = false; lmTex.channel = 1; lmTex.colorSpace = THREE.SRGBColorSpace;
    const env = scene.environment;
    lv.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const conv = mats.map(m => {
        const glossy = /steel|darkmetal|glass|coil|plate|floor|wet|oil/.test(m.name);
        const emissive = m.emissive && m.emissive.getHex() !== 0;
        const TINT = { clerestory_glass: 0x4a5a78, booth_glass: 0xa07848, lamp: 0xfff2d8 };
        if (emissive) return new THREE.MeshBasicMaterial({ name: m.name, map: m.emissiveMap || m.map, color: TINT[m.name] !== undefined ? new THREE.Color(TINT[m.name]) : m.emissiveMap || m.map ? new THREE.Color(0xffffff) : m.emissive.clone() });
        return new THREE.MeshBasicMaterial({ name: m.name, map: m.map, color: m.color, lightMap: lmTex, lightMapIntensity: lighting.lm_scale * (lighting.lm_gain || 1),
          envMap: glossy ? env : null, reflectivity: /glass/.test(m.name) ? 0.35 : /coil/.test(m.name) ? 0.2 : /floor|plate/.test(m.name) ? 0.1 : 0.08, combine: THREE.AddOperation });
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    scene.add(lv.scene);
    const group = new THREE.Group(); addSiteMarkers(group); scene.add(group);
    return lighting;
  } catch (e) { console.warn('baked map unavailable, using procedural', e); return null; }
}

// molten-metal glow (dynamic point lights for soldiers and guns; the level itself has it baked in)
export const GLOWS = [[0, 1.0, -3.3, 5], [0, 1.0, 3.3, 5], [0, 3.2, -11.5, 3]];
