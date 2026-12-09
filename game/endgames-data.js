// endgames-data.js: the Endgame practice drill library (endgames.html). UMD, global EndgamesData, no dependencies.
// Each drill: { id, level, title, sub, user ('w'|'b' = your colour, always the side to move in every FEN), goal, fens (2-3 variants,
// one is picked at random), par (move target for 3 stars), limit (hard move limit, win drills), survive (draw drills: hold this many
// of your moves), keep ({piece: count} you must not lose), steps (the technique, plain English), tip (one line) }.
// Goals: 'mate' = deliver checkmate; 'promote' = make a queen the defender cannot win back (or win everything); 'win' = win the
// defender's last pawn/piece and keep your queen/rook (or mate); 'draw' = hold: stalemate, dead position, repetition, 50 moves, the
// attacker's pawn gone, or survive `survive` moves.
// Every pawn-ending FEN (K+P v K) is checked against an exact K+P v K solver in test_endgames.js.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EndgamesData = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const LEVELS = [
    { id: 'basic', title: 'Basic mates', sub: 'Checkmate a lone king' },
    { id: 'pawn', title: 'Pawn endings', sub: 'Opposition, key squares, races' },
    { id: 'rook', title: 'Rook and queen endings', sub: 'The positions every player must know' },
  ];
  const DRILLS = [
    // ---------------------------------------------------------------- basic mates
    { id: 'kqk', level: 'basic', title: 'Queen mate', sub: 'King and queen against king', user: 'w', goal: 'mate', par: 10, limit: 20, keep: { Q: 1 },
      fens: ['8/8/8/3k4/8/8/8/Q3K3 w - - 0 1', '8/8/2k5/8/8/8/6K1/7Q w - - 0 1', '8/5k2/8/8/8/8/1Q6/6K1 w - - 0 1'],
      steps: [
        'Use the queen to cut the king into a box: put it a knight\'s move away from the king so it takes away whole ranks and files.',
        'Keep shrinking the box with quiet queen moves (each move mirrors the king\'s step) until the king is stuck on the edge.',
        'Stop! Once the king has only two squares on the edge, do not move the queen again: bring your own king up instead.',
        'When your king protects the queen (or stands in front of the enemy king), give mate on the edge.',
        'Watch out for stalemate: before every queen move, check the enemy king still has a legal move.'],
      tip: 'Box the king in with the queen, then walk your king up. Never leave the king without a move.' },
    { id: 'krk', level: 'basic', title: 'Rook mate', sub: 'King and rook against king', user: 'w', goal: 'mate', par: 20, limit: 40, keep: { R: 1 },
      fens: ['8/8/8/4k3/8/8/8/R3K3 w - - 0 1', '8/8/3k4/8/8/8/8/6KR w - - 0 1', '8/2k5/8/8/8/8/5K2/7R w - - 0 1'],
      steps: [
        'Cut the king off with the rook along a rank or file, so it is boxed in on one side of the board.',
        'Bring your king towards the enemy king. The rook alone cannot mate: the kings have to work together.',
        'Aim for the opposition: your king facing the enemy king with one square between them.',
        'When the kings face each other, check with the rook along the line: the king must step back towards the edge.',
        'If the enemy king attacks your rook, move the rook to the far side of the same line. Use a quiet rook move to "lose a tempo" when you need the opposition.',
        'Repeat until the king is on the edge, then check along the edge rank for mate.'],
      tip: 'Rook cuts, kings face each other, rook checks: the box shrinks by one line each time.' },
    { id: 'ladder', level: 'basic', title: 'Two-rook ladder', sub: 'Two rooks against king, no king help', user: 'w', goal: 'mate', par: 6, limit: 12, keep: { R: 2 },
      fens: ['8/8/8/8/4k3/8/8/R5RK w - - 0 1', '8/8/8/3k4/8/8/R7/1R4K1 w - - 0 1', '8/8/2k5/8/8/8/6RR/6K1 w - - 0 1'],
      steps: [
        'One rook guards a rank (or file) so the king cannot cross it; the other rook gives check on the next line.',
        'The king must step one line towards the edge. Now the rooks swap jobs: the guarding rook checks on the next line.',
        'Climb the ladder line by line until the king stands on the edge, then check along the edge: mate.',
        'If the king comes close and attacks a rook, move that rook far away along its line (to the other side of the board) and keep climbing.',
        'Keep the rooks on different lines next to each other, never side by side where the king can attack both.'],
      tip: 'One rook guards, one rook checks, swap and repeat.' },
    { id: 'kbbk', level: 'basic', title: 'Two-bishop mate', sub: 'Advanced: two bishops against king', user: 'w', goal: 'mate', par: 30, limit: 50, keep: { B: 2 },
      fens: ['8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1', '8/8/3k4/8/8/8/3BB3/4K3 w - - 0 1', '8/8/8/8/8/2k5/8/2B1KB2 w - - 0 1'],
      steps: [
        'Place the bishops side by side in the centre: together they make a wall of diagonals the king cannot cross.',
        'Bring your king up to help. The bishops make the box, your king pushes the enemy king back.',
        'Shrink the box towards any corner. Keep the bishops protected or far from the enemy king.',
        'The mate happens in a corner: the king is pushed into the corner and the bishops give the final checks on neighbouring diagonals.',
        'Stalemate is the big danger near the corner: always leave the king one square to move to until the last check.'],
      tip: 'Bishops side by side make a wall; the king does the pushing; mate in a corner.' },
    // ---------------------------------------------------------------- pawn endings
    { id: 'kpk-opp', level: 'pawn', title: 'King in front: opposition', sub: 'King and pawn against king, win', user: 'w', goal: 'promote', par: 8, limit: 16, keep: {},
      fens: ['4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', '3k4/8/3K4/3P4/8/8/8/8 w - - 0 1', '8/8/4k3/8/4K3/8/4P3/8 w - - 0 1'],
      steps: [
        'Kings facing each other with one square between them are "in opposition". The side that does NOT have to move holds the opposition.',
        'Put your king in front of the pawn, not behind it: the king clears the way, the pawn follows.',
        'When you have the opposition, step to the side (an "outflank") so your king gets past and controls the squares in front of the pawn.',
        'If the opposition is wrong, a spare pawn move can give it back to you (only while the pawn has room to move).',
        'Careful near the edge: if the enemy king is stuck in front of your pawn, make sure it still has a legal move, or it is stalemate.'],
      tip: 'King first, pawn second. Win the opposition, then walk around.' },
    { id: 'kpk-key', level: 'pawn', title: 'Key squares', sub: 'Reach the squares that win by force', user: 'w', goal: 'promote', par: 12, limit: 24, keep: {},
      fens: ['8/8/4k3/8/2K5/8/3P4/8 w - - 0 1', '8/8/1k6/8/8/1PK5/8/8 w - - 0 1', '8/8/3k4/8/5K2/8/4P3/8 w - - 0 1'],
      steps: [
        'Every pawn has "key squares": for a pawn on its own half, they are the three squares two ranks in front of it.',
        'If your king reaches a key square, the pawn promotes whatever the defender does.',
        'So do not push the pawn early: a pawn further up the board has key squares that are harder to reach, and you lose spare tempo moves.',
        'Race your king towards the key squares, using the opposition to push the enemy king aside.',
        'Once your king stands on a key square, advance the pawn with the king next to or in front of it.'],
      tip: 'King to the key squares first; the pawn waits.' },
    { id: 'kpk-draw', level: 'pawn', title: 'Defend king and pawn', sub: 'You have only a king: hold the draw', user: 'b', goal: 'draw', survive: 20, par: 20,
      fens: ['8/8/4k3/8/4PK2/8/8/8 b - - 0 1', '8/4k3/8/8/3PK3/8/8/8 b - - 0 1', '8/8/3k4/8/2KP4/8/8/8 b - - 0 1'],
      steps: [
        'Stand in front of the pawn: the defending king belongs on the pawn\'s file, blocking its path.',
        'Take the opposition: when the attacking king steps forward, step directly in front of it with one square between the kings.',
        'When you are pushed back, step straight back (not to the side), so you can take the opposition again on the next rank.',
        'On the last rank, when the pawn checks you from the 7th, stand so the attacker must either give up the pawn or stalemate you.',
        'Hold for 20 moves, win the pawn, or reach stalemate to complete the drill.'],
      tip: 'Stay in front of the pawn and keep the opposition.' },
    { id: 'outside', level: 'pawn', title: 'Outside passed pawn', sub: 'Decoy the king away, win on the other side', user: 'w', goal: 'promote', par: 14, limit: 30, keep: {},
      fens: ['8/8/3k4/6p1/P2K2P1/8/8/8 w - - 0 1', '8/8/4k3/1p6/1P2K2P/8/8/8 w - - 0 1'],
      steps: [
        'Your passed pawn far from the other pawns is an "outside" passed pawn. Its power is that it drags the enemy king away.',
        'Push the outside pawn: the enemy king must run after it or it queens.',
        'While the king chases it, march your own king to the other side and win the pawns there.',
        'It does not matter if your outside pawn is captured: by then your king is far closer to the remaining pawns.',
        'Then promote your last pawn with the king in front of it, as in the King and pawn drills.'],
      tip: 'Use the outside pawn as a decoy; your king collects the rest.' },
    { id: 'square', level: 'pawn', title: 'The rule of the square', sub: 'Can your king catch the pawn?', user: 'b', goal: 'draw', survive: 25, par: 25,
      fens: ['8/8/8/5k2/P7/8/8/7K b - - 0 1', '8/8/8/2k5/7P/8/8/K7 b - - 0 1', '7K/8/8/8/6k1/8/1P6/8 b - - 0 1'],
      steps: [
        'Draw an imaginary square from the pawn to its queening square and across the same number of files.',
        'If your king can step into that square, it catches the pawn. If not, the pawn promotes.',
        'A pawn still on its starting rank can jump two squares: count the square from one rank further up.',
        'Here the enemy king is too far to help. Step into the square towards the pawn, then capture it or block it.',
        'Do not wander away from the pawn: every move must keep you inside the shrinking square.'],
      tip: 'Step into the square diagonally towards the pawn.' },
    // ---------------------------------------------------------------- rook and queen endings
    { id: 'lucena', level: 'rook', title: 'Lucena position', sub: 'Rook and pawn against rook: build a bridge', user: 'w', goal: 'promote', par: 12, limit: 30, keep: { R: 1 },
      fens: ['3K4/3P2k1/8/8/8/8/4r3/5R2 w - - 0 1', '4K3/1k2P3/8/8/8/8/3r4/2R5 w - - 0 1', '2K5/2P2k2/8/8/8/8/3r4/4R3 w - - 0 1'],
      steps: [
        'Your king sits on the queening square in front of its own pawn and must get out; the enemy king is cut off by your rook.',
        'First move your rook to the 4th rank (the "bridge" rank), staying on the same file so the enemy king stays cut off.',
        'Now walk your king out of the corner on the side away from the cut. The enemy rook starts checking from behind.',
        'Let the checks come: step down the board diagonally next to the pawn.',
        'When the king reaches the 5th rank, block the next check by putting your rook between: the bridge. The checks stop and the pawn promotes.'],
      tip: 'Rook to the 4th rank, king out, block the checks with the rook.' },
    { id: 'philidor', level: 'rook', title: 'Philidor defence', sub: 'Rook against rook and pawn: hold the draw', user: 'b', goal: 'draw', survive: 25, par: 25, keep: { R: 1 },
      fens: ['8/4k3/r7/4PK2/8/8/8/1R6 b - - 0 1', '8/3k4/1r6/3PK3/8/8/8/7R b - - 0 1', '4k3/8/7r/3KP3/8/8/8/R7 b - - 0 1'],
      steps: [
        'Keep your king in front of the pawn, on or next to the queening square.',
        'Put your rook on your 3rd rank (the 6th rank from White\'s side). It stops the white king from coming forward.',
        'Wait with the rook along that rank. Do not leave it while the pawn is still behind it.',
        'The moment the pawn steps onto that rank, it can no longer shelter the white king. Drop your rook to the far end of the board and give checks from behind.',
        'The white king has nowhere to hide from the checks: the position is a draw. Hold for 25 moves or win the pawn.'],
      tip: 'Rook on the 3rd rank until the pawn advances, then check from behind.' },
    { id: 'qvp', level: 'rook', title: 'Queen against pawn on the 7th', sub: 'Stop the pawn and win it', user: 'w', goal: 'win', par: 14, limit: 30, keep: { Q: 1 },
      fens: ['8/8/8/8/8/8/3pk3/K5Q1 w - - 0 1', '8/8/8/8/8/5Q2/1pk5/7K w - - 0 1', '8/8/8/Q7/8/8/4pk2/7K w - - 0 1'],
      steps: [
        'The pawn is one step from queening. Use checks (and attacks on the queening square) to keep it under control.',
        'Check from the side or diagonally so the enemy king has to step in front of its own pawn.',
        'When the king stands on the queening square, the pawn cannot move. That gives you a free move.',
        'Use the free move to bring your king one step closer. Then repeat: checks to force the king in front again, king step closer.',
        'When your king arrives, win the pawn (or mate). This works against centre and knight pawns; rook and bishop pawns can be a draw.'],
      tip: 'Force the king in front of the pawn, then bring your king one step.' },
  ];
  return { LEVELS, DRILLS, byId: (id) => DRILLS.find((d) => d.id === id) || null };
});
