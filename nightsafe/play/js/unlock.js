// Free trial + one-time "Full Game" in-app purchase for Dream Layers Studio WebXR PWAs on the Meta Horizon Store.
// Meta Horizon OS sells add-ons in Store-installed WebXR PWAs through the Digital Goods API + Payment Request API
// (https://developers.meta.com/vr/documentation/web/ps-iap/). The game is a free download; after the trial the
// player buys the durable add-on with SKU `full_game` once and owns the whole game. Owned state is re-read from the
// Store on every launch; an offline launch of a Store copy falls back to the last answer the Store gave.
//
// Usage in a game:   import { createUnlock } from './unlock.js';
//   const UNLOCK = createUnlock({ id: 'blackdamp', title: 'BLACKDAMP', accent: '#d6a050', trialSeconds: 480,
//                                 endXR: () => renderer.xr.getSession()?.end(), enterVR: () => enterVR() });
//   in update(dt):    if (UNLOCK.gate(dt, isPlaying)) return;      // counts trial time, pauses the game once it runs out
//   anywhere:         UNLOCK.full (bool), UNLOCK.offer('reason')  // open the unlock panel by hand (locked content)
const SKU = 'full_game';
const BILLING = 'https://quest.meta.com/billing';

const T = {
  en: { over: 'Trial over', locked: 'Full game only', body: 'You have played the free part of {t}. Unlock the full game once and keep it forever.', buy: 'Unlock full game', restore: 'Restore purchase', later: 'Not now', thanks: 'Full game unlocked. Thank you!', go: 'Continue in VR', back: 'Continue', noStore: 'Purchases work in the copy installed from the Meta Horizon Store.', fail: 'The purchase did not go through. Nothing was charged.', none: 'No purchase found for this account.', wait: 'Opening the Store\u2026', left: 'Free trial: {m} min left' },
  tr: { over: 'Deneme s\u00fcresi bitti', locked: 'Sadece tam s\u00fcr\u00fcmde', body: '{t} oyununun \u00fccretsiz b\u00f6l\u00fcm\u00fcn\u00fc oynad\u0131n. Tam oyunu bir kez a\u00e7, sonsuza dek senin olsun.', buy: 'Tam oyunu a\u00e7', restore: 'Sat\u0131n al\u0131m\u0131 geri y\u00fckle', later: '\u015eimdi de\u011fil', thanks: 'Tam oyun a\u00e7\u0131ld\u0131. Te\u015fekk\u00fcrler!', go: 'VR\u2019da devam et', back: 'Devam', noStore: 'Sat\u0131n alma, Meta Horizon Store\u2019dan kurulan kopyada \u00e7al\u0131\u015f\u0131r.', fail: 'Sat\u0131n alma tamamlanmad\u0131. \u00dccret al\u0131nmad\u0131.', none: 'Bu hesapta sat\u0131n al\u0131m bulunamad\u0131.', wait: 'Store a\u00e7\u0131l\u0131yor\u2026', left: '\u00dccretsiz deneme: {m} dk kald\u0131' },
};

export function createUnlock(o) {
  const L = T[(navigator.language || 'en').slice(0, 2).toLowerCase()] || T.en;
  const Q = new URLSearchParams(location.search);
  const dev = ['localhost', '127.0.0.1'].includes(location.hostname) && !Q.has('trial');   // local builds: captures and tests
  if (['localhost', '127.0.0.1'].includes(location.hostname) && Q.get('trialsec')) o.trialSeconds = +Q.get('trialsec');   // tests only
  const kOwn = 'dl_full_' + o.id, kTrial = 'dl_trial_' + o.id;
  let svc = null, owned = dev, price = '', locked = false, panel = null, busy = false, saveT = 0;
  let used = +(localStorage.getItem(kTrial) || 0);

  const service = async () => {
    if (svc) return svc;
    if (!('getDigitalGoodsService' in window)) return null;
    try { svc = await window.getDigitalGoodsService(BILLING); } catch (e) { svc = null; }
    return svc;
  };
  const readOwned = async () => {
    const s = await service(); if (!s) return null;
    try { const list = await s.listPurchases(); const has = list.some(p => p.itemId === SKU); localStorage.setItem(kOwn, has ? '1' : '0'); return has; }
    catch (e) { return localStorage.getItem(kOwn) === '1'; }   // offline: the Store's last answer for this copy
  };
  const init = async () => {
    if (dev) return;
    const has = await readOwned(); if (has) owned = true;
    const s = await service();
    if (s) { try { const d = await s.getDetails([SKU]); const it = d && d.find(x => x.itemId === SKU); if (it && it.price) price = new Intl.NumberFormat(navigator.language, { style: 'currency', currency: it.price.currency }).format(+it.price.value); } catch (e) { } }
    if (owned && panel) hide();
  };

  const css = `#dlunlock{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(4,5,7,.88);backdrop-filter:blur(6px);font:16px/1.45 system-ui,sans-serif;color:#eef0f2;text-align:center}
#dlunlock,#dlunlock *{pointer-events:auto;visibility:visible}
#dlunlock .in{position:relative;max-width:520px;padding:34px 30px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(#14171c,#0b0d10);box-shadow:0 30px 80px #000}
#dlunlock h1{margin:0;font-size:40px;letter-spacing:.06em}#dlunlock h2{margin:6px 0 16px;color:var(--ac);font-size:18px;letter-spacing:.14em;text-transform:uppercase}
#dlunlock p{opacity:.85;margin:0 0 22px}#dlunlock button{display:block;width:100%;margin:10px 0 0;padding:15px;border:0;font:700 17px system-ui,sans-serif;cursor:pointer;background:rgba(255,255,255,.08);color:#eef0f2}
#dlunlock button.main{background:var(--ac);color:#0b0d10;font-size:19px}#dlunlock button:disabled{opacity:.5}#dlunlock .msg{min-height:22px;margin-top:14px;font-size:14px;opacity:.75}`;
  function show(reason) {
    if (panel) return;
    try { o.endXR && o.endXR(); } catch (e) { }
    try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { }   // the Store dialog and this panel are 2D
    if (!document.getElementById('dlunlock-css')) { const st = document.createElement('style'); st.id = 'dlunlock-css'; st.textContent = css; document.head.appendChild(st); }
    panel = document.createElement('div'); panel.id = 'dlunlock'; panel.style.setProperty('--ac', o.accent || '#ff8a2a');
    panel.innerHTML = `<div class="in"><h1>${o.title}</h1><h2>${reason === 'trial' ? L.over : L.locked}</h2><p>${L.body.replace('{t}', o.title)}</p>
      <button class="main" data-u="buy">${L.buy}${price ? ' \u2014 ' + price : ''}</button><button data-u="restore">${L.restore}</button>${reason === 'trial' ? '' : `<button data-u="later">${L.later}</button>`}<div class="msg"></div></div>`;
    panel.addEventListener('click', onClick); document.body.appendChild(panel);
  }
  function hide() { if (panel) { panel.remove(); panel = null; } locked = false; }
  const say = (t) => { const m = panel && panel.querySelector('.msg'); if (m) m.textContent = t; };
  function unlocked() {
    owned = true; locked = false; localStorage.setItem(kOwn, '1');
    if (!panel) return;
    panel.querySelector('.in').innerHTML = `<h1>${o.title}</h1><h2>${L.thanks}</h2><button class="main" data-u="go">${o.enterVR && navigator.xr ? L.go : L.back}</button>`;
    o.onUnlock && o.onUnlock();
  }
  async function onClick(e) {
    const b = e.target.closest('[data-u]'); if (!b || busy) return; const a = b.dataset.u;
    if (a === 'later') { hide(); return; }
    if (a === 'go') { hide(); if (o.enterVR && navigator.xr) o.enterVR(); return; }
    const s = await service(); if (!s) { say(L.noStore); return; }
    busy = true; panel.querySelectorAll('button').forEach(x => { x.disabled = true; });
    try {
      if (a === 'buy') {
        say(L.wait);
        const req = new window.PaymentRequest([{ supportedMethods: BILLING, data: { sku: SKU } }], { total: { label: 'Total', amount: { currency: 'USD', value: '0' } } });
        const res = await req.show();
        await res.complete('success');   // without this the browser can hold input until the payment times out
        const token = res.details && res.details.purchaseToken;
        if (token || await readOwned()) unlocked(); else say(L.fail);
      } else {
        if (await readOwned()) unlocked(); else say(L.none);
      }
    } catch (err) { say(L.fail); }
    busy = false; if (panel) panel.querySelectorAll('button').forEach(x => { x.disabled = false; });
  }

  init();
  return {
    get full() { return owned; },
    get locked() { return locked; },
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
