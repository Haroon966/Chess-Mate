// pages.js: the content of every page that is not the board (home, play, two-player, settings, history, about).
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
  const botOf = (id) => (window.botById ? window.botById(id) : BOTS.find((b) => b.id === id)) || null;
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
  const whenPWA = (f) => { if (window.PWA) f(); else addEventListener('DOMContentLoaded', () => { if (window.PWA) f(); }); }; // pwa.js is deferred: it runs after this file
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
  // One suggestion at the top (next-step.js), then the latest games and today's goal. Everything else is one tap away in the tab bar.
  // One sentence about the player's week, linking to Insights: { text, href } or null when there is nothing to say (weekly-core.js).
  function weeklyLine() { const t = window.WeeklyCore ? WeeklyCore.sentence() : null; return t ? { text: t, href: 'insights.html' } : null; }
  function ratingLine() { // rating.js: your bot-game rating, '' before the first rated game
    let s = null; try { s = window.Rating ? Rating.state() : null; } catch (e) {}
    return s && s.n ? `Your rating is ${Rating.fmt(s)} after ${s.n} game${s.n === 1 ? '' : 's'}.` : '';
  }
  function home() {
    const d = savedGame(), r = d && resumeInfo(d), hist = Store.history.list(), am = accMap(hist);
    const facts = NextStep.gather({ Store, MistakesCore: window.MistakesCore, AnalysisStore: window.AnalysisStore, Chess: window.Chess, PGN: window.PGN, lessons: window.COACH_DATA, analysed: am, botById: botOf,
      resume: r && { opp: r.bot ? r.bot.name : '', move: Math.floor(r.ply / 2) + 1, href: r.href } });
    const wk = weeklyLine(), rt = ratingLine();
    const hr = new Date().getHours(), greet = hr < 5 ? 'Good evening' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    const row = (href, ic, t, sub) => `<a class="uirow" href="${href}">${I(ic, 'seti')}<span class="uirow-t">${t}<span class="uirow-s">${sub}</span></span></a>`;
    root.innerHTML = `<div class="homepg">
<header class="hd-top"><img src="icons/icon-192.png" alt="" width="40" height="40"><span class="hd-brand"><b>Chess Mate</b><small>${greet}</small></span><a class="hd-me" href="settings.html" aria-label="Settings" title="Settings">${I('settings')}</a></header>
${NextStep.html(NextStep.home(facts), 'h1')}
${wk ? `<p class="hd-week"><a href="${esc(wk.href)}">${esc(wk.text)}</a></p>` : ''}
${hist.length ? `<section class="hd-sec" aria-labelledby="recH"><div class="hd-rh"><h2 id="recH">Recent games</h2><a href="history.html">See all</a></div><p class="hd-rate" id="hdRating"${rt ? '' : ' hidden'}>${esc(rt)}</p><div class="grlist" id="recent">${hist.slice(0, 3).map((g) => histItem(g, false, am)).join('')}</div></section>`
    : `<section class="hd-sec" aria-labelledby="othH"><div class="hd-rh"><h2 id="othH">Other ways to start</h2></div><div class="uilist setlist">${row('learn.html', 'book-open', 'Learn the rules', 'Short lessons, from how the pieces move')}${row('import.html', 'download', 'Bring your games', 'Review games from chess.com, Lichess or a PGN')}${row('two-player.html', 'users', 'Play a friend', 'Two players on this device')}</div></section>`}
${hist.length || r ? '<div id="dailyGoal"></div>' : ''}
<div class="hd-sec" id="installCard"><button type="button" class="btn" id="installBtn" data-pwa-install style="display:none">${I('smartphone')} Install the app</button><p class="sub" data-pwa-ios-hint style="display:none">To install the app on an iPhone or iPad, tap Share, then “Add to Home Screen”.</p></div>
</div>`;
  }
  if (PG === 'home') { // back/forward cache or another tab: the suggestion may have changed
    const again = () => { home(); if (window.Goals) Goals.render(); };
    window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
    window.addEventListener('storage', (e) => { if (!e.key || /^chess(GameV1|History|Ana|MistakesSRS|MissedTactics|PuzzleMeta|CoachProgress|RatingV1)/.test(e.key)) again(); });
  }

  const RH = () => (window.ReviewHistory ? window.ReviewHistory : null);
  const reviewJoin = (games) => { try { return RH() ? RH().join(games) : {}; } catch (e) { return {}; } };
  // accuracy trend section (My Games)
  function trendCard() {
    const H = RH(); if (!H) return '';
    if (!H.stats().n) return `<section class="card" id="trend"><h2>Accuracy trend</h2>${Shell.empty('chart-line', 'No reviews yet', '', 'Finish a game and press Review: every analysed game is listed here with its accuracy.')}</section>`;
    return `<section class="card" id="trend" aria-labelledby="trH"><h2 id="trH">Accuracy trend</h2>${H.html()}<div class="btnrow"><button type="button" class="btn sm danger" id="trClear">Clear review summaries</button></div></section>`;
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
      { act: 'review', href: 'game.html?review=' + encodeURIComponent(rec.id), icon: 'chart-column', label: rec.variant ? 'Open game' : m.analysed ? 'Open review' : 'Analyse' }];
    if (rec.pgn && !rec.variant) out.push({ act: 'board', href: 'analyze.html?hist=' + encodeURIComponent(rec.id), icon: 'search', label: 'Open on the analysis board' });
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
  ${tog('anim', 'Move animation', '', 'play')}${tog('hints', 'Show legal moves', 'Dots on the squares a piece can go to', 'eye')}${tog('autoq', 'Always promote to queen', '', 'crown')}${tog('coords', 'Board coordinates', '', 'grid-3x3')}${tog('evalbar', 'Evaluation bar', 'Desktop and tablet', 'gauge')}${tog('simple', 'Simple mode', 'Fewer buttons and no engine bar during games', 'smile')}${tog('haptics', 'Haptic feedback', 'Short vibration when a move is made (phones that support it)', 'smartphone')}
</div>
<h2 class="uilist-h">Sound</h2>
<div class="uilist setlist">${sw('id="sfxOn"', 'Sound effects', 'Moves, captures, check and game end', !muted(), 'volume-2')}</div>
<h2 class="uilist-h" id="coach">Coach</h2>
<div id="cmodal" class="inline open"></div>
<div class="uilist setlist" id="voiceSec" style="display:none">
  <div>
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

    if (window.CoachUI) CoachUI.init().then(() => { if (location.hash === '#coach') q('#coach').scrollIntoView(); }); // the coach picker (coach-ui.js) renders into #cmodal

    const st = q('#installState');
    const paintInstall = () => { if (window.PWA) st.textContent = PWA.isInstalled() ? 'Running as an installed app.' : PWA.canInstall() ? '' : 'If there is no install button, use your browser menu: “Install app” or “Add to Home Screen”.'; };
    whenPWA(paintInstall); window.addEventListener('pwa-change', paintInstall);

    whenPWA(() => { // offline voices (pwa.js)
      q('#voiceSec').style.display = ''; const names = {};
      fetch('coach/coaches.json').then((r) => r.json()).then((j) => { j.coaches.forEach((c) => { names[c.id] = c.name.en; }); paint(); q('#vCoach').innerHTML = j.coaches.map((c) => `<option value="${c.id}">${esc(c.name.en)}</option>`).join(''); }).catch(() => {});
      const paint = async () => {
        let t = ''; try { const c = PWA.cachedVoices && await PWA.cachedVoices(); if (c) t = Object.entries(c).map(([id, l]) => Object.entries(l).filter(([lang, v]) => lang === 'en' && v.count).map(([lang, v]) => `${names[id] || id}: ${v.complete ? 'ready' : v.count + ' of ' + v.total + ' clips'}`).join(', ')).filter(Boolean).join(', '); } catch (e) {}
        try { const s = PWA.cacheSize && await PWA.cacheSize(); if (s && t) t += ', ' + bytes(s.usage) + ' in all'; } catch (e) {}
        q('#vState').textContent = t || 'No voices downloaded yet.';
      };
      paint();
      q('#vGo').onclick = async () => {
        const b = q('#vGo'); b.disabled = true;
        try { const r = await PWA.downloadVoice(q('#vCoach').value, 'en', (p) => { q('#vState').textContent = 'Downloading… ' + (typeof p === 'number' ? Math.round(p * 100) + '%' : p && p.total ? p.done + ' of ' + p.total + ' clips' : ''); }); toast(r && r.failed ? `Done, ${r.failed} clips failed` : 'Voice downloaded'); } catch (e) { toast('Download failed'); }
        b.disabled = false; paint();
      };
    });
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
        trendCard();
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
    whenPWA(() => PWA.swVersion().then((v) => { if (v) q('#swv').textContent = v; }).catch(() => {}));
  }

  ({ home, play, settings, history, about }[PG] || (() => {}))();
  document.documentElement.dataset.ready = PG;
})();
