// Synthesised audio (WebAudio). No files. Data: tunables.json, creatures.json[].sound, levels.json[].music.
const KEY = 'tunnels.settings';
export const settings = Object.assign({ master: 0.8, music: 0.6, sfx: 0.8, monsters: 0.8, mute: false },
  JSON.parse(localStorage.getItem(KEY) || '{}'));
let ac, busMaster, busMusic, busSfx, busMon, noiseBuf, music = null, musicT = 0;
export const saveSettings = () => { localStorage.setItem(KEY, JSON.stringify(settings)); applyVolumes(); };
function applyVolumes() {
  if (!ac) return;
  const t = ac.currentTime;
  busMaster.gain.setTargetAtTime(settings.mute ? 0 : settings.master, t, 0.05);
  busMusic.gain.setTargetAtTime(settings.music, t, 0.05);
  busSfx.gain.setTargetAtTime(settings.sfx, t, 0.05);
  busMon.gain.setTargetAtTime(settings.monsters, t, 0.05);
}
export function init() { // call from a user gesture
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)();
  const mk = () => { const g = ac.createGain(); return g; };
  busMaster = mk(); busMusic = mk(); busSfx = mk(); busMon = mk();
  busMusic.connect(busMaster); busSfx.connect(busMaster); busMon.connect(busMaster);
  const comp = ac.createDynamicsCompressor(); busMaster.connect(comp); comp.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVolumes();
}
const noise = () => { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s; };
function env(g, t, a, peak, d) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function panner(pan) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); return p; }
const rnd = (a, b) => a + Math.random() * (b - a);

// ---- music: a drone chord + sparse eerie pings, per level ----
export function startMusic(cfg, tun) {
  if (!ac) return; stopMusic();
  const t = ac.currentTime, g = ac.createGain(); g.gain.value = 0; g.connect(busMusic); g.gain.linearRampToValueAtTime(tun.musicLevel, t + 3);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.connect(g);
  const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 120; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  const oscs = [lfo];
  [1, 1.5, 2, 0.5].forEach((m, i) => {
    const o = ac.createOscillator(); o.type = i % 2 ? 'sine' : 'sawtooth'; o.frequency.value = cfg.root * m; o.detune.value = rnd(-8, 8);
    const og = ac.createGain(); og.gain.value = i === 3 ? 0.5 : 0.25; o.connect(og); og.connect(lp); o.start(); oscs.push(o);
  });
  music = { g, oscs, cfg, next: t + 2 };
}
export function stopMusic() {
  if (!music) return; const m = music; music = null;
  m.g.gain.setTargetAtTime(0, ac.currentTime, 0.5); setTimeout(() => m.oscs.forEach(o => { try { o.stop(); } catch {} }), 2500);
}
function ping(cfg) {
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o.frequency.value = cfg.root * 8 * cfg.notes[Math.floor(Math.random() * cfg.notes.length)];
  const p = panner(rnd(-.8, .8)); o.connect(g); g.connect(p); p.connect(busMusic); env(g, t, 0.02, 0.12, 3); o.start(t); o.stop(t + 3.2);
}

// ---- player sounds ----
export function footstep(floor = 'stone') {
  if (!ac) return; const t = ac.currentTime, n = noise(), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = floor === 'twig' ? 'highpass' : 'lowpass'; f.frequency.value = floor === 'water' ? 1400 : floor === 'twig' ? 1800 : floor === 'gravel' ? 2200 : 500;
  n.connect(f); f.connect(g); g.connect(busSfx); env(g, t, 0.005, floor === 'twig' ? 0.8 : floor === 'gravel' ? 0.45 : 0.35, floor === 'twig' ? 0.2 : 0.11);
  n.start(t, Math.random()); n.stop(t + 0.2);
}
// One breath = inhale (air rushing in, rising) then exhale (longer, falling). panic 0..1 sets depth, speed, loudness and rasp.
export function breath({ inhale, exhale, vol, panic, gasp }) {
  if (!ac) return; const t = ac.currentTime;
  const airy = (t0, dur, f0, f1, peak, atk, q) => {
    const n = noise(), bp = ac.createBiquadFilter(), lp = ac.createBiquadFilter(), g = ac.createGain(), p = panner(rnd(-.05, .05));
    bp.type = 'bandpass'; bp.Q.value = q; bp.frequency.setValueAtTime(f0, t0); bp.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    lp.type = 'lowpass'; lp.frequency.value = 2600 + panic * 1800;
    n.connect(bp); bp.connect(lp); lp.connect(g); g.connect(p); p.connect(busSfx);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + dur * atk); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.start(t0, Math.random() * 1.5); n.stop(t0 + dur + .05);
  };
  const inV = vol * (gasp ? 1.25 : .8);
  airy(t, inhale, gasp ? 600 : 450, gasp ? 1900 : 1350, inV, gasp ? .25 : .7, .8 + panic);        // inhale: rising, peaks late
  airy(t + inhale + .05, exhale, 1050, 380, vol, .18, .7 + panic * .6);                              // exhale: falling, soft attack
  if (panic > .5) { // throaty rasp / tremble on the exhale when panicking
    const o = ac.createOscillator(), lf = ac.createOscillator(), lg = ac.createGain(), lp = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(rnd(105, 135), t + inhale); o.frequency.linearRampToValueAtTime(70, t + inhale + exhale);
    lf.frequency.value = 7 + panic * 8; lg.gain.value = .5; lf.connect(lg); lg.connect(g.gain);
    lp.type = 'lowpass'; lp.frequency.value = 520; o.connect(lp); lp.connect(g); g.connect(busSfx);
    g.gain.setValueAtTime(0, t + inhale); g.gain.linearRampToValueAtTime(vol * .22 * (panic - .4), t + inhale + exhale * .2); g.gain.linearRampToValueAtTime(0, t + inhale + exhale);
    o.start(t + inhale); lf.start(t + inhale); o.stop(t + inhale + exhale + .05); lf.stop(t + inhale + exhale + .05);
  }
}

// ---- monster voices (data-driven by sound.voice) ----
export function monsterVoice(snd, dx, dist, range, alert = false) {
  if (!ac) return;
  const vol = Math.max(0, 1 - dist / range) * (alert ? 1 : 0.6); if (vol <= 0.02) return;
  const t = ac.currentTime, p = panner(dx / 6), g = ac.createGain(); g.connect(p); p.connect(busMon);
  const P = snd.pitch * (alert ? 1.25 : 1), peak = 0.3 * vol;
  if (snd.voice === 'growl') {
    const o = ac.createOscillator(), lf = ac.createOscillator(), lg = ac.createGain(), f = ac.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = P; lf.frequency.value = 22; lg.gain.value = P * .25; lf.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 400; o.connect(f); f.connect(g); env(g, t, .15, peak, alert ? 1.1 : .8);
    o.start(t); lf.start(t); o.stop(t + 1.4); lf.stop(t + 1.4);
  } else if (snd.voice === 'weep') {
    const o = ac.createOscillator(), lf = ac.createOscillator(), lg = ac.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(P, t); o.frequency.exponentialRampToValueAtTime(P * .6, t + 1.6);
    lf.frequency.value = 6; lg.gain.value = P * .04; lf.connect(lg); lg.connect(o.frequency); o.connect(g); env(g, t, .3, peak * .8, 1.6);
    o.start(t); lf.start(t); o.stop(t + 2); lf.stop(t + 2);
  } else if (snd.voice === 'flutter') {
    const n = noise(), f = ac.createBiquadFilter(), am = ac.createOscillator(), ag = ac.createGain();
    f.type = 'bandpass'; f.frequency.value = P; f.Q.value = 2; am.frequency.value = 28; ag.gain.value = .5; am.connect(ag.gain);
    const m = ac.createGain(); m.gain.value = .5; n.connect(f); f.connect(m); ag.connect(m.gain); m.connect(g); env(g, t, .05, peak * .9, .6);
    n.start(t); am.start(t); n.stop(t + .8); am.stop(t + .8);
  } else if (snd.voice === 'click') {
    for (let i = 0; i < 5; i++) { const tt = t + i * .09, n = noise(), f = ac.createBiquadFilter(), cg = ac.createGain(); f.type = 'bandpass'; f.frequency.value = P; f.Q.value = 6; n.connect(f); f.connect(cg); cg.connect(p); env(cg, tt, .002, peak * 1.2, .04); n.start(tt); n.stop(tt + .08); }
  } else if (snd.voice === 'drone') {
    const o = ac.createOscillator(), o2 = ac.createOscillator(); o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.value = P; o2.frequency.value = P * 1.01; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180; o.connect(f); o2.connect(f); f.connect(g); env(g, t, .6, peak * 1.2, 1.8); o.start(t); o2.start(t); o.stop(t + 2.6); o2.stop(t + 2.6);
  } else if (snd.voice === 'rattle') {
    const n = noise(), f = ac.createBiquadFilter(), am = ac.createOscillator(), ag = ac.createGain(), m = ac.createGain(); f.type = 'bandpass'; f.frequency.value = P * 6; f.Q.value = 3; am.frequency.value = 35; ag.gain.value = .5; m.gain.value = .5; am.connect(ag); ag.connect(m.gain); n.connect(f); f.connect(m); m.connect(g); env(g, t, .05, peak * .8, .9); n.start(t); am.start(t); n.stop(t + 1.1); am.stop(t + 1.1);
  } else if (snd.voice === 'whisper') {
    const n = noise(), f = ac.createBiquadFilter(), lf = ac.createOscillator(), lg = ac.createGain(); f.type = 'bandpass'; f.frequency.value = P; f.Q.value = 4; lf.frequency.value = 5; lg.gain.value = P * .2; lf.connect(lg); lg.connect(f.frequency); n.connect(f); f.connect(g); env(g, t, .5, peak * 1.1, 1.4); n.start(t); lf.start(t); n.stop(t + 2); lf.stop(t + 2);
  } else if (snd.voice === 'tick') {
    for (let i = 0; i < 3; i++) { const tt = t + i * .5, o = ac.createOscillator(), cg = ac.createGain(); o.type = 'square'; o.frequency.value = P; o.connect(cg); cg.connect(p); env(cg, tt, .002, peak * .5, .05); o.start(tt); o.stop(tt + .1); }
  } else if (snd.voice === 'whine') {
    const o = ac.createOscillator(), lf = ac.createOscillator(), lg = ac.createGain(); o.type = 'sine'; o.frequency.value = P; lf.frequency.value = 3; lg.gain.value = P * .05; lf.connect(lg); lg.connect(o.frequency); o.connect(g); env(g, t, .4, peak * .6, 1.6); o.start(t); lf.start(t); o.stop(t + 2.2); lf.stop(t + 2.2);
  } else { // hiss
    const n = noise(), f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = P; n.connect(f); f.connect(g);
    env(g, t, .2, peak * .7, alert ? 1 : .7); n.start(t); n.stop(t + 1.4);
  }
}
export function beep(pitch = 880) { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = pitch; o.connect(g); g.connect(busSfx); env(g, t, .005, .07, .09); o.start(t); o.stop(t + .12); }
export function hurt() { if (!ac) return; const t = ac.currentTime, n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 1.2; n.connect(f); f.connect(g); g.connect(busSfx); env(g, t, .01, .7, .35); n.start(t); n.stop(t + .5);
  const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(110, t + .35); o.connect(og); og.connect(busSfx); env(og, t, .01, .3, .35); o.start(t); o.stop(t + .45); }
export function ui() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 220; o.connect(g); g.connect(busSfx); env(g, t, .01, .15, .15); o.start(t); o.stop(t + .2); }
export function tickMusic(dt) {
  if (!ac || !music) return; musicT += dt;
  if (ac.currentTime >= music.next) { ping(music.cfg); music.next = ac.currentTime + rnd(...music.cfg.pingSecs); }
}
