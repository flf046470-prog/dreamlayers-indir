// Sound effects: real CC0 field recordings for guns/explosions (app/sfx, see SOUND_CREDITS.md), procedural for the rest.
// Positional via simple distance/pan; if a recording has not loaded, the procedural version plays instead.
let ctx = null, master = null, noiseBuf = null, muffle = null, verb = null, verbIn = null, indoorMode = null;
let occluder = null;   // (pos) => true when a wall stands between the listener and pos (set by the game)
export function setOccluder(fn) { occluder = fn; }
export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.6;
    muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; master.connect(muffle); muffle.connect(ctx.destination);
    // shared room/landscape reverb from a generated impulse (stereo decaying noise); every positional sound sends a little to it
    verb = ctx.createConvolver(); verbIn = ctx.createGain(); verbIn.gain.value = 1; verbIn.connect(verb); verb.connect(master);
    buildVerb(wantIndoor);
    loadSamples();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}
function buildVerb(indoor) {
  if (!ctx || indoorMode === indoor) return; indoorMode = indoor;
  const len = Math.floor(ctx.sampleRate * (indoor ? 1.1 : 2.4)), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate, env = Math.pow(1 - i / len, indoor ? 2.6 : 4.2);
      // outdoors: a quiet bed plus a few late slap-backs off distant structures; indoors: dense early reflections
      const slap = !indoor && ((t > 0.11 && t < 0.13) || (t > 0.31 && t < 0.335) || (t > 0.62 && t < 0.65)) ? 2.2 : 1;
      d[i] = (Math.random() * 2 - 1) * env * slap * (indoor ? 0.9 : 0.55);
    }
  }
  verb.buffer = ir;
}
// the map says whether it is roofed (tighter, brighter echo) or open (long slap-back)
let wantIndoor = false;
export function setIndoor(on) { wantIndoor = !!on; buildVerb(wantIndoor); }
let listener = { x: 0, z: 0, yaw: 0 };
export function setListener(x, z, yaw) { listener = { x, z, yaw }; }

function out(pos, vol, wet = 0.12) {
  const g = ctx.createGain();
  let v = vol, pan = 0, d = 0, occ = false;
  if (pos) {
    const dx = pos.x - listener.x, dz = pos.z - listener.z; d = Math.hypot(dx, dz);
    v = vol / (1 + d * 0.12);
    const ang = Math.atan2(dx, -dz) + listener.yaw; pan = Math.max(-1, Math.min(1, Math.sin(ang)));
    occ = d > 2 && occluder ? !!occluder(pos) : false;
    if (occ) v *= 0.55;
  }
  g.gain.value = v;
  let head = g;
  if (pos && (d > 6 || occ)) {   // air absorbs the highs with distance; a wall takes most of them
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(occ ? 700 : 1400, (occ ? 2600 : 18000) / (1 + d * 0.045)); f.Q.value = 0.5;
    f.connect(g); head = f;
  }
  let tail = g;
  if (pos && d > 18) { const dl = ctx.createDelay(1); dl.delayTime.value = Math.min(0.9, d / 343); g.connect(dl); tail = dl; }   // the bang arrives after the flash
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; tail.connect(p); p.connect(master); }
  else tail.connect(master);
  if (verbIn && wet > 0) { const s = ctx.createGain(); s.gain.value = Math.min(0.6, wet * (pos ? 1 + d * 0.035 : 1) * (occ ? 1.4 : 1)); tail.connect(s); s.connect(verbIn); }
  if (head !== g) { head._g = g; return head; }
  return g;
}
function noise(dest, dur, f0, f1, q = 1, type = 'lowpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  const t = ctx.currentTime; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
  const e = ctx.createGain(); e.gain.setValueAtTime(1, t); e.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(e); e.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(dest, type, f0, f1, dur, vol = 1, delay = 0) {
  const o = ctx.createOscillator(); o.type = type;
  const t = ctx.currentTime + delay; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const e = ctx.createGain(); e.gain.setValueAtTime(vol, t); e.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(e); e.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}
const GUN = {pistol: [2600,0.16,0.9,140],
  heavy: [2000,0.2,1,100],
  revolver: [1700,0.3,1.15,80],
  smg: [3200,0.12,0.75,170],
  pdw: [4400,0.07,0.4,230],
  rifle: [2200,0.2,1,110],
  carbine_ak: [1900,0.22,1.05,95],
  bullpup: [2300,0.19,1,105],
  lmg: [2000,0.22,1.05,92],
  dmr: [1700,0.36,1.15,85],
  sniper: [1500,0.55,1.3,70],
  shotgun: [1300,0.34,1.25,66],
  autoshotgun: [1400,0.28,1.15,74],
  sawnoff: [1150,0.4,1.35,58],
  vector: [3500,0.1,0.65,185],
  burst: [2400,0.17,0.95,118],
  boltwood: [1600,0.5,1.25,74],
  drumsmg: [2300,0.15,0.85,118],
  suppressed: [850,0.07,0.32,150],
  pumpbullpup: [1250,0.36,1.25,64],
  battle: [1800,0.24,1.1,90],
  gl40: [520,0.22,0.85,48],
  minigun: [2700,0.06,0.55,132],
  sdpistol: [620,0.05,0.2,170],
  riot: [1250,0.32,1.1,62],
  antimat: [1500,0.34,1.3,60],
  lever: [1800,0.26,1.1,85],
  double: [1500,0.3,1.25,70],
  machinepistol: [3300,0.1,0.75,180],
  stunner: [5200,0.05,0.3,300],
  tranq: [5000,0.05,0.3,260]};
// ---- recorded samples ----
const SAMPLE_SET = { pistol: 4, smg: 3, rifle: 4, sniper: 3, shotgun: 3, suppressed: 1, explosion: 4, ricochet: 1 };
const SAMPLES = {};
function loadSamples() {
  const base = new URL('../sfx/', import.meta.url);
  for (const [cat, n] of Object.entries(SAMPLE_SET)) for (let i = 1; i <= n; i++) {
    fetch(new URL(`${cat}_${i}.mp3`, base)).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
      .then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
      .then(buf => { (SAMPLES[cat] || (SAMPLES[cat] = [])).push(buf); }).catch(() => {});
  }
}
// weapon kind -> [recording set, playback rate (lower = bigger, heavier gun), gain]
const REC = {
  pistol: ['pistol', 1, 1], compact: ['pistol', 1.08, 0.9], machinepistol: ['smg', 1.1, 0.85], magnum: ['pistol', 0.84, 1.2], heavy: ['pistol', 0.8, 1.25], revolver: ['pistol', 0.86, 1.15],
  sdpistol: ['suppressed', 1.15, 0.6], suppressed: ['suppressed', 1, 0.7],
  smg: ['smg', 1, 0.9], pdw: ['smg', 1.08, 0.85], vector: ['smg', 1.05, 0.85], drumsmg: ['smg', 0.92, 0.95],
  rifle: ['rifle', 1, 1], carbine_ak: ['rifle', 0.92, 1.05], sbr: ['rifle', 1.05, 0.95], bullpup: ['rifle', 1.02, 1], burst: ['rifle', 1.03, 1], battle: ['rifle', 0.88, 1.1],
  lever: ['rifle', 0.9, 1.05], lmg: ['rifle', 0.9, 1.05], beltmg: ['rifle', 0.86, 1.1], minigun: ['rifle', 1.12, 0.8],
  dmr: ['sniper', 1.1, 1], boltwood: ['sniper', 1.02, 1.1], scout: ['sniper', 1.08, 1], sniper: ['sniper', 1, 1.2], antimat: ['sniper', 0.8, 1.4],
  shotgun: ['shotgun', 1, 1.15], sawnoff: ['shotgun', 0.92, 1.25], double: ['shotgun', 0.95, 1.2], riot: ['shotgun', 1.02, 1.1], pumpbullpup: ['shotgun', 1.03, 1.1],
  autoshotgun: ['shotgun', 1.06, 1.05], drumshotgun: ['shotgun', 1.06, 1.05],
};
function playRec(cat, dest, rate = 1, gain = 1, delay = 0) {
  const set = SAMPLES[cat]; if (!set || !set.length) return false;
  const src = ctx.createBufferSource(); src.buffer = set[(Math.random() * set.length) | 0];
  src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
  const g = ctx.createGain(); g.gain.value = gain; src.connect(g); g.connect(dest); src.start(ctx.currentTime + delay); return true;
}
export function audioCtx() { return ctx ? { ctx, master } : null; }
export function sampleCount() { return Object.values(SAMPLES).reduce((s, a) => s + a.length, 0); }
export const sfx = {
  shot(kind, pos) {
    if (!ctx) return;
    if (kind === 'flamer') { const o = out(pos, 0.55); noise(o, 0.2, 700, 380, 0.6); noise(o, 0.16, 2600, 1400, 1.4, 'bandpass'); return; }
    if (kind === 'railgun') { const o = out(pos, 1.05); tone(o, 'sawtooth', 2600, 180, 0.32, 0.5); noise(o, 0.09, 9000, 2500, 0.7, 'highpass'); tone(o, 'sine', 90, 30, 0.5, 0.9); return; }
    if (kind === 'crossbow') { const o = out(pos, 0.5); tone(o, 'triangle', 220, 150, 0.12, 0.6); noise(o, 0.05, 2200, 900, 2, 'bandpass'); return; }
    if (kind === 'rocket') { const o = out(pos, 1.1); noise(o, 0.6, 1800, 150, 0.6); noise(o, 1.2, 900, 300, 1.2, 'bandpass'); tone(o, 'sine', 60, 30, 0.5, 1); return; }
    if (kind === 'laser') { const o = out(pos, 0.32); tone(o, 'sawtooth', 2100, 900, 0.06, 0.35); tone(o, 'sine', 140, 120, 0.06, 0.3); return; }
    if (kind === 'nailer') { const o = out(pos, 0.42); tone(o, 'square', 1500, 600, 0.035, 0.45); noise(o, 0.05, 5200, 2200, 1.6, 'bandpass'); tone(o, 'sine', 180, 90, 0.05, 0.5); return; }
    if (kind === 'harpoon') { const o = out(pos, 0.7); noise(o, 0.22, 2600, 380, 0.5); tone(o, 'triangle', 170, 70, 0.2, 0.8); noise(o, 0.08, 7000, 3000, 2, 'highpass'); return; }
    if (kind === 'arccutter') { const o = out(pos, 0.3); noise(o, 0.07, 6500, 3800, 3, 'bandpass'); tone(o, 'sawtooth', 100, 96, 0.07, 0.35); return; }
    if (kind === 'axe') { const o = out(pos, 0.38); noise(o, 0.16, 900, 2600, 0.8, 'bandpass'); return; }
    const [f, d, v, low] = GUN[kind] || GUN.rifle, quiet = kind === 'suppressed' || kind === 'sdpistol';
    const rec = REC[kind];
    if (rec && SAMPLES[rec[0]]) {   // the real recording, plus a little synthetic low end for weight
      const o = out(pos, v, quiet ? 0.05 : 0.3);
      playRec(rec[0], o, rec[1], 0.95 * rec[2]);
      if (!quiet) tone(o, 'sine', low, 40, d * 0.8, 0.45);
      if (!pos) tone(o, 'square', 1900 + Math.random() * 300, 1500, 0.014, 0.18, 0.03);
      return;
    }
    const o = out(pos, v, quiet ? 0.05 : 0.3);
    noise(o, d, f, 200, 0.7); tone(o, 'sine', low, 40, d * 0.9, 0.9);                          // body + low thump
    if (!quiet) { noise(o, 0.025, 9000, 5000, 0.9, 'highpass'); noise(o, 0.5 + d, 520, 90, 0.4); }   // supersonic crack + muzzle-blast rumble
    if (!pos) tone(o, 'square', 1900 + Math.random() * 300, 1500, 0.014, 0.18, 0.03);          // the action cycling, close to the ear
  },
  // a round passing close: sonic crack then a falling hiss, from the side it went by
  whiz(pos, k = 1) { if (!ctx) return; const o = out(pos, 0.55 * k, 0.05); noise(o, 0.018, 8000, 6000, 1, 'highpass'); noise(o, 0.16, 5200, 1300, 2.2, 'bandpass'); },
  // bullet impacts by surface
  impact(surf, pos) {
    if (!ctx) return; const o = out(pos, 0.42, 0.18), r = 0.9 + Math.random() * 0.25;
    if (surf === 'metal' && Math.random() < 0.3 && playRec('ricochet', o, 0.9 + Math.random() * 0.3, 0.55)) return;
    if (surf === 'metal') { tone(o, 'triangle', 2600 * r, 2100 * r, 0.16, 0.35); tone(o, 'sine', 4300 * r, 3900 * r, 0.12, 0.2); noise(o, 0.04, 6500, 3000, 1.4, 'bandpass'); }
    else if (surf === 'wood') { noise(o, 0.09, 1300 * r, 300, 1.2); tone(o, 'triangle', 240 * r, 160, 0.06, 0.4); noise(o, 0.03, 3800, 2200, 2, 'bandpass'); }
    else if (surf === 'glass') { for (let i = 0; i < 4; i++) tone(o, 'sine', 3000 + Math.random() * 3500, 2500, 0.12, 0.18, i * 0.03); noise(o, 0.15, 7000, 3000, 1, 'highpass'); }
    else if (surf === 'dirt') { noise(o, 0.12, 700 * r, 150, 0.8); }
    else { noise(o, 0.07, 2400 * r, 700, 1.6, 'bandpass'); noise(o, 0.12, 900, 200, 0.7); }   // concrete / stone
  },
  // body hit (flesh thwack) and plate hit (armour clank), heard at the victim
  flesh(pos) { if (!ctx) return; const o = out(pos, 0.5, 0.04); noise(o, 0.06, 1100, 250, 1.4); tone(o, 'sine', 160, 70, 0.07, 0.6); },
  plate(pos) { if (!ctx) return; const o = out(pos, 0.45, 0.06); tone(o, 'square', 1250, 900, 0.05, 0.3); noise(o, 0.05, 3200, 1600, 2, 'bandpass'); },
  // spent brass landing (tinkle) or a shotgun hull (dull tap)
  brass(pos, hull) { if (!ctx) return; const o = out(pos, hull ? 0.12 : 0.1, 0.05); if (hull) noise(o, 0.05, 900, 300, 1.5); else { const f = 5200 + Math.random() * 1600; tone(o, 'sine', f, f * 0.95, 0.07, 0.4); tone(o, 'sine', f * 1.31, f * 1.25, 0.05, 0.25, 0.06); } },
  // reload in stages, spread over the weapon's reload time: mag out, mag in, charging handle / slide
  reload(dur = 1.6, kind = 'mag') {
    if (!ctx) return; const o = out(null, 0.42, 0.04), T = Math.max(0.6, dur);
    if (kind === 'tube') { for (let i = 0; i < 3; i++) { noise(o, 0.05, 2600, 1200, 3, 'bandpass'); tone(o, 'square', 700, 500, 0.03, 0.25, 0.01); } return; }
    noise(o, 0.05, 2800, 1300, 3, 'bandpass'); tone(o, 'square', 900, 600, 0.02, 0.3);                              // release + mag out
    setTimeout(() => { if (!ctx) return; const p = out(null, 0.45, 0.04); noise(p, 0.04, 1800, 900, 2.5, 'bandpass'); tone(p, 'square', 600, 420, 0.03, 0.45); }, T * 550);   // mag seated
    setTimeout(() => { if (!ctx) return; const p = out(null, 0.42, 0.04); noise(p, 0.09, 3600, 1200, 2, 'bandpass'); tone(p, 'square', 1500, 1100, 0.02, 0.35, 0.07); }, T * 850);   // bolt forward
  },
  heartbeat(k = 1) { if (!ctx) return; const o = out(null, 0.5 * k, 0); tone(o, 'sine', 62, 40, 0.11, 0.9); tone(o, 'sine', 58, 38, 0.12, 0.7, 0.2); },
  breath(k = 1) { if (!ctx) return; const o = out(null, 0.14 * k, 0); noise(o, 0.55, 1100, 500, 1.2, 'bandpass'); },
  // a blast close by: ringing ears and muffled world, fading back over a few seconds
  deafen(k) {
    if (!ctx || k <= 0.05) return; const t = ctx.currentTime;
    muffle.frequency.cancelScheduledValues(t); muffle.frequency.setValueAtTime(Math.max(350, 4000 * (1 - k)), t); muffle.frequency.exponentialRampToValueAtTime(20000, t + 1.2 + 3 * k);
    const r = ctx.createGain(); r.connect(ctx.destination); tone(r, 'sine', 3900, 3800, 1 + 3 * k, 0.05 * k);
  },
  defuse() { if (!ctx) return; const o = out(null, 0.5); [1320, 990, 660].forEach((f, i) => tone(o, 'square', f, f, 0.09, 0.4, i * 0.1)); },
  overheat() { if (!ctx) return; const o = out(null, 0.45); noise(o, 0.6, 5000, 900, 1.2, 'bandpass'); tone(o, 'square', 420, 300, 0.25, 0.3); },
  spin(pos, k) { if (!ctx) return; tone(out(pos, 0.12 * k), 'sawtooth', 120 + 260 * k, 120 + 260 * k, 0.09, 0.4); },
  drone(pos) { if (!ctx) return; const o = out(pos, 0.09); tone(o, 'sawtooth', 236, 244, 0.13, 0.3); tone(o, 'square', 472, 480, 0.13, 0.15); },
  hit(pos) { if (!ctx) return; const o = out(pos, 0.5); tone(o, 'square', 900, 300, 0.06, 0.4); },
  headshot() { if (!ctx) return; const o = out(null, 0.5); tone(o, 'triangle', 1800, 1200, 0.12, 0.6); noise(o, 0.08, 6000, 2000, 2, 'bandpass'); },
  hurt() { if (!ctx) return; const o = out(null, 0.7); noise(o, 0.2, 800, 100, 1); tone(o, 'sine', 120, 50, 0.25, 0.8); },
  step(pos, surf = 'concrete', k = 1) {
    if (!ctx) return; const o = out(pos, 0.2 * k, 0.06), r = 0.85 + Math.random() * 0.3;
    if (surf === 'metal') { noise(o, 0.05, 1800 * r, 600, 2, 'bandpass'); tone(o, 'triangle', 420 * r, 300, 0.07, 0.35); tone(o, 'triangle', 380 * r, 280, 0.05, 0.2, 0.09); }
    else if (surf === 'wood') { tone(o, 'triangle', 190 * r, 120, 0.06, 0.5); noise(o, 0.05, 1200, 400, 1.4); }
    else if (surf === 'snow' || surf === 'dirt') { noise(o, 0.14, 1400 * r, 300, 0.6); }
    else { noise(o, 0.06, 1100 * r, 250, 1.1); noise(o, 0.05, 2600 * r, 1200, 1.8, 'bandpass'); }
  },
  empty() { if (!ctx) return; tone(out(null, 0.3), 'square', 2400, 2000, 0.03, 0.3); },
  beep(pos) { if (!ctx) return; tone(out(pos, 0.6), 'square', 1650, 1600, 0.09, 0.5); },
  buy() { if (!ctx) return; const o = out(null, 0.4); tone(o, 'triangle', 660, 660, 0.08, 0.5); tone(o, 'triangle', 990, 990, 0.12, 0.5, 0.07); },
  plant() { if (!ctx) return; const o = out(null, 0.6); [0, 0.12, 0.24].forEach(d => tone(o, 'square', 880, 870, 0.08, 0.5, d)); },
  boom(pos) { if (!ctx) return; const o = out(pos, 2.2); if (playRec('explosion', o, 0.85, 0.9)) { tone(o, 'sine', 60, 25, 1.6, 1.0); return; } noise(o, 2.2, 1200, 40, 0.6); tone(o, 'sine', 70, 25, 1.8, 1.4); },
  frag(pos) { if (!ctx) return; const o = out(pos, 1.6); if (playRec('explosion', o, 1, 0.85)) { tone(o, 'sine', 90, 30, 0.8, 0.9); return; } noise(o, 1.1, 2400, 60, 0.7); tone(o, 'sine', 90, 30, 0.9, 1.3); noise(o, 0.05, 6000, 3000, 1, 'highpass'); },
  flash(pos) { if (!ctx) return; const o = out(pos, 1.3); noise(o, 0.35, 7000, 900, 0.8, 'highpass'); tone(o, 'sine', 3800, 3600, 1.6, 0.25, 0.05); },
  smoke(pos) { if (!ctx) return; const o = out(pos, 0.7); noise(o, 0.12, 1500, 600, 1); noise(o, 2.4, 3200, 1800, 0.6, 'bandpass'); },
  roundWin() { if (!ctx) return; const o = out(null, 0.5); [523, 659, 784].forEach((f, i) => tone(o, 'triangle', f, f, 0.35, 0.5, i * 0.12)); },
  roundLose() { if (!ctx) return; const o = out(null, 0.5); [392, 330, 262].forEach((f, i) => tone(o, 'triangle', f, f * 0.98, 0.4, 0.5, i * 0.14)); },
  engine(pos, k) { if (!ctx) return; const o = out(pos, 0.16 * Math.min(1, k)); tone(o, 'sawtooth', 48 + 14 * k, 50 + 14 * k, 0.13, 0.5); noise(o, 0.12, 300, 200, 0.8); },
  checkpoint() { if (!ctx) return; const o = out(null, 0.55); [784, 988, 1175].forEach((f, i) => tone(o, 'triangle', f, f, 0.16, 0.5, i * 0.09)); },
  thunk(pos) { if (!ctx) return; const o = out(pos, 0.35); tone(o, 'square', 320, 140, 0.05, 0.5); noise(o, 0.04, 1500, 600, 1.5, 'bandpass'); },
  splash(pos, k = 1) { if (!ctx) return; const o = out(pos, 0.22 * k); noise(o, 0.18, 1800, 500, 0.7); noise(o, 0.1, 4200, 2400, 1.2, 'bandpass'); },
  tide() { if (!ctx) return; const o = out(null, 0.7); tone(o, 'sawtooth', 110, 104, 1.6, 0.35); tone(o, 'sawtooth', 138, 131, 1.6, 0.25); noise(o, 2.4, 600, 200, 0.6); },
  molotov(pos) { if (!ctx) return; const o = out(pos, 1.0); noise(o, 0.18, 7000, 2500, 2.2, 'bandpass'); noise(o, 0.9, 900, 200, 0.6); tone(o, 'sine', 70, 40, 0.6, 0.7); },
  fire(pos, k = 1) { if (!ctx) return; const o = out(pos, 0.16 * k); noise(o, 0.35, 900, 500, 0.5); noise(o, 0.12, 3200, 2000, 1.6, 'bandpass'); },
  extinguish(pos) { if (!ctx) return; const o = out(pos, 0.6); noise(o, 0.9, 5200, 1400, 0.9, 'highpass'); },
  ding() { if (!ctx) return; const o = out(null, 0.45); tone(o, 'triangle', 3200, 3100, 0.18, 0.5); tone(o, 'sine', 5400, 5200, 0.12, 0.3); },
  kit() { if (!ctx) return; const o = out(null, 0.4); noise(o, 0.08, 2600, 1800, 3, 'bandpass'); tone(o, 'triangle', 880, 1320, 0.1, 0.4, 0.06); },
  ptt(on) { if (!ctx) return; tone(out(null, 0.25), 'sine', on ? 900 : 600, on ? 1200 : 450, 0.06, 0.4); },
  gasp() { if (!ctx) return; const o = out(null, 0.5); noise(o, 0.35, 1200, 300, 1.4, 'bandpass'); tone(o, 'sine', 220, 120, 0.3, 0.3); },
  click() { if (!ctx) return; tone(out(null, 0.3), 'square', 1200, 1100, 0.025, 0.4); },
};
