// Shell: shared chrome for every page (sidebar on desktop, bottom tab bar + "More" sheet on phones, toast/modal/promo
// containers) and the page skeleton chosen by <body data-page="home|play|game|learn|two|coach|settings|history|about">.
// All links are RELATIVE so the site works from any sub-path (GitHub Pages project sites).
(function (root) {
  'use strict';
  const body = document.body, PAGE = body.dataset.page || '';
  const ESC = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // shared constants (app.js and pages.js read these instead of keeping their own copies)
  const TCS = [
    { k: 'none', label: 'No clock', sub: 'untimed' },
    { k: '1+0', base: 60, inc: 0, label: '1 min', sub: 'Bullet' },
    { k: '3+0', base: 180, inc: 0, label: '3 min', sub: 'Blitz' },
    { k: '3+2', base: 180, inc: 2, label: '3 | 2', sub: 'Blitz' },
    { k: '5+0', base: 300, inc: 0, label: '5 min', sub: 'Blitz' },
    { k: '10+0', base: 600, inc: 0, label: '10 min', sub: 'Rapid' },
    { k: '15+10', base: 900, inc: 10, label: '15 | 10', sub: 'Rapid' },
    { k: '30+0', base: 1800, inc: 0, label: '30 min', sub: 'Classical' },
  ];
  const THEMES = { green: ['#eeeed2', '#769656'], brown: ['#f0d9b5', '#b58863'], blue: ['#dee3e6', '#8ca2ad'], gray: ['#e6e6e6', '#8a8a8a'], purple: ['#efefef', '#8877b7'] };
  const tcOf = (k) => TCS.find((t) => t.k === k && t.base) || null;

  root.ChessShared = { TCS, THEMES, tcOf };
  if (!PAGE) return; // legacy single-page index: constants only, nothing to inject

  // line icons (24x24, currentColor) used by the sidebar, tab bar and "More" sheet
  const SVG = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    play: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="14" r="1.2"/><circle cx="15" cy="14" r="1.2"/>',
    learn: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>',
    two: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c3 .2 5 2.3 5 5.3"/>',
    game: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    coach: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9.5h8M8 12.5h5"/>',
    clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5M12 2.5V5"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r=".7"/>',
    soundOn: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    soundOff: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
    // analysis board: a magnifier with a plus (distinct from the flip arrows)
    analyze: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M8 10.5h5M10.5 8v5"/>',
    flip: '<path d="M7 4L4 7l3 3"/><path d="M4 7h13a3 3 0 0 1 3 3"/><path d="M17 20l3-3-3-3"/><path d="M20 17H7a3 3 0 0 1-3-3"/>',
    more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    puzzles: '<path d="M10 3h4v3a2 2 0 1 0 0 4v0h3v4h-3a2 2 0 1 1 0 4v3H4v-4h3a2 2 0 1 0 0-4H4V3h6z" transform="translate(1 0)"/>',
  };
  const ico = (k) => `<svg class="ni" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SVG[k] || ''}</svg>`;

  // key, label, icon, href, element id (kept from the old SPA so scripts/tests can find them)
  const LINKS = [
    ['home', 'Home', '🏠', 'index.html', 'navHome'],
    ['play', 'Play Bots', '🤖', 'play.html', 'navBot'],
    ['puzzles', 'Puzzles', '🧩', 'puzzles.html', 'navPuzzles'],
    ['learn', 'Learn', '📘', 'learn.html', 'navLearn'],
    ['two', 'Two Players', '👥', 'two-player.html', 'navTwo'],
    ['clock', 'Chess Clock', '⏱️', 'clock.html', 'navClock'],
    ['analyze', 'Analyze', '🧠', 'analyze.html', 'navAnalyze'],
    ['game', 'Board', '♟️', 'game.html', 'navBoard'],
    ['coach', 'Coach', '🎓', 'coach.html', 'navCoach'],
    ['history', 'History', '🕘', 'history.html', 'navHistory'],
    ['settings', 'Settings', '⚙️', 'settings.html', 'navSettings'],
    ['about', 'About', 'ℹ️', 'about.html', 'navAbout'],
  ];
  // phone tab bar: Play, Learn, Analyze, More (More = Home, Puzzles, Two players, Coach, Board, History, Settings, About, Sound)
  const TABS = [['play', 'Play'], ['learn', 'Learn'], ['analyze', 'Analyze']];
  const MORE = ['home', 'puzzles', 'two', 'clock', 'coach', 'game', 'history', 'settings', 'about'];
  const BOARD = PAGE === 'game' || PAGE === 'learn' || PAGE === 'analyze';
  let current = PAGE;

  const side = LINKS.map(([k, t, i, h, id]) => `<a class="snl" id="${id}" data-k="${k}" href="${h}"><i>${ico(k)}</i><span>${t}</span></a>`).join('');
  const nav = document.createElement('nav');
  nav.id = 'sidenav'; nav.setAttribute('aria-label', 'Main');
  nav.innerHTML = `<a class="brand" href="index.html"><img class="appicon" src="icons/icon-192.png" alt="" width="34" height="34">Chess Mate</a>${side}` +
    (BOARD ? `<button class="snl" id="navFlip" type="button"><i>${ico('flip')}</i><span>Flip board</span></button>` : '') +
    `<button class="snl" id="muteBtn" type="button"><i>${ico('soundOn')}</i><span>Sound: On</span></button><div class="grow"></div><div class="ver">Local · v0.5</div>`;

  const tabs = document.createElement('nav');
  tabs.id = 'tabbar'; tabs.setAttribute('aria-label', 'Main');
  tabs.innerHTML = TABS.map(([k, t]) => `<a class="tab" data-k="${k}" href="${LINKS.find((l) => l[0] === k)[3]}"><i>${ico(k)}</i><span>${t}</span></a>`).join('') +
    `<button class="tab" id="moreBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="moreSheet"><i>${ico('more')}</i><span>More</span></button>`;

  const more = document.createElement('div');
  more.id = 'moreSheet'; more.hidden = true;
  more.innerHTML = '<nav class="msheet" aria-label="More">' + MORE.map((k) => { const l = LINKS.find((x) => x[0] === k); return `<a class="mlink" data-k="${k}" href="${l[3]}"><i>${ico(k)}</i><span>${l[1]}</span></a>`; }).join('') +
    `<button class="mlink" id="muteBtn2" type="button"><i>${ico('soundOn')}</i><span>Sound: On</span></button></nav>`;

  const view = document.createElement('div'); view.className = 'viewhost'; view.id = 'viewhost';
  if (BOARD) {
    const IS_GAME = PAGE === 'game';
    const controls = IS_GAME ? `
    <div id="ctl">
      <div id="navrow">
        <button id="bFirst" title="Start (↑)" aria-label="First move">⏮</button><button id="bPrev" data-ic="◀" data-l="Back" title="Back (←)" aria-label="Previous move"><span aria-hidden="true">◀</span></button>
        <button id="bNext" data-ic="▶" data-l="Next" title="Forward (→)" aria-label="Next move"><span aria-hidden="true">▶</span></button><button id="bLast" title="Latest (↓)" aria-label="Latest move">⏭</button>
      </div>
      <div id="ctlq">
        <button id="undoBtn" data-ic="↶">Takeback</button><button id="hintBtn" data-ic="💡" hidden>Hint</button>
        <button id="ctlMore" data-ic="⋯" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="acts">More</button>
      </div>
    </div>
    <div id="acts" role="group" aria-label="Game actions">
      <button class="primary" id="newBtn">New game</button><button id="flipBtn">Flip board</button>
      <button id="resignBtn">🏳 Resign</button><button id="drawBtn">½ Draw</button><button id="reviewBtn">📊 Review</button>
      <button id="pgnBtn">📋 PGN / FEN</button>
    </div>` : `
    <div id="navrow">
      <button id="bFirst" title="Start (↑)" aria-label="First move">⏮</button><button id="bPrev" title="Back (←)" aria-label="Previous move">◀</button>
      <button id="bNext" title="Forward (→)" aria-label="Next move">▶</button><button id="bLast" title="Latest (↓)" aria-label="Latest move">⏭</button>
    </div>
    <div id="acts">
      <button class="primary" id="newBtn">New game</button><button id="undoBtn">Takeback</button><button id="flipBtn">Flip</button>
      <button id="resignBtn">🏳 Resign</button><button id="drawBtn">½ Draw</button><button id="reviewBtn">📊 Review</button>
      <button id="pgnBtn">📋 PGN / FEN</button>
    </div>`;
    view.innerHTML = `
<div id="main" class="page">
  ${IS_GAME ? `<header id="appbar"><a id="abBack" class="ab-btn" href="play.html" aria-label="Back to Play">←</a><div id="abTitle"></div><button id="abMenu" class="ab-btn" type="button" aria-label="Game menu" aria-haspopup="true" aria-expanded="false" aria-controls="acts">⋯</button></header>` : ''}
  <div id="boardCol">
    <div class="bar pad" id="topBar"></div>
    <div class="row">
      <div id="eval"><div id="evalFill"></div><div id="evalTxt"></div></div>
      <div id="boardWrap"><div id="board" role="grid" aria-label="Chess board"></div><svg id="marks" viewBox="0 0 800 800" aria-hidden="true"></svg><div id="overlay"></div></div>
    </div>
    <div class="bar pad" id="botBar"></div>
  </div>
  <div id="panel">
    <div id="ptitle">Play</div>
    <div id="coachBox" style="display:none"></div>
    <div id="gameInfo"></div>
    <div id="anaBox" class="hide"></div>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="revLine"></div>
    <select id="level" class="hide" aria-label="Bot level"><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option><option value="4">4</option></select>
    <div id="lessonPane"></div>
    <div id="moves"></div>${controls}
  </div>
  ${IS_GAME ? '<button id="mvBtn" type="button" aria-label="All moves" title="All moves">☰</button>' : ''}
</div>`;
    if (PAGE === 'learn') body.classList.add('learn-mode');
  } else {
    view.innerHTML = `<main id="pgRoot" class="page pgpage pg-${PAGE}"></main>`;
    if (PAGE === 'coach') view.innerHTML = '<main id="pgRoot" class="page pgpage pg-coach"><div id="cmodal" class="inline open"></div></main>';
  }

  const extras = document.createElement('div');
  extras.innerHTML = '<div id="promo" role="dialog" aria-modal="true" aria-label="Choose promotion piece"><div id="promoChoices"></div></div><div id="modal"></div><div id="toast" role="status" aria-live="polite"></div><div id="sheetBack"></div>';

  body.prepend(nav, view, tabs, more, ...extras.children);

  // ---------- current-page highlight ----------
  function setCurrent(k) {
    current = k;
    document.querySelectorAll('#sidenav .snl[data-k], #tabbar .tab[data-k], #moreSheet .mlink[data-k]').forEach((a) => {
      const on = a.dataset.k === k; if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const mb = document.getElementById('moreBtn'); if (mb) { const on = MORE.includes(k); mb.classList.toggle('cur', on); if (on) mb.setAttribute('aria-current', 'true'); else mb.removeAttribute('aria-current'); }
  }
  setCurrent(PAGE);

  // ---------- More sheet ----------
  const moreBtn = document.getElementById('moreBtn');
  function openMore(v, noFocus) {
    more.hidden = !v; moreBtn.setAttribute('aria-expanded', v ? 'true' : 'false');
    if (v) { const f = more.querySelector('a'); if (f) f.focus(); } else if (!noFocus) moreBtn.focus();
  }
  moreBtn.addEventListener('click', () => openMore(more.hidden));
  more.addEventListener('click', (e) => { if (e.target === more) openMore(false); });
  more.addEventListener('keydown', (e) => { // arrow keys walk the list, Tab stays inside while open
    const items = [...more.querySelectorAll('a, button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Tab') { e.preventDefault(); items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus(); }
  });

  // ---------- game screen: overflow menu + coach sheet + full move list ----------
  const mq = root.matchMedia ? root.matchMedia('(max-width:820px), (orientation:landscape) and (max-height:700px) and (max-width:1000px)') : { matches: false };
  function setMenu(v) {
    body.classList.toggle('menu-open', v);
    ['ctlMore', 'abMenu'].forEach((id) => { const b = document.getElementById(id); if (b) b.setAttribute('aria-expanded', v ? 'true' : 'false'); });
    if (v) { const f = document.querySelector('#acts button:not(:disabled)'); if (f) f.focus(); }
  }
  function setCoachSheet(v) { body.classList.toggle('coach-sheet', v); }
  if (PAGE === 'game') {
    const gm = document.getElementById('ctlMore'), am = document.getElementById('abMenu');
    const tg = () => setMenu(!body.classList.contains('menu-open'));
    gm.addEventListener('click', tg); am.addEventListener('click', tg);
    document.getElementById('acts').addEventListener('click', (e) => { if (e.target.closest('button')) setMenu(false); });
    document.getElementById('hintBtn').addEventListener('click', () => { const h = document.getElementById('cbHint'); if (h) h.click(); });
    document.getElementById('mvBtn').addEventListener('click', () => { if (root.openMoveList) root.openMoveList(); });
  }
  document.getElementById('sheetBack').addEventListener('click', () => { setMenu(false); setCoachSheet(false); });
  // tap the coach strip (or learn-page bubble) to expand it; buttons inside keep their own action
  document.addEventListener('click', (e) => {
    const cb = e.target.closest && e.target.closest('#coachBox'); if (!cb) return;
    if (e.target.closest('button, a, .cb-offers')) { if (e.target.closest('.cb-x')) setCoachSheet(false); return; }
    if (body.classList.contains('learn-mode')) { if (e.target.closest('.cb-cap')) body.classList.toggle('cap-open'); return; }
    if (PAGE === 'game' && mq.matches) setCoachSheet(!body.classList.contains('coach-sheet'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!more.hidden) openMore(false);
    else if (body.classList.contains('menu-open')) { setMenu(false); const g = document.getElementById('ctlMore'); if (g) g.focus(); }
    else if (body.classList.contains('coach-sheet')) setCoachSheet(false);
  });

  // ---------- sound toggle (sound.js, when loaded, owns the real flag; otherwise just the stored value) ----------
  const isMuted = () => (root.getMuted ? root.getMuted() : root.Store && Store.get('chessMuted') === '1');
  function paintMute() {
    const m = isMuted(); const lab = m ? 'Sound: Off' : 'Sound: On', ic = ico(m ? 'soundOff' : 'soundOn');
    ['muteBtn', 'muteBtn2'].forEach((id) => { const b = document.getElementById(id); if (b) b.innerHTML = `<i>${ic}</i><span>${lab}</span>`; });
  }
  function toggleMute() {
    const m = !isMuted();
    if (root.setMuted) root.setMuted(m); else if (root.Store) Store.set('chessMuted', m ? '1' : '0');
    paintMute(); if (root.sfx) root.sfx('pick');
  }
  ['muteBtn', 'muteBtn2'].forEach((id) => document.getElementById(id).addEventListener('click', toggleMute));
  paintMute();

  // ---------- toast ----------
  let toastT = 0;
  function toast(t) { const e = document.getElementById('toast'); if (!e) return; e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2600); }

  // expose the MEASURED tab bar height to CSS (--tabh); a ResizeObserver also catches rotation / bar hidden on the game screen
  function sizeVars() { const b = document.getElementById('tabbar'); document.documentElement.style.setProperty('--tabh', (b && b.offsetHeight ? b.offsetHeight : 0) + 'px'); }
  sizeVars(); addEventListener('resize', sizeVars); addEventListener('orientationchange', sizeVars);
  if (root.ResizeObserver) { try { new ResizeObserver(sizeVars).observe(document.getElementById('tabbar')); } catch (e) {} }

  root.Shell = { page: PAGE, setCurrent, toast, setMenu, setCoachSheet, paintMute, esc: ESC, TCS, THEMES, tcOf, isBoard: BOARD, current: () => current };
})(window);
