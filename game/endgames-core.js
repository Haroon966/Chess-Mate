// endgames-core.js: pure logic of the Endgame practice trainer (endgames.html). UMD, global EndgamesCore; node: require('./endgames-core.js').
// No DOM, no storage: the page passes the Chess engine (engine.js) in. Tested by test_endgames.js.
//   validateFEN(fen, Chess, user?) -> { ok, error }        legal position (kings, pawns, check, side to move = user)
//   count(board, color) -> { K, Q, R, B, N, P }
//   newRun(drill, fen, Chess) -> run                        one attempt at a drill (track with push(run, state) after every ply)
//   push(run, state, Chess, byUser)                         record a position (repetition) and count your moves
//   judge(run, state, Chess) -> null | { ok, code, title, text }   is the drill over? (call after every ply)
//   stars(run, ok) -> 0..3      3 = within par and no hints, 2 = done, 1 = done with hints, 0 = failed
//   pickFen(drill, rnd, last) / nextUp(drills, best) / setBest(best, id, stars) / summary(drill)
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EndgamesCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const NAME = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const VAL = { Q: 9, R: 5, B: 3, N: 3, P: 1, K: 0 };
  const opp = (c) => (c === 'w' ? 'b' : 'w');
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // ---------- FEN legality ----------
  function validateFEN(fen, Chess, user) {
    const bad = (error) => ({ ok: false, error });
    if (typeof fen !== 'string') return bad('not a string');
    const f = fen.trim().split(/\s+/);
    if (f.length < 4) return bad('needs at least 4 fields');
    const rows = f[0].split('/');
    if (rows.length !== 8) return bad('needs 8 ranks');
    const n = { wK: 0, bK: 0, wP: 0, bP: 0 };
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (/[1-8]/.test(ch)) { c += +ch; continue; }
        if (!/[kqrbnpKQRBNP]/.test(ch)) return bad('bad piece letter ' + ch);
        const col = ch === ch.toUpperCase() ? 'w' : 'b', t = ch.toUpperCase();
        if (t === 'K') n[col + 'K']++;
        if (t === 'P') { n[col + 'P']++; if (r === 0 || r === 7) return bad('pawn on the first or last rank'); }
        c++;
      }
      if (c !== 8) return bad('rank ' + (8 - r) + ' has ' + c + ' squares');
    }
    if (n.wK !== 1 || n.bK !== 1) return bad('each side needs exactly one king');
    if (n.wP > 8 || n.bP > 8) return bad('too many pawns');
    if (f[1] !== 'w' && f[1] !== 'b') return bad('side to move must be w or b');
    if (user && f[1] !== user) return bad('the side to move must be your colour (' + user + ')');
    if (!/^(-|K?Q?k?q?)$/.test(f[2]) || f[2] === '') return bad('bad castling field');
    if (f[2] !== '-') return bad('drills have no castling rights');
    if (f[3] !== '-' && !/^[a-h][36]$/.test(f[3])) return bad('bad en-passant field');
    if (!Chess) return { ok: true };
    const s = Chess.fromFEN(fen);
    const wk = Chess.kingSq(s.board, 'w'), bk = Chess.kingSq(s.board, 'b');
    if (Math.max(Math.abs((wk >> 3) - (bk >> 3)), Math.abs((wk & 7) - (bk & 7))) <= 1) return bad('the kings touch');
    const other = opp(s.turn);
    if (Chess.attacked(s.board, Chess.kingSq(s.board, other), s.turn)) return bad('the side not to move is in check');
    const st = Chess.status(s);
    if (st === 'checkmate' || st === 'stalemate' || st === 'insufficient') return bad('the position is already over (' + st + ')');
    return { ok: true };
  }

  function count(board, color) {
    const o = { K: 0, Q: 0, R: 0, B: 0, N: 0, P: 0 };
    for (let i = 0; i < 64; i++) { const p = board[i]; if (p && p[0] === color) o[p[1]]++; }
    return o;
  }
  const material = (c) => c.Q * 9 + c.R * 5 + c.B * 3 + c.N * 3 + c.P;
  const bare = (c) => !c.Q && !c.R && !c.B && !c.N && !c.P;

  // ---------- one attempt ----------
  function newRun(drill, fen, Chess) {
    const s = Chess.fromFEN(fen), user = drill.user || s.turn, def = opp(user);
    const run = { drill, fen, user, def, userMoves: 0, hints: 0, plies: 0, keys: {}, start: { user: count(s.board, user), def: count(s.board, def) }, over: null };
    run.keys[keyOf(s, Chess)] = 1;
    return run;
  }
  const keyOf = (state, Chess) => (Chess.posKey ? Chess.posKey(state) : state.board.join(',') + state.turn);
  // record the position after a ply; byUser = true when it was your move
  function push(run, state, Chess, byUser) {
    const k = keyOf(state, Chess);
    run.keys[k] = (run.keys[k] || 0) + 1;
    run.plies++;
    if (byUser) run.userMoves++;
    return run;
  }
  const repCount = (run, state, Chess) => run.keys[keyOf(state, Chess)] || 0;

  // can the side to move capture one of `color`'s pieces of type t?
  function canCapture(state, Chess, t, color) { // t = null: any piece
    return Chess.legal(state).some((m) => { const p = state.board[m.to]; return p && p[0] === color && (t == null || p[1] === t); });
  }
  function canPromote(state, Chess) { return Chess.legal(state).some((m) => !!m.promo); }

  const R = (ok, code, title, text) => ({ ok, code, title, text });
  // Is the drill over after the last ply? `state` = current position (after the move). Order matters: game end, then success, then failure.
  function judge(run, state, Chess) {
    const d = run.drill, user = run.user, def = run.def, goal = d.goal || 'mate', win = goal !== 'draw';
    const st = Chess.status(state), cu = count(state.board, user), cd = count(state.board, def), userToMove = state.turn === user;
    const reps = repCount(run, state, Chess);
    if (st === 'checkmate') {
      if (!userToMove) return R(true, 'mate', 'Checkmate!', win ? 'You delivered checkmate in ' + plural(run.userMoves, 'move') + '.' : 'You even checkmated the attacker!');
      return R(false, 'mated', 'You were checkmated', 'Your king was checkmated. Keep it away from the edge and out of mating nets.');
    }
    if (win) {
      if (st === 'stalemate') return R(false, 'stalemate', 'Stalemate!', 'The defending king has no legal move but is not in check: that is a draw, not a win. Always leave the king a square to move to until you give mate.');
      if (st === 'insufficient') return R(false, 'material', 'Draw: not enough material', 'There is not enough material left to checkmate. You must keep your winning pieces safe.');
      if (reps >= 3) return R(false, 'repetition', 'Draw by repetition', 'The same position came up three times: that is a draw. Make progress instead of repeating moves.');
      if ((state.half || 0) >= 100) return R(false, 'fifty', 'Draw: 50-move rule', 'Fifty moves passed with no capture or pawn move: that is a draw.');
      // success
      if (goal === 'promote' && cu.Q > run.start.user.Q && !userToMove && !canCapture(state, Chess, 'Q', user) && !canPromote(state, Chess))
        return R(true, 'promoted', 'Promoted!', 'Your pawn became a queen and the defender cannot win it back. The rest is a basic mate.');
      if (goal === 'promote' || goal === 'win') {
        if (bare(cd) && (cu.Q || cu.R) && (userToMove || cu.Q + cu.R > 1 || !canCapture(state, Chess, cu.Q ? 'Q' : 'R', user))) return R(true, 'won', 'Won!', 'The defender has only the king left and you keep a ' + (cu.Q ? 'queen' : 'rook') + ': an easy win from here.');
      }
      // failure
      for (const t of Object.keys(d.keep || {})) {
        if (cu[t] < d.keep[t]) return R(false, 'lost', 'You lost your ' + NAME[t], 'This drill is won only while you keep your ' + (d.keep[t] > 1 ? plural(d.keep[t], NAME[t]) : NAME[t]) + '. Watch for pieces left next to the enemy king without protection.');
      }
      if (cd.Q > run.start.def.Q || cd.R > run.start.def.R) return R(false, 'defpromo', 'The pawn promoted', 'The defender\'s pawn reached the last rank. Stop it before it gets there.');
      if (goal === 'promote' && !cu.P && cu.Q <= run.start.user.Q && !(userToMove && canCapture(state, Chess, null, def))) return R(false, 'pawnlost', 'Your pawn is gone', 'Without the pawn there is nothing left to promote. Keep the pawn protected or out of the enemy king\'s reach.');
      if (d.limit && run.userMoves >= d.limit && !userToMove) return R(false, 'limit', 'Move limit reached', 'You used all ' + d.limit + ' moves for this drill. Read the technique and try a more direct plan.');
      return null;
    }
    // ---- draw drills (you defend) ----
    if (st === 'stalemate') return R(true, 'stalemate', 'Draw: stalemate', 'Your king has no legal move and is not in check: the game is drawn. Well defended!');
    if (st === 'insufficient') return R(true, 'material', 'Draw: dead position', 'There is not enough material left to checkmate. Well defended!');
    if (reps >= 3) return R(true, 'repetition', 'Draw by repetition', 'The same position came up three times: a draw. Well defended!');
    if ((state.half || 0) >= 100) return R(true, 'fifty', 'Draw: 50-move rule', 'Fifty moves passed with no capture or pawn move: a draw.');
    for (const t of Object.keys(d.keep || {})) {
      if (cu[t] < d.keep[t]) return R(false, 'lost', 'You lost your ' + NAME[t], 'Without your ' + NAME[t] + ' the position is lost. Keep it safe, away from forks and skewers.');
    }
    if (cd.Q > run.start.def.Q && (userToMove ? !canCapture(state, Chess, 'Q', def) : true)) return R(false, 'promoted', 'The pawn promoted', 'The attacker made a new queen. Keep your king in front of the pawn and use the opposition.');
    if (!cd.P && material(cd) <= material(cu) && run.start.def.P && (userToMove || !(canCapture(state, Chess, 'R', user) || canCapture(state, Chess, 'Q', user)))) return R(true, 'pawnwon', 'Draw: pawn won', 'You won the pawn and the position is a dead draw. Well defended!');
    if (d.survive && run.userMoves >= d.survive && userToMove) return R(true, 'survived', 'Held the draw', 'You held for ' + plural(d.survive, 'move') + ' without losing. That is the defence.');
    return null;
  }

  // 3 = done within the move target without hints, 2 = done, 1 = done with hints, 0 = not done
  function stars(run, ok) {
    if (!ok) return 0;
    if (run.hints > 0) return 1;
    const par = run.drill.par || run.drill.limit;
    return !par || run.userMoves <= par ? 3 : 2;
  }

  function pickFen(drill, rnd, last) {
    const l = (drill && drill.fens) || [];
    if (!l.length) return null;
    if (l.length === 1) return l[0];
    const pool = l.filter((f) => f !== last);
    return pool[Math.min(pool.length - 1, Math.floor((typeof rnd === 'function' ? rnd() : Math.random()) * pool.length))];
  }
  // first drill not done yet, else the first one below 3 stars, else null
  function nextUp(drills, best) {
    best = best || {};
    return drills.find((d) => !(best[d.id] > 0)) || drills.find((d) => (best[d.id] || 0) < 3) || null;
  }
  function setBest(best, id, s) {
    const o = Object.assign({}, best || {});
    if (s > (o[id] || 0)) o[id] = Math.min(3, s);
    return o;
  }
  // one line describing the drill's goal
  function summary(d) {
    const you = d.user === 'b' ? 'Black' : 'White';
    if (d.goal === 'mate') return 'You play ' + you + '. Checkmate' + (d.limit ? ' within ' + d.limit + ' moves' : '') + '.';
    if (d.goal === 'promote') return 'You play ' + you + '. Promote the pawn safely' + (d.limit ? ' within ' + d.limit + ' moves' : '') + '.';
    if (d.goal === 'win') return 'You play ' + you + '. Win the pawn and keep your queen' + (d.limit ? ' within ' + d.limit + ' moves' : '') + '.';
    return 'You play ' + you + ' and defend. Hold the draw for ' + (d.survive || 50) + ' moves.';
  }
  const target = (d) => (d.goal === 'draw' ? 'Hold ' + (d.survive || 50) + ' moves' : d.par ? 'Target ' + d.par + ' moves' : '');

  return { validateFEN, count, newRun, push, judge, stars, pickFen, nextUp, setBest, summary, target, NAME, VAL };
});
