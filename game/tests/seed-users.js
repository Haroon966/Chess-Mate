// Saved data of three made-up players, for the browser tests: newUser, unfinished (one game in progress) and regular (30 finished games,
// 12 of them analysed, so there are mistakes and missed tactics). Games are played by the app's own engine with a fixed random seed.
//   require('./seed-users.js')(now) -> { newUser, unfinished, regular }, each { localStorage key: string }
'use strict';
const Chess = require('../engine.js'), PGN = require('../pgn.js'), RC = require('../review-core.js'), AS = require('../analysis-store.js'), BOTS = require('../bots.js');
const DAY = 86400000;

function rng(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function playGame(rand, plies) {
  const states = [Chess.newGame()], mv = [], res = [];
  for (let i = 0; i <= plies; i++) {
    const s = states[i], over = !Chess.legal(s).length, r = over ? [] : Chess.rankMoves(s, 1), top = r[0];
    res.push(top ? { score: top.score, mate: null, move: top.move, depth: 1, pv: [top.move], alts: r.slice(0, 3).map((x) => ({ move: x.move, score: x.score, mate: null, pv: [x.move] })) }
      : { score: -99999, mate: 0, move: null, depth: 0, pv: [], alts: [] });
    if (over || i === plies) break;
    const pick = rand() < 0.12 ? r[Math.floor(rand() * r.length)] : r[Math.floor(rand() * Math.min(3, r.length))];
    mv.push(pick.move); states.push(Chess.apply(s, pick.move));
  }
  return { states, mv, res };
}
const pgnOf = (g, result) => `[White "White"]\n[Black "Black"]\n[Result "${result}"]\n\n` + g.mv.map((m, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + PGN.sanFull(m, g.states[i])).join(' ') + ' ' + result;

module.exports = function seed(now) {
  now = now || Date.now();
  const coach = JSON.stringify({ setup: true, off: false, voice: 'en', cap: 'en', muted: true, volume: 0 });
  const newUser = {};
  const unfinished = { chessCoach: coach };
  { const g = playGame(rng(5), 12);
    unfinished.chessGameV1 = JSON.stringify({ v: 1, ana: false, id: 'inprogress', mode: 'bot', bot: 'riya', human: 'w', color: 'w', tc: null, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', flipped: false, moves: g.mv.map((m) => [m.from, m.to, m.promo || null]), clk: null, result: null }); }

  const regular = { chessCoach: coach }, hist = [], idx = [], results = ['1-0', '0-1', '1-0', '1/2-1/2'], rand = rng(42);
  let tactics = [];
  for (let k = 0; k < 30; k++) { // k = 0 is the newest game; it and most of the older ones have no analysis
    const analysed = k >= 1 && k <= 12, g = analysed ? playGame(rand, 50 + (k % 4) * 6) : playGame(rand, 16 + (k % 5) * 4);
    const rec = { id: 'g' + k, date: now - k * DAY - 3 * 3600000, pgn: pgnOf(g, results[k % 4]), result: results[k % 4], bot: BOTS[k % 5].id, color: k % 2 ? 'b' : 'w', moves: g.mv.length, mode: 'bot', tc: k % 3 ? '10+0' : null, reason: null };
    hist.push(rec);
    if (!analysed) continue;
    const rc = RC.build(g.states, g.mv, g.res, { youColor: rec.color, sanFull: PGN.sanFull, Chess });
    const e = AS.build({ gid: rec.id, rec, states: g.states, mv: g.mv, res: g.res, rc, you: rec.color, lvl: 'quick', engine: 'builtin' });
    e.t = now - k * DAY; regular['chessAna:' + rec.id] = JSON.stringify(e); idx.push({ gid: rec.id, t: e.t });
    tactics = RC.mergeTactics(tactics, RC.missedTactics(g.states, g.mv, g.res, rc, { gameId: rec.id, ts: e.t }), { replaceGameId: rec.id });
  }
  Object.assign(regular, { chessHistory: JSON.stringify(hist), chessAnaIdx: JSON.stringify(idx), chessMissedTactics: JSON.stringify(tactics),
    chessCoachProgress: JSON.stringify({ v: 2, done: { pawn: 1, rook: 1, bishop: 1 }, step: {}, stars: { pawn: 3 }, xp: 60 }),
    chessPuzzlesV1: JSON.stringify({ v: 1, rating: 1180, streak: 2, best: 6, played: 24, done: {}, cur: null }) });
  return { newUser, unfinished, regular };
};
if (require.main === module) { const s = module.exports(); for (const u of Object.keys(s)) console.log(u, Object.keys(s[u]).length, 'keys,', JSON.stringify(s[u]).length, 'chars; missed tactics', (JSON.parse(s[u].chessMissedTactics || '[]')).length); }
