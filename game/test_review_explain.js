// ReviewExplain tests: every reason must be one that the position and the line prove.  Run: node test_review_explain.js
const Chess = require('./engine.js'), PGN = require('./pgn.js'), X = require('./review-explain.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n   got  ${JSON.stringify(a)}\n   want ${JSON.stringify(b)}`);
const strip = (s) => s.replace(/[+#]/g, '');
const line = (s, sans) => { const out = []; for (const t of sans ? sans.split(' ') : []) { const m = Chess.legal(s).find((x) => strip(PGN.sanFull(x, s)) === strip(t)); if (!m) throw new Error('illegal ' + t); out.push(m); s = Chess.apply(s, m); } return out; };
// fen, played move, engine line for the better move, engine line after the played move, scores (side to move view)
function run(fen, played, best, reply, o) {
  o = o || {};
  const s = Chess.fromFEN(fen), m = line(s, played)[0], a = Chess.apply(s, m), g = line(s, best), b = line(a, reply);
  return X.explain({ states: [s, a], mv: [m], k: 0, lang: o.lang, Chess, sanFull: PGN.sanFull,
    res: [{ move: g[0], pv: g, score: o.s0, mate: o.m0 == null ? null : o.m0 }, { move: b[0] || null, pv: b, score: o.s1, mate: o.m1 == null ? null : o.m1 }] });
}

// ---- material: taken, unguarded, traded badly
let e = run('4k3/8/8/3p4/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'Kd8');
eq(e.kind, 'none', 'nothing lost, no reason invented');
eq(e.why, 'After Ne5, the best reply for Black is Kd8.', 'honest fallback names the reply and the line');
e = run('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'dxe5 Ke2');
eq(e.text, 'Ne5 puts the knight on a square where nothing protects it, and dxe5 wins it. Nd4 avoids that loss.', 'moved to an unprotected square');
eq([e.from, e.lineText], ['after', '1...dxe5'], 'the punishing line stops when the point is made');
e = run('4k3/8/3p4/8/8/5N2/3P4/4K3 w - - 0 1', 'd4', 'Nd4 Ke7', 'Kd8');
ok(!/wins|loses|lost/.test(e.why), 'no loss claimed without one');
e = run('4k3/8/3p4/8/3P4/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd2 Ke7', 'dxe5 dxe5');
eq(e.why, 'Ne5 puts the knight where a pawn can take it: dxe5 wins a knight for a pawn.', 'protected, but taken by a cheaper man');
e = run('4k3/3p4/2p5/8/8/8/6B1/4K3 w - - 0 1', 'Bxc6', 'Bf3 Ke7', 'dxc6');
eq(e.why, 'Bxc6 takes the pawn on c6, but dxc6 takes back and White has lost a bishop for a pawn.', 'bad capture');
e = run('4k3/8/8/3n4/8/2N5/8/3QK3 b - - 0 1', 'Kf8', 'Nxc3 Qc1', 'Qxd5');
eq(e.why, 'The knight on d5 was already under attack and Kf8 does nothing about it: Qxd5 wins it.', 'left hanging');
eq(e.better, 'Nxc3 takes the knight on c3, which nothing protects.', 'the better move takes a free piece');
e = run('4k3/8/8/2q4n/8/8/4B3/4K3 b - - 0 1', 'Qb6', 'Ng3 Bd3', 'Bxh5+ Kf8');
eq(e.why, 'Qb6 takes the queen away from protecting the knight on h5, so Bxh5+ wins it.', 'guard moved away');
eq(e.better, 'Ng3 avoids that loss.', 'the better move does not lose it');
// the same piece is lost in both lines: it is not the reason
e = run('4k3/8/8/3n4/8/8/8/3QK3 b - - 0 1', 'Kf8', 'Ke7 Qxd5', 'Qxd5');
eq(e.kind, 'none', 'a loss that the better line has too is not given as the reason');
// a line that stops in the middle of an exchange proves nothing
e = run('4k3/2p5/3p4/8/3P4/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd2 Ke7', 'dxe5');
eq(e.kind, 'none', 'capture still pending at the end of the line: no material claim');

// ---- tactics
e = run('r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1', 'h6', 'Kd8 Kd2', 'Nc7+ Kd7 Nxa8');
eq([e.kind, e.why], ['fork', 'After h6, Nc7+ is a fork: it attacks the king and the rook on a8 at once and wins a rook.'], 'fork');
eq(e.sans, ['Nc7+', 'Kd7', 'Nxa8'], 'line to play on the board');
e = run('4k3/7p/8/4q3/8/8/8/R4K2 b - - 0 1', 'h6', 'Qf5+ Kg2', 'Re1 Qxe1+ Kxe1');
eq([e.kind, e.why], ['pin', 'After h6, Re1 pins the queen on e5 to the king and wins a queen for a rook.'], 'pin');
e = run('4q3/7p/8/4k3/8/8/5K2/R7 b - - 0 1', 'h6', 'Kd6 Ra7', 'Re1+ Kd6 Rxe8');
eq([e.kind, e.why], ['skewer', 'After h6, Re1+ is a skewer: it attacks the king on e5 with the queen on e8 behind it and wins a queen.'], 'skewer');
e = run('r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1', 'h6', 'Kd8 Kd2', 'Nc7+ Kd7 Kd2 Kxc7');
ok(e.kind !== 'fork', 'a fork that wins nothing in the line is not called one');
e = run('r3k3/7p/8/1N6/8/8/8/4K3 w - - 0 1', 'Kd2', 'Nc7+ Kd7 Nxa8', 'Kd8');
eq(e.text, 'Kd2 misses a chance to win a rook. Nc7+ is a fork: it attacks the king and the rook on a8 at once.', 'missed fork');
eq([e.from, e.lineText], ['before', '1.Nc7+ Kd7 2.Nxa8'], 'a missed chance shows the better line');

// ---- mate and stalemate
e = run('6k1/1n3ppp/8/8/8/8/8/R5K1 b - - 0 1', 'Nc5', 'h6 Kg2', 'Ra8#', { m1: 1 });
eq(e.text, 'After Nc5, Ra8# is checkmate. h6 avoids the mate.', 'allows mate in one');
e = run('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'Rb1', 'Ra8#', 'h6', { m0: 1 });
eq(e.text, 'Rb1 misses a forced mate. Ra8# was checkmate.', 'missed mate in one');
e = run('k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', 'Qc7', 'Qc8#', '', { m0: 1 });
eq([e.kind, e.why], ['stalemate', 'Qc7 leaves Black with no legal move, so the game is a draw by stalemate.'], 'stalemate');

// ---- nothing to explain
eq(run('4k3/8/8/8/8/5N2/8/4K3 w - - 0 1', 'Nd4', 'Nd4', 'Kd8'), null, 'the best move was played: null');
eq(X.explain({ states: [Chess.newGame()], mv: [], res: [], k: 0, Chess, sanFull: PGN.sanFull }), null, 'missing data: null');

// ---- the reviewed game: 15...Qc7 leaves the knight on h5
const G = 'e4 d5 exd5 Qxd5 Nc3 Qa5 d3 c6 Bd2 Nf6 Nf3 Bg4 Be2 Nbd7 h3 Bh5 g4 Bg6 O-O O-O-O g5 Nh5 Re1 f6 gxf6 exf6 Nd4 Re8 Ne4 Qc7'.split(' ');
const mv = line(Chess.newGame(), G.join(' ')), st = [Chess.newGame()]; mv.forEach((m) => st.push(Chess.apply(st[st.length - 1], m)));
const res = []; const g = line(st[29], 'Qe5 Nb3 Qd5 Bg4 f5'), b = line(st[30], 'Bxh5'); res[29] = { move: g[0], pv: g, score: 0, mate: null }; res[30] = { move: b[0], pv: b, score: 480, mate: null };
e = X.explain({ states: st, mv, res, k: 29, Chess, sanFull: PGN.sanFull });
eq(e.why, 'Qc7 takes the queen away from protecting the knight on h5, so Bxh5 wins it.', '15...Qc7'); eq(e.lineText, '16.Bxh5', 'move numbers follow the game');

// ---- a claim must fit the evaluation
e = run('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'dxe5 Ke2', { s0: 0, s1: 60 });
eq([e.kind, e.cause], ['none', null], 'the evaluation hardly moved: no claim that a knight is lost');
e = run('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'dxe5 Ke2', { s0: 20, s1: 300 });
eq([e.kind, e.cause], ['hang', 'moved-into-danger'], 'the evaluation agrees');

// ---- smaller reasons: only when the better line does not have the same thing
e = run('rnbqkbnr/pppppp1p/8/6p1/8/2N5/PPPPPPPP/R1BQKBNR w KQkq g6 0 1', 'Nf3', 'd4 e6 h4 gxh4 Nf3 Be7 e4 d5 e5', 'g4 Ng5 h6 Nge4 d5 Ng3', { s0: 110, s1: 62 });
eq([e.cause, e.text], ['lost-tempo', 'Nf3 puts the knight where g4 attacks it, so White has to spend another move on it. d4 was stronger: it takes space in the centre.'], 'chased');
e = run('rnbqkbnr/pppppp1p/8/6p1/8/2N5/PPPPPPPP/R1BQKBNR w KQkq g6 0 1', 'Nf3', 'd4 g4 e4', 'g4 Ng5 h6 Nge4', { s0: 110, s1: 62 });
ok(e.kind !== 'chased', 'the better move allows the same attack: not the reason');
e = run('rnbqkbnr/pppp1ppp/8/8/3Q4/2N5/PPP1PPPP/R1B1KBNR b KQkq - 0 1', 'Ne7', 'Nc6 Qd3 Nf6 Bg5 h6', 'e4 Nec6 Qd3 g6', { s0: 60, s1: 35 });
eq([e.cause, e.from, e.text], ['missed-threat', 'before', 'Ne7 misses a useful threat. Nc6 attacks the queen on d4, so White has to spend a move saving it.'], 'missed threat');
e = run('r2qkbnr/ppp1pppp/2nq4/3p1b2/5P2/P5PP/1PPPP3/RNBQKBNR w KQkq - 1 1', 'Kf2', 'd3 e5 Nc3 d4 Nb5', 'h5 Nf3 Nf6', { s0: 0, s1: 100 });
eq([e.kind, e.cause], ['noCastle', 'lost-castling'], 'king walks: castling gone'); ok(/^Kf2 gives up the right to castle/.test(e.why), e.why);
e = run('r3k2r/p4ppp/2p5/2bP4/8/q3p2P/P1PBQ2P/R3K2R b KQkq - 0 1', 'cxd5', 'O-O Bxe3 Qc3+ Qd2 Qxa1+', 'Qb5+ Kf8 Bc1 Qc3+ Kd1', { s0: 400, s1: -92 });
eq([e.kind, e.cause], ['castleGone', 'lost-castling'], 'a check takes castling away');
e = run('1r2k2r/2p2ppp/4pn2/1p1pb3/8/2N1P3/PPP2PPP/R1B2RK1 w k - 0 1', 'Re1', 'Nd1 Ke7 f3 c5 Re1', 'Bxc3 bxc3 Ra8 Rb1', { s0: 0, s1: 100 });
eq([e.kind, e.cause, e.why], ['doubled', 'weak-pawns', 'After Re1, the best line for Black leaves White with doubled pawns on the c-file.'], 'doubled pawns');
e = run('rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1', 'h5', 'd5 Nf3 Nf6', 'Nf3 Nf6 d4', { s0: 20, s1: 60 });
eq([e.kind, e.cause], ['side', 'slow-opening'], 'side pawn in the opening');
e = run('rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1', 'd6', 'd5 Nf3 Nf6', 'd4 Nf6 Nf3', { s0: 20, s1: 60 });
eq([e.kind, e.why], ['centre', 'd6 leaves the centre to White: d4 takes space there.'], 'centre');
e = run('rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1', 'h5', 'd5 Nf3 Nf6', 'Nf3 Nf6 d4', { s0: 200, s1: 200 });
eq(e.kind, 'none', 'an opening rule never explains a big mistake');
e = run('8/P3k3/8/8/8/8/1r6/4K3 b - - 0 1', 'Kf6', 'Ra2 Kd1 Rxa7', 'a8=Q Kf5', { s0: 600, s1: 600 });
eq([e.kind, e.cause], ['promo', 'allowed-promotion'], 'lets a pawn queen');

// ---- the texts named in the user's feedback on the camera game
const cam = require('./camera-game.js').read(Buffer.from(JSON.stringify(require('./tests/camera-fixture.json').game)).toString('base64url')).game, cs = [cam.start]; cam.moves.forEach((m) => cs.push(Chess.apply(cs[cs.length - 1], m)));
const at = (k, best, reply, s0, s1) => { const r = []; const x = line(cs[k], best), y = line(cs[k + 1], reply); r[k] = { move: x[0], pv: x, score: s0, mate: null }; r[k + 1] = { move: y[0], pv: y, score: s1, mate: null }; return X.explain({ states: cs, mv: cam.moves, res: r, k, Chess, sanFull: PGN.sanFull }); };
const kx = cam.moves.findIndex((m, i) => i > 40 && PGN.sanFull(m, cs[i]) === 'Nxe1');
eq(at(kx, 'Rxe1 Qxc2 Qxb7 Qc8 Qxc8 Rxc8', 'Qxa1 Qe3 Rc8 h4 Rc4', -300, 535).text, 'After Nxe1, Qxa1 takes the rook on a1, and White loses a rook for a bishop. Rxe1 was stronger: it takes back on e1.', 'camera game, 24.Nxe1');
const kd = cam.moves.findIndex((m, i) => i > 20 && PGN.sanFull(m, cs[i]) === 'Rd8');
ok(!/pins the pawn/.test(at(kd, 'd5 Nc3 d4 Ne2 e5', 'Qd4 Qc6 Nc3 e6', 200, -81).text), 'camera game, 13...Rd8: no pinned pawn as a reason');

// ---- every cause is a known code
ok(X.CAUSES.length === new Set(X.CAUSES).size && X.CAUSES.every((c) => /^[a-z]+(-[a-z]+)+$/.test(c)), 'cause codes');

// ---- Urdu: same facts, Urdu script, Latin letters only inside the isolated moves; house copy rules in both languages
for (const a of [['4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'dxe5 Ke2'], ['r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1', 'h6', 'Kd8 Kd2', 'Nc7+ Kd7 Nxa8'], ['4k3/7p/8/4q3/8/8/8/R4K2 b - - 0 1', 'h6', 'Qf5+ Kg2', 'Re1 Qxe1+ Kxe1'],
  ['4q3/7p/8/4k3/8/8/5K2/R7 b - - 0 1', 'h6', 'Kd6 Ra7', 'Re1+ Kd6 Rxe8'], ['r3k3/7p/8/1N6/8/8/8/4K3 w - - 0 1', 'Kd2', 'Nc7+ Kd7 Nxa8', 'Kd8'], ['4k3/8/8/3p4/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'Kd8'],
  ['rnbqkbnr/pppppp1p/8/6p1/8/2N5/PPPPPPPP/R1BQKBNR w KQkq g6 0 1', 'Nf3', 'd4 e6 h4', 'g4 Ng5 h6 Nge4', { s0: 110, s1: 62 }], ['rnbqkbnr/pppp1ppp/8/8/3Q4/2N5/PPP1PPPP/R1B1KBNR b KQkq - 0 1', 'Ne7', 'Nc6 Qd3', 'e4 Nec6 Qd3', { s0: 60, s1: 35 }],
  ['1r2k2r/2p2ppp/4pn2/1p1pb3/8/2N1P3/PPP2PPP/R1B2RK1 w k - 0 1', 'Re1', 'Nd1 Ke7 f3 c5 Re1', 'Bxc3 bxc3 Ra8 Rb1', { s0: 0, s1: 100 }], ['rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1', 'd6', 'd5 Nf3 Nf6', 'd4 Nf6 Nf3', { s0: 20, s1: 60 }]]) {
  a[4] = a[4] || {};
  const u = run(...a.slice(0, 4), Object.assign({ lang: 'ur' }, a[4])), t = u.text.replace(/\u2066[^\u2069]*\u2069/g, ''), en = run(...a);
  ok(!/[A-Za-z{}<>|]|undefined/.test(t), 'Urdu text has no leftovers: ' + u.text); eq(u.kind, en.kind, 'same reason in both languages');
  ok(!/[·•→—{}<>|]|undefined|\b(quiet|real)\b/.test(en.text), 'house copy rules: ' + en.text);
}
console.log(`review explain: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
