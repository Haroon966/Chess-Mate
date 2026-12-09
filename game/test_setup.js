// Position editor logic tests.  Run: node test_setup.js
const S = require('./setup-core.js');
const Chess = require('./engine.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const sq = S.squareIndex;
const pos = (fen) => { const r = S.parseFen(fen); if (!r.ok) throw new Error(r.error + ' ' + fen); return r.pos; };

// ---- squares / names ----
eq(S.squareName(0), 'a8', 'a8'); eq(S.squareName(63), 'h1', 'h1'); eq(sq('e4'), 36, 'e4 index'); eq(sq('z9'), -1, 'bad square');
eq(S.pieceName('wK'), 'white king', 'piece name'); eq(S.pieceName('bN'), 'black knight', 'piece name black');

// ---- FEN round trip ----
eq(S.toFen(pos(S.START_FEN)), S.START_FEN, 'start FEN round trip');
eq(S.toFen(pos('4k3/8/8/8/8/8/8/4K3')), '4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'placement only gets defaults');
eq(S.toFen(pos('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 3 20')), 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 3 20', 'counters kept');
ok(!S.parseFen('').ok, 'empty rejected'); ok(!S.parseFen('8/8/8').ok, 'too few ranks');
ok(/Rank 8/.test(S.parseFen('9/8/8/8/8/8/8/8 w - - 0 1').error || '') || !S.parseFen('9/8/8/8/8/8/8/8').ok, 'digit 9 rejected');
ok(!S.parseFen('rnbqkbnrr/8/8/8/8/8/8/8').ok, 'rank too long'); ok(!S.parseFen('xnbqkbnr/8/8/8/8/8/8/8').ok, 'bad letter');
ok(!S.parseFen('8/8/8/8/8/8/8/8 x').ok, 'bad side'); ok(!S.parseFen('8/8/8/8/8/8/8/8 w KX').ok, 'bad castling');
ok(S.isStandardStart('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 5 9'), 'start ignores counters');
ok(!S.isStandardStart('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'), 'black to move is not the start');

// ---- castling rights follow king + rook placement ----
let p = pos('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1');
eq(S.castleAvail(p.board), { wK: true, wQ: true, bK: true, bQ: true }, 'all four possible');
eq(S.deriveCastle(p.board, { wQ: true }), { wK: true, wQ: false, bK: true, bQ: true }, 'user switched one off');
p.board = S.place(p.board, sq('h1'), null);
eq(S.castleAvail(p.board), { wK: false, wQ: true, bK: true, bQ: true }, 'rook h1 gone: no white O-O');
p.board = S.move(p.board, sq('e8'), sq('d8'));
eq(S.castleAvail(p.board), { wK: false, wQ: true, bK: false, bQ: false }, 'black king moved: no black castling');
p.castle = { wK: true, wQ: true, bK: true, bQ: true };
ok(/ w Q - /.test(S.toFen(p)), 'toFen drops impossible rights: ' + S.toFen(p));

// ---- en passant candidates ----
eq(S.epCandidates(pos('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1').board, 'w').map(S.squareName), ['d6'], 'd7-d5 next to e5 pawn: d6');
eq(S.epCandidates(pos('4k3/8/8/3p4/8/8/8/4K3 w - - 0 1').board, 'w'), [], 'no capturing pawn: none');
eq(S.epCandidates(pos('4k3/3p4/8/3pP3/8/8/8/4K3 w - - 0 1').board, 'w'), [], 'start square occupied: none');
eq(S.epCandidates(pos('4k3/8/8/8/3Pp3/8/8/4K3 b - - 0 1').board, 'b').map(S.squareName), ['d3'], 'black to move: d3');
eq(S.epCandidates(pos('4k3/8/8/2pPp3/8/8/8/4K3 w - - 0 1').board, 'w').map(S.squareName).sort(), ['c6', 'e6'], 'two candidates');
// pinned capturer: the ep capture would expose the king -> not legal with the engine check
const pin = pos('8/8/8/K2pP2r/8/8/8/7k w - - 0 1');
eq(S.epCandidates(pin.board, 'w').map(S.squareName), ['d6'], 'pseudo candidate without engine');
eq(S.epCandidates(pin.board, 'w', Chess), [], 'engine drops the illegal ep capture (horizontal pin)');
p = pos('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'); eq(S.toFen(p), '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'ep kept when valid');
p.turn = 'b'; ok(/ b - - /.test(S.toFen(p)), 'ep dropped when it does not fit the side to move');

// ---- validation: the specific reason ----
const why = (fen) => S.validate(pos(fen)).error || 'ok';
eq(why(S.START_FEN), 'ok', 'start position valid');
eq(why('8/8/8/8/8/8/8/4K3 w - - 0 1'), 'Black has no king.', 'black king missing');
eq(why('4k3/8/8/8/8/8/8/8 w - - 0 1'), 'White has no king.', 'white king missing');
ok(/White has 2 kings/.test(why('4k3/8/8/8/8/8/8/K3K3 w - - 0 1')), 'two white kings');
ok(/pawn cannot stand on the first rank \(a1\)/.test(why('4k3/8/8/8/8/8/8/P3K3 w - - 0 1')), 'pawn on rank 1');
ok(/eighth rank \(h8\)/.test(why('4k2p/8/8/8/8/8/8/4K3 w - - 0 1')), 'pawn on rank 8');
eq(why('8/8/8/8/8/8/3k4/4K3 w - - 0 1'), 'The kings cannot stand next to each other.', 'adjacent kings');
ok(/Black is in check, but it is White's move/.test(why('4k3/8/8/8/8/8/8/4RK2 w - - 0 1')), 'side not to move in check');
eq(why('4k3/8/8/8/8/8/8/4RK2 b - - 0 1'), 'ok', 'side to move in check is fine');
ok(/9 pawns/.test(why('4k3/8/8/8/8/PPPPPPPP/P7/4K3 w - - 0 1')), 'nine pawns');
ok(/extra pieces/.test(why('4k3/8/8/8/8/QQQ5/PPPPPPPP/4K3 w - - 0 1')), 'promotions beyond pawns');
eq(why('4k3/8/8/8/8/QQQ5/PPPPPP2/4K3 w - - 0 1'), 'ok', 'two promoted queens with six pawns left');
ok(/17 pieces/.test(why('4k3/8/8/8/QQQQQQQQ/QQQQQQQQ/8/4K3 w - - 0 1')), 'too many pieces');
// every valid editor FEN must load in the engine and the analysis parser
const A = require('./ana-core.js');
for (const f of [S.START_FEN, '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1']) {
  ok(S.validate(pos(f)).ok && A.parseInput(f).ok && Chess.legal(Chess.fromFEN(f)).length > 0, 'loads in engine + parser: ' + f);
}

// ---- editing ----
let b = pos(S.EMPTY_FEN).board;
b = S.place(b, sq('e1'), 'wK'); eq(b[sq('e1')], 'wK', 'place');
b = S.place(b, sq('e1'), 'wK'); eq(b[sq('e1')], null, 'same piece again removes it');
b = S.place(b, sq('e1'), 'wK'); b = S.place(b, sq('e1'), 'bQ'); eq(b[sq('e1')], 'bQ', 'other piece replaces');
b = S.place(b, sq('e1'), null); eq(b[sq('e1')], null, 'erase');
b = S.place(b, sq('a1'), 'wR'); const b2 = S.move(b, sq('a1'), sq('a4')); ok(b2[sq('a4')] === 'wR' && !b2[sq('a1')] && b[sq('a1')] === 'wR', 'move is pure');
eq(S.move(b, sq('h8'), sq('a4')), b, 'moving an empty square changes nothing');

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
