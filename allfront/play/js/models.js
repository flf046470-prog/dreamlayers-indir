// Models: loads Blender-made assets (assets/saltwell.glb) and falls back to procedural meshes.
import * as THREE from './three.module.js';
import { GLTFLoader } from './GLTFLoader.js';
import * as SkeletonUtils from './SkeletonUtils.js';

let GLB = null; // { gun_pistol, gun_smg, gun_rifle, gun_shotgun, soldier, hostage } as Object3D templates

export async function loadAssets(url = 'assets/saltwell.glb', onProgress) {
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

// extra templates (gear.glb: new grenades, sensor, medkit, goggles) merged into the same lookup
export async function loadExtra(url) {
  try {
    const g = await new GLTFLoader().loadAsync(url); if (!GLB) GLB = {};
    g.scene.traverse(o => { if (o.isMesh && o.material) { o.material.envMapIntensity = 0.5; o.castShadow = false; } });
    for (const o of g.scene.children.slice()) GLB[o.name] = o;
    return true;
  } catch (e) { console.warn('gear not loaded', e); return false; }
}
// ALLFRONT operator (soldier v3): same rig as the series soldier; replaces the template from the arsenal file
// first-person gloved arms (Blender build_fp_arms.py): fp_R origin = grip centre, fp_L origin = fore-end contact
let ARMS = null;
export async function loadArms(url) {
  try {
    const g = await new GLTFLoader().loadAsync(url);
    g.scene.traverse(o => { if (o.isMesh && o.material) { o.material.envMapIntensity = 0.5; o.castShadow = false; } });
    ARMS = { R: g.scene.getObjectByName('fp_R'), L: g.scene.getObjectByName('fp_L') };
    return true;
  } catch (e) { console.warn('fp arms not loaded', e); return false; }
}
// gun: a makeGun() clone; cls: weapon class. Adds 'fpR' / 'fpL' children placed from the gun's own bounds and muzzle.
// pistol-grip centre in gun space: the lowest geometry near the origin (|z| < 0.16) is the grip's foot; the hand sits ~5.5 cm above it
const gripCache = {};
const _v = new THREE.Vector3(), _mi = new THREE.Matrix4(), _mm = new THREE.Matrix4();
function gripPoint(gun) {
  const key = gun.name || gun.children[0]?.name || '';
  if (gripCache[key]) return gripCache[key];
  gun.updateMatrixWorld(true); _mi.copy(gun.matrixWorld).invert();
  const pts = [];
  gun.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    _mm.multiplyMatrices(_mi, o.matrixWorld); const P = o.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 4000));
    for (let i = 0; i < P.count; i += step) { _v.fromBufferAttribute(P, i).applyMatrix4(_mm); if (_v.z > -0.025 && _v.z < 0.18 && Math.abs(_v.x) < 0.04) pts.push(_v.y, _v.z); }
  });
  let out = new THREE.Vector3(0, 0, 0);
  if (pts.length > 20) {
    let minY = Infinity; for (let i = 0; i < pts.length; i += 2) minY = Math.min(minY, pts[i]);
    let zs = 0, n = 0; for (let i = 0; i < pts.length; i += 2) if (pts[i] < minY + 0.03) { zs += pts[i + 1]; n++; }
    if (minY < -0.04) out = new THREE.Vector3(0, Math.min(0, minY + 0.055), n ? zs / n : 0);
  }
  return (gripCache[key] = out);
}
export function attachArms(gun, cls) {
  if (!ARMS || !ARMS.R) return;
  const R = ARMS.R.clone(); R.name = 'fpR'; R.position.copy(gripPoint(gun)); gun.add(R);
  if (cls === 'melee' || !ARMS.L) return;
  const L = ARMS.L.clone(); L.name = 'fpL';
  const mz = gun.getObjectByName('muzzle'), mp = mz ? mz.position : new THREE.Vector3(0, 0.035, -0.5);
  if (cls === 'pistol') { L.position.set(-0.012, -0.075, 0.012); L.rotation.set(0.35, 0, 0.5); }
  else { const reach = Math.min(0.46, Math.max(0.2, -mp.z * 0.5)); L.position.set(0, mp.y - 0.05, -reach); }
  gun.add(L);
}
export async function loadSoldier(url) {
  try {
    const g = await new GLTFLoader().loadAsync(url);
    g.scene.traverse(o => { if (o.isBone) o.name = o.name.replace(/_\d+$/, ''); if (o.isMesh && o.material) o.material.envMapIntensity = 0.6; });
    const tpl = g.scene.getObjectByName('soldier');
    if (tpl && GLB) { tpl.parent && tpl.parent.remove(tpl); GLB.soldier = tpl; }
    return !!tpl;
  } catch (e) { console.warn('soldier v3 not loaded', e); return false; }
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

const GUN_FALLBACK = { heavy: 'pistol', revolver: 'pistol', pdw: 'smg', carbine_ak: 'rifle', bullpup: 'rifle', dmr: 'sniper', autoshotgun: 'shotgun', lmg: 'rifle' };
export function getAsset(name) { return GLB ? GLB[name] || null : null; }

// HD first-person guns: assets/hd/gun_<kind>.glb (1024px albedo/normal), loaded only for the gun in the player's hands
const HD = {};
export function loadHDGun(kind) {
  if (!(kind in HD)) HD[kind] = new GLTFLoader().loadAsync('assets/hd/gun_' + kind + '.glb').then(g => {
    g.scene.traverse(o => { if (/^muzzle/.test(o.name)) o.name = 'muzzle'; else if (/^spin_/.test(o.name)) o.name = 'spin'; if (o.isMesh && o.material) o.material.envMapIntensity = 0.5; });
    return g.scene.getObjectByName('gun_' + kind) || null;
  }).catch(() => null);
  return HD[kind];
}
export function makeGun(kind, hdTpl = null) {
  const src = hdTpl || (GLB && (GLB['gun_' + kind] || GLB['gun_' + (GUN_FALLBACK[kind] || kind)]));
  if (!src) kind = GUN_FALLBACK[kind] || kind;
  const g = src ? src.clone(true) : proceduralGun(kind); if (hdTpl) g.userData.hd = true;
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
      else if (o.isMesh && o.material && /op_vest/.test(o.material.name)) { o.material = o.material.clone(); o.material.color.set(0xffffff).lerp(new THREE.Color(teamColor), 0.3); }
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

export function makeCharge() {
  if (GLB && GLB.charge) return GLB.charge.clone(true);
  const g = new THREE.Group();
  g.add(box(0.32, 0.12, 0.22, M(0x3b3f2c, 0.8, 0.1), 0, 0.06, 0));
  for (let i = 0; i < 4; i++) g.add(cyl(0.035, 0.3, M(0xb07a3a, 0.7, 0.1), -0.11 + i * 0.073, 0.15, 0));
  g.add(box(0.12, 0.06, 0.08, M(0x111111, 0.4, 0.3), 0.06, 0.16, 0.06));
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
  if (type === 'molotov') {   // glass bottle + burning rag
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x6a8a3a, roughness: 0.08, metalness: 0, transmission: 0.6, transparent: true, opacity: 0.75, thickness: 0.01 });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.13, 14), glass); g.add(b);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 0.04, 12), glass); sh.position.y = 0.085; g.add(sh);
    const nk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10), glass); nk.position.y = 0.13; g.add(nk);
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.031, 0.08, 12), M(0x9a5a12, 0.3, 0)); liq.position.y = -0.02; g.add(liq);
    const rag = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 6), M(0xd8c8a0, 0.95, 0)); rag.position.y = 0.17; rag.rotation.z = 0.3; g.add(rag);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa030, toneMapped: false })); fl.position.y = 0.205; fl.scale.y = 1.8; g.add(fl);
    return g;
  }
  if (type === 'decoy') {   // stubby can with speaker grille + blinking LED
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.1, 12), M(0x2c3440, 0.5, 0.4)); g.add(b);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0275, 0.0275, 0.02, 12), M(0xff6b1a, 0.5, 0.1)); band.position.y = 0.02; g.add(band);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 4), new THREE.MeshBasicMaterial({ color: 0x4fc3ff, toneMapped: false })); led.position.set(0, 0.035, 0.026); g.add(led);
    const fz = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 8), matGun); fz.position.y = 0.062; g.add(fz);
    return g;
  }
  const col = { he: 0x3a4422, flash: 0x2a2c30, smoke: 0x4a5040 }[type] || 0x444444;
  const body = type === 'he' ? new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), M(col, 0.6, 0.2)) : new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.11, 12), M(col, 0.6, 0.3));
  if (type === 'he') body.scale.y = 1.18;
  g.add(body); const fz = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 8), matGun); fz.position.y = 0.06; g.add(fz);
  return g;
}
