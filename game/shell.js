// Shell: shared chrome for every page (sidebar on desktop, 5-tab bottom bar + sub-tab row on phones, toast/modal/promo
// containers) and the page skeleton chosen by <body data-page="home|play|game|learn|two|coach|settings|history|about|import|...">.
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
  // board palettes: id -> [light, dark]; single source is theme.js (window.Theme.boards). Old ids (green, brown, blue, gray,
  // purple) still resolve (non-enumerable aliases) so saved settings keep working; the default palette is Walnut.
  const THEMES = {};
  ((root.Theme && root.Theme.boards) || [{ id: 'walnut', l: '#eadab9', d: '#a8754f' }]).forEach((b) => { THEMES[b.id] = [b.l, b.d]; });
  Object.entries((root.Theme && root.Theme.alias) || {}).forEach(([k, v]) => { if (THEMES[v]) Object.defineProperty(THEMES, k, { value: THEMES[v], enumerable: false }); });
  if (!THEMES.green) Object.defineProperty(THEMES, 'green', { value: THEMES.walnut || Object.values(THEMES)[0], enumerable: false });
  const tcOf = (k) => TCS.find((t) => t.k === k && t.base) || null;

  root.ChessShared = { TCS, THEMES, tcOf };
  if (!PAGE) return; // legacy single-page index: constants only, nothing to inject

  // Lucide line icons (icons.js) used by the sidebar and tab bar; class "ni" keeps the nav sizing/colours
  const NI = { home: 'house', play: 'bot', learn: 'book-open', two: 'users', game: 'grid-3x3', coach: 'graduation-cap', clock: 'timer', history: 'history', settings: 'settings', about: 'info',
    soundOn: 'volume-2', soundOff: 'volume-x', analyze: 'search', import: 'download', flip: 'refresh-cw', more: 'menu', puzzles: 'puzzle' };
  // ICON_FALLBACK: newer icons -> an older one, for when a stale cached icons.js (from before the icon was added) is served with a new shell.js
  const ICON_FALLBACK = { 'chess-knight': 'swords' };
  const IC = (n, c) => (root.Icon ? root.Icon(root.Icon.has && !root.Icon.has(n) && ICON_FALLBACK[n] ? ICON_FALLBACK[n] : n, c) : '');
  const ico = (k) => IC(NI[k] || k, 'ni');

  // Navigation: 5 tab sections (Home, Play, Puzzles, Learn, Review). Phones get a 5-tab bottom bar; desktop a sidebar whose
  // current section expands to its pages. Settings/About is a section too (noTab: not in the phone tab bar; reached from the
  // Home header on phones, listed at the bottom of the desktop sidebar). Inside a section every page is one tap away through
  // the sub-tab row at the top of the page (subnav, not on board pages).
  // [key, label, Lucide icon, href, legacy element id (kept: coach-ui.js / tests look these ids up)]
  const SECTIONS = [
    { k: 'home', label: 'Home', icon: 'house', pages: [['home', 'Home', 'house', 'index.html', 'navHome']] },
    { k: 'play', label: 'Play', icon: 'swords', pages: [['play', 'Bots', 'bot', 'play.html', 'navBot'], ['two', 'Friend', 'users', 'two-player.html', 'navTwo'], ['clock', 'Clock', 'timer', 'clock.html', 'navClock']], also: ['game'] },
    { k: 'puzzles', label: 'Puzzles', icon: 'puzzle', pages: [['puzzles', 'Puzzles', 'puzzle', 'puzzles.html', 'navPuzzles'], ['train', 'Training', 'target', 'train.html', 'navTrain']] },
    { k: 'learn', label: 'Learn', icon: 'graduation-cap', pages: [['learn', 'Lessons', 'book-open', 'learn.html', 'navLearn'], ['coach', 'Coach', 'message-circle', 'coach.html', 'navCoach'], ['openings', 'Openings', 'book-marked', 'openings.html', 'navOpenings'], ['endgames', 'Endgames', 'crown', 'endgames.html', 'navEndgames']] },
    { k: 'review', label: 'Review', icon: 'chart-column', pages: [['history', 'Games', 'list', 'history.html', 'navHistory'], ['mistakes', 'Mistakes', 'crosshair', 'mistakes.html', 'navMistakes'], ['insights', 'Insights', 'chart-line', 'insights.html', 'navInsights'], ['import', 'Import', 'download', 'import.html', 'navImport'], ['analyze', 'Analysis board', 'microscope', 'analyze.html', 'navAnalyze']] },
    { k: 'settings', label: 'Settings', icon: 'settings', noTab: true, pages: [['settings', 'Settings', 'settings', 'settings.html', 'navSettings'], ['about', 'About', 'info', 'about.html', 'navAbout']] },
  ];
  const LINKS = [].concat(...SECTIONS.map((s) => s.pages)); // flat [key, label, icon, href, id] (other scripts may read Shell.LINKS)
  const sectionOf = (k) => SECTIONS.find((s) => s.pages.some((p) => p[0] === k) || (s.also || []).includes(k)) || SECTIONS[0];
  const BOARD = PAGE === 'game' || PAGE === 'learn' || PAGE === 'analyze';
  const SEC = sectionOf(PAGE);
  let current = PAGE;

  const sideOf = (s) => {
    const sub = s.pages.length > 1 ? `<div class="sng" data-s="${s.k}"${s === SEC ? '' : ' hidden'}>${s.pages.map(([k, t, i, h, id]) => `<a class="snl sub" id="${id}" data-k="${k}" href="${h}"><i>${IC(i, 'ni')}</i><span>${t}</span></a>`).join('')}</div>`
      : `<span hidden>${s.pages.map(([k, t, i, h, id]) => `<a id="${id}" data-k="${k}" href="${h}"></a>`).join('')}</span>`;
    return `<a class="snl sec" data-s="${s.k}" href="${s.pages[0][3]}"><i>${IC(s.icon, 'ni')}</i><span>${s.label}</span></a>${sub}`;
  };
  const side = SECTIONS.filter((s) => !s.noTab).map(sideOf).join(''), sideEnd = SECTIONS.filter((s) => s.noTab).map(sideOf).join('');
  const nav = document.createElement('nav');
  nav.id = 'sidenav'; nav.setAttribute('aria-label', 'Main');
  nav.innerHTML = `<a class="brand" href="index.html"><img class="appicon" src="icons/icon-192.png" alt="" width="34" height="34">Chess Mate</a>${side}` +
    `<div class="grow"></div>${sideEnd}<button class="snl" id="muteBtn" type="button"><i>${ico('soundOn')}</i><span>Sound: On</span></button><div class="ver">Local, v0.6</div>`;

  const tabs = document.createElement('nav');
  tabs.id = 'tabbar'; tabs.setAttribute('aria-label', 'Main');
  tabs.innerHTML = SECTIONS.filter((s) => !s.noTab).map((s) => `<a class="tab" data-s="${s.k}" href="${s.pages[0][3]}"><i>${IC(s.icon, 'ni')}</i><span>${s.label}</span></a>`).join('');

  // sub-tab row for the current section (pages with a #pgRoot only; board pages keep their full height for the board)
  const subnav = SEC.pages.length > 1 && !BOARD ? `<nav class="subnav" aria-label="${SEC.label}">${SEC.pages.map(([k, t, i, h]) => `<a class="subt" data-k="${k}" href="${h}"${k === PAGE ? ' aria-current="page"' : ''}>${IC(i)}<span>${t}</span></a>`).join('')}</nav>` : '';

  const view = document.createElement('div'); view.className = 'viewhost'; view.id = 'viewhost';
  if (BOARD) {
    const IS_GAME = PAGE === 'game';
    const controls = IS_GAME ? `
    <div id="ctl">
      <div id="navrow">
        <button id="bFirst" title="Start (↑)" aria-label="First move">${IC('chevrons-left')}</button><button id="bPrev" data-l="Back" title="Back (←)" aria-label="Previous move">${IC('chevron-left')}</button>
        <button id="bNext" data-l="Next" title="Forward (→)" aria-label="Next move">${IC('chevron-right')}</button><button id="bLast" title="Latest (↓)" aria-label="Latest move">${IC('chevrons-right')}</button>
      </div>
      <div id="ctlq">
        <button id="undoBtn">${IC('undo-2')}<span>Takeback</span></button><button id="hintBtn" hidden>${IC('lightbulb')}<span>Hint</span></button>
        <button id="ctlMore" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="acts">${IC('ellipsis')}<span>More</span></button>
      </div>
    </div>
    <div id="acts" role="group" aria-label="Game actions">
      <button class="primary" id="newBtn">New game</button><button id="flipBtn">Flip board</button>
      <button id="resignBtn">${IC('flag')} Resign</button><button id="drawBtn">${IC('handshake')} Draw</button><button id="reviewBtn">${IC('chart-column')} Review</button>
      <button id="pgnBtn">${IC('clipboard')} PGN / FEN</button><button id="muteBtn2" type="button"></button>
    </div>` : `
    <div id="navrow">
      <button id="bFirst" title="Start (↑)" aria-label="First move">${IC('chevrons-left')}</button><button id="bPrev" title="Back (←)" aria-label="Previous move">${IC('chevron-left')}</button>
      <button id="bNext" title="Forward (→)" aria-label="Next move">${IC('chevron-right')}</button><button id="bLast" title="Latest (↓)" aria-label="Latest move">${IC('chevrons-right')}</button>
    </div>
    <div id="acts">
      <button class="primary" id="newBtn">New game</button><button id="undoBtn">Takeback</button><button id="flipBtn">Flip</button>
      <button id="resignBtn">${IC('flag')} Resign</button><button id="drawBtn">${IC('handshake')} Draw</button><button id="reviewBtn">${IC('chart-column')} Review</button>
      <button id="pgnBtn">${IC('clipboard')} PGN / FEN</button><button id="muteBtn2" type="button"></button>
    </div>`;
    view.innerHTML = `
<div id="main" class="page">
  ${IS_GAME ? `<header id="appbar"><a id="abBack" class="ab-btn" href="play.html" aria-label="Back to Play">${IC('arrow-left')}</a><div id="abTitle"></div><button id="abMenu" class="ab-btn" type="button" aria-label="Game menu" aria-haspopup="true" aria-expanded="false" aria-controls="acts">${IC('ellipsis')}</button></header>` : ''}
  <div id="boardCol">
    <div class="bar pad" id="topBar"></div>
    <div class="row">
      <div id="eval"><div id="evalFill"></div><div id="evalTxt"></div></div>
      <div id="boardWrap"><div id="board" role="grid" aria-label="Chess board"></div><svg id="marks" viewBox="0 0 800 800" aria-hidden="true"></svg><div id="overlay"></div></div>
    </div>
    <div id="gSlim" aria-live="polite"></div>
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
  ${IS_GAME ? `<button id="mvBtn" type="button" aria-label="All moves" title="All moves">${IC('list')}</button>` : ''}
  ${PAGE === 'learn' ? '' : `<nav id="gBar" class="bbar gbar" aria-label="Board controls">
    <button type="button" class="bbar-btn" id="gbOpt" aria-haspopup="dialog"><i>${IC('list')}</i><span>Options</span></button>${PAGE === 'analyze' ? `<button type="button" class="bbar-btn" id="gbExp" aria-pressed="false" aria-label="Opening explorer"><i>${IC('book-open')}</i><span>Explorer</span></button>` : ''}<button type="button" class="bbar-btn" id="gbMain"><i>${IC(IS_GAME ? 'undo-2' : 'activity')}</i><span>${IS_GAME ? 'Takeback' : 'Lines'}</span></button><button type="button" class="bbar-btn" id="gbBack" aria-label="Back one move"><i>${IC('chevron-left')}</i><span>Back</span></button><button type="button" class="bbar-btn" id="gbFwd" aria-label="Forward one move"><i>${IC('chevron-right')}</i><span>Forward</span></button>
  </nav>`}
</div>`;
    // phones (<= 700 px, portrait): one bottom bar (#gBar, review-ui.js gbPaint) on game / analysis / analyze screens; gb-* = which slots it shows
    if (PAGE !== 'learn') body.classList.add('gbar', IS_GAME ? 'gb-game' : 'gb-ana');
    if (PAGE === 'analyze') body.classList.add('bview');
    if (PAGE === 'learn') body.classList.add('learn-mode');
  } else {
    view.innerHTML = subnav + `<main id="pgRoot" class="page pgpage pg-${PAGE}"></main>`;
    if (PAGE === 'coach') view.innerHTML = subnav + '<main id="pgRoot" class="page pgpage pg-coach"><div id="cmodal" class="inline open"></div></main>';
  }

  const extras = document.createElement('div');
  extras.innerHTML = '<div id="promo" role="dialog" aria-modal="true" aria-label="Choose promotion piece"><div id="promoChoices"></div></div><div id="modal"></div><div id="toast" role="status" aria-live="polite"></div><div id="sheetBack"></div>';

  body.prepend(nav, view, tabs, ...extras.children);

  // desktop (> 1000 px): move the first/back/next/last buttons from the side panel to under the board; phones keep them where they are
  if (BOARD && window.matchMedia) {
    const nr = document.getElementById('navrow'), col = document.getElementById('boardCol');
    if (nr && col) {
      const home = nr.parentNode, after = nr.nextSibling, mq = window.matchMedia('(min-width:1001px)');
      const place = () => {
        if (mq.matches) { if (nr.parentNode !== col) { col.appendChild(nr); nr.classList.add('under'); } }
        else if (nr.parentNode !== home) { home.insertBefore(nr, after && after.parentNode === home ? after : null); nr.classList.remove('under'); }
      };
      place(); if (mq.addEventListener) mq.addEventListener('change', place); else if (mq.addListener) mq.addListener(place);
    }
  }

  // ---------- current-page highlight: the page link (sidebar sub-links, sub-tab row) and its section (tab bar, sidebar) ----------
  function setCurrent(k) {
    current = k; const sec = sectionOf(k).k;
    document.querySelectorAll('#sidenav .snl.sub[data-k], .subnav .subt[data-k]').forEach((a) => {
      if (a.dataset.k === k) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.querySelectorAll('#tabbar .tab[data-s], #sidenav .snl.sec[data-s]').forEach((a) => {
      const on = a.dataset.s === sec; a.classList.toggle('cur', on);
      if (on) a.setAttribute('aria-current', a.getAttribute('href') === (sectionOf(k).pages.find((p) => p[0] === k) || [])[3] && sectionOf(k).pages.length === 1 ? 'page' : 'true'); else a.removeAttribute('aria-current');
    });
  }
  setCurrent(PAGE);
  { const c = document.querySelector('.subnav [aria-current]'); if (c && c.scrollIntoView) try { c.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {} }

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
  root.openCoachSheet = () => setCoachSheet(true); // Options > Coach (review-ui.js)
  document.getElementById('sheetBack').addEventListener('click', () => { setMenu(false); setCoachSheet(false); });
  // tap the coach strip (or learn-page bubble) to expand it; buttons inside keep their own action
  document.addEventListener('click', (e) => {
    const cb = e.target.closest && e.target.closest('#coachBox'); if (!cb) return;
    if (e.target.closest('button, a, .cb-offers, .cb-talk')) { if (e.target.closest('.cb-x')) setCoachSheet(false); return; }
    if (body.classList.contains('learn-mode')) { if (e.target.closest('.cb-cap')) body.classList.toggle('cap-open'); return; }
    if (PAGE === 'game' && mq.matches) setCoachSheet(!body.classList.contains('coach-sheet'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (body.classList.contains('menu-open')) { setMenu(false); const g = document.getElementById('ctlMore'); if (g) g.focus(); }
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
  ['muteBtn', 'muteBtn2'].forEach((id) => { const b = document.getElementById(id); if (b) b.addEventListener('click', toggleMute); });
  paintMute();

  // ---------- toast ----------
  let toastT = 0;
  function toast(t) { const e = document.getElementById('toast'); if (!e) return; e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2600); }

  // expose the MEASURED tab bar height to CSS (--tabh); a ResizeObserver also catches rotation / bar hidden on the game screen
  // (the bar's own height is var(--tabh), so the last measurement is dropped first; in landscape the bar is a rail at the side: 0)
  function sizeVars() {
    const b = document.getElementById('tabbar'), st = document.documentElement.style; st.removeProperty('--tabh');
    st.setProperty('--tabh', (b && getComputedStyle(b).flexDirection !== 'column' ? b.offsetHeight : 0) + 'px');
  }
  sizeVars(); addEventListener('resize', sizeVars); addEventListener('orientationchange', sizeVars);
  if (root.ResizeObserver) { try { new ResizeObserver(sizeVars).observe(document.getElementById('tabbar')); } catch (e) {} }

  // ---------- page header of non-board pages (ui-kit .uihead): back arrow (only when the page has a parent), title, up to two icon buttons ----------
  //   Shell.head('Insights', { back: 'history.html', backLabel: 'Back to My Games', acts: [{ href|id, icon, label }] }) -> '<header class="uihead pghead">…'
  //   Titles and labels are escaped; `lead` (optional) is a trusted HTML line shown under the header.
  function head(title, o) {
    o = o || {};
    const b = o.back ? `<a class="uihead-b" href="${ESC(o.back)}" aria-label="${ESC(o.backLabel || 'Back')}">${IC('arrow-left')}</a>` : '';
    const acts = (o.acts || []).slice(0, 2).map((a) => a.href
      ? `<a class="uihead-b"${a.id ? ` id="${ESC(a.id)}"` : ''} href="${ESC(a.href)}" aria-label="${ESC(a.label)}" title="${ESC(a.label)}">${IC(a.icon)}</a>`
      : `<button type="button" class="uihead-b"${a.id ? ` id="${ESC(a.id)}"` : ''} aria-label="${ESC(a.label)}" title="${ESC(a.label)}">${IC(a.icon)}</button>`).join('');
    return `<header class="uihead pghead${b ? ' has-back' : ''}">${b}<h1${o.hid ? ` id="${ESC(o.hid)}"` : ''}>${o.html ? title : ESC(title)}</h1>${acts}</header>` + (o.lead ? `<p class="lead pglead">${o.lead}</p>` : '');
  }

  // empty-state illustrations (flat, viewBox 160x120, decorative). Colours come from theme vars via classes in vis/empty.css:
  // ea-bg backdrop, ea-s / ea-l light / mid surface, ea-f piece body, ea-a green fill, ea-g gold fill, ea-sa / ea-sg / ea-sl / ea-sk strokes
  const BG = '<circle class="ea-bg" cx="80" cy="62" r="52"/>';
  const ART = {
    king: BG + '<ellipse class="ea-s" cx="80" cy="104" rx="38" ry="5"/><rect class="ea-f" x="52" y="88" width="56" height="12" rx="4"/><path class="ea-f" d="M60 84Q64 62 67 50H93Q96 62 100 84Z"/><rect class="ea-g" x="60" y="80" width="40" height="8" rx="3"/><path class="ea-f" d="M63 50Q63 26 80 26Q97 26 97 50Z"/><rect class="ea-g" x="62" y="46" width="36" height="7" rx="3"/><rect class="ea-g" x="77" y="10" width="6" height="18" rx="2"/><rect class="ea-g" x="71" y="15" width="18" height="6" rx="2"/><path class="ea-sk" d="M70 38q4 3.5 8 0M82 38q4 3.5 8 0"/><path class="ea-sa ea-z" d="M108 32h10l-10 12h10M124 16h7l-7 8h7"/>',
    search: BG + '<rect class="ea-l" x="36" y="52" width="72" height="54" rx="4"/><path class="ea-s" d="M36 52h18v18H36zM72 52h18v18H72zM54 70h18v18H54zM90 70h18v18H90zM36 88h18v18H36zM72 88h18v18H72z"/><circle class="ea-sa ea-lens" cx="102" cy="50" r="22"/><path class="ea-sg" stroke-width="10" d="M118 66l16 16"/><path class="ea-sl" d="M91 41q5-7 13-6"/>',
    chart: BG + '<path class="ea-sl" d="M34 28v70h96"/><rect class="ea-s" x="44" y="76" width="13" height="22" rx="2"/><rect class="ea-s" x="62" y="64" width="13" height="34" rx="2"/><rect class="ea-s" x="80" y="70" width="13" height="28" rx="2"/><path class="ea-sa" stroke-dasharray="1 9" d="M50 66l18-14 18 6 24-22"/><rect class="ea-g" x="102" y="90" width="26" height="8" rx="3"/><path class="ea-g" d="M106 91Q108 77 112 72h10q4 5 6 19Z"/><rect class="ea-g" x="106" y="67" width="22" height="6" rx="3"/><circle class="ea-g" cx="117" cy="58" r="9"/>',
    inbox: BG + '<path class="ea-l" d="M42 64l13-24h50l13 24Z"/><rect class="ea-g" x="68" y="58" width="24" height="10" rx="3"/><path class="ea-g" d="M71 60q2-12 5-16h8q3 4 5 16Z"/><rect class="ea-g" x="70" y="40" width="20" height="6" rx="3"/><circle class="ea-g" cx="80" cy="32" r="9"/><path class="ea-s" d="M42 64h22q2 10 16 10t16-10h22v32q0 4-4 4H46q-4 0-4-4Z"/><path class="ea-sa" d="M130 18v20M122 30l8 8 8-8"/>',
    trophy: BG + '<path class="ea-sg" stroke-width="6" d="M60 34H49q-5 0-5 6 0 14 17 16M100 34h11q5 0 5 6 0 14-17 16"/><path class="ea-g" d="M58 24h44v20q0 26-22 28-22-2-22-28Z"/><path class="ea-a" d="M80 35l3 6.1 6.6.9-4.8 4.6 1.2 6.6-6-3.2-6 3.2 1.2-6.6-4.8-4.6 6.6-.9Z"/><rect class="ea-g" x="75" y="70" width="10" height="14" rx="2"/><rect class="ea-l" x="60" y="84" width="40" height="10" rx="3"/><rect class="ea-s" x="54" y="94" width="52" height="7" rx="3"/><path class="ea-sa" d="M34 28v10M29 33h10M128 20v10M123 25h10"/>',
    book: BG + '<path class="ea-a" d="M34 44v54q24-4 46 6 22-10 46-6V44Z"/><path class="ea-s" d="M80 46q-18-10-40-6v54q22-4 40 6Z"/><path class="ea-l" d="M80 46q18-10 40-6v54q-22-4-40 6Z"/><path class="ea-sl ea-thin" d="M48 54q12-2 24 2M48 66q12-2 24 2M48 78q12-2 24 2"/><path class="ea-g" d="M104 32h12v28l-6-6-6 6Z"/>',
  };
  const ART_OF = { history: 'king', bot: 'king', 'chart-line': 'chart', 'chart-column': 'chart', search: 'search', target: 'search', calendar: 'search',
    'sliders-horizontal': 'search', inbox: 'inbox', download: 'inbox', 'cloud-download': 'inbox', trophy: 'trophy', 'circle-check': 'trophy',
    'book-marked': 'book', 'notebook-pen': 'book', 'book-open': 'book' };
  const art = (n) => (ART[n] ? `<svg class="ea ea-${n}" viewBox="0 0 160 120" aria-hidden="true" focusable="false">${ART[n]}</svg>` : '');
  // shared empty state (ui-kit .uiempty): picture, one line, optional smaller line, one button (trusted HTML); loading line (.uispin).
  // icon: a Lucide name (known names get their illustration automatically) or 'art:<king|search|chart|inbox|trophy|book>';
  // cls 'noart' (or an *error class) keeps the plain icon.
  const empty = (icon, line, btn, sub, cls) => {
    const k = String(icon || ''), a = k.startsWith('art:') ? k.slice(4) : (/(^|\s)(noart|[\w-]*error)(\s|$)/.test(cls || '') ? '' : ART_OF[k]);
    const pic = art(a);
    return `<div class="uiempty${pic ? ' has-art' : ''}${cls ? ' ' + cls : ''}">${pic || IC(k.startsWith('art:') ? 'inbox' : k)}<p>${ESC(line)}</p>${sub ? `<span class="sub">${ESC(sub)}</span>` : ''}${btn ? `<div class="btnrow">${btn}</div>` : ''}</div>`;
  };
  const loading = (line) => `<div class="uiloading" role="status"><span class="uispin" aria-hidden="true"></span><span>${ESC(line || 'Loading…')}</span></div>`;

  root.Shell = { page: PAGE, SECTIONS, LINKS, section: SEC.k, setCurrent, toast, setMenu, setCoachSheet, paintMute, esc: ESC, TCS, THEMES, tcOf, isBoard: BOARD, current: () => current, head, empty, art, loading };
})(window);
