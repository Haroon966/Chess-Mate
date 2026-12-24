#!/usr/bin/env node
/* Playing against bots: every legal move is played at once on every coach level, the coach speaks about it afterwards, greetings are text only.
   Runs the actual click() / attempt() / askPromo() from app.js, engine.js, coach.js and coach-ui.js in a vm with a fake DOM and fake Audio.
   Run: node coach/test_bot_play.js   (drag and keyboard end in the same click(); the browser check is scripts/test-bot-play.js) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const GAME = path.join(__dirname, '..'), read = (p) => fs.readFileSync(path.join(GAME, p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : x); } };
const app = read('app.js');
const fn = (name) => { const i = app.indexOf('\nfunction ' + name + '('); if (i < 0) throw new Error('app.js has no ' + name + '()'); const one = app.slice(i + 1, app.indexOf('\n', i + 1)); return /\}\s*$/.test(one) ? one : app.slice(i + 1, app.indexOf('\n}\n', i) + 2); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (f()) return true; return !!f(); }; // last look: a search that blocks this thread can outlast ms

function el() {
  const cls = new Set(), e = { style: {}, dataset: {}, innerHTML: '', value: '3', children: [], className: '',
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; on ? cls.add(c) : cls.delete(c); return on; } },
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { return c; }, setAttribute() {}, addEventListener() {}, focus() {}, querySelector: () => null, querySelectorAll: () => [], remove() {} };
  e.parentNode = { insertBefore() {} }; return e;
}
async function env(level) {
  const ids = {}, played = [], log = [];
  const doc = { body: Object.assign(el(), { dataset: { page: 'game' } }), documentElement: el(), getElementById: (id) => (ids[id] = ids[id] || el()), createElement: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => true };
  const ls = { chessCoach: JSON.stringify({ setup: true, level, coach: 'ayesha', voice: 'en', cap: 'en', volume: 1, muted: false }) };
  const sb = { console, document: doc, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, performance, navigator: {}, location: { protocol: 'http:', search: '' }, URLSearchParams, addEventListener() {}, played, log,
    localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
    Audio: class { constructor(u) { this.src = u || ''; } play() { played.push(this.src.replace(/^.*\/|\.mp3$/g, '')); this.t = setTimeout(() => this.onended && this.onended(), 15); return Promise.resolve(); } pause() { clearTimeout(this.t); } },
    fetch: async (u) => ({ ok: true, json: async () => JSON.parse(read(u)) }) };
  sb.window = sb; const ctx = vm.createContext(sb), run = (c, f) => vm.runInContext(c, ctx, { filename: f || 'host' });
  run(read('engine.js'), 'engine.js'); run(read('coach/coach.js'), 'coach.js');
  run(`var positions=[Chess.newGame()], moves=[], sans=[], evals=[0], view=0, selected=-1, legalNow=Chess.legal(positions[0]), flipped=false, over=false, thinking=false, retry=null, noMoveSq=-1, me='w', botAsked=0;
    var SET={autoq:false}, COLOR={w:'white',b:'black'}, NAME={Q:'queen',R:'rook',B:'bishop',N:'knight'}, PROMO_NAME={}, promoReturn=null;
    var $=(id)=>document.getElementById(id), cur=()=>positions[view], last=()=>positions[positions.length-1], atLatest=()=>view===positions.length-1;
    var mode=()=>'bot', humanColor=()=>me, botColor=()=>me==='w'?'b':'w', exCan=()=>false, premoveMode=()=>false, lesson=()=>false, trapTab=()=>{};
    function render(){} function sfx(){} function cancelBot(){ thinking=false; log.push('cancelBot'); } function maybeBot(){ if(!over && last().turn===botColor()){ thinking=true; botAsked=performance.now(); log.push('bot'); } }
    function sqName(i){ return 'abcdefgh'[i&7]+(8-(i>>3)); } function san(m){ return sqName(m.from)+sqName(m.to); } function toast(){}
    function play(m){ const before=cur(), next=Chess.apply(before,m), st=Chess.status(next); positions.push(next); moves.push(m); sans.push(san(m)); view=positions.length-1; selected=-1; legalNow=Chess.legal(next); thinking=false;
      over=st==='checkmate'||st==='stalemate'||st==='insufficient'; log.push('play'); CoachUI.onMove(before,m,next); if(!over) maybeBot(); }
    function takeback(){ if(thinking||!moves.length) return; const n=last().turn===humanColor()&&moves.length>1?2:1; for(let i=0;i<n;i++){ positions.pop(); moves.pop(); sans.pop(); } view=positions.length-1; over=false; legalNow=Chess.legal(cur()); log.push('takeback'); CoachUI.onTakeback(); }
    function setup(fen){ CoachUI.beforeNewGame(); positions=[fen?Chess.fromFEN(fen):Chess.newGame()]; moves=[]; sans=[]; view=0; selected=-1; over=false; thinking=false; me=positions[0].turn; legalNow=Chess.legal(positions[0]); log.length=0; CoachUI.onNewGame(); }`);
  for (const f of ['attempt', 'click', 'askPromo']) run(fn(f), 'app.js');
  run(read('coach/coach-ui.js'), 'coach-ui.js');
  // the search verdict is slow here on purpose: nothing about the move may wait for it
  const E = { run, played, log, ids, ui: sb.CoachUI, delay: 0 };
  sb.Coach.setAnalyzer(async (s, o) => { await sleep(E.delay); const r = sb.Chess.rankMoves(s, 2); return r.length ? { score: r[0].score, move: r[0].move, depth: 2, mate: null, alts: r.slice(0, o.multipv).map((x) => ({ move: x.move, score: x.score, mate: null })) } : null; });
  await sb.CoachUI.init(); E.st = () => sb.CoachUI._state(); E.sb = sb; E.ev = () => E.st().ST.ev;
  return E;
}
const sq = (n) => (8 - +n[1]) * 8 + n.charCodeAt(0) - 97;
const QB = 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2';   // 2.Qg4?? hangs the queen to the c8 bishop
const FENS = { start: undefined, 'queen can be hung': QB, 'stalemate trap': 'k7/8/1K6/8/8/8/2Q5/8 w - - 0 1', 'walks into mate': 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
  'mate in one to miss': '6k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1', promotion: '1n2k3/P7/8/8/8/8/6P1/4K3 w - - 0 1', 'in check': 'rnb1kbnr/pppp1ppp/8/4p3/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 0 3', 'castling, black': 'r3k2r/pppq1ppp/8/8/8/8/PPPQ1PPP/R3K2R b KQkq - 0 1' };

(async () => {
  for (const level of ['learn', 'friendly', 'serious']) {
    let E = await env(level); const T = level + ': ';
    // ---- greetings: text only, on the first visit / coming back (init) and on a new game
    ok(E.ev() && /^session\.welcome/.test(E.ev().id) && E.ev().caption.en.length > 10, T + 'welcome text in the bubble'); await sleep(60);
    ok(!E.played.length, T + 'welcome is not spoken', E.played.join());
    E.run('setup()'); ok(E.ev().id === 'session.new_game' && E.ev().speak.some((c) => c.startsWith('session.level.')), T + 'new game text, with the level line'); await sleep(60);
    ok(!E.played.length, T + 'new game is not spoken', E.played.join());
    E.ids.cbReplay.onclick(); await until(() => E.played.length >= E.ev().speak.length, 1000);
    ok(E.played.length === E.ev().speak.length && E.played[0].startsWith('session.new_game'), T + 'the replay button speaks the greeting', E.played.join());

    // ---- every legal move of every position goes on the board inside the same tap, without a question
    let n = 0; E.run('Coach.prefetch=()=>null; Coach.afterMoveDeep=()=>new Promise(()=>{})'); // a verdict that never comes must not matter
    for (const [name, fen] of Object.entries(FENS)) {
      const all = (E.sb.__f = fen, E.run('setup(__f)'), E.run('legalNow.slice()'));
      for (const m of all) {
        E.sb.__m = m; E.run('setup(__f)'); const before = E.ev();
        E.run('click(__m.from); click(__m.to)');
        if (m.promo) { const c = E.ids.promoChoices.children; c.find((x) => x.src.includes('_' + { Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' }[m.promo])).onclick(); E.ids.promoChoices.children = []; }
        const done = E.run('moves.length===1 && moves[0].from===__m.from && moves[0].to===__m.to && (moves[0].promo||null)===(__m.promo||null)'); n++;
        if (!done || (!E.run('over') && (!E.log.includes('bot') || (!m.promo && E.ev() !== before)))) ok(false, T + name + ' ' + E.run('san(__m)') + (m.promo || '') + ' played at once, message later');
      }
    }
    ok(n > 150, T + n + ' legal moves tried');

    // ---- the message about a blunder: after the move and never in the bot's way
    E = await env(level); E.delay = 80; E.sb.__f = QB; E.run('setup(__f)'); await sleep(20); E.played.length = 0; const greet = E.ev();
    E.run(`click(${sq('d1')}); click(${sq('g4')})`);
    ok(E.log.join() === 'play,bot' && E.ev() === greet, T + 'queen blunder: on the board and the bot is thinking before anything is said', E.log.join());
    if (level === 'serious') { await sleep(600); ok(E.ev() === greet && !E.played.length, T + 'no comments on moves at this level'); continue; }
    ok(await until(() => E.ev().id === 'move.blunder'), T + 'blunder message follows', E.ev().id);
    ok(E.ev().offers.includes('takeback') && !E.ev().offers.some((o) => /retry|continue/.test(o)), T + 'take back is offered, nothing to confirm');
    await sleep(5); ok(E.played.some((c) => c.startsWith('move.blunder')), T + 'the blunder line is still spoken');
    const reply = `play(legalNow.find((m)=>m.from===${sq('c8')}&&m.to===${sq('g4')}))`;
    const first = E.ev().caption.en; E.run(reply);
    ok(E.ev().caption.en.startsWith(first) && E.ev().caption.en.length > first.length && E.ev().offers.includes('takeback'), T + 'the bot\'s reply is added, the message and Take back stay', E.ev().caption.en);
    ok(await until(() => E.played.some((c) => c.startsWith('opp.'))), T + 'the comment on the reply is spoken after it', E.played.join());
    E.sb.__o = { dataset: { offer: 'takeback' } }; E.ids.coachBox.querySelectorAll = (s) => (s === '[data-offer]' ? [E.sb.__o] : []);
    const offer = () => { E.ids.cbHist.onclick(); E.sb.__o.onclick(); }; // redraw the bubble, then tap Take back
    offer(); ok(E.run('moves.length') === 0 && E.ev().id === 'undo.done', T + 'Take back undoes both moves');
    // the bot answers first: the message still appears, together with the comment on the reply
    E.run('Coach.setAnalyzer(async()=>{ await new Promise((r)=>setTimeout(r,80)); return null; })'); E.run(`setup(__f); click(${sq('d1')}); click(${sq('g4')})`); E.run(reply);
    ok(await until(() => /^move\./.test(E.ev().id)) && E.ev().offers.includes('takeback'), T + 'message shown although the bot replied first', E.ev().id);
    // take back while the bot is still thinking
    E.run(`setup(__f); click(${sq('d1')}); click(${sq('g4')})`); await until(() => /^move\./.test(E.ev().id)); offer();
    ok(E.run('moves.length') === 0, T + 'Take back works while the bot is thinking');
  }
  // ---- no path that could hold a move back is left in the code
  const ui = read('coach/coach-ui.js'), at = ui.slice(ui.indexOf('function attempt(m)'), ui.indexOf('function onMove('));
  ok(/play\(m\);/.test(at) && !/Coach\.|return;|await|setTimeout/.test(at), 'attempt() only plays the move');
  ok(!/preMove|preEv|continue_anyway/.test(ui + read('coach/coach.js') + read('coach/coach.css')), 'no pre-move judgement left');
  console.log(`\nbot play: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
