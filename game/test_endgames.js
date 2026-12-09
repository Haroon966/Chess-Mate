// node game/test_endgames.js : tests for the Endgame practice trainer (endgames-data.js + endgames-core.js).
// 1. every drill FEN is legal and has your colour to move; 2. every K+P v K FEN is checked by an exact K+P v K solver
// (win drills must be won, defence drills must be drawn); 3. goal judging (mate, stalemate, draws, promotion, lost pieces,
// move limits, survive); 4. star scoring, Next up, best stars; 5. a few plies of K+Q v K with the bot defending (the page's loop).
'use strict';
const assert = require('assert');
const Chess = require('./engine.js'), Bot = require('./bot.js');
const EC = require('./endgames-core.js'), ED = require('./endgames-data.js');
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL ' + name); throw e; } };
const S = (fen) => Chess.fromFEN(fen);
const mv = (s, uci) => { const m = Chess.legal(s).find((x) => 'abcdefgh'[x.from & 7] + (8 - (x.from >> 3)) + 'abcdefgh'[x.to & 7] + (8 - (x.to >> 3)) === uci.slice(0, 4) && (!x.promo || x.promo === (uci[4] || 'q').toUpperCase())); assert(m, 'illegal ' + uci + ' in ' + Chess.toFEN(s)); return m; };
// play a list of uci moves through the run; returns the final {state, verdict}
function play(run, ucis) {
  let s = run._s || S(run.fen), v = null;
  for (const u of ucis) {
    assert(!v, 'drill already over before ' + u + ': ' + (v && v.code));
    const byUser = s.turn === run.user;
    s = Chess.apply(s, mv(s, u)); EC.push(run, s, Chess, byUser); v = EC.judge(run, s, Chess);
  }
  run._s = s;
  return { s, v };
}

// ---------------------------------------------------------------- exact K+P v K solver (white pawn), values: 1 = white wins
function solveKPK() {
  const win = new Uint8Array(2 * 64 * 64 * 64);
  const R = (s) => s >> 3, C = (s) => s & 7, adj = (a, b) => Math.max(Math.abs(R(a) - R(b)), Math.abs(C(a) - C(b))) <= 1;
  const km = []; for (let s = 0; s < 64; s++) { const l = []; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const r = R(s) + dr, c = C(s) + dc; if ((dr || dc) && r >= 0 && r < 8 && c >= 0 && c < 8) l.push(r * 8 + c); } km.push(l); }
  const pAtt = (wp, sq) => R(sq) === R(wp) - 1 && Math.abs(C(sq) - C(wp)) === 1;
  const I = (stm, wk, bk, wp) => ((stm * 64 + wk) * 64 + bk) * 64 + wp;
  function promoWin(wk, bk, q) { // black to move after queening on q: not capturable, not stalemate
    if (adj(bk, q) && !adj(wk, q)) return false;
    const att = (sq) => { if (adj(wk, sq)) return true; if (sq === q) return false;
      if (!(R(sq) === R(q) || C(sq) === C(q) || Math.abs(R(sq) - R(q)) === Math.abs(C(sq) - C(q)))) return false;
      const dr = Math.sign(R(sq) - R(q)), dc = Math.sign(C(sq) - C(q)); let r = R(q) + dr, c = C(q) + dc;
      while (r * 8 + c !== sq) { if (r * 8 + c === wk) return false; r += dr; c += dc; } return true; };
    return km[bk].some((x) => (x === q ? !adj(wk, q) : !att(x))) || att(bk);
  }
  for (let changed = true; changed;) {
    changed = false;
    for (let wk = 0; wk < 64; wk++) for (let bk = 0; bk < 64; bk++) for (let wp = 8; wp < 56; wp++) {
      if (wk === bk || wk === wp || bk === wp || adj(wk, bk)) continue;
      const iw = I(0, wk, bk, wp);
      if (!win[iw] && !pAtt(wp, bk)) {
        let w = km[wk].some((x) => x !== wp && !adj(x, bk) && win[I(1, x, bk, wp)]);
        const one = wp - 8;
        if (!w && one !== wk && one !== bk) {
          w = R(one) === 0 ? promoWin(wk, bk, one) : !!win[I(1, wk, bk, one)];
          if (!w && R(wp) === 6 && wp - 16 !== wk && wp - 16 !== bk) w = !!win[I(1, wk, bk, wp - 16)];
        }
        if (w) { win[iw] = 1; changed = true; }
      }
      const ib = I(1, wk, bk, wp);
      if (!win[ib]) {
        let k = 0, all = true;
        for (const x of km[bk]) { if (adj(x, wk) || pAtt(wp, x)) continue; k++; if (x === wp || !win[I(0, wk, x, wp)]) { all = false; break; } }
        if (k && all) { win[ib] = 1; changed = true; }
      }
    }
  }
  return (fen) => { const s = S(fen); return !!win[I(s.turn === 'w' ? 0 : 1, s.board.indexOf('wK'), s.board.indexOf('bK'), s.board.indexOf('wP'))]; };
}
const isKPK = (fen) => fen.split(' ')[0].replace(/[\d/]/g, '').split('').sort().join('') === 'KPk';

// ---------------------------------------------------------------- 1 + 2: the library
const DR = ED.DRILLS;
t('library shape', () => {
  assert(DR.length >= 11 && DR.length <= 14, 'about 12 drills');
  const ids = new Set();
  for (const d of DR) {
    assert(!ids.has(d.id), 'duplicate id ' + d.id); ids.add(d.id);
    assert(ED.LEVELS.some((l) => l.id === d.level), d.id + ' level');
    assert(['mate', 'promote', 'win', 'draw'].includes(d.goal), d.id + ' goal');
    assert(d.user === 'w' || d.user === 'b', d.id + ' user');
    assert(Array.isArray(d.fens) && d.fens.length >= 2 && d.fens.length <= 3, d.id + ' 2-3 variants');
    assert(new Set(d.fens).size === d.fens.length, d.id + ' variants differ');
    assert(Array.isArray(d.steps) && d.steps.length >= 3 && d.title && d.tip, d.id + ' explanation');
    if (d.goal === 'draw') assert(d.survive > 0, d.id + ' survive'); else assert(d.limit > 0 && d.par > 0 && d.par <= d.limit, d.id + ' par/limit');
    assert(ED.byId(d.id) === d);
  }
  ['kqk', 'krk', 'ladder', 'kpk-opp', 'kpk-draw', 'outside', 'square', 'lucena', 'philidor', 'qvp'].forEach((id) => assert(ids.has(id), 'has ' + id));
});
t('every FEN is legal and has your colour to move', () => {
  for (const d of DR) for (const f of d.fens) {
    const r = EC.validateFEN(f, Chess, d.user);
    assert(r.ok, d.id + ' ' + f + ': ' + r.error);
    const s = S(f);
    assert.strictEqual(s.turn, d.user, d.id + ' side to move');
    assert(Chess.legal(s).length > 0, d.id + ' has moves');
    assert.strictEqual(Chess.toFEN(s).split(' ')[0], f.split(' ')[0], d.id + ' FEN round trip');
    // material sanity: in win drills you are ahead; in defence drills you are not ahead
    const cu = EC.count(s.board, d.user), cd = EC.count(s.board, d.user === 'w' ? 'b' : 'w'), m = (c) => c.Q * 9 + c.R * 5 + c.B * 3 + c.N * 3 + c.P;
    if (d.goal === 'draw') assert(m(cu) <= m(cd), d.id + ' defender is not ahead'); else assert(m(cu) > m(cd), d.id + ' attacker is ahead');
    for (const k of Object.keys(d.keep || {})) assert(cu[k] >= d.keep[k], d.id + ' keeps ' + k);
  }
});
t('validateFEN rejects bad positions', () => {
  const bad = ['8/8/8/8/8/8/8/8 w - - 0 1', '8/8/8/3k4/8/8/8/Q3K3', 'k7/8/8/8/8/8/8/K7 x - - 0 1', '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
    '8/8/8/4k3/8/8/8/Q3K3 w - - 0 1' /* black in check, white to move */, '8/8/8/3kK3/8/8/8/Q7 w - - 0 1', 'P3k3/8/8/8/8/8/8/4K3 w - - 0 1',
    '8/8/8/3k4/8/8/8/Q3K3 b - - 0 1' /* fine position, wrong side for the user */, '8/8/9/3k4/8/8/8/Q3K3 w - - 0 1', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' /* stalemate */];
  bad.forEach((f, i) => assert(!EC.validateFEN(f, Chess, 'w').ok, 'should reject #' + i + ' ' + f));
  assert(EC.validateFEN('8/8/8/3k4/8/8/8/Q3K3 w - - 0 1', Chess, 'w').ok);
});
t('K+P v K positions are exact: wins are won, defences are drawn', () => {
  const probe = solveKPK();
  // the solver itself against textbook facts
  assert(probe('4k3/8/4K3/4P3/8/8/8/8 w - - 0 1') && probe('4k3/8/4K3/4P3/8/8/8/8 b - - 0 1'), 'king on the 6th in front wins');
  assert(!probe('8/8/8/4k3/8/4K3/4P3/8 w - - 0 1') && probe('8/8/8/4k3/8/4K3/4P3/8 b - - 0 1'), 'opposition decides');
  assert(!probe('8/8/8/5k2/P7/8/8/7K b - - 0 1') && probe('8/8/8/5k2/P7/8/8/7K w - - 0 1'), 'rule of the square');
  let checked = 0;
  for (const d of DR) for (const f of d.fens) {
    if (!isKPK(f)) continue;
    checked++;
    if (d.goal === 'draw') assert(!probe(f), d.id + ' must be a draw with correct defence: ' + f);
    else assert(probe(f), d.id + ' must be a forced win: ' + f);
    // and it is a real test: at least one of your moves throws it away
    const s = S(f), wrong = Chess.legal(s).filter((m) => { const n2 = Chess.apply(s, m), pcs = Chess.toFEN(n2).split(' ')[0]; if (!/P/.test(pcs)) return d.goal !== 'draw'; return d.goal === 'draw' ? probe(Chess.toFEN(n2)) : !probe(Chess.toFEN(n2)); });
    assert(wrong.length > 0, d.id + ' has a losing mistake: ' + f);
  }
  assert(checked >= 12, 'checked ' + checked + ' K+P v K positions');
});
t('other drills: the engine agrees you are winning / not lost', () => {
  for (const d of DR) for (const f of d.fens) {
    if (isKPK(f)) continue;
    const r = Bot.evaluate(S(f), { time: 60000, depth: 5 }); // fixed depth: deterministic, not load-dependent
    if (d.goal === 'draw') assert(r.score > -700 && !(r.mate != null && r.mate < 0), d.id + ' not lost at once: ' + f + ' ' + r.score);
    else assert(r.score > 100 || (r.mate != null && r.mate > 0), d.id + ' clearly better for you: ' + f + ' ' + r.score);
  }
});

// ---------------------------------------------------------------- 3: judging
const KQK = ED.byId('kqk'), KPKW = ED.byId('kpk-opp'), KPKD = ED.byId('kpk-draw'), PHIL = ED.byId('philidor'), QVP = ED.byId('qvp'), LAD = ED.byId('ladder'), LUC = ED.byId('lucena');
const drill = (base, over) => Object.assign({}, base, over || {});
const code = (r) => (r.v ? (r.v.ok ? 'ok:' : 'fail:') + r.v.code : null);
t('checkmate = success; stalemate in a mate drill = fail', () => {
  let run = EC.newRun(KQK, '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', Chess);
  let r = play(run, ['g1g7']);
  assert.strictEqual(code(r), 'ok:mate', 'Qg7#'); assert.strictEqual(run.userMoves, 1); assert.strictEqual(EC.stars(run, true), 3);
  run = EC.newRun(KQK, '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', Chess);
  r = play(run, ['g1g6']);
  assert.strictEqual(code(r), 'fail:stalemate', 'Qg6 is stalemate'); assert.strictEqual(EC.stars(run, false), 0);
  assert(/stalemate/i.test(r.v.title) && /not in check/.test(r.v.text));
  run = EC.newRun(KQK, '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['g1g2'])), null, 'a quiet move: still going');
});
t('losing material fails a win drill', () => {
  let run = EC.newRun(KQK, '8/8/8/3k4/8/8/3Q4/4K3 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['d2d4', 'd5d4'])), 'fail:material', 'K v K is a dead draw');
  run = EC.newRun(LAD, '8/8/8/3k4/8/8/R7/1R4K1 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a2a5', 'd5c4'])), null);
  run = EC.newRun(LAD, '8/8/8/3k4/8/8/R7/1R4K1 w - - 0 1', Chess);
  const r = play(run, ['a2c2', 'd5d4', 'c2c3', 'd4c3']);
  assert.strictEqual(code(r), 'fail:lost', 'lost a rook in the ladder'); assert(/rook/.test(r.v.title));
  run = EC.newRun(QVP, '3Q4/8/8/8/8/8/3pk3/K7 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['d8d2', 'e2d2'])), 'fail:material', 'Qxd2+?? Kxd2');
});
t('move limit', () => {
  const run = EC.newRun(drill(KQK, { limit: 2, par: 1 }), '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['e1e2', 'd5d6'])), null);
  const r = play(run, ['e2e3']);
  assert.strictEqual(code(r), 'fail:limit', 'limit reached after your 2nd move'); assert(/2 moves/.test(r.v.text));
});
t('repetition and the 50-move rule fail a win drill but hold a defence', () => {
  let run = EC.newRun(KQK, '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a1a2', 'd5d6', 'a2a1', 'd6d5', 'a1a2', 'd5d6', 'a2a1'])), null, 'twice is not a draw yet');
  assert.strictEqual(code(play(run, ['d6d5'])), 'fail:repetition', 'threefold');
  run = EC.newRun(KQK, '8/8/8/3k4/8/8/8/Q3K3 w - - 99 1', Chess);
  assert.strictEqual(code(play(run, ['a1a2'])), 'fail:fifty');
  run = EC.newRun(PHIL, '8/4k3/r7/4PK2/8/8/8/1R6 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a6b6', 'b1b2', 'b6a6', 'b2b1', 'a6b6', 'b1b2', 'b6a6', 'b2b1'])), 'ok:repetition', 'threefold holds a defence');
  run = EC.newRun(PHIL, '8/4k3/r7/4PK2/8/8/8/1R6 b - - 98 1', Chess);
  assert.strictEqual(code(play(run, ['a6b6', 'b1b2'])), 'ok:fifty');
});
t('promotion goal: a safe queen wins, a queen that can be taken does not, a lost pawn fails', () => {
  let run = EC.newRun(KPKW, '8/4Pk2/8/4K3/8/8/8/8 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['e7e8q'])), null, 'Kxe8 is possible: not yet');
  assert.strictEqual(code(play(run, ['f7e8'])), 'fail:material', 'K v K after the capture');
  run = EC.newRun(KPKW, '3k4/8/3KP3/8/8/8/8/8 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['e6e7', 'd8c8', 'e7e8q'])), 'ok:promoted');
  run = EC.newRun(KPKW, '8/8/8/8/2k5/8/4P3/6K1 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['e2e4', 'c4d4', 'e4e5', 'd4e5'])), 'fail:material');
  run = EC.newRun(LUC, '1K6/2P5/5k2/8/8/8/8/3r3R w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['c7c8q'])), 'ok:promoted', 'rooks still on: a safe queen is enough');
  run = EC.newRun(LUC, '1K6/2P5/5k2/8/8/8/8/2r4R w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['c7c8q'])), null, 'Rxc8 is possible');
  assert.strictEqual(code(play(run, ['c1c8', 'b8c8'])), 'ok:won', 'K+R v K left');
  run = EC.newRun(LUC, '1K6/2P5/3k4/8/8/8/8/2r4R w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['h1h2', 'c1c7'])), 'fail:pawnlost', 'pawn gone, nothing to promote');
  run = EC.newRun(LUC, '1K6/2P5/5k2/8/8/8/8/2r4R w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['h1h2', 'c1c7'])), null, 'Rxc7 but Kxc7 is coming');
  assert.strictEqual(code(play(run, ['b8c7'])), 'ok:won');
});
t('win goal (queen v pawn): win the pawn and keep the queen; the pawn must not queen', () => {
  let run = EC.newRun(QVP, QVP.fens[0], Chess);
  assert.strictEqual(code(play(run, ['g1g2'])), null);
  run = EC.newRun(QVP, '8/8/8/8/8/8/1k1p4/3K2Q1 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['d1d2'])), 'ok:won', 'Kxd2 leaves a bare king');
  run = EC.newRun(QVP, '8/8/8/6Q1/8/8/3p4/K1k5 w - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['g5h5', 'd2d1q'])), 'fail:defpromo', 'the pawn queened');
  run = EC.newRun(QVP, '8/8/8/8/8/8/3p4/K1k1Q3 w - - 0 1', Chess);
  assert.notStrictEqual(code(play(run, ['e1d2'])), 'ok:won', 'Qxd2+?? Kxd2 is not a win');
});
t('defence drills: survive, win the pawn, stalemate; a promotion or a lost rook fails', () => {
  let run = EC.newRun(drill(KPKD, { survive: 2 }), '8/8/4k3/8/4PK2/8/8/8 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['e6f6', 'e4e5'])), null, 'one move held');
  assert.strictEqual(code(play(run, ['f6e6', 'f4e4'])), 'ok:survived', 'two moves held'); assert.strictEqual(EC.stars(run, true), 3);
  run = EC.newRun(KPKD, '8/8/8/8/8/8/k3P3/2K5 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a2a3', 'e2e4', 'a3a4', 'e4e5', 'a4a5', 'e5e6', 'a5a6', 'e6e7', 'a6a7', 'e7e8q'])), 'fail:promoted');
  run = EC.newRun(KPKD, '8/8/8/8/8/8/3kP3/7K b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['d2e2'])), 'ok:material', 'pawn captured: K v K');
  run = EC.newRun(KPKD, '5k2/4P3/3K4/8/8/8/8/8 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['f8e8', 'd6e6'])), 'ok:stalemate', 'Ke6 stalemates');
  run = EC.newRun(PHIL, '8/4k3/r7/4PK2/8/8/8/1R6 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a6a5', 'b1b5', 'a5b5'])), null);
  run = EC.newRun(PHIL, '8/4k3/r7/4PK2/8/8/8/1R6 b - - 0 1', Chess);
  const r = play(run, ['a6f6', 'e5f6']);
  assert.strictEqual(code(r), 'fail:lost', 'rook lost'); assert(/rook/.test(r.v.title));
  run = EC.newRun(PHIL, '8/4k3/r7/4PK2/8/8/8/1R6 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a6a5', 'b1b2', 'a5e5'])), null, 'Rxe5+?? Kxe5 is not a pawn win yet');
  run = EC.newRun(PHIL, '8/4k3/r7/4P3/8/8/5K2/1R6 b - - 0 1', Chess);
  assert.strictEqual(code(play(run, ['a6a5', 'b1b2', 'a5e5'])), 'ok:pawnwon', 'pawn won, rooks on');
});

// ---------------------------------------------------------------- 4: stars, progress
t('stars', () => {
  const run = EC.newRun(drill(KQK), KQK.fens[0], Chess);
  run.userMoves = 10; assert.strictEqual(EC.stars(run, true), 3);
  run.userMoves = 11; assert.strictEqual(EC.stars(run, true), 2);
  run.hints = 1; run.userMoves = 3; assert.strictEqual(EC.stars(run, true), 1);
  assert.strictEqual(EC.stars(run, false), 0);
});
t('nextUp, setBest, pickFen, summary', () => {
  assert.strictEqual(EC.nextUp(DR, {}), DR[0]);
  const best = {}; DR.forEach((d) => { best[d.id] = 3; }); best[DR[4].id] = 0;
  assert.strictEqual(EC.nextUp(DR, best), DR[4]);
  best[DR[4].id] = 2; assert.strictEqual(EC.nextUp(DR, best), DR[4]);
  best[DR[4].id] = 3; assert.strictEqual(EC.nextUp(DR, best), null);
  let b = EC.setBest({}, 'kqk', 2); b = EC.setBest(b, 'kqk', 1); assert.strictEqual(b.kqk, 2); b = EC.setBest(b, 'kqk', 3); assert.strictEqual(b.kqk, 3);
  assert.strictEqual(EC.setBest({}, 'x', 0).x, undefined);
  const d = DR[0];
  for (let i = 0; i < 20; i++) { const f = EC.pickFen(d, Math.random, d.fens[0]); assert(d.fens.includes(f) && f !== d.fens[0]); }
  assert.strictEqual(EC.pickFen(d, () => 0.999), d.fens[d.fens.length - 1]);
  DR.forEach((x) => assert(EC.summary(x).length > 10 && EC.target(x)));
});

// ---------------------------------------------------------------- 5: the page loop in node (bot defends K+Q v K)
t('K+Q v K: you move, the bot defends at full strength, the judge watches', () => {
  const run = EC.newRun(KQK, KQK.fens[0], Chess);
  let s = S(run.fen); const hist = [Bot.hash(s)[0]];
  const mine = ['a1a4', 'e1d2', 'd2d3']; let v = null, botMoves = 0;
  for (const u of mine) {
    const legalNow = Chess.legal(s).some((m) => 'abcdefgh'[m.from & 7] + (8 - (m.from >> 3)) + 'abcdefgh'[m.to & 7] + (8 - (m.to >> 3)) === u);
    const m = legalNow ? mv(s, u) : Bot.evaluate(s, { time: 60000, depth: 4 }).move; // the hint move when the planned one is not legal
    s = Chess.apply(s, m); EC.push(run, s, Chess, true); v = EC.judge(run, s, Chess); if (v) break;
    const reply = Bot.choose(s, { depth: 4 }, { history: hist.slice(0, -1) }); // fixed depth (the page uses time + depth 30)
    assert(reply, 'bot has a reply'); botMoves++;
    s = Chess.apply(s, reply); hist.push(Bot.hash(s)[0]); EC.push(run, s, Chess, false); v = EC.judge(run, s, Chess); if (v) break;
    // the defending king never takes the queen when it is protected, and never stands still
    assert(s.board.includes('wQ'), 'queen still on the board');
  }
  assert.strictEqual(v, null, 'still playing after 3 moves');
  assert.strictEqual(run.userMoves, 3); assert.strictEqual(botMoves, 3);
  const hint = Bot.evaluate(s, { time: 60000, depth: 5 });
  assert(hint.move && hint.score > 500, 'hint: a winning move for you');
});

console.log('test_endgames: ' + n + ' tests passed');
