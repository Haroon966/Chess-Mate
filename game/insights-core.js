// insights-core.js: pure statistics + SVG chart builders for the Insights page (insights.html / insights.js).
// Works in the browser (global InsightsCore) and in node (require('./insights-core.js')); no DOM, no storage.
// Input: AnalysisStore entries (Contract A in IMPROVEMENTS-PLAN.md) and Store.history records.
(function (root) {
  'use strict';
  const PHASES = ['opening', 'middlegame', 'endgame'];
  const TCS = ['bullet', 'blitz', 'rapid', 'daily', 'other'];
  const TC_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily', other: 'Other' };
  const ERR = ['blunder', 'mistake', 'miss', 'inacc'];

  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => typeof v === 'number' && isFinite(v);
  const avg = (a) => { const v = a.filter(num); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const r1 = (v) => (num(v) ? Math.round(v * 10) / 10 : null);
  const pct = (v) => (num(v) ? Math.round(v) + '%' : '–');
  const when = (e) => (num(e && e.date) ? e.date : num(e && e.t) ? e.t : 0);
  const oppOf = (c) => (c === 'w' ? 'b' : 'w');

  // outcome for the player: entry.outcome, else derived from result + you
  function outcomeOf(e) {
    if (!e) return null;
    if (e.outcome === 'win' || e.outcome === 'loss' || e.outcome === 'draw') return e.outcome;
    if (!e.you) return null;
    if (e.result === '1/2-1/2') return 'draw';
    if (e.result === '1-0') return e.you === 'w' ? 'win' : 'loss';
    if (e.result === '0-1') return e.you === 'b' ? 'win' : 'loss';
    return null;
  }
  const SCORE = { win: 1, draw: 0.5, loss: 0 };
  function accOf(e) {
    if (!e || !e.you) return null;
    if (num(e.accYou)) return e.accYou;
    return e.acc && num(e.acc[e.you]) ? e.acc[e.you] : null;
  }
  function tcOf(e) { const t = e && e.timeClass; return TCS.includes(t) ? t : 'other'; }
  function errCount(e, k) { return e && e.you && e.counts && e.counts[e.you] && num(e.counts[e.you][k]) ? e.counts[e.you][k] : 0; }
  function phaseOfMist(m, e) {
    if (m && PHASES.includes(m.phase)) return m.phase;
    return null;
  }

  // group helper: {n, acc, score (0..100), win, draw, loss}
  function groupStats(list) {
    const o = { n: list.length, win: 0, draw: 0, loss: 0, acc: null, score: null };
    let sc = 0, ns = 0;
    list.forEach((e) => { const r = outcomeOf(e); if (r) { o[r]++; sc += SCORE[r]; ns++; } });
    o.acc = r1(avg(list.map(accOf)));
    o.score = ns ? Math.round((sc / ns) * 100) : null;
    o.games = ns;
    return o;
  }

  // entries newest first (by game date) where you != null
  function mine(entries) {
    return (Array.isArray(entries) ? entries : []).filter((e) => e && (e.you === 'w' || e.you === 'b')).slice().sort((a, b) => when(b) - when(a));
  }

  function summary(entries) {
    const all = Array.isArray(entries) ? entries.filter(Boolean) : [];
    const L = mine(all), n = L.length;
    const out = { total: all.length, n, acc: null, trend: null, wdl: { win: 0, draw: 0, loss: 0 }, score: null, phase: {}, phaseErr: {}, perGame: {}, byColor: {}, byTime: {}, openings: { best: [], worst: [], all: [] }, leak: null, tips: [] };
    if (!n) { out.tips = tips(out); return out; }
    const accs = L.map(accOf);
    out.acc = r1(avg(accs));
    const recent = avg(accs.slice(0, 10)), prev = avg(accs.slice(10, 20));
    if (num(recent) && num(prev) && accs.slice(10, 20).filter(num).length >= 3) out.trend = { recent: r1(recent), prev: r1(prev), delta: r1(recent - prev) };
    const g = groupStats(L);
    out.wdl = { win: g.win, draw: g.draw, loss: g.loss }; out.score = g.score;
    PHASES.forEach((p) => { out.phase[p] = r1(avg(L.map((e) => (e.phase && e.phase[e.you] ? e.phase[e.you][p] : null)))); });
    ERR.forEach((k) => { out.perGame[k] = r1(L.reduce((s, e) => s + errCount(e, k), 0) / n); });
    // serious errors (mistake/blunder/miss) by phase, from the mist list (your side only)
    const pe = { opening: 0, middlegame: 0, endgame: 0 }, pl = { opening: 0, middlegame: 0, endgame: 0 }, reach = { opening: 0, middlegame: 0, endgame: 0 };
    L.forEach((e) => {
      PHASES.forEach((p) => { if (e.phase && e.phase[e.you] && num(e.phase[e.you][p])) reach[p]++; });
      (Array.isArray(e.mist) ? e.mist : []).forEach((m) => {
        if (!m || m.side !== e.you || m.kind === 'inacc') return;
        const p = phaseOfMist(m, e); if (!p) return;
        pe[p]++; pl[p] += num(m.loss) ? m.loss : 0;
      });
    });
    PHASES.forEach((p) => { out.phaseErr[p] = { count: pe[p], perGame: r1(pe[p] / n), loss: Math.round(pl[p]), reached: reach[p] }; });
    ['w', 'b'].forEach((c) => { out.byColor[c] = groupStats(L.filter((e) => e.you === c)); });
    TCS.forEach((t) => { const s = L.filter((e) => tcOf(e) === t); if (s.length) out.byTime[t] = groupStats(s); });
    // openings: group by name, min 2 games
    const ob = new Map();
    L.forEach((e) => { const k = e.opening && String(e.opening).trim(); if (!k) return; if (!ob.has(k)) ob.set(k, []); ob.get(k).push(e); });
    const ops = [...ob].filter(([, l]) => l.length >= 2).map(([name, l]) => Object.assign({ name }, groupStats(l))).filter((o) => o.score != null);
    out.openings.all = ops;
    const byScore = ops.slice().sort((a, b) => a.score - b.score || (a.acc || 0) - (b.acc || 0) || b.n - a.n);
    // worst 3 + best 3, never the same opening in both lists (with fewer than 6, split them down the middle)
    const nw = Math.min(3, Math.floor(byScore.length / 2));
    out.openings.worst = byScore.slice(0, nw);
    out.openings.best = byScore.slice(nw).reverse().slice(0, 3);
    out.leak = leak(out);
    out.tips = tips(out);
    return out;
  }

  // the phase that costs the most: most lost win-% (falls back to error count, then lowest accuracy)
  function leak(s) {
    if (!s || !s.n) return null;
    const pe = s.phaseErr || {};
    let best = null;
    PHASES.forEach((p) => {
      const x = pe[p]; if (!x) return;
      const key = x.loss * 1000 + x.count;
      if (x.count > 0 && (!best || key > best.key)) best = { phase: p, key, perGame: x.perGame, count: x.count };
    });
    if (best) {
      const per = best.perGame >= 0.1 ? best.perGame.toFixed(1) : '<0.1';
      const word = best.perGame === 1 ? 'mistake' : 'mistakes';
      return { phase: best.phase, text: `Most of your lost points come in the ${best.phase}: ${per} ${word} per game.` };
    }
    let low = null;
    PHASES.forEach((p) => { if (num(s.phase[p]) && (!low || s.phase[p] < s.phase[low])) low = p; });
    if (low) return { phase: low, text: `No serious mistakes found. Your weakest phase is the ${low} at ${pct(s.phase[low])} accuracy.` };
    return null;
  }

  // three concrete tips, most urgent first
  function tips(s) {
    const c = [];
    const pg = (s && s.perGame) || {};
    if (s && s.n) {
      if (pg.blunder >= 0.3) c.push({ w: 60 + pg.blunder * 20, id: 'blunder', text: `Blunder check before every move: look at every check and capture your opponent could play next. You blunder ${pg.blunder.toFixed(1)} times per game.` });
      if (pg.miss >= 0.3) c.push({ w: 50 + pg.miss * 20, id: 'miss', text: `Look for your own checks, captures and threats first. You let ${pg.miss.toFixed(1)} winning chances per game slip; tactics puzzles train exactly this.` });
      if (pg.mistake >= 1) c.push({ w: 30 + pg.mistake * 10, id: 'mistake', text: `Slow down at critical moments (captures, open king, pieces under attack). You make ${pg.mistake.toFixed(1)} mistakes per game.` });
      const lk = s.leak && s.leak.phase;
      if (lk === 'opening') c.push({ w: 45, id: 'ph-opening', text: 'Learn the first 6 to 8 moves and the ideas of one opening for White and one for Black, then stick to them.' });
      if (lk === 'middlegame') c.push({ w: 40, id: 'ph-middlegame', text: 'In the middlegame, make a plan: find your worst-placed piece and improve it before starting an attack.' });
      if (lk === 'endgame') c.push({ w: 45, id: 'ph-endgame', text: 'Practise basic endgames: activate your king early and push passed pawns. The Learn page has endgame lessons.' });
      const w = s.byColor && s.byColor.w, b = s.byColor && s.byColor.b;
      if (w && b && w.games >= 3 && b.games >= 3 && Math.abs(w.score - b.score) >= 15) {
        const weak = w.score < b.score ? 'White' : 'Black', d = Math.abs(w.score - b.score);
        c.push({ w: 25 + d / 2, id: 'colour', text: `You score ${d} points less with ${weak}. Prepare one solid, simple opening to play with ${weak}.` });
      }
      const fast = ['bullet', 'blitz'].map((t) => s.byTime && s.byTime[t]).filter((x) => x && x.n >= 3 && num(x.acc));
      const slow = ['rapid', 'daily'].map((t) => s.byTime && s.byTime[t]).filter((x) => x && x.n >= 3 && num(x.acc));
      if (fast.length && slow.length) {
        const fa = avg(fast.map((x) => x.acc)), sa = avg(slow.map((x) => x.acc));
        if (sa - fa >= 8) c.push({ w: 20 + (sa - fa), id: 'time', text: `Your accuracy drops by ${Math.round(sa - fa)} points in fast games. Play more rapid games to build good habits, then speed up.` });
      }
      const wo = s.openings && s.openings.worst && s.openings.worst[0];
      if (wo && wo.score != null && wo.score < 40) c.push({ w: 22, id: 'opening-worst', text: `You score only ${wo.score}% in the ${wo.name}. Replay those games and look up the main ideas of that opening.` });
      if (num(s.acc) && s.acc < 70) c.push({ w: 15, id: 'acc', text: 'Use more of your clock: before you move, ask "what does my opponent want?"' });
    }
    const fill = [
      { w: 3, id: 'g-review', text: 'Review every game you lose: find the one move where things went wrong.' },
      { w: 2, id: 'g-puzzles', text: 'Solve a few puzzles every day to sharpen your tactical vision.' },
      { w: 1, id: 'g-cct', text: 'Before every move, look at checks, captures and threats for both sides.' },
    ];
    c.sort((a, b) => b.w - a.w);
    const seen = new Set(), out = [];
    c.concat(fill).forEach((t) => { if (out.length < 3 && !seen.has(t.id)) { seen.add(t.id); out.push(t); } });
    return out.map((t) => ({ id: t.id, text: t.text }));
  }

  // last `max` analysed games, oldest first: [{gid, date, acc, label}]
  function accuracySeries(entries, max) {
    return mine(entries).filter((e) => num(accOf(e))).slice(0, max || 30).reverse()
      .map((e) => ({ gid: e.gid, date: when(e), acc: Math.round(accOf(e) * 10) / 10, outcome: outcomeOf(e), opp: e.opp || null }));
  }

  // chess.com rating history from Store.history records: {blitz:[{date, rating, id}], ...} oldest first, only classes with points
  function ratingSeries(records) {
    const out = {};
    (Array.isArray(records) ? records : []).forEach((r) => {
      if (!r || r.mode !== 'import' || r.src !== 'chess.com' || (r.color !== 'w' && r.color !== 'b')) return;
      const rating = Number(r.color === 'w' ? r.wElo : r.bElo);
      if (!isFinite(rating) || rating <= 0 || !num(r.date)) return;
      const tc = TCS.includes(r.timeClass) ? r.timeClass : 'other';
      (out[tc] = out[tc] || []).push({ date: r.date, rating, id: r.id });
    });
    Object.keys(out).forEach((k) => out[k].sort((a, b) => a.date - b.date));
    return out;
  }

  // Store.history records with a PGN and no saved analysis, newest first
  function pending(records, analysedIds) {
    const has = analysedIds instanceof Set ? analysedIds : new Set(analysedIds || []);
    return (Array.isArray(records) ? records : []).filter((r) => r && r.id && r.pgn && !r.variant && !has.has(r.id) && (typeof r.moves !== 'number' || r.moves >= 2))
      .slice().sort((a, b) => (b.date || 0) - (a.date || 0));
  }

  // ------------------------------------------------------------------ SVG charts (strings; colours come from CSS classes / variables)
  const W = 320, PAD = { l: 34, r: 10, t: 10, b: 22 };
  function niceRange(lo, hi, pad) {
    if (lo === hi) { lo -= pad; hi += pad; }
    const span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / 3)));
    const st = [1, 2, 5, 10].map((m) => m * step).find((s) => span / s <= 5) || step * 10;
    return { lo: Math.floor(lo / st) * st, hi: Math.ceil(hi / st) * st, step: st };
  }
  const fmtDate = (ms) => { const d = new Date(ms); return isNaN(d) ? '' : `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`; };

  // series: [{name, cls, pts:[{x, y, href?, tip?}]}]; opts: {id, title, desc, h, yMin, yMax, xLabels:[{x, text}], yFmt, link}
  function lineChart(series, opts) {
    opts = opts || {};
    const H = opts.h || 170, id = esc(opts.id || 'ch');
    const pts = [].concat(...series.map((s) => s.pts));
    if (!pts.length) return '';
    let yl = Math.min(...pts.map((p) => p.y)), yh = Math.max(...pts.map((p) => p.y));
    if (num(opts.yMin)) yl = Math.min(yl, opts.yMin); if (num(opts.yMax)) yh = Math.max(yh, opts.yMax);
    const R = niceRange(yl, yh, opts.pad || 10);
    if (num(opts.clampLo)) R.lo = Math.max(R.lo, opts.clampLo); if (num(opts.clampHi)) R.hi = Math.min(R.hi, opts.clampHi);
    const xs = pts.map((p) => p.x), xl = Math.min(...xs), xh = Math.max(...xs);
    const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
    const X = (x) => PAD.l + (xh === xl ? iw / 2 : ((x - xl) / (xh - xl)) * iw);
    const Y = (y) => PAD.t + ih - ((y - R.lo) / (R.hi - R.lo || 1)) * ih;
    const f = (v) => Math.round(v * 10) / 10;
    let g = '';
    for (let v = R.lo; v <= R.hi + 1e-9; v += R.step) g += `<line class="ins-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${f(Y(v))}" y2="${f(Y(v))}"/><text class="ins-ax" x="${PAD.l - 5}" y="${f(Y(v)) + 3.5}" text-anchor="end">${esc(opts.yFmt ? opts.yFmt(v) : v)}</text>`;
    (opts.xLabels || []).forEach((l) => { g += `<text class="ins-ax" x="${f(X(l.x))}" y="${H - 6}" text-anchor="${l.anchor || 'middle'}">${esc(l.text)}</text>`; });
    series.forEach((s, si) => {
      const cls = esc(s.cls || 'ins-s' + si);
      if (s.pts.length > 1) g += `<polyline class="ins-line ${cls}" fill="none" points="${s.pts.map((p) => f(X(p.x)) + ',' + f(Y(p.y))).join(' ')}"/>`;
      s.pts.forEach((p) => {
        const dot = `<circle class="ins-dot ${cls}${p.dcls ? ' ' + esc(p.dcls) : ''}" cx="${f(X(p.x))}" cy="${f(Y(p.y))}" r="${p.href ? 4.5 : 3}"><title>${esc(p.tip || '')}</title></circle>`;
        g += p.href ? `<a href="${esc(p.href)}" class="ins-pt" aria-label="${esc(p.tip || '')}">${p.href ? `<circle class="ins-hit" cx="${f(X(p.x))}" cy="${f(Y(p.y))}" r="12"/>` : ''}${dot}</a>` : dot;
      });
    });
    return `<svg class="ins-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMidYMid meet"><title id="${id}-t">${esc(opts.title || '')}</title><desc id="${id}-d">${esc(opts.desc || '')}</desc>${g}</svg>`;
  }

  // horizontal bars; rows: [{label, value (0..100) | null, text?, cls?}] or stacked: [{label, parts:[{v, cls, text}]}]
  function barChart(rows, opts) {
    opts = opts || {};
    const id = esc(opts.id || 'bar'), rh = 26, LW = opts.labelW || 84, H = rows.length * rh + 6, bw = W - LW - 44;
    let g = '';
    rows.forEach((r, i) => {
      const y = 3 + i * rh;
      g += `<text class="ins-lbl" x="${LW - 6}" y="${y + 15}" text-anchor="end">${esc(r.label)}</text><rect class="ins-track" x="${LW}" y="${y + 4}" width="${bw}" height="14" rx="4"/>`;
      if (r.parts) {
        const tot = r.parts.reduce((s, p) => s + (p.v || 0), 0) || 1; let x = LW;
        r.parts.forEach((p) => { const w = (p.v / tot) * bw; if (w > 0) g += `<rect class="${esc(p.cls)}" x="${Math.round(x * 10) / 10}" y="${y + 4}" width="${Math.round(w * 10) / 10}" height="14"><title>${esc(p.text || '')}</title></rect>`; x += w; });
        g += `<text class="ins-val" x="${W - 4}" y="${y + 15}" text-anchor="end">${esc(r.text || '')}</text>`;
      } else {
        const v = num(r.value) ? Math.max(0, Math.min(100, r.value)) : 0;
        g += `<rect class="ins-bar ${esc(r.cls || '')}" x="${LW}" y="${y + 4}" width="${Math.round((v / 100) * bw * 10) / 10}" height="14" rx="4"/><text class="ins-val" x="${W - 4}" y="${y + 15}" text-anchor="end">${esc(r.text != null ? r.text : pct(r.value))}</text>`;
      }
    });
    return `<svg class="ins-svg bars" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${esc(opts.title || '')}</title><desc id="${id}-d">${esc(opts.desc || '')}</desc>${g}</svg>`;
  }

  // x-axis labels for a date-indexed chart: first, middle, last
  function dateLabels(xs, toDate) {
    if (!xs.length) return [];
    const pick = xs.length > 2 ? [0, Math.floor((xs.length - 1) / 2), xs.length - 1] : xs.length === 2 ? [0, 1] : [0];
    return pick.map((i, j) => ({ x: xs[i], text: fmtDate(toDate ? toDate(xs[i], i) : xs[i]), anchor: pick.length > 1 && j === 0 ? 'start' : j === pick.length - 1 && pick.length > 1 ? 'end' : 'middle' }));
  }

  const api = { PHASES, TCS, TC_NAME, esc, outcomeOf, accOf, summary, leak, tips, accuracySeries, ratingSeries, pending, lineChart, barChart, dateLabels, fmtDate, groupStats, mine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.InsightsCore = api;
})(typeof window !== 'undefined' ? window : this);
