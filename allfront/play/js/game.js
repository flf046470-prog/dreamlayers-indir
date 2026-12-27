// ALLFRONT — the whole series in one tactical shooter: every arena, every weapon and full CS-style equipment (frag, smoke,
// flash, molotov, decoy, kevlar + helmet, defuse kit) in one engine. Modes: Defuse (5v5 rounds, plant / defuse), Elimination
// (5v5 rounds, last team standing) and Team Deathmatch (respawns, first to the kill limit). Supply crates are earned only by
// playing. Original game; all names, maps and art are original.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import { createUnlock } from './unlock.js';
import { MAPS, MAP_BY_ID, mapAssetBase, normalise } from './maps.js';
import { WEAPONS, CATS } from './weapons.js';
import { initAudio, sfx, setListener, audioCtx, setOccluder, setIndoor } from './audio.js';
import { loadAssets, loadExtra, loadSoldier, loadArms, attachArms, loadHDGun, makeGun, makeSoldier, makeCharge, makeNade, getAsset } from './models.js';
import * as SK from './skins.js';
import { createArmory } from './armory.js';
import { RGBELoader } from './RGBELoader.js';
import { GLTFLoader } from './GLTFLoader.js';
import * as VOICE from './voice.js';
import * as CAREER from './career.js';
import * as I18N from './i18n.js';
import { enhanceFoliage, tickFoliage } from './foliage.js';
import * as ATT from './attachments.js';
import * as MIS from './missions.js';
ATT.init(WEAPONS);
const QUEST = /OculusBrowser|Quest/i.test(navigator.userAgent);
export { WEAPONS };
let MAP = null, MAPCFG = null;   // the loaded arena (module + normalised spawns / sites / holds) and its look

const Q = new URLSearchParams(location.search);
const DBG = Q.has('dbg') && /^(localhost|127\.)/.test(location.hostname);   // test hooks only on a local dev server
const GAME_ID = 'allfront';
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
// grenades: one of each per fighter, bought in the buy phase
const NADES = {
  he: { name: 'Frag grenade', short: 'FRAG', price: 300, fuse: 1.6, key: 'KeyG' },
  flash: { name: 'Flashbang', short: 'FLASH', price: 200, fuse: 1.3, key: 'KeyF' },
  smoke: { name: 'Smoke grenade', short: 'SMOKE', price: 300, fuse: 1.4, key: 'KeyC' },
  molotov: { name: 'Molotov', short: 'MOLLY', price: 400, fuse: 2.2, key: 'KeyZ', impact: true },
  decoy: { name: 'Decoy', short: 'DECOY', price: 50, fuse: 1.6, key: 'KeyX' },
  stun: { name: 'Concussion', short: 'STUN', price: 250, fuse: 1.5, key: 'KeyT' },
  impact: { name: 'Impact grenade', short: 'IMPACT', price: 400, fuse: 3, key: 'KeyY', impact: true },
  sensor: { name: 'Recon sensor', short: 'RECON', price: 250, fuse: 4, key: 'KeyJ', impact: true },
};
const zeroNades = () => ({ he: 0, flash: 0, smoke: 0, molotov: 0, decoy: 0, stun: 0, impact: 0, sensor: 0 });
const NADE_KEYS = Object.keys(NADES);
const FRAG_W = { name: 'Frag', pen: 0.4, reward: 300 };
const BUY = Object.keys(WEAPONS);
const PRIMARY = Object.keys(WEAPONS).filter(k => !['pistol', 'melee'].includes(WEAPONS[k].cat));
function weightedGun(list) { const wt = list.map(k => (WEAPONS[k].bot ?? 1) * (0.4 + WEAPONS[k].price / 3000)); let r = rnd() * wt.reduce((a, b) => a + b, 0), i = 0; while ((r -= wt[i]) > 0 && i < wt.length - 1) i++; return list[i]; }
// gear: kevlar vest, kevlar + helmet (the helmet stops the head multiplier from bypassing armour), defuse kit (halves the defuse)
const GEAR = {
  kevlar: { name: 'Kevlar vest', price: 650 },
  helmet: { name: 'Kevlar + helmet', price: 1000 },
  kit: { name: 'Defuse kit', price: 400 },
  hvyarmor: { name: 'Heavy armor', price: 1800 },
  nvg: { name: 'Night vision', price: 400 },
  medkit: { name: 'Medkit', price: 400 },
  drone: { name: 'Recon drone', price: 500 },
};
const ARMOR_PRICE = 650;
const TEAMS = [{ name: 'Vanguard', color: 0xb06a1e, css: '#ff9f2e' }, { name: 'Bastion', color: 0x2b5f86, css: '#4fc3ff' }];
const NAMES = ['Anvil', 'Breaker', 'Cinder', 'Dagger', 'Ember', 'Flint', 'Granite', 'Halo', 'Ironbark', 'Jolt', 'Kestrel', 'Lancer', 'Marrow', 'Nomad', 'Onyx', 'Piston', 'Quarry', 'Rook', 'Sable', 'Talon'];
// bot skill: react = seconds before the first shot, turn = aim speed (rad/s), err = spread added, head = share of headshot aims,
// fov = half-angle they notice you in, hear = how far they hear shots, nade = how often they use utility, trade = do they swing as a pair
const DIFF = {
  easy: { react: 0.7, turn: 2.8, err: 0.03, head: 0.08, fov: 1.1, hear: 16, nade: 0.4, trade: false },
  normal: { react: 0.42, turn: 4.8, err: 0.018, head: 0.2, fov: 1.25, hear: 20, nade: 0.7, trade: false },
  hard: { react: 0.24, turn: 8, err: 0.009, head: 0.38, fov: 1.45, hear: 26, nade: 1, trade: true },
  elite: { react: 0.15, turn: 11, err: 0.005, head: 0.55, fov: 1.65, hear: 32, nade: 1, trade: true },
};
const TEAM_SIZE = 5;
const ROUND_TIME = 115, BUY_TIME = 12, PLANT_TIME = 3.2, DEFUSE_TIME = 6, KIT_DEFUSE = 3, FUSE_TIME = 40, POST_TIME = 4.5;
let WIN_ROUNDS = 8, HALF = 7;                       // competitive: first to 8 (15-round halves would be too long in VR)
const TDM_LIMIT = 50, TDM_TIME = 420, RESPAWN = 3, SPAWN_BUY = 8;
let GM = Q.get('gm') || 'defuse';                    // defuse | elim | tdm
const SHOT_KIND = { lmg: 'rifle', dmr: 'sniper', nailer: 'smg', cutter: 'smg', harpoon: 'pistol', melee: 'pistol', flame: 'smg', energy: 'smg', heavy: 'rifle', launcher: 'shotgun', bow: 'pistol', rail: 'sniper' };
const gy = (e) => MAP && MAP.groundY ? MAP.groundY(e.x) : 0;       // sloped ground (beach map); flat elsewhere
const gyx = (x) => MAP && MAP.groundY ? MAP.groundY(x) : 0;
const waterL = () => MAP && MAP.TIDE ? MAP.TIDE[0][1] : -99;     // still water level where a map has a shore
const wet = (x) => MAP && MAP.depthAt ? MAP.depthAt(x, waterL()) : -1;

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, powerPreference: 'high-performance' });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb9c4cf, 90, 700);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 2200);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
{ const vk = new THREE.PointLight(0xfff1e0, 0.9, 1.6, 2); vk.position.set(0.32, 0.22, 0.05); camera.add(vk); }   // soft key on the first-person gun + hands

// procedural sky: scattering gradient, sun glow + disc, drifting two-scale fbm cloud deck with sun-side self shadow, stars at night
const SKY_PRESETS = {
  clear: { zen: [0.07, 0.2, 0.55], hor: [0.62, 0.74, 0.88], gnd: [0.32, 0.36, 0.4], sunC: [1, 0.86, 0.68], cld: [0.97, 0.97, 1], cover: 0.42, dens: 0.92, stars: 0 },
  warm: { zen: [0.1, 0.26, 0.62], hor: [0.88, 0.8, 0.7], gnd: [0.42, 0.36, 0.3], sunC: [1, 0.74, 0.48], cld: [1, 0.95, 0.9], cover: 0.4, dens: 0.88, stars: 0 },
  overcast: { zen: [0.36, 0.4, 0.45], hor: [0.62, 0.64, 0.67], gnd: [0.3, 0.32, 0.33], sunC: [0.75, 0.72, 0.68], cld: [0.58, 0.6, 0.63], cover: 0.86, dens: 1, stars: 0 },
  hazy: { zen: [0.22, 0.32, 0.46], hor: [0.6, 0.63, 0.66], gnd: [0.3, 0.31, 0.32], sunC: [0.95, 0.82, 0.66], cld: [0.78, 0.8, 0.83], cover: 0.62, dens: 0.95, stars: 0 },
  snow: { zen: [0.3, 0.46, 0.7], hor: [0.84, 0.88, 0.94], gnd: [0.6, 0.64, 0.7], sunC: [1, 0.92, 0.82], cld: [0.92, 0.94, 0.97], cover: 0.58, dens: 0.95, stars: 0 },
  night: { zen: [0.004, 0.007, 0.018], hor: [0.035, 0.045, 0.075], gnd: [0.01, 0.012, 0.02], sunC: [0.25, 0.3, 0.42], cld: [0.035, 0.04, 0.055], cover: 0.4, dens: 0.8, stars: 1 },
};
const SUN_DIR = new THREE.Vector3(-0.55, 0.32, -0.77).normalize();
const skyU = { sun: { value: SUN_DIR.clone() }, t: { value: 0 } };
for (const k of ['zen', 'hor', 'gnd', 'sunC', 'cld']) skyU[k] = { value: new THREE.Color().setRGB(...SKY_PRESETS.clear[k]) };
for (const k of ['cover', 'dens', 'stars']) skyU[k] = { value: SKY_PRESETS.clear[k] };
const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 v; uniform vec3 sun, zen, hor, gnd, sunC, cld; uniform float t, cover, dens, stars;
    float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      return mix(mix(hs(i), hs(i+vec2(1.,0.)), f.x), mix(hs(i+vec2(0.,1.)), hs(i+vec2(1.,1.)), f.x), f.y); }
    float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*vn(p); p = p*2.03 + vec2(1.7, 9.2); a *= .5; } return s; }
    void main(){
      vec3 d = normalize(v); float y = d.y, mu = max(dot(d, sun), 0.);
      vec3 col = mix(hor, zen, pow(clamp(y, 0., 1.), 0.42));
      col += sunC * (pow(mu, 5.) * 0.22 + pow(mu, 48.) * 0.55);
      col = mix(col, hor * 1.04, exp(-max(y, 0.) * 14.) * 0.55);
      if (y > 0.) {
        vec2 uv = d.xz / (y + 0.22) * 1.6 + vec2(t * 0.004, t * 0.0015);
        float c = fbm(uv) * 0.7 + fbm(uv * 3.1 + 4.0) * 0.3;
        float hz = smoothstep(0.0, 0.32, y); c = mix(0.5 + (cover - 0.5) * 0.6, c, hz);
        float cov = smoothstep(1. - cover, 1. - cover + 0.32, c);
        float c2 = fbm(uv + sun.xz * 0.09) * 0.7 + fbm((uv + sun.xz * 0.09) * 3.1 + 4.0) * 0.3;
        float shade = clamp(1.15 - (c2 - c) * 3.5 * (1. - cover * 0.7) - cov * 0.35, 0.38, 1.2);
        vec3 cc = cld * shade + sunC * pow(mu, 6.) * 0.55 * (1. - cov * 0.6);
        cov *= smoothstep(0.0, 0.2, y) * dens;
        col = mix(col, cc, cov);
        if (stars > 0.) { vec2 sp = d.xz / (y + 0.3) * 220.; float st = step(0.9965, hs(floor(sp))); col += vec3(0.8, 0.85, 1.) * st * (1. - cov) * smoothstep(0.05, 0.3, y) * (0.5 + 0.5 * sin(t * 2. + hs(floor(sp) + 3.) * 40.)); }
      }
      col += sunC * smoothstep(0.99955, 0.9998, dot(d, sun)) * (stars > 0. ? 1.2 : 7.);
      if (y < 0.) col = mix(hor, gnd, clamp(-y * 6., 0., 1.));
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
function applySky(cfg, fogCol) {
  const P = SKY_PRESETS[cfg.sky] || SKY_PRESETS.clear, fc = new THREE.Color(fogCol);
  for (const k of ['zen', 'hor', 'gnd', 'sunC', 'cld']) skyU[k].value.setRGB(...P[k]);
  skyU.hor.value.lerp(fc, 0.35);
  for (const k of ['cover', 'dens', 'stars']) skyU[k].value = P[k];
}
scene.add(sky);
const hemi = new THREE.HemisphereLight(0xbcd2f0, 0x8a6a4a, 1.25); scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xffd2a0, 2.4); sunLight.position.copy(SUN_DIR).multiplyScalar(50); scene.add(sunLight);
{ // cheap environment map so metal/PBR materials read well
  const pm = new THREE.PMREMGenerator(renderer); const envScene = new THREE.Scene();
  envScene.add(sky.clone()); envScene.add(new THREE.HemisphereLight(0xbcd2f0, 0x8a6a4a, 2));
  scene.environment = pm.fromScene(envScene, 0.04).texture;
}
const pmrem = new THREE.PMREMGenerator(renderer), baseEnv = scene.environment;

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
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, toneMapped: false });
function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a.clone().lerp(b, 0.08), b]);
  const l = new THREE.Line(g, tracerMat.clone()); scene.add(l); fx.push({ o: l, life: 0.07, max: 0.07, line: true });
  if (rnd() < 0.5) puff(TEX_FLASH, a.clone().lerp(b, rr(0.3, 0.7)), 0.05, 0.05, 0.1, true);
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
const TEX_GLOW = spriteTex([[0, 'rgba(255,110,80,1)'], [0.25, 'rgba(255,60,30,.55)'], [1, 'rgba(255,40,20,0)']]);
const TEX_FIRE = spriteTex([[0, 'rgba(255,240,180,1)'], [0.3, 'rgba(255,140,40,.85)'], [1, 'rgba(200,40,0,0)']]);
const TEX_DARK = spriteTex([[0, 'rgba(46,44,42,.9)'], [0.6, 'rgba(58,56,54,.55)'], [1, 'rgba(58,56,54,0)']]);


// ---------- ALLFRONT visual layer: brass, scorch, sparks, ricochets, shockwaves, blood mist, star muzzle flashes ----------
const TEX_STAR = (() => {   // four-point muzzle star
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,252,235,1)'); gr.addColorStop(0.18, 'rgba(255,200,110,.95)'); gr.addColorStop(1, 'rgba(255,110,20,0)');
  g.fillStyle = gr; for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-9, 0); g.lineTo(0, -64); g.lineTo(9, 0); g.fill(); }
  g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const TEX_HOLE = spriteTex([[0, 'rgba(8,8,8,.95)'], [0.35, 'rgba(20,18,16,.7)'], [0.6, 'rgba(60,54,48,.25)'], [1, 'rgba(60,54,48,0)']]);
const TEX_MIST = spriteTex([[0, 'rgba(120,8,8,.75)'], [0.5, 'rgba(90,4,4,.35)'], [1, 'rgba(70,0,0,0)']]);
const fx2 = { brass: [], holes: [], rings: [] };
const brassGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.02, 6).rotateZ(Math.PI / 2), brassMat = new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 1, roughness: 0.3 });
const shellGeo2 = new THREE.CylinderGeometry(0.009, 0.009, 0.05, 8).rotateZ(Math.PI / 2), shellMat2 = new THREE.MeshStandardMaterial({ color: 0xb02a1c, metalness: 0.2, roughness: 0.5 });
function casing(e, muz, w) {
  if (w.beam || w.flame || w.melee || w.proj || w.rail) return;
  if (fx2.brass.length > 40) { const o = fx2.brass.shift(); scene.remove(o.m); }
  const m = new THREE.Mesh(w.pellets ? shellGeo2 : brassGeo, w.pellets ? shellMat2 : brassMat);
  const right = new THREE.Vector3(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
  m.position.copy(muz).addScaledVector(dirFrom(e.yaw, e.pitch), -0.25).addScaledVector(right, 0.04);
  scene.add(m); fx2.brass.push({ m, v: right.multiplyScalar(rr(1.6, 2.6)).add(new THREE.Vector3(0, rr(1.6, 2.4), 0)).addScaledVector(dirFrom(e.yaw, 0), rr(-0.5, 0.3)), s: new THREE.Vector3(rr(-20, 20), rr(-20, 20), rr(-20, 20)), hull: !!w.pellets, life: 2.2, bounced: 0 });
}
const holeGeo = new THREE.PlaneGeometry(1, 1);
function impactFx(p, n, surf) {
  if (n) {   // oriented hole on the surface it struck, with debris thrown back along the normal
    const sf = surf || 'concrete', out = n.clone().multiplyScalar(sf === 'dirt' ? 1.2 : 2.2).add(new THREE.Vector3(0, 0.9, 0));
    if (sf === 'metal') { sparks(p, 3); puff(TEX_FLASH, p, 0.06, 0.06, 0.4, true); }
    else if (sf === 'wood') { puff(TEX_DUST, p, 0.18, 0.35, 1.8, false, out); for (let i = 0; i < 3; i++) puff(TEX_DARK, p, rr(0.025, 0.05), rr(0.3, 0.5), 0.2, false, out.clone().add(new THREE.Vector3(rr(-1, 1), rr(0, 1.5), rr(-1, 1)))); }
    else if (sf === 'glass') { for (let i = 0; i < 4; i++) puff(TEX_SPARK, p, rr(0.02, 0.04), rr(0.25, 0.4), 0.2, true, out.clone().add(new THREE.Vector3(rr(-1.5, 1.5), rr(-0.5, 1), rr(-1.5, 1.5)))); }
    else if (sf === 'dirt') { puff(TEX_DUST, p, 0.32, 0.6, 2.4, false, out.clone().setY(2.2)); }
    else { puff(TEX_DUST, p, 0.26, 0.5, 2.4, false, out); for (let i = 0; i < 2; i++) puff(TEX_DUST, p, rr(0.04, 0.07), rr(0.3, 0.5), 0.3, false, out.clone().add(new THREE.Vector3(rr(-1, 1), rr(-0.5, 1.5), rr(-1, 1)))); }
    if (p.distanceTo(camWorld()) < 40) sfx.impact(sf, { x: p.x, z: p.z });
    if (sf === 'dirt' && n.y > 0.9) return;   // soft ground swallows the hole
    if (fx2.holes.length > 70) { const o = fx2.holes.shift(); scene.remove(o.s); o.s.material.dispose(); }
    const m = new THREE.Mesh(holeGeo, new THREE.MeshBasicMaterial({ map: TEX_HOLE, transparent: true, depthWrite: false, opacity: sf === 'metal' ? 0.75 : 0.92, color: sf === 'metal' ? 0x9a9a9a : sf === 'wood' ? 0x5a3e28 : 0xffffff, polygonOffset: true, polygonOffsetFactor: -2 }));
    const sz = sf === 'glass' ? 0.11 : sf === 'metal' ? 0.045 : 0.07; m.scale.set(sz, sz, 1);
    m.position.copy(p).addScaledVector(n, n.y > 0.9 ? 0.018 : 0.006); m.lookAt(p.clone().add(n)); m.rotateZ(rnd() * 6.28); m.renderOrder = 1; scene.add(m);
    fx2.holes.push({ s: m, life: 40 }); return;
  }
  puff(TEX_DUST, p, 0.25, 0.4, 2.2);
  if (rnd() < 0.55) for (let i = 0; i < 3; i++) puff(TEX_FLASH, p, rr(0.03, 0.06), rr(0.12, 0.25), 0.2, true, new THREE.Vector3(rr(-3, 3), rr(0.5, 4), rr(-3, 3)));
  if (fx2.holes.length > 60) { const o = fx2.holes.shift(); scene.remove(o.s); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_HOLE, transparent: true, depthWrite: false, opacity: 0.9 })); s.position.copy(p); s.scale.setScalar(0.07); s.renderOrder = 1; scene.add(s); fx2.holes.push({ s, life: 14 });
}
function deathFx(v, part) {
  const p = new THREE.Vector3(v.x, (part === 'head' ? 1.6 : 1.1) + gy(v), v.z);
  puff(TEX_MIST, p, part === 'head' ? 0.7 : 0.5, 0.6, 2.4); puff(TEX_BLOOD, p, 0.35, 0.35, 1.4);
  if (part === 'head') for (let i = 0; i < 4; i++) puff(TEX_MIST, p, rr(0.15, 0.3), rr(0.4, 0.7), 1.5, false, new THREE.Vector3(rr(-1.5, 1.5), rr(0.4, 2), rr(-1.5, 1.5)));
}
const ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
function shockwave(p, r) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.position.copy(p).setY(gyx(p.x) + 0.15); scene.add(m); fx2.rings.push({ m, r, life: 0.6, max: 0.6 });
}
function updateFxPlus(dt) {
  for (let i = fx2.brass.length - 1; i >= 0; i--) {
    const b = fx2.brass[i]; b.life -= dt; b.v.y -= 9.8 * dt; b.m.position.addScaledVector(b.v, dt);
    b.m.rotation.x += b.s.x * dt; b.m.rotation.y += b.s.y * dt; b.m.rotation.z += b.s.z * dt;
    const fl = gyx(b.m.position.x) + 0.01;
    if (b.m.position.y < fl) { b.m.position.y = fl; if (b.bounced++ < 2) { b.v.y *= -0.35; b.v.x *= 0.5; b.v.z *= 0.5; b.s.multiplyScalar(0.5); if (b.bounced === 1 && b.m.position.distanceTo(camWorld()) < 6) sfx.brass({ x: b.m.position.x, z: b.m.position.z }, !!b.hull); } else { b.v.set(0, 0, 0); b.s.set(0, 0, 0); } }
    if (b.life <= 0) { scene.remove(b.m); fx2.brass.splice(i, 1); }
  }
  for (let i = fx2.holes.length - 1; i >= 0; i--) { const h = fx2.holes[i]; h.life -= dt; if (h.life < 2) h.s.material.opacity = 0.9 * h.life / 2; if (h.life <= 0) { scene.remove(h.s); h.s.material.dispose(); fx2.holes.splice(i, 1); } }
  for (let i = fx2.rings.length - 1; i >= 0; i--) { const r = fx2.rings[i]; r.life -= dt; const k = 1 - r.life / r.max; r.m.scale.setScalar(0.5 + r.r * k); r.m.material.opacity = 0.8 * (1 - k) ** 1.5; if (r.life <= 0) { scene.remove(r.m); r.m.material.dispose(); fx2.rings.splice(i, 1); } }
}

// ---------- entities ----------
let ents = [], me = null, diff = DIFF.hard;
const game = { state: 'menu', t: 0, roundT: 0, round: 0, score: [0, 0], side: ['atk', 'def'], lossStreak: [0, 0], site: 'A', winner: -1, intel: [null, null],
  charge: { state: 'none', carrier: null, x: 0, z: 0, fuse: 0, beepT: 0, site: null }, feed: [], msg: null, kills: [0, 0] };

function newEnt(team, isPlayer, name) {
  const e = { team, isPlayer, name, hp: 100, armor: 0, helmet: false, kit: false, money: 800, alive: true, x: 0, z: 0, yaw: 0, pitch: 0, kills: 0, deaths: 0,
    gun: null, side2: null, nades: zeroNades(), nadeSel: 'he', blind: 0, thrown: {}, cd: 0, reload: 0, recoil: 0, burstN: 0, plantT: 0, defuseT: 0, stepT: 0, vx: 0, vz: 0,
    path: null, pi: 0, repath: 0, goal: null, target: null, seeT: 0, lastSeen: null, strafe: 1, strafeT: 0, burst: 0, burstPause: 0, hold: null, think: 0, walkPh: 0,
    spin: 0, spinAng: 0, heat: 0, lock: false, planting: false, defusing: false, look: null, burn: 0, burnT: 0, burnBy: null, pin: 0, swing: 0, respawnT: 0, spawnT: 0 };
  if (!isPlayer || SPECTATE) {
    e.mesh = makeSoldier(TEAMS[team].color); scene.add(e.mesh);
    e.parts = {}; e.mesh.traverse(o => { if (o.name) e.parts[o.name] = o; });
  }
  giveGun(e, 'knife'); giveGun(e, 'pistol');
  return e;
}
// loadout slots: primary + sidearm + melee, like a real kit (switch with 1/2/3, wheel or VR thumb-click)
const slotOf = (k) => WEAPONS[k].cat === 'pistol' ? 'side' : WEAPONS[k].cat === 'melee' ? 'melee' : 'prim';
const SLOT_ORDER = ['prim', 'side', 'melee'];
function giveGun(e, key) {
  const w = WEAPONS[key]; if (!e.slots) e.slots = {};
  e.slots[slotOf(key)] = { key, mag: w.mag, reserve: w.reserve, att: e.isPlayer && !SPECTATE ? ATT.get(key) : botAtt(key) };
  equip(e, slotOf(key));
}
function switchSlot(e, dir) {
  const have = SLOT_ORDER.filter(s => e.slots && e.slots[s]); if (have.length < 2) return;
  const s = typeof dir === 'string' ? dir : have[(have.indexOf(e.slot) + dir + have.length) % have.length];
  if (!e.slots[s] || s === e.slot) return;
  equip(e, s); e.reload = 0; e.cd = Math.max(e.cd, 0.35); if (e === me) sfx.click();
}
function equip(e, slot) {
  const st = e.slots[slot]; if (!st) return; const key = st.key, w = WEAPONS[key];
  e.slot = slot; e.gun = st; e.spin = 0; e.heat = 0; e.lock = false; e.burstN = 0;
  e.look = e.isPlayer && !SPECTATE ? SK.equipped(key) : SK.randomLook(lookRnd, SPECTATE ? 0.85 : 0.4);
  if (e.mesh) {
    if (e.gunMesh) e.gunMesh.parent.remove(e.gunMesh);
    e.gunMesh = makeGun(w.model || key); if (e.look) SK.applySkin(e.gunMesh, e.look.finish, e.look.wear); (e.parts.gunMount || e.mesh).add(e.gunMesh);
    e.laserEm = ATT.apply(e.gunMesh, w, st.att).laser;
  }
  if (e === viewOwner()) setViewGun(key);
  if (e === me && vrMag.out) vrMagReset();
}
const sideOf = (e) => game.side[e.team];
const enemiesOf = (e) => ents.filter(o => o.team !== e.team && o.alive);
const eyeY = (e) => (e.isPlayer && !SPECTATE && renderer.xr.isPresenting) ? camWorld().y : 1.64 + gy(e);
const camWorld = (() => { const v = new THREE.Vector3(); return () => camera.getWorldPosition(v); })();

// ---------- view weapon (player or directed camera) ----------
let viewGun = null, viewGunKey = null, viewGunOwner = null, viewKick = 0;
const ctrl = { left: null, right: null, leftGrip: null, rightGrip: null };
function viewOwner() { return SPECTATE ? director.focus : me; }
function setViewGun(key, hdTpl = null) {
  if (viewGun) viewGun.parent && viewGun.parent.remove(viewGun);
  const model = WEAPONS[key].model || key;
  viewGun = makeGun(model, hdTpl); viewGunKey = key; if (!hdTpl) drawT = 1;
  const vo = viewOwner(); viewGunOwner = vo;
  if (!hdTpl) loadHDGun(model).then(t => { if (t && viewGunKey === key && viewGunOwner === vo) setViewGun(key, t); });
  if (vo && vo.look) SK.applySkin(viewGun, vo.look.finish, vo.look.wear);
  viewAtt = ATT.apply(viewGun, WEAPONS[key], vo && vo.gun && vo.gun.key === key ? vo.gun.att : null); fitScopeLens(viewAtt.scopeLens);
  if (renderer.xr.isPresenting && ctrl.right) { viewGun.position.set(0, -0.025, 0.06); ctrl.right.add(viewGun); }
  else {
    viewGun.position.set(0.19, -0.21, -0.4); camera.add(viewGun); attachArms(viewGun, WEAPONS[key].cls);
    viewGun.traverse(o => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.envMapIntensity = 1.05; } });   // first-person: crisper metal reflections
  }
}
if (DBG) window.__kit = { me: () => me, brawl: () => { let n = 0; for (const e of ents) { if (e === me || !e.alive) continue; const a = rnd() * 6.28, r = 6 + rnd() * 6, c = MAP.collide(me.x + Math.cos(a) * r, me.z + Math.sin(a) * r, 0.3); e.x = c.x; e.z = c.z; n++; } return n; }, st: () => ents.map(e => [e.team, e.alive ? Math.round(e.hp) : 'x', +(e.supp || 0).toFixed(2), +(e.flinch || 0).toFixed(2)]).concat([['me', supp.toFixed(2)]]), faceWall: (surf = 'concrete') => { for (const b of MAP.AABBS) { if (surfOf(b.kind) !== surf || b.maxY < 1.8 || b.maxX - b.minX < 1.5) continue; const x = (b.minX + b.maxX) / 2, z = b.maxZ + 2.6; if (MAP.collide(x, z, 0.3).x !== x) continue; me.x = x; me.z = z; me.yaw = 0; me.pitch = 0; placePlayer(); return [b.kind, x, z]; } return null; }, shoot: (n = 1) => { const o = new THREE.Vector3(me.x, eyeY(me), me.z), d = dirFrom(me.yaw, me.pitch), rb = rayBox(o, d, 80); for (let i = 0; i < n; i++) { me.cd = 0; me.recoil = 0; fire(me, o, d); } const lh = fx2.holes[fx2.holes.length - 1]; return { last: lh && [lh.s.type, +lh.s.position.x.toFixed(2), +lh.s.position.y.toFixed(3), +lh.s.position.z.toFixed(2), lh.s.scale.x, !!lh.s.parent], eye: [+o.x.toFixed(2), +o.y.toFixed(2), +o.z.toFixed(2)], holes: fx2.holes.length, box: rb && [rb.kind, rb.surf, +rb.t.toFixed(2), +(rb.exit - rb.t).toFixed(2)], map: +MAP.rayMap(o.x, o.y, o.z, d.x, d.y, d.z, 80).toFixed(2), supp: +supp.toFixed(2) }; }, whiz: () => { const b = ents.find(e => e.team !== me.team && e.alive); if (!b) return 0; const o = new THREE.Vector3(me.x + 12, 1.6, me.z + 0.6), d = new THREE.Vector3(-1, 0, 0); nearMiss(b, o, d, 30); return +supp.toFixed(2); }, ks: () => { me.ks = ["ks_recon", "ks_mortar", "ks_sentry"]; useKs(); useKs(); useKs(); return [ksFx.shells.length, ksFx.sentries.length, barrels.length, ents.filter(e => e.revealT > 0).length]; }, fx: () => [ksFx.shells.length, ksFx.sentries.length, barrels.filter(b => !b.dead).length, loot.length, ents.filter(e => !e.alive).length, me.kills], boom: () => { for (const b of barrels) { b.fuse = 0.01; b.by = me; } return barrels.length; }, ex: () => ({ ph: ex.phase, got: ex.got, cases: ex.cases.map(c => [+c.x.toFixed(1), +c.z.toFixed(1), c.got]), ext: ex.ext && [+ex.ext.x.toFixed(1), +ex.ext.z.toFixed(1)], hold: +ex.holdT.toFixed(1), n: ents.length, raid: ents.filter(e => e.team === 1 && e.alive).length, squad: ents.filter(e => e.team === 0).length }), exHold: () => { ex.holdT = 0.3; return 1; }, exTp: (i) => { const p = i < 0 ? ex.ext : ex.cases[i]; me.x = p.x + 0.4; me.z = p.z; placePlayer(); return 1; }, pings: () => pings.map(p => [p.who.name, p.enemy, +p.x.toFixed(1), +p.z.toFixed(1)]), ping: () => { playerPing(); return pings.length; }, vrsim: (steps) => {   // fake controllers placed in the body frame: [{l:[rt,up,fw], r:[...], inp:{a,lgrip,grip}}]
    for (const h of ['left', 'right']) if (!ctrl[h]) { ctrl[h] = new THREE.Group(); scene.add(ctrl[h]); }
    const out = [], place = (o, v) => { const c = camWorld(), f = dirFrom(me.yaw, 0); o.position.set(c.x + f.x * v[2] - f.z * v[0], c.y + v[1], c.z + f.z * v[2] + f.x * v[0]); o.updateMatrixWorld(true); };
    for (const st of steps) { if (st.l === "well") { ctrl.left.position.copy(magwell(WEAPONS[me.gun.key])); ctrl.left.updateMatrixWorld(true); } else place(ctrl.left, st.l); place(ctrl.right, st.r); vrBody(Object.assign({ a: false, lgrip: false, grip: false }, st.inp), WEAPONS[me.gun.key]); out.push([me.slot, me.gun.mag, me.gun.reserve, vrMag.out ? 1 : 0, vrMag.held ? 1 : 0, vrMag.zone]); }
    return out; }, botDrones: () => { for (const e of ents) if (!e.isPlayer) e.drone = 1; return true; }, botDroneN: () => ents.map(e => (e.drone || 0) + (e.droneOut ? 10 : 0) + (e.target ? 100 : 0)), drone: () => { me.drone = 1; deployDrone(me); return drones.length; }, drones: () => drones.map(d => ({ x: +d.x.toFixed(1), z: +d.z.toFixed(1), hp: d.hp, bat: +d.bat.toFixed(1), tags: d.tags, team: d.team, own: d.owner === me })), buy: (k) => { me.money = 16000; buy(k); return owns(k); }, ads: (v) => { adsHeld = v; }, nv: (v) => setNV(v), slot: (s) => switchSlot(me, s), nade: (k) => { me.nades[k] = 1; const o = camWorld().clone(), d = dirFrom(me.yaw, me.pitch + 0.15); return throwNade(me, k, o, d.multiplyScalar(12)); }, ents: () => ents.map(e => ({ n: e.name, t: e.team, a: e.alive, g: e.gun.key, att: e.gun.att, heavy: e.heavy, rev: e.revealT, stun: e.stun })), light: () => gunSpot.intensity, g: () => ({ dom: dom.pts.map(p => p.letter + p.owner + ":" + p.cap.toFixed(2) + "@" + p.x.toFixed(0) + "," + p.z.toFixed(0)).join(" ") + " S" + dom.score, gm: GM, st: game.state, wave: game.wave, hold: game.hold, q: game.waveQ, gg: me && me.gg, k: me && me.kills, n: ents.length, alive1: ents.filter(e => e.team === 1 && e.alive).length, buy: canBuy(), L: scoreL(), R: scoreR(), mis: MIS.list().daily.map(m => m.id + ':' + m.p) }), god: () => { window.__god = true; }, close: () => toggleBuy(false), mis: (ev, info, n = 1) => { for (let i = 0; i < n; i++) MIS.event(ev, info); return [MIS.mastery(info.weapon || "pistol"), SK.profile().items.filter(i => i.m).map(i => i.w + ":" + i.f), SK.equipped(info.weapon || "pistol") && SK.equipped(info.weapon || "pistol").finish.id, MIS.streak()]; }, step: (n) => { game.holdT = n; }, bots: () => ents.map(e => [e.team, e.alive, e.gun && e.gun.key, e.gg | 0, e.kills, e.state]).join(" ") };
if (DBG) window.__vgHide = () => viewGun.children.forEach(c => { if (/^gun_/.test(c.name)) c.visible = false; });
if (DBG) window.__vg = (k) => { setViewGun(k); const r = viewGun.getObjectByName('fpR'), b = new THREE.Box3().setFromObject(viewGun); return { r: r && r.position.toArray(), name: viewGun.name, kids: viewGun.children.map(c => c.name), min: b.min.toArray(), max: b.max.toArray() }; };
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
  if (e.cd > 0 || e.reload > 0 || !e.alive || e.planting || e.defusing || e.plantT > 0 || e.defuseT > 0) return false;
  if (w.spinup && e.spin < 1) return false;                 // rotary barrels still spinning up
  if (w.beam && e.lock) return false;                       // emitter overheated: locked until it cools
  if (w.melee) return swingAxe(e, origin, dir, w);
  if (e.gun.mag <= 0) { if (e === viewOwner() && e.isPlayer) sfx.empty(); startReload(e); e.cd = 0.25; return false; }
  e.gun.mag--; e.cd = w.rate;
  if (w.beam) { e.heat += w.rate / w.heat; if (e.heat >= 1) { e.heat = 1; e.lock = true; if (e === viewOwner()) sfx.overheat(); } }
  if (w.burst) { e.burstN++; if (e.burstN >= w.burst || e.gun.mag <= 0) { e.burstN = 0; e.cd = w.burstCd; } }
  const moving = Math.hypot(e.vx, e.vz) > 1, A = ATT.stats(e.gun.att), quiet = w.quiet || A.quiet;
  const human = e.isPlayer && !SPECTATE, aimK = human && adsT > 0.5 ? A.ads : A.hip;
  const spread = (w.spread * A.spread + e.recoil + (moving ? (w.auto ? 0.02 : 0.012) : 0)) * aimK + (human ? 0 : diff.err * (e.target ? 1 : 1.5)) + (e.stun > 0 ? 0.035 : 0);
  const aim = dir.clone();
  aim.x += (rnd() - 0.5) * 2 * spread; aim.y += (rnd() - 0.5) * 2 * spread; aim.z += (rnd() - 0.5) * 2 * spread; aim.normalize();
  e.recoil = Math.min(e.recoil + w.recoil * A.recoil, 0.06);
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
    const hd = drones.length ? hitDrone(e, origin, d, h.t) : null;
    if (hd) { const pe = origin.clone().addScaledVector(d, hd.t); if (!quiet && pi < 4) tracer(muz, pe); hd.d.hp -= w.dmg * A.dmg; sparks(pe, 3); if (hd.d.hp <= 0) killDrone(hd.d, true); continue; }
    const hb = barrels.length ? hitBarrel(origin, d, h.t) : null;
    if (hb) { const pe = origin.clone().addScaledVector(d, hb.t); if (!quiet && pi < 4) tracer(muz, pe); hb.b.hp -= w.dmg * A.dmg; hb.b.by = e; sparks(pe, 2); if (hb.b.hp <= 0) hb.b.fuse = hb.b.fuse ?? 0.05; continue; }
    const end = origin.clone().addScaledVector(d, h.t);
    if (w.beam) { beamFx(e, muz, end, w.arc); if (w.arc && (h.ent || dm < range) && rnd() < 0.6) sparks(end, h.ent ? 2 : 3); }
    else if ((pi < 4 || !w.pellets) && !quiet) tracer(muz, end);
    if (h.ent) {
      const mult = h.part === 'head' ? (w.pellets ? 2 : w.head || 4) : h.part === 'legs' ? 0.75 : 1;
      const dmg = w.dmg * A.dmg * mult * Math.pow(w.falloff, h.t / 10);
      const acc = hits.get(h.ent) || { dmg: 0, head: false }; acc.dmg += dmg; acc.head ||= h.part === 'head'; acc.part = acc.head ? 'head' : h.part; hits.set(h.ent, acc);
      puff(TEX_BLOOD, end, 0.3, 0.25, 1); puff(TEX_MIST, end, 0.22, 0.35, 2, false, d.clone().multiplyScalar(1.2)); anyHit = acc;
    } else if (dm < range && pi < 4) {
      if (w.beam) puff(w.arc ? TEX_SPARK : TEX_LASER, end, 0.16, 0.08, 2, true);
      else {
        const hs = hitSurface(origin, d, dm); impact(end, hs);
        // penetration: thin cover (wood, drywall, glass, a thin wall) lets a high-power round through, weakened
        const thick = hs.floor ? 9 : hs.exit - hs.t, maxPen = (w.pen || 0.5) * 0.42 * (PEN_K[hs.surf] || 1);
        if (!w.pellets && !w.flame && thick <= maxPen) {
          const o2 = origin.clone().addScaledVector(d, hs.exit + 0.02), left = range - hs.exit, dm2 = MAP.rayMap(o2.x, o2.y, o2.z, d.x, d.y, d.z, left), h2 = hitEnts(e, o2, d, dm2), k = 0.65 * (1 - 0.6 * thick / maxPen);
          impactFx(o2.clone().addScaledVector(d, -0.02), hs.nOut, hs.surf);
          if (h2.ent) { const mult = h2.part === 'head' ? (w.head || 4) : h2.part === 'legs' ? 0.75 : 1, acc = hits.get(h2.ent) || { dmg: 0, head: false }; acc.dmg += w.dmg * A.dmg * mult * k; acc.head ||= h2.part === 'head'; acc.part = acc.head ? 'head' : h2.part; hits.set(h2.ent, acc); anyHit = acc; puff(TEX_MIST, o2.clone().addScaledVector(d, h2.t), 0.2, 0.3, 2); }
          else if (dm2 < left) impact(o2.clone().addScaledVector(d, dm2), hitSurface(o2, d, dm2));
        }
      }
    }
    // near miss: the crack of a round going past your head (and the bots'): suppression
    if (pi < 2 && !w.beam && !w.melee) nearMiss(e, origin, d, h.ent ? h.t : Math.min(dm, range));
  }
  if (!w.beam) { puff(TEX_FLASH, muz, quiet ? 0.09 : w.pellets ? 0.34 : w.dmg > 60 ? 0.32 : 0.22, 0.05, 0.5, true); if (!quiet) { puff(TEX_STAR, muz, w.pellets ? 0.42 : w.dmg > 60 ? 0.38 : 0.26, 0.04, 0.3, true); fx[fx.length - 1].o.material.rotation = rnd() * 6; } puff(TEX_DUST, muz, 0.12, 0.5, 3, false, aim.clone().multiplyScalar(0.6).add(new THREE.Vector3(0, 0.3, 0))); }
  casing(e, muz, w);
  if (!w.beam && !w.melee) { e.shotHeat = Math.min(30, (e.shotHeat || 0) + (w.pellets ? 3 : 1)); e.lastShotT = game.t; }
  muzzleLight.position.copy(muz); muzzleLight.intensity = quiet ? 1 : w.beam ? (w.arc ? 5 : 2.5) : 6; muzzleLight.color.set(w.arc ? 0xb8a0ff : w.beam ? 0x40d8ff : 0xffb060);
  sfx.shot(quiet && !w.quiet ? (w.cls === 'pistol' ? 'sdpistol' : 'suppressed') : w.model || e.gun.key, fromView ? null : { x: e.x, z: e.z });
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'shot', kind: SHOT_KIND[w.cls] || w.cls, d: +camWorld().distanceTo(origin).toFixed(1) });
  if (fromView) viewKick = Math.min(viewKick + (w.beam ? 0.05 : w.spinup ? 0.18 : 0.5 + w.recoil * 10) * A.recoil * (adsT > 0.5 ? 0.5 : 1), 1.5);
  // alert enemies who hear the shot (suppressed fire carries only a few metres)
  const heard = quiet ? 7 : diff.hear;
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
function impact(p, hit) {
  const L = waterL();
  if (p.y <= L + 0.08 && wet(p.x) > 0.02) { puff(TEX_SPLASH, p.clone().setY(L + 0.15), 0.35, 0.5, 2.2, false, new THREE.Vector3(0, 1.4, 0)); sfx.impact('dirt', { x: p.x, z: p.z }); return; }
  impactFx(p, hit ? hit.n : null, hit ? hit.surf : null);
}
// ---------- near misses / suppression ----------
let supp = 0, lowHpT = 0, wasIndoor = false; const swayS = { x: 0, y: 0, run: 0, yaw: null, pitch: null };   // the player's suppression 0..1: dark edges, a little shake, rattled aim
function nearMiss(e, o, d, L) {
  for (const v of ents) {
    if (!v.alive || v.team === e.team) continue;
    const isMe = v === me && !SPECTATE, hp = isMe ? camWorld() : new THREE.Vector3(v.x, eyeY(v) - 0.1, v.z);
    const t = clamp((hp.x - o.x) * d.x + (hp.y - o.y) * d.y + (hp.z - o.z) * d.z, 0, L); if (t < 4) continue;
    const c = o.clone().addScaledVector(d, t), dist = c.distanceTo(hp); if (dist > 1.6 || dist < 0.25) continue;
    const k = 1 - dist / 1.6;
    if (isMe) { sfx.whiz({ x: c.x, z: c.z }, 0.5 + k * 0.6); supp = Math.min(1, supp + 0.22 + k * 0.25); }
    else v.supp = Math.min(1, (v.supp || 0) + 0.25 + k * 0.3);
  }
}
// ---------- surfaces: what a box is made of decides the hole, the debris, the sound and how far a round goes through ----------
const SURF_METAL = /rail|derrick|machine|pipe|tank|rack|module|container|cabin|coil|conveyor|elevator|furnace|gate|guardrail|ingot|ladle|mast|radar|silo|snowcat|train|truck|vend|drums|barrels|boat|cart|service|core/;
const SURF_WOOD = /crate|pallet|logs|lumber|woodpile|sawline|palisade|bench|table|desks|shelf|cabinet|booth|stall|mill/;
const FLOOR_SURF = { saltwell: 'metal', forgepoint: 'metal', hullgrave: 'dirt', northgate: 'snow', sandglass: 'dirt', holdline: 'dirt', timberfall: 'dirt' };
function surfOf(kind) { const k = String(kind || ''); return k === 'glass' ? 'glass' : k === 'drywall' ? 'drywall' : SURF_METAL.test(k) ? 'metal' : SURF_WOOD.test(k) ? 'wood' : /berm|planter|olive|palm/.test(k) ? 'dirt' : 'concrete'; }
const floorSurf = () => (MAPCFG && FLOOR_SURF[MAPCFG.id]) || 'concrete';
// nearest box along a ray, with the face normal it entered by and how far the ray stays inside it
function rayBox(o, d, maxT) {
  let best = null; const boxes = MAP && MAP.AABBS; if (!boxes) return null;
  for (const b of boxes) {
    let tmin = -Infinity, tmax = Infinity, ain = -1, aout = -1;
    for (let a = 0; a < 3; a++) {
      const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z, lo = a === 0 ? b.minX : a === 1 ? b.minY : b.minZ, hi = a === 0 ? b.maxX : a === 1 ? b.maxY : b.maxZ;
      if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) { tmin = Infinity; break; } continue; }
      let t1 = (lo - oa) / da, t2 = (hi - oa) / da; if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) { tmin = t1; ain = a; } if (t2 < tmax) { tmax = t2; aout = a; }
    }
    if (tmin > tmax || tmax < 0 || tmin > maxT + 0.06 || tmin < 0) continue;
    if (!best || tmin < best.t) best = { t: tmin, exit: tmax, ain, aout, kind: b.kind };
  }
  if (!best) return null;
  const nv = (a, sign) => new THREE.Vector3(a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0), comp = (v, a) => a === 0 ? v.x : a === 1 ? v.y : v.z;
  best.n = nv(best.ain, -Math.sign(comp(d, best.ain)) || 1); best.nOut = nv(best.aout, Math.sign(comp(d, best.aout)) || 1); best.surf = surfOf(best.kind);
  return best;
}
const PEN_K = { wood: 2.2, drywall: 3, glass: 4, concrete: 1, metal: 0.55, dirt: 0.8 };
function hitSurface(o, d, dm) {   // what a bullet that stopped at distance dm struck
  const rb = rayBox(o, d, dm);
  if (rb && Math.abs(rb.t - dm) < 0.08) return rb;
  return { t: dm, n: new THREE.Vector3(0, 1, 0), surf: floorSurf(), floor: true };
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
  e.reload = w.reload; e.burstN = 0; if (e === viewOwner()) sfx.reload(w.reload, w.pellets ? 'tube' : 'mag');
}
function damage(v, a, dmg, part, w) {
  if (window.__god && v === me) return;
  if (!v.alive || (isTdm() && game.t - v.spawnT < 2)) return;   // spawn protection in deathmatch
  // armour: kevlar covers the body, the helmet covers the head; legs are never covered
  const covered = v.armor > 0 && (part === 'body' || (part === 'head' && v.helmet));
  if (covered) { const absorbed = dmg * (1 - w.pen * (v.heavy ? 0.55 : 1)); v.armor = Math.max(0, v.armor - absorbed * 0.5); dmg -= absorbed; if (part === 'head' && a.isPlayer && !SPECTATE) sfx.ding(); }
  if (!SPECTATE && me && (v === me || a === me) && a !== v && a.team !== v.team) {   // per-life damage log for the death recap
    const o = v === me ? a : v, r = (me.recap ||= new Map()).get(o) || { dealt: 0, dh: 0, taken: 0, th: 0 }, real = Math.min(Math.max(0, dmg), v.hp);
    if (v === me) { r.taken += real; r.th++; } else { r.dealt += real; r.dh++; } me.recap.set(o, r);
  }
  if (v.alive && dmg > 2) {
    if (!SPECTATE && me && Math.hypot(v.x - me.x, v.z - me.z) < 30 && v !== me) (covered ? sfx.plate : sfx.flesh)({ x: v.x, z: v.z });
    if (!v.isPlayer || SPECTATE) { v.flinch = Math.min(1, (v.flinch || 0) + 0.5 + dmg / 60); v.seeT = Math.max(0, (v.seeT || 0) - 0.15); }
  }
  v.hp -= dmg;
  if (a.team !== undefined && a.team >= 0 && a.team !== v.team) v.lastHit = { by: a, t: game.t };
  if ((!v.isPlayer || SPECTATE) && a.team >= 0) { v.lastSeen = { x: a.x, z: a.z, t: game.t }; v.yawHint = yawTo(a.x - v.x, a.z - v.z); }
  if (v.isPlayer && !SPECTATE) { sfx.hurt(); hurtFlash = 1; hurtDir(a); haptic('left', 0.8, 80); haptic('right', 0.8, 80); }
  if (v.hp <= 0) {
    v.hp = 0; v.alive = false; v.deaths++; v.burn = 0;
    if (v === me) me.streak = 0;
    if (a === me && !SPECTATE && v.team !== me.team && w !== KS_SENTRY && w !== KS_MORTAR) ksKill();
    if (v.team !== (me ? me.team : 0) && GM !== 'range' && GM !== 'gungame') dropLoot(v);
    if (a !== v && a.team !== v.team) { a.kills++; if (a.team >= 0) game.kills[a.team]++; a.money = Math.min(16000, a.money + w.reward); }
    if (a.isPlayer && !SPECTATE && a.team !== v.team && GM !== 'range') { SK.earn('kill'); if (part === 'head') SK.earn('headshot'); }
    game.feed.unshift({ t: game.t, a: a.name, at: a.team >= 0 ? a.team : v.team, v: v.name, vt: v.team, w: w.name, hs: part === 'head' });
    if (game.feed.length > 5) game.feed.pop();
    if (v.mesh) { v.dieT = 0; v.dieDir = rnd() < 0.5 ? 1 : -1; v.dieV = new THREE.Vector3(v.x - (a.x ?? v.x), 0, v.z - (a.z ?? v.z)).normalize(); }
    deathFx(v, part);
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'kill', hs: part === 'head', w: w.name });
    if (game.charge.state === 'carried' && game.charge.carrier === v) { game.charge.state = 'dropped'; game.charge.carrier = null; game.charge.x = v.x; game.charge.z = v.z; }
    if (v.kit) v.kit = false;
    if (a.isPlayer && !SPECTATE && a.team !== v.team && GM !== 'range') MIS.event('kill', { cls: w === FRAG_W || w === FIRE_W ? null : (WEAPONS[a.gun.key] || {}).cls, head: part === 'head', dist: Math.hypot(a.x - v.x, a.z - v.z), nade: w === FRAG_W || w === FIRE_W, quiet: !!(w.quiet || ATT.stats(a.gun.att).quiet), weapon: WEAPONS[a.gun.key] === w ? a.gun.key : null });
    if (GM === 'gungame') ggKill(a, v, w);
    if (isTdm()) {
      v.respawnT = GM === 'holdout' || GM === 'exfil' ? -1 : GM === 'range' ? 2 : RESPAWN;
      if (v.isPlayer && !SPECTATE) showMsg(t('eliminated'), GM === 'holdout' || GM === 'exfil' ? t('wait') : `${t('respawn')} ${v.respawnT}s`, 3, '#ff6a55');
      if (v === me && !SPECTATE) showRecap(a, w, part);
      checkTdm(); return;
    }
    if (v.isPlayer && !SPECTATE) showMsg(t('eliminated'), t('wait'), 3.5, '#ff6a55');
    if (v === me && !SPECTATE) showRecap(a, w, part);
    checkRoundEnd();
  }
}

// ---------- extra modes: Gun Game (weapon ladder), Holdout (10 waves, co-op with bot squad), Range (practice) ----------
const TDM_LIKE = ['tdm', 'gungame', 'holdout', 'range', 'dom', 'exfil'];
function isTdm() { return TDM_LIKE.includes(GM); }
const LADDER = ['pistol', 'magnum', 'machinepistol', 'smg', 'vector', 'drumsmg', 'shotgun', 'autoshotgun', 'carbine_ak', 'rifle', 'sbr', 'battle', 'scout', 'sniper', 'beltmg', 'crossbow', 'knife'];
const WAVES = 10, HOLD_INTER = 14;
function scoreL() { return GM === 'exfil' ? ex.got : GM === 'dom' ? dom.score[0] : GM === 'holdout' ? (game.wave || 0) : GM === 'gungame' ? (me ? (me.gg || 0) + 1 : 0) : GM === 'range' ? (me ? me.kills : 0) : isTdm() ? game.kills[0] : game.score[0]; }
function scoreR() { return GM === 'exfil' ? ents.filter(e => e.team === 1 && e.alive).length : GM === 'dom' ? dom.score[1] : GM === 'holdout' ? ents.filter(e => e.team === 1 && e.alive).length + (game.waveQ || 0) : GM === 'gungame' ? Math.max(0, ...ents.filter(e => e.team === 1).map(e => (e.gg || 0) + 1)) : GM === 'range' ? '' : isTdm() ? game.kills[1] : game.score[1]; }
function ggLoadout(e) {
  e.slots = {}; giveGun(e, 'knife'); const k = LADDER[Math.min(e.gg || 0, LADDER.length - 1)];
  if (k !== 'knife') giveGun(e, k); e.nades = zeroNades(); e.nades.he = (e.gg || 0) % 4 === 3 ? 1 : 0;
}
function ggKill(a, v, w) {
  if (!a || a === v || a.team === v.team || a.team < 0) return;
  if (w.melee && v.gg > 0) v.gg--;                                   // knifed: you drop a level
  if ((a.gg || 0) >= LADDER.length - 1) { if (w.melee) { game.ggWinner = a; endTdm(); } return; }
  a.gg = (a.gg || 0) + 1;
  if (a.isPlayer && !SPECTATE) { MIS.event('gglvl'); sfx.buy(); showMsg('', `${a.gg + 1} / ${LADDER.length} · ${WEAPONS[LADDER[a.gg]].name}`, 1.4, TEAMS[0].css); }
  if (a.alive) { const keepKnife = a.slot === 'melee'; ggLoadout(a); if (keepKnife && a.slots.melee) equip(a, a.gg >= LADDER.length - 1 ? 'melee' : 'prim'); }
}
// holdout: enemies come in waves from their spawns; the squad respawns between waves; all down = run over
const RAIDERS = ['Raider', 'Wolf', 'Viper', 'Hound', 'Razor', 'Ghoul', 'Spike', 'Brute', 'Shrike', 'Mako'];
function holdoutStart() {
  game.wave = 0; game.waveQ = 0; game.hold = 'inter'; game.holdT = HOLD_INTER; game.roundT = 1e9;
  for (const e of ents.filter(x => x.team === 1)) { if (e.mesh) scene.remove(e.mesh); }
  ents = ents.filter(x => x.team === 0);
  for (const e of ents) { e.money = 2400; }
  if (!SPECTATE) { showMsg(t('holdout'), t('holdout_d'), 3.4, TEAMS[0].css); if (me && !renderer.xr.isPresenting) toggleBuy(true); }
  for (const e of ents) if (!e.isPlayer || SPECTATE) botBuy(e);
}
function waveGear(n) {   // what raiders carry at wave n
  const tiers = [['pistol', 'machinepistol', 'sawnoff'], ['smg', 'pdw', 'shotgun'], ['vector', 'carbine_ak', 'pumpbullpup'], ['rifle', 'bullpup', 'autoshotgun', 'sbr'], ['battle', 'dmr', 'lmg', 'drumshotgun'], ['beltmg', 'sniper', 'rifle', 'flamer']];
  return pick(tiers[Math.min(tiers.length - 1, Math.floor((n - 1) / 2))]);
}
function spawnRaider() {
  const n = game.wave, e = newEnt(1, false, RAIDERS[(game.waveSpawned++) % RAIDERS.length] + ' ' + (1 + Math.floor(rnd() * 90)));
  ents.push(e); resetFighter(e, true); e.slots = {}; giveGun(e, 'knife'); giveGun(e, 'pistol'); giveGun(e, waveGear(n));
  if (n >= 3) { e.armor = 100; e.helmet = n >= 5; } if (n >= 7) e.heavy = rnd() < 0.4;
  if (n >= 4 && rnd() < 0.5) e.nades[pick(['he', 'flash', 'molotov', 'stun', 'impact'])] = 1;
  const sp = pick(MAP.SPAWNS[sideOf(e)]); e.x = sp[0] + rr(-1.5, 1.5); e.z = sp[1] + rr(-1.5, 1.5); const c = MAP.collide(e.x, e.z, 0.32); e.x = c.x; e.z = c.z;
  e.yaw = yawTo(-e.x, -e.z); e.spawnT = game.t - 5; e.hunt = true; e.hold = pick(MAP.HOLDLIST);
  if (e.mesh) { e.mesh.visible = true; e.mesh.position.set(e.x, gy(e), e.z); e.mesh.rotation.set(0, e.yaw, 0); }
}
function holdoutUpdate(dt) {
  if (game.hold === 'inter') {
    game.holdT -= dt;
    if (game.holdT <= 0) {
      game.wave++; game.hold = 'fight'; game.waveQ = 3 + game.wave * 2; game.waveSpawned = 0; toggleBuy(false);
      diff = DIFF[game.wave <= 2 ? 'normal' : game.wave <= 6 ? 'hard' : 'elite'];
      if (!SPECTATE) showMsg(`${t('wave')} ${game.wave}`, `${game.waveQ} ${t('hostiles')}`, 2.4, '#ff6a55');
      sfx.round && sfx.round();
    }
    return;
  }
  // feed raiders in, at most 7 alive at once
  game.feedT = (game.feedT || 0) - dt;
  if (game.waveQ > 0 && game.feedT <= 0 && ents.filter(e => e.team === 1 && e.alive).length < 7) { spawnRaider(); game.waveQ--; game.feedT = 1.2; }
  if (!ents.some(e => e.team === 0 && e.alive)) { game.winner = 1; return endTdm(); }
  if (game.waveQ <= 0 && !ents.some(e => e.team === 1 && e.alive)) {
    if (me && !SPECTATE) { MIS.event('wave'); SK.earn('round'); }
    if (game.wave >= WAVES) { game.winner = 0; return endTdm(); }
    for (const e of ents.filter(x => x.team === 1)) { if (e.mesh) scene.remove(e.mesh); if (e.laserFx) { scene.remove(e.laserFx.beam, e.laserFx.dot); } if (e.revMark) scene.remove(e.revMark); }
    ents = ents.filter(x => x.team === 0);
    for (const e of ents) { e.money = Math.min(16000, e.money + 1400 + game.wave * 200); if (!e.alive) spawnTdm(e, false); else { e.hp = 100; for (const st of Object.values(e.slots)) st.reserve = WEAPONS[st.key].reserve; } }
    for (const e of ents) if (!e.isPlayer || SPECTATE) botBuy(e);
    game.hold = 'inter'; game.holdT = HOLD_INTER;
    if (!SPECTATE) { showMsg(`${t('wave')} ${game.wave} ✓`, `${t('buy')} · ${HOLD_INTER}s`, 2.6, TEAMS[0].css); if (me && me.alive && !renderer.xr.isPresenting) toggleBuy(true); }
  }
}
// range: targets of the other team strafe slowly and never shoot back; money is endless, buy any time
function rangeStart() {
  for (const e of ents.filter(x => x.team === 0 && !x.isPlayer)) if (e.mesh) scene.remove(e.mesh);
  ents = ents.filter(x => x.team === 1 || x.isPlayer); game.roundT = 1e9;
  for (const e of ents) if (e.team === 1) { e.slots = {}; giveGun(e, 'knife'); e.armor = 0; e.helmet = false; e.rangeH = pick(MAP.HOLDLIST); e.rangePh = rnd() * 6; e.x = e.rangeH[0]; e.z = e.rangeH[1]; }
  if (!SPECTATE) showMsg(t('range'), t('range_d'), 3, TEAMS[0].css);
}
function rangeUpdate(dt) {
  if (me) me.money = 16000;
  for (const e of ents) {
    if (e.team !== 1 || !e.alive || !e.rangeH) continue;
    const ox = e.x, oz = e.z, tt = game.t * 0.5 + e.rangePh;
    const c = MAP.collide(e.rangeH[0] + Math.sin(tt) * 2.2, e.rangeH[1] + Math.cos(tt * 0.7) * 1.2, 0.32); e.x = c.x; e.z = c.z;
    e.vx = (e.x - ox) / dt; e.vz = (e.z - oz) / dt; if (me) e.yaw = yawTo(me.x - e.x, me.z - e.z);
    if (e.mesh) { e.mesh.position.set(e.x, gy(e), e.z); e.mesh.rotation.y = e.yaw; animateSoldier(e, dt); }
  }
}

// ---------- round flow ----------
const hasSites = () => !!(MAP && MAP.SITES && MAP.SITES.A);
function newMatch(level) {
  diff = DIFF[level] || DIFF.hard;
  if (GM === 'defuse' && !hasSites()) GM = 'elim';
  for (const e of ents) e.mesh && scene.remove(e.mesh);
  ents = [];
  const names = [...NAMES].sort(() => rnd() - 0.5);
  if (!SPECTATE) { me = newEnt(0, true, CAREER.name() || 'You'); ents.push(me); setViewGun(me.gun.key); }
  for (let i = SPECTATE ? 0 : 1; i < TEAM_SIZE; i++) ents.push(newEnt(0, false, names.pop()));
  for (let i = 0; i < TEAM_SIZE; i++) ents.push(newEnt(1, false, names.pop()));
  game.score = [0, 0]; game.kills = [0, 0]; game.round = 0; game.lossStreak = [0, 0];
  game.side = rnd() < 0.5 ? ['atk', 'def'] : ['def', 'atk'];
  if (Q.get('side') === 'def') game.side = ['def', 'atk'];
  if (Q.get('side') === 'atk') game.side = ['atk', 'def'];
  if (isTdm()) return startTdm();
  startRound();
}
function resetFighter(e, full) {
  if (e === me) { me.recap = new Map(); hideRecap(); }
  if (full || !e.alive) { e.hp = 100; e.armor = 0; e.helmet = false; e.kit = false; e.slots = {}; giveGun(e, 'knife'); giveGun(e, 'pistol'); e.nades = zeroNades(); resetGear(e); }
  else if (e.slots) { for (const st of Object.values(e.slots)) { st.mag = WEAPONS[st.key].mag; st.reserve = WEAPONS[st.key].reserve; } equip(e, e.slots.prim ? 'prim' : 'side'); }
  e.blind = 0; e.thrown = {}; e.alive = true; e.hp = 100; e.pitch = 0;
  e.gun.mag = WEAPONS[e.gun.key].mag; e.gun.reserve = WEAPONS[e.gun.key].reserve; e.spin = 0; e.heat = 0; e.lock = false;
  e.reload = 0; e.cd = 0; e.recoil = 0; e.burstN = 0; e.plantT = e.defuseT = 0; e.planting = e.defusing = false; e.path = null; e.target = null; e.lastSeen = null;
  e.dieT = undefined; e.dieP = null; e.seeT = 0; e.burn = 0; e.pin = 0; e.swing = 0; e.lastHit = null; e.hunt = false; e.offset = [rr(-1.5, 1.5), rr(-1.5, 1.5)];
}
function startRound() {
  if (dom.pts.length) domClear();
  exfilClear(); setupBarrels();
  game.round++; game.roundT = ROUND_TIME; game.state = SPECTATE && MODE !== 'attract' ? 'live' : 'buy'; game.buyT = BUY_TIME; game.winner = -1; game.intel = [null, null];
  const siteKeys = hasSites() ? Object.keys(MAP.SITES) : [];
  game.site = siteKeys.length ? pick(siteKeys) : null; game.execute = false; let si = 0;
  const sp = { atk: [...MAP.SPAWNS.atk], def: [...MAP.SPAWNS.def] };
  clearNades();
  let holds = [];
  if (GM === 'defuse') {
    const H = MAP.HOLDS, flip = rnd() < 0.5 ? 1 : 2, B = H.B || H.A;
    holds = [H.A[0], B[0], H.A[flip], B[flip], H.mid[Math.floor(rnd() * 3)], H.A[3 - flip], B[3 - flip]];
  } else holds = [...MAP.HOLDLIST].sort(() => rnd() - 0.5);
  let hi = 0;
  for (const e of ents) {
    const s = sp[sideOf(e)].shift();
    resetFighter(e, false);
    e.x = s[0]; e.z = s[1]; e.yaw = yawTo(-s[0], -s[1]);
    e.hold = !e.isPlayer || SPECTATE ? (GM === 'defuse' ? (sideOf(e) === 'def' ? holds[hi++ % holds.length] : null) : holds[hi++ % holds.length]) : null;
    e.stage = GM === 'defuse' && sideOf(e) === 'atk' ? MAP.STAGES[game.site][si++ % 3] : null;
    if (e.mesh) { e.mesh.visible = true; e.mesh.rotation.set(0, e.yaw, 0); e.mesh.position.set(e.x, gy(e), e.z); }
    if (!e.isPlayer || SPECTATE) botBuy(e);
  }
  if (SPECTATE) for (const e of ents) { if (e.gun.key === 'pistol') giveGun(e, weightedGun(PRIMARY)); e.armor = 100; e.helmet = true; for (const k of NADE_KEYS) if (rnd() < 0.55) e.nades[k] = 1; }
  const atk = ents.filter(e => sideOf(e) === 'atk');
  if (GM === 'defuse') {
    const carrier = atk.find(e => e.isPlayer && !SPECTATE && rnd() < 0.5) || pick(atk.filter(e => !e.isPlayer || SPECTATE).length ? atk.filter(e => !e.isPlayer || SPECTATE) : atk);
    Object.assign(game.charge, { state: 'carried', carrier, fuse: 0, beepT: 0, site: null });
  } else Object.assign(game.charge, { state: 'none', carrier: null });
  if (me && !SPECTATE) placePlayer();
  const meSide = me ? sideOf(me) : 'atk', sn = (k) => `${k}${MAP.SITES[k].name ? ' (' + MAP.SITES[k].name + ')' : ''}`;
  if (!SPECTATE) {
    const sub = GM === 'elim' ? t('elim_d')
      : meSide === 'atk' ? (game.charge.carrier === me ? `${t('carry')} · ${siteKeys.map(sn).join(' / ')}` : `${t('attack')} · ${siteKeys.join(' / ')}`)
      : `${t('defend')} · ${siteKeys.map(sn).join(' / ')}`;
    showMsg(`${t('round')} ${game.round}`, sub, 3, TEAMS[0].css);
  }
  game.feed = [];
}
// ---- domination: three capture points; each held point scores one per second, first to DOM_LIMIT wins ----
const DOM_LIMIT = 200, DOM_R = 4;
const dom = { pts: [], objs: [], acc: 0, score: [0, 0] };
function domClear() { for (const o of dom.objs) { scene.remove(o); o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material) { if (c.material.map) c.material.map.dispose(); c.material.dispose(); } }); } dom.objs = []; dom.pts = []; $('domhud') && ($('domhud').hidden = true); }
function domPick() {
  // spread three points along the line between the two spawns, snapped to walkable cover spots / sites
  const a = MAP.SPAWNS.atk[0], b = MAP.SPAWNS.def[0], dx = b[0] - a[0], dz = b[1] - a[1], D = Math.hypot(dx, dz) || 1;
  const cand = MAP.HOLDLIST.map(h => [h[0], h[1]]).concat(hasSites() ? Object.values(MAP.SITES).map(st => [st.x, st.z]) : []);
  const out = [];
  for (const f of [0.28, 0.5, 0.72]) {
    let best = null, bs = 1e9;
    for (const c of cand) {
      const px = c[0] - a[0], pz = c[1] - a[1], along = (px * dx + pz * dz) / (D * D), side = Math.abs(px * dz - pz * dx) / D;
      if (out.some(o => Math.hypot(o[0] - c[0], o[1] - c[1]) < 11)) continue;
      const sc = Math.abs(along - f) * D + side * 0.35; if (sc < bs) { bs = sc; best = c; }
    }
    out.push(best || [a[0] + dx * f, a[1] + dz * f]);
  }
  return out.map(([x, z]) => { const c = MAP.collide(x, z, 0.5); return [c.x, c.z]; });
}
function domLabel(letter) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,12,16,.78)'; g.beginPath(); g.moveTo(64, 6); g.lineTo(122, 64); g.lineTo(64, 122); g.lineTo(6, 64); g.closePath(); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(); g.fillStyle = '#fff'; g.font = '900 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 64, 68);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
}
function domStart() {
  domClear(); dom.score = [0, 0]; dom.acc = 0;
  domPick().forEach(([x, z], i) => {
    const letter = 'ABC'[i], y = gyx(x) + 0.04, grp = new THREE.Group(); grp.position.set(x, y, z);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(DOM_R, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(DOM_R - 0.18, DOM_R, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    const prog = new THREE.Mesh(new THREE.RingGeometry(DOM_R + 0.05, DOM_R + 0.35, 64, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 14, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: domLabel(letter), depthTest: false, transparent: true, fog: false }));
    for (const m of [fill, ring, prog]) m.rotation.x = -Math.PI / 2;
    prog.position.y = 0.02; beam.position.y = 7; tag.position.y = 3.2; tag.scale.set(0.9, 0.9, 1); tag.renderOrder = 5;
    grp.add(fill, ring, prog, beam, tag); scene.add(grp); dom.objs.push(grp);
    dom.pts.push({ letter, x, z, owner: -1, cap: 0, by: -1, ring, fill, prog, beam, tag, inside: [0, 0] });
  });
  if ($('domhud')) $('domhud').hidden = false;
}
const domCol = (team) => team < 0 ? 0xe8e8e8 : new THREE.Color(TEAMS[team].css).getHex();
function domUpdate(dt) {
  if (!dom.pts.length) return;
  for (const p of dom.pts) {
    p.inside = [0, 0];
    for (const e of ents) if (e.alive && e.team >= 0 && Math.hypot(e.x - p.x, e.z - p.z) < DOM_R) p.inside[e.team]++;
    const [n0, n1] = p.inside, who = n0 && !n1 ? 0 : n1 && !n0 ? 1 : -1, contested = n0 && n1;
    if (who >= 0 && p.owner !== who) {
      if (p.by !== who) { p.cap = Math.max(0, p.cap - dt * 0.5); if (p.cap === 0) p.by = who; }
      else p.cap += dt * Math.min(0.45, 0.22 + 0.08 * (p.inside[who] - 1));
      if (p.by === who && p.cap >= 1) {
        p.owner = who; p.cap = 0; p.by = -1; sfx.buy();
        for (const e of ents) if (e.alive && e.team === who && Math.hypot(e.x - p.x, e.z - p.z) < DOM_R && e.isPlayer && !SPECTATE) MIS.event('capture');
        if (me && !SPECTATE) { const ours = who === me.team; showMsg(`${p.letter} · ${ours ? t('captured') : t('lost')}`, '', 1.6, TEAMS[who].css); }
      }
    } else if (!contested && who < 0) p.cap = Math.max(0, p.cap - dt * 0.15);
    const col = domCol(p.owner), cc = domCol(p.by);
    p.ring.material.color.setHex(col); p.fill.material.color.setHex(col); p.beam.material.color.setHex(col);
    p.fill.material.opacity = contested ? 0.1 + 0.08 * Math.sin(game.t * 12) : 0.07;
    p.prog.material.color.setHex(cc); p.prog.geometry.setDrawRange(0, Math.floor(clamp(p.cap, 0, 1) * 64) * 6); p.prog.visible = p.cap > 0.01;
    p.beam.material.opacity = 0.16 + 0.06 * Math.sin(game.t * 2 + p.x);
  }
  dom.acc += dt;
  while (dom.acc >= 1) { dom.acc -= 1; for (const p of dom.pts) if (p.owner >= 0) dom.score[p.owner]++; }
  if (dom.score[0] >= DOM_LIMIT || dom.score[1] >= DOM_LIMIT) endTdm();
  const h = $('domhud'); if (h && !renderer.xr.isPresenting) h.innerHTML = dom.pts.map(p => `<b style="--c:${p.owner < 0 ? '#e8e8e8' : TEAMS[p.owner].css}" class="${p.inside[0] && p.inside[1] ? 'hot' : ''}">${p.letter}${p.cap > 0.01 ? `<i style="width:${Math.round(p.cap * 100)}%;background:${TEAMS[p.by] ? TEAMS[p.by].css : '#fff'}"></i>` : ''}</b>`).join('');
}
function domGoal(b) {
  if (!dom.pts.length) return null;
  if (!b.domP || game.t > (b.domT || 0)) {
    b.domT = game.t + 3 + rnd() * 3;
    const idx = ents.indexOf(b), mine = dom.pts.filter(p => p.owner === b.team);
    const threatened = mine.filter(p => p.inside[1 - b.team] > 0);
    let pool = dom.pts.filter(p => p.owner !== b.team);
    if (threatened.length && idx % 3 === 0) pool = threatened;
    if (!pool.length) pool = idx % 2 ? dom.pts : [dom.pts[1]];
    pool.sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) * (p.owner < 0 ? 0.8 : 1) - Math.hypot(q.x - b.x, q.z - b.z) * (q.owner < 0 ? 0.8 : 1));
    b.domP = pool[idx % 4 === 1 && pool.length > 1 ? 1 : 0];
  }
  const p = b.domP, it = game.intel[b.team];
  if (p.owner === b.team && !p.inside[1 - b.team] && it && game.t - it.t < 5 && Math.hypot(it.x - p.x, it.z - p.z) < 18) return { x: it.x + b.offset[0], z: it.z + b.offset[1] };
  return { x: p.x + b.offset[0] * 1.1, z: p.z + b.offset[1] * 1.1 };
}
// ---- team deathmatch: one long life-cycle, respawn after a few seconds, buy freely for a moment after each spawn ----
// ---------- Exfil: a three-operator squad drops into a hostile zone, recovers intel cases and calls an extraction ----------
// No respawns. Every case recovered raises the threat (more and better-armed raiders); the pick-up zone must be held
// until the helicopter's countdown ends. Inspired by extraction shooters, played as a short tactical run.
const EX_SQUAD = 3, EX_CASES = 4, EX_NEED = 3, EX_HOLD = 25, EX_TIME = 600;
const ex = { cases: [], objs: [], got: 0, need: EX_NEED, phase: 'off', ext: null, holdT: 0, spawnT: 0 };
const caseMat = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.45, metalness: 0.35 }), caseStripe = new THREE.MeshStandardMaterial({ color: 0xff8a1e, roughness: 0.4, emissive: 0xff6a00, emissiveIntensity: 0.6 });
function exBeam(x, z, color, label) {
  const g = new THREE.Group(); g.position.set(x, gyx(x), z);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 24, 10, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  beam.position.y = 12; g.add(beam);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: domLabel(label), depthTest: false, transparent: true, fog: false, color })); tag.position.y = 2.6; tag.scale.set(0.7, 0.7, 1); tag.renderOrder = 5; g.add(tag);
  scene.add(g); ex.objs.push(g); return { g, beam, tag };
}
function exfilClear() { for (const o of ex.objs) scene.remove(o); ex.objs = []; ex.cases = []; ex.ext = null; ex.phase = 'off'; ex.got = 0; }
function exSpots() { return MAP.HOLDLIST.concat(hasSites() ? [[MAP.SITES.A.x, MAP.SITES.A.z], [MAP.SITES.B.x, MAP.SITES.B.z]] : []).concat(MAP.SPAWNS[game.side[1]]); }
function exfilStart() {
  exfilClear(); ex.phase = 'loot'; ex.need = EX_NEED; game.roundT = EX_TIME; game.wave = 2; game.waveSpawned = 0; game.feedT = 4;
  for (const e of ents.filter(x => x.team === 1)) if (e.mesh) scene.remove(e.mesh);
  const squad = ents.filter(x => x.team === 0), keep = squad.filter(x => x.isPlayer).concat(squad.filter(x => !x.isPlayer).slice(0, EX_SQUAD - (SPECTATE ? 0 : 1)));
  for (const e of squad) if (!keep.includes(e) && e.mesh) scene.remove(e.mesh);
  ents = keep;
  // cases: far from the squad's insertion, spread apart
  const sp = MAP.SPAWNS[game.side[0]][0], pool = exSpots().filter(p => Math.hypot(p[0] - sp[0], p[1] - sp[1]) > 14).sort(() => rnd() - 0.5), picks = [];
  for (const p of pool) { if (picks.length >= EX_CASES) break; if (picks.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 10)) picks.push(p); }
  for (const p of pool) { if (picks.length >= EX_CASES) break; if (!picks.includes(p)) picks.push(p); }
  for (const [px, pz] of picks) {
    const c = MAP.collide(px + rr(-1, 1), pz + rr(-1, 1), 0.4), b = exBeam(c.x, c.z, 0xff9f2e, '▣');
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.36), caseMat), st = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.03, 0.37), caseStripe), hd = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI), caseMat);
    box.position.y = 0.1; st.position.y = 0.1; hd.position.y = 0.18; b.g.add(box, st, hd);
    ex.cases.push({ x: c.x, z: c.z, got: false, ...b, box });
  }
  for (let i = 0; i < 4; i++) exRaider(true);
  if (!SPECTATE) { showMsg(t('exfil'), t('exfil_d'), 3.6, TEAMS[0].css); if (me && !renderer.xr.isPresenting) toggleBuy(true); }
}
function exRaider(guard) {
  game.wave = 2 + ex.got * 2 + (ex.phase === 'hold' ? 1 : 0); spawnRaider();
  const e = ents[ents.length - 1], open = ex.cases.filter(c => !c.got), foes = ents.filter(o => o.team === 0 && o.alive);
  // spawn out of sight of the squad: the farthest of a few random spots
  let best = null, bs = -1;
  for (let i = 0; i < 8; i++) { const p = pick(exSpots()), d = foes.length ? Math.min(...foes.map(f => Math.hypot(f.x - p[0], f.z - p[1]))) : 40; if (d > bs) { bs = d; best = p; } }
  if (best && bs > 16) { const c = MAP.collide(best[0] + rr(-1, 1), best[1] + rr(-1, 1), 0.32); e.x = c.x; e.z = c.z; if (e.mesh) e.mesh.position.set(e.x, gy(e), e.z); }
  if (guard && open.length) { const c = pick(open); e.hold = [c.x + rr(-3, 3), c.z + rr(-3, 3)]; e.hunt = false; }
}
function exfilGoal(b) {
  if (b.team !== 0) return null;
  if (ex.ext) return { x: ex.ext.x + b.offset[0], z: ex.ext.z + b.offset[1] };
  const lead = me && me.alive && !SPECTATE ? me : null, open = ex.cases.filter(c => !c.got);
  if (lead && Math.hypot(lead.x - b.x, lead.z - b.z) > 9) return { x: lead.x + b.offset[0] * 1.5, z: lead.z + b.offset[1] * 1.5 };   // stay with the squad lead
  if (!open.length) return null;
  const from = lead || b, c = open.reduce((a, o) => Math.hypot(o.x - from.x, o.z - from.z) < Math.hypot(a.x - from.x, a.z - from.z) ? o : a);
  return { x: c.x + b.offset[0] * 0.6, z: c.z + b.offset[1] * 0.6 };
}
function exfilUpdate(dt) {
  if (ex.phase === 'off') return;
  const squad = ents.filter(e => e.team === 0 && e.alive);
  if (!squad.length || (me && !SPECTATE && !me.alive)) { game.winner = 1; return endTdm(); }
  for (const c of ex.cases) {
    c.tag.position.y = 2.6 + Math.sin(game.t * 2 + c.x) * 0.08; if (c.got) continue; c.box.rotation.y += dt * 0.6;
    const by = squad.find(e => Math.hypot(e.x - c.x, e.z - c.z) < 1.5);
    if (!by) continue;
    c.got = true; c.g.visible = false; ex.got++; sfx.buy();
    if (!SPECTATE) { showMsg(`${t('intel')} ${ex.got}/${ex.need}`, ex.got >= ex.need ? t('exfil_go') : t('exfil_more'), 2.4, C.gold); if (by === me) { MIS.event('intel'); SK.earn('round'); } }
    for (let i = 0; i < ex.got; i++) exRaider(false);   // the zone reacts
    if (ex.got >= ex.need && !ex.ext) {
      const fx = squad.reduce((a, e) => a + e.x, 0) / squad.length, fz = squad.reduce((a, e) => a + e.z, 0) / squad.length;
      const p = exSpots().filter(q => Math.hypot(q[0] - fx, q[1] - fz) > 18).sort(() => rnd() - 0.5)[0] || pick(exSpots());
      const cc = MAP.collide(p[0], p[1], 0.5); ex.ext = { x: cc.x, z: cc.z, ...exBeam(cc.x, cc.z, 0x3dff8a, '⇪') };
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.6, 4, 48), new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; ex.ext.g.add(ring); ex.ext.beam.scale.set(1.3, 1, 1.3); ex.phase = 'extract';
    }
  }
  // raiders trickle in; more once the cases start disappearing, a surge while the bird is inbound
  const cap = 4 + ex.got * 2 + (ex.phase === 'hold' ? 2 : 0), alive = ents.filter(e => e.team === 1 && e.alive).length;
  if ((ex.spawnT -= dt) <= 0 && alive < cap) { exRaider(false); ex.spawnT = ex.phase === 'hold' ? 2.5 : 6; }
  if (ex.ext) {
    const inZone = squad.some(e => (e.isPlayer || SPECTATE) && Math.hypot(e.x - ex.ext.x, e.z - ex.ext.z) < 4);
    ex.ext.beam.material.opacity = 0.18 + 0.12 * Math.sin(game.t * 4);
    if (ex.phase === 'extract' && inZone) { ex.phase = 'hold'; ex.holdT = EX_HOLD; if (!SPECTATE) showMsg(t('exfil_hold'), `${EX_HOLD}s`, 2.6, '#3dff8a'); }
    if (ex.phase === 'hold') {
      if (inZone) ex.holdT -= dt;
      if (ex.holdT <= 0) { game.winner = 0; if (me && !SPECTATE) MIS.event('exfil'); return endTdm(); }
    }
  }
  for (const e of ents) if (e.team === 1 && !e.alive && e.dieT > 6 && e.mesh && e.mesh.visible) e.mesh.visible = false;
  if (ents.length > 26) ents = ents.filter(e => { const gone = e.team === 1 && !e.alive && (e.dieT ?? 0) > 8; if (gone) { if (e.mesh) scene.remove(e.mesh); if (e.laserFx) scene.remove(e.laserFx.beam, e.laserFx.dot); if (e.revMark) scene.remove(e.revMark); } return !gone; });
}
function startTdm() {
  game.round = 1; game.roundT = TDM_TIME; game.state = 'live'; game.winner = -1; game.intel = [null, null]; game.site = null;
  Object.assign(game.charge, { state: 'none', carrier: null });
  clearNades();
  for (const e of ents) { e.money = 16000; e.gg = 0; spawnTdm(e, true); }
  game.ggWinner = null;
  if (GM === 'dom') domStart(); else domClear();
  setupBarrels();
  if (GM === 'holdout') holdoutStart(); else if (GM === 'range') rangeStart(); else if (GM === 'exfil') exfilStart();
  else if (!SPECTATE) showMsg(t(GM), t(GM + '_d'), 3.4, TEAMS[0].css);
  game.feed = [];
}
function spawnTdm(e, first) {
  resetFighter(e, !first);
  const own = MAP.SPAWNS[sideOf(e)], foes = enemiesOf(e);
  // the safest of the team's spawns plus the cover spots: furthest from the nearest living enemy
  const cand = own.concat(first ? [] : MAP.HOLDLIST.filter(h => Math.hypot(h[0] - own[0][0], h[1] - own[0][1]) < 22));
  let best = own[0], bs = -1;
  for (const c of cand) { const d = foes.length ? Math.min(...foes.map(f => Math.hypot(f.x - c[0], f.z - c[1]))) : 50; const sc = d + rnd() * 6; if (sc > bs && d > 9) { bs = sc; best = c; } }
  e.x = best[0] + rr(-0.6, 0.6); e.z = best[1] + rr(-0.6, 0.6); const c = MAP.collide(e.x, e.z, 0.32); e.x = c.x; e.z = c.z;
  e.yaw = yawTo(-e.x, -e.z); e.spawnT = game.t; if (GM !== 'holdout') e.money = GM === 'exfil' ? 5200 : 16000;
  e.hold = pick(MAP.HOLDLIST); e.hunt = rnd() < 0.6;
  if (e.mesh) { e.mesh.visible = true; e.mesh.rotation.set(0, e.yaw, 0); e.mesh.position.set(e.x, gy(e), e.z); }
  if (GM === 'gungame') { ggLoadout(e); e.armor = 100; e.helmet = true; if (e.isPlayer && !SPECTATE) placePlayer(); return; }
  if (GM === 'holdout') { if (e.isPlayer && !SPECTATE) placePlayer(); return; }
  if (GM === 'range' && e.team === 1) { e.slots = {}; giveGun(e, 'knife'); e.armor = 0; e.helmet = false; e.rangeH = pick(MAP.HOLDLIST); e.rangePh = rnd() * 6; return; }
  if (!e.isPlayer || SPECTATE) { botBuy(e); e.armor = 100; e.helmet = true; }
  else { me.armor = 100; me.helmet = true; placePlayer(); if (!renderer.xr.isPresenting) toggleBuy(true); }
}
function matchRewards(win) {
  MIS.event('match', { map: MAPCFG.id }); if (win) MIS.event('win');
  if (GM === 'gungame' && game.ggWinner === me) MIS.event('ggwin');
  game.misDone = MIS.takeDone();
}
function rankReward() { const R = CAREER.rank(); if (R.up) { SK.profile().tokens += 100 + R.lvl * 20; SK.save(); } }
// weapon mastery 3/4/5 grants an earned finish for that weapon (never from crates, never sold)
const MASTERY_CAMO = { 3: 'carbon', 4: 'wavesteel', 5: 'sungilt' };
let checkinMsg = null;
MIS.onMastery((key, lvl) => {
  const P = SK.profile(), f = MASTERY_CAMO[lvl]; let txt = '';
  if (P && f && !P.items.some(i => i.w === key && i.f === f)) { const it = { id: P.next++, w: key, f, wear: 0.01, t: Date.now(), m: 1 }; P.items.push(it); P.eq[key] = it.id; SK.save(); txt = ' · ' + SK.FINISH[f].name; if (me && me.gun && me.gun.key === key) equip(me, me.slot); }
  if (me && !SPECTATE) showMsg(`${t('mastery')} ${lvl} · ${WEAPONS[key].name}`, txt ? `✦${txt}` : '', 2.4, C.gold);
});
MIS.onReward((tok, xp, d) => { SK.profile().tokens += tok; SK.save(); CAREER.addXP(xp); if (me && !SPECTATE && game.state !== 'over') showMsg('✦ ' + t('mission_done'), `${t('mis_' + d.id).replace('{n}', d.n)}  +${tok}`, 2.6, C.gold); });
function checkTdm() {
  if (game.state !== 'live' || GM !== 'tdm') return;
  if (game.kills[0] >= TDM_LIMIT || game.kills[1] >= TDM_LIMIT) endTdm();
}
function endTdm() {
  let w = game.kills[0] === game.kills[1] ? -1 : game.kills[0] > game.kills[1] ? 0 : 1;
  if (GM === 'gungame' && game.ggWinner) w = game.ggWinner.team;
  if (GM === 'holdout' || GM === 'exfil') w = game.winner;
  if (GM === 'dom') w = dom.score[0] === dom.score[1] ? -1 : dom.score[0] > dom.score[1] ? 0 : 1;
  game.score = GM === 'exfil' ? [ex.got, ex.need] : GM === 'holdout' ? [game.wave, WAVES] : GM === 'dom' ? [...dom.score] : [...game.kills]; game.winner = w;
  if (game.state === 'over') return;
  if (SPECTATE) { game.state = 'over'; window.__matchOver = (window.__matchOver || 0) + 1; return; }
  SK.earn('match'); if (w === me.team) SK.earn('win');
  for (let i = 0; i < Math.min(8, Math.floor(me.kills / 5)); i++) SK.earn('round');
  matchRewards(w === me.team);
  game.lastEarn = SK.takeMatchEarnings(); CAREER.record({ kills: me.kills, deaths: me.deaths, win: w === me.team, mode: GM, map: MAPCFG.id }); rankReward();
  game.state = 'over'; toggleBuy(false); showEnd();
}
function tdmUpdate(dt) {
  game.roundT -= dt; if (game.roundT <= 0) return endTdm();
  if (GM === 'holdout') holdoutUpdate(dt); else if (GM === 'range') rangeUpdate(dt); else if (GM === 'dom') domUpdate(dt); else if (GM === 'exfil') exfilUpdate(dt);
  if (game.state !== 'live') return;
  for (const e of ents) if (!e.alive && e.respawnT > 0) { e.respawnT -= dt; if (e.respawnT <= 0) { if (e.mesh) e.mesh.visible = false; spawnTdm(e, false); } }
  if (buyOpen && me && !canBuy()) toggleBuy(false);
}
function botBuy(e) {
  const prim = !!(e.slots && e.slots.prim);
  const reserve = isTdm() ? 0 : 200;
  if (!prim) {
    const afford = PRIMARY.filter(k => WEAPONS[k].price <= e.money - reserve);
    if (afford.length && (e.money >= 1900 || rnd() < 0.45 || isTdm())) { const k = weightedGun(afford); e.money -= WEAPONS[k].price; giveGun(e, k); }
    else {
      const side = BUY.filter(k => WEAPONS[k].cat === 'pistol' && WEAPONS[k].price > 0 && WEAPONS[k].price <= e.money - 1200);
      if (side.length && e.slots.side && e.slots.side.key === 'pistol' && rnd() < 0.5) { const k = pick(side); e.money -= WEAPONS[k].price; giveGun(e, k); }
    }
  }
  if (e.money >= GEAR.helmet.price + 400 && !(e.armor >= 100 && e.helmet)) { e.money -= e.armor >= 100 ? 350 : GEAR.helmet.price; e.armor = 100; e.helmet = true; }
  else if (e.armor < 50 && e.money >= GEAR.kevlar.price) { e.money -= GEAR.kevlar.price; e.armor = 100; }
  if (GM === 'defuse' && sideOf(e) === 'def' && !e.kit && e.money >= GEAR.kit.price + 300 && rnd() < 0.6) { e.money -= GEAR.kit.price; e.kit = true; }
  // utility: attackers favour smoke, flash and molotov to clear corners; defenders frags, molotovs to stall a push, flash
  if (e.money >= GEAR.hvyarmor.price + 3500 && !e.heavy && rnd() < 0.3) buyGear(e, 'hvyarmor');
  if (e.money >= GEAR.medkit.price + 600 && !e.medkit && rnd() < 0.35) buyGear(e, 'medkit');
  if (e.money >= GEAR.drone.price + 2500 && !e.drone && rnd() < (isTdm() ? 0.18 : 0.3)) buyGear(e, 'drone');
  const pref = sideOf(e) === 'atk' ? ['smoke', 'flash', 'stun', 'molotov', 'sensor', 'he', 'impact', 'decoy'] : ['molotov', 'he', 'sensor', 'flash', 'impact', 'smoke', 'stun', 'decoy'];
  for (const k of pref) if (!e.nades[k] && NADE_KEYS.reduce((n, q) => n + e.nades[q], 0) < 4 && e.money >= NADES[k].price + 200 && rnd() < (['stun', 'impact', 'sensor'].includes(k) ? 0.45 : 0.85) * diff.nade) { e.money -= NADES[k].price; e.nades[k] = 1; }
}
function checkRoundEnd() {
  if (isTdm() || (game.state !== 'live' && game.state !== 'planted')) return;
  const alive = (side) => ents.some(e => e.alive && sideOf(e) === side);
  const atkTeam = game.side.indexOf('atk'), defTeam = 1 - atkTeam;
  if (!alive('def')) return endRound(atkTeam, t('def_elim'));
  if (!alive('atk') && game.state !== 'planted') return endRound(defTeam, t('atk_elim'));
}
function endRound(winner, reason) {
  (window.__rounds ||= []).push({ r: game.round, winner, side: game.side[winner], reason, t: +(ROUND_TIME - game.roundT).toFixed(1), kills: game.feed.filter(f => !f.note).length });
  game.state = 'post'; game.postT = POST_TIME; game.winner = winner;
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'end', side: game.side[winner] });
  game.score[winner]++;
  const loser = 1 - winner;
  game.lossStreak[winner] = 0; game.lossStreak[loser] = Math.min(game.lossStreak[loser] + 1, 4);
  for (const e of ents) {
    if (e.team === winner) e.money += 3250;
    else e.money += 1400 + 500 * (game.lossStreak[loser] - 1) + (game.charge.state === 'planted' || game.charge.state === 'boom' ? 800 : 0);
    e.money = Math.min(16000, e.money); e.planting = e.defusing = false;
  }
  if (!SPECTATE) {
    const won = winner === me.team;
    if (won) SK.earn('round');
    (won ? sfx.roundWin : sfx.roundLose)();
    showMsg(won ? t('round_won') : t('round_lost'), reason, POST_TIME, won ? '#7fe08a' : '#ff6a55');
  }
}
function afterPost() {
  if (game.score[0] >= WIN_ROUNDS || game.score[1] >= WIN_ROUNDS) {
    if (SPECTATE) { window.__matchOver = (window.__matchOver || 0) + 1; if (MODE === 'attract') { newMatch(Q.get('level') || 'hard'); return; } game.state = 'over'; return; }
    SK.earn('match'); if (game.score[me.team] > game.score[1 - me.team]) SK.earn('win');
    matchRewards(game.score[me.team] > game.score[1 - me.team]);
    game.lastEarn = SK.takeMatchEarnings(); CAREER.record({ kills: me.kills, deaths: me.deaths, win: game.score[me.team] > game.score[1 - me.team], mode: GM, map: MAPCFG.id }); rankReward();
    game.state = 'over'; showEnd(); return;
  }
  if (game.round === HALF) {
    game.side.reverse();
    for (const e of ents) { e.money = 800; e.armor = 0; e.helmet = false; e.kit = false; e.alive = false; }
    if (!SPECTATE) showMsg(t('halftime'), t('sides'), 3, '#ffd36a');
  }
  startRound();
}

// ---------- bots ----------
function botUpdate(b, dt) {
  if (!b.alive) return;
  const w = WEAPONS[b.gun.key], g0 = gy(b);
  const eye = new THREE.Vector3(b.x, 1.64 + g0, b.z);
  b.think -= dt;
  if (b.think <= 0) { // perception at ~8-10Hz
    b.think = (diff === DIFF.elite ? 0.09 : 0.12) + rnd() * 0.04;
    let best = null, bd = 1e9;
    for (const o of enemiesOf(b)) {
      const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz);
      if (d > 80) continue;
      const a = Math.abs(angDiff(b.yaw, yawTo(dx, dz)));
      if (a > diff.fov && d > 4) continue;
      const oy = eyeY(o);
      const ox = o.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld() : null;
      const head = new THREE.Vector3(ox ? ox.x : o.x, oy, ox ? ox.z : o.z), chest = new THREE.Vector3(o.x, 1.15 + gy(o), o.z);
      if (((MAP.lineClear(eye, head) && !smokeBlocks(eye, head)) || (MAP.lineClear(eye, chest) && !smokeBlocks(eye, chest))) && d < bd) { best = o; bd = d; }
    }
    if (b.blind > 0.5) best = null;
    if (best !== b.target) { b.target = best; b.seeT = best && diff.trade && game.intel[b.team] && game.t - game.intel[b.team].t < 1.5 && Math.hypot(game.intel[b.team].x - best.x, game.intel[b.team].z - best.z) < 4 ? diff.react * 0.5 : 0; }   // a called-out enemy is pre-aimed
    botNades(b);
    if (best) { b.lastSeen = { x: best.x, z: best.z, t: game.t }; game.intel[b.team] = { x: best.x, z: best.z, t: game.t }; if (me && b.team === me.team && !SPECTATE && game.t > (b.pingCd || 0) && rnd() < 0.55) { b.pingCd = game.t + 9; addPing(b, best.x, best.z, true); } }
  }
  b.cd -= dt; b.recoil = Math.max(0, b.recoil - dt * 0.12); b.swing = Math.max(0, b.swing - dt * 3); if (b.pin > 0) b.pin -= dt;
  if (b.reload > 0) { b.reload -= dt; if (b.reload <= 0) { const need = w.mag - b.gun.mag, take = Math.min(need, b.gun.reserve); b.gun.mag += take; b.gun.reserve -= take; } }

  let moveTo = null, speed = 4.4 * w.speed * (GM === 'defuse' && sideOf(b) === 'atk' && !game.execute ? 0.7 : 1) * (b.blind > 0.5 ? 0.35 : 1) * (b.pin > 0 ? 0.15 : 1) * (inFire(b.x, b.z) ? 1.25 : 1);
  const t = b.target && b.target.alive ? b.target : null;
  updateWeaponState(b, dt, !!t && b.seeT > diff.react * 0.5);
  if (t) {
    b.seeT += dt;
    const oy = eyeY(t), aimHead = (b.aimHead ??= rnd() < diff.head);
    const tx = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().x : t.x, tz = t.isPlayer && !SPECTATE && renderer.xr.isPresenting ? camWorld().z : t.z;
    const ay = aimHead ? oy : 1.15 + gy(t);
    const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz);
    let wantPitch = Math.atan2(ay - eye.y, dist);
    if (w.proj && w.proj.g !== undefined) wantPitch += Math.atan2(0.5 * G * w.proj.g * (dist / w.proj.v) ** 2, dist);   // lead the drop of bolts and nails
    if (w.proj && w.proj.r) wantPitch = Math.atan2(gy(t) + 0.2 - eye.y, dist);   // launchers: aim at the feet for splash
    const rattle = (b.supp || 0) * 0.5 + (b.flinch || 0);
    const wantYaw = yawTo(dx, dz) + (rattle > 0.05 ? Math.sin(game.t * 23 + b.x) * 0.06 * rattle : 0), dy = angDiff(b.yaw, wantYaw), dp = wantPitch + (rattle > 0.05 ? Math.cos(game.t * 19 + b.z) * 0.05 * rattle : 0) - b.pitch, step = diff.turn * dt * (1 - 0.45 * (b.supp || 0));
    b.yaw += clamp(dy, -step, step); b.pitch += clamp(dp, -step, step);
    // movement in a duel: counter-strafe, close in with short-range guns, back off with launchers
    b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = rr(0.35, 1.1); b.strafe = rnd() < 0.5 ? -1 : (rnd() < 0.3 ? 0 : 1); }
    const sniperish = w.cat === 'sniper';
    if (!sniperish && b.strafe) { const sx = Math.cos(b.yaw) * b.strafe, sz = -Math.sin(b.yaw) * b.strafe; moveTo = { x: b.x + sx, z: b.z + sz }; speed *= 0.45; }
    if (w.melee && dist > w.melee.reach * 0.7) { moveTo = { x: tx, z: tz }; speed = 4.8 * w.speed; }
    else if ((w.range || (w.flame && w.flame.range)) && dist > (w.range || w.flame.range) * 0.75) { moveTo = { x: tx, z: tz }; speed *= 1.8; }
    else if (w.pellets && dist > 11) { moveTo = { x: tx, z: tz }; speed *= 1.4; }
    else if (w.proj && w.proj.r && dist < w.proj.r + 1) { moveTo = { x: b.x - dx / dist * 2, z: b.z - dz / dist * 2 }; }
    if (b.gun.mag === 0 && !w.melee) startReload(b);
    if (((b.supp || 0) > 0.75 || b.reload > 0) && !w.melee && dist > 6) { const ux = -dx / dist, uz = -dz / dist; moveTo = { x: b.x + ux * 2 + uz * b.strafe, z: b.z + uz * 2 - ux * b.strafe }; speed *= 1.1; }   // pinned or reloading: give ground toward cover
    const aligned = Math.abs(dy) < (w.melee ? 0.4 : 0.05) && Math.abs(dp) < (w.melee ? 0.6 : 0.05);
    const inRange = !(w.melee && dist > w.melee.reach) && !(w.range && dist > w.range) && !(w.flame && dist > w.flame.range) && !(w.proj && w.proj.r && dist < w.proj.r * 0.8);
    if (b.seeT > diff.react && aligned && b.reload <= 0 && inRange) {
      if (b.burstPause > 0) b.burstPause -= dt;
      else if (b.cd <= 0) {
        if (fire(b, eye, dirFrom(b.yaw, b.pitch))) {
          if (!w.auto && !w.burst && !w.melee) b.cd += w.rate * rr(0.5, 1.2);
          if (w.auto && !w.beam && !w.flame && ++b.burst >= (dist > 20 ? 3 : dist > 10 ? 5 : 8)) { b.burst = 0; b.burstPause = rr(0.12, 0.3) * (diff === DIFF.elite ? 0.6 : 1); b.aimHead = undefined; }
        }
      }
    }
  } else {
    b.aimHead = undefined;
    if (b.gun.mag < w.mag * 0.4 && !w.melee) startReload(b);
    moveTo = botGoal(b);
    if (GM === 'defuse') {
      const anchor = sideOf(b) === 'def' && b.hold && game.charge.state !== 'planted' ? { x: b.hold[0], z: b.hold[1] } : { x: b.x, z: b.z };
      if (b.lastSeen && Math.hypot(b.lastSeen.x - anchor.x, b.lastSeen.z - anchor.z) > (sideOf(b) === 'def' ? 11 : 16)) b.lastSeen = null;
    } else if (b.lastSeen && game.t - b.lastSeen.t > 7) b.lastSeen = null;
    if (b.lastSeen && game.t - b.lastSeen.t < 5 && !(b.planting || b.defusing)) {
      moveTo = { x: b.lastSeen.x, z: b.lastSeen.z }; speed *= 0.8;
      if (Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z) < 1.5) b.lastSeen = null;
    }
    if (b.yawHint !== undefined) { b.yaw += clamp(angDiff(b.yaw, b.yawHint), -7 * dt, 7 * dt); if (Math.abs(angDiff(b.yaw, b.yawHint)) < 0.05) b.yawHint = undefined; }
    else if (diff.trade && game.intel[b.team] && game.t - game.intel[b.team].t < 3 && !b.path?.length) b.yaw += clamp(angDiff(b.yaw, yawTo(game.intel[b.team].x - b.x, game.intel[b.team].z - b.z)), -4 * dt, 4 * dt);   // pre-aim the called-out angle
    b.pitch *= 0.9;
  }
  // a burning floor is left at once, unless planting / defusing
  if (inFire(b.x, b.z) && !(b.planting || b.defusing)) { const f = nearestFire(b.x, b.z); if (f) { const dx = b.x - f.x, dz = b.z - f.z, d = Math.hypot(dx, dz) || 1; moveTo = { x: b.x + dx / d * 3, z: b.z + dz / d * 3 }; } }
  // plant / defuse actions
  const ch = game.charge;
  b.planting = false; b.defusing = false;
  if (GM === 'defuse' && sideOf(b) === 'atk' && ch.state === 'carried' && ch.carrier === b && !t) {
    const s = MAP.SITES[game.site];
    if (Math.hypot(b.x - s.x, b.z - s.z) < s.r * 0.7) { moveTo = null; b.planting = true; b.plantT += dt; if (b.plantT >= PLANT_TIME) plantCharge(b); }
    else b.plantT = 0;
  }
  if (GM === 'defuse' && sideOf(b) === 'def' && ch.state === 'planted' && !t && Math.hypot(b.x - ch.x, b.z - ch.z) < 1.3) { moveTo = null; b.defusing = true; b.defuseT += dt; if (b.defuseT >= (b.kit ? KIT_DEFUSE : DEFUSE_TIME)) defuse(b); }
  else b.defuseT = 0;

  b.vx = 0; b.vz = 0;
  if (moveTo) {
    if (t) stepToward(b, moveTo.x, moveTo.z, speed, dt);
    else followPath(b, moveTo.x, moveTo.z, speed, dt);
  }
  animateSoldier(b, dt);
}
function nearestTo(p, f) { let best = null, bd = 1e9; for (const e of ents) if (e.alive && f(e)) { const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } } return best; }
function botGoal(b) {
  if (b.pingGoal && game.t - b.pingGoal.t < 12 && !(GM === 'defuse' && sideOf(b) === 'def' && game.charge.state === 'planted')) { if (Math.hypot(b.pingGoal.x - b.x, b.pingGoal.z - b.z) > 2.2) return { x: b.pingGoal.x + b.offset[0] * 0.5, z: b.pingGoal.z + b.offset[1] * 0.5 }; b.pingGoal = null; }
  if (GM === 'dom') { const g = domGoal(b); if (g) return g; }
  if (GM === 'exfil') { const g = exfilGoal(b); if (g) return g; }
  if (GM !== 'defuse') {   // elimination / deathmatch: hold a spot, then hunt where the team last saw someone, then sweep the nearest enemy
    const elapsed = (isTdm() ? 0 : ROUND_TIME - game.roundT);
    const mine = ents.filter(e => e.alive && e.team === b.team).length, theirs = ents.filter(e => e.alive && e.team !== b.team).length;
    if (isTdm() || elapsed > 25 || mine > theirs || b.hunt) {
      b.hunt = true;
      const it = game.intel[b.team];
      if (it && game.t - it.t < 8) return { x: it.x + b.offset[0], z: it.z + b.offset[1] };
      if (isTdm() || elapsed > 40) { const o = nearestTo(b, q => q.team !== b.team); if (o) return { x: o.x + b.offset[0] * 2, z: o.z + b.offset[1] * 2 }; }
    }
    if (b.hold && Math.hypot(b.hold[0] - b.x, b.hold[1] - b.z) < 1.2 && rnd() < 0.004) b.hold = pick(MAP.HOLDLIST);
    if (b.hold) return { x: b.hold[0], z: b.hold[1] };
    return { x: b.offset[0] * 3, z: b.offset[1] * 3 };
  }
  const ch = game.charge, s = MAP.SITES[game.site];
  if (sideOf(b) === 'atk') {
    if (ch.state === 'dropped') { // closest attacker fetches it
      const fetcher = ents.filter(e => e.alive && sideOf(e) === 'atk' && !e.isPlayer).sort((p, q) => Math.hypot(p.x - ch.x, p.z - ch.z) - Math.hypot(q.x - ch.x, q.z - ch.z))[0];
      if (fetcher === b) return { x: ch.x, z: ch.z };
    }
    if (ch.state === 'planted') { const ps = MAP.HOLDS[ch.site]; const h = ps[ents.indexOf(b) % ps.length]; return { x: (h[0] + ch.x) / 2, z: (h[1] + ch.z) / 2 }; }
    if (!game.execute && b.stage) return { x: b.stage[0] + b.offset[0] * 0.5, z: b.stage[1] + b.offset[1] * 0.5 };
    if (ch.carrier === b) return { x: s.x, z: s.z };
    return { x: s.x + b.offset[0] * 2, z: s.z + b.offset[1] * 2 };
  }
  if (ch.state === 'planted') return { x: ch.x, z: ch.z };
  // hard bots rotate toward a site the team has seen attackers near
  const it = game.intel[b.team];
  if (diff.trade && it && game.t - it.t < 6) {
    const near = Object.entries(MAP.SITES).sort((p, q) => Math.hypot(p[1].x - it.x, p[1].z - it.z) - Math.hypot(q[1].x - it.x, q[1].z - it.z))[0];
    if (near && Math.hypot(near[1].x - it.x, near[1].z - it.z) < 16 && ents.indexOf(b) % 2 === 0) { const h = MAP.HOLDS[near[0]][ents.indexOf(b) % MAP.HOLDS[near[0]].length]; return { x: h[0], z: h[1] }; }
  }
  if (b.hold) return { x: b.hold[0], z: b.hold[1] };
  return { x: s.x, z: s.z };
}
function followPath(b, tx, tz, speed, dt) {
  b.repath -= dt;
  if (!b.path || b.repath <= 0 || !b.goal || Math.hypot(b.goal.x - tx, b.goal.z - tz) > 2) {
    b.path = MAP.findPath(b.x, b.z, tx, tz); b.pi = 0; b.goal = { x: tx, z: tz }; b.repath = rr(2, 3.5);
  }
  let p = b.path[b.pi];
  while (p && Math.hypot(p.x - b.x, p.z - b.z) < 0.5) p = b.path[++b.pi];
  if (!p) return;
  if (b.pi === b.path.length - 1 && Math.hypot(p.x - b.x, p.z - b.z) < 0.8) return;
  stepToward(b, p.x, p.z, speed, dt);
  b.yaw += clamp(angDiff(b.yaw, yawTo(p.x - b.x, p.z - b.z)), -5 * dt, 5 * dt);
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
const _e3 = new THREE.Euler(), _q3 = new THREE.Quaternion();
function boneE(bone, x, y = 0, z = 0) { if (!bone) return; bone.quaternion.copy(bone.userData.rest || bone.quaternion); bone.quaternion.multiply(_q3.setFromEuler(_e3.set(x, y, z))); }
function animateSoldier(b, dt) {
  const m = b.mesh; if (!m) return;
  const g0 = gy(b); m.position.set(b.x, g0, b.z); m.rotation.set(0, b.yaw, 0);
  const sp = Math.hypot(b.vx, b.vz);
  // gait relative to facing: forward, backward and strafing steps look different
  const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), fwd = sp > 0.1 ? (b.vx * fx + b.vz * fz) / sp : 1, side = sp > 0.1 ? (b.vx * -fz + b.vz * fx) / sp : 0;
  b.walkPh += dt * sp * 2.3 * (fwd < -0.3 ? -1 : 1);
  b.breathT = (b.breathT || rnd() * 9) + dt;
  const amt = Math.min(sp / 4, 1), run = Math.max(0, Math.min(1, (sp - 3) / 2)), ph = b.walkPh, s1 = Math.sin(ph);
  const P = b.parts, low = b.planting || b.defusing;
  if (b.flinch > 0) { b.flinch = Math.max(0, b.flinch - dt * 3.2); m.rotation.x = -b.flinch * 0.16; m.rotation.z = Math.sin(b.walkPh * 3 + b.x) * b.flinch * 0.08; }
  if (b.supp > 0) b.supp = Math.max(0, b.supp - dt * 0.45);
  if (m.userData.rigged) {
    const K = window.__boneSign || 1, fa = Math.abs(fwd) * 0.62 + 0.18, la = Math.abs(side);
    if (low) {
      boneE(P.legL, K * 1.25, 0, 0); boneE(P.legR, K * 0.2, 0, 0); boneE(P.shinL, -K * 1.5); boneE(P.shinR, -K * 1.9);   // kneel on one knee
      boneE(P.hips, 0); boneE(P.torso, K * 0.35); boneE(P.head, K * 0.3);
      m.position.y = g0 - 0.36;
    } else {
      const sw = s1 * amt * fa, splay = side * Math.cos(ph) * amt * 0.22;
      boneE(P.legL, K * sw, 0, splay); boneE(P.legR, -K * sw, 0, -splay);
      const kneeBase = 0.12 + run * 0.1;   // athletic stance: knees never locked
      boneE(P.shinL, -K * (kneeBase + Math.max(0, -s1) * amt * (0.75 + run * 0.5)));
      boneE(P.shinR, -K * (kneeBase + Math.max(0, s1) * amt * (0.75 + run * 0.5)));
      const breathe = Math.sin(b.breathT * 1.6) * 0.012 * (1 - amt);
      boneE(P.hips, 0, 0.09 * s1 * amt * fa, 0.05 * la * Math.sin(ph * 2) * amt);
      boneE(P.torso, -K * (b.pitch * 0.6) + K * (0.06 * amt + run * 0.08) + breathe, -0.07 * s1 * amt * fa, 0);
      boneE(P.head, -K * b.pitch * 0.4 - K * 0.04 * amt);
      m.position.y = g0 - kneeBase * 0.06 + Math.abs(Math.cos(ph)) * 0.03 * amt;
    }
    // reload: support hand drops to the mag pouch and back
    const W = WEAPONS[b.gun.key], rl = b.reload > 0 && W ? Math.sin(Math.min(1, (W.reload - b.reload) / W.reload) * Math.PI) : 0;
    if (P.armL) boneE(P.armL, -K * rl * 0.5, 0, 0); if (P.foreL) boneE(P.foreL, -K * rl * 0.9);
    if (P.armR) boneE(P.armR, K * (b.recoil || 0) * 1.5);
  } else {
    const sw = s1 * amt * 0.55;
    if (P.legL) { P.legL.rotation.x = sw; P.legR.rotation.x = -sw; }
    if (P.torso) P.torso.rotation.x = b.pitch * 0.5;
    if (P.head) P.head.rotation.x = b.pitch * 0.5;
    if (P.armR) { P.armR.rotation.set(1.2 + b.pitch * 0.5, 0, 0.12); P.armL.rotation.set(1.35 + b.pitch * 0.5, 0, 0.62); }
    if (P.hips) P.hips.position.y = low ? 0.6 : 0.92 + Math.abs(Math.sin(b.walkPh)) * 0.03 * amt;
  }
  if (b.gunMesh) b.gunMesh.rotation.x = b.swing > 0 ? -Math.sin((1 - b.swing) * Math.PI) * 1.6 : -b.recoil * 4;   // axe swing / recoil kick
  b.stepT -= dt * sp;
  if (b.stepT <= 0 && sp > 2) { b.stepT = 1.6; if (!SPECTATE && Math.hypot(b.x - me.x, b.z - me.z) < 34) sfx.step({ x: b.x, z: b.z }, floorSurf(), Math.min(1.4, sp / 3.5)); }
}
const _fallAx = new THREE.Vector3(), _qy = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function animateDeath(e, dt) {
  if (!e.mesh || e.dieT === undefined) return;
  e.dieT += dt;
  const t = e.dieT, P = e.parts, K = window.__boneSign || 1;
  const buckle = Math.min(t / 0.22, 1), fall = Math.max(0, Math.min((t - 0.1) / 0.5, 1)), ease = fall * fall * (3 - 2 * fall);
  // knees give out first, then the body topples away from the shot, arms go limp
  if (e.mesh.userData.rigged) {
    boneE(P.legL, K * 0.5 * buckle, 0, 0); boneE(P.legR, K * 0.3 * buckle); boneE(P.shinL, -K * 1.2 * buckle); boneE(P.shinR, -K * 0.9 * buckle);
    boneE(P.torso, K * (0.35 * buckle - 0.5 * ease), 0.3 * e.dieDir * ease); boneE(P.head, -K * 0.5 * ease, 0.4 * e.dieDir * ease);
    boneE(P.armL, K * 0.9 * ease, 0, 0.4 * ease); boneE(P.armR, K * 0.6 * ease); boneE(P.foreL, 0); boneE(P.foreR, 0);
  }
  const d = e.dieV || dirFrom(e.yaw + Math.PI, 0);
  _fallAx.set(d.z, 0, -d.x).normalize();
  _qy.setFromAxisAngle(_up, e.yaw); _qf.setFromAxisAngle(_fallAx, ease * 1.48);
  e.mesh.quaternion.copy(_qf).multiply(_qy);
  if (!e.dieP) e.dieP = new THREE.Vector3(e.mesh.position.x, gy(e), e.mesh.position.z);
  const slide = Math.min(t / 0.6, 1);
  e.mesh.position.set(e.dieP.x + d.x * 0.5 * slide, e.dieP.y - 0.25 * buckle * (1 - ease) + 0.04 * ease, e.dieP.z + d.z * 0.5 * slide);
  if (t > 8) e.mesh.visible = false;
}


// ---------- arena loading (in-session: the headset never leaves VR between maps) ----------
let mapRoot = [], hdrCache = {}, loadingMap = null;
async function loadMap(id) {
  const cfg = MAP_BY_ID[id] || MAPS[0];
  if (MAPCFG && MAPCFG.id === cfg.id && MAP) return;
  if (loadingMap) await loadingMap;
  loadingMap = (async () => {
    showLoading(true, cfg);
    for (const o of mapRoot) { scene.remove(o); o.traverse?.(c => { c.geometry?.dispose?.(); }); }
    mapRoot = [];
    const mod = await import(`./maps/${cfg.id}.js`);
    const N = normalise(mod);
    { const over = { SPAWNS: N.SPAWN, SITES: N.SITE || {}, HOLDS: N.HOLD, STAGES: N.STAGE, SMOKES: N.SMOKE, HOLDLIST: N.HOLDLIST }; MAP = new Proxy(over, { get: (o, k) => (k in o ? o[k] : mod[k]), has: (o, k) => k in o || k in mod }); }
    if (mod.DOOR_STATE) { for (const d of Object.values(mod.DOOR_STATE)) { d.open = 1; d.target = 1; } mod.refreshDoors?.(); }   // every door stands open in a firefight
    MAPCFG = cfg;
    const base = mapAssetBase(cfg.id);
    scene.fog.color.set(cfg.fogC ?? cfg.fog[0]); scene.fog.near = cfg.fog[1]; scene.fog.far = cfg.fog[2];
    renderer.toneMappingExposure = cfg.exp;
    const procSky = cfg.sky && cfg.sky !== 'hdr' && cfg.sky !== 'none';
    sky.visible = procSky; scene.background = null; if (procSky) applySky(cfg, cfg.fogC ?? cfg.fog[0]);
    if (cfg.hdr) {
      try {
        const key = base + cfg.hdr;
        if (!hdrCache[key]) { const hdr = await new RGBELoader().loadAsync(key); hdr.mapping = THREE.EquirectangularReflectionMapping; hdrCache[key] = { hdr, env: pmrem.fromEquirectangular(hdr).texture }; }
        scene.environment = hdrCache[key].env; if (!procSky) scene.background = hdrCache[key].hdr;
        scene.backgroundRotation.y = cfg.rot; scene.environmentRotation.y = cfg.rot;
      } catch (e) { console.warn('hdr sky unavailable', e); sky.visible = true; applySky(cfg, cfg.fogC ?? cfg.fog[0]); scene.environment = baseEnv; }
    } else { scene.environment = baseEnv; if (!procSky) scene.background = new THREE.Color(cfg.fog[0]); }
    const before = new Set(scene.children);
    const lighting = await mod.loadBaked(scene, base);
    if (lighting) {
      const sd = new THREE.Vector3(...(lighting.sun_game || [0.4, 0.8, 0.3])).normalize(); skyU.sun.value.copy(sd);
      sunLight.position.copy(sd).multiplyScalar(50); sunLight.color.set(0xffdcb4); sunLight.intensity = cfg.hdr ? 2.0 : 0.6;
      hemi.intensity = 0.35;
    } else { mod.buildMap(scene); hemi.intensity = 1.25; }
    for (const o of scene.children) if (!before.has(o)) mapRoot.push(o);
    try { const F = enhanceFoliage(mapRoot.slice(), scene, { lowSpec: QUEST, budget: QUEST ? 7000 : 16000 }); for (const f of F) mapRoot.push(f); if (CAPTURE) window.__fol = F.map(f => ({ n: f.name, c: f.count, s: f.boundingSphere.center.toArray().map(v => +v.toFixed(1)), r: +f.boundingSphere.radius.toFixed(1) })); } catch (e) { console.warn('foliage', e); }
    showLoading(false);
  })();
  await loadingMap; loadingMap = null;
}

// ---------- charge ----------
const chargeMesh = makeCharge(); scene.add(chargeMesh);
const chargeLight = new THREE.PointLight(0xff3020, 0, 4, 2); chargeMesh.add(chargeLight); chargeLight.position.y = 0.25;
function plantCharge(e) {
  const ch = game.charge; ch.state = 'planted'; ch.carrier = null; ch.x = e.x; ch.z = e.z; ch.fuse = FUSE_TIME; ch.beepT = 0;
  ch.site = Object.keys(MAP.SITES).sort((p, q) => Math.hypot(e.x - MAP.SITES[p].x, e.z - MAP.SITES[p].z) - Math.hypot(e.x - MAP.SITES[q].x, e.z - MAP.SITES[q].z))[0];
  game.state = 'planted'; e.plantT = 0; sfx.plant();
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'plant', site: ch.site });
  e.money += 300;
  if (e.isPlayer && !SPECTATE) { SK.earn('objective'); MIS.event('plant'); }
  if (!SPECTATE) showMsg(t('planted'), `${ch.site} · ${FUSE_TIME}s`, 2.5, '#ffb347');
}
function defuse(e) {
  game.charge.state = 'defused'; e.defuseT = 0;
  if (e.isPlayer && !SPECTATE) { SK.earn('objective'); MIS.event('defuse'); }
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'defuse' });
  endRound(e.team, t('defused'));
}
function updateCharge(dt) {
  const ch = game.charge;
  if (ch.state === 'carried' && ch.carrier) {
    const c = ch.carrier;
    if (c.mesh && c.parts.torso) { chargeMesh.visible = true; c.parts.torso.updateWorldMatrix(true, false); chargeMesh.position.copy(new THREE.Vector3(0, 0.35, 0.2).applyMatrix4(c.parts.torso.matrixWorld)); chargeMesh.rotation.set(0, c.yaw, 0); }
    else chargeMesh.visible = false;
  } else if (ch.state === 'dropped' || ch.state === 'planted' || ch.state === 'defused') {
    chargeMesh.visible = true; chargeMesh.position.set(ch.x, gyx(ch.x) + 0.01, ch.z); chargeMesh.rotation.set(0, 0.6, 0);
    if (ch.state === 'dropped') for (const e of ents) if (e.alive && sideOf(e) === 'atk' && Math.hypot(e.x - ch.x, e.z - ch.z) < 1) { ch.state = 'carried'; ch.carrier = e; if (e === me) showMsg('', t('carry'), 2, '#ffb347'); break; }
  } else chargeMesh.visible = false;
  chargeLight.intensity = 0;
  if (ch.state === 'planted') {
    ch.fuse -= dt; ch.beepT -= dt;
    const interval = clamp(ch.fuse / FUSE_TIME, 0.08, 1) * 1.1;
    if (ch.beepT <= 0) { ch.beepT = interval; if (!SPECTATE) sfx.beep({ x: ch.x, z: ch.z }); ch.flash = 0.12; }
    ch.flash = (ch.flash || 0) - dt; chargeLight.intensity = ch.flash > 0 ? 8 : 0;
    if (ch.fuse <= 0) detonate();
  }
}
function detonate() {
  const ch = game.charge; ch.state = 'boom';
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'boom', d: +camWorld().distanceTo(new THREE.Vector3(ch.x, 1, ch.z)).toFixed(1) });
  const p = new THREE.Vector3(ch.x, 1, ch.z);
  puff(TEX_FLASH, p, 6, 1.2, 3, true); puff(TEX_DUST, p, 8, 3, 2); puff(TEX_FIRE, p.clone().setY(1.6), 5, 0.8, 2.5, true); puff(TEX_DARK, p.clone().setY(3), 7, 5, 2.2, false, new THREE.Vector3(0, 1.6, 0));
  shockwave(p, 16); muzzleLight.color.set(0xffa050); muzzleLight.position.copy(p).setY(2); muzzleLight.intensity = 120;
  sfx.boom(SPECTATE ? null : { x: ch.x, z: ch.z }); shake = 1;
  const atkTeam = game.side.indexOf('atk');
  for (const e of ents) if (e.alive) { const d = Math.hypot(e.x - ch.x, e.z - ch.z); if (d < 14) { e.hp -= 130 * (1 - d / 14) ** 1.3; if (e.hp <= 0) { e.hp = 0; e.alive = false; if (e.mesh) { e.dieT = 0; e.dieDir = 1; } } } }
  endRound(atkTeam, t('detonated'));
}

// ---------- grenades ----------
const projs = [], smokes = [], _smCam = new THREE.Vector3();
const G = 9.8;
function clearNades() {
  clearDrones();
  for (const f of fires) { for (const sp of f.sprites) scene.remove(sp); scene.remove(f.light); scene.remove(f.decal); } fires.length = 0; decoys.length = 0;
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
  projs.push({ type, born: game.t, p: origin.clone(), v: vel.clone(), t: NADES[type].fuse, owner: e, mesh, spin: new THREE.Vector3(rr(-9, 9), rr(-9, 9), rr(-9, 9)) });
  if (e === viewOwner() || !SPECTATE) sfx.click();
  if (e === me && !SPECTATE && GM !== 'range') MIS.event('nade');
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
    const L = waterL();
    if (!hit && p.y < L && wet(p.x) > 0.05) {   // into the water: a splash, and it is gone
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
  muzzleLight.color.set(0xffb060); muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = big ? 55 : 30; shockwave(p, w.proj.r * 1.2);
  sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); if (!SPECTATE && camD < 9) sfx.deafen(clamp(1 - camD / 9, 0, 1)); shake = Math.max(shake, clamp(1 - camD / 16, 0, 0.5));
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
      if (NADES[pr.type].impact && (insideBox(nx, ny, nz) || ny < gyx(p.x) + 0.06) && game.t - pr.born > 0.05) { pr.t = 0; break; }
      if (insideBox(nx, p.y, p.z)) { v.x *= -0.45; v.z *= 0.8; } else p.x = nx;
      if (insideBox(p.x, p.y, nz)) { v.z *= -0.45; v.x *= 0.8; } else p.z = nz;
      const fl = gyx(p.x) + 0.05;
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
  const p = pr.p.clone(); p.y = Math.max(p.y, gyx(p.x) + 0.15);
  const camD = +camWorld().distanceTo(p).toFixed(1);
  if (pr.type === 'he' || pr.type === 'impact') {
    const R = pr.type === 'impact' ? 5 : 6.5, D = pr.type === 'impact' ? 88 : 98;
    puff(TEX_FLASH, p.clone().setY(p.y + 0.4), 2.6, 0.35, 2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.6), 3.4, 1.6, 1.8); puff(TEX_DUST, p.clone().setY(p.y + 1.2), 2.4, 2.2, 2.2);
    muzzleLight.color.set(0xffb060); muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = 40; shockwave(p, 7); puff(TEX_FIRE, p.clone().setY(p.y + 0.5), 1.6, 0.25, 1.6, true); puff(TEX_DARK, p.clone().setY(p.y + 1), 2.2, 2.6, 2, false, new THREE.Vector3(0, 0.8, 0));
    sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); if (!SPECTATE && camD < 9) sfx.deafen(clamp(1 - camD / 9, 0, 1)); shake = Math.max(shake, clamp(1 - camD / 18, 0, 0.6));
    if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'frag', d: camD });
    const top = p.clone().setY(p.y + 0.35);
    for (const e of ents) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > R) continue;
      if (!MAP.lineClear(top, new THREE.Vector3(e.x, 1.1, e.z)) && !MAP.lineClear(top, new THREE.Vector3(e.x, 0.4, e.z))) continue;
      if (e.team === pr.owner.team) continue;   // no friendly fire
      const dmg = D * Math.pow(1 - d / R, 1.25);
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
      e.blind = Math.max(e.blind, 3.4 * k * (e === me && nvOn ? 1.6 : 1));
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
    for (const f of fires) if (Math.hypot(f.x - p.x, f.z - p.z) < f.R + 1.5) f.age = Math.max(f.age, f.life - 0.6);
  } else if (pr.type === 'molotov') {
    startFire(p, pr.owner);
  } else if (pr.type === 'stun') {
    // concussion: no damage; everyone caught nearby staggers, slows and can't hold a steady aim for a few seconds
    puff(TEX_FLASH, p.clone().setY(p.y + 0.3), 1.8, 0.2, 1.2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.5), 2.6, 1.2, 1.6); shockwave(p, 9);
    sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); if (!SPECTATE && camD < 9) sfx.deafen(clamp(1 - camD / 9, 0, 1)); shake = Math.max(shake, clamp(1 - camD / 12, 0, 0.8));
    const top = p.clone().setY(p.y + 0.35);
    for (const e of ents) {
      if (!e.alive) continue; const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > 9) continue;
      if (!MAP.lineClear(top, new THREE.Vector3(e.x, 1.2, e.z))) continue;
      e.stun = Math.max(e.stun || 0, 1.5 + 3 * (1 - d / 9)); if (!e.isPlayer || SPECTATE) { e.seeT = 0; }
      if (e.isPlayer && !SPECTATE) { haptic('left', 0.7, 200); haptic('right', 0.7, 200); }
    }
  } else if (pr.type === 'sensor') {
    const m = makeNade('sensor'); m.position.copy(p); scene.add(m); sfx.click();
    sensors.push({ x: p.x, y: p.y, z: p.z, life: 10, t: 0.2, team: pr.owner.team, mesh: m });
  } else if (pr.type === 'decoy') {
    // a decoy plays the owner's gun from where it lands for a while; enemy bots hear it as a real fighter
    decoys.push({ x: p.x, z: p.z, life: 12, t: 0.3, owner: pr.owner, model: WEAPONS[pr.owner.gun.key].model, mesh: null });
    const m = makeNade('decoy'); m.position.copy(p); scene.add(m); decoys[decoys.length - 1].mesh = m;
  }
}
// ---------- fire (molotov) ----------
// A pool of burning fuel: damage over time inside, light flicker, rising flames and smoke; a smoke cloud put over it puts it out,
// and a smoke grenade landing in it extinguishes it at once.
const fires = [], decoys = [];
const FIRE_W = { name: 'Molotov', pen: 1, reward: 300 };
const fireDecalMat = new THREE.MeshBasicMaterial({ map: spriteTex([[0, 'rgba(20,14,10,.85)'], [0.7, 'rgba(30,20,14,.45)'], [1, 'rgba(30,20,14,0)']]), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
function startFire(p, owner) {
  for (const s of smokes) if (Math.hypot(s.x - p.x, s.z - p.z) < s.R) { sfx.extinguish({ x: p.x, z: p.z }); puff(TEX_SMOKE, p.clone().setY(p.y + 0.6), 1.6, 1.2, 1.5); return; }
  sfx.molotov(SPECTATE ? null : { x: p.x, z: p.z });
  puff(TEX_FLASH, p.clone().setY(p.y + 0.4), 1.8, 0.25, 2, true);
  const f = { x: p.x, z: p.z, y: Math.max(gyx(p.x), Math.min(p.y, 4)) , R: 2.9, age: 0, life: 7, owner, tick: 0, sprites: [], snd: 0 };
  f.light = new THREE.PointLight(0xff7a2a, 0, 9, 2); f.light.position.set(p.x, f.y + 0.8, p.z); scene.add(f.light);
  f.decal = new THREE.Mesh(new THREE.CircleGeometry(f.R * 1.05, 24).rotateX(-Math.PI / 2), fireDecalMat); f.decal.position.set(p.x, f.y + 0.02, p.z); scene.add(f.decal);
  for (let i = 0; i < 26; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_FIRE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * f.R * 0.95;
    sp.userData = { ox: Math.cos(a) * r, oz: Math.sin(a) * r, ph: rnd() * 6, sz: rr(0.45, 0.95), sp: rr(5, 9) };
    sp.position.set(p.x + sp.userData.ox, f.y + 0.3, p.z + sp.userData.oz); scene.add(sp); f.sprites.push(sp);
  }
  fires.push(f);
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'molotov', d: +camWorld().distanceTo(p).toFixed(1) });
}
const inFire = (x, z) => fires.some(f => f.age < f.life && Math.hypot(f.x - x, f.z - z) < f.R);
const nearestFire = (x, z) => fires.filter(f => Math.hypot(f.x - x, f.z - z) < f.R).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i]; f.age += dt;
    if (smokes.some(s => s.r > 1 && Math.hypot(s.x - f.x, s.z - f.z) < s.r + 0.5) && f.age < f.life - 0.6) { f.age = f.life - 0.6; sfx.extinguish({ x: f.x, z: f.z }); }
    const k = f.age < 0.4 ? f.age / 0.4 : f.age > f.life - 0.8 ? Math.max(0, (f.life - f.age) / 0.8) : 1;
    f.light.intensity = (9 + Math.sin(f.age * 23) * 2.5 + Math.sin(f.age * 9.7) * 2) * k;
    for (const sp of f.sprites) {
      const u = sp.userData, ph = (f.age * u.sp * 0.25 + u.ph) % 1;
      sp.position.set(f.x + u.ox + Math.sin(f.age * 3 + u.ph) * 0.08, f.y + 0.15 + ph * 1.3, f.z + u.oz);
      sp.scale.setScalar(u.sz * (1 - ph * 0.6) * k);
      sp.material.opacity = (1 - ph) * 0.95 * k;
    }
    if (rnd() < dt * 5 * k) puff(TEX_DARK, new THREE.Vector3(f.x + rr(-1, 1), f.y + 1.6, f.z + rr(-1, 1)), rr(0.9, 1.5), 2.2, 2.2, false, new THREE.Vector3(0, 1.1, 0));
    if ((f.snd -= dt) <= 0) { f.snd = 0.35; if (!SPECTATE) sfx.fire({ x: f.x, z: f.z }, k); }
    if ((f.tick -= dt) <= 0) {
      f.tick = 0.25;
      for (const e of ents) if (e.alive && Math.hypot(e.x - f.x, e.z - f.z) < f.R && Math.abs(gy(e) - f.y) < 1.5 && (e.team !== f.owner.team || e === f.owner)) damage(e, f.owner, 10 * k, 'legs', FIRE_W);
    }
    if (f.age >= f.life) { for (const sp of f.sprites) scene.remove(sp); scene.remove(f.light); f.decal.material === fireDecalMat && scene.remove(f.decal); fires.splice(i, 1); }
  }
  for (let i = decoys.length - 1; i >= 0; i--) {
    const d = decoys[i]; d.life -= dt; d.t -= dt;
    if (d.t <= 0) {
      const burst = 1 + Math.floor(rnd() * 3); d.t = rr(0.5, 1.6);
      for (let b = 0; b < burst; b++) setTimeout(() => sfx.shot(d.model, { x: d.x, z: d.z }), b * 110);
      for (const o of ents) if (o.alive && !o.isPlayer && o.team !== d.owner.team && Math.hypot(o.x - d.x, o.z - d.z) < diff.hear) o.lastSeen = { x: d.x, z: d.z, t: game.t };
    }
    if (d.life <= 0) { puff(TEX_FLASH, new THREE.Vector3(d.x, gyx(d.x) + 0.2, d.z), 0.8, 0.2, 2, true); sfx.frag({ x: d.x, z: d.z }); scene.remove(d.mesh); decoys.splice(i, 1); }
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
  const ch = game.charge;
  const toss = (type, tx, tz) => {
    const blocked = !MAP.lineClear(eye, new THREE.Vector3(tx, 1.2, tz));
    const th = blocked ? 0.95 : 0.6;
    b.yaw = yawTo(tx - b.x, tz - b.z);
    const o = eye.clone().add(dirFrom(b.yaw, 0).multiplyScalar(0.4));
    if (throwNade(b, type, o, lobVel(o, tx, tz, th))) { b.cd = 0.7; b.thrown[type] = true; return true; }
    return false;
  };
  if (rnd() > diff.nade) return;
  if (GM !== 'defuse') {   // elimination / deathmatch: punish the last seen position
    if (b.lastSeen && game.t - b.lastSeen.t < 3) {
      const d = Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z);
      if (b.nades.molotov && d > 6 && d < 20 && rnd() < 0.3) return toss('molotov', b.lastSeen.x, b.lastSeen.z);
      if (b.nades.he && d > 6 && d < 22 && rnd() < 0.3) return toss('he', b.lastSeen.x, b.lastSeen.z);
      if (b.nades.flash && d > 6 && d < 15 && rnd() < 0.25) return toss('flash', b.lastSeen.x, b.lastSeen.z);
      if (b.nades.impact && d > 5 && d < 18 && rnd() < 0.3) return toss('impact', b.lastSeen.x, b.lastSeen.z);
      if (b.nades.stun && d > 5 && d < 14 && rnd() < 0.25) return toss('stun', b.lastSeen.x, b.lastSeen.z);
    }
    if (b.nades.sensor && !b.lastSeen && rnd() < 0.04) { const o = dirFrom(b.yaw, 0); return toss('sensor', b.x + o.x * 9, b.z + o.z * 9); }
    if (b.nades.decoy && rnd() < 0.02) return toss('decoy', b.x + rr(-8, 8), b.z + rr(-8, 8));
    return;
  }
  if (side === 'atk' && b.nades.decoy && !game.execute && rnd() < 0.03) { const o = MAP.SITES[game.site === 'A' && MAP.SITES.B ? 'B' : 'A']; return toss('decoy', (o.x + b.x) / 2, (o.z + b.z) / 2); }   // fake the other site
  if (side === 'atk' && game.execute && game.state === 'live') {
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
    if (b.nades.molotov && ds < 16 && ds > 6 && rnd() < 0.45) { const h = pick(MAP.HOLDS[game.site]); return toss('molotov', h[0], h[1]); }   // burn a defender out of a corner
  }
  if (side === 'def' && b.lastSeen && game.t - b.lastSeen.t < 2.5) {
    const d = Math.hypot(b.lastSeen.x - b.x, b.lastSeen.z - b.z);
    if (b.nades.molotov && d > 6 && d < 20 && rnd() < 0.35) return toss('molotov', b.lastSeen.x, b.lastSeen.z);   // stall the push
    if (b.nades.he && d > 6 && d < 22 && rnd() < 0.35) return toss('he', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.flash && d > 6 && d < 15 && rnd() < 0.2) return toss('flash', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.impact && d > 5 && d < 18 && rnd() < 0.3) return toss('impact', b.lastSeen.x, b.lastSeen.z);
    if (b.nades.stun && d > 5 && d < 14 && rnd() < 0.3) return toss('stun', b.lastSeen.x, b.lastSeen.z);
  }
  if (side === 'def' && b.nades.sensor && game.state === 'live' && rnd() < 0.05) { const o = dirFrom(b.yaw, 0); return toss('sensor', b.x + o.x * 8, b.z + o.z * 8); }   // watch a lane
  if (side === 'atk' && game.execute && b.nades.stun && rnd() < 0.2) { const s = MAP.SITES[game.site]; return toss('stun', s.x + rr(-2, 2), s.z + rr(-2, 2)); }
  if (side === 'atk' && ch.state === 'planted' && b.nades.molotov && ents.some(e => e.alive && e.defusing)) return toss('molotov', ch.x, ch.z);   // deny the defuse
  if (side === 'def' && ch.state === 'planted' && b.nades.smoke) {
    const d = Math.hypot(ch.x - b.x, ch.z - b.z);
    if (d < 16 && d > 5) return toss('smoke', ch.x + rr(-1, 1), ch.z + rr(-1, 1));
  }
  if (side === 'atk' && ch.state === 'planted' && b.nades.he && rnd() < 0.15) {
    const d = Math.hypot(ch.x - b.x, ch.z - b.z);
    if (d > 6 && d < 18 && ents.some(e => e.alive && sideOf(e) === 'def' && Math.hypot(e.x - ch.x, e.z - ch.z) < 3)) return toss('he', ch.x, ch.z);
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
    if (src.handedness === 'left') { st.lx = ax[0]; st.ly = ax[1]; st.x = btn(4); st.y = btn(5); st.lt = btn(0); st.lgrip = btn(1); st.ls = btn(3); }
    else { st.rx = ax[0]; st.ry = ax[1]; st.trig = btn(0); st.grip = btn(1); st.a = btn(4); st.b = btn(5); st.rs = btn(3); }
  }
  return st;
}
const edge = (name, v) => { const was = prevBtn[name]; prevBtn[name] = v; return v && !was; };

// ---------- VR: physical magazine reload + body holsters ----------
// A drops the magazine; the left hand takes a fresh one from the belt / chest pouch (grip) and seats it in the magwell.
// Right grip at a holster: over the right shoulder = rifle, right hip = sidearm, left chest = knife, sternum = drone.
// Pump guns, beams, launchers, rails and spin-up guns keep the timed reload; Comfort > Physical reload turns it all off.
const MAGLESS = (w) => !!(w.melee || w.pellets || w.beam || w.proj || w.rail || w.spinup);
const vrMag = { out: false, held: null, drops: [], zone: null, pouch: false };
const magMat = new THREE.MeshStandardMaterial({ color: 0x1c1e21, roughness: 0.5, metalness: 0.45 }), magLip = new THREE.MeshStandardMaterial({ color: 0xb48c3c, roughness: 0.3, metalness: 0.85 });
function magMesh(w) {
  const g = new THREE.Group(), pistol = w.cls === 'pistol', h = pistol ? 0.1 : 0.15, d = pistol ? 0.03 : 0.055;
  const b = new THREE.Mesh(new THREE.BoxGeometry(pistol ? 0.022 : 0.026, h, d), magMat); b.rotation.x = pistol ? 0 : 0.2; g.add(b);
  const base = new THREE.Mesh(new THREE.BoxGeometry(pistol ? 0.026 : 0.03, 0.012, d + 0.008), magMat); base.position.set(0, -h / 2, pistol ? 0 : -0.014); g.add(base);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.01, d * 0.7), magLip); lip.position.set(0, h / 2 + 0.004, pistol ? 0 : 0.014); g.add(lip);
  return g;
}
function bodyRel(p) {   // a point relative to the head, in the body's frame (yaw only)
  const h = camWorld(), f = dirFrom(me.yaw, 0), x = p.x - h.x, y = p.y - h.y, z = p.z - h.z;
  return { up: y, fw: x * f.x + z * f.z, rt: -x * f.z + z * f.x };
}
function holsterZone(p) {
  const b = bodyRel(p), lo = COMFORT.seated ? 0.12 : 0;   // seated players sit lower relative to the belt
  if (b.up > -0.28 && b.fw < 0.04 && b.rt > -0.06) return 'prim';
  if (b.up < -0.42 + lo && b.rt > 0.07 && b.fw < 0.3) return 'side';
  if (b.up < -0.14 && b.up > -0.6 && b.rt < -0.06 && b.fw > -0.08 && b.fw < 0.34) return 'melee';
  if (b.up < -0.14 && b.up > -0.55 && Math.abs(b.rt) <= 0.06 && b.fw > -0.05 && b.fw < 0.24) return 'drone';
  return null;
}
function inPouch(p) { const b = bodyRel(p); return b.up < -0.18 && b.fw < 0.3 && Math.hypot(b.fw, b.rt) < 0.48; }
function magwell(w) {
  const pistol = w.cls === 'pistol' || w.cls === 'melee', v = new THREE.Vector3(0, pistol ? -0.075 : -0.08, pistol ? 0.01 : -0.1);
  return viewGun && viewGun.parent ? viewGun.localToWorld(v) : ctrl.right.localToWorld(v);
}
function vrMagReset() { if (vrMag.held) { vrMag.held.parent && vrMag.held.parent.remove(vrMag.held); vrMag.held = null; } vrMag.out = false; }
function ejectMag(w) {
  me.gun.reserve += me.gun.mag; me.gun.mag = 0; vrMag.out = true;   // the rounds left in it go back in the pouch
  const m = magMesh(w), p = magwell(w); m.position.copy(p); m.quaternion.copy(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); scene.add(m);
  vrMag.drops.push({ m, vy: -0.6, t: 4, spin: (rnd() - 0.5) * 6 });
  sfx.click(); haptic('right', 0.35, 40);
}
function insertMag(w) {
  const take = Math.min(w.mag, me.gun.reserve); me.gun.mag = take; me.gun.reserve -= take;
  vrMagReset(); me.cd = Math.max(me.cd, 0.12); sfx.reload(0.5, 'mag'); haptic('left', 0.7, 60); haptic('right', 0.9, 70);
}
function updateMagDrops(dt) {
  for (let i = vrMag.drops.length - 1; i >= 0; i--) {
    const d = vrMag.drops[i]; d.t -= dt; const floor = gy(me) + 0.02;
    if (d.m.position.y > floor) { d.vy -= 9.8 * dt; d.m.position.y = Math.max(floor, d.m.position.y + d.vy * dt); d.m.rotation.x += d.spin * dt; if (d.m.position.y === floor) { d.m.rotation.set(Math.PI / 2, d.m.rotation.y, 0); sfx.thunk({ x: d.m.position.x, z: d.m.position.z }); } }
    if (d.t <= 0) { scene.remove(d.m); vrMag.drops.splice(i, 1); }
  }
}
function vrBody(inp, w) {
  const phys = COMFORT.physReload && !MAGLESS(w);
  if (edge('a', inp.a)) {
    if (!phys) startReload(me);
    else if (vrMag.out) { vrMagReset(); startReload(me); }   // A again: the classic timed reload
    else if (me.reload <= 0 && me.gun.mag < w.mag && me.gun.reserve > 0) ejectMag(w);
  }
  if (!phys && vrMag.out) vrMagReset();
  const lp = ctrl.left && ctrl.left.getWorldPosition(new THREE.Vector3()), rp = ctrl.right && ctrl.right.getWorldPosition(new THREE.Vector3());
  if (vrMag.out && lp) {
    const pouch = inPouch(lp); if (pouch && !vrMag.pouch && !vrMag.held) haptic('left', 0.25, 25); vrMag.pouch = pouch;
    if (!vrMag.held && edge('lmag', inp.lgrip) && pouch) { vrMag.held = magMesh(w); vrMag.held.position.set(0, -0.03, -0.06); vrMag.held.rotation.x = -0.4; ctrl.left.add(vrMag.held); haptic('left', 0.5, 40); sfx.click(); }
    else if (vrMag.held && !inp.lgrip) { ctrl.left.remove(vrMag.held); vrMag.held = null; prevBtn.lmag = false; }
    else if (vrMag.held && lp.distanceTo(magwell(w)) < 0.13) insertMag(w);
  } else prevBtn.lmag = inp.lgrip;
  if (rp) {
    const z = holsterZone(rp);
    if (z && z !== vrMag.zone && (z !== 'drone' || me.drone > 0) && (z === 'drone' || (me.slots[z] && me.slot !== z))) haptic('right', 0.2, 20);
    vrMag.zone = z;
    if (edge('rgrip', inp.grip) && z) {
      if (z === 'drone') deployDrone(me); else if (me.slots[z]) { vrMagReset(); switchSlot(me, z); drawT = 1; }
      haptic('right', 0.6, 50);
    }
  }
}

function playerUpdate(dt) {
  const vr = renderer.xr.isPresenting;
  const inp = vr ? readVR() : null;
  const w = WEAPONS[me.gun.key];
  if (vr) { const press = inp.lgrip && !prevBtn.lgripP; prevBtn.lgripP = inp.lgrip; if (press && !vrMag.out && tryPull()) prevBtn.lgripPull = true; if (!inp.lgrip) prevBtn.lgripPull = false; }
  if (vr && !vrMag.out && !prevBtn.lgripPull) { if (edge('lgrip', inp.lgrip)) VOICE.ptt(true); else if (!inp.lgrip && prevBtn.lgripOn) VOICE.ptt(false); prevBtn.lgripOn = inp.lgrip; }
  // menus / buy in VR use the trigger
  if (vr && (game.state === 'menu' || game.state === 'over' || buyOpen)) {
    pointerUpdate(inp.trig);
  }
  if (vr && edge('b', inp.b) && canBuy()) toggleBuy(!buyOpen);
  if (!me.alive || game.state === 'menu' || game.state === 'over') return;

  // ----- look -----
  if (!vr) {
    const sens = 0.0022 / Math.max(1, 72 / camera.fov * 0.85); me.yaw -= mouseDX * sens; me.pitch = clamp(me.pitch - mouseDY * sens, -1.45, 1.45); mouseDX = mouseDY = 0;
    rig.rotation.y = me.yaw; camera.rotation.x = me.pitch + viewKick * 0.02;
  } else {
    snapCooldown -= dt;
    if (COMFORT.turn === 'smooth' && Math.abs(inp.rx) > 0.25) {   // smooth turn (75°/s) around the head
      const c = camWorld().clone(); rig.rotation.y -= Math.sign(inp.rx) * (Math.abs(inp.rx) - 0.25) / 0.75 * 1.31 * dt; rig.updateMatrixWorld(true);
      const c2 = camWorld(); rig.position.x += c.x - c2.x; rig.position.z += c.z - c2.z;
    } else if (COMFORT.turn !== 'smooth' && Math.abs(inp.rx) > 0.7 && snapCooldown <= 0) { // snap turn around the head
      const step = COMFORT.turn === 'snap30' ? Math.PI / 6 : Math.PI / 4;
      const c = camWorld().clone(), ang = inp.rx > 0 ? -step : step;
      rig.rotation.y += ang; rig.updateMatrixWorld(true);
      const c2 = camWorld(); rig.position.x += c.x - c2.x; rig.position.z += c.z - c2.z;
      snapCooldown = 0.3;
    } else if (Math.abs(inp.rx) < 0.3) snapCooldown = 0;
    const q = new THREE.Quaternion(); camera.getWorldQuaternion(q);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); me.yaw = e.y; me.pitch = e.x;
  }
  // ----- move -----
  const frozen = game.state === 'buy' || game.state === 'post' || game.state === 'over';
  let mx = 0, mz = 0;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; }
  const len = Math.hypot(mx, mz);
  const holding = (!vr && keys.KeyE) || (vr && inp.x);
  const speed = 4.6 * w.speed * ((!vr && keys.ShiftLeft) || adsT > 0.5 ? 0.5 : 1) * (me.pin > 0 ? 0.2 : 1) * (me.heavy ? 0.86 : 1) * (me.stun > 0 ? 0.55 : 1) * (me.healT > 0 ? 0.6 : 1);
  let ox, oz;
  if (vr) { const c = camWorld(); ox = c.x; oz = c.z; } else { ox = rig.position.x; oz = rig.position.z; }
  let nx = ox, nz = oz;
  if (len > 0 && !frozen && !(holding && (me.plantT > 0 || me.defuseT > 0))) {
    const k = Math.min(len, 1) / len, s = Math.sin(me.yaw), c = Math.cos(me.yaw);
    nx += (mx * c + mz * s) * k * speed * dt; nz += (-mx * s + mz * c) * k * speed * dt;
  }
  if (frozen && game.state === 'buy') { // stay in spawn during buy time
    const sp = MAP.SPAWNS[sideOf(me)][0]; const d = Math.hypot(nx - sp[0], nz - sp[1]); if (d > 4) { nx = sp[0] + (nx - sp[0]) * 4 / d; nz = sp[1] + (nz - sp[1]) * 4 / d; }
  }
  const col = MAP.collide(nx, nz, 0.3);
  rig.position.x += col.x - ox; rig.position.z += col.z - oz;
  me.vx = (col.x - ox) / dt; me.vz = (col.z - oz) / dt;
  me.x = col.x; me.z = col.z; if (me.pin > 0) me.pin -= dt;
  rig.position.y = gy(me) + (vr && COMFORT.seated ? 0.45 : 0);
  if (vr) { const mv = Math.min(1, Math.hypot(me.vx, me.vz) / 3); vignette.material.opacity += ((COMFORT.vignette ? mv * 0.85 : 0) - vignette.material.opacity) * Math.min(1, dt * 8); vignette.visible = vignette.material.opacity > 0.02; }
  if (Math.hypot(me.vx, me.vz) > 1.5) { me.stepT -= dt * Math.hypot(me.vx, me.vz); if (me.stepT <= 0) { me.stepT = 2; sfx.step(null, floorSurf(), Math.min(1.3, Math.hypot(me.vx, me.vz) / 3.5)); } }

  // ----- shoot / reload -----
  me.cd -= dt; me.recoil = Math.max(0, me.recoil - dt * 0.1); me.swing = Math.max(0, me.swing - dt * 3);
  if (me.reload > 0) { me.reload -= dt; if (me.reload <= 0) { const need = w.mag - me.gun.mag, take = Math.min(need, me.gun.reserve); me.gun.mag += take; me.gun.reserve -= take; } }
  const trig = vr ? inp.trig : mouseDown;
  const trigEdge = edge('trig', trig);
  const canShoot = game.state !== 'buy' && game.state !== 'post' && !buyOpen;
  updateWeaponState(me, dt, canShoot && trig);
  if (canShoot && (w.auto || w.spinup ? trig : trigEdge)) {
    let o, d;
    if (vr) { o = muzzleWorld(); d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
    else { o = camWorld().clone(); d = dirFrom(me.yaw, me.pitch); }
    fire(me, o, d);
  }
  if (!vr && edge('r', keys.KeyR)) startReload(me);
  if (!vr && edge('kping', keys.KeyZ)) playerPing();
  if (!vr && edge('kks', keys.KeyT)) useKs();
  if (vr) vrBody(inp, w);
  // ----- loadout / gear: 1-2-3 or wheel switch, H medkit, N night vision, L weapon light; VR: right stick click switches,
  // left stick click uses the medkit when hurt, otherwise toggles night vision -----
  if (vr) {   // right stick click: tap switches weapon, hold pings
    if (edge('rs', inp.rs)) { prevBtn.rsT = game.t; prevBtn.rsPing = false; }
    if (inp.rs && !prevBtn.rsPing && game.t - prevBtn.rsT > 0.35) { prevBtn.rsPing = true; playerPing(); }
    if (!inp.rs && prevBtn.rsWas && !prevBtn.rsPing) switchSlot(me, 1);
    prevBtn.rsWas = inp.rs;
  }
  if (!vr) { for (const [i, sl] of SLOT_ORDER.entries()) if (!buyOpen && edge('slot' + i, keys['Digit' + (i + 1)])) switchSlot(me, sl); }
  if ((!vr && edge('h', keys.KeyH))) useMedkit(me);
  if (!vr && edge('kdrone', keys.KeyU)) deployDrone(me);
  if ((!vr && edge('nv', keys.KeyN)) && me.nvg) setNV(!nvOn);
  if (!vr && edge('klight', keys.KeyL) && viewAtt.light) { lightOn = !lightOn; sfx.click(); }
  if (vr && edge('ls', inp.ls)) { if (me.medkit > 0 && me.hp < 100) useMedkit(me); else if (me.nvg) setNV(!nvOn); }
  // ----- grenades: desktop G / F / C, VR Y cycles and left trigger throws -----
  if (game.state !== 'buy' && game.state !== 'post' && !buyOpen && me.cd < 0.3) {
    let throwType = null;
    if (!vr) { for (const k of NADE_KEYS) if (edge('n' + k, keys[NADES[k].key])) throwType = k; if (edge('q', keys.KeyQ)) { const have = NADE_KEYS.filter(k => me.nades[k]); if (have.length) me.nadeSel = have[(have.indexOf(me.nadeSel) + 1) % have.length]; } }
    else {
      // Y: tap cycles grenades, hold uses the ready streak reward
      if (edge('y', inp.y)) { prevBtn.yT = game.t; prevBtn.yKs = false; }
      if (inp.y && !prevBtn.yKs && game.t - prevBtn.yT > 0.4 && me.ks && me.ks.length) { prevBtn.yKs = true; useKs(); }
      if (!inp.y && prevBtn.yWas && !prevBtn.yKs) { const have = NADE_KEYS.filter(k => me.nades[k]); if (have.length) { me.nadeSel = have[(have.indexOf(me.nadeSel) + 1) % have.length]; sfx.click(); } }
      prevBtn.yWas = inp.y;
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

  // ----- plant / defuse -----
  const ch = game.charge;
  const site = Object.entries(MAP.SITES).find(([, s]) => Math.hypot(me.x - s.x, me.z - s.z) < s.r);
  if (GM === 'defuse' && sideOf(me) === 'atk' && ch.state === 'carried' && ch.carrier === me && site && holding && game.state === 'live') {
    me.plantT += dt; if (me.plantT >= PLANT_TIME) plantCharge(me);
  } else me.plantT = 0;
  if (sideOf(me) === 'def' && ch.state === 'planted' && Math.hypot(me.x - ch.x, me.z - ch.z) < 1.4 && holding) {
    me.defuseT += dt; if (me.defuseT >= (me.kit ? KIT_DEFUSE : DEFUSE_TIME)) defuse(me);
  } else me.defuseT = 0;
}

// ---------- UI: VR panels (canvas textures) ----------
// ALLFRONT look: graphite panels, signal-orange accent, steel-cyan for the second team, chamfered corners, Teko display type.
const C = { bg: 'rgba(9,12,17,.94)', line: 'rgba(255,107,26,.75)', acc: '#ff6b1a', acc2: '#39d0ff', ink: '#eef2f5', mut: '#8b97a6', gold: '#ffc23d', ok: '#7fe08a', bad: '#ff5a4a', chip: 'rgba(255,255,255,.06)' };
function panel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  mesh.renderOrder = 10;
  return { mesh, g: c.getContext('2d'), c, tex, w, h, pw, ph, buttons: [] };
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
// chamfered plate: the ALLFRONT shape (cut top-left and bottom-right corners)
function plate(g, x, y, w, h, c = 16) { g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath(); }
const DISP = () => I18N.needsSystemFont() ? 'system-ui,"Noto Sans","Noto Sans CJK SC",sans-serif' : 'Teko,"Barlow Condensed","Arial Narrow",sans-serif';
const BODY = () => I18N.needsSystemFont() ? 'system-ui,"Noto Sans","Noto Sans CJK SC",sans-serif' : '"Titillium Web",system-ui,sans-serif';
const MONO = '"JetBrains Mono",ui-monospace,monospace';
const fD = (w, px) => `${w} ${I18N.needsSystemFont() ? Math.round(px * 0.72) : px}px ${DISP()}`, fB = (w, px) => `${w} ${px}px ${BODY()}`;
const t = I18N.t;
const wrist = panel(0.17, 0.11, 512, 320);
const msgP = panel(1.1, 0.3, 1100, 300); msgP.mesh.position.set(0, 0.28, -1.6);
const menuP = panel(1.6, 1.2, 1280, 960);
const pointerLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.85 }));
pointerLine.scale.z = 3; pointerLine.visible = false;
const hurtSphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), new THREE.MeshBasicMaterial({ color: 0x900000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false }));
hurtSphere.renderOrder = 20; camera.add(hurtSphere);
const flashSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
flashSphere.renderOrder = 21; camera.add(flashSphere);

// ---------- kit: loadout gear, attachments, night vision, flashlight, lasers, scopes, comfort ----------
const botAtt = (k) => ATT.botPick(k, rnd);
let adsT = 0, adsHeld = false, viewAtt = {}, nvOn = false, lightOn = true, nvBase = 1.05, frameN = 0;
const COMFORT = (() => { let s = {}; try { s = JSON.parse(localStorage.getItem('allfront_comfort') || '{}'); } catch (e) { } return Object.assign({ turn: 'snap45', vignette: true, seated: false, physReload: true }, s); })();
const saveComfort = () => { try { localStorage.setItem('allfront_comfort', JSON.stringify(COMFORT)); } catch (e) { } };
function resetGear(e) { e.drone = 0; e.heavy = false; e.nvg = false; e.medkit = 0; e.healT = 0; e.stun = 0; e.revealT = 0; if (e === me && nvOn) setNV(false); }
function gearOwned(e, k) { return k === 'hvyarmor' ? !!e.heavy : k === 'nvg' ? !!e.nvg : k === 'medkit' ? e.medkit > 0 : k === 'drone' ? e.drone > 0 || !!e.droneOut : false; }
function buyGear(e, k) {
  const p = GEAR[k].price; if (e.money < p || gearOwned(e, k)) return false;
  e.money -= p;
  if (k === 'hvyarmor') { e.armor = 100; e.helmet = true; e.heavy = true; }
  else if (k === 'nvg') e.nvg = true;
  else if (k === 'medkit') e.medkit = 1;
  else if (k === 'drone') e.drone = 1;
  if (e === me) sfx.buy();
  return true;
}
function useMedkit(e) {
  if (!e.alive || !(e.medkit > 0) || e.hp >= 100 || e.healT > 0) return false;
  e.medkit--; e.healT = 2.5; if (e === me && !SPECTATE) MIS.event('heal'); e.cd = Math.max(e.cd, 0.6); e.reload = 0;
  if (e === me || (SPECTATE && e === viewOwner())) sfx.kit();
  return true;
}
function updateKit(dt) {
  updateKs(dt); if (barrels.length) updateBarrels(dt); if (loot.length) updateLoot(dt);
  if (pings.length) updatePings(dt);
  if (recapT > 0 && (recapT -= dt) <= 0) hideRecap();
  if (vrMag.drops.length) updateMagDrops(dt);
  for (const e of ents) {
    if (e.healT > 0) { e.healT -= dt; if (e.alive) e.hp = Math.min(100, e.hp + dt * 20); }
    if (e.stun > 0) e.stun = Math.max(0, e.stun - dt);
    if (e.revealT > 0) e.revealT = Math.max(0, e.revealT - dt);
    if ((!e.isPlayer || SPECTATE) && e.alive && e.medkit > 0 && e.hp < 50 && !e.target) useMedkit(e);
    if ((!e.isPlayer || SPECTATE) && e.alive && e.drone > 0 && !e.droneOut && !e.target && game.state === 'live' && (GM !== 'defuse' || sideOf(e) === 'atk' || game.charge.state === 'planted') && rnd() < dt * 0.2) deployDrone(e);
  }
  updateSensors(dt); updateDrones(dt); updateLasers(); updateReveal(); updateGunLight();
}
// night vision: tone exposure up, a green multiply pass and a soft fill so dark rooms read; flashes hit much harder through it
const nvSphere = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1, 0.42), side: THREE.BackSide, transparent: true, premultipliedAlpha: true, blending: THREE.MultiplyBlending, depthTest: false, depthWrite: false, fog: false }));
nvSphere.renderOrder = 19; nvSphere.visible = false; camera.add(nvSphere);
const nvGrain = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 8), new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const id = g.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = v * 0.6; id.data[i + 1] = v; id.data[i + 2] = v * 0.6; id.data[i + 3] = 26; } g.putImageData(id, 0, 0); const tx = new THREE.CanvasTexture(c); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(6, 3); return tx; })(), side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
nvGrain.renderOrder = 19; nvGrain.visible = false; camera.add(nvGrain);
const nvFill = new THREE.AmbientLight(0xd8ffe0, 0); scene.add(nvFill);
// comfort vignette: narrows the view while moving with the stick (VR)
const vignette = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.6, 48), new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 4; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 256, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.35, 'rgba(0,0,0,.85)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 4); return new THREE.CanvasTexture(c); })(), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
{ const uv = vignette.geometry.attributes.uv, pos = vignette.geometry.attributes.position; for (let i = 0; i < uv.count; i++) { const r = Math.hypot(pos.getX(i), pos.getY(i)); uv.setXY(i, (r - 0.12) / 0.48, 0.5); } }
vignette.position.z = -0.2; vignette.renderOrder = 22; vignette.visible = false; camera.add(vignette);
function setNV(on) {
  if (on === nvOn) return; nvOn = on;
  if (on) { nvBase = renderer.toneMappingExposure; renderer.toneMappingExposure = nvBase * 2.4; nvFill.intensity = 1.5; }
  else { renderer.toneMappingExposure = nvBase; nvFill.intensity = 0; }
  nvSphere.visible = nvGrain.visible = on; sfx.click();
}
// weapon light: one permanent spot (no shader recompiles when it turns on), carried by the view gun's light module
const gunSpot = new THREE.SpotLight(0xfff2dc, 0, 30, 0.32, 0.55, 1.6); gunSpot.castShadow = false; scene.add(gunSpot, gunSpot.target);
function updateGunLight() {
  const em = viewAtt.light, vo = viewOwner();
  if (!em || !viewGun || !viewGun.visible || !lightOn || !vo || !vo.alive) { gunSpot.intensity = 0; return; }
  em.getWorldPosition(gunSpot.position); const q = viewGun.getWorldQuaternion(new THREE.Quaternion());
  gunSpot.target.position.copy(gunSpot.position).add(new THREE.Vector3(0, 0, -6).applyQuaternion(q)); gunSpot.intensity = 26;
}
// lasers: a visible beam and dot for every fighter running one (it gives you away, as in real life)
const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2414, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
const laserGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 1, 4).rotateX(Math.PI / 2).translate(0, 0, -0.5);
const laserDotMat = new THREE.SpriteMaterial({ map: TEX_FLASH, color: 0xff3020, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
const _lq = new THREE.Quaternion(), _lp = new THREE.Vector3(), _ld = new THREE.Vector3();
function updateLasers() {
  for (const e of ents) {
    const fromView = e === viewOwner() && viewGun && viewGun.visible;
    const em = fromView ? viewAtt.laser : (e.laserEm && e.laserEm.parent ? e.laserEm : null);
    const on = !!em && e.alive && game.state !== 'menu' && (!fromView || !(adsT > 0.9 && ATT.stats(e.gun.att).scope));
    if (!e.laserFx) { if (!on) continue; e.laserFx = { beam: new THREE.Mesh(laserGeo, laserMat), dot: new THREE.Sprite(laserDotMat) }; e.laserFx.dot.scale.setScalar(0.06); scene.add(e.laserFx.beam, e.laserFx.dot); }
    e.laserFx.beam.visible = e.laserFx.dot.visible = on; if (!on) continue;
    em.getWorldPosition(_lp); (fromView ? viewGun : em).getWorldQuaternion(_lq); _ld.set(0, 0, -1).applyQuaternion(_lq);
    if (!fromView && e.alive) _ld.copy(dirFrom(e.yaw, e.pitch));
    const L = Math.min(80, MAP.rayMap(_lp.x, _lp.y, _lp.z, _ld.x, _ld.y, _ld.z, 80), hitEnts(e, _lp, _ld, 80).t);
    e.laserFx.beam.position.copy(_lp); e.laserFx.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), _ld); e.laserFx.beam.scale.set(1, 1, L);
    e.laserFx.dot.position.copy(_lp).addScaledVector(_ld, L - 0.02); e.laserFx.dot.visible = L < 79;
  }
}
// recon sensor: lands, pulses every 0.7 s and paints enemies within 14 m for its owner's team through walls
const sensors = [];
const revealMat = new THREE.SpriteMaterial({ map: spriteTex([[0, 'rgba(255,80,60,1)'], [0.35, 'rgba(255,60,40,.9)'], [0.5, 'rgba(255,60,40,0)'], [1, 'rgba(0,0,0,0)']]), depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
function updateSensors(dt) {
  for (let i = sensors.length - 1; i >= 0; i--) {
    const s = sensors[i]; s.life -= dt; s.t -= dt;
    if (s.t <= 0) {
      s.t = 0.7; shockwave(new THREE.Vector3(s.x, s.y + 0.1, s.z), 2.2);
      for (const e of ents) if (e.alive && e.team !== s.team && Math.hypot(e.x - s.x, e.z - s.z) < 14) {
        e.revealT = 1.1;
        for (const o of ents) if (o.team === s.team && o.alive && (!o.isPlayer || SPECTATE)) o.lastSeen = { x: e.x, z: e.z, t: game.t };
      }
    }
    if (s.life <= 0) { scene.remove(s.mesh); sensors.splice(i, 1); }
  }
}

// ---- recon drone: a small quad that flies itself from where you aim toward the enemy side, tags every enemy its camera
// sees (red marker for the whole team, bots get the intel), streams its camera to a picture-in-picture / wrist screen,
// and can be shot down. 16 s battery, one per life.
const DRONE = { battery: 16, speed: 5.2, scan: 16, fov: 1.2, hp: 36, alt: 1.55 };
const drones = [];
const droneRT = new THREE.WebGLRenderTarget(QUEST ? 288 : 448, QUEST ? 162 : 252), droneCam = new THREE.PerspectiveCamera(80, 16 / 9, 0.05, 300);
const droneHudC = document.createElement('canvas'); droneHudC.width = 448; droneHudC.height = 252;
const droneHudT = new THREE.CanvasTexture(droneHudC); droneHudT.colorSpace = THREE.SRGBColorSpace;
const droneFeed = new THREE.Group();
{
  const W = 0.3, H = W * 9 / 16;
  const v = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: droneRT.texture, depthTest: false, depthWrite: false, fog: false }));
  const o = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: droneHudT, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  const fr = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.012, H + 0.012), new THREE.MeshBasicMaterial({ color: 0x0b0e13, depthTest: false, depthWrite: false, fog: false }));
  fr.renderOrder = 40; v.renderOrder = 41; o.renderOrder = 42; fr.position.z = -0.001; droneFeed.add(fr, v, o); droneFeed.visible = false;
}
function droneHudDraw(d) {
  const g = droneHudC.getContext('2d'), W = droneHudC.width, H = droneHudC.height; g.clearRect(0, 0, W, H);
  g.strokeStyle = 'rgba(120,230,255,.85)'; g.lineWidth = 3; const c = 22;
  for (const [x, y, sx, sy] of [[8, 8, 1, 1], [W - 8, 8, -1, 1], [8, H - 8, 1, -1], [W - 8, H - 8, -1, -1]]) { g.beginPath(); g.moveTo(x, y + sy * c); g.lineTo(x, y); g.lineTo(x + sx * c, y); g.stroke(); }
  g.beginPath(); g.moveTo(W / 2 - 14, H / 2); g.lineTo(W / 2 + 14, H / 2); g.moveTo(W / 2, H / 2 - 14); g.lineTo(W / 2, H / 2 + 14); g.stroke();
  g.font = '700 20px sans-serif'; g.fillStyle = Math.floor(game.t * 2) % 2 ? '#ff4040' : 'rgba(255,64,64,.3)'; g.fillText('●', 18, 34);
  g.fillStyle = '#bff3ff'; g.fillText(t('drone').toUpperCase(), 40, 34);
  const b = Math.max(0, d.bat / DRONE.battery); g.strokeRect(W - 98, 16, 80, 20); g.fillStyle = b < 0.25 ? '#ff5040' : '#7fe08a'; g.fillRect(W - 95, 19, 74 * b, 14);
  g.fillStyle = '#bff3ff'; g.fillText(`◆ ${d.tags}`, 18, H - 18);
  const hp = d.hp / DRONE.hp; g.fillStyle = hp < 0.5 ? '#ff5040' : '#bff3ff'; g.fillText(`${Math.ceil(hp * 100)}%`, W - 70, H - 18);
  droneHudT.needsUpdate = true;
}
function makeDroneMesh() {
  const src = getAsset('gear_drone'), g = src ? src.clone(true) : new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  const rotors = []; g.traverse(o => { if (/^rotor_/.test(o.name)) rotors.push(o); });
  return { g, rotors };
}
function droneRoute(e, d) {
  const dir = dirFrom(e.yaw, 0), o = { x: d.x, z: d.z };
  const reach = Math.max(3, Math.min(26, MAP.rayMap(d.x, DRONE.alt, d.z, dir.x, 0, dir.z, 26) - 1.2));
  const r = [{ x: o.x + dir.x * reach, z: o.z + dir.z * reach }];
  if (GM === 'defuse' && sideOf(e) === 'atk' && game.site && MAP.SITES[game.site]) r.push({ x: MAP.SITES[game.site].x, z: MAP.SITES[game.site].z });
  else if (GM === 'dom' && dom.pts.length) { const p = dom.pts.filter(q => q.owner !== e.team).sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0] || dom.pts[1]; r.push({ x: p.x, z: p.z }); }
  const foe = MAP.SPAWNS[sideOf(e) === 'atk' ? 'def' : 'atk'];
  if (foe && foe[0]) r.push({ x: foe[0][0], z: foe[0][1] });
  return r;
}
function deployDrone(e) {
  if (!e.alive || !(e.drone > 0) || e.droneOut || !MAP) return false;
  e.drone--;
  const f = dirFrom(e.yaw, 0), sx = e.x + f.x * 0.6, sz = e.z + f.z * 0.6, c = MAP.collide(sx, sz, 0.3);
  const { g, rotors } = makeDroneMesh(); scene.add(g);
  const d = { owner: e, team: e.team, x: c.x, z: c.z, y: eyeY(e) - 0.35, yaw: e.yaw, hp: DRONE.hp, bat: DRONE.battery, mesh: g, rotors, path: null, pi: 0, goal: null, repath: 0, ri: 0, scanT: 0, tags: 0, tagged: new Set(), shooters: new Map(), humT: 0, hudT: 0 };
  d.route = droneRoute(e, d); drones.push(d); e.droneOut = d;
  if (e === me && !SPECTATE) { sfx.click(); droneHudDraw(d); }
  return true;
}
function killDrone(d, shot) {
  const i = drones.indexOf(d); if (i < 0) return;
  drones.splice(i, 1); scene.remove(d.mesh); if (d.owner.droneOut === d) d.owner.droneOut = null;
  const p = new THREE.Vector3(d.x, d.y, d.z); sparks(p, shot ? 10 : 4); puff(TEX_DUST, p, 0.35, 0.6, 3);
  if (shot) sfx.hit({ x: d.x, z: d.z });
  if (d.owner === me && !SPECTATE) showMsg('', `${t('drone')} · ${shot ? t('drone_down') : t('drone_bat')}`, 1.4, C.mut);
}
function clearDrones() { clearPings(); clearKs(); clearLoot(); for (const d of [...drones]) { scene.remove(d.mesh); if (d.owner.droneOut === d) d.owner.droneOut = null; } drones.length = 0; droneFeed.visible = false; }
// ray vs drones (player and bot bullets): returns { d, t } for the closest drone in front of maxT
function hitDrone(shooter, o, dir, maxT) {
  let best = null;
  for (const d of drones) {
    if (d.team === shooter.team) continue;
    const ox = o.x - d.x, oy = o.y - d.y, oz = o.z - d.z, b = ox * dir.x + oy * dir.y + oz * dir.z, c = ox * ox + oy * oy + oz * oz - 0.06, disc = b * b - c;
    if (disc < 0) continue; const tt = -b - Math.sqrt(disc); if (tt > 0 && tt < maxT && (!best || tt < best.t)) best = { d, t: tt };
  }
  return best;
}
const _dv = new THREE.Vector3(), _dv2 = new THREE.Vector3();
function updateDrones(dt) {
  for (const d of [...drones]) {
    const own = d.owner;
    d.bat -= dt; if (d.bat <= 0 || !own.alive || game.state === 'over') { killDrone(d, false); continue; }
    // fly the route on the bots' nav paths, hover-bob at waist-to-head height
    const tg = d.route[Math.min(d.ri, d.route.length - 1)];
    if (d.ri < d.route.length && Math.hypot(tg.x - d.x, tg.z - d.z) < 1.6) d.ri++;
    if (d.ri < d.route.length) followPath(d, tg.x, tg.z, DRONE.speed, dt); else d.yaw += dt * 0.9;   // at the end: hover and pan
    d.y += (DRONE.alt + Math.sin(game.t * 3 + d.x) * 0.05 + gyx(d.x) - d.y) * Math.min(1, dt * 2.5);
    d.mesh.position.set(d.x, d.y, d.z); d.mesh.rotation.set(0, d.yaw, 0);
    for (const r of d.rotors) r.rotation.y += dt * 70;
    if ((d.humT -= dt) <= 0) { d.humT = 0.12; if (!SPECTATE && me) { const near = Math.hypot(me.x - d.x, me.z - d.z); if (near < 22) sfx.drone(own === me ? null : { x: d.x, z: d.z }); } }
    // camera scan: enemies inside the camera cone with a clear line get tagged
    if ((d.scanT -= dt) <= 0) {
      d.scanT = 0.2; _dv.set(d.x, d.y, d.z);
      for (const e of ents) {
        if (!e.alive || e.team === d.team) continue;
        const dx = e.x - d.x, dz = e.z - d.z, dist = Math.hypot(dx, dz); if (dist > DRONE.scan) continue;
        if (Math.abs(angDiff(d.yaw, yawTo(dx, dz))) > DRONE.fov) continue;
        if (!MAP.lineClear(_dv, _dv2.set(e.x, gy(e) + 1.3, e.z))) continue;
        e.revealT = Math.max(e.revealT || 0, 4);
        game.intel[d.team] = { x: e.x, z: e.z, t: game.t };
        for (const o of ents) if (o.team === d.team && o.alive && (!o.isPlayer || SPECTATE)) o.lastSeen = { x: e.x, z: e.z, t: game.t };
        if (!d.tagged.has(e)) { d.tagged.add(e); d.tags++; if (own === me && !SPECTATE) { sfx.beep(null); MIS.event('dronetag'); } }
      }
    }
    // enemy bots that see it shoot it down after their reaction time
    for (const e of ents) {
      if (!e.alive || e.team === d.team || (e.isPlayer && !SPECTATE)) continue;
      const dist = Math.hypot(e.x - d.x, e.z - d.z);
      const sees = dist < 22 && MAP.lineClear(_dv.set(e.x, gy(e) + 1.55, e.z), _dv2.set(d.x, d.y, d.z));
      let s = d.shooters.get(e) || 0; s = sees ? s + dt : Math.max(0, s - dt); d.shooters.set(e, s);
      if (sees && s > diff.react + 0.7 && e.reload <= 0 && !WEAPONS[e.gun.key].melee && (e.droneShotT = (e.droneShotT || 0) - dt) <= 0) {
        const w = WEAPONS[e.gun.key]; e.droneShotT = Math.max(0.12, w.rate || 0.15) * 1.6;
        e.yaw = yawTo(d.x - e.x, d.z - e.z);
        tracer(_dv.set(e.x, gy(e) + 1.45, e.z), _dv2.set(d.x + rr(-0.3, 0.3), d.y + rr(-0.2, 0.2), d.z + rr(-0.3, 0.3)));
        sfx.shot(w.model || e.gun.key, { x: e.x, z: e.z });
        if (rnd() < 0.45 + diff.head * 0.3) { d.hp -= Math.min(30, w.dmg); if (d.hp <= 0) { killDrone(d, true); break; } }
      }
    }
    if (own === me && !SPECTATE && (d.hudT -= dt) <= 0) { d.hudT = 0.25; droneHudDraw(d); }
  }
}
// the owner's live feed: picture-in-picture top-left on desktop, a screen on the left wrist in VR
function renderDroneFeed() {
  const d = me && !SPECTATE ? me.droneOut : null;
  const vr = renderer.xr.isPresenting;
  if (!d) { droneFeed.visible = false; return; }
  const host = vr ? ctrl.left : camera;
  if (!host) { droneFeed.visible = false; return; }
  if (droneFeed.parent !== host) {
    host.add(droneFeed);
    if (vr) { droneFeed.position.set(0, 0.05, 0.06); droneFeed.rotation.set(-1.0, 0, 0); droneFeed.scale.setScalar(0.62); }
    else { droneFeed.position.set(-0.46, 0.2, -0.5); droneFeed.rotation.set(0, 0, 0); droneFeed.scale.setScalar(1); }
  }
  droneFeed.visible = adsT < 0.3 || vr;
  if (QUEST && (frameN & 1)) return;
  droneCam.position.set(d.x, d.y - 0.02, d.z); droneCam.rotation.set(-0.14, d.yaw, 0, 'YXZ');
  const xr = renderer.xr.enabled; renderer.xr.enabled = false; d.mesh.visible = false; droneFeed.visible = false;
  renderer.setRenderTarget(droneRT); renderer.render(scene, droneCam); renderer.setRenderTarget(null);
  d.mesh.visible = true; droneFeed.visible = adsT < 0.3 || vr; renderer.xr.enabled = xr;
}
function updateReveal() {
  const myTeam = me && !SPECTATE ? me.team : -1;
  for (const e of ents) {
    const on = e.revealT > 0 && e.alive && myTeam >= 0 && e.team !== myTeam;
    if (!e.revMark) { if (!on) continue; e.revMark = new THREE.Sprite(revealMat); e.revMark.scale.setScalar(0.5); e.revMark.renderOrder = 30; scene.add(e.revMark); }
    e.revMark.visible = on; if (on) { e.revMark.position.set(e.x, gy(e) + 2.05, e.z); e.revMark.material.opacity = Math.min(1, e.revealT * 2); }
  }
}
// scope picture: rendered into a small target and shown on the rear lens (VR and desktop), every other frame on Quest
const scopeRT = new THREE.WebGLRenderTarget(QUEST ? 256 : 384, QUEST ? 256 : 384), scopeCam = new THREE.PerspectiveCamera(10, 1, 0.08, 1500);
const scopeReticle = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.strokeStyle = 'rgba(0,0,0,.92)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 128); g.lineTo(108, 128); g.moveTo(148, 128); g.lineTo(256, 128); g.moveTo(128, 0); g.lineTo(128, 108); g.moveTo(128, 148); g.lineTo(128, 256); g.stroke();
  g.lineWidth = 1.2; g.beginPath(); g.moveTo(108, 128); g.lineTo(148, 128); g.moveTo(128, 108); g.lineTo(128, 148); g.stroke(); for (let i = 1; i <= 4; i++) { g.beginPath(); g.moveTo(124, 128 + i * 12); g.lineTo(132, 128 + i * 12); g.stroke(); }
  g.fillStyle = '#ff2a1a'; g.beginPath(); g.arc(128, 128, 1.8, 0, 7); g.fill();
  const r = g.createRadialGradient(128, 128, 96, 128, 128, 128); r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
function fitScopeLens(lens) {
  if (!lens) return;
  lens.material = new THREE.MeshBasicMaterial({ map: scopeRT.texture });
  const ret = new THREE.Mesh(lens.geometry, new THREE.MeshBasicMaterial({ map: scopeReticle, transparent: true, depthWrite: false, toneMapped: false }));
  ret.position.z = 0.0006; lens.add(ret);
}
function renderScope() {
  const lens = viewAtt.scopeLens; if (!lens || !viewGun || !viewGun.visible || !viewGun.parent) return;
  if (QUEST && (frameN++ & 1)) return;
  const zoom = ATT.stats(viewOwner()?.gun?.att).zoom || 4;
  lens.getWorldPosition(scopeCam.position); viewGun.getWorldQuaternion(scopeCam.quaternion);
  scopeCam.position.add(new THREE.Vector3(0, 0, -0.35).applyQuaternion(scopeCam.quaternion));
  scopeCam.fov = 32 / zoom; scopeCam.updateProjectionMatrix();
  const xr = renderer.xr.enabled; renderer.xr.enabled = false; viewGun.visible = false;
  renderer.setRenderTarget(scopeRT); renderer.render(scene, scopeCam); renderer.setRenderTarget(null);
  viewGun.visible = true; renderer.xr.enabled = xr;
}
// desktop aim-down-sights: right mouse; magnified optics switch to a full scope view
const scopeDiv = document.createElement('div'); scopeDiv.id = 'scopeov';
scopeDiv.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;z-index:5;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 0,rgba(0,0,0,0) 34vmin,#000 34.4vmin);';
scopeDiv.innerHTML = '<div style="position:absolute;left:0;right:0;top:50%;height:2px;background:#000;transform:translateY(-1px)"></div><div style="position:absolute;top:0;bottom:0;left:50%;width:2px;background:#000;transform:translateX(-1px)"></div><div style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#ff2a1a"></div>';
document.body.appendChild(scopeDiv);
const crossEl = document.querySelector('.cross');
function updateADS(dt) {
  const vr = renderer.xr.isPresenting, w = me && WEAPONS[me.gun.key];
  const can = !vr && me && me.alive && !SPECTATE && !buyOpen && w && !w.melee && me.reload <= 0 && game.state !== 'menu';
  adsT = clamp(adsT + (adsHeld && can ? 1 : -1) * dt * 7, 0, 1);
  const A = ATT.stats(me && me.gun.att), scoped = A.scope && adsT > 0.85;
  const zf = scoped ? A.zoom : 1 + (A.scope ? 0.6 : A.zoom - 1) * adsT;
  if (!vr && !SPECTATE) { const f = 72 / zf; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } }
  scopeDiv.style.display = scoped ? 'block' : 'none';
  if (crossEl) crossEl.style.opacity = adsT > 0.5 ? '0' : '1';
  if (viewGun && scoped) viewGun.visible = false;
  return zf;
}

// lobby selection (kept between sessions)
const lobby = (() => { let s = {}; try { s = JSON.parse(localStorage.getItem('allfront_lobby') || '{}'); } catch (e) { } return { map: MAP_BY_ID[s.map] ? s.map : 'saltwell', gm: ['defuse', 'elim', 'tdm', 'dom', 'exfil', 'gungame', 'holdout', 'range'].includes(s.gm) ? s.gm : 'tdm', level: DIFF[s.level] ? s.level : 'hard' }; })();
const saveLobby = () => { try { localStorage.setItem('allfront_lobby', JSON.stringify(lobby)); } catch (e) { } };
let buyTab = 'gear';
function btnP(label, x, y, w, h, action, opt = {}) {
  const g = menuP.g, on = opt.on, dim = opt.dim;
  g.fillStyle = on ? C.acc : dim ? 'rgba(80,86,94,.5)' : opt.gold ? C.gold : 'rgba(255,255,255,.08)'; plate(g, x, y, w, h, Math.min(18, h * 0.25)); g.fill();
  if (!on && !opt.gold) { g.strokeStyle = dim ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.22)'; g.lineWidth = 2; g.stroke(); }
  g.fillStyle = on || opt.gold ? '#0a0d12' : dim ? C.mut : C.ink; g.textAlign = 'center';
  g.font = fD(600, opt.size || 54); g.fillText(label, x + w / 2, y + h / 2 + (opt.sub ? 0 : (opt.size || 54) * 0.33));
  if (opt.sub) { g.font = fB(600, 26); g.fillStyle = on || opt.gold ? 'rgba(10,13,18,.8)' : C.mut; g.fillText(opt.sub, x + w / 2, y + h / 2 + 34); }
  menuP.buttons.push({ x, y, w, h, action });
}
function header(g, pw, title, sub) {
  g.fillStyle = C.bg; plate(g, 0, 0, pw, menuP.ph, 40); g.fill();
  g.strokeStyle = C.line; g.lineWidth = 3; plate(g, 3, 3, pw - 6, menuP.ph - 6, 38); g.stroke();
  g.fillStyle = C.acc; g.fillRect(56, 54, 10, 74);   // the ALLFRONT bar
  g.textAlign = 'left'; g.fillStyle = C.ink; g.font = fD(700, 104); g.fillText(title, 84, 124);
  if (sub) { g.font = fB(600, 30); g.fillStyle = C.mut; g.fillText(sub, 88, 168); }
}
function drawMenu(kind) {
  const { g, pw, ph } = menuP; menuP.kind = kind; menuP.buttons = [];
  g.clearRect(0, 0, pw, ph);
  if (kind === 'main') {
    const P = SK.profile(), cfg = MAP_BY_ID[lobby.map], R = CAREER.rank();
    header(g, pw, 'ALLFRONT', `${R.name} · ${R.xp}/${R.next} XP`);
    g.textAlign = 'right'; g.font = fD(600, 40); g.fillStyle = C.gold; g.fillText(`${P ? P.tokens.toLocaleString('en-US') : 0} ${t('tokens')}`, pw - 60, 120);
    // map strip
    g.textAlign = 'left'; g.font = fB(700, 26); g.fillStyle = C.acc; g.fillText(t('map').toUpperCase(), 70, 230);
    btnP('◀', 70, 250, 110, 150, 'map:-1', { size: 70 }); btnP('▶', pw - 180, 250, 110, 150, 'map:1', { size: 70 });
    g.fillStyle = 'rgba(255,255,255,.05)'; plate(g, 200, 250, pw - 400, 150, 18); g.fill();
    g.textAlign = 'center'; g.fillStyle = C.ink; g.font = fD(700, 92); g.fillText(cfg.name.toUpperCase(), pw / 2, 336);
    g.font = fB(600, 28); g.fillStyle = C.mut; g.fillText(`${cfg.place} · ${MAPS.indexOf(cfg) + 1} / ${MAPS.length}`, pw / 2, 380);
    // mode
    g.textAlign = 'left'; g.font = fB(700, 26); g.fillStyle = C.acc; g.fillText(t('mode').toUpperCase(), 70, 450);
    const noSites = cfg.tag !== 'defuse';
    ['defuse', 'elim', 'tdm', 'dom', 'exfil', 'gungame', 'holdout', 'range'].forEach((k, i) => btnP(t(k), 70 + i * 145, 470, 138, 100, 'gm:' + k, { on: lobby.gm === k, dim: k === 'defuse' && noSites, size: 24 }));
    g.textAlign = 'center'; g.font = fB(600, 26); g.fillStyle = C.mut; g.fillText(t(lobby.gm + '_d'), pw / 2, 604);
    // bots
    g.textAlign = 'left'; g.font = fB(700, 26); g.fillStyle = C.acc; g.fillText(t('difficulty').toUpperCase(), 70, 650);
    ['normal', 'hard', 'elite'].forEach((k, i) => btnP(t(k), 70 + i * 386, 668, 368, 84, 'lvl:' + k, { on: lobby.level === k, size: 46 }));
    btnP(t('play'), 70, 778, 560, 130, 'play', { on: true, size: 86, sub: lockedPick() ? 'FULL GAME' : '' });
    btnP(t('armory'), 650, 778, 270, 130, 'armory', { gold: true, size: 40, sub: P ? `${P.tokens.toLocaleString('en-US')}` : '' });
    btnP(t('party'), 940, 778, 130, 62, 'party', { size: 24, on: VOICE.active() });
    btnP(I18N.LANGS.find(l => l[0] === I18N.lang())[1], 1080, 778, 130, 62, 'lang', { size: 24 });
    btnP(t('comfort'), 940, 846, 130, 62, 'comfort', { size: 22 });
    btnP(t('missions'), 1080, 846, 130, 62, 'missions', { size: 22, gold: true });
  } else if (kind === 'missions') {
    header(g, pw, t('missions'), '');
    const ML = MIS.list(), O = MIS.op(); let y = 222;
    const opRow = O.done ? [] : [{ id: O.stage.id, n: O.stage.n, p: O.p, r: O.stage.r, done: false }];
    for (const [lbl, arr, col] of [[t('daily'), ML.daily, C.acc], [t('weekly'), ML.weekly, C.acc], [`${t('op_name')} · ${Math.min(O.i + 1, O.total)}/${O.total}${O.done ? ' ✓' : ''}`, opRow, C.gold]]) {
      g.textAlign = 'left'; g.font = fB(700, 26); g.fillStyle = col; g.fillText(lbl.toUpperCase(), 70, y); y += 12;
      for (const m of arr) {
        g.fillStyle = 'rgba(255,255,255,.06)'; plate(g, 70, y, pw - 140, 68, 12); g.fill();
        g.fillStyle = m.done ? C.ok : C.ink; g.font = fB(700, 29); g.textAlign = 'left'; g.fillText((m.done ? '✓ ' : '') + t('mis_' + m.id).replace('{n}', m.n), 92, y + 34);
        g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(92, y + 48, pw - 360, 8); g.fillStyle = m.done ? C.ok : col; g.fillRect(92, y + 48, (pw - 360) * m.p / m.n, 8);
        g.textAlign = 'right'; g.fillStyle = C.gold; g.font = `700 29px ${MONO}`; g.fillText(`${m.p}/${m.n}  +${m.r}`, pw - 92, y + 44); y += 76;
      }
      y += 34;
    }
    btnP('◀ ' + t('menu'), 70, 860, 400, 80, 'back', { size: 36 });
  } else if (kind === 'comfort') {
    header(g, pw, t('comfort'), '');
    g.textAlign = 'left'; g.font = fB(700, 30); g.fillStyle = C.acc; g.fillText(t('turn').toUpperCase(), 70, 300);
    ['snap45', 'snap30', 'smooth'].forEach((k, i) => btnP(t(k), 70 + i * 386, 320, 368, 100, 'cf:turn:' + k, { on: COMFORT.turn === k, size: 40 }));
    g.fillStyle = C.acc; g.fillText(t('vignette').toUpperCase(), 70, 490);
    [[true, 'on'], [false, 'off']].forEach(([v, k], i) => btnP(t(k), 70 + i * 386, 510, 368, 100, 'cf:vignette:' + k, { on: COMFORT.vignette === v, size: 40 }));
    g.fillStyle = C.acc; g.fillText(t('seated').toUpperCase(), 70, 650);
    [[true, 'on'], [false, 'off']].forEach(([v, k], i) => btnP(t(k), 70 + i * 386, 665, 368, 80, 'cf:seated:' + k, { on: COMFORT.seated === v, size: 38 }));
    g.fillStyle = C.acc; g.fillText(t('physReload').toUpperCase(), 70, 790);
    [[true, 'on'], [false, 'off']].forEach(([v, k], i) => btnP(t(k), 70 + i * 386, 805, 368, 80, 'cf:physReload:' + k, { on: COMFORT.physReload === v, size: 38 }));
    btnP('◀ ' + t('menu'), 900, 805, 300, 80, 'back', { size: 36 });
  } else if (kind === 'party') {
    header(g, pw, t('party'), t('voice_d'));
    const st = VOICE.state();
    g.textAlign = 'center'; g.fillStyle = C.ink; g.font = `700 120px ${MONO}`; g.fillText(st.room || (st.entry + '____').slice(0, 4).split('').join(' '), pw / 2, 330);
    g.font = fB(600, 30); g.fillStyle = C.mut; g.fillText(st.status, pw / 2, 385);
    if (!st.room) {
      btnP('+ NEW', 140, 430, 440, 200, 'v:new', { on: true, size: 60 });
      g.textAlign = 'left'; g.font = fB(600, 24); g.fillStyle = C.mut; g.fillText('PTT · mute · report = block', 140, 680);
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', t('join')].forEach((k, i) => btnP(k, 640 + (i % 3) * 170, 420 + Math.floor(i / 3) * 104, 160, 94, i === 9 ? 'v:back' : i === 11 ? 'v:join' : 'v:d:' + k, { size: i === 11 ? 32 : 50, on: i === 11 && st.entry.length === 4 }));
    }
    else btnP(t('leave'), 440, 430, 400, 110, 'v:leave', { size: 50 });
    st.peers.slice(0, 4).forEach((p, i) => {
      const y = 580 + i * 70; g.fillStyle = C.chip; plate(g, 140, y, 1000, 60, 10); g.fill();
      g.textAlign = 'left'; g.fillStyle = p.speaking ? C.ok : C.ink; g.font = fB(700, 32); g.fillText((p.speaking ? '◉ ' : '○ ') + p.name, 170, y + 41);
      btnP(p.muted ? '🔇' : t('mute'), 800, y + 5, 150, 50, 'v:mute:' + p.id, { size: 26 }); btnP(t('report'), 970, y + 5, 150, 50, 'v:report:' + p.id, { size: 26 });
    });
    btnP('◀ ' + t('menu'), 70, 860, 300, 70, 'lobby', { size: 36 });
    g.textAlign = 'right'; g.font = fB(600, 24); g.fillStyle = C.mut; g.fillText(t('talk') + ': left grip / V', pw - 70, 905);
  } else if (kind === 'buy') {
    g.fillStyle = C.bg; plate(g, 0, 0, pw, ph, 40); g.fill(); g.strokeStyle = C.line; g.lineWidth = 3; plate(g, 3, 3, pw - 6, ph - 6, 38); g.stroke();
    g.textAlign = 'left'; g.fillStyle = C.ink; g.font = fD(700, 80); g.fillText(t('buy'), 60, 96);
    g.textAlign = 'right'; g.font = `700 48px ${MONO}`; g.fillStyle = C.ok; g.fillText(`$${me.money}`, pw - 60, 92);
    const tabs = buyTabs();
    const tw = (pw - 80) / tabs.length; tabs.forEach(([k, l], i) => btnP(l, 40 + i * tw, 124, tw - 8, 64, 'tab:' + k, { on: buyTab === k, size: tabs.length > 8 ? 22 : 30 }));
    buyItems(buyTab).forEach(([k, name, price, cat], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = 50 + col * 600, y = 214 + row * 104, own = owns(k), can = me.money >= price && !own && allowed(k);
      g.fillStyle = own ? 'rgba(127,224,138,.92)' : can ? 'rgba(255,255,255,.09)' : 'rgba(255,255,255,.03)'; plate(g, x, y, 580, 92, 14); g.fill();
      if (can) { g.strokeStyle = 'rgba(255,107,26,.6)'; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = own ? '#0a0d12' : can ? C.ink : C.mut; g.textAlign = 'left'; g.font = fD(600, 46); g.fillText(name, x + 26, y + 56);
      g.font = fB(600, 22); g.fillStyle = own ? 'rgba(10,13,18,.7)' : C.mut; g.fillText(cat, x + 28, y + 82);
      g.textAlign = 'right'; g.font = `700 34px ${MONO}`; g.fillStyle = own ? '#0a0d12' : can ? C.ok : C.mut; g.fillText(price ? `$${price}` : '—', x + 556, y + 58);
      menuP.buttons.push({ x, y, w: 580, h: 92, action: 'buy:' + k });
    });
    g.textAlign = 'center'; g.font = fB(600, 28); g.fillStyle = C.mut; g.fillText(t('close_b'), pw / 2, 930);
  } else if (kind === 'end') {
    const won = game.winner === me.team, draw = game.winner === -1 && isTdm();
    g.fillStyle = C.bg; plate(g, 0, 0, pw, ph, 40); g.fill(); g.strokeStyle = won ? C.ok : C.bad; g.lineWidth = 4; plate(g, 3, 3, pw - 6, ph - 6, 38); g.stroke();
    g.textAlign = 'center'; g.font = fD(700, 170); g.fillStyle = draw ? C.ink : won ? C.ok : C.bad; g.fillText(draw ? t('draw') : won ? t('victory') : t('defeat'), pw / 2, 210);
    g.font = `700 90px ${MONO}`; g.fillStyle = C.ink; g.fillText(`${game.score[0]} : ${game.score[1]}`, pw / 2, 320);
    g.font = fB(600, 36); g.fillStyle = C.mut; g.fillText(`K/D ${me.kills} / ${me.deaths} · ${MAPCFG.name} · ${t(GM)}`, pw / 2, 384);
    const P = SK.profile(), R = CAREER.rank();
    g.fillStyle = C.gold; g.font = fD(600, 50); g.fillText(`+${game.lastEarn || 0} ${t('tokens')} · ${P ? P.tokens.toLocaleString('en-US') : 0}`, pw / 2, 450);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(240, 480, 800, 14); g.fillStyle = C.acc; g.fillRect(240, 480, 800 * R.xp / R.next, 14);
    g.font = fB(700, 28); g.fillStyle = C.ink; g.fillText(R.name + (R.up ? '  ▲' : ''), pw / 2, 530);
    btnP(t('again'), 100, 580, 340, 150, 'again', { on: true, size: 56 }); btnP(t('armory'), 470, 580, 340, 150, 'armory', { gold: true, size: 56 }); btnP(t('menu'), 840, 580, 340, 150, 'lobby', { size: 56 });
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
  if (UNLOCK.open) { pointerLine.visible = false; edge('menutrig', trig); return; }   // the unlock board has its own pointer
  if (!ctrl.right || !menuP.mesh.parent) return;
  const o = ctrl.right.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion()));
  ray.set(o, d);
  const hit = ray.intersectObject(menuP.mesh)[0];
  pointerLine.visible = true; pointerLine.scale.z = hit ? hit.distance : 3;
  if (hit && edge('menutrig', trig)) {
    const u = hit.uv.x * menuP.pw, v = (1 - hit.uv.y) * menuP.ph;
    const b = menuP.buttons.find(b => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h);
    if (b) { sfx.click(); haptic('right', 0.3, 20); menuAction(b.action); }
  } else if (!hit) edge('menutrig', trig);
}
// free tier: the Firing Range and Team Deathmatch on Saltwell; everything else is the one-time 'Full Game' add-on
const FREE_MAPS = ['saltwell'], FREE_MODES = ['tdm', 'range'];
const UNLOCK = createUnlock({ id: 'allfront', title: 'ALLFRONT', accent: '#ff6b1a', trialSeconds: 0, endXR: () => renderer.xr.getSession() && renderer.xr.getSession().end(), enterVR: () => enterVR(), vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null, free: { run: () => { lobby.map = 'saltwell'; lobby.gm = 'tdm'; menuAction('play'); } }, onUnlock: () => { if (game.state === 'menu') refreshLobby(); } });
const lockedPick = () => !UNLOCK.full && MODE === 'play' && (!FREE_MODES.includes(lobby.gm) || (lobby.gm !== 'range' && !FREE_MAPS.includes(lobby.map)));
async function startMatch() {
  saveLobby(); GM = lobby.gm; lastLevel = lobby.level;
  hideMenus();
  await loadMap(lobby.map);
  if (GM === 'defuse' && !hasSites()) GM = 'elim';
  newMatch(lobby.level);
}
function menuAction(a) {
  if ((a === 'play' || a === 'again') && lockedPick()) { UNLOCK.allow('locked'); return; }
  if (a === 'play') { startMatch(); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  else if (a.startsWith('map:')) { const i = (MAPS.findIndex(m => m.id === lobby.map) + +a.slice(4) + MAPS.length) % MAPS.length; lobby.map = MAPS[i].id; if (MAPS[i].tag !== 'defuse' && lobby.gm === 'defuse') lobby.gm = 'elim'; refreshLobby(); }
  else if (a.startsWith('gm:')) { const k = a.slice(3); if (k === 'defuse' && MAP_BY_ID[lobby.map].tag !== 'defuse') return; lobby.gm = k; refreshLobby(); }
  else if (a.startsWith('lvl:')) { lobby.level = a.slice(4); refreshLobby(); }
  else if (a === 'lang') { I18N.nextLang(); applyLangHTML(); refreshLobby(); }
  else if (a === 'party') { if (renderer.xr.isPresenting) { drawMenu('party'); } else $('party').hidden = false; }
  else if (a === 'lobby') { if (me) { SK.takeMatchEarnings(); game.state = 'menu'; } showMainMenu(); }
  else if (a === 'again') { startMatch(); }
  else if (a === 'menu') { SK.takeMatchEarnings(); game.state = 'menu'; showMainMenu(); }
  else if (a === 'armory') openArmory();
  else if (a === 'comfort') drawMenu('comfort');
  else if (a === 'missions') drawMenu('missions');
  else if (a === 'back') drawMenu('main');
  else if (a.startsWith('cf:')) { const [, k, v] = a.split(':'); COMFORT[k] = k === 'turn' ? v : v === 'on'; saveComfort(); if (renderer.xr.isPresenting) drawMenu('comfort'); renderLobbyHTML(); }
  else if (a.startsWith('v:')) { VOICE.action(a.slice(2)); if (renderer.xr.isPresenting) drawMenu('party'); }
  else if (a.startsWith('tab:')) { buyTab = a.slice(4); drawMenu('buy'); renderBuyHTML(); }
  else if (a.startsWith('buy:')) { buy(a.slice(4)); drawMenu('buy'); renderBuyHTML(); }
}
function refreshLobby() { saveLobby(); if (renderer.xr.isPresenting) drawMenu('main'); renderLobbyHTML(); }
function attLocked(k) { const [, key, , v] = k.split(':'); return ATT.needLvl(WEAPONS[key], v) > MIS.mastery(key).lvl; }
function allowed(k) { if (k.startsWith('att:')) return !attLocked(k); return k !== 'kit' || (GM === 'defuse' && sideOf(me) === 'def'); }
function buy(k) {
  if (!me || !allowed(k)) return;
  if (k.startsWith('att:')) {
    const [, key, slot, v] = k.split(':');
    if (ATT.set(key, slot, v)) { for (const st of Object.values(me.slots)) if (st.key === key) st.att = ATT.get(key); equip(me, me.slot); sfx.click(); }
    return;
  }
  if (k === 'kevlar') { if (me.money >= GEAR.kevlar.price && me.armor < 100) { me.money -= GEAR.kevlar.price; me.armor = 100; sfx.buy(); } }
  else if (k === 'helmet') { const p = me.armor >= 100 ? 350 : GEAR.helmet.price; if (me.money >= p && !(me.helmet && me.armor >= 100)) { me.money -= p; me.armor = 100; me.helmet = true; sfx.buy(); } }
  else if (k === 'kit') { if (me.money >= GEAR.kit.price && !me.kit) { me.money -= GEAR.kit.price; me.kit = true; sfx.kit(); } }
  else if (NADES[k]) { if (me.money >= NADES[k].price && !me.nades[k] && NADE_KEYS.reduce((n, q) => n + me.nades[q], 0) < 4) { me.money -= NADES[k].price; me.nades[k] = 1; me.nadeSel = k; sfx.buy(); } }
  else if (GEAR[k]) buyGear(me, k);
  else if (me.money >= WEAPONS[k].price && !owns(k)) { me.money -= WEAPONS[k].price; giveGun(me, k); sfx.buy(); }
}
let lastLevel = 'hard', buyOpen = false, armory = null;
function openArmory() {
  if (!armory || armory.active) return;
  SK.takeMatchEarnings();
  hideMenus(); game.state = 'armory'; msgState = null; drawMsg();
  if (document.pointerLockElement) document.exitPointerLock();
  for (const e of ents) e.mesh && (e.mesh.visible = false);
  ents = []; me = null; chargeMesh.visible = false;
  if (viewGun) viewGun.visible = false;
  wrist.mesh.visible = false; hurtSphere.material.opacity = 0; flashSphere.material.opacity = 0;
  $('hud').hidden = true;
  armory.enter();
}
const BUY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];
const KEY_LABEL = (c) => c.replace('Digit', '');
function buyTabs() { return [['gear', t('gear')], ['nades', t('grenades')], ...CATS.map(([k]) => [k, t(k)]), ['mods', t('mods')]]; }
// attachments tab: options for the weapon in hand (free, kept per weapon on this device)
function modItems() {
  if (!me) return []; const key = me.gun.key, sl = ATT.slotsFor(WEAPONS[key]), out = [];
  const ml = MIS.mastery(key).lvl;
  for (const slot of ['optic', 'muzzle', 'under']) if (sl[slot]) for (const v of sl[slot]) { const need = ATT.needLvl(WEAPONS[key], v); out.push(['att:' + key + ':' + slot + ':' + v, (need > ml ? '🔒 ' : '') + t('opt_' + v), 0, t('att_' + slot) + (need > ml ? ` · ${t('mastery')} ${need}` : '')]); }
  return out;
}
function buyItems(tab) {
  if (tab === 'gear') return [['kevlar', t('kevlar'), GEAR.kevlar.price, t('gear')], ['helmet', t('helmet'), me && me.armor >= 100 && !me.helmet ? 350 : GEAR.helmet.price, t('gear')], ...(GM === 'defuse' ? [['kit', t('kit'), GEAR.kit.price, t('gear')]] : []), ['hvyarmor', t('heavyarmor'), GEAR.hvyarmor.price, t('gear')], ['medkit', t('medkit'), GEAR.medkit.price, t('gear')], ['nvg', t('nvg'), GEAR.nvg.price, t('gear')], ['drone', t('drone'), GEAR.drone.price, t('gear')]];
  if (tab === 'nades') return NADE_KEYS.map(k => [k, t(k), NADES[k].price, t('grenades')]);
  if (tab === 'mods') return modItems();
  return BUY.filter(k => WEAPONS[k].cat === tab).map(k => [k, WEAPONS[k].name, WEAPONS[k].price, t(tab)]);
}
function owns(k) { if (k.startsWith('att:')) { const [, key, slot, v] = k.split(':'); return ATT.get(key)[slot] === v; } return k === 'kevlar' ? me.armor >= 100 : k === 'helmet' ? me.armor >= 100 && me.helmet : k === 'kit' ? me.kit : NADES[k] ? me.nades[k] > 0 : GEAR[k] ? gearOwned(me, k) : !!(me.slots && me.slots[slotOf(k)] && me.slots[slotOf(k)].key === k); }
function canBuy() {
  if (!me || !me.alive || GM === 'gungame') return false;
  if (GM === 'range') return game.state === 'live';
  if (GM === 'holdout') return game.state === 'live' && game.hold === 'inter';
  return game.state === 'buy' || (isTdm() && game.state === 'live' && game.t - me.spawnT < SPAWN_BUY);
}
function renderPartyHTML() {
  const el = $('party'); if (!el) return;
  const st = VOICE.state();
  el.querySelector('.pcode').textContent = st.room || '— — — —';
  el.querySelector('.pstatus').textContent = st.status;
  el.querySelector('.pjoin').hidden = !!st.room; el.querySelector('.pleave').hidden = !st.room;
  el.querySelector('.ppeers').innerHTML = st.peers.map(p => `<li class="${p.speaking ? 'on' : ''}"><span>${p.speaking ? '◉' : '○'} ${esc(p.name)}</span><button data-act="v:mute:${esc(p.id)}">${p.muted ? '🔇' : esc(t('mute'))}</button><button data-act="v:report:${esc(p.id)}">${esc(t('report'))}</button></li>`).join('') || `<li class="empty">${esc(t('voice_d'))}</li>`;
}
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; $('menu').hidden = true; $('end').hidden = true; $('party').hidden = true; toggleBuy(false); }
function showMainMenu() {
  for (const e of ents) e.mesh && (e.mesh.visible = false);
  ents = []; me = null; chargeMesh.visible = false; clearNades();
  rig.position.set(0, 0, 14); rig.rotation.set(0, 0, 0); camera.position.set(0, renderer.xr.isPresenting ? 0 : 1.65, 0); camera.rotation.set(0, 0, 0);
  if (renderer.xr.isPresenting) { drawMenu('main'); placeMenu(); } else { $('menu').hidden = false; renderLobbyHTML(); }
  $('end').hidden = true; $('hud').hidden = true;
}
function showEnd() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (renderer.xr.isPresenting) { drawMenu('end'); placeMenu(); }
  else {
    const won = game.winner === me.team, draw = game.winner === -1 && isTdm(), R = CAREER.rank();
    const el = $('end'); el.hidden = false; el.className = 'panel ' + (draw ? '' : won ? 'won' : 'lost');
    el.querySelector('h2').textContent = draw ? t('draw') : won ? t('victory') : t('defeat');
    el.querySelector('.score').textContent = `${game.score[0]} : ${game.score[1]}`;
    el.querySelector('.kd').textContent = `K/D ${me.kills} / ${me.deaths} · ${MAPCFG.name} · ${t(GM)}`;
    el.querySelector('.tokens').textContent = `+${game.lastEarn || 0} ${t('tokens')} · ${SK.profile().tokens.toLocaleString('en-US')}` + ((game.misDone || []).length ? ` · ✦ ${game.misDone.length} ${t('missions')}` : '');
    el.querySelector('.rank b').textContent = R.name + (R.up ? ' ▲' : ''); el.querySelector('.rank i').style.width = (100 * R.xp / R.next) + '%';
  }
}
function toggleBuy(open) {
  buyOpen = open && canBuy();
  if (renderer.xr.isPresenting) { if (buyOpen) { drawMenu('buy'); placeMenu(1.5); } else if (menuP.kind === 'buy') { scene.remove(menuP.mesh); pointerLine.visible = false; } }
  $('buy').hidden = !buyOpen || renderer.xr.isPresenting;
  if (buyOpen && !renderer.xr.isPresenting) { renderBuyHTML(); if (document.pointerLockElement) document.exitPointerLock(); }
}
function renderBuyHTML() {
  const el = $('buylist'); if (!el || !me) return;
  $('buytabs').innerHTML = buyTabs().map(([k, l], i) => `<button data-tab="${k}" class="${buyTab === k ? 'on' : ''}"><kbd>F${i + 1}</kbd>${esc(l)}</button>`).join('');
  const items = buyItems(buyTab).map((it, i) => [...it, BUY_KEYS[i] ? KEY_LABEL(BUY_KEYS[i]) : '']);
  el.innerHTML = items.map(([k, n, p, cat, key]) => {
    const w = WEAPONS[k], stats = w ? `<i style="--d:${Math.min(100, w.dmg * (w.pellets || 1) / 1.7)}%"></i><i style="--d:${Math.min(100, 6 / w.rate)}%"></i>` : '';
    return `<button data-buy="${k}" ${(me.money < p && !owns(k)) || !allowed(k) ? 'disabled' : ''} class="${owns(k) ? 'own' : ''}"><kbd>${key}</kbd><span>${esc(n)}<small>${esc(cat)}</small><em>${stats}</em></span><b>${p ? '$' + p : '—'}</b></button>`;
  }).join('');
  $('buymoney').textContent = '$' + me.money;
}
function renderLobbyHTML() {
  const cfg = MAP_BY_ID[lobby.map], P = SK.profile(), R = CAREER.rank();
  $('maps').innerHTML = MAPS.map(m => `<button data-map="${m.id}" class="${m.id === lobby.map ? 'on' : ''}"><img src="maps/${m.id}.jpg" alt="" loading="lazy" onerror="this.remove()"><b>${esc(m.name)}</b><small>${esc(m.place)}</small>${m.tag === 'defuse' ? '<i>A/B</i>' : ''}${!UNLOCK.full && !FREE_MAPS.includes(m.id) ? '<em class="lk">FULL</em>' : ''}</button>`).join('');
  const ML = MIS.list(), mrow = (m) => `<div class="m ${m.done ? 'done' : ''}">${esc(t('mis_' + m.id).replace('{n}', m.n))}<small>${m.done ? '✓' : '+' + m.r}</small><i><b style="width:${100 * m.p / m.n}%"></b></i></div>`;
  if ($('missions')) $('missions').innerHTML = (MIS.streak() ? `<div class="streak">🔥 ${esc(t('streak').replace('{n}', MIS.streak()))}${checkinMsg ? ` <small>+${checkinMsg.reward}</small>` : ''}</div>` : '') + `<h4>${esc(t('daily'))}</h4>` + ML.daily.map(mrow).join('') + `<h4>${esc(t('weekly'))}</h4>` + ML.weekly.map(mrow).join('') + (() => { const O = MIS.op(); return `<h4 class="op">${esc(t('op_name'))} · ${Math.min(O.i + 1, O.total)}/${O.total}${O.done ? ' ✓' : ''}</h4>` + (O.done ? '' : mrow({ id: O.stage.id, n: O.stage.n, p: O.p, r: O.stage.r, done: false })); })();
  $('modes').innerHTML = [['defuse'], ['elim'], ['tdm'], ['dom'], ['exfil'], ['gungame'], ['holdout'], ['range']].map(([k]) => `<button data-gm="${k}" class="${lobby.gm === k ? 'on' : ''}" ${k === 'defuse' && cfg.tag !== 'defuse' ? 'disabled' : ''}><b>${esc(t(k))}</b><small>${esc(t(k + '_d'))}</small>${!UNLOCK.full && !FREE_MODES.includes(k) ? '<em class="lk">FULL</em>' : ''}</button>`).join('');
  if ($('comfort')) $('comfort').innerHTML = [['turn', ['snap45', 'snap30', 'smooth']], ['vignette', ['on', 'off']], ['seated', ['on', 'off']], ['physReload', ['on', 'off']]].map(([k, vals]) => `<span class="cfg"><small>${esc(t(k))}</small>${vals.map(v => `<button data-act="cf:${k}:${v}" class="${(k === 'turn' ? COMFORT.turn === v : COMFORT[k] === (v === 'on')) ? 'on' : ''}">${esc(t(v))}</button>`).join('')}</span>`).join('');
  $('levels').innerHTML = ['normal', 'hard', 'elite'].map(k => `<button data-lvl="${k}" class="${lobby.level === k ? 'on' : ''}">${esc(t(k))}</button>`).join('');
  $('ptokens').textContent = P ? P.tokens.toLocaleString('en-US') : '0';
  $('prank').textContent = R.name; $('pxp').style.width = (100 * R.xp / R.next) + '%';
  $('langsel').value = I18N.lang();
}
function applyLangHTML() {
  document.documentElement.classList.toggle('sysfont', I18N.needsSystemFont());
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  if (me && buyOpen) renderBuyHTML();
}

let msgState = null;
// ---------- streak rewards (respawn modes): kills in one life unlock Recon Sweep (3), Mortar Barrage (5), Sentry (7) ----------
// Rewards queue up and are called in with T (VR: hold Y). Kills made by the rewards themselves do not count toward the next.
const KS = [{ k: 3, id: 'ks_recon' }, { k: 5, id: 'ks_mortar' }, { k: 7, id: 'ks_sentry' }];
const KS_MORTAR = { name: 'Mortar', reward: 100, pen: 0.75, dmg: 125 }, KS_SENTRY = { name: 'Sentry', reward: 100, pen: 0.35, dmg: 16 }, BARREL_W = { name: 'Barrel', reward: 150, pen: 0.6, dmg: 110 };
const ksFx = { shells: [], sentries: [] };
function ksKill() {
  if (!(isTdm() && GM !== 'range')) return;
  me.streak = (me.streak || 0) + 1; const r = KS.find(x => x.k === me.streak); if (!r) return;
  (me.ks ||= []).push(r.id); MIS.event('streak'); sfx.buy(); haptic('left', 0.5, 60);
  showMsg(`★ ${t(r.id)}`, renderer.xr.isPresenting ? t('ks_use_vr') : t('ks_use'), 2.2, C.gold);
}
// one explosion for mortar shells and barrels: light, smoke, shake, falloff damage behind cover-aware line checks
function bigBlast(p, owner, R, D, w) {
  const camD = camWorld().distanceTo(p);
  if (CAPTURE) (window.__ev ||= []).push({ t: director.clock || 0, type: 'frag', d: +camD.toFixed(1) });
  puff(TEX_FLASH, p.clone().setY(p.y + 0.4), 3, 0.35, 2, true); puff(TEX_DUST, p.clone().setY(p.y + 0.6), 3.8, 1.6, 1.8); puff(TEX_FIRE, p.clone().setY(p.y + 0.6), 2, 0.45, 1.8, true);
  puff(TEX_DARK, p.clone().setY(p.y + 1.2), 2.6, 3, 2, false, new THREE.Vector3(0, 1, 0));
  muzzleLight.color.set(0xffa050); muzzleLight.position.copy(p).setY(p.y + 0.6); muzzleLight.intensity = 50; shockwave(p, R * 1.1);
  sfx.frag(SPECTATE ? null : { x: p.x, z: p.z }); if (!SPECTATE && camD < 9) sfx.deafen(clamp(1 - camD / 9, 0, 1)); shake = Math.max(shake, clamp(1 - camD / 18, 0, 0.6));
  const top = p.clone().setY(p.y + 0.35);
  for (const e of ents) {
    if (!e.alive || (owner && e.team === owner.team && e !== owner)) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > R) continue;
    if (!MAP.lineClear(top, new THREE.Vector3(e.x, 1.1, e.z)) && !MAP.lineClear(top, new THREE.Vector3(e.x, 0.4, e.z))) continue;
    const dmg = D * Math.pow(1 - d / R, 1.2) * (e === owner ? 0.5 : 1); if (dmg > 1) damage(e, owner || e, dmg, 'body', w);
  }
  for (const b of barrels) if (!b.dead && b.fuse == null && Math.hypot(b.x - p.x, b.z - p.z) < R * 0.75) { b.fuse = 0.18 + rnd() * 0.2; b.by = owner; }   // chain reaction
}
const sentryMat = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.55, metalness: 0.6 }), sentryLed = new THREE.MeshBasicMaterial({ color: 0x46e0ff });
function makeSentry() {
  const g = new THREE.Group(), head = new THREE.Group();
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.62, 6), sentryMat), a = i * Math.PI * 2 / 3; l.position.set(Math.sin(a) * 0.17, 0.27, Math.cos(a) * 0.17); l.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5); g.add(l); }
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.34), sentryMat); head.add(body);
  const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.42, 8), sentryMat); brl.rotation.x = Math.PI / 2; brl.position.set(0, 0.02, -0.34); head.add(brl);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.14), sentryMat); box.position.set(0.15, -0.02, 0.02); head.add(box);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.01), sentryLed); eye.position.set(0, 0.06, -0.171); head.add(eye);
  head.position.y = 0.62; g.add(head); return { g, head };
}
function useKs() {
  if (!me || !me.alive || SPECTATE || !me.ks || !me.ks.length || game.state !== 'live') return;
  const id = me.ks.shift(); haptic('right', 0.5, 50);
  if (id === 'ks_recon') {
    for (const e of ents) if (e.team !== me.team && e.alive) e.revealT = Math.max(e.revealT || 0, 7);
    for (const b of ents) if (b.team === me.team && !b.isPlayer && b.alive) { const en = enemiesOf(b)[0]; if (en) b.lastSeen = { x: en.x, z: en.z, t: game.t }; }
    sfx.beep(null); setTimeout(() => sfx.beep(null), 180); showMsg(t('ks_recon'), '', 1.6, '#46e0ff');
  } else if (id === 'ks_mortar') {
    const vr = renderer.xr.isPresenting; let o, d;
    if (vr && ctrl.right) { o = muzzleWorld(); d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); } else { o = camWorld().clone(); d = dirFrom(me.yaw, me.pitch); }
    const L = Math.min(MAP.rayMap(o.x, o.y, o.z, d.x, d.y, d.z, 90), 90) - 0.3, x = o.x + d.x * L, z = o.z + d.z * L;
    addPing(me, x, z, true);
    for (let i = 0; i < 4; i++) { const c = MAP.collide(x + rr(-3, 3), z + rr(-3, 3), 0.1); ksFx.shells.push({ x: c.x, z: c.z, t: 1.6 + i * 0.5, whistle: false }); }
    sfx.thunk(null); showMsg(t('ks_mortar'), '', 1.4, '#ff9f2e');
  } else if (id === 'ks_sentry') {
    const f = dirFrom(me.yaw, 0), c = MAP.collide(me.x + f.x * 1.1, me.z + f.z * 1.1, 0.35), m = makeSentry();
    m.g.position.set(c.x, gyx(c.x), c.z); scene.add(m.g); ksFx.sentries.push({ x: c.x, z: c.z, yaw: me.yaw, t: 32, cd: 0, scan: 0, tgt: null, ...m });
    sfx.click(); showMsg(t('ks_sentry'), '', 1.4, '#46e0ff');
  }
}
function updateKs(dt) {
  for (let i = ksFx.shells.length - 1; i >= 0; i--) {
    const s = ksFx.shells[i]; s.t -= dt;
    if (!s.whistle && s.t < 0.7) { s.whistle = true; sfx.spin && sfx.spin({ x: s.x, z: s.z }, 1); }
    if (s.t <= 0) { ksFx.shells.splice(i, 1); bigBlast(new THREE.Vector3(s.x, gyx(s.x) + 0.1, s.z), s.by || me, 6.5, KS_MORTAR.dmg, KS_MORTAR); }
  }
  for (let i = ksFx.sentries.length - 1; i >= 0; i--) {
    const s = ksFx.sentries[i]; s.t -= dt;
    if (s.t <= 0 || game.state === 'over' || !me) { scene.remove(s.g); ksFx.sentries.splice(i, 1); continue; }
    const eye = new THREE.Vector3(s.x, gyx(s.x) + 0.66, s.z);
    if ((s.scan -= dt) <= 0) {
      s.scan = 0.25; s.tgt = null; let bd = 22;
      for (const e of ents) { if (e.team === me.team || !e.alive) continue; const d = Math.hypot(e.x - s.x, e.z - s.z); if (d < bd && MAP.lineClear(eye, new THREE.Vector3(e.x, gy(e) + 1.2, e.z))) { bd = d; s.tgt = e; } }
    }
    if (s.tgt && s.tgt.alive) {
      const want = yawTo(s.tgt.x - s.x, s.tgt.z - s.z); let dy = want - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); s.yaw += clamp(dy, -dt * 4, dt * 4);
      if (Math.abs(dy) < 0.12 && (s.cd -= dt) <= 0) {
        s.cd = 0.13; const tp = new THREE.Vector3(s.tgt.x, gy(s.tgt) + 1.15, s.tgt.z), mz = eye.clone().add(dirFrom(s.yaw, 0).multiplyScalar(0.4));
        const hit = rnd() < 0.42; tracer(mz, hit ? tp : tp.clone().add(new THREE.Vector3(rr(-0.6, 0.6), rr(-0.3, 0.5), rr(-0.6, 0.6))));
        puff(TEX_FLASH, mz, 0.14, 0.05, 0.5, true); sfx.shot('smg', { x: s.x, z: s.z });
        if (hit) damage(s.tgt, me, KS_SENTRY.dmg, rnd() < 0.15 ? 'head' : 'body', KS_SENTRY);
        s.tgt.lastSeen = { x: s.x, z: s.z, t: game.t };
      }
    } else s.yaw += dt * 0.7;   // idle sweep
    s.head.rotation.y = s.yaw;
  }
}
function clearKs() { for (const s of ksFx.sentries) scene.remove(s.g); ksFx.sentries.length = 0; ksFx.shells.length = 0; }

// ---------- explosive barrels: a few per map; bullets or blasts set them off, and they chain ----------
const barrels = [];
const barrelMat = new THREE.MeshStandardMaterial({ color: 0xa3241b, roughness: 0.55, metalness: 0.5 }), barrelBand = new THREE.MeshStandardMaterial({ color: 0xe8b21a, roughness: 0.5, metalness: 0.3 });
function setupBarrels() {
  for (const b of barrels) scene.remove(b.mesh); barrels.length = 0;
  if (!MAP || GM === 'range') return;
  let seed = hash32(MAPCFG.id); const sr = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const spawns = MAP.SPAWNS.atk.concat(MAP.SPAWNS.def), spots = MAP.HOLDLIST.filter(h => spawns.every(s => Math.hypot(s[0] - h[0], s[1] - h[1]) > 9));
  for (let i = 0; i < Math.min(5, spots.length); i++) {
    const h = spots[Math.floor(sr() * spots.length)], a = sr() * Math.PI * 2, c = MAP.collide(h[0] + Math.sin(a) * 1.4, h[1] + Math.cos(a) * 1.4, 0.4);
    if (barrels.some(b => Math.hypot(b.x - c.x, b.z - c.z) < 3)) continue;
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 18), barrelMat);
    body.position.y = 0.44; g.add(body);
    for (const y of [0.22, 0.66]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.014, 6, 24), barrelMat); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.292, 0.292, 0.12, 18, 1, true), barrelBand); band.position.y = 0.44; g.add(band);
    g.position.set(c.x, gyx(c.x), c.z); g.rotation.y = sr() * 6; scene.add(g);
    barrels.push({ x: c.x, z: c.z, hp: 30, mesh: g, fuse: null, dead: false, by: null });
  }
}
function hash32(str) { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
function hitBarrel(o, dir, maxT) {   // ray vs upright capsule-ish cylinder (r 0.3, 0..0.9 m)
  let best = null;
  for (const b of barrels) {
    if (b.dead) continue;
    const ox = o.x - b.x, oz = o.z - b.z, A = dir.x * dir.x + dir.z * dir.z, B = ox * dir.x + oz * dir.z, Cc = ox * ox + oz * oz - 0.09, disc = B * B - A * Cc;
    if (A < 1e-6 || disc < 0) continue; const tt = (-B - Math.sqrt(disc)) / A; if (tt <= 0 || tt >= maxT) continue;
    const y = o.y + dir.y * tt - gyx(b.x); if (y < 0 || y > 0.9) continue;
    if (!best || tt < best.t) best = { b, t: tt };
  }
  return best;
}
function updateBarrels(dt) {
  for (const b of barrels) {
    if (b.dead || b.fuse == null) continue;
    b.fuse -= dt; if (b.fuse > 0) { if (rnd() < 0.5) puff(TEX_FIRE, new THREE.Vector3(b.x, gyx(b.x) + 0.95, b.z), 0.3, 0.3, 1.2, true); continue; }
    b.dead = true; scene.remove(b.mesh); bigBlast(new THREE.Vector3(b.x, gyx(b.x) + 0.4, b.z), b.by, 5.5, BARREL_W.dmg, BARREL_W);
  }
}

// ---------- loot: fallen enemies drop ammo or a field dressing; walk over it, or in VR point the left hand and grip to pull it in ----------
const loot = [];
const lootMat = [new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.7 }), new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.6 })], lootMark = [new THREE.MeshBasicMaterial({ color: 0xe8b21a }), new THREE.MeshBasicMaterial({ color: 0xd42a2a })];
function dropLoot(v) {
  if (SPECTATE || !me || rnd() > 0.7) return;
  const kind = rnd() < 0.78 ? 0 : 1, g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(kind ? 0.2 : 0.26, kind ? 0.08 : 0.14, kind ? 0.14 : 0.16), lootMat[kind]); g.add(box);
  if (kind) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.082, 0.03), lootMark[1]), b2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.082, 0.1), lootMark[1]); g.add(a, b2); }
  else { const st = new THREE.Mesh(new THREE.BoxGeometry(0.262, 0.03, 0.162), lootMark[0]); g.add(st); }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_FLASH, color: kind ? 0xff6a6a : 0xffd36a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.setScalar(0.5); g.add(glow);
  g.position.set(v.x, gy(v) + 0.25, v.z); scene.add(g); loot.push({ kind, g, x: v.x, z: v.z, t: 25, fly: null });
  if (loot.length > 14) { scene.remove(loot[0].g); loot.shift(); }
}
function takeLoot(l) {
  if (l.kind === 0) { for (const st of Object.values(me.slots || {})) { const W = WEAPONS[st.key]; if (W.melee) continue; st.reserve = Math.min(W.reserve * 2, st.reserve + Math.max(W.mag, 1)); } showMsg('', '+ ' + t('ammo'), 0.9, C.mut); }
  else { me.hp = Math.min(100, me.hp + 30); showMsg('', '+30 HP', 0.9, C.ok); }
  sfx.kit(); haptic('left', 0.4, 40);
}
function tryPull() {
  if (!ctrl.left || !me || !me.alive) return false;
  const o = ctrl.left.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.left.getWorldQuaternion(new THREE.Quaternion()));
  let best = null, ba = 0.22;
  for (const l of loot) { if (l.fly) continue; const v = l.g.position.clone().sub(o), dist = v.length(); if (dist > 12) continue; const a = v.normalize().angleTo(d); if (a < ba) { ba = a; best = l; } }
  if (!best) return false;
  best.fly = { t: 0, from: best.g.position.clone() }; haptic('left', 0.6, 40); sfx.click(); return true;
}
function updateLoot(dt) {
  const vr = renderer.xr.isPresenting, hand = vr && ctrl.left ? ctrl.left.getWorldPosition(new THREE.Vector3()) : null;
  for (let i = loot.length - 1; i >= 0; i--) {
    const l = loot[i]; l.t -= dt;
    if (l.t <= 0 || game.state === 'over') { scene.remove(l.g); loot.splice(i, 1); continue; }
    if (l.fly && hand) {   // arc into the open hand
      l.fly.t += dt / 0.38; const k = Math.min(1, l.fly.t), p = l.fly.from.clone().lerp(hand, k); p.y += Math.sin(k * Math.PI) * 0.6; l.g.position.copy(p);
      if (k >= 1) { takeLoot(l); scene.remove(l.g); loot.splice(i, 1); }
      continue;
    }
    l.g.rotation.y += dt * 1.2; l.g.position.y = gyx(l.x) + 0.22 + Math.sin(game.t * 3 + l.x) * 0.04;
    if (me && me.alive && !SPECTATE && Math.hypot(me.x - l.x, me.z - l.z) < 1.1) { takeLoot(l); scene.remove(l.g); loot.splice(i, 1); }
  }
}
function clearLoot() { for (const l of loot) scene.remove(l.g); loot.length = 0; }

// ---------- pings: mark a spot or a sighted enemy for the squad (desktop Z, VR hold right stick) ----------
// Pings are static markers (no wallhack): a white diamond + light pillar for "go here", a red one for "enemy seen here".
// Friendly bots answer a location ping (the two nearest move up) and call out enemies they spot.
const pings = [];
const pingTex = (enemy) => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = enemy ? 'rgba(60,8,6,.82)' : 'rgba(10,12,16,.75)'; g.beginPath(); g.moveTo(64, 8); g.lineTo(118, 62); g.lineTo(64, 116); g.lineTo(10, 62); g.closePath(); g.fill();
  g.strokeStyle = enemy ? '#ff4a3a' : '#ffffff'; g.lineWidth = 7; g.stroke();
  g.fillStyle = enemy ? '#ff4a3a' : '#ffffff'; g.font = '900 60px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(enemy ? '!' : '▼', 64, enemy ? 66 : 70);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
};
const PING_TEX = [pingTex(false), pingTex(true)];
const pingBeamGeo = new THREE.CylinderGeometry(0.03, 0.03, 3, 6, 1, true); pingBeamGeo.translate(0, 1.5, 0);
function addPing(who, x, z, enemy, y) {
  for (let i = pings.length - 1; i >= 0; i--) if (pings[i].who === who) { scene.remove(pings[i].g); pings.splice(i, 1); }
  const g = new THREE.Group(), gyv = gyx(x), col = enemy ? 0xff4a3a : who === me ? 0xffffff : TEAMS[who.team].color;
  g.position.set(x, gyv, z);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: PING_TEX[enemy ? 1 : 0], depthTest: false, depthWrite: false, transparent: true, color: who === me || enemy ? 0xffffff : col }));
  sp.position.y = enemy ? Math.max(1.9, (y ?? gyv + 1.6) - gyv + 0.45) : 1.2; sp.renderOrder = 31; g.add(sp);
  const beam = new THREE.Mesh(pingBeamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  if (!enemy) g.add(beam);
  scene.add(g); pings.push({ who, g, sp, beam, t: enemy ? 5 : 7, enemy, x, z });
  if (!SPECTATE && me) { sfx.beep(who === me ? null : { x, z }); if (who !== me) feedNote(`${who.name}: ${t(enemy ? 'ping_enemy' : 'ping_here')}`); }
  return pings[pings.length - 1];
}
function feedNote(txt) { game.feed.unshift({ t: game.t, note: txt }); if (game.feed.length > 5) game.feed.pop(); }
function playerPing() {
  if (!me || !me.alive || SPECTATE) return;
  const vr = renderer.xr.isPresenting; let o, d;
  if (vr && ctrl.right) { o = muzzleWorld(); d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
  else { o = camWorld().clone(); d = dirFrom(me.yaw, me.pitch); }
  const dm = MAP.rayMap(o.x, o.y, o.z, d.x, d.y, d.z, 90), h = hitEnts(me, o, d, dm);
  if (h.ent && h.ent.team !== me.team) {
    const e = h.ent; game.intel[me.team] = { x: e.x, z: e.z, t: game.t };
    for (const b of ents) if (b.team === me.team && !b.isPlayer && b.alive) b.lastSeen = { x: e.x, z: e.z, t: game.t };
    addPing(me, e.x, e.z, true, eyeY(e)); MIS.event('ping');
  } else {
    const L = Math.min(dm, 90) - 0.25, x = o.x + d.x * L, z = o.z + d.z * L;
    addPing(me, x, z, false);
    ents.filter(b => b.team === me.team && !b.isPlayer && b.alive && !b.target).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 2).forEach(b => { b.pingGoal = { x, z, t: game.t }; b.path = null; });
  }
  haptic('right', 0.3, 30);
}
function updatePings(dt) {
  const c = camWorld();
  for (let i = pings.length - 1; i >= 0; i--) {
    const p = pings[i]; p.t -= dt;
    if (p.t <= 0 || game.state === 'over') { scene.remove(p.g); p.sp.material.dispose(); pings.splice(i, 1); continue; }
    const dist = Math.hypot(c.x - p.x, c.z - p.z), k = Math.min(1, p.t), s = 0.22 + dist * 0.028;
    p.sp.scale.set(s, s, 1); p.sp.material.opacity = k; if (p.beam.parent) p.beam.material.opacity = 0.35 * k * (0.7 + 0.3 * Math.sin(game.t * 6));
  }
}
function clearPings() { for (const p of pings) scene.remove(p.g); pings.length = 0; }
// ---------- death recap (who, with what, from where, and the damage traded this life) ----------
let recapT = 0, recapLine = '';
function showRecap(a, w, part) {
  const el = $('recap'); if (!el) return;
  const self = a === me || !a || a.team === undefined || a.team < 0;
  const dist = self ? 0 : Math.round(Math.hypot(a.x - me.x, a.z - me.z));
  const rows = [...(me.recap || new Map()).entries()].sort((x, y) => (y[1].dealt + y[1].taken) - (x[1].dealt + x[1].taken)).slice(0, 5);
  recapLine = self ? `${t('recap_self')} · ${w.name}` : `${a.name} · ${w.name} · ${dist} m${part === 'head' ? ' · HS' : ''} · ${a.alive ? Math.ceil(a.hp) + ' HP' : '✝'}`;
  el.innerHTML = `<div class="rh"><small>${esc(t('recap_by'))}</small><b>${esc(self ? t('recap_self') : a.name)}</b><span>${esc(w.name)}${self ? '' : ` · ${dist} m${part === 'head' ? ' · <i>HS</i>' : ''}`}</span>${self ? '' : `<em>${a.alive ? Math.ceil(a.hp) + ' HP' : '✝'}</em>`}</div>`
    + `<table><tr><th></th><th>${esc(t('recap_dealt'))}</th><th>${esc(t('recap_taken'))}</th></tr>${rows.map(([o, r]) => `<tr class="${o === a ? 'k' : ''}"><td>${esc(o.name)}</td><td>${Math.round(r.dealt)} <small>×${r.dh}</small></td><td>${Math.round(r.taken)} <small>×${r.th}</small></td></tr>`).join('')}</table>`;
  el.hidden = false; recapT = 5.5;
  if (renderer.xr.isPresenting) showMsg(t('eliminated'), recapLine, 4.5, '#ff6a55');   // VR: the recap rides on the message panel
}
function hideRecap() { const el = $('recap'); if (el) el.hidden = true; recapT = 0; }
function showMsg(title, sub, dur, color) { msgState = { title, sub, until: game.t + dur, color }; drawMsg(); }
function drawMsg() {
  const { g, pw, ph } = msgP; g.clearRect(0, 0, pw, ph);
  const el = $('msg');
  if (!msgState || game.t > msgState.until) { msgP.tex.needsUpdate = true; el.hidden = true; return; }
  g.textAlign = 'center';
  if (msgState.title) { g.fillStyle = 'rgba(9,12,17,.7)'; const tw = Math.min(pw - 40, g.measureText ? 900 : 900); plate(g, (pw - tw) / 2, 20, tw, 128, 18); g.fill(); g.fillStyle = msgState.color; g.fillRect((pw - tw) / 2, 20, 8, 128); }
  g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 14;
  g.fillStyle = msgState.color; g.font = fD(700, 124); g.fillText(msgState.title, pw / 2, 126);
  g.fillStyle = C.ink; g.font = fB(700, 44); g.fillText(msgState.sub, pw / 2, 212);
  g.shadowBlur = 0;
  msgP.tex.needsUpdate = true;
  el.hidden = false; el.querySelector('b').textContent = msgState.title; el.querySelector('b').style.color = msgState.color; el.querySelector('span').textContent = msgState.sub;
}
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
function timerText() {
  if (game.state === 'buy') return t('buy') + ' ' + Math.ceil(game.buyT);
  if (game.state === 'planted') return '◆ ' + Math.ceil(game.charge.fuse);
  if (GM === 'holdout') return game.hold === 'inter' ? t('wave') + ' ' + ((game.wave || 0) + 1) + ' · ' + Math.ceil(Math.max(0, game.holdT)) : t('wave') + ' ' + game.wave;
  if (GM === 'range') return t('range');
  if (GM === 'exfil') return ex.phase === 'hold' ? '⇪ ' + Math.ceil(ex.holdT) : `▣ ${ex.got}/${ex.need} · ${fmtT(game.roundT)}`;
  return fmtT(game.roundT);
}
function roleLine() {
  if (isTdm()) return t(GM);
  if (GM === 'elim') return t('elim') + ' · ' + (sideOf(me) === 'atk' ? t('attack') : t('defend'));
  if (sideOf(me) === 'atk') return game.charge.carrier === me ? t('carry') + ' · ' + t('plant_h') : t('attack');
  return game.charge.state === 'planted' ? t('defuse_h') : t('defend') + (me.kit ? ' · ' + t('kit') : '');
}
function drawWrist() {
  const { g, pw, ph } = wrist; g.clearRect(0, 0, pw, ph);
  g.fillStyle = C.bg; plate(g, 0, 0, pw, ph, 26); g.fill(); g.fillStyle = C.acc; g.fillRect(0, 70, 6, 120);
  g.textAlign = 'left'; g.font = `700 44px ${MONO}`;
  g.fillStyle = TEAMS[0].css; g.fillText(scoreL(), 24, 54); g.fillStyle = C.ink; g.textAlign = 'center'; g.font = fD(600, 52); g.fillText(timerText(), pw / 2, 56);
  g.textAlign = 'right'; g.font = `700 44px ${MONO}`; g.fillStyle = TEAMS[1].css; g.fillText(scoreR(), pw - 24, 54);
  g.textAlign = 'left'; g.fillStyle = me.hp > 30 ? C.ink : C.bad; g.font = `800 80px ${MONO}`; g.fillText(Math.ceil(me.hp), 24, 150);
  g.font = fB(700, 26); g.fillStyle = C.mut; g.fillText(`HP · ${me.helmet ? '⛑ ' : ''}${Math.ceil(me.armor)}${me.heavy ? ' HVY' : ''}${me.medkit > 0 ? ' ✚MED' : ''}${me.drone > 0 ? ' DRN' : ''}${me.nvg ? (nvOn ? ' NV●' : ' NV') : ''}`, 26, 186);
  const w = WEAPONS[me.gun.key];
  g.textAlign = 'right'; g.fillStyle = C.ink; g.font = `800 80px ${MONO}`; g.fillText(w.melee ? '∞' : me.reload > 0 ? '··' : vrMag.out ? (vrMag.held ? '⇧' : '⤓') : me.gun.mag, pw - 24, 150);
  g.font = fB(700, 24); g.fillStyle = C.mut; g.fillText(`/ ${me.gun.reserve}  ${w.name}`, pw - 24, 186);
  if (w.beam || w.spinup) { g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(pw - 200, 196, 176, 8); g.fillStyle = w.beam ? (me.lock ? C.bad : C.acc2) : C.acc; g.fillRect(pw - 200, 196, 176 * (w.beam ? me.heat : me.spin), 8); }
  g.textAlign = 'left'; g.fillStyle = C.ok; g.font = `700 38px ${MONO}`; g.fillText('$' + me.money, 24, 246);
  g.textAlign = 'right'; g.fillStyle = sideOf(me) === 'atk' ? C.acc : C.acc2; g.font = fD(600, 40); g.fillText(isTdm() ? t(GM) : sideOf(me) === 'atk' ? (game.charge.carrier === me ? t('attack') + ' ◆' : t('attack')) : t('defend') + (me.kit ? ' ✚' : ''), pw - 24, 246);
  g.textAlign = 'left'; g.font = fB(700, 22); g.fillStyle = C.mut; g.fillText(NADE_KEYS.filter(k => me.nades[k]).map(k => (me.nadeSel === k ? '▸' : '') + NADES[k].short).join('  ') || '—', 24, 296);
  const prog = me.plantT > 0 ? me.plantT / PLANT_TIME : me.defuseT > 0 ? me.defuseT / (me.kit ? KIT_DEFUSE : DEFUSE_TIME) : 0;
  if (prog) { g.fillStyle = '#333'; g.fillRect(24, 266, pw - 48, 14); g.fillStyle = C.acc; g.fillRect(24, 266, (pw - 48) * prog, 14); }
  wrist.tex.needsUpdate = true;
}
const $ = (id) => document.getElementById(id);
function drawHTMLHud() {
  const hud = $('hud'); hud.hidden = !me || game.state === 'menu' || game.state === 'over' || renderer.xr.isPresenting;
  if (hud.hidden) return;
  $('sc0').textContent = scoreL(); $('sc1').textContent = scoreR(); $('timer').textContent = timerText();
  $('timer').classList.toggle('planted', game.state === 'planted');
  $('hp').textContent = Math.ceil(me.hp); $('armor').textContent = Math.ceil(me.armor); $('helm').hidden = !me.helmet; $('kitic').hidden = !me.kit;
  $('hpbar').style.width = me.hp + '%'; $('hpbox').classList.toggle('low', me.hp <= 30);
  const w = WEAPONS[me.gun.key];
  $('ammo').innerHTML = w.melee ? '∞' : me.reload > 0 ? '<small>reload</small>' : `${me.gun.mag}<small>/${me.gun.reserve}</small>`; $('wname').textContent = w.name;
  $('heat').hidden = !(w.beam || w.spinup); if (w.beam || w.spinup) { $('heat').firstElementChild.style.width = 100 * (w.beam ? me.heat : me.spin) + '%'; $('heat').classList.toggle('lock', !!me.lock); }
  $('money').textContent = '$' + me.money;
  { const k = $('ksic'); if (k) { const nx = KS.find(x => x.k > (me.streak || 0)); k.hidden = !(isTdm() && GM !== 'range') && !(me.ks && me.ks.length); k.textContent = me.ks && me.ks.length ? `T ▸ ${t(me.ks[0])}` : nx ? `★ ${me.streak || 0}/${nx.k}` : '★'; k.classList.toggle('on', !!(me.ks && me.ks.length)); } }
  $('hvy').hidden = !me.heavy; $('medic').hidden = !(me.medkit > 0); $('drnic').hidden = !(me.drone > 0 || me.droneOut); $('drnic').classList.toggle('on', !!me.droneOut); $('nvgic').hidden = !me.nvg; $('nvgic').classList.toggle('on', nvOn);
  $('slots').innerHTML = SLOT_ORDER.map((sl, i) => me.slots && me.slots[sl] ? `<span class="${me.slot === sl ? 'on' : ''}"><kbd>${i + 1}</kbd> ${esc(WEAPONS[me.slots[sl].key].name)}</span>` : '').join('');
  $('nades').innerHTML = NADE_KEYS.filter(k => me.nades[k]).map(k => `<span class="${me.nades[k] ? (me.nadeSel === k ? 'sel' : '') : 'off'}"><kbd>${NADES[k].key.slice(3)}</kbd>${NADES[k].short}</span>`).join('');
  $('role').textContent = roleLine();
  const prog = me.plantT > 0 ? me.plantT / PLANT_TIME : me.defuseT > 0 ? me.defuseT / (me.kit ? KIT_DEFUSE : DEFUSE_TIME) : 0;
  $('prog').hidden = !prog; $('progbar').style.width = (prog * 100) + '%';
  $('feed').innerHTML = game.feed.map(f => f.note ? `<div class="note">◆ ${esc(f.note)}</div>` : `<div class="${f.a === me.name || f.v === me.name ? 'mine' : ''}"><b style="color:${TEAMS[f.at].css}">${esc(f.a)}</b> <span>${esc(f.w)}${f.hs ? ' ◎' : ''}</span> <b style="color:${TEAMS[f.vt].css}">${esc(f.v)}</b></div>`).join('');
  $('alive').innerHTML = [0, 1].map(tm => ents.filter(e => e.team === tm).map(e => `<i class="${e.alive ? '' : 'x'}" style="--c:${TEAMS[tm].css}"></i>`).join('')).join('<em></em>');
  $('dead').hidden = me.alive; if (!me.alive) $('dead').textContent = isTdm() ? `${t('respawn')} ${Math.ceil(me.respawnT)}` : t('wait');
  $('buyhint').hidden = !canBuy() || buyOpen;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let hmT = 0;
function hitMarker(head) { const h = $('hitm'); h.classList.toggle('head', head); hmT = 0.15; h.style.opacity = 1; }
function hurtDir(a) {   // a red wedge on the screen edge toward whoever hit you
  if (!me || a.x === undefined || renderer.xr.isPresenting) return;
  const ang = Math.atan2(a.x - me.x, a.z - me.z) - Math.atan2(-Math.sin(me.yaw), -Math.cos(me.yaw));
  const el = document.createElement('i'); el.className = 'hurtdir'; el.style.setProperty('--a', (-ang) + 'rad'); $('hurt').appendChild(el); setTimeout(() => el.remove(), 900);
}
function showLoading(on, cfg) {
  const el = $('loading'); el.hidden = !on;
  if (on && cfg) { el.querySelector('b').textContent = cfg.name; el.querySelector('small').textContent = cfg.place; $('loadbar').style.width = '30%'; }
  if (renderer.xr.isPresenting && on) { const { g, pw, ph } = msgP; g.clearRect(0, 0, pw, ph); g.textAlign = 'center'; g.fillStyle = C.acc; g.font = fD(700, 110); g.fillText(cfg ? cfg.name.toUpperCase() : '', pw / 2, 130); g.fillStyle = C.ink; g.font = fB(700, 40); g.fillText(t('loading') + '…', pw / 2, 210); msgP.tex.needsUpdate = true; }
  else if (!on) drawMsg();
}

// ---------- director (trailer / attract / pano capture) ----------
const director = { focus: null, shot: null, caption: '', title: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() };
const SHOTS = {
  get clean() { return this.trailer; },
  trailer: [
    { t: 0, d: 5, kind: 'fly', from: [62, 14, 58], to: [30, 9, 30], look: [0, 2, 0], title: true },
    { t: 5, d: 6.5, kind: 'fp', side: 'atk', cap: '5v5 tactical rounds, built for VR' },
    { t: 11.5, d: 5, kind: 'track', cap: 'Smoke it. Flash it. Take it.' },
    { t: 16.5, d: 6.5, kind: 'fp', side: 'def', cap: 'Plant the charge — or defuse it in time' },
    { t: 23, d: 4, kind: 'orbit', cap: '24 metres above the North Sea' },
    { t: 27, d: 5, kind: 'fly', from: [-8, 6, 30], to: [-18, 9, 44], look: [0, 3, 0], end: true },
  ],
  attract: [
    { t: 0, d: 8, kind: 'fp', side: 'atk' }, { t: 8, d: 6, kind: 'track' }, { t: 14, d: 8, kind: 'fp', side: 'def' }, { t: 22, d: 6, kind: 'orbit' },
  ],
};
if (Q.get('seg')) SHOTS.trailer = [Object.assign({ t: 0 }, JSON.parse(Q.get('seg')))];   // one trailer segment per map (the trailer is cut from several)
function busiest(side) {
  const c = ents.filter(e => e.alive && (!side || sideOf(e) === side));
  let best = c[0], bd = 1e9;
  for (const e of c) for (const o of enemiesOf(e)) { const d = Math.hypot(o.x - e.x, o.z - e.z); if (d < bd) { bd = d; best = e; } }
  return best;
}
function directorUpdate(dt) {
  if (MODE === 'pano' || MODE === 'shot') { if (viewGun) viewGun.visible = false; for (const e of ents) if (e.mesh) e.mesh.visible = MODE === 'pano' ? false : (e.dieT === undefined || e.dieT < 8); return; }   // store 360s: no people or weapons in frame
  const list = SHOTS[MODE] || SHOTS.attract;
  const total = list[list.length - 1].t + list[list.length - 1].d;
  const tt = MODE === 'attract' ? director.clock % total : director.clock;
  const shot = list.find(s => tt >= s.t && tt < s.t + s.d) || list[list.length - 1];
  const k = clamp((tt - shot.t) / shot.d, 0, 1);
  if (shot !== director.shot) { director.shot = shot; director.focus = shot.kind === 'fp' || shot.kind === 'track' || shot.kind === 'drone' ? busiest(shot.side) : null; director.shotStart = tt; director.fxDone = {};
    const f0 = director.focus;
    // trailer extras: show a feature on cue (all of these are the game's own systems)
    if (shot.gun && f0) giveGun(f0, shot.gun);
    if (shot.kind === 'drone' && f0) { f0.drone = 1; deployDrone(f0); }
  }
  { const fx = director.fxDone || (director.fxDone = {}), st = tt - shot.t, f1 = director.focus;
    if (shot.nv !== undefined && nvOn !== !!shot.nv) setNV(!!shot.nv);   // keep it on even if a round reset turned it off
    if (shot.mortar !== undefined && st >= shot.mortar && !fx.m) { fx.m = 1; const foes = f1 ? enemiesOf(f1).filter(e => e.alive) : ents.filter(e => e.alive); const tg = foes[0] || ents[0];
      if (tg) for (let i = 0; i < 4; i++) { const c = MAP.collide(tg.x + rr(-3, 3), tg.z + rr(-3, 3), 0.1); ksFx.shells.push({ x: c.x, z: c.z, t: 0.6 + i * 0.45, whistle: false, by: f1 || tg }); } }
    if (shot.boom !== undefined && st >= shot.boom && !fx.b) { fx.b = 1; let n = 0; for (const b of barrels) if (!b.dead && n < 2) { b.fuse = 0.05 + n * 0.4; b.by = f1 || ents[0]; n++; } }
  }
  if (director.focus && !director.focus.alive && director.clock - (director.focus.deathSeen ??= director.clock) > 0.8) director.focus = busiest(shot.side);
  const f = director.focus;
  camera.rotation.order = 'YXZ';
  if (viewGun) viewGun.visible = shot.kind === 'fp';
  for (const e of ents) if (e.mesh) e.mesh.visible = e.dieT === undefined || e.dieT < 8;
  if (shot.kind === 'fp' && f) {
    if (viewGunKey !== f.gun.key || viewGunOwner !== f) setViewGun(f.gun.key);
    if (f.mesh) f.mesh.visible = false;
    for (const o of ents) if (o !== f && o.mesh && Math.hypot(o.x - f.x, o.z - f.z) < 1.3) o.mesh.visible = false;   // never film through a teammate's head
    rig.position.set(f.x, gy(f), f.z); rig.rotation.set(0, 0, 0);
    camera.position.set(0, 1.64 + Math.sin(f.walkPh * 2) * 0.015, 0);
    director.fy = director.fy === undefined || director.shotStart === tt ? f.yaw : director.fy + angDiff(director.fy, f.yaw) * Math.min(1, dt * 14);
    camera.rotation.set(f.pitch + viewKick * 0.02, director.fy, 0);
  } else if (shot.kind === 'track' && f) {
    const back = dirFrom(f.yaw, 0).multiplyScalar(-2.6), side = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw)).multiplyScalar(0.9);
    const want = new THREE.Vector3(f.x, 1.9, f.z).add(back).add(side);
    want.y = 1.9 + gy(f);
    const c = MAP.collide(want.x, want.z, 0.3); want.x = c.x; want.z = c.z;
    director.pos.lerp(want, director.shotStart === tt ? 1 : Math.min(1, dt * 4));
    director.look.lerp(new THREE.Vector3(f.x, 1.4, f.z).add(dirFrom(f.yaw, 0).multiplyScalar(4)), director.shotStart === tt ? 1 : Math.min(1, dt * 5));
    setCam(director.pos, director.look);
  } else if (shot.kind === 'drone') {
    const d = drones.find(x => x.owner === f) || drones[0];
    if (d) { const back = dirFrom(d.yaw, 0).multiplyScalar(-1.6), want = new THREE.Vector3(d.x + back.x, d.y + 0.55, d.z + back.z);
      director.pos.lerp(want, director.shotStart === tt ? 1 : Math.min(1, dt * 5)); director.look.lerp(new THREE.Vector3(d.x, d.y, d.z).add(dirFrom(d.yaw, -0.1).multiplyScalar(3)), director.shotStart === tt ? 1 : Math.min(1, dt * 6)); setCam(director.pos, director.look); }
  } else if (shot.kind === 'orbit') {
    const ch = game.charge, site = MAP.SITES && MAP.SITES[game.site]; let cx, cz;
    if (ch.state === 'planted') { cx = ch.x; cz = ch.z; } else if (site && GM === 'defuse') { cx = site.x; cz = site.z; }
    else { const al = ents.filter(e => e.alive); cx = al.reduce((s, e) => s + e.x, 0) / Math.max(1, al.length); cz = al.reduce((s, e) => s + e.z, 0) / Math.max(1, al.length); }
    const a = 0.6 + k * 1.2;
    const [x0, z0, x1, z1] = MAP.ROOF || [0, 0, 0, 0], inside = cx > x0 && cx < x1 && cz > z0 && cz < z1;
    const R = shot.R || (inside ? 4.2 : 11), H = shot.H || (inside ? 2.9 : 8.5), a2 = shot.R ? (shot.a0 || 0) + k * (shot.sweep || 0.8) : a;
    const p = new THREE.Vector3(cx + Math.sin(a2) * R, H, cz + Math.cos(a2) * R);
    if (inside) { p.x = clamp(p.x, x0 + 0.8, x1 - 0.8); p.z = clamp(p.z, z0 + 0.8, z1 - 0.8); }
    p.y += gyx(cx); setCam(p, new THREE.Vector3(cx, 0.6 + gyx(cx), cz));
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
let last = performance.now(), wristT = 0, gunBob = 0, drawT = 0;
function update(dt) {
  game.t += dt;
  if (SPECTATE) director.clock = (director.clock || 0) + dt;
  if (game.state === 'buy') { game.buyT -= dt; if (game.buyT <= 0) { game.state = 'live'; toggleBuy(false); } }
  else if (game.state === 'live' && isTdm()) tdmUpdate(dt);
  else if (game.state === 'live') {
    if (GM === 'defuse' && !game.execute) {
      const atk = ents.filter(e => e.alive && sideOf(e) === 'atk' && !(e.isPlayer && !SPECTATE));
      const ready = atk.every(e => e.stage && Math.hypot(e.x - e.stage[0], e.z - e.stage[1]) < 3.5);
      if ((ready && ROUND_TIME - game.roundT > 12) || ROUND_TIME - game.roundT > 30 || (ROUND_TIME - game.roundT > 7 && atk.some(e => e.hp < 100 || e.target))) game.execute = true;
    }
    game.roundT -= dt;
    if (game.roundT <= 0) {
      if (GM === 'elim') { const n = (tm) => ents.filter(e => e.alive && e.team === tm).length, a = n(0), b = n(1); endRound(a === b ? game.side.indexOf('def') : a > b ? 0 : 1, t('timeout')); }
      else endRound(game.side.indexOf('def'), t('timeout'));
    } }
  else if (game.state === 'post') { game.postT -= dt; if (game.postT <= 0) afterPost(); }
  if (me && !SPECTATE) playerUpdate(dt);
  else if (!SPECTATE && renderer.xr.isPresenting) pointerUpdate(readVR().trig);   // VR main menu: no player yet, the pointer still has to work
  if (game.state === 'live' || game.state === 'planted' || game.state === 'post') { for (const e of ents) if ((!e.isPlayer || SPECTATE) && !(GM === 'range' && e.team === 1)) botUpdate(e, dt); }
  if (game.state !== 'menu' && game.state !== 'armory') { updateBurn(dt); updateBeams(dt); updateStuck(dt); updateFires(dt); for (const e of ents) if (e.isPlayer && !SPECTATE) e.blind = e.blind; }
  else if (game.state === 'buy') { for (const e of ents) if (e.mesh) animateSoldier(e, dt); }
  for (const e of ents) animateDeath(e, dt);
  if (game.state !== 'menu') { updateCharge(dt); updateProjs(dt); }
  updateFx(dt); SK.tick(dt);
  muzzleLight.intensity *= Math.pow(0.0005, dt);
  if (MAP && MAP.SEA && MAP.SEA.mesh) { const nm = MAP.SEA.mesh.material.normalMap; nm.offset.x += dt * 0.004; nm.offset.y += dt * 0.0025; }
  if (MAP && MAP.waterFx) MAP.waterFx(dt);
  updateFxPlus(dt); VOICE.tick(dt, me, camWorld());
  if (game.state !== 'menu' && game.state !== 'armory') updateKit(dt);
  const adsZ = updateADS(dt);
  viewKick *= Math.pow(0.002, dt);
  if (viewGun && !(renderer.xr.isPresenting && viewGun.parent === ctrl.right)) {
    const vo = viewOwner(), vcls = WEAPONS[viewGunKey]?.cls, base = vcls === 'pistol' || vcls === 'melee' ? [0.19, -0.2, -0.4] : [0.14, -0.135, -0.37];
    const sp = vo ? Math.min(Math.hypot(vo.vx, vo.vz) / 4.6, 1) : 0; gunBob += dt * (3 + sp * 7);
    const rl = vo && vo.reload > 0 ? Math.sin(Math.min(1, (WEAPONS[vo.gun.key].reload - vo.reload) / WEAPONS[vo.gun.key].reload) * Math.PI) : 0;
    drawT = Math.max(0, drawT - dt * 3.5); const sw = vo && vo.swing > 0 ? Math.sin((1 - vo.swing) * Math.PI) : 0;
    // inertia: the gun lags behind a turn and settles back; it dips while sprinting; it breathes when still; it trembles under fire
    if (vo) { const dy = angDiff(swayS.yaw ?? vo.yaw, vo.yaw), dp = vo.pitch - (swayS.pitch ?? vo.pitch); swayS.yaw = vo.yaw; swayS.pitch = vo.pitch;
      const ky = 1 - Math.pow(0.0004, dt), lim = 0.06;
      swayS.x += (clamp(-dy / Math.max(dt, 1e-3) * 0.006, -lim, lim) - swayS.x) * ky; swayS.y += (clamp(dp / Math.max(dt, 1e-3) * 0.006, -lim, lim) - swayS.y) * ky;
      swayS.run += ((sp > 0.8 && adsT < 0.1 && !(vo.reload > 0) ? 1 : 0) - swayS.run) * Math.min(1, dt * 6); }
    const ads1 = 1 - Math.min(1, adsT * 1.6), br = Math.sin(game.t * 1.7) * 0.0025 * (1 - sp) * ads1, tr = supp > 0.2 && !SPECTATE ? (rnd() - 0.5) * supp * 0.004 : 0;
    viewGun.position.set(base[0] + Math.sin(gunBob) * 0.008 * sp, base[1] + viewKick * 0.01 - Math.abs(Math.cos(gunBob)) * 0.01 * sp - rl * 0.09 - drawT * 0.2, base[2] + viewKick * 0.04 + rl * 0.05);
    if (adsT > 0 && !SPECTATE) {   // aim down sights: bring the sight line to the eye
      const mz = viewGun.getObjectByName('muzzle'), ey = viewAtt.eyeY ?? (mz ? (mz.userData.base ? mz.userData.base.y : mz.position.y) + 0.022 : 0.05), k = adsT * adsT * (3 - 2 * adsT);
      viewGun.position.x += (0 - viewGun.position.x) * k; viewGun.position.y += (-ey - viewGun.position.y) * k; viewGun.position.z += (-0.26 + viewKick * 0.02 - viewGun.position.z) * k;
    }
    viewGun.position.x += swayS.x * 0.35 * ads1 + tr - swayS.run * 0.03; viewGun.position.y += -swayS.y * 0.3 * ads1 + br + tr - swayS.run * 0.05;
    viewGun.rotation.set(viewKick * 0.08 - rl * 0.6 + drawT * 0.9 - sw * 1.4 - swayS.y * ads1 + br * 2 - swayS.run * 0.32, sw * 0.5 + swayS.x * 1.4 * ads1 + swayS.run * 0.5, rl * 0.5 + Math.sin(gunBob * 0.5) * 0.01 * sp + swayS.x * 2 * ads1 + swayS.run * 0.25);
    viewGun.visible = !!vo && vo.alive && (SPECTATE ? viewGun.visible : true) && !(adsZ > 1.9 && !SPECTATE);
    // a hot barrel smokes once the firing stops
    if (vo && vo.shotHeat > 0) { vo.shotHeat = Math.max(0, vo.shotHeat - dt * 3);
      if (vo.shotHeat > 7 && game.t - vo.lastShotT > 0.15 && viewGun.visible && rnd() < dt * 12) { const mz = viewGun.getObjectByName('muzzle'); if (mz) puff(TEX_DUST, mz.getWorldPosition(new THREE.Vector3()), 0.035, rr(0.9, 1.4), 3.2, false, new THREE.Vector3(rr(-0.05, 0.05), 0.3, rr(-0.05, 0.05))); } }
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
  { const R = MAP && MAP.ROOF, inside = !!(R && (R[0] || R[2]) && c.x > Math.min(R[0], R[2]) && c.x < Math.max(R[0], R[2]) && c.z > Math.min(R[1], R[3]) && c.z < Math.max(R[1], R[3]));
    if (inside !== wasIndoor) { wasIndoor = inside; setIndoor(inside); } }
  if (supp > 0) { supp = Math.max(0, supp - dt * 0.38); if (!renderer.xr.isPresenting && supp > 0.3) camera.position.y += (rnd() - 0.5) * supp * 0.012; }
  if (renderer.xr.isPresenting) { if (supp > 0.05) { vignette.visible = true; vignette.material.opacity = Math.max(vignette.material.opacity, supp * 0.55); } }
  else { const sv = $('supp'); if (sv) sv.style.opacity = supp.toFixed(2); }
  if (!SPECTATE && me && me.alive && me.hp < 35 && game.state !== 'post') {
    lowHpT -= dt; if (lowHpT <= 0) { const k = 1 - me.hp / 35; lowHpT = 0.95 - k * 0.35; sfx.heartbeat(0.5 + k * 0.6); if (rnd() < 0.45) sfx.breath(0.6 + k); }
  }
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
  tickFoliage(now / 1000); skyU.t.value = now / 1000; update(dt); render();
}
// 360° capture: cube camera → equirectangular full-screen pass
let pano = null;
function render() {
  if (MODE === 'pano') {
    if (!pano) {
      const rt = new THREE.WebGLCubeRenderTarget(+Q.get('cube') || 1536); rt.texture.colorSpace = THREE.SRGBColorSpace;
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
  renderScope(); renderDroneFeed();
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
  if (e.code === 'KeyV' && !e.repeat) VOICE.ptt(true);
  if (!me) return;
  if (e.code === 'KeyB' && canBuy()) toggleBuy(!buyOpen);
  if (buyOpen && /^F[1-9]$/.test(e.code)) { e.preventDefault(); const tb = buyTabs()[+e.code.slice(1) - 1]; if (tb) menuAction('tab:' + tb[0]); }
  if (buyOpen && BUY_KEYS.includes(e.code)) { const it = buyItems(buyTab)[BUY_KEYS.indexOf(e.code)]; if (it) menuAction('buy:' + it[0]); }
  if (e.code === 'Escape' && buyOpen) toggleBuy(false);
});
addEventListener('keyup', (e) => { if (e.code === 'KeyV') VOICE.ptt(false); });
// sounds behind walls come through muffled; the map's own geometry is the occluder
setOccluder((p) => !!(MAP && MAP.lineClear) && !MAP.lineClear(camWorld().clone(), new THREE.Vector3(p.x, gyx(p.x) + 1.4, p.z)));
addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousedown', (e) => {
  initAudio();
  if (!me || game.state === 'menu' || game.state === 'over' || game.state === 'armory') return;
  if (!document.pointerLockElement) { canvas.requestPointerLock?.()?.catch?.(() => { }); return; }
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) adsHeld = true;
});
addEventListener('mouseup', (e) => { if (e.button === 2) adsHeld = false; else mouseDown = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { if (me && me.alive && !buyOpen && document.pointerLockElement === canvas) switchSlot(me, e.deltaY > 0 ? 1 : -1); }, { passive: true });
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) { mouseDX += e.movementX; mouseDY += e.movementY; } });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-buy],[data-act],[data-map],[data-gm],[data-lvl],[data-tab]'); if (!b) return;
  initAudio();
  if (b.dataset.map) menuAction('map:' + (MAPS.findIndex(m => m.id === b.dataset.map) - MAPS.findIndex(m => m.id === lobby.map)));
  if (b.dataset.gm) menuAction('gm:' + b.dataset.gm);
  if (b.dataset.lvl) menuAction('lvl:' + b.dataset.lvl);
  if (b.dataset.tab) menuAction('tab:' + b.dataset.tab);
  if (b.dataset.act === 'play') menuAction('play');
  if (b.dataset.act === 'party') menuAction('party');
  if (b.dataset.act === 'closeparty') $('party').hidden = true;
  if (b.dataset.act && b.dataset.act.startsWith('v:')) { VOICE.action(b.dataset.act.slice(2)); }
  if (b.dataset.act === 'lobby') menuAction('lobby');
  if (b.dataset.buy) menuAction('buy:' + b.dataset.buy);
  if (b.dataset.act === 'again') { menuAction('again'); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  if (b.dataset.act === 'closebuy') toggleBuy(false);
  if (b.dataset.act === 'menu') menuAction('lobby');
  if (b.dataset.act === 'armory') menuAction('armory');
  if (b.dataset.act && b.dataset.act.startsWith('cf:')) menuAction(b.dataset.act);
});
$('langsel').innerHTML = I18N.LANGS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
$('langsel').addEventListener('change', (e) => { I18N.setLang(e.target.value); applyLangHTML(); refreshLobby(); });
document.addEventListener('af-join', (e) => VOICE.action('joincode:' + e.detail));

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
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'ALLFRONT', accent: '#ff6b1a' });
(async () => {
  I18N.initLang(); if (CAPTURE) I18N.setLang('en'); applyLangHTML();   // captures (trailer, store art) are always in English
  $('loadbar').style.width = '10%';
  if (SPECTATE || ARMORY_MODE || Q.get('map')) await loadMap(Q.get('map') || 'saltwell');
  $('loadbar').style.width = '60%';
  await loadAssets('assets/arsenal.glb', p => $('loadbar').style.width = (60 + p * 35) + '%');
  await loadExtra('assets/gear.glb');
  await loadSoldier('assets/soldier.glb'); await loadArms('assets/fp_arms.glb');
  // rebuild view gun + charge with loaded assets
  const cm = makeCharge(); chargeMesh.clear(); chargeMesh.add(cm); chargeMesh.add(chargeLight);
  SK.initProfile(GAME_ID);
  if (!SPECTATE && !CAPTURE) { const ci = MIS.checkin(); if (ci) { SK.profile().tokens += ci.reward; SK.save(); checkinMsg = ci; } }
  armory = createArmory({
    renderer, camera, rig, envScene: scene, makeGun: (m) => makeGun(m), crate: getAsset('gun_crate'),
    weapons: Object.entries(WEAPONS).map(([key, w]) => ({ key, name: w.name, model: w.model || key })),
    title: 'ALLFRONT SUPPLY', audio: audioCtx, ctrl, pointerLine, canvas,
    onExit: () => { scene.add(rig); game.state = 'menu'; showMainMenu(); },
    rand: CAPTURE ? rnd : undefined, forceTier: Q.has('force') ? +Q.get('force') : undefined,
  });
  $('loading').hidden = true; CAREER.init(); VOICE.init({ sfx, t, name: () => CAREER.name(), onChange: () => { if (renderer.xr.isPresenting && menuP.kind === 'party' && menuP.mesh.parent) drawMenu('party'); renderPartyHTML(); } });
  if (SPECTATE) {
    document.body.classList.add('capture');
    if (Q.get('gm')) GM = Q.get('gm');
    newMatch(Q.get('level') || 'hard');
    if (MODE === 'shot' || MODE === 'pano') { director.clock = 0; }
  } else if (ARMORY_MODE) { document.body.classList.add('capture'); game.state = 'menu'; openArmory(); }
  else showMainMenu();
  if (CAPTURE && ARMORY_MODE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) armory.update(dt); renderer.render(armory.scene, camera); return { mode: armory.mode, tokens: SK.profile().tokens }; };
    window.__open = () => armory.open();
    window.__ready = true; window.__scene = armory.scene; window.__SK = SK;
  } else if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, round: game.round, charge: game.charge.state, alive: ents.filter(e => e.alive).length, kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, charge: game.charge.state, kills: ents.reduce((s, e) => s + e.kills, 0) }; };
    window.__setCam = (p, l) => { director.pos.set(...p); setCam(new THREE.Vector3(...p), new THREE.Vector3(...l)); };
    window.__give = (k) => { if (me) { me.money = 16000; giveGun(me, k); } return Object.keys(WEAPONS); };
    window.__ents = () => ({ st: game.state, h: game.charge.state === 'planted' ? [{ s: 'charge', x: game.charge.x, z: game.charge.z }] : [], e: ents.map(e => ({ s: sideOf(e), v: false, a: e.alive, x: e.x, z: e.z, y: e.yaw, t: e.target && e.target.alive ? { x: e.target.x, z: e.target.z } : null })) });
    window.__dbg = () => `${game.state} exec=${game.execute} ` + ents.map(e => `${sideOf(e)[0]}${e.alive ? '' : 'X'}(${e.x.toFixed(0)},${e.z.toFixed(0)})${e.target ? '!' : ''}`).join(' ');
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); window.__setCam(c.slice(0, 3), c.slice(3, 6)); }
    if (Q.get('pre')) window.__sim(1 / 30, Math.round(+Q.get('pre') * 30));
    if (Q.get('seg')) { director.clock = 0; director.shot = null; window.__ev = []; }
    window.__ready = true;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
