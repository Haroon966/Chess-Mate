// Missed-tactic detection (learning loop). Run: node test_review_tactics.js
const Chess = require('./engine.js'), PGN = require('./pgn.js'), RC = require('./review-core.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const g = PGN.parse('1. h3 h6 2. a3 a6 3. Nc3 Nc6 4. Nf3 Nf6');
const states = [g.start]; for (const m of g.moves) states.push(Chess.apply(states[states.length - 1], m));
const mv = g.moves;
const mk = (over) => { const res = states.map((s, i) => ({ score: 0, mate: null, move: mv[i] || null, depth: 8, pv: mv[i] ? [mv[i]] : [], alts: [] })); for (const [i, p] of Object.entries(over || {})) Object.assign(res[i], p); return res; };
const other = (k) => Chess.legal(states[k]).find((m) => !(m.from === mv[k].from && m.to === mv[k].to));
const opts = { sanFull: PGN.sanFull };

// --- tacticOf (pure)
const m = { from: 1, to: 2 }, best = { from: 3, to: 4 };
eq(RC.tacticOf({ move: best, score: 400, mate: null, alts: [] }, 'blunder', m, -200), { cp: 600, mate: null }, 'blunder, best +400 vs -200');
ok(RC.tacticOf({ move: best, score: 400, mate: null, alts: [] }, 'mistake', m, -200) === null, 'mistake label is not a tactic');
ok(RC.tacticOf({ move: best, score: 400, mate: null, alts: [] }, 'blunder', best, -200) === null, 'played == best');
ok(RC.tacticOf({ move: best, score: 100, mate: null, alts: [] }, 'blunder', m, -50) === null, 'swing only 150');
ok(RC.tacticOf({ move: best, score: -300, mate: null, alts: [] }, 'blunder', m, -900) === null, 'best is a lost cause');
eq(RC.tacticOf({ move: best, score: 99000, mate: 2, alts: [] }, 'miss', m, 250), { cp: 1500 - 10 - 250, mate: 2 }, 'missed mate in 2');
ok(RC.tacticOf({ move: best, score: 600, mate: null, alts: [{ move: { from: 5, to: 6 }, score: 580, mate: null }] }, 'blunder', m, -100) === null, 'ambiguous: 2nd best nearly as good');
ok(RC.tacticOf({ move: best, score: 600, mate: null, alts: [{ move: { from: 5, to: 6 }, score: 100, mate: null }] }, 'blunder', m, -100) !== null, 'unique best');
ok(RC.tacticOf({ move: best, score: 99000, mate: 1, alts: [{ move: { from: 5, to: 6 }, score: 98000, mate: 2 }] }, 'miss', m, 0) !== null, 'both mate: not ambiguous');
ok(RC.tacticOf(null, 'blunder', m, 0) === null && RC.tacticOf({ move: null }, 'blunder', m, 0) === null, 'no result');

// --- build() integration: White's 3rd move (k=4, Bb5) is the blunder
const k = 4, bm = other(k);
let res = mk({ [k]: { score: 400, move: bm, pv: [bm], alts: [{ move: bm, score: 400, mate: null, pv: [bm] }] }, [k + 1]: { score: 100 } });
let rc = RC.build(states, mv, res, Object.assign({ youColor: 'w' }, opts));
ok(rc.cls[k] === 'blunder' || rc.cls[k] === 'miss', 'classified ' + rc.cls[k]); ok(rc.tactic[k] && rc.tactic[k].cp === 500, 'tactic flagged ' + JSON.stringify(rc.tactic[k]));
ok(rc.tactic.filter(Boolean).length === 1 && rc.tactic.length === mv.length, 'only one tactic');
let t = RC.missedTactics(states, mv, res, rc, { gameId: 'g1', ts: 5 });
ok(t.length === 1 && t[0].fen === Chess.toFEN(states[k], 3) && /^[a-h][1-8][a-h][1-8]$/.test(t[0].best) && t[0].played === 'b1c3' && t[0].cp === 500 && t[0].gameId === 'g1' && t[0].ts === 5, 'entry ' + JSON.stringify(t));
ok(t[0].fen.split(' ')[1] === 'w', 'side to move is the user');
// not the user's move -> nothing stored
rc = RC.build(states, mv, res, Object.assign({ youColor: 'b' }, opts)); eq(RC.missedTactics(states, mv, res, rc, {}), [], "opponent's tactic miss not stored");
rc = RC.build(states, mv, res, opts); eq(RC.missedTactics(states, mv, res, rc, {}), [], 'no youColor -> nothing');
// the same swing on a quiet "mistake" size is not a tactic
res = mk({ [k]: { score: 100, move: bm, pv: [bm], alts: [] }, [k + 1]: { score: 0 } });
rc = RC.build(states, mv, res, Object.assign({ youColor: 'w' }, opts)); ok(!rc.tactic.some(Boolean), 'small loss: no tactic');
// promotion uci
eq(RC.uciOf({ from: 8, to: 0, promo: 'Q' }), 'a7a8q', 'uci promo'); eq(RC.uciOf(null), '', 'uci null');

// --- mergeTactics
const F = (i) => `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 ${i}`;
const e = (fen, extra) => Object.assign({ fen, best: 'e2e4', played: 'd2d4', cp: 300, ts: 1 }, extra || {});
const A = e('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'), B = e('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1');
let L = RC.mergeTactics([], [A, B]); eq(L.length, 2, 'adds');
const dup = e('4k3/8/8/8/8/8/4P3/4K3 w - - 5 40', { cp: 999, ts: 9 }); // same position, other clocks
L = RC.mergeTactics(L, [dup]); ok(L.length === 2 && L[1].cp === 999 && L[0].fen === B.fen, 'dedupe by position, newest moves to the end');
const orig = [A]; RC.mergeTactics(orig, [B]); ok(orig.length === 1, 'inputs not mutated');
L = RC.mergeTactics([e('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', { gameId: 'x' })], [B.fen && e(B.fen, { gameId: 'x' })]); ok(L.length === 1 && L[0].fen === B.fen, 'same gameId replaced by the new run');
L = RC.mergeTactics([A, { fen: 'junk' }, null, { fen: B.fen, best: 'zz', cp: 1 }], []); eq(L.length, 1, 'invalid entries dropped');
const dd = []; const rows = ['8', '7p', '6p1', '5p2', '4p3', '3p4', '2p5', 'p7']; let c2 = 0;
for (const r1 of rows) for (const r2 of rows) for (const r3 of ['8', '7p', '6p1', '5p2']) { if (dd.length < 230) dd.push(e(`k7/${r1}/${r2}/${r3}/8/8/8/K7 w - - 0 1`, { ts: c2++ })); }
L = RC.mergeTactics([], dd); ok(L.length === 200 && L[199].ts === 229 && L[0].ts === 30, 'cap keeps the newest 200: ' + L.length + ' first ts ' + (L[0] && L[0].ts));
eq(RC.TACTICS_KEY, 'chessMissedTactics', 'storage key'); eq(RC.TACTICS_CAP, 200, 'cap const');
console.log(`review tactics: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
