// clock-page.js: the over-the-board chess clock page (clock.html). Logic lives in clock-core.js (ClockCore); the time-control
// list and custom-time editor are shared with Play -> Friend (clock-ui.js, ClockUI). This file adds the clock settings screen and
// the full-screen clock. Stored in localStorage 'chessClockV2' (migrated once from the v1 keys chessClockCfg / chessClockPresets).
(function () {
  'use strict';
  const root = document.getElementById('pgRoot'), C = window.ClockCore, UI = window.ClockUI;
  if (!root || !C || !UI || !window.Store) return;
  const body = document.body, { I, toast, toggle, head, $ } = UI;
  let view = 'list';
  const U = UI.mount({
    root, selKey: 'sel', title: 'Time controls', back: 'clock', startLabel: 'Start',
    listExtra: () => `<button type="button" class="ckib" data-act="set" aria-label="Clock settings">${I('settings')}</button>`,
    onStart: () => { newClock(); U.show('clock'); goFull(); },
    onShow: (v) => { view = v; if (v === 'clock') { openClock(); return false; } closeClock(); return true; },
    views: { set: renderSet },
    onAction: (t) => {
      if (t.dataset.act === 'clock') { if (!clk || !clk.started) newClock(); U.show('clock'); }
      else if (t.dataset.act === 'set') U.show('set');
      else if (t.dataset.col) { U.S.theme = t.dataset.col; save(); renderSet(); $(`[data-col="${U.S.theme}"]`).focus(); sfx('pick'); }
      else if (t.id === 'ckrestore') U.ask('Restore the default time controls? Your custom times are kept.', 'Restore', () => { U.S.hidden = []; save(); toast('Default time controls restored'); });
      else return false;
      return true;
    },
    onChange: (t) => {
      if (t.id === 'cksnd') U.S.sound = t.checked; else if (t.id === 'ckfs') U.S.full = t.checked; else return false;
      save(); return true;
    },
  });
  const save = U.save, selected = () => U.selected() || C.PRESETS[5];
  const sfx = (k) => { if (U.S.sound && window.sfx) try { window.sfx(k); } catch (e) {} };
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} };

  function renderSet() {
    const S = U.S, fsOk = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    root.innerHTML = `<div class="ckscreen" id="ckset">${head('Clock settings', 'list')}
<h2 class="ckh2">Theme colour</h2><div class="ckcolors" role="radiogroup" aria-label="Theme colour">${C.THEMES.map(([k, n]) => `<button type="button" role="radio" class="ckcol" data-col="${k}" aria-checked="${k === S.theme}" aria-label="${n}">${k === S.theme ? I('check') : ''}</button>`).join('')}</div>
<div class="ckcard">${toggle('cksnd', 'Sound', S.sound)}${toggle('ckfs', 'Full screen', S.full && fsOk, fsOk ? 'Go full screen when the clock starts' : 'Not supported on this device', !fsOk)}</div>
<button type="button" class="ckout" id="ckrestore">${I('rotate-ccw')} Restore default time controls</button></div>`;
  }

  // ---------------------------------------------------------------- the clock
  const ov = document.createElement('div');
  ov.id = 'ckclock'; ov.hidden = true; ov.setAttribute('role', 'application'); ov.setAttribute('aria-label', 'Chess clock');
  const half = (p) => `<section class="ckhalf ${p ? 'top' : 'bot'}" data-p="${p}"><div class="ckpad" role="button" tabindex="0"><span class="ckdig">0:00</span><span class="cksub"></span></div>
<span class="ckmoves">Moves: 0</span>${p ? `<div class="cktcn"><span></span><button type="button" class="ckib sm" data-ck="tc" aria-label="Time controls">${I('sliders-horizontal')}</button></div>` : ''}</section>`;
  ov.innerHTML = `${half(1)}<div class="ckbar" role="toolbar" aria-label="Clock controls">
<button type="button" data-ck="reset" aria-label="Reset clock">${I('rotate-ccw')}</button><button type="button" data-ck="pause" aria-label="Pause">${I('pause')}</button>
<button type="button" data-ck="tc" aria-label="Time controls">${I('alarm-clock')}</button><button type="button" data-ck="snd" aria-label="Sound"></button></div>${half(0)}`;
  body.appendChild(ov);
  const H = [0, 1].map((p) => { const el = $(`.ckhalf[data-p="${p}"]`, ov); return { el, pad: $('.ckpad', el), dig: $('.ckdig', el), sub: $('.cksub', el), mv: $('.ckmoves', el), txt: '', lab: '' }; });
  const BTN = { reset: $('[data-ck="reset"]', ov), pause: $('[data-ck="pause"]', ov), snd: $('[data-ck="snd"]', ov) };
  let clk = null, raf = 0, wake = null, lastKey = 0;
  const now = () => performance.now();
  const NAMES = ['Player one', 'Player two'];

  function newClock() { clk = C.create(selected()); }
  function paint() {
    if (!clk) return;
    const t = now(); tick(t);
    for (const p of [0, 1]) {
      const h = H[p], ms = C.remaining(clk, p, t), txt = C.fmt(ms), on = clk.active === p && !clk.paused && clk.flag == null;
      if (txt !== h.txt) { h.txt = txt; h.dig.textContent = txt; h.dig.classList.toggle('long', txt.length > 5); }
      const cls = h.el.classList; cls.toggle('on', on); cls.toggle('flag', clk.flag === p); cls.toggle('low', on && C.isLow(clk, p, t)); cls.toggle('held', clk.paused && clk.active === p && clk.flag == null);
      const dl = C.delayLeft(clk, p, t), l = clk.cfg.p[p];
      const low = on && C.isLow(clk, p, t);
      h.sub.textContent = clk.flag === p ? 'Time is up' : low ? 'Low time' : dl > 0 && on ? `Delay ${(Math.ceil(dl / 100) / 10).toFixed(1)}` : l.length > 1 ? `Stage ${clk.stage[p] + 1} of ${l.length}` : clk.started ? (clk.white === p ? 'White' : 'Black') : '';
      h.mv.textContent = 'Moves: ' + clk.moves[p];
      const state = clk.flag === p ? 'out of time' : !clk.started ? 'tap to start the other clock' : on ? (low ? 'low time, ' : '') + 'running, tap to end your move' : clk.paused ? 'paused' : 'waiting';
      const lab = `${NAMES[p]} clock, ${txt}, ${state}`; if (lab !== h.lab) { h.lab = lab; h.pad.setAttribute('aria-label', lab); }
    }
    ov.classList.toggle('ready', !clk.started); ov.classList.toggle('paused', clk.paused && clk.flag == null);
    $('.cktcn span', ov).textContent = clk.cfg.name;
    BTN.reset.disabled = !clk.started;
    const pk = clk.paused && clk.flag == null ? 'play' : 'pause';
    if (BTN.pause.dataset.ic !== pk) { BTN.pause.dataset.ic = pk; BTN.pause.innerHTML = I(pk); BTN.pause.setAttribute('aria-label', pk === 'play' ? 'Resume' : 'Pause'); }
    BTN.pause.disabled = !clk.started || clk.flag != null;
    const sk = U.S.sound ? 'volume-2' : 'volume-x';
    if (BTN.snd.dataset.ic !== sk) { BTN.snd.dataset.ic = sk; BTN.snd.innerHTML = I(sk); BTN.snd.setAttribute('aria-label', U.S.sound ? 'Sound on' : 'Sound off'); BTN.snd.setAttribute('aria-pressed', U.S.sound ? 'true' : 'false'); }
  }
  function tick(t) {
    const was = clk.flag; C.tick(clk, t);
    if (was == null && clk.flag != null) { sfx('lose'); buzz([300, 120, 300, 120, 500]); }
  }
  const loop = () => { raf = 0; paint(); if (view === 'clock' && clk && clk.active != null && !clk.paused && clk.flag == null && !document.hidden) raf = requestAnimationFrame(loop); };
  const kick = () => { if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); };
  function press(p) {
    if (!clk || U.dialogOpen()) return;
    if (C.press(clk, p, now())) { sfx('pick'); buzz(25); }
    paint(); kick();
  }
  function togglePause() { if (!clk) return; if (clk.paused) C.resume(clk, now()); else C.pause(clk, now()); paint(); kick(); }
  function goFull() {
    if (!U.S.full || document.fullscreenElement || document.webkitFullscreenElement) return;
    const d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
    if (f) try { const r = f.call(d, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  }
  function exitFull() {
    const f = document.exitFullscreen || document.webkitExitFullscreen;
    if ((document.fullscreenElement || document.webkitFullscreenElement) && f) try { const r = f.call(document); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  }
  async function lockWake() {
    try { if (navigator.wakeLock && !wake && view === 'clock' && !document.hidden) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { wake = null; }
  }
  const unlockWake = () => { try { if (wake) wake.release(); } catch (e) {} wake = null; };
  function openClock() {
    ov.hidden = false; ov.dataset.theme = U.S.theme; body.classList.add('ck-running');
    H.forEach((h) => { h.txt = ''; h.lab = ''; }); paint(); kick(); lockWake();
    setTimeout(() => { try { H[0].pad.focus({ preventScroll: true }); } catch (e) {} }, 0);
  }
  function closeClock() {
    if (ov.hidden) return;
    if (clk && clk.started && clk.flag == null && !clk.paused) C.pause(clk, now()); // leaving the clock pauses the game
    ov.hidden = true; body.classList.remove('ck-running'); if (raf) cancelAnimationFrame(raf); raf = 0; unlockWake(); exitFull();
  }

  ov.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('button')) return;
    const h = e.target.closest('.ckhalf'); if (!h) return;
    e.preventDefault(); press(+h.dataset.p);
  });
  // assistive tech "click" (no pointer) on a half
  ov.addEventListener('click', (e) => { const pad = e.target.closest('.ckpad'); if (pad && e.detail === 0 && Date.now() - lastKey > 300) press(+pad.closest('.ckhalf').dataset.p); });
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ck]'); if (!b) return;
    const k = b.dataset.ck;
    if (k === 'reset') { if (clk.started && clk.flag == null) { const wasRun = !clk.paused; if (wasRun) togglePause(); U.ask('Reset the clock?', 'Reset', () => { newClock(); paint(); }); } else { newClock(); paint(); } }
    else if (k === 'pause') togglePause();
    else if (k === 'tc') U.show('list');
    else if (k === 'snd') { U.S.sound = !U.S.sound; save(); paint(); sfx('pick'); }
  });
  document.addEventListener('keydown', (e) => {
    if (U.dialogOpen()) return;
    if (view !== 'clock' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target.closest && e.target.closest('button, input, select, a');
    if (e.key === ' ' || e.key === 'Enter') { // Space always ends the move; Enter still activates a focused control
      if (tag && e.key === 'Enter') return; e.preventDefault(); lastKey = Date.now(); if (e.repeat) return;
      press(!clk.started ? 0 : clk.active == null ? 0 : clk.active);
    } else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); togglePause(); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      if (clk.started && clk.flag == null && !clk.paused) togglePause(); else U.show('list');
    }
  });

  // visibility: a real clock keeps running while the screen is off. performance.now() can stall while the device sleeps, so the
  // wall-clock time missed while hidden is added back when the page returns; the wake lock is taken again (browsers drop it).
  let hidAt = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hidAt = { p: now(), d: Date.now() }; return; }
    if (hidAt && clk) { const miss = (Date.now() - hidAt.d) - (now() - hidAt.p); if (miss > 250) C.skew(clk, miss); }
    hidAt = null;
    if (view === 'clock') { paint(); kick(); lockWake(); }
  });
  addEventListener('pagehide', unlockWake);

  U.show('list');
  document.documentElement.dataset.ready = 'clock';
})();
