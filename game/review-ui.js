// review-ui.js - integrated post-game review: analyse dialog (Quick / Standard), review mode on the board (eval bar, best-move arrow,
// label badge, engine lines, mistake navigation), summary modal, retry-this-position, coach comment, persistence, history, PGN extras.
// Loaded BEFORE app.js (classic script: shares app.js's global lexical scope, so it reads/assigns positions, moves, view, render() ... at call time).
// Needs: review-core.js (ReviewCore), review-explain.js (ReviewExplain), review-pool.js (ReviewPool), review-history.js (ReviewHistory), pgn.js, engine.js.
// Hooks called from app.js: renderReviewPanel, rvEvalNow/rvEvalText, rvBoardArrows, rvMoveMark, invalidateReview, endRetry, retryMove,
//   explore (free side lines, needs explore-core.js): exCan, exOn, exBusy, exMove, exEnd, exMsg, exMoveList,
//   reviewPack/restoreReview (saved game), rvPgnToggle/rvBindPgn (export dialog).
// App state used from app.js: `review` = { sig, states, mv, you, res[], rc (ReviewCore result), lvl, deep, id, t, deepP, deepRun } (set to null on takeback / new game / any move).
let revShow = false, revSel = 0, revArrow = true, retry = null, revPool = null, rvLastView = -1, rvBarPct = null, rvBadgeView = -1;
const RV_NAME = { book: 'Book', brilliant: 'Brilliant', great: 'Great', best: 'Best', excellent: 'Excellent', good: 'Good', inacc: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder', miss: 'Miss' };
// classification badge icons (Lucide names, icons.js); rvIc() renders them, or '' where icons.js is not loaded (node tests)
const RV_ICON = { book: 'book-open', brilliant: 'sparkles', great: 'zap', best: 'star', excellent: 'thumbs-up', good: 'check', inacc: 'circle-help', mistake: 'triangle-alert', blunder: 'octagon-x', miss: 'crosshair' };
const rvIc = (name, cls, label) => (typeof window !== 'undefined' && window.Icon ? window.Icon(name, cls, label) : '');
// round sticker badges (icons/moves/<name>.svg; .png twins for raster uses); the Lucide icon stays inside as the fallback if the image cannot load
const RV_ART = { book: 'book', brilliant: 'brilliant', great: 'great', best: 'best', excellent: 'excellent', good: 'good', inacc: 'inaccuracy', mistake: 'mistake', blunder: 'blunder', miss: 'miss' };
const rvArt = (c) => (RV_ART[c] ? `<img src="icons/moves/${RV_ART[c]}.svg" alt="" decoding="async" draggable="false" onerror="this.parentNode.classList.remove('art');this.remove()">` : '');
const rvBadge = (c, small) => (RV_ICON[c] ? `<span class="rvb art${small ? ' s' : ''} ${c}" title="${RV_NAME[c]}">${rvArt(c)}${rvIc(RV_ICON[c])}</span>` : '');
const RV_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inacc', 'mistake', 'blunder', 'miss'];
const RV_BAD = ['mistake', 'blunder', 'miss'];
const RV_GLYPH = { brilliant: '!!', great: '!', inacc: '?!', mistake: '?', blunder: '??', miss: '?' };
const rvSame = (a, b) => !!a && !!b && a.from === b.from && a.to === b.to && (a.promo || null) === (b.promo || null);
const rvOK = () => !!(review && review.rc && !retry && positions && review.sig === sigOf());
const rvOn = () => rvOK() && revShow;
const rvYou = () => (cfg.mode === 'bot' || cfg.mode === 'import' ? cfg.human || null : null);
// the other side's name: the bot, or the opponent of an imported game ('Opponent' when unknown); short = first word only
const rvOppName = (short) => {
  if (cfg.mode === 'import') { const o = cfg.opp || {}; return o.name ? (short ? o.name : o.name + (o.elo ? ` (${o.elo})` : '')) : 'Opponent'; }
  return cfg.bot ? (short ? cfg.bot.name.split(' ')[0] : `${cfg.bot.name} (${cfg.bot.elo})`) : null;
};
// your name: the imported game's player name for your colour, else 'You'
const rvYouName = () => (cfg.mode === 'import' && cfg.human && cfg.names && cfg.names[cfg.human]) || 'You';
const rvSrcName = () => (cfg.src === 'lichess' ? 'Lichess' : cfg.src === 'pgn' ? 'PGN' : cfg.src === 'camera' ? 'Camera' : 'chess.com');
const rvStore = {
  get(k) { try { return window.Store ? Store.get(k) : localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { if (window.Store) Store.set(k, v); else localStorage.setItem(k, v); } catch (e) {} },
};

// ---------------------------------------------------------------- compact (de)serialisation of engine results: AnalysisStore.packRes/unpackRes (analysis-store.js)
const rvPackRes = (r) => AnalysisStore.packRes(r);
const rvUnpackRes = (a) => AnalysisStore.unpackRes(a);
function reviewPack() { // stored inside the saved game (chessGameV1.rv); undefined when there is nothing valid to keep
  try {
    if (!rvOK() || review.res.length !== positions.length) return undefined;
    return { id: review.id, t: review.t, l: review.lvl, d: review.deep ? 1 : 0, e: review.engine === 'stockfish' ? 'sf' : review.engine === 'builtin' ? 'bi' : undefined, n: moves.length, r: review.res.map(rvPackRes) };
  } catch (e) { return undefined; }
}
function restoreReview(d) { // after restoreGame rebuilt positions/moves: rebuild the review from the stored engine lines
  try {
    const rv = d && d.rv;
    if (!rv || rv.n !== moves.length || !Array.isArray(rv.r) || rv.r.length !== positions.length) return;
    review = { sig: sigOf(), states: positions.slice(), mv: moves.slice(), you: rvYou(), res: rv.r.map(rvUnpackRes), lvl: rv.l || 'standard', engine: rv.e === 'sf' ? 'stockfish' : rv.e === 'bi' ? 'builtin' : undefined, deep: !!rv.d, id: rv.id || Date.now(), t: rv.t || Date.now(), coachDone: true };
    rvBuild(review); revShow = true; revSel = 0;
  } catch (e) { review = null; }
}
function rvBuild(R) { R.why = {}; R.rc = ReviewCore.build(R.states, R.mv, R.res, { youColor: R.you, sanFull: PGN.sanFull, Chess }); }

// ---------------------------------------------------------------- why a move was bad (review-explain.js)
const RV_WHY = ['inacc', 'mistake', 'blunder', 'miss'];
const rvLang = () => { try { return CoachUI._state().S.cap === 'ur' ? 'ur' : 'en'; } catch (e) { return 'en'; } }; // the coach's caption language (coach-ui.js currently always answers English)
function rvWhy(R, k) { // explanation of ply k, or null (good moves, no engine line); kept until the review is rebuilt
  if (!R || !R.rc || !RV_WHY.includes(R.rc.cls[k]) || !window.ReviewExplain) return null;
  const lang = rvLang(), key = k + lang;
  if (!(key in R.why)) { try { R.why[key] = ReviewExplain.explain({ states: R.states, mv: R.mv, res: R.res, k, lang, sanFull: PGN.sanFull, Chess }); } catch (e) { R.why[key] = null; } }
  return R.why[key];
}
const rvWhyP = (e) => `<p class="rvwhyt" lang="${e.lang}" dir="${e.lang === 'ur' ? 'rtl' : 'ltr'}">${esc(e.text)}</p>`;

// ---------------------------------------------------------------- saved analyses (AnalysisStore, keyed by the Store.history id)
// the history id of the game on the board: a reviewed history game / import, or the just-finished own game once archiveGame() stored it
function rvGid() {
  try {
    if (typeof reviewRec !== 'undefined' && reviewRec && reviewRec.id) return reviewRec.id;
    return gameId && window.Store && Store.history.get(gameId) ? gameId : null;
  } catch (e) { return null; }
}
function rvSaveAna(R) {
  try {
    const gid = rvGid(); if (!gid || !window.AnalysisStore || !R || !R.rc) return;
    const rec = Store.history.get(gid);
    const you = R.you || (rec && rec.mode === 'bot' && (rec.color === 'w' || rec.color === 'b') ? rec.color : null);
    const e = AnalysisStore.build({ gid, rec, states: R.states, mv: R.mv, res: R.res, rc: R.rc, you, lvl: R.lvl, engine: R.engine, deep: !!R.deep });
    if (!AnalysisStore.save(e)) return; // save() dispatches 'chess:analysis'
    if (!R.goalSent) { R.goalSent = true; window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'analysis' } })); }
  } catch (e) {}
}
// game.html?review=<id>: rebuild the review from a saved analysis without running the engine. true when restored.
function rvRestoreSaved(gid) {
  try {
    const e = window.AnalysisStore && AnalysisStore.get(gid), p = e && e.pack;
    if (!p || p.n !== moves.length || !Array.isArray(p.r) || p.r.length !== positions.length) return false;
    const R = { sig: sigOf(), states: positions.slice(), mv: moves.slice(), you: rvYou(), res: p.r.map(rvUnpackRes), lvl: p.l || 'standard', engine: p.e === 'sf' ? 'stockfish' : 'builtin', deep: !!p.d, id: 'sv_' + gid, t: e.t || Date.now(), coachDone: true, saved: true, goalSent: true };
    rvBuild(R); review = R; revShow = true; revSel = 0; rvLastView = -1;
    if (cfg.mode === 'import' && (e.you || null) !== (R.you || null)) rvSaveAna(R); // the side was changed on opening it again: keep the saved numbers in step
    return true;
  } catch (err) { review = null; return false; }
}

function rvCancelPool() { if (revPool) { try { revPool.cancel(); } catch (e) {} revPool = null; } }
function invalidateReview() { review = null; reviewJob++; rvCancelPool(); if (document.body) document.body.classList.remove('reviewing'); }
let rvBlob = null;
function rvWorkerUrl() { // file:// cannot load bot-worker.js: use the bundled worker-src.js (see build-worker.js) as a blob; if neither works ReviewPool falls back to an in-thread loop
  if (location.protocol === 'file:' && window.WORKER_SRC) { try { return rvBlob || (rvBlob = URL.createObjectURL(new Blob([window.WORKER_SRC], { type: 'text/javascript' }))); } catch (e) {} }
  return 'bot-worker.js';
}

// ---------------------------------------------------------------- engine choice (Stockfish WASM for review, built-in engine as fallback) - sf-engine.js is loaded lazily, only when a review is started
function rvLoadSf() {
  if (window.SfEngine) return Promise.resolve(window.SfEngine);
  return new Promise((res) => {
    try { const sc = document.createElement('script'); sc.src = 'sf-engine.js'; sc.onload = () => res(window.SfEngine || null); sc.onerror = () => res(null); document.head.appendChild(sc); } catch (e) { res(null); }
  });
}
const rvSfOn = () => !!(window.SfEngine && SfEngine.enabled());
// search strength per level: Stockfish needs far deeper numbers than the built-in engine
function rvParams(lvl) { return rvSfOn() ? (lvl === 'quick' ? { depth: 10, time: 500 } : { depth: 12, time: 900 }) : (lvl === 'quick' ? { depth: 4, time: 700 } : { depth: 5, time: 1200 }); }
const rvPoolRun = (o) => (rvSfOn() ? SfEngine : ReviewPool).run(o);
const rvEngName = (R) => (R && R.engine === 'stockfish' ? 'Stockfish' : R && R.engine === 'builtin' ? 'Built-in engine' : '');
const rvEngOf = (arr) => ((Array.isArray(arr) ? arr : []).some((x) => x && x.engine === 'stockfish') ? 'stockfish' : 'builtin');

// ---------------------------------------------------------------- learning loop: your missed tactics -> localStorage 'chessMissedTactics' (read by puzzles.html?set=mistakes)
function rvStoreTactics(R) {
  try {
    if (!R || !R.you || !R.rc || !window.ReviewCore || !ReviewCore.missedTactics) return;
    const add = ReviewCore.missedTactics(R.states, R.mv, R.res, R.rc, { gameId: R.id, ts: Date.now() });
    let cur = []; try { cur = JSON.parse(localStorage.getItem(ReviewCore.TACTICS_KEY) || '[]'); } catch (e) { cur = []; }
    const next = ReviewCore.mergeTactics(cur, add, { replaceGameId: R.id });
    localStorage.setItem(ReviewCore.TACTICS_KEY, JSON.stringify(next));
  } catch (e) {}
}
const rvIsTactic = (R, k) => !!(R && R.rc && R.rc.tactic && R.rc.tactic[k] && R.you && R.states[k].turn === R.you);

// ---------------------------------------------------------------- formatting
function rvEvalText(ev) { // ev = {cp (white view), mate (white view signed|null|0)}
  if (ev.mate === 0) return '#';
  if (ev.mate != null) return (ev.mate < 0 ? '-' : '') + 'M' + Math.abs(ev.mate);
  const v = ev.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}
function rvEvalNow() { if (explore) return cfg.ana ? null : exEvalAt(view); if (!rvOn()) return null; const rc = review.rc; return { cp: rc.E[view], mate: rc.mateE[view] }; } // explore on the analysis board: its own engine owns the eval bar
function rvLineEval(st, ln) { // engine line (side-to-move view) -> white view
  const w = st.turn === 'w' ? 1 : -1;
  return { cp: Math.max(-1500, Math.min(1500, (ln.score || 0))) * w, mate: ln.mate == null ? null : ln.mate * w };
}
function rvPv(st, pv, max) {
  const out = []; let s = st;
  for (const m of (pv || []).slice(0, max)) {
    const mm = Chess.legal(s).find((x) => rvSame(x, m)); if (!mm) break;
    out.push(PGN.sanFull(mm, s)); s = Chess.apply(s, mm);
  }
  return out;
}
function rvMoveLabel(k) { // "12. Nf3" / "12… Nf3" (ply k, 0-based; honours a Black-to-move start)
  const off = review && review.states[0].turn === 'b' ? 1 : 0, j = k + off;
  return `${Math.floor(j / 2) + 1}${j % 2 ? '…' : '.'} ${review.mv.length > k ? PGN.sanFull(review.mv[k], review.states[k]) : ''}`;
}
function rvLines(k) { // engine lines for the position BEFORE ply k
  const R = review, r = R.res[k], st = R.states[k]; if (!r) return [];
  const raw = (r.alts && r.alts.length ? r.alts.slice(0, 3) : r.move ? [{ move: r.move, score: r.score, mate: r.mate, pv: r.pv || [] }] : []).filter((l) => l && l.move);
  return raw.map((ln, i) => ({ move: ln.move, san: PGN.sanFull(Chess.legal(st).find((x) => rvSame(x, ln.move)) || ln.move, st), ev: rvLineEval(st, ln), score: ln.score, mate: ln.mate,
    pv: i === 0 && R.rc.pvSan[k] && R.rc.pvSan[k].length && !rvSame(ln.move, R.mv[k]) ? R.rc.pvSan[k] : rvPv(st, ln.pv, 5) }));
}
function rvArrowOf(k) { const L = rvLines(k), ln = L[revSel] || L[0]; return ln && ln.move ? { ln, idx: L[revSel] ? revSel : 0 } : null; }
function rvBoardArrows() { // extra arrows drawn by drawMarks()
  try {
    if (explore) return exArrows();
    if (retry && retry.demo) return [];
    if (retry) return retry.showAns && retry.best ? [{ from: retry.best.from, to: retry.best.to, col: '#64a135' }] : [];
    if (!rvOn() || !revArrow || view < 1 || rvUnjudged(view - 1)) return [];
    const a = rvArrowOf(view - 1); if (!a) return [];
    if (a.idx === 0 && rvSame(a.ln.move, moves[view - 1])) return []; // you played the best move already
    return [{ from: a.ln.move.from, to: a.ln.move.to, col: a.idx === 0 ? '#64a135' : '#4aa3df' }];
  } catch (e) { return []; }
}
function rvMoveMark(k) { // move-list mark for ply k (0-based) -> '<span>' or ''
  if (!rvOn() && !(explore && explore.R && explore.R === review && revShow)) return ''; // exploring: the move list still shows the reviewed game
  const c = review.rc.cls[k], mk = review.rc.mark[c];
  if (!c || (!RV_ART[c] && !mk)) return '';
  // 3D art first; the Lucide icon (or, without icons.js, the text glyph) is the fallback if the image cannot load
  return `<span class="mk${RV_ART[c] ? ' art' : ''} ${c}" title="${RV_NAME[c]}" role="img" aria-label="${RV_NAME[c]}">${rvArt(c)}${rvIc(RV_ICON[c]) || (mk ? `<span class="mkg">${mk}</span>` : '')}</span>`;
}
function rvSquareBadge() { // classification badge for the on-board destination square of the move being viewed -> {sq, html} or null
  try {
    if (explore) { // side line: the badge of the branch move being viewed
      const e = view - 1 - explore.base, c = e >= 0 ? (exClassNow()[e] || {}).cls : null;
      if (!c || !RV_ART[c]) { rvBadgeView = -1; return null; }
      const fresh = rvBadgeView !== view; rvBadgeView = view;
      return { sq: moves[view - 1].to, label: RV_NAME[c], html: `<span class="rvsq rvb art ${c}${fresh ? ' pop' : ''}" title="${RV_NAME[c]}" role="img" aria-label="${RV_NAME[c]}">${rvArt(c)}${rvIc(RV_ICON[c])}</span>` };
    }
    if (retry || !rvOn() || view < 1 || !moves[view - 1]) { rvBadgeView = -1; return null; }
    const c = review.rc.cls[view - 1]; if (!c || !RV_ART[c]) return null; // every class has art (book/best/good... included); no dependency on icons.js
    const fresh = rvBadgeView !== view; rvBadgeView = view; // pop only when stepping onto the move, not on every re-render
    if (fresh && c === 'brilliant') setTimeout(() => rvBurst(0.9), 120);
    return { sq: moves[view - 1].to, label: RV_NAME[c], html: `<span class="rvsq rvb art ${c}${fresh ? ' pop' : ''}" title="${RV_NAME[c]}" role="img" aria-label="${RV_NAME[c]}">${rvArt(c)}${rvIc(RV_ICON[c])}</span>` };
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- half-moves without a label: an illegal move that was played on, or a king left where it can be taken
const rvUnjudged = (k) => !!(review && review.rc && k >= 0 && !RV_NAME[review.rc.cls[k]]);
function rvUnjudgedText(k) {
  const m = moves[k] || {};
  return m.illegal ? `<b>${esc(sans[k])}</b> <span class="mill">Illegal</span> <span class="sub">${esc(m.illegal)}</span>` : `<b>${esc(sans[k])}</b> <span class="sub">Not judged, as a king can be taken here.</span>`;
}
function rvIllegalNote(R) { // summary: why some moves have no label
  const n = R.mv.filter((m) => m.illegal).length; if (!n) return '';
  return `<div class="sub rvnote">${n === 1 ? 'One illegal move was played on. It is not judged, and a dashed line marks it in the graph.' : `${n} illegal moves were played on. They are not judged, and dashed lines mark them in the graph.`}</div>`;
}

// ---------------------------------------------------------------- eval graph (white view); shows M3 / # where a forced mate appears
function rvGraph(R, W, H, cur, id) {
  const rc = R.rc, n = rc.E.length, X = (i) => (n > 1 ? i / (n - 1) * W : 0);
  // y-range fitted to this game's evals (squashed with tanh), at least +-0.3 (about +-1.6 pawns) so a quiet game is not all noise
  const T = rc.E.map((e) => Math.tanh(e / 500)), hi = Math.max(0.3, ...T), lo = Math.min(-0.3, ...T), pad = 7;
  const Y = (e) => pad + (hi - Math.tanh(e / 500)) / (hi - lo) * (H - 2 * pad), mid = Y(0);
  const ill = (i) => !!(i > 0 && R.mv && R.mv[i - 1] && R.mv[i - 1].illegal); // an illegal move that was played on: the evaluation jumps there, it does not slide
  let jumps = ''; for (let i = 1; i < n; i++) if (ill(i)) jumps += `<line class="evjump" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="0" y2="${H}" stroke="#8d8b87" stroke-width="1.5" stroke-dasharray="4 3"/>`;
  const pts = `0,${mid.toFixed(1)} ` + rc.E.map((e, i) => `${ill(i) ? `${X(i).toFixed(1)},${Y(rc.E[i - 1]).toFixed(1)} ` : ''}${X(i).toFixed(1)},${Y(e).toFixed(1)}`).join(' ') + ` ${W},${mid.toFixed(1)}`;
  const COL = { mistake: '#f0644a', blunder: '#fe6380', miss: '#a0b0c6', brilliant: '#9f90fe' }; // = --c-* in app.css
  let dots = '', txt = '';
  rc.cls.forEach((c, k) => { if (COL[c]) dots += `<circle cx="${X(k + 1).toFixed(1)}" cy="${Y(rc.E[k + 1]).toFixed(1)}" r="3.4" fill="${COL[c]}"/>`; });
  for (let i = 0; i < n; i++) {
    const m = rc.mateE[i]; if (m == null) continue;
    const p = rc.mateE[i - 1]; if (i > 0 && p != null && (p === 0 || m === 0 || (p > 0) === (m > 0))) continue;
    const x = Math.max(16, Math.min(W - 16, X(i))), top = rc.E[i] >= 0;
    txt += `<text x="${x.toFixed(1)}" y="${top ? 13 : H - 5}" text-anchor="middle" font-size="12" font-weight="800" fill="${top ? '#7bb751' : '#ff7769'}">${rvEvalText({ cp: rc.E[i], mate: m })}</text>`;
  }
  return `<svg ${id ? `id="${id}"` : ''} class="evgraph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evaluation graph"><rect width="${W}" height="${H}" fill="#2b2926" style="fill:var(--graph-bg,#2b2926)"/><polygon points="${pts}" fill="#eae8e5" opacity=".9"/>` +
    `<line x1="0" y1="${mid.toFixed(1)}" x2="${W}" y2="${mid.toFixed(1)}" stroke="#777" stroke-width="1" stroke-dasharray="3 3"/>${jumps}${dots}${txt}` +
    (cur != null ? `<line class="evcur" x1="${X(cur)}" x2="${X(cur)}" y1="0" y2="${H}" stroke="#7bb751" stroke-width="2"/>` : '') + '</svg>';
}

// ---------------------------------------------------------------- review panel (right-hand panel, under the status line) + eval bar text
function rvAccLine() {
  const rc = review.rc, p = (v) => (v == null ? '–' : Math.round(v) + '%');
  return review.you ? `${esc(rvYouName())} ${p(rc.accYou)}, ${rvOppName(true) ? esc(rvOppName(true)) : 'Opp.'} ${p(rc.accOpp)}` : `White ${p(rc.acc.w)}, Black ${p(rc.acc.b)}`;
}
function renderReviewPanel() {
  const el = $('revLine'); if (!el) return;
  document.body.classList.toggle('reviewing', rvOn() || !!retry || !!explore);
  rvmPaint();
  if (explore) { el.className = 'rvp exp'; el.innerHTML = exPanelHtml(); rvBind(el); exPump(); return; }
  if (retry) { el.className = 'rvp'; el.innerHTML = rvRetryHtml(); rvBind(el); return; }
  if (!rvOn()) { el.className = ''; el.innerHTML = ''; rvLastView = -1; rvBarPct = null; return; }
  if (rvLastView !== view) { revSel = 0; rvLastView = view; }
  const R = review, rc = R.rc, k = view - 1;
  let h = `<div class="rvhead"><b>${rvIc('chart-column')} Game analysis</b><span class="rvacc">${rvAccLine()}</span><span class="rvbtns"><button data-rv="sum">Summary</button><button data-rv="close" title="Hide review panel (Review button brings it back)" aria-label="Hide review">${rvIc('x') || '✕'}</button></span></div>`;
  const ev = { cp: rc.E[view], mate: rc.mateE[view] }, pct = ev.mate != null ? (ev.cp >= 0 ? 100 : 0) : 50 + 50 * Math.tanh(ev.cp / 600);
  const from = rvBarPct == null ? pct : rvBarPct; rvBarPct = pct;
  h += `<div class="rvbar" title="Evaluation (White's view)"><i style="transform:scaleX(${(from / 100).toFixed(3)})" data-w="${(pct / 100).toFixed(3)}"></i><span class="${ev.cp >= 0 ? 'wl' : 'bl'}">${rvEvalText(ev)}</span></div>`;
  h += `<div class="rvg" data-rv="graph">${rvGraph(R, 300, 54, view)}</div>`;
  if (rvUnjudged(k)) h += `<div class="rvmove"><div>${rvUnjudgedText(k)}</div></div>`;
  else if (k >= 0) {
    const c = rc.cls[k], lines = rvLines(k), playedEv = { cp: rc.E[k + 1], mate: rc.mateE[k + 1] };
    h += `<div class="rvmove">${rvBadge(c)}<div><b>${esc(rvMoveLabel(k))}${rc.mark[c] && c !== 'miss' ? esc(rc.mark[c]) : ''}</b> <span class="rvl ${c}">${RV_NAME[c]}</span> <span class="rvev">${rvEvalText(playedEv)}</span>`;
    const sub = [];
    if (rc.mateMissed[k]) sub.push(`<span class="rvwarn">${esc(rc.mateMissed[k])}</span>`);
    const showBest = rc.bestSan[k] && !['book', 'best', 'brilliant', 'great'].includes(c) && rc.bestSan[k] !== PGN.sanFull(R.mv[k], R.states[k]);
    if (showBest) sub.push(`Best was <b>${esc(rc.bestSan[k])}</b>${rc.loss[k] > 20 ? ` <span class="sub">(−${(rc.loss[k] / 100).toFixed(1)})</span>` : ''}`);
    else if (c === 'brilliant' || c === 'great') sub.push(c === 'brilliant' ? 'A hard-to-find sacrifice that works.' : 'The only move that keeps your edge.');
    else if (c === 'book') sub.push('Opening theory.');
    if (sub.length) h += `<div class="rvsub">${sub.join(', ')}</div>`;
    if (rvIsTactic(R, k)) h += `<div class="rvsub rvtac">${rvIc('target')} <b>Missed tactic</b>${rc.tactic[k].mate ? ` (mate in ${rc.tactic[k].mate})` : ` (the best move was worth +${(rc.tactic[k].cp / 100).toFixed(1)} more)`}, <a href="./puzzles.html?set=mistakes" style="color:inherit;font-weight:700">Practice this</a></div>`;
    h += '</div></div>';
    const why = rvWhy(R, k);
    if (why) h += `<div class="rvwhy">${rvWhyP(why)}</div>`;
    if (lines.length) {
      h += `<div class="rvlines"><div class="rvlh">Engine lines <label class="rvarr"><input type="checkbox" data-rv="arrow" ${revArrow ? 'checked' : ''}> arrow</label></div>`;
      lines.forEach((ln, i) => {
        const pv = ln.pv.slice(1).join(' ');
        h += `<button class="rvline${i === revSel ? ' on' : ''}" data-rv="line" data-i="${i}"><span class="rvev">${rvEvalText(ln.ev)}</span><b>${esc(ln.san)}</b>${rvSame(ln.move, moves[k]) ? '<small>played</small>' : i === 0 ? '<small>best</small>' : ''}<span class="rvpv">${esc(pv)}</span></button>`;
      });
      h += '</div>';
    }
  } else h += `<div class="rvsub" style="padding:6px 0">Step through the game with ${rvIc('chevron-left') || '◀'} ${rvIc('chevron-right') || '▶'} (or ← →), or jump straight to your mistakes. ${rc.mistakeIdx.length ? '<b>' + rc.mistakeIdx.length + '</b> to look at.' : 'No mistakes found.'}</div>`;
  const mi = rc.mistakeIdx, prev = mi.slice().reverse().find((x) => x + 1 < view), next = mi.find((x) => x + 1 > view);
  const canRetry = k >= 0 && RV_BAD.includes(rc.cls[k]) && (!R.you || R.states[k].turn === R.you) && !!R.res[k] && !!R.res[k].move;
  const whyOn = k >= 0 && rvWhy(R, k);
  h += `<div class="rvnav">${whyOn && whyOn.line.length ? '<button data-rv="why" title="Play the line on the board">Show why</button>' : ''}<button data-rv="prevm" ${prev == null ? 'disabled' : ''} title="Previous mistake (P)">Previous mistake</button><button data-rv="nextm" ${next == null ? 'disabled' : ''} title="Next mistake (N)">Next mistake</button>` +
    (canRetry ? `<button class="primary" data-rv="retry" title="Retry this position (R)">${rvIc('rotate-ccw')} Retry this position</button>` : '') + '</div>';
  if (R.deepRun) h += `<div class="rvdeep"><span>Deeper check of close calls… <b id="rvDeepPct">${Math.round((R.deepP || 0) * 100)}%</b></span><div class="bar2"><i id="rvDeepBar" style="transform:scaleX(${Math.round((R.deepP || 0) * 100) / 100})"></i></div><button data-rv="stopdeep">Skip</button></div>`;
  else if (!R.deep && R.lvl === 'quick') h += '<div class="rvdeep"><span class="sub">Quick analysis. Re-run as Standard for a deeper check.</span></div>';
  if (rvEngName(R)) h += `<div class="rvsub" style="padding:4px 0;opacity:.7"><small>Engine: ${rvEngName(R)}</small></div>`;
  el.className = 'rvp'; el.innerHTML = h; rvBind(el);
  const bar = el.querySelector('.rvbar i'), sx = bar && `scaleX(${bar.dataset.w})`; if (bar && bar.style.transform !== sx) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transform = sx; }));
}
function rvBind(el) {
  el.onclick = (e) => {
    const x = e.target.closest('[data-ex]'); if (x) { if (!x.disabled) exAct(x.dataset.ex, x); return; }
    const b = e.target.closest('[data-rv]'); if (!b || b.disabled) return;
    const a = b.dataset.rv;
    if (a === 'arrow') { revArrow = b.checked; drawMarks(); return; }
    if (a === 'graph') { const svg = el.querySelector('svg'), r = svg.getBoundingClientRect(); goto(Math.round((e.clientX - r.left) / r.width * (review.rc.E.length - 1))); return; }
    rvAct(a, b.dataset.i);
  };
}
function rvAct(a, i) {
  if (retry) {
    if (a === 'again') { const k = retry.k; endRetry(false); startDemo(k); }
    else if (a === 'ans') { retry.showAns = true; retry.msg = `Best move: ${retry.bestSan}`; retry.good = false; render(); }
    else if (a === 'exitretry') endRetry(false);
    else if (a === 'nextretry') { const k = retry.k; endRetry(false); rvGotoMistake(1, k); }
    return;
  }
  if (!rvOK()) return;
  if (a === 'sum') showSummary();
  else if (a === 'close') { revShow = false; render(); }
  else if (a === 'prevm') rvGotoMistake(-1);
  else if (a === 'nextm') rvGotoMistake(1);
  else if (a === 'retry') startRetry(view - 1);
  else if (a === 'why') startDemo(view - 1);
  else if (a === 'whysheet') rvWhySheet(view - 1);
  else if (a === 'line') { revSel = +i; drawMarks(); renderReviewPanel(); }
  else if (a === 'stopdeep') { rvCancelPool(); }
}
function rvGotoMistake(dir, fromK) {
  if (!rvOK()) return;
  const mi = review.rc.mistakeIdx, v = fromK != null ? fromK + 1 : view;
  const t = dir < 0 ? mi.slice().reverse().find((x) => x + 1 < v) : mi.find((x) => x + 1 > v);
  if (t == null) return toast(dir < 0 ? 'No earlier mistakes' : 'No more mistakes');
  revShow = true; goto(t + 1);
}

// ---------------------------------------------------------------- analyse dialog + analysis (ReviewPool) + deeper pass
function startReview() {
  if (explore) exEnd(false); // a review is always of the game, never of a side line
  if (retry) return toast('Finish or exit the retry first');
  if (lesson() || !positions || !moves.length) return toast('Play a move first');
  if (cfg.variant) return toast('The engine review is for standard chess');
  if (rvOK()) { revShow = true; render(); return showSummary(); }
  if (thinking) return toast('Wait for the bot to move');
  rvLoadSf().then(() => startReviewDialog());
}
function startReviewDialog() {
  let lvl = rvStore.get('chessReviewLvl') === 'quick' ? 'quick' : 'standard';
  const sf = rvSfOn(), canSf = !!(window.SfEngine && SfEngine.supported() && !SfEngine.failReason());
  const opt = (k, t, s) => `<button class="chip ${lvl === k ? 'on' : ''}" data-lvl="${k}">${t}<small>${s}</small></button>`;
  const eopt = (v, t) => `<button class="chip ${(v === 'sf') === sf ? 'on' : ''}" data-eng="${v}">${t}</button>`;
  modal({ title: 'Analyse game', html: `<div class="sub">The engine checks every move and labels it (Brilliant … Blunder, Miss).</div><label>Depth</label><div class="chips" id="rvLvl">${opt('quick', 'Quick', sf ? 'depth 10, fastest' : 'depth 4, fastest')}${opt('standard', 'Standard', sf ? 'depth 12 + deeper pass on close calls' : 'depth 5 + deeper pass on close calls')}</div>` +
    (canSf ? `<label>Engine</label><div class="chips" id="rvEng">${eopt('sf', 'Stockfish')}${eopt('bi', 'Built-in')}</div><div class="sub"><small>Stockfish (WASM) is stronger and downloads once (about 2 MB); it falls back to the built-in engine if it cannot load.</small></div>` : ''),
    buttons: [{ text: 'Analyse', cls: 'primary', fn: () => { rvStore.set('chessReviewLvl', lvl); runReview(lvl); } }, { text: 'Cancel' }],
    init(b) {
      b.querySelectorAll('[data-lvl]').forEach((x) => (x.onclick = () => { lvl = x.dataset.lvl; b.querySelectorAll('[data-lvl]').forEach((y) => y.classList.toggle('on', y === x)); }));
      b.querySelectorAll('[data-eng]').forEach((x) => (x.onclick = () => { SfEngine.setEnabled(x.dataset.eng === 'sf'); b.querySelectorAll('[data-eng]').forEach((y) => y.classList.toggle('on', y === x)); const on = rvSfOn(), q = b.querySelector('[data-lvl="quick"] small'), t = b.querySelector('[data-lvl="standard"] small'); if (q) q.textContent = on ? 'depth 10, fastest' : 'depth 4, fastest'; if (t) t.textContent = on ? 'depth 12 + deeper pass on close calls' : 'depth 5 + deeper pass on close calls'; }));
    } });
}
function runReview(lvl) {
  rvCancelPool();
  const job = ++reviewJob, states = positions.slice(), mv = moves.slice(), sig = sigOf(), you = rvYou();
  const P = rvParams(lvl);
  modal({ title: 'Analysing game…', html: '<div class="sub">The engine is checking every move.</div><div class="bar2"><i id="rvBar"></i></div>', sticky: true, buttons: [{ text: 'Cancel', fn: () => { reviewJob++; rvCancelPool(); } }] });
  const pool = revPool = rvPoolRun({ states, time: P.time, depth: P.depth, multipv: 3, workerUrl: rvWorkerUrl(), onProgress: (p) => { const b = $('rvBar'); if (b && job === reviewJob) b.style.transform = 'scaleX(' + Math.round(p * 100) / 100 + ')'; } });
  pool.promise.then((r) => {
    if (revPool === pool) revPool = null;
    if (job !== reviewJob) return;
    if (!Array.isArray(r)) { closeModal(); return toast('Analysis was cancelled or failed'); }
    const R = { sig, states, mv, you, res: r, engine: rvEngOf(r), lvl, deep: false, id: Date.now().toString(36), t: Date.now() };
    rvBuild(R); review = R; revShow = true; revSel = 0; rvLastView = -1;
    if (typeof noteAssist === 'function') noteAssist('eng'); // engine analysis of a bot game still being played: unrated (rating.js)
    saveGame(); rvRecord(R); rvSaveAna(R);
    if (page === 'game') render();
    showSummary();
    if (lvl === 'standard') rvDeepPass(R, job); else rvFinish(R);
  });
}
const RV_DEEP_MS = 40000; // the whole deeper pass, however long the game is
function rvDeepPass(R, job) { // close calls again, deeper: rounds of ReviewCore.deepPlan() until nothing is left to check or the time is used up
  const sf = rvSfOn(), done = new Set(), end = Date.now() + RV_DEEP_MS, lanes = Math.max(1, Math.min(((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1, sf ? 3 : 4));
  let got = 0;
  const over = () => {
    R.deepRun = false;
    if (got) { R.deep = true; saveGame(); rvRecord(R); rvSaveAna(R); }
    if (page === 'game' && !retry) render();
    if ($('modal').dataset.kind === 'summary' && !retry) showSummary(true);
    rvFinish(R);
  };
  const round = () => {
    const left = end - Date.now(), plan = left > 1500 ? ReviewCore.deepPlan(R.rc, done) : [];
    if (!plan.length) return got || R.deepRun ? over() : rvFinish(R);
    const per = Math.round(Math.max(1500, Math.min(3000, left * lanes / plan.length))), idx = plan.slice(0, Math.max(1, Math.floor(left * lanes / per))), p0 = R.deepP || 0; // long games: fewer positions, not less time for each
    R.deepRun = true;
    const pool = revPool = rvPoolRun({ states: R.states, indices: idx, time: per, depth: sf ? 18 : 8, multipv: 3, workerUrl: rvWorkerUrl(), onProgress: (p) => { R.deepP = p0 + (1 - p0) * p; rvDeepTick(); } });
    const guard = setTimeout(() => pool.cancel(), left + 1000);
    pool.promise.then((r) => {
      clearTimeout(guard);
      if (revPool === pool) revPool = null;
      if (job !== reviewJob || review !== R) { R.deepRun = false; return; }
      const out = Array.isArray(r) ? r : r && r.results ? r.results : []; // a cancelled pool still hands back what it finished
      out.forEach((x, j) => { const i = idx[j]; if (x && typeof x.score === 'number') { done.add(i); if (x.depth >= ((R.res[i] && R.res[i].depth) || 0)) { R.res[i] = x; got++; } } });
      if (got) rvBuild(R);
      if (Array.isArray(r) && out.length === idx.length) round(); else over(); // skipped by the player or out of time
    });
  };
  round();
}
function rvDeepTick() {
  const p = review && review.deepP != null ? Math.round(review.deepP * 100) : 0;
  const a = $('rvDeepPct'), b = $('rvDeepBar'), s = $('rvSumDeep'); if (a) a.textContent = p + '%'; if (b) b.style.transform = `scaleX(${p / 100})`; if (s) s.textContent = `Deeper check of close calls… ${p}%`;
}
function rvFinish(R) { rvStoreTactics(R); rvCoach(R); }

// ---------------------------------------------------------------- coach comment (after the review is final) + history
function rvCoach(R) {
  try {
    if (R.coachDone || !R.you || !window.CoachUI || !CoachUI.reviewSay || review !== R) return;
    R.coachDone = true;
    const mine = R.rc.keyMoments.filter((m) => RV_BAD.includes(m.kind) && R.states[m.i].turn === R.you); // keyMoments are biggest-swing first
    if (!mine.length) { CoachUI.reviewSay('review.coach_clean'); return; }
    const m = mine[0];
    CoachUI.reviewSay(m.kind === 'miss' ? 'review.coach_miss' : 'review.coach_mistake', { san: PGN.sanFull(R.mv[m.i], R.states[m.i]), best: R.rc.bestSan[m.i] || 'a better move' });
  } catch (e) {}
}
function rvRecord(R) {
  try {
    if (!window.ReviewHistory) return;
    const rc = R.rc, two = !R.you;
    ReviewHistory.add({ id: cfg.mode === 'import' && reviewRec ? 'rv_' + reviewRec.id : R.id, t: R.t, opp: cfg.mode === 'import' ? `${R.you ? rvOppName(false) : `${(cfg.names && cfg.names.w) || 'White'} vs ${(cfg.names && cfg.names.b) || 'Black'}`}, ${rvSrcName()}` : cfg.mode === 'bot' && cfg.bot ? `${cfg.bot.name} (${cfg.bot.elo})` : 'Two players', mode: cfg.mode, you: R.you, res: resCode(),
      gid: typeof reviewRec !== 'undefined' && reviewRec ? reviewRec.id : gameId,
      acc: two ? (rc.acc.w != null && rc.acc.b != null ? (rc.acc.w + rc.acc.b) / 2 : null) : rc.accYou, accOpp: two ? null : rc.accOpp, perf: two ? null : rc.perfYou, n: R.mv.length, lvl: R.lvl + (R.deep ? '+' : '') });
  } catch (e) {}
}
function openReviewHistory() {
  if (!window.ReviewHistory) return;
  modal({ title: `${rvIc('trending-up')} Accuracy trend`, cls: 'wide', kind: 'trend', html: ReviewHistory.html(), buttons: [{ text: 'Clear history', cls: 'danger', close: false, fn: () => { if (confirm('Delete all saved review summaries?')) { ReviewHistory.clear(); openReviewHistory(); } } }, { text: 'Close', cls: 'primary' }] });
}
window.openReviewHistory = openReviewHistory;

// ---------------------------------------------------------------- summary (modal on desktop, full-screen sheet on phones <= 700 px: see app.css "summary sheet")
const rvReduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
function rvResult() { // {code, outcome (your view, null without a side)} of the game on the board
  const code = typeof resCode === 'function' ? resCode() : '*', you = review && review.you;
  return { code, outcome: !you || code === '*' ? null : code === '1/2-1/2' ? 'draw' : (code === '1-0') === (you === 'w') ? 'win' : 'loss' };
}
function rvCountUp(root) { // accuracy numbers count up from 0 (~700 ms, ease-out)
  const els = [...root.querySelectorAll('[data-count]')]; if (!els.length || rvReduced()) return;
  const t0 = performance.now(), D = 700;
  const step = (t) => {
    const p = Math.max(0, Math.min(1, (t - t0) / D)), k = 1 - Math.pow(1 - p, 3);
    els.forEach((e) => { e.textContent = Math.round(+e.dataset.count * k) + '%'; });
    if (p < 1 && document.contains(els[0])) requestAnimationFrame(step);
  };
  els.forEach((e) => { e.textContent = '0%'; }); requestAnimationFrame(step);
}
function rvBurst(power) { // short confetti burst on a full-screen canvas (< 1 s, no library); nothing under reduced motion
  try {
    if (rvReduced() || !document.body) return;
    const cv = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    cv.className = 'rvburst'; cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const COL = ['#9f90fe', '#5ab5f5', '#7bb751', '#f4c244', '#ff7769', '#ffffff'], N = Math.round(70 * (power || 1));
    const ps = Array.from({ length: N }, () => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9, v = 7 + Math.random() * 8;
      return { x: W / 2 + (Math.random() - 0.5) * W * 0.25, y: H * 0.62, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.5, w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, c: COL[(Math.random() * COL.length) | 0] };
    });
    const t0 = performance.now(), D = 950;
    const frame = (t) => {
      const p = (t - t0) / D; g.clearRect(0, 0, W, H);
      if (p >= 1) { cv.remove(); return; }
      g.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
      for (const q of ps) {
        q.x += q.vx; q.y += q.vy; q.vy += 0.42; q.vx *= 0.985; q.r += q.vr;
        g.save(); g.translate(q.x, q.y); g.rotate(q.r); g.fillStyle = q.c; g.fillRect(-q.w / 2, -q.h / 2, q.w, q.h); g.restore();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  } catch (e) {}
}
function rvShareData() { // Contract C payload (your side; White's side when nobody is "you")
  const R = review, rc = R.rc, me = R.you || 'w', ot = opp(me), res = rvResult();
  const names = cfg.mode === 'import' ? { w: (cfg.names && cfg.names.w) || 'White', b: (cfg.names && cfg.names.b) || 'Black' }
    : cfg.mode === 'bot' && cfg.bot ? { [cfg.human]: 'You', [opp(cfg.human)]: cfg.bot.name } : { w: 'White', b: 'Black' };
  let best = null;
  for (const kind of ['brilliant', 'great']) {
    const k = rc.cls.findIndex((c, i) => c === kind && R.states[i].turn === me);
    if (k >= 0) { best = { san: PGN.sanFull(R.mv[k], R.states[k]), kind }; break; }
  }
  const rec = typeof reviewRec !== 'undefined' && reviewRec ? reviewRec : null;
  return { title: 'Game analysis', white: names.w, black: names.b, result: res.code, outcome: res.outcome, accYou: rc.acc[me], accOpp: rc.acc[ot],
    counts: Object.assign({}, rc.count[me]), best, date: rec && rec.date ? rec.date : Date.now(), src: cfg.mode === 'import' ? cfg.src || 'pgn' : 'local' };
}
function rvReanalyse() { closeModal(); if (thinking) return toast('Wait for the bot to move'); rvLoadSf().then(() => startReviewDialog()); } // the current review stays until the new run finishes
function showSummary(again) { // again = true: repaint after the deeper pass (keeps the scroll position)
  const top = again && $('modal').querySelector('.mbody') ? $('modal').querySelector('.mbody').scrollTop : 0;
  const R = review; if (!R || !R.rc) return;
  const rc = R.rc, n = rc.E.length, you = R.you, sides = you ? [you, opp(you)] : ['w', 'b'];
  const nm = (c) => (you ? (c === you ? esc(rvYouName()) : rvOppName(true) ? esc(rvOppName(true)) : 'Opponent') : c === 'w' ? 'White' : 'Black');
  const pct = (v) => (v == null ? '–' : Math.round(v) + '%');
  const res = rvResult();
  const head = res.code !== '*' ? `<div class="rvsres ${res.outcome || ''}">${res.outcome === 'win' ? `${esc(rvYouName())} won` : res.outcome === 'loss' ? `${esc(rvYouName())} lost` : res.outcome === 'draw' ? 'Draw' : 'Result'}, ${esc(res.code)}</div>` : '';
  const cards = sides.map((c) => `<div class="acc${you && c === you ? ' you' : ''}"><span class="accn"><i class="pc ${c}"></i>${nm(c)}</span><b ${rc.acc[c] != null ? `data-count="${Math.round(rc.acc[c])}"` : ''}>${pct(rc.acc[c])}</b><span>accuracy</span></div>`).join('');
  const seg = (v) => `<span class="rvph${v == null ? ' na' : v >= 80 ? ' hi' : v >= 60 ? ' mid' : ' lo'}">${pct(v)}</span>`;
  const phase = `<div class="rvphase"><div class="rvphh"><span></span><span>Opening</span><span>Middle</span><span>End</span></div>` +
    sides.map((c) => `<div class="rvphr"><span class="rvphn">${nm(c)}</span>${['opening', 'middlegame', 'endgame'].map((p) => seg(rc.phase[c][p])).join('')}</div>`).join('') + '</div>';
  const hn = you ? ['You', 'Opp'] : ['W', 'B'], hcell = `<div class="rvci"><span></span><span></span><span>${hn[0]}</span><span>${hn[1]}</span></div>`;
  const counts = `<div class="rvcnt rvcnth" aria-hidden="true">${hcell}${hcell}</div><div class="rvcnt">` +
    RV_ORDER.map((k) => `<div class="rvci${sides.every((c) => !rc.count[c][k]) ? ' zero' : ''}">${rvBadge(k, true)}<span class="rvcn">${RV_NAME[k]}</span><b class="rvl ${k}">${rc.count[sides[0]][k]}</b><b class="o">${rc.count[sides[1]][k]}</b></div>`).join('') + '</div>';
  const km = rc.keyMoments.map((m) => {
    const mover = R.states[m.i].turn, who = you ? nm(mover) : mover === 'w' ? 'White' : 'Black';
    const best = rc.mateMissed[m.i] || (rc.bestSan[m.i] ? 'best was ' + rc.bestSan[m.i] : '');
    return `<button data-i="${m.i}">${rvBadge(m.kind, true)} <b>${esc(rvMoveLabel(m.i))}</b> <span class="rvl ${m.kind}">${RV_NAME[m.kind]}</span> <span class="sub">${who}${best ? ', ' + esc(best) : ''}${RV_BAD.includes(m.kind) ? ` (−${(m.loss / 100).toFixed(1)})` : ''}</span></button>`;
  }).join('');
  const note = R.deepRun ? `<span id="rvSumDeep">Deeper check of close calls… ${Math.round((R.deepP || 0) * 100)}%</span>` : R.deep ? 'Close calls were checked again at greater depth.' : R.lvl === 'quick' ? 'Quick analysis.' : '';
  const mi = rc.mistakeIdx, tac = R.rc.tactic && R.rc.tactic.some((t, i) => t && rvIsTactic(R, i));
  const more = `<div class="rvmore">${tac ? `<button class="chip" data-x="tac">${rvIc('target')} Practice missed tactics</button>` : ''}<button class="chip" data-x="trend">${rvIc('trending-up')} Trend</button><button class="chip" data-x="re">${rvIc('rotate-ccw')} Re-analyse</button></div>`;
  const canShare = !!(window.ShareCard && typeof ShareCard.open === 'function');
  const moms = ReviewCore.decisive(rc, R.states, 3).map((k) => {
    const c = rc.cls[k], e = rvWhy(R, k);
    return `<li><button class="rvmomh" data-i="${k}">${rvBadge(c, true)}<b>${esc(rvMoveLabel(k))}</b><span class="rvl ${c}">${RV_NAME[c]}</span><span class="sub">${nm(R.states[k].turn)}</span></button>${e ? rvWhyP(e) : ''}` +
      `<div class="rvmomb">${e && e.line.length ? `<button data-why="${k}">Show why</button>` : ''}${R.res[k] && R.res[k].move ? `<button data-try="${k}">Try again</button>` : ''}</div></li>`;
  }).join('');
  const all = !!R.sumAll;
  modal({ title: `<span>Game analysis</span><button class="rvx" data-x="close" aria-label="Close">${rvIc('x') || '✕'}</button>`, cls: 'wide rvsum' + (again ? ' still' : ''), kind: 'summary', html:
    `${head}<div class="accrow">${cards}</div>` +
    (moms ? `<h3 class="rvmomt">What decided the game</h3><ul class="rvmoms">${moms}</ul>` : '<p class="rvmom0">No mistakes or blunders in this game.</p>') +
    `<button class="rvallb" id="rvAllBtn" aria-expanded="${all}" aria-controls="rvAll">All details${rvIc('chevron-down')}</button><div id="rvAll"${all ? '' : ' hidden'}>` +
    `${rvGraph(R, 560, Math.round(Math.max(80, Math.min(130, 50 + n))), view, 'evgraph')}` +
    `<div class="sub rvnote">${note}${R.saved ? ' Saved analysis.' : ''}${rvEngName(R) ? ` <small>Engine: ${rvEngName(R)}.</small>` : ''}</div>${rvIllegalNote(R)}` +
    `<label>Moves</label>${counts}<label>Accuracy by phase</label>${phase}` +
    `<label>Key moments</label><div class="kmoves">${km || '<span class="sub">No mistakes or blunders. Clean game!</span>'}</div>${more}</div>`,
    buttons: [{ text: 'Start review', icon: 'play', cls: 'primary', fn: () => { revShow = true; goto(mi.length ? mi[0] + 1 : 1); } }]
      .concat(canShare ? [{ text: 'Share', icon: 'share-2', close: false, fn: () => { try { ShareCard.open(rvShareData()); } catch (e) { toast('Could not make the share card'); } } }] : [], [{ text: 'Close' }]),
    init(b) {
      const card = b.parentNode, x = card.querySelector('.mtitle [data-x="close"]'); if (x) x.onclick = closeModal;
      const ab = b.querySelector('#rvAllBtn'); ab.onclick = () => { R.sumAll = !R.sumAll; b.querySelector('#rvAll').hidden = !R.sumAll; ab.setAttribute('aria-expanded', String(R.sumAll)); };
      b.querySelectorAll('.rvmoms button').forEach((y) => (y.onclick = () => {
        const d = y.dataset, k = +(d.i || d.why || d.try); closeModal(); revShow = true; goto(k + 1);
        if (d.why) startDemo(k); else if (d.try) startRetry(k);
      }));
      if (top) b.scrollTop = top;
      b.querySelector('#evgraph').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); closeModal(); revShow = true; goto(Math.round((e.clientX - r.left) / r.width * (n - 1))); };
      b.querySelectorAll('.kmoves button').forEach((y) => (y.onclick = () => { closeModal(); revShow = true; goto(+y.dataset.i + 1); }));
      b.querySelectorAll('.rvmore [data-x]').forEach((y) => (y.onclick = () => { const a = y.dataset.x; if (a === 'tac') location.href = './puzzles.html?set=mistakes'; else if (a === 'trend') openReviewHistory(); else if (a === 're') rvReanalyse(); }));
      if (!again) rvCountUp(b);
      const accMe = you ? rc.acc[you] : null;
      if (res.outcome === 'win' && accMe != null && accMe >= 80 && !R.celebrated) { R.celebrated = true; setTimeout(() => rvBurst(1), 250); }
    } });
}

// ---------------------------------------------------------------- retry this position (lightweight mode: swaps the board for a one-position puzzle, restores the game afterwards)
function startRetry(k) {
  if (!rvOK() || k < 0) return;
  const R = review, r = R.res[k], st = R.states[k]; if (!r || !r.move) return;
  const lines = rvLines(k), best = r.move, ok = [best];
  const sc = (ln) => (ln.mate != null ? (ln.mate > 0 ? 1 : -1) * (1500 - 5 * Math.min(60, Math.abs(ln.mate))) : Math.max(-1500, Math.min(1500, ln.score || 0)));
  if (lines[1] && lines[1].move && sc(lines[0]) - sc(lines[1]) <= 25 && !(lines[0].mate != null && lines[0].mate > 0 && !(lines[1].mate != null && lines[1].mate > 0))) ok.push(lines[1].move);
  const stash = { positions, moves, sans, evals, view, selected, legalNow, over, result, premove, clk, clkSnap, flipped, thinking };
  retry = { k, stash, best, ok, bestSan: lines[0] ? lines[0].san : '', msg: `Find the best move for ${st.turn === 'w' ? 'White' : 'Black'}`, good: false, done: false, tries: 0, showAns: false, t0: Date.now() };
  positions = [st]; moves = []; sans = []; evals = [0]; view = 0; selected = -1; legalNow = Chess.legal(st); over = false; result = null; premove = null; clk = null; clkSnap = [null]; flipped = st.turn === 'b';
  marks.arrows = []; marks.squares = []; closeModal(); render();
}
// "Show why": plays the explanation's line on the board, then goes back to the reviewed move. It runs as a finished retry (retry.demo), so everything
// app.js already does for a retry holds here too: no saving, no moves on the board, the real game kept in retry.stash.
function startDemo(k) {
  if (!rvOK() || k < 0) return;
  const R = review, e = rvWhy(R, k); if (!e || !e.line.length) return;
  const n = e.from === 'after' ? k + 1 : k; // plies already on the board when the line starts
  const stash = { positions, moves, sans, evals, view, selected, legalNow, over, result, premove, clk, clkSnap, flipped, thinking };
  retry = { k, stash, demo: true, e, i: 0, best: null, ok: [], bestSan: '', done: true, good: false, tries: 0, showAns: false, t0: Date.now(), timer: 0,
    msg: e.from === 'after' ? `After ${rvMoveLabel(k)}` : `Instead of ${rvMoveLabel(k)}` };
  positions = R.states.slice(0, n + 1); moves = R.mv.slice(0, n); sans = sans.slice(0, n); evals = evals.slice(0, n + 1); view = n; selected = -1;
  legalNow = Chess.legal(positions[n]); over = false; result = null; premove = null; clk = null; clkSnap = positions.map(() => null);
  marks.arrows = []; marks.squares = []; closeModal(); render();
  retry.timer = setTimeout(demoStep, 900);
}
function demoStep() {
  const r = retry; if (!r || !r.demo) return;
  if (view !== positions.length - 1) return; // the player is stepping through it by hand: stop there
  if (r.i >= r.e.line.length) return endRetry(false);
  const m = r.e.line[r.i], before = positions[view], next = Chess.apply(before, m), cap = !!(before.board[m.to] || m.flag === 'ep');
  positions.push(next); moves.push(m); sans.push(r.e.sans[r.i]); evals.push(evals[evals.length - 1]); clkSnap.push(null); view++; r.i++;
  legalNow = Chess.legal(next); pendingAnim = { m, rev: false }; sfx(cap ? 'capture' : 'move'); render();
  r.timer = setTimeout(demoStep, r.i >= r.e.line.length ? 3000 : 1100); // the last position stays a little longer, then the game comes back
}
function endRetry(replacing) { // replacing = true: the caller (new game / import) is about to overwrite the game state, nothing to restore
  const r = retry; if (!r) return; retry = null; clearTimeout(r.timer);
  if (!replacing) {
    const s = r.stash;
    positions = s.positions; moves = s.moves; sans = s.sans; evals = s.evals; selected = -1; over = s.over; result = s.result; premove = null; clkSnap = s.clkSnap; flipped = s.flipped; thinking = s.thinking;
    clk = s.clk; if (clk) clk.t0 += Date.now() - r.t0; // the time spent on the puzzle is not charged to the game clock
    view = Math.min(positions.length - 1, r.k + 1); legalNow = Chess.legal(last()); marks.arrows = []; marks.squares = [];
    if (page === 'game') render();
  }
  document.body.classList.toggle('reviewing', rvOn());
}
function retryMove(m) { // called from app.js attempt() instead of play() while retry is active
  const r = retry; if (!r || r.done) return;
  const before = cur();
  if (r.ok.some((x) => rvSame(x, m))) {
    const exact = rvSame(r.best, m), next = Chess.apply(before, m);
    positions.push(next); moves.push(m); sans.push(PGN.sanFull(m, before)); evals.push(0); view = positions.length - 1; selected = -1; legalNow = Chess.legal(next); pendingAnim = { m, rev: false };
    r.done = true; r.good = true; r.msg = exact ? 'Correct - best move!' : `Correct - a strong alternative (engine's top choice: ${r.bestSan})`;
    sfx('win'); if (window.CoachUI && CoachUI.reviewSay) CoachUI.reviewSay('review.retry_correct');
  } else {
    r.tries++; r.good = false; r.msg = 'Not quite - try again'; selected = -1; sfx('lose');
    if (window.CoachUI && CoachUI.reviewSay && (r.tries === 1 || r.tries % 3 === 0)) CoachUI.reviewSay('review.retry_wrong');
  }
  render();
}
function rvDemoBtns() { return '<button data-rv="again">Play again</button><button class="primary" data-rv="exitretry">Back to game</button>'; }
function rvRetrySlim() { // phones: the line under the board carries the message and the buttons (the panel is not shown there)
  const r = retry;
  return `<span class="gsmsg">${esc(!r.demo && !r.tries && !r.done && !r.showAns ? `${positions[0].turn === 'w' ? 'White' : 'Black'} to move` : r.msg)}</span><span class="gsbtn">${r.demo ? rvDemoBtns() : r.done ? '<button data-rv="exitretry">Back to review</button>' : `${r.showAns ? '' : '<button data-rv="ans">Show answer</button>'}<button data-rv="exitretry">Exit</button>`}</span>`;
}
function rvRetryHtml() {
  if (retry.demo) return `<div class="rvhead"><b>Show why</b><span class="rvacc">${esc(retry.msg)}</span></div><div class="rvwhy">${rvWhyP(retry.e)}</div><div class="rvnav">${rvDemoBtns()}</div>`;
  const r = retry, mover = positions[0].turn === 'w' ? 'White' : 'Black';
  let h = `<div class="rvhead"><b>${rvIc('rotate-ccw')} Retry position</b><span class="rvacc">${mover} to move</span></div>`;
  h += `<div class="rvretry ${r.done ? 'ok' : r.tries ? 'bad' : ''}">${esc(r.msg)}</div>`;
  h += '<div class="rvnav">' + (r.done ? '<button class="primary" data-rv="nextretry">Next mistake</button><button data-rv="exitretry">Back to review</button>'
    : '<button data-rv="ans">Show answer</button><button data-rv="exitretry">Exit retry</button>') + '</div>';
  return h;
}

// ---------------------------------------------------------------- explore: free side lines from any position of an analysed game (never stored)
// Like retry, the game arrays are stashed and the board shows the game up to the branch point + the side line; exEnd() puts the game back
// untouched. Branch moves go through exMove() (from attempt() in app.js), never play(): no save, no archive, no clock, no coach, no goal events.
// explore = { base (branch point = position index in the game), stash {...game state}, R (review at the start), eng 'sf'|'bi', off, gen, busy, me }
let explore = null, exPumping = null, exMemo = { key: '', out: [] };
const exCache = new Map(), exInflight = new Map(), exFailed = new Set(); // position key -> engine result (Bot.evaluate shape)
const EX_AUTO_KEY = 'chessExploreAuto';
const exAuto = () => !cfg.ana && rvStore.get(EX_AUTO_KEY) !== '0'; // analysis board: you always move both sides
const exOn = () => !!explore;
const exBusy = () => !!(explore && explore.busy);
const exKey = (s) => Chess.posKey(s) + (s.half >= 100 ? '|50' : '');
function exCan() { // may a board move start / extend a side line right now?
  try {
    if (retry || cfg.variant || typeof ExploreCore === 'undefined') return false; // the retry drill owns the board until it ends
    if (explore) return true;
    if (!positions || page !== 'game' || lesson() || thinking) return false;
    if (cfg.ana) return document.body.dataset.page === 'analyze' && !atLatest(); // analysis board: a move at an earlier position starts a side line
    const av = document.body.classList.contains('rv-mode');
    if (!av && !rvOn()) return false;
    if (!av && !over && atLatest()) return false; // a live game under review: a move at the end still continues the game
    return true;
  } catch (e) { return false; }
}
function exStart() {
  const R = rvOK() ? review : null;
  if (exCache.size > 600) { exCache.clear(); exFailed.clear(); }
  if (R) R.states.forEach((s, i) => { const r = R.res[i]; if (r && (r.move || r.mate === 0)) exCache.set(exKey(s), r); });
  explore = { base: view, R, eng: R && R.engine === 'stockfish' ? 'sf' : 'bi', off: positions[0].turn === 'b' ? 1 : 0, gen: 0, busy: false, t0: Date.now(),
    stash: { positions, moves, sans, evals, legalNow, over, result, clk, clkSnap } };
  positions = positions.slice(0, view + 1); moves = moves.slice(0, view); sans = sans.slice(0, view); evals = evals.slice(0, view + 1);
  over = false; result = null; premove = null; clk = null; clkSnap = positions.map(() => null);
  document.body.classList.add('exploring');
}
function exEnd(replacing, toView) { // replacing = true: the caller is about to overwrite the game state
  const x = explore; if (!x) return; explore = null; x.gen = -1;
  document.body.classList.remove('exploring');
  if (replacing) return;
  const s = x.stash;
  positions = s.positions; moves = s.moves; sans = s.sans; evals = s.evals; legalNow = s.legalNow; over = s.over; result = s.result; premove = null; clkSnap = s.clkSnap;
  clk = s.clk; if (clk) clk.t0 += Date.now() - x.t0;
  view = Math.max(0, Math.min(positions.length - 1, toView == null ? x.base : toView)); selected = -1; rvLastView = -1; marks.arrows = []; marks.squares = [];
  exSay('Back to the game');
  if (page === 'game') render();
}
function exMoveList() { return explore ? { sans: explore.stash.sans, cur: explore.base } : null; } // app.js: the move list keeps showing the game
function exSay(t) { // polite screen-reader announcement (persistent live region outside the re-rendered panel)
  try { let e = document.getElementById('exLive'); if (!e) { e = document.createElement('div'); e.id = 'exLive'; e.className = 'sr-only'; e.setAttribute('aria-live', 'polite'); document.body.appendChild(e); } e.textContent = t; } catch (err) {}
}
function exMove(m, byEngine) {
  if (!explore) { if (!exCan()) return; exStart(); }
  const x = explore, before = cur(), keep = ExploreCore.cut(positions.length, view);
  positions.length = keep; moves.length = keep - 1; sans.length = keep - 1; evals.length = keep; clkSnap.length = keep; // a new move replaces the rest of the line
  const next = Chess.apply(before, m), st = Chess.status(next), cap = !!(before.board[m.to] || m.flag === 'ep'), txt = PGN.sanFull(m, before);
  positions.push(next); moves.push(m); sans.push(txt); clkSnap.push(null);
  evals.push(st === 'checkmate' ? (next.turn === 'w' ? -99000 : 99000) : st === 'stalemate' || st === 'insufficient' ? 0 : Chess.score(next, 2));
  view = positions.length - 1; selected = -1; legalNow = Chess.legal(next); x.gen++;
  if (!noAnimNext) pendingAnim = { m, rev: false };
  marks.arrows = []; marks.squares = [];
  if (!byEngine) x.me = before.turn;
  buzz(cap ? 14 : 8);
  const res = ExploreCore.resultOf(next, Chess);
  if (st === 'checkmate') sfx('win'); else if (res) sfx('draw');
  else if (st === 'check') { sfx(cap ? 'capture' : 'move'); setTimeout(() => sfx('check'), 220); }
  else sfx(m.promo ? 'promote' : m.flag === 'castleK' || m.flag === 'castleQ' ? 'castle' : cap ? 'capture' : 'move');
  exSay((byEngine ? 'Engine plays ' : '') + ExploreCore.plyLabel(view - 1, x.off, txt) + (res ? '. ' + res.text : ''));
  exCancelStale();
  render();
  if (!byEngine && exAuto() && !res) exReply(true);
}
function exReply(auto) { // the engine plays its best move here (auto-reply after your move, or "Show reply")
  const x = explore; if (!x || x.busy) return;
  const s = cur(), g = x.gen; if (ExploreCore.resultOf(s, Chess)) return;
  x.busy = true; x.wait = auto ? 'reply' : 'show'; renderReviewPanel(); exStatus();
  const t0 = Date.now();
  exGet(s).then((r) => r || exGet(s)).then((r) => {
    const fin = () => {
      if (explore !== x) return;
      x.busy = false; x.wait = null;
      if (x.gen !== g || cur() !== s) { renderReviewPanel(); exStatus(); return; } // you stepped away meanwhile
      const m = r && r.move && Chess.legal(s).find((y) => rvSame(y, r.move));
      if (m) exMove(m, true); else { toast('The engine has no move here'); render(); }
    };
    const w = Math.max(0, 450 - (Date.now() - t0)); // never instant: a short "think" so the reply reads as a move
    if (w) setTimeout(fin, w); else fin();
  });
}
function exStatus() { const s = $('status'); if (s && explore) { s.textContent = exMsg(); const ab = $('abTitle'); if (ab) ab.textContent = s.textContent; } }
function exMsg() { // status line while exploring (app.js render)
  const r = ExploreCore.resultOf(cur(), Chess);
  if (explore.busy) return 'Engine is thinking…';
  if (r) return 'Exploring: ' + r.text;
  return `Exploring: ${cur().turn === 'w' ? 'White' : 'Black'} to move`;
}
function exTerminal(s) {
  if (!Chess.legal(s).length) { const m = Chess.inCheck(s); return { move: null, score: m ? -100000 : 0, mate: m ? 0 : null, pv: [], alts: [], depth: 0 }; }
  if (!Chess.sound(s) || Chess.insufficient(s.board) || (s.half || 0) >= 100) return { move: null, score: 0, mate: null, pv: [], alts: [], depth: 0 };
  return null;
}
// quick engine: Stockfish when the review used it and it is available, else the built-in engine in the bot worker (app.js ask)
function exGet(s) {
  const k = exKey(s);
  if (exCache.has(k)) return Promise.resolve(exCache.get(k));
  if (exInflight.has(k)) return exInflight.get(k).p;
  const t = exTerminal(s); if (t) { exCache.set(k, t); return Promise.resolve(t); }
  const sf = !!(explore && explore.eng === 'sf' && rvSfOn()), ses = revPool ? 3 : 0, job = { sf, ses };
  job.p = (sf ? SfEngine.evaluate(s, { depth: 12, time: 600, multipv: 4, session: ses }).catch(() => null) : Promise.resolve(null))
    .then((r) => (r && !r.cancelled ? r : job.dead ? null : ask({ type: 'deep', state: s, depth: 4, time: 500, multipv: 3 }).then((d) => (d && d.deep) || null)))
    .catch(() => null)
    .then((r) => { if (exInflight.get(k) === job) exInflight.delete(k); if (r && !job.dead) exCache.set(k, r); return job.dead ? null : r; });
  exInflight.set(k, job); return job.p;
}
// the user moved on quickly: stop searches of positions that are no longer on screen or in the line
function exCancelStale() {
  if (!explore || !exInflight.size) return;
  const want = new Set(exNeeded().map(exKey));
  let kill = false;
  exInflight.forEach((j, k) => { if (!want.has(k) && !j.sf) kill = true; });
  if (kill) exInflight.forEach((j, k) => { if (!j.sf) { j.dead = true; exInflight.delete(k); } }); // the restart drops every built-in search: wanted ones are asked again
  if (kill) exPumping = null; // a Stockfish search is short: let it finish (its result is cached)
  if (kill) { try { killWorker(); } catch (e) {} } // the built-in search cannot be interrupted inside the worker: restart it (no bot runs while exploring)
}
function exNeeded() { const out = [cur()]; for (let i = positions.length - 1; i >= explore.base; i--) if (positions[i] !== cur()) out.push(positions[i]); return out; }
function exPump() { // analyse what the panel needs, current position first; one search at a time
  const x = explore; if (!x || exPumping || cfg.ana) return; // analysis board: its engine lines (app.js analyze) cover the side line
  const need = exNeeded().find((s) => { const k = exKey(s); return !exCache.has(k) && !exFailed.has(k); });
  if (!need) return;
  const k = exKey(need); exPumping = k;
  exGet(need).then((r) => {
    const mine = exPumping === k; if (mine) exPumping = null; // not mine: dropped as stale by exCancelStale
    if (!r && mine && !exCache.has(k)) exFailed.add(k);
    if (explore !== x) return;
    if (typeof drag !== 'undefined' && drag) renderReviewPanel(); else render(); // eval bar, arrows, square badge, panel
  });
}
function exRes(i) { const s = positions[i]; return s ? exCache.get(exKey(s)) : undefined; }
function exEvalAt(i) { const r = exRes(i); return r ? rvLineEval(positions[i], r) : null; }
function exClassNow() { // per branch move {k, cls, cp, mate, best}; memoised on the line + what has been analysed
  const x = explore, key = sigOf() + '#' + exCache.size;
  if (exMemo.key === key) return exMemo.out;
  const res = positions.map((s, i) => (i >= x.base ? exCache.get(exKey(s)) : undefined));
  exMemo = { key, out: ExploreCore.classify(positions, moves, res, x.base, { sanFull: PGN.sanFull, Chess }) };
  return exMemo.out;
}
function exCands() { // the engine's candidate moves for the side to move here: [{move, san, ev, cp, cls, pv}]
  const s = cur(), r = exRes(view); if (!r) return null;
  const raw = (r.alts && r.alts.length ? r.alts : r.move ? [{ move: r.move, score: r.score, mate: r.mate, pv: r.pv || [] }] : []).filter((l) => l && l.move).slice(0, 4);
  const L = Chess.legal(s), best = raw.length ? ExploreCore.moverCp(raw[0]) : 0;
  return raw.map((ln, i) => { const mm = L.find((x) => rvSame(x, ln.move)); if (!mm) return null;
    return { move: mm, san: PGN.sanFull(mm, s), ev: rvLineEval(s, ln), cp: ExploreCore.moverCp(ln), cls: ExploreCore.candLabel(best, ExploreCore.moverCp(ln), i), pv: rvPv(s, ln.pv, 5).slice(1).join(' ') }; }).filter(Boolean);
}
function exShowCands() { return !(exAuto() && explore.me && cur().turn !== explore.me); } // "Engine replies": the engine's own turn needs no suggestions
function exArrows() {
  if (cfg.ana || !revArrow || !exShowCands() || explore.busy) return []; // analysis board: app.js anaArrows
  const C = exCands() || [];
  return C.map((c, i) => ({ from: c.move.from, to: c.move.to, col: i === 0 ? '#64a135' : '#4aa3df', w: i === 0 ? 16 : 9, op: i === 0 ? 0.85 : 0.5 })).reverse(); // best drawn last (on top), thickest
}
function exPanelHtml() {
  const x = explore, b = x.base, off = x.off, bs = sans.slice(b), cls = exClassNow(), here = cur(), fin = ExploreCore.resultOf(here, Chess);
  const auto = exAuto(), seg = (v, t, on) => `<button type="button" data-ex="mode" data-v="${v}" aria-pressed="${on}" class="${on ? 'on' : ''}">${t}</button>`;
  let h = `<div class="rvhead exhead"><b>${rvIc('route')} Exploring</b><span class="rvacc">${esc(ExploreCore.branchHead(b, off, x.stash.sans[b - 1]))}</span>` +
    `<span class="rvbtns"><button class="primary exback" data-ex="back" title="Back to the game (Esc)">${rvIc('undo-2')} Back to game</button></span></div>`;
  if (fin) h += `<div class="exres" role="status">${esc(fin.text)}</div>`;
  if (cfg.ana) { // analysis board: a plain side line (the engine lines above cover it); nothing here is saved unless you use Save analysis
    h += `<div class="exline" aria-label="Side line">${bs.length ? '' : '<span class="sub">Make any move on the board to start a side line.</span>'}`;
    bs.forEach((sn, i) => { const k = b + i, num = i === 0 || (k + off) % 2 === 0 ? `<span class="exn">${esc(ExploreCore.plyLabel(k, off, '').trim())}</span>` : '';
      h += `<button type="button" class="exm${view === k + 1 ? ' cur' : ''}" data-ex="go" data-v="${k + 1}" aria-label="${esc(ExploreCore.plyLabel(k, off, sn))}"${view === k + 1 ? ' aria-current="true"' : ''}>${num}${esc(sn)}</button>`; });
    return h + `</div><div class="rvnav exctl"><button data-ex="prev" ${view <= b ? 'disabled' : ''} aria-label="Previous move in the side line">${rvIc('chevron-left') || '◀'}</button><button data-ex="next" ${view >= positions.length - 1 ? 'disabled' : ''} aria-label="Next move in the side line">${rvIc('chevron-right') || '▶'}</button></div>`;
  }
  h += `<div class="exmode" role="group" aria-label="Opponent">${'<span class="exml">Opponent:</span>'}${seg('auto', `${rvIc('cpu')} Engine replies`, auto)}${seg('both', `${rvIc('users')} I move both sides`, !auto)}</div>`;
  h += `<div class="exline" aria-label="Side line">`;
  if (!bs.length) h += '<span class="sub">Make any move on the board to start a side line. Nothing here is saved.</span>';
  bs.forEach((sn, i) => {
    const k = b + i, c = cls[i] && cls[i].cls, num = i === 0 || (k + off) % 2 === 0 ? `<span class="exn">${esc(ExploreCore.plyLabel(k, off, '').trim())}</span>` : '';
    h += `<button type="button" class="exm${view === k + 1 ? ' cur' : ''}" data-ex="go" data-v="${k + 1}" aria-label="${esc(ExploreCore.plyLabel(k, off, sn))}${c ? ', ' + RV_NAME[c] : ''}"${view === k + 1 ? ' aria-current="true"' : ''}>${num}${esc(sn)}${c ? rvBadge(c, true) : ''}</button>`;
  });
  h += '</div>';
  const busy = x.busy || (exPumping && !exRes(view));
  h += `<div class="rvnav exctl"><button data-ex="prev" ${view <= b ? 'disabled' : ''} aria-label="Previous move in the side line">${rvIc('chevron-left') || '◀'}</button><button data-ex="next" ${view >= positions.length - 1 ? 'disabled' : ''} aria-label="Next move in the side line">${rvIc('chevron-right') || '▶'}</button>` +
    `<button data-ex="reply" ${x.busy || fin ? 'disabled' : ''} title="The engine plays its best move once">${rvIc('cpu')} Show reply</button></div>`;
  const ev = exEvalAt(view);
  if (ev) { const pct = ev.mate != null ? (ev.cp >= 0 ? 100 : 0) : 50 + 50 * Math.tanh(ev.cp / 600); h += `<div class="rvbar" title="Evaluation (White's view)"><i style="transform:scaleX(${(pct / 100).toFixed(3)})"></i><span class="${ev.cp >= 0 ? 'wl' : 'bl'}">${rvEvalText(ev)}</span></div>`; }
  const k = view - 1;
  if (k >= b) {
    const c = cls[k - b] || {}, sn = sans[k];
    h += `<div class="rvmove">${c.cls ? rvBadge(c.cls) : '<span class="rvb exwait" aria-hidden="true"></span>'}<div><b>${esc(ExploreCore.plyLabel(k, off, sn))}</b> ${c.cls ? `<span class="rvl ${c.cls}">${RV_NAME[c.cls]}</span>` : `<span class="sub">${Chess.sound(positions[k]) ? 'checking…' : 'not judged'}</span>`}${c.cp != null ? ` <span class="rvev">${rvEvalText({ cp: c.cp, mate: c.mate })}</span>` : ''}`;
    if (c.cls && c.best && !['best', 'brilliant', 'great', 'book'].includes(c.cls)) h += `<div class="rvsub">Best was <b>${esc(c.best)}</b></div>`;
    h += '</div></div>';
  }
  if (!fin) {
    const C = exCands(), show = exShowCands(), side = here.turn === 'w' ? 'White' : 'Black';
    h += `<div class="rvlines exsug"><div class="rvlh"><span>${x.busy ? 'Engine is thinking…' : show ? `Suggested moves, ${side}` : `${side} (engine) to move`}${busy ? ' <i class="exspin" aria-label="Thinking"></i>' : ''}</span><label class="rvarr"><input type="checkbox" data-ex="arrow" ${revArrow ? 'checked' : ''}> arrows</label></div>`;
    if (show && C) C.forEach((c, i) => {
      h += `<button class="rvline exc" data-ex="cand" data-i="${i}" aria-label="Play ${esc(c.san)}, ${RV_NAME[c.cls]}, evaluation ${rvEvalText(c.ev)}"><span class="rvev">${rvEvalText(c.ev)}</span><b>${esc(c.san)}</b><span class="rvl ${c.cls}">${i === 0 ? 'Best' : RV_NAME[c.cls]}</span><span class="rvpv">${esc(c.pv)}</span></button>`;
    });
    else if (show && !C) h += '<div class="sub exwaitln">Looking for the best moves…</div>';
    h += '</div>';
  }
  h += `<div class="rvsub" style="padding:4px 0;opacity:.7"><small>Quick engine: ${x.eng === 'sf' && rvSfOn() ? 'Stockfish' : 'Built-in'}, side lines are not saved</small></div>`;
  return h;
}
function exAct(a, el) {
  const x = explore; if (!x) return;
  if (a === 'back') exEnd(false);
  else if (a === 'go') goto(+el.dataset.v);
  else if (a === 'prev') goto(view - 1);
  else if (a === 'next') goto(view + 1);
  else if (a === 'reply') exReply(false);
  else if (a === 'mode') { rvStore.set(EX_AUTO_KEY, el.dataset.v === 'auto' ? '1' : '0'); render(); }
  else if (a === 'arrow') { revArrow = el.checked; drawMarks(); }
  else if (a === 'cand') {
    if (x.busy) return;
    const c = (exCands() || [])[+el.dataset.i]; if (!c) return;
    exMove(c.move);
  }
}

// ---------------------------------------------------------------- phone board screens: ONE bottom bar (shell.js #gBar, ui-kit .bbar; app.css "board bottom bar")
// Shown at <= 700 px (portrait) on every board screen; desktop keeps #ctl / #navrow / #acts. Slots by screen (body class gb-*):
//   gb-game  bot / friend game   Options | Takeback          | Back | Forward   (Options = everything of #acts + Hint, All moves, Sound)
//   gb-rv    analysis view       Options | REVIEW (main)     | Back | Forward   (body.rv-mode: a saved / imported game)
//   gb-ana   analyze.html        Options | LINES (main)      | Back | Forward   (LINES shows / hides the engine-lines panel)
// The analysis view and analyze.html also get body.bview: move strip on top, player rows, board, one slim info line (#gSlim).
const gbMode = () => (document.body.dataset.page === 'analyze' ? 'ana' : document.body.classList.contains('rv-mode') ? 'rv' : 'game');
let gbWired = false, gbShown = '';
function gbWire() {
  if (gbWired || !$('gBar')) return; gbWired = true;
  $('gbOpt').onclick = () => { const m = gbMode(); if (m === 'rv') rvmOptions(); else if (m === 'ana') anaOptions(); else gameOptions(); };
  $('gbMain').onclick = () => { const m = gbMode(); if (m === 'rv') rvmReview(); else if (m === 'ana') startReview(); else { const u = $('undoBtn'); if (u && !u.disabled) u.click(); } }; // analyze.html: Review = the review of the moves played (Lines moved to Settings / Options)
  if ($('gbExp')) $('gbExp').onclick = () => { if (typeof anaExpToggle === 'function') anaExpToggle(); };
  if ($('gSlim')) $('gSlim').onclick = (e) => { const x = e.target.closest('[data-rv]'); if (x) rvAct(x.dataset.rv); };
  rvmHold($('gbBack'), -1); rvmHold($('gbFwd'), 1);
}
function rvmInit() { // app.js enterAnalysisView: the analysis view of a saved / imported game
  document.body.classList.add('rvm', 'bview'); gbPaint();
}
function rvmHold(el, dir) { // tap = one step; press and hold = repeat (after 380 ms, every 110 ms)
  let t1 = 0, t2 = 0;
  const stop = () => { clearTimeout(t1); clearInterval(t2); t1 = t2 = 0; };
  const step = () => { if (el.disabled) return stop(); goto(view + dir); };
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); stop(); step(); t1 = setTimeout(() => { t2 = setInterval(step, 110); }, 380); });
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((k) => el.addEventListener(k, stop));
  el.addEventListener('click', (e) => { if (e.detail === 0) step(); }); // keyboard (Enter / Space); pointer taps were handled on pointerdown
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
function rvmReview() { // no analysis yet: run it; otherwise the summary (a saved analysis loads without an engine run)
  if (explore) exEnd(false);
  if (rvOK()) { revShow = true; render(); return showSummary(); }
  const gid = rvGid();
  if (gid && window.AnalysisStore && AnalysisStore.get(gid) && rvRestoreSaved(gid)) { render(); return showSummary(); }
  startReview();
}
// ---- Options lists (ui-kit .uilist / .uirow inside the shared modal). A row with data-b clicks that desktop button (hidden on phones), so both share one code path
const gbMuted = () => (window.getMuted ? getMuted() : !!(window.Store && Store.get('chessMuted') === '1'));
function gbRow(o, icon, t, sub) { // o = {b: button id} | {o: action key}; disabled mirrors the desktop button; a hidden desktop button = no row
  const btn = o.b ? $(o.b) : null; if (o.b && (!btn || btn.hidden)) return '';
  const off = !!(btn && btn.disabled);
  return `<button type="button" class="uirow" ${o.b ? `data-b="${o.b}"` : `data-o="${o.o}"`}${off ? ' disabled' : ''}><i class="uirow-i">${rvIc(icon)}</i><span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span></button>`;
}
function gbSwitch(o, icon, t, on, sub) { return `<button type="button" class="uirow" role="switch" data-o="${o}" aria-checked="${on}"><i class="uirow-i">${rvIc(icon)}</i><span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span><span class="uiswitch"></span></button>`; }
const gbSound = () => gbSwitch('sound', gbMuted() ? 'volume-x' : 'volume-2', 'Sound', !gbMuted());
// act(o, el) handles data-o rows (return true when it handled the row; the list then stays as it is); data-b rows close the list and click the desktop button
function gbList(title, kind, html, act) {
  modal({ title, cls: 'optsheet', kind, html: `<div class="uilist">${html}</div>`, buttons: [{ text: 'Close' }],
    init(bd) {
      bd.onclick = (e) => {
        const x = e.target.closest('[data-b], [data-o]'); if (!x || x.disabled) return;
        if (x.dataset.o === 'sound') { const b = $('muteBtn2'); if (b) b.click(); x.setAttribute('aria-checked', String(!gbMuted())); const i = x.querySelector('.uirow-i'); if (i) i.innerHTML = rvIc(gbMuted() ? 'volume-x' : 'volume-2'); return; }
        if (x.dataset.o && act && act(x.dataset.o, x) === true) return;
        closeModal();
        if (x.dataset.b) { const b = $(x.dataset.b); if (b && !b.disabled) b.click(); }
      };
    } });
}
function gameOptions() { // bot / friend game: everything of the desktop #acts menu + Hint + All moves + Sound
  const two = cfg.mode !== 'bot';
  gbList('Game options', 'gopt',
    gbRow({ b: 'hintBtn' }, 'lightbulb', 'Hint', 'The coach points at a good move') + gbRow({ b: 'newBtn' }, 'plus', 'New game') + gbRow({ b: 'flipBtn' }, 'refresh-cw', 'Flip board') +
    gbRow({ b: 'resignBtn' }, 'flag', 'Resign', two ? 'Choose who resigns' : '') + gbRow({ b: 'drawBtn' }, 'handshake', two ? 'Draw' : 'Offer a draw') +
    gbRow({ b: 'reviewBtn' }, 'chart-column', 'Review game', 'Engine analysis of every move') + gbRow({ o: 'moves' }, 'list', 'All moves') +
    gbRow({ b: 'pgnBtn' }, 'clipboard', 'PGN / FEN', 'Copy, download or load a game') + (variantOn() ? gbRow({ o: 'how' }, 'book-open', 'How it works', GameModes.title()) : '') + gbSound(),
    (o) => { if (o === 'how') { closeModal(); Modes.how(cfg.variant); return true; } if (o === 'moves') { closeModal(); if (window.openMoveList) openMoveList(); return true; } });
}
function rvmOptions() { // analysis view of a saved / imported game
  if (variantOn()) return GameModes.rvOptions();
  const auto = exAuto(), ok = rvOK(), canShare = ok && window.ShareCard && typeof ShareCard.open === 'function';
  const list = cfg.mode === 'import' ? 'import.html' : 'history.html';
  const seg = `<div class="uirow uiseg" role="group" aria-label="Explore opponent"><i class="uirow-i">${rvIc('route')}</i><span class="uirow-t">Explore: opponent<span class="uirow-s">Who answers your side-line moves</span></span><span class="seg"><button type="button" data-o="auto" aria-pressed="${auto}" class="${auto ? 'on' : ''}">${rvIc('cpu')} Engine</button><button type="button" data-o="both" aria-pressed="${!auto}" class="${!auto ? 'on' : ''}">${rvIc('users')} Me</button></span></div>`;
  gbList('Options', 'rvmopt',
    gbRow({ o: 'flip' }, 'refresh-cw', 'Flip board') + gbRow({ o: 'pgn' }, 'clipboard', 'Copy PGN / FEN') + seg +
    gbSwitch('arrows', 'eye', 'Engine arrows', revArrow) +
    (canShare ? gbRow({ o: 'share' }, 'share-2', 'Share') : '') + (ok ? gbRow({ o: 're' }, 'rotate-ccw', 'Re-analyse') : '') +
    gbRow({ b: 'newBtn' }, 'plus', 'New game', 'Leaves the analysis: an empty board') + gbSound() +
    gbRow({ o: 'list' }, 'arrow-left', cfg.mode === 'import' ? 'Back to imported games' : 'Back to game list'),
    (o, x) => {
      if (o === 'auto' || o === 'both') { rvStore.set(EX_AUTO_KEY, o === 'auto' ? '1' : '0'); x.parentNode.querySelectorAll('button').forEach((y) => { const on = y === x; y.classList.toggle('on', on); y.setAttribute('aria-pressed', String(on)); }); if (page === 'game') render(); return true; }
      if (o === 'arrows') { revArrow = !revArrow; x.setAttribute('aria-checked', String(revArrow)); render(); return true; }
      closeModal();
      if (o === 'flip') { flipped = !flipped; render(); }
      else if (o === 'pgn') openShare();
      else if (o === 'share') { try { ShareCard.open(rvShareData()); } catch (err) { toast('Could not make the share card'); } }
      else if (o === 're') rvReanalyse();
      else if (o === 'list') location.href = list;
      return true;
    });
}
function anaOptions() { // analyze.html: engine settings + everything of the desktop panel (#anaCtl, #acts)
  const lv = $('anaLv'), eng = $('anaEng'), note = $('anaEngNote');
  const seg = (o, cur, opts, dis) => `<span class="seg" role="radiogroup">${opts.map(([k, t]) => `<button type="button" role="radio" data-o="${o}" data-v="${k}" aria-checked="${k === cur}" class="${k === cur ? 'on' : ''}"${dis ? ' disabled' : ''}>${t}</button>`).join('')}</span>`;
  const segRow = (icon, t, sub, h) => `<div class="uirow uiseg" role="group" aria-label="${t}"><i class="uirow-i">${rvIc(icon)}</i><span class="uirow-t">${t}${sub ? `<span class="uirow-s">${esc(sub)}</span>` : ''}</span>${h}</div>`;
  const hd = (t) => `<div class="uilist-h">${t}</div>`, X = typeof anaUiAct === 'function'; // ana-ui.js rows: hub, editor, practice, sessions, share, settings
  const lines = document.body.classList.contains('ana-lines');
  gbList('Analysis options', 'anaopt',
    (X ? hd('Position') + gbRow({ o: 'x:hub' }, 'microscope', 'New analysis', 'Paste, set up, a game or a saved analysis') + gbRow({ o: 'x:edit' }, 'pencil', 'Edit position', 'Open this position in the editor') +
      gbRow({ o: 'x:practice' }, 'bot', 'Practice vs computer', 'Play a bot from this position') : '') +
    gbRow({ o: 'load' }, 'clipboard-paste', 'Load FEN / PGN', 'Paste a position or a game') + gbRow({ b: 'flipBtn' }, 'refresh-cw', 'Flip board') +
    (X ? hd('Save &amp; share') + gbRow({ o: 'x:save' }, 'save', 'Save analysis', 'Moves, side line and title, on this device') + gbRow({ o: 'x:prev' }, 'book-marked', 'Load previous', 'Your saved analyses') +
      gbRow({ o: 'x:share' }, 'share-2', 'Share', 'The game as PGN text') + gbRow({ o: 'x:cpgn' }, 'copy', 'Copy PGN') + gbRow({ o: 'x:cfen' }, 'copy', 'Copy FEN', 'The position on the board') : '') +
    gbRow({ b: 'pgnBtn' }, 'clipboard', 'PGN / FEN', 'Copy, download or load a game') +
    hd('Engine') + (X ? gbRow({ o: 'x:settings' }, 'settings', 'Settings', 'Sounds, evaluation bar, arrows, engine lines') : '') + gbSwitch('lines', 'activity', 'Engine lines', lines, 'The lines panel under the board') +
    segRow('gauge', 'Strength', '', seg('lvl', lv ? lv.value : 'normal', Object.entries(AnaCore.LEVELS).map(([k, v]) => [k, v.label]))) +
    (eng ? segRow('cpu', 'Engine', note ? note.textContent.replace(/^Engine:\s*/, '') : '', seg('eng', eng.value, [['sf', 'Stockfish'], ['bi', 'Built-in']], eng.disabled)) : '') +
    gbSwitch('arrows', 'eye', 'Suggestion arrows', SET.anaArrows !== false, 'Engine arrows: the best move') +
    hd('Game') + gbRow({ b: 'undoBtn' }, 'undo-2', 'Take back a move') + gbRow({ b: 'newBtn' }, 'plus', 'New board', 'Reset to the start position') +
    gbRow({ b: 'reviewBtn' }, 'chart-column', 'Review game', 'Label every move (Brilliant … Blunder)') + gbRow({ o: 'moves' }, 'list', 'All moves') +
    gbRow({ b: 'resignBtn' }, 'flag', 'Resign') + gbRow({ b: 'drawBtn' }, 'handshake', 'Draw') + gbSound() +
    gbRow({ o: 'games' }, 'arrow-left', 'Back to My Games'),
    (o, x) => {
      if (o === 'lines') { anaLinesSet(!document.body.classList.contains('ana-lines')); x.setAttribute('aria-checked', String(document.body.classList.contains('ana-lines'))); return true; }
      if (o.indexOf('x:') === 0) { closeModal(); anaUiAct(o.slice(2)); return true; }
      if (o === 'lvl' || o === 'eng') {
        const sel = o === 'lvl' ? lv : eng; if (!sel || sel.disabled) return true;
        sel.value = x.dataset.v; sel.dispatchEvent(new Event('change'));
        x.parentNode.querySelectorAll('button').forEach((y) => { const on = y === x; y.classList.toggle('on', on); y.setAttribute('aria-checked', String(on)); });
        return true;
      }
      if (o === 'arrows') { anaArrowsSet(SET.anaArrows === false); x.setAttribute('aria-checked', String(SET.anaArrows !== false)); return true; }
      closeModal();
      if (o === 'load') anaLoadDialog();
      else if (o === 'moves') { if (window.openMoveList) openMoveList(); }
      else if (o === 'games') location.href = 'history.html';
      return true;
    });
}
function anaLoadDialog() { // phones: the desktop "Load FEN / PGN" box as a dialog (same parser: app.js anaLoadText)
  modal({ title: 'Load FEN / PGN', kind: 'anaload', html: '<textarea id="anaTxt2" rows="5" spellcheck="false" placeholder="Paste a FEN or a PGN here" aria-label="FEN or PGN"></textarea><div class="err" id="anaErr2" role="alert"></div>',
    buttons: [{ text: 'Analyze this', cls: 'primary', close: false, fn: () => { const t = $('anaTxt2'), r = anaLoadText(t ? t.value : ''); if (r.ok) { closeModal(); if (typeof anaHubClose === 'function') anaHubClose(); } else { const e = $('anaErr2'); if (e) e.textContent = r.error; } } }, { text: 'Cancel' }],
    init(b) { const t = b.querySelector('#anaTxt2'); if (t) setTimeout(() => t.focus(), 50); } });
}
function anaLinesSet(on) { // analyze.html: engine-lines panel under the board (phones); the slim line shows the top line while it is hidden
  document.body.classList.toggle('ana-lines', on); rvStore.set('chessAnaLines', on ? '1' : '0'); gbPaint();
}
function rvmSlimHtml() { // one line between the board and your row: the move's class badge + "Best was ..."
  if (explore) return '';
  if (variantOn()) return GameModes.slim();
  if (retry) return rvRetrySlim();
  if (view > 0 && (illegalAt(view - 1) || (rvOK() && rvUnjudged(view - 1)))) return rvUnjudgedText(view - 1);
  if (!rvOK()) return `<span class="sub">${rvIc('sparkles')} Tap <b>Review</b> for the engine analysis</span>`;
  const k = view - 1, R = review, rc = R.rc;
  if (k < 0) return `<span class="sub">Start position, ${rc.mistakeIdx.length ? `<b>${rc.mistakeIdx.length}</b> mistake${rc.mistakeIdx.length === 1 ? '' : 's'} to look at` : 'no mistakes found'}</span>`;
  const c = rc.cls[k], best = rc.bestSan[k] && !['book', 'best', 'brilliant', 'great'].includes(c) && rc.bestSan[k] !== PGN.sanFull(R.mv[k], R.states[k]);
  const why = rvWhy(R, k) ? '<button class="gswhy" data-rv="whysheet" aria-haspopup="dialog">Why</button>' : '';
  return `${rvBadge(c, true)}<b>${esc(rvMoveLabel(k))}</b> <span class="rvl ${c}">${RV_NAME[c]}</span>${why}${best ? ` <span class="sub">best was <b>${esc(rc.bestSan[k])}</b></span>` : ''} <span class="rvev">${rvEvalText({ cp: rc.E[view], mate: rc.mateE[view] })}</span>`;
}
function rvWhySheet(k) { // phones without room for the panel: the explanation in a sheet
  const R = review, e = rvWhy(R, k); if (!e) return;
  const c = R.rc.cls[k], own = !R.you || R.states[k].turn === R.you;
  modal({ title: `${esc(rvMoveLabel(k))}, ${RV_NAME[c].toLowerCase()}`, kind: 'why', html: rvWhyP(e), buttons: (e.line.length ? [{ text: 'Show why', cls: 'primary', fn: () => startDemo(k) }] : [])
    .concat(own && RV_BAD.includes(c) ? [{ text: 'Try again', fn: () => startRetry(k) }] : [], [{ text: 'Close' }]) });
}
function anaSlimHtml() { // analyze.html: the engine's top line + evaluation (or the status: who is to move, mate, stalemate)
  if (retry || rvOn() || (explore && !cfg.ana)) return rvmSlimHtml();
  const s = positions[view], who = s.turn === 'w' ? 'White' : 'Black', a = typeof anaSt !== 'undefined' ? anaSt : null;
  const ev = typeof anaEval !== 'undefined' && anaEval ? `<span class="rvev">${rvEvalText(anaEval)}</span>` : '';
  if (a && a.s === s && a.rows && a.rows[0]) { const r = a.rows[0]; return `<span class="sub">Best, ${who}</span> <b>${esc(r.san)}</b> <span class="sub">${esc(r.line.slice(1, 5).join(' '))}</span>${ev}`; }
  const box = $('anaBox'), t = box && !box.classList.contains('hide') ? box.textContent.trim() : '', st = $('status');
  return `<span class="sub">${esc(t && /checkmate|stalemate|no legal|calculating/i.test(t) ? t : st && st.textContent ? st.textContent : who + ' to move')}</span>${ev}`;
}
function gbPaint() { // after every render (app.js) and review-panel repaint: slot label / disabled states + the slim line
  const bar = $('gBar'); if (!bar || !positions) return;
  gbWire();
  const m = gbMode(), b = document.body;
  if (gbShown !== m) {
    gbShown = m; ['game', 'rv', 'ana'].forEach((k) => b.classList.toggle('gb-' + k, k === m));
    const [ic, t, main] = m === 'rv' || m === 'ana' ? ['sparkles', 'Review', 1] : ['undo-2', 'Takeback', 0];
    const mb = $('gbMain'); mb.innerHTML = `<i>${rvIc(ic)}</i><span>${t}</span>`; mb.classList.toggle('bbar-main', !!main);
    mb.setAttribute('aria-label', m === 'rv' ? 'Review: engine analysis and summary' : m === 'ana' ? 'Review the moves played (Brilliant … Blunder)' : 'Take back a move');
    if (m === 'ana') { const p = rvStore.get('chessAnaLines'); b.classList.toggle('ana-lines', p ? p === '1' : innerHeight >= 700); }
  }
  const bk = $('gbBack'), fw = $('gbFwd'), mb = $('gbMain');
  bk.disabled = view === 0; fw.disabled = view >= positions.length - 1;
  if (m === 'game') { const u = $('undoBtn'); mb.disabled = !u || u.disabled; }
  else { mb.disabled = false; mb.classList.toggle('done', (m === 'rv' || m === 'ana') && rvOK()); }
  mb.removeAttribute('aria-pressed'); mb.hidden = !!cfg.variant && m === 'rv'; // no engine review in the other game modes
  b.classList.toggle('retrying', !!retry);
  const s = $('gSlim'); if (s) s.innerHTML = m === 'rv' ? rvmSlimHtml() : m === 'ana' ? anaSlimHtml() : '';
  if (m === 'ana' && typeof anaUiPaint === 'function') anaUiPaint(); // ana-ui.js: title, opening name, explorer, phone eval bar
}
const rvmPaint = gbPaint;
// [%clk] clock comments of the reviewed PGN (imports are usually cleaned of them: then there is no clock box)
let rvClkMemo = { id: null, clk: null };
function rvClocks() {
  const rec = typeof reviewRec !== 'undefined' ? reviewRec : null; if (!rec || typeof rec.pgn !== 'string') return null;
  if (rvClkMemo.id === rec.id) return rvClkMemo.clk;
  let ck = null;
  try {
    const all = [...rec.pgn.replace(/^\[.*\]\s*$/gm, '').matchAll(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/g)].map((m) => (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000);
    if (all.length && all.length >= moves.length - 1) ck = all;
  } catch (e) { ck = null; }
  rvClkMemo = { id: rec.id, clk: ck }; return ck;
}
function rvPlyClock(c) { // app.js renderBar: the clock box of colour c at the viewed ply ('' without clock data)
  try {
    if (clk || explore) return '';
    const C = rvClocks(); if (!C) return '';
    const off = positions[0].turn === 'b' ? 1 : 0; let ms = null;
    for (let k = Math.min(view, C.length) - 1; k >= 0; k--) if (((k + off) % 2 === 0 ? 'w' : 'b') === c) { ms = C[k]; break; }
    if (ms == null) { const k0 = (c === 'w') === !off ? 0 : 1; if (C[k0] == null) return ''; ms = C[k0]; } // before its first move: its clock after that move (close to the start)
    return `<div class="clock pclk${positions[view].turn === c ? ' on' : ''}" aria-label="${c === 'w' ? 'White' : 'Black'} clock">${fmtClock(ms)}</div>`;
  } catch (e) { return ''; }
}

// ---------------------------------------------------------------- PGN export with analysis ([%eval] comments + ?! ? ?? ! !! glyphs)
function rvPgnToggle() { return rvOK() ? '<label class="tog" style="margin-top:8px"><span>Include analysis (eval comments, !? glyphs)</span><input type="checkbox" id="pgnAna"></label>' : ''; }
function rvPgn(on) {
  const g = currentGame();
  if (on && rvOK()) {
    const R = review, rc = R.rc, ev = ReviewCore.toPgnEvalComments(R.res, R.states);
    g.glyphs = []; g.comments = [];
    for (let i = 0; i < moves.length; i++) {
      const c = rc.cls[i]; g.glyphs.push(RV_GLYPH[c] || '');
      const parts = [ev[i + 1] || '']; if (RV_BAD.includes(c)) parts.push(`${RV_NAME[c]}${rc.bestSan[i] ? ', best was ' + rc.bestSan[i] : ''}`.trim()); else if (c === 'brilliant' || c === 'great') parts.push(RV_NAME[c] + ' move');
      g.comments.push(parts.filter(Boolean).join(' '));
    }
  }
  return PGN.build(g);
}
function rvBindPgn(box, set) {
  const cb = box.querySelector('#pgnAna'); if (!cb) return;
  cb.onchange = () => { const t = rvPgn(cb.checked); box.querySelector('#pgnOut').value = t; set(t); };
}

// ---------------------------------------------------------------- keyboard: N / P next / previous mistake, R retry, S summary, A arrow, Esc leaves retry
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || page !== 'game' || lesson()) return;
  if ($('modal').style.display === 'flex') return;
  const k = e.key.toLowerCase();
  if (retry) { if (k === 'escape') endRetry(false); return; }
  if (explore) { const pr = $('promo'); if (k === 'escape' && !(pr && pr.style.display === 'flex')) exEnd(false); return; }
  if (!rvOn()) return;
  if (k === 'n') rvGotoMistake(1); else if (k === 'p') rvGotoMistake(-1);
  else if (k === 'r') { if (view > 0 && RV_BAD.includes(review.rc.cls[view - 1]) && (!review.you || review.states[view - 1].turn === review.you)) startRetry(view - 1); }
  else if (k === 's') showSummary(); else if (k === 'a') { revArrow = !revArrow; drawMarks(); renderReviewPanel(); }
});

// bots page: a link to the accuracy trend (legacy single-page layout has #botLeft)
(function () { const bl = document.getElementById('botLeft'); if (bl && !document.getElementById('rvTrendLink')) { const b = document.createElement('button'); b.id = 'rvTrendLink'; b.className = 'chip'; b.style.marginTop = '14px'; b.innerHTML = rvIc('trending-up') + ' Accuracy trend'; b.onclick = openReviewHistory; bl.appendChild(b); } })();
