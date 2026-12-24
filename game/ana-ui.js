/* ana-ui.js - analyze.html only, loaded LAST (after app.js and sf-ui.js; classic script sharing their global scope: positions, moves,
   sans, view, cfg, gameId, startFen, SET, render(), goto(), modal(), toast(), anaLoadText(), exOn(), exMove(), explore ...).
   Adds to the analysis board:
     A. start hub (#anaHub): paste PGN/FEN, set up position, new analysis, My Games, saved analyses, "continue where you left off"
     B. position editor (#setupEd, logic in setup-core.js): palette + eraser, tap / drag / keyboard, side to move, castling, ep, FEN
     C. title row (#anaHead: "White – Black *" + pencil, explorer, settings), settings sheet, opening name (#anaOpen), phone eval bar
     D. Options rows (review-ui.js anaOptions calls anaUiAct): new analysis, edit position, practice vs computer, save / load previous,
        share, copy PGN / FEN
     E. opening explorer (#anaExp, Lichess masters via explorer-core.js; offline -> the local opening book)
   Hooks called from elsewhere: anaUiPaint (review-ui.js gbPaint, after every render), anaUiAct (Options rows), anaExpToggle (bar slot),
   anaHubClose (load dialog), anaMetaDecorate (app.js currentGame), anaMetaFromGame (app.js anaLoadText). */
const AU_META = 'chessAnaMeta', AU_SESS = 'chessAnaSessions', AU_EXP = 'chessAnaExp', AU_SESS_MAX = 30;
const AU = { ready: false, exp: false, expKey: '', expShow: null, expT: 0, expRetry: 0, client: null, hubReturn: null, edReturn: null };
const auIc = (n, cls, label) => (window.Icon ? Icon(n, cls, label) : '');
const auStd = () => !!(positions && positions[0]) && SetupCore.isStandardStart(Chess.toFEN(positions[0], 1));
const auSaved = (m) => (m.illegal ? { u: auUci(m), why: m.illegal, flag: m.flag || null } : auUci(m)); // a move in a saved analysis
const auUci = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
const auPhone = () => window.matchMedia && matchMedia('(max-width:700px) and (orientation:portrait)').matches;
const auSan = (s) => String(s || '').replace(/[+#!?]+$/g, '');
const auFull = () => Math.floor((view + (positions[0].turn === 'b' ? 1 : 0)) / 2) + 1; // full-move number of the viewed position

// ---------------------------------------------------------------- C. title: player names + result (per analysis board = per gameId)
function auMeta() { const m = window.Store ? Store.getJSON(AU_META, null) : null; return m && m.id === gameId ? m : { id: gameId, w: '', b: '', res: '*' }; }
function auMetaSet(m) { m.id = gameId; if (window.Store) Store.setJSON(AU_META, { id: gameId, w: String(m.w || '').slice(0, 60), b: String(m.b || '').slice(0, 60), res: ['1-0', '0-1', '1/2-1/2'].includes(m.res) ? m.res : '*' }); }
function anaMetaFromGame(g) { // app.js anaLoadText: names and result from the PGN tags ('?' = unknown)
  const t = (g && g.tags) || {}, v = (x) => (x && x !== '?' ? String(x) : '');
  auMetaSet({ w: v(t.White), b: v(t.Black), res: g && g.result });
}
function anaMetaDecorate(g) { // app.js currentGame on the analysis board: PGN tags from the title
  const m = auMeta();
  if (m.w) g.tags.White = m.w; if (m.b) g.tags.Black = m.b;
  if (g.result === '*' && m.res && m.res !== '*') g.result = m.res;
  return g;
}
function auTitle() {
  const m = auMeta(), res = typeof resCode === 'function' && resCode() !== '*' ? resCode() : m.res || '*';
  if (!m.w && !m.b && !auStd()) return { t: 'Custom position', res };
  return { t: `${m.w || 'White'} – ${m.b || 'Black'}`, res };
}
function auTitleSheet() {
  const m = auMeta(), opt = (v, t) => `<option value="${v}"${m.res === v ? ' selected' : ''}>${t}</option>`;
  modal({ title: 'Game details', cls: 'optsheet au-form', kind: 'anatitle', html:
    `<label for="auW">White</label><input type="text" id="auW" maxlength="60" autocomplete="off" placeholder="White" value="${esc(m.w)}">` +
    `<label for="auB">Black</label><input type="text" id="auB" maxlength="60" autocomplete="off" placeholder="Black" value="${esc(m.b)}">` +
    `<label for="auR">Result</label><select id="auR">${opt('*', '* (unknown / in progress)')}${opt('1-0', '1-0 (White won)')}${opt('0-1', '0-1 (Black won)')}${opt('1/2-1/2', '½-½ (draw)')}</select>` +
    `<div class="uilist au-mt"><button type="button" class="uirow" data-o="paste"><i class="uirow-i">${auIc('clipboard-paste')}</i><span class="uirow-t">Paste PGN or FEN<span class="uirow-s">Load another game or position</span></span></button></div>`,
    buttons: [{ text: 'Save', cls: 'primary', close: false, fn: () => { const v = { w: $('auW').value.trim(), b: $('auB').value.trim(), res: $('auR').value }; closeModal(); auMetaSet(v); render(); toast('Title saved'); } }, { text: 'Cancel' }],
    init(b) { b.querySelector('[data-o="paste"]').onclick = () => { closeModal(); anaLoadDialog(); }; } });
}

// ---------------------------------------------------------------- C. settings sheet (saved at once: chessSettings, chessAnaLines, chessMuted)
function auSettings() {
  const lv = $('anaLv'), eng = $('anaEng'), note = $('anaEngNote'), muted = () => (window.getMuted ? getMuted() : false);
  const seg = (o, cur, opts, dis) => `<span class="seg" role="radiogroup">${opts.map(([k, t]) => `<button type="button" role="radio" data-o="${o}" data-v="${k}" aria-checked="${String(k) === String(cur)}" class="${String(k) === String(cur) ? 'on' : ''}"${dis ? ' disabled' : ''}>${t}</button>`).join('')}</span>`;
  const segRow = (icon, t, sub, h) => `<div class="uirow uiseg" role="group" aria-label="${t}"><i class="uirow-i">${auIc(icon)}</i><span class="uirow-t">${t}${sub ? `<span class="uirow-s">${esc(sub)}</span>` : ''}</span>${h}</div>`;
  const html = gbSwitch('sound', muted() ? 'volume-x' : 'volume-2', 'Sounds', !muted()) +
    gbSwitch('evalbar', 'chart-column', 'Evaluation bar', SET.evalbar !== false) +
    gbSwitch('arrows', 'eye', 'Suggestion arrows', SET.anaArrows !== false, 'The engine’s best move') +
    gbSwitch('threat', 'triangle-alert', 'Threat arrows', SET.anaThreat !== false, 'What the other side threatens (red)') +
    gbSwitch('lines', 'activity', 'Engine lines', document.body.classList.contains('ana-lines'), 'The lines panel with the depth reached') +
    segRow('list', 'Number of lines', '', seg('n', anaLinesN(), [[1, '1'], [2, '2'], [3, '3']])) +
    segRow('gauge', 'Strength', '', seg('lvl', lv ? lv.value : 'normal', Object.entries(AnaCore.LEVELS).map(([k, v]) => [k, v.label]))) +
    (eng ? segRow('cpu', 'Engine', note ? note.textContent.replace(/^Engine:\s*/, '') : '', seg('eng', eng.value, [['sf', 'Stockfish'], ['bi', 'Built-in']], eng.disabled)) : '');
  modal({ title: 'Analysis settings', cls: 'optsheet', kind: 'anaset', html: `<div class="uilist">${html}</div>`, buttons: [{ text: 'Done', cls: 'primary' }],
    init(bd) {
      bd.onclick = (e) => {
        const x = e.target.closest('[data-o]'); if (!x || x.disabled) return;
        const o = x.dataset.o, flip = (on) => x.setAttribute('aria-checked', String(!!on));
        if (o === 'sound') { const b = $('muteBtn2'); if (b) b.click(); flip(!muted()); const i = x.querySelector('.uirow-i'); if (i) i.innerHTML = auIc(muted() ? 'volume-x' : 'volume-2'); }
        else if (o === 'evalbar') { SET.evalbar = SET.evalbar === false; applySettings(); saveSettings(); flip(SET.evalbar); render(); }
        else if (o === 'arrows') { anaArrowsSet(SET.anaArrows === false); flip(SET.anaArrows !== false); }
        else if (o === 'threat') { SET.anaThreat = SET.anaThreat === false; saveSettings(); anaArrowsPaint(); flip(SET.anaThreat); }
        else if (o === 'lines') { anaLinesSet(!document.body.classList.contains('ana-lines')); flip(document.body.classList.contains('ana-lines')); auPaintClasses(); }
        else if (o === 'n' || o === 'lvl' || o === 'eng') {
          if (o === 'n') { SET.anaN = +x.dataset.v; saveSettings(); anaKey = ''; analyze(); }
          else { const sel = o === 'lvl' ? lv : eng; if (!sel || sel.disabled) return; sel.value = x.dataset.v; sel.dispatchEvent(new Event('change')); }
          x.parentNode.querySelectorAll('button').forEach((y) => { const on = y === x; y.classList.toggle('on', on); y.setAttribute('aria-checked', String(on)); });
        }
      };
    } });
}

// ---------------------------------------------------------------- C. title row, opening name, phone eval bar (painted after every render)
function auBuild() {
  const panel = $('panel'), col = $('boardCol'); if (!panel || !col) return false;
  const head = document.createElement('div'); head.id = 'anaHead';
  head.innerHTML = `<button type="button" id="anaTitle" class="ah-title"><span class="ah-t"></span> <span class="ah-r"></span><i class="ah-pen">${auIc('pencil')}</i></button>` +
    `<button type="button" class="ah-scan" id="anaScanBtn" aria-label="Scan a board" title="Scan a board">${auIc('camera')} <span>Scan<span class="ah-long"> a board</span></span></button>` +
    `<button type="button" class="ah-b" id="anaExpBtn" aria-pressed="false" aria-label="Opening explorer" title="Opening explorer">${auIc('book-open')}</button>` +
    `<button type="button" class="ah-b" id="anaSetBtn" aria-label="Analysis settings" title="Analysis settings">${auIc('settings')}</button>` +
    '<div id="anaEvalH" aria-hidden="true"><i></i></div>';
  panel.insertBefore(head, panel.firstChild);
  const op = document.createElement('div'); op.id = 'anaOpen'; op.setAttribute('aria-live', 'polite');
  const slim = $('gSlim'); col.insertBefore(op, slim ? slim.nextSibling : null);
  const ex = document.createElement('div'); ex.id = 'anaExp'; ex.setAttribute('role', 'region'); ex.setAttribute('aria-label', 'Opening explorer');
  const box = $('anaBox'); panel.insertBefore(ex, box ? box.nextSibling : null);
  $('anaTitle').onclick = auTitleSheet; $('anaSetBtn').onclick = auSettings; $('anaExpBtn').onclick = anaExpToggle; $('anaScanBtn').onclick = auScan;
  op.addEventListener('click', (e) => { if (e.target.closest('[data-au="main"]') && exOn()) exEnd(false); });
  ex.addEventListener('click', auExpClick);
  return true;
}
function auPaintClasses() {
  const b = document.body;
  b.classList.toggle('ana-exp', AU.exp);
  b.classList.toggle('ana-lines-off', (window.Store ? Store.get('chessAnaLines') : null) === '0'); // desktop: the lines panel only hides when you switched it off
  ['gbExp', 'anaExpBtn'].forEach((id) => { const e = $(id); if (e) e.setAttribute('aria-pressed', String(AU.exp)); });
}
function auOpeningText() {
  const std = auStd(), fen = Chess.toFEN(cur(), 1), hit = AU.client ? AU.client.cached(fen) : null, exName = hit && hit.opening ? hit.opening.name : '';
  if (view === 0 && !exName) return std ? 'Starting position' : 'Custom position';
  if (exName) return exName;
  if (!std) return 'Custom position';
  const bk = ExplorerCore.openingOf(sans.slice(0, view));
  return bk ? bk.name : 'Starting position';
}
function anaUiPaint() {
  if (!AU.ready || !positions) return;
  const t = auTitle(), tt = $('anaTitle');
  if (tt) { tt.querySelector('.ah-t').textContent = t.t; tt.querySelector('.ah-r').textContent = t.res; tt.setAttribute('aria-label', `Edit title: ${t.t} ${t.res}`); }
  const op = $('anaOpen');
  if (op) {
    const name = auOpeningText();
    const h = exOn() && explore ? `<button type="button" class="ao-main" data-au="main" title="Back to the main line (Esc)">${auIc('undo-2')} Main line</button><span class="ao-t">Side line ${esc(ExploreCore.branchHead(explore.base, explore.off, explore.stash.sans[explore.base - 1]).replace(/^From /, 'from '))}, ${esc(name)}</span>`
      : `<span class="ao-t">${esc(name)}</span>`;
    if (op.dataset.h !== h) { op.innerHTML = h; op.dataset.h = h; }
  }
  const ev = $('anaEvalH');
  if (ev) { // phones: a thin horizontal evaluation bar under the title (the vertical bar does not fit next to a full-width board)
    const e = rvEvalNow() || anaEval, pct = !e ? 50 : e.mate != null ? (e.cp >= 0 ? 100 : 0) : 50 + 50 * Math.tanh(e.cp / 600);
    ev.firstChild.style.transform = `scaleX(${(pct / 100).toFixed(3)})`; ev.classList.toggle('flip', !!flipped);
  }
  auPaintClasses();
  if (AU.exp) auExpUpdate();
}

// ---------------------------------------------------------------- E. opening explorer
function anaExpToggle() {
  AU.exp = !AU.exp; if (window.Store) Store.set(AU_EXP, AU.exp ? '1' : '0');
  AU.expKey = ''; auPaintClasses();
  if (AU.exp) { AU.expScroll = !auPhone(); auExpUpdate(); auExpScroll(); }
}
function auExpScroll() { // desktop: bring the explorer into the panel's view (again once the answer has filled it)
  const p = $('anaExp'), pn = $('panel'); if (!AU.expScroll || !p || !pn) return;
  pn.scrollTop += p.getBoundingClientRect().top - pn.getBoundingClientRect().top;
  if (AU.expShow && !AU.expShow.loading) AU.expScroll = false;
}
function auExpUpdate() {
  const fen = Chess.toFEN(cur(), auFull()), key = ExplorerCore.cacheKey(fen);
  if (key === AU.expKey) return;
  AU.expKey = key; clearTimeout(AU.expT);
  const hit = AU.client.cached(fen);
  if (hit) { AU.expShow = { key, ok: true, data: hit }; auExpRender(); return; }
  AU.expShow = { key, loading: true }; auExpRender();
  AU.expT = setTimeout(() => {
    if (AU.expKey !== key || !AU.exp) return;
    if (navigator.onLine === false) { AU.expShow = { key, ok: false, reason: 'offline' }; auExpRender(); return; }
    AU.client.get(fen).then((r) => {
      if (AU.expKey !== key || !r || r.reason === 'stale') return;
      AU.expShow = Object.assign({ key }, r); auExpRender();
      if (r.ok) anaUiPaint(); // the opening name may come from the answer
      if (r.reason === 'ratelimit') { clearTimeout(AU.expRetry); AU.expRetry = setTimeout(() => { if (AU.exp && AU.expKey === key) { AU.expKey = ''; auExpUpdate(); } }, (r.wait || ExplorerCore.RETRY_MS) + 250); }
    });
  }, ExplorerCore.DEBOUNCE_MS);
}
function auExpRow(i, san, cells, label, cls) {
  return `<button type="button" class="ax-row${cls ? ' ' + cls : ''}" data-san="${esc(san)}" aria-label="${esc(label)}">${cells}</button>`;
}
function auExpRender() {
  const box = $('anaExp'); if (!box) return;
  const S = AU.expShow || {}, off = positions[0].turn === 'b' ? 1 : 0, num = (san) => ExploreCore.plyLabel(view, off, san);
  let h = `<div class="ax-head"><span class="ax-t">${auIc('book-open')} Opening explorer</span><span class="ax-src">Master games from lichess.org</span>` +
    `<button type="button" class="ax-x" data-ax="close" aria-label="Close the explorer">${auIc('x')}</button></div>`;
  const name = S.ok && S.data.opening ? S.data.opening : null;
  if (name) h += `<div class="ax-name">${name.eco ? `<b>${esc(name.eco)}</b> ` : ''}${esc(name.name)}</div>`;
  const book = () => { // offline / blocked: the moves of the built-in opening book (only from the usual start position)
    const L = auStd() ? ExplorerCore.bookMoves(sans.slice(0, view), (window.ReviewCore && ReviewCore.BOOK_LINES) || []) : [];
    if (!L.length) return '<div class="ax-note sub">No book moves from this position.</div>';
    return `<div class="ax-list" role="list">${L.map((x, i) => auExpRow(i, x.san, `<span class="ax-san">${esc(num(x.san))}</span><span class="ax-book">${auIc('book-open')} Book move</span>`, `Play ${x.san}, a book move`, 'book')).join('')}</div>`;
  };
  if (S.loading) h += `<div class="uiloading ax-load" role="status"><span class="uispin" aria-hidden="true"></span><span>Looking up master games…</span></div>`;
  else if (S.ok) {
    const M = S.data.moves;
    if (!M.length) h += `<div class="ax-note sub">No master games from this position.</div>${auStd() ? book() : ''}`;
    else {
      h += `<div class="ax-cols" aria-hidden="true"><span>Move</span><span>Games</span><span>White, draw, black</span><span>Rating</span></div><div class="ax-list" role="list">`;
      h += M.map((m, i) => {
        const seg = (c, v) => `<i class="${c}" style="width:${v}%">${v >= 14 ? `<b>${v}</b>` : ''}</i>`;
        return auExpRow(i, m.san, `<span class="ax-san">${esc(num(m.san))}</span><span class="ax-n">${esc(ExplorerCore.fmtCount(m.games))}</span><span class="ax-bar">${seg('w', m.w)}${seg('d', m.d)}${seg('b', m.b)}</span><span class="ax-avg">${m.avg ? m.avg : '–'}</span>`,
          `Play ${m.san}: ${m.games} games, White wins ${m.w}%, draws ${m.d}%, Black wins ${m.b}%${m.avg ? ', average rating ' + m.avg : ''}`);
      }).join('') + '</div>';
    }
  } else {
    const why = S.reason === 'ratelimit' ? 'lichess.org asked us to slow down: trying again in about a minute.' : S.reason === 'timeout' ? 'lichess.org did not answer in time.' : S.reason === 'offline' ? 'You are offline.' : 'The master games could not be loaded.';
    h += `<div class="ax-note sub" role="status">${auIc('wifi-off')} ${esc(why)} Showing the built-in opening book.</div>${book()}`;
  }
  box.innerHTML = h; auExpScroll();
}
function auExpClick(e) {
  if (e.target.closest('[data-ax="close"]')) { if (AU.exp) anaExpToggle(); return; }
  const r = e.target.closest('.ax-row'); if (!r) return;
  const s = cur(), L = legalHere(), want = auSan(r.dataset.san);
  const m = L.find((x) => auSan(PGN.san(x, s, L)) === want);
  if (m) anaPlayMove(m); else toast('That move is not legal here');
}

// ---------------------------------------------------------------- D. saved analyses (localStorage chessAnaSessions, newest first, at most 30)
function auSessions() { const l = window.Store ? Store.getJSON(AU_SESS, []) : []; return Array.isArray(l) ? l.filter((x) => x && typeof x.id === 'string' && typeof x.fen === 'string' && Array.isArray(x.mv)) : []; }
function auSave() {
  const ex = exOn() && explore, mainMv = ex ? explore.stash.moves : moves, m = auMeta();
  const e = { v: 1, id: String(gameId), t: Date.now(), fen: Chess.toFEN(positions[0], 1), mv: mainMv.map(auSaved), view: ex ? explore.base : view,
    w: m.w || '', b: m.b || '', res: m.res || '*', side: ex ? { base: explore.base, mv: moves.slice(explore.base).map(auUci) } : null, n: mainMv.length };
  const list = [e].concat(auSessions().filter((x) => x.id !== e.id)).slice(0, AU_SESS_MAX);
  let ok = window.Store && Store.setJSON(AU_SESS, list);
  if (!ok && window.Store) { for (let k = list.length - 1; k > 0 && !ok; k--) { list.pop(); ok = Store.setJSON(AU_SESS, list); } } // storage full: drop the oldest
  toast(ok ? (e.side ? 'Analysis saved (with the side line)' : 'Analysis saved') : 'Could not save: storage is full or blocked');
}
function auSessTitle(x) { return `${x.w || 'White'} – ${x.b || 'Black'}`; }
function auLoadSession(x) {
  try {
    const start = Chess.fromFEN(x.fen), mv = []; let s = start;
    for (const u of x.mv) { const m = u && u.why ? PGN.illegalMove(s, { from: SetupCore.squareIndex(String(u.u).slice(0, 2)), to: SetupCore.squareIndex(String(u.u).slice(2, 4)), promo: String(u.u).slice(4).toUpperCase(), flag: u.flag }, u.why) : Chess.legal(s).find((y) => auUci(y) === u); if (!m) break; mv.push(m); s = Chess.apply(s, m); }
    const g = { start, moves: mv, tags: { White: x.w || 'White', Black: x.b || 'Black' }, result: x.res || '*' };
    const r = anaLoadText(PGN.build(g)); if (!r.ok) { toast(r.error || 'Could not open that analysis'); return; }
    gameId = x.id; auMetaSet({ w: x.w, b: x.b, res: x.res }); saveGame();
    if (x.side && x.side.mv && x.side.mv.length && x.side.base < positions.length - 1) {
      goto(x.side.base);
      for (const u of x.side.mv) { const m = legalHere().find((y) => auUci(y) === u); if (!m) break; noAnimNext = true; exMove(m); }
      noAnimNext = false;
    } else goto(Math.max(0, Math.min(positions.length - 1, x.view | 0)));
    auHubClose(); render();
  } catch (e) { toast('Could not open that analysis'); }
}
function auPrevSheet() {
  const L = auSessions();
  const row = (x, i) => `<div class="uirow as-row"><button type="button" class="as-open" data-i="${i}"><i class="uirow-i">${auIc('book-marked')}</i><span class="uirow-t">${esc(auSessTitle(x))} <span class="uirow-v">${esc(x.res || '*')}</span>` +
    `<span class="uirow-s">${esc(new Date(x.t).toLocaleDateString())}, ${x.n || x.mv.length} move${(x.n || x.mv.length) === 1 ? '' : 's'}${x.side ? ', side line' : ''}${SetupCore.isStandardStart(x.fen) ? '' : ', custom start'}</span></span></button>` +
    `<button type="button" class="as-del" data-d="${i}" aria-label="Delete ${esc(auSessTitle(x))}, ${esc(new Date(x.t).toLocaleDateString())}" title="Delete">${auIc('trash-2')}</button></div>`;
  modal({ title: 'Saved analyses', cls: 'optsheet', kind: 'anaprev', html: L.length ? `<div class="uilist">${L.map(row).join('')}</div>` : (window.Shell ? Shell.empty('book-marked', 'No saved analyses yet', '', 'Use Options › Save analysis to keep one here.') : '<p class="sub">No saved analyses yet.</p>'),
    buttons: [{ text: 'Close' }],
    init(b) {
      b.onclick = (e) => {
        const o = e.target.closest('.as-open'), d = e.target.closest('.as-del');
        if (o) { const x = L[+o.dataset.i]; closeModal(); if (x) auLoadSession(x); }
        else if (d) { const x = L[+d.dataset.d]; if (!x || !confirm(`Delete "${auSessTitle(x)}"?`)) return; Store.setJSON(AU_SESS, auSessions().filter((y) => !(y.id === x.id && y.t === x.t))); auPrevSheet(); }
      };
    } });
}

// ---------------------------------------------------------------- D. share, practice vs computer
function auShare() {
  const pgn = PGN.build(currentGame()), t = auTitle();
  if (navigator.share) navigator.share({ title: `${t.t} ${t.res}`, text: pgn }).catch((e) => { if (!e || e.name !== 'AbortError') copyText(pgn, 'PGN copied'); });
  else copyText(pgn, 'PGN copied');
}
function auPractice() {
  const s = cur(), st = Chess.status(s);
  if (st === 'checkmate' || st === 'stalemate') return toast('The game is already over in this position');
  const v = SetupCore.validate({ board: s.board, turn: s.turn }); if (!v.ok) return toast(v.error);
  const fen = Chess.toFEN(s, auFull());
  let bot = (window.Store && Store.get('chessBot')) || BOTS[2].id; if (!BOTS.some((b) => b.id === bot)) bot = BOTS[2].id;
  let col = s.turn;
  const seg = () => `<span class="seg" role="radiogroup" aria-label="You play">${[['w', 'White'], ['b', 'Black']].map(([k, t]) => `<button type="button" role="radio" data-col="${k}" aria-checked="${col === k}" class="${col === k ? 'on' : ''}">${t}${k === s.turn ? ' (to move)' : ''}</button>`).join('')}</span>`;
  modal({ title: 'Practice vs computer', cls: 'optsheet', kind: 'anapractice', html:
    `<div class="uilist"><div class="uirow uiseg"><i class="uirow-i">${auIc('user')}</i><span class="uirow-t">You play<span class="uirow-s">From this position, no clock</span></span>${seg()}</div></div>` +
    `<div class="uilist-h">Opponent</div><div class="uilist" role="radiogroup" aria-label="Opponent">${BOTS.map((b) => `<button type="button" class="uirow" role="radio" data-bot="${esc(b.id)}" aria-checked="${b.id === bot}"><i class="uirow-i au-av">${window.avatarHtml ? avatarHtml(b) : esc(b.avatar)}</i><span class="uirow-t">${esc(b.name)}<span class="uirow-s">≈ ${esc(b.elo)}</span></span><span class="uiradio"></span></button>`).join('')}</div>`,
    buttons: [{ text: 'Start game', cls: 'primary', icon: 'play', fn: () => { if (window.Store) Store.set('chessBot', bot); location.href = `game.html?new=bot&bot=${encodeURIComponent(bot)}&color=${col}&tc=none&fen=${encodeURIComponent(fen)}`; } }, { text: 'Cancel' }],
    init(b) {
      b.onclick = (e) => {
        const c = e.target.closest('[data-col]'), r = e.target.closest('[data-bot]');
        if (c) { col = c.dataset.col; b.querySelectorAll('[data-col]').forEach((y) => { const on = y === c; y.classList.toggle('on', on); y.setAttribute('aria-checked', String(on)); }); }
        if (r) { bot = r.dataset.bot; b.querySelectorAll('[data-bot]').forEach((y) => y.setAttribute('aria-checked', String(y === r))); }
      };
      const on = b.querySelector('[data-bot][aria-checked="true"]'); if (on && on.scrollIntoView) try { on.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    } });
}

// ---------------------------------------------------------------- D. Options rows (review-ui.js anaOptions) + shared overlay helpers
function anaUiAct(a) {
  if (a === 'hub') auHubOpen(false);
  else if (a === 'edit') auEditorOpen(Chess.toFEN(cur(), auFull()), cur().castle);
  else if (a === 'practice') auPractice();
  else if (a === 'scan') auScan();
  else if (a === 'save') auSave();
  else if (a === 'prev') auPrevSheet();
  else if (a === 'share') auShare();
  else if (a === 'cpgn') copyText(PGN.build(currentGame()), 'PGN copied');
  else if (a === 'cfen') copyText(Chess.toFEN(cur(), auFull()), 'FEN copied');
  else if (a === 'settings') auSettings();
}
function auOverlayKeys(root, onEsc) { // keys inside a full-screen layer never reach the analysis board behind it (app.js / review-ui.js document listeners)
  root.addEventListener('keydown', (e) => {
    if ($('modal').style.display === 'flex') return;
    if (e.key === 'Escape') { e.preventDefault(); onEsc(); }
    else if (e.key === 'Tab') trapTab(root, e);
    e.stopPropagation();
  });
}

// ---------------------------------------------------------------- A. start hub
function auHubOpen(auto) {
  let hub = $('anaHub');
  if (!hub) {
    hub = document.createElement('div'); hub.id = 'anaHub'; hub.className = 'au-layer'; hub.setAttribute('role', 'dialog'); hub.setAttribute('aria-modal', 'true'); hub.setAttribute('aria-labelledby', 'anaHubT'); hub.hidden = true;
    document.body.appendChild(hub);
    auOverlayKeys(hub, auHubClose);
    hub.addEventListener('click', (e) => {
      if (e.target === hub) return auHubClose();
      const r = e.target.closest('[data-h]'); if (!r) return;
      const a = r.dataset.h;
      if (a === 'close' || a === 'cont') auHubClose();
      else if (a === 'paste') anaLoadDialog();
      else if (a === 'setup') auEditorOpen(SetupCore.START_FEN);
      else if (a === 'scan') auScan();
      else if (a === 'new') { auHubClose(); startGame({ mode: 'two', color: 'w', tc: null, ana: true }); toast('New analysis'); }
      else if (a === 'prev') auPrevSheet();
    });
  }
  const n = auSessions().length, has = positions && (moves.length || !auStd() || exOn()), t = auTitle();
  const row = (h, icon, title, sub, tag) => `<${tag || 'button type="button"'} class="uirow ah-row" data-h="${h}"${tag ? ' href="history.html"' : ''}><i class="uirow-i ah-ic">${auIc(icon)}</i><span class="uirow-t">${title}<span class="uirow-s">${sub}</span></span></${tag ? 'a' : 'button'}>`;
  hub.innerHTML = `<div class="ah-card"><header class="uihead ah-head"><a class="uihead-b" href="history.html" aria-label="Back to My Games">${auIc('arrow-left')}</a><h1 id="anaHubT">${auIc('microscope')} Analysis</h1>` +
    `<button type="button" class="uihead-b" data-h="close" aria-label="Show the board" title="Show the board">${auIc('x')}</button></header>` +
    (has ? `<div class="uilist ah-list ah-cont">${row('cont', 'play', 'Continue where you left off', `${esc(t.t)}, ${moves.length} move${moves.length === 1 ? '' : 's'}`)}</div>` : '') +
    `<div class="uilist ah-list">` + row('paste', 'clipboard-paste', 'Paste PGN or FEN', 'Import any game or position') +
    row('scan', 'camera', 'Scan a board', 'Read the position from a photo') +
    row('setup', 'pencil', 'Set up position', 'Place the pieces, then analyse') + row('new', 'microscope', 'New analysis', 'Start with a new board') +
    row('games', 'history', 'My games', 'Pick a finished game to analyse', 'a') +
    row('prev', 'book-marked', 'Load previous', n ? `${n} saved analys${n === 1 ? 'is' : 'es'}` : 'Your saved analyses') + '</div>' +
    `<p class="ah-foot sub">The board is one tap away: ${auIc('x')} shows it.</p></div>`;
  if (hub.hidden) AU.hubReturn = document.activeElement;
  hub.hidden = false; document.body.classList.add('au-hub-open');
  const card = hub.querySelector('.ah-card'); card.tabIndex = -1; // focus inside the dialog (Tab reaches the rows)
  const foc = () => { try { card.focus({ preventScroll: true }); } catch (e) {} };
  if (auto) hub.ownerDocument.addEventListener('keydown', () => { if (!hub.hidden && !hub.contains(document.activeElement)) foc(); }, { once: true, capture: true }); // the page opened with it: no focus ring around the list until a key is used
  else setTimeout(foc, 30);
}
function anaHubClose() { auHubClose(); }
function auHubClose() {
  const hub = $('anaHub'); if (!hub || hub.hidden) return;
  hub.hidden = true; document.body.classList.remove('au-hub-open');
  const r = AU.hubReturn; AU.hubReturn = null;
  if (r && r.focus && document.contains(r) && r !== document.body) { try { r.focus(); } catch (e) {} } else { const g = $('gbOpt'); if (g && auPhone()) try { g.focus({ preventScroll: true }); } catch (e) {} }
}

// ---------------------------------------------------------------- "Scan a board": scan-ui.js, loaded when it is first opened
let auScanT = null;
function auScan() {
  const js = (src) => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = () => { e.remove(); no(new Error(src)); }; document.head.appendChild(e); });
  const css = () => new Promise((ok, no) => { const e = document.createElement('link'); e.rel = 'stylesheet'; e.href = 'scan.css'; e.onload = ok; e.onerror = () => { e.remove(); no(new Error('scan.css')); }; document.head.appendChild(e); });
  if (!auScanT) auScanT = Promise.all([css(), js('scan-core.js').then(() => js('scan-ui.js'))]);
  auScanT.then(() => ScanUI.open(), () => { auScanT = null; toast('Could not open the scanner. Check your connection.'); });
}

// ---------------------------------------------------------------- B. position editor
const ED = { board: Array(64).fill(null), turn: 'w', off: {}, ep: -1, tool: null, flip: false, sel: -1, kb: 60, drag: null, noClick: null };
const ED_PIECES = ['K', 'Q', 'R', 'B', 'N', 'P'], ED_NAME = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };
const edImg = (p) => `pieces/${p[0] === 'w' ? 'white' : 'black'}_${({ K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' })[p[1]]}.png`;
function edPos() { return { board: ED.board, turn: ED.turn, castle: SetupCore.deriveCastle(ED.board, ED.off), ep: ED.ep, half: 0, full: 1 }; }
function edFen() { return SetupCore.toFen(edPos()); }
function edEpList() { return SetupCore.epCandidates(ED.board, ED.turn, Chess); }
function edLoadFen(fen, castle) {
  const r = SetupCore.parseFen(fen); if (!r.ok) return r;
  const p = r.pos, av = SetupCore.castleAvail(p.board), c = castle || p.castle;
  ED.board = p.board; ED.turn = p.turn; ED.ep = p.ep; ED.sel = -1;
  ED.off = { wK: av.wK && !c.wK, wQ: av.wQ && !c.wQ, bK: av.bK && !c.bK, bQ: av.bQ && !c.bQ };
  return r;
}
function edChanged() { // after any board / side change: keep the ep square only when it still fits, repaint
  if (ED.ep >= 0 && !edEpList().includes(ED.ep)) ED.ep = -1;
  edErr(''); edRender();
}
function edErr(t) { const e = $('seErr'); if (!e) return; e.hidden = !t; e.innerHTML = t ? `${auIc('triangle-alert')}<span>${esc(t)}</span>` : ''; }
function edBuild() {
  const el = document.createElement('div'); el.id = 'setupEd'; el.className = 'au-layer se'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'seTitle');
  const pal = ['w', 'b'].map((c) => ED_PIECES.map((t) => `<button type="button" class="se-p" data-p="${c + t}" aria-pressed="false" aria-label="${c === 'w' ? 'White' : 'Black'} ${ED_NAME[t].toLowerCase()}" title="${c === 'w' ? 'White' : 'Black'} ${ED_NAME[t].toLowerCase()}"><img src="${edImg(c + t)}" alt="" draggable="false"></button>`).join('')).join('');
  el.innerHTML = `<div class="se-card"><header class="uihead se-head"><button type="button" class="uihead-b" data-se="cancel" aria-label="Cancel and go back" title="Cancel">${auIc('arrow-left')}</button><h1 id="seTitle">Set up position</h1>` +
    `<button type="button" class="uihead-b se-ph" data-se="opts" aria-label="Position options" title="Position options">${auIc('sliders-horizontal')}</button></header>` +
    `<div class="se-body"><div class="se-bwrap"><div id="seBoard" class="se-board" role="grid" aria-label="Position editor board. Arrow keys move between squares, Enter uses the selected tool, Delete empties a square."></div></div>` +
    `<div class="se-side"><div class="se-pal" role="toolbar" aria-label="Pieces: pick one, then tap squares (or drag it onto the board)">${pal}<button type="button" class="se-p se-erase" data-p="x" aria-pressed="false" aria-label="Eraser: tap pieces to remove them" title="Eraser">${auIc('trash-2')}<span>Erase</span></button></div>` +
    `<div class="se-turn seg" role="radiogroup" aria-label="Side to move"><button type="button" role="radio" data-turn="w"><i class="pc w"></i>White to move</button><button type="button" role="radio" data-turn="b"><i class="pc b"></i>Black to move</button></div>` +
    `<p class="se-hint sub" id="seHint">Pick a piece, then tap squares. Drag to move a piece; drag it off the board to remove it.</p>` +
    `<div class="uibanner bad se-err" id="seErr" role="alert" hidden></div>` +
    `<div class="se-opts se-desk"></div>` +
    `<div class="se-acts se-desk"><button type="button" class="se-btn" data-se="cancel">Cancel</button><button type="button" class="se-btn primary" data-se="done">${auIc('check')} Done</button></div></div></div>` +
    `<nav class="bbar se-bar se-ph" aria-label="Editor controls"><button type="button" class="bbar-btn" data-se="opts"><i>${auIc('sliders-horizontal')}</i><span>Options</span></button>` +
    `<button type="button" class="bbar-btn bbar-main" data-se="done"><i>${auIc('check')}</i><span>Done</span></button><button type="button" class="bbar-btn" data-se="flip"><i>${auIc('refresh-cw')}</i><span>Flip</span></button></nav></div>`;
  document.body.appendChild(el);
  auOverlayKeys(el, () => { if (ED.drag) return; if (ED.sel >= 0) { ED.sel = -1; edRender(); } else if (ED.tool) { ED.tool = null; edRender(); } else edClose(); });
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-se]'); if (a) return edAct(a.dataset.se);
    const t = e.target.closest('[data-turn]'); if (t) { ED.turn = t.dataset.turn; edChanged(); return; }
    const p = e.target.closest('.se-p'); if (p) { const nc = ED.noClick; ED.noClick = null; if (nc && nc.p === p.dataset.p && Date.now() - nc.t < 450) return; /* the click that ends a palette drag on its own button */ ED.tool = ED.tool === p.dataset.p ? null : p.dataset.p; ED.sel = -1; edRender(); }
  });
  edOptsBind(el.querySelector('.se-opts'));
  const board = el.querySelector('#seBoard');
  board.addEventListener('pointerdown', edDown); board.addEventListener('contextmenu', (e) => e.preventDefault());
  el.querySelector('.se-pal').addEventListener('pointerdown', edPalDown);
  board.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (d) { e.preventDefault(); const v = ED.flip ? 63 - ED.kb : ED.kb, r = Math.max(0, Math.min(7, (v >> 3) + d[0])), c = Math.max(0, Math.min(7, (v & 7) + d[1])), nv = r * 8 + c; ED.kb = ED.flip ? 63 - nv : nv; edRender(true); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edTap(ED.kb); edRender(true); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ED.board = SetupCore.place(ED.board, ED.kb, null); ED.sel = -1; edChanged(); edRender(true); }
  });
  return el;
}
function edSqAt(x, y) {
  const r = $('seBoard').getBoundingClientRect(), c = Math.floor((x - r.left) / r.width * 8), rr = Math.floor((y - r.top) / r.height * 8);
  if (c < 0 || c > 7 || rr < 0 || rr > 7 || !(r.width > 0)) return -1;
  return ED.flip ? 63 - (rr * 8 + c) : rr * 8 + c;
}
function edGhost(piece, x, y, size) {
  const g = document.createElement('img'); g.className = 'se-ghost'; g.src = edImg(piece); g.alt = ''; g.style.height = size + 'px';
  g.style.left = x + 'px'; g.style.top = y + 'px'; document.body.appendChild(g); return g;
}
function edDragMove(e) {
  const d = ED.drag; if (!d || e.pointerId !== d.id) return;
  if (!d.started) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return; d.started = true; const sz = $('seBoard').getBoundingClientRect().width / 8; d.ghost = edGhost(d.piece, e.clientX, e.clientY, sz * (d.touch ? 1.3 : 1.05)); if (d.src === 'board') { const el = edSqEl(d.from); if (el) el.classList.add('se-lifted'); } }
  const lift = d.touch ? 40 : 0; d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = (e.clientY - lift) + 'px';
  const over = edSqAt(e.clientX, e.clientY - lift);
  if (over !== d.over) { const o = edSqEl(d.over); if (o) o.classList.remove('se-over'); const n = edSqEl(over); if (n) n.classList.add('se-over'); d.over = over; }
  d.offBoard = over < 0;
  const b = $('seBoard'); if (b) b.classList.toggle('se-off', d.src === 'board' && over < 0);
}
function edDragEnd(e, cancel) {
  const d = ED.drag; if (!d || (e && e.pointerId !== d.id)) return;
  ED.drag = null; document.removeEventListener('pointermove', edDragMove); document.removeEventListener('pointerup', edDragUp); document.removeEventListener('pointercancel', edDragCancel);
  if (d.ghost) d.ghost.remove(); const b = $('seBoard'); if (b) b.classList.remove('se-off');
  if (!d.started) { if (d.src === 'board' && !cancel) edTap(d.from); edRender(); return; }
  if (d.src === 'pal') ED.noClick = { t: Date.now(), p: d.piece }; // the click that follows a palette drag must not toggle the tool
  if (cancel) { edRender(); return; }
  const to = edSqAt(e.clientX, e.clientY - (d.touch ? 40 : 0));
  if (d.src === 'board') ED.board = to < 0 ? SetupCore.place(ED.board, d.from, null) : SetupCore.move(ED.board, d.from, to);
  else if (to >= 0) { const b2 = ED.board.slice(); b2[to] = d.piece; ED.board = edOneKing(b2, to); }
  if (to >= 0) ED.kb = to; ED.sel = -1;
  edChanged(); sfxSafe(to < 0 ? 'capture' : 'move');
}
// kings are unique: placing a king moves that side's king instead of adding a second one (quicker on phones)
function edOneKing(b, i) { const k = b[i]; if (!k || k[1] !== 'K') return b; return b.map((x, j) => (j !== i && x === k ? null : x)); }
const edDragUp = (e) => edDragEnd(e, false), edDragCancel = (e) => edDragEnd(e, true);
const sfxSafe = (k) => { try { if (typeof sfx === 'function') sfx(k); } catch (e) {} };
function edStartDrag(e, o) {
  ED.drag = Object.assign({ id: e.pointerId, x: e.clientX, y: e.clientY, started: false, touch: e.pointerType === 'touch', over: -1 }, o);
  document.addEventListener('pointermove', edDragMove); document.addEventListener('pointerup', edDragUp); document.addEventListener('pointercancel', edDragCancel);
}
function edDown(e) {
  if (e.button !== 0 || ED.drag) return;
  const i = edSqAt(e.clientX, e.clientY); if (i < 0) return;
  ED.kb = i; e.preventDefault();
  const p = ED.board[i];
  if (p && ED.tool !== p) edStartDrag(e, { src: 'board', from: i, piece: p }); // a tap still places / erases (decided on release); a drag moves
  else edTap(i), edRender();
}
function edPalDown(e) {
  const b = e.target.closest('.se-p'); if (!b || e.button !== 0 || ED.drag || b.dataset.p === 'x') return;
  edStartDrag(e, { src: 'pal', piece: b.dataset.p });
}
function edTap(i) { // tap / Enter on a square: the selected tool, else pick up + put down (move) a piece
  if (ED.tool === 'x') { ED.board = SetupCore.place(ED.board, i, null); ED.sel = -1; return edChanged(); }
  if (ED.tool) { ED.board = edOneKing(SetupCore.place(ED.board, i, ED.tool), i); sfxSafe('move'); return edChanged(); }
  if (ED.sel >= 0) { if (ED.sel !== i) { ED.board = SetupCore.move(ED.board, ED.sel, i); sfxSafe('move'); } ED.sel = -1; return edChanged(); }
  if (ED.board[i]) { ED.sel = i; edRender(); }
}
const edSqEl = (i) => (i >= 0 ? document.querySelector(`#seBoard [data-i="${i}"]`) : null);
function edRender(focus) {
  const el = $('setupEd'); if (!el || el.hidden) return;
  const b = $('seBoard'); let h = '';
  for (let v = 0; v < 64; v++) {
    const i = ED.flip ? 63 - v : v, r = i >> 3, c = i & 7, p = ED.board[i];
    h += `<div class="se-sq ${(r + c) % 2 ? 'd' : 'l'}${i === ED.sel ? ' sel' : ''}" role="gridcell" data-i="${i}" tabindex="${i === ED.kb ? 0 : -1}" aria-label="${SetupCore.squareName(i)}, ${p ? SetupCore.pieceName(p) : 'empty'}${i === ED.sel ? ', picked up' : ''}">` +
      (p ? `<img src="${edImg(p)}" alt="" draggable="false" class="se-${p[1]}">` : '') +
      (v % 8 === 0 ? `<span class="se-co r">${8 - r}</span>` : '') + (v >= 56 ? `<span class="se-co f">${'abcdefgh'[c]}</span>` : '') + '</div>';
  }
  b.innerHTML = h;
  if (focus) { const t = edSqEl(ED.kb); if (t) t.focus({ preventScroll: true }); }
  el.querySelectorAll('.se-p').forEach((x) => { const on = ED.tool === x.dataset.p; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
  el.querySelectorAll('[data-turn]').forEach((x) => { const on = ED.turn === x.dataset.turn; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
  const hint = $('seHint'); if (hint) hint.textContent = ED.tool === 'x' ? 'Eraser: tap pieces to remove them.' : ED.tool ? `Tap squares to place the ${SetupCore.pieceName(ED.tool)} (tap it again to remove it).` : ED.sel >= 0 ? 'Now tap the square to move it to.' : 'Pick a piece, then tap squares. Drag to move a piece; drag it off the board to remove it.';
  document.querySelectorAll('.se-opts').forEach(edOptsPaint);
}
function edOptsHtml() {
  const ck = (k, t) => `<label class="se-ck"><input type="checkbox" data-ck="${k}"> <span>${t}</span></label>`;
  const row = (a, icon, t) => `<button type="button" class="uirow" data-so="${a}"><i class="uirow-i">${auIc(icon)}</i><span class="uirow-t">${t}</span></button>`;
  return `<div class="uilist se-olist">${row('start', 'rotate-ccw', 'Start position')}${row('clear', 'trash-2', 'Clear board')}${row('import', 'clipboard-paste', 'Import FEN')}${row('copy', 'copy', 'Copy FEN')}${row('flip', 'refresh-cw', 'Flip board')}</div>` +
    `<div class="uilist-h">Castling</div><div class="se-castle">${ck('wK', 'White O-O')}${ck('wQ', 'White O-O-O')}${ck('bK', 'Black O-O')}${ck('bQ', 'Black O-O-O')}</div>` +
    `<div class="uilist-h">En passant</div><label class="se-epl"><span class="sr-only">En passant square</span><select data-ep></select></label>` +
    `<div class="uilist-h">FEN</div><input type="text" class="se-fen" data-fen spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="FEN of this position (edit to change the board)"><div class="se-fenerr sub" role="status"></div>`;
}
function edOptsPaint(root) {
  if (!root || !root.firstChild) return;
  const av = SetupCore.castleAvail(ED.board), c = SetupCore.deriveCastle(ED.board, ED.off);
  root.querySelectorAll('[data-ck]').forEach((x) => { const k = x.dataset.ck; x.checked = !!c[k]; x.disabled = !av[k]; x.parentNode.classList.toggle('off', !av[k]); x.parentNode.title = av[k] ? '' : 'Needs the king and that rook on their start squares'; });
  const eps = edEpList(), sel = root.querySelector('[data-ep]');
  if (sel) { sel.innerHTML = `<option value="-1">${eps.length ? 'None' : 'None possible here'}</option>` + eps.map((q) => `<option value="${q}">${SetupCore.squareName(q)}</option>`).join(''); sel.value = String(ED.ep); sel.disabled = !eps.length; }
  const f = root.querySelector('[data-fen]'); if (f && document.activeElement !== f) { f.value = edFen(); const er = root.querySelector('.se-fenerr'); if (er) er.textContent = ''; }
}
function edOptsBind(root) {
  if (!root) return;
  root.innerHTML = edOptsHtml();
  root.addEventListener('click', (e) => { const a = e.target.closest('[data-so]'); if (a) edAct(a.dataset.so); });
  root.addEventListener('change', (e) => {
    const k = e.target.dataset.ck; if (k) { ED.off[k] = !e.target.checked; edRender(); return; }
    if (e.target.hasAttribute('data-ep')) { ED.ep = +e.target.value; edRender(); }
  });
  root.addEventListener('input', (e) => {
    if (!e.target.hasAttribute('data-fen')) return;
    const r = edLoadFen(e.target.value), er = root.querySelector('.se-fenerr');
    if (er) er.textContent = r.ok ? '' : r.error;
    if (r.ok) { edErr(''); edRender(); }
  });
  root.addEventListener('focusout', (e) => { if (e.target.hasAttribute && e.target.hasAttribute('data-fen')) setTimeout(() => edOptsPaint(root), 0); });
}
function edAct(a) {
  if (a === 'cancel') return edClose();
  if (a === 'done') return edDone();
  if (a === 'flip') { ED.flip = !ED.flip; return edRender(); }
  if (a === 'opts') {
    modal({ title: 'Position options', cls: 'optsheet se-osheet', kind: 'seopts', html: '<div class="se-opts"></div>', buttons: [{ text: 'Done', cls: 'primary' }],
      init(b) { const r = b.querySelector('.se-opts'); edOptsBind(r); edOptsPaint(r); } });
    return;
  }
  if (a === 'start') { edLoadFen(SetupCore.START_FEN); edChanged(); return toast('Start position'); }
  if (a === 'clear') { ED.board = Array(64).fill(null); ED.sel = -1; ED.off = {}; edChanged(); return toast('Board cleared'); }
  if (a === 'copy') return copyText(edFen(), 'FEN copied');
  if (a === 'import') {
    closeModal();
    modal({ title: 'Import FEN', kind: 'seimport', html: '<textarea id="seImp" rows="3" spellcheck="false" placeholder="Paste a FEN here" aria-label="FEN"></textarea><div class="err" id="seImpErr" role="alert"></div>',
      buttons: [{ text: 'Use this position', cls: 'primary', close: false, fn: () => { const r = edLoadFen($('seImp').value); if (!r.ok) { $('seImpErr').textContent = r.error; return; } closeModal(); edChanged(); toast('Position imported'); } }, { text: 'Cancel' }],
      init(b) { const t = b.querySelector('#seImp'); if (t) setTimeout(() => t.focus(), 50); } });
  }
}
function edDone() {
  const pos = edPos(), v = SetupCore.validate(pos);
  if (!v.ok) { edErr(v.error); sfxSafe('lose'); const e = $('seErr'); if (e && e.scrollIntoView) try { e.scrollIntoView({ block: 'nearest' }); } catch (err) {} return; }
  const fen = SetupCore.toFen(pos), r = AnaCore.parseInput(fen);
  if (!r.ok) { edErr(r.error); return; }
  edClose(true); auHubClose();
  const lr = anaLoadText(fen);
  if (lr.ok) { auMetaSet({ w: '', b: '', res: '*' }); render(); toast('Custom position: analysing'); }
}
function auEditorOpen(fen, castle) {
  const el = $('setupEd') || edBuild();
  edLoadFen(fen || SetupCore.START_FEN, castle || null);
  ED.tool = null; ED.flip = !!flipped; ED.kb = ED.flip ? 3 : 60; edErr('');
  if (el.hidden) AU.edReturn = document.activeElement;
  el.hidden = false; document.body.classList.add('au-ed-open');
  edRender(); edOptsPaint(el.querySelector('.se-opts'));
  const card = el.querySelector('.se-card'); card.tabIndex = -1; setTimeout(() => { try { card.focus({ preventScroll: true }); } catch (e) {} }, 30);
}
function edClose(done) {
  const el = $('setupEd'); if (!el || el.hidden) return;
  if (ED.drag) edDragEnd(null, true);
  el.hidden = true; document.body.classList.remove('au-ed-open'); if ($('modal').dataset.kind === 'seopts') closeModal();
  const r = AU.edReturn; AU.edReturn = null;
  if (!done && r && r.focus && document.contains(r) && r !== document.body) { try { r.focus(); } catch (e) {} }
}

// ---------------------------------------------------------------- boot
(function auBoot() {
  if (!document.body || document.body.dataset.page !== 'analyze' || typeof SetupCore === 'undefined' || typeof ExplorerCore === 'undefined') return;
  if (!auBuild()) return;
  AU.client = ExplorerCore.createClient({
    fetch: window.fetch ? (u, o) => window.fetch(u, Object.assign({ mode: 'cors', credentials: 'omit' }, o || {})) : null,
    storage: (() => { try { return window.sessionStorage; } catch (e) { return null; } })(), AbortController: window.AbortController || null,
  });
  AU.exp = !!(window.Store && Store.get(AU_EXP) === '1');
  AU.ready = true;
  if (window.anaPendingGame) { try { anaMetaFromGame(window.anaPendingGame); } catch (e) {} window.anaPendingGame = null; } // ?hist= / ?pgn= loaded before this file
  auPaintClasses(); anaUiPaint();
  const boot = window.anaBoot || {};
  if (!boot.handoff) auHubOpen(true); // analyze.html without a position: the start hub (the board stays behind it, one tap away)
})();
