// next-step.js: the one thing Home and Practice suggest next, chosen by the fixed rules below (README "The next step").
// home(facts) and practice(facts) are pure and node-tested (test_next_step.js); gather(env) reads the facts from saved data;
// html(step, tag) is the block both pages show at the top: a title, one sentence why, one button.
(function (root) {
  'use strict';
  // Where a new player's first game starts. Change this one constant to point it at another bot (or a page that picks one).
  const FIRST_GAME = { bot: 'sam', href: 'game.html?new=bot&bot=sam&color=w&tc=none' };
  const PUZZLES_A_DAY = 3; // weak-theme puzzles suggested per day, the same number as the default daily goal

  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // facts: { resume: {title, move, href} | null, mistakes: {ready, due}, tactics, review: {id, opp} | null, games, weak: {phase, text} | null,
  //          puzzlesToday, dailyDone, lesson: {title, n, total, href, started} | null, firstBot }
  const STEPS = {
    resume: (f) => ({ art: 'play', title: 'Finish your game', why: f.resume.opp ? `You stopped at move ${f.resume.move} against ${f.resume.opp}.` : `Your two-player game stopped at move ${f.resume.move}.`, cta: 'Continue the game', href: f.resume.href }),
    mistakes: (f) => ({ art: 'mistakes', title: 'Practise your mistakes', why: `${plural(f.mistakes.due, 'position')} from your reviewed games ${f.mistakes.due === 1 ? 'is' : 'are'} due for another try.`, cta: 'Start practice', href: 'mistakes.html?start=due' }),
    review: (f) => ({ art: 'analyze', title: 'Review your last game', why: `The review shows which moves decided your ${f.review.opp ? 'game against ' + f.review.opp : 'two-player game'}.`, cta: 'Review the game', href: 'game.html?review=' + encodeURIComponent(f.review.id) + '&auto=1' }),
    first: (f) => ({ art: 'play', title: 'Play your first game', why: `${f.firstBot || 'The first bot'} is the easiest opponent here, so you can take your time.`, cta: 'Start the game', href: FIRST_GAME.href }),
    daily: () => ({ art: 'puzzles', title: 'Solve today’s puzzle', why: 'There is one new puzzle every day, and you have not solved this one yet.', cta: 'Open the puzzle', href: 'puzzles.html?mode=daily' }),
    lesson: (f) => ({ art: 'learn', title: f.lesson.started ? 'Continue your lessons' : 'Take your first lesson', why: `Next is “${f.lesson.title}”, lesson ${f.lesson.n} of ${f.lesson.total}.`, cta: 'Open the lesson', href: f.lesson.href }),
    play: () => ({ art: 'play', title: 'Play another game', why: 'You have finished the practice and lessons that were waiting for you.', cta: 'Choose a bot', href: 'play.html' }),
    tactics: (f) => ({ art: 'mistakes', title: 'Find the tactics you missed', why: `In ${plural(f.tactics, 'position')} from your games you had a much stronger move and did not play it.`, cta: 'Start practice', href: 'puzzles.html?set=mistakes' }),
    weak: (f) => ({ art: 'puzzles', title: `${cap(f.weak.phase)} puzzles`, why: f.weak.text, cta: 'Start practice', href: 'puzzles.html?tag=' + f.weak.phase }),
    more: () => ({ art: 'puzzles', title: 'Puzzles at your level', why: 'Today’s practice is done, so carry on as long as you like.', cta: 'Start practice', href: 'puzzles.html?tag=all' }),
  };
  const step = (id, f) => Object.assign({ id }, STEPS[id](f));

  // Home: the first rule that applies wins
  function home(f) {
    if (f.resume) return step('resume', f);
    if (f.mistakes && f.mistakes.ready) return step('mistakes', f);
    if (f.review) return step('review', f);
    if (!f.games) return step('first', f);
    if (!f.dailyDone) return step('daily', f);
    if (f.lesson) return step('lesson', f);
    return step('play', f);
  }
  // Practice: due mistakes, then missed tactics, then the weakest part of the game, then the daily puzzle
  function practice(f) {
    let id = 'more';
    if (f.mistakes && f.mistakes.ready) id = 'mistakes';
    else if (f.tactics) id = 'tactics';
    else if (f.weak && f.puzzlesToday < PUZZLES_A_DAY) id = 'weak';
    else if (!f.dailyDone) id = 'daily';
    const s = step(id, f); if (id === 'daily') s.cta = 'Start practice';
    return s;
  }

  // ---------- facts from saved data ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

  // The course in the order of the lesson path: { list: visible lessons, next: first one not done } (data = COACH_DATA of coach/data-embed.js)
  function course(data, done) {
    const base = (data && data.lessons && data.lessons.lessons) || [], x = data && data.lessonsExtra, by = {};
    let list = base;
    if (x && Array.isArray(x.units) && Array.isArray(x.lessons)) {
      base.concat(x.lessons).forEach((l) => { by[l.id] = l; });
      const ord = [].concat(...x.units.map((u) => u.lessons)).map((id) => by[id]).filter(Boolean);
      list = ord.concat(base.filter((l) => !ord.includes(l)));
    }
    list = list.filter((l) => !l.hidden);
    const i = list.findIndex((l) => !(done && done[l.id]));
    return { list, next: i < 0 ? null : list[i], n: i + 1 };
  }

  // A mistake answered today (right or wrong) is not suggested again until tomorrow, and one session a day is suggested.
  function mistakeFacts(items, srs, MC, now) {
    const today = dayStart(now), last = (it) => (srs[it.key] && srs[it.key].last) || 0;
    const c = MC.counts(items, srs, now), open = items.filter((it) => MC.isDue(srs[it.key], now) && last(it) < today).length;
    const left = MC.SESSION - items.filter((it) => last(it) >= today).length;
    return { due: c.due, learned: c.learned, total: c.total, ready: Math.max(0, Math.min(left, open)) };
  }
  // Missed tactics (written by the game review) that are due and were not tried today
  const openTactics = (list, srs, MC, now) => (Array.isArray(list) ? list : []).filter((x) => {
    if (!x || typeof x.fen !== 'string' || typeof x.best !== 'string') return false;
    const r = srs[MC.keyOf(x.fen, x.best)]; return MC.isDue(r, now) && !(r && r.last >= dayStart(now));
  }).length;
  // The newest game without a review. When it is older than a game that has one, it is only suggested on a day without a review.
  function reviewFact(games, analysed, reviewedToday) {
    const ok = games.filter((g) => g && g.id && g.pgn && !g.variant && !(g.moves < 2)), i = ok.findIndex((g) => !analysed.has(g.id));
    return i < 0 || (i > 0 && reviewedToday) ? null : ok[i];
  }

  // env: { Store, MistakesCore, AnalysisStore, InsightsCore, Chess, PGN, analysed: Map (gid -> accuracy), lessons: COACH_DATA, botById, resume, now }.
  // Every part is optional: what is missing just makes its rule not apply.
  function gather(env) {
    const now = env.now || Date.now(), J = (k, d) => { const v = env.Store.getJSON(k, d); return v == null ? d : v; };
    const MC = env.MistakesCore, today = dayKey(now), games = env.Store.history.list();
    const f = { resume: env.resume || null, games: games.length, mistakes: { ready: 0, due: 0, learned: 0, total: 0 }, tactics: 0, missed: 0, review: null, weak: null, lesson: null };
    let saved = []; try { saved = env.AnalysisStore ? env.AnalysisStore.list() : []; } catch (e) { saved = []; }
    if (MC) {
      const srs = J('chessMistakesSRS', {}), missed = J('chessMissedTactics', []);
      f.missed = Array.isArray(missed) ? missed.length : 0;
      if (saved.length || f.missed) f.mistakes = mistakeFacts(MC.collect(saved, missed, { Chess: env.Chess, PGN: env.PGN }), srs, MC, now);
      f.tactics = openTactics(missed, srs, MC, now);
    }
    if (env.InsightsCore && saved.length) {
      const s = env.InsightsCore.summary(saved), l = s.leak;
      if (l && s.phaseErr[l.phase] && s.phaseErr[l.phase].count) f.weak = { phase: l.phase, text: l.text };
    }
    if (env.analysed) {
      const g = reviewFact(games, env.analysed, saved.some((e) => e.t && dayKey(e.t) === today));
      if (g) { const b = g.bot && env.botById ? env.botById(g.bot) : null; f.review = { id: g.id, opp: g.opp || (b && b.name) || (g.mode === 'two' ? '' : 'your opponent') }; }
    }
    const meta = J('chessPuzzleMetaV1', {}), goals = J('chessGoals', {});
    f.dailyDone = !!(meta.daily && meta.daily.last === today);
    f.puzzlesToday = goals.day === today && goals.counts ? +goals.counts.puzzle || 0 : 0;
    const done = J('chessCoachProgress', {}).done || {}, c = course(env.lessons, done);
    if (c.next) f.lesson = { title: c.next.title.en, n: c.n, total: c.list.length, started: Object.keys(done).some((k) => done[k]), href: 'learn.html?lesson=' + encodeURIComponent(c.next.id) };
    const fb = env.botById && env.botById(FIRST_GAME.bot); f.firstBot = fb ? fb.name : '';
    return f;
  }

  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = (s, tag) => `<section class="nx" id="nextStep" data-step="${s.id}" aria-labelledby="nxT"><img class="nx-art" src="icons/home/${s.art}.webp" alt="" width="64" height="64" decoding="async">` +
    `<div class="nx-t"><${tag} id="nxT">${esc(s.title)}</${tag}><p>${esc(s.why)}</p></div><a class="btn primary nx-go" id="nxGo" href="${esc(s.href)}">${esc(s.cta)}</a></section>`;

  const api = { FIRST_GAME, PUZZLES_A_DAY, home, practice, gather, course, mistakeFacts, openTactics, reviewFact, dayStart, html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NextStep = api;
})(typeof window !== 'undefined' ? window : this);
