// Free trial + one-time "Full Game" in-app purchase for Dream Layers Studio WebXR PWAs on the Meta Horizon Store.
// Meta Horizon OS sells add-ons in Store-installed WebXR PWAs through the Digital Goods API + Payment Request API
// (https://developers.meta.com/vr/documentation/web/ps-iap/). The game is a free download; after the trial the
// player buys the durable add-on with SKU `full_game` once and owns the whole game. Owned state is re-read from the
// Store on every launch; an offline launch of a Store copy falls back to the last answer the Store gave.
//
// Usage in a game:   import { createUnlock } from './unlock.js';
//   const UNLOCK = createUnlock({ id: 'blackdamp', title: 'BLACKDAMP', accent: '#d6a050', trialSeconds: 480,
//                                 endXR: () => renderer.xr.getSession()?.end(), enterVR: () => enterVR() });
//                                 vr: () => renderer.xr.isPresenting ? { THREE, renderer, camera, rig } : null, free: { run } });
//   While a headset session runs the panel is a board inside the scene: the session is never ended for it (an installed
//   Quest app has no visible 2D window, ending the session looks like a freeze).
//   in update(dt):    if (UNLOCK.gate(dt, isPlaying)) return;      // counts trial time, pauses the game once it runs out
//   anywhere:         UNLOCK.full (bool), UNLOCK.offer('reason')  // open the unlock panel by hand (locked content)
const SKU = 'full_game';
const BILLING = 'https://quest.meta.com/billing';

const T = {
  en: { over: 'Trial over', locked: 'Full game only', body: 'You have played the free part of {t}. Unlock the full game once and keep it forever.', buy: 'Unlock full game', restore: 'Restore purchase', later: 'Not now', thanks: 'Full game unlocked. Thank you!', go: 'Continue in VR', back: 'Continue', noStore: 'Purchases work in the copy installed from the Meta Horizon Store.', fail: 'The purchase did not go through. Nothing was charged.', none: 'No purchase found for this account.', wait: 'Opening the Store\u2026', left: 'Free trial: {m} min left', free: 'Play the free mode', slow: 'The Store did not answer. Try again in a moment.' },
  tr: { over: 'Deneme s\u00fcresi bitti', locked: 'Sadece tam s\u00fcr\u00fcmde', body: '{t} oyununun \u00fccretsiz b\u00f6l\u00fcm\u00fcn\u00fc oynad\u0131n. Tam oyunu bir kez a\u00e7, sonsuza dek senin olsun.', buy: 'Tam oyunu a\u00e7', restore: 'Sat\u0131n al\u0131m\u0131 geri y\u00fckle', later: '\u015eimdi de\u011fil', thanks: 'Tam oyun a\u00e7\u0131ld\u0131. Te\u015fekk\u00fcrler!', go: 'VR\u2019da devam et', back: 'Devam', noStore: 'Sat\u0131n alma, Meta Horizon Store\u2019dan kurulan kopyada \u00e7al\u0131\u015f\u0131r.', fail: 'Sat\u0131n alma tamamlanmad\u0131. \u00dccret al\u0131nmad\u0131.', none: 'Bu hesapta sat\u0131n al\u0131m bulunamad\u0131.', wait: 'Store a\u00e7\u0131l\u0131yor\u2026', left: '\u00dccretsiz deneme: {m} dk kald\u0131', free: '\u00dccretsiz modu oyna', slow: 'Store yan\u0131t vermedi. Biraz sonra yeniden dene.' },
};

export function createUnlock(o) {
  const L = T[(navigator.language || 'en').slice(0, 2).toLowerCase()] || T.en;
  const Q = new URLSearchParams(location.search);
  const dev = ['localhost', '127.0.0.1'].includes(location.hostname) && !Q.has('trial');   // local builds: captures and tests
  if (['localhost', '127.0.0.1'].includes(location.hostname) && Q.get('trialsec')) o.trialSeconds = +Q.get('trialsec');   // tests only
  const kOwn = 'dl_full_' + o.id, kTrial = 'dl_trial_' + o.id;
  let svc = null, owned = dev, price = '', locked = false, panel = null, board = null, turnNo = 0, busy = false, saveT = 0;
  let used = +(localStorage.getItem(kTrial) || 0);

  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);   // the Store may stay silent; the player must not wait on it
  const service = async () => {
    if (svc) return svc;
    if (!('getDigitalGoodsService' in window)) return null;
    try { svc = await within(window.getDigitalGoodsService(BILLING), 8000); } catch (e) { svc = null; }
    return svc;
  };
  const readOwned = async () => {
    const s = await service(); if (!s) return null;
    try { const list = await within(s.listPurchases(), 8000); const has = list.some(p => p.itemId === SKU); localStorage.setItem(kOwn, has ? '1' : '0'); return has; }
    catch (e) { return localStorage.getItem(kOwn) === '1'; }   // offline: the Store's last answer for this copy
  };
  const init = async () => {
    if (dev) return;
    const has = await readOwned(); if (has) owned = true;
    const s = await service();
    if (s) { try { const d = await within(s.getDetails([SKU]), 8000); const it = d && d.find(x => x.itemId === SKU); if (it && it.price) price = new Intl.NumberFormat(navigator.language, { style: 'currency', currency: it.price.currency }).format(+it.price.value); } catch (e) { } }
    if (owned && panel) hide(); else if (board) board.draw();
  };

  const css = `#dlunlock{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(4,5,7,.88);backdrop-filter:blur(6px);font:16px/1.45 system-ui,sans-serif;color:#eef0f2;text-align:center}
#dlunlock,#dlunlock *{pointer-events:auto;visibility:visible}
#dlunlock .in{position:relative;max-width:520px;padding:34px 30px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(#14171c,#0b0d10);box-shadow:0 30px 80px #000}
#dlunlock h1{margin:0;font-size:40px;letter-spacing:.06em}#dlunlock h2{margin:6px 0 16px;color:var(--ac);font-size:18px;letter-spacing:.14em;text-transform:uppercase}
#dlunlock p{opacity:.85;margin:0 0 22px}#dlunlock button{display:block;width:100%;margin:10px 0 0;padding:15px;border:0;font:700 17px system-ui,sans-serif;cursor:pointer;background:rgba(255,255,255,.08);color:#eef0f2}
#dlunlock button.main{background:var(--ac);color:#0b0d10;font-size:19px}#dlunlock button:disabled{opacity:.5}#dlunlock .msg{min-height:22px;margin-top:14px;font-size:14px;opacity:.75}`;
  // ---------- the board inside the headset ----------
  function openBoard(v, reason) {
    const { THREE, renderer, camera, rig } = v, W = 1000, H = 760, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const top = (m) => { m.renderOrder = 9000; m.frustumCulled = false; return m; }, flat = { depthTest: false, depthWrite: false, fog: false, toneMapped: false, transparent: true };
    const root = new THREE.Group(), mesh = top(new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.95), new THREE.MeshBasicMaterial({ map: tex, ...flat })));
    const dim = top(new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), new THREE.MeshBasicMaterial({ color: 0x030405, opacity: 0.72, side: THREE.BackSide, ...flat }))); dim.renderOrder = 8990;
    root.add(dim, mesh); root.userData.unlockBoard = true;
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'), c = camera.position; root.position.set(c.x, 0, c.z); root.rotation.y = e.y; dim.position.y = c.y; mesh.position.set(0, Math.max(0.9, c.y - 0.08), -1.5); rig.add(root);
    const wrap = (txt, y, w, lh) => { let line = ''; for (const word of txt.split(' ')) { if (g.measureText(line + word).width > w && line) { g.fillText(line.trim(), W / 2, y); y += lh; line = ''; } line += word + ' '; } g.fillText(line.trim(), W / 2, y); return y + lh; };
    const b = { mesh, msg: '', hover: null, done: false, btns: [] };
    b.draw = () => {
      const f = (w, px) => `${w} ${px}px system-ui, sans-serif`; g.clearRect(0, 0, W, H); g.fillStyle = '#0e1115'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 34); g.fill(); g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = 3; g.stroke();
      g.textAlign = 'center'; g.fillStyle = '#eef0f2'; g.font = f(700, 76); g.fillText(o.title, W / 2, 100); g.fillStyle = o.accent || '#ff8a2a'; g.font = f(700, 36); g.fillText(b.done ? L.thanks : reason === 'trial' ? L.over : L.locked, W / 2, 156);
      let y = 212; if (!b.done) { g.fillStyle = '#c9ced4'; g.font = f(400, 31); y = wrap(L.body.replace('{t}', o.title), y, 860, 40); }
      const list = b.done ? [['go', L.back, true]] : [['buy', L.buy + (price ? ' \u2014 ' + price : ''), true], ...(o.free ? [['free', L.free]] : []), ['restore', L.restore], ...(reason === 'trial' ? [] : [['later', L.later]])];
      const h = 84, gap = 14; y = H - 66 - list.length * (h + gap); b.btns = list.map(([id, label, main]) => {
        const wait = busy && (id === 'buy' || id === 'restore'), r = { id, x: 90, y, w: W - 180, h }; g.globalAlpha = wait ? 0.4 : 1;
        g.fillStyle = main ? (o.accent || '#ff8a2a') : b.hover === id ? 'rgba(255,255,255,.26)' : 'rgba(255,255,255,.12)'; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 18); g.fill(); if (b.hover === id) { g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); }
        g.fillStyle = main ? '#0b0d10' : '#eef0f2'; g.font = f(700, 38); g.fillText(label, W / 2, y + 55); g.globalAlpha = 1; y += h + gap; return r;
      });
      g.fillStyle = '#c9ced4'; g.font = f(500, 27); g.fillText(b.msg, W / 2, H - 28); tex.needsUpdate = true;
    };
    const ray = new THREE.Raycaster(), p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), hands = [0, 1].map(i => {
      const h = renderer.xr.getController(i), line = top(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: o.accent || '#ff8a2a', ...flat }))); line.visible = false; h.add(line);
      const at = () => { h.getWorldPosition(p0); h.getWorldQuaternion(q0); ray.set(p0, new THREE.Vector3(0, 0, -1).applyQuaternion(q0)); const k = ray.intersectObject(mesh)[0]; line.visible = h.visible; line.scale.z = k ? k.distance : 2.5; if (!k) return null; const u = k.uv.x * W, w = (1 - k.uv.y) * H; return b.btns.find(r => u >= r.x && u <= r.x + r.w && w >= r.y && w <= r.y + r.h) || null; };
      const sel = () => { const r = at(); if (r && performance.now() - born > 350) press(r.id); }; h.addEventListener('select', sel); return { h, line, at, sel };
    });
    const born = performance.now(); let frame = 0;
    mesh.onBeforeRender = () => { if (performance.now() - frame < 11) return; frame = performance.now(); let n = null; for (const h of hands) { const r = h.at(); if (r) n = r.id; } if (n !== b.hover) { b.hover = n; b.draw(); } };   // needs no hook in the game loop
    b.close = () => { hands.forEach(h => { h.h.removeEventListener('select', h.sel); h.h.remove(h.line); h.line.geometry.dispose(); }); root.removeFromParent(); tex.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); dim.geometry.dispose(); dim.material.dispose(); };
    const ses = renderer.xr.getSession(); if (ses) ses.addEventListener('end', () => { if (board === b) { board.close(); board = null; if (locked) show(reason); } }, { once: true });
    b.draw(); return b;
  }
  function show(reason) {
    if (panel || board) return;
    let v = null; try { v = o.vr && o.vr(); } catch (e) { }
    if (v) { board = openBoard(v, reason); return; }
    try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { }   // the Store dialog and this panel are 2D
    if (!document.getElementById('dlunlock-css')) { const st = document.createElement('style'); st.id = 'dlunlock-css'; st.textContent = css; document.head.appendChild(st); }
    panel = document.createElement('div'); panel.id = 'dlunlock'; panel.style.setProperty('--ac', o.accent || '#ff8a2a');
    panel.innerHTML = `<div class="in"><h1>${o.title}</h1><h2>${reason === 'trial' ? L.over : L.locked}</h2><p>${L.body.replace('{t}', o.title)}</p>
      <button class="main" data-u="buy">${L.buy}${price ? ' \u2014 ' + price : ''}</button><button data-u="restore">${L.restore}</button>${reason === 'trial' ? '' : `<button data-u="later">${L.later}</button>`}<div class="msg"></div></div>`;
    panel.addEventListener('click', onClick); document.body.appendChild(panel);
  }
  function hide() { if (panel) { panel.remove(); panel = null; } if (board) { board.close(); board = null; } busy = false; turnNo++; locked = false; }
  const say = (t) => { const m = panel && panel.querySelector('.msg'); if (m) m.textContent = t; if (board) { board.msg = t; board.draw(); } };
  function unlocked() {
    owned = true; locked = false; localStorage.setItem(kOwn, '1');
    if (board) { board.done = true; board.msg = ''; board.draw(); }
    if (panel) panel.querySelector('.in').innerHTML = `<h1>${o.title}</h1><h2>${L.thanks}</h2><button class="main" data-u="go">${o.enterVR && navigator.xr ? L.go : L.back}</button>`;
    o.onUnlock && o.onUnlock();
  }
  const onClick = (e) => { const b = e.target.closest('[data-u]'); if (b) press(b.dataset.u); };
  async function press(a) {
    if (a === 'later') { hide(); return; }      // always works, also while the Store is thinking
    if (a === 'free') { hide(); o.free.run(); return; }
    if (a === 'go') { const inVR = !!board; hide(); if (!inVR && o.enterVR && navigator.xr) o.enterVR(); return; }
    if (busy) return;
    const my = ++turnNo, mine = () => my === turnNo, off = (v) => { busy = v; if (panel) panel.querySelectorAll('[data-u=buy],[data-u=restore]').forEach(x => { x.disabled = v; }); if (board) board.draw(); };
    off(true); say(L.wait);
    try {
      if (a === 'buy') {
        if (!('getDigitalGoodsService' in window) || !window.PaymentRequest) { say(L.noStore); off(false); return; }
        const req = new window.PaymentRequest([{ supportedMethods: BILLING, data: { sku: SKU } }], { total: { label: 'Total', amount: { currency: 'USD', value: '0' } } });
        const res = await req.show();   // first, while the click still counts as the player's own
        const token = res.details && res.details.purchaseToken;
        await res.complete('success');   // without this the browser can hold input until the payment times out
        if (token || await readOwned()) unlocked(); else if (mine()) say(L.fail);
      } else {
        if (!(await service())) { if (mine()) say(L.noStore); } else { const has = await readOwned(); if (has) unlocked(); else if (mine()) say(L.none); }
      }
    } catch (err) { if (mine()) say(err && err.message === 'timeout' ? L.slow : L.fail); }
    if (mine()) off(false);
  }

  init();
  return {
    get full() { return owned; },
    get locked() { return locked; },
    get open() { return !!(panel || board); },
    get price() { return price; },
    trialLeft: () => Math.max(0, o.trialSeconds - used),
    leftText: () => L.left.replace('{m}', Math.ceil(Math.max(0, o.trialSeconds - used) / 60)),
    // count trial time while the player is actually playing; true = paused for the unlock panel
    gate(dt, playing) {
      if (owned) return false;
      if (locked) return true;
      if (playing && o.trialSeconds > 0) {
        used += dt; saveT += dt; if (saveT > 5) { saveT = 0; localStorage.setItem(kTrial, used.toFixed(0)); }
        if (used >= o.trialSeconds) { localStorage.setItem(kTrial, used.toFixed(0)); locked = true; show('trial'); return true; }
      }
      return false;
    },
    // locked content (a map, a mode): returns true when the player may go on
    allow(reason = 'locked') { if (owned) return true; show(reason); return false; },
  };
}
