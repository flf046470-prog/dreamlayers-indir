// Installed Quest app: the headset session starts at once and shows a loading board, so the player never waits in front
// of a 2D page that the headset does not display (Meta: "launching directly into immersive mode right after launch
// without a 2D landing page", https://developers.meta.com/vr/documentation/web/pwa-webxr/).
//   const BOOT = createVRBoot({ THREE, renderer, camera, rig, title });   // right before the loading starts
//   in enterVR():  const early = await BOOT.take();                       // the running session, or null
export function createVRBoot({ THREE, renderer, camera, rig, title, accent = '#ff8a2a' }) {
  let session = null, taken = false;
  const bar = () => { const el = document.getElementById('loadbar'); return el ? Math.min(100, parseFloat(el.style.width) || 0) : 0; };
  const start = async () => {
    if (!('getDigitalGoodsService' in window) || !navigator.xr || /capture/.test(location.search)) return;
    try {
      if (!await navigator.xr.isSessionSupported('immersive-vr')) return;
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
      s.addEventListener('end', () => { session = null; });
      await renderer.xr.setSession(s); session = s;
      if (taken) return;
      camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
      const W = 1024, H = 384, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const room = new THREE.Scene(); room.background = new THREE.Color(0x07090c);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, fog: false })); board.frustumCulled = false; room.add(board);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(); let n = 0, shown = 0;
      renderer.setAnimationLoop((t) => {
        if (n++ < 20) { camera.getWorldPosition(p); camera.getWorldQuaternion(q); e.setFromQuaternion(q, 'YXZ'); board.position.set(p.x - Math.sin(e.y) * 2, p.y, p.z - Math.cos(e.y) * 2); board.rotation.set(0, e.y, 0); }
        shown += (Math.max(4, bar()) - shown) * 0.12;
        g.clearRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#eef0f2'; g.font = '700 110px system-ui, sans-serif'; g.fillText(title, W / 2, 170, W - 60);
        g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(162, 250, 700, 14); g.fillStyle = accent; g.fillRect(162, 250, 7 * shown, 14);
        g.beginPath(); g.arc(162 + 7 * shown, 257, 13 + 4 * Math.sin(t / 220), 0, 7); g.fill(); tex.needsUpdate = true;
        renderer.render(room, camera);
      });
    } catch (err) { console.warn('early VR start', err); session = null; }
  };
  const ready = start();
  return { async take() { taken = true; await ready; const s = session; session = null; return s; } };
}
