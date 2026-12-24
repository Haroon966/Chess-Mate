// import-page.js: "Analyse my games" page (import.html, <body data-page="import">).
// Tab 1: list a player's games and open one for analysis. Source switch "chess.com | Lichess" (remembered in 'chessImportSite'):
//        chess.com month by month (ChessCom client, chesscom.js); Lichess newest first, 30 per request, "Load more" (Lichess client, lichess.js).
//        Every player looked up is saved on this device as a profile card (Store 'chessImportProfiles', each with a `site`), so coming back is one tap.
// Tab 2: paste a PGN from anywhere, or a Lichess game link (fetched from Lichess's public game export).
//        Either way the game goes into Store.history and game.html?review=<id>&auto=1 opens it.
// A game from the camera app: import.html#game=<payload> (camera-game.js checks it). It is saved once, the page asks for the side, then the review opens.
// Page state lives in the URL (?u=<user>&m=YYYY-MM&s=lichess, #paste) plus sessionStorage (last list + filters/scroll) so Back is instant.
(function () {
  'use strict';
  const W = window;
  const root = document.getElementById('pgRoot');
  const esc = (W.Shell && Shell.esc) ? (t) => Shell.esc(t == null ? '' : t).replace(/'/g, '&#39;')
    : (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (t) => { if (W.Shell && Shell.toast) Shell.toast(t); };
  const LEAD = 'Analyse your chess.com and Lichess games for free, as many as you like. The analysis runs on this device.';
  const HEAD = W.Shell && Shell.head ? Shell.head('Analyse my games', { back: 'history.html', backLabel: 'Back to My Games', acts: [{ href: 'insights.html', icon: 'chart-line', label: 'Insights' }], lead: LEAD })
    : '<h1>Analyse my games</h1><p class="lead">' + LEAD + '</p>';
  const FINE = '<p class="imp-fine">Game data comes from chess.com\'s and Lichess\'s public APIs, fetched directly by your browser. Saved players are stored only on this device. Chess Mate is not affiliated with Chess.com or Lichess.</p>';

  if (!root) { // shell.js failed: nothing to render into
    const m = document.createElement('main'); m.className = 'imp-fatal'; m.textContent = 'Could not load the importer. Reload the page.'; document.body.appendChild(m); return;
  }
  if (!W.ChessCom || !W.Store) {
    root.innerHTML = HEAD + '<div class="uiempty card" role="alert">' + (W.Icon ? W.Icon('triangle-alert') : '') + '<p>Could not load the importer. Reload the page.</p><div class="btnrow"><button type="button" class="btn primary" id="impReload">Reload</button></div></div>' + FINE;
    document.getElementById('impReload').onclick = () => location.reload();
    document.documentElement.dataset.ready = 'import';
    return;
  }
  const CC = W.ChessCom, LI = W.Lichess || null; // Lichess is optional: without lichess.js the page is chess.com only
  const SITES = LI ? ['chess.com', 'lichess'] : ['chess.com'];
  const siteOf = (s) => (s === 'lichess' && LI ? 'lichess' : 'chess.com');
  const modOf = (s) => (siteOf(s) === 'lichess' ? LI : CC);
  const SITE_NAME = { 'chess.com': 'chess.com', lichess: 'Lichess' };

  const PAGE_SIZE = 30, CACHE_KEY = 'chessImportCache', CACHE_MAX = 1500000, CACHE_FRESH = 2 * 60 * 1000, MAX_PASTE = 300 * 1024;
  const USER_KEY = 'chessImportUser', PROF_KEY = 'chessImportProfiles', PROF_MAX = 8, FILT_KEY = 'chessImportFilters', SITE_KEY = 'chessImportSite';
  const IC = (n, c, l) => (W.Icon ? W.Icon(n, c, l) : ''); // Lucide icon markup (icons.js), trusted
  const TC_ICON = { bullet: 'zap', blitz: 'flame', rapid: 'timer', daily: 'sun', classical: 'hourglass', correspondence: 'sun' };
  const TC_LIST = [['all', 'All'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']];
  const RES_LIST = [['all', 'All'], ['win', 'Wins'], ['loss', 'Losses'], ['draw', 'Draws']];
  const RATE_LIST = [['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['daily', 'Daily']];
  const LI_RATE_LIST = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classical'], ['correspondence', 'Correspondence']];
  const rateList = (site) => (siteOf(site) === 'lichess' ? LI_RATE_LIST : RATE_LIST);
  const PASTE_KINDS = new Set(['offline', 'blocked', 'rate_limited', 'timeout']);
  const RETRY_KINDS = new Set(['offline', 'blocked', 'rate_limited', 'timeout', 'server', 'bad_data']);
  const OFFLINE_MSG = "You're offline. Connect to the internet to load these games, or paste a PGN instead.";

  // ------------------------------------------------------------------ skeleton
  root.innerHTML = HEAD + `
<div class="imp-net" id="impNet" role="status" hidden>You're offline. Pasting a PGN still works.</div>
<section id="impCam" class="card imp-form imp-cam" aria-labelledby="impCamH" aria-live="polite" hidden></section>
<div class="imp-tabs" role="tablist" aria-label="Import source">
  <button type="button" role="tab" id="impTabUser" aria-controls="impPanelUser" aria-selected="true">${IC('user')}Username</button>
  <button type="button" role="tab" id="impTabPaste" aria-controls="impPanelPaste" aria-selected="false" tabindex="-1">${IC('clipboard-paste')}Paste PGN</button>
</div>
<section id="impPanelUser" role="tabpanel" aria-labelledby="impTabUser" class="imp-panel">
  <div id="impProfWrap" class="imp-profwrap" hidden>
    <div class="imp-lab" id="impProfLab">Saved players</div>
    <div class="imp-profs" id="impProfs" role="list" aria-labelledby="impProfLab"></div>
  </div>
  <div id="impUndo" class="imp-undo" role="status" aria-live="polite"></div>
  <form id="impForm" class="card imp-form" novalidate autocomplete="off">
    <div class="imp-site" id="impSite" role="radiogroup" aria-label="Games from"${SITES.length > 1 ? '' : ' hidden'}>${SITES.map((k) => `<button type="button" role="radio" data-site="${k}" aria-checked="false">${SITE_NAME[k]}</button>`).join('')}</div>
    <label for="impUser" class="imp-lab" id="impUserLab">chess.com username</label>
    <div class="imp-row">
      <input type="text" id="impUser" name="u" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="search" inputmode="text" placeholder="Your chess.com username" aria-describedby="impUserErr" maxlength="200">
      <button type="submit" class="btn primary" id="impGo">Show my games</button>
    </div>
    <p class="imp-err" id="impUserErr" role="alert" hidden></p>
  </form>
  <section id="impHead" class="card imp-head" aria-labelledby="impHeadName" hidden></section>
  <div class="imp-month" id="impMonthRow" hidden>
    <label for="impMonth" class="imp-lab">Month</label>
    <select id="impMonth"></select>
  </div>
  <div id="impStatus" class="imp-status" role="status" aria-live="polite"></div>
  <div id="impSum" class="imp-sum" hidden></div>
  <div class="imp-filterbar">
    <div id="impFilters" class="imp-filters"></div>
    <div class="imp-opp" id="impOppRow" hidden>
      <label for="impOpp" class="imp-sr">Filter by opponent name</label>
      ${IC('search', 'imp-opp-ic')}
      <input type="search" id="impOpp" placeholder="Search opponent" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="search" maxlength="40">
    </div>
  </div>
  <div class="grlist imp-list" id="impList"></div>
  <div class="btnrow jc-c" id="impMore" hidden><button type="button" class="btn" id="impMoreBtn">Show more</button></div>
  <p class="imp-note" id="impNote" hidden></p>
</section>
<section id="impPanelPaste" role="tabpanel" aria-labelledby="impTabPaste" class="imp-panel" hidden>
  <div class="card imp-form">
    <label for="impPgn" class="imp-lab">PGN</label>
    <textarea id="impPgn" rows="8" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" placeholder="Paste a PGN from chess.com, Lichess or anywhere else, or a Lichess game link" aria-describedby="impPasteErr"></textarea>
    <div class="imp-lab imp-side-lab" id="impSideLab">Which side were you?</div>
    <div class="chips imp-side" role="group" aria-labelledby="impSideLab" id="impSide">
      <button type="button" class="chip on" data-side="auto" aria-pressed="true">Auto</button>
      <button type="button" class="chip" data-side="w" aria-pressed="false">White</button>
      <button type="button" class="chip" data-side="b" aria-pressed="false">Black</button>
    </div>
    <p class="imp-sidehint" id="impSideHint" hidden></p>
    <p class="imp-err" id="impPasteErr" role="alert" hidden></p>
    <div class="btnrow">
      <button type="button" class="btn primary" id="impPasteGo">Analyse</button>
      <button type="button" class="btn" id="impClip" hidden>Paste from clipboard</button>
    </div>
  </div>
  <div id="impPick" class="imp-pick"></div>
</section>
` + FINE;

  const $ = (id) => document.getElementById(id);
  const el = {
    net: $('impNet'), tabU: $('impTabUser'), tabP: $('impTabPaste'), panU: $('impPanelUser'), panP: $('impPanelPaste'),
    profWrap: $('impProfWrap'), profs: $('impProfs'), undo: $('impUndo'), head: $('impHead'),
    form: $('impForm'), site: $('impSite'), user: $('impUser'), userLab: $('impUserLab'), go: $('impGo'), uErr: $('impUserErr'), mRow: $('impMonthRow'), month: $('impMonth'),
    status: $('impStatus'), sum: $('impSum'), filters: $('impFilters'), oppRow: $('impOppRow'), opp: $('impOpp'),
    list: $('impList'), more: $('impMore'), moreBtn: $('impMoreBtn'), note: $('impNote'),
    pgn: $('impPgn'), side: $('impSide'), sideHint: $('impSideHint'), pErr: $('impPasteErr'), pGo: $('impPasteGo'), clip: $('impClip'), pick: $('impPick'),
  };

  // ------------------------------------------------------------------ helpers
  const fmtDate = (t) => {
    try {
      const d = new Date(t); if (!t || isNaN(d)) return '';
      const o = { day: 'numeric', month: 'short' }; if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
      return d.toLocaleDateString(undefined, o) + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  };
  const safeUrl = (u) => (typeof u === 'string' && (u.startsWith('https://www.chess.com/') || u.startsWith('https://lichess.org/')) && !/[\s"'<>]/.test(u)) ? u : null;
  const safeAv = (u) => (CC.safeAvatar ? CC.safeAvatar(u) : null);
  const showErr = (node, msg) => { node.textContent = msg || ''; node.hidden = !msg; };
  const ssGetK = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const ssGet = () => ssGetK(CACHE_KEY);
  const ssSet = (o) => { try { const s = JSON.stringify(o); if (s.length < CACHE_MAX) sessionStorage.setItem(CACHE_KEY, s); else sessionStorage.removeItem(CACHE_KEY); } catch (e) {} };
  const normUser = (u, site) => { try { const n = modOf(site).normalizeUsername(u); return n && n.ok ? n.username : ''; } catch (e) { return ''; } };
  const pkey = (site, u) => siteOf(site) + ':' + u;
  const hue = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 360; };
  const isRating = (n) => typeof n === 'number' && isFinite(n) && n > 0 && n < 5000;

  // re-render a container without losing keyboard focus (by data-* key) or its horizontal scroll
  function keepFocus(box, fn) {
    const a = document.activeElement, sl = box.scrollLeft;
    let sel = null;
    if (a && a !== box && box.contains(a)) {
      for (const k of ['act', 'open', 'rm', 'tc', 'res']) if (a.dataset && a.dataset[k] != null) { sel = `[data-${k}="${a.dataset[k]}"]`; break; }
    }
    fn();
    box.scrollLeft = sl;
    if (sel) { const b = box.querySelector(sel); if (b && !b.disabled) b.focus(); }
  }

  // avatar: initial-letter circle, with the chess.com picture on top when there is one (it is removed if it fails to load)
  const badAv = new Set(); // pictures that failed to load this session: don't ask again on every re-render
  function avatar(p, size) {
    const name = (p && (p.display || p.username)) || '?', av = p && safeAv(p.avatar) && !badAv.has(p.avatar) ? safeAv(p.avatar) : null;
    return `<span class="imp-pav" style="--h:${hue(name.toLowerCase())};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px" aria-hidden="true">` +
      `<span class="imp-pav-l">${esc(name.charAt(0).toUpperCase())}</span>` +
      (av ? `<img class="imp-pimg" src="${esc(av)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '') + '</span>';
  }
  root.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('imp-pimg')) { badAv.add(t.getAttribute('src')); t.remove(); } }, true);

  // ------------------------------------------------------------------ saved profiles
  // {site 'chess.com'|'lichess', username (lower), display, avatar|null, title|null, name|null, ratings:{rapid,blitz,...}|null,
  //  lastMonth 'YYYY-MM'|'', lastUsed ms, me}. Entries saved before Lichess support have no `site`: they are chess.com.
  function cleanProfile(p) {
    if (!p || typeof p !== 'object') return null;
    const site = siteOf(p.site);
    const u = normUser(p.username, site); if (!u) return null;
    const r = p.ratings && typeof p.ratings === 'object' ? p.ratings : null;
    const ratings = r ? {} : null;
    if (r) rateList(site).forEach(([k]) => { ratings[k] = isRating(r[k]) ? r[k] : null; });
    return {
      site, username: u, display: typeof p.display === 'string' && p.display.toLowerCase() === u ? p.display : u, avatar: safeAv(p.avatar),
      title: typeof p.title === 'string' && /^[A-Z]{1,4}$/.test(p.title) ? p.title : null, name: typeof p.name === 'string' ? p.name.slice(0, 80) : null,
      ratings, lastMonth: site === 'chess.com' && typeof p.lastMonth === 'string' && /^\d{4}-\d{2}$/.test(p.lastMonth) ? p.lastMonth : '',
      lastUsed: Number.isFinite(+p.lastUsed) ? +p.lastUsed : 0, me: p.me === true,
    };
  }
  const keyOf = (p) => pkey(p.site, p.username);
  const profSort = (l) => l.sort((a, b) => (b.me - a.me) || (b.lastUsed - a.lastUsed));
  function profLoad() {
    let raw = null; try { raw = Store.getJSON(PROF_KEY, null); } catch (e) { raw = null; }
    const out = [], seen = new Set();
    if (Array.isArray(raw)) {
      for (const x of raw) { const p = cleanProfile(x); if (p && !seen.has(keyOf(p))) { if (p.me && out.some((o) => o.me)) p.me = false; seen.add(keyOf(p)); out.push(p); } }
    } else { // first run with profiles: bring over the single username the page used to remember
      let old = ''; try { old = normUser(Store.get(USER_KEY) || '', 'chess.com'); } catch (e) {}
      if (old) out.push(cleanProfile({ username: old, lastUsed: Date.now() }));
      try { Store.setJSON(PROF_KEY, out); } catch (e) {}
    }
    return profSort(out).slice(0, PROF_MAX);
  }
  let profiles = profLoad();
  const profByKey = (k) => profiles.find((p) => keyOf(p) === k) || null;
  const profGet = (u, site) => profByKey(pkey(site === undefined ? S.site : site, u));
  const curProf = () => (S.user ? profGet(S.user, S.site) : null);
  function profSave() { profSort(profiles); try { Store.setJSON(PROF_KEY, profiles); } catch (e) {} }
  // add/update; touch = mark as used now. Over the cap, the least recently used profile goes (never 'me', never this one)
  function profUpsert(site, u, patch, touch) {
    site = siteOf(site);
    const k = pkey(site, u);
    let p = profByKey(k);
    if (!p) { p = cleanProfile({ site, username: u }); if (!p) return null; profiles.push(p); }
    const c = cleanProfile(Object.assign({}, p, patch || {}, { site }));
    Object.assign(p, c);
    if (touch) p.lastUsed = Date.now();
    while (profiles.length > PROF_MAX) {
      const drop = profiles.filter((x) => !x.me && keyOf(x) !== k).sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!drop) break;
      profiles.splice(profiles.indexOf(drop), 1);
    }
    profSave(); renderProfiles();
    return p;
  }
  const meProfile = () => profiles.find((p) => p.me) || null;

  function ratingBits(r, max, site) {
    if (!r) return '';
    return rateList(site).filter(([k]) => isRating(r[k])).slice(0, max).map(([k, l]) => `<span class="imp-rt">${IC(TC_ICON[k])}<span class="imp-sr">${l} </span>${r[k]}</span>`).join('');
  }
  const siteTag = (site) => `<span class="imp-stag imp-stag-${siteOf(site) === 'lichess' ? 'li' : 'cc'}">${SITE_NAME[siteOf(site)]}</span>`;

  // the search form: source switch, label and placeholder follow the chosen site
  function renderSite() {
    el.site.querySelectorAll('button[data-site]').forEach((b) => { const on = b.dataset.site === formSite; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle('on', on); });
    const n = SITE_NAME[formSite];
    el.userLab.textContent = profiles.length ? `Search another player on ${n}` : `${n} username`;
    el.user.placeholder = profiles.length ? `${n} username` : `Your ${n} username`;
  }
  function setFormSite(s, focus) {
    s = siteOf(s); if (s === formSite) return;
    formSite = s; try { Store.set(SITE_KEY, s); } catch (e) {}
    showErr(el.uErr, ''); renderSite();
    if (focus) { const b = el.site.querySelector(`[data-site="${s}"]`); if (b) b.focus(); }
  }
  el.site.addEventListener('click', (e) => { const b = e.target.closest('button[data-site]'); if (b) { setFormSite(b.dataset.site); el.user.focus(); } });
  el.site.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const i = SITES.indexOf(formSite), d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    setFormSite(SITES[(i + d + SITES.length) % SITES.length], true);
  });

  function renderProfiles() {
    el.profWrap.hidden = !profiles.length;
    renderSite();
    el.go.textContent = profiles.length ? 'Show games' : 'Show my games';
    const curK = S.user ? pkey(S.site, S.user) : '';
    keepFocus(el.profs, () => {
      el.profs.innerHTML = profiles.map((p) => {
        const k = keyOf(p), on = k === curK, d = esc(p.display);
        const rt = ratingBits(p.ratings, 2, p.site);
        return `<div class="imp-prof${on ? ' on' : ''}${p.me ? ' me' : ''}" role="listitem">` +
          `<button type="button" class="imp-prof-open" data-open="${esc(k)}"${on ? ' aria-current="true"' : ''}>${avatar(p, 36)}` +
          `<span class="imp-prof-txt"><b>${p.title ? `<span class="imp-ttl">${esc(p.title)}</span>` : ''}${d}${p.me ? IC('star', 'imp-me-ic') + '<span class="imp-sr"> (you)</span>' : ''}</b>` +
          `<span class="imp-prof-r">${siteTag(p.site)}<span class="imp-sr"> </span>${rt || (p.me ? 'You' : 'Tap to open')}</span></span></button>` +
          `<button type="button" class="imp-prof-x" data-rm="${esc(k)}" aria-label="Remove ${d} (${SITE_NAME[p.site]})">${IC('x')}</button></div>`;
      }).join('') + (curProf() && el.form.hidden
        ? `<div class="imp-prof imp-prof-add" role="listitem"><button type="button" class="imp-prof-open" data-act="another">${IC('search', 'imp-add-ic')}<span class="imp-prof-txt"><b>Search another</b><span class="imp-prof-r">player</span></span></button></div>` : '');
    });
  }

  function renderForm() {
    el.form.hidden = !!curProf() && !formWanted;
  }

  const canLatest = () => (S.site === 'lichess' ? S.games.length > 0 || S.more : S.months.length > 0);

  // the open profile: avatar, name, title, ratings, refresh, "Analyse latest game", "This is me"
  function renderHead() {
    const p = curProf();
    if (!p) { el.head.hidden = true; el.head.innerHTML = ''; return; }
    el.head.hidden = false;
    const rates = p.ratings ? rateList(p.site).filter(([k]) => isRating(p.ratings[k])).map(([k, l]) => `<span class="imp-rate">${IC(TC_ICON[k])}<span class="imp-rate-l">${l}</span><b>${p.ratings[k]}</b></span>`).join('') : '';
    const busy = loading;
    keepFocus(el.head, () => {
      el.head.innerHTML = `<div class="imp-head-top">${avatar(p, 56)}
<div class="imp-head-id"><h2 id="impHeadName" tabindex="-1">${p.title ? `<span class="imp-ttl" title="${esc(p.title)} title">${esc(p.title)}</span>` : ''}${esc(p.display)}</h2><span class="sub">${siteTag(p.site)}${p.name ? ' ' + esc(p.name) : ''}</span></div>
<button type="button" class="imp-ibtn${refreshing ? ' spin' : ''}" data-act="refresh" aria-label="Refresh games"${busy ? ' disabled' : ''}>${IC('refresh-cw')}</button></div>
${rates ? `<div class="imp-rates" aria-label="Ratings">${rates}</div>` : ''}
<div class="imp-head-acts"><button type="button" class="btn primary" data-act="latest"${busy || !canLatest() ? ' disabled' : ''}>${IC('microscope')}Analyse latest game</button>
<button type="button" class="btn imp-mebtn${p.me ? ' on' : ''}" data-act="me" aria-pressed="${p.me}">${IC(p.me ? 'star' : 'user')}This is me</button></div>`;
    });
  }

  function renderAll() { renderForm(); renderProfiles(); renderHead(); }

  // undo strip after removing a profile (no confirm dialog)
  let undoT = 0, undoItem = null;
  function showUndo(p) {
    undoItem = p; clearTimeout(undoT);
    el.undo.innerHTML = `<div class="imp-undo-in"><span>Removed <b>${esc(p.display)}</b></span><button type="button" class="btn sm" data-act="undo">${IC('undo-2')}Undo</button></div>`;
    undoT = setTimeout(hideUndo, 8000);
  }
  function hideUndo() { clearTimeout(undoT); undoItem = null; el.undo.innerHTML = ''; }

  function removeProfile(k) {
    const i = profiles.findIndex((p) => keyOf(p) === k); if (i < 0) return;
    const p = profiles[i];
    profiles.splice(i, 1); profSave();
    try { if (p.site === 'chess.com' && Store.get(USER_KEY) === p.username) Store.remove(USER_KEY); } catch (e) {}
    if (S.user && pkey(S.site, S.user) === k) closeProfile(); else renderAll();
    showUndo(p);
    const next = el.profs.querySelectorAll('[data-open]')[Math.min(i, profiles.length - 1)];
    (next || el.undo.querySelector('button') || el.user).focus();
    paintSideHint();
  }
  function undoRemove() {
    const p = undoItem; if (!p) return;
    hideUndo();
    if (p.me && meProfile()) p.me = false;
    profUpsert(p.site, p.username, p, false);
    renderAll(); paintSideHint();
    const b = el.profs.querySelector(`[data-open="${keyOf(p)}"]`); if (b) b.focus();
  }
  function setMe() {
    const p = curProf(); if (!p) return;
    const on = !p.me;
    profiles.forEach((x) => { x.me = on && x === p; });
    profSave(); renderAll(); paintSideHint();
    toast(on ? `${p.display} is marked as you. Pasted games use this name to find your side.` : `${p.display} is no longer marked as you.`);
  }

  function cancelAll() { for (const k in clients) try { clients[k].cancel(); } catch (e) {} }

  function closeProfile() {
    seq++; cancelAll();
    S.user = ''; S.months = []; S.month = ''; S.games = []; S.q = ''; S.more = false; S.until = null; el.opp.value = '';
    setLoading(false); clearList(); statusClear(); fillMonths(); setUrl();
    formWanted = true; el.user.value = '';
    renderAll();
  }

  el.profs.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rm) { removeProfile(b.dataset.rm); return; }
    if (b.dataset.act === 'another') { formWanted = true; renderAll(); el.user.focus(); return; }
    if (b.dataset.open) { const p = profByKey(b.dataset.open); if (p) openProfile(p.username, '', p.site); }
  });
  el.undo.addEventListener('click', (e) => { if (e.target.closest('[data-act="undo"]')) undoRemove(); });
  el.head.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
    if (b.dataset.act === 'refresh') refresh();
    else if (b.dataset.act === 'latest') analyseLatest(b);
    else if (b.dataset.act === 'me') setMe();
  });
  // ------------------------------------------------------------------ tabs
  let tab = 'user', autoPending = false;
  function setTab(t, focus) {
    tab = t === 'paste' ? 'paste' : 'user';
    const u = tab === 'user';
    el.tabU.setAttribute('aria-selected', String(u)); el.tabP.setAttribute('aria-selected', String(!u));
    el.tabU.tabIndex = u ? 0 : -1; el.tabP.tabIndex = u ? -1 : 0;
    el.panU.hidden = !u; el.panP.hidden = u;
    const want = u ? '' : '#paste';
    if (location.hash !== want && (location.hash || want)) history.replaceState(history.state, '', location.pathname + location.search + want);
    if (u && autoPending) { autoPending = false; autoOpen(); }
    if (!u) paintSideHint();
    if (focus === 'tab') (u ? el.tabU : el.tabP).focus();
    else if (focus === 'panel') (u ? (el.form.hidden ? el.tabU : el.user) : el.pgn).focus();
  }
  el.tabU.onclick = () => setTab('user');
  el.tabP.onclick = () => setTab('paste');
  [el.tabU, el.tabP].forEach((b) => b.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const next = e.key === 'Home' ? 'user' : e.key === 'End' ? 'paste' : (tab === 'user' ? 'paste' : 'user');
      setTab(next, 'tab');
    }
  }));
  addEventListener('hashchange', () => { if (/^#game=/.test(location.hash)) { openCamera(); return; } showCam(false); setTab(location.hash === '#paste' ? 'paste' : 'user', location.hash === '#paste' ? 'panel' : null); });
  // in-page links to #paste (empty state, note) switch tabs even when the hash is already #paste
  root.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href="#paste"], [data-go="paste"]');
    if (a) { e.preventDefault(); setTab('paste', 'panel'); }
  });

  // ------------------------------------------------------------------ online / offline banner
  const paintNet = () => { el.net.hidden = navigator.onLine !== false; };
  addEventListener('online', paintNet); addEventListener('offline', paintNet); paintNet();

  // ------------------------------------------------------------------ username tab state
  const clients = {}; // one client per site
  let seq = 0, loading = false, refreshing = false, formWanted = false, pendingRestore = null;
  let formSite = (() => { try { return siteOf(Store.get(SITE_KEY)); } catch (e) { return 'chess.com'; } })();
  // site of the open player; Lichess: more = an older page may exist, until = its `until` timestamp
  const S = { site: 'chess.com', user: '', months: [], month: '', games: [], tc: 'all', res: 'all', q: '', shown: PAGE_SIZE, more: false, until: null };

  function setLoading(v) {
    loading = v; el.go.disabled = v; el.month.disabled = v;
    el.go.setAttribute('aria-busy', String(v));
    if (!v) refreshing = false;
    el.head.querySelectorAll('button[data-act="refresh"], button[data-act="latest"]').forEach((b) => { b.disabled = v || (b.dataset.act === 'latest' && !canLatest()); });
    if (el.moreBtn.dataset.load) el.moreBtn.disabled = v;
    const rb = el.head.querySelector('[data-act="refresh"]'); if (rb) rb.classList.toggle('spin', refreshing);
  }
  // shared empty / loading states (ui-kit .uiempty / .uispin via Shell.empty / Shell.loading); line and sub are plain text (escaped there)
  const emptyBox = (icon, line, btn, sub, cls) => (W.Shell && Shell.empty ? Shell.empty(icon, line, btn, sub, cls)
    : `<div class="uiempty${cls ? ' ' + cls : ''}">${IC(icon)}<p>${esc(line)}</p>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}${btn ? `<div class="btnrow">${btn}</div>` : ''}</div>`);
  function statusLoading(msg) {
    el.status.innerHTML = `<div class="imp-loading uiloading"><span class="uispin" aria-hidden="true"></span><span>${esc(msg || 'Loading games…')}</span></div>`;
  }
  function statusClear() { el.status.innerHTML = ''; }
  function statusError(res, retry) {
    const kind = res && res.kind, msg = (res && res.error) || 'Something went wrong. Please try again.';
    const saved = kind === 'not_found' && curProf();
    const btns = (RETRY_KINDS.has(kind) || !kind ? '<button type="button" class="btn sm primary" data-act="retry">Try again</button>' : '') +
      (saved ? `<button type="button" class="btn sm danger" data-act="rmprof">${IC('trash-2')}Remove profile</button>` : '') +
      (PASTE_KINDS.has(kind) ? '<button type="button" class="btn sm" data-go="paste">Paste a PGN instead</button>' : '');
    el.status.innerHTML = emptyBox(kind === 'offline' ? 'wifi-off' : kind === 'not_found' ? 'search' : 'triangle-alert', msg, btns, '', 'imp-error card');
    const r = el.status.querySelector('[data-act="retry"]'); if (r) r.onclick = retry;
    const rm = el.status.querySelector('[data-act="rmprof"]'); if (rm) { const k = pkey(S.site, S.user); rm.onclick = () => removeProfile(k); }
  }
  function clearList() { el.filters.innerHTML = ''; el.list.innerHTML = ''; el.more.hidden = true; el.note.hidden = true; el.sum.hidden = true; el.oppRow.hidden = true; }

  // one client per site for the page: its memory cache survives switching players; cancel() drops whatever the previous action queued
  function newClient(site) {
    site = siteOf(site === undefined ? S.site : site);
    cancelAll();
    if (!clients[site]) clients[site] = modOf(site).createClient();
    return clients[site];
  }
  const clientOf = (site) => clients[siteOf(site)] || null;

  function setUrl() {
    const p = new URLSearchParams(location.search);
    if (S.user) p.set('u', S.user); else p.delete('u');
    if (S.month && S.site === 'chess.com') p.set('m', S.month); else p.delete('m');
    if (S.user && S.site === 'lichess') p.set('s', 'lichess'); else p.delete('s');
    const qs = p.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  function fillMonths() {
    el.month.innerHTML = S.months.map((m) => `<option value="${esc(m.key)}"${m.key === S.month ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
    el.mRow.hidden = !S.months.length;
  }

  // full search: archives, then one month (explicit month key, or newest with one fallback)
  // opts.fresh: skip the client cache; opts.quiet: keep the list on screen (Refresh)
  // opts.site: 'chess.com' | 'lichess' (default: the open player's site)
  async function search(rawUser, monthKey, opts) {
    opts = opts || {};
    showErr(el.uErr, '');
    const site = siteOf(opts.site || S.site);
    const n = modOf(site).normalizeUsername(rawUser);
    if (!n || !n.ok) { showErr(el.uErr, (n && n.error) || `Enter a ${SITE_NAME[site]} username.`); el.user.focus(); return false; }
    const user = n.username;
    try { Store.set(USER_KEY, user); } catch (e) {}
    const my = ++seq;
    const c = newClient(site);
    const quiet = !!opts.quiet && user === S.user && site === S.site && S.games.length > 0;
    if (user !== S.user || site !== S.site) { S.months = []; S.month = ''; S.games = []; S.more = false; S.until = null; S.q = ''; el.opp.value = ''; el.mRow.hidden = true; }
    S.user = user; S.site = site;
    if (!profGet(user, site)) el.user.value = user; // stays in the box if the lookup fails
    renderAll();
    if (!quiet) clearList();
    if (navigator.onLine === false) {
      setLoading(false);
      if (quiet) { toast("You're offline. Showing the games loaded earlier."); return false; }
      statusError({ kind: 'offline', error: OFFLINE_MSG }, () => search(user, monthKey, { site }));
      return false;
    }
    refreshing = quiet;
    if (site === 'lichess') return loadLichess({ my, fresh: opts.fresh, quiet });
    setLoading(true); if (!quiet) statusLoading('Loading games…');
    const res = await c.listArchives(user, opts.fresh ? { fresh: true } : undefined);
    if (my !== seq) return false;
    if (!res || !res.ok) {
      setLoading(false);
      if (res && res.kind === 'cancelled') return false;
      if (quiet) { toast((res && res.error) || 'Could not refresh.'); return false; }
      statusError(res, () => search(user, monthKey, { site }));
      return false;
    }
    S.months = Array.isArray(res.months) ? res.months : [];
    if (!S.months.length) {
      setLoading(false); S.month = ''; S.games = []; fillMonths(); setUrl();
      profUpsert(site, user, { lastMonth: '' }, true); renderAll();
      el.status.innerHTML = emptyBox('search', `No games found for ${user}`, '<a class="btn" href="#paste">Paste a PGN</a>', 'This player has no games on chess.com yet. You can still paste a PGN.', 'card');
      fetchMeta(user, opts.fresh);
      return true;
    }
    let idx = monthKey ? S.months.findIndex((m) => m.key === monthKey) : -1;
    const explicit = idx >= 0;
    if (idx < 0) idx = 0;
    return loadMonth(idx, { fallback: !explicit, my, fresh: opts.fresh, quiet });
  }

  async function loadMonth(idx, opt) {
    opt = opt || {};
    const m = S.months[idx]; if (!m) return false;
    const my = opt.my != null ? opt.my : ++seq;
    const c = opt.my != null ? clientOf('chess.com') : newClient('chess.com');
    S.month = m.key; fillMonths();
    if (!opt.quiet) clearList();
    if (navigator.onLine === false) {
      setLoading(false);
      if (opt.quiet && S.games.length) return false;
      statusError({ kind: 'offline', error: OFFLINE_MSG }, () => loadMonth(idx));
      return false;
    }
    setLoading(true); if (!opt.quiet) statusLoading(`Loading games… (${m.label})`);
    const res = await c.listGames(S.user, m.year, m.month, opt.fresh ? { fresh: true } : undefined);
    if (my !== seq) return false;
    if (!res || !res.ok) {
      setLoading(false);
      if (res && res.kind === 'cancelled') return false;
      if (opt.quiet && S.games.length) { if (refreshing || opt.fresh) toast((res && res.error) || 'Could not refresh.'); return false; } // keep showing the cached list
      statusError(res, () => loadMonth(idx));
      return false;
    }
    const games = Array.isArray(res.games) ? res.games : [];
    if (opt.fallback && idx + 1 < S.months.length && !games.some((g) => g && g.supported)) {
      return loadMonth(idx + 1, { my, note: `No games to analyse in ${m.label}, showing ${S.months[idx + 1].label}.`, fresh: opt.fresh });
    }
    const wasRefresh = refreshing;
    setLoading(false);
    if (opt.quiet) {
      const keep = { tc: S.tc, res: S.res, q: S.q, shown: S.shown }, y = scrollY;
      showGames(games, opt.note, keep); scrollTo(0, y);
      if (wasRefresh) toast(`Up to date: ${games.length} ${games.length === 1 ? 'game' : 'games'} in ${m.label}.`);
    } else showGames(games, opt.note);
    ssSet({ site: 'chess.com', user: S.user, month: S.month, t: Date.now(), months: S.months, games });
    profUpsert('chess.com', S.user, { lastMonth: S.month }, true);
    renderAll();
    fetchMeta(S.user, opt.fresh);
    return true;
  }

  // Lichess: newest PAGE games (opt.append: the next older page, until = S.until). opt.quiet: keep the list (Refresh / stale cache)
  async function loadLichess(opt) {
    opt = opt || {};
    const my = opt.my != null ? opt.my : ++seq;
    const c = opt.my != null ? clientOf('lichess') : newClient('lichess');
    const user = S.user, append = !!opt.append;
    if (!append && !opt.quiet) clearList();
    if (navigator.onLine === false) {
      setLoading(false);
      if ((opt.quiet || append) && S.games.length) { toast("You're offline."); return false; }
      statusError({ kind: 'offline', error: OFFLINE_MSG }, () => loadLichess({ append }));
      return false;
    }
    setLoading(true);
    if (append) { el.moreBtn.textContent = 'Loading…'; el.moreBtn.setAttribute('aria-busy', 'true'); }
    else if (!opt.quiet) statusLoading('Loading games…');
    const res = await c.listGames(user, append ? { max: PAGE_SIZE, until: S.until } : { max: PAGE_SIZE, fresh: !!opt.fresh });
    if (my !== seq) return false;
    el.moreBtn.removeAttribute('aria-busy');
    if (!res || !res.ok) {
      setLoading(false);
      if (res && res.kind === 'cancelled') { if (append) render(); return false; }
      if ((opt.quiet || append) && S.games.length) { toast((res && res.error) || 'Could not load more games.'); render(); return false; }
      statusError(res, () => loadLichess({ append }));
      return false;
    }
    const got = Array.isArray(res.games) ? res.games : [];
    const wasRefresh = refreshing;
    setLoading(false);
    if (append) {
      const have = new Set(S.games.map((g) => g && g.id)), from = filtered().length;
      S.games = S.games.concat(got.filter((g) => g && !have.has(g.id)));
      S.more = !!res.more; S.until = res.nextUntil;
      S.shown = Math.max(S.shown, from + PAGE_SIZE);
      render(); saveFilters();
      const first = el.list.children[from]; const f = first && (first.querySelector('button, a') || first); if (f) f.focus();
    } else {
      S.more = !!res.more; S.until = res.nextUntil;
      if (opt.quiet) {
        const keep = { tc: S.tc, res: S.res, q: S.q, shown: S.shown }, y = scrollY;
        showGames(got, null, keep); scrollTo(0, y);
        if (wasRefresh) toast(`Up to date: latest ${got.length} ${got.length === 1 ? 'game' : 'games'}.`);
      } else showGames(got);
    }
    ssSet({ site: 'lichess', user, t: Date.now(), months: [], games: S.games, more: S.more, until: S.until });
    profUpsert('lichess', user, null, true);
    renderAll();
    if (!append) fetchMeta(user, opt.fresh);
    return true;
  }

  // profile + ratings after the games (same serial queue); failures just leave the saved data as it was
  async function fetchMeta(user, fresh) {
    const site = S.site, c = clientOf(site); if (!c || !c.getProfile) return;
    const o = fresh ? { fresh: true } : undefined;
    const isCur = () => S.user === user && S.site === site;
    const pr = await c.getProfile(user, o);
    if (pr && pr.ok && pr.profile && profGet(user, site)) {
      const q = pr.profile, patch = { display: q.display, avatar: q.avatar, title: q.title, name: q.name };
      if (site === 'lichess' && q.ratings) patch.ratings = q.ratings; // Lichess: ratings come with the profile
      profUpsert(site, user, patch, false);
      if (isCur()) renderHead();
    }
    if (site === 'lichess' || (pr && pr.kind === 'cancelled')) return;
    const st = await c.getStats(user, o);
    if (st && st.ok && st.stats && profGet(user, site)) {
      const s = st.stats;
      profUpsert(site, user, { ratings: { rapid: s.rapid, blitz: s.blitz, bullet: s.bullet, daily: s.daily } }, false);
      if (isCur()) renderHead();
    }
  }

  function showGames(games, note, keep) {
    S.games = games; S.tc = 'all'; S.res = 'all'; S.q = ''; S.shown = PAGE_SIZE;
    let y = null;
    const f = pendingRestore;
    if (!keep && f && f.user === S.user && siteOf(f.site) === S.site && (S.site === 'lichess' || f.month === S.month)) {
      keep = f; y = f.y; pendingRestore = null;
    }
    if (keep) {
      if (typeof keep.tc === 'string') S.tc = keep.tc;
      if (typeof keep.res === 'string') S.res = keep.res;
      if (typeof keep.q === 'string') S.q = keep.q.slice(0, 40);
      if (keep.shown > PAGE_SIZE) S.shown = Math.min(keep.shown | 0, 3000);
    }
    el.opp.value = S.q;
    setUrl();
    statusClear();
    if (note) el.status.innerHTML = `<p class="imp-info">${esc(note)}</p>`;
    render();
    if (y > 0) requestAnimationFrame(() => scrollTo(0, y));
  }

  // filters + scroll for this page session, so Back from a review lands where you were
  function saveFilters() {
    if (!S.user) return;
    try { sessionStorage.setItem(FILT_KEY, JSON.stringify({ site: S.site, user: S.user, month: S.month, tc: S.tc, res: S.res, q: S.q, shown: S.shown, y: Math.round(scrollY) })); } catch (e) {}
  }
  addEventListener('pagehide', saveFilters);

  // ------------------------------------------------------------------ list rendering
  const passTc = (g) => S.tc === 'all' || g.timeClass === S.tc;
  const passRes = (g) => S.res === 'all' || g.outcome === S.res;
  const passQ = (g) => {
    if (!S.q) return true;
    const names = g.you && g.opp ? [g.opp.name] : [g.white && g.white.name, g.black && g.black.name];
    return names.some((n) => typeof n === 'string' && n.toLowerCase().includes(S.q));
  };
  function filtered() { const out = []; S.games.forEach((g, i) => { if (g && passTc(g) && passRes(g) && passQ(g)) out.push(i); }); return out; }

  function renderFilters() {
    const all = S.games.filter(Boolean);
    el.oppRow.hidden = !all.length;
    if (!all.length) { el.filters.innerHTML = ''; return; }
    const tcCount = {}; all.forEach((g) => { tcCount[g.timeClass] = (tcCount[g.timeClass] || 0) + 1; });
    const tcs = TC_LIST.filter(([k]) => k === 'all' || tcCount[k]);
    if (S.tc !== 'all' && !tcCount[S.tc]) S.tc = 'all';
    const inTc = all.filter(passTc);
    const resCount = { all: inTc.length }; inTc.forEach((g) => { if (g.outcome) resCount[g.outcome] = (resCount[g.outcome] || 0) + 1; });
    const hasRes = all.some((g) => g.outcome);
    if (!hasRes) S.res = 'all';
    const chip = (grp, k, label, n, on, ic) => `<button type="button" class="chip imp-chip${on ? ' on' : ''}" data-${grp}="${k}" aria-pressed="${on}">${ic ? IC(ic) : ''}${esc(label)} <span class="imp-n">${n | 0}</span></button>`;
    let h = '';
    if (tcs.length > 2) h += `<div class="chips imp-chips" role="group" aria-label="Time control">${tcs.map(([k, l]) => chip('tc', k, l, k === 'all' ? all.length : tcCount[k], S.tc === k, TC_ICON[k])).join('')}</div>`;
    if (hasRes) h += `<div class="chips imp-chips" role="group" aria-label="Result">${RES_LIST.map(([k, l]) => chip('res', k, l, resCount[k] || 0, S.res === k)).join('')}</div>`;
    el.filters.innerHTML = h;
  }
  el.filters.addEventListener('click', (e) => {
    const b = e.target.closest('button.chip'); if (!b) return;
    if (b.dataset.tc) S.tc = b.dataset.tc; else if (b.dataset.res) S.res = b.dataset.res; else return;
    S.shown = PAGE_SIZE;
    const sel = b.dataset.tc ? `[data-tc="${b.dataset.tc}"]` : `[data-res="${b.dataset.res}"]`;
    render(); saveFilters();
    const nb = el.filters.querySelector(sel); if (nb) nb.focus();
  });
  let oppT = 0;
  el.opp.addEventListener('input', () => {
    clearTimeout(oppT);
    oppT = setTimeout(() => { const q = el.opp.value.trim().toLowerCase(); if (q === S.q) return; S.q = q; S.shown = PAGE_SIZE; render(); saveFilters(); }, 220);
  });
  el.opp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(oppT); S.q = el.opp.value.trim().toLowerCase(); S.shown = PAGE_SIZE; render(); saveFilters(); } });

  // month summary (only games where we know which side the player was)
  function renderSummary() {
    const known = S.games.filter((g) => g && g.you && g.outcome);
    if (!known.length) { el.sum.hidden = true; el.sum.innerHTML = ''; return; }
    const w = known.filter((g) => g.outcome === 'win').length, l = known.filter((g) => g.outcome === 'loss').length, d = known.length - w - l;
    const pct = Math.round(w / known.length * 100), m = S.months.find((x) => x.key === S.month);
    const p = curProf(), who = p ? p.display : S.user, li = S.site === 'lichess';
    const label = li ? `Last ${known.length} ${known.length === 1 ? 'game' : 'games'}` : m ? m.label : '';
    const bar = (n, c) => (n ? `<span class="${c}" style="flex:${n}"></span>` : '');
    el.sum.hidden = false;
    el.sum.innerHTML = `<div class="imp-sum-top"><b>${esc(label)}</b>${li ? '' : `<span>${known.length} ${known.length === 1 ? 'game' : 'games'}</span>`}` +
      `<span class="imp-wld"><span class="w">${w}W</span> <span class="l">${l}L</span> <span class="d">${d}D</span></span><span class="imp-pct">${pct}% wins</span></div>` +
      `<div class="imp-bar" role="img" aria-label="${esc(who)}, ${esc(li ? label.toLowerCase() : m ? 'in ' + m.label : 'this month')}: ${w} wins, ${l} losses, ${d} draws">${bar(w, 'w')}${bar(d, 'd')}${bar(l, 'l')}</div>`;
  }

  // games this device already analysed: saved analyses (AnalysisStore) + review summaries (ReviewHistory gid = history id = game id)
  function analysedMap() {
    if (W.GameRow) { try { return GameRow.analysed(); } catch (e) { /* fall through */ } }
    const m = new Map();
    try { if (W.ReviewHistory && ReviewHistory.list) for (const e of ReviewHistory.list()) if (e && e.gid && !m.has(e.gid)) m.set(e.gid, Number.isFinite(+e.acc) && e.acc != null ? Math.round(+e.acc) : null); } catch (e) {}
    return m;
  }
  let done = new Map();

  // one game: the shared GameRow (game-row.js). Tapping the row analyses it (list click handler below); the icon opens it on the site
  function card(g, i) {
    const sup = !!g.supported, isDone = done.has(g.id);
    const m = W.GameRow.fromImport(g, { acc: done });
    const url = safeUrl(g.url), sn = g.src === 'lichess' ? 'Lichess' : 'chess.com';
    const lab = `${isDone ? 'Review again' : 'Analyse'} game ${W.GameRow.label(m)}`;
    return W.GameRow.html(m, {
      main: sup ? { tag: 'button', act: 'ana', label: lab } : { tag: 'div' }, cta: sup ? 'Analyse' : '',
      cls: 'imp-card' + (sup ? '' : ' imp-off gr-off') + (isDone ? ' imp-isdone' : ''), attrs: Object.assign({ 'data-i': i }, sup ? {} : { 'aria-disabled': 'true' }),
      acts: url ? [{ href: url, ext: true, icon: 'external-link', label: `Open on ${sn} (new tab)` }] : [],
    });
  }

  function render() {
    done = analysedMap();
    renderFilters();
    renderSummary();
    const idx = filtered();
    if (!S.games.length && S.site === 'lichess') {
      el.list.innerHTML = emptyBox('search', `No games found for ${S.user}`, '<a class="btn" href="#paste">Paste a PGN</a>', 'This player has no games on Lichess yet. You can still paste a PGN.');
    } else if (!S.games.length) {
      const m = S.months.find((x) => x.key === S.month);
      el.list.innerHTML = emptyBox('calendar', `No games in ${m ? m.label : 'this month'}`, '<a class="btn" href="#paste">Paste a PGN</a>', 'Pick another month, or paste a PGN.');
    } else if (!idx.length) {
      el.list.innerHTML = emptyBox('sliders-horizontal', 'No games match these filters', '<button type="button" class="btn sm" data-act="reset">Show all games</button>',
        [S.q ? `No opponent matching “${S.q}” here.` : '', S.site === 'lichess' && S.more ? 'Only the games loaded so far are searched. Load more to look further back.' : ''].filter(Boolean).join(' '));
      el.list.querySelector('[data-act="reset"]').onclick = () => { S.tc = 'all'; S.res = 'all'; S.q = ''; el.opp.value = ''; render(); saveFilters(); };
    } else {
      el.list.innerHTML = idx.slice(0, S.shown).map((i) => card(S.games[i], i)).join('');
    }
    paintMore(idx);
    paintNote();
  }
  // "Show more" pages through what is loaded; on Lichess, once everything loaded is shown, "Load more games" asks for an older page
  function paintMore(idx) {
    const left = Math.max(0, idx.length - S.shown), load = !left && S.site === 'lichess' && S.more && S.games.length > 0;
    el.more.hidden = !left && !load;
    if (load) { el.moreBtn.dataset.load = '1'; el.moreBtn.textContent = 'Load more games'; el.moreBtn.disabled = loading; }
    else { delete el.moreBtn.dataset.load; el.moreBtn.textContent = `Show more (${left} left)`; el.moreBtn.disabled = false; }
  }
  function paintNote() {
    el.note.hidden = false;
    el.note.innerHTML = S.site === 'lichess'
      ? 'To analyse one Lichess game directly, copy its link and use <a href="#paste">Paste PGN</a>.'
      : 'New games can take a few hours to appear here. For a game you just finished, copy its PGN on chess.com (Share → PGN) and use <a href="#paste">Paste PGN</a>.';
  }
  el.moreBtn.onclick = () => {
    if (el.moreBtn.dataset.load) { if (!loading) loadLichess({ append: true }); return; }
    const idx = filtered(), from = S.shown;
    S.shown += PAGE_SIZE;
    el.list.insertAdjacentHTML('beforeend', idx.slice(from, S.shown).map((i) => card(S.games[i], i)).join(''));
    paintMore(idx);
    saveFilters();
    const first = el.list.children[from]; const f = first && (first.querySelector('button, a') || first); if (f) f.focus();
  };
  el.list.addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // external link / anything else navigates itself
    const c = e.target.closest('.imp-card'); if (!c || c.classList.contains('imp-off')) return;
    analyseGame(S.games[+c.dataset.i]);
  });

  // ------------------------------------------------------------------ open a game for analysis
  function openRecord(rec) {
    try { Store.history.add(rec); } catch (e) { toast('Could not save the game on this device.'); return false; }
    saveFilters();
    location.href = 'game.html?review=' + encodeURIComponent(rec.id) + '&auto=1';
    return true;
  }
  function analyseGame(g) {
    if (!g || !g.supported) return;
    let rec = null;
    try { rec = modOf(g.src).toHistoryRecord(g); } catch (e) { rec = null; }
    if (!rec || !rec.id) { toast('This game could not be opened.'); return; }
    openRecord(rec);
  }

  // newest analysable game in the newest month (or the month before, if the newest has none)
  async function analyseLatest(btn) {
    const u = S.user; if (!u || !canLatest()) return;
    const pick = (games) => (games || []).find((g) => g && g.supported);
    if (S.site === 'lichess') { // the list is already newest first; else ask Lichess for the newest page
      let g = pick(S.games); if (g) return analyseGame(g);
      if (navigator.onLine === false) { toast("You're offline."); return; }
      btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      const r = await (clientOf('lichess') || newClient('lichess')).listGames(u, { max: PAGE_SIZE, until: S.until || undefined });
      if (S.user !== u || S.site !== 'lichess') return;
      btn.disabled = loading; btn.removeAttribute('aria-busy');
      if (!r || !r.ok) { if (r && r.kind !== 'cancelled') toast(r.error || 'Could not load the latest games.'); return; }
      g = pick(r.games); if (g) analyseGame(g); else toast('No recent games to analyse.');
      return;
    }
    if (S.month === S.months[0].key) { const g = pick(S.games); if (g) return analyseGame(g); }
    if (navigator.onLine === false) { toast("You're offline."); return; }
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    let g = null;
    for (const m of S.months.slice(0, 2)) {
      const r = await clientOf('chess.com').listGames(u, m.year, m.month);
      if (S.user !== u || S.site !== 'chess.com') return;
      if (!r || !r.ok) { if (r && r.kind !== 'cancelled') toast(r.error || 'Could not load the latest games.'); break; }
      g = pick(r.games); if (g) break;
    }
    btn.disabled = loading; btn.removeAttribute('aria-busy');
    if (g) analyseGame(g); else toast('No recent games to analyse.');
  }

  function refresh() {
    if (!S.user || loading) return;
    search(S.user, S.month, { fresh: true, quiet: true, site: S.site });
  }

  // tap a saved player: show the list cached in this tab at once, else fetch (its last month if still there, else newest)
  function openProfile(u, monthKey, site) {
    site = siteOf(site === undefined ? S.site : site);
    const p = profGet(u, site), li = site === 'lichess';
    hideUndo();
    formWanted = false; showErr(el.uErr, '');
    setFormSite(site);
    if (S.user === u && S.site === site && S.games.length && !monthKey) { renderAll(); const h = $('impHeadName'); if (h) h.focus(); return; }
    const c = ssGet();
    if (c && c.user === u && siteOf(c.site) === site && (li || !monthKey || c.month === monthKey) && Array.isArray(c.games) && Array.isArray(c.months)) {
      seq++; cancelAll();
      setLoading(false);
      S.site = site; S.user = c.user; S.months = li ? [] : c.months; S.month = li ? '' : c.month;
      S.more = li && !!c.more; S.until = li && Number.isFinite(c.until) ? c.until : null;
      if (p) profUpsert(site, u, li ? null : { lastMonth: S.month }, true);
      renderAll(); fillMonths(); showGames(c.games); renderHead();
      const i = li ? 0 : S.months.findIndex((m) => m.key === S.month);
      if (navigator.onLine !== false && i >= 0) {
        const stale = !(Date.now() - (c.t || 0) < CACHE_FRESH);
        if (stale && li) loadLichess({ quiet: true }); // stale: refresh in place (Lichess: back to the newest page)
        else if (stale) loadMonth(i, { quiet: true });
        else { newClient(site); fetchMeta(u); }
      }
      return;
    }
    search(u, li ? '' : monthKey || (p && p.lastMonth) || '', { site });
  }

  function autoOpen() {
    const target = meProfile() || (profiles.length === 1 ? profiles[0] : null);
    if (target) openProfile(target.username, '', target.site);
  }

  // ------------------------------------------------------------------ form + month
  el.form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (loading) return;
    const site = formSite, u = normUser(el.user.value, site);
    if (u && profGet(u, site)) { openProfile(u, '', site); el.user.value = ''; } else {
      const ok = await search(el.user.value, '', { site });
      if (ok && curProf()) { formWanted = false; el.user.value = ''; renderAll(); }
    }
    if (el.form.hidden) { const h = $('impHeadName'); if (h) h.focus(); }
  });
  el.user.addEventListener('input', () => showErr(el.uErr, ''));
  el.month.addEventListener('change', () => {
    const i = S.months.findIndex((m) => m.key === el.month.value);
    if (i >= 0) loadMonth(i);
  });

  // ------------------------------------------------------------------ paste tab
  let side = 'auto';
  // the player marked "This is me" decides the side; otherwise the last name looked up
  const pasteUser = () => { const me = meProfile(); if (me) return me.username; try { return Store.get(USER_KEY) || ''; } catch (e) { return ''; } };
  function paintSideHint() {
    const me = meProfile(), u = pasteUser();
    el.sideHint.hidden = side !== 'auto' || !u;
    el.sideHint.textContent = u ? `Auto finds your side by the name ${me ? me.display : u}${me ? '' : ' (the last player you looked up)'}.` : '';
  }
  el.side.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-side]'); if (!b) return;
    side = b.dataset.side;
    el.side.querySelectorAll('button[data-side]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    paintSideHint();
  });
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    el.clip.hidden = false;
    el.clip.onclick = () => {
      navigator.clipboard.readText().then((t) => {
        if (!t || !t.trim()) { toast('The clipboard is empty.'); return; }
        el.pgn.value = t; showErr(el.pErr, ''); el.pick.innerHTML = ''; el.pgn.focus();
      }).catch(() => toast("Couldn't read the clipboard. Long-press the box and choose Paste."));
    };
  }
  el.pgn.addEventListener('input', () => { showErr(el.pErr, ''); el.pick.innerHTML = ''; });

  const tagsOf = (pgn) => { const t = {}; const re = /\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/g; let m; while ((m = re.exec(pgn))) if (!(m[1] in t)) t[m[1]] = m[2].replace(/\\(.)/g, '$1'); return t; };
  const looksLikePgn = (t) => /\[\s*\w+\s+"/.test(t) || /\b1\.\s*\S/.test(t);

  // li: {id, color} when the PGN came from a Lichess game link: the record gets the same id as in the username list
  function pasteOne(pgn, li) {
    let r;
    const youColor = side === 'auto' && li && li.color ? li.color : side;
    try { r = CC.pasteToRecord(pgn, { username: pasteUser(), youColor }); } catch (e) { r = { ok: false, error: 'That PGN could not be read.' }; }
    if (!r || !r.ok || !r.record) { showErr(el.pErr, (r && r.error) || 'That PGN could not be read.'); el.pgn.focus(); return; }
    if (li) Object.assign(r.record, { id: 'li_' + li.id, src: 'lichess', url: 'https://lichess.org/' + li.id + (r.record.color === 'b' ? '/black' : '') });
    if (r.cut) { // never cut a game short without saying so
      showErr(el.pErr, r.cut);
      el.pick.innerHTML = '<button type="button" class="btn" id="impCutGo">Open the first part</button>';
      $('impCutGo').onclick = () => openRecord(r.record);
      return;
    }
    if (r.warning) toast(r.warning);
    openRecord(r.record);
  }

  // a Lichess game link: fetch the game's PGN from Lichess's public export, then analyse it
  let liSeq = 0;
  async function pasteLichess(ref) {
    const my = ++liSeq;
    if (navigator.onLine === false) { showErr(el.pErr, "You're offline. Connect to the internet to open a Lichess link, or paste the game's PGN instead."); return; }
    const c = clientOf('lichess') || (clients.lichess = LI.createClient());
    el.pGo.disabled = true; el.pGo.setAttribute('aria-busy', 'true');
    const label = el.pGo.textContent; el.pGo.textContent = 'Fetching game…';
    const r = await c.getGamePgn(ref.id);
    el.pGo.disabled = false; el.pGo.removeAttribute('aria-busy'); el.pGo.textContent = label;
    if (my !== liSeq) return;
    if (!r || !r.ok) {
      if (r && r.kind === 'cancelled') return;
      showErr(el.pErr, (r && r.error) || 'Could not fetch that game from Lichess.'); return;
    }
    pasteOne(r.pgn, ref);
  }

  function pasteGo() {
    showErr(el.pErr, ''); el.pick.innerHTML = '';
    const text = el.pgn.value || '';
    if (!text.trim()) { showErr(el.pErr, 'Paste a PGN first.'); el.pgn.focus(); return; }
    if (text.length > MAX_PASTE) { showErr(el.pErr, 'That text is too long for one game.'); return; }
    if (!looksLikePgn(text) && text.trim().length < 600) {
      let u = null; try { u = (LI && LI.parseGameUrl(text.trim())) || CC.parseGameUrl(text.trim()); } catch (e) {}
      if (u && u.site === 'chess.com') { showErr(el.pErr, "A game link can't be opened directly. Use the username tab, or on chess.com open the game → Share → PGN → copy, and paste it here."); return; }
      if (u && u.site === 'lichess') {
        const ref = LI && LI.parseGameUrl(text.trim());
        if (ref) { pasteLichess(ref); return; }
        showErr(el.pErr, "A game link can't be opened directly. On Lichess open the game → Share & export → copy the PGN, and paste it here."); return;
      }
    }
    let games = [];
    try { games = CC.splitPgn(text) || []; } catch (e) { games = []; }
    if (games.length > 1) return showPick(games);
    pasteOne(games.length === 1 ? games[0] : text);
  }
  el.pGo.onclick = pasteGo;
  el.pgn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); pasteGo(); } });

  function showPick(games) { // one GameRow per game in the pasted text (white vs black, date, result, event, opening)
    const rows = games.map((pgn, i) => {
      const t = tagsOf(pgn);
      const d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(t.UTCDate || t.Date || ''), res = t.Result && t.Result !== '*' ? t.Result : '';
      const m = { id: 'pick' + i, white: t.White || 'White', black: t.Black || 'Black', wElo: t.WhiteElo || null, bElo: t.BlackElo || null, resText: res === '1/2-1/2' ? 'Draw' : res || '*',
        date: d ? Date.UTC(+d[1], +d[2] - 1, +d[3], 12) : null, reason: t.Event && t.Event !== '?' ? t.Event : d ? null : 'Game ' + (i + 1), opening: t.Opening || null };
      return W.GameRow.html(m, { main: { tag: 'button', label: `Analyse ${m.white} vs ${m.black}` }, cls: 'imp-pickrow', attrs: { 'data-i': i } });
    }).join('');
    el.pick.innerHTML = `<h2 id="impPickH">${games.length} games found. Pick one to analyse</h2><div class="grlist">${rows}</div>`;
    el.pick.querySelectorAll('.imp-pickrow').forEach((b) => { b.onclick = () => pasteOne(games[+b.dataset.i]); });
    const f = el.pick.querySelector('.imp-pickrow .gr-main'); if (f) f.focus();
  }

  // ------------------------------------------------------------------ a game from the camera app (#game=...)
  const camBox = $('impCam');
  // true when the hash held a game that is now saved and waits for the side; the hash is cleared either way
  function openCamera() {
    const payload = W.CameraGame ? CameraGame.payloadOf(location.hash) : null;
    if (payload === null) return false;
    history.replaceState(history.state, '', location.pathname + location.search);
    const r = CameraGame.read(payload);
    const fail = (msg) => {
      camBox.innerHTML = '<h2 id="impCamH">This game could not be opened</h2><p id="impCamErr" role="alert"></p>';
      $('impCamErr').textContent = msg; showCam(true, false); return false;
    };
    if (!r.ok) return fail(r.error);
    const g = r.game, id = CameraGame.toRecord(g, null).id, old = Store.history.get(id), was = old ? old.color || 'both' : '';
    if (old && !CameraGame.sameMoves(old.pgn, CameraGame.toRecord(g, null).pgn)) { // corrected in the camera app since: the old analysis is of other moves
      try { AnalysisStore.remove(id); Store.setJSON(ReviewHistory.KEY, ReviewHistory.list().filter((e) => e.gid !== id)); } catch (e) {}
    }
    const save = (color) => {
      try { Store.history.add(CameraGame.toRecord(g, color)); } catch (e) {}
      return !!Store.history.get(id) && Store.persistent();
    };
    if (!save(old ? old.color : null)) return fail('This browser could not save the game, so it cannot be opened. Free some space, or leave private browsing, and send it again.');
    const n = Math.ceil(g.moves.length / 2), ill = g.illegal;
    const side = (k, t) => `<button type="button" class="btn${was === k ? ' primary' : ''}" data-cam="${k}">${esc(t)}</button>`;
    camBox.innerHTML = `<h2 id="impCamH">Game from your camera</h2>
<p>${esc([g.white && g.black ? `${g.white} vs ${g.black}` : '', fmtDate(g.date), `${n} move${n === 1 ? '' : 's'}`].filter(Boolean).join(', '))}</p>
${ill ? `<p>${ill === 1 ? 'One illegal move was played on. It is' : `${ill} illegal moves were played on. They are`} kept and marked, and the engine does not judge ${ill === 1 ? 'it' : 'them'}.</p>` : ''}
<p class="imp-lab" id="impCamLab">Which side were you?</p>
<div class="btnrow" role="group" aria-labelledby="impCamLab">${side('w', g.white ? `White, ${g.white}` : 'White')}${side('b', g.black ? `Black, ${g.black}` : 'Black')}${side('both', 'Both, or just watching')}</div>
<p class="imp-sidehint">${old ? 'This game was already in My Games and has been updated.' : 'The game is saved in My Games.'}${was ? ` Last time you chose ${was === 'w' ? 'White' : was === 'b' ? 'Black' : 'both sides'}.` : ''}</p>`;
    camBox.querySelectorAll('[data-cam]').forEach((b) => { b.onclick = () => openRecord(CameraGame.toRecord(g, b.dataset.cam)); });
    showCam(true, true); return true;
  }
  function showCam(on, alone) { // alone: only the game from the camera; the usual import stays out of the way
    camBox.hidden = !on;
    root.classList.toggle('imp-camonly', on && alone);
    if (on) scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ start-up
  const fromCamera = openCamera();
  pendingRestore = ssGetK(FILT_KEY);
  const qp = new URLSearchParams(location.search);
  const qUser = qp.get('u'), qMonth = qp.get('m'), qSite = siteOf(qp.get('s'));
  renderAll();
  if (qUser && !fromCamera) {
    const u = normUser(qUser, qSite);
    if (u) openProfile(u, qMonth || '', qSite); else { setFormSite(qSite); el.user.value = qUser; search(qUser, '', { site: qSite }); }
  } else if (location.hash === '#paste') autoPending = true; // open the default player when the username tab is first shown
  else if (fromCamera) autoPending = true; // nothing to look up now
  else autoOpen();
  if (!fromCamera) setTab(location.hash === '#paste' ? 'paste' : 'user');
  // Back from a review usually restores this page from bfcache: refresh the "Analysed" markers, keep the scroll
  addEventListener('pageshow', (e) => {
    if (!e.persisted || !S.games.length) return;
    const y = scrollY; render(); scrollTo(0, y);
  });
  document.documentElement.dataset.ready = 'import';
})();
