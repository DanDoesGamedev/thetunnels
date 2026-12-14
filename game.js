// The Tunnels. Content in data/*.json (levels, creatures, diary); feel in data/tunables.json.
import * as A from './audio.js';
const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const fog = document.createElement('canvas'), fctx = fog.getContext('2d');
const [T, levels, creatureDefs, diary, floors] = await Promise.all(
  ['tunables', 'levels', 'creatures', 'diary', 'floors'].map(n => fetch(`data/${n}.json`).then(r => r.json())));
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
  if (e.pointerType === 'mouse') return;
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

// ---- bindings (remappable in #17) ----
const BIND = { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], torch: ['Space', 'KeyF'], sprint: ['ShiftLeft', 'ShiftRight'], pause: ['KeyP', 'Escape'] };
const DEFAULT_BIND = JSON.parse(JSON.stringify(BIND));
try { Object.assign(BIND, JSON.parse(localStorage.getItem('tunnels.keys') || '{}')); } catch {}
const down = a => BIND[a].some(k => keys.has(k));
let capturing = null; // action being rebound
// ---- state ----
const Q = new URLSearchParams(location.search); // dev flags: ?nofog ?level=N
let stamina = 100, tired = false, sprintHeld = false, events = [], noiseLevel = 0, fear = 0, stepAcc = 0, breathT = 0, voiceT = new WeakMap(), now = 0, level = 0, map, p, creatures, items, torchOn, battery, banner = '', bannerT = 0, noise = 0, face = 0, found = 0, lastNoiseAt;
const solid = (x, y) => { const c = map[Math.floor(y)]?.[Math.floor(x)]; return c === undefined || c === '#'; };

function load(n) {
  level = n;
  const rows = levels[n].map;
  map = rows.map(r => [...r]);
  creatures = []; items = [];
  let diaryIdx = 0;
  const lines = diary.filter(d => d.level === n);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    const cx = x + .5, cy = y + .5;
    if (c === 'S') p = { x: cx, y: cy };
    else if (c === 'B') items.push({ kind: 'battery', x: cx, y: cy });
    else if (c === 'D') items.push({ kind: 'diary', x: cx, y: cy, text: lines[diaryIdx++ % Math.max(lines.length, 1)]?.text || '...' });
    else if (defById[c]) creatures.push({ def: defById[c], x: cx, y: cy, lit: false, home: [cx, cy] });
    if (!'#.E'.includes(c) && !floors[c]) map[y][x] = '.';
  }));
  events = []; stamina = T.staminaMax; tired = false; fear = 0; noiseLevel = 0; torchOn = true; if (n === 0) { battery = T.batteryMax; found = 0; }
  buildTexture(); face = 0; say(levels[n].name, 3); A.startMusic(levels[n].music, T);
}
const hash = (x, y, k = 0) => { let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
let tex = null; const TS = 32;
function buildTexture() {
  tex = document.createElement('canvas'); tex.width = map[0].length * TS; tex.height = map.length * TS;
  const t = tex.getContext('2d'), wall = (x, y) => map[y]?.[x] === '#' || map[y]?.[x] === undefined;
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) {
    const px = x * TS, py = y * TS;
    if (wall(x, y)) { t.fillStyle = '#17151a'; t.fillRect(px, py, TS, TS); continue; }
    const exit = map[y][x] === 'E', v = hash(x, y);
    t.fillStyle = exit ? '#3a6b44' : `hsl(28 ${10 + v * 8}% ${22 + v * 7}%)`; t.fillRect(px, py, TS, TS);
    for (let i = 0; i < 9; i++) { // pebbles, cracks, stains
      const a = hash(x, y, i + 1), b = hash(x, y, i + 20), r = 1 + hash(x, y, i + 40) * 3;
      t.fillStyle = i % 3 === 0 ? 'rgba(0,0,0,.25)' : i % 3 === 1 ? 'rgba(160,140,110,.28)' : 'rgba(70,55,40,.4)';
      t.beginPath(); t.ellipse(px + a * TS, py + b * TS, r * 1.4, r, a * 6, 0, 7); t.fill();
    }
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
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) if (wall(x, y)) { // rock grain
    for (let i = 0; i < 4; i++) { t.fillStyle = 'rgba(255,255,255,.04)'; t.fillRect(x * TS + hash(x, y, i) * TS, y * TS + hash(x, y, i + 9) * TS, 6, 2); }
  }
}
function emitNoise(x, y, loud) { // loud 0..~1 -> radius in tiles
  events.push({ x, y, r: loud * T.noiseRange, t: T.noiseEventSecs });
  if (x === p.x && y === p.y) noiseLevel = Math.min(1, Math.max(noiseLevel, loud));
}
function say(t, s = T.bannerSecs) { banner = t; bannerT = s; }

function setState(s) {
  state = s;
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
const panel = $('settings'), mainUI = ['ovSub', 'btnPlay', 'btnSettings', 'help'];
function showSettings(on) { panel.hidden = !on; mainUI.forEach(id => { $(id).style.display = on ? 'none' : ''; }); if (on) A.init(); }
panel.querySelectorAll('[data-k]').forEach(el => {
  const k = el.dataset.k, chk = el.type === 'checkbox';
  chk ? (el.checked = A.settings[k]) : (el.value = A.settings[k]);
  el.addEventListener('input', () => { A.settings[k] = chk ? el.checked : +el.value; A.saveSettings(); });
});
$('btnSettings').addEventListener('click', () => showSettings(true));
$('btnBack').addEventListener('click', () => { showSettings(false); A.ui(); });
$('btnPlay').addEventListener('click', () => {
  A.init(); A.ui();
  if (state === 'pause') return setState('play');
  if (state === 'dead') { load(level); return setState('play'); } // retry the current corridor
  load(+Q.get('level') || 0); setState('play');
});

// ---- simulation ----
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
  if (d > T.coneRange) return false;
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
  const wantSprint = (down('sprint') || sprintHeld) && (ix || iy);
  if (tired && stamina >= T.staminaResumeAt) tired = false;
  const sprinting = wantSprint && !tired && stamina > 0;
  if (sprinting) { stamina = Math.max(0, stamina - T.staminaDrainPerSec * dt); if (stamina <= 0) tired = true; }
  else stamina = Math.min(T.staminaMax, stamina + T.staminaRegenPerSec * (m > .1 ? .6 : 1.6) * dt);
  const sp = T.playerSpeed * (fl?.speed ?? 1) * (sprinting ? T.sprintMult : 1) * dt;
  move(p, ix * sp, iy * sp, T.playerRadius);
  noise = Math.hypot(ix, iy);
  stepAcc += noise * sp;
  if (stepAcc > T.stepDistance) {
    stepAcc = 0; let loud = T.stepNoise * (fl?.noise ?? 1) * (sprinting ? T.sprintNoiseMult : 1);
    if (fl?.snap) { loud = fl.snap * T.stepNoise; map[Math.floor(p.y)][Math.floor(p.x)] = '.'; buildTexture(); say('*SNAP*', 1); A.footstep('twig'); }
    else A.footstep(fl?.sound || 'stone');
    if (loud > 0) emitNoise(p.x, p.y, loud);
  }
  noiseLevel = Math.max(0, noiseLevel - T.noiseDecayPerSec * dt);
  breathT -= dt; const bi = Math.min(1, Math.max(noise * .6, fear * T.fearBreathBoost, sprinting ? 1 : 0, tired ? .8 : 0));
  if (breathT <= 0) { A.breathe(bi); breathT = (bi > .1 ? T.breathMoveSecs : T.breathBaseSecs) / 2 * (1 - fear * .5); }
  A.tickMusic(dt);
  if (now - mouseAt < T.mouseAimTimeoutSecs && mouse) face = Math.atan2(mouse[1] - H / 2, mouse[0] - W / 2);
  else if (m > 0.1) face = Math.atan2(iy, ix);

  if (torchPressed) { torchOn = !torchOn; torchPressed = false; }
  if (torchOn && battery > 0) battery = Math.max(0, battery - T.batteryDrainPerSec * dt);
  const beam = torchOn && battery > 0;

  for (const c of creatures) {
    c.lit = inBeam(c.x, c.y);
    const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
    const tr = c.def.traits;
    let go = d < T.creatureSense && d > 0.01, dir = 1;
    if (tr.includes('freezeWhenLit') && c.lit) go = false;
    let tx = p.x, ty = p.y, td = d;
    if (tr.includes('hearsNoise')) { // goes to the nearest audible noise event, else stays put
      let best = null;
      for (const e of events) { if (e.from === c) continue; const ed = Math.hypot(e.x - c.x, e.y - c.y); if (ed < e.r && (!best || ed < best.d)) best = { e, d: ed }; }
      if (best) { c.target = [best.e.x, best.e.y]; }
      if (c.target) { tx = c.target[0]; ty = c.target[1]; td = Math.hypot(tx - c.x, ty - c.y); if (td < .35) { c.target = null; go = false; } } else go = false;
    }
    if (tr.includes('knowsWhenScared') && fear < T.fearThreshold) go = false;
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
    if (d < T.creatureKillRadius) {
      if (c.def.touch === 'drain') { battery = Math.max(0, battery - 40); c.x = c.home[0]; c.y = c.home[1]; say('The moth drained your battery!', 2); }
      else { deathNote = `The ${c.def.name}. ${c.def.rule}`; return setState('dead'); }
    }
  }
  let nearest = 99; for (const c of creatures) nearest = Math.min(nearest, Math.hypot(c.x - p.x, c.y - p.y));
  const threat = Math.max(0, 1 - nearest / T.fearRange);
  fear = threat > fear ? Math.min(1, fear + T.fearRisePerSec * dt * (.4 + threat)) : Math.max(0, fear - T.fearFallPerSec * dt);
  events = events.filter(e => (e.t -= dt) > 0);
  items = items.filter(it => {
    if (Math.hypot(it.x - p.x, it.y - p.y) > 0.6) return true;
    if (it.kind === 'battery') { battery = Math.min(T.batteryMax, battery + T.batteryPickup); say('Battery +' + T.batteryPickup, 2); }
    else { found++; say(it.text); }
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
function drawCreature(c, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = c.def.color; ctx.globalAlpha = c.lit ? 1 : .85;
  (SHAPES[c.def.shape] || SHAPES.shade)(c, s); ctx.restore();
}
function drawPlayer(x, y, s) {
  const br = Math.sin(now * (noise > .1 ? 9 : 2.4)), bob = noise > .1 ? Math.abs(Math.sin(now * 9)) * s * .03 : 0;
  ctx.save(); ctx.translate(x, y - bob); ctx.rotate(face);
  ctx.fillStyle = '#d8d2c4'; ctx.beginPath(); ctx.ellipse(0, 0, s * (.22 + br * .015), s * (.27 + br * .02), 0, 0, 7); ctx.fill();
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
  for (const it of items) {
    ctx.fillStyle = it.kind === 'battery' ? '#5be37a' : '#e8d9a8';
    const r = s * .18; ctx.fillRect(sx(it.x) - r, sy(it.y) - r, r * 2, r * 2);
  }
  for (const c of creatures) drawCreature(c, sx(c.x), sy(c.y), s);
  drawPlayer(sx(p.x), sy(p.y), s);

  // fog: darken everything, then cut out ambient glow + raycast torch cone
  fctx.globalCompositeOperation = 'source-over'; fctx.clearRect(0, 0, W, H);
  fctx.fillStyle = `rgba(0,0,0,${T.fogAlpha})`; fctx.fillRect(0, 0, W, H);
  fctx.globalCompositeOperation = 'destination-out';
  const cx = W / 2, cy = H / 2;
  let g = fctx.createRadialGradient(cx, cy, 0, cx, cy, T.ambientRadius * s);
  g.addColorStop(0, 'rgba(0,0,0,.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  fctx.fillStyle = g; fctx.beginPath(); fctx.arc(cx, cy, T.ambientRadius * s, 0, 7); fctx.fill();
  if (torchOn && battery > 0) {
    const flicker = battery < 20 ? .5 + .5 * Math.sin(now * 40) * Math.random() : 1;
    const reach = T.coneRange * (.55 + .45 * Math.min(1, battery / 30));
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
  // HUD
  const pad = 14 * devicePixelRatio, bw = 160 * devicePixelRatio, bh = 12 * devicePixelRatio;
  ctx.fillStyle = '#000a'; ctx.fillRect(W - bw - pad, pad, bw, bh);
  ctx.fillStyle = battery < 20 ? '#e05252' : T.accent; ctx.fillRect(W - bw - pad, pad, bw * battery / T.batteryMax, bh);
  ctx.fillStyle = '#e6e6e6'; ctx.font = `${12 * devicePixelRatio}px system-ui`; ctx.textAlign = 'right';
  ctx.fillText(torchOn ? 'TORCH ON' : 'TORCH OFF', W - pad, pad + bh + 14 * devicePixelRatio);
  const meter = (label, v, y, col) => { ctx.fillStyle = '#000a'; ctx.fillRect(W - bw - pad, y, bw, bh); ctx.fillStyle = col; ctx.fillRect(W - bw - pad, y, bw * v, bh);
    ctx.fillStyle = '#e6e6e6'; ctx.textAlign = 'right'; ctx.font = `${11 * devicePixelRatio}px system-ui`; ctx.fillText(label, W - pad, y + bh + 12 * devicePixelRatio); };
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
window.__tunnels = { get p() { return p; }, get creatures() { return creatures; }, get state() { return state; }, get level() { return level; } };
