// ExploreCore tests.  Run: node test_explore.js
const Chess = require('./engine.js');
const PGN = require('./pgn.js');
const EX = require('./explore-core.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// labels
eq(EX.plyLabel(0, 0, 'e4'), '1. e4', 'ply 0');
eq(EX.plyLabel(1, 0, 'e5'), '1… e5', 'ply 1');
eq(EX.plyLabel(27, 0, 'Nf6'), '14… Nf6', 'ply 27');
eq(EX.plyLabel(0, 1, 'e5'), '1… e5', 'black start ply 0');
eq(EX.lineText(28, 0, ['Nxe5', 'Qd4', 'Bc4']), '15. Nxe5 Qd4 16. Bc4', 'line from white');
eq(EX.lineText(27, 0, ['Nf6', 'Nxe5']), '14… Nf6 15. Nxe5', 'line from black');
eq(EX.lineText(0, 0, []), '', 'empty line');
eq(EX.branchHead(28, 0, 'Nf6'), 'From 14… Nf6', 'branch head');
eq(EX.branchHead(0, 0, ''), 'From the start position', 'branch head start');
eq(EX.cut(10, 4), 5, 'cut keeps view+1'); eq(EX.cut(3, 9), 3, 'cut clamps');

// results
const mate = Chess.fromFEN('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
eq(EX.resultOf(mate, Chess).kind, 'mate', 'checkmate'); ok(/White wins/.test(EX.resultOf(mate, Chess).text), 'mate text');
eq(EX.resultOf(Chess.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), Chess).kind, 'stalemate', 'stalemate');
eq(EX.resultOf(Chess.newGame(), Chess), null, 'no result at start');

// classification: same thresholds as ReviewCore
const g = PGN.parse('1. e4 e5 2. Nf3 Nc6 3. Bc4');
const st = [g.start]; for (const m of g.moves) st.push(Chess.apply(st[st.length - 1], m));
const before = st[5], blunder = Chess.legal(before).find((m) => PGN.sqName(m.from) === 'g8' && PGN.sqName(m.to) === 'h6');
const best = Chess.legal(before).find((m) => PGN.sqName(m.from) === 'f8' && PGN.sqName(m.to) === 'c5');
const after = Chess.apply(before, blunder);
const states = st.concat([after]), mv = g.moves.concat([blunder]);
const res = [];
res[5] = { score: 0, mate: null, move: best, pv: [best], alts: [{ move: best, score: 0, pv: [best] }] };
let out = EX.classify(states, mv, res, 5, { sanFull: PGN.sanFull, Chess });
eq(out.length, 1, 'one branch move'); eq(out[0].cls, null, 'pending until both sides are known');
res[6] = { score: 400, mate: null, move: null, pv: [], alts: [] }; // White (to move) is +4 after ...Nh6??
out = EX.classify(states, mv, res, 5, { sanFull: PGN.sanFull, Chess });
eq(out[0].cls, 'blunder', 'blunder'); eq(out[0].best, 'Bc5', 'best SAN'); eq(out[0].cp, 400, 'white-view eval');
res[6] = { score: 15, mate: null, move: null, pv: [], alts: [] };
eq(EX.classify(states, mv, res, 5, { sanFull: PGN.sanFull, Chess })[0].cls, 'excellent', 'small loss = excellent');
const mvB = g.moves.concat([best]), stB = st.concat([Chess.apply(before, best)]), resB = res.slice(); resB[6] = { score: 0, mate: null, move: null, pv: [], alts: [] };
ok(['best', 'great', 'book'].includes(EX.classify(stB, mvB, resB, 5, { sanFull: PGN.sanFull, Chess })[0].cls), 'engine move = best (or book)');

// candidate labels
eq(EX.candLabel(50, 50, 0), 'best', 'top line is best'); eq(EX.candLabel(50, 42, 1), 'best', 'within 10 cp');
eq(EX.candLabel(0, -15, 1), 'excellent', 'excellent'); eq(EX.candLabel(0, -40, 1), 'good', 'good');
eq(EX.candLabel(0, -90, 1), 'inacc', 'inacc'); eq(EX.candLabel(0, -200, 1), 'mistake', 'mistake'); eq(EX.candLabel(0, -600, 1), 'blunder', 'blunder');
eq(EX.moverCp({ mate: 2 }), 1490, 'mate cp'); eq(EX.moverCp({ score: 99999 }), 1500, 'clamp'); eq(EX.moverCp({ mate: 0 }), -1500, 'mated');

console.log(`explore-core: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
