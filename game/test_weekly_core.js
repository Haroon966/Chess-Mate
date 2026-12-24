// Weekly report tests: weeks, counting, trend, storage, backup.  Run: node test_weekly_core.js   (runs itself in three time zones)
if (!process.env.WK_CHILD) {
  const { spawnSync } = require('child_process'); let bad = 0;
  for (const tz of ['Asia/Karachi', 'America/New_York', 'Pacific/Auckland']) { const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: tz, WK_CHILD: '1' }), stdio: 'inherit' }); if (r.status) bad++; }
  process.exit(bad ? 1 : 0);
}
const W = require('./weekly-core.js'), V = require('./weekly.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const D = (y, m, d, h, mi) => new Date(y, m - 1, d, h || 0, mi || 0).getTime();

// ---- weeks: Monday 00:00 local time ----
eq(W.weekStart(D(2026, 12, 24, 22)), D(2026, 12, 21), 'Thursday belongs to Monday 21 December');
eq(W.weekStart(D(2026, 12, 21, 0, 0)), D(2026, 12, 21), 'Monday 12:00 AM starts the week');
eq(W.weekStart(D(2026, 12, 20, 23, 59)), D(2026, 12, 14), 'Sunday 11:59 PM is still the week before');
for (const [y, m, d] of [[2026, 3, 9], [2026, 11, 2], [2026, 4, 6], [2026, 9, 28], [2027, 1, 4]]) { // around changes of clocks (US, New Zealand) and the new year
  const s = D(y, m, d); eq(W.weekStart(s), s, 'Monday ' + s); eq(W.weekStart(s - 60000), W.addWeeks(s, -1), 'the minute before'); eq(new Date(W.addWeeks(s, -1)).getHours(), 0, 'midnight stays midnight'); }

const NOW = D(2026, 12, 24, 22), g = (d, m, c, x) => Object.assign({ d, m, c: c || {} }, x);
const rep = (totals, records, now) => W.report({ totals, records: records || [], now: now || NOW });
const rec = (id, date, x) => Object.assign({ id, date, mode: 'bot', color: 'w', moves: 40 }, x);

// ---- empty, one game, last week ----
let r = rep({}, []);
eq([r.week, r.total, r.reviewed, r.top, r.trend], ['this', 0, 0, null, null], 'no games at all'); ok(/No games this week/.test(V.html(r, [])), 'empty text');
r = rep(null, null); eq(r.total, 0, 'missing data is an empty week');
r = rep({ a: g(D(2026, 12, 22), 30, { 'missed-mate': 1, 'allowed-fork': 1 }) }, []);
eq([r.reviewed, r.top], [1, null], 'each cause once: no most common mistake');
r = rep({ a: g(D(2026, 12, 22), 30, { 'missed-mate': 1, 'allowed-fork': 3 }, { u: 2 }) }, []);
eq([r.top.code, r.top.n, r.trend.kind, r.unproven], ['allowed-fork', 3, 'few', 2], 'one game: a most common mistake, but no trend'); ok(/too few games to tell/.test(V.html(r, [])), 'and the page says so');
r = rep({ a: g(D(2026, 12, 20, 23, 59), 30, { 'allowed-fork': 2 }) }, []); eq([r.week, r.reviewed], ['last', 1], 'nothing this week: last week is shown'); ok(/Last week/.test(V.html(r, [])), 'title');
r = rep({ a: g(D(2026, 12, 20), 30, { 'allowed-fork': 2 }) }, [rec('n', D(2026, 12, 23))]); eq([r.week, r.open], ['last', []], 'last week keeps to its own games');
r = rep({}, [Object.assign(rec('k', D(2026, 12, 23)), { variant: 'koth' }), rec('n', D(2026, 12, 23))]); eq(r.open, ['n'], 'games in another mode are not offered for review');
r = rep({ a: g(D(2026, 12, 10), 30, { 'allowed-fork': 2 }) }, []); eq([r.week, r.total], ['this', 0], 'two weeks ago is not shown');
r = rep({ a: g(D(2026, 12, 28), 30, { 'allowed-fork': 2 }) }, []); eq(r.total, 0, 'a game dated next week does not count');

// ---- which games count, reviewed or not ----
r = rep({ a: g(D(2026, 12, 22), 30) }, [rec('a', D(2026, 12, 22)), rec('b', D(2026, 12, 23)), rec('c', D(2026, 12, 24)), rec('old', D(2026, 12, 1)), rec('two', D(2026, 12, 23), { mode: 'two' }),
  rec('watch', D(2026, 12, 23), { mode: 'import', color: null }), rec('imp', D(2026, 12, 21), { mode: 'import', color: 'b' }), rec('cam', D(2026, 12, 21, 5), { mode: 'import', src: 'camera', color: 'w' }), rec('tiny', D(2026, 12, 23), { moves: 1 })]);
eq([r.total, r.reviewed, r.open], [5, 1, ['c', 'b', 'cam', 'imp']], 'imports and camera games with a side count; watched and two-player games do not');
ok(/1 of your 5 games is reviewed/.test(V.html(r, [])) && /Review the other 4 games/.test(V.html(r, [])), 'offers to review the others');
r = rep({ a: g(D(2026, 12, 22), 30, { 'allowed-fork': 2 }), b: g(D(2026, 12, 22), 40, {}, { o: 1 }) }, []); eq([r.reviewed, r.old, r.games, r.moves], [2, 1, 1, 30], 'a review without causes is counted as such and left out of the numbers');
r = rep({ a: g(D(2026, 12, 22), 30, { nonsense: 9, 'allowed-fork': 2 }) }, []); eq(r.top.code, 'allowed-fork', 'unknown codes are ignored');

// ---- trend: per 100 of your own moves, not totals ----
const wk = (n, d0, m, code, per) => { const o = {}; for (let i = 0; i < n; i++) o['g' + d0 + '_' + i] = g(d0 + i * 3600000, m, per[i] ? { [code]: per[i] } : {}); return o; };
const before = (n, m, per) => wk(n, D(2026, 12, 1), m, 'left-undefended', per);
r = rep(Object.assign(wk(10, D(2026, 12, 21), 40, 'left-undefended', [1, 1]), before(10, 40, [3, 3, 3, 3, 2, 2, 2, 2, 2, 2]))); eq(r.trend.kind, 'rarer', '2 in 400 moves after 24 in 400'); ok(/getting rarer: 0.5 per 100 of your moves this week, 6 in the 4 weeks before/.test(V.html(r, [])), V.trendText(r));
r = rep(Object.assign(wk(4, D(2026, 12, 21), 40, 'left-undefended', [1, 1]), before(16, 40, Array(8).fill(1)))); eq(r.trend.kind, 'same', '2 after 8 is fewer, but the rate is the same');
r = rep(Object.assign(wk(4, D(2026, 12, 21), 40, 'left-undefended', [1, 1]), before(4, 40, [1, 1, 1]))); eq(r.trend.kind, 'same', '2 after 3 is noise');
r = rep(Object.assign(wk(4, D(2026, 12, 21), 40, 'left-undefended', [4, 4, 4, 3]), before(8, 40, [1, 1, 1]))); eq(r.trend.kind, 'more', '15 in 160 moves after 3 in 320');
r = rep(Object.assign(wk(2, D(2026, 12, 21), 100, 'left-undefended', [1, 1]), before(10, 40, Array(10).fill(3)))); eq(r.trend.kind, 'few', 'two games are too few, however clear the numbers');
r = rep(Object.assign(wk(5, D(2026, 12, 21), 10, 'left-undefended', [1, 1]), before(10, 40, Array(10).fill(3)))); eq(r.trend.kind, 'few', '50 moves are too few');
r = rep(Object.assign(wk(5, D(2026, 12, 21), 40, 'left-undefended', [1, 1]), before(2, 40, [5, 5]))); eq(r.trend.kind, 'few', 'too few games before');
// noise: a player who does not change must seldom be told so (the whole report, with the most common cause picked each time)
{ let z = 7; const rnd = () => { z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const codes = Object.keys(W.DID).slice(0, 8), p = [0.02, 0.015, 0.012, 0.01, 0.008, 0.006, 0.004, 0.004], cnt = { rarer: 0, more: 0, same: 0, few: 0 }, N = 1500;
  for (let i = 0; i < N; i++) { const t = {}, add = (n, d0) => { for (let j = 0; j < n; j++) { const c = {}; for (let m = 0; m < 35; m++) codes.forEach((k, a) => { if (rnd() < p[a]) c[k] = (c[k] || 0) + 1; }); t[d0 + '_' + j] = g(d0 + j, 35, c); } }; add(3 + (i % 10), D(2026, 12, 22)); add(3 + (i % 37), D(2026, 12, 3)); const x = rep(t); if (x.trend) cnt[x.trend.kind]++; }
  ok(cnt.few === 0 && (cnt.rarer + cnt.more) / N < 0.06, 'false trends for an unchanged player: ' + JSON.stringify(cnt)); if (process.env.TZ === 'Asia/Karachi') console.log('  unchanged player, 1500 weeks:', JSON.stringify(cnt)); }

// ---- the sentence for Home ----
const store = {}; globalThis.Store = { get: (k) => (k in store ? store[k] : null), set: (k, v) => { store[k] = String(v); return true; }, remove: (k) => { delete store[k]; }, getJSON: (k, d) => (k in store ? JSON.parse(store[k]) : d) };
eq(W.sentence(NOW), null, 'nothing stored: null');
store.chessWeekly = JSON.stringify({ a: g(D(2026, 12, 22), 30, { 'allowed-fork': 3 }) }); eq(W.sentence(NOW), 'This week you most often allowed an attack on two pieces at once: 3 times in 1 reviewed game.', 'one sentence');
store.chessWeekly = 'broken'; eq(W.sentence(NOW), null, 'broken data: null'); delete store.chessWeekly;

// ---- stored with the analysis ----
const X = require('./review-explain.js'), AS = require('./analysis-store.js'), C = require('./engine.js'), P = require('./pgn.js'), RC = require('./review-core.js');
X.CAUSES.forEach((c) => ok(W.DID[c], 'a text for ' + c)); eq(Object.keys(W.DID).filter((c) => !X.CAUSES.includes(c)), [], 'no text without a cause');
const PG = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0', G = P.parse(PG), st = [G.start]; G.moves.forEach((m) => st.push(C.apply(st[st.length - 1], m)));
const res = st.map((s, i) => ({ score: 0, mate: null, move: G.moves[i] || null, depth: 8, pv: G.moves[i] ? [G.moves[i]] : [], alts: [] }));
const g6 = C.legal(st[5]).find((m) => m.from === 14 && m.to === 22); Object.assign(res[5], { score: -60, move: g6, pv: [g6] }); Object.assign(res[6], { score: 9000, mate: 1 }); Object.assign(res[7], { score: -99999, mate: 0, move: null, pv: [] });
const today = Date.now(), mk = (gid, you, x) => AS.build(Object.assign({ gid, rec: { id: gid, date: today, pgn: PG, result: '1-0', color: you, mode: you ? 'import' : 'two', moves: 7 }, states: st, mv: G.moves, res, rc: RC.build(st, G.moves, res, { youColor: you, sanFull: P.sanFull }), you }, x));
delete globalThis.ReviewExplain; const older = mk('older', 'b'); ok(!('cause' in older.mist[0]), 'without review-explain.js no cause is stored');
globalThis.ReviewExplain = X; const e = mk('new', 'b'); eq(e.mist[0].cause, 'ignored-threat', 'cause stored (the mate was already threatened)');
const all = () => JSON.parse(store.chessWeekly || '{}');
AS.save(e); eq(all().new, { d: today, m: 3, c: { 'ignored-threat': 1 } }, 'weekly totals'); AS.save(e); eq(Object.keys(all()), ['new'], 'a second review replaces the first');
AS.save(mk('white', 'w')); eq(all().white.m, 4, 'four white moves');
AS.save(mk('watch', null)); ok(!('watch' in all()), 'a game that was only watched is not counted');
AS.save(mk('white', null)); ok(!('white' in all()), 'side changed to "just watching": taken out again');
AS.save(older); eq(all().older.o, 1, 'older analysis: causes not known'); eq(AS.causesMissing(0), ['older'], 'found');
{ const f = AS.causeSteps('older'); while (f()); eq([AS.get('older').mist[0].cause, all().older.c, all().older.o], ['ignored-threat', { 'ignored-threat': 1 }, undefined], 'worked out from the stored lines'); eq(AS.causesMissing(0), [], 'nothing left'); }
{ const b = mk('bare', 'b'); delete b.mist[0].cause; b.pack.r = []; AS.save(b); const f = AS.causeSteps('bare'); while (f()); eq([all().bare.o, AS.causesMissing(0)], [1, []], 'lines missing: left out, counted as such and not tried again'); }
AS.remove('bare'); ok(!('bare' in all()), 'removed with its analysis');
for (let i = 0; i < 60; i++) { const x = JSON.parse(JSON.stringify(e)); x.gid = 'h' + i; x.t = today + 1e6 + i; AS.save(x); }
eq([AS.list().length, Object.keys(all()).length], [40, 62], '60 more games: 40 analyses are kept, the totals of all of them'); ok(store.chessWeekly.length < 62 * 90, 'small: ' + store.chessWeekly.length + ' characters');
eq(W.positions(AS.list(), 'ignored-threat', W.weekStart(today), W.addWeeks(W.weekStart(today), 1)).length, 40, 'positions of the week');
{ const x = JSON.parse(JSON.stringify(e)); x.gid = 'ancient'; x.date = today - 100 * 86400000; AS.save(x); ok(!('ancient' in all()), 'games of long ago are not kept in the totals'); }

console.log(`weekly report (${process.env.TZ}): ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
