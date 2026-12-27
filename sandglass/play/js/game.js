// SANDGLASS — 5v5 courier rounds with grenades in a desert caravan town: attackers steal the intel case from a vault and run it out
// through one of two gates, defenders guard it and cut the runner off. Original game; all names, map and art are original.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import * as MAP from './map.js';
import { initAudio, sfx, setListener, audioCtx } from './audio.js';
import { loadAssets, makeGun, makeSoldier, makeCase, makeNade, getAsset } from './models.js';
import * as SK from './skins.js';
import { createArmory } from './armory.js';
import { RGBELoader } from './RGBELoader.js';

const Q = new URLSearchParams(location.search);
const GAME_ID = 'sandglass';
const MODE = Q.get('mode') || 'play';           // play | trailer | attract | pano | shot | armory
const CAPTURE = Q.has('capture');                // deterministic stepping driven by window.__step
const ARMORY_MODE = MODE === 'armory';           // capture of the crate opening (store art)
const SPECTATE = MODE !== 'play' && !ARMORY_MODE; // all six fighters are bots, camera is directed

// ---------- seeded random (deterministic for capture) ----------
let _s = (+Q.get('seed') || 1234) >>> 0;
const rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let _ls = (_s ^ 0x5bd1e995) >>> 0;   // finishes on bot guns draw from their own stream, so a seed plays out exactly as before
const lookRnd = () => { _ls = (_ls + 0x6D2B79F5) >>> 0; let t = _ls; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const dirFrom = (yaw, pitch) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- data ----------
export const WEAPONS = {
  pistol: { name: 'Algol .45', model: 'heavy', cls: 'pistol', price: 0, dmg: 46, rate: 0.28, auto: false, mag: 7, reserve: 35, spread: 0.009, recoil: 0.022, reload: 2.0, pen: 0.62, speed: 1.0, reward: 300, falloff: 0.88 },
  sawnoff: { name: 'Mizar Sawn-off', model: 'sawnoff', cls: 'shotgun', price: 1100, dmg: 19, pellets: 9, cone: 0.07, rate: 0.2, auto: false, mag: 2, reserve: 24, spread: 0.004, recoil: 0.045, reload: 2.1, pen: 0.4, speed: 0.98, reward: 900, falloff: 0.5, bot: 0.45 },
  vector: { name: 'Vega SMG', model: 'vector', cls: 'smg', price: 1750, dmg: 22, rate: 0.052, auto: true, mag: 30, reserve: 120, spread: 0.013, recoil: 0.005, reload: 2.1, pen: 0.55, speed: 0.98, reward: 600, falloff: 0.82 },
  autoshotgun: { name: 'Rigel Auto-12', model: 'autoshotgun', cls: 'shotgun', price: 2100, dmg: 14, pellets: 8, cone: 0.05, rate: 0.24, auto: true, mag: 8, reserve: 32, spread: 0.004, recoil: 0.03, reload: 3.0, pen: 0.45, speed: 0.93, reward: 900, falloff: 0.6, bot: 0.55 },
  carbine_ak: { name: 'Aldebaran 7.62', model: 'carbine_ak', cls: 'rifle', price: 2700, dmg: 36, rate: 0.1, auto: true, mag: 30, reserve: 90, spread: 0.0055, recoil: 0.0095, reload: 2.5, pen: 0.8, speed: 0.92, reward: 300, falloff: 0.97 },
  burst: { name: 'Altair Burst', model: 'burst', cls: 'rifle', price: 3000, dmg: 33, rate: 0.065, burst: 3, burstCd: 0.32, auto: false, mag: 30, reserve: 90, spread: 0.0035, recoil: 0.0055, reload: 2.6, pen: 0.78, speed: 0.93, reward: 300, falloff: 0.98 },
  boltwood: { name: 'Deneb .308', model: 'boltwood', cls: 'sniper', price: 4200, dmg: 115, rate: 1.2, auto: false, mag: 5, reserve: 20, spread: 0.0014, recoil: 0.05, reload: 3.2, pen: 0.9, speed: 0.85, reward: 200, falloff: 1.0, bot: 0.35 },
  lmg: { name: 'Antares LMG', model: 'lmg', cls: 'lmg', price: 4800, dmg: 34, rate: 0.09, auto: true, mag: 100, reserve: 100, spread: 0.0075, recoil: 0.0075, reload: 5.0, pen: 0.82, speed: 0.82, reward: 300, falloff: 0.97, bot: 0.6 },
};
// grenades: one of each per fighter, bought in the buy phase
const NADES = {
  he: { name: 'Frag grenade', short: 'FRAG', price: 300, fuse: 1.6, key: 'KeyG' },
  flash: { name: 'Flashbang', short: 'FLASH', price: 200, fuse: 1.3, key: 'KeyF' },
  smoke: { name: 'Smoke grenade', short: 'SMOKE', price: 300, fuse: 1.4, key: 'KeyC' },
};
const NADE_KEYS = Object.keys(NADES);
const FRAG_W = { name: 'Frag', pen: 0.4, reward: 300 };
const BUY = Object.keys(WEAPONS).filter(k => k !== 'pistol').concat('pistol');   // buy-menu order (digit keys 2..)
const PRIMARY = Object.keys(WEAPONS).filter(k => WEAPONS[k].cls !== 'pistol');
function weightedGun(list) { const wt = list.map(k => (WEAPONS[k].bot ?? 1) * (0.4 + WEAPONS[k].price / 3000)); let r = rnd() * wt.reduce((a, b) => a + b, 0), i = 0; while ((r -= wt[i]) > 0 && i < wt.length - 1) i++; return list[i]; }
const ARMOR_PRICE = 650;
const TEAMS = [{ name: 'Dune Jackals', color: 0xb8642a, css: '#f09a56' }, { name: 'Kasbah Guard', color: 0x2e3f7a, css: '#7c9cf0' }];
const NAMES = ['Haboob', 'Mirage', 'Scarab', 'Falcon', 'Khamsin', 'Simoom', 'Ibex', 'Fennec', 'Saker', 'Jackal', 'Caracal', 'Onyx', 'Amber', 'Flint'];
const DIFF = {
  easy: { react: 0.75, turn: 2.6, err: 0.032, head: 0.08 },
  normal: { react: 0.45, turn: 4.5, err: 0.02, head: 0.18 },
  hard: { react: 0.26, turn: 7.5, err: 0.011, head: 0.32 },
};
const TEAM_SIZE = 5;
const ROUND_TIME = 105, BUY_TIME = 10, POST_TIME = 4.5, WIN_ROUNDS = 5, HALF = 4;
const GRAB_R = 1.1, RETURN_T = 20, OVERTIME = 25, CARRY_SPEED = 0.88;   // pick-up radius, auto-return of a dropped case, overtime cap while it is carried, runner speed

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, powerPreference: 'high-performance' });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x9ea3a8, 90, 720);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 2200);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);

// sky dome with sun
const SUN_DIR = new THREE.Vector3(-0.379, 0.766, 0.519).normalize();
const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sun: { value: SUN_DIR } },
  vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 v; uniform vec3 sun;
    void main(){ float h = clamp(v.y,0.,1.);
      vec3 col = mix(vec3(0.96,0.72,0.5), vec3(0.32,0.5,0.75), pow(h,0.55));
      float s = max(dot(v,sun),0.); col += vec3(1.,0.75,0.45)*pow(s,8.)*0.45 + vec3(1.,0.95,0.85)*pow(s,900.)*4.;
      if(v.y<0.) col = mix(vec3(0.85,0.66,0.5), vec3(0.2,0.3,0.38), clamp(-v.y*4.,0.,1.));
      gl_FragColor = vec4(col,1.); }`,
}));
scene.add(sky);
scene.add(new THREE.HemisphereLight(0xbcd2f0, 0x8a6a4a, 1.25));
const sunLight = new THREE.DirectionalLight(0xfff0dc, 2.4); sunLight.position.copy(SUN_DIR).multiplyScalar(50); scene.add(sunLight);
{ // cheap environment map so metal/PBR materials read well
  const pm = new THREE.PMREMGenerator(renderer); const envScene = new THREE.Scene();
  envScene.add(sky.clone()); envScene.add(new THREE.HemisphereLight(0xbcd2f0, 0x8a6a4a, 2));
  scene.environment = pm.fromScene(envScene, 0.04).texture;
}

// ---------- shared FX ----------
function spriteTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX_FLASH = spriteTex([[0, 'rgba(255,250,220,1)'], [0.25, 'rgba(255,190,90,.9)'], [1, 'rgba(255,120,30,0)']]);
const TEX_DUST = spriteTex([[0, 'rgba(200,185,160,.8)'], [1, 'rgba(200,185,160,0)']]);
const TEX_SMOKE = spriteTex([[0, 'rgba(206,210,214,.96)'], [0.55, 'rgba(192,197,202,.78)'], [1, 'rgba(185,190,196,0)']]);
const TEX_BLOOD = spriteTex([[0, 'rgba(150,10,10,.9)'], [1, 'rgba(120,0,0,0)']]);
const fx = [];
function puff(tex, pos, size, life, grow = 1.5, add = false) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.position.copy(pos); s.scale.setScalar(size); scene.add(s); fx.push({ o: s, life, max: life, size, grow });
}
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending });
function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a.clone().lerp(b, 0.08), b]);
  const l = new THREE.Line(g, tracerMat.clone()); scene.add(l); fx.push({ o: l, life: 0.06, max: 0.06, line: true });
}
function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.life -= dt; const k = f.life / f.max;
    if (f.line) f.o.material.opacity = k * 0.85;
    else { f.o.material.opacity = k; f.o.scale.setScalar(f.size * (1 + (1 - k) * f.grow)); }
    if (f.life <= 0) { scene.remove(f.o); f.o.geometry?.dispose?.(); f.o.material.dispose(); fx.splice(i, 1); }
  }
}
const muzzleLight = new THREE.PointLight(0xffb060, 0, 6, 2); scene.add(muzzleLight);

// ---------- entities ----------
let ents = [], me = null, diff = DIFF.normal;
const game = { state: 'menu', t: 0, roundT: 0, round: 0, score: [0, 0], side: ['atk', 'def'], lossStreak: [0, 0], site: 'A', winner: -1,
  case: { state: 'vault', carrier: null, x: 0, z: 0, dropT: 0, grabbed: false, gate: -1, beepT: 0 }, cap: { prog: 0 }, feed: [], msg: null };

function newEnt(team, isPlayer, name) {
  const e = { team, isPlayer, name, hp: 100, armor: 0, money: 800, alive: true, x: 0, z: 0, yaw: 0, pitch: 0, kills: 0, deaths: 0,
    gun: null, nades: { he: 0, flash: 0, smoke: 0 }, nadeSel: 'he', blind: 0, thrown: {}, cd: 0, reload: 0, recoil: 0, burstN: 0, stepT: 0, vx: 0, vz: 0,
    path: null, pi: 0, repath: 0, goal: null, target: null, seeT: 0, lastSeen: null, strafe: 1, strafeT: 0, burst: 0, burstPause: 0, hold: null, think: 0, walkPh: 0 };
  if (!isPlayer || SPECTATE) {
    e.mesh = makeSoldier(TEAMS[team].color); scene.add(e.mesh);
    e.parts = {}; e.mesh.traverse(o => { if (o.name) e.parts[o.name] = o; });
  }
  giveGun(e, 'pistol');
  return e;
}
function giveGun(e, key) {
  const w = WEAPONS[key]; e.gun = { key, mag: w.mag, reserve: w.reserve };
  e.look = e.isPlayer && !SPECTATE ? SK.equipped(key) : SK.randomLook(lookRnd, SPECTATE ? 0.85 : 0.4);
  if (e.mesh) {
    if (e.gunMesh) e.gunMesh.parent.remove(e.gunMesh);
    e.gunMesh = makeGun(WEAPONS[key].model || key); if (e.look) SK.applySkin(e.gunMesh, e.look.finish, e.look.wear); (e.parts.gunMount || e.mesh).add(e.gunMesh);
  }
  if (e === viewOwner()) setViewGun(key);
}
const sideOf = (e) => game.side[e.team];
const enemiesOf = (e) => ents.filter(o => o.team !== e.team && o.alive);
const eyeY = (e) => (e.isPlayer && !SPECTATE && renderer.xr.isPresenting) ? camWorld().y : 1.64;
const camWorld = (() => { const v = new THREE.Vector3(); return () => camera.getWorldPosition(v); })();

// ---------- view weapon (player or directed camera) ----------
let viewGun = null, viewGunKey = null, viewGunOwner = null, viewKick = 0;
const ctrl = { left: null, right: null, leftGrip: null, rightGrip: null };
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
// returns {t, ent, part}
function hitEnts(shooter, o, d, maxT) {
  let best = { t: maxT, ent: null, part: null };
  for (const e of ents) {
    if (!e.alive || e === shooter || e.team === shooter.team) continue;
    const hy = e.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().y : 1.62;
    let hx = e.x, hz = e.z;
    if (e.isPlayer && !SPECTATE && renderer.xr.isPresenting) { const c = camWorld(); hx = c.x; hz = c.z; }
    // head sphere
    const ox = o.x - hx, oy = o.y - hy, oz = o.z - hz, r = 0.15;
    const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - c;
    if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < best.t) best = { t, ent: e, part: 'head' }; }
    // body cylinder
    const top = hy - 0.17, R = 0.25;
    const ax = o.x - e.x, az = o.z - e.z, A = d.x * d.x + d.z * d.z;
    if (A > 1e-6) {
      const B = ax * d.x + az * d.z, C = ax * ax + az * az - R * R, D = B * B - A * C;
      if (D >= 0) {
        for (const t of [(-B - Math.sqrt(D)) / A, (-B + Math.sqrt(D)) / A]) {
          if (t <= 0 || t >= best.t) continue;
          const y = o.y + d.y * t;
          if (y >= 0 && y <= top) { best = { t, ent: e, part: y > top * 0.58 ? 'body' : 'legs' }; break; }
        }
      }
    }
  }
  return best;
}

function fire(e, origin, dir) {
  const w = WEAPONS[e.gun.key];
  if (e.cd > 0 || e.reload > 0 || !e.alive) return false;
  if (e.gun.mag <= 0) { if (e === viewOwner() && e.isPlayer) sfx.empty(); startReload(e); e.cd = 0.25; return false; }
  e.gun.mag--; e.cd = w.rate;
  if (w.burst) { e.burstN++; if (e.burstN >= w.burst || e.gun.mag <= 0) { e.burstN = 0; e.cd = w.burstCd; } }
  const moving = Math.hypot(e.vx, e.vz) > 1;
  const spread = w.spread + e.recoil + (moving ? (w.auto ? 0.02 : 0.012) : 0) + (e.isPlayer && !SPECTATE ? 0 : diff.err * (e.target ? 1 : 1.5));
  const aim = dir.clone();
  aim.x += (rnd() - 0.5) * 2 * spread; aim.y += (rnd() - 0.5) * 2 * spread; aim.z += (rnd() - 0.5) * 2 * spread; aim.normalize();
  e.recoil = Math.min(e.recoil + w.recoil, 0.06);
  const fromView = e === viewOwner();
  const muz = fromView ? muzzleWorld() : (e.gunMesh ? e.gunMesh.getObjectByName('muzzle').getWorldPosition(new THREE.Vector3()) : origin);
  const hits = new Map(); let anyHit = null;
  for (let pi = 0; pi < (w.pellets || 1); pi++) {
    const d = aim.clone();
    if (w.pellets) { d.x += (rnd() - 0.5) * 2 * w.cone; d.y += (rnd() - 0.5) * 2 * w.cone; d.z += (rnd() - 0.5) * 2 * w.cone; d.normalize(); }
    const dm = MAP.rayMap(origin.x, origin.y, origin.z, d.x, d.y, d.z, 150);
    const h = hitEnts(e, origin, d, dm);
    const end = origin.clone().addScaledVector(d, h.t);
    if (pi < 4 || !w.pellets) tracer(muz, end);
    if (h.ent) {
      const mult = h.part === 'head' ? (w.pellets ? 2 : 4) : h.part === 'legs' ? 0.75 : 1;
      const dmg = w.dmg * mult * Math.pow(w.falloff, h.t / 10);
      const acc = hits.get(h.ent) || { dmg: 0, head: false }; acc.dmg += dmg; acc.head ||= h.part === 'head'; acc.part = acc.head ? 'head' : h.part; hits.set(h.ent, acc);
      puff(TEX_BLOOD, end, 0.3, 0.25, 1); anyHit = acc;
    } else if (dm < 150 && pi < 4) puff(TEX_DUST, end, 0.25, 0.35, 2);
  }
  puff(TEX_FLASH, muz, w.pellets ? 0.34 : w.dmg > 60 ? 0.32 : 0.22, 0.05, 0.5, true);
  muzzleLight.position.copy(muz); muzzleLight.intensity = 6;
  sfx.shot(w.model || e.gun.key, fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: w.cls === 'lmg' ? 'rifle' : w.cls, d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + 0.5 + w.recoil * 10, 1.5);
  // alert enemies who hear the shot
  for (const o of ents) if (o.team !== e.team && o.alive && !o.isPlayer && Math.hypot(o.x - e.x, o.z - e.z) < 20) o.lastSeen = { x: e.x, z: e.z, t: game.t };
  for (const [ent, acc] of hits) damage(ent, e, acc.dmg, acc.part, w);
  if (anyHit && e.isPlayer && !SPECTATE) { if (anyHit.head) sfx.headshot(); else sfx.hit(); hitMarker(anyHit.head); }
  if (e.isPlayer && !SPECTATE) haptic('right', w.pellets || w.dmg > 60 ? 1 : 0.55, w.pellets || w.dmg > 60 ? 90 : 35);
  return true;
}
function startReload(e) {
  const w = WEAPONS[e.gun.key];
  if (e.reload > 0 || e.gun.mag >= w.mag || e.gun.reserve <= 0) return;
  e.reload = w.reload; e.burstN = 0; if (e === viewOwner()) sfx.reload();
}
function damage(v, a, dmg, part, w) {
  if (!v.alive) return;
  if (v.armor > 0 && part !== 'legs') { const absorbed = dmg * (1 - w.pen); v.armor = Math.max(0, v.armor - absorbed * 0.5); dmg -= absorbed; }
  v.hp -= dmg;
  if (!v.isPlayer || SPECTATE) { v.lastSeen = { x: a.x, z: a.z, t: game.t }; v.yawHint = yawTo(a.x - v.x, a.z - v.z); }
  if (v.isPlayer && !SPECTATE) { sfx.hurt(); hurtFlash = 1; haptic('left', 0.8, 80); haptic('right', 0.8, 80); }
  if (v.hp <= 0) {
    v.hp = 0; v.alive = false; v.deaths++; a.kills++;
    if (a.isPlayer && !SPECTATE && a.team !== v.team) { SK.earn('kill'); if (part === 'head') SK.earn('headshot'); }
    a.money = Math.min(16000, a.money + w.reward);
    game.feed.unshift({ t: game.t, a: a.name, at: a.team, v: v.name, vt: v.team, w: w.name, hs: part === 'head' });
    if (game.feed.length > 5) game.feed.pop();
    if (v.mesh) { v.dieT = 0; v.dieDir = rnd() < 0.5 ? 1 : -1; }
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'kill', hs: part === 'head' });
    if (game.case.state === 'carried' && game.case.carrier === v) dropCase(v);
    if (v.isPlayer && !SPECTATE) showMsg('ELIMINATED', 'Wait for the next round', 3.5, '#ff6a55');
    checkRoundEnd();
  }
}

// ---------- round flow ----------
function newMatch(level) {
  diff = DIFF[level] || DIFF.normal;
  for (const e of ents) e.mesh && scene.remove(e.mesh);
  ents = [];
  const names = [...NAMES].sort(() => rnd() - 0.5);
  if (!SPECTATE) { me = newEnt(0, true, 'You'); ents.push(me); setViewGun(me.gun.key); }
  for (let i = SPECTATE ? 0 : 1; i < TEAM_SIZE; i++) ents.push(newEnt(0, false, names.pop()));
  for (let i = 0; i < TEAM_SIZE; i++) ents.push(newEnt(1, false, names.pop()));
  game.score = [0, 0]; game.round = 0; game.lossStreak = [0, 0];
  game.side = rnd() < 0.5 ? ['atk', 'def'] : ['def', 'atk'];
  if (Q.get('side') === 'def') game.side = ['def', 'atk'];
  if (Q.get('side') === 'atk') game.side = ['atk', 'def'];
  startRound();
}
function startRound() {
  game.round++; game.roundT = ROUND_TIME; game.state = SPECTATE && MODE !== 'attract' ? 'live' : 'buy'; game.buyT = BUY_TIME; game.winner = -1;
  game.site = rnd() < 0.5 ? 'A' : 'B'; game.execute = false; let si = 0;
  const sp = { atk: [...MAP.SPAWNS.atk], def: [...MAP.SPAWNS.def] };
  const H = MAP.HOLDS, hs = H[game.site], oth = H[game.site === 'A' ? 'B' : 'A'];
  const holds = [hs[0], hs[1], hs[2], H.mid[Math.floor(rnd() * 3)], rnd() < 0.5 ? oth[1] : hs[Math.floor(rnd() * 3)]];
  game.cap.prog = 0;
  clearNades();
  let hi = 0;
  for (const e of ents) {
    const s = sp[sideOf(e)].shift();
    if (!e.alive) { e.hp = 100; e.armor = 0; giveGun(e, 'pistol'); e.nades = { he: 0, flash: 0, smoke: 0 }; }
    e.blind = 0; e.thrown = {};
    e.alive = true; e.hp = 100; e.x = s[0]; e.z = s[1]; e.yaw = sideOf(e) === 'atk' ? 0 : Math.PI; e.pitch = 0;
    e.gun.mag = WEAPONS[e.gun.key].mag; e.gun.reserve = WEAPONS[e.gun.key].reserve;
    e.reload = 0; e.cd = 0; e.recoil = 0; e.burstN = 0; e.role = null; e.path = null; e.target = null; e.lastSeen = null; e.dieT = undefined; e.seeT = 0;
    e.hold = sideOf(e) === 'def' && !e.isPlayer ? holds[hi++ % holds.length] : null;
    e.offset = [rr(-1.5, 1.5), rr(-1.5, 1.5)];
    e.stage = sideOf(e) === 'atk' ? MAP.STAGES[game.site][si++ % 3] : null;
    if (e.mesh) { e.mesh.visible = true; e.mesh.rotation.set(0, e.yaw, 0); e.mesh.position.set(e.x, 0, e.z); }
    if (!e.isPlayer || SPECTATE) botBuy(e);
  }
  if (SPECTATE) for (const e of ents) { if (e.gun.key === 'pistol') giveGun(e, weightedGun(PRIMARY)); e.armor = 100; for (const k of NADE_KEYS) if (rnd() < 0.6) e.nades[k] = 1; }
  const s0 = MAP.SITES[game.site];
  Object.assign(game.case, { state: 'vault', carrier: null, x: s0.x, z: s0.z, dropT: 0, grabbed: false, gate: -1, beepT: 0 });
  if (me && !SPECTATE) placePlayer();
  const meSide = me ? sideOf(me) : 'atk';
  const sn = `${game.site} (${MAP.SITES[game.site].name})`;
  if (!SPECTATE) showMsg(`ROUND ${game.round} · CASE AT VAULT ${game.site}`, meSide === 'atk' ? `Attack: grab the case at vault ${sn} and run it out a gate` : `Defend vault ${sn} — the case must not leave town`, 3.2, TEAMS[0].css);
  game.feed = [];
}
function botBuy(e) {
  const prim = WEAPONS[e.gun.key].cls !== 'pistol';
  if (!prim) {
    const afford = PRIMARY.filter(k => WEAPONS[k].price <= e.money - 200);
    if (afford.length && (e.money >= 1900 || rnd() < 0.5)) { const k = weightedGun(afford); e.money -= WEAPONS[k].price; giveGun(e, k); }
    else {
      const side = BUY.filter(k => WEAPONS[k].cls === 'pistol' && WEAPONS[k].price > 0 && WEAPONS[k].price <= e.money - 1200);
      if (side.length && e.gun.key === 'pistol' && rnd() < 0.45) { const k = pick(side); e.money -= WEAPONS[k].price; giveGun(e, k); }
    }
  }
  if (e.armor < 50 && e.money >= ARMOR_PRICE) { e.money -= ARMOR_PRICE; e.armor = 100; }
  // utility: attackers favour smoke and flash, defenders frags and flash
  const pref = sideOf(e) === 'atk' ? ['smoke', 'flash', 'he'] : ['he', 'flash', 'smoke'];
  for (const k of pref) if (!e.nades[k] && e.money >= NADES[k].price + 300 && rnd() < 0.8) { e.money -= NADES[k].price; e.nades[k] = 1; }
}
function checkRoundEnd() {
  if (game.state !== 'live' && game.state !== 'planted') return;
  const alive = (side) => ents.some(e => e.alive && sideOf(e) === side);
  const atkTeam = game.side.indexOf('atk'), defTeam = 1 - atkTeam;
  if (!alive('def')) return endRound(atkTeam, 'All defenders eliminated');
  if (!alive('atk') && game.state !== 'planted') return endRound(defTeam, 'All attackers eliminated');
}
function endRound(winner, reason) {
  (window.__rounds ||= []).push({ r: game.round, winner, side: game.side[winner], reason, t: +(ROUND_TIME - game.roundT).toFixed(1), kills: game.feed.length });
  game.state = 'post'; game.postT = POST_TIME; game.winner = winner;
  game.score[winner]++;
  const loser = 1 - winner;
  game.lossStreak[winner] = 0; game.lossStreak[loser] = Math.min(game.lossStreak[loser] + 1, 4);
  for (const e of ents) {
    if (e.team === winner) e.money += 3250;
    else e.money += 1400 + 500 * (game.lossStreak[loser] - 1) + (game.case.grabbed && game.side[e.team] === 'atk' ? 700 : 0);
    e.money = Math.min(16000, e.money);
  }
  if (!SPECTATE) {
    const won = winner === me.team;
    if (won) SK.earn('round');
    (won ? sfx.roundWin : sfx.roundLose)();
    showMsg(won ? 'ROUND WON' : 'ROUND LOST', reason, POST_TIME, won ? '#7fe08a' : '#ff6a55');
  }
}
function afterPost() {
  if (game.score[0] >= WIN_ROUNDS || game.score[1] >= WIN_ROUNDS) {
    if (SPECTATE) { window.__matchOver = (window.__matchOver || 0) + 1; if (MODE === 'attract') { newMatch(Q.get('level') || 'hard'); return; } game.state = 'over'; return; }
    SK.earn('match'); if (game.score[me.team] > game.score[1 - me.team]) SK.earn('win');
    game.lastEarn = SK.takeMatchEarnings();
    game.state = 'over'; showEnd(); return;
  }
  if (game.round === HALF) {
    game.side.reverse();
    for (const e of ents) { e.money = 800; e.armor = 0; e.alive = false; }
    if (!SPECTATE) showMsg('HALFTIME', 'Teams switch sides', 3, '#ffd36a');
  }
  startRound();
}

// ---------- bots ----------
function botUpdate(b, dt) {
  if (!b.alive) return;
  const w = WEAPONS[b.gun.key];
  const eye = new THREE.Vector3(b.x, 1.64, b.z);
  b.think -= dt;
  if (b.think <= 0) { // perception at ~8Hz
    b.think = 0.12 + rnd() * 0.04;
    let best = null, bd = 1e9;
    for (const o of enemiesOf(b)) {
      const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz);
      if (d > 75) continue;
      const a = Math.abs(angDiff(b.yaw, yawTo(dx, dz)));
      if (a > 1.25 && d > 4) continue;
      const oy = eyeY(o);
      const ox = o.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld() : null;
      const head = new THREE.Vector3(ox ? ox.x : o.x, oy, ox ? ox.z : o.z), chest = new THREE.Vector3(o.x, 1.15, o.z);
      if (((MAP.lineClear(eye, head) && !smokeBlocks(eye, head)) || (MAP.lineClear(eye, chest) && !smokeBlocks(eye, chest))) && d < bd) { best = o; bd = d; }
    }
    if (b.blind > 0.5) best = null;
    if (best !== b.target) { b.target = best; b.seeT = 0; }
    botNades(b);
    if (best) b.lastSeen = { x: best.x, z: best.z, t: game.t };
  }
  b.cd -= dt; b.recoil = Math.max(0, b.recoil - dt * 0.12);
  if (b.reload > 0) { b.reload -= dt; if (b.reload <= 0) { const need = w.mag - b.gun.mag, take = Math.min(need, b.gun.reserve); b.gun.mag += take; b.gun.reserve -= take; } }

  let moveTo = null, speed = 4.4 * w.speed * (sideOf(b) === 'atk' && !game.execute ? 0.7 : 1) * (b.blind > 0.5 ? 0.35 : 1) * (game.case.carrier === b ? CARRY_SPEED : 1);
  const t = b.target && b.target.alive ? b.target : null;
  const runGun = !!t && game.case.carrier === b && game.case.state === 'carried';   // the runner keeps running and shoots on the move
  if (t) {
    b.seeT += dt;
    const oy = eyeY(t), aimHead = (b.aimHead ??= rnd() < diff.head);
    const tx = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().x : t.x, tz = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().z : t.z;
    const ay = aimHead ? oy : 1.15;
    const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz);
    const wantYaw = yawTo(dx, dz), wantPitch = Math.atan2(ay - 1.64, dist);
    const dy = angDiff(b.yaw, wantYaw), dp = wantPitch - b.pitch, step = diff.turn * dt;
    b.yaw += clamp(dy, -step, step); b.pitch += clamp(dp, -step, step);
    // strafe while fighting
    b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = rr(0.5, 1.3); b.strafe = rnd() < 0.5 ? -1 : (rnd() < 0.3 ? 0 : 1); }
    if (runGun) { moveTo = botGoal(b); speed *= 0.8; }
    else if (WEAPONS[b.gun.key].cls !== 'sniper' && b.strafe) { const sx = Math.cos(b.yaw) * b.strafe, sz = -Math.sin(b.yaw) * b.strafe; moveTo = { x: b.x + sx, z: b.z + sz }; speed *= 0.45; }
    if (b.gun.mag === 0) startReload(b);
    const aligned = Math.abs(dy) < 0.06 && Math.abs(dp) < 0.06;
    if (b.seeT > diff.react && aligned && b.reload <= 0) {
      if (b.burstPause > 0) b.burstPause -= dt;
      else if (b.cd <= 0) {
        if (fire(b, eye, dirFrom(b.yaw, b.pitch))) {
          if (!w.auto && !w.burst) b.cd += w.rate * rr(0.6, 1.4);
          if (w.burst && !b.burstN) b.cd += rr(0.05, 0.3);
          if (w.auto && ++b.burst >= (dist > 20 ? 3 : 6)) { b.burst = 0; b.burstPause = rr(0.18, 0.4); b.aimHead = undefined; }
        }
      }
    }
  } else {
    b.aimHead = undefined;
    if (b.gun.mag < WEAPONS[b.gun.key].mag * 0.4) startReload(b);
    moveTo = botGoal(b);
    const anchor = sideOf(b) === 'def' && b.hold && game.case.state === 'vault' ? { x: b.hold[0], z: b.hold[1] } : { x: b.x, z: b.z };
    if (b.lastSeen && Math.hypot(b.lastSeen.x - anchor.x, b.lastSeen.z - anchor.z) > (sideOf(b) === 'def' ? 11 : 16)) b.lastSeen = null;
    if (b.lastSeen && game.t - b.lastSeen.t < 5 && game.case.carrier !== b && !(b.role === 'return' && game.case.state === 'dropped')) {
      moveTo = { x: b.lastSeen.x, z: b.lastSeen.z }; speed *= 0.8;
      if (Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z) < 1.5) b.lastSeen = null;
    }
    if (b.yawHint !== undefined) { b.yaw += clamp(angDiff(b.yaw, b.yawHint), -6 * dt, 6 * dt); if (Math.abs(angDiff(b.yaw, b.yawHint)) < 0.05) b.yawHint = undefined; }
    b.pitch *= 0.9;
  }
  b.vx = 0; b.vz = 0;
  if (moveTo) {
    if (t && !runGun) stepToward(b, moveTo.x, moveTo.z, speed, dt);
    else followPath(b, moveTo.x, moveTo.z, speed, dt, !t);
  }
  animateSoldier(b, dt);
}
function botGoal(b) {
  const cs = game.case, i = ents.indexOf(b), s = MAP.SITES[game.site];
  const gateOf = (c) => MAP.EXFIL[cs.gate >= 0 ? cs.gate : nearestGate(c.x, c.z)];
  if (sideOf(b) === 'atk') {
    if (cs.carrier === b) { const g = gateOf(b); return { x: g.x, z: g.z }; }
    if (!game.execute && b.stage && cs.state === 'vault') return { x: b.stage[0] + b.offset[0] * 0.5, z: b.stage[1] + b.offset[1] * 0.5 };
    if (cs.state === 'carried' || cs.state === 'out') {   // escort: clear the street a few metres ahead of the runner
      const c = cs.carrier, g = gateOf(c);
      const dx = g.x - c.x, dz = g.z - c.z, d = Math.hypot(dx, dz) || 1, ahead = Math.min(d, 3 + (i % 3) * 2.5);
      return { x: c.x + dx / d * ahead + b.offset[0], z: c.z + dz / d * ahead + b.offset[1] };
    }
    // case in the vault or lying in the street: go and take it
    const a = i * 2.1; return { x: cs.x + Math.cos(a) * 0.7, z: cs.z + Math.sin(a) * 0.7 };
  }
  // defenders
  if (cs.state === 'dropped') {   // the nearest two run to touch it, the others cover the gate it is closest to
    if (b.role === 'return') return { x: cs.x, z: cs.z };
    const ip = MAP.INTERCEPT[nearestGate(cs.x, cs.z)], p = ip[(b.slot ?? i) % ip.length]; return { x: p[0], z: p[1] };
  }
  if (cs.state === 'carried') {   // two chase the runner, the rest race to the cut-off points in front of its gate
    const c = cs.carrier;
    if (b.role === 'chase') return { x: c.x, z: c.z };
    const g = cs.gate >= 0 ? cs.gate : nearestGate(c.x, c.z), ip = MAP.INTERCEPT[g], p = ip[(b.slot ?? i) % ip.length]; return { x: p[0], z: p[1] };
  }
  // case still in the vault: hold angles; collapse on the vault once a team-mate has spotted attackers near it
  const threat = ents.some(e => e.alive && sideOf(e) === 'def' && e.lastSeen && game.t - e.lastSeen.t < 3 && Math.hypot(e.lastSeen.x - s.x, e.lastSeen.z - s.z) < 10);
  if (threat) { const a = i * 1.7; return { x: s.x + Math.cos(a) * 1.8, z: s.z + Math.sin(a) * 1.8 }; }
  if (b.hold) return { x: b.hold[0], z: b.hold[1] };
  return { x: s.x, z: s.z };
}
function nearestGate(x, z) { const E = MAP.EXFIL; return Math.hypot(E[0].x - x, E[0].z - z) <= Math.hypot(E[1].x - x, E[1].z - z) ? 0 : 1; }
function followPath(b, tx, tz, speed, dt, turn = true) {
  b.repath -= dt;
  if (!b.path || b.repath <= 0 || !b.goal || Math.hypot(b.goal.x - tx, b.goal.z - tz) > 2) {
    b.path = MAP.findPath(b.x, b.z, tx, tz); b.pi = 0; b.goal = { x: tx, z: tz }; b.repath = rr(2, 3.5);
  }
  let p = b.path[b.pi];
  while (p && Math.hypot(p.x - b.x, p.z - b.z) < 0.5) p = b.path[++b.pi];
  if (!p) return;
  if (b.pi === b.path.length - 1 && Math.hypot(p.x - b.x, p.z - b.z) < 0.8) return;
  stepToward(b, p.x, p.z, speed, dt);
  if (turn) b.yaw += clamp(angDiff(b.yaw, yawTo(p.x - b.x, p.z - b.z)), -5 * dt, 5 * dt);
}
function stepToward(b, tx, tz, speed, dt) {
  const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return;
  const s = Math.min(speed * dt, d);
  let nx = b.x + dx / d * s, nz = b.z + dz / d * s;
  for (const o of ents) { // separation
    if (o === b || !o.alive) continue;
    const ox = nx - o.x, oz = nz - o.z, od = Math.hypot(ox, oz);
    if (od < 0.65 && od > 1e-3) { nx += ox / od * (0.65 - od) * 0.5; nz += oz / od * (0.65 - od) * 0.5; }
  }
  const c = MAP.collide(nx, nz, 0.32);
  b.vx = (c.x - b.x) / dt; b.vz = (c.z - b.z) / dt; b.x = c.x; b.z = c.z;
}
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0);
function boneRot(bone, ang, axis = _ax) { if (!bone) return; bone.quaternion.copy(bone.userData.rest || bone.quaternion); bone.quaternion.multiply(_q.setFromAxisAngle(axis, ang)); }
function animateSoldier(b, dt) {
  const m = b.mesh; if (!m) return;
  m.position.set(b.x, 0, b.z); m.rotation.y = b.yaw;
  const sp = Math.hypot(b.vx, b.vz);
  b.walkPh += dt * sp * 2.2;
  const amt = Math.min(sp / 4, 1), sw = Math.sin(b.walkPh) * amt * 0.55;
  const P = b.parts, low = b.planting || b.defusing;
  if (m.userData.rigged) {
    const K = window.__boneSign || 1;
    boneRot(P.legL, K * (low ? 0.9 : sw)); boneRot(P.legR, K * (low ? 0.9 : -sw));
    boneRot(P.shinL, -K * (low ? 1.7 : Math.max(0, -Math.sin(b.walkPh)) * amt * 0.9)); boneRot(P.shinR, -K * (low ? 1.7 : Math.max(0, Math.sin(b.walkPh)) * amt * 0.9));
    boneRot(P.torso, -K * b.pitch * 0.6); boneRot(P.head, -K * b.pitch * 0.4);
    m.position.y = low ? -0.32 : Math.abs(Math.sin(b.walkPh)) * 0.025 * amt;
  } else {
    if (P.legL) { P.legL.rotation.x = sw; P.legR.rotation.x = -sw; }
    if (P.torso) P.torso.rotation.x = b.pitch * 0.5;
    if (P.head) P.head.rotation.x = b.pitch * 0.5;
    if (P.armR) { P.armR.rotation.set(1.2 + b.pitch * 0.5, 0, 0.12); P.armL.rotation.set(1.35 + b.pitch * 0.5, 0, 0.62); }
    if (P.hips) P.hips.position.y = low ? 0.6 : 0.92 + Math.abs(Math.sin(b.walkPh)) * 0.03 * amt;
  }
  b.stepT -= dt * sp;
  if (b.stepT <= 0 && sp > 2) { b.stepT = 1.6; if (!SPECTATE) sfx.step({ x: b.x, z: b.z }); }
}
function animateDeath(e, dt) {
  if (!e.mesh || e.dieT === undefined) return;
  e.dieT += dt;
  const k = Math.min(e.dieT / 0.45, 1);
  e.mesh.rotation.x = -k * 1.45 * (e.dieDir > 0 ? 1 : 1); e.mesh.position.y = 0.05 * k;
  if (e.dieT > 8) e.mesh.visible = false;
}

// ---------- intel case + exfil gates ----------
const caseMesh = new THREE.Group(); caseMesh.rotation.order = 'YZX'; caseMesh.scale.setScalar(1.25); scene.add(caseMesh);   // a large flight case: readable at range
const CASE_LED = new THREE.Vector3(0.13, 0.17, -0.068);   // beacon LED on the lid (case local frame)
const caseLight = new THREE.PointLight(0xff3a20, 0, 5, 2); caseLight.position.set(0.13, 0.4, -0.068); caseMesh.add(caseLight);
const TEX_GLOW = spriteTex([[0, 'rgba(255,110,80,1)'], [0.25, 'rgba(255,60,30,.55)'], [1, 'rgba(255,40,20,0)']]);
const caseGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
caseGlow.position.copy(CASE_LED); caseGlow.scale.setScalar(0.45); caseMesh.add(caseGlow);
function buildCaseMesh() {
  for (const c of [...caseMesh.children]) if (c !== caseLight && c !== caseGlow) caseMesh.remove(c);
  const m = makeCase();
  m.traverse(o => { if (o.isMesh && o.material) { const mt = o.material; mt.envMapIntensity = /alu/.test(mt.name) ? 0.65 : 0.8; if (/alu/.test(mt.name)) mt.roughness = 0.42; o.castShadow = false; } });
  caseMesh.add(m);
}
buildCaseMesh();
const ringMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
const GATE_COL = new THREE.Color(0x5cff8a);
const gateFx = MAP.EXFIL.map(g => {
  const grp = new THREE.Group(); grp.position.set(g.x, 0, g.z); scene.add(grp);
  const ring = new THREE.Mesh(new THREE.RingGeometry(g.r - 0.16, g.r, 64), ringMat(GATE_COL, 0.6)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.065; ring.renderOrder = 2; grp.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(g.r * 0.97, g.r, 5, 48, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { col: { value: GATE_COL }, k: { value: 0.3 } },
    vertexShader: 'varying float h; void main(){ h = uv.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying float h; uniform vec3 col; uniform float k; void main(){ gl_FragColor = vec4(col * k * pow(1.-h, 2.4) * 0.3, 1.); }' }));
  beam.position.y = 2.5; beam.renderOrder = 2; grp.add(beam);
  return { grp, ring, beam };
});
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1, t = clamp(((px - ax) * dx + (pz - az) * dz) / L, 0, 1); return Math.hypot(ax + dx * t - px, az + dz * t - pz); }
// the runner takes the gate with the shorter, quieter route: defenders its team can see count against a route
function chooseGate(c) {
  let best = 0, bs = 1e9;
  MAP.EXFIL.forEach((g, gi) => {
    let sc = Math.hypot(g.x - c.x, g.z - c.z);
    for (const d of ents) if (d.alive && d.team !== c.team && ents.some(a => a.alive && a.team === c.team && a.target === d) && segDist(d.x, d.z, c.x, c.z, g.x, g.z) < 7) sc += 14;
    if (sc < bs - (gi === game.case.gate ? -4 : 0)) { bs = sc; best = gi; }
  });
  return best;
}
function assignDefRoles(kind) {   // nearest two defenders take `kind` (chase / return), the rest get intercept slots
  const cs = game.case, src = cs.carrier || cs;
  const defs = ents.filter(e => e.alive && sideOf(e) === 'def' && !(e.isPlayer && !SPECTATE)).sort((a, b) => Math.hypot(a.x - src.x, a.z - src.z) - Math.hypot(b.x - src.x, b.z - src.z));
  defs.forEach((e, k) => { e.role = k < 2 ? kind : null; e.slot = k; e.path = null; });
}
function grabCase(e) {
  const cs = game.case, first = !cs.grabbed;
  Object.assign(cs, { state: 'carried', carrier: e, grabbed: true, dropT: 0 });
  cs.gate = e.isPlayer && !SPECTATE ? -1 : chooseGate(e); cs.replanT = 1.5;
  assignDefRoles('chase');
  for (const o of ents) if (sideOf(o) === 'atk') o.path = null;
  sfx.plant();
  if (first && e.isPlayer && !SPECTATE) SK.earn('objective');
  if (first && CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'plant', site: game.site });
  if (!SPECTATE) showMsg(e === me ? 'YOU HAVE THE CASE' : 'CASE TAKEN', e === me ? 'Run it out through a gate — west or east' : sideOf(me) === 'atk' ? `${e.name} has it — escort them to a gate` : `${e.name} has the case — cut them off!`, 2.4, '#ffb347');
}
function dropCase(v) {
  const cs = game.case, c = MAP.collide(v.x, v.z, 0.3);
  Object.assign(cs, { state: 'dropped', carrier: null, x: c.x, z: c.z, dropT: RETURN_T, gate: -1 });
  assignDefRoles('return');
  for (const o of ents) if (sideOf(o) === 'atk') o.path = null;
  if (!SPECTATE) showMsg('CASE DROPPED', sideOf(me) === 'atk' ? 'Pick it back up!' : 'Touch it to send it back to the vault', 2, '#ffb347');
}
function returnCase(by) {
  const cs = game.case, s = MAP.SITES[game.site];
  Object.assign(cs, { state: 'vault', carrier: null, x: s.x, z: s.z, dropT: 0, gate: -1 });
  for (const e of ents) { e.role = null; e.path = null; }
  if (by) by.money = Math.min(16000, by.money + 200);
  if (by && by.isPlayer && !SPECTATE) SK.earn('objective');
  sfx.buy();
  if (!SPECTATE) showMsg('CASE RETURNED', `Back in vault ${game.site}`, 2, '#7fb8ff');
}
function extract(c, k) {
  const g = MAP.EXFIL[k];
  game.case.state = 'out';
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'extract', d: +camWorld().distanceTo(new THREE.Vector3(g.x, 1, g.z)).toFixed(1) });
  puff(TEX_FLASH, new THREE.Vector3(c.x, 1.3, c.z), 1.6, 0.4, 3, true);
  c.money = Math.min(16000, c.money + 500);
  if (c.isPlayer && !SPECTATE) SK.earn('objective');
  endRound(game.side.indexOf('atk'), `Case extracted through the ${g.name.toLowerCase()}`);
}
function updateCase(dt) {
  const cs = game.case;
  if (cs.state === 'vault' || cs.state === 'dropped') {
    // attackers take it on contact; a defender touching a dropped case sends it home
    let grabber = null, returner = null, bd = GRAB_R;
    for (const e of ents) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - cs.x, e.z - cs.z); if (d >= GRAB_R) continue;
      if (sideOf(e) === 'atk') { if (d < bd) { bd = d; grabber = e; } }
      else if (cs.state === 'dropped') returner = e;
    }
    if (grabber) grabCase(grabber);
    else if (returner) returnCase(returner);
    else if (cs.state === 'dropped' && (cs.dropT -= dt) <= 0) returnCase(null);
  }
  if (cs.state === 'carried') {
    const c = cs.carrier; cs.x = c.x; cs.z = c.z;
    if (!c.isPlayer || SPECTATE) { cs.replanT -= dt; if (cs.replanT <= 0) { cs.replanT = 1.5; const g = chooseGate(c); if (g !== cs.gate) { cs.gate = g; c.path = null; } } }
    const g = MAP.EXFIL[nearestGate(c.x, c.z)], s = MAP.SITES[game.site];
    game.cap.prog = clamp(1 - Math.hypot(g.x - c.x, g.z - c.z) / Math.max(1, Math.hypot(g.x - s.x, g.z - s.z)), 0, 1);
    for (const [k, G] of MAP.EXFIL.entries()) if (Math.hypot(c.x - G.x, c.z - G.z) < G.r) { extract(c, k); return; }
  } else game.cap.prog = 0;
  cs.beepT -= dt;   // tracking beacon
  if (cs.state !== 'vault' && cs.beepT <= 0) { cs.beepT = cs.state === 'dropped' ? 0.6 : 1.3; if (!SPECTATE) sfx.beep({ x: cs.x, z: cs.z }); cs.flash = 0.12; }
}
function updateCaseFx(dt) {
  const cs = game.case, c = cs.carrier, carried = (cs.state === 'carried' || cs.state === 'out') && c;
  caseMesh.visible = game.state !== 'menu';
  if (carried) {   // strapped upright on the runner's back, handle up, lid facing out
    const fpv = c === viewOwner() && (!SPECTATE || (director.shot && director.shot.kind === 'fp'));
    caseMesh.visible = caseMesh.visible && !fpv && (c.alive || cs.state === 'out');
    const bx = Math.sin(c.yaw), bz = Math.cos(c.yaw);
    caseMesh.position.set(c.x + bx * 0.2, 1.2 + (c.mesh ? c.mesh.position.y : 0), c.z + bz * 0.2);
    caseMesh.rotation.set(Math.PI / 2, c.yaw, Math.PI);
  } else { caseMesh.position.set(cs.x, 0.025, cs.z); caseMesh.rotation.set(0, 0.5, 0); }
  cs.flash = (cs.flash || 0) - dt;
  const pulse = cs.state === 'vault' ? 0.5 + 0.5 * Math.sin(game.t * 3) : cs.flash > 0 ? 1 : 0.15;
  caseLight.intensity = cs.state === 'carried' ? (cs.flash > 0 ? 3 : 0) : 1.2 + 2.5 * pulse;
  caseGlow.material.opacity = 0.35 + 0.65 * pulse; caseGlow.scale.setScalar(cs.state === 'carried' ? 0.3 : 0.45 + 0.25 * pulse);
  const hot = cs.state === 'carried' || cs.state === 'out';
  for (const gf of gateFx) {
    gf.grp.visible = game.state !== 'menu';
    gf.beam.material.uniforms.k.value += ((hot ? 1 : 0.28) * (0.85 + 0.15 * Math.sin(game.t * 4)) - gf.beam.material.uniforms.k.value) * Math.min(1, dt * 4);
    gf.ring.material.opacity = hot ? 0.55 + 0.3 * Math.abs(Math.sin(game.t * 5)) : 0.4;
  }
}
// ---------- grenades ----------
const projs = [], smokes = [], _smCam = new THREE.Vector3();
const G = 9.8;
function clearNades() {
  for (const p of projs) scene.remove(p.mesh); projs.length = 0;
  for (const s of smokes) for (const sp of s.sprites) scene.remove(sp); smokes.length = 0;
}
function insideBox(x, y, z) {
  for (const b of MAP.AABBS) if (x > b.minX - 0.05 && x < b.maxX + 0.05 && z > b.minZ - 0.05 && z < b.maxZ + 0.05 && y < b.maxY + 0.05) return true;
  return false;
}
function throwNade(e, type, origin, vel) {
  if (!e.nades[type]) return false;
  e.nades[type]--;
  const mesh = makeNade(type); mesh.position.copy(origin); scene.add(mesh);
  projs.push({ type, p: origin.clone(), v: vel.clone(), t: NADES[type].fuse, owner: e, mesh, spin: new THREE.Vector3(rr(-9, 9), rr(-9, 9), rr(-9, 9)) });
  if (e === viewOwner() || !SPECTATE) sfx.click();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'throw', nade: type });
  return true;
}
// launch velocity that lands near (tx,tz): lob angle th, speed capped
function lobVel(from, tx, tz, th) {
  const dx = tx - from.x, dz = tz - from.z, d = Math.max(1, Math.hypot(dx, dz));
  const v = Math.min(17, Math.sqrt(d * G / Math.sin(2 * th)) * 0.97);
  return new THREE.Vector3(dx / d * v * Math.cos(th), v * Math.sin(th), dz / d * v * Math.cos(th));
}
function updateProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const pr = projs[i], p = pr.p, v = pr.v;
    const sub = 3, h = dt / sub;
    for (let k = 0; k < sub; k++) {
      v.y -= G * h;
      const nx = p.x + v.x * h, ny = p.y + v.y * h, nz = p.z + v.z * h;
      if (insideBox(nx, p.y, p.z)) { v.x *= -0.45; v.z *= 0.8; } else p.x = nx;
      if (insideBox(p.x, p.y, nz)) { v.z *= -0.45; v.x *= 0.8; } else p.z = nz;
      if (ny < 0.05) { p.y = 0.05; if (v.y < -1.2) { v.y *= -0.38; v.x *= 0.62; v.z *= 0.62; } else { v.y = 0; v.x *= 0.9; v.z *= 0.9; } }
      else if (insideBox(p.x, ny, p.z)) { if (v.y < 0) { v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; } else v.y = 0; }
      else p.y = ny;
      if (Math.abs(p.x) > 26 || Math.abs(p.z) > 22) p.y -= 0; // flies off the deck: falls into the sea
    }
    pr.mesh.position.copy(p);
    const moving = v.lengthSq() > 0.05;
    if (moving) { pr.mesh.rotation.x += pr.spin.x * dt; pr.mesh.rotation.y += pr.spin.y * dt; pr.mesh.rotation.z += pr.spin.z * dt; }
    pr.t -= dt;
    if (pr.t <= 0 || p.y < -20) { if (p.y > -5) detonateNade(pr); scene.remove(pr.mesh); projs.splice(i, 1); }
  }
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i]; s.age += dt;
    s.r = Math.min(s.R, s.R * Math.min(1, s.age / 1.4)) * (s.age > s.life - 2 ? Math.max(0, (s.life - s.age) / 2) : 1);
    for (const sp of s.sprites) {
      const k = Math.min(1, s.age / 1.4);
      sp.position.set(s.x + sp.userData.o.x * k, sp.userData.o.y * (0.4 + 0.6 * k), s.z + sp.userData.o.z * k);
      sp.position.x += Math.sin(s.age * 0.4 + sp.userData.ph) * 0.25; sp.position.z += Math.cos(s.age * 0.33 + sp.userData.ph) * 0.25;
      sp.scale.setScalar(sp.userData.size * (0.5 + 0.5 * k));
      let op = sp.userData.op * (s.age > s.life - 2 ? Math.max(0, (s.life - s.age) / 2) : 1);
      if (SPECTATE) { camera.getWorldPosition(_smCam); op *= clamp((sp.position.distanceTo(_smCam) - 1.2) / 4.5, 0.08, 1); }
      sp.material.opacity = op;
      sp.material.rotation += dt * sp.userData.rs;
    }
    if (s.age >= s.life) { for (const sp of s.sprites) scene.remove(sp); smokes.splice(i, 1); }
  }
}
function detonateNade(pr) {
  const p = pr.p.clone(); p.y = Math.max(p.y, 0.15);
  const camD = +camWorld().distanceTo(p).toFixed(1);
  if (pr.type === 'he') {
    puff(TEX_FLASH, p.clone().setY(p.y + 0.4), 2.6, 0.35, 2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.6), 3.4, 1.6, 1.8); puff(TEX_DUST, p.clone().setY(p.y + 1.2), 2.4, 2.2, 2.2);
    muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = 40;
    sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); shake = Math.max(shake, clamp(1 - camD / 18, 0, 0.6));
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'frag', d: camD });
    const top = p.clone().setY(p.y + 0.35);
    for (const e of ents) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > 6.5) continue;
      if (!MAP.lineClear(top, new THREE.Vector3(e.x, 1.1, e.z)) && !MAP.lineClear(top, new THREE.Vector3(e.x, 0.4, e.z))) continue;
      if (e.team === pr.owner.team) continue;   // no friendly fire
      const dmg = 98 * Math.pow(1 - d / 6.5, 1.25);
      if (dmg > 1) damage(e, pr.owner, dmg, 'body', FRAG_W);
    }
  } else if (pr.type === 'flash') {
    puff(TEX_FLASH, p.clone().setY(p.y + 0.3), 3.2, 0.25, 1.5, true);
    muzzleLight.position.copy(p).setY(p.y + 0.5); muzzleLight.intensity = 60;
    sfx.flash(SPECTATE ? null : { x: p.x, z: p.z });
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'flash', d: camD });
    const src = p.clone().setY(p.y + 0.3);
    for (const e of ents) {
      if (!e.alive) continue;
      const eye = new THREE.Vector3(e.x, eyeY(e), e.z);
      const d = eye.distanceTo(src); if (d > 24) continue;
      if (!MAP.lineClear(src, eye) || smokeBlocks(src, eye)) continue;
      let yaw = e.yaw, pitch = e.pitch;
      if (e.isPlayer && !SPECTATE) { const q = new THREE.Quaternion(); camera.getWorldQuaternion(q); const eu = new THREE.Euler().setFromQuaternion(q, 'YXZ'); yaw = eu.y; pitch = eu.x; }
      const look = dirFrom(yaw, pitch), to = src.clone().sub(eye).normalize();
      const facing = look.dot(to);   // 1 = staring at it
      const k = (facing > 0.5 ? 1 : facing > 0 ? 0.55 : 0.18) * clamp(1.15 - d / 24, 0, 1);
      e.blind = Math.max(e.blind, 3.4 * k);
      if (!e.isPlayer || SPECTATE) { e.target = null; e.seeT = 0; }
    }
  } else if (pr.type === 'smoke') {
    sfx.smoke(SPECTATE ? null : { x: p.x, z: p.z });
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'smoke', d: camD });
    const s = { x: p.x, z: p.z, R: 3.3, r: 0, age: 0, life: 15, sprites: [] };
    for (let i = 0; i < 22; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_SMOKE, transparent: true, depthWrite: false, color: new THREE.Color().setHSL(0.58, 0.04, 0.78 + rnd() * 0.14), rotation: rnd() * 6 }));
      const a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * 2.3;
      sp.userData = { o: new THREE.Vector3(Math.cos(a) * rad, 0.5 + rnd() * 2.4, Math.sin(a) * rad), size: 2.6 + rnd() * 1.6, op: 0.82 + rnd() * 0.18, ph: rnd() * 6, rs: rr(-0.15, 0.15) };
      sp.renderOrder = 3; scene.add(sp); s.sprites.push(sp);
    }
    smokes.push(s);
  }
}
// segment a→b passes through an active smoke cloud?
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
// bot grenade decisions (called at the perception tick)
function botNades(b) {
  if (b.cd > 0.3 || b.reload > 0 || b.target || b.blind > 0.3) return;
  const side = sideOf(b), eye = new THREE.Vector3(b.x, 1.6, b.z);
  const cs = game.case;
  const toss = (type, tx, tz) => {
    const blocked = !MAP.lineClear(eye, new THREE.Vector3(tx, 1.2, tz));
    const th = blocked ? 0.95 : 0.6;
    b.yaw = yawTo(tx - b.x, tz - b.z);
    const o = eye.clone().add(dirFrom(b.yaw, 0).multiplyScalar(0.4));
    if (throwNade(b, type, o, lobVel(o, tx, tz, th))) { b.cd = 0.7; b.thrown[type] = true; return true; }
    return false;
  };
  if (side === 'atk' && game.execute && game.state === 'live' && cs.state === 'vault') {
    const s = MAP.SITES[game.site], ds = Math.hypot(b.x - s.x, b.z - s.z);
    if (b.nades.smoke && ds < 21 && ds > 9) {
      const spots = MAP.SMOKES[game.site]; const used = smokes.concat(projs.filter(p => p.type === 'smoke'));
      const spot = spots.find(sp => !used.some(u => Math.hypot((u.x ?? u.p.x) - sp[0], (u.z ?? u.p.z) - sp[1]) < 2.5));
      if (spot && Math.hypot(spot[0] - b.x, spot[1] - b.z) < 24) return toss('smoke', spot[0] + rr(-0.6, 0.6), spot[1] + rr(-0.6, 0.6));
    }
    if (b.nades.flash && ds < 13 && ds > 5 && rnd() < 0.5) {
      const h = pick(MAP.HOLDS[game.site]);
      return toss('flash', (h[0] + s.x) / 2, (h[1] + s.z) / 2);
    }
  }
  if (side === 'def' && b.lastSeen && game.t - b.lastSeen.t < 2.5) {
    const d = Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z);
    if (b.nades.he && d > 6 && d < 22 && rnd() < 0.35) return toss('he', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.flash && d > 6 && d < 15 && rnd() < 0.2) return toss('flash', b.lastSeen.x, b.lastSeen.z);
  }
  if (side === 'atk' && cs.state === 'carried' && cs.carrier !== b && b.nades.smoke && rnd() < 0.5) {
    const c = cs.carrier, ip = MAP.INTERCEPT[cs.gate >= 0 ? cs.gate : nearestGate(c.x, c.z)];
    const spot = ip.find(p => Math.hypot(p[0] - c.x, p[1] - c.z) > 5 && ents.some(d => d.alive && sideOf(d) === 'def' && Math.hypot(d.x - p[0], d.z - p[1]) < 6));
    if (spot) { const d = Math.hypot(spot[0] - b.x, spot[1] - b.z); if (d > 6 && d < 22) return toss('smoke', spot[0] + rr(-0.8, 0.8), spot[1] + rr(-0.8, 0.8)); }
  }
  if (side === 'def' && cs.state === 'carried' && b.nades.he && b.lastSeen && game.t - b.lastSeen.t < 1.5 && rnd() < 0.3) {
    const c = cs.carrier, d = Math.hypot(c.x - b.x, c.z - b.z);
    if (d > 6 && d < 20 && Math.hypot(b.lastSeen.x - c.x, b.lastSeen.z - c.z) < 4) return toss('he', c.x, c.z);
  }
}

// ---------- player (desktop + VR) ----------
const keys = {}; let mouseDX = 0, mouseDY = 0, mouseDown = false, locked = false;
let hurtFlash = 0, shake = 0, snapCooldown = 0;
const prevBtn = {};
function placePlayer() { rig.position.set(me.x, 0, me.z); rig.rotation.set(0, me.yaw, 0); camera.rotation.set(0, 0, 0); me.pitch = 0; if (!renderer.xr.isPresenting) camera.position.set(0, 1.65, 0); }
function haptic(hand, v, ms) {
  const s = renderer.xr.getSession(); if (!s) return;
  for (const src of s.inputSources) if (src.handedness === hand && src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0]) { try { src.gamepad.hapticActuators[0].pulse(v, ms); } catch (e) { } }
}
function readVR() {
  const s = renderer.xr.getSession(); const st = { lx: 0, ly: 0, rx: 0, ry: 0, lt: false, trig: false, a: false, b: false, x: false, y: false, grip: false };
  if (!s) return st;
  for (const src of s.inputSources) {
    const gp = src.gamepad; if (!gp) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    if (src.handedness === 'left') { st.lx = ax[0]; st.ly = ax[1]; st.x = btn(4); st.y = btn(5); st.lt = btn(0); }
    else { st.rx = ax[0]; st.ry = ax[1]; st.trig = btn(0); st.grip = btn(1); st.a = btn(4); st.b = btn(5); }
  }
  return st;
}
const edge = (name, v) => { const was = prevBtn[name]; prevBtn[name] = v; return v && !was; };

function playerUpdate(dt) {
  const vr = renderer.xr.isPresenting;
  const inp = vr ? readVR() : null;
  const w = WEAPONS[me.gun.key];
  // menus / buy in VR use the trigger
  if (vr && (game.state === 'menu' || game.state === 'over' || buyOpen)) {
    pointerUpdate(inp.trig);
  }
  if (vr && edge('b', inp.b) && game.state === 'buy') toggleBuy(!buyOpen);
  if (!me.alive || game.state === 'menu' || game.state === 'over') return;

  // ----- look -----
  if (!vr) {
    me.yaw -= mouseDX * 0.0022; me.pitch = clamp(me.pitch - mouseDY * 0.0022, -1.45, 1.45); mouseDX = mouseDY = 0;
    rig.rotation.y = me.yaw; camera.rotation.x = me.pitch + viewKick * 0.02;
  } else {
    snapCooldown -= dt;
    if (Math.abs(inp.rx) > 0.7 && snapCooldown <= 0) { // snap turn around the head
      const c = camWorld().clone(), ang = inp.rx > 0 ? -Math.PI / 4 : Math.PI / 4;
      rig.rotation.y += ang; rig.updateMatrixWorld(true);
      const c2 = camWorld(); rig.position.x += c.x - c2.x; rig.position.z += c.z - c2.z;
      snapCooldown = 0.3;
    } else if (Math.abs(inp.rx) < 0.3) snapCooldown = 0;
    const q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); me.yaw = e.y; me.pitch = e.x;
  }
  // ----- move -----
  const frozen = game.state === 'buy' || game.state === 'post';
  let mx = 0, mz = 0;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; }
  const len = Math.hypot(mx, mz);
  const speed = 4.6 * w.speed * ((!vr && keys.ShiftLeft) ? 0.5 : 1) * (game.case.carrier === me ? CARRY_SPEED : 1);
  let ox, oz;
  if (vr) { const c = camWorld(); ox = c.x; oz = c.z; } else { ox = rig.position.x; oz = rig.position.z; }
  let nx = ox, nz = oz;
  if (len > 0 && !frozen) {
    const k = Math.min(len, 1) / len, s = Math.sin(me.yaw), c = Math.cos(me.yaw);
    nx += (mx * c + mz * s) * k * speed * dt; nz += (-mx * s + mz * c) * k * speed * dt;
  }
  if (frozen && game.state === 'buy') { // stay in spawn during buy time
    const sp = MAP.SPAWNS[sideOf(me)][0]; const d = Math.hypot(nx - sp[0], nz - sp[1]); if (d > 4) { nx = sp[0] + (nx - sp[0]) * 4 / d; nz = sp[1] + (nz - sp[1]) * 4 / d; }
  }
  const col = MAP.collide(nx, nz, 0.3);
  rig.position.x += col.x - ox; rig.position.z += col.z - oz;
  me.vx = (col.x - ox) / dt; me.vz = (col.z - oz) / dt;
  me.x = col.x; me.z = col.z;
  if (Math.hypot(me.vx, me.vz) > 1.5) { me.stepT -= dt * Math.hypot(me.vx, me.vz); if (me.stepT <= 0) { me.stepT = 2; sfx.step(null); } }

  // ----- shoot / reload -----
  me.cd -= dt; me.recoil = Math.max(0, me.recoil - dt * 0.1);
  if (me.reload > 0) { me.reload -= dt; if (me.reload <= 0) { const need = w.mag - me.gun.mag, take = Math.min(need, me.gun.reserve); me.gun.mag += take; me.gun.reserve -= take; } }
  const trig = vr ? inp.trig : mouseDown;
  const trigEdge = edge('trig', trig);
  if (game.state !== 'buy' && game.state !== 'post' && !buyOpen && (w.burst ? (trigEdge && !me.burstN) || me.burstN > 0 : w.auto ? trig : trigEdge)) {
    let o, d;
    if (vr) { o = muzzleWorld(); d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
    else { o = camWorld().clone(); d = dirFrom(me.yaw, me.pitch); }
    fire(me, o, d);
  }
  if ((vr && edge('a', inp.a)) || (!vr && edge('r', keys.KeyR))) startReload(me);
  // ----- grenades: desktop G / F / C, VR Y cycles and left trigger throws -----
  if (game.state !== 'buy' && game.state !== 'post' && !buyOpen && me.cd < 0.3) {
    let throwType = null;
    if (!vr) { for (const k of NADE_KEYS) if (edge('n' + k, keys[NADES[k].key])) throwType = k; }
    else {
      if (edge('y', inp.y)) { const have = NADE_KEYS.filter(k => me.nades[k]); if (have.length) { me.nadeSel = have[(have.indexOf(me.nadeSel) + 1) % have.length]; sfx.click(); } }
      if (edge('lt', inp.lt)) throwType = me.nades[me.nadeSel] ? me.nadeSel : NADE_KEYS.find(k => me.nades[k]);
    }
    if (throwType && me.nades[throwType]) {
      let o, d;
      if (vr && ctrl.left) { o = ctrl.left.getWorldPosition(new THREE.Vector3()); d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.left.getWorldQuaternion(new THREE.Quaternion())); }
      else { o = camWorld().clone().add(dirFrom(me.yaw, me.pitch).multiplyScalar(0.4)); d = dirFrom(me.yaw, me.pitch + 0.12); }
      if (throwNade(me, throwType, o, d.multiplyScalar(keys.ShiftLeft ? 7 : 14).add(new THREE.Vector3(0, 1.2, 0)))) { me.cd = 0.5; haptic('left', 0.4, 40); }
      if (!me.nades[me.nadeSel]) me.nadeSel = NADE_KEYS.find(k => me.nades[k]) || 'he';
    }
  }

}

// ---------- UI: VR panels (canvas textures) ----------
function panel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  mesh.renderOrder = 10;
  return { mesh, g: c.getContext('2d'), c, tex, w, h, pw, ph, buttons: [] };
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
// wrist display (left controller)
const wrist = panel(0.17, 0.11, 512, 320);
// head-locked message strip
const msgP = panel(1.1, 0.3, 1100, 300); msgP.mesh.position.set(0, 0.28, -1.6);
// world menu (main, buy, end)
const menuP = panel(1.6, 1.2, 1280, 960);
const pointerLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.8 }));
pointerLine.scale.z = 3; pointerLine.visible = false;
const hurtSphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), new THREE.MeshBasicMaterial({ color: 0x900000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false }));
hurtSphere.renderOrder = 20; camera.add(hurtSphere);
const flashSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
flashSphere.renderOrder = 21; camera.add(flashSphere);

function drawMenu(kind) {
  const { g, pw, ph } = menuP; menuP.kind = kind; menuP.buttons = [];
  g.clearRect(0, 0, pw, ph);
  g.fillStyle = 'rgba(14,20,26,.92)'; rrect(g, 0, 0, pw, ph, 36); g.fill();
  g.strokeStyle = 'rgba(242,162,64,.6)'; g.lineWidth = 4; rrect(g, 4, 4, pw - 8, ph - 8, 34); g.stroke();
  g.textAlign = 'center'; g.fillStyle = '#f3ede2';
  const btn = (label, x, y, w, h, action, sub) => {
    g.fillStyle = action === 'armory' ? '#ffc23d' : '#f2a240'; rrect(g, x, y, w, h, 18); g.fill();
    g.fillStyle = '#0d1418'; g.font = `700 54px ${FONT}`; g.fillText(label, x + w / 2, y + h / 2 + (sub ? 2 : 18));
    if (sub) { g.font = `500 30px ${FONT}`; g.fillText(sub, x + w / 2, y + h / 2 + 40); }
    menuP.buttons.push({ x, y, w, h, action });
  };
  if (kind === 'main') {
    g.font = `800 150px ${FONT}`; g.fillText('SANDGLASS', pw / 2, 190);
    g.font = `500 40px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('5v5 courier rounds · desert caravan town · frags, flashes, smokes', pw / 2, 255);
    btn('EASY', 120, 300, 320, 150, 'easy'); btn('NORMAL', 480, 300, 320, 150, 'normal'); btn('HARD', 840, 300, 320, 150, 'hard');
    const P = SK.profile();
    btn('ARMORY', 440, 485, 400, 112, 'armory', P ? `${P.tokens.toLocaleString('en-US')} tokens · supply crates` : 'supply crates');
    g.textAlign = 'center';
    g.font = `500 34px ${FONT}`; g.fillStyle = '#c9c1b2';
    ['Left stick: move · Right stick: snap turn · Trigger: fire · A: reload', 'B: buy menu · Walk over the case to grab it · Left trigger: throw grenade · Y: pick grenade'].forEach((l, i) => g.fillText(l, pw / 2, 680 + i * 50));
    g.fillStyle = '#f2a240'; g.fillText('Point at a difficulty and pull the trigger', pw / 2, 830);
  } else if (kind === 'buy') {
    g.font = `800 80px ${FONT}`; g.fillText('BUY', pw / 2, 100);
    g.font = `600 44px ${FONT}`; g.fillStyle = '#7fe08a'; g.fillText(`$${me.money}`, pw / 2, 160);
    const items = buyItems();
    items.forEach(([k, name, price], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = 70 + col * 580, y = 190 + row * 112, can = me.money >= price && !owns(k), own = owns(k);
      g.fillStyle = own ? 'rgba(127,224,138,.95)' : can ? 'rgba(242,162,64,.95)' : 'rgba(90,90,90,.6)'; rrect(g, x, y, 560, 98, 16); g.fill();
      g.fillStyle = '#0d1418'; g.textAlign = 'left'; g.font = `700 40px ${FONT}`; g.fillText(name, x + 28, y + 50);
      g.font = `500 26px ${FONT}`; g.fillText(k === 'armor' ? 'GEAR' : NADES[k] ? 'GRENADE' : WEAPONS[k].cls.toUpperCase(), x + 28, y + 84);
      g.textAlign = 'right'; g.font = `700 40px ${FONT}`; g.fillText(price ? `$${price}` : 'free', x + 532, y + 64); g.textAlign = 'center';
      menuP.buttons.push({ x, y, w: 560, h: 98, action: 'buy:' + k });
    });
    g.font = `500 32px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('Press B to close', pw / 2, 910);
  } else if (kind === 'end') {
    const won = game.score[me.team] > game.score[1 - me.team];
    g.font = `800 140px ${FONT}`; g.fillStyle = won ? '#7fe08a' : '#ff6a55'; g.fillText(won ? 'VICTORY' : 'DEFEAT', pw / 2, 200);
    g.font = `700 80px ${FONT}`; g.fillStyle = '#f3ede2'; g.fillText(`${game.score[0]} — ${game.score[1]}`, pw / 2, 310);
    g.font = `500 40px ${FONT}`; g.fillText(`Your K/D: ${me.kills} / ${me.deaths}`, pw / 2, 380);
    const P = SK.profile();
    g.fillStyle = '#ffc23d'; g.fillText(`+${game.lastEarn || 0} armory tokens · ${P ? P.tokens.toLocaleString('en-US') : 0} total`, pw / 2, 440);
    btn('PLAY AGAIN', 120, 500, 320, 150, 'again'); btn('ARMORY', 480, 500, 320, 150, 'armory'); btn('MENU', 840, 500, 320, 150, 'menu');
  }
  menuP.tex.needsUpdate = true;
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
  const o = ctrl.right.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion()));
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
  if (['easy', 'normal', 'hard'].includes(a)) { lastLevel = a; hideMenus(); newMatch(a); }
  else if (a === 'again') { hideMenus(); newMatch(lastLevel); }
  else if (a === 'menu') { SK.takeMatchEarnings(); game.state = 'menu'; showMainMenu(); }
  else if (a === 'armory') openArmory();
  else if (a.startsWith('buy:')) {
    const k = a.slice(4);
    if (k === 'armor') { if (me.money >= ARMOR_PRICE && me.armor < 100) { me.money -= ARMOR_PRICE; me.armor = 100; sfx.buy(); } }
    else if (NADES[k]) { if (me.money >= NADES[k].price && !me.nades[k]) { me.money -= NADES[k].price; me.nades[k] = 1; me.nadeSel = k; sfx.buy(); } }
    else if (me.money >= WEAPONS[k].price && me.gun.key !== k) { me.money -= WEAPONS[k].price; giveGun(me, k); sfx.buy(); }
    drawMenu('buy'); renderBuyHTML();
  }
}
let lastLevel = 'normal', buyOpen = false, armory = null;
function openArmory() {
  if (!armory || armory.active) return;
  SK.takeMatchEarnings();
  hideMenus(); game.state = 'armory'; msgState = null; drawMsg();
  if (document.pointerLockElement) document.exitPointerLock();
  for (const e of ents) e.mesh && (e.mesh.visible = false);
  ents = []; me = null; caseMesh.visible = false; for (const gf of gateFx) gf.grp.visible = false;
  if (viewGun) viewGun.visible = false;
  wrist.mesh.visible = false; hurtSphere.material.opacity = 0; flashSphere.material.opacity = 0;
  $('hud').hidden = true;
  armory.enter();
}
const BUY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
const KEY_LABEL = (c) => c.replace('Digit', '').replace('Minus', '-').replace('Equal', '=');
function buyItems() { return [['armor', 'Armor + helmet', ARMOR_PRICE], ...NADE_KEYS.map(k => [k, NADES[k].name, NADES[k].price]), ...BUY.map(k => [k, WEAPONS[k].name, WEAPONS[k].price])]; }
function owns(k) { return k === 'armor' ? me.armor >= 100 : NADES[k] ? me.nades[k] > 0 : me.gun.key === k; }
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; document.getElementById('menu').hidden = true; document.getElementById('end').hidden = true; toggleBuy(false); }
function showMainMenu() {
  for (const e of ents) e.mesh && (e.mesh.visible = false);
  ents = []; me = null; caseMesh.visible = false; for (const gf of gateFx) gf.grp.visible = false;
  const mt = document.querySelector('#menu .tokens'); if (mt && SK.profile()) mt.textContent = SK.profile().tokens.toLocaleString('en-US');
  rig.position.set(0, 0, 19.5); rig.rotation.set(0, 0, 0); camera.position.set(0, renderer.xr.isPresenting ? 0 : 1.65, 0); camera.rotation.set(0, 0, 0);
  if (renderer.xr.isPresenting) { drawMenu('main'); placeMenu(); } else document.getElementById('menu').hidden = false;
  document.getElementById('end').hidden = true;
}
function showEnd() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (renderer.xr.isPresenting) { drawMenu('end'); placeMenu(); }
  else {
    const won = game.score[me.team] > game.score[1 - me.team];
    const el = document.getElementById('end'); el.hidden = false;
    el.querySelector('h2').textContent = won ? 'Victory' : 'Defeat';
    el.querySelector('.score').textContent = `${game.score[0]} — ${game.score[1]}`;
    el.querySelector('.kd').textContent = `Your K/D: ${me.kills} / ${me.deaths}`;
    const te = el.querySelector('.tokens'); if (te) te.textContent = `+${game.lastEarn || 0} armory tokens · ${SK.profile().tokens.toLocaleString('en-US')} total`;
  }
}
function toggleBuy(open) {
  buyOpen = open && game.state === 'buy' && !!me;
  if (renderer.xr.isPresenting) { if (buyOpen) { drawMenu('buy'); placeMenu(1.5); } else { scene.remove(menuP.mesh); pointerLine.visible = false; } }
  document.getElementById('buy').hidden = !buyOpen || renderer.xr.isPresenting;
  if (buyOpen && !renderer.xr.isPresenting) { renderBuyHTML(); if (document.pointerLockElement) document.exitPointerLock(); }
}
function renderBuyHTML() {
  const el = document.getElementById('buylist'); if (!el || !me) return;
  const items = buyItems().map((it, i) => [...it, KEY_LABEL(BUY_KEYS[i])]);
  el.innerHTML = items.map(([k, n, p, key]) => `<button data-buy="${k}" ${me.money < p && !owns(k) ? 'disabled' : ''} class="${owns(k) ? 'own' : ''}"><kbd>${key}</kbd><span>${n}<small>${k === 'armor' ? 'gear' : NADES[k] ? 'grenade' : WEAPONS[k].cls}</small></span><b>${p ? '$' + p : 'free'}</b></button>`).join('');
  document.getElementById('buymoney').textContent = '$' + me.money;
}

let msgState = null;
function showMsg(title, sub, dur, color) { msgState = { title, sub, until: game.t + dur, color }; drawMsg(); }
function drawMsg() {
  const { g, pw, ph } = msgP; g.clearRect(0, 0, pw, ph);
  const el = document.getElementById('msg');
  if (!msgState || game.t > msgState.until) { msgP.tex.needsUpdate = true; el.hidden = true; return; }
  g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 12;
  g.fillStyle = msgState.color; g.font = `800 120px ${FONT}`; g.fillText(msgState.title, pw / 2, 130);
  g.fillStyle = '#f3ede2'; g.font = `600 52px ${FONT}`; g.fillText(msgState.sub, pw / 2, 210);
  msgP.tex.needsUpdate = true;
  el.hidden = false; el.querySelector('b').textContent = msgState.title; el.querySelector('b').style.color = msgState.color; el.querySelector('span').textContent = msgState.sub;
}
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
function timerText() {
  if (game.state === 'buy') return 'BUY ' + Math.ceil(game.buyT);
  if (game.state === 'live' && game.roundT <= 0) return 'OVERTIME';
  return fmtT(game.roundT);
}
function drawWrist() {
  const { g, pw, ph } = wrist; g.clearRect(0, 0, pw, ph);
  g.fillStyle = 'rgba(10,14,18,.88)'; rrect(g, 0, 0, pw, ph, 26); g.fill();
  g.textAlign = 'left'; g.font = `700 44px ${FONT}`;
  g.fillStyle = TEAMS[0].css; g.fillText(game.score[0], 24, 54); g.fillStyle = '#f3ede2'; g.textAlign = 'center'; g.fillText(timerText().replace('💣 ', 'C4 '), pw / 2, 54);
  g.textAlign = 'right'; g.fillStyle = TEAMS[1].css; g.fillText(game.score[1], pw - 24, 54);
  g.textAlign = 'left'; g.fillStyle = me.hp > 30 ? '#f3ede2' : '#ff6a55'; g.font = `800 84px ${FONT}`; g.fillText(Math.ceil(me.hp), 24, 150);
  g.font = `500 30px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('HP   armor ' + Math.ceil(me.armor), 24, 186);
  g.textAlign = 'right'; g.fillStyle = '#f3ede2'; g.font = `800 84px ${FONT}`; g.fillText(me.reload > 0 ? '··' : me.gun.mag, pw - 24, 150);
  g.font = `500 30px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText(`/ ${me.gun.reserve}  ${WEAPONS[me.gun.key].name}`, pw - 24, 186);
  g.textAlign = 'left'; g.fillStyle = '#7fe08a'; g.font = `700 40px ${FONT}`; g.fillText('$' + me.money, 24, 250);
  g.textAlign = 'right'; g.fillStyle = sideOf(me) === 'atk' ? '#ffb347' : '#3fb7c6'; g.fillText((sideOf(me) === 'atk' ? 'ATK · ' : 'DEF · ') + caseLabel(), pw - 24, 250);
  g.textAlign = 'left'; g.font = `600 26px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText(NADE_KEYS.map(k => (me.nadeSel === k ? '▸' : '') + NADES[k].short + ' ' + me.nades[k]).join('   '), 24, 292);
  const prog = game.cap.prog;
  if (prog > 0) { g.fillStyle = '#333'; g.fillRect(24, 300, pw - 48, 14); g.fillStyle = TEAMS[game.side.indexOf('atk')].css; g.fillRect(24, 300, (pw - 48) * prog, 14); }
  wrist.tex.needsUpdate = true;
}
const $ = (id) => document.getElementById(id);
function drawHTMLHud() {
  const hud = $('hud'); hud.hidden = !me || game.state === 'menu' || renderer.xr.isPresenting;
  if (hud.hidden) return;
  $('sc0').textContent = game.score[0]; $('sc1').textContent = game.score[1]; $('timer').textContent = timerText();
  $('hp').textContent = Math.ceil(me.hp); $('armor').textContent = Math.ceil(me.armor);
  $('ammo').textContent = me.reload > 0 ? 'reloading' : `${me.gun.mag} / ${me.gun.reserve}`; $('wname').textContent = WEAPONS[me.gun.key].name;
  $('money').textContent = '$' + me.money;
  $('nades').innerHTML = NADE_KEYS.map(k => `<span class="${me.nades[k] ? '' : 'off'}"><kbd>${NADES[k].key.slice(3)}</kbd> ${NADES[k].short}</span>`).join(' ');
  const cs = game.case, atk = sideOf(me) === 'atk', vn = `vault ${game.site} · ${MAP.SITES[game.site].name}`;
  $('role').textContent = cs.state === 'carried' ? (cs.carrier === me ? 'You have the case · run it out · ' + gateHint() : atk ? `${cs.carrier.name} has the case · escort them out` : `${cs.carrier.name} has the case · cut them off`)
    : cs.state === 'dropped' ? `Case dropped · ${atk ? 'pick it up' : 'touch it to return it'} · ${Math.ceil(cs.dropT)}s`
    : (atk ? 'Attack · steal the case from ' : 'Defend · guard the case in ') + vn;
  const prog = game.cap.prog;
  $('prog').hidden = !prog; $('progbar').style.width = (prog * 100) + '%';
  $('feed').innerHTML = game.feed.map(f => `<div><b style="color:${TEAMS[f.at].css}">${esc(f.a)}</b> ${esc(f.w)}${f.hs ? ' ◎' : ''} <b style="color:${TEAMS[f.vt].css}">${esc(f.v)}</b></div>`).join('');
  $('alive').textContent = `${ents.filter(e => e.team === 0 && e.alive).length} v ${ents.filter(e => e.team === 1 && e.alive).length}`;
  $('dead').hidden = me.alive;
}
function caseLabel() { const cs = game.case; return cs.state === 'vault' ? 'CASE IN VAULT ' + game.site : cs.state === 'dropped' ? `CASE DOWN ${Math.ceil(cs.dropT)}s` : cs.carrier === me ? 'YOU HAVE IT' : 'CASE MOVING'; }
function gateHint() { return MAP.EXFIL.map(g => `${g.name.split(' ')[0]} ${Math.round(Math.hypot(g.x - me.x, g.z - me.z))} m`).join(' · '); }
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let hmT = 0;
function hitMarker(head) { const h = $('hitm'); h.classList.toggle('head', head); hmT = 0.15; }

// ---------- director (trailer / attract / pano capture) ----------
const director = { focus: null, shot: null, caption: '', title: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() };
const SHOTS = {
  get clean() { return this.trailer; },
  trailer: [
    { t: 0, d: 5, kind: 'fly', from: [38, 24, 62], to: [22, 14, 36], look: [-3, 2, -5], title: true },
    { t: 5, d: 6.5, kind: 'fp', side: 'atk', cap: '5v5 tactical rounds, built for VR' },
    { t: 11.5, d: 5, kind: 'track', cap: 'Eight guns — burst carbine, sawn-off, auto shotgun and more' },
    { t: 16.5, d: 6.5, kind: 'fp', side: 'def', cap: 'Steal the case — or cut off the runner' },
    { t: 23, d: 4, kind: 'orbit', cap: 'A desert caravan town at high noon' },
    { t: 27, d: 5, kind: 'fly', from: [-15, 10, 40], to: [-24, 16, 54], look: [-2, 4, -6], end: true },
  ],
  attract: [
    { t: 0, d: 8, kind: 'fp', side: 'atk' }, { t: 8, d: 6, kind: 'track' }, { t: 14, d: 8, kind: 'fp', side: 'def' }, { t: 22, d: 6, kind: 'orbit' },
  ],
};
function busiest(side) {
  const c = ents.filter(e => e.alive && (!side || sideOf(e) === side));
  let best = c[0], bd = 1e9;
  for (const e of c) for (const o of enemiesOf(e)) { const d = Math.hypot(o.x - e.x, o.z - e.z); if (d < bd) { bd = d; best = e; } }
  return best;
}
function directorUpdate(dt) {
  if (MODE === 'pano' || MODE === 'shot') { if (viewGun) viewGun.visible = false; for (const e of ents) if (e.mesh) e.mesh.visible = e.dieT === undefined || e.dieT < 8; return; }
  const list = SHOTS[MODE] || SHOTS.attract;
  const total = list[list.length - 1].t + list[list.length - 1].d;
  const tt = MODE === 'attract' ? director.clock % total : director.clock;
  const shot = list.find(s => tt >= s.t && tt < s.t + s.d) || list[list.length - 1];
  const k = clamp((tt - shot.t) / shot.d, 0, 1);
  if (shot !== director.shot) {   // the tracking shot follows the case runner when there is one
    const runner = game.case.state === 'carried' && game.case.carrier && game.case.carrier.alive ? game.case.carrier : null;
    director.shot = shot; director.focus = shot.kind === 'track' && runner ? runner : shot.kind === 'fp' || shot.kind === 'track' ? busiest(shot.side) : null; director.shotStart = tt;
  }
  if (director.focus && !director.focus.alive && director.clock - (director.focus.deathSeen ??= director.clock) > 0.8) director.focus = busiest(shot.side);
  const f = director.focus;
  camera.rotation.order = 'YXZ';
  if (viewGun) viewGun.visible = shot.kind === 'fp';
  for (const e of ents) if (e.mesh) e.mesh.visible = e.dieT === undefined || e.dieT < 8;
  if (shot.kind === 'fp' && f) {
    if (viewGunKey !== f.gun.key || viewGunOwner !== f) setViewGun(f.gun.key);
    if (f.mesh) f.mesh.visible = false;
    rig.position.set(f.x, 0, f.z); rig.rotation.set(0, 0, 0);
    camera.position.set(0, 1.64 + Math.sin(f.walkPh * 2) * 0.015, 0);
    director.fy = director.fy === undefined || director.shotStart === tt ? f.yaw : director.fy + angDiff(director.fy, f.yaw) * Math.min(1, dt * 14);
    camera.rotation.set(f.pitch + viewKick * 0.02, director.fy, 0);
  } else if (shot.kind === 'track' && f) {
    const back = dirFrom(f.yaw, 0).multiplyScalar(-2.6), side = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw)).multiplyScalar(0.9);
    const want = new THREE.Vector3(f.x, 1.9, f.z).add(back).add(side);
    want.y = 1.9;
    const c = MAP.collide(want.x, want.z, 0.3); want.x = c.x; want.z = c.z;
    director.pos.lerp(want, director.shotStart === tt ? 1 : Math.min(1, dt * 4));
    director.look.lerp(new THREE.Vector3(f.x, 1.4, f.z).add(dirFrom(f.yaw, 0).multiplyScalar(4)), director.shotStart === tt ? 1 : Math.min(1, dt * 5));
    setCam(director.pos, director.look);
  } else if (shot.kind === 'orbit') {
    if (director.shotStart === tt) { director.ox = game.case.x; director.oz = game.case.z; }
    director.ox += (game.case.x - director.ox) * Math.min(1, dt * 2); director.oz += (game.case.z - director.oz) * Math.min(1, dt * 2);
    const cx = director.ox, cz = director.oz, R = 10, tgt = new THREE.Vector3(cx, 0.8, cz);
    const at = (kk, H) => new THREE.Vector3(cx + Math.sin(0.6 + kk * 1.2) * R, H, cz + Math.cos(0.6 + kk * 1.2) * R);
    if (director.shotStart === tt) {   // lowest height whose whole arc stays out of buildings with a clear view of the case
      director.oh = [7.5, 9.5, 12, 15, 19].find(H => [0, 0.25, 0.5, 0.75, 1].every(kk => { const p = at(kk, H); return !insideBox(p.x, p.y, p.z) && MAP.lineClear(p, tgt); })) || 19;
    }
    setCam(at(k, director.oh), tgt);
  } else if (shot.kind === 'fly') {
    const e = k * k * (3 - 2 * k);
    const p = new THREE.Vector3(...shot.from).lerp(new THREE.Vector3(...shot.to), e);
    setCam(p, new THREE.Vector3(...shot.look));
  }
  // overlay text driven by sim time (captured into the video)
  const cap = $('cap'), logo = $('logo');
  if (MODE === 'trailer') {
    const fade = (a, b) => clamp(Math.min((tt - a) / 0.5, (b - tt) / 0.5), 0, 1);
    cap.textContent = shot.cap || ''; cap.style.opacity = shot.cap ? fade(shot.t + 0.4, shot.t + shot.d - 0.2) : 0;
    logo.hidden = false;
    logo.style.opacity = shot.title ? fade(shot.t + 0.8, shot.t + shot.d - 0.3) : shot.end ? clamp((tt - shot.t - 0.3) / 0.6, 0, 1) : 0;
    logo.classList.toggle('end', !!shot.end);
  }
}
function setCam(p, look) {
  rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.position.copy(p); camera.lookAt(look);
}

// ---------- main loop ----------
let last = performance.now(), wristT = 0;
function update(dt) {
  game.t += dt;
  if (SPECTATE) director.clock = (director.clock || 0) + dt;
  if (game.state === 'buy') { game.buyT -= dt; if (game.buyT <= 0) { game.state = 'live'; toggleBuy(false); } }
  else if (game.state === 'live') {
    if (!game.execute) {
      const atk = ents.filter(e => e.alive && sideOf(e) === 'atk' && !(e.isPlayer && !SPECTATE));
      const ready = atk.every(e => e.stage && Math.hypot(e.x - e.stage[0], e.z - e.stage[1]) < 3.5);
      if ((ready && ROUND_TIME - game.roundT > 12) || ROUND_TIME - game.roundT > 30 || (ROUND_TIME - game.roundT > 7 && atk.some(e => e.hp < 100 || e.target))) game.execute = true;
    }
    updateCase(dt);
    if (game.state === 'live') { game.roundT -= dt; if (game.roundT <= 0 && (game.case.state !== 'carried' || game.roundT < -OVERTIME)) endRound(game.side.indexOf('def'), 'Time ran out — the case stayed in town'); } }
  else if (game.state === 'post') { game.postT -= dt; if (game.postT <= 0) afterPost(); }
  if (me && !SPECTATE) playerUpdate(dt);
  else if (!SPECTATE && renderer.xr.isPresenting) pointerUpdate(readVR().trig);   // VR main menu: no player yet, the pointer still has to work
  if (game.state === 'live' || game.state === 'planted' || game.state === 'post') { for (const e of ents) if (!e.isPlayer || SPECTATE) botUpdate(e, dt); }
  else if (game.state === 'buy') { for (const e of ents) if (e.mesh) animateSoldier(e, dt); }
  for (const e of ents) animateDeath(e, dt);
  if (game.state !== 'menu') updateProjs(dt);
  updateCaseFx(dt);
  updateFx(dt); SK.tick(dt);
  muzzleLight.intensity *= Math.pow(0.0005, dt);
  if (MAP.SEA.mesh) { const nm = MAP.SEA.mesh.material.normalMap; nm.offset.x += dt * 0.004; nm.offset.y += dt * 0.0025; }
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
  for (const e of ents) if (e.blind > 0) e.blind = Math.max(0, e.blind - dt);
  { const vo = SPECTATE ? (director.shot && director.shot.kind === 'fp' ? director.focus : null) : me;
    flashSphere.material.opacity = vo ? (SPECTATE ? clamp(vo.blind * 0.35, 0, 0.55) : clamp(vo.blind, 0, 1)) : 0; }
  hurtSphere.material.opacity = Math.max(hurtFlash * 0.45, me && !me.alive && !SPECTATE ? 0.35 : 0);
  if (shake > 0 && !renderer.xr.isPresenting) { camera.position.x += (rnd() - 0.5) * shake * 0.15; shake = Math.max(0, shake - dt * 1.5); }
  // audio listener + HUD
  const c = camWorld(); const q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
  setListener(c.x, c.z, new THREE.Euler().setFromQuaternion(q, 'YXZ').y);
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
// 360° capture: cube camera → equirectangular full-screen pass
let pano = null;
function render() {
  if (MODE === 'pano') {
    if (!pano) {
      const rt = new THREE.WebGLCubeRenderTarget(1536); rt.texture.colorSpace = THREE.SRGBColorSpace;
      const cc = new THREE.CubeCamera(0.05, 900, rt); scene.add(cc);
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { env: { value: rt.texture } }, depthTest: false,
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy,0.,1.); }',
        fragmentShader: `uniform samplerCube env; varying vec2 u; void main(){ float lon = (u.x-.5)*6.2831853, lat = (u.y-.5)*3.1415927;
          vec3 d = vec3(cos(lat)*sin(lon), sin(lat), -cos(lat)*cos(lon)); gl_FragColor = textureCube(env, d);
          #include <colorspace_fragment>
        }` }));
      const qs = new THREE.Scene(); qs.add(q); pano = { cc, qs, oc: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    }
    const p = director.pos.clone(); camera.getWorldPosition(p);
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
  keys[e.code] = true;
  if (!me) return;
  if (e.code === 'KeyB' && game.state === 'buy') toggleBuy(!buyOpen);
  if (buyOpen && BUY_KEYS.includes(e.code)) { const it = buyItems()[BUY_KEYS.indexOf(e.code)]; if (it) menuAction('buy:' + it[0]); }
  if (e.code === 'Escape' && buyOpen) toggleBuy(false);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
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
});

// VR session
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
    document.getElementById('menu').hidden = true;
    if (armory && armory.active) { /* the armory follows the headset by itself */ }
    else if (!me || game.state === 'menu') { game.state = 'menu'; showMainMenu(); } else placePlayer();
    session.addEventListener('end', () => { camera.remove(msgP.mesh); if (armory && armory.active) return; if (viewGunKey) setViewGun(viewGunKey); scene.remove(menuP.mesh); if (game.state === 'menu') showMainMenu(); else if (me) placePlayer(); });
  } catch (e) { console.warn(e); $('vrnote').textContent = 'Could not start VR: ' + e.message; }
}
$('vrbtn').addEventListener('click', enterVR);
if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) { $('vrbtn').hidden = false; $('vrnote').textContent = 'Headset detected — press Enter VR'; } }).catch(() => { });

// ---------- boot ----------
resize();
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'SANDGLASS', accent: '#ff8a2a' });
(async () => {
  $('loadbar').style.width = '10%';
  try {
    const hdr = await new RGBELoader().loadAsync('assets/sky_2k.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture; scene.background = hdr;
    scene.backgroundRotation.y = Math.PI; scene.environmentRotation.y = Math.PI;
    sky.visible = false; scene.fog.color.set(0x9ea3a8); scene.backgroundIntensity = 1.0;
  } catch (e) { console.warn('hdr sky unavailable', e); }
  $('loadbar').style.width = '35%';
  const lighting = await MAP.loadBaked(scene);
  if (lighting) {
    const s = new THREE.Vector3(...lighting.sun_game).normalize();
    sunLight.position.copy(s).multiplyScalar(50); sunLight.color.set(0xfff1de); sunLight.intensity = 2.6;
    scene.children.filter(o => o.isHemisphereLight).forEach(h => h.intensity = 0.45);
  } else MAP.buildMap(scene);
  $('loadbar').style.width = '60%';
  await loadAssets('assets/sandglass.glb', p => $('loadbar').style.width = (60 + p * 40) + '%');
  buildCaseMesh();   // swap the procedural case for the Blender model
  SK.initProfile(GAME_ID);
  armory = createArmory({
    renderer, camera, rig, envScene: scene, makeGun: (m) => makeGun(m), crate: getAsset('gun_crate'),
    weapons: Object.entries(WEAPONS).map(([key, w]) => ({ key, name: w.name, model: w.model || key })),
    title: 'SANDGLASS SUPPLY', audio: audioCtx, ctrl, pointerLine, canvas,
    onExit: () => { scene.add(rig); game.state = 'menu'; showMainMenu(); },
    rand: CAPTURE ? rnd : undefined, forceTier: Q.has('force') ? +Q.get('force') : undefined,
  });
  $('loading').hidden = true;
  if (SPECTATE) {
    document.body.classList.add('capture');
    newMatch(Q.get('level') || 'hard');
    if (MODE === 'shot' || MODE === 'pano') { director.clock = 0; }
  } else if (ARMORY_MODE) { document.body.classList.add('capture'); game.state = 'menu'; openArmory(); }
  else showMainMenu();
  if (CAPTURE && ARMORY_MODE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) armory.update(dt); renderer.render(armory.scene, camera); return { mode: armory.mode, tokens: SK.profile().tokens }; };
    window.__open = () => armory.open();
    window.__ready = true; window.__scene = armory.scene; window.__SK = SK;
  } else if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, round: game.round, cap: +game.cap.prog.toFixed(2), cs: game.case.state, alive: ents.filter(e => e.alive).length, kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, cap: +game.cap.prog.toFixed(2), cs: game.case.state, kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__setCam = (p, l) => { director.pos.set(...p); setCam(new THREE.Vector3(...p), new THREE.Vector3(...l)); };
    window.__give = (k) => { if (me) { me.money = 16000; giveGun(me, k); } return Object.keys(WEAPONS); };
    window.__ents = () => ({ st: game.state, h: [{ s: 'case', x: game.case.x, z: game.case.z }], e: ents.map(e => ({ s: sideOf(e), v: false, a: e.alive, x: e.x, z: e.z, t: e.target && e.target.alive ? { x: e.target.x, z: e.target.z } : null })) });
    window.__dbg = () => `${game.state} exec=${game.execute} case=${game.case.state} ` + ents.map(e => `${sideOf(e)[0]}${e.alive ? '' : 'X'}(${e.x.toFixed(0)},${e.z.toFixed(0)})${e.target ? '!' : ''}`).join(' ');
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); window.__setCam(c.slice(0, 3), c.slice(3, 6)); }
    if (Q.get('pre')) window.__sim(1 / 30, Math.round(+Q.get('pre') * 30));
    window.__ready = true; window.__scene = scene;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
