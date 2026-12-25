// "Scan a board" logic tests (no model, no pictures).  Run: node test_scan.js
const C = require('./scan-core.js'), S = require('./setup-core.js'), fs = require('fs'), path = require('path'), crypto = require('crypto');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const near = (a, b, d, msg) => ok(Math.abs(a - b) <= d, `${msg} (got ${a}, want ${b})`);
const board = (fen) => S.parseFen(fen).pos.board;

// ---- the model's output for a known position
const logitsOf = (fen, soft) => {
  const L = new Float32Array(64 * 13), b = board(fen);
  b.forEach((p, i) => { const c = p ? C.CLASSES.indexOf(p[0] === 'w' ? p[1] : p[1].toLowerCase()) : 0; L[i * 13 + c] = 12; if (soft && soft[i] != null) L[i * 13 + soft[i]] = 11.5; });
  return L;
};
let r = C.decode(logitsOf(S.START_FEN), [1, 0]);
eq(S.toFen({ board: r.board, turn: 'w', castle: S.deriveCastle(r.board, {}), ep: -1, half: 0, full: 1 }), S.START_FEN, 'start position with castling guessed');
eq(r.count, 0, 'clear output: nothing unsure'); eq(r.flip, false, 'direction up: White at the bottom'); eq(C.verdict(r), 'ok', 'clear output is fine');
r = C.decode(logitsOf(S.START_FEN, { 0: 9, 27: 1 }), [-1, 0]); // a8 rook or bishop, d5 empty or pawn
eq(r.low.map((u, i) => (u ? S.squareName(i) : '')).filter(Boolean), ['a8', 'd5'], 'close calls are marked');
eq([r.second[0], r.second[27]], ['bB', 'wP'], 'the second guess is kept'); eq(r.flip, true, 'direction down: Black at the bottom');
eq(C.decode(logitsOf(S.START_FEN), [0, 1]).flip, false, 'seen from the side: White at the bottom'); eq(C.decode(logitsOf(S.START_FEN), null).flip, false, 'no direction: White at the bottom');
for (const bad of [null, new Float32Array(5), logitsOf(S.START_FEN).fill(NaN)]) { let t = false; try { C.decode(bad); } catch (e) { t = true; } ok(t, 'broken output is refused'); }

// ---- verdicts
eq(C.tooMany(board('4k3/8/8/2N5/8/N7/PP6/1N2K3')).map((u, i) => (u ? S.squareName(i) : '')).filter(Boolean), ['c5', 'a3', 'b1'], 'three knights: all three are to be checked'); ok(!C.tooMany(board(S.START_FEN)).some(Boolean), 'start position: no piece too many');
eq(C.decode(logitsOf('4k3/8/8/2N5/8/N7/PP6/1N2K3'), null).count, 3, 'they count as marked');
const flat = C.decode(new Float32Array(832), null);
eq(C.verdict(flat, { mean: 120, sharp: 200 }), 'none', 'no idea at all: no board'); eq(C.verdict(flat, { mean: 10, sharp: 200 }), 'dark', 'no idea and dark'); eq(C.verdict(flat, { mean: 120, sharp: 1 }), 'blur', 'no idea and blurred');
eq(C.verdict(C.decode(logitsOf(S.EMPTY_FEN), null), { mean: 120, sharp: 200 }), 'none', 'an empty board is no position');
const many = {}; for (let i = 0; i < 20; i++) many[i] = 6; eq(C.verdict(C.decode(logitsOf(S.START_FEN, many), null), { mean: 120, sharp: 200 }), 'poor', 'many close calls: poor');
eq(C.verdict(C.decode(logitsOf(S.START_FEN), null), { mean: 10, sharp: 1 }), 'ok', 'a dark picture that reads clearly is fine');

// ---- turning the reading
const st = board(S.START_FEN), q1 = C.turnQuarter(st);
eq(q1[S.squareIndex('h8')], 'bR', 'a8 goes to h8'); eq(q1[S.squareIndex('g1')], 'bP', 'h7 goes to g1'); eq(C.turnQuarter(C.turnQuarter(C.turnQuarter(q1))), st, 'four quarters: as before');

// ---- impossible positions, in words
const P = (fen, t) => C.problem(S, board(fen), t);
eq(P(S.START_FEN, ''), '', 'start position, turn not chosen'); ok(/White has no king/.test(P('4k3/8/8/8/8/8/8/8', '')), 'missing king'); ok(/pawn cannot stand/.test(P('P3k3/8/8/8/8/8/8/4K3', 'w')), 'pawn on the last rank');
ok(/2 kings/.test(P('4k3/8/8/8/8/8/8/K3K3', 'w')), 'two kings');
eq(P('4k3/8/8/8/8/8/4R3/4K3', ''), '', 'one king in check: fine until the turn is chosen'); ok(/^Black is in check, so it must be Black's turn/.test(P('4k3/8/8/8/8/8/4R3/4K3', 'w')), 'side not to move in check'); eq(P('4k3/8/8/8/8/8/4R3/4K3', 'b'), '', 'the side in check moves');
ok(/^Both kings/.test(P('4k2R/8/8/8/8/8/8/r3K3', '')), 'both in check');

// ---- picture maths
let px = new Uint8ClampedArray(8 * 8 * 4).fill(100), pl = C.resize(px, 8, 8, 4);
ok(pl.length === 48 && pl.every((v) => Math.abs(v - 100) < 1e-3), 'an even picture stays even'); near(C.light(pl, 4).mean, 100, 0.01, 'brightness'); near(C.light(pl, 4).sharp, 0, 1e-6, 'no detail');
px = new Uint8ClampedArray(4 * 1 * 4); [0, 100, 200, 255].forEach((v, i) => { px[i * 4] = v; }); // Pillow's bilinear resize gives 71, 209
{ const wx = C.weights(4, 2), f = ([a, w]) => w.reduce((s, v, k) => s + v * px[(a + k) * 4], 0); near(f(wx[0]), 71.4, 0.1, 'left half'); near(f(wx[1]), 209.3, 0.1, 'right half'); near(wx[0][1].reduce((a, b) => a + b, 0), 1, 1e-6, 'weights add up to 1'); }
pl = C.normalise(new Float32Array([255, 255, 255])); near(pl[0], 2.2489, 1e-3, 'red normalised'); near(pl[2], 2.64, 1e-3, 'blue normalised');
eq(C.fit(4000, 3000, 1600), { w: 1600, h: 1200 }, 'reduced'); eq(C.fit(800, 600, 1600), { w: 800, h: 600 }, 'never enlarged'); eq(C.fit(9000, 3, 1600), { w: 1600, h: 1 }, 'at least one pixel');
eq(C.imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x0b, 0xb8, 0x0f, 0xa0, 3])), { h: 3000, w: 4000 }, 'JPEG size'); eq(C.imageSize(new Uint8Array(40)), null, 'not a picture');
eq(C.imageSize(new Uint8Array(fs.readFileSync(path.join(__dirname, 'icons/icon-192.png')))), { w: 192, h: 192 }, 'PNG size');

// ---- the shipped files are the ones the code asks for, and the model is not in the repository
for (const f of C.FILES.filter((x) => x.name !== 'model')) { const b = fs.readFileSync(path.join(__dirname, f.url)); eq(b.length, f.bytes, f.url + ' size'); eq(crypto.createHash('sha256').update(b).digest('hex'), f.sha256, f.url + ' sha256'); }
ok(fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8').includes(`'${C.CACHE}'`), 'sw.js keeps the scan cache');
{ const sh = fs.readFileSync(path.join(__dirname, 'scripts/fetch-scan-model.sh'), 'utf8'); ok(sh.includes(C.MODEL.sha256) && sh.includes(path.basename(C.MODEL.url)), 'the fetch script gets the same model'); }
{ const l = fs.readFileSync(path.join(__dirname, 'scan/LICENSES.txt'), 'utf8'); ok(/Required Notice: Copyright \(c\) 2026 Joël Seytre/.test(l) && /polyformproject\.org\/licenses\/noncommercial\/1\.0\.0/.test(l) && /Microsoft Corporation/.test(l) && /Apache License/.test(l), 'licence texts and the required notice are shipped'); }

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
