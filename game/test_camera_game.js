// node test_camera_game.js - games with illegal moves that both players carried on from: the hand-off from the camera app (camera-game.js),
// the PGN comment that holds the rest of such a game (pgn.js), and that the review does not judge those moves (review-core.js).
const fs = require('fs'), path = require('path'), vm = require('vm');
const Chess = require('./engine.js'), PGN = require('./pgn.js'), CG = require('./camera-game.js'), CC = require('./chesscom.js'), RC = require('./review-core.js'), AS = require('./analysis-store.js'), Bot = require('./bot.js'), AC = require('./ana-core.js');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'tests/camera-fixture.json'), 'utf8'));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const enc = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o), 'utf8').toString('base64url');
const copy = (o) => JSON.parse(JSON.stringify(o));
const statesOf = (g) => g.moves.reduce((a, m) => a.concat(Chess.apply(a[a.length - 1], m)), [g.start]);
const END = '1Q4k1/5ppp/4p3/3p4/8/6P1/r1r2PKP/8 b';
const endOf = (g) => Chess.toFEN(statesOf(g).pop(), 1).split(' ').slice(0, 2).join(' ');

// ---------- the hand-off, good
ok(CG.payloadOf('#game=abc') === 'abc' && CG.payloadOf('#paste') === null && CG.payloadOf('') === null && CG.payloadOf('#game=') === '', 'payloadOf');
const r = CG.read(enc(FX.game));
ok(r.ok && r.game.moves.length === 61 && r.game.illegal === 2 && endOf(r.game) === END, 'example game: 61 half-moves, right last position ' + r.error);
ok(r.game.moves[20].illegal === 'Bishops move diagonally.' && r.game.moves[30].illegal === 'Knights move in an L shape.' && r.game.moves.filter((m) => m.illegal).length === 2, 'the illegal moves carry their reasons');
const rec = CG.toRecord(r.game, 'b');
ok(rec.mode === 'import' && rec.src === 'camera' && rec.color === 'b' && rec.moves === 61 && CG.toRecord(r.game, 'x').color === null, 'history record');
ok(rec.id === CG.toRecord(CG.read(enc(FX.game)).game, null).id && /^cam_[\w.%-]+$/.test(rec.id), 'the id is stable and safe');
{ const o = copy(FX.game); o.id = '<img src=x> \u00fc"\''; const q = CG.read(enc(o)); ok(q.ok && /^cam_[\w.%-]+$/.test(CG.toRecord(q.game, null).id), 'odd id becomes safe'); }
{ const o = copy(FX.game); o.white = '<b>Zo\u00eb</b> "Q" \\'; o.result = '1-0'; const q = CG.read(enc(o)), t = CG.toRecord(q.game, 'w'), g = PGN.parse(t.pgn); ok(q.ok && t.white === o.white && t.reason === 'Won' && g.moves.length === 61 && g.result === '1-0', 'names are kept as text, the PGN still reads'); }
{ const o = copy(FX.game); o.playedIllegal[0].reason = 'Odd {reason} (here)\nyes'; const q = CG.read(enc(o)); const g = PGN.parse(CG.toRecord(q.game, null).pgn); ok(g.moves.length === 61 && g.moves[20].illegal === 'Odd reason here yes', 'a reason cannot break the PGN: ' + g.moves[20].illegal); }
{ const o = copy(FX.game); o.extra = { a: 1 }; ok(CG.read(enc(o)).ok, 'unknown fields are ignored'); }

// ---------- PGN round trip, history, backup
const back = PGN.parse(rec.pgn);
ok(!back.error && JSON.stringify(back.moves) === JSON.stringify(r.game.moves) && JSON.stringify(back.start) === JSON.stringify(r.game.start), 'stored PGN gives the same game back');
ok(PGN.build(back) === PGN.build(PGN.parse(PGN.build(back))), 'build and parse are stable');
ok(/10\. Nd2 Qxb5 \{The next move is illegal, but both players carried on\./.test(rec.pgn.replace(/\s+/g, ' ')), 'other programs see the legal moves only');
const load = () => { const m = new Map(), ctx = { localStorage: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } } }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'store.js'), 'utf8'), ctx); return ctx.Store; };
const S = load(); S.history.add(rec); S.history.add(CG.toRecord(r.game, 'w'));
ok(S.history.list().length === 1 && S.history.get(rec.id).color === 'w', 'saved once, the second time updates it');
const S2 = load(); S2.importAll(JSON.stringify(S.exportAll()));
ok(PGN.parse(S2.history.get(rec.id).pgn).moves.length === 61, 'backup and restore keep the whole game');
{ const o = copy(FX.game); ok(CG.sameMoves(rec.pgn, CG.toRecord(CG.read(enc(o)).game, null).pgn), 'sameMoves: same game'); o.moves = o.moves.split(' ').slice(0, 60).join(' '); ok(!CG.sameMoves(rec.pgn, CG.toRecord(CG.read(enc(o)).game, null).pgn), 'sameMoves: one move less'); }

// ---------- the hand-off, bad
const bad = (name, change, re) => { const o = copy(FX.game); const p = change(o); const q = CG.read(typeof p === 'string' ? p : enc(o)); ok(!q.ok && re.test(q.error), `${name}: ${q.ok ? 'accepted' : q.error}`); };
bad('empty', () => '' + '', /./); ok(!CG.read('').ok, 'empty payload');
bad('not base64url', () => 'a+b/==', /damaged/); bad('cut off', () => enc(FX.game).slice(0, 700), /damaged/); bad('not JSON', () => enc('hello'), /damaged/); bad('null', () => enc('null'), /damaged/); bad('array', () => enc('[]'), /damaged/);
bad('bad UTF-8', () => Buffer.from([0x7b, 0xff, 0x7d]).toString('base64url'), /damaged/); bad('too large', () => 'A'.repeat(CG.MAX_PAYLOAD + 1), /too large/);
bad('newer version', (o) => { o.v = 2; }, /newer/); bad('no version', (o) => { delete o.v; }, /not hold/); bad('source', (o) => { o.src = 'x'; }, /camera app/);
bad('id', (o) => { o.id = ''; }, /id/); bad('date', (o) => { o.started = 'yesterday'; }, /date/); bad('name', (o) => { o.white = { a: 1 }; }, /name/); bad('long name', (o) => { o.black = 'x'.repeat(200); }, /name/); bad('result', (o) => { o.result = '2-0'; }, /result/);
bad('start FEN', (o) => { o.start = 'x'; }, /start position/); bad('start without a king', (o) => { o.start = 'rnbq1bnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1'; }, /no king/);
bad('no moves', (o) => { o.moves = ' '; o.playedIllegal = []; }, /no moves/); bad('moves not text', (o) => { o.moves = 5; }, /missing/); bad('too many moves', (o) => { o.moves = 'Nf3 '.repeat(CG.MAX_PLIES + 1); }, /too many/);
bad('an impossible move', (o) => { o.moves = o.moves.replace('Qxb5 ', 'Qxb1 '); }, /Move 10 of Black \(Qxb1\) is not possible/);
bad('illegal move not in the list', (o) => { o.playedIllegal.shift(); }, /Move 11 of White.*not in the list/); bad('list entry for a legal move', (o) => { o.playedIllegal[0].ply = 3; }, /marked as illegal/);
bad('same ply twice', (o) => { o.playedIllegal[1].ply = 21; }, /list of illegal/); bad('ply out of range', (o) => { o.playedIllegal[1].ply = 99; }, /list of illegal/); bad('list not an array', (o) => { o.playedIllegal = {}; }, /list of illegal/);
bad('squares differ', (o) => { o.playedIllegal[0].to = 'd8'; }, /does not match its entry/); bad('piece differs', (o) => { o.playedIllegal[0].piece = 'queen'; }, /does not match its entry/); bad('inherited piece name', (o) => { o.playedIllegal[0].piece = 'constructor'; }, /Move 11/);
bad('position differs', (o) => { o.playedIllegal[0].position = o.playedIllegal[0].position.replace('Bpppp', '1pppp'); }, /position after move 11/); bad('position: side to move', (o) => { o.playedIllegal[0].position = o.playedIllegal[0].position.replace(' b ', ' w '); }, /position after/);
bad('no position', (o) => { delete o.playedIllegal[0].position; }, /position after/);

// ---------- the ways the camera app writes an illegal move
const st = (fen) => Chess.fromFEN(fen), after = (fen, t) => { const s = st(fen), m = PGN.illegalMove(s, t); return m && Chess.toFEN(Chess.apply(s, m), 1).split(' ').slice(0, 3).join(' '); };
ok(after('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1', 'Pd2-d5') === '4k3/8/8/3P4/8/8/8/4K3 b -' && after('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1', 'd2-d5') === '4k3/8/8/3P4/8/8/8/4K3 b -', 'pawn with and without its letter');
ok(after('4k3/8/8/8/8/8/8/RN2K2R w KQ - 0 1', 'Ke1-c1,Ra1-d1') === '4k3/8/8/8/8/8/8/1NKR3R b -', 'castling that was not allowed');
ok(after('4k3/8/3P4/8/8/8/8/4K3 w - - 0 1', 'Pd6-d8=Q') === '3Qk3/8/8/8/8/8/8/4K3 b -', 'promotion');
ok(after('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'Ra1-b3') === '4k3/8/8/8/8/1R6/8/4K2R b K', 'castling rights');
for (const t of ['Nb4-c6', 'Bd6-e7', 'Pd6-e8', 'Pd6-d6', 'Ke1-e8', 'Pd6-d7', 'Ke1-g1,Rh1-f1', 'hello']) ok(after('4k3/8/3P4/8/8/8/8/4K3 w - - 0 1', t) === null, 'makes no sense or is legal: ' + t);
{ // a full round trip of each kind, from a set-up position; Black to move first as well
  for (const [fen, words] of [['4k3/8/3P4/8/8/8/8/RN2K2R w KQ - 0 1', 'Ke1-c1,Ra1-d1 Kf8 Pd6-d8=N Kg8'], ['r3k3/3p4/8/8/8/8/8/4K3 b q - 0 5', 'Pd7-d4 Kd2 Ra8-b6 Kd3']]) {
    let s = st(fen); const o = { v: 1, src: 'camera', id: 'x', started: '2026-01-02T03:04:05Z', start: fen, moves: words, playedIllegal: [], white: '', black: '', result: '*' };
    const NM = { K: 'king', P: 'pawn', R: 'rook' };
    words.split(' ').forEach((w, i) => { const x = /^([KPR])(..)-(..)/.exec(w), m = x ? PGN.illegalMove(s, w) : PGN.parseSAN(s, w); s = Chess.apply(s, m); if (x) o.playedIllegal.push({ ply: i + 1, piece: NM[x[1]], from: x[2], to: x[3], reason: '', position: Chess.toFEN(s, 1).replace('3N', '3N~') }); });
    const q = CG.read(enc(o)), g = q.ok && PGN.parse(CG.toRecord(q.game, null).pgn);
    ok(q.ok && !g.error && JSON.stringify(g.moves) === JSON.stringify(q.game.moves), `round trip ${words}: ${q.error || g.error}`);
  }
}

// ---------- what the camera app itself sends: the folder name as id, local time without a zone, pawns with their letter
{
  const o = copy(FX.game); o.id = 'game-2026-01-02T10-42-45-moves'; o.started = '2026-01-02T10:42:45.029664';
  const q = CG.read(enc(o)), rc = q.ok && CG.toRecord(q.game, null);
  ok(q.ok && q.game.date === new Date(2026, 0, 2, 10, 42, 45, 29).getTime(), 'started is local time, not UTC');
  ok(rc.id === 'cam_game-2026-01-02T10-42-45-moves' && /\[Date "2026\.01\.02"\]/.test(rc.pgn), 'id and date of the entry');
  o.started = '2026-01-02T23:30:00.000'; ok(/\[Date "2026\.01\.02"\]/.test(CG.toRecord(CG.read(enc(o)).game, null).pgn), 'a late game keeps its day');
  const legal = { v: 1, src: 'camera', id: 'a', started: o.started, start: FX.game.start, moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#', playedIllegal: [], white: '', black: '', result: '1-0' }, l = CG.read(enc(legal));
  ok(l.ok && l.game.illegal === 0 && !/illegal/.test(CG.toRecord(l.game, 'w').pgn), 'no illegal moves: an empty list and a plain PGN');
  const send = (start, moves, e) => { const q = CG.read(enc({ v: 1, src: 'camera', id: 'b', started: o.started, start, moves, playedIllegal: [{ ply: 1, reason: 'Not allowed.', ...e }], white: '', black: '', result: '*' })); if (!q.ok) return q.error; const g = PGN.parse(CG.toRecord(q.game, null).pgn); return !g.error && JSON.stringify(g.moves) === JSON.stringify(q.game.moves); };
  ok(send('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1', 'Ke1-g1,Rh1-f1 Ke7', { piece: 'king', from: 'e1', to: 'g1', position: '4k3/8/8/8/8/5r2/8/5RK1 b - - 1 1' }) === true, 'castling through check');
  ok(send('4k3/8/3P4/8/8/8/8/4K3 w - - 0 1', 'Pd6-d8=Q+ Kxd8', { piece: 'pawn', from: 'd6', to: 'd8', position: '3Q~k3/8/8/8/8/8/8/4K3 b - - 0 1' }) !== true, 'a check sign after an illegal move is not in the contract');
  ok(send('2k5/8/3P4/8/8/8/8/4K3 w - - 0 1', 'Pd6-e8=Q Kb7', { piece: 'pawn', from: 'd6', to: 'e8', position: '2k1Q~3/8/8/8/8/8/8/4K3 b - - 0 1' }) === true, 'promotion from the sixth rank to another file');
  ok(send('4k3/8/8/8/8/8/3P4/3QK3 w - - 0 1', 'Qd1-d2 Ke7', { piece: 'queen', from: 'd1', to: 'd2', position: '4k3/8/8/8/8/8/3Q4/4K3 b - - 0 1' }) === true, 'taking an own piece');
  ok(CG.MAX_PAYLOAD >= 65536, 'the longest address the app sends fits');
}

// ---------- paste PGN
const p = CC.pasteToRecord(FX.pgn, {});
ok(p.ok && !p.warning && !p.cut && p.record.moves === 61, 'pasted camera PGN: the whole game');
{ const g = PGN.parse(p.record.pgn); ok(!g.error && endOf(g) === END && g.moves[20].illegal === 'Bishops move diagonally.' && g.moves[30].illegal === 'Knights move in an L shape.', 'pasted camera PGN: last position and reasons'); }
ok(CC.pasteToRecord(FX.pgn.replace(/\n1\. [^]*$/, (t) => t.replace(/ /g, (m, i) => (i % 7 ? ' ' : '\r\n'))), {}).record.moves === 61, 'wrapped lines');
{ const q = CC.pasteToRecord(FX.pgn.replace('Nxd7 12.', 'Zz9 12.'), {}); ok(q.ok && q.record.moves === 21 && /goes on in a comment that could not be read/.test(q.cut), 'broken comment is reported: ' + q.cut); }
{ const q = CC.pasteToRecord(FX.pgn.replace(/ 20\. Ng4[^]*$/, ''), {}); ok(q.ok && q.record.moves === 38 && q.cut, 'text cut off in the comment is reported'); }
{ const q = CC.pasteToRecord(FX.pgn.replace(/ so the rest of the game stands here:[^}]*/, ''), {}); ok(q.ok && q.record.moves === 20 && q.cut, 'comment without the moves is reported'); }
{ const g = PGN.parse('1. e4 {The next move is illegal in some countries} e5 2. Nf3 {[%clk 0:01:00]} *'); ok(!g.error && g.moves.length === 3 && !g.cut, 'other comments stay comments'); }
ok(PGN.build({ start: Chess.newGame(), moves: PGN.parse('1. e4 e5').moves, tags: { Date: 'x' }, comments: ['a'], glyphs: ['!'], result: '*' }).endsWith('\n\n1. e4! {a} 1... e5 *\n'), 'a normal PGN is written as before');
ok(AC.parseInput(rec.pgn).ok && AC.parseInput(rec.pgn).game.moves.length === 61, 'analysis board reads it');

// ---------- a king left where it can be taken
{
  const s0 = st('4k3/8/8/8/8/8/4r3/4K2R w K - 0 1'), m = PGN.illegalMove(s0, 'Rh1-h5'), s1 = Chess.apply(s0, m);
  ok(m.illegal === 'The king is in check, and this does not stop it.' && !Chess.sound(s1) && Chess.sound(s0), 'sound()');
  ok(Chess.legal(s1).every((x) => s1.board[x.to] !== 'wK') && require('./sf-engine.js').terminal(s1).move === null, 'Stockfish is not asked, no king is taken');
  const m2 = PGN.parseSAN(s1, 'Rd2'), s2 = Chess.apply(s1, m2), m3 = Chess.legal(s2)[0], states = [s0, s1, s2, Chess.apply(s2, m3)];
  const res = states.map((s) => Bot.evaluate(s, { depth: 2, time: 300, multipv: 2 })), rc = RC.build(states, [m, m2, m3], res, { youColor: 'b' });
  ok(rc.cls[0] === 'illegal' && rc.cls[1] === null && typeof rc.cls[2] === 'string' && rc.acc.b === null && rc.E[1] === rc.E[0], 'that move and the reply have no label, the graph stays put: ' + rc.cls);
}

// ---------- the review of the example with made-up engine results that swing at every move
{
  const g = r.game, states = statesOf(g), res = states.map((s, i) => ({ score: i % 2 ? 900 : 900, mate: null, move: Chess.legal(s)[0] || null, pv: [], alts: [], depth: 1 }));
  const rc = RC.build(states, g.moves, res, { youColor: 'w', sanFull: PGN.sanFull });
  ok(rc.cls.length === 61 && rc.cls.filter((c) => c === 'illegal').length === 2 && rc.cls[20] === 'illegal' && rc.cls[30] === 'illegal' && !rc.cls.includes(null), 'only the two illegal moves have no label');
  ok(rc.phaseN.w.opening + rc.phaseN.w.middlegame + rc.phaseN.w.endgame === 29 && rc.phaseN.b.opening + rc.phaseN.b.middlegame + rc.phaseN.b.endgame === 30, 'they do not count for accuracy');
  ok(Object.values(rc.count.w).reduce((a, b) => a + b) === 29 && rc.loss[20] === 0 && !rc.bestSan[20] && !rc.tactic[20], 'nor in the counts');
  ok(!rc.mistakeIdx.includes(20) && !rc.mistakeIdx.includes(30) && !rc.keyMoments.some((k) => k.i === 20 || k.i === 30) && rc.mistakeIdx.length > 0, 'nor as a mistake');
  const tac = RC.missedTactics(states, g.moves, res, rc, {}); ok(!tac.some((t) => t.fen.startsWith(FX.game.playedIllegal[0].position.slice(0, 8)) && t.played === 'g5d7') && !tac.some((t) => t.played === 'c5e3'), 'nor as a missed tactic');
  const e = AS.build({ gid: rec.id, rec, states, mv: g.moves, res, rc, you: 'w' }); ok(e.n === 61 && !e.mist.some((m) => m.i === 20 || m.i === 30) && e.mist.length > 0, 'nor in My Mistakes');
}

console.log(`camera-game: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
