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
    res: [{ move: g[0], pv: g, score: o.s0 || 0, mate: o.m0 == null ? null : o.m0 }, { move: b[0] || null, pv: b, score: o.s1 || 0, mate: o.m1 == null ? null : o.m1 }] });
}

// ---- material: taken, unguarded, traded badly
let e = run('4k3/8/8/3p4/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'Kd8');
eq(e.kind, 'none', 'nothing lost, no reason invented');
eq(e.why, 'After this, the best reply for Black is Kd8: 1...Kd8.', 'honest fallback names the reply and the line');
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

// ---- Urdu: same facts, Urdu script, Latin letters only inside the isolated moves; house copy rules in both languages
for (const a of [['4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'dxe5 Ke2'], ['r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1', 'h6', 'Kd8 Kd2', 'Nc7+ Kd7 Nxa8'], ['4k3/7p/8/4q3/8/8/8/R4K2 b - - 0 1', 'h6', 'Qf5+ Kg2', 'Re1 Qxe1+ Kxe1'],
  ['4q3/7p/8/4k3/8/8/5K2/R7 b - - 0 1', 'h6', 'Kd6 Ra7', 'Re1+ Kd6 Rxe8'], ['r3k3/7p/8/1N6/8/8/8/4K3 w - - 0 1', 'Kd2', 'Nc7+ Kd7 Nxa8', 'Kd8'], ['4k3/8/8/3p4/8/5N2/8/4K3 w - - 0 1', 'Ne5', 'Nd4 Ke7', 'Kd8']]) {
  const u = run(...a, { lang: 'ur' }), t = u.text.replace(/\u2066[^\u2069]*\u2069/g, ''), en = run(...a);
  ok(!/[A-Za-z{}<>|]|undefined/.test(t), 'Urdu text has no leftovers: ' + u.text); eq(u.kind, en.kind, 'same reason in both languages');
  ok(!/[·•→—{}<>|]|undefined|\b(quiet|real)\b/.test(en.text), 'house copy rules: ' + en.text);
}
console.log(`review explain: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
