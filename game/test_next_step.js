// node game/test_next_step.js: the rules behind the first suggestion on Home and Practice (next-step.js)
'use strict';
const N = require('./next-step.js'), MC = require('./mistakes-core.js'), BOTS = require('./bots.js');
const env = { MistakesCore: MC, InsightsCore: require('./insights-core.js'), Chess: require('./engine.js'), PGN: require('./pgn.js'), botById: (id) => BOTS.find((b) => b.id === id) };
let pass = 0, fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log(`FAIL: ${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); } };
const ok = (c, m) => eq(!!c, true, m);

// ---- Home: the first rule that applies wins, in this order ----
const all = { resume: { opp: 'Ann', move: 7, href: 'game.html?mode=bot' }, mistakes: { ready: 3, due: 3 }, review: { id: 'g1', opp: 'Bob' }, games: 5, dailyDone: false, lesson: { title: 'Forks', n: 4, total: 36, href: 'learn.html?lesson=fork', started: true } };
const F = (o) => Object.assign({}, all, o), noM = { ready: 0, due: 0 };
eq(N.home(all).id, 'resume', 'unfinished game first');
eq(N.home(F({ resume: null })).id, 'mistakes', 'then due mistakes');
eq(N.home(F({ resume: null, mistakes: noM })).id, 'review', 'then the game without a review');
eq(N.home(F({ resume: null, mistakes: noM, review: null })).id, 'daily', 'then the daily puzzle');
eq(N.home(F({ resume: null, mistakes: noM, review: null, dailyDone: true })).id, 'lesson', 'then the next lesson');
eq(N.home(F({ resume: null, mistakes: noM, review: null, dailyDone: true, lesson: null })).id, 'play', 'then another game');
eq(N.home({ games: 0, dailyDone: false, lesson: all.lesson }).id, 'first', 'a new player starts with a game');
eq(N.home({ games: 0 }).href, N.FIRST_GAME.href, 'first game comes from the one constant');
{ const P = require('./personas.js'), R = require('./rating.js').core, first = 'match-' + R.matchLevel(R.fresh()).level;
  eq([N.FIRST_GAME.bot, !!P.botById(N.FIRST_GAME.bot)], [first, true], 'first game is against "Your match" at the strength a new player gets');
  ok(N.FIRST_GAME.href.includes('bot=' + first + '&'), 'the link carries that bot'); }
eq(N.home(F({ resume: { opp: '', move: 2, href: 'x' } })).why, 'Your two-player game stopped at move 2.', 'two-player text');
eq(N.home(F({ resume: null, mistakes: { ready: 1, due: 1 } })).why, '1 position from your reviewed games is due for another try.', 'singular');

// ---- Practice ----
const P = { mistakes: { ready: 2, due: 2 }, tactics: 4, weak: { phase: 'endgame', text: 'Most of your lost points come in the endgame.' }, puzzlesToday: 0, dailyDone: false };
const G = (o) => N.practice(Object.assign({}, P, o));
eq(G({}).id, 'mistakes', 'practice: due mistakes first');
eq(G({ mistakes: noM }).id, 'tactics', 'practice: then missed tactics');
eq(G({ mistakes: noM, tactics: 0 }).href, 'puzzles.html?tag=endgame', 'practice: then the weak part of the game');
eq(G({ mistakes: noM, tactics: 0, puzzlesToday: 3 }).id, 'daily', 'practice: then the daily puzzle');
eq(G({ mistakes: noM, tactics: 0, weak: null }).id, 'daily', 'practice: no analysed games');
eq(G({ mistakes: noM, tactics: 0, weak: null, dailyDone: true }).id, 'more', 'practice: everything done');

// ---- facts ----
const DAY = 86400000, now = new Date(2026, 5, 15, 12).getTime();
const items = Array.from({ length: 14 }, (_, i) => ({ key: 'k' + i }));
eq(N.mistakeFacts(items, {}, MC, now).ready, 10, 'one session a day');
const srs = {}; for (let i = 0; i < 4; i++) srs['k' + i] = MC.grade(null, false, now - 1000);
eq(N.mistakeFacts(items, srs, MC, now).ready, 6, 'four tried today: six left in the session');
for (let i = 4; i < 10; i++) srs['k' + i] = MC.grade(null, true, now - 1000);
eq(N.mistakeFacts(items, srs, MC, now).ready, 0, 'session done: nothing more suggested today');
ok(N.mistakeFacts(items, srs, MC, now + DAY).ready > 0, 'and it is suggested again tomorrow');
eq(N.mistakeFacts([{ key: 'k0' }], srs, MC, now).ready, 0, 'a wrong answer today is not repeated today');
const T = [{ fen: 'a b c d', best: 'e2e4' }, { fen: 'x b c d', best: 'e2e4' }, null, {}];
eq(N.openTactics(T, {}, MC, now), 2, 'missed tactics, junk ignored');
eq(N.openTactics(T, { [MC.keyOf('a b c d', 'e2e4')]: MC.grade(null, true, now) }, MC, now), 1, 'a solved tactic is not open');
const H = (ids) => ids.map((id) => ({ id, pgn: '1. e4 e5', moves: 20 }));
eq(N.reviewFact(H(['c', 'b', 'a']), new Map(), false).id, 'c', 'newest game');
eq(N.reviewFact(H(['c', 'b', 'a']), new Map([['c', 80]]), false).id, 'b', 'older game when nothing was reviewed today');
eq(N.reviewFact(H(['c', 'b', 'a']), new Map([['c', 80]]), true), null, 'one older review a day');
eq(N.reviewFact(H(['c', 'b', 'a']), new Map([['b', 80]]), true).id, 'c', 'the newest game is always suggested');
eq(N.reviewFact([{ id: 'x', pgn: '1. e4', moves: 1 }], new Map(), false), null, 'a game of one move is not worth a review');
eq(N.reviewFact([{ id: 'k', pgn: '1. e4', moves: 9, variant: 'koth' }, { id: 'a', pgn: '1. e4', moves: 9 }], new Map(), false).id, 'a', 'games in another mode have no review');

// ---- gather(): from saved data to the step, for the three test users ----
const users = require('./tests/seed-users.js')(now);
const AS = (d) => ({ list: () => JSON.parse(d.chessAnaIdx || '[]').map((x) => JSON.parse(d['chessAna:' + x.gid])) });
const facts = (d, o) => N.gather(Object.assign({}, env, { now, AnalysisStore: AS(d), analysed: new Map(JSON.parse(d.chessAnaIdx || '[]').map((x) => [x.gid, 80])),
  Store: { getJSON: (k, def) => (k in d ? JSON.parse(d[k]) : def), history: { list: () => JSON.parse(d.chessHistory || '[]') } } }, o));
global.window = {}; require('./coach/data-embed.js'); const lessons = global.window.COACH_DATA; delete global.window;
eq(N.home(facts(users.newUser, { lessons })).id, 'first', 'new user: home');
eq(N.practice(facts(users.newUser, { lessons })).id, 'daily', 'new user: practice');
const R = facts(users.regular, { lessons });
eq(N.home(R).id, 'mistakes', 'regular: home'); eq(N.practice(R).id, 'mistakes', 'regular: practice');
eq(R.review.id, 'g0', 'regular: newest game has no review'); eq(R.weak.phase, 'middlegame', 'regular: weak phase'); ok(R.tactics > 0, 'regular: missed tactics');
eq([R.lesson.total, R.lesson.started], [lessons.lessonsExtra.units.flatMap((u) => u.lessons).length, true], 'regular: lesson count');
eq(facts(users.regular, { lessons: null }).lesson, null, 'no lesson data: that rule is skipped');
const tomorrow = Object.assign({}, users.newUser, { chessPuzzleMetaV1: JSON.stringify({ daily: { last: '2026-06-14' } }), chessGoals: JSON.stringify({ day: '2026-06-14', counts: { puzzle: 9 } }) });
eq([facts(tomorrow).dailyDone, facts(tomorrow).puzzlesToday], [false, 0], 'yesterday does not count for today');
ok(N.html({ id: 'x', art: 'play', title: '<b>', why: 'a', cta: 'c', href: 'x?a=1&b=2' }, 'h1').includes('&lt;b&gt;'), 'escaped');

console.log(`next-step: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
