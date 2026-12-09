// node game/test_rating.js - player rating (rating.js): Elo core, idempotency, history bootstrap, reset, suggestion.
const path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// fake browser: in-memory localStorage + Store + BOTS on a shared global, then load rating.js into it
const mem = {};
global.window = global;
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, key: (i) => Object.keys(mem)[i], get length() { return Object.keys(mem).length; } };
const events = []; global.dispatchEvent = (e) => events.push(e); global.CustomEvent = function (t, o) { this.type = t; this.detail = o && o.detail; };
global.BOTS = require('./bots.js');
require('./store.js');
const R = require('./rating.js'), C = R.core;
const BOT = (id) => BOTS.find((b) => b.id === id);
const PGN_START = () => 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 7';

// ---- core maths ----
ok(Math.abs(C.expected(800, 800) - 0.5) < 1e-9, 'equal ratings expect 0.5');
ok(C.expected(800, 1200) < 0.1 && C.expected(1200, 800) > 0.9, 'expected score follows the 400-point scale');
ok(C.kOf(0) === 40 && C.kOf(9) === 40 && C.kOf(10) === 32 && C.kOf(30) === 20, 'K factor by games played');
ok(C.scoreOf('1-0', 'w') === 1 && C.scoreOf('1-0', 'b') === 0 && C.scoreOf('0-1', 'b') === 1 && C.scoreOf('1/2-1/2', 'w') === 0.5, 'score from result + colour');
ok(C.scoreOf('*', 'w') === null && C.scoreOf('1-0', null) === null, 'unfinished or colourless games are not rated');

let s = C.fresh();
let r = C.apply(s, { gid: 'a', elo: 800, result: '1-0', color: 'w', t: 1 });
ok(r && r.delta === 20 && Math.round(s.r) === 820 && s.n === 1 && s.w === 1, 'win vs equal bot: +20 while provisional');
r = C.apply(s, { gid: 'a', elo: 800, result: '0-1', color: 'w', t: 2 });
ok(r.again && r.delta === 20 && s.n === 1, 'same game id counted once, earlier change reported');
r = C.apply(s, { gid: 'b', elo: 2100, result: '0-1', color: 'w', t: 3 });
ok(r.delta === 0 && s.l === 1, 'loss to a far stronger bot costs (almost) nothing');
r = C.apply(s, { gid: 'c', elo: 300, result: '1/2-1/2', color: 'b', t: 4 });
ok(r.delta < -10 && s.d === 1, 'draw with a far weaker bot costs points');
ok(C.apply(s, { gid: 'd', elo: 800, result: '*', color: 'w' }) === null && s.n === 3, 'unfinished game ignored');
ok(C.apply(s, { gid: 'e', result: '1-0', color: 'w' }) === null, 'missing bot rating ignored');
const lo = C.fresh(); lo.r = 105; C.apply(lo, { gid: 'x', elo: 100, result: '0-1', color: 'w' });
ok(lo.r === 100, 'rating never drops below 100');
ok(C.normalize({ v: 1, r: 'x' }).r === C.START && C.normalize(null).n === 0, 'bad stored state falls back to fresh');

// ---- suggestion ----
ok(C.suggest(800, BOTS).elo === 900, '800 player gets the 900 bot (one small step up)');
ok(C.suggest(100, BOTS).elo === 300 && C.suggest(2900, BOTS).elo === 2100, 'suggestion clamps to the roster ends');

// ---- storage layer: bootstrap from existing history ----
const H = (id, t, bot, result, color, mode) => Store.history.add({ id, date: t, result, bot, color, mode: mode || 'bot', moves: 20 });
H('g1', 1000, 'cyrus', '1-0', 'w');
H('g2', 2000, 'chloe', '0-1', 'w');
H('g3', 3000, null, '1-0', 'w', 'two');           // two-player: never rated
H('g4', 4000, 'cyrus', '0-1', 'b');
let st = R.state();
ok(st.n === 3 && st.w === 2 && st.l === 1, 'first use replays the bot games already in history');
ok(st.pts.map((p) => p.gid).join() === 'g1,g2,g4', 'replayed oldest first, two-player skipped');
ok(R.fmt(st).endsWith('?'), 'provisional rating shown with ?');

// ---- record(): a new game after it was added to history (the app's order) ----
H('g5', 5000, 'tariq', '1-0', 'w');
const before = Math.round(R.state().r) ; // state() syncs g5 already: record must still return its change
const ev0 = events.length;
r = R.record({ gid: 'g6', t: 6000, bot: 'tariq', elo: BOT('tariq').elo, result: '1-0', color: 'w' });
ok(r && r.delta > 0 && r.provisional && r.n === 5, 'record returns change, provisional flag and count');
ok(events.length === ev0 + 1 && events[events.length - 1].type === 'chess:rating', 'chess:rating event on a new rated game');
H('g7', 7000, 'tariq', '0-1', 'w');
r = R.record({ gid: 'g7', t: 7000, bot: 'tariq', elo: BOT('tariq').elo, result: '0-1', color: 'w' });
ok(r && r.delta < 0 && !r.again, 'game already in history is applied by record itself (sync skips it)');
const again = R.record({ gid: 'g7', t: 7000, bot: 'tariq', elo: BOT('tariq').elo, result: '0-1', color: 'w' });
ok(again && again.delta === r.delta && R.state().n === 6, 'recording the same game twice changes nothing');
ok(before > 0, 'sanity');

// ---- reset: older games never come back ----
R.reset();
st = R.state();
ok(st.n === 0 && Math.round(st.r) === C.START, 'reset starts again from 800 and history is not replayed');
H('g8', Date.now() + 1000, 'sam', '1-0', 'w');
ok(R.state().n === 1, 'games after a reset count');

// ---- provisional ends after 10 games ----
for (let i = 0; i < 9; i++) R.record({ gid: 'p' + i, t: Date.now() + 2000 + i, bot: 'cyrus', elo: 700, result: '1/2-1/2', color: 'w' });
st = R.state();
ok(st.n === 10 && !R.fmt(st).endsWith('?') && st.best === st.r, 'settled after 10 games, best starts at the settled rating');

// ---- edge cases ----
const wipe = () => Object.keys(mem).forEach((k) => delete mem[k]);
const HX = (o) => Store.history.add(Object.assign({ mode: 'bot', moves: 20, color: 'w' }, o));
const BLACK_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

// 1/2. takeback or hint used: unrated, also when history is replayed later
wipe();
r = R.record({ gid: 'tb1', t: 10, bot: 'cyrus', elo: 700, result: '1-0', color: 'w', unrated: 'takeback used', plies: 20 });
ok(r && r.unrated === 'takeback used' && R.state().n === 0, 'takeback game is unrated, reason returned');
HX({ id: 'tb1', date: 10, bot: 'cyrus', result: '1-0', unrated: 'takeback used' });
HX({ id: 'hn1', date: 11, bot: 'cyrus', result: '1-0', unrated: 'hint used' });
ok(Store.history.get('tb1').unrated === 'takeback used', 'history keeps the unrated reason');
ok(R.state().n === 0, 'unrated games in history are never replayed');

// 4. aborted: the player made no move (also with a FEN where Black moves first)
ok(C.myMoves(1, 'w', 'b') === 0 && C.myMoves(1, 'b', 'b') === 1 && C.myMoves(2, 'b', 'w') === 1 && C.myMoves(0, 'w', 'w') === 0, 'player move count from plies + first mover');
r = R.record({ gid: 'ab1', t: 12, bot: 'cyrus', elo: 700, result: '1-0', color: 'b', plies: 1 });
ok(r && r.unrated === 'game aborted' && R.state().n === 0, 'bot moved first, player resigned: aborted');
HX({ id: 'ab2', date: 13, bot: 'cyrus', result: '1-0', color: 'b', moves: 1 });
HX({ id: 'ab3', date: 14, bot: 'cyrus', result: '0-1', color: 'w', moves: 0 });
ok(R.state().n === 0, 'aborted games in history are not replayed');
r = R.record({ gid: 'ok1', t: 15, bot: 'cyrus', elo: 700, result: '0-1', color: 'w', plies: 1 });
ok(r && r.delta < 0 && R.state().n === 1, 'one move of yours then a loss: rated');

// 5. custom start position: unrated in record() and in the replay (PGN SetUp/FEN header)
r = R.record({ gid: 'fen1', t: 16, bot: 'cyrus', elo: 700, result: '1-0', color: 'b', fen: BLACK_FEN, first: 'b', plies: 10 });
ok(r && r.unrated === 'custom start position', 'custom FEN game unrated');
ok(!C.whyUnrated({ fen: PGN_START(), color: 'w', plies: 4 }), 'the usual start FEN (any move counters) is rated');
HX({ id: 'fen2', date: 17, bot: 'cyrus', result: '0-1', color: 'b', pgn: '[Event "x"]\n[SetUp "1"]\n[FEN "' + BLACK_FEN + '"]\n\n1... e5 0-1' });
ok(C.pgnFen(Store.history.get('fen2').pgn) === BLACK_FEN && R.state().n === 1, 'custom FEN in history not replayed');

// 6. reset by id: a clock set back after the reset does not hide new games; games in history at the reset never count
wipe();
HX({ id: 'old1', date: 100, bot: 'cyrus', result: '1-0' });
R.reset();
const rs = JSON.parse(mem.chessRatingV1);
ok(rs.ignore.join() === 'old1' && rs.since > 0, 'reset stores the ids in history (and the time)');
HX({ id: 'new1', date: 200, bot: 'cyrus', result: '1-0' }); // device clock went back: older than `since`
st = R.state();
ok(st.n === 1 && st.pts[0].gid === 'new1', 'game after the reset counts even with an earlier timestamp; ignored one does not');

// 7. a newer stored version is never overwritten
wipe();
const v2 = { v: 2, r: 1500, n: 40, w: 30, l: 8, d: 2, pts: [], extra: { x: 1 } };
mem.chessRatingV1 = JSON.stringify(v2);
HX({ id: 'nv1', date: 300, bot: 'cyrus', result: '1-0' });
st = R.state();
ok(st.ro && Math.round(st.r) === 1500 && st.n === 40, 'newer version shown read-only');
r = R.record({ gid: 'nv2', t: 301, bot: 'cyrus', elo: 700, result: '1-0', color: 'w' });
ok(r === null && mem.chessRatingV1 === JSON.stringify(v2), 'newer version: record() does not write, data kept as it was');
mem.chessRatingV1 = JSON.stringify({ foo: 1 });
R.state(); ok(mem.chessRatingV1 === JSON.stringify({ foo: 1 }), 'unknown object kept too');

// 8. two tabs: another tab writes between our read and our write -> both games kept
wipe();
const list0 = Store.history.list; let once = true;
Store.history.list = function () {
  if (once) { once = false; R.record({ gid: 'tabB', t: 400, bot: 'cyrus', elo: 700, result: '1-0', color: 'w' }); } // "tab B" finishes a game now
  return list0.apply(this, arguments);
};
r = R.record({ gid: 'tabA', t: 401, bot: 'cyrus', elo: 700, result: '0-1', color: 'w' });
Store.history.list = list0;
st = R.state();
ok(st.n === 2 && st.pts.map((p) => p.gid).sort().join() === 'tabA,tabB' && st.w === 1 && st.l === 1, 'concurrent write from another tab is merged, not overwritten');
ok(r && r.delta < 0 && r.after === Math.round(st.r), 'record reports the change as merged');

// 10/11. re-recording returns the same numbers; a bot no longer in the roster still replays with its stored rating
const a1 = R.record({ gid: 'tabA', t: 401, bot: 'cyrus', elo: 700, result: '0-1', color: 'w' });
ok(a1.again && a1.delta === r.delta && a1.after === r.after && R.state().n === 2, 'restored game: same change, not counted twice');
const a2 = R.record({ gid: 'tabA', t: 401, bot: 'cyrus', elo: 700, result: '1-0', color: 'w', unrated: 'takeback used' });
ok(a2.again && a2.delta === r.delta && R.state().n === 2, 'counted game taken back later: kept as counted, no double count');
HX({ id: 'gone1', date: 500, bot: 'retired-bot', elo: 900, result: '1-0' });
ok(R.state().pts.some((p) => p.gid === 'gone1' && p.elo === 900), 'bot removed from roster: stored elo used');
ok(R.record({ gid: 'nc', t: 600, bot: 'cyrus', elo: 700, result: '1-0', color: null }) === null, 'no player colour: not rated, no crash');

// ---- personality bots (personas.js): their games in history are rated on replay too ----
{
  global.PERSONAS = require('./personas.js').PERSONAS;
  const p = PERSONAS[0];
  const n0 = R.state().n;
  Store.history.add({ id: 'pz1', date: Date.now() + 99999, result: '1-0', bot: p.id, color: 'w', mode: 'bot', moves: 30, pgn: '' });
  const st2 = R.state(), pt = st2.pts.find((x) => x.gid === 'pz1');
  ok(st2.n === n0 + 1 && pt && pt.elo === p.elo, 'persona game replayed from history with the persona elo');
  ok(R.suggest(st2) && BOTS.some((b) => b.id === R.suggest(st2).id), 'suggestion stays in the classic roster');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
