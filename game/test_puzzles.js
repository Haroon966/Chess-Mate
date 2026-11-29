// Validates puzzles-data.json with the repo engine. Run: node test_puzzles.js
const fs = require('fs'), path = require('path');
const Chess = require('./engine.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const uciOf = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
const mat = (b, c) => b.reduce((n, p) => n + (p && p[0] === c ? Chess.VAL[p[1]] : 0), 0);

const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'puzzles-data.json'), 'utf8'));
ok(data.version >= 1 && Array.isArray(data.puzzles), 'data shape');
ok(data.puzzles.length >= 50, 'at least 50 puzzles, have ' + data.puzzles.length);
ok(fs.statSync(path.join(__dirname, 'puzzles-data.json')).size <= 600 * 1024, 'data file within 600 KB budget');
const ids = new Set(), fens = new Set();
for (const p of data.puzzles) {
  const tag = p.id;
  ok(typeof p.id === 'string' && p.id && !ids.has(p.id), tag + ' unique id'); ids.add(p.id);
  ok(!fens.has(p.fen), tag + ' duplicate fen'); fens.add(p.fen);
  ok(['mate', 'win'].includes(p.goal), tag + ' goal');
  ok(typeof p.theme === 'string' && p.theme, tag + ' theme label');
  ok(Number.isFinite(p.rating) && p.rating >= 400 && p.rating <= 2400, tag + ' rating in 400..2400 (' + p.rating + ')');
  ok(Array.isArray(p.themes) && p.themes.every((t) => typeof t === 'string' && /^[a-zA-Z0-9]+$/.test(t)), tag + ' themes array');
  if (p.themes) ok((p.goal === 'mate') === p.themes.includes('mate'), tag + ' goal matches mate theme');
  ok(Array.isArray(p.moves) && p.moves.length % 2 === 1, tag + ' solution has odd length (solver moves last)');
  let s;
  try { s = Chess.fromFEN(p.fen); } catch (e) { ok(false, tag + ' bad fen'); continue; }
  const wk = s.board.filter((x) => x === 'wK').length, bk = s.board.filter((x) => x === 'bK').length;
  ok(wk === 1 && bk === 1, tag + ' one king each');
  ok(!Chess.attacked(s.board, Chess.kingSq(s.board, Chess.opp(s.turn)), s.turn), tag + ' side not to move is not in check');
  ok(Chess.legal(s).length > 0, tag + ' side to move has moves');
  if (p.lastMove !== undefined) {
    ok(typeof p.lastMove === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(p.lastMove), tag + ' lastMove uci');
    ok(p.lastMove.slice(2, 4) !== p.lastMove.slice(0, 2) && s.board[8 * (8 - +p.lastMove[3]) + 'abcdefgh'.indexOf(p.lastMove[2])] !== null, tag + ' lastMove destination occupied');
  }
  const solver = s.turn;
  let good = true;
  p.moves.forEach((u, i) => {
    if (!good) return;
    const m = Chess.legal(s).find((x) => uciOf(x) === u);
    if (!m) { ok(false, `${tag} move ${i} ${u} is illegal`); good = false; return; }
    s = Chess.apply(s, m);
    const st = Chess.status(s), last = i === p.moves.length - 1;
    if (p.goal === 'mate') ok(last ? st === 'checkmate' : st !== 'checkmate' && st !== 'stalemate', `${tag} mate only on final move (ply ${i}, status ${st})`);
    else ok(st !== 'checkmate' && st !== 'stalemate' || last, `${tag} no early game end (ply ${i})`);
  });
  if (!good) continue;
  const mm = /^Mate in (\d)$/.exec(p.theme);
  if (mm) ok(p.goal === 'mate' && +mm[1] === (p.moves.length + 1) / 2, tag + ' theme matches length');
  void solver;
}
console.log(`puzzles: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
