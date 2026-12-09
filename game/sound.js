// Synthesized sound effects (WebAudio, no files). Kept soft on purpose: sine/triangle tones with gentle attacks, a warm
// low-pass + light compressor on a master bus, and a quiet echo for the chimes, so nothing is harsh on phone speakers.
// sfx(kind): pick | move | capture | castle | promote | check | win | lose | draw | start   (unknown kinds are ignored)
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
const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5 };
function sfx(kind) {
  if (muted) return; const a = ac(); if (!a) return; const t = a.currentTime + 0.01;
  switch (kind) {
    case 'pick': tap(a, t, 900, 0.1); break;
    case 'move': tap(a, t, 330, 0.62); break;
    case 'capture': tap(a, t, 250, 0.66); tap(a, t + 0.055, 300, 0.38); break;
    case 'castle': tap(a, t, 330, 0.5); tap(a, t + 0.13, 300, 0.46); break;
    case 'promote': [N.E5, N.G5, N.C6].forEach((f, i) => bell(a, t + i * 0.08, f, 0.7, 0.16)); break;
    case 'check': tap(a, t, 330, 0.35); bell(a, t + 0.02, N.A5, 0.45, 0.16, false); bell(a, t + 0.11, N.E5, 0.55, 0.14, false); break;
    case 'win': [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => bell(a, t + i * 0.11, f, 1.1, 0.15)); break;
    case 'lose': soft(a, t, N.A4, 0.55, 0.16); soft(a, t + 0.22, N.F4, 0.8, 0.15); break;
    case 'draw': soft(a, t, N.G4, 0.6, 0.15); soft(a, t + 0.2, N.D5, 0.8, 0.12); break;
    case 'start': bell(a, t, N.G4, 0.5, 0.1); bell(a, t + 0.09, N.C5, 0.7, 0.12); break;
  }
}
