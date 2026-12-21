// ALLFRONT career — local XP + original rank ladder, stored on device.
const KEY = 'allfront_career';
export const RANKS = ['Recruit', 'Private', 'Corporal', 'Sergeant', 'Staff Sergeant', 'Warrant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'Brigadier', 'Commander', 'Vanguard Elite', 'Allfront Legend'];
let S = { xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, name: '', last: -1 };
const need = (lvl) => 400 + lvl * 250;

export function init() {
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* fresh */ }
  if (!S.name) { S.name = 'Op-' + Math.floor(1000 + Math.random() * 9000); save(); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
export function name() { return S.name; }
export function setName(n) { S.name = String(n).replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 16) || S.name; save(); }

function level(xp) { let l = 0, x = xp; while (l < RANKS.length - 1 && x >= need(l)) { x -= need(l); l++; } return { l, x }; }
export function rank() {
  const { l, x } = level(S.xp), top = l === RANKS.length - 1;
  return { name: RANKS[l], lvl: l, xp: top ? need(l) : x, next: need(l), up: S.last >= 0 && l > S.last, stats: { ...S } };
}
export function addXP(n) { S.xp += n; save(); }
export function record({ kills = 0, deaths = 0, win = false, mode = 'defuse' }) {
  const before = level(S.xp).l;
  const gain = 100 + kills * 25 + (win ? 200 : 0) + (mode === 'defuse' ? 50 : 0);
  S.xp += gain; S.matches++; S.kills += kills; S.deaths += deaths; if (win) S.wins++;
  S.last = before; save();
  return gain;
}
