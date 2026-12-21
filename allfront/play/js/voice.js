// ALLFRONT party voice — peer-to-peer WebRTC voice for up to 5 friends.
// Rooms are 4-digit codes. Each member claims a slot id (allfront-v1-<code>-<0..4>) on the PeerJS
// public broker, which only exchanges connection offers; audio flows directly between players.
// Push-to-talk only (mic is muted unless the talk button is held). Mute and Report (= block) per player.
const MAXP = 5, PREFIX = 'allfront-v1-';
const BLOCK_KEY = 'allfront_blocked', UID_KEY = 'allfront_uid';
let O = { sfx: null, t: (k) => k, onChange: () => { }, name: () => 'Player' };
let peer = null, room = '', slot = -1, status = '', entry = '', stream = null, talking = false, actx = null;
const peers = new Map();   // remote peer id -> { id, uid, name, conn, call, audio, analyser, buf, level, speaking, muted }
const uid = localStorage.getItem(UID_KEY) || (() => { const u = Math.random().toString(36).slice(2, 10); localStorage.setItem(UID_KEY, u); return u; })();
const blocked = new Set(JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]'));
const changed = () => { try { O.onChange(); } catch (e) { console.warn(e); } };
const say = (s) => { status = s; changed(); };

export function init(opts) { O = Object.assign(O, opts); status = O.t('voice_d'); }
export function active() { return !!room; }
export function state() {
  return { room, entry, status: talking ? '◉ ' + O.t('talk').toUpperCase() : status,
    peers: [...peers.values()].filter(p => p.name).map(p => ({ id: p.id, name: p.name, speaking: p.speaking, muted: p.muted })) };
}

export function action(a) {
  if (a === 'new') join(String(Math.floor(1000 + Math.random() * 9000)));
  else if (a === 'code') { const c = (prompt('Party code (4 digits)') || '').replace(/\D/g, '').slice(0, 4); if (c.length === 4) join(c); }
  else if (a.startsWith('d:')) { if (entry.length < 4) entry += a.slice(2); changed(); }
  else if (a === 'back') { entry = entry.slice(0, -1); changed(); }
  else if (a === 'join') { if (entry.length === 4) join(entry); }
  else if (a.startsWith('joincode:')) { const c = a.slice(9).replace(/\D/g, ''); if (c.length === 4) join(c); }
  else if (a === 'leave') leave();
  else if (a.startsWith('mute:')) { const p = peers.get(a.slice(5)); if (p) { p.muted = !p.muted; if (p.audio) p.audio.muted = p.muted; changed(); } }
  else if (a.startsWith('report:')) {
    const p = peers.get(a.slice(7)); if (!p) return;
    blocked.add(p.uid); localStorage.setItem(BLOCK_KEY, JSON.stringify([...blocked]));
    drop(p.id); say(`${p.name}: reported & blocked`);
  }
}

export function ptt(on) {
  if (!stream || talking === on) return;
  talking = on; stream.getAudioTracks().forEach(tr => { tr.enabled = on; });
  O.sfx?.ptt?.(on); changed();
}

let tickT = 0;
export function tick(dt) {
  if (!room || !peers.size) return;
  tickT += dt; if (tickT < 0.1) return; tickT = 0;
  let dirty = false;
  for (const p of peers.values()) {
    if (!p.analyser) continue;
    p.analyser.getByteTimeDomainData(p.buf);
    let s = 0; for (let i = 0; i < p.buf.length; i++) { const v = (p.buf[i] - 128) / 128; s += v * v; }
    p.level = p.level * 0.6 + Math.sqrt(s / p.buf.length) * 0.4;
    const sp = !p.muted && p.level > 0.02;
    if (sp !== p.speaking) { p.speaking = sp; dirty = true; }
  }
  if (dirty) changed();
}

async function join(code) {
  if (room) leave();
  if (!window.Peer) { say('Voice unavailable (offline)'); return; }
  entry = ''; say('Microphone…');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) { say('Microphone blocked — allow it to use voice'); return; }
  stream.getAudioTracks().forEach(tr => { tr.enabled = false; });
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  room = code; claim(0);
}

function claim(s) {
  if (s >= MAXP) { say('Party full (5)'); leave(); return; }
  say(`Joining ${room}…`);
  const p = new window.Peer(PREFIX + room + '-' + s, { debug: 0 });
  p.on('open', () => {
    peer = p; slot = s; say(`Party ${room} · slot ${s + 1}`);
    for (let i = 0; i < MAXP; i++) if (i !== s) dial(PREFIX + room + '-' + i);
  });
  p.on('error', (e) => {
    if (e.type === 'unavailable-id' && !peer) { p.destroy(); claim(s + 1); return; }
    if (e.type === 'peer-unavailable') return;          // empty slot — normal
    if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') say('Voice server unreachable');
    else console.warn('voice', e.type);
  });
  p.on('connection', (conn) => setupConn(conn));
  p.on('call', (call) => {
    const r = peers.get(call.peer);
    if (r && blocked.has(r.uid)) { call.close(); return; }
    call.answer(stream); setupCall(call);
  });
  p.on('disconnected', () => { if (room && peer && !peer.destroyed) peer.reconnect(); });
}

function dial(id) {
  if (!peer || peers.has(id)) return;
  const conn = peer.connect(id, { reliable: true, metadata: { uid, name: O.name() } });
  setupConn(conn, true);
}

function rec(id) { if (!peers.has(id)) peers.set(id, { id, uid: '', name: '', muted: false, speaking: false, level: 0 }); return peers.get(id); }

function setupConn(conn, outgoing) {
  conn.on('open', () => {
    const r = rec(conn.peer); r.conn = conn;
    if (conn.metadata && !outgoing) { r.uid = conn.metadata.uid; r.name = String(conn.metadata.name || 'Player').slice(0, 16); }
    if (r.uid && blocked.has(r.uid)) { drop(conn.peer); return; }
    conn.send({ hello: 1, uid, name: O.name() });
    if (outgoing) { const call = peer.call(conn.peer, stream); setupCall(call); }
    changed();
  });
  conn.on('data', (d) => {
    if (!d || !d.hello) return;
    const r = rec(conn.peer); r.uid = String(d.uid || ''); r.name = String(d.name || 'Player').slice(0, 16);
    if (blocked.has(r.uid)) { drop(conn.peer); return; }
    O.sfx?.click?.(); changed();
  });
  conn.on('close', () => drop(conn.peer));
  conn.on('error', () => drop(conn.peer));
}

function setupCall(call) {
  call.on('stream', (rs) => {
    const r = rec(call.peer);
    if (r.call && r.call !== call) try { r.call.close(); } catch (e) { /* ignore */ }
    r.call = call;
    if (!r.audio) { r.audio = new Audio(); r.audio.autoplay = true; r.audio.playsInline = true; }
    r.audio.srcObject = rs; r.audio.muted = r.muted; r.audio.play().catch(() => { });
    try { const src = actx.createMediaStreamSource(rs); r.analyser = actx.createAnalyser(); r.analyser.fftSize = 512; r.buf = new Uint8Array(512); src.connect(r.analyser); } catch (e) { /* no meter */ }
    changed();
  });
  call.on('close', () => { const r = peers.get(call.peer); if (r && r.call === call) { r.call = null; } });
}

function drop(id) {
  const r = peers.get(id); if (!r) return;
  try { r.conn?.close(); } catch (e) { /* ignore */ }
  try { r.call?.close(); } catch (e) { /* ignore */ }
  if (r.audio) { r.audio.srcObject = null; }
  peers.delete(id); changed();
}

export function leave() {
  for (const id of [...peers.keys()]) drop(id);
  try { peer?.destroy(); } catch (e) { /* ignore */ }
  peer = null; slot = -1; room = ''; talking = false;
  stream?.getTracks().forEach(tr => tr.stop()); stream = null;
  say(O.t('voice_d'));
}
