// train-page.js: the "Train" section overview (train.html). One card per way to practise, each showing where you stand
// (puzzle streak, lessons done, mistakes due) and one big button. The daily goal (goals.js) renders into #dailyGoal.
(function () {
  'use strict';
  const root = document.getElementById('pgRoot'); if (!root) return;
  const I = (n) => (window.Icon ? Icon(n) : '');
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const getJSON = (k, d) => { try { if (window.Store) return Store.getJSON(k, d); const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };

  function puzzleInfo() {
    const m = getJSON('chessPuzzleMetaV1', {}) || {}, d = m.daily || {};
    const today = new Date().toISOString().slice(0, 10);
    return { streak: +d.streak || 0, xp: +m.xp || 0, dailyDone: d.last === today };
  }
  function lessonInfo() { const p = getJSON('chessCoachProgress', {}) || {}; return { done: Object.keys(p.done || {}).filter((k) => p.done[k]).length }; }
  function openingInfo() { // Openings trainer SRS (openings-core.js): { lineKey: { step, due } }; learned = last run perfect
    const s = getJSON('chessOpeningsSRS', {}) || {}, now = Date.now(), r = Object.keys(s).map((k) => s[k] || {});
    return { due: r.filter((x) => !(x.due > now)).length, learned: r.filter((x) => x.step >= 1).length };
  }
  function mistakeInfo() {
    try {
      const MC = window.MistakesCore; if (!MC) return null;
      let list = []; const AS = window.AnalysisStore;
      if (AS && AS.list) list = AS.list().map((e) => (e && !Array.isArray(e.mist) && AS.get ? AS.get(e.gid) || e : e));
      const tk = (window.ReviewCore && ReviewCore.TACTICS_KEY) || 'chessMissedTactics';
      const items = MC.collect(list, getJSON(tk, []) || [], { Chess: window.Chess, PGN: window.PGN });
      return MC.counts(items, getJSON('chessMistakesSRS', {}) || {}, Date.now());
    } catch (e) { return null; }
  }

  function card(o) {
    return `<a class="trc" href="${o.href}" style="--tc:${o.color}">
  <span class="trc-ic" aria-hidden="true">${o.art ? `<img src="${o.art}" alt="" width="44" height="44" onerror="this.remove()">` : I(o.icon)}</span>
  <span class="trc-main"><b>${esc(o.title)}</b><span class="trc-sub">${o.sub}</span></span>
  <span class="trc-go">${esc(o.cta)} ${I('chevron-right')}</span></a>`;
  }

  function render() {
    const pz = puzzleInfo(), ls = lessonInfo(), mk = mistakeInfo();
    const mkSub = !mk ? 'Your own errors from analysed games, as puzzles.' : !mk.total ? 'Analyse a few games and your mistakes show up here.'
      : `<b>${mk.due}</b> to practise today · ${mk.learned} of ${mk.total} learned`;
    const lead = 'Short, focused practice. Pick one, a few minutes a day is enough.';
    root.innerHTML = `${window.Shell && Shell.head ? Shell.head('Train', { acts: [{ href: 'insights.html', icon: 'chart-line', label: 'Insights' }], lead }) : `<h1>Train</h1><p class="lead">${lead}</p>`}
<div id="dailyGoal"></div>
<div class="trgrid">
${card({ href: 'mistakes.html', title: 'My Mistakes', color: '#f0644a', art: 'icons/moves/mistake.png', icon: 'crosshair', sub: mkSub, cta: mk && mk.due ? 'Practise' : 'Open' })}
${card({ href: 'puzzles.html', title: 'Puzzles', color: '#f2b705', icon: 'puzzle', art: 'icons/moves/best.png', sub: `${pz.dailyDone ? 'Daily puzzle done' : 'Daily puzzle waiting'} · ${I('flame')} ${pz.streak} day streak`, cta: 'Solve' })}
${card({ href: 'learn.html', title: 'Lessons', color: '#7c4dff', icon: 'book-open', art: 'icons/moves/book.png', sub: ls.done ? `${ls.done} lessons done. Pick up where you left off.` : 'Guided lessons with a talking coach, in English or Urdu.', cta: ls.done ? 'Continue' : 'Start' })}
${(() => { const op = openingInfo(); return card({ href: 'openings.html', title: 'Openings', color: '#16a34a', icon: 'book-marked', sub: op.due ? `<b>${op.due}</b> line${op.due === 1 ? '' : 's'} due for review · ${op.learned} learned` : op.learned ? `${op.learned} lines learned. Keep your repertoire fresh.` : 'Learn 12 popular openings and build your own repertoire.', cta: op.due ? 'Review' : 'Open' }); })()}
${(() => { const eg = getJSON('chessEndgamesV1', {}) || {}, b = eg.best && typeof eg.best === 'object' ? eg.best : {}, done = Object.keys(b).filter((k) => b[k] > 0).length, st = Object.keys(b).reduce((a, k) => a + (+b[k] || 0), 0); return card({ href: 'endgames.html', title: 'Endgames', color: '#0d9488', icon: 'crown', sub: done ? `${done} drill${done === 1 ? '' : 's'} done · ${I('star')} ${st} stars` : 'Queen mate, opposition, Lucena and more, against the engine.', cta: done ? 'Continue' : 'Start' }); })()}
${card({ href: 'import.html', title: 'Analyse your games', color: '#0284c7', icon: 'download', art: 'icons/moves/great.png', sub: 'Import chess.com or Lichess games to find your mistakes.', cta: 'Import' })}
</div>`;
    if (window.Goals && typeof Goals.render === 'function') try { Goals.render(); } catch (e) {}
    else document.dispatchEvent(new Event('chess:render-goal'));
  }
  render();
  document.documentElement.dataset.ready = 'train';
  window.addEventListener('storage', (e) => { if (e.key && /^chess(Ana|MistakesSRS|PuzzleMeta|CoachProgress|OpeningsSRS)/.test(e.key)) render(); });
})();
