// Analysis board helper tests.  Run: node test_analyze.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const Chess = require('./engine.js');
const A = require('./ana-core.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// ---- score formatting, always from White's view ----
eq(A.anaScore({ score: 35, mate: null }, 'w'), '+0.35', 'white +35');
eq(A.anaScore({ score: 35, mate: null }, 'b'), '-0.35', 'black to move +35 is -0.35 for White');
eq(A.anaScore({ score: -120, mate: null }, 'w'), '-1.20', 'white -120');
eq(A.anaScore({ score: -120, mate: null }, 'b'), '+1.20', 'black -120 is +1.20 for White');
eq(A.anaScore({ score: 0, mate: null }, 'w'), '0.00', 'zero');
eq(A.anaScore({ score: 0 }, 'b'), '0.00', 'zero black, no -0.00');
eq(A.anaScore({ mate: 3 }, 'w'), '+M3', 'white mates in 3');
eq(A.anaScore({ mate: 3 }, 'b'), '-M3', 'black mates in 3');
eq(A.anaScore({ mate: -2 }, 'w'), '-M2', 'white is mated in 2');
eq(A.anaScore({ mate: -2 }, 'b'), '+M2', 'black is mated in 2');

// ---- other-side position ----
const fen = (f) => Chess.fromFEN(f);
let o = A.anaOther(Chess.newGame());
ok(o.ok && o.state.turn === 'b' && o.status === 'ok', 'start position flips to black');
ok(o.state.castle.wK && o.state.castle.bQ, 'castling rights kept');
// side to move in check -> cannot flip (the opponent could take the king)
o = A.anaOther(fen('4k3/4R3/8/8/8/8/8/4K3 b - - 0 1'));
ok(!o.ok && o.reason === 'check', 'in check -> skipped');
// en passant square is cleared, half-move reset
const ep = fen('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 3 3');
ok(ep.ep >= 0 && Chess.legal(ep).some((m) => m.flag === 'ep'), 'ep available for the side to move');
o = A.anaOther(ep);
ok(o.ok && o.state.ep === -1 && o.state.half === 0 && o.state.turn === 'b', 'ep cleared, half reset on flip');
ok(!Chess.legal(o.state).some((m) => m.flag === 'ep'), 'no ep capture in flipped position');
ok(ep.ep >= 0, 'original state not mutated');
// stalemate and checkmate after the flip
o = A.anaOther(fen('k7/2Q5/1K6/8/8/8/8/8 w - - 0 1'));
eq(o.ok && o.status, 'stalemate', 'flipped position is stalemate');
o = A.anaOther(fen('7k/8/6K1/8/8/8/8/R7 w - - 0 1'));
eq(o.ok && o.status, 'ok', 'flipped position with moves is ok');
o = A.anaOther(fen('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'));
eq(o.ok && o.status, 'ok', 'black to move, not mated');
o = A.anaOther(fen('R5k1/5ppp/8/8/8/8/8/4K3 w - - 0 1'));
eq(o.ok && o.status, 'checkmate', 'flipped position is checkmate (back rank, black to move)');
ok(!A.anaOther({ board: Array(64).fill(null), turn: 'w', castle: {}, ep: -1 }).ok, 'missing kings are invalid');


// ---- strength presets ----
eq(A.levelParams('fast').depth < A.levelParams('deep').depth && A.levelParams('fast').time < A.levelParams('deep').time, true, 'fast < deep');
eq(A.levelParams('bogus'), A.LEVELS.normal, 'unknown level falls back to normal');
eq(A.levelParams(undefined).depth, 12, 'default depth unchanged');

// ---- FEN / PGN input validation ----
let pi = A.parseInput('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
ok(pi.ok && pi.kind === 'fen' && pi.game.moves.length === 0, 'start FEN accepted as fen');
pi = A.parseInput('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
ok(pi.ok && pi.kind === 'pgn' && pi.game.moves.length === 6, 'plain movetext accepted as pgn');
pi = A.parseInput('[Event "x"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 *');
ok(pi.ok && pi.kind === 'pgn' && pi.game.moves.length === 1, 'pgn with FEN tag');
ok(!A.parseInput('').ok && !A.parseInput('   ').ok && !A.parseInput(null).ok, 'empty input rejected');
ok(!A.parseInput('hello world').ok, 'garbage rejected');
pi = A.parseInput('1. e4 e5 2. Qxx9 *'); ok(!pi.ok || !!pi.warn, 'bad move reported');
pi = A.parseInput('1. e4 e5 2. Nf3 Zz9'); ok(pi.ok && /Cannot read move/.test(pi.warn) && pi.game.moves.length === 3, 'bad tail keeps moves with a warning');
ok(!A.parseInput('1. Zz9').ok, 'bad first move rejected');
ok(!A.parseInput('8/8/8/8/8/8/8/8 w - - 0 1').ok, 'no kings rejected');
pi = A.parseInput('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1'); ok(!pi.ok && /Illegal/.test(pi.error), 'side not to move in check rejected');
ok(!A.parseInput('x'.repeat(400000)).ok, 'oversized input rejected');
ok(!A.parseInput('rnbqkbnr/ppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').ok, 'malformed FEN rows rejected');

// ---- handoff (query string) parsing ----
eq(A.parseHandoff(''), null, 'no handoff'); eq(A.parseHandoff('?x=1'), null, 'unrelated params');
eq(A.parseHandoff('?hist=abc123'), { kind: 'hist', text: 'abc123' }, 'hist id');
eq(A.parseHandoff('?fen=' + encodeURIComponent('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')), { kind: 'fen', text: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' }, 'fen param (%20)');
eq(A.parseHandoff('?fen=4k3/8/8/8/8/8/4P3/4K3+w+-+-+0+1').text, '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'fen param with + as space');
eq(A.parseHandoff('?pgn=' + encodeURIComponent('1. e4 e5')), { kind: 'pgn', text: '1. e4 e5' }, 'pgn param');
eq(A.parseHandoff('?hist=a&pgn=b').kind, 'hist', 'hist wins over pgn');
eq(A.parseHandoff('?pgn=%20%20'), null, 'blank value ignored');

// ---- engine lines -> display rows ----
(function () {
  const st = Chess.newGame(), L = Chess.legal(st), mv = (f, t) => L.find((m) => m.from === f && m.to === t);
  const e4 = mv(PGNsq('e2'), PGNsq('e4')), d4 = mv(PGNsq('d2'), PGNsq('d4')), nf3 = mv(PGNsq('g1'), PGNsq('f3'));
  const rows = A.fmtLines(st, [{ move: e4, score: 30, mate: null, pv: [e4] }, { move: d4, score: 25, pv: [d4] }, { move: nf3, score: -10, mate: null, pv: [nf3] }, { move: e4, score: 0, pv: [e4] }], 3);
  eq(rows.map((r) => r.san), ['e4', 'd4', 'Nf3'], 'top 3 lines as SAN, capped at 3');
  eq(rows.map((r) => r.score), ['+0.30', '+0.25', '-0.10'], 'line scores');
  ok(rows[0].move.from === e4.from && rows[0].move.to === e4.to, 'row carries the move');
  // pv playout in SAN, black to move scores flipped to White's view
  const after = Chess.apply(st, e4), bl = Chess.legal(after), e5 = bl.find((m) => m.from === PGNsq('e7') && m.to === PGNsq('e5'));
  const r2 = A.fmtLines(after, [{ move: e5, score: 20, pv: [e5, nf3.from === undefined ? e5 : Chess.legal(Chess.apply(after, e5)).find((m) => m.from === PGNsq('g1') && m.to === PGNsq('f3'))] }], 1);
  eq(r2[0].line, ['e5', 'Nf3'], 'pv played out in SAN'); eq(r2[0].score, '-0.20', 'black-to-move score from White view');
  eq(A.fmtLines(st, [], 3), [], 'no alts -> no rows'); eq(A.fmtLines(st, null, 3), [], 'null alts');
  eq(A.fmtLines(st, [{ move: { from: 0, to: 1 }, score: 0 }], 3), [], 'illegal move dropped');
  eq(A.pvSans(st, [e4, { from: 0, to: 1 }], 4), ['e4'], 'pv stops at first illegal move');
  eq(A.whiteEval({ score: 50, mate: null }, 'b'), { cp: -50, mate: null }, 'whiteEval flips for black');
  eq(A.whiteEval({ score: 9000 }, 'w').cp, 1500, 'whiteEval clamps');
  const me = A.whiteEval({ mate: 2 }, 'b'); ok(me.mate === -2 && me.cp < 0, 'whiteEval mate for black is negative for white');
  function PGNsq(n) { return 'abcdefgh'.indexOf(n[0]) + 8 * (8 - +n[1]); }
})();

// ---- storage isolation ----
eq(A.anaKey(true), 'chessAnaV1', 'analysis key'); eq(A.anaKey(false), 'chessGameV1', 'game key');
ok(A.anaKey(true) !== A.anaKey(false), 'keys differ');
// run the real app.js save/restore functions against a fake DOM and an in-memory Store
(function () {
  const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const grab = (name) => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
  const mem = {};
  const Store = { getJSON: (k, def) => (k in mem ? JSON.parse(mem[k]) : def), setJSON: (k, v) => { mem[k] = JSON.stringify(v); } };
  const ctx = { Chess, AnaCore: A, Store, BOTS: [{ id: 'b1', elo: 500 }], tcOf: () => null, $: () => ({ value: '' }), console };
  vm.createContext(ctx);
  vm.runInContext(`
    let positions, moves = [], sans = [], evals = [0], view = 0, flipped = false, noSave = false, retry = null, reviewRec = null, review = null, premove = null, selected, legalNow, over, thinking, result = null, clk = null;
    let cfg = {}, gameId = 'g1', startFen = 'x', hiddenAt = 0, gFlags = {}, rated = null; // gFlags, rated: rating.js state in app.js
    const lesson = () => false, reviewPack = () => undefined, remain = () => 0, initClock = () => {}, last = () => positions[positions.length - 1], newId = () => 'nid';
    const levelOf = () => 1, san = () => 'x', restoreReview = () => {}; let clkSnap = [];
    ${grab('saveGame')}\n${grab('restoreGame')}
    this.api = { saveGame, restoreGame, set: (o) => { cfg = o.cfg; gameId = o.id; startFen = o.fen; positions = [Chess.fromFEN(o.fen)]; }, get cfg() { return cfg; } };
  `, ctx);
  const api = ctx.api, F = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
  api.set({ cfg: { mode: 'two', bot: null, color: 'w', tc: null, human: null, ana: false }, id: 'real', fen: F }); api.saveGame();
  const before = mem.chessGameV1;
  ok(!!before && !mem.chessAnaV1, 'real game saved under chessGameV1 only');
  // open the analysis board: it must not see or touch the real game
  ok(api.restoreGame(true) === false, 'analysis does not resume the real game');
  api.set({ cfg: { mode: 'two', bot: null, color: 'w', tc: null, human: null, ana: true }, id: 'ana1', fen: F }); api.saveGame();
  ok(mem.chessGameV1 === before, 'saving an analysis game leaves chessGameV1 byte-identical');
  ok(JSON.parse(mem.chessAnaV1).id === 'ana1', 'analysis saved under chessAnaV1');
  ok(api.restoreGame(true) === true && api.cfg.ana === true, 'analysis resumes its own save');
  ok(api.restoreGame(false) === true && api.cfg.ana === false && api.cfg.mode === 'two', 'normal resume gets the real game back');
  ok(vm.runInContext("gFlags = { tb:true }; api.set({ cfg:{ mode:'two', bot:null, color:'w', tc:null, human:null, ana:false }, id:'real', fen:'" + F + "' }); saveGame(); gFlags = {}; restoreGame(false) && gFlags.tb === true", ctx), 'takeback flag (rating.js) survives save + resume');
  // a stray analysis save under the real key (older build) is never resumed as a real game
  mem.chessGameV1 = JSON.stringify(Object.assign(JSON.parse(before), { ana: true }));
  ok(api.restoreGame(false) === false, 'ana-flagged save under the game key is ignored');
})();
// source-level guards
const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), pages = fs.readFileSync(path.join(__dirname, 'pages.js'), 'utf8');
ok(/act: 'board', href: 'analyze.html\?hist=/.test(pages), 'history items link to analyze.html?hist= (row "…" sheet: Open on the analysis board)');
ok(/multipv:n/.test(app) && /parseHandoff/.test(app), 'app uses multipv and the handoff parser');
ok(/function archiveGame\(\)[^]*?cfg\.ana/.test(app), 'archiveGame skips analysis games');
ok(/savedGame = .*!d\.ana/.test(pages), 'Home resume ignores analysis saves');
ok(!/killWorker\(\)/.test(app.slice(app.indexOf('function analyze()'), app.indexOf('function takeback()'))), 'analyze() does not kill the worker');

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
