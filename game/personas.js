// Personality bots: a second roster, separate from the classic BOTS (bots.js). Each persona has a real playing style:
// profile.style = evaluation / root-choice weights read by bot.js (see styleTerm / styleRoot there), profile.eyes = what it overlooks,
// profile.book = opening lines. bio, opens, plus, minus: the text on the Play page.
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
    { id: 'p-pip', name: 'Pushy Pip', elo: 600, avatar: '🚜', color: '#6ca147', style: 'pusher', tag: 'Pawn pusher',
      bio: 'Every pawn wants to be a queen. Marches them up the board and grabs space.',
      opens: 'King’s Gambit, Queen’s Gambit, Dutch', plus: 'Passed pawns that keep running.', minus: 'Leaves holes behind the pawns and pieces without support.',
      lines: { start: 'Forward, little pawns! Nobody goes backwards today.', win: 'See? The pawns always get there in the end.', lose: 'My pawns walked a bit too far from home.', draw: 'The pawns are tired. A draw it is.' },
      profile: { modes: { depth: 1, quiesce: true, sigma: 120, blunder: 0.09 }, depth: 2, sigma: 70, eyes: { see: 0.38, own: 1.3, far: 0.05, greed: 0.2, count: 3 }, style: { push: 7, passed: 9, storm: 2 },
        book: {
          w: [
            'e2e4 e7e5 f2f4', // pawns first
            'd2d4 d7d5 c2c4', // pawns first
          ],
          b: [
            'e2e4 c7c5', // pawns first
            'd2d4 f7f5', // Dutch Defence
            'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6', // Sicilian, Kan
          ],
        } } },
    { id: 'p-gina', name: 'Gambit Gina', elo: 900, avatar: '🎲', color: '#d04964', style: 'gambiteer', tag: 'Gambiteer',
      bio: 'Gives away pawns in the opening for fast development and an attack.',
      opens: 'King’s Gambit, Evans, Danish, Budapest, Benko', plus: 'Fast development and open lines.', minus: 'A pawn down when the attack fades, and unsure in endgames.',
      lines: { start: 'Here, have a pawn. I’ll take the initiative.', win: 'A pawn for a king. Fair trade.', lose: 'The gambit was sound, I promise!', draw: 'Hmm. The pawn I gave away came back to haunt me.' },
      profile: { modes: { depth: 2, quiesce: true, sigma: 60, blunder: 0.035 }, depth: 2, sigma: 42, eyes: { see: 2.25, own: 1.3, still: 0.2, end: 2 }, style: { develop: 14, pawnOpen: 0.6, kingAtk: 3, aggr: 8 }, book: GAMBITS } },
    { id: 'p-wally', name: 'Wally the Wall', elo: 1100, avatar: '🧱', color: '#8d6950', style: 'defender', tag: 'Defender',
      bio: 'Builds a fortress around his king, keeps the pawns locked and the pieces at home.',
      opens: 'Stonewall, French Defence', plus: 'A closed position that is hard to break.', minus: 'Rarely attacks, and is slow to see what you prepare.',
      lines: { start: 'Bricks first. Then we’ll see.', win: 'You knocked, nobody answered, you ran out of moves.', lose: 'You found the crack in the wall. Well done.', draw: 'Nothing gets through. Nothing gets out.' },
      profile: { modes: { depth: 3, quiesce: true, sigma: 40, blunder: 0.02 }, depth: 3, sigma: 36, eyes: { see: 3.5, own: 1.3, still: 0.7 }, style: { shield: 14, guard: 6, closed: 8, trade: -1, mat: 1.05 },
        book: {
          w: [
            'd2d4 d7d5 e2e3 g8f6 f1d3 e7e6 f2f4', // Stonewall
            'd2d4 g8f6 e2e3 d7d5 f1d3 e7e6 f2f4', // Stonewall
            'd2d4 d7d5 e2e3 g8f6 f1d3 c7c5 c2c3', // Stonewall
          ],
          b: [
            'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6', // French, Advance
            'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5', // French, Exchange
            'e2e4 e7e6 d2d4 d7d5 b1c3 f8e7', // French Defence
            'd2d4 d7d5 c2c4 e7e6 b1c3 c7c6', // Triangle set-up
            'd2d4 d7d5 g1f3 e7e6', // against slow 1.d4
          ],
        } } },
    { id: 'p-rafi', name: 'Rafi the Raider', elo: 1300, avatar: '⚔️', color: '#ba0e93', style: 'attacker', tag: 'Attacker',
      bio: 'Points every piece at your king and throws the pawns forward.',
      opens: 'Two Knights with Ng5, Sicilian Dragon, King’s Indian', plus: 'Attacks with many pieces and sacrifices to open lines.', minus: 'Forgets threats behind his attack, above all from far away.',
      lines: { start: 'Your king looks lonely. Let’s pay him a visit.', win: 'The king falls, as kings do.', lose: 'The attack ran out of steam. Respect.', draw: 'All that attacking and only half a point?' },
      profile: { modes: { depth: 3, quiesce: true, sigma: 30, blunder: 0.012 }, depth: 3, sigma: 27, eyes: { see: 3.6, own: 1.3, far: 0.25 }, style: { kingAtk: 7, storm: 5, mat: 0.85, aggr: 15 },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5', // Two Knights, 4.Ng5
            'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4', // Italian Game, centre attack
            'e2e4 c7c5 b1c3 b8c6 f2f4 g7g6 g1f3 f8g7 f1c4', // Grand Prix Attack
            'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5', // French, Classical
            'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 h2h4', // Caro-Kann, Advance with h4
          ],
          b: [
            'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6', // Sicilian Dragon
            'e2e4 c7c5 b1c3 b8c6', // Closed Sicilian
            'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8', // King's Indian Defence
            'd2d4 g8f6 g1f3 g7g6', // King's Indian set-up
          ],
        } } },
    { id: 'p-sid', name: 'Swapper Sid', elo: 1600, avatar: '⚖️', color: '#427da8', style: 'trader', tag: 'Simplifier',
      bio: 'Trades pieces whenever he can and heads for the endgame.',
      opens: 'Ruy Lopez Exchange, Petrov, Exchange Slav', plus: 'An active king in the endgame.', minus: 'Trades away his own attacking chances.',
      lines: { start: 'Let’s keep it simple. Fewer pieces, fewer problems.', win: 'Told you: endgames are where games are won.', lose: 'Even the simplest endings have a twist.', draw: 'Swapped everything. Including the result.' },
      profile: { modes: { depth: 4, quiesce: true, sigma: 16, blunder: 0 }, depth: 4, time: 1500, sigma: 14, eyes: { see: 3.2 }, style: { trade: 8, endKing: 7, passed: 4 },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1g1', // Ruy Lopez, Exchange
            'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5 g1f3', // French, Exchange
            'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 f1d3', // Caro-Kann, Exchange
            'e2e4 c7c5 g1f3 d7d6 f1b5 c8d7 b5d7', // Sicilian, Moscow
            'e2e4 c7c5 g1f3 b8c6 f1b5', // Sicilian, Rossolimo
          ],
          b: [
            'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4', // Petrov Defence
            'e2e4 e7e5 g1f3 g8f6 d2d4 f6e4', // Petrov Defence, 3.d4
            'd2d4 d7d5 c2c4 c7c6 c4d5 c6d5 b1c3 g8f6', // Slav, Exchange
            'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4', // Slav Defence
          ],
        } } },
    { id: 'p-trixie', name: 'Trixie Trapwell', elo: 1800, avatar: '🦊', color: '#e07a1f', style: 'trickster', tag: 'Trapper',
      bio: 'Picks the move that looks innocent and hides a trap.',
      opens: 'Vienna, Smith-Morra, Albin Countergambit', plus: 'Positions where the natural reply loses.', minus: 'Sets a trap even when a simple move was better.',
      lines: { start: 'Go on, take it. What could possibly go wrong?', win: 'Snap! Another one in the trap.', lose: 'You saw through every trick. Clever fox.', draw: 'No one fell in. This time.' },
      profile: { modes: { depth: 4, quiesce: true, sigma: 8, blunder: 0 }, depth: 4, time: 1400, sigma: 8, eyes: { see: 3.6 }, style: { trap: 45, aggr: 5, margin: 35 },
        book: {
          w: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4 c2c3', // Italian Game, Blackburne trap line
            'e2e4 e7e5 b1c3 g8f6 f1c4', // Vienna Game
            'e2e4 c7c5 d2d4 c5d4 c2c3', // Smith-Morra Gambit
            'e2e4 e7e5 g1f3 d7d6 f1c4', // Philidor, Legal trap set-up
            'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 d1e2', // Caro-Kann, smothered mate trap
          ],
          b: [
            'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4', // Italian Game, Blackburne trap
            'e2e4 e7e5 g1f3 b8c6 f1b5 c6d4', // Ruy Lopez, Bird Defence
            'd2d4 d7d5 c2c4 e7e5 d4e5 d5d4', // Albin Countergambit
            'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4', // Budapest Gambit
          ],
        } } },
  ];
  PERSONAS.forEach((b) => { b.img = 'icons/av/' + b.id + '.webp'; }); // portraits; avatarHtml() lives in bots.js
  const STYLE_NAMES = { attacker: 'Attacker', defender: 'Defender', gambiteer: 'Gambiteer', trader: 'Simplifier', pusher: 'Pawn pusher', trickster: 'Trapper' };
  // ---- "Your match": one extra bot whose strength follows the player (rating.js matchLevel picks the level before each game).
  // Its id carries the strength ('match-740'), so a saved, resumed or old game always shows and rates the strength it was played at.
  // The profile lies between the rows below: numbers are interpolated, a depth of 2.4 means depth 3 in 40% of the moves.
  // The space in the name is a no-break one: short forms (name.split(' ')[0]) keep both words.
  const MATCH = { min: 300, max: 2100, name: 'Your\u00a0match' };
  const MATCH_ROWS = [ // level, depth, sigma, see, own, greed, count, end, time
    [300, 1, 300, -3.15, 2.5, 0.3, 2, 2, 0],
    [500, 1, 230, -2.85, 2.5, 0.3, 2, 1.3, 0],
    [700, 2, 70, 0.4, 1.3, 0.2, 3, 1.3, 0],
    [900, 2, 45, 1.7, 1.3, 0.12, 4, 1.2, 0],
    [1100, 2, 32, 2.4, 1.3, 0.08, 4, 1.2, 0],
    [1300, 3, 26, 2.9, 1.3, 0, 4, 1, 0],
    [1500, 4, 12, 4, 1, 0, 4, 1, 0],
    [1700, 5, 8, 4.4, 0.5, 0, 4, 1, 900],
    [1900, 7, 0, 7, 0.5, 0, 4, 1, 1500],
    [2100, 9, 0, 8, 0.5, 0, 4, 1, 3000],
  ];
  function matchBot(level) {
    const L = Math.max(MATCH.min, Math.min(MATCH.max, Math.round(level) || MATCH.min));
    let k = 0; while (k < MATCH_ROWS.length - 2 && MATCH_ROWS[k + 1][0] <= L) k++;
    const a = MATCH_ROWS[k], b = MATCH_ROWS[k + 1], t = (L - a[0]) / (b[0] - a[0]), mix = (i) => a[i] + (b[i] - a[i]) * t;
    const profile = { depth: mix(1), sigma: mix(2), eyes: { see: mix(3), own: mix(4), greed: mix(5), count: Math.round(mix(6)), end: mix(7) } };
    // the other game modes (variant-bot.js): between the two classic bots around this level
    const ma = modeOf(a[0]), mb = modeOf(b[0]);
    if (ma && mb) profile.modes = { depth: Math.round(ma.depth + (mb.depth - ma.depth) * t), quiesce: (t < 0.5 ? ma : mb).quiesce, sigma: ma.sigma + (mb.sigma - ma.sigma) * t, blunder: ma.blunder + (mb.blunder - ma.blunder) * t };
    if (mix(8) > 0) profile.time = Math.max(900, Math.round(mix(8)));
    // openings: those of the classic bot nearest in strength
    const near = classicBots().reduce((x, y) => (!x || Math.abs(y.elo - L) < Math.abs(x.elo - L) ? y : x), null);
    if (near && near.profile.book) profile.book = near.profile.book;
    if (near && near.profile.plan) profile.plan = near.profile.plan;
    return { id: 'match-' + L, name: MATCH.name, elo: L, avatar: '⚖', color: '#3c6f69', match: true, img: 'icons/av/match.webp',
      bio: 'A bot at your level. Its strength follows your rated results and stays the same during a game.', profile };
  }
  const modeOf = (elo) => { const b = classicBots().find((x) => x.elo === elo); return b ? b.profile.modes || b.profile : null; };
  function classicBots() {
    if (root.BOTS) return root.BOTS;
    if (typeof require !== 'undefined') { try { return require('./bots.js'); } catch (e) {} }
    return [];
  }
  // look a bot up in both rosters (classic first). BOTS comes from bots.js (global) or require() in node.
  function botById(id) {
    if (id == null) return null;
    const m = /^match-([1-9]\d{2,3})$/.exec(id); if (m) return +m[1] >= MATCH.min && +m[1] <= MATCH.max ? matchBot(+m[1]) : null;
    return classicBots().find((b) => b.id === id) || PERSONAS.find((b) => b.id === id) || null;
  }
  const api = { PERSONAS, GAMBITS, STYLE_NAMES, MATCH, matchBot, botById };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.PERSONAS = PERSONAS; root.PERSONA_STYLES = STYLE_NAMES; root.botById = botById; root.MatchBot = { MIN: MATCH.min, MAX: MATCH.max, bot: matchBot }; }
})(this);
