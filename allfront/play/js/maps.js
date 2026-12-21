// ALLFRONT map pool: every arena of the series, loaded into one engine. Each map module keeps its own collision,
// navigation and baked geometry; this file holds the look (sky, fog, exposure) and normalises spawns / holds / sites.
export const MAPS = [
  { id: 'saltwell', sky: 'clear', name: 'Saltwell', place: 'Offshore oil platform', hdr: 'sky_2k.hdr', fog: [0xb9c4cf, 90, 700], exp: 1.05, rot: Math.PI, tag: 'defuse' },
  { id: 'holdline', sky: 'warm', name: 'Holdline', place: 'Desert border town', hdr: 'sky_2k.hdr', fog: [0xd7b89a, 60, 260], fogC: 0xb9c4cf, exp: 1.05, rot: Math.PI, tag: 'defuse' },
  { id: 'vertex-tower', sky: 'hdr', name: 'Vertex Tower', place: 'Night skyscraper floor', hdr: 'night_2k.hdr', fog: [0x0a111c, 140, 700], exp: 1.15, rot: 0, tag: 'defuse' },
  { id: 'northgate', sky: 'snow', name: 'Northgate', place: 'Arctic airbase', hdr: 'snow_2k.hdr', fog: [0xd5dde6, 70, 520], exp: 1.0, rot: 0, tag: 'defuse' },
  { id: 'timberfall', sky: 'overcast', name: 'Timberfall', place: 'Mountain sawmill', hdr: 'overcast_2k.hdr', fog: [0x8e979c, 35, 300], exp: 1.05, rot: 0, tag: 'defuse' },
  { id: 'sublevel', sky: 'none', name: 'Sublevel', place: 'Metro station · 1 site', hdr: null, fog: [0x14171a, 25, 90], exp: 1.05, rot: 0, tag: 'defuse' },
  { id: 'sunstone', sky: 'warm', name: 'Sunstone', place: 'Mediterranean village', hdr: 'sky_2k.hdr', fog: [0xd2bba2, 90, 700], exp: 1.05, rot: Math.PI, tag: 'defuse' },
  { id: 'sandglass', sky: 'warm', name: 'Sandglass', place: 'Caravan town', hdr: 'sky_2k.hdr', fog: [0x9ea3a8, 90, 720], exp: 1.05, rot: Math.PI, tag: 'defuse' },
  { id: 'spillway', sky: 'clear', name: 'Spillway', place: 'Hydroelectric dam', hdr: 'sky_2k.hdr', fog: [0xaab6c3, 120, 1100], exp: 1.05, rot: Math.PI, tag: 'defuse' },
  { id: 'forgepoint', sky: 'none', name: 'Forgepoint', place: 'Steel foundry', hdr: null, fog: [0x1a120d, 22, 85], exp: 1.05, rot: 0, tag: 'arena' },
  { id: 'tailwind', sky: 'clear', name: 'Tailwind', place: 'Airfield', hdr: 'sky_2k.hdr', fog: [0xaab6c3, 120, 1100], exp: 1.05, rot: Math.PI, tag: 'arena' },
  { id: 'nightsafe', sky: 'night', name: 'Nightsafe', place: 'Deposit house at night', hdr: null, fog: [0x070a12, 30, 140], exp: 1.1, rot: 0, tag: 'arena' },
  { id: 'hullgrave', sky: 'hazy', name: 'Hullgrave', place: 'Shipbreaking beach', hdr: 'sky_2k.hdr', fog: [0x7f888e, 70, 820], exp: 1.05, rot: 0, tag: 'arena' },
];
export const MAP_BY_ID = Object.fromEntries(MAPS.map(m => [m.id, m]));
const DEV_DIR = { saltwell: '07-saltwell', holdline: '01-holdline', 'vertex-tower': '02-vertex-tower', northgate: '03-northgate', timberfall: '04-timberfall', sublevel: '05-sublevel',
  sunstone: '08-sunstone', sandglass: '09-sandglass', spillway: '10-spillway', forgepoint: '06-forgepoint', tailwind: '12-tailwind', nightsafe: '14-nightsafe', hullgrave: '16-hullgrave' };
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
// baked map assets stay where each original game hosts them (no second copy on the server)
export function mapAssetBase(id) {
  if (LOCAL) return `/${DEV_DIR[id]}/app/assets/`;
  return `https://flf046470-prog.github.io/dreamlayers-indir/${id}/play/assets/`;
}

const flat = (H) => Array.isArray(H) ? H : H ? Object.values(H).flat() : [];
// The engine wants: SPAWNS.atk / SPAWNS.def (5 each), SITES with A (and maybe B), HOLDS {A,B,mid}, STAGES, SMOKES, HOLDLIST (flat cover spots)
export function normalise(M) {
  const S = M.SPAWNS || {};
  let atk = S.atk || S[0] || S.crew, def = S.def || S[1] || S.response;
  const hl = flat(M.HOLDS).concat(M.ROAM || []);
  if (!atk && def && M.HOLDS && M.HOLDS.mid) {   // retake map: the planters' side starts deep on the sites, the retakers come from the gate
    atk = def; def = M.HOLDS.mid.concat(M.HOLDS.A.slice(0, 2), M.HOLDS.B.slice(0, 1));
  }
  const pad = (a) => { const r = [...a]; let i = 0; while (r.length < 5) { const p = a[i++ % a.length]; r.push([p[0] + 1.2 * (i % 2 ? 1 : -1), p[1] + 0.8]); } return r.slice(0, 5); };
  const sites = M.SITES && M.SITES.A ? M.SITES : null;
  const out = { atk: pad(atk), def: pad(def) };
  const H = !Array.isArray(M.HOLDS) && M.HOLDS ? { ...M.HOLDS } : {};
  if (sites) {
    for (const k of Object.keys(sites)) if (!H[k] || !H[k].length) H[k] = [[sites[k].x + 2, sites[k].z - 2], [sites[k].x - 2, sites[k].z - 1], [sites[k].x, sites[k].z + 2]];
    while ((H[Object.keys(sites)[0]] || []).length < 4) H[Object.keys(sites)[0]].push(H[Object.keys(sites)[0]][0]);
    if (!H.mid || !H.mid.length) H.mid = [out.def[0]];
    while (H.mid.length < 3) H.mid.push(H.mid[H.mid.length - 1]);
    for (const k of Object.keys(sites)) while (H[k].length < 4) H[k].push(H[k][H[k].length - 1]);
  }
  const ST = { ...(M.STAGES || {}) }, SM = { ...(M.SMOKES || {}) };
  if (sites) for (const k of Object.keys(sites)) {
    const s = sites[k], a = out.atk[0];
    if (!ST[k] || !ST[k].length) ST[k] = [0.55, 0.62, 0.48].map((f, i) => [a[0] + (s.x - a[0]) * f + (i - 1) * 1.5, a[1] + (s.z - a[1]) * f]);
    while (ST[k].length < 3) ST[k].push(ST[k][0]);
    if (!SM[k] || !SM[k].length) SM[k] = H[k].slice(0, 2).map(h => [(h[0] + s.x) / 2, (h[1] + s.z) / 2]);
  }
  return { SPAWN: out, SITE: sites, HOLD: H, STAGE: ST, SMOKE: SM, HOLDLIST: hl.length ? hl : out.atk.concat(out.def) };
}
