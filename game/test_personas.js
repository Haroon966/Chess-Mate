// Personality bots: roster sanity, styles really change play, classic bots unchanged, gambit book, timing.  Run: node test_personas.js
const Chess = require('./engine.js');
const Bot = require('./bot.js');
const BOTS = require('./bots.js');
const { PERSONAS, GAMBITS, botById } = require('./personas.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };
const F = Chess.fromFEN;
const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
const uci = (m) => m ? 'abcdefgh'[m.from & 7] + (8 - (m.from >> 3)) + 'abcdefgh'[m.to & 7] + (8 - (m.to >> 3)) + (m.promo ? m.promo.toLowerCase() : '') : null;
const play = (s, u) => { const m = Chess.legal(s).find((x) => x.from === sq(u.slice(0, 2)) && x.to === sq(u.slice(2, 4))); if (!m) throw new Error('illegal ' + u); return Chess.apply(s, m); };
const line = (str) => str.split(' ').reduce(play, Chess.newGame());
const isLegal = (s, m) => !!m && Chess.legal(s).some((x) => x.from === m.from && x.to === m.to && x.promo === m.promo);
const realRandom = Math.random;
let seed = 1; const seeded = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

// ---- roster ----
ok(PERSONAS.length >= 6, 'at least 6 personas');
const ids = new Set(BOTS.map((b) => b.id));
for (const p of PERSONAS) {
  ok(!ids.has(p.id), p.id + ': id distinct from classic bots'); ids.add(p.id);
  ok(!BOTS.some((b) => b.name === p.name || b.avatar === p.avatar), p.id + ': name/avatar distinct');
  ok(p.elo >= 500 && p.elo <= 1900 && p.avatar && p.color && p.bio && p.style && p.tag, p.id + ': fields');
  ok(['start', 'win', 'lose', 'draw'].every((k) => typeof p.lines[k] === 'string' && p.lines[k]), p.id + ': lines');
  ok(p.profile && p.profile.depth >= 1 && p.profile.style && typeof p.profile.style === 'object', p.id + ': profile.style');
  ok(botById(p.id) === p, p.id + ': botById');
}
ok(botById('sana') === BOTS.find((b) => b.id === 'sana'), 'botById finds classic bots');
ok(botById('nope') === null && botById(null) === null, 'botById unknown -> null');
const styles = new Set(PERSONAS.map((p) => p.style));
['attacker', 'defender', 'gambiteer', 'trader', 'pusher', 'trickster'].forEach((s) => ok(styles.has(s), 'style present: ' + s));
const P = (style) => PERSONAS.find((p) => p.style === style);

// ---- profiles without eyes and style play exactly as before those were added: values recorded then (seeded Math.random) ----
const PLAIN = [['sam', 1, false, 260, 0.30], ['riya', 1, false, 160, 0.16], ['cyrus', 1, true, 110, 0.08], ['chloe', 2, true, 75, 0.04], ['tariq', 2, true, 45, 0.02], ['sana', 3, true, 30, 0.01], ['nadia', 4, true, 16, 0]]
  .map(([id, depth, quiesce, sigma, blunder]) => ({ id, profile: { depth, quiesce, sigma, blunder } }));
const FENS = ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R b KQ - 0 8',
  '8/5pk1/6p1/3P4/2K5/8/5PPP/8 w - - 0 40',
  '6k1/5ppp/8/8/8/8/1r3PPP/3R2K1 b - - 0 30'];
const BASE = {"evals":[0,0,105,290,339,5],"moves":{"sam":["62-45","51-35","52-16","27-34","34-35","15-31"],"riya":["52-36","57-40","45-21","18-35","27-19","14-22"],"cyrus":["52-36","59-52","27-20","3-4","27-19","15-23"],"chloe":["52-36","59-52","27-20","3-17","27-19","15-23"],"tariq":["52-36","59-52","27-20","3-17","27-19","15-23"],"sana":["52-36","61-25","52-16","3-10","27-19","6-5"],"nadia":["57-42","61-34","52-16","0-1","27-19","13-29"]},"best":["57-42:50","57-42:40","52-16:205","3-10:300","27-19:330","13-29:25"]};
Math.random = seeded;
ok(JSON.stringify(FENS.map((f) => Bot.evalStatic(F(f)))) === JSON.stringify(BASE.evals), 'static eval unchanged');
for (const b of PLAIN) {
  seed = 7;
  const got = FENS.map((f, i) => { const m = Bot.choose(F(f), b.profile, { ply: 10 + i }); return m && (m.from + '-' + m.to + (m.promo || '')); });
  ok(JSON.stringify(got) === JSON.stringify(BASE.moves[b.id]), b.id + ': choose() unchanged (' + got.join(',') + ')');
}
const best = FENS.map((f) => { const r = Bot.evaluate(F(f), { depth: 3, time: 1e9 }); return r.move.from + '-' + r.move.to + ':' + r.score; });
ok(JSON.stringify(best) === JSON.stringify(BASE.best), 'evaluate() unchanged');
Math.random = realRandom;

// ---- each style changes the evaluation ----
const st = (style, fen) => Bot.styleTerm(F(fen).board, F(fen).turn, P(style).profile.style);
// attacker: pieces aimed at the king, pawns storming it
const atkNear = 'r4rk1/ppp2ppp/8/6N1/3B3Q/8/PPP2PPP/4R1K1 w - - 0 1', atkFar = 'r4rk1/ppp2ppp/8/8/8/2N5/PPPB1PPP/Q3R1K1 w - - 0 1';
ok(st('attacker', atkNear) > st('attacker', atkFar) + 30, 'attacker likes pieces near the enemy king');
ok(Bot.styleTerm(F(atkNear).board, 'w', {}) === 0, 'empty style adds nothing');
// defender: pawn shield intact vs pushed
const shieldOk = 'r2q2k1/5ppp/8/8/8/8/5PPP/R2Q2K1 w - - 0 1', shieldGone = 'r2q2k1/5ppp/8/8/5PPP/8/8/R2Q2K1 w - - 0 1';
ok(st('defender', shieldOk) > st('defender', shieldGone) + 20, 'defender values its pawn shield');
// pusher: advanced pawns
ok(st('pusher', shieldGone) > st('pusher', shieldOk) + 20, 'pusher likes advanced pawns');
// trader: fewer pieces when level
const full = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', traded = 'r1b1k2r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/R1B1K2R w KQkq - 0 1';
ok(st('trader', traded) > st('trader', full) + 50, 'trader likes simplified positions');
// gambiteer: development in the opening, pawns worth less
ok(st('gambiteer', 'rnbqkbnr/pppppppp/8/8/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1'.replace('RNBQK2R', 'R1BQK2R')) > st('gambiteer', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), 'gambiteer likes development');
ok(st('gambiteer', 'rnbqkbnr/ppp2ppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') < 200 * 1, 'gambiteer: a pawn up counts for less than 100 each');

// ---- each style changes move choice vs no style (same profile minus style/book, noise off) ----
const noStyle = (p) => { const q = Object.assign({}, p.profile, { sigma: 1, blunder: 0, time: undefined }); delete q.style; delete q.book; delete q.eyes; return q; };
const withStyle = (p) => Object.assign({}, p.profile, { sigma: 1, blunder: 0, time: undefined, eyes: undefined }); // eyes off: only the style differs
function differs(style, fens, depth) {
  const p = P(style); let diff = 0;
  for (const f of fens) {
    const a = withStyle(p), b = noStyle(p); if (depth) { a.depth = depth; b.depth = depth; }
    seed = 3; Math.random = seeded; const ma = uci(Bot.choose(F(f), a, { ply: 20 }));
    seed = 3; const mb = uci(Bot.choose(F(f), b, { ply: 20 })); Math.random = realRandom;
    if (ma !== mb) diff++;
  }
  return diff;
}
const MID = ['r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R w KQ - 0 8', 'r2q1rk1/pp1nbppp/2p1pn2/3p4/2PP4/2N1PN2/PPQ2PPP/R1B1KB1R w KQ - 0 9',
  'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'rnbq1rk1/ppp1bppp/4pn2/3p4/2PP4/5NP1/PP2PPBP/RNBQ1RK1 b - - 0 6',
  'r1bqr1k1/pp3pbp/2np1np1/2p5/4P3/2NP1N1P/PPP1BPP1/R1BQR1K1 w - - 0 10', 'r1bqr1k1/ppp2ppp/2n2n2/3p4/3P4/2N2N2/PPP1BPPP/R2QR1K1 w - - 0 10', '2r2rk1/pp1q1ppp/2n1pn2/3p4/3P4/P1NBPN2/1P3PPP/2RQ1RK1 w - - 0 14'];
for (const s of ['attacker', 'defender', 'trader', 'pusher', 'gambiteer']) {
  const d = differs(s, MID, 2); ok(d >= 1, `${s}: changes move choice (${d}/${MID.length} positions differ)`);
}
// trickster: compare root choice with/without trap among near-equal moves
{ const p = P('trickster'); const d = differs('trickster', MID, 2); ok(d >= 1, `trickster: changes move choice (${d}/${MID.length} positions differ)`); }

// ---- gambiteer opening book ----
const G = P('gambiteer');
for (let i = 0; i < 8; i++) ok(uci(Bot.choose(Chess.newGame(), G.profile, { ply: 0 })) === 'e2e4', 'gambiteer opens 1.e4');
{ const seen = new Set(); for (let i = 0; i < 30; i++) seen.add(uci(Bot.choose(line('e2e4 e7e5'), G.profile, { ply: 2 }))); ok([...seen].every((m) => ['f2f4', 'd2d4', 'g1f3'].includes(m)) && seen.has('f2f4'), 'gambiteer after 1.e4 e5: f4/d4/Nf3 (' + [...seen] + ')'); }
ok(uci(Bot.choose(line('e2e4 e7e5 f2f4 e5f4'), G.profile, { ply: 4 })) === 'g1f3', 'King\'s Gambit Accepted: 3.Nf3');
ok(uci(Bot.choose(line('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5'), G.profile, { ply: 6 })) === 'b2b4', 'Evans Gambit 4.b4');
ok(uci(Bot.choose(line('e2e4 c7c5 d2d4 c5d4'), G.profile, { ply: 4 })) === 'c2c3', 'Smith-Morra 3.c3');
ok(uci(Bot.choose(line('d2d4 g8f6 c2c4'), G.profile, { ply: 3 })) !== null && ['e7e5', 'c7c5'].includes(uci(Bot.choose(line('d2d4 g8f6 c2c4'), G.profile, { ply: 3 }))), 'Black: Budapest or Benko');
ok(uci(Bot.choose(line('d2d4 g8f6 c2c4 e7e5 d4e5'), G.profile, { ply: 5 })) === 'f6g4', 'Budapest 3...Ng4');
ok(uci(Bot.choose(line('f2f4 e7e5'.split(' ')[0]), G.profile, { ply: 1 })) === 'e7e5', 'From\'s Gambit 1...e5');
// every book line is legal from the start
for (const c of ['w', 'b']) for (const l of GAMBITS[c]) { let good = true; try { line(l); } catch (e) { good = false; } ok(good, 'book line legal: ' + l); }
// out of book: falls back to search, legal
{ const s = line('a2a3 h7h6'); ok(isLegal(s, Bot.choose(s, G.profile, { ply: 2 })), 'out of book: legal search move'); }
// classic profiles never use a book
ok(Bot.bookMove(Chess.newGame(), undefined) === null, 'no book -> null');

// ---- legality + timing for every persona ----
let worst = 0, worstId = '';
for (const p of PERSONAS) {
  let allLegal = true;
  for (const [i, f] of [...FENS, ...MID].entries()) {
    const s = F(f); if (!Chess.legal(s).length) continue;
    const t0 = Date.now(); const m = Bot.choose(s, p.profile, { ply: 10 + i, time: 1500 }); const dt = Date.now() - t0;
    if (dt > worst) { worst = dt; worstId = p.id; }
    if (!isLegal(s, m)) allLegal = false;
  }
  ok(allLegal, p.id + ': always legal');
}
ok(worst < 2500, `persona choose() time reasonable (worst ${worst}ms, ${worstId})`);
// with a tight clock budget the time-limited persona stays near it
{ const t0 = Date.now(); Bot.choose(F(MID[4]), P('trickster').profile, { ply: 20, time: 150 }); const dt = Date.now() - t0; ok(dt < 900, `trickster honours a 150ms budget (took ${dt})`); }

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
