// The Tunnels. Content in data/*.json (levels, creatures, diary); feel in data/tunables.json.
import * as A from './audio.js';
const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const fog = document.createElement('canvas'), fctx = fog.getContext('2d');
const [T, levels, creatureDefs, diary] = await Promise.all(
  ['tunables', 'levels', 'creatures', 'diary'].map(n => fetch(`data/${n}.json`).then(r => r.json())));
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
  if (e.code === 'Space' || e.code === 'KeyF') { if (!e.repeat) torchPressed = true; e.preventDefault(); }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (state === 'play') setState('pause'); else if (state === 'pause') setState('play'); }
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
$('btnTorch').addEventListener('pointerdown', e => { e.preventDefault(); torchPressed = true; });

// ---- state ----
let stepAcc = 0, breathT = 0, voiceT = new WeakMap(), now = 0, level = 0, map, p, creatures, items, torchOn, battery, banner = '', bannerT = 0, noise = 0, face = 0, found = 0, lastNoiseAt;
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
    if (!'#.'.includes(c) && c !== 'E') map[y][x] = '.';
  }));
  torchOn = true; if (n === 0) { battery = T.batteryMax; found = 0; }
  face = 0; say(levels[n].name, 3); A.startMusic(levels[n].music, T);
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
  load(0); setState('play');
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
  let ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let iy = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  if (stick) { ix += stick.x; iy += stick.y; }
  const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
  const sp = T.playerSpeed * dt;
  move(p, ix * sp, iy * sp, T.playerRadius);
  noise = Math.hypot(ix, iy);
  stepAcc += noise * sp; if (stepAcc > T.stepDistance) { stepAcc = 0; A.footstep('stone'); }
  breathT -= dt; if (breathT <= 0) { A.breathe(noise); breathT = noise > .1 ? T.breathMoveSecs / 2 : T.breathBaseSecs / 2; }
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
    if (tr.includes('hearsNoise') && noise < T.noiseThreshold) go = false;
    if (tr.includes('drawnToLight') && !beam) go = false;
    if (tr.includes('fleeWhenLit') && c.lit) dir = -1;
    if (go) move(c, dx / d * c.def.speed * dt * dir, dy / d * c.def.speed * dt * dir, 0.3);
    const vt = voiceT.get(c) ?? { t: Math.random() * 3, near: false };
    vt.t -= dt; const near = d < T.monsterVoiceRange && go;
    if (near && !vt.near) { A.monsterVoice(c.def.sound, dx, d, T.monsterVoiceRange, true); vt.t = 4; }
    else if (d < T.monsterVoiceRange && vt.t <= 0) { A.monsterVoice(c.def.sound, dx, d, T.monsterVoiceRange); vt.t = T.monsterIdleSecs[0] + Math.random() * (T.monsterIdleSecs[1] - T.monsterIdleSecs[0]); }
    vt.near = near; voiceT.set(c, vt);
    if (d < T.creatureKillRadius) {
      if (c.def.touch === 'drain') { battery = Math.max(0, battery - 40); c.x = c.home[0]; c.y = c.home[1]; say('The moth drained your battery!', 2); }
      else { deathNote = `The ${c.def.name}. ${c.def.rule}`; return setState('dead'); }
    }
  }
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
function render() {
  ctx.fillStyle = T.background; ctx.fillRect(0, 0, W, H);
  if (!map) return;
  const s = scale, ox = W / 2 - p.x * s, oy = H / 2 - p.y * s;
  const sx = x => x * s + ox, sy = y => y * s + oy;
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) {
    const c = map[y][x];
    ctx.fillStyle = c === '#' ? '#6a7388' : c === 'E' ? '#3f9a52' : (x + y) % 2 ? '#3c4356' : '#444c60';
    ctx.fillRect(sx(x), sy(y), s + 1, s + 1);
  }
  for (const it of items) {
    ctx.fillStyle = it.kind === 'battery' ? '#5be37a' : '#e8d9a8';
    const r = s * .18; ctx.fillRect(sx(it.x) - r, sy(it.y) - r, r * 2, r * 2);
  }
  for (const c of creatures) {
    ctx.fillStyle = c.def.color; ctx.globalAlpha = c.lit ? 1 : .8;
    ctx.beginPath(); ctx.arc(sx(c.x), sy(c.y), s * .3, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), s * .26, 0, 7); ctx.fill();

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
  ctx.drawImage(fog, 0, 0);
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
window.__tunnels = { get state() { return state; }, get level() { return level; } };
