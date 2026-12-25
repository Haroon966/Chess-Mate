// practice-page.js: the Practice page (practice.html). What to practise now with one Start button (rules: next-step.js), and below it
// a plain list of everything there is to practise, each line saying where you stand.
(function () {
  'use strict';
  const root = document.getElementById('pgRoot'); if (!root || !window.NextStep || !window.Store) return;
  const W = window, I = (n, c) => (W.Icon ? Icon(n, c) : ''), J = (k) => Store.getJSON(k, null) || {};
  const row = (href, ic, t, sub) => `<a class="uirow" href="${href}">${I(ic, 'seti')}<span class="uirow-t">${t}<span class="uirow-s">${sub}</span></span></a>`;
  const list = (title, rows) => `<h2 class="uilist-h">${title}</h2>\n<div class="uilist setlist">${rows.filter(Boolean).join('\n')}</div>`;

  function openings() { // openings-core.js schedule: { lineKey: { step, due } }; learned = the last run was perfect
    const r = Object.values(J('chessOpeningsSRS')), now = Date.now(), due = r.filter((x) => !(x && x.due > now)).length, n = r.filter((x) => x && x.step >= 1).length;
    return due ? `${due} line${due === 1 ? '' : 's'} due for review, ${n} learned` : n ? `${n} line${n === 1 ? '' : 's'} learned` : 'Popular openings explained move by move';
  }
  function endgames() {
    const b = Object.values(J('chessEndgamesV1').best || {}).filter((n) => n > 0);
    return b.length ? `${b.length} drill${b.length === 1 ? '' : 's'} done, ${b.reduce((a, n) => a + n, 0)} stars` : 'Basic mates, pawn and rook endings against the engine';
  }

  function render() {
    const f = NextStep.gather({ Store, MistakesCore: W.MistakesCore, AnalysisStore: W.AnalysisStore, InsightsCore: W.InsightsCore, Chess: W.Chess, PGN: W.PGN });
    const pz = J('chessPuzzlesV1'), best = (J('chessPuzzleMetaV1').rush || {}).best, m = f.mistakes;
    root.innerHTML = `${Shell.head('Practice', { acts: [{ href: 'insights.html', icon: 'chart-line', label: 'Insights' }] })}
${NextStep.html(NextStep.practice(f), 'h2')}
${list('From your games', [
    row('mistakes.html', 'crosshair', 'My mistakes', m.total ? `${m.due} due, ${m.learned} of ${m.total} learned` : 'Review a game and its mistakes are collected here'),
    f.missed && row('puzzles.html?set=mistakes', 'target', 'Missed tactics', f.tactics ? `${f.tactics} to try, ${f.missed} in all` : `${f.missed} in all, none due today`)])}
${list('Puzzles', [
    row('puzzles.html?mode=daily', 'calendar', 'Daily puzzle', f.dailyDone ? 'Solved today' : 'Not solved yet today'),
    row('puzzles.html?tag=all', 'puzzle', 'Puzzles at your level', pz.played ? `Your puzzle rating is ${Math.round(pz.rating)}` : 'They get harder as you improve'),
    row('puzzles.html?mode=rush', 'timer', 'Puzzle rush', `Three minutes, three strikes${best ? `. Your best is ${best}` : ''}`),
    `<details class="pr-themes" id="prThemes"><summary class="uirow">${I('list', 'seti')}<span class="uirow-t">Puzzles by theme<span class="uirow-s">Mates, forks, pins, endgames and more</span></span></summary><div class="pr-chips" id="prChips"></div></details>`])}
${list('Openings and endgames', [row('openings.html', 'book-marked', 'Openings', openings()), row('endgames.html', 'crown', 'Endgames', endgames())])}`;
    const d = document.getElementById('prThemes');
    d.addEventListener('toggle', () => { if (d.open) themes(); });
  }
  let loaded = null; // the puzzle file is only read when the themes are opened
  async function themes() {
    const el = document.getElementById('prChips');
    if (!loaded) el.innerHTML = Shell.loading('Loading themes…');
    try {
      loaded = loaded || PuzzleThemes.list((await (await fetch('puzzles-data.json')).json()).puzzles);
      el.innerHTML = loaded.map((t) => `<a class="chip" href="puzzles.html?tag=${t.tag}">${t.label} <small>${t.n}</small></a>`).join('');
    } catch (e) { el.innerHTML = '<p class="sub">The themes could not be loaded. Close this and open it again.</p>'; }
  }
  render();
  document.documentElement.dataset.ready = 'practice';
  const again = () => { const o = document.getElementById('prThemes').open; render(); if (o) document.getElementById('prThemes').open = true; };
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
  window.addEventListener('storage', (e) => { if (!e.key || /^chess(Ana|MistakesSRS|MissedTactics|Puzzle|Goals|OpeningsSRS|EndgamesV1)/.test(e.key)) again(); });
})();
