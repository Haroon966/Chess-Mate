// rating.js: the player's own game rating, earned by finishing games against the bots (bots.js `elo`).
// Plain Elo: expected = 1 / (1 + 10^((bot - you) / 400)); K = 40 for the first 10 games (provisional), 32 up to 30 games, then 20.
// Start 800, clamped 100..3000. Only bot games count (two-player, imports, lessons and the analysis board do not).
// Unrated bot games (never counted, also not when history is replayed): a takeback, hint or engine analysis was used during the game
// (`unrated` reason stored on the history record), a custom start position, or an aborted game (the player made no move).
// Storage 'chessRatingV1' = { v:1, r, n, w, l, d, best, since, ignore:[gid], pts:[{ t, gid, bot, elo, res:1|.5|0, r (after), d (change) }] }
// oldest first, capped. Idempotent per game id: record() on an already-counted gid returns that game's earlier change. On first use
// (no stored state) sync() replays the finished bot games already in Store.history, oldest first, so existing players start with a
// real rating. A stored state from a newer version (v > 1, or any other unknown object) is shown read-only and never overwritten.
// Saving re-reads storage first and, when another tab wrote in between, re-applies this call's games on top (merge by gid).
// "Your match" (personas.js, bot id 'match-<level>'): its games are rated like any other, against the level fixed at the start.
// The level comes from the counted games only, see matchLevel(); your rating never feeds back into it, so the two cannot push each other up.
// UMD: global `Rating` in the browser, require('./rating.js') in node; core = pure functions for tests.
(function (root) {
  'use strict';
  const KEY = 'chessRatingV1', START = 800, MIN = 100, MAX = 3000, PTS_MAX = 400, PROV = 10, IGNORE_MAX = 100;
  const START_FEN4 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

  // ---------------------------------------------------------------- pure core
  const kOf = (n) => (n < PROV ? 40 : n < 30 ? 32 : 20);
  const expected = (me, opp) => 1 / (1 + Math.pow(10, (opp - me) / 400));
  const clamp = (r) => Math.max(MIN, Math.min(MAX, r));
  const num = (x) => typeof x === 'number' && isFinite(x);
  function fresh(since) { return { v: 1, r: START, n: 0, w: 0, l: 0, d: 0, best: START, since: since || 0, pts: [] }; }
  // a stored value this version must not overwrite: an object of another (newer / unknown) version
  const foreign = (s) => !!s && typeof s === 'object' && !Array.isArray(s) && s.v !== 1;
  function normalize(s) {
    if (!s || s.v !== 1 || !num(s.r)) return fresh();
    const o = fresh();
    o.r = clamp(s.r); ['n', 'w', 'l', 'd'].forEach((k) => { o[k] = Math.max(0, s[k] | 0); });
    o.since = num(s.since) ? s.since : 0;
    if (Array.isArray(s.ignore)) o.ignore = s.ignore.filter((g) => typeof g === 'string').slice(0, IGNORE_MAX);
    o.best = num(s.best) ? s.best : o.r;
    o.pts = Array.isArray(s.pts) ? s.pts.filter((p) => p && p.gid && num(p.r) && num(p.d)) : [];
    return o;
  }
  // read-only view of a newer version's state: whatever is recognisable, nothing else
  function view(s) {
    const o = fresh(); o.ro = true;
    if (num(s.r)) o.r = clamp(s.r);
    ['n', 'w', 'l', 'd'].forEach((k) => { o[k] = Math.max(0, s[k] | 0); });
    o.best = num(s.best) ? s.best : o.r;
    o.pts = Array.isArray(s.pts) ? s.pts.filter((p) => p && p.gid && num(p.r) && num(p.d)) : [];
    return o;
  }
  // score for the player from a PGN result and the player's colour; null when the game has no result
  function scoreOf(result, color) {
    if (result === '1/2-1/2') return 0.5;
    if (result !== '1-0' && result !== '0-1') return null;
    if (color !== 'w' && color !== 'b') return null;
    return (result === '1-0') === (color === 'w') ? 1 : 0;
  }
  const stdStart = (fen) => !fen || String(fen).trim().split(/\s+/).slice(0, 4).join(' ') === START_FEN4;
  // moves the player made: `plies` half-moves, `first` = side to move at the start
  const myMoves = (plies, first, color) => (color === (first === 'b' ? 'b' : 'w') ? Math.ceil(plies / 2) : Math.floor(plies / 2));
  // why a finished bot game does not count ('' = it counts): g.unrated (set by the app), g.fen (start position), g.plies + g.first
  function whyUnrated(g) {
    if (!g) return 'no game';
    if (g.unrated) return String(g.unrated);
    if (!stdStart(g.fen)) return 'custom start position';
    if (num(g.plies) && (g.color === 'w' || g.color === 'b') && myMoves(g.plies, g.first, g.color) < 1) return 'game aborted';
    return '';
  }
  // a counted game's change as record() reports it (same numbers on every call)
  function outOf(p, again) {
    const o = { before: Math.round(p.r - p.d), after: Math.round(p.r), res: p.res };
    o.delta = o.after - o.before; if (again) o.again = true;
    return o;
  }
  // apply one game to state s (mutates); returns { before, after, delta, res } or null when not ratable / already counted
  function apply(s, g) {
    if (!g || !g.gid) return null;
    const prev = s.pts.find((p) => p.gid === g.gid);
    if (prev) return outOf(prev, true);
    if (!num(g.elo) || whyUnrated(g)) return null;
    const res = scoreOf(g.result, g.color);
    if (res == null) return null;
    const before = s.r, after = clamp(before + kOf(s.n) * (res - expected(before, g.elo)));
    s.r = after; s.n++; s[res === 1 ? 'w' : res === 0 ? 'l' : 'd']++;
    if (s.n >= PROV) s.best = Math.max(s.n === PROV ? after : s.best, after);
    const p = { t: g.t || Date.now(), gid: g.gid, bot: g.bot || null, elo: g.elo, res, r: after, d: after - before };
    s.pts.push(p);
    if (s.pts.length > PTS_MAX) s.pts.splice(0, s.pts.length - PTS_MAX);
    return outOf(p, false);
  }
  // the start position of a saved game from its PGN headers (null = the usual start)
  function pgnFen(pgn) {
    const m = /\[FEN\s+"([^"]*)"\]/.exec(pgn || '');
    if (m) return m[1];
    return /\[SetUp\s+"1"\]/.test(pgn || '') ? '?' : null; // SetUp without FEN: some custom position
  }
  // bot games from Store.history records (newest first there), as apply() inputs oldest first; unrated ones are left out.
  // The bot's rating comes from the roster, else from the record (a bot removed from a later roster still counts).
  function fromHistory(records, bots) {
    const eloOf = (h) => { const lv = matchElo(h.bot); if (lv) return lv; const b = (bots || []).find((x) => x.id === h.bot); return b ? b.elo : num(h.elo) ? h.elo : null; };
    return (records || []).filter((h) => h && h.mode === 'bot' && h.bot && h.id && eloOf(h) != null)
      .map((h) => {
        const fen = pgnFen(h.pgn), first = fen && fen !== '?' ? (String(fen).trim().split(/\s+/)[1] === 'b' ? 'b' : 'w') : 'w';
        return { gid: h.id, t: h.date, bot: h.bot, elo: eloOf(h), result: h.result, color: h.color, unrated: h.unrated || '', fen, first, plies: num(h.moves) ? h.moves : null };
      })
      .filter((g) => !whyUnrated(g))
      .sort((a, b) => a.t - b.t);
  }
  // the bot to play next: the closest rating to yours, with a small step up so wins come from a fair challenge
  function suggest(r, bots) {
    if (!bots || !bots.length) return null;
    const t = r + 50;
    return bots.reduce((a, b) => (Math.abs(b.elo - t) < Math.abs(a.elo - t) ? b : a));
  }
  // ---- "Your match": which strength to play next. A pure function of the counted games (state.pts), oldest first:
  //   start at 500 (an easy bot). While every result points the same way: steps of 60, then 120, then 180.
  //   After the first turn: 4 games with steps of about 60, from then on about 20 for a win or a loss against an equal bot
  //   (about 40 from the fourth result in a row that points the same way, so a player who improves is not left behind).
  // Every counted bot game moves it by how surprising the result was at that bot's strength. Takeback / hint games are not in pts.
  const ML = { start: 500, min: 300, max: 2100, step: 10, find: 60, near: 120, k: 40 };
  function matchStep(m, p) { // m = { L, n, dir, run, after }: mutates
    const sur = p.res - expected(m.L, p.elo), dir = Math.sign(sur), tells = Math.abs(sur) > 0.3; m.n++; // tells: not a result everyone expected
    if (!m.after) {
      const turn = p.res === 0.5 || (m.dir && dir !== m.dir);
      if (turn && m.n > 1) m.after = 1; else { m.run = tells ? m.run + 1 : 1; m.dir = dir; m.L += 2 * sur * ML.find * Math.min(3, m.run); }
    } else m.after++;
    if (m.after) {
      m.run = dir === m.dir && tells ? m.run + 1 : 1; m.dir = dir;
      m.L += sur * (m.after <= 4 ? ML.near : m.run >= 4 ? 2 * ML.k : ML.k);
    }
    m.L = Math.max(ML.min, Math.min(ML.max, m.L));
  }
  const matchElo = (id) => { const m = /^match-([1-9]\d{2,3})$/.exec(id || ''); return m && +m[1] >= ML.min && +m[1] <= ML.max ? +m[1] : null; };
  // { level, games (counted), last: level of the last counted game against this bot | null, since: results from that game on { w, d, l } }
  function matchLevel(s) {
    const m = { L: ML.start, n: 0, dir: 0, run: 0, after: 0 }, pts = (s && s.pts) || [];
    let last = null, since = { w: 0, d: 0, l: 0 };
    pts.forEach((p) => {
      const lv = matchElo(p.bot); if (lv) { last = lv; since = { w: 0, d: 0, l: 0 }; }
      since[p.res === 1 ? 'w' : p.res === 0 ? 'l' : 'd']++;
      matchStep(m, p);
    });
    return { level: Math.round(m.L / ML.step) * ML.step, games: m.n, last, since: last ? since : null };
  }
  // why the level is what it is, one plain sentence. unratedLast: the last game against this bot did not count
  function matchWhy(x, unratedLast) {
    if (!x.games) return 'We start easy, and your first few rated games find your level.';
    if (unratedLast) return `Based on your rated games. Your last game against this bot was unrated, so it changed nothing.`;
    if (!x.last) return `Set from your ${x.games === 1 ? 'one rated game' : x.games + ' rated games'} against the other bots.`;
    const { w, d, l } = x.since, n = w + d + l, up = x.level > x.last, c = (k, one, many) => (k ? [k + ' ' + (k === 1 ? one : many)] : []);
    const list = [].concat(c(w, 'win', 'wins'), c(d, 'draw', 'draws'), c(l, 'loss', 'losses'));
    const what = n === 1 ? (w ? 'you won your last game' : l ? 'you lost your last game' : 'your last game was a draw')
      : 'your results since then are ' + (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0]);
    if (x.level === x.last) return x.level === ML.min || x.level === ML.max ? `Still ${x.level}, the ${x.level === ML.min ? 'easiest' : 'hardest'} setting.` : `Still ${x.level}, as last time, because ${what}.`;
    return `${up ? 'Up' : 'Down'} from ${x.last} last time, because ${what}.`;
  }
  const core = { ML, matchLevel, matchWhy, matchElo, KEY, START, PROV, kOf, expected, fresh, normalize, foreign, view, scoreOf, stdStart, myMoves, whyUnrated, apply, pgnFen, fromHistory, suggest };

  // ---------------------------------------------------------------- storage layer (browser)
  const St = () => root.Store || null;
  function load() { const S = St(); return S ? S.getJSON(KEY, null) : null; }
  function save(s) { const S = St(); if (S) S.setJSON(KEY, s); }
  const botsList = () => root.BOTS || []; // classic roster: used for the Suggested opponent
  const allBots = () => (root.BOTS || []).concat(root.PERSONAS || []); // + personality bots (personas.js): their games are rated too
  const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; } };
  // write s, unless storage changed since `raw` was read (another tab): then apply this call's games to the stored state instead
  function commit(raw, s, applied) {
    const now = load();
    if (same(now, raw)) { save(s); return s; }
    if (foreign(now)) return view(now);
    const base = normalize(now);
    applied.forEach((g) => apply(base, g));
    save(base);
    return base;
  }
  // first use: build from history; later: pick up any finished bot game that was not recorded (e.g. saved by an older version).
  // extra: one more game to apply after the replay (record()); returns { s, out }
  function update(extra) {
    const raw = load();
    if (foreign(raw)) return { s: view(raw), out: null };
    let s = normalize(raw);
    const S = St(), applied = [];
    if (S) {
      const seen = new Set(s.pts.map((p) => p.gid)), firstT = s.pts.length ? s.pts[0].t : 0, full = s.pts.length >= PTS_MAX;
      const ign = new Set(s.ignore || []);
      // games in history at a reset never count (ignore list; `since` only for a reset saved without one);
      // once the points list is full, older games were counted before it was trimmed
      fromHistory(S.history.list(), allBots()).forEach((g) => {
        if (extra && g.gid === extra.gid) return;
        if (seen.has(g.gid) || ign.has(g.gid) || (!s.ignore && g.t < s.since) || (full && g.t < firstT)) return;
        if (apply(s, g)) applied.push(g);
      });
    }
    let out = null;
    if (extra) { out = apply(s, extra); if (out && !out.again) applied.push(extra); }
    if (applied.length || !raw) {
      s = commit(raw, s, applied);
      if (out && !out.again) { const p = s.pts.find((x) => x.gid === extra.gid); out = p ? outOf(p, false) : null; }
    }
    return { s, out };
  }
  function sync() { return update(null).s; }
  function state() { return sync(); }
  // record one finished bot game: { gid, t, bot, elo, result, color, unrated?, fen?, plies?, first? }
  // returns { before, after, delta, res, provisional, n, again? } when it counts (or already counted), { unrated: reason } when it
  // does not, null when it cannot be rated at all (no result, no colour, read-only storage)
  function record(g) {
    if (!g || !g.gid) return null;
    const why = whyUnrated(g);
    const { s, out } = update(why ? null : g);
    if (s.ro) return null;
    const prev = s.pts.find((p) => p.gid === g.gid);
    const o = out || (prev ? outOf(prev, true) : null); // counted earlier (before it became unrated, e.g. a takeback after the end)
    if (!o) return why ? { unrated: why } : null;
    if (!o.again) { try { root.dispatchEvent(new CustomEvent('chess:rating', { detail: o })); } catch (e) {} }
    o.provisional = s.n < PROV; o.n = s.n;
    return o;
  }
  // start again from 800: the bot games in history now never count (by id; the time is kept as a fallback)
  function reset() {
    const s = fresh(Date.now()), S = St();
    s.ignore = S ? S.history.list().filter((h) => h && h.mode === 'bot' && h.id).map((h) => h.id).slice(0, IGNORE_MAX) : [];
    save(s);
    try { root.dispatchEvent(new CustomEvent('chess:rating', { detail: { reset: true } })); } catch (e) {}
  }
  // the next game against "Your match": { id, level, why }
  function match(st) {
    const s = st || state(), x = matchLevel(s), S = St();
    let un = false;
    if (S) { const g = S.history.list().find((h) => h && h.mode === 'bot' && matchElo(h.bot)); un = !!(g && g.unrated && x.games); }
    return { id: 'match-' + x.level, level: x.level, why: matchWhy(x, un) };
  }
  const fmt = (s) => Math.round(s.r) + (s.n < PROV ? '?' : '');
  root.Rating = { core, state, sync, record, reset, fmt, match, suggest: (s) => suggest((s || state()).r, botsList()), PROV };
  if (typeof module !== 'undefined') module.exports = root.Rating;
})(typeof window !== 'undefined' ? window : this);
