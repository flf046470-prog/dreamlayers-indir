// ALLFRONT attachments: optional per-weapon customisation (optic, muzzle device, under-barrel), stored on device.
// Meshes are built here and fitted to each gun from its own geometry (barrel along -Z, grip at the origin, child "muzzle").
import * as THREE from './three.module.js';

const KEY = 'allfront_att';
export const OPTS = {
  optic: ['iron', 'reddot', 'holo', 'x4', 'x8'],
  muzzle: ['none', 'suppressor', 'comp'],
  under: ['none', 'laser', 'light', 'grip'],
};
// gameplay effects (multipliers); zoom = desktop aim-down-sights magnification
export const INFO = {
  iron: { zoom: 1.2 }, reddot: { zoom: 1.35, ads: 0.75 }, holo: { zoom: 1.5, ads: 0.7 }, x4: { zoom: 4, ads: 0.5, scope: true }, x8: { zoom: 8, ads: 0.4, scope: true },
  suppressor: { dmg: 0.94, quiet: true, recoil: 0.92 }, comp: { recoil: 0.75 },
  laser: { hip: 0.65 }, light: {}, grip: { spread: 0.85, recoil: 0.88 }, none: {},
};
// which slots a weapon can take
export function slotsFor(w) {
  if (!w || w.melee) return {};
  if (w.beam || w.flame || w.proj || w.rail) return { under: ['none', 'laser', 'light'] };
  if (w.cls === 'pistol') return { optic: ['iron', 'reddot'], muzzle: ['none', 'suppressor', 'comp'], under: ['none', 'laser', 'light'] };
  if (w.cls === 'sniper' || w.cls === 'dmr') return { optic: ['x4', 'x8'], muzzle: ['none', 'suppressor', 'comp'], under: ['none', 'laser', 'grip'] };
  if (w.cls === 'shotgun') return { optic: ['iron', 'reddot', 'holo'], muzzle: ['none', 'comp'], under: ['none', 'laser', 'light', 'grip'] };
  return OPTS;
}
// weapon mastery level needed for each option (kills with that weapon: see missions.js MASTERY)
export const UNLOCK = { iron: 0, none: 0, reddot: 1, laser: 1, comp: 1, holo: 2, grip: 2, light: 2, suppressor: 3, x4: 3, x8: 4 };
export function needLvl(w, v) { return builtinScope(w) && (v === 'x4' || v === 'x8') ? 0 : UNLOCK[v] || 0; }
const builtinScope = (w) => w && (w.cls === 'sniper' || w.cls === 'dmr');
export function defaults(w) {
  const s = slotsFor(w);
  return { optic: s.optic ? (builtinScope(w) ? (w.cls === 'dmr' ? 'x4' : 'x8') : 'iron') : null, muzzle: s.muzzle ? 'none' : null, under: s.under ? 'none' : null };
}
let store = {};
try { store = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { store = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private mode */ } };
let W = {};
export function init(weapons) { W = weapons; }
export function get(key) {
  const w = W[key], d = defaults(w), s = store[key] || {}, sl = slotsFor(w), out = {};
  for (const k of ['optic', 'muzzle', 'under']) out[k] = sl[k] && sl[k].includes(s[k]) ? s[k] : d[k];
  return out;
}
export function set(key, slot, val) { const w = W[key]; if (!slotsFor(w)[slot] || !slotsFor(w)[slot].includes(val)) return false; (store[key] ||= {})[slot] = val; save(); return true; }
// bots: mostly stock, some kit up
export function botPick(key, r = Math.random) {
  const w = W[key], sl = slotsFor(w), a = defaults(w);
  if (sl.optic && !builtinScope(w) && r() < 0.5) a.optic = r() < 0.6 ? 'reddot' : 'holo';
  if (sl.muzzle && r() < 0.25) a.muzzle = r() < 0.5 && sl.muzzle.includes('suppressor') ? 'suppressor' : 'comp';
  if (sl.under && r() < 0.35) a.under = pickOf(sl.under.filter(x => x !== 'none'), r);
  return a;
}
const pickOf = (a, r) => a[Math.floor(r() * a.length)];
// combined multipliers for a gun state ({att})
export function stats(att) {
  const o = { dmg: 1, recoil: 1, spread: 1, hip: 1, quiet: false, zoom: 1.2, ads: 1, scope: false };
  if (!att) return o;
  for (const k of ['optic', 'muzzle', 'under']) {
    const i = INFO[att[k]]; if (!i) continue;
    if (i.dmg) o.dmg *= i.dmg; if (i.recoil) o.recoil *= i.recoil; if (i.spread) o.spread *= i.spread; if (i.hip) o.hip *= i.hip;
    if (i.quiet) o.quiet = true; if (i.zoom) o.zoom = i.zoom; if (i.ads) o.ads = i.ads; if (i.scope) o.scope = true;
  }
  return o;
}

// ------------------------------------------------------------------ meshes
const M = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const MAT = {
  body: M(0x1d1f21, 0.55, 0.45), metal: M(0x2a2c2f, 0.35, 0.8), rubber: M(0x141516, 0.9, 0),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x9fc4c8, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false }),
  lens: new THREE.MeshStandardMaterial({ color: 0x10202a, roughness: 0.08, metalness: 0.9, emissive: 0x06121c }),
  dot: new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }),
  holo: new THREE.MeshBasicMaterial({ color: 0xff3a22, toneMapped: false, transparent: true, opacity: 0.95 }),
  laserLens: new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }),
  lightLens: new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false }),
};
const cyl = (r1, r2, h, s = 16) => new THREE.CylinderGeometry(r1, r2, h, s).rotateX(Math.PI / 2);   // along Z
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = false; return o; };

// sample the gun's own vertices (gun-local) to find the top of the receiver / underside of the barrel at a given z
const profCache = new Map();
function profile(gun) {
  const key = gun.name + ':' + (gun.userData.hd ? 'hd' : 'lo');
  if (profCache.has(key)) return profCache.get(key);
  gun.updateMatrixWorld(true);
  const pts = []; const inv = new THREE.Matrix4().copy(gun.matrixWorld).invert(); const v = new THREE.Vector3();
  gun.traverse(o => {
    if (!o.isMesh || /^att_|^fp/.test(o.name) || (o.parent && /^att_|^fp/.test(o.parent.name))) return;
    const p = o.geometry.attributes.position; if (!p) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), step = Math.max(1, Math.floor(p.count / 3000));
    for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(m); if (Math.abs(v.x) < 0.03) pts.push(v.x, v.y, v.z); }
  });
  const r = new Float32Array(pts); profCache.set(key, r); return r;
}
function topAt(pr, z0, z1) { let y = -1; for (let i = 0; i < pr.length; i += 3) if (pr[i + 2] > z0 && pr[i + 2] < z1 && pr[i + 1] > y) y = pr[i + 1]; return y; }
function botAt(pr, z0, z1, above = -1) { let y = 9; for (let i = 0; i < pr.length; i += 3) if (pr[i + 2] > z0 && pr[i + 2] < z1 && pr[i + 1] < y && pr[i + 1] > above) y = pr[i + 1]; return y; }

function makeOptic(kind) {
  const g = new THREE.Group();
  if (kind === 'reddot') {
    g.add(mesh(box(0.026, 0.006, 0.05), MAT.body, 0, 0.003, 0));                         // base
    g.add(mesh(cyl(0.015, 0.015, 0.038, 18), MAT.body, 0, 0.024, 0));                    // tube
    g.add(mesh(cyl(0.012, 0.012, 0.002, 18), MAT.glass, 0, 0.024, -0.017));
    const d = mesh(new THREE.SphereGeometry(0.0011, 6, 4), MAT.dot, 0, 0.024, -0.016); d.name = 'att_reticle'; g.add(d);
    g.add(mesh(box(0.006, 0.008, 0.012), MAT.metal, 0.016, 0.022, 0.004));                // knob
    g.userData.eye = 0.024;
  } else if (kind === 'holo') {
    g.add(mesh(box(0.034, 0.008, 0.07), MAT.body, 0, 0.004, 0));
    g.add(mesh(box(0.004, 0.032, 0.05), MAT.body, -0.017, 0.022, -0.008)); g.add(mesh(box(0.004, 0.032, 0.05), MAT.body, 0.017, 0.022, -0.008));
    g.add(mesh(box(0.038, 0.004, 0.05), MAT.body, 0, 0.039, -0.008));
    g.add(mesh(box(0.03, 0.028, 0.002), MAT.glass, 0, 0.023, -0.03));
    const ring = mesh(new THREE.RingGeometry(0.0034, 0.0042, 24), MAT.holo, 0, 0.023, -0.029); ring.rotation.y = Math.PI; ring.name = 'att_reticle'; g.add(ring);
    g.add(mesh(new THREE.SphereGeometry(0.0008, 6, 4), MAT.holo, 0, 0.023, -0.0288));
    g.add(mesh(box(0.03, 0.014, 0.022), MAT.body, 0, 0.012, 0.026));                     // battery housing
    g.userData.eye = 0.023;
  } else {   // x4 / x8 scope: tube, bells, turrets, rings; the rear lens shows the scope picture in VR
    const L = kind === 'x8' ? 0.3 : 0.22, R = kind === 'x8' ? 0.021 : 0.017;
    g.add(mesh(cyl(0.0135, 0.0135, L * 0.6, 20), MAT.body, 0, 0.034, 0));
    g.add(mesh(cyl(R, 0.0135, L * 0.22, 20), MAT.body, 0, 0.034, -L * 0.39));
    g.add(mesh(cyl(0.0135, 0.019, L * 0.18, 20), MAT.body, 0, 0.034, L * 0.38));
    g.add(mesh(cyl(R * 0.92, R * 0.92, 0.002, 20), MAT.lens, 0, 0.034, -L * 0.5));
    const rear = mesh(new THREE.CircleGeometry(0.0172, 28), new THREE.MeshBasicMaterial({ color: 0x0a1418, toneMapped: false }), 0, 0.034, L * 0.475 + 0.002); rear.name = 'att_scopeLens'; g.add(rear);
    g.add(mesh(cyl(0.007, 0.007, 0.016, 12).rotateX(-Math.PI / 2), MAT.metal, 0, 0.054, 0));   // elevation turret
    const wt = mesh(cyl(0.007, 0.007, 0.016, 12), MAT.metal, 0.021, 0.034, 0); wt.rotation.y = Math.PI / 2; g.add(wt);
    for (const z of [-L * 0.18, L * 0.18]) { g.add(mesh(cyl(0.0165, 0.0165, 0.012, 18), MAT.metal, 0, 0.034, z)); g.add(mesh(box(0.024, 0.02, 0.012), MAT.metal, 0, 0.012, z)); }
    g.userData.eye = 0.034; g.userData.len = L;
  }
  return g;
}
function makeMuzzle(kind) {
  const g = new THREE.Group();
  if (kind === 'suppressor') { g.add(mesh(cyl(0.0175, 0.0175, 0.16, 20), M(0x232527, 0.62, 0.55), 0, 0, -0.08)); g.add(mesh(cyl(0.0145, 0.0175, 0.012, 20), MAT.metal, 0, 0, -0.163)); g.userData.len = 0.17; }
  else { g.add(mesh(cyl(0.012, 0.012, 0.05, 14), MAT.metal, 0, 0, -0.025)); for (let i = 0; i < 3; i++) g.add(mesh(box(0.026, 0.004, 0.006), MAT.rubber, 0, 0.008, -0.012 - i * 0.012)); g.userData.len = 0.05; }
  return g;
}
function makeUnder(kind) {
  const g = new THREE.Group();
  if (kind === 'laser') {
    g.add(mesh(box(0.026, 0.022, 0.05), M(0x2b2f25, 0.7, 0.2), 0, -0.011, 0));
    const lens = mesh(cyl(0.0035, 0.0035, 0.002, 10), MAT.laserLens, 0.006, -0.012, -0.026); lens.name = 'att_laserEmit'; g.add(lens);
    g.add(mesh(cyl(0.0045, 0.0045, 0.002, 10), MAT.lens, -0.006, -0.012, -0.026));
  } else if (kind === 'light') {
    g.add(mesh(box(0.016, 0.012, 0.02), MAT.body, 0, -0.006, 0.01));
    g.add(mesh(cyl(0.012, 0.012, 0.06, 16), M(0x1c1d1f, 0.45, 0.6), 0, -0.016, -0.015));
    g.add(mesh(cyl(0.0145, 0.012, 0.016, 16), MAT.metal, 0, -0.016, -0.05));
    const lens = mesh(new THREE.CircleGeometry(0.012, 18), MAT.lightLens, 0, -0.016, -0.0585); lens.rotation.y = Math.PI; lens.name = 'att_lightEmit'; g.add(lens);
  } else if (kind === 'grip') {
    g.add(mesh(box(0.018, 0.006, 0.03), MAT.body, 0, -0.003, 0));
    g.add(mesh(cyl(0.0125, 0.011, 0.07, 14).rotateX(Math.PI / 2), MAT.rubber, 0, -0.04, 0));
  }
  return g;
}
// fit the attachments onto a gun (removes any previous ones). Returns {eyeY, scopeLens, laser, light} handles.
export function apply(gun, w, att) {
  for (const c of gun.children.slice()) if (/^att_/.test(c.name)) gun.remove(c);
  const out = { eyeY: null, scopeLens: null, laser: null, light: null };
  if (!att || !w) return out;
  const pr = profile(gun), mz = gun.getObjectByName('muzzle'), mzp = mz ? (mz.userData.base ||= mz.position.clone()) : new THREE.Vector3(0, 0.035, -0.5);
  if (mz) mz.position.copy(mzp);
  const pistol = w.cls === 'pistol';
  if (att.optic && att.optic !== 'iron' && !builtinScope(w)) {
    const o = makeOptic(att.optic), z = pistol ? -0.02 : Math.max(mzp.z * 0.12, -0.06);
    const y = topAt(pr, z - 0.03, z + 0.03); o.position.set(0, y > -0.5 ? y : mzp.y + 0.03, z); o.name = 'att_optic'; gun.add(o);
    out.eyeY = o.position.y + o.userData.eye;
    out.scopeLens = o.getObjectByName('att_scopeLens');
  } else if (builtinScope(w)) {
    // guns with their own scope: find the tube (the highest band of geometry over the receiver) and put a picture lens on its eyepiece
    const top = topAt(pr, -0.25, 0.2); let rz = -9, sy = 0, n = 0;
    for (let i = 0; i < pr.length; i += 3) if (pr[i + 1] > top - 0.05 && pr[i + 2] > -0.25 && pr[i + 2] < 0.25 && pr[i + 2] > rz) rz = pr[i + 2];
    for (let i = 0; i < pr.length; i += 3) if (pr[i + 1] > top - 0.05 && pr[i + 2] > rz - 0.03) { sy += pr[i + 1]; n++; }
    const cy = n ? (sy / n + top) / 2 - 0.004 : top - 0.02;
    const lens = mesh(new THREE.CircleGeometry(Math.max(0.01, Math.min(0.02, (top - cy) * 0.85)), 24), new THREE.MeshBasicMaterial({ color: 0x0a1418 }));
    lens.name = 'att_scopeLens'; lens.position.set(0, cy, rz + 0.0015); gun.add(lens); out.scopeLens = lens; out.eyeY = cy;
  }
  if (att.muzzle && att.muzzle !== 'none') { const m = makeMuzzle(att.muzzle); m.position.copy(mzp); m.name = 'att_muzzle'; gun.add(m); mz && mz.position.set(mzp.x, mzp.y, mzp.z - m.userData.len); }
  if (att.under && att.under !== 'none') {
    // hang it under the fore-end: the lowest surface close to the barrel axis (so it never floats below a bare barrel)
    const z = pistol ? mzp.z * 0.5 : att.under === 'grip' ? mzp.z * 0.34 : mzp.z * 0.46;
    let y = 9; for (let i = 0; i < pr.length; i += 3) { const pz = pr[i + 2], py = pr[i + 1]; if (pz > z - 0.02 && pz < z + 0.02 && py > mzp.y - (pistol ? 0.05 : 0.075) && py < mzp.y + 0.01 && py < y) y = py; }
    const u = makeUnder(att.under); u.position.set(0, y < 1 ? y : mzp.y - 0.02, z); u.name = 'att_under'; gun.add(u);
    out.laser = u.getObjectByName('att_laserEmit'); out.light = u.getObjectByName('att_lightEmit');
  }
  return out;
}
