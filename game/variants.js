// variants.js: rules of the other game modes (king of the hill, crazyhouse, fog of war). Browser (global Variants), worker and Node.
// A position of a mode is the usual engine.js state plus `v`, the mode's id ('koth', 'zh', 'fog'). Standard positions have no `v`.
// Loading this file wraps the public functions of Chess, PGN and Bot with one test, "does this position carry a `v`?": without it the
// original function runs. engine.js and bot.js are not changed and their searches call their own inner functions, so standard chess keeps
// its behaviour and speed.
//
// Published rules used here:
//   King of the hill  https://support.chess.com/en/articles/8594498 and https://lichess.org/variant/kingOfTheHill : normal chess, and a
//                     player whose king legally reaches d4, e4, d5 or e5 wins at once. A king may not step into check to get there.
//                     A lone king can still win that way, so a position is never drawn for lack of material.
//   Crazyhouse        https://en.wikipedia.org/wiki/Crazyhouse : a captured piece changes colour and goes to the capturer's hand. Instead of
//                     moving, a player may drop a hand piece on an empty square: no pawns on the first or last rank, a pawn dropped on its
//                     second rank may still move two squares, a drop may give check or mate. A promoted piece goes to the hand as a pawn.
//                     Notation N@f3; FEN with the hands in [] and ~ after a promoted piece. A dropped rook does not bring castling back.
//                     No draw for lack of material and none by the 50-move rule: pieces do not leave the game (python-chess and Lichess do the
//                     same: CrazyhouseBoard in https://github.com/niklasf/python-chess/blob/master/chess/variant.py). Threefold repetition stays.
//   Fog of war        https://en.wikipedia.org/wiki/Dark_chess and https://support.chess.com/en/articles/8708650 : a player sees his own pieces and the
//   (dark chess)      squares they can move to; hidden squares are marked, so they are not mistaken for empty ones. A pawn does not see what blocks
//                     it, and sees a diagonal square only when it can capture there. No check, no checkmate, no warning: the game is won by
//                     taking the king, and the king may move into, stay in and castle out of, through or into an attack. An en passant capture is
//                     allowed; the pawn that can be taken and the square it passed are shown to the capturing player for that one turn.
//                     The sources do not mention draws. Used here: no legal move, threefold repetition and 50 moves are draws as usual, and
//                     there is none for lack of material, because a lone king can still take a king.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && typeof require !== 'undefined';
  const Chess = root.Chess || (isNode ? require('./engine.js') : null);
  const Bot = root.Bot || (isNode ? require('./bot.js') : null); // loaded first: bot.js keeps its own references to the plain engine functions
  const PGN = root.PGN || (isNode ? require('./pgn.js') : null); // not there inside the bot worker
  const STD = Object.assign({}, Chess), { opp, kingSq, attacked } = STD;
  const HILL = [27, 28, 35, 36]; // d5 e5 d4 e4
  const onHill = (sq) => sq === 27 || sq === 28 || sq === 35 || sq === 36;

  // Each mode: start(fen|null) -> state, legal, apply, status, end(prev, next) -> {winner, kind, text} | null, fen, key, inCheck, pseudo.
  // status() adds 'hill' (a king stands on the hill) to the engine's words.
  const name = (c) => (c === 'w' ? 'White' : 'Black');
  const tagged = (s, v) => { s.v = v; return s; };
  const RULES = {
    koth: {
      start: (fen) => tagged(fen ? STD.fromFEN(fen) : STD.newGame(), 'koth'),
      won: (s) => (onHill(kingSq(s.board, opp(s.turn))) ? opp(s.turn) : onHill(kingSq(s.board, s.turn)) ? s.turn : null),
      legal(s) { return this.won(s) ? [] : STD.legal(s); },
      apply: (s, m) => tagged(STD.apply(s, m), 'koth'),
      status(s) {
        if (this.won(s)) return 'hill';
        const chk = STD.inCheck(s);
        return STD.legal(s).length ? (chk ? 'check' : 'ok') : chk ? 'checkmate' : 'stalemate';
      },
      end(s) { const w = this.won(s); return w ? { winner: w, kind: 'hill', text: `${name(w)}'s king reached the middle` } : null; },
      fifty: true,
      inCheck: STD.inCheck, pseudo: STD.pseudo, fen: STD.toFEN, key: STD.posKey, hash: (s) => Bot.hash.std(s),
    },
  };

  // ---------------------------------------------------------------- crazyhouse: state + hand { w:[P,N,B,R,Q], b:[...] } and prom [squares of promoted pieces]
  // A drop is { from: 64 + index in DROP, to, drop: 'N' }: from / to alone still tell every move apart, as the rest of the app expects.
  const DROP = 'PNBRQ';
  let sd = 0x2545f491; const rnd = () => { sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; return sd >>> 0; };
  const ZH = Array.from({ length: 10 * 17 }, () => [rnd(), rnd()]), ZP = Array.from({ length: 64 }, () => [rnd(), rnd()]);
  const zhDrops = (s) => { // legal drops; in check only the squares that block it
    const me = s.turn, h = s.hand[me], b = s.board, out = []; if (!(h[0] || h[1] || h[2] || h[3] || h[4])) return out;
    const k = kingSq(b, me), chk = attacked(b, k, opp(me));
    for (let to = 0; to < 64; to++) {
      if (b[to]) continue;
      if (chk) { b[to] = me + 'P'; const still = attacked(b, k, opp(me)); b[to] = null; if (still) continue; }
      for (let i = 0; i < 5; i++) if (h[i] && (i || (to > 7 && to < 56))) out.push({ from: 64 + i, to, drop: DROP[i] });
    }
    return out;
  };
  const zhFEN = (fen) => {
    const f = fen.trim().split(/\s+/); let pos = f[0], pocket = ''; const m = /^(.*?)\[([^\]]*)\]$/.exec(pos);
    if (m) { pos = m[1]; pocket = m[2]; } else { const r = pos.split('/'); if (r.length === 9) { pocket = r.pop(); pos = r.join('/'); } } // hands also as a ninth rank
    const prom = []; let sq = 0; for (const ch of pos) { if (ch === '~') prom.push(sq - 1); else if (/\d/.test(ch)) sq += +ch; else if (ch !== '/') sq++; }
    const hand = { w: [0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0] }; for (const ch of pocket) { const i = DROP.indexOf(ch.toUpperCase()); if (i >= 0) hand[ch === ch.toUpperCase() ? 'w' : 'b'][i]++; }
    return Object.assign(STD.fromFEN([pos.replace(/~/g, '')].concat(f.slice(1)).join(' ')), { v: 'zh', hand, prom });
  };
  RULES.zh = {
    start: (fen) => zhFEN(fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR[] w KQkq -'),
    legal: (s) => STD.legal(s).concat(zhDrops(s)),
    pseudo: (s) => STD.pseudo(s).concat(zhDrops(s)),
    apply(s, m) {
      const me = s.turn, hand = { w: s.hand.w, b: s.hand.b };
      if (m.drop) {
        const b = s.board.slice(); b[m.to] = me + m.drop; hand[me] = hand[me].slice(); hand[me][m.from - 64]--;
        return { board: b, turn: opp(me), castle: s.castle, ep: -1, half: (s.half || 0) + 1, v: 'zh', hand, prom: s.prom };
      }
      const n = STD.apply(s, m), cap = m.flag === 'ep' ? 'P' : s.board[m.to] && (s.prom.includes(m.to) ? 'P' : s.board[m.to][1]);
      if (cap && cap !== 'K') { hand[me] = hand[me].slice(); hand[me][DROP.indexOf(cap)]++; }
      n.v = 'zh'; n.hand = hand; n.prom = s.prom;
      if (m.promo || s.prom.includes(m.from) || s.prom.includes(m.to)) { n.prom = s.prom.filter((q) => q !== m.from && q !== m.to); if (m.promo || s.prom.includes(m.from)) n.prom.push(m.to); }
      return n;
    },
    status(s) { const chk = STD.inCheck(s); return STD.legal(s).length || zhDrops(s).length ? (chk ? 'check' : 'ok') : chk ? 'checkmate' : 'stalemate'; },
    end: () => null, fifty: false, inCheck: STD.inCheck,
    fen(s, n) {
      const f = STD.toFEN(s, n).split(' '); let out = '', sq = 0;
      for (const ch of f[0]) { out += ch; if (/\d/.test(ch)) sq += +ch; else if (ch !== '/') { if (s.prom.includes(sq)) out += '~'; sq++; } }
      const h = (c) => 'QRBNP'.split('').map((t) => (c === 'w' ? t : t.toLowerCase()).repeat(s.hand[c][DROP.indexOf(t)])).join('');
      return [`${out}[${h('w')}${h('b')}]`].concat(f.slice(1)).join(' ');
    },
    key: (s) => STD.posKey(s) + s.hand.w.join() + '/' + s.hand.b.join() + '~' + s.prom.slice().sort((a, b) => a - b).join(),
    hash(s) {
      let [a, b] = Bot.hash.std(s);
      for (let i = 0; i < 5; i++) { const w = ZH[i * 17 + Math.min(16, s.hand.w[i])], k = ZH[(i + 5) * 17 + Math.min(16, s.hand.b[i])]; a ^= w[0] ^ k[0]; b ^= w[1] ^ k[1]; }
      for (const q of s.prom) { a ^= ZP[q][0]; b ^= ZP[q][1]; }
      return [a >>> 0, b >>> 0];
    },
  };

  // ---------------------------------------------------------------- fog of war
  // A full position is { ...state, v:'fog' }. mask(s, me) is what `me` sees of it: hidden squares are null on the board and 1 in `hid`, `eyes` = me.
  // The moves of a masked position are the same as those of the full one, as every square a piece can go to is visible.
  const CASTLE = [['K', 'castleK', 2, [1, 2], 3], ['Q', 'castleQ', -2, [-1, -2, -3], -4]];
  function fogMoves(s) {
    const b = s.board, me = s.turn, home = me === 'w' ? 60 : 4, out = [];
    for (const m of STD.pseudo(s)) if (m.flag !== 'castleK' && m.flag !== 'castleQ' && !(s.hid && (s.hid[m.to] || (m.flag === 'double' && s.hid[(m.from + m.to) >> 1])))) out.push(m);
    if (b[home] === me + 'K') for (const [side, flag, d, free, rook] of CASTLE)
      if (s.castle[me + side] && b[home + rook] === me + 'R' && free.every((k) => !b[home + k] && !(s.hid && s.hid[home + k]))) out.push({ from: home, to: home + d, flag });
    return out;
  }
  function mask(s, me) {
    const hid = new Uint8Array(64).fill(1), b = s.board; let ep = -1;
    if (me) {
      for (let i = 0; i < 64; i++) if (b[i] && b[i][0] === me) hid[i] = 0;
      for (const m of fogMoves(Object.assign({}, s, { turn: me, ep: s.turn === me ? s.ep : -1 }))) { hid[m.to] = 0; if (m.flag === 'ep') { ep = m.to; hid[m.to + (me === 'w' ? 8 : -8)] = 0; } }
    }
    return { board: b.map((p, i) => (hid[i] ? null : p)), turn: s.turn, castle: { wK: me === 'w' && s.castle.wK, wQ: me === 'w' && s.castle.wQ, bK: me === 'b' && s.castle.bK, bQ: me === 'b' && s.castle.bQ }, ep, half: 0, v: 'fog', hid, eyes: me };
  }
  // where the piece taken by move m stood in position s, or -1
  const takenAt = (s, m) => (m.flag === 'ep' ? m.to + (s.turn === 'w' ? 8 : -8) : s.board[m.to] ? m.to : -1);
  // Everything the player `me` knows: his view now, his views of the game so far (64 characters: own and visible pieces, '.' visible and empty,
  // '?' hidden) and what he took himself. The bot is given this and nothing else.
  function fogView(list, moves, me) {
    const see = (s) => { const k = mask(s, me); let t = ''; for (let i = 0; i < 64; i++) { const p = k.board[i]; t += k.hid[i] ? '?' : !p ? '.' : p[0] === me ? p[1] : p[1].toLowerCase(); } return t; };
    const past = list.map((s, i) => ({ see: see(s), took: i && list[i - 1].turn === me ? takenAt(list[i - 1], moves[i - 1]) : -1, mine: i ? list[i - 1].turn === me : null }));
    return Object.assign(mask(list[list.length - 1], me), { past, usual: STD.posKey(list[0]) === STD.posKey(STD.newGame()) });
  }
  const gone = (s) => (kingSq(s.board, 'w') < 0 ? 'w' : kingSq(s.board, 'b') < 0 ? 'b' : null); // whose king was taken (full positions only)
  RULES.fog = {
    start: (fen) => tagged(fen ? STD.fromFEN(fen) : STD.newGame(), 'fog'),
    legal: (s) => (!s.hid && gone(s) ? [] : fogMoves(s)), pseudo: fogMoves,
    apply: (s, m) => tagged(STD.apply(s, m), 'fog'),
    status(s) { return !s.hid && gone(s) ? 'kingtaken' : fogMoves(s).length ? 'ok' : 'stalemate'; },
    end(s) { const g = gone(s); return g ? { winner: opp(g), kind: 'king', text: `${name(opp(g))} took the ${g === 'w' ? 'white' : 'black'} king` } : null; },
    fifty: true, inCheck: () => false, fen: STD.toFEN, hash: (s) => Bot.hash.std(s),
    key: (s) => STD.posKey(Object.assign({}, s, { ep: -1 })) + (s.ep >= 0 && fogMoves(s).some((m) => m.flag === 'ep') ? 'e' + s.ep : ''),
  };

  // How a finished game of a mode ended, or null when it goes on. `same` = how often the position has occurred.
  function end(s, same) {
    const R = RULES[s.v], e = R.end(s); if (e) return e;
    const st = R.status(s), w = opp(s.turn);
    if (st === 'checkmate') return { winner: w, kind: 'mate', text: `Checkmate: ${name(w)} wins!` };
    if (st === 'stalemate') return { winner: null, kind: 'stalemate', text: 'Stalemate: draw' };
    if (same >= 3) return { winner: null, kind: 'repetition', text: 'Draw: threefold repetition' };
    if (R.fifty && (s.half || 0) >= 100) return { winner: null, kind: 'fifty', text: 'Draw: 50-move rule' };
    return null;
  }

  // ---------------------------------------------------------------- the one-test wrappers
  const wrap = (o, k, f) => { const std = o[k], g = (s, a, b) => (s.v ? f(s, a, b) : std(s, a, b)); g.std = std; o[k] = g; };
  wrap(Chess, 'legal', (s) => RULES[s.v].legal(s));
  wrap(Chess, 'apply', (s, m) => RULES[s.v].apply(s, m));
  wrap(Chess, 'status', (s) => RULES[s.v].status(s));
  wrap(Chess, 'inCheck', (s) => RULES[s.v].inCheck(s));
  wrap(Chess, 'pseudo', (s) => RULES[s.v].pseudo(s));
  wrap(Chess, 'toFEN', (s, n) => RULES[s.v].fen(s, n));
  wrap(Chess, 'posKey', (s) => RULES[s.v].key(s));
  wrap(Chess, 'score', () => 0); // no evaluation bar in these modes: the engine's numbers are for standard chess
  wrap(Chess, 'bestMove', (s) => Bot.choose(s, { depth: 1, quiesce: true }, { time: 400 }));
  wrap(Chess, 'perft', function perft(s, d) { if (!d) return 1; const l = Chess.legal(s); if (d === 1) return l.length; let n = 0; for (const m of l) n += perft(Chess.apply(s, m), d - 1); return n; });
  wrap(Bot, 'hash', (s) => RULES[s.v].hash(s));

  // ---------------------------------------------------------------- PGN: the Variant tag picks the mode when a game is read, and names it when one is written
  // Tag names as on Lichess and in python-chess ("King of the Hill"); reading ignores case, spaces and hyphens.
  const TAG = { koth: 'King of the Hill', zh: 'Crazyhouse', fog: 'Fog of War' };
  const ALIAS = { kingofthehill: 'koth', koth: 'koth', crazyhouse: 'zh', zh: 'zh', fogofwar: 'fog', fog: 'fog', darkchess: 'fog' };
  const fromTag = (t) => ALIAS[String(t || '').toLowerCase().replace(/[\s_-]+/g, '')] || null;
  const tagOf = (text) => { const m = /^\s*\[Variant\s+"([^"]*)"\]/im.exec(String(text || '')); return m ? fromTag(m[1]) : null; };
  if (PGN) {
    const std = Object.assign({}, PGN);
    PGN.sanFull = (m, st) => { if (!st.v) return std.sanFull(m, st); const s = Chess.status(Chess.apply(st, m)); return PGN.san(m, st, Chess.legal(st)) + (s === 'checkmate' ? '#' : s === 'check' ? '+' : ''); };
    PGN.parseSAN = (st, tok) => {
      if (st.v !== 'zh') return std.parseSAN(st, tok);
      const d = /^([PNBRQ])?@([a-h][1-8])[+#!?]*$/.exec(tok); // a pawn drop is written P@e4 or @e4
      if (!d) return std.parseSAN(Object.assign({}, st, { v: null }), tok);
      const to = PGN.sqIdx(d[2]); return zhDrops(st).find((m) => m.drop === (d[1] || 'P') && m.to === to) || null;
    };
    PGN.parse = (text) => {
      const one = String(text || '').trim(); // a bare Crazyhouse FEN is known by the hands in []
      if (/^(?:[pnbrqkPNBRQK1-8~]+\/){7}[pnbrqkPNBRQK1-8~]+\[[pnbrqPNBRQ]*\]\s+[wb]\b/.test(one) && !/\n\s*\n/.test(one)) {
        const start = zhFEN(one.split('\n')[0]); return start.board.indexOf('wK') < 0 || start.board.indexOf('bK') < 0 ? { error: 'FEN needs both kings' } : { start, moves: [], tags: {}, result: '*', fen: one.split('\n')[0] };
      }
      const v = tagOf(text); if (!v) return std.parse(text);
      return parseGame(String(text).replace(/\r/g, ''), v);
    };
    PGN.build = (g) => {
      const v = g.start && g.start.v; if (!v) return std.build(g);
      const text = std.build(Object.assign({}, g, { tags: Object.assign({}, g.tags, { Variant: TAG[v] }) }));
      return Chess.posKey(g.start) === Chess.posKey(RULES[v].start(null)) ? text.replace(/\[SetUp "1"\]\n\[FEN "[^"]*"\]\n/, '') : text; // the usual first position needs no FEN
    };
  }
  // Main line of a PGN of a mode: comments, side lines, glyphs and move numbers are skipped (same result shape as PGN.parse).
  function parseGame(text, v) {
    const tags = {}, body = text.replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k, x) => { tags[k] = x; return ''; });
    let start; try { start = RULES[v].start(tags.FEN || null); } catch (e) { return { error: 'Bad FEN tag' }; }
    if (!start || start.board.indexOf('wK') < 0 || start.board.indexOf('bK') < 0) return { error: 'FEN needs both kings' };
    let depth = 0, flat = '';
    for (const ch of body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ')) { if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1); else if (!depth) flat += ch; }
    const moves = []; let st = start, result = tags.Result || '*';
    for (const t of flat.replace(/\$\d+/g, ' ').replace(/\d+\s*\.(\.\.)?/g, ' ').split(/\s+/).filter(Boolean)) {
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) { result = t; break; }
      const m = PGN.parseSAN(st, t);
      if (!m) return { error: `Cannot read move "${t}" (after ${moves.length} moves)`, moves, start, tags };
      moves.push(m); st = Chess.apply(st, m);
    }
    return { start, moves, tags, result, fen: tags.FEN || null };
  }

  // start(v, fen): the first position of a game; v empty = standard chess
  const start = (v, fen) => (RULES[v] ? RULES[v].start(fen || null) : fen ? STD.fromFEN(fen) : STD.newGame());
  const api = { start, end, DROP, HILL, onHill, mask, fogView, takenAt, RULES, TAG, fromTag, tagOf, STD, has: (v) => !!RULES[v] };
  if (typeof module !== 'undefined') module.exports = api; else root.Variants = api;
})(this);
