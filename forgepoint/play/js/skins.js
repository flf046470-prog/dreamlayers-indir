// Weapon finishes ("skins") and supply crates — shared by every FPS game in the series.
// Crates are earned by playing (no real money). Odds are fixed and shown to the player before opening.
// A finish is a tileable pattern + palette + surface response, painted over the Blender-baked gun in a
// shader: it chips off the gun's own edges (baked edge mask), collects grime in its cavities (baked
// cavity mask) and leaves bright steel, rubber and glass alone (baked coverage mask).
import * as THREE from './three.module.js';
import CAT from './skins_catalog.js';

export const TIERS = CAT.tiers, FINISHES = CAT.finishes, CONDITIONS = CAT.conditions;
export const FINISH = Object.fromEntries(FINISHES.map(f => [f.id, f]));
export const CRATE_COST = 250, START_TOKENS = 500;
export const REFUND = [40, 90, 220, 600, 2500];                 // tokens for a duplicate, by tier
export const EARN = { kill: 10, headshot: 5, round: 20, objective: 25, match: 60, win: 100 };
const MODES = CAT.modes;

// ---------------------------------------------------------------- profile (local, per game)
let KEY = 'armory_v1', P = null;
export function initProfile(gameId) {
  KEY = 'armory_' + gameId + '_v1';
  try { const p = JSON.parse(localStorage.getItem(KEY)); if (p && p.v === 1) P = p; } catch (e) { /* private mode */ }
  if (!P) P = { v: 1, tokens: START_TOKENS, items: [], eq: {}, next: 1, opened: 0, earned: 0, log: [] };
  return P;
}
export const profile = () => P;
export function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* storage full / disabled */ } }
let matchEarn = 0;
export function earn(kind, n = 1) {
  if (!P) return 0;
  const v = (EARN[kind] || 0) * n; P.tokens += v; P.earned += v; matchEarn += v; return v;
}
export function takeMatchEarnings() { const v = matchEarn; matchEarn = 0; save(); return v; }
export const cratesAffordable = () => P ? Math.floor(P.tokens / CRATE_COST) : 0;

// ---------------------------------------------------------------- odds
export function secureRandom() {
  if (window.crypto && crypto.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }
  return Math.random();
}
const CUM = (() => { let a = 0; return TIERS.map(t => (a += t.p)); })();       // 0.62, 0.87, 0.96, 0.995, 1.0
export function rollTier(r) { for (let i = 0; i < CUM.length - 1; i++) if (r < CUM[i]) return i; return CUM.length - 1; }
export function conditionOf(wear) { return CONDITIONS.find(c => wear <= c.max) || CONDITIONS[CONDITIONS.length - 1]; }
export function roll(weapons, rand = secureRandom, forceTier = -1) {
  const tier = forceTier >= 0 ? forceTier : rollTier(rand());
  const pool = FINISHES.filter(f => f.tier === tier);
  const f = pool[Math.floor(rand() * pool.length) % pool.length];
  const w = weapons[Math.floor(rand() * weapons.length) % weapons.length];
  const wear = Math.round(Math.pow(rand(), 1.25) * 1000) / 1000;
  return { w, f: f.id, wear, tier };
}
// spend tokens, roll, add to the inventory (duplicates refund tokens and keep the better condition)
export function openCrate(weapons, rand = secureRandom, forceTier = -1) {
  if (!P || (P.tokens < CRATE_COST && forceTier < 0)) return null;
  if (forceTier < 0) P.tokens -= CRATE_COST;
  const r = roll(weapons, rand, forceTier);
  const old = P.items.find(i => i.w === r.w && i.f === r.f);
  let item, dup = false, refund = 0, upgraded = false;
  if (old) {
    dup = true; refund = REFUND[r.tier]; P.tokens += refund;
    if (r.wear < old.wear) { old.wear = r.wear; upgraded = true; }
    item = old;
  } else { item = { id: P.next++, w: r.w, f: r.f, wear: r.wear, t: Date.now() }; P.items.push(item); }
  P.opened++; P.log.push([r.tier, r.f, r.w]); if (P.log.length > 60) P.log.shift();
  save();
  return { ...r, item, dup, refund, upgraded, wearRolled: r.wear };
}
export function itemsFor(w) { return P ? P.items.filter(i => i.w === w).sort((a, b) => FINISH[b.f].tier - FINISH[a.f].tier) : []; }
export function equip(w, itemId) { if (!P) return; if (itemId) P.eq[w] = itemId; else delete P.eq[w]; save(); }
export function equipped(w) {
  if (!P || !P.eq[w]) return null;
  const it = P.items.find(i => i.id === P.eq[w]); return it ? { finish: FINISH[it.f], wear: it.wear, item: it } : null;
}
// cosmetic finishes for bots (same tier odds; by default 40% of bots carry one)
export function randomLook(rand = Math.random, p = 0.4) {
  if (rand() > p) return null;
  const tier = rollTier(rand()); const pool = FINISHES.filter(f => f.tier === tier);
  return { finish: pool[Math.floor(rand() * pool.length) % pool.length], wear: Math.pow(rand(), 1.25) };
}

// ---------------------------------------------------------------- textures + shader
const loader = new THREE.TextureLoader();
const pats = {}, masks = {}, mats = new Map();
export const skinTime = { value: 0 };
export function tick(dt) { skinTime.value += dt; }
let BASE = 'assets/skins/', anis = 4;
export function setBase(url, anisotropy = 4) { BASE = url; anis = anisotropy; }
function patTex(id) {
  if (!pats[id]) {
    const t = loader.load(BASE + id + '.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = anis;
    pats[id] = t;
  }
  return pats[id];
}
const WHITE = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();   // no edge, no cavity, full cover
function maskTex(key) {
  if (!key) return WHITE;
  if (!masks[key]) {
    masks[key] = WHITE;
    const t = loader.load(BASE + 'mask_' + key + '.jpg', () => { masks[key] = t; for (const m of mats.values()) if (m.userData.maskKey === key) m.userData.u.uSkMask.value = t; });
    t.flipY = false; t.colorSpace = THREE.NoColorSpace;     // same orientation as the glTF textures it was baked with
  }
  return masks[key];
}
export function preload(ids) { for (const id of ids) patTex(id); }

const VERT_PARS = 'varying vec3 vSkObj;\nvarying vec3 vSkNrm;\n';
const FRAG_PARS = `
varying vec3 vSkObj;
varying vec3 vSkNrm;
uniform sampler2D uSkPat;
uniform sampler2D uSkMask;
uniform vec3 uSkPal[4];
uniform vec3 uSkB;
uniform vec3 uSkEmis;
uniform vec4 uSkP;   // paint rough, paint metal, aux rough, aux metal
uniform vec4 uSkQ;   // tiles per metre, wear 0..1, mode, emissive strength
uniform float uSkTime;
vec3 skPal(float t) {
  t = clamp(t, 0.0, 1.0) * 3.0;
  vec3 c = mix(uSkPal[0], uSkPal[1], clamp(t, 0.0, 1.0));
  c = mix(c, uSkPal[2], clamp(t - 1.0, 0.0, 1.0));
  return mix(c, uSkPal[3], clamp(t - 2.0, 0.0, 1.0));
}
`;
const FRAG_MAIN = `
#ifdef SKIN_UV
{
  vec3 sn = normalize(vSkNrm); vec3 bw = pow(abs(sn), vec3(4.0)); bw /= (bw.x + bw.y + bw.z + 1e-5);
  vec3 sp = vSkObj * uSkQ.x;
  vec3 pat = texture2D(uSkPat, sp.zy).rgb * bw.x + texture2D(uSkPat, sp.xz).rgb * bw.y + texture2D(uSkPat, sp.xy).rgb * bw.z;
  vec3 msk = texture2D(uSkMask, SKIN_UV).rgb;
  float wearK = uSkQ.y;
  float thr = mix(1.22, 0.4, wearK);
  float chip = smoothstep(thr, thr + 0.12, msk.r + (pat.g - 0.5) * 0.6);
  chip = max(chip, smoothstep(0.93 - wearK * 0.3, 0.97 - wearK * 0.3, pat.g) * step(0.35, wearK));
  float cover = msk.b * (1.0 - chip);
  vec3 pc = skPal(pat.r); float pr = uSkP.x, pm = uSkP.y; vec3 pe = vec3(0.0);
  int mode = int(uSkQ.z + 0.5);
  vec3 V = normalize(vViewPosition); float ndv = clamp(dot(normal, V), 0.0, 1.0);
  if (mode == 1) {            // patina: copper, verdigris blooming out of the cavities
    float pt = clamp(pat.b + msk.g * 0.9 - 0.12, 0.0, 1.0);
    pc = mix(pc, uSkB, pt); pm = mix(pm, uSkP.w, pt); pr = mix(pr, uSkP.z, pt);
  } else if (mode == 2) {     // inlay / engraving
    float k = pat.b; pc = mix(pc, uSkB, k); pm = mix(pm, uSkP.w, k); pr = mix(pr, uSkP.z, k);
  } else if (mode == 3) {     // glowing veins / traces
    float k = pat.b; pc = mix(pc, uSkB, k);
    float pulse = 0.62 + 0.38 * sin(uSkTime * 2.3 + pat.g * 9.0);
    pe = uSkEmis * uSkQ.w * k * pulse; pr = mix(pr, 0.5, k);
  } else if (mode == 4) {     // thin-film iridescence
    float h = pat.r * 0.8 + (1.0 - ndv) * 1.1 + uSkTime * 0.03;
    pc = skPal(abs(fract(h) * 2.0 - 1.0)) * (0.75 + 0.35 * pat.b);
  } else if (mode == 5) {     // holographic foil
    float h = (1.0 - ndv) * 1.6 + pat.r * 1.2 + dot(vSkObj, vec3(2.3, 1.7, 3.1));
    vec3 rb = 0.5 + 0.5 * cos(6.2832 * (h + vec3(0.0, 0.33, 0.67)));
    pc = mix(vec3(0.8), rb, 0.75) * (0.9 + 0.2 * pat.b); pr = mix(pr, 0.05, pat.b);
  } else if (mode == 6) {     // opal play-of-colour
    float cell = pat.b;
    float fl = pow(max(0.0, sin(6.2832 * (cell * 2.7 + (1.0 - ndv) * 1.3 + dot(V, vec3(0.9, 0.6, 0.3))))), 6.0);
    vec3 rb = 0.5 + 0.5 * cos(6.2832 * (fract(cell * 1.9 + ndv * 0.4) + vec3(0.0, 0.33, 0.67)));
    pc = mix(skPal(pat.r), rb * 0.9, fl * pat.r); pe = rb * fl * pat.r * 0.25;
  }
  pc *= 1.0 - 0.5 * smoothstep(0.15, 0.75, msk.g) * (0.35 + 0.65 * wearK);
  pr = clamp(pr + wearK * 0.12 + msk.g * 0.15 * wearK, 0.04, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, pc, cover);
  roughnessFactor = mix(roughnessFactor, pr, cover);
  metalnessFactor = mix(metalnessFactor, pm, cover);
  totalEmissiveRadiance += pe * cover;
}
#endif
`;
function makeMat(base, maskKey, fin, wear) {
  const m = base.clone();
  m.name = (base.name || 'gun') + '+' + fin.id;
  const u = {
    uSkPat: { value: patTex(fin.id) }, uSkMask: { value: maskTex(maskKey) },
    uSkPal: { value: fin.pal.map(c => new THREE.Color(c)) },
    uSkB: { value: new THREE.Color(fin.b || '#000000') }, uSkEmis: { value: new THREE.Color(fin.emis || '#000000') },
    uSkP: { value: new THREE.Vector4(fin.rough, fin.metal, fin.bRough ?? 0.5, fin.bMetal ?? 0) },
    uSkQ: { value: new THREE.Vector4(fin.scale, wear, MODES[fin.mode] || 0, fin.emisK || 0) },
    uSkTime: skinTime,
  };
  const uvName = base.map ? 'vMapUv' : null;
  m.defines = Object.assign({}, m.defines, { SKIN_UV: uvName || 'vec2(0.5)' });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkObj = position; vSkNrm = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_MAIN);
  };
  m.customProgramCacheKey = () => 'skin1' + (uvName ? 'uv' : 'nouv');
  m.userData.u = u; m.userData.maskKey = maskKey;
  return m;
}
// paint a gun object (clone from the GLB) with a finish; null finish restores the factory look
export function applySkin(gun, finish, wear = 0.1) {
  gun.traverse(o => {
    if (!o.isMesh) return;
    const base = o.userData.factoryMat || o.material;
    if (!base || !/^gunpbr_/.test(base.name || '')) return;
    o.userData.factoryMat = base;
    if (!finish) { o.material = base; return; }
    const key = base.name.slice(7);
    const ck = base.uuid + '|' + finish.id + '|' + wear.toFixed(2);
    if (!mats.has(ck)) mats.set(ck, makeMat(base, key, finish, wear));
    o.material = mats.get(ck);
  });
  gun.userData.skin = finish ? finish.id : null;
  return gun;
}
export function label(finish, wear) { return finish ? `${finish.name} · ${conditionOf(wear).name}` : 'Factory finish'; }

// ---------------------------------------------------------------- swatches for UI cards (palette applied on the CPU)
const swatches = {};
export function swatch(fin, size = 128) {
  const k = fin.id + size;
  if (swatches[k]) return swatches[k];
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.fillStyle = fin.pal[1]; g.fillRect(0, 0, size, size);
  swatches[k] = c;
  const img = new Image();
  img.onload = () => {
    g.drawImage(img, 0, 0, size, size);
    const d = g.getImageData(0, 0, size, size), px = d.data;
    const pal = fin.pal.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
    const aux = fin.emis || fin.b; const auxc = aux ? [1, 3, 5].map(i => parseInt(aux.slice(i, i + 2), 16)) : null;
    for (let i = 0; i < px.length; i += 4) {
      const t = px[i] / 255 * 3, s = Math.min(2, Math.floor(t)), f = Math.min(1, t - s);
      for (let ch = 0; ch < 3; ch++) {
        let v = pal[s][ch] + (pal[s + 1][ch] - pal[s][ch]) * f;
        if (auxc && fin.mode !== 'patina') v = v + (auxc[ch] - v) * (px[i + 2] / 255);
        else if (auxc) v = v + (auxc[ch] - v) * Math.max(0, px[i + 2] / 255 - 0.2);
        if (fin.mode === 'holo' || fin.mode === 'irid' || fin.mode === 'opal') {
          const hue = (px[i] / 255 + (i / 4 % size) / size * 0.6) % 1;
          const rb = 0.5 + 0.5 * Math.cos(6.2832 * (hue + ch * 0.33));
          v = fin.mode === 'opal' ? v + rb * 255 * 0.5 * (px[i + 2] / 255) * (px[i] / 255) : v * 0.35 + rb * 255 * 0.65;
        }
        px[i + ch] = v;
      }
    }
    g.putImageData(d, 0, 0);
    swatches[k].dispatchEvent && swatches[k].dispatchEvent(new Event('ready'));
  };
  img.src = BASE + fin.id + '.jpg';
  return c;
}
