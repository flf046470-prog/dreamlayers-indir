// NIGHTSAFE — a VR heist. A crew of four breaks into Varden Deposit (a fictional safe-deposit house on a bluff above a lake
// harbour) after closing: get past guards, cameras, lasers, motion sensors, a pressure floor and locked doors, burn through the
// strongroom's time lock with a thermal lance, fill the bags and reach the boat. Stay unseen for a quiet job; trip the alarm and it
// becomes a firefight to the water. Original game: the place, names, layout and art are original; every gadget is a fictional prop.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import { createUnlock } from './unlock.js';
import * as MAP from './map.js';
import { initAudio, sfx, setListener, audioCtx } from './audio.js';
import { loadAssets, makeGun, makeSoldier, makeHostage, makeNade, getAsset, makeBag, makeLance, makeSecCam, makePir, makeItem } from './models.js';
import * as SK from './skins.js';
import { createArmory } from './armory.js';
const GAME_ID = 'nightsafe';

const Q = new URLSearchParams(location.search);
const MODE = Q.get('mode') || 'play';           // play | trailer | attract | pano | shot | armory
const CAPTURE = Q.has('capture');                // deterministic stepping driven by window.__step
const ARMORY_MODE = MODE === 'armory';
const SPECTATE = MODE !== 'play' && !ARMORY_MODE; // the whole crew are bots, the camera is directed

// ---------- seeded random ----------
let _s = (+Q.get('seed') || 1234) >>> 0;
const rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const dirFrom = (yaw, pitch) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- data ----------
// ko: non-lethal (adds to stun, knocks out at 100); sleep: darts put the target to sleep after a delay; range: hard range limit
export const WEAPONS = {
  sdpistol: { name: 'Wren .22 SD', model: 'sdpistol', cls: 'pistol', side: true, price: 0, dmg: 28, head: 4, rate: 0.16, auto: false, mag: 10, reserve: 40, spread: 0.008, recoil: 0.014, reload: 1.9, pen: 0.4, speed: 1.0, falloff: 0.85, quiet: true },
  stunner: { name: 'Hornet ST', model: 'stunner', cls: 'stun', side: true, price: 400, dmg: 100, ko: true, range: 7.5, rate: 0.8, auto: false, mag: 1, reserve: 3, spread: 0.004, recoil: 0.01, reload: 2.2, pen: 1, speed: 1.0, falloff: 1, quiet: true },
  tranq: { name: 'Dormouse TR', model: 'tranq', cls: 'tranq', price: 1200, dmg: 100, ko: true, sleep: 1.4, rate: 0.6, auto: false, mag: 1, reserve: 14, spread: 0.0012, recoil: 0.012, reload: 1.7, pen: 1, speed: 0.95, falloff: 1, quiet: true, proj: { v: 60, g: 0.3, kind: 'bolt' } },
  riot: { name: 'Bulwark RG', model: 'riot', cls: 'shotgun', price: 1400, dmg: 22, ko: true, pellets: 6, cone: 0.05, rate: 0.75, auto: false, mag: 5, reserve: 20, spread: 0.004, recoil: 0.03, reload: 3.0, pen: 1, speed: 0.95, falloff: 0.7, heard: 14 },
  suppressed: { name: 'Nightjar SD9', model: 'suppressed', cls: 'smg', price: 1800, dmg: 24, rate: 0.075, auto: true, mag: 30, reserve: 120, spread: 0.011, recoil: 0.004, reload: 2.2, pen: 0.5, speed: 1.0, falloff: 0.8, quiet: true },
  pdw: { name: 'Moth PDW', model: 'pdw', cls: 'smg', price: 1700, dmg: 22, rate: 0.058, auto: true, mag: 40, reserve: 160, spread: 0.012, recoil: 0.004, reload: 2.3, pen: 0.6, speed: 1.0, falloff: 0.82 },
  autoshotgun: { name: 'Ferret AS-12', model: 'autoshotgun', cls: 'shotgun', price: 2000, dmg: 15, pellets: 8, cone: 0.058, rate: 0.25, auto: false, mag: 8, reserve: 32, spread: 0.004, recoil: 0.032, reload: 3.0, pen: 0.45, speed: 0.95, falloff: 0.55 },
  bullpup: { name: 'Lynx BP', model: 'bullpup', cls: 'rifle', price: 2700, dmg: 32, rate: 0.085, auto: true, mag: 30, reserve: 90, spread: 0.005, recoil: 0.009, reload: 2.4, pen: 0.78, speed: 0.93, falloff: 0.96 },
  dmr: { name: 'Heron DMR', model: 'dmr', cls: 'dmr', price: 3400, dmg: 62, head: 3, rate: 0.32, auto: false, mag: 15, reserve: 45, spread: 0.0015, recoil: 0.03, reload: 2.8, pen: 0.85, speed: 0.9, falloff: 1 },
  lmg: { name: 'Badger LMG', model: 'lmg', cls: 'lmg', price: 4200, dmg: 30, rate: 0.075, auto: true, mag: 80, reserve: 160, spread: 0.008, recoil: 0.006, reload: 4.6, pen: 0.8, speed: 0.84, falloff: 0.95 },
};
const SIDEARMS = Object.keys(WEAPONS).filter(k => WEAPONS[k].side);
const PRIMARIES = Object.keys(WEAPONS).filter(k => !WEAPONS[k].side);
// gadgets: fictional props with timers (they model nothing real)
const GADGETS = {
  loop: { name: 'Loop tag', short: 'LOOP', price: 400, desc: 'freezes one camera for 30 s' },
  prism: { name: 'Prism', short: 'PRISM', price: 500, desc: 'bends one laser line aside for 20 s' },
  smoke: { name: 'Smoke grenade', short: 'SMOKE', price: 300, fuse: 1.4 },
  flash: { name: 'Flashbang', short: 'FLASH', price: 200, fuse: 1.3 },
};
const GKEYS = Object.keys(GADGETS);
const ARMOR_PRICE = 650, BUDGET = 5200;
const NADES = { smoke: GADGETS.smoke, flash: GADGETS.flash, he: { name: 'Frag', fuse: 1.6 } };
const TEAMS = [{ name: 'Crew', color: 0x23262d, css: '#d8a948' }, { name: 'Varden Security', color: 0x1d2c4a, css: '#9aa7b8' }];
const CREW_NAMES = ['Vesper', 'Quill', 'Bramble', 'Sable', 'Juniper', 'Wick'];
const DIFF = {
  easy: { react: 0.7, turn: 2.8, err: 0.03, head: 0.08, sus: 0.65, cam: 0.6, waves: 2, wave: 3, guards: 6 },
  normal: { react: 0.45, turn: 4.5, err: 0.02, head: 0.16, sus: 1.0, cam: 1.0, waves: 3, wave: 4, guards: 6 },
  hard: { react: 0.28, turn: 7, err: 0.012, head: 0.3, sus: 1.45, cam: 1.4, waves: 4, wave: 5, guards: 8 },
};
const PLAN_TIME = 20, ALARM_GRACE = 10, RESPONSE_DELAY = 45, WAVE_GAP = 45, LANCE_QUIET = 60, LANCE_LOUD = 90;
const SHOT_KIND = { lmg: 'rifle', dmr: 'sniper', stun: 'pistol', tranq: 'pistol' };   // soundtrack voices for capture events

// ---------- renderer / scene (rainy night) ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, powerPreference: 'high-performance' });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
scene.fog = new THREE.Fog(0x070a12, 30, 140);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 600);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
const hemi = new THREE.HemisphereLight(0x8a9cc0, 0x1a1a22, 0.55); scene.add(hemi);
const moon = new THREE.DirectionalLight(0x9fb0d8, 0.5); moon.position.set(-20, 40, 25); scene.add(moon);
{ // dark-room environment so metal reads: a few warm ceiling panels and a cold window strip
  const pm = new THREE.PMREMGenerator(renderer), env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 8), new THREE.MeshBasicMaterial({ color: 0x0c0e14, side: THREE.BackSide })));
  for (const [x, z, c] of [[-6, 0, 0xffd9a0], [6, 0, 0xffd9a0], [0, 8, 0xffe6c0]]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); p.position.set(x, 9, z); p.rotation.x = Math.PI / 2; env.add(p); }
  const w = new THREE.Mesh(new THREE.PlaneGeometry(30, 3), new THREE.MeshBasicMaterial({ color: 0x3a5a8a })); w.position.set(0, 5, -15); env.add(w);
  scene.environment = pm.fromScene(env, 0.02).texture;
}
let fallbackLights = null;
function addFallbackLights() {   // only for the procedural level (the baked one carries its own light)
  fallbackLights = new THREE.Group();
  for (const [x, y, z, c, i, d] of [[-34, 3, 0, 0xffb070, 8, 16], [-23, 3.4, -2, 0xffd6a0, 10, 14], [0, 3.3, -9.5, 0xfff0d8, 6, 22], [-12, 3.3, -16, 0xdfe6ff, 6, 10], [0, 3.3, -16, 0x9fd0ff, 7, 12],
    [12, 3.3, -16, 0xffd29a, 6, 10], [-8, 6, 4, 0xffe0b0, 14, 22], [8, 6, 4, 0xffe0b0, 14, 22], [0, 6, 14, 0xffe0b0, 12, 22], [24, 3.1, 0, 0xffd0c0, 8, 12],
    [37, 3.1, 0, 0xffd090, 10, 14], [26, 3.2, 15, 0xc0d0ff, 5, 12], [34, 3.2, 24, 0xc0d0ff, 5, 12], [37, 3.6, 38, 0xffb070, 8, 16]]) {
    const l = new THREE.PointLight(c, i, d, 1.6); l.position.set(x, y, z); fallbackLights.add(l);
  }
  scene.add(fallbackLights);
}

// ---------- rain (outdoors only: the yard and the boathouse) ----------
const RAIN_N = 900, rainGeo = new THREE.BufferGeometry(), rainPos = new Float32Array(RAIN_N * 6);
const rainSeed = []; for (let i = 0; i < RAIN_N; i++) rainSeed.push([rnd() * 24 - 12, rnd() * 9, rnd() * 24 - 12, 9 + rnd() * 4]);
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9fb4d0, transparent: true, opacity: 0.35, depthWrite: false }));
rain.frustumCulled = false; scene.add(rain);
const OUT_ROOMS = MAP.ROOMS.filter(r => r.out);
function updateRain(dt, c) {
  const near = OUT_ROOMS.some(r => c.x > r.x0 - 10 && c.x < r.x1 + 10 && c.z > r.z0 - 10 && c.z < r.z1 + 10);
  rain.visible = near; if (!near) return;
  for (let i = 0; i < RAIN_N; i++) {
    const s = rainSeed[i]; s[1] -= s[3] * dt; if (s[1] < 0) s[1] += 9;
    const x = c.x + s[0], z = c.z + s[2], inside = !OUT_ROOMS.some(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) && !(z > 44 && x > 20 && x < 54);   // the lake is open too
    const y = inside ? -50 : s[1];
    rainPos.set([x, y, z, x + 0.03, y + 0.34, z + 0.02], i * 6);
  }
  rainGeo.attributes.position.needsUpdate = true;
}

// ---------- shared FX ----------
function spriteTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX_FLASH = spriteTex([[0, 'rgba(255,250,220,1)'], [0.25, 'rgba(255,190,90,.9)'], [1, 'rgba(255,120,30,0)']]);
const TEX_DUST = spriteTex([[0, 'rgba(190,185,175,.75)'], [1, 'rgba(190,185,175,0)']]);
const TEX_SMOKE = spriteTex([[0, 'rgba(206,210,214,.96)'], [0.55, 'rgba(192,197,202,.78)'], [1, 'rgba(185,190,196,0)']]);
const TEX_BLOOD = spriteTex([[0, 'rgba(150,10,10,.9)'], [1, 'rgba(120,0,0,0)']]);
const TEX_SPARK = spriteTex([[0, 'rgba(255,255,240,1)'], [0.3, 'rgba(255,190,80,.9)'], [1, 'rgba(255,90,10,0)']]);
const TEX_RED = spriteTex([[0, 'rgba(255,120,120,1)'], [0.3, 'rgba(255,40,60,.8)'], [1, 'rgba(255,0,30,0)']]);
const TEX_BLUE = spriteTex([[0, 'rgba(200,240,255,1)'], [0.35, 'rgba(70,170,255,.8)'], [1, 'rgba(20,90,255,0)']]);
const TEX_GREEN = spriteTex([[0, 'rgba(210,255,210,1)'], [0.35, 'rgba(70,230,110,.8)'], [1, 'rgba(20,200,80,0)']]);
const fx = [];
function puff(tex, pos, size, life, grow = 1.5, add = false, vel = null) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.position.copy(pos); s.scale.setScalar(size); scene.add(s); fx.push({ o: s, life, max: life, size, grow, v: vel });
}
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending });
function tracer(a, b, col) {
  const g = new THREE.BufferGeometry().setFromPoints([a.clone().lerp(b, 0.08), b]);
  const m = tracerMat.clone(); if (col) m.color.set(col);
  const l = new THREE.Line(g, m); scene.add(l); fx.push({ o: l, life: 0.06, max: 0.06, line: true });
}
function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.life -= dt; const k = f.life / f.max;
    if (f.line) f.o.material.opacity = k * 0.85;
    else { f.o.material.opacity = k; f.o.scale.setScalar(f.size * (1 + (1 - k) * f.grow)); if (f.v) { f.o.position.addScaledVector(f.v, dt); f.v.y -= f.g ? 9.8 * dt : 0; } }
    if (f.life <= 0) { scene.remove(f.o); f.o.geometry?.dispose?.(); f.o.material.dispose(); fx.splice(i, 1); }
  }
}
const muzzleLight = new THREE.PointLight(0xffb060, 0, 6, 2); scene.add(muzzleLight);

// ---------- entities ----------
// kind: crew | guard | manager | resp.  alive=false when knocked out (ko) or dead.
let ents = [], me = null, diff = DIFF.normal;
const game = { state: 'menu', t: 0, jobT: 0, planT: 0, feed: [], msg: null, lastEarn: 0, result: null, level: 'normal' };
const H = {};   // heist state, see resetHeist()

function newEnt(team, kind, isPlayer, name) {
  const e = { team, kind, isPlayer, name, hp: 100, armor: 0, alive: true, ko: false, dead: false, x: 0, z: 0, yaw: 0, pitch: 0, kills: 0, kos: 0,
    gun: null, guns: null, slot: 0, nades: { smoke: 0, flash: 0, he: 0 }, gadgets: { loop: 0, prism: 0, smoke: 0, flash: 0 }, gsel: 'loop', blind: 0, cd: 0, reload: 0, recoil: 0, stepT: 0, vx: 0, vz: 0,
    path: null, pi: 0, repath: 0, goal: null, target: null, seeT: 0, lastSeen: null, strafe: 1, strafeT: 0, burst: 0, burstPause: 0, think: rnd() * 0.1, walkPh: 0,
    crouch: false, stun: 0, sleepT: 0, sus: 0, state: 'idle', look: null, bag: null, act: null, actT: 0, items: [], radioT: -1, radioing: -1, offset: [rr(-1, 1), rr(-1, 1)] };
  if (!isPlayer || SPECTATE) {
    e.mesh = kind === 'manager' ? makeHostage() : makeSoldier(kind === 'crew' ? 0x23262d : kind === 'resp' ? 0x2a2e33 : 0x1d2c4a);
    scene.add(e.mesh);
    e.parts = {}; e.mesh.traverse(o => { if (o.name) e.parts[o.name] = o; });
    e.icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: ICON_TEX.sus, transparent: true, depthTest: false, depthWrite: false, fog: false })); e.icon.renderOrder = 9;
    e.icon.scale.setScalar(0.32); e.icon.position.y = 2.15; e.icon.visible = false; e.mesh.add(e.icon);
  }
  return e;
}
// guard state icons: ? (suspicious, grows) / ! (alerted) / radio (calling it in) / z (asleep)
const ICON_TEX = (() => {
  const mk = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const glyph = (ch, col) => (g) => { g.font = '900 104px "Barlow Condensed",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(ch, 64, 68); g.fillStyle = col; g.fillText(ch, 64, 68); };
  return { sus: mk(glyph('?', '#ffd36a')), alert: mk(glyph('!', '#ff3d4a')), radio: mk((g) => { glyph('!', '#ff3d4a')(g); g.strokeStyle = '#ff3d4a'; g.lineWidth = 7; for (const r of [36, 52]) { g.beginPath(); g.arc(64, 64, r, -0.6, 0.6); g.stroke(); g.beginPath(); g.arc(64, 64, r, Math.PI - 0.6, Math.PI + 0.6); g.stroke(); } }),
    sleep: mk(glyph('z', '#9fc8ff')), call: mk((g) => { g.fillStyle = '#ffd36a'; g.beginPath(); g.arc(64, 64, 44, 0, 7); g.fill(); glyph('☏', '#1a1208')(g); }) };
})();
function giveGun(e, key, slot = null) {
  if (!e.guns) e.guns = [null, null];
  const w = WEAPONS[key], s = slot ?? (w.side ? 1 : 0);
  e.guns[s] = { key, mag: w.mag, reserve: w.reserve };
  e.looks ||= [null, null];
  e.looks[s] = e.isPlayer && !SPECTATE ? SK.equipped(key) : SK.randomLook(rnd, SPECTATE ? 0.85 : 0.4);
  equip(e, s);
}
function equip(e, s) {
  if (!e.guns[s]) return;
  e.slot = s; e.gun = e.guns[s]; e.look = e.looks[s]; e.reload = 0; e.cd = Math.max(e.cd, 0.35);
  const w = WEAPONS[e.gun.key];
  if (e.mesh && e.kind !== 'manager') {
    if (e.gunMesh) e.gunMesh.parent.remove(e.gunMesh);
    e.gunMesh = makeGun(w.model); if (e.look) SK.applySkin(e.gunMesh, e.look.finish, e.look.wear);
    (e.parts.gunMount || e.mesh).add(e.gunMesh);
  }
  if (e === viewOwner()) setViewGun(e.gun.key);
}
const enemiesOf = (e) => ents.filter(o => o.team !== e.team && o.alive && o.kind !== 'manager');
const isVRme = (e) => e.isPlayer && !SPECTATE && renderer.xr.isPresenting;
const eyeY = (e) => isVRme(e) ? camWorld().y : e.crouch ? 1.12 : 1.64;
const camWorld = (() => { const v = new THREE.Vector3(); return () => camera.getWorldPosition(v); })();

// ---------- view weapon ----------
let viewGun = null, viewGunKey = null, viewGunOwner = null, viewKick = 0;
const ctrl = { left: null, right: null };
function viewOwner() { return SPECTATE ? director.focus : me; }
function setViewGun(key) {
  if (viewGun) viewGun.parent && viewGun.parent.remove(viewGun);
  viewGun = makeGun(WEAPONS[key].model || key); viewGunKey = key;
  const vo = viewOwner(); viewGunOwner = vo;
  if (vo && vo.look) SK.applySkin(viewGun, vo.look.finish, vo.look.wear);
  if (renderer.xr.isPresenting && ctrl.right) { viewGun.position.set(0, -0.025, 0.06); ctrl.right.add(viewGun); }
  else { viewGun.position.set(0.19, -0.21, -0.4); camera.add(viewGun); }
}
function muzzleWorld() { const m = viewGun && viewGun.getObjectByName('muzzle'); const v = new THREE.Vector3(); return m ? m.getWorldPosition(v) : camWorld().clone(); }

// ---------- hit testing ----------
function hitEnts(shooter, o, d, maxT, skip = null) {
  let best = { t: maxT, ent: null, part: null };
  for (const e of ents) {
    if (!e.alive || e === shooter || e.team === shooter.team || (skip && skip.has(e))) continue;
    const vr = isVRme(e), hy = vr ? camWorld().y : e.crouch ? 1.1 : 1.62;
    let hx = e.x, hz = e.z;
    if (vr) { const c = camWorld(); hx = c.x; hz = c.z; }
    const ox = o.x - hx, oy = o.y - hy, oz = o.z - hz, r = 0.15;
    const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - c;
    if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < best.t) best = { t, ent: e, part: 'head' }; }
    const top = hy - 0.17, R = 0.25;
    const ax = o.x - e.x, az = o.z - e.z, A = d.x * d.x + d.z * d.z;
    if (A > 1e-6) {
      const B = ax * d.x + az * d.z, C = ax * ax + az * az - R * R, D = B * B - A * C;
      if (D >= 0) for (const t of [(-B - Math.sqrt(D)) / A, (-B + Math.sqrt(D)) / A]) {
        if (t <= 0 || t >= best.t) continue;
        const y = o.y + d.y * t;
        if (y >= 0 && y <= top) { best = { t, ent: e, part: y > top * 0.58 ? 'body' : 'legs' }; break; }
      }
    }
  }
  return best;
}

function fire(e, origin, dir) {
  const w = WEAPONS[e.gun.key];
  if (e.cd > 0 || e.reload > 0 || !e.alive || e.act) return false;
  if (e.gun.mag <= 0) { if (e === viewOwner() && e.isPlayer) sfx.empty(); startReload(e); e.cd = 0.25; return false; }
  e.gun.mag--; e.cd = w.rate;
  const moving = Math.hypot(e.vx, e.vz) > 1;
  const spread = w.spread + e.recoil + (moving ? (w.auto ? 0.02 : 0.012) : 0) + (e.isPlayer && !SPECTATE ? 0 : diff.err * (e.target ? 1 : 1.5) * (e.kind === 'crew' ? 0.7 : e.kind === 'resp' ? 1.3 : 1.15));
  const aim = dir.clone();
  aim.x += (rnd() - 0.5) * 2 * spread; aim.y += (rnd() - 0.5) * 2 * spread; aim.z += (rnd() - 0.5) * 2 * spread; aim.normalize();
  e.recoil = Math.min(e.recoil + w.recoil, 0.06);
  const fromView = e === viewOwner();
  const muz = fromView ? muzzleWorld() : (e.gunMesh ? e.gunMesh.getObjectByName('muzzle').getWorldPosition(new THREE.Vector3()) : origin);
  const evShot = () => { if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: SHOT_KIND[w.cls] || w.cls, quiet: !!w.quiet, d: +camWorld().distanceTo(origin).toFixed(1) }); };
  if (w.proj) {   // tranquilizer dart
    launchShell(e, fromView && !SPECTATE ? muz : origin.clone().addScaledVector(aim, 0.6), aim, w);
    sfx.shot(w.model, fromView ? null : { x: e.x, z: e.z }); evShot();
    if (fromView) viewKick = Math.min(viewKick + 0.4, 1.5);
    shotNoise(e, w);
    if (e.isPlayer && !SPECTATE) haptic('right', 0.5, 40);
    return true;
  }
  if (w.cls === 'stun') return fireStun(e, origin, aim, muz, fromView, w);
  const hits = new Map(); let anyHit = null;
  for (let pi = 0; pi < (w.pellets || 1); pi++) {
    const d = aim.clone();
    if (w.pellets) { d.x += (rnd() - 0.5) * 2 * w.cone; d.y += (rnd() - 0.5) * 2 * w.cone; d.z += (rnd() - 0.5) * 2 * w.cone; d.normalize(); }
    const dm = MAP.rayMap(origin.x, origin.y, origin.z, d.x, d.y, d.z, 150);
    const h = hitEnts(e, origin, d, dm);
    const end = origin.clone().addScaledVector(d, h.t);
    if ((pi < 4 || !w.pellets) && !w.quiet) tracer(muz, end, w.ko ? 0xffa040 : null);
    if (h.ent) {
      const mult = h.part === 'head' ? (w.pellets ? 1.6 : w.head || 4) : h.part === 'legs' ? 0.75 : 1;
      const dmg = w.dmg * mult * Math.pow(w.falloff, h.t / 10);
      const acc = hits.get(h.ent) || { dmg: 0, head: false }; acc.dmg += dmg; acc.head ||= h.part === 'head'; acc.part = acc.head ? 'head' : h.part; hits.set(h.ent, acc);
      if (!w.ko) puff(TEX_BLOOD, end, 0.3, 0.25, 1); anyHit = acc;
    } else if (dm < 150 && pi < 4) puff(TEX_DUST, end, 0.22, 0.35, 2);
  }
  puff(TEX_FLASH, muz, w.quiet ? 0.07 : w.pellets ? 0.34 : w.dmg > 55 ? 0.3 : 0.22, 0.05, 0.5, true);
  muzzleLight.position.copy(muz); muzzleLight.intensity = w.quiet ? 0.8 : 6; muzzleLight.color.set(0xffb060);
  sfx.shot(w.model, fromView ? null : { x: e.x, z: e.z }); evShot();
  if (fromView) viewKick = Math.min(viewKick + 0.5 + w.recoil * 10, 1.5);
  shotNoise(e, w);
  for (const [ent, acc] of hits) damage(ent, e, acc.dmg, acc.part, w);
  if (anyHit && e.isPlayer && !SPECTATE) { if (anyHit.head) sfx.headshot(); else sfx.hit(); hitMarker(anyHit.head); }
  if (e.isPlayer && !SPECTATE) haptic('right', w.pellets || w.dmg > 55 ? 1 : 0.55, w.pellets || w.dmg > 55 ? 90 : 35);
  return true;
}
// conducted-energy stunner: two probes on wires, short range, knocks out whoever they reach
function fireStun(e, origin, aim, muz, fromView, w) {
  const dm = Math.min(w.range, MAP.rayMap(origin.x, origin.y, origin.z, aim.x, aim.y, aim.z, w.range));
  const h = hitEnts(e, origin, aim, dm), end = origin.clone().addScaledVector(aim, h.t);
  for (const off of [-0.03, 0.03]) { const a = muz.clone(); a.y += off; tracer(a, end.clone().setY(end.y + off * 3), 0x9fd8ff); }
  puff(TEX_BLUE, muz, 0.12, 0.08, 1, true);
  if (h.ent) { for (let i = 0; i < 5; i++) puff(TEX_BLUE, end.clone().add(V(rr(-0.15, 0.15), rr(-0.2, 0.2), rr(-0.15, 0.15))), 0.12, 0.25, 1, true); damage(h.ent, e, w.dmg, h.part, w); if (e.isPlayer && !SPECTATE) { sfx.hit(); hitMarker(false); } }
  sfx.shot('stunner', fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: 'pistol', quiet: true, d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + 0.3, 1.5);
  shotNoise(e, w);
  if (e.isPlayer && !SPECTATE) haptic('right', 0.6, 120);
  return true;
}
function startReload(e) {
  const w = WEAPONS[e.gun.key];
  if (e.reload > 0 || e.gun.mag >= w.mag || e.gun.reserve <= 0) return;
  e.reload = w.reload; if (e === viewOwner()) sfx.reload();
}
// damage: lethal weapons wound and kill; ko weapons add to stun (darts put the target to sleep after a short delay)
function damage(v, a, dmg, part, w) {
  if (!v.alive) return;
  if (v.team !== 0 && v.kind !== 'resp' && !w.sleep) onHitAlert(v, a, w);   // a dart lands silently; the guard just drops
  if (w.ko) {
    if (v.team === 0) { v.hp -= dmg * 0.25; if (v.hp <= 0) return down(v, a, w); return; }
    if (w.sleep) { if (!(v.sleepT > 0)) { v.sleepT = w.sleep; v.radioing = -1; v.sleepBy = a; } return; }
    v.stun += dmg * (part === 'head' ? 1.5 : 1) * (v.kind === 'resp' ? 0.6 : 1);
    if (v.stun >= 100) knockOut(v, a, w);
    return;
  }
  if (v.team === 0 && !(v.isPlayer && !SPECTATE)) dmg *= SPECTATE ? 0.45 : 0.7;   // bot crew are a little tougher than they look
  if (v.armor > 0 && part !== 'legs') { const absorbed = dmg * (1 - w.pen); v.armor = Math.max(0, v.armor - absorbed * 0.5); dmg -= absorbed; }
  v.hp -= dmg;
  if (v.mesh && v.kind !== 'manager') { v.lastSeen = { x: a.x, z: a.z, t: game.t }; v.yawHint = yawTo(a.x - v.x, a.z - v.z); }
  if (v.isPlayer && !SPECTATE) { sfx.hurt(); hurtFlash = 1; haptic('left', 0.8, 80); haptic('right', 0.8, 80); }
  if (v.hp <= 0) { if (v.team === 0) down(v, a, w); else knockOut(v, a, w, true); }
}

// ---------- knockouts, downs, alerts ----------
function knockOut(v, a, w, dead = false) {
  if (!v.alive) return;
  v.alive = false; v.ko = !dead; v.dead = dead; v.state = 'down'; v.sleepT = 0; v.radioing = -1; v.target = null;
  if (v.mesh) { v.dieT = 0; v.dieDir = rnd() < 0.5 ? 1 : -1; }
  if (v.kind === 'guard' && H.alarm < 2) { v.radioT = rr(16, 30); v.radioDue = 0; v.radioHolder = a && a.team === 0 && (SPECTATE || !a.isPlayer) ? a : null; }   // a bot pockets the guard's radio
  if (a && a.team === 0) { a.kos++; if (dead) H.kills++; else H.kos++; if (a.isPlayer && !SPECTATE) { SK.earn('kill'); if (!dead) hitMarker(false); } }
  game.feed.unshift({ t: game.t, a: a ? a.name : '', at: a ? a.team : 1, v: v.name, vt: v.team, w: dead ? w.name : (w.sleep ? 'tranquilized' : 'knocked out'), ko: !dead });
  if (game.feed.length > 5) game.feed.pop();
  sfx.ko(SPECTATE ? null : { x: v.x, z: v.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'kill', ko: !dead, w: w.name });
}
function down(v, a, w) {   // crew members are never killed outright: they go down and can be revived for 40 s
  if (!v.alive) return;
  v.alive = false; v.ko = true; v.hp = 0; v.downT = 40; v.act = null; v.actT = 0;
  if (v.mesh) { v.dieT = 0; v.dieDir = 1; }
  dropBag(v);
  game.feed.unshift({ t: game.t, a: a ? a.name : '', at: a ? a.team : 1, v: v.name, vt: 0, w: w ? w.name : '', ko: false }); if (game.feed.length > 5) game.feed.pop();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'kill', ko: false, w: w ? w.name : '' });
  if (v === me && !SPECTATE) showMsg('YOU ARE DOWN', 'Hold on — a crew member can revive you', 3.5, '#ff3d4a');
  checkFail();
}
function revive(v) {
  Object.assign(v, { alive: true, ko: false, hp: 40, downT: 0, dieT: undefined, target: null, path: null, reload: 0, cd: 0.6 });
  if (v.mesh) { v.mesh.visible = true; v.mesh.rotation.set(0, v.yaw, 0); v.mesh.position.set(v.x, 0, v.z); }
  if (v === me && !SPECTATE) { placePlayer(); showMsg('BACK ON YOUR FEET', 'Keep moving', 2, '#d8a948'); }
  sfx.ok();
}
function checkFail() {
  if (game.state !== 'live') return;
  if (!ents.some(e => e.team === 0 && e.alive)) endJob(false, 'The whole crew is down');
}
// a guard hit by something it noticed, or who sees the crew clearly, goes on alert and radios it in (2.2 s to stop it)
function alertGuard(g, x, z, who = null) {
  if (!g.alive || g.sleepT > 0) return;
  if (g.state !== 'alert' && g.icon) sfx.sus(SPECTATE ? null : { x: g.x, z: g.z });
  g.state = 'alert'; g.sus = 1; g.lastSeen = { x, z, t: game.t };
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'alertG', g: g.name, gx: +g.x.toFixed(1), gz: +g.z.toFixed(1), x: +x.toFixed(1), z: +z.toFixed(1), who: who ? who.name || who.kind : null });
  if (who && who.alive) g.target = who;
  if (g.radioing < 0 && H.alarm === 0 && g.kind !== 'resp') g.radioing = g.kind === 'manager' ? 3 : 2.2;
}
function onHitAlert(v, a) { if (v.sleepT > 0) return; alertGuard(v, a.x, a.z, a); }
function investigate(g, x, z, s) {
  if (!g.alive || g.sleepT > 0 || g.state === 'alert' || g.kind === 'resp') return;
  if (g.sus < 0.3) sfx.sus(SPECTATE ? null : { x: g.x, z: g.z });
  g.sus = Math.max(g.sus, s); g.lastSeen = { x, z, t: game.t }; g.state = 'search'; g.searchT = 7; g.path = null;
}
function noiseAt(x, z, r, loud, src) {
  for (const g of ents) {
    if (g.team === 0 || !g.alive || g.kind === 'resp') continue;
    if (Math.hypot(g.x - x, g.z - z) > r) continue;
    if (loud) alertGuard(g, x, z, src && src.team === 0 ? src : null); else investigate(g, x, z, 0.55);
  }
}
function shotNoise(e, w) {
  if (e.team !== 0) { noiseAt(e.x, e.z, 30, true, null); return; }
  noiseAt(e.x, e.z, w.quiet ? 6 : w.heard || 34, !w.quiet, e);
  if (!w.quiet) H.loudShots++;
  const room = MAP.roomAt(e.x, e.z);
  if (!w.quiet && H.lance.state === 'run' && room && (room.id === 'ante' || room.id === 'vault')) raiseAlarm('Seismic sensor picked up gunfire');
}

// ---------- the job: alarm, lockdown, response ----------
function resetHeist() {
  for (const k of Object.keys(H)) delete H[k];
  Object.assign(H, { alarm: 0, alarmT: 0, alarmWhy: '', everAlarm: false, resets: 0, loud: false, sirenT: 0, waves: 0, waveT: 0, frontOpen: false, loudShots: 0,
    camsOff: false, anteOff: false, items: { card: false, code: false, badge: false, blueprint: false }, code: String(1000 + Math.floor(rnd() * 9000)),
    lance: { state: 'none', t: 0, need: LANCE_QUIET, jam: false, sndT: 0 }, secured: 0, value: 0, kos: 0, kills: 0, shutterCut: false, tripCd: {} });
  for (const c of CAMS) { c.meter = 0; c.loopT = 0; }
  for (const l of LZ) { l.prismT = 0; }
  for (const p of PIRS) { p.meter = 0; }
  floorReset();
  for (const d of Object.values(MAP.DOOR_STATE)) { d.lock = d.baseLock; d.unlocked = d.lock === 'none'; d.open = 0; d.target = 0; d.keep = false; d.closeT = 0; d.cut = false; }
  MAP.refreshDoors();
  itemsReset(); bagsReset();
  if (lanceObj.mesh) lanceObj.mesh.visible = false;
}
function raiseAlarm(why) {
  if (H.alarm > 0 || game.state !== 'live') return;
  H.alarm = 1; H.alarmT = ALARM_GRACE * (diff === DIFF.hard ? 0.75 : 1); H.alarmWhy = why; H.everAlarm = true;
  sfx.trip(); sfx.pending();
  game.feed.unshift({ t: game.t, sys: true, text: why }); if (game.feed.length > 5) game.feed.pop();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'alarm', why });
  if (!SPECTATE) showMsg('ALARM PENDING', `${why} — reset it at the alarm panel`, 3.5, '#ff3d4a');
}
function lockdown() {
  H.alarm = 2; H.loud = true; H.waveT = RESPONSE_DELAY;
  sfx.alarm(1.4);
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'lockdown' });
  const crew = ents.filter(e => e.team === 0 && e.alive);
  for (const g of ents) if (g.team === 1 && g.alive && g.sleepT <= 0 && g.kind === 'guard') { const c = nearestOf(g, crew); if (c) alertGuard(g, c.x, c.z); g.radioing = -1; }
  for (const g of ents) if (g.kind === 'guard' && !g.alive) { g.radioT = -1; g.radioDue = 0; }
  const D6 = MAP.DOOR_STATE.D6; D6.lock = 'shutter'; D6.unlocked = false; D6.keep = false; D6.target = 0;
  if (H.lance.state === 'run') H.lance.need += LANCE_LOUD - LANCE_QUIET; else H.lance.need = LANCE_LOUD;
  for (const e of crew) if (!e.isPlayer || SPECTATE) { if (e.guns[0]) equip(e, 0); }
  if (!SPECTATE) showMsg('LOCKDOWN', 'Shutters down · the response team is on its way', 4, '#ff3d4a');
}
function updateAlarm(dt) {
  if (H.alarm === 1) {
    const before = Math.ceil(H.alarmT); H.alarmT -= dt;
    if (Math.ceil(H.alarmT) !== before && !SPECTATE) sfx.pending();
    if (H.alarmT <= 0) lockdown();
  } else if (H.alarm === 2) {
    if ((H.sirenT -= dt) <= 0) { H.sirenT = 1.6; if (!SPECTATE || (director.shot && director.shot.siren)) sfx.alarm(0.35); }
    if (H.waves < diff.waves && (H.waveT -= dt) <= 0) { spawnWave(); H.waveT = WAVE_GAP; }
  }
}
function resetAlarm(e) {
  if (H.alarm !== 1) return;
  H.alarm = 0; H.alarmT = 0; H.resets++;
  for (const g of ents) if (g.radioing >= 0) g.radioing = -1;
  sfx.ok(); if (e === me && !SPECTATE) showMsg('ALARM RESET', 'Nobody outside knows — yet', 2.4, '#d8a948');
}
const RESP_GUNS = ['bullpup', 'pdw', 'autoshotgun', 'lmg', 'dmr', 'bullpup'];
function spawnWave() {
  H.waves++; H.frontOpen = true;
  const n = diff.wave + (H.waves - 1), sp = MAP.SPAWNS.response, crew = ents.filter(e => e.team === 0 && e.alive);
  for (let i = 0; i < n; i++) {
    const r = newEnt(1, 'resp', false, `Response ${H.waves}-${i + 1}`), s = sp[i % sp.length];
    r.x = s[0] + rr(-0.4, 0.4); r.z = s[1] + rr(-0.4, 0.4); r.yaw = 0; r.armor = 100; r.state = 'alert';
    giveGun(r, RESP_GUNS[(i + H.waves) % RESP_GUNS.length]); r.nades.flash = rnd() < 0.5 ? 1 : 0; r.nades.smoke = rnd() < 0.3 ? 1 : 0;
    const c = nearestOf(r, crew); if (c) r.lastSeen = { x: c.x, z: c.z, t: game.t };
    if (r.mesh) r.mesh.position.set(r.x, 0, r.z);
    ents.push(r);
  }
  game.feed.unshift({ t: game.t, sys: true, text: `Response team — wave ${H.waves}` }); if (game.feed.length > 5) game.feed.pop();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'wave', n: H.waves });
  if (!SPECTATE) showMsg(`RESPONSE TEAM · WAVE ${H.waves}`, 'Through the front doors', 2.8, '#ff3d4a');
}
function nearestOf(p, list) { let best = null, bd = 1e9; for (const e of list) { const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } } return best; }

// ---------- security hardware ----------
const CAMS = MAP.CAMERAS.map(c => ({ ...c, meter: 0, loopT: 0, cur: c.yaw }));
const LZ = MAP.LASERS.map(l => ({ ...l, prismT: 0, beams: [] }));
const PIRS = MAP.PIRS.map(p => ({ ...p, meter: 0 }));
const FL = MAP.PFLOOR; let floorSafe = [], floorTiles = [];
const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
const laserHalo = new THREE.MeshBasicMaterial({ color: 0xff1020, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
const coneMat = new THREE.MeshBasicMaterial({ color: 0xff3d4a, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
const camRange = 17, camFov = 0.46;
function ledSprite(tex, s = 0.09) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); sp.scale.setScalar(s); return sp; }
function buildSecurity() {
  for (const c of CAMS) {
    c.mesh = makeSecCam(); c.mesh.position.set(c.x, c.y, c.z); scene.add(c.mesh);
    c.head = c.mesh.getObjectByName('head') || c.mesh;
    c.pitch = -Math.atan2(c.y - 0.9, 8);
    c.led = ledSprite(TEX_RED); c.led.position.set(0.05, 0.03, -0.05); c.head.add(c.led);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.tan(camFov) * camRange, camRange, 20, 1, true), coneMat);
    cone.geometry.translate(0, -camRange / 2, 0); cone.geometry.rotateX(-Math.PI / 2); cone.geometry.rotateX(Math.PI); // apex at the lens, opening toward -Z
    c.cone = cone; c.head.add(cone);
  }
  for (const l of LZ) {
    const len = l.z1 - l.z0, mid = (l.z0 + l.z1) / 2;
    for (const y of l.ys) {
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, len, 6), laserMat.clone()); core.rotation.x = Math.PI / 2; core.position.set(l.x, y, mid);
      const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len, 8), laserHalo.clone()); halo.rotation.x = Math.PI / 2; halo.position.set(l.x, y, mid);
      scene.add(core, halo); l.beams.push(core, halo);
    }
    for (const z of [l.z0, l.z1]) { const em = new THREE.Mesh(new THREE.BoxGeometry(0.12, Math.max(...l.ys) + 0.3, 0.1), new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.7 })); em.position.set(l.x, (Math.max(...l.ys) + 0.3) / 2, z); scene.add(em); }
  }
  for (const p of PIRS) { p.mesh = makePir(); p.mesh.position.set(p.x, p.y, p.z); scene.add(p.mesh); p.led = ledSprite(TEX_RED, 0.06); p.led.position.set(0, -0.06, 0); p.mesh.add(p.led); }
  const tileGeo = new THREE.PlaneGeometry(FL.tile * 0.94, FL.tile * 0.94).rotateX(-Math.PI / 2);
  for (let c = 0; c < FL.cols; c++) for (let r = 0; r < FL.rows; r++) {
    const m = new THREE.Mesh(tileGeo, new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.35, metalness: 0.6 }));
    m.position.set(FL.x0 + (c + 0.5) * FL.tile, 0.012, FL.z0 + (r + 0.5) * FL.tile); scene.add(m); floorTiles.push({ c, r, m, flash: 0 });
  }
  for (const d of Object.values(MAP.DOOR_STATE)) {
    d.baseLock = d.lock;
    const glass = d.lock === 'front', vault = d.lock === 'timelock';
    const mat = glass ? new THREE.MeshStandardMaterial({ color: 0x5a7088, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.45 })
      : new THREE.MeshStandardMaterial({ color: vault ? 0xb08a3a : d.lock === 'palm' ? 0x4a4e55 : 0x5d636b, roughness: vault ? 0.3 : 0.45, metalness: 0.85 });
    const dyn = baked && baked.dyn['door_' + d.id];
    if (dyn) { d.mesh = dyn; d.home = dyn.position.clone(); }
    else { d.mesh = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h - 0.02, d.d), mat); d.mesh.position.set(d.x, d.h / 2, d.z); scene.add(d.mesh); d.home = d.mesh.position.clone(); }
    if (d.lock !== 'none' && d.lock !== 'front') {
      d.led = ledSprite(TEX_RED, 0.1); const along = d.w > d.d;
      d.led.position.set(d.x + (along ? d.w / 2 + 0.25 : 0), 1.35, d.z + (along ? 0 : d.d / 2 + 0.25)); scene.add(d.led);
    }
  }
}
function floorReset() {
  floorSafe = Array.from({ length: FL.cols }, () => Array(FL.rows).fill(false));
  let r = 2 + (rnd() < 0.5 ? 0 : 1);   // the path ends at the strongroom door (rows 2-3) and wanders back to the antechamber side
  for (let c = FL.cols - 1; c >= 0; c--) {
    floorSafe[c][r] = true;
    const nr = clamp(r + pick([-1, 0, 1, 1, -1]), 0, FL.rows - 1);
    if (c > 0) floorSafe[c][nr] = true;   // keep the path edge-connected: the step to the next column lands on the same row
    r = nr;
    if (c > 0) floorSafe[c - 1][r] = true;
  }
  for (const t of floorTiles) t.flash = 0;
}
function tileAt(x, z) {
  const c = Math.floor((x - FL.x0) / FL.tile), r = Math.floor((z - FL.z0) / FL.tile);
  return c >= 0 && c < FL.cols && r >= 0 && r < FL.rows ? { c, r } : null;
}
const floorPathCentres = () => { const out = []; for (let c = 0; c < FL.cols; c++) for (let r = 0; r < FL.rows; r++) if (floorSafe[c][r]) out.push([c, r]); return out; };
// security tick: cameras, lasers, motion sensors, pressure floor
function updateSecurity(dt) {
  const t = game.t, armed = H.alarm < 2, crew = ents.filter(e => e.team === 0 && e.alive);
  for (const c of CAMS) {
    const on = !H.camsOff && c.loopT <= 0;
    if (c.loopT > 0) c.loopT -= dt;
    if (on) c.cur = c.yaw + (c.sweep ? c.sweep * Math.sin(t * Math.PI * 2 / c.period + c.x) : 0);
    c.mesh.rotation.y = c.cur; c.head.rotation.x = c.pitch;
    c.led.material.map = c.loopT > 0 ? TEX_BLUE : TEX_RED; c.led.visible = !H.camsOff && (c.loopT > 0 || Math.sin(t * 6) > -0.3);
    c.cone.visible = on && armed; c.cone.material = coneMat;
    if (!on || !armed || H.alarm > 0) { c.meter = Math.max(0, c.meter - dt * 0.4); continue; }
    let seen = null;
    const cp = V(c.x, c.y - 0.2, c.z);
    for (const e of crew) {
      const ex = isVRme(e) ? camWorld().x : e.x, ez = isVRme(e) ? camWorld().z : e.z, chest = V(ex, e.crouch ? 0.8 : 1.15, ez);
      const d = cp.distanceTo(chest); if (d > camRange) continue;
      if (Math.abs(angDiff(c.cur, yawTo(ex - c.x, ez - c.z))) > camFov) continue;
      if (!MAP.lineClear(cp.clone().add(dirFrom(c.cur, 0).multiplyScalar(0.4)), chest) || smokeBlocks(cp, chest)) continue;
      seen = e; c.meter += dt * diff.cam * 1.0 * (1.35 - d / camRange) * (e.crouch ? 0.7 : 1); break;
    }
    if (!seen) c.meter = Math.max(0, c.meter - dt * 0.35);
    else if (c.meter >= 1) { c.meter = 0; raiseAlarm(`Camera ${c.id} spotted ${seen === me ? 'you' : seen.name}`); }
  }
  const anteArmed = armed && !H.anteOff;
  for (const l of LZ) {
    if (l.prismT > 0) l.prismT -= dt;
    const pulseOn = l.mode !== 'pulse' || ((t % (l.on + l.off)) < l.on);
    const on = anteArmed && pulseOn, bent = l.prismT > 0;
    l.beams.forEach((b, i) => { b.visible = anteArmed && pulseOn; b.material.opacity = (i % 2 ? 0.22 : 0.95) * (bent ? 0.12 : 1) * (0.85 + 0.15 * Math.sin(t * 40 + i)); });
    if (!on || bent) continue;
    for (const e of crew) {
      const ex = isVRme(e) ? camWorld().x : e.x, ez = isVRme(e) ? camWorld().z : e.z;
      if (Math.abs(ex - l.x) > 0.22 || ez < l.z0 || ez > l.z1) continue;
      const top = isVRme(e) ? camWorld().y + 0.12 : e.crouch ? 1.15 : 1.78;
      if (l.ys.some(y => y < top) && !(H.tripCd[l.id] > t)) { H.tripCd[l.id] = t + 3; flashLaser(l); raiseAlarm(`${e === me ? 'You' : e.name} broke laser line ${l.id}`); }
    }
  }
  for (const p of PIRS) {
    const live = armed && (p.room === 'hall' ? true : !H.anteOff);
    p.led.visible = live && p.meter > 0.05 ? Math.sin(t * 30) > 0 : live && Math.sin(t * 2 + p.x) > 0.8;
    if (!live) continue;
    let moving = false;
    for (const e of crew) if (Math.hypot(e.x - p.x, e.z - p.z) < p.r && Math.hypot(e.vx, e.vz) > 1.95) moving = true;
    p.meter = moving ? p.meter + dt : Math.max(0, p.meter - dt * 0.5);
    if (p.meter > 0.3) { p.meter = 0; raiseAlarm(`Motion sensor ${p.id} — move slower (crouch-walk)`); }
  }
  for (const tl of floorTiles) {
    const safe = floorSafe[tl.c][tl.r];
    tl.flash = Math.max(0, tl.flash - dt);
    const col = tl.flash > 0 ? (tl.bad ? 0xff2a3a : 0xd8a948) : (H.items.blueprint && safe && anteArmed ? 0x8a6a28 : safe ? 0x30363e : 0x3c434c);
    tl.m.material.color.setHex(col); tl.m.material.emissive?.setHex(tl.flash > 0 ? (tl.bad ? 0x400008 : 0x302000) : 0x1c2129);
  }
  if (anteArmed) for (const e of crew) {
    const ex = isVRme(e) ? camWorld().x : e.x, ez = isVRme(e) ? camWorld().z : e.z, tt = tileAt(ex, ez); if (!tt) continue;
    const tl = floorTiles.find(q => q.c === tt.c && q.r === tt.r); const safe = floorSafe[tt.c][tt.r];
    tl.flash = 0.35; tl.bad = !safe;
    if (!safe && !(H.tripCd.floor > t)) { H.tripCd.floor = t + 3; if (CAPTURE) (window.__ev ||= []).push({ type: 'trip', who: e.name, x: +e.x.toFixed(2), z: +e.z.toFixed(2), tt, act: e.act && e.act.label, tgt: !!e.target, lead: ents.find(q => q.team === 0 && q.alive) === e, st: leaderStep }); raiseAlarm(`Pressure floor — ${e === me ? 'you' : e.name} stepped on a live tile`); }
  }
  // doors
  let changed = false;
  for (const d of Object.values(MAP.DOOR_STATE)) {
    let want = 0;
    if (d.lock === 'timelock') want = H.lance.state === 'done' ? 1 : 0;
    else if (d.lock === 'front') want = H.frontOpen ? 1 : 0;
    else if (d.keep) want = 1;
    else for (const e of ents) if (e.alive && canPass(e, d) && Math.hypot(e.x - d.x, e.z - d.z) < 2.1) { want = 1; break; }
    if (want) d.closeT = 1.2; else if ((d.closeT -= dt) > 0) want = 1;
    const was = d.open;
    d.open = clamp(d.open + (want ? 1 : -1) * dt * (d.lock === 'timelock' ? 0.25 : 1.6), 0, 1);
    if ((was < 0.6) !== (d.open < 0.6)) changed = true;
    if (was === 0 && d.open > 0 && !SPECTATE) sfx.door({ x: d.x, z: d.z });
    const along = d.w > d.d, slide = d.open * (along ? d.w : d.d) * 0.96;
    d.mesh.position.copy(d.home); if (along) d.mesh.position.x += slide; else d.mesh.position.z += slide;
    if (d.lock === 'timelock' && !(baked && baked.dyn['door_' + d.id])) d.mesh.position.y = d.home.y;
    if (d.led) { d.led.material.map = d.unlocked || d.lock === 'none' ? TEX_GREEN : TEX_RED; d.led.visible = !(d.lock === 'shutter' && d.cut); }
  }
  if (changed) MAP.refreshDoors();
}
function canPass(e, d) {
  if (d.lock === 'timelock' || d.lock === 'front') return false;
  if (d.lock === 'shutter') return d.cut;
  if (e.team === 0) return d.unlocked;
  if (e.kind === 'resp') return true;
  return d.unlocked || d.lock === 'none' || d.lock === 'card' || d.lock === 'keypad';
}
function flashLaser(l) { l.prismT = 0; for (const b of l.beams) puff(TEX_RED, b.position.clone(), 0.5, 0.4, 1, true); }

// ---------- pickups, bags, the lance ----------
const ITEMS = [];
function itemsReset() {
  for (const it of ITEMS) scene.remove(it.mesh); ITEMS.length = 0;
  const put = (kind, p, y) => { const m = makeItem(kind === 'code' ? 'note' : kind === 'card' ? 'keycard' : 'blueprint'); m.position.set(p[0] + rr(-0.15, 0.15), y, p[1] + rr(-0.1, 0.1)); m.rotation.y = rr(-0.6, 0.6); scene.add(m); ITEMS.push({ kind, x: p[0], z: p[1], mesh: m, taken: false }); };
  put('card', pick(MAP.PICKUPS.keycard), 0.79);
  put('code', pick(MAP.PICKUPS.code), 0.79);
  put('blueprint', MAP.PICKUPS.blueprint[0], 0.96);
}
const BAGS = [];
function bagsReset() {
  for (const b of BAGS) b.mesh.parent && b.mesh.parent.remove(b.mesh); BAGS.length = 0;
  const dyes = new Set(); while (dyes.size < (diff === DIFF.hard ? 2 : 1)) dyes.add(Math.floor(rnd() * MAP.LOOT.length));
  MAP.LOOT.forEach((p, i) => {
    const dye = dyes.has(i), value = Math.round(rr(90, 160) / 5) * 5000 * (dye ? 0.3 : 1);
    const m = makeBag(dye); m.position.set(p[0], 0, p[1]); m.rotation.y = rr(-0.3, 0.3); scene.add(m);
    BAGS.push({ i, x: p[0], z: p[1], value, dye, state: 'vault', by: null, mesh: m });
  });
}
function takeBag(e, b) {
  b.state = 'carried'; b.by = e; e.bag = b;
  if (e.mesh) { e.mesh.add(b.mesh); b.mesh.position.set(0, 1.05, 0.28); b.mesh.rotation.set(0, Math.PI / 2, 0.25); }
  else b.mesh.parent && b.mesh.parent.remove(b.mesh);
  if (e === me && !SPECTATE) { sfx.pickup(); showMsg(b.dye ? 'BAG — DYE PACK' : 'BAG TAKEN', b.dye ? 'Marked notes: worth far less' : `$${b.value.toLocaleString('en-US')} · get it to the boat`, 2.2, '#d8a948'); }
}
function dropBag(e) {
  const b = e.bag; if (!b) return;
  e.bag = null; b.state = 'floor'; b.by = null; b.x = e.x; b.z = e.z;
  scene.add(b.mesh); b.mesh.position.set(e.x, 0, e.z); b.mesh.rotation.set(0, rr(0, 6), 0);
}
function secureBag(e) {
  const b = e.bag; if (!b) return;
  e.bag = null; b.state = 'secured'; b.by = null; H.secured++; H.value += b.value;
  scene.add(b.mesh); const k = H.secured - 1; b.mesh.position.set(MAP.BOAT.x - 2 + (k % 3) * 0.8, 0.55, MAP.BOAT.z + 5 + Math.floor(k / 3) * 0.5); b.mesh.rotation.set(0, 0.1, 0);
  game.feed.unshift({ t: game.t, sys: true, text: `${e === me ? 'You' : e.name} secured a bag · $${b.value.toLocaleString('en-US')}` }); if (game.feed.length > 5) game.feed.pop();
  if (e === me && !SPECTATE) { sfx.ok(); SK.earn('objective'); }
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'bag', n: H.secured });
  if (SPECTATE && BAGS.every(q => q.state === 'secured' || (q.state !== 'carried' && false))) { /* spectate wraps up in crewAI */ }
}
const lanceObj = { mesh: null, light: null };
function plantLance(e) {
  if (H.lance.state !== 'none') return;
  H.lance.state = 'run'; H.lance.t = 0; H.lance.need = H.alarm === 2 ? LANCE_LOUD : LANCE_QUIET;
  if (!lanceObj.mesh) { lanceObj.mesh = makeLance(); scene.add(lanceObj.mesh); lanceObj.light = new THREE.PointLight(0xff9a40, 0, 7, 2); lanceObj.mesh.add(lanceObj.light); lanceObj.light.position.set(0, 1.05, -0.8); }
  lanceObj.mesh.visible = true; lanceObj.mesh.position.set(MAP.LANCE_SPOT.x - 0.1, 0, MAP.LANCE_SPOT.z); lanceObj.mesh.rotation.set(0, -Math.PI / 2, 0);
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'lance' });
  if (e === me && !SPECTATE) showMsg('THERMAL LANCE RUNNING', `${H.lance.need} s on the time lock — hold the antechamber`, 3, '#d8a948');
}
function updateLance(dt) {
  const L = H.lance; if (L.state !== 'run') { if (lanceObj.light) lanceObj.light.intensity = 0; return; }
  L.jam = ents.some(g => g.team === 1 && g.alive && g.sleepT <= 0 && Math.hypot(g.x - MAP.LANCE_SPOT.x, g.z - MAP.LANCE_SPOT.z) < 2.5);
  if (!L.jam) L.t += dt;
  const tip = lanceObj.mesh.getObjectByName('tip'), tp = tip ? tip.getWorldPosition(new THREE.Vector3()) : V(MAP.LANCE_SPOT.x + 0.6, 1.05, MAP.LANCE_SPOT.z);
  lanceObj.light.intensity = L.jam ? 0 : 5 + Math.random() * 6;
  if (!L.jam) {
    if (rnd() < dt * 30) { const v = V(rr(-2, -0.5), rr(0.5, 2.5), rr(-1.5, 1.5)); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_SPARK, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.position.copy(tp); s.scale.setScalar(0.05); scene.add(s); fx.push({ o: s, life: 0.5, max: 0.5, size: 0.05, grow: 0, v, g: true }); }
    if (rnd() < dt * 6) puff(TEX_DUST, tp.clone().add(V(-0.1, 0.2, 0)), 0.3, 1.2, 2.5, false, V(0, 0.4, 0));
    if ((L.sndT -= dt) <= 0) { L.sndT = 0.16; sfx.lance(SPECTATE ? null : { x: tp.x, z: tp.z }); }
  }
  if (L.t >= L.need) {
    L.state = 'done'; H.anteOff = true; lanceObj.light.intensity = 0;
    sfx.ok(); if (me && !SPECTATE) { SK.earn('objective'); showMsg('STRONGROOM OPEN', 'Antechamber sensors cycled off · take the bags to the boat', 3.4, '#d8a948'); }
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'open' });
  }
}

// ---------- darts + grenades ----------
const projs = [], smokes = [], stuck = [], _smCam = new THREE.Vector3();
const G = 9.8;
function clearNades() {
  for (const s of stuck) scene.remove(s.m); stuck.length = 0;
  for (const p of projs) scene.remove(p.mesh); projs.length = 0;
  for (const s of smokes) for (const sp of s.sprites) scene.remove(sp); smokes.length = 0;
}
function insideBox(x, y, z) {
  for (const b of MAP.AABBS) if (x > b.minX - 0.05 && x < b.maxX + 0.05 && z > b.minZ - 0.05 && z < b.maxZ + 0.05 && y < b.maxY + 0.05) return true;
  return false;
}
function throwNade(e, type, origin, vel) {
  if (!e.nades[type]) return false;
  e.nades[type]--; if (e.gadgets[type] !== undefined) e.gadgets[type] = e.nades[type];
  const mesh = makeNade(type); mesh.position.copy(origin); scene.add(mesh);
  projs.push({ type, p: origin.clone(), v: vel.clone(), t: NADES[type].fuse, owner: e, mesh, spin: V(rr(-9, 9), rr(-9, 9), rr(-9, 9)) });
  if (e === viewOwner() || !SPECTATE) sfx.click();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'throw', nade: type });
  return true;
}
const dartGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6).rotateX(Math.PI / 2), dartMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 });
const tuftGeo = new THREE.ConeGeometry(0.012, 0.04, 8).rotateX(-Math.PI / 2).translate(0, 0, 0.07), tuftMat = new THREE.MeshStandardMaterial({ color: 0xe8b020, roughness: 0.8 });
const _sv = new THREE.Vector3(), _sd = new THREE.Vector3();
function launchShell(e, origin, dir, w) {
  const mesh = new THREE.Group(); mesh.add(new THREE.Mesh(dartGeo, dartMat), new THREE.Mesh(tuftGeo, tuftMat)); mesh.position.copy(origin); scene.add(mesh);
  projs.push({ type: 'gl', kind: 'bolt', p: origin.clone(), v: dir.clone().multiplyScalar(w.proj.v), t: 3, owner: e, mesh, w });
}
function updateShell(pr, dt) {
  const p = pr.p, v = pr.v, h = dt / 3, g = G * (pr.w.proj.g ?? 1); let hit = false, he = null;
  for (let k = 0; k < 3 && !hit; k++) {
    v.y -= g * h;
    const sp = v.length(), step = sp * h; _sd.copy(v).divideScalar(sp);
    let tHit = MAP.rayMap(p.x, p.y, p.z, _sd.x, _sd.y, _sd.z, step);
    he = hitEnts(pr.owner, p, _sd, tHit); if (he.ent) tHit = he.t;
    if (tHit < step) { p.addScaledVector(_sd, tHit); hit = true; } else p.addScaledVector(_sd, step);
  }
  pr.mesh.position.copy(p); pr.mesh.lookAt(_sv.copy(p).add(v)); pr.mesh.rotateY(Math.PI);
  pr.t -= dt;
  if (hit && he && he.ent) {
    damage(he.ent, pr.owner, pr.w.dmg, he.part, pr.w);
    if (pr.owner.isPlayer && !SPECTATE) { sfx.hit(); hitMarker(he.part === 'head'); }
    return true;
  }
  if (hit) { sfx.thunk({ x: p.x, z: p.z }); stuck.push({ m: pr.mesh, t: 10 }); if (stuck.length > 16) scene.remove(stuck.shift().m); pr.stuck = true; noiseAt(p.x, p.z, 3.5, false, pr.owner); return true; }
  return pr.t <= 0;
}
function lobVel(from, tx, tz, th) {
  const dx = tx - from.x, dz = tz - from.z, d = Math.max(1, Math.hypot(dx, dz));
  const v = Math.min(17, Math.sqrt(d * G / Math.sin(2 * th)) * 0.97);
  return V(dx / d * v * Math.cos(th), v * Math.sin(th), dz / d * v * Math.cos(th));
}
function updateProjs(dt) {
  for (let i = stuck.length - 1; i >= 0; i--) if ((stuck[i].t -= dt) <= 0) { scene.remove(stuck[i].m); stuck.splice(i, 1); }
  for (let i = projs.length - 1; i >= 0; i--) {
    const pr = projs[i], p = pr.p, v = pr.v;
    if (pr.type === 'gl') { if (updateShell(pr, dt)) { if (!pr.stuck) scene.remove(pr.mesh); projs.splice(i, 1); } continue; }
    const sub = 3, h = dt / sub;
    for (let k = 0; k < sub; k++) {
      v.y -= G * h;
      const nx = p.x + v.x * h, ny = p.y + v.y * h, nz = p.z + v.z * h;
      if (insideBox(nx, p.y, p.z)) { v.x *= -0.45; v.z *= 0.8; } else p.x = nx;
      if (insideBox(p.x, p.y, nz)) { v.z *= -0.45; v.x *= 0.8; } else p.z = nz;
      if (ny < 0.05) { p.y = 0.05; if (v.y < -1.2) { v.y *= -0.38; v.x *= 0.62; v.z *= 0.62; } else { v.y = 0; v.x *= 0.9; v.z *= 0.9; } }
      else if (insideBox(p.x, ny, p.z)) { if (v.y < 0) { v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; } else v.y = 0; }
      else p.y = ny;
    }
    pr.mesh.position.copy(p);
    if (v.lengthSq() > 0.05) { pr.mesh.rotation.x += pr.spin.x * dt; pr.mesh.rotation.y += pr.spin.y * dt; pr.mesh.rotation.z += pr.spin.z * dt; }
    pr.t -= dt;
    if (pr.t <= 0 || p.y < -20) { if (p.y > -5) detonateNade(pr); scene.remove(pr.mesh); projs.splice(i, 1); }
  }
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i]; s.age += dt;
    s.r = Math.min(s.R, s.R * Math.min(1, s.age / 1.4)) * (s.age > s.life - 2 ? Math.max(0, (s.life - s.age) / 2) : 1);
    for (const sp of s.sprites) {
      const k = Math.min(1, s.age / 1.4);
      sp.position.set(s.x + sp.userData.o.x * k + Math.sin(s.age * 0.4 + sp.userData.ph) * 0.25, sp.userData.o.y * (0.4 + 0.6 * k), s.z + sp.userData.o.z * k + Math.cos(s.age * 0.33 + sp.userData.ph) * 0.25);
      sp.scale.setScalar(sp.userData.size * (0.5 + 0.5 * k));
      let op = sp.userData.op * (s.age > s.life - 2 ? Math.max(0, (s.life - s.age) / 2) : 1);
      if (SPECTATE) { camera.getWorldPosition(_smCam); op *= clamp((sp.position.distanceTo(_smCam) - 1.2) / 4.5, 0.08, 1); }
      sp.material.opacity = op; sp.material.rotation += dt * sp.userData.rs;
    }
    if (s.age >= s.life) { for (const sp of s.sprites) scene.remove(sp); smokes.splice(i, 1); }
  }
}
function detonateNade(pr) {
  const p = pr.p.clone(); p.y = Math.max(p.y, 0.15);
  const camD = +camWorld().distanceTo(p).toFixed(1);
  if (pr.type === 'flash') {
    puff(TEX_FLASH, p.clone().setY(p.y + 0.3), 3.2, 0.25, 1.5, true);
    muzzleLight.color.set(0xfff4e0); muzzleLight.position.copy(p).setY(p.y + 0.5); muzzleLight.intensity = 60;
    sfx.flash(SPECTATE ? null : { x: p.x, z: p.z });
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'flash', d: camD });
    const src = p.clone().setY(p.y + 0.3);
    for (const e of ents) {
      if (!e.alive) continue;
      const eye = V(e.x, eyeY(e), e.z), d = eye.distanceTo(src); if (d > 24) continue;
      if (!MAP.lineClear(src, eye) || smokeBlocks(src, eye)) continue;
      let yaw = e.yaw, pitch = e.pitch;
      if (e.isPlayer && !SPECTATE) { const q = new THREE.Quaternion(); camera.getWorldQuaternion(q); const eu = new THREE.Euler().setFromQuaternion(q, 'YXZ'); yaw = eu.y; pitch = eu.x; }
      const facing = dirFrom(yaw, pitch).dot(src.clone().sub(eye).normalize());
      const k = (facing > 0.5 ? 1 : facing > 0 ? 0.55 : 0.18) * clamp(1.15 - d / 24, 0, 1);
      e.blind = Math.max(e.blind, 3.4 * k);
      if (!e.isPlayer || SPECTATE) { e.target = null; e.seeT = 0; }
    }
    noiseAt(p.x, p.z, 25, true, pr.owner);
  } else if (pr.type === 'smoke') {
    sfx.smoke(SPECTATE ? null : { x: p.x, z: p.z });
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'smoke', d: camD });
    const s = { x: p.x, z: p.z, R: 3.3, r: 0, age: 0, life: 15, sprites: [] };
    for (let i = 0; i < 22; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_SMOKE, transparent: true, depthWrite: false, color: new THREE.Color().setHSL(0.6, 0.05, 0.55 + rnd() * 0.12), rotation: rnd() * 6 }));
      const a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * 2.3;
      sp.userData = { o: V(Math.cos(a) * rad, 0.5 + rnd() * 2.4, Math.sin(a) * rad), size: 2.6 + rnd() * 1.6, op: 0.82 + rnd() * 0.18, ph: rnd() * 6, rs: rr(-0.15, 0.15) };
      sp.renderOrder = 3; scene.add(sp); s.sprites.push(sp);
    }
    smokes.push(s);
  }
}
function smokeBlocks(a, b) {
  for (const s of smokes) {
    if (s.r < 0.6) continue;
    const cx = s.x, cy = 1.4, cz = s.z;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((cx - a.x) * dx + (cy - a.y) * dy + (cz - a.z) * dz) / L2, 0, 1);
    const px = a.x + dx * t - cx, py = (a.y + dy * t - cy) * 0.7, pz = a.z + dz * t - cz;
    if (px * px + py * py + pz * pz < (s.r * 0.88) ** 2) return true;
  }
  return false;
}
// gadgets that are not thrown: aim at a camera (loop tag) or a laser line (prism)
function useGadget(e, kind, o, d) {
  if (!(e.gadgets[kind] > 0)) return false;
  if (kind === 'loop') {
    let best = null, bs = 0.12;
    for (const c of CAMS) { const to = V(c.x, c.y - 0.15, c.z).sub(o), L = to.length(); if (L > 22) continue; const a = to.normalize().angleTo(d); if (a < bs && MAP.lineClear(o, V(c.x, c.y - 0.15, c.z).addScaledVector(to, -0.3))) { bs = a; best = c; } }
    if (!best) { if (e === me) { sfx.denied(); showMsg('NO CAMERA', 'Aim the loop tag at a camera within 20 m', 1.6, '#9aa7b8'); } return false; }
    best.loopT = 30; best.meter = 0; e.gadgets.loop--;
    puff(TEX_BLUE, V(best.x, best.y - 0.15, best.z), 0.5, 0.5, 1.5, true); sfx.ok({ x: best.x, z: best.z });
    if (e === me && !SPECTATE) showMsg('CAMERA LOOPED', `${best.id} shows a frozen frame for 30 s`, 2, '#6fb7ff');
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'gadget', kind });
    return true;
  }
  if (kind === 'prism') {
    let best = null, bd = 7;
    for (const l of LZ) { const z = clamp(o.z + d.z * Math.abs((l.x - o.x) / (d.x || 1e-6)), l.z0, l.z1), dd = Math.hypot(l.x - o.x, z - o.z); if (Math.sign(l.x - o.x) === Math.sign(d.x) && dd < bd) { bd = dd; best = l; } }
    if (!best) { if (e === me) { sfx.denied(); showMsg('NO LASER LINE', 'Face a laser line within 6 m', 1.6, '#9aa7b8'); } return false; }
    best.prismT = 20; e.gadgets.prism--;
    for (const b of best.beams) puff(TEX_RED, b.position.clone(), 0.4, 0.4, 1.5, true);
    sfx.ok(); if (e === me && !SPECTATE) showMsg('PRISM SET', `Line ${best.id} bent aside for 20 s`, 2, '#d8a948');
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'gadget', kind });
    return true;
  }
  e.nades[kind] = e.gadgets[kind];
  return throwNade(e, kind, o, d.clone().multiplyScalar(13).add(V(0, 1.2, 0)));
}

// ---------- interactions (hold Use) ----------
// each: { x, z, r, label, time, ok, run(e) } — ok=false shows the label as a hint without letting it run
function interactables(e) {
  const out = [], near = (x, z, r) => Math.hypot(e.x - x, e.z - z) < r;
  for (const it of ITEMS) if (!it.taken && near(it.x, it.z, 1.6)) out.push({ x: it.x, z: it.z, label: { card: 'Take the keycard', code: 'Take the sticky note', blueprint: 'Take the floor survey' }[it.kind], time: 0.4, ok: true, run: () => takeItem(e, it) });
  for (const g of ents) {
    if (g.team !== 1 || g.alive || !near(g.x, g.z, 1.7)) continue;
    if (g.radioDue > 0) out.push({ x: g.x, z: g.z, label: `Answer ${g.name}'s radio`, time: 1.1, ok: true, pri: 2, run: () => { g.radioDue = 0; g.radioT = -1; g.icon && (g.icon.visible = false); if (e === me && !SPECTATE) showMsg('ALL CLEAR', 'Check-in answered', 1.8, '#d8a948'); sfx.click(); } });
    if (g.items.includes('card') && !H.items.card) out.push({ x: g.x, z: g.z, label: `Take ${g.name}'s keycard`, time: 0.6, ok: true, run: () => { H.items.card = true; g.items = g.items.filter(i => i !== 'card'); gotItem(e, 'KEYCARD', 'Opens the staff doors'); } });
    if (g.kind === 'manager' && !H.items.badge) out.push({ x: g.x, z: g.z, label: "Take the manager's ID badge", time: 0.8, ok: true, run: () => { H.items.badge = true; gotItem(e, 'ID BADGE', 'The vault grille reader accepts it'); } });
  }
  for (const c of ents) if (c.team === 0 && !c.alive && c !== e && c.downT > 0 && near(c.x, c.z, 1.6)) out.push({ x: c.x, z: c.z, label: `Revive ${c === me ? 'yourself' : c.name}`, time: 3, ok: true, pri: 3, run: () => revive(c) });
  for (const d of Object.values(MAP.DOOR_STATE)) {
    if (!near(d.x, d.z, 1.9)) continue;
    if (d.lock === 'shutter' && !d.cut) { out.push({ x: d.x, z: d.z, label: 'Cut the security shutter', time: 6, ok: true, run: () => { d.cut = true; d.unlocked = true; d.keep = true; sfx.ok(); } }); continue; }
    if (d.unlocked || d.lock === 'none' || d.lock === 'front' || d.lock === 'timelock') continue;
    const need = { card: ['card', 'Swipe the keycard', 'Keycard needed'], keypad: ['code', `Enter code ${H.code}`, 'Code needed — find the sticky note'], palm: ['badge', 'Present the ID badge', "Needs the manager's ID badge"] }[d.lock];
    if (!need) continue;
    const has = H.items[need[0]];
    out.push({ x: d.x, z: d.z, label: has ? need[1] : need[2], time: d.lock === 'palm' ? 1.4 : d.lock === 'keypad' ? 1.2 : 0.7, ok: has, run: () => { d.unlocked = true; d.keep = d.lock === 'palm'; sfx.ok({ x: d.x, z: d.z }); } });
  }
  const P = MAP.PANELS;
  if (!H.camsOff && near(P.cams.x, P.cams.z, 1.7)) out.push({ x: P.cams.x, z: P.cams.z, label: 'Switch the camera system off', time: 2.4, ok: true, run: () => { H.camsOff = true; sfx.ok(); if (e === me && !SPECTATE) showMsg('CAMERAS OFF', 'Every camera in the building is dark', 2.4, '#d8a948'); } });
  if (H.alarm === 1 && near(P.alarm.x, P.alarm.z, 1.7)) out.push({ x: P.alarm.x, z: P.alarm.z, label: 'Reset the alarm', time: 1.8, ok: true, pri: 4, run: () => resetAlarm(e) });
  if (H.lance.state === 'none' && near(MAP.LANCE_SPOT.x, MAP.LANCE_SPOT.z, 1.5)) out.push({ x: MAP.LANCE_SPOT.x, z: MAP.LANCE_SPOT.z, label: 'Set up the thermal lance', time: 2, ok: true, run: () => plantLance(e) });
  if (!e.bag) for (const b of BAGS) if ((b.state === 'vault' || b.state === 'floor') && (b.state === 'floor' || H.lance.state === 'done') && near(b.x, b.z, 1.3)) { out.push({ x: b.x, z: b.z, label: b.dye ? 'Take bag (dye pack)' : `Take bag · $${b.value.toLocaleString('en-US')}`, time: 0.7, ok: true, run: () => takeBag(e, b) }); break; }
  if (near(MAP.BOAT.x, MAP.BOAT.z, MAP.BOAT.r) && e === me) out.push({ x: MAP.BOAT.x, z: MAP.BOAT.z, label: H.secured ? `Leave in the boat · ${H.secured} bag${H.secured > 1 ? 's' : ''}` : 'Secure at least one bag first', time: 1, ok: H.secured > 0, pri: -1, run: () => endJob(true, 'The boat pulls away into the rain') });
  return out;
}
function bestInteract(e) {
  let best = null, bs = -1e9;
  for (const it of interactables(e)) { const sc = (it.pri || 0) * 10 + (it.ok ? 5 : 0) - Math.hypot(e.x - it.x, e.z - it.z); if (sc > bs) { bs = sc; best = it; } }
  return best;
}
function takeItem(e, it) {
  it.taken = true; scene.remove(it.mesh);
  if (it.kind === 'card') { H.items.card = true; gotItem(e, 'KEYCARD', 'Opens the staff doors'); }
  else if (it.kind === 'code') { H.items.code = true; gotItem(e, `CODE ${H.code}`, 'For the security office keypad'); }
  else { H.items.blueprint = true; gotItem(e, 'FLOOR SURVEY', 'The safe tiles of the pressure floor are marked in brass'); }
}
function gotItem(e, title, sub) { sfx.pickup(); if (e === me && !SPECTATE) showMsg(title, sub, 2.4, '#d8a948'); }
// running an interaction: the actor keeps still; leaving the spot or letting go cancels it
function actUpdate(e, dt, holding) {
  if (!e.act) return;
  if (!holding || !e.alive || Math.hypot(e.x - e.act.x, e.z - e.act.z) > 2.2) { e.act = null; e.actT = 0; return; }
  e.actT += dt;
  if (e.actT >= e.act.time) { const a = e.act; e.act = null; e.actT = 0; a.run(e); }
}

// ---------- security staff: guards, the night manager, the response team ----------
const TRANQ_W = WEAPONS.tranq;
function npcUpdate(g, dt) {
  if (!g.alive) return;
  if (g.sleepT > 0) {   // tranquilized: staggers, then drops
    g.sleepT -= dt; g.vx = g.vz = 0; g.icon && (g.icon.visible = true, g.icon.material.map = ICON_TEX.sleep);
    if (g.sleepT <= 0) knockOut(g, g.sleepBy || null, TRANQ_W);
    animateSoldier(g, dt); return;
  }
  g.stun = Math.max(0, g.stun - dt * 6);
  if (g.radioing >= 0) { g.radioing -= dt; if (g.radioing < 0 && g.alive) raiseAlarm(`${g.name} radioed it in`); }
  const w = g.gun ? WEAPONS[g.gun.key] : null;
  const eye = V(g.x, 1.64, g.z), crew = ents.filter(e => e.team === 0 && e.alive);
  g.think -= dt;
  if (g.think <= 0 && game.state === 'live') {
    const tick = 0.12 + rnd() * 0.04; g.think = tick;
    let best = null, bd = 1e9;
    const alert = g.state === 'alert';
    for (const o of crew) {
      const dx = o.x - g.x, dz = o.z - g.z, d = Math.hypot(dx, dz);
      const range = (o.crouch ? 9 : 16) * (alert ? 1.8 : 1) * (diff === DIFF.hard ? 1.15 : 1);
      if (d > range) continue;
      if (Math.abs(angDiff(g.yaw, yawTo(dx, dz))) > (alert ? 1.4 : 1.05) && d > 2) continue;
      const vr = isVRme(o), head = V(vr ? camWorld().x : o.x, eyeY(o), vr ? camWorld().z : o.z), chest = V(o.x, o.crouch ? 0.8 : 1.15, o.z);
      if (((MAP.lineClear(eye, head) && !smokeBlocks(eye, head)) || (MAP.lineClear(eye, chest) && !smokeBlocks(eye, chest))) && d < bd) { best = o; bd = d; }
    }
    if (g.blind > 0.5) best = null;
    if (!alert && g.kind !== 'resp') {
      if (best) {
        g.sus += tick * diff.sus * (bd < 3 ? 6 : 1.9 * (1.3 - bd / 16)) * (best.crouch ? 0.7 : 1) * (Math.hypot(best.vx, best.vz) > 3 ? 1.4 : 1);
        g.lastSeen = { x: best.x, z: best.z, t: game.t };
        if (g.sus >= 1) alertGuard(g, best.x, best.z, best);
        else if (g.sus > 0.25 && g.state !== 'search') { if (g.state !== 'suspect') { g.state = 'suspect'; g.suspT = 0; sfx.sus(SPECTATE ? null : { x: g.x, z: g.z }); } }
      } else if (g.state === 'suspect' || g.state === 'patrol' || g.state === 'idle') { g.sus = Math.max(0, g.sus - tick * 0.12); if (g.state === 'suspect' && g.sus < 0.15) g.state = g.post ? 'idle' : 'patrol'; }
      // a body on the floor puts any guard on alert
      for (const b of ents) {
        if (b.team !== 1 || b.alive || b.found || b.kind === 'resp') continue;
        const dx = b.x - g.x, dz = b.z - g.z, d = Math.hypot(dx, dz);
        if (d > 12 || (Math.abs(angDiff(g.yaw, yawTo(dx, dz))) > 1.05 && d > 2)) continue;
        if (!MAP.lineClear(eye, V(b.x, 0.35, b.z))) continue;
        b.found = true; alertGuard(g, b.x, b.z); g.foundBody = true; break;
      }
    }
    if (g.state === 'alert') { if (best !== g.target) { g.target = best; g.seeT = 0; } if (best) g.lastSeen = { x: best.x, z: best.z, t: game.t }; }
    else g.target = null;
    if (g.kind === 'resp' && (g.commT = (g.commT || 0) - tick) <= 0) { g.commT = 3; const c = nearestOf(g, crew); if (c && !best) g.lastSeen = { x: c.x, z: c.z, t: game.t }; }
    if (g.kind === 'resp') botNades(g);
  }
  // icon over the head
  if (g.icon) {
    const show = g.radioing >= 0 ? 'radio' : g.state === 'alert' ? 'alert' : g.sus > 0.12 ? 'sus' : null;
    g.icon.visible = !!show && g.kind !== 'resp' && H.alarm < 2;
    if (show) { g.icon.material.map = ICON_TEX[show]; g.icon.scale.setScalar(show === 'sus' ? 0.2 + 0.2 * g.sus : 0.36); }
  }
  g.cd -= dt; g.recoil = Math.max(0, g.recoil - dt * 0.12);
  if (w && g.reload > 0) { g.reload -= dt; if (g.reload <= 0) { const need = w.mag - g.gun.mag, take = Math.min(need, g.gun.reserve); g.gun.mag += take; g.gun.reserve -= take; } }
  g.vx = g.vz = 0;
  if (g.kind === 'manager') { managerUpdate(g, dt); animateSoldier(g, dt); return; }
  const t = g.target && g.target.alive ? g.target : null;
  let moveTo = null, speed = 1.35;
  if (g.state === 'alert') {
    speed = 3.9 * (w ? w.speed : 1);
    if (t) combat(g, t, dt, w, eye);
    else {
      g.aimHead = undefined;
      if (g.gun && g.gun.mag < w.mag * 0.4) startReload(g);
      if (g.lastSeen) { moveTo = { x: g.lastSeen.x + g.offset[0] * (g.kind === 'resp' ? 2 : 0.5), z: g.lastSeen.z + g.offset[1] * (g.kind === 'resp' ? 2 : 0.5) }; if (Math.hypot(moveTo.x - g.x, moveTo.z - g.z) < 1.4) { if (g.kind !== 'resp') { g.alertIdle = (g.alertIdle || 0) + dt; if (g.alertIdle > 14 && H.alarm === 0) { g.state = 'search'; g.searchT = 6; g.sus = 0.6; g.alertIdle = 0; } } moveTo = null; } }
      if (g.yawHint !== undefined) { g.yaw += clamp(angDiff(g.yaw, g.yawHint), -6 * dt, 6 * dt); if (Math.abs(angDiff(g.yaw, g.yawHint)) < 0.05) g.yawHint = undefined; }
    }
  } else if (g.state === 'suspect') {
    g.suspT += dt;
    if (g.lastSeen) g.yaw += clamp(angDiff(g.yaw, yawTo(g.lastSeen.x - g.x, g.lastSeen.z - g.z)), -2.5 * dt, 2.5 * dt);
    if (g.suspT > 1.4 && g.sus > 0.4) { g.state = 'search'; g.searchT = 7; g.path = null; }
  } else if (g.state === 'search') {
    speed = 1.9;
    if (g.lastSeen && Math.hypot(g.lastSeen.x - g.x, g.lastSeen.z - g.z) > 1.2) moveTo = { x: g.lastSeen.x, z: g.lastSeen.z };
    else { g.searchT -= dt; g.yaw += dt * 1.4 * Math.sin(game.t * 0.9 + g.x); if (g.searchT <= 0) { g.state = g.post ? 'idle' : 'patrol'; g.sus = 0; g.lastSeen = null; } }
  } else if (g.post) {   // a post: stands, glancing left and right
    moveTo = Math.hypot(g.post[0] - g.x, g.post[1] - g.z) > 0.6 ? { x: g.post[0], z: g.post[1] } : null;
    if (!moveTo) g.yaw += clamp(angDiff(g.yaw, g.postYaw + 0.55 * Math.sin(game.t * 0.35 + g.x)), -1.5 * dt, 1.5 * dt);
  } else if (g.route) {
    const p = g.route[g.ri];
    if (Math.hypot(p[0] - g.x, p[1] - g.z) < 0.5) { g.waitT = (g.waitT || 0) + dt; g.yaw += dt * 0.6 * Math.sin(game.t * 0.7 + g.x); if (g.waitT > g.pause) { g.waitT = 0; g.ri = (g.ri + 1) % g.route.length; } }
    else moveTo = { x: p[0], z: p[1] };
  }
  if (moveTo && !t) followPath(g, moveTo.x, moveTo.z, speed, dt, true);
  animateSoldier(g, dt);
}
function managerUpdate(g, dt) {   // the night manager does not fight: when alarmed he calls it in and ducks behind the desk
  if (g.state === 'alert') { g.crouch = true; if (g.lastSeen) g.yaw += clamp(angDiff(g.yaw, yawTo(g.lastSeen.x - g.x, g.lastSeen.z - g.z)), -3 * dt, 3 * dt); }
  else if (g.state === 'suspect' && g.lastSeen) g.yaw += clamp(angDiff(g.yaw, yawTo(g.lastSeen.x - g.x, g.lastSeen.z - g.z)), -2 * dt, 2 * dt);
  else if (g.state === 'search') g.state = 'suspect';
}
// shared firefight logic (guards, responders, crew)
function combat(b, t, dt, w, eye) {
  b.seeT += dt;
  const vr = isVRme(t), oy = eyeY(t), aimHead = (b.aimHead ??= rnd() < diff.head * (b.kind === 'crew' ? 1.3 : 1));
  const tx = vr ? camWorld().x : t.x, tz = vr ? camWorld().z : t.z, ay = aimHead ? oy : (t.crouch ? 0.8 : 1.15);
  const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz);
  const wantYaw = yawTo(dx, dz), wantPitch = Math.atan2(ay - eyeY(b), dist);
  const turn = diff.turn * (b.kind === 'crew' ? 1.2 : 1), dy = angDiff(b.yaw, wantYaw), dp = wantPitch - b.pitch, step = turn * dt;
  b.yaw += clamp(dy, -step, step); b.pitch += clamp(dp, -step, step);
  let move = null;
  b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = rr(0.5, 1.3); b.strafe = rnd() < 0.5 ? -1 : (rnd() < 0.3 ? 0 : 1); }
  if (w.cls !== 'dmr' && b.strafe && !b.bag && b.kind !== 'crew') { const sx = Math.cos(b.yaw) * b.strafe, sz = -Math.sin(b.yaw) * b.strafe; move = { x: b.x + sx, z: b.z + sz }; }
  if (w.range && dist > w.range * 0.85) move = { x: tx, z: tz };   // stunner: close in
  if (b.gun.mag === 0) startReload(b);
  const aligned = Math.abs(dy) < 0.06 && Math.abs(dp) < 0.06;
  if (b.seeT > diff.react * (b.kind === 'crew' ? 0.8 : 1) && aligned && b.reload <= 0 && !(w.range && dist > w.range)) {
    if (b.burstPause > 0) b.burstPause -= dt;
    else if (b.cd <= 0 && fire(b, eye, dirFrom(b.yaw, b.pitch))) {
      if (!w.auto) b.cd += w.rate * rr(0.6, 1.4);
      if (w.auto && ++b.burst >= (dist > 18 ? 3 : 6)) { b.burst = 0; b.burstPause = rr(0.18, 0.4); b.aimHead = undefined; }
      if (w.sleep || w.cls === 'stun') b.seeT = -0.4;   // a dart is out: wait to see it land
    }
  }
  if (move) stepToward(b, move.x, move.z, (w.range ? 3.6 : 1.8) * w.speed, dt);
}
function botNades(b) {
  if (b.cd > 0.3 || b.reload > 0 || b.target || b.blind > 0.3 || !b.lastSeen || game.t - b.lastSeen.t > 2.5) return;
  const d = Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z), eye = V(b.x, 1.6, b.z);
  const type = b.nades.flash && d > 6 && d < 15 && rnd() < 0.2 ? 'flash' : b.nades.smoke && d > 8 && d < 22 && rnd() < 0.1 ? 'smoke' : null;
  if (!type) return;
  const tx = b.lastSeen.x, tz = b.lastSeen.z, th = MAP.lineClear(eye, V(tx, 1.2, tz)) ? 0.6 : 0.95;
  b.yaw = yawTo(tx - b.x, tz - b.z);
  const o = eye.clone().add(dirFrom(b.yaw, 0).multiplyScalar(0.4));
  if (throwNade(b, type, o, lobVel(o, tx, tz, th))) b.cd = 0.7;
}

// ---------- the crew (bots) ----------
const HALL_WAIT = [[15.6, -3.2], [15.6, 3.4], [14.2, 6.2], [13.8, -5.6]];
const BOAT_SPOTS = [[35, 39.5], [37.5, 39.8], [40, 39.5], [38.5, 37.6]];
const D6_IN = [16.6, 15];
let leaderPlan = [], leaderStep = 0;
function buildLeaderPlan() {
  const fp = floorRoute();
  leaderPlan = [
    { to: [-29.5, 0.2] }, { to: [-24, -4] }, { to: [-19.4, -9.5], door: 'D1' }, { to: [-12, -9.6] },
    { to: [4.4, -9.4], door: 'D4' }, { to: [4.4, -6.4] }, { to: [12, -1.5] }, { to: [16.7, 0], door: 'D5' },
    { to: [19.6, 0], crouch: true }, { to: [22.5, 0], crouch: true }, { wait: 'L2', crouch: true }, { to: [24.7, 0], crouch: true },
    { gadget: 'prism', crouch: true }, { to: [26.3, fp[0][1]], crouch: true }, ...fp.map(p => ({ to: p, crouch: true, exact: true })),
    { act: 'lance' }, { hold: true },
  ];
  leaderStep = 0;
}
// the safe tiles in walking order (antechamber side → strongroom door), as world points
function floorRoute() {
  const safe = floorSafe, start = [];
  for (let r = 0; r < FL.rows; r++) if (safe[0][r]) start.push([0, r]);
  const prev = new Map(), key = (c, r) => c * 10 + r, q = [...start]; for (const s of start) prev.set(key(...s), null);
  let end = null;
  while (q.length) {
    const [c, r] = q.shift();
    if (c === FL.cols - 1 && (r === 2 || r === 3)) { end = [c, r]; break; }
    for (const [dc, dr] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) { const nc = c + dc, nr = r + dr; if (nc < 0 || nc >= FL.cols || nr < 0 || nr >= FL.rows || !safe[nc][nr] || prev.has(key(nc, nr))) continue; prev.set(key(nc, nr), [c, r]); q.push([nc, nr]); }
  }
  const path = []; for (let p = end; p; p = prev.get(key(...p))) path.unshift(p);
  return path.map(([c, r]) => [FL.x0 + (c + 0.5) * FL.tile, FL.z0 + (r + 0.5) * FL.tile]);
}
// crew bots cross a live pressure floor on the safe tiles only (the leader's plan does the same)
function floorDetour(b, goal) {
  if (H.alarm >= 2 || H.anteOff) return null;
  const xL = FL.x0, xR = FL.x0 + FL.cols * FL.tile;
  if ((b.x < xL - 0.3 && goal.x < xL - 0.3) || (b.x > xR + 0.3 && goal.x > xR + 0.3)) return null;
  let route = floorRoute(); if (!route.length) return null;
  if (goal.x < b.x) route = route.slice().reverse();
  const cur = tileAt(b.x, b.z);
  if (!cur) return Math.hypot(route[0][0] - b.x, route[0][1] - b.z) > 0.2 && ((goal.x > b.x) === (b.x < xL)) ? route[0] : null;
  const i = route.findIndex(p => { const t = tileAt(p[0], p[1]); return t.c === cur.c && t.r === cur.r; });
  if (i < 0) return route[0];
  const nx = route[i + 1]; if (!nx) return Math.hypot(route[i][0] - b.x, route[i][1] - b.z) > 0.2 ? route[i] : null;
  return Math.hypot(route[i][0] - b.x, route[i][1] - b.z) > 0.25 ? route[i] : nx;
}
function crewUpdate(b, dt) {
  if (!b.alive) return;
  const leader = SPECTATE ? ents.find(e => e.team === 0 && e.alive) : me;
  const isLeader = SPECTATE && b === leader;
  const loud = H.alarm > 0;
  const eye = V(b.x, eyeY(b), b.z);
  b.think -= dt;
  if (b.think <= 0) {   // perception
    b.think = 0.12 + rnd() * 0.04;
    let best = null, bd = 1e9;
    for (const o of enemiesOf(b)) {
      if (o.sleepT > 0) continue;   // already darted
      const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz);
      if (d > (loud ? 40 : 16)) continue;
      if (!loud && Math.abs(angDiff(b.yaw, yawTo(dx, dz))) > 1.3 && d > 4) continue;   // once it is loud the crew watch every direction
      const engage = loud || o.kind === 'resp' || o.state === 'alert' || o.sus > 0.22 || (SPECTATE && d < 10) || (b.engageAll && d < 14);
      if (!engage) continue;
      const head = V(o.x, 1.62, o.z), chest = V(o.x, 1.15, o.z);
      if (((MAP.lineClear(eye, head) && !smokeBlocks(eye, head)) || (MAP.lineClear(eye, chest) && !smokeBlocks(eye, chest))) && d < bd) { best = o; bd = d; }
    }
    if (b.blind > 0.5) best = null;
    if (best !== b.target) { b.target = best; b.seeT = 0; }
    // weapon: quiet slot while it is quiet, the primary once it is loud
    const w0 = WEAPONS[b.guns[0].key], want = loud ? 0 : (w0.quiet || w0.sleep ? 0 : 1);
    if (b.slot !== want && b.reload <= 0 && b.guns[want]) equip(b, want);
  }
  b.cd -= dt; b.recoil = Math.max(0, b.recoil - dt * 0.12);
  const w = WEAPONS[b.gun.key];
  if (b.reload > 0) { b.reload -= dt; if (b.reload <= 0) { const need = w.mag - b.gun.mag, take = Math.min(need, b.gun.reserve); b.gun.mag += take; b.gun.reserve -= take; } }
  b.vx = b.vz = 0;
  const t = b.target && b.target.alive ? b.target : null;
  if (b.act) {   // busy with an interaction
    if (t && loud) { b.act = null; b.actT = 0; } else { actUpdate(b, dt, true); animateSoldier(b, dt); return; }
  }
  if (t) { b.crouch = b.crouch && !loud; combat(b, t, dt, w, eye); animateSoldier(b, dt); return; }
  b.aimHead = undefined;
  if (b.gun.mag < w.mag * 0.4) startReload(b);
  let goal = null, speed = loud ? 3.9 : 2.3, crouch = !loud && (b.crouchHint || (leader && leader.crouch)), doAct = null;
  // duties, most urgent first: revive, answer radios, cut the shutter, carry bags, reset the alarm
  const downed = ents.find(c => c.team === 0 && !c.alive && c.downT > 0 && Math.hypot(c.x - b.x, c.z - b.z) < 30);
  const radio = !loud && ents.find(g => g.team === 1 && !g.alive && g.radioDue > 0 && Math.hypot(g.x - b.x, g.z - b.z) < 26);
  const myBag = b.bag, D6 = MAP.DOOR_STATE.D6;
  const freeBag = H.lance.state === 'done' && !myBag ? BAGS.filter(q => (q.state === 'vault' || q.state === 'floor') && (!q.claim || q.claim === b || !q.claim.alive)).sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0] : null;
  const P = MAP.PANELS.alarm, crewBots = ents.filter(c => c.team === 0 && c.alive && (!c.isPlayer || SPECTATE));
  const resetter = H.alarm === 1 && nearestOf(P, crewBots) === b && Math.hypot(P.x - b.x, P.z - b.z) < (H.alarmT - 2) * 3.6;
  if (downed) { goal = { x: downed.x, z: downed.z }; doAct = 'Revive'; speed = 3.9; }
  else if (resetter) { goal = { x: P.x + 0.6, z: P.z }; doAct = 'Reset'; speed = 4.2; crouch = false; }
  else if (radio) { goal = { x: radio.x, z: radio.z }; doAct = 'Answer'; speed = 3.4; }
  else if (myBag) {
    if (D6.lock === 'shutter' && !D6.cut) { goal = { x: D6_IN[0], z: D6_IN[1] }; doAct = 'Cut'; }
    else if (!D6.unlocked && D6.lock !== 'shutter' && b.x < D6.x - 0.2) { goal = { x: D6_IN[0], z: D6_IN[1] }; if (Math.hypot(D6_IN[0] - b.x, D6_IN[1] - b.z) < 0.8) { const it = interactables(b).find(q => q.ok && q.x === D6.x && q.z === D6.z); if (it) { b.act = it; b.actT = 0; } else if (SPECTATE) D6.unlocked = true; } }
    else { const s = BOAT_SPOTS[ents.indexOf(b) % BOAT_SPOTS.length]; goal = { x: s[0], z: s[1] }; }
    speed *= 0.8;
  } else if (freeBag) { freeBag.claim = b; goal = { x: freeBag.x, z: freeBag.z }; doAct = 'Take bag'; }
  else if (isLeader) {
    const r = leaderUpdate(b, dt); if (r === 'busy') { animateSoldier(b, dt); return; } goal = r; crouch = !loud && !!(leaderPlan[leaderStep] || {}).crouch;
  } else if (H.lance.state === 'done' && BAGS.every(q => q.state === 'secured' || q.state === 'carried')) {
    if (D6.lock === 'shutter' && !D6.cut) { goal = { x: D6_IN[0], z: D6_IN[1] }; doAct = 'Cut'; }
    else if (!D6.unlocked && D6.lock !== 'shutter' && b.x < D6.x - 0.2) { goal = { x: D6_IN[0], z: D6_IN[1] }; if (Math.hypot(D6_IN[0] - b.x, D6_IN[1] - b.z) < 0.8) { const it = interactables(b).find(q => q.ok && q.x === D6.x && q.z === D6.z); if (it) { b.act = it; b.actT = 0; } else if (SPECTATE) D6.unlocked = true; } }
    else { const s = BOAT_SPOTS[ents.indexOf(b) % BOAT_SPOTS.length]; goal = { x: s[0], z: s[1] }; }
  } else if (leader && leader !== b) {
    const lr = MAP.roomAt(leader.x, leader.z), inAnte = lr && (lr.id === 'ante' || lr.id === 'vault');
    const idx = ents.filter(e => e.team === 0).indexOf(b);
    if (inAnte && H.lance.state !== 'done') { const s = HALL_WAIT[idx % HALL_WAIT.length]; goal = { x: s[0], z: s[1] }; }
    else {
      const fw = dirFrom(leader.yaw, 0), rt = V(Math.cos(leader.yaw), 0, -Math.sin(leader.yaw));
      const slot = [[-2.2, -1.3], [-2.2, 1.3], [-3.6, 0], [-4.2, 1.6]][idx % 4];
      const gx = leader.x + fw.x * slot[0] + rt.x * slot[1], gz = leader.z + fw.z * slot[0] + rt.z * slot[1];
      const dl = Math.hypot(leader.x - b.x, leader.z - b.z);
      goal = MAP.walkable(gx, gz) ? { x: gx, z: gz } : { x: leader.x, z: leader.z };
      if (dl < 3.2 && Math.hypot(goal.x - b.x, goal.z - b.z) < 1.5) goal = null;
      if (dl > 7) speed = loud ? 4.2 : 3.4;
    }
  }
  // stealth: crouch-walk inside motion-sensor range so the domes stay quiet, and near awake guards
  if (!loud && SPECTATE && ents.some(g => g.kind === 'guard' && g.alive && g.sleepT <= 0 && Math.hypot(g.x - b.x, g.z - b.z) < 18)) crouch = true;
  if (!loud && PIRS.some(p => Math.hypot(p.x - b.x, p.z - b.z) < p.r + 1 && (p.room === 'hall' || !H.anteOff))) crouch = true;
  b.crouch = !!crouch;
  if (b.crouch) speed = Math.min(speed, 1.6);
  if (goal) {
    const d = Math.hypot(goal.x - b.x, goal.z - b.z);
    if (doAct && d < 1.2) {
      const it = interactables(b).find(q => q.ok && q.label.startsWith(doAct));
      if (it) { b.act = it; b.actT = 0; }
    } else if (d > 0.3) {
      const fd = !(b.isPlayer && !SPECTATE) ? floorDetour(b, goal) : null;
      if (fd) { stepToward(b, fd[0], fd[1], Math.min(speed, 2.3), dt); b.yaw += clamp(angDiff(b.yaw, yawTo(fd[0] - b.x, fd[1] - b.z)), -6 * dt, 6 * dt); }
      else followPath(b, goal.x, goal.z, speed, dt, true);
    }
  }
  if (b.yawHint !== undefined) { b.yaw += clamp(angDiff(b.yaw, b.yawHint), -6 * dt, 6 * dt); if (Math.abs(angDiff(b.yaw, b.yawHint)) < 0.05) b.yawHint = undefined; }
  b.pitch *= 0.9;
  animateSoldier(b, dt);
}
// the spectator crew's leader runs the job step by step; returns a goal point, or 'busy' while acting
function leaderUpdate(b, dt) {
  const st = leaderPlan[leaderStep]; if (!st) return null;
  const next = () => { leaderStep++; b.path = null; };
  if (st.to) {
    const d = Math.hypot(st.to[0] - b.x, st.to[1] - b.z);
    if (d < (st.exact ? 0.18 : 0.45)) {
      if (st.door) { const D = MAP.DOOR_STATE[st.door]; if (!D.unlocked) { const it = interactables(b).find(q => q.ok && q.x === D.x && q.z === D.z); if (it) { b.act = it; b.actT = 0; return 'busy'; } D.unlocked = true; } }
      next(); return null;
    }
    if (st.exact || d < 3) { stepToward(b, st.to[0], st.to[1], b.crouch ? 1.6 : 2.3, dt); b.yaw += clamp(angDiff(b.yaw, yawTo(st.to[0] - b.x, st.to[1] - b.z)), -5 * dt, 5 * dt); return 'busy'; }
    return { x: st.to[0], z: st.to[1] };
  }
  if (st.wait === 'L2') {
    b.crouch = true; b.yaw += clamp(angDiff(b.yaw, -Math.PI / 2), -3 * dt, 3 * dt);
    const L = LZ.find(l => l.id === 'L2'), ph = game.t % (L.on + L.off);
    if (H.anteOff || H.alarm === 2 || (ph >= L.on && L.on + L.off - ph > 0.95)) next();
    return 'busy';
  }
  if (st.gadget) {
    b.yaw += clamp(angDiff(b.yaw, -Math.PI / 2), -4 * dt, 4 * dt);
    if (Math.abs(angDiff(b.yaw, -Math.PI / 2)) < 0.1) { b.gadgets.prism = Math.max(1, b.gadgets.prism); useGadget(b, 'prism', V(b.x, 1.1, b.z), dirFrom(b.yaw, 0)); next(); }
    return 'busy';
  }
  if (st.act === 'lance') { if (H.lance.state !== 'none') { next(); return 'busy'; } const it = interactables(b).find(q => q.ok && q.label.startsWith('Set up')); if (it) { b.act = it; b.actT = 0; } else next(); return 'busy'; }
  if (st.hold) {   // guard the lance from the antechamber
    b.crouch = false;
    const s = [21.5, -3.5];
    if (Math.hypot(s[0] - b.x, s[1] - b.z) > 0.6) return { x: s[0], z: s[1] };
    b.yaw += clamp(angDiff(b.yaw, Math.PI / 2), -3 * dt, 3 * dt); return 'busy';
  }
  return null;
}
function followPath(b, tx, tz, speed, dt, turn = true) {
  b.repath -= dt;
  if (!b.path || b.repath <= 0 || !b.goal || Math.hypot(b.goal.x - tx, b.goal.z - tz) > 1.2) {
    b.path = MAP.findPath(b.x, b.z, tx, tz); b.pi = 0; b.goal = { x: tx, z: tz }; b.repath = rr(1.5, 2.5);
  }
  let p = b.path[b.pi];
  while (p && Math.hypot(p.x - b.x, p.z - b.z) < 0.4) p = b.path[++b.pi];
  if (!p) return;
  stepToward(b, p.x, p.z, speed, dt);
  if (turn) b.yaw += clamp(angDiff(b.yaw, yawTo(p.x - b.x, p.z - b.z)), -5 * dt, 5 * dt);
}
function stepToward(b, tx, tz, speed, dt) {
  const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz);
  if (d < 0.02) return;
  const s = Math.min(speed * (b.bag ? 0.8 : 1) * dt, d);
  let nx = b.x + dx / d * s, nz = b.z + dz / d * s;
  for (const o of ents) {
    if (o === b || !o.alive) continue;
    const ox = nx - o.x, oz = nz - o.z, od = Math.hypot(ox, oz);
    if (od < 0.6 && od > 1e-3) { nx += ox / od * (0.6 - od) * 0.5; nz += oz / od * (0.6 - od) * 0.5; }
  }
  const c = MAP.collide(nx, nz, 0.3);
  b.vx = (c.x - b.x) / dt; b.vz = (c.z - b.z) / dt; b.x = c.x; b.z = c.z;
  if ((b.stepT -= dt * Math.hypot(b.vx, b.vz)) <= 0) {
    b.stepT = 1.6;
    const sp = Math.hypot(b.vx, b.vz);
    if (b.team === 0 && sp > 2.6) noiseAt(b.x, b.z, sp > 3.5 ? 5.5 : 3, false, b);   // running crew can be heard
    if (!SPECTATE && sp > 1.7 && b !== me) sfx.step({ x: b.x, z: b.z });
  }
}
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0);
function boneRot(bone, ang, axis = _ax) { if (!bone) return; bone.quaternion.copy(bone.userData.rest || bone.quaternion); bone.quaternion.multiply(_q.setFromAxisAngle(axis, ang)); }
function animateSoldier(b, dt) {
  const m = b.mesh; if (!m) return;
  m.position.set(b.x, 0, b.z); m.rotation.y = b.yaw;
  const sp = Math.hypot(b.vx, b.vz);
  b.walkPh += dt * sp * 2.2;
  const amt = Math.min(sp / 4, 1), sw = Math.sin(b.walkPh) * amt * 0.55;
  const P = b.parts, low = b.crouch || !!b.act, sleepy = b.sleepT > 0;
  if (m.userData.rigged) {
    const K = window.__boneSign || 1;
    boneRot(P.legL, K * (low ? 0.9 + sw * 0.3 : sw)); boneRot(P.legR, K * (low ? 0.9 - sw * 0.3 : -sw));
    boneRot(P.shinL, -K * (low ? 1.6 : Math.max(0, -Math.sin(b.walkPh)) * amt * 0.9)); boneRot(P.shinR, -K * (low ? 1.6 : Math.max(0, Math.sin(b.walkPh)) * amt * 0.9));
    boneRot(P.torso, -K * (b.pitch * 0.6 + (sleepy ? 0.5 : 0))); boneRot(P.head, -K * (b.pitch * 0.4 + (sleepy ? 0.4 : 0)));
    m.position.y = low ? -0.3 : Math.abs(Math.sin(b.walkPh)) * 0.025 * amt;
  } else {
    if (P.legL) { P.legL.rotation.x = sw; P.legR.rotation.x = -sw; }
    if (P.torso) P.torso.rotation.x = b.pitch * 0.5 + (sleepy ? 0.4 : 0);
    if (P.head) P.head.rotation.x = b.pitch * 0.5;
    if (P.armR && b.kind !== 'manager') { P.armR.rotation.set(1.2 + b.pitch * 0.5, 0, 0.12); P.armL.rotation.set(1.35 + b.pitch * 0.5, 0, 0.62); }
    if (P.hips) P.hips.position.y = low ? 0.6 : 0.92 + Math.abs(Math.sin(b.walkPh)) * 0.03 * amt;
  }
  if (b.gunMesh) b.gunMesh.visible = b.kind !== 'manager';
}
function animateDeath(e, dt) {
  if (!e.mesh || e.dieT === undefined) return;
  e.dieT += dt;
  const k = Math.min(e.dieT / 0.55, 1);
  e.mesh.rotation.x = -k * 1.45; e.mesh.position.y = 0.05 * k;
  if (e.icon && !(e.radioDue > 0)) e.icon.visible = false;
  if (e.kind === 'resp' && e.dieT > 12) e.mesh.visible = false;
}
// knocked-out guards' radios ask for a check-in after a while
function updateRadios(dt) {
  if (H.alarm === 2) return;
  for (const g of ents) {
    if (g.kind !== 'guard' || g.alive) continue;
    if (g.radioT > 0) {
      g.radioT -= dt;
      if (g.radioT <= 0) { g.radioDue = 8; sfx.radio(SPECTATE ? null : { x: g.x, z: g.z }); game.feed.unshift({ t: game.t, sys: true, text: `Radio check-in for ${g.name} — answer it` }); if (game.feed.length > 5) game.feed.pop(); if (!SPECTATE && me) showMsg('RADIO CHECK-IN', `Answer ${g.name}'s radio within 8 s`, 2.6, '#ffd36a'); }
    } else if (g.radioDue > 0) {
      g.radioDue -= dt;
      const hold = g.radioHolder;
      if (hold && hold.alive && H.alarm === 0 && g.radioDue < 6.2) { g.radioDue = 0; g.radioT = -1; if (g.icon) g.icon.visible = false; game.feed.unshift({ t: game.t, sys: true, text: `${hold.name} answered ${g.name}'s radio` }); if (game.feed.length > 5) game.feed.pop(); continue; }
      if (g.icon) { g.icon.visible = true; g.icon.material.map = ICON_TEX.call; g.icon.scale.setScalar(0.34 + 0.06 * Math.sin(game.t * 10)); g.icon.position.set(0, 0.9, 0.4); }
      if ((g.radioSnd = (g.radioSnd || 0) - dt) <= 0) { g.radioSnd = 1.4; sfx.radio(SPECTATE ? null : { x: g.x, z: g.z }); }
      if (g.radioDue <= 0) { g.radioDue = 0; if (g.icon) g.icon.visible = false; raiseAlarm(`${g.name} missed a radio check-in`); }
    }
  }
}

// ---------- the job ----------
const GUARD_NAMES = { G1: 'Harlan', G2: 'Odell', G3: 'Mirek', G4: 'Tamsin', G5: 'Rook', G6: 'Ines', G7: 'Calder', G8: 'Bexley' };
const CREW_KITS = [['tranq', 'sdpistol'], ['bullpup', 'tranq'], ['riot', 'tranq'], ['autoshotgun', 'tranq']];   // the quiet part is done with darts
function clearEnts() { for (const e of ents) { if (e.mesh) scene.remove(e.mesh); } ents = []; me = null; }
function newJob(level) {
  game.level = level; diff = DIFF[level] || DIFF.normal;
  clearEnts(); clearNades(); resetHeist();
  const names = [...CREW_NAMES].sort(() => rnd() - 0.5);
  const sp = MAP.SPAWNS.crew;
  for (let i = 0; i < 4; i++) {
    const player = i === 0 && !SPECTATE;
    const e = newEnt(0, 'crew', player, player ? 'You' : names.pop());
    const kit = player ? ['tranq', 'sdpistol'] : CREW_KITS[i];
    giveGun(e, kit[0], 0); giveGun(e, kit[1], 1); equip(e, WEAPONS[kit[0]].quiet || WEAPONS[kit[0]].ko ? 0 : 1);
    e.x = sp[i][0]; e.z = sp[i][1]; e.yaw = -Math.PI / 2; e.armor = 50;
    e.gadgets = player ? { loop: 1, prism: 1, smoke: 0, flash: 0 } : { loop: 0, prism: i === 0 ? 2 : 0, smoke: i === 1 ? 1 : 0, flash: i === 2 ? 1 : 0 };
    e.nades.smoke = e.gadgets.smoke; e.nades.flash = e.gadgets.flash;
    if (player) { me = e; e.money = BUDGET - WEAPONS.tranq.price; }
    if (e.mesh) e.mesh.position.set(e.x, 0, e.z);
    ents.push(e);
  }
  for (const def of MAP.GUARDS) {
    if (def.hard && level !== 'hard') continue;
    const g = newEnt(1, 'guard', false, GUARD_NAMES[def.id] || def.id); g.id = def.id;
    giveGun(g, def.id === 'G6' ? 'sdpistol' : 'pdw', 0); g.armor = 0;
    if (def.post) { g.post = def.post; g.postYaw = def.yaw; g.x = def.post[0]; g.z = def.post[1]; g.yaw = def.yaw; g.state = 'idle'; }
    else { g.route = def.route; g.pause = def.pause; g.ri = 1 % def.route.length; g.x = def.route[0][0]; g.z = def.route[0][1]; g.state = 'patrol'; }
    if (def.card) g.items.push('card');
    if (g.mesh) g.mesh.position.set(g.x, 0, g.z);
    ents.push(g);
  }
  const M = MAP.MANAGER, mg = newEnt(1, 'manager', false, 'Night manager');
  mg.x = M.x; mg.z = M.z; mg.yaw = M.yaw; mg.post = [M.x, M.z]; mg.postYaw = M.yaw; mg.state = 'idle'; mg.guns = [null, null];
  if (mg.mesh) mg.mesh.position.set(mg.x, 0, mg.z);
  ents.push(mg);
  if (SPECTATE) buildLeaderPlan();
  game.state = SPECTATE ? 'live' : 'plan'; game.planT = PLAN_TIME; game.jobT = 0; game.feed = []; game.result = null;
  if (me) { placePlayer(); setViewGun(me.gun.key); showMsg('THE PLAN', 'Pick your kit at the van — B opens the kit menu', 3.4, '#d8a948'); }
}
function startJob() {
  if (game.state !== 'plan') return;
  game.state = 'live'; toggleBuy(false);
  if (me) showMsg('THE JOB IS ON', 'Quiet is worth more · the alarm panel buys you a second chance', 3.2, '#d8a948');
}
function endJob(success, why) {
  if (game.state === 'post' || game.state === 'over') return;
  const res = { success, why, bags: H.secured, value: H.value, stealth: !H.everAlarm, kos: H.kos, kills: H.kills, time: game.jobT };
  res.bonus = success && res.stealth ? Math.round(res.value * 0.25) : 0; res.total = success ? res.value + res.bonus : 0;
  game.result = res; game.state = 'post'; game.postT = 4;
  (window.__jobs ||= []).push(res);
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'end', success });
  if (!SPECTATE) {
    if (success) { SK.earn('match'); SK.earn('win'); if (res.stealth) SK.earn('round'); } else SK.earn('match');
    (success ? sfx.roundWin : sfx.roundLose)();
    showMsg(success ? 'CLEAN GETAWAY' : 'JOB FAILED', why, 4, success ? '#d8a948' : '#ff3d4a');
  }
}
function afterPost() {
  if (SPECTATE) { window.__matchOver = (window.__matchOver || 0) + 1; if (MODE === 'attract') { newJob(Q.get('level') || 'normal'); return; } game.state = 'over'; return; }
  game.lastEarn = SK.takeMatchEarnings(); game.state = 'over'; showEnd();
}
// spectator/trailer set-ups: jump the job to a later moment
function silentKO(g) { g.alive = false; g.ko = true; g.state = 'down'; g.radioT = -1; g.radioDue = 0; g.found = true; if (g.mesh) { g.dieT = 5; g.mesh.rotation.x = -1.45; g.mesh.position.set(g.x, 0.05, g.z); g.mesh.rotation.y = g.yaw; } }
function place(e, x, z, yaw) { e.x = x; e.z = z; if (yaw !== undefined) e.yaw = yaw; e.path = null; if (e.mesh) { e.mesh.position.set(x, 0, z); e.mesh.rotation.y = e.yaw; } }
function setupPhase(p) {
  newJob(Q.get('level') || 'normal');
  director.phase = p;
  Object.assign(H.items, { card: true, code: true, badge: true, blueprint: true }); H.camsOff = !Q.has('cams');
  for (const it of ITEMS) { it.taken = true; scene.remove(it.mesh); }
  const crew = ents.filter(e => e.team === 0), G = (id) => ents.find(e => e.id === id), D = MAP.DOOR_STATE;
  const unlock = (...ids) => { for (const id of ids) { D[id].unlocked = true; } };
  const stepOf = (x, z) => leaderPlan.findIndex(s => s.to && s.to[0] === x && s.to[1] === z);
  if (p === 'start') return;
  if (p === 'hall') {
    unlock('D1', 'D4'); for (const id of ['G1', 'G2', 'G6']) G(id) && silentKO(G(id));
    [[4.4, -6.4], [3.2, -7.4], [5.6, -7.4], [4.4, -9.4]].forEach((q, i) => place(crew[i], q[0], q[1], Math.PI));
    leaderStep = stepOf(12, -1.5);
    return;
  }
  unlock('D1', 'D4', 'D5'); D.D5.keep = true;
  for (const g of ents) if (g.kind === 'guard' && !(p === 'ante' && g.id === 'G5') && !(p === 'lance')) silentKO(g);
  if (p === 'lance') for (const id of ['G1', 'G2', 'G5', 'G6', 'G7']) G(id) && silentKO(G(id));
  if (p === 'ante') {
    place(crew[0], 19.4, 0.3, -Math.PI / 2); HALL_WAIT.slice(0, 3).forEach((q, i) => place(crew[i + 1], q[0], q[1], -Math.PI / 2));
    leaderStep = stepOf(19.6, 0) + 1; return;
  }
  if (p === 'lance') {
    leaderStep = leaderPlan.length - 1;
    [[21.5, -3.5], [21.3, 4.2], [16.2, -3.2], [16.2, 3.4]].forEach((q, i) => place(crew[i], q[0], q[1], Math.PI / 2));
    plantLance(crew[0]); H.lance.t = 14; H.anteOff = true;
    H.alarm = 1; lockdown(); spawnWave();
    const rs = ents.filter(e => e.kind === 'resp');
    rs.forEach((r, i) => place(r, -2 + (i % 3) * 2.2, 13 + Math.floor(i / 3) * 1.6, Math.PI));
    return;
  }
  H.lance.state = 'done'; H.anteOff = true; D.D7.open = 1; MAP.refreshDoors();
  if (p === 'loot') { [[32.6, -1.6], [32.4, 1.8], [30.8, 0], [27, 0.5]].forEach((q, i) => place(crew[i], q[0], q[1], -Math.PI / 2)); return; }
  if (p === 'escape') {
    unlock('D6'); D.D6.keep = true;
    const pos = [[34, 18.5], [33.6, 22], [34.4, 25.5], [34, 28.5]];
    crew.forEach((c, i) => { place(c, pos[i][0], pos[i][1], Math.PI); takeBag(c, BAGS[i]); });
    for (const b of BAGS.slice(4)) { const fake = { bag: b, name: 'crew' }; b.state = 'carried'; secureBag(fake); }
  }
}

// ---------- player (desktop + VR) ----------
const keys = {}; let mouseDX = 0, mouseDY = 0, mouseDown = false;
let hurtFlash = 0, shake = 0, snapCooldown = 0, crouchToggle = false, prompt = null;
const prevBtn = {};
function placePlayer() { rig.position.set(me.x, 0, me.z); rig.rotation.set(0, me.yaw, 0); camera.rotation.set(0, 0, 0); me.pitch = 0; if (!renderer.xr.isPresenting) camera.position.set(0, 1.65, 0); }
function haptic(hand, v, ms) {
  const s = renderer.xr.getSession(); if (!s) return;
  for (const src of s.inputSources) if (src.handedness === hand && src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0]) { try { src.gamepad.hapticActuators[0].pulse(v, ms); } catch (e) { } }
}
function readVR() {
  const s = renderer.xr.getSession(); const st = { lx: 0, ly: 0, rx: 0, ry: 0, lt: false, trig: false, a: false, b: false, x: false, y: false, grip: false, lgrip: false, ls: false };
  if (!s) return st;
  for (const src of s.inputSources) {
    const gp = src.gamepad; if (!gp) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    if (src.handedness === 'left') { st.lx = ax[0]; st.ly = ax[1]; st.x = btn(4); st.y = btn(5); st.lt = btn(0); st.lgrip = btn(1); st.ls = btn(3); }
    else { st.rx = ax[0]; st.ry = ax[1]; st.trig = btn(0); st.grip = btn(1); st.a = btn(4); st.b = btn(5); }
  }
  return st;
}
const edge = (name, v) => { const was = prevBtn[name]; prevBtn[name] = v; return v && !was; };
function playerUpdate(dt) {
  const vr = renderer.xr.isPresenting, inp = vr ? readVR() : null;
  if (vr && (game.state === 'menu' || game.state === 'over' || buyOpen)) pointerUpdate(inp.trig);
  if (vr && edge('b', inp.b) && game.state === 'plan') toggleBuy(!buyOpen);
  if (game.state === 'menu' || game.state === 'over') return;
  if (!me.alive) { me.act = null; prompt = null; return; }
  const w = WEAPONS[me.gun.key];
  // look
  if (!vr) {
    me.yaw -= mouseDX * 0.0022; me.pitch = clamp(me.pitch - mouseDY * 0.0022, -1.45, 1.45); mouseDX = mouseDY = 0;
    rig.rotation.y = me.yaw; camera.rotation.x = me.pitch + viewKick * 0.02;
  } else {
    snapCooldown -= dt;
    if (Math.abs(inp.rx) > 0.7 && snapCooldown <= 0) {
      const c = camWorld().clone(), ang = inp.rx > 0 ? -Math.PI / 4 : Math.PI / 4;
      rig.rotation.y += ang; rig.updateMatrixWorld(true);
      const c2 = camWorld(); rig.position.x += c.x - c2.x; rig.position.z += c.z - c2.z; snapCooldown = 0.3;
    } else if (Math.abs(inp.rx) < 0.3) snapCooldown = 0;
    const q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); me.yaw = e.y; me.pitch = e.x;
  }
  // crouch: C toggles / Ctrl holds on desktop; in VR the real head height (or X toggles a seated crouch)
  if (!vr) { if (edge('c', keys.KeyC)) crouchToggle = !crouchToggle; me.crouch = crouchToggle || !!keys.ControlLeft; camera.position.y += ((me.crouch ? 1.1 : 1.65) - camera.position.y) * Math.min(1, dt * 10); }
  else { if (edge('x', inp.x)) crouchToggle = !crouchToggle; me.crouch = crouchToggle || camWorld().y < 1.2; }
  // move
  const frozen = game.state === 'post' || !!me.act;
  let mx = 0, mz = 0;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; }
  const len = Math.hypot(mx, mz);
  const speed = (me.crouch ? 1.6 : (!vr && keys.ShiftLeft) ? 2.0 : 4.0) * w.speed * (me.bag ? 0.78 : 1);
  let ox, oz; if (vr) { const c = camWorld(); ox = c.x; oz = c.z; } else { ox = rig.position.x; oz = rig.position.z; }
  let nx = ox, nz = oz;
  if (len > 0 && !frozen) { const k = Math.min(len, 1) / len, s = Math.sin(me.yaw), c = Math.cos(me.yaw); nx += (mx * c + mz * s) * k * speed * dt; nz += (-mx * s + mz * c) * k * speed * dt; }
  if (game.state === 'plan') { const v = MAP.VAN, d = Math.hypot(nx - v.x, nz - v.z); if (d > 6) startJob(); }
  const col = MAP.collide(nx, nz, 0.3);
  rig.position.x += col.x - ox; rig.position.z += col.z - oz;
  me.vx = (col.x - ox) / dt; me.vz = (col.z - oz) / dt; me.x = col.x; me.z = col.z;
  const sp = Math.hypot(me.vx, me.vz);
  if (sp > 1.2) { me.stepT -= dt * sp; if (me.stepT <= 0) { me.stepT = 2; if (!me.crouch) sfx.step(null); if (sp > 2.6 && game.state === 'live') noiseAt(me.x, me.z, sp > 3.5 ? 5.5 : 3, false, me); } }
  if (me.bag && Math.hypot(me.x - MAP.BOAT.x, me.z - MAP.BOAT.z) < MAP.BOAT.r) secureBag(me);
  // use (hold)
  const useHeld = vr ? inp.grip : !!keys.KeyE;
  prompt = game.state === 'live' ? bestInteract(me) : null;
  if (useHeld && !me.act && prompt && prompt.ok && edge('use', useHeld)) { me.act = prompt; me.actT = 0; }
  else if (!useHeld) edge('use', false);
  actUpdate(me, dt, useHeld);
  // shoot / reload / switch
  me.cd -= dt; me.recoil = Math.max(0, me.recoil - dt * 0.1);
  if (me.reload > 0) { me.reload -= dt; if (me.reload <= 0) { const need = w.mag - me.gun.mag, take = Math.min(need, me.gun.reserve); me.gun.mag += take; me.gun.reserve -= take; } }
  const trig = vr ? inp.trig : mouseDown, trigEdge = edge('trig', trig);
  const canShoot = game.state === 'live' && !buyOpen && !me.act;
  if (canShoot && (w.auto ? trig : trigEdge)) {
    let o, d;
    if (vr) { o = muzzleWorld(); d = V(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
    else { o = camWorld().clone(); d = dirFrom(me.yaw, me.pitch); }
    fire(me, o, d);
  }
  if ((vr && edge('a', inp.a)) || (!vr && edge('r', keys.KeyR))) startReload(me);
  if (game.state === 'live') {
    if (!vr) { if (edge('1', keys.Digit1) && me.slot !== 0) equip(me, 0); if (edge('2', keys.Digit2) && me.slot !== 1) equip(me, 1); if (wheel) { equip(me, 1 - me.slot); wheel = 0; } }
    else if (edge('b', inp.b)) equip(me, 1 - me.slot);
  }
  // gadgets: F / Y cycle, Q / left trigger use
  const have = GKEYS.filter(k => me.gadgets[k] > 0);
  if ((!vr && edge('f', keys.KeyF)) || (vr && edge('y', inp.y))) { if (have.length) { me.gsel = have[(have.indexOf(me.gsel) + 1) % have.length]; sfx.click(); } }
  if (!(me.gadgets[me.gsel] > 0) && have.length) me.gsel = have[0];
  if (canShoot && me.cd < 0.3 && ((!vr && edge('q', keys.KeyQ)) || (vr && edge('lt', inp.lt)))) {
    let o, d;
    if (vr && ctrl.left) { o = ctrl.left.getWorldPosition(new THREE.Vector3()); d = V(0, 0, -1).applyQuaternion(ctrl.left.getWorldQuaternion(new THREE.Quaternion())); }
    else { o = camWorld().clone().add(dirFrom(me.yaw, me.pitch).multiplyScalar(0.3)); d = dirFrom(me.yaw, me.pitch + (me.gsel === 'smoke' || me.gsel === 'flash' ? 0.12 : 0)); }
    if (useGadget(me, me.gsel, o, d)) { me.cd = 0.5; haptic('left', 0.4, 40); }
  }
}
let wheel = 0;

// ---------- UI: VR panels ----------
function panel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  mesh.renderOrder = 10;
  return { mesh, g: c.getContext('2d'), c, tex, w, h, pw, ph, buttons: [] };
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif', DISP = '"Syncopate","Barlow Condensed",Arial,sans-serif';
const BRASS = '#d8a948', NAVY = 'rgba(10,15,28,.94)', STEEL = '#9aa7b8', RED = '#ff3d4a', INK = '#eef0f4';
const wrist = panel(0.17, 0.11, 512, 330);
const msgP = panel(1.1, 0.3, 1100, 300); msgP.mesh.position.set(0, 0.28, -1.6);
const menuP = panel(1.6, 1.2, 1280, 960);
const pointerLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xd8a948, transparent: true, opacity: 0.8 }));
pointerLine.scale.z = 3; pointerLine.visible = false;
const hurtSphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), new THREE.MeshBasicMaterial({ color: 0x900000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false }));
hurtSphere.renderOrder = 20; camera.add(hurtSphere);
const flashSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
flashSphere.renderOrder = 21; camera.add(flashSphere);
const fmtMoney = (v) => '$' + Math.round(v).toLocaleString('en-US');
function drawMenu(kind) {
  const { g, pw, ph } = menuP; menuP.kind = kind; menuP.buttons = [];
  g.clearRect(0, 0, pw, ph);
  g.fillStyle = NAVY; rrect(g, 0, 0, pw, ph, 30); g.fill();
  g.strokeStyle = 'rgba(216,169,72,.7)'; g.lineWidth = 3; rrect(g, 6, 6, pw - 12, ph - 12, 26); g.stroke();
  g.textAlign = 'center'; g.fillStyle = INK;
  const btn = (label, x, y, w, h, action, sub, hot) => {
    g.fillStyle = hot ? BRASS : 'rgba(154,167,184,.16)'; rrect(g, x, y, w, h, 14); g.fill();
    g.strokeStyle = BRASS; g.lineWidth = 2; rrect(g, x, y, w, h, 14); g.stroke();
    g.fillStyle = hot ? '#0a0f1c' : INK; g.font = `700 50px ${FONT}`; g.fillText(label, x + w / 2, y + h / 2 + (sub ? 0 : 17));
    if (sub) { g.font = `500 28px ${FONT}`; g.fillStyle = hot ? '#2a2010' : STEEL; g.fillText(sub, x + w / 2, y + h / 2 + 38); }
    menuP.buttons.push({ x, y, w, h, action });
  };
  if (kind === 'main') {
    g.font = `700 112px ${DISP}`; g.fillStyle = BRASS; g.fillText('NIGHTSAFE', pw / 2, 175);
    g.font = `500 38px ${FONT}`; g.fillStyle = STEEL; g.fillText('A VR heist · Varden Deposit · quiet or loud', pw / 2, 240);
    btn('EASY', 120, 290, 320, 140, 'easy', '6 guards'); btn('NORMAL', 480, 290, 320, 140, 'normal', '6 guards · faster eyes', true); btn('HARD', 840, 290, 320, 140, 'hard', '8 guards · bigger response');
    const P = SK.profile();
    btn('ARMORY', 440, 465, 400, 110, 'armory', P ? `${P.tokens.toLocaleString('en-US')} tokens · supply crates` : 'supply crates');
    g.font = `500 32px ${FONT}`; g.fillStyle = STEEL;
    ['Left stick move · right stick snap turn · trigger fire · A reload · B switch weapon', 'Right grip (hold): use · X crouch (or really crouch) · Y pick gadget · left trigger: gadget'].forEach((l, i) => g.fillText(l, pw / 2, 660 + i * 48));
    g.fillStyle = BRASS; g.fillText('Point at a difficulty and pull the trigger', pw / 2, 820);
  } else if (kind === 'buy') {
    g.font = `700 64px ${DISP}`; g.fillStyle = BRASS; g.fillText('KIT', pw / 2, 92);
    g.font = `600 40px ${FONT}`; g.fillStyle = INK; g.fillText(`Budget ${fmtMoney(me.money)}`, pw / 2, 146);
    buyItems().forEach(([k, name, price, tag], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = 70 + col * 580, y = 168 + row * 74, own = owns(k), can = !own && canBuy(k, price);
      g.fillStyle = own ? 'rgba(216,169,72,.9)' : can ? 'rgba(154,167,184,.22)' : 'rgba(60,60,70,.4)'; rrect(g, x, y, 560, 66, 12); g.fill();
      g.fillStyle = own ? '#0a0f1c' : can ? INK : '#6a7080'; g.textAlign = 'left'; g.font = `700 34px ${FONT}`; g.fillText(name, x + 22, y + 32);
      g.font = `500 22px ${FONT}`; g.fillText(tag, x + 22, y + 57);
      g.textAlign = 'right'; g.font = `700 34px ${FONT}`; g.fillText(price ? fmtMoney(price) : 'free', x + 538, y + 44); g.textAlign = 'center';
      menuP.buttons.push({ x, y, w: 560, h: 66, action: 'buy:' + k });
    });
    g.font = `500 30px ${FONT}`; g.fillStyle = STEEL; g.fillText('B closes · walk away from the van to start the job', pw / 2, 930);
  } else if (kind === 'end') {
    const r = game.result || {};
    g.font = `700 92px ${DISP}`; g.fillStyle = r.success ? BRASS : RED; g.fillText(r.success ? 'GETAWAY' : 'FAILED', pw / 2, 175);
    g.font = `600 44px ${FONT}`; g.fillStyle = INK;
    endLines(r).forEach((l, i) => g.fillText(l, pw / 2, 260 + i * 56));
    const P = SK.profile();
    g.fillStyle = BRASS; g.font = `500 36px ${FONT}`; g.fillText(`+${game.lastEarn} armory tokens · ${P ? P.tokens.toLocaleString('en-US') : 0} total`, pw / 2, 560);
    btn('AGAIN', 120, 610, 320, 140, 'again', null, true); btn('ARMORY', 480, 610, 320, 140, 'armory'); btn('MENU', 840, 610, 320, 140, 'menu');
  }
  menuP.tex.needsUpdate = true;
}
function endLines(r) {
  return [r.why || '', `Bags secured ${r.bags || 0} / 6 · take ${fmtMoney(r.value || 0)}`, r.stealth && r.success ? `Ghost bonus +${fmtMoney(r.bonus)} — nobody ever knew` : `Alarm raised · ${r.kills || 0} down for good, ${r.kos || 0} knocked out`,
    `Payout ${fmtMoney(r.total || 0)} · ${fmtT(r.time || 0)}`];
}
function placeMenu(dist = 2) {
  const c = camWorld(), q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
  const yaw = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
  menuP.mesh.position.set(c.x - Math.sin(yaw) * dist, Math.max(1.2, c.y - 0.1), c.z - Math.cos(yaw) * dist);
  menuP.mesh.rotation.set(0, yaw, 0); scene.add(menuP.mesh);
}
const ray = new THREE.Raycaster();
function pointerUpdate(trig) {
  if (!ctrl.right || !menuP.mesh.parent) return;
  const o = ctrl.right.getWorldPosition(new THREE.Vector3()), d = V(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion()));
  ray.set(o, d);
  const hit = ray.intersectObject(menuP.mesh)[0];
  pointerLine.visible = true; pointerLine.scale.z = hit ? hit.distance : 3;
  if (hit && edge('menutrig', trig)) {
    const u = hit.uv.x * menuP.pw, v = (1 - hit.uv.y) * menuP.ph;
    const b = menuP.buttons.find(b => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h);
    if (b) { sfx.click(); menuAction(b.action); }
  } else if (!hit) edge('menutrig', trig);
}
function menuAction(a) {
  if (['easy', 'normal', 'hard'].includes(a)) { lastLevel = a; hideMenus(); newJob(a); }
  else if (a === 'again') { hideMenus(); newJob(lastLevel); }
  else if (a === 'menu') { SK.takeMatchEarnings(); game.state = 'menu'; showMainMenu(); }
  else if (a === 'armory') openArmory();
  else if (a.startsWith('buy:')) { buy(a.slice(4)); drawMenu('buy'); renderBuyHTML(); }
}
const GADGET_MAX = { loop: 2, prism: 2, smoke: 1, flash: 2 };
function buyItems() {
  return [['armor', 'Armor vest', ARMOR_PRICE, 'gear'], ...GKEYS.map(k => [k, GADGETS[k].name, GADGETS[k].price, `gadget · ${me ? me.gadgets[k] : 0}/${GADGET_MAX[k]}${GADGETS[k].desc ? ' · ' + GADGETS[k].desc : ''}`]),
    ...PRIMARIES.map(k => [k, WEAPONS[k].name, WEAPONS[k].price, `primary · ${WEAPONS[k].ko ? 'non-lethal' : WEAPONS[k].quiet ? 'suppressed' : 'loud'}`]),
    ...SIDEARMS.map(k => [k, WEAPONS[k].name, WEAPONS[k].price, `sidearm · ${WEAPONS[k].ko ? 'non-lethal' : 'suppressed'}`])];
}
function owns(k) { if (!me) return false; if (k === 'armor') return me.armor >= 100; if (GADGETS[k]) return me.gadgets[k] >= GADGET_MAX[k]; return me.guns.some(g => g && g.key === k); }
function canBuy(k, price) { if (!me) return false; if (WEAPONS[k]) { const s = WEAPONS[k].side ? 1 : 0, cur = me.guns[s]; return me.money + (cur ? WEAPONS[cur.key].price : 0) >= price; } return me.money >= price; }
function buy(k) {
  if (!me || game.state !== 'plan' || owns(k)) return;
  if (k === 'armor') { if (me.money >= ARMOR_PRICE) { me.money -= ARMOR_PRICE; me.armor = 100; sfx.buy(); } return; }
  if (GADGETS[k]) { if (me.money >= GADGETS[k].price) { me.money -= GADGETS[k].price; me.gadgets[k]++; if (NADES[k]) me.nades[k] = me.gadgets[k]; me.gsel = k; sfx.buy(); } return; }
  const w = WEAPONS[k], s = w.side ? 1 : 0, cur = me.guns[s], refund = cur ? WEAPONS[cur.key].price : 0;
  if (me.money + refund < w.price) return;
  me.money += refund - w.price; giveGun(me, k, s); sfx.buy();
}
let lastLevel = 'normal', buyOpen = false, armory = null;
function openArmory() {
  if (!armory || armory.active) return;
  SK.takeMatchEarnings();
  hideMenus(); game.state = 'armory'; msgState = null; drawMsg();
  if (document.pointerLockElement) document.exitPointerLock();
  clearEnts(); clearNades();
  if (viewGun) viewGun.visible = false;
  wrist.mesh.visible = false; hurtSphere.material.opacity = 0; flashSphere.material.opacity = 0;
  $('hud').hidden = true;
  armory.enter();
}
const BUY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Semicolon', 'Quote', 'Comma'];
const KEY_LABEL = (c) => c.replace('Digit', '').replace('Minus', '-').replace('Equal', '=').replace('BracketLeft', '[').replace('BracketRight', ']').replace('Semicolon', ';').replace('Quote', "'").replace('Comma', ',');
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; $('menu').hidden = true; $('end').hidden = true; toggleBuy(false); }
function showMainMenu() {
  clearEnts(); clearNades(); resetHeist();
  const mt = document.querySelector('#menu .tokens'); if (mt && SK.profile()) mt.textContent = SK.profile().tokens.toLocaleString('en-US');
  rig.position.set(-6, 0, 12); rig.rotation.set(0, -0.6, 0); camera.position.set(0, renderer.xr.isPresenting ? 0 : 1.65, 0); camera.rotation.set(0.05, 0, 0);
  if (renderer.xr.isPresenting) { drawMenu('main'); placeMenu(); } else $('menu').hidden = false;
  $('end').hidden = true;
}
function showEnd() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (renderer.xr.isPresenting) { drawMenu('end'); placeMenu(); return; }
  const r = game.result || {}, el = $('end'); el.hidden = false;
  el.querySelector('h2').textContent = r.success ? 'Getaway' : 'Job failed';
  el.querySelector('h2').style.color = r.success ? BRASS : RED;
  el.querySelector('.lines').innerHTML = endLines(r).map(l => `<div>${esc(l)}</div>`).join('');
  const te = el.querySelector('.tokens'); if (te) te.textContent = `+${game.lastEarn} armory tokens · ${SK.profile().tokens.toLocaleString('en-US')} total`;
}
function toggleBuy(open) {
  buyOpen = open && game.state === 'plan' && !!me;
  if (renderer.xr.isPresenting) { if (buyOpen) { drawMenu('buy'); placeMenu(1.5); } else { scene.remove(menuP.mesh); pointerLine.visible = false; } }
  $('buy').hidden = !buyOpen || renderer.xr.isPresenting;
  if (buyOpen && !renderer.xr.isPresenting) { renderBuyHTML(); if (document.pointerLockElement) document.exitPointerLock(); }
}
function renderBuyHTML() {
  const el = $('buylist'); if (!el || !me) return;
  el.innerHTML = buyItems().map(([k, n, p, tag], i) => `<button data-buy="${k}" ${!owns(k) && !canBuy(k, p) ? 'disabled' : ''} class="${owns(k) ? 'own' : ''}"><kbd>${KEY_LABEL(BUY_KEYS[i] || '')}</kbd><span>${esc(n)}<small>${esc(tag)}</small></span><b>${p ? fmtMoney(p) : 'free'}</b></button>`).join('');
  $('buymoney').textContent = 'Budget ' + fmtMoney(me.money);
}
let msgState = null;
function showMsg(title, sub, dur, color) { msgState = { title, sub, until: game.t + dur, color }; drawMsg(); }
function drawMsg() {
  const { g, pw, ph } = msgP; g.clearRect(0, 0, pw, ph);
  const el = $('msg');
  if (!msgState || game.t > msgState.until) { msgP.tex.needsUpdate = true; el.hidden = true; return; }
  g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 12;
  g.fillStyle = msgState.color; g.font = `700 84px ${DISP}`; g.fillText(msgState.title, pw / 2, 120);
  g.fillStyle = INK; g.font = `600 48px ${FONT}`; g.fillText(msgState.sub, pw / 2, 200);
  msgP.tex.needsUpdate = true;
  el.hidden = false; el.querySelector('b').textContent = msgState.title; el.querySelector('b').style.color = msgState.color; el.querySelector('span').textContent = msgState.sub;
}
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
function alarmText() {
  if (game.state === 'plan') return ['PLAN ' + Math.ceil(game.planT), STEEL];
  if (H.alarm === 1) return [`ALARM ${Math.ceil(H.alarmT)}s · RESET IT`, RED];
  if (H.alarm === 2) return [H.waves < diff.waves ? `LOCKDOWN · WAVE ${H.waves + 1} IN ${Math.ceil(H.waveT)}s` : 'LOCKDOWN', RED];
  return ['QUIET', BRASS];
}
function objective() {
  const D = MAP.DOOR_STATE, L = H.lance;
  if (game.state === 'plan') return 'Plan: pick your kit (B) · walk away from the van to begin';
  if (L.state === 'done') {
    const left = BAGS.filter(b => b.state === 'vault' || b.state === 'floor').length;
    if (D.D6.lock === 'shutter' && !D.D6.cut) return 'Lockdown shutter on the service exit — cut it (hold Use)';
    return me && me.bag ? 'Take the bag to the boat — service exit, cliff passage, boathouse' : left ? `Fill the bags — ${left} left in the strongroom · ${H.secured} on the boat` : `Get to the boat · ${H.secured} bag${H.secured === 1 ? '' : 's'} secured — Use at the boat to leave`;
  }
  if (L.state === 'run') return `Thermal lance ${Math.floor(L.t / L.need * 100)}% · ${Math.ceil(L.need - L.t)}s${L.jam ? ' · JAMMED — clear them off it' : ' · hold the antechamber'}`;
  if (D.D5.unlocked) return 'Antechamber: crouch under line 1, time line 2, prism line 3, walk the safe tiles — set the lance at the strongroom door';
  if (!H.items.card) return 'Get a keycard — a desk, the dock, or a guard who carries one';
  if (!H.items.badge) return "The vault grille needs the night manager's ID badge — manager's office, north side";
  return 'Take the ID badge to the vault grille (east wall of the banking hall)';
}
function promptText() {
  if (!me) return '';
  if (me.act) return `${me.act.label}… ${Math.floor(me.actT / me.act.time * 100)}%`;
  if (prompt) return (prompt.ok ? (renderer.xr.isPresenting ? 'Grip: ' : 'E: ') : '') + prompt.label;
  return '';
}
function visibility() { let m = 0; for (const g of ents) if (g.team === 1 && g.alive && g.kind !== 'resp' && g.state !== 'alert') m = Math.max(m, g.sus); for (const c of CAMS) m = Math.max(m, c.meter); return clamp(m, 0, 1); }
function drawWrist() {
  const { g, pw, ph } = wrist; g.clearRect(0, 0, pw, ph);
  g.fillStyle = NAVY; rrect(g, 0, 0, pw, ph, 24); g.fill();
  const [at, ac] = alarmText();
  g.textAlign = 'left'; g.font = `700 38px ${FONT}`; g.fillStyle = ac; g.fillText(at, 22, 48);
  g.textAlign = 'right'; g.fillStyle = STEEL; g.fillText(fmtT(game.jobT), pw - 22, 48);
  g.textAlign = 'left'; g.fillStyle = me.hp > 30 ? INK : RED; g.font = `800 72px ${FONT}`; g.fillText(Math.ceil(Math.max(0, me.hp)), 22, 128);
  g.font = `500 26px ${FONT}`; g.fillStyle = STEEL; g.fillText('HP · armor ' + Math.ceil(me.armor), 22, 158);
  g.textAlign = 'right'; g.fillStyle = INK; g.font = `800 72px ${FONT}`; g.fillText(me.reload > 0 ? '··' : me.gun.mag, pw - 22, 128);
  g.font = `500 26px ${FONT}`; g.fillStyle = STEEL; g.fillText(`/ ${me.gun.reserve}  ${WEAPONS[me.gun.key].name}`, pw - 22, 158);
  g.textAlign = 'left'; g.font = `600 26px ${FONT}`; g.fillStyle = INK; g.fillText(GKEYS.map(k => (me.gsel === k ? '▸' : '') + GADGETS[k].short + ' ' + me.gadgets[k]).join('  '), 22, 200);
  const vis = visibility(); g.fillStyle = 'rgba(154,167,184,.25)'; g.fillRect(22, 214, pw - 44, 10); g.fillStyle = vis > 0.6 ? RED : '#ffd36a'; g.fillRect(22, 214, (pw - 44) * vis, 10);
  g.fillStyle = BRASS; g.font = `600 25px ${FONT}`; wrapText(g, objective(), 22, 252, pw - 44, 28, 2);
  g.fillStyle = INK; g.font = `700 26px ${FONT}`; g.fillText(promptText(), 22, 318);
  wrist.tex.needsUpdate = true;
}
function wrapText(g, s, x, y, w, lh, max) { const words = s.split(' '); let line = '', n = 0; for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > w && line) { g.fillText(line, x, y + n * lh); line = wd; if (++n >= max) return; } else line = t; } g.fillText(line, x, y + n * lh); }
const $ = (id) => document.getElementById(id);
function drawHTMLHud() {
  const hud = $('hud'); hud.hidden = !me || game.state === 'menu' || renderer.xr.isPresenting;
  if (hud.hidden) return;
  const [at, ac] = alarmText();
  $('timer').textContent = fmtT(game.jobT); $('alarm').textContent = at; $('alarm').style.color = ac; $('alarm').classList.toggle('blink', H.alarm === 1);
  $('hp').textContent = Math.ceil(Math.max(0, me.hp)); $('armor').textContent = Math.ceil(me.armor);
  $('ammo').textContent = me.reload > 0 ? 'reloading' : `${me.gun.mag} / ${me.gun.reserve}`; $('wname').textContent = `${me.slot + 1} · ${WEAPONS[me.gun.key].name}`;
  $('money').textContent = game.state === 'plan' ? 'Budget ' + fmtMoney(me.money) : `Take ${fmtMoney(H.value)} · ${H.secured} bag${H.secured === 1 ? '' : 's'}`;
  $('nades').innerHTML = GKEYS.map(k => `<span class="${me.gadgets[k] ? '' : 'off'} ${me.gsel === k ? 'sel' : ''}">${GADGETS[k].short} ${me.gadgets[k]}</span>`).join(' ');
  $('obj').textContent = objective(); $('role').textContent = promptText();
  $('prog').hidden = !me.act; $('progbar').style.width = (me.act ? me.actT / me.act.time * 100 : 0) + '%';
  const vis = visibility(); $('det').style.setProperty('--v', vis); $('det').classList.toggle('hot', vis > 0.6); $('det').hidden = H.alarm === 2 || game.state !== 'live';
  $('feed').innerHTML = game.feed.map(f => f.sys ? `<div class="sys">${esc(f.text)}</div>` : `<div><b style="color:${TEAMS[f.at].css}">${esc(f.a)}</b> ${esc(f.w)} <b style="color:${TEAMS[f.vt].css}">${esc(f.v)}</b></div>`).join('');
  $('crew').innerHTML = ents.filter(e => e.team === 0).map(e => `<span class="${e.alive ? '' : 'down'}">${esc(e.name)}${e.bag ? ' ◆' : ''}</span>`).join('');
  $('dead').hidden = me.alive;
  $('crouch').hidden = !me.crouch;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let hmT = 0;
function hitMarker(head) { const h = $('hitm'); if (!h) return; h.classList.toggle('head', head); hmT = 0.15; }

// ---------- director (trailer / attract / pano / shot capture) ----------
const director = { focus: null, shot: null, phase: null, pos: new THREE.Vector3(), look: new THREE.Vector3() };
const SHOTS = {
  trailer: [
    { t: 0, d: 5, kind: 'fly', phase: 'start', pre: 0.5, from: [-47, 7.5, -16], to: [-41, 3.6, -6], look: [-31, 1.6, 2], title: true },
    { t: 5, d: 6, kind: 'fp', phase: 'hall', pre: 0.3, cap: 'Nine layers of security. One quiet way in.' },
    { t: 11, d: 5.5, kind: 'fly', phase: 'ante', pre: 0.2, from: [27.6, 2.3, 6.2], to: [27.2, 1.7, 4.6], look: [21.5, 0.7, 0], cap: 'Lasers, cameras, motion sensors, a pressure floor' },
    { t: 16.5, d: 6, kind: 'fp', phase: 'lance', pre: 1.5, siren: true, cap: 'Trip the alarm — and it becomes a firefight' },
    { t: 22.5, d: 4.5, kind: 'orbit', phase: 'loot', pre: 0.5, at: [35.5, 0], R: 3.4, hs: [2.1, 2.5], cap: 'Tranq rifle · stunner · .22 SD · riot pump' },
    { t: 27, d: 5.5, kind: 'fly', phase: 'escape', pre: 0.3, from: [31, 3.2, 30], to: [43, 7, 54], look: [36, 1, 40], end: true },
  ],
  attract: [
    { t: 0, d: 10, kind: 'fp', phase: 'hall' }, { t: 10, d: 8, kind: 'track', phase: 'ante' }, { t: 18, d: 10, kind: 'fp', phase: 'lance', pre: 1 },
    { t: 28, d: 6, kind: 'orbit', phase: 'loot', at: [35.5, 0], R: 3.4, hs: [2.1, 2.5] }, { t: 34, d: 8, kind: 'track', phase: 'escape' },
  ],
};
SHOTS.clean = SHOTS.trailer;
const viewClear = (e, yaw, pitch = 0) => { const d = dirFrom(yaw, pitch); return MAP.rayMap(e.x, 1.64, e.z, d.x, d.y, d.z, 14); };
function fpScore(e) {
  let bd = 60; for (const o of enemiesOf(e)) bd = Math.min(bd, Math.hypot(o.x - e.x, o.z - e.z));
  let open = 0; for (const a of [-0.35, 0, 0.35]) open += Math.min(10, viewClear(e, e.yaw + a));
  return -bd * 0.6 + open * 0.6 + (e.target && e.target.alive ? 6 : 0) + (e === leaderOf() ? 3 : 0);
}
const leaderOf = () => ents.find(e => e.team === 0 && e.alive);
function bestFp(not) { let best = null, bs = -1e9; for (const e of ents) if (e.alive && e.team === 0 && e !== not) { const sc = fpScore(e); if (sc > bs) { bs = sc; best = e; } } return best; }
function simSteps(n, dt = 1 / 30) { for (let i = 0; i < n; i++) simulate(dt); }
function directorUpdate(dt) {
  if (MODE === 'pano' || MODE === 'shot') { if (viewGun) viewGun.visible = false; return; }
  const list = SHOTS[MODE] || SHOTS.attract;
  const total = list[list.length - 1].t + list[list.length - 1].d;
  const tt = MODE === 'attract' ? director.clock % total : director.clock;
  const shot = list.find(s => tt >= s.t && tt < s.t + s.d) || list[list.length - 1];
  const k = clamp((tt - shot.t) / shot.d, 0, 1);
  if (shot !== director.shot) {
    director.shot = shot;
    if (shot.phase && (shot.phase !== director.phase || MODE === 'attract')) { setupPhase(shot.phase); if (shot.pre) simSteps(Math.round(shot.pre * 30)); }
    director.focus = shot.kind === 'fp' ? bestFp() : shot.kind === 'track' ? (ents.find(e => e.team === 0 && e.alive && e.bag) || leaderOf()) : null;
    director.shotStart = tt; director.fyOff = 0; director.trackI = undefined; director.fy = undefined;
  }
  if (director.focus && !director.focus.alive) { director.focus = shot.kind === 'fp' ? bestFp() : leaderOf(); director.shotStart = tt; director.trackI = undefined; }
  const f = director.focus;
  camera.rotation.order = 'YXZ';
  if (viewGun) viewGun.visible = shot.kind === 'fp';
  for (const e of ents) if (e.mesh) e.mesh.visible = !(e.kind === 'resp' && e.dieT > 12);
  if (shot.kind === 'fp' && f) {
    if (viewGunKey !== f.gun.key || viewGunOwner !== f) setViewGun(f.gun.key);
    if (f.mesh) f.mesh.visible = false;
    rig.position.set(f.x, 0, f.z); rig.rotation.set(0, 0, 0);
    camera.position.set(0, eyeY(f) + Math.sin(f.walkPh * 2) * 0.015, 0);
    if (viewClear(f, f.yaw + (director.fyOff || 0)) < 3) { let bo = director.fyOff || 0, bd = -1; for (const o of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) { const d = viewClear(f, f.yaw + o) - Math.abs(o) * 2; if (d > bd) { bd = d; bo = o; } } director.fyOffT = bo; }
    else if (viewClear(f, f.yaw) > 5) director.fyOffT = 0;
    director.fyOff = (director.fyOff || 0) + ((director.fyOffT || 0) - (director.fyOff || 0)) * Math.min(1, dt * 3);
    const wantY = f.yaw + director.fyOff;
    director.fy = director.fy === undefined ? wantY : director.fy + angDiff(director.fy, wantY) * Math.min(1, dt * 12);
    camera.rotation.set(f.pitch + viewKick * 0.02, director.fy, 0);
  } else if (shot.kind === 'track' && f) {
    const fw = dirFrom(f.yaw, 0), rt = V(Math.cos(f.yaw), 0, -Math.sin(f.yaw)), head = V(f.x, 1.4, f.z);
    const OFFS = [[-2.4, 0.8, 1.8], [-2.4, -0.8, 1.8], [-3.0, 0, 2.3], [-1.8, 1.4, 1.6], [-1.8, -1.4, 1.6], [1.6, 1.2, 1.5]];
    const camAt = (o) => { const q = V(f.x, o[2], f.z).addScaledVector(fw, o[0]).addScaledVector(rt, o[1]); const c = MAP.collide(q.x, q.z, 0.3); q.x = c.x; q.z = c.z; return q; };
    const score = (i) => { const q = camAt(OFFS[i]); if (insideBox(q.x, q.y, q.z) || !MAP.lineClear(q, head)) return -1e9; const yc = yawTo(head.x - q.x, head.z - q.z); let sc = 0; for (const a of [-0.45, -0.22, 0.22, 0.45]) { const d = dirFrom(yc + a, -0.04); sc += Math.min(8, MAP.rayMap(q.x, q.y, q.z, d.x, d.y, d.z, 8)); } return sc + (i === director.trackI ? 4 : 0) - i * 0.3; };
    const prevI = director.trackI;
    if (prevI === undefined || (director.trackCheck = (director.trackCheck || 0) - dt) <= 0) { director.trackCheck = 0.3; let bi = prevI ?? 0, bs = -1e9; for (let i = 0; i < OFFS.length; i++) { const sc = score(i); if (sc > bs) { bs = sc; bi = i; } } director.trackI = bi; }
    const want = camAt(OFFS[director.trackI]);
    const snap = director.shotStart === tt || prevI === undefined || (director.trackI !== prevI && !MAP.lineClear(director.pos, want));
    director.pos.lerp(want, snap ? 1 : Math.min(1, dt * 4));
    director.look.lerp(V(f.x, 1.2, f.z).add(dirFrom(f.yaw, 0).multiplyScalar(3)), snap ? 1 : Math.min(1, dt * 5));
    setCam(director.pos, director.look);
  } else if (shot.kind === 'orbit') {
    const [cx, cz] = shot.at, R = shot.R || 6, tgt = V(cx, 1.0, cz), heights = shot.hs || [3, 4, 6];
    const at = (kk, Hh, a0 = director.oa) => V(cx + Math.sin(a0 + kk * 1.1) * R, Hh, cz + Math.cos(a0 + kk * 1.1) * R);
    if (director.shotStart === tt) {
      let best = null;
      for (const a0 of [0.6, 2.2, 3.8, 5.4, 1.4, 3.0, 4.6]) { const Hh = heights.find(h => [0, 0.25, 0.5, 0.75, 1].every(kk => { const q = at(kk, h, a0); return !insideBox(q.x, q.y, q.z) && MAP.lineClear(q, tgt); })); if (Hh) { best = [a0, Hh]; break; } }
      director.oa = best ? best[0] : 0.6; director.oh = best ? best[1] : heights[heights.length - 1];
    }
    setCam(at(k, director.oh), tgt);
  } else if (shot.kind === 'fly') {
    const e = k * k * (3 - 2 * k);
    setCam(V(...shot.from).lerp(V(...shot.to), e), V(...shot.look));
  }
  const cap = $('cap'), logo = $('logo');
  if (MODE === 'trailer') {
    const fade = (a, b) => clamp(Math.min((tt - a) / 0.5, (b - tt) / 0.5), 0, 1);
    cap.textContent = shot.cap || ''; cap.style.opacity = shot.cap ? fade(shot.t + 0.4, shot.t + shot.d - 0.2) : 0;
    logo.hidden = false;
    logo.style.opacity = shot.title ? fade(shot.t + 0.8, shot.t + shot.d - 0.3) : shot.end ? clamp((tt - shot.t - 0.3) / 0.6, 0, 1) : 0;
    logo.classList.toggle('end', !!shot.end);
  }
}
function setCam(p, look) { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.position.copy(p); camera.lookAt(look); }

// ---------- main loop ----------
let last = performance.now(), wristT = 0;
function simulate(dt) {
  game.t += dt;
  if (game.state === 'plan') { game.planT -= dt; if (game.planT <= 0) startJob(); }
  else if (game.state === 'live') {
    game.jobT += dt;
    updateAlarm(dt); updateSecurity(dt); updateRadios(dt); updateLance(dt);
    for (const e of ents) if (e.team === 0 && !e.alive && e.downT > 0) e.downT -= dt;
    if (SPECTATE && H.lance.state === 'done' && BAGS.every(b => b.state === 'secured')) endJob(true, 'Every bag is on the boat');
    else if (SPECTATE && H.secured > 0 && !BAGS.some(b => b.state === 'carried') && ents.filter(e => e.team === 0 && e.alive).every(e => Math.hypot(e.x - MAP.BOAT.x, e.z - MAP.BOAT.z) < MAP.BOAT.r + 2)) endJob(true, 'The boat pulls away into the rain');
  } else if (game.state === 'post') { game.postT -= dt; if (game.postT <= 0) afterPost(); }
  if (me && !SPECTATE) playerUpdate(dt);
  else if (!SPECTATE && renderer.xr.isPresenting) pointerUpdate(readVR().trig);
  if (game.state === 'live' || game.state === 'post') {
    for (const e of ents) { if (e.team === 0) { if (!e.isPlayer || SPECTATE) crewUpdate(e, dt); } else npcUpdate(e, dt); }
    for (const c of ents) if (c.team === 0 && c.alive && c.bag && (!c.isPlayer || SPECTATE) && Math.hypot(c.x - MAP.BOAT.x, c.z - MAP.BOAT.z) < MAP.BOAT.r) secureBag(c);
  } else if (game.state === 'plan') for (const e of ents) if (e.mesh) { if (e.team === 1 && e.kind === 'guard') npcUpdate(e, dt); else animateSoldier(e, dt); }
  for (const e of ents) animateDeath(e, dt);
  if (game.state !== 'menu') updateProjs(dt);
  for (const e of ents) if (e.blind > 0) e.blind = Math.max(0, e.blind - dt);
  updateFx(dt); SK.tick(dt);
}
// free trial, then the one-time 'Full Game' add-on from the Meta Horizon Store (see unlock.js)
const UNLOCK = createUnlock({ id: 'nightsafe', title: 'NIGHTSAFE', accent: '#e8a040', trialSeconds: 600, endXR: () => renderer.xr.getSession() && renderer.xr.getSession().end(), enterVR: () => enterVR(), vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null });
function update(dt) {
  if (MODE === 'play' && UNLOCK.gate(dt, (game.state === 'live' || game.state === 'plan'))) return;
  simulate(dt);
  if (SPECTATE) director.clock = (director.clock || 0) + dt;
  wrist.mesh.visible = !!me && !SPECTATE;
  muzzleLight.intensity *= Math.pow(0.0005, dt);
  viewKick *= Math.pow(0.002, dt);
  if (viewGun && !(renderer.xr.isPresenting && viewGun.parent === ctrl.right)) {
    const base = [0.19, -0.21, -0.4];
    viewGun.position.set(base[0], base[1] + viewKick * 0.01, base[2] + viewKick * 0.04);
    viewGun.rotation.x = viewKick * 0.08;
    const vo = viewOwner(); viewGun.visible = !!vo && vo.alive && (SPECTATE ? viewGun.visible : true);
  }
  if (SPECTATE) directorUpdate(dt);
  else if (me && !me.alive && !renderer.xr.isPresenting) camera.position.y += (0.4 - camera.position.y) * Math.min(1, dt * 3);
  hurtFlash = Math.max(0, hurtFlash - dt * 1.8);
  { const vo = SPECTATE ? (director.shot && director.shot.kind === 'fp' ? director.focus : null) : me;
    flashSphere.material.opacity = vo ? (SPECTATE ? clamp(vo.blind * 0.35, 0, 0.55) : clamp(vo.blind, 0, 1)) : 0; }
  hurtSphere.material.opacity = Math.max(hurtFlash * 0.45, me && !me.alive && !SPECTATE ? 0.35 : 0);
  if (shake > 0 && !renderer.xr.isPresenting) { camera.position.x += (Math.random() - 0.5) * shake * 0.15; shake = Math.max(0, shake - dt * 1.5); }
  const c = camWorld(); const q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
  setListener(c.x, c.z, new THREE.Euler().setFromQuaternion(q, 'YXZ').y);
  updateRain(dt, c);
  if (!SPECTATE && me) {
    wristT -= dt; if (wristT <= 0 && renderer.xr.isPresenting) { wristT = 0.1; drawWrist(); }
    drawHTMLHud();
    if (msgState && game.t > msgState.until) { msgState = null; drawMsg(); }
    if (hmT > 0) { hmT -= dt; $('hitm').style.opacity = hmT > 0 ? 1 : 0; }
  }
}
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (armory && armory.active) { armory.update(dt); renderer.render(armory.scene, camera); return; }
  update(dt); render();
}
let pano = null;
function render() {
  if (MODE === 'pano') {
    if (!pano) {
      const rt = new THREE.WebGLCubeRenderTarget(1536); rt.texture.colorSpace = THREE.SRGBColorSpace;
      const cc = new THREE.CubeCamera(0.05, 600, rt); scene.add(cc);
      const qd = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { env: { value: rt.texture } }, depthTest: false,
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy,0.,1.); }',
        fragmentShader: `uniform samplerCube env; varying vec2 u; void main(){ float lon = (u.x-.5)*6.2831853, lat = (u.y-.5)*3.1415927;
          vec3 d = vec3(cos(lat)*sin(lon), sin(lat), -cos(lat)*cos(lon)); gl_FragColor = textureCube(env, d);
          #include <colorspace_fragment>
        }` }));
      const qs = new THREE.Scene(); qs.add(qd); pano = { cc, qs, oc: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    }
    const p = new THREE.Vector3(); camera.getWorldPosition(p);
    if (viewGun) viewGun.visible = false;
    pano.cc.position.copy(p); pano.cc.update(renderer, scene);
    renderer.render(pano.qs, pano.oc);
    return;
  }
  renderer.render(scene, camera);
}
function resize() {
  const w = CAPTURE ? +(Q.get('w') || 1920) : innerWidth, h = CAPTURE ? +(Q.get('h') || 1080) : innerHeight;
  renderer.setSize(w, h, !CAPTURE); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (CAPTURE) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
}
addEventListener('resize', resize);

// ---------- input wiring ----------
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  keys[e.code] = true;
  if (!me) return;
  if (e.code === 'KeyB' && game.state === 'plan') toggleBuy(!buyOpen);
  if (buyOpen && BUY_KEYS.includes(e.code)) { const it = buyItems()[BUY_KEYS.indexOf(e.code)]; if (it) menuAction('buy:' + it[0]); }
  if (e.code === 'Escape' && buyOpen) toggleBuy(false);
  if (e.code === 'Enter' && game.state === 'plan' && !buyOpen) startJob();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('wheel', (e) => { if (me && game.state === 'live' && document.pointerLockElement) wheel = Math.sign(e.deltaY); }, { passive: true });
canvas.addEventListener('mousedown', (e) => {
  initAudio();
  if (!me || game.state === 'menu' || game.state === 'over' || game.state === 'armory') return;
  if (!document.pointerLockElement) { canvas.requestPointerLock?.()?.catch?.(() => { }); return; }
  if (e.button === 0) mouseDown = true;
});
addEventListener('mouseup', () => { mouseDown = false; });
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) { mouseDX += e.movementX; mouseDY += e.movementY; } });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-level],[data-buy],[data-act]'); if (!b) return;
  initAudio();
  if (b.dataset.level) { menuAction(b.dataset.level); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  if (b.dataset.buy) menuAction('buy:' + b.dataset.buy);
  if (b.dataset.act === 'again') { menuAction('again'); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  if (b.dataset.act === 'menu') menuAction('menu');
  if (b.dataset.act === 'armory') menuAction('armory');
  if (b.dataset.act === 'closebuy') toggleBuy(false);
  if (b.dataset.act === 'go') { startJob(); canvas.requestPointerLock?.()?.catch?.(() => { }); }
});
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i); rig.add(c);
  c.addEventListener('connected', (e) => {
    const hand = e.data.handedness; ctrl[hand] = c; c.userData.hand = hand;
    if (hand === 'right') { c.add(pointerLine); if (viewGunKey) setViewGun(viewGunKey); }
    if (hand === 'left') { wrist.mesh.position.set(0, 0.035, 0.11); wrist.mesh.rotation.set(-Math.PI * 0.42, 0, 0); c.add(wrist.mesh); }
  });
  c.addEventListener('disconnected', () => { if (ctrl.right === c) ctrl.right = null; if (ctrl.left === c) ctrl.left = null; });
}
async function enterVR() {
  initAudio();
  try {
    const early = await BOOT.take(), session = early || await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    if (!early) await renderer.xr.setSession(session);
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.add(msgP.mesh);
    if (viewGunKey) setViewGun(viewGunKey);
    $('menu').hidden = true;
    if (armory && armory.active) { /* the armory follows the headset */ }
    else if (!me || game.state === 'menu') { game.state = 'menu'; showMainMenu(); } else placePlayer();
    session.addEventListener('end', () => { camera.remove(msgP.mesh); if (armory && armory.active) return; if (viewGunKey) setViewGun(viewGunKey); scene.remove(menuP.mesh); if (game.state === 'menu') showMainMenu(); else if (me) placePlayer(); });
  } catch (e) { console.warn(e); $('vrnote').textContent = 'Could not start VR: ' + e.message; }
}
$('vrbtn').addEventListener('click', enterVR);
if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) { $('vrbtn').hidden = false; $('vrnote').textContent = 'Headset detected — press Enter VR'; } }).catch(() => { });

// ---------- boot ----------
let baked = null;
resize();
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'NIGHTSAFE', accent: '#e8a040' });
(async () => {
  $('loadbar').style.width = '15%';
  baked = await MAP.loadBaked(scene);
  if (baked) {
    const L = baked.lighting || {};
    hemi.intensity = L.hemi ?? 0.35; moon.intensity = L.moon ?? 0.35;
    if (L.fog) scene.fog.color.set(L.fog);
    const vd = baked.dyn.door_D7; if (vd) vd.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.lightMap = null; m.color = new THREE.Color(0.62, 0.6, 0.58); m.needsUpdate = true; } } });   // the door moves: no baked light on it
  } else { MAP.buildMap(scene); addFallbackLights(); }
  $('loadbar').style.width = '55%';
  await loadAssets('assets/nightsafe.glb', p => $('loadbar').style.width = (55 + p * 40) + '%');
  buildSecurity(); resetHeist();
  const boat = getAsset('boat') ? getAsset('boat').clone(true) : (() => { const g = new THREE.Group(); const hull = new THREE.Mesh(new THREE.BoxGeometry(7, 1, 2.4), new THREE.MeshStandardMaterial({ color: 0x1c2638, roughness: 0.5, metalness: 0.2 })); hull.position.y = 0.2; g.add(hull); const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 1.1, 1.8), new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.4 })); cab.position.set(-1, 1.2, 0); g.add(cab); return g; })();
  if (!(baked && baked.dyn.boat)) { boat.position.set(MAP.BOAT.x, 0, MAP.BOAT.z + 5.4); scene.add(boat); }
  SK.initProfile(GAME_ID);
  armory = createArmory({
    renderer, camera, rig, envScene: scene, makeGun: (m) => makeGun(m), crate: getAsset('gun_crate'),
    weapons: Object.entries(WEAPONS).map(([key, w]) => ({ key, name: w.name, model: w.model || key })),
    title: 'NIGHTSAFE SUPPLY', audio: audioCtx, ctrl, pointerLine, canvas,
    onExit: () => { scene.add(rig); game.state = 'menu'; showMainMenu(); },
    rand: CAPTURE ? rnd : undefined, forceTier: Q.has('force') ? +Q.get('force') : undefined,
  });
  $('loading').hidden = true;
  if (SPECTATE) {
    document.body.classList.add('capture');
    setupPhase(Q.get('phase') || 'start');
    if (MODE === 'shot' || MODE === 'pano') director.clock = 0;
    if (MODE === 'pano') setCam(V(0, 1.7, 6), V(0, 1.7, 5));   // the banking hall, between the columns
  } else if (ARMORY_MODE) { document.body.classList.add('capture'); game.state = 'menu'; openArmory(); }
  else showMainMenu();
  const objState = () => `a${H.alarm}${H.alarm === 1 ? '(' + H.alarmT.toFixed(0) + ')' : ''} L${H.lance.state[0]}${Math.round(H.lance.t)} b${H.secured}/${BAGS.filter(b => b.state === 'carried').length} w${H.waves} st${leaderStep}`;
  if (CAPTURE && ARMORY_MODE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) armory.update(dt); renderer.render(armory.scene, camera); return { mode: armory.mode, tokens: SK.profile().tokens }; };
    window.__open = () => armory.open();
    window.__ready = true; window.__scene = armory.scene; window.__SK = SK;
  } else if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, obj: objState(), alive: ents.filter(e => e.alive).length, kos: H.kos, kills: H.kills }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, obj: objState(), kos: H.kos, kills: H.kills }; };
    window.__setCam = (p, l) => { director.pos.set(...p); setCam(V(...p), V(...l)); };
    window.__shot = (p, l) => { setCam(V(...p), V(...l)); if (viewGun) viewGun.visible = false; render(); };
    window.__give = (k) => { if (me) giveGun(me, k); return Object.keys(WEAPONS); };
    window.__phase = (p) => { setupPhase(p); return objState(); };
    window.__H = H; window.__game = game;
    window.__ents = () => ents.map(e => ({ k: e.kind, n: e.name, a: e.alive, x: +e.x.toFixed(1), z: +e.z.toFixed(1), s: e.state, sus: +(e.sus || 0).toFixed(2), bag: !!e.bag }));
    window.__dbg = () => `${game.state} ${objState()} ` + ents.filter(e => e.kind !== 'manager').map(e => `${e.kind[0]}${e.alive ? '' : 'X'}(${e.x.toFixed(0)},${e.z.toFixed(0)})${e.target ? '!' : ''}${e.state ? e.state[0] : ''}`).join(' ');
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); window.__setCam(c.slice(0, 3), c.slice(3, 6)); }
    if (Q.get('pre')) { window.__sim(1 / 30, Math.round(+Q.get('pre') * 30)); }
    window.__ready = true; window.__scene = scene;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
