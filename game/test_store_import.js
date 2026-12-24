// node test_store_import.js - Store.history with imported games: extra fields kept, upsert by id, eviction order (imports first),
// own games survive many imports, normal record shape unchanged.
// store.js is run in a vm context with a fake localStorage (without one it falls back to memory, where every write reports
// "not persisted" and the history is trimmed to 30 - that fallback is checked at the end with require()).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, 'store.js'), 'utf8');
const fakeLS = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } }; };
const ctx = { localStorage: fakeLS() }; vm.runInNewContext(SRC, ctx);
const Store = ctx.Store;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const H = Store.history;
const own = (i, d) => ({ id: 'own' + i, date: d, pgn: '1. e4 e5 *', result: '1-0', bot: 'b3', color: 'w', moves: 2, mode: 'bot', tc: '5+0', reason: 'Checkmate' });
const imp = (i, d, x) => Object.assign({ id: 'cc_' + i, date: d, pgn: '1. d4 d5 *', result: '0-1', bot: null, color: 'b', moves: 2, mode: 'import', tc: null, reason: 'Won by resignation',
  src: 'chess.com', url: 'https://www.chess.com/game/live/' + i, white: 'Alice', black: 'Bob', wElo: 1500, bElo: 1480, opp: 'Alice', oppElo: 1500, tcText: '3+0', timeClass: 'blitz' }, x || {});

ok(Store.history && typeof H.add === 'function', 'Store.history loads in node');
H.clear();

// normal record: exact shape unchanged (no extra keys)
H.add(own(0, 1000));
const n0 = H.get('own0');
ok(JSON.stringify(Object.keys(n0)) === JSON.stringify(['id', 'date', 'pgn', 'result', 'bot', 'color', 'moves', 'mode', 'tc', 'reason']), 'normal record keys unchanged: ' + Object.keys(n0));
H.add(Object.assign(own(9, 1001), { junk: 'x', src: '' }));
ok(!('junk' in H.get('own9')) && !('src' in H.get('own9')), 'unknown/empty fields dropped');

// imported record: extra fields kept
H.add(imp(1, 2000));
const r1 = H.get('cc_1');
ok(r1 && r1.mode === 'import' && r1.src === 'chess.com' && r1.url === 'https://www.chess.com/game/live/1', 'src/url kept');
ok(r1.white === 'Alice' && r1.black === 'Bob' && r1.wElo === 1500 && r1.bElo === 1480, 'white/black/elos kept');
ok(r1.opp === 'Alice' && r1.oppElo === 1500 && r1.tcText === '3+0' && r1.timeClass === 'blitz', 'opp/oppElo/tcText/timeClass kept');
ok(r1.bot === null && r1.color === 'b' && r1.tc === null, 'base fields of import');
H.add(imp(2, 2100, { url: null, wElo: null, oppElo: null, tcText: null }));
const r2 = H.get('cc_2');
ok(!('url' in r2) && !('wElo' in r2) && !('oppElo' in r2) && r2.bElo === 1480, 'null extras omitted');

// upsert by id
H.add(imp(1, 2000, { result: '1-0', reason: 'updated' }));
ok(H.list().filter((g) => g.id === 'cc_1').length === 1 && H.get('cc_1').reason === 'updated', 'upsert by id (no duplicate)');
ok(H.list()[0].id === 'cc_2', 'newest first');

// eviction order: imports first (oldest import first), then oldest overall
H.clear();
for (let i = 0; i < 60; i++) H.add(own(i, 10000 + i));
for (let i = 0; i < 40; i++) H.add(imp(i, 5000 + i)); // older than own games
ok(H.list().length === 100, 'exactly at cap: ' + H.list().length);
H.add(own(60, 20000));
ok(H.list().length === 100 && !H.get('cc_0') && H.get('cc_1') && H.get('own0'), 'over cap: oldest import evicted, own games kept');
for (let i = 0; i < 5; i++) H.add(imp(100 + i, 30000 + i)); // newest imports evict the oldest imports, not own games
ok(H.list().length === 100 && H.list().filter((g) => g.mode !== 'import').length === 61, 'new imports evict older imports');
ok(!H.get('cc_1') && !H.get('cc_5') && H.get('cc_6') && H.get('cc_104'), 'oldest imports evicted first');

// own games survive 100+ imports
H.clear();
for (let i = 0; i < 100; i++) H.add(own(i, 10000 + i));
for (let i = 0; i < 150; i++) H.add(imp(i, 50000 + i));
const l = H.list(), owns = l.filter((g) => g.mode === 'bot');
ok(owns.length === 100, 'all 100 own games survive 150 imports: ' + owns.length);
ok(H.get('cc_149'), 'the just-imported game is kept (so its review can open)');
ok(l.length === 101 && l.filter((g) => g.mode === 'import').length === 1, 'only the latest import sits on top of a full own list: ' + l.length);
H.add(own(100, 99999));
ok(H.list().length === 100 && !H.get('cc_149') && H.get('own100'), 'next own game evicts the import first');
ok(!H.get('own0') && H.get('own1'), '101 own games over a cap of 100: the oldest own game goes');
H.add(own(101, 100000));
ok(H.list().length === 100 && !H.get('own1') && H.get('own2'), 'no imports left: oldest own game evicted');

// mixed: imports below cap never evict anything
H.clear();
for (let i = 0; i < 30; i++) H.add(own(i, 1000 + i));
for (let i = 0; i < 70; i++) H.add(imp(i, 500 + i));
ok(H.list().length === 100 && H.list().filter((g) => g.mode === 'bot').length === 30, 'under cap: nothing evicted');
for (let i = 0; i < 80; i++) H.add(imp(200 + i, 3000 + i));
ok(H.list().filter((g) => g.mode === 'bot').length === 30 && H.list().length === 100, 'imports over cap keep the 30 own games');
ok(!H.get('cc_0') && H.get('cc_279'), 'oldest imports gone, newest kept');

H.clear(); ok(H.list().length === 0, 'clear');

// no localStorage (node require / private mode): in-memory fallback, the just-added import still survives the quota trim
const M = require('./store.js').Store.history;
for (let i = 0; i < 40; i++) M.add(own(i, 10000 + i));
M.add(imp('m', 1)); // oldest date of all
ok(M.get('cc_m') && M.get('cc_m').src === 'chess.com', 'memory fallback: imported game kept with extras: ' + M.list().length);
ok(M.list().length <= 31, 'memory fallback: quota trim still applies');
// ReviewHistory.join: imported games link to their review by gid; legacy reviews (no gid) still match on mode + plies + time
const RH = require('./review-history.js'); RH.clear();
const games = [imp('a', 1000, { moves: 40 }), imp('b', 2000, { moves: 40 }), own('x', 3000)];
RH.add({ id: 'rv_cc_a', gid: 'cc_a', t: 9000, mode: 'import', you: 'b', res: '0-1', acc: 77, n: 40, opp: 'Alice (1500) · chess.com' });
RH.add({ id: 'r_old', t: 3500, mode: 'bot', you: 'w', res: '1-0', acc: 60, n: 2, opp: 'Bot' });
const j = RH.join(games);
ok(j.cc_a && j.cc_a.acc === 77 && !j.cc_b, 'import review joins its own game by gid (not the newer game with the same ply count)');
ok(j.ownx && j.ownx.id === 'r_old', 'legacy review joins by mode/plies/time');
ok(/Alice \(1500\) · chess.com/.test(RH.html()) && RH.stats().n === 2, 'html/stats include import reviews');
RH.add({ id: 'rv_cc_a', gid: 'cc_a', t: 9500, mode: 'import', you: 'b', res: '0-1', acc: 80, n: 40 });
ok(RH.list().filter((e) => e.id === 'rv_cc_a').length === 1 && RH.join(games).cc_a.acc === 80, 're-analysing an import updates its one review entry');
RH.clear();

// the weekly totals (weekly-core.js) are part of a backup
{ const wk = { a: { d: 1, m: 30, c: { 'allowed-fork': 2 } } }; Store.setJSON('chessWeekly', wk); const b = JSON.stringify(Store.exportAll()); Store.clearAll(); ok(Store.getJSON('chessWeekly', null) === null, 'weekly totals cleared');
  ok(Store.importAll(b).ok && JSON.stringify(Store.getJSON('chessWeekly', null)) === JSON.stringify(wk), 'weekly totals come back from a backup'); }

console.log(`store-import: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
