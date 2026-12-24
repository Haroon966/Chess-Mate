// mistakes-core.js: pure helpers for the "My Mistakes" trainer (mistakes.html). Browser global MistakesCore, require() in node.
// - collect(): AnalysisStore entries (Contract A, entry.mist[]) + the missed-tactics list (ReviewCore.TACTICS_KEY) -> one
//   de-duplicated list of trainable items (key = first 4 FEN fields + '|' + best UCI). Invalid FEN / illegal best move -> skipped.
// - Leitner spaced repetition: boxes 1..5, due after 0/1/3/7/21 days; right first try -> box+1, otherwise box 1; box 5 = learned.
// - session(): up to 10 due items, weakest box first, newest game first among equals.
(function (root) {
  'use strict';
  const DAY = 86400000, INTERVALS = [0, 1, 3, 7, 21], MAX_BOX = 5, SESSION = 10;
  const KINDS = ['blunder', 'mistake', 'miss', 'inacc'];
  const KIND_LABEL = { blunder: 'Blunder', mistake: 'Mistake', miss: 'Miss', inacc: 'Inaccuracy' };
  const KIND_ART = { blunder: 'blunder', mistake: 'mistake', miss: 'miss', inacc: 'inaccuracy' }; // icons/moves/<art>.png
  const PHASES = ['opening', 'middlegame', 'endgame'];
  const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const uciOf = (m) => (m ? sqName(m.from) + sqName(m.to) + (m.promo ? String(m.promo).toLowerCase() : '') : '');
  const fenKey = (f) => String(f || '').trim().split(/\s+/).slice(0, 4).join(' ');
  const keyOf = (fen, bestUci) => fenKey(fen) + '|' + String(bestUci || '').toLowerCase();
  const bareSan = (s) => String(s || '').replace(/[+#!?]+$/g, '').replace(/0/g, 'O');
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (t, n) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() + n); return d.getTime(); };

  // rough game phase from a FEN (used when an entry has none): move <= 10 opening, little non-pawn material endgame
  function phaseOf(fen) {
    const p = String(fen || '').split(/\s+/), board = p[0] || '', fm = parseInt(p[5], 10) || 1;
    const VAL = { q: 9, r: 5, b: 3, n: 3 }; let mat = 0, queens = 0;
    for (const ch of board.toLowerCase()) { if (VAL[ch]) mat += VAL[ch]; if (ch === 'q') queens++; }
    if (mat <= 26 || (queens === 0 && mat <= 32)) return 'endgame';
    return fm <= 10 ? 'opening' : 'middlegame';
  }

  // resolve a raw item against the rules: legal position, legal best move -> item with fen/bestUci/best/played filled, else null
  function validate(it, Chess, PGN) {
    if (!it || typeof it.fen !== 'string' || !Chess) return null;
    let st;
    try { st = Chess.fromFEN(it.fen); } catch (e) { return null; }
    if (!st || !Array.isArray(st.board) || st.board.indexOf('wK') < 0 || st.board.indexOf('bK') < 0) return null;
    let list;
    try { list = Chess.legal(st); } catch (e) { return null; }
    if (!list || !list.length) return null;
    const byUci = (u) => (u && UCI_RE.test(u) ? list.find((m) => uciOf(m) === u) || (u.length === 4 ? list.find((m) => uciOf(m) === u + 'q') : null) : null);
    const bySan = (s) => { if (!s || !PGN || !PGN.parseSAN) return null; try { return PGN.parseSAN(st, String(s)) || null; } catch (e) { return null; } };
    const sanOf = (m) => { if (!m) return ''; try { return PGN && PGN.sanFull ? PGN.sanFull(m, st) : uciOf(m); } catch (e) { return uciOf(m); } };
    const bm = byUci(String(it.bestUci || '').toLowerCase()) || bySan(it.best);
    if (!bm) return null;
    const pm = byUci(String(it.playedUci || '').toLowerCase()) || bySan(it.played);
    if (pm && uciOf(pm) === uciOf(bm)) return null; // nothing to improve on
    const alts = (Array.isArray(it.alts) ? it.alts : []).map((u) => byUci(String(u || '').toLowerCase())).filter((m) => m && uciOf(m) !== uciOf(bm) && (!pm || uciOf(m) !== uciOf(pm))).map(uciOf);
    const bestUci = uciOf(bm);
    return Object.assign({}, it, {
      key: keyOf(it.fen, bestUci), fen: String(it.fen).trim(), turn: st.turn, bestUci, best: sanOf(bm),
      playedUci: pm ? uciOf(pm) : '', played: pm ? sanOf(pm) : String(it.played || ''), alts,
      kind: KINDS.includes(it.kind) ? it.kind : 'miss', phase: PHASES.includes(it.phase) ? it.phase : phaseOf(it.fen),
    });
  }

  // AnalysisStore entries -> raw items (only the player's side when the entry knows it)
  function fromAnalysis(entries) {
    const out = [];
    (Array.isArray(entries) ? entries : []).forEach((e) => {
      if (!e || !Array.isArray(e.mist)) return;
      e.mist.forEach((m) => {
        if (!m || (e.you && m.side && m.side !== e.you)) return;
        out.push({ fen: m.fen, bestUci: m.bestUci, best: m.best, played: m.played, kind: m.kind, loss: typeof m.loss === 'number' ? m.loss : null, phase: m.phase, ply: m.i, cause: m.cause || null,
          alts: m.alts, gid: e.gid || null, date: e.date || e.t || 0, opp: e.opp || '', src: e.src || '', from: 'analysis' });
      });
    });
    return out;
  }
  // missed-tactics list ({fen, best:uci, played:uci, cp, ts, gameId}) -> raw items. games(id) -> {date, opp} | null (optional)
  function fromTactics(list, games) {
    return (Array.isArray(list) ? list : []).filter((x) => x && typeof x.fen === 'string').map((x) => {
      const g = (x.gameId && typeof games === 'function' && games(x.gameId)) || null;
      return { fen: x.fen, bestUci: x.best, playedUci: x.played, kind: 'miss', cp: x.cp, gid: x.gameId || null, date: (g && g.date) || x.ts || 0, opp: (g && g.opp) || '', src: (g && g.src) || '', from: 'tactics' };
    });
  }
  // validate + de-duplicate by fen+best; analysis items win over tactic items (richer); newest date kept
  function collect(analysisEntries, tacticsList, opts) {
    opts = opts || {};
    const raw = fromAnalysis(analysisEntries).concat(fromTactics(tacticsList, opts.games));
    const seen = new Map();
    for (const r of raw) {
      const it = validate(r, opts.Chess, opts.PGN); if (!it) continue;
      const prev = seen.get(it.key);
      if (!prev) { seen.set(it.key, it); continue; }
      const keep = prev.from === 'analysis' || it.from !== 'analysis' ? prev : it, other = keep === prev ? it : prev;
      const merged = Object.assign({}, keep);
      if (!merged.gid && other.gid) merged.gid = other.gid;
      if (!merged.opp && other.opp) merged.opp = other.opp;
      merged.date = Math.max(keep.date || 0, other.date || 0);
      seen.set(it.key, merged);
    }
    return [...seen.values()].sort((a, b) => (b.date || 0) - (a.date || 0));
  }

  // a move (UCI + SAN in this position) solves the item: the best move, any move with the same SAN, or a listed equal alternative
  function isCorrect(item, uci, san) {
    if (!item) return false;
    uci = String(uci || '').toLowerCase();
    if (uci && uci === item.bestUci) return true;
    if (san && bareSan(san) === bareSan(item.best)) return true;
    return !!(uci && Array.isArray(item.alts) && item.alts.includes(uci));
  }

  // ---------- Leitner spaced repetition ----------
  const isDue = (rec, now) => !rec || !(rec.due > now);
  // rec -> new rec (never mutates; rec may be undefined for a new item): right (solved on the first try) -> box+1 (max 5), else box 1; due = start of today + interval
  function grade(rec, right, now) {
    now = now == null ? Date.now() : now;
    const box0 = rec && rec.box >= 1 ? Math.min(MAX_BOX, rec.box | 0) : 1; // a new item starts in box 1
    const box = right ? Math.min(MAX_BOX, Math.max(1, box0 + 1)) : 1;
    return { box, due: box === 1 ? now : addDays(now, INTERVALS[box - 1]), seen: ((rec && rec.seen) | 0) + 1, right: ((rec && rec.right) | 0) + (right ? 1 : 0), last: now };
  }
  const learned = (rec) => !!rec && rec.box >= MAX_BOX;
  function filter(items, f) {
    f = f || {};
    return (items || []).filter((it) => (!f.kind || f.kind === 'all' || it.kind === f.kind) && (!f.phase || f.phase === 'all' || it.phase === f.phase) && (!f.gid || f.gid === 'all' || it.gid === f.gid) &&
      (!f.cause || it.cause === f.cause) && (!f.from || it.date >= f.from) && (!f.to || it.date < f.to));
  }
  function counts(items, srs, now) {
    srs = srs || {}; now = now == null ? Date.now() : now;
    let due = 0, done = 0;
    (items || []).forEach((it) => { const r = srs[it.key]; if (isDue(r, now)) due++; if (learned(r)) done++; });
    return { due, learned: done, total: (items || []).length };
  }
  // due items, weakest box first (new = 0), newest game first among equals; max n. opts.any: fall back to not-yet-due items (earliest due first)
  function session(items, srs, now, n, opts) {
    srs = srs || {}; now = now == null ? Date.now() : now; n = n || SESSION;
    const box = (it) => (srs[it.key] && srs[it.key].box) || 0;
    const due = (items || []).filter((it) => isDue(srs[it.key], now));
    due.sort((a, b) => box(a) - box(b) || (b.date || 0) - (a.date || 0) || (a.ply || 0) - (b.ply || 0));
    if (due.length || !(opts && opts.any)) return due.slice(0, n);
    return (items || []).slice().sort((a, b) => (srs[a.key].due || 0) - (srs[b.key].due || 0) || (b.date || 0) - (a.date || 0)).slice(0, n);
  }
  // keep only records of items that still exist (so the SRS map does not grow forever)
  function prune(srs, items) { const keep = new Set((items || []).map((i) => i.key)), out = {}; Object.keys(srs || {}).forEach((k) => { if (keep.has(k)) out[k] = srs[k]; }); return out; }

  const api = { DAY, INTERVALS, MAX_BOX, SESSION, KINDS, KIND_LABEL, KIND_ART, PHASES, uciOf, fenKey, keyOf, phaseOf, validate, fromAnalysis, fromTactics, collect, isCorrect, isDue, grade, learned, filter, counts, session, prune, dayStart, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MistakesCore = api;
})(typeof self !== 'undefined' ? self : this);
