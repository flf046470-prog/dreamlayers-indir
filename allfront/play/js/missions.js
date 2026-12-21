// ALLFRONT missions + weapon mastery: daily and weekly contracts (rotate by date, same for everyone on a given day),
// per-weapon mastery levels that unlock attachments. All local, earned only by playing.
const KEY = 'allfront_missions';
let S = { day: '', week: '', daily: [], weekly: [], mastery: {}, done: 0 };
try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* fresh */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } };

// pool: id, event, filter, target, reward (tokens), xp. Text keys are mis_<id> with {n}.
const POOL_D = [
  { id: 'kills', ev: 'kill', n: 25, r: 60, xp: 300 },
  { id: 'heads', ev: 'kill', f: { head: true }, n: 8, r: 70, xp: 350 },
  { id: 'smg', ev: 'kill', f: { cls: 'smg' }, n: 12, r: 60, xp: 300 },
  { id: 'rifle', ev: 'kill', f: { cls: 'rifle' }, n: 15, r: 60, xp: 300 },
  { id: 'pistol', ev: 'kill', f: { cls: 'pistol' }, n: 6, r: 70, xp: 350 },
  { id: 'shotgun', ev: 'kill', f: { cls: 'shotgun' }, n: 8, r: 60, xp: 300 },
  { id: 'sniper', ev: 'kill', f: { cls: 'sniper' }, n: 5, r: 80, xp: 400 },
  { id: 'melee', ev: 'kill', f: { cls: 'melee' }, n: 2, r: 90, xp: 450 },
  { id: 'long', ev: 'kill', f: { far: true }, n: 6, r: 70, xp: 350 },
  { id: 'nadekill', ev: 'kill', f: { nade: true }, n: 3, r: 80, xp: 400 },
  { id: 'win', ev: 'win', n: 2, r: 80, xp: 400 },
  { id: 'plant', ev: 'plant', n: 3, r: 70, xp: 350 },
  { id: 'defuse', ev: 'defuse', n: 1, r: 70, xp: 350 },
  { id: 'nades', ev: 'nade', n: 10, r: 50, xp: 250 },
  { id: 'waves', ev: 'wave', n: 5, r: 80, xp: 400 },
  { id: 'gungame', ev: 'gglvl', n: 12, r: 70, xp: 350 },
  { id: 'suppressed', ev: 'kill', f: { quiet: true }, n: 8, r: 60, xp: 300 },
  { id: 'heal', ev: 'heal', n: 3, r: 50, xp: 250 },
  { id: 'caps', ev: 'capture', n: 6, r: 70, xp: 350 },
  { id: 'dtag', ev: 'dronetag', n: 5, r: 60, xp: 300 },
  { id: 'intel', ev: 'intel', n: 4, r: 60, xp: 320 },
];
const POOL_W = [
  { id: 'w_kills', ev: 'kill', n: 200, r: 300, xp: 2000 },
  { id: 'w_heads', ev: 'kill', f: { head: true }, n: 60, r: 320, xp: 2200 },
  { id: 'w_wins', ev: 'win', n: 10, r: 350, xp: 2500 },
  { id: 'w_maps', ev: 'match', f: { uniqueMap: true }, n: 6, r: 300, xp: 2000 },
  { id: 'w_waves', ev: 'wave', n: 25, r: 320, xp: 2200 },
  { id: 'w_classes', ev: 'kill', f: { uniqueCls: true }, n: 7, r: 320, xp: 2200 },
  { id: 'w_gungame', ev: 'ggwin', n: 2, r: 300, xp: 2000 },
  { id: 'w_caps', ev: 'capture', n: 40, r: 320, xp: 2200 },
  { id: 'w_exfil', ev: 'exfil', n: 3, r: 300, xp: 2000 },
];
function seedPick(pool, n, seed) {
  let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const a = [...pool]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n).map(m => ({ id: m.id, p: 0, claimed: false, seen: [] }));
}
const hash = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function rotate() {
  const d = new Date(), day = d.toISOString().slice(0, 10);
  const wk = (() => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const dn = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dn); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return t.getUTCFullYear() + '-W' + Math.ceil(((t - y0) / 864e5 + 1) / 7); })();
  if (S.day !== day) { S.day = day; S.daily = seedPick(POOL_D, 3, hash('d' + day)); }
  if (S.week !== wk) { S.week = wk; S.weekly = seedPick(POOL_W, 3, hash('w' + wk)); }
  save();
}
rotate();
const def = (id) => POOL_D.find(m => m.id === id) || POOL_W.find(m => m.id === id);
export function list() { rotate(); return { daily: S.daily.map(m => ({ ...m, ...def(m.id), done: m.p >= def(m.id).n })), weekly: S.weekly.map(m => ({ ...m, ...def(m.id), done: m.p >= def(m.id).n })), day: S.day, week: S.week }; }
let justDone = [];
function passes(f, info) {
  if (f.head && !info.head) return false; if (f.cls && info.cls !== f.cls) return false; if (f.far && !(info.dist > 25)) return false;
  if (f.nade && !info.nade) return false; if (f.quiet && !info.quiet) return false; return true;
}
// operation: a fixed chain of stages played in order (one at a time); every stage pays, the last one pays big.
// Text keys mis_op1..mis_op8 with {n}; the operation's own name is op_name.
export const OPERATION = [
  { id: 'op1', ev: 'match', n: 3, r: 80, xp: 400 },
  { id: 'op2', ev: 'kill', n: 40, r: 100, xp: 500 },
  { id: 'op3', ev: 'kill', f: { head: true }, n: 15, r: 120, xp: 600 },
  { id: 'op4', ev: 'capture', n: 8, r: 120, xp: 600 },
  { id: 'op5', ev: 'streak', n: 3, r: 140, xp: 700 },
  { id: 'op6', ev: 'wave', n: 8, r: 160, xp: 800 },
  { id: 'op7', ev: 'intel', n: 8, r: 180, xp: 900 },
  { id: 'op8', ev: 'exfil', n: 2, r: 600, xp: 3000 },
];
export function op() { const o = S.op || { i: 0, p: 0 }, st = OPERATION[Math.min(o.i, OPERATION.length - 1)]; return { i: o.i, p: o.p, total: OPERATION.length, stage: st, done: o.i >= OPERATION.length }; }
function opEvent(ev, info) {
  const o = (S.op ||= { i: 0, p: 0 }); if (o.i >= OPERATION.length) return;
  const st = OPERATION[o.i]; if (st.ev !== ev || !passes(st.f || {}, info)) return;
  o.p = Math.min(st.n, o.p + (info.n || 1));
  if (o.p >= st.n) { o.i++; o.p = 0; S.done++; justDone.push(st); pay(st.r, st.xp, st); }
}
// record a game event; returns missions completed by it. Rewards are paid at once through the pay callback.
let pay = () => { };
export function onReward(fn) { pay = fn; }
export function event(ev, info = {}) {
  rotate(); const out = [];
  for (const m of [...S.daily, ...S.weekly]) {
    const d = def(m.id); if (!d || d.ev !== ev || m.p >= d.n) continue;
    const f = d.f || {};
    if (!passes(f, info)) continue;
    if (f.uniqueMap) { if (m.seen.includes(info.map)) continue; m.seen.push(info.map); }
    if (f.uniqueCls) { if (!info.cls || m.seen.includes(info.cls)) continue; m.seen.push(info.cls); }
    m.p = Math.min(d.n, m.p + (info.n || 1));
    if (m.p >= d.n && !m.claimed) { m.claimed = true; S.done++; out.push(d); justDone.push(d); pay(d.r, d.xp, d); }
  }
  opEvent(ev, info);
  if (ev === 'kill' && info.weapon && !info.practice) {
    const k = info.weapon, before = mastery(k).lvl; S.mastery[k] = (S.mastery[k] || 0) + 1;
    const after = mastery(k).lvl; if (after > before) masteryUp(k, after);
  }
  save(); return out;
}
let masteryUp = () => { };
export function onMastery(fn) { masteryUp = fn; }
export function takeDone() { const v = justDone; justDone = []; return v; }
// weapon mastery: kills -> level 0..5
export const MASTERY = [0, 10, 25, 50, 90, 150];
export function mastery(key) {
  const k = S.mastery[key] || 0; let l = 0; while (l < MASTERY.length - 1 && k >= MASTERY[l + 1]) l++;
  return { lvl: l, kills: k, next: l < MASTERY.length - 1 ? MASTERY[l + 1] : null };
}
export const totalDone = () => S.done;

// daily check-in: playing on consecutive days grows the streak; day 7 (and every 7th) pays a bonus
export const STREAK_PAY = [40, 60, 80, 100, 120, 150, 300];
export function checkin() {
  const day = new Date().toISOString().slice(0, 10), L = S.login || { day: '', streak: 0 };
  if (L.day === day) return null;
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  L.streak = L.day === y ? L.streak + 1 : 1; L.day = day; S.login = L; save();
  return { streak: L.streak, reward: STREAK_PAY[(L.streak - 1) % 7] };
}
export const streak = () => (S.login ? S.login.streak : 0);
