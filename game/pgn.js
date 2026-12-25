// SAN / PGN / FEN helpers. Works in the browser (global PGN) and in Node.
(function (root) {
  const Chess = root.Chess || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const FILES = 'abcdefgh';
  const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const sqIdx = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  // SAN without check/mate suffix. `list` = legal moves of `st` (for disambiguation).
  function san(m, st, list) {
    if (m.illegal) return illegalText(m, st);
    if (m.drop) return m.drop + '@' + sqName(m.to); // Crazyhouse (variants.js)
    const p = st.board[m.from], cap = st.board[m.to] || m.flag === 'ep';
    if (m.flag === 'castleK') return 'O-O';
    if (m.flag === 'castleQ') return 'O-O-O';
    let t = '';
    if (p[1] === 'P') { if (cap) t += FILES[m.from & 7]; }
    else {
      t += p[1];
      const others = list.filter((o) => o.to === m.to && o.from !== m.from && st.board[o.from] === p);
      if (others.length) {
        if (!others.some((o) => (o.from & 7) === (m.from & 7))) t += FILES[m.from & 7];
        else if (!others.some((o) => (o.from >> 3) === (m.from >> 3))) t += 8 - (m.from >> 3);
        else t += sqName(m.from);
      }
    }
    return t + (cap ? 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo : '');
  }
  function sanFull(m, st) {
    if (m.illegal) return illegalText(m, st);
    const list = Chess.legal(st), nx = Chess.apply(st, m), s = Chess.status(nx);
    return san(m, st, list) + (s === 'checkmate' ? '#' : s === 'check' ? '+' : '');
  }
  function sanList(start, moves) {
    const out = []; let st = start;
    for (const m of moves) { out.push(sanFull(m, st)); st = Chess.apply(st, m); }
    return out;
  }

  // Find the legal move a SAN token means (tolerant: missing/extra disambiguation, 0-0, ep, no '=' in promotion).
  function parseSAN(st, tok) {
    tok = tok.replace(/[+#!?]+$/g, '').replace(/0/g, 'O').replace(/e\.p\./, '');
    const list = Chess.legal(st);
    if (/^O-O-O$/.test(tok)) return list.find((m) => m.flag === 'castleQ') || null;
    if (/^O-O$/.test(tok)) return list.find((m) => m.flag === 'castleK') || null;
    const mt = /^([KQRBN])?([a-h])?([1-8])?[x:-]?([a-h][1-8])(?:=?([QRBN]))?$/.exec(tok);
    if (!mt) return null;
    const [, pc, ff, fr, to, pr] = mt, dest = sqIdx(to);
    let c = list.filter((m) => m.to === dest && st.board[m.from][1] === (pc || 'P') && (!pr || m.promo === pr));
    if (!pc && !ff && !fr) c = c.filter((m) => (m.from & 7) === (dest & 7) || st.board[m.to] || m.flag === 'ep'); // plain pawn push
    if (ff) c = c.filter((m) => FILES[m.from & 7] === ff);
    if (fr) c = c.filter((m) => 8 - (m.from >> 3) === +fr);
    if (!pr) c = c.filter((m) => !m.promo || m.promo === 'Q');
    return c.length === 1 ? c[0] : (c.length > 1 && !pc ? c.find((m) => (m.from & 7) === (dest & 7)) || null : null);
  }

  // ---- illegal moves that both players carried on from ----
  // Such a move is an ordinary move object plus `illegal`: the reason in words. Chess.apply() plays it like any other. It is
  // written with both squares, 'Bg5-d7' or 'e2-e5' (also read: 'Pe2-e5', '=Q' at the end, and castling as 'Ke1-g1,Rh1-f1').
  // A PGN cannot hold it, so build() ends the moves before the first one and writes the rest in a comment, in the camera
  // app's own words; parse() reads that comment back.
  const ILL_RE = /^([KQRBNP])?([a-h][1-8])-([a-h][1-8])(?:=([QRBN])|,R([a-h][1-8])-([a-h][1-8]))?$/;
  const ILL_MARK = 'The next move is illegal, but both players carried on.';
  const ILL_HEAD = ILL_MARK + ' A PGN cannot hold it, so the rest of the game stands here: ';
  const CASTLES = { 'e1g1h1f1': 'castleK', 'e8g8h8f8': 'castleK', 'e1c1a1d1': 'castleQ', 'e8c8a8d8': 'castleQ' };
  function illegalText(m, st) {
    const t = st.board[m.from][1], a = sqName(m.from), b = sqName(m.to), rook = Object.keys(CASTLES).find((k) => CASTLES[k] === m.flag && k.startsWith(a + b));
    return (t === 'P' ? '' : t) + a + '-' + b + (m.promo ? '=' + m.promo : '') + (rook ? `,R${rook.slice(4, 6)}-${rook.slice(6)}` : '');
  }
  const cleanReason = (t) => String(t == null ? '' : t).replace(/[\x00-\x1f\x7f{}()]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  // Why the rules forbid it, for a game that comes without a reason.
  function whyIllegal(st, m) {
    const p = st.board[m.from], tk = st.board[m.to], me = p[0], dr = (m.to >> 3) - (m.from >> 3), dc = (m.to & 7) - (m.from & 7), ar = Math.abs(dr), ac = Math.abs(dc);
    if (m.flag) return 'Castling was not allowed here.';
    if (tk && tk[0] === me) return 'You cannot take your own piece.';
    const line = ar === 0 || ac === 0, diag = ar === ac;
    if (p[1] === 'P') {
      const up = dr * (me === 'w' ? -1 : 1), first = (m.from >> 3) === (me === 'w' ? 6 : 1);
      if (ac === 1 && up === 1) { if (!tk) return 'Pawns move diagonally only to capture.'; }
      else if (ac || up <= 0 || up > 2) return 'Pawns move straight ahead, one square at a time or two from their first square.';
      else if (tk) return 'Pawns cannot capture straight ahead.';
      else if (up === 2 && !first) return 'Pawns move two squares only from their first square.';
      else if (up === 2 && st.board[(m.from + m.to) >> 1]) return 'Another piece is in the way.';
    } else if (p[1] === 'N') { if (ar * ac !== 2) return 'Knights move in an L shape.'; }
    else if (p[1] === 'K') return ar > 1 || ac > 1 ? 'Kings move one square at a time.' : 'The king would be in check there.';
    else {
      if (p[1] === 'B' ? !diag : p[1] === 'R' ? !line : !(line || diag)) return { B: 'Bishops move diagonally.', R: 'Rooks move in straight lines.', Q: 'Queens move in straight lines or diagonally.' }[p[1]];
      const step = Math.sign(dr) * 8 + Math.sign(dc);
      for (let q = m.from + step; q !== m.to; q += step) if (st.board[q]) return 'Another piece is in the way.';
    }
    return Chess.inCheck(st) ? 'The king is in check, and this does not stop it.' : 'It leaves the king in check.';
  }
  // text ('Bg5-d7') or {from, to, promo, flag} -> the move with its reason, or null when it makes no sense in `st` or is in fact legal.
  function illegalMove(st, what, reason) {
    let m = what, pc = null;
    if (typeof what === 'string') {
      const x = ILL_RE.exec(what); if (!x) return null;
      m = { from: sqIdx(x[2]), to: sqIdx(x[3]) }; pc = x[1] || 'P';
      if (x[4]) m.promo = x[4];
      if (x[5]) { m.flag = CASTLES[x[2] + x[3] + x[5] + x[6]]; if (!m.flag) return null; }
    } else m = Object.assign({ from: what.from, to: what.to }, what.promo ? { promo: what.promo } : null, what.flag ? { flag: what.flag } : null);
    const ok = (i) => Number.isInteger(i) && i >= 0 && i < 64; if (!ok(m.from) || !ok(m.to) || m.from === m.to) return null;
    const p = st.board[m.from], tk = st.board[m.to];
    if (!p || p[0] !== st.turn || (pc && p[1] !== pc) || (tk && tk[1] === 'K')) return null;
    if (m.promo ? p[1] !== 'P' || !/^[QRBN]$/.test(m.promo) : p[1] === 'P' && (m.to < 8 || m.to > 55)) return null;
    if (m.flag) {
      const k = Object.keys(CASTLES).find((c) => CASTLES[c] === m.flag && c.startsWith(sqName(m.from) + sqName(m.to)));
      if (!k || p[1] !== 'K' || st.board[sqIdx(k.slice(4, 6))] !== p[0] + 'R') return null;
    }
    const castle = (x) => x.flag === 'castleK' || x.flag === 'castleQ';
    if (Chess.legal(st).some((x) => x.from === m.from && x.to === m.to && (x.promo || null) === (m.promo || null) && x.flag !== 'ep' && castle(x) === castle(m))) return null;
    m.illegal = cleanReason(reason) || whyIllegal(st, m);
    return m;
  }
  // The rest of the game from the comment: '11. Bg5-d7 (illegal) Nxd7 12. cxd7+ ...'. -> { moves, bad: the text that could not be read | null }
  function parseRest(st, text) {
    const at = text.indexOf('stands here:'), moves = []; if (at < 0) return { moves, bad: text.trim().slice(0, 30) };
    const re = /\s*(?:\d+\s*\.+\s*)?([^\s()]+)(?:\s*\(illegal(?::\s*([^()]*))?\))?/y, rest = text.slice(at + 12).trim();
    while (re.lastIndex < rest.length) {
      const from = re.lastIndex, x = re.exec(rest), m = x && (/\(illegal/.test(x[0]) ? illegalMove(st, x[1], x[2]) : parseSAN(st, x[1]));
      if (!m) return { moves, bad: x ? x[1].slice(0, 30) : rest.slice(from).trim().slice(0, 30) };
      moves.push(m); st = Chess.apply(st, m);
    }
    return { moves, bad: moves.some((m) => m.illegal) ? null : 'nothing' };
  }

  const FEN_RE = /^\s*(?:[pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+\s+[wb]\b/;

  function parse(text) {
    text = String(text || '').replace(/\r/g, '').trim();
    if (!text) return { error: 'Nothing to import' };
    if (FEN_RE.test(text) && !/\n\s*\n/.test(text) && !/^\s*\[/.test(text)) {
      try {
        const start = Chess.fromFEN(text.split('\n')[0]);
        if (start.board.indexOf('wK') < 0 || start.board.indexOf('bK') < 0) return { error: 'FEN needs both kings' };
        return { start, moves: [], tags: {}, result: '*', fen: text.split('\n')[0].trim() };
      } catch (e) { return { error: 'Bad FEN' }; }
    }
    const tags = {};
    const body = text.replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k, v) => { tags[k] = v; return ''; });
    let start;
    try { start = tags.FEN ? Chess.fromFEN(tags.FEN) : Chess.newGame(); } catch (e) { return { error: 'Bad FEN tag' }; }
    // strip comments, variations (nested), NAGs, numbers
    const ill = /\{\s*The\s+next\s+move\s+is\s+illegal,\s+but\s+both\s+players\s+carried\s+on\b([^}]*)\}?/i.exec(body); // the rest of a game with a played-on illegal move
    let mt = (ill ? body.slice(0, ill.index) + ' ' + body.slice(ill.index + ill[0].length) : body).replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
    let depth = 0, flat = '';
    for (const ch of mt) { if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1); else if (!depth) flat += ch; }
    const toks = flat.replace(/\$\d+/g, ' ').replace(/\d+\s*\.(\.\.)?/g, ' ').split(/\s+/).filter(Boolean);
    const moves = []; let st = start, result = tags.Result || '*';
    for (const t of toks) {
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) { result = t; break; }
      const m = parseSAN(st, t);
      if (!m) return { error: `Cannot read move "${t}" (after ${moves.length} moves)`, moves, start, tags };
      moves.push(m); st = Chess.apply(st, m);
    }
    if (ill) {
      const r = parseRest(st, ill[1].replace(/\s+/g, ' '));
      moves.push(...r.moves);
      if (r.bad || !ill[0].endsWith('}')) return { error: `The game continues in a comment that could not be read (after ${moves.length} half-moves)`, cut: true, start, moves, tags, result, fen: tags.FEN || null };
    }
    return { start, moves, tags, result, fen: tags.FEN || null };
  }

  function build(g) {
    const tags = Object.assign({ Event: 'Casual game', Site: 'Local', Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), White: 'White', Black: 'Black', Result: g.result || '*' }, g.tags || {});
    tags.Result = g.result || tags.Result || '*';
    const startFen = Chess.toFEN(g.start, 1), custom = startFen.split(' ').slice(0, 4).join(' ') !== START_FEN.split(' ').slice(0, 4).join(' ');
    if (custom) { tags.SetUp = '1'; tags.FEN = startFen; }
    const head = Object.keys(tags).map((k) => `[${k} "${String(tags[k]).replace(/(["\\])/g, '\\$1')}"]`).join('\n');
    // optional analysis: g.glyphs[i] = '!!'|'!'|'?!'|'?'|'??' suffix for move i, g.comments[i] = text for the {comment} after move i
    const cut = g.moves.findIndex((m) => m.illegal), sl = sanList(g.start, g.moves); let n = 1, line = '', black = g.start.turn === 'b', afterComment = false;
    sl.forEach((s, i) => {
      const whiteMove = (i + (black ? 1 : 0)) % 2 === 0;
      if (i === cut) line += '{' + ILL_HEAD;
      if (whiteMove) line += `${n}. `; else if (i === 0 || afterComment || i === cut) line += `${n}... `;
      const inRest = cut >= 0 && i >= cut; // already inside a comment: no glyphs, and no comment in a comment
      line += s + (inRest ? '' : (g.glyphs && g.glyphs[i]) || '') + (g.moves[i].illegal ? ` (illegal: ${g.moves[i].illegal})` : '') + ' ';
      const c = !inRest && g.comments && g.comments[i];
      afterComment = !!c;
      if (c) line += '{' + String(c).replace(/[{}]/g, '') + '} ';
      if (!whiteMove) n++;
    });
    if (cut >= 0) line = line.trim() + '} ';
    return `${head}\n\n${(line + (g.result || '*')).replace(/(.{1,78})(\s+|$)/g, '$1\n').trim()}\n`;
  }

  const api = { san, sanFull, sanList, parseSAN, parse, build, illegalMove, sqName, sqIdx, START_FEN };
  if (typeof module !== 'undefined') module.exports = api; else root.PGN = api;
})(this);
