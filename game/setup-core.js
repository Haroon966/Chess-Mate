/* setup-core.js - pure logic of the position editor ("Set up position" on analyze.html). No DOM.
   UMD: global `SetupCore` or require('./setup-core.js').
   Board = array of 64 (index 0 = a8 ... 63 = h1, the engine.js layout) holding null or 'wK' / 'bP' ...
   A position = { board, turn:'w'|'b', castle:{wK,wQ,bK,bQ}, ep:-1|square, half, full }.

API
  SetupCore.START_FEN / EMPTY_FEN
  SetupCore.parseFen(text)          -> { ok:true, pos } | { ok:false, error }   (lenient: the placement alone is enough, missing fields default)
  SetupCore.toFen(pos)              -> FEN string (castling rights that the placement cannot have are dropped; an ep square that is not a
                                       candidate is dropped)
  SetupCore.castleAvail(board)      -> { wK, wQ, bK, bQ }  which rights the king + rook placement allows
  SetupCore.deriveCastle(board, off)-> rights = available AND not switched off by the user (off = { wK:true, ... })
  SetupCore.epCandidates(board, turn, Chess?) -> squares the side to move may capture en passant on (a pawn of the other side could just have
                                       made a double step, and a pawn of the side to move stands next to it; with Chess (engine.js) the
                                       capture must also be legal)
  SetupCore.validate(pos)           -> { ok:true } | { ok:false, code, error }   the first problem, worded for the player
  SetupCore.place(board, sq, piece) -> new board: puts `piece` on sq; the same piece already there is removed (tap again = take away);
                                       piece null = erase
  SetupCore.move(board, from, to)   -> new board: the piece on `from` goes to `to` (whatever stood there is replaced)
  SetupCore.squareName(i) / squareIndex('e4') / pieceName('wK') -> 'white king'
  SetupCore.attacked(board, sq, by) -> is square sq attacked by colour `by`
  SetupCore.isStandardStart(fen)    -> the usual start position (move counters ignored)
*/
(function (root) {
  'use strict';
  const FILES = 'abcdefgh';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
  const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const squareName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const squareIndex = (s) => { const m = /^([a-h])([1-8])$/.exec(String(s || '').trim()); return m ? (8 - +m[2]) * 8 + FILES.indexOf(m[1]) : -1; };
  const pieceName = (p) => (p ? (p[0] === 'w' ? 'white ' : 'black ') + (NAMES[p[1]] || '') : '');
  const side = (c) => (c === 'w' ? 'White' : 'Black');
  const opp = (c) => (c === 'w' ? 'b' : 'w');

  function parseFen(text) {
    const t = String(text == null ? '' : text).trim().split(/\s+/);
    if (!t[0]) return { ok: false, error: 'Paste a FEN first.' };
    const rows = t[0].split('/');
    if (rows.length !== 8) return { ok: false, error: 'A FEN needs 8 ranks separated by "/".' };
    const board = Array(64).fill(null);
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (/[1-8]/.test(ch)) c += +ch;
        else if (/[pnbrqkPNBRQK]/.test(ch)) { if (c > 7) return { ok: false, error: `Rank ${8 - r} has more than 8 squares.` }; board[r * 8 + c] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase(); c++; }
        else return { ok: false, error: `Unknown letter "${ch}" in the FEN.` };
      }
      if (c !== 8) return { ok: false, error: `Rank ${8 - r} needs exactly 8 squares.` };
    }
    const turn = t[1] === 'b' ? 'b' : 'w';
    if (t[1] && !/^[wb]$/.test(t[1])) return { ok: false, error: 'The side to move must be "w" or "b".' };
    const cs = t[2] && t[2] !== '-' ? t[2] : '';
    if (cs && !/^[KQkq]+$/.test(cs)) return { ok: false, error: 'Castling rights must be "-" or letters from KQkq.' };
    const castle = { wK: cs.includes('K'), wQ: cs.includes('Q'), bK: cs.includes('k'), bQ: cs.includes('q') };
    let ep = -1;
    if (t[3] && t[3] !== '-') { ep = squareIndex(t[3]); if (ep < 0) return { ok: false, error: 'Bad en passant square.' }; }
    const half = Math.max(0, parseInt(t[4], 10) || 0), full = Math.max(1, parseInt(t[5], 10) || 1);
    return { ok: true, pos: { board, turn, castle, ep, half, full } };
  }

  function castleAvail(b) {
    return { wK: b[60] === 'wK' && b[63] === 'wR', wQ: b[60] === 'wK' && b[56] === 'wR', bK: b[4] === 'bK' && b[7] === 'bR', bQ: b[4] === 'bK' && b[0] === 'bR' };
  }
  function deriveCastle(board, off) {
    const a = castleAvail(board), o = off || {};
    return { wK: a.wK && !o.wK, wQ: a.wQ && !o.wQ, bK: a.bK && !o.bK, bQ: a.bQ && !o.bQ };
  }

  // is square sq attacked by colour `by` (pieces only; who is to move does not matter)
  function attacked(b, sq, by) {
    const r = sq >> 3, c = sq & 7, at = (rr, cc) => (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 ? b[rr * 8 + cc] : undefined);
    const pr = by === 'w' ? r + 1 : r - 1; // a white pawn attacks upwards (towards rank 8 = row 0)
    if (at(pr, c - 1) === by + 'P' || at(pr, c + 1) === by + 'P') return true;
    for (const [dr, dc] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) if (at(r + dr, c + dc) === by + 'N') return true;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && at(r + dr, c + dc) === by + 'K') return true;
    const ray = (dr, dc, kinds) => {
      for (let k = 1; k < 8; k++) { const p = at(r + dr * k, c + dc * k); if (p === undefined) return false; if (p) return p[0] === by && kinds.includes(p[1]); }
      return false;
    };
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ray(dr, dc, 'RQ')) return true;
    for (const [dr, dc] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (ray(dr, dc, 'BQ')) return true;
    return false;
  }
  const kingsOf = (b, c) => b.reduce((a, p, i) => (p === c + 'K' ? a.concat(i) : a), []);
  const inCheck = (b, c) => { const k = kingsOf(b, c); return k.length === 1 && attacked(b, k[0], opp(c)); };

  function epCandidates(board, turn, Chess) {
    const out = [], them = opp(turn);
    // the other side's pawn made a double step: white pawns land on rank 4 (row 4), black pawns on rank 5 (row 3)
    const row = them === 'w' ? 4 : 3, behind = them === 'w' ? 1 : -1; // `behind` = towards the pawn's start square
    for (let c = 0; c < 8; c++) {
      const sq = row * 8 + c; if (board[sq] !== them + 'P') continue;
      const ep = (row + behind) * 8 + c, start = (row + 2 * behind) * 8 + c; // square passed over, start square
      if (board[ep] || board[start]) continue;
      const capt = [c - 1, c + 1].filter((cc) => cc >= 0 && cc < 8 && board[row * 8 + cc] === turn + 'P');
      if (!capt.length) continue;
      if (Chess) {
        try {
          const s = { board: board.slice(), turn, castle: { wK: false, wQ: false, bK: false, bQ: false }, ep, half: 0 };
          if (!Chess.legal(s).some((m) => m.to === ep && m.flag === 'ep')) continue;
        } catch (e) { continue; }
      }
      out.push(ep);
    }
    return out;
  }

  function validate(pos) {
    const b = pos && pos.board;
    if (!Array.isArray(b) || b.length !== 64) return { ok: false, code: 'board', error: 'The board is not readable.' };
    for (const c of ['w', 'b']) {
      const k = kingsOf(b, c).length;
      if (!k) return { ok: false, code: 'noking', error: `${side(c)} has no king.` };
      if (k > 1) return { ok: false, code: 'kings', error: `${side(c)} has ${k} kings; each side needs exactly one.` };
    }
    for (let i = 0; i < 64; i++) if (b[i] && b[i][1] === 'P' && (i < 8 || i >= 56)) return { ok: false, code: 'pawnrank', error: `A pawn cannot stand on the ${i < 8 ? 'eighth' : 'first'} rank (${squareName(i)}).` };
    for (const c of ['w', 'b']) {
      const n = { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 }; b.forEach((p) => { if (p && p[0] === c) n[p[1]]++; });
      const total = n.P + n.N + n.B + n.R + n.Q + n.K;
      if (total > 16) return { ok: false, code: 'count', error: `${side(c)} has ${total} pieces; at most 16 are possible.` };
      if (n.P > 8) return { ok: false, code: 'pawns', error: `${side(c)} has ${n.P} pawns; at most 8 are possible.` };
      const extra = Math.max(0, n.Q - 1) + Math.max(0, n.R - 2) + Math.max(0, n.B - 2) + Math.max(0, n.N - 2); // only promotions make more
      if (extra > 8 - n.P) return { ok: false, code: 'promo', error: `${side(c)} has more extra pieces than pawns could have promoted (${n.P} pawn${n.P === 1 ? '' : 's'} left).` };
    }
    const wk = kingsOf(b, 'w')[0], bk = kingsOf(b, 'b')[0];
    if (Math.max(Math.abs((wk >> 3) - (bk >> 3)), Math.abs((wk & 7) - (bk & 7))) <= 1) return { ok: false, code: 'adjacent', error: 'The kings cannot stand next to each other.' };
    const turn = pos.turn === 'b' ? 'b' : 'w', other = opp(turn);
    if (inCheck(b, other)) return { ok: false, code: 'check', error: `${side(other)} is in check, but it is ${side(turn)}'s move. Change the side to move or the position.` };
    return { ok: true };
  }

  function toFen(pos) {
    const b = pos.board, rows = [];
    for (let r = 0; r < 8; r++) {
      let s = '', e = 0;
      for (let c = 0; c < 8; c++) {
        const p = b[r * 8 + c];
        if (!p) { e++; continue; }
        if (e) { s += e; e = 0; }
        s += p[0] === 'w' ? p[1] : p[1].toLowerCase();
      }
      rows.push(s + (e ? e : ''));
    }
    const a = castleAvail(b), c = pos.castle || {};
    const cs = (c.wK && a.wK ? 'K' : '') + (c.wQ && a.wQ ? 'Q' : '') + (c.bK && a.bK ? 'k' : '') + (c.bQ && a.bQ ? 'q' : '');
    const turn = pos.turn === 'b' ? 'b' : 'w';
    const ep = pos.ep >= 0 && epCandidates(b, turn).includes(pos.ep) ? squareName(pos.ep) : '-';
    return `${rows.join('/')} ${turn} ${cs || '-'} ${ep} ${Math.max(0, pos.half | 0)} ${Math.max(1, pos.full | 0 || 1)}`;
  }

  function place(board, sq, piece) {
    const b = board.slice(); if (sq < 0 || sq > 63) return b;
    b[sq] = piece && b[sq] !== piece ? piece : null;
    return b;
  }
  function move(board, from, to) {
    const b = board.slice(); if (from === to || from < 0 || to < 0 || from > 63 || to > 63 || !b[from]) return b;
    b[to] = b[from]; b[from] = null; return b;
  }
  const isStandardStart = (fen) => String(fen || '').trim().split(/\s+/).slice(0, 4).join(' ') === START_FEN.split(' ').slice(0, 4).join(' ');

  const api = { START_FEN, EMPTY_FEN, parseFen, toFen, castleAvail, deriveCastle, epCandidates, validate, place, move, squareName, squareIndex, pieceName, attacked, isStandardStart };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SetupCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
