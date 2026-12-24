// weekly.js: the "This week" section on top of the Insights page. All maths is in weekly-core.js (pure, test_weekly_core.js).
// WeeklyView.html(report, positions) -> string; WeeklyView.fill(done) works out the causes of older saved analyses, one mistake at a time, then calls done().
(function (root) {
  'use strict';
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const day = (t) => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }); } catch (e) { return ''; } };
  const rate = (v) => (v < 1 ? v.toFixed(1) : String(Math.round(v * 10) / 10));
  const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');

  function trendText(r) {
    const W = root.WeeklyCore, t = r.trend, wk = r.week === 'this' ? 'this week' : 'last week';
    if (t.kind === 'few') return `There are too few games to tell whether this is getting rarer. That takes at least ${W.MIN_GAMES} reviewed games and ${W.MIN_MOVES} of your own moves, both ${wk} and in the ${W.BEFORE} weeks before.`;
    const nums = `${rate(t.now)} per 100 of your moves ${wk}, ${rate(t.before)} in the ${W.BEFORE} weeks before`;
    if (t.kind === 'rarer') return `It is getting rarer: ${nums}.`;
    if (t.kind === 'more') return `It happens more often than before: ${nums}.`;
    return `No clear change yet: ${nums}. A difference this small can be chance.`;
  }

  function html(r, pos) {
    const title = r.week === 'this' ? 'This week' : 'Last week', end = root.WeeklyCore.addWeeks(r.from, 1) - 1; // the Sunday
    let h = `<section class="card wk" id="wkCard" aria-labelledby="wkH"><h2 id="wkH">${title}</h2>`;
    if (!r.total) return h + `<p>No games this week yet. After you play and review one, your most common mistake is shown here.</p></section>`;
    const span = `${day(r.from)} to ${day(end)}`;
    h += `<p class="sub">${r.reviewed === r.total ? `${span}: ${r.total === 1 ? 'your one game is reviewed' : `all ${r.total} of your games are reviewed`}.` : `${span}: ${r.reviewed} of your ${many(r.total, 'game')} ${r.reviewed === 1 ? 'is' : 'are'} reviewed. Only reviewed games count here.`}</p>`;
    if (r.top) {
      h += `<p class="wk-top">You most often ${esc(r.top.did)}.</p><p>That happened ${times(r.top.n)} in ${many(r.games, 'reviewed game')}. ${esc(trendText(r))}</p>`;
      const x = pos[0];
      if (x) h += `<p>One of them: you played <b>${esc(x.played || '')}</b>${x.opp ? ' against ' + esc(x.opp) : ''} on ${esc(day(x.date))}${x.best ? `, and <b>${esc(x.best)}</b> was better` : ''}.</p>`;
      const from = `cause=${encodeURIComponent(r.top.code)}&amp;from=${r.from}&amp;to=${r.to}`;
      if (x) h += `<div class="btnrow"><a class="btn primary" id="wkPractise" href="mistakes.html?${from}">${pos.length === 1 ? 'Practise this position' : `Practise these ${Math.min(pos.length, 10)} positions`}</a>${x.gone ? '' : `<a class="btn" id="wkExample" href="game.html?review=${encodeURIComponent(x.gid)}&amp;ply=${x.i | 0}">See it on the board</a>`}</div>`;
    } else if (r.reviewed) {
      h += r.games ? (r.found ? '<p>No mistake with a clear cause came up more than once, so there is no most common one.</p>' : r.unproven ? '<p>Your mistakes had no single clear cause.</p>' : '<p>No mistakes in the games you reviewed.</p>') : '';
    }
    const extra = [];
    if (r.unproven && r.found) extra.push(`${many(r.unproven, 'other mistake')} had no clear cause and ${r.unproven === 1 ? 'is' : 'are'} not counted.`);
    if (r.old) extra.push(`${many(r.old, 'older review')} ${r.old === 1 ? 'has' : 'have'} no saved causes and ${r.old === 1 ? 'is' : 'are'} left out. Review ${r.old === 1 ? 'it' : 'them'} again to include ${r.old === 1 ? 'it' : 'them'}.`);
    if (extra.length) h += `<p class="sub">${extra.join(' ')}</p>`;
    if (r.open.length) h += `<div class="btnrow"><button type="button" class="btn${r.top ? '' : ' primary'}" id="wkRest">Review the ${r.open.length === 1 ? (r.reviewed ? 'other game' : 'game') : r.reviewed ? `other ${r.open.length} games` : `${r.open.length} games`}</button></div>`;
    return h + '</section>';
  }

  let ran = false; // once per visit
  function fill(done) {
    const AS = root.AnalysisStore, X = root.ReviewExplain; if (ran || !AS || !X || !AS.causesMissing) return;
    const since = root.WeeklyCore.addWeeks(root.WeeklyCore.weekStart(Date.now()), -1 - root.WeeklyCore.BEFORE), list = AS.causesMissing(since); if (!list.length) return;
    ran = true;
    const step = () => { const gid = list.shift(); if (!gid) { done(); return; } const it = AS.causeSteps(gid); const one = () => { let more = false; try { more = it(); } catch (e) { more = false; } setTimeout(more ? one : step, 0); }; one(); };
    setTimeout(step, 50);
  }

  root.WeeklyView = { html, fill, trendText };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WeeklyView;
})(typeof window !== 'undefined' ? window : globalThis);
