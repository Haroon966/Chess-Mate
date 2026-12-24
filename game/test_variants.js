// Other game modes (variants.js, variant-bot.js): rules, wins, draws, notation, bots; and that standard chess is not touched.  Run: node test_variants.js
const Chess = require('./engine.js');
const plain = Object.assign({}, Chess); // the engine before variants.js wraps it
const Bot = require('./bot.js'), PGN = require('./pgn.js'), plainPGN = Object.assign({}, PGN), plainChoose = Bot.choose, plainHash = Bot.hash;
const V = require('./variants.js'), VB = require('./variant-bot.js'), BOTS = require('./bots.js'), GameRow = require('./game-row.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg}: ${a} (want ${b})`);
const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
const names = (s) => Chess.legal(s).map((m) => PGN.san(m, s, Chess.legal(s)));
const find = (s, t) => PGN.parseSAN(s, t);
const play = (s, line) => line.split(' ').filter(Boolean).reduce((st, t) => { const m = find(st, t); if (!m) throw new Error('illegal ' + t); return Chess.apply(st, m); }, s);
const prof = (id) => BOTS.find((b) => b.id === id).profile;
const rnd = Math.random; let seed = 1; const seeded = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

// ---------------------------------------------------------------- standard chess
{
  // counts from https://www.chessprogramming.org/Perft_Results
  const KIWI = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -';
  [[Chess.newGame(), [20, 400, 8902]], [Chess.fromFEN(KIWI), [48, 2039, 97862]], [Chess.fromFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -'), [14, 191, 2812, 43238]]]
    .forEach(([s, n], i) => n.forEach((x, d) => { eq(Chess.perft(s, d + 1), x, `standard perft ${i} depth ${d + 1}`); eq(plain.perft(s, d + 1), x, `engine perft ${i} depth ${d + 1}`); }));
  const s = Chess.fromFEN(KIWI);
  ok(JSON.stringify(Chess.legal(s)) === JSON.stringify(plain.legal(s)), 'standard legal moves are the engine\'s');
  for (const m of plain.legal(s)) { const n = Chess.apply(s, m); if (JSON.stringify(n) !== JSON.stringify(plain.apply(s, m)) || 'v' in n) ok(false, 'standard apply ' + JSON.stringify(m)); }
  eq(Chess.toFEN(s), plain.toFEN(s), 'standard FEN'); eq(Chess.posKey(s), plain.posKey(s), 'standard key'); eq(Chess.status(s), plain.status(s), 'standard status');
  eq(Bot.hash(s).join(), plainHash(s).join(), 'standard hash');
  Math.random = seeded;
  for (const id of ['sam', 'cyrus', 'tariq', 'sana']) for (const f of [undefined, KIWI]) {
    const st = f ? Chess.fromFEN(f) : Chess.newGame(); seed = 7; const a = plainChoose(st, prof(id), { ply: 3 }); seed = 7; const b = Bot.choose(st, prof(id), { ply: 3 });
    ok(JSON.stringify(a) === JSON.stringify(b), `standard bot ${id} chooses the same move`);
  }
  Math.random = rnd;
  const text = '[White "A"]\n[Variant "Standard"]\n\n1. e4 e5 2. Nf3 Nc6 *';
  ok(JSON.stringify(PGN.parse(text)) === JSON.stringify(plainPGN.parse(text)), 'standard PGN is read by pgn.js'); ok(!PGN.parse(text).start.v, 'Variant "Standard" is standard chess');
}

// ---------------------------------------------------------------- king of the hill
{
  const F = (fen) => V.start('koth', fen), end = (s, n) => V.end(s, n || 1);
  eq(Chess.perft(V.start('koth'), 3), 8902, 'koth perft start 3');
  eq(Chess.perft(F('rnb2b1r/ppp2ppp/3k4/8/1PKp1pn1/3Pq3/PBP1P2P/RN1Q1B1R w - - 4 12'), 3), 19003, 'koth perft 3 (count from Fairy-Stockfish tests/perft.sh)');
  for (const [from, to] of [['d3', 'd4'], ['f3', 'e4'], ['c6', 'd5'], ['e6', 'e5']]) {
    const [f, r] = [from.charCodeAt(0) - 97, 8 - +from[1]], b = Array(64).fill(null); b[r * 8 + f] = 'wK'; b[sq('h8')] = 'bK'; b[sq('a8')] = 'bR';
    const s = play(Object.assign(F('8/8/8/8/8/8/8/8 w - -'), { board: b }), 'K' + to), e = end(s);
    ok(e && e.winner === 'w' && e.kind === 'hill' && e.text === "White's king reached the middle", 'white wins on ' + to); eq(Chess.legal(s).length, 0, 'no moves after a win on ' + to); eq(Chess.status(s), 'hill', 'status on ' + to);
  }
  { const s = play(F('8/8/3k4/8/8/8/8/K7 b - - 0 1'), 'Kd5'), e = end(s); ok(e && e.winner === 'b' && /^Black's king/.test(e.text), 'black wins too, and with bare kings'); }
  ok(!find(F('k2r4/8/8/8/8/3K4/8/8 w - -'), 'Kd4') && !names(F('k2r4/8/8/8/8/2K5/8/8 w - -')).includes('Kd4'), 'an attacked middle square cannot be entered');
  ok(names(F('k7/8/8/8/3r4/3K4/8/8 w - -')).includes('Kxd4'), 'a capture can reach the middle'); ok(!names(F('k2r4/8/8/8/3r4/3K4/8/8 w - -')).includes('Kxd4'), 'but not when the piece is protected');
  ok(!find(F('k7/8/8/8/8/3KR2r/8/8 w - -'), 'Rd3') && names(F('k3r3/8/8/8/8/4K3/8/8 w - -')).includes('Kd4'), 'a king in check may escape to the middle');
  { const s = F('k7/8/8/8/3N4/4K3/8/8 w - -'); ok(end(s) === null && !end(play(s, 'Nf3')), 'only the king wins on the middle squares'); }
  { const s = play(F('6k1/5ppp/8/8/8/8/8/K3R3 w - -'), 'Re8'), e = end(s); ok(e && e.kind === 'mate' && e.winner === 'w', 'checkmate still wins'); }
  { const e = end(F('k7/2Q5/1K6/8/8/8/8/8 b - -')); ok(e && e.kind === 'stalemate' && e.winner === null, 'stalemate is a draw'); }
  ok(end(F('k7/8/8/8/8/8/8/K7 w - -')) === null, 'no draw for lack of material'); eq(end(F('k7/8/8/8/8/8/8/K7 w - -'), 3).kind, 'repetition', 'threefold repetition'); eq(end(F('k7/8/8/8/8/8/8/K7 w - - 100 90')).kind, 'fifty', '50 moves');
  eq(end(play(F('k7/8/8/8/8/3K4/8/8 w - - 99 90'), 'Kd4')).kind, 'hill', 'reaching the middle on the 50th move wins');
  // notation
  let s = V.start('koth'); const mv = []; for (const t of 'e3 e6 Ke2 Ke7 Kd3 h6 Kd4'.split(' ')) { const m = find(s, t); mv.push(m); s = Chess.apply(s, m); }
  const text = PGN.build({ start: V.start('koth'), moves: mv, tags: { White: 'A' }, result: '1-0' }), g = PGN.parse(text);
  ok(/\[Variant "King of the Hill"\]/.test(text) && g.start.v === 'koth' && g.moves.length === 7 && g.result === '1-0' && !g.error, 'PGN round trip');
  ok(PGN.parse('[Variant "King of the Hill"]\n[SetUp "1"]\n[FEN "k7/8/8/8/8/3K4/8/8 w - - 0 1"]\n\n1. Kd4 { won } (1. Kc4 Kb7) 1-0').moves.length === 1, 'PGN with a position, a comment and a side line');
  ok(/Cannot read move "Ke9"/.test(PGN.parse('[Variant "KingOfTheHill"]\n\n1. e4 Ke9').error), 'a bad move is reported');
  // bots
  for (const id of ['sam', 'cyrus', 'tariq', 'zain']) for (const time of [1, 1500]) { // time 1: a phone too slow for any search
    const st = F('k7/pppp4/8/8/8/3K4/PPP5/7R w - -'); eq(PGN.san(Bot.choose(st, Object.assign({}, prof(id), { blunder: 0 }), { time }), st, []).slice(0, 1), 'K', `${id} walks onto the middle with ${time} ms`);
  }
  { const st = F('k7/pppp4/8/8/8/3K4/PPP5/7R w - -'); let miss = 0; Math.random = seeded; seed = 3; for (let i = 0; i < 200; i++) if (PGN.san(Bot.choose(st, prof('sam'), { fixed: true }), st, [])[0] !== 'K') miss++; Math.random = rnd; ok(miss > 30 && miss < 95, `the weakest bot misses a win by its blunder chance of 0.3: ${miss} of 200`); }
  { const st = F('6k1/8/8/8/8/3K4/8/r6r b - -'), m = Bot.choose(st, prof('sana'), { time: 1 }), n = Chess.apply(st, m); ok(!Chess.legal(n).some((x) => V.onHill(x.to) && n.board[x.from] === 'wK'), 'a bot stops the king that is one step away: ' + PGN.san(m, st, Chess.legal(st))); }
  { const d = (f) => VB.MODE.koth.walk(Chess.fromFEN(f).board, sq(f.includes('/3K4/') ? 'd3' : 'a1'), 'w', 500); ok(d('k7/8/8/8/8/3K4/8/8 w - -') > d('k7/8/8/8/8/8/8/K7 w - -') + 100, 'a king near the middle is worth more'); }
  { // the stronger bot wins a short match
    let score = 0; Math.random = seeded; seed = 5;
    for (let g2 = 0; g2 < 4; g2++) { let st = V.start('koth'), e = null; const strong = g2 % 2 ? 'b' : 'w'; for (let n = 0; n < 120 && !(e = end(st)); n++) st = Chess.apply(st, Bot.choose(st, prof(st.turn === strong ? 'tariq' : 'sam'), { ply: n, fixed: true })); score += e ? (e.winner === strong ? 1 : e.winner ? 0 : 0.5) : 0.5; }
    Math.random = rnd; ok(score >= 3, `koth: 1100 bot against 300 bot, ${score} of 4`);
  }
}

// ---------------------------------------------------------------- crazyhouse
{
  const F = (fen) => V.start('zh', fen), end = (s, n) => V.end(s, n || 1), hand = (s, c) => V.DROP.split('').map((t, i) => t.repeat(s.hand[c][i])).join('');
  // counts from python-chess (examples/perft/crazyhouse.perft) and Fairy-Stockfish (tests/perft.sh)
  [[null, [20, 400, 8902, 197281]], ['2k5/8/8/8/8/8/8/4K3[QRBNPqrbnp] w - -', [301, 75353]], ['2k5/8/8/8/8/8/8/4K3[Qn] w - -', [67, 3083, 88634]],
    ['r1bqk2r/pppp1ppp/2n1p3/4P3/1b1Pn3/2NB1N2/PPP2PPP/R1BQK2R[] b KQkq -', [42, 1347, 58057]], ['4k3/1Q~6/8/8/4b3/8/Kpp5/8/ b - -', [20, 360, 5445, 132758]],
    ['2rn1b1r/1pp2n1p/B1PBk1pP/5p1P/P5p1/2P2RP1/RP1QNP2/1NBK4[QPp] w - -', [99, 3932]]].forEach(([f, l]) => l.forEach((n, d) => eq(Chess.perft(F(f), d + 1), n, `crazyhouse perft ${f || 'start'} depth ${d + 1}`)));
  // hands
  let s = play(F(), 'e4 d5 exd5 Qxd5'); eq(hand(s, 'w') + '/' + hand(s, 'b'), 'P/P', 'captures go to the capturer');
  s = play(s, 'P@d6'); eq(s.board[sq('d6')], 'wP', 'a drop puts the piece on the board in the dropper\'s colour'); eq(hand(s, 'w'), '', 'and takes it out of the hand'); eq(s.turn, 'b', 'a drop is a move');
  s = play(F('4k3/8/8/8/5p2/8/4P3/4K3[] w - -'), 'e4 fxe3'); eq(hand(s, 'b'), 'P', 'en passant gives a pawn');
  s = play(F('r3k3/1P6/8/8/8/8/8/4K3[] w - -'), 'bxa8=Q+ Kd7'); eq(hand(s, 'w'), 'R', 'promoting by capture'); ok(s.prom.includes(sq('a8')), 'the new queen is remembered as promoted');
  s = play(play(s, 'Qa1 Ke6 Qh8'), 'Kf7'); ok(s.prom.join() === String(sq('h8')), 'also after it moves');
  s = play(F('4k2r/8/8/8/8/8/8/4K2Q~[] b - -'), 'Rxh1+'); eq(hand(s, 'b'), 'P', 'a captured promoted queen is a pawn'); eq(s.prom.length, 0, 'and forgotten');
  s = play(F('4k2r/8/8/8/8/8/8/4K2Q[] b - -'), 'Rxh1+'); eq(hand(s, 'b'), 'Q', 'a captured real queen stays a queen');
  // where drops may go
  const drops = (st, t) => Chess.legal(st).filter((m) => m.drop === t).map((m) => PGN.sqName(m.to));
  s = F('4k3/8/8/8/8/8/8/4K3[PN] w - -'); ok(drops(s, 'P').length === 48 && drops(s, 'P').every((n) => !/[18]$/.test(n)), 'pawns: not on the first or last rank'); eq(drops(s, 'N').length, 62, 'a knight on any empty square');
  ok(!find(s, 'N@e8') && !find(s, 'B@e4') && find(s, '@e4') && find(s, 'P@e4'), 'no drop on a piece, none of a piece you do not hold');
  ok(find(play(F('4k3/8/8/8/8/8/8/4K3[P] w - -'), 'P@a2 Kd8'), 'a4'), 'a pawn dropped on its second rank may move two squares');
  s = play(F('r3k3/8/8/8/8/8/8/4K3[R] w - -'), 'R@h1 Ra7'); ok(!find(s, 'O-O'), 'a dropped rook does not bring castling back');
  { const l = Chess.legal(F('4k3/8/8/8/8/8/8/4K3[PNBRQ] w - -')); eq(new Set(l.map((m) => m.from + '-' + m.to)).size, l.length, 'from and to tell every move apart'); }
  // check and mate
  s = F('4k3/8/8/8/8/8/8/r3K3[N] w - -'); eq(drops(s, 'N').sort().join(), 'b1,c1,d1', 'in check only blocking squares');
  s = F('4k3/8/8/8/8/3n4/8/4K3[Q] w - -'); eq(drops(s, 'Q').length, 0, 'a knight check cannot be blocked');
  s = play(F('6k1/5ppp/8/8/8/8/8/4K2R[R] w - -'), 'R@e8'); eq(Chess.status(s), 'checkmate', 'mate by a drop'); eq(end(s).winner, 'w', 'and it wins');
  s = play(F('6k1/5ppp/8/8/8/8/8/4K2R[Rn] w - -'), 'R@e8+'); eq(Chess.status(s), 'check', 'not mate when a drop can block'); eq(names(s).join(), 'N@f8', 'the block is the only move');
  s = play(F('r1b2rkr/ppp2p1p/6p1/6N1/8/8/8/4K2R[P] w - -'), 'P@h6'); ok(find(play(F('6rk/6pp/8/6N1/8/8/8/4K3[N] w - -'), 'N@f7'), 'x') === null && Chess.status(play(F('6rk/6pp/8/8/8/8/8/4K3[N] w - -'), 'N@f7#')) === 'checkmate', 'smothered mate by a dropped knight');
  eq(Chess.status(play(F('7k/7p/5N2/5N2/8/8/8/4K3[P] w - -'), 'P@g7')), 'checkmate', 'mate by a dropped pawn');
  eq(Chess.status(F('k7/2Q5/1K6/8/8/8/8/8[] b - -')), 'stalemate', 'stalemate with an empty hand'); eq(Chess.status(F('k7/2Q5/1K6/8/8/8/8/8[p] b - -')), 'ok', 'no stalemate with a piece in hand');
  // draws
  ok(end(F('4k3/8/8/8/8/8/8/4K3[] w - - 150 99')) === null, 'no draw for lack of material or after 50 moves'); eq(end(F(), 3).kind, 'repetition', 'threefold repetition');
  { const a = F('4k3/8/8/8/8/8/8/4K3[N] w - -'), b = F('4k3/8/8/8/8/8/8/4K3[] w - -'); ok(Chess.posKey(a) !== Chess.posKey(b) && Bot.hash(a)[0] !== Bot.hash(b)[0], 'the hands are part of the position'); }
  // notation
  for (const f of ['r1bqk2r/pppp1ppp/2n1p3/4P3/1b1Pn3/2NB1N2/PPP2PPP/R1BQK2R[Pbn] b KQkq - 0 1', '4k3/1Q~6/8/8/4b3/8/Kpp5/8[] b - - 0 1']) eq(Chess.toFEN(F(f)), f, 'FEN round trip');
  s = F(); const mv = []; for (const t of 'e4 d5 exd5 Qxd5 Nc3 Qa5 P@e4 Nf6 P@d4'.split(' ').slice(0, 8)) { const m = find(s, t); mv.push(m); s = Chess.apply(s, m); }
  const text = PGN.build({ start: F(), moves: mv, tags: {}, result: '*' }), g = PGN.parse(text);
  ok(/\[Variant "Crazyhouse"\]/.test(text) && / P@e4 /.test(text) && !/\[FEN/.test(text) && g.moves.length === 8 && !g.error && Chess.posKey(g.moves.reduce(Chess.apply, g.start)) === Chess.posKey(s), 'PGN round trip with a drop: ' + text.trim().split('\n').pop());
  { const t2 = PGN.build({ start: F('4k3/8/8/8/8/8/8/4K3[N] w - -'), moves: [], tags: {}, result: '*' }); ok(/\[FEN "4k3\/8\/8\/8\/8\/8\/8\/4K3\[N\] w/.test(t2) && PGN.parse(t2).start.hand.w[1] === 1, 'PGN with a position keeps the hands'); }
  eq(PGN.parse('4k3/8/8/8/8/8/8/4K3[N] w - - 0 1').start.v, 'zh', 'a bare FEN with hands is Crazyhouse');
  // bots
  for (const id of ['sam', 'cyrus', 'zain']) { const st = F('6k1/5ppp/8/8/8/8/8/4K2R[R] w - -'); eq(Chess.status(Chess.apply(st, Bot.choose(st, Object.assign({}, prof(id), { blunder: 0 }), { time: 1 }))), 'checkmate', id + ' finds mate by a drop with no time to search'); }
  { const st = F('6k1/5ppp/8/8/8/8/5PPP/6K1[Prr] w - -'), m = Bot.choose(st, prof('tariq'), { fixed: true }), n = Chess.apply(st, m); ok(!Chess.legal(n).some((x) => Chess.status(Chess.apply(n, x)) === 'checkmate') , 'a bot sees the drop that threatens mate: ' + PGN.san(m, st, [])); }
  ok(VB.MODE.zh.eval(F('4k3/8/8/8/8/8/8/4K3[N] w - -')) > VB.MODE.zh.eval(F('4k3/8/8/8/8/8/8/4K3[] w - -')) + 250, 'a piece in hand counts');
  { let score = 0, dropped = 0; Math.random = seeded; seed = 11;
    for (let g2 = 0; g2 < 4; g2++) { let st = F(), e = null; const strong = g2 % 2 ? 'b' : 'w'; for (let n = 0; n < 120 && !(e = end(st)); n++) { const m = Bot.choose(st, prof(st.turn === strong ? 'chloe' : 'sam'), { ply: n, fixed: true }); if (m.drop) dropped++; st = Chess.apply(st, m); } score += e ? (e.winner === strong ? 1 : e.winner ? 0 : 0.5) : 0.5; }
    Math.random = rnd; ok(score >= 3 && dropped, `crazyhouse: 900 bot against 300 bot, ${score} of 4, ${dropped} drops`); }
}
// ---------------------------------------------------------------- records of these games
{
  const m = GameRow.fromHistory({ id: 'x', mode: 'two', variant: 'koth', result: '1-0', moves: 7, pgn: 'x', date: 1 });
  ok(/King of the hill/.test(GameRow.html(m)) && !/Analyse/.test(GameRow.html(m, { cta: 'Analyse' })), 'My Games row names the mode and offers no analysis');
  ok(!/gr-mode/.test(GameRow.html(GameRow.fromHistory({ id: 'x', mode: 'two', result: '1-0', moves: 7, pgn: 'x', date: 1 }))), 'standard rows are unchanged');
  const I = require('./insights-core.js'); eq(I.pending([{ id: 'a', pgn: 'x', moves: 9, variant: 'koth' }, { id: 'b', pgn: 'x', moves: 9 }], []).map((r) => r.id).join(), 'b', 'batch analysis skips these games');
  const R = require('./rating.js'), core = R.core || R; eq(core.fromHistory([{ id: 'a', mode: 'bot', bot: 'sam', result: '1-0', color: 'w', moves: 20, unrated: 'King of the hill game', pgn: '' }], BOTS).length, 0, 'the rating skips these games');
  const A = require('./ana-core.js'); ok(!A.parseInput('[Variant "King of the Hill"]\n\n1. e4 *').ok, 'the analysis board refuses these games');
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
