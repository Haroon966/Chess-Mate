// Bot roster. `elo` is an approximate, uncalibrated rating for this engine: it orders the bots, it is not a human rating.
// bio, opens, plus, minus: what the Play page says about the bot. Each of them has a counterpart in the profile.
// profile: depth (max search depth), time (ms budget, strong bots), sigma (centipawns of noise in its judgement),
//          eyes (what it overlooks), style (what it likes), plan (first moves it aims for), book (opening lines, UCI): see bot.js.
(function (root) {
  const BOTS = [
    { id: 'sam',    name: 'Sleepy Shujan',      elo: 300,  avatar: '😴', color: '#8b9aae', bio: 'Half awake. Starts with small pawn moves and reacts late.',
      opens: '1.e3 and other small pawn moves', plus: 'Usually takes back when you capture.', minus: 'Often leaves a piece where it can be taken, above all by a bishop or queen from far away.',
      profile: { modes: { depth: 1, quiesce: false, sigma: 260, blunder: 0.30 }, depth: 1, sigma: 300, eyes: { see: -3.28, own: 2.5, far: 0.12, diag: 0.2, greed: 0.3, count: 2, end: 2 },
        plan: { w: 'e2e3 d2d3 a2a3 h2h3 g1f3', b: 'e7e6 d7d6 a7a6 h7h6 g8f6' },
        book: {
          w: [
            'e2e3 e7e5 b2b3', // small steps
          ],
          b: [
            'e2e4 e7e6', // French set-up
            'd2d4 e7e6', // the same against 1.d4
          ],
        } } },
    { id: 'riya',   name: 'Rookie Hataf',     elo: 500,  avatar: '🐣', color: '#f5a163', bio: 'Learned the rules last week. Brings the queen out early and grabs whatever is free.',
      opens: 'Early queen and bishop against f7', plus: 'Quick attacks on f7 in the first moves.', minus: 'Takes bait without asking why it is free, and forgets about defence.',
      profile: { modes: { depth: 1, quiesce: false, sigma: 160, blunder: 0.16 }, depth: 1, sigma: 230, eyes: { see: -3.45, own: 3, greed: 0.5, count: 2, end: 1.3 }, style: { kingAtk: 2, aggr: 14 },
        plan: { w: 'e2e4 f1c4 d1h5 d1f3', b: 'e7e5 f8c5 d8f6' },
        book: {
          w: [
            'e2e4 e7e5 d1h5 b8c6 f1c4', // queen and bishop aim at f7
            'e2e4 e7e5 f1c4 b8c6 d1h5', // the same plan, bishop first
            'e2e4 c7c5 f1c4', // against the Sicilian
            'e2e4 e7e6 f1c4', // against the French
          ],
          b: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5', // Italian Game
            'd2d4 d7d5', // against 1.d4
          ],
        } } },
    { id: 'cyrus',  name: 'Casual Zeeshan',    elo: 700,  avatar: '☕', color: '#be8862', bio: 'Plays for fun over chai. Develops his pieces, castles and waits for you to slip.',
      opens: 'Italian Game, 1...e5', plus: 'Sensible opening moves and an early castle.', minus: 'Knight forks surprise him every time.',
      profile: { modes: { depth: 1, quiesce: true, sigma: 110, blunder: 0.08 }, depth: 2, sigma: 70, eyes: { see: 0.55, own: 1.3, knight: 0.9, greed: 0.2, count: 3, end: 1.3 }, style: { develop: 8 },
        plan: { w: 'e1g1 e2e4 g1f3 f1c4 b1c3 d2d3', b: 'e8g8 e7e5 b8c6 g8f6 f8c5 d7d6' },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3', // Italian Game
            'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3', // Two Knights, slow line
            'e2e4 e7e5 g1f3 d7d6 f1c4', // against Philidor
            'e2e4 c7c5 g1f3 b8c6 f1c4', // against the Sicilian
            'e2e4 e7e6 d2d4 d7d5 b1c3', // against the French
          ],
          b: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5', // Italian Game
            'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6', // Ruy Lopez
            'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6', // Queen's Gambit Declined
            'd2d4 d7d5 g1f3 g8f6', // against slow 1.d4
          ],
        } } },
    { id: 'chloe',  name: 'Curious Sameer',   elo: 900,  avatar: '🔍', color: '#279d92', bio: 'Tries every check and every capture to see what happens.',
      opens: 'Scotch Game, Scandinavian Defence', plus: 'Finds checks and captures that win something.', minus: 'Overlooks replies that take nothing, such as a pin or a double attack.',
      profile: { modes: { depth: 2, quiesce: true, sigma: 75, blunder: 0.04 }, depth: 2, sigma: 45, eyes: { see: 1.8, own: 1.3, still: 0.7, greed: 0.15, end: 1.2 }, style: { aggr: 14, margin: 40 },
        plan: { w: 'e2e4 g1f3 d2d4 e1g1', b: 'd7d5 g8f6 e8g8' },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4', // Scotch Game
            'e2e4 e7e5 g1f3 d7d6 d2d4', // against Philidor
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4', // Open Sicilian
            'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4', // Open Sicilian
            'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5', // French, Exchange
            'e2e4 d7d5 e4d5 d8d5 b1c3', // against the Scandinavian
          ],
          b: [
            'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5', // Scandinavian Defence
            'e2e4 d7d5 e4e5 c8f5', // Scandinavian, 2.e5
            'd2d4 d7d5 c2c4 d5c4', // Queen's Gambit Accepted
            'd2d4 d7d5 g1f3 g8f6', // against slow 1.d4
          ],
        } } },
    { id: 'tariq',  name: 'Tactical Shoaib',  elo: 1100, avatar: '⚡', color: '#e9c46a', bio: 'Looks for forks, pins and skewers from the first move.',
      opens: 'Vienna Gambit, Sicilian, Budapest Gambit', plus: 'Sees short tactics, above all with knights.', minus: 'Careless with pawns, and loses his way in endgames.',
      profile: { modes: { depth: 2, quiesce: true, sigma: 45, blunder: 0.02 }, depth: 2, sigma: 32, eyes: { see: 2.3, own: 1.3, knight: -0.4, still: -0.2, greed: 0.1, end: 2.2 }, style: { pawnOpen: 0.75, aggr: 8, knights: 6 },
        book: {
          w: [
            'e2e4 e7e5 b1c3 g8f6 f2f4', // Vienna Gambit
            'e2e4 e7e5 b1c3 b8c6 f1c4', // Vienna Game
            'e2e4 c7c5 b1c3 b8c6 f2f4', // Grand Prix Attack
            'e2e4 e7e6 d2d4 d7d5 b1c3', // against the French
            'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4', // against the Caro-Kann
          ],
          b: [
            'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5', // Sicilian, Sveshnikov
            'e2e4 c7c5 b1c3 b8c6', // Closed Sicilian
            'e2e4 c7c5 c2c3 g8f6', // against 2.c3
            'd2d4 e7e5 d4e5 b8c6', // Englund Gambit
            'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4', // Budapest Gambit
          ],
        } } },
    { id: 'sana',   name: 'Steady Ali',     elo: 1300, avatar: '🛡️', color: '#497a9e', bio: 'Solid and patient. Plays the same safe set-up every game.',
      opens: 'London System, Caro-Kann, Slav', plus: 'Keeps his king safe and his pieces protected.', minus: 'Plays it safe and gives you time to build an attack.',
      profile: { modes: { depth: 3, quiesce: true, sigma: 30, blunder: 0.01 }, depth: 3, sigma: 26, eyes: { see: 3.2, own: 1.3, far: -0.05, still: 0.5 }, style: { shield: 7, guard: 3 },
        plan: { w: 'd2d4 c1f4 e2e3 g1f3 c2c3 f1d3 e1g1', b: 'c7c6 d7d5 g8f6 e7e6 e8g8' },
        book: {
          w: [
            'd2d4 d7d5 c1f4 g8f6 e2e3 c7c5 c2c3 b8c6 b1d2', // London System
            'd2d4 g8f6 c1f4 g7g6 e2e3 f8g7 g1f3 e8g8 f1e2', // London against ...g6
            'd2d4 d7d5 c1f4 c7c5 e2e3 b8c6 c2c3', // London, early ...c5
            'd2d4 e7e6 c1f4', // London against ...e6
            'd2d4 g8f6 c1f4 e7e6 e2e3', // London against ...e6
          ],
          b: [
            'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6', // Caro-Kann, Classical
            'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6', // Caro-Kann, Advance
            'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 f1d3 b8c6', // Caro-Kann, Exchange
            'e2e4 c7c6 g1f3 d7d5 b1c3 c8g4', // Caro-Kann, Two Knights
            'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4', // Slav Defence
            'd2d4 d7d5 c2c4 c7c6 b1c3 g8f6', // Slav Defence
            'd2d4 d7d5 c1f4 g8f6 e2e3 c7c5', // against the London
          ],
        } } },
    { id: 'nadia',  name: 'Hataf 2.0',    elo: 1500, avatar: '🐴', color: '#6a4c93', bio: 'Upgraded after losing too many games. Knights go first, bishops can wait.',
      opens: '1.Nf3, Alekhine Defence, King’s Indian', plus: 'Strong with knights in crowded positions.', minus: 'Trades bishops too easily and misses long diagonals.',
      profile: { modes: { depth: 4, quiesce: true, sigma: 16, blunder: 0 }, depth: 4, sigma: 11, eyes: { see: 4.2, knight: -0.4, diag: 0.9 }, style: { knights: 10, bishops: -5 },
        book: {
          w: [
            'g1f3 d7d5 d2d4 g8f6 c2c4', // knight first, then the Queen's Gambit
            'g1f3 g8f6 c2c4 e7e6 b1c3', // English set-up with both knights
            'g1f3 g8f6 c2c4 g7g6 b1c3', // the same against ...g6
            'g1f3 c7c5 c2c4 b8c6 b1c3', // Symmetrical English
          ],
          b: [
            'e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3 g7g6', // Alekhine Defence
            'e2e4 g8f6 e4e5 f6d5 c2c4 d5b6 d2d4 d7d6', // Alekhine, Four Pawns and others
            'e2e4 g8f6 b1c3 d7d5', // Alekhine, 2.Nc3
            'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5', // King's Indian Defence
            'd2d4 g8f6 g1f3 g7g6', // King's Indian set-up
            'd2d4 g8f6 c1f4 g7g6', // King's Indian set-up
            'c2c4 g8f6 b1c3 g7g6', // King's Indian set-up
          ],
        } } },
    { id: 'bilal',  name: 'Shoaib Pro Max',    elo: 1700, avatar: '🎯', color: '#e86e57', bio: 'Puts his bishops on long diagonals and aims across the whole board.',
      opens: 'Catalan, Sicilian Dragon, Grünfeld', plus: 'Punishes loose pieces from far away.', minus: 'Can be caught by a knight jump at close range.',
      profile: { modes: { depth: 5, quiesce: true, sigma: 8, blunder: 0 }, depth: 5, time: 900, sigma: 8, eyes: { see: 4.4, far: -0.1, diag: -0.2, knight: 0.8 }, style: { bishops: 14 },
        book: {
          w: [
            'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8 e1g1', // Catalan
            'd2d4 d7d5 c2c4 e7e6 g2g3 g8f6 f1g2 f8e7 g1f3', // Catalan
            'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 g2g3', // against the Slav with g3
            'd2d4 g8f6 c2c4 g7g6 g2g3 f8g7 f1g2 e8g8 b1c3', // King's Indian, Fianchetto
          ],
          b: [
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6 c1e3 f8g7', // Sicilian Dragon
            'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6', // Closed Sicilian
            'e2e4 c7c5 c2c3 d7d5 e4d5 d8d5', // against 2.c3
            'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 f8g7', // Grünfeld Defence
            'd2d4 g8f6 c2c4 g7g6 g1f3 f8g7 g2g3 d7d5', // Grünfeld, g3
            'd2d4 g8f6 g1f3 g7g6', // against slow 1.d4
          ],
        } } },
    { id: 'mehr',   name: 'Master Zeeshan',     elo: 1900, avatar: '🎓', color: '#296a52', bio: 'Calculates deeply, plays cleanly and is happy to reach an endgame.',
      opens: 'Queen’s Gambit, Berlin Defence', plus: 'Technique once the queens are off.', minus: 'Swaps pieces even when keeping them would give him more.',
      profile: { depth: 7, time: 1500, quiesce: true, sigma: 0, blunder: 0, style: { trade: 3, endKing: 3 },
        book: {
          w: [
            'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 c7c6 e2e3 f8e7 f1d3', // Queen's Gambit, Exchange
            'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 e2e3 e7e6 b1c3', // Slav and Semi-Slav
            'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5 e1g1', // Queen's Gambit Accepted
            'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3', // Nimzo-Indian, 4.e3
            'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3', // against the Grünfeld
          ],
          b: [
            'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5', // Berlin Defence
            'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8e7', // Two Knights, slow line
            'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6', // Scotch Game
            'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6 g5h4 b7b6', // Queen's Gambit Declined
            'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 c7c6', // Queen's Gambit, Exchange
            'd2d4 d7d5 c1f4 g8f6 e2e3 c7c5', // against the London
          ],
        } } },
    { id: 'zain',   name: 'Grandmaster Haroon', elo: 2100, avatar: '👑', color: '#c1121f', bio: 'The strongest bot here. Thinks the longest and knows the main lines.',
      opens: 'Ruy Lopez, Sicilian Najdorf, Nimzo-Indian', plus: 'Calculates further than the others.', minus: 'Hates draws: he avoids repeating moves even when repeating is best.',
      profile: { depth: 9, time: 3000, quiesce: true, sigma: 0, blunder: 0, style: { noDraw: 30 },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3', // Ruy Lopez, Closed
            'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4', // Ruy Lopez, Berlin
            'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4', // Petrov Defence
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3', // Sicilian Najdorf
            'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3', // Open Sicilian
            'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 e4e5 f6d7 f2f4', // French, Steinitz
            'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2', // Caro-Kann, Advance
          ],
          b: [
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3 c8e6', // Sicilian Najdorf
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 f1e2 e7e5 d4b3 f8e7', // Najdorf, 6.Be2
            'e2e4 c7c5 g1f3 d7d6 f1b5 c8d7 b5d7 d8d7', // Sicilian, Moscow
            'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6', // Closed Sicilian
            'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5', // Nimzo-Indian Defence
            'd2d4 g8f6 c2c4 e7e6 g1f3 d7d5 b1c3 f8e7', // Queen's Gambit Declined
            'd2d4 g8f6 c1f4 d7d5 e2e3 c7c5', // against the London
          ],
        } } },
  ];
  // AI-drawn portraits (icons/av/<id>.webp, sliced by scripts/slice-icon-sheet.py); the emoji stays as text fallback (toasts) and if the image fails
  BOTS.forEach((b) => { b.img = 'icons/av/' + b.id + '.webp'; });
  // avatarHtml(bot, cls?) -> <img> portrait, or the emoji when the bot has no image. 'in' = inline next to text.
  function avatarHtml(b, cls) {
    if (!b) return '';
    if (!b.img || !/^icons\/av\/[\w-]+\.webp$/.test(b.img)) return b.avatar || '';
    const e = String(b.avatar || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<img class="avimg${cls ? ' ' + cls : ''}" src="${b.img}" alt="" draggable="false" decoding="async" data-e="${e}" onerror="this.outerHTML=this.dataset.e">`;
  }
  if (typeof module !== 'undefined') module.exports = BOTS; else { root.BOTS = BOTS; root.avatarHtml = avatarHtml; }
})(this);
