#!/usr/bin/env node
/* Builds game/puzzles-data.json from the Lichess puzzle database.
 * Data: https://database.lichess.org/#puzzles  (lichess_db_puzzle.csv.zst), released under CC0 (public domain).
 *
 * Usage (decompress first; the CSV is treated as untrusted data and only parsed, never executed):
 *   zstd -dc lichess_db_puzzle.csv.zst | node scripts/build-puzzles.js [flags]      (stdin)
 *   node scripts/build-puzzles.js --csv puzzles.csv [flags]
 * A truncated .zst stream is fine: the prefix is a random-ish sample of the database.
 * Flags:
 *   --count N        target number of puzzles (default 2000)
 *   --seed N         RNG seed (default 1); same input + flags + seed => identical output
 *   --min-rating N / --max-rating N   rating range (default 400 / 2400); split into --buckets (default 10) equal buckets
 *   --min-pop N      min Popularity (default 90);  --min-plays N  min NbPlays (default 500)
 *   --max-bytes N    size budget for the JSON (default 600000); trims the lowest-value themes then puzzles to fit
 *   --out FILE       output (default ../puzzles-data.json)
 * Conversion: Lichess FEN is BEFORE the opponent's first move. We apply Moves[0] with the repo engine, store the
 * resulting FEN (solver to move), moves = rest (solver at even index), lastMove = Moves[0]. Every puzzle is verified
 * with the repo engine (legal start, all moves legal, 'mate' puzzles end in checkmate); failures are dropped.
 */
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline');
const Chess = require('../engine.js');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const COUNT = +opt('count', 2000), SEED = +opt('seed', 1), LO = +opt('min-rating', 400), HI = +opt('max-rating', 2400);
const NB = +opt('buckets', 10), MINPOP = +opt('min-pop', 90), MINPLAYS = +opt('min-plays', 500), MAXB = +opt('max-bytes', 600000);
const OUT = path.resolve(opt('out', path.join(__dirname, '..', 'puzzles-data.json')));
const CSV = opt('csv', null);

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(SEED);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// themes we try to cover evenly (display label in LABEL, first match wins for the label, rarer/more specific first)
const LABEL = [['mateIn1', 'Mate in 1'], ['mateIn2', 'Mate in 2'], ['mateIn3', 'Mate in 3'], ['mateIn4', 'Mate in 4'], ['mateIn5', 'Mate in 5'],
  ['smotheredMate', 'Smothered mate'], ['backRankMate', 'Back-rank mate'], ['anastasiaMate', 'Anastasia mate'], ['arabianMate', 'Arabian mate'],
  ['bodenMate', "Boden's mate"], ['doubleBishopMate', 'Double bishop mate'], ['hookMate', 'Hook mate'], ['dovetailMate', 'Dovetail mate'],
  ['fork', 'Fork'], ['pin', 'Pin'], ['skewer', 'Skewer'], ['discoveredAttack', 'Discovered attack'], ['doubleCheck', 'Double check'],
  ['hangingPiece', 'Hanging piece'], ['trappedPiece', 'Trapped piece'], ['deflection', 'Deflection'], ['attraction', 'Attraction'],
  ['interference', 'Interference'], ['clearance', 'Clearance'], ['xRayAttack', 'X-ray attack'], ['zugzwang', 'Zugzwang'],
  ['quietMove', 'Quiet move'], ['sacrifice', 'Sacrifice'], ['capturingDefender', 'Capture the defender'], ['exposedKing', 'Exposed king'],
  ['attackingF2F7', 'Attack on f2/f7'], ['kingsideAttack', 'Kingside attack'], ['queensideAttack', 'Queenside attack'],
  ['promotion', 'Promotion'], ['advancedPawn', 'Advanced pawn'], ['enPassant', 'En passant'], ['castling', 'Castling'],
  ['defensiveMove', 'Defensive move'], ['intermezzo', 'Intermezzo'],
  ['endgame', 'Endgame'], ['opening', 'Opening'], ['middlegame', 'Middlegame'], ['crushing', 'Win material'], ['advantage', 'Win material']];
// relative share per theme (default 0.5): core tactics get more puzzles than niche ones
const WEIGHT = { mateIn1: 3, mateIn2: 3, mateIn3: 2, mateIn4: 0.4, mateIn5: 0.25, fork: 3, pin: 3, skewer: 2.5, discoveredAttack: 2.5, backRankMate: 2, smotheredMate: 1.5,
  hangingPiece: 2.5, trappedPiece: 2, deflection: 2, attraction: 2, sacrifice: 2.5, endgame: 2.5, opening: 1.5, middlegame: 2.5, doubleCheck: 1, quietMove: 1, promotion: 1, capturingDefender: 1, zugzwang: 0.3, enPassant: 0.3, castling: 0.3, intermezzo: 0.6, attackingF2F7: 0.3 };
const COVER = LABEL.map((x) => x[0]).filter((t) => !['crushing', 'advantage'].includes(t));
// noise themes dropped from the stored array (derivable or uninformative) to save space
const DROP = new Set(['short', 'long', 'veryLong', 'oneMove', 'master', 'masterVsMaster', 'superGM', 'crushing', 'advantage', 'equality']);

const lo = LO, w = (HI - LO) / NB;
const bucketOf = (r) => Math.min(NB - 1, Math.floor((r - lo) / w));
const CAP = 12000; // reservoir size per bucket
const res = Array.from({ length: NB }, () => []), seen = new Array(NB).fill(0);
let total = 0, kept = 0;

function consider(row) {
  const [id, fen, moves, rating, , pop, plays, themes] = row;
  const r = +rating;
  if (!(r >= LO && r < HI) && r !== HI) return;
  if (+pop < MINPOP || +plays < MINPLAYS) return;
  const b = bucketOf(r); kept++;
  const item = { id, fen, moves: moves.split(' '), rating: r, themes: themes.split(' ') };
  const n = ++seen[b];
  if (res[b].length < CAP) res[b].push(item); else { const j = Math.floor(rand() * n); if (j < CAP) res[b][j] = item; }
}

function convert(c) {
  let s; try { s = Chess.fromFEN(c.fen); } catch (e) { return null; }
  const m0 = c.moves[0];
  const uci = (m) => 'abcdefgh'[m.from & 7] + (8 - (m.from >> 3)) + 'abcdefgh'[m.to & 7] + (8 - (m.to >> 3)) + (m.promo ? m.promo.toLowerCase() : '');
  const opp = Chess.legal(s).find((m) => uci(m) === m0);
  if (!opp) return null;
  s = Chess.apply(s, opp);
  const rest = c.moves.slice(1);
  if (!rest.length || rest.length % 2 === 0) return null; // solver must move last
  const start = s;
  const fen = Chess.toFEN(s, 1);
  const mate = c.themes.includes('mate');
  for (let i = 0; i < rest.length; i++) {
    const m = Chess.legal(s).find((x) => uci(x) === rest[i]);
    if (!m) return null;
    s = Chess.apply(s, m);
    const st = Chess.status(s);
    if (mate && i === rest.length - 1) { if (st !== 'checkmate') return null; }
    else if (st === 'checkmate' || st === 'stalemate') return null;
  }
  void start;
  const mn = /^Mate in (\d)$/.exec((LABEL.find(([k]) => c.themes.includes(k)) || [])[1] || '');
  if (mn && +mn[1] !== (rest.length + 1) / 2) return null; // keep 'Mate in N' labels consistent with line length
  let theme = 'Tactic';
  for (const [k, v] of LABEL) if (c.themes.includes(k)) { theme = v; break; }
  return { id: c.id, theme, goal: mate ? 'mate' : 'win', rating: c.rating, themes: c.themes.filter((t) => !DROP.has(t)), fen, lastMove: m0, moves: rest };
}

function select() {
  const out = [], per = Math.round(COUNT / NB);
  let dropped = 0;
  const cnt = {}; // global theme coverage
  for (let b = 0; b < NB; b++) {
    const pool = shuffle(res[b].slice()), byTheme = {};
    pool.forEach((c, i) => c.themes.forEach((t) => { if (COVER.includes(t)) (byTheme[t] = byTheme[t] || []).push(i); }));
    const used = new Uint8Array(pool.length), ptr = {};
    const got = [];
    const take = (i) => { used[i] = 1; const o = convert(pool[i]); if (!o) { dropped++; return false; } got.push(o); o.themes.forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; }); return true; };
    let guard = 0;
    while (got.length < per && guard++ < per * 50) {
      // pick the least-covered theme (globally, ties random) that still has candidates in this bucket
      let best = null, bc = Infinity;
      for (const t of COVER) {
        const list = byTheme[t]; if (!list) continue;
        let p = ptr[t] || 0; while (p < list.length && used[list[p]]) p++; ptr[t] = p;
        if (p >= list.length) continue;
        const c = (cnt[t] || 0) / (WEIGHT[t] || 0.5) + rand() * 0.5;
        if (c < bc) { bc = c; best = t; }
      }
      if (!best) break;
      take(byTheme[best][ptr[best]]);
    }
    for (let i = 0; got.length < per && i < pool.length; i++) if (!used[i]) take(i);
    out.push(...got);
  }
  return { out, dropped };
}

function finish() {
  let { out, dropped } = select();
  const dedupe = new Set(); out = out.filter((p) => !dedupe.has(p.fen) && dedupe.add(p.fen));
  out.sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : 1));
  const ser = (o) => '{"version":2,"source":"lichess-puzzle-db-cc0","puzzles":[\n' + o.map((p) => JSON.stringify(p)).join(',\n') + '\n]}\n';
  let json = ser(out);
  while (Buffer.byteLength(json) > MAXB && out.length > 100) { // over budget: strip theme tags from the longest puzzles first
    const idx = out.map((p, i) => [JSON.stringify(p).length, i]).sort((a, b) => b[0] - a[0]).slice(0, 50);
    idx.sort((a, b) => b[1] - a[1]).forEach(([, i]) => { dropped++; out.splice(i, 1); });
    json = ser(out);
  }
  fs.writeFileSync(OUT, json);
  const by = (f) => out.reduce((m, p) => { [].concat(f(p)).forEach((k) => { m[k] = (m[k] || 0) + 1; }); return m; }, {});
  console.error(`rows read ${total}, passed filters ${kept}, written ${out.length}, dropped (invalid/over budget) ${dropped}, ${Buffer.byteLength(json)} bytes -> ${OUT}`);
  console.error('rating buckets', JSON.stringify(by((p) => bucketOf(p.rating) * w + lo)));
  console.error('labels', JSON.stringify(by((p) => p.theme)));
  console.error('themes', JSON.stringify(by((p) => p.themes)));
}

const rl = readline.createInterface({ input: CSV ? fs.createReadStream(CSV) : process.stdin, crlfDelay: Infinity });
let header = true;
rl.on('line', (line) => {
  if (header) { header = false; return; }
  total++;
  const row = line.split(','); // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  if (row.length < 8) return;
  consider(row);
});
rl.on('close', finish);
