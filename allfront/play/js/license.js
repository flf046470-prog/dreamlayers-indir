// Store gate. ALLFRONT is a free download on the Meta Horizon Store with a one-time 'Full Game' add-on. The game runs in
// the installed app (the Digital Goods API exists only there); a normal browser gets a page that points to the Store.
import { startGame } from './start.js';
const STORE_URL = 'https://www.meta.com/experiences/';   // TODO when the app id exists: 'https://www.meta.com/experiences/<APP_ID>/'
const DEV_HOSTS = ['localhost', '127.0.0.1'];             // local builds only: trailer capture, store art, tests


// The game is a free download with one add-on, so it starts as soon as it runs inside the installed app. It never waits
// for the Store to answer: a slow or offline Store would leave the player in front of a 2D page the headset does not show.
// What was bought is checked by unlock.js, which keeps every paid mode closed until the Store has confirmed the add-on.
const storeLicensed = () => 'getDigitalGoodsService' in window;

function showLock() {
  const tr = /^tr/i.test(navigator.language || '');
  const L = tr
    ? { h: 'Meta Horizon Store\u2019da', p: 'ALLFRONT, Meta Quest i\u00e7in \u00fccretsiz indirilir. Oynamak i\u00e7in Meta Horizon Store\u2019dan kulakl\u0131\u011f\u0131na kur.', b: 'Store\u2019da a\u00e7', s: 'Zaten kurduysan oyunu Quest K\u00fct\u00fcphanenden ba\u015flat.' }
    : { h: 'On the Meta Horizon Store', p: 'ALLFRONT is a free download for Meta Quest. Install it from the Meta Horizon Store on your headset to play.', b: 'Open in the Store', s: 'Already installed it? Launch ALLFRONT from your Quest Library.' };
  const ld = document.getElementById('loading'); if (ld) ld.remove();
  const el = document.createElement('div'); el.id = 'storelock';
  el.innerHTML = `<div class="in"><svg class="mark"><use href="#afmark"/></svg><b>ALLFRONT</b><small>13 fronts \u00b7 one war</small>
    <h2>${L.h}</h2><p>${L.p}</p><a class="buy" href="${STORE_URL}" rel="noopener">${L.b}</a><p class="s">${L.s}</p></div>`;
  document.body.appendChild(el);
}

(async () => {
  const dev = DEV_HOSTS.includes(location.hostname) && !new URLSearchParams(location.search).has('storelock');
  if (dev || storeLicensed()) await startGame();
  else showLock();
})();
