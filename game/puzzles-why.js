// Puzzles: "Why it works" explanation sheet. Steps through the line on the board (arrows + highlights) and can read it aloud
// with PuzzleTTS (optional), sentence by sentence, advancing the board as each step starts. Captions are always shown.
// Depends lazily on window.PuzzleExplain, window.PuzzleTTS, window.PZ (core API from puzzles.js), window.PZUI.
(function () {
  'use strict';
  const PREF = 'chessPuzzlePrefs';
  const $ = (id) => document.getElementById(id);
  const sheet = () => $('pzWhy');
  const ic = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : ''); // Lucide icon (icons.js); never in spoken text
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tts = () => (window.PuzzleTTS && (typeof PuzzleTTS.supported !== 'function' || PuzzleTTS.supported()) ? window.PuzzleTTS : null);

  function prefs() { let p = {}; try { p = JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch (e) { p = {}; } return p; }
  function setPref(k, v) { const p = prefs(); p[k] = v; try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { /* ignore */ } }
  const lang = () => (prefs().lang === 'ur' ? 'ur' : 'en');
  const rate = () => { const r = +prefs().rate; return r === 0.8 || r === 1.2 ? r : 1; };
  const voiceOn = () => prefs().voice !== false;

  const T = {
    en: { why: 'Why it works', listen: 'Listen', pause: 'Pause', start: 'Starting position', next: 'Next puzzle', result: 'Result', close: 'Close', noVoice: 'Voice is not available on this device. Captions only.', patterns: 'Patterns', fallbackHead: 'The winning line', speed: 'Speed', mute: 'Voice', step: 'Step' },
    ur: { why: 'یہ کیوں کام کرتا ہے', listen: 'سنیں', pause: 'رکیں', start: 'ابتدائی پوزیشن', next: 'اگلا پزل', result: 'نتیجہ', close: 'بند', noVoice: 'اس ڈیوائس پر آواز دستیاب نہیں۔ صرف کیپشن۔', patterns: 'پیٹرن', fallbackHead: 'جیتنے والی چال', speed: 'رفتار', mute: 'آواز', step: 'قدم' }
  };
  const t = (k) => T[lang()][k] || T.en[k];

  let P = null, ex = null, pos = [], cur = -2, token = 0, playing = false, ptr = 0, items = [], timer = 0, uiOpener = null;

  // ---- build the positions after each move of the line ----
  function build(p) {
    pos = []; let s = Chess.fromFEN(p.fen); pos.push({ S: s, last: p.lastMove ? uciToMove(p.lastMove) : null });
    for (let i = 0; i < p.moves.length; i++) {
      const m = Chess.legal(s).find((x) => PZ.uci(x) === p.moves[i]); if (!m) break;
      s = Chess.apply(s, m); pos.push({ S: s, last: m, move: m });
    }
  }
  function uciToMove(u) { return { from: PZ.sqIdx(u.slice(0, 2)), to: PZ.sqIdx(u.slice(2, 4)) }; }
  function fallback(p) {
    const steps = p.moves.map((u, i) => ({ moveIdx: i, san: u.slice(0, 2) + '-' + u.slice(2, 4), text: (i % 2 === 0 ? (lang() === 'ur' ? 'آپ کی چال: ' : 'Your move: ') : (lang() === 'ur' ? 'مخالف کا جواب: ' : 'Reply: ')) + u.slice(0, 2) + ' → ' + u.slice(2, 4) + '.', arrows: [[PZ.sqIdx(u.slice(0, 2)), PZ.sqIdx(u.slice(2, 4))]], highlight: [PZ.sqIdx(u.slice(2, 4))] }));
    return { headline: t('fallbackHead'), steps, summary: '', patterns: [] };
  }
  function getExplain(p) {
    let e = null;
    try { if (window.PuzzleExplain && PuzzleExplain.explain) e = PuzzleExplain.explain(p, { lang: lang() }); } catch (err) { e = null; }
    if (!e || !Array.isArray(e.steps) || !e.steps.length) e = fallback(p);
    e.steps = e.steps.filter((s) => s && typeof s.moveIdx === 'number' && s.moveIdx >= 0 && s.moveIdx < pos.length - 1);
    if (!e.steps.length) e = fallback(p);
    return e;
  }

  // ---- render ----
  function render() {
    const el = sheet(); if (!el) return;
    const rtl = lang() === 'ur', sup = !!tts();
    const steps = ex.steps.map((s, i) => '<li><button type="button" class="pz-step" data-i="' + i + '" aria-label="' + esc(t('step') + ' ' + (i + 1) + ': ' + (s.san || '')) + '"><span class="n">' + (i + 1) + '</span><span class="tx"><b>' + esc(s.san || '') + '</b> ' + esc(s.text) + '</span></button></li>').join('');
    const pats = (ex.patterns && ex.patterns.length) ? '<div class="pz-pats" aria-label="' + t('patterns') + '">' + ex.patterns.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '';
    el.querySelector('.pz-sbody').innerHTML =
      '<div class="pz-whyhead"><h2 id="pzWhyT" tabindex="-1">' + esc(ex.headline || t('why')) + '</h2><button type="button" class="pz-x" data-close aria-label="' + t('close') + '">' + ic('x') + '</button></div>' +
      '<div class="pz-ctl">' +
      (sup ? '<button type="button" id="pzWListen" class="pz-pill primary" aria-pressed="false"><span class="ico" aria-hidden="true">' + ic('play') + '</span> <span class="lb">' + t('listen') + '</span></button>' +
        '<button type="button" id="pzWRate" class="pz-pill" aria-label="' + t('speed') + '">' + rate() + 'x</button>' : '<button type="button" id="pzWListen" class="pz-pill primary" aria-pressed="false"><span class="ico" aria-hidden="true">' + ic('play') + '</span> <span class="lb">' + (rtl ? 'پلے' : 'Play') + '</span></button>') +
      '<button type="button" id="pzWLang" class="pz-pill" aria-label="Language" title="English / اردو">' + (rtl ? 'اردو' : 'EN') + '</button>' +
      (sup ? '<button type="button" id="pzWMute" class="pz-pill" aria-pressed="' + (voiceOn() ? 'false' : 'true') + '" aria-label="' + t('mute') + '">' + ic(voiceOn() ? 'volume-2' : 'volume-x') + '</button>' : '') +
      '</div>' +
      '<p id="pzCap" class="pz-cap" aria-live="polite" lang="' + lang() + '" dir="' + (rtl ? 'rtl' : 'ltr') + '"></p>' +
      (sup ? '' : '<p class="pz-note">' + t('noVoice') + '</p>') +
      '<ol class="pz-steps" lang="' + lang() + '" dir="' + (rtl ? 'rtl' : 'ltr') + '"><li><button type="button" class="pz-step" data-i="-1"><span class="n">•</span><span class="tx">' + t('start') + '</span></button></li>' + steps + '</ol>' +
      (ex.summary ? '<p class="pz-summary" lang="' + lang() + '" dir="' + (rtl ? 'rtl' : 'ltr') + '">' + esc(ex.summary) + '</p>' : '') + pats +
      '<div class="pz-wfoot"><button type="button" id="pzWResult" class="pz-pill">' + t('result') + '</button><button type="button" id="pzWNext" class="pz-pill primary">' + t('next') + '</button></div>';
    markListen();
  }
  function markListen() {
    const b = $('pzWListen'); if (!b) return;
    b.setAttribute('aria-pressed', playing ? 'true' : 'false');
    b.querySelector('.ico').innerHTML = ic(playing ? 'pause' : 'play');
    b.querySelector('.lb').textContent = playing ? t('pause') : (tts() ? t('listen') : (lang() === 'ur' ? 'پلے' : 'Play'));
  }
  const caption = (txt) => { const c = $('pzCap'); if (c) c.textContent = txt || ''; };

  // ---- board sync ----
  function showStep(i, animate) {
    cur = i;
    const sh = sheet(); if (!sh) return;
    sh.querySelectorAll('.pz-step').forEach((b) => { const on = +b.dataset.i === i; b.classList.toggle('cur', on); if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    const cb = sh.querySelector('.pz-step.cur'); if (cb && cb.scrollIntoView) { try { cb.scrollIntoView({ block: 'nearest', behavior: PZProg.reduced() ? 'auto' : 'smooth' }); } catch (e) { /* ignore */ } }
    if (i < 0) { PZ.preview({ S: pos[0].S, last: pos[0].last, arrows: [], hl: [] }); return; }
    const s = ex.steps[i], p = pos[s.moveIdx + 1];
    PZ.preview({ S: p.S, last: p.last, arrows: s.arrows || [], hl: s.highlight || [], anim: animate ? p.move : null });
    if (animate && window.PZProg) PZProg.sound(p.move && p.S && Chess.inCheck(p.S) ? 'check' : 'move');
  }

  // ---- narration queue ----
  function queueItems() {
    const q = [];
    if (ex.headline) q.push({ step: -1, text: ex.headline });
    ex.steps.forEach((s, i) => q.push({ step: i, text: ((s.san ? s.san + '. ' : '') + s.text), cap: s.text }));
    if (ex.summary) q.push({ step: ex.steps.length - 1, text: ex.summary, keep: true });
    return q;
  }
  function speakOne(txt, tok) {
    const T2 = tts();
    if (!T2 || !voiceOn()) return new Promise((res) => { timer = setTimeout(res, Math.min(9000, Math.max(1800, txt.length * 65)) / rate()); });
    let parts = [txt];
    try { if (T2.sentences) parts = T2.sentences(txt); } catch (e) { parts = [txt]; }
    if (!parts || !parts.length) parts = [txt];
    return parts.reduce((pr, part) => pr.then(() => {
      if (tok !== token) return;
      caption(part);
      let r; try { r = T2.speak(part, { lang: lang() }); } catch (e) { r = null; }
      return Promise.resolve(r).catch(() => {});
    }), Promise.resolve());
  }
  function run() {
    const tok = ++token; playing = true; markListen();
    clearTimeout(timer);
    if (ptr >= items.length) ptr = 0;
    const go = () => {
      if (tok !== token) return;
      if (ptr >= items.length) { playing = false; markListen(); caption(''); return; }
      const it = items[ptr];
      if (it.keep) { /* summary: keep final position */ } else if (it.step === -1) showStep(-1, false); else showStep(it.step, true);
      caption(it.cap || it.text);
      speakOne(it.text, tok).then(() => { if (tok !== token) return; ptr++; timer = setTimeout(go, 350 / rate()); });
    };
    go();
  }
  function pause() { token++; playing = false; clearTimeout(timer); try { if (tts()) PuzzleTTS.stop(); } catch (e) { /* ignore */ } markListen(); }
  function toggle() { if (playing) pause(); else { if (!items.length) items = queueItems(); run(); } }
  // step tap: stop narration, jump board and show that step's caption
  function jump(i) {
    pause(); items = queueItems();
    const k = items.findIndex((it) => it.step === i && !it.keep); ptr = k < 0 ? 0 : k;
    showStep(i, true);
    caption(i < 0 ? t('start') : ex.steps[i].text);
  }

  // ---- open / close ----
  function layout() {
    const sh = sheet(), bw = $('pzBoard'); if (!sh || !bw || sh.hidden) return;
    const r = bw.getBoundingClientRect();
    sh.style.top = Math.max(0, Math.round(r.bottom + 8)) + 'px';
  }
  function open(p, o) {
    o = o || {}; P = p; if (!sheet()) return;
    try { build(p); } catch (e) { return; }
    ex = getExplain(p); items = queueItems(); ptr = 0; cur = -2;
    document.body.classList.add('why-open');
    render();
    sheet().hidden = false; window.scrollTo(0, 0); layout();
    PZUI.open(sheet(), o.opener, false);
    const first = $('pzWhyT'); if (first && !o.auto) first.focus({ preventScroll: true });
    showStep(-1, false);
    if (o.auto) setTimeout(() => { if (!sheet().hidden && !playing) run(); }, 350);
  }
  function close(restoreResult) {
    pause(); const sh = sheet(); if (!sh || sh.hidden) return;
    document.body.classList.remove('why-open');
    PZUI.close(sh); PZ.endPreview();
    if (restoreResult) PZ.showResult();
  }
  const isOpen = () => { const s = sheet(); return !!(s && !s.hidden); };

  // iOS needs speech to start inside a user gesture: unlock it silently on the final tap of a puzzle
  function prime() {
    try { if (!prefs().auto && prefs().auto !== undefined) return; if (!window.speechSynthesis || !voiceOn() || !tts()) return;
      const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const sh = sheet(); if (!sh) return;
    sh.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('pz-step')) { jump(+b.dataset.i); return; }
      if (b.hasAttribute('data-close')) { close(true); return; }
      switch (b.id) {
        case 'pzWListen': toggle(); break;
        case 'pzWRate': { const r = rate() === 1 ? 1.2 : rate() === 1.2 ? 0.8 : 1; setPref('rate', r); b.textContent = r + 'x'; try { if (tts() && PuzzleTTS.setRate) PuzzleTTS.setRate(r); } catch (er) { /* ignore */ } break; }
        case 'pzWLang': { const was = playing, at = cur; pause(); setPref('lang', lang() === 'ur' ? 'en' : 'ur'); ex = getExplain(P); items = queueItems(); render(); showStep(at, false); if (was) { const k = items.findIndex((it) => it.step === at); ptr = k < 0 ? 0 : k; run(); } $('pzWLang').focus(); break; }
        case 'pzWMute': { const on = !voiceOn(); setPref('voice', on); try { if (PuzzleTTS.setEnabled) PuzzleTTS.setEnabled(on); } catch (er) { /* ignore */ } if (!on) { const w = playing; pause(); if (w) run(); } b.innerHTML = ic(on ? 'volume-2' : 'volume-x'); b.setAttribute('aria-pressed', on ? 'false' : 'true'); break; }
        case 'pzWResult': close(true); break;
        case 'pzWNext': pause(); close(false); PZ.next(); break;
      }
    });
    sh.addEventListener('pz-dismiss', () => close(true));
    window.addEventListener('resize', layout);
    try { if (tts()) { if (PuzzleTTS.setRate) PuzzleTTS.setRate(rate()); if (PuzzleTTS.setEnabled) PuzzleTTS.setEnabled(voiceOn()); } } catch (e) { /* ignore */ }
  });

  // one short explanation for the result sheet (the explainer's summary, else its headline); null when unavailable
  function summary(p) {
    try { if (!window.PuzzleExplain || !PuzzleExplain.explain) return null; const e = PuzzleExplain.explain(p, { lang: lang() }); const t = e && (e.summary || e.headline); return t ? { text: String(t), lang: lang() } : null; } catch (e) { return null; }
  }
  window.PZWhy = { summary, open, close, isOpen, toggle, prime, prefs, setPref, lang: lang, hasTTS: () => !!tts() };
})();
