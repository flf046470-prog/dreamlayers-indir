// Procedural sound effects (no audio files needed). Positional via simple distance/pan.
let ctx = null, master = null, noiseBuf = null;
export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}
let listener = { x: 0, z: 0, yaw: 0 };
export function setListener(x, z, yaw) { listener = { x, z, yaw }; }

function out(pos, vol) {
  const g = ctx.createGain();
  let v = vol, pan = 0;
  if (pos) {
    const dx = pos.x - listener.x, dz = pos.z - listener.z, d = Math.hypot(dx, dz);
    v = vol / (1 + d * 0.12);
    const ang = Math.atan2(dx, -dz) + listener.yaw; pan = Math.max(-1, Math.min(1, Math.sin(ang)));
  }
  g.gain.value = v;
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); }
  else g.connect(master);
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
const GUN = {
  pistol: [2600, 0.16, 0.9, 140], heavy: [2000, 0.2, 1, 100], revolver: [1700, 0.3, 1.15, 80],
  smg: [3200, 0.12, 0.75, 170], pdw: [4400, 0.07, 0.4, 230],
  rifle: [2200, 0.2, 1, 110], carbine_ak: [1900, 0.22, 1.05, 95], bullpup: [2300, 0.19, 1, 105], lmg: [2000, 0.22, 1.05, 92],
  dmr: [1700, 0.36, 1.15, 85], sniper: [1500, 0.55, 1.3, 70], shotgun: [1300, 0.34, 1.25, 66], autoshotgun: [1400, 0.28, 1.15, 74],
  sawnoff: [1150, 0.4, 1.35, 58], vector: [3500, 0.1, 0.65, 185], burst: [2400, 0.17, 0.95, 118], boltwood: [1600, 0.5, 1.25, 74],
  drumsmg: [2300, 0.15, 0.85, 118], suppressed: [850, 0.07, 0.32, 150], pumpbullpup: [1250, 0.36, 1.25, 64], battle: [1800, 0.24, 1.1, 90],
  gl40: [520, 0.22, 0.85, 48], minigun: [2700, 0.06, 0.55, 132],
  sdpistol: [620, 0.05, 0.2, 170], riot: [1250, 0.32, 1.1, 62],
};
export function audioCtx() { return ctx ? { ctx, master } : null; }
export const sfx = {
  shot(kind, pos) {
    if (!ctx) return;
    if (kind === 'flamer') { const o = out(pos, 0.55); noise(o, 0.2, 700, 380, 0.6); noise(o, 0.16, 2600, 1400, 1.4, 'bandpass'); return; }
    if (kind === 'railgun') { const o = out(pos, 1.05); tone(o, 'sawtooth', 2600, 180, 0.32, 0.5); noise(o, 0.09, 9000, 2500, 0.7, 'highpass'); tone(o, 'sine', 90, 30, 0.5, 0.9); return; }
    if (kind === 'crossbow') { const o = out(pos, 0.5); tone(o, 'triangle', 220, 150, 0.12, 0.6); noise(o, 0.05, 2200, 900, 2, 'bandpass'); return; }
    if (kind === 'rocket') { const o = out(pos, 1.1); noise(o, 0.6, 1800, 150, 0.6); noise(o, 1.2, 900, 300, 1.2, 'bandpass'); tone(o, 'sine', 60, 30, 0.5, 1); return; }
    if (kind === 'tranq') { const o = out(pos, 0.32); noise(o, 0.09, 2600, 700, 1.2, 'bandpass'); tone(o, 'triangle', 300, 180, 0.07, 0.4); return; }
    if (kind === 'stunner') { const o = out(pos, 0.5); for (let i = 0; i < 6; i++) tone(o, 'square', 2400 + Math.random() * 900, 1800, 0.03, 0.35, i * 0.045); noise(o, 0.3, 6000, 3000, 2, 'bandpass'); return; }
    if (kind === 'laser') { const o = out(pos, 0.32); tone(o, 'sawtooth', 2100, 900, 0.06, 0.35); tone(o, 'sine', 140, 120, 0.06, 0.3); return; }
    const [f, d, v, low] = GUN[kind] || GUN.rifle; const o = out(pos, v); noise(o, d, f, 200, 0.7); tone(o, 'sine', low, 40, d * 0.9, 0.9);
  },
  defuse() { if (!ctx) return; const o = out(null, 0.5); [1320, 990, 660].forEach((f, i) => tone(o, 'square', f, f, 0.09, 0.4, i * 0.1)); },
  overheat() { if (!ctx) return; const o = out(null, 0.45); noise(o, 0.6, 5000, 900, 1.2, 'bandpass'); tone(o, 'square', 420, 300, 0.25, 0.3); },
  spin(pos, k) { if (!ctx) return; tone(out(pos, 0.12 * k), 'sawtooth', 120 + 260 * k, 120 + 260 * k, 0.09, 0.4); },
  hit(pos) { if (!ctx) return; const o = out(pos, 0.5); tone(o, 'square', 900, 300, 0.06, 0.4); },
  headshot() { if (!ctx) return; const o = out(null, 0.5); tone(o, 'triangle', 1800, 1200, 0.12, 0.6); noise(o, 0.08, 6000, 2000, 2, 'bandpass'); },
  hurt() { if (!ctx) return; const o = out(null, 0.7); noise(o, 0.2, 800, 100, 1); tone(o, 'sine', 120, 50, 0.25, 0.8); },
  step(pos) { if (!ctx) return; const o = out(pos, 0.18); noise(o, 0.07, 900, 200, 1); },
  reload() { if (!ctx) return; const o = out(null, 0.4); noise(o, 0.05, 3000, 1500, 3, 'bandpass'); setTimeout(() => ctx && noise(out(null, 0.4), 0.06, 2000, 900, 3, 'bandpass'), 450); },
  empty() { if (!ctx) return; tone(out(null, 0.3), 'square', 2400, 2000, 0.03, 0.3); },
  beep(pos) { if (!ctx) return; tone(out(pos, 0.6), 'square', 1650, 1600, 0.09, 0.5); },
  buy() { if (!ctx) return; const o = out(null, 0.4); tone(o, 'triangle', 660, 660, 0.08, 0.5); tone(o, 'triangle', 990, 990, 0.12, 0.5, 0.07); },
  plant() { if (!ctx) return; const o = out(null, 0.6); [0, 0.12, 0.24].forEach(d => tone(o, 'square', 880, 870, 0.08, 0.5, d)); },
  boom(pos) { if (!ctx) return; const o = out(pos, 2.2); noise(o, 2.2, 1200, 40, 0.6); tone(o, 'sine', 70, 25, 1.8, 1.4); },
  frag(pos) { if (!ctx) return; const o = out(pos, 1.6); noise(o, 1.1, 2400, 60, 0.7); tone(o, 'sine', 90, 30, 0.9, 1.3); noise(o, 0.05, 6000, 3000, 1, 'highpass'); },
  flash(pos) { if (!ctx) return; const o = out(pos, 1.3); noise(o, 0.35, 7000, 900, 0.8, 'highpass'); tone(o, 'sine', 3800, 3600, 1.6, 0.25, 0.05); },
  smoke(pos) { if (!ctx) return; const o = out(pos, 0.7); noise(o, 0.12, 1500, 600, 1); noise(o, 2.4, 3200, 1800, 0.6, 'bandpass'); },
  roundWin() { if (!ctx) return; const o = out(null, 0.5); [523, 659, 784].forEach((f, i) => tone(o, 'triangle', f, f, 0.35, 0.5, i * 0.12)); },
  roundLose() { if (!ctx) return; const o = out(null, 0.5); [392, 330, 262].forEach((f, i) => tone(o, 'triangle', f, f * 0.98, 0.4, 0.5, i * 0.14)); },
  engine(pos, k) { if (!ctx) return; const o = out(pos, 0.16 * Math.min(1, k)); tone(o, 'sawtooth', 48 + 14 * k, 50 + 14 * k, 0.13, 0.5); noise(o, 0.12, 300, 200, 0.8); },
  checkpoint() { if (!ctx) return; const o = out(null, 0.55); [784, 988, 1175].forEach((f, i) => tone(o, 'triangle', f, f, 0.16, 0.5, i * 0.09)); },
  thunk(pos) { if (!ctx) return; const o = out(pos, 0.35); tone(o, 'square', 320, 140, 0.05, 0.5); noise(o, 0.04, 1500, 600, 1.5, 'bandpass'); },
  click() { if (!ctx) return; tone(out(null, 0.3), 'square', 1200, 1100, 0.025, 0.4); },
  alarm(k = 1) { if (!ctx) return; const o = out(null, 0.42 * k); tone(o, 'square', 880, 880, 0.22, 0.35); tone(o, 'square', 660, 660, 0.22, 0.35, 0.25); },
  pending() { if (!ctx) return; const o = out(null, 0.35); tone(o, 'triangle', 1400, 1400, 0.08, 0.5); tone(o, 'triangle', 1400, 1400, 0.08, 0.5, 0.16); },
  radio(pos) { if (!ctx) return; const o = out(pos, 0.45); noise(o, 0.25, 2400, 1800, 3, 'bandpass'); tone(o, 'square', 1046, 1046, 0.06, 0.3, 0.27); },
  lance(pos) { if (!ctx) return; const o = out(pos, 0.3); noise(o, 0.16, 5200, 2600, 0.9, 'bandpass'); noise(o, 0.16, 400, 200, 0.7); },
  door(pos) { if (!ctx) return; const o = out(pos, 0.4); noise(o, 0.5, 500, 160, 1.4); tone(o, 'sine', 70, 55, 0.4, 0.5); },
  denied(pos) { if (!ctx) return; const o = out(pos, 0.4); tone(o, 'square', 330, 300, 0.18, 0.4); },
  ok(pos) { if (!ctx) return; const o = out(pos, 0.4); tone(o, 'triangle', 1320, 1320, 0.07, 0.4); tone(o, 'triangle', 1760, 1760, 0.09, 0.4, 0.08); },
  pickup() { if (!ctx) return; const o = out(null, 0.35); noise(o, 0.12, 1800, 700, 1.5, 'bandpass'); tone(o, 'triangle', 880, 1100, 0.08, 0.3); },
  ko(pos) { if (!ctx) return; const o = out(pos, 0.5); noise(o, 0.18, 600, 120, 1); tone(o, 'sine', 110, 60, 0.2, 0.6, 0.12); },
  sus(pos) { if (!ctx) return; tone(out(pos, 0.25), 'sine', 520, 760, 0.18, 0.4); },
  trip() { if (!ctx) return; const o = out(null, 0.5); tone(o, 'sawtooth', 1500, 700, 0.35, 0.4); },
};
