// Bot legality / timing / score-convention tests.  Run: node test_bot.js
const Chess = require('./engine.js');
const Bot = require('./bot.js');
const Bots = require('./bots.js');
const AnaCore = require('./ana-core.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
const F = Chess.fromFEN;
const isLegal = (s, m) => !!m && Chess.legal(s).some((x) => x.from === m.from && x.to === m.to && x.promo === m.promo);
const stepMove = (s, m) => Chess.apply(s, Chess.legal(s).find((x) => x.from === m.from && x.to === m.to && x.promo === m.promo));

// deterministic PRNG so failures reproduce
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const randomPositions = (n, plies) => {
  const out = []; let s = Chess.newGame();
  while (out.length < n) {
    const mv = Chess.legal(s);
    if (!mv.length || s.half >= 100 || Chess.insufficient(s.board) || out.length * 0 + plies-- <= 0) { s = Chess.newGame(); plies = 10 + Math.floor(rnd() * 70); continue; }
    s = Chess.apply(s, mv[Math.floor(rnd() * mv.length)]); out.push(s);
  }
  return out;
};
const positions = randomPositions(24, 40);
positions.push(F('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), F('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'),
  F('8/P6k/8/8/8/8/8/K7 w - - 0 1'), F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'));

// ---- legality + time limits over all roster bots ----
let worst = 0;
for (const b of Bots) {
  let allLegal = true;
  for (const [i, s] of positions.entries()) {
    if (!Chess.legal(s).length) continue;
    const prof = Object.assign({}, b.profile, { time: Math.min(b.profile.time || 1e9, 120) });
    const t0 = Date.now();
    const m = Bot.choose(s, prof, { ply: i % 12, time: 120 });
    worst = Math.max(worst, Date.now() - t0);
    if (!isLegal(s, m)) { allLegal = false; console.log(' illegal from', b.name, Chess.toFEN(s), JSON.stringify(m)); }
  }
  ok(allLegal, `${b.name}: always legal`);
}
ok(worst < 700, `bots respect the time budget (worst ${worst}ms)`);
ok(Bot.choose(F('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), Bots[0].profile, {}) === null, 'no move when stalemated');
// forced single reply
ok(isLegal(F('7k/8/6K1/8/8/8/8/6R1 b - - 0 1'), Bot.choose(F('7k/8/6K1/8/8/8/8/6R1 b - - 0 1'), { depth: 3 }, {})), 'single reply legal');

// timing in analysis mode: iterative deepening stops near its limit
for (const t of [50, 300]) {
  const t0 = Date.now(); const r = Bot.evaluate(positions[5], { time: t, depth: 30, multipv: 3 }); const dt = Date.now() - t0;
  ok(dt < t + 250, `evaluate honours time ${t}ms (took ${dt})`);
  ok(isLegal(positions[5], r.move), 'evaluate returns a legal move'); ok(r.alts.every((a) => isLegal(positions[5], a.move)), 'multipv lines legal');
  ok(r.pv.length >= 1 && r.pv[0].from === r.move.from, 'pv starts with best move');
}
// every PV move must be playable in sequence
{ const r = Bot.evaluate(positions[2], { time: 400, depth: 8, multipv: 1, pvLen: 8 }); let s = positions[2], good = true;
  for (const m of r.pv) { if (!isLegal(s, m)) { good = false; break; } s = stepMove(s, m); } ok(good, 'PV is a legal sequence'); }

// ---- tactics ----
const mate1 = F('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
const m1 = Bot.choose(mate1, { depth: 1, sigma: 300, blunder: 0 }, {});
ok(m1 && m1.from === sq('a1') && m1.to === sq('a8'), 'even weak bots (no blunder) take mate in one');
const win = F('rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1');
const wm = Bot.choose(win, { time: 400, depth: 6, sigma: 0, blunder: 0 }, {}); ok(wm.from === sq('f3') && wm.to === sq('h4'), 'strong bot captures the hanging queen');
// promotes to a queen when it wins
const pr = Bot.choose(F('8/P6k/8/8/8/8/8/K7 w - - 0 1'), { time: 300, depth: 5, sigma: 0, blunder: 0 }, {}); ok(pr.promo === 'Q' || pr.promo === 'R', 'promotes to a major piece');

// ---- evaluation conventions (side-to-move view, centipawns) ----
const start = Chess.newGame();
ok(Math.abs(Bot.evalStatic(start)) < 60, 'start position about equal');
const wUp = F('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), bTurn = F('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1');
ok(Bot.evalStatic(wUp) > 600, 'white up a queen, white to move: large positive');
ok(Bot.evalStatic(bTurn) < -600, 'same position black to move: large negative (side-to-move view)');
ok(Math.abs(Bot.evalStatic(wUp) + Bot.evalStatic(bTurn)) < 1, 'eval negates with the side to move');
// mirrored positions score identically (colour symmetry)
const mirror = (fen) => { const [p, t, c, e] = fen.split(' '); return [p.split('/').reverse().map((r) => r.replace(/[a-zA-Z]/g, (ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()))).join('/'), t === 'w' ? 'b' : 'w', c === '-' ? '-' : c.split('').map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join(''), '-', 0, 1].join(' '); };
for (const s of positions.slice(0, 10)) { const f = Chess.toFEN(s); ok(Bot.evalStatic(s) === Bot.evalStatic(F(mirror(f))), 'colour-symmetric eval ' + f); }

// ---- mate scores ----
let r = Bot.evaluate(mate1, { time: 300, depth: 4 });
ok(r.mate === 1 && r.score > 98000, 'mate in 1 -> mate:+1, big positive score');
const mated = F('R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1'); r = Bot.evaluate(mated, { time: 100, depth: 3 });
ok(r.mate === 0 && r.score <= -98000 && r.move === null, 'checkmated side: mate 0, large negative');
r = Bot.evaluate(F('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), { time: 100 }); ok(r.score === 0 && r.mate === null && r.move === null, 'stalemate scores 0');
r = Bot.evaluate(F('8/8/4k3/8/8/3KB3/8/8 w - - 0 1'), { time: 100 }); ok(r.score === 0, 'insufficient material scores 0');
r = Bot.evaluate(F('4k3/8/8/8/8/8/8/R3K3 w - - 100 80'), { time: 100 }); ok(r.score === 0, 'fifty-move position scores 0');
// the side to move being mated in N shows negative mate distance, mover's view
r = Bot.evaluate(F('7k/8/5K2/8/8/8/8/6R1 w - - 0 1'), { time: 800, depth: 8 }); ok(r.mate === 2, 'KRK mate in 2 found with distance 2 (got ' + r.mate + ')');
// mate distance stays consistent for deeper searches (transposition-table mate scores are ply-corrected)
for (const d of [4, 6, 8]) { const x = Bot.evaluate(F('7k/8/5K2/8/8/8/8/6R1 w - - 0 1'), { time: 2000, depth: d }); ok(x.mate === 2, `mate-in-2 distance stable at depth cap ${d} (got ${x.mate})`); }
const mate3 = F('8/8/8/8/8/5K2/6Q1/7k w - - 0 1'); // Q+K vs K, trivial, but check sign and range
r = Bot.evaluate(mate3, { time: 1000, depth: 10 }); ok(r.mate > 0 && r.score > 0, 'winning side sees positive mate');
const black = F('7k/6q1/5k2/8/8/8/8/K7 b - - 0 1'); r = Bot.evaluate(black, { time: 800, depth: 8 }); ok(r.score > 0 && (r.mate == null || r.mate > 0), 'mover-view: black to move and winning is positive');

// ---- ana-core text conventions: always from White's view ----
ok(AnaCore.anaScore({ score: 35, mate: null }, 'w') === '+0.35', 'anaScore white +');
ok(AnaCore.anaScore({ score: 35, mate: null }, 'b') === '-0.35', 'anaScore flips for black to move');
ok(AnaCore.anaScore({ score: -120, mate: null }, 'w') === '-1.20', 'anaScore negative');
ok(AnaCore.anaScore({ score: 99000, mate: 3 }, 'w') === '+M3', 'anaScore mate for white');
ok(AnaCore.anaScore({ score: 99000, mate: 3 }, 'b') === '-M3', 'anaScore mate for black-to-move mover is -M from White view');
ok(AnaCore.anaScore({ score: -99000, mate: -2 }, 'b') === '+M2', 'black to move gets mated -> +M2 for White');

// ---- repetition awareness: a winning bot should avoid repeating when history shows the position is already seen ----
{ const s = F('7k/8/5K2/8/8/8/8/6R1 w - - 0 1'); const hist = [Bot.hash(s)[0]];
  const m = Bot.choose(s, { time: 300, depth: 6, sigma: 0, blunder: 0 }, { history: hist }); ok(isLegal(s, m), 'choose with history is legal'); }
// hash ignores un-capturable ep squares, honours capturable ones
ok(Bot.hash(F('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'))[0] === Bot.hash(F('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'))[0], 'hash: uncapturable ep ignored');
ok(Bot.hash(F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'))[0] !== Bot.hash(F('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'))[0], 'hash: capturable ep counts');

console.log(`bot: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
