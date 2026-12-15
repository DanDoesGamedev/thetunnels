// The Tunnels. Content in data/*.json (levels, creatures, diary); feel in data/tunables.json.
import * as A from './audio.js';
const $ = id => document.getElementById(id);
const canvas = $('game'); let ctx = canvas.getContext('2d'); const mainCtx = ctx;
const fog = document.createElement('canvas'), fctx = fog.getContext('2d');
const [T, levels, creatureDefs, diary, floors, hazards, props] = await Promise.all(
  ['tunables', 'levels', 'creatures', 'diary', 'floors', 'hazards', 'props'].map(n => fetch(`data/${n}.json`).then(r => r.json())));
const defById = Object.fromEntries(creatureDefs.map(d => [d.id, d]));

let W = 0, H = 0, scale = 1;
function resize() {
  const dpr = devicePixelRatio || 1;
  W = canvas.width = fog.width = Math.floor(innerWidth * dpr);
  H = canvas.height = fog.height = Math.floor(innerHeight * dpr);
  scale = Math.min(W, H) / T.viewTiles; // px per tile
}
addEventListener('resize', resize); resize();

// ---- input: keys, mouse aim, touch stick ----
const keys = new Set();
let torchPressed = false, mouse = null, mouseAt = -99, stick = null, state = 'title';
addEventListener('keydown', e => {
  if (capturing) { e.preventDefault(); rebind(e.code); return; }
  if (BIND.torch.includes(e.code)) { if (!e.repeat) torchPressed = true; e.preventDefault(); }
  if (BIND.pause.includes(e.code)) { if (state === 'play') setState('pause'); else if (state === 'pause') setState('play'); }
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
canvas.addEventListener('mousemove', e => { mouse = [e.offsetX * devicePixelRatio, e.offsetY * devicePixelRatio]; mouseAt = now; });
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' || stick || state !== 'play') return; // one finger steers; extra touches are ignored
  stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!stick || e.pointerId !== stick.id) return;
  const dx = e.clientX - stick.ox, dy = e.clientY - stick.oy, m = Math.hypot(dx, dy), r = 50;
  stick.x = m > 6 ? dx / Math.max(m, r) : 0; stick.y = m > 6 ? dy / Math.max(m, r) : 0;
});
const endStick = e => { if (stick && e.pointerId === stick.id) stick = null; };
canvas.addEventListener('pointerup', endStick); canvas.addEventListener('pointercancel', endStick);
$('btnSprint').addEventListener('pointerdown', e => { e.preventDefault(); sprintHeld = true; });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('btnSprint').addEventListener(ev, () => { sprintHeld = false; });
$('btnTorch').addEventListener('pointerdown', e => { e.preventDefault(); torchPressed = true; });
$('btnPause').addEventListener('click', () => { if (state === 'play') setState('pause'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') setState('pause'); });
addEventListener('blur', () => { sprintHeld = false; stick = null; keys.clear(); });

// ---- bindings (remappable in #17) ----
const BIND = { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], torch: ['Space', 'KeyF'], sprint: ['ShiftLeft', 'ShiftRight'], pause: ['KeyP', 'Escape'] };
const DEFAULT_BIND = JSON.parse(JSON.stringify(BIND));
try { Object.assign(BIND, JSON.parse(localStorage.getItem('tunnels.keys') || '{}')); } catch {}
const down = a => BIND[a].some(k => keys.has(k));
let capturing = null; // action being rebound
const lib = Object.assign({ seen: {}, read: {}, env: {} }, JSON.parse(localStorage.getItem('tunnels.library') || '{}'));
const saveLib = () => localStorage.setItem('tunnels.library', JSON.stringify(lib));
// ---- state ----
const Q = new URLSearchParams(location.search); // dev flags: ?nofog ?level=N
let beatPulse = 0, hitFlash = 0, layer = 'surf', layers = {}, o2 = 100, switchCd = 0, fade = 0, lastSight = -99, startPos = [1.5, 1.5], levelTime = 0, torchDim = 0, hp = 2, graceT = 0, slowT = 0, kb = null, lost = null, remains = [], blood = [], bloodT = 0, chat = [], ecg = [], ecgT = 0, beatT = 0, stamina = 100, tired = false, sprintHeld = false, events = [], noiseLevel = 0, fear = 0, stepAcc = 0, breathPhase = 0, breathPeriod = 4, panic = 0, breathAmp = .02,  voiceT = new WeakMap(), now = 0, level = 0, map, p, creatures, items, torchOn, battery, banner = '', bannerT = 0, noise = 0, face = 0, found = 0, lastNoiseAt, startBattery = 100;
const solid = (x, y) => { const c = map[Math.floor(y)]?.[Math.floor(x)]; return c === undefined || c === '#' || hazards[c]?.kind === 'wall'; };

function mkCreature(def, x, y) {
  const c = { def, x, y, lit: false, home: [x, y], ang: Math.random() * 6 };
  if (def.segments) c.segs = Array.from({ length: def.segments }, () => ({ x, y }));
  return c;
}
function load(n, retry = false) {
  levelTime = 0; torchDim = 0; for (const tm of levels[n].timed || []) tm.done = false;
  level = n;
  const rows = levels[n].map;
  map = rows.map(r => [...r]);
  creatures = []; items = [];
  let diaryIdx = 0;
  const lines = diary.filter(d => d.level === n);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    const cx = x + .5, cy = y + .5;
    if (c === 'S') { p = { x: cx, y: cy }; startPos = [cx, cy]; }
    else if (c === 'B') items.push({ kind: 'battery', x: cx, y: cy });
    else if (c === 'D') { const dl = lines[diaryIdx++ % Math.max(lines.length, 1)]; items.push({ kind: 'diary', x: cx, y: cy, text: dl?.text || '...', creature: dl?.creature }); }
    else if (defById[c]) creatures.push(mkCreature(defById[c], cx, cy));
    if (!'#.E'.includes(c) && !floors[c] && !hazards[c]) map[y][x] = '.';
  }));
  events = []; remains = []; blood = []; hp = T.healthMax; graceT = 0; slowT = 0; kb = null; lost = null; if (n > 0) chatSay('You patch yourself up.'); stamina = T.staminaMax; tired = false; fear = 0; noiseLevel = 0; torchOn = true; if (n === 0) { battery = T.batteryMax; found = 0; }
  if (retry) battery = startBattery; else startBattery = battery; // retry a level with the torch charge you started it with
  layer = 'surf'; layers = { surf: null, under: null }; o2 = T.o2Max; switchCd = 0; fade = 0;
  if (levels[n].under) {
    const um = levels[n].under.map(r => [...r]), uc = [];
    um.forEach((row, y) => row.forEach((ch, x) => { if (defById[ch]) { uc.push(mkCreature(defById[ch], x + .5, y + .5)); um[y][x] = '.'; } }));
    layers.under = { map: um, creatures: uc, items: [] };
  }
  buildTexture(); face = 0; say(levels[n].name, 3); A.startMusic(levels[n].music, T);
}
const hash = (x, y, k = 0) => { let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
let tex = null; const TS = 32;
function buildTexture() {
  tex = document.createElement('canvas'); tex.width = map[0].length * TS; tex.height = map.length * TS;
  const t = tex.getContext('2d'), wall = (x, y) => map[y]?.[x] === '#' || map[y]?.[x] === undefined;
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) {
    const px = x * TS, py = y * TS;
    if (wall(x, y)) { t.fillStyle = layer === 'under' ? '#0b1820' : '#17151a'; t.fillRect(px, py, TS, TS); continue; }
    const exit = map[y][x] === 'E', v = hash(x, y), U = layer === 'under';
    t.fillStyle = exit ? '#3a6b44' : `hsl(28 ${10 + v * 8}% ${22 + v * 7}%)`; t.fillRect(px, py, TS, TS);
    for (let i = 0; i < 9; i++) { // pebbles, cracks, stains
      const a = hash(x, y, i + 1), b = hash(x, y, i + 20), r = 1 + hash(x, y, i + 40) * 3;
      t.fillStyle = U ? (i % 2 ? 'rgba(150,210,255,.12)' : 'rgba(0,0,0,.25)') : i % 3 === 0 ? 'rgba(0,0,0,.25)' : i % 3 === 1 ? 'rgba(160,140,110,.28)' : 'rgba(70,55,40,.4)';
      t.beginPath(); t.ellipse(px + a * TS, py + b * TS, r * 1.4, r, a * 6, 0, 7); t.fill();
    }
    const hz = hazards[map[y][x]];
    if (hz?.kind === 'floor') { t.fillStyle = hz.color; for (let i = 0; i < 5; i++) { const sx2 = px + 4 + (i % 3) * 10 + (i > 2 ? 5 : 0), sy2 = py + 8 + (i > 2 ? 14 : 0); t.beginPath(); t.moveTo(sx2 - 4, sy2 + 8); t.lineTo(sx2, sy2 - 5); t.lineTo(sx2 + 4, sy2 + 8); t.fill(); } }
    const fl = floors[map[y][x]];
    if (fl) { t.fillStyle = fl.color + 'cc'; t.beginPath(); t.ellipse(px + TS / 2, py + TS / 2, TS * .46, TS * .4, hash(x, y, 70) * 3, 0, 7); t.fill();
      t.strokeStyle = 'rgba(255,255,255,.15)'; t.beginPath(); t.ellipse(px + TS / 2, py + TS / 2, TS * .3, TS * .22, 0, 0, 7); t.stroke(); }
    t.strokeStyle = 'rgba(0,0,0,.3)'; t.lineWidth = 1; t.beginPath();
    const cx = px + hash(x, y, 60) * TS, cy = py + hash(x, y, 61) * TS; t.moveTo(cx, cy); t.lineTo(cx + (hash(x, y, 62) - .5) * 18, cy + (hash(x, y, 63) - .5) * 18); t.stroke();
  }
  // rock edges: lumpy blobs bleeding from wall tiles into neighbouring floor
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) {
    if (!wall(x, y)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (wall(x + dx, y + dy)) continue;
      for (let i = 0; i < 6; i++) {
        const along = hash(x, y, i + dx * 7 + dy * 13) , r = 4 + hash(x, y, i + 90 + dx) * 8;
        const px = (x + .5 + dx * .5) * TS + (dy ? (along - .5) * TS : 0) - dx * r * .3, py = (y + .5 + dy * .5) * TS + (dx ? (along - .5) * TS : 0) - dy * r * .3;
        t.fillStyle = i % 2 ? '#2b2830' : '#38343d'; t.beginPath(); t.arc(px, py, r, 0, 7); t.fill();
      }
    }
  }
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) { // sharp rock: red-edged shards on open sides
    if (hazards[map[y][x]]?.kind !== 'wall') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (wall(x + dx, y + dy)) continue;
      for (let i = 0; i < 5; i++) {
        const al = (i + .5) / 5, bx = (x + .5 + dx * .5) * TS + (dy ? (al - .5) * TS : 0), by = (y + .5 + dy * .5) * TS + (dx ? (al - .5) * TS : 0);
        t.fillStyle = i % 2 ? '#c9c9d2' : '#a33'; t.beginPath(); t.moveTo(bx - dy * 4, by - dx * 4); t.lineTo(bx + dx * 9, by + dy * 9); t.lineTo(bx + dy * 4, by + dx * 4); t.fill();
      }
    }
  }
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) if (wall(x, y)) { // rock grain
    for (let i = 0; i < 4; i++) { t.fillStyle = 'rgba(255,255,255,.04)'; t.fillRect(x * TS + hash(x, y, i) * TS, y * TS + hash(x, y, i + 9) * TS, 6, 2); }
  }
}
function switchLayer(to) {
  layers[layer] = { map, creatures, items }; layer = to; ({ map, creatures, items } = layers[to]);
  buildTexture(); fade = 1; switchCd = T.layerSwitchCd; events = [];
  chatSay(to === 'under' ? 'Taking a deep breath...' : 'Gasp! Air!');
}
function chatSay(t) { chat.push({ t, age: 0 }); if (chat.length > 5) chat.shift(); }
function hurt(kind, src) { // kind: 'creature' | 'env'
  if (graceT > 0) return false;
  hp--; hitFlash = 1; graceT = T.hitGraceSecs; slowT = T.hitSlowSecs; A.hurt();
  if (hp <= 0) { deathNote = kind === 'env' ? src.death : `The ${src.def.name}. ${src.def.rule}`; setState('dead'); return true; }
  emitNoise(p.x, p.y, T.hazardNoise);
  if (kind === 'creature') {
    lost = ['arm', 'leg', 'chunk'][Math.floor(Math.random() * 3)];
    remains.push({ x: p.x, y: p.y, left: T.devourSecs, kind: lost, eaters: 0 });
    chatSay(lost === 'arm' ? 'AAGH! My arm!' : lost === 'leg' ? 'My leg!! It took my leg!' : 'It tore a chunk out of me!');
  } else {
    const ang = Math.atan2(p.y - src.y, p.x - src.x); kb = { vx: Math.cos(ang) * T.bounceSpeed, vy: Math.sin(ang) * T.bounceSpeed, t: T.bounceSecs };
    chatSay(src.h.quips[Math.floor(Math.random() * src.h.quips.length)]);
  }
  return false;
}
function hazardAt() { // returns {x,y,h,death} if the player touches a hazard tile
  const r = T.playerRadius + .08;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r, c = map[Math.floor(y)]?.[Math.floor(x)];
    if (hazards[c]) return { x: Math.floor(x) + .5, y: Math.floor(y) + .5, h: hazards[c], death: hazards[c].death };
  }
  const c = map[Math.floor(p.y)][Math.floor(p.x)]; return hazards[c] ? { x: Math.floor(p.x) + .5, y: Math.floor(p.y) + .5, h: hazards[c], death: hazards[c].death } : null;
}
function emitNoise(x, y, loud) { // loud 0..~1 -> radius in tiles
  events.push({ x, y, r: loud * T.noiseRange, t: T.noiseEventSecs });
  if (x === p.x && y === p.y) noiseLevel = Math.min(1, Math.max(noiseLevel, loud));
}
function say(t, s = T.bannerSecs) { banner = t; bannerT = s; }

function setState(s) {
  state = s; document.body.classList.toggle('playing', s === 'play');
  const titles = { title: ['THE TUNNELS', 'Your torch is dying. Every creature has a rule. Learn it.', 'Play'],
    pause: ['Paused', '', 'Resume'], dead: ['You were taken', '', 'Try again'], win: ['You made it out', '', 'Play again'] };
  const o = $('overlay'); o.hidden = s === 'play';
  if (s !== 'play') {
    const [h, sub, b] = titles[s];
    $('ovTitle').textContent = h;
    $('ovSub').textContent = s === 'dead' ? deathNote : s === 'win' ? `Diary pages found: ${found}. Battery left: ${Math.round(battery)}%.` : sub;
    $('btnPlay').textContent = b;
    $('help').hidden = s !== 'title';
  }
}
let deathNote = '';
const ACTIONS = [['up', 'Move up'], ['down', 'Move down'], ['left', 'Move left'], ['right', 'Move right'], ['torch', 'Torch'], ['sprint', 'Sprint'], ['pause', 'Pause']];
const keyName = c => c.replace(/^Key/, '').replace(/^Arrow/, '').replace(/^Shift(Left|Right)$/, 'Shift') .replace(/^(Up|Down|Left|Right)$/, m => ({ Up: '↑', Down: '↓', Left: '←', Right: '→' })[m]);
function renderKeys() {
  const box = $('keys'); box.innerHTML = '';
  for (const [a, label] of ACTIONS) {
    const row = document.createElement('label'); row.textContent = label + ' ';
    const b = document.createElement('button'); b.className = 'sec keybtn'; b.dataset.a = a;
    b.textContent = capturing === a ? 'Press a key…' : [...new Set(BIND[a].map(keyName))].join(' / ');
    b.addEventListener('click', () => { capturing = capturing === a ? null : a; renderKeys(); });
    row.append(b); box.append(row);
  }
}
function rebind(code) {
  const a = capturing; capturing = null;
  if (code !== 'Escape') {
    for (const k of Object.keys(BIND)) if (k !== a) BIND[k] = BIND[k].filter(c => c !== code); // no double-binding
    BIND[a] = [code];
    localStorage.setItem('tunnels.keys', JSON.stringify(BIND));
  }
  renderKeys();
}
$('btnResetKeys').addEventListener('click', () => { for (const k in DEFAULT_BIND) BIND[k] = [...DEFAULT_BIND[k]]; localStorage.removeItem('tunnels.keys'); capturing = null; renderKeys(); });
renderKeys();
const panel = $('settings'), libPanel = $('library'), mainUI = ['ovSub', 'btnPlay', 'btnSettings', 'btnLibrary', 'help'];
function showSettings(on) { panel.hidden = !on; mainUI.forEach(id => { $(id).style.display = on ? 'none' : ''; }); if (on) A.init(); }
panel.querySelectorAll('[data-k]').forEach(el => {
  const k = el.dataset.k, chk = el.type === 'checkbox';
  chk ? (el.checked = A.settings[k]) : (el.value = A.settings[k]);
  el.addEventListener('input', () => { A.settings[k] = chk ? el.checked : +el.value; A.saveSettings(); });
});
$('btnSettings').addEventListener('click', () => showSettings(true));
function showLibrary(on, tab = 'mon') { libPanel.hidden = !on; mainUI.forEach(id => { $(id).style.display = on ? 'none' : ''; }); if (on) { A.init(); renderLibrary(tab); } }
function renderLibrary(tab) {
  $('tabMon').classList.toggle('on', tab === 'mon'); $('tabEnv').classList.toggle('on', tab === 'env');
  const list = $('libList'); list.innerHTML = '';
  const row = (draw, title, text, locked) => {
    const d = document.createElement('div'); d.className = 'lib' + (locked ? ' locked' : '');
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; draw(cv.getContext('2d'));
    const t = document.createElement('div'); t.innerHTML = `<b></b><small></small>`; t.querySelector('b').textContent = title; t.querySelector('small').textContent = text;
    d.append(cv, t); list.append(d);
  };
  if (tab === 'mon') {
    const n = creatureDefs.filter(c => lib.seen[c.id] && lib.read[c.id]).length;
    const h = document.createElement('small'); h.textContent = `Fully studied: ${n}/${creatureDefs.length}. Meet a monster, then find its diary page.`; list.append(h);
    for (const def of creatureDefs) {
      const seen = lib.seen[def.id], full = seen && lib.read[def.id];
      row(c2 => { if (!seen) { c2.fillStyle = '#2a2d36'; c2.fillRect(0, 0, 128, 128); return; } ctx = c2; try { const f = { def, ang: 0, lit: true, x: 0, y: 0, segs: Array.from({ length: def.segments || 0 }, (_, i) => ({ x: -.3 * (i + 1), y: 0 })) };
          c2.fillStyle = '#14161c'; c2.fillRect(0, 0, 128, 128); drawCreature(f, 64, 64, 110); } finally { ctx = mainCtx; } },
        full ? def.name : seen ? def.name + ' (unstudied)' : '???',
        full ? `${def.rule} ${def.lore}` : seen ? 'You have seen it. Find the diary page that explains it.' : 'Not yet encountered.', !seen);
    }
  } else {
    const entries = [...Object.entries(floors), ...Object.entries(hazards), ...Object.entries(props)];
    for (const [ch, e] of entries) {
      const got = lib.env[ch];
      row(c2 => { c2.fillStyle = got ? e.color : '#2a2d36'; c2.fillRect(0, 0, 128, 128); if (got && e.kind) { c2.fillStyle = '#c9c9d2'; for (let i = 0; i < 4; i++) { c2.beginPath(); c2.moveTo(16 + i * 28, 100); c2.lineTo(30 + i * 28, 30); c2.lineTo(44 + i * 28, 100); c2.fill(); } } },
        got ? e.name[0].toUpperCase() + e.name.slice(1) : '???', got ? e.rule : 'Not yet discovered.', !got);
    }
  }
}
$('btnLibrary').addEventListener('click', () => showLibrary(true));
$('btnLibBack').addEventListener('click', () => { showLibrary(false); A.ui(); });
$('tabMon').addEventListener('click', () => renderLibrary('mon'));
$('tabEnv').addEventListener('click', () => renderLibrary('env'));
$('btnBack').addEventListener('click', () => { showSettings(false); A.ui(); });
$('btnPlay').addEventListener('click', () => {
  A.init(); A.ui();
  if (state === 'pause') return setState('play');
  if (state === 'dead') { load(level, true); return setState('play'); } // retry the current corridor
  load(+Q.get('level') || 0); setState('play');
});

// ---- simulation ----
const blockedAt = (x, y, r) => solid(x - r, y - r) || solid(x + r, y - r) || solid(x - r, y + r) || solid(x + r, y + r);
function flit(c, dt, beam, d) { // Mothrit: never stops, bounces off walls, flits and circles whatever it likes (torch first, then wall fires)
  const D = c.def; c.cool = Math.max(0, (c.cool || 0) - dt); if (c.hd === undefined) c.hd = Math.random() * 6.28; c.ph = (c.ph || 0) + dt;
  let tgt = null;
  if (beam && d < T.creatureSense * 1.4) tgt = [p.x, p.y];
  else if (layer === 'surf') { let bd = D.lightRange; for (const L of levels[level].lights || []) { const ld = Math.hypot(L.x - c.x, L.y - c.y); if (ld < bd) { bd = ld; tgt = [L.x, L.y]; } } }
  let want = c.hd, steer = 0;
  if (tgt && c.cool <= 0) {
    const ta = Math.atan2(tgt[1] - c.y, tgt[0] - c.x), td = Math.hypot(tgt[0] - c.x, tgt[1] - c.y); c.side = c.side || (Math.random() < .5 ? 1 : -1);
    want = td < D.orbit ? ta + c.side * Math.PI / 2 * (td < D.orbit * .5 ? 1.7 : 1) : ta; steer = 3.5; // circles when near: flirty, not ramming
  }
  const da = Math.atan2(Math.sin(want - c.hd), Math.cos(want - c.hd));
  c.hd += da * Math.min(1, dt * steer) + (Math.random() - .5) * T.mothritFlit * dt * 14 + Math.sin(c.ph * 7) * dt * 2.2;
  const sp = D.speed * (1 + Math.sin(c.ph * 5.3) * T.mothritSpeedVar), nx = c.x + Math.cos(c.hd) * sp * dt, ny = c.y + Math.sin(c.hd) * sp * dt, r = .26;
  const bx = blockedAt(nx, c.y, r), by = blockedAt(c.x, ny, r);
  if (bx) c.hd = Math.PI - c.hd + (Math.random() - .5) * .6; if (by) c.hd = -c.hd + (Math.random() - .5) * .6;
  if (!bx) c.x = nx; if (!by) c.y = ny; c.ang = c.hd;
}
function move(e, dx, dy, r) {
  const nx = e.x + dx, ny = e.y + dy;
  if (!solid(nx - r, e.y - r) && !solid(nx + r, e.y - r) && !solid(nx - r, e.y + r) && !solid(nx + r, e.y + r)) e.x = nx;
  if (!solid(e.x - r, ny - r) && !solid(e.x + r, ny - r) && !solid(e.x - r, ny + r) && !solid(e.x + r, ny + r)) e.y = ny;
}
function hasLOS(x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d * 4);
  for (let i = 1; i < n; i++) if (solid(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
  return true;
}
const coneHalf = () => T.coneAngleDeg * Math.PI / 360;
function inBeam(x, y) {
  if (!torchOn || battery <= 0) return false;
  const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
  if (d > T.coneRange * (1 - torchDim)) return false;
  if (d > 0.4) { let a = Math.atan2(dy, dx) - face; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) > coneHalf()) return false; }
  return hasLOS(p.x, p.y, x, y);
}

function update(dt) {
  now += dt;
  let ix = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
  let iy = (down('down') ? 1 : 0) - (down('up') ? 1 : 0);
  if (stick) { ix += stick.x; iy += stick.y; }
  const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
  const fch = map[Math.floor(p.y)][Math.floor(p.x)], fl = floors[fch];
  const swimming = layer === 'under';
  const wantSprint = !swimming && (down('sprint') || sprintHeld) && (ix || iy);
  if (tired && stamina >= T.staminaResumeAt) tired = false;
  const sprinting = wantSprint && !tired && stamina > 0;
  if (sprinting) { stamina = Math.max(0, stamina - T.staminaDrainPerSec * dt); if (stamina <= 0) tired = true; }
  else stamina = Math.min(T.staminaMax, stamina + T.staminaRegenPerSec * (m > .1 ? .6 : 1.6) * dt);
  if (graceT > 0) graceT -= dt;
  let slow = 1; if (slowT > 0) { slowT -= dt; slow = T.hitSlowMult; }
  const sp = T.playerSpeed * (fl?.speed ?? 1) * (sprinting ? T.sprintMult : 1) * (swimming ? T.swimMult : 1) * slow * dt;
  move(p, ix * sp, iy * sp, T.playerRadius);
  if (kb) { move(p, kb.vx * dt, kb.vy * dt, T.playerRadius); if ((kb.t -= dt) <= 0) kb = null; }
  beatPulse = Math.max(0, beatPulse - dt * 2.2); hitFlash = Math.max(0, hitFlash - dt / T.damageFlashSecs);
  if (switchCd > 0) switchCd -= dt; if (fade > 0) fade -= dt / T.layerFadeSecs;
  const here = map[Math.floor(p.y)][Math.floor(p.x)];
  if (!swimming && floors[here]?.deep && switchCd <= 0) { switchLayer('under'); return; }
  if (swimming) {
    if (here === 'x' && switchCd <= 0) { switchLayer('surf'); return; }
    o2 = Math.max(0, Math.min(T.o2Max, o2 + (here === 'o' ? T.o2RefillPerSec : -T.o2DrainPerSec) * dt));
    if (o2 <= 0) { deathNote = 'You drowned.'; return setState('dead'); }
  } else o2 = Math.min(T.o2Max, o2 + T.o2RefillPerSec * dt);
  const hz = hazardAt(); if (hz && !kb && hurt('env', hz)) return;
  if (hp < T.healthMax) { bloodT -= dt; if (bloodT <= 0) { blood.push({ x: p.x + (Math.random() - .5) * .2, y: p.y + (Math.random() - .5) * .2, r: .04 + Math.random() * .05 }); if (blood.length > 120) blood.shift(); bloodT = T.bloodDripSecs; } }
  // ECG: sample a trace at 90Hz; beep on each R-spike
  ecgT += dt; const per = hp < T.healthMax ? T.ecgWoundedSecs : T.ecgNormalSecs;
  while (ecgT > 1 / 90) { ecgT -= 1 / 90; beatT += 1 / 90; if (beatT > per * (hp < T.healthMax ? .75 + Math.random() * .5 : 1)) { beatT = 0; A.beep(hp < T.healthMax ? 620 : 880); beatPulse = 1; }
    const ph = beatT / per; let y = hp < T.healthMax ? (Math.random() - .5) * .25 : 0;
    if (ph < .06) y += ph / .06; else if (ph < .12) y += 1 - (ph - .06) / .06 * 1.6; else if (ph < .18) y += -.6 + (ph - .12) / .06 * .6; else if (ph > .3 && ph < .45) y += Math.sin((ph - .3) / .15 * Math.PI) * .25;
    ecg.push(y); if (ecg.length > 140) ecg.shift(); }
  for (const c of chat) c.age += dt; chat = chat.filter(c => c.age < T.chatSecs);
  noise = Math.hypot(ix, iy);
  stepAcc += noise * sp;
  if (stepAcc > T.stepDistance) {
    stepAcc = 0; if (swimming) { /* silent swimming */ } else { let loud = T.stepNoise * (fl?.noise ?? 1) * (sprinting ? T.sprintNoiseMult : 1);
    if (fl?.snap) { loud = fl.snap * T.stepNoise; map[Math.floor(p.y)][Math.floor(p.x)] = '.'; buildTexture(); say('*SNAP*', 1); A.footstep('twig'); }
    else A.footstep(fl?.sound || 'stone');
    if (loud > 0) emitNoise(p.x, p.y, loud);
    }
  }
  noiseLevel = Math.max(0, noiseLevel - T.noiseDecayPerSec * dt);
  { // breathing: one smoothed panic value drives breath speed, depth, loudness, rasp and the chest animation
    const B = T.breath, target = Math.min(1, Math.max(fear, noise > .1 ? B.movePanic : 0, sprinting ? B.sprintPanic : 0, tired ? B.tiredPanic : 0, hp < T.healthMax ? .3 : 0, layer === 'under' && o2 < 30 ? 1 - o2 / 30 : 0));
    panic += (target - panic) * Math.min(1, dt * (target > panic ? B.panicRise : B.panicFall));
    breathPhase += dt / breathPeriod;
    if (breathPhase >= 1) { // start the next breath
      breathPhase -= 1; const j = 1 + (Math.random() - .5) * 2 * B.jitterAtPanic * panic;
      breathPeriod = (B.calmPeriod + (B.panicPeriod - B.calmPeriod) * Math.pow(panic, .8)) * j;
      const gasp = panic > B.gaspAbove && Math.random() < .3;
      if (gasp) breathPeriod *= .7;
      const inh = breathPeriod * B.inhaleFrac * (gasp ? .6 : 1), exh = breathPeriod * (1 - B.inhaleFrac) * .9;
      breathAmp = .02 + .07 * panic;
      A.breath({ inhale: inh, exhale: exh, vol: B.calmVol + (B.panicVol - B.calmVol) * panic, panic, gasp });
    }
  }
  A.tickMusic(dt);
  if (now - mouseAt < T.mouseAimTimeoutSecs && mouse) face = Math.atan2(mouse[1] - H / 2, mouse[0] - W / 2);
  else if (m > 0.1) face = Math.atan2(iy, ix);

  if (torchPressed) { torchOn = !torchOn; torchPressed = false; }
  if (torchOn && battery > 0) battery = Math.max(0, battery - T.batteryDrainPerSec * dt);
  const beam = torchOn && battery > 0;

  levelTime += dt;
  for (const tm of levels[level].timed || []) if (levelTime > tm.after && !tm.done) { tm.done = true; (layer === 'surf' ? creatures : layers.surf.creatures).push(mkCreature(defById[tm.id], startPos[0], startPos[1])); chatSay('Something is following me...'); say('You hear a slow tick behind you.', 3); }
  torchDim = 0;
  for (const c of creatures) { if (c.def.dim) { const dd = Math.hypot(c.x - p.x, c.y - p.y); torchDim = Math.max(torchDim, Math.max(0, 1 - dd / c.def.range) * c.def.dim); } }
  for (const c of creatures) {
    c.lit = inBeam(c.x, c.y);
    const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
    const tr = c.def.traits;
    let go = d < T.creatureSense && d > 0.01, dir = 1;
    if (tr.includes('smellsBlood') && hp < T.healthMax && d < T.bloodSmellRange) go = d > 0.01;
    // feeding: eaters go to the nearest remains and devour them, ignoring the player
    let feeding = false;
    if (c.def.eats !== false && remains.length) {
      let r = null, rd = 99; for (const q of remains) { const qd = Math.hypot(q.x - c.x, q.y - c.y); if (qd < rd) { rd = qd; r = q; } }
      if (r && rd < T.feedAttractRange) {
        if (rd > T.feedReach) { const a = Math.atan2(r.y - c.y, r.x - c.x); c.ang = a; move(c, Math.cos(a) * c.def.speed * dt, Math.sin(a) * c.def.speed * dt, .3); }
        else { r.eaters++; c.feed = r; c.jit = now; }
        continue;
      }
    } else c.feed = null;
    if (tr.includes('freezeWhenLit') && c.lit) go = false;
    let tx = p.x, ty = p.y, td = d;
    if (tr.includes('hearsNoise')) { // goes to the nearest audible noise event, else stays put
      let best = null;
      for (const e of events) { if (e.from === c) continue; const ed = Math.hypot(e.x - c.x, e.y - c.y); if (ed < e.r * (c.def.hearMult || 1) && (!best || ed < best.d)) best = { e, d: ed }; }
      if (best) { c.target = [best.e.x, best.e.y]; }
      if (c.target) { tx = c.target[0]; ty = c.target[1]; td = Math.hypot(tx - c.x, ty - c.y); if (td < .35) { c.target = null; go = false; } } else go = false;
    }
    if (tr.includes('knowsWhenScared') && fear < T.fearThreshold) go = false;
    if (tr.includes('relentless')) go = true;
    if (tr.includes('bloodOnly') && hp >= T.healthMax) go = false;
    if (tr.includes('drainsTorch') && d < c.def.range && torchOn && battery > 0) { battery = Math.max(0, battery - c.def.drain * dt); }
    if (tr.includes('bounces')) { flit(c, dt, beam, d); go = false; }
    if (tr.includes('roamsRandomly')) { // aimless: random-walk heading, ignores the player
      c.ang += (Math.random() - .5) * dt * 4; const nx = c.x + Math.cos(c.ang) * c.def.speed * dt, ny = c.y + Math.sin(c.ang) * c.def.speed * dt;
      if (solid(nx, ny) || solid(nx + Math.cos(c.ang) * .4, ny + Math.sin(c.ang) * .4)) c.ang += 1.6 + Math.random() * 1.5; else { c.x = nx; c.y = ny; }
      let px = c.x, py = c.y; for (const sg of c.segs) { const sdx = sg.x - px, sdy = sg.y - py, sd = Math.hypot(sdx, sdy) || 1, gap = .32; if (sd > gap) { sg.x = px + sdx / sd * gap; sg.y = py + sdy / sd * gap; } px = sg.x; py = sg.y; }
      go = false;
    }
    if (tr.includes('drawnToLight') && !beam) go = false;
    if (tr.includes('fleeWhenLit') && c.lit) dir = -1;
    if (go) {
      const ddx = tx - c.x, ddy = ty - c.y, dd = Math.hypot(ddx, ddy) || 1;
      let vx = ddx / dd * dir, vy = ddy / dd * dir;
      if (c.def.erratic) { c.wob = (c.wob || 0) + dt * (3 + Math.random() * 6); const w = Math.sin(c.wob * 2.3) * c.def.erratic + (Math.random() - .5) * c.def.erratic; const nx = -vy, ny = vx; vx += nx * w * 1.4; vy += ny * w * 1.4; const m = Math.hypot(vx, vy) || 1; vx /= m; vy /= m; }
      c.ang = Math.atan2(vy, vx);
      move(c, vx * c.def.speed * dt, vy * c.def.speed * dt, 0.3);
    } else if (c.ang === undefined) c.ang = 0;
    const vt = voiceT.get(c) ?? { t: Math.random() * 3, near: false };
    vt.t -= dt; const near = d < T.monsterVoiceRange && go;
    if (near && !vt.near) { A.monsterVoice(c.def.sound, dx, d, T.monsterVoiceRange, true); vt.t = 4; events.push({ x: c.x, y: c.y, r: T.alertNoiseRange, t: .5, from: c }); }
    else if (d < T.monsterVoiceRange && vt.t <= 0) { A.monsterVoice(c.def.sound, dx, d, T.monsterVoiceRange); vt.t = T.monsterIdleSecs[0] + Math.random() * (T.monsterIdleSecs[1] - T.monsterIdleSecs[0]); }
    vt.near = near; voiceT.set(c, vt);
    let hitD = d; if (c.segs) for (const sg of c.segs) hitD = Math.min(hitD, Math.hypot(sg.x - p.x, sg.y - p.y));
    if (hitD < T.creatureKillRadius) {
      if (c.def.touch === 'drain') { if (!(c.cool > 0)) { battery = Math.max(0, battery - 40); c.cool = T.mothritCooldown; c.hd = Math.atan2(c.y - p.y, c.x - p.x); say(`The ${c.def.name} drained your battery!`, 2); } }
      else if (graceT <= 0 && !remains.length && hurt('creature', c)) return;
      else if (graceT <= 0 && remains.length === 0) {} // wounded once: remains now dropped, creatures go feed
    }
  }
  let libDirty = false;
  for (const c of creatures) if (!lib.seen[c.def.id] && (c.lit || Math.hypot(c.x - p.x, c.y - p.y) < T.eyeRange)) { lib.seen[c.def.id] = 1; libDirty = true; if (now - lastSight > 4) { chatSay(lib.read[c.def.id] ? `A ${c.def.name}!` : "Something's there..."); lastSight = now; } }
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const ch = map[Math.floor(p.y) + oy]?.[Math.floor(p.x) + ox]; if ((floors[ch] || hazards[ch]) && !lib.env[ch]) { lib.env[ch] = 1; libDirty = true; } }
  for (const L of levels[level].lights || []) if (!lib.env.torch && layer === 'surf' && Math.hypot(L.x - p.x, L.y - p.y) < 4) { lib.env.torch = 1; libDirty = true; }
  if (libDirty) saveLib();
  for (const q of remains) { if (q.eaters > 0) q.left -= dt; q.eaters = 0; }
  remains = remains.filter(q => q.left > 0);
  let nearest = 99; for (const c of creatures) nearest = Math.min(nearest, Math.hypot(c.x - p.x, c.y - p.y));
  const threat = Math.max(0, 1 - nearest / T.fearRange);
  fear = threat > fear ? Math.min(1, fear + T.fearRisePerSec * dt * (.4 + threat)) : Math.max(0, fear - T.fearFallPerSec * dt);
  events = events.filter(e => (e.t -= dt) > 0);
  items = items.filter(it => {
    if (Math.hypot(it.x - p.x, it.y - p.y) > 0.6) return true;
    if (it.kind === 'battery') { battery = Math.min(T.batteryMax, battery + T.batteryPickup); say('Battery +' + T.batteryPickup, 2); }
    else { found++; say(it.text); if (it.creature) { lib.read[it.creature] = 1; saveLib(); } }
    return false;
  });
  if (map[Math.floor(p.y)][Math.floor(p.x)] === 'E') {
    if (level + 1 < levels.length) { load(level + 1); } else setState('win');
  }
  if (bannerT > 0) bannerT -= dt;
}

// ---- render ----
const SHAPES = {
  weeper(c, s) { // tall hunched figure, drooping arms, face in hands
    ctx.beginPath(); ctx.ellipse(0, 0, s * .2, s * .32, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -s * .3, s * .12, 0, 7); ctx.fill();
    ctx.lineWidth = s * .06; ctx.strokeStyle = c.def.color; ctx.beginPath();
    ctx.moveTo(-s * .18, -s * .15); ctx.quadraticCurveTo(-s * .38, s * .1, -s * .3, s * .38);
    ctx.moveTo(s * .18, -s * .15); ctx.quadraticCurveTo(s * .38, s * .1, s * .3, s * .38); ctx.stroke();
  },
  hound(c, s) { // long low body, snout toward heading, four legs
    ctx.rotate(c.ang); ctx.beginPath(); ctx.ellipse(0, 0, s * .36, s * .16, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(s * .3, -s * .1); ctx.lineTo(s * .55, 0); ctx.lineTo(s * .3, s * .1); ctx.fill();
    for (const [lx, ly] of [[.2, -.2], [.2, .2], [-.2, -.2], [-.2, .2]]) { ctx.beginPath(); ctx.arc(s * lx, s * ly, s * .06, 0, 7); ctx.fill(); }
  },
  moth(c, s) { // two flapping wings
    const f = Math.sin(now * 30) * .5 + .5, w = s * (.14 + .22 * f);
    ctx.rotate(c.ang); ctx.beginPath(); ctx.ellipse(0, 0, s * .1, s * .06, 0, 0, 7); ctx.fill();
    ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(-s * .02, -w * .8, s * .2, w, -.4, 0, 7); ctx.ellipse(-s * .02, w * .8, s * .2, w, .4, 0, 7); ctx.fill();
  },
  shade(c, s) { // ragged cloud with trailing tendrils
    ctx.beginPath();
    for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.283, r = s * (.26 + .1 * Math.sin(a * 5 + now * 3) + .04 * Math.sin(now * 9 + i)); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.fill(); ctx.strokeStyle = c.def.color; ctx.lineWidth = s * .04;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, s * .15); ctx.quadraticCurveTo(Math.sin(now * 2 + i) * s * .2, s * .4, (i - 1.5) * s * .15, s * .55); ctx.stroke(); }
  }
};
Object.assign(SHAPES, {
  wick(c, s) { const pr = 1 + Math.sin(now * 5) * .15; ctx.shadowColor = c.def.color; ctx.shadowBlur = s * .3;
    ctx.beginPath(); ctx.arc(0, 0, s * .12 * pr, 0, 7); ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = c.def.color; ctx.lineWidth = s * .03;
    ctx.beginPath(); ctx.arc(0, 0, s * .26 * pr, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, s * .12); ctx.quadraticCurveTo(s * .08 * Math.sin(now * 4), s * .3, 0, s * .42); ctx.stroke(); },
  clicker(c, s) { ctx.rotate(c.ang); ctx.beginPath(); ctx.ellipse(0, 0, s * .26, s * .2, 0, 0, 7); ctx.fill(); ctx.strokeStyle = c.def.color; ctx.lineWidth = s * .04;
    for (const k of [-1, 0, 1]) for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * .08 * k, sd * s * .15); ctx.lineTo(s * (.12 * k + .05), sd * s * (.32 + .04 * Math.sin(now * 12 + k))); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(s * .22, -s * .1); ctx.lineTo(s * .45, -s * .22); ctx.lineTo(s * .36, -s * .04); ctx.moveTo(s * .22, s * .1); ctx.lineTo(s * .45, s * .22); ctx.lineTo(s * .36, s * .04); ctx.fill(); },
  gloom(c, s) { ctx.beginPath(); for (let i = 0; i <= 18; i++) { const a = i / 18 * 6.283, r = s * (.3 + .08 * Math.sin(a * 3 + now * 2) + .05 * Math.sin(a * 7 - now * 3)); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.fill(); ctx.strokeStyle = '#8a77b5'; ctx.lineWidth = s * .02; ctx.stroke(); ctx.fillStyle = '#f0f0ff'; ctx.beginPath(); ctx.ellipse(0, 0, s * .09, s * .05, 0, 0, 7); ctx.fill(); },
  serpent(c, s) { const pts = [{ x: c.x, y: c.y }, ...c.segs], sc = s; ctx.setTransform(1, 0, 0, 1, 0, 0);
    // draw in screen space: translate back using the offsets stored by drawCreature
    const ox = c._sx - c.x * sc, oy = c._sy - c.y * sc;
    pts.forEach((q, i) => { const r = sc * (.16 - i * .009); ctx.fillStyle = i % 2 ? c.def.color : '#7aa85c'; ctx.beginPath(); ctx.arc(ox + q.x * sc, oy + q.y * sc, Math.max(r, sc * .06), 0, 7); ctx.fill(); });
    ctx.fillStyle = '#e8d34a'; const h = pts[0]; ctx.beginPath(); ctx.arc(ox + h.x * sc + Math.cos(c.ang) * sc * .08, oy + h.y * sc + Math.sin(c.ang) * sc * .08, sc * .04, 0, 7); ctx.fill(); },
  dread(c, s) { ctx.strokeStyle = c.def.color; ctx.lineWidth = s * .05; ctx.lineCap = 'round'; const sw = Math.sin(now * 3) * s * .05;
    ctx.beginPath(); ctx.moveTo(0, -s * .38); ctx.lineTo(0, s * .12); ctx.moveTo(0, -s * .22); ctx.quadraticCurveTo(-s * .3, -s * .02 + sw, -s * .38, s * .3); ctx.moveTo(0, -s * .22); ctx.quadraticCurveTo(s * .3, -s * .02 - sw, s * .38, s * .3);
    ctx.moveTo(0, s * .12); ctx.lineTo(-s * .12, s * .4); ctx.moveTo(0, s * .12); ctx.lineTo(s * .12, s * .4); ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, -s * .44, s * .07, s * .11, 0, 0, 7); ctx.fill(); },
  hollow(c, s) { ctx.beginPath(); ctx.moveTo(-s * .2, -s * .32); ctx.lineTo(s * .2, -s * .32); ctx.lineTo(s * .03, 0); ctx.lineTo(s * .2, s * .32); ctx.lineTo(-s * .2, s * .32); ctx.lineTo(-s * .03, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = s * .02; ctx.beginPath(); ctx.arc(0, 0, s * .1, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(now * 2) * s * .08, Math.sin(now * 2) * s * .08); ctx.stroke(); },
  gill(c, s) { ctx.rotate(c.ang); ctx.beginPath(); ctx.ellipse(0, 0, s * .34, s * .12, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(-s * .3, 0); ctx.lineTo(-s * .5, -s * .14 + Math.sin(now * 8) * s * .05); ctx.lineTo(-s * .5, s * .14 + Math.sin(now * 8) * s * .05); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -s * .1); ctx.lineTo(-s * .1, -s * .26); ctx.lineTo(s * .1, -s * .1); ctx.fill(); ctx.fillStyle = '#ff6a6a'; ctx.beginPath(); ctx.arc(s * .24, -s * .03, s * .03, 0, 7); ctx.fill(); }
});
function drawCreature(c, x, y, s) {
  c._sx = x; c._sy = y;
  if (c.feed) { x += (Math.random() - .5) * s * .12; y += (Math.random() - .5) * s * .12; }
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = c.def.color; ctx.globalAlpha = c.lit ? 1 : .85;
  (SHAPES[c.def.shape] || SHAPES.shade)(c, s); ctx.restore();
}
function drawPlayer(x, y, s) {
  const ph = breathPhase, inf = T.breath.inhaleFrac, br = ph < inf ? Math.sin(ph / inf * Math.PI / 2) : Math.cos((ph - inf) / (1 - inf) * Math.PI / 2), bob = noise > .1 ? Math.abs(Math.sin(now * 9)) * s * .03 : 0;
  ctx.save(); ctx.translate(x, y - bob); ctx.rotate(face);
  ctx.fillStyle = '#d8d2c4'; ctx.beginPath(); ctx.ellipse(0, 0, s * (.22 + br * breathAmp * .8), s * (.27 + br * breathAmp), 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#d8d2c4';
  if (lost !== 'arm') { ctx.beginPath(); ctx.ellipse(s * .05, s * .24, s * .1, s * .06, 0, 0, 7); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(s * .05, -s * .24, s * .1, s * .06, 0, 0, 7); ctx.fill();
  if (hp < T.healthMax) { ctx.fillStyle = '#9b1118'; ctx.beginPath(); ctx.ellipse(-s * .04, lost === 'arm' ? s * .2 : -s * .02, s * .1, s * .08, 0, 0, 7); ctx.fill(); }
  if (graceT > 0 && Math.floor(now * 14) % 2) ctx.globalAlpha = .5;
  ctx.fillStyle = '#e9c9a0'; ctx.beginPath(); ctx.arc(s * .04, 0, s * .12, 0, 7); ctx.fill();
  ctx.fillStyle = '#f5c542'; ctx.fillRect(s * .16, s * .1, s * .22, s * .07); // torch in hand
  ctx.restore();
}
function render() {
  ctx.fillStyle = T.background; ctx.fillRect(0, 0, W, H);
  if (!map) return;
  const s = scale, ox = W / 2 - p.x * s, oy = H / 2 - p.y * s;
  const sx = x => x * s + ox, sy = y => y * s + oy;
  ctx.drawImage(tex, sx(0), sy(0), map[0].length * s, map.length * s);
  const tag = (x, y, text) => { // small label so pickups and props explain themselves when you get close
    if (Math.hypot(x - p.x, y - p.y) > 3) return;
    ctx.font = `${11 * devicePixelRatio}px system-ui`; ctx.textAlign = 'center'; ctx.fillStyle = '#f5e9c0'; ctx.fillText(text, sx(x), sy(y) - s * .3);
  };
  for (const it of items) {
    const r = s * .18, X = sx(it.x), Y = sy(it.y);
    if (it.kind === 'battery') { ctx.fillStyle = '#5be37a'; ctx.fillRect(X - r * .7, Y - r, r * 1.4, r * 2); ctx.fillRect(X - r * .3, Y - r * 1.3, r * .6, r * .3); }
    else { ctx.fillStyle = '#e8d9a8'; ctx.fillRect(X - r, Y - r, r * 2, r * 2); ctx.fillStyle = '#8a7a55'; for (let i = 0; i < 3; i++) ctx.fillRect(X - r * .7, Y - r * .6 + i * r * .6, r * 1.4, r * .15); }
    tag(it.x, it.y, it.kind === 'battery' ? 'Battery (walk over it)' : 'Diary page (walk over it)');
  }
  ctx.fillStyle = '#7a0d12'; for (const b of blood) { ctx.beginPath(); ctx.arc(sx(b.x), sy(b.y), b.r * s, 0, 7); ctx.fill(); }
  if (layer === 'surf') for (const L of levels[level].lights || []) { // wall torches
    let ox = 0, oy = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (map[Math.floor(L.y) + dy]?.[Math.floor(L.x) + dx] === '#') { ox = dx * .42; oy = dy * .42; }
    const fx = sx(L.x + ox), fy = sy(L.y + oy), fl = 1 + Math.sin(now * 13 + L.x) * .15;
    ctx.fillStyle = '#4a3320'; ctx.fillRect(fx - s * .05, fy - s * .02, s * .1, s * .14); ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.ellipse(fx, fy - s * .08, s * .07 * fl, s * .12 * fl, 0, 0, 7); ctx.fill();
    tag(L.x, L.y, props.torch.name + ' (not for taking)');
  }
  for (const q of remains) { ctx.save(); ctx.translate(sx(q.x), sy(q.y)); const k = Math.max(.25, q.left / T.devourSecs); ctx.scale(k, k);
    ctx.fillStyle = '#8a1018'; ctx.beginPath(); ctx.ellipse(0, 0, s * .26, s * .18, .4, 0, 7); ctx.fill();
    ctx.fillStyle = '#d8c3a0'; if (q.kind === 'arm') ctx.fillRect(-s * .18, -s * .04, s * .36, s * .08); else if (q.kind === 'leg') ctx.fillRect(-s * .04, -s * .2, s * .08, s * .4); else ctx.fillRect(-s * .08, -s * .08, s * .16, s * .16);
    ctx.restore(); }
  for (const c of creatures) drawCreature(c, sx(c.x), sy(c.y), s);
  drawPlayer(sx(p.x), sy(p.y), s);

  // fog: darken everything, then cut out ambient glow + raycast torch cone
  fctx.globalCompositeOperation = 'source-over'; fctx.clearRect(0, 0, W, H);
  fctx.fillStyle = `rgba(0,0,0,${T.fogAlpha})`; fctx.fillRect(0, 0, W, H);
  fctx.globalCompositeOperation = 'destination-out';
  const cx = W / 2, cy = H / 2;
  let g = fctx.createRadialGradient(cx, cy, 0, cx, cy, T.ambientRadius * (1 - torchDim * .5) * s);
  g.addColorStop(0, 'rgba(0,0,0,.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  fctx.fillStyle = g; fctx.beginPath(); fctx.arc(cx, cy, T.ambientRadius * s, 0, 7); fctx.fill();
  if (layer === 'surf') for (const L of levels[level].lights || []) { // dim ambient glow, player's torch still dominates
    const fl = 1 + Math.sin(now * 9 + L.x * 3) * .08, lx = sx(L.x), ly = sy(L.y), lr = L.r * s * fl;
    if (lx < -lr || lx > W + lr || ly < -lr || ly > H + lr) continue;
    const lg = fctx.createRadialGradient(lx, ly, 0, lx, ly, lr); lg.addColorStop(0, `rgba(0,0,0,${T.lightGlow})`); lg.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = lg; fctx.beginPath(); fctx.arc(lx, ly, lr, 0, 7); fctx.fill();
  }
  if (torchOn && battery > 0) {
    const flicker = battery < 20 ? .5 + .5 * Math.sin(now * 40) * Math.random() : 1;
    const reach = T.coneRange * (1 - torchDim) * (.55 + .45 * Math.min(1, battery / 30));
    g = fctx.createRadialGradient(cx, cy, 0, cx, cy, reach * s);
    g.addColorStop(0, `rgba(0,0,0,${flicker})`); g.addColorStop(.7, `rgba(0,0,0,${flicker*.85})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = g; fctx.beginPath(); fctx.moveTo(cx, cy);
    const N = 48, h = coneHalf();
    for (let i = 0; i <= N; i++) {
      const a = face - h + 2 * h * i / N, ux = Math.cos(a), uy = Math.sin(a);
      let d = 0.2; while (d < reach && !solid(p.x + ux * d, p.y + uy * d)) d += .1;
      fctx.lineTo(cx + ux * d * s, cy + uy * d * s);
    }
    fctx.closePath(); fctx.fill();
  }
  if (!Q.has('nofog')) ctx.drawImage(fog, 0, 0);
  // eyes in the dark
  for (const c of creatures) {
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (!c.lit && d < T.eyeRange) {
      ctx.fillStyle = c.def.color; ctx.globalAlpha = .9 * (1 - d / T.eyeRange);
      const r = s * .05, ex = sx(c.x), ey = sy(c.y);
      ctx.fillRect(ex - r * 3, ey - r, r * 2, r * 2); ctx.fillRect(ex + r, ey - r, r * 2, r * 2); ctx.globalAlpha = 1;
    }
  }
  if (layer === 'under') { ctx.fillStyle = 'rgba(20,90,140,.16)'; ctx.fillRect(0, 0, W, H); }
  if (hp < T.healthMax || hitFlash > 0) { // pulsing red border, in time with the ECG beep
    const a = (hp < T.healthMax ? T.damageBorderBase + T.damageBorderPulse * beatPulse : 0) + hitFlash * T.damageFlashAlpha;
    const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .28, W / 2, H / 2, Math.hypot(W, H) * .55);
    gr.addColorStop(0, 'rgba(160,0,10,0)'); gr.addColorStop(1, `rgba(190,0,15,${Math.min(.9, a)})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  }
  if (fade > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fade)})`; ctx.fillRect(0, 0, W, H); }
  if (stick) { // touch stick: ring where the thumb landed, knob follows
    const d = devicePixelRatio, sx0 = stick.ox * d, sy0 = stick.oy * d, r = 50 * d;
    ctx.strokeStyle = '#f5c54266'; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.arc(sx0, sy0, r, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = '#f5c54299'; ctx.beginPath(); ctx.arc(sx0 + stick.x * r, sy0 + stick.y * r, 18 * d, 0, 6.2832); ctx.fill();
  }
  // HUD
  const pad = 14 * devicePixelRatio, bw = 160 * devicePixelRatio, bh = 12 * devicePixelRatio;
  ctx.fillStyle = '#000a'; ctx.fillRect(W - bw - pad, pad, bw, bh);
  ctx.fillStyle = battery < 20 ? '#e05252' : T.accent; ctx.fillRect(W - bw - pad, pad, bw * battery / T.batteryMax, bh);
  ctx.fillStyle = '#e6e6e6'; ctx.font = `${12 * devicePixelRatio}px system-ui`; ctx.textAlign = 'right';
  ctx.fillText(torchOn ? 'TORCH ON' : 'TORCH OFF', W - pad, pad + bh + 14 * devicePixelRatio);
  const meter = (label, v, y, col) => { ctx.fillStyle = '#000a'; ctx.fillRect(W - bw - pad, y, bw, bh); ctx.fillStyle = col; ctx.fillRect(W - bw - pad, y, bw * v, bh);
    ctx.fillStyle = '#e6e6e6'; ctx.textAlign = 'right'; ctx.font = `${11 * devicePixelRatio}px system-ui`; ctx.fillText(label, W - pad, y + bh + 12 * devicePixelRatio); };
  { // health bar + ECG (top-left under Quit)
    const hx = pad, hy = pad + 46 * devicePixelRatio, hw = 160 * devicePixelRatio, w2 = hp < T.healthMax;
    ctx.fillStyle = '#000a'; ctx.fillRect(hx, hy, hw, bh); ctx.fillStyle = w2 ? '#c4232b' : '#3fbf5a'; ctx.fillRect(hx, hy, hw * hp / T.healthMax, bh);
    ctx.fillStyle = '#e6e6e6'; ctx.textAlign = 'left'; ctx.font = `${11 * devicePixelRatio}px system-ui`; ctx.fillText(w2 ? 'WOUNDED' : 'HEALTH', hx, hy + bh + 12 * devicePixelRatio);
    const ey = hy + bh + 20 * devicePixelRatio, eh = 30 * devicePixelRatio; ctx.fillStyle = '#000a'; ctx.fillRect(hx, ey, hw, eh);
    ctx.strokeStyle = w2 ? '#ff4d4d' : '#4dff88'; ctx.lineWidth = 1.5 * devicePixelRatio; ctx.beginPath();
    ecg.forEach((v, i) => { const X = hx + i / 140 * hw, Y = ey + eh * .75 - v * eh * .6; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.stroke();
    ctx.font = `${13 * devicePixelRatio}px system-ui`; ctx.textAlign = 'left';
    chat.forEach((c, i) => { ctx.globalAlpha = Math.min(1, (T.chatSecs - c.age) / 1.5); ctx.fillStyle = '#000b'; const ty = ey + eh + (22 + i * 20) * devicePixelRatio, tw = ctx.measureText('You: ' + c.t).width + 12 * devicePixelRatio; ctx.fillRect(hx, ty - 14 * devicePixelRatio, tw, 18 * devicePixelRatio); ctx.fillStyle = '#ffd7a8'; ctx.fillText('You: ' + c.t, hx + 6 * devicePixelRatio, ty); });
    ctx.globalAlpha = 1;
  }
  if (layer === 'under') meter('AIR', o2 / T.o2Max, pad + 170 * devicePixelRatio, o2 < 25 ? '#ff6a6a' : '#6ad4ff');
  meter('STAMINA', stamina / T.staminaMax, pad + 130 * devicePixelRatio, tired ? '#c0623a' : '#6fd36f');
  meter('NOISE', noiseLevel, pad + 50 * devicePixelRatio, '#7ab8ff');
  meter('FEAR', fear, pad + 90 * devicePixelRatio, fear > T.fearThreshold ? '#ff5a5a' : '#c27aff');
  if (bannerT > 0) {
    ctx.textAlign = 'center'; ctx.font = `${16 * devicePixelRatio}px system-ui`;
    const words = banner.split(' '), lines = []; let cur = '';
    for (const w of words) { if ((cur + w).length > 38) { lines.push(cur); cur = ''; } cur += w + ' '; }
    lines.push(cur);
    ctx.fillStyle = '#000b'; ctx.fillRect(0, H - (lines.length * 24 + 24) * devicePixelRatio - 10, W, (lines.length * 24 + 20) * devicePixelRatio);
    ctx.fillStyle = '#f5e9c0';
    lines.forEach((l, i) => ctx.fillText(l.trim(), W / 2, H - (lines.length * 24 - 20 - i * 24) * devicePixelRatio - 22 * devicePixelRatio));
  }
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  if (state === 'play') update(dt);
  render();
  requestAnimationFrame(frame);
}
setState('title'); load(0); requestAnimationFrame(frame);
window.__tunnels = { get battery() { return battery; }, get panic() { return panic; }, get breathPeriod() { return breathPeriod; }, get breathPhase() { return breathPhase; }, get layer() { return layer; }, get o2() { return o2; }, get hp() { return hp; }, get remains() { return remains; }, get chat() { return chat; }, get p() { return p; }, get creatures() { return creatures; }, get state() { return state; }, get level() { return level; } };
