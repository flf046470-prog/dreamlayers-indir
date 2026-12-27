// BLACKDAMP — survival horror for VR in an abandoned 1960s coal mine. The night shift never came up; the power fails,
// the cage goes back up without you, and something that has been down here since 1891 hears every step.
// Find the hidden fuses, restore the substation, ring the shaft signal and stay alive until the cage comes down.
// Original game: story, mine, creature and all art are original.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import { createUnlock } from './unlock.js';
import { GLTFLoader } from './GLTFLoader.js';
import { mergeGeometries } from './BufferGeometryUtils.js';
import * as LV from './level.js';
import { Hewer, buildHewer, yawTo } from './creature.js';
import { initAudio, setListener, setOcclusion, sfx, startAmbience, mix, heartbeat, breathing } from './audio.js';

const GAME_ID = 'blackdamp';
const Q = new URLSearchParams(location.search);
const MODE = Q.get('mode') || 'play';             // play | trailer | attract | pano | shot
const CAPTURE = Q.has('capture');                 // deterministic stepping driven by window.__step
const DIRECTED = MODE !== 'play';                 // capture modes: the camera is staged by the director
let _s = (+Q.get('seed') || (CAPTURE ? 1234 : (Math.random() * 4e9) >>> 0)) >>> 0;
const rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const dirFrom = (yaw, pitch = 0) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const $ = (id) => document.getElementById(id);
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const L = LV.L;

// ---------- data ----------
const DIFF = {
  easy: { key: 'easy', name: 'Easy', need: 3, spare: 2, wounds: 3, drain: 0.11, hearing: 0.7, sight: 0.75, speed: 0.85, chase: 3.3, calm: 80, aggro: 0.35, respawn: true, flares: 1, bat: 7, fl: 4, med: 2, wait: 35, wake: 140 },
  normal: { key: 'normal', name: 'Normal', need: 4, spare: 1, wounds: 2, drain: 0.17, hearing: 1.0, sight: 1.0, speed: 1.0, chase: 3.8, calm: 55, aggro: 0.6, respawn: true, flares: 0, bat: 5, fl: 3, med: 2, wait: 40, wake: 100 },
  hard: { key: 'hard', name: 'Hard', need: 4, spare: 1, wounds: 1, drain: 0.25, hearing: 1.25, sight: 1.15, speed: 1.1, chase: 4.3, calm: 35, aggro: 0.85, respawn: false, flares: 0, bat: 4, fl: 2, med: 0, wait: 45, wake: 70 },
};
const SLOTS = 4;                                    // fuse holders in the substation panel
const WALK = 1.75, RUN = 3.7, CROUCH = 0.95;
const NOISE = { crouch: 1.6, walk: 5.5, run: 16 };
const LAMP_TUNE = { i: 100, near: 11, fillOn: 2.0, fillOff: 0.32 }, FLARE_LIFE = 32;
const NOTES = {
  lamp_room: ['Lamp check', 'LAMP CHECK — NIGHT SHIFT, 14 NOV 1963\n\nLamps out: 41.   Lamps back: 0.\nTokens still on the board: 41.\n\n03:10 — knocking from the old workings again. Three, and a pause. Three, and a pause. Deputy says it is the strata settling.\n\nStrata don\'t keep time.\n\n— R. Hollis, lamp man'],
  substation: ['Electrician', 'To the day electrician —\n\nI have pulled the main fuses and hidden them round the pit so nobody can put the power back on. If you are reading this, LEAVE IT DARK.\n\nThe lights don\'t frighten it. They tell it where we are, and when the fans run it hears the air move.\n\nIf you must have power: fit the fuses, close the breaker, ring the shaft for the cage — and run.\n\n— Ted Garside'],
  stables: ['Pony keeper', 'The ponies wouldn\'t settle after the lads holed through into the old workings behind the stalls. Bess kicked her stall to splinters.\n\nThis morning her stall was empty and the straw was wet and warm.\n\nI have chalked a cross on the breach. My mother always said you never take coal the dead have already cut.\n\n— W. Pryce, horsekeeper'],
  face: ['Shearer driver', 'The shearer jammed on something soft in the seam. Pulled out a pick — old pattern, hand-forged, the shaft rotted off. 1891 stamped on the blade.\n\nThe office says the Black Seam fire took twenty-three men that year and they brought twenty-two up. The last was a hewer. They walled him in with the fire to save the pit.\n\nSomething has been opening the old wall from the inside.\n\n— G. Marsh'],
  pump: ['Pumpman', 'Sump is rising. The pumps died with the power.\n\nI heard it walking in the main road. Slow. It stopped outside the pump house and breathed, like a man with his chest full of coal dust.\n\nKeep your lamp off when it is close — it hunts the light. It can\'t abide a flare. I saw it back off from a burning one at the junction.\n\n— A. Okafor, pumpman'],
  refuge: ['Shift 9', 'Refuge chamber, 05:40. Nine of us got in. The steel door holds, but it pulls at it every hour.\n\nTo bring the cage you must ring the shaft, and the bell is loud, and it knows what the bell means.\n\nWhoever rings it has to stay alive while the cage comes down — most of a minute.\n\nGod keep the forty-one.\n\n— Shift 9'],
};
const LAMPS_ON = L.lampsOn.map(([x, y, z, k]) => ({ x, y, z, k }));
const LAMPS_OFF = L.lampsOff.map(([x, y, z, k]) => ({ x, y, z, k, c: k === 'emerg_red' ? [1, 0.12, 0.06] : k === 'exit' ? [0.25, 1, 0.4] : [1, 0.55, 0.22] }));
const GAS = L.gas;                                  // [x0, z0, x1, z1] blackdamp pocket on the back road

// ---------- renderer / scene ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, powerPreference: 'high-performance' });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x000000, 0.06);
const camera = new THREE.PerspectiveCamera(74, 1, 0.04, 140);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
const ambient = new THREE.AmbientLight(0x8a96a8, 0.05); scene.add(ambient);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spriteTex(stops, n = 64) {
  return canvasTex(n, n, (g) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); for (const [o, c] of stops) r.addColorStop(o, c); g.fillStyle = r; g.fillRect(0, 0, n, n); });
}
// cap lamp: a spot with a reflector cookie (hot centre, ring, soft spill) that casts the only real-time shadows
const COOKIE = canvasTex(256, 256, (g) => {
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  [[0, '#ffffff'], [0.14, '#fffcf0'], [0.28, '#e4dccb'], [0.42, '#a8a08e'], [0.58, '#6e6858'], [0.75, '#3e3a32'], [0.9, '#1c1a16'], [1, '#000000']].forEach(([o, c]) => r.addColorStop(o, c));
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 90; g.fillStyle = `rgba(150,145,135,${0.08 + Math.random() * 0.12})`; g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 4 + Math.random() * 14, 0, 7); g.fill(); }
});
const lamp = new THREE.SpotLight(0xfff1d8, 0, 30, 0.62, 0.6, 1.3);
lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.camera.near = 0.08; lamp.shadow.camera.far = 30;
lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.03; lamp.map = COOKIE;
const lampTarget = new THREE.Object3D(); lampTarget.position.set(0, -0.1, -1);
lamp.position.set(0, 0.075, 0.02); camera.add(lamp); camera.add(lampTarget); lamp.target = lampTarget;
// one point light serves the brightest burning flare (a fixed light count keeps the shaders stable)
const flareLight = new THREE.PointLight(0xff3c18, 0, 11, 1.6); scene.add(flareLight);

// dust hanging in the beam (points wrap around the head; only the motes inside the lamp cone are drawn)
const DUST_N = 520;
const dustGeo = new THREE.BufferGeometry();
{ const p = new Float32Array(DUST_N * 3), s = new Float32Array(DUST_N); for (let i = 0; i < DUST_N; i++) { p[i * 3] = Math.random() * 10; p[i * 3 + 1] = Math.random() * 10; p[i * 3 + 2] = Math.random() * 10; s[i] = Math.random(); }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(p, 3)); dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(s, 1)); }
const dustMat = new THREE.ShaderMaterial({
  uniforms: { uCam: { value: new THREE.Vector3() }, uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, -1) }, uCos: { value: Math.cos(0.55) }, uPower: { value: 0 }, uTime: { value: 0 }, uScale: { value: 40 }, uDense: { value: 1 } },
  vertexShader: `uniform vec3 uCam, uLampPos, uLampDir; uniform float uCos, uPower, uTime, uScale, uDense; attribute float aSeed; varying float vA;
    void main(){
      vec3 p = position + vec3(sin(uTime*0.31 + aSeed*6.28)*0.35, sin(uTime*0.17 + aSeed*3.1)*0.25 - uTime*0.025, cos(uTime*0.23 + aSeed*5.0)*0.35);
      p = uCam + mod(p - uCam + 5.0, 10.0) - 5.0;
      vec3 d = p - uLampPos; float dist = length(d);
      float c = dot(d / max(dist, 1e-3), uLampDir);
      vA = smoothstep(uCos, uCos + 0.07, c) * uPower * smoothstep(0.25, 0.9, dist) * (1.0 - smoothstep(3.5, 8.5, dist)) * step(aSeed, uDense);
      vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = uScale * (0.45 + aSeed * 0.9) / max(-mv.z, 0.2);
    }`,
  fragmentShader: `varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; if (r > 1.0) discard; gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * vA * (1.0 - r) * 0.55, 1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
});
const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; dust.renderOrder = 5; scene.add(dust);
// faint glow of the beam in the air (a disc in front of the eyes, dimmed when a wall is close)
const haze = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), new THREE.MeshBasicMaterial({ map: spriteTex([[0, 'rgba(255,240,215,1)'], [0.45, 'rgba(255,236,205,.45)'], [1, 'rgba(255,230,200,0)']]), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
haze.position.set(0, -0.05, -1); haze.renderOrder = 6; camera.add(haze);

// dynamic objects get a fill term from the nearby fittings (they are not in the lightmaps)
function addFill(mat) {
  const u = { value: new THREE.Color(0, 0, 0) };
  mat.userData.fill = u;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFill = u;
    sh.fragmentShader = 'uniform vec3 uFill;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse += uFill * diffuseColor.rgb;');
  };
  mat.customProgramCacheKey = () => 'fill';
  mat.envMap = null; mat.envMapIntensity = 0;
  return u;
}
const _fc = [0, 0, 0];
function lightAt(x, z, los = true) {
  let r = 0, g = 0, b = 0;
  const pw = power.v;
  if (pw > 0.01) for (const l of LAMPS_ON) {
    const d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 > 170) continue;
    if (los && !LV.lineClear(x, z, l.x, l.z)) continue;
    const w = pw * LAMP_TUNE.fillOn / (1 + d2 / 5); r += w; g += w * 0.87; b += w * 0.68;
  }
  for (const l of LAMPS_OFF) {
    const d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 > 110) continue;
    if (los && !LV.lineClear(x, z, l.x, l.z)) continue;
    const w = LAMP_TUNE.fillOff / (1 + d2 / 4); r += w * l.c[0]; g += w * l.c[1]; b += w * l.c[2];
  }
  _fc[0] = r; _fc[1] = g; _fc[2] = b; return _fc;
}

// ---------- assets ----------
const assets = {};
let hew = null;
function prepItem(o) {
  o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (!m.material.userData.fill) addFill(m.material); } });
  return o;
}
// work gloves for the VR hands (simple shapes, lit like everything else)
function makeHand(side) {
  const parts = [];
  const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); parts.push(g); };
  box(0.085, 0.03, 0.095, 0, 0, 0.01);                                         // palm
  for (let i = 0; i < 4; i++) { const x = -0.03 + i * 0.02; box(0.018, 0.022, 0.04, x, -0.004, -0.055, -0.5); box(0.017, 0.02, 0.03, x, -0.022, -0.075, -1.4); }
  box(0.022, 0.022, 0.05, side * 0.048, -0.004, -0.015, -0.3);                 // thumb
  box(0.07, 0.035, 0.07, 0, 0.002, 0.08);                                      // cuff
  const g = mergeGeometries(parts); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: 0x3a3128, roughness: 0.85, metalness: 0 }); addFill(m);
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = false; return mesh;
}
const hands = { left: makeHand(-1), right: makeHand(1) };

// ---------- state ----------
let diff = DIFF.normal;
const power = { v: 1, target: 1, seq: null, flick: 1 };
const game = { state: 'boot', phase: 'menu', t: 0, runT: 0, slots: 0, need: 4, found: 0, notes: new Set(), sighted: false, cageY: 0, cageV: 0, waitT: 0, scare: null, deathT: 0,
  checkpoint: null, fans: 0, gas: 1, wakeT: 100, introT: 0, msgT: 0, objT: 0, paused: false, deaths: 0, flicT: 30, endT: 0, best: null };
const P = { x: 0, z: 0, yaw: 0, pitch: 0, alive: true, wounds: 2, battery: 1, lampOn: true, lampPower: 1, flares: 0, cells: 0, medkits: 0, fuses: 0, stamina: 1, oxygen: 1,
  crouch: false, hidden: false, lit: false, speed: 0, stepD: 0, cx: 0, cy: 1.6, cz: 0, dir: new THREE.Vector3(0, 0, -1), held: null, stagger: 0, exhausted: false,
  busy: null, standH: 1.62, safe: [0, 0], swapT: 0, useT: 0 };
const world = { flares: [] };
const items = [], inters = [];
const camWorld = (() => { const v = new THREE.Vector3(); return () => camera.getWorldPosition(v); })();
const camQuat = (() => { const q = new THREE.Quaternion(); return () => camera.getWorldQuaternion(q); })();

// ---------- items + interactables ----------
const TEX_GLINT = canvasTex(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(0.15, 'rgba(255,245,210,.7)'); r.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.strokeStyle = 'rgba(255,250,230,.8)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 62); g.moveTo(2, 32); g.lineTo(62, 32); g.stroke();
});
const LABEL = { fuse: 'Take the fuse', battery: 'Take the lamp cell', flare: 'Take the flare', medkit: 'Take the first-aid tin', note: 'Read' };
function placeItem(kind, x, y, z, extra = {}) {
  const src = assets['item_' + kind]; if (!src) return null;
  const obj = prepItem(src.clone(true));
  obj.rotation.y = rr(0, Math.PI * 2);
  obj.position.set(x, 0, z); scene.add(obj); obj.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(obj); obj.position.y = y - bb.min.y + 0.002;
  const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_GLINT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
  glint.scale.setScalar(0.16); glint.position.set(x, y + (bb.max.y - bb.min.y) * 0.7, z); scene.add(glint);
  const it = Object.assign({ kind, x, y, z, obj, glint, taken: false, ph: rr(0, 6) }, extra);
  items.push(it);
  inters.push({ kind: 'item', it, pos: new THREE.Vector3(x, y + 0.04, z), reach: 2.0, label: () => LABEL[kind], alive: () => !it.taken, act: () => takeItem(it) });
  return it;
}
function clearItems() {
  for (const it of items) { scene.remove(it.obj); scene.remove(it.glint); }
  items.length = 0;
  for (let i = inters.length - 1; i >= 0; i--) if (inters[i].kind === 'item') inters.splice(i, 1);
}
function spawnItems() {
  clearItems();
  const fuseKeys = shuffle(Object.keys(L.fuses)).slice(0, game.need + diff.spare);
  for (const k of fuseKeys) placeItem('fuse', ...L.fuses[k], { key: k });
  for (const k of shuffle(Object.keys(L.batteries)).slice(0, diff.bat)) placeItem('battery', ...L.batteries[k]);
  for (const k of shuffle(Object.keys(L.flares)).slice(0, diff.fl)) placeItem('flare', ...L.flares[k]);
  for (const k of shuffle(Object.keys(L.medkits)).slice(0, diff.med)) placeItem('medkit', ...L.medkits[k]);
  for (const k in L.notes) { const [x, y, z] = L.notes[k]; placeItem('note', x, y, z, { key: k }); }
  updateItemFill();
}
function updateItemFill() {
  for (const it of items) it.obj.traverse(m => { if (m.isMesh && m.material.userData.fill) { const c = lightAt(it.x, it.z); m.material.userData.fill.value.setRGB(c[0], c[1], c[2]); } });
}
function takeItem(it) {
  if (it.taken) return;
  if (it.kind === 'note') { it.taken = true; scene.remove(it.obj); scene.remove(it.glint); game.notes.add(it.key); sfx.paper(); openNote(it.key); return; }
  it.taken = true; scene.remove(it.obj); scene.remove(it.glint); sfx.pickup(); haptic('right', 0.3, 30);
  if (it.kind === 'fuse') {
    P.fuses++; game.found++; sfx.sting('found');
    const left = game.need - (game.slots - (SLOTS - game.need)) - P.fuses;
    showMsg('FUSE', left > 0 ? `${left} more for the panel` : 'Enough for the panel — get to the substation', 4);
    if (!hew.awake) game.wakeT = Math.min(game.wakeT, 6);   // the first fuse leaving its hiding place: it knows
  } else if (it.kind === 'battery') { P.cells++; showMsg('LAMP CELL', P.battery < 0.5 ? (renderer.xr.isPresenting ? 'B to change the cell' : 'R to change the cell') : 'Spare cell for the cap lamp', 3); }
  else if (it.kind === 'flare') { P.flares++; showMsg('FLARE', renderer.xr.isPresenting ? 'Grip to light it — trigger to throw' : 'Q to light it — click to throw', 3.5); }
  else if (it.kind === 'medkit') { P.medkits++; showMsg('FIRST-AID TIN', renderer.xr.isPresenting ? 'X to patch yourself up' : 'H to patch yourself up', 3); }
  updateObjective();
}
// fixed interactables: doors, the fuse panel and breaker, the shaft signal, the plans on the wall
function setupInteractables() {
  for (const id in LV.level.doors) {
    const D = LV.level.doors[id];
    inters.push({ kind: 'door', pos: new THREE.Vector3((D.d.x0 + D.d.x1) / 2, 1.2, D.d.z), reach: 2.4, label: () => D.target > 0.5 ? 'Close the door' : 'Open the door', alive: () => true,
      act: () => { D.target = D.target > 0.5 ? 0 : 1; sfx.door('creak', (D.d.x0 + D.d.x1) / 2, 1.2, D.d.z); noise((D.d.x0 + D.d.x1) / 2, D.d.z, 9, 'door'); } });
  }
  const fp = L.fusePanel;
  inters.push({ kind: 'panel', pos: new THREE.Vector3(fp[0], fp[1], fp[2]), reach: 2.0, alive: () => game.phase === 'fuses' || game.phase === 'breaker',
    label: () => game.phase === 'breaker' ? 'Close the main breaker' : P.fuses > 0 ? `Fit ${Math.min(P.fuses, SLOTS - game.slots)} fuse${Math.min(P.fuses, SLOTS - game.slots) > 1 ? 's' : ''}` : `Panel: ${SLOTS - game.slots} fuse${SLOTS - game.slots > 1 ? 's' : ''} missing`,
    act: () => {
      if (game.phase === 'breaker') { closeBreaker(); return; }
      if (P.fuses > 0) {
        const n = Math.min(P.fuses, SLOTS - game.slots); P.fuses -= n; game.slots += n; sfx.fuse(); noise(fp[0], fp[2], 6, 'fuse'); haptic('right', 0.5, 50);
        if (game.slots >= SLOTS) { setPhase('breaker'); showMsg('PANEL COMPLETE', 'Close the main breaker', 4); } else { showMsg(`${game.slots} / ${SLOTS}`, `${SLOTS - game.slots} more fuse${SLOTS - game.slots > 1 ? 's' : ''} needed`, 3); updateObjective(); }
      } else { sfx.ui(); showMsg('NO FUSES', `The panel needs ${SLOTS - game.slots} more`, 3); }
    } });
  const sg = L.signal;
  inters.push({ kind: 'signal', pos: new THREE.Vector3(sg[0], sg[1], sg[2]), reach: 2.0, alive: () => ['fuses', 'breaker', 'signal'].includes(game.phase),
    label: () => game.phase === 'signal' ? 'Ring the shaft signal' : 'Shaft signal (no power)', act: () => { if (game.phase === 'signal') ringSignal(); else { sfx.ui(); showMsg('DEAD', 'The signal has no power', 2.5); } } });
  for (const [p, face, name] of L.mapBoards) inters.push({ kind: 'plan', pos: new THREE.Vector3(...p), reach: 2.2, alive: () => true, label: () => 'Read the mine plan', act: () => openPlan() });
}
// aim: the right controller in VR, the view centre on desktop; small items are easier to catch near the hand
const _ao = new THREE.Vector3(), _ad = new THREE.Vector3(), _tv = new THREE.Vector3();
function aimRay() {
  if (renderer.xr.isPresenting && ctrl.right) { ctrl.right.getWorldPosition(_ao); _ad.set(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
  else { _ao.copy(camWorld()); _ad.set(0, 0, -1).applyQuaternion(camQuat()); }
  return [_ao, _ad];
}
function findTarget() {
  const [o, d] = aimRay(); let best = null, bs = 1e9;
  const head = camWorld();
  for (const it of inters) {
    if (!it.alive()) continue;
    _tv.subVectors(it.pos, o); const t = _tv.dot(d);
    const dh = it.pos.distanceTo(head);
    if (dh > it.reach + 0.4) continue;
    let s;
    if (renderer.xr.isPresenting && it.pos.distanceTo(o) < 0.28) s = 0;            // hand right on it
    else { if (t < 0 || t > it.reach) continue; const perp = _tv.addScaledVector(d, -t).length(); if (perp > 0.14 + 0.1 * t + (it.kind === 'door' ? 0.5 : 0)) continue; s = perp + t * 0.05; }
    if (!LV.lineClear(head.x, head.z, it.pos.x, it.pos.z, true) && dh > 1.2) continue;
    if (s < bs) { bs = s; best = it; }
  }
  return best;
}

// ---------- objectives ----------
function objective() {
  const fitted = game.slots, carry = P.fuses, missing = SLOTS - fitted;
  switch (game.phase) {
    case 'intro': return 'Step out of the cage';
    case 'fuses': return carry >= missing ? 'Fit the fuses in the substation panel' : `Find the substation fuses — ${fitted + carry} / ${SLOTS}`;
    case 'breaker': return 'Close the main breaker at the substation';
    case 'signal': return 'Ring the shaft signal at the pit bottom';
    case 'wait': return `Stay alive — the cage arrives in ${Math.ceil(game.waitT)} s`;
    case 'board': return 'Get in the cage!';
    case 'escape': return 'Going up…';
  }
  return '';
}
function updateObjective() { const t = objective(); if (t !== game.objText) { game.objText = t; game.objT = 6; } }
function setPhase(p) { game.phase = p; updateObjective(); }

// ---------- power, lights, cage ----------
// a sequence of [time, level] keys with a stutter: lights failing or catching
function powerSeq(on) {
  const keys = on ? [[0, 0], [0.25, 0.8], [0.35, 0], [0.9, 0.5], [1.0, 0.1], [1.4, 0.9], [1.55, 0.3], [1.7, 1]] : [[0, 1], [0.12, 0.2], [0.3, 0.9], [0.45, 0], [0.8, 0.6], [0.9, 0.1], [1.3, 0.3], [1.45, 0]];
  power.seq = { keys, t: 0, on };
}
function powerUpdate(dt) {
  if (power.seq) {
    const s = power.seq; s.t += dt;
    let v = s.keys[s.keys.length - 1][1];
    for (let i = 0; i < s.keys.length - 1; i++) if (s.t >= s.keys[i][0] && s.t < s.keys[i + 1][0]) { v = s.keys[i][1]; break; }
    if (v !== power.v) sfx.flicker();
    power.v = v;
    if (s.t > s.keys[s.keys.length - 1][0]) { power.v = s.on ? 1 : 0; power.seq = null; updateItemFill(); }
  }
  // brief dips once the mains are on (more often when it is close)
  let flick = 1;
  if (power.v > 0.5 && !power.seq && !DIRECTED) {
    game.flicT -= dt * (hew && hew.awake && Math.hypot(hew.x - P.x, hew.z - P.z) < 12 ? 6 : 1);
    if (game.flicT <= 0) { game.flicT = rr(18, 50); game.dip = 0.35; sfx.flicker(); }
    if (game.dip > 0) { game.dip -= dt; flick = Math.sin(game.dip * 60) > 0.2 ? 0.25 : 1; }
  }
  power.flick = flick;
  LV.setPower(power.v, flick);
  scene.fog.density = lerp(0.075, 0.034, power.v * flick);
}
function setCageY(y) {
  game.cageY = y;
  LV.setCage(y);
  if (LV.level.cage) LV.level.cage.visible = y < 60;
}
function closeBreaker() {
  setPhase('signal');
  sfx.breaker(); powerSeq(true); haptic('right', 0.9, 120);
  noise(L.fusePanel[0], L.fusePanel[2], 40, 'breaker');
  game.checkpoint = { x: 3.2, z: -11, yaw: 0 };
  setTimeout(() => sfx.sting('power'), 1700);
  showMsg('POWER', 'Ring the shaft signal at the pit bottom — it will hear', 5);
  if (hew) { hew.enraged = true; if (!hew.awake) hew.wake('power'); }
}
function ringSignal() {
  setPhase('wait'); game.waitT = diff.wait;
  sfx.bell(...L.signal); haptic('right', 0.7, 300);
  noise(L.signal[0], L.signal[2], 90, 'bell');
  showMsg('THE CAGE IS COMING', `Stay alive for ${diff.wait} seconds`, 5);
  setCageY(46);
}

// ---------- noise the creature can hear ----------
function noise(x, z, radius, kind) { if (hew && game.state === 'play') hew.hear(x, z, radius, kind); }

// ---------- input ----------
const keys = {}; let mouseDX = 0, mouseDY = 0, mouseDown = false;
const prevBtn = {};
const edge = (name, v) => { const was = prevBtn[name]; prevBtn[name] = v; return v && !was; };
const ctrl = { left: null, right: null };
function haptic(hand, v, ms) {
  const s = renderer.xr.getSession(); if (!s) return;
  for (const src of s.inputSources) if ((hand === 'both' || src.handedness === hand) && src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0]) { try { src.gamepad.hapticActuators[0].pulse(v, ms); } catch (e) { } }
}
function readVR() {
  const s = renderer.xr.getSession(); const st = { lx: 0, ly: 0, rx: 0, ry: 0, lt: false, lg: false, ls: false, trig: false, grip: false, rs: false, a: false, b: false, x: false, y: false };
  if (!s) return st;
  for (const src of s.inputSources) {
    const gp = src.gamepad; if (!gp) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    if (src.handedness === 'left') { st.lx = ax[0]; st.ly = ax[1]; st.lt = btn(0); st.lg = btn(1); st.ls = btn(3); st.x = btn(4); st.y = btn(5); }
    else { st.rx = ax[0]; st.ry = ax[1]; st.trig = btn(0); st.grip = btn(1); st.rs = btn(3); st.a = btn(4); st.b = btn(5); }
  }
  return st;
}

// ---------- the player ----------
function placePlayer(x, z, yaw) {
  P.x = x; P.z = z; P.yaw = yaw; P.pitch = 0;
  rig.position.set(x, 0, z); rig.rotation.set(0, yaw, 0);
  if (!renderer.xr.isPresenting) { camera.position.set(0, P.crouch ? 1.05 : 1.62, 0); camera.rotation.set(0, 0, 0); }
  else { rig.updateMatrixWorld(true); const c = camWorld(); rig.position.x += x - c.x; rig.position.z += z - c.z; }
}
let snapCD = 0, shake = 0, hurtFlash = 0, fade = 0, fadeTarget = 0;
function playerUpdate(dt) {
  const vr = renderer.xr.isPresenting;
  const inp = vr ? readVR() : null;
  if (reader.open) { if ((vr && (edge('trig', inp.trig) || edge('b', inp.b))) || (!vr && (edge('e', keys.KeyE) || edge('esc', keys.Escape)))) closeReader(); return; }
  if (!P.alive || game.scare) return;
  // ----- look -----
  if (!vr) {
    P.yaw -= mouseDX * 0.0022; P.pitch = clamp(P.pitch - mouseDY * 0.0022, -1.4, 1.4); mouseDX = mouseDY = 0;
    rig.rotation.y = P.yaw; camera.rotation.set(P.pitch, 0, 0);
  } else {
    snapCD -= dt;
    if (Math.abs(inp.rx) > 0.7 && snapCD <= 0) {
      const c = camWorld().clone(), ang = inp.rx > 0 ? -Math.PI / 4 : Math.PI / 4;
      rig.rotation.y += ang; rig.updateMatrixWorld(true);
      const c2 = camWorld(); rig.position.x += c.x - c2.x; rig.position.z += c.z - c2.z; snapCD = 0.3;
    } else if (Math.abs(inp.rx) < 0.3) snapCD = 0;
    const e = new THREE.Euler().setFromQuaternion(camQuat(), 'YXZ'); P.yaw = e.y; P.pitch = e.x;
  }
  // ----- crouch: C toggles on desktop; in VR crouch for real (or click the right stick) -----
  if (!vr) { if (edge('c', keys.KeyC || keys.ControlLeft)) P.crouch = !P.crouch; camera.position.y += ((P.crouch ? 1.05 : 1.62) - camera.position.y) * Math.min(1, dt * 8); }
  else {
    const hy = camera.position.y; if (game.runT < 4 && hy > 1.0) P.standH = Math.max(P.standH * 0.98, hy);
    if (edge('rs', inp.rs)) P.crouchLock = !P.crouchLock;
    P.crouch = P.crouchLock || hy < P.standH * 0.74;
  }
  // ----- move -----
  let mx = 0, mz = 0, wantRun = false;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); wantRun = !!keys.ShiftLeft || !!keys.ShiftRight; }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; if (edge('ls', inp.ls)) P.runLock = !P.runLock; wantRun = P.runLock && Math.hypot(mx, mz) > 0.5; if (Math.hypot(mx, mz) < 0.2) P.runLock = false; }
  const len = Math.hypot(mx, mz);
  const running = wantRun && len > 0.3 && !P.crouch && !P.exhausted && P.busy == null;
  P.stamina = clamp(P.stamina + (running ? -dt / 6.5 : dt / 9), 0, 1);
  if (P.stamina <= 0.02) P.exhausted = true; else if (P.stamina > 0.35) P.exhausted = false;
  let speed = (running ? RUN : P.crouch ? CROUCH : WALK) * (P.stagger > 0 ? 0.35 : 1) * (P.busy ? 0.5 : 1) * (P.held ? 0.95 : 1);
  P.stagger = Math.max(0, P.stagger - dt);
  let ox, oz; if (vr) { const c = camWorld(); ox = c.x; oz = c.z; } else { ox = rig.position.x; oz = rig.position.z; }
  let nx = ox, nz = oz;
  if (len > 0 && game.phase !== 'escape') {
    const k = Math.min(len, 1) / len, s = Math.sin(P.yaw), c = Math.cos(P.yaw);
    nx += (mx * c + mz * s) * k * speed * dt; nz += (-mx * s + mz * c) * k * speed * dt;
  }
  const col = game.phase === 'escape' ? { x: nx, z: nz } : LV.collide(nx, nz, 0.28);   // riding the cage up: no collision
  if (game.phase !== 'escape') { rig.position.x += col.x - ox; rig.position.z += col.z - oz; }
  const moved = Math.hypot(col.x - P.x, col.z - P.z);
  P.speed = lerp(P.speed, moved / Math.max(dt, 1e-4), Math.min(1, dt * 8));
  P.x = col.x; P.z = col.z;
  // footsteps: sound and noise on every stride
  P.stepD += moved;
  const stride = running ? 1.15 : P.crouch ? 0.6 : 0.78;
  if (P.stepD > stride) {
    P.stepD = 0;
    const r = LV.regionAt(P.x, P.z), surf = r && r.kind === 'room' ? 'plank' : 'gravel';
    const k = running ? 1 : P.crouch ? 0.15 : 0.45;
    sfx.step(P.x, 0.05, P.z, k, surf);
    noise(P.x, P.z, running ? NOISE.run : P.crouch ? NOISE.crouch : NOISE.walk, 'step');
  }
  // ----- lamp: F / A toggles, R / B changes the cell -----
  if ((!vr && edge('f', keys.KeyF)) || (vr && edge('a', inp.a))) { if (P.swapT <= 0) { P.lampOn = !P.lampOn; sfx.lamp(P.lampOn); haptic('right', 0.15, 15); } }
  if (((!vr && edge('r', keys.KeyR)) || (vr && edge('b', inp.b))) && P.swapT <= 0) {
    if (P.cells > 0 && P.battery < 0.95) { P.swapT = 1.6; P.cells--; P.lampOn = false; sfx.battery(); }
    else { sfx.ui(); showMsg(P.cells ? 'CELL IS FULL' : 'NO SPARE CELL', P.cells ? 'Save it for later' : 'Find a lamp cell', 2.2); }
  }
  if (P.swapT > 0) { P.swapT -= dt; if (P.swapT <= 0) { P.battery = 1; P.lampOn = true; sfx.lamp(true); showMsg('NEW CELL', 'The cap lamp is at full strength', 2); } }
  // ----- medkit: H / X (takes a few seconds, you move slowly) -----
  if (((!vr && edge('h', keys.KeyH)) || (vr && edge('x', inp.x))) && P.busy == null) {
    if (P.medkits > 0 && P.wounds < diff.wounds) { P.busy = 2.4; sfx.medkit(); }
    else { sfx.ui(); showMsg(P.medkits ? 'NOT HURT' : 'NO FIRST-AID TIN', P.medkits ? 'Keep it' : 'There are tins in the first-aid station and the refuge', 2.2); }
  }
  if (P.busy != null) { P.busy -= dt; if (P.busy <= 0) { P.busy = null; P.medkits--; P.wounds = Math.min(diff.wounds, P.wounds + 1); showMsg('PATCHED UP', woundText(), 2.5); } }
  // ----- flares: Q / grip lights one, click / trigger throws it -----
  if (((!vr && edge('q', keys.KeyQ)) || (vr && edge('grip', inp.grip))) && !P.held) {
    if (P.flares > 0) { P.flares--; lightFlare(); } else { sfx.ui(); showMsg('NO FLARES', 'Flares are in red tins around the pit', 2); }
  }
  // ----- interact (E / trigger), or throw a held flare -----
  const target = (game.phase !== 'escape') ? findTarget() : null;
  game.target = target;
  const use = vr ? edge('trig', inp.trig) : (edge('e', keys.KeyE));
  const throwIt = vr ? (use && !target) : edge('mouse', mouseDown);
  if (use && target) { target.act(); haptic('right', 0.25, 25); }
  else if (throwIt && P.held) throwFlare();
  // ----- hiding: in a refuge hole, lamp off, still -----
  const reg = LV.regionAt(P.x, P.z);
  P.hidden = !!(reg && reg.manhole) && !P.lampOn && !P.held && P.speed < 0.7;
  if (P.hidden && !P.wasHidden) showMsg('HIDDEN', 'Stay still and keep your lamp off', 2.5);
  P.wasHidden = P.hidden;
  // track a safe spot (outside the gas) to stagger back to
  if (gasExposure(P.x, P.z) <= 0) { P.safe[0] = P.x; P.safe[1] = P.z; }
  // step out of the cage → the intro failure
  if (game.phase === 'intro' && (P.x > -3.6 || game.introT > 7)) startFailure();
  if (game.phase === 'board' && LV.regionAt(P.x, P.z) && LV.regionAt(P.x, P.z).kind === 'cage') startEscape();
}
function woundText() { return P.wounds >= diff.wounds ? 'You are unhurt' : P.wounds === 1 ? 'One more and it has you' : `${P.wounds} more hits and it has you`; }

// ---------- cap lamp ----------
function lampUpdate(dt) {
  const on = P.lampOn && P.alive && P.swapT <= 0;
  if (on) P.battery = Math.max(0, P.battery - dt * diff.drain / 100);
  let pw = P.battery > 0.2 ? 1 : 0.25 + 0.75 * (P.battery / 0.2);
  if (P.battery <= 0) pw = 0.08;   // a dull glow from a flat cell
  // flicker: a weak cell, and the lamp misbehaves when it is close
  let fl = 1;
  if (P.battery < 0.12 && Math.random() < dt * 5) fl = 0.3;
  if (hew && hew.awake && hew.state !== 'dormant') { const d = Math.hypot(hew.x - P.x, hew.z - P.z); if (d < 9 && Math.random() < dt * (9 - d) * 1.4) fl = Math.random() * 0.5; }
  P.lampFlick = lerp(P.lampFlick || 1, fl, Math.min(1, dt * 30));
  P.lampPower = on ? pw * P.lampFlick : 0;
  const c = camWorld(), q = camQuat();
  P.cx = c.x; P.cy = c.y + 0.07; P.cz = c.z;
  P.dir.set(0, -0.1, -1).normalize().applyQuaternion(q);
  // the eye adapts: a wall or the floor right in the beam is not allowed to blow out
  let d = Math.min(LV.rayDist(c.x, c.z, P.dir.x, P.dir.z, 7), P.dir.y < -0.05 ? Math.max(0.2, c.y) / -P.dir.y : 99);
  if (hew && hew.beamHit > 0.2) d = Math.min(d, Math.hypot(hew.x - c.x, hew.z - c.z));
  // keep the irradiance on the nearest lit surface about constant (like the eye stopping down), full strength from ~6 m
  P.lampNear = lerp(P.lampNear ?? 1, clamp(LAMP_TUNE.near * Math.pow(Math.max(d, 0.3), 1.3) / LAMP_TUNE.i, 0.06, 1), Math.min(1, dt * 6));
  lamp.intensity = LAMP_TUNE.i * P.lampPower * P.lampNear;
  renderer.shadowMap.autoUpdate = P.lampPower > 0.001;
  dustMat.uniforms.uCam.value.copy(c); dustMat.uniforms.uLampPos.value.set(P.cx, P.cy, P.cz); dustMat.uniforms.uLampDir.value.copy(P.dir);
  dustMat.uniforms.uPower.value = P.lampPower; dustMat.uniforms.uTime.value = game.t;
  const near = LV.rayDist(c.x, c.z, P.dir.x, P.dir.z, 4) / 4;
  haze.material.opacity = 0.05 * P.lampPower * near * (1 - power.v * 0.6);
}

// ---------- flares ----------
let flareId = 0;
const TEX_FLARE = spriteTex([[0, 'rgba(255,240,220,1)'], [0.2, 'rgba(255,90,40,.9)'], [0.5, 'rgba(255,40,10,.35)'], [1, 'rgba(255,20,0,0)']]);
const TEX_SMOKE = spriteTex([[0, 'rgba(150,120,115,.5)'], [1, 'rgba(120,100,95,0)']]);
function lightFlare() {
  const obj = prepItem(assets.item_flare.clone(true));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_FLARE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glow.scale.setScalar(0.5); scene.add(glow);
  const f = { id: ++flareId, obj, glow, life: FLARE_LIFE, held: true, x: P.x, y: 1.2, z: P.z, vx: 0, vy: 0, vz: 0, smokeT: 0, puffs: [] };
  P.held = f; world.flares.push(f);
  if (renderer.xr.isPresenting && ctrl.right) { obj.rotation.set(0, Math.PI / 2, 0); obj.position.set(0, -0.01, -0.05); ctrl.right.add(obj); }
  else { obj.rotation.set(0.3, Math.PI / 2 + 0.25, 0); obj.position.set(0.2, -0.22, -0.38); camera.add(obj); }
  noise(P.x, P.z, 7, 'flare');
  haptic('right', 0.4, 80);
}
function throwFlare() {
  const f = P.held; if (!f) return;
  const [o, d] = aimRay();
  const tip = new THREE.Vector3(); f.obj.getWorldPosition(tip);
  f.obj.parent.remove(f.obj); scene.add(f.obj);
  f.x = tip.x; f.y = tip.y; f.z = tip.z;
  const sp = renderer.xr.isPresenting ? 8 : 9;
  f.vx = d.x * sp; f.vy = d.y * sp + 2.2; f.vz = d.z * sp; f.held = false; f.spin = rr(5, 9);
  P.held = null; noise(f.x, f.z, 6, 'flare');
}
function flaresUpdate(dt) {
  let best = null, bd = 1e9;
  for (let i = world.flares.length - 1; i >= 0; i--) {
    const f = world.flares[i];
    f.life -= dt;
    if (f.held) { const p = new THREE.Vector3(); f.obj.localToWorld(p.set(0.14, 0, 0)); f.x = p.x; f.y = p.y; f.z = p.z; }
    else if (f.vx || f.vy || f.vz) {
      f.vy -= 9.8 * dt;
      let nx = f.x + f.vx * dt, nz = f.z + f.vz * dt, ny = f.y + f.vy * dt;
      const c = LV.collide(nx, nz, 0.05, false);
      if (Math.abs(c.x - nx) > 1e-4) f.vx *= -0.35; if (Math.abs(c.z - nz) > 1e-4) f.vz *= -0.35;
      nx = c.x; nz = c.z;
      if (ny < 0.03) { ny = 0.03; f.vy = Math.abs(f.vy) > 1.2 ? -f.vy * 0.3 : 0; f.vx *= 0.6; f.vz *= 0.6; if (Math.abs(f.vx) + Math.abs(f.vz) < 0.15 && !f.vy) { f.vx = f.vz = 0; f.obj.rotation.z = 0; sfx.thud(); } }
      if (ny > 3.0) { ny = 3.0; f.vy = -Math.abs(f.vy) * 0.3; }
      f.x = nx; f.y = ny; f.z = nz;
      f.obj.position.set(f.x, f.y, f.z); f.obj.rotation.x += (f.spin || 0) * dt;
    }
    const k = clamp(f.life / 3, 0, 1);
    f.glow.position.set(f.x, f.y, f.z); f.glow.material.opacity = k * (0.75 + 0.25 * Math.random()); f.glow.scale.setScalar(0.45 + Math.random() * 0.12);
    sfx.flare(f.id, f.x, f.y, f.z, f.life > 0);
    // smoke
    f.smokeT -= dt;
    if (f.smokeT <= 0 && f.life > 0) {
      f.smokeT = 0.12;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_SMOKE, transparent: true, depthWrite: false, opacity: 0.5 }));
      s.position.set(f.x, f.y + 0.05, f.z); s.scale.setScalar(0.12); scene.add(s); f.puffs.push({ s, t: 0 });
    }
    for (let j = f.puffs.length - 1; j >= 0; j--) { const p = f.puffs[j]; p.t += dt; p.s.position.y += dt * 0.35; p.s.scale.setScalar(0.12 + p.t * 0.5); p.s.material.opacity = 0.35 * (1 - p.t / 2.5); if (p.t > 2.5) { scene.remove(p.s); p.s.material.dispose(); f.puffs.splice(j, 1); } }
    const d = Math.hypot(f.x - P.x, f.z - P.z);
    if (f.life > 0 && d < bd) { bd = d; best = f; }
    if (f.life <= 0 && !f.puffs.length) {
      if (f.held) { P.held = null; }
      f.obj.parent && f.obj.parent.remove(f.obj); scene.remove(f.glow); sfx.flare(f.id, 0, 0, 0, false);
      world.flares.splice(i, 1);
    }
  }
  if (best) { flareLight.position.set(best.x, best.y + 0.08, best.z); flareLight.intensity = 9 * clamp(best.life / 3, 0, 1) * (0.75 + 0.25 * Math.random()); }
  else flareLight.intensity = 0;
}

// ---------- blackdamp ----------
function gasExposure(x, z) {
  if (game.gas <= 0.01) return 0;
  const [x0, z0, x1, z1] = GAS;
  const e = Math.min(x - x0, x1 - x, z - z0 + 1, z1 - z + 1);   // metres inside the pocket (soft at the ends)
  return e <= 0 ? 0 : Math.min(1, e / 1.5) * game.gas;
}
function gasUpdate(dt) {
  if (power.v > 0.5 && game.phase !== 'intro') { game.fans = Math.min(1, game.fans + dt / 3); game.gas = Math.max(0, game.gas - dt / 25); }
  if (!P.alive) return;
  const ex = gasExposure(P.x, P.z);
  if (ex > 0) { P.oxygen -= dt * ex / 9; if (!game.gasWarned) { game.gasWarned = true; showMsg('BLACKDAMP', 'No air down here — get through fast or turn back', 4); } }
  else P.oxygen = Math.min(1, P.oxygen + dt / 4);
  if (P.oxygen <= 0) {   // you black out and come to where the air is good
    P.oxygen = 0.45; P.wounds--; sfx.thud(); fade = 1; fadeTarget = 0;
    if (P.wounds <= 0) { die('gas'); return; }
    placePlayer(P.safe[0], P.safe[1], P.yaw); showMsg('YOU BLACKED OUT', woundText(), 3.5); hurtFlash = 1;
  }
}

// ---------- the creature ----------
function onCreature(ev, a) {
  if (ev === 'attack') startScare();
  else if (ev === 'spotted') { sfx.sting('spotted'); haptic('both', 0.6, 120); if (!game.spottedOnce) { game.spottedOnce = true; showMsg('RUN', 'Break its line of sight — a door, a flare or a refuge hole', 4); } }
  else if (ev === 'wake' && a !== 'scripted') { /* the howl carries through the whole pit */ }
}
function startScare() {
  if (game.scare || !P.alive) return;
  const fatal = P.wounds <= 1;
  game.scare = { t: 0, fatal };
  P.wounds = Math.max(0, P.wounds - 1);
  const d = dirFrom(P.yaw); let x = P.x + d.x * 0.72, z = P.z + d.z * 0.72;
  if (LV.walkable(x, z, true)) { hew.x = x; hew.z = z; }
  hew.yaw = yawTo(P.x - hew.x, P.z - hew.z);
  hew.anim.scream = 1.4; hew.anim.lunge = 1;
  sfx.creature('scare', hew.x, 1.6, hew.z); haptic('both', 1, 450); shake = 1; hurtFlash = 1;
  if (P.held) { P.held.held = false; P.held.vx = 0.5; P.held.vy = 0.5; P.held.vz = 0.5; const w = new THREE.Vector3(); P.held.obj.getWorldPosition(w); P.held.obj.parent.remove(P.held.obj); scene.add(P.held.obj); P.held.x = w.x; P.held.y = w.y; P.held.z = w.z; P.held = null; }
}
function scareUpdate(dt) {
  const s = game.scare; s.t += dt;
  hew.state = 'attack';
  hew.yaw = yawTo(P.x - hew.x, P.z - hew.z);
  if (!renderer.xr.isPresenting) {   // desktop: the view is wrenched round to face it
    const want = yawTo(hew.x - P.x, hew.z - P.z); let da = want - P.yaw; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
    P.yaw += da * Math.min(1, dt * 14); rig.rotation.y = P.yaw; P.pitch = lerp(P.pitch, 0.05, Math.min(1, dt * 10)); camera.rotation.x = P.pitch;
  }
  if (s.t > 1.15) {
    game.scare = null; hew.anim.lunge = 0;
    if (s.fatal) die('taken');
    else { hew.go('retreat', hew.farPoint([P.x, P.z])); P.stagger = 1.0; showMsg('HURT', woundText(), 3.5); }
  }
}
function sightingUpdate() {
  if (game.sighted || game.phase !== 'fuses' || !hew) return;
  const r = LV.regionAt(P.x, P.z);
  if (!r || r.name !== 'main_w' || P.x < 26) return;
  const looking = Math.abs(((P.yaw + Math.PI / 2) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI) < 0.55;   // facing east
  const far = Math.hypot(hew.x - P.x, hew.z - P.z) > 30;
  if (!looking || !far || ['chase', 'hunt'].includes(hew.state)) return;
  game.sighted = true;
  const [a, , c] = L.sighting;
  hew.x = a[0]; hew.z = a[1]; hew.awake = true; hew.go('dash', [c[0], c[1]]);
  setTimeout(() => sfx.creature('click', hew.x, 1.6, hew.z), 900);
}

// ---------- death / respawn / ending ----------
function die(cause) {
  if (!P.alive) return;
  P.alive = false; game.deaths++; game.deathT = 0; game.deathCause = cause;
  fadeTarget = 1; sfx.sting('death');
  if (P.held) { P.held.life = Math.min(P.held.life, 0.5); }
  showMsg(cause === 'gas' ? 'THE BLACKDAMP TOOK YOU' : 'IT HAS YOU', diff.respawn ? 'You come round where you last felt safe…' : 'Hard mode: no second chances', 5);
}
function respawn() {
  const cp = game.checkpoint || { x: 6.5, z: 3.5, yaw: -Math.PI / 2 };
  P.alive = true; P.wounds = diff.wounds; P.oxygen = 1; P.stamina = 1; P.battery = Math.max(P.battery, 0.5); P.lampOn = true; P.stagger = 0;
  placePlayer(cp.x, cp.z, cp.yaw); fadeTarget = 0;
  const far = hew.farPoint([cp.x, cp.z]); hew.x = far[0]; hew.z = far[1]; hew.go('roam'); hew.menace = 0; hew.calmT = 0;
  if (game.phase === 'wait') { game.waitT = Math.max(game.waitT, 15); }
  showMsg('ALIVE', objective(), 4);
}
function startEscape() {
  setPhase('escape'); game.endT = 0; game.runEnd = game.runT;
  if (LV.level.gate) LV.level.gate.position.y = LV.level.gate.userData.y0 - 2.0;
  sfx.door('shut', -4.07, 1.2, 0); sfx.sting('escape');
  if (hew && hew.state !== 'dormant') { hew.go('chase'); }
}
function finish() {
  game.state = 'end'; fadeTarget = 1;
  const t = game.runEnd, key = 'blackdamp.best.' + diff.key;
  const prev = +localStorage.getItem(key) || 0;
  game.newBest = !prev || t < prev; if (game.newBest) localStorage.setItem(key, String(Math.round(t)));
  showEnd();
}

// ---------- phase flow ----------
function startFailure() {
  setPhase('fuses'); powerSeq(false);
  game.checkpoint = { x: 6.5, z: 3.5, yaw: -Math.PI / 2 };
  setTimeout(() => { if (game.state === 'play') showMsg('POWER FAILURE', `Get the power back on — the substation panel needs ${game.need} fuse${game.need > 1 ? 's' : ''}`, 6.5); }, 1600);
}
function phaseUpdate(dt) {
  game.introT += dt;
  // once you are out on the landing the cage is called back up and the gate drops behind you
  if (!game.cageGone && game.phase !== 'intro' && game.phase !== 'escape' && P.x > -3.6 && game.cageV === 0 && game.cageY === 0) {
    game.cageGone = true; game.cageV = 1; sfx.door('shut', -4.07, 1.5, 0);
    setTimeout(() => { if (game.state === 'play' && game.phase === 'fuses') showMsg('THE CAGE IS GONE', 'Somebody called it back up. Restore the power and ring for it', 4.5); }, 2500);
  }
  // the cage leaves after the failure, comes back after the signal
  if (game.cageV === 1) { const y = Math.min(70, game.cageY + dt * (1.5 + game.cageY * 0.2)); setCageY(y); sfx.winder(-5.8, Math.min(12, y), 0, y < 60 ? 1 : 0); if (y >= 70) { game.cageV = 0; sfx.winder(0, 0, 0, 0); } }
  if (game.phase === 'wait') {
    game.waitT -= dt; updateObjective();
    const y = Math.max(0, 46 * (game.waitT / diff.wait));
    setCageY(y); sfx.winder(-5.8, Math.min(8, y + 2), 0, y > 0 ? 1 : 0);
    if (hew && hew.awake && Math.floor(game.waitT) % 7 === 0 && game.waitT % 1 < dt) hew.hear(P.x, P.z, 60, 'bell');   // it keeps coming
    if (game.waitT <= 0) { setCageY(0); sfx.winder(0, 0, 0, 0); setPhase('board'); sfx.door('shut', -4.07, 2.5, 0); showMsg('THE CAGE IS DOWN', 'Get in!', 4); }
  }
  if (game.phase === 'escape') {
    game.endT += dt;
    if (game.endT > 1.4) {
      const y = (game.endT - 1.4) * (0.6 + (game.endT - 1.4) * 0.5);
      setCageY(y); rig.position.y = y; sfx.winder(-5.8, y + 1, 0, 1);
      if (LV.level.gate) LV.level.gate.position.y = LV.level.gate.userData.y0 - 2.0;
    }
    if (game.endT > 7.5 && game.state === 'play') { sfx.winder(0, 0, 0, 0); finish(); }
  }
  // it wakes on its own after a while
  if (hew && !hew.awake && game.phase !== 'intro') { game.wakeT -= dt; if (game.wakeT <= 0) hew.wake('time'); }
}
function newGame(level) {
  diff = DIFF[level] || DIFF.normal; game.level = level;
  game.state = 'play'; game.phase = 'intro'; game.t = 0; game.runT = 0; game.introT = 0;
  game.need = diff.need; game.slots = SLOTS - diff.need; game.found = 0; game.notes = new Set(); game.sighted = false; game.spottedOnce = false; game.gasWarned = false;
  game.fans = 0; game.gas = 1; game.cageGone = false; game.wakeT = diff.wake; game.scare = null; game.deaths = 0; game.flicT = 30; game.checkpoint = null; game.cageV = 0; game.objText = '';
  P.alive = true; P.wounds = diff.wounds; P.battery = 1; P.lampOn = true; P.flares = diff.flares; P.cells = 0; P.medkits = 0; P.fuses = 0; P.stamina = 1; P.oxygen = 1;
  P.crouch = false; P.crouchLock = false; P.runLock = false; P.held = null; P.busy = null; P.swapT = 0; P.stagger = 0;
  for (const f of world.flares) { f.obj.parent && f.obj.parent.remove(f.obj); scene.remove(f.glow); for (const p of f.puffs) scene.remove(p.s); sfx.flare(f.id, 0, 0, 0, false); }
  world.flares.length = 0;
  for (const id in LV.level.doors) { const D = LV.level.doors[id]; D.open = D.target = 0; D.forced = false; }
  power.v = 1; power.seq = null; LV.setPower(1, 1);
  setCageY(0);
  spawnItems();
  const [cx, cz] = L.creatureStart;
  hew.x = cx; hew.z = cz; hew.yaw = rr(0, 6.28); hew.state = 'dormant'; hew.awake = false; hew.enraged = false; hew.menace = 0; hew.target = null; hew.path = null;
  hew.diff = diff; hew.place();
  const [sx, , sz, syaw] = L.start; placePlayer(sx, sz, syaw);
  P.safe = [sx, sz];
  fade = 1; fadeTarget = 0;
  hideMenus(); updateObjective();
  showMsg('BLACKDAMP COLLIERY', 'November 1963. The night shift never came up.', 5);
}

// ---------- ambience of the pit ----------
let ambT = 2;
function ambienceUpdate(dt) {
  ambT -= dt;
  if (ambT <= 0) {
    ambT = rr(1.5, 5);
    const a = rr(0, Math.PI * 2), d = rr(3, 14), x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    const k = rnd();
    sfx.ambient(k < 0.45 ? 'drip' : k < 0.7 ? 'creak' : k < 0.82 ? 'trickle' : 'settle', x, rr(1.5, 3), z);
    if (hew && !hew.awake && rnd() < 0.18) sfx.creature('tap', hew.x, 1.0, hew.z);   // the knocking from the old workings
  }
  const dH = hew ? Math.hypot(hew.x - P.x, hew.z - P.z) : 99;
  const chase = hew && hew.state === 'chase';
  mix({ menace: hew ? hew.menace : 0, chase, power: power.v * power.flick, fans: game.fans, gas: clamp(1 - P.oxygen, 0, 1) * (gasExposure(P.x, P.z) > 0 ? 1 : 0.4), muted: false });
  const fear = clamp((hew && hew.awake ? (1 - dH / 16) : 0) + (chase ? 0.4 : 0), 0, 1);
  heartbeat(dt, 70 + fear * 70, game.state === 'play' && P.alive ? Math.max(fear * 0.7, P.wounds === 1 && diff.wounds > 1 ? 0.25 : 0) : 0);
  breathing(dt, game.state === 'play' && P.alive ? Math.max(1 - P.stamina, (1 - P.oxygen) * 1.2, fear * 0.5) : 0);
}

// ---------- UI: VR panels (canvas textures) ----------
function panel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  mesh.renderOrder = 10;
  return { mesh, g: c.getContext('2d'), c, tex, w, h, pw, ph, buttons: [] };
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const STENCIL = '"Big Shoulders Stencil Display","Barlow Condensed",Impact,sans-serif';
const TYPE = '"Special Elite","Courier New",monospace';
const wrist = panel(0.17, 0.11, 512, 330);
const msgP = panel(1.2, 0.3, 1200, 300); msgP.mesh.position.set(0, 0.22, -1.6);
const menuP = panel(1.6, 1.2, 1280, 960);
const readerP = panel(0.66, 0.86, 792, 1032);
const promptP = panel(0.42, 0.075, 840, 150); promptP.mesh.renderOrder = 11;
const pointerLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffd7a0, transparent: true, opacity: 0.75 }));
pointerLine.scale.z = 3; pointerLine.visible = false;
const hurtSphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), new THREE.MeshBasicMaterial({ color: 0x700000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
hurtSphere.renderOrder = 20; camera.add(hurtSphere);
const fadeSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 8), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
fadeSphere.renderOrder = 21; camera.add(fadeSphere);

let msgState = null;
function showMsg(title, sub, dur = 3) { msgState = { title, sub, until: game.t + dur }; drawMsg(); }
function drawMsg() {
  const { g, pw, ph } = msgP; g.clearRect(0, 0, pw, ph);
  const el = $('msg');
  if (!msgState || game.t > msgState.until) { msgP.tex.needsUpdate = true; el.hidden = true; return; }
  g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.95)'; g.shadowBlur = 14;
  g.fillStyle = '#efe4cf'; g.font = `800 100px ${STENCIL}`; g.fillText(msgState.title, pw / 2, 120);
  g.fillStyle = '#cfc3ac'; g.font = `500 44px ${FONT}`;
  wrapText(g, msgState.sub, pw - 80).slice(0, 2).forEach((l, i) => g.fillText(l, pw / 2, 190 + i * 50));
  msgP.tex.needsUpdate = true;
  el.hidden = false; el.querySelector('b').textContent = msgState.title; el.querySelector('span').textContent = msgState.sub;
}
function wrapText(g, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para) { out.push(''); continue; }
    let line = '';
    for (const w of para.split(' ')) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}
function drawWrist() {
  const { g, pw, ph } = wrist; g.clearRect(0, 0, pw, ph);
  g.fillStyle = 'rgba(12,10,8,.9)'; rrect(g, 0, 0, pw, ph, 24); g.fill();
  g.strokeStyle = 'rgba(214,160,80,.35)'; g.lineWidth = 3; rrect(g, 2, 2, pw - 4, ph - 4, 22); g.stroke();
  // lamp cell
  g.fillStyle = '#c9bca4'; g.font = `600 28px ${FONT}`; g.textAlign = 'left'; g.fillText('LAMP', 22, 40);
  g.fillStyle = '#2a241d'; rrect(g, 90, 18, 260, 28, 6); g.fill();
  const b = P.battery; g.fillStyle = b > 0.4 ? '#e8d6a8' : b > 0.2 ? '#e8a548' : '#e05a3c'; rrect(g, 92, 20, 256 * b, 24, 5); g.fill();
  g.fillStyle = '#efe4cf'; g.font = `700 30px ${FONT}`; g.fillText(`${Math.ceil(b * 100)}%${P.cells ? '  +' + P.cells : ''}`, 362, 42);
  // wounds
  g.textAlign = 'right';
  for (let i = 0; i < diff.wounds; i++) { g.fillStyle = i < P.wounds ? '#c8322a' : '#3a2a26'; g.beginPath(); g.arc(pw - 28 - i * 30, 32, 11, 0, 7); g.fill(); }
  // inventory
  g.textAlign = 'left'; g.font = `700 34px ${FONT}`; g.fillStyle = '#efe4cf';
  const fitted = game.slots;
  g.fillText(`FUSES ${fitted + P.fuses}/${SLOTS}`, 22, 96);
  g.fillStyle = '#ff7a4a'; g.fillText(`FLARE ${P.flares}`, 210, 96);
  g.fillStyle = '#9fd48a'; g.fillText(`AID ${P.medkits}`, 360, 96);
  // objective
  g.fillStyle = '#d9cbb0'; g.font = `500 30px ${FONT}`;
  wrapText(g, objective(), pw - 44).slice(0, 2).forEach((l, i) => g.fillText(l, 22, 146 + i * 34));
  // oxygen / status
  if (P.oxygen < 0.999) { g.fillStyle = '#9db8c8'; g.font = `600 26px ${FONT}`; g.fillText('AIR', 22, 238); g.fillStyle = '#1c232a'; rrect(g, 70, 220, 300, 22, 6); g.fill(); g.fillStyle = P.oxygen > 0.35 ? '#8fc8e8' : '#e05a3c'; rrect(g, 72, 222, 296 * P.oxygen, 18, 5); g.fill(); }
  if (P.hidden) { g.fillStyle = '#9fd48a'; g.font = `700 30px ${FONT}`; g.textAlign = 'right'; g.fillText('HIDDEN', pw - 22, 240); }
  if (game.target) { g.textAlign = 'center'; g.fillStyle = '#ffd38a'; g.font = `700 32px ${FONT}`; g.fillText(game.target.label() + '  [trigger]', pw / 2, 300); }
  else { g.textAlign = 'center'; g.fillStyle = '#7d715f'; g.font = `500 24px ${FONT}`; g.fillText(`A lamp · B cell · X aid · grip flare · ${fmtT(game.runT)}`, pw / 2, 300); }
  wrist.tex.needsUpdate = true;
}
let promptFor = null;
function drawPrompt() {
  const t = game.target, vr = renderer.xr.isPresenting;
  const el = $('prompt');
  if (!t || !P.alive || reader.open) { el.hidden = true; promptP.mesh.visible = false; promptFor = null; return; }
  const text = t.label();
  if (vr) {
    if (promptFor !== text) {
      promptFor = text; const { g, pw, ph } = promptP; g.clearRect(0, 0, pw, ph);
      g.fillStyle = 'rgba(12,10,8,.82)'; rrect(g, 0, 0, pw, ph, 30); g.fill();
      g.fillStyle = '#ffe2b0'; g.font = `700 70px ${FONT}`; g.textAlign = 'center'; g.fillText(text, pw / 2, 98); promptP.tex.needsUpdate = true;
    }
    if (!promptP.mesh.parent) scene.add(promptP.mesh);
    const c = camWorld(); promptP.mesh.position.copy(t.pos).add(new THREE.Vector3(0, 0.16, 0)).lerp(c, 0.25);
    promptP.mesh.lookAt(c); promptP.mesh.visible = true;
  } else { el.hidden = false; el.innerHTML = `<kbd>E</kbd> ${text}`; }
}
// note / plan reader
const reader = { open: false, kind: null };
function drawPaper(title, body) {
  const { g, pw, ph } = readerP; g.clearRect(0, 0, pw, ph);
  g.fillStyle = '#d8ccb0'; g.fillRect(0, 0, pw, ph);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${90 + Math.random() * 40},${70 + Math.random() * 30},40,${Math.random() * 0.07})`; g.fillRect(Math.random() * pw, Math.random() * ph, 2 + Math.random() * 6, 2 + Math.random() * 6); }
  const grd = g.createRadialGradient(pw / 2, ph / 2, ph * 0.2, pw / 2, ph / 2, ph * 0.75); grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(70,45,20,.35)'); g.fillStyle = grd; g.fillRect(0, 0, pw, ph);
  g.fillStyle = '#2a2018'; g.font = `400 46px ${TYPE}`; g.textAlign = 'left'; g.fillText(title.toUpperCase(), 56, 96);
  g.fillStyle = '#4a3a2a'; g.fillRect(56, 116, pw - 112, 2);
  g.font = `400 33px ${TYPE}`; g.fillStyle = '#231a12';
  wrapText(g, body, pw - 112).forEach((l, i) => g.fillText(l, 56, 176 + i * 42));
  g.font = `400 26px ${TYPE}`; g.fillStyle = '#6a5a48'; g.textAlign = 'center'; g.fillText(renderer.xr.isPresenting ? 'trigger — put it away' : 'E — put it away', pw / 2, ph - 34);
  readerP.tex.needsUpdate = true;
}
function drawPlan() {
  const { g, pw, ph } = readerP; g.clearRect(0, 0, pw, ph);
  g.fillStyle = '#d9d4c2'; g.fillRect(0, 0, pw, ph);
  g.fillStyle = '#26303a'; g.font = `800 52px ${STENCIL}`; g.textAlign = 'center'; g.fillText('No.4 SEAM — PLAN', pw / 2, 70);
  // fit the mine into the sheet
  const xs = LV.REG.filter(r => r.kind !== 'rock'), x0 = Math.min(...xs.map(r => r.x0)), x1 = Math.max(...xs.map(r => r.x1)), z0 = Math.min(...xs.map(r => r.z0)), z1 = Math.max(...xs.map(r => r.z1));
  const s = Math.min((pw - 70) / (x1 - x0), (ph - 220) / (z1 - z0)), ox = (pw - (x1 - x0) * s) / 2, oz = 110;
  const X = (x) => ox + (x - x0) * s, Z = (z) => oz + (z - z0) * s;
  for (const r of LV.REG) {
    if (r.kind === 'rock') continue;
    g.fillStyle = r.kind === 'shaft' || r.kind === 'cage' ? '#5a6672' : r.kind === 'door' ? '#8a5a3a' : r.manhole ? '#6e7d68' : '#f3efe2';
    g.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
  }
  for (const r of LV.REG) if (r.kind === 'rock' && r.name.startsWith('pillar')) { g.fillStyle = '#d9d4c2'; g.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s); }
  g.strokeStyle = 'rgba(160,40,30,.8)'; g.lineWidth = 2; g.setLineDash([6, 5]); g.strokeRect(X(GAS[0]), Z(GAS[1]), (GAS[2] - GAS[0]) * s, (GAS[3] - GAS[1]) * s); g.setLineDash([]);
  g.font = `600 20px ${FONT}`; g.fillStyle = '#26303a'; g.textAlign = 'center';
  const seen = new Set();
  for (const r of LV.REG) { if (!r.label || seen.has(r.label) || r.manhole || r.kind === 'door' || r.kind === 'cage') continue; seen.add(r.label); g.fillText(r.label.toUpperCase(), X((r.x0 + r.x1) / 2), Z((r.z0 + r.z1) / 2) + 6); }
  g.fillStyle = '#a02a1e'; g.fillText('BLACKDAMP', X((GAS[0] + GAS[2]) / 2), Z(GAS[1]) - 6);
  // you are here
  g.fillStyle = '#d23a22'; g.beginPath(); g.arc(X(P.x), Z(P.z), 9, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
  g.font = `700 24px ${FONT}`; g.fillText('YOU ARE HERE', X(P.x), Z(P.z) - 16);
  g.font = `400 24px ${TYPE}`; g.fillStyle = '#3a4048';
  g.fillText('Refuge holes (green) — lamp off, keep still.', pw / 2, ph - 78);
  g.fillText(renderer.xr.isPresenting ? 'trigger — close' : 'E — close', pw / 2, ph - 34);
  readerP.tex.needsUpdate = true;
}
function openReader(kind) {
  reader.open = true; reader.kind = kind;
  if (renderer.xr.isPresenting) {
    const c = camWorld(), yaw = new THREE.Euler().setFromQuaternion(camQuat(), 'YXZ').y;
    readerP.mesh.position.set(c.x - Math.sin(yaw) * 0.62, c.y - 0.12, c.z - Math.cos(yaw) * 0.62); readerP.mesh.rotation.set(-0.2, yaw, 0, 'YXZ'); scene.add(readerP.mesh);
  } else {
    const el = $('reader'); el.hidden = false;
    el.querySelector('img').src = readerP.c.toDataURL('image/jpeg', 0.9);
  }
}
function openNote(key) { const [t, b] = NOTES[key]; drawPaper(t, b); openReader('note'); prevBtn.trig = true; prevBtn.e = true; }
function openPlan() { drawPlan(); openReader('plan'); prevBtn.trig = true; prevBtn.e = true; }
function closeReader() { reader.open = false; scene.remove(readerP.mesh); $('reader').hidden = true; sfx.paper(); updateObjective(); }

// world menus (VR)
function drawMenu(kind) {
  const { g, pw, ph } = menuP; menuP.kind = kind; menuP.buttons = [];
  g.clearRect(0, 0, pw, ph);
  g.fillStyle = 'rgba(10,8,7,.94)'; rrect(g, 0, 0, pw, ph, 30); g.fill();
  g.strokeStyle = 'rgba(214,160,80,.45)'; g.lineWidth = 4; rrect(g, 4, 4, pw - 8, ph - 8, 28); g.stroke();
  g.textAlign = 'center';
  const btn = (label, x, y, w, h, action, sub) => {
    g.fillStyle = '#d6a050'; rrect(g, x, y, w, h, 14); g.fill();
    g.fillStyle = '#140e08'; g.font = `800 56px ${STENCIL}`; g.fillText(label, x + w / 2, y + h / 2 + (sub ? 0 : 20));
    if (sub) { g.font = `600 28px ${FONT}`; g.fillText(sub, x + w / 2, y + h / 2 + 40); }
    menuP.buttons.push({ x, y, w, h, action });
  };
  const best = (k) => { const v = +localStorage.getItem('blackdamp.best.' + k); return v ? 'best ' + fmtT(v) : ''; };
  if (kind === 'main') {
    g.fillStyle = '#efe4cf'; g.font = `800 170px ${STENCIL}`; g.fillText('BLACKDAMP', pw / 2, 200);
    g.font = `500 40px ${FONT}`; g.fillStyle = '#c9bca4'; g.fillText('November 1963. The night shift never came up. Something did.', pw / 2, 262);
    btn('EASY', 110, 320, 320, 150, 'easy', best('easy') || '3 wounds · more cells'); btn('NORMAL', 480, 320, 320, 150, 'normal', best('normal') || '2 wounds'); btn('HARD', 850, 320, 320, 150, 'hard', best('hard') || 'one life');
    g.font = `500 32px ${FONT}`; g.fillStyle = '#b3a68e';
    ['Left stick: move (click to run) · Right stick: turn (click: crouch) · Crouch for real to sneak', 'Trigger: use / throw · Grip: light a flare · A: cap lamp · B: change cell · X: first aid',
      'It hunts by sound and by light. Keep your lamp off when it is close.'].forEach((l, i) => g.fillText(l, pw / 2, 560 + i * 48));
    g.fillStyle = '#d6a050'; g.fillText('Point at a difficulty and pull the trigger', pw / 2, 850);
  } else if (kind === 'over') {
    g.fillStyle = '#c8322a'; g.font = `800 150px ${STENCIL}`; g.fillText('IT HAS YOU', pw / 2, 230);
    g.font = `500 44px ${FONT}`; g.fillStyle = '#c9bca4'; g.fillText(`Hard · ${fmtT(game.runT)} underground · fuses ${game.slots}/${SLOTS}`, pw / 2, 320);
    btn('TRY AGAIN', 220, 440, 380, 160, 'again'); btn('MENU', 680, 440, 380, 160, 'menu');
  } else if (kind === 'end') {
    g.fillStyle = '#efe4cf'; g.font = `800 150px ${STENCIL}`; g.fillText('DAYLIGHT', pw / 2, 210);
    g.font = `600 52px ${FONT}`; g.fillStyle = '#d6a050'; g.fillText(`${diff.name} · ${fmtT(game.runEnd)}${game.newBest ? ' · new best' : ''}`, pw / 2, 300);
    g.font = `500 40px ${FONT}`; g.fillStyle = '#c9bca4'; g.fillText(`Notes found ${game.notes.size} / ${Object.keys(NOTES).length} · times taken ${game.deaths}`, pw / 2, 364);
    btn('AGAIN', 220, 450, 380, 160, 'again'); btn('MENU', 680, 450, 380, 160, 'menu');
  }
  menuP.tex.needsUpdate = true;
}
function placeMenu(dist = 2) {
  const c = camWorld(), yaw = new THREE.Euler().setFromQuaternion(camQuat(), 'YXZ').y;
  menuP.mesh.position.set(c.x - Math.sin(yaw) * dist, Math.max(1.2, c.y - 0.05), c.z - Math.cos(yaw) * dist);
  menuP.mesh.rotation.set(0, yaw, 0); scene.add(menuP.mesh);
}
const ray = new THREE.Raycaster();
function pointerUpdate(trig) {
  if (!ctrl.right || !menuP.mesh.parent) { pointerLine.visible = false; return; }
  const o = ctrl.right.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion()));
  ray.set(o, d);
  const hit = ray.intersectObject(menuP.mesh)[0];
  pointerLine.visible = true; pointerLine.scale.z = hit ? hit.distance : 3;
  if (hit && edge('menutrig', trig)) {
    const u = hit.uv.x * menuP.pw, v = (1 - hit.uv.y) * menuP.ph;
    const b = menuP.buttons.find(b => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h);
    if (b) { sfx.ui(); menuAction(b.action); }
  } else if (!hit) edge('menutrig', trig);
}
let lastLevel = 'normal';
function menuAction(a) {
  initAudio(); startAmbience();
  if (['easy', 'normal', 'hard'].includes(a)) { lastLevel = a; newGame(a); }
  else if (a === 'again') newGame(lastLevel);
  else if (a === 'menu') showMainMenu();
}
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; for (const id of ['menu', 'over', 'end', 'pause']) $(id).hidden = true; $('hud').hidden = !!renderer.xr.isPresenting || DIRECTED; }
function showMainMenu() {
  game.state = 'menu'; game.phase = 'menu'; fadeTarget = 0;
  if (hew) { hew.state = 'dormant'; hew.x = L.creatureStart[0]; hew.z = L.creatureStart[1]; hew.place(); }
  power.v = 1; power.seq = null; LV.setPower(1, 1); setCageY(0);
  P.lampOn = true;
  placePlayer(5.0, 2.6, 1.33);   // the pit bottom under its lights, looking at the cage
  for (const k of ['easy', 'normal', 'hard']) { const el = document.querySelector(`[data-level="${k}"] small`); const v = +localStorage.getItem('blackdamp.best.' + k); if (el && v) el.textContent = 'best ' + fmtT(v); }
  $('hud').hidden = true; $('over').hidden = true; $('end').hidden = true; $('pause').hidden = true;
  if (renderer.xr.isPresenting) { drawMenu('main'); placeMenu(); } else $('menu').hidden = DIRECTED;
}
function showEnd() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (renderer.xr.isPresenting) { drawMenu('end'); placeMenu(1.8); return; }
  const el = $('end'); el.hidden = false;
  el.querySelector('.time').textContent = `${diff.name} · ${fmtT(game.runEnd)}${game.newBest ? ' · new best' : ''}`;
  el.querySelector('.stats').textContent = `Notes found ${game.notes.size} / ${Object.keys(NOTES).length} · times taken ${game.deaths}`;
}
function showOver() {
  game.state = 'over';
  if (document.pointerLockElement) document.exitPointerLock();
  if (renderer.xr.isPresenting) { drawMenu('over'); placeMenu(1.8); return; }
  const el = $('over'); el.hidden = false; el.querySelector('.stats').textContent = `${fmtT(game.runT)} underground · fuses ${game.slots}/${SLOTS}`;
}
// desktop HUD
function drawHTMLHud(dt) {
  const b = P.battery;
  $('batbar').style.width = (b * 100).toFixed(0) + '%'; $('batbar').style.background = b > 0.4 ? '#e8d6a8' : b > 0.2 ? '#e8a548' : '#e05a3c';
  $('batpct').textContent = `${Math.ceil(b * 100)}%${P.cells ? ' · +' + P.cells + ' cell' + (P.cells > 1 ? 's' : '') : ''}${P.lampOn ? '' : ' · off'}`;
  $('wounds').innerHTML = Array.from({ length: diff.wounds }, (_, i) => `<i class="${i < P.wounds ? 'on' : ''}"></i>`).join('');
  $('inv').textContent = `Fuses ${game.slots + P.fuses}/${SLOTS} · Flares ${P.flares} · Aid ${P.medkits}`;
  $('o2').hidden = P.oxygen > 0.999; $('o2bar').style.width = (P.oxygen * 100).toFixed(0) + '%';
  game.objT -= dt;
  const showObj = game.objT > 0 || keys.Tab;
  $('obj').textContent = game.objText; $('obj').style.opacity = showObj ? 1 : 0;
  $('hidden').hidden = !P.hidden;
  const vig = $('vig');
  const hurt = 1 - P.wounds / diff.wounds, gas = 1 - P.oxygen;
  vig.style.opacity = clamp(Math.max(hurt * 0.55, gas * 1.1, hurtFlash), 0, 1).toFixed(2);
  vig.style.background = gas > hurt * 0.5 ? 'radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(0,4,8,.97) 100%)' : 'radial-gradient(ellipse at center, rgba(0,0,0,0) 40%, rgba(110,0,0,.85) 100%)';
}

// ---------- main loop ----------
let last = performance.now(), wristT = 0;
// free trial, then the one-time 'Full Game' add-on from the Meta Horizon Store (see unlock.js)
const UNLOCK = createUnlock({ id: 'blackdamp', title: 'BLACKDAMP', accent: '#d6a050', trialSeconds: 480, endXR: () => renderer.xr.getSession() && renderer.xr.getSession().end(), enterVR: () => enterVR(), vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null });
function update(dt) {
  if (MODE === 'play' && UNLOCK.gate(dt, game.state === 'play')) return;
  game.t += dt;
  powerUpdate(dt);
  if (MODE === 'trailer' || MODE === 'pano' || MODE === 'attract') directorUpdate(dt);
  if (game.state === 'play' && !game.paused) {
    game.runT += dt;
    if (!DIRECTED) phaseUpdate(dt);
    if (game.scare) scareUpdate(dt);
    if (!DIRECTED) playerUpdate(dt);
    if (hew) hew.update(dt, P, world);
    if (!DIRECTED) { sightingUpdate(); gasUpdate(dt); }
    flaresUpdate(dt);
    ambienceUpdate(dt);
    if (!P.alive && !DIRECTED) {
      game.deathT += dt;
      if (game.deathT > 4.5 && game.state === 'play') { if (diff.respawn) respawn(); else showOver(); }
    }
  } else if (game.state === 'menu' || game.state === 'end' || game.state === 'over') {
    if (renderer.xr.isPresenting) pointerUpdate(readVR().trig);
    if (game.state === 'menu' && !renderer.xr.isPresenting && !DIRECTED) { const k = Math.sin(game.t * 0.07) * 0.25; rig.rotation.y = 1.33 + k; }
    if (hew && game.state !== 'menu') hew.update(dt, P, world);
    flaresUpdate(dt);
    mix({ menace: 0, chase: false, power: power.v, fans: game.fans, gas: 0, muted: false });
  }
  LV.updateDoors(dt);
  lampUpdate(dt);
  if (hew) {   // fill light on the creature from the fittings around it
    const c = lightAt(hew.x, hew.z), f = hew.m.skin && hew.m.skin.material.userData.fill;
    if (f) { const ff = flareFill(hew.x, hew.z); f.value.setRGB(c[0] + ff, c[1] + ff * 0.3, c[2] + ff * 0.15); const hf = hew.m.root.userData.fills; if (hf) for (const u of hf) u.value.copy(f.value); }
  }
  { const c = lightAt(P.x, P.z, false); P.lit = c[0] + c[1] > 0.25 || world.flares.some(f => f.life > 0 && Math.hypot(f.x - P.x, f.z - P.z) < 4);
    for (const h of [hands.left, hands.right]) h.material.userData.fill.value.setRGB(c[0] * 0.6 + 0.02, c[1] * 0.6 + 0.02, c[2] * 0.6 + 0.02); }
  updateGlints(dt);
  LV.cullChunks(P.x, P.z, power.v > 0.5 ? 60 : 44);
  hurtFlash = Math.max(0, hurtFlash - dt * 1.4);
  hurtSphere.material.opacity = Math.max(hurtFlash * 0.55, game.state === 'play' && P.alive ? (1 - P.wounds / diff.wounds) * 0.12 : 0);
  fade += (fadeTarget - fade) * Math.min(1, dt * (fadeTarget > fade ? 1.2 : 1.6));
  fadeSphere.material.opacity = Math.max(fade, game.state === 'play' && P.alive ? clamp((0.35 - P.oxygen) * 2.2, 0, 0.85) : 0);
  if (!DIRECTED && !renderer.xr.isPresenting) { camera.position.x = shake > 0 ? (Math.random() - 0.5) * shake * 0.12 : 0; shake = Math.max(0, shake - dt * 1.6); }
  // audio listener on the head
  const c = camWorld(), q = camQuat(), fw = new THREE.Vector3(0, 0, -1).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  setListener(c.x, c.y, c.z, fw.x, fw.y, fw.z, up.x, up.y, up.z);
  // UI
  wrist.mesh.visible = game.state === 'play';
  hands.left.visible = hands.right.visible = renderer.xr.isPresenting;
  if (game.state === 'play') {
    wristT -= dt; if (wristT <= 0 && renderer.xr.isPresenting) { wristT = 0.12; drawWrist(); }
    if (!renderer.xr.isPresenting && !DIRECTED) drawHTMLHud(dt);
    drawPrompt();
  } else { $('prompt').hidden = true; promptP.mesh.visible = false; }
  if (msgState && game.t > msgState.until) { msgState = null; drawMsg(); }
}
function flareFill(x, z) { let s = 0; for (const f of world.flares) if (f.life > 0) { const d2 = (f.x - x) ** 2 + (f.z - z) ** 2; s += 1.2 / (1 + d2 / 2); } return s; }
function updateGlints(dt) {
  for (const it of items) {
    if (it.taken) continue;
    const dx = it.x - P.cx, dy = it.y - P.cy, dz = it.z - P.cz, d = Math.hypot(dx, dy, dz);
    let k = 0;
    if (P.lampPower > 0.05 && d < 11) { const cos = (dx * P.dir.x + dy * P.dir.y + dz * P.dir.z) / d; k = clamp((cos - 0.93) / 0.05, 0, 1) * (1 - d / 11) * P.lampPower; }
    it.glint.material.opacity = k * (0.55 + 0.45 * Math.sin(game.t * 6 + it.ph)) * (it.kind === 'note' ? 0.6 : 1);
  }
}
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); render();
}
// 360° capture: cube camera → equirectangular full-screen pass
let pano = null;
function render() {
  if (MODE === 'pano') {
    if (!pano) {
      const rt = new THREE.WebGLCubeRenderTarget(1536, { type: THREE.HalfFloatType });   // linear HDR faces, tone-mapped once in the equirect pass
      const cc = new THREE.CubeCamera(0.04, 140, rt); scene.add(cc);
      const qm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { env: { value: rt.texture } }, depthTest: false,
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy,0.,1.); }',
        fragmentShader: `uniform samplerCube env; varying vec2 u; void main(){ float lon = (u.x-.5)*6.2831853, lat = (u.y-.5)*3.1415927;
          vec3 d = vec3(cos(lat)*sin(lon), sin(lat), -cos(lat)*cos(lon)); gl_FragColor = vec4(textureCube(env, d).rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
      const qs = new THREE.Scene(); qs.add(qm); pano = { cc, qs, oc: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    }
    const p = camWorld().clone(); haze.visible = false;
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
  const s = new THREE.Vector2(); renderer.getDrawingBufferSize(s); dustMat.uniforms.uScale.value = s.y * 0.0045;
}
addEventListener('resize', resize);

// ---------- input wiring ----------
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Tab') e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousedown', (e) => {
  initAudio(); startAmbience();
  if (game.state !== 'play') return;
  if (!document.pointerLockElement) { canvas.requestPointerLock?.()?.catch?.(() => { }); return; }
  if (e.button === 0) mouseDown = true;
});
addEventListener('mouseup', () => { mouseDown = false; });
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) { mouseDX += e.movementX; mouseDY += e.movementY; } });
document.addEventListener('pointerlockchange', () => {
  if (renderer.xr.isPresenting || DIRECTED) return;
  const locked = document.pointerLockElement === canvas;
  if (game.state === 'play') { game.paused = !locked && !reader.open; $('pause').hidden = locked || reader.open; }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-level],[data-act]'); if (!b) return;
  initAudio(); startAmbience();
  if (b.dataset.level) { menuAction(b.dataset.level); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  else if (b.dataset.act === 'again') { menuAction('again'); canvas.requestPointerLock?.()?.catch?.(() => { }); }
  else if (b.dataset.act === 'menu') { game.paused = false; menuAction('menu'); }
  else if (b.dataset.act === 'resume') { canvas.requestPointerLock?.()?.catch?.(() => { }); }
  else if (b.dataset.act === 'close') { closeReader(); canvas.requestPointerLock?.()?.catch?.(() => { }); }
});
// VR session
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i); rig.add(c);
  c.addEventListener('connected', (e) => {
    const hand = e.data.handedness; ctrl[hand] = c; c.userData.hand = hand;
    if (hands[hand]) { hands[hand].position.set(0, -0.02, 0.05); hands[hand].rotation.set(-0.35, 0, 0); c.add(hands[hand]); }
    if (hand === 'right') c.add(pointerLine);
    if (hand === 'left') { wrist.mesh.position.set(0, 0.035, 0.12); wrist.mesh.rotation.set(-Math.PI * 0.42, 0, 0); c.add(wrist.mesh); }
  });
  c.addEventListener('disconnected', () => { if (ctrl.right === c) ctrl.right = null; if (ctrl.left === c) ctrl.left = null; });
}
async function enterVR() {
  initAudio(); startAmbience();
  try {
    const early = await BOOT.take(), session = early || await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    if (!early) await renderer.xr.setSession(session);
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.add(msgP.mesh); dustMat.uniforms.uScale.value = 9;
    $('menu').hidden = true; $('hud').hidden = true;
    if (game.state === 'play') placePlayer(P.x, P.z, P.yaw); else showMainMenu();
    session.addEventListener('end', () => { resize(); camera.remove(msgP.mesh); scene.remove(menuP.mesh); scene.remove(readerP.mesh); if (game.state === 'play') { placePlayer(P.x, P.z, P.yaw); $('hud').hidden = false; } else showMainMenu(); });
  } catch (e) { console.warn(e); $('vrnote').textContent = 'Could not start VR: ' + e.message; }
}
$('vrbtn').addEventListener('click', enterVR);
if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) { $('vrbtn').hidden = false; $('vrnote').textContent = 'Headset detected — press Enter VR'; } }).catch(() => { });
setOcclusion((x, z) => { const c = camWorld(); return LV.lineClear(c.x, c.z, x, z, false) ? 1 : 0.12; });

// ---------- trailer / pano director: scripted shots staged over the running game ----------
const TRAILER = [
  { d: 6.0, kind: 'cage', title: true },
  { d: 5.2, kind: 'fail', cap: 'November 1963. The night shift never came up.' },
  { d: 5.4, kind: 'road', cap: 'Something has been down here since 1891.' },
  { d: 5.4, kind: 'dormant', cap: 'It hunts by sound, and by light.' },
  { d: 4.8, kind: 'flare', cap: 'Keep your lamp alive. Light a flare.' },
  { d: 5.2, kind: 'power', cap: 'Restore the power. Ring for the cage.' },
  { d: 4.6, kind: 'chase', cap: 'Then run.' },
  { d: 5.6, kind: 'end', end: true },
];
{ let t = 0; for (const s of TRAILER) { s.t = t; t += s.d; } }
// attract: a caption-free loop of the quieter shots, for the website's hero video
const ATTRACT = ['road', 'flare', 'dormant'].map(k => ({ ...TRAILER.find(s => s.kind === k), cap: null }));
{ let t = 0; for (const s of ATTRACT) { s.t = t; t += s.d; } }
const PANO_SHOTS = [{ t: 0, d: 1e9, kind: 'pano' }];
const director = { clock: 0, shot: null };
function ev(type, extra = {}) { if (CAPTURE) (window.__ev ||= []).push({ t: +director.clock.toFixed(3), type, ...extra }); }
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIO = (t) => smooth(clamp(t, 0, 1));
const L3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const turnTo = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
function camAt(p, l, bob = 0, t = 0) { const s = Math.sin(t * 4.4); setCam(p[0] + s * 0.012 * bob, p[1] + Math.abs(s) * 0.028 * bob, p[2], l[0], l[1], l[2]); }
function crt(x, z, yaw, st = 'roam', speed = 0) { hew.frozen = true; hew.x = x; hew.z = z; hew.yaw = yaw; if (hew.state !== st) { hew.state = st; hew.stateT = 0; } hew.awake = st !== 'dormant'; hew.forceSpeed = speed; hew.place(); }
const hideCrt = () => crt(140, -60, 0, 'roam', 0);
function shotEnter(s) {
  P.battery = 1; P.lampOn = true; hew.anim.cower = 0; hew.anim.lunge = 0; hew.anim.scream = 0;
  for (const f of world.flares) f.life = Math.min(f.life, 0.01);
  if (P.held) { P.held.life = 0; P.held = null; }
  power.seq = null; ev('cut', { kind: s.kind });
  if (s.kind !== 'cage' && s.kind !== 'pano') fade = 1;   // every cut opens out of black
  switch (s.kind) {
    case 'cage': stage({ power: 1, lamp: 1 }); hideCrt(); setCageY(14); ev('cage'); break;
    case 'fail': stage({ power: 1, lamp: 1 }); setCageY(0); hideCrt(); break;
    case 'road': stage({ power: 0, lamp: 1 }); crt(60, -24, Math.PI, 'chase', 0); break;
    case 'dormant': stage({ power: 0, lamp: 1 }); crt(8, -20.8, Math.PI / 2, 'dormant', 0); hew.anim.rest = 1; break;
    case 'flare': stage({ power: 0, lamp: 1 }); crt(60, -25.5, Math.PI, 'chase', 3.0); P.flares = 1; break;
    case 'power': stage({ power: 0, lamp: 1 }); hideCrt(); game.slots = SLOTS; break;
    case 'chase': stage({ power: 1, lamp: 1 }); crt(64, 0, -Math.PI / 2, 'chase', 4.3); break;
    case 'end': stage({ power: 0, lamp: 1 }); setCageY(0); crt(-5.2, 0.1, -Math.PI / 2, 'roam', 0); break;
    case 'pano': stage({ power: 1, lamp: 1 }); setCageY(0); crt(84, 0.2, Math.PI / 2, 'roam', 1.25); break;
  }
}
function shotUpdate(s, lt, dt) {
  switch (s.kind) {
    case 'cage': {   // riding the cage down the shaft, looking out through the gate
      const y = 14 * (1 - easeOut(lt / 5.6)); setCageY(y);
      camAt([-6.4, 1.62 + y, -0.25], [-2.0, 1.45 + y * 0.97, 0.35]);
      if (lt >= 5.6 && !s.landed) { s.landed = true; ev('clank'); }
      break;
    }
    case 'fail': {   // out onto the lit pit bottom... and the mains die
      const e = easeIO(lt / s.d);
      camAt(L3([-3.0, 1.62, 0.8], [0.6, 1.62, 0.35], e), L3([10, 1.5, -2.2], [12, 1.35, 0.6], e), 0.6, lt);
      if (lt >= 2.3 && !s.failed) { s.failed = true; powerSeq(false); ev('fail'); }
      break;
    }
    case 'road': {   // the main road in the dark; far ahead something crosses the junction
      scene.fog.density = 0.045;
      camAt(L3([44, 1.62, 0.3], [47.5, 1.62, 0.1], lt / s.d), [60, 1.45, 0], 1, lt);
      if (lt < 1.2) crt(60, -24, Math.PI, 'chase', 0);
      else if (lt < 2.9) crt(60, -5.5 + (lt - 1.2) * 3.2, Math.PI, 'roam', 2.4);
      else if (lt < 4.1) { hew.state = 'roam'; hew.forceSpeed = 0; hew.yaw = turnTo(hew.yaw, Math.PI / 2, Math.min(1, dt * 6)); hew.place(); if (!s.cl) { s.cl = true; ev('screech', { far: 1 }); } }
      else crt(60, hew.z + 4.3 * dt, turnTo(hew.yaw, Math.PI, Math.min(1, dt * 10)), 'chase', 4.3);
      break;
    }
    case 'dormant': {   // creeping up on it while it feeds... it turns
      camAt(L3([12.6, 1.5, -20.55], [10.6, 1.42, -20.7], easeIO(lt / 4.2)), [8, 0.8, -20.8], 0.35, lt);
      if (lt >= 3.0 && !s.woke) { s.woke = true; hew.state = 'hunt'; hew.stateT = 0; hew.awake = true; hew.anim.scream = 1.3; ev('wake'); }
      if (s.woke) {
        hew.yaw = turnTo(hew.yaw, yawTo(P.x - hew.x, P.z - hew.z), Math.min(1, dt * 7));
        if (lt >= 4.3) { hew.forceSpeed = 4; const dx = P.x - hew.x, dz = P.z - hew.z, d = Math.hypot(dx, dz); if (d > 1.4) { hew.x += dx / d * 4 * dt; hew.z += dz / d * 4 * dt; } }
        hew.place();
      }
      break;
    }
    case 'flare': {   // a thrown flare stops it dead
      camAt([60, 1.55, -14], [60, 0.9, -26], 0.3, lt);
      if (lt >= 0.25 && !s.lit) { s.lit = true; lightFlare(); ev('flare'); }
      if (lt >= 1.0 && !s.thrown) { s.thrown = true; throwFlare(); ev('throw'); }
      if (!s.recoil) {
        crt(60, -25.5 + lt * 3.0, Math.PI, 'chase', 3.0);
        const f = world.flares.find(f => !f.held && f.life > 0);
        if (f && lt > 1.4 && Math.abs(f.z - hew.z) < 4.2) { s.recoil = lt; hew.anim.cower = 1; hew.anim.scream = 0.8; ev('screech'); }
      } else {
        const r = lt - s.recoil; hew.forceSpeed = r < 0.75 ? 0 : 4;
        if (r > 0.45) hew.yaw = turnTo(hew.yaw, 0, Math.min(1, dt * 8));
        if (r > 0.75) hew.z -= 4 * dt;
        hew.place();
      }
      break;
    }
    case 'power': {   // the breaker goes in and the lights stutter back
      const e = easeIO((lt - 2.2) / 3.0);
      camAt(L3([3.0, 1.58, -15.55], [4.6, 1.62, -12.4], e), L3([3.0, 1.38, -16.92], [2.0, 1.4, -16.5], e), 0, lt);
      if (lt >= 1.4 && !s.br) { s.br = true; powerSeq(true); ev('breaker'); }
      if (lt >= 3.1 && !s.pw) { s.pw = true; ev('power'); }
      break;
    }
    case 'chase': {   // backing away down the lit road as it comes
      const cx = 78 + lt * 1.75;
      camAt([cx, 1.62, 0.1], [60, 1.35, 0], 1.4, lt * 1.6);
      let x = 64 + lt * 4.3;
      if (lt > 3.95) {
        x = Math.min(cx - 0.8, 64 + 3.95 * 4.3 + (lt - 3.95) * 9);
        crt(x, 0, -Math.PI / 2, 'attack', 0); hew.anim.lunge = Math.min(1, hew.anim.lunge + dt * 6);
        if (!s.sc) { s.sc = true; hew.anim.scream = 1.4; ev('scare'); }
      } else crt(x, 0, -Math.PI / 2, 'chase', 4.3);
      if (!s.run) { s.run = true; ev('run'); }
      const fl = [[1.2, 1.34], [2.55, 2.63], [3.45, 3.6]].some(([a, b]) => lt >= a && lt < b) ? 0.22 : 1; LV.setPower(1, fl); scene.fog.density = lerp(0.075, 0.034, fl);
      if (lt > s.d - 0.12) fade = 1;
      break;
    }
    case 'end': {   // the cage is down... and it is waiting in it
      camAt(L3([3.2, 1.62, 0.45], [0.4, 1.62, 0.25], easeOut(lt / s.d)), [-6, 1.45, 0], 0.15, lt);
      break;
    }
    case 'pano': {   // 360: the junction under failing lights; it walks in from the east road
      setCam(60, 1.62, 0.2, 70, 1.5, 0.2);
      crt(Math.max(66, 84 - lt * 1.25), 0.2, Math.PI / 2, 'roam', lt * 1.25 < 18 ? 1.25 : 0);
      const fl = Math.sin(lt * 7.3) > 0.97 || (lt % 3.7 > 3.45) ? 0.2 : 1; LV.setPower(1, fl); scene.fog.density = lerp(0.075, 0.034, fl);
      break;
    }
  }
}
function directorUpdate(dt) {
  director.clock += dt;
  const list = MODE === 'pano' ? PANO_SHOTS : MODE === 'attract' ? ATTRACT : TRAILER, tt = director.clock;
  const s = list.find(x => tt >= x.t && tt < x.t + x.d) || list[list.length - 1];
  if (s !== director.shot) { director.shot = s; shotEnter(s); if (MODE !== 'pano' && camera.fov !== 60) { camera.fov = 60; camera.updateProjectionMatrix(); } }
  shotUpdate(s, tt - s.t, dt);
  if (MODE === 'trailer') {
    const cap = $('cap'), logo = $('logo');
    const fadeIn = (a, b) => clamp(Math.min((tt - a) / 0.5, (b - tt) / 0.4), 0, 1);
    cap.textContent = s.cap || ''; cap.style.opacity = s.cap ? fadeIn(s.t + 0.5, s.t + s.d - 0.25) : 0;
    logo.hidden = false; logo.classList.toggle('end', !!s.end);
    logo.style.opacity = s.title ? fadeIn(s.t + 1.0, s.t + s.d - 0.4) : s.end ? clamp((tt - s.t - 2.3) / 0.8, 0, 1) : 0;
  }
}
function stage(o = {}) {
  if ('power' in o) { power.seq = null; power.v = o.power; LV.setPower(o.power, 1); updateItemFill(); }
  if ('lamp' in o) P.lampOn = !!o.lamp;
  if ('battery' in o) P.battery = o.battery;
  if ('fog' in o) scene.fog.density = o.fog;
  if (o.lampI) LAMP_TUNE.i = o.lampI;
  if (o.lampNear) LAMP_TUNE.near = o.lampNear;
  if (o.fillOn) LAMP_TUNE.fillOn = o.fillOn;
  if (o.fillOff) LAMP_TUNE.fillOff = o.fillOff;
  if (o.lampA) { lamp.angle = o.lampA; dustMat.uniforms.uCos.value = Math.cos(o.lampA); }
  if (o.curve && LV.level.lmUniforms) LV.level.lmUniforms.uLmCurve.value.set(...o.curve);
  if ('exposure' in o) renderer.toneMappingExposure = o.exposure;
  if (o.crt && hew) {
    const [x, z, yaw, st] = o.crt; hew.x = x; hew.z = z; hew.yaw = yaw; hew.state = st || 'roam'; hew.awake = st !== 'dormant'; hew.place();
    hew.frozen = !o.crtLive; hew.forceSpeed = o.crtSpeed || 0; if (st === 'dormant') hew.anim.rest = 1;
    if (o.anim) Object.assign(hew.anim, o.anim);
  }
  if (o.cam) { const [x, y, z, lx, ly, lz] = o.cam; setCam(x, y, z, lx, ly, lz); }
  if (o.flare) { P.flares = 1; lightFlare(); if (o.flare === 'throw') throwFlare(); }
  if ('cage' in o) setCageY(o.cage);
  if (o.door) for (const [id, v] of Object.entries(o.door)) { const D = LV.level.doors[id]; if (D) D.open = D.target = v; }
}
function setCam(x, y, z, lx, ly, lz) {
  rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
  camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); camera.updateMatrixWorld(true);
  P.x = x; P.z = z;
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); P.yaw = e.y; P.pitch = e.x;
}

// ---------- boot ----------
resize();
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'BLACKDAMP', accent: '#d6a050' });
(async () => {
  $('loadbar').style.width = '5%';
  await LV.loadLevel(scene, 'assets/', p => $('loadbar').style.width = (5 + p * 70) + '%');
  $('loadbar').style.width = '78%';
  const gl = await new GLTFLoader().loadAsync('assets/blackdamp.glb', e => e.total && ($('loadbar').style.width = (78 + 20 * e.loaded / e.total) + '%'));
  for (const name of ['item_fuse', 'item_battery', 'item_flare', 'item_note', 'item_medkit']) { const o = gl.scene.getObjectByName(name); if (o) { o.parent.remove(o); o.position.set(0, 0, 0); assets[name] = o; } }
  const tpl = gl.scene.getObjectByName('hewer');
  const model = buildHewer(tpl);
  model.root.traverse(m => { if (m.isMesh && m.material && !m.material.userData.fill && m !== model.eyes) { addFill(m.material); } });
  model.root.userData.fills = []; model.root.traverse(m => { if (m.isMesh && m.material.userData.fill && m !== model.skin) model.root.userData.fills.push(m.material.userData.fill); });
  scene.add(model.holder);
  hew = new Hewer(model, { rnd, diff, sfx, events: onCreature, x: L.creatureStart[0], z: L.creatureStart[1], yaw: 0 });
  setupInteractables();
  $('loading').hidden = true;
  if (DIRECTED) {
    document.body.classList.add('capture');
    newGame(Q.get('level') || 'normal'); fade = MODE === 'trailer' ? 1 : 0;   // stills start clear, the trailer fades in
    game.phase = 'fuses'; power.v = +(Q.get('power') ?? 0); LV.setPower(power.v, 1);
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); stage({ cam: c }); }
    if (Q.get('crt')) { const c = Q.get('crt').split(','); stage({ crt: [+c[0], +c[1], +c[2], c[3] || 'roam'] }); }
    if (Q.has('lamp')) stage({ lamp: +Q.get('lamp') });
  } else showMainMenu();
  if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, phase: game.phase, crt: hew && hew.state }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, phase: game.phase, crt: hew && hew.state, x: hew && hew.x, z: hew && hew.z }; };
    window.__setCam = (p, l) => setCam(...p, ...l);
    window.__stage = (o) => { stage(o); return true; };
    window.__dbg = () => ({ phase: game.phase, P: { x: P.x, z: P.z, b: P.battery, w: P.wounds }, H: hew && { s: hew.state, x: hew.x, z: hew.z, awake: hew.awake } });
    window.__game = { game, P, hew, LV, L, newGame, items, inters, takeItem, closeBreaker, ringSignal, setPhase, placePlayer, startFailure, lightFlare, throwFlare, die, respawn, startEscape, power, world, menuAction, gasExposure, startScare, findTarget, diff: () => diff, objective };
    if (Q.get('pre')) window.__sim(1 / 30, Math.round(+Q.get('pre') * 30));
    window.__THREE = THREE; window.__renderer = renderer; window.__camera = camera;
    window.__ready = true; window.__scene = scene;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
