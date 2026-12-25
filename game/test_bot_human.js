// Human-like bots: opening lines, what they overlook, no senseless gifts, and "Your match" (strength, level rule).  Run: node test_bot_human.js
const Chess = require('./engine.js'), Bot = require('./bot.js'), BOTS = require('./bots.js');
const { PERSONAS, MATCH, matchBot, botById } = require('./personas.js');
const R = require('./rating.js').core;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const F = Chess.fromFEN, sq = (n) => (8 - +n[1]) * 8 + n.charCodeAt(0) - 97, nm = (i) => String.fromCharCode(97 + (i & 7)) + (8 - (i >> 3));
const uci = (m) => nm(m.from) + nm(m.to) + (m.promo ? m.promo.toLowerCase() : '');
let seed = 1; const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
Math.random = rnd;
const ALL = BOTS.concat(PERSONAS), WEAK = ['sam', 'riya', 'cyrus', 'p-pip'];

// ---- openings and texts ----
for (const b of ALL) {
  for (const c of ['w', 'b']) {
    const lines = b.profile.book && b.profile.book[c]; ok(lines && lines.length, `${b.id}: opening lines for ${c}`);
    for (const l of lines || []) {
      let s = Chess.newGame(), mine = 0, good = true;
      for (const u of l.split(' ')) { const m = Chess.legal(s).find((x) => uci(x) === u); if (!m) { good = false; break; } if (s.turn === c) mine++; s = Chess.apply(s, m); }
      ok(good, `${b.id}: legal line ${l}`); ok(mine > 0, `${b.id}: the bot has a move in ${l}`);
    }
    if (b.profile.plan) ok(b.profile.plan[c].split(' ').every((u) => /^[a-h][1-8][a-h][1-8]$/.test(u)), `${b.id}: plan squares`);
  }
  for (const k of ['bio', 'opens', 'plus', 'minus']) ok(b[k] && b[k].length <= 110 && !/quiet|\breal|[→·✨—]/i.test(b[k]), `${b.id}: text ${k}`);
}

// ---- mistakes: hard moves are missed more often than easy ones, and never as a gift ----
const share = (fen, prof, bad, n = 150) => { const s = F(fen); let k = 0; for (let i = 0; i < n; i++) if (bad(uci(Bot.choose(s, prof, { ply: 40 })))) k++; return k / n; };
const prof = (id) => { const p = Object.assign({}, botById(id).profile, { time: undefined }); return p; };
// a free rook: next to the queen, or at the far end of a long diagonal
const near = '8/5ppk/7p/8/8/2r5/1Q3PPP/6K1 w - - 0 1', far = '6r1/7k/6pp/8/8/8/1Q3PPP/6K1 w - - 0 1'.replace('6r1/7k', '7r/6k1'.replace('6k1', '3k4'));
const nearSeen = share(near, prof('cyrus'), (m) => m === 'b2c3'), farSeen = share(far, prof('cyrus'), (m) => m === 'b2h8');
ok(nearSeen > 0.75, `a rook next to the queen is taken (${nearSeen})`); ok(farSeen < nearSeen, `a rook on the far corner is missed more often (${farSeen} against ${nearSeen})`);
// the same weakness gets smaller with strength
const s3 = ['sam', 'cyrus', 'sana'].map((id) => share(far, prof(id), (m) => m === 'b2h8'));
ok(s3[0] <= s3[1] + 0.05 && s3[1] <= s3[2] + 0.05, 'stronger bots miss it less: ' + s3.join(', '));
// calm board: no piece is put where a neighbour simply takes it
const CALM = ['r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R1BQ1RK1 w - - 0 9', 'r4rk1/pp2ppbp/2np1np1/q7/3NP3/2N1BP2/PPPQ2PP/2KR3R b - - 0 11'];
for (const id of WEAK) {
  const gift = (fen) => { const s = F(fen); return share(fen, prof(id), (u) => {
    const m = Chess.legal(s).find((x) => uci(x) === u), t = s.board[m.from][1]; if (t === 'P' || t === 'K' || s.board[m.to]) return false;
    const ns = Chess.apply(s, m); return !Chess.inCheck(ns) && Chess.see(ns.board, m.to, ns.turn) >= 200 && Chess.attackersOf(ns.board, m.to, ns.turn).some((a) => a.type === 'P');
  }, 60); };
  const g = CALM.map(gift); ok(g.every((x) => x === 0), `${id}: no piece put on a square a pawn attacks (${g})`);
}
// a bot that sees everything plays the plain engine move
{ const s = F('rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1'); ok(uci(Bot.choose(s, { depth: 3, sigma: 0, eyes: { see: 20 } }, { ply: 6 })) === 'f3h4', 'sharp eyes take the queen'); }
// time budget is kept by the iterative search
{ const t0 = Date.now(); Bot.choose(F(CALM[1]), botById('bilal').profile, { ply: 20, time: 200 }); ok(Date.now() - t0 < 900, 'bilal keeps a 200 ms budget'); }

// ---- "Your match" ----
ok(botById('match-740').elo === 740 && botById('match-740').id === 'match-740' && botById('match-740').match, 'match-740 is a bot of 740');
ok(botById('match-299') === null && botById('match-2101') === null && botById('match-') === null && botById('match-0740') === null, 'levels outside the range are refused');
ok(!ALL.some((b) => b.name.replace(/\s/g, ' ') === MATCH.name.replace(/\s/g, ' ')), 'name is not taken');
{ let prev = null, mono = true;
  for (let l = MATCH.min; l <= MATCH.max; l += 10) { const p = matchBot(l).profile; if (prev && (p.eyes.see < prev.eyes.see || p.depth < prev.depth)) mono = false; prev = p; if (l % 100 === 0) { const s = F(CALM[1]), m = Bot.choose(s, Object.assign({}, p, { time: Math.min(p.time || 1e9, 100), depth: Math.min(p.depth, 3) }), { ply: 20 }); ok(!!m && Chess.legal(s).some((x) => uci(x) === uci(m)), 'level ' + l + ' moves'); } }
  ok(mono, 'eyes and depth grow with the level'); }

const G = (st, res, elo, bot, extra) => R.apply(st, Object.assign({ gid: 'g' + st.n + '_' + st.pts.length, t: st.n + 1, bot: bot || 'match-' + elo, elo, color: 'w', plies: 40, result: res === 1 ? '1-0' : res === 0 ? '0-1' : '1/2-1/2' }, extra || {}));
const L = (st) => R.matchLevel(st).level;
{ const st = R.fresh(); ok(L(st) === 500, 'a new player starts at 500'); ok(/start easy/.test(R.matchWhy(R.matchLevel(st))), 'and is told so');
  G(st, 1, 500); ok(L(st) === 560, 'first win: one step of 60 (' + L(st) + ')'); ok(/^Up from 500 last time, because you won your last game\.$/.test(R.matchWhy(R.matchLevel(st))), R.matchWhy(R.matchLevel(st)));
  G(st, 0, 560); const b = L(st); ok(b < 560 && b >= 480, 'one loss after it: a small step back (' + b + ')'); ok(/^Down from 560/.test(R.matchWhy(R.matchLevel(st))), 'says down');
  const a = L(st); G(st, 1, a, null, { unrated: 'takeback used' }); G(st, 1, a, null, { unrated: 'hint used' }); ok(L(st) === a, 'unrated wins do not move it'); }
{ const st = R.fresh(); let u = [1, 0, 1, 0, 1, 0, 0, 1, 1, 0]; u.forEach((x) => G(st, x, L(st))); const a = L(st); G(st, 1, a); ok(L(st) - a <= 40 && L(st) > a, 'settled: a win is a small step (' + (L(st) - a) + ')'); G(st, 0, L(st)); const c = L(st); for (let i = 0; i < 3; i++) G(st, 0, L(st)); ok(c - L(st) <= 100, 'three losses in a row: ' + (c - L(st))); }
{ const st = R.fresh(); for (let i = 0; i < 30; i++) G(st, 0, L(st)); ok(L(st) === 300, 'never below 300'); for (let i = 0; i < 200; i++) G(st, 1, L(st)); ok(L(st) === 2100, 'never above 2100'); }
{ const st = R.fresh(); for (let i = 0; i < 60; i++) G(st, 1, 300, 'sam'); ok(L(st) < 1000, 'beating the easiest bot again and again does not push it far (' + L(st) + ')'); }
{ const st = R.fresh(); G(st, 1, 700, 'cyrus'); ok(/^Set from your one rated game/.test(R.matchWhy(R.matchLevel(st))), 'first time after other bots'); }
{ // a player of fixed strength 900: the level settles near it, the score near half, the rating does not inflate
  let lv = 0, sc = 0, rt = 0, n = 0; const N = 60;
  for (let k = 0; k < N; k++) { const st = R.fresh(); for (let g = 0; g < 150; g++) { const l = L(st), r = rnd() < R.expected(900, l) ? 1 : 0; if (g >= 30) { lv += l; sc += r; n++; } G(st, r, l); } rt += st.r / N; }
  ok(Math.abs(lv / n - 900) < 40, 'level near 900: ' + (lv / n).toFixed(0)); ok(Math.abs(sc / n - 0.5) < 0.04, 'score near half: ' + (sc / n).toFixed(3)); ok(Math.abs(rt - 900) < 40, 'own rating near 900 after 150 games: ' + rt.toFixed(0)); }
{ const h = R.fromHistory([{ id: 'a', mode: 'bot', bot: 'match-740', result: '1-0', color: 'w', moves: 40, date: 1, pgn: '' }], BOTS); ok(h.length === 1 && h[0].elo === 740, 'a saved game counts at the strength it was played at'); }

// ---- the other game modes have their own search and their own numbers
for (const b of BOTS.concat(PERSONAS)) { const p = b.profile, m = p.modes; ok(!p.eyes || (m && Number.isInteger(m.depth) && m.sigma >= 0 && m.blunder >= 0), b.id + ': has numbers for the other game modes'); }
{ let last = 0, bl = 1; for (let l = MATCH.min; l <= MATCH.max; l += 10) { const m = matchBot(l).profile.modes; if (!(m && Number.isInteger(m.depth) && m.depth >= last && m.blunder <= bl)) ok(false, 'Your match ' + l + ' in the other modes'); last = m.depth; bl = m.blunder; } ok(last === 9 && bl === 0, 'Your match gets stronger with its level in the other modes'); }
{ const V = require('./variants.js'); require('./variant-bot.js'); for (const v of ['koth', 'zh', 'fog']) for (const l of [500, 1250, 1430]) { const s = V.start(v), m = Bot.choose(s, matchBot(l).profile, { ply: 0, time: 150 }); ok(m && Chess.legal(s).some((x) => x.from === m.from && x.to === m.to), `match-${l} moves in ${v}`); } }
{ const h = [{ id: 'k', mode: 'bot', bot: 'match-500', variant: 'koth', result: '1-0', color: 'w', moves: 40, date: 1, unrated: 'King of the hill game', pgn: '' }]; ok(R.fromHistory(h, BOTS).length === 0, 'mode games are not counted from the history'); const st = R.fresh(), a = R.matchLevel(st).level; R.apply(st, { gid: 'k', t: 1, bot: 'match-500', elo: 500, color: 'w', plies: 40, result: '1-0', unrated: 'King of the hill game' }); ok(R.matchLevel(st).level === a, 'an unrated mode game leaves the strength of Your match alone'); }

console.log(`bot human: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
