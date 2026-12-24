/* camera-game.js - games handed over by the camera app: import.html#game=<payload>. No DOM. UMD: global `CameraGame` or require('./camera-game.js').
   The payload sits in the hash, so it never reaches a server. It is base64url (no padding) of UTF-8 JSON:
     { v:1, src:'camera', id, started (ISO), start (FEN), moves:'Nf3 Nc6 ... Bg5-d7 Nxd7', white, black, result,
       playedIllegal:[{ ply (from 1), piece:'bishop', from:'g5', to:'d7', reason, position (FEN after it) }] }
   Everything in it is untrusted: nothing is used before it is checked here, and the pages escape the texts.

   CameraGame.payloadOf(hash)      the payload of '#game=...', or null when the hash is something else
   CameraGame.read(payload)        -> { ok:true, game } | { ok:false, error }   error = one plain sentence for the user
        game = { id, date (ms), start (state), moves (see illegalMove in pgn.js), white, black, result, illegal (how many) }
   CameraGame.toRecord(game, color)  -> Store.history record; color 'w' | 'b' | null (both sides)
   CameraGame.sameMoves(pgnA, pgnB)  do two stored PGNs hold the same moves from the same position?
*/
(function (root) {
  'use strict';
  const NODE = typeof module !== 'undefined' && typeof require === 'function';
  const Chess = NODE ? require('./engine.js') : root.Chess, PGN = NODE ? require('./pgn.js') : root.PGN, Setup = NODE ? require('./setup-core.js') : root.SetupCore;
  const MAX_PAYLOAD = 100000, MAX_PLIES = 1000, MAX_ID = 200, MAX_NAME = 80;
  const PIECE = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' };
  const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
  const CONTROL = /[\x00-\x1f\x7f]/;
  class Bad extends Error {}
  const need = (ok, msg) => { if (!ok) throw new Bad(msg); };

  function payloadOf(hash) { const m = /^#?game=([^]*)$/.exec(String(hash || '')); return m ? m[1] : null; }

  function decode(payload) {
    need(payload, 'The link has no game in it.');
    need(payload.length <= MAX_PAYLOAD, 'The game in this link is too large.');
    const broken = 'The game in this link is damaged. It may have been cut off on the way.';
    need(/^[A-Za-z0-9_-]+$/.test(payload), broken);
    let o;
    try {
      const bin = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
      o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    } catch (e) { throw new Bad(broken); }
    need(o && typeof o === 'object' && !Array.isArray(o), broken);
    return o;
  }

  // the camera app marks promoted pieces with '~' in a FEN
  function readFen(v) {
    if (typeof v !== 'string' || v.length > 120 || !/^\S+ [wb] \S+ \S+ \d{1,4} \d{1,4}$/.test(v)) return null;
    const r = Setup.parseFen(v.replace(/~/g, '')); return r.ok ? r.pos : null;
  }
  const rights = (p) => { const a = Setup.castleAvail(p.board); return ['wK', 'wQ', 'bK', 'bQ'].map((k) => (p.castle[k] && a[k] ? k : '')).join(); };
  const samePlace = (st, pos) => pos.turn === st.turn && pos.board.every((p, i) => p === st.board[i]) && rights(st) === rights(pos);

  function check(o) {
    need(o.v === 1, typeof o.v === 'number' && o.v > 1 ? 'This game comes from a newer camera app than this site can read.' : 'This link does not hold a game that this site can read.');
    need(o.src === 'camera', 'This link does not come from the camera app.');
    need(typeof o.id === 'string' && o.id.trim() && o.id.length <= MAX_ID && !CONTROL.test(o.id), 'The game has no usable id.');
    const day = typeof o.started === 'string' && /^(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?)(\.\d{1,9})?(Z|[+-]\d\d:?\d\d)?$/.exec(o.started);
    const date = day ? Date.parse(day[1] + (day[2] || '').slice(0, 4) + (day[3] || '')) : NaN;
    need(date > Date.UTC(1970, 0, 2) && date < Date.UTC(2200, 0, 1), 'The date of the game cannot be read.');
    for (const k of ['white', 'black']) need(o[k] == null || (typeof o[k] === 'string' && o[k].length <= MAX_NAME && !CONTROL.test(o[k])), "A player's name cannot be read.");
    need(o.result == null || RESULTS.includes(o.result), 'The result of the game cannot be read.');
    const pos = readFen(o.start), v = pos && Setup.validate(pos);
    need(pos, 'The start position cannot be read.');
    need(v.ok, 'The start position is not possible. ' + (v.error || ''));
    const start = { board: pos.board, turn: pos.turn, castle: pos.castle, ep: pos.ep, half: pos.half };

    need(typeof o.moves === 'string', 'The moves of the game are missing.');
    const words = o.moves.trim().split(/\s+/).filter(Boolean);
    need(words.length, 'The game has no moves yet.');
    need(words.length <= MAX_PLIES, 'The game has too many moves.');
    const list = o.playedIllegal == null ? [] : o.playedIllegal, by = new Map();
    need(Array.isArray(list) && list.length <= words.length, 'The list of illegal moves cannot be read.');
    for (const e of list) {
      need(e && typeof e === 'object' && Number.isInteger(e.ply) && e.ply >= 1 && e.ply <= words.length && !by.has(e.ply), 'The list of illegal moves cannot be read.');
      by.set(e.ply, e);
    }
    const off = start.turn === 'b' ? 1 : 0, moves = []; let st = start;
    words.forEach((w, i) => {
      const at = `Move ${Math.floor((i + off) / 2) + 1} of ${st.turn === 'w' ? 'White' : 'Black'} (${w.slice(0, 20)})`, e = by.get(i + 1);
      let m;
      if (e) {
        need(PIECE[e.piece] && typeof e.from === 'string' && typeof e.to === 'string' && (e.reason == null || typeof e.reason === 'string'), `${at} cannot be read.`);
        m = PGN.illegalMove(st, w, e.reason);
        need(m, `${at} is marked as illegal, but it does not fit the position.`);
        need(st.board[m.from][1] === PIECE[e.piece] && PGN.sqName(m.from) === e.from && PGN.sqName(m.to) === e.to, `${at} does not match its entry in the list of illegal moves.`);
      } else {
        need(!/^[KQRBNP]?[a-h][1-8]-[a-h][1-8]/.test(w), `${at} is written as an illegal move, but it is not in the list of illegal moves.`);
        m = w.length <= 12 ? PGN.parseSAN(st, w) : null;
        need(m, `${at} is not possible in this game.`);
      }
      const next = Chess.apply(st, m);
      if (e) { const p = readFen(e.position); need(p && samePlace(next, p), `The position after ${at.charAt(0).toLowerCase() + at.slice(1)} does not match the move.`); }
      moves.push(m); st = next;
    });
    const name = (t) => (t || '').replace(/\s+/g, ' ').trim();
    return { id: o.id, date, start, moves, white: name(o.white), black: name(o.black), result: o.result || '*', illegal: by.size };
  }

  function read(payload) {
    try { return { ok: true, game: check(decode(payload)) }; }
    catch (e) { return { ok: false, error: e instanceof Bad ? e.message : 'The game in this link cannot be read.' }; }
  }

  // letters, digits, '-', '_', '.' and '%' only, whatever the app's id looks like
  const recordId = (id) => 'cam_' + Array.from(new TextEncoder().encode(id), (b) => (/[\w.-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : '%' + b.toString(16).padStart(2, '0'))).join('');
  function toRecord(g, color) {
    const you = color === 'w' || color === 'b' ? color : null, two = (n) => String(n).padStart(2, '0'), d = new Date(g.date);
    const tags = { Site: '?', Date: `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`, White: g.white || 'White', Black: g.black || 'Black' };
    const win = g.result === '1-0' ? 'w' : g.result === '0-1' ? 'b' : null;
    return { id: recordId(g.id), date: g.date, pgn: PGN.build({ start: g.start, moves: g.moves, result: g.result, tags }), result: g.result, bot: null, color: you, moves: g.moves.length, mode: 'import', tc: null,
      reason: g.result === '*' ? '' : !win ? 'Draw' : you ? (win === you ? 'Won' : 'Lost') : (win === 'w' ? 'White' : 'Black') + ' won',
      src: 'camera', white: g.white || null, black: g.black || null, opp: you ? (you === 'w' ? g.black : g.white) || null : null };
  }

  function sameMoves(a, b) {
    const key = (pgn) => { const g = PGN.parse(pgn); return g.error || !g.start ? null : JSON.stringify([g.start, g.moves.map((m) => [m.from, m.to, m.promo || '', !!m.illegal])]); };
    const x = key(a); return x !== null && x === key(b);
  }

  const api = { payloadOf, read, toRecord, sameMoves, MAX_PAYLOAD, MAX_PLIES };
  if (NODE) module.exports = api; else root.CameraGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
