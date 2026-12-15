// The Hewer: procedural animation on the Blender rig and the hunting AI (hearing, the lamp beam, sight, hiding, flares, doors).
import * as THREE from './three.module.js';
import * as SkeletonUtils from './SkeletonUtils.js';
import * as LV from './level.js';

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'upperarmL', 'upperarmR', 'forearmL', 'forearmR', 'handL', 'handR', 'fingersL', 'fingersR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
// stooped rest of the stalk (radians about the creature's own right axis; + tilts a bone pointing up backwards, swings one pointing down forwards)
const BASE = { hips: -0.1, spine: -0.3, chest: -0.25, neck: 0.35, head: 0.3, jaw: -0.06, thighL: 0.25, thighR: 0.3, shinL: -0.5, shinR: -0.55, footL: 0.25, footR: 0.25,
  upperarmL: 0.25, upperarmR: 0.3, forearmL: 0.35, forearmR: 0.45, fingersL: 0.15, fingersR: 0.25, handL: 0, handR: 0 };
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();
const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

export function buildHewer(template) {
  const root = SkeletonUtils.clone(template);
  const holder = new THREE.Group(); holder.add(root);
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  const B = {}; let eyes = null, skin = null;
  root.traverse(o => {
    if (o.isBone && BONES.includes(o.name)) B[o.name] = o;
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
    if (o.isMesh && /eyes/.test(o.name)) eyes = o;
    if (o.isSkinnedMesh) skin = o;
  });
  root.updateMatrixWorld(true);
  const qRoot = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const k in B) {   // local axes that turn about the creature's right / up / forward
    const b = B[k]; b.userData.rest = b.quaternion.clone();
    const qb = qRoot.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion())).invert();
    b.userData.ax = AX.map(a => a.clone().applyQuaternion(qb));
  }
  if (eyes) { eyes.material = eyes.material.clone(); eyes.material.emissive = new THREE.Color(0.9, 0.86, 0.66); eyes.material.emissiveIntensity = 0.1; eyes.material.toneMapped = false; }
  if (skin) { skin.material.envMapIntensity = 0; skin.material.color.setRGB(0.44, 0.41, 0.38); skin.material.roughness = 0.82; }   // grimed, less chalky under the lamp
  const footY = B.footL ? B.footL.getWorldPosition(new THREE.Vector3()).y - holder.position.y : 0.08;
  return { holder, root, B, eyes, skin, footY };
}

function setBone(b, rx, ry = 0, rz = 0) {
  if (!b) return;
  const ax = b.userData.ax; b.quaternion.copy(b.userData.rest);
  if (rx) b.quaternion.multiply(_q.setFromAxisAngle(ax[0], rx));
  if (ry) b.quaternion.multiply(_q.setFromAxisAngle(ax[1], ry));
  if (rz) b.quaternion.multiply(_q.setFromAxisAngle(ax[2], rz));
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

const SPEED = { roam: 1.25, investigate: 1.9, hunt: 3.0, search: 1.6, retreat: 3.6, flee: 4.4 };
const INTEREST = ['pit_bottom', 'lamp_room', 'substation', 'main_w', 'junction', 'main_e', 'pump_room', 'stables', 'workings', 'face', 'face_road', 'ret_air', 'first_aid', 'refuge', 'back', 'back_n', 'collapse'];

export class Hewer {
  constructor(model, opts) {
    this.m = model; this.rnd = opts.rnd; this.diff = opts.diff; this.sfx = opts.sfx; this.events = opts.events || (() => { });
    this.x = opts.x; this.z = opts.z; this.yaw = opts.yaw || 0; this.y = 0;
    this.state = 'dormant'; this.stateT = 0; this.target = null; this.path = null; this.pathT = 0; this.pathI = 0;
    this.speed = 0; this.phase = 0; this.anim = { hunch: 1, reach: 0, jaw: 0, scream: 0, lunge: 0, cower: 0, look: 0, tilt: 0, breathe: 0, rest: 1 };
    this.lastSeen = null; this.seenT = 99; this.lostT = 0; this.alertT = 0; this.bashT = 0; this.bashDoor = null;
    this.twitchT = 1; this.twitch = [0, 0, 0]; this.voiceT = 3; this.stepSide = 0; this.menace = 0; this.calmT = 0; this.highT = 0;
    this.awake = false; this.enraged = false; this.frozen = false; this.forceSpeed = 0; this.flareAvoid = []; this.beamHit = 0; this.stuckT = 0; this.moved = 0; this.lastPos = [this.x, this.z];
    this.place();
  }
  place() { this.m.holder.position.set(this.x, this.y, this.z); this.m.holder.rotation.y = this.yaw; }
  go(state, target = null) {
    if (state === this.state && target === this.target) return;
    this.state = state; this.stateT = 0; this.target = target; this.path = null; this.pathT = 0;
  }
  wake(reason) {
    if (this.awake) return; this.awake = true;
    this.sfx.creature('howl', this.x, 1.6, this.z); this.anim.scream = 1.2;
    this.events('wake', reason);
    this.go('roam');
  }
  // a noise: loud 0..1 (radius in metres as it travels the tunnels)
  hear(x, z, radius, kind = '') {
    if (this.state === 'attack' || this.state === 'dash') return;
    const d = Math.hypot(x - this.x, z - this.z);
    const r = radius * this.diff.hearing * (LV.lineClear(this.x, this.z, x, z) ? 1 : 0.6);
    if (d > r) return false;
    if (!this.awake) { this.wake('noise:' + kind); }
    if (this.state === 'chase' || this.state === 'flee') return true;
    if (this.state === 'retreat' && this.stateT < 8) return true;
    const sure = d < r * 0.45 || radius >= 30;
    this.lastSeen = [x, z];
    this.go(sure ? 'hunt' : 'investigate', [x, z]);
    this.alertT = 0.6; this.sfx.creature('click', this.x, 1.6, this.z);
    return true;
  }
  // ---------------- senses ----------------
  sees(P) {
    const dx = P.x - this.x, dz = P.z - this.z, d = Math.hypot(dx, dz);
    if (d > 26) return false;
    if (P.hidden && !(this.state === 'chase' && this.seenT < 1.5)) return d < 0.9;
    const fwd = Math.cos(angDiff(this.yaw, yawTo(dx, dz)));
    const beamOnMe = P.lampOn && this.beamHit > 0.15;
    if (!beamOnMe && fwd < 0.2 && d > 2.2) return false;
    let range = P.lampOn ? 22 : (P.lit ? 13 : 3.2);
    if (P.crouch && !P.lampOn) range *= 0.6;
    if (beamOnMe) range = 26;
    range *= this.diff.sight;
    if (d > range) return false;
    return LV.lineClear(this.x, this.z, P.x, P.z);
  }
  // how much the cap lamp lights the creature (0..1): drives detection and the eyeshine
  beam(P) {
    if (!P.lampOn || P.lampPower < 0.05) return 0;
    const hx = this.x - P.cx, hy = 1.55 - P.cy, hz = this.z - P.cz, d = Math.hypot(hx, hy, hz);
    if (d > 24) return 0;
    const cos = (hx * P.dir.x + hy * P.dir.y + hz * P.dir.z) / d;
    const c0 = Math.cos(0.42);
    if (cos < c0) return 0;
    if (!LV.lineClear(P.cx, P.cz, this.x, this.z)) return 0;
    return clamp((cos - c0) / (1 - c0) * 1.6, 0, 1) * clamp(1 - d / 24, 0, 1) * P.lampPower;
  }
  // ---------------- main update ----------------
  update(dt, P, world) {
    if (this.frozen) {   // directed shots: the pose and the eyes only, no AI
      this.stateT += dt; this.beamHit = this.beam(P); this.speed = this.forceSpeed;
      this.place(); this.animate(dt, P); this.place(); return;
    }
    this.stateT += dt; this.alertT -= dt; this.pathT -= dt;
    this.beamHit = this.beam(P);
    const dP = Math.hypot(P.x - this.x, P.z - this.z);
    if (this.state !== 'dormant' && this.state !== 'attack' && this.state !== 'dash') {
      const seen = P.alive && this.sees(P);
      if (seen) { this.seenT = 0; this.lastSeen = [P.x, P.z]; } else this.seenT += dt;
      // flares: a burning flare near it or in the player's hand drives it off
      const fl = world.flares.find(f => f.life > 0 && Math.hypot(f.x - this.x, f.z - this.z) < (f.held ? 4.2 : 5.0));
      if (fl && this.state !== 'flee') { this.go('flee', [fl.x, fl.z]); this.sfx.creature('screech', this.x, 1.6, this.z); this.anim.cower = 1; this.events('flee'); }
      else if (seen && P.alive && !['chase', 'flee', 'retreat'].includes(this.state)) {
        this.go('chase'); this.sfx.creature('screech', this.x, 1.6, this.z); this.anim.scream = 0.9; this.events('spotted');
      }
    } else if (this.state === 'dormant') {
      if (this.beamHit > 0.3 && dP < 18) this.wake('beam');
    }
    // menace pacing (the director reads it)
    const close = this.awake && dP < 14 ? 1 : 0;
    this.menace = clamp(this.menace + (close * (this.state === 'chase' ? 0.5 : 0.18) - 0.06) * dt, 0, 1);
    if (dP < 22) this.calmT = 0; else this.calmT += dt;
    this.highT = this.menace > 0.8 ? this.highT + dt : 0;

    let speed = 0, goal = null;
    switch (this.state) {
      case 'dormant': break;
      case 'roam': {
        if (!this.target || this.arrived()) {
          if (this.target && this.stateT < 400 && this.waitT === undefined) { this.waitT = 1.5 + this.rnd() * 3.5; }
          if (this.waitT !== undefined) { this.waitT -= dt; this.anim.look = 1; if (this.waitT > 0) break; this.waitT = undefined; }
          this.target = this.pickRoam(P, world); this.path = null;
        }
        goal = this.target; speed = SPEED.roam * this.diff.speed; break;
      }
      case 'investigate': case 'hunt': case 'search': {
        if (this.arrived()) {
          if (this.state === 'search' || this.state === 'investigate') {
            this.anim.look = 1;
            if (this.state === 'investigate' && this.stateT > 2 && !this.lookT) this.lookT = 2.5 + this.rnd() * 3;
            if (this.lookT !== undefined) { this.lookT -= dt; if (this.lookT <= 0) { this.lookT = undefined; this.go(this.state === 'investigate' ? 'roam' : 'search', this.searchPoint(P)); } }
            if (this.state === 'search' && this.stateT > 9) this.go('roam');
          } else { this.go('search', this.searchPoint(P)); this.searchStart = this.lastSeen; }
          break;
        }
        goal = this.target; speed = SPEED[this.state] * this.diff.speed; break;
      }
      case 'chase': {
        if (!P.alive) { this.go('roam'); break; }
        if (this.seenT > 2.6) { this.go('hunt', this.lastSeen); break; }
        goal = this.seenT < 0.3 ? [P.x, P.z] : this.lastSeen; speed = this.diff.chase;
        if (dP < 1.05 && this.seenT < 0.5 && !P.hidden) { this.go('attack'); this.events('attack'); }
        break;
      }
      case 'dash': goal = this.target; speed = 4.3; if (this.arrived()) this.go('roam'); break;   // scripted crossing (the first sighting)
      case 'attack': speed = 0; this.anim.lunge = Math.min(1, this.anim.lunge + dt * 4); break;
      case 'retreat': case 'flee': {
        if (!this.target || this.state === 'flee' && this.stateT < 0.05) this.target = this.farPoint(this.target || [P.x, P.z]);
        goal = this.target; speed = SPEED[this.state] * this.diff.speed;
        if (this.arrived() || this.stateT > (this.state === 'flee' ? 7 : 22)) this.go('roam');
        break;
      }
    }
    // director nudges
    if (this.awake && ['roam', 'search'].includes(this.state)) {
      if (this.enraged && this.stateT > 6) { this.go('hunt', [P.x + (this.rnd() - 0.5) * 4, P.z + (this.rnd() - 0.5) * 4]); }
      else if (this.calmT > this.diff.calm) { this.calmT = 0; this.go('investigate', this.nearPlayer(P)); this.events('nudge'); }
    }
    if (this.highT > 40 && this.state !== 'chase' && this.state !== 'attack') { this.highT = 0; this.menace = 0.4; this.go('retreat', this.farPoint([P.x, P.z])); }

    // ----- movement along the path -----
    this.moved = 0;
    if (this.bashT > 0) {   // forcing a shut door
      this.bashT -= dt; speed = 0; this.anim.reach = 1;
      if (this.bashT <= 0 && this.bashDoor) { this.bashDoor.target = 1; this.bashDoor.forced = true; this.events('door', this.bashDoor); this.bashDoor = null; }
    } else if (goal && speed > 0) this.move(goal, speed, dt, world);
    this.speed = lerp(this.speed, this.moved / Math.max(dt, 1e-4), Math.min(1, dt * 6));
    if (!Number.isFinite(this.speed)) this.speed = 0;
    this.animate(dt, P);
    this.place();
    this.voice(dt, P);
  }
  arrived() { return this.target && Math.hypot(this.target[0] - this.x, this.target[1] - this.z) < 0.9; }
  move(goal, speed, dt, world) {
    if (!this.path || this.pathT <= 0 || this.pathGoal !== goal) {
      const avoid = world.flares.filter(f => f.life > 0);
      const cost = avoid.length ? (i, j) => { const x = LV.cellX(i), z = LV.cellZ(j); for (const f of avoid) if (Math.hypot(x - f.x, z - f.z) < 4.5) return 40; return 0; } : null;
      this.path = LV.findPath(this.x, this.z, goal[0], goal[1], { cost }); this.pathI = 1; this.pathGoal = goal;
      this.pathT = this.state === 'chase' ? 0.25 : 1.2;
      if (!this.path) { this.moved = 0; if (this.state !== 'chase') this.target = null; return; }
    }
    let wp = this.path[Math.min(this.pathI, this.path.length - 1)];
    while (this.pathI < this.path.length - 1 && Math.hypot(wp[0] - this.x, wp[1] - this.z) < 0.5) { this.pathI++; wp = this.path[this.pathI]; }
    if (this.state === 'chase' && this.seenT < 0.3 && LV.lineClear(this.x, this.z, goal[0], goal[1])) wp = goal;
    const dx = wp[0] - this.x, dz = wp[1] - this.z, d = Math.hypot(dx, dz);
    if (d < 1e-3) { this.moved = 0; return; }
    const want = yawTo(dx, dz), turn = (speed > 2.5 ? 6 : 3.2) * dt;
    const da = angDiff(this.yaw, want); this.yaw += clamp(da, -turn, turn);
    const k = Math.max(0.25, Math.cos(Math.min(Math.abs(da), 1.5)));   // slow down to turn
    const step = Math.min(d, speed * k * dt);
    let nx = this.x + dx / d * step, nz = this.z + dz / d * step;
    // shut door ahead: stop and force it
    const r = LV.regionAt(nx + dx / d * 0.45, nz + dz / d * 0.45);
    const D = r && LV.state.doors[r.name];
    if (D && D.open < 0.6) { this.bashT = (D.d.kind === 'steel' ? 2.6 : 1) * (this.state === 'chase' ? 0.6 : 1.4); this.bashDoor = D; this.sfx.door('bang', D.d.x0 + 1, 1, D.d.z); this.moved = 0; return; }
    const c = LV.collide(nx, nz, 0.3, true);
    this.moved = Math.hypot(c.x - this.x, c.z - this.z);
    this.x = c.x; this.z = c.z;
    // unstick: if it keeps pushing without progress, repath
    this.stuckT = this.moved < speed * dt * 0.2 ? this.stuckT + dt : 0;
    if (this.stuckT > 1.2) {   // repath; if that keeps failing, give up on this goal
      this.stuckT = 0; this.path = null; this.pathT = 0; this.stuckN = (this.stuckN || 0) + 1;
      if (this.state === 'roam') this.target = null;
      if (this.stuckN >= 3) { this.stuckN = 0; if (this.state !== 'chase') this.go('roam'); const c = LV.collide(this.x + (this.rnd() - 0.5) * 0.6, this.z + (this.rnd() - 0.5) * 0.6, 0.3, true); this.x = c.x; this.z = c.z; }
    } else if (this.moved > speed * dt * 0.5) this.stuckN = 0;
  }
  pickRoam(P, world) {
    // menace pacing: when the player has been left alone, drift their way; otherwise wander the interest points
    const toward = this.rnd() < (0.3 + 0.4 * this.diff.aggro) * (this.menace < 0.5 ? 1 : 0.3);
    if (toward) return this.nearPlayer(P, 10 + this.rnd() * 14);
    const r = LV.regionByName[INTEREST[Math.floor(this.rnd() * INTEREST.length)]];
    return LV.randomPointIn(r, this.rnd);
  }
  nearPlayer(P, rad = 7) {
    for (let k = 0; k < 20; k++) {
      const a = this.rnd() * Math.PI * 2, x = P.x + Math.cos(a) * rad * (0.6 + this.rnd() * 0.4), z = P.z + Math.sin(a) * rad * (0.6 + this.rnd() * 0.4);
      if (LV.walkable(x, z, true)) return [x, z];
    }
    return [P.x, P.z];
  }
  searchPoint(P) {
    const c = this.lastSeen || [this.x, this.z];
    for (let k = 0; k < 20; k++) { const x = c[0] + (this.rnd() - 0.5) * 9, z = c[1] + (this.rnd() - 0.5) * 9; if (LV.walkable(x, z, true)) return [x, z]; }
    return c;
  }
  farPoint(from) {
    let best = null, bd = -1;
    for (let k = 0; k < 10; k++) {
      const r = LV.regionByName[INTEREST[Math.floor(this.rnd() * INTEREST.length)]], p = LV.randomPointIn(r, this.rnd);
      const d = Math.hypot(p[0] - from[0], p[1] - from[1]) - 0.3 * Math.hypot(p[0] - this.x, p[1] - this.z);
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }
  // ---------------- sound ----------------
  voice(dt, P) {
    this.voiceT -= dt;
    if (this.state === 'dormant') return;
    if (this.voiceT <= 0) {
      const hunting = ['chase', 'hunt'].includes(this.state);
      this.voiceT = (hunting ? 1.2 : 3.5) + this.rnd() * (hunting ? 2 : 6);
      this.sfx.creature(this.rnd() < 0.55 ? 'click' : 'growl', this.x, 1.6, this.z);
      this.anim.jawT = 0.5;
    }
  }
  // ---------------- animation ----------------
  animate(dt, P) {
    const A = this.anim, B = this.m.B, v = this.speed;
    // dormant: squatting on its haunches over something on the floor, slowly gnawing; it rises when it wakes
    A.rest = lerp(A.rest ?? 1, this.state === 'dormant' ? 1 : 0, Math.min(1, dt * (this.state === 'dormant' ? 3 : 1.7)));
    const rest = A.rest, K = (a, b) => a + (b - a) * rest, W = 1 - rest;
    const run = clamp((v - 1.8) / 2.0, 0, 1);
    const f = 0.85 + v * 0.36;
    const prev = this.phase;
    this.phase += Math.PI * 2 * f * dt * (v > 0.05 ? 1 : 0);
    // footfalls
    if (v > 0.2 && Math.floor(prev / Math.PI) !== Math.floor(this.phase / Math.PI)) { this.sfx.creature('step', this.x, 0.05, this.z, run); this.stepSide ^= 1; }
    A.look = Math.max(0, A.look - dt * 0.6); A.scream = Math.max(0, A.scream - dt); A.cower = Math.max(0, A.cower - dt * 0.4);
    if (this.state !== 'attack') A.lunge = Math.max(0, A.lunge - dt * 2);
    A.reach = lerp(A.reach, this.state === 'chase' ? 1 : this.bashT > 0 ? 1 : 0, Math.min(1, dt * 4));
    A.breathe += dt * (1.2 + run * 2);
    this.twitchT -= dt;
    if (this.twitchT <= 0) { this.twitchT = 0.3 + this.rnd() * (this.state === 'dormant' ? 4 : 2); this.twitch = [(this.rnd() - 0.5) * 0.5, (this.rnd() - 0.5) * 0.9, (this.rnd() - 0.5) * 0.7]; }
    A.tw = A.tw || [0, 0, 0];
    for (let i = 0; i < 3; i++) A.tw[i] = lerp(A.tw[i], this.twitch[i], Math.min(1, dt * 18));   // snappy, insect-like head jerks
    const s = Math.sin(this.phase), c = Math.cos(this.phase), amp = clamp(v / 1.3, 0, 1);
    const hunch = 1 + run * 0.55 + A.lunge * 0.5;
    const br = Math.sin(A.breathe) * 0.04;
    const scream = clamp(A.scream, 0, 1);
    // spine
    const gnaw = Math.sin(this.stateT * 2.3) * 0.5 + 0.5;
    setBone(B.hips, K(BASE.hips * hunch + s * 0.04 * amp, -0.35), 0, s * 0.06 * amp * W);
    setBone(B.spine, K(BASE.spine * hunch - run * 0.1 + br * 0.5, -0.3 + br), s * 0.08 * amp * W, 0);
    setBone(B.chest, K(BASE.chest * hunch + br + scream * 0.25, -0.2 + br * 1.5 + scream * 0.4), -s * 0.12 * amp * W, A.tw[2] * 0.15);
    const lookUp = run * 0.35 + A.lunge * 0.3 + scream * 0.3;
    setBone(B.neck, K(BASE.neck + lookUp + A.tw[0] * 0.3, 0.1 + A.tw[0] * 0.2 + scream * 0.5), A.tw[1] * 0.4 * (1 - run) + (A.look ? Math.sin(this.stateT * 1.3) * 0.5 * A.look : 0), A.tw[2] * 0.3);
    setBone(B.head, K(BASE.head + scream * 0.45 + A.tw[0] * 0.4, -0.4 - gnaw * 0.12 + scream * 0.6), A.tw[1] * 0.5, A.tw[2] * 0.6 + (A.look ? Math.sin(this.stateT * 0.9) * 0.35 * A.look : 0));
    A.jawT = Math.max(0, (A.jawT || 0) - dt);
    const jaw = -0.06 - Math.max(scream * 0.95, A.lunge * 0.9, run * 0.3 + Math.sin(this.phase * 2) * 0.05 * run, A.jawT > 0 ? Math.sin(A.jawT * 12) * 0.25 + 0.2 : 0);
    setBone(B.jaw, K(jaw, -0.08 - gnaw * 0.32 - scream * 0.8));
    // legs: long, uneven strides
    const tA = (0.3 + 0.25 * run) * amp, kA = (0.45 + 0.4 * run) * amp;
    setBone(B.thighL, K(BASE.thighL * hunch * 0.9 + s * tA, 2.0));
    setBone(B.thighR, K(BASE.thighR * hunch * 0.9 - s * tA * 0.85, 1.9), 0, 0.12 * rest);
    setBone(B.shinL, K(BASE.shinL - Math.max(0, c) * kA - run * 0.2, -2.15));
    setBone(B.shinR, K(BASE.shinR - Math.max(0, -c) * kA * 0.9 - run * 0.2, -2.05));
    setBone(B.footL, K(BASE.footL + Math.max(0, c) * 0.25 * amp - s * 0.15 * amp, 0.5));
    setBone(B.footR, K(BASE.footR + Math.max(0, -c) * 0.25 * amp + s * 0.15 * amp, 0.55));
    // arms: loose, lagging swing; reaching when it runs, raised when it lunges, over the head when it cowers
    const reach = Math.max(A.reach * 0.9, A.lunge * 1.3);
    const cow = clamp(A.cower, 0, 1);
    setBone(B.upperarmL, K(lerp(BASE.upperarmL - Math.sin(this.phase - 0.5) * 0.3 * amp, 1.0 + Math.sin(this.phase) * 0.25, reach) + cow * 1.6, 1.15 + gnaw * 0.1), 0, K(-0.1 - reach * 0.15 - scream * 0.5, 0.15));
    setBone(B.upperarmR, K(lerp(BASE.upperarmR + Math.sin(this.phase - 0.5) * 0.3 * amp, 1.05 - Math.sin(this.phase) * 0.25, reach) + cow * 1.5, 1.35 - gnaw * 0.15), 0, K(0.1 + reach * 0.15 + scream * 0.5, -0.12));
    setBone(B.forearmL, K(BASE.forearmL + 0.2 * Math.max(0, Math.sin(this.phase - 1.1)) * amp + reach * 0.1 + cow * 1.2, 0.35));
    setBone(B.forearmR, K(BASE.forearmR + 0.2 * Math.max(0, -Math.sin(this.phase - 1.1)) * amp + reach * 0.1 + cow * 1.2, 0.75 + gnaw * 0.35));
    const claw = reach > 0.3 ? -0.25 : BASE.fingersL + Math.sin(A.breathe * 2.3) * 0.05;
    setBone(B.fingersL, K(claw, 0.75)); setBone(B.fingersR, K(claw + 0.08, 0.55 + gnaw * 0.3));
    // body bob and lean into turns
    this.y = -0.03 * Math.abs(c) * amp - run * 0.06;
    if (rest > 0.002) {   // keep the feet on the floor while it squats (or rises)
      const h = this.m.holder; h.position.y = 0; h.updateMatrixWorld(true);
      const yl = B.footL ? B.footL.getWorldPosition(_v).y : 0.08, yr = B.footR ? B.footR.getWorldPosition(_v).y : 0.08;
      this.y = K(this.y, (this.m.footY ?? 0.08) - Math.min(yl, yr));
    }
    // eyeshine: pale glints when the lamp finds it
    if (this.m.eyes) this.m.eyes.material.emissiveIntensity = 0.06 + this.beamHit * 3.2;
  }
}
