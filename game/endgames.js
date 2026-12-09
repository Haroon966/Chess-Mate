// endgames.js: Endgame practice page (endgames.html). Drill list grouped by level (best stars + "Next up"), then a drill screen:
// you play the technique against the bot at full strength (deep search, no randomness) in a Web Worker (bot-worker.js), the
// judge (endgames-core.js) decides success / failure after every ply. Drills: endgames-data.js.
// Progress: Store 'chessEndgamesV1' { best: {id: stars}, seen: {id: true}, last: {id: fen} }.
// Emits window 'chess:goal' {kind:'puzzle'} for every completed drill (Contract B). Open a drill directly with endgames.html#<id>.
(function () {
  'use strict';
  const EC = window.EndgamesCore, ED = window.EndgamesData, TU = window.TrainerUI;
  const root = document.getElementById('pgRoot');
  if (!root || !EC || !ED || !window.Chess) return;
  const KEY = 'chessEndgamesV1';
  const HEIGHT = { K: 399, Q: 387, R: 331, B: 360, N: 330, P: 266 }; // same per-piece scale as app.js / puzzles.js / mistakes.js
  const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const LVL_ICON = { basic: 'crown', pawn: 'route', rook: 'castle' };
  const BOT_TIME = 1200, HINT_TIME = 1500, MIN_REPLY = 350; // ms: the bot's think time, the hint search, the shortest visible "thinking"
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : '');
  const sound = (k) => { try { if (typeof sfx === 'function') sfx(k); } catch (e) { /* ignore */ } };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const colour = (c) => (c === 'w' ? 'White' : 'Black');

  // ---------- storage ----------
  function load() {
    let p = null;
    try { p = window.Store ? Store.getJSON(KEY, null) : JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
    ['best', 'seen', 'last'].forEach((k) => { if (!p[k] || typeof p[k] !== 'object' || Array.isArray(p[k])) p[k] = {}; });
    return p;
  }
  function save(p) { try { if (window.Store) Store.setJSON(KEY, p); else localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* memory only */ } }

  // ---------- bot worker (same pattern as app.js: search off the UI thread, in-thread fallback) ----------
  let worker = null, workerOK = typeof Worker !== 'undefined', reqSeq = 0;
  const reqs = new Map();
  function localRun(msg) {
    return new Promise((res) => setTimeout(() => {
      try {
        if (msg.type === 'deep') { res({ deep: Bot.evaluate(msg.state, { time: msg.time || 1500, depth: msg.depth || 30, multipv: msg.multipv || 1 }) }); return; }
        res({ move: Bot.choose(msg.state, msg.profile, { history: msg.history, time: msg.time }) });
      } catch (e) { res({ error: String(e) }); }
    }, 30));
  }
  function getWorker() {
    if (!workerOK) return null; if (worker) return worker;
    try {
      worker = location.protocol === 'file:' && window.WORKER_SRC ? new Worker(URL.createObjectURL(new Blob([window.WORKER_SRC], { type: 'text/javascript' }))) : new Worker('bot-worker.js');
      worker.onmessage = (e) => {
        const d = e.data, r = reqs.get(d.id); if (!r) return;
        if (d.progress != null) return;
        reqs.delete(d.id); r.res(d);
      };
      worker.onerror = () => { workerOK = false; try { worker.terminate(); } catch (e) { /* ignore */ } worker = null; const old = [...reqs.values()]; reqs.clear(); old.forEach((r) => localRun(r.msg).then(r.res)); };
    } catch (e) { workerOK = false; worker = null; }
    return worker;
  }
  function ask(msg) {
    const id = ++reqSeq; msg.id = id;
    return new Promise((res) => {
      const w = getWorker();
      if (w) { reqs.set(id, { res, msg }); w.postMessage(msg); } else localRun(msg).then(res);
    });
  }
  function killWorker() { // drop in-flight searches (Restart / leaving the drill)
    if (worker && reqs.size) { try { worker.terminate(); } catch (e) { /* ignore */ } worker = null; reqs.forEach((r) => r.res({ cancelled: true })); reqs.clear(); }
  }
  const hashOf = (s) => (window.Bot && Bot.hash ? Bot.hash(s)[0] : 0);

  // ---------- state ----------
  let P = load(), T = null, bar = null, gen = 0;
  // T = { d, run, S, hist:[hash], last, sel, focus, flip, busy, hinting, arrow, over, result }
  function setRun(on) {
    document.body.classList.toggle('eg-run', !!on);
    if (!on) { if (bar && bar.el) bar.el.remove(); bar = null; if (TU) TU.close(); }
  }
  function starsHtml(n, big) {
    let h = '';
    for (let i = 0; i < 3; i++) h += `<span class="${i < n ? 'on' : 'off'}">${I('star')}</span>`;
    return `<span class="eg-stars${big ? ' big' : ''}" role="img" aria-label="${n} of 3 stars">${h}</span>`;
  }

  // ================================================================ LIST
  function list(focusId) {
    gen++; killWorker(); T = null; setRun(false); P = load();
    if (location.hash) try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    const D = ED.DRILLS, nx = EC.nextUp(D, P.best), done = D.filter((d) => P.best[d.id] > 0).length;
    const totalStars = D.reduce((a, d) => a + (P.best[d.id] || 0), 0);
    const lead = 'Learn the endings every player needs. Each drill explains the technique, then you play it against the engine at full strength.';
    let h = window.Shell && Shell.head ? Shell.head('Endgames', { back: 'train.html', backLabel: 'Back to Train', lead }) : `<h1>Endgames</h1><p class="lead">${lead}</p>`;
    h += `<p class="eg-progress">${done} of ${D.length} drills done · ${totalStars} of ${D.length * 3} stars</p>`;
    if (nx) {
      h += `<button type="button" class="eg-next" data-id="${esc(nx.id)}"><span class="eg-nic" aria-hidden="true">${I('play')}</span><span class="eg-nt"><small>Next up</small><b>${esc(nx.title)}</b><span class="eg-ns">${esc(nx.sub)}</span></span><span class="eg-go" aria-hidden="true">${I('chevron-right')}</span></button>`;
    } else h += `<div class="uibanner ok eg-done"><i aria-hidden="true">${I('trophy')}</i><span class="uibanner-t">Every drill done with 3 stars. Replay any of them to stay sharp.</span></div>`;
    ED.LEVELS.forEach((lv) => {
      const ds = D.filter((d) => d.level === lv.id); if (!ds.length) return;
      h += `<h2 class="uilist-h">${esc(lv.title)}</h2><div class="uilist eg-list">` + ds.map((d) => {
        const b = P.best[d.id] || 0, isNext = nx && nx.id === d.id;
        return `<button type="button" class="uirow${isNext ? ' next' : ''}" data-id="${esc(d.id)}" aria-label="${esc(d.title + '. ' + d.sub + '. ' + (b ? b + ' of 3 stars' : 'Not done yet') + (isNext ? '. Next up' : ''))}">` +
          `<span class="eg-lvl" aria-hidden="true">${I(LVL_ICON[d.level] || 'target')}</span>` +
          `<span class="uirow-t">${esc(d.title)}${isNext ? '<span class="eg-tag">Next</span>' : ''}<span class="uirow-s">${esc(d.sub)}</span></span>` +
          `<span class="uirow-v" aria-hidden="true">${starsHtml(b)}</span></button>`;
      }).join('') + '</div>';
    });
    root.innerHTML = h;
    root.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => open(b.dataset.id); });
    if (focusId) { const f = root.querySelector(`.eg-list [data-id="${focusId}"]`); if (f) f.focus(); }
    document.documentElement.dataset.ready = 'endgames';
  }

  // ================================================================ DRILL
  function open(id, fen) {
    const d = ED.byId(id); if (!d) { list(); return; }
    gen++; killWorker(); if (TU) TU.close();
    P = load();
    fen = fen || EC.pickFen(d, Math.random, P.last[d.id]);
    P.last[d.id] = fen; save(P);
    const S = Chess.fromFEN(fen);
    T = { d, run: EC.newRun(d, fen, Chess), S, hist: [hashOf(S)], last: null, sel: -1, focus: -1, flip: d.user === 'b', busy: false, hinting: false, arrow: null, over: null };
    try { history.replaceState(null, '', '#' + d.id); } catch (e) { /* ignore */ }
    root.innerHTML = `<div class="eg-train">
<div class="eg-top uihead"><button type="button" class="uihead-b" id="egBack" aria-label="Back to all drills">${I('arrow-left')}</button><h1 id="egTitle">${esc(d.title)}</h1><span class="eg-count" id="egCount"></span></div>
<div class="eg-layout">
  <div class="eg-boardwrap"><div id="egBoard" class="eg-board" role="grid" aria-label="Chess board, you play ${colour(d.user)}"></div><svg id="egArrows" class="eg-arrows" viewBox="0 0 80 80" aria-hidden="true"></svg></div>
  <div class="eg-side">
    <p class="eg-goal"><i aria-hidden="true">${I(d.goal === 'draw' ? 'shield' : 'target')}</i><span>${esc(EC.summary(d))}<small>${esc(EC.target(d))} for 3 stars · hints cost a star</small></span></p>
    <p id="egMsg" class="eg-msg uibanner info" role="status" aria-live="polite"></p>
    <div class="eg-acts"><button type="button" class="btn primary" id="egHint">${I('lightbulb')} Hint</button><button type="button" class="btn" id="egRestart">${I('rotate-ccw')} Restart</button><button type="button" class="btn" id="egNew">${I('dices')} New position</button><button type="button" class="btn" id="egExplain">${I('book-open')} Explanation</button><button type="button" class="btn" id="egOptsD">${I('list')} Options</button></div>
    <details class="eg-tech" id="egTech"${P.seen[d.id] ? '' : ' open'}><summary>${I('lightbulb')} How to do it</summary><ol class="eg-steps">${d.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><p class="eg-tipline">${esc(d.tip)}</p></details>
  </div>
</div></div>`;
    root.querySelector('#egBack').onclick = () => list(d.id);
    root.querySelector('#egHint').onclick = hint;
    root.querySelector('#egRestart').onclick = restart;
    root.querySelector('#egNew').onclick = newPosition;
    root.querySelector('#egExplain').onclick = (e) => explain(e.currentTarget);
    root.querySelector('#egOptsD').onclick = (e) => options(e.currentTarget);
    setRun(true);
    if (TU) bar = TU.bar({ id: 'egBar', label: 'Drill controls', cls: 'eg-bar', items: [
      { id: 'egOpt', icon: 'list', label: 'Options', onClick: (b) => options(b) },
      { id: 'egBHint', icon: 'lightbulb', label: 'Hint', main: true, onClick: hint },
      { id: 'egBRestart', icon: 'rotate-ccw', label: 'Restart', onClick: restart },
      { id: 'egBExplain', icon: 'book-open', label: 'Explain', onClick: (b) => explain(b) }] });
    bindBoard();
    draw(); sync();
    say(yourTurn());
    window.scrollTo(0, 0);
    if (!P.seen[d.id]) { P.seen[d.id] = true; save(P); if (TU && TU.phone()) explain(null, true); }
  }
  const yourTurn = () => {
    const d = T.d, n = T.run.userMoves;
    if (d.goal === 'draw') return `Your move (${colour(d.user)}). Hold on: ${Math.max(0, (d.survive || 0) - n)} moves to go.`;
    return `Your move (${colour(d.user)}).` + (d.limit ? ` ${d.limit - n} moves left.` : '');
  };
  const say = (t, k) => { const m = document.getElementById('egMsg'); if (!m) return; if (TU) TU.banner(m, k || 'info', t); else m.textContent = t; };
  function sync() {
    if (!T) return;
    const d = T.d, n = T.run.userMoves, c = document.getElementById('egCount');
    if (c) c.textContent = d.goal === 'draw' ? `Move ${n} / ${d.survive}` : `Move ${n}${d.limit ? ' / ' + d.limit : ''}`;
    const hintOff = !!T.over || T.busy || T.hinting || T.S.turn !== T.d.user;
    const h = document.getElementById('egHint'); if (h) h.disabled = hintOff;
    if (bar) { bar.set('egBHint', { disabled: hintOff, label: T.run.hints ? 'Hint (' + T.run.hints + ')' : 'Hint' }); }
    const b = document.getElementById('egBoard'); if (b) { b.classList.toggle('busy', T.busy); b.setAttribute('aria-busy', T.busy ? 'true' : 'false'); }
  }

  function restart() {
    if (!T) return;
    if (TU) TU.close();
    open(T.d.id, T.run.fen);
    say('Restarted. ' + yourTurn());
  }
  function newPosition() { if (!T) return; if (TU) TU.close(); open(T.d.id); }
  function nextDrill() {
    const D = ED.DRILLS, i = T ? D.indexOf(T.d) : -1;
    P = load();
    const nx = EC.nextUp(D.slice(i + 1).concat(D.slice(0, i + 1)), P.best) || D[(i + 1) % D.length];
    open(nx.id);
  }

  // explanation sheet: the technique step by step (before and during the drill)
  function explain(opener, first) {
    if (!TU || !T) return;
    const d = T.d;
    TU.sheet({ title: d.title, opener: opener || document.getElementById('egBExplain'),
      html: `<p class="eg-sheetgoal">${esc(EC.summary(d))} ${esc(EC.target(d))} for 3 stars.</p><ol class="eg-sheetsteps">${d.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><p class="eg-sheettip"><b>In one line:</b> ${esc(d.tip)}</p>` +
        `<button type="button" class="tr-btn primary eg-sheetbtn" data-tr="ok" data-autofocus>${first ? 'Start the drill' : 'Back to the board'}</button>`,
      on: { ok: () => {} } });
  }
  function options(opener) {
    if (!TU || !T) return;
    const R = TU.row;
    const html = () => TU.group('', [
      R({ act: 'new', icon: 'dices', label: 'New position', sub: 'Another start position for this drill' }),
      R({ act: 'restart', icon: 'rotate-ccw', label: 'Restart this position' }),
      R({ act: 'flip', icon: 'refresh-cw', label: 'Flip board' }),
      R({ act: 'next', icon: 'skip-forward', label: 'Next drill' }),
      R({ act: 'back', icon: 'arrow-left', label: 'All drills' })]) +
      TU.group('Sound', [R({ act: 'sfx', id: 'egOptSfx', icon: 'volume-2', kind: 'switch', on: !(typeof window.getMuted === 'function' && window.getMuted()), label: 'Sound effects' })]);
    const sh = TU.sheet({ title: 'Options', html: html(), opener: opener || document.getElementById('egOpt'), keep: ['sfx', 'flip'], on: {
      new: newPosition, restart, next: nextDrill, back: () => list(T && T.d.id),
      flip: () => { if (T) { T.flip = !T.flip; draw(); } },
      sfx: () => { if (typeof window.setMuted === 'function') window.setMuted(!(typeof window.getMuted === 'function' && window.getMuted())); sh.el.querySelector('.tr-sbody').innerHTML = html(); const f = document.getElementById('egOptSfx'); if (f) f.focus(); },
    } });
  }

  // ---------- board ----------
  const dcol = (sq) => (T.flip ? 7 - (sq & 7) : sq & 7), drow = (sq) => (T.flip ? 7 - (sq >> 3) : sq >> 3);
  function drawArrows() {
    const svg = document.getElementById('egArrows'); if (!svg) return;
    svg.innerHTML = (T.arrow ? [T.arrow] : []).map((a) => {
      const x1 = (dcol(a[0]) + .5) * 10, y1 = (drow(a[0]) + .5) * 10, x2 = (dcol(a[1]) + .5) * 10, y2 = (drow(a[1]) + .5) * 10;
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, hl = 3.4, ex = x2 - ux * hl, ey = y2 - uy * hl, px = -uy * 1.9, py = ux * 1.9;
      return `<g class="eg-arrow"><line x1="${x1 + ux * 1.2}" y1="${y1 + uy * 1.2}" x2="${ex}" y2="${ey}" stroke-width="1.5" stroke-linecap="round"/><polygon points="${x2},${y2} ${ex + px},${ey + py} ${ex - px},${ey - py}"/></g>`;
    }).join('');
  }
  const canMove = () => T && !T.over && !T.busy && T.S.turn === T.d.user;
  const targets = () => (T.sel >= 0 && canMove() ? Chess.legal(T.S).filter((m) => m.from === T.sel) : []);
  function draw() {
    const b = document.getElementById('egBoard'); if (!b || !T) return;
    const st = T.S, tset = new Set(targets().map((m) => m.to)), chk = Chess.inCheck(st) ? Chess.kingSq(st.board, st.turn) : -1;
    if (T.focus < 0) T.focus = T.flip ? 7 : 56;
    let h = '';
    for (let v = 0; v < 64; v++) {
      const sq = T.flip ? 63 - v : v, r = sq >> 3, c = sq & 7, p = st.board[sq];
      const cls = ['eg-sq', (r + c) % 2 ? 'd' : 'l'];
      if (T.last && (sq === T.last.from || sq === T.last.to)) cls.push('last');
      if (sq === T.sel) cls.push('sel');
      if (tset.has(sq)) cls.push(p ? 'can cap' : 'can');
      if (sq === chk) cls.push('chk');
      const rank = (v & 7) === 0 ? `<i class="eg-co r">${8 - (sq >> 3)}</i>` : '';
      const file = (v >> 3) === 7 ? `<i class="eg-co f">${'abcdefgh'[sq & 7]}</i>` : '';
      h += `<div class="${cls.join(' ')}" data-sq="${sq}" role="gridcell" tabindex="${sq === T.focus ? 0 : -1}" aria-label="${sqName(sq)}${p ? ' ' + (p[0] === 'w' ? 'white ' : 'black ') + NAMES[p[1]] : ''}${sq === T.sel ? ', selected' : ''}">${rank}${file}` +
        (p ? `<img src="pieces/${p[0] === 'w' ? 'white' : 'black'}_${NAMES[p[1]]}.png" alt="" draggable="false" style="height:${(HEIGHT[p[1]] / 400 * 88).toFixed(1)}%">` : '') + '</div>';
    }
    b.innerHTML = h;
    drawArrows();
  }
  function slide(m) {
    const b = document.getElementById('egBoard'); if (!m || reduced() || !b || !b.clientWidth) return;
    const el = b.querySelector(`.eg-sq[data-sq="${m.to}"] img`); if (!el || !el.animate) return;
    const q = b.clientWidth / 8, dx = (dcol(m.from) - dcol(m.to)) * q, dy = (drow(m.from) - drow(m.to)) * q;
    el.animate([{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }, { transform: 'translate(-50%,-50%)' }], { duration: 240, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  function sqAt(x, y) {
    const b = document.getElementById('egBoard'); if (!b) return -1;
    const r = b.getBoundingClientRect(); if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return -1;
    const c = Math.floor((x - r.left) / (r.width / 8)), w = Math.floor((y - r.top) / (r.height / 8)), v = w * 8 + c;
    return T.flip ? 63 - v : v;
  }
  const legalTo = (from, to) => Chess.legal(T.S).some((m) => m.from === from && m.to === to);
  function focusSq(sq) { const el = document.querySelector(`#egBoard .eg-sq[data-sq="${sq}"]`); if (el) el.focus(); }
  function tapSquare(sq) { // keyboard path (Enter / Space on the focused square)
    if (!canMove()) return;
    const p = T.S.board[sq]; T.focus = sq;
    if (T.sel >= 0 && T.sel !== sq && legalTo(T.sel, sq)) { userMove(T.sel, sq); focusSq(sq); return; }
    if (p && p[0] === T.S.turn) { T.sel = T.sel === sq ? -1 : sq; if (T.sel >= 0) sound('pick'); } else T.sel = -1;
    draw(); focusSq(sq);
  }
  function bindBoard() {
    const b = document.getElementById('egBoard'); let drag = null;
    b.addEventListener('pointerdown', (e) => {
      if (!canMove() || (e.button != null && e.button > 0)) return;
      const sq = sqAt(e.clientX, e.clientY); if (sq < 0) return;
      const p = T.S.board[sq];
      if (T.sel >= 0 && T.sel !== sq && legalTo(T.sel, sq)) { e.preventDefault(); userMove(T.sel, sq); return; }
      if (p && p[0] === T.S.turn) {
        e.preventDefault();
        const wasSel = T.sel === sq; T.sel = sq; T.focus = sq; draw(); if (!wasSel) sound('pick');
        const img = b.querySelector(`.eg-sq[data-sq="${sq}"] img`);
        drag = { sq, x0: e.clientX, y0: e.clientY, moved: false, wasSel, img };
        try { b.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      } else { T.sel = -1; draw(); }
    });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; if (drag.img) drag.img.classList.add('drag'); }
      if (drag.moved && drag.img) drag.img.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    });
    const end = (e, cancel) => {
      if (!drag) return; const d = drag; drag = null;
      if (cancel || !T) { draw(); return; }
      const to = sqAt(e.clientX, e.clientY);
      if (d.moved) { if (to >= 0 && to !== d.sq && legalTo(d.sq, to)) userMove(d.sq, to, true); else draw(); }
      else if (d.wasSel) { T.sel = -1; draw(); }
    };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
    b.addEventListener('keydown', (e) => {
      const cell = e.target.closest && e.target.closest('.eg-sq'); if (!cell || !T) return;
      const cur = +cell.dataset.sq;
      const D = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (D) {
        e.preventDefault(); const c = Math.max(0, Math.min(7, dcol(cur) + D[0])), r = Math.max(0, Math.min(7, drow(cur) + D[1]));
        const v = r * 8 + c, sq = T.flip ? 63 - v : v; T.focus = sq;
        b.querySelectorAll('.eg-sq').forEach((x) => { x.tabIndex = +x.dataset.sq === sq ? 0 : -1; });
        focusSq(sq);
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapSquare(cur); }
      else if (e.key === 'Escape' && T.sel >= 0) { e.preventDefault(); T.sel = -1; draw(); focusSq(cur); }
    });
  }

  // ---------- the loop: your move -> judge -> bot reply -> judge ----------
  const sanLite = (st, m) => { const p = st.board[m.from]; const cap = st.board[m.to] || m.flag === 'ep'; return (p[1] === 'P' ? (cap ? 'abcdefgh'[m.from & 7] + 'x' : '') : (p[1] === 'K' ? 'K' : p[1]) + (cap ? 'x' : '')) + sqName(m.to) + (m.promo ? '=' + m.promo : ''); };
  function applyMove(m, byUser, dragged) {
    const before = T.S, capd = !!before.board[m.to] || m.flag === 'ep';
    T.S = Chess.apply(before, m); T.last = m; T.sel = -1; T.arrow = null;
    T.hist.push(hashOf(T.S));
    EC.push(T.run, T.S, Chess, byUser);
    draw(); if (!dragged) slide(m);
    const st = Chess.status(T.S);
    sound(st === 'checkmate' ? 'win' : st === 'check' ? 'check' : m.promo ? 'promote' : capd ? 'capture' : 'move');
    return sanLite(before, m) + (st === 'checkmate' ? '#' : st === 'check' ? '+' : '');
  }
  function userMove(from, to, dragged) {
    if (!canMove()) return;
    const ms = Chess.legal(T.S).filter((m) => m.from === from && m.to === to); if (!ms.length) return;
    const m = ms.find((x) => !x.promo || x.promo === 'Q') || ms[0]; // promotions: always a queen
    applyMove(m, true, dragged);
    if (judge()) return;
    botReply();
  }
  function botReply() {
    const my = ++gen, t0 = Date.now();
    T.busy = true; sync(); say('The engine is thinking…');
    ask({ type: 'move', state: T.S, profile: { time: BOT_TIME, depth: 30 }, history: T.hist.slice(0, -1), time: BOT_TIME }).then((r) => {
      const wait = Math.max(0, MIN_REPLY - (Date.now() - t0));
      setTimeout(() => {
        if (my !== gen || !T || T.over) return;
        T.busy = false;
        const legal = Chess.legal(T.S);
        let m = r && r.move ? legal.find((x) => x.from === r.move.from && x.to === r.move.to && (x.promo || null) === (r.move.promo || null)) : null;
        if (!m && legal.length) m = legal[0];
        if (!m) { judge(); sync(); return; }
        const san = applyMove(m, false);
        if (judge()) return;
        sync(); say(`${colour(T.d.user === 'w' ? 'b' : 'w')} played ${san}. ${yourTurn()}`);
        focusSq(T.focus);
      }, wait);
    });
  }
  function judge() {
    const v = EC.judge(T.run, T.S, Chess);
    if (!v) { sync(); return false; }
    finish(v); return true;
  }
  function finish(v) {
    T.over = v; T.busy = false; gen++;
    const stars = EC.stars(T.run, v.ok);
    sync();
    say((v.ok ? 'Done! ' : 'Failed: ') + v.title + (/[!.]$/.test(v.title) ? ' ' : '. ') + v.text, v.ok ? 'ok' : 'bad');
    if (v.ok) {
      P = load();
      const prev = P.best[T.d.id] || 0;
      P.best = EC.setBest(P.best, T.d.id, stars); save(P);
      try { window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'puzzle' } })); } catch (e) { /* ignore */ }
      setTimeout(() => sound('win'), 150);
      v.best = stars > prev && prev ? 'New best!' : '';
    } else sound('lose');
    const n = T.run.userMoves, d = T.d;
    const sub = v.ok ? `${n} move${n === 1 ? '' : 's'}${d.goal !== 'draw' && d.par ? ' (target ' + d.par + ')' : ''}${T.run.hints ? ' · ' + T.run.hints + ' hint' + (T.run.hints === 1 ? '' : 's') : ''}${v.best ? ' · ' + v.best : ''}` : `After ${n} move${n === 1 ? '' : 's'}`;
    const why = v.ok ? (stars === 3 ? '3 stars: done within the target without hints.' : stars === 2 ? '2 stars: done, but over the move target. Try a more direct plan for 3.' : '1 star: done with a hint. Try again without one.') : 'Tip: ' + d.tip;
    const mine = T;
    setTimeout(() => {
      if (T !== mine || !TU) return;
      TU.result({ kind: v.ok ? 'ok' : 'bad', icon: v.ok ? 'trophy' : 'circle-x', title: v.title, sub, html: v.ok ? starsHtml(stars, true) : '', text: v.text + ' ' + why,
        opener: document.getElementById('egBRestart') || document.getElementById('egRestart'),
        buttons: [v.ok ? { act: 'next', label: 'Next drill', icon: 'arrow-right', primary: true } : { act: 'retry', label: 'Retry', icon: 'rotate-ccw', primary: true },
          v.ok ? { act: 'retry', label: 'Retry', icon: 'rotate-ccw' } : { act: 'next', label: 'Next drill', icon: 'arrow-right' },
          { act: 'board', label: 'See board', icon: 'eye' }],
        on: { next: nextDrill, retry: restart, board: () => {} } });
    }, reduced() ? 250 : 700);
  }

  // ---------- hint: the engine's best move as an arrow (costs a star) ----------
  function hint() {
    if (!T || T.over || T.busy || T.hinting || T.S.turn !== T.d.user) return;
    const my = gen, mine = T;
    T.hinting = true; sync(); say('Looking for a good move…');
    ask({ type: 'deep', state: T.S, time: HINT_TIME, depth: 30, multipv: 1 }).then((r) => {
      if (T !== mine || my !== gen) return;
      T.hinting = false;
      const m = r && r.deep && r.deep.move;
      if (!m) { sync(); say('No hint available here. ' + yourTurn()); return; }
      T.run.hints++;
      T.arrow = [m.from, m.to]; draw(); sync();
      say(`Hint: ${sanLite(T.S, m)} (the arrow). Hints cost a star.`);
    });
  }

  // endgames.html is not in the shell's nav list: light up the Train section (not the Overview sub-tab) instead of Home
  if (window.Shell && Shell.setCurrent) try { Shell.setCurrent('train'); document.querySelectorAll('[data-k="train"][aria-current]').forEach((a) => a.removeAttribute('aria-current')); } catch (e) { /* ignore */ }
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && ED.byId(id) && (!T || T.d.id !== id)) open(id); });
  const start = location.hash.slice(1);
  if (start && ED.byId(start)) { list(); open(start); } else list();
})();
