#!/usr/bin/env node
/* Playing against bots: every legal move is played at once, the coach speaks only after a mistake (or an illegal try, or at the end), never gives
   a hint unasked, and greetings are text only.
   Runs the actual click() / attempt() / askPromo() from app.js, engine.js, coach.js and coach-ui.js in a vm with a fake DOM, Audio and idle clock.
   Run: node coach/test_bot_play.js            (drag and keyboard end in the same click(); the browser check is scripts/test-bot-play.js)
        node coach/test_bot_play.js --count [dir of another copy of game/]   prints what the coach says during GAME_92 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ci = process.argv.indexOf('--count'), GAME = ci > 0 && process.argv[ci + 1] ? path.resolve(process.argv[ci + 1]) : path.join(__dirname, '..'), read = (p) => fs.readFileSync(path.join(GAME, p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : x); } };
const app = read('app.js');
const fn = (name) => { const i = app.indexOf('\nfunction ' + name + '('); if (i < 0) throw new Error('app.js has no ' + name + '()'); const one = app.slice(i + 1, app.indexOf('\n', i + 1)); return /\}\s*$/.test(one) ? one : app.slice(i + 1, app.indexOf('\n}\n', i) + 2); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (f()) return true; return !!f(); }; // last look: a search that blocks this thread can outlast ms

function el() {
  const cls = new Set(), e = { style: {}, dataset: {}, innerHTML: '', value: '3', children: [], className: '',
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; on ? cls.add(c) : cls.delete(c); return on; } },
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { return c; }, setAttribute() {}, addEventListener() {}, focus() {}, querySelector: () => null, querySelectorAll: () => [], remove() {} };
  e.parentNode = { insertBefore() {} }; return e;
}
const SAVED = { setup: true, coach: 'ayesha', voice: 'en', cap: 'en', volume: 1, muted: false };
const SEEN = {}; // engine answers by position, shared by all games below
async function env(set) {
  const ids = {}, played = [], log = [];
  const doc = { body: Object.assign(el(), { dataset: { page: 'game' } }), documentElement: el(), getElementById: (id) => (ids[id] = ids[id] || el()), createElement: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => true };
  const ls = { chessCoach: JSON.stringify(Object.assign({}, SAVED, set)) }, idle = [], clock = { add: 0 };
  const sb = { console, document: doc, setTimeout, clearTimeout, setInterval: (f) => idle.push(f), Date: class extends Date { static now() { return Date.now() + clock.add; } }, clearInterval() {}, performance, navigator: {}, location: { protocol: 'http:', search: '' }, URLSearchParams, addEventListener() {}, played, log,
    localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
    Audio: class { constructor(u) { this.src = u || ''; } play() { played.push(this.src.replace(/^.*\/|\.mp3$/g, '')); this.t = setTimeout(() => this.onended && this.onended(), 15); return Promise.resolve(); } pause() { clearTimeout(this.t); } },
    fetch: async (u) => ({ ok: true, json: async () => JSON.parse(read(u)) }) };
  sb.window = sb; const ctx = vm.createContext(sb), run = (c, f) => vm.runInContext(c, ctx, { filename: f || 'host' });
  run(read('store.js'), 'store.js'); run(read('engine.js'), 'engine.js'); run(read('coach/coach.js'), 'coach.js');
  run(`var positions=[Chess.newGame()], moves=[], sans=[], evals=[0], view=0, selected=-1, legalNow=Chess.legal(positions[0]), flipped=false, over=false, thinking=false, retry=null, noMoveSq=-1, me='w', botAsked=0;
    var SET={autoq:false}, COLOR={w:'white',b:'black'}, NAME={Q:'queen',R:'rook',B:'bishop',N:'knight'}, PROMO_NAME={}, promoReturn=null;
    var $=(id)=>document.getElementById(id), cur=()=>positions[view], last=()=>positions[positions.length-1], atLatest=()=>view===positions.length-1;
    var mode=()=>'bot', humanColor=()=>me, botColor=()=>me==='w'?'b':'w', exCan=()=>false, premoveMode=()=>false, lesson=()=>false, fogOn=()=>false, variantOn=()=>false, shown=()=>cur(), legalHere=()=>legalNow, trapTab=()=>{};
    function render(){} function sfx(){} function cancelBot(){ thinking=false; log.push('cancelBot'); } function maybeBot(){ if(!over && last().turn===botColor()){ thinking=true; botAsked=performance.now(); log.push('bot'); } }
    function sqName(i){ return 'abcdefgh'[i&7]+(8-(i>>3)); } function san(m){ return sqName(m.from)+sqName(m.to); } function toast(){}
    function play(m){ const before=cur(), next=Chess.apply(before,m), st=Chess.status(next); positions.push(next); moves.push(m); sans.push(san(m)); view=positions.length-1; selected=-1; legalNow=Chess.legal(next); thinking=false;
      over=st==='checkmate'||st==='stalemate'||st==='insufficient'; log.push('play'); CoachUI.onMove(before,m,next); if(!over) maybeBot(); }
    function takeback(){ if(thinking||!moves.length) return; const n=last().turn===humanColor()&&moves.length>1?2:1; for(let i=0;i<n;i++){ positions.pop(); moves.pop(); sans.pop(); } view=positions.length-1; over=false; legalNow=Chess.legal(cur()); log.push('takeback'); CoachUI.onTakeback(); }
    function setup(fen){ CoachUI.beforeNewGame(); positions=[fen?Chess.fromFEN(fen):Chess.newGame()]; moves=[]; sans=[]; view=0; selected=-1; over=false; thinking=false; me=positions[0].turn; legalNow=Chess.legal(positions[0]); log.length=0; CoachUI.onNewGame(); }`);
  for (const f of ['attempt', 'click', 'askPromo']) run(fn(f), 'app.js');
  run(read('coach/coach-ui.js'), 'coach-ui.js');
  // the search verdict is slow here on purpose: nothing about the move may wait for it
  const E = { run, played, log, ids, ls, ui: sb.CoachUI, delay: 0 };
  E.wait = (ms) => { for (let t = 0; t < ms; t += 5000) { clock.add += 5000; idle.forEach((f) => f()); } }; // the player just sits there
  sb.Coach.setAnalyzer(async (s, o) => { await sleep(E.delay); const k = JSON.stringify([s.board, s.turn, s.castle, s.ep]), r = SEEN[k] || (SEEN[k] = JSON.parse(JSON.stringify(sb.Chess.rankMoves(s, 2)))); return r.length ? { score: r[0].score, move: r[0].move, depth: 2, mate: null, alts: r.slice(0, o.multipv).map((x) => ({ move: x.move, score: x.score, mate: null })) } : null; });
  await sb.CoachUI.init(); E.st = () => sb.CoachUI._state(); E.sb = sb; E.ev = () => E.st().ST.ev;
  return E;
}
const sq = (n) => (8 - +n[1]) * 8 + n.charCodeAt(0) - 97;
const QB = 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2';   // 2.Qg4?? hangs the queen to the c8 bishop
const FENS = { start: undefined, 'queen can be hung': QB, 'stalemate trap': 'k7/8/1K6/8/8/8/2Q5/8 w - - 0 1', 'walks into mate': 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
  'mate in one to miss': '6k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1', promotion: '1n2k3/P7/8/8/8/8/6P1/4K3 w - - 0 1', 'in check': 'rnb1kbnr/pppp1ppp/8/4p3/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 0 3', 'castling, black': 'r3k2r/pppq1ppp/8/8/8/8/PPPQ1PPP/R3K2R b KQkq - 0 1' };

// a whole game (46 moves by the player, ends in checkmate): slips and blunders by both sides, checks, captures, threats, chances, a piece lost
const GAME_92 = 'b1c3 e7e5 g1f3 f7f6 a2a4 f8c5 g2g4 a7a5 d2d3 b8c6 c1e3 c5e3 h2h4 e3f4 e2e4 g7g6 c3e2 d7d6 f1h3 c8d7 c2c4 d7e6 e2c3 b7b6 b2b3 g8e7 e1f1 e8d7 f1e2 a8a7 e2e1 h8g8 c3b1 c6d4 f3g1 e7c6 h3g2 d7e7 f2f3 h7h5 g1h3 f4h6 b1c3 e7f8 g4h5 g6h5 e1f1 f8e7 h3g1 f6f5 e4f5 e6f7 c3e4 h6g7 g1e2 d4e2 d1e2 d6d5 c4d5 c6d4 e2d1 f7d5 e4c3 c7c6 b3b4 a5b4 c3e4 d4f5 e4f2 f5e3 f1g1 e3d1 f2h3 d1c3 h3f2 c3a4 g1h2 g7f6 a1e1 a4c5 f3f4 g8g2 h2h3 g2f2 h1g1 f2f4 d3d4 a7a3 e1e3 a3e3 h3h2 f4h4';
const idx = (u) => ({ from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)), promo: u[4] ? u[4].toUpperCase() : undefined });
// plays GAME_92; the player waits two minutes (fake clock) before every fourth move. Returns every message with the moment it came.
const quality = []; // the engine's verdict on each move of the player, worked out once
async function wholeGame(set) {
  const E = await env(set), ST = E.st().ST, said = []; let when = 'start', ply = 0, cur = null;
  const note = (e) => { if (e) said.push({ when, ply, id: e.id, en: e.caption.en, offers: (e.offers || []).join(), ev: e }); };
  Object.defineProperty(ST, 'ev', { get: () => cur, set: (e) => { cur = e; note(e); } });
  let busy = 0; const deep = E.sb.Coach.afterMoveDeep; E.sb.Coach.afterMoveDeep = function () { const p = Promise.resolve(deep.apply(this, arguments)), f = () => { busy--; }; busy++; p.then(f, f); return p; };
  E.run('setup()'); E.played.length = 0; let marks = 0, stale = 0; const T = E.st().T, look = () => { marks += T.squares.length + T.arrows.length; };
  for (const u of GAME_92.split(' ')) {
    const m = idx(u), mine = ply % 2 === 0;
    if (mine && ply % 8 === 0) { when = 'idle'; E.wait(120000); await sleep(0); }
    ply++; when = mine ? 'after my move' : 'after the bot\'s move'; E.sb.__m = m; const before = E.run('last()');
    if (mine) {
      E.run('click(__m.from); click(__m.to)'); if (cur && !/^end/.test(cur.id)) stale++;
      if (!(ply in quality)) { const j = await E.sb.Coach.judgeMove(before, m, E.run('last()')); quality[ply] = j && j.q; } await sleep(20); await until(() => !busy); await sleep(5); look();
    } else { E.run('thinking=false; play(legalNow.find((m)=>m.from===__m.from&&m.to===__m.to&&(!__m.promo||m.promo===__m.promo)))'); await sleep(2); look(); }
  }
  await sleep(100); return { E, said, marks, stale, quality, spoken: E.played.slice(), over: E.run('over'), moves: Math.ceil(ply / 2) };
}

(async () => {
  if (ci > 0) {
    const r = await wholeGame({ level: 'friendly', comments: process.argv.includes('--more') ? 'more' : undefined }), by = {}; r.said.forEach((m) => { by[m.id] = (by[m.id] || 0) + 1; });
    console.log(`${GAME}\n${r.moves} moves by the player, finished: ${r.over}\nmessages ${r.said.length}, voice clips ${r.spoken.length}, marks drawn on the board ${r.marks}, while waiting ${r.said.filter((m) => m.when === 'idle').length}`);
    console.log(by); if (process.argv.includes('-v')) r.said.forEach((m) => console.log(m.ply, m.when, m.id, m.en)); process.exit(0);
  }
  for (const comments of ['mistakes', 'more', 'none']) {
    let E = await env({ comments }); const T = comments + ': ';
    // ---- greetings: one short text on the first visit / coming back (init) and on a new game, gone after the first move
    if (comments === 'none') ok(!E.ev(), T + 'no greeting'); else {
      ok(E.ev() && E.ev().id === 'session.welcome' && E.ev().speak.length === 1, T + 'one welcome line'); await sleep(60);
      ok(!E.played.length, T + 'welcome is not spoken', E.played.join());
      E.run('setup()'); ok(E.ev().id === 'session.new_game' && E.ev().speak.length === 1, T + 'new game: one line'); await sleep(60);
      ok(!E.played.length, T + 'new game is not spoken', E.played.join());
      E.ids.cbReplay.onclick(); await until(() => E.played.length, 1000); ok(E.played[0].startsWith('session.new_game'), T + 'the replay button speaks the greeting', E.played.join());
    }
    // ---- every legal move of every position goes on the board inside the same tap, without a question or a word
    let n = 0; E.run('Coach.prefetch=()=>null; Coach.afterMoveDeep=()=>new Promise(()=>{})'); // a verdict that never comes must not matter
    for (const [name, fen] of Object.entries(FENS)) {
      const all = (E.sb.__f = fen, E.run('setup(__f)'), E.run('legalNow.slice()'));
      for (const m of all) {
        E.sb.__m = m; E.run('setup(__f)'); E.run('click(__m.from); click(__m.to)');
        if (m.promo) { const c = E.ids.promoChoices.children; c.find((x) => x.src.includes('_' + { Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' }[m.promo])).onclick(); E.ids.promoChoices.children = []; }
        const done = E.run('moves.length===1 && moves[0].from===__m.from && moves[0].to===__m.to && (moves[0].promo||null)===(__m.promo||null)'); n++;
        if (!done || (!E.run('over') && (!E.log.includes('bot') || E.ev()))) ok(false, T + name + ' ' + E.run('san(__m)') + (m.promo || '') + ' played at once, message later');
      }
    }
    ok(n > 150, T + n + ' legal moves tried');

    // ---- the message about a blunder: after the move, never in the bot's way, one message that stays through the bot's reply
    E = await env({ comments }); E.delay = 80; E.sb.__f = QB; E.run('setup(__f)'); await sleep(20); E.played.length = 0;
    E.run(`click(${sq('d1')}); click(${sq('g4')})`); const reply = `play(legalNow.find((m)=>m.from===${sq('c8')}&&m.to===${sq('g4')}))`;
    ok(E.log.join() === 'play,bot' && !E.ev(), T + 'queen blunder: on the board, the bot is thinking, nothing said yet', E.log.join());
    if (comments === 'none') { await sleep(600); E.run(reply); await sleep(100); ok(!E.ev() && !E.played.length, T + 'nothing said after a blunder'); }
    else {
      ok(await until(() => E.ev()) && E.ev().id === 'move.blunder', T + 'blunder message follows', E.ev() && E.ev().id);
      ok(E.ev().offers.includes('takeback') && !E.st().T.arrows.length && !E.st().T.squares.length, T + 'take back is offered, nothing is drawn on the board');
      await sleep(5); const msg = E.ev(); E.run(reply); await sleep(150);
      ok(E.ev() === msg && E.played.length === 1 && E.played[0].startsWith('move.blunder'), T + 'the bot\'s reply adds nothing, the message stays, one clip', E.played.join());
      const btn = {}; E.ids.coachBox.querySelectorAll = (x) => (x === '[data-offer]' ? ['takeback', 'better_move'].map((o) => (btn[o] = btn[o] || { dataset: { offer: o } })) : []);
      E.ids.cbHist.onclick(); btn.better_move.onclick(); ok(E.st().T.arrows.length === 1 && /[a-h][1-8]/.test(E.st().ST.note), T + 'the better move is shown when asked', E.st().ST.note);
      btn.takeback.onclick(); ok(E.run('moves.length') === 0 && !E.ev(), T + 'Take back undoes both moves and clears the bubble');
      E.run(`click(${sq('d1')}); click(${sq('g4')})`); E.run(reply); ok(await until(() => E.ev()) && E.ev().id === 'move.blunder', T + 'message shown although the bot replied first');
      E.run(`setup(__f); click(${sq('d1')}); click(${sq('g4')})`); await until(() => E.ev()); E.ids.cbHist.onclick(); btn.takeback.onclick(); ok(E.run('moves.length') === 0, T + 'Take back works while the bot is thinking');
    }
    // ---- illegal tries are explained in every setting, as text; from the third on with a Hint button but no extra words
    E.run('setup()'); E.played.length = 0; E.run(`click(${sq('a1')})`); const ill = [];
    for (let k = 0; k < 3; k++) { E.run(`click(${sq('b3')})`); ill.push([E.ev().id, E.ev().offers.join(), E.ev().speak.length]); } await sleep(30);
    ok(ill.every((x) => x[0] === 'illegal.rook' && x[2] === 1) && ill[2][1] === 'hint' && !ill[1][1] && !E.played.length, T + 'illegal move explained in text', JSON.stringify(ill));
    E.run(`click(${sq('d7')})`); // a tap on an enemy piece while the rook is selected is a try as well; without a selection it is not
    E.run(`setup(); click(${sq('d7')})`); ok(comments === 'none' ? !E.ev() : E.ev().id === 'session.new_game', T + 'tapping an enemy piece says nothing');
    // ---- Hint answers in every setting, silently, and only when pressed
    E.ids.cbHint.onclick(); await sleep(30); ok(/^hint\./.test(E.ev().id) && !E.played.length, T + 'Hint button gives a hint as text', E.ev() && E.ev().id);
    E.run(`click(${sq('e2')}); click(${sq('e4')})`); ok(!E.ev(), T + 'the hint is cleared by the move');
    // ---- resigning leaves no old message behind
    if (comments !== 'none') { E.run('Coach.setAnalyzer(async()=>null)'); E.run(`setup(__f); click(${sq('d1')}); click(${sq('g4')})`); await until(() => E.ev()); E.run('over=true; CoachUI.afterRender()'); ok(!E.ev(), T + 'old message cleared when the game stops'); }

    // ---- a whole game, with long waits
    const r = await wholeGame({ comments }), msgs = r.said.filter((m) => m.when !== 'start'), end = msgs[msgs.length - 1];
    ok(r.over && r.moves >= 30, T + 'whole game played', r.moves);
    ok(!msgs.some((m) => m.when === 'idle' || (m.when !== 'after my move' && !/^end\./.test(m.id))), T + 'nothing said while waiting or after the bot\'s moves', msgs.filter((m) => m.when !== 'after my move').map((m) => m.when + ' ' + m.id).join('; '));
    ok(r.marks === 0 || (r.marks === 1 && end.id === 'end.lose'), T + 'no arrow or square drawn on the board unasked', r.marks); // 1 = the mated king
    ok(!r.stale, T + 'the bubble is empty again after each move of the player');
    ok(!msgs.some((m) => /^(hint|idle|opp|status|teach|undo|illegal)\.|early_queen|shuffle|missed_capture|mate_in_one/.test(m.id) || /threat|under attack|hint/i.test(m.en) || (m.en.match(/\b[a-h][1-8]\b/g) || []).some((q) => q !== GAME_92.split(' ')[m.ply - 1].slice(2, 4))), T + 'no hint, threat or square (but the one just moved to) in any text', msgs.map((m) => m.en).join(' | '));
    const slips = r.quality.map((q, k) => (q === 'mistake' || q === 'blunder' ? k : 0)).filter(Boolean), big = msgs.filter((m) => m.ev.offers.includes('takeback'));
    if (comments === 'none') ok(!msgs.length && !r.spoken.length, T + 'silent for the whole game');
    else {
      ok(slips.length > 3 && slips.every((k) => big.some((m) => m.ply === k)), T + 'every mistake and blunder got its message', slips.join());
      ok(big.every((m) => slips.includes(m.ply) || /missed_mate|hung/.test(m.id) || m.ev.data.allowsMate || m.ev.data.quality === 'blunder' || m.id === 'move.bad_trade'), T + 'and no other move did', big.map((m) => m.ply + m.id).join());
      ok(end.id === 'end.lose' && msgs.filter((m) => /^end\./.test(m.id)).length === 1, T + 'the result is said once, last');
      const voiced = msgs.filter((m) => /^end\./.test(m.id) || (m.ev.offers.includes('takeback') && /mistake|blunder/.test(m.ev.data.quality)));
      ok(r.spoken.length === voiced.length && r.spoken.every((c) => /^(end|move\.(blunder|mistake|missed_mate|bad_trade))/.test(c)), T + 'spoken: only those messages and the result', r.spoken.join());
      if (comments === 'mistakes') ok(msgs.length === big.length + 1, T + 'nothing else is said', msgs.length);
      else ok(msgs.length > big.length + 5 && msgs.length <= r.moves + 1, T + 'ordinary remarks too, at most one per move', msgs.length);
    }
    console.log(`${T}${r.moves} moves, ${msgs.length} messages, ${r.spoken.length} spoken`);
  }
  // ---- saved settings from before "Coach comments"
  for (const [old, want] of [[{ level: 'friendly' }, 'mistakes'], [{ level: 'learn' }, 'mistakes'], [{ level: 'serious' }, 'none'], [{ level: 'friendly', off: true }, 'none'], [{ level: 'serious', comments: 'more' }, 'more'], [{ comments: 'x' }, 'mistakes']]) {
    const E = await env(old), S = E.st().S; ok(S.comments === want && S.level !== 'serious', 'migration ' + JSON.stringify(old) + ' becomes ' + want, S.comments);
    E.ids.cbTalk.onchange({ target: { value: 'more' } }); ok(JSON.parse(E.ls.chessCoach).comments === 'more' && !('off' in JSON.parse(E.ls.chessCoach)), 'the choice in the coach sheet is saved');
  }
  // ---- no path that could hold a move back is left in the code
  const ui = read('coach/coach-ui.js'), at = ui.slice(ui.indexOf('function attempt(m)'), ui.indexOf('function onMove('));
  ok(/play\(m\);/.test(at) && !/Coach\.|return;|await|setTimeout/.test(at), 'attempt() only plays the move');
  ok(!/preMove|preEv|continue_anyway/.test(ui + read('coach/coach.js') + read('coach/coach.css')), 'no pre-move judgement left');
  ok(!/idle\.nudge|afterOpponentMove/.test(ui + read('coach/coach.js')) && !/setInterval/.test(ui.replace(/L\.tick = setInterval/g, '')), 'no idle nudges and no comments on the bot\'s moves left');
  console.log(`\nbot play: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
