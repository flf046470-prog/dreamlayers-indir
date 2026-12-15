// Models: loads Blender-made assets (assets/sandglass.glb) and falls back to procedural meshes.
import * as THREE from './three.module.js';
import { GLTFLoader } from './GLTFLoader.js';
import * as SkeletonUtils from './SkeletonUtils.js';

let GLB = null; // { gun_pistol, gun_smg, gun_rifle, gun_shotgun, soldier, hostage } as Object3D templates

export async function loadAssets(url = 'assets/sandglass.glb', onProgress) {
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

const GUN_FALLBACK = { heavy: 'pistol', revolver: 'pistol', machinepistol: 'pistol', pdw: 'smg', carbine_ak: 'rifle', bullpup: 'rifle', battle: 'rifle', lever: 'rifle', dmr: 'sniper', antimat: 'sniper', autoshotgun: 'shotgun', double: 'shotgun', lmg: 'rifle', sawnoff: 'shotgun', vector: 'smg', burst: 'rifle', boltwood: 'sniper' };
export function getAsset(name) { return GLB ? GLB[name] || null : null; }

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

export function makeCharge() {
  if (GLB && GLB.charge) return GLB.charge.clone(true);
  const g = new THREE.Group();
  g.add(box(0.32, 0.12, 0.22, M(0x3b3f2c, 0.8, 0.1), 0, 0.06, 0));
  for (let i = 0; i < 4; i++) g.add(cyl(0.035, 0.3, M(0xb07a3a, 0.7, 0.1), -0.11 + i * 0.073, 0.15, 0));
  g.add(box(0.12, 0.06, 0.08, M(0x111111, 0.4, 0.3), 0.06, 0.16, 0.06));
  return g;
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
