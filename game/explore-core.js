/* explore-core.js - pure helpers for the review "Explore" mode (free side lines from any position of an analysed game). No DOM.
   UMD: global `ExploreCore` or require('./explore-core.js').

API
  ExploreCore.plyLabel(ply, off, san)        "15. Nxe5" / "14… Nf6"  (ply 0-based from the game start; off = 1 when the game starts with Black to move)
  ExploreCore.lineText(from, off, sans)      SAN line with move numbers starting at ply `from`: "15. Nxe5 Qd4 16. Bc4" / "14… Nf6 15. Nxe5"
  ExploreCore.branchHead(base, off, sanBefore) "From 14… Nf6" (the move that led to the branch point) or "From the start position"
  ExploreCore.classify(states, mv, res, from, opts)
      states/mv = full line (game prefix + branch), res[i] = engine result for states[i] or undefined (not analysed yet)
      -> [{k, cls|null, cp, mate, best (SAN | '')}] for every move k >= from; cls is null until res[k] AND res[k+1] are known.
      Uses ReviewCore.build (same win%-loss thresholds and labels as the game review; book detection sees the whole line).
      opts = { sanFull, Chess, ReviewCore }
  ExploreCore.resultOf(state, Chess)         null | {kind:'mate'|'stalemate'|'insufficient'|'fifty', text}
  ExploreCore.candLabel(bestCp, cp, i)        label of a candidate move vs the engine's best (both mover-view cp, mate mapped like ReviewCore):
                                             best (i = 0 or within 10 cp) | excellent | good | inacc | mistake | blunder (same win%-loss thresholds as the review)
  ExploreCore.moverCp(line)                  engine line {score, mate} (side-to-move view) -> clamped cp, mate => +-(1500 - 5*dist)
  ExploreCore.cut(arrLen, view)              branch editing: number of entries to keep before pushing a new move at `view`
*/
(function (root) {
  'use strict';
  function plyLabel(ply, off, san) {
    const j = ply + (off ? 1 : 0);
    return `${Math.floor(j / 2) + 1}${j % 2 ? '…' : '.'} ${san || ''}`.trim();
  }
  function lineText(from, off, sans) {
    const out = [];
    (sans || []).forEach((s, i) => {
      const j = from + i + (off ? 1 : 0), white = j % 2 === 0;
      out.push(i === 0 || white ? plyLabel(from + i, off, s) : s);
    });
    return out.join(' ');
  }
  function branchHead(base, off, sanBefore) {
    return base > 0 && sanBefore ? 'From ' + plyLabel(base - 1, off, sanBefore) : 'From the start position';
  }
  function getRC(o) { return (o && o.ReviewCore) || root.ReviewCore || (typeof require === 'function' ? require('./review-core.js') : null); }
  function classify(states, mv, res, from, opts) {
    opts = opts || {};
    const RC = getRC(opts), n = Math.min(mv.length, states.length - 1), out = [];
    if (!RC || from >= n) return out;
    let rc = null;
    try { rc = RC.build(states.slice(0, n + 1), mv.slice(0, n), res, { youColor: null, sanFull: opts.sanFull, Chess: opts.Chess }); } catch (e) { rc = null; }
    for (let k = Math.max(0, from); k < n; k++) {
      const known = !!(res && res[k] && res[k + 1]);
      out.push({ k, cls: rc && known ? rc.cls[k] : null, cp: rc && res && res[k + 1] ? rc.E[k + 1] : null, mate: rc && res && res[k + 1] ? rc.mateE[k + 1] : null, best: rc && known ? rc.bestSan[k] || '' : '' });
    }
    return out;
  }
  function resultOf(state, Ch) {
    if (!state || !Ch) return null;
    const st = Ch.status(state), side = state.turn === 'w' ? 'Black' : 'White';
    if (st === 'checkmate') return { kind: 'mate', text: `Checkmate — ${side} wins` };
    if (st === 'stalemate') return { kind: 'stalemate', text: 'Stalemate — draw' };
    if (st === 'insufficient') return { kind: 'insufficient', text: 'Draw — insufficient material' };
    if ((state.half || 0) >= 100) return { kind: 'fifty', text: 'Draw — 50-move rule' };
    return null;
  }
  const moverCp = (ln) => (!ln ? 0 : ln.mate != null ? (ln.mate === 0 ? -1500 : (ln.mate > 0 ? 1 : -1) * (1500 - 5 * Math.min(60, Math.abs(ln.mate)))) : Math.max(-1500, Math.min(1500, ln.score || 0)));
  function candLabel(bestCp, cp, i) {
    if (i === 0 || bestCp - cp <= 10) return 'best';
    const RC = getRC(), wp = RC ? RC.winPct : (c) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1), wl = Math.max(0, wp(bestCp) - wp(cp));
    return wl <= 2 ? 'excellent' : wl <= 5 ? 'good' : wl <= 10 ? 'inacc' : wl <= 20 ? 'mistake' : 'blunder';
  }
  // playing a move at `view` (0-based position index) keeps positions[0..view] and drops everything after it
  const cut = (len, view) => Math.max(0, Math.min(len, view + 1));
  const api = { plyLabel, lineText, branchHead, classify, resultOf, cut, candLabel, moverCp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ExploreCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
