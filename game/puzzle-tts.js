/* PuzzleTTS: read puzzle explanations aloud with the browser's on-device speech engine (works offline).
 *   PuzzleTTS.supported()            -> bool
 *   PuzzleTTS.voices(lang)           -> [{name, lang, local, score, selected}] best first ('en' | 'ur')
 *   PuzzleTTS.setVoice(name|'')      -> persists; '' = automatic
 *   PuzzleTTS.setRate(r)             -> 0.5..2, persisted
 *   PuzzleTTS.speak(text, {lang, onboundary, onend, onsentence, force}) -> Promise<boolean> (true = spoken to the end)
 *        onboundary({type:'sentence'|'word', index, text, charIndex}) ; onsentence(index, text) ; onend(finished)
 *        Resolves immediately (false) when speech is unsupported, disabled (unless force), or no voice for 'ur'.
 *   PuzzleTTS.stop() / pause() / resume() / paused()
 *   PuzzleTTS.enabled() / setEnabled(bool)   persisted in localStorage 'chessPuzzleTtsV1'
 *   PuzzleTTS.sentences(text)        -> [string]  same split the player uses (for caption highlighting)
 *   PuzzleTTS.cheer(kind, {lang})    -> Promise<bool>; kind 'solved' | 'miss'; plays a pre-recorded coach clip
 *        (coach/audio/<coach>/<lang>/<clip>.mp3, coach picked from the 'chessCoach' settings) else speechSynthesis.
 *   PuzzleTTS.ready()                -> Promise (voices loaded or timed out)
 * iOS: call speak() directly from a click/tap handler the first time; speak() issues the first utterance synchronously. */
(function (root) {
  'use strict';
  var KEY = 'chessPuzzleTtsV1', COACH_KEY = 'chessCoach';
  var st = { enabled: true, voice: '', rate: 1 };
  var loaded = false, gen = 0, cur = null, pausedFlag = false, voiceCache = null, readyP = null, cheerAudio = null;

  function synth() { try { return root.speechSynthesis || null; } catch (e) { return null; } }
  function supported() { return !!(synth() && typeof root.SpeechSynthesisUtterance === 'function'); }
  function load() {
    if (loaded) return; loaded = true;
    try { var o = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (o) { if (typeof o.enabled === 'boolean') st.enabled = o.enabled; if (typeof o.voice === 'string') st.voice = o.voice; if (+o.rate >= 0.5 && +o.rate <= 2) st.rate = +o.rate; } } catch (e) {}
  }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  function enabled() { load(); return st.enabled; }
  function setEnabled(v) { load(); st.enabled = !!v; save(); if (!st.enabled) stop(); }
  function setRate(r) { load(); r = +r; if (!(r >= 0.5 && r <= 2)) r = 1; st.rate = r; save(); }
  function getRate() { load(); return st.rate; }
  function setVoice(n) { load(); st.voice = n ? String(n) : ''; save(); }

  // ---- sentences: split on . ! ? and Urdu full stop/question mark, then break very long ones at ; , :
  function sentences(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    var parts = t.match(/[^.!?۔؟]+(?:[.!?۔؟]+|$)/g) || [t];
    var out = [];
    parts.forEach(function (p) {
      p = p.trim(); if (!p) return;
      if (p.length <= 180) { out.push(p); return; }
      var bits = p.match(/[^;:,،؛]+(?:[;:,،؛]+|$)/g) || [p], buf = '';
      bits.forEach(function (b) { if (buf && (buf + b).length > 160) { out.push(buf.trim()); buf = ''; } buf += b; });
      if (buf.trim()) out.push(buf.trim());
    });
    return out;
  }

  // ---- voices
  function allVoices() {
    var s = synth(); if (!s) return [];
    try { var v = s.getVoices ? s.getVoices() : []; if (v && v.length) voiceCache = v; } catch (e) {}
    return voiceCache || [];
  }
  function ready() {
    if (readyP) return readyP;
    readyP = new Promise(function (res) {
      var s = synth(); if (!s) return res([]);
      if (allVoices().length) return res(allVoices());
      var done = false, fin = function () { if (done) return; done = true; res(allVoices()); };
      try { if (s.addEventListener) s.addEventListener('voiceschanged', fin); else s.onvoiceschanged = fin; } catch (e) {}
      setTimeout(fin, 1500);
    });
    return readyP;
  }
  function langOf(v) { return String(v.lang || '').toLowerCase().replace('_', '-'); }
  function score(v, lang) {
    var n = String(v.name || ''), l = langOf(v), sc = 0;
    if (lang === 'en') {
      if (/natural|neural|enhanced|premium/i.test(n)) sc += 50;
      if (/google/i.test(n)) sc += 30;
      if (/samantha|daniel|karen|moira|serena|aaron|alex|ava|allison|susan|tessa|libby|sonia|jenny|aria|ryan|guy|zira|mark/i.test(n)) sc += 20;
      if (l === 'en-us' || l === 'en-gb') sc += 8;
      if (/espeak/i.test(n)) sc -= 40;
    } else {
      if (/natural|neural|enhanced|premium/i.test(n)) sc += 50;
      if (/google/i.test(n)) sc += 30;
    }
    if (v.localService) sc += 10; // on-device = works offline
    return sc;
  }
  function voices(lang) {
    load(); lang = lang === 'ur' ? 'ur' : 'en';
    return allVoices().filter(function (v) { var l = langOf(v); return l === lang || l.indexOf(lang + '-') === 0; })
      .map(function (v) { return { name: v.name, lang: v.lang, local: !!v.localService, score: score(v, lang), selected: v.name === st.voice, _v: v }; })
      .sort(function (a, b) { return b.score - a.score; })
      .map(function (o) { delete o._v; return o; });
  }
  function pickVoice(lang) {
    var list = allVoices().filter(function (v) { var l = langOf(v); return l === lang || l.indexOf(lang + '-') === 0; });
    if (!list.length) return null;
    if (st.voice) { for (var i = 0; i < list.length; i++) if (list[i].name === st.voice) return list[i]; }
    list.sort(function (a, b) { return score(b, lang) - score(a, lang); });
    return list[0];
  }

  // ---- playback
  function finishCur(val) { var c = cur; cur = null; if (c) { try { c.done(val); } catch (e) {} } }
  function stop() {
    gen++; pausedFlag = false;
    var s = synth(); if (s) { try { s.cancel(); } catch (e) {} }
    finishCur(false);
    try { if (cheerAudio) { cheerAudio.pause(); cheerAudio = null; } } catch (e) {}
  }
  function pause() { var s = synth(); if (s && cur) { try { s.pause(); pausedFlag = true; } catch (e) {} } }
  function resume() { var s = synth(); if (s) { try { s.resume(); } catch (e) {} pausedFlag = false; } }
  function paused() { return pausedFlag; }

  function speak(text, opts) {
    opts = opts || {}; load();
    var lang = opts.lang === 'ur' ? 'ur' : 'en';
    var noop = function (v) { if (typeof opts.onend === 'function') { try { opts.onend(v); } catch (e) {} } return Promise.resolve(v); };
    if (!supported() || (!st.enabled && !opts.force)) return noop(false);
    var chunks = sentences(text);
    if (!chunks.length) return noop(false);
    var s = synth(), voice = pickVoice(lang);
    if (lang === 'ur' && !voice) { stop(); return noop(false); } // no Urdu voice: stay silent, UI shows captions
    stop(); // cancel() before speaking; also resolves any previous promise with false
    var my = gen, offsets = [], pos = 0, full = String(text || '');
    chunks.forEach(function (c) { var i = full.indexOf(c.slice(0, 12), pos); if (i < 0) i = pos; offsets.push(i); pos = i + c.length; });
    return new Promise(function (resolve) {
      var finished = false;
      function done(v) { if (finished) return; finished = true; if (cur && cur.id === my) cur = null; if (typeof opts.onend === 'function') { try { opts.onend(v); } catch (e) {} } resolve(v); }
      cur = { id: my, done: done };
      try { if (s.paused) s.resume(); } catch (e) {} // Chrome can be left paused
      var i = 0;
      function next() {
        if (my !== gen) return done(false);
        if (i >= chunks.length) return done(true);
        var idx = i++, u;
        try { u = new root.SpeechSynthesisUtterance(chunks[idx]); } catch (e) { return done(false); }
        if (voice) u.voice = voice;
        u.lang = (voice && voice.lang) || (lang === 'ur' ? 'ur-PK' : 'en-US');
        u.rate = st.rate; u.pitch = 1; u.volume = 1;
        var started = false;
        var fire = function () {
          if (started) return; started = true;
          if (typeof opts.onsentence === 'function') { try { opts.onsentence(idx, chunks[idx]); } catch (e) {} }
          if (typeof opts.onboundary === 'function') { try { opts.onboundary({ type: 'sentence', index: idx, text: chunks[idx], charIndex: offsets[idx] }); } catch (e) {} }
        };
        u.onstart = fire;
        u.onboundary = function (ev) {
          if (my !== gen) return;
          fire();
          if (typeof opts.onboundary === 'function') { try { opts.onboundary({ type: 'word', index: idx, text: chunks[idx], charIndex: offsets[idx] + ((ev && ev.charIndex) || 0), native: ev }); } catch (e) {} }
        };
        u.onend = function () { fire(); next(); };
        u.onerror = function (ev) { if (ev && (ev.error === 'canceled' || ev.error === 'interrupted') && my !== gen) return done(false); if (my !== gen) return done(false); next(); };
        try { s.speak(u); } catch (e) { done(false); }
        // watchdog: some engines never fire start/end for a chunk; move on if nothing happened after a generous time
        var ms = Math.max(4000, chunks[idx].length * 130 / st.rate) + 3000;
        setTimeout(function () { if (my === gen && !finished && i === idx + 1 && !started && !(s.speaking || s.pending)) { u.onend = null; next(); } }, ms);
      }
      next();
    });
  }

  // ---- cheer: reuse the coach's pre-recorded clips (coach/audio/<coach>/<lang>/<id with # -> _>.mp3)
  var CLIPS = { solved: { id: 'move.best', n: 5 }, miss: { id: 'encourage.after_mistake', n: 3 } };
  var FALLBACK = { solved: { en: 'Great job!', ur: 'شاباش، بہت خوب!' }, miss: { en: 'Not quite. Keep going, you can do it!', ur: 'کوئی بات نہیں، کوشش جاری رکھیں!' } };
  function coachSettings() { try { return JSON.parse(root.localStorage.getItem(COACH_KEY) || 'null') || {}; } catch (e) { return {}; } }
  function cheer(kind, opts) {
    opts = opts || {}; kind = kind === 'miss' ? 'miss' : 'solved';
    var cs = coachSettings(), lang = opts.lang === 'ur' || opts.lang === 'en' ? opts.lang : (cs.voice === 'ur' ? 'ur' : 'en');
    var fallback = function () { return speak(FALLBACK[kind][lang], { lang: lang }); };
    if (cs.off || cs.muted) return Promise.resolve(false); // the user silenced the coach
    if (!cs.coach || typeof root.Audio !== 'function') return fallback();
    var def = CLIPS[kind], v = Math.floor(Math.random() * def.n);
    var url = 'coach/audio/' + cs.coach + '/' + lang + '/' + def.id + '_' + v + '.mp3';
    stop();
    return new Promise(function (resolve) {
      var a, settled = false, wd = 0;
      var end = function (ok) { if (settled) return; settled = true; clearTimeout(wd); if (cheerAudio === a) cheerAudio = null; if (ok) resolve(true); else fallback().then(resolve); };
      try { a = new root.Audio(url); } catch (e) { return end(false); }
      cheerAudio = a; a.volume = typeof cs.volume === 'number' ? Math.max(0, Math.min(1, cs.volume)) : 0.9;
      a.onended = function () { end(true); }; a.onerror = function () { end(false); };
      wd = setTimeout(function () { end(false); }, 20000);
      try { var p = a.play(); if (p && p.catch) p.catch(function () { end(false); }); } catch (e) { end(false); }
    });
  }

  var api = { supported: supported, voices: voices, setVoice: setVoice, setRate: setRate, getRate: getRate, speak: speak, stop: stop, pause: pause, resume: resume, paused: paused,
    enabled: enabled, setEnabled: setEnabled, sentences: sentences, cheer: cheer, ready: ready };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PuzzleTTS = api;
  // warm the voice list early (voices load async in Chrome)
  try { if (synth() && synth().addEventListener) synth().addEventListener('voiceschanged', function () { allVoices(); }); } catch (e) {}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
