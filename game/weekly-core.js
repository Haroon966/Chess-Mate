/* weekly-core.js - the weekly report: your most common mistake and whether it is getting rarer. Pure, no DOM.
   UMD: global `WeeklyCore` or require('./weekly-core.js').

   Input: the small totals that AnalysisStore keeps per reviewed game in 'chessWeekly' (they outlive the 40 saved analyses):
     { gid: { d: when it was played (ms), m: your moves, c: { cause code: how often }, u: mistakes without a proven cause, o: 1 = causes unknown (older analysis) } }
   Only games where you played one side are in there: "just watching" and two-player games never count.
   Mistakes are moves labelled mistake, blunder or miss; inaccuracies do not count.

   WeeklyCore.report({ totals, records (Store.history.list()), now }) -> see report()
   WeeklyCore.sentence(now) -> the week in one sentence for another page (reads Store), or null when there is nothing to say. Text only: the coach must not speak it.
   A week runs from Monday 00:00 to Monday 00:00 in local time. */
(function (root) {
  'use strict';
  const KEY = 'chessWeekly', BEFORE = 4; // this week is compared with the four weeks before it
  const MIN_GAMES = 3, MIN_MOVES = 80; // on both sides of the comparison; less than that says nothing about a habit
  const P_RARER = 0.05, P_MORE = 0.05; // chance of seeing such a difference when nothing changed ("more" is divided by the number of causes, see trendOf)
  // the causes of review-explain.js as "you most often ..."
  const DID = {
    'left-undefended': 'left a piece or pawn where it could be taken', 'moved-into-danger': 'moved a piece to a square where it could be taken', 'ignored-threat': 'did not answer a threat',
    'bad-trade': 'took something and lost more in return', 'missed-capture': 'did not take a piece or pawn that you could win', 'missed-tactic': 'missed a chance to win material',
    'missed-mate': 'missed a forced mate', 'allowed-mate': 'allowed a forced mate', 'gave-stalemate': 'let the game end in stalemate', 'allowed-fork': 'allowed an attack on two pieces at once',
    'allowed-pin': 'allowed a pin or a skewer', 'allowed-discovery': 'allowed a discovered attack', 'trapped-piece': 'let a piece be attacked with no good way out', 'lost-material': 'made a move that lost material later on',
    'allowed-promotion': 'let a pawn become a queen', 'lost-castling': 'lost the chance to castle', 'exposed-king': 'left your king open to a series of checks', 'lost-tempo': 'put a piece where it was chased away',
    'missed-threat': 'missed a useful threat', 'weak-pawns': 'weakened your pawns', 'slow-opening': 'brought your pieces out too slowly',
  };

  const weekStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const addWeeks = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + 7 * n); return d.getTime(); }; // by calendar days, so a change of clocks does not move Monday
  const games = (totals) => Object.keys(totals && typeof totals === 'object' ? totals : {}).map((gid) => Object.assign({ gid }, totals[gid])).filter((g) => g.d > 0 && g.m > 0);

  function sum(list) {
    const s = { games: 0, moves: 0, causes: {}, found: 0, unproven: 0, old: 0 };
    list.forEach((g) => {
      if (g.o) { s.old++; return; } // causes not known: neither its moves nor its mistakes count
      s.games++; s.moves += g.m; s.unproven += g.u | 0;
      Object.keys(g.c || {}).forEach((k) => { if (DID[k]) { s.causes[k] = (s.causes[k] || 0) + g.c[k]; s.found += g.c[k]; } });
    });
    return s;
  }

  // P(at most x of n) with chance p each
  function atMost(x, n, p) {
    if (x < 0) return 0; if (x >= n) return 1;
    let lg = n * Math.log(1 - p), t = Math.exp(lg);
    for (let i = 1; i <= x; i++) { lg += Math.log((n - i + 1) / i) + Math.log(p / (1 - p)); t += Math.exp(lg); }
    return Math.min(1, t);
  }
  /* Is a cause getting rarer? a = this week, b = the weeks before (sum()). Mistakes are counted per 100 of your own moves, because the number of games differs.
     If nothing had changed, each of the x + y mistakes would fall in this week with chance a.moves / (a.moves + b.moves). Only a split that is unlikely under
     that assumption is called a trend. The report picks the most common mistake of this week, which makes "more often" likely by chance alone; so that answer needs
     stronger proof (divided by the number of causes seen). -> { kind: 'few' | 'same' | 'rarer' | 'more', now, before } (rates per 100 moves) */
  function trendOf(code, a, b) {
    const x = a.causes[code] || 0, y = b.causes[code] || 0, out = { kind: 'few', now: a.moves ? (100 * x) / a.moves : null, before: b.moves ? (100 * y) / b.moves : null };
    if (a.games < MIN_GAMES || b.games < MIN_GAMES || a.moves < MIN_MOVES || b.moves < MIN_MOVES) return out;
    const n = x + y, p = a.moves / (a.moves + b.moves), k = Math.max(1, new Set(Object.keys(a.causes).concat(Object.keys(b.causes))).size);
    out.kind = atMost(x, n, p) <= P_RARER ? 'rarer' : 1 - atMost(x - 1, n, p) <= P_MORE / k ? 'more' : 'same';
    return out;
  }

  const sideKnown = (r) => r.mode !== 'two' && (r.color === 'w' || r.color === 'b') && (typeof r.moves !== 'number' || r.moves >= 2);
  /* -> { week: 'this' | 'last' (nothing reviewed this week yet: last week is shown), from, to,
          total     your games of that week, reviewed  how many of them are reviewed, open  [ids] of the ones that are not (newest first),
          moves, found, unproven, old (reviewed games whose causes are not known),
          top       { code, did, n } | null (no cause seen at least twice), trend  trendOf() | null } */
  function report(o) {
    const now = o.now == null ? Date.now() : o.now, all = games(o.totals), recs = (Array.isArray(o.records) ? o.records : []).filter((r) => r && r.id && !r.variant && sideKnown(r)), has = new Set(all.map((g) => g.gid));
    const from0 = weekStart(now), inWeek = (from, to) => all.filter((g) => g.d >= from && g.d < to);
    let from = from0, week = 'this';
    if (!inWeek(from0, addWeeks(from0, 1)).length && inWeek(addWeeks(from0, -1), from0).length) { from = addWeeks(from0, -1); week = 'last'; }
    const to = addWeeks(from, 1), mine = inWeek(from, to), s = sum(mine), before = sum(inWeek(addWeeks(from, -BEFORE), from));
    const open = recs.filter((r) => r.date >= from && r.date < to && !has.has(r.id)).sort((a, b) => b.date - a.date).map((r) => r.id);
    const best = Object.keys(s.causes).filter((k) => s.causes[k] >= 2).sort((a, b) => s.causes[b] - s.causes[a] || (before.causes[b] || 0) - (before.causes[a] || 0) || (a < b ? -1 : 1))[0];
    return { week, from, to, total: mine.length + open.length, reviewed: mine.length, open, moves: s.moves, found: s.found, unproven: s.unproven, old: s.old,
      top: best ? { code: best, did: DID[best], n: s.causes[best] } : null, trend: best ? trendOf(best, s, before) : null, games: s.games };
  }

  function sentence(now) {
    try {
      const S = root.Store; if (!S) return null;
      const r = report({ totals: S.getJSON(KEY, {}), records: [], now }); if (!r.top) return null;
      const t = r.trend.kind === 'rarer' ? ', less often than before' : r.trend.kind === 'more' ? ', more often than before' : '';
      return `${r.week === 'this' ? 'This week' : 'Last week'} you most often ${r.top.did}: ${r.top.n} times in ${r.games} reviewed game${r.games === 1 ? '' : 's'}${t}.`;
    } catch (e) { return null; }
  }

  // one position from your own games for this cause: the one that cost the most. entries = AnalysisStore.list()
  function positions(entries, code, from, to) {
    const out = [];
    (entries || []).forEach((e) => { const d = e && (e.date || e.t); if (!e || !e.you || !Array.isArray(e.mist) || !(d >= from && d < to)) return;
      e.mist.forEach((m) => { if (m.cause === code && m.kind !== 'inacc' && m.side === e.you) out.push(Object.assign({ gid: e.gid, opp: e.opp || '', date: d }, m)); }); });
    return out.sort((a, b) => (b.loss || 0) - (a.loss || 0));
  }

  const api = { KEY, DID, MIN_GAMES, MIN_MOVES, BEFORE, weekStart, addWeeks, report, trendOf, sentence, positions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WeeklyCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
