// node test_chesscom.js - ChessCom: username/URL parsing, game normalisation, PGN helpers, paste import, API client (fake fetch, no network)
const path = require('path');
const CC = require(path.join(__dirname, 'chesscom.js')), P = require(path.join(__dirname, 'pgn.js'));
const FX = require(path.join(__dirname, 'tests', 'chesscom-fixture.json'));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const games = FX.month.games;

(async () => {
  // --- normalizeUsername
  for (const [i, want] of [[' Hikaru ', 'hikaru'], ['@Hikaru', 'hikaru'], ['https://www.chess.com/member/Hikaru', 'hikaru'], ['chess.com/member/hikaru/', 'hikaru'],
    ['www.chess.com/stats/live/blitz/hikaru', 'hikaru'], ['Some_User-9', 'some_user-9'], ['https://www.chess.com/member/hikaru?tab=games', 'hikaru']]) {
    const r = CC.normalizeUsername(i); ok(r.ok && r.username === want, `normalizeUsername(${i}) -> ${JSON.stringify(r)}`);
  }
  ok(CC.normalizeUsername('  ').error === 'Enter a chess.com username', 'empty username');
  for (const bad of ['ab', 'a'.repeat(31), 'hi karu', 'x<script>', 'https://example.com/foo', null]) ok(!CC.normalizeUsername(bad).ok, 'invalid username ' + bad);

  // --- formatTc / reasonText
  for (const [tc, want] of [['180', '3+0'], ['600+5', '10+5'], ['1/86400', '1 day'], ['1/259200', '3 days'], ['30', '30s+0'], ['90+1', '1.5+1'], ['-', null], ['', null], [undefined, null]])
    ok(CC.formatTc(tc) === want, `formatTc(${tc}) = ${CC.formatTc(tc)}`);
  ok(CC.reasonText('checkmated', 'w', 'w') === 'Won by checkmate', 'reason win mate');
  ok(CC.reasonText('timeout', 'w', 'b') === 'Lost on time', 'reason lost on time');
  ok(CC.reasonText('repetition', null, 'w') === 'Draw by repetition', 'reason draw rep');
  ok(CC.reasonText('timevsinsufficient', null, null) === 'Draw — timeout vs insufficient material', 'reason tvi');
  ok(CC.reasonText('abandoned', 'b', 'b') === 'Won — opponent abandoned', 'reason abandoned');
  ok(CC.reasonText('resigned', 'w', null) === 'White won by resignation', 'reason neutral');

  // --- normalizeGame on every fixture game
  const N = games.map((g) => CC.normalizeGame(g, 'HIKARU'));
  N.forEach((n, i) => {
    const g = games[i], tag = n.pgn.match(/\[Result "([^"]+)"\]/)[1];
    ok(n.id === 'cc_' + g.uuid && n.src === 'chess.com' && n.endTime === g.end_time * 1000, 'id/src/endTime ' + i);
    ok(n.you === (g.white.username === 'Hikaru' ? 'w' : 'b'), 'you ' + i);
    ok(n.opp && n.opp.name === (n.you === 'w' ? g.black.username : g.white.username) && n.opp.rating === (n.you === 'w' ? g.black.rating : g.white.rating), 'opp ' + i);
    if (n.supported) ok(n.result === tag, `result ${n.result} matches tag ${tag} (${i})`);
    ok(n.outcome === (n.result === '1/2-1/2' ? 'draw' : (n.result === '1-0') === (n.you === 'w') ? 'win' : 'loss'), 'outcome ' + i);
    ok(n.tcText === CC.formatTc(g.time_control) && /^3\+[01]$/.test(n.tcText), 'tcText ' + n.tcText);
    ok(n.url === g.url && n.timeClass === 'blitz' && n.rated === true, 'url/timeClass/rated ' + i);
    ok(typeof n.reason === 'string' && n.reason.length > 3, 'reason ' + n.reason);
    if (n.supported) { const p = P.parse(n.pgn); ok(!p.error && p.moves.length === n.plies, `plies ${n.plies} vs parse ${p.moves.length} (${i})`); }
  });
  ok(N[0].opening === 'Closed Sicilian Defense Grand Prix Attack', 'opening 0: ' + N[0].opening);
  ok(N[1].opening === 'English Opening Great Snake Variation', 'opening 1: ' + N[1].opening);
  ok(N[6].opening === 'Kings Fianchetto Opening', 'opening 6: ' + N[6].opening);
  ok(N[0].reason === 'Won by resignation' && N[0].outcome === 'win', 'game 0 reason');
  ok(N[4].reason === 'Draw by repetition' && N[5].reason === 'Draw by insufficient material', 'draw reasons');
  ok(N[6].reason === 'Won by checkmate' && N[2].reason === 'Won on time', 'mate/time reasons');
  const n960 = N.find((n) => n.rules === 'chess960'), n0 = N.find((n) => n.plies === 0);
  ok(n960 && !n960.supported && n960.unsupportedReason === 'Chess960 games are not supported yet', 'chess960 unsupported');
  ok(n0 && !n0.supported && n0.unsupportedReason === 'No moves were played' && n0.reason === 'Won — opponent abandoned', 'no-moves unsupported');
  ok(N.filter((n) => n.supported).length === games.length - 2, 'others supported');
  ok(CC.normalizeGame(games[0]).you === null && CC.normalizeGame(games[0]).outcome === null && CC.normalizeGame(games[0]).reason === 'White won by resignation', 'no username -> neutral');
  const bh = CC.normalizeGame(Object.assign({}, games[0], { rules: 'bughouse' }));
  ok(!bh.supported && bh.unsupportedReason === 'Bughouse is not supported', 'variant unsupported');
  let empty; try { empty = CC.normalizeGame({}); ok(empty.id === 'cc_x' && empty.result === '*' && empty.plies === 0 && !empty.supported, 'empty raw'); } catch (e) { ok(false, 'normalizeGame threw ' + e); }
  try { CC.normalizeGame(null); CC.normalizeGame({ white: 5, pgn: 7, url: 'javascript:alert(1)' }); ok(CC.normalizeGame({ url: 'javascript:x' }).url === null, 'unsafe url dropped'); } catch (e) { ok(false, 'threw on junk ' + e); }
  ok(CC.normalizeGame({ url: 'https://www.chess.com/game/live/5' }).id === 'cc_5', 'id fallback to url segment');

  // --- cleanPgn keeps moves; toHistoryRecord shape
  for (const g of games) {
    const a = P.parse(g.pgn), c = CC.cleanPgn(g.pgn), b = P.parse(c);
    ok(/%clk/.test(g.pgn) === /%clk/.test(c) && !/%eval|%emt/.test(c) && !/ {2}/.test(c) && /\[Event "Live Chess"\]/.test(c), 'cleanPgn keeps [%clk] clocks and tags');
    ok(!/%clk/.test(CC.cleanPgn(g.pgn, false)) && P.parse(CC.cleanPgn(g.pgn, false)).moves.length === a.moves.length, 'cleanPgn(t, false) strips clocks too');
    ok(!b.error && b.moves.length === a.moves.length && b.result === a.result && JSON.stringify(b.moves) === JSON.stringify(a.moves), 'cleanPgn same moves ' + g.uuid);
  }
  ok(/\{a real note\}/.test(CC.cleanPgn('1. e4 {[%clk 0:01:00] a real note} e5 {[%eval 0.2]} *', false)), 'text comment kept');
  ok(CC.cleanPgn('1. e4 {[%clk 0:01:00] a real note} e5 {[%eval 0.2] [%emt 0:00:01]} *') === '1. e4 {[%clk 0:01:00] a real note} e5 *\n', 'clk kept, eval/emt dropped: ' + JSON.stringify(CC.cleanPgn('1. e4 {[%clk 0:01:00] a real note} e5 {[%eval 0.2] [%emt 0:00:01]} *')));
  ok(CC.cleanPgn('[A "1"]\r\n\r\n1. e4 e5\r\n') === '[A "1"]\n\n1. e4 e5\n', 'CRLF normalised');
  const rec = CC.toHistoryRecord(N[0]);
  const KEYS = ['id', 'date', 'pgn', 'result', 'bot', 'color', 'moves', 'mode', 'tc', 'reason', 'src', 'url', 'white', 'black', 'wElo', 'bElo', 'opp', 'oppElo', 'tcText', 'timeClass'];
  ok(JSON.stringify(Object.keys(rec).sort()) === JSON.stringify(KEYS.slice().sort()), 'record keys ' + Object.keys(rec));
  ok(rec.id === N[0].id && rec.mode === 'import' && rec.bot === null && rec.tc === null && rec.color === 'w' && rec.opp === 'Gravity_Chess' && rec.oppElo === 2867 &&
    rec.wElo === 3236 && rec.white === 'Hikaru' && rec.moves === N[0].plies && rec.date === N[0].endTime && rec.tcText === '3+0' && rec.timeClass === 'blitz', 'record values');
  ok(/\[%clk \d+:\d\d:\d\d/.test(rec.pgn) && P.parse(rec.pgn).moves.length === rec.moves, 'record pgn keeps [%clk] and parses');
  { const C = [...rec.pgn.replace(/^\[.*\]\s*$/gm, '').matchAll(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/g)]; ok(C.length === rec.moves, 'one clock per move (review-ui.js rvClocks regex) ' + C.length + '/' + rec.moves); }

  // --- splitPgn
  const three = [games[0].pgn, games[1].pgn, games[2].pgn].join('\n\n');
  const parts = CC.splitPgn(three);
  ok(parts.length === 3 && parts.every((p, i) => P.parse(p).moves.length === P.parse(games[i].pgn).moves.length), 'splitPgn 3 games');
  ok(CC.splitPgn('1. e4 e5 2. Nf3 *').length === 1 && CC.splitPgn('  \n ').length === 0, 'splitPgn no tags / empty');
  ok(CC.splitPgn(three.replace(/\n/g, '\r\n')).length === 3, 'splitPgn CRLF');

  // --- parseGameUrl
  const U = (s) => JSON.stringify(CC.parseGameUrl(s));
  ok(U('https://www.chess.com/game/live/97872578329') === '{"site":"chess.com","id":"97872578329","kind":"live"}', 'cc live');
  ok(U('chess.com/game/daily/123') === '{"site":"chess.com","id":"123","kind":"daily"}', 'cc daily');
  ok(U('https://www.chess.com/live/game/555') === '{"site":"chess.com","id":"555","kind":"live"}', 'cc old live');
  ok(U('https://chess.com/analysis/game/live/777?tab=review') === '{"site":"chess.com","id":"777","kind":"analysis"}', 'cc analysis');
  ok(U('https://lichess.org/AbCdEfGh') === '{"site":"lichess","id":"AbCdEfGh"}' && U('lichess.org/AbCdEfGh/black') === '{"site":"lichess","id":"AbCdEfGh"}', 'lichess');
  ok(U('https://lichess.org/AbCdEfGhIjKl') === '{"site":"lichess","id":"AbCdEfGh"}', 'lichess 12-char id');
  ok(CC.parseGameUrl('https://lichess.org/training') === null && CC.parseGameUrl('hello') === null && CC.parseGameUrl('https://www.chess.com/member/hikaru') === null, 'non-game urls');

  // --- pasteToRecord
  let r = CC.pasteToRecord(games[1].pgn, { username: 'hikaru' });
  ok(r.ok && r.record.color === 'b' && r.record.opp === 'Gravity_Chess' && r.record.oppElo === 2865 && r.record.result === '0-1' && r.record.reason === 'Won by resignation', 'paste username match ' + JSON.stringify(r.record && r.record.reason));
  ok(r.ok && r.record.src === 'chess.com' && r.record.url === 'https://www.chess.com/game/live/97872681559' && r.record.tcText === '3+0' && r.record.mode === 'import' && /^pg_[0-9a-z]+$/.test(r.record.id), 'paste meta');
  ok(r.ok && r.record.date === Date.UTC(2024, 0, 1, 18, 28, 19) && r.record.moves === P.parse(games[1].pgn).moves.length && !r.warning, 'paste date/moves');
  ok(JSON.stringify(Object.keys(r.record).sort()) === JSON.stringify(KEYS.slice().sort()), 'paste record keys');
  const r2 = CC.pasteToRecord(games[1].pgn, { youColor: 'w', username: 'hikaru' });
  ok(r2.ok && r2.record.color === 'w' && r2.record.reason === 'Lost by resignation' && r2.record.id === r.record.id, 'explicit colour wins, same id');
  ok(CC.pasteToRecord(games[1].pgn, { youColor: null, username: 'hikaru' }).record.color === null, 'youColor null = both');
  ok(CC.pasteToRecord(games[1].pgn.replace(/\n/g, '\r\n')).record.id === r.record.id, 'CRLF paste -> same stable id');
  ok(CC.pasteToRecord(CC.cleanPgn(games[1].pgn)).record.id === r.record.id, 'cleaned paste -> same stable id');
  ok(CC.pasteToRecord(CC.cleanPgn(games[1].pgn, false)).record.id === r.record.id, 'paste without clocks -> same stable id (ids made before clocks were kept)');
  ok(/%clk/.test(r.record.pgn), 'pasted record keeps clocks');
  const rj = CC.pasteToRecord('hello there, this is not chess'); ok(!rj.ok && rj.error === 'No moves found in this PGN', 'junk error');
  ok(!CC.pasteToRecord('').ok && !CC.pasteToRecord(null).ok, 'empty paste');
  const rm = CC.pasteToRecord(three, { username: 'Hikaru' });
  ok(rm.ok && /3 games found/.test(rm.warning) && rm.record.white === 'Hikaru' && rm.record.color === 'w', 'multi-game paste uses first');
  const rp = CC.pasteToRecord('1. e4 e5 2. Nf3 Nc6 3. Qxz9 *'); ok(rp.ok && rp.record.moves === 4 && /Loaded up to move 2/.test(rp.warning) && rp.record.src === 'pgn' && rp.record.url === null && rp.record.color === null, 'partial parse warning');
  const rl = CC.pasteToRecord('[Site "https://lichess.org/AbCdEfGh"]\n[White "a"]\n[Black "b"]\n[Result "1/2-1/2"]\n[Termination "Normal"]\n\n1. e4 e5 1/2-1/2');
  ok(rl.ok && rl.record.src === 'lichess' && rl.record.url === 'https://lichess.org/AbCdEfGh' && rl.record.result === '1/2-1/2', 'lichess paste');

  // --- client with fake fetch
  const res = (status, body, headers) => ({ status, headers: { get: (k) => (headers || {})[k] == null ? null : String((headers || {})[k]) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  function fake(handler) {
    const f = async (url, init) => { f.calls.push({ url, init }); f.cur++; f.max = Math.max(f.max, f.cur); try { return await handler(url, init, f.calls.length); } finally { f.cur--; } };
    f.calls = []; f.cur = 0; f.max = 0; return f;
  }
  const NOW = Date.UTC(2026, 11, 8, 12); let clock = NOW; const sleeps = [];
  const base = (f, extra) => CC.createClient(Object.assign({ fetch: f, sleep: async (ms) => { sleeps.push(ms); }, now: () => clock, isOnline: () => true }, extra));
  const okFetch = fake(async (url) => {
    await new Promise((r) => setTimeout(r, 5));
    if (/does-not-exist/.test(url)) return res(404, FX.notFound);
    if (/archives$/.test(url)) return res(200, FX.archives);
    if (/games\/\d{4}\/\d{2}$/.test(url)) return res(200, FX.month);
    return res(404, FX.notFound);
  });
  let c = base(okFetch);
  r = await c.listArchives(' @Hikaru ');
  ok(r.ok && r.months.length === 6 && r.months[0].key === '2026-12' && r.months[0].label === 'December 2026' && r.months[5].key === '2026-07' && r.months[0].year === 2026 && r.months[0].month === 12, 'archives newest first + labels');
  ok(okFetch.calls[0].url === CC.API_BASE + 'hikaru/games/archives', 'archives url');
  const [ga, gb] = await Promise.all([c.listGames('hikaru', 2026, 11), c.listGames('hikaru', 2026, 10)]);
  ok(okFetch.max === 1, 'serial queue: max concurrent ' + okFetch.max);
  ok(ga.ok && gb.ok && ga.games.length === games.length && ga.games.every((g, i) => i === 0 || ga.games[i - 1].endTime >= g.endTime), 'games newest first');
  ok(ga.games[0].you !== null && ga.games.every((g) => g.id.startsWith('cc_')), 'games normalised with username');
  ok(okFetch.calls.every((x) => !x.init || (Object.keys(x.init).length === 1 && x.init.signal && !x.init.headers)), 'no custom headers, only signal');
  // caching
  let n0c = okFetch.calls.length;
  await c.listGames('hikaru', 2026, 11); await c.listArchives('hikaru'); await c.listGames('hikaru', 2026, 12);
  ok(okFetch.calls.length === n0c + 1, 'past month + archives cached, current month fetched once');
  n0c = okFetch.calls.length; await c.listGames('hikaru', 2026, 12); ok(okFetch.calls.length === n0c, 'current month cached within 2 min');
  clock = NOW + 121000;
  await c.listGames('hikaru', 2026, 12); await c.listArchives('hikaru'); await c.listGames('hikaru', 2026, 11);
  ok(okFetch.calls.length === n0c + 2, 'current month + archives refetched after 2 min; past month still cached');
  clock = NOW;
  // errors
  r = await base(okFetch).listArchives('this-user-does-not-exist-zz9');
  ok(!r.ok && r.kind === 'not_found' && r.status === 404 && r.error === 'No chess.com player called this-user-does-not-exist-zz9.', 'not_found ' + r.error);
  r = await base(fake(async () => res(410, ''))).listArchives('gone_user'); ok(r.kind === 'not_found', '410 -> not_found');
  r = await base(okFetch).listArchives('x'); ok(r.kind === 'bad_username' && okFetch.calls.every((x) => !/\/x\//.test(x.url)), 'bad_username, no fetch');
  r = await base(fake(async () => res(403, 'cf'))).listArchives('hikaru'); ok(r.kind === 'blocked' && r.status === 403 && /refused/.test(r.error), '403 -> blocked');
  r = await base(fake(async () => { throw new TypeError('Failed to fetch'); })).listArchives('hikaru'); ok(r.kind === 'blocked', 'TypeError online -> blocked');
  let online = true;
  r = await base(fake(async () => { online = false; throw new TypeError('Failed to fetch'); }), { isOnline: () => online }).listArchives('hikaru'); ok(r.kind === 'offline', 'TypeError while going offline -> offline');
  const offF = fake(async () => res(200, FX.archives));
  r = await base(offF, { isOnline: () => false }).listArchives('hikaru'); ok(r.kind === 'offline' && offF.calls.length === 0 && /offline/.test(r.error), 'offline, no fetch');
  sleeps.length = 0;
  let f = fake(async (u, i, n) => (n === 1 ? res(429, '', { 'Retry-After': '3' }) : n === 2 ? res(429, '') : res(200, FX.archives)));
  r = await base(f).listArchives('hikaru'); ok(r.ok && f.calls.length === 3 && JSON.stringify(sleeps) === '[3000,2000]', '429 retry honours Retry-After then backoff ' + sleeps);
  sleeps.length = 0; f = fake(async () => res(429, '', { 'Retry-After': '120' }));
  r = await base(f).listArchives('hikaru'); ok(r.kind === 'rate_limited' && f.calls.length === 4 && sleeps.every((s) => s === 10000), 'Retry-After capped at 10s, then rate_limited');
  sleeps.length = 0; f = fake(async () => res(500, 'oops'));
  r = await base(f).listArchives('hikaru'); ok(r.kind === 'server' && r.status === 500 && f.calls.length === 4 && JSON.stringify(sleeps) === '[1000,2000,4000]', '500 x4 -> server');
  f = fake((u, init) => new Promise((res_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  r = await base(f, { timeoutMs: 30 }).listArchives('hikaru'); ok(r.kind === 'timeout' && f.calls[0].init.signal.aborted, 'timeout aborts');
  r = await base(fake(() => new Promise(() => {})), { timeoutMs: 30 }).listArchives('hikaru'); ok(r.kind === 'timeout', 'timeout even if fetch ignores signal');
  r = await base(fake(async () => res(200, '<html>nope'))).listArchives('hikaru'); ok(r.kind === 'bad_data', 'invalid JSON -> bad_data');
  r = await base(fake(async () => res(200, { foo: 1 }))).listGames('hikaru', 2026, 1); ok(r.kind === 'bad_data', 'missing games -> bad_data');
  r = await base(fake(async () => res(200, {}))).listGames('hikaru', 2026, 13); ok(r.kind === 'bad_data', 'bad month');
  // cancel
  f = fake((u, init) => new Promise((res_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  c = base(f, { timeoutMs: 5000 });
  const p1 = c.listGames('hikaru', 2026, 11), p2 = c.listArchives('hikaru');
  await new Promise((r_) => setTimeout(r_, 10)); c.cancel();
  const [c1, c2] = await Promise.all([p1, p2]);
  ok(c1.kind === 'cancelled' && c2.kind === 'cancelled' && f.calls.length === 1 && f.calls[0].init.signal.aborted, 'cancel: in-flight aborted, queued dropped');
  const okAfter = fake(async () => res(200, FX.archives)); c = base(okAfter); c.cancel(); r = await c.listArchives('hikaru'); ok(r.ok, 'client usable after cancel');
  // cancel during retry sleep
  c = CC.createClient({ fetch: fake(async () => res(503, '')), sleep: () => new Promise(() => {}), now: () => clock, isOnline: () => true });
  const p3 = c.listArchives('hikaru'); await new Promise((r_) => setTimeout(r_, 5)); c.cancel(); ok((await p3).kind === 'cancelled', 'cancel during backoff');

  // --- profile / stats
  const pr = CC.normalizeProfile(FX.profile);
  ok(pr.username === 'hikaru' && pr.display === 'Hikaru' && pr.avatar === FX.profile.avatar && pr.title === 'GM' && pr.name === 'Hikaru Nakamura' &&
    pr.joined === 1389043258000 && pr.lastOnline === 1765200000000, 'normalizeProfile ' + JSON.stringify(pr));
  ok(CC.normalizeProfile({ username: 'hikaru', url: 'https://www.chess.com/member/SomeoneElse' }).display === 'hikaru', 'display falls back when url name differs');
  ok(CC.normalizeProfile({ username: 'hikaru', url: 'https://evil.example/member/Hikaru' }).display === 'hikaru', 'display only from chess.com member url');
  const bad = CC.normalizeProfile({ username: 'x_y', avatar: 'http://images.chesscomfiles.com/a.png', title: '<b>', name: 7, joined: 'no', last_online: -1 });
  ok(bad.avatar === null && bad.title === null && bad.name === '7' && bad.joined === null && bad.lastOnline === null, 'normalizeProfile junk ' + JSON.stringify(bad));
  for (const [u, want] of [['https://images.chesscomfiles.com/u/1.png', true], ['https://betacssjs.chesscomfiles.com/a.png', true], ['https://chesscomfiles.com/a.png', true],
    ['https://images.chesscomfiles.com.evil.com/a.png', false], ['https://evilchesscomfiles.com/a.png', false], ['javascript:alert(1)', false], ['https://images.chesscomfiles.com/a".png', false], [null, false]])
    ok(!!CC.safeAvatar(u) === want, 'safeAvatar ' + u);
  ok(CC.normalizeProfile(null, 'Bob_1').username === 'bob_1' && CC.normalizeProfile(null, 'Bob_1').avatar === null, 'normalizeProfile null');
  const st = CC.normalizeStats(FX.stats);
  ok(JSON.stringify(st) === '{"rapid":2800,"blitz":3300,"bullet":3200,"daily":null,"puzzle":3500}', 'normalizeStats ' + JSON.stringify(st));
  ok(JSON.stringify(CC.normalizeStats({ chess_rapid: 5, chess_blitz: { last: null }, tactics: { highest: { rating: 'x' } } })) === '{"rapid":null,"blitz":null,"bullet":null,"daily":null,"puzzle":null}', 'normalizeStats junk');
  clock = NOW;
  const pf = fake(async (url) => {
    if (/nobody-here/.test(url)) return res(404, FX.notFound);
    if (/\/stats$/.test(url)) return res(200, FX.stats);
    if (/archives$/.test(url)) return res(200, FX.archives);
    if (/games\/\d{4}\/\d{2}$/.test(url)) return res(200, FX.month);
    return res(200, FX.profile);
  });
  c = base(pf);
  const [p1r, s1r] = await Promise.all([c.getProfile('@Hikaru'), c.getStats('HIKARU')]);
  ok(p1r.ok && p1r.profile.display === 'Hikaru' && p1r.profile.title === 'GM' && pf.calls[0].url === CC.API_BASE + 'hikaru', 'getProfile ' + JSON.stringify(p1r));
  ok(s1r.ok && s1r.stats.blitz === 3300 && pf.calls[1].url === CC.API_BASE + 'hikaru/stats' && pf.max === 1, 'getStats serial');
  ok(pf.calls.every((x) => !x.init || (Object.keys(x.init).length === 1 && x.init.signal)), 'profile/stats: no custom headers');
  p1r.profile.display = 'mutated'; let n1 = pf.calls.length;
  r = await c.getProfile('hikaru'); ok(r.ok && r.profile.display === 'Hikaru' && pf.calls.length === n1, 'profile cached (and copies returned)');
  await c.getStats('hikaru'); ok(pf.calls.length === n1, 'stats cached');
  clock = NOW + 9 * 60000; await c.getProfile('hikaru'); ok(pf.calls.length === n1, 'profile still cached at 9 min');
  clock = NOW + 11 * 60000; await c.getProfile('hikaru'); await c.getStats('hikaru'); ok(pf.calls.length === n1 + 2, 'profile/stats refetched after 10 min');
  n1 = pf.calls.length; r = await c.getProfile('hikaru', { fresh: true }); ok(r.ok && pf.calls.length === n1 + 1, 'getProfile fresh bypasses cache');
  clock = NOW;
  r = await c.getProfile('nobody-here'); ok(!r.ok && r.kind === 'not_found' && /nobody-here/.test(r.error), 'getProfile 404');
  r = await c.getStats('x'); ok(r.kind === 'bad_username', 'getStats bad username');
  r = await base(fake(async () => res(200, '[1,2]'))).getProfile('hikaru'); ok(r.kind === 'bad_data', 'profile array -> bad_data');
  r = await base(fake(async () => res(500, ''))).getStats('hikaru'); ok(r.kind === 'server', 'stats 500 -> server after retries');
  // fresh listArchives / listGames
  n1 = pf.calls.length; await c.listArchives('hikaru'); await c.listGames('hikaru', 2026, 11); await c.listArchives('hikaru'); await c.listGames('hikaru', 2026, 11);
  ok(pf.calls.length === n1 + 2, 'archives + past month cached');
  r = await c.listArchives('hikaru', { fresh: true }); const r3 = await c.listGames('hikaru', 2026, 11, { fresh: true });
  ok(r.ok && r3.ok && r3.games.length === games.length && pf.calls.length === n1 + 4, 'fresh bypasses archive + past-month cache');
  await c.listGames('hikaru', 2026, 11); ok(pf.calls.length === n1 + 4, 'fresh answer re-cached');
  // cancel drops queued profile/stats
  f = fake((u, init) => new Promise((res_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  c = base(f, { timeoutMs: 5000 });
  const q1 = c.listGames('hikaru', 2026, 11), q2 = c.getProfile('hikaru'), q3 = c.getStats('hikaru');
  await new Promise((r_) => setTimeout(r_, 10)); c.cancel();
  const qs = await Promise.all([q1, q2, q3]); ok(qs.every((x) => x.kind === 'cancelled') && f.calls.length === 1, 'cancel drops queued profile/stats');

  console.log(`chesscom: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
