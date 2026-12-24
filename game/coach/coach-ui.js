/* Chess coach UI: setup modal, coach bubble, audio queue, board overlay, lesson runner.
   Loaded before the game script; the game calls CoachUI.* hooks (all guarded by `window.CoachUI`).
   Game globals used (declared by the game script): positions moves sans evals view selected legalNow flipped over thinking,
   and functions render play takeback maybeBot sfx san sqName mode humanColor atLatest cur askPromo cancelBot. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const LS = 'chessCoach', LSP = 'chessCoachProgress';
  const PG = document.body.dataset.page || '', LEARN_PAGE = PG === 'learn', COACH_PAGE = PG === 'settings'; // COACH_PAGE: the coach picker is part of the Settings page
  const SG = window.Store || { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) }; // throws on blocked storage on purpose: loadProg/saveProg fall back to memory
  const FILES = 'abcdefgh';
  const sqIdx = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  const toIdx = (x) => (typeof x === 'string' ? sqIdx(x) : x);
  const safe = (fn) => { try { return fn(); } catch (e) { try { console.warn('[coach]', e); } catch (_) {} return null; } };

  // ---------- bilingual UI strings (coach panel only; the app chrome stays English) ----------
  const UI = {
    title: { en: 'Choose your coach', ur: 'اپنا کوچ چنیں' },
    hear: { en: 'Hear voice', ur: 'آواز سنیں' },
    noVoice: { en: 'Voice not generated yet', ur: 'آواز ابھی تیار نہیں' },
    secLevel: { en: 'Level', ur: 'لیول' }, secAudio: { en: 'Voice & captions', ur: 'آواز اور Captions' },
    volume: { en: 'Coach volume', ur: 'کوچ کی آواز' }, mute: { en: 'Mute coach voice', ur: 'کوچ کی آواز بند' },
    captions: { en: 'Show captions', ur: 'Captions دکھائیں' }, off: { en: 'Coach off', ur: 'کوچ بند' },
    done: { en: 'Done', ur: 'ٹھیک ہے' },
    learnT: { en: 'Learn', ur: 'سیکھیں' }, course: { en: 'Learn To Play', ur: 'کھیلنا سیکھیں' }, nextLessonBtn: { en: 'Next Lesson', ur: 'اگلا سبق' },
    skipLesson: { en: 'Skip to next lesson', ur: 'اگلے سبق پر جائیں' }, replayAll: { en: 'Replay', ur: 'دوبارہ' }, tipNext: { en: 'Next', ur: 'اگلا' },
    listT: { en: 'Lessons', ur: 'اسباق' },
    secLang: { en: 'Languages', ur: 'زبانیں' }, voiceLang: { en: 'Voice language', ur: 'آواز کی زبان' }, capLang: { en: 'Captions', ur: 'Captions کی زبان' },
    sameVoice: { en: 'Same as voice', ur: 'آواز جیسی' }, autoPause: { en: 'Pause auto', ur: 'Auto روکیں' }, autoResume: { en: 'Resume auto', ur: 'Auto جاری' },
    lessonCompleteT: { en: 'Lesson complete', ur: 'سبق مکمل' }, nextLesson: { en: 'Next lesson', ur: 'اگلا سبق' }, startingIn: { en: 'starting in', ur: 'شروع ہوگا' },
    stay: { en: 'Stay here', ur: 'یہیں رکھیں' }, startNow: { en: 'Start next lesson', ur: 'اگلا سبق شروع' }, allDone: { en: 'You finished all lessons!', ur: 'آپ نے تمام اسباق مکمل کر لیے!' },
    friendlyGo: { en: 'Play a Friendly Match', ur: 'دوستانہ میچ کھیلیں' }, toMenu: { en: 'Lessons list', ur: 'اسباق کی فہرست' },
    hint: { en: 'Hint', ur: 'Hint' }, replay: { en: 'Replay', ur: 'دوبارہ سنیں' },
    mute_b: { en: 'Mute', ur: 'خاموش' }, unmute_b: { en: 'Unmute', ur: 'آواز' },
    hist: { en: 'History', ur: 'پچھلی باتیں' }, lessons: { en: 'Lessons', ur: 'اسباق' },
    placeholder: { en: 'Ready when you are. Make a move!', ur: 'تیار ہیں؟ اپنی Move کریں!' },
    noCoach: { en: 'Coach is not available right now.', ur: 'کوچ ابھی دستیاب نہیں۔' },
    o_takeback: { en: 'Take back', ur: 'Take back کریں' },
    o_better_move: { en: 'Show better move', ur: 'بہتر Move دکھائیں' },
    o_hint: { en: 'Hint', ur: 'Hint' }, o_lower_bot: { en: 'Lower bot level', ur: 'Bot لیول کم کریں' }, o_show_move: { en: 'Show move', ur: 'Move دکھائیں' },
    suggested: { en: 'Suggested move', ur: 'تجویز کردہ Move' }, botSet: { en: 'Bot level is now', ur: 'Bot لیول اب ہے' },
    lessonsT: { en: 'Lessons', ur: 'اسباق' }, free: { en: '♟ Free play', ur: '♟ Free play' }, back: { en: 'Lessons', ur: 'اسباق' },
    step: { en: 'Step', ur: 'Step' }, next: { en: 'Next', ur: 'آگے' }, finish: { en: 'Finish', ur: 'مکمل' },
    skip: { en: 'Skip step', ur: 'Step چھوڑیں' }, reset: { en: 'Reset', ur: 'دوبارہ' },
    start: { en: 'Start', ur: 'شروع' }, resume: { en: 'Continue', ur: 'جاری رکھیں' }, redo: { en: 'Again', ur: 'دوبارہ' },
    doneN: { en: 'done', ur: 'مکمل' },
    t_show: { en: 'Watch & listen', ur: 'دیکھیں اور سنیں' }, t_move: { en: 'Your move', ur: 'آپ کی Move' }, t_tap: { en: 'Tap the squares', ur: 'Squares پر ٹیپ کریں' }, t_mate1: { en: 'Checkmate in one', ur: 'ایک Move میں Checkmate' },
    lessonErr: { en: 'Lessons are not ready yet. You can still play a free game with your coach.', ur: 'اسباق ابھی تیار نہیں۔ آپ کوچ کے ساتھ Free play کھیل سکتے ہیں۔' },
    wellDone: { en: 'Well done!', ur: 'شاباش!' }, tryAgain: { en: 'Not quite. Try again.', ur: 'بالکل نہیں۔ دوبارہ کوشش کریں۔' },
    lessonDone: { en: 'Lesson complete! Great work.', ur: 'سبق مکمل! بہت خوب۔' },
    unitN: { en: 'Unit', ur: 'یونٹ' }, xpT: { en: 'XP', ur: 'XP' }, streakT: { en: 'day streak', ur: 'دن کی لگاتار مشق' }, starsT: { en: 'stars', ur: 'ستارے' },
    placeBtn: { en: 'Find your level', ur: 'اپنا Level معلوم کریں' }, placeTip: { en: 'Not a beginner? Six quick puzzles let you skip ahead.', ur: 'نئے کھلاڑی نہیں؟ چھ مختصر سوالوں سے آگے بڑھیں۔' },
    placeDone: { en: 'You will start at', ur: 'آپ یہاں سے شروع کریں گے' }, placeFresh: { en: 'Start from the very beginning', ur: 'بالکل شروع سے آغاز کریں' },
    practiceBtn: { en: 'Practice', ur: 'مشق' }, dueT: { en: 'due', ur: 'باقی' }, practiceT: { en: 'Practice', ur: 'مشق' },
    practiceDone: { en: 'Practice complete', ur: 'مشق مکمل' }, practiceAgain: { en: 'Practice again', ur: 'دوبارہ مشق' },
    puzzlesGo: { en: 'Practice with puzzles', ur: 'Puzzles کے ساتھ مشق' }, gameGo: { en: '♟ Try it in a game', ur: '♟ Game میں آزمائیں' },
    newBest: { en: 'New best!', ur: 'نیا بہترین!' }, correctOf: { en: 'correct first time', ur: 'پہلی بار درست' }, nothingYet: { en: 'Finish a lesson first, then practice it here.', ur: 'پہلے کوئی سبق مکمل کریں، پھر یہاں مشق کریں۔' },
    emptyLesson: { en: 'This lesson has no steps yet.', ur: 'اس سبق میں ابھی کوئی Step نہیں۔' },
    // shared trainer bar / banner / Options sheet (trainer-ui.js)
    optT: { en: 'Options', ur: 'آپشنز' }, yourTurn: { en: 'Your turn', ur: 'آپ کی باری' }, correct: { en: 'Correct!', ur: 'درست!' },
    notQuite: { en: 'Not quite, try again', ur: 'بالکل نہیں، دوبارہ کوشش کریں' }, retryB: { en: 'Retry', ur: 'دوبارہ' }, skipB: { en: 'Skip', ur: 'چھوڑیں' },
    autoT: { en: 'Auto-advance to the next step', ur: 'اگلے Step پر خود جائیں' }, coachSet: { en: 'Coach settings', ur: 'کوچ کی ترتیبات' }, pathT: { en: 'Back to the lessons path', ur: 'اسباق کے راستے پر واپس' },
    voiceT: { en: 'Coach voice', ur: 'کوچ کی آواز' }, histT: { en: 'Show what the coach said', ur: 'کوچ کی پچھلی باتیں' }, replayT: { en: 'Hear it again', ur: 'دوبارہ سنیں' },
  };
  let S = { coach: 'ayesha', voice: 'en', cap: 'en', auto: true, level: 'friendly', volume: 0.9, muted: false, captions: true, off: false, setup: false };
  const CL = () => 'en'; // caption/UI-text language (the app is English-only; Urdu strings below are kept but unused)
  const t = (k) => (UI[k] ? UI[k][CL()] || UI[k].en : k);
  const lc = () => (CL() === 'ur' ? ' ur' : '');
  // Lucide icons (icons.js); empty where it is not loaded. Icons never go into spoken text, titles or aria-labels.
  const LI = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : '');
  const UI_IC = { hear: 'play', autoPause: 'pause', autoResume: 'play', hint: 'lightbulb', replay: 'repeat', mute_b: 'volume-x', unmute_b: 'volume-2', hist: 'history', lessons: 'book-open', back: 'arrow-left', reset: 'rotate-ccw', placeBtn: 'target', practiceBtn: 'repeat', puzzlesGo: 'puzzle' };
  const UI_ICR = { next: 'chevron-right', finish: 'check' }; // icon after the label
  const HI = (k) => { const a = UI_IC[k] && LI(UI_IC[k]), b = UI_ICR[k] && LI(UI_ICR[k]); return (a ? a + ' ' : '') + H(t(k)) + (b ? ' ' + b : ''); }; // label HTML with its icon

  // ---------- helpers ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // coach portrait (icons/av/coach-<id>.webp, AI-drawn); falls back to the emoji if the image is missing
  const coachAv = (c) => /^[a-z]+$/.test(c.id) ? `<img class="avimg" src="icons/av/coach-${c.id}.webp" alt="" draggable="false" decoding="async" data-e="${esc(c.emoji)}" onerror="this.outerHTML=this.dataset.e">` : c.emoji;
  // wrap Latin runs inside Urdu text in <bdi dir="ltr"> so chess terms keep their order inside RTL text
  function bidi(text, lang) {
    text = text == null ? '' : String(text);
    if (lang !== 'ur') return esc(text);
    const re = /[A-Za-z][A-Za-z0-9' .\-+#=]*/g; let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      const tail = (m[0].match(/[ .\-']+$/) || [''])[0], core = tail ? m[0].slice(0, -tail.length) : m[0];
      out += esc(text.slice(last, m.index)) + '<bdi dir="ltr">' + esc(core) + '</bdi>' + esc(tail); last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  const H = (txt) => bidi(txt, CL());
  const pick = (o) => (o == null ? '' : typeof o === 'string' ? o : (CL() === 'ur' && o.ur ? o.ur : o.en || ''));
  const hasUr = (o) => CL() === 'ur' && o && typeof o === 'object' && !!o.ur;

  // JSON loader with embedded fallback (coach/data-embed.js): fetch is blocked on file://, so skip it there when embedded data exists
  function loadJSON(url, embedded) {
    const emb = typeof embedded === 'function' ? embedded() : embedded;
    if (typeof location !== 'undefined' && location.protocol === 'file:' && emb) return Promise.resolve(emb);
    return fetch(url).then((r) => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }).catch((e) => { if (emb) return emb; throw e; });
  }
  const EMB = (k) => () => (window.COACH_DATA && window.COACH_DATA[k]) || null;

  // ---------- audio queue ----------
  class CoachAudio {
    constructor() { this.manifest = null; this.sets = {}; this.gen = 0; this.vol = 0.9; this.muted = false; this.cur = null; this.cancel = null; this.pre = {}; this.onState = () => {}; this.blocked = null; this.last = null; this.speaking = false; }
    async loadManifest() { try { this.manifest = await loadJSON('coach/audio/manifest.json', () => window.COACH_AUDIO_MANIFEST || null); } catch (e) {} }
    has(coach, lang, clip) {
      if (!this.manifest) return true;
      const k = coach + '/' + lang; let s = this.sets[k];
      if (!s) { const l = this.manifest[coach] && this.manifest[coach][lang]; s = this.sets[k] = new Set(l || []); }
      return s.has(clip);
    }
    url(coach, lang, clip) { return 'coach/audio/' + coach + '/' + lang + '/' + clip.replace(/#/g, '_') + '.mp3'; }
    _state(v) { if (this.speaking !== v) { this.speaking = v; try { this.onState(v); } catch (e) {} } }
    stop() {
      this.gen++;
      if (this.cancel) { const c = this.cancel; this.cancel = null; try { c(); } catch (e) {} }
      if (this.cur) { try { this.cur.pause(); } catch (e) {} this.cur = null; }
      this._state(false);
    }
    setVolume(v, m) { this.vol = v; this.muted = m; if (this.cur) this.cur.volume = m ? 0 : v; }
    // resolves: number of clips played; -1 if interrupted by a newer speak/stop
    speak(clips, coach, lang) {
      this.stop(); this.blocked = null; const g = this.gen;
      this.last = { clips: clips || [], coach, lang }; this.lastCount = -1;
      const list = (clips || []).filter((c) => this.has(coach, lang, c)).map((c) => this.url(coach, lang, c));
      if (!list.length) { this.lastCount = 0; return Promise.resolve(0); }
      this._state(true);
      return this._run(g, list);
    }
    async _run(g, list) {
      let played = 0;
      try {
        for (let i = 0; i < list.length; i++) {
          if (g !== this.gen) return -1;
          this._preload(list[i + 1]);
          if (await this._one(list[i], g)) played++;
          if (g !== this.gen) return -1;
          await new Promise((r) => setTimeout(r, 40));
        }
      } catch (e) {}
      if (g === this.gen) { this.lastCount = played; this._state(false); }
      return played;
    }
    _preload(u) { if (!u || this.pre[u]) return; try { const a = new Audio(); a.preload = 'auto'; a.src = u; this.pre[u] = a; } catch (e) {} }
    _one(u, g) {
      return new Promise((res) => {
        let done = false, wd = 0;
        let a; try { a = this.pre[u] || new Audio(u); } catch (e) { return res(false); }
        delete this.pre[u]; a.volume = this.muted ? 0 : this.vol; this.cur = a;
        const fin = (ok) => { if (done) return; done = true; clearTimeout(wd); a.onended = a.onerror = null; if (this.cancel === cancel) this.cancel = null; res(ok); };
        const cancel = () => fin(false); this.cancel = cancel;
        wd = setTimeout(() => fin(false), 30000);
        a.onended = () => fin(true); a.onerror = () => fin(false);
        if (a.error) return fin(false);
        try {
          const p = a.play();
          if (p && p.catch) p.catch((err) => { if (err && err.name === 'NotAllowedError' && g === this.gen) this.blocked = this.last; fin(false); });
        } catch (e) { fin(false); }
      });
    }
    hush() { this.stop(); this.blocked = null; this.lastCount = 0; } // a text-only line replaces the one being spoken
    resumeBlocked() { const b = this.blocked; if (b) { this.blocked = null; this.speak(b.clips, b.coach, b.lang); } }
  }
  const audio = new CoachAudio();

  // ---------- state ----------
  let cfg = null, coachLoaded = false, ready = false, inited = false;
  const G = { takebacks: 0, illegalStreak: 0, hintTier: 0, lastAct: Date.now(), idleN: 0, welcomed: false, blockedAt: 0, firstGame: true, epoch: 0, humanP: null, bad: null }; // bad: {ev, voice} the message about the player's last bad move, kept on screen through the bot's reply
  const ST = { ev: null, at: 0, offersUsed: false, note: '', hist: [], histOpen: false };
  const T = { squares: [], arrows: [], flash: [] };   // transient highlights (events/hints)
  const P = { squares: [], tapped: [] };               // persistent highlights (lesson step)
  const L = { active: false, saved: null, data: null, loading: null, lesson: null, idx: 0, step: null, done: false, tapped: new Set(), wrong: 0, hints: 0, tok: 0, carry: 0, skipped: false, err: false, autoId: 0, autoT: 0, replyPending: false, nextT: 0, tick: 0, run: null, res: {} };

  function loadSettings() { try { const o = JSON.parse(SG.get(LS) || 'null'); if (o) { if (o.lang && !o.voice) { o.voice = o.lang; o.cap = 'en'; } delete o.lang; S = Object.assign(S, o); } } catch (e) {} S.voice = 'en'; S.cap = 'en'; } // English-only: a saved Urdu voice/caption choice falls back to English
  function saveSettings() { if (COACH_PAGE) S.setup = true; try { SG.set(LS, JSON.stringify(S)); } catch (e) {} }
  let memProg = null, lsBroken = false; // in-memory fallback when localStorage throws (private mode)
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  function prog() {
    let o = memProg;
    if (!lsBroken) { // storage is the source of truth (other tabs may have written it); memory only when storage throws
      let raw = null; try { raw = SG.get(LSP); } catch (e) { lsBroken = true; }
      if (!lsBroken) { try { o = JSON.parse(raw || 'null'); } catch (e) { o = null; } }
    }
    if (!isObj(o)) o = {};
    const m = (k) => (isObj(o[k]) ? Object.assign({}, o[k]) : {});
    const sk = isObj(o.streak) ? { n: Math.max(0, +o.streak.n || 0), day: String(o.streak.day || '') } : { n: 0, day: '' };
    // done/step: original fields. stars/at/rev/miss: per lesson (best stars, last practiced ms, spaced-repetition level, mistakes). xp/streak/placed: course totals.
    return { done: m('done'), step: m('step'), stars: m('stars'), at: m('at'), rev: m('rev'), miss: m('miss'), xp: Math.max(0, +o.xp || 0), streak: sk, placed: Math.max(0, +o.placed || 0), v: PROG_V };
  }
  function saveProg(p) {
    memProg = { done: Object.assign({}, p.done), step: Object.assign({}, p.step), stars: Object.assign({}, p.stars), at: Object.assign({}, p.at), rev: Object.assign({}, p.rev), miss: Object.assign({}, p.miss), xp: p.xp || 0, streak: Object.assign({ n: 0, day: '' }, p.streak), placed: p.placed || 0, v: PROG_V };
    try { SG.set(LSP, JSON.stringify(memProg)); } catch (e) { lsBroken = true; }
    askPersist();
  }
  // schema: v1 = {done, step} (original), v2 adds stars/at/rev/miss/xp/streak/placed. Old saves load as-is (missing fields default), so nothing is lost.
  const PROG_V = 2;
  let persistAsked = false;   // ask the browser once not to evict this data under storage pressure (it also shows in Settings > Keep my data)
  function askPersist() {
    if (persistAsked) return; persistAsked = true;
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
  }
  // ---- course progress helpers: streak, stars, spaced repetition ----
  const DAY = 864e5, REVIEW_DAYS = [1, 3, 7, 14, 30];
  const dayKey = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  function bumpStreak(p) {
    const now = new Date(), today = dayKey(now); if (p.streak.day === today) return;
    p.streak.n = p.streak.day === dayKey(new Date(now.getTime() - DAY)) ? p.streak.n + 1 : 1; p.streak.day = today;
  }
  const streakNow = (p) => { const now = new Date(); return p.streak.day === dayKey(now) || p.streak.day === dayKey(new Date(now.getTime() - DAY)) ? p.streak.n : 0; };
  const starStr = (n) => (typeof Icon === 'function' ? [0, 1, 2].map((i) => Icon('star', i < n ? 'on' : 'off')).join('') : '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n)));
  const isDue = (p, id) => !!p.done[id] && Date.now() - (p.at[id] || 0) >= REVIEW_DAYS[Math.min(p.rev[id] || 0, REVIEW_DAYS.length - 1)] * DAY;

  const coachInfo = () => (cfg && (cfg.coaches.find((c) => c.id === S.coach) || cfg.coaches[0])) || null;
  // coach face: flat SVG portrait in icons/coaches/<id>.svg (decorative; the coach name is shown as text or aria-label)
  const silent = () => !!(window.GameModes && GameModes.silent()); // another game mode is on: the coach only knows standard chess
  const hasCoach = () => !S.off && !silent() && !!cfg && !!window.Coach && coachLoaded;
  const lessonActive = () => L.active;
  const humanC = () => (mode() === 'two' ? null : humanColor());
  function sync() { if (hasCoach()) safe(() => Coach.configure({ level: S.level, lang: S.voice, humanColor: humanC() })); }
  function stKey(s) { return s.board.map((p) => p || '-').join('') + s.turn + JSON.stringify(s.castle) + s.ep; }
  function repCount() { const k = stKey(positions[positions.length - 1]); return positions.filter((p) => stKey(p) === k).length; }
  function ctx(x) {
    return Object.assign({ level: S.level, lang: S.voice, humanColor: humanC(), takebacks: G.takebacks, moveNumber: Math.floor(moves.length / 2) + 1,
      illegalStreak: G.illegalStreak, history: moves.map((m, i) => ({ move: m, san: sans[i] })), repetitionCount: repCount() }, x || {});
  }
  const say = (id, params) => (hasCoach() ? (sync(), safe(() => Coach.say(id, params || {}))) : null);
  const touch = () => { G.lastAct = Date.now(); G.idleN = 0; };

  // ---------- board overlay ----------
  function bpos(i) { let r = i >> 3, c = i & 7; if (flipped) { r = 7 - r; c = 7 - c; } return { r, c }; }
  function drawOverlay() {
    const o = $('overlay'); if (!o) return;
    if (!L.active && (!atLatest() || silent())) { o.innerHTML = ''; return; }
    let h = ''; const sq = (i, cls) => { if (i == null || i < 0 || i > 63) return; const p = bpos(i); h += `<div class="hlsq ${cls}" style="left:${p.c * 12.5}%;top:${p.r * 12.5}%"></div>`; };
    P.squares.forEach((i) => sq(i, 'lesson')); P.tapped.forEach((i) => sq(i, 'ok'));
    T.squares.forEach((i) => sq(toIdx(i), 'info')); T.flash.forEach((i) => sq(i, 'bad'));
    const col = { best: '#7fc24b', threat: '#e0443e' };
    let svg = '';
    T.arrows.forEach((a) => {
      const f = bpos(toIdx(a.from)), to = bpos(toIdx(a.to)), c = col[a.kind] || col.best;
      const x1 = f.c * 100 + 50, y1 = f.r * 100 + 50, x2 = to.c * 100 + 50, y2 = to.r * 100 + 50;
      const kn = Math.abs(Math.round((x2 - x1) * (y2 - y1) / 10000)) === 2;   // knight jump: draw an L so the shape is obvious
      const horiz = Math.abs(x2 - x1) > Math.abs(y2 - y1), cx = kn ? (horiz ? x2 : x1) : x1, cy = kn ? (horiz ? y1 : y2) : y1;
      const sx = kn ? cx : x1, sy = kn ? cy : y1, dx = x2 - sx, dy = y2 - sy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hl = 38, hw = 30;
      const f0x = kn ? Math.sign(cx - x1) : ux, f0y = kn ? Math.sign(cy - y1) : uy;
      const bx = x2 - ux * hl, by = y2 - uy * hl;
      const path = kn ? `M${x1 + f0x * 12} ${y1 + f0y * 12} L${cx} ${cy} L${bx} ${by}` : `M${x1 + ux * 12} ${y1 + uy * 12} L${bx} ${by}`;
      svg += `<path d="${path}" fill="none" stroke="${c}" stroke-width="17" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>` +
        `<polygon points="${x2 - ux * 6},${y2 - uy * 6} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}" fill="${c}" opacity=".9"/>`;
    });
    o.innerHTML = h + (svg ? `<svg viewBox="0 0 800 800">${svg}</svg>` : '');
  }
  function setT(h) {
    T.squares = (h && h.squares) || []; T.arrows = (h && h.arrows) || []; T.flash = [];
    drawOverlay();
  }
  const clearT = () => setT(null);
  function flash(i) { T.flash = [i]; drawOverlay(); setTimeout(() => { T.flash = []; drawOverlay(); }, 700); }
  function shake() { const w = $('boardWrap'); if (!w) return; w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); setTimeout(() => w.classList.remove('shake'), 420); }

  // ---------- bubble ----------
  function evCaption(ev) { return ev && ev.caption ? (CL() === 'ur' && ev.caption.ur ? ev.caption.ur : ev.caption.en || '') : ''; }
  const isGreeting = (ev) => !!ev && /^session\./.test(ev.id || ''); // welcome, new game, level, colour, new coach, goodbye
  // Greetings are text only: they are never spoken on their own, only by the replay button (and "Hear voice" in the picker). Resolves like audio.speak.
  function show(ev, o) {
    o = o || {};
    if (!ev) return;
    ST.at = Date.now();
    ST.ev = ev; ST.offersUsed = false; ST.note = o.note || '';
    if (ev.caption) { ST.hist.push({ en: ev.caption.en || '', ur: ev.caption.ur || '' }); if (ST.hist.length > 6) ST.hist.shift(); }
    if (!o.keepHL) setT(ev.highlight);
    renderBubble();
    if (isGreeting(ev)) audio.hush();
    else if (!o.silent && !S.off) return audio.speak(ev.speak || [], S.coach, S.voice);
  }
  // icon button with an accessible name and (English only; Urdu text would break the 12px floor) a visible label
  function tb(id, ic, label) { label = String(label).replace(/^[^\p{L}]+/u, '').trim() || String(label); return `<button class="cbb" id="${id}" type="button" aria-label="${esc(label)}" title="${esc(label)}"><span class="cbi" aria-hidden="true">${ic}</span>${CL() === 'ur' ? '' : `<small>${H(label)}</small>`}</button>`; }
  function renderBubble() {
    const box = $('coachBox'); if (!box) return;
    if (S.off || !cfg || silent()) { box.style.display = 'none'; return; }
    box.style.display = '';
    const c = coachInfo(), ev = ST.ev, lvl = cfg.levels.find((l) => l.id === S.level);
    const hasLessonsBtn = S.level === 'learn';
    const text = ev ? evCaption(ev) : '';
    const showCap = S.captions || (ev && ev.offers && ev.offers.length && !ST.offersUsed) || !ev;
    let capHtml;
    if (!hasCoach() && !L.active) capHtml = `<span class="dim">${H(t('noCoach'))}</span>`;
    else if (!ev) capHtml = `<span>${H(t('placeholder'))}</span>`;
    else if (!showCap) capHtml = '<span>…</span>';
    else capHtml = H(text);
    if (ST.note) capHtml += `<span class="cb-note">${H(ST.note)}</span>`;
    const rtl = CL() === 'ur' && (!ev || hasUr(ev.caption));
    const offers = ev && !ST.offersUsed && ev.offers ? ev.offers : [];
    box.className = audio.speaking ? 'speaking' : '';
    if (document.body.classList.contains('learn-mode')) {
      const sp = audio.speaking ? ' speaking' : '', hist = ST.hist.slice().reverse().map((h) => { const u = CL() === 'ur' && h.ur; return `<div class="${u ? 'ur' : ''}" ${u ? 'dir="rtl" lang="ur"' : ''}>${H(u ? h.ur : h.en)}</div>`; }).join('');
      box.className = 'lm' + (audio.speaking ? ' speaking' : '');
      box.innerHTML =
        `<div class="lm-coach"><div class="cb-av big${sp}" style="background:${c.color}" title="${esc(c.name[CL()] || c.name.en)}" role="img" aria-label="${esc(c.name[CL()] || c.name.en)}">${coachAv(c)}</div>` +
        `<div class="lm-bub"><div class="cb-cap${rtl ? ' ur' : ''}${ev && ev.severity ? ' sev-' + ev.severity : ''}" id="cbCap" aria-live="polite" ${rtl ? 'dir="rtl" lang="ur"' : ''}>${capHtml}</div></div></div>` +
        (offers.length ? `<div class="cb-offers${lc()}">${offers.map((k) => `<button class="cbb off-${k}" data-offer="${k}">${H(t('o_' + k) === 'o_' + k ? k : t('o_' + k))}</button>`).join('')}</div>` : '') +
        `<div class="cb-tools icons">${tb('cbHint', LI('lightbulb'), t('hint'))}${tb('cbReplay', LI('repeat'), t('replay'))}${tb('cbMute', LI(S.muted ? 'volume-x' : 'volume-2'), S.muted ? t('unmute_b') : t('mute_b'))}${tb('cbHist', LI('history'), t('hist'))}` +
        `${tb('cbLessons', LI('map'), t('lessons'))}${tb('cbSet', LI('settings'), 'Settings')}<div class="cb-bars"><i></i><i></i><i></i><i></i></div></div>` +
        `<div class="cb-hist${ST.histOpen ? ' open' : ''}" id="cbHistList">${hist}</div>`;
      bindBubble(box); return;
    }
    box.innerHTML =
      `<div class="cb-head"><div class="cb-av${audio.speaking ? ' speaking' : ''}" style="background:${c.color}">${coachAv(c)}</div>` +
      `<div class="cb-ttl"><span class="cb-name${lc()}">${H(c.name[CL()] || c.name.en)}</span><span class="cb-sub${lc()}">${H(lvl ? lvl.name[CL()] || lvl.name.en : '')}</span></div>` +
      `<div class="cb-bars"><i></i><i></i><i></i><i></i></div>` +
      `<button class="cbb" id="cbSet" type="button" title="Coach settings" aria-label="Coach settings" style="flex:none">${LI('settings')}</button></div><button class="cb-x" type="button" aria-label="Close coach panel">${LI('x')}</button>` +
      `<div class="cb-cap${rtl ? ' ur' : ''}${ev && ev.severity ? ' sev-' + ev.severity : ''}" id="cbCap" aria-live="polite" ${rtl ? 'dir="rtl" lang="ur"' : ''}>${capHtml}</div>` +
      (offers.length ? `<div class="cb-offers${lc()}">${offers.map((k) => `<button class="cbb off-${k}" data-offer="${k}">${H(t('o_' + k) === 'o_' + k ? k : t('o_' + k))}</button>`).join('')}</div>` : '') +
      `<div class="cb-tools${lc()}"><button class="cbb" id="cbHint">${HI('hint')}</button><button class="cbb" id="cbReplay">${HI('replay')}</button>` +
      `<button class="cbb" id="cbMute">${HI(S.muted ? 'unmute_b' : 'mute_b')}</button><button class="cbb" id="cbHist">${HI('hist')}</button>` +
      (hasLessonsBtn ? `<button class="cbb" id="cbLessons">${HI('lessons')}</button>` : '') + '</div>' +
      `<div class="cb-hist${ST.histOpen ? ' open' : ''}" id="cbHistList">${ST.hist.slice().reverse().map((h) => { const u = CL() === 'ur' && h.ur; return `<div class="${u ? 'ur' : ''}" ${u ? 'dir="rtl" lang="ur"' : ''}>${H(u ? h.ur : h.en)}</div>`; }).join('')}</div>`;
    bindBubble(box);
  }
  function bindBubble(box) {
    $('cbSet').onclick = () => openSetup(false);
    $('cbHint').onclick = doHint; $('cbReplay').onclick = replay;
    $('cbMute').onclick = () => { S.muted = !S.muted; audio.setVolume(S.volume, S.muted); saveSettings(); renderBubble(); };
    $('cbHist').onclick = () => { ST.histOpen = !ST.histOpen; renderBubble(); };
    if ($('cbLessons')) $('cbLessons').onclick = () => { if (L.active) showMenu(); else enterLessons(); };
    box.querySelectorAll('[data-offer]').forEach((b) => (b.onclick = () => onOffer(b.dataset.offer)));
  }
  audio.onState = (v) => {
    const box = $('coachBox'); if (box) box.classList.toggle('speaking', v);
    const av = box && box.querySelector('.cb-av'); if (av) av.classList.toggle('speaking', v);
  };
  function replay() { if (ST.ev && ST.ev.speak) audio.speak(ST.ev.speak, S.coach, S.voice); }

  // ---------- offers ----------
  function bestFor(ev) {
    const d = ev && ev.data;
    if (d && d.best && d.best.move) return { move: d.best.move, san: d.best.san };
    const arr = ev && ev.highlight && (ev.highlight.arrows || []).find((a) => a.kind === 'best');
    if (arr) return { move: { from: toIdx(arr.from), to: toIdx(arr.to) } };
    return safe(() => Coach.bestMove(cur()));
  }
  function onOffer(k) {
    const ev = ST.ev;
    if (k === 'takeback') {
      ST.offersUsed = true; renderBubble();
      if (thinking && typeof cancelBot === 'function') cancelBot(); // offered as soon as the move is judged, maybe before the bot has replied
      takeback();
    } else if (k === 'better_move' || k === 'show_move') {
      const b = bestFor(ev); if (!b || !b.move) return;
      if (typeof window.noteAssist === 'function') window.noteAssist('hint'); // asked to see the best move: the bot game is unrated (rating.js)
      const arrows = [{ from: b.move.from, to: b.move.to, kind: 'best' }];
      setT({ squares: [b.move.from], arrows });
      ST.note = t('suggested') + ': ' + (b.san || (safe(() => Coach.san(cur(), b.move)) || '')); renderBubble();
    } else if (k === 'hint') { doHint(); }
    else if (k === 'lower_bot') {
      const sel = $('level'), v = Math.max(1, +sel.value - 1); sel.value = v; ST.offersUsed = true; ST.note = t('botSet') + ' ' + v; renderBubble(); render();
    }
  }

  // ---------- hints ----------
  function doHint() {
    touch();
    if (L.active) return lessonHint();
    if (!hasCoach() || over || thinking || !atLatest() || mode() === 'two') return;
    if (botColor() && cur().turn === botColor()) return;
    sync();
    const tier = Math.min(3, ++G.hintTier);
    const ev = safe(() => Coach.hint(cur(), tier, ctx())); if (!ev) return;
    if (typeof window.noteAssist === 'function') window.noteAssist('hint'); // a hint the player asked for: the bot game is unrated (rating.js)
    if (!ev.highlight && ev.move) {
      ev.highlight = { squares: tier >= 2 ? [ev.move.from] : [], arrows: tier === 3 ? [{ from: ev.move.from, to: ev.move.to, kind: 'best' }] : [] };
    }
    show(ev, { note: tier === 3 && ev.move ? t('suggested') + ': ' + (safe(() => Coach.san(cur(), ev.move)) || '') : '' });
  }

  // ---------- game hooks ----------
  function attempt(m) {
    touch();
    if (L.active) return lessonMove(m);
    // The coach never holds back, delays or judges a legal move here: it speaks up in onMove, once the move is on the board.
    play(m);
  }
  function onMove(before, m, next) {
    touch(); G.hintTier = 0; clearT();
    const byHuman = botColor() ? before.turn === humanColor() : null;
    if (byHuman) G.illegalStreak = 0;
    if (byHuman !== false) { G.epoch++; G.humanP = null; G.bad = null; } // a verdict still running for an older move is dropped
    if (!hasCoach() || L.active) return;
    sync();
    if (byHuman === true && !over) {
      const ep = G.epoch;
      if (S.level === 'serious') return; // serious: no comments on moves
      // judged by a worker search (up to ~1s) while the bot already thinks; the bot's reply is played as usual and only its comment waits for the verdict
      const c = ctx();
      const hp = Promise.resolve().then(() => Coach.afterMoveDeep(before, m, next, c)).catch(() => null).then((e) => {
        if (G.humanP === hp) G.humanP = null;
        if (!e || ep !== G.epoch) return;
        const voice = show(e); if (e.offers && e.offers.includes('takeback')) G.bad = { ev: e, voice };
      });
      G.humanP = hp;
      return;
    }
    const ep = G.epoch, ev = safe(() => (over ? Coach.gameEnd(next, ctx()) : byHuman === false ? Coach.afterOpponentMove(before, m, next, ctx()) : null));
    if (!over && byHuman === false && S.level !== 'serious' && Coach.prefetch && next.turn === humanColor()) safe(() => Coach.prefetch(next));
    if (!ev) return;
    if (G.humanP) G.humanP.then(() => { if (ep === G.epoch) showReply(ev); }); else showReply(ev);
  }
  // The bot's reply must not wipe the message about the player's bad move: its comment is added below it, spoken after it, and Take back stays.
  function showReply(ev) {
    const bad = G.bad; G.bad = null;
    if (!bad || ST.ev !== bad.ev || ST.offersUsed) { show(ev); return; }
    const both = Object.assign(combine([bad.ev, ev]), { severity: bad.ev.severity, offers: bad.ev.offers, data: bad.ev.data, highlight: ev.highlight });
    show(both, { silent: true });
    Promise.resolve(bad.voice).then((n) => { if (n !== -1 && ST.ev === both && !S.off) audio.speak(ev.speak || [], S.coach, S.voice); });
  }
  function onIllegal(s, from, to) {
    touch();
    if (L.active) return lessonIllegal(s, from, to);
    if (!hasCoach()) return false;
    if (from === to && (S.level !== 'learn' || !s.board[from])) return false;
    sync();
    G.illegalStreak += from === to ? 0 : 1;
    const ev = safe(() => Coach.explainIllegal(s, from, to, ctx()));
    if (!ev) { if (from !== to) G.illegalStreak--; return false; }
    show(ev); return true;
  }
  function onBlocked(kind) {
    if (!hasCoach() || L.active || Date.now() - G.blockedAt < 4000) return;
    G.blockedAt = Date.now(); const ev = say('illegal.' + kind); if (ev) show(ev);
  }
  function onSelect() {} // app.js hook, nothing to do: selecting a piece never changes what the coach shows
  function onTakeback() {
    touch(); if (L.active) return;
    G.epoch++; G.humanP = null;
    G.takebacks++; G.hintTier = 0; G.bad = null; clearT();
    const ev = say('undo.done'); if (ev) show(ev);
  }
  function onPromoOpen() { if (L.active) return; const ev = say('move.promotion_choice'); if (ev) show(ev); }
  function beforeNewGame() { if (L.active) leaveLessonState(); }
  function onNewGame() {
    G.takebacks = 0; G.illegalStreak = 0; G.hintTier = 0; G.epoch++; G.humanP = null; G.bad = null; touch(); clearT();
    if (!ready) return;
    greet();
    if (hasCoach() && mode() === 'bot' && S.level !== 'serious' && Coach.prefetch && cur().turn === humanColor()) safe(() => Coach.prefetch(cur()));
  }
  function afterRender() {
    if (!inited) return; drawOverlay();
    if (L.active) { $('navBot').classList.remove('on'); $('navTwo').classList.remove('on'); }
    syncNavLearn();
  }
  function greet(forceWelcome) {
    if (!hasCoach()) { renderBubble(); return; }
    const ids = [];
    if (!G.welcomed || forceWelcome) { ids.push('session.welcome'); G.welcomed = true; } else ids.push('session.new_game');
    ids.push('session.level.' + S.level);
    if (mode() === 'bot' && !L.active && S.level !== 'learn') ids.push(humanColor() === 'w' ? 'session.you_white' : 'session.you_black');
    const evs = ids.map((i) => say(i)).filter(Boolean); if (!evs.length) return;
    show(combine(evs));
  }
  function combine(evs) {
    return { id: evs[0].id, severity: 'info', caption: { en: evs.map((e) => e.caption.en).join(' '), ur: evs.map((e) => e.caption.ur || e.caption.en).join(' ') },
      speak: [].concat(...evs.map((e) => e.speak || [])), offers: [] };
  }

  // idle nudges
  setInterval(() => {
    if (!hasCoach() || L.active || over || thinking || !atLatest() || mode() === 'two' || S.level === 'serious') return;
    if ($('cmodal') && $('cmodal').classList.contains('open')) return;
    if (botColor() && cur().turn === botColor()) return;
    if (positions.length < 1 || Date.now() - G.lastAct < 45000 || G.idleN >= 2) return;
    G.lastAct = Date.now(); const ev = say(G.idleN++ === 0 ? 'idle.nudge' : 'idle.long'); if (ev) show(ev);
  }, 5000);

  // ---------- setup modal ----------
  let snap = null, setupReturn = null;
  function openSetup(first) {
    if (!cfg) return;
    snap = Object.assign({}, S, { first: !!first });
    if (S.off && !first) { /* allow turning the coach back on */ }
    setupReturn = document.activeElement; $('cmodal').classList.add('open'); renderSetup();
    if (!COACH_PAGE) { const f = $('cmDone'); if (f) f.focus(); }
  }
  function renderSetup() {
    const m = $('cmodal'), ur = CL() === 'ur';
    m.innerHTML =
      `<div class="cm-card${ur ? ' ur' : ''}" dir="${ur ? 'rtl' : 'ltr'}" ${COACH_PAGE ? 'role="region"' : 'role="dialog" aria-modal="true"'} aria-labelledby="cmTitle" lang="${ur ? 'ur' : 'en'}">` +
      `<div class="cm-top"><h2 id="cmTitle" class="${ur ? 'ur' : ''}" style="${ur ? 'line-height:2' : ''}">${LI('graduation-cap')} ${H(t('title'))}</h2>` +
      `</div>` +
      `<div class="cm-coaches${S.off ? ' dim' : ''}">${cfg.coaches.map((c) =>
        `<div class="cc${S.coach === c.id ? ' sel' : ''}" data-id="${c.id}" role="button" tabindex="0" aria-pressed="${S.coach === c.id}" style="--cc:${c.color}"><div class="cc-av">${coachAv(c)}</div>` +
        `<div class="cc-name${lc()}">${H(c.name[CL()] || c.name.en)}</div><div class="cc-bio${lc()}">${H(c.bio[CL()] || c.bio.en)}</div>` +
        `<button class="cc-hear${lc()}" data-id="${c.id}">${HI('hear')}<span class="tip">${H(t('noVoice'))}</span></button></div>`).join('')}</div>` +
      `<div class="cm-sec">${H(t('secLevel'))}</div><div class="cm-levels">${cfg.levels.map((l) =>
        `<div class="lv${S.level === l.id ? ' sel' : ''}" data-lv="${l.id}" role="button" tabindex="0" aria-pressed="${S.level === l.id}"><b>${H(l.name[CL()] || l.name.en)}</b><span>${H(l.desc[CL()] || l.desc.en)}</span></div>`).join('')}</div>` +
      `<div class="cm-sec">${H(t('secAudio'))}</div><div class="cm-opts">` +
      `<label>${LI('volume-2')} ${H(t('volume'))} <input type="range" id="cmVol" min="0" max="1" step="0.05" value="${S.volume}" dir="ltr"></label>` +
      `<label><input type="checkbox" id="cmMute" ${S.muted ? 'checked' : ''}> ${H(t('mute'))}</label>` +
      `<label><input type="checkbox" id="cmCap" ${S.captions ? 'checked' : ''}> ${H(t('captions'))}</label>` +
      `<label><input type="checkbox" id="cmOff" ${S.off ? 'checked' : ''}> ${H(t('off'))}</label></div>` +
      `<div class="cm-foot"><button id="cmDone" class="${ur ? 'ur' : ''}">${H(t('done'))}</button></div></div>`;
    m.querySelectorAll('.cc').forEach((c) => (c.onclick = (e) => { if (e.target.closest('.cc-hear')) return; S.coach = c.dataset.id; saveSettings(); renderSetup(); renderBubble(); }));
    m.querySelectorAll('.cc-hear').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      if (S.muted) { S.muted = false; audio.setVolume(S.volume, false); $('cmMute').checked = false; }
      audio.speak(['session.welcome#0'], b.dataset.id, S.voice).then((n) => { if (n === 0) { b.classList.add('tipon'); setTimeout(() => b.classList.remove('tipon'), 2600); } });
    }));
    m.querySelectorAll('.cc, .lv').forEach((x) => (x.onkeydown = (e) => { if (e.target === x && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); x.click(); } }));
    m.querySelectorAll('.lv').forEach((l) => (l.onclick = () => { S.level = l.dataset.lv; saveSettings(); renderSetup(); renderBubble(); }));
    $('cmVol').oninput = (e) => { S.volume = +e.target.value; audio.setVolume(S.volume, S.muted); saveSettings(); };
    $('cmMute').onchange = (e) => { S.muted = e.target.checked; audio.setVolume(S.volume, S.muted); saveSettings(); };
    $('cmCap').onchange = (e) => { S.captions = e.target.checked; saveSettings(); };
    $('cmOff').onchange = (e) => { S.off = e.target.checked; saveSettings(); renderSetup(); };
    $('cmDone').onclick = closeSetup;
  }
  function closeSetup() {
    if (COACH_PAGE) { audio.stop(); snap = null; S.setup = true; saveSettings(); audio.setVolume(S.volume, S.muted); renderSetup(); if (window.Shell) Shell.toast(CL() === 'ur' ? 'محفوظ ہو گیا' : 'Saved'); return; }
    const m = $('cmodal'); if (!m.classList.contains('open')) return;
    m.classList.remove('open'); audio.stop();
    if (setupReturn && setupReturn.focus && document.contains(setupReturn)) { try { setupReturn.focus(); } catch (e) {} } setupReturn = null;
    const old = snap || S; snap = null; S.setup = true; saveSettings();
    audio.setVolume(S.volume, S.muted); sync(); renderBubble();
    if (old.coach !== S.coach || old.voice !== S.voice) {
      cancelAuto(); // stop the timer tied to the old voice's audio, then re-arm it for the finished step (waits for the new coach line to end)
      if (L.active && L.step && L.done) setTimeout(scheduleAdvance, 0);
    }
    if (L.active && !S.off && (old.cap !== S.cap || old.voice !== S.voice)) { if (L.step) renderRunner(); else if (!L.nextT && !L.tick) showMenu(); }
    if (S.off) { audio.stop(); if (L.active) exitLessons(true); return; }
    const levelChanged = old.level !== S.level, wasOff = old.off;
    if (old.first || wasOff) { if (S.level === 'learn') enterLessons(); else if (L.active) exitLessons(true); else if (LEARN_PAGE) { location.href = 'game.html'; return; } greet(true); return; }
    if (levelChanged) { if (S.level === 'learn') enterLessons(); else if (L.active) exitLessons(true); }
    if (L.active && L.step) { // a running step keeps its prompt; re-speak it in the new voice instead of coach/language events
      if (old.coach !== S.coach || old.voice !== S.voice) {
        const st = L.step, pe = !L.done || st.type === 'show' ? lessonEv(st.intro, 'intro', st.extra, 'extra') : null;
        if (pe) show(pe, { keepHL: true }); else if (L.done) replay();
      }
      return;
    }
    let ev = null;
    if (old.coach !== S.coach && old.voice !== S.voice) ev = say('session.language_changed');
    else if (old.coach !== S.coach) ev = say('session.coach_changed');
    else if (old.voice !== S.voice) ev = say('session.language_changed');
    if (levelChanged) { const lv = say('session.level.' + S.level); ev = ev && lv ? combine([ev, lv]) : lv || ev; }
    if (ev) show(ev);
  }

  // ---------- lessons ----------
  const lessonList = () => (L.data && L.data.lessons) || [];         // the visible course, in path order
  const allLessons = () => (L.data && (L.data.all || L.data.lessons)) || []; // + hidden ones (placement quiz)
  // coach/lessons-extra.json (built from coach/lessons-src.js) adds units + newer lessons; the original 17 stay in lessons.json. Missing/broken extra file = original course.
  function mergeCourse(base, extra) {
    if (!extra || !Array.isArray(extra.lessons) || !Array.isArray(extra.units)) return base;
    const by = {}; base.lessons.concat(extra.lessons).forEach((l) => { by[l.id] = l; });
    const ordered = [], seen = new Set();
    extra.units.forEach((u) => u.lessons.forEach((id) => { if (by[id] && !seen.has(id)) { seen.add(id); by[id].unit = u.id; ordered.push(by[id]); } }));
    base.lessons.forEach((l) => { if (!seen.has(l.id)) { seen.add(l.id); ordered.push(l); } }); // never lose an original lesson
    return Object.assign({}, base, { lessons: ordered, units: extra.units, all: ordered.concat(extra.lessons.filter((l) => l.hidden)) });
  }
  function loadLessons() {
    if (L.data) return Promise.resolve(L.data);
    if (L.loading) return L.loading;
    L.loading = loadJSON('coach/lessons.json', EMB('lessons'))
      .then((d) => { if (!d || !Array.isArray(d.lessons)) throw new Error('bad lessons'); return loadJSON('coach/lessons-extra.json', EMB('lessonsExtra')).catch(() => null).then((x) => { try { return mergeCourse(d, x); } catch (e) { return d; } }); })
      .then((d) => { L.data = d; L.err = false; return d; })
      .catch((e) => { L.err = true; return null; }).then((d) => { L.loading = null; return d; });
    return L.loading;
  }
  function cancelAuto() {
    L.autoId++; clearTimeout(L.autoT); L.autoT = 0;
    [document.querySelector('#lpNext .adbar i'), document.querySelector('#lpBNext .adbar i')].forEach((b) => { if (b) { b.style.transition = 'none'; b.style.width = '0'; } });
  }
  function cancelNext() { clearTimeout(L.nextT); clearInterval(L.tick); L.nextT = 0; L.tick = 0; }
  // wait until the coach audio is idle, pause ~1.2s (no audio: max(2.5s, 0.06s * caption length)), then advance
  function scheduleAdvance() {
    cancelAuto();
    if (!S.auto || !L.active || !L.lesson || !L.step || !L.done) return;
    const id = L.autoId, tok = L.tok, start = Date.now(), len = ST.ev ? evCaption(ST.ev).length : 0, fb = Math.max(2500, 60 * len);
    const modalOpen = () => !!$('cmodal') && $('cmodal').classList.contains('open');
    const alive = () => id === L.autoId && tok === L.tok && L.active && S.auto && L.done;
    const pause = (ms) => {
      [document.querySelector('#lpNext .adbar i'), document.querySelector('#lpBNext .adbar i')].forEach((bar) => { if (bar) { void bar.offsetWidth; bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%'; } });
      L.autoT = setTimeout(() => { if (!alive()) return; if (modalOpen()) { L.autoT = setTimeout(poll, 200); return; } lessonNext(); }, ms);
    };
    const poll = () => {
      if (!alive()) return;
      if (audio.speaking || L.replyPending || modalOpen()) { L.autoT = setTimeout(poll, 100); return; }
      const noAudio = audio.blocked || audio.lastCount <= 0;
      pause(noAudio ? Math.max(0, start + fb - Date.now()) : 1200);
    };
    L.autoT = setTimeout(poll, 150);
  }

  const CAP_SVG = '<svg viewBox="0 0 24 24"><path d="M12 3 1 9l11 6 9-4.9V17h2V9L12 3zM5 13.2v3.6c0 1.6 3.1 3.2 7 3.2s7-1.6 7-3.2v-3.6l-7 3.8-7-3.8z"/></svg>';
  // ---------- shared trainer UI (trainer-ui.js): phone bottom bar, status banner, Options sheet, result card ----------
  const TU = () => window.TrainerUI || null;
  function runCls(on) { document.body.classList.toggle('lesson-run', !!on); if (!on && TU() && TU().isOpen()) TU().close(); }
  // bar: Options | Hint (main) | Retry (restart this step; lessons have no "previous move") | Next (Skip until the step is done)
  function buildBar() {
    if (!LEARN_PAGE || !TU() || $('lpBar')) return;
    TU().bar({ id: 'lpBar', label: 'Lesson controls', cls: 'lp-tbar', items: [
      { id: 'lpOpt', icon: 'list', label: t('optT'), onClick: (b) => openLessonOptions(b) },
      { id: 'lpBHint', icon: 'lightbulb', label: t('hint'), main: true, onClick: () => doHint() },
      { id: 'lpBReset', icon: 'rotate-ccw', label: t('retryB'), onClick: () => { if (L.step) { cancelAuto(); startStep(L.idx); } } },
      { id: 'lpBNext', icon: 'chevron-right', label: t('next'), adbar: true, onClick: () => { if (L.step) lessonNext(); } }] });
  }
  function syncBar() {
    const set = (id, o) => { const el = $(id); if (!el || !el.querySelector) return; const sp = el.querySelector(':scope > span:not(.adbar)'), ic = el.querySelector(':scope > i');
      if (o.label != null && sp) sp.innerHTML = H(o.label); if (o.icon && ic) ic.innerHTML = LI(o.icon); if ('disabled' in o) el.disabled = !!o.disabled; };
    if (!$('lpBar') || !L.lesson || !L.step) return;
    const last = L.idx === L.lesson.steps.length - 1, done = L.done;
    set('lpOpt', { label: t('optT') }); set('lpBReset', { label: t('retryB') });
    set('lpBHint', { label: t('hint'), disabled: done && L.step.type !== 'show' });
    set('lpBNext', { label: done ? t(last ? 'finish' : 'next') : t('skipB'), icon: done ? (last ? 'check' : 'chevron-right') : 'skip-forward' });
  }
  // status banner in the runner: info (your turn / watch) | ok (correct) | bad (not quite, try again)
  function syncBanner() {
    const el = $('lpBanner'); if (!el || !TU() || !L.step) return;
    const st = L.step, kind = st.type === 'show' ? 'info' : L.done ? 'ok' : L.bad ? 'bad' : 'info';
    const txt = st.type === 'show' ? t('t_show') : L.done ? t('correct') : L.bad ? t('notQuite') : t('yourTurn') + ': ' + t('t_' + st.type);
    TU().banner(el, kind, { html: H(txt) });
  }
  function openLessonOptions(opener) {
    if (!TU()) return;
    const R = TU().row, inRun = !!(L.lesson && L.step);
    const html = () => TU().group('', [
      R({ act: 'auto', id: 'lpOptAuto', icon: 'timer', kind: 'switch', on: S.auto, label: { html: H(t('autoT')) }, hidden: !inRun }),
      R({ act: 'skipL', icon: 'skip-forward', label: { html: H(t('skipLesson')) }, hidden: !inRun }),
      R({ act: 'list', icon: 'list', label: { html: H(t('listT')) } }),
      R({ act: 'path', icon: 'map', label: { html: H(t('pathT')) } })]) +
      TU().group(t('voiceT'), [
        R({ act: 'mute', id: 'lpOptMute', icon: 'volume-2', kind: 'switch', on: !S.muted, label: { html: H(t('voiceT')) } }),
        R({ act: 'replay', icon: 'repeat', label: { html: H(t('replayT')) } }),
        R({ act: 'hist', icon: 'history', label: { html: H(t('histT')) } }),
        R({ act: 'set', icon: 'settings', label: { html: H(t('coachSet')) } })]);
    const sh = TU().sheet({ title: { html: H(t('optT')) }, html: html(), opener: opener || $('lpOpt'), keep: ['auto', 'mute'], on: {
      auto: () => { S.auto = !S.auto; saveSettings(); const a = $('lpAuto'); if (a) a.innerHTML = HI(S.auto ? 'autoPause' : 'autoResume'); if (S.auto && L.done) scheduleAdvance(); else cancelAuto(); sh.el.querySelector('.tr-sbody').innerHTML = html(); const f = $('lpOptAuto'); if (f) f.focus(); },
      mute: () => { S.muted = !S.muted; audio.setVolume(S.volume, S.muted); saveSettings(); renderBubble(); sh.el.querySelector('.tr-sbody').innerHTML = html(); const f = $('lpOptMute'); if (f) f.focus(); },
      skipL: () => { const b = $('lpNextLesson'); if (b && b.onclick) b.onclick(); },
      list: () => openList(), path: () => showMenu(), replay: () => replay(),
      hist: () => { ST.histOpen = true; renderBubble(); }, set: () => openSetup(false)
    } });
  }
  function setTitle() { $('ptitle').innerHTML = L.active ? CAP_SVG + '<span>' + H(t('learnT')) + '</span>' : 'Play'; if (!L.active) $('ptitle').textContent = 'Play'; }
  function enterLessons() {
    if (L.active) { showMenu(); return; }
    if (typeof cancelBot === 'function') cancelBot();
    L.saved = safe(() => (Array.isArray(positions) ? { positions, moves, sans, evals, view, selected, legalNow, flipped, over, thinking } : null)); // null if host globals are not ready
    L.active = true; clearT(); P.squares = []; P.tapped = [];
    document.body.classList.add('lesson', 'learn-mode'); setTitle(); syncNavLearn();
    setBlankBoard(); showMenu();
    loadLessons().then(() => { if (L.active && !L.step) showMenu(); });
  }
  function setBlankBoard() {
    positions = [Chess.newGame()]; moves = []; sans = []; evals = [0]; view = 0; selected = -1; legalNow = []; flipped = false; over = false; thinking = false; render();
  }
  function leaveLessonState() { // drop lesson mode without restoring the game (a new game is about to start)
    L.active = false; L.step = null; L.lesson = null; L.replyPending = false; L.tok++; cancelAuto(); cancelNext(); P.squares = []; P.tapped = []; L.saved = null;
    document.body.classList.remove('lesson', 'learn-mode'); runCls(false); setTitle(); syncNavLearn(); closeList(); $('lessonPane').innerHTML = '';
  }
  function exitLessons(restore) {
    if (restore && LEARN_PAGE) { leaveLessonState(); location.href = 'game.html'; return; } // the player's game lives on game.html (saved in storage)
    const sv = L.saved; leaveLessonState();
    if (restore && sv && Array.isArray(sv.positions) && sv.positions.length) {
      positions = sv.positions; moves = sv.moves || []; sans = sv.sans || []; evals = sv.evals || positions.map(() => 0);
      view = Math.max(0, Math.min(Number.isInteger(sv.view) ? sv.view : positions.length - 1, positions.length - 1)); selected = -1;
      legalNow = sv.legalNow || safe(() => Chess.legal(positions[view])) || []; flipped = !!sv.flipped; over = !!sv.over; thinking = false;
    } else if (restore) setBlankBoard();
    clearT(); render(); if (restore && typeof maybeBot === 'function') maybeBot(); renderBubble();
  }
  function showMenu() {
    L.tok++; L.replyPending = false; cancelAuto(); cancelNext(); L.step = null; L.lesson = null; P.squares = []; P.tapped = []; clearT(); runCls(false);
    if (L.active) setBlankBoard();
    const pane = $('lessonPane'); if (!pane) return;
    if (!L.data) {
      pane.innerHTML = `<div class="lp"><div class="lp-msg${lc()}" ${CL() === 'ur' ? 'dir="rtl"' : ''}>${L.loading ? '…' : H(t('lessonErr'))}</div>` +
        `<div class="lp-row"><button class="primary" id="lpFree">${H(t('free'))}</button></div></div>`;
      $('lpFree').onclick = () => exitLessons(true); renderBubble(); return;
    }
    const p = prog(), ls = lessonList(), nDone = ls.filter((l) => p.done[l.id]).length, nextIdx = ls.findIndex((l) => !p.done[l.id]);
    const n = ls.length, STEP = 112, HEAD = 76, PT = 76, PB = 134, ur = CL() === 'ur';
    const units = L.data.units || [], uOf = {}; units.forEach((u, k) => u.lessons.forEach((id) => { uOf[id] = k; }));
    const off = []; let acc = 0, prevU = null;           // vertical offset of each lesson: STEP apart, plus room for a unit banner when the unit changes
    ls.forEach((l, i) => { const k = uOf[l.id] == null ? -1 : uOf[l.id]; if (i > 0) acc += STEP + (k !== prevU && units.length ? HEAD : 0); off.push(acc); prevU = k; });
    const Hh = PT + PB + (off[n - 1] || 0);
    const X = (i) => 50 + 25 * Math.sin((i * Math.PI) / 2), Y = (i) => Hh - PB - off[i];
    let road = '', deco = '', nodes = '', banners = '';
    for (let i = 0; i < n - 1; i++) {
      const d = off[i + 1] - off[i];
      road += `<path d="M ${X(i)} ${Y(i)} C ${X(i)} ${Y(i) - d / 2}, ${X(i + 1)} ${Y(i + 1) + d / 2}, ${X(i + 1)} ${Y(i + 1)}" fill="none" vector-effect="non-scaling-stroke" stroke="${p.done[ls[i].id] ? '#2bb5a9' : 'rgba(255,255,255,.10)'}" stroke-width="9" stroke-linecap="round" ${p.done[ls[i].id] ? '' : 'stroke-dasharray="2 14"'}/>`;
      const left = (X(i) + X(i + 1)) / 2 > 50;
      deco += `<img class="deco" src="pieces/white_${DECO[i % DECO.length]}.png" alt="" style="top:${(Y(i) + Y(i + 1)) / 2}px;${left ? 'left:-34px' : 'right:-34px'}">`;
    }
    ls.forEach((l, i) => {
      const done = !!p.done[l.id], st = p.step[l.id] || 0, cur = i === nextIdx;
      const label = done ? t('redo') : st > 0 ? t('resume') : cur && nDone > 0 ? t('tipNext') : t('start');
      nodes += `<div class="lcard node ${done ? 'done' : cur ? 'cur' : 'up'}" data-lid="${l.id}" style="left:${X(i)}%;top:${Y(i)}px" title="${esc(pick(l.title))}"><div class="dia"><div class="ico">${nodeIcon(l, i)}</div></div>` +
        `<span class="lnum">${done ? LI('check') || '✓' : i + 1}</span><span class="lgo${lc()}">${H(label)}</span><span class="nm${ur ? ' ur' : ''}">${H(pick(l.title))}${done ? `<i class="nst" aria-label="${p.stars[l.id] || 1} ${esc(t('starsT'))}">${starStr(p.stars[l.id] || 1)}</i>` : ''}</span></div>`;
    });
    units.forEach((u, k) => {
      const first = ls.findIndex((l) => uOf[l.id] === k); if (first < 0) return;
      const ids = u.lessons.filter((id) => ls.some((l) => l.id === id)), dn = ids.filter((id) => p.done[id]).length;
      const y = first === 0 ? Y(0) + 96 : (Y(first - 1) + Y(first)) / 2;
      banners += `<div class="ubanner${dn === ids.length ? ' ok' : ''}" style="top:${y}px;--uc:${u.color || '#2bb5a9'}"><b class="${ur ? 'ur' : ''}">${H(t('unitN') + ' ' + (k + 1) + ', ' + pick(u.title))}</b><span>${dn}/${ids.length}</span></div>`;
    });
    const due = ls.filter((l) => isDue(p, l.id)).length, stk = streakNow(p);
    const acts = (nDone === 0 && !p.placed && allLessons().some((l) => l.placement) ? `<button class="lp-act${lc()}" id="lpPlace">${HI('placeBtn')}</button><span class="lp-tip${lc()}">${H(t('placeTip'))}</span>` : '') +
      (nDone > 0 ? `<button class="lp-act${lc()}" id="lpPractice">${HI('practiceBtn')}${due ? `, ${due} ${H(t('dueT'))}` : ''}</button>` : '');
    pane.innerHTML = `<div class="lp-head stick"><h3 class="${lc()}">${H(t('lessonsT'))}</h3><span class="lp-sum">${nDone} / ${n} ${H(t('doneN'))}</span>` +
      `<span class="lp-chip2" title="${esc(t('streakT'))}">${LI('flame')} ${stk}</span><span class="lp-chip2" title="${esc(t('xpT'))}">${LI('star', 'on')} ${p.xp}</span><button class="pill" id="lpFree">${H(t('free'))}</button></div>` +
      (acts ? `<div class="lp-acts">${acts}</div>` : '') +
      `<div class="path" style="height:${Hh}px"><svg class="road" viewBox="0 0 100 ${Hh}" preserveAspectRatio="none">${road}</svg>${banners}${deco}${nodes}</div>`;
    if ($('lpPlace')) $('lpPlace').onclick = () => startLesson('placement');
    if ($('lpPractice')) $('lpPractice').onclick = startPractice;
    pane.querySelectorAll('.lcard').forEach((c) => (c.onclick = () => startLesson(c.dataset.lid)));
    $('lpFree').onclick = () => exitLessons(true);
    // current node sits in the lower third
    const target = pane.querySelector('.node.cur') || pane.querySelector('.node.done:last-of-type') || pane.querySelector('.node');
    const pathEl = pane.querySelector('.path');
    if (target) pane.scrollTop = target.offsetTop + pathEl.offsetTop - pane.clientHeight * 0.66;
    // home caption: summary of the lesson you are about to take (do not clobber a greeting that has just been shown)
    const nl = ls[nextIdx >= 0 ? nextIdx : 0];
    if (nl && nl.summary && !(isGreeting(ST.ev) && Date.now() - ST.at < 6000)) {
      show({ id: 'lesson.home', severity: 'info', caption: { en: nl.summary.en || '', ur: nl.summary.ur || nl.summary.en || '' }, speak: [], offers: [] }, { silent: true, keepHL: true });
    } else renderBubble();
    renderLearnBar();
  }
  const DECO = ['queen', 'knight', 'rook', 'bishop', 'pawn', 'king'];
  const PIECE_ICON = { king: 1, rook: 1, bishop: 1, knight: 1, queen: 1, pawn: 1 };
  const GLYPH = { promotion: '⬆♛', check: '+', mate: '#', stalemate: '½', castling: '♜♚', enpassant: '♟' };
  const GLYPH_IC = { board: 'grid-3x3', values: 'scale', opening: 'door-open', tactics: 'target', draws: 'handshake' };
  // lesson-data emoji icons drawn as Lucide icons (the lesson data keeps its emoji; piece glyphs like ♜# stay text)
  const LESSON_IC = { '🎁': 'gift', '🍴': 'share-2', '📌': 'pin', '🍢': 'crosshair', '💥': 'zap', '🇮🇹': 'flag', '🏰': 'castle', '🌋': 'flame', '🎓': 'graduation-cap', '⚔': 'swords', '⬜': 'square', '🛣': 'route', '🛡': 'shield', '🧱': 'layout-grid' };
  function nodeIcon(l, i) { const id = l.id, li = l.icon && LESSON_IC[String(l.icon).replace(/\uFE0F/g, '')]; return PIECE_ICON[id] ? `<img src="pieces/white_${id}.png" alt="">` : `<span>${l.icon ? (li && LI(li)) || esc(l.icon) : (GLYPH_IC[id] && LI(GLYPH_IC[id])) || GLYPH[id] || i + 1}</span>`; }

  // bottom bar: course title + list button + green "Next Lesson"
  // next undone lesson after index i, else the next by index, else null
  function chainTarget(ls, i, p) { return ls.slice(i + 1).find((x) => !p.done[x.id]) || ls[i + 1] || null; }
  const markSkip = () => { if (L.lesson && L.step && !L.done && L.step.type !== 'show') L.skipped = true; };
  function nextLessonId() {
    const p = prog(), ls = lessonList(); if (!ls.length) return null;
    if (L.lesson) { const t2 = chainTarget(ls, ls.findIndex((x) => x.id === L.lesson.id), p); return t2 ? t2.id : null; }
    const f = ls.find((x) => !p.done[x.id]); return (f || ls[0]).id;
  }
  function renderLearnBar() {
    const bar = $('learnBar'); if (!bar) return;
    const p = prog(), ls = lessonList(), all = ls.length && ls.every((x) => p.done[x.id]);
    const label = L.lesson ? t('skipLesson') : all ? t('replayAll') : t('nextLessonBtn');
    bar.innerHTML = `<div class="lb-title${lc()}" ${CL() === 'ur' ? 'dir="rtl"' : ''}>${H(t('course'))}</div><div class="lb-row"><button class="sqbtn" id="lpList" title="${esc(t('listT'))}" aria-label="${esc(t('listT'))}">${LI('menu') || '☰'}</button>` +
      `<button class="primary${lc()}" id="lpNextLesson">${H(label)}</button></div>`;
    if (ls.length && bar.setAttribute) bar.setAttribute('data-prog', ls.filter((x) => p.done[x.id]).length + '/' + ls.length); // progress ring (vis/rewards.js)
    if (window.Rewards) Rewards.decorate();
    $('lpList').onclick = openList;
    $('lpNextLesson').onclick = () => {
      touch(); const id = nextLessonId();
      if (L.lesson && !id) { markSkip(); finishLesson(); return; }
      if (id) { cancelAuto(); cancelNext(); startLesson(id); }
    };
  }
  function closeList() { const o = document.querySelector('.lp-list'); if (o) o.remove(); }
  function openList() {
    closeList(); if (!L.data) return;
    const p = prog(), ls = lessonList(), panel = $('panel'), o = document.createElement('div'); o.className = 'lp-list';
    o.innerHTML = `<div class="lh"><span class="${lc()}">${H(t('listT'))}</span><button class="cbb p6-12" id="lpListX" aria-label="Close">${LI('x') || '✕'}</button></div><div class="lb">` + ls.map((l, i) => {
      const done = !!p.done[l.id], st = p.step[l.id] || 0, u = hasUr(l.title), go = done ? t('redo') : st > 0 ? t('resume') : t('start');
      return `<div class="lcard lrow${done ? ' done' : ''}" data-lid="${l.id}"><div class="lnum">${done ? LI('check') || '✓' : i + 1}</div><div class="lbody ${u ? 'ur-text' : ''}" ${u ? 'dir="rtl" lang="ur"' : ''}><b>${H(pick(l.title))}</b><span>${H(pick(l.summary))}</span></div><div class="lgo${lc()}" style="display:block;position:static;transform:none;background:none;color:#9fc4bf;animation:none;padding:0">${H(go)}</div></div>`;
    }).join('') + '</div>';
    panel.appendChild(o);
    $('lpListX').onclick = closeList;
    o.querySelectorAll('.lcard').forEach((c) => (c.onclick = () => { closeList(); startLesson(c.dataset.lid); }));
  }
  function syncNavLearn() { const b = $('navLearn'); if (b) b.classList.toggle('on', L.active && (typeof page === 'undefined' || page === 'game')); }
  function goLearn() {
    if (!cfg) return;
    if (typeof showPage === 'function' && typeof page !== 'undefined' && page !== 'game') showPage('game');
    const was = S.level, wasOff = S.off; S.level = 'learn'; S.off = false; saveSettings(); sync();
    if (L.active) showMenu(); else enterLessons();
    if (was !== 'learn' || wasOff) { const ev = say('session.level.learn'); if (ev) show(ev); }
    renderBubble();
  }
  function startLesson(id) {
    const l = allLessons().find((x) => x.id === id); if (!l) return;
    if (!l.steps || !l.steps.length) { cancelNext(); closeList(); show({ id: 'lesson.empty', severity: 'info', caption: UI.emptyLesson, speak: [], offers: [] }, { silent: true, keepHL: true }); return; }
    cancelNext(); closeList();
    const p = prog(); L.lesson = l; L.skipped = false; L.run = { mist: 0, hints: 0, n: 0, by: {} }; L.res = {}; touch();
    const sv = +p.step[id], st = p.done[id] || l.hidden ? 0 : Math.max(0, Math.min(Number.isInteger(sv) ? sv : 0, l.steps.length - 1));
    startStep(st);
  }
  // Practice = one step from each of up to 6 finished lessons (due / weakest first). Steps keep their original audio clips via _clip.
  function buildPractice() {
    const p = prog(), done = lessonList().filter((l) => p.done[l.id]); if (!done.length) return null;
    const ranked = done.slice().sort((a, b) => (isDue(p, b.id) - isDue(p, a.id)) || ((p.miss[b.id] || 0) - (p.miss[a.id] || 0)) || ((p.at[a.id] || 0) - (p.at[b.id] || 0)));
    const steps = [];
    for (const l of ranked) {
      const c = l.steps.filter((x) => x.type !== 'show' && (x.type !== 'move' || (x.expect && x.expect.length))); if (!c.length) continue;
      const s0 = c[Math.floor(Math.random() * c.length)];
      steps.push(Object.assign({}, s0, { id: 'p' + steps.length, _clip: `lesson.${l.id}.${s0.id}.`, _from: l.id })); if (steps.length >= 6) break;
    }
    return steps.length ? { id: 'practice', practice: true, hidden: true, title: { en: UI.practiceT.en, ur: UI.practiceT.ur }, steps } : null;
  }
  function startPractice() {
    const les = buildPractice(); if (!les) return;
    cancelNext(); closeList(); L.lesson = les; L.skipped = false; L.run = { mist: 0, hints: 0, n: 0, by: {} }; L.res = {}; touch(); startStep(0);
  }
  const lclip = (kind) => `${L.step._clip || `lesson.${L.lesson.id}.${L.step.id}.`}${kind}`;
  function lessonEv(txt, kind, extra, extraKind, sev) {
    if (!txt) return null;
    const cap = { en: txt.en || '', ur: txt.ur || txt.en || '' }; const speak = [lclip(kind)];
    if (extra) { cap.en += ' ' + (extra.en || ''); cap.ur += ' ' + (extra.ur || extra.en || ''); speak.push(lclip(extraKind)); }
    return { id: 'lesson.' + kind, severity: sev || 'info', caption: cap, speak, offers: [] };
  }
  function startStep(i) {
    const l = L.lesson, st = l.steps[i];
    let s0 = null; try { s0 = Chess.fromFEN(st.fen); } catch (e) { s0 = null; }
    if (!s0) { safe(() => console.warn('[coach] bad step FEN', l.id, i)); if (i + 1 < l.steps.length) startStep(i + 1); else showMenu(); return; }
    L.carry = L.step === st && !L.done ? L.carry + L.wrong + L.hints : 0; // pressing Reset must not wipe the mistakes already made on this step
    L.idx = i; L.step = st; L.done = false; L.bad = false; L.tapped = new Set(); L.wrong = 0; L.hints = 0; L.tok++; L.replyPending = false; cancelAuto();
    if (!l.hidden) { const p = prog(); p.step[l.id] = i; saveProg(p); }
    const s = s0;
    positions = [s]; moves = []; sans = []; evals = [0]; view = 0; selected = -1; thinking = false; over = false;
    legalNow = safe(() => Chess.legal(s)) || []; flipped = st.orientation === 'b';
    P.squares = (st.highlight || []).map(toIdx); P.tapped = []; clearT();
    setTitle();
    render();
    renderRunner();
    const ev = lessonEv(st.intro, 'intro', st.extra, 'extra');
    show(ev || { caption: { en: '', ur: '' }, speak: [], offers: [] }, { keepHL: true });
    if (st.type === 'show') { L.done = true; renderRunner(); scheduleAdvance(); }
  }
  const tapN = (st) => new Set(st.tap || []).size;
  function renderRunner() {
    const pane = $('lessonPane'), l = L.lesson, st = L.step, n = l.steps.length, last = L.idx === n - 1;
    const u = hasUr(l.title), tapInfo = st.type === 'tap' ? `, ${L.tapped.size} / ${tapN(st)}` : '';
    pane.innerHTML = `<div class="lp run"><div class="lp-row"><button id="lpBack" class="${lc()}">${HI('back')}</button>` +
      `<span class="lp-title ${u ? 'ur-text' : ''}" style="flex:2;text-align:center" ${u ? 'dir="rtl" lang="ur"' : ''}>${H(pick(l.title))}</span></div>` +
      `<div class="lp-row jc-sb"><span class="lp-sum${lc()}">${H(t('step'))} ${L.idx + 1} / ${n}${tapInfo}</span><span class="lp-chip${lc()}">${H(t('t_' + st.type))}</span></div>` +
      `<div class="dots">${l.steps.map((_, k) => `<i class="${k < L.idx || (k === L.idx && L.done) ? 'on' : k === L.idx ? 'cur' : ''}"></i>`).join('')}</div>` +
      `<p id="lpBanner" class="lp-banner${lc()}" ${CL() === 'ur' ? 'dir="rtl"' : ''}></p>` +
      `<div class="lp-row lp-btns"><button id="lpHint" class="${lc()}">${HI('hint')}</button><button id="lpReset" class="${lc()}">${HI('reset')}</button><button id="lpSkip" class="${lc()}">${H(t('skip'))}</button>` +
      `<button id="lpNext" class="primary ${lc()}" ${L.done ? '' : 'disabled'}>${HI(last ? 'finish' : 'next')}<span class="adbar"><i></i></span></button></div>` +
      `<div class="lp-row lp-autorow"><button id="lpAuto" class="${lc()}">${HI(S.auto ? 'autoPause' : 'autoResume')}</button></div></div>`;
    renderLearnBar(); runCls(true); syncBanner(); syncBar();
    $('lpAuto').onclick = () => { S.auto = !S.auto; saveSettings(); $('lpAuto').innerHTML = HI(S.auto ? 'autoPause' : 'autoResume'); if (S.auto && L.done) scheduleAdvance(); else cancelAuto(); };
    $('lpBack').onclick = showMenu; $('lpHint').onclick = doHint; $('lpReset').onclick = () => { cancelAuto(); startStep(L.idx); };
    $('lpSkip').onclick = lessonNext; $('lpNext').onclick = lessonNext;
  }
  function lessonNext() {
    touch(); cancelAuto();
    if (!L.lesson) return;
    markSkip();
    if (L.idx + 1 < L.lesson.steps.length) startStep(L.idx + 1); else finishLesson();
  }
  // stars: 3 = no mistakes and no hints, 2 = up to two mistakes, 1 = finished. XP: 10 per exercise + 10 per star the first time, a little for repeats.
  function award(p, l) {
    const r = L.run || { mist: 0, hints: 0, n: 0 }, old = p.stars[l.id] || 0, stars = r.mist === 0 && r.hints === 0 ? 3 : r.mist <= 2 ? 2 : 1;
    const xp = !p.done[l.id] ? r.n * 10 + stars * 10 : stars > old ? (stars - old) * 10 : 5;
    p.stars[l.id] = Math.max(old, stars); p.at[l.id] = Date.now(); p.rev[l.id] = p.rev[l.id] || 0; p.xp += xp; bumpStreak(p);
    return { stars, xp, best: !!old && stars > old, streak: p.streak.n };
  }
  const rewardHtml = (rw) => rw ? `<div class="lp-reward"><span class="stars">${starStr(rw.stars)}</span><span>+${rw.xp} ${H(t('xpT'))}</span>${rw.best ? `<span class="nb">${H(t('newBest'))}</span>` : ''}<span>${LI('flame')} ${rw.streak}</span></div>` : '';
  const linkBtns = (l) => (l && Array.isArray(l.theme) && /^[A-Za-z]+$/.test(l.theme[0]) ? [{ id: 'lpPuzzles', label: HI('puzzlesGo'), href: 'puzzles.html?tag=' + l.theme[0] }] : []).concat([{ id: 'lpGame', label: H(t('gameGo')), href: 'play.html' }]);
  function endState() { L.tok++; L.replyPending = false; L.skipped = false; cancelAuto(); cancelNext(); L.step = null; L.lesson = null; P.squares = []; P.tapped = []; clearT(); }
  // result card: the shared TrainerUI card (trainer-ui.js) rendered inside the lesson pane; o = { kind, icon (html), title, sub (html), rw, buttons:[{id, label (html), primary, href, full}] }
  function resultCard(o) {
    const pane = $('lessonPane'), rtl = CL() === 'ur' ? 'dir="rtl"' : '';
    runCls(false);
    if (TU()) {
      pane.innerHTML = `<div class="lp lp-result${lc()}" ${rtl}>` + TU().resultHtml({ kind: o.kind || 'ok', iconHtml: o.icon, title: { html: H(o.title) }, sub: o.sub ? { html: o.sub } : '', html: rewardHtml(o.rw),
        buttons: o.buttons.map((b) => ({ id: b.id, label: { html: b.label }, primary: b.primary, href: b.href, full: b.full, cls: lc().trim() })) }) + '</div>';
      return;
    }
    const btn = (b) => b.href ? `<a class="btn sm lp-link${lc()}" id="${b.id}" href="${esc(b.href)}">${b.label}</a>` : `<button id="${b.id}" class="${b.primary ? 'primary ' : ''}${lc()}">${b.label}</button>`;
    pane.innerHTML = `<div class="lp"><div class="lp-card big ${lc()}" ${rtl}><div class="bigdia"><div class="dia"><div class="ico">${o.icon}</div></div></div><b>${H(o.title)}</b>${rewardHtml(o.rw)}${o.sub ? `<span>${o.sub}</span>` : ''}</div>` +
      `<div class="lp-row">${o.buttons.filter((b) => !b.href).map(btn).join('')}</div>` + (o.buttons.some((b) => b.href) ? `<div class="lp-row lp-links">${o.buttons.filter((b) => b.href).map(btn).join('')}</div>` : '') + '</div>';
  }
  function finishPlacement() { // the quiz's results: levels passed in a row decide which units are marked as already known
    const units = (L.data && L.data.units) || [], p = prog(); let n = 0; while (L.res[n + 1]) n++;
    n = Math.max(0, Math.min(n, units.length - 1));
    units.slice(0, n).forEach((u) => u.lessons.forEach((id) => { if (!p.done[id]) { p.done[id] = true; p.stars[id] = 1; p.at[id] = Date.now(); } }));
    p.placed = n + 1; saveProg(p); endState();
    const u = units[n], nx = lessonList().find((x) => !p.done[x.id]);
    show({ id: 'lesson.done', severity: 'praise', caption: UI.lessonDone, speak: [], offers: [] }, { keepHL: true });
    resultCard({ kind: 'info', icon: LI('target', 'lg'), title: n ? t('placeDone') : t('placeFresh'), sub: n && u ? H(pick(u.title)) : '', rw: null,
      buttons: (nx ? [{ id: 'lpNow', label: H(t('startNow')), primary: true }] : []).concat([{ id: 'lpMenu', label: H(t('toMenu')) }]) });
    if (nx) $('lpNow').onclick = () => startLesson(nx.id);
    $('lpMenu').onclick = showMenu; renderLearnBar();
  }
  function finishPractice() {
    const l = L.lesson, p = prog(), by = L.run.by, now = Date.now(); let ok = 0;
    l.steps.forEach((x) => { if (by[x._from] === 0) ok++; });
    Object.keys(by).forEach((id) => {
      const bad = by[id] > 0;
      p.rev[id] = bad ? Math.max(0, (p.rev[id] || 0) - 1) : Math.min(REVIEW_DAYS.length - 1, (p.rev[id] || 0) + 1); p.at[id] = now;
      p.miss[id] = bad ? (p.miss[id] || 0) + by[id] : Math.max(0, (p.miss[id] || 0) - 1);
    });
    const xp = ok * 5, total = l.steps.length; p.xp += xp; bumpStreak(p); saveProg(p); endState(); lpSfx('lesson');
    show({ id: 'lesson.done', severity: 'praise', caption: UI.lessonDone, speak: [], offers: [] }, { keepHL: true });
    resultCard({ kind: ok === total ? 'ok' : 'info', icon: LI('repeat', 'lg'), title: t('practiceDone'), sub: H(`${ok} / ${total} ${t('correctOf')}`), rw: { stars: ok === total ? 3 : ok >= total / 2 ? 2 : 1, xp, best: false, streak: p.streak.n },
      buttons: [{ id: 'lpAgain', label: H(t('practiceAgain')), primary: true }, { id: 'lpMenu', label: H(t('toMenu')) }] });
    $('lpAgain').onclick = startPractice; $('lpMenu').onclick = showMenu; renderLearnBar();
  }
  function finishLesson() {
    if (L.lesson && L.lesson.placement) return finishPlacement();
    if (L.lesson && L.lesson.practice) return finishPractice();
    const l = L.lesson, p = prog(), skipped = L.skipped;
    const rw = skipped ? null : award(p, l);
    if (!skipped) p.done[l.id] = true;
    p.step[l.id] = 0; saveProg(p);
    const un = !skipped && (l.unlock_note || (L.step && L.step.unlock_note));
    const ls = lessonList(), ci = ls.findIndex((x) => x.id === l.id), allDone = ls.length > 0 && ls.every((x) => p.done[x.id]);
    const nx = chainTarget(ls, ci, p), fu = ls.find((x) => !p.done[x.id]) || null, trophy = allDone && !ls[ci + 1];
    let tg = trophy ? null : nx && (!allDone || ls[ci + 1]) ? nx : fu;
    if (skipped && tg && tg.id === l.id) tg = ls.find((x) => !p.done[x.id] && x.id !== l.id) || ls[ci + 1] || tg; // don't offer the lesson just skipped as 'next'
    L.tok++; L.replyPending = false; L.skipped = false; cancelAuto(); cancelNext(); L.step = null; L.lesson = null; P.squares = []; P.tapped = []; clearT();
    const ev = !trophy ? { id: 'lesson.done', severity: 'praise', caption: UI.lessonDone, speak: [], offers: [] }
      : { id: 'lesson.all_done', severity: 'praise', caption: UI.allDone, speak: [], offers: [] };
    show(ev, { note: un ? pick(un) : '', keepHL: true });
    if (!skipped && window.Rewards) Rewards.confetti(); // vis/rewards.js
    if (!skipped) lpSfx('lesson'); // sound.js: lesson-complete jingle (+ haptic)
    if (!tg) {
      resultCard({ kind: 'ok', icon: LI('trophy'), title: t('allDone'), rw, buttons: [{ id: 'lpFriendly', label: H(t('friendlyGo')), primary: true }, { id: 'lpMenu', label: H(t('toMenu')), full: true }] });
      $('lpFriendly').onclick = () => {
        S.level = 'friendly'; saveSettings(); exitLessons(true); sync(); const e = say('session.level.friendly'); if (e) show(e); renderBubble();
      };
      $('lpMenu').onclick = showMenu; renderLearnBar(); return;
    }
    const nt = pick(tg.title), auto = S.auto && tg === nx && !skipped;
    const links = skipped ? [] : linkBtns(l);
    resultCard({ kind: skipped ? 'info' : 'ok', icon: LI('check'), title: t('lessonCompleteT'), rw, sub: `<span id="lpCount">${H(t('nextLesson') + ': ' + nt)}${auto ? ', ' + H(t('startingIn')) + ' 5…' : ''}</span>`,
      buttons: [{ id: 'lpNow', label: H(t('startNow')), primary: true }].concat(auto ? [{ id: 'lpStay', label: H(t('stay')) }] : [], [{ id: 'lpMenu', label: H(t('toMenu')) }], links) });
    $('lpNow').onclick = () => { cancelNext(); startLesson(tg.id); };
    $('lpMenu').onclick = showMenu; renderLearnBar();
    if ($('lpStay')) $('lpStay').onclick = () => { cancelNext(); const c = $('lpCount'); if (c) c.innerHTML = H(t('nextLesson') + ': ' + nt); $('lpStay').remove(); };
    if (auto) {
      let n = 5;
      L.tick = setInterval(() => {
        const m = $('cmodal'); if (m && m.classList.contains('open')) return; // hold the countdown while the setup modal is open
        n--; const c = $('lpCount');
        if (n <= 0) { cancelNext(); if (L.active && !L.step) startLesson(tg.id); return; }
        if (c) c.innerHTML = H(t('nextLesson') + ': ' + nt) + ', ' + H(t('startingIn')) + ' ' + n + '…';
      }, 1000);
    }
  }
  function stepSuccess() {
    L.done = true; P.squares = []; const st = L.step, tok = L.tok;
    const bad = L.wrong + L.hints + L.carry;                                   // mistakes + hints on this step, including before a Reset
    if (L.run) { L.run.mist += L.wrong + L.carry; L.run.hints += L.hints; L.run.n++; if (st._from) L.run.by[st._from] = (L.run.by[st._from] || 0) + bad; }
    if (st.level) L.res[st.level] = !bad;                                    // placement quiz: passed clean
    const ev = lessonEv(st.success, 'success', null, null, 'praise') || { id: 'lesson.success', severity: 'praise', caption: UI.wellDone, speak: [], offers: [] };
    show(ev, { keepHL: true }); renderRunner(); drawOverlay();
    if (st.type !== 'show') setTimeout(() => { if (tok === L.tok) lpSfx('correct'); }, 160); // after the move's own tap
    if (st.reply) {
      L.replyPending = true;
      setTimeout(() => {
        if (tok !== L.tok) return;
        L.replyPending = false;
        const s = positions[positions.length - 1], r = st.reply;
        const m = (safe(() => Chess.legal(s)) || []).find((x) => x.from === toIdx(r.from) && x.to === toIdx(r.to) && (!r.promo || r.promo === x.promo));
        if (!m) return;
        const cap = s.board[m.to] || m.flag === 'ep', next = Chess.apply(s, m);
        positions.push(next); moves.push(m); sans.push(san(m, s, Chess.legal(s))); evals.push(0); view = positions.length - 1; legalNow = Chess.legal(next);
        sfx(cap ? 'capture' : 'move'); render();
      }, 900);
    }
    scheduleAdvance();
  }
  const lpSfx = (k) => { try { if (typeof sfx === 'function') sfx(k); } catch (e) { /* ignore */ } };
  const pulseHint = () => { if (L.wrong >= 2) { const b = $('lpHint'); if (b) b.classList.add('pulse'); } };
  function wrongFeedback(square) {
    L.wrong++; shake(); lpSfx('wrong'); if (square != null) flash(square);
    const ev = lessonEv(L.step.wrong, 'wrong', null, null, 'warn') || { id: 'lesson.wrong', severity: 'warn', caption: UI.tryAgain, speak: [], offers: [] };
    show(ev, { keepHL: true }); pulseHint(); L.bad = true; syncBanner();
  }
  // illegal target on a move/mate1 step: shake + flash + the coach's explanation (counts as a wrong answer)
  function lessonIllegal(s, from, to) {
    const st = L.step; if (!st || L.done || (st.type !== 'move' && st.type !== 'mate1') || from === to) return false;
    L.wrong++; shake(); flash(to);
    if (hasCoach()) { sync(); const ev = safe(() => Coach.explainIllegal(s, from, to, ctx())); if (ev) show(ev, { keepHL: true }); }
    pulseHint(); L.bad = true; syncBanner(); return true;
  }
  const sameMove = (st, e, m) => toIdx(e.from) === m.from && toIdx(e.to) === m.to && (!(e.promo || st.promo) || (e.promo || st.promo) === m.promo);
  const statusOf = (s, m) => safe(() => Chess.status(Chess.apply(s, m)));
  function hintMove(st) { // a legal move to point at, or null
    const s = positions[positions.length - 1], legal = safe(() => Chess.legal(s)) || [], ex = st.expect || [];
    for (const e of ex) { const m = legal.find((x) => sameMove(st, e, x)); if (m) return m; }
    if (st.type === 'mate1' && !ex.length) return legal.find((m) => statusOf(s, m) === 'checkmate') || null;
    if (st.accept === 'check') return legal.find((m) => { const k = statusOf(s, m); return k === 'check' || k === 'checkmate'; }) || null;
    return null;
  }
  function lessonHint() {
    const st = L.step; if (!st) return;
    if (L.done && st.type !== 'show') return; // keep the success caption
    L.hints++;
    const b = $('lpHint'); if (b) b.classList.remove('pulse');
    const ev = lessonEv(st.hint, 'hint'); if (ev) show(ev, { keepHL: true }); // no hint text: keep the current caption, only highlight
    if (L.done) return;
    if (st.type === 'tap') { const nm = (st.tap || []).find((x) => !L.tapped.has(x)); if (nm) setT({ squares: [sqIdx(nm)] }); return; }
    const m = hintMove(st);
    if (m) setT({ squares: [m.from], arrows: L.hints >= 2 ? [{ from: m.from, to: m.to, kind: 'best' }] : [] });
  }
  function lessonClick(i) {
    const st = L.step; if (!st) return;
    if (st.type === 'show') { shake(); return; }
    if (L.done) return; // a finished step ignores taps without cancelling its auto-advance
    cancelAuto();
    if (st.type === 'tap') {
      const nm = FILES[i & 7] + (8 - (i >> 3));
      if (!(st.tap || []).includes(nm)) return wrongFeedback(i);
      if (L.tapped.has(nm)) return;
      L.tapped.add(nm); P.tapped = [...L.tapped].map(sqIdx); sfx('pick'); L.bad = false;
      if (L.tapped.size >= tapN(st)) { stepSuccess(); } else { renderRunner(); drawOverlay(); }
      return;
    }
    if (!atLatest()) { view = positions.length - 1; }
    const s = cur(), mv = legalNow.filter((m) => m.from === selected && m.to === i);
    if (mv.length) return mv[0].promo ? askPromo(mv) : lessonMove(mv[0]);
    const p = s.board[i], was = selected;
    if (was !== -1 && i !== was && !(p && p[0] === s.turn)) { lessonIllegal(s, was, i); selected = -1; render(); return; }
    selected = p && p[0] === s.turn ? i : -1;
    if (selected !== -1 && selected !== was) sfx('pick');
    render();
  }
  function lessonMove(m) {
    const st = L.step; if (!st) return;
    if (st.type === 'show' || st.type === 'tap') { shake(); return; }
    if (L.done) return;
    if (!atLatest()) view = positions.length - 1;
    const s = cur(), legal = safe(() => Chess.legal(s)) || [];
    if (!m || !legal.some((x) => x.from === m.from && x.to === m.to && x.promo === m.promo)) { selected = -1; render(); return; } // stale pick (e.g. promotion chosen after Reset/Next)
    const next = Chess.apply(s, m), stt = Chess.status(next);
    const ok = (st.expect || []).some((e) => sameMove(st, e, m)) || (st.type === 'mate1' && stt === 'checkmate') || (st.accept === 'check' && (stt === 'check' || stt === 'checkmate'));
    if (!ok) {
      selected = -1; render();
      const wp = st.type === 'move' && st.wrong_piece && m.promo && (st.expect || []).some((e) => toIdx(e.from) === m.from && toIdx(e.to) === m.to && e.promo && e.promo !== m.promo) ? lessonEv(st.wrong_piece, 'wrong_piece', null, null, 'warn') : null;
      if (wp) { L.wrong++; shake(); flash(m.to); show(wp, { keepHL: true }); pulseHint(); L.bad = true; syncBanner(); } else wrongFeedback(m.to);
      return;
    }
    const cap = s.board[m.to] || m.flag === 'ep', txt = san(m, s, legal);
    positions.push(next); moves.push(m); sans.push(txt); evals.push(0); view = positions.length - 1; selected = -1; legalNow = Chess.legal(next);
    sfx(stt === 'checkmate' ? 'win' : stt === 'check' ? 'check' : m.promo ? 'promote' : m.flag === 'castleK' || m.flag === 'castleQ' ? 'castle' : cap ? 'capture' : 'move');
    render(); stepSuccess();
  }

  // ---------- init ----------
  function buildDom() {
    const b = $('board');
    if (b && !$('boardWrap')) { const w = document.createElement('div'); w.id = 'boardWrap'; b.parentNode.insertBefore(w, b); w.appendChild(b); }
    if ($('boardWrap') && !$('overlay')) { const o = document.createElement('div'); o.id = 'overlay'; $('boardWrap').appendChild(o); }
    if (!$('cmodal')) { const m = document.createElement('div'); m.id = 'cmodal'; document.body.appendChild(m); m.onclick = (e) => { if (e.target === m) closeSetup(); }; }
    document.addEventListener('keydown', (e) => { const m = $('cmodal'); if (!m.classList.contains('open')) return; if (COACH_PAGE) return; if (e.key === 'Escape') closeSetup(); else if (!COACH_PAGE && window.trapTab) trapTab(m, e); });
    document.addEventListener('pointerdown', () => audio.resumeBlocked(), true);
    window.addEventListener('storage', (e) => { if (e.key === LSP && L.active && !L.lesson && L.data) showMenu(); }); // progress changed in another tab
    if (!PG) { const nav = $('navCoach'); if (nav) nav.onclick = () => openSetup(false); const nl = $('navLearn'); if (nl) nl.onclick = goLearn; } // real pages: these are links
    if ($('panel') && !$('learnBar')) { const lb = document.createElement('div'); lb.id = 'learnBar'; $('panel').appendChild(lb); }
    buildBar();
  }
  async function init() {
    loadSettings(); buildDom(); inited = true;
    audio.setVolume(S.volume, S.muted);
    const tasks = [audio.loadManifest(),
      loadJSON('coach/coaches.json', EMB('coaches')).then((j) => { cfg = j; }).catch(() => {}),
      (window.Coach ? Promise.resolve().then(() => Coach.load('coach/')).then(() => { coachLoaded = true; }).catch(() => {}) : Promise.resolve())];
    await Promise.all(tasks);
    ready = true; drawOverlay();
    if (!cfg) { const b = $('coachBox'); if (b) b.style.display = 'none'; const n = $('navCoach'); if (n) n.style.display = 'none'; return; }
    if (!cfg.coaches.some((c) => c.id === S.coach)) S.coach = cfg.coaches[0].id;
    renderBubble();
    if (COACH_PAGE) { snap = Object.assign({}, S); renderSetup(); return; } // Settings: the picker is part of the page
    if (LEARN_PAGE) {
      if (!S.setup) { S.level = 'learn'; S.off = false; openSetup(true); } else goLearn(); // learn.html opens the lesson path directly
      const want = new URLSearchParams(location.search).get('lesson'); // learn.html?lesson=fork jumps into a lesson (Review / Puzzles deep links)
      if (want && S.setup) loadLessons().then(() => { if (L.active && allLessons().some((l) => l.id === want && !l.hidden)) startLesson(want); });
      return;
    }
    if (!S.setup) { if (document.body.dataset.page !== 'analyze' && !silent()) openSetup(true); } // the analysis board opens straight to its own start menu (coach choice stays in Settings)
    else if (!S.off) { if (S.level === 'learn' && !PG && (typeof page === 'undefined' || page === 'game')) enterLessons(); greet(); } // on reload the app lands on Home: don't start lessons on a hidden page
  }

  window.CoachUI = {
    init, attempt, onMove, onIllegal, onBlocked, onSelect, onTakeback, onPromoOpen, onNewGame, beforeNewGame, afterRender, touch,
    // post-game review hook: the active coach says a review.* line (caption + audio if a clip exists). Returns false when no coach is active.
    reviewSay: (id, params) => { if (L.active || !hasCoach()) return false; const ev = say(id, params); if (!ev || (ev.data && ev.data.missingLine)) return false; show(ev); return true; },
    savedGame: () => L.saved, leaveLessons: () => { if (L.active) exitLessons(true); },
    lessonActive, lessonClick, openSetup, closeSetup, bidi, audio,
    _state: () => ({ S, G, L, ST, T, P, cfg, ready, coachLoaded }),
  };
})();
