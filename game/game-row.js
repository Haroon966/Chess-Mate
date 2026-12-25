// game-row.js: one shared row for every list of games (My Games / Home recent games in pages.js, the Import list in
// import-page.js, the Insights batch picker in insights.js). UMD: global `GameRow` (browser) or require('./game-row.js') (node).
//   GameRow.fromHistory(rec, ctx)  Store.history record -> row model   ctx = {bots:[...], tcOf:(k)=>tc, acc:Map gid->acc|null}
//   GameRow.fromImport(g, ctx)     ChessCom/Lichess normalizeGame() result -> row model   ctx = {acc: Map}
//   GameRow.html(model, opts)      -> '<div class="gr …">…</div>'  (every dynamic string escaped)
//   GameRow.analysed()             -> Map gid -> your accuracy (number) or null: AnalysisStore.list(), then ReviewHistory.list()
//   GameRow.sheet(title, items, onPick) (browser) bottom sheet of row actions (.uisheet); items [{act,label,icon,href,ext,danger}]
// model = { id, you:'w'|'b'|null, opp, oppElo, white, black, outcome:'win'|'loss'|'draw'|null, resText, date(ms), tc, timeClass,
//           moves (full moves), reason, opening, src:'chess.com'|'lichess'|'pgn'|'bot'|'two', bot:{avatar,color}|null, acc, analysed, note, url }
// opts  = { main:{tag:'a', href, label} | {tag:'button', act, label} | {tag:'label', name, value, checked} | {tag:'div'},
//           cls, attrs:{k:v}, acts:[{act,label,icon,href,ext,danger}] (inline icon buttons), menu:bool (one "…" button, data-gr="menu"),
//           srcTag:bool (show chess.com / Lichess / PGN tag), full:bool (time of day in the date), cta:'Analyse' (shown when not analysed) }
(function (root) {
  'use strict';
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, c, l) => (root.Icon ? root.Icon(n, c, l) : '');
  const SRC = { 'chess.com': 'chess.com', lichess: 'Lichess', pgn: 'PGN', camera: 'Camera' };
  const RES = { win: 'Win', loss: 'Loss', draw: 'Draw' };
  const MODE = { koth: 'King of the hill', zh: 'Crazyhouse', fog: 'Fog of war' }; // other game modes (modes.js)
  const TC_ICON = { bullet: 'zap', blitz: 'flame', rapid: 'timer', daily: 'sun', classical: 'hourglass', correspondence: 'sun' };
  const safeColor = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '');
  const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/(?:www\.)?(?:chess\.com|lichess\.org)\//i.test(u) ? u : null);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);

  function fmtDate(t, full) {
    if (!num(t)) return '';
    try {
      const d = new Date(t), y = d.getFullYear() !== new Date().getFullYear();
      const s = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: y ? 'numeric' : undefined });
      return full ? s + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : s;
    } catch (e) { return ''; }
  }
  const outcomeOf = (result, you) => {
    if (you !== 'w' && you !== 'b') return null;
    if (result === '1/2-1/2') return 'draw';
    if (result !== '1-0' && result !== '0-1') return null;
    return (result === '1-0') === (you === 'w') ? 'win' : 'loss';
  };

  // ---------------------------------------------------------------- models
  function fromHistory(r, ctx) {
    r = r || {}; ctx = ctx || {};
    const imp = r.mode === 'import', bots = ctx.bots || [];
    const bot = !imp && r.bot ? bots.find((b) => b.id === r.bot) || (typeof root.botById === 'function' ? root.botById(r.bot) : null) || null : null; // botById: personas.js (both rosters)
    const you = r.color === 'w' || r.color === 'b' ? r.color : null;
    const two = !imp && !r.bot;
    const m = { id: r.id, you: two ? null : you, date: r.date, moves: Math.ceil((r.moves || 0) / 2), reason: r.reason || null, opening: r.opening || null,
      src: imp ? (SRC[r.src] ? r.src : 'pgn') : two ? 'two' : 'bot', url: imp ? safeUrl(r.url) : null, white: r.white || 'White', black: r.black || 'Black',
      timeClass: r.timeClass || null, bot: bot ? { avatar: bot.avatar, color: bot.color, img: bot.img || null } : null };
    if (imp) { m.opp = r.opp || (you === 'w' ? r.black : you === 'b' ? r.white : null); m.oppElo = r.oppElo != null ? r.oppElo : you === 'w' ? r.bElo : you === 'b' ? r.wElo : null; }
    else if (bot) { m.opp = bot.name; m.oppElo = bot.elo; }
    else if (r.bot) m.opp = 'Bot';
    const tc = !imp && r.tc && ctx.tcOf ? ctx.tcOf(r.tc) : null;
    m.tc = imp ? r.tcText || null : tc ? tc.label : null;
    if (r.variant) m.mode = MODE[r.variant] || 'Another game mode';
    m.outcome = outcomeOf(r.result, m.you);
    m.resText = m.outcome ? RES[m.outcome] : r.result === '1/2-1/2' ? 'Draw' : two && r.result === '1-0' ? 'White won' : two && r.result === '0-1' ? 'Black won' : r.result || '*';
    if (ctx.acc && ctx.acc.has(r.id)) { m.analysed = true; m.acc = ctx.acc.get(r.id); }
    return m;
  }
  function fromImport(g, ctx) {
    g = g || {}; ctx = ctx || {};
    const you = g.you === 'w' || g.you === 'b' ? g.you : null, o = g.opp || null;
    const m = { id: g.id, you, opp: you && o ? o.name : null, oppElo: you && o ? o.rating : null, white: (g.white && g.white.name) || 'White', black: (g.black && g.black.name) || 'Black',
      wElo: g.white && g.white.rating, bElo: g.black && g.black.rating, outcome: g.outcome || null, date: g.endTime, tc: g.tcText || g.timeClass || null, timeClass: g.timeClass || null,
      moves: g.plies ? Math.ceil(g.plies / 2) : 0, reason: g.reason || null, opening: g.opening || null, src: g.src === 'lichess' ? 'lichess' : 'chess.com', url: safeUrl(g.url),
      note: g.supported ? null : g.unsupportedReason || 'This game cannot be analysed.' };
    m.resText = m.outcome ? RES[m.outcome] : g.result === '1/2-1/2' ? 'Draw' : g.result || '*';
    if (ctx.acc && ctx.acc.has(g.id)) { m.analysed = true; m.acc = ctx.acc.get(g.id); }
    return m;
  }

  // gid -> your accuracy (rounded) or null; saved analyses first (Contract A), then the older review summaries
  function analysed() {
    const out = new Map();
    const acc = (v) => (num(+v) != null && v != null && v !== '' ? Math.round(+v) : null);
    try {
      const AS = root.AnalysisStore; if (AS && AS.list) for (const e of AS.list() || []) {
        if (!e || !e.gid || out.has(e.gid)) continue;
        const a = e.accYou != null ? e.accYou : e.acc && e.acc.w != null && e.acc.b != null ? (e.acc.w + e.acc.b) / 2 : null;
        out.set(e.gid, acc(a));
      }
    } catch (e) { /* ignore */ }
    try {
      const RH = root.ReviewHistory; if (RH && RH.list) for (const e of RH.list() || []) if (e && e.gid && out.get(e.gid) == null) out.set(e.gid, acc(e.acc));
    } catch (e) { /* ignore */ }
    return out;
  }

  // ---------------------------------------------------------------- markup
  function title(m) {
    const elo = (v) => (v != null && v !== '' ? ` <span class="gr-elo">(${esc(v)})</span>` : '');
    if (m.src === 'two') return '<b>Two players</b>';
    if (m.you && m.opp) return `<span class="gr-vs">vs</span> <b>${esc(m.opp)}</b>${elo(m.oppElo)}`;
    if (m.you) return `<span class="gr-vs">vs</span> <b>Opponent</b>${elo(m.oppElo)}`;
    return `<b>${esc(m.white)}</b>${elo(m.wElo)} <span class="gr-vs">vs</span> <b>${esc(m.black)}</b>${elo(m.bElo)}`;
  }
  function avatar(m) {
    const col = m.you ? `<i class="gr-col ${m.you}" aria-hidden="true"></i>` : '';
    if (m.bot) { const c = safeColor(m.bot.color); return `<span class="gr-av"${c ? ` style="background:${c}"` : ''} aria-hidden="true">${m.bot.img && /^icons\/av\/[\w-]+\.webp$/.test(m.bot.img) ? `<img class="avimg" src="${m.bot.img}" alt="" draggable="false" decoding="async">` : esc(m.bot.avatar)}${col}</span>`; }
    if (m.src === 'two') return `<span class="gr-av" aria-hidden="true">${ic('users')}</span>`;
    if (m.you) return `<span class="gr-av gr-pawn" aria-hidden="true"><img src="pieces/${m.you === 'w' ? 'white' : 'black'}_pawn.png" alt="" width="28" height="28"></span>`;
    return `<span class="gr-av" aria-hidden="true">${TC_ICON[m.timeClass] ? ic(TC_ICON[m.timeClass]) : '♟'}</span>`;
  }
  function label(m) { // plain text for aria-label / title
    const who = m.src === 'two' ? 'Two players' : m.you ? 'vs ' + (m.opp || 'Opponent') : m.white + ' vs ' + m.black;
    return [who, m.resText, fmtDate(m.date)].filter(Boolean).join(', ');
  }
  function html(m, opts) {
    m = m || {}; opts = opts || {};
    const main = opts.main || { tag: 'div' }, out = m.outcome || 'neutral';
    const side = m.you === 'w' ? 'You played White' : m.you === 'b' ? 'You played Black' : '';
    const meta = [(opts.srcTag && SRC[m.src] ? `<span class="gr-src">${esc(SRC[m.src])}</span>` : '') + esc(fmtDate(m.date, opts.full))];
    if (m.mode) meta.unshift(`<b class="gr-mode">${esc(m.mode)}</b>`);
    if (m.tc) meta.push((TC_ICON[m.timeClass] ? ic(TC_ICON[m.timeClass], 'gr-tci') : '') + esc(m.tc));
    if (m.moves) meta.push(esc(m.moves + (m.moves === 1 ? ' move' : ' moves')));
    if (m.reason) meta.push(esc(m.reason));
    const ana = m.analysed ? `<span class="gr-ana" title="Analysed${m.acc != null ? ', your accuracy ' + esc(m.acc) + '%' : ''}">${ic('check')}Analysed${m.acc != null ? `, ${esc(m.acc)}%` : ''}</span>` : '';
    const inner = `${avatar(m)}<span class="gr-txt"><span class="gr-t">${title(m)}</span>` +
      `<span class="gr-s">${meta.filter(Boolean).join(', ')}</span>` +
      (m.opening ? `<span class="gr-s gr-op" title="${esc(m.opening)}">${esc(m.opening)}</span>` : '') +
      (m.note ? `<span class="gr-s gr-note">${esc(m.note)}</span>` : '') + (side ? `<span class="sr-only"> ${side}.</span>` : '') + `</span>` +
      `<span class="gr-r"><span class="gr-res ${out}">${esc(m.resText || '*')}</span>${ana || (opts.cta && !m.mode ? `<span class="gr-cta" aria-hidden="true">${esc(opts.cta)}</span>` : '')}</span>`;
    const lab = main.label ? ` aria-label="${esc(main.label)}"` : '';
    let mainHtml;
    if (main.tag === 'a' && main.href) mainHtml = `<a class="gr-main" href="${esc(main.href)}"${lab}>${inner}</a>`;
    else if (main.tag === 'button') mainHtml = `<button type="button" class="gr-main"${main.act ? ` data-act="${esc(main.act)}"` : ''}${lab}>${inner}</button>`;
    else if (main.tag === 'label') mainHtml = `<label class="gr-main gr-pick"><input type="checkbox"${main.name ? ` name="${esc(main.name)}"` : ''} value="${esc(main.value)}"${main.checked ? ' checked' : ''}${lab}>${inner}</label>`;
    else mainHtml = `<div class="gr-main">${inner}</div>`;
    const acts = (opts.acts || []).map((a) => a.href
      ? `<a class="gr-b${a.danger ? ' danger' : ''}" href="${esc(a.href)}"${a.ext ? ' target="_blank" rel="noopener noreferrer"' : ''}${a.act ? ` data-act="${esc(a.act)}"` : ''} aria-label="${esc(a.label)}" title="${esc(a.label)}">${ic(a.icon || 'chevron-right')}</a>`
      : `<button type="button" class="gr-b${a.danger ? ' danger' : ''}" data-act="${esc(a.act)}" aria-label="${esc(a.label)}" title="${esc(a.label)}">${ic(a.icon || 'chevron-right')}</button>`).join('')
      + (opts.menu ? `<button type="button" class="gr-b" data-gr="menu" aria-haspopup="dialog" aria-label="More actions for ${esc(label(m))}" title="More actions">${ic('ellipsis')}</button>` : '');
    const attrs = Object.entries(opts.attrs || {}).map(([k, v]) => (/^[a-z][a-z0-9-]*$/.test(k) ? ` ${k}="${esc(v)}"` : '')).join('');
    return `<div class="gr gr-${out}${opts.cls ? ' ' + esc(opts.cls) : ''}"${m.id != null && !(opts.attrs && 'data-id' in opts.attrs) ? ` data-id="${esc(m.id)}"` : ''}${attrs}>${mainHtml}${acts ? `<div class="gr-acts">${acts}</div>` : ''}</div>`;
  }

  // ---------------------------------------------------------------- action sheet (browser)
  function sheet(head, items, onPick) {
    const D = root.document; if (!D) return null;
    const old = D.getElementById('grSheet'); if (old) old.remove();
    const back = D.createElement('div'); back.id = 'grSheet'; back.className = 'gr-sheetback';
    const prev = D.activeElement;
    back.innerHTML = `<div class="uisheet gr-sheet" role="dialog" aria-modal="true" aria-labelledby="grSheetH"><h2 id="grSheetH">${esc(head)}</h2><div class="uilist">` +
      items.map((a, i) => a.href
        ? `<a class="uirow${a.danger ? ' danger' : ''}" href="${esc(a.href)}" data-i="${i}"${a.ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${ic(a.icon || 'chevron-right')}<span class="uirow-t">${esc(a.label)}</span></a>`
        : `<button type="button" class="uirow${a.danger ? ' danger' : ''}" data-i="${i}">${ic(a.icon || 'chevron-right')}<span class="uirow-t">${esc(a.label)}</span></button>`).join('') +
      `<button type="button" class="uirow gr-cancel" data-i="-1">${ic('x')}<span class="uirow-t">Cancel</span></button></div></div>`;
    const close = () => { back.remove(); D.removeEventListener('keydown', key, true); if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ignore */ } };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') { const f = [...back.querySelectorAll('a,button')]; const i = f.indexOf(D.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
    };
    back.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) { if (e.target === back) close(); return; }
      const i = +b.dataset.i, it = items[i];
      if (it && it.href) { setTimeout(close, 0); return; } // links navigate themselves
      e.preventDefault(); close(); if (it && onPick) onPick(it);
    });
    D.addEventListener('keydown', key, true);
    D.body.appendChild(back);
    const f = back.querySelector('[data-i]'); if (f) f.focus();
    return { close };
  }

  const api = { html, fromHistory, fromImport, analysed, sheet, fmtDate, esc, label, outcomeOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameRow = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
