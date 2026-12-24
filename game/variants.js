// variants.js: rules of the other game modes (king of the hill). Browser (global Variants), worker and Node.
// A position of a mode is the usual engine.js state plus `v`, the mode's id ('koth'). Standard positions have no `v`.
// Loading this file wraps the public functions of Chess, PGN and Bot with one test, "does this position carry a `v`?": without it the
// original function runs. engine.js and bot.js are not changed and their searches call their own inner functions, so standard chess keeps
// its behaviour and speed.
//
// Published rules used here:
//   King of the hill  https://support.chess.com/en/articles/8594498 and https://lichess.org/variant/kingOfTheHill : normal chess, and a
//                     player whose king legally reaches d4, e4, d5 or e5 wins at once. A king may not step into check to get there.
//                     A lone king can still win that way, so a position is never drawn for lack of material.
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
  const TAG = { koth: 'King of the Hill' };
  const ALIAS = { kingofthehill: 'koth', koth: 'koth' };
  const fromTag = (t) => ALIAS[String(t || '').toLowerCase().replace(/[\s_-]+/g, '')] || null;
  const tagOf = (text) => { const m = /^\s*\[Variant\s+"([^"]*)"\]/im.exec(String(text || '')); return m ? fromTag(m[1]) : null; };
  if (PGN) {
    const std = Object.assign({}, PGN);
    PGN.sanFull = (m, st) => { if (!st.v) return std.sanFull(m, st); const s = Chess.status(Chess.apply(st, m)); return PGN.san(m, st, Chess.legal(st)) + (s === 'checkmate' ? '#' : s === 'check' ? '+' : ''); };
    PGN.parse = (text) => {
      const v = tagOf(text); if (!v) return std.parse(text);
      return parseGame(String(text).replace(/\r/g, ''), v);
    };
    PGN.build = (g) => std.build(g.start && g.start.v ? Object.assign({}, g, { tags: Object.assign({}, g.tags, { Variant: TAG[g.start.v] }) }) : g);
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
  const api = { start, end, HILL, onHill, RULES, TAG, fromTag, tagOf, STD, has: (v) => !!RULES[v] };
  if (typeof module !== 'undefined') module.exports = api; else root.Variants = api;
})(this);
