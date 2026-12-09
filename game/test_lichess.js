// node test_lichess.js - Lichess: username/URL parsing, game normalisation, NDJSON parse, API client (fake fetch, no network)
const path = require('path');
const LI = require(path.join(__dirname, 'lichess.js')), CC = require(path.join(__dirname, 'chesscom.js')), P = require(path.join(__dirname, 'pgn.js'));
const FX = require(path.join(__dirname, 'tests', 'lichess-fixture.json'));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const games = FX.games, byId = (id) => games.find((g) => g.id === id);
const NDJSON = games.map((g) => JSON.stringify(g)).join('\n') + '\n';

(async () => {
  // --- normalizeUsername
  for (const [i, want] of [[' DrNykterstein ', 'drnykterstein'], ['@DrNykterstein', 'drnykterstein'], ['https://lichess.org/@/DrNykterstein', 'drnykterstein'],
    ['lichess.org/@/Some_User-9/all', 'some_user-9'], ['https://lichess.org/@/thibault?x=1', 'thibault'], ['ab', 'ab']]) {
    const r = LI.normalizeUsername(i); ok(r.ok && r.username === want, `normalizeUsername(${i}) -> ${JSON.stringify(r)}`);
  }
  ok(LI.normalizeUsername('').error === 'Enter a Lichess username', 'empty');
  for (const bad of ['a', 'a'.repeat(31), 'hi there', '_lead', 'trail-', 'x<y', 'https://lichess.org/abcdefgh', 'https://example.com/@/x', null]) ok(!LI.normalizeUsername(bad).ok, 'invalid ' + bad);

  // --- parseGameUrl
  ok(JSON.stringify(LI.parseGameUrl('https://lichess.org/L07dBpjM')) === JSON.stringify({ site: 'lichess', id: 'L07dBpjM', color: null }), 'game url');
  ok(LI.parseGameUrl('lichess.org/L07dBpjM/black').color === 'b' && LI.parseGameUrl('https://lichess.org/L07dBpjM/white#12').color === 'w', 'url color');
  ok(LI.parseGameUrl('https://lichess.org/L07dBpjMab12').id === 'L07dBpjM', '12-char id -> 8');
  ok(LI.parseGameUrl('https://lichess.org/game/export/L07dBpjM').id === 'L07dBpjM', 'export url');
  for (const bad of ['https://lichess.org/training', 'https://lichess.org/@/DrNykterstein', 'lichess.org/abc', 'https://chess.com/game/live/1', '']) ok(LI.parseGameUrl(bad) === null, 'not a game url ' + bad);

  // --- parseNdjson: bad / cut-off lines skipped
  const rows = LI.parseNdjson('{"id":"a"}\r\n\nnot json\n[1,2]\n{"id":"b"}\n{"id":"c",');
  ok(rows.length === 2 && rows[1].id === 'b', 'ndjson tolerant ' + JSON.stringify(rows));
  ok(LI.parseNdjson(NDJSON).length === games.length, 'fixture parses');

  // --- tcText / timeClass / reasonText
  ok(LI.tcText({ clock: { initial: 180, increment: 2 } }) === '3+2' && LI.tcText({ clock: { initial: 15, increment: 0 } }) === '15s+0', 'tcText clock');
  ok(LI.tcText({ clock: { initial: 90, increment: 1 } }) === '1.5+1' && LI.tcText({ daysPerTurn: 1 }) === '1 day' && LI.tcText({ daysPerTurn: 3 }) === '3 days' && LI.tcText({}) === null, 'tcText other');
  ok(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence', 'x'].map(LI.timeClass).join() === 'bullet,bullet,blitz,rapid,rapid,daily,', 'timeClass map');
  ok(LI.reasonText('mate', 'w', 'w') === 'Won by checkmate' && LI.reasonText('outoftime', 'b', 'w') === 'Lost on time' && LI.reasonText('resign', 'w', null) === 'White won by resignation', 'reasonText');
  ok(LI.reasonText('stalemate', null, 'b') === 'Draw by stalemate' && LI.reasonText('aborted', null, null) === 'Game aborted', 'reasonText draw/abort');

  // --- normalizeGame on every fixture game: same shape as ChessCom.normalizeGame
  const ccKeys = Object.keys(CC.normalizeGame({})).sort().join();
  const N = games.map((g) => LI.normalizeGame(g, 'DrNykterstein'));
  N.forEach((n, i) => {
    const g = games[i];
    ok(Object.keys(n).sort().join() === ccKeys, 'same keys as ChessCom ' + i);
    ok(n.id === 'li_' + g.id && n.src === 'lichess' && n.endTime === g.lastMoveAt, 'id/src/endTime ' + i);
    ok(n.you === (g.players.white.user && g.players.white.user.name === 'DrNykterstein' ? 'w' : 'b'), 'you ' + i);
    ok(n.url === 'https://lichess.org/' + g.id + (n.you === 'b' ? '/black' : ''), 'url ' + n.url);
    if (n.supported) {
      const p = P.parse(CC.cleanPgn(n.pgn));
      ok(!p.error && p.moves.length === n.plies && n.plies === g.moves.split(' ').length, `plies ${n.plies} vs parse ${p.moves.length} (${g.id}) ${p.error || ''}`);
      const tag = /\[Result "([^"]+)"\]/.exec(n.pgn); ok(tag && tag[1] === n.result, 'result tag ' + g.id);
    }
  });
  const real = N.slice(0, 5);
  ok(real.every((n) => n.supported && n.timeClass === 'blitz' && n.tcText === '3+0' && n.rated && n.opening), 'real games supported/blitz/3+0');
  ok(real[0].result === '0-1' && real[0].outcome === 'win' && real[0].reason === 'Won by resignation' && real[0].opp.name === 'Budanov_Aleksandr' && real[0].opp.rating === 2300, 'real 0');
  ok(real[1].reason === 'Won by checkmate' && real[1].you === 'w', 'real 1 mate');
  ok(real[0].opening === "Polish Opening: King's Indian Variation", 'opening name');
  const ai = LI.normalizeGame(byId('aiGame01'), 'drnykterstein');
  ok(ai.black.name === 'Stockfish level 8' && ai.black.rating === null && ai.opp.name === 'Stockfish level 8' && ai.timeClass === 'rapid' && ai.tcText === '10+0', 'ai opponent');
  ok(ai.pgn.includes('[Site "https://lichess.org/aiGame01"]') && ai.pgn.includes('1. e4 e5 2. Bc4') && ai.result === '1-0' && ai.outcome === 'win', 'pgn built from moves');
  const corr = LI.normalizeGame(byId('corr0001'), 'drnykterstein');
  ok(corr.timeClass === 'daily' && corr.tcText === '3 days' && corr.outcome === 'loss' && corr.reason === 'Lost on time', 'correspondence');
  const ub = LI.normalizeGame(byId('drawUB01'), 'drnykterstein');
  ok(ub.timeClass === 'bullet' && ub.tcText === '15s+0' && ub.result === '1/2-1/2' && ub.outcome === 'draw' && ub.reason === 'Draw' && ub.url.endsWith('/black'), 'ultrabullet draw');
  const c960 = LI.normalizeGame(byId('c960abcd'), 'drnykterstein');
  ok(!c960.supported && c960.unsupportedReason === 'Chess960 games are not supported yet' && c960.rules === 'chess960', 'chess960 unsupported');
  const ab = LI.normalizeGame(byId('abrt0001'), 'drnykterstein');
  ok(!ab.supported && ab.unsupportedReason === 'No moves were played' && ab.result === '*' && ab.outcome === null && ab.reason === 'Game aborted', 'aborted');
  const fp = LI.normalizeGame(byId('fpos0001'), 'drnykterstein');
  ok(fp.supported && fp.reason === 'Draw by stalemate' && fp.timeClass === 'rapid' && fp.tcText === '30+20' && /\[FEN "7k\/8\/6Q1/.test(fp.pgn) && /\[SetUp "1"\]/.test(fp.pgn), 'fromPosition');
  const fpp = P.parse(fp.pgn); ok(!fpp.error && fpp.moves.length === 1, 'fromPosition pgn parses');
  const blackStart = LI.normalizeGame({ id: 'bstart01', variant: 'fromPosition', status: 'resign', winner: 'white', initialFen: '7k/8/6Q1/8/8/8/8/K6R b - - 0 40', moves: 'Kg8 Rh8#',
    players: { white: { user: { name: 'A' } }, black: { user: { name: 'B' } } } });
  ok(/40\.\.\. Kg8 41\. Rh8#/.test(blackStart.pgn), 'black-to-move numbering ' + blackStart.pgn.split('\n').pop());
  const atomic = LI.normalizeGame(Object.assign({}, games[0], { variant: 'atomic' }));
  ok(!atomic.supported && atomic.unsupportedReason === 'Atomic is not supported', 'variant unsupported');
  ok(LI.normalizeGame(games[0]).you === null && LI.normalizeGame(games[0]).reason === 'Black won by resignation' && LI.normalizeGame(games[0]).url === 'https://lichess.org/L07dBpjM', 'no username neutral');
  try {
    const e = LI.normalizeGame({}); ok(e.id === 'li_x' && !e.supported && e.url === null && e.result === '*', 'empty raw');
    LI.normalizeGame(null); LI.normalizeGame({ id: '"><img>', players: 5, moves: 7, clock: 'x' });
    ok(LI.normalizeGame({ id: '"><img src=x>', moves: 'e4' }).url === null, 'unsafe id -> no url');
  } catch (e) { ok(false, 'normalizeGame threw ' + e); }

  // --- toHistoryRecord: same keys as ChessCom's
  const rec = LI.toHistoryRecord(real[0]);
  ok(Object.keys(rec).sort().join() === Object.keys(CC.toHistoryRecord(CC.normalizeGame({}))).sort().join(), 'record keys match ChessCom');
  ok(rec.id === 'li_L07dBpjM' && rec.src === 'lichess' && rec.mode === 'import' && rec.color === 'b' && rec.opp === 'Budanov_Aleksandr' && rec.oppElo === 2300 && rec.tcText === '3+0' && rec.timeClass === 'blitz', 'record fields');
  { const pg = LI.toHistoryRecord(Object.assign({}, real[0], { pgn: real[0].pgn.replace('1. b4', '1. b4 { [%clk 0:03:00] [%eval 0.1] }') })).pgn; ok(/\{\[%clk 0:03:00\]\}/.test(pg) && !/%eval/.test(pg) && !P.parse(pg).error, 'clock comments kept, evals stripped'); }

  // --- normalizeProfile
  const pf = LI.normalizeProfile(FX.profile, 'drnykterstein');
  ok(pf.username === 'drnykterstein' && pf.display === 'DrNykterstein' && pf.title === 'GM' && pf.name === 'Magnus Carlsen' && pf.avatar === null, 'profile ids');
  ok(pf.ratings.bullet === FX.profile.perfs.bullet.rating && pf.ratings.blitz === FX.profile.perfs.blitz.rating && pf.ratings.rapid === null && pf.ratings.classical === null, 'ratings (unplayed -> null)');
  ok(pf.joined === FX.profile.createdAt && !pf.disabled, 'joined');
  ok(LI.normalizeProfile({ id: 'x1', username: 'X1', disabled: true }).disabled && LI.normalizeProfile(null, 'q').username === 'q', 'disabled / junk profile');

  // --- client with a fake fetch
  const reqs = [];
  const resp = (status, text, headers) => ({ status, text: async () => text, headers: { get: (k) => (headers || {})[k] || null } });
  function fake(routes) {
    return async (url, init) => {
      reqs.push({ url, init });
      for (const [re, fn] of routes) if (re.test(url)) return fn(url, init);
      return resp(404, '');
    };
  }
  let t = 1795700000000; const now = () => t, slept = [];
  const sleep = async (ms) => { slept.push(ms); };
  const page = (url) => { const u = new URL(url), max = +u.searchParams.get('max'), until = +u.searchParams.get('until') || Infinity;
    return resp(200, games.filter((g) => g.lastMoveAt <= until).sort((a, b) => b.lastMoveAt - a.lastMoveAt).slice(0, max).map((g) => JSON.stringify(g)).join('\n') + '\n'); };
  let c = LI.createClient({ fetch: fake([[/\/api\/games\/user\//, page], [/\/api\/user\/drnykterstein$/, () => resp(200, JSON.stringify(FX.profile))]]), now, sleep });
  let r = await c.listGames('DrNykterstein', { max: 4 });
  ok(r.ok && r.games.length === 4 && r.more === true && r.games[0].id === 'li_L07dBpjM', 'listGames page 1');
  const q = new URL(reqs[0].url);
  ok(q.origin + q.pathname === 'https://lichess.org/api/games/user/drnykterstein' && q.searchParams.get('pgnInJson') === 'true' && q.searchParams.get('clocks') === 'true'
    && q.searchParams.get('opening') === 'true' && q.searchParams.get('sort') === 'dateDesc' && !q.searchParams.has('until'), 'request url');
  ok(JSON.stringify(Object.keys(reqs[0].init.headers)) === '["Accept"]' && reqs[0].init.headers.Accept === 'application/x-ndjson', 'only the Accept header');
  ok(r.nextUntil === r.games[3].endTime - 1, 'nextUntil');
  const r2 = await c.listGames('drnykterstein', { max: 4, until: r.nextUntil });
  ok(r2.ok && r2.games.length === 4 && r2.games.every((g) => g.endTime <= r.nextUntil) && !r2.games.some((g) => r.games.some((x) => x.id === g.id)), 'page 2 older, no overlap');
  ok(new URL(reqs[1].url).searchParams.get('until') === String(r.nextUntil), 'until sent');
  const r3 = await c.listGames('drnykterstein', { max: 4, until: r2.nextUntil });
  ok(r3.ok && r3.games.length === games.length - 8 && r3.more === false, 'last page: more=false');
  const n0 = reqs.length; await c.listGames('drnykterstein', { max: 4 }); ok(reqs.length === n0, 'cached');
  await c.listGames('drnykterstein', { max: 4, fresh: true }); ok(reqs.length === n0 + 1, 'fresh skips cache');
  t += 130000; await c.listGames('drnykterstein', { max: 4 }); ok(reqs.length === n0 + 2, 'newest page cache expires');
  await c.listGames('drnykterstein', { max: 4, until: r.nextUntil }); ok(reqs.length === n0 + 2, 'older pages cached for good');
  const pr = await c.getProfile('DrNykterstein');
  ok(pr.ok && pr.profile.display === 'DrNykterstein' && pr.profile.ratings.bullet > 3000 && reqs[reqs.length - 1].init.headers.Accept === 'application/json', 'getProfile');
  ok((await c.listGames('a')).kind === 'bad_username', 'bad username no request');

  // 404, 429 (no retry, 60 s cool-down), 5xx retries, bad data, empty
  reqs.length = 0; slept.length = 0;
  c = LI.createClient({ fetch: fake([[/nobody/, () => resp(404, '{"error":"Not found"}')], [/busy/, () => resp(429, '')], [/broken/, () => resp(503, '')],
    [/junk/, () => resp(200, '<html>oops</html>')], [/empty/, () => resp(200, '')], [/closed/, () => resp(200, '{"id":"closed","username":"Closed","disabled":true}')]]), now, sleep });
  r = await c.listGames('nobody'); ok(!r.ok && r.kind === 'not_found' && r.error === 'No Lichess player called nobody.', '404 ' + JSON.stringify(r));
  r = await c.listGames('busy'); ok(!r.ok && r.kind === 'rate_limited' && reqs.length === 2 && !slept.length, '429 not retried');
  r = await c.getProfile('nobody'); ok(r.kind === 'rate_limited' && reqs.length === 2, 'cool-down: no request for 60 s');
  t += 61000; r = await c.getProfile('nobody'); ok(r.kind === 'not_found' && reqs.length === 3, 'after cool-down requests again');
  r = await c.listGames('broken'); ok(r.kind === 'server' && reqs.length === 6 && slept.join() === '1000,2000', '5xx retried twice ' + slept);
  r = await c.listGames('junk'); ok(r.kind === 'bad_data', 'bad ndjson');
  r = await c.listGames('empty'); ok(r.ok && r.games.length === 0 && r.more === false && r.nextUntil === null, 'no games');
  r = await c.getProfile('closed'); ok(r.kind === 'not_found' && /closed/.test(r.error), 'closed account');

  // offline / network error / timeout / cancel
  c = LI.createClient({ fetch: fake([]), isOnline: () => false }); ok((await c.listGames('abc')).kind === 'offline', 'offline');
  c = LI.createClient({ fetch: async () => { throw new TypeError('Failed to fetch'); } }); ok((await c.listGames('abc')).kind === 'blocked', 'network error -> blocked');
  c = LI.createClient({ fetch: () => new Promise(() => {}), timeoutMs: 30 }); ok((await c.listGames('abc')).kind === 'timeout', 'timeout');
  c = LI.createClient({ fetch: () => new Promise(() => {}), timeoutMs: 5000 });
  const pa = c.listGames('abc'), pb = c.getProfile('abc'); setTimeout(() => c.cancel(), 10);
  ok((await pa).kind === 'cancelled' && (await pb).kind === 'cancelled', 'cancel');
  c = LI.createClient({ fetch: async () => { throw new Error('boom'); }, isOnline: () => { throw new Error('x'); } });
  try { const x = await c.listGames('abc'); ok(!x.ok, 'never throws'); } catch (e) { ok(false, 'threw ' + e); }

  // single game export
  reqs.length = 0;
  c = LI.createClient({ fetch: fake([[/game\/export\/L07dBpjM/, () => resp(200, games[0].pgn)], [/game\/export\/zzzzzzzz/, () => resp(404, '')]]), now, sleep });
  r = await c.getGamePgn('L07dBpjM');
  ok(r.ok && r.id === 'L07dBpjM' && /\[GameId "L07dBpjM"\]/.test(r.pgn) && reqs[0].url === 'https://lichess.org/game/export/L07dBpjM?clocks=true&evals=false' && reqs[0].init.headers.Accept === 'application/x-chess-pgn', 'getGamePgn');
  ok((await c.getGamePgn('zzzzzzzz')).kind === 'not_found' && (await c.getGamePgn('../x')).kind === 'bad_data', 'getGamePgn errors');
  const pr2 = CC.pasteToRecord(r.pgn, { username: 'drnykterstein' }); ok(pr2.ok && pr2.record.color === 'b' && pr2.record.src === 'lichess', 'exported pgn pastes');

    { // buildPgn with clocks (pgnInJson missing): {[%clk]} after each move, '1...' resumes black's numbering, parses
    const bp = LI.buildPgn({ id: 'abcdEFGH', createdAt: 1700000000000, moves: 'e4 e5 Nf3', clocks: [18003, 17950, 17512] }, { name: 'A' }, { name: 'B' }, '*');
    ok(/1\. e4 \{\[%clk 0:03:00\]\} 1\.\.\. e5 \{\[%clk 0:02:59\.5\]\} 2\. Nf3 \{\[%clk 0:02:55\.1\]\} \*/.test(bp) && P.parse(bp).moves.length === 3, 'buildPgn clocks ' + JSON.stringify(bp.split('\n\n').pop()));
    ok(!/%clk/.test(LI.buildPgn({ id: 'abcdEFGH', moves: 'e4 e5' }, { name: 'A' }, { name: 'B' }, '*')), 'buildPgn without clocks');
  }
console.log(`test_lichess: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
