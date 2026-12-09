// test_game_row.js: node test for game-row.js (the shared game row of My Games / Import / Insights). Run: node game/test_game_row.js
'use strict';
const G = require('./game-row.js');
const CC = require('./chesscom.js');
const fx = require('./tests/chesscom-fixture.json');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) pass++; else { fail++; console.log('FAIL ' + n); } };

const XSS = '<img src=x onerror=alert(1)>"\'&';
const BOTS = [{ id: 'sam', name: 'Sam <b>', elo: 400, avatar: '😴', color: '#ff0000' }, { id: 'evil', name: 'E', elo: 1, avatar: '<script>', color: 'red;background:url(x)' }];
const tcOf = (k) => (k === '5+0' ? { label: '5 min' } : null);

// --- fromHistory: bot game (you won as white), two-player, import with colour, import without colour
const bot = G.fromHistory({ id: 'g1', date: Date.UTC(2024, 0, 2, 10), result: '1-0', bot: 'sam', color: 'w', moves: 41, mode: 'bot', tc: '5+0', reason: 'Checkmate' }, { bots: BOTS, tcOf });
ok(bot.outcome === 'win' && bot.resText === 'Win' && bot.you === 'w' && bot.opp === 'Sam <b>' && bot.oppElo === 400 && bot.tc === '5 min' && bot.moves === 21 && bot.src === 'bot', 'bot model ' + JSON.stringify(bot));
const lost = G.fromHistory({ id: 'g2', result: '1-0', bot: 'sam', color: 'b', mode: 'bot' }, { bots: BOTS });
ok(lost.outcome === 'loss' && lost.resText === 'Loss', 'bot loss as black');
const two = G.fromHistory({ id: 'g3', result: '0-1', color: 'w', mode: 'two', moves: 10 });
ok(two.src === 'two' && two.you === null && two.outcome === null && two.resText === 'Black won', 'two players ' + JSON.stringify(two));
ok(G.fromHistory({ id: 'g4', result: '1/2-1/2', mode: 'two' }).resText === 'Draw', 'two players draw');
const imp = G.fromHistory({ id: 'cc_1', result: '0-1', color: 'b', mode: 'import', src: 'chess.com', white: 'A', black: 'Me', opp: 'A', oppElo: 2001, tcText: '3+0', timeClass: 'blitz', url: 'https://www.chess.com/game/live/1' }, { acc: new Map([['cc_1', 77]]) });
ok(imp.outcome === 'win' && imp.opp === 'A' && imp.oppElo === 2001 && imp.tc === '3+0' && imp.analysed && imp.acc === 77 && imp.url, 'import model');
const both = G.fromHistory({ id: 'p1', result: '1-0', color: null, mode: 'import', src: 'pgn', white: 'W', black: 'B', wElo: 1500, url: 'javascript:alert(1)' });
ok(both.you === null && both.outcome === null && both.resText === '1-0' && both.url === null, 'import both sides, unsafe url dropped');
ok(G.fromHistory({ id: 'x', mode: 'import', src: 'weird', color: 'w', result: '*' }).src === 'pgn', 'unknown src -> pgn');

// --- html: escaping, classes, badges, main element kinds, actions
const h = G.html(G.fromHistory({ id: XSS, result: '1-0', color: 'w', mode: 'import', src: 'lichess', opp: XSS, oppElo: XSS, tcText: XSS, reason: XSS, opening: XSS }, { acc: new Map([[XSS, 81]]) }),
  { main: { tag: 'a', href: 'game.html?review=' + encodeURIComponent(XSS), label: XSS }, srcTag: true, menu: true, attrs: { 'data-i': XSS, 'bad attr': 'x' }, acts: [{ act: XSS, label: XSS, icon: 'x' }] });
ok(!/<img src=x|<script|onerror=alert[^&]*>/.test(h.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, '')), 'no raw markup from data');
ok(!h.includes('"\'&') && h.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;'), 'strings escaped');
ok(/class="gr gr-win"/.test(h) && /gr-res win">Win</.test(h) && /Analysed · 81%/.test(h) && /gr-src">Lichess</.test(h) && /data-gr="menu"/.test(h) && !/bad attr/.test(h), 'row parts ' + h.slice(0, 120));
ok(/<a class="gr-main" href="game.html\?review=/.test(h), 'link main');
ok(/You played White/.test(h) && /white_pawn\.svg/.test(h), 'your colour shown');
const hb = G.html(G.fromHistory({ id: 'b', result: '1-0', bot: 'evil', color: 'b', mode: 'bot' }, { bots: BOTS }), { main: { tag: 'button', act: 'ana' } });
ok(!/<script>/.test(hb) && !/background:red/.test(hb) && /&lt;script&gt;/.test(hb) && /data-act="ana"/.test(hb) && /gr-col b/.test(hb), 'bot avatar escaped, bad colour dropped, button main');
const hl = G.html(G.fromHistory({ id: 'q', result: '1/2-1/2', bot: 'sam', color: 'w', mode: 'bot' }, { bots: BOTS }), { main: { tag: 'label', value: 'q"1', checked: true } });
ok(/<label class="gr-main gr-pick"><input type="checkbox" value="q&quot;1" checked>/.test(hl) && /gr-res draw">Draw</.test(hl) && /background:#ff0000/.test(hl), 'checkbox main, draw, safe bot colour');
ok(/<div class="gr-main">/.test(G.html({ id: 1, resText: '*' })) && /gr-neutral/.test(G.html({ id: 1 })), 'plain div main / neutral');
ok(!/Analysed/.test(G.html(G.fromHistory({ id: 'n', mode: 'two', result: '*' }))), 'no analysed badge when not analysed');
ok(/Analysed<\/span>/.test(G.html(G.fromHistory({ id: 'n', mode: 'two' }, { acc: new Map([['n', null]]) }))), 'analysed without accuracy');

// --- fromImport with real chess.com fixture games
const games = fx.month.games.map((g) => CC.normalizeGame(g, 'hikaru')).filter(Boolean);
const first = games.find((g) => g.supported && g.you);
const mi = G.fromImport(first, { acc: new Map([[first.id, 90]]) });
ok(mi.you === first.you && mi.opp === first.opp.name && mi.oppElo === first.opp.rating && mi.outcome === first.outcome && mi.src === 'chess.com' && mi.acc === 90 && mi.opening === first.opening, 'fromImport ' + JSON.stringify(mi).slice(0, 200));
const off = games.find((g) => !g.supported);
if (off) { const mo = G.fromImport(off); ok(mo.note && G.html(mo).includes('gr-note'), 'unsupported note'); }
ok(G.fromImport({ id: 'li_x', src: 'lichess', white: { name: 'W' }, black: { name: 'B' }, result: '1-0' }).resText === '1-0', 'import without your side');
ok(G.html(mi, { main: { tag: 'button', act: 'ana' } }).includes(G.esc(first.opp.name)), 'import html has opponent');

// --- analysed(): AnalysisStore first, ReviewHistory fallback
global.self = global;
self.AnalysisStore = { list: () => [{ gid: 'a', accYou: 71.6 }, { gid: 'b', acc: { w: 60, b: 80 } }, { gid: 'c' }, null] };
self.ReviewHistory = { list: () => [{ gid: 'c', acc: 55.2 }, { gid: 'a', acc: 10 }, { gid: 'd', acc: 'x' }, { id: 'nogid', acc: 1 }] };
const am = G.analysed();
ok(am.get('a') === 72 && am.get('b') === 70 && am.get('c') === 55 && am.has('d') && am.get('d') === null && am.size === 4, 'analysed map ' + JSON.stringify([...am]));
self.AnalysisStore = { list: () => { throw new Error('x'); } }; ok(G.analysed().size === 3, 'analysed survives a throwing store');
delete self.AnalysisStore; delete self.ReviewHistory;

// --- label / outcomeOf / fmtDate
ok(G.label(bot).startsWith('vs Sam <b>, Win'), 'label');
ok(G.outcomeOf('1-0', 'w') === 'win' && G.outcomeOf('1-0', 'b') === 'loss' && G.outcomeOf('*', 'w') === null && G.outcomeOf('1-0', null) === null, 'outcomeOf');
ok(G.fmtDate(null) === '' && /2024/.test(G.fmtDate(Date.UTC(2024, 0, 2))), 'fmtDate');

console.log(`test_game_row: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
