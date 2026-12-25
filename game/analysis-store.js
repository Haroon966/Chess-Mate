/* analysis-store.js - saved game analyses (Contract A in IMPROVEMENTS-PLAN.md). UMD: global `AnalysisStore` or require('./analysis-store.js').
   Storage: one key per game `chessAna:<gid>` + index `chessAnaIdx` ([{gid, t}] newest first). Keeps the newest 40; on a quota error
   the oldest entries are evicted and the write retried. Uses window.Store when present, else localStorage, else memory. Never throws.

   AnalysisStore.save(entry) -> bool           get(gid) -> entry|null        list() -> entries newest first, WITHOUT `pack`
   AnalysisStore.remove(gid)                   clear()
   AnalysisStore.packRes(res) / unpackRes(p)   compact engine result <-> {score, mate, move, depth, pv, alts}
   AnalysisStore.build({ gid, rec, states, mv, res, rc, you, lvl, engine, deep }) -> entry   (pure; rc = ReviewCore.build(...) result)
   AnalysisStore.causesMissing(since) -> [gid] of saved games that have no causes yet (saved by an older version); causeSteps(gid) -> fn, one mistake per call, false when done
   Each of your own mistakes, blunders and misses in `mist` has a `cause`: a code of review-explain.js, or null when no cause was proved. No `cause` at all = not known.
   'chessWeekly' keeps small totals per reviewed game (weekly-core.js reads them), also after the analysis itself made room for a newer one.
   save() dispatches window 'chess:analysis' {detail:{gid}} after a successful write (browser only).
*/
(function (root) {
  'use strict';
  const PFX = 'chessAna:', IDX = 'chessAnaIdx', MAX = 40, V = 1, WK = 'chessWeekly', WK_DAYS = 70, WK_MAX = 400;
  const mem = new Map();
  const req = (n) => { try { return typeof require === 'function' ? require(n) : null; } catch (e) { return null; } };
  const ChessM = () => root.Chess || req('./engine.js');
  const PGNM = () => root.PGN || req('./pgn.js');
  const BOTSM = () => root.BOTS || req('./bots.js') || [];
  const PERSM = (id) => { const f = root.botById || (req('./personas.js') || {}).botById; return typeof f === 'function' ? f(id) : null; }; // personality bots

  // ---------------------------------------------------------------- storage backend (resolved on every call)
  const isQuota = (e) => !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
  const memB = { get: (k) => (mem.has(k) ? mem.get(k) : null), set: (k, v) => { mem.set(k, v); return true; }, remove: (k) => { mem.delete(k); } };
  function backend() {
    const S = root.Store;
    if (S && typeof S.get === 'function' && typeof S.set === 'function') {
      return {
        get: (k) => { try { return S.get(k); } catch (e) { return null; } },
        // Store.set returns false on quota (value kept in Store's memory) and also when storage is unavailable (memory only: not a quota issue)
        set: (k, v) => { try { if (S.set(k, v)) return true; return !!(S.persistent && !S.persistent()); } catch (e) { return false; } },
        remove: (k) => { try { S.remove(k); } catch (e) {} },
      };
    }
    let ls = null; try { ls = root.localStorage || null; } catch (e) { ls = null; }
    if (!ls) return memB;
    return {
      get: (k) => { try { const v = ls.getItem(k); return v == null ? memB.get(k) : v; } catch (e) { return memB.get(k); } },
      set: (k, v) => { try { ls.setItem(k, v); mem.delete(k); return true; } catch (e) { if (isQuota(e)) return false; mem.set(k, v); return true; } },
      remove: (k) => { mem.delete(k); try { ls.removeItem(k); } catch (e) {} },
    };
  }
  const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch (e) { return null; } };
  function readIdx(B) {
    const l = parse(B.get(IDX));
    return Array.isArray(l) ? l.filter((x) => x && typeof x.gid === 'string').sort((a, b) => (b.t || 0) - (a.t || 0)) : [];
  }

  // ---------------------------------------------------------------- weekly totals: { gid: { d (played), m (your moves), c: {cause: n}, u (no proven cause), o (causes not known) } }
  const HARD = ['mistake', 'blunder', 'miss'];
  const readWk = (B) => { const w = parse(B.get(WK)); return w && typeof w === 'object' && !Array.isArray(w) ? w : {}; };
  function tally(B, e, gid) { // e = null: forget the game
    const w = readWk(B), had = gid in w; delete w[gid];
    if (e && e.you) {
      const cnt = e.counts && e.counts[e.you] ? Object.values(e.counts[e.you]).reduce((a, x) => a + (x | 0), 0) : 0, x = { d: e.date || e.t, m: cnt || Math.ceil((e.n || 0) / 2), c: {} };
      (e.mist || []).forEach((q) => { if (!HARD.includes(q.kind) || q.side !== e.you) return; if (q.cause === undefined) x.o = 1; else if (q.cause) x.c[q.cause] = (x.c[q.cause] || 0) + 1; else x.u = (x.u || 0) + 1; });
      w[gid] = x;
    } else if (!had) return;
    const old = Date.now() - WK_DAYS * 86400000, ids = Object.keys(w).filter((k) => w[k] && w[k].d >= old).sort((a, b) => w[b].d - w[a].d).slice(0, WK_MAX), out = {};
    ids.forEach((k) => { out[k] = w[k]; }); B.set(WK, JSON.stringify(out));
  }

  // ---------------------------------------------------------------- public API
  function save(entry) {
    try {
      if (!entry || typeof entry !== 'object' || !entry.gid) return false;
      const B = backend(), gid = String(entry.gid);
      if (!entry.t) entry.t = Date.now();
      const json = JSON.stringify(entry);
      let idx = readIdx(B).filter((x) => x.gid !== gid);
      idx.unshift({ gid, t: entry.t });
      idx.sort((a, b) => b.t - a.t);
      if (idx.length > MAX) { // keep the newest MAX (the entry being saved always stays)
        let keep = idx.slice(0, MAX); if (!keep.some((x) => x.gid === gid)) keep = keep.slice(0, MAX - 1).concat(idx.filter((x) => x.gid === gid));
        idx.forEach((x) => { if (!keep.includes(x)) B.remove(PFX + x.gid); }); idx = keep;
      }
      let ok = B.set(PFX + gid, json);
      while (!ok) { // quota: drop the oldest other entry and retry
        let j = idx.length - 1; while (j >= 0 && idx[j].gid === gid) j--;
        if (j < 0) break;
        B.remove(PFX + idx[j].gid); idx.splice(j, 1);
        ok = B.set(PFX + gid, json);
      }
      if (!ok) { idx = idx.filter((x) => x.gid !== gid); B.set(IDX, JSON.stringify(idx)); return false; }
      let iok = B.set(IDX, JSON.stringify(idx));
      while (!iok) { // the index itself did not fit: evict the oldest other entry
        let j = idx.length - 1; while (j >= 0 && idx[j].gid === gid) j--;
        if (j < 0) break;
        B.remove(PFX + idx[j].gid); idx.splice(j, 1); iok = B.set(IDX, JSON.stringify(idx));
      }
      tally(B, entry, gid);
      try { if (root.dispatchEvent && typeof root.CustomEvent === 'function') root.dispatchEvent(new root.CustomEvent('chess:analysis', { detail: { gid } })); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  function get(gid) {
    try { if (!gid) return null; const e = parse(backend().get(PFX + gid)); return e && e.v === V && e.gid === String(gid) ? e : null; } catch (e) { return null; }
  }
  function list() {
    try {
      const B = backend(), out = [];
      for (const x of readIdx(B)) {
        const e = parse(B.get(PFX + x.gid)); if (!e || e.v !== V) continue;
        const c = Object.assign({}, e); delete c.pack; out.push(c);
      }
      return out.sort((a, b) => (b.t || 0) - (a.t || 0));
    } catch (e) { return []; }
  }
  function remove(gid) {
    try { const B = backend(); B.remove(PFX + gid); B.set(IDX, JSON.stringify(readIdx(B).filter((x) => x.gid !== String(gid)))); tally(B, null, String(gid)); } catch (e) {}
  }
  function clear() {
    try { const B = backend(); readIdx(B).forEach((x) => B.remove(PFX + x.gid)); B.remove(IDX); B.remove(WK); } catch (e) {}
  }

  // causes for analyses saved before they were stored: worked out from the positions and the saved engine lines
  const needs = (e) => !!e && e.v === V && !!e.you && (e.mist || []).some((q) => HARD.includes(q.kind) && q.side === e.you && q.cause === undefined);
  function causesMissing(since) {
    try { const B = backend(), w = readWk(B); return readIdx(B).map((x) => parse(B.get(PFX + x.gid))).filter((e) => e && e.v === V && e.you && (e.date || e.t) >= since && (needs(e) ? !e.noCause : !w[e.gid])).map((e) => e.gid); } catch (e) { return []; }
  }
  function lateCause(e, q) { // undefined: the saved lines are not enough
    const C = ChessM(), P = PGNM(), X = root.ReviewExplain, r = e.pack && e.pack.r; if (!C || !P || !X || !r || !r[q.i] || !r[q.i + 1] || !q.fen || !q.played) return undefined;
    const S = C.fromFEN(q.fen), m = P.parseSAN(S, q.played); if (!m) return undefined;
    const states = [], mv = [], res = []; states[0] = S; states[q.i] = S; states[q.i + 1] = C.apply(S, m); mv[q.i] = m; res[q.i] = unpackRes(r[q.i]); res[q.i + 1] = unpackRes(r[q.i + 1]);
    const x = X.explain({ states, mv, res, k: q.i, sanFull: P.sanFull, Chess: C }); return x ? x.cause : null;
  }
  function causeSteps(gid) {
    const B = backend(), e = parse(B.get(PFX + gid)), todo = e && e.mist ? e.mist.filter((q) => HARD.includes(q.kind) && q.side === e.you && q.cause === undefined) : [];
    return () => {
      const q = todo.shift(); if (q) { let c; try { c = lateCause(e, q); } catch (x) { c = undefined; } if (c !== undefined) q.cause = c; }
      if (todo.length) return true;
      if (e) { if (needs(e)) e.noCause = 1; if (B.get(PFX + gid) != null) { B.set(PFX + gid, JSON.stringify(e)); tally(B, e, gid); } } // t stays: the order of the saved games does not change
      return false;
    };
  }

  // ---------------------------------------------------------------- compact engine results
  const PRO = 'QRBN';
  const pk = (m) => (m ? (m.from | (m.to << 6) | ((m.promo ? PRO.indexOf(m.promo) + 1 : 0) << 12)) : -1);
  const upk = (v) => { if (v == null || v < 0) return null; const m = { from: v & 63, to: (v >> 6) & 63 }, p = v >> 12; if (p) m.promo = PRO[p - 1]; return m; };
  function packRes(r) {
    if (!r) return 0;
    const lines = r.alts && r.alts.length ? r.alts : r.move ? [{ move: r.move, score: r.score, mate: r.mate, pv: r.pv }] : [];
    return [r.depth | 0, Math.round(r.score || 0), r.mate == null ? null : r.mate,
      lines.slice(0, 3).map((a, i) => [pk(a.move), Math.round(a.score || 0), a.mate == null ? null : a.mate].concat((a.pv || []).slice(0, i ? 5 : 13).map(pk)))]; // the best line is kept longer: review-explain.js reads it
  }
  function unpackRes(a) {
    if (!a || !Array.isArray(a)) return { score: 0, mate: null, move: null, depth: 0, pv: [], alts: [] };
    const alts = (a[3] || []).map((l) => ({ move: upk(l[0]), score: l[1], mate: l[2], pv: l.slice(3).map(upk).filter(Boolean) }));
    return { depth: a[0], score: a[1], mate: a[2], move: alts[0] ? alts[0].move : null, pv: alts[0] ? alts[0].pv : [], alts };
  }

  // ---------------------------------------------------------------- build an entry from a finished review
  const FILES = 'abcdefgh';
  const sq = (i) => FILES[i & 7] + (8 - (i >> 3));
  const uci = (m) => (m && m.from != null && m.to != null ? sq(m.from) + sq(m.to) + (m.promo ? String(m.promo).toLowerCase() : '') : null);
  const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inacc', 'mistake', 'blunder', 'miss'];
  const BAD = ['inacc', 'mistake', 'blunder', 'miss'];
  const VAL = { N: 320, B: 330, R: 500, Q: 900 };
  function phaseOf(k, st) { // same split as ReviewCore (move index < 20: opening; non-pawn material <= 2400: endgame)
    if (k < 20) return 'opening';
    let t = 0; for (const p of (st && st.board) || []) if (p && VAL[p[1]]) t += VAL[p[1]];
    return t <= 2400 ? 'endgame' : 'middlegame';
  }
  const r1 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10) / 10);
  const str = (v) => (v == null || v === '' ? null : String(v));
  const num = (v) => (v == null || v === '' || !isFinite(+v) ? null : +v);
  function tcClass(k) { // own games: 'm+s' clock key -> time class (base + 40 * inc, chess.com style)
    const m = /^(\d+)\+(\d+)$/.exec(String(k || '')); if (!m) return null;
    const s = +m[1] * 60 + 40 * +m[2];
    return s < 180 ? 'bullet' : s < 600 ? 'blitz' : s < 1800 ? 'rapid' : 'daily';
  }
  function openingOf(rec, tags) {
    if (rec && rec.opening) return String(rec.opening);
    if (tags && tags.Opening) return String(tags.Opening);
    const u = tags && tags.ECOUrl; if (!u) return null;
    let seg = String(u).split('/openings/')[1]; if (!seg) return null;
    try { seg = decodeURIComponent(seg); } catch (e) {}
    const name = seg.split(/-\d/)[0].replace(/-/g, ' ').trim();
    return name || null;
  }

  function build(o) {
    o = o || {};
    const rec = o.rec || null, rc = o.rc || {}, states = o.states || [], mv = o.mv || [], res = o.res || [];
    const you = o.you === 'w' || o.you === 'b' ? o.you : null, oth = you === 'w' ? 'b' : you === 'b' ? 'w' : null;
    const Ch = ChessM(), P = PGNM();
    let tags = null; try { tags = rec && rec.pgn && P ? (P.parse(rec.pgn) || {}).tags || null : null; } catch (e) { tags = null; }
    const mode = rec && ['bot', 'two', 'import'].includes(rec.mode) ? rec.mode : rec && rec.bot ? 'bot' : you ? 'bot' : 'two';
    const src = rec && rec.src ? String(rec.src) : mode === 'import' ? 'pgn' : 'local';
    let opp = null, oppElo = null, youElo = null;
    if (mode === 'import' && rec) {
      opp = str(rec.opp) || (you === 'w' ? str(rec.black) : you === 'b' ? str(rec.white) : null);
      oppElo = num(rec.oppElo) != null ? num(rec.oppElo) : oth ? num(oth === 'w' ? rec.wElo : rec.bElo) : null;
      youElo = you ? num(you === 'w' ? rec.wElo : rec.bElo) : null;
      if (!you && !opp) opp = (rec.white || 'White') + ' vs ' + (rec.black || 'Black');
    } else if (mode === 'bot' && rec && rec.bot) {
      const b = (BOTSM() || []).find((x) => x && x.id === rec.bot) || PERSM(rec.bot);
      if (b) { opp = b.name; oppElo = num(b.elo); }
    }
    let result = rec && rec.result ? String(rec.result) : tags && tags.Result ? String(tags.Result) : '*';
    if (!['1-0', '0-1', '1/2-1/2', '*'].includes(result)) result = '*';
    const outcome = !you || result === '*' ? null : result === '1/2-1/2' ? 'draw' : (result === '1-0') === (you === 'w') ? 'win' : 'loss';
    const n = mv.length;
    const acc = { w: r1(rc.acc && rc.acc.w), b: r1(rc.acc && rc.acc.b) };
    const phase = { w: {}, b: {} }, counts = { w: {}, b: {} };
    for (const c of ['w', 'b']) {
      for (const p of ['opening', 'middlegame', 'endgame']) phase[c][p] = r1(rc.phase && rc.phase[c] ? rc.phase[c][p] : null);
      for (const k of LABELS) counts[c][k] = (rc.count && rc.count[c] && rc.count[c][k]) | 0;
    }
    const cls = Array.isArray(rc.cls) ? rc.cls.slice(0, n) : [];
    const off = states[0] && states[0].turn === 'b' ? 1 : 0;
    const mist = [], X = root.ReviewExplain;
    const causeAt = o.causeOf || ((k) => { if (!X || !Ch || !P) return undefined; try { const x = X.explain({ states, mv, res, k, sanFull: P.sanFull, Chess: Ch }); return x ? x.cause : null; } catch (e) { return undefined; } });
    for (let k = 0; k < n; k++) {
      const kind = cls[k], st = states[k]; if (!BAD.includes(kind) || !st) continue;
      const side = st.turn; if (you && side !== you) continue;
      const r = res[k] || {};
      let fen = null, played = null, best = (rc.bestSan && rc.bestSan[k]) || null;
      try { fen = Ch ? Ch.toFEN(st, 1 + Math.floor((k + off) / 2)) : null; } catch (e) { fen = null; }
      try { played = P ? P.sanFull(mv[k], st) : null; } catch (e) { played = null; }
      if (!best && r.move && P && Ch) { try { const lm = Ch.legal(st).find((x) => x.from === r.move.from && x.to === r.move.to && (x.promo || null) === (r.move.promo || null)); best = lm ? P.sanFull(lm, st) : null; } catch (e) { best = null; } }
      const item = { i: k, fen, side, played, best, bestUci: uci(r.move), kind, loss: r1(rc.wpLoss ? rc.wpLoss[k] : null) || 0, phase: phaseOf(k, st) };
      if (you && HARD.includes(kind)) { const c = causeAt(k); if (c !== undefined) item.cause = c; }
      mist.push(item);
    }
    const lvl = o.lvl || 'standard', engine = o.engine === 'stockfish' ? 'stockfish' : 'builtin';
    return {
      v: V, gid: String(o.gid || (rec && rec.id) || ''), t: Date.now(), date: rec && rec.date ? +rec.date : null,
      you, mode, src, opp, oppElo, youElo, result, outcome,
      timeClass: rec ? str(rec.timeClass) || tcClass(rec.tc) : null, tcText: rec ? str(rec.tcText) || (rec.tc && rec.tc !== 'none' ? String(rec.tc).replace('+', ' | ') : null) : null,
      opening: openingOf(rec, tags),
      lvl, engine, deep: !!o.deep, n,
      acc, accYou: you ? acc[you] : null, accOpp: you ? acc[oth] : null,
      phase, counts, cls, mist,
      pack: { l: lvl, d: o.deep ? 1 : 0, e: engine === 'stockfish' ? 'sf' : 'bi', n, r: res.slice(0, states.length || res.length).map(packRes) },
    };
  }

  const api = { causesMissing, causeSteps, WEEKLY_KEY: WK, save, get, list, remove, clear, packRes, unpackRes, build, KEY_PREFIX: PFX, INDEX_KEY: IDX, MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AnalysisStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
