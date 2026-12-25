// Chess app: game state, rendering, input (click / drag / premove / arrows), clocks, bots, review, PGN.
// Globals below (positions moves sans evals view selected legalNow flipped over thinking …) are shared with coach/coach-ui.js.
const NAME = { K:'king', Q:'queen', R:'rook', B:'bishop', N:'knight', P:'pawn' };
const COLOR = { w:'white', b:'black' };
const HEIGHT = { K:399, Q:387, R:331, B:360, N:330, P:266 };
const PVAL = { P:1, N:3, B:3, R:5, Q:9 };
const START_CNT = { P:8, N:2, B:2, R:2, Q:1 };
const FILES = 'abcdefgh';
const $ = (id) => document.getElementById(id);
const ic = (name, cls, label) => (window.Icon ? window.Icon(name, cls, label) : ''); // Lucide icon (icons.js) or '' when it is not loaded
const AV = (b, c) => (window.avatarHtml ? window.avatarHtml(b, c) : (b && b.avatar) || ''); // bot portrait <img> (bots.js) or the emoji
const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
const san = (m, st, list) => PGN.san(m, st, list);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
const opp = (c) => (c === 'w' ? 'b' : 'w');

// shared with pages.js through shell.js (single source: TCS, THEMES, tcOf)
const { TCS, THEMES, tcOf } = window.ChessShared;
const MULTI = !!document.body.dataset.page; // true on the real pages (game.html, learn.html); false on the legacy single-page index

// ---------------------------------------------------------------- state
// positions[i] is the position after i plies; moves[i] / sans[i] / evals[i+1] belong to ply i+1.
let positions, moves, sans, evals, view, selected, legalNow, flipped, over, thinking, botGen = 0;
let cfg = { mode:'two', bot:null, color:'w', human:null, tc:null, ana:false };
let startFen = PGN.START_FEN, result = null, premove = null, noMoveSq = -1, noAnimNext = false, pendingAnim = null;
let gameId = null, noSave = false, reviewRec = null, hiddenAt = 0;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let page = MULTI ? 'game' : 'bots', clk = null, clkSnap = [], review = null, reviewJob = 0;
const marks = { arrows:[], squares:[], draft:null };
let SET = { theme:'walnut', anim:true, hints:true, coords:true, autoq:false, evalbar:true, haptics:true, simple:false };
const buzz = (ms) => { try { if (SET.haptics !== false && navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {} }; // move/capture/check/win haptics now come from sfx() in sound.js

const mode = () => cfg.mode;
const humanColor = () => (cfg.mode === 'two' ? null : cfg.human);
const botColor = () => (cfg.mode === 'two' || cfg.mode === 'import' ? null : opp(cfg.human)); // 'import' = a reviewed game from chess.com/PGN: no bot ever moves
const importName = (c) => { const n = cfg.names && cfg.names[c], e = cfg.elos && cfg.elos[c]; return (n || (c === 'w' ? 'White' : 'Black')) + (e ? ` (${e})` : ''); };
const atLatest = () => view === positions.length - 1;
const cur = () => positions[view];
const last = () => positions[positions.length - 1];
const lesson = () => !!(window.CoachUI && CoachUI.lessonActive());
// An illegal move that both players carried on from (pgn.js illegalMove): the reason in words, or '' for any other half-move k of the game.
const illegalAt = (k) => { const l = typeof exOn === 'function' && exOn() ? explore.stash.moves : moves; return (l && l[k] && l[k].illegal) || ''; };
const variantOn = () => !!(cfg.variant && window.GameModes); // another game mode (variants.js, modes-game.js): king of the hill, crazyhouse, fog of war
const fogOn = () => variantOn() && cfg.variant === 'fog';
const shown = () => (fogOn() ? GameModes.seen(cur()) : cur()); // the position as the player may see it: draw and click with this one, play with cur()
const illegalMark = (k) => (illegalAt(k) ? `<span class="mill" title="${esc(illegalAt(k))}">Illegal</span>` : '');
const illegalLine = (k, san) => (illegalAt(k) ? `<div class="millwhy"><b>${esc(san)}</b> is illegal. ${esc(illegalAt(k))}</div>` : '');

// ---------------------------------------------------------------- settings
function loadSettings() { try { Object.assign(SET, Store.getJSON('chessSettings', {})); } catch (e) {} applySettings(); }
function saveSettings() { Store.setJSON('chessSettings', SET); }
function applySettings() {
  if (window.Theme) SET.theme = Theme.applyBoard(SET.theme); // palette + highlight colours (maps old ids like 'green')
  else { const [l, d] = THEMES[SET.theme] || THEMES.green, r = document.documentElement.style; r.setProperty('--lightsq', l); r.setProperty('--darksq', d); }
  document.body.classList.toggle('nocoords', !SET.coords); document.body.classList.toggle('noeval', !SET.evalbar);
  // Simple mode (game.html only): no engine bar, three big buttons Hint | Takeback | More on phones (app.css "simple mode")
  document.body.classList.toggle('simple', !!SET.simple && document.body.dataset.page === 'game');
}
function openSettings() {
  const tog = (k, t) => `<div class="tog"><span>${t}</span><input type="checkbox" data-k="${k}" ${SET[k] ? 'checked' : ''}></div>`;
  modal({ title:'Settings', html:
    `<label>Board theme</label><div class="chips">${Object.entries(THEMES).map(([k, [l, d]]) => `<button class="sw ${SET.theme === k ? 'on' : ''}" data-t="${k}" title="${k}"><i style="background:${l}"></i><i style="background:${d}"></i></button>`).join('')}</div>` +
    `<label>Gameplay</label>${tog('anim', 'Move animation')}${tog('hints', 'Show legal moves')}${tog('autoq', 'Always promote to queen')}${tog('coords', 'Board coordinates')}${tog('evalbar', 'Evaluation bar')}${tog('simple', 'Simple mode')}${tog('haptics', 'Haptic feedback')}`,
    buttons:[{ text:'Done', cls:'primary' }],
    init(b) {
      b.querySelectorAll('.sw').forEach((e) => (e.onclick = () => { SET.theme = e.dataset.t; b.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === e)); applySettings(); saveSettings(); }));
      b.querySelectorAll('input[data-k]').forEach((e) => (e.onchange = () => { SET[e.dataset.k] = e.checked; applySettings(); saveSettings(); if (page === 'game') render(); }));
    } });
}

// ---------------------------------------------------------------- modal / toast
let modalReturn = null;
function trapTab(root, e) {
  if (e.key !== 'Tab') return;
  const f = [...root.querySelectorAll('button:not(:disabled), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
}
function modal(o) {
  const m = $('modal');
  if (!m.dataset.kind && m.style.display !== 'flex') modalReturn = document.activeElement;
  m.innerHTML = `<div class="mcard ${o.cls || ''}" role="dialog" aria-modal="true" aria-labelledby="mtitleId"><div class="mtitle" id="mtitleId">${o.title || ''}</div><div class="mbody">${o.html || ''}</div><div class="mbtns"></div></div>`;
  const bt = m.querySelector('.mbtns');
  (o.buttons || []).forEach((b) => {
    const e = document.createElement('button'); e.textContent = b.text; e.className = b.cls || ''; if (b.icon && ic(b.icon)) e.insertAdjacentHTML('afterbegin', ic(b.icon) + ' ');
    e.onclick = () => { if (b.close !== false) closeModal(); if (b.fn) b.fn(); };
    bt.appendChild(e);
  });
  m.dataset.kind = o.kind || ''; m.style.display = 'flex'; m.onclick = (e) => { if (e.target === m && !o.sticky) closeModal(); };
  m.onkeydown = (e) => { if (e.key === 'Escape' && (!o.sticky || o.esc)) { e.stopPropagation(); closeModal(); if (o.esc) o.esc(); } else trapTab(m, e); };
  if (o.init) o.init(m.querySelector('.mbody'));
  const first = bt.querySelector('.primary') || bt.querySelector('button') || m.querySelector('.mcard'); if (first) { if (!first.hasAttribute('tabindex') && first.tagName !== 'BUTTON') first.tabIndex = -1; first.focus(); }
  const card = m.querySelector('.mcard'); if (card) card.scrollTop = 0; // focusing the button at the end must not scroll the title away
}
function closeModal() {
  $('modal').style.display = 'none'; $('modal').innerHTML = ''; $('modal').dataset.kind = '';
  const r = modalReturn; modalReturn = null; if (r && r.focus && document.contains(r)) { try { r.focus(); } catch (e) {} }
}
let toastT = 0;
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2600); }

// ---------------------------------------------------------------- bot worker (search runs off the UI thread)
let worker = null, workerOK = typeof Worker !== 'undefined', reqSeq = 0;
const reqs = new Map();
function localRun(msg) { // in-thread fallback for bot moves (the post-game review runs through ReviewPool, see review-ui.js)
  return new Promise((res) => setTimeout(() => {
    try {
      if (msg.type === 'deep') { res({ deep: Bot.evaluate(msg.state, { time: msg.time || 4000, depth: msg.depth || 8, multipv: msg.multipv || 3 }) }); return; }
      res({ move: Bot.choose(msg.state, msg.profile, { history: msg.history, ply: msg.ply, time: msg.time }) });
    } catch (e) { res({ error: String(e) }); }
  }, 30));
}
function getWorker() {
  if (!workerOK) return null; if (worker) return worker;
  try {
    worker = location.protocol === 'file:' && window.WORKER_SRC ? new Worker(URL.createObjectURL(new Blob([window.WORKER_SRC], { type:'text/javascript' }))) : new Worker('bot-worker.js');
    worker.onmessage = (e) => {
      const d = e.data, r = reqs.get(d.id); if (!r) return;
      if (d.progress != null) { if (r.onProgress) r.onProgress(d.progress); return; }
      reqs.delete(d.id); r.res(d);
    };
    worker.onerror = () => { workerOK = false; try { worker.terminate(); } catch (e) {} worker = null; const old = [...reqs.values()]; reqs.clear(); old.forEach((r) => localRun(r.msg, r.onProgress).then(r.res)); };
  } catch (e) { workerOK = false; worker = null; }
  return worker;
}
function ask(msg, onProgress) {
  const id = ++reqSeq; msg.id = id;
  return new Promise((res) => {
    const w = getWorker();
    if (w) { reqs.set(id, { res, msg, onProgress }); w.postMessage(msg); } else localRun(msg, onProgress).then(res);
  });
}
function killWorker() { // drop in-flight bot searches by restarting the worker
  if (worker && reqs.size) { try { worker.terminate(); } catch (e) {} worker = null; reqs.forEach((r) => r.res({ cancelled: true })); reqs.clear(); }
}
const cancelBot = () => { botGen++; thinking = false; killWorker(); };

// ---------------------------------------------------------------- clocks
// cfg.tc = { k, base, inc, label } (shell.js TCS) or, for any other key ('2+1', custom 'x:...' from Play -> Friend, parsed by
// clock-core.js when the page loads it), also p: [stagesWhite, stagesBlack] of ClockCore stages { t, m, mode, a }: per-stage
// time added when the stage starts, Fischer increment, Bronstein delay or simple (US) delay. Stage = from each side's move count.
function tcFrom(k) {
  const t = tcOf(k); if (t || !k || k === 'none' || !window.ClockCore) return t;
  const c = ClockCore.fromKey(k); if (!c) return null;
  const s = c.p[0][0];
  return { k, base:s.t, inc:s.mode === 'fischer' ? s.a : 0, label:c.name, p:c.p };
}
const clkStages = (c) => (clk && clk.p ? clk.p[c === 'w' ? 0 : 1] : null);
const movesBy = (c, plies) => (c === positions[0].turn ? Math.ceil(plies / 2) : Math.floor(plies / 2)); // moves made by c after `plies`
function clkStage(c, n) { // stage in force for colour c after n of its moves
  const l = clkStages(c); let cum = 0;
  for (let i = 0; i < l.length - 1; i++) { cum += l[i].m || 0; if (n < cum) return i; }
  return l.length - 1;
}
const clkDelay = (c, n) => { const l = clkStages(c); if (!l) return 0; const s = l[clkStage(c, n == null ? movesBy(c, moves.length) : n)]; return s.mode === 'delay' ? s.a * 1000 : 0; };
const remain = (c) => (!clk ? null : clk[c] - (clk.run === c ? Math.max(0, Date.now() - clk.t0 - clkDelay(c)) : 0));
function initClock() {
  const t = cfg.tc; clk = t ? { w:t.base * 1000, b:t.base * 1000, base:t.base * 1000, inc:t.inc * 1000, p:t.p || null, run:null, t0:Date.now() } : null;
  if (clk && clk.p) { clk.w = clk.p[0][0].t * 1000; clk.b = clk.p[1][0].t * 1000; }
  clkSnap = [clk ? { w:clk.w, b:clk.b } : null];
}
function clockAfterMove(mover) {
  if (!clk) { clkSnap.push(null); return; }
  const now = Date.now();
  if (clk.p) { // staged / delay controls
    const n = movesBy(mover, moves.length), l = clkStages(mover), i0 = clkStage(mover, n - 1), s = l[i0];
    if (clk.run === mover) {
      const used = Math.max(0, now - clk.t0 - clkDelay(mover, n - 1));
      clk[mover] = Math.max(0, clk[mover] - used) + (s.mode === 'fischer' ? s.a * 1000 : s.mode === 'bronstein' ? Math.min(used, s.a * 1000) : 0);
    }
    const i1 = clkStage(mover, n); if (i1 !== i0) clk[mover] += l[i1].t * 1000;
  } else if (clk.run === mover) { clk[mover] = Math.max(0, clk[mover] - (now - clk.t0)) + clk.inc; }
  clk.run = moves.length >= 2 ? opp(mover) : null; clk.t0 = now;
  clkSnap.push({ w:clk.w, b:clk.b });
}
function fmtClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 10000) return '0:0' + (ms / 1000).toFixed(1); // 0:09.4
  const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), q = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(q).padStart(2, '0')}` : `${m}:${String(q).padStart(2, '0')}`;
}
function paintClocks() {
  if (!clk) return;
  for (const c of 'wb') {
    const el = document.querySelector(`.clock[data-c="${c}"]`); if (!el) continue;
    const live = atLatest(), ms = live ? remain(c) : (clkSnap[view] ? clkSnap[view][c] : remain(c));
    el.textContent = fmtClock(ms == null ? 0 : ms);
    const low = ms != null && ms < 10000 && !over;
    el.classList.toggle('on', live && clk.run === c && !over); el.classList.toggle('low', low); el.classList.toggle('dead', !!over && clk[c] <= 0);
    const tag = document.querySelector(`.clk-low[data-c="${c}"]`); if (tag && tag.hidden === low) tag.hidden = !low;
  }
}
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), dt = now - lastTick; lastTick = now;
  if (!clk || typeof positions === 'undefined') return;
  if (clk.run && !over) {
    if (page !== 'game' || lesson() || (fogOn() && GameModes.paused())) clk.t0 += dt;
    else if (remain(clk.run) <= 0) { timeoutLoss(clk.run); return; }
  }
  if (page === 'game') paintClocks();
}, 100);
function canMate(board, color) { // can `color` possibly checkmate? (material only)
  const own = []; board.forEach((p) => { if (p && p[0] === color && p[1] !== 'K') own.push(p[1]); });
  if (own.some((t) => t === 'P' || t === 'R' || t === 'Q')) return true;
  return own.length >= 2;
}
function timeoutLoss(c) {
  clk[c] = 0; clk.run = null; clkSnap[positions.length - 1] = { w:clk.w, b:clk.b };
  const win = opp(c), name = win === 'w' ? 'White' : 'Black';
  if (!cfg.variant && !canMate(last().board, win)) setResult({ winner:null, kind:'timeout', text:'Draw: time out vs insufficient material' });
  else setResult({ winner:win, kind:'timeout', text:`${name} wins on time` });
}

// ---------------------------------------------------------------- game lifecycle
function levelOf(elo) { return elo < 800 ? 1 : elo < 1300 ? 2 : elo < 1800 ? 3 : 4; }
// a bot from either roster: classic BOTS (bots.js) or personality bots (personas.js, which defines window.botById)
function botOf(id) { return id == null ? null : (window.botById ? window.botById(id) : BOTS.find((b) => b.id === id)) || null; }
// a personality bot's one-liner: 'start' | 'win' | 'lose' | 'draw' (from the bot's side); '' for classic bots
function botLine(k) { const l = cfg && cfg.bot && cfg.bot.lines; return l && typeof l[k] === 'string' ? l[k] : ''; }

function startGame(c) {
  cfg = { mode:c.mode, bot:c.bot || null, color:c.color || 'w', tc:c.tc || null, human:null, ana:!!c.ana, variant:window.Variants && Variants.has(c.variant) ? c.variant : null };
  cfg.human = c.mode === 'two' ? null : c.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : c.color;
  if (cfg.bot) $('level').value = String(levelOf(cfg.bot.elo));
  showPage('game'); newGame(c.fen || undefined);
}

function newGame(fen) {
  if (cfg.mode === 'import') cfg = { mode:'two', bot:null, color:'w', human:null, tc:null, ana:false }; // "New game" from an imported review: plain board
  if (document.body.classList.contains('rv-mode')) leaveAnalysisView();
  if (window.CoachUI) CoachUI.beforeNewGame();
  endRetry(true); exEnd(true); cancelBot(); invalidateReview(); noSave = false; reviewRec = null; gameId = newId(); rated = null; gFlags = {};
  const start = cfg.variant ? Variants.start(cfg.variant, fen) : fen ? Chess.fromFEN(fen) : Chess.newGame();
  startFen = fen || PGN.START_FEN;
  positions = [start]; moves = []; sans = []; evals = [0]; view = 0; selected = -1;
  legalNow = Chess.legal(start); over = false; thinking = false; result = null; premove = null; review = null;
  marks.arrows = []; marks.squares = [];
  flipped = humanColor() === 'b';
  initClock();
  syncNav(); render(); saveGame(); maybeBot();
  if (window.CoachUI) CoachUI.onNewGame();
  if (variantOn()) GameModes.onNew();
  if (cfg.mode === 'bot' && botLine('start') && !lesson()) toast(`${cfg.bot.name}: “${botLine('start')}”`); // toast() sets textContent
}

function detectEnd(prev, next, st) {
  if (next.v) { const k = Chess.posKey(next); return Variants.end(next, positions.filter((p) => Chess.posKey(p) === k).length); }
  const mover = prev.turn, name = mover === 'w' ? 'White' : 'Black';
  if (st === 'checkmate') return { winner:mover, kind:'mate', text:`Checkmate: ${name} wins!` };
  if (st === 'stalemate') return { winner:null, kind:'stalemate', text:'Stalemate: draw' };
  if (st === 'insufficient') return { winner:null, kind:'insufficient', text:'Draw: insufficient material' };
  const k = Chess.posKey(next);
  if (positions.filter((p) => Chess.posKey(p) === k).length >= 3) return { winner:null, kind:'repetition', text:'Draw: threefold repetition' };
  if ((next.half || 0) >= 100) return { winner:null, kind:'fifty', text:'Draw: 50-move rule' };
  return null;
}

function setResult(r) {
  if (over && result) return;
  result = r; over = true; cancelBot(); premove = null; selected = -1;
  if (clk) { clk.run = null; clkSnap[positions.length - 1] = { w:clk.w, b:clk.b }; }
  const human = humanColor();
  sfx(r.winner == null ? 'draw' : (!human || r.winner === human) ? 'win' : 'lose');
  render(); saveGame(); archiveGame(); setTimeout(showGameOver, 500);
  if (cfg.mode === 'bot' && human && r.winner === human && !lesson()) setTimeout(() => { window.Rewards && Rewards.confetti(); }, 350); // vis/rewards.js
}

function resCode() { return !result ? '*' : result.winner === 'w' ? '1-0' : result.winner === 'b' ? '0-1' : '1/2-1/2'; }

function showGameOver() {
  if (!over || !result || lesson() || page !== 'game') return;
  const r = result, human = humanColor();
  const title = r.winner == null ? 'Draw' : human ? (r.winner === human ? 'You won!' : (cfg.bot ? `${esc(cfg.bot.name)} won` : 'You lost')) : `${r.winner === 'w' ? 'White' : 'Black'} won`;
  const b = [{ text:'Rematch', icon:'repeat', cls:'primary', fn:rematch }];
  if (!cfg.variant) b.push({ text:'Review', icon:'chart-column', fn:startReview });
  if (cfg.mode === 'bot') b.push({ text:'Other bots', fn:() => showPage('bots') });
  if (MULTI) b.push({ text:'History', fn:() => { location.href = 'history.html'; } });
  b.push({ text:'PGN', fn:openShare }, { text:'Close' });
  modal({ title, html:`<div style="font-size:17px">${esc(r.text)}</div>${cfg.bot ? `<div class="sub mtop6">${AV(cfg.bot, 'in')} ${esc(cfg.bot.name)}, ${cfg.bot.elo}</div>` : ''}${overLine(r, human)}${variantOn() ? GameModes.endLine() : ratedLine() + matchLine()}`, buttons:b });
}
function overLine(r, human) { // personality bot's reaction (escaped); win/lose are from the bot's side
  const k = r.winner == null ? 'draw' : !human ? '' : r.winner === human ? 'lose' : 'win', t = k && cfg.mode === 'bot' ? botLine(k) : '';
  return t ? `<div class="sub mtop6 botsay"><i>“${esc(t)}”</i></div>` : '';
}
function ratedLine() { // "Your rating 826 +14" (or "Unrated: takeback used"), only for the bot game that just finished
  const g = rated; if (!g || cfg.mode !== 'bot' || !window.Rating) return '';
  if (g.unrated) return `<div class="rtdelta" id="rtDelta"><span>Unrated: ${esc(g.unrated)}</span><small>Takebacks, hints, engine analysis, custom positions and games without a move of yours don't count.</small></div>`;
  const cls = g.delta > 0 ? 'up' : g.delta < 0 ? 'down' : '', sign = g.delta > 0 ? '+' : g.delta < 0 ? '−' : '±', left = Rating.PROV - g.n;
  const say = `Your rating ${g.delta > 0 ? `went up ${g.delta} to` : g.delta < 0 ? `went down ${-g.delta} to` : 'stayed at'} ${g.after}${g.provisional ? ', provisional' : ''}`;
  return `<div class="rtdelta ${cls}" id="rtDelta" role="img" aria-label="${esc(say)}"><span aria-hidden="true">Your rating</span> <b aria-hidden="true">${g.after}${g.provisional ? '?' : ''}</b> <em aria-hidden="true">${sign}${Math.abs(g.delta)}</em>`
    + (g.provisional ? `<small aria-hidden="true">Provisional: ${left} more game${left === 1 ? '' : 's'} to settle it</small>` : '') + '</div>';
}
function rematch() { if (cfg.mode === 'bot') { cfg.human = opp(cfg.human); cfg.color = cfg.human; } nextMatch(); newGame(); sfx('start'); }
// "Your match" takes its next strength between two games, never during one (rating.js)
function nextMatch() { if (cfg.mode === 'bot' && cfg.bot && cfg.bot.match && window.Rating) cfg.bot = botOf(Rating.match().id) || cfg.bot; }
function matchLine() { if (!(cfg.bot && cfg.bot.match && window.Rating)) return ''; const m = Rating.match(); return `<div class="sub mtop6" id="matchNext">Next game: ${m.level}. ${esc(m.why)}</div>`; }

// ---------------------------------------------------------------- persistence
var rated = null; // this game's rating change (rating.js), shown on the game-over sheet
var gFlags = {}; // help used in this bot game (tb = takeback, hint, eng = engine analysis): the game is unrated; saved with the game
function noteAssist(k) { // takeback / hint / analysis while a bot game is on: it no longer counts for the rating
  if (!positions || cfg.mode !== 'bot' || cfg.ana || over || lesson() || gFlags[k]) return;
  gFlags[k] = true; saveGame();
}
window.noteAssist = noteAssist;
const ASSIST_WHY = { tb:'takeback used', hint:'hint used', eng:'engine analysis used' };
function rateInfo() { // the current bot game as rating.js sees it (whyUnrated: '' = it counts)
  const fl = ['tb', 'hint', 'eng'].find((k) => gFlags[k]);
  return { gid:gameId, bot:cfg.bot && cfg.bot.id, elo:cfg.bot && cfg.bot.elo, color:cfg.human, unrated:fl ? ASSIST_WHY[fl] : '', fen:startFen, plies:moves.length, first:positions && positions[0] ? positions[0].turn : 'w' };
}
function archiveGame() { // every finished game goes to the history list (Store.history, capped) exactly once per game id
  try {
    if (!result || noSave || exOn() || cfg.ana || lesson() || !window.Store) return;
    const rb = !cfg.variant && cfg.mode === 'bot' && cfg.bot && window.Rating ? rateInfo() : null, why = variantOn() ? GameModes.whyUnrated() : rb ? Rating.core.whyUnrated(rb) : '';
    if (!moves.length) { if (rb) rated = { unrated:why || 'game aborted' }; return; }
    if (!Store.history.get(gameId)) try { window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'game' } })); } catch (e) {} // Contract B (goals.js)
    Store.history.add({ id:gameId, date:Date.now(), pgn:PGN.build(currentGame()), result:resCode(), bot:cfg.bot ? cfg.bot.id : null, color:cfg.human, moves:moves.length, mode:cfg.mode, tc:cfg.tc ? cfg.tc.k : null, reason:result.text, unrated:why || undefined, elo:cfg.bot ? cfg.bot.elo : undefined, variant:cfg.variant || undefined });
    rated = rb ? Rating.record(Object.assign(rb, { t:Date.now(), result:resCode(), unrated:why })) : null; // rating.js
  } catch (e) {}
}
// leaving a rated bot game in progress (new game, another bot, import) counts as a loss, so a lost position can't be escaped
function quitCounts() {
  try {
    if (!window.Rating || !positions || lesson() || retry || exOn() || over || noSave || cfg.ana || cfg.variant || cfg.mode !== 'bot' || !cfg.bot || !moves.length) return false;
    return !Rating.core.whyUnrated(rateInfo());
  } catch (e) { return false; }
}
function forfeit() { // the player left the game: archive it as resigned (history and rating stay in step)
  cancelBot(); thinking = false; premove = null; if (clk) clk.run = null;
  result = { winner:botColor(), kind:'resign', text:'You left the game' }; over = true;
  archiveGame(); saveGame();
  const g = rated; rated = null;
  if (g && !g.unrated && !g.again) toast(`Last game counted as a loss: rating ${g.after}${g.provisional ? '?' : ''} (${g.delta < 0 ? '−' : g.delta > 0 ? '+' : '±'}${Math.abs(g.delta)})`);
}
function guardQuit(go) { // go() replaces the current game; ask first when that costs rating points
  if (!quitCounts()) return go();
  modal({ title:'Start a new game?', html:'<div>The current game will count as a loss for your rating.</div>',
    buttons:[{ text:'Cancel', cls:'primary' }, { text:'Start new game', icon:'flag', cls:'danger', fn:() => { forfeit(); go(); } }] });
}
function saveGame() {
  try {
    if (!positions || lesson() || noSave || retry || (typeof exOn === 'function' && exOn())) return; // a side line is never saved (the game itself is unchanged since its last save)
    Store.setJSON(AnaCore.anaKey(cfg.ana), {
      v:1, ana:!!cfg.ana, id:gameId, mode:cfg.mode, bot:cfg.bot && cfg.bot.id, human:cfg.human, color:cfg.color, tc:cfg.tc && cfg.tc.k, fen:startFen, flipped, variant:cfg.variant || undefined,
      moves:moves.map((m) => (m.illegal ? [m.from, m.to, m.promo || null, m.illegal, m.flag || null] : [m.from, m.to, m.promo || null])), clk:clk && { w:Math.max(0, remain('w')), b:Math.max(0, remain('b')), inc:clk.inc, run:clk.run }, result, rv:reviewPack(), fl:gFlags,
    });
  } catch (e) {}
}
function restoreGame(wantAna) { // the analysis board and the real game use separate storage keys; each only ever resumes its own kind
  try {
    const d = Store.getJSON(AnaCore.anaKey(!!wantAna), null);
    if (!d || d.v !== 1 || !!d.ana !== !!wantAna || (d.result && !d.rv)) return false;
    const bot = d.bot ? botOf(d.bot) : null;
    if (d.mode === 'bot' && !bot || d.variant && !(window.Variants && Variants.has(d.variant))) return false;
    cfg = { mode:d.mode, bot, color:d.color, human:d.human, tc:d.tc ? tcFrom(d.tc) : null, ana:!!wantAna, variant:d.variant || null }; gameId = d.id || newId(); noSave = false; reviewRec = null; rated = null;
    gFlags = d.fl && typeof d.fl === 'object' ? { tb:!!d.fl.tb, hint:!!d.fl.hint, eng:!!d.fl.eng } : {};
    if (bot) $('level').value = String(levelOf(bot.elo));
    const start = cfg.variant ? Variants.start(cfg.variant, d.fen) : Chess.fromFEN(d.fen); startFen = d.fen;
    positions = [start]; moves = []; sans = []; evals = [0];
    for (const [f, t, p, why, flag] of d.moves) {
      const s = positions[positions.length - 1], list = Chess.legal(s), m = why ? PGN.illegalMove(s, { from:f, to:t, promo:p, flag }, why) : list.find((x) => x.from === f && x.to === t && (x.promo || null) === p);
      if (!m) return false;
      const nx = Chess.apply(s, m), stt = Chess.status(nx);
      sans.push(san(m, s, list) + (m.illegal ? '' : stt === 'checkmate' ? '#' : stt === 'check' ? '+' : '')); moves.push(m); positions.push(nx);
      evals.push(stt === 'checkmate' ? (nx.turn === 'w' ? -99000 : 99000) : stt === 'stalemate' || stt === 'insufficient' ? 0 : Chess.score(nx, 2));
    }
    view = positions.length - 1; selected = -1; legalNow = Chess.legal(last()); over = false; thinking = false; result = null; premove = null; review = null;
    flipped = !!d.flipped; initClock();
    if (d.result) { result = d.result; over = true; } restoreReview(d);
    if (clk && d.clk) { clk.w = d.clk.w; clk.b = d.clk.b; clk.run = d.clk.run; clk.t0 = Date.now(); clkSnap = [{ w:clk.w, b:clk.b }]; while (clkSnap.length < positions.length) clkSnap.push({ w:clk.w, b:clk.b }); }
    return true;
  } catch (e) { return false; }
}

// ---------------------------------------------------------------- rendering
function capturedBy(board, color) { // enemy pieces missing from the board = captured by `color`
  const en = color === 'w' ? 'b' : 'w', cnt = { P:0, N:0, B:0, R:0, Q:0 };
  board.forEach((p) => { if (p && p[0] === en && cnt[p[1]] !== undefined) cnt[p[1]]++; });
  const out = [];
  for (const t of 'QRBNP') for (let i = 0; i < START_CNT[t] - cnt[t]; i++) out.push(t);
  return out;
}
const material = (board, c) => board.reduce((a, p) => a + (p && p[0] === c && PVAL[p[1]] ? PVAL[p[1]] : 0), 0);

function nameOf(c) {
  if (document.body.dataset.page === 'analyze' && typeof auMeta === 'function') { const n = auMeta()[c]; if (n) return `<span class="pname">${esc(n)}</span>`; } // names from the analysis title
  if (cfg.mode === 'two') return `<span class="pname">${cfg.names ? esc(cfg.names[c]) : c === 'w' ? 'White' : 'Black'}${cfg.elos && cfg.elos[c] ? ` <span class="plevel">${esc(cfg.elos[c])}</span>` : ''}</span>`;
  if (cfg.mode === 'import') { const n = cfg.names && cfg.names[c], e = (cfg.elos && cfg.elos[c]) || (humanColor() && c !== humanColor() && cfg.opp && cfg.opp.elo) || null;
    return `<span class="pname">${esc(n || (c === humanColor() ? 'You' : c === 'w' ? 'White' : 'Black'))}${e ? ` <span class="plevel">${esc(e)}</span>` : ''}</span>`; }
  return c === humanColor() ? '<span class="pname">You</span>'
    : `<span class="pname">${esc(cfg.bot.name)} <span class="plevel">${cfg.bot.elo}</span></span>`;
}
function avatarOf(c) {
  if (cfg.mode === 'import' && cfg.names && cfg.names[c] && c !== humanColor()) return `<div class="avatar ini">${esc(String(cfg.names[c]).trim().charAt(0).toUpperCase())}</div>`; // imported opponent: initial
  return cfg.mode === 'bot' && c === botColor() ? `<div class="avatar" style="background:${cfg.bot.color}">${AV(cfg.bot)}</div>` : `<div class="avatar">${ic('user') || '🙂'}</div>`; }

function renderBar(el, c, board) {
  const got = fogOn() ? GameModes.caps : (k) => capturedBy(board, k);
  const caps = got(c).map((t) => `<img src="pieces/${COLOR[c === 'w' ? 'b' : 'w']}_${NAME[t]}.png">`).join('');
  const diff = fogOn() ? GameModes.capDiff(c) : material(board, c) - material(board, c === 'w' ? 'b' : 'w');
  if (variantOn()) { const h = GameModes.bar(c, board); if (h != null) { el.innerHTML = `${avatarOf(c)}${nameOf(c)}${h}${clk ? `<div class="clock" data-c="${c}">0:00</div>` : ''}`; return; } }
  el.innerHTML = `${avatarOf(c)}${nameOf(c)}<div class="caps">${caps}${diff > 0 ? `<span class="adv">+${diff}</span>` : ''}</div>${clk ? `<span class="clk-low" data-c="${c}" hidden>Low time</span><div class="clock" data-c="${c}">0:00</div>` : rvPlyClock(c)}`;
}

function renderEval() {
  const rve = rvEvalNow() || (cfg.ana && document.body.dataset.page === 'analyze' ? (anaEval || { cp:0, mate:null }) : null), cp = rve ? rve.cp : evals[view] || 0, big = !rve && Math.abs(cp) > 90000;
  const pct = rve && rve.mate != null ? (cp >= 0 ? 100 : 0) : 50 + 50 * Math.tanh(cp / 600);
  $('evalFill').style.transform = `scaleY(${pct / 100})`; $('evalFill').style.transformOrigin = flipped ? '50% 0' : '50% 100%';
  $('eval').style.background = flipped ? '#fff' : '#403d39';
  $('evalFill').style.background = flipped ? '#403d39' : '#fff';
  const t = $('evalTxt'); t.textContent = rve ? rvEvalText(rve) : big ? '#' : (cp / 100).toFixed(1).replace(/^(\d)/, '+$1').replace('+0.0', '0.0');
  const whiteAhead = cp >= 0, atBottom = !flipped ? whiteAhead : !whiteAhead;
  t.style.bottom = atBottom ? '3px' : 'auto'; t.style.top = atBottom ? 'auto' : '3px';
  t.style.color = whiteAhead ? '#222' : '#eee';
}

const premoveMode = () => !fogOn() && !retry && !exCan() && !!botColor() && !!positions && atLatest() && !over && last().turn === botColor() && !lesson();
function premoveTargets(from) { // pseudo-legal moves for the human as if it were their turn (opponent's reply unknown)
  const s = last(), st = { board:s.board, turn:humanColor(), castle:s.castle, ep:-1, half:s.half };
  const seen = new Set();
  return Chess.pseudo(st).filter((m) => m.from === from && !seen.has(m.to) && seen.add(m.to));
}
const sigOf = () => startFen + '|' + moves.map((m) => m.from + '-' + m.to + (m.promo || '')).join(',');

// review / analysis view: a board move at ANY position explores a side line (review-ui.js explore); legal moves of the viewed position
const legalHere = () => (atLatest() ? legalNow : Chess.legal(cur()));
function syncHint() { const hb = $('hintBtn'); if (!hb || !positions) return; const cbx = $('coachBox'); hb.hidden = !cbx || cbx.style.display === 'none' || cfg.mode === 'two' || cfg.mode === 'import' || !$('cbHint'); hb.disabled = over || thinking || !atLatest();
  const sh = $('gbHint'); if (sh) { sh.hidden = hb.hidden; sh.disabled = hb.disabled; } } // the phone bar mirrors the Hint button
let kbSq = 60, kbFocus = false; // keyboard cursor on the board (roving tabindex)
function render() {
  const s = shown(), board = $('board'); board.innerHTML = '';
  const st = Chess.status(s), inLesson = lesson();
  const lastMv = view > 0 ? (fogOn() ? GameModes.lastMark(view - 1) : moves[view - 1]) : null;
  const kingInCheck = st === 'check' || st === 'checkmate' ? Chess.kingSq(s.board, s.turn) : -1;
  const exIn = exCan(), canIn = atLatest() || exIn;
  const pm = atLatest() && premoveMode();
  const tlist = !canIn ? [] : pm ? (selected !== -1 ? premoveTargets(selected) : []) : legalHere().filter((m) => m.from === selected);
  const targets = SET.hints ? new Map(tlist.map((m) => [m.to, m])) : new Map();
  const checkers = kingInCheck >= 0 ? Chess.attackersOf(s.board, kingInCheck, opp(s.turn)).map((a) => a.sq) : [];
  // while in check on the player's turn, softly mark the pieces that can answer it
  const rvSq = typeof rvSquareBadge === 'function' ? rvSquareBadge() : null; // review: classification badge on the destination square
  const movable = new Set(st === 'check' && canIn && selected === -1 && (!over || exIn) && !thinking && !pm && (exIn || !botColor() || s.turn === humanColor()) ? legalHere().map((m) => m.from) : []);
  for (let v = 0; v < 64; v++) {
    const i = flipped ? 63 - v : v, r = i >> 3, c = i & 7;
    const d = document.createElement('div');
    d.className = 'sq ' + ((r + c) % 2 ? 'd' : 'l'); d.dataset.i = i;
    d.setAttribute('role', 'gridcell'); d.tabIndex = i === kbSq ? 0 : -1;
    if (lastMv && (i === lastMv.from || i === lastMv.to)) d.classList.add('last', ...(i === lastMv.to ? ['lto'] : []));
    if (i === selected && canIn) d.classList.add('sel');
    if (i === kingInCheck) { d.classList.add('chk'); if (st === 'checkmate') d.classList.add('mate'); }
    if (checkers.includes(i)) d.classList.add('chkr');
    if (movable.has(i)) d.classList.add('can');
    if (i === noMoveSq) d.classList.add('nomove');
    if (premove && atLatest() && (i === premove.from || i === premove.to)) d.classList.add('pre');
    if (targets.has(i)) {
      const tm = targets.get(i), fl = tm.flag;
      d.classList.add('hint', ...(s.board[i] || fl === 'ep' ? ['cap'] : []), ...(fl === 'castleK' || fl === 'castleQ' ? ['castle'] : []), ...(tm.promo ? ['promo'] : []));
    }
    const p = s.board[i];
    if (p) {
      const img = document.createElement('img');
      img.src = `pieces/${COLOR[p[0]]}_${NAME[p[1]]}.png`;
      img.style.height = (HEIGHT[p[1]] / 400 * 88) + '%'; img.draggable = false; img.alt = '';
      d.appendChild(img);
    }
    if (i === kingInCheck) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = st === 'checkmate' ? '#' : '+'; d.appendChild(b); }
    if (rvSq && i === rvSq.sq) d.insertAdjacentHTML('beforeend', rvSq.html);
    if (v % 8 === 0) { const e = document.createElement('span'); e.className = 'co r'; e.textContent = 8 - r; d.appendChild(e); }
    if (v >= 56) { const e = document.createElement('span'); e.className = 'co f'; e.textContent = FILES[c]; d.appendChild(e); }
    d.setAttribute('aria-label', sqName(i) + (p ? ', ' + COLOR[p[0]] + ' ' + NAME[p[1]] : ', empty') + (i === selected && canIn ? ', selected' : '') + (targets.has(i) ? ', legal move' : '') + (rvSq && i === rvSq.sq ? ', ' + rvSq.label + ' move' : ''));
    board.appendChild(d);
  }
  if (kbFocus) { const t = board.children[flipped ? 63 - kbSq : kbSq]; if (t) t.focus({ preventScroll:true }); }
  const top = flipped ? 'w' : 'b';
  renderBar($('topBar'), top, s.board); renderBar($('botBar'), top === 'w' ? 'b' : 'w', s.board);
  renderEval(); paintClocks(); drawMarks(); analyze();

  // ---- status line
  const lastState = last(), real = Chess.status(lastState);
  let msg, end = false, short = ''; // short: the same in the narrow app bar of phones
  if (!inLesson && view > 0 && moves[view - 1].illegal) msg = `Illegal move. ${moves[view - 1].illegal}`;
  else if (!inLesson && over && result) { msg = result.text; end = true; }
  else if (real === 'checkmate') { msg = `Checkmate: ${lastState.turn === 'w' ? 'Black' : 'White'} wins!`; end = true; }
  else if (real === 'stalemate') { msg = 'Stalemate: draw'; end = true; }
  else if (real === 'insufficient') { msg = 'Draw: insufficient material'; end = true; }
  else if (!atLatest()) { msg = 'Reviewing moves: jump to the latest move to resume'; short = 'Looking at an earlier move'; }
  else if (thinking) { msg = `${cfg.bot ? cfg.bot.name : 'Bot'} is thinking…` + (premove || fogOn() ? '' : ' (you can premove)'); short = premove ? 'Your next move is set' : 'Bot is thinking…'; }
  else {
    const mine = !botColor() || lastState.turn === humanColor();
    msg = (botColor() ? (mine ? 'Your move' : "Bot's move") : (lastState.turn === 'w' ? 'White to move' : 'Black to move')) + (real === 'check' ? ', in check' : '');
  }
  if (retry) { msg = retry.msg; short = ''; end = false; }
  if (exOn()) { msg = exMsg(); short = ''; end = false; }
  $('status').textContent = msg;
  $('status').className = (end ? 'end' : '') + (real === 'checkmate' || (result && result.kind === 'mate') ? ' mate' : '') + (real === 'check' && atLatest() && !end ? ' chk' : '');
  noMoveSq = -1;
  { const ab = $('abTitle'); if (ab) { ab.textContent = short || msg; ab.className = $('status').className; const bk = $('abBack'), mine = reviewRec && cfg.mode === 'two'; if (bk) { bk.href = cfg.mode === 'import' ? 'import.html' : mine ? 'history.html' : cfg.mode === 'two' ? 'two-player.html' : 'play.html'; bk.setAttribute('aria-label', cfg.mode === 'import' ? 'Back to Import' : mine ? 'Back to My Games' : cfg.mode === 'two' ? 'Back to Two Players' : 'Back to Play'); } } }

  // ---- game info / review line
  $('gameInfo').innerHTML = reviewRec && cfg.mode === 'import' ? importInfo(reviewRec)
    : reviewRec ? `<span>${ic('chart-column')} <b>Review</b>, ${esc(reviewRec.result)}${reviewRec.bot ? ', vs ' + esc((botOf(reviewRec.bot) || { name:'bot' }).name) : ''}</span><span>${new Date(reviewRec.date).toLocaleDateString()}</span>`
    : cfg.mode === 'bot' && cfg.bot
    ? `<span>${AV(cfg.bot, 'in')} <b>${esc(cfg.bot.name)}</b>, ${cfg.bot.elo}</span><span>${cfg.tc ? cfg.tc.label : 'No clock'}</span>`
    : `<span><b>Two players</b></span><span>${cfg.tc ? cfg.tc.label : 'No clock'}</span>`;
  renderReviewPanel();

  if (variantOn()) $('gameInfo').firstElementChild.insertAdjacentHTML('beforeend', `, ${GameModes.title()}`);

  // ---- move list (first row is padded when a FEN start has black to move)
  // while exploring a side line the list keeps showing the game, with the branch point highlighted
  const exl = exMoveList(), mlSans = exl ? exl.sans : fogOn() ? GameModes.sans() : sans, mlView = exl ? exl.cur : view;
  const off = positions[0].turn === 'b' ? 1 : 0, cells = off ? [null, ...mlSans] : mlSans;
  const cell = (j) => {
    if (j >= cells.length) return '<span class="mc blank"></span>';
    if (cells[j] === null) return '<span class="mc blank">…</span>';
    const k = j - off, mk = rvMoveMark(k);
    return `<span class="mc${mlView === k + 1 ? ' cur' : ''}${exl && exl.cur === k + 1 ? ' exbp' : ''}" data-v="${k + 1}" role="button" tabindex="0"${exl && exl.cur === k + 1 ? ' aria-label="' + esc(cells[j]) + ', branch point"' : ''}>${cells[j]}${mk}${illegalMark(k)}</span>`;
  };
  let html = '';
  for (let j = 0; j < cells.length; j += 2) html += `<div class="mrow"><span class="mnum">${j / 2 + 1}.</span>${cell(j)}${cell(j + 1)}</div>${illegalLine(j - off, cells[j])}${illegalLine(j + 1 - off, cells[j + 1])}`;
  $('moves').innerHTML = html;
  const mlGo = (v) => (exOn() ? exEnd(false, v) : goto(v)); // a game move: leave the side line
  $('moves').querySelectorAll('.mc[data-v]').forEach((e) => { e.onclick = () => mlGo(+e.dataset.v); e.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); mlGo(+e.dataset.v); } }; });
  const cc = $('moves').querySelector('.cur'); if (cc) cc.scrollIntoView({ block:'nearest', inline:'nearest' }); else { $('moves').scrollTop = view === 0 ? 0 : 1e9; $('moves').scrollLeft = view === 0 ? 0 : 1e9; }
  $('bFirst').disabled = $('bPrev').disabled = view === 0;
  $('bNext').disabled = $('bLast').disabled = atLatest();
  $('resignBtn').disabled = over || cfg.mode === 'import' || exOn();
  $('drawBtn').disabled = over || cfg.mode === 'import' || exOn(); $('reviewBtn').disabled = !moves.length;
  $('undoBtn').disabled = !moves.length || thinking || exOn() || fogOn();
  syncHint();
  syncNav();
  if (window.GameModes) GameModes.after();
  if (pendingAnim) { const a = pendingAnim; pendingAnim = null; if (SET.anim && !(fogOn() && GameModes.hides(a.m))) animate(a.m, a.rev); }
  if (window.CoachUI) CoachUI.afterRender();
  syncHint();
  if (typeof gbPaint === 'function') gbPaint(); // phones: the one bottom bar (review-ui.js)
}

// info line for an imported game: "[chart icon] Analysis, chess.com, You (W) vs Opp (1500), 1-0" + a link back to the game on chess.com
function importInfo(r) {
  const src = r.src === 'lichess' ? 'Lichess' : r.src === 'pgn' ? 'PGN' : r.src === 'camera' ? 'Camera' : 'chess.com', h = humanColor();
  const who = h ? `${esc((cfg.names && cfg.names[h]) || 'You')} (${h === 'w' ? 'W' : 'B'}) vs ${esc(cfg.opp && cfg.opp.name || 'Opponent')}${cfg.opp && cfg.opp.elo ? ` (${esc(cfg.opp.elo)})` : ''}` : `${esc(importName('w'))} vs ${esc(importName('b'))}`;
  const link = typeof r.url === 'string' && r.url.startsWith('https://www.chess.com/') ? ` <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" class="c-green">chess.com ${ic('external-link') || '↗'}</a>` : '';
  return `<span>${ic('chart-column')} <b>Analysis</b>, ${esc(src)}, ${who}, ${esc(r.result)}</span><span>${esc(r.date ? new Date(r.date).toLocaleDateString() : '')}${link}</span>`;
}

function syncNav() {
  if (MULTI) return; // real pages: shell.js marks the current page (aria-current)
  $('navHome').classList.toggle('on', page === 'home');
  $('navBot').classList.toggle('on', page === 'bots'); $('navTwo').classList.toggle('on', page === 'game' && cfg.mode === 'two');
  $('navBoard').classList.toggle('on', page === 'game' && cfg.mode === 'bot');
}

// ---------------------------------------------------------------- animation
const vpos = (i) => ({ r: flipped ? 7 - (i >> 3) : i >> 3, c: flipped ? 7 - (i & 7) : i & 7 });
function slideImg(toSq, fromSq) {
  const el = $('board').children[flipped ? 63 - toSq : toSq], img = el && el.querySelector('img'); if (!img || !img.animate) return;
  const a = vpos(fromSq), b = vpos(toSq), sz = $('board').clientWidth / 8, dx = (a.c - b.c) * sz, dy = (a.r - b.r) * sz;
  if (!(sz > 0)) return; // board hidden (another page/section is showing): nothing to animate, and a NaN duration throws
  img.style.zIndex = 20;
  const an = img.animate([{ transform:`translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }, { transform:'translate(-50%,-50%)' }], { duration:Math.min(260, 120 + Math.hypot(dx, dy) / sz * 28), easing:'cubic-bezier(.25,.8,.3,1)' });
  an.onfinish = () => { img.style.zIndex = ''; };
}
function animate(m, rev) {
  if (!m || m.drop || window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!rev) { slideImg(m.to, m.from); if (m.flag === 'castleK') slideImg(m.to - 1, m.to + 1); else if (m.flag === 'castleQ') slideImg(m.to + 1, m.to - 2); }
  else { slideImg(m.from, m.to); if (m.flag === 'castleK') slideImg(m.to + 1, m.to - 1); else if (m.flag === 'castleQ') slideImg(m.to - 2, m.to + 1); }
}

// ---------------------------------------------------------------- user arrows / square marks (right-click)
const MARK_COL = { plain:'#7fc24b', shift:'#e0443e', ctrl:'#4aa3df', alt:'#eda22b' };
function drawMarks() {
  const svg = $('marks'); if (!svg) return;
  const ctr = (i) => { const p = vpos(i); return [p.c * 100 + 50, p.r * 100 + 50]; };
  let h = '';
  marks.squares.forEach((q) => { const [x, y] = ctr(q.sq); h += `<circle cx="${x}" cy="${y}" r="44" fill="none" stroke="${q.col}" stroke-width="7" opacity=".85"/>`; });
  const arrows = rvBoardArrows().concat(anaArrows, marks.arrows, marks.draft ? [marks.draft] : []);
  arrows.forEach((a) => {
    if (a.from === a.to) return;
    const [x1, y1] = ctr(a.from), [x2, y2] = ctr(a.to), kn = Math.abs(Math.round((x2 - x1) * (y2 - y1) / 10000)) === 2;
    // a knight move is drawn as an L (two squares along the long side, then one across) so the shape of the jump is obvious
    const cx = kn ? (Math.abs(x2 - x1) > Math.abs(y2 - y1) ? x2 : x1) : x1, cy = kn ? (Math.abs(x2 - x1) > Math.abs(y2 - y1) ? y1 : y2) : y1;
    const sx = kn ? cx : x1, sy = kn ? cy : y1, dx = x2 - sx, dy = y2 - sy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const f0x = kn ? Math.sign(cx - x1) : ux, f0y = kn ? Math.sign(cy - y1) : uy; // direction of the first leg
    const sw = a.w || 16, hl = 36 * sw / 16, hw = 27 * sw / 16, bx = x2 - ux * hl, by = y2 - uy * hl;
    const path = kn ? `M${x1 + f0x * 10} ${y1 + f0y * 10} L${cx} ${cy} L${bx} ${by}` : `M${x1 + ux * 10} ${y1 + uy * 10} L${bx} ${by}`;
    h += `<g opacity="${a.op || 0.82}"><path d="${path}" fill="none" stroke="${a.col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<polygon points="${x2 - ux * 4},${y2 - uy * 4} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}" fill="${a.col}"/></g>`;
  });
  svg.innerHTML = h;
}
const markCol = (e) => (e.shiftKey ? MARK_COL.shift : e.ctrlKey || e.metaKey ? MARK_COL.ctrl : e.altKey ? MARK_COL.alt : MARK_COL.plain);
function clearMarks() { if (marks.arrows.length || marks.squares.length) { marks.arrows = []; marks.squares = []; drawMarks(); } }
function toggleIn(list, item, same) { const k = list.findIndex((x) => same(x, item)); if (k >= 0) { const was = list[k]; list.splice(k, 1); if (was.col !== item.col) list.push(item); } else list.push(item); }

// ---------------------------------------------------------------- input: click, drag and drop, premove, right-click
try { if (window.MutationObserver) new MutationObserver(() => syncHint()).observe($('coachBox'), { childList:true, attributes:true, attributeFilter:['style'] }); } catch (e) {}
window.openMoveList = () => {
  const exl = exMoveList(), list = fogOn() ? GameModes.sans() : sans, mv0 = exl ? exl.cur : view, off = positions[0].turn === 'b' ? 1 : 0, cells = off ? [null, ...(exl ? exl.sans : list)] : (exl ? exl.sans : list); let h = '';
  for (let j = 0; j < cells.length; j += 2) { h += `<div class="mrow"><span class="mnum">${j / 2 + 1}.</span>` + [j, j + 1].map((q) => (q >= cells.length ? '<span class="mc blank"></span>' : cells[q] === null ? '<span class="mc blank">…</span>' : `<button type="button" class="mc${mv0 === q - off + 1 ? ' cur' : ''}${exl && exl.cur === q - off + 1 ? ' exbp' : ''}" data-v="${q - off + 1}">${esc(cells[q])}${illegalMark(q - off)}</button>`)).join('') + '</div>' + illegalLine(j - off, cells[j]) + illegalLine(j + 1 - off, cells[j + 1]); }
  modal({ title:'Moves', html:`<div id="mlAll">${h || '<span class="sub">No moves yet.</span>'}</div><div id="mlInfo" class="sub">${$('gameInfo').innerHTML}</div>`, buttons:[{ text:'Close', cls:'primary' }],
    init(b) { b.querySelectorAll('.mc[data-v]').forEach((e) => (e.onclick = () => { closeModal(); if (exOn()) exEnd(false, +e.dataset.v); else goto(+e.dataset.v); })); const c = b.querySelector('.mc.cur'); if (c) c.scrollIntoView({ block:'center' }); } });
};
function sqAt(x, y) {
  const r = $('board').getBoundingClientRect(), c = Math.floor((x - r.left) / r.width * 8), rr = Math.floor((y - r.top) / r.height * 8);
  if (c < 0 || c > 7 || rr < 0 || rr > 7) return -1;
  return flipped ? 63 - (rr * 8 + c) : rr * 8 + c;
}
let drag = null, rc = null; const TOUCH_LIFT = 48;
function canDragFrom(i) {
  if (!lesson() && exCan()) { if (exBusy()) return false; const p = cur().board[i]; return !!p && p[0] === cur().turn; } // side line: either colour, any position
  if (lesson() || !atLatest() || over || (retry && retry.done) || thinking && !premoveMode()) return false;
  const p = cur().board[i]; if (!p) return false;
  if (premoveMode()) return p[0] === humanColor();
  return p[0] === cur().turn && (!botColor() || p[0] === humanColor());
}
function setupInput() {
  const board = $('board');
  board.addEventListener('contextmenu', (e) => e.preventDefault());
  board.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      if (premove) { premove = null; render(); return; }
      const i = sqAt(e.clientX, e.clientY); if (i < 0) return;
      rc = { from:i, col:markCol(e) }; board.setPointerCapture(e.pointerId); return;
    }
    if (e.button !== 0) return;
    clearMarks();
    const i = sqAt(e.clientX, e.clientY); if (i < 0) return;
    if (canDragFrom(i)) {
      const was = selected === i;
      if (!was) click(i);
      drag = { from:i, x:e.clientX, y:e.clientY, started:false, was, id:e.pointerId, touch:e.pointerType === 'touch' };
      board.setPointerCapture(e.pointerId);
    } else click(i);
  });
  board.addEventListener('pointermove', (e) => {
    if (rc) { const i = sqAt(e.clientX, e.clientY); marks.draft = i >= 0 && i !== rc.from ? { from:rc.from, to:i, col:rc.col } : null; drawMarks(); return; }
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.started = true;
      const el = board.children[flipped ? 63 - drag.from : drag.from], img = el && el.querySelector('img');
      if (!img) { drag = null; return; }
      const g = img.cloneNode(); g.id = 'ghost'; g.style.height = img.getBoundingClientRect().height * (drag.touch ? 1.5 : 1.12) + 'px'; g.style.width = 'auto'; g.style.maxWidth = 'none';
      document.body.appendChild(g); img.classList.add('lifted'); drag.ghost = g;
    }
    const dy = drag.touch ? TOUCH_LIFT : 0; // touch: the piece floats above the finger so it stays visible
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = (e.clientY - dy) + 'px';
    const i = sqAt(e.clientX, e.clientY - dy);
    if (drag.over !== i) { if (drag.overEl) drag.overEl.classList.remove('dragover'); drag.overEl = i >= 0 ? board.children[flipped ? 63 - i : i] : null; if (drag.overEl && drag.overEl.classList.contains('hint')) drag.overEl.classList.add('dragover'); drag.over = i; }
  });
  const end = (e) => {
    if (rc) {
      const i = sqAt(e.clientX, e.clientY), r = rc; rc = null; marks.draft = null;
      if (i >= 0) { if (i === r.from) toggleIn(marks.squares, { sq:i, col:r.col }, (a, b) => a.sq === b.sq); else toggleIn(marks.arrows, { from:r.from, to:i, col:r.col }, (a, b) => a.from === b.from && a.to === b.to); }
      drawMarks(); return;
    }
    if (!drag) return;
    const d = drag; drag = null;
    if (d.ghost) d.ghost.remove();
    if (!d.started) { if (d.was && e.type === 'pointerup') { selected = -1; render(); } return; }
    const to = e.type === 'pointerup' ? sqAt(e.clientX, e.clientY - (d.touch ? TOUCH_LIFT : 0)) : -1;
    if (to < 0 || to === d.from) { render(); return; }
    const c0 = cur(); noAnimNext = true; selected = d.from; click(to); noAnimNext = false;
    if (cur() === c0 && selected === -1 && (exCan() || (!over && atLatest())) && !premove && !$('promo').style.display.includes('flex')) { selected = d.from; render(); }
  };
  if (window.GameModes) GameModes.setup();
  board.addEventListener('pointerup', end); board.addEventListener('pointercancel', end);
  board.addEventListener('lostpointercapture', (e) => { if (drag && drag.id === e.pointerId && !drag.started) drag = null; });
  // keyboard: arrows move the cursor, Enter/Space selects / moves (same path as a click)
  board.addEventListener('pointerdown', () => { kbFocus = false; }, true);
  document.addEventListener('focusin', (e) => { if (!board.contains(e.target)) kbFocus = false; });
  board.addEventListener('keydown', (e) => {
    const k = e.key, d = { ArrowLeft:[0, -1], ArrowRight:[0, 1], ArrowUp:[-1, 0], ArrowDown:[1, 0] }[k];
    if (!d && k !== 'Enter' && k !== ' ') return;
    e.stopPropagation(); e.preventDefault(); kbFocus = true;
    if (d) { // arrows follow the screen (flipped board: up is still up)
      const v = flipped ? 63 - kbSq : kbSq, r = Math.max(0, Math.min(7, (v >> 3) + d[0])), c = Math.max(0, Math.min(7, (v & 7) + d[1])), nv = r * 8 + c;
      kbSq = flipped ? 63 - nv : nv; const t = board.children[nv]; board.querySelectorAll('.sq[tabindex="0"]').forEach((x) => (x.tabIndex = -1)); if (t) { t.tabIndex = 0; t.focus(); }
    } else click(kbSq);
  });
}

function attempt(m) { if (retry) return retryMove(m); if (exCan()) return exMove(m); if (window.CoachUI) CoachUI.attempt(m); else play(m); }

function click(i) {
  if (window.CoachUI) { if (CoachUI.lessonActive()) return CoachUI.lessonClick(i); }
  const ex = exCan(); // review / analysis view: explore a side line (no coach, no game change)
  if (ex) { if (exBusy()) return; }
  else {
    if (!atLatest() || (retry && retry.done)) return;
    if (over) { if (window.CoachUI) CoachUI.onBlocked('game_over'); return; }
    if (fogOn() && GameModes.blocked()) return; // not this player's turn
    if (premoveMode()) return premoveClick(i);
  }
  const s = shown(), L = ex ? legalHere() : legalNow;
  const mv = L.filter((m) => m.from === selected && m.to === i);
  if (mv.length) return mv[0].promo ? askPromo(mv) : attempt(mv[0]);
  const p = s.board[i], was = selected;
  if (ex) { selected = p && p[0] === s.turn && selected !== i ? i : -1; if (selected !== -1) { sfx('pick'); if (!L.some((m) => m.from === selected)) noMoveSq = selected; } render(); return; }
  // a selected piece + illegal target: let the coach explain why, keep the piece selected
  if (window.CoachUI && was !== -1 && i !== was && !(p && p[0] === s.turn) && CoachUI.onIllegal(s, was, i)) return;
  if (window.CoachUI && was === -1 && p && p[0] !== s.turn && CoachUI.onIllegal(s, i, i)) return;
  if (was !== -1 && p && p[0] !== s.turn) sfx('illegal'); // tapped an enemy piece the selected piece can't take
  selected = p && p[0] === s.turn ? i : -1;
  if (selected !== -1 && selected !== was) sfx('pick');
  if (selected !== -1 && !legalNow.some((m) => m.from === selected)) noMoveSq = selected; // stuck (pinned / doesn't resolve check)
  render();
}

function premoveClick(i) {
  const s = last(), me = humanColor(), p = s.board[i];
  if (selected !== -1) {
    const t = premoveTargets(selected).find((m) => m.to === i);
    if (t) { premove = { from:selected, to:i, promo:t.promo ? 'Q' : undefined }; selected = -1; sfx('pick'); return render(); }
  }
  if (p && p[0] === me) { if (selected !== i) sfx('pick'); selected = i; premove = null; }
  else { selected = -1; premove = null; }
  render();
}
function runPremove() {
  const pm = premove; premove = null;
  if (!pm || over || lesson() || !positions || last().turn !== humanColor()) return render();
  const m = legalNow.find((x) => x.from === pm.from && x.to === pm.to && (!pm.promo || x.promo === pm.promo));
  if (m) play(m); else { toast('Premove no longer legal'); render(); }
}

let promoReturn = null;
const PROMO_NAME = { Q:'Queen', R:'Rook', B:'Bishop', N:'Knight' };
function askPromo(mv) {
  if (SET.autoq) { const q = mv.find((m) => m.promo === 'Q') || mv[0]; return attempt(q); }
  const box = $('promoChoices'); box.innerHTML = '';
  // a tap opens this on pointerdown; the click of that same tap then lands on this layer: only a click that began here counts
  let armed = false; const own = (e) => armed || !e || e.detail === 0; $('promo').onpointerdown = () => { armed = true; };
  for (const m of mv) {
    const img = document.createElement('img');
    img.src = `pieces/${COLOR[cur().turn]}_${NAME[m.promo]}.png`;
    img.alt = 'Promote to ' + (PROMO_NAME[m.promo] || m.promo); img.tabIndex = 0; img.setAttribute('role', 'button');
    img.onclick = (e) => { if (!own(e)) return; $('promo').style.display = 'none'; attempt(m); };
    img.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); img.onclick(); } };
    box.appendChild(img);
  }
  $('promo').style.display = 'flex';
  promoReturn = document.activeElement; const pf = box.querySelector('img'); if (pf) pf.focus();
  $('promo').onkeydown = (e) => { if (e.key === 'Escape') { $('promo').style.display = 'none'; render(); } else trapTab($('promo'), e); };
  $('promo').onclick = (e) => { if (e.target === $('promo') && own(e)) { $('promo').style.display = 'none'; render(); } };
}

// ---------------------------------------------------------------- moves
function goto(v) {
  if (thinking || lesson()) return;
  if (exOn() && v < explore.base) return exEnd(false, Math.max(0, v)); // stepping back past the branch start returns to the game
  const old = view;
  view = Math.max(0, Math.min(positions.length - 1, v)); selected = -1;
  if (view !== old) {
    if (view > 0) sfx(moves[view - 1] && positions[view - 1].board[moves[view - 1].to] ? 'capture' : 'move');
    if (Math.abs(view - old) === 1) pendingAnim = view > old ? { m:moves[view - 1], rev:false } : { m:moves[old - 1], rev:true };
  }
  render();
}

function play(m) {
  const before = cur(), cap = before.board[m.to] || m.flag === 'ep';
  let txt = san(m, before, legalNow);
  const mover = before.turn, next = Chess.apply(before, m), st = Chess.status(next);
  txt += st === 'checkmate' ? '#' : st === 'check' ? '+' : '';
  if (review) invalidateReview();
  positions.push(next); moves.push(m); sans.push(txt); clockAfterMove(mover);
  const end = detectEnd(before, next, st);
  evals.push(st === 'checkmate' ? (next.turn === 'w' ? -99000 : 99000) : st === 'stalemate' || st === 'insufficient' || (end && end.winner == null) ? 0 : Chess.score(next, 2));
  view = positions.length - 1; selected = -1; legalNow = Chess.legal(next); premove = mover === botColor() ? premove : null;
  if (!noAnimNext) pendingAnim = { m, rev:false };
  noAnimNext = false; clearMarks();
  if (end) { result = end; over = true; premove = null; if (clk) { clk.run = null; clkSnap[positions.length - 1] = { w:clk.w, b:clk.b }; } }
  if (st === 'checkmate' || (end && end.winner)) sfx(botColor() && next.turn === humanColor() ? 'lose' : 'win');
  else if (over) sfx('draw');
  else if (st === 'check') { sfx(cap ? 'capture' : 'move'); setTimeout(() => sfx('check'), 220); }
  else if (fogOn()) sfx(cap ? 'capture' : 'move'); // the sound must not tell a hidden castling or promotion
  else sfx(m.promo ? 'promote' : m.flag === 'castleK' || m.flag === 'castleQ' ? 'castle' : cap ? 'capture' : 'move');
  render(); saveGame(); if (over) archiveGame();
  if (window.CoachUI) CoachUI.onMove(before, m, next);
  if (over) { setTimeout(showGameOver, 700); return; }
  maybeBot();
  if (premove && mover === botColor()) setTimeout(runPremove, 90);
}

function botThinkTime() {
  const p = cfg.bot.profile; let t = p.time || 0;
  if (clk) { const left = remain(botColor()); t = Math.min(t || 1500, Math.max(80, left / 30 + clk.inc * 0.5)); }
  return t || undefined;
}
function maybeBot() {
  if (lesson()) return;
  const s = last();
  if (over || !botColor() || s.turn !== botColor() || !cfg.bot) return;
  thinking = true; render();
  const gen = ++botGen, t0 = Date.now(), pos = positions.slice();
  ask({ type:'move', state:variantOn() ? GameModes.botState(s) : s, profile:cfg.bot.profile, history:fogOn() ? [] : pos.slice(0, -1).map((p) => Bot.hash(p)[0]), ply:moves.length, time:botThinkTime() }).then((d) => {
    if (gen !== botGen) return;
    // the search was dropped by killWorker() without a new game (e.g. a review was cancelled): ask again, otherwise the game deadlocks on the bot's turn
    if (d.cancelled) { thinking = false; setTimeout(() => { if (gen === botGen) maybeBot(); }, 60); return; }
    const finish = () => {
      if (gen !== botGen) return;
      thinking = false;
      let m = d.move && legalNow.find((x) => x.from === d.move.from && x.to === d.move.to && (x.promo || null) === (d.move.promo || null));
      if (!m) m = legalNow.length ? Chess.bestMove(s, 2) : null;
      if (m) play(m); else render();
    };
    const wait = Math.max(0, 350 - (Date.now() - t0)); // never reply instantly
    wait ? setTimeout(finish, wait) : finish();
  });
}

// ---------------------------------------------------------------- analysis board (analyze.html)
// You move the pieces for BOTH colours; after every move the engine works out the best move for the side to move (green arrow)
// and for the other side as if it were their turn (blue arrow), both with an evaluation from White's point of view.
const ANA_COL = { mover:'#7fc24b', other:'#e65f47' }; // other = threat: what the side NOT to move would play (red-ish)
let anaGen = 0, anaKey = '', anaArrows = [], anaEval = null, anaSt = null;
const anaScore = AnaCore.anaScore;
const anaLinesN = () => Math.max(1, Math.min(3, +SET.anaN || 3)); // number of engine lines (Settings: 1-3)
// anaSt = { s (position), rows (top lines for the side to move), sel (previewed row), other: html | null, note: html | null }
function anaRow(st, row, i, sel) {
  const nm = st.turn === 'w' ? 'White' : 'Black', bar = `<i style="background:${ANA_COL.mover}"></i>`;
  return `<div class="arow aline${sel === i ? ' sel' : ''}" data-i="${i}" role="button" tabindex="0" title="Play ${esc(row.san)}" aria-label="Play ${esc(row.san)}, ${esc(row.score)}: ${esc(row.line.join(' '))}">${bar}<span>${i === 0 ? `<b>Best now, ${nm}</b>: ` : `<b>#${i + 1}</b>: `}<b class="abest">${esc(row.san)}</b> <em>${esc(row.score)}</em><small>${esc(row.line.join(' '))}</small></span></div>`;
}
function anaOneLine(st, r, label, col, status) { // single-line row (the other side, or a mate/stalemate note)
  const nm = st.turn === 'w' ? 'White' : 'Black', bar = `<i style="background:${esc(col)}"></i>`;
  if (status === 'checkmate' || status === 'stalemate') return `<div class="arow">${bar}<span>${esc(label)}, ${nm}: ${status === 'checkmate' ? 'checkmated' : 'stalemated, no legal move'}</span></div>`;
  const rows = AnaCore.fmtLines(st, r ? [r] : [], 1);
  if (!rows.length) return `<div class="arow">${bar}<span>${esc(label)}: no legal move</span></div>`;
  return `<div class="arow">${bar}<span><b>${esc(label)}, ${nm}</b>: <b class="abest">${esc(rows[0].san)}</b> <em>${esc(rows[0].score)}</em><small>${esc(rows[0].line.join(' '))}</small></span></div>`;
}
function anaPaint() {
  const box = $('anaBox'), a = anaSt; if (!box || !a) return;
  const head = a.depth ? `<div class="arow adepth"><span><small>Depth ${a.depth}${a.eng ? ', ' + esc(a.eng) : ''}, tap a line to play it</small></span></div>` : '';
  box.innerHTML = head + a.rows.map((r, i) => anaRow(a.s, r, i, a.sel)).join('') + (a.note || '') + (a.other || '');
  anaArrowsPaint();
  if (typeof gbPaint === 'function') gbPaint(); // phones: the slim line shows the top line
}
// suggestion arrow (SET.anaArrows, the best move or the previewed line) + threat arrow (SET.anaThreat: the other side's best move)
function anaArrowsPaint() {
  const a = anaSt; anaArrows = []; if (!a) { drawMarks(); return; }
  const pick = a.rows[a.sel != null ? a.sel : 0]; if (pick && SET.anaArrows !== false) anaArrows.push({ from:pick.move.from, to:pick.move.to, col:ANA_COL.mover });
  if (a.otherMove && SET.anaThreat !== false) anaArrows.push({ from:a.otherMove.from, to:a.otherMove.to, col:ANA_COL.other, w:12, op:0.75 });
  drawMarks();
}
function anaPreview(i) { // hover / keyboard focus on a line: its arrow, without rebuilding the list (keeps focus)
  if (!anaSt || anaSt.sel === i) return; anaSt.sel = i;
  const box = $('anaBox'); if (box) box.querySelectorAll('.aline').forEach((e) => e.classList.toggle('sel', +e.dataset.i === i));
  anaArrowsPaint();
}
function anaArrowsSet(on) { // engine arrows on the analysis board (desktop checkbox #anaArr, phone Options switch)
  SET.anaArrows = !!on; saveSettings(); const c = $('anaArr'); if (c) c.checked = !!on;
  if (anaSt) anaPaint(); else { anaArrows = []; drawMarks(); }
}
function anaClick(e) { // one tap plays the line's first move, exactly like that move on the board (main line at the end, else a side line)
  const el = e.target.closest && e.target.closest('.aline'); if (!el || !anaSt) return;
  const row = anaSt.rows[+el.dataset.i]; if (!row || anaSt.s !== cur()) return;
  anaPlayMove(row.move);
}
function anaPlayMove(mv) { // analysis board: play a move given as {from,to,promo} on the viewed position (engine line, explorer row)
  if (lesson() || thinking || !mv) return false;
  const m = legalHere().find((x) => x.from === mv.from && x.to === mv.to && (x.promo || null) === (mv.promo || null)); if (!m) return false;
  if (exCan()) { if (exBusy()) return false; selected = -1; attempt(m); return true; }
  if (!atLatest() || over) { toast('Go to the latest position to play a move'); return false; }
  selected = -1; attempt(m); return true;
}
// Searches cannot be interrupted inside the worker, and killing it on every move would respawn it each time. Instead stale results are
// dropped by a generation counter, and at most ONE newer request waits behind the one in flight (intermediate positions are skipped).
let anaBusy = false, anaPending = null;
function anaKick() {
  if (anaBusy || !anaPending) return;
  const job = anaPending; anaPending = null; anaBusy = true;
  Promise.resolve().then(job).catch(() => {}).then(() => { anaBusy = false; anaKick(); });
}
function anaRun(s, gen) {
  const mine = () => gen === anaGen, lv = AnaCore.levelParams(SET.anaLevel);
  if (!mine()) return Promise.resolve();
  const run = (st, n) => ask({ type:'deep', state:st, depth:lv.depth, time:lv.time, multipv:n });
  const oth = AnaCore.anaOther(s), other = oth.ok ? oth.state : null;
  return run(s, anaLinesN()).then((d1) => {
    if (!mine() || !d1 || d1.cancelled || !d1.deep) return;
    const r1 = d1.deep;
    anaEval = AnaCore.whiteEval(r1, s.turn); renderEval();
    const rows = AnaCore.fmtLines(s, r1.alts && r1.alts.length ? r1.alts : [r1], anaLinesN()), who = s.turn === 'w' ? 'Black' : 'White';
    anaSt = { s, rows, sel:null, other:null, otherMove:null, note:null, depth:r1.depth || 0, eng:r1.engine === 'stockfish' ? 'Stockfish' : 'Built-in engine' };
    if (!other) { anaSt.note = `<div class="arow"><span><small>${who} cannot be analysed ${oth.reason === 'check' ? 'while the king is in check' : 'in this position'}.</small></span></div>`; anaPaint(); return; }
    if (oth.status === 'checkmate' || oth.status === 'stalemate') { anaSt.other = anaOneLine(other, null, 'Threat if it were their move', ANA_COL.other, oth.status); anaPaint(); return; }
    anaSt.note = '<div class="arow"><span>…and for the other side…</span></div>'; anaPaint();
    return run(other, 1).then((d2) => {
      if (!mine() || !d2 || d2.cancelled || !d2.deep) return;
      anaSt.note = null; anaSt.otherMove = d2.deep.move || null; anaSt.other = anaOneLine(other, d2.deep, 'Threat if it were their move', ANA_COL.other); anaPaint();
    });
  });
}
function analyze() {
  const box = $('anaBox');
  if (!box || !cfg.ana || document.body.dataset.page !== 'analyze') { if (anaKey) { anaKey = ''; anaGen++; anaPending = null; anaArrows = []; anaEval = null; anaSt = null; } return; }
  anaUI();
  const s = cur(), key = JSON.stringify([s.board, s.turn, s.castle, s.ep, SET.anaLevel, anaLinesN()]);
  if (key === anaKey) return; anaKey = key; anaArrows = []; anaEval = null; anaSt = null; const gen = ++anaGen; renderEval();
  if (over || reviewRec) { box.classList.add('hide'); drawMarks(); return; }
  if (!Chess.sound(s)) { box.classList.remove('hide'); box.innerHTML = '<div class="arow"><span>The king can be taken here, so the engine cannot judge this position.</span></div>'; drawMarks(); return; }
  const st = Chess.status(s);
  if (st === 'checkmate' || st === 'stalemate') { box.classList.remove('hide'); box.innerHTML = `<div class="arow"><span>${st === 'checkmate' ? 'Checkmate' : 'Stalemate'}: ${s.turn === 'w' ? 'White' : 'Black'} has no legal move.</span></div>`; anaEval = { cp:st === 'checkmate' ? (s.turn === 'w' ? -99999 : 99999) : 0, mate:st === 'checkmate' ? 0 : null }; renderEval(); drawMarks(); return; }
  box.classList.remove('hide'); box.innerHTML = `<div class="arow"><span>${ic('cpu')} Calculating the best moves for both sides…</span></div>`;
  anaPending = () => anaRun(s, gen); anaKick();
}

// controls above the engine lines: strength select + "Load FEN / PGN" (built once, in JS)
function anaUI() {
  if ($('anaCtl')) return;
  const box = $('anaBox'), ctl = document.createElement('div'); ctl.id = 'anaCtl';
  ctl.innerHTML = `<div class="actl"><label for="anaLv">Strength</label><select id="anaLv">${Object.entries(AnaCore.LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select><button type="button" class="btn sm" id="anaLoadT" aria-expanded="false">Load FEN / PGN</button><label class="rvarr" for="anaArr"><input type="checkbox" id="anaArr"${SET.anaArrows !== false ? ' checked' : ''}> Arrows</label></div>` +
    `<div class="aload hide" id="anaLoad"><textarea id="anaTxt" rows="4" spellcheck="false" placeholder="Paste a FEN or a PGN here" aria-label="FEN or PGN"></textarea><div class="actl"><button type="button" class="btn sm primary" id="anaGo">Analyze this</button><button type="button" class="btn sm" id="anaClr">Clear</button></div><div class="aerr" id="anaErr" role="alert"></div></div>`;
  box.parentNode.insertBefore(ctl, box);
  const lv = $('anaLv'); lv.value = AnaCore.LEVELS[SET.anaLevel] ? SET.anaLevel : 'normal';
  lv.onchange = () => { SET.anaLevel = lv.value; saveSettings(); anaKey = ''; analyze(); };
  $('anaLoadT').onclick = () => { const p = $('anaLoad'), open = p.classList.toggle('hide') === false; $('anaLoadT').setAttribute('aria-expanded', String(open)); if (open) $('anaTxt').focus(); };
  $('anaArr').onchange = () => anaArrowsSet($('anaArr').checked);
  $('anaClr').onclick = () => { $('anaTxt').value = ''; $('anaErr').textContent = ''; };
  $('anaGo').onclick = () => { const r = anaLoadText($('anaTxt').value); $('anaErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('anaLoad').classList.add('hide'); $('anaLoadT').setAttribute('aria-expanded', 'false'); } };
  box.addEventListener('click', anaClick);
  box.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('.aline'); if (el) anaPreview(+el.dataset.i); });
  box.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('.aline'); if (el) anaPreview(+el.dataset.i); });
  box.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('aline')) { e.preventDefault(); anaClick(e); } });
}
// start a fresh analysis game from validated FEN / PGN text; returns AnaCore.parseInput's result
function anaLoadText(text) {
  const r = AnaCore.parseInput(text); if (!r.ok) return r;
  const g = r.game;
  startGame({ mode:'two', color:'w', tc:null, ana:true });
  newGame(Chess.toFEN(g.start, 1)); // resets the board, saves, renders
  for (const m of g.moves) {
    const s = last(), list = Chess.legal(s), mm = m.illegal ? m : list.find((x) => x.from === m.from && x.to === m.to && (x.promo || null) === (m.promo || null));
    if (!mm) break;
    const nx = Chess.apply(s, mm), stt = Chess.status(nx);
    sans.push(san(mm, s, list) + (mm.illegal ? '' : stt === 'checkmate' ? '#' : stt === 'check' ? '+' : '')); moves.push(mm); positions.push(nx);
    evals.push(stt === 'checkmate' ? (nx.turn === 'w' ? -99000 : 99000) : stt === 'stalemate' || stt === 'insufficient' ? 0 : Chess.score(nx, 2));
  }
  view = positions.length - 1; selected = -1; legalNow = Chess.legal(last()); over = false; result = null; anaKey = '';
  if (typeof anaMetaFromGame === 'function') anaMetaFromGame(g); else window.anaPendingGame = g; // title "White – Black" from the PGN tags (ana-ui.js; at boot it loads after this)
  render(); saveGame();
  toast(r.warn ? r.warn + ', loaded up to there' : r.kind === 'fen' ? 'Position loaded' : `Loaded ${moves.length} move${moves.length === 1 ? '' : 's'}`);
  return r;
}

function takeback() {
  if (thinking || lesson() || retry || exOn() || fogOn() || !moves.length) return;
  let n = botColor() && moves.length >= 2 && last().turn === humanColor() ? 2 : 1;
  if (botColor() && last().turn === botColor()) n = 1;
  const n0 = moves.length, wasOver = over;
  while (n-- && moves.length) { positions.pop(); moves.pop(); sans.pop(); evals.pop(); clkSnap.pop(); }
  if (moves.length < n0 && cfg.mode === 'bot' && !cfg.ana) { // rating.js: the game is unrated from now on
    if (wasOver && window.Store && Store.history.get(gameId)) { gameId = newId(); rated = null; } // the finished game stays as it was counted; play on as a new one
    gFlags.tb = true;
  }
  view = positions.length - 1; selected = -1; legalNow = Chess.legal(positions[view]); over = false; result = null; premove = null; invalidateReview();
  if (clk) { const sn = clkSnap[view] || { w:clk.w, b:clk.b }; clk.w = sn.w; clk.b = sn.b; clk.run = moves.length >= 2 ? last().turn : null; clk.t0 = Date.now(); }
  render(); saveGame();
  if (window.CoachUI && moves.length < n0) CoachUI.onTakeback();
  maybeBot(); // playing Black and taking back the bot's first move: the bot must move again, else the game deadlocks
}

// ---------------------------------------------------------------- resign / draw
function resign() {
  if (over || lesson() || retry || exOn()) return;
  if (cfg.mode === 'bot') {
    modal({ title:'Resign?', html:'This counts as a loss.', buttons:[{ text:'Resign', icon:'flag', cls:'danger', fn:() => setResult({ winner:botColor(), kind:'resign', text:'You resigned' }) }, { text:'Keep playing' }] });
  } else {
    modal({ title:'Who resigns?', html:'', buttons:[
      { text:'White resigns', fn:() => setResult({ winner:'b', kind:'resign', text:'White resigned: Black wins' }) },
      { text:'Black resigns', fn:() => setResult({ winner:'w', kind:'resign', text:'Black resigned: White wins' }) }, { text:'Cancel' }] });
  }
}
function offerDraw() {
  if (over || lesson() || retry || exOn() || !moves.length) return toast(moves.length ? '' : 'Make a move first');
  if (cfg.mode === 'bot') {
    const bc = botColor(), sc = cfg.variant ? 0 : Chess.score(last(), 2), mine = cfg.variant ? VariantBot.judge(GameModes.botState(last()), bc) : bc === 'w' ? sc : -sc; // bot's view
    const accept = mine <= -60 || (moves.length > 60 && mine <= 40);
    if (accept) { toast(`${cfg.bot.name} accepts the draw`); setResult({ winner:null, kind:'agreed', text:'Draw agreed' }); } else toast(`${cfg.bot.name} declines the draw`);
  } else {
    modal({ title:'Draw offered', html:'Does the other player accept a draw?', buttons:[{ text:'Accept', icon:'handshake', cls:'primary', fn:() => setResult({ winner:null, kind:'agreed', text:'Draw agreed' }) }, { text:'Decline' }] });
  }
}

// ---------------------------------------------------------------- PGN / FEN: export, import
function currentGame() {
  const human = humanColor(), bot = cfg.bot;
  if (cfg.mode === 'import' || cfg.names) { // keep the real player names / ratings of an imported game
    const tags = { White: (cfg.names && cfg.names.w) || 'White', Black: (cfg.names && cfg.names.b) || 'Black' };
    if (cfg.elos && cfg.elos.w) tags.WhiteElo = String(cfg.elos.w); if (cfg.elos && cfg.elos.b) tags.BlackElo = String(cfg.elos.b);
    if (cfg.tcText) tags.TimeControl = String(cfg.tcText);
    return { start:positions[0], moves, tags, result:resCode() };
  }
  const tags = { White: cfg.mode === 'two' ? 'White' : human === 'w' ? 'You' : bot.name, Black: cfg.mode === 'two' ? 'Black' : human === 'b' ? 'You' : bot.name };
  if (bot) tags[human === 'w' ? 'BlackElo' : 'WhiteElo'] = String(bot.elo);
  if (cfg.tc) tags.TimeControl = `${cfg.tc.base}+${cfg.tc.inc}`;
  const g = { start:positions[0], moves, tags, result:resCode() };
  return cfg.ana && typeof anaMetaDecorate === 'function' ? anaMetaDecorate(g) : g; // analyze.html: player names + result typed by the user (ana-ui.js)
}
function copyText(t, ok) {
  const done = () => toast(ok || 'Copied');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => fallbackCopy(t, done)); else fallbackCopy(t, done);
}
function fallbackCopy(t, done) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) {} a.remove(); }
function openShare() {
  if (fogOn() && GameModes.playing()) return toast('The PGN is there after the game. It would show the hidden moves.');
  let pgn = PGN.build(currentGame());
  const fen = Chess.toFEN(cur(), Math.floor((view + (positions[0].turn === 'b' ? 1 : 0)) / 2) + 1);
  modal({ title:'PGN / FEN', cls:'wide', html:
    `<label>PGN</label><textarea id="pgnOut" readonly>${esc(pgn)}</textarea>${rvPgnToggle()}` +
    `<div class="chips mtop8"><button class="chip" id="cpPgn">${ic('copy')} Copy PGN</button><button class="chip" id="dlPgn">${ic('download')} Download .pgn</button></div>` +
    `<label>Position (FEN, current view)</label><input type="text" id="fenOut" readonly value="${esc(fen)}"><div class="chips mtop8"><button class="chip" id="cpFen">${ic('copy')} Copy FEN</button></div>` +
    `<label>Import PGN or FEN</label><textarea id="pgnIn" placeholder="Paste a PGN game or a FEN position here"></textarea><div class="err" id="impErr"></div>`,
    buttons:[{ text:'Load into board', cls:'primary', close:false, fn:() => importText($('pgnIn').value) }, { text:'Close' }],
    init(b) {
      rvBindPgn(b, (t) => { pgn = t; });
      b.querySelector('#cpPgn').onclick = () => copyText(pgn, 'PGN copied'); b.querySelector('#cpFen').onclick = () => copyText(fen, 'FEN copied');
      b.querySelector('#dlPgn').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pgn], { type:'application/x-chess-pgn' })); a.download = 'game.pgn'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    } });
}
function importText(text) {
  const g = PGN.parse(text);
  if (g.error && !(g.moves && g.moves.length)) { const e = $('impErr'); if (e) e.textContent = g.error; return; }
  closeModal();
  guardQuit(() => { if (g.error) toast(g.error + ', loaded up to there'); loadGame(g); });
}
function loadGame(g, rec) {
  cfg = { mode:'two', bot:null, color:'w', human:null, tc:null, variant:g.start.v || null };
  showPage('game');
  if (window.CoachUI) CoachUI.beforeNewGame();
  endRetry(true); exEnd(true); cancelBot(); invalidateReview(); noSave = !!rec; reviewRec = rec || null; gameId = newId(); rated = null; gFlags = {};
  startFen = Chess.toFEN(g.start, 1);
  positions = [g.start]; moves = []; sans = []; evals = [0]; result = null; premove = null; review = null; over = false; thinking = false;
  initClock();
  for (const m of g.moves) {
    const s = positions[positions.length - 1], list = Chess.legal(s), mm = (!m.illegal && list.find((x) => x.from === m.from && x.to === m.to && x.promo === m.promo)) || m;
    const nx = Chess.apply(s, mm), stt = Chess.status(nx);
    sans.push(san(mm, s, list) + (mm.illegal ? '' : stt === 'checkmate' ? '#' : stt === 'check' ? '+' : '')); moves.push(mm); positions.push(nx); clkSnap.push(null);
    evals.push(stt === 'checkmate' ? (nx.turn === 'w' ? -99000 : 99000) : stt === 'stalemate' || stt === 'insufficient' ? 0 : Chess.score(nx, 2));
  }
  view = positions.length - 1; selected = -1; legalNow = Chess.legal(last()); flipped = false; marks.arrows = []; marks.squares = [];
  const stt = Chess.status(last());
  if (stt === 'checkmate') { over = true; result = { winner:last().turn === 'w' ? 'b' : 'w', kind:'mate', text:`Checkmate: ${last().turn === 'w' ? 'Black' : 'White'} wins!` }; }
  else if (stt === 'stalemate' || stt === 'insufficient') { over = true; result = { winner:null, kind:stt, text:stt === 'stalemate' ? 'Stalemate: draw' : 'Draw: insufficient material' }; }
  else if (g.moves.length && detectEnd(positions[positions.length - 2], last(), stt)) { result = detectEnd(positions[positions.length - 2], last(), stt); over = true; }
  else if (g.result && g.result !== '*' && g.moves.length) { over = true; result = { winner:g.result === '1-0' ? 'w' : g.result === '0-1' ? 'b' : null, kind:'result', text:`Game result: ${g.result}` }; }
  syncNav(); render(); saveGame();
  toast(`Loaded ${g.moves.length} move${g.moves.length === 1 ? '' : 's'}`);
}

// post-game review lives in review-ui.js (startReview, review mode, summary, retry, history)

// ---------------------------------------------------------------- pages: bots / game
let selBot = null, selColor = 'w', selTc = '5+0';
try { selBot = Store.get('chessBot') || null; selColor = Store.get('chessColor') || 'w'; selTc = Store.get('chessTc') || '5+0'; } catch (e) {}
if (!botOf(selBot)) selBot = BOTS[2].id;
function chips(list, cur, key) { return list.map((t) => `<button class="chip ${t.k === cur ? 'on' : ''}" data-${key}="${t.k}">${t.label}<small>${t.sub}</small></button>`).join(''); }

function renderBots() {
  const b = botOf(selBot) || BOTS[2];
  $('bgrid').innerHTML = BOTS.map((x) => `<div class="bcard ${x.id === selBot ? 'on' : ''}" data-id="${x.id}"><div class="bav" style="background:${x.color}">${AV(x)}</div><div class="bname">${esc(x.name)}</div><span class="belo">${x.elo}</span></div>`).join('');
  $('bgrid').querySelectorAll('.bcard').forEach((e) => (e.onclick = () => { selBot = e.dataset.id; Store.set('chessBot', selBot); renderBots(); sfx('pick'); }));
  $('bsetup').innerHTML = `<div class="bav" style="background:${b.color}">${AV(b)}</div><h2>${esc(b.name)}</h2><div class="elo">Rating ≈ ${b.elo}</div><p class="bio">${esc(b.bio)}</p>` +
    `<h4>You play</h4><div class="seg">${[['w', '♔ White'], ['r', `${ic('dices') || '🎲'} Random`], ['b', '♚ Black']].map(([k, t]) => `<button class="chip ${selColor === k ? 'on' : ''}" data-col="${k}">${t}</button>`).join('')}</div>` +
    `<h4>Time control</h4><div class="chips">${chips(TCS, selTc, 'tc')}</div><button class="go" id="goBtn">Play ${esc(b.name.split(' ')[0])}</button>`;
  $('bsetup').querySelectorAll('[data-col]').forEach((e) => (e.onclick = () => { selColor = e.dataset.col; Store.set('chessColor', selColor); renderBots(); }));
  $('bsetup').querySelectorAll('[data-tc]').forEach((e) => (e.onclick = () => { selTc = e.dataset.tc; Store.set('chessTc', selTc); renderBots(); }));
  $('goBtn').onclick = () => guardQuit(() => { startGame({ mode:'bot', bot:b, color:selColor, tc:tcOf(selTc) }); sfx('start'); });
  const lg = liveGame(), inprog = lg.positions && !lg.over && lg.moves.length && cfg.mode === 'bot' && cfg.bot;
  $('resume').innerHTML = inprog ? `<div class="resume"><span>${AV(cfg.bot, 'in')} Game in progress vs <b>${esc(cfg.bot.name)}</b>, move ${Math.floor(lg.moves.length / 2) + 1}</span><button id="resumeBtn">Resume</button></div>` : '';
  if (inprog) $('resumeBtn').onclick = openBoard;
}

function showPage(p) {
  if (p !== 'game') { endRetry(false); exEnd(false); }
  if (MULTI) { // real pages: only 'game' is in-page; everything else is a link to another page
    if (p === 'game') { page = 'game'; if (positions) render(); window.scrollTo(0, 0); } else location.href = p === 'bots' ? 'play.html' : p === 'learn' ? 'learn.html' : 'index.html';
    return;
  }
  page = p; $('homePage').classList.toggle('hide', p !== 'home'); $('botPage').classList.toggle('hide', p !== 'bots'); $('main').classList.toggle('hide', p !== 'game');
  if (p === 'home') Home.render(); else if (p === 'bots') renderBots(); else if (positions) render();
  syncNav(); window.scrollTo(0, 0);
}

function openTwoPlayer() {
  if (MULTI) { location.href = 'two-player.html'; return; }
  let tc = 'none';
  modal({ title:'Two players', html:'<div class="sub">Pass-and-play on this device.</div><label>Time control</label><div class="chips" id="tp">' + chips(TCS, tc, 'tc') + '</div>',
    buttons:[{ text:'Start game', cls:'primary', fn:() => guardQuit(() => { startGame({ mode:'two', color:'w', tc:tcOf(tc) }); sfx('start'); }) }, { text:'Cancel' }],
    init(b) { b.querySelectorAll('[data-tc]').forEach((x) => (x.onclick = () => { tc = x.dataset.tc; b.querySelectorAll('[data-tc]').forEach((y) => y.classList.toggle('on', y === x)); })); } });
}

window.hasGameInProgress = () => { const g = liveGame(); return !!(g.positions && !g.over && g.moves.length); };
// while a lesson is open the live board is the lesson's: the player's real game is the one the coach saved
function liveGame() { if (exOn()) return { positions:explore.stash.positions, moves:explore.stash.moves, over:explore.stash.over }; if (retry) return { positions:retry.stash.positions, moves:retry.stash.moves, over:retry.stash.over }; const sv = lesson() && CoachUI.savedGame && CoachUI.savedGame(); return sv && sv.positions ? { positions:sv.positions, moves:sv.moves || [], over:!!sv.over } : { positions, moves, over }; }
function openBoard() { if (lesson() && CoachUI.leaveLessons) CoachUI.leaveLessons(); showPage('game'); }
window.openBoard = openBoard;
// ---------------------------------------------------------------- wiring
$('newBtn').onclick = () => guardQuit(() => { nextMatch(); newGame(); sfx('start'); if (MULTI && /[?]/.test(location.search)) history.replaceState(null, '', 'game.html'); });
$('undoBtn').onclick = takeback;
// Phones: Hint and More slots in the bottom bar (shell.js #gBar); app.css shows Hint in every bot game and More only in Simple mode.
// They reuse the existing buttons: Hint -> #hintBtn (-> coach #cbHint), More -> the Options sheet (#gbOpt: everything of #acts).
(function simpleBar() {
  const bar = $('gBar'), main = $('gbMain'); if (!bar || !main || document.body.dataset.page !== 'game') return;
  const mk = (id, icon, t, aria) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bbar-btn gbs'; b.id = id; b.innerHTML = `<i>${ic(icon)}</i><span>${t}</span>`; if (aria) b.setAttribute('aria-label', aria); return b; };
  const hint = mk('gbHint', 'lightbulb', 'Hint', 'Hint: the coach points at a good move'), more = mk('gbMore', 'ellipsis', 'More', 'More game options');
  hint.hidden = true; more.setAttribute('aria-haspopup', 'dialog');
  hint.onclick = () => { const h = $('hintBtn'); if (h && !h.hidden && !h.disabled) h.click(); };
  more.onclick = () => { const o = $('gbOpt'); if (o) o.click(); else if (window.Shell) Shell.setMenu(true); };
  bar.insertBefore(hint, main); bar.appendChild(more);
  const t = $('abTitle'); if (t) { const c = document.createElement('span'); c.id = 'abSimple'; c.className = 'abchip'; c.textContent = 'Simple'; c.title = 'Simple mode is on (Settings)'; t.after(c); }
})();
$('flipBtn').onclick = () => { flipped = !flipped; if (page === 'game') render(); };
if ($('navFlip')) $('navFlip').onclick = $('flipBtn').onclick;
$('resignBtn').onclick = resign; $('drawBtn').onclick = offerDraw; $('reviewBtn').onclick = startReview; $('pgnBtn').onclick = openShare;
function updateMuteBtn() { if (MULTI) { if (window.Shell) Shell.paintMute(); return; } $('muteBtn').innerHTML = muted ? `<i>${ic('volume-x') || '🔇'}</i>Sound: Off` : `<i>${ic('volume-2') || '🔊'}</i>Sound: On`; }
if (!MULTI) { // legacy single page: buttons, not links
  $('muteBtn').onclick = () => { setMuted(!muted); updateMuteBtn(); sfx('pick'); };
  $('navHome').onclick = () => showPage('home');
  $('navBot').onclick = () => showPage('bots');
  $('navBoard').onclick = openBoard;
  $('navTwo').onclick = openTwoPlayer;
  $('navSettings').onclick = openSettings;
}
$('bFirst').onclick = () => goto(0); $('bPrev').onclick = () => goto(view - 1);
$('bNext').onclick = () => goto(view + 1); $('bLast').onclick = () => goto(positions.length - 1);
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || lesson() || page !== 'game') return;
  if ($('modal').style.display === 'flex') { if (e.key === 'Escape') closeModal(); return; }
  if (e.key === 'ArrowLeft') goto(view - 1); else if (e.key === 'ArrowRight') goto(view + 1);
  else if (e.key === 'ArrowUp') goto(0); else if (e.key === 'ArrowDown') goto(positions.length - 1);
  else if (e.key === 'Escape') { selected = -1; premove = null; clearMarks(); render(); }
});
// save on every way of leaving (reload, link to another page, tab/app switch on phones); the clock does not run while the page is hidden
window.addEventListener('beforeunload', saveGame); window.addEventListener('pagehide', saveGame);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); saveGame(); }
  else if (hiddenAt) { if (clk && clk.run && !over && !lesson()) clk.t0 += Date.now() - hiddenAt; hiddenAt = 0; lastTick = Date.now(); }
});

function blankBoard() { positions = [Chess.newGame()]; moves = []; sans = []; evals = [0]; view = 0; selected = -1; legalNow = Chess.legal(positions[0]); over = false; thinking = false; flipped = false; gameId = newId(); rated = null; gFlags = {}; initClock(); }

// Analysis view (a saved or imported game opened from History / Import): no coach, no live-game buttons, title "Analysis".
// The coach is not even started (no greeting, no voice); "New game" leaves the view and starts it then.
let coachStarted = false;
function enterAnalysisView() { document.body.classList.add('rv-mode'); rvmInit(); const t = $('ptitle'); if (t) t.textContent = 'Analysis'; }
function leaveAnalysisView() {
  document.body.classList.remove('rv-mode'); const t = $('ptitle'); if (t) t.textContent = 'Play';
  try { if (/[?&]review=/.test(location.search)) history.replaceState(null, '', 'game.html?mode=two'); } catch (e) {}
  if (window.CoachUI && !coachStarted) { coachStarted = true; CoachUI.init(); }
}

// real pages (game.html / learn.html): decide what the board shows from the URL + storage.
//   game.html                  resume the saved game, else an empty two-player board
//   game.html?mode=bot|two     same (bot with nothing saved -> play.html)
//   game.html?new=bot&bot=<id>&color=w|b|r&tc=<k>   start a game (the URL is then cleaned so a reload resumes it)
//                              &fen=<FEN> (optional): start from that position (analysis board "Practice vs computer")
//   game.html?new=two&tc=<k>   start pass-and-play
//   game.html?review=<id>      open a finished game from the history list (never overwrites the saved game)
//   learn.html                 Learn mode (lesson path); the player's saved game is untouched
function bootMulti() {
  loadSettings(); updateMuteBtn(); setupInput();
  const PG = document.body.dataset.page, q = new URLSearchParams(location.search);
  let handled = false;
  if (PG === 'learn') { blankBoard(); handled = true; }
  else if (PG === 'analyze') { // analysis board: you move both colours, the engine shows the best move for each side
    const ho = AnaCore.parseHandoff(location.search); let loaded = false;
    if (ho) { // ?hist=<saved game id> | ?pgn=... | ?fen=...  (the URL is cleaned afterwards so a reload resumes the board, not re-imports)
      let txt = ho.text; if (ho.kind === 'hist') { const rec = Store.history.get(ho.text); txt = rec ? rec.pgn : ''; }
      const r = anaLoadText(txt); loaded = r.ok;
      if (!r.ok) toast(ho.kind === 'hist' && !txt ? 'That game was not found' : r.error);
      try { history.replaceState(null, '', 'analyze.html'); } catch (e) {}
    }
    const restored = !loaded && restoreGame(true) && !result;
    if (!loaded && !restored) startGame({ mode:'two', color:'w', tc:null, ana:true });
    window.anaBoot = { handoff:!!ho, restored:!!restored }; // ana-ui.js: no handoff -> the start hub ("continue" row when restored)
    handled = true;
  }
  else if (q.get('review')) {
    const rec = Store.history.get(q.get('review')), g = rec && PGN.parse(rec.pgn);
    if (!rec || !g || !g.moves || !g.moves.length) { location.replace('history.html'); return; }
    loadGame(g, rec);
    if (rec.mode === 'import') { // a chess.com / pasted game: "You" = rec.color (null = review both sides); never a bot, clock or save
      const col = rec.color === 'w' || rec.color === 'b' ? rec.color : null;
      cfg = { mode:'import', bot:null, color:col || 'w', human:col, tc:null, ana:false,
        opp:{ name:rec.opp || (col === 'w' ? rec.black : col === 'b' ? rec.white : null) || null, elo:rec.oppElo || null },
        names:{ w:rec.white || null, b:rec.black || null }, elos:{ w:rec.wElo || null, b:rec.bElo || null }, tcText:rec.tcText || null, src:rec.src || 'pgn', url:rec.url || null };
    }
    else if (rec.mode === 'bot' && !cfg.variant && (rec.color === 'w' || rec.color === 'b')) { // your own game against a bot: "You" and the bot's name, not White and Black
      const b = botOf(rec.bot), opp = b ? b.name : 'Bot', w = rec.color === 'w'; Object.assign(cfg, { you:rec.color, names:{ w:w ? 'You' : opp, b:w ? opp : 'You' }, elos:{ [w ? 'b' : 'w']:rec.elo || (b && b.elo) || null } });
    }
    if (g.cut) setTimeout(() => toast(g.error), 400);
    const ply = q.get('ply') == null ? -1 : parseInt(q.get('ply'), 10); // &ply=: open at this move (0 = the first)
    flipped = rec.color === 'b'; view = ply >= 0 ? Math.min(ply + 1, moves.length) : 0; enterAnalysisView();
    const saved = typeof rvRestoreSaved === 'function' && rvRestoreSaved(rec.id); // a saved analysis (AnalysisStore): instant, no engine run
    render(); handled = true;
    const auto = q.get('auto') === '1';
    if (auto) { try { history.replaceState(null, '', 'game.html?review=' + encodeURIComponent(rec.id)); } catch (e) {} }
    if (cfg.variant) { if (innerWidth > 700) toast(`${GameModes.title()}: step through the game with the arrows`); } // phones: the line under the board says it
    else if (saved) { if (auto) setTimeout(() => { try { showSummary(); } catch (e) {} }, 0); else if (ply < 0) toast('Saved review opened'); }
    else if (rec.mode === 'import') {
      if (auto && typeof startReview === 'function') setTimeout(() => { try { startReview(); } catch (e) {} }, 0);
      else toast('Imported game: use the arrows, or press Review for engine analysis');
    } else if (auto && typeof startReview === 'function') setTimeout(() => { try { startReview(); } catch (e) {} }, 0); // Home: "Review the game"
    else toast('Review mode: use the arrows, or press Review for engine analysis');
  } else if (q.get('new') === 'bot' || q.get('new') === 'two') {
    const tc = tcFrom((q.get('tc') || 'none').replace(/ /g, '+'));
    const go = () => {
      if (q.get('new') === 'bot') {
        const bot = botOf(q.get('bot')) || BOTS[2], col = ['w', 'b', 'r'].includes(q.get('color')) ? q.get('color') : 'w';
        const pf = q.get('fen') ? AnaCore.parseInput(q.get('fen')) : null; // &fen=: start from a position ("Practice vs computer" on the analysis board)
        if (pf && !pf.ok) toast(pf.error + ' Starting from the usual position.');
        startGame({ mode:'bot', bot, color:col, tc, fen:pf && pf.ok && pf.kind === 'fen' ? Chess.toFEN(pf.game.start, 1) : undefined, variant:q.get('variant') });
      } else startGame({ mode:'two', color:'w', tc, variant:q.get('variant') });
      history.replaceState(null, '', 'game.html?mode=' + cfg.mode);
    };
    // a rated bot game still in progress: resume it and ask (leaving it counts as a loss); Cancel / Escape just keeps playing it
    if (restoreGame() && quitCounts()) { history.replaceState(null, '', 'game.html?mode=bot'); maybeBot(); setTimeout(() => guardQuit(() => { go(); syncNav(); render(); }), 0); }
    else go();
    handled = true;
  }
  if (!handled) {
    if (restoreGame()) maybeBot();
    else if (q.get('mode') === 'bot') { location.replace('play.html'); return; }
    else blankBoard();
  }
  syncNav(); render();
  if (window.CoachUI && !reviewRec) { CoachUI.init(); coachStarted = true; }
}

if (MULTI) bootMulti();
else {
  loadSettings(); updateMuteBtn(); setupInput();
  if (window.CoachUI) CoachUI.init();
  $('navCoach').addEventListener('click', () => { if (page !== 'game') showPage('game'); });
  if (restoreGame()) { showPage('home'); maybeBot(); }
  else { positions = [Chess.newGame()]; moves = []; sans = []; evals = [0]; view = 0; selected = -1; legalNow = Chess.legal(positions[0]); over = false; thinking = false; flipped = false; initClock(); showPage('home'); }
}
