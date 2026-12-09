// node game/test_goals.js - daily goal + streak logic (goals.js core and the record() layer with a fake localStorage + clock).
const fs = require('fs'), vm = require('vm'), path = require('path');
const G = require('./goals.js'), C = G.core;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- dates (local calendar) ----
ok(C.dayKey(new Date(2026, 0, 5, 23, 59)) === '2026-01-05', 'dayKey local late evening');
ok(C.dayKey(new Date(2026, 0, 6, 0, 1)) === '2026-01-06', 'dayKey just after midnight');
ok(C.addDays('2026-03-01', -1) === '2026-02-28', 'addDays month back');
ok(C.addDays('2024-03-01', -1) === '2024-02-29', 'addDays leap');
ok(C.addDays('2026-12-31', 1) === '2027-01-01', 'addDays year');
ok(C.addDays('2026-03-29', 1) === '2026-03-30' && C.addDays('2026-10-25', 1) === '2026-10-26', 'addDays across DST change days');

// ---- normalize / defaults ----
let s = C.normalize(null, '2026-12-08');
ok(s.targets.analysis === 1 && s.targets.puzzle === 3 && s.targets.game === 1, 'default targets');
ok(s.day === '2026-12-08' && s.counts.puzzle === 0 && s.streak === 0, 'fresh state');
s = C.normalize({ targets: { analysis: 99, puzzle: -3, game: 'x' } }, '2026-12-08');
ok(s.targets.analysis === 10 && s.targets.puzzle === 0 && s.targets.game === 1, 'targets clamped 0..10');

// ---- event counting + completion ----
const D = '2026-12-08';
s = C.normalize(null, D);
ok(!C.apply(s, 'analysis', D), 'analysis alone does not complete');
ok(!C.apply(s, 'puzzle', D) && !C.apply(s, 'mistake', D), 'two puzzles not yet');
ok(!C.apply(s, 'bogus', D) && s.counts.bogus === undefined, 'unknown kind ignored');
ok(C.progress(s, 'puzzle') === 2, 'mistake counts toward puzzle target');
ok(!C.apply(s, 'lesson', D) && s.counts.lesson === 1, 'lesson counted, no target');
ok(!C.apply(s, 'puzzle', D), 'puzzles met but no game yet');
ok(C.apply(s, 'game', D) === true, 'completes when all targets met');
ok(s.history[D] && s.streak === 1 && s.best === 1 && s.lastDone === D, 'streak started');
ok(C.apply(s, 'game', D) === false && s.streak === 1, 'completes only once a day');

// ---- targets 0 ignored ----
let z = C.normalize({ targets: { analysis: 0, puzzle: 1, game: 0 } }, D);
ok(!C.isComplete(z), 'nothing done yet');
ok(C.apply(z, 'puzzle', D), 'only non-zero targets matter');
z = C.normalize({ targets: { analysis: 0, puzzle: 0, game: 0 } }, D);
C.apply(z, 'game', D);
ok(!C.isComplete(z), 'all-zero targets never complete');
z = C.normalize({ off: true, targets: { analysis: 0, puzzle: 1, game: 0 } }, D);
ok(!C.apply(z, 'puzzle', D), 'goals off never complete');

// ---- day rollover + streak continue / break ----
const quick = { targets: { analysis: 0, puzzle: 1, game: 0 } };
s = C.normalize(quick, '2026-12-01');
C.apply(s, 'puzzle', '2026-12-01');
s = C.normalize(JSON.parse(JSON.stringify(s)), '2026-12-02');
ok(s.day === '2026-12-02' && s.counts.puzzle === 0, 'rollover resets counts');
ok(C.currentStreak(s, '2026-12-02') === 1, 'streak alive the next day before completing');
C.apply(s, 'puzzle', '2026-12-02');
ok(s.streak === 2 && s.best === 2, 'streak continues after a complete yesterday');
C.apply(s, 'puzzle', '2026-12-03');
ok(s.streak === 3, 'apply() rolls over itself');
ok(C.currentStreak(s, '2026-12-05') === 0, 'streak broken after a missed day');
C.apply(s, 'puzzle', '2026-12-05');
ok(s.streak === 1 && s.best === 3, 'new streak starts at 1, best kept');
const wk = C.week(s, '2026-12-05');
ok(wk.length === 7 && wk[6].today && wk[6].done && !wk[5].done && wk[4].done, '7-day dots');

// ---- history trimming (60 days) ----
const h = {}; for (let i = 0; i < 100; i++) h[C.addDays('2026-12-08', -i)] = true;
h['2027-01-01'] = true; h['garbage'] = true;
s = C.normalize({ history: h }, '2026-12-08');
const keys = Object.keys(s.history).sort();
ok(keys.length === 60 && keys[0] === C.addDays('2026-12-08', -59) && keys[59] === '2026-12-08', 'history trimmed to last 60 days: ' + keys.length);

// ---- record() layer with fake localStorage + injected clock (time zone safe: only local Date parts are used) ----
const fakeLS = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const ctx = { localStorage: fakeLS(), console };
ctx.window = undefined; vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'goals.js'), 'utf8'), ctx);
const W = ctx.Goals;
let clock = new Date(2026, 11, 8, 23, 50);
W._setNow(() => clock);
W.record('analysis'); W.record('puzzle'); W.record('puzzle'); W.record('mistake');
let st = W.state();
ok(st.counts.analysis === 1 && st.counts.puzzle === 2 && st.counts.mistake === 1 && !st.history['2026-12-08'], 'persisted counts');
W.record('game');
st = W.state();
ok(st.history['2026-12-08'] && st.streak === 1, 'record() completes day');
clock = new Date(2026, 11, 9, 0, 5); // past local midnight
st = W.state();
ok(st.day === '2026-12-09' && st.counts.game === 0 && st.streak === 1, 'midnight rollover via clock');
W.setTargets({ analysis: 0, puzzle: 1, game: 0 });
W.record('mistake');
st = W.state();
ok(st.streak === 2 && st.targets.puzzle === 1, 'setTargets + streak continues');
W.setTargets({ analysis: 0, puzzle: 0, game: 0 }, true);
ok(W.state().off === true, 'turn goals off');
// derive from storage: today's own games in Store.history count even without events
ctx.localStorage.setItem('chessAnaIdx', JSON.stringify([{ gid: 'a', t: +new Date(2026, 11, 10, 9) }, { gid: 'b', t: +new Date(2026, 11, 9, 9) }]));
ctx.Store = { history: { list: () => [{ id: 1, date: +new Date(2026, 11, 10, 8), mode: 'bot' }, { id: 2, date: +new Date(2026, 11, 10, 8), mode: 'import' }] } };
clock = new Date(2026, 11, 10, 10);
W.setTargets({ analysis: 1, puzzle: 0, game: 1 }, false);
W.record('lesson');
st = W.state();
ok(st.counts.game === 1 && st.counts.analysis === 1, 'derived counts from storage (imports excluded): ' + JSON.stringify(st.counts));
ok(st.history['2026-12-10'] && st.streak === 3, 'derived counts complete the day');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
