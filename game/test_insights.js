// node game/test_insights.js: unit tests for insights-core.js (pure stats + SVG builders behind insights.html)
'use strict';
const assert = require('assert');
const IC = require('./insights-core.js');
let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n', e && e.stack || e); process.exitCode = 1; } };

const DAY = 86400000, T0 = Date.UTC(2026, 0, 1);
// a Contract-A entry
function E(i, o) {
  o = o || {};
  const you = 'you' in o ? o.you : i % 2 ? 'b' : 'w';
  const acc = o.acc != null ? o.acc : 70;
  const ph = o.phase || { opening: 80, middlegame: 60, endgame: 70 };
  const cnt = Object.assign({ brilliant: 0, great: 0, best: 10, excellent: 5, good: 5, book: 4, inacc: 1, mistake: 1, blunder: 0, miss: 0 }, o.counts || {});
  return {
    v: 1, gid: 'g' + i, t: T0 + i * DAY + 1000, date: T0 + i * DAY, you, mode: 'import', src: 'chess.com', opp: 'opp' + i, oppElo: 1200, youElo: 1210,
    result: o.result || '1-0', outcome: 'outcome' in o ? o.outcome : you ? 'win' : null, timeClass: 'timeClass' in o ? o.timeClass : 'blitz', tcText: '3+2', opening: 'opening' in o ? o.opening : null,
    lvl: 'quick', engine: 'builtin', deep: false, n: 60,
    acc: { w: you === 'b' ? 50 : acc, b: you === 'b' ? acc : 50 }, accYou: you ? acc : null, accOpp: you ? 50 : null, perfYou: 1300,
    phase: { w: ph, b: ph }, counts: { w: cnt, b: cnt }, cls: [],
    mist: o.mist || [],
  };
}

t('empty input', () => {
  const s = IC.summary([]);
  assert.strictEqual(s.n, 0); assert.strictEqual(s.acc, null); assert.strictEqual(s.leak, null);
  assert.strictEqual(s.tips.length, 3);
  assert.deepStrictEqual(IC.summary(null).wdl, { win: 0, draw: 0, loss: 0 });
});

t('two-player entries are ignored for you-stats', () => {
  const s = IC.summary([E(1, { you: null }), E(2, { acc: 80 })]);
  assert.strictEqual(s.total, 2); assert.strictEqual(s.n, 1); assert.strictEqual(s.acc, 80);
});

t('accuracy average, W/D/L and score', () => {
  const s = IC.summary([E(1, { acc: 60, outcome: 'win' }), E(2, { acc: 80, outcome: 'loss' }), E(3, { acc: 70, outcome: 'draw' })]);
  assert.strictEqual(s.acc, 70);
  assert.deepStrictEqual(s.wdl, { win: 1, draw: 1, loss: 1 });
  assert.strictEqual(s.score, 50);
});

t('outcome derived from result when missing', () => {
  assert.strictEqual(IC.outcomeOf({ you: 'w', result: '0-1' }), 'loss');
  assert.strictEqual(IC.outcomeOf({ you: 'b', result: '0-1' }), 'win');
  assert.strictEqual(IC.outcomeOf({ you: 'b', result: '1/2-1/2' }), 'draw');
  assert.strictEqual(IC.outcomeOf({ you: null, result: '1-0' }), null);
});

t('trend: last 10 vs previous 10 (by game date)', () => {
  const L = [];
  for (let i = 0; i < 20; i++) L.push(E(i, { acc: i < 10 ? 60 : 75 })); // the newest 10 (i 10..19) are better
  const s = IC.summary(L.reverse());
  assert.deepStrictEqual(s.trend, { recent: 75, prev: 60, delta: 15 });
  assert.strictEqual(IC.summary(L.slice(0, 11)).trend, null); // < 3 previous games: no trend
});

t('phase accuracy uses phase[you]', () => {
  const a = E(1, { you: 'w' }); a.phase = { w: { opening: 90, middlegame: 50, endgame: null }, b: { opening: 10, middlegame: 10, endgame: 10 } };
  const b = E(2, { you: 'b' }); b.phase = { w: { opening: 0, middlegame: 0, endgame: 0 }, b: { opening: 70, middlegame: 70, endgame: 60 } };
  const s = IC.summary([a, b]);
  assert.deepStrictEqual(s.phase, { opening: 80, middlegame: 60, endgame: 60 });
});

t('errors per game and biggest leak sentence', () => {
  const mist = (side) => [{ i: 30, side, kind: 'mistake', loss: 15, phase: 'middlegame' }, { i: 32, side, kind: 'blunder', loss: 30, phase: 'middlegame' }, { i: 8, side, kind: 'inacc', loss: 5, phase: 'opening' }, { i: 60, side: side === 'w' ? 'b' : 'w', kind: 'blunder', loss: 40, phase: 'endgame' }];
  const s = IC.summary([E(1, { you: 'w', counts: { blunder: 1, mistake: 2, miss: 1 }, mist: mist('w') }), E(2, { you: 'w', counts: { blunder: 0, mistake: 1, miss: 0 }, mist: mist('w').slice(0, 1) })]);
  assert.strictEqual(s.perGame.blunder, 0.5); assert.strictEqual(s.perGame.mistake, 1.5); assert.strictEqual(s.perGame.miss, 0.5);
  assert.strictEqual(s.phaseErr.middlegame.count, 3); assert.strictEqual(s.phaseErr.endgame.count, 0); // opponent's errors don't count
  assert.strictEqual(s.leak.phase, 'middlegame');
  assert.strictEqual(s.leak.text, 'Most of your lost points come in the middlegame: 1.5 mistakes per game.');
});

t('leak falls back to weakest phase accuracy when there are no serious errors', () => {
  const s = IC.summary([E(1, { phase: { opening: 90, middlegame: 85, endgame: 55 } })]);
  assert.strictEqual(s.leak.phase, 'endgame'); assert.ok(/endgame at 55%/.test(s.leak.text));
});

t('by colour and by time class', () => {
  const L = [E(1, { you: 'w', outcome: 'win', acc: 80, timeClass: 'rapid' }), E(2, { you: 'b', outcome: 'loss', acc: 60, timeClass: 'blitz' }), E(3, { you: 'b', outcome: 'draw', acc: 70, timeClass: 'blitz' }), E(4, { you: 'w', timeClass: null })];
  const s = IC.summary(L);
  assert.strictEqual(s.byColor.w.n, 2); assert.strictEqual(s.byColor.w.score, 100);
  assert.strictEqual(s.byColor.b.score, 25); assert.strictEqual(s.byColor.b.acc, 65);
  assert.strictEqual(s.byTime.blitz.n, 2); assert.strictEqual(s.byTime.blitz.loss, 1); assert.strictEqual(s.byTime.other.n, 1);
  assert.ok(!s.byTime.bullet);
});

t('openings: min 2 games, worst 3 + best 3 without overlap', () => {
  const L = []; let i = 0;
  const add = (name, outs) => outs.forEach((o) => L.push(E(i++, { opening: name, outcome: o })));
  add('Sicilian Defense', ['loss', 'loss']); add('French Defense', ['loss', 'draw']); add('Caro-Kann Defense', ['draw', 'draw']);
  add('Italian Game', ['win', 'draw']); add('Ruy Lopez', ['win', 'win', 'win']); add('London System', ['win', 'win', 'loss']); add('Single Game', ['loss']);
  const s = IC.summary(L);
  assert.strictEqual(s.openings.all.length, 6);
  assert.deepStrictEqual(s.openings.worst.map((o) => o.name), ['Sicilian Defense', 'French Defense', 'Caro-Kann Defense']);
  assert.strictEqual(s.openings.worst[0].name, 'Sicilian Defense'); assert.strictEqual(s.openings.worst[0].score, 0);
  assert.strictEqual(s.openings.best[0].name, 'Ruy Lopez'); assert.strictEqual(s.openings.best[0].score, 100);
  const names = new Set(s.openings.worst.concat(s.openings.best).map((o) => o.name));
  assert.strictEqual(names.size, 6); assert.ok(!names.has('Single Game'));
  const two = IC.summary(L.slice(0, 4)); // two openings: one worst, one best
  assert.strictEqual(two.openings.worst.length, 1); assert.strictEqual(two.openings.best.length, 1);
});

t('tips: concrete, 3, most urgent first', () => {
  const L = [];
  for (let i = 0; i < 6; i++) L.push(E(i, { counts: { blunder: 1, miss: 1, mistake: 0 }, mist: [{ side: i % 2 ? 'b' : 'w', kind: 'blunder', loss: 30, phase: 'endgame' }] }));
  const s = IC.summary(L);
  assert.strictEqual(s.tips.length, 3);
  assert.strictEqual(s.tips[0].id, 'blunder'); assert.ok(/check and capture/.test(s.tips[0].text));
  assert.ok(s.tips.some((x) => x.id === 'miss'));
  assert.ok(s.tips.some((x) => x.id === 'ph-endgame'));
  const clean = IC.summary([E(1, { counts: { inacc: 0, mistake: 0 } })]);
  assert.strictEqual(clean.tips.length, 3); assert.ok(clean.tips.every((x) => x.text));
});

t('tips: colour and time-class gaps', () => {
  const L = [];
  for (let i = 0; i < 4; i++) L.push(E(i * 2, { you: 'w', outcome: 'win', timeClass: 'rapid', acc: 85, counts: { mistake: 0, inacc: 0 } }));
  for (let i = 0; i < 4; i++) L.push(E(i * 2 + 1, { you: 'b', outcome: 'loss', timeClass: 'bullet', acc: 60, counts: { mistake: 0, inacc: 0 } }));
  const ids = IC.summary(L).tips.map((x) => x.id);
  assert.ok(ids.includes('colour')); assert.ok(ids.includes('time'));
});

t('accuracy series: last N, oldest first, you-games only', () => {
  const L = []; for (let i = 0; i < 40; i++) L.push(E(i, { acc: i }));
  L.push(E(99, { you: null }));
  const s = IC.accuracySeries(L, 30);
  assert.strictEqual(s.length, 30); assert.strictEqual(s[0].gid, 'g10'); assert.strictEqual(s[29].gid, 'g39'); assert.strictEqual(s[29].acc, 39);
});

t('rating series from chess.com imports', () => {
  const recs = [
    { id: 'a', mode: 'import', src: 'chess.com', date: T0 + 2 * DAY, timeClass: 'blitz', color: 'w', wElo: 1210, bElo: 1300 },
    { id: 'b', mode: 'import', src: 'chess.com', date: T0 + DAY, timeClass: 'blitz', color: 'b', wElo: 1100, bElo: 1190 },
    { id: 'c', mode: 'import', src: 'chess.com', date: T0, timeClass: 'rapid', color: 'w', wElo: 1400, bElo: 1000 },
    { id: 'd', mode: 'import', src: 'pgn', date: T0, timeClass: 'rapid', color: 'w', wElo: 999 },
    { id: 'e', mode: 'bot', date: T0, color: 'w' },
    { id: 'f', mode: 'import', src: 'chess.com', date: T0, timeClass: 'blitz', color: null, wElo: 1, bElo: 2 },
    { id: 'g', mode: 'import', src: 'chess.com', date: T0, timeClass: 'blitz', color: 'w' },
  ];
  const r = IC.ratingSeries(recs);
  assert.deepStrictEqual(Object.keys(r).sort(), ['blitz', 'rapid']);
  assert.deepStrictEqual(r.blitz.map((p) => p.rating), [1190, 1210]);
  assert.strictEqual(r.rapid[0].rating, 1400);
});

t('pending: games without analysis, newest first', () => {
  const recs = [{ id: 'a', date: 1, pgn: '1. e4 e5 2. Nf3', moves: 3 }, { id: 'b', date: 3, pgn: '1. d4', moves: 1 }, { id: 'c', date: 2, pgn: '1. e4 c5', moves: 2 }, { id: 'd', date: 4, pgn: '' }, { id: 'e', date: 5, pgn: '1. c4 e5', moves: 2 }];
  assert.deepStrictEqual(IC.pending(recs, new Set(['e'])).map((r) => r.id), ['c', 'a']);
  assert.deepStrictEqual(IC.pending(recs, ['c', 'e']).map((r) => r.id), ['a']);
});

t('line chart SVG: accessible, links, escaped', () => {
  const svg = IC.lineChart([{ name: 'acc', pts: [{ x: 0, y: 50, href: 'game.html?review=a&b', tip: '<x>' }, { x: 1, y: 80 }] }], { id: 'c1', title: 'Accuracy "t"', desc: 'd', yMin: 0, yMax: 100 });
  assert.ok(/^<svg[^>]+role="img"/.test(svg)); assert.ok(svg.includes('<title id="c1-t">Accuracy &quot;t&quot;</title>')); assert.ok(svg.includes('<desc id="c1-d">d</desc>'));
  assert.ok(svg.includes('href="game.html?review=a&amp;b"')); assert.ok(svg.includes('&lt;x&gt;')); assert.ok(!svg.includes('<x>'));
  assert.ok(svg.includes('<polyline')); assert.ok(!/NaN|undefined/.test(svg));
  assert.strictEqual(IC.lineChart([{ pts: [] }], {}), '');
  const one = IC.lineChart([{ pts: [{ x: 5, y: 1200 }] }], { id: 'c2' }); assert.ok(!/NaN|Infinity/.test(one));
});

t('bar chart SVG', () => {
  const svg = IC.barChart([{ label: 'Opening', value: 80 }, { label: 'Endgame', value: null }, { label: 'Blitz', parts: [{ v: 2, cls: 'w' }, { v: 0, cls: 'd' }, { v: 1, cls: 'l' }], text: '2/0/1' }], { id: 'b1', title: 'Phases', desc: 'x' });
  assert.ok(svg.includes('80%')); assert.ok(svg.includes('–')); assert.ok(svg.includes('2/0/1')); assert.ok(!/NaN|undefined/.test(svg));
});

console.log(process.exitCode ? 'test_insights: FAILED' : `test_insights: ${passed} passed`);
