// Offline puzzles mode. Uses the repo engine (global Chess) for legality; data in puzzles-data.json (FEN + UCI line,
// solver moves at even indexes, opponent replies at odd indexes). Progress lives in localStorage ('chessPuzzlesV1', extra
// meta in 'chessPuzzleMetaV1' via puzzles-progress.js, preferences in 'chessPuzzlePrefs').
// Modes: practice (theme filter + difficulty), daily (one deterministic puzzle per date), rush (3 min, 3 strikes),
// mistakes (served from 'chessMissedTactics' written by game review). Explanations: puzzles-why.js.
(function () {
  'use strict';
  const KEY = 'chessPuzzlesV1', PREF = 'chessPuzzlePrefs', MISSED = 'chessMissedTactics';
  const HEIGHT = { K: 399, Q: 387, R: 331, B: 360, N: 330, P: 266 }; // same per-piece scale as app.js
  const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const $ = (id) => document.getElementById(id);
  const boardEl = $('pzBoard'), msgEl = $('pzMsg'), svgEl = $('pzArrows');
  const Prog = () => window.PZProg || { addXP() {}, noteSolve() {}, noteDaily() { return 1; }, noteRush() { return false; }, dailyStreak() { return 0; }, dailyDone() { return false; }, info() { return { level: 1 }; }, toast() {}, confetti() {}, sound() {}, openSheet() {}, reduced() { return false; } };
  const UI = () => window.PZUI;
  const WHY = () => window.PZWhy;

  // ---------- storage (every access guarded: private mode / blocked storage must not break the page) ----------
  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    if (!d || d.v !== 1) d = { v: 1, rating: 1000, streak: 0, best: 0, played: 0, done: {}, cur: null };
    d.done = d.done || {};
    return d;
  }
  let prog = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prog)); } catch (e) { /* ignore */ } };
  const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch (e) { return {}; } };
  const setPref = (k, v) => { const p = prefs(); p[k] = v; try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { /* ignore */ } };

  // ---------- helpers ----------
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const sqIdx = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  const uciOf = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  const find = (s, u) => Chess.legal(s).find((m) => uciOf(m) === u);
  const say = (t, k) => { msgEl.textContent = t; msgEl.className = 'pz-msg' + (k ? ' ' + k : ''); };
  const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60); };

  // ---------- themes ----------
  const LABELS = { mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', backRankMate: 'Back rank', smotheredMate: 'Smothered mate',
    endgame: 'Endgame', middlegame: 'Middlegame', opening: 'Opening', hangingPiece: 'Hanging piece', discoveredAttack: 'Discovered attack', sacrifice: 'Sacrifice', deflection: 'Deflection', attraction: 'Attraction', trappedPiece: 'Trapped piece',
    xRayAttack: 'X-ray', quietMove: 'Quiet move', promotion: 'Promotion', advancedPawn: 'Advanced pawn', doubleCheck: 'Double check', exposedKing: 'Exposed king', kingsideAttack: 'Kingside attack', queensideAttack: 'Queenside attack',
    clearance: 'Clearance', interference: 'Interference', capturingDefender: 'Capture the defender', defensiveMove: 'Defensive move', intermezzo: 'Intermezzo', rookEndgame: 'Rook endgame', pawnEndgame: 'Pawn endgame',
    bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame', queenEndgame: 'Queen endgame', zugzwang: 'Zugzwang', yourMistake: 'Your mistakes', arabianMate: 'Arabian mate', anastasiaMate: "Anastasia's mate",
    bodenMate: "Boden's mate", hookMate: 'Hook mate', dovetailMate: 'Dovetail mate', doubleBishopMate: 'Double bishop mate', enPassant: 'En passant', castling: 'Castling', underPromotion: 'Underpromotion', attackingF2F7: 'Attacking f2/f7', coercion: 'Coercion' };
  const META = new Set(['short', 'long', 'veryLong', 'oneMove', 'mate', 'crushing', 'advantage', 'equality', 'master', 'masterVsMaster', 'superGM']);
  const MATEN = /^mateIn\d$/;
  const humanize = (s) => String(s).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
  const tagLabel = (t) => LABELS[t] || humanize(t);
  function tagsOf(p) {
    if (p._tags) return p._tags;
    let t = Array.isArray(p.themes) ? p.themes.slice() : [];
    const mm = /^Mate in (\d)$/.exec(p.theme || '');
    if (mm && !t.includes('mateIn' + mm[1])) t.push('mateIn' + mm[1]);
    if (!t.length && p.theme) t.push(String(p.theme).replace(/[^A-Za-z0-9 ]/g, '').split(' ').map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join(''));
    return (p._tags = t);
  }
  function labelOf(p) {
    if (p.theme) return p.theme;
    const t = tagsOf(p).filter((x) => !META.has(x)); return t.length ? tagLabel(t[0]) : 'Puzzle';
  }

  // ---------- state ----------
  let puzzles = [], P = null, S = null, idx = 0, flip = false, sel = -1, last = null, pv = null;
  let lastGood = false, busy = false, failed = false, hinted = 0, over = false, timers = [];
  let mode = 'practice', filterTag = prefs().filter || 'all', diff = prefs().diff || 'adaptive';
  let rush = null; // {end, score, strikes, used:Set, tick}
  const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

  function missedList() {
    let a = []; try { a = JSON.parse(localStorage.getItem(MISSED) || '[]'); } catch (e) { a = []; }
    if (!Array.isArray(a)) return [];
    return a.filter((x) => x && typeof x.fen === 'string' && typeof x.best === 'string').map((x, i) => {
      let ok = true; try { const s = Chess.fromFEN(x.fen); ok = !!find(s, x.best); } catch (e) { ok = false; }
      return ok ? { id: 'm' + (x.ts || i) + '_' + i, fen: x.fen, moves: [x.best], goal: 'win', rating: Math.round(prog.rating), theme: 'Your mistake', themes: ['yourMistake'], mistake: true } : null;
    }).filter(Boolean);
  }

  // ---------- board ----------
  const dcol = (sq) => (flip ? 7 - (sq & 7) : sq & 7), drow = (sq) => (flip ? 7 - (sq >> 3) : sq >> 3);
  const COLS = ['#f0a020', '#4aa3ff', '#e0443e', '#81b64c'];
  function drawArrows(list) {
    if (!svgEl) return;
    let h = '';
    (list || []).forEach((a, i) => {
      const x1 = (dcol(a[0]) + .5) * 10, y1 = (drow(a[0]) + .5) * 10, x2 = (dcol(a[1]) + .5) * 10, y2 = (drow(a[1]) + .5) * 10;
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, c = COLS[i % COLS.length];
      const hl = 3.4, ex = x2 - ux * hl, ey = y2 - uy * hl, px = -uy * 1.9, py = ux * 1.9;
      h += `<g opacity=".88"><line x1="${x1 + ux * 1.2}" y1="${y1 + uy * 1.2}" x2="${ex}" y2="${ey}" stroke="${c}" stroke-width="1.5" stroke-linecap="round"/><polygon points="${x2},${y2} ${ex + px},${ey + py} ${ex - px},${ey - py}" fill="${c}"/></g>`;
    });
    svgEl.innerHTML = h;
  }
  function draw(extra) {
    extra = extra || {};
    const V = pv || { S, last }, st = V.S, lm = V.last;
    const tg = pv ? [] : targets(), tset = new Set(tg.map((m) => m.to));
    const chk = st && Chess.inCheck(st) ? Chess.kingSq(st.board, st.turn) : -1;
    const hl = new Set(pv ? pv.hl || [] : []);
    let h = '';
    for (let v = 0; v < 64; v++) {
      const sq = flip ? 63 - v : v, r = sq >> 3, c = sq & 7, p = st.board[sq];
      const cls = ['pz-sq', (r + c) % 2 ? 'd' : 'l'];
      if (lm && (sq === lm.from || sq === lm.to)) cls.push('last');
      if (!pv && sq === sel) cls.push('sel');
      if (tset.has(sq)) cls.push('can'); if (tset.has(sq) && p) cls.push('cap');
      if (sq === chk) cls.push('chk');
      if (hl.has(sq)) cls.push('hl');
      if (extra.hint && extra.hint.includes(sq)) cls.push('hint');
      if (extra.bad === sq) cls.push('bad');
      const rank = (v & 7) === 0 ? `<i class="pz-co r">${8 - (flip ? 7 - (v >> 3) : v >> 3)}</i>` : '';
      const file = (v >> 3) === 7 ? `<i class="pz-co f">${'abcdefgh'[flip ? 7 - (v & 7) : v & 7]}</i>` : '';
      h += `<div class="${cls.join(' ')}" data-sq="${sq}" role="gridcell" aria-label="${sqName(sq)}${p ? ' ' + (p[0] === 'w' ? 'white ' : 'black ') + NAMES[p[1]] : ''}">${rank}${file}` +
        (p ? `<img src="pieces/${p[0] === 'w' ? 'white' : 'black'}_${NAMES[p[1]]}.png" alt="" draggable="false" style="height:${(HEIGHT[p[1]] / 400 * 88).toFixed(1)}%">` : '') + '</div>';
    }
    boardEl.innerHTML = h;
    drawArrows(pv ? pv.arrows : extra.arrows);
  }
  function targets() {
    if (sel < 0 || !S) return [];
    return Chess.legal(S).filter((m) => m.from === sel);
  }
  // slide the piece now standing on m.to in from m.from (call right after draw)
  function slide(m, ms) {
    if (!m || Prog().reduced() || !boardEl.clientWidth) return;
    const el = boardEl.querySelector(`.pz-sq[data-sq="${m.to}"] img`); if (!el || !el.animate) return;
    const q = boardEl.clientWidth / 8, dx = (dcol(m.from) - dcol(m.to)) * q, dy = (drow(m.from) - drow(m.to)) * q;
    el.animate([{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`, zIndex: 5 }, { transform: 'translate(-50%,-50%)', zIndex: 5 }], { duration: ms || 280, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  function preview(o) { pv = o; draw(); if (o && o.anim) slide(o.anim, 300); }
  function endPreview() { pv = null; draw(); }

  // ---------- rating / stats ----------
  function paintStats() {
    $('pzRating').textContent = Math.round(prog.rating);
    $('pzStreak').textContent = prog.streak;
    $('pzStreak').closest('.pz-streakbox').classList.toggle('hot', prog.streak >= 3);
    const n = puzzles.filter((p) => prog.done[p.id] === 1).length;
    $('pzSolved').textContent = n + '/' + puzzles.length;
    const L = Prog().info(); $('pzLevel').textContent = L.level;
    const ds = Prog().dailyStreak(); $('pzDailyFlame').textContent = ds ? '🔥' + ds : '';
    $('pzTabDaily').classList.toggle('done', !!Prog().dailyDone());
  }
  // Elo-style estimate; score 1 = clean win, less with hints, 0 = miss. Applied once per puzzle attempt.
  function rate(score) {
    const ex = 1 / (1 + Math.pow(10, (P.rating - prog.rating) / 400)), k = prog.played < 20 ? 48 : 28;
    prog.rating = Math.max(400, Math.min(2800, prog.rating + k * (score - ex)));
    prog.played++;
    if (score >= 0.5) { prog.streak++; prog.best = Math.max(prog.best, prog.streak); } else prog.streak = 0;
  }
  const scoreNow = () => (failed ? 0 : [1, .85, .7, .5][Math.min(3, hinted)]);
  function settle(score) {
    if (P.mistake || mode === 'rush') { return; }
    if (!P.counted) {
      P.counted = true; rate(score);
      if (score >= 0.5) { // XP + achievements once per attempt
        const xp = Math.max(3, Math.round((8 + P.rating / 100) * score)) + (mode === 'daily' ? 25 : 0);
        P.xp = xp; Prog().addXP(xp);
        Prog().noteSolve({ tags: tagsOf(P), clean: score >= 0.99, streak: prog.streak });
      }
    }
    if (score >= 0.7) prog.done[P.id] = 1; else if (prog.done[P.id] !== 1) prog.done[P.id] = 0;
    save(); paintStats();
  }

  // ---------- puzzle flow ----------
  function setButtons() {
    $('pzRetry').hidden = !failed || over || mode === 'rush';
    $('pzHint').disabled = over || busy || hinted >= 3 || mode === 'rush';
    $('pzHint').textContent = hinted ? 'Hint ' + hinted + '/3' : 'Hint';
    $('pzSol').disabled = over || busy;
    $('pzSol').textContent = mode === 'rush' ? 'Skip' : 'Solution';
    document.body.dataset.mode = mode;
  }
  function start(p) {
    clearTimers();
    P = { ...p, counted: false, r0: prog.rating }; S = Chess.fromFEN(P.fen); idx = 0; sel = -1; last = null; pv = null; busy = false; failed = false; hinted = 0; over = false;
    flip = S.turn === 'b'; // solver always plays from the bottom
    if (mode === 'practice' && !P.mistake) { prog.cur = P.id; save(); }
    if (mode !== 'rush') { $('pzTheme').textContent = labelOf(P); $('pzPrating').textContent = P.mistake ? 'From your games' : 'Puzzle rating ' + P.rating; }
    paintStats(); setButtons();
    // show what the opponent just played: the piece slides in
    let lm = null;
    if (P.lastMove && /^[a-h][1-8][a-h][1-8]/.test(P.lastMove)) lm = { from: sqIdx(P.lastMove.slice(0, 2)), to: sqIdx(P.lastMove.slice(2, 4)) };
    last = lm; draw();
    if (lm && S.board[lm.to]) { busy = true; later(() => { busy = false; setButtons(); }, 480); slide(lm, 420); Prog().sound(S.board[lm.to] ? 'move' : 'move'); }
    say((S.turn === 'w' ? 'White' : 'Black') + ' to move. ' + (P.goal === 'mate' ? 'Find the checkmate.' : 'Find the best move and win material.'));
  }

  // ---------- picking ----------
  function pool() {
    if (filterTag === 'mistakes') return missedList();
    if (filterTag === 'all') return puzzles;
    return puzzles.filter((p) => tagsOf(p).includes(filterTag));
  }
  const DOFF = { easy: -250, medium: 0, hard: 250, adaptive: 0 };
  function nearest(src, target, n, avoid) {
    const sorted = src.filter((p) => !avoid || !avoid(p)).sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
    return sorted[Math.floor(Math.random() * Math.min(n, sorted.length))];
  }
  function pick() {
    let src = pool(); if (!src.length) { filterTag = 'all'; src = puzzles; }
    const cand = src.filter((p) => p.id !== (P && P.id));
    const fresh = cand.filter((p) => prog.done[p.id] === undefined);
    const use = fresh.length ? fresh : cand.length ? cand : src;
    return nearest(use, prog.rating + (DOFF[diff] || 0), 5);
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function dailyPuzzle() {
    const base = puzzles.filter((p) => p.rating >= 900 && p.rating <= 1700);
    const src = (base.length > 20 ? base : puzzles).slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    return src[hash('chess-daily-' + Prog().dkey()) % src.length];
  }

  // ---------- completion banner ----------
  const doneEl = $('pzDone');
  function showDone(solved) {
    lastGood = solved;
    const delta = Math.round(prog.rating - P.r0);
    doneEl.classList.toggle('miss', !solved);
    $('pzDoneIcon').textContent = solved ? '✓' : '★';
    $('pzDoneTitle').textContent = solved ? 'Puzzle solved!' : (P.shown ? 'Solution shown' : 'Puzzle complete');
    $('pzDoneSub').textContent = solved
      ? (P.goal === 'mate' ? 'Checkmate! Nicely found.' : 'You found the winning line.')
      : 'This one counts as a miss. See why it works, replay it, or try it again.';
    $('pzDRating').textContent = Math.round(prog.rating);
    const d = $('pzDDelta'); d.textContent = (delta > 0 ? '+' : '') + delta;
    d.className = delta > 0 ? 'up' : delta < 0 ? 'down' : '';
    $('pzDStreak').textContent = prog.streak;
    const xp = $('pzDXp'); xp.textContent = P.xp ? '+' + P.xp + ' XP' : ''; xp.hidden = !P.xp;
    const ds = mode === 'daily' && Prog().dailyStreak(); const df = $('pzDDaily'); df.textContent = ds ? '🔥 Daily streak: ' + ds + (ds === 1 ? ' day' : ' days') : ''; df.hidden = !ds;
    $('pzDNext').textContent = mode === 'daily' ? 'Back to practice' : 'Next puzzle';
    $('pzDWhy').hidden = !(WHY() && P.moves.length);
    UI().open(doneEl, $('pzNext'));
    $('pzDNext').focus();
  }
  const hideDone = (restore) => { UI().close(doneEl, restore); };
  function showResult() { if (P && over) showDone(lastGood); }
  function replay() { // show the whole line from the start position, then bring the banner back
    hideDone(false); clearTimers();
    const solved = !failed; let i = 0;
    S = Chess.fromFEN(P.fen); sel = -1; last = null; pv = null; busy = true; setButtons(); draw(); say('Replay:');
    const step = () => {
      if (i >= P.moves.length) { busy = false; setButtons(); showDone(solved); return; }
      const m = find(S, P.moves[i]); if (!m) { busy = false; setButtons(); showDone(solved); return; }
      S = Chess.apply(S, m); last = m; i++; draw(); slide(m); Prog().sound('move'); later(step, 800);
    };
    later(step, 500);
  }
  function again() { hideDone(false); const p = P; start(p); P.counted = true; delete P.shown; } // retry never re-rates

  function finish() {
    over = true; busy = false; setButtons();
    if (mode === 'rush') { rushSolved(); return; }
    const sc = scoreNow(), good = sc >= 0.5;
    settle(sc);
    if (good && mode === 'daily' && !Prog().dailyDone()) { Prog().noteDaily(); Prog().addXP(0); paintStats(); }
    say(!good ? 'Puzzle complete. Counted as a miss, try the next one.' : 'Correct! Puzzle solved. Rating ' + Math.round(prog.rating) + ', streak ' + prog.streak + '.', good ? 'ok' : '');
    if (good) { Prog().sound('win'); Prog().confetti(); } else Prog().sound('lose');
    const mine = P;
    later(() => {
      showDone(good);
      const auto = prefs().auto !== false && WHY() && P.moves.length && (good || mine.shown);
      if (auto) later(() => { if (P === mine && !doneEl.hidden && over) { hideDone(false); WHY().open(P, { auto: true, opener: $('pzNext') }); } }, 1500);
    }, 650);
  }

  function playOpp() {
    busy = true; setButtons();
    later(() => {
      const m = find(S, P.moves[idx]);
      if (!m) { finish(); return; }
      S = Chess.apply(S, m); last = m; idx++; busy = false; draw(); slide(m); setButtons();
      Prog().sound(Chess.inCheck(S) ? 'check' : 'move');
      say('Your move.');
    }, 450);
  }
  function isCorrect(m) {
    const u = uciOf(m);
    if (u === P.moves[idx]) return true;
    // any checkmating move is accepted on the final move of a mating puzzle
    return P.goal === 'mate' && idx === P.moves.length - 1 && Chess.status(Chess.apply(S, m)) === 'checkmate';
  }
  function tryMove(from, to) {
    const ms = Chess.legal(S).filter((m) => m.from === from && m.to === to);
    if (!ms.length) return false;
    const want = P.moves[idx];
    const m = ms.find((x) => uciOf(x) === want) || ms.find((x) => !x.promo || x.promo === 'Q') || ms[0];
    sel = -1;
    if (WHY()) WHY().prime(); // iOS: unlock speech inside the user's tap
    if (isCorrect(m)) {
      const cap = !!S.board[m.to];
      S = Chess.apply(S, m); last = m; idx++; draw();
      Prog().sound(Chess.inCheck(S) ? 'check' : cap ? 'capture' : 'move');
      if (idx >= P.moves.length) finish();
      else { say('Good move.', 'ok'); playOpp(); }
    } else {
      failed = true;
      if (mode === 'rush') { draw({ bad: to }); shake(); rushStrike(); return true; }
      if (!P.counted) settle(0); // rating/streak penalty immediately; solve flag stays 0
      draw({ bad: to }); shake();
      Prog().sound('lose');
      say(`${sqName(from)}-${sqName(to)} is not it. Try again, ask for a hint, or show the solution.`, 'bad');
      setButtons();
    }
    return true;
  }
  function shake() {
    boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake');
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ }
  }
  function onTap(e) {
    const el = e.target.closest('.pz-sq'); if (!el || !P || busy || over || pv) return;
    const sq = +el.dataset.sq, p = S.board[sq];
    if (sel >= 0 && sel !== sq && tryMove(sel, sq)) return;
    if (p && p[0] === S.turn) { if (sel !== sq) Prog().sound('pick'); sel = sel === sq ? -1 : sq; } else sel = -1;
    draw();
  }
  // three hint levels: which piece -> where it goes -> arrow (each costs a bit of rating)
  function hint() {
    if (!P || over || busy || hinted >= 3 || mode === 'rush') return;
    const u = P.moves[idx], from = sqIdx(u.slice(0, 2)), to = sqIdx(u.slice(2, 4));
    hinted++; sel = -1;
    if (hinted === 1) { draw({ hint: [from] }); say('Hint 1: move the highlighted ' + NAMES[S.board[from][1]] + '.'); }
    else if (hinted === 2) { draw({ hint: [from, to] }); say('Hint 2: it goes to the second highlighted square.'); }
    else { draw({ hint: [from, to], arrows: [[from, to]] }); say('Hint 3: play the move shown by the arrow. This will cost some rating.'); }
    setButtons();
  }
  function solution() {
    if (!P || over || busy) return;
    if (mode === 'rush') { failed = true; rushStrike(); return; }
    failed = true; P.shown = true; sel = -1; if (!P.counted) settle(0);
    if (WHY()) WHY().prime();
    busy = true; setButtons(); say('Solution:');
    const step = () => {
      if (idx >= P.moves.length) { over = true; busy = false; setButtons(); say('That was the solution. Next puzzle when ready.'); Prog().sound('lose'); later(() => { showDone(false); if (prefs().auto !== false && WHY() && P.moves.length) { const mine = P; later(() => { if (P === mine && !doneEl.hidden) { hideDone(false); WHY().open(P, { auto: true, opener: $('pzNext') }); } }, 1500); } }, 600); return; }
      const m = find(S, P.moves[idx]); if (!m) { over = true; busy = false; setButtons(); return; }
      S = Chess.apply(S, m); last = m; idx++; draw(); slide(m); Prog().sound('move'); later(step, 800);
    };
    step();
  }
  function retry() {
    if (!P || over || busy) return;
    sel = -1; draw(); say('Your move.');
  }

  // ---------- Puzzle Rush ----------
  const RUSH_MS = 180000;
  function paintRush() {
    if (!rush) return;
    $('pzTheme').textContent = 'Rush ' + mmss(rush.end - Date.now());
    $('pzPrating').innerHTML = 'Score <b>' + rush.score + '</b> <span class="strikes" role="img" aria-label="' + rush.strikes + ' of 3 strikes">' + [0, 1, 2].map((i) => (i < rush.strikes ? '<i class="x on">✕</i>' : '<i class="x">✕</i>')).join('') + '</span>';
  }
  function rushNext() {
    if (!rush) return;
    const used = rush.used, target = prog.rating - 350 + rush.score * 55;
    const p = nearest(puzzles, target, 6, (q) => used.has(q.id)) || nearest(puzzles, target, 6);
    used.add(p.id); start(p); paintRush();
    say((S.turn === 'w' ? 'White' : 'Black') + ' to move. Be quick!');
  }
  function rushStart(opener) {
    leaveRush(); mode = 'rush'; hideDone(false);
    rush = { end: Date.now() + RUSH_MS, score: 0, strikes: 0, used: new Set(), tick: 0 };
    rush.tick = setInterval(() => { if (Date.now() >= rush.end) rushEnd(); else paintRush(); }, 250);
    setModeUI(); rushNext();
  }
  function rushSolved() {
    rush.score++; Prog().addXP(3); Prog().sound('win'); paintRush();
    say('Correct! +1', 'ok'); later(rushNext, 500);
  }
  function rushStrike() {
    rush.strikes++; Prog().sound('lose'); paintRush(); setButtons();
    say(rush.strikes >= 3 ? 'Third strike!' : 'Strike ' + rush.strikes + ' of 3', 'bad'); busy = true;
    if (rush.strikes >= 3) later(rushEnd, 700); else later(rushNext, 800);
  }
  function rushEnd() {
    if (!rush) return;
    clearInterval(rush.tick); const r = rush; rush = null; clearTimers(); over = true; busy = true; setButtons();
    const nb = Prog().noteRush(r.score);
    $('pzRScore').textContent = r.score; $('pzRBest').textContent = Prog().data().rush.best;
    $('pzRTitle').textContent = nb && r.score > 0 ? 'New best!' : 'Rush over';
    $('pzRSub').textContent = r.strikes >= 3 ? 'Three strikes. You solved ' + r.score + '.' : 'Time is up. You solved ' + r.score + '.';
    if (nb && r.score > 0) { Prog().confetti(); Prog().sound('win'); } else Prog().sound('lose');
    UI().open($('pzRush'), $('pzTabRush'));
  }
  function leaveRush() { if (rush) { clearInterval(rush.tick); rush = null; } }

  // ---------- modes / filter sheet ----------
  function setModeUI() {
    [['practice', 'pzTabPractice'], ['daily', 'pzTabDaily'], ['rush', 'pzTabRush']].forEach(([k, id]) => $(id).setAttribute('aria-pressed', mode === k ? 'true' : 'false'));
    document.body.dataset.mode = mode;
  }
  function goPractice() { leaveRush(); mode = 'practice'; setModeUI(); hideDone(false); if (puzzles.length) start(pick()); }
  function goDaily() { leaveRush(); mode = 'daily'; setModeUI(); hideDone(false); if (puzzles.length) start(dailyPuzzle()); }
  const next = () => {
    if (mode === 'rush') return;
    if (!doneEl.hidden) hideDone(false);
    if (WHY() && WHY().isOpen()) WHY().close(false);
    if (mode === 'daily') mode = 'practice', setModeUI();
    if (puzzles.length) start(pick());
  };

  function counts() {
    const c = {}; puzzles.forEach((p) => tagsOf(p).forEach((t) => { if (!META.has(t)) c[t] = (c[t] || 0) + 1; }));
    return c;
  }
  function renderFilter() {
    const c = counts(), el = $('pzFilter').querySelector('.pz-sbody');
    const mates = Object.keys(c).filter((t) => MATEN.test(t)).sort();
    const rest = Object.keys(c).filter((t) => !MATEN.test(t) && c[t] >= 8).sort((a, b) => c[b] - c[a]).slice(0, 16);
    const mi = missedList().length;
    const chip = (k, label, n) => `<button type="button" class="pz-chip" data-tag="${k}" aria-pressed="${filterTag === k}">${label}${n != null ? ' <small>' + n + '</small>' : ''}</button>`;
    const seg = (k, l) => `<button type="button" class="pz-seg" data-diff="${k}" aria-pressed="${diff === k}">${l}</button>`;
    const pr = prefs(), lang = pr.lang === 'ur' ? 'ur' : 'en';
    el.innerHTML = '<div class="pz-whyhead"><h2 id="pzFilterT">Filter &amp; options</h2><button type="button" class="pz-x" data-close aria-label="Close">✕</button></div>' +
      '<h3>Difficulty</h3><div class="pz-segs" role="group" aria-label="Difficulty">' + seg('easy', 'Easy') + seg('medium', 'Medium') + seg('hard', 'Hard') + seg('adaptive', 'Adaptive') + '</div>' +
      '<h3>Theme</h3><div class="pz-chips" role="group" aria-label="Theme">' + chip('all', 'All', puzzles.length) + mates.map((t) => chip(t, tagLabel(t), c[t])).join('') + (mi ? chip('mistakes', 'Your mistakes', mi) : '') + rest.map((t) => chip(t, tagLabel(t), c[t])).join('') + '</div>' +
      '<h3>Options</h3><div class="pz-opts">' +
      `<button type="button" class="pz-opt" id="pzOptAuto" aria-pressed="${pr.auto !== false}"><span>Auto-explain after a puzzle</span><i></i></button>` +
      `<button type="button" class="pz-opt" id="pzOptLang" aria-pressed="${lang === 'ur'}"><span>Explanation language: ${lang === 'ur' ? 'اردو' : 'English'}</span><i></i></button>` +
      `<button type="button" class="pz-opt" id="pzOptSfx" aria-pressed="${!(typeof window.getMuted === 'function' && window.getMuted())}"><span>Sound effects</span><i></i></button></div>`;
  }
  function openFilter(opener) { renderFilter(); UI().open($('pzFilter'), opener); }

  boardEl.addEventListener('click', onTap);
  $('pzHint').addEventListener('click', hint);
  $('pzSol').addEventListener('click', solution);
  $('pzRetry').addEventListener('click', retry);
  $('pzNext').addEventListener('click', next);
  $('pzDNext').addEventListener('click', next);
  $('pzDReplay').addEventListener('click', replay);
  $('pzDAgain').addEventListener('click', again);
  $('pzDWhy').addEventListener('click', () => { hideDone(false); if (WHY()) WHY().open(P, { opener: $('pzNext') }); });
  doneEl.addEventListener('pz-dismiss', () => hideDone());
  doneEl.addEventListener('click', (e) => { if (e.target === doneEl) hideDone(); }); // tap outside = look at the board
  $('pzTabPractice').addEventListener('click', goPractice);
  $('pzTabDaily').addEventListener('click', goDaily);
  $('pzTabRush').addEventListener('click', (e) => rushStart(e.currentTarget));
  $('pzTabFilter').addEventListener('click', (e) => openFilter(e.currentTarget));
  $('pzLevelBtn').addEventListener('click', (e) => Prog().openSheet(e.currentTarget));
  $('pzRAgain').addEventListener('click', () => { UI().close($('pzRush'), false); rushStart(); });
  $('pzRExit').addEventListener('click', () => { UI().close($('pzRush'), false); goPractice(); });
  $('pzRush').addEventListener('pz-dismiss', () => { UI().close($('pzRush'), false); goPractice(); });
  const fs = $('pzFilter');
  fs.addEventListener('pz-dismiss', () => UI().close(fs));
  fs.addEventListener('click', (e) => {
    if (e.target === fs || e.target.closest('[data-close]')) { UI().close(fs); return; }
    const chip = e.target.closest('[data-tag]'), sg = e.target.closest('[data-diff]'), o = e.target.closest('.pz-opt');
    if (chip) { filterTag = chip.dataset.tag; setPref('filter', filterTag); UI().close(fs, false); if (mode !== 'practice') { mode = 'practice'; setModeUI(); } leaveRush(); start(pick()); $('pzTabFilter').focus(); }
    else if (sg) { diff = sg.dataset.diff; setPref('diff', diff); renderFilter(); fs.querySelector('[data-diff="' + diff + '"]').focus(); }
    else if (o) {
      if (o.id === 'pzOptAuto') setPref('auto', !(prefs().auto !== false));
      else if (o.id === 'pzOptLang') setPref('lang', prefs().lang === 'ur' ? 'en' : 'ur');
      else if (o.id === 'pzOptSfx' && typeof window.setMuted === 'function') window.setMuted(!(typeof window.getMuted === 'function' && window.getMuted()));
      renderFilter(); const n = $(o.id); if (n) n.focus();
    }
  });
  $('pzProg').addEventListener('keydown', () => {});

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = e.target, inField = tg && /^(INPUT|SELECT|TEXTAREA)$/.test(tg.tagName);
    if (inField) return;
    const sheetOpen = !$('pzFilter').hidden || !$('pzProg').hidden || !$('pzRush').hidden;
    if (sheetOpen) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); next(); }
    else if (k === 'h') { e.preventDefault(); hint(); }
    else if (k === 's') { e.preventDefault(); solution(); }
    else if (e.key === ' ' && WHY() && WHY().isOpen() && !(tg && tg.tagName === 'BUTTON')) { e.preventDefault(); WHY().toggle(); }
  });
  window.addEventListener('pagehide', leaveRush);

  window.PZ = { uci: uciOf, sqIdx, sqName, preview, endPreview, next, showResult, tagLabel, current: () => P, state: () => ({ mode, rush, filterTag, diff }) };

  // ---------- boot ----------
  fetch('puzzles-data.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
    puzzles = (d.puzzles || []).filter((p) => p && p.fen && Array.isArray(p.moves) && p.moves.length);
    if (!puzzles.length) throw new Error('no puzzles');
    if (filterTag !== 'all' && filterTag !== 'mistakes' && !pool().length) filterTag = 'all';
    if (filterTag === 'mistakes' && !missedList().length) filterTag = 'all';
    paintStats(); setModeUI();
    const q = new URLSearchParams(location.search).get('mode');
    if (q === 'daily') { goDaily(); return; }
    if (q === 'rush') { rushStart(); return; }
    const resume = puzzles.find((p) => p.id === prog.cur && prog.done[p.id] === undefined && (filterTag === 'all' || tagsOf(p).includes(filterTag)));
    start(resume || pick());
  }).catch(() => { say('Could not load puzzles. Open this page from the web app (it needs puzzles-data.json).', 'bad'); S = Chess.fromFEN('8/8/8/8/8/8/8/8 w - -'); });
})();
