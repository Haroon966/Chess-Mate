// pages.js: the content of every page that is not the board (home, play, two-player, coach extras, settings, history, about).
// Board pages (game.html / learn.html) are driven by app.js. All data comes from Store (browser storage); pages talk to each
// other only through storage and query strings.
(function () {
  'use strict';
  const PG = document.body.dataset.page, root = document.getElementById('pgRoot');
  if (!PG || !root || !window.Store || !window.Shell) return;
  const { esc, TCS, THEMES, tcOf } = Shell, toast = Shell.toast;
  const I = (n, c, l) => (window.Icon ? Icon(n, c, l) : ''); // Lucide icon markup (icons.js)
  const AV = (b, c) => (window.avatarHtml ? window.avatarHtml(b, c) : (b && b.avatar) || ''); // bot portrait <img> (bots.js) or the emoji
  const BOTS = window.BOTS || [];
  const botOf = (id) => BOTS.find((b) => b.id === id) || null;
  const q = (s, el) => (el || root).querySelector(s);
  const qa = (s, el) => [...(el || root).querySelectorAll(s)];
  const fmtDate = (t) => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const bytes = (n) => (n == null ? '–' : n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  const chips = (list, cur, key) => list.map((t) => `<button type="button" class="chip ${t.k === cur ? 'on' : ''}" data-${key}="${t.k}">${t.label}<small>${t.sub}</small></button>`).join('');
  const savedGame = () => { const d = Store.getJSON('chessGameV1', null); return d && d.v === 1 && !d.ana && !d.result && Array.isArray(d.moves) && d.moves.length ? d : null; };
  const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
  function copy(t, ok) {
    const done = () => toast(ok || 'Copied');
    const fb = () => { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Could not copy'); } a.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fb); else fb();
  }
  const sfxp = (k) => { try { if (window.sfx) window.sfx(k); } catch (e) {} };
  const resumeInfo = (d) => {
    const bot = d.bot ? botOf(d.bot) : null, ply = d.moves.length, tc = d.tc ? tcOf(d.tc) : null;
    return { bot, ply, tc, title: bot ? `vs ${bot.name}` : 'Two players', icon: bot ? AV(bot) : I('users'), color: bot ? bot.color : '#4a4743', href: 'game.html?mode=' + (bot ? 'bot' : 'two'),
      sub: `Move ${Math.floor(ply / 2) + 1}, ${tc ? tc.label : d.tc && d.tc !== 'none' ? 'Custom clock' : 'No clock'}` };
  };
  const outcome = (r) => { // from the player's point of view when playing a bot (or for an imported game, from r.color's side)
    if (r.mode === 'import' && (r.color === 'w' || r.color === 'b')) {
      if (r.result === '1/2-1/2') return { k: 'draw', t: 'Draw' };
      if (r.result !== '1-0' && r.result !== '0-1') return { k: 'neutral', t: r.result || '*' };
      return (r.result === '1-0') === (r.color === 'w') ? { k: 'win', t: 'Win' } : { k: 'loss', t: 'Loss' };
    }
    if (r.mode === 'import') return { k: 'neutral', t: r.result === '1/2-1/2' ? 'Draw' : r.result || '*' }; // both sides reviewed: plain result
    if (!r.bot) return { k: 'draw', t: r.result === '1/2-1/2' ? 'Draw' : r.result === '1-0' ? 'White won' : r.result === '0-1' ? 'Black won' : r.result };
    if (r.result === '1/2-1/2') return { k: 'draw', t: 'Draw' };
    const won = (r.result === '1-0' && r.color === 'w') || (r.result === '0-1' && r.color === 'b');
    return won ? { k: 'win', t: 'Win' } : { k: 'loss', t: 'Loss' };
  };

  // =========================================================== HOME
  // stored player rating for the home header pill: { r, n, txt } or null. Rating (rating.js) may not be loaded on this page.
  const homeRating = () => {
    try {
      const R = window.Rating, s = R && R.state ? R.state() : null;
      if (!s || typeof s.r !== 'number' || !isFinite(s.r) || !s.n) return null;
      return { r: s.r, n: s.n, txt: R.fmt ? R.fmt(s) : String(Math.round(s.r)) };
    } catch (e) { return null; }
  };
  let homeRt = null, homeRtOn = false; // repaint of the Home rating line (#hdRating); listeners added once
  function home() {
    const d = savedGame(), hist = Store.history.list(), prog = Store.getJSON('chessCoachProgress', {}) || {};
    const doneN = Object.keys(prog.done || {}).filter((k) => prog.done[k]).length;
    const lo = BOTS[0] ? BOTS[0].elo : 300, hi = BOTS.length ? BOTS[BOTS.length - 1].elo : 2100;
    const top = [BOTS[1], BOTS[3], BOTS[4], BOTS[5], BOTS[6], BOTS[7], BOTS[8], BOTS[9], BOTS[0]].filter(Boolean);
    const r = d && resumeInfo(d);
    const tiles = [['white_king', 'dim'], ['white_queen', 'dim'], ['white_rook', 'mid'], ['white_bishop', 'lit'], ['white_knight', 'mid']]
      .map(([p, k], i) => `<div class="tile ${k} t${i}"><img src="pieces/${p}.png" alt=""></div>`).join('');
    const pts = [0, .1, .15, .1, .4, .5, .3, -.9, -1.1, -.8, .2, 1.4, 1.8, 2.6, 3.4];
    const gd = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1) * 300).toFixed(1)},${(60 - Math.max(-4, Math.min(4, v)) * 14).toFixed(1)}`).join(' ');
    const graph = `<svg viewBox="0 0 300 120" role="img" aria-label="Example evaluation graph with a blunder"><rect width="300" height="120" style="fill:var(--surface-1,#232220)" rx="8"/><line x1="0" x2="300" y1="60" y2="60" style="stroke:var(--line,#444)" stroke-dasharray="4 4"/><path d="${gd}L300,60L0,60Z" style="fill:color-mix(in srgb, var(--green,#7bb751) 18%, transparent)"/><path d="${gd}" fill="none" style="stroke:var(--green,#7bb751)" stroke-width="3"/><circle cx="150" cy="${60 + 0.9 * 14}" r="6" fill="#e0443e"/><text x="160" y="92" fill="#e0443e" font-size="11" font-weight="800">?? blunder</text></svg>`;
    const coaches = [['ayesha', '#e9543b'], ['sana', '#3e87bb'], ['bilal', '#2f9b76'], ['hamza', '#936ac6']]
      .map(([id, c]) => `<div class="b9" style="background:${c}"><img class="avimg" src="icons/av/coach-${id}.webp" alt="" draggable="false" decoding="async"></div>`).join('');
    // phones: an app-style dashboard replaces the marketing hero (CSS shows .hdash and hides .hs.hero at <=820px)
    const pz = Store.getJSON('chessPuzzlesV1', null), pzR = pz && pz.v === 1 && pz.played ? Math.round(pz.rating) : null;
    const hdRt = () => { // rating.js: your bot-game rating (else the roster range)
      let s = null; try { if (window.Rating) { s = Rating.state(); if (!s.n) s = null; } } catch (e) {}
      return s ? 'Your rating ' + Rating.fmt(s) + ', ' + s.n + ' game' + (s.n === 1 ? '' : 's') : BOTS.length + ' bots, ' + lo + ' to ' + hi;
    };
    const hr = new Date().getHours(), greet = hr < 5 ? 'Good evening' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    // art: icons/home/<art>.webp (AI-drawn, sliced by scripts/slice-icon-sheet.py); tiles without art keep their Lucide icon
    const art = (a) => `<span class="hd-ic hd-art"><img src="icons/home/${a}.webp" alt="" width="52" height="52" decoding="async"></span>`;
    const tile = (href, ic, t, sub, id) => `<a class="hd-tile" href="${href}">${ic.startsWith('art:') ? art(ic.slice(4)) : `<span class="hd-ic">${I(ic)}</span>`}<b>${t}</b><small${id ? ` id="${id}"` : ''}>${sub}</small></a>`;
    const rt = homeRating();
    const dash = `<section class="hdash" aria-label="Quick start">
  <header class="hd-top"><img src="icons/icon-192.png" alt="" width="40" height="40"><span class="hd-brand"><b>Chess Mate</b><small>${greet}</small></span>
    <a class="hd-me" href="settings.html" aria-label="Profile and settings${rt ? ', rating ' + esc(rt.txt) : ''}" title="Profile and settings">${rt ? `${I('user-round')}<b>${esc(rt.txt)}</b>` : I('settings')}</a></header>
  <h1 class="hd-hi">Ready for a game?</h1>
  ${r ? `<a class="hd-resume" id="hdResume" href="${r.href}"><span class="hd-av" style="background:${r.color}">${r.icon}</span><span class="hd-t"><b>Resume game</b><small>${esc(r.title)}, ${esc(r.sub)}</small></span></a>` : ''}
  <a class="hd-play" id="hdPlay" href="play.html">${art('play')}<span class="hd-t"><b>${r ? 'New game vs a bot' : 'Play a bot'}</b><small id="hdRating">${esc(hdRt())}</small></span></a>
  <div class="hd-grid">
    ${tile('puzzles.html?mode=daily', 'art:puzzles', 'Daily puzzle', pzR ? 'Rating ' + pzR : '2000 puzzles')}
    ${tile('learn.html', 'art:learn', 'Learn', doneN ? doneN + ' lessons done' : 'Guided lessons', 'hdLearnSub')}
    ${tile('two-player.html', 'art:two-players', 'Two players', 'Pass &amp; play')}
    ${tile('openings.html', 'art:openings', 'Openings', 'Learn the first moves')}
    ${tile('endgames.html', 'art:endgames', 'Endgames', 'Convert winning positions')}
    ${tile('import.html', 'art:import', 'Analyse my games', 'chess.com, Lichess, PGN')}
    ${tile('mistakes.html', 'art:mistakes', 'My Mistakes', 'Practise your errors')}
    ${tile('insights.html', 'art:insights', 'Insights', 'Your strengths and leaks')}
    ${tile('analyze.html', 'art:analyze', 'Analysis board', 'Explore any position')}
    ${tile('clock.html', 'art:clock', 'Chess clock', 'For over-the-board games')}
  </div>
  <div class="hd-rh"><h2>Recent games</h2><a href="history.html">See all</a></div>
  ${hist.length ? '<div class="grlist" id="hdRecent"></div>' : emptyGames()}
</section>`;
    root.innerHTML = `<div class="homepg">${dash}
<section class="hs hero">
  <div class="hvis">${window.HomeBoard ? HomeBoard.markup() : ''}</div>
  <div class="htxt"><h1>Play Chess<br>Right Here</h1><p>${BOTS.length} bots from ${lo} to ${hi}, guided lessons with a talking coach, and a full game review. Free, offline, no sign-up.</p>
    <a class="hgo" id="hGo" href="play.html">${r ? 'Play a New Game' : 'Get Started'}</a>
    ${r ? `<a class="hsec" id="cResume" href="${r.href}">${I('play')} Resume game, ${esc(r.title)}, ${esc(r.sub)}</a>` : ''}</div>
</section>
<div id="dailyGoal"></div>
<section class="hs"><div class="htxt left"><h2>Improve Your Game with Lessons</h2><p id="lessonSub">${doneN ? doneN + ' lessons done. Pick up where you left off.' : 'Short, guided lessons from a coach who talks you through every move.'}</p><a class="hbtn" id="cLesson" href="learn.html">${I('graduation-cap')} ${doneN ? 'Continue Learning' : 'Start a Lesson'}</a></div>
  <div class="hvis"><div class="tiles">${tiles}</div></div></section>
<section class="hs rev"><div class="hvis"><div class="bots9">${top.map((b, i) => `<div class="b9${i === 4 ? ' sel' : ''}" style="background:${b.color}">${AV(b)}</div>`).join('')}</div></div>
  <div class="htxt"><h2>Play Chess Bots</h2><p>Ten personalities, from ${esc(BOTS[0] ? BOTS[0].name : 'beginner')} (${lo}) to ${esc(BOTS.length ? BOTS[BOTS.length - 1].name : 'master')} (${hi}). Pick your colour and time control.</p><a class="hbtn" href="play.html">${I('bot')} Challenge a Bot</a></div></section>
<section class="hs"><div class="htxt left"><h2>Play With Your Coach</h2><p>Four coaches warn you before a blunder, explain illegal moves, give hints and cheer you on. Pick a voice and a level.</p><a class="hbtn" href="coach.html">${I('message-circle')} Meet the Coaches</a></div>
  <div class="hvis"><div class="bots9 four">${coaches}</div></div></section>
<section class="hs rev"><div class="hvis"><div class="clocks"><div class="ck"><span>♚ Black</span><b>5:00</b></div><div class="ck on"><span>♔ White</span><b>4:52</b></div></div></div>
  <div class="htxt"><h2>Two Players, One Device</h2><p>Pass and play with an optional clock. Legal-move hints, drag and drop, premoves and sound.</p><a class="hbtn" href="two-player.html">${I('users')} Pass &amp; Play</a></div></section>
<section class="hs"><div class="htxt left"><h2>Review Every Game</h2><p>Brilliant to Blunder labels on every move, an eval bar, best-move arrows, your accuracy and a retry button for mistakes. Export PGN with analysis.</p><a class="hbtn" href="${hist.length ? 'history.html' : 'game.html'}">${I('chart-column')} ${hist.length ? 'Open My Games' : 'Open the Board'}</a><a class="hsec" href="import.html">${I('download')} Analyse your chess.com or Lichess games</a></div>
  <div class="hvis"><div class="graph">${graph}</div></div></section>
<section class="hrecent" aria-labelledby="recH"><h2 id="recH">Your Recent Games</h2>${hist.length ? '<div class="grlist" id="recent"></div>' + (hist.length > 5 ? '<div class="btnrow jc-c"><a class="btn sm" href="history.html">All games</a></div>' : '') : emptyGames()}${trendCard()}</section>
<section class="hs happ" id="installCard"><div class="htxt left"><h2>Install It Like an App</h2><p>Add it to your home screen for a full-screen app that works without internet. Everything stays on this device.</p>
  <button type="button" class="hbtn" id="installBtn" data-pwa-install style="display:none">${I('smartphone')} Install App</button>
  <p class="note" data-pwa-ios-hint style="display:none;margin:8px 0 0">On iPhone or iPad: tap Share, then “Add to Home Screen”.</p><p class="sub mt8" id="installState"></p></div>
  <div class="hvis"><div class="phone" role="img" aria-label="A phone home screen showing the Chess Mate app icon"><div class="pnotch"></div><div class="pstat"><span>9:41</span><span class="pst"><svg viewBox="0 0 18 12" width="16" height="11" aria-hidden="true"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2" width="3" height="10" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1" opacity=".4"/></svg><svg viewBox="0 0 26 12" width="24" height="11" aria-hidden="true"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="currentColor"/><rect x="2" y="2" width="16" height="8" rx="2"/><rect x="23.5" y="4" width="2" height="4" rx="1"/></svg></span></div>
  <div class="pscr"><div class="pgrid4">${'<i></i>'.repeat(3)}<div class="pme"><img class="appicon" src="icons/icon-192.png" alt="" width="52" height="52"><span>Chess Mate</span></div>${'<i></i>'.repeat(6)}</div></div><div class="pbar"></div></div></div></section>
<section class="hs cta"><h2>Learn, Play, and Have Fun!</h2><a class="hgo" href="play.html">Get Started</a></section>
</div>`;
    if (hist.length) { const am = accMap(hist); q('#recent').innerHTML = hist.slice(0, 5).map((r) => histItem(r, false, am)).join(''); q('#hdRecent').innerHTML = hist.slice(0, 3).map((r) => histItem(r, false, am)).join(''); }
    const st = q('#installState');
    const paintInstall = () => { st.textContent = window.PWA && PWA.isInstalled() ? 'Running as an installed app.' : ''; };
    paintInstall(); window.addEventListener('pwa-change', paintInstall);
    // keep the rating line fresh: back/forward cache, a game finished in this tab, or another tab writing it
    homeRt = () => { const e = document.getElementById('hdRating'); if (e) e.textContent = hdRt(); };
    if (!homeRtOn) {
      homeRtOn = true; const re = () => { if (homeRt) homeRt(); };
      window.addEventListener('pageshow', (e) => { if (e.persisted) re(); }); window.addEventListener('chess:rating', re);
      window.addEventListener('storage', (e) => { if (!e.key || /^chess(RatingV1|History)$/.test(e.key)) re(); });
    }
    const heroEl = q('.hs.hero'); if (window.HomeBoard && heroEl && heroEl.offsetParent) HomeBoard.start(); // hidden on phones: no animation timers
    // the course = lessons.json + lessons-extra.json (units), in unit order; the extra file is optional
    Promise.all([fetch('coach/lessons.json').then((x) => x.json()), fetch('coach/lessons-extra.json').then((x) => (x.ok ? x.json() : null)).catch(() => null)]).then(([j, x]) => {
      let ls = j.lessons || [];
      if (x && Array.isArray(x.units) && Array.isArray(x.lessons)) {
        const by = {}; ls.concat(x.lessons).forEach((l) => { by[l.id] = l; });
        const ord = x.units.flatMap((u) => u.lessons).map((id) => by[id]).filter(Boolean); ls = ord.concat(ls.filter((l) => !ord.includes(l)));
      }
      const done = ls.filter((l) => prog.done && prog.done[l.id]).length, next = ls.find((l) => !(prog.done && prog.done[l.id]));
      const xp = prog.xp | 0, extra = xp ? `, ${xp} XP` : '';
      if (done) q('#lessonSub').textContent = (next ? `${done} of ${ls.length} lessons done. Next: ${next.title.en}` : `All ${ls.length} lessons done. Great work!`) + extra;
      else if (ls.length > 17) q('#lessonSub').textContent = `${ls.length} guided lessons from the board to endgames, with a coach who talks you through every move.`;
      const go = q('#cLesson'); if (go && next && done) go.href = 'learn.html?lesson=' + encodeURIComponent(next.id);
      const hl = q('#hdLearnSub'); if (hl) { hl.textContent = next ? (done ? `Next: ${next.title.en}` : `Start: ${next.title.en}`) : `All ${ls.length} done`; if (next && done) hl.closest('a').href = 'learn.html?lesson=' + encodeURIComponent(next.id); }
      if (hl && ls.length) hl.closest('a').setAttribute('data-prog', done + '/' + ls.length); // progress ring (vis/rewards.js)
      if (window.Rewards) Rewards.decorate();
    }).catch(() => {});
  }

  const RH = () => (window.ReviewHistory ? window.ReviewHistory : null);
  const reviewJoin = (games) => { try { return RH() ? RH().join(games) : {}; } catch (e) { return {}; } };
  const emptyGames = () => Shell.empty('history', 'No games yet', `<a class="btn primary" href="play.html">${I('bot')} Play your first game</a>`, 'Your finished games land here with their result and accuracy.', 'card');
  // small "Your accuracy" card (home) or full trend section (history, full=true)
  function trendCard(full) {
    const H = RH(); if (!H) return '';
    const s = H.stats(); if (!s.n) return full ? `<section class="card" id="trend"><h2>Accuracy trend</h2>${Shell.empty('chart-line', 'No reviews yet', '', 'Finish a game and press Review: every analysed game is listed here with its accuracy.')}</section>` : '';
    if (full) return `<section class="card" id="trend" aria-labelledby="trH"><h2 id="trH">Accuracy trend</h2>${H.html()}<div class="btnrow"><button type="button" class="btn sm danger" id="trClear">Clear review summaries</button></div></section>`;
    return `<div class="acard" id="accCard"><div class="aleft"><h3>Your accuracy</h3><div class="anum"><b>${s.avg == null ? '–' : Math.round(s.avg) + '%'}</b><span>average over ${s.n} review${s.n === 1 ? '' : 's'}</span>${s.delta == null ? '' : `<em class="${s.delta >= 0 ? 'up' : 'down'}">${s.delta >= 0 ? I('trending-up') + ' +' : I('trending-down') + ' '}${s.delta.toFixed(1)}</em>`}</div><a class="btn sm" id="seeTrend" href="history.html#trend">See trend</a></div><div class="aspark">${H.sparkline(s.accs, 280, 72)}</div></div>`;
  }

  // one finished game row (home + history): the shared GameRow (game-row.js). acc = GameRow.analysed() (saved analyses + review summaries)
  const SRC_NAME = { 'chess.com': 'chess.com', lichess: 'Lichess', pgn: 'PGN', camera: 'Camera' };
  const extUrl = (u) => typeof u === 'string' && /^https:\/\/(?:www\.)?(?:chess\.com|lichess\.org)\//.test(u);
  const GR = () => window.GameRow || null;
  function accMap(games) { // GameRow.analysed() plus the older review summaries joined by ply count (games reviewed before gids existed)
    const m = GR() ? GR().analysed() : new Map(), rj = reviewJoin(games);
    Object.keys(rj).forEach((id) => { if (m.get(id) == null) m.set(id, typeof rj[id].acc === 'number' ? Math.round(rj[id].acc) : null); });
    return m;
  }
  function histItem(r, full, acc) {
    const G = GR(); if (!G) return '';
    const m = G.fromHistory(r, { bots: BOTS, tcOf, acc });
    return G.html(m, { main: { tag: 'a', href: 'game.html?review=' + encodeURIComponent(r.id), label: `${m.analysed ? 'Open review' : 'Analyse'}: ${G.label(m)}` }, srcTag: r.mode === 'import', full, menu: full, cta: 'Analyse' });
  }
  function histActions(rec) {
    const G = GR(), m = G.fromHistory(rec, { bots: BOTS, tcOf, acc: accMap([rec]) }), out = [
      { act: 'review', href: 'game.html?review=' + encodeURIComponent(rec.id), icon: 'chart-column', label: m.analysed ? 'Open review' : 'Analyse' }];
    if (rec.pgn) out.push({ act: 'board', href: 'analyze.html?hist=' + encodeURIComponent(rec.id), icon: 'search', label: 'Open on the analysis board' });
    out.push({ act: 'copy', icon: 'clipboard', label: 'Copy PGN' }, { act: 'dl', icon: 'download', label: 'Download PGN' });
    if (rec.mode === 'import' && extUrl(rec.url)) out.push({ act: 'ext', href: rec.url, ext: true, icon: 'external-link', label: 'Open on ' + (SRC_NAME[rec.src] || 'the site') });
    out.push({ act: 'del', icon: 'trash-2', label: 'Delete', danger: true });
    return out;
  }

  // =========================================================== PLAY (bot picker)
  function play() {
    // list-style setup shared with the clock / Friend screens (bot-page.js + clock-ui.js); the chip version below is the fallback
    if (window.BotPage && window.BotPage.mount(root)) return;
    let selBot = Store.get('chessBot'), selColor = Store.get('chessColor') || 'w', selTc = Store.get('chessTc') || '5+0';
    if (!botOf(selBot)) selBot = (BOTS[2] || BOTS[0]).id;
    root.innerHTML = `<div class="playwrap"><div id="botLeft"><h1>Play with Bots</h1><p class="lead">Pick an opponent. Ratings are approximate. Start low and work your way up.</p><div class="btnrow modes"><a class="btn sm" href="puzzles.html">${I('puzzle')} Puzzles</a><a class="btn sm" href="two-player.html">${I('users')} Two players</a></div><div id="resume"></div><div class="bgrid" id="bgrid"></div></div><div id="bsetup"></div></div>`;
    const render = () => {
      const b = botOf(selBot);
      q('#bgrid').innerHTML = BOTS.map((x) => `<button type="button" class="bcard ${x.id === selBot ? 'on' : ''}" data-id="${x.id}" aria-pressed="${x.id === selBot}"><div class="bav" style="background:${x.color}">${AV(x)}</div><div class="bname">${esc(x.name)}</div><span class="belo">${x.elo}</span></button>`).join('');
      qa('.bcard').forEach((e) => (e.onclick = () => { selBot = e.dataset.id; Store.set('chessBot', selBot); render(); sfxp('pick'); }));
      const href = `game.html?new=bot&bot=${b.id}&color=${selColor}&tc=${encodeURIComponent(selTc)}`;
      q('#bsetup').innerHTML = `<div class="bav" style="background:${b.color}">${AV(b)}</div><h2>${esc(b.name)}</h2><div class="elo">Rating ≈ ${b.elo}</div><p class="bio">${esc(b.bio)}</p>` +
        `<h4>You play</h4><div class="seg">${[['w', '♔ White'], ['r', I('dices') + ' Random'], ['b', '♚ Black']].map(([k, t]) => `<button type="button" class="chip ${selColor === k ? 'on' : ''}" data-col="${k}">${t}</button>`).join('')}</div>` +
        `<h4>Time control</h4><div class="chips">${chips(TCS, selTc, 'tc')}</div><a class="go" id="goBtn" href="${href}">Play ${esc(b.name.split(' ')[0])}</a>`;
      qa('[data-col]').forEach((e) => (e.onclick = () => { selColor = e.dataset.col; Store.set('chessColor', selColor); render(); }));
      qa('[data-tc]').forEach((e) => (e.onclick = () => { selTc = e.dataset.tc; Store.set('chessTc', selTc); render(); }));
      const d = savedGame(), r = d && d.mode === 'bot' && resumeInfo(d);
      q('#resume').innerHTML = r && r.bot ? `<div class="resumebar"><span>${AV(r.bot, 'in')} Game in progress ${esc(r.title)}, ${esc(r.sub)}</span><a href="${r.href}" id="resumeBtn">Resume</a></div>` : '';
    };
    render();
  }

  // =========================================================== TWO PLAYERS
  // the stand-alone chess clock (clock.html) lives in clock-page.js + clock-core.js

  // Play -> Friend setup (two-player.html) lives in friend-page.js (shared time-control list: clock-ui.js)

  // =========================================================== COACH (setup UI itself is coach-ui.js, rendered inline)
  function coach() {
    const f = document.createElement('div'); f.className = 'pgpage'; f.style.cssText = 'padding-top:0';
    f.innerHTML = '<div class="btnrow"><a class="btn primary" href="play.html" id="playCoach">' + I('swords') + ' Play with your coach</a><a class="btn" href="learn.html">' + I('book-open') + ' Open lessons</a><a class="btn" href="settings.html">' + I('settings') + ' Settings</a></div><p class="sub mtop12">Changes are saved automatically on this device. The level “Learn” is the guided lesson path; the other levels change how much the coach says during a game.</p>';
    root.appendChild(f);
    if (window.CoachUI) CoachUI.init();
    if (!window.CoachUI) root.insertAdjacentHTML('afterbegin', '<p class="note m16">The coach is not available in this build.</p>');
  }

  // =========================================================== SETTINGS
  // the "Advanced" group: how the game review works (read by review-ui.js rvRun and sf-engine.js). The Review button itself never asks.
  const advancedSettings = {
    rows: [['chessReviewDepth', 'gauge', 'Review depth', 'Standard also checks close calls deeper, Quick is faster', [['standard', 'Standard'], ['quick', 'Quick']]],
      ['chessEngine', 'cpu', 'Engine', 'Stockfish is stronger and downloads once (about 2 MB). The analysis board uses this too', [['stockfish', 'Stockfish'], ['builtin', 'Built-in']]]],
    html() {
      return '<h2 class="uilist-h">Advanced</h2>\n<div class="uilist setlist" id="advSet">' + this.rows.map(([k, ic, t, sub, opts]) => {
        const cur = opts.some((o) => o[0] === Store.get(k)) ? Store.get(k) : opts[0][0];
        return `<div class="uirow uiseg" role="group" aria-label="${t}">${I(ic, 'seti')}<span class="uirow-t">${t}<span class="uirow-s">${sub}</span></span><span class="seg" role="radiogroup" aria-label="${t}">` +
          opts.map(([v, n]) => `<button type="button" role="radio" data-adv="${k}" data-v="${v}" aria-checked="${v === cur}" class="${v === cur ? 'on' : ''}">${n}</button>`).join('') + '</span></div>';
      }).join('') + '</div>';
    },
    bind() {
      qa('#advSet [data-adv]').forEach((e) => (e.onclick = () => {
        Store.set(e.dataset.adv, e.dataset.v);
        e.parentNode.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === e); x.setAttribute('aria-checked', String(x === e)); });
      }));
    },
  };
  function settings() {
    const SET = Object.assign({ theme: 'walnut', anim: true, hints: true, coords: true, autoq: false, evalbar: true, haptics: true, simple: false }, Store.getJSON('chessSettings', {}) || {});
    const TH = window.Theme || null, BOARDS = TH ? TH.boards : Object.keys(THEMES).map((k) => ({ id: k, name: k, l: THEMES[k][0], d: THEMES[k][1] }));
    if (TH) SET.theme = TH.boardId(SET.theme);
    // 4x4 preview of a palette: last-move tint, a selected square, a legal-move dot, one white and one black piece
    const mini = (b) => { let h = ''; for (let i = 0; i < 16; i++) { const r = i >> 2, c = i & 3, dk = (r + c) % 2 === 1; let x = '';
      if (i === 5) x = '<img src="pieces/white_knight.png" alt="">'; else if (i === 10) x = '<img src="pieces/black_queen.png" alt="">';
      const ov = i === 1 ? `<b style="background:${b.hl || 'transparent'}"></b>` : i === 6 ? `<b style="background:${b.hlTo || 'transparent'}"></b>` : i === 9 ? `<u style="background:${b.dot || 'rgba(0,0,0,.3)'}"></u>` : '';
      h += `<i style="background:${dk ? b.d : b.l}">${ov}${x}</i>`; } return h; };
    const MODE = TH ? TH.get() : 'dark';
    const save = () => Store.setJSON('chessSettings', SET);
    // list-row settings (ui-kit .uilist/.uirow): label left, switch / value / radio right; grouped under .uilist-h headings.
    // Switches are real checkboxes (keyboard + screen readers) drawn as .uiswitch. Every storage key is unchanged.
    const sw = (attr, t, sub, on, ic) => `<label class="uirow setsw">${ic ? I(ic, 'seti') : ''}<span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span><input type="checkbox" class="uisw-in" role="switch" ${attr} ${on ? 'checked' : ''}><span class="uiswitch" aria-hidden="true"></span></label>`;
    const tog = (k, t, sub, ic) => sw(`data-k="${k}"`, t, sub, SET[k], ic);
    const link = (href, ic, t, sub, id) => `<a class="uirow" href="${href}"${id ? ` id="${id}"` : ''}>${I(ic, 'seti')}<span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span></a>`;
    const act = (id, ic, t, sub, cls) => `<button type="button" class="uirow${cls ? ' ' + cls : ''}" id="${id}">${I(ic, 'seti')}<span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span></button>`;
    const muted = () => (window.getMuted ? window.getMuted() : Store.get('chessMuted') === '1');
    root.innerHTML = Shell.head('Settings', { acts: [{ href: 'about.html', icon: 'info', label: 'About and credits' }], lead: 'Saved on this device only.' }) + `<div class="setpage">
<h2 class="uilist-h" id="apLbl">Appearance</h2>
<div class="uilist setlist" id="appearance" role="radiogroup" aria-labelledby="apLbl">${[['dark', 'Dark', 'moon', ''], ['light', 'Light', 'sun', ''], ['system', 'System', 'monitor', 'Follows your phone or computer setting']].map(([k, t, ic, sub]) => `<button type="button" class="uirow${MODE === k ? ' on' : ''}" role="radio" data-m="${k}" aria-checked="${MODE === k}">${I(ic, 'seti')}<span class="uirow-t">${t}${sub ? `<span class="uirow-s">${sub}</span>` : ''}</span><span class="uiradio" aria-hidden="true"></span></button>`).join('')}</div>
<h2 class="uilist-h">Board</h2>
<div class="uilist setlist">
  <div class="uirow setblock"><span class="uirow-t" id="bpLbl">Board colours<span class="uirow-s">Squares, last move and legal-move dots</span></span>
    <div class="bpick" id="themes" role="radiogroup" aria-labelledby="bpLbl">${BOARDS.map((b) => `<button type="button" class="bpw ${SET.theme === b.id ? 'on' : ''}" data-t="${esc(b.id)}" role="radio" aria-checked="${SET.theme === b.id}"><span class="bpmini" aria-hidden="true">${mini(b)}</span><span class="bpname">${esc(b.name)}</span></button>`).join('')}</div></div>
  ${tog('anim', 'Move animation', '', 'chess-knight')}${tog('hints', 'Show legal moves', 'Dots on the squares a piece can go to', 'eye')}${tog('autoq', 'Always promote to queen', '', 'crown')}${tog('coords', 'Board coordinates', '', 'grid-3x3')}${tog('evalbar', 'Evaluation bar', 'Desktop and tablet', 'gauge')}${tog('simple', 'Simple mode', 'Fewer buttons and no engine bar during games', 'smile')}${tog('haptics', 'Haptic feedback', 'Short vibration when a move is made (phones that support it)', 'smartphone')}
</div>
<h2 class="uilist-h">Sound</h2>
<div class="uilist setlist">${sw('id="sfxOn"', 'Sound effects', 'Moves, captures, check and game end', !muted(), 'volume-2')}</div>
<h2 class="uilist-h">Coach</h2>
<div class="uilist setlist">${link('coach.html', 'graduation-cap', 'Coach voice and captions', 'Volume, captions and mute for the coach')}
  <div id="voiceSec" style="display:none">
    <div class="uirow setblock"><span class="uirow-t">Offline coach voices<span class="uirow-s">Download a coach voice so lessons are spoken without internet.</span></span></div>
    <label class="uirow"><span class="uirow-t">Coach</span><select id="vCoach"></select></label>
    ${act('vGo', 'download', 'Download voice', '<span id="vState"></span>')}
  </div></div>
<h2 class="uilist-h">Data and storage</h2>
<div class="uilist setlist">
  <div class="uirow setblock"><div class="kv" id="usage"><span>Saved on this device</span><span>…</span></div><div class="meter" id="meter" style="display:none"><i></i></div></div>
  ${act('persist', 'lock', 'Keep my data', 'Ask the browser not to clear it when space runs low')}${act('export', 'download', 'Export backup', 'A .json file with everything on this device')}${act('importBtn', 'upload', 'Import backup', 'Replaces everything on this device')}<input type="file" id="importFile" accept="application/json,.json" hidden>
  ${link('history.html', 'history', 'Game history', 'Your finished and imported games')}
  ${act('clrHist', 'trash-2', 'Clear game history', '', 'setwarn')}${window.Rating ? act('rtReset', 'rotate-ccw', 'Reset my rating', 'Start again from ' + Rating.core.START + '; past games no longer count', 'setwarn') : ''}${act('reset', 'triangle-alert', 'Erase all data', 'Games, history, progress and settings', 'setdanger')}
</div>
<p class="sub setnote">No account and no server: games, history, lesson progress and settings live in this browser. Export a backup to move them to another device or keep them safe. “Keep my data” asks the browser not to clear them when space runs low.</p>
<div id="installSec"><h2 class="uilist-h">App</h2>
<div class="uilist setlist">
  <button type="button" class="uirow" id="installBtn" data-pwa-install style="display:none">${I('smartphone', 'seti')}<span class="uirow-t">Install app<span class="uirow-s">Full screen, works offline</span></span></button>
  <div class="uirow setblock"><p class="note" data-pwa-ios-hint style="display:none;margin:0">On iPhone or iPad: tap the Share button, then “Add to Home Screen”.</p><p class="sub m0" id="installState">Open this site in Chrome, Edge or Safari to install it.</p></div>
</div></div>
${advancedSettings.html()}
<h2 class="uilist-h">About</h2>
<div class="uilist setlist">${link('about.html', 'info', 'About and credits', 'Made by ' + CREATOR.name)}</div>
</div>`;

    q('#sfxOn').onchange = (e) => { if (window.setMuted) window.setMuted(!e.target.checked); else Store.set('chessMuted', e.target.checked ? '0' : '1'); Shell.paintMute(); if (e.target.checked) sfxp('move'); };
    qa('#themes .bpw').forEach((e) => (e.onclick = () => {
      SET.theme = e.dataset.t; qa('#themes .bpw').forEach((x) => { x.classList.toggle('on', x === e); x.setAttribute('aria-checked', String(x === e)); });
      save(); if (TH) TH.applyBoard(SET.theme);
    }));
    qa('#appearance [data-m]').forEach((e) => (e.onclick = () => {
      if (TH) TH.set(e.dataset.m); else Store.set('chessTheme', e.dataset.m);
      qa('#appearance [data-m]').forEach((x) => { x.classList.toggle('on', x === e); x.setAttribute('aria-checked', String(x === e)); });
    }));
    advancedSettings.bind();
    qa('input[data-k]').forEach((e) => (e.onchange = () => { SET[e.dataset.k] = e.checked; save(); }));

    async function usage() {
      const e = await Store.estimate(), games = Store.history.list().length, sg = savedGame();
      q('#usage').innerHTML = `<span>App data</span><span>${bytes(e.local)} (${Store.keys().length} items)</span><span>Finished games</span><span>${games}</span><span>Game in progress</span><span>${sg ? 'yes' : 'no'}</span>` +
        `<span>Browser storage</span><span>${e.usage != null ? bytes(e.usage) + (e.quota ? ' of ' + bytes(e.quota) : '') : 'n/a'}</span><span>Persistent</span><span>${e.persisted == null ? 'unknown' : e.persisted ? 'yes' : 'not yet'}${Store.persistent() ? '' : ' (storage is blocked: data is kept only until you close this tab)'}</span>`;
      if (e.quota && e.usage != null) { q('#meter').style.display = ''; q('#meter i').style.width = Math.max(1, Math.min(100, e.usage / e.quota * 100)) + '%'; }
    }
    usage();
    q('#persist').onclick = async () => { const ok = await Store.persist(); toast(ok ? 'Done: the browser will keep your data' : 'The browser did not grant it (install the app or use it more, then try again)'); usage(); };
    q('#export').onclick = () => { const o = Store.exportAll(); download(`chess-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(o, null, 1), 'application/json'); toast(`Exported ${Object.keys(o.data).length} items`); };
    q('#importBtn').onclick = () => q('#importFile').click();
    q('#importFile').onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        let o = null; try { o = JSON.parse(rd.result); } catch (x) {}
        if (!o || o.app !== 'chess-coach') { toast('That is not a chess backup file'); return; }
        if (!confirm('Replace everything on this device with the backup (' + Object.keys(o.data || {}).length + ' items)?')) return;
        const r = Store.importAll(o); if (!r.ok) { toast(r.error); return; }
        toast('Backup restored'); setTimeout(() => location.reload(), 600);
      };
      rd.readAsText(f); e.target.value = '';
    };
    { const rr = q('#rtReset'); if (rr) rr.onclick = () => { if (confirm('Reset your rating to ' + Rating.core.START + '? Games you already played will no longer count.')) { Rating.reset(); toast('Rating reset'); } }; }
    q('#clrHist').onclick = () => { if (confirm('Delete all saved finished games?')) { Store.history.clear(); toast('History cleared'); usage(); } };
    q('#reset').onclick = () => { if (confirm('Erase ALL chess data on this device (games, history, progress, settings)? Export a backup first if unsure.')) { Store.clearAll(); toast('All data erased'); setTimeout(() => location.reload(), 600); } };

    const st = q('#installState');
    const paintInstall = () => { if (window.PWA) st.textContent = PWA.isInstalled() ? 'Running as an installed app.' : PWA.canInstall() ? '' : 'If there is no install button, use your browser menu: “Install app” or “Add to Home Screen”.'; };
    paintInstall(); window.addEventListener('pwa-change', paintInstall);

    if (window.PWA && PWA.downloadVoice) { // offline voices (pwa.js)
      q('#voiceSec').style.display = '';
      fetch('coach/coaches.json').then((r) => r.json()).then((j) => { q('#vCoach').innerHTML = j.coaches.map((c) => `<option value="${c.id}">${esc(c.name.en)}</option>`).join(''); }).catch(() => {});
      const paint = async () => {
        let t = ''; try { const c = PWA.cachedVoices && await PWA.cachedVoices(); if (c) t = Object.entries(c).map(([id, l]) => Object.entries(l).filter(([lang]) => lang === 'en').map(([lang, v]) => `${id}: ${v.complete ? 'ready' : v.count + '/' + v.total}`).join(', ')).filter(Boolean).join(', '); } catch (e) {}
        try { const s = PWA.cacheSize && await PWA.cacheSize(); if (s) t += (t ? ', ' : '') + 'cache ' + bytes(s.usage); } catch (e) {}
        q('#vState').textContent = t || 'No voices downloaded yet.';
      };
      paint();
      q('#vGo').onclick = async () => {
        const b = q('#vGo'); b.disabled = true;
        try { const r = await PWA.downloadVoice(q('#vCoach').value, 'en', (p) => { q('#vState').textContent = 'Downloading… ' + (typeof p === 'number' ? Math.round(p * 100) + '%' : p && p.total ? p.done + '/' + p.total : ''); }); toast(r && r.failed ? `Done, ${r.failed} clips failed` : 'Voice downloaded'); } catch (e) { toast('Download failed'); }
        b.disabled = false; paint();
      };
    }
  }

  // =========================================================== HISTORY (My Games)
  function history() {
    const render = () => {
      const l = Store.history.list(), am = accMap(l);
      root.innerHTML = Shell.head('My Games', { acts: [{ href: 'import.html', icon: 'download', label: 'Import games' }, { href: 'insights.html', icon: 'chart-line', label: 'Insights' }],
        lead: l.length ? esc(l.length + ' finished game' + (l.length === 1 ? '' : 's') + ' saved on this device (the latest 100 are kept).') : 'Finished games are saved here automatically.' }) +
        (l.length ? `<h2 class="pgsec">All games</h2><div class="grlist" id="hl">${l.map((r) => histItem(r, true, am)).join('')}</div>` +
          `<div class="btnrow"><button type="button" class="btn" id="dlAll">${I('download')} Download all as PGN</button><a class="btn" href="import.html">${I('download')} Import games</a><a class="btn" href="settings.html">${I('settings')} Backup and storage</a></div>`
          : `<div class="grlist" id="hl">${Shell.empty('history', 'No games yet', `<a class="btn primary" href="play.html">${I('bot')} Play a bot</a><a class="btn" href="import.html">${I('download')} Import games</a>`, 'Play a game against a bot and it shows up here when it ends, or import your chess.com or Lichess games to analyse them.')}</div>`) +
        trendCard(true);
      const tc = q('#trClear'); if (tc) tc.onclick = () => { if (confirm('Delete all saved review summaries?')) { RH().clear(); render(); toast('Review summaries cleared'); } };
      const da = q('#dlAll'); if (da) da.onclick = () => download('chess-games.pgn', Store.history.list().map((r) => r.pgn).join('\n\n'), 'application/x-chess-pgn');
    };
    // row actions ("…" button -> sheet): open review, analysis board, copy PGN, download, open on chess.com / Lichess, delete
    root.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('#hl [data-gr="menu"]'); if (!b) return;
      const row = b.closest('.gr'), rec = row && Store.history.get(row.dataset.id); if (!rec || !GR()) return;
      GR().sheet(GR().label(GR().fromHistory(rec, { bots: BOTS, tcOf })), histActions(rec), (a) => {
        if (a.act === 'copy') copy(rec.pgn, 'PGN copied');
        else if (a.act === 'dl') download(`game-${new Date(rec.date).toISOString().slice(0, 10)}-${rec.id}.pgn`, rec.pgn, 'application/x-chess-pgn');
        else if (a.act === 'del') { if (confirm('Delete this game from your history?')) { Store.history.remove(rec.id); render(); toast('Deleted'); } }
      });
    });
    render();
    if (location.hash === '#trend') { const t = q('#trend'); if (t) t.scrollIntoView(); }
  }

  // =========================================================== ABOUT
  // The app's maker, shown at the top of About (and named in Settings). Leave a link '' to hide its row.
  const CREATOR = {
    name: 'Haroon Ali',
    photo: 'https://github.com/Haroon966.png?size=128', // live GitHub profile picture: follows any change on GitHub; offline it falls back to the initials
    role: 'Designed and built Chess Mate: the bots, the talking coach, the lessons and the artwork.',
    links: [
      ['code-xml', 'GitHub', '@Haroon966', 'https://github.com/Haroon966'],
      ['chess-knight', 'Source code', 'Haroon966/Chess-Mate', 'https://github.com/Haroon966/Chess-Mate'],
      ['camera', 'Instagram', '@haroon.1920', 'https://www.instagram.com/haroon.1920/'],
      ['briefcase', 'LinkedIn', '', ''],
      ['mail', 'Email', 'haroon.orenda@gmail.com', 'mailto:haroon.orenda@gmail.com'],
    ],
  };
  function about() {
    const cl = CREATOR.links.filter((l) => l[3]).map(([ic, t, sub, href]) => `<a class="uirow" href="${esc(href)}"${href.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${I(ic, 'seti')}<span class="uirow-t">${esc(t)}${sub ? `<span class="uirow-s">${esc(sub)}</span>` : ''}</span>${I(href.startsWith('http') ? 'external-link' : 'chevron-right', 'setchev')}</a>`).join('');
    root.innerHTML = `${Shell.head('About', { back: 'settings.html', backLabel: 'Back to Settings', lead: 'A free chess game with bots, a spoken coach and guided lessons. It runs entirely in your browser: no account, no ads, no tracking, no server.' })}
<section class="card credit" aria-labelledby="crH"><div class="cr-top"><span class="cr-av" aria-hidden="true" data-ini="${esc(CREATOR.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}">${CREATOR.photo ? `<img src="${esc(CREATOR.photo)}" alt="" width="64" height="64" decoding="async" onerror="this.replaceWith(this.parentNode.dataset.ini)">` : esc(CREATOR.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span><div><span class="cr-k">Made with ${I('heart', 'cr-heart')} by</span><h2 id="crH">${esc(CREATOR.name)}</h2></div></div><p class="cr-role">${esc(CREATOR.role)}</p><div class="uilist setlist cr-links">${cl}</div></section>
<section class="card"><h2>Where your data lives</h2><p class="m0">Games, finished-game history, lesson progress and settings are stored in this browser (local storage). Export a backup from <a href="settings.html" class="c-green">Settings</a> to keep a copy or move to another device.</p></section>
<section class="card"><h2>Code</h2><ul class="plain"><li>The chess rules, bots, coach and interface are original to this project. No third-party chess engine is bundled.</li><li>Puzzles and lessons are hand-written; no Lichess puzzle database is included.</li></ul></section>
<section class="card"><h2>Artwork</h2><ul class="plain"><li>Piece images and app icons were AI-generated by the project owner. Check the generator terms before commercial redistribution.</li></ul></section>
<section class="card"><h2>Coach voices</h2><ul class="plain"><li>Clips were generated with Microsoft Edge neural text-to-speech voices via the unofficial <code>edge-tts</code> library. Confirm the licence terms before commercial redistribution; regenerate the audio with a clearly licensed voice if in doubt.</li></ul></section>
<section class="card"><h2>Fonts</h2><ul class="plain"><li>Noto Nastaliq Urdu and Noto Naskh Arabic (SIL Open Font License 1.1), self-hosted with the app (the fonts/ folder) and cached for offline use. No request goes to Google or any other third party for fonts.</li></ul></section>
<section class="card"><h2>chess.com and Lichess games</h2><ul class="plain"><li><span class="hq">“</span>Analyse my games” fetches your games directly from your browser using chess.com’s and Lichess’s free public APIs (no key, no login). No server of ours is involved.</li><li>The username you type is saved only on this device. Imported games are stored in this browser like your own games and analysed by the engine on your device.</li><li>New games can take a few hours to appear in chess.com’s public data; you can paste a PGN instead.</li></ul></section>
<section class="card"><h2>Trademarks</h2><p class="m0"><span class="hq">“</span>Chess Mate” is a working name. This game is not affiliated with, endorsed by or sponsored by Chess.com, Lichess, Microsoft or Google. Chess.com is a trademark of Chess.com, LLC, and Lichess of the Lichess.org association; they are named here only to say where imported games come from.</p></section>
<section class="card"><h2>Version</h2><div class="kv"><span>Interface</span><span>v0.5 (multi-page)</span><span>Storage schema</span><span>${Store.SCHEMA}</span><span>App version</span><span id="swv">–</span></div></section>`;
    if (window.PWA && PWA.swVersion) PWA.swVersion().then((v) => { if (v) q('#swv').textContent = v; }).catch(() => {});
  }

  ({ home, play, coach, settings, history, about }[PG] || (() => {}))();
  document.documentElement.dataset.ready = PG;
})();
