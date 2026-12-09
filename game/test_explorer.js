// Opening explorer helper tests (never touches the network: a saved fixture + a fake fetch).  Run: node test_explorer.js
const fs = require('fs'), path = require('path');
const X = require('./explorer-core.js');
const RC = require('./review-core.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'tests', 'explorer-fixture.json'), 'utf8'));

// ---- URL + cache key ----
eq(X.cacheKey(START), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', 'cache key drops move counters');
eq(X.cacheKey(START.replace(' 0 1', ' 7 30')), X.cacheKey(START), 'same key for other counters');
const u = X.buildUrl(START);
ok(u.indexOf('https://explorer.lichess.ovh/masters?fen=') === 0, 'masters endpoint (not /lichess, which needs a token)');
ok(/&moves=12$/.test(u) && u.includes('rnbqkbnr%2Fpppppppp') && !u.includes(' '), 'fen encoded, 12 moves: ' + u);

// ---- normalisation of the saved response ----
const d = X.normalize(FIX);
ok(d && d.moves.length === 12, '12 moves');
eq(d.moves[0].san, 'e4', 'most played first'); eq(d.moves[0].uci, 'e2e4', 'uci kept');
ok(d.moves.every((m) => m.w + m.d + m.b === 100 || m.games === 0), 'percentages add up to 100');
ok(d.moves[0].games === FIX.moves[0].white + FIX.moves[0].draws + FIX.moves[0].black, 'game count');
ok(d.moves[0].avg > 2000, 'average rating'); eq(d.moves[0].opening && d.moves[0].opening.name, "King's Pawn Game", 'per-move opening');
eq(d.opening, null, 'no opening name at the start position');
ok(d.total === FIX.white + FIX.draws + FIX.black, 'total');
eq(X.normalize(null), null, 'null'); eq(X.normalize({}), null, 'no moves'); eq(X.normalize({ moves: 'x' }), null, 'bad moves');
const evil = X.normalize({ white: 1, draws: 0, black: 0, opening: { eco: 'B00', name: '<img src=x onerror=alert(1)>' }, moves: [{ uci: 'e2e4', san: 'e4', white: 1, draws: 0, black: 0 }, { uci: '"><script>', san: 'x', white: 1 }, { uci: 'e1h1', san: 'O-O', white: -5, draws: 'x', black: 2 }] });
ok(evil.moves.length === 2 && evil.moves[1].games === 2, 'junk uci dropped, bad numbers count as 0');
ok(evil.opening.name.length <= 120, 'strings are capped (escaping happens at render time)');
eq(X.normalize({ moves: [{ uci: 'e2e4', san: 'e4', white: 1, draws: 1, black: 1 }] }).moves[0].w + X.normalize({ moves: [{ uci: 'e2e4', san: 'e4', white: 1, draws: 1, black: 1 }] }).moves[0].d + X.normalize({ moves: [{ uci: 'e2e4', san: 'e4', white: 1, draws: 1, black: 1 }] }).moves[0].b, 100, 'thirds round to 100');
eq([X.fmtCount(2164118), X.fmtCount(48210), X.fmtCount(1500), X.fmtCount(950), X.fmtCount(-3)], ['2.2M', '48K', '1.5K', '950', '0'], 'compact counts');

// ---- offline names + book moves ----
eq(X.openingOf([]), null, 'nothing at move 0');
eq(X.openingOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']).name, 'Ruy Lopez', 'Ruy Lopez');
eq(X.openingOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'b5']).name, 'Ruy Lopez: Morphy Defense', 'longest prefix wins');
eq(X.openingOf(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']).name, 'Sicilian Defense: Najdorf Variation', 'Najdorf');
eq(X.openingOf(['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'Bb4+']).name, 'Bogo-Indian Defense', 'check suffix ignored');
eq(X.openingOf(['d4+']).name, "Queen's Pawn Opening", 'stray suffix stripped');
const bm = X.bookMoves([], RC.BOOK_LINES).map((x) => x.san);
ok(bm[0] === 'e4' && bm.includes('d4') && bm.includes('c4') && bm.includes('Nf3'), 'book moves at the start: ' + bm.slice(0, 6).join(' '));
ok(X.bookMoves(['e4', 'e5', 'Nf3'], RC.BOOK_LINES).map((x) => x.san).includes('Nc6'), 'book reply after 1.e4 e5 2.Nf3');
eq(X.bookMoves(['a4', 'h5', 'Ra3'], RC.BOOK_LINES), [], 'out of book: nothing');
// every name key is a legal SAN line from the start
{
  const Chess = require('./engine.js'), PGN = require('./pgn.js');
  let bad = [];
  Object.keys(X.NAMES).forEach((k) => {
    let s = Chess.newGame();
    for (const t of k.split(' ')) { const L = Chess.legal(s), m = L.find((x) => PGN.san(x, s, L).replace(/[+#]$/, '') === t.replace(/[+#]$/, '')); if (!m) { bad.push(k); return; } s = Chess.apply(s, m); }
  });
  eq(bad, [], 'all opening-name lines are legal');
}

// ---- client: cache, one request at a time, stale answers, 429 back-off, timeout, offline ----
(async function () {
  let clock = 1000; const timers = [];
  const fakeTimeout = (fn, ms) => { const t = { fn, at: clock + ms, done: false }; timers.push(t); return t; };
  const fakeClear = (t) => { if (t) t.done = true; };
  const store = new Map(), ss = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), get length() { return store.size; }, key: (i) => [...store.keys()][i] };
  let calls = [], mode = 'ok', inflight = 0, maxIn = 0;
  const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
  const fetch = (url, init) => { calls.push(url); inflight++; maxIn = Math.max(maxIn, inflight); return new Promise((res, rej) => setImmediate(() => { inflight--; if (mode === 'offline') rej(new TypeError('Failed to fetch')); else if (mode === '429') res(resp(429, {})); else if (mode === '500') res(resp(500, {})); else if (mode === 'hang') { /* never answers */ } else res(resp(200, FIX)); })); };
  const c = X.createClient({ fetch, storage: ss, now: () => clock, setTimeout: fakeTimeout, clearTimeout: fakeClear });
  let r = await c.get(START);
  ok(r.ok && !r.cached && r.data.moves[0].san === 'e4', 'first get fetches'); eq(calls.length, 1, 'one request');
  r = await c.get(START.replace(' 0 1', ' 4 9'));
  ok(r.ok && r.cached, 'same position (other counters) from memory'); eq(calls.length, 1, 'no second request');
  ok([...store.keys()].some((k) => k.indexOf('chessExp:') === 0), 'sessionStorage cache written');
  const c2 = X.createClient({ fetch, storage: ss, now: () => clock, setTimeout: fakeTimeout, clearTimeout: fakeClear });
  r = await c2.get(START); ok(r.ok && r.cached && calls.length === 1, 'a new client (page reload) reads sessionStorage');
  // one at a time + only the latest matters
  calls = []; maxIn = 0;
  const A = c.get('8/8/8/8/8/8/8/K6k w - - 0 1'), B = c.get('8/8/8/8/8/8/8/K5k1 w - - 0 1');
  const [ra, rb] = await Promise.all([A, B]);
  ok(maxIn <= 1, 'never two requests at once (max in flight ' + maxIn + ')');
  ok(ra.ok === false && ra.reason === 'stale', 'the older position is answered as stale');
  ok(rb.ok, 'the newest position gets its data');
  ok(calls.length === 1, 'the stale request is not even sent when it was still queued (' + calls.length + ')');
  // 429: wait 60 s, no requests meanwhile
  mode = '429'; calls = [];
  r = await c.get('8/8/8/8/8/8/1K6/7k w - - 0 1'); ok(!r.ok && r.reason === 'ratelimit' && r.wait === 60000, '429 -> ratelimit, wait 60 s');
  r = await c.get('8/8/8/8/8/8/2K5/7k w - - 0 1'); ok(!r.ok && r.reason === 'ratelimit' && calls.length === 1, 'no request during the back-off');
  clock += 60001; mode = 'ok';
  r = await c.get('8/8/8/8/8/8/2K5/7k w - - 0 1'); ok(r.ok && calls.length === 2, 'requests again after 60 s');
  // offline / http error
  mode = 'offline'; r = await c.get('8/8/8/8/8/8/3K4/7k w - - 0 1'); ok(!r.ok && r.reason === 'offline', 'network error -> offline');
  mode = '500'; r = await c.get('8/8/8/8/8/8/4K3/7k w - - 0 1'); ok(!r.ok && r.reason === 'http', 'HTTP 500 -> http');
  // timeout after 12 s
  mode = 'hang'; const p = c.get('8/8/8/8/8/8/5K2/7k w - - 0 1');
  await new Promise((res) => setImmediate(res)); await new Promise((res) => setImmediate(res));
  const t = timers.filter((x) => !x.done).pop(); ok(t && t.at - clock === 12000, '12 s timeout armed'); if (t) t.fn();
  r = await p; ok(!r.ok && r.reason === 'timeout', 'timeout answer');
  ok(X.createClient({}).get(START) instanceof Promise, 'no fetch available: still a promise');
  r = await X.createClient({}).get(START); ok(!r.ok && r.reason === 'offline', 'no fetch -> offline');
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
