// Store licence gate. ALLFRONT is a paid Meta Horizon Store app: the game itself only starts in the copy
// installed from the Store. The Store's billing service (Digital Goods API) exists only in a WebXR PWA that the
// Store installed (paid purchase, or a release channel / key the developer granted). Any other browser, or a
// copy of the files opened elsewhere, gets a "buy on the Meta Horizon Store" page and the game code is never loaded.
const STORE_URL = 'https://www.meta.com/experiences/';   // TODO when the app id exists: 'https://www.meta.com/experiences/<APP_ID>/'
const BILLING = 'https://quest.meta.com/billing';
const DEV_HOSTS = ['localhost', '127.0.0.1'];             // local builds only: trailer capture, store art, tests

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

async function storeLicensed() {
  if (!('getDigitalGoodsService' in window)) return false;
  try {
    const svc = await withTimeout(window.getDigitalGoodsService(BILLING), 8000);   // inside the 10 s the platform asks for
    return !!svc;
  } catch (e) { return false; }
}

function showLock() {
  const tr = /^tr/i.test(navigator.language || '');
  const L = tr
    ? { h: 'Meta Horizon Store\u2019da', p: 'ALLFRONT, Meta Quest i\u00e7in \u00fccretli bir oyundur. Oynamak i\u00e7in Meta Horizon Store\u2019dan sat\u0131n al\u0131p kulakl\u0131\u011f\u0131na kur.', b: 'Store\u2019da a\u00e7', s: 'Zaten sat\u0131n ald\u0131ysan oyunu Quest K\u00fct\u00fcphanenden ba\u015flat.' }
    : { h: 'On the Meta Horizon Store', p: 'ALLFRONT is a paid game for Meta Quest. Buy it on the Meta Horizon Store and install it on your headset to play.', b: 'Open in the Store', s: 'Already own it? Launch ALLFRONT from your Quest Library.' };
  const ld = document.getElementById('loading'); if (ld) ld.remove();
  const el = document.createElement('div'); el.id = 'storelock';
  el.innerHTML = `<div class="in"><svg class="mark"><use href="#afmark"/></svg><b>ALLFRONT</b><small>13 fronts \u00b7 one war</small>
    <h2>${L.h}</h2><p>${L.p}</p><a class="buy" href="${STORE_URL}" rel="noopener">${L.b}</a><p class="s">${L.s}</p></div>`;
  document.body.appendChild(el);
}

(async () => {
  const dev = DEV_HOSTS.includes(location.hostname) && !new URLSearchParams(location.search).has('storelock');
  if (dev || await storeLicensed()) await import('./game.js');
  else showLock();
})();
