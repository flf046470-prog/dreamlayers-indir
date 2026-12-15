// Models: loads Blender-made assets (assets/tailwind.glb) and falls back to procedural meshes.
import * as THREE from './three.module.js';
import { GLTFLoader } from './GLTFLoader.js';
import * as SkeletonUtils from './SkeletonUtils.js';

let GLB = null; // { gun_pistol, gun_smg, gun_rifle, gun_shotgun, soldier, hostage } as Object3D templates

export async function loadAssets(url = 'assets/tailwind.glb', onProgress) {
  try {
    const gltf = await new GLTFLoader().loadAsync(url, e => onProgress && e.total && onProgress(e.loaded / e.total));
    GLB = {};
    gltf.scene.traverse(o => { if (/^muzzle/.test(o.name)) o.name = 'muzzle'; else if (/^spin_/.test(o.name)) o.name = 'spin'; else if (/^lid_/.test(o.name)) o.name = 'lid'; });
    gltf.scene.traverse(o => { if (o.isBone) o.name = o.name.replace(/_\d+$/, ''); });   // two rigs share bone names; the loader suffixes duplicates
    gltf.scene.traverse(o => { if (o.parent === gltf.scene) GLB[o.name] = o; });
    gltf.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = true; if (o.material) o.material.envMapIntensity = 0.5; } });
    return true;
  } catch (e) { console.warn('assets not loaded, using procedural models', e); GLB = null; return false; }
}

const BLOB_MAT = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
})();
const M = (color, rough = 0.6, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const matGun = M(0x23262b, 0.45, 0.7), matGrip = M(0x3a3530, 0.85, 0.05), matAcc = M(0x6b5b45, 0.7, 0.1);
function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }
function cyl(r, l, mat, x, y, z) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m; }

// All guns: grip at origin, barrel along -Z, muzzle marked by child "muzzle".
function proceduralGun(kind) {
  const g = new THREE.Group();
  const L = { pistol: 0.2, smg: 0.38, rifle: 0.62, sniper: 0.95, shotgun: 0.7 }[kind] || 0.62;
  g.add(box(0.035, 0.11, 0.05, matGrip, 0, -0.04, 0.01));
  if (kind === 'pistol') { g.add(box(0.032, 0.035, L, matGun, 0, 0.03, -L / 2 + 0.04)); }
  else {
    g.add(box(0.05, 0.07, L * 0.55, matGun, 0, 0.03, -L * 0.2));
    g.add(cyl(0.012, L * 0.5, matGun, 0, 0.04, -L * 0.6));
    g.add(box(0.03, 0.13, 0.04, matGun, 0, -0.05, -0.1)); // magazine
    g.add(box(0.04, 0.06, 0.22, kind === 'sniper' ? matAcc : matGrip, 0, 0.01, 0.17)); // stock
    g.add(box(0.045, 0.045, L * 0.25, matAcc, 0, 0.03, -L * 0.42)); // handguard
    if (kind === 'sniper') g.add(cyl(0.02, 0.28, matGun, 0, 0.1, -0.15));
    else g.add(box(0.025, 0.03, 0.05, matGun, 0, 0.08, -0.05)); // red-dot
  }
  const mz = new THREE.Object3D(); mz.name = 'muzzle'; mz.position.set(0, 0.035, -L * 0.85 - 0.02); g.add(mz);
  return g;
}

const GUN_FALLBACK = { sdpistol: 'pistol', stunner: 'pistol', tranq: 'rifle', riot: 'shotgun', suppressed: 'smg', heavy: 'pistol', revolver: 'pistol', machinepistol: 'pistol', pdw: 'smg', carbine_ak: 'rifle', bullpup: 'rifle', battle: 'rifle', lever: 'rifle', dmr: 'sniper', antimat: 'sniper', autoshotgun: 'shotgun', double: 'shotgun', lmg: 'rifle', sawnoff: 'shotgun', vector: 'smg', burst: 'rifle', boltwood: 'sniper', flamer: 'rifle', crossbow: 'rifle', railgun: 'sniper', rocket: 'sniper' };
export function makeGun(kind) {
  const src = GLB && (GLB['gun_' + kind] || GLB['gun_' + (GUN_FALLBACK[kind] || kind)]);
  if (!src) kind = GUN_FALLBACK[kind] || kind;
  const g = src ? src.clone(true) : proceduralGun(kind);
  if (!g.getObjectByName('muzzle')) { const mz = new THREE.Object3D(); mz.name = 'muzzle'; mz.position.set(0, 0.035, -0.5); g.add(mz); }
  return g;
}

// Soldier rig: parts named hips/torso/head/armL/armR/legL/legR/gunMount. Height ~1.8m, faces -Z.
export function makeSoldier(teamColor, vip = false) {
  let s;
  const tpl = GLB && (vip && GLB.vip ? GLB.vip : GLB.soldier);
  if (tpl) {
    s = SkeletonUtils.clone(tpl); s.position.set(0, 0, 0);
    s.userData.rigged = true;
    // gun mount: attach to the torso bone at the bind-pose grip point (Blender (0.11, 0.33, 1.2) → three (0.11, 1.2, -0.33))
    const old = s.getObjectByName('gunMount'); if (old) old.name = 'gunMountOld';
    const torso = s.getObjectByName('torso');
    if (torso) {
      s.updateMatrixWorld(true);
      const gm = new THREE.Object3D(); gm.name = 'gunMount';
      const inv = torso.matrixWorld.clone().invert();
      gm.position.copy(new THREE.Vector3(0.11, 1.2, -0.33).applyMatrix4(inv));
      const tq = new THREE.Quaternion(); torso.getWorldQuaternion(tq); gm.quaternion.copy(tq.invert());
      torso.add(gm);
    }
    s.traverse(o => {
      o.name = o.name.replace(/_\d+$/, '');
      if (o.isBone) o.userData.rest = o.quaternion.clone();
      if (o.isSkinnedMesh) o.frustumCulled = false;
      if (o.isMesh && o.material && /team/i.test(o.material.name)) { o.material = o.material.clone(); o.material.color.set(teamColor); }
      if (o.isMesh && o.material && /^skin/i.test(o.material.name) && !o.material.userData.sun) { o.material.color.multiplyScalar(0.62); o.material.userData.sun = true; }   // full sun washes out skin tones
    });
  } else {
    s = new THREE.Group();
    const cloth = M(teamColor, 0.85, 0), dark = M(0x2b2b2b, 0.8, 0.1), skin = M(0xc9a184, 0.7, 0), gear = M(0x4a4a3c, 0.8, 0.1);
    const hips = new THREE.Group(); hips.name = 'hips'; hips.position.y = 0.92; s.add(hips);
    const torso = new THREE.Group(); torso.name = 'torso'; hips.add(torso);
    torso.add(box(0.42, 0.55, 0.24, cloth, 0, 0.3, 0)); torso.add(box(0.44, 0.38, 0.28, gear, 0, 0.33, 0));
    const head = new THREE.Group(); head.name = 'head'; head.position.y = 0.7; torso.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), skin));
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), gear); helm.position.y = 0.02; head.add(helm);
    head.add(box(0.2, 0.05, 0.05, dark, 0, 0.02, -0.1));
    for (const side of [-1, 1]) {
      const leg = new THREE.Group(); leg.name = side < 0 ? 'legL' : 'legR'; leg.position.set(side * 0.11, 0, 0); hips.add(leg);
      leg.add(box(0.15, 0.48, 0.17, cloth, 0, -0.24, 0)); leg.add(box(0.13, 0.44, 0.15, dark, 0, -0.66, 0)); leg.add(box(0.14, 0.08, 0.26, dark, 0, -0.88, -0.04));
      const arm = new THREE.Group(); arm.name = side < 0 ? 'armL' : 'armR'; arm.position.set(side * 0.27, 0.52, 0); torso.add(arm);
      arm.add(box(0.11, 0.3, 0.12, cloth, 0, -0.14, 0)); arm.add(box(0.1, 0.28, 0.1, cloth, 0, -0.4, 0)); arm.add(box(0.08, 0.08, 0.1, skin, 0, -0.57, 0));
    }
    const gm = new THREE.Object3D(); gm.name = 'gunMount'; gm.position.set(0.12, 0.3, -0.32); torso.add(gm);
  }
  s.traverse(o => { if (o.isMesh) o.castShadow = false; });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), BLOB_MAT); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.025; blob.renderOrder = 1; s.add(blob);
  return s;
}

export function getAsset(name) { return GLB ? GLB[name] || null : null; }

// Aircraft tug (Blender: tug_tractor, tug_dolly, tug_bar) with a procedural fallback. Origins on the ground at the centre,
// facing -Z; wheels are children named wheel_* (axle along X); the amber beacon is an empty named "beacon".
export function makeTug() {
  if (GLB && GLB.tug_tractor && GLB.tug_dolly) {
    const t = GLB.tug_tractor.clone(true), d = GLB.tug_dolly.clone(true);
    const bar = GLB.tug_bar ? GLB.tug_bar.clone(true) : towBar();
    for (const o of [t, d, bar]) o.traverse(m => { if (m.isMesh) m.castShadow = false; });
    return { tractor: t, dolly: d, bar };
  }
  const yel = M(0xd9a21b, 0.5, 0.3), blk = M(0x1a1a1a, 0.85, 0.05), gry = M(0x6a6e72, 0.5, 0.6), glass = M(0x223038, 0.15, 0.6), alu = M(0xb9bdc2, 0.35, 0.9);
  const wheel = (x, z, r, w) => { const g = new THREE.Group(); g.name = 'wheel_' + x.toFixed(1) + z.toFixed(1); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 16), blk); m.rotation.z = Math.PI / 2; g.add(m);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, w + 0.01, 10), gry); hub.rotation.z = Math.PI / 2; g.add(hub); g.position.set(x, r, z); return g; };
  const t = new THREE.Group();
  t.add(box(1.6, 0.55, 2.7, yel, 0, 0.62, 0));                  // chassis
  t.add(box(1.5, 0.5, 1.1, yel, 0, 1.12, -0.7));                // engine hood
  t.add(box(1.3, 0.8, 0.9, glass, 0, 1.3, 0.55)); t.add(box(1.4, 0.06, 1.0, yel, 0, 1.73, 0.55));   // cab + roof
  t.add(box(1.7, 0.22, 0.18, blk, 0, 0.45, -1.42));             // bumper
  for (const [x, z] of [[-0.72, -0.85], [0.72, -0.85], [-0.72, 0.85], [0.72, 0.85]]) t.add(wheel(x, z, 0.34, 0.28));
  const bc = new THREE.Object3D(); bc.name = 'beacon'; bc.position.set(0, 1.84, 0.55); t.add(bc);
  t.add(box(0.12, 0.1, 0.12, M(0xffa020, 0.3, 0.1), 0, 1.81, 0.55));
  const d = new THREE.Group();
  d.add(box(1.9, 0.16, 3.1, gry, 0, 0.52, 0));
  d.add(box(1.85, 1.5, 2.95, alu, 0, 1.35, 0));                 // ULD container
  d.add(box(1.86, 0.08, 2.96, M(0x8a8f95, 0.4, 0.8), 0, 2.1, 0));
  for (const [x, z] of [[-0.8, -1.1], [0.8, -1.1], [-0.8, 1.1], [0.8, 1.1]]) d.add(wheel(x, z, 0.22, 0.16));
  return { tractor: t, dolly: d, bar: towBar() };
}
function towBar() {   // unit length along +Z from the origin (scaled to the hitch gap at runtime)
  const g = new THREE.Group(); const m = box(0.07, 0.07, 1, M(0x2b2d30, 0.6, 0.6), 0, 0, 0.5); g.add(m); return g;
}

// Intel case (Blender: intel_case) with a procedural fallback. Lies flat, origin at the bottom, handle toward +Z, beacon on the lid.
export function makeCase() {
  if (GLB && GLB.intel_case) return GLB.intel_case.clone(true);
  const g = new THREE.Group(), alu = M(0xb8bbc0, 0.3, 1.0), blk = M(0x151515, 0.6, 0.0);
  g.add(box(0.46, 0.122, 0.34, alu, 0, 0.065, 0));
  g.add(box(0.15, 0.024, 0.024, blk, 0, 0.082, 0.21));
  g.add(box(0.07, 0.028, 0.05, blk, 0.13, 0.14, -0.075));
  return g;
}

// Hostage (civilian, wrists tied behind the back). Same rig/bone names as the soldier.
export function makeHostage() {
  let s;
  if (GLB && GLB.hostage) {
    s = SkeletonUtils.clone(GLB.hostage); s.position.set(0, 0, 0);
    s.userData.rigged = true;
    s.traverse(o => { o.name = o.name.replace(/_\d+$/, ''); if (o.isBone) o.userData.rest = o.quaternion.clone(); if (o.isSkinnedMesh) o.frustumCulled = false; });  // loader suffixes duplicate bone names
  } else {
    s = makeSoldier(0xd8dde4);
  }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), BLOB_MAT); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.025; blob.renderOrder = 1; s.add(blob);
  return s;
}

// Grenades (Blender: nade_he / nade_flash / nade_smoke), with a procedural fallback.
export function makeNade(type) {
  const src = GLB && GLB['nade_' + type];
  if (src) { const g = src.clone(true); g.traverse(o => { if (o.isMesh) o.castShadow = false; }); return g; }
  const g = new THREE.Group();
  const col = { he: 0x3a4422, flash: 0x2a2c30, smoke: 0x4a5040 }[type] || 0x444444;
  const body = type === 'he' ? new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), M(col, 0.6, 0.2)) : new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.11, 12), M(col, 0.6, 0.3));
  if (type === 'he') body.scale.y = 1.18;
  g.add(body); const fz = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 8), matGun); fz.position.y = 0.06; g.add(fz);
  return g;
}

// ---------- NIGHTSAFE props (Blender names: loot_bag, thermal_lance, sec_camera, pir_dome, item_keycard, item_note, item_blueprint) ----------
const fromGlb = (n) => GLB && GLB[n] ? GLB[n].clone(true) : null;
// loot duffel: origin on the floor, long axis along X
export function makeBag(dye = false) {
  const g = fromGlb('loot_bag'); if (g) return g;
  const b = new THREE.Group(), cloth = M(0x15171b, 0.92, 0), strap = M(0x8a6a2a, 0.7, 0.2);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.62, 12), cloth); body.rotation.z = Math.PI / 2; body.scale.set(1, 1, 0.85); body.position.y = 0.17; b.add(body);
  b.add(box(0.04, 0.02, 0.4, strap, -0.15, 0.34, 0)); b.add(box(0.04, 0.02, 0.4, strap, 0.15, 0.34, 0));
  b.add(box(0.5, 0.012, 0.02, M(0xb8b8b8, 0.3, 0.9), 0, 0.33, 0.11));
  if (dye) b.add(box(0.12, 0.02, 0.08, M(0xc0202a, 0.6, 0.1), 0.2, 0.345, -0.05));
  return b;
}
// thermal lance rig on a tripod (in-game prop): origin on the floor, nozzle toward -Z
export function makeLance() {
  const g = fromGlb('thermal_lance'); if (g) return g;
  const r = new THREE.Group(), steel = M(0x5a5f66, 0.4, 0.9), red = M(0x9a1e18, 0.5, 0.3), brass = M(0xb08a3a, 0.35, 0.9);
  for (let i = 0; i < 3; i++) { const a = i * 2.094, l = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.15, 6), steel); l.position.set(Math.sin(a) * 0.22, 0.55, Math.cos(a) * 0.22); l.rotation.set(Math.cos(a) * 0.38, 0, -Math.sin(a) * 0.38); r.add(l); }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.62, 14), red); tank.position.set(0.32, 0.31, 0.25); r.add(tank);
  r.add(cyl(0.025, 0.7, brass, 0, 1.05, -0.25)); r.add(box(0.16, 0.14, 0.2, steel, 0, 1.08, 0.12));
  const tip = new THREE.Object3D(); tip.name = 'tip'; tip.position.set(0, 1.05, -0.62); r.add(tip);
  return r;
}
// wall-mounted CCTV camera: origin at the mount, lens looking along -Z
export function makeSecCam() {
  const g = fromGlb('sec_camera'); if (g) return g;
  const c = new THREE.Group(), white = M(0xd8dade, 0.45, 0.1), dark = M(0x16181c, 0.3, 0.5);
  c.add(box(0.05, 0.2, 0.05, white, 0, -0.08, 0));
  const head = new THREE.Group(); head.name = 'head'; head.position.y = -0.18; c.add(head);
  head.add(box(0.13, 0.12, 0.3, white, 0, 0, -0.1)); head.add(box(0.17, 0.02, 0.34, white, 0, 0.07, -0.12));
  head.add(cyl(0.045, 0.02, dark, 0, 0, -0.26));
  return c;
}
export function makePir() {
  const g = fromGlb('pir_dome'); if (g) return g;
  const d = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M(0xe8e8e4, 0.3, 0)); d.add(dome);
  d.add(box(0.2, 0.02, 0.2, M(0xd0d0cc, 0.5, 0), 0, 0.01, 0));
  return d;
}
// small pickups lying on a surface: keycard / code note / blueprint
export function makeItem(kind) {
  const g = fromGlb('item_' + kind); if (g) return g;
  if (kind === 'keycard') { const k = new THREE.Group(); k.add(box(0.086, 0.004, 0.054, M(0xe6e9ee, 0.4, 0), 0, 0.002, 0)); k.add(box(0.086, 0.0045, 0.016, M(0x1f3a7a, 0.4, 0), 0, 0.002, -0.012)); return k; }
  if (kind === 'note') return box(0.076, 0.003, 0.076, M(0xf2d64a, 0.9, 0), 0, 0.0015, 0);
  return box(0.42, 0.003, 0.3, M(0x2f5a9a, 0.85, 0), 0, 0.0015, 0);   // blueprint sheet
}
