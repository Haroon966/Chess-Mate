// insights.js: the "Insights" page (insights.html, <body data-page="insights">).
// 0. The week: your most common mistake, whether it is getting rarer, and those positions to practise (weekly-core.js, weekly.js).
// 1. Weakness report from saved analyses (AnalysisStore, Contract A): accuracy + trend, results, phases, colours, time classes,
//    openings, the biggest leak and three tips. All maths lives in insights-core.js (pure, node-tested by test_insights.js).
// 2. Charts (inline SVG, no libraries): accuracy over time (tap a dot to open the game), results by time class, phase accuracy,
//    chess.com rating history from imported games. Each chart has <title>/<desc> plus a visually hidden table.
// 3. Batch analysis: analyse the most recent games without a saved analysis, one after another, with the built-in engine (ReviewPool)
//    at the "quick" level; cancellable, keeps the screen awake, warns before leaving, skips a broken game.
(function () {
  'use strict';
  const W = window, D = document;
  const root = D.getElementById('pgRoot');
  const IC = W.InsightsCore;
  const esc = IC ? IC.esc : (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, c, l) => (W.Icon ? W.Icon(n, c, l) : '');
  const toast = (t) => { if (W.Shell && Shell.toast) Shell.toast(t); };
  const LEAD = 'What your analysed games say about your play: where you lose points and what to work on next.';
  const HEAD = W.Shell && Shell.head ? Shell.head('Insights', { back: 'history.html', backLabel: 'Back to My Games', acts: [{ href: 'import.html', icon: 'cloud-download', label: 'Import games' }], lead: LEAD })
    : '<h1>Insights</h1><p class="lead">' + LEAD + '</p>';
  const QUICK = { depth: 4, time: 700 }; // review-ui.js rvParams('quick') for the built-in engine
  const BATCH_LIST = 20;

  if (!root) { const m = D.createElement('main'); m.textContent = 'Could not load Insights. Reload the page.'; D.body.appendChild(m); return; }
  if (!IC || !W.Store || !W.AnalysisStore) {
    root.innerHTML = HEAD + '<div class="uiempty card" role="alert">' + ic('triangle-alert') + '<p>Could not load Insights. Reload the page.</p><div class="btnrow"><button type="button" class="btn primary" id="insReload">Reload</button></div></div>';
    D.getElementById('insReload').onclick = () => location.reload();
    D.documentElement.dataset.ready = 'insights';
    return;
  }
  const AS = W.AnalysisStore;

  const pct = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v) + '%' : '–');
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const date = (ms) => { try { return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } };
  const tcName = (t) => IC.TC_NAME[t] || cap(t || 'other');
  const hint = (t) => `<p class="ins-hint">${ic('info')} ${esc(t)}</p>`;
  // in a box: a table itself cannot be made 1 px wide and would make the page wider than the phone
  const srTable = (caption, head, rows) => `<div class="sr-only"><table><caption>${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  let entries = [], batch = null; // batch = {queue, i, cancel, pool, notes, done, wake}

  // ------------------------------------------------------------------ data
  function load() {
    let l = []; try { l = AS.list() || []; } catch (e) { l = []; }
    entries = Array.isArray(l) ? l : [];
  }
  function history() { try { return W.Store.history.list(); } catch (e) { return []; } }
  function pendingGames() { return IC.pending(history(), new Set(entries.map((e) => e && e.gid))); }

  // ------------------------------------------------------------------ render
  function render() {
    load();
    const S = IC.summary(entries);
    let h = HEAD + weekly();
    if (!S.n) h += empty(S);
    else h += overview(S) + leakCard(S) + accChart() + phaseCard(S) + timeCard(S) + colourCard(S) + openingsCard(S);
    h += myRatingCard() + ratingCard();
    h += `<section class="card ins-batch" id="insBatch" aria-labelledby="insBatchH"></section>`;
    root.innerHTML = h;
    renderBatch();
    const rest = D.getElementById('wkRest'); if (rest) rest.onclick = () => { const ids = new Set(week.open); start(pendingGames().filter((r) => ids.has(r.id))); };
    if (!(batch && !batch.done) && W.WeeklyView) WeeklyView.fill(render); // older analyses: work out the causes, then draw again
    D.documentElement.dataset.ready = 'insights';
  }

  let week = null;
  function weekly() { // the week on top (weekly-core.js, weekly.js)
    if (!W.WeeklyCore || !W.WeeklyView) return '';
    try { week = WeeklyCore.report({ totals: W.Store.getJSON(WeeklyCore.KEY, {}), records: history(), now: Date.now() }); return WeeklyView.html(week, week.top ? WeeklyCore.positions(entries, week.top.code, week.from, week.to).map((x) => Object.assign(x, { gone: !W.Store.history.get(x.gid) })) : []); } catch (e) { return ''; }
  }

  function empty(S) { // shared empty state (ui-kit .uiempty): icon, one line, the explanation, the two ways to get analysed games
    const two = S.total ? `<span class="sub">You have ${S.total} analysed two-player game${S.total === 1 ? '' : 's'}; insights need games where you played one side.</span>` : '';
    const pic = W.Shell && Shell.art ? Shell.art('chart') : '';
    return `<section class="card ins-empty uiempty${pic ? ' has-art' : ''}">${pic || ic('chart-line')}<p>No analysed games yet</p>
<span class="sub">Insights look at your analysed games and show where you lose points: in the opening, middlegame or endgame, with which colour, in which time control and in which openings.</span>${two}
<div class="btnrow"><a class="btn primary" href="import.html">${ic('cloud-download')} Import games</a><a class="btn" href="#insBatch" id="insGoBatch">${ic('cpu')} Analyse your games</a></div></section>`;
  }

  function overview(S) {
    const t = S.trend;
    const trend = t ? `<span class="ins-trend ${t.delta > 0.5 ? 'up' : t.delta < -0.5 ? 'down' : ''}">${ic(t.delta > 0.5 ? 'trending-up' : t.delta < -0.5 ? 'trending-down' : 'minus')} ${t.delta > 0 ? '+' : ''}${t.delta.toFixed(1)}</span>` : '';
    const trendTxt = t ? `Last 10 games: ${t.recent}% vs ${t.prev}% in the 10 before.` : 'Analyse 13 or more games to see a trend.';
    const w = S.wdl, tot = w.win + w.draw + w.loss || 1;
    return `<section class="card" aria-labelledby="insOvH"><h2 id="insOvH">${ic('gauge')} Overview</h2>
<div class="ins-tiles">
  <div class="ins-tile"><b>${pct(S.acc)}${trend}</b><span>Average accuracy</span></div>
  <div class="ins-tile"><b>${S.n}</b><span>Games analysed</span></div>
  <div class="ins-tile"><b>${S.score == null ? '–' : S.score + '%'}</b><span>Score</span></div>
</div>
<p class="sub ins-note">${esc(trendTxt)}</p>
<div class="ins-wdl" role="img" aria-label="${w.win} wins, ${w.draw} draws, ${w.loss} losses">
  <i class="win" style="flex:${w.win}"></i><i class="draw" style="flex:${w.draw}"></i><i class="loss" style="flex:${w.loss}"></i>
</div>
<div class="ins-legend"><span><i class="win"></i>${w.win} won (${Math.round((w.win / tot) * 100)}%)</span><span><i class="draw"></i>${w.draw} drawn</span><span><i class="loss"></i>${w.loss} lost</span></div>
<div class="ins-tiles ins-err">
  <div class="ins-tile"><b>${S.perGame.blunder.toFixed(1)}</b><span>Blunders / game</span></div>
  <div class="ins-tile"><b>${S.perGame.mistake.toFixed(1)}</b><span>Mistakes / game</span></div>
  <div class="ins-tile"><b>${S.perGame.miss.toFixed(1)}</b><span>Misses / game</span></div>
</div></section>`;
  }

  function leakCard(S) {
    const lk = S.leak;
    return `<section class="card ins-leak" aria-labelledby="insLeakH"><h2 id="insLeakH">${ic('target')} Biggest leak</h2>
${lk ? `<p class="ins-big">${esc(lk.text)}</p>` : '<p>Not enough data yet.</p>'}
<h3>${ic('lightbulb')} What to work on</h3><ol class="ins-tips">${S.tips.map((t) => `<li>${esc(t.text)}</li>`).join('')}</ol>
<div class="btnrow"><a class="btn sm" href="mistakes.html">${ic('repeat')} Practise your mistakes</a><a class="btn sm" href="puzzles.html${lk ? '?tag=' + lk.phase : ''}">${ic('puzzle')} ${lk ? cap(lk.phase) + ' puzzles' : 'Puzzles'}</a></div></section>`;
  }

  function accChart() {
    const ser = IC.accuracySeries(entries, 30);
    let body;
    if (ser.length < 2) body = hint('Analyse at least 2 games to see your accuracy over time.');
    else {
      const pts = ser.map((p, i) => ({ x: i, y: p.acc, href: 'game.html?review=' + encodeURIComponent(p.gid), tip: `${date(p.date)}${p.opp ? ' vs ' + p.opp : ''}: ${p.acc}%${p.outcome ? ' (' + p.outcome + ')' : ''}`, dcls: p.outcome ? 'o-' + p.outcome : '' }));
      const lo = Math.min(...ser.map((p) => p.acc)), hi = Math.max(...ser.map((p) => p.acc));
      body = IC.lineChart([{ name: 'Accuracy', cls: 'ins-s0', pts }], { id: 'insAcc', h: 180, clampLo: 0, clampHi: 100, pad: 5, yFmt: (v) => v + '%',
        title: `Accuracy over your last ${ser.length} analysed games`, desc: `From ${lo}% to ${hi}%; the latest game was ${ser[ser.length - 1].acc}%. Each dot opens that game's review.`,
        xLabels: IC.dateLabels(pts.map((p) => p.x), (x) => ser[x].date) })
        + `<div class="ins-legend"><span><i class="win"></i>Win</span><span><i class="draw"></i>Draw</span><span><i class="loss"></i>Loss</span><span class="dim">Tap a dot to open the game</span></div>`
        + srTable('Accuracy per game', ['Date', 'Opponent', 'Accuracy', 'Result'], ser.map((p) => [date(p.date), p.opp || '', p.acc + '%', p.outcome || '']));
    }
    return `<section class="card" aria-labelledby="insAccH"><h2 id="insAccH">${ic('chart-line')} Accuracy over time</h2>${body}</section>`;
  }

  function phaseCard(S) {
    const rows = IC.PHASES.map((p) => ({ label: cap(p), value: S.phase[p], cls: S.leak && S.leak.phase === p ? 'leak' : '' }));
    const have = rows.filter((r) => r.value != null).length;
    const pe = S.phaseErr;
    const body = have < 1 ? hint('No phase data yet.')
      : IC.barChart(rows, { id: 'insPh', title: 'Accuracy by game phase', desc: rows.map((r) => `${r.label} ${pct(r.value)}`).join(', ') })
        + `<p class="sub ins-note">Serious errors per game: ${IC.PHASES.map((p) => `${cap(p)} ${pe[p].perGame.toFixed(1)}`).join(', ')}</p>`
        + srTable('Accuracy by phase', ['Phase', 'Accuracy', 'Serious errors per game'], IC.PHASES.map((p) => [cap(p), pct(S.phase[p]), pe[p].perGame.toFixed(1)]));
    return `<section class="card" aria-labelledby="insPhH"><h2 id="insPhH">${ic('route')} Game phases</h2>${body}</section>`;
  }

  function wdlRows(groups) {
    return groups.map(([label, g]) => ({ label, parts: [{ v: g.win, cls: 'ins-win', text: `${g.win} won` }, { v: g.draw, cls: 'ins-draw', text: `${g.draw} drawn` }, { v: g.loss, cls: 'ins-loss', text: `${g.loss} lost` }], text: g.score == null ? '–' : g.score + '%' }));
  }
  function timeCard(S) {
    const groups = IC.TCS.filter((t) => S.byTime[t]).map((t) => [tcName(t), S.byTime[t]]);
    const body = groups.length < 1 ? hint('No time-control data yet.')
      : IC.barChart(wdlRows(groups), { id: 'insTc', labelW: 70, title: 'Results by time control', desc: groups.map(([l, g]) => `${l}: ${g.win} won, ${g.draw} drawn, ${g.loss} lost`).join('; ') })
        + `<div class="ins-legend"><span><i class="win"></i>Won</span><span><i class="draw"></i>Drawn</span><span><i class="loss"></i>Lost</span><span class="dim">% = score</span></div>`
        + srTable('Results by time control', ['Time control', 'Games', 'Won', 'Drawn', 'Lost', 'Score', 'Accuracy'], groups.map(([l, g]) => [l, g.n, g.win, g.draw, g.loss, g.score == null ? '–' : g.score + '%', pct(g.acc)]))
        + `<ul class="ins-mini">${groups.map(([l, g]) => `<li><b>${esc(l)}</b> ${g.n} game${g.n === 1 ? '' : 's'}, accuracy ${pct(g.acc)}</li>`).join('')}</ul>`;
    return `<section class="card" aria-labelledby="insTcH"><h2 id="insTcH">${ic('timer')} By time control</h2>${body}</section>`;
  }
  function colourCard(S) {
    const c = (k, name) => { const g = S.byColor[k]; return `<div class="ins-col ${k}"><span class="ins-pc" aria-hidden="true"></span><div><b>${name}</b><span>${g.n} game${g.n === 1 ? '' : 's'}, score ${g.score == null ? '–' : g.score + '%'}, accuracy ${pct(g.acc)}</span></div></div>`; };
    return `<section class="card" aria-labelledby="insColH"><h2 id="insColH">${ic('scale')} By colour</h2><div class="ins-cols">${c('w', 'White')}${c('b', 'Black')}</div></section>`;
  }
  function openingsCard(S) {
    const o = S.openings;
    if (!o.all.length) return `<section class="card" aria-labelledby="insOpH"><h2 id="insOpH">${ic('book-open')} Openings</h2>${hint('Openings show up once you have 2 or more analysed games in the same opening (imported chess.com games carry the opening name).')}</section>`;
    const li = (x) => `<li><span class="nm">${esc(x.name)}</span><span class="st">${x.n} games, ${x.win}/${x.draw}/${x.loss}, <b>${x.score}%</b>${x.acc != null ? ', ' + pct(x.acc) + ' acc.' : ''}</span></li>`;
    return `<section class="card" aria-labelledby="insOpH"><h2 id="insOpH">${ic('book-open')} Openings</h2>
${o.worst.length ? `<h3 class="bad">${ic('trending-down')} Your weakest</h3><ul class="ins-ops">${o.worst.map(li).join('')}</ul>` : ''}
${o.best.length ? `<h3 class="good">${ic('trending-up')} Your best</h3><ul class="ins-ops">${o.best.map(li).join('')}</ul>` : ''}
<p class="sub ins-note">Score = points per game (win 1, draw ½). W/D/L shown as won/drawn/lost.</p></section>`;
  }

  // your own game rating from bot games (rating.js): the current value, record and a chart of every rated game
  function myRatingCard() {
    if (!W.Rating) return '';
    let s; try { s = W.Rating.state(); } catch (e) { return ''; }
    const H = `<section class="card" aria-labelledby="insMyH"><h2 id="insMyH">${ic('trending-up')} Your rating</h2>`;
    if (!s.n) return H + hint('Finish a game against any bot to get your own rating. It goes up when you win and down when you lose, more for stronger bots.') + `<div class="btnrow"><a class="btn sm primary" href="play.html">${ic('bot')} Play a bot</a></div></section>`;
    // x = game number (several games a day would bunch up on a time axis); point 0 = the rating before the first game shown
    const off = s.n - s.pts.length;
    const pts = s.pts.map((p, i) => ({ x: off + i + 1, y: Math.round(p.r), tip: `Game ${off + i + 1}: ${Math.round(p.r)} after a ${p.res === 1 ? 'win' : p.res === 0 ? 'loss' : 'draw'} vs ${p.elo} on ${date(p.t)}` }));
    const first = pts.length ? Math.round(s.pts[0].r - s.pts[0].d) : W.Rating.core.START;
    if (pts.length) pts.unshift({ x: off, y: first, tip: off ? `Before game ${off + 1}: ${first}` : `Start ${first}` });
    const sug = W.Rating.suggest(s), prov = s.n < W.Rating.PROV;
    const chart = pts.length >= 2 ? IC.lineChart([{ name: 'Rating', cls: 'ins-tc-rapid', pts }], { id: 'insMy', h: 170, pad: 20, title: 'Your rating over your bot games', desc: `From ${first} to ${Math.round(s.r)} over ${s.pts.length} rated games.`, xLabels: [{ x: pts[0].x, text: off ? 'Game ' + off : 'Start', anchor: 'start' }, { x: pts[pts.length - 1].x, text: 'Game ' + pts[pts.length - 1].x, anchor: 'end' }] }) : '';
    return H + `<div class="ins-tiles"><div class="ins-tile"><b id="insMyR">${esc(W.Rating.fmt(s))}</b><span>Rating</span></div><div class="ins-tile"><b>${s.n}</b><span>Rated games</span></div><div class="ins-tile"><b>${prov ? `${s.w}/${s.d}/${s.l}` : Math.round(s.best)}</b><span>${prov ? 'Won/drawn/lost' : 'Best'}</span></div></div>`
      + chart
      + `<p class="sub ins-note">${prov ? `Provisional (marked ?) until you finish ${W.Rating.PROV} bot games; early games move it more. ` : ''}Only games against the bots count.${sug ? ` A good next opponent: ${esc(sug.name)} (${sug.elo}).` : ''}</p></section>`;
  }

  function ratingCard() {
    const R = IC.ratingSeries(history());
    const keys = IC.TCS.filter((k) => R[k] && R[k].length >= 2);
    let body;
    if (!keys.length) body = hint(Object.keys(R).length ? 'Import at least 2 chess.com games in the same time control to see your rating history.' : 'Import your chess.com games to see your rating history here.')
      + (Object.keys(R).length ? '' : `<div class="btnrow"><a class="btn sm" href="import.html">${ic('cloud-download')} Import games</a></div>`);
    else {
      const series = keys.map((k) => ({ name: tcName(k), cls: 'ins-tc-' + k, pts: R[k].map((p) => ({ x: p.date, y: p.rating, tip: `${tcName(k)} ${p.rating} on ${date(p.date)}` })) }));
      const xs = [].concat(...series.map((s) => s.pts.map((p) => p.x))).sort((a, b) => a - b);
      const summ = keys.map((k) => { const a = R[k]; return `${tcName(k)} ${a[0].rating} to ${a[a.length - 1].rating}`; }).join('; ');
      body = IC.lineChart(series, { id: 'insRt', h: 180, pad: 20, title: 'chess.com rating history by time control', desc: `${summ}, over ${xs.length} imported games.`, xLabels: IC.dateLabels([xs[0], xs[xs.length - 1]].filter((x, i, a) => a.indexOf(x) === i)) })
        + `<div class="ins-legend">${keys.map((k) => { const a = R[k]; return `<span><i class="ins-tc-${k}"></i>${esc(tcName(k))} <b>${a[a.length - 1].rating}</b></span>`; }).join('')}</div>`
        + `<p class="sr-only">${esc(summ)}.</p>`;
    }
    return `<section class="card" aria-labelledby="insRtH"><h2 id="insRtH">${ic('trending-up')} chess.com rating history</h2><p class="sub ins-note">From the chess.com games you imported (your rating at the time of each game).</p>${body}</section>`;
  }

  // ------------------------------------------------------------------ batch analysis
  function recLabel(r) {
    const you = r.color === 'w' || r.color === 'b' ? r.color : null;
    let opp = r.opp || (you === 'w' ? r.black : you === 'b' ? r.white : null);
    if (!opp && r.mode === 'bot' && r.bot && (W.BOTS || W.botById)) { const b = W.botById ? W.botById(r.bot) : W.BOTS.find((x) => x.id === r.bot); if (b) opp = b.name; }
    if (!opp) opp = r.mode === 'two' ? 'Two players' : r.white && r.black ? `${r.white} vs ${r.black}` : 'Opponent';
    const src = r.mode === 'import' ? (r.src === 'chess.com' ? 'chess.com' : r.src === 'lichess' ? 'Lichess' : r.src === 'camera' ? 'Camera' : 'PGN') : r.mode === 'bot' ? 'vs bot' : 'local';
    return { opp, sub: [date(r.date), r.timeClass ? tcName(r.timeClass) : '', r.result || '', src].filter(Boolean).join(', ') };
  }

  // one game of the picker: the shared GameRow (game-row.js) with a checkbox; falls back to a plain label without game-row.js
  function pickRow(r) {
    if (W.GameRow) {
      const m = W.GameRow.fromHistory(r, { bots: W.BOTS || [], tcOf: W.Shell && Shell.tcOf });
      if (!m.tc && r.timeClass) m.tc = tcName(r.timeClass);
      return W.GameRow.html(m, { main: { tag: 'label', value: r.id }, srcTag: r.mode === 'import' });
    }
    const lb = recLabel(r);
    return `<label class="ins-pickrow"><input type="checkbox" value="${esc(r.id)}"><span><b>${esc(lb.opp)}</b><small>${esc(lb.sub)}</small></span></label>`;
  }

  function renderBatch() {
    const box = D.getElementById('insBatch'); if (!box) return;
    if (batch && !batch.done) return paintRun(box);
    const P = pendingGames();
    const notes = batch && batch.notes && batch.notes.length ? `<ul class="ins-notes" role="status">${batch.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
    let h = `<h2 id="insBatchH">${ic('cpu')} Analyse your recent games</h2>`;
    if (!P.length) {
      const eI = history().length ? 'circle-check' : 'inbox', eL = history().length ? 'All your saved games are analysed.' : 'No saved games yet.', eS = 'Play a game or import games to analyse more.';
      const eB = `<a class="btn sm" href="import.html">${ic('cloud-download')} Import games</a><a class="btn sm" href="play.html">${ic('play')} Play</a>`;
      h += notes + (W.Shell && Shell.empty ? Shell.empty(eI, eL, eB, eS) : `<div class="uiempty">${ic(eI)}<p>${eL}</p><span class="sub">${eS}</span><div class="btnrow">${eB}</div></div>`);
      box.innerHTML = h; return;
    }
    const L = P.slice(0, BATCH_LIST);
    h += `${notes}<p class="sub">${P.length} game${P.length === 1 ? '' : 's'} without an analysis. The quick analysis runs on this device, about 15–40 seconds per game.</p>
<div class="btnrow"><button type="button" class="btn primary" data-n="5">${ic('play')} Analyse last ${Math.min(5, P.length)}</button>${P.length > 5 ? `<button type="button" class="btn" data-n="10">Analyse last ${Math.min(10, P.length)}</button>` : ''}</div>
<fieldset class="ins-pick"><legend>Or choose games</legend><div class="grlist">${L.map((r) => pickRow(r)).join('')}</div>
${P.length > L.length ? `<p class="sub">Showing the newest ${L.length}.</p>` : ''}
<div class="btnrow"><button type="button" class="btn" id="insRunSel" disabled>${ic('list-checks')} Analyse selected</button></div></fieldset>`;
    box.innerHTML = h;
    box.querySelectorAll('button[data-n]').forEach((b) => { b.onclick = () => start(P.slice(0, +b.dataset.n)); });
    const sel = box.querySelector('#insRunSel');
    const picked = () => [...box.querySelectorAll('.ins-pick input:checked')].map((x) => x.value);
    box.querySelectorAll('.ins-pick input').forEach((x) => { x.onchange = () => { const n = picked().length; sel.disabled = !n; sel.innerHTML = `${ic('list-checks')} Analyse selected${n ? ' (' + n + ')' : ''}`; }; });
    sel.onclick = () => { const ids = new Set(picked()); start(P.filter((r) => ids.has(r.id))); };
  }

  function paintRun(box) {
    const b = batch, N = b.queue.length, cur = b.queue[b.i], lb = cur ? recLabel(cur) : null;
    const overall = Math.round(((b.i + (b.p || 0)) / N) * 100);
    if (!box.querySelector('#insRunBar')) {
      box.innerHTML = `<h2 id="insBatchH">${ic('cpu')} Analysing your games…</h2>
<p class="ins-run" id="insRunTxt" role="status" aria-live="polite"></p>
<div class="ins-prog" role="progressbar" aria-label="Overall progress" aria-valuemin="0" aria-valuemax="100" id="insRunPb"><i id="insRunBar"></i></div>
<p class="sub" id="insRunSub"></p>
<div class="ins-prog sm" aria-hidden="true"><i id="insGameBar"></i></div>
<p class="sub">Keep this page open. You can use other apps, but the analysis may pause in the background.</p>
<div class="btnrow"><button type="button" class="btn danger" id="insCancel">${ic('x')} Cancel</button></div>`;
      box.querySelector('#insCancel').onclick = cancel;
    }
    D.getElementById('insRunTxt').textContent = cur ? `Game ${b.i + 1} of ${N}` : 'Finishing…';
    D.getElementById('insRunSub').textContent = lb ? `${lb.opp}, ${lb.sub}, ${Math.round((b.p || 0) * 100)}%` : '';
    D.getElementById('insRunBar').style.transform = `scaleX(${overall / 100})`;
    D.getElementById('insRunPb').setAttribute('aria-valuenow', overall);
    D.getElementById('insGameBar').style.transform = `scaleX(${Math.round((b.p || 0) * 100) / 100})`;
  }

  let blobUrl = null;
  function workerUrl() { // same as review-ui.js rvWorkerUrl(): file:// cannot load bot-worker.js, so use the bundled worker source as a blob
    if (location.protocol === 'file:' && W.WORKER_SRC) { try { return blobUrl || (blobUrl = URL.createObjectURL(new Blob([W.WORKER_SRC], { type: 'text/javascript' }))); } catch (e) {} }
    return 'bot-worker.js';
  }
  const onLeave = (e) => { if (batch && !batch.done) { e.preventDefault(); e.returnValue = ''; return ''; } };
  async function wakeOn() { try { if (navigator.wakeLock && navigator.wakeLock.request && batch) batch.wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
  function wakeOff() { try { if (batch && batch.wake) batch.wake.release(); } catch (e) {} if (batch) batch.wake = null; }
  const onVis = () => { if (D.visibilityState === 'visible' && batch && !batch.done && !batch.wake) wakeOn(); };

  function start(list) {
    if (!list.length || (batch && !batch.done)) return;
    if (!W.ReviewPool || !W.ReviewCore || !W.PGN || !W.Chess) { toast('The engine could not load. Reload the page.'); return; }
    batch = { queue: list.slice(), i: 0, p: 0, notes: [], ok: 0, done: false, cancelled: false, pool: null, wake: null };
    W.addEventListener('beforeunload', onLeave);
    D.addEventListener('visibilitychange', onVis);
    wakeOn();
    const box = D.getElementById('insBatch'); if (box) { box.innerHTML = ''; paintRun(box); box.scrollIntoView({ block: 'center' }); const c = D.getElementById('insCancel'); if (c) c.focus(); }
    next();
  }
  function cancel() {
    if (!batch || batch.done) return;
    batch.cancelled = true;
    try { if (batch.pool) batch.pool.cancel(); } catch (e) {}
  }
  function finish() {
    const b = batch; b.done = true; wakeOff();
    W.removeEventListener('beforeunload', onLeave); D.removeEventListener('visibilitychange', onVis);
    const skipped = b.notes.length;
    b.notes.unshift(b.cancelled ? `Cancelled. ${b.ok} game${b.ok === 1 ? '' : 's'} analysed.` : `Done: ${b.ok} game${b.ok === 1 ? '' : 's'} analysed${skipped ? `, ${skipped} skipped` : ''}.`);
    toast(b.notes[0]);
    render();
    const h = D.getElementById('insBatchH'); if (h) { h.tabIndex = -1; try { h.focus({ preventScroll: true }); } catch (e) {} }
  }
  function paint() { const box = D.getElementById('insBatch'); if (box && batch && !batch.done) paintRun(box); }

  function next() {
    const b = batch;
    if (b.cancelled || b.i >= b.queue.length) return finish();
    const rec = b.queue[b.i]; b.p = 0; paint();
    const skip = (why) => { b.notes.push(`Skipped ${recLabel(rec).opp} (${date(rec.date)}): ${why}`); b.i++; setTimeout(next, 0); };
    let states, mv;
    try {
      const g = PGN.parse(rec.pgn);
      if (!g || g.error || !g.start) return skip(g && g.error ? g.error : 'could not read the moves');
      mv = g.moves || [];
      if (mv.length < 2) return skip('too few moves');
      states = [g.start]; mv.forEach((m) => states.push(Chess.apply(states[states.length - 1], m)));
    } catch (e) { return skip('could not read the moves'); }
    let pool;
    try { pool = b.pool = ReviewPool.run({ states, time: QUICK.time, depth: QUICK.depth, multipv: 3, workerUrl: workerUrl(), onProgress: (p) => { b.p = p; paint(); } }); }
    catch (e) { return skip('the engine failed'); }
    pool.promise.then((res) => {
      b.pool = null;
      if (b.cancelled || !Array.isArray(res)) { if (!b.cancelled) return skip('the engine failed'); return finish(); }
      try {
        const you = rec.mode === 'two' ? null : rec.color === 'w' || rec.color === 'b' ? rec.color : null;
        const rc = ReviewCore.build(states, mv, res, { youColor: you, sanFull: PGN.sanFull, Chess });
        const entry = AS.build({ gid: rec.id, rec, states, mv, res, rc, you, lvl: 'quick', engine: 'builtin', deep: false });
        if (!entry || !AS.save(entry)) return skip('could not save the analysis (storage full?)');
        // AnalysisStore.save() already dispatches 'chess:analysis'
        try { W.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'analysis' } })); } catch (e) {}
        b.ok++;
      } catch (e) { return skip('the analysis failed'); }
      b.i++; b.p = 0; setTimeout(next, 0);
    }, () => { b.pool = null; skip('the engine failed'); });
  }

  // ------------------------------------------------------------------ init
  root.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#insGoBatch');
    if (a) { e.preventDefault(); const box = D.getElementById('insBatch'); if (box) { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = box.querySelector('button, input'); if (f) f.focus({ preventScroll: true }); } }
  });
  // a review saved in another tab (or by review-ui.js) refreshes the report, unless a batch is running here
  W.addEventListener('storage', (e) => { if (e.key && /^chessAna|^chessHistory$/.test(e.key) && !(batch && !batch.done)) render(); });
  render();
})();
