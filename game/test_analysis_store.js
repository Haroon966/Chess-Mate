// AnalysisStore tests.  Run: node test_analysis_store.js
const Chess = require('./engine.js');
const PGN = require('./pgn.js');
const RC = require('./review-core.js');
const AS = require('./analysis-store.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

function game(text) {
  const g = PGN.parse(text); if (g.error) throw new Error(g.error);
  const states = [g.start]; for (const m of g.moves) states.push(Chess.apply(states[states.length - 1], m));
  return { states, mv: g.moves };
}
const mvOf = (st, from, to) => Chess.legal(st).find((m) => PGN.sqName(m.from) === from && PGN.sqName(m.to) === to);

// ---- build() on scholar's mate, black = you, 3...Nf6?? blunder ----
const PG = '[White "Ann"]\n[Black "Bob"]\n[Result "1-0"]\n[WhiteElo "1500"]\n[BlackElo "1400"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const S = game(PG);
const res = S.states.map((s, i) => ({ score: 0, mate: null, move: S.mv[i] || null, depth: 8, pv: S.mv[i] ? [S.mv[i]] : [], alts: [] }));
const g6 = mvOf(S.states[5], 'g7', 'g6');
Object.assign(res[5], { score: -60, move: g6, pv: [g6], alts: [{ move: g6, score: -60, mate: null, pv: [g6] }] });
Object.assign(res[6], { score: 9000, mate: 1 });
Object.assign(res[7], { score: -99999, mate: 0, move: null, pv: [] });
const rc = RC.build(S.states, S.mv, res, { youColor: 'b', sanFull: PGN.sanFull });
const rec = { id: 'cc_x', date: 1700000000000, pgn: PG, result: '1-0', bot: null, color: 'b', moves: 7, mode: 'import', src: 'chess.com', white: 'Ann', black: 'Bob', opp: 'Ann', oppElo: 1500, wElo: 1500, bElo: 1400, tcText: '5 | 0', timeClass: 'blitz' };
const E = AS.build({ gid: 'cc_x', rec, states: S.states, mv: S.mv, res, rc, you: 'b', lvl: 'quick', engine: 'stockfish', deep: false });
eq(E.v, 1, 'v'); eq(E.gid, 'cc_x', 'gid'); eq(E.you, 'b', 'you'); eq(E.mode, 'import', 'mode'); eq(E.src, 'chess.com', 'src');
eq(E.opp, 'Ann', 'opp'); eq(E.oppElo, 1500, 'oppElo'); eq(E.youElo, 1400, 'youElo'); eq(E.result, '1-0', 'result'); eq(E.outcome, 'loss', 'outcome');
eq(E.timeClass, 'blitz', 'timeClass'); eq(E.tcText, '5 | 0', 'tcText'); eq(E.date, 1700000000000, 'date');
eq(E.lvl, 'quick', 'lvl'); eq(E.engine, 'stockfish', 'engine'); eq(E.deep, false, 'deep'); eq(E.n, 7, 'n');
ok(typeof E.t === 'number', 't');
ok(E.acc.w > 90 && E.acc.b < 75, 'acc ' + JSON.stringify(E.acc)); eq(E.accYou, E.acc.b, 'accYou'); eq(E.accOpp, E.acc.w, 'accOpp');
ok(typeof E.perfYou === 'number', 'perfYou');
ok('opening' in E.phase.w && 'middlegame' in E.phase.b && 'endgame' in E.phase.b, 'phase shape');
eq(E.phase.w.middlegame, null, 'no middlegame moves -> null');
eq(Object.keys(E.counts.w).sort(), ['best', 'blunder', 'book', 'brilliant', 'excellent', 'good', 'great', 'inacc', 'miss', 'mistake'], 'count keys');
eq(E.counts.b.blunder, 1, 'one black blunder'); eq(E.cls.length, 7, 'cls per move'); eq(E.cls[5], 'blunder', 'cls[5]');
eq(E.mist.length, 1, 'one mistake (your side only)');
const M = E.mist[0];
eq(M.i, 5, 'mist.i'); eq(M.side, 'b', 'mist.side'); eq(M.played, 'Nf6', 'played SAN'); eq(M.best, 'g6', 'best SAN'); eq(M.bestUci, 'g7g6', 'bestUci');
eq(M.kind, 'blunder', 'kind'); ok(M.loss > 20, 'loss win%'); eq(M.phase, 'opening', 'phase');
eq(M.fen, 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', 'fen before the move');
ok(Chess.toFEN(Chess.fromFEN(M.fen)) .split(' ')[0] === M.fen.split(' ')[0], 'fen parses');
eq(E.pack.n, 7, 'pack.n'); eq(E.pack.r.length, 8, 'pack per position'); eq(E.pack.e, 'sf', 'pack.e'); eq(E.pack.l, 'quick', 'pack.l');
// both sides when you is null
const E2 = AS.build({ gid: 'g2', rec: Object.assign({}, rec, { color: null }), states: S.states, mv: S.mv, res, rc: RC.build(S.states, S.mv, res, { sanFull: PGN.sanFull }), you: null, lvl: 'standard', engine: 'builtin', deep: true });
eq(E2.you, null, 'you null'); eq(E2.outcome, null, 'no outcome without you'); eq(E2.accYou, null, 'accYou null'); eq(E2.deep, true, 'deep'); eq(E2.engine, 'builtin', 'engine builtin');
ok(E2.mist.every((m) => ['w', 'b'].includes(m.side)), 'mist sides');
// own bot game: opponent from BOTS, src local, timeClass from tc key
const BOTS = require('./bots.js');
const E3 = AS.build({ gid: 'own1', rec: { id: 'own1', date: 5, pgn: PG, result: '1-0', bot: BOTS[1].id, color: 'w', mode: 'bot', tc: '3+2' }, states: S.states, mv: S.mv, res, rc, you: 'w', lvl: 'standard', engine: 'builtin' });
eq(E3.opp, BOTS[1].name, 'bot opp'); eq(E3.oppElo, BOTS[1].elo, 'bot elo'); eq(E3.src, 'local', 'src local'); eq(E3.mode, 'bot', 'mode bot'); eq(E3.outcome, 'win', 'win');
eq(E3.timeClass, 'blitz', 'tc 3+2 -> blitz'); eq(E3.mist.length, 0, 'white made no mistakes');
// pure: never throws on junk
ok(AS.build({}) && AS.build(null).v === 1, 'build junk input');

// ---- pack / unpack round trip ----
const r0 = { depth: 12, score: 35, mate: null, move: { from: 52, to: 36 }, pv: [{ from: 52, to: 36 }, { from: 12, to: 28 }],
  alts: [{ move: { from: 52, to: 36 }, score: 35, mate: null, pv: [{ from: 52, to: 36 }, { from: 12, to: 28 }] }, { move: { from: 8, to: 0, promo: 'N' }, score: -10, mate: 3, pv: [] }] };
const u = AS.unpackRes(JSON.parse(JSON.stringify(AS.packRes(r0))));
eq(u.depth, 12, 'depth'); eq(u.score, 35, 'score'); eq(u.mate, null, 'mate'); eq(u.move, { from: 52, to: 36 }, 'move'); eq(u.pv.length, 2, 'pv');
eq(u.alts[1].move, { from: 8, to: 0, promo: 'N' }, 'promo alt'); eq(u.alts[1].mate, 3, 'alt mate');
const ub = AS.unpackRes(AS.packRes({ score: 5, mate: null, move: { from: 1, to: 18 }, pv: [{ from: 1, to: 18 }], depth: 3 }));
eq(ub.move, { from: 1, to: 18 }, 'no alts -> line from move');
eq(AS.unpackRes(AS.packRes(null)).move, null, 'null res'); eq(AS.packRes(undefined), 0, 'pack undefined');
const rt = rc && AS.build({ gid: 'x', rec, states: S.states, mv: S.mv, res, rc, you: 'b' }).pack.r.map(AS.unpackRes);
const rc2 = RC.build(S.states, S.mv, rt, { youColor: 'b', sanFull: PGN.sanFull });
eq(rc2.cls, rc.cls, 'review rebuilt from the pack has the same classes');

// ---- storage: memory fallback (no localStorage in node) ----
const mk = (gid, t) => Object.assign({}, E, { gid, t });
AS.clear();
ok(AS.save(mk('a', 1000)) && AS.save(mk('b', 2000)), 'save');
eq(AS.get('a').gid, 'a', 'get a'); ok(AS.get('a').pack && AS.get('a').pack.r.length === 8, 'get includes pack');
eq(AS.get('zz'), null, 'get missing'); eq(AS.get(null), null, 'get null');
eq(AS.list().map((x) => x.gid), ['b', 'a'], 'list newest first');
ok(AS.list().every((x) => !('pack' in x)), 'list excludes pack'); ok(AS.list()[0].mist.length === 1, 'list keeps mist');
AS.save(mk('a', 3000)); eq(AS.list().map((x) => x.gid), ['a', 'b'], 'upsert moves to top');
AS.remove('a'); eq(AS.list().map((x) => x.gid), ['b'], 'remove'); eq(AS.get('a'), null, 'removed get');
ok(!AS.save(null) && !AS.save({}), 'save rejects junk');
AS.clear(); eq(AS.list(), [], 'clear');
for (let i = 0; i < 45; i++) AS.save(mk('c' + i, 10000 + i));
eq(AS.list().length, 40, 'cap 40'); eq(AS.list()[0].gid, 'c44', 'newest kept'); eq(AS.get('c4'), null, 'oldest evicted'); ok(!!AS.get('c5'), 'c5 kept');
AS.clear();

// ---- localStorage backend with a quota ----
function fakeLS(limit) {
  const m = new Map(); const size = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => m.delete(k), get length() { return m.size; }, key: (i) => [...m.keys()][i],
    setItem(k, v) { const old = m.get(k); m.set(k, String(v)); if (size() > limit) { if (old == null) m.delete(k); else m.set(k, old); const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } } };
}
const one = JSON.stringify(mk('q0', 1)).length + 20;
global.localStorage = fakeLS(one * 3.5);
let saved = 0;
for (let i = 0; i < 6; i++) if (AS.save(mk('q' + i, 100 + i))) saved++;
eq(saved, 6, 'every save succeeds via eviction');
const ids = AS.list().map((x) => x.gid);
ok(ids.length >= 2 && ids.length <= 3, 'only what fits is kept: ' + ids.join(','));
eq(ids[0], 'q5', 'newest survives quota eviction'); ok(!AS.get('q0'), 'oldest evicted on quota');
ok(global.localStorage.m.has('chessAna:q5') && global.localStorage.m.has('chessAnaIdx'), 'keys in localStorage');
eq(JSON.parse(global.localStorage.getItem('chessAnaIdx')).map((x) => x.gid), ids, 'index matches');
global.localStorage = fakeLS(50); // nothing fits
ok(AS.save(mk('big', 1)) === false, 'save that can never fit returns false'); eq(AS.list(), [], 'and is not listed');
const thrower = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
global.localStorage = thrower;
ok(AS.save(mk('m1', 1)) === true, 'blocked storage -> memory'); ok(Array.isArray(AS.list()), 'list never throws');
delete global.localStorage;

// ---- window.Store backend ----
const store = require('./store.js');
global.Store = (store && store.Store) || global.Store;
if (global.Store) {
  AS.clear(); AS.save(mk('s1', 5)); eq(AS.get('s1') && AS.get('s1').gid, 's1', 'via Store'); eq(AS.list().length, 1, 'list via Store'); AS.clear(); eq(AS.list().length, 0, 'clear via Store');
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
