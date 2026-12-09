// Synthesized sound effects (WebAudio, no files). Kept soft on purpose: sine/triangle tones with gentle attacks, a warm
// low-pass + light compressor on a master bus, and a quiet echo for the chimes, so nothing is harsh on phone speakers.
// sfx(kind): pick | tap | move | capture | castle | promote | check | illegal | win | lose | draw | start
//            | correct | wrong | lesson   (unknown kinds are ignored)
// Every sfx() also fires a short haptic pulse (navigator.vibrate) for the kinds in HAPTIC, unless the sound is muted or
// the "Haptic feedback" setting (chessSettings.haptics) is off. haptic(kind) is exposed for callers that want only the buzz.
let actx = null, muted = false, noiseBuf = null, bus = null, echo = null;
muted = (window.Store ? Store.get('chessMuted') : (function () { try { return localStorage.getItem('chessMuted'); } catch (e) { return null; } })()) === '1';
function setMuted(v) { muted = !!v; if (window.Store) Store.set('chessMuted', muted ? '1' : '0'); else { try { localStorage.setItem('chessMuted', muted ? '1' : '0'); } catch (e) {} } }
window.getMuted = () => muted; // setMuted and sfx are global function declarations
function ac() {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null; // browsers refuse audio before the first tap/click on this page
  if (!actx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; actx = new A(); }
  if (actx.state === 'suspended') actx.resume();
  if (!bus) { // master: volume -> warm low-pass -> gentle compressor -> speakers; chimes also feed a quiet echo
    const g = actx.createGain(), lp = actx.createBiquadFilter(), cmp = actx.createDynamicsCompressor();
    g.gain.value = 0.6; lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
    cmp.threshold.value = -18; cmp.knee.value = 12; cmp.ratio.value = 3; cmp.attack.value = 0.004; cmp.release.value = 0.2;
    g.connect(lp).connect(cmp).connect(actx.destination); bus = g;
    const d = actx.createDelay(1), fb = actx.createGain(), wet = actx.createGain(), dl = actx.createBiquadFilter();
    d.delayTime.value = 0.17; fb.gain.value = 0.28; wet.gain.value = 0.22; dl.type = 'lowpass'; dl.frequency.value = 2600;
    d.connect(dl).connect(fb).connect(d); dl.connect(wet).connect(bus); echo = d;
  }
  return actx;
}
function noise(a) {
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const n = a.createBufferSource(); n.buffer = noiseBuf; return n;
}
const vary = (f) => f * (0.97 + Math.random() * 0.06); // tiny pitch variation so repeated moves don't sound robotic
// soft wooden "tok" of a piece set down: a short rounded body tone plus a tiny filtered click
function tap(a, t, f, vol) {
  f = vary(f);
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f * 1.25, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.025);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
  o.connect(g).connect(bus); o.start(t); o.stop(t + 0.13);
  const n = noise(a), bp = a.createBiquadFilter(), ng = a.createGain();
  bp.type = 'bandpass'; bp.frequency.value = vary(2400); bp.Q.value = 1.4;
  ng.gain.setValueAtTime(vol * 0.35, t); ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.018);
  n.connect(bp).connect(ng).connect(bus); n.start(t, Math.random() * 0.3); n.stop(t + 0.03);
}
// glassy bell: fundamental + two quiet partials, soft attack, natural decay; `wet` sends a little to the echo
function bell(a, t, f, dur, vol, wet = true) {
  [[1, 1], [2, 0.28], [3.01, 0.08]].forEach(([m, v]) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f * m;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + dur / m);
    o.connect(g); g.connect(bus); if (wet && echo) g.connect(echo); o.start(t); o.stop(t + dur / m + 0.02);
  });
}
// mellow pad note (triangle through a low-pass): used for the calmer end-of-game sounds
function soft(a, t, f, dur, vol) {
  const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
  o.type = 'triangle'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1400;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(lp).connect(g); g.connect(bus); if (echo) g.connect(echo); o.start(t); o.stop(t + dur + 0.02);
}
// muffled low "thup" for an illegal attempt: a short low triangle blip, deliberately dull so it never sounds like an alarm
function thud(a, t, f, vol) {
  const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(f * 1.15, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
  lp.type = 'lowpass'; lp.frequency.value = 900;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.14);
  o.connect(lp).connect(g); g.connect(bus); o.start(t); o.stop(t + 0.16);
}
// haptics: short patterns (ms, or [on, off, on, ...]); kinds not listed don't vibrate (pick/tap/start stay silent to the hand)
const HAPTIC = { move: 10, capture: 20, castle: [10, 50, 10], promote: [15, 50, 25], check: [20, 60, 20], illegal: 25,
  win: [30, 60, 30, 60, 30, 90, 80], lose: 40, draw: 30, correct: [15, 50, 30], wrong: [35, 50, 35], lesson: [25, 60, 25, 60, 60] };
function hapticsOn() {
  if (muted) return false;
  try { const o = window.Store ? Store.getJSON('chessSettings', {}) : JSON.parse(localStorage.getItem('chessSettings') || '{}'); return !o || o.haptics !== false; } catch (e) { return true; }
}
function haptic(kind) {
  const p = HAPTIC[kind]; if (p == null || !navigator.vibrate || !hapticsOn()) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // vibrate is ignored (and warns) before the first tap
  try { navigator.vibrate(p); } catch (e) {}
}
window.haptic = haptic;
const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G6: 1568 };
function sfx(kind) {
  if (muted) return; haptic(kind); const a = ac(); if (!a) return; const t = a.currentTime + 0.01;
  switch (kind) {
    case 'pick': tap(a, t, 900, 0.08); break;
    case 'tap': tap(a, t, 1200, 0.05); break; // optional UI button tick, barely there
    case 'move': tap(a, t, 330, 0.55); break;
    case 'capture': tap(a, t, 250, 0.6); tap(a, t + 0.05, 300, 0.34); break;
    case 'castle': tap(a, t, 330, 0.46); tap(a, t + 0.12, 295, 0.42); break;
    case 'promote': tap(a, t, 330, 0.4); [N.E5, N.G5, N.C6].forEach((f, i) => bell(a, t + 0.04 + i * 0.075, f, 0.7, 0.14)); break;
    case 'check': tap(a, t, 330, 0.3); bell(a, t + 0.02, N.A5, 0.45, 0.13, false); bell(a, t + 0.11, N.E5, 0.55, 0.12, false); break;
    case 'illegal': thud(a, t, 150, 0.32); thud(a, t + 0.09, 130, 0.26); break;
    case 'win': // happy little fanfare: rising arpeggio, then a soft major chord with a sparkle on top
      [N.C5, N.E5, N.G5].forEach((f, i) => bell(a, t + i * 0.1, f, 0.8, 0.13));
      [N.C5, N.E5, N.G5].forEach((f) => soft(a, t + 0.32, f, 1.2, 0.06));
      bell(a, t + 0.3, N.C6, 1.3, 0.14); bell(a, t + 0.42, N.E6, 1.0, 0.06); break;
    case 'lose': soft(a, t, N.A4, 0.55, 0.13); soft(a, t + 0.22, N.F4, 0.85, 0.12); break; // soft, neutral, no "fail" buzzer
    case 'draw': soft(a, t, N.G4, 0.6, 0.12); soft(a, t + 0.2, N.D5, 0.85, 0.1); break;
    case 'start': bell(a, t, N.G4, 0.5, 0.09); bell(a, t + 0.09, N.C5, 0.7, 0.1); break;
    case 'correct': bell(a, t, N.E5, 0.5, 0.12, false); bell(a, t + 0.09, N.A5, 0.75, 0.13); break; // bright "ding-ding" up a fourth
    case 'wrong': soft(a, t, N.E4, 0.28, 0.13); soft(a, t + 0.12, N.C4, 0.42, 0.12); break;     // gentle low "uh-uh", no buzz
    case 'lesson': // warm "well done" jingle, lighter than a game win
      [N.G4, N.C5, N.E5, N.G5].forEach((f, i) => bell(a, t + i * 0.085, f, 0.75, 0.11));
      soft(a, t + 0.3, N.C5, 0.9, 0.07); bell(a, t + 0.34, N.C6, 1.0, 0.1); break;
  }
}
