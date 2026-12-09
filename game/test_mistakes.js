// node game/test_mistakes.js : pure tests for mistakes-core.js (My Mistakes trainer: merge/validate, answer check, Leitner SRS, sessions)
'use strict';
const assert = require('assert');
const Chess = require('./engine.js'), PGN = require('./pgn.js'), RC = require('./review-core.js');
const MC = require('./mistakes-core.js');
let n = 0; const t = (name, fn) => { fn(); n++; };

const fenAfter = (sans) => { let s = Chess.newGame(); for (const x of sans) { const m = PGN.parseSAN(s, x); assert(m, 'bad san ' + x); s = Chess.apply(s, m); } return Chess.toFEN(s, 1 + (sans.length >> 1)); };
const F_B = fenAfter(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4']);           // black to move; Nf6?? allows Qxf7#
const F_W = fenAfter(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6']);    // white to move; Qxf7# missed
const F_0 = PGN.START_FEN;
const DAY = 86400000, NOW = new Date(2026, 11, 8, 15, 0, 0).getTime();

const entries = [
  { v: 1, gid: 'g2', t: NOW, date: NOW - DAY, you: 'w', opp: 'Ann', src: 'lichess',
    mist: [{ i: 6, fen: F_W, side: 'w', played: 'd3', best: 'Qxf7#', bestUci: 'h5f7', kind: 'miss', loss: 60, phase: 'opening' },
      { i: 5, fen: F_B, side: 'b', played: 'Nf6', best: 'g6', bestUci: 'g7g6', kind: 'blunder', loss: 90, phase: 'opening' }] }, // opponent's -> skipped
  { v: 1, gid: 'g1', t: NOW, date: NOW - 5 * DAY, you: 'b', opp: 'Bob',
    mist: [{ i: 5, fen: F_B, side: 'b', played: 'Nf6', best: 'g6', bestUci: 'g7g6', kind: 'blunder', loss: 90 },
      { i: 0, fen: 'not a fen', side: 'b', played: 'e5', best: 'e6', bestUci: 'e7e6', kind: 'mistake' },               // invalid FEN
      { i: 2, fen: F_0, side: 'b', played: 'e4', best: 'Nf6', bestUci: 'g8f6', kind: 'mistake' },                     // not legal (white to move)
      { i: 4, fen: F_B, side: 'b', played: 'g6', best: 'g6', bestUci: 'g7g6', kind: 'inacc' }] },                    // played == best
  { v: 1, gid: 'g3', t: NOW, date: NOW - 2 * DAY, you: 'w', mist: [{ i: 0, fen: F_0, side: 'w', played: 'f3', best: 'e4', bestUci: 'e2e4', kind: 'inacc', alts: ['d2d4', 'zz', 'f2f3'] }] },
  null, { gid: 'nomist' },
];
const tactics = [
  { fen: F_W, best: 'h5f7', played: 'd2d3', cp: 900, ts: NOW - 9 * DAY, gameId: 'g2' }, // duplicate of the g2 analysis item
  { fen: fenAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4']), best: 'f3e5', played: 'b1c3', cp: 300, ts: NOW - 3 * DAY, gameId: 'g9' },
  { fen: F_0, best: 'e2e5', played: 'e2e4', cp: 300, ts: 1 },  // illegal best
  { fen: 'x', best: 'e2e4' }, 'junk',
];
const games = (id) => (id === 'g9' ? { date: NOW - 4 * DAY, opp: 'Cy' } : null);
const items = MC.collect(entries, tactics, { Chess, PGN, games });

t('fixture FENs are real positions', () => {
  assert.strictEqual(F_B, 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3');
  assert.strictEqual(Chess.status(Chess.apply(Chess.fromFEN(F_W), PGN.parseSAN(Chess.fromFEN(F_W), 'Qxf7'))), 'checkmate');
  assert.strictEqual(RC.TACTICS_KEY, 'chessMissedTactics');
});
t('collect: merges, de-duplicates, skips invalid', () => {
  assert.strictEqual(items.length, 4, JSON.stringify(items.map((i) => i.key)));
  const keys = new Set(items.map((i) => i.key)); assert.strictEqual(keys.size, 4);
  // newest game first
  assert.deepStrictEqual(items.map((i) => i.gid), ['g2', 'g3', 'g9', 'g1']);
  const w = items[0];
  assert.strictEqual(w.from, 'analysis'); assert.strictEqual(w.kind, 'miss'); assert.strictEqual(w.best, 'Qxf7#'); assert.strictEqual(w.played, 'd3');
  assert.strictEqual(w.opp, 'Ann'); assert.strictEqual(w.turn, 'w'); assert.strictEqual(w.key, MC.keyOf(F_W, 'h5f7'));
  const b = items.find((i) => i.gid === 'g1');
  assert.strictEqual(b.best, 'g6'); assert.strictEqual(b.kind, 'blunder'); assert.strictEqual(b.turn, 'b'); assert.strictEqual(b.phase, 'opening');
  const tac = items.find((i) => i.gid === 'g9');
  assert.strictEqual(tac.from, 'tactics'); assert.strictEqual(tac.kind, 'miss'); assert.strictEqual(tac.best, 'Nxe5'); assert.strictEqual(tac.played, 'Nc3'); assert.strictEqual(tac.opp, 'Cy');
  const ia = items.find((i) => i.gid === 'g3');
  assert.deepStrictEqual(ia.alts, ['d2d4']); // junk + the played move dropped
});
t('validate: best from SAN only, promotion default, bad input', () => {
  const v = MC.validate({ fen: F_W, best: 'Qxf7+' }, Chess, PGN); assert(v); assert.strictEqual(v.bestUci, 'h5f7');
  const pro = MC.validate({ fen: '8/4P3/8/8/8/8/k7/4K3 w - - 0 1', bestUci: 'e7e8' }, Chess, PGN); assert.strictEqual(pro.bestUci, 'e7e8q'); assert.strictEqual(pro.best, 'e8=Q');
  assert.strictEqual(MC.validate({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', bestUci: 'a1a2' }, Chess, PGN), null);
  assert.strictEqual(MC.validate({ fen: F_W, bestUci: 'h5h8' }, Chess, PGN), null);
  assert.strictEqual(MC.validate(null, Chess, PGN), null);
  assert.strictEqual(MC.validate({ fen: F_W, bestUci: 'h5f7' }, null, PGN), null);
});
t('isCorrect: best UCI, same SAN, alternatives only when listed', () => {
  const w = items[0];
  assert(MC.isCorrect(w, 'h5f7', 'Qxf7#')); assert(MC.isCorrect(w, 'H5F7', '')); assert(MC.isCorrect(w, 'xxxx', 'Qxf7'));
  assert(!MC.isCorrect(w, 'd2d3', 'd3')); assert(!MC.isCorrect(null, 'h5f7'));
  const ia = items.find((i) => i.gid === 'g3');
  assert(MC.isCorrect(ia, 'd2d4', 'd4')); assert(MC.isCorrect(ia, 'e2e4', 'e4')); assert(!MC.isCorrect(ia, 'g1f3', 'Nf3'));
  assert(!MC.isCorrect(items.find((i) => i.gid === 'g1'), 'd7d6', 'd6')); // no alts -> only best
});
t('phaseOf', () => {
  assert.strictEqual(MC.phaseOf(F_0), 'opening');
  assert.strictEqual(MC.phaseOf('8/4P3/8/8/8/8/k7/4K3 w - - 0 1'), 'endgame');
  assert.strictEqual(MC.phaseOf('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 15'), 'middlegame');
});
t('Leitner grade: boxes, intervals, counters, no mutation', () => {
  let r = MC.grade(undefined, false, NOW);
  assert.deepStrictEqual([r.box, r.seen, r.right, r.due], [1, 1, 0, NOW]); // box 1 -> 0 days, due now
  const n1 = MC.grade(undefined, true, NOW); assert.deepStrictEqual([n1.box, n1.right], [2, 1]); // new item (box 1) right first try -> box 2
  const days = [];
  for (let k = 0; k < 6; k++) { r = MC.grade(r, true, NOW); days.push([r.box, Math.round((r.due - MC.dayStart(NOW)) / DAY)]); }
  assert.deepStrictEqual(days, [[2, 1], [3, 3], [4, 7], [5, 21], [5, 21], [5, 21]]);
  assert(MC.learned(r)); assert.strictEqual(r.seen, 7); assert.strictEqual(r.right, 6);
  const frozen = Object.freeze(Object.assign({}, r));
  const w = MC.grade(frozen, false, NOW);
  assert.deepStrictEqual([w.box, w.due, w.seen, w.right], [1, NOW, 8, 6]); assert.strictEqual(frozen.box, 5);
  assert.strictEqual(MC.grade({ box: 99 }, true, NOW).box, 5);
  assert.strictEqual(MC.grade({ box: 0 }, false, NOW).box, 1);
});
t('isDue / counts / filter', () => {
  assert(MC.isDue(undefined, NOW)); assert(MC.isDue({ due: NOW }, NOW)); assert(!MC.isDue({ due: NOW + 1 }, NOW));
  const srs = {}; srs[items[0].key] = { box: 5, due: NOW + 21 * DAY }; srs[items[1].key] = { box: 2, due: NOW + DAY }; srs[items[2].key] = { box: 1, due: NOW - 5 };
  assert.deepStrictEqual(MC.counts(items, srs, NOW), { due: 2, learned: 1, total: 4 });
  assert.deepStrictEqual(MC.counts(items, srs, NOW + 30 * DAY), { due: 4, learned: 1, total: 4 });
  assert.strictEqual(MC.filter(items, { kind: 'blunder' }).length, 1);
  assert.strictEqual(MC.filter(items, { kind: 'miss' }).length, 2);
  assert.strictEqual(MC.filter(items, { kind: 'all', phase: 'opening' }).length, 4);
  assert.strictEqual(MC.filter(items, { gid: 'g3' }).length, 1);
  assert.strictEqual(MC.filter(items, {}).length, 4);
});
t('session: due only, weakest box first, newest first among equals, max n, any-fallback', () => {
  const srs = {}; srs[items[0].key] = { box: 3, due: NOW - 1 }; srs[items[3].key] = { box: 2, due: NOW + DAY };
  const s = MC.session(items, srs, NOW);
  assert.deepStrictEqual(s.map((i) => i.gid), ['g3', 'g9', 'g2']); // new (box 0) newest-first, then box 3; g1 not due
  assert.strictEqual(MC.session(items, srs, NOW, 2).length, 2);
  const all = {}; items.forEach((i, k) => { all[i.key] = { box: 4, due: NOW + (k + 1) * DAY }; });
  assert.strictEqual(MC.session(items, all, NOW).length, 0);
  assert.deepStrictEqual(MC.session(items, all, NOW, 10, { any: true }).map((i) => i.gid), items.map((i) => i.gid));
  const many = []; for (let k = 0; k < 25; k++) many.push({ key: 'k' + k, date: k });
  assert.strictEqual(MC.session(many, {}, NOW).length, MC.SESSION); assert.strictEqual(MC.SESSION, 10);
  assert.strictEqual(MC.session(many, {}, NOW)[0].key, 'k24');
});
t('prune keeps only live keys', () => {
  const srs = { gone: { box: 1 } }; srs[items[0].key] = { box: 2 };
  assert.deepStrictEqual(Object.keys(MC.prune(srs, items)), [items[0].key]);
});
t('kind art map uses the 3D icon names', () => {
  assert.strictEqual(MC.KIND_ART.inacc, 'inaccuracy');
  for (const k of MC.KINDS) assert(require('fs').existsSync(require('path').join(__dirname, 'icons/moves', MC.KIND_ART[k] + '.png')), k);
});
console.log(`test_mistakes: ${n} tests passed`);
