// mistakes.js: "My Mistakes" page (mistakes.html). Turns the player's own past errors into a drill.
// Data: AnalysisStore entries' mist[] (Contract A; falls back to reading chessAnaIdx / chessAna:<gid> directly) + the
// missed-tactics list (ReviewCore.TACTICS_KEY). Merging, validation and Leitner scheduling live in mistakes-core.js (pure).
// Progress: localStorage 'chessMistakesSRS' {key: {box, due, seen, right, last}} (memory when storage is blocked).
// Emits window 'chess:goal' {kind:'mistake'} for every solved item (Contract B).
(function () {
  'use strict';
  const MC = window.MistakesCore;
  const root = document.getElementById('pgRoot');
  if (!root || !MC || !window.Chess) return;
  const SRS_KEY = 'chessMistakesSRS', TACTICS_KEY = (window.ReviewCore && ReviewCore.TACTICS_KEY) || 'chessMissedTactics';
  const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const HEIGHT = { K: 399, Q: 387, R: 331, B: 360, N: 330, P: 266 }; // same per-piece scale as app.js
  const KIND_ICON = { blunder: 'octagon-x', mistake: 'circle-x', miss: 'crosshair', inacc: 'circle-alert' }; // Lucide fallback for the 3D art
  const FILTER_KIND = [['all', 'All'], ['blunder', 'Blunders'], ['mistake', 'Mistakes'], ['miss', 'Misses'], ['inacc', 'Inaccuracies']];
  const FILTER_PHASE = [['all', 'All phases'], ['opening', 'Opening'], ['middlegame', 'Middlegame'], ['endgame', 'Endgame']];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : '');
  const sound = (k) => { try { if (typeof sfx === 'function') sfx(k); } catch (e) { /* ignore */ } };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const sqIdx = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  const fmtDate = (t) => { try { return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''; } catch (e) { return ''; } };
  const vsOpp = (o) => (!o ? '' : / vs /.test(o) ? o : 'vs ' + o); // a game with both names ("me vs you") already says vs
  const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  const TU = window.TrainerUI; // shared trainer bar / banner / result sheet / Options sheet (trainer-ui.js)
  let bar = null; // phone bottom bar (<= 700 px): Options | Hint (main) | Solution | Next
  function setRun(on) { // trainer screen on phones: the trainer bar replaces the tab bar
    document.body.classList.toggle('mk-run', !!on);
    if (!on) { if (bar && bar.el) bar.el.remove(); bar = null; if (TU) TU.close(); }
  }

  // ---------- storage (Store when present: it already falls back to memory; else guarded localStorage + memory) ----------
  const mem = new Map();
  function getJSON(k, def) {
    if (window.Store && Store.getJSON) { try { const v = Store.getJSON(k, def); return v == null ? def : v; } catch (e) { /* fall through */ } }
    let raw = mem.has(k) ? mem.get(k) : null;
    try { const v = localStorage.getItem(k); if (v != null) raw = v; } catch (e) { /* blocked */ }
    if (raw == null) return def; try { return JSON.parse(raw); } catch (e) { return def; }
  }
  function setJSON(k, v) {
    if (window.Store && Store.setJSON) { try { Store.setJSON(k, v); return; } catch (e) { /* fall through */ } }
    const s = JSON.stringify(v); mem.set(k, s); try { localStorage.setItem(k, s); } catch (e) { /* memory only */ }
  }
  const histGet = (id) => { try { return id && window.Store && Store.history ? Store.history.get(id) : null; } catch (e) { return null; } };
  function oppOf(rec) {
    if (!rec) return '';
    if (rec.opp) return rec.opp;
    if (rec.bot) { const b = typeof window.botById === 'function' ? window.botById(rec.bot) : Array.isArray(window.BOTS) ? BOTS.find((x) => x.id === rec.bot) : null; return b ? b.name : 'a bot'; }
    return rec.mode === 'two' ? 'two-player game' : '';
  }

  function analysisEntries() {
    const AS = window.AnalysisStore; let list = [];
    if (AS && typeof AS.list === 'function') {
      try { list = AS.list() || []; } catch (e) { list = []; }
      list = list.map((e) => { if (e && !Array.isArray(e.mist) && e.gid && typeof AS.get === 'function') { try { return AS.get(e.gid) || e; } catch (x) { return e; } } return e; });
    }
    if (!list.length) { // contract storage read directly (AnalysisStore missing or not loaded yet)
      const idx = getJSON('chessAnaIdx', []);
      if (Array.isArray(idx)) list = idx.map((x) => x && x.gid && getJSON('chessAna:' + x.gid, null)).filter(Boolean);
    }
    return Array.isArray(list) ? list : [];
  }
  function loadItems() {
    let tac = getJSON(TACTICS_KEY, []); if (!Array.isArray(tac)) tac = [];
    const games = (id) => { const r = histGet(id); return r ? { date: r.date, opp: oppOf(r), src: r.src || '' } : null; };
    const items = MC.collect(analysisEntries(), tac, { Chess: window.Chess, PGN: window.PGN, games });
    items.forEach((it) => { const r = histGet(it.gid); it.inHist = !!r; if (!it.opp && r) it.opp = oppOf(r); if (!it.date && r) it.date = r.date; });
    return items;
  }
  const loadSrs = () => { const s = getJSON(SRS_KEY, {}); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; };

  // ---------- state ----------
  let items = [], srs = loadSrs(), filt = { kind: 'all', phase: 'all', gid: 'all' }, view = 'home';
  let queue = [], qi = 0, T = null, results = [];
  // T = { it, S, tries, solved, shown, graded, last, sel, focus }

  // ================================================================ HOME
  const head = (lead) => (window.Shell && Shell.head ? Shell.head('My mistakes', { back: 'practice.html', backLabel: 'Back to Practice', lead }) : `<h1>My mistakes</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`);
  function home() {
    view = 'home'; setRun(false); items = loadItems(); srs = loadSrs();
    const now = Date.now(), sel = MC.filter(items, filt), c = MC.counts(items, srs, now), cs = MC.counts(sel, srs, now);
    let h = head('Positions from your own games where a better move was there. Find it, and the ones you get right come back less and less often until they are learned.');
    if (!items.length) {
      h += `<section class="card mk-empty"><div class="mk-emptyart">${(window.Shell && Shell.art && Shell.art('search')) || I('target')}</div><h2>Analyse some games first</h2><p>Mistakes appear here after a game has been analysed: open a game from your history and press Analyse, or import your online games and analyse them.</p>
<div class="btnrow"><a class="btn primary" href="import.html">${I('download')} Import games</a><a class="btn" href="history.html">${I('history')} Game history</a></div></section>`;
      root.innerHTML = h; return;
    }
    h += `<section class="mk-stats" aria-label="Your progress">
<div class="mk-stat due"><b>${c.due}</b><span>to review today</span></div>
<div class="mk-stat learned"><b>${c.learned}</b><span>learned</span></div>
<div class="mk-stat total"><b>${c.total}</b><span>total</span></div></section>`;
    const n = Math.min(cs.due, MC.SESSION);
    h += `<div class="mk-startrow"><button type="button" class="btn primary mk-start" id="mkStart"${sel.length ? '' : ' disabled'}>${I('play')} ${cs.due ? 'Start training (' + n + ')' : 'Practise anyway'}</button>
<p class="sub" id="mkStartSub">${!sel.length ? 'No positions match these filters.' : cs.due ? `${cs.due} due of ${sel.length} matching position${sel.length === 1 ? '' : 's'}. A session has up to ${MC.SESSION}.` : 'Nothing is due right now. You can still practise the ones coming up next.'}</p></div>`;
    const kc = (k) => (k === 'all' ? items.length : items.filter((i) => i.kind === k).length);
    const games = []; const seenG = new Set();
    items.forEach((i) => { if (i.gid && !seenG.has(i.gid)) { seenG.add(i.gid); games.push(i); } });
    h += `<section class="card mk-filters"><h2>Filters</h2>
<div class="mk-flabel" id="mkfK">Kind</div><div class="chips" role="group" aria-labelledby="mkfK">${FILTER_KIND.map(([k, t]) => `<button type="button" class="chip${filt.kind === k ? ' on' : ''}" data-f="kind" data-v="${k}" aria-pressed="${filt.kind === k}">${esc(t)} <small>${kc(k)}</small></button>`).join('')}</div>
<div class="mk-flabel" id="mkfP">Phase</div><div class="chips" role="group" aria-labelledby="mkfP">${FILTER_PHASE.map(([k, t]) => `<button type="button" class="chip${filt.phase === k ? ' on' : ''}" data-f="phase" data-v="${k}" aria-pressed="${filt.phase === k}">${esc(t)}</button>`).join('')}</div>
${games.length > 1 ? `<label class="mk-flabel" for="mkGame">Game</label><select id="mkGame" class="mk-select"><option value="all">All games</option>${games.map((g) => `<option value="${esc(g.gid)}"${filt.gid === g.gid ? ' selected' : ''}>${esc((vsOpp(g.opp) || 'Game') + (g.date ? ', ' + fmtDate(g.date) : ''))}</option>`).join('')}</select>` : ''}
</section>`;
    root.innerHTML = h;
    root.querySelectorAll('.chip[data-f]').forEach((b) => { b.onclick = () => { filt[b.dataset.f] = b.dataset.v; home(); const nb = root.querySelector(`.chip[data-f="${b.dataset.f}"][data-v="${b.dataset.v}"]`); if (nb) nb.focus(); }; });
    const gs = root.querySelector('#mkGame'); if (gs) gs.onchange = () => { filt.gid = gs.value; home(); const g2 = root.querySelector('#mkGame'); if (g2) g2.focus(); };
    root.querySelector('#mkStart').onclick = startSession;
  }

  // mistakes.html?cause=<code>&from=<ms>&to=<ms> (the weekly report): exactly those positions, whether they are due or not
  function startWeekly() {
    let q; try { q = new URLSearchParams(location.search); } catch (e) { return false; }
    if (!q.get('cause')) return false;
    try { window.history.replaceState(null, '', 'mistakes.html'); } catch (e) { /* file: */ }
    items = loadItems(); srs = loadSrs();
    queue = MC.filter(items, { cause: q.get('cause'), from: +q.get('from') || 0, to: +q.get('to') || 0 }).sort((a, b) => (b.loss || 0) - (a.loss || 0)).slice(0, MC.SESSION);
    if (!queue.length) return false;
    qi = 0; results = []; view = 'train'; trainer(); return true;
  }

  function startSession() {
    srs = loadSrs();
    queue = MC.session(MC.filter(items, filt), srs, Date.now(), MC.SESSION, { any: true });
    qi = 0; results = [];
    if (!queue.length) { home(); return; }
    view = 'train'; trainer(); window.scrollTo(0, 0);
  }

  // ================================================================ TRAINER
  function trainer() {
    const it = queue[qi];
    T = { it, S: Chess.fromFEN(it.fen), tries: 0, hints: 0, solved: false, shown: false, graded: false, last: null, sel: -1, focus: -1, flip: false };
    T.flip = T.S.turn === 'b';
    const art = MC.KIND_ART[it.kind] || 'miss', lbl = MC.KIND_LABEL[it.kind] || 'Mistake';
    const meta = [vsOpp(it.opp), fmtDate(it.date), cap(it.phase), typeof it.loss === 'number' && it.loss > 0 ? 'cost ' + Math.round(it.loss) + '% win chance' : ''].filter(Boolean).join(', ');
    root.innerHTML = `<div class="mk-train">
<div class="mk-top"><button type="button" class="btn sm" id="mkBack">Back</button><div class="mk-prog" role="img" aria-label="Position ${qi + 1} of ${queue.length}"><span style="transform:scaleX(${qi / queue.length})"></span></div><span class="mk-count">${qi + 1} / ${queue.length}</span></div>
<div class="mk-layout">
  <div class="mk-boardwrap"><div id="mkBoard" class="mk-board" role="grid" aria-label="Chess board, you play ${T.S.turn === 'w' ? 'White' : 'Black'}"></div><svg id="mkArrows" class="mk-arrows" viewBox="0 0 80 80" aria-hidden="true"></svg></div>
  <div class="mk-side">
    <div class="mk-head"><span class="mk-badge k-${esc(it.kind)}"><img src="icons/moves/${art}.png" alt="" width="28" height="28"><span>${esc(lbl)}</span></span><span class="mk-turn"><i class="mk-dot ${T.S.turn}"></i>${T.S.turn === 'w' ? 'White' : 'Black'} to move</span></div>
    <p class="mk-task">Find a better move than <b>${esc(it.played || 'the one you played')}</b></p>
    ${meta ? `<p class="mk-meta">${esc(meta)}</p>` : ''}
    <p id="mkMsg" class="mk-msg uibanner info" role="status" aria-live="polite"></p>
    <div class="btnrow mk-acts"><button type="button" class="btn" id="mkHint">${I('lightbulb')} Hint</button><button type="button" class="btn" id="mkSol">${I('eye')} Show solution</button><button type="button" class="btn primary" id="mkNext">${qi + 1 < queue.length ? 'Next' : 'Finish'}</button></div>
    ${it.gid && it.inHist ? `<a class="mk-open" href="game.html?review=${encodeURIComponent(it.gid)}">${I('external-link')} Open in game</a>` : ''}
  </div>
</div></div>`;
    const im = root.querySelector('.mk-badge img');
    const fb = () => { const s = document.createElement('span'); s.className = 'mk-badge-ic'; s.innerHTML = I(KIND_ICON[it.kind] || 'circle-alert'); im.replaceWith(s); };
    if (im.complete && !im.naturalWidth) fb(); else im.addEventListener('error', fb, { once: true });
    root.querySelector('#mkBack').onclick = backHome;
    root.querySelector('#mkHint').onclick = hint;
    root.querySelector('#mkSol').onclick = showSolution;
    root.querySelector('#mkNext').onclick = next;
    setRun(true);
    if (TU) bar = TU.bar({ id: 'mkBar', label: 'Trainer controls', cls: 'mk-bar', items: [
      { id: 'mkOpt', icon: 'list', label: 'Options', onClick: openOptions },
      { id: 'mkBHint', icon: 'lightbulb', label: 'Hint', main: true, onClick: hint },
      { id: 'mkBSol', icon: 'eye', label: 'Solution', onClick: showSolution },
      { id: 'mkBNext', icon: qi + 1 < queue.length ? 'chevron-right' : 'check', label: qi + 1 < queue.length ? 'Next' : 'Finish', onClick: next }] });
    bindBoard();
    draw(); say(yourTurn()); syncButtons();
  }
  const backHome = () => { gradeIfNeeded(); home(); };
  const yourTurn = () => 'Your turn: find a better move for ' + (T.S.turn === 'w' ? 'White' : 'Black');
  // status banner (shared TrainerUI look): kind 'ok' | 'bad' | 'info'
  const say = (t, k) => { const m = document.getElementById('mkMsg'); if (!m) return; if (TU) TU.banner(m, k || 'info', t); else { m.textContent = t; m.className = 'mk-msg' + (k ? ' ' + k : ''); } };
  function syncButtons() { // side buttons (desktop) and the phone bar
    const done = !T || T.solved || T.shown;
    const s = document.getElementById('mkSol'); if (s) s.disabled = done;
    const h = document.getElementById('mkHint'); if (h) h.disabled = done || T.hints >= 2;
    if (bar) { bar.set('mkBSol', { disabled: done }); bar.set('mkBHint', { disabled: done || T.hints >= 2, label: T && T.hints ? 'Hint ' + T.hints + '/2' : 'Hint' }); }
  }
  // two hint levels: 1 = the piece to move, 2 = the arrow. Using a hint means the item does not count as found on the first try.
  function hint() {
    if (!canMove() || T.hints >= 2) return;
    T.hints++; T.sel = -1;
    const u = T.it.bestUci, from = sqIdx(u.slice(0, 2)), to = sqIdx(u.slice(2, 4)), p = T.S.board[from];
    if (T.hints === 1) { draw(); say('Hint: move the highlighted ' + (p ? NAMES[p[1]] : 'piece') + '.'); }
    else { draw(); say('Hint 2: play the move shown by the arrow.'); }
    syncButtons();
  }
  function retryItem() { // play the same position again (already graded: no second grade)
    if (!T) return;
    T.S = Chess.fromFEN(T.it.fen); T.solved = false; T.shown = false; T.tries = 0; T.hints = 0; T.last = null; T.sel = -1;
    draw({ arrows: [] }); say(yourTurn()); syncButtons();
  }
  // Options sheet (phones): everything that is not on the bar
  function openOptions(opener) {
    const R = TU.row, it = T && T.it;
    const html = () => TU.group('', [
      R({ act: 'retry', icon: 'rotate-ccw', label: 'Try this position again', hidden: !(T && (T.solved || T.shown)) }),
      R({ act: 'open', icon: 'external-link', label: 'Open in game', sub: 'See the whole game and its analysis', href: it && it.gid && it.inHist ? 'game.html?review=' + encodeURIComponent(it.gid) : null, hidden: !(it && it.gid && it.inHist) }),
      R({ act: 'flip', icon: 'refresh-cw', label: 'Flip board' }),
      R({ act: 'back', icon: 'arrow-left', label: 'Back to My mistakes', sub: 'End this session (' + (qi + 1) + ' of ' + queue.length + ')' })]) +
      TU.group('Sound', [R({ act: 'sfx', id: 'mkOptSfx', icon: 'volume-2', kind: 'switch', on: !(typeof window.getMuted === 'function' && window.getMuted()), label: 'Sound effects' })]);
    const sh = TU.sheet({ title: 'Options', html: html(), opener: opener || document.getElementById('mkOpt'), keep: ['sfx', 'flip'], on: {
      retry: retryItem, back: backHome,
      flip: () => { if (T) { T.flip = !T.flip; draw(); } },
      sfx: () => { if (typeof window.setMuted === 'function') window.setMuted(!(typeof window.getMuted === 'function' && window.getMuted())); sh.el.querySelector('.tr-sbody').innerHTML = html(); const f = document.getElementById('mkOptSfx'); if (f) f.focus(); }
    } });
  }
  // result sheet (shared TrainerUI card): Solved / Solution + the explanation text; Next, Try again, Open in game
  function showResult(kind, title, sub, text) {
    if (!TU) return;
    const it = T.it, last = qi + 1 >= queue.length;
    TU.result({ kind, title, sub, text, opener: document.getElementById('mkBNext') || document.getElementById('mkNext'),
      buttons: [{ act: 'next', label: last ? 'Finish session' : 'Next position', icon: last ? 'check' : '', primary: true },
        { act: 'again', label: 'Try again', icon: 'rotate-ccw' }, { act: 'board', label: 'See board', icon: 'eye' },
        { act: 'open', label: 'Open in game', icon: 'external-link', href: it.gid && it.inHist ? 'game.html?review=' + encodeURIComponent(it.gid) : '', hidden: !(it.gid && it.inHist), full: true }],
      on: { next, again: retryItem, board: () => {} } });
  }

  // ---------- board ----------
  const dcol = (sq) => (T.flip ? 7 - (sq & 7) : sq & 7), drow = (sq) => (T.flip ? 7 - (sq >> 3) : sq >> 3);
  function drawArrows(list) {
    const svg = document.getElementById('mkArrows'); if (!svg) return;
    svg.innerHTML = (list || []).map((a) => {
      const x1 = (dcol(a[0]) + .5) * 10, y1 = (drow(a[0]) + .5) * 10, x2 = (dcol(a[1]) + .5) * 10, y2 = (drow(a[1]) + .5) * 10;
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, hl = 3.4, ex = x2 - ux * hl, ey = y2 - uy * hl, px = -uy * 1.9, py = ux * 1.9;
      return `<g class="mk-arrow"><line x1="${x1 + ux * 1.2}" y1="${y1 + uy * 1.2}" x2="${ex}" y2="${ey}" stroke-width="1.5" stroke-linecap="round"/><polygon points="${x2},${y2} ${ex + px},${ey + py} ${ex - px},${ey - py}"/></g>`;
    }).join('');
  }
  function bestArrow() { const u = T.it.bestUci; return [[sqIdx(u.slice(0, 2)), sqIdx(u.slice(2, 4))]]; }
  const canMove = () => T && !T.solved && !T.shown;
  const targets = () => (T.sel >= 0 && canMove() ? Chess.legal(T.S).filter((m) => m.from === T.sel) : []);
  function draw(extra) {
    extra = extra || {};
    const b = document.getElementById('mkBoard'); if (!b) return;
    const st = T.S, tg = targets(), tset = new Set(tg.map((m) => m.to)), chk = Chess.inCheck(st) ? Chess.kingSq(st.board, st.turn) : -1;
    if (T.focus < 0) T.focus = T.flip ? 7 : 56;
    const hu = T.it.bestUci, hintSq = !canMove() || !T.hints ? [] : T.hints >= 2 ? [sqIdx(hu.slice(0, 2)), sqIdx(hu.slice(2, 4))] : [sqIdx(hu.slice(0, 2))];
    let h = '';
    for (let v = 0; v < 64; v++) {
      const sq = T.flip ? 63 - v : v, r = sq >> 3, c = sq & 7, p = st.board[sq];
      const cls = ['mk-sq', (r + c) % 2 ? 'd' : 'l'];
      if (T.last && (sq === T.last.from || sq === T.last.to)) cls.push('last');
      if (sq === T.sel) cls.push('sel');
      if (tset.has(sq)) cls.push(p ? 'can cap' : 'can');
      if (sq === chk) cls.push('chk');
      if (extra.bad === sq) cls.push('bad');
      if (extra.good === sq) cls.push('good');
      if (hintSq.includes(sq)) cls.push('hint');
      const rank = (v & 7) === 0 ? `<i class="mk-co r">${8 - (sq >> 3)}</i>` : '';
      const file = (v >> 3) === 7 ? `<i class="mk-co f">${'abcdefgh'[sq & 7]}</i>` : '';
      h += `<div class="${cls.join(' ')}" data-sq="${sq}" role="gridcell" tabindex="${sq === T.focus ? 0 : -1}" aria-label="${sqName(sq)}${p ? ' ' + (p[0] === 'w' ? 'white ' : 'black ') + NAMES[p[1]] : ''}${sq === T.sel ? ', selected' : ''}">${rank}${file}` +
        (p ? `<img src="pieces/${p[0] === 'w' ? 'white' : 'black'}_${NAMES[p[1]]}.png" alt="" draggable="false" style="height:${(HEIGHT[p[1]] / 400 * 88).toFixed(1)}%">` : '') + '</div>';
    }
    b.innerHTML = h;
    drawArrows(extra.arrows || (T.shown || T.solved || T.tries >= 2 || T.hints >= 2 ? bestArrow() : null));
  }
  function slide(m) {
    const b = document.getElementById('mkBoard'); if (!m || reduced() || !b || !b.clientWidth) return;
    const el = b.querySelector(`.mk-sq[data-sq="${m.to}"] img`); if (!el || !el.animate) return;
    const q = b.clientWidth / 8, dx = (dcol(m.from) - dcol(m.to)) * q, dy = (drow(m.from) - drow(m.to)) * q;
    el.animate([{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }, { transform: 'translate(-50%,-50%)' }], { duration: 260, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  function sqAt(x, y) {
    const b = document.getElementById('mkBoard'); if (!b) return -1;
    const r = b.getBoundingClientRect(); if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return -1;
    const c = Math.floor((x - r.left) / (r.width / 8)), w = Math.floor((y - r.top) / (r.height / 8)), v = w * 8 + c;
    return T.flip ? 63 - v : v;
  }
  const legalTo = (from, to) => Chess.legal(T.S).some((m) => m.from === from && m.to === to);
  function tapSquare(sq) { // keyboard path (Enter / Space on the focused square)
    if (!canMove()) return;
    const p = T.S.board[sq]; T.focus = sq;
    if (T.sel >= 0 && T.sel !== sq && legalTo(T.sel, sq)) { tryMove(T.sel, sq); if (canMove()) focusSq(sq); return; }
    if (p && p[0] === T.S.turn) { T.sel = T.sel === sq ? -1 : sq; if (T.sel >= 0) sound('pick'); } else T.sel = -1;
    draw(); focusSq(sq);
  }
  function focusSq(sq) { const el = document.querySelector(`#mkBoard .mk-sq[data-sq="${sq}"]`); if (el) el.focus(); }
  function bindBoard() {
    const b = document.getElementById('mkBoard'); let drag = null;
    b.addEventListener('pointerdown', (e) => {
      if (!canMove() || (e.button != null && e.button > 0)) return;
      const sq = sqAt(e.clientX, e.clientY); if (sq < 0) return;
      const p = T.S.board[sq];
      if (T.sel >= 0 && T.sel !== sq && legalTo(T.sel, sq)) { e.preventDefault(); tryMove(T.sel, sq); return; }
      if (p && p[0] === T.S.turn) {
        e.preventDefault();
        const wasSel = T.sel === sq; T.sel = sq; T.focus = sq; draw(); if (!wasSel) sound('pick');
        const img = b.querySelector(`.mk-sq[data-sq="${sq}"] img`);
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
      if (cancel) { draw(); return; }
      const to = sqAt(e.clientX, e.clientY);
      if (d.moved) { if (to >= 0 && to !== d.sq && legalTo(d.sq, to)) tryMove(d.sq, to, true); else draw(); }
      else if (d.wasSel) { T.sel = -1; draw(); }
    };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
    b.addEventListener('keydown', (e) => {
      const cur = +((e.target.closest && e.target.closest('.mk-sq')) || {}).dataset?.sq;
      if (!(cur >= 0)) return;
      const D = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (D) {
        e.preventDefault(); let c = dcol(cur) + D[0], r = drow(cur) + D[1]; c = Math.max(0, Math.min(7, c)); r = Math.max(0, Math.min(7, r));
        const v = r * 8 + c, sq = T.flip ? 63 - v : v; T.focus = sq;
        b.querySelectorAll('.mk-sq').forEach((x) => { x.tabIndex = +x.dataset.sq === sq ? 0 : -1; });
        const el = b.querySelector(`.mk-sq[data-sq="${sq}"]`); if (el) el.focus();
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapSquare(cur); }
      else if (e.key === 'Escape') { T.sel = -1; draw(); focusSq(cur); }
    });
  }

  function tryMove(from, to, dragged) {
    const it = T.it, ms = Chess.legal(T.S).filter((m) => m.from === from && m.to === to);
    if (!ms.length) return false;
    const m = ms.find((x) => MC.uciOf(x) === it.bestUci) || ms.find((x) => !x.promo || x.promo === 'Q') || ms[0];
    const uci = MC.uciOf(m); let san = uci;
    try { san = window.PGN && PGN.sanFull ? PGN.sanFull(m, T.S) : uci; } catch (e) { /* uci */ }
    T.sel = -1;
    if (MC.isCorrect(it, uci, san)) {
      const capd = !!T.S.board[m.to] || m.flag === 'ep';
      T.S = Chess.apply(T.S, m); T.last = m; T.solved = true;
      draw({ good: m.to, arrows: uci === it.bestUci ? [] : bestArrow() }); if (!dragged) slide(m);
      sound(capd ? 'capture' : 'move');
      const first = T.tries === 0 && !T.hints;
      grade(first);
      try { window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'mistake' } })); } catch (e) { /* ignore */ }
      setTimeout(() => sound('win'), 180);
      const alt = uci !== it.bestUci && san.replace(/[+#]/g, '') !== String(it.best).replace(/[+#]/g, '');
      const expl = san + (alt ? ' is as good as the engine move ' + it.best + '.' : ' is the best move here.') + (first ? ' This one moves up a box.' : ' It will come back soon for another go.');
      say((first ? 'Correct! ' : 'Got it. ') + expl, 'ok');
      afterDone();
      const mine = T; setTimeout(() => { if (T === mine && T.solved) showResult('ok', first ? 'Solved' : 'Got it', first ? 'Found on the first try' : (T.hints ? 'Solved with a hint' : 'Solved on a later try'), expl); }, reduced() ? 300 : 900);
    } else {
      T.tries++;
      draw({ bad: to }); shake();
      sound('lose');
      const same = it.playedUci && uci === it.playedUci;
      const base = same ? `${san} is the move you played in the game. Look for something better.` : `${san} is not the best here.`;
      say('Not quite, try again. ' + base + (T.tries >= 2 ? ' The arrow shows the best move: play it.' : ''), 'bad');
      grade(false); // a wrong first try sends the item back to box 1 (graded once per item)
    }
    return true;
  }
  function grade(right) {
    if (T.graded) return; T.graded = true; results.push(right);
    srs = loadSrs(); srs[T.it.key] = MC.grade(srs[T.it.key], right, Date.now());
    setJSON(SRS_KEY, MC.prune(srs, items.length ? items : queue));
  }
  function gradeIfNeeded() { if (T && !T.graded && (T.tries > 0 || T.shown)) grade(false); }
  function shake() {
    const b = document.getElementById('mkBoard'); if (!b || reduced()) return;
    b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
    if (navigator.vibrate) try { navigator.vibrate(50); } catch (e) { /* ignore */ }
  }
  function showSolution() {
    if (!T || T.solved || T.shown) return;
    const m = Chess.legal(T.S).find((x) => MC.uciOf(x) === T.it.bestUci); if (!m) return;
    grade(false);
    T.shown = true; T.sel = -1; T.S = Chess.apply(T.S, m); T.last = m;
    draw(); slide(m); sound('move');
    say(`The best move was ${T.it.best}. This position will come back soon.`);
    afterDone();
    showResult('bad', 'Solution shown', 'Not solved this time', `The best move was ${T.it.best}` + (T.it.played ? ` (you played ${T.it.played}).` : '.') + ' This position will come back soon.');
  }
  function afterDone() {
    syncButtons();
    const n = document.getElementById('mkNext'); if (n && n.offsetParent) n.focus();
  }
  function next() {
    if (TU) TU.close();
    gradeIfNeeded();
    qi++;
    if (qi < queue.length) { trainer(); return; }
    summary();
  }

  // ================================================================ SUMMARY
  function summary() {
    view = 'done'; setRun(false);
    const right = results.filter(Boolean).length, tot = queue.length, c = MC.counts(items, loadSrs(), Date.now());
    root.innerHTML = `${head()}<section class="card mk-done"><div class="mk-emptyart">${(right === tot && window.Shell && Shell.art && Shell.art('trophy')) || I(right === tot ? 'trophy' : 'target')}</div>
<h2>Session complete</h2><p>${right} of ${tot} found on the first try.${right === tot && tot ? ' Clean sweep!' : ''}</p>
<div class="mk-stats"><div class="mk-stat due"><b>${c.due}</b><span>still due today</span></div><div class="mk-stat learned"><b>${c.learned}</b><span>learned</span></div><div class="mk-stat total"><b>${c.total}</b><span>total</span></div></div>
<div class="btnrow"><button type="button" class="btn primary" id="mkAgain">${I('repeat')} ${c.due ? 'Train again' : 'Practise more'}</button><a class="btn" href="practice.html">Back to Practice</a><button type="button" class="btn" id="mkHome">All my mistakes</button></div></section>`;
    if (right === tot && tot) sound('win');
    root.querySelector('#mkAgain').onclick = () => { items = loadItems(); startSession(); };
    root.querySelector('#mkHome').onclick = home;
    root.querySelector('#mkAgain').focus();
  }

  // refresh the list when an analysis finishes in another tab / this page
  window.addEventListener('chess:analysis', () => { if (view === 'home') home(); });
  window.addEventListener('storage', (e) => { if (view === 'home' && e.key && (e.key.startsWith('chessAna') || e.key === TACTICS_KEY || e.key === SRS_KEY)) home(); });
  if (!startWeekly()) {
    home();
    // mistakes.html?start=due (Home and Practice): straight into a session
    if (items.length && new URLSearchParams(location.search).get('start') === 'due') startSession();
  }
})();
