// Armory: open supply crates and choose weapon finishes. A small studio scene of its own, used the same
// way in VR (controller ray + trigger, A / B) and on desktop (mouse, Space / Esc). Crates are earned in
// matches; the drop odds are printed on the crate panel before anything is opened.
import * as THREE from './three.module.js';
import * as SK from './skins.js';

const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const SPIN_T = 6.2, GAP = 0.215, NCARD = 11, RESULT_AT = 32, NITEMS = 40;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const E = {
  out3: t => 1 - Math.pow(1 - t, 3), out4: t => 1 - Math.pow(1 - t, 4),
  back: t => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

function panel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, fog: false }));
  return { mesh, g: c.getContext('2d'), c, tex, w, h, pw, ph, buttons: [], hover: null };
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
const fmt = (n) => n.toLocaleString('en-US');

export function createArmory(o) {
  // o: { renderer, camera, rig, envScene, makeGun(model), crate (Object3D | null), weapons [{key, name, model}], title,
  //      audio() -> {ctx, master} | null, ctrl {right}, pointerLine, canvas, onExit(), rand (optional, for captures) }
  const S = new THREE.Scene();
  S.background = new THREE.Color(0x06080b);
  S.fog = new THREE.Fog(0x06080b, 6, 14);
  const api = { scene: S, active: false, mode: 'idle' };
  const W = o.weapons, WK = W.map(w => w.key), WBY = Object.fromEntries(W.map(w => [w.key, w]));

  // ---------------------------------------------------------------- studio
  {
    const fc = document.createElement('canvas'); fc.width = fc.height = 1024; const fg = fc.getContext('2d');
    const gr = fg.createRadialGradient(512, 512, 40, 512, 512, 512); gr.addColorStop(0, '#1d2127'); gr.addColorStop(1, '#0b0c0f');
    fg.fillStyle = gr; fg.fillRect(0, 0, 1024, 1024);
    fg.strokeStyle = 'rgba(150,185,220,0.07)'; fg.lineWidth = 2;
    for (let r = 70; r < 512; r += 70) { fg.beginPath(); fg.arc(512, 512, r, 0, Math.PI * 2); fg.stroke(); }
    for (let a = 0; a < 32; a++) { const t = a / 32 * Math.PI * 2; fg.beginPath(); fg.moveTo(512 + Math.cos(t) * 70, 512 + Math.sin(t) * 70); fg.lineTo(512 + Math.cos(t) * 512, 512 + Math.sin(t) * 512); fg.stroke(); }
    const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = 8;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(5, 72), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.5, metalness: 0.45 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.add(floor);
    const wc = document.createElement('canvas'); wc.width = 2048; wc.height = 512; const wg = wc.getContext('2d');
    const wgr = wg.createLinearGradient(0, 0, 0, 512); wgr.addColorStop(0, '#040507'); wgr.addColorStop(0.55, '#10141a'); wgr.addColorStop(1, '#07080a');
    wg.fillStyle = wgr; wg.fillRect(0, 0, 2048, 512);
    for (let i = 0; i < 24; i++) {                                   // vertical light strips + panel seams
      const x = i * (2048 / 24) + 20;
      const sg = wg.createLinearGradient(0, 80, 0, 470); sg.addColorStop(0, 'rgba(90,170,255,0)'); sg.addColorStop(0.5, 'rgba(90,170,255,0.55)'); sg.addColorStop(1, 'rgba(90,170,255,0)');
      wg.fillStyle = sg; wg.fillRect(x, 80, 4, 390);
      wg.fillStyle = 'rgba(255,255,255,0.025)'; wg.fillRect(x + 40, 0, 2, 512);
    }
    const wt = new THREE.CanvasTexture(wc); wt.colorSpace = THREE.SRGBColorSpace; wt.wrapS = THREE.RepeatWrapping; wt.repeat.x = 2;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 4.4, 72, 1, true), new THREE.MeshBasicMaterial({ map: wt, side: THREE.BackSide, toneMapped: false }));
    wall.position.y = 2.2; S.add(wall);
    // display table
    const tm = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.38, metalness: 0.8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.7, 0.66), new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.6, metalness: 0.5 }));
    body.position.set(0, 0.35, -1.05); S.add(body);
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.06, 0.74), tm); top.position.set(0, 0.73, -1.05); top.receiveShadow = true; top.castShadow = true; S.add(top);
    api.strip = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.012, 0.004), new THREE.MeshBasicMaterial({ color: 0x3fb4ff, toneMapped: false }));
    api.strip.position.set(0, 0.72, -0.678); S.add(api.strip);
  }
  S.add(new THREE.HemisphereLight(0x9fb4c8, 0x0b0c0e, 0.35));
  const key = new THREE.SpotLight(0xfff0dd, 22, 9, 0.55, 0.6, 1.6); key.position.set(-1.1, 3.3, 0.5); key.target.position.set(0, 0.95, -1.05);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; S.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 1.5); rim.position.set(1.6, 2.6, -3.6); S.add(rim);
  const fill = new THREE.DirectionalLight(0xffe2c0, 0.55); fill.position.set(2.2, 2.0, 2.0); S.add(fill);
  const glow = new THREE.PointLight(0xffc23d, 0, 2.6, 2); glow.position.set(0, 1.0, -1.05); S.add(glow);

  // ---------------------------------------------------------------- crate (Blender model; lid is a child pivoting on its hinge)
  let crate, lid;
  if (o.crate) {
    crate = o.crate.clone(true);
    crate.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    lid = crate.getObjectByName('lid') || crate.children.find(c => /^lid/.test(c.name));
  } else {                                                           // procedural fallback
    crate = new THREE.Group();
    const cm = new THREE.MeshStandardMaterial({ color: 0x2c331f, roughness: 0.7 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.21, 0.92), cm); b.position.y = 0.105; crate.add(b);
    lid = new THREE.Group(); lid.position.set(0.24, 0.21, 0); crate.add(lid);
    const lm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.92), cm); lm.position.set(-0.24, 0.055, 0); lid.add(lm);
  }
  crate.rotation.y = Math.PI / 2;          // long side faces the player, latches + stencil towards +Z
  crate.position.set(0, 0.765, -1.05); S.add(crate);
  const LID_OPEN = 1.22;
  const setLid = (k) => { if (lid) lid.rotation.z = -LID_OPEN * k; };

  // ---------------------------------------------------------------- display stand for a gun (result / loadout preview)
  const stand = new THREE.Group(); stand.position.set(0, 1.32, -1.02); S.add(stand);
  let shown = null;
  function showGun(wkey, finish, wear) {
    if (shown) { stand.remove(shown); shown = null; }
    if (!wkey) return;
    const g = o.makeGun(WBY[wkey].model || wkey); SK.applySkin(g, finish, wear);
    const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
    const piv = new THREE.Group(); g.position.sub(ctr); piv.add(g);
    piv.scale.setScalar(Math.min(2.4, Math.max(0.62, 0.8 / Math.max(size.x, size.y, size.z))));
    piv.traverse(m => { if (m.isMesh) m.castShadow = true; });
    shown = piv; stand.add(piv); stand.rotation.set(0, Math.PI / 2, 0);
  }

  // ---------------------------------------------------------------- sparks
  const NP = 140, pPos = new Float32Array(NP * 3), pVel = new Float32Array(NP * 3);
  const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.022, color: 0xffc23d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const sparks = new THREE.Points(pGeo, pMat); sparks.frustumCulled = false; S.add(sparks);
  let sparkT = 9;
  function burst(color, power) {
    pMat.color.set(color); sparkT = 0;
    for (let i = 0; i < NP; i++) {
      pPos.set([(Math.random() - 0.5) * 0.7, 1.0, -1.05 + (Math.random() - 0.5) * 0.3], i * 3);
      const a = Math.random() * Math.PI * 2, s = (0.4 + Math.random() * 1.2) * power;
      pVel.set([Math.cos(a) * s * 0.5, 1.2 + Math.random() * 1.8 * power, Math.sin(a) * s * 0.35], i * 3);
    }
    pGeo.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- reel
  const reel = new THREE.Group(); reel.position.set(0, 1.7, -1.46); reel.visible = false; S.add(reel);
  { const bg = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.36), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, toneMapped: false }));
    bg.position.z = -0.01; reel.add(bg);
    const mk = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.36), new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false }));
    mk.position.z = 0.012; reel.add(mk); api.marker = mk;
    for (const sy of [-1, 1]) {
      const tri = new THREE.Mesh(new THREE.CircleGeometry(0.022, 3), mk.material); tri.position.set(0, sy * 0.19, 0.012); tri.rotation.z = sy > 0 ? -Math.PI / 2 : Math.PI / 2; reel.add(tri);
    } }
  const cards = [];
  for (let i = 0; i < NCARD; i++) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 350;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.26), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    reel.add(m); cards.push({ m, c, g: c.getContext('2d'), tex, idx: -1 });
  }
  let items = [], offset = 0, spinD = 0, lastTick = -1, result = null;
  function drawCard(card, it, hi = false) {
    const g = card.g, f = SK.FINISH[it.f], tc = SK.TIERS[f.tier].color;
    g.clearRect(0, 0, 256, 350);
    const bg = g.createLinearGradient(0, 0, 0, 350); bg.addColorStop(0, '#191e25'); bg.addColorStop(1, '#0b0d10');
    rrect(g, 4, 4, 248, 342, 16); g.fillStyle = bg; g.fill();
    g.lineWidth = hi ? 6 : 2; g.strokeStyle = hi ? tc : 'rgba(255,255,255,0.12)'; g.stroke();
    g.save(); rrect(g, 18, 18, 220, 168, 10); g.clip(); g.drawImage(SK.swatch(f, 128), 18, 18, 220, 168);
    const sh = g.createLinearGradient(0, 18, 0, 186); sh.addColorStop(0, 'rgba(255,255,255,0.18)'); sh.addColorStop(0.4, 'rgba(255,255,255,0)'); g.fillStyle = sh; g.fillRect(18, 18, 220, 168); g.restore();
    g.textAlign = 'center'; g.fillStyle = '#ece6da'; g.font = `700 30px ${FONT}`; g.fillText(WBY[it.w].name, 128, 226);
    g.fillStyle = tc; g.font = `700 27px ${FONT}`; g.fillText(f.name, 128, 262);
    g.fillStyle = 'rgba(236,230,218,0.55)'; g.font = `600 21px ${FONT}`; g.fillText(SK.TIERS[f.tier].name.toUpperCase(), 128, 296);
    const band = g.createLinearGradient(0, 316, 0, 346); band.addColorStop(0, tc); band.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = band; g.fillRect(8, 318, 240, 26);
    card.tex.needsUpdate = true;
  }
  function layoutReel() {
    const base = Math.floor(offset / GAP) - (NCARD >> 1);
    for (let t = base; t < base + NCARD; t++) {
      const k = ((t % NCARD) + NCARD) % NCARD, card = cards[k];
      const x = t * GAP - offset; card.m.position.set(x, 0, 0);
      const inRange = t >= 0 && t < items.length;
      card.m.visible = inRange;
      if (inRange && card.idx !== t) { card.idx = t; drawCard(card, items[t]); }
      card.m.material.opacity = 1 - clamp01((Math.abs(x) - 0.72) / 0.32);
    }
  }

  // ---------------------------------------------------------------- panels
  const leftP = panel(0.78, 0.98, 780, 980); leftP.mesh.position.set(-1.02, 1.4, -1.0); leftP.mesh.rotation.y = 0.6; S.add(leftP.mesh);
  const rightP = panel(0.78, 0.98, 780, 980); rightP.mesh.position.set(1.02, 1.4, -1.0); rightP.mesh.rotation.y = -0.6; S.add(rightP.mesh);
  const resP = panel(1.24, 0.44, 1240, 440); resP.mesh.position.set(0, 1.74, -1.48); resP.mesh.visible = false; S.add(resP.mesh);
  const panels = [leftP, rightP, resP];
  function btn(p, x, y, w, h, label, action, opt = {}) {
    const g = p.g, on = opt.enabled !== false, hov = p.hover === action && on;
    rrect(g, x, y, w, h, 18);
    g.fillStyle = !on ? 'rgba(90,90,90,0.55)' : opt.color ? opt.color : hov ? '#ffc070' : '#f2a240'; g.fill();
    if (hov) { g.lineWidth = 4; g.strokeStyle = '#fff3d6'; g.stroke(); }
    g.fillStyle = on ? '#0d1418' : '#2a2a2a'; g.textAlign = 'center';
    g.font = `800 ${opt.size || 50}px ${FONT}`; g.fillText(label, x + w / 2, y + h / 2 + (opt.sub ? 2 : (opt.size || 50) * 0.34));
    if (opt.sub) { g.font = `600 26px ${FONT}`; g.fillText(opt.sub, x + w / 2, y + h / 2 + 36); }
    p.buttons.push({ x, y, w, h, action, enabled: on });
  }
  function frameBg(p, border = 'rgba(255,255,255,0.1)') {
    const g = p.g; g.clearRect(0, 0, p.pw, p.ph); p.buttons = [];
    rrect(g, 4, 4, p.pw - 8, p.ph - 8, 28); g.fillStyle = 'rgba(9,12,16,0.88)'; g.fill(); g.lineWidth = 3; g.strokeStyle = border; g.stroke();
  }
  function drawLeft() {
    const p = leftP, g = p.g, P = SK.profile(), busy = api.mode === 'spin' || api.mode === 'reveal';
    frameBg(p);
    g.textAlign = 'center'; g.fillStyle = '#f3ede2'; g.font = `800 66px ${FONT}`; g.fillText('SUPPLY CRATE', 390, 86);
    g.fillStyle = '#8f98a3'; g.font = `600 30px ${FONT}`; g.fillText(o.title, 390, 126);
    rrect(g, 50, 152, 680, 132, 18); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fill();
    g.beginPath(); g.arc(122, 218, 36, 0, Math.PI * 2); g.fillStyle = '#ffd166'; g.fill();
    g.beginPath(); g.arc(122, 218, 24, 0, Math.PI * 2); g.lineWidth = 5; g.strokeStyle = '#b8862b'; g.stroke();
    g.textAlign = 'left'; g.fillStyle = '#ffd166'; g.font = `800 70px ${FONT}`; g.fillText(fmt(P.tokens), 180, 232);
    const tw = g.measureText(fmt(P.tokens)).width;
    g.fillStyle = '#c9c1b2'; g.font = `600 30px ${FONT}`; g.fillText('tokens', 196 + tw, 232);
    g.textAlign = 'center'; g.font = `600 26px ${FONT}`; g.fillStyle = '#9aa3ad';
    g.fillText(`${SK.CRATE_COST} tokens per crate · you can open ${SK.cratesAffordable()}`, 390, 276);
    btn(p, 50, 306, 680, 128, 'OPEN CRATE', 'open', { enabled: !busy && P.tokens >= SK.CRATE_COST, sub: busy ? 'opening…' : P.tokens >= SK.CRATE_COST ? 'A button / Space' : 'Earn tokens in matches', size: 58 });
    g.textAlign = 'left'; g.fillStyle = '#c9c1b2'; g.font = `700 30px ${FONT}`; g.fillText('DROP ODDS', 60, 486);
    SK.TIERS.forEach((t, i) => {
      const y = 528 + i * 50;
      g.beginPath(); g.arc(76, y - 9, 11, 0, Math.PI * 2); g.fillStyle = t.color; g.fill();
      g.textAlign = 'left'; g.fillStyle = t.color; g.font = `700 32px ${FONT}`; g.fillText(t.name, 100, y);
      g.fillStyle = '#9aa3ad'; g.font = `500 24px ${FONT}`; g.fillText(`${SK.FINISHES.filter(f => f.tier === i).length} finishes`, 290, y);
      g.textAlign = 'right'; g.fillStyle = '#ece6da'; g.font = `700 32px ${FONT}`; g.fillText((t.p * 100).toFixed(t.p < 0.01 ? 1 : t.p < 0.1 ? 1 : 0) + '%', 720, y);
    });
    g.textAlign = 'center'; g.fillStyle = '#7f8893'; g.font = `500 23px ${FONT}`;
    g.fillText('Every finish in a tier is equally likely · the weapon is random', 390, 800);
    g.fillText('Tokens come from matches only — kills, round wins, objectives', 390, 832);
    g.fillText(`Crates opened: ${P.opened} · Collection ${new Set(P.items.map(i => i.w + i.f)).size} / ${SK.FINISHES.length * W.length}`, 390, 864);
    btn(p, 50, 886, 680, 72, 'BACK', 'back', { enabled: !busy, size: 40, color: busy ? null : '#8fa3b5' });
    p.tex.needsUpdate = true;
  }
  let selW = null;
  function drawRight() {
    const p = rightP, g = p.g; frameBg(p);
    g.textAlign = 'center'; g.fillStyle = '#f3ede2'; g.font = `800 54px ${FONT}`; g.fillText('LOADOUT FINISHES', 390, 76);
    W.forEach((w, i) => {
      const y = 104 + i * 76, eq = SK.equipped(w.key), n = SK.itemsFor(w.key).length, hov = p.hover === 'w:' + w.key, sel = selW === w.key;
      rrect(g, 40, y, 700, 66, 12); g.fillStyle = sel ? 'rgba(242,162,64,0.22)' : hov ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.045)'; g.fill();
      if (sel) { g.lineWidth = 3; g.strokeStyle = '#f2a240'; g.stroke(); }
      g.textAlign = 'left'; g.fillStyle = '#ece6da'; g.font = `700 30px ${FONT}`; g.fillText(w.name, 60, y + 43);
      g.fillStyle = '#7f8893'; g.font = `500 22px ${FONT}`; g.fillText(n ? `${n} owned` : '', 250, y + 42);
      g.textAlign = 'right';
      if (eq) {
        g.fillStyle = SK.TIERS[eq.finish.tier].color; g.font = `700 27px ${FONT}`; g.fillText(eq.finish.name, 640, y + 42);
        g.save(); rrect(g, 654, y + 11, 72, 44, 8); g.clip(); g.drawImage(SK.swatch(eq.finish, 128), 654, y + 11, 72, 44); g.restore();
      } else { g.fillStyle = '#6f7782'; g.font = `600 26px ${FONT}`; g.fillText('Factory', 720, y + 42); }
      p.buttons.push({ x: 40, y, w: 700, h: 66, action: 'w:' + w.key, enabled: true });
    });
    g.textAlign = 'center'; g.fillStyle = '#7f8893'; g.font = `500 23px ${FONT}`;
    g.fillText('Select a weapon to cycle through the finishes you own', 390, 104 + W.length * 76 + 34);
    p.tex.needsUpdate = true;
  }
  function drawResult() {
    const p = resP, g = p.g, r = result, f = SK.FINISH[r.f], t = SK.TIERS[f.tier], P = SK.profile();
    frameBg(p, t.color);
    const gl = g.createLinearGradient(0, 0, 0, 440); gl.addColorStop(0, t.color + '44'); gl.addColorStop(0.5, 'rgba(0,0,0,0)'); g.fillStyle = gl; rrect(g, 6, 6, 1228, 428, 26); g.fill();
    g.textAlign = 'center'; g.fillStyle = t.color; g.font = `800 64px ${FONT}`; g.fillText(t.name.toUpperCase(), 620, 76);
    g.fillStyle = '#f3ede2'; g.font = `700 54px ${FONT}`; g.fillText(`${WBY[r.w].name}  |  ${f.name}`, 620, 146);
    g.fillStyle = '#c9c1b2'; g.font = `600 30px ${FONT}`;
    g.fillText(`Condition: ${SK.conditionOf(r.item.wear).name} (${r.item.wear.toFixed(3)})`, 620, 196);
    g.fillStyle = r.dup ? '#ffd166' : '#7fe08a'; g.font = `700 32px ${FONT}`;
    g.fillText(r.dup ? `Duplicate — +${r.refund} tokens${r.upgraded ? ' · kept the better condition' : ''}` : 'New finish added to your collection', 620, 244);
    const isEq = SK.profile().eq[r.w] === r.item.id;
    btn(p, 60, 292, 340, 110, isEq ? 'EQUIPPED' : 'EQUIP', 'equip', { enabled: !isEq, size: 50 });
    btn(p, 450, 292, 340, 110, 'OPEN ANOTHER', 'again', { enabled: P.tokens >= SK.CRATE_COST, size: 44, sub: `${SK.CRATE_COST} tokens` });
    btn(p, 840, 292, 340, 110, 'DONE', 'done', { size: 50, color: '#8fa3b5' });
    p.tex.needsUpdate = true;
  }
  const redraw = () => { drawLeft(); drawRight(); if (resP.mesh.visible && result) drawResult(); };

  // ---------------------------------------------------------------- sound (uses the game's audio context)
  function snd(fn) { const a = o.audio && o.audio(); if (a) try { fn(a.ctx, a.master); } catch (e) { /* audio is optional */ } }
  function tone(ctx, dest, type, f, dur, vol, delay = 0, f1 = null) {
    const os = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
    os.type = type; os.frequency.setValueAtTime(f, t); if (f1) os.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(g); g.connect(dest); os.start(t); os.stop(t + dur + 0.05);
  }
  const sTick = (k) => snd((c, m) => { tone(c, m, 'square', 1500 + k * 500, 0.03, 0.07); tone(c, m, 'sine', 380, 0.05, 0.08); });
  const sLatch = () => snd((c, m) => { tone(c, m, 'square', 900, 0.04, 0.12); tone(c, m, 'square', 700, 0.05, 0.12, 0.09); tone(c, m, 'sine', 110, 0.3, 0.3, 0.12, 60); });
  const sClick = () => snd((c, m) => tone(c, m, 'square', 1200, 0.03, 0.08));
  function sReveal(tier) {
    snd((c, m) => {
      const base = [392, 440, 523.25, 587.33, 659.25][tier];
      const notes = [[0], [0, 4], [0, 4, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16, 19]][tier];
      notes.forEach((n, i) => tone(c, m, 'triangle', base * Math.pow(2, n / 12), 0.9 + tier * 0.25, 0.22, i * 0.09));
      if (tier >= 3) notes.forEach((n, i) => tone(c, m, 'sine', base * 2 * Math.pow(2, n / 12), 1.4, 0.06, 0.05 + i * 0.09));
      if (tier >= 2) {                                               // shimmer swell
        const len = 1.6, b = c.createBuffer(1, c.sampleRate * len, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(i / d.length, 2) * (1 - i / d.length) * 3;
        const s = c.createBufferSource(); s.buffer = b; const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
        const g = c.createGain(); g.gain.value = 0.05 + tier * 0.03; s.connect(hp); hp.connect(g); g.connect(m); s.start();
      }
      if (tier === 4) {                                              // low choir pad under the mythic chord
        [0, 7, 12].forEach(n => { const os = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
          os.type = 'sawtooth'; os.frequency.value = base / 2 * Math.pow(2, n / 12); lp.type = 'lowpass'; lp.frequency.value = 900;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
          os.connect(lp); lp.connect(g); g.connect(m); os.start(t); os.stop(t + 3.3); });
      }
    });
  }

  // ---------------------------------------------------------------- state machine
  let t = 0, lidK = 0, lidFrom = 0, lidTo = 0, lidT = 1, gunK = 0;
  const lidTween = (to) => { lidFrom = lidK; lidTo = to; lidT = 0; };
  const rand = o.rand || SK.secureRandom;
  function startOpen() {
    if (api.mode === 'spin' || api.mode === 'reveal') return;
    const P = SK.profile(); if (P.tokens < SK.CRATE_COST && o.forceTier == null) return;
    const r = SK.openCrate(WK, rand, o.forceTier ?? -1); if (!r) return;
    result = r; selW = null;
    items = []; for (let i = 0; i < NITEMS; i++) items.push(i === RESULT_AT ? r : SK.roll(WK, Math.random));
    for (const c of cards) c.idx = -1;
    offset = 0; spinD = RESULT_AT * GAP + (Math.random() - 0.5) * GAP * 0.8; lastTick = 0;
    reel.visible = true; resP.mesh.visible = false; showGun(null); lidTween(0);
    api.mode = 'spin'; t = 0; sLatch(); layoutReel(); redraw();
  }
  function finishResult() { api.mode = 'result'; resP.mesh.visible = true; reel.visible = false; drawResult(); drawLeft(); drawRight(); }
  function close() { api.mode = 'idle'; resP.mesh.visible = false; reel.visible = false; lidTween(0); gunK = 0; showGun(null); glow.intensity = 0; redraw(); }
  function action(a) {
    sClick();
    if (a === 'open' || a === 'again') startOpen();
    else if (a === 'back') api.exit();
    else if (a === 'done') close();
    else if (a === 'equip' && result) { SK.equip(result.w, result.item.id); drawResult(); drawRight(); }
    else if (a.startsWith('w:')) {
      const wk = a.slice(2), own = SK.itemsFor(wk), cur = SK.profile().eq[wk] || null;
      if (selW === wk) {                                             // second click cycles the finish
        const order = [null, ...own.map(i => i.id)], next = order[(order.indexOf(cur) + 1) % order.length];
        SK.equip(wk, next);
      }
      selW = wk; const eq = SK.equipped(wk);
      if (api.mode === 'result') { resP.mesh.visible = false; reel.visible = false; }
      api.mode = 'preview'; lidTween(0); gunK = 1; showGun(wk, eq ? eq.finish : null, eq ? eq.wear : 0.1);
      stand.position.set(0, 1.32, -1.02); if (shown) shown.scale.multiplyScalar(1);
      drawRight(); drawLeft();
    }
  }

  // ---------------------------------------------------------------- input
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let mouseClick = false, mouseMoved = false, prev = {};
  const edge = (k, v) => { const w = prev[k]; prev[k] = v; return v && !w; };
  function onMove(e) { const r = o.canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouseMoved = true; }
  function onDown(e) { onMove(e); mouseClick = true; }
  function onKey(e) {
    if (!api.active) return;
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (api.mode === 'result') action('again'); else action('open'); }
    if (e.code === 'Escape') { if (api.mode === 'result' || api.mode === 'preview') action('done'); else if (api.mode === 'idle') action('back'); }
  }
  function hitPanels() {
    const hits = ray.intersectObjects(panels.filter(p => p.mesh.visible).map(p => p.mesh));
    if (!hits.length) return null;
    const h = hits[0], p = panels.find(q => q.mesh === h.object), u = h.uv.x * p.pw, v = (1 - h.uv.y) * p.ph;
    const b = p.buttons.find(b => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h);
    return { p, b, d: h.distance };
  }
  function setHover(hp) {
    for (const p of panels) {
      const want = hp && hp.p === p && hp.b && hp.b.enabled ? hp.b.action : null;
      if (p.hover !== want) { p.hover = want; if (p === leftP) drawLeft(); else if (p === rightP) drawRight(); else if (result && resP.mesh.visible) drawResult(); }
    }
  }
  function input(vr) {
    if (vr) {
      const s = o.renderer.xr.getSession(); let trig = false, a = false, b = false;
      if (s) for (const src of s.inputSources) { const gp = src.gamepad; if (gp && src.handedness === 'right') { trig = !!gp.buttons[0]?.pressed; a = !!gp.buttons[4]?.pressed; b = !!gp.buttons[5]?.pressed; } }
      const c = o.ctrl.right;
      if (c) {
        const p0 = c.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion()));
        ray.set(p0, d); const hp = hitPanels(); setHover(hp);
        o.pointerLine.visible = true; o.pointerLine.scale.z = hp ? hp.d : 3;
        if (edge('trig', trig) && hp && hp.b && hp.b.enabled) action(hp.b.action);
      }
      if (edge('a', a)) action(api.mode === 'result' ? 'again' : 'open');
      if (edge('b', b)) { if (api.mode === 'result' || api.mode === 'preview') action('done'); else if (api.mode === 'idle') action('back'); }
    } else if (mouseMoved || mouseClick) {
      ray.setFromCamera(ndc, o.camera); const hp = hitPanels(); setHover(hp); mouseMoved = false;
      o.canvas.style.cursor = hp && hp.b && hp.b.enabled ? 'pointer' : 'default';
      if (mouseClick && hp && hp.b && hp.b.enabled) action(hp.b.action);
      mouseClick = false;
    }
  }

  // ---------------------------------------------------------------- public
  api.enter = () => {
    api.active = true; api.mode = 'idle'; result = null; selW = null;
    for (const f of SK.FINISHES) SK.swatch(f, 128);
    o.rig.position.set(0, 0, 0); o.rig.rotation.set(0, 0, 0); S.add(o.rig);
    if (!o.renderer.xr.isPresenting) { o.camera.position.set(0, 1.66, 0.85); o.camera.rotation.set(-0.15, 0, 0); }   // desktop: step back so both side panels fit
    S.environment = o.envScene.environment; S.environmentIntensity = 0.55;
    if (o.envScene.environmentRotation) S.environmentRotation.copy(o.envScene.environmentRotation);
    o.canvas.addEventListener('pointermove', onMove); o.canvas.addEventListener('pointerdown', onDown); addEventListener('keydown', onKey);
    lidK = 0; setLid(0); glow.intensity = 0; reel.visible = false; resP.mesh.visible = false; showGun(null);
    redraw(); setTimeout(redraw, 400); setTimeout(redraw, 1500);   // swatches arrive asynchronously
  };
  api.exit = () => {
    api.active = false; showGun(null);
    o.canvas.removeEventListener('pointermove', onMove); o.canvas.removeEventListener('pointerdown', onDown); removeEventListener('keydown', onKey);
    o.canvas.style.cursor = ''; o.pointerLine.visible = false;
    o.onExit && o.onExit();
  };
  api.open = startOpen;                    // used by captures
  api.update = (dt) => {
    t += dt;
    input(o.renderer.xr.isPresenting);
    SK.tick(dt);
    if (lidT < 1) { lidT = Math.min(1, lidT + dt / (lidTo > lidFrom ? 0.9 : 0.45)); lidK = lidFrom + (lidTo - lidFrom) * (lidTo > lidFrom ? E.back(lidT) : E.out3(lidT)); setLid(lidK); }
    if (api.mode === 'spin') {
      const p = clamp01(t / SPIN_T); offset = spinD * E.out4(p); layoutReel();
      const idx = Math.floor((offset + GAP / 2) / GAP);
      if (idx !== lastTick) { lastTick = idx; sTick(Math.random()); api.marker.scale.x = 2.2; }
      api.marker.scale.x += (1 - api.marker.scale.x) * Math.min(1, dt * 12);
      if (p >= 1) {
        api.mode = 'reveal'; t = 0;
        const card = cards[((RESULT_AT % NCARD) + NCARD) % NCARD]; drawCard(card, items[RESULT_AT], true);
        const tier = SK.FINISH[result.f].tier; sReveal(tier);
        glow.color.set(SK.TIERS[tier].color); api.strip.material.color.set(SK.TIERS[tier].color);
        lidTween(1);
        showGun(result.w, SK.FINISH[result.f], result.item.wear); gunK = 0;
        setTimeout(() => api.active && burst(SK.TIERS[tier].color, 0.6 + tier * 0.35), 280);
      }
    } else if (api.mode === 'reveal') {
      const tier = SK.FINISH[result.f].tier;
      glow.intensity = (1.5 + tier * 1.6) * E.out3(clamp01(t / 0.5)) * (1 - 0.35 * clamp01((t - 0.8) / 0.8));
      gunK = E.out3(clamp01((t - 0.45) / 1.05));
      if (t > 1.6) finishResult();
    } else if (api.mode === 'idle') {
      glow.intensity *= Math.pow(0.05, dt); api.strip.material.color.lerp(new THREE.Color(0x3fb4ff), Math.min(1, dt * 2));
    }
    if (shown) {
      const rise = api.mode === 'preview' ? 1 : gunK;
      stand.position.y = 0.92 + 0.4 * rise + Math.sin(t * 1.4) * 0.008 * rise;
      shown.visible = rise > 0.02; stand.scale.setScalar(0.25 + 0.75 * rise);
      stand.rotation.y += dt * (api.mode === 'reveal' ? 1.2 : 0.55);
    }
    if (sparkT < 2.2) {
      sparkT += dt;
      for (let i = 0; i < NP; i++) { pVel[i * 3 + 1] -= 2.6 * dt; for (let k = 0; k < 3; k++) pPos[i * 3 + k] += pVel[i * 3 + k] * dt; }
      pGeo.attributes.position.needsUpdate = true; pMat.opacity = Math.max(0, 1 - sparkT / 2.2);
    }
  };
  return api;
}
