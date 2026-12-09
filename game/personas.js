// Personality bots: a second roster, separate from the classic BOTS (bots.js). Each persona has a real playing style:
// profile.style = evaluation / root-choice weights read by bot.js (see styleTerm / styleRoot there), profile.book = opening lines.
// `elo` is approximate and uncalibrated, like bots.js. `lines` are one-liners shown in the game (start, and win/lose/draw =
// the result from the BOT's side: win = the bot won).
// Also defines botById(id) (global + export): look a bot up in BOTS or PERSONAS.
(function (root) {
  const GAMBITS = {
    w: [
      'e2e4 e7e5 f2f4 e5f4 g1f3',                          // King's Gambit Accepted
      'e2e4 e7e5 f2f4 f8c5 g1f3',                          // King's Gambit Declined (Classical)
      'e2e4 e7e5 f2f4 d7d5 e4d5',                          // Falkbeer
      'e2e4 e7e5 d2d4 e5d4 c2c3 d4c3 f1c4 c3b2 c1b2',      // Danish Gambit
      'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f1c4',                // Scotch Gambit
      'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4 c5b4 c2c3',      // Evans Gambit
      'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d4',                // Two Knights, Modern attack
      'e2e4 c7c5 d2d4 c5d4 c2c3 d4c3 b1c3',                // Smith-Morra Gambit
      'e2e4 e7e6 d2d4 d7d5 b1c3',                          // vs French: sharp Nc3
      'e2e4 c7c6 d2d4 d7d5 e4e5',                          // vs Caro-Kann: Advance
      'e2e4 d7d5 e4d5 d8d5 b1c3',                          // vs Scandinavian
    ],
    b: [
      'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 c6a5', // Two Knights, ...Na5 gambit line
      'e2e4 e7e5 g1f3 b8c6 f1b5 f7f5',                     // Schliemann (Jaenisch) Gambit
      'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6',
      'e2e4 e7e5 f2f4 e5f4',                               // accept the King's Gambit
      'e2e4 e7e5 d2d4 e5d4 c2c3 d7d5',                     // decline the Danish sensibly
      'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4',                     // Budapest Gambit
      'd2d4 g8f6 c2c4 c7c5 d4d5 b7b5',                     // Benko Gambit
      'd2d4 g8f6 g1f3 c7c5 d4d5 b7b5',                     // Benko-style vs Nf3
      'f2f4 e7e5 f4e5 d7d6',                               // From's Gambit
      'c2c4 e7e5 b1c3 g8f6',
      'g1f3 d7d5 d2d4 g8f6',
    ],
  };
  const PERSONAS = [
    { id: 'p-pip', name: 'Pushy Pip', elo: 600, avatar: '🚜', color: '#7a9e3a', style: 'pusher', tag: 'Pawn pusher',
      bio: 'Every pawn wants to be a queen. Marches them up the board and grabs space, even when it leaves holes.',
      lines: { start: 'Forward, little pawns! Nobody goes backwards today.', win: 'See? The pawns always get there in the end.', lose: 'My pawns walked a bit too far from home.', draw: 'The pawns are tired. A draw it is.' },
      profile: { depth: 1, quiesce: true, sigma: 120, blunder: 0.09, style: { push: 7, passed: 9, storm: 2 } } },
    { id: 'p-gina', name: 'Gambit Gina', elo: 900, avatar: '🎲', color: '#d1495b', style: 'gambiteer', tag: 'Gambiteer',
      bio: 'Gives away pawns in the opening for fast development and an attack. King’s Gambit, Evans, Danish, Budapest, Benko.',
      lines: { start: 'Here, have a pawn. I’ll take the initiative.', win: 'A pawn for a king. Fair trade.', lose: 'The gambit was sound, I promise!', draw: 'Hmm. The pawn I gave away came back to haunt me.' },
      profile: { depth: 2, quiesce: true, sigma: 60, blunder: 0.035, style: { develop: 14, pawnOpen: 0.6, kingAtk: 3, aggr: 8 }, book: GAMBITS } },
    { id: 'p-wally', name: 'Wally the Wall', elo: 1100, avatar: '🧱', color: '#8c6a4f', style: 'defender', tag: 'Defender',
      bio: 'Builds a fortress around his king, keeps the pawns locked and the pieces at home. Hard to break, rarely attacks.',
      lines: { start: 'Bricks first. Then we’ll see.', win: 'You knocked, nobody answered, you ran out of moves.', lose: 'You found the crack in the wall. Well done.', draw: 'Nothing gets through. Nothing gets out.' },
      profile: { depth: 3, quiesce: true, sigma: 40, blunder: 0.02, style: { shield: 14, guard: 6, closed: 8, trade: -1, mat: 1.05 } } },
    { id: 'p-rafi', name: 'Rafi the Raider', elo: 1300, avatar: '⚔️', color: '#b5179e', style: 'attacker', tag: 'Attacker',
      bio: 'Points every piece at your king and throws the pawns forward. Happy to sacrifice material to open lines.',
      lines: { start: 'Your king looks lonely. Let’s pay him a visit.', win: 'The king falls, as kings do.', lose: 'The attack ran out of steam. Respect.', draw: 'All that attacking and only half a point?' },
      profile: { depth: 3, quiesce: true, sigma: 30, blunder: 0.012, style: { kingAtk: 7, storm: 5, mat: 0.85, aggr: 15 } } },
    { id: 'p-sid', name: 'Swapper Sid', elo: 1600, avatar: '⚖️', color: '#3d7ea6', style: 'trader', tag: 'Simplifier',
      bio: 'Trades pieces whenever he can and heads for the endgame, where his king becomes a monster.',
      lines: { start: 'Let’s keep it simple. Fewer pieces, fewer problems.', win: 'Told you: endgames are where games are won.', lose: 'Even the simplest endings have a twist.', draw: 'Swapped everything. Including the result.' },
      profile: { depth: 4, time: 1500, quiesce: true, sigma: 16, blunder: 0, style: { trade: 8, endKing: 7, passed: 4 } } },
    { id: 'p-trixie', name: 'Trixie Trapwell', elo: 1800, avatar: '🦊', color: '#e07a1f', style: 'trickster', tag: 'Trapper',
      bio: 'Picks the move that looks innocent and hides a trap. Worst when she is losing: every natural reply bites.',
      lines: { start: 'Go on, take it. What could possibly go wrong?', win: 'Snap! Another one in the trap.', lose: 'You saw through every trick. Clever fox.', draw: 'No one fell in. This time.' },
      profile: { depth: 4, time: 1400, quiesce: true, sigma: 8, blunder: 0, style: { trap: 45, aggr: 5, margin: 35 } } },
  ];
  PERSONAS.forEach((b) => { b.img = 'icons/av/' + b.id + '.webp'; }); // portraits; avatarHtml() lives in bots.js
  const STYLE_NAMES = { attacker: 'Attacker', defender: 'Defender', gambiteer: 'Gambiteer', trader: 'Simplifier', pusher: 'Pawn pusher', trickster: 'Trapper' };
  // look a bot up in both rosters (classic first). BOTS comes from bots.js (global) or require() in node.
  function botById(id) {
    if (id == null) return null;
    let classic = root.BOTS;
    if (!classic && typeof require !== 'undefined') { try { classic = require('./bots.js'); } catch (e) { classic = null; } }
    return (classic || []).find((b) => b.id === id) || PERSONAS.find((b) => b.id === id) || null;
  }
  const api = { PERSONAS, GAMBITS, STYLE_NAMES, botById };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.PERSONAS = PERSONAS; root.PERSONA_STYLES = STYLE_NAMES; root.botById = botById; }
})(this);
