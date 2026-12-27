// Starts the game even on a weak connection: every download is repeated when it breaks off, so one lost file cannot
// leave the player in front of an empty view.
const pause = (ms) => new Promise(r => setTimeout(r, ms)), TRIES = 6, plain = window.fetch.bind(window);
async function open(input, init) {
  for (let i = 1; ; i++) {
    try { const r = await plain(input instanceof Request ? input.clone() : input, init); if (r.status < 500 || i >= TRIES) return r; }
    catch (e) { if (i >= TRIES || e.name === 'AbortError') throw e; }
    await pause(300 * i);
  }
}
window.fetch = async (input, init) => {
  const method = (init && init.method) || (input && input.method) || 'GET', r = await open(input, init);
  if (method !== 'GET' || !r.ok || !r.body || !/\.(glb|hdr|bin|json|js|mp3|ogg|wav)(\?|$)/.test(r.url)) return r;
  let reader = r.body.getReader(), got = 0, tries = 0;
  const body = new ReadableStream({ async pull(c) {
    for (;;) {
      try { const { done, value } = await reader.read(); if (done) { c.close(); return; } got += value.length; c.enqueue(value); return; }
      catch (e) {   // broke off half way: open it again and skip what is already here
        if (++tries > TRIES) { c.error(e); return; }
        await pause(300 * tries);
        try { reader = (await open(input, init)).body.getReader(); let skip = got; while (skip > 0) { const { done, value } = await reader.read(); if (done) break; if (value.length > skip) { got += value.length - skip; c.enqueue(value.subarray(skip)); return; } skip -= value.length; } } catch (e2) { }
      }
    }
  } });
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
};
// Pictures are loaded through <img>: the first listener on every new one loads it again instead of reporting the error.
const make = document.createElementNS.bind(document);
document.createElementNS = (ns, name, ...rest) => {
  const el = make(ns, name, ...rest); if (name !== 'img') return el;
  let n = 0, url = '';
  el.addEventListener('error', (e) => { url = url || el.src; if (!/^http/.test(url) || ++n >= TRIES) return; e.stopImmediatePropagation(); setTimeout(() => { el.src = url + (url.includes('?') ? '&' : '?') + 'again=' + n; }, 300 * n); });
  return el;
};
const FILES = ["./game.js", "./missions.js", "./attachments.js", "./three.module.js", "./foliage.js", "./i18n.js", "./i18n_ext.js", "./career.js", "./voice.js", "./GLTFLoader.js", "./BufferGeometryUtils.js", "./RGBELoader.js", "./armory.js", "./skins.js", "./skins_catalog.js", "./models.js", "./SkeletonUtils.js", "./audio.js", "./weapons.js", "./maps.js", "./unlock.js", "./vrboot.js"];
export async function startGame() {
  await Promise.all(FILES.map(f => window.fetch(new URL(f, import.meta.url)).then(r => r.arrayBuffer()).catch(() => { })));   // into the browser cache, with repeats
  for (let i = 0; ; i++) {
    try { return await import(i ? './game.js?again=' + i : './game.js'); }
    catch (e) { if (i >= 3 || !/fetch|import|load/i.test(e.message)) throw e; await pause(700 * (i + 1)); }
  }
}
if (!document.querySelector('script[src*="license.js"]')) startGame();
