// COLDSTAR — survival horror for VR. Halvard Ridge Observatory, a mountaintop in a blizzard: the road is buried, the
// staff are gone, and the cable car is parked in the valley. Find fuses for the car's call panel, start the generator,
// call the car and survive until it comes up. Something walks the ridge that used to be an observer. It hunts light:
// your lantern, lit rooms, a burning flare. In the dark it is nearly blind — but the dark is where the cold kills you.
// Original game: story, place, creature and all art are original.
import * as THREE from './three.module.js';
import { createVRBoot } from './vrboot.js';
import { createUnlock } from './unlock.js';
import { GLTFLoader } from './GLTFLoader.js';
import { mergeGeometries } from './BufferGeometryUtils.js';
import * as LV from './level.js';
import { Hewer, buildHewer, yawTo } from './creature.js';
import { initAudio, setListener, setOcclusion, sfx, startAmbience, mix, heartbeat, breathing } from './audio.js';

const GAME_ID = 'coldstar';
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
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const $ = (id) => document.getElementById(id);
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const L = LV.L;

// ---------- data ----------
const DIFF = {
  easy: { key: 'easy', name: 'Easy', need: L.need.easy, spare: 3, wounds: 3, drain: 0.1, hearing: 0.75, sight: 0.8, speed: 0.85, chase: 3.4, calm: 90, aggro: 0.3, respawn: true, bat: 6, dec: 5, med: 2, decoys: 1, wait: 45, wake: 170, coldOut: 170, coldIn: 900, bite: 30 },
  normal: { key: 'normal', name: 'Normal', need: L.need.normal, spare: 2, wounds: 2, drain: 0.16, hearing: 1.0, sight: 1, speed: 1.0, chase: 3.9, calm: 60, aggro: 0.55, respawn: true, bat: 5, dec: 4, med: 2, decoys: 0, wait: 60, wake: 120, coldOut: 120, coldIn: 600, bite: 25 },
  hard: { key: 'hard', name: 'Hard', need: L.need.hard, spare: 1, wounds: 1, drain: 0.22, hearing: 1.2, sight: 1.2, speed: 1.1, chase: 4.4, calm: 40, aggro: 0.8, respawn: false, bat: 4, dec: 3, med: 0, decoys: 0, wait: 75, wake: 90, coldOut: 90, coldIn: 420, bite: 15 },
};
const WALK = 1.75, RUN = 3.7, CROUCH = 0.95;
const NOISE = { crouch: 1.6, walk: 5.5, run: 16 };
const LAMP_TUNE = { i: 100, near: 11, fillOn: 2.0, fillOff: 0.32 };
const NOTES = {
  snowcat: ['Work order', 'WORK ORDER 88-114 — HALVARD RIDGE\n\nSnowcat up with diesel, plates and the January post. Road closed behind us at the hairpin: avalanche.\n\nThe ridge has been dark for three days. No answer on the radio.\n\nIf you are reading this I went up on foot. The cable car is the only other way down. Its panel blows fuses in the cold.'],
  lodge: ['Cook', 'Kitchen board — 14 Jan\n\nGenerator OFF at night until the fuel truck comes. Fire in the common room stays lit. Sit by it.\n\nThe brass key for the observatory is on the mantel where it always is.\n\nSomeone keeps opening the porch door at 3 a.m. and the snow comes in. If it is you, Arne, stop it.'],
  bunks: ['Diary', '16 Jan.\n\nLind came back from the dome at 4 a.m. without his coat. He stood in the corridor with the lights on and wouldn\'t come out of the cold.\n\nHe said the light hurt. He asked us to put out the lamps so he could see us properly.\n\nThis morning his bunk was full of snow.'],
  station: ['Car operator', 'CABLE CAR — TOP STATION\n\nCar is parked at the valley station for the winter. To call it: mains ON (generator hut), fuses in the call panel, then CALL on the control cabin console.\n\nThe climb takes about a minute. The haul motor is loud and the platform lights come on with it.\n\nDo not stand in the bay until the car door opens.'],
  control: ['Night log', 'NIGHT LOG — DOME CONTROL\n\n02:10  Seeing poor. Wind 22 m/s. Dome shut.\n02:40  Plate 1183 exposed anyway (Lind\'s request). 20 min on the ridge field.\n03:15  Lind went out to clear the slit by hand. Lantern only.\n03:58  Lantern seen on the ridge. It went out. Something kept walking where it had been.'],
  dark: ['Plate 1183', 'Plate 1183 — developed 17 Jan\n\nRidge field, twenty-minute exposure. Star trails as expected.\n\nOn the ridge, a standing figure. It has no trail. It did not move for twenty minutes.\n\nIt is facing the dome.\n\nThere is nobody on the ridge in winter.'],
  study: ['Director', 'MEMO — 17 Jan\n\nAll staff to the lodge. Lights OFF in the observatory: it comes to light like a moth, but it is no moth.\n\nIt cannot see well in the dark. Neither can we. Stay warm, stay dark, stay together.\n\nThe generator key is in my desk. Whoever starts the generator: it will see every lit window on the ridge.'],
  cold: ['Cold store', 'COLD STORE — inventory\n\nIce cores 1–40 (shelves). Plate boxes (crates). Spare fuses: moved to the workshop and the dome.\n\nAdded 17 Jan: one trolley, covered. Do not uncover.\n\nIt was Lind. It was Lind\'s face. Whatever walks outside is wearing what is left of him.'],
};
const LAMPS_ON = L.lampsOn.map(([x, y, z, k]) => ({ x, y, z, k }));
const LAMPS_OFF = L.lampsOff.map(([x, y, z, k]) => ({ x, y, z, k, flood: k === 'fire', c: k === 'emerg_red' || k === 'mast' ? [1, 0.12, 0.06] : k === 'exit' ? [0.25, 1, 0.4] : k === 'fire' ? [1, 0.45, 0.15] : [1, 0.6, 0.3] }));
const ICE = L.ice;                                    // [x0, z0, x1, z1] wind-polished ice crust on the summit
const HEAT = L.heat;                                  // [x, z, radius, kind] the lodge fire, the cabin stove
const HIDE = new Set(['locker_s', 'locker_b', 'cab_dark', 'locker_w']);
for (const r of LV.REG) if (HIDE.has(r.name)) r.manhole = true;
const GATE = [-37.75, 1.4, 0];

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
const FOG = new THREE.Color(0x1a212b);
scene.background = FOG.clone();
scene.fog = new THREE.FogExp2(FOG.getHex(), 0.05);
const camera = new THREE.PerspectiveCamera(74, 1, 0.04, 220);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
const ambient = new THREE.AmbientLight(0x9fb4d0, 0.08); scene.add(ambient);

// storm sky: low cloud lit faintly from below, no stars (drawn behind everything, follows the head)
const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uTime: { value: 0 } },
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uTime; varying vec3 vD;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    void main(){
      vec3 d = normalize(vD); float y = clamp(d.y, -0.2, 1.0);
      vec2 q = d.xz / max(0.15, d.y + 0.3) * 2.0 + vec2(uTime * 0.05, uTime * 0.02);
      float c = n(q) * 0.6 + n(q * 2.3) * 0.3 + n(q * 5.1) * 0.1;
      vec3 col = mix(vec3(0.1, 0.12, 0.15), vec3(0.04, 0.05, 0.065), smoothstep(-0.05, 0.6, y));
      col *= 0.75 + 0.5 * c;
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
}));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spriteTex(stops, n = 64) {
  return canvasTex(n, n, (g) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); for (const [o, c] of stops) r.addColorStop(o, c); g.fillStyle = r; g.fillRect(0, 0, n, n); });
}
const TEX_RED = spriteTex([[0, 'rgba(255,230,220,1)'], [0.2, 'rgba(255,60,40,.95)'], [0.55, 'rgba(255,30,10,.25)'], [1, 'rgba(255,0,0,0)']]);
const TEX_BLUE = spriteTex([[0, 'rgba(230,240,255,1)'], [0.2, 'rgba(70,140,255,.95)'], [0.55, 'rgba(40,90,255,.25)'], [1, 'rgba(0,0,255,0)']]);
const TEX_LIME = spriteTex([[0, 'rgba(250,255,230,1)'], [0.2, 'rgba(200,255,60,.95)'], [0.55, 'rgba(160,255,40,.25)'], [1, 'rgba(100,255,0,0)']]);
const TEX_WHITE = spriteTex([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(240,248,255,.6)'], [1, 'rgba(220,230,255,0)']]);
// torch: a spot with a reflector cookie (hot centre, ring, soft spill) that casts the only real-time shadows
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

// dust hanging in the beam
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
// blowing snow around the head (outdoors; thick in the gusts)
const SNOW_N = 2600;
const snowGeo = new THREE.BufferGeometry();
{ const p = new Float32Array(SNOW_N * 3), s = new Float32Array(SNOW_N); for (let i = 0; i < SNOW_N; i++) { p[i * 3] = Math.random() * 16; p[i * 3 + 1] = Math.random() * 10; p[i * 3 + 2] = Math.random() * 16; s[i] = Math.random(); }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(p, 3)); snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(s, 1)); }
const snowMat = new THREE.ShaderMaterial({
  uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uWind: { value: new THREE.Vector2(3, 1) }, uAmt: { value: 1 }, uScale: { value: 40 }, uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, -1) }, uLamp: { value: 0 } },
  vertexShader: `uniform vec3 uCam, uLampPos, uLampDir; uniform float uTime, uAmt, uScale, uLamp; uniform vec2 uWind; attribute float aSeed; varying float vA;
    void main(){
      float t = uTime * (0.8 + aSeed * 0.4);
      vec3 p = position + vec3(uWind.x * t + sin(t * 1.7 + aSeed * 30.0) * 0.4, -t * (1.1 + aSeed), uWind.y * t + cos(t * 1.3 + aSeed * 20.0) * 0.4);
      p = uCam + mod(p - uCam + vec3(8.0, 5.0, 8.0), vec3(16.0, 10.0, 16.0)) - vec3(8.0, 5.0, 8.0);
      vec3 d = p - uLampPos; float dist = length(d);
      float beam = smoothstep(0.8, 0.9, dot(d / max(dist, 1e-3), uLampDir)) * uLamp * (1.0 - smoothstep(2.0, 9.0, dist));
      vA = step(aSeed, uAmt) * (0.22 + beam * 1.4) * smoothstep(0.3, 1.2, length(p - uCam));
      vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = uScale * (0.5 + aSeed * 0.8) / max(-mv.z, 0.2);
    }`,
  fragmentShader: `varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; if (r > 1.0) discard; gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vA * (1.0 - r), 1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
});
const snow = new THREE.Points(snowGeo, snowMat); snow.frustumCulled = false; snow.renderOrder = 5; scene.add(snow);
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
  let r = 0.03, g = 0.035, b = 0.05;   // storm light
  const pw = power.v;
  if (pw > 0.01) for (const l of LAMPS_ON) {
    const fl = l.k === 'flood', d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 > (fl ? 900 : 170)) continue;
    if (los && !LV.lineClear(x, z, l.x, l.z)) continue;
    const w = pw * (fl ? 2.4 / (1 + d2 / 40) : LAMP_TUNE.fillOn / (1 + d2 / 5)); r += w; g += w * 0.92; b += w * 0.85;
  }
  for (const l of LAMPS_OFF) {
    const d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 > (l.flood ? 700 : 110)) continue;
    if (los && !LV.lineClear(x, z, l.x, l.z)) continue;
    const w = l.flood ? 1.5 / (1 + d2 / 45) : LAMP_TUNE.fillOff / (1 + d2 / 4); r += w * l.c[0]; g += w * l.c[1]; b += w * l.c[2];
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
function makeHand(side) {
  const parts = [];
  const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); parts.push(g); };
  box(0.085, 0.03, 0.095, 0, 0, 0.01);
  for (let i = 0; i < 4; i++) { const x = -0.03 + i * 0.02; box(0.018, 0.022, 0.04, x, -0.004, -0.055, -0.5); box(0.017, 0.02, 0.03, x, -0.022, -0.075, -1.4); }
  box(0.022, 0.022, 0.05, side * 0.048, -0.004, -0.015, -0.3);
  box(0.07, 0.035, 0.07, 0, 0.002, 0.08);
  const g = mergeGeometries(parts); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: 0x23261f, roughness: 0.85, metalness: 0 }); addFill(m);
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = false; return mesh;
}
const hands = { left: makeHand(-1), right: makeHand(1) };

// ---------- state ----------
let diff = DIFF.normal;
const power = { v: 1, target: 1, seq: null, flick: 1 };
const game = { state: 'boot', phase: 'menu', t: 0, runT: 0, need: 4, notes: new Set(), sighted: false, waitT: 0, scare: null, deathT: 0, gate: 0, gen: false,
  checkpoint: null, wakeT: 100, introT: 0, objT: 0, paused: false, deaths: 0, flicT: 30, endT: 0, alarms: 0 };
const P = { x: 0, z: 0, yaw: 0, pitch: 0, alive: true, wounds: 2, battery: 1, lampOn: false, lampPower: 1, tapes: 0, cells: 0, medkits: 0, decoys: 0, dazzle: 0, cards: new Set(), stamina: 1,
  crouch: false, hidden: false, lit: false, speed: 0, stepD: 0, cx: 0, cy: 1.6, cz: 0, dir: new THREE.Vector3(0, 0, -1), held: null, stagger: 0, exhausted: false,
  busy: null, standH: 1.62, swapT: 0, panting: false, masked: false, outdoor: true, top: 1.75, cold: 1, warmT: 0, biteT: 0, vis: 0, gust: false, onIce: false };
const world = { flares: [], decoys: [] };
const items = [], inters = [];
const camWorld = (() => { const v = new THREE.Vector3(); return () => camera.getWorldPosition(v); })();
const camQuat = (() => { const q = new THREE.Quaternion(); return () => camera.getWorldQuaternion(q); })();

// ---------- items + interactables ----------
const TEX_GLINT = canvasTex(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(250,255,230,1)'); r.addColorStop(0.15, 'rgba(220,255,160,.7)'); r.addColorStop(1, 'rgba(200,255,120,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.strokeStyle = 'rgba(240,255,210,.8)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 62); g.moveTo(2, 32); g.lineTo(62, 32); g.stroke();
});
const LABEL = { tape: 'Take the fuse', battery: 'Take the lantern battery', card_brass: 'Take the brass key', card_iron: 'Take the iron key', decoy: 'Take the road flare', dazzler: 'Take the hand warmer', medkit: 'Take the first-aid kit', note: 'Read' };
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
  for (const k of shuffle(Object.keys(L.tapes)).slice(0, game.need + diff.spare)) placeItem('tape', ...L.tapes[k], { key: k });
  for (const k of shuffle(Object.keys(L.batteries)).slice(0, diff.bat)) placeItem('battery', ...L.batteries[k]);
  for (const k of shuffle(Object.keys(L.decoys)).slice(0, diff.dec)) placeItem('decoy', ...L.decoys[k]);
  for (const k of shuffle(Object.keys(L.medkits)).slice(0, diff.med)) placeItem('medkit', ...L.medkits[k]);
  for (const k in L.dazzlers) placeItem('dazzler', ...L.dazzlers[k]);
  for (const k in L.keycards) placeItem('card_' + k, ...L.keycards[k]);
  for (const k in L.notes) { const [x, y, z] = L.notes[k]; placeItem('note', x, y, z, { key: k }); }
  updateItemFill();
}
function updateItemFill() {
  for (const it of items) it.obj.traverse(m => { if (m.isMesh && m.material.userData.fill) { const c = lightAt(it.x, it.z); m.material.userData.fill.value.setRGB(c[0], c[1], c[2]); } });
}
const vrp = () => renderer.xr.isPresenting;
function takeItem(it) {
  if (it.taken) return;
  if (it.kind === 'note') { it.taken = true; scene.remove(it.obj); scene.remove(it.glint); game.notes.add(it.key); sfx.paper(); openNote(it.key); return; }
  it.taken = true; scene.remove(it.obj); scene.remove(it.glint); sfx.pickup(); haptic('right', 0.3, 30);
  if (it.kind === 'tape') {
    P.tapes++; sfx.sting('found');
    const left = game.need - P.tapes;
    showMsg('FUSE', left > 0 ? `${left} more for the cable car panel` : 'Enough fuses for the car panel — now it needs power', 4);
  } else if (it.kind === 'battery') { P.cells++; showMsg('LANTERN BATTERY', P.battery < 0.5 ? (vrp() ? 'B to change the battery' : 'R to change the battery') : 'Spare battery for the lantern', 3); }
  else if (it.kind === 'decoy') { P.decoys++; showMsg('ROAD FLARE', vrp() ? 'Grip to strike it — trigger to throw. It comes to the light.' : 'Q to strike and throw it. It comes to the light — not to you.', 4.5); }
  else if (it.kind === 'dazzler') { P.dazzle++; showMsg('HAND WARMER', vrp() ? 'Y: crack it open — warmth for a minute' : 'G: crack it open — warmth for a minute', 4); }
  else if (it.kind === 'medkit') { P.medkits++; showMsg('FIRST-AID KIT', vrp() ? 'X to patch yourself up' : 'H to patch yourself up', 3); }
  else if (it.kind === 'card_brass') { P.cards.add('brass'); showMsg('BRASS KEY', 'The tag says OBSERVATORY', 3.5); }
  else if (it.kind === 'card_iron') { P.cards.add('iron'); showMsg('IRON KEY', 'The tag says GENERATOR HUT', 3.5); }
  updateObjective();
}
const CARD_NAME = { brass: 'brass', iron: 'iron' };
// fixed interactables: doors (some on card readers), the camera console, the lab grid breaker, the transmitter, site plans
function setupInteractables() {
  for (const id in LV.level.doors) {
    const D = LV.level.doors[id], need = L.locks[id];
    D.locked = !!need;
    const pos = new THREE.Vector3(D.d.cx, 1.2, D.d.cz);
    inters.push({ kind: 'door', pos, reach: 2.4, alive: () => true,
      label: () => D.locked ? (P.cards.has(need) ? `Unlock with the ${CARD_NAME[need]} key` : `Locked — needs the ${CARD_NAME[need]} key`) : D.target > 0.5 ? 'Close the door' : 'Open the door',
      act: () => {
        if (D.locked) {
          if (!P.cards.has(need)) { sfx.door('rattle', D.d.cx, 1.1, D.d.cz); showMsg('LOCKED', `It takes the ${CARD_NAME[need]} key`, 2.5); return; }
          D.locked = false; sfx.keys();
        }
        D.target = D.target > 0.5 ? 0 : 1; sfx.door('creak', D.d.cx, 1.2, D.d.cz); noise(D.d.cx, D.d.cz, 9, 'door');
      } });
  }
  const jb = L.junction;
  inters.push({ kind: 'junction', pos: new THREE.Vector3(...jb), reach: 2.0, alive: () => game.phase !== 'menu',
    label: () => game.gen ? 'Stop the generator' : 'Start the generator', act: () => toggleGrid() });
  const tx = L.transmitter;
  inters.push({ kind: 'transmitter', pos: new THREE.Vector3(...tx), reach: 2.2, alive: () => game.phase === 'tapes' || game.phase === 'broadcast',
    label: () => game.phase === 'broadcast' ? (power.v > 0.5 ? 'The car is coming up…' : 'No power — the car has stopped') : !game.gen ? 'Car console — dead (no power)' : P.tapes >= game.need ? 'Fit the fuses and CALL the car' : `Call panel: ${P.tapes} / ${game.need} fuses`,
    act: () => {
      if (game.phase !== 'tapes') return;
      if (!game.gen) { sfx.ui(); showMsg('NO POWER', 'Start the generator in the hut behind the lodge', 3); return; }
      if (P.tapes >= game.need) startBroadcast(); else { sfx.ui(); showMsg('BLOWN FUSES', `The call panel needs ${game.need} fuses — you have ${P.tapes}`, 3); }
    } });
  for (const [p] of L.mapBoards) inters.push({ kind: 'plan', pos: new THREE.Vector3(...p), reach: 2.2, alive: () => true, label: () => 'Read the site plan', act: () => openPlan() });
}
const _ao = new THREE.Vector3(), _ad = new THREE.Vector3(), _tv = new THREE.Vector3();
function aimRay() {
  if (vrp() && ctrl.right) { ctrl.right.getWorldPosition(_ao); _ad.set(0, 0, -1).applyQuaternion(ctrl.right.getWorldQuaternion(new THREE.Quaternion())); }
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
    if (vrp() && it.pos.distanceTo(o) < 0.28) s = 0;
    else { if (t < 0 || t > it.reach) continue; const perp = _tv.addScaledVector(d, -t).length(); if (perp > 0.14 + 0.1 * t + (it.kind === 'door' ? 0.5 : 0)) continue; s = perp + t * 0.05; }
    if (!LV.lineClear(head.x, head.z, it.pos.x, it.pos.z, true) && dh > 1.2) continue;
    if (s < bs) { bs = s; best = it; }
  }
  return best;
}

// ---------- objectives ----------
function objective() {
  switch (game.phase) {
    case 'intro': return 'Climb the track to the summit';
    case 'tapes':
      if (P.tapes < game.need) return `Find fuses for the cable car panel — ${P.tapes} / ${game.need}${!P.cards.has('brass') && !game.obsOpen ? ' (start in the lodge)' : ''}`;
      if (!game.gen) return `Start the generator — the hut behind the lodge${P.cards.has('iron') ? '' : ' (its key is in the observatory)'}`;
      return 'Call the cable car from the control cabin at the top station';
    case 'broadcast': return power.v > 0.5 ? `The car is climbing — ${Math.ceil(game.waitT)} s. Stay alive` : 'The generator stopped — the car has stalled. Restart it!';
    case 'escape': return 'The car is in — get into the gondola!';
    case 'out': return 'Down the mountain…';
  }
  return '';
}
function updateObjective() { const t = objective(); if (t !== game.objText) { game.objText = t; game.objT = 6; } }
function setPhase(p) { game.phase = p; updateObjective(); }

// ---------- station mains (the lab grid) ----------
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
  let flick = 1;
  if (power.v > 0.5 && !power.seq && !DIRECTED) {
    game.flicT -= dt * (hew && hew.awake && Math.hypot(hew.x - P.x, hew.z - P.z) < 12 ? 6 : 1);
    if (game.flicT <= 0) { game.flicT = rr(18, 50); game.dip = 0.35; sfx.flicker(); }
    if (game.dip > 0) { game.dip -= dt; flick = Math.sin(game.dip * 60) > 0.2 ? 0.25 : 1; }
  }
  power.flick = flick;
  LV.setPower(power.v, flick);
}
function toggleGrid() {
  game.gen = !game.gen; sfx.relay(); haptic('right', 0.8, 120);
  powerSeq(game.gen);
  noise(L.junction[0], L.junction[2], game.gen ? 60 : 14, 'generator');
  if (game.gen) {
    showMsg('GENERATOR RUNNING', 'Lights, heaters and the floods are on all over the ridge. So is every window it can see', 5.5);
    if (hew && !hew.awake) hew.wake('generator');
  } else showMsg('GENERATOR STOPPED', 'Dark again. And cold', 3.5);
  updateObjective();
}

// ---------- the storm and the cold ----------
const storm = { gust: 0, gustT: 12, nextGust: 18, wind: new THREE.Vector2(3.2, 1.2), crackT: 0 };
// how visible the player is right now without the lantern (0.2 dark .. 1 in a lit room / a flood)
function visibility() {
  const c = lightAt(P.x, P.z, false); let v = clamp((c[0] + c[1]) * 0.5, 0.15, 1);
  if (!P.outdoor && power.v > 0.5) v = Math.max(v, 0.85);
  return v * (P.crouch ? 0.8 : 1);
}
function stormUpdate(dt) {
  storm.gustT -= dt;
  if (storm.gustT <= 0 && storm.gust <= 0.01) { storm.gustT = rr(15, 30); storm.gustLen = rr(3.5, 5); storm.gustAt = game.t; const a = rr(0, 6.28); storm.wind.set(Math.cos(a) * 4, Math.sin(a) * 4); sfx.gust?.(); }
  const on = storm.gustAt !== undefined && game.t - storm.gustAt < storm.gustLen;
  storm.gust = lerp(storm.gust, on ? 1 : 0, Math.min(1, dt * (on ? 2.5 : 1.2)));
  P.gust = storm.gust > 0.5 && P.outdoor;
}
function heatAt(x, z) {
  for (const [hx, hz, r] of HEAT) if (Math.hypot(hx - x, hz - z) < r && LV.lineClear(x, z, hx, hz)) return 1;
  return 0;
}
function coldUpdate(dt) {
  if (game.state !== 'play' || !P.alive || DIRECTED || game.phase === 'out') return;
  P.warmT = Math.max(0, P.warmT - dt);
  const heat = heatAt(P.x, P.z);
  let rate;
  if (heat) rate = 0.07;
  else if (!P.outdoor && power.v > 0.5) rate = 0.025;
  else if (P.outdoor) rate = -(1 + storm.gust * 0.8) / diff.coldOut;
  else rate = -1 / diff.coldIn;
  if (P.warmT > 0) rate = Math.max(rate * 0.25, rate) + 0.012;
  const was = P.cold; P.cold = clamp(P.cold + rate * dt, 0, 1);
  if (was > 0.35 && P.cold <= 0.35) showMsg('FREEZING', heat ? '' : 'Get indoors — find a fire, a heater, or a hand warmer', 4);
  if (was < 0.6 && P.cold >= 0.6 && heat) showMsg('WARMER', 'Feeling comes back into your hands', 2.5);
  if (P.cold <= 0) {
    P.biteT += dt;
    if (P.biteT > diff.bite) {
      P.biteT = 0; P.wounds = Math.max(0, P.wounds - 1); hurtFlash = 0.8; sfx.hurt(); haptic('both', 0.6, 200);
      if (P.wounds <= 0) die('cold'); else showMsg('FROSTBITE', woundText(), 3.5);
    }
  } else P.biteT = 0;
}
function onIce(x, z) { return ICE.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1); }
// a hand warmer: warmth for a minute
function useDazzler() {
  if (P.dazzle <= 0) { sfx.ui(); showMsg('NO HAND WARMERS', 'Look in the lodge, the station and the observatory', 2.5); return; }
  P.dazzle--; P.warmT = 60; P.cold = Math.min(1, P.cold + 0.35); sfx.medkit(); haptic('right', 0.3, 60);
  showMsg('HAND WARMER', 'Warm for a minute', 2.5);
}

// ---------- noise the Listener can hear ----------
function noise(x, z, radius, kind) {
  if (!hew || game.state !== 'play') return;
  const k = P.outdoor ? (kind === 'step' ? 0.4 * (1 - storm.gust * 0.75) : 1) : power.v > 0.5 ? 0.75 : 1;   // the wind covers footsteps; the generator hum covers rooms
  hew.hear(x, z, radius * k, kind);
}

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
  if (!vrp()) { camera.position.set(0, P.crouch ? 1.05 : 1.62, 0); camera.rotation.set(0, 0, 0); }
  else { rig.updateMatrixWorld(true); const c = camWorld(); rig.position.x += x - c.x; rig.position.z += z - c.z; }
}
let snapCD = 0, shake = 0, hurtFlash = 0, fade = 0, fadeTarget = 0;
function playerUpdate(dt) {
  const vr = vrp();
  const inp = vr ? readVR() : null;
  if (reader.open) { if ((vr && (edge('trig', inp.trig) || edge('b', inp.b))) || (!vr && (edge('e', keys.KeyE) || edge('esc', keys.Escape)))) closeReader(); return; }
  if (!P.alive || game.scare) return;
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
  if (!vr) { if (edge('c', keys.KeyC || keys.ControlLeft)) P.crouch = !P.crouch; camera.position.y += ((P.crouch ? 1.05 : 1.62) - camera.position.y) * Math.min(1, dt * 8); }
  else {
    const hy = camera.position.y; if (game.runT < 4 && hy > 1.0) P.standH = Math.max(P.standH * 0.98, hy);
    if (edge('rs', inp.rs)) P.crouchLock = !P.crouchLock;
    P.crouch = P.crouchLock || hy < P.standH * 0.74;
  }
  let mx = 0, mz = 0, wantRun = false;
  if (!vr) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); wantRun = !!keys.ShiftLeft || !!keys.ShiftRight; }
  else { mx = Math.abs(inp.lx) > 0.15 ? inp.lx : 0; mz = Math.abs(inp.ly) > 0.15 ? inp.ly : 0; if (edge('ls', inp.ls)) P.runLock = !P.runLock; wantRun = P.runLock && Math.hypot(mx, mz) > 0.5; if (Math.hypot(mx, mz) < 0.2) P.runLock = false; }
  const len = Math.hypot(mx, mz);
  const running = wantRun && len > 0.3 && !P.crouch && !P.exhausted && P.busy == null;
  P.stamina = clamp(P.stamina + (running ? -dt / 6.5 : dt / 9), 0, 1);
  if (P.stamina <= 0.02) P.exhausted = true; else if (P.stamina > 0.35) P.exhausted = false;
  P.panting = P.stamina < 0.35;
  const speed = (running ? RUN : P.crouch ? CROUCH : WALK) * (P.stagger > 0 ? 0.35 : 1) * (P.busy ? 0.5 : 1);
  P.stagger = Math.max(0, P.stagger - dt);
  let ox, oz; if (vr) { const c = camWorld(); ox = c.x; oz = c.z; } else { ox = rig.position.x; oz = rig.position.z; }
  let nx = ox, nz = oz;
  if (len > 0 && game.phase !== 'out') {
    const k = Math.min(len, 1) / len, s = Math.sin(P.yaw), c = Math.cos(P.yaw);
    nx += (mx * c + mz * s) * k * speed * dt; nz += (-mx * s + mz * c) * k * speed * dt;
  }
  const col = LV.collide(nx, nz, 0.28);
  rig.position.x += col.x - ox; rig.position.z += col.z - oz;
  const moved = Math.hypot(col.x - P.x, col.z - P.z);
  P.speed = lerp(P.speed, moved / Math.max(dt, 1e-4), Math.min(1, dt * 8));
  P.x = col.x; P.z = col.z;
  const reg = LV.regionAt(P.x, P.z);
  P.outdoor = !reg || !!reg.outdoor;
  P.masked = !P.outdoor && power.v > 0.5;
  P.stepD += moved;
  const stride = running ? 1.15 : P.crouch ? 0.6 : 0.78;
  if (P.stepD > stride) {
    P.stepD = 0;
    P.onIce = P.outdoor && onIce(P.x, P.z);
    const surf = P.outdoor ? 'gravel' : 'plank';
    const k = running ? 1 : P.crouch ? 0.15 : 0.45;
    sfx.step(P.x, 0.05, P.z, k, surf);
    noise(P.x, P.z, running ? NOISE.run : P.crouch ? NOISE.crouch : NOISE.walk, 'step');
    if (P.onIce && !P.crouch) {   // the crust breaks with a crack you can hear across the summit
      sfx.crack?.(P.x, 0.05, P.z, running ? 1 : 0.6); hew && game.state === 'play' && hew.hear(P.x, P.z, running ? 35 : 22, 'ice');
      if (!game.iceWarned) { game.iceWarned = true; showMsg('ICE CRUST', 'It cracks like a gunshot. Crouch to cross it quietly', 4); }
    }
  }
  // torch: F / A toggles, R / B changes the battery
  if ((!vr && edge('f', keys.KeyF)) || (vr && edge('a', inp.a))) { if (P.swapT <= 0) { P.lampOn = !P.lampOn; sfx.lamp(P.lampOn); haptic('right', 0.15, 15); } }
  if (((!vr && edge('r', keys.KeyR)) || (vr && edge('b', inp.b))) && P.swapT <= 0) {
    if (P.cells > 0 && P.battery < 0.95) { P.swapT = 1.6; P.cells--; P.lampOn = false; sfx.battery(); }
    else { sfx.ui(); showMsg(P.cells ? 'BATTERY IS FULL' : 'NO SPARE BATTERY', P.cells ? 'Save it for later' : 'Find a lantern battery', 2.2); }
  }
  if (P.swapT > 0) { P.swapT -= dt; if (P.swapT <= 0) { P.battery = 1; P.lampOn = true; sfx.lamp(true); showMsg('NEW BATTERY', 'The torch is at full strength', 2); } }
  // first aid: H / X
  if (((!vr && edge('h', keys.KeyH)) || (vr && edge('x', inp.x))) && P.busy == null) {
    if (P.medkits > 0 && P.wounds < diff.wounds) { P.busy = 2.4; sfx.medkit(); }
    else { sfx.ui(); showMsg(P.medkits ? 'NOT HURT' : 'NO FIRST-AID KIT', P.medkits ? 'Keep it' : 'Look in the medical bay', 2.2); }
  }
  if (P.busy != null) { P.busy -= dt; if (P.busy <= 0) { P.busy = null; P.medkits--; P.wounds = Math.min(diff.wounds, P.wounds + 1); showMsg('PATCHED UP', woundText(), 2.5); } }
  // dazzler: G / Y
  if ((!vr && edge('g', keys.KeyG)) || (vr && edge('y', inp.y))) useDazzler();
  // decoy: desktop Q throws at once; VR grip arms it in the hand, trigger throws
  if (!vr && edge('q', keys.KeyQ)) { if (P.decoys > 0) { armDecoy(); throwDecoy(); } else noDecoy(); }
  if (vr && edge('grip', inp.grip) && !P.held) { if (P.decoys > 0) armDecoy(); else noDecoy(); }
  // interact (E / trigger)
  const target = game.phase !== 'out' ? findTarget() : null;
  game.target = target;
  const use = vr ? edge('trig', inp.trig) : edge('e', keys.KeyE);
  if (use && target) { target.act(); haptic('right', 0.25, 25); }
  else if (use && P.held) throwDecoy();
  // hiding: in a locker or cabinet, torch off, still
  P.hidden = !!(reg && reg.manhole) && !P.lampOn && P.speed < 0.7;
  if (P.hidden && !P.wasHidden) showMsg('HIDDEN', 'Stay still and keep your torch off', 2.5);
  P.wasHidden = P.hidden;
  if (game.phase === 'intro' && P.z < 33.5) enterZone();
  if (game.phase === 'escape') { const [x0, z0, x1, z1] = L.escape; if (P.x > x0 && P.x < x1 && P.z > z0 && P.z < z1) startOut(); }
}
function woundText() { return P.wounds >= diff.wounds ? 'You are unhurt' : P.wounds === 1 ? 'One more and it has you' : `${P.wounds} more hits and it has you`; }
function noDecoy() { sfx.ui(); showMsg('NO FLARES', 'Road flares: the snowcat, the station, the workshop', 2.2); }

// ---------- torch ----------
function lampUpdate(dt) {
  const on = P.lampOn && P.alive && P.swapT <= 0;
  if (on) P.battery = Math.max(0, P.battery - dt * diff.drain / 100);
  let pw = P.battery > 0.2 ? 1 : 0.25 + 0.75 * (P.battery / 0.2);
  if (P.battery <= 0) pw = 0.08;
  let fl = 1;
  if (P.battery < 0.12 && Math.random() < dt * 5) fl = 0.3;
  if (hew && hew.awake && hew.state !== 'dormant') { const d = Math.hypot(hew.x - P.x, hew.z - P.z); if (d < 8 && Math.random() < dt * (8 - d) * 1.2) fl = Math.random() * 0.5; }   // it hums at a pitch the bulb doesn't like
  P.lampFlick = lerp(P.lampFlick || 1, fl, Math.min(1, dt * 30));
  P.lampPower = on ? pw * P.lampFlick : 0;
  const c = camWorld(), q = camQuat();
  P.cx = c.x; P.cy = c.y + 0.07; P.cz = c.z;
  P.dir.set(0, -0.1, -1).normalize().applyQuaternion(q);
  let d = Math.min(LV.rayDist(c.x, c.z, P.dir.x, P.dir.z, 7), P.dir.y < -0.05 ? Math.max(0.2, c.y) / -P.dir.y : 99);
  P.lampNear = lerp(P.lampNear ?? 1, clamp(LAMP_TUNE.near * Math.pow(Math.max(d, 0.3), 1.3) / LAMP_TUNE.i, 0.06, 1), Math.min(1, dt * 6));
  lamp.intensity = LAMP_TUNE.i * P.lampPower * P.lampNear;
  renderer.shadowMap.autoUpdate = P.lampPower > 0.001;
  dustMat.uniforms.uCam.value.copy(c); dustMat.uniforms.uLampPos.value.set(P.cx, P.cy, P.cz); dustMat.uniforms.uLampDir.value.copy(P.dir);
  dustMat.uniforms.uPower.value = P.lampPower; dustMat.uniforms.uTime.value = game.t;
  const near = LV.rayDist(c.x, c.z, P.dir.x, P.dir.z, 4) / 4;
  haze.material.opacity = 0.05 * P.lampPower * near * (1 - power.v * 0.6);
}

const ledSprite = (tex, s = 0.09) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); sp.scale.setScalar(s); return sp; };
// ---------- decoy beepers ----------
let decoyId = 0;
function armDecoy() {
  if (P.held || P.decoys <= 0) return;
  P.decoys--;
  const obj = prepItem(assets.item_decoy.clone(true));
  const led = ledSprite(TEX_RED, 0.5); scene.add(led);
  const light = new THREE.PointLight(0xff3a18, 0, 14, 1.6); scene.add(light);
  const f = { id: ++decoyId, obj, led, light, life: 16, held: true, x: P.x, y: 1.2, z: P.z, vx: 0, vy: 0, vz: 0, beepT: 0, live: false };
  sfx.flare(f.id, P.x, 1.2, P.z, true);
  P.held = f; world.decoys.push(f);
  if (vrp() && ctrl.right) { obj.position.set(0, -0.01, -0.06); ctrl.right.add(obj); }
  else { obj.rotation.set(0.3, 0.4, 0); obj.position.set(0.2, -0.22, -0.38); camera.add(obj); }
  haptic('right', 0.3, 40);
}
function throwDecoy() {
  const f = P.held; if (!f) return;
  const [, d] = aimRay();
  const tip = new THREE.Vector3(); f.obj.getWorldPosition(tip);
  f.obj.parent.remove(f.obj); scene.add(f.obj);
  f.x = tip.x; f.y = tip.y; f.z = tip.z;
  const sp = vrp() ? 8 : 9;
  f.vx = d.x * sp; f.vy = d.y * sp + 2.2; f.vz = d.z * sp; f.held = false; f.live = true; f.spin = rr(5, 9);
  P.held = null; sfx.pickup();
}
function decoysUpdate(dt) {
  for (let i = world.decoys.length - 1; i >= 0; i--) {
    const f = world.decoys[i];
    const burn = f.life > 0 ? 0.75 + 0.25 * Math.sin(game.t * 23 + f.id) * Math.sin(game.t * 7.3) : 0;
    f.light.intensity = burn * 9; f.led.material.opacity = burn; f.led.visible = burn > 0;
    if (f.held) { const p = new THREE.Vector3(); f.obj.getWorldPosition(p); f.x = p.x; f.y = p.y; f.z = p.z; f.led.position.copy(p); f.light.position.copy(p); sfx.flare(f.id, f.x, f.y, f.z, true); f.life -= dt; continue; }
    if (f.vx || f.vy || f.vz) {
      f.vy -= 9.8 * dt;
      let nx = f.x + f.vx * dt, nz = f.z + f.vz * dt, ny = f.y + f.vy * dt;
      const c = LV.collide(nx, nz, 0.05, false);
      if (Math.abs(c.x - nx) > 1e-4) f.vx *= -0.35; if (Math.abs(c.z - nz) > 1e-4) f.vz *= -0.35;
      nx = c.x; nz = c.z;
      if (ny < 0.04) { ny = 0.04; f.vy = Math.abs(f.vy) > 1.2 ? -f.vy * 0.3 : 0; f.vx *= 0.6; f.vz *= 0.6; if (Math.abs(f.vx) + Math.abs(f.vz) < 0.15 && !f.vy) { f.vx = f.vz = 0; f.obj.rotation.set(0, f.obj.rotation.y, 0); sfx.thud(); } }
      if (ny > 3.0) { ny = 3.0; f.vy = -Math.abs(f.vy) * 0.3; }
      f.x = nx; f.y = ny; f.z = nz;
      f.obj.position.set(f.x, f.y, f.z); f.obj.rotation.x += (f.spin || 0) * dt;
    }
    f.life -= dt; f.beepT -= dt;
    f.led.position.set(f.x, f.y + 0.1, f.z); f.light.position.set(f.x, f.y + 0.25, f.z);
    if (f.life > 0) sfx.flare(f.id, f.x, f.y, f.z, true); else if (!f.out) { f.out = true; sfx.flare(f.id, 0, 0, 0, false); }
    if (f.beepT <= 0 && f.life > 0) { f.beepT = 0.75; if (game.state === 'play' && hew) hew.lure(f.x, f.z, 30); }
    if (f.life <= -4) { scene.remove(f.obj); scene.remove(f.led); scene.remove(f.light); world.decoys.splice(i, 1); }
  }
}

// ---------- the Hollow ----------
function onCreature(ev) {
  if (ev === 'attack') startScare();
  else if (ev === 'spotted') { sfx.sting('spotted'); haptic('both', 0.6, 120); if (!game.spottedOnce) { game.spottedOnce = true; showMsg('IT SAW YOUR LIGHT', 'Lantern off. Get out of the lit rooms. In the dark it is nearly blind', 4.5); } }
}
function startScare() {
  if (game.scare || !P.alive) return;
  const fatal = P.wounds <= 1;
  game.scare = { t: 0, fatal };
  P.wounds = Math.max(0, P.wounds - 1);
  const d = dirFrom(P.yaw); const x = P.x + d.x * 0.72, z = P.z + d.z * 0.72;
  if (LV.walkable(x, z, true)) { hew.x = x; hew.z = z; }
  hew.yaw = yawTo(P.x - hew.x, P.z - hew.z);
  hew.anim.scream = 1.4; hew.anim.lunge = 1;
  sfx.creature('scare', hew.x, 1.6, hew.z); haptic('both', 1, 450); shake = 1; hurtFlash = 1;
  if (P.held) { const f = P.held; const w = new THREE.Vector3(); f.obj.getWorldPosition(w); f.obj.parent.remove(f.obj); scene.add(f.obj); f.x = w.x; f.y = w.y; f.z = w.z; f.held = false; f.vy = 0.5; f.live = true; P.held = null; }
}
function scareUpdate(dt) {
  const s = game.scare; s.t += dt;
  hew.state = 'attack';
  hew.yaw = yawTo(P.x - hew.x, P.z - hew.z);
  if (!vrp()) {
    const want = yawTo(hew.x - P.x, hew.z - P.z); const da = angDiff(P.yaw, want);
    P.yaw += da * Math.min(1, dt * 14); rig.rotation.y = P.yaw; P.pitch = lerp(P.pitch, 0.12, Math.min(1, dt * 10)); camera.rotation.x = P.pitch;
  }
  if (s.t > 1.15) {
    game.scare = null; hew.anim.lunge = 0;
    if (s.fatal) die('taken');
    else { hew.go('retreat', hew.farPoint([P.x, P.z])); P.stagger = 1.0; showMsg('HURT', woundText(), 3.5); }
  }
}
function sightingUpdate() {
  if (game.sighted || game.phase !== 'tapes' || !hew) return;
  const r = LV.regionAt(P.x, P.z);
  if (!r || r.name !== 'summit' || P.x < 2 || P.x > 14 || P.z < 18 || P.z > 32) return;
  const looking = Math.abs(angDiff(P.yaw, 0)) < 0.6;
  const far = Math.hypot(hew.x - P.x, hew.z - P.z) > 14;
  if (!looking || !far || ['chase', 'hunt'].includes(hew.state)) return;
  game.sighted = true;
  const [a, , c] = L.sighting;
  hew.x = a[0]; hew.z = a[1]; hew.awake = true; hew.go('dash', [c[0], c[1]]);
  setTimeout(() => sfx.creature('click', hew.x, 1.6, hew.z), 900);
}

// ---------- death / respawn / ending ----------
function die(cause) {
  if (!P.alive) return;
  P.alive = false; game.deaths++; game.deathT = 0;
  fadeTarget = 1; sfx.sting('death');
  if (P.held) { P.held.life = 0; }
  showMsg(cause === 'cold' ? 'THE COLD HAS YOU' : 'IT HAS YOU', diff.respawn ? 'You come round where you last felt safe…' : 'Hard mode: no second chances', 5);
}
function respawn() {
  const cp = game.checkpoint || { x: -6, z: -16.5, yaw: Math.PI };
  P.alive = true; P.wounds = diff.wounds; P.stamina = 1; P.battery = Math.max(P.battery, 0.5); P.stagger = 0; P.cold = Math.max(P.cold, 0.7); P.biteT = 0;
  placePlayer(cp.x, cp.z, cp.yaw); fadeTarget = 0;
  const far = hew.farPoint([cp.x, cp.z]); hew.x = far[0]; hew.z = far[1]; hew.go('roam'); hew.menace = 0; hew.calmT = 0;
  if (game.phase === 'broadcast') game.waitT = Math.max(game.waitT, 15);
  showMsg('ALIVE', objective(), 4);
}
function startOut() {
  setPhase('out'); game.endT = 0; game.runEnd = game.runT;
  sfx.sting('escape');
}
function finish() {
  game.state = 'end'; fadeTarget = 1;
  const t = game.runEnd, key = GAME_ID + '.best.' + diff.key;
  const prev = +localStorage.getItem(key) || 0;
  game.newBest = !prev || t < prev; if (game.newBest) localStorage.setItem(key, String(Math.round(t)));
  sfx.winder(...GATE, 0);
  showEnd();
}

// ---------- phase flow ----------
function enterZone() {
  setPhase('tapes');
  game.checkpoint = { x: -6, z: -16.5, yaw: Math.PI };
  showMsg('HALVARD RIDGE', 'Lodge, generator hut, cable car station, the observatory. No lights anywhere. Get out of the wind', 5.5);
}
function startBroadcast() {
  setPhase('broadcast'); game.waitT = diff.wait; P.tapes -= game.need;
  sfx.keys(); sfx.relay(); haptic('right', 0.9, 300);
  game.checkpoint = { x: -26.5, z: -12.75, yaw: Math.PI / 2 };
  showMsg('CAR CALLED', `The haul motor is running and the platform is lit. Stay alive for ${diff.wait} seconds — keep the generator going`, 5.5);
  if (hew) { if (!hew.awake) hew.wake('car'); hew.enraged = true; hew.hear(-30.5, 0, 400, 'car'); }
}
function phaseUpdate(dt) {
  game.introT += dt;
  if (game.phase === 'broadcast') {
    const run = power.v > 0.5;
    if (run) game.waitT -= dt;
    updateObjective();
    sfx.winder(-34.5, 2, -11.75, run ? 1 : 0.0001);
    if (hew && hew.awake && run && Math.floor(game.waitT) % 7 === 0 && game.waitT % 1 < dt) hew.hear(rnd() < 0.5 ? -30.5 : P.x, rnd() < 0.5 ? 0 : P.z, 400, 'car');   // the motor keeps calling it
    if (game.waitT <= 0) {
      setPhase('escape'); game.gateT = 0;
      game.checkpoint = { x: -30, z: 4, yaw: Math.PI / 2 };
      sfx.sting('power'); showMsg('THE CAR IS IN', 'The gondola door is opening — get in!', 5);
    }
  }
  if (game.phase === 'escape' || game.phase === 'out') {
    game.gate = Math.min(1, game.gate + dt / 3.5);
    LV.setGate(game.gate); sfx.winder(...GATE, game.phase === 'out' ? 1 : game.gate < 1 ? 0.5 : 0.15);
  }
  if (game.phase === 'out') { game.endT += dt; fadeTarget = game.endT > 1.5 ? 1 : 0; if (game.endT > 4.0 && game.state === 'play') finish(); }
  if (hew && !hew.awake && game.phase === 'tapes') { game.wakeT -= dt; if (game.wakeT <= 0) hew.wake('time'); }
  for (const id in LV.level.doors) if (id === 'obs' && LV.level.doors[id].open > 0.3) game.obsOpen = true;
}
function newGame(level) {
  diff = DIFF[level] || DIFF.normal; game.level = level;
  game.state = 'play'; game.phase = 'intro'; game.t = 0; game.runT = 0; game.introT = 0;
  game.need = diff.need; game.notes = new Set(); game.sighted = false; game.spottedOnce = false; game.iceWarned = false; game.gen = false; game.obsOpen = false;
  game.wakeT = diff.wake; game.scare = null; game.deaths = 0; game.alarms = 0; game.flicT = 30; game.checkpoint = null; game.objText = ''; game.gate = 0;
  P.alive = true; P.wounds = diff.wounds; P.battery = 1; P.lampOn = false; P.tapes = 0; P.cells = 0; P.medkits = 0; P.decoys = diff.decoys; P.dazzle = 0; P.cards = new Set(); P.stamina = 1;
  P.crouch = false; P.crouchLock = false; P.runLock = false; P.held = null; P.busy = null; P.swapT = 0; P.stagger = 0; P.cold = 1; P.warmT = 0; P.biteT = 0;
  for (const f of world.decoys) { f.obj.parent && f.obj.parent.remove(f.obj); scene.remove(f.led); scene.remove(f.light); sfx.flare(f.id, 0, 0, 0, false); }
  world.decoys.length = 0;
  for (const id in LV.level.doors) { const D = LV.level.doors[id]; D.open = D.target = 0; D.forced = false; D.locked = !!L.locks[id]; }
  sfx.winder(...GATE, 0);
  power.v = 0; power.seq = null; LV.setPower(0, 1);
  LV.setGate(0);
  spawnItems();
  const [cx, cz] = L.creatureStart;
  hew.x = cx; hew.z = cz; hew.yaw = rr(0, 6.28); hew.state = 'dormant'; hew.awake = false; hew.enraged = false; hew.menace = 0; hew.target = null; hew.path = null; hew.frozen = false;
  hew.diff = diff; hew.place();
  const [sx, , sz, syaw] = L.start; placePlayer(sx, sz, syaw);
  fade = 1; fadeTarget = 0;
  hideMenus(); updateObjective();
  showMsg('COLDSTAR', 'Halvard Ridge Observatory went silent in the storm three days ago. The road is buried. The cable car is the way down.', 6);
}

// ---------- ambience ----------
let ambT = 2;
function ambienceUpdate(dt) {
  ambT -= dt;
  if (ambT <= 0) {
    ambT = rr(1.8, 5.5);
    const a = rr(0, Math.PI * 2), d = rr(4, 16), x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    const k = rnd();
    if (P.outdoor) sfx.ambient(k < 0.35 ? 'creak' : k < 0.8 ? 'trickle' : 'settle', x, rr(2, 6), z);
    else sfx.ambient(k < 0.25 ? 'drip' : k < 0.75 ? 'creak' : 'settle', x, rr(1.5, 3), z);
    if (hew && !hew.awake && rnd() < 0.15) sfx.creature('click', hew.x, 1.4, hew.z);
  }
  const dH = hew ? Math.hypot(hew.x - P.x, hew.z - P.z) : 99;
  const chase = hew && hew.state === 'chase';
  mix({ menace: hew ? hew.menace : 0, chase, power: P.outdoor ? 0 : power.v * power.flick, fans: P.outdoor ? 0 : power.v * 0.6, gas: 0, muted: false, outdoor: P.outdoor ? 1 + storm.gust * 2.2 : 0.35 + storm.gust * 0.4 });
  const fear = clamp((hew && hew.awake ? (1 - dH / 16) : 0) + (chase ? 0.4 : 0), 0, 1);
  heartbeat(dt, 70 + fear * 70, game.state === 'play' && P.alive ? Math.max(fear * 0.7, P.wounds === 1 && diff.wounds > 1 ? 0.25 : 0) : 0);
  breathing(dt, game.state === 'play' && P.alive ? Math.max(1 - P.stamina, fear * 0.5) : 0);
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
const FONT = '"IBM Plex Sans Condensed","Arial Narrow",Arial,sans-serif';
const MONO = '"Syncopate","Arial Black",sans-serif';
const TYPE = '"IBM Plex Mono","Courier New",monospace';
const LIME = '#9fe3ff', RED = '#ff6a3d', BONE = '#e6eef5', DIM = '#7d8ea0';
const wrist = panel(0.17, 0.11, 512, 330);
const msgP = panel(1.2, 0.3, 1200, 300); msgP.mesh.position.set(0, 0.22, -1.6);
const menuP = panel(1.6, 1.2, 1280, 960);
const readerP = panel(0.66, 0.86, 792, 1032);
const promptP = panel(0.42, 0.075, 840, 150); promptP.mesh.renderOrder = 11;
const pointerLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.75 }));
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
  let alarm = false;
  g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.95)'; g.shadowBlur = 14;
  alarm = /HAS YOU|FROSTBITE|FREEZING|SAW/.test(msgState.title);
  g.fillStyle = alarm ? RED : LIME; g.font = `700 66px ${MONO}`; g.fillText(msgState.title, pw / 2, 115);
  g.fillStyle = BONE; g.font = `500 44px ${FONT}`;
  wrapText(g, msgState.sub, pw - 80).slice(0, 2).forEach((l, i) => g.fillText(l, pw / 2, 190 + i * 50));
  msgP.tex.needsUpdate = true;
  el.hidden = false; el.classList.toggle('alarm', alarm); el.querySelector('b').textContent = msgState.title; el.querySelector('span').textContent = msgState.sub;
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
  g.fillStyle = 'rgba(8,13,22,.92)'; rrect(g, 0, 0, pw, ph, 24); g.fill();
  g.strokeStyle = P.cold < 0.35 ? RED : 'rgba(159,227,255,.35)'; g.lineWidth = 3; rrect(g, 2, 2, pw - 4, ph - 4, 22); g.stroke();
  g.fillStyle = DIM; g.font = `400 26px ${TYPE}`; g.textAlign = 'left'; g.fillText('LAMP', 22, 40);
  g.fillStyle = '#121c28'; rrect(g, 96, 20, 240, 26, 6); g.fill();
  const b = P.battery; g.fillStyle = b > 0.4 ? LIME : b > 0.2 ? '#e8a548' : RED; rrect(g, 98, 22, 236 * b, 22, 5); g.fill();
  g.fillStyle = BONE; g.font = `400 32px ${TYPE}`; g.fillText(`${Math.ceil(b * 100)}%${P.cells ? ' +' + P.cells : ''}`, 346, 42);
  g.textAlign = 'right';
  for (let i = 0; i < diff.wounds; i++) { g.fillStyle = i < P.wounds ? RED : '#3a2a26'; g.beginPath(); g.arc(pw - 28 - i * 30, 32, 11, 0, 7); g.fill(); }
  g.textAlign = 'left'; g.font = `400 36px ${TYPE}`;
  g.font = `400 30px ${TYPE}`;
  g.fillStyle = LIME; g.fillText(`FUSE ${P.tapes}/${game.need}`, 22, 94);
  g.fillStyle = BONE; g.fillText(`FLR ${P.decoys} WRM ${P.dazzle} AID ${P.medkits}`, 186, 94);
  if (P.cards.has('brass')) { g.fillStyle = '#d9a441'; g.fillRect(450, 74, 18, 26); } if (P.cards.has('iron')) { g.fillStyle = '#8a929c'; g.fillRect(474, 74, 18, 26); }
  // body heat
  g.fillStyle = DIM; g.font = `400 26px ${TYPE}`; g.fillText('HEAT', 22, 134);
  g.fillStyle = '#121c28'; rrect(g, 96, 116, 396, 20, 6); g.fill();
  g.fillStyle = P.cold < 0.2 ? RED : P.cold < 0.45 ? '#ffb070' : LIME; rrect(g, 98, 118, 392 * P.cold, 16, 5); g.fill();
  g.fillStyle = '#d6dcc6'; g.font = `500 30px ${FONT}`;
  wrapText(g, objective(), pw - 44).slice(0, 2).forEach((l, i) => g.fillText(l, 22, 178 + i * 34));
  if (P.hidden) { g.fillStyle = LIME; g.font = `700 30px ${FONT}`; g.textAlign = 'right'; g.fillText('HIDDEN', pw - 22, 250); }
  if (game.target) { g.textAlign = 'center'; g.fillStyle = LIME; g.font = `700 32px ${FONT}`; g.fillText(game.target.label() + '  [trigger]', pw / 2, 300); }
  else { g.textAlign = 'center'; g.fillStyle = '#5d6e80'; g.font = `500 24px ${FONT}`; g.fillText(`A lamp · B battery · X aid · Y warmer · grip flare · ${fmtT(game.runT)}`, pw / 2, 300); }
  wrist.tex.needsUpdate = true;
}
let promptFor = null;
function drawPrompt() {
  const t = game.target, vr = vrp();
  const el = $('prompt');
  if (!t || !P.alive || reader.open) { el.hidden = true; promptP.mesh.visible = false; promptFor = null; return; }
  const text = t.label();
  if (vr) {
    if (promptFor !== text) {
      promptFor = text; const { g, pw, ph } = promptP; g.clearRect(0, 0, pw, ph);
      g.fillStyle = 'rgba(8,13,22,.85)'; rrect(g, 0, 0, pw, ph, 30); g.fill();
      g.fillStyle = LIME; g.font = `700 70px ${FONT}`; g.textAlign = 'center'; g.fillText(text, pw / 2, 98); promptP.tex.needsUpdate = true;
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
  g.fillStyle = '#dcdcd2'; g.fillRect(0, 0, pw, ph);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${80 + Math.random() * 40},${80 + Math.random() * 30},50,${Math.random() * 0.07})`; g.fillRect(Math.random() * pw, Math.random() * ph, 2 + Math.random() * 6, 2 + Math.random() * 6); }
  const grd = g.createRadialGradient(pw / 2, ph / 2, ph * 0.2, pw / 2, ph / 2, ph * 0.75); grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(50,55,30,.35)'); g.fillStyle = grd; g.fillRect(0, 0, pw, ph);
  g.fillStyle = '#1e2216'; g.font = `400 54px ${TYPE}`; g.textAlign = 'left'; g.fillText(title.toUpperCase(), 56, 96);
  g.fillStyle = '#3c4230'; g.fillRect(56, 116, pw - 112, 2);
  g.font = `400 38px ${TYPE}`; g.fillStyle = '#1c1f14';
  wrapText(g, body, pw - 112).forEach((l, i) => g.fillText(l, 56, 176 + i * 40));
  g.font = `400 30px ${TYPE}`; g.fillStyle = '#5a5e48'; g.textAlign = 'center'; g.fillText(vrp() ? 'trigger — put it away' : 'E — put it away', pw / 2, ph - 34);
  readerP.tex.needsUpdate = true;
}
function drawPlan() {
  const { g, pw, ph } = readerP; g.clearRect(0, 0, pw, ph);
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, pw, ph);
  g.fillStyle = LIME; g.font = `700 30px ${MONO}`; g.textAlign = 'center'; g.fillText('HALVARD RIDGE — SITE PLAN', pw / 2, 64);
  const xs = LV.REG.filter(r => !['rock', 'woods', 'fence'].includes(r.kind) && r.name !== 'pier'), x0 = Math.min(...xs.map(r => r.x0)), x1 = Math.max(...xs.map(r => r.x1)), z0 = Math.min(...xs.map(r => r.z0)), z1 = Math.max(...xs.map(r => r.z1));
  const s = Math.min((pw - 50) / (x1 - x0), (ph - 220) / (z1 - z0)), ox = (pw - (x1 - x0) * s) / 2, oz = 100;
  const X = (x) => ox + (x - x0) * s, Z = (z) => oz + (z - z0) * s;
  for (const r of xs) {
    g.fillStyle = r.outdoor ? '#162232' : r.kind === 'door' ? '#9fe3ff' : r.manhole ? '#2f5a6e' : '#2c3e52';
    g.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
  }
  g.strokeStyle = 'rgba(200,235,255,.6)'; g.lineWidth = 2; g.setLineDash([5, 4]);
  for (const [a, b, c, d] of ICE) g.strokeRect(X(a), Z(b), (c - a) * s, (d - b) * s);
  g.setLineDash([]);
  g.fillStyle = 'rgba(255,106,61,.95)'; for (const [hx, hz] of HEAT) { g.beginPath(); g.arc(X(hx), Z(hz), 5, 0, 7); g.fill(); }
  g.font = `400 18px ${TYPE}`; g.fillStyle = BONE; g.textAlign = 'center';
  const seen = new Set();
  for (const r of xs) { if (!r.label || seen.has(r.label) || r.manhole || r.kind === 'door' || r.kind === 'cage' || (r.x1 - r.x0) * s < 40) continue; seen.add(r.label); g.fillText(r.label.toUpperCase(), X((r.x0 + r.x1) / 2), Z((r.z0 + r.z1) / 2) + 6); }
  g.fillStyle = RED; g.beginPath(); g.arc(X(P.x), Z(P.z), 8, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
  g.font = `400 24px ${TYPE}`; g.fillText('YOU ARE HERE', X(P.x), Z(P.z) - 14);
  g.fillStyle = DIM; g.font = `400 24px ${TYPE}`;
  g.fillText('orange: fire / stove · dashed: ice crust · light blue: hiding places', pw / 2, ph - 78);
  g.fillText(vrp() ? 'trigger — close' : 'E — close', pw / 2, ph - 34);
  readerP.tex.needsUpdate = true;
}
function openReader(kind) {
  reader.open = true; reader.kind = kind;
  if (vrp()) {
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

function drawMenu(kind) {
  const { g, pw, ph } = menuP; menuP.kind = kind; menuP.buttons = [];
  g.clearRect(0, 0, pw, ph);
  g.fillStyle = 'rgba(8,13,22,.95)'; rrect(g, 0, 0, pw, ph, 30); g.fill();
  g.strokeStyle = 'rgba(159,227,255,.45)'; g.lineWidth = 4; rrect(g, 4, 4, pw - 8, ph - 8, 28); g.stroke();
  g.textAlign = 'center';
  const btn = (label, x, y, w, h, action, sub) => {
    g.fillStyle = LIME; rrect(g, x, y, w, h, 14); g.fill();
    g.fillStyle = '#0b1220'; g.font = `700 44px ${MONO}`; g.fillText(label, x + w / 2, y + h / 2 + (sub ? 0 : 16));
    if (sub) { g.font = `600 28px ${FONT}`; g.fillText(sub, x + w / 2, y + h / 2 + 40); }
    menuP.buttons.push({ x, y, w, h, action });
  };
  const best = (k) => { const v = +localStorage.getItem(GAME_ID + '.best.' + k); return v ? 'best ' + fmtT(v) : ''; };
  if (kind === 'main') {
    g.fillStyle = LIME; g.font = `700 112px ${MONO}`; g.fillText('COLDSTAR', pw / 2, 200);
    g.font = `500 40px ${FONT}`; g.fillStyle = BONE; g.fillText('A mountain observatory in a blizzard. Something out there hunts light.', pw / 2, 262);
    btn('EASY', 110, 320, 320, 150, 'easy', best('easy') || '3 wounds · slower cold'); btn('NORMAL', 480, 320, 320, 150, 'normal', best('normal') || '2 wounds'); btn('HARD', 850, 320, 320, 150, 'hard', best('hard') || 'one life · bitter cold');
    g.font = `500 32px ${FONT}`; g.fillStyle = DIM;
    ['Left stick: move (click to run) · Right stick: turn (click: crouch) · Crouch for real to sneak', 'Trigger: use · Grip: flare · Y: hand warmer · A: lamp · B: battery · X: first aid',
      'It sees light: your lamp, lit rooms, flares. The dark hides you — but the dark is cold.'].forEach((l, i) => g.fillText(l, pw / 2, 560 + i * 48));
    g.fillStyle = LIME; g.fillText('Point at a difficulty and pull the trigger', pw / 2, 850);
  } else if (kind === 'over') {
    g.fillStyle = RED; g.font = `700 96px ${MONO}`; g.fillText('LIGHTS OUT', pw / 2, 230);
    g.font = `500 44px ${FONT}`; g.fillStyle = BONE; g.fillText(`Hard · ${fmtT(game.runT)} on the ridge · fuses ${P.tapes}/${game.need}`, pw / 2, 320);
    btn('AGAIN', 220, 440, 380, 160, 'again'); btn('MENU', 680, 440, 380, 160, 'menu');
  } else if (kind === 'end') {
    g.fillStyle = LIME; g.font = `700 96px ${MONO}`; g.fillText('DOWN', pw / 2, 210);
    g.font = `600 52px ${FONT}`; g.fillStyle = BONE; g.fillText(`${diff.name} · ${fmtT(game.runEnd)}${game.newBest ? ' · new best' : ''}`, pw / 2, 300);
    g.font = `500 40px ${FONT}`; g.fillStyle = DIM; g.fillText(`Notes ${game.notes.size} / ${Object.keys(NOTES).length} · times taken ${game.deaths}`, pw / 2, 364);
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
function hideMenus() { scene.remove(menuP.mesh); pointerLine.visible = false; for (const id of ['menu', 'over', 'end', 'pause']) $(id).hidden = true; $('hud').hidden = vrp() || DIRECTED; }
function showMainMenu() {
  game.state = 'menu'; game.phase = 'menu'; fadeTarget = 0;
  if (hew) { hew.state = 'dormant'; hew.x = L.creatureStart[0]; hew.z = L.creatureStart[1]; hew.place(); }
  power.v = 1; power.seq = null; LV.setPower(1, 1); LV.setGate(0);
  sfx.winder(...GATE, 0);
  P.lampOn = false;
  placePlayer(12, 10, -Math.PI / 2 + 0.12);   // the summit: the observatory and its dome through the snow
  for (const k of ['easy', 'normal', 'hard']) { const el = document.querySelector(`[data-level="${k}"] small`); const v = +localStorage.getItem(GAME_ID + '.best.' + k); if (el && v) el.textContent = 'best ' + fmtT(v); }
  $('hud').hidden = true; $('over').hidden = true; $('end').hidden = true; $('pause').hidden = true;
  if (vrp()) { drawMenu('main'); placeMenu(); } else $('menu').hidden = DIRECTED;
}
function showEnd() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (vrp()) { drawMenu('end'); placeMenu(1.8); return; }
  const el = $('end'); el.hidden = false;
  el.querySelector('.time').textContent = `${diff.name} · ${fmtT(game.runEnd)}${game.newBest ? ' · new best' : ''}`;
  el.querySelector('.stats').textContent = `Notes ${game.notes.size} / ${Object.keys(NOTES).length} · times taken ${game.deaths}`;
}
function showOver() {
  game.state = 'over';
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.winder(...GATE, 0);
  if (vrp()) { drawMenu('over'); placeMenu(1.8); return; }
  const el = $('over'); el.hidden = false; el.querySelector('.stats').textContent = `${fmtT(game.runT)} on the ridge · fuses ${P.tapes}/${game.need}`;
}
function drawHTMLHud(dt) {
  const b = P.battery;
  $('batbar').style.width = (b * 100).toFixed(0) + '%'; $('batbar').style.background = b > 0.4 ? LIME : b > 0.2 ? '#e8a548' : RED;
  $('batpct').textContent = `${Math.ceil(b * 100)}%${P.cells ? ' · +' + P.cells + ' battery' + (P.cells > 1 ? 's' : '') : ''}${P.lampOn ? '' : ' · off'}`;
  $('wounds').innerHTML = Array.from({ length: diff.wounds }, (_, i) => `<i class="${i < P.wounds ? 'on' : ''}"></i>`).join('');
  $('inv').innerHTML = `Fuses ${P.tapes}/${game.need} · Flares ${P.decoys} · Warmers ${P.dazzle} · Aid ${P.medkits}${P.cards.has('brass') ? ' · <b class="ca">BRASS KEY</b>' : ''}${P.cards.has('iron') ? ' · <b class="cr">IRON KEY</b>' : ''}`;
  const al = P.cold < 0.2;
  $('det').classList.toggle('alarm', al);
  $('detlab').textContent = P.cold <= 0 ? 'FROSTBITE' : al ? 'FREEZING' : heatAt(P.x, P.z) ? 'WARMING' : P.warmT > 0 ? `HAND WARMER ${Math.ceil(P.warmT)}` : 'BODY HEAT';
  $('detbar').style.width = (P.cold * 100).toFixed(0) + '%';
  game.objT -= dt;
  const showObj = game.objT > 0 || keys.Tab;
  $('obj').textContent = game.objText; $('obj').style.opacity = showObj ? 1 : 0;
  $('hidden').hidden = !P.hidden;
  const vig = $('vig');
  const hurt = 1 - P.wounds / diff.wounds;
  vig.style.opacity = clamp(Math.max(hurt * 0.55, hurtFlash, al ? 0.3 * (1 - P.cold / 0.2) + 0.1 * Math.sin(game.t * 2) : 0), 0, 1).toFixed(2);
  $('frost').style.opacity = clamp(1 - P.cold / 0.5, 0, 1).toFixed(2);
}

// ---------- main loop ----------
let wristT = 0;
// free trial, then the one-time 'Full Game' add-on from the Meta Horizon Store (see unlock.js)
const UNLOCK = createUnlock({ id: 'coldstar', title: 'COLDSTAR', accent: '#9fe3ff', trialSeconds: 480, endXR: () => renderer.xr.getSession() && renderer.xr.getSession().end(), enterVR: () => enterVR(), vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null });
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
    if (!DIRECTED) { sightingUpdate(); coldUpdate(dt); }
    decoysUpdate(dt);
    ambienceUpdate(dt);
    if (!P.alive && !DIRECTED) {
      game.deathT += dt;
      if (game.deathT > 4.5 && game.state === 'play') { if (diff.respawn) respawn(); else showOver(); }
    }
  } else if (game.state === 'menu' || game.state === 'end' || game.state === 'over') {
    if (vrp()) pointerUpdate(readVR().trig);
    if (game.state === 'menu' && !vrp() && !DIRECTED) { const k = Math.sin(game.t * 0.07) * 0.25; rig.rotation.y = -Math.PI / 2 + 0.12 + k; }
    if (hew && game.state !== 'menu') hew.update(dt, P, world);
    decoysUpdate(dt);
    mix({ menace: 0, chase: false, power: 0, fans: 0, gas: 0, muted: false, outdoor: 1 });
  }
  { const r = LV.regionAt(P.x, P.z); if (DIRECTED || game.state !== 'play') P.outdoor = !r || !!r.outdoor; }
  stormUpdate(dt);
  LV.updateDoors(dt);
  lampUpdate(dt);
  P.vis = visibility();
  // fog: driven snow outside (thick in the gusts), still air indoors
  scene.fog.density = lerp(scene.fog.density, P.outdoor ? 0.045 + storm.gust * 0.07 : lerp(0.045, 0.028, power.v * power.flick), Math.min(1, dt * 2));
  sky.position.copy(camWorld()); sky.material.uniforms.uTime.value = game.t;
  { const c = camWorld(); snowMat.uniforms.uCam.value.copy(c); snowMat.uniforms.uTime.value = game.t; snowMat.uniforms.uWind.value.lerp(storm.wind.clone().multiplyScalar(0.6 + storm.gust * 1.6), Math.min(1, dt));
    snowMat.uniforms.uAmt.value = lerp(snowMat.uniforms.uAmt.value, P.outdoor ? 0.45 + storm.gust * 0.55 : 0, Math.min(1, dt * 3));
    snowMat.uniforms.uLampPos.value.set(P.cx, P.cy, P.cz); snowMat.uniforms.uLampDir.value.copy(P.dir); snowMat.uniforms.uLamp.value = P.lampPower; }
  if (hew) {
    const c = lightAt(hew.x, hew.z), f = hew.m.skin && hew.m.skin.material.userData.fill;
    let fl = 0; for (const d of world.decoys) if (d.life > 0) fl += 2.5 / (1 + ((d.x - hew.x) ** 2 + (d.z - hew.z) ** 2) / 6);
    if (f) { f.value.setRGB(c[0] + fl, c[1] + fl * 0.25, c[2] + fl * 0.15); const hf = hew.m.root.userData.fills; if (hf) for (const u of hf) u.value.copy(f.value); }
  }
  { const c = lightAt(P.x, P.z, false); P.lit = c[0] + c[1] > 0.5;
    for (const h of [hands.left, hands.right]) h.material.userData.fill.value.setRGB(c[0] * 0.6 + 0.02, c[1] * 0.6 + 0.02, c[2] * 0.6 + 0.02); }
  updateGlints(dt);
  LV.cullChunks(P.x, P.z, P.outdoor ? 120 : 60);
  hurtFlash = Math.max(0, hurtFlash - dt * 1.4);
  hurtSphere.material.opacity = Math.max(hurtFlash * 0.55, game.state === 'play' && P.alive ? (1 - P.wounds / diff.wounds) * 0.12 : 0);
  fade += (fadeTarget - fade) * Math.min(1, dt * (fadeTarget > fade ? 1.2 : 1.6));
  fadeSphere.material.opacity = fade;
  if (!DIRECTED && !vrp()) { camera.position.x = shake > 0 ? (Math.random() - 0.5) * shake * 0.12 : 0; shake = Math.max(0, shake - dt * 1.6); }
  const c = camWorld(), q = camQuat(), fw = new THREE.Vector3(0, 0, -1).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  setListener(c.x, c.y, c.z, fw.x, fw.y, fw.z, up.x, up.y, up.z);
  wrist.mesh.visible = game.state === 'play';
  hands.left.visible = hands.right.visible = vrp();
  if (game.state === 'play') {
    wristT -= dt; if (wristT <= 0 && vrp()) { wristT = 0.12; drawWrist(); }
    if (!vrp() && !DIRECTED) drawHTMLHud(dt);
    drawPrompt();
  } else { $('prompt').hidden = true; promptP.mesh.visible = false; }
  if (msgState && game.t > msgState.until) { msgState = null; drawMsg(); }
}
function updateGlints() {
  for (const it of items) {
    if (it.taken) continue;
    const dx = it.x - P.cx, dy = it.y - P.cy, dz = it.z - P.cz, d = Math.hypot(dx, dy, dz);
    let k = 0;
    if (P.lampPower > 0.05 && d < 11) { const cos = (dx * P.dir.x + dy * P.dir.y + dz * P.dir.z) / d; k = clamp((cos - 0.93) / 0.05, 0, 1) * (1 - d / 11) * P.lampPower; }
    if (d < 3.2) k = Math.max(k, 0.35 * (1 - d / 3.2));   // close by: a faint glint even in the dark
    it.glint.material.opacity = k * (0.55 + 0.45 * Math.sin(game.t * 6 + it.ph)) * (it.kind === 'note' ? 0.6 : 1);
  }
}
let last = performance.now();
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); render();
}
let pano = null;
function render() {
  if (MODE === 'pano') {
    if (!pano) {
      const rt = new THREE.WebGLCubeRenderTarget(1536, { type: THREE.HalfFloatType });
      const cc = new THREE.CubeCamera(0.04, 220, rt); scene.add(cc);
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
  const s = new THREE.Vector2(); renderer.getDrawingBufferSize(s); dustMat.uniforms.uScale.value = s.y * 0.0045; snowMat.uniforms.uScale.value = s.y * 0.0035;
}
addEventListener('resize', resize);

// ---------- input wiring ----------
addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'Tab') e.preventDefault(); });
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
  if (vrp() || DIRECTED) return;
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
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.add(msgP.mesh); dustMat.uniforms.uScale.value = 9; snowMat.uniforms.uScale.value = 7;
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
  { d: 6.0, kind: 'summit', title: true },
  { d: 5.2, kind: 'lodge', cap: 'Halvard Ridge went silent in the storm.' },
  { d: 5.0, kind: 'gen', cap: 'Start the generator, and every window lights up.' },
  { d: 5.4, kind: 'corridor', cap: 'Something walks the ridge that used to be one of them.' },
  { d: 5.6, kind: 'still', cap: 'It hunts light. In the dark it is nearly blind.' },
  { d: 4.8, kind: 'decoy', cap: 'Give it something brighter to look at.' },
  { d: 4.6, kind: 'chase', cap: 'Then run.' },
  { d: 5.6, kind: 'end', end: true },
];
{ let t = 0; for (const s of TRAILER) { s.t = t; t += s.d; } }
const ATTRACT = ['lodge', 'corridor', 'still'].map(k => ({ ...TRAILER.find(s => s.kind === k), cap: null }));
{ let t = 0; for (const s of ATTRACT) { s.t = t; t += s.d; } }
const PANO_SHOTS = [{ t: 0, d: 1e9, kind: 'pano' }];
const director = { clock: 0, shot: null };
function ev(type, extra = {}) { if (CAPTURE) (window.__ev ||= []).push({ t: +director.clock.toFixed(3), type, ...extra }); }
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIO = (t) => smooth(clamp(t, 0, 1));
const L3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const turnTo = (a, b, k) => a + angDiff(a, b) * k;
function camAt(p, l, bob = 0, t = 0) { const s = Math.sin(t * 4.4); setCam(p[0] + s * 0.012 * bob, p[1] + Math.abs(s) * 0.028 * bob, p[2], l[0], l[1], l[2]); }
function crt(x, z, yaw, st = 'roam', speed = 0) { hew.frozen = true; hew.x = x; hew.z = z; hew.yaw = yaw; if (hew.state !== st) { hew.state = st; hew.stateT = 0; } hew.awake = st !== 'dormant'; hew.forceSpeed = speed; hew.place(); }
const hideCrt = () => crt(140, -60, 0, 'roam', 0);
function shotEnter(s) {
  P.battery = 1; hew.anim.cower = 0; hew.anim.lunge = 0; hew.anim.scream = 0;
  for (const f of world.decoys) f.life = Math.min(f.life, -3.9);
  if (P.held) { P.held = null; }
  power.seq = null; ev('cut', { kind: s.kind });
  if (s.kind !== 'summit' && s.kind !== 'pano') fade = 1;
  switch (s.kind) {
    case 'summit': stage({ power: 1, lamp: 1 }); hideCrt(); storm.gustAt = director.clock + 2.2; storm.gustLen = 3; break;
    case 'lodge': stage({ power: 0, lamp: 0 }); hideCrt(); break;
    case 'gen': stage({ power: 0, lamp: 1 }); hideCrt(); break;
    case 'corridor': stage({ power: 0, lamp: 1 }); crt(88, 0.2, Math.PI / 2, 'roam', 0); break;
    case 'still': stage({ power: 0, lamp: 0 }); crt(64, -0.3, -Math.PI / 2, 'roam', 1.1); break;
    case 'decoy': stage({ power: 0, lamp: 1 }); crt(84, 0, Math.PI / 2, 'hunt', 0); break;
    case 'chase': stage({ power: 1, lamp: 1 }); crt(60, 0, -Math.PI / 2, 'chase', 4.3); break;
    case 'end': stage({ power: 1, lamp: 0 }); LV.setGate(1); hideCrt(); break;
    case 'pano': stage({ power: 1, lamp: 0 }); crt(16, -2, -Math.PI / 2, 'roam', 1.1); break;
  }
}
function shotUpdate(s, lt, dt) {
  switch (s.kind) {
    case 'summit': {   // up the track in the blizzard: the lodge lights off, the dome on the ridge beyond
      const e = easeIO(lt / s.d);
      camAt(L3([9.5, 1.62, 33], [10.5, 1.6, 26], e), L3([20, 3.0, 0], [40, 4.0, -2], e), 0.6, lt);
      break;
    }
    case 'lodge': {   // the common room by firelight
      const e = easeIO(lt / s.d);
      camAt(L3([-1.0, 1.5, -22.5], [-2.2, 1.45, -24.0], e), L3([-7, 1.0, -31], [-7.5, 1.1, -31], e), 0.2, lt);
      break;
    }
    case 'gen': {   // the generator coughs into life and the lights come on
      camAt(L3([17.6, 1.55, -18.2], [18.0, 1.55, -18.8], easeIO(lt / s.d)), [21.5, 1.1, -24.5], 0, lt);
      if (lt > 1.6 && !s.on) { s.on = true; powerSeq(true); ev('power'); sfx.relay(); }
      break;
    }
    case 'corridor': {   // the long corridor in emergency light; it comes out of the transmitter end
      camAt(L3([62, 1.55, 0.3], [65, 1.55, 0.2], lt / s.d), [92, 1.5, 0], 1, lt);
      if (lt < 1.4) crt(88, 0.2, Math.PI / 2, 'roam', 0);
      else crt(88 - (lt - 1.4) * 1.3, 0.2, Math.PI / 2, 'roam', 1.3);
      if (lt > 1.6 && !s.cl) { s.cl = true; ev('click'); }
      break;
    }
    case 'still': {   // pressed to the wall, torch off; it walks past, its head turning, an arm's length away
      camAt([62.2, 1.45, 1.2], [63.5, 1.5, -0.2], 0, lt);
      const x = 66.5 - lt * 1.05; crt(x, -0.45, Math.PI / 2, 'roam', 1.05); hew.anim.look = 1;
      if (lt > 2.4 && !s.br) { s.br = true; ev('breath'); }
      break;
    }
    case 'decoy': {   // a thrown decoy beeps down the corridor; it turns and lopes after it
      camAt([72, 1.5, 0.6], [88, 1.0, 0], 0.3, lt);
      if (lt >= 0.3 && !s.th) { s.th = true; P.decoys = 1; armDecoy(); throwDecoy(); ev('throw'); }
      if (lt < 1.8) crt(84, 0, -Math.PI / 2, 'hunt', 0);
      else { crt(hew.x + 3.2 * dt, 0, turnTo(hew.yaw, Math.PI * 1.5, Math.min(1, dt * 6)), 'hunt', 3.2); if (!s.tn) { s.tn = true; ev('turn'); } }
      break;
    }
    case 'chase': {   // backing away down the lit corridor as it comes
      const cx = 70 + lt * 1.75;
      camAt([cx, 1.62, 0.3], [55, 1.35, 0], 1.4, lt * 1.6);
      let x = 60 + lt * 4.3;
      if (lt > 3.95) {
        x = Math.min(cx - 0.8, 60 + 3.95 * 4.3 + (lt - 3.95) * 9);
        crt(x, 0, -Math.PI / 2, 'attack', 0); hew.anim.lunge = Math.min(1, hew.anim.lunge + dt * 6);
        if (!s.sc) { s.sc = true; hew.anim.scream = 1.4; ev('scare'); }
      } else crt(x, 0, -Math.PI / 2, 'chase', 4.3);
      if (!s.run) { s.run = true; ev('run'); }
      const fl = [[1.2, 1.34], [2.55, 2.63], [3.45, 3.6]].some(([a, b]) => lt >= a && lt < b) ? 0.22 : 1; LV.setPower(1, fl);
      if (lt > s.d - 0.12) fade = 1;
      break;
    }
    case 'end': {   // the lit platform; the gondola door slides open
      camAt(L3([-27, 1.62, 5], [-33.5, 1.62, 1.5], easeOut(lt / s.d)), [-40, 1.5, 0], 0.15, lt);
      break;
    }
    case 'pano': {   // 360: the summit in the storm, the lodge and the observatory; it crosses the snow
      setCam(10, 1.62, 2.0, 30, 1.6, 0);
      crt(16, -8 + (lt * 1.1) % 16, 0, 'roam', 1.1); hew.yaw = Math.PI;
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
  if ('gate' in o) LV.setGate(o.gate);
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
const BOOT = createVRBoot({ THREE, renderer, camera, rig, title: 'COLDSTAR', accent: '#9fe3ff' });
(async () => {
  $('loadbar').style.width = '5%';
  await LV.loadLevel(scene, 'assets/', p => $('loadbar').style.width = (5 + p * 70) + '%');
  for (const m of LV.level.emerg) m.userData.c0 = m.color.clone();
  $('loadbar').style.width = '78%';
  const gl = await new GLTFLoader().loadAsync('assets/coldstar.glb', e => e.total && ($('loadbar').style.width = (78 + 20 * e.loaded / e.total) + '%'));
  const ALIAS = { item_fuse: 'item_tape', item_battery: 'item_battery', item_key_brass: 'item_card_brass', item_key_iron: 'item_card_iron', item_flare: 'item_decoy', item_warmer: 'item_dazzler', item_note: 'item_note', item_medkit: 'item_medkit' };
  for (const name in ALIAS) {
    const o = gl.scene.getObjectByName(name); if (o) { o.parent.remove(o); o.position.set(0, 0, 0); assets[ALIAS[name]] = o; }
  }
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
    newGame(Q.get('level') || 'normal'); fade = MODE === 'trailer' ? 1 : 0;
    game.phase = 'tapes'; power.v = +(Q.get('power') ?? 1); LV.setPower(power.v, 1); game.gen = power.v > 0.5;
    if (Q.get('cam')) { const c = Q.get('cam').split(',').map(Number); stage({ cam: c }); }
    if (Q.get('crt')) { const c = Q.get('crt').split(','); stage({ crt: [+c[0], +c[1], +c[2], c[3] || 'roam'] }); }
    if (Q.has('lamp')) stage({ lamp: +Q.get('lamp') });
  } else showMainMenu();
  if (CAPTURE) {
    window.__step = (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); render(); return { state: game.state, phase: game.phase, crt: hew && hew.state }; };
    window.__sim = (dt, n) => { for (let i = 0; i < n; i++) update(dt); return { state: game.state, phase: game.phase, crt: hew && hew.state, x: hew && hew.x, z: hew && hew.z }; };
    window.__setCam = (p, l) => setCam(...p, ...l);
    window.__stage = (o) => { stage(o); return true; };
    window.__dbg = () => ({ phase: game.phase, P: { x: P.x, z: P.z, b: P.battery, w: P.wounds, tapes: P.tapes, cold: +P.cold.toFixed(3), vis: +P.vis.toFixed(2) }, H: hew && { s: hew.state, x: hew.x, z: hew.z, awake: hew.awake }, gen: game.gen, wait: game.waitT });
    window.__game = { game, P, hew, LV, L, storm, newGame, items, inters, takeItem, setPhase, placePlayer, enterZone, startBroadcast, toggleGrid, useDazzler, armDecoy, throwDecoy, die, respawn, power, world, menuAction, startScare, findTarget, diff: () => diff, objective, keys, update, heatAt, visibility };
    if (Q.get('pre')) window.__sim(1 / 30, Math.round(+Q.get('pre') * 30));
    window.__THREE = THREE; window.__renderer = renderer; window.__camera = camera;
    window.__ready = true; window.__scene = scene;
  } else { renderer.setAnimationLoop(frame); if ('getDigitalGoodsService' in window && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) enterVR(); }).catch(() => { }); }   // installed Quest app (immersive): enter VR on launch
})();
