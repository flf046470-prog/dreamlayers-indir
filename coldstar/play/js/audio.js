// COLDSTAR sound: everything is synthesised (no audio files). 3D sources use HRTF panners, a generated
// impulse response gives the tunnels their echo, and sources behind rock are muffled by a low-pass.
let ctx = null, master = null, sfxBus = null, musicBus = null, rev = null, revIn = null, noiseBuf = null, brownBuf = null;
let occlusion = () => 1;
const L = { x: 0, y: 1.6, z: 0 };
export function audioCtx() { return ctx ? { ctx, master } : null; }
export function setOcclusion(fn) { occlusion = fn; }
export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    master.connect(comp); comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
    const n = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    brownBuf = ctx.createBuffer(1, n, ctx.sampleRate); const b = brownBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    // tunnel echo: long dark tail with early slap-backs off the rock
    const len = Math.floor(ctx.sampleRate * 3.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const o = ir.getChannelData(c); let lp = 0;
      for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; lp += (Math.random() * 2 - 1 - lp) * (0.18 + 0.5 * Math.exp(-t * 3)); o[i] = lp * Math.pow(1 - i / len, 2.4) * Math.exp(-t * 1.2); }
      for (const [t, g] of [[0.031, 0.5], [0.058, 0.35], [0.093, 0.28], [0.141, 0.2]]) { const k = Math.floor((t + c * 0.004) * ctx.sampleRate); o[k] += g; }
    }
    rev = ctx.createConvolver(); rev.buffer = ir; revIn = ctx.createGain(); revIn.gain.value = 0.55; revIn.connect(rev); rev.connect(master);
  } catch (e) { ctx = null; }
}
// listener follows the head: position + forward/up vectors
export function setListener(x, y, z, fx, fy, fz, ux = 0, uy = 1, uz = 0) {
  L.x = x; L.y = y; L.z = z;
  if (!ctx) return;
  const l = ctx.listener, t = ctx.currentTime;
  if (l.positionX) {
    l.positionX.setTargetAtTime(x, t, 0.02); l.positionY.setTargetAtTime(y, t, 0.02); l.positionZ.setTargetAtTime(z, t, 0.02);
    l.forwardX.setTargetAtTime(fx, t, 0.02); l.forwardY.setTargetAtTime(fy, t, 0.02); l.forwardZ.setTargetAtTime(fz, t, 0.02);
    l.upX.setTargetAtTime(ux, t, 0.02); l.upY.setTargetAtTime(uy, t, 0.02); l.upZ.setTargetAtTime(uz, t, 0.02);
  } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, ux, uy, uz); }
}
// a 3D output: HRTF panner (+ muffling behind rock) and a send into the tunnel echo
function out3(x, y, z, vol = 1, wet = 0.5) {
  const g = ctx.createGain(); g.gain.value = vol;
  const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.4; p.rolloffFactor = 1.1; p.maxDistance = 80;
  if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
  const occ = occlusion(x, z);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600 + 17000 * occ * occ; lp.Q.value = 0.5;
  g.connect(lp); lp.connect(p); p.connect(sfxBus);
  const d = Math.hypot(x - L.x, z - L.z);
  const s = ctx.createGain(); s.gain.value = wet * Math.min(1, 0.25 + d / 18) * vol * (occ < 0.5 ? 1.4 : 1); g.connect(s); s.connect(revIn);
  return g;
}
function out2(vol = 1, wet = 0.15) {
  const g = ctx.createGain(); g.gain.value = vol; g.connect(sfxBus);
  if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s); s.connect(revIn); }
  return g;
}
function env(g, t, a, peak, dcy, end = 0.0001) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + dcy); }
function noise(dest, dur, f0, f1, q = 1, type = 'bandpass', vol = 1, delay = 0, a = 0.004, buf = noiseBuf) {
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const e = ctx.createGain(); env(e, t, a, vol, dur);
  s.connect(f); f.connect(e); e.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
  return f;
}
function tone(dest, type, f0, f1, dur, vol = 1, delay = 0, a = 0.005) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t + dur);
  const e = ctx.createGain(); env(e, t, a, vol, dur);
  o.connect(e); e.connect(dest); o.start(t); o.stop(t + a + dur + 0.05);
  return o;
}
let curve = null;
function shaper(amount = 30) {
  if (!curve) { curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = (1 + amount) * x / (1 + amount * Math.abs(x)); } }
  const w = ctx.createWaveShaper(); w.curve = curve; w.oversample = '2x'; return w;
}
// a throat: sawtooth through two vocal formants, pitch glide by keyframes [[t, hz], ...]
function voice(dest, keys, dur, vol, formants = [[520, 6], [1250, 8]], rough = 0.35) {
  const t = ctx.currentTime, o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(keys[0][1], t); for (const [k, f] of keys.slice(1)) o.frequency.linearRampToValueAtTime(f, t + k);
  const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 7 + Math.random() * 6; vg.gain.value = keys[0][1] * 0.03; vib.connect(vg); vg.connect(o.frequency);
  const sh = shaper(rough * 60), e = ctx.createGain(); env(e, t, 0.06, vol, dur);
  o.connect(sh);
  for (const [f, q] of formants) { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; sh.connect(bp); bp.connect(e); }
  e.connect(dest); o.start(t); vib.start(t); o.stop(t + dur + 0.2); vib.stop(t + dur + 0.2);
}

// ---------- loops (ambience, drone, hum, flare hiss, winding gear, heartbeat) ----------
const loops = {};
function loopNoise(name, buf, type, f, q, vol, dest) {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(dest); s.start();
  loops[name] = { g, fl, s, vol }; return loops[name];
}
function setLoop(name, v, tc = 0.4) { const l = loops[name]; if (l) l.g.gain.setTargetAtTime(v, ctx.currentTime, tc); }
export function startAmbience() {
  if (!ctx || loops.rumble) return;
  loopNoise('rumble', brownBuf, 'lowpass', 140, 0.7, 0, master);              // low room tone
  loopNoise('wind', noiseBuf, 'bandpass', 520, 0.45, 0, master);              // wind in the pines (outdoors)
  loopNoise('air', noiseBuf, 'bandpass', 420, 0.6, 0, master);                 // ventilation when the fans run
  loopNoise('gas', brownBuf, 'lowpass', 300, 1.2, 0, master);                  // ringing ears in blackdamp
  // low drone: two detuned sines + a sub, very quiet, swells with the menace
  const dg = ctx.createGain(); dg.gain.value = 0; dg.connect(musicBus);
  for (const [f, v] of [[36.7, 0.5], [55.0, 0.32], [55.6, 0.3], [82.8, 0.12]]) { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = v; o.connect(g); g.connect(dg); o.start(); }
  loops.drone = { g: dg };
  // dissonant cluster for the chase (detuned saws through a slow low-pass)
  const cg = ctx.createGain(); cg.gain.value = 0; const cl = ctx.createBiquadFilter(); cl.type = 'lowpass'; cl.frequency.value = 500; cl.Q.value = 2; cl.connect(cg); cg.connect(musicBus);
  for (const f of [110, 116.5, 155.6, 164.8, 233]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 18; const g = ctx.createGain(); g.gain.value = 0.06; o.connect(g); g.connect(cl); o.start(); }
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.21; lg.gain.value = 260; lfo.connect(lg); lg.connect(cl.frequency); lfo.start();
  loops.cluster = { g: cg };
  // mains hum (50 Hz and its harmonics) when the power is on
  const hg = ctx.createGain(); hg.gain.value = 0; hg.connect(master);
  for (const [f, v] of [[50, 0.5], [100, 0.35], [150, 0.18], [250, 0.08]]) { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = v; o.connect(g); g.connect(hg); o.start(); }
  loops.hum = { g: hg };
  setLoop('rumble', 0.12, 2);
}
// continuous mix driven by the game every frame
export function mix(s) {
  if (!ctx || !loops.rumble) return;
  setLoop('drone', 0.05 + 0.32 * s.menace, 1.2);
  setLoop('cluster', s.chase ? 0.9 : s.menace > 0.7 ? 0.25 : 0, s.chase ? 0.25 : 2.5);
  setLoop('hum', 0.035 * s.power, 0.3);
  setLoop('air', 0.12 * s.fans, 1.5);
  setLoop('wind', 0.12 * (s.outdoor || 0), 0.8);
  if (loops.wind) loops.wind.fl.frequency.setTargetAtTime(420 + 260 * Math.sin(ctx.currentTime * 0.13) + 120 * Math.sin(ctx.currentTime * 0.71), ctx.currentTime, 0.8);
  setLoop('gas', s.gas * 0.5, 0.6);
  if (loops.gas) loops.gas.fl.frequency.setTargetAtTime(220 + s.gas * 600, ctx.currentTime, 0.5);
  musicBus.gain.setTargetAtTime(s.muted ? 0 : 0.55, ctx.currentTime, 0.3);
}
// heartbeat: rate in bpm, volume 0..1 (called by the game when it changes)
let hbT = 0;
export function heartbeat(dt, bpm, vol) {
  if (!ctx || vol < 0.02) { hbT = 0; return; }
  hbT -= dt;
  if (hbT <= 0) {
    hbT = 60 / bpm;
    const o = out2(vol, 0);
    tone(o, 'sine', 62, 40, 0.13, 0.9); tone(o, 'sine', 56, 36, 0.12, 0.6, 0.16);
  }
}
let brT = 0;
export function breathing(dt, k) {   // the player's own breath: k 0 (calm) .. 1 (exhausted / no oxygen)
  if (!ctx || k < 0.15) { brT = 0; return; }
  brT -= dt;
  if (brT <= 0) {
    const per = 2.2 - k * 1.3; brT = per;
    const o = out2(0.1 + k * 0.28, 0.05);
    noise(o, per * 0.35, 900, 600, 0.8, 'bandpass', 0.8, 0, 0.12);
    noise(o, per * 0.42, 700, 380, 0.8, 'bandpass', 0.6, per * 0.45, 0.08);
  }
}

// ---------- one-shots ----------
const handles = {};
export const sfx = {
  step(x, y, z, k = 0.5, surface = 'gravel') {
    if (!ctx) return;
    const o = out3(x, y, z, 0.12 + 0.3 * k, 0.25);
    if (surface === 'water') { noise(o, 0.18, 1400, 500, 1.2, 'bandpass', 0.9); noise(o, 0.1, 3200, 1800, 2, 'bandpass', 0.4, 0.04); return; }
    if (surface === 'plank') { tone(o, 'triangle', 190, 110, 0.07, 0.5); noise(o, 0.06, 900, 400, 1, 'bandpass', 0.5); return; }
    noise(o, 0.07, 2600, 1100, 0.9, 'bandpass', 0.9); noise(o, 0.09, 1600, 700, 1, 'bandpass', 0.7, 0.03); noise(o, 0.05, 260, 120, 0.7, 'lowpass', 0.9);
  },
  creature(kind, x, y, z, k = 0.5) {
    if (!ctx) return;
    if (kind === 'step') { const o = out3(x, y, z, 0.35 + 0.35 * k, 0.4); noise(o, 0.12, 320, 90, 0.8, 'lowpass', 1); noise(o, 0.22, 1800, 700, 1.5, 'bandpass', 0.25, 0.04); return; }
    if (kind === 'click') {   // the knocking: a rattle of dry clicks in the throat
      const o = out3(x, y, z, 0.7, 0.6), n = 5 + Math.floor(Math.random() * 7); let t = 0;
      for (let i = 0; i < n; i++) { t += 0.022 + Math.random() * 0.035; noise(o, 0.012, 3200 + Math.random() * 1600, 1800, 6, 'bandpass', 1, t, 0.001); }
      tone(o, 'square', 140, 120, 0.05, 0.08, 0.01);
      return;
    }
    if (kind === 'growl') {
      const o = out3(x, y, z, 0.85, 0.55), f = 68 + Math.random() * 22, d = 1.1 + Math.random() * 0.8;
      voice(o, [[0, f], [d * 0.4, f * 1.18], [d, f * 0.9]], d, 0.9, [[380, 5], [900, 7]], 0.6);
      noise(o, d, 700, 300, 1.4, 'bandpass', 0.35, 0, 0.15, brownBuf);
      return;
    }
    if (kind === 'howl') {
      const o = out3(x, y, z, 1.3, 0.9);
      voice(o, [[0, 260], [0.5, 470], [1.4, 520], [2.6, 210]], 2.7, 0.9, [[700, 6], [1600, 9], [2600, 12]], 0.45);
      voice(o, [[0, 251], [0.6, 455], [1.5, 540], [2.6, 199]], 2.7, 0.55, [[650, 6], [2100, 9]], 0.7);
      noise(o, 2.4, 2400, 900, 1.2, 'bandpass', 0.4, 0, 0.3);
      return;
    }
    if (kind === 'screech') {
      const o = out3(x, y, z, 1.25, 0.7);
      voice(o, [[0, 640], [0.15, 1080], [0.8, 560]], 0.9, 1, [[1100, 5], [2400, 8], [3500, 10]], 0.9);
      noise(o, 0.8, 5200, 1500, 0.9, 'highpass', 0.5, 0, 0.02);
      return;
    }
    if (kind === 'scare') {   // right in the face: screech + impact
      const o = out2(1.2, 0.3);
      voice(o, [[0, 720], [0.12, 1240], [0.7, 520]], 0.9, 1, [[1200, 4], [2600, 7], [3800, 10]], 1);
      noise(o, 0.5, 6000, 1200, 0.7, 'highpass', 0.8); tone(o, 'sine', 90, 30, 0.6, 1.1); noise(o, 0.25, 500, 80, 0.8, 'lowpass', 1);
      return;
    }
    if (kind === 'breath') { const o = out3(x, y, z, 0.5, 0.4); noise(o, 0.9, 500, 260, 1.2, 'bandpass', 0.8, 0, 0.3, brownBuf); noise(o, 1.0, 380, 200, 1.2, 'bandpass', 0.6, 1.0, 0.25, brownBuf); }
    if (kind === 'tap') {    // pick on rock, far off: three and a pause
      const o = out3(x, y, z, 0.5, 0.95);
      [0, 0.32, 0.64].forEach(t => { tone(o, 'triangle', 1900, 1500, 0.05, 0.6, t); noise(o, 0.06, 3000, 1200, 3, 'bandpass', 0.6, t); });
    }
  },
  door(kind, x, y, z) {
    if (!ctx) return;
    const o = out3(x, y, z, 0.8, 0.6);
    if (kind === 'creak') { const f = noise(o, 1.1, 420, 760, 18, 'bandpass', 0.9, 0, 0.08); f.Q.value = 22; tone(o, 'sawtooth', 95, 120, 1.0, 0.05); }
    else if (kind === 'shut') { noise(o, 0.3, 300, 80, 0.7, 'lowpass', 1); [210, 377, 623].forEach(f => tone(o, 'sine', f, f * 0.98, 0.7, 0.12)); }
    else if (kind === 'rattle') { for (let i = 0; i < 3; i++) { noise(o, 0.06, 2200, 900, 2, 'bandpass', 0.8, i * 0.09); tone(o, 'square', 140, 120, 0.05, 0.15, i * 0.09); } }
    else if (kind === 'bang') { noise(o, 0.35, 500, 60, 0.6, 'lowpass', 1.3); [180, 333, 512, 790].forEach(f => tone(o, 'sine', f, f * 0.97, 1.0, 0.15)); noise(o, 0.08, 3000, 900, 1, 'bandpass', 0.6); }
  },
  bell(x, y, z) {   // the shaft signal: three long rings
    if (!ctx) return;
    const o = out3(x, y, z, 1.1, 0.9);
    for (let r = 0; r < 3; r++) for (const [m, v] of [[1, 0.6], [2.76, 0.35], [5.4, 0.2], [8.93, 0.1]]) tone(o, 'sine', 640 * m, 640 * m * 0.995, 1.6, v, r * 0.9, 0.002);
    for (let r = 0; r < 3; r++) noise(o, 0.5, 4000, 2500, 3, 'bandpass', 0.15, r * 0.9);
  },
  breaker() {
    if (!ctx) return;
    const o = out2(1.1, 0.5);
    noise(o, 0.25, 900, 80, 0.6, 'lowpass', 1.4); tone(o, 'square', 70, 40, 0.3, 0.4);
    noise(o, 0.05, 6000, 3000, 1, 'highpass', 0.8, 0.01);   // arc
    tone(o, 'sawtooth', 50, 50, 2.5, 0.12, 0.2, 1.2);       // transformers energise
  },
  flicker() { if (!ctx) return; const o = out2(0.25, 0.1); noise(o, 0.04, 5000, 3000, 2, 'bandpass', 1); tone(o, 'square', 100, 100, 0.06, 0.2); },
  fuse() { if (!ctx) return; const o = out2(0.6, 0.2); tone(o, 'triangle', 820, 600, 0.06, 0.5); noise(o, 0.08, 1500, 500, 2, 'bandpass', 0.8, 0.04); tone(o, 'sine', 180, 120, 0.12, 0.6, 0.05); },
  pickup() { if (!ctx) return; const o = out2(0.4, 0.1); noise(o, 0.07, 2400, 1200, 1.5, 'bandpass', 0.8); tone(o, 'triangle', 520, 700, 0.06, 0.3, 0.03); },
  paper() { if (!ctx) return; const o = out2(0.45, 0.05); for (let i = 0; i < 4; i++) noise(o, 0.07, 4500, 2500, 0.8, 'bandpass', 0.6, i * 0.06 + Math.random() * 0.03); },
  lamp(on) { if (!ctx) return; const o = out2(0.35, 0.05); tone(o, 'square', on ? 2400 : 1900, 1600, 0.012, 0.6); noise(o, 0.02, 3000, 2000, 2, 'bandpass', 0.5); },
  battery() { if (!ctx) return; const o = out2(0.5, 0.1); noise(o, 0.05, 2200, 1400, 2, 'bandpass', 0.8); noise(o, 0.05, 1800, 1100, 2, 'bandpass', 0.8, 0.22); tone(o, 'square', 1500, 1500, 0.02, 0.3, 0.3); },
  medkit() { if (!ctx) return; const o = out2(0.5, 0.1); noise(o, 0.4, 3000, 1500, 0.8, 'bandpass', 0.6); tone(o, 'sine', 330, 440, 0.4, 0.2, 0.2); },
  hurt() { if (!ctx) return; const o = out2(0.9, 0.2); noise(o, 0.3, 700, 90, 0.8, 'lowpass', 1.2); tone(o, 'sine', 110, 40, 0.5, 0.9); noise(o, 0.15, 2500, 900, 1, 'bandpass', 0.5, 0.05); },
  thud() { if (!ctx) return; const o = out2(0.8, 0.3); noise(o, 0.4, 400, 60, 0.7, 'lowpass', 1.2); tone(o, 'sine', 70, 30, 0.6, 0.8); },
  ui() { if (!ctx) return; tone(out2(0.25, 0), 'triangle', 900, 900, 0.04, 0.5); },
  sting(kind = 'spotted') {   // music stingers
    if (!ctx) return;
    const o = ctx.createGain(); o.gain.value = 1; o.connect(musicBus); const s = ctx.createGain(); s.gain.value = 0.5; o.connect(s); s.connect(revIn);
    if (kind === 'spotted') { [146.8, 155.6, 207.7, 220].forEach((f, i) => { tone(o, 'sawtooth', f, f * 0.99, 1.6, 0.12, i * 0.015, 0.01); }); noise(o, 1.4, 1800, 300, 0.8, 'bandpass', 0.35); tone(o, 'sine', 55, 40, 1.4, 0.8); }
    else if (kind === 'found') { [392, 494, 587].forEach((f, i) => tone(o, 'sine', f, f, 1.3, 0.12, i * 0.12, 0.02)); }
    else if (kind === 'power') { [110, 220, 330, 440].forEach((f, i) => tone(o, 'sawtooth', f * 0.5, f, 2.2, 0.05, i * 0.08, 0.6)); }
    else if (kind === 'escape') { [220, 277, 330, 440].forEach((f, i) => tone(o, 'sine', f, f, 3.5, 0.14, i * 0.25, 0.3)); }
    else if (kind === 'death') { tone(o, 'sawtooth', 110, 36, 3.5, 0.25, 0, 0.02); noise(o, 3.0, 600, 60, 0.7, 'lowpass', 0.5); }
  },

  // ---------- the station's security hardware ----------
  siren(x, y, z, on) {   // two-tone station siren (a handle: started and stopped by the game)
    if (!ctx) return;
    let h = handles.siren;
    if (!on) { if (h) { h.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4); h.o.stop(ctx.currentTime + 2); h.lfo.stop(ctx.currentTime + 2); delete handles.siren; } return; }
    if (!h) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 620;
      const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.42; const lg = ctx.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 12; p.rolloffFactor = 0.6;
      o.connect(f); f.connect(g); g.connect(p); p.connect(sfxBus);
      const w = ctx.createGain(); w.gain.value = 0.5; g.connect(w); w.connect(revIn);
      o.start(); lfo.start(); h = handles.siren = { o, lfo, g, p };
      g.gain.setTargetAtTime(0.32, ctx.currentTime, 0.3);
    }
    if (h.p.positionX) { h.p.positionX.value = x; h.p.positionY.value = y; h.p.positionZ.value = z; } else h.p.setPosition(x, y, z);
  },
  broadcast(x, y, z, k) {   // the transmitter: carrier whine, data tones, static
    if (!ctx) return;
    let h = handles.bc;
    if (!h && k > 0) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1200;
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const fs = ctx.createBiquadFilter(); fs.type = 'bandpass'; fs.frequency.value = 2400; fs.Q.value = 0.6;
      const go = ctx.createGain(); go.gain.value = 0.18; const gs = ctx.createGain(); gs.gain.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 4; p.rolloffFactor = 0.7;
      o.connect(go); go.connect(g); s.connect(fs); fs.connect(gs); gs.connect(g); g.connect(p); p.connect(sfxBus); o.start(); s.start();
      h = handles.bc = { o, s, g, p, go };
    }
    if (!h) return;
    h.g.gain.setTargetAtTime(k * 0.35, ctx.currentTime, 0.2);
    h.o.frequency.setValueAtTime([900, 1200, 1500, 1800, 2100][Math.floor(Math.random() * 5)], ctx.currentTime);
    h.go.gain.setValueAtTime(Math.random() < 0.3 ? 0 : 0.18, ctx.currentTime);
    if (h.p.positionX) { h.p.positionX.value = x; h.p.positionY.value = y; h.p.positionZ.value = z; } else h.p.setPosition(x, y, z);
    if (k <= 0) { h.o.stop(ctx.currentTime + 0.5); h.s.stop(ctx.currentTime + 0.5); delete handles.bc; }
  },
  crack(x, y, z, k = 0.6) {   // ice crust breaking underfoot: a sharp report and a skittering tail
    if (!ctx) return; const o = out3(x, y, z, 0.7 + 0.5 * k, 0.7);
    noise(o, 0.05, 4500, 1500, 0.8, 'highpass', 1.2); tone(o, 'triangle', 2400, 600, 0.09, 0.5);
    for (let i = 0; i < 6; i++) noise(o, 0.03, 3800, 2400, 3, 'bandpass', 0.4 * k, 0.05 + Math.random() * 0.35);
  },
  gust() {   // a blast of wind across the summit
    if (!ctx) return; const o = out2(0.9, 0.3); noise(o, 4.5, 300, 900, 0.5, 'bandpass', 1.0, 0, 0.9); noise(o, 4.0, 1800, 3500, 1.5, 'bandpass', 0.35, 0.3, 1.2);
  },
  beep(x, y, z) { if (!ctx) return; const o = out3(x, y, z, 0.9, 0.5); tone(o, 'square', 2900, 2900, 0.09, 0.5); tone(o, 'square', 2300, 2300, 0.09, 0.4, 0.13); },
  card(ok) { if (!ctx) return; const o = out2(0.45, 0.1); if (ok) { tone(o, 'square', 1400, 1400, 0.06, 0.4); tone(o, 'square', 2100, 2100, 0.1, 0.4, 0.08); noise(o, 0.15, 700, 200, 1, 'lowpass', 0.8, 0.2); } else { tone(o, 'square', 380, 380, 0.25, 0.5); tone(o, 'square', 300, 300, 0.3, 0.5, 0.28); } },
  zap(x, y, z) { if (!ctx) return; const o = out3(x, y, z, 0.8, 0.3); tone(o, 'sawtooth', 3000, 300, 0.25, 0.4); noise(o, 0.3, 8000, 2000, 0.7, 'highpass', 0.7); },
  trip(x, y, z) { if (!ctx) return; const o = out3(x, y, z, 0.8, 0.4); for (let i = 0; i < 3; i++) tone(o, 'square', 1800, 1800, 0.07, 0.5, i * 0.11); },
  keys() { if (!ctx) return; const o = out2(0.3, 0.05); for (let i = 0; i < 6; i++) noise(o, 0.03, 3200, 1600, 2, 'bandpass', 0.7, i * 0.09 + Math.random() * 0.04); },
  relay() { if (!ctx) return; const o = out2(0.9, 0.4); noise(o, 0.2, 1200, 100, 0.6, 'lowpass', 1.2); tone(o, 'square', 90, 45, 0.25, 0.4); },
  // loops with handles: flare hiss, the winding engine
  flare(id, x, y, z, on) {
    if (!ctx) return;
    if (!on) { const h = handles['f' + id]; if (h) { h.g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); h.s.stop(ctx.currentTime + 1); delete handles['f' + id]; } return; }
    let h = handles['f' + id];
    if (!h) {
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2400;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 1; p.rolloffFactor = 1.3;
      s.connect(f); f.connect(g); g.connect(p); p.connect(sfxBus); s.start();
      h = handles['f' + id] = { s, g, p };
      g.gain.setTargetAtTime(0.16, ctx.currentTime, 0.05);
      const o = out3(x, y, z, 0.8, 0.3); noise(o, 0.25, 2500, 900, 1, 'bandpass', 1); tone(o, 'sawtooth', 200, 90, 0.15, 0.15);   // strike
    }
    if (h.p.positionX) { h.p.positionX.value = x; h.p.positionY.value = y; h.p.positionZ.value = z; } else h.p.setPosition(x, y, z);
  },
  winder(x, y, z, k) {   // the cage coming down: motor whine + rope rumble + chain clatter
    if (!ctx) return;
    let h = handles.winder;
    if (!h && k > 0) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 46;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
      const s = ctx.createBufferSource(); s.buffer = brownBuf; s.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 3; p.rolloffFactor = 0.8;
      o.connect(f); s.connect(f); f.connect(g); g.connect(p); p.connect(sfxBus); o.start(); s.start();
      h = handles.winder = { o, s, g, p, t: 0 };
    }
    if (!h) return;
    h.g.gain.setTargetAtTime(k * 0.7, ctx.currentTime, 0.3);
    h.o.frequency.setTargetAtTime(38 + k * 22, ctx.currentTime, 0.4);
    if (h.p.positionX) { h.p.positionX.value = x; h.p.positionY.value = y; h.p.positionZ.value = z; } else h.p.setPosition(x, y, z);
    if (k > 0.2 && Math.random() < 0.08) noise(out3(x, y, z, 0.3 * k, 0.6), 0.05, 3500, 1800, 4, 'bandpass', 0.8);
    if (k <= 0) { h.o.stop(ctx.currentTime + 0.5); h.s.stop(ctx.currentTime + 0.5); delete handles.winder; }
  },
  // the mine around the listener: drips, creaks, settling rock, far-off taps
  ambient(kind, x, y, z) {
    if (!ctx) return;
    if (kind === 'drip') { const o = out3(x, y, z, 0.35, 0.8), f = 900 + Math.random() * 1500; tone(o, 'sine', f, f * 1.9, 0.07, 0.6); tone(o, 'sine', f * 0.5, f * 0.8, 0.12, 0.25, 0.02); }
    else if (kind === 'creak') { const o = out3(x, y, z, 0.45, 0.8); const f = noise(o, 1.4, 180 + Math.random() * 200, 260 + Math.random() * 300, 16, 'bandpass', 0.9, 0, 0.3); f.Q.value = 25; }
    else if (kind === 'settle') { const o = out3(x, y, z, 0.6, 0.9); noise(o, 1.8, 260, 60, 0.6, 'lowpass', 1, 0, 0.15, brownBuf); for (let i = 0; i < 6; i++) noise(o, 0.05, 2600, 1200, 2, 'bandpass', 0.35, 0.3 + Math.random() * 1.2); }
    else if (kind === 'trickle') { const o = out3(x, y, z, 0.3, 0.6); for (let i = 0; i < 10; i++) noise(o, 0.03, 4200, 2600, 3, 'bandpass', 0.5, Math.random() * 0.9); }
  },
};
