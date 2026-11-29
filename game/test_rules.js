// Deeper perft + special-rule tests.  Run: node test_rules.js
const Chess = require('./engine.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
const mv = (s, f, t, promo) => Chess.legal(s).find((m) => m.from === sq(f) && m.to === sq(t) && (!promo || m.promo === promo));
const play = (s, ...ms) => ms.reduce((st, x) => { const m = mv(st, x.slice(0, 2), x.slice(2, 4), x[4]); if (!m) throw new Error('illegal ' + x); return Chess.apply(st, m); }, s);
const F = Chess.fromFEN;

// ---- perft (chessprogramming.org) ----
const PERFT = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['pos4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['pos4 mirrored', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467]],
  ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [n, fen, c] of PERFT) c.forEach((v, i) => eq(Chess.perft(F(fen), i + 1), v, `perft ${n} d${i + 1}`));

// ---- castling ----
const cs = (fen) => Chess.legal(F(fen)).filter((m) => m.flag === 'castleK' || m.flag === 'castleQ').map((m) => m.flag).sort();
eq(cs('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), ['castleK', 'castleQ'], 'both castles available');
eq(cs('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1'), [], 'no rights, no castling');
eq(cs('r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1'), ['castleQ'], 'cannot castle through attacked f1');
eq(cs('r3k2r/8/8/8/8/3r4/8/R3K2R w KQkq - 0 1'), ['castleK'], 'cannot castle through attacked d1');
eq(cs('r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1'), [], 'cannot castle out of check');
eq(cs('1r2k2r/8/8/8/8/8/8/R3K2R w KQk - 0 1'), ['castleK', 'castleQ'], 'attacked b1 does not stop O-O-O');
eq(cs('r3k2r/8/8/8/8/8/8/RN2K2R w KQkq - 0 1'), ['castleK'], 'blocked b1 stops O-O-O');
let s = play(F('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), 'e1g1');
eq([s.board[sq('g1')], s.board[sq('f1')], s.board[sq('h1')], s.board[sq('e1')]], ['wK', 'wR', null, null], 'O-O moves rook');
ok(!s.castle.wK && !s.castle.wQ && s.castle.bK && s.castle.bQ, 'white loses rights after castling only');
s = play(F('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'), 'e8c8');
eq([s.board[sq('c8')], s.board[sq('d8')], s.board[sq('a8')]], ['bK', 'bR', null], 'black O-O-O');
s = play(F('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), 'h1h5'); ok(!s.castle.wK && s.castle.wQ, 'rook move drops one right');
s = play(F('r3k2r/8/8/8/8/8/6B1/R3K2R w KQkq - 0 1'), 'g2a8'); ok(!s.castle.bQ && s.castle.bK, 'capturing a rook on its home square drops that right');

// ---- en passant ----
s = play(F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'));
const epm = mv(s, 'd4', 'e3'); ok(epm && epm.flag === 'ep', 'ep capture generated');
s = Chess.apply(s, epm); eq([s.board[sq('e3')], s.board[sq('e4')]], ['bP', null], 'ep removes captured pawn'); eq(s.half, 0, 'ep resets half-move clock');
s = play(Chess.newGame(), 'e2e4'); ok(s.ep === sq('e3'), 'double push sets ep square'); s = play(s, 'g8f6'); ok(s.ep === -1, 'ep expires');
// ep that exposes own king along the rank is illegal
ok(!mv(F('8/8/8/KpP4r/8/8/8/7k w - b6 0 1'), 'c5', 'b6'), 'pinned-along-rank ep capture illegal');
ok(mv(F('8/8/8/KpP5/8/8/8/7k w - b6 0 1'), 'c5', 'b6'), 'same ep legal without the rook');

// ---- promotion ----
let pm = Chess.legal(F('8/P6k/8/8/8/8/8/K7 w - - 0 1')).filter((m) => m.from === sq('a7'));
eq(pm.map((m) => m.promo).sort(), ['B', 'N', 'Q', 'R'], 'four promotions');
s = Chess.apply(F('8/P6k/8/8/8/8/8/K7 w - - 0 1'), pm.find((m) => m.promo === 'N')); eq(s.board[sq('a8')], 'wN', 'underpromotion to knight');
pm = Chess.legal(F('1n5k/P7/8/8/8/8/8/K7 w - - 0 1')).filter((m) => m.from === sq('a7')); eq(pm.length, 8, 'push + capture promotions');
eq(Chess.legal(F('7k/8/8/8/8/8/p7/KR6 b - - 0 1')).filter((m) => m.promo).length, 4, 'black promotion by capture only (a1 blocked)');

// ---- game status ----
eq(Chess.status(F('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), 'stalemate', 'stalemate');
eq(Chess.status(F('R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1')), 'checkmate', 'back-rank mate');
eq(Chess.status(F('4k3/8/8/8/8/8/8/4K2R b - - 0 1')), 'ok', 'plain position ok');
eq(Chess.status(F('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')), 'check', 'check');
eq(Chess.status(F('4k3/8/4K3/8/8/8/8/8 w - - 0 1')), 'insufficient', 'K v K dead');
// fool's mate
s = play(Chess.newGame(), 'f2f3', 'e7e5', 'g2g4', 'd8h4'); eq(Chess.status(s), 'checkmate', "fool's mate");

// ---- half-move clock (50-move rule is enforced by the app from `half`) ----
s = F('4k3/8/8/8/8/8/8/R3K3 w - - 98 80'); s = play(s, 'a1a2'); eq(s.half, 99, 'half 99'); s = play(s, 'e8d8'); eq(s.half, 100, 'half 100 = 50 moves each');
s = play(F('4k3/8/8/8/8/8/p7/R3K3 w - - 40 80'), 'a1a2'); eq(s.half, 0, 'capture resets half');

// ---- threefold repetition via posKey ----
let r = Chess.newGame(); const keys = [Chess.posKey(r)];
for (let i = 0; i < 2; i++) for (const m of ['g1f3', 'g8f6', 'f3g1', 'f6g8']) { r = play(r, m); keys.push(Chess.posKey(r)); }
eq(keys.filter((k) => k === keys[0]).length, 3, 'start position seen 3 times');
// ep square only matters if capture is possible: after 1.e4 (no black pawn next to e4) repeating should not be distinguished
let a = play(Chess.newGame(), 'e2e4', 'g8f6', 'g1f3', 'f6g8', 'f3g1'); // position P (white to move? black) via e3 ep square set at first
let b2 = play(Chess.newGame(), 'g1f3', 'g8f6', 'e2e4', 'f6g8', 'f3g1');
eq(Chess.posKey(a), Chess.posKey(b2), 'ep square without a capturer does not break repetition');
ok(Chess.posKey(F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')) !== Chess.posKey(F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')), 'ep square with a legal capture is distinguished');
ok(Chess.posKey(F('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')) !== Chess.posKey(F('r3k2r/8/8/8/8/8/8/R3K2R w Qkq - 0 1')), 'castling rights are part of the key');

// ---- insufficient material extras ----
ok(!Chess.insufficient(F('8/8/4kn2/8/8/3KB3/8/8 w - - 0 1').board), 'K+B v K+N is not auto-dead');

// ---- FEN round trip over perft positions ----
for (const [, fen] of PERFT) { const st = F(fen); eq(Chess.toFEN(st, 1).split(' ').slice(0, 4).join(' '), fen.split(' ').slice(0, 4).join(' '), 'FEN round trip ' + fen.slice(0, 20)); }

console.log(`rules: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
