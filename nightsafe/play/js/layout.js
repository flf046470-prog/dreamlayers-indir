// NIGHTSAFE — Varden Deposit (fictional private safe-deposit house on a granite bluff above a lake harbour).
// Pure data: shared by the game (map.js) and the Blender builder (dumped to JSON by tools/blender/dump_layout.mjs).
// Game axes: x = east, z = south, y = up, metres; ground floor at y = 0.
//
// Plan (north at the top):
//   yard (van, start) | loading dock | staff corridor -> locker room / security office / manager's office (north)
//                     |              | banking hall (skylight, teller counter) -> vault antechamber (lasers) -> strongroom
//                                    | exit corridor (east) -> cliff passage (south) -> boathouse + jetty (extraction)

const T = 0.3;                                // wall thickness
export const H = { wall: 3.6, hall: 8.5, ext: 4.2, yard: 2.8, vault: 3.4 };
export const BOXES = [];
// wall from (x0,z0) to (x1,z1) along one axis, with gaps [a,b] measured along the wall
function W(x0, z0, x1, z1, h, kind, gaps = []) {
  const alongX = Math.abs(z1 - z0) < 1e-6;
  const a0 = alongX ? Math.min(x0, x1) : Math.min(z0, z1), a1 = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
  const c = alongX ? z0 : x0;
  let cur = a0;
  const segs = [];
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > cur) segs.push([cur, g0]); cur = Math.max(cur, g1); }
  if (cur < a1) segs.push([cur, a1]);
  for (const [s0, s1] of segs) {
    const m = (s0 + s1) / 2, L = s1 - s0 + (s0 === a0 ? T / 2 : 0) + (s1 === a1 ? T / 2 : 0), mm = m + ((s1 === a1 ? T / 4 : 0) - (s0 === a0 ? T / 4 : 0));
    BOXES.push(alongX ? [mm, c, L, T, h, kind] : [c, mm, T, L, h, kind]);
  }
}
const B = (cx, cz, w, d, h, kind) => BOXES.push([cx, cz, w, d, h, kind]);

// ---------- shell ----------
// yard (outdoor, low walls)
W(-40, -12, -28, -12, H.yard, 'yardwall'); W(-40, 12, -28, 12, H.yard, 'yardwall'); W(-40, -12, -40, 12, H.yard, 'yardwall');
// building west wall with the loading-dock roller opening
W(-28, -11, -28, 12, H.ext, 'ext', [[-3, 3]]);
// loading dock: x -28..-18, z -11..8
W(-28, -11, -18, -11, H.ext, 'ext'); W(-28, 8, -18, 8, H.wall, 'wall');
W(-18, -8, -18, 8, H.wall, 'wall');                                         // dock | hall (door D1 closes the corridor end, see DOORS)
// staff corridor: x -18..18, z -11..-8
W(-18, -11, 18, -11, H.wall, 'wall', [[-14, -12.6], [-0.8, 0.8], [12.2, 13.6]]);   // north side: locker, security (keypad), manager
W(-18, -8, 18, -8, H.wall, 'wall', [[3.6, 5.2]]);                             // south side: staff door D4 into the hall
W(18, -11, 18, -8, H.wall, 'wall');
// north rooms z -22..-11
W(-18, -22, 18, -22, H.ext, 'ext'); W(-18, -22, -18, -11, H.ext, 'ext'); W(18, -22, 18, -11, H.ext, 'ext');
W(-7, -22, -7, -11, H.wall, 'wall'); W(7, -22, 7, -11, H.wall, 'wall');
// banking hall: x -18..18, z -8..20
W(-18, 8, -18, 20, H.hall, 'hallwall'); W(-18, 20, 18, 20, H.hall, 'hallwall', [[-3, 3]]);   // front doors (locked, see DOORS)
W(18, -8, 18, 20, H.hall, 'hallwall', [[-1.6, 1.6], [14, 16]]);              // grille D5 to the antechamber, exit D6 to the east corridor
// vault antechamber: x 18..30, z -8..8
W(18, -8, 30, -8, H.vault, 'vaultwall'); W(18, 8, 30, 8, H.vault, 'vaultwall'); W(30, -8, 30, 8, H.vault, 'vaultwall', [[-1.5, 1.5]]);
// strongroom: x 30..44, z -7..7
W(30, -7, 44, -7, H.vault, 'vaultwall'); W(30, 7, 44, 7, H.vault, 'vaultwall'); W(44, -7, 44, 7, H.vault, 'vaultwall');
// exit corridor x 18..32, z 13..17 and cliff passage x 32..36, z 13..32
W(18, 13, 32, 13, H.wall, 'rockwall'); W(18, 17, 32, 17, H.wall, 'rockwall'); W(32, 13, 36, 13, H.wall, 'rockwall');
W(36, 13, 36, 32, H.wall, 'rockwall'); W(32, 17, 32, 32, H.wall, 'rockwall');
// boathouse x 26..48, z 32..44 (open to the lake on the south)
W(26, 32, 32, 32, H.ext, 'stone'); W(36, 32, 48, 32, H.ext, 'stone'); W(26, 32, 26, 44, H.ext, 'stone'); W(48, 32, 48, 44, H.ext, 'stone');
B(37, 44.4, 22, 0.6, 0.6, 'quay');                                           // quay edge (water beyond)
// rock fill between the antechamber and the exit corridor, and round the strongroom (keeps the nav grid sealed)
B(25, 10.5, 14, 4.6, H.vault, 'rock'); B(38, 10, 4, 6, H.vault, 'rock');

// ---------- dressing that blocks movement ----------
// yard: the van (start), skip, pallets
B(-35, 1.5, 2.2, 5.4, 2.6, 'van'); B(-37.5, -9, 3, 2, 1.6, 'skip'); B(-31, 9.5, 1.4, 1.2, 1.2, 'pallet');
// loading dock: crates, pallet racking, forklift, break table
B(-26, -8.5, 3, 1.2, 2.6, 'racking'); B(-21, -8.5, 3, 1.2, 2.6, 'racking'); B(-26, 5.5, 1.4, 1.4, 1.3, 'crate'); B(-24, 6, 1.2, 1.2, 1.1, 'crate');
B(-21.5, 1, 1.4, 2.6, 2.1, 'forklift'); B(-20, 5.6, 1.6, 0.9, 0.78, 'table');
// locker room x -18..-7: lockers along the north wall, bench
B(-12.5, -21.2, 9, 0.6, 2.0, 'lockers'); B(-12.5, -16.5, 5, 0.5, 0.45, 'bench'); B(-16.9, -16, 0.6, 5, 2.0, 'lockers');
// security office x -7..7: monitor desk + server rack
B(0, -19.4, 7, 1.2, 0.95, 'consoles'); B(5.8, -15, 1, 2, 2.1, 'servers'); B(-5.8, -15, 1, 1.4, 1.3, 'cabinet');
// manager's office: desk, shelving, safe
B(13, -18.5, 2.2, 1.0, 0.78, 'desk'); B(12.5, -21.4, 5, 0.5, 2.2, 'shelves'); B(17.2, -14, 0.8, 0.8, 1.2, 'safe');
// banking hall: teller counter with a gate gap, staff desks, columns, benches, info desk, rope posts
B(-8, 2, 12, 0.8, 1.15, 'counter'); B(8, 2, 12, 0.8, 1.15, 'counter');
B(-11, -4.5, 2.2, 1.1, 0.78, 'desk'); B(-5, -4.5, 2.2, 1.1, 0.78, 'desk'); B(5, -5, 2.2, 1.1, 0.78, 'desk'); B(11, -4.5, 2.2, 1.1, 0.78, 'desk');
B(-16.9, -3, 0.6, 3, 1.4, 'cabinet'); B(16.9, -5, 0.6, 3, 1.4, 'cabinet');
for (const x of [-8, 8]) for (const z of [8, 15]) B(x, z, 1.1, 1.1, H.hall, 'column');
B(-13, 11.5, 3.2, 0.6, 0.5, 'bench'); B(13, 11.5, 3.2, 0.6, 0.5, 'bench'); B(0, 12, 2.6, 1.2, 1.05, 'infodesk');
B(-13, 17, 3, 0.15, 0.95, 'rope'); B(13, 17, 3, 0.15, 0.95, 'rope');
// antechamber: two deposit-box reading booths along the north wall
B(20.5, -6.9, 2.6, 1.6, 2.2, 'booth'); B(24.2, -6.9, 2.6, 1.6, 2.2, 'booth');
// strongroom: deposit-box walls and the bullion cage (cage gate on its west side stays open once the door is cut)
B(37, -6.2, 13.4, 1.0, H.vault, 'boxes'); B(37, 6.2, 13.4, 1.0, H.vault, 'boxes'); B(43.3, 0, 0.8, 11.4, H.vault, 'boxes');
B(39.5, -2.6, 5, 0.12, 2.4, 'cage'); B(39.5, 2.6, 5, 0.12, 2.4, 'cage'); B(42, 0, 0.12, 5.2, 2.4, 'cage');
B(34, 0, 1.2, 2.4, 0.9, 'trolley');
// exit corridor: pipe crates; boathouse: boat shed clutter
B(24, 16.2, 2.4, 1.0, 1.2, 'crate'); B(29.5, 13.8, 1.4, 1.0, 1.0, 'crate'); B(30, 35, 3, 1.2, 1.4, 'crate'); B(45, 34.5, 2, 3, 1.8, 'racking');
B(29, 40.5, 2.4, 2.4, 1.0, 'nets');

// ---------- doors (dynamic blockers) ----------
// lock: none | card (keycard) | keypad (code note) | palm (manager's badge) | timelock (thermal lance) | front (never opens)
export const DOORS = [
  { id: 'D1', x: -18, z: -9.5, w: T, d: 3.0, h: H.wall, lock: 'card', label: 'Staff door' },
  { id: 'D2', x: 0, z: -11, w: 1.6, d: T, h: H.wall, lock: 'keypad', label: 'Security office' },
  { id: 'D3', x: 12.9, z: -11, w: 1.4, d: T, h: H.wall, lock: 'none', label: "Manager's office" },
  { id: 'D4', x: 4.4, z: -8, w: 1.6, d: T, h: H.wall, lock: 'card', label: 'Counter staff door' },
  { id: 'D5', x: 18, z: 0, w: T, d: 3.2, h: H.vault, lock: 'palm', label: 'Vault grille' },
  { id: 'D6', x: 18, z: 15, w: T, d: 2.0, h: H.wall, lock: 'card', label: 'Service exit' },
  { id: 'D7', x: 30.25, z: 0, w: 0.5, d: 3.0, h: H.vault, lock: 'timelock', label: 'Strongroom door' },
  { id: 'DF', x: 0, z: 20, w: 6, d: T, h: 3.4, lock: 'front', label: 'Front doors' },
  { id: 'DL', x: -14, z: -11, w: 1.4, d: T, h: H.wall, lock: 'none', label: 'Locker room' },
];

// ---------- rooms (for HUD, director, lighting) ----------
export const ROOMS = [
  { id: 'yard', name: 'Service yard', x0: -40, z0: -12, x1: -28, z1: 12, out: true },
  { id: 'dock', name: 'Loading dock', x0: -28, z0: -11, x1: -18, z1: 8 },
  { id: 'corr', name: 'Staff corridor', x0: -18, z0: -11, x1: 18, z1: -8 },
  { id: 'lock', name: 'Locker room', x0: -18, z0: -22, x1: -7, z1: -11 },
  { id: 'sec', name: 'Security office', x0: -7, z0: -22, x1: 7, z1: -11 },
  { id: 'mgr', name: "Manager's office", x0: 7, z0: -22, x1: 18, z1: -11 },
  { id: 'hall', name: 'Banking hall', x0: -18, z0: -8, x1: 18, z1: 20 },
  { id: 'ante', name: 'Vault antechamber', x0: 18, z0: -8, x1: 30, z1: 8 },
  { id: 'vault', name: 'Strongroom', x0: 30, z0: -7, x1: 44, z1: 7 },
  { id: 'exit', name: 'Service tunnel', x0: 18, z0: 13, x1: 36, z1: 17 },
  { id: 'cliff', name: 'Cliff passage', x0: 32, z0: 13, x1: 36, z1: 32 },
  { id: 'boat', name: 'Boathouse', x0: 26, z0: 32, x1: 48, z1: 44, out: true },
];

// ---------- security ----------
// cameras: position (mounted at y), centre yaw (game yawTo convention: 0 = looking -z / north), sweep half-angle, period (s)
export const CAMERAS = [
  { id: 'C1', x: -28.6, y: 3.6, z: -10.5, yaw: 2.4, sweep: 0.55, period: 9, room: 'yard' },
  { id: 'C2', x: -18.6, y: 3.2, z: 7.4, yaw: 0.75, sweep: 0.5, period: 8, room: 'dock' },
  { id: 'C3', x: -17.4, y: 3.2, z: -10.6, yaw: -1.5708, sweep: 0.25, period: 7, room: 'corr' },
  { id: 'C4', x: -17.4, y: 5.5, z: -7.4, yaw: -2.35, sweep: 0.5, period: 10, room: 'hall' },
  { id: 'C5', x: 17.4, y: 5.5, z: 19.4, yaw: 0.8, sweep: 0.5, period: 11, room: 'hall' },
  { id: 'C6', x: 29.4, y: 3.1, z: -7.4, yaw: 2.5, sweep: 0.35, period: 8, room: 'ante' },
  { id: 'C7', x: 43.4, y: 3.1, z: 6.4, yaw: 0.9, sweep: 0.3, period: 9, room: 'vault' },
  { id: 'C8', x: 35.4, y: 3.2, z: 31.4, yaw: 0.0, sweep: 0.0, period: 1, room: 'cliff' },
];
// laser lines across the antechamber (x = const, z0..z1). mode: crouch (beam at 1.25 m), pulse (on/off), grid (prism or nothing)
export const LASERS = [
  { id: 'L1', x: 21.2, z0: -5.9, z1: 7.85, ys: [1.25], mode: 'crouch' },
  { id: 'L2', x: 23.6, z0: -5.9, z1: 7.85, ys: [0.35, 0.9, 1.45], mode: 'pulse', on: 2.2, off: 1.4 },
  { id: 'L3', x: 26.0, z0: -7.85, z1: 7.85, ys: [0.3, 0.75, 1.2, 1.65], mode: 'grid' },
];
// passive infra-red motion sensors: ceiling dome; trips on anyone moving faster than a crouch-walk inside the radius
export const PIRS = [
  { id: 'P1', x: 0, y: 3.4, z: -5.5, r: 5.0, room: 'hall' },
  { id: 'P2', x: 24, y: 3.3, z: 0, r: 4.2, room: 'ante' },
  { id: 'P3', x: 37, y: 3.3, z: 0, r: 5.5, room: 'vault' },
];
// pressure floor in front of the strongroom door: cols x rows of tiles; safe path is generated per job
export const PFLOOR = { x0: 26.8, z0: -2.4, cols: 4, rows: 6, tile: 0.8 };   // covers x 26.8..30.0, z -2.4..2.4

// ---------- people ----------
// guard routes (loops); 'post' = stands, facing yaw. difficulty adds the starred ones.
export const GUARDS = [
  { id: 'G1', route: [[-24, -6], [-24, 4], [-26, 6.2], [-26.5, -2]], pause: 2.5 },
  { id: 'G2', route: [[-15, -9.5], [15, -9.5]], pause: 3, card: true },
  { id: 'G3', route: [[-12, 11], [12, 11], [12, 5.5], [-12, 5.5]], pause: 2 },
  { id: 'G4', route: [[-13, -6.5], [12, -6.5], [12, -1], [-13, -1]], pause: 2.5 },
  { id: 'G5', route: [[20, -5], [20, 6]], pause: 4 },
  { id: 'G6', post: [0, -17.6], yaw: 0, monitors: true },
  { id: 'G7', route: [[20, 15], [31, 15], [34, 22], [34, 29]], pause: 3, hard: true, card: true },
  { id: 'G8', route: [[-4, 16], [4, 16], [4, 8]], pause: 3, hard: true },
];
export const MANAGER = { x: 13, z: -17.2, yaw: 0 };   // night manager at the desk; carries the ID badge for the palm reader
// crew and response team
export const SPAWNS = {
  crew: [[-34, -2.5], [-35.5, 5.5], [-33, 5.5], [-36.5, -2]],
  response: [[-1.5, 22.5], [1.5, 22.5], [-3, 24], [3, 24], [0, 25.5], [-4.5, 25], [4.5, 25]],   // outside the front doors
};
export const VAN = { x: -35, z: 1.5 };
export const BOAT = { x: 37, z: 41.5, r: 4.5 };   // extraction zone on the quay
// pickups: spots are picked per job from these lists
export const PICKUPS = {
  keycard: [[-16.2, -18.8], [-20, 5.6], [-11, -4.5]],         // locker room shelf, break table, staff desk (plus guards marked card)
  code: [[-12.5, -16.5], [-24, 6], [5, -5], [-5, -4.5]],      // sticky note with the keypad code
  blueprint: [[-2.5, -19.4]],                                // security office: pressure-floor survey sheet
};
export const LOOT = [[35.5, -4.6], [35.5, 4.6], [38, -4.6], [38, 4.6], [40.5, -1.2], [40.5, 1.2]];   // bags in the strongroom (last two in the cage)
export const PANELS = {
  cams: { x: 1.8, z: -19.2, label: 'Camera system' },        // security office console: switches the cameras off
  alarm: { x: -17.4, z: -5, label: 'Alarm panel' },          // hall staff side: reset a pending alarm in time
};
export const LANCE_SPOT = { x: 29.2, z: 0 };                 // where the thermal lance goes on the strongroom door
// cover spots for crew / responders in a loud job
export const HOLDS = [[-10, 4.5], [10, 4.5], [-8, 6.6], [8, 6.6], [0, -3], [-14, -1], [14, -1], [16, 10], [-16, 10], [21, -3], [21, 4], [27, -5], [27, 5], [24, 15], [34, 20]];
export const BOUNDS = { x0: -41, z0: -23, x1: 49, z1: 45 };
