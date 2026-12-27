// HULLGRAVE — 5v5 tide elimination on a shipbreaking beach: two salvage crews fight it out while the tide climbs the beach
// in stages each round. Wading slows you down, deep water drowns you, so the fight is pushed out of the beached hulls and up
// into the yard. Last crew standing wins the round; when the clock runs out the crew with more fighters left takes it.
// Supply crates (earned in matches) drop weapon finishes. Original game; all names, map and art are original.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import { createUnlock } from './unlock.js';
import * as MAP from './map.js';
import { initAudio, sfx, setListener, audioCtx } from './audio.js';
import { loadAssets, makeGun, makeSoldier, makeNade, getAsset } from './models.js';
import { RGBELoader } from './RGBELoader.js';
import * as SK from './skins.js';
import { createArmory } from './armory.js';
const GAME_ID = 'hullgrave';

const Q = new URLSearchParams(location.search);
const MODE = Q.get('mode') || 'play';           // play | trailer | attract | pano | shot | armory
const CAPTURE = Q.has('capture');                // deterministic stepping driven by window.__step
const ARMORY_MODE = MODE === 'armory';           // capture of the crate opening (store art / trailer)
const SPECTATE = MODE !== 'play' && !ARMORY_MODE; // all ten fighters are bots, camera is directed

// ---------- seeded random (deterministic for capture) ----------
let _s = (+Q.get('seed') || 1234) >>> 0;
const rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const dirFrom = (yaw, pitch) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- data ----------
export const WEAPONS = {
  pistol: { name: 'Bollard 9', model: 'pistol', cls: 'pistol', price: 0, dmg: 31, rate: 0.16, auto: false, mag: 14, reserve: 42, spread: 0.009, recoil: 0.016, reload: 1.9, pen: 0.5, speed: 1.0, reward: 300, falloff: 0.86 },
  axe: { name: 'Breaker Axe', model: 'axe', cls: 'melee', price: 200, dmg: 72, head: 2, rate: 0.62, auto: false, mag: 1, reserve: 0, spread: 0, recoil: 0, reload: 0, pen: 0.85, speed: 1.1, reward: 1200, falloff: 1, melee: { reach: 1.9, cone: 0.7 }, quiet: true, bot: 0.35 },
  nailer: { name: 'Tacker NL-40', model: 'nailer', cls: 'nailer', price: 1350, dmg: 25, head: 2.6, rate: 0.085, auto: true, mag: 40, reserve: 120, spread: 0.007, recoil: 0.004, reload: 2.4, pen: 0.55, speed: 1.0, reward: 600, falloff: 1, proj: { v: 62, g: 0.35, kind: 'nail' }, bot: 0.9 },
  pdw: { name: 'Gull PDW', model: 'pdw', cls: 'smg', price: 1650, dmg: 25, rate: 0.066, auto: true, mag: 35, reserve: 140, spread: 0.012, recoil: 0.0052, reload: 2.2, pen: 0.6, speed: 0.98, reward: 600, falloff: 0.85 },
  double: { name: 'Breakwater 12', model: 'double', cls: 'shotgun', price: 1300, dmg: 17, pellets: 10, cone: 0.055, rate: 0.22, auto: false, mag: 2, reserve: 24, spread: 0.004, recoil: 0.04, reload: 2.2, pen: 0.4, speed: 0.96, reward: 900, falloff: 0.55, bot: 0.55 },
  arccutter: { name: 'Seamcutter ARC', model: 'arccutter', cls: 'cutter', price: 2100, dmg: 13, head: 1.5, rate: 0.06, auto: true, mag: 90, reserve: 90, spread: 0.0015, recoil: 0.0003, reload: 3.0, pen: 0.95, speed: 0.95, reward: 600, falloff: 1, beam: true, heat: 2.6, range: 7.5, arc: true, bot: 0.7 },
  battle: { name: 'Hawser 7.62', model: 'battle', cls: 'rifle', price: 3100, dmg: 40, rate: 0.11, auto: true, mag: 20, reserve: 80, spread: 0.0052, recoil: 0.011, reload: 2.7, pen: 0.84, speed: 0.9, reward: 300, falloff: 0.97 },
  harpoon: { name: 'Gaff HP-1', model: 'harpoon', cls: 'harpoon', price: 2900, dmg: 112, head: 2, rate: 0.4, auto: false, mag: 1, reserve: 10, spread: 0.001, recoil: 0.03, reload: 2.1, pen: 0.9, speed: 0.92, reward: 600, falloff: 1, quiet: true, proj: { v: 52, g: 0.45, kind: 'harpoon' }, pin: 1.4, bot: 0.45 },
  dmr: { name: 'Sounding DMR', model: 'dmr', cls: 'dmr', price: 3700, dmg: 70, rate: 0.32, auto: false, mag: 15, reserve: 45, spread: 0.002, recoil: 0.022, reload: 3.0, pen: 0.85, speed: 0.87, reward: 300, falloff: 0.99, bot: 0.45 },
  lmg: { name: 'Capstan LMG', model: 'lmg', cls: 'lmg', price: 4600, dmg: 32, rate: 0.082, auto: true, mag: 100, reserve: 100, spread: 0.0078, recoil: 0.007, reload: 5.0, pen: 0.82, speed: 0.82, reward: 300, falloff: 0.96, bot: 0.55 },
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
const TEAMS = [{ name: 'Ironside Crew', color: 0xc9a227, css: '#ffd23f' }, { name: 'Saltmarsh Crew', color: 0x6a4ec0, css: '#a98bff' }];
const NAMES = ['Keel', 'Bilge', 'Rivet', 'Hawser', 'Bosun', 'Ballast', 'Scupper', 'Stanchion', 'Gunwale', 'Capstan', 'Dory', 'Flange', 'Slag', 'Tidewater'];
const DIFF = {
  easy: { react: 0.75, turn: 2.6, err: 0.032, head: 0.08 },
  normal: { react: 0.45, turn: 4.5, err: 0.02, head: 0.18 },
  hard: { react: 0.26, turn: 7.5, err: 0.011, head: 0.32 },
};
const TEAM_SIZE = 5;
const ROUND_TIME = 140, BUY_TIME = 10, POST_TIME = 5, WIN_ROUNDS = 5, HALF = 4;
const SHOT_KIND = { lmg: 'rifle', dmr: 'sniper', nailer: 'smg', cutter: 'smg', harpoon: 'pistol', melee: 'pistol' };   // soundtrack voices for capture events
const gy = (e) => MAP.groundY(e.x);   // the tidal flat slopes down toward the sea   // soundtrack voices for capture events

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, powerPreference: 'high-performance' });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x7f888e, 70, 820);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 2200);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);

// sky dome with sun
const SUN_DIR = new THREE.Vector3(0.929, 0.225, -0.293).normalize();   // low dawn sun over the land (matches the bake)
const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sun: { value: SUN_DIR }, t: { value: 0 } },
  vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 v; uniform vec3 sun; uniform float t;
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.; for (int i = 0; i < 5; i++) { s += a * nz(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
    void main(){
      vec3 d = normalize(v); float h = clamp(d.y, 0., 1.);
      vec3 hor = vec3(0.56, 0.58, 0.6), zen = vec3(0.2, 0.235, 0.27);
      vec3 col = mix(hor, zen, pow(h, 0.45));
      float s = max(dot(d, sun), 0.);
      vec2 sp = d.xz / (d.y + 0.12) * 1.3 + vec2(t * 0.004, t * 0.002);
      float c = fbm(sp), c2 = fbm(sp * 2.6 + 4.0);
      float cover = smoothstep(0.38, 0.72, c * 0.75 + c2 * 0.35);
      vec3 cloudDark = vec3(0.16, 0.18, 0.2), cloudLit = vec3(0.5, 0.5, 0.52);
      vec3 cloud = mix(cloudDark, cloudLit, smoothstep(0.35, 0.9, c2)) + vec3(0.9, 0.48, 0.24) * pow(s, 4.) * 0.55 * (1. - c2 * 0.6);
      col = mix(col, cloud, cover * smoothstep(0.0, 0.12, d.y) * 0.92);
      float band = exp(-abs(d.y - 0.03) * 22.) * (0.35 + 0.65 * pow(s, 2.));            // the break in the cloud at the horizon
      col += vec3(1.0, 0.56, 0.28) * band * 0.55 * (1. - cover * 0.5);
      col += vec3(1.0, 0.7, 0.45) * pow(s, 24.) * 0.45 * (1. - cover * 0.7);
      if (d.y < 0.) col = mix(hor * 0.95, vec3(0.16, 0.19, 0.2), clamp(-d.y * 4., 0., 1.));
      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }`,
}));
sky.renderOrder = -1; scene.add(sky);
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
const TEX_SPLASH = spriteTex([[0, 'rgba(225,235,240,.85)'], [0.5, 'rgba(190,205,212,.5)'], [1, 'rgba(180,195,205,0)']]);
const TEX_SPARK = spriteTex([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(200,180,255,.9)'], [1, 'rgba(140,90,255,0)']]);
const fx = [];
function puff(tex, pos, size, life, grow = 1.5, add = false, vel = null) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.position.copy(pos); s.scale.setScalar(size); scene.add(s); fx.push({ o: s, life, max: life, size, grow, v: vel });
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
    else if (f.rail) { f.o.material.opacity = k * k * f.op; const r = f.rail * (1 + (1 - k) * (f.own ? 3 : 1.5)); f.o.scale.x = f.o.scale.y = r; }
    else { f.o.material.opacity = k; f.o.scale.setScalar(f.size * (1 + (1 - k) * f.grow)); if (f.v) f.o.position.addScaledVector(f.v, dt); }
    if (f.life <= 0) { scene.remove(f.o); f.o.geometry?.dispose?.(); f.o.material.dispose(); fx.splice(i, 1); }
  }
}
const muzzleLight = new THREE.PointLight(0xffb060, 0, 6, 2); scene.add(muzzleLight);

// ---------- entities ----------
let ents = [], me = null, diff = DIFF.normal;
const game = { state: 'menu', t: 0, roundT: 0, round: 0, score: [0, 0], side: ['atk', 'def'], lossStreak: [0, 0], winner: -1,
  tide: { L: MAP.TIDE[0][1], from: MAP.TIDE[0][1], stage: 0, moveT: 0 }, lastEarn: 0, cap: { prog: 0 }, feed: [], msg: null };

function newEnt(team, isPlayer, name) {
  const e = { team, isPlayer, name, hp: 100, armor: 0, money: 800, alive: true, x: 0, z: 0, yaw: 0, pitch: 0, kills: 0, deaths: 0,
    gun: null, nades: { he: 0, flash: 0, smoke: 0 }, nadeSel: 'he', blind: 0, thrown: {}, cd: 0, reload: 0, recoil: 0, burstN: 0, stepT: 0, vx: 0, vz: 0,
    path: null, pi: 0, repath: 0, goal: null, target: null, seeT: 0, lastSeen: null, strafe: 1, strafeT: 0, burst: 0, burstPause: 0, hold: null, think: 0, walkPh: 0,
    spin: 0, spinAng: 0, heat: 0, lock: false, planting: false, defusing: null, act: 0, look: null, burn: 0, burnT: 0, burnBy: null, pin: 0, drownT: 0, swing: 0 };
  if (!isPlayer || SPECTATE) {
    e.mesh = makeSoldier(TEAMS[team].color); scene.add(e.mesh);
    e.parts = {}; e.mesh.traverse(o => { if (o.name) e.parts[o.name] = o; });
  }
  giveGun(e, 'pistol');
  return e;
}
function giveGun(e, key) {
  const w = WEAPONS[key]; e.gun = { key, mag: w.mag, reserve: w.reserve }; e.spin = 0; e.heat = 0; e.lock = false;
  // the player's equipped finish; bots carry random finishes (same crate odds, more of them in trailers)
  e.look = e.isPlayer && !SPECTATE ? SK.equipped(key) : SK.randomLook(rnd, SPECTATE ? 0.85 : 0.4);
  if (e.mesh) {
    if (e.gunMesh) e.gunMesh.parent.remove(e.gunMesh);
    e.gunMesh = makeGun(w.model || key); if (e.look) SK.applySkin(e.gunMesh, e.look.finish, e.look.wear);
    (e.parts.gunMount || e.mesh).add(e.gunMesh);
  }
  if (e === viewOwner()) setViewGun(key);
}
const sideOf = (e) => game.side[e.team];
const enemiesOf = (e) => ents.filter(o => o.team !== e.team && o.alive);
const eyeY = (e) => (e.isPlayer && !SPECTATE && renderer.xr.isPresenting) ? camWorld().y : 1.64 + gy(e);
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
function hitEnts(shooter, o, d, maxT, skip = null) {
  let best = { t: maxT, ent: null, part: null };
  for (const e of ents) {
    if (!e.alive || e === shooter || e.team === shooter.team || (skip && skip.has(e))) continue;
    const g0 = gy(e), hy = e.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().y : 1.62 + g0;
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
          if (y >= g0 && y <= top) { best = { t, ent: e, part: y - g0 > (top - g0) * 0.58 ? 'body' : 'legs' }; break; }
        }
      }
    }
  }
  return best;
}

function fire(e, origin, dir) {
  const w = WEAPONS[e.gun.key];
  if (e.cd > 0 || e.reload > 0 || !e.alive || e.planting || e.defusing) return false;
  if (w.spinup && e.spin < 1) return false;                 // rotary barrels still spinning up
  if (w.beam && e.lock) return false;                       // emitter overheated: locked until it cools
  if (w.melee) return swingAxe(e, origin, dir, w);
  if (e.gun.mag <= 0) { if (e === viewOwner() && e.isPlayer) sfx.empty(); startReload(e); e.cd = 0.25; return false; }
  e.gun.mag--; e.cd = w.rate;
  if (w.beam) { e.heat += w.rate / w.heat; if (e.heat >= 1) { e.heat = 1; e.lock = true; if (e === viewOwner()) sfx.overheat(); } }
  if (w.burst) { e.burstN++; if (e.burstN >= w.burst || e.gun.mag <= 0) { e.burstN = 0; e.cd = w.burstCd; } }
  const moving = Math.hypot(e.vx, e.vz) > 1;
  const spread = w.spread + e.recoil + (moving ? (w.auto ? 0.02 : 0.012) : 0) + (e.isPlayer && !SPECTATE ? 0 : diff.err * (e.target ? 1 : 1.5));
  const aim = dir.clone();
  aim.x += (rnd() - 0.5) * 2 * spread; aim.y += (rnd() - 0.5) * 2 * spread; aim.z += (rnd() - 0.5) * 2 * spread; aim.normalize();
  e.recoil = Math.min(e.recoil + w.recoil, 0.06);
  const fromView = e === viewOwner();
  const muz = fromView ? muzzleWorld() : (e.gunMesh ? e.gunMesh.getObjectByName('muzzle').getWorldPosition(new THREE.Vector3()) : origin);
  if (w.flame) return fireFlame(e, origin, aim, muz, fromView, w);
  if (w.rail) return fireRail(e, origin, aim, muz, fromView, w);
  if (w.proj) {                                            // crossbow bolt / rocket: a real projectile, see updateProjs / updateShell
    launchShell(e, fromView && !SPECTATE ? muz : origin.clone().addScaledVector(aim, 0.6), aim, w);   // spectating: the shot leaves from the sim origin, so the camera never changes the match
    if (w.proj.kind === 'rocket') { puff(TEX_FLASH, muz, 0.45, 0.08, 0.8, true); puff(TEX_DUST, muz, 0.6, 0.9, 2.4); puff(TEX_DUST, muz.clone().addScaledVector(aim, -1.2), 0.9, 1.1, 2.2); }   // back-blast
    sfx.shot(w.model, fromView ? null : { x: e.x, z: e.z });
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: SHOT_KIND[w.cls] || 'shotgun', d: +camWorld().distanceTo(origin).toFixed(1) });
    if (fromView) viewKick = Math.min(viewKick + (w.proj.kind === 'rocket' ? 1.3 : w.auto ? 0.16 : 0.6), 1.5);
    for (const o of ents) if (o.team !== e.team && o.alive && !o.isPlayer && Math.hypot(o.x - e.x, o.z - e.z) < (w.quiet ? 6 : 20)) o.lastSeen = { x: e.x, z: e.z, t: game.t };
    if (e.isPlayer && !SPECTATE) haptic('right', 1, 80);
    return true;
  }
  const hits = new Map(); let anyHit = null;
  for (let pi = 0; pi < (w.pellets || 1); pi++) {
    const d = aim.clone();
    if (w.pellets) { d.x += (rnd() - 0.5) * 2 * w.cone; d.y += (rnd() - 0.5) * 2 * w.cone; d.z += (rnd() - 0.5) * 2 * w.cone; d.normalize(); }
    const range = w.range || 150, dm = MAP.rayMap(origin.x, origin.y, origin.z, d.x, d.y, d.z, range);
    const h = hitEnts(e, origin, d, dm);
    const end = origin.clone().addScaledVector(d, h.t);
    if (w.beam) { beamFx(e, muz, end, w.arc); if (w.arc && (h.ent || dm < range) && rnd() < 0.6) sparks(end, h.ent ? 2 : 3); }
    else if ((pi < 4 || !w.pellets) && !w.quiet) tracer(muz, end);
    if (h.ent) {
      const mult = h.part === 'head' ? (w.pellets ? 2 : w.head || 4) : h.part === 'legs' ? 0.75 : 1;
      const dmg = w.dmg * mult * Math.pow(w.falloff, h.t / 10);
      const acc = hits.get(h.ent) || { dmg: 0, head: false }; acc.dmg += dmg; acc.head ||= h.part === 'head'; acc.part = acc.head ? 'head' : h.part; hits.set(h.ent, acc);
      puff(TEX_BLOOD, end, 0.3, 0.25, 1); anyHit = acc;
    } else if (dm < range && pi < 4) { if (w.beam) puff(w.arc ? TEX_SPARK : TEX_LASER, end, 0.16, 0.08, 2, true); else impact(end); }
  }
  if (!w.beam) puff(TEX_FLASH, muz, w.quiet ? 0.09 : w.pellets ? 0.34 : w.dmg > 60 ? 0.32 : 0.22, 0.05, 0.5, true);
  muzzleLight.position.copy(muz); muzzleLight.intensity = w.quiet ? 1 : w.beam ? (w.arc ? 5 : 2.5) : 6; muzzleLight.color.set(w.arc ? 0xb8a0ff : w.beam ? 0x40d8ff : 0xffb060);
  sfx.shot(w.model || e.gun.key, fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: SHOT_KIND[w.cls] || w.cls, d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + (w.beam ? 0.05 : w.spinup ? 0.18 : 0.5 + w.recoil * 10), 1.5);
  // alert enemies who hear the shot (suppressed fire carries only a few metres)
  const heard = w.quiet ? 7 : 20;
  for (const o of ents) if (o.team !== e.team && o.alive && !o.isPlayer && Math.hypot(o.x - e.x, o.z - e.z) < heard) o.lastSeen = { x: e.x, z: e.z, t: game.t };
  for (const [ent, acc] of hits) damage(ent, e, acc.dmg, acc.part, w);
  if (anyHit && e.isPlayer && !SPECTATE) { if (anyHit.head) sfx.headshot(); else sfx.hit(); hitMarker(anyHit.head); }
  if (e.isPlayer && !SPECTATE) haptic('right', w.pellets || w.dmg > 60 ? 1 : w.beam ? 0.25 : 0.55, w.pellets || w.dmg > 60 ? 90 : w.beam ? 20 : 35);
  return true;
}
// laser beam: one reusable glowing rod per shooter, refreshed by every pulse
const TEX_LASER = spriteTex([[0, 'rgba(220,250,255,1)'], [0.3, 'rgba(60,200,255,.85)'], [1, 'rgba(20,140,255,0)']]);
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
const beams = new Map();
function beamFx(e, a, b, arc) {
  let bm = beams.get(e);
  if (!bm) {
    const core = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    const halo = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0x2aa8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    core.scale.set(0.0035, 0.0035, 1); halo.scale.set(0.012, 0.012, 1);
    const g = new THREE.Group(); g.add(core, halo); scene.add(g); bm = { g, life: 0 }; beams.set(e, bm);
  }
  if (bm.arc !== !!arc) {   // welding arc: white-hot core, violet halo, a jittering width
    bm.arc = !!arc; bm.g.children[0].material.color.set(arc ? 0xfaf6ff : 0xd8f8ff); bm.g.children[1].material.color.set(arc ? 0x8a5cff : 0x2aa8ff);
  }
  const j = arc ? 0.6 + Math.random() * 1.1 : 1;
  bm.g.children[0].scale.set(0.0035 * j, 0.0035 * j, 1); bm.g.children[1].scale.set(0.012 * (arc ? 1.6 : 1) * j, 0.012 * (arc ? 1.6 : 1) * j, 1);
  bm.g.position.copy(a); bm.g.lookAt(b); bm.g.scale.set(1, 1, a.distanceTo(b)); bm.g.visible = true; bm.life = 0.075;
}
// sparks: a few hot points thrown off where the arc bites
function sparks(p, n) {
  for (let i = 0; i < n; i++) { const v = new THREE.Vector3(rr(-2.5, 2.5), rr(0.5, 3.5), rr(-2.5, 2.5)); puff(TEX_SPARK, p, rr(0.04, 0.09), rr(0.15, 0.35), 0.2, true, v); }
}
// bullet impacts: a splash where the round hits water, dust or sand elsewhere
function impact(p) {
  const L = game.tide.L;
  if (p.y <= L + 0.08 && MAP.depthAt(p.x, L) > 0.02) { puff(TEX_SPLASH, p.clone().setY(L + 0.15), 0.35, 0.5, 2.2, false, new THREE.Vector3(0, 1.4, 0)); return; }
  puff(TEX_DUST, p, 0.25, 0.35, 2);
}
// fire axe: a short arc in front of the swinger (desktop / bots: the trigger; VR: a real swing of the right controller)
function swingAxe(e, origin, dir, w, swingDir = null) {
  if (e.cd > 0) return false;
  e.cd = w.rate; e.swing = 1;
  const fromView = e === viewOwner();
  const reach = w.melee.reach, d0 = (swingDir || dir).clone().setY(0).normalize();
  let best = null, bs = 1e9;
  for (const o of ents) {
    if (!o.alive || o.team === e.team) continue;
    const c = new THREE.Vector3(o.x, Math.min(origin.y, 1.3 + gy(o)), o.z), to = c.clone().sub(origin), dist = Math.hypot(to.x, to.z);
    if (dist > reach + 0.3) continue;
    if (dist > 0.4 && new THREE.Vector3(to.x, 0, to.z).normalize().dot(d0) < Math.cos(w.melee.cone)) continue;
    if (!MAP.lineClear(origin, c)) continue;
    if (dist < bs) { bs = dist; best = o; }
  }
  sfx.shot('axe', fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: 'pistol', d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + 0.4, 1.5);
  if (!best) { if (e.isPlayer && !SPECTATE) haptic('right', 0.3, 30); return true; }
  const head = origin.y - gy(best) > 1.45 && rnd() < 0.5;
  const hp = new THREE.Vector3(best.x, (head ? 1.6 : 1.15) + gy(best), best.z);
  puff(TEX_BLOOD, hp, 0.35, 0.3, 1); sparks(hp, 2);
  damage(best, e, w.dmg * (head ? w.head : 1), head ? 'head' : 'body', w);
  if (e.isPlayer && !SPECTATE) { if (head) sfx.headshot(); else sfx.hit(); hitMarker(head); haptic('right', 1, 90); }
  return true;
}
function updateBeams(dt) { for (const [e, bm] of beams) { bm.life -= dt; bm.g.visible = bm.life > 0 && e.alive; if (bm.g.visible) for (const m of bm.g.children) m.material.opacity = (m === bm.g.children[0] ? 0.95 : 0.35) * (0.75 + 0.25 * Math.random()); } }
// flamethrower: a short cone of burning fuel; everything inside it (with a clear line) takes damage and keeps burning a moment
const FLAME_DIR = new THREE.Vector3();
function fireFlame(e, origin, aim, muz, fromView, w) {
  const F = w.flame, reach = Math.min(F.range, MAP.rayMap(origin.x, origin.y, origin.z, aim.x, aim.y, aim.z, F.range));
  let anyHit = false;
  for (const o of ents) {
    if (!o.alive || o.team === e.team) continue;
    const c = new THREE.Vector3(o.x, 1.1, o.z), to = c.clone().sub(origin), d = to.length();
    if (d > reach + 0.6 || d < 0.05) continue;
    if (to.normalize().dot(aim) < Math.cos(F.cone + 0.25 / Math.max(1, d))) continue;
    if (!MAP.lineClear(origin, c)) continue;
    damage(o, e, w.dmg * (1.25 - 0.5 * d / F.range), 'body', w); anyHit = true;
    if (o.alive) { o.burn = Math.max(o.burn, F.burn); o.burnBy = e; }
  }
  // the visible jet: fire puffs streaming along the aim (a few per pulse), a bright core at the nozzle
  for (let i = 0; i < 2; i++) {
    const v = aim.clone().multiplyScalar(rr(10, 14)); v.x += rr(-0.7, 0.7); v.y += rr(-0.2, 0.9); v.z += rr(-0.7, 0.7);
    const life = Math.min(0.62, reach / 12) * rr(0.8, 1.1);
    puff(TEX_FIRE, muz.clone().addScaledVector(aim, 0.15), rr(0.18, 0.3), life, 6, true, v);
  }
  if (rnd() < 0.35) { const v = aim.clone().multiplyScalar(rr(5, 8)); v.y += 1.4; puff(TEX_DARK, muz.clone().addScaledVector(aim, Math.min(reach, 5)), rr(0.5, 0.8), 1.2, 2.5, false, v); }
  if (reach < F.range && rnd() < 0.5) puff(TEX_FIRE, origin.clone().addScaledVector(aim, reach - 0.2), rr(0.5, 0.9), 0.35, 1.6, true);
  muzzleLight.position.copy(muz).addScaledVector(aim, 1.2); muzzleLight.intensity = 7; muzzleLight.color.set(0xff8a30);
  if ((e.flameSnd = (e.flameSnd || 0) - 1) <= 0) { e.flameSnd = 2; sfx.shot('flamer', fromView ? null : { x: e.x, z: e.z }); }
  if (CAPTURE && e.gun.mag % 5 === 0) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: 'smg', d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + 0.04, 0.6);
  for (const o of ents) if (o.team !== e.team && o.alive && !o.isPlayer && Math.hypot(o.x - e.x, o.z - e.z) < 16) o.lastSeen = { x: e.x, z: e.z, t: game.t };
  if (anyHit && e.isPlayer && !SPECTATE) hitMarker(false);
  if (e.isPlayer && !SPECTATE) haptic('right', 0.3, 30);
  return true;
}
// railgun: charged by holding the trigger (spinup); the slug passes through every fighter on the line up to the first wall
const TEX_RAIL = spriteTex([[0, 'rgba(240,250,255,1)'], [0.3, 'rgba(150,120,255,.85)'], [1, 'rgba(90,60,255,0)']]);
function fireRail(e, origin, aim, muz, fromView, w) {
  e.spin = 0;
  const dm = MAP.rayMap(origin.x, origin.y, origin.z, aim.x, aim.y, aim.z, 200);
  const skip = new Set(); let anyHead = null;
  for (let n = 0; n < 6; n++) {
    const h = hitEnts(e, origin, aim, dm, skip); if (!h.ent) break;
    skip.add(h.ent);
    const mult = h.part === 'head' ? w.head : h.part === 'legs' ? 0.8 : 1;
    puff(TEX_BLOOD, origin.clone().addScaledVector(aim, h.t), 0.35, 0.3, 1);
    damage(h.ent, e, w.dmg * mult, h.part, w); anyHead = anyHead || h.part === 'head';
  }
  const end = origin.clone().addScaledVector(aim, dm);
  const len = muz.distanceTo(end), g = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  for (const [col, r, op] of [[0xf0f4ff, 0.006, 1], [0x7a5cff, 0.03, 0.55]]) {
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    m.position.copy(muz); m.lookAt(end); m.scale.set(r, r, len); scene.add(m); fx.push({ o: m, life: 0.55, max: 0.55, rail: r, op, own: r > 0.01 });
  }
  for (let i = 1; i < 7; i++) puff(TEX_RAIL, muz.clone().lerp(end, i / 7), 0.18, 0.5, 2.5, true);
  if (dm < 200) { puff(TEX_RAIL, end, 0.5, 0.25, 2, true); puff(TEX_DUST, end, 0.4, 0.6, 2); }
  puff(TEX_RAIL, muz, 0.35, 0.08, 0.8, true);
  muzzleLight.position.copy(muz); muzzleLight.intensity = 9; muzzleLight.color.set(0x9a80ff);
  sfx.shot('railgun', fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: 'sniper', d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + 1.1, 1.5);
  for (const o of ents) if (o.team !== e.team && o.alive && !o.isPlayer && Math.hypot(o.x - e.x, o.z - e.z) < 24) o.lastSeen = { x: e.x, z: e.z, t: game.t };
  if (skip.size && e.isPlayer && !SPECTATE) { if (anyHead) sfx.headshot(); else sfx.hit(); hitMarker(anyHead); }
  if (e.isPlayer && !SPECTATE) haptic('right', 1, 110);
  return true;
}
const BURN_W = { name: 'Kiln FT-4', pen: 0.9, reward: 600 };
function updateBurn(dt) {
  for (const e of ents) {
    if (!e.alive || e.burn <= 0) { e.burn = 0; continue; }
    e.burn -= dt; e.burnT -= dt;
    if (rnd() < dt * 14) puff(TEX_FIRE, new THREE.Vector3(e.x + rr(-0.25, 0.25), rr(0.3, 1.5), e.z + rr(-0.25, 0.25)), rr(0.25, 0.45), 0.45, 1.4, true, new THREE.Vector3(0, 1.2, 0));
    if (e.burnT <= 0) { e.burnT = 0.25; damage(e, e.burnBy || e, 3, 'body', BURN_W); }
  }
}
// rotary barrels + laser heat: spin up / cool down every frame, turn the barrel cluster of every minigun in view
function updateWeaponState(e, dt, want) {
  const w = WEAPONS[e.gun.key];
  if (w.spinup) {
    const was = e.spin;
    e.spin = clamp(e.spin + (want ? dt / w.spinup : -dt / (w.spinup * 1.8)), 0, 1);
    e.spinAng += e.spin * 30 * dt;
    if (e.spin > 0.05 && (e.spinSndT = (e.spinSndT || 0) - dt) <= 0) { e.spinSndT = 0.08; if (e === viewOwner() || !SPECTATE) sfx.spin(e === viewOwner() ? null : { x: e.x, z: e.z }, e.spin); }
    if (was === 0 && e.spin === 0) return;
    const sp = e.gunMesh && e.gunMesh.getObjectByName('spin'); if (sp) sp.rotation.z = -e.spinAng;
    if (e === viewOwner() && viewGun) { const v = viewGun.getObjectByName('spin'); if (v) v.rotation.z = -e.spinAng; }
  }
  if (w.beam) {
    if (!want || e.lock) e.heat = Math.max(0, e.heat - dt / 1.6);
    if (e.lock && e.heat < 0.25) e.lock = false;
  }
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
  if (a.team !== undefined && a.team >= 0 && a.team !== v.team) v.lastHit = { by: a, t: game.t };
  if ((!v.isPlayer || SPECTATE) && a.team >= 0) { v.lastSeen = { x: a.x, z: a.z, t: game.t }; v.yawHint = yawTo(a.x - v.x, a.z - v.z); }
  if (v.isPlayer && !SPECTATE) { sfx.hurt(); hurtFlash = 1; haptic('left', 0.8, 80); haptic('right', 0.8, 80); }
  if (v.hp <= 0) {
    v.hp = 0; v.alive = false; v.deaths++; a.kills++;
    a.money = Math.min(16000, a.money + w.reward);
    game.feed.unshift({ t: game.t, a: a.name, at: a.team, v: v.name, vt: v.team, w: w.name, hs: part === 'head' });
    if (game.feed.length > 5) game.feed.pop();
    if (v.mesh) { v.dieT = 0; v.dieDir = rnd() < 0.5 ? 1 : -1; }
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'kill', hs: part === 'head', w: w.name });
    v.burn = 0;
    if (a.isPlayer && !SPECTATE && a.team !== v.team) { SK.earn('kill'); if (part === 'head') SK.earn('headshot'); }
    if (v.isPlayer && !SPECTATE) showMsg(w === TIDE_W && a === TIDE_ENT ? 'TAKEN BY THE TIDE' : 'ELIMINATED', 'Wait for the next round', 3.5, '#ff6a55');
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
  resetTide();
  const sp = { atk: [...MAP.SPAWNS.atk], def: [...MAP.SPAWNS.def] };
  game.cap.prog = 0;
  clearNades();
  for (const e of ents) {
    const s = sp[sideOf(e)].shift();
    if (!e.alive) { e.hp = 100; e.armor = 0; giveGun(e, 'pistol'); e.nades = { he: 0, flash: 0, smoke: 0 }; }
    e.blind = 0; e.thrown = {};
    e.alive = true; e.hp = 100; e.x = s[0]; e.z = s[1]; e.yaw = sideOf(e) === 'atk' ? 0 : Math.PI; e.pitch = 0;
    e.gun.mag = WEAPONS[e.gun.key].mag; e.gun.reserve = WEAPONS[e.gun.key].reserve; e.spin = 0; e.heat = 0; e.lock = false;
    e.reload = 0; e.cd = 0; e.recoil = 0; e.burstN = 0; e.role = null; e.path = null; e.target = null; e.lastSeen = null; e.dieT = undefined; e.seeT = 0;
    e.planting = false; e.defusing = null; e.act = 0; e.burn = 0; e.pin = 0; e.drownT = 0; e.swing = 0; e.lastHit = null; e.hunt = false;
    e.offset = [rr(-1.5, 1.5), rr(-1.5, 1.5)];
    if (e.mesh) { e.mesh.visible = true; e.mesh.rotation.set(0, e.yaw, 0); e.mesh.position.set(e.x, gy(e), e.z); }
    if (!e.isPlayer || SPECTATE) botBuy(e);
  }
  assignHolds();
  if (SPECTATE) for (const e of ents) { if (e.gun.key === 'pistol') giveGun(e, weightedGun(PRIMARY)); e.armor = 100; for (const k of NADE_KEYS) if (rnd() < 0.6) e.nades[k] = 1; }
  if (me && !SPECTATE) placePlayer();
  if (!SPECTATE) showMsg(`ROUND ${game.round} · LOW TIDE`, 'Last crew standing wins — the tide climbs the beach every 30 seconds', 3.4, TEAMS[0].css);
  game.feed = [];
}
// cover spots: anchors hold their own half, pushers move up through the middle; every spot must stay dry at the coming stage
const nextL = () => MAP.TIDE[Math.min(game.tide.stage + 1, MAP.TIDE.length - 1)][1];
const dryAt = (x, z, L, m = 0.3) => MAP.depthAt(x, L) <= m;
function assignHolds() {
  const L = nextL();
  for (const team of [0, 1]) {
    const north = sideOf(ents.find(e => e.team === team) || { team }) === 'atk', fwd = (z) => north ? z : -z;   // fwd < 0: own half
    const dry = MAP.HOLDS.filter(h => dryAt(h[0], h[1], L));
    const own = dry.filter(h => fwd(h[1]) > -30 && fwd(h[1]) < -6), mid = dry.filter(h => fwd(h[1]) >= -8 && fwd(h[1]) < 18);
    const bots = ents.filter(e => e.team === team && !(e.isPlayer && !SPECTATE));
    bots.forEach((e, i) => {
      if (e.hold && dryAt(e.hold[0], e.hold[1], L) && !game.tideMoved) return;
      const list = (i % 5 < 2 ? own : mid).length ? (i % 5 < 2 ? own : mid) : dry;
      e.hold = list[Math.floor(rnd() * list.length)] || null; e.path = null; e.cleared = null;
    });
  }
  game.tideMoved = false;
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
  if (game.state !== 'live') return;
  const alive = (side) => ents.some(e => e.alive && sideOf(e) === side);
  const atkTeam = game.side.indexOf('atk'), defTeam = 1 - atkTeam;
  if (!alive('def')) return endRound(atkTeam, 'All defenders eliminated');
  if (!alive('atk')) return endRound(defTeam, 'All attackers eliminated');
}
function endRound(winner, reason) {
  (window.__rounds ||= []).push({ r: game.round, winner, side: game.side[winner], reason, t: +(ROUND_TIME - game.roundT).toFixed(1), kills: game.feed.length, stage: game.tide.stage, drowned: game.drowned || 0 });
  game.state = 'post'; game.postT = POST_TIME; game.winner = winner;
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'end', side: game.side[winner] });
  game.score[winner]++;
  const loser = 1 - winner;
  game.lossStreak[winner] = 0; game.lossStreak[loser] = Math.min(game.lossStreak[loser] + 1, 4);
  for (const e of ents) {
    if (e.team === winner) e.money += 3250;
    else e.money += 1400 + 500 * (game.lossStreak[loser] - 1);
    e.money = Math.min(16000, e.money);
    e.planting = false; e.defusing = null; e.act = 0;
  }
  game.cap.prog = 0;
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
// wading slows everyone down (knee-deep: a little, waist-deep: half speed)
const wadeK = (e) => { const d = MAP.depthAt(e.x, game.tide.L); return 1 - 0.5 * clamp((d - 0.15) / 0.6, 0, 1); };
function botUpdate(b, dt) {
  if (!b.alive) return;
  const w = WEAPONS[b.gun.key], g0 = gy(b);
  const eye = new THREE.Vector3(b.x, 1.64 + g0, b.z);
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
      if (oy < game.tide.L - 0.1) continue;   // a head under the water is out of sight
      const ox = o.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld() : null;
      const head = new THREE.Vector3(ox ? ox.x : o.x, oy, ox ? ox.z : o.z), chest = new THREE.Vector3(o.x, 1.15 + gy(o), o.z);
      if (((MAP.lineClear(eye, head) && !smokeBlocks(eye, head)) || (MAP.lineClear(eye, chest) && !smokeBlocks(eye, chest))) && d < bd) { best = o; bd = d; }
    }
    if (b.blind > 0.5) best = null;
    if (best !== b.target) { b.target = best; b.seeT = 0; }
    botNades(b);
    if (best) { b.lastSeen = { x: best.x, z: best.z, t: game.t }; game.intel[b.team] = { x: best.x, z: best.z, t: game.t }; }
  }
  b.cd -= dt; b.recoil = Math.max(0, b.recoil - dt * 0.12); b.swing = Math.max(0, b.swing - dt * 3);
  if (b.reload > 0) { b.reload -= dt; if (b.reload <= 0) { const need = w.mag - b.gun.mag, take = Math.min(need, b.gun.reserve); b.gun.mag += take; b.gun.reserve -= take; } }

  let moveTo = null, speed = 4.4 * w.speed * wadeK(b) * (b.blind > 0.5 ? 0.35 : 1) * (b.pin > 0 ? 0.15 : 1);
  const t = b.target && b.target.alive ? b.target : null;
  updateWeaponState(b, dt, !!t && b.seeT > diff.react * 0.5);
  if (t) {
    b.seeT += dt;
    const oy = eyeY(t), aimHead = (b.aimHead ??= rnd() < diff.head);
    const tx = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().x : t.x, tz = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().z : t.z;
    const ay = aimHead ? oy : 1.15 + gy(t);
    const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz);
    let wantPitch = Math.atan2(ay - eye.y, dist);
    if (w.proj) wantPitch += Math.atan2(0.5 * G * (w.proj.g ?? 1) * (dist / w.proj.v) ** 2, dist);   // lead the drop of nails and harpoons
    const wantYaw = yawTo(dx, dz), dy = angDiff(b.yaw, wantYaw), dp = wantPitch - b.pitch, step = diff.turn * dt;
    b.yaw += clamp(dy, -step, step); b.pitch += clamp(dp, -step, step);
    // strafe while fighting
    b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = rr(0.5, 1.3); b.strafe = rnd() < 0.5 ? -1 : (rnd() < 0.3 ? 0 : 1); }
    if (w.cls !== 'dmr' && b.strafe) { const sx = Math.cos(b.yaw) * b.strafe, sz = -Math.sin(b.yaw) * b.strafe; moveTo = { x: b.x + sx, z: b.z + sz }; speed *= 0.45; }
    if (w.melee && dist > w.melee.reach * 0.7) { moveTo = { x: tx, z: tz }; speed = 4.6 * w.speed * wadeK(b); }   // axe: charge
    else if (w.range && dist > w.range * 0.75) { moveTo = { x: tx, z: tz }; speed *= 1.8; }                    // arc cutter: close in
    if (b.gun.mag === 0 && !w.melee) startReload(b);
    const aligned = Math.abs(dy) < (w.melee ? 0.4 : 0.06) && Math.abs(dp) < (w.melee ? 0.6 : 0.06);
    if (b.seeT > diff.react && aligned && b.reload <= 0 && !(w.melee && dist > w.melee.reach) && !(w.range && dist > w.range)) {
      if (b.burstPause > 0) b.burstPause -= dt;
      else if (b.cd <= 0) {
        if (fire(b, eye, dirFrom(b.yaw, b.pitch))) {
          if (!w.auto && !w.burst && !w.melee) b.cd += w.rate * rr(0.6, 1.4);
          if (w.auto && !w.beam && ++b.burst >= (dist > 20 ? 3 : 6)) { b.burst = 0; b.burstPause = rr(0.18, 0.4); b.aimHead = undefined; }
        }
      }
    }
  } else {
    b.aimHead = undefined;
    if (b.gun.mag < WEAPONS[b.gun.key].mag * 0.4 && !w.melee) startReload(b);
    moveTo = botGoal(b);
    if (b.lastSeen && (game.t - b.lastSeen.t > 6 || !dryAt(b.lastSeen.x, b.lastSeen.z, game.tide.L, 0.6))) b.lastSeen = null;
    if (b.lastSeen && Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z) < 26) {
      moveTo = { x: b.lastSeen.x, z: b.lastSeen.z }; speed *= 0.8;
      if (Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z) < 1.5) b.lastSeen = null;
    }
    if (b.yawHint !== undefined) { b.yaw += clamp(angDiff(b.yaw, b.yawHint), -6 * dt, 6 * dt); if (Math.abs(angDiff(b.yaw, b.yawHint)) < 0.05) b.yawHint = undefined; }
    b.pitch *= 0.9;
  }
  // the tide: never stand in deep water — wade back up the beach, even mid-fight
  const L = game.tide.L, safeX = MAP.edgeX(L) - 1.5;
  if (MAP.depthAt(b.x, L) > 0.55 || (moveTo && !t && MAP.depthAt(moveTo.x, L) > 0.45)) {
    const tx = Math.max(safeX + 3, b.x + 3); moveTo = { x: Math.min(tx, 20), z: b.z + (b.z > 30 ? -2 : b.z < -30 ? 2 : 0) }; b.lastSeen = null;
  }
  b.vx = 0; b.vz = 0;
  if (moveTo) {
    if (t) stepToward(b, moveTo.x, moveTo.z, speed, dt);
    else followPath(b, moveTo.x, moveTo.z, speed, dt, !t);
  }
  animateSoldier(b, dt);
}
function botGoal(b) {
  const elapsed = ROUND_TIME - game.roundT, L = game.tide.L;
  const mine = ents.filter(e => e.alive && e.team === b.team).length, theirs = ents.filter(e => e.alive && e.team !== b.team).length;
  // hunt: late in the round, or when the crew has the numbers, go to where the other crew was last reported
  if (elapsed > 50 || mine > theirs + 1 || b.hunt) {
    b.hunt = true;
    const it = game.intel[b.team];
    if (it && game.t - it.t < 9 && dryAt(it.x, it.z, L, 0.5)) return { x: it.x + b.offset[0], z: it.z + b.offset[1] };
    if (elapsed > 65) {   // crew radio: the nearest enemy's rough position
      const o = nearestTo(b, q => q.team !== b.team);
      if (o) return { x: clamp(o.x + b.offset[0] * 2, MAP.edgeX(L) + 1, 21), z: o.z + b.offset[1] * 2 };
    }
  }
  if (!b.hold || !dryAt(b.hold[0], b.hold[1], L, 0.4)) assignHolds();
  if (b.hold) return { x: b.hold[0], z: b.hold[1] };
  return { x: 12 + b.offset[0], z: b.offset[1] * 3 };
}
function nearestTo(p, f) { let best = null, bd = 1e9; for (const e of ents) if (e.alive && f(e)) { const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } } return best; }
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
  const g0 = gy(b); m.position.set(b.x, g0, b.z); m.rotation.y = b.yaw;
  const sp = Math.hypot(b.vx, b.vz);
  b.walkPh += dt * sp * 2.2;
  const amt = Math.min(sp / 4, 1), sw = Math.sin(b.walkPh) * amt * 0.55;
  const P = b.parts, low = b.planting || b.defusing;
  if (m.userData.rigged) {
    const K = window.__boneSign || 1;
    boneRot(P.legL, K * (low ? 0.9 : sw)); boneRot(P.legR, K * (low ? 0.9 : -sw));
    boneRot(P.shinL, -K * (low ? 1.7 : Math.max(0, -Math.sin(b.walkPh)) * amt * 0.9)); boneRot(P.shinR, -K * (low ? 1.7 : Math.max(0, Math.sin(b.walkPh)) * amt * 0.9));
    boneRot(P.torso, -K * b.pitch * 0.6); boneRot(P.head, -K * b.pitch * 0.4);
    m.position.y = g0 + (low ? -0.32 : Math.abs(Math.sin(b.walkPh)) * 0.025 * amt);
  } else {
    if (P.legL) { P.legL.rotation.x = sw; P.legR.rotation.x = -sw; }
    if (P.torso) P.torso.rotation.x = b.pitch * 0.5;
    if (P.head) P.head.rotation.x = b.pitch * 0.5;
    if (P.armR) { P.armR.rotation.set(1.2 + b.pitch * 0.5, 0, 0.12); P.armL.rotation.set(1.35 + b.pitch * 0.5, 0, 0.62); }
    if (P.hips) P.hips.position.y = low ? 0.6 : 0.92 + Math.abs(Math.sin(b.walkPh)) * 0.03 * amt;
  }
  if (b.gunMesh) b.gunMesh.rotation.x = b.swing > 0 ? -Math.sin((1 - b.swing) * Math.PI) * 1.6 : 0;   // axe swing
  b.stepT -= dt * sp;
  const wet = MAP.depthAt(b.x, game.tide.L);
  if (b.stepT <= 0 && sp > 2) { b.stepT = 1.6; if (!SPECTATE) (wet > 0.08 ? sfx.splash({ x: b.x, z: b.z }) : sfx.step({ x: b.x, z: b.z })); }
  if (wet > 0.08 && sp > 1 && rnd() < dt * 6) puff(TEX_SPLASH, new THREE.Vector3(b.x + rr(-0.3, 0.3), game.tide.L + 0.05, b.z + rr(-0.3, 0.3)), rr(0.3, 0.5), 0.5, 1.6, false, new THREE.Vector3(0, 0.8, 0));
}
function animateDeath(e, dt) {
  if (!e.mesh || e.dieT === undefined) return;
  e.dieT += dt;
  const k = Math.min(e.dieT / 0.45, 1);
  e.mesh.rotation.x = -k * 1.45 * (e.dieDir > 0 ? 1 : 1); e.mesh.position.y = gy(e) + 0.05 * k;
  if (e.dieT > 8) e.mesh.visible = false;
}

// ---------- shared glow / fire / smoke sprites ----------
const TEX_GLOW = spriteTex([[0, 'rgba(255,110,80,1)'], [0.25, 'rgba(255,60,30,.55)'], [1, 'rgba(255,40,20,0)']]);
const TEX_FIRE = spriteTex([[0, 'rgba(255,240,180,1)'], [0.3, 'rgba(255,140,40,.85)'], [1, 'rgba(200,40,0,0)']]);
const TEX_DARK = spriteTex([[0, 'rgba(46,44,42,.9)'], [0.6, 'rgba(58,56,54,.55)'], [1, 'rgba(58,56,54,0)']]);
// ---------- the tide ----------
// The water level climbs in stages (MAP.TIDE) during each round. A big water plane sits at that level; the sloped beach
// shows through where it is shallow, the hulls flood from their open sterns, foam marks the waterline.
const TIDE_W = { name: 'the tide', pen: 1, reward: 300 };
const TIDE_ENT = { name: 'The tide', team: -1, kills: 0, money: 0, isPlayer: false, x: 0, z: 0 };
function resetTide() { Object.assign(game.tide, { L: MAP.TIDE[0][1], from: MAP.TIDE[0][1], stage: 0, moveT: MAP.TIDE_MOVE }); game.intel = [null, null]; game.drowned = 0; game.tideMoved = false; }
function tideUpdate(dt) {
  const T = game.tide, elapsed = ROUND_TIME - game.roundT;
  if (T.stage + 1 < MAP.TIDE.length && elapsed >= MAP.TIDE[T.stage + 1][0]) {
    T.stage++; T.from = T.L; T.moveT = 0; game.tideMoved = true; assignHolds();
    sfx.tide();
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'tide', n: T.stage });
    if (!SPECTATE) showMsg(`TIDE ${T.stage} / ${MAP.TIDE.length - 1}`, T.stage === MAP.TIDE.length - 1 ? 'High water — the hulls are lost, fight on the yard' : 'The water is rising — get out of the deep end', 2.6, '#8fd6ff');
  }
  T.moveT = Math.min(MAP.TIDE_MOVE, T.moveT + dt);
  const k = T.moveT / MAP.TIDE_MOVE; T.L = T.from + (MAP.TIDE[T.stage][1] - T.from) * k * k * (3 - 2 * k);
  // drowning: deep water costs health every half second, more the deeper you stand (armour does not help)
  for (const e of ents) {
    if (!e.alive) continue;
    if (e.pin > 0) e.pin -= dt;
    const d = MAP.depthAt(e.x, T.L);
    if (d < MAP.DEEP) { e.drownT = 0; continue; }
    e.drownT += dt;
    if ((e.drownTick = (e.drownTick || 0) - dt) <= 0) {
      e.drownTick = 0.5;
      const by = e.lastHit && game.t - e.lastHit.t < 6 && e.lastHit.by.alive !== undefined ? e.lastHit.by : TIDE_ENT;
      if (e.isPlayer && !SPECTATE) { sfx.gasp(); haptic('left', 0.5, 60); }
      const was = e.alive; damage(e, by, (6 + 16 * clamp((d - MAP.DEEP) / 0.8, 0, 1)) * (e.drownT > 4 ? 1.6 : 1), 'body', TIDE_W);
      if (was && !e.alive) game.drowned = (game.drowned || 0) + 1;
    }
  }
}
// water surface: depth from the beach slope, silt-green shallows, dark channel, ripples, foam at the waterline, fogged with the scene
const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { L: { value: -2.6 }, t: { value: 0 }, shore: { value: MAP.SHORE_X }, slope: { value: MAP.SLOPE }, sky: { value: new THREE.Color(0x67747c) },
    fogC: { value: new THREE.Color(0x7f888e) }, fogN: { value: 70 }, fogF: { value: 820 } },
  vertexShader: 'varying vec3 vw; void main(){ vec4 w = modelMatrix*vec4(position,1.); vw = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
  fragmentShader: `uniform float L, t, shore, slope, fogN, fogF; uniform vec3 sky, fogC; varying vec3 vw;
    float wav(vec2 p, vec2 d, float f, float sp, float ph){ return sin(dot(p, d) * f + t * sp + ph); }
    vec2 grad(vec2 p, float amp){   // slope of a sum of directional waves (analytic derivative)
      vec2 g = vec2(0.0);
      vec2 D[6]; D[0]=normalize(vec2(1.0,0.35)); D[1]=normalize(vec2(0.8,-0.6)); D[2]=normalize(vec2(0.2,1.0)); D[3]=normalize(vec2(-0.7,0.7)); D[4]=normalize(vec2(1.0,-0.1)); D[5]=normalize(vec2(0.45,0.9));
      float F[6]; F[0]=0.55; F[1]=0.9; F[2]=1.6; F[3]=2.7; F[4]=4.3; F[5]=7.1;
      for (int i = 0; i < 6; i++) { float a = amp / (1.0 + float(i) * 0.9); g += D[i] * F[i] * a * cos(dot(p, D[i]) * F[i] + t * (0.8 + F[i] * 0.35) + float(i) * 1.7); }
      return g;
    }
    void main(){
      float g = vw.x < shore ? (vw.x - shore) * slope : 0.0;
      float d = L - g;
      if (d < -0.02) discard;
      float dist = length(cameraPosition - vw);
      vec2 gr = grad(vw.xz, 0.06 / (1.0 + dist * 0.04));
      vec3 n = normalize(vec3(-gr.x, 1.0, -gr.y));
      vec3 V = normalize(cameraPosition - vw);
      vec3 R = reflect(-V, n);
      vec3 skyR = mix(fogC * 0.72, sky * 0.62, smoothstep(0.0, 0.45, R.y));
      float fr = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
      vec3 body = mix(vec3(0.27, 0.26, 0.21), vec3(0.045, 0.065, 0.07), smoothstep(0.0, 1.4, d));
      vec3 col = mix(body, skyR, clamp(fr, 0.0, 0.55));
      vec3 sunD = normalize(vec3(0.93, 0.3, -0.29));
      col += vec3(1.0, 0.82, 0.62) * pow(max(dot(R, sunD), 0.0), 180.0) * 0.9;
      float crest = smoothstep(0.75, 1.0, wav(vw.xz, normalize(vec2(1.0, 0.3)), 1.1, 1.4, 0.0) * wav(vw.xz, normalize(vec2(0.3, 1.0)), 2.3, 1.1, 2.0));
      float foam = smoothstep(0.09, 0.0, d + gr.x * 0.6) + crest * smoothstep(0.45, 0.05, d) * 0.35;
      col = mix(col, vec3(0.78, 0.8, 0.79), clamp(foam, 0.0, 1.0) * 0.75);
      float a = clamp(0.55 + d * 0.6 + fr * 0.3, 0.55, 0.96) * smoothstep(-0.02, 0.05, d);
      col = mix(col, fogC, smoothstep(fogN, fogF, dist));
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
    }`,
}));
water.renderOrder = 2; water.frustumCulled = false; scene.add(water);
const _skyP = new THREE.Vector3();
function updateWater(dt) {
  const u = water.material.uniforms; u.t.value += dt; sky.material.uniforms.t.value += dt; sky.position.copy(camera.getWorldPosition(_skyP));
  u.L.value = CAPTURE && Q.get('tideL') ? +Q.get('tideL') : game.state === 'menu' || game.state === 'armory' ? -0.9 : game.tide.L; water.position.y = u.L.value;
}
// ---------- grenades ----------
const projs = [], smokes = [], _smCam = new THREE.Vector3();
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
  e.nades[type]--;
  const mesh = makeNade(type); mesh.position.copy(origin); scene.add(mesh);
  projs.push({ type, p: origin.clone(), v: vel.clone(), t: NADES[type].fuse, owner: e, mesh, spin: new THREE.Vector3(rr(-9, 9), rr(-9, 9), rr(-9, 9)) });
  if (e === viewOwner() || !SPECTATE) sfx.click();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'throw', nade: type });
  return true;
}
const shellGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.09, 10).rotateX(Math.PI / 2), shellMat = new THREE.MeshStandardMaterial({ color: 0x3c4430, roughness: 0.6, metalness: 0.3 });
const boltGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.42, 6).rotateX(Math.PI / 2), boltMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4, metalness: 0.7 });
const finGeo = new THREE.BoxGeometry(0.001, 0.022, 0.06).translate(0, 0, 0.17), finMat = new THREE.MeshStandardMaterial({ color: 0xd8562a, roughness: 0.6 });
const rocketGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.62, 12).rotateX(Math.PI / 2), rocketMat = new THREE.MeshStandardMaterial({ color: 0x59603f, roughness: 0.55, metalness: 0.3 });
const _sv = new THREE.Vector3(), _sd = new THREE.Vector3();
const nailGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 0.09, 5).rotateX(Math.PI / 2), nailHead = new THREE.CylinderGeometry(0.006, 0.006, 0.002, 8).rotateX(Math.PI / 2).translate(0, 0, 0.045);
const nailMat = new THREE.MeshStandardMaterial({ color: 0x8a8c90, roughness: 0.35, metalness: 0.9 });
const harpGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.95, 8).rotateX(Math.PI / 2).translate(0, 0, 0.1), harpTip = new THREE.ConeGeometry(0.022, 0.16, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.45);
const harpBarb = new THREE.BoxGeometry(0.06, 0.004, 0.05).translate(0, 0, -0.34);
const harpMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.4, metalness: 0.8 }), harpTipMat = new THREE.MeshStandardMaterial({ color: 0xb0b4b8, roughness: 0.25, metalness: 1 });
const BOLTLIKE = new Set(['bolt', 'nail', 'harpoon']);
function projMesh(kind) {
  if (kind === 'nail') { const g = new THREE.Group(); g.add(new THREE.Mesh(nailGeo, nailMat), new THREE.Mesh(nailHead, nailMat)); return g; }
  if (kind === 'harpoon') { const g = new THREE.Group(); g.add(new THREE.Mesh(harpGeo, harpMat), new THREE.Mesh(harpTip, harpTipMat)); for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(harpBarb, harpTipMat); b.rotation.z = r; g.add(b); } return g; }
  if (kind === 'bolt') { const g = new THREE.Group(); g.add(new THREE.Mesh(boltGeo, boltMat)); for (const r of [0, 2.1, 4.2]) { const f = new THREE.Mesh(finGeo, finMat); f.rotation.z = r; g.add(f); } return g; }
  if (kind === 'rocket') {
    const g = getAsset('rocket_round') ? getAsset('rocket_round').clone(true) : new THREE.Mesh(rocketGeo, rocketMat);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_FIRE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(0.5); s.position.z = 0.4;
    const grp = new THREE.Group(); grp.add(g, s); return grp;
  }
  return new THREE.Mesh(shellGeo, shellMat);
}
function launchShell(e, origin, dir, w) {
  const mesh = projMesh(w.proj.kind); mesh.position.copy(origin); scene.add(mesh);
  const pr = { type: 'gl', kind: w.proj.kind || 'shell', p: origin.clone(), v: dir.clone().multiplyScalar(w.proj.v), t: BOLTLIKE.has(w.proj.kind) ? 3 : 5, owner: e, mesh, start: origin.clone(), w, trailT: 0 };
  if (pr.kind === 'harpoon') {   // the steel line pays out behind the harpoon
    pr.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([origin, origin]), new THREE.LineBasicMaterial({ color: 0x2a2c2e, transparent: true, opacity: 0.85 }));
    scene.add(pr.line);
  }
  projs.push(pr);
}
// a bolt that hit a wall stays stuck in it for a while
const stuck = [];
function stickBolt(pr) { stuck.push({ m: pr.mesh, t: pr.kind === 'nail' ? 6 : 12 }); if (stuck.length > 48) scene.remove(stuck.shift().m); }
function updateStuck(dt) { for (let i = stuck.length - 1; i >= 0; i--) if ((stuck[i].t -= dt) <= 0) { scene.remove(stuck[i].m); stuck.splice(i, 1); } }
function updateShell(pr, dt) {   // returns true when the projectile is finished
  const p = pr.p, v = pr.v, h = dt / 3, g = G * (pr.w.proj.g ?? 1); let hit = false, he = null;
  for (let k = 0; k < 3 && !hit; k++) {
    v.y -= g * h;
    const sp = v.length(), step = sp * h; _sd.copy(v).divideScalar(sp);
    let tHit = MAP.rayMap(p.x, p.y, p.z, _sd.x, _sd.y, _sd.z, step);
    he = hitEnts(pr.owner, p, _sd, tHit); if (he.ent) tHit = he.t;
    if (tHit < step) { p.addScaledVector(_sd, tHit); hit = true; } else p.addScaledVector(_sd, step);
  }
  pr.mesh.position.copy(p); pr.mesh.lookAt(_sv.copy(p).add(v)); if (pr.kind !== 'shell') pr.mesh.rotateY(Math.PI);   // bolt / rocket meshes point along +Z
  pr.t -= dt;
  if (pr.kind === 'rocket' && (pr.trailT -= dt) <= 0) { pr.trailT = 0.03; puff(TEX_DUST, p.clone().addScaledVector(_sd, -0.5), 0.35, 1.6, 3.2); puff(TEX_FIRE, p.clone().addScaledVector(_sd, -0.4), 0.3, 0.08, 0.6, true); }
  if (pr.line) { const a = pr.line.geometry.attributes.position; a.setXYZ(1, p.x, p.y, p.z); a.needsUpdate = true; pr.line.geometry.computeBoundingSphere(); }
  if (BOLTLIKE.has(pr.kind)) {
    const L = game.tide.L;
    if (!hit && p.y < L && MAP.depthAt(p.x, L) > 0.05) {   // into the water: a splash, and it is gone
      puff(TEX_SPLASH, p.clone().setY(L + 0.1), pr.kind === 'harpoon' ? 0.7 : 0.3, 0.5, 2, false, new THREE.Vector3(0, 1.6, 0)); endLine(pr); return true;
    }
    if (hit && he && he.ent) {
      const w = pr.w, mult = he.part === 'head' ? w.head : he.part === 'legs' ? 0.75 : 1;
      if (w.pin && he.ent.alive) he.ent.pin = w.pin;   // the harpoon pins its target in place for a moment
      puff(TEX_BLOOD, p, 0.3, 0.25, 1); damage(he.ent, pr.owner, w.dmg * mult, he.part, w); endLine(pr);
      if (pr.owner.isPlayer && !SPECTATE) { if (he.part === 'head') sfx.headshot(); else sfx.hit(); hitMarker(he.part === 'head'); }
      return true;
    }
    if (hit) { puff(TEX_DUST, p, pr.kind === 'nail' ? 0.12 : 0.2, 0.4, 2); if (pr.kind !== 'nail' || rnd() < 0.3) sfx.thunk({ x: p.x, z: p.z }); stickBolt(pr); pr.stuck = true; endLine(pr); return true; }
    if (pr.t <= 0) endLine(pr);
    return pr.t <= 0;
  }
  if (hit && p.distanceTo(pr.start) >= (pr.w.proj.arm ?? 3)) detonateShell(pr);
  else if (hit) puff(TEX_DUST, p, 0.35, 0.4, 2);   // not armed yet: a dud
  return hit || pr.t <= 0;
}
function endLine(pr) { if (pr.line) { fx.push({ o: pr.line, life: 0.5, max: 0.5, line: true }); pr.line = null; } }
function detonateShell(pr) {
  const p = pr.p.clone(); p.y = Math.max(p.y, 0.12); const w = pr.w, camD = +camWorld().distanceTo(p).toFixed(1);
  const big = pr.kind === 'rocket';
  puff(TEX_FLASH, p.clone().setY(p.y + 0.3), big ? 3.6 : 2.2, big ? 0.4 : 0.3, 2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.5), big ? 4.5 : 3, 1.4, 1.8);
  if (big) { puff(TEX_FIRE, p.clone().setY(p.y + 0.6), 2.4, 0.5, 1.8, true); puff(TEX_DARK, p.clone().setY(p.y + 1.2), 3, 3.5, 2, false, new THREE.Vector3(0, 1, 0)); }
  muzzleLight.color.set(0xffb060); muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = big ? 55 : 30;
  sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); shake = Math.max(shake, clamp(1 - camD / 16, 0, 0.5));
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'frag', d: camD });
  const top = p.clone().setY(p.y + 0.3);
  for (const e of ents) {
    if (!e.alive || e.team === pr.owner.team) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z, Math.max(0, p.y - 1.8) * 0.6); if (d > w.proj.r) continue;
    if (!MAP.lineClear(top, new THREE.Vector3(e.x, 1.1, e.z)) && !MAP.lineClear(top, new THREE.Vector3(e.x, 0.4, e.z))) continue;
    damage(e, pr.owner, w.dmg * Math.pow(1 - d / w.proj.r, 1.1), 'body', w);
  }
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
    if (pr.type === 'gl') { if (updateShell(pr, dt)) { if (!pr.stuck) scene.remove(pr.mesh); projs.splice(i, 1); } continue; }
    const sub = 3, h = dt / sub;
    for (let k = 0; k < sub; k++) {
      v.y -= G * h;
      const nx = p.x + v.x * h, ny = p.y + v.y * h, nz = p.z + v.z * h;
      if (insideBox(nx, p.y, p.z)) { v.x *= -0.45; v.z *= 0.8; } else p.x = nx;
      if (insideBox(p.x, p.y, nz)) { v.z *= -0.45; v.x *= 0.8; } else p.z = nz;
      const fl = MAP.groundY(p.x) + 0.05;
      if (ny < fl) { p.y = fl; if (v.y < -1.2) { v.y *= -0.38; v.x *= 0.62; v.z *= 0.62; } else { v.y = 0; v.x *= 0.9; v.z *= 0.9; } }
      else if (insideBox(p.x, ny, p.z)) { if (v.y < 0) { v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; } else v.y = 0; }
      else p.y = ny;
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
  const p = pr.p.clone(); p.y = Math.max(p.y, MAP.groundY(p.x) + 0.15);
  const camD = +camWorld().distanceTo(p).toFixed(1);
  if (pr.type === 'he') {
    puff(TEX_FLASH, p.clone().setY(p.y + 0.4), 2.6, 0.35, 2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.6), 3.4, 1.6, 1.8); puff(TEX_DUST, p.clone().setY(p.y + 1.2), 2.4, 2.2, 2.2);
    muzzleLight.color.set(0xffb060); muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = 40;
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
    muzzleLight.color.set(0xfff4e0); muzzleLight.position.copy(p).setY(p.y + 0.5); muzzleLight.intensity = 60;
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
  const eye = new THREE.Vector3(b.x, 1.6 + gy(b), b.z);
  const toss = (type, tx, tz) => {
    const blocked = !MAP.lineClear(eye, new THREE.Vector3(tx, 1.2 + MAP.groundY(tx), tz));
    const th = blocked ? 0.95 : 0.6;
    b.yaw = yawTo(tx - b.x, tz - b.z);
    const o = eye.clone().add(dirFrom(b.yaw, 0).multiplyScalar(0.4));
    if (throwNade(b, type, o, lobVel(o, tx, tz, th))) { b.cd = 0.7; b.thrown[type] = true; return true; }
    return false;
  };
  if (b.lastSeen && game.t - b.lastSeen.t < 2.5) {
    const d = Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z);
    if (b.nades.he && d > 6 && d < 22 && rnd() < 0.3) return toss('he', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.flash && d > 6 && d < 15 && rnd() < 0.18) return toss('flash', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.smoke && d > 8 && d < 22 && b.hunt && rnd() < 0.2) return toss('smoke', (b.lastSeen.x + b.x) / 2, (b.lastSeen.z + b.z) / 2);
  }
}

// ---------- player (desktop + VR) ----------
const keys = {}; let mouseDX = 0, mouseDY = 0, mouseDown = false, locked = false;
let hurtFlash = 0, shake = 0, snapCooldown = 0;
const prevBtn = {};
function placePlayer() { rig.position.set(me.x, gy(me), me.z); rig.rotation.set(0, me.yaw, 0); camera.rotation.set(0, 0, 0); me.pitch = 0; if (!renderer.xr.isPresenting) camera.position.set(0, 1.65, 0); }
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
  game.cap.prog = 0;
  // ----- move -----
  const frozen = game.state === 'buy' || game.state === 'post' || !!me.planting || !!me.defusing;
  let mx = 0, mz = 0;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; }
  const len = Math.hypot(mx, mz);
  const speed = 4.6 * w.speed * ((!vr && keys.ShiftLeft) ? 0.5 : 1) * wadeK(me) * (me.pin > 0 ? 0.15 : 1);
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
  me.x = col.x; me.z = col.z; rig.position.y = gy(me);
  const wet = MAP.depthAt(me.x, game.tide.L);
  if (Math.hypot(me.vx, me.vz) > 1.5) { me.stepT -= dt * Math.hypot(me.vx, me.vz); if (me.stepT <= 0) { me.stepT = 2; wet > 0.08 ? sfx.splash(null, 1.6) : sfx.step(null); } }

  // ----- shoot / reload -----
  me.cd -= dt; me.recoil = Math.max(0, me.recoil - dt * 0.1);
  if (me.reload > 0) { me.reload -= dt; if (me.reload <= 0) { const need = w.mag - me.gun.mag, take = Math.min(need, me.gun.reserve); me.gun.mag += take; me.gun.reserve -= take; } }
  const trig = vr ? inp.trig : mouseDown;
  const trigEdge = edge('trig', trig);
  me.swing = Math.max(0, me.swing - dt * 3);
  if (w.melee && vr && ctrl.right && game.state === 'live') {   // VR axe: swing the right controller (fast enough = a strike)
    const lp = ctrl.right.position, prev = me.swPrev || lp.clone(), v = lp.clone().sub(prev).divideScalar(Math.max(dt, 1e-3)); me.swPrev = lp.clone();
    if (v.length() > 2.4 && me.cd <= 0) { const dir = v.normalize().applyQuaternion(rig.quaternion); swingAxe(me, muzzleWorld(), dir, w, dir); }
  }
  updateWeaponState(me, dt, trig && game.state !== 'buy' && game.state !== 'post' && !buyOpen && !me.planting && !me.defusing && me.reload <= 0);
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
const FONT = '"Saira Condensed","Arial Narrow",Arial,sans-serif', FONTD = '"Saira Stencil One","Saira Condensed",Arial,sans-serif';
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
  g.strokeStyle = 'rgba(70,194,216,.6)'; g.lineWidth = 4; rrect(g, 4, 4, pw - 8, ph - 8, 34); g.stroke();
  g.textAlign = 'center'; g.fillStyle = '#f3ede2';
  const btn = (label, x, y, w, h, action, sub) => {
    g.fillStyle = action === 'armory' ? '#ffc23d' : '#46c2d8'; rrect(g, x, y, w, h, 18); g.fill();
    g.fillStyle = '#0d1418'; g.font = `700 54px ${FONT}`; g.fillText(label, x + w / 2, y + h / 2 + (sub ? 2 : 18));
    if (sub) { g.font = `500 30px ${FONT}`; g.fillText(sub, x + w / 2, y + h / 2 + 40); }
    menuP.buttons.push({ x, y, w, h, action });
  };
  if (kind === 'main') {
    g.font = `400 150px ${FONTD}`; g.fillText('HULLGRAVE', pw / 2, 190);
    g.font = `500 40px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('5v5 tide elimination · shipbreaking beach · nailer, harpoon, arc cutter, axe', pw / 2, 255);
    btn('EASY', 120, 300, 320, 150, 'easy'); btn('NORMAL', 480, 300, 320, 150, 'normal'); btn('HARD', 840, 300, 320, 150, 'hard');
    const P = SK.profile();
    btn('ARMORY', 440, 485, 400, 112, 'armory', P ? `${P.tokens.toLocaleString('en-US')} tokens · supply crates` : 'supply crates');
    g.font = `500 34px ${FONT}`; g.fillStyle = '#c9c1b2'; g.textAlign = 'center';
    ['Left stick: move · Right stick: snap turn · Trigger: fire · A: reload · Swing the axe for real', 'B: buy · Left trigger: grenade · Y: pick grenade · Stay out of deep water'].forEach((l, i) => g.fillText(l, pw / 2, 680 + i * 50));
    g.fillStyle = '#46c2d8'; g.fillText('Point at a difficulty and pull the trigger', pw / 2, 830);
  } else if (kind === 'buy') {
    g.font = `800 80px ${FONT}`; g.fillText('BUY', pw / 2, 100);
    g.font = `600 44px ${FONT}`; g.fillStyle = '#7fe08a'; g.fillText(`$${me.money}`, pw / 2, 160);
    const items = buyItems();
    items.forEach(([k, name, price], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = 70 + col * 580, y = 180 + row * 100, can = me.money >= price && !owns(k), own = owns(k);
      g.fillStyle = own ? 'rgba(127,224,138,.95)' : can ? 'rgba(70,194,216,.95)' : 'rgba(90,90,90,.6)'; rrect(g, x, y, 560, 90, 16); g.fill();
      g.fillStyle = '#0d1418'; g.textAlign = 'left'; g.font = `700 38px ${FONT}`; g.fillText(name, x + 26, y + 44);
      g.font = `500 24px ${FONT}`; g.fillText(k === 'armor' ? 'GEAR' : NADES[k] ? 'GRENADE' : WEAPONS[k].cls.toUpperCase(), x + 26, y + 76);
      g.textAlign = 'right'; g.font = `700 38px ${FONT}`; g.fillText(price ? `$${price}` : 'free', x + 532, y + 58); g.textAlign = 'center';
      menuP.buttons.push({ x, y, w: 560, h: 90, action: 'buy:' + k });
    });
    g.font = `500 32px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('Press B to close', pw / 2, 922);
  } else if (kind === 'end') {
    const won = game.score[me.team] > game.score[1 - me.team];
    g.font = `800 140px ${FONT}`; g.fillStyle = won ? '#7fe08a' : '#ff6a55'; g.fillText(won ? 'VICTORY' : 'DEFEAT', pw / 2, 200);
    g.font = `700 80px ${FONT}`; g.fillStyle = '#f3ede2'; g.fillText(`${game.score[0]} — ${game.score[1]}`, pw / 2, 310);
    g.font = `500 40px ${FONT}`; g.fillText(`Your K/D: ${me.kills} / ${me.deaths}`, pw / 2, 380);
    const P = SK.profile();
    g.fillStyle = '#ffc23d'; g.fillText(`+${game.lastEarn} armory tokens · ${P ? P.tokens.toLocaleString('en-US') : 0} total`, pw / 2, 440);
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
  ents = []; me = null;
  clearNades();
  if (viewGun) viewGun.visible = false;
  wrist.mesh.visible = false; hurtSphere.material.opacity = 0; flashSphere.material.opacity = 0;
  $('hud').hidden = true;
  armory.enter();
}
const BUY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight'];
const KEY_LABEL = (c) => c.replace('Digit', '').replace('Minus', '-').replace('Equal', '=').replace('BracketLeft', '[').replace('BracketRight', ']');
function buyItems() { return [['armor', 'Armor + helmet', ARMOR_PRICE], ...NADE_KEYS.map(k => [k, NADES[k].name, NADES[k].price]), ...BUY.map(k => [k, WEAPONS[k].name, WEAPONS[k].price])]; }
function owns(k) { return k === 'armor' ? me.armor >= 100 : NADES[k] ? me.nades[k] > 0 : me.gun.key === k; }
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; document.getElementById('menu').hidden = true; document.getElementById('end').hidden = true; toggleBuy(false); }
function showMainMenu() {
  for (const e of ents) e.mesh && (e.mesh.visible = false);
  ents = []; me = null; clearNades();
  const mt = document.querySelector('#menu .tokens'); if (mt && SK.profile()) mt.textContent = SK.profile().tokens.toLocaleString('en-US');
  rig.position.set(18, 0, 38); rig.rotation.set(0, 0.62, 0); camera.position.set(0, renderer.xr.isPresenting ? 0 : 1.65, 0); camera.rotation.set(0, 0, 0);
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
    const te = el.querySelector('.tokens'); if (te) te.textContent = `+${game.lastEarn} armory tokens · ${SK.profile().tokens.toLocaleString('en-US')} total`;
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
  g.fillStyle = TEAMS[0].css; g.fillText(game.score[0], 24, 54); g.fillStyle = '#f3ede2'; g.textAlign = 'center'; g.fillText(timerText(), pw / 2, 54);
  g.textAlign = 'right'; g.fillStyle = TEAMS[1].css; g.fillText(game.score[1], pw - 24, 54);
  g.textAlign = 'left'; g.fillStyle = me.hp > 30 ? '#f3ede2' : '#ff6a55'; g.font = `800 84px ${FONT}`; g.fillText(Math.ceil(me.hp), 24, 150);
  g.font = `500 30px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText('HP   armor ' + Math.ceil(me.armor), 24, 186);
  g.textAlign = 'right'; g.fillStyle = me.lock ? '#ff6a55' : '#f3ede2'; g.font = `800 84px ${FONT}`; g.fillText(me.reload > 0 ? '··' : me.gun.mag, pw - 24, 150);
  g.font = `500 30px ${FONT}`; g.fillStyle = '#c9c1b2'; g.fillText(`/ ${me.gun.reserve}  ${WEAPONS[me.gun.key].name}${gunState()}`, pw - 24, 186);
  g.textAlign = 'left'; g.fillStyle = '#7fe08a'; g.font = `700 40px ${FONT}`; g.fillText('$' + me.money, 24, 250);
  g.textAlign = 'right'; g.fillStyle = MAP.depthAt(me.x, game.tide.L) >= MAP.DEEP ? '#ff6a55' : '#8fd6ff'; g.fillText(objLabel(), pw - 24, 250);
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
  $('ammo').textContent = WEAPONS[me.gun.key].melee ? 'melee' : me.reload > 0 ? 'reloading' : `${me.gun.mag} / ${me.gun.reserve}`; $('wname').textContent = WEAPONS[me.gun.key].name + gunState();
  $('money').textContent = '$' + me.money;
  $('nades').innerHTML = NADE_KEYS.map(k => `<span class="${me.nades[k] ? '' : 'off'}"><kbd>${NADES[k].key.slice(3)}</kbd> ${NADES[k].short}</span>`).join(' ');
  $('role').textContent = roleText(); $('obj').textContent = objLabel();
  const prog = game.cap.prog;
  $('prog').hidden = !prog; $('progbar').style.width = (prog * 100) + '%';
  $('feed').innerHTML = game.feed.map(f => `<div><b style="color:${(TEAMS[f.at] || { css: '#8fd6ff' }).css}">${esc(f.a)}</b> ${esc(f.w)}${f.hs ? ' ◎' : ''} <b style="color:${TEAMS[f.vt].css}">${esc(f.v)}</b></div>`).join('');
  $('alive').textContent = `${ents.filter(e => e.team === 0 && e.alive).length} v ${ents.filter(e => e.team === 1 && e.alive).length}`;
  $('dead').hidden = me.alive;
}
function objLabel() {
  const T = game.tide, nx = MAP.TIDE[T.stage + 1], el = ROUND_TIME - game.roundT;
  return `TIDE ${T.stage}/${MAP.TIDE.length - 1}` + (nx && game.state === 'live' ? ` · rises in ${Math.max(0, Math.ceil(nx[0] - el))}s` : T.stage === MAP.TIDE.length - 1 ? ' · HIGH WATER' : '');
}
function gunState() {
  const w = WEAPONS[me.gun.key];
  return w.melee ? '' : w.beam ? (me.lock ? ' · OVERHEAT' : ` · heat ${Math.round(me.heat * 100)}%`) : w.rail ? ` · charge ${Math.round(me.spin * 100)}%` : w.spinup ? ` · spin ${Math.round(me.spin * 100)}%` : '';
}
function roleText() {
  const d = MAP.depthAt(me.x, game.tide.L);
  if (me.pin > 0) return 'Harpooned — pinned in place!';
  if (d >= MAP.DEEP) return 'Deep water — you are drowning, get up the beach!';
  if (d > 0.2) return 'Wading — the water slows you down';
  const left = ents.filter(e => e.alive && e.team !== me.team).length;
  return `Eliminate the other crew — ${left} left`;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let hmT = 0;
function hitMarker(head) { const h = $('hitm'); h.classList.toggle('head', head); hmT = 0.15; }

// ---------- director (trailer / attract / pano capture) ----------
const director = { focus: null, shot: null, caption: '', title: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() };
const SHOTS = {
  get clean() { return this.trailer; },
  trailer: [
    { t: 0, d: 5, kind: 'fly', from: [-46, 5, -36], to: [-30, 13, -8], look: [-12, 3, 4], title: true },
    { t: 5, d: 6.5, kind: 'fp', side: 'atk', cap: '5v5 tactical rounds, built for VR' },
    { t: 11.5, d: 5, kind: 'track', cap: 'New gear: nailer, harpoon, arc cutter, breaker axe' },
    { t: 16.5, d: 6.5, kind: 'fp', side: 'def', cap: 'The tide rises every round. Hold ground or drown' },
    { t: 23, d: 4, kind: 'orbit', cap: 'A shipbreaking beach at stormy dawn' },
    { t: 27, d: 5, kind: 'fly', from: [20, 6, 36], to: [26, 20, 10], look: [-14, 0, -8], end: true },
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
const viewClear = (e, yaw, pitch = 0) => { const d = dirFrom(yaw, pitch); return MAP.rayMap(e.x, 1.64 + gy(e), e.z, d.x, d.y, d.z, 14); };
function fpScore(e) {   // trailer first-person focus: close to a fight, with an open view ahead (not a face full of wall)
  let bd = 60; for (const o of enemiesOf(e)) bd = Math.min(bd, Math.hypot(o.x - e.x, o.z - e.z));
  let open = 0; for (const a of [-0.35, 0, 0.35]) open += Math.min(10, viewClear(e, e.yaw + a));
  return -bd + open * 0.6 + (e.target && e.target.alive ? 6 : 0);
}
function bestFp(side, not) { let best = null, bs = -1e9; for (const e of ents) if (e.alive && e !== not && (!side || sideOf(e) === side)) { const sc = fpScore(e); if (sc > bs) { bs = sc; best = e; } } return best; }
function directorUpdate(dt) {
  if (MODE === 'pano' || MODE === 'shot') { if (viewGun) viewGun.visible = false; for (const e of ents) if (e.mesh) e.mesh.visible = e.dieT === undefined || e.dieT < 8; return; }
  const list = SHOTS[MODE] || SHOTS.attract;
  const total = list[list.length - 1].t + list[list.length - 1].d;
  const tt = MODE === 'attract' ? director.clock % total : director.clock;
  const shot = list.find(s => tt >= s.t && tt < s.t + s.d) || list[list.length - 1];
  const k = clamp((tt - shot.t) / shot.d, 0, 1);
  if (shot !== director.shot) {   // the tracking shot follows the fighter closest to an enemy
    director.shot = shot; director.focus = shot.kind === 'fp' ? bestFp(shot.side) || bestFp(null) : shot.kind === 'track' ? busiest(shot.side) : null; director.shotStart = tt;
    director.fyOff = 0; director.blockT = 0; director.trackI = undefined;
  }
  if (director.focus && !director.focus.alive && director.clock - (director.focus.deathSeen ??= director.clock) > 0.8) { director.focus = shot.kind === 'fp' ? bestFp(shot.side) || bestFp(null) : busiest(shot.side); director.shotStart = tt; director.fyOff = 0; director.trackI = undefined; }
  if (shot.kind === 'fp' && director.focus) {   // staring into a wall: cut to a fighter with a better view (at most every 1.5 s, not in the last 1.5 s)
    const fc = director.focus; director.blockT = viewClear(fc, (director.fy ?? fc.yaw) + 0) < 2.4 ? (director.blockT || 0) + dt : 0;
    if (director.blockT > 0.35 && shot.t + shot.d - tt > 1.5 && director.clock - (director.cutAt ?? -9) > 1.5) {
      const nf = bestFp(shot.side, fc); if (nf && fpScore(nf) > fpScore(fc) + 1) { director.focus = nf; director.cutAt = director.clock; director.shotStart = tt; director.fyOff = 0; director.blockT = 0; }
    }
  }
  const f = director.focus;
  camera.rotation.order = 'YXZ';
  if (viewGun) viewGun.visible = shot.kind === 'fp';
  for (const e of ents) if (e.mesh) e.mesh.visible = e.dieT === undefined || e.dieT < 8;
  if (shot.kind === 'fp' && f) {
    if (viewGunKey !== f.gun.key || viewGunOwner !== f) setViewGun(f.gun.key);
    if (f.mesh) f.mesh.visible = false;
    rig.position.set(f.x, gy(f), f.z); rig.rotation.set(0, 0, 0);
    camera.position.set(0, 1.64 + Math.sin(f.walkPh * 2) * 0.015, 0);
    // the view eases off a wall in front (up to ~50 deg toward open space); the bot model is hidden so the head can turn freely
    if (viewClear(f, f.yaw + (director.fyOff || 0)) < 3) { let bo = director.fyOff || 0, bd = -1;
      for (const o of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) { const d = viewClear(f, f.yaw + o) - Math.abs(o) * 2; if (d > bd) { bd = d; bo = o; } } director.fyOffT = bo; }
    else if (viewClear(f, f.yaw) > 5) director.fyOffT = 0;
    director.fyOff = (director.fyOff || 0) + ((director.fyOffT || 0) - (director.fyOff || 0)) * Math.min(1, dt * 3);
    const wantY = f.yaw + director.fyOff;
    director.fy = director.fy === undefined || director.shotStart === tt ? wantY : director.fy + angDiff(director.fy, wantY) * Math.min(1, dt * 14);
    camera.rotation.set(f.pitch + viewKick * 0.02, director.fy, 0);
  } else if (shot.kind === 'track' && f) {
    // candidate spots around the subject [back, side, height]: a clear line to it, then the most open frame (walls kept out of the shot)
    const fw = dirFrom(f.yaw, 0), rt = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw)), head = new THREE.Vector3(f.x, 1.45 + gy(f), f.z);
    const OFFS = [[-2.6, 0.9, 1.9], [-2.6, -0.9, 1.9], [-3.2, 0, 2.5], [-1.9, 1.5, 1.8], [-1.9, -1.5, 1.8], [-3.8, 1.3, 3.2]];
    const camAt = (o) => { const q = new THREE.Vector3(f.x, o[2] + gy(f), f.z).addScaledVector(fw, o[0]).addScaledVector(rt, o[1]); const c = MAP.collide(q.x, q.z, 0.3); q.x = c.x; q.z = c.z; return q; };
    const trackScore = (i) => { const q = camAt(OFFS[i]); if (insideBox(q.x, q.y, q.z) || !MAP.lineClear(q, head)) return -1e9;
      const yc = yawTo(head.x - q.x, head.z - q.z); let sc = 0; for (const a of [-0.45, -0.22, 0.22, 0.45]) { const d = dirFrom(yc + a, -0.04); sc += Math.min(9, MAP.rayMap(q.x, q.y, q.z, d.x, d.y, d.z, 9)); }
      return sc + (i === director.trackI ? 4 : 0) - i * 0.3; };
    const prevI = director.trackI;
    if (prevI === undefined || (director.trackCheck = (director.trackCheck || 0) - dt) <= 0) {
      director.trackCheck = 0.3; let bi = prevI ?? 0, bs = -1e9;
      for (let i = 0; i < OFFS.length; i++) { const sc = trackScore(i); if (sc > bs) { bs = sc; bi = i; } }
      director.trackI = bi;
    }
    const want = camAt(OFFS[director.trackI]);
    const snap = director.shotStart === tt || prevI === undefined || (director.trackI !== prevI && !MAP.lineClear(director.pos, want));   // never glide through a wall: cut instead
    director.pos.lerp(want, snap ? 1 : Math.min(1, dt * 4));
    director.look.lerp(new THREE.Vector3(f.x, 1.4 + gy(f), f.z).add(dirFrom(f.yaw, 0).multiplyScalar(4)), snap ? 1 : Math.min(1, dt * 5));
    setCam(director.pos, director.look);
  } else if (shot.kind === 'orbit') {
    // orbit the busiest fight; inside the cutting shed the arc stays low and under the roof
    const bf = busiest(null) || { x: 0, z: 0 }, fx = bf.x, fz = bf.z;
    if (director.shotStart === tt) { director.ox = fx; director.oz = fz; }
    director.ox += (fx - director.ox) * Math.min(1, dt * 2); director.oz += (fz - director.oz) * Math.min(1, dt * 2);
    const cx = director.ox, cz = director.oz, RF = MAP.ROOF, indoor = cx > RF[0] && cx < RF[2] && cz > RF[1] && cz < RF[3];
    const R = indoor ? 5 : 10, tgt = new THREE.Vector3(cx, 1.0 + MAP.groundY(cx), cz), heights = indoor ? [2.6, 3.2, 3.8] : [7.5, 9.5, 12, 15, 19];
    const at = (kk, H, a0 = director.oa) => new THREE.Vector3(cx + Math.sin(a0 + kk * 1.2) * R, H, cz + Math.cos(a0 + kk * 1.2) * R);
    const okP = (q) => !insideBox(q.x, q.y, q.z) && (!indoor || (q.x > RF[0] + 0.4 && q.x < RF[2] - 0.4 && q.z > RF[1] + 0.4 && q.z < RF[3] - 0.4));
    if (director.shotStart === tt) {   // first start angle + lowest height whose whole arc stays clear with a view of the target
      let best = null;
      for (const a0 of [0.6, 2.2, 3.8, 5.4, 1.4, 3.0, 4.6]) { const H = heights.find(h => [0, 0.25, 0.5, 0.75, 1].every(kk => { const q = at(kk, h, a0); return okP(q) && MAP.lineClear(q, tgt); })); if (H) { best = [a0, H]; break; } }
      director.oa = best ? best[0] : 0.6; director.oh = best ? best[1] : heights[heights.length - 1];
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
  rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); rig.updateMatrixWorld(true); camera.position.copy(p); camera.lookAt(look);
}

// ---------- main loop ----------
let last = performance.now(), wristT = 0;
// free trial, then the one-time 'Full Game' add-on from the Meta Horizon Store (see unlock.js)
const UNLOCK = createUnlock({ id: 'hullgrave', title: 'HULLGRAVE', accent: '#ffd23f', trialSeconds: 600, endXR: () => renderer.xr.getSession() && renderer.xr.getSession().end(), enterVR: () => enterVR(), vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null });
function update(dt) {
  if (MODE === 'play' && UNLOCK.gate(dt, (game.state === 'live' || game.state === 'buy'))) return;
  game.t += dt;
  if (SPECTATE) director.clock = (director.clock || 0) + dt;
  if (game.state === 'buy') { game.buyT -= dt; if (game.buyT <= 0) { game.state = 'live'; toggleBuy(false); } }
  else if (game.state === 'live') {
    tideUpdate(dt);
    if (game.state === 'live') {
      game.roundT -= dt;
      if (game.roundT <= 0) {   // time: the crew with more fighters standing takes it, then the one with more health left
        const n = [0, 1].map(t => ents.filter(e => e.alive && e.team === t).length), hp = [0, 1].map(t => ents.filter(e => e.alive && e.team === t).reduce((a, e) => a + e.hp, 0));
        const win = n[0] !== n[1] ? (n[0] > n[1] ? 0 : 1) : hp[0] !== hp[1] ? (hp[0] > hp[1] ? 0 : 1) : game.side.indexOf('def');
        endRound(win, n[0] !== n[1] ? 'High water — more of the crew still standing' : 'High water — the crew in better shape takes it');
      }
    }
    updateBurn(dt);
  }
  else if (game.state === 'post') {
    game.postT -= dt;
    if (game.postT <= 0) afterPost(); }
  if (me && !SPECTATE) playerUpdate(dt);
  else if (!SPECTATE && renderer.xr.isPresenting) pointerUpdate(readVR().trig);   // VR main menu: no player yet, the pointer still has to work
  if (game.state === 'live' || game.state === 'post') { for (const e of ents) if (!e.isPlayer || SPECTATE) botUpdate(e, dt); }
  else if (game.state === 'buy') { for (const e of ents) if (e.mesh) animateSoldier(e, dt); }
  for (const e of ents) animateDeath(e, dt);
  if (game.state !== 'menu') updateProjs(dt);
  updateWater(dt); updateBeams(dt); updateStuck(dt);
  updateFx(dt); SK.tick(dt);
  wrist.mesh.visible = !!me && !SPECTATE;
  muzzleLight.intensity *= Math.pow(0.0005, dt);
  viewKick *= Math.pow(0.002, dt);
  if (viewGun && !(renderer.xr.isPresenting && viewGun.parent === ctrl.right)) {
    const base = [0.19, -0.21, -0.4];
    viewGun.position.set(base[0], base[1] + viewKick * 0.01, base[2] + viewKick * 0.04);
    const vo0 = viewOwner(); viewGun.rotation.x = viewKick * 0.08 - (vo0 && vo0.swing > 0 ? Math.sin((1 - vo0.swing) * Math.PI) * 1.3 : 0);
    const vo = viewOwner(); viewGun.visible = !!vo && vo.alive && (SPECTATE ? viewGun.visible : true);
  }
  if (SPECTATE) directorUpdate(dt);
  else if (me && !me.alive && !renderer.xr.isPresenting) camera.position.y += (0.4 - camera.position.y) * Math.min(1, dt * 3);
  hurtFlash = Math.max(0, hurtFlash - dt * 1.8);
  for (const e of ents) if (e.blind > 0) e.blind = Math.max(0, e.blind - dt);
  { const vo = SPECTATE ? (director.shot && director.shot.kind === 'fp' ? director.focus : null) : me;
    flashSphere.material.opacity = vo ? (SPECTATE ? clamp(vo.blind * 0.35, 0, 0.55) : clamp(vo.blind, 0, 1)) : 0; }
  hurtSphere.material.opacity = Math.max(hurtFlash * 0.45, me && !me.alive && !SPECTATE ? 0.35 : 0);
  if (shake > 0 && !renderer.xr.isPresenting) { camera.position.x += (Math.random() - 0.5) * shake * 0.15; shake = Math.max(0, shake - dt * 1.5); }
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
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'HULLGRAVE', accent: '#ffd23f' });
(async () => {
  $('loadbar').style.width = '10%';
  try {
    const hdr = await new RGBELoader().loadAsync('assets/sky_2k.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture;   // reflections only; the stormy sky dome stays as the background
    scene.environmentRotation.y = Math.PI; scene.fog.color.set(0x7f888e);
  } catch (e) { console.warn('hdr sky unavailable', e); }
  $('loadbar').style.width = '35%';
  const lighting = await MAP.loadBaked(scene);
  if (lighting) {
    const s = new THREE.Vector3(...lighting.sun_game).normalize();
    sunLight.position.copy(s).multiplyScalar(50); sunLight.color.set(0xfff1de); sunLight.intensity = 2.6;
    scene.children.filter(o => o.isHemisphereLight).forEach(h => h.intensity = 0.45);
  } else MAP.buildMap(scene);
  $('loadbar').style.width = '60%';
  await loadAssets('assets/hullgrave.glb', p => $('loadbar').style.width = (60 + p * 40) + '%');
  SK.initProfile(GAME_ID);
  armory = createArmory({
    renderer, camera, rig, envScene: scene, makeGun: (m) => makeGun(m), crate: getAsset('gun_crate'),
    weapons: Object.entries(WEAPONS).map(([key, w]) => ({ key, name: w.name, model: w.model || key })),
    title: 'HULLGRAVE SALVAGE', audio: audioCtx, ctrl, pointerLine, canvas,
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
  const objState = () => `L${game.tide.L.toFixed(2)}s${game.tide.stage}`;
  if (CAPTURE && ARMORY_MODE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) armory.update(dt); renderer.render(armory.scene, camera); return { mode: armory.mode, tokens: SK.profile().tokens }; };
    window.__open = () => armory.open();
    window.__ready = true; window.__scene = armory.scene; window.__SK = SK;
  } else if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, round: game.round, cap: +game.cap.prog.toFixed(2), obj: objState(), alive: ents.filter(e => e.alive).length, kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, round: game.round, obj: objState(), kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__setCam = (p, l) => { director.pos.set(...p); setCam(new THREE.Vector3(...p), new THREE.Vector3(...l)); };
    window.__give = (k) => { if (me) { me.money = 16000; giveGun(me, k); } return Object.keys(WEAPONS); };
    window.__ents = () => ({ st: game.state, L: game.tide.L, e: ents.map(e => ({ s: sideOf(e), v: false, a: e.alive, x: e.x, z: e.z, t: e.target && e.target.alive ? { x: e.target.x, z: e.target.z } : null })) });
    window.__dbg = () => `${game.state} ${objState()} t=${game.roundT.toFixed(0)} ` + ents.map(e => `${sideOf(e)[0]}${e.alive ? '' : 'X'}${e.hunt ? 'H' : ''}(${e.x.toFixed(0)},${e.z.toFixed(0)})${e.target ? '!' : ''}${e.gun.key.slice(0, 3)}`).join(' ');
    window.__rounds = [];
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); window.__setCam(c.slice(0, 3), c.slice(3, 6)); }
    if (Q.get('pre')) { window.__sim(1 / 30, Math.round(+Q.get('pre') * 30)); if (MODE === 'trailer') { director.clock = 0; director.shot = null; window.__ev = []; } }   // trailer: the match runs ahead, the edit starts at its first shot
    window.__ready = true; window.__scene = scene;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
