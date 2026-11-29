// sf-engine tests (no real Stockfish): UCI parsing, score normalisation, result building, session protocol with a fake Worker, fallback.
// Run: node test_sf_engine.js
const Chess = require('./engine.js'), Sf = require('./sf-engine.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const sqn = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);

// --- parsing
let i = Sf.parseInfo('info depth 14 seldepth 20 multipv 2 score cp -35 nodes 1000 nps 5000 time 12 pv e7e5 g1f3 b8c6');
ok(i && i.depth === 14 && i.multipv === 2 && i.kind === 'cp' && i.value === -35 && i.pv.join(' ') === 'e7e5 g1f3 b8c6', 'parse cp info');
i = Sf.parseInfo('info depth 3 score mate 2 pv a1a8'); ok(i && i.kind === 'mate' && i.value === 2 && i.multipv === 1, 'parse mate info');
i = Sf.parseInfo('info depth 9 score cp 40 lowerbound pv e2e4'); ok(i && i.bound === 'lowerbound', 'bound flagged');
ok(Sf.parseInfo('info string NNUE evaluation using nn.bin') === null, 'info string ignored');
ok(Sf.parseInfo('info depth 5 currmove e2e4 currmovenumber 1') === null, 'currmove ignored');
ok(Sf.parseInfo('readyok') === null && Sf.parseInfo(null) === null, 'non-info');
ok(Sf.parseBest('bestmove e2e4 ponder e7e5') === 'e2e4' && Sf.parseBest('bestmove (none)') === '(none)' && Sf.parseBest('uciok') === null, 'bestmove');

// --- score normalisation (bot.js convention)
let s = Sf.scoreOf('mate', 1); ok(s.mate === 1 && s.score === Sf.MATE - 1, 'mate 1 -> ' + s.score);
s = Sf.scoreOf('mate', 3); ok(s.mate === 3 && s.score === Sf.MATE - 5, 'mate 3');
s = Sf.scoreOf('mate', -2); ok(s.mate === -2 && s.score === -(Sf.MATE - 3), 'mate -2');
s = Sf.scoreOf('mate', 0); ok(s.mate === 0 && s.score === -Sf.MATE, 'mate 0');
s = Sf.scoreOf('cp', 57.4); ok(s.mate === null && s.score === 57, 'cp');

// --- uci -> move with flags, fen
const start = Chess.newGame();
let m = Sf.uciToMove('e2e4', start); ok(m && m.from === sqn('e2') && m.to === sqn('e4') && m.flag === 'double', 'e2e4 flag double');
ok(Sf.uciToMove('e2e5', start) === null && Sf.uciToMove('(none)', start) === null && Sf.uciToMove('', start) === null, 'illegal/none -> null');
const castle = Chess.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
m = Sf.uciToMove('e1g1', castle); ok(m && m.flag === 'castleK', 'castling e1g1');
const promo = Chess.fromFEN('8/P6k/8/8/8/8/8/K7 w - - 0 1');
m = Sf.uciToMove('a7a8q', promo); ok(m && m.promo === 'Q', 'promotion q -> Q');
ok(Sf.stateFen(start) === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'fen');

// --- buildResult
const m1 = Chess.fromFEN('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
let r = Sf.buildResult(m1, { 1: { depth: 12, kind: 'mate', value: 1, pv: ['a1a8'] }, 2: { depth: 12, kind: 'cp', value: 900, pv: ['g1f1', 'g8f8'] } }, 'a1a8');
ok(r.mate === 1 && r.score > 98000 && r.move.from === sqn('a1') && r.alts.length === 2 && r.alts[0].move === r.move && r.alts[1].mate === null && r.depth === 12 && r.engine === 'stockfish', 'build mate in 1');
r = Sf.buildResult(m1, { 1: { depth: 5, kind: 'cp', value: 10, pv: ['g1f1'] }, 2: { depth: 5, kind: 'mate', value: 1, pv: ['a1a8'] } }, 'a1a8');
ok(r.move.to === sqn('a8') && r.alts[0].move === r.move, 'bestmove put first');
r = Sf.buildResult(start, { 1: { depth: 8, kind: 'cp', value: 20, pv: ['e2e4', 'e7e5', 'zz99'] } }, 'e2e4');
ok(r.pv.length === 2, 'illegal pv tail cut');
r = Sf.buildResult(start, {}, 'd2d4'); ok(r.move && r.alts.length === 1, 'no info lines: bestmove only');
r = Sf.buildResult(start, {}, null); ok(r.move === null && r.alts.length === 0, 'empty');
// black to move: scores stay side-to-move view
const bl = Chess.fromFEN('7k/5K2/8/8/8/8/8/6R1 b - - 0 1');
r = Sf.buildResult(bl, { 1: { depth: 5, kind: 'mate', value: -1, pv: ['h8h7'] } }, 'h8h7'); ok(r.mate === -1 && r.score < -98000, 'being mated = negative STM');

// --- terminal positions answered without the engine
let t = Sf.terminal(Chess.fromFEN('R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1')); ok(t && t.mate === 0 && t.score === -Sf.MATE && t.move === null, 'checkmated');
t = Sf.terminal(Chess.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')); ok(t && t.score === 0 && t.mate === null, 'stalemate');
ok(Sf.terminal(start) === null, 'start not terminal');

// --- node has no Worker/location: disabled -> evaluate null, run() uses the built-in pool
(async () => {
  ok(Sf.enabled() === false && Sf.status() === 'builtin', 'disabled outside a browser');
  ok((await Sf.evaluate(start, { depth: 4, time: 100 })) === null, 'evaluate -> null when unavailable');
  ok((await Sf.evaluate(Chess.fromFEN('R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1'), {})).mate === 0, 'terminal still answered');
  ok((await Sf.ask({ type: 'deep', state: start })) === null, 'ask -> null (use built-in)');
  const pr = Sf.run({ states: [start, m1], time: 300, depth: 3, multipv: 1 });
  const out = await pr.promise; ok(Array.isArray(out) && out.length === 2 && out[1].mate === 1, 'run falls back to ReviewPool (built-in engine)');

  // --- fake worker speaking UCI
  const sent = [];
  class FakeSF {
    constructor(url) { this.url = url; FakeSF.last = this; setTimeout(() => { if (FakeSF.broken) this.onerror && this.onerror({ message: 'boom' }); }, 5); }
    postMessage(c) { if (FakeSF.broken) return;
      sent.push(c); const say = (l) => setTimeout(() => this.onmessage({ data: l }), 1);
      if (c === 'uci') say('uciok'); else if (c === 'isready') say('readyok');
      else if (c.indexOf('go ') === 0) {
        const fen = this.fen; this.go = c;
        if (fen.indexOf('6k1/5ppp') === 0) { say('info depth 1 score cp 100 pv g1f1'); say('info depth 6 multipv 1 score mate 1 nodes 5 pv a1a8'); say('info depth 6 multipv 2 score cp 800 pv g1f1 g8f8'); say('bestmove a1a8'); }
        else { say('info depth 14 multipv 1 score cp 30 pv e2e4 e7e5'); say('bestmove e2e4'); }
      } else if (c.indexOf('position fen ') === 0) this.fen = c.slice(13);
    }
    terminate() { this.dead = true; }
  }
  globalThis.Worker = FakeSF; globalThis.location = { protocol: 'https:', href: 'https://x.github.io/chess/analyze.html' };
  ok(Sf.enabled() === true && Sf.status() === 'loading', 'enabled with a Worker on https: loading');
  r = await Sf.evaluate(m1, { depth: 14, time: 500, multipv: 2 });
  ok(r && r.mate === 1 && r.move.to === sqn('a8') && r.alts.length === 2 && r.depth === 6, 'fake SF: mate in 1 result');
  ok(sent.includes('setoption name MultiPV value 2') && sent.some((c) => c === 'go depth 14 movetime 500') && sent.includes('ucinewgame'), 'UCI commands sent: ' + sent.join(' | '));
  ok(FakeSF.last.url === 'https://x.github.io/chess/sf/stockfish-19-lite-single.js', 'worker url relative to page: ' + FakeSF.last.url);
  ok(Sf.status() === 'stockfish', 'status stockfish after boot');
  const d = await Sf.ask({ type: 'deep', state: start, depth: 12, time: 1000, multipv: 3 });
  ok(d && d.deep && d.deep.move.flag === 'double' && sent.includes('go depth 14 movetime 1000'), 'ask maps built-in depth 12 -> 14');
  const pr2 = Sf.run({ states: [start, m1, start], depth: 10, time: 200, multipv: 1, workers: 2 }); const out2 = await pr2.promise;
  ok(Array.isArray(out2) && out2.length === 3 && out2[1].mate === 1 && out2[0].engine === 'stockfish', 'run via Stockfish lanes');
  // --- broken worker -> fallback
  Sf._test.reset(); FakeSF.broken = true;
  ok((await Sf.evaluate(start, { depth: 4, time: 100 })) === null && Sf.status() === 'builtin' && /boom/.test(Sf.failReason()), 'worker error at boot -> null + builtin');
  Sf._test.reset(); FakeSF.broken = false;
  const pool0 = Sf._test; ok(typeof pool0.fail === 'function', 'test hooks');
  Sf._test.fail('forced'); ok(Sf.enabled() === false && Sf.status() === 'builtin' && Sf.failReason() === 'forced', 'fail() disables Stockfish');
  ok((await Sf.evaluate(start, {})) === null, 'after failure evaluate -> null');
  console.log(`sf-engine tests: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
