/* ana-core.js - pure helpers for the analysis board (no DOM). UMD: global `AnaCore` or require('./ana-core.js').
   anaScore(r, turn)  engine result from `turn`'s view -> text from White's view ('+0.35', '-1.20', '+M3', '-M2')
   anaOther(s)        the position with the OTHER side to move (what would the opponent do?). Returns
                      { ok:false, reason:'check'|'invalid' }  when that position cannot occur (the side to move is in check, so the
                                                              opponent could capture the king; or a king is missing), else
                      { ok:true, state, status:'ok'|'check'|'checkmate'|'stalemate' } with ep cleared and half-move clock reset
                      (castling rights are kept: they do not depend on whose turn it is).
   keys               storage keys: game (real saved game) and ana (analysis board), kept apart on purpose */
(function (root) {
  const Chess = (typeof require === 'function' && typeof module !== 'undefined') ? require('./engine.js') : root.Chess;
  const PGN = (typeof require === 'function' && typeof module !== 'undefined') ? require('./pgn.js') : { get parse() { return root.PGN.parse; }, get san() { return root.PGN.san; } }; // lazy in the browser
  const KEYS = { game: 'chessGameV1', ana: 'chessAnaV1' };
  const anaKey = (ana) => (ana ? KEYS.ana : KEYS.game);
  function anaScore(r, turn) {
    if (r.mate != null) { const w = turn === 'w' ? r.mate : -r.mate; return (w > 0 ? '+M' : '-M') + Math.abs(w); }
    const cp = (turn === 'w' ? r.score : -r.score) / 100; return (cp > 0 ? '+' : '') + cp.toFixed(2);
  }
  function anaOther(s) {
    if (!s || !s.board || s.board.indexOf('wK') < 0 || s.board.indexOf('bK') < 0) return { ok: false, reason: 'invalid' };
    if (Chess.inCheck(s)) return { ok: false, reason: 'check' };
    const state = Object.assign({}, s, { turn: s.turn === 'w' ? 'b' : 'w', ep: -1, half: 0 });
    return { ok: true, state, status: Chess.status(state) };
  }
  // strength presets (Store setting `anaLevel`): search depth cap and time per search in ms
  const LEVELS = { fast: { label: 'Fast', depth: 8, time: 900 }, normal: { label: 'Normal', depth: 12, time: 2200 }, deep: { label: 'Deep', depth: 16, time: 6000 } };
  const levelParams = (k) => LEVELS[k] || LEVELS.normal;
  const MAX_INPUT = 300000;
  // Validate pasted FEN / PGN text. -> { ok:false, error } | { ok:true, kind:'fen'|'pgn', game:{start,moves,tags,result}, warn? }
  function parseInput(text) {
    text = String(text == null ? '' : text).trim();
    if (!text) return { ok: false, error: 'Paste a FEN or PGN first.' };
    if (text.length > MAX_INPUT) return { ok: false, error: 'That text is too long.' };
    const vt = /^\s*\[Variant\s+"\s*(king of the hill|crazyhouse|fog of war|dark ?chess)\s*"\]/im.exec(text); // other game modes: the engine here only knows standard chess
    if (vt) return { ok: false, error: `This is a ${vt[1]} game. The analysis board is for standard chess.` };
    let g; try { g = PGN.parse(text); } catch (e) { return { ok: false, error: 'Could not read that text.' }; }
    if (!g || (g.error && !(g.moves && g.moves.length))) return { ok: false, error: (g && g.error) || 'Could not read that text.' };
    const start = g.start;
    if (g.fen) { const rk = String(g.fen).trim().split(/\s+/)[0].split('/'); if (rk.length !== 8 || rk.some((r) => /[^1-8pnbrqkPNBRQK]/.test(r) || r.replace(/\d/g, (d) => '1'.repeat(+d)).length !== 8)) return { ok: false, error: 'Bad FEN: every rank needs exactly 8 squares.' }; }
    if (!start || !start.board || start.board.indexOf('wK') < 0 || start.board.indexOf('bK') < 0) return { ok: false, error: 'The position needs both kings.' };
    const kind = g.fen && !g.moves.length && !Object.keys(g.tags || {}).length ? 'fen' : 'pgn';
    const last = g.moves.reduce((s, m) => Chess.apply(s, m), start);
    const other = Object.assign({}, last, { turn: last.turn === 'w' ? 'b' : 'w', ep: -1 });
    if (Chess.inCheck(other) && !(g.moves.length && g.moves[g.moves.length - 1].illegal)) return { ok: false, error: 'Illegal position: the side that just moved is still in check.' };
    return { ok: true, kind, game: g, warn: g.error || null };
  }
  // analyze.html query string -> { kind:'hist'|'pgn'|'fen', text } | null  (hist = id of a saved finished game: robust for long PGNs)
  function parseHandoff(search) {
    let q; try { q = new URLSearchParams(search || ''); } catch (e) { return null; }
    for (const k of ['hist', 'pgn', 'fen']) { const v = q.get(k); if (v && v.trim()) return { kind: k, text: v.trim() }; }
    return null;
  }
  // principal variation -> SAN strings (stops at the first illegal move)
  function pvSans(st, pv, max) {
    const out = []; let t = st;
    for (const m of (pv || []).slice(0, max || 4)) {
      const l = Chess.legal(t), mm = l.find((x) => x.from === m.from && x.to === m.to && (x.promo || null) === (m.promo || null));
      if (!mm) break; out.push(PGN.san(mm, t, l)); t = Chess.apply(t, mm);
    }
    return out;
  }
  // engine alternatives (best first) -> rows [{ move, san, score (White view), line:[san...] }], at most `max`
  function fmtLines(st, alts, max) {
    const list = Chess.legal(st), out = [];
    for (const a of (alts || []).slice(0, max || 3)) {
      if (!a || !a.move) continue;
      const mv = list.find((x) => x.from === a.move.from && x.to === a.move.to && (x.promo || null) === (a.move.promo || null));
      if (!mv) continue;
      out.push({ move: mv, san: PGN.san(mv, st, list), score: anaScore(a, st.turn), line: pvSans(st, a.pv && a.pv.length ? a.pv : [mv], 5) });
    }
    return out;
  }
  // engine result (side-to-move view) -> { cp, mate } from White's view, for the eval bar
  function whiteEval(r, turn) {
    const w = turn === 'w' ? 1 : -1;
    if (r && r.mate != null) return { cp: (r.mate * w > 0 ? 1 : -1) * 99999, mate: r.mate * w };
    return { cp: Math.max(-1500, Math.min(1500, (r && r.score) || 0)) * w, mate: null };
  }
  const api = { anaScore, anaOther, anaKey, KEYS, LEVELS, levelParams, parseInput, parseHandoff, pvSans, fmtLines, whiteEval };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AnaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
