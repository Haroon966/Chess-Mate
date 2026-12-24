// puzzle-themes.js: names and counts of the puzzle themes, shared by the puzzle board (puzzles.js) and the Practice page.
(function (root) {
  'use strict';
  const LABELS = { mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', backRankMate: 'Back rank', smotheredMate: 'Smothered mate',
    endgame: 'Endgame', middlegame: 'Middlegame', opening: 'Opening', hangingPiece: 'Hanging piece', discoveredAttack: 'Discovered attack', sacrifice: 'Sacrifice', deflection: 'Deflection', attraction: 'Attraction', trappedPiece: 'Trapped piece',
    xRayAttack: 'X-ray', quietMove: 'Calm move', promotion: 'Promotion', advancedPawn: 'Advanced pawn', doubleCheck: 'Double check', exposedKing: 'Exposed king', kingsideAttack: 'Kingside attack', queensideAttack: 'Queenside attack',
    clearance: 'Clearance', interference: 'Interference', capturingDefender: 'Capture the defender', defensiveMove: 'Defensive move', intermezzo: 'Intermezzo', rookEndgame: 'Rook endgame', pawnEndgame: 'Pawn endgame',
    bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame', queenEndgame: 'Queen endgame', zugzwang: 'Zugzwang', yourMistake: 'Your mistakes', arabianMate: 'Arabian mate', anastasiaMate: "Anastasia's mate",
    bodenMate: "Boden's mate", hookMate: 'Hook mate', dovetailMate: 'Dovetail mate', doubleBishopMate: 'Double bishop mate', enPassant: 'En passant', castling: 'Castling', underPromotion: 'Underpromotion', attackingF2F7: 'Attacking f2/f7', coercion: 'Coercion' };
  const META = new Set(['short', 'long', 'veryLong', 'oneMove', 'mate', 'crushing', 'advantage', 'equality', 'master', 'masterVsMaster', 'superGM']);
  const MATEN = /^mateIn\d$/;
  const humanize = (s) => String(s).replace(/([A-Z])/g, (c) => ' ' + c.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
  const tagLabel = (t) => LABELS[t] || humanize(t);
  function tagsOf(p) {
    if (p._tags) return p._tags;
    let t = Array.isArray(p.themes) ? p.themes.slice() : [];
    const mm = /^Mate in (\d)$/.exec(p.theme || '');
    if (mm && !t.includes('mateIn' + mm[1])) t.push('mateIn' + mm[1]);
    if (!t.length && p.theme) t.push(String(p.theme).replace(/[^A-Za-z0-9 ]/g, '').split(' ').map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join(''));
    return (p._tags = t);
  }
  // themes worth a button: every mate length, then the 16 most common others with at least 8 puzzles -> [{ tag, label, n, mate }]
  function list(puzzles) {
    const c = {}; puzzles.forEach((p) => tagsOf(p).forEach((t) => { if (!META.has(t)) c[t] = (c[t] || 0) + 1; }));
    const mates = Object.keys(c).filter((t) => MATEN.test(t)).sort();
    const rest = Object.keys(c).filter((t) => !MATEN.test(t) && c[t] >= 8).sort((a, b) => c[b] - c[a]).slice(0, 16);
    return mates.concat(rest).map((t) => ({ tag: t, label: tagLabel(t), n: c[t], mate: MATEN.test(t) }));
  }
  const api = { META, tagLabel, tagsOf, list };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PuzzleThemes = api;
})(typeof window !== 'undefined' ? window : this);
