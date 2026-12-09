// node game/test_clock.js - chess clock core (clock-core.js): presses, increments, delays, stages, flag, pause, formatting, storage.
const C = require('./clock-core.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const cfg = (stages, p2) => ({ name: 'T', same: !p2, p: [stages, p2 || stages] });

// ---- formatting ----
ok(C.fmt(300000) === '5:00', 'fmt 5:00');
ok(C.fmt(299001) === '5:00' && C.fmt(299000) === '4:59', 'whole seconds round up');
ok(C.fmt(10000) === '0:10', 'fmt 10 s');
ok(C.fmt(9999) === '0:09.9' && C.fmt(9400) === '0:09.4' && C.fmt(9449) === '0:09.4', 'tenths under 10 s');
ok(C.fmt(50) === '0:00.0' && C.fmt(0) === '0:00.0' && C.fmt(-5) === '0:00.0', 'zero / negative');
ok(C.fmt(5400000) === '1:30:00' && C.fmt(3600000) === '1:00:00', 'hours');
ok(C.tcName(180, 2, 'fischer') === '3 min | 2 sec' && C.tcName(60, 0, 'none') === '1 min' && C.tcName(5400, 30, 'fischer') === '90 min | 30 sec', 'tc names');
ok(C.PRESETS.map((p) => p.name).join(',') === '1 min,1 min | 1 sec,2 min | 1 sec,3 min,3 min | 2 sec,5 min,5 min | 5 sec,10 min,15 min | 10 sec,20 min,30 min,60 min,90 min | 30 sec', 'preset list');

// ---- start: the first press starts the OTHER clock ----
let s = C.create(cfg([{ t: 60, mode: 'none' }]));
ok(!s.started && s.active === null && C.remaining(s, 0, 0) === 60000, 'idle');
ok(!C.pause(s, 0), 'cannot pause before start');
ok(C.press(s, 1, 1000) && s.active === 0 && s.white === 0 && s.moves[1] === 0, 'top presses first: bottom is White and runs');
ok(C.remaining(s, 0, 4000) === 57000 && C.remaining(s, 1, 4000) === 60000, 'only the active clock runs');
ok(!C.press(s, 1, 4000), 'waiting side press ignored');
ok(C.press(s, 0, 4000) && s.active === 1 && s.moves[0] === 1 && s.rem[0] === 57000, 'move ends, opponent runs');
ok(C.press(s, 1, 6500) && s.moves[1] === 1 && s.rem[1] === 57500, 'second move');

// ---- pause / resume ----
ok(C.pause(s, 7500) && s.paused, 'pause');
ok(C.remaining(s, 0, 60000) === 56000, 'paused time frozen');
ok(!C.press(s, 0, 60000), 'press while paused ignored');
ok(C.resume(s, 100000) && C.remaining(s, 0, 101000) === 55000, 'resume continues from the pause');

// ---- flag ----
s = C.create(cfg([{ t: 5, mode: 'none' }]));
C.press(s, 0, 0); // top (player 1) is White
ok(C.tick(s, 4999) === null, 'no flag yet');
ok(C.isLow(s, 1, 4000), 'low under 10 s');
ok(C.tick(s, 5000) === 1 && s.flag === 1 && C.remaining(s, 1, 9000) === 0, 'flag at 0');
ok(!C.press(s, 1, 9000) && !C.pause(s, 9000) && C.remaining(s, 0, 9000) === 5000, 'nothing after flag');
s = C.create(cfg([{ t: 5, mode: 'none' }])); C.press(s, 0, 0);
ok(!C.press(s, 1, 6000) && s.flag === 1 && s.moves[1] === 0, 'late press flags instead of moving');

// ---- Fischer ----
s = C.create(cfg([{ t: 180, mode: 'fischer', a: 2 }]));
C.press(s, 1, 0); C.press(s, 0, 10000);
ok(s.rem[0] === 172000, 'Fischer +2 after the move');
C.press(s, 1, 10500);
ok(s.rem[1] === 181500, 'Fischer can grow the clock');
ok(!C.isLow(C.create(cfg([{ t: 180 }])), 0, 0), 'not low at start');
s = C.create(cfg([{ t: 600 }])); C.press(s, 1, 0);
ok(C.isLow(s, 0, 541000) && !C.isLow(s, 0, 539000), '10% of base counts as low');

// ---- simple (US) delay ----
s = C.create(cfg([{ t: 60, mode: 'delay', a: 5 }]));
C.press(s, 1, 0);
ok(C.remaining(s, 0, 4000) === 60000 && C.delayLeft(s, 0, 4000) === 1000, 'delay runs first');
ok(C.remaining(s, 0, 8000) === 57000, 'main time after delay');
C.press(s, 0, 3000); // the reads above do not change state
ok(s.rem[0] === 60000 && s.moves[0] === 1, 'move inside the delay costs nothing');
C.press(s, 1, 3000); C.press(s, 0, 11000);
ok(s.rem[0] === 57000, 'delay then 3 s of main time');

// ---- Bronstein ----
s = C.create(cfg([{ t: 60, mode: 'bronstein', a: 5 }]));
C.press(s, 1, 0); C.press(s, 0, 3000);
ok(s.rem[0] === 60000, 'Bronstein gives back all of a short move');
C.press(s, 1, 3000); C.press(s, 0, 13000);
ok(s.rem[0] === 55000, 'Bronstein gives back at most the delay');

// ---- multi-stage: 40 moves in 90 min, then 30 min, +30 s from move 1 ----
const fide = [{ t: 5400, m: 40, mode: 'fischer', a: 30 }, { t: 1800, mode: 'fischer', a: 30 }];
s = C.create(cfg(fide));
ok(s.cfg.p[0][1].m === 0 && s.cfg.p[0][0].m === 40, 'last stage = rest of the game');
let now = 0; C.press(s, 1, now);
for (let i = 0; i < 39; i++) { now += 1000; C.press(s, 0, now); now += 1000; C.press(s, 1, now); }
ok(s.stage[0] === 0 && s.moves[0] === 39 && s.rem[0] === 5400000 + 39 * 29000, '39 moves still in stage 1');
now += 1000; C.press(s, 0, now);
ok(s.stage[0] === 1 && s.moves[0] === 40 && s.rem[0] === 5400000 + 40 * 29000 + 1800000, 'move 40 adds the next stage time');
ok(s.stage[1] === 0, 'opponent stage independent');
for (let i = 0; i < 5; i++) { now += 1000; C.press(s, 1, now); now += 1000; C.press(s, 0, now); }
ok(s.stage[0] === 1 && s.moves[0] === 45, 'stays in the last stage');

// three stages, different per player (handicap)
s = C.create(cfg([{ t: 10, m: 2 }, { t: 20, m: 1 }, { t: 30 }], [{ t: 100 }]));
ok(!s.cfg.same && s.rem[1] === 100000 && s.rem[0] === 10000, 'per-player configs');
C.press(s, 1, 0); C.press(s, 0, 1000); C.press(s, 1, 1000); C.press(s, 0, 2000);
ok(s.stage[0] === 1 && s.rem[0] === 28000, 'stage 2 after 2 moves');
C.press(s, 1, 2000); C.press(s, 0, 3000);
ok(s.stage[0] === 2 && s.rem[0] === 57000, 'stage 3 after 1 more move');
ok(s.cfg.p[1].length === 1 && s.stage[1] === 0, 'other player single stage');

// skew (device slept with the page hidden)
s = C.create(cfg([{ t: 60 }])); C.press(s, 1, 0); C.skew(s, 5000);
ok(C.remaining(s, 0, 1000) === 54000, 'skew counts missed time');

// ---- config normalisation / storage ----
const n = C.normCfg({ name: '', p: [[{ t: 0, mode: 'bogus', a: 9 }]] });
ok(n && n.p[0][0].t === 1 && n.p[0][0].mode === 'none' && n.p[0][0].a === 0 && n.same, 'normCfg clamps');
ok(C.normCfg({ p: [] }) === null && C.normCfg(null) === null, 'normCfg rejects junk');
let o = C.normSettings(null);
ok(o.sel === 'p5' && o.theme === 'green' && o.sound && !o.full, 'defaults');
o = C.normSettings({ sel: 'nope', hidden: ['p1', 'zzz'], theme: 'pink', custom: [{ name: 'X', p: [[{ t: 30 }]] }] });
ok(o.sel === 'p1-1' && o.hidden.join() === 'p1' && o.theme === 'green' && o.custom.length === 1 && o.custom[0].id, 'normSettings repairs');
ok(C.find(o, 'p1') === null && C.find(o, o.custom[0].id).name === 'X', 'hidden presets not selectable');
// migration from the v1 page (chessClockCfg / chessClockPresets)
const v1 = (t, inc) => [{ m: 0, t, mode: inc ? 'fischer' : 'none', a: inc, s: 1 }];
o = C.migrate({ w: v1(180, 2), b: v1(180, 2), sep: false, theme: 'blue', snd: false }, [{ name: 'Mine', cfg: { w: v1(45, 0), b: v1(90, 0), sep: true } }]);
ok(o.sel === 'p3-2' && o.theme === 'blue' && !o.sound, 'migrate selects the matching preset');
ok(o.custom.length === 1 && o.custom[0].name === 'Mine' && !o.custom[0].same && o.custom[0].p[1][0].t === 90, 'migrate saved presets');
o = C.migrate({ w: v1(420, 3), b: v1(420, 3), sep: false, theme: 'purple' }, null);
ok(o.custom[0].name === 'Previous clock' && o.sel === o.custom[0].id && o.theme === 'green', 'migrate unknown current clock');
ok(C.migrate(null, null).sel === 'p5', 'migrate nothing');

// ---- game keys (Play -> Friend / game.html?tc=) ----
ok(C.keyOf(C.PRESETS[4]) === '3+2' && C.keyOf(C.PRESETS[0]) === '1+0', 'preset keys stay in the old form');
ok(C.fromKey('3+2').p[0][0].a === 2 && C.fromKey('3+2').name === '3 min | 2 sec' && C.fromKey('none') === null && C.fromKey('junk') === null && C.fromKey('0+5') === null, 'fromKey simple');
const multi = C.normCfg({ name: 'Club | 40', same: false, p: [fide, [{ t: 45, mode: 'delay', a: 5 }]] });
const mk = C.keyOf(multi), back = C.fromKey(mk);
ok(mk.startsWith('x:') && !/[\s&?#]/.test(mk), 'custom key is URL safe');
ok(back && back.name === 'Club | 40' && !back.same && JSON.stringify(back.p) === JSON.stringify(multi.p), 'custom key round trip');
ok(C.fromKey('x:%7Bbad') === null, 'bad custom key');
o = C.normSettings({ custom: [multi], selFriend: 'nope' });
ok(o.selFriend === 'none', 'selFriend defaults to no clock');
ok(C.idOfKey(o, '15+10') === 'p15-10' && C.idOfKey(o, mk) === o.custom[0].id && C.idOfKey(o, 'none') === null, 'idOfKey');
ok(C.normSettings({ selFriend: 'p3-2' }).selFriend === 'p3-2', 'selFriend kept');
ok(C.normSettings({ selBot: 'p10' }).selBot === 'p10' && C.normSettings({ selBot: 'zz' }).selBot === undefined && C.normSettings({ selBot: 'none' }).selBot === 'none', 'selBot kept / dropped');

console.log(`clock: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
