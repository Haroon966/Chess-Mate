// openings.js: the Openings trainer page (openings.html). Course library (openings-data.js), Learn mode (step through a line with an
// explanation for each of your moves), Practice mode (you play your side, the app plays the other side from the course's lines),
// spaced repetition per line and "My repertoire" (your own lines). Pure logic: openings-core.js. Look: ui-kit.css + trainer-ui.js.
// Routes (location.hash, so the phone back button works): '' home | c/<course> | learn/<lineKey> | prac/<course> | line/<lineKey> | due[/<course>] | add
// Storage: 'chessOpeningsSRS' {lineKey: rec} and 'chessOpeningsCustom' [custom line]. Emits window 'chess:goal' {kind:'puzzle'} per completed line.
(function () {
  'use strict';
  const OC = window.OpeningsCore, OD = window.OpeningsData, TU = window.TrainerUI;
  const root = document.getElementById('pgRoot');
  if (!root || !OC || !OD || !window.Chess || !window.PGN) return;
  const HEIGHT = { K: 399, Q: 387, R: 331, B: 360, N: 330, P: 266 }; // same per-piece scale as app.js / mistakes.js
  const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : '');
  const sound = (k) => { try { if (typeof sfx === 'function') sfx(k); } catch (e) { /* ignore */ } };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const COLOR = { w: 'White', b: 'Black' };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const mvLabel = (i, san) => (i >> 1) + 1 + (i % 2 ? '… ' : '. ') + san;
  const openingName = (sans) => { try { const o = window.ExplorerCore && ExplorerCore.openingOf(sans); return o ? o.name : ''; } catch (e) { return ''; } };

  // ---------- storage ----------
  const mem = new Map();
  function getJSON(k, def) {
    if (window.Store && Store.getJSON) { try { const v = Store.getJSON(k, def); return v == null ? def : v; } catch (e) { /* fall through */ } }
    try { const v = localStorage.getItem(k); if (v != null) return JSON.parse(v); } catch (e) { /* blocked */ }
    return mem.has(k) ? JSON.parse(mem.get(k)) : def;
  }
  function setJSON(k, v) {
    if (window.Store && Store.setJSON) { try { Store.setJSON(k, v); return; } catch (e) { /* fall through */ } }
    const s = JSON.stringify(v); mem.set(k, s); try { localStorage.setItem(k, s); } catch (e) { /* memory only */ }
  }
  const loadSrs = () => { const s = getJSON(OC.SRS_KEY, {}); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; };
  const loadCustom = () => OC.sanitizeCustom(getJSON(OC.CUSTOM_KEY, []), Chess, PGN);
  const saveCustom = (list) => setJSON(OC.CUSTOM_KEY, list);

  // ---------- data ----------
  const COMPILED = OC.compile(OD.COURSES, Chess, PGN);
  if (COMPILED.errors.length && window.console) console.warn('openings-data:', COMPILED.errors);
  const COURSES = COMPILED.courses;
  const courseById = (id) => COURSES.find((c) => c.id === id) || null;
  let custom = loadCustom();
  const customLines = () => custom.map(OC.customLine);
  const allLines = () => [].concat(...COURSES.map((c) => c.lines), customLines());
  const lineByKey = (k) => allLines().find((l) => l.key === k) || null;
  function dueIn(rec, now) {
    if (!rec) return 'New';
    const d = Math.round((OC.dayStart(rec.due) - OC.dayStart(now)) / OC.DAY);
    return d <= 0 ? 'Due now' : d === 1 ? 'Due tomorrow' : 'Due in ' + d + ' days';
  }

  // ---------- view plumbing ----------
  let view = 'home', timer = 0, bar = null;
  function setRun(on) { // board screens on phones: the trainer bar replaces the tab bar
    document.body.classList.toggle('op-run', !!on);
    if (!on && bar && bar.el) { bar.el.remove(); bar = null; }
  }
  function clearTimer() { if (timer) { clearTimeout(timer); timer = 0; } }
  function go(h) { if (location.hash.replace(/^#/, '') === h) route(); else location.hash = h; }
  function head(title, back, acts, lead) {
    if (window.Shell && Shell.head) return Shell.head(title, { back, backLabel: back === 'train.html' ? 'Back to Train' : 'Back', acts, lead });
    return `<h1>${esc(title)}</h1>` + (lead ? `<p class="lead">${lead}</p>` : '');
  }
  function route() {
    clearTimer(); if (TU) TU.close(); setRun(false);
    custom = loadCustom();
    const h = decodeURIComponent(location.hash.replace(/^#/, '')), p = h.split('/'), a = p.slice(1).join('/');
    window.scrollTo(0, 0);
    if (p[0] === 'c' && courseById(a)) return courseView(courseById(a));
    if (p[0] === 'learn' && lineByKey(a)) return learnView(lineByKey(a));
    if (p[0] === 'prac' && courseById(a)) return startPractice(courseById(a).lines, { course: courseById(a) });
    if (p[0] === 'line' && lineByKey(a)) return startPractice([lineByKey(a)], {});
    if (p[0] === 'due') return startDue(a ? courseById(a) : null);
    if (p[0] === 'add') return editorView();
    return homeView();
  }

  // ================================================================ HOME
  function progressHtml(c) {
    const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
    return `<span class="op-prog" role="img" aria-label="${c.learned} of ${c.total} lines learned"><span style="width:${pct}%"></span></span>`;
  }
  function homeView() {
    view = 'home';
    const srs = loadSrs(), now = Date.now(), all = allLines(), due = OC.dueLines(all, srs, now).length;
    const lead = 'Learn popular openings move by move, then play them from memory. Lines you know come back less often.';
    let h = head('Openings', 'train.html', [{ id: 'opAddH', href: '#add', icon: 'plus', label: 'Add your own line' }], lead);
    h += `<section class="op-due card" aria-label="Review">
  <div class="op-due-t"><b>${due ? plural(due, 'line') + ' due' : 'Nothing due'}</b><span class="sub">${due ? 'Play them from memory to keep them fresh.' : 'Practise a course: each line you play gets a review date.'}</span></div>
  <button type="button" class="btn primary" id="opDue"${due ? '' : ' disabled'}>${I('repeat')} Review due${due ? ' (' + due + ')' : ''}</button></section>`;
    // My repertoire
    h += `<h2 class="uilist-h" id="opMineH">My repertoire</h2>`;
    if (!custom.length) {
      h += `<div class="op-list">${window.Shell && Shell.empty ? Shell.empty('notebook-pen', 'No lines of your own yet', '<a class="btn primary" href="#add" id="opAdd">' + I('plus') + ' Add your own line</a>', 'Play the moves you like for both sides, name the line and practise it here.')
        : `<div class="uiempty"><p>No lines of your own yet</p><div class="btnrow"><a class="btn primary" href="#add" id="opAdd">${I('plus')} Add your own line</a></div></div>`}</div>`;
    } else {
      h += `<div class="uilist op-list" role="list" aria-labelledby="opMineH">${custom.map((c) => {
        const L = OC.customLine(c), r = srs[L.key], name = openingName(c.sans);
        const sub = [`As ${COLOR[c.color]}`, plural(Math.ceil(c.sans.length / 2), 'move'), name, OC.learned(r) ? 'learned' : '', dueIn(r, now)].filter(Boolean).join(' · ');
        return `<div class="uirow op-row" role="listitem"><span class="op-sw ${c.color}" aria-hidden="true"></span><span class="uirow-t">${esc(c.name)}<span class="uirow-s">${esc(sub)}</span>${c.note ? `<span class="uirow-s op-note">${esc(c.note)}</span>` : ''}</span>
  <a class="btn sm primary" href="#line/${encodeURIComponent(L.key)}" aria-label="Practise ${esc(c.name)}">${I('play')}<span class="op-hide-xs">Practise</span></a>
  <button type="button" class="op-more" data-more="${esc(c.id)}" aria-label="More for ${esc(c.name)}">${I('ellipsis')}</button></div>`;
      }).join('')}
  <a class="uirow op-addrow" href="#add" id="opAdd">${I('plus')}<span class="uirow-t">Add your own line</span></a></div>`;
    }
    // courses by group
    OD.GROUPS.forEach(([g, title]) => {
      const cs = COURSES.filter((c) => c.group === g); if (!cs.length) return;
      h += `<h2 class="uilist-h" id="opG-${g}">${esc(title)}</h2><div class="uilist op-list" aria-labelledby="opG-${g}">${cs.map((c) => {
        const k = OC.counts(c.lines, srs, now);
        const sub = `${k.learned} of ${plural(k.total, 'line')} learned` + (k.due ? ` · <b class="op-duec">${k.due} due</b>` : k.seen ? '' : ' · new');
        return `<a class="uirow op-row" href="#c/${encodeURIComponent(c.id)}"><span class="op-sw ${c.color}" aria-hidden="true"></span><span class="uirow-t">${esc(c.name)}<span class="uirow-s">${sub}</span>${progressHtml(k)}</span><span class="op-chev" aria-hidden="true">${I('chevron-right')}</span></a>`;
      }).join('')}</div>`;
    });
    root.innerHTML = `<div class="op-home">${h}</div>`;
    root.querySelector('#opDue').onclick = () => go('due');
    root.querySelectorAll('[data-more]').forEach((b) => { b.onclick = () => customMenu(b.dataset.more, b); });
  }

  // custom line: Options sheet (Learn / Rename / Note / Delete)
  function customMenu(id, opener) {
    const c = custom.find((x) => x.id === id); if (!c || !TU) return;
    const L = OC.customLine(c);
    TU.sheet({ title: c.name, opener, html: TU.group('', [
      TU.row({ act: 'learn', icon: 'book-open', label: 'Step through the line', sub: c.sans.length + ' half-moves' }),
      TU.row({ act: 'edit', icon: 'pencil', label: 'Rename / edit note' }),
      TU.row({ act: 'del', icon: 'trash-2', label: 'Delete line' })]),
    on: { learn: () => go('learn/' + L.key), edit: () => editMeta(c, opener), del: () => confirmDelete(c, opener) } });
  }
  function editMeta(c, opener) {
    const html = `<form class="op-form" id="opMetaF"><label for="opMetaN">Name</label><input id="opMetaN" maxlength="60" value="${esc(c.name)}" autocomplete="off" required>
<label for="opMetaT">Note (optional)</label><textarea id="opMetaT" maxlength="300" rows="3">${esc(c.note || '')}</textarea>
<div class="btnrow"><button type="submit" class="btn primary">${I('save')} Save</button><button type="button" class="btn" data-tr-close>Cancel</button></div></form>`;
    const sh = TU.sheet({ title: 'Edit line', html, opener });
    const f = sh.el.querySelector('#opMetaF'), n = sh.el.querySelector('#opMetaN');
    n.focus(); n.select();
    f.onsubmit = (e) => {
      e.preventDefault();
      const list = loadCustom(), x = list.find((y) => y.id === c.id); if (!x) { TU.close(); return; }
      const r = OC.makeCustom(Object.assign({}, x, { name: n.value, note: sh.el.querySelector('#opMetaT').value }), Chess, PGN, x.t);
      if (r.line) { list[list.indexOf(x)] = r.line; saveCustom(list); }
      TU.close(); route();
    };
  }
  function confirmDelete(c, opener) {
    TU.result({ kind: 'bad', icon: 'trash-2', title: 'Delete this line?', sub: c.name, text: 'Its practice history is removed too. This cannot be undone.', opener,
      buttons: [{ act: 'del', label: 'Delete', icon: 'trash-2', primary: true, cls: 'danger' }, { act: 'keep', label: 'Keep it' }],
      on: { keep: () => {}, del: () => {
        saveCustom(loadCustom().filter((x) => x.id !== c.id));
        const srs = loadSrs(); delete srs['c:' + c.id]; setJSON(OC.SRS_KEY, srs);
        route();
      } } });
  }

  // ================================================================ COURSE
  function courseView(c) {
    view = 'course';
    const srs = loadSrs(), now = Date.now(), k = OC.counts(c.lines, srs, now);
    let h = head(c.name, '#', null, esc(c.blurb));
    h += `<div class="op-chead"><span class="op-sw ${c.color}" aria-hidden="true"></span><span>You play <b>${COLOR[c.color]}</b> · ${k.learned} of ${plural(k.total, 'line')} learned${k.due ? ' · ' + k.due + ' due' : ''}</span></div>${progressHtml(k)}
<div class="btnrow op-cbtns"><button type="button" class="btn primary" id="opPracAll">${I('play')} Practise all lines</button>${k.due ? `<button type="button" class="btn" id="opDueC">${I('repeat')} Review due (${k.due})</button>` : ''}</div>
<h2 class="uilist-h" id="opLinesH">Lines</h2><div class="uilist op-list" role="list" aria-labelledby="opLinesH">${c.lines.map((l) => {
      const r = srs[l.key], st = OC.learned(r) ? 'Learned' : r ? 'Practised' : '';
      const sub = [plural(Math.ceil(l.sans.length / 2), 'move'), st, dueIn(r, now)].filter(Boolean).join(' · ');
      return `<div class="uirow op-row" role="listitem"><span class="op-lic${OC.learned(r) ? ' on' : ''}" aria-hidden="true">${I(OC.learned(r) ? 'circle-check' : 'route')}</span><span class="uirow-t">${esc(l.name)}<span class="uirow-s">${esc(sub)}</span><span class="uirow-s op-mv">${esc(l.sans.slice(0, 6).map((s, i) => (i % 2 ? s : (i >> 1) + 1 + '.' + s)).join(' '))}…</span></span>
<a class="btn sm" href="#learn/${encodeURIComponent(l.key)}" aria-label="Learn ${esc(l.name)}">${I('book-open')}<span class="op-hide-xs">Learn</span></a><a class="btn sm primary" href="#line/${encodeURIComponent(l.key)}" aria-label="Practise ${esc(l.name)}">${I('play')}<span class="op-hide-xs">Practise</span></a></div>`;
    }).join('')}</div>`;
    root.innerHTML = `<div class="op-course">${h}</div>`;
    root.querySelector('#opPracAll').onclick = () => go('prac/' + c.id);
    const d = root.querySelector('#opDueC'); if (d) d.onclick = () => go('due/' + c.id);
  }

  // ================================================================ BOARD (shared by learn / practice / editor)
  const BD = { S: null, flip: false, sel: -1, focus: -1, last: null, arrows: [], good: -1, bad: -1, canMove: () => false, onMove: null };
  const dcol = (sq) => (BD.flip ? 7 - (sq & 7) : sq & 7), drow = (sq) => (BD.flip ? 7 - (sq >> 3) : sq >> 3);
  function boardHtml(label) { return `<div class="op-boardwrap"><div id="opBoard" class="op-board" role="grid" aria-label="${esc(label)}"></div><svg id="opArrows" class="op-arrows" viewBox="0 0 80 80" aria-hidden="true"></svg></div>`; }
  const targets = () => (BD.sel >= 0 && BD.canMove() ? Chess.legal(BD.S).filter((m) => m.from === BD.sel) : []);
  function draw() {
    const b = document.getElementById('opBoard'); if (!b) return;
    const st = BD.S, tg = new Set(targets().map((m) => m.to)), chk = Chess.inCheck(st) ? Chess.kingSq(st.board, st.turn) : -1, live = BD.canMove();
    if (BD.focus < 0) BD.focus = BD.flip ? 11 : 52;
    let h = '';
    for (let v = 0; v < 64; v++) {
      const sq = BD.flip ? 63 - v : v, r = sq >> 3, c = sq & 7, p = st.board[sq];
      const cls = ['op-sq', (r + c) % 2 ? 'd' : 'l'];
      if (BD.last && (sq === BD.last.from || sq === BD.last.to)) cls.push('last');
      if (sq === BD.sel) cls.push('sel');
      if (tg.has(sq)) cls.push(p ? 'can cap' : 'can');
      if (sq === chk) cls.push('chk');
      if (sq === BD.bad) cls.push('bad');
      if (sq === BD.good) cls.push('good');
      const rank = (v & 7) === 0 ? `<i class="op-co r">${8 - (sq >> 3)}</i>` : '';
      const file = (v >> 3) === 7 ? `<i class="op-co f">${'abcdefgh'[sq & 7]}</i>` : '';
      h += `<div class="${cls.join(' ')}" data-sq="${sq}" role="gridcell" tabindex="${live && sq === BD.focus ? 0 : -1}" aria-label="${sqName(sq)}${p ? ' ' + (p[0] === 'w' ? 'white ' : 'black ') + NAMES[p[1]] : ''}${sq === BD.sel ? ', selected' : ''}">${rank}${file}` +
        (p ? `<img src="pieces/${p[0] === 'w' ? 'white' : 'black'}_${NAMES[p[1]]}.png" alt="" draggable="false" style="height:${(HEIGHT[p[1]] / 400 * 88).toFixed(1)}%">` : '') + '</div>';
    }
    b.innerHTML = h;
    b.classList.toggle('live', live);
    const svg = document.getElementById('opArrows');
    if (svg) svg.innerHTML = (BD.arrows || []).map((a) => {
      const x1 = (dcol(a[0]) + .5) * 10, y1 = (drow(a[0]) + .5) * 10, x2 = (dcol(a[1]) + .5) * 10, y2 = (drow(a[1]) + .5) * 10;
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, hl = 3.4, ex = x2 - ux * hl, ey = y2 - uy * hl, px = -uy * 1.9, py = ux * 1.9;
      return `<g class="op-arrow"><line x1="${x1 + ux * 1.2}" y1="${y1 + uy * 1.2}" x2="${ex}" y2="${ey}" stroke-width="1.5" stroke-linecap="round"/><polygon points="${x2},${y2} ${ex + px},${ey + py} ${ex - px},${ey - py}"/></g>`;
    }).join('');
  }
  function slide(m) {
    const b = document.getElementById('opBoard'); if (!m || reduced() || !b || !b.clientWidth) return;
    const el = b.querySelector(`.op-sq[data-sq="${m.to}"] img`); if (!el || !el.animate) return;
    const q = b.clientWidth / 8, dx = (dcol(m.from) - dcol(m.to)) * q, dy = (drow(m.from) - drow(m.to)) * q;
    el.animate([{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }, { transform: 'translate(-50%,-50%)' }], { duration: 240, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  function shake() {
    const b = document.getElementById('opBoard'); if (!b || reduced()) return;
    b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
    if (navigator.vibrate) try { navigator.vibrate(50); } catch (e) { /* ignore */ }
  }
  function sqAt(x, y) {
    const b = document.getElementById('opBoard'); if (!b) return -1;
    const r = b.getBoundingClientRect(); if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return -1;
    const v = Math.floor((y - r.top) / (r.height / 8)) * 8 + Math.floor((x - r.left) / (r.width / 8));
    return BD.flip ? 63 - v : v;
  }
  const legalTo = (from, to) => Chess.legal(BD.S).filter((m) => m.from === from && m.to === to);
  function doMove(from, to, dragged) {
    const ms = legalTo(from, to); if (!ms.length) return;
    const m = ms.find((x) => !x.promo || x.promo === 'Q') || ms[0];
    BD.sel = -1;
    if (BD.onMove) BD.onMove(m, dragged);
  }
  const focusSq = (sq) => { const el = document.querySelector(`#opBoard .op-sq[data-sq="${sq}"]`); if (el) el.focus(); };
  function tapSquare(sq) {
    if (!BD.canMove()) return;
    const p = BD.S.board[sq]; BD.focus = sq;
    if (BD.sel >= 0 && BD.sel !== sq && legalTo(BD.sel, sq).length) { doMove(BD.sel, sq); if (BD.canMove()) focusSq(sq); return; }
    if (p && p[0] === BD.S.turn) { BD.sel = BD.sel === sq ? -1 : sq; if (BD.sel >= 0) sound('pick'); } else BD.sel = -1;
    draw(); focusSq(sq);
  }
  function bindBoard() {
    const b = document.getElementById('opBoard'); if (!b) return; let drag = null;
    b.addEventListener('pointerdown', (e) => {
      if (!BD.canMove() || (e.button != null && e.button > 0)) return;
      const sq = sqAt(e.clientX, e.clientY); if (sq < 0) return;
      const p = BD.S.board[sq];
      if (BD.sel >= 0 && BD.sel !== sq && legalTo(BD.sel, sq).length) { e.preventDefault(); doMove(BD.sel, sq); return; }
      if (p && p[0] === BD.S.turn) {
        e.preventDefault();
        const wasSel = BD.sel === sq; BD.sel = sq; BD.focus = sq; draw(); if (!wasSel) sound('pick');
        drag = { sq, x0: e.clientX, y0: e.clientY, moved: false, wasSel, img: b.querySelector(`.op-sq[data-sq="${sq}"] img`) };
        try { b.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      } else { BD.sel = -1; draw(); }
    });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; if (drag.img) drag.img.classList.add('drag'); }
      if (drag.moved && drag.img) drag.img.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    });
    const end = (e, cancel) => {
      if (!drag) return; const d = drag; drag = null;
      if (cancel) { draw(); return; }
      const to = sqAt(e.clientX, e.clientY);
      if (d.moved) { if (to >= 0 && to !== d.sq && legalTo(d.sq, to).length) doMove(d.sq, to, true); else draw(); }
      else if (d.wasSel) { BD.sel = -1; draw(); }
    };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
    b.addEventListener('keydown', (e) => {
      const el = e.target.closest && e.target.closest('.op-sq'); if (!el || !BD.canMove()) return;
      const cur = +el.dataset.sq;
      const D = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (D) {
        e.preventDefault(); e.stopPropagation();
        const c = Math.max(0, Math.min(7, dcol(cur) + D[0])), r = Math.max(0, Math.min(7, drow(cur) + D[1])), v = r * 8 + c, sq = BD.flip ? 63 - v : v;
        BD.focus = sq; b.querySelectorAll('.op-sq').forEach((x) => { x.tabIndex = +x.dataset.sq === sq ? 0 : -1; }); focusSq(sq);
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapSquare(cur); }
      else if (e.key === 'Escape') { BD.sel = -1; draw(); focusSq(cur); }
    });
  }
  function resetBoard(st, flip) { Object.assign(BD, { S: st, flip: !!flip, sel: -1, focus: -1, last: null, arrows: [], good: -1, bad: -1, canMove: () => false, onMove: null }); }
  const arrowOf = (st, san) => { try { const m = PGN.parseSAN(st, san); return m ? [m.from, m.to] : null; } catch (e) { return null; } };

  // run screen chrome (learn / practice / editor): top row, board, side panel; phone bar replaces the tab bar
  function runShell(o) {
    root.innerHTML = `<div class="op-run">
<div class="op-top"><a class="uihead-b op-back" href="${esc(o.back)}" aria-label="${esc(o.backLabel || 'Back')}">${I('arrow-left')}</a><div class="op-ttl"><b>${esc(o.title)}</b><span>${esc(o.sub || '')}</span></div>${o.prog != null ? `<span class="op-count" id="opCount"></span>` : ''}</div>
<div class="op-layout">${boardHtml(o.boardLabel)}<div class="op-side">${o.side}</div></div></div>`;
    setRun(true);
    if (TU && o.bar) bar = TU.bar({ id: 'opBar', label: o.barLabel || 'Trainer controls', cls: 'op-bar', items: o.bar });
    bindBoard();
  }
  const say = (t, k) => { const m = document.getElementById('opMsg'); if (!m) return; if (TU) TU.banner(m, k || 'info', t); else m.textContent = typeof t === 'object' ? '' : t; };
  function optionsSheet(opener, rows, on) {
    const R = TU.row;
    const html = () => TU.group('', rows.map(R).concat([R({ act: 'flip', icon: 'refresh-cw', label: 'Flip board' })])) +
      TU.group('Sound', [R({ act: 'sfx', id: 'opOptSfx', icon: 'volume-2', kind: 'switch', on: !(typeof window.getMuted === 'function' && window.getMuted()), label: 'Sound effects' })]);
    const sh = TU.sheet({ title: 'Options', html: html(), opener, keep: ['sfx', 'flip'], on: Object.assign({
      flip: () => { BD.flip = !BD.flip; draw(); },
      sfx: () => { if (typeof window.setMuted === 'function') window.setMuted(!(typeof window.getMuted === 'function' && window.getMuted())); sh.el.querySelector('.tr-sbody').innerHTML = html(); const f = document.getElementById('opOptSfx'); if (f) f.focus(); },
    }, on) });
  }
  const backOf = (l) => (l.course ? '#c/' + l.course : '#');

  // ================================================================ LEARN
  let LN = null; // { line, i }
  function learnView(l) {
    view = 'learn';
    LN = { line: l, i: 0 };
    resetBoard(Chess.newGame(), l.color === 'b');
    const c = l.course ? courseById(l.course) : null;
    runShell({ back: backOf(l), backLabel: c ? 'Back to ' + c.name : 'Back to Openings', title: l.name, sub: (c ? c.name + ' · ' : 'My repertoire · ') + 'Learn · you play ' + COLOR[l.color], boardLabel: 'Chess board, learn mode', prog: true,
      side: `<div id="opExp" class="op-exp" aria-live="polite"></div>
<div class="op-moves" id="opMoves" role="group" aria-label="Moves of the line">${l.sans.map((s, i) => `<button type="button" class="op-mvb${OC.sideOf(i) === l.color ? ' mine' : ''}" data-i="${i + 1}">${esc(mvLabel(i, s))}</button>`).join('')}</div>
<p class="op-keys sub">Tip: use the ← and → keys to step through the line.</p>
<div class="btnrow op-acts"><button type="button" class="btn" id="opPrev" aria-label="Previous move">${I('chevron-left')} Back</button><button type="button" class="btn" id="opNext" aria-label="Next move">Forward ${I('chevron-right')}</button><a class="btn primary" id="opPrac" href="#line/${encodeURIComponent(l.key)}">${I('play')} Practise this line</a></div>`,
      bar: [{ id: 'opOpt', icon: 'list', label: 'Options', onClick: (b) => optionsSheet(b, [{ act: 'start', icon: 'skip-back', label: 'Back to the start' }, { act: 'back', icon: 'arrow-left', label: 'Leave', href: backOf(l) }], { start: () => learnGo(0) }) },
        { id: 'opBPrac', icon: 'play', label: 'Practise', main: true, onClick: () => go('line/' + l.key) },
        { id: 'opBPrev', icon: 'chevron-left', label: 'Back', onClick: () => learnGo(LN.i - 1) },
        { id: 'opBNext', icon: 'chevron-right', label: 'Forward', onClick: () => learnGo(LN.i + 1) }] });
    root.querySelector('#opPrev').onclick = () => learnGo(LN.i - 1);
    root.querySelector('#opNext').onclick = () => learnGo(LN.i + 1);
    root.querySelector('#opMoves').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) learnGo(+b.dataset.i); };
    learnGo(0);
  }
  function learnGo(i) {
    const l = LN.line; i = Math.max(0, Math.min(l.sans.length, i));
    const fwd = i === LN.i + 1;
    let st = Chess.newGame(), last = null;
    for (let k = 0; k < i; k++) { const m = PGN.parseSAN(st, l.sans[k]); last = m; st = Chess.apply(st, m); }
    LN.i = i; BD.S = st; BD.last = last;
    BD.arrows = i < l.sans.length && OC.sideOf(i) === l.color ? [arrowOf(st, l.sans[i])].filter(Boolean) : [];
    draw(); if (fwd && last) { slide(last); sound(Chess.inCheck(st) ? 'check' : 'move'); }
    const exp = document.getElementById('opExp');
    if (exp) {
      let h;
      if (!i) {
        const c = l.course && courseById(l.course);
        h = `<p class="op-exp-k">Start position</p><p class="op-exp-t">${esc(c ? c.blurb : (l.note || 'Your own line.'))}</p><p class="op-exp-s">You play ${COLOR[l.color]}. ${OC.sideOf(0) === l.color ? 'Your first move is shown by the arrow.' : 'White moves first.'} Press Forward to start.</p>`;
      } else {
        const k = i - 1, mine = OC.sideOf(k) === l.color, why = l.why && l.why[k];
        h = `<p class="op-exp-k${mine ? ' mine' : ''}">${mine ? 'Your move' : COLOR[OC.sideOf(k)] + ' plays'} <b>${esc(mvLabel(k, l.sans[k]))}</b></p>` +
          (mine ? `<p class="op-exp-t">${esc(why || (l.custom ? (l.note || 'Your own line: remember this move.') : ''))}</p>` : `<p class="op-exp-t">${i < l.sans.length ? 'Now it is your turn: the arrow shows your answer.' : 'That is the end of the line.'}</p>`);
        if (i === l.sans.length) h += `<p class="op-exp-s">${I('circle-check')} End of the line. Ready to play it from memory?</p>`;
      }
      exp.innerHTML = h;
    }
    root.querySelectorAll('.op-mvb').forEach((b) => { const on = +b.dataset.i === i; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    const cur = root.querySelector('.op-mvb.on'); if (cur && cur.scrollIntoView && cur.parentElement.scrollWidth > cur.parentElement.clientWidth) try { cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* ignore */ }
    const cnt = document.getElementById('opCount'); if (cnt) cnt.textContent = i + ' / ' + l.sans.length;
    const p = document.getElementById('opPrev'), n = document.getElementById('opNext');
    if (p) p.disabled = i === 0; if (n) n.disabled = i === l.sans.length;
    if (bar) { bar.set('opBPrev', { disabled: i === 0 }); bar.set('opBNext', { disabled: i === l.sans.length }); }
  }
  document.addEventListener('keydown', (e) => {
    if (view !== 'learn' || !LN || (TU && TU.isOpen()) || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); learnGo(LN.i + d); }
    else if (e.key === 'Home') { e.preventDefault(); learnGo(0); }
    else if (e.key === 'End') { e.preventDefault(); learnGo(LN.line.sans.length); }
  });

  // ================================================================ PRACTICE
  let PR = null; // { run, lines, opts, queue, qi }
  function startDue(course) {
    const srs = loadSrs(), lines = course ? course.lines : allLines();
    const q = OC.dueLines(lines, srs, Date.now());
    if (!q.length) { go(course ? 'c/' + course.id : ''); return; }
    startPractice([q[0]], { queue: q.map((l) => l.key), qi: 0, course: course || null, due: true });
  }
  function startPractice(lines, opts) {
    view = 'practice';
    const run = OC.start(lines, opts); if (!run) { homeView(); return; }
    PR = { run, lines, opts: opts || {} };
    resetBoard(Chess.newGame(), run.color === 'b');
    const one = lines.length === 1 ? lines[0] : null, c = opts.course || (one && one.course ? courseById(one.course) : null);
    const title = one ? one.name : c.name;
    const sub = (opts.due ? 'Review ' + (opts.qi + 1) + ' of ' + opts.queue.length : one ? (c ? c.name : 'My repertoire') : plural(lines.length, 'line')) + ' · you play ' + COLOR[run.color];
    const back = opts.due ? (c ? '#c/' + c.id : '#') : one ? backOf(one) : '#c/' + c.id;
    runShell({ back, title, sub, boardLabel: 'Chess board, you play ' + COLOR[run.color], prog: true,
      side: `<p id="opMsg" class="op-msg uibanner info" role="status" aria-live="polite"></p><div id="opExp" class="op-exp"></div>
<div class="op-score" aria-live="off"><span><b id="opRight">0</b> correct</span><span><b id="opMiss">0</b> missed</span></div>
<div class="btnrow op-acts"><button type="button" class="btn" id="opHint">${I('lightbulb')} Show move</button><button type="button" class="btn" id="opRestart">${I('rotate-ccw')} Restart</button>${one ? `<a class="btn" href="#learn/${encodeURIComponent(one.key)}">${I('book-open')} Learn</a>` : ''}</div>`,
      bar: [{ id: 'opOpt', icon: 'list', label: 'Options', onClick: (b) => optionsSheet(b, [{ act: 'back', icon: 'arrow-left', label: 'Leave practice', href: back }], {}) },
        { id: 'opBHint', icon: 'lightbulb', label: 'Hint', main: true, onClick: hint },
        { id: 'opBRestart', icon: 'rotate-ccw', label: 'Restart', onClick: restart },
        { id: 'opBLearn', icon: 'book-open', label: 'Learn', onClick: () => go('learn/' + (PR.run.cands.length ? OC.line(PR.run) : lines[0]).key) }] });
    root.querySelector('#opHint').onclick = hint;
    root.querySelector('#opRestart').onclick = restart;
    BD.canMove = () => !!PR && PR.run && OC.isYourTurn(PR.run) && !OC.done(PR.run);
    BD.onMove = userMove;
    draw(); paintScore();
    if (OC.isYourTurn(run)) say('Your move. Play the first move of the line as ' + COLOR[run.color] + '.');
    else { say('White starts. Watch, then answer.'); timer = setTimeout(oppMove, 600); }
  }
  function restart() { if (!PR) return; clearTimer(); if (TU) TU.close(); startPractice(PR.lines, PR.opts); }
  function paintScore() {
    const r = PR.run, a = document.getElementById('opRight'), b = document.getElementById('opMiss'), c = document.getElementById('opCount');
    if (a) a.textContent = r.correct; if (b) b.textContent = r.misses;
    const total = Math.max(...r.cands.map((i) => r.lines[i].sans.length));
    if (c) c.textContent = r.ply + ' / ' + total;
    const can = BD.canMove();
    const h = document.getElementById('opHint'); if (h) h.disabled = !can;
    if (bar) bar.set('opBHint', { disabled: !can });
  }
  function why() { const l = OC.line(PR.run), k = PR.run.ply - 1; return l && l.why ? l.why[k] || '' : ''; }
  function userMove(m, dragged) {
    const run = PR.run, st = BD.S, san = PGN.sanFull(m, st), r = OC.play(run, san);
    if (r.ignored) return;
    if (r.ok) {
      const capd = !!st.board[m.to] || m.flag === 'ep';
      BD.S = Chess.apply(st, m); BD.last = m; BD.arrows = []; BD.bad = -1; BD.good = m.to;
      draw(); if (!dragged) slide(m); sound(capd ? 'capture' : 'move');
      const w = why(), l = OC.line(run);
      const exp = document.getElementById('opExp');
      if (exp) exp.innerHTML = w ? `<p class="op-exp-k mine">${esc(mvLabel(run.ply - 1, run.sans[run.ply - 1]))}</p><p class="op-exp-t">${esc(w)}</p>` : (l && l.custom && l.note ? `<p class="op-exp-t">${esc(l.note)}</p>` : '');
      say((run.missed.includes(run.ply - 1) ? 'That\'s it: ' : 'Correct: ') + run.sans[run.ply - 1], 'ok');
      paintScore();
      if (OC.done(run)) { timer = setTimeout(finish, reduced() ? 200 : 700); return; }
      timer = setTimeout(oppMove, reduced() ? 250 : 650);
    } else {
      BD.bad = m.to; BD.sel = -1;
      if (r.reveal) BD.arrows = [arrowOf(st, r.expect[0])].filter(Boolean);
      draw(); shake(); sound('lose');
      say(r.reveal ? { html: `Not in this line. The move is <b>${esc(r.expect[0])}</b>: play the arrow.` } : `Not in this line: ${san} is not the move here. Try again.`, 'bad');
      paintScore();
    }
  }
  function hint() {
    if (!PR || !BD.canMove()) return;
    const ex = OC.reveal(PR.run); if (!ex.length) return;
    BD.arrows = [arrowOf(BD.S, ex[0])].filter(Boolean); draw();
    say({ html: `The move is <b>${esc(ex[0])}</b> (counted as missed). Play it on the board.` }, 'info');
    paintScore();
  }
  function oppMove() {
    timer = 0;
    if (!PR || view !== 'practice') return;
    const run = PR.run, san = OC.reply(run); if (!san) return;
    const m = PGN.parseSAN(BD.S, san), capd = !!BD.S.board[m.to] || m.flag === 'ep';
    BD.S = Chess.apply(BD.S, m); BD.last = m; BD.good = -1; BD.bad = -1; BD.arrows = []; BD.sel = -1;
    draw(); slide(m); sound(capd ? 'capture' : 'move');
    paintScore();
    if (OC.done(run)) { say(COLOR[OC.sideOf(run.ply - 1)] + ' played ' + san + '. End of the line.'); timer = setTimeout(finish, 600); return; }
    say(COLOR[OC.sideOf(run.ply - 1)] + ' played ' + san + '. Your move.');
    const sq = document.querySelector('#opBoard .op-sq[tabindex="0"]'); if (sq && document.activeElement && document.activeElement.closest && document.activeElement.closest('#opBoard')) sq.focus();
  }
  function finish() {
    timer = 0;
    if (!PR || view !== 'practice') return;
    const s = OC.summary(PR.run), srs = loadSrs(), rec = OC.grade(srs[s.line.key], s.perfect, Date.now());
    srs[s.line.key] = rec; setJSON(OC.SRS_KEY, OC.prune(srs, allLines()));
    try { window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind: 'puzzle' } })); } catch (e) { /* ignore */ }
    if (s.perfect) setTimeout(() => sound('win'), 150);
    say(s.perfect ? 'Line complete, no mistakes!' : 'Line complete.', s.perfect ? 'ok' : 'info');
    paintScore();
    const o = PR.opts, more = o.due && o.qi + 1 < o.queue.length;
    const stats = `<div class="op-res"><div><b>${s.correct}</b><span>correct</span></div><div class="miss"><b>${s.missed}</b><span>missed</span></div><div><b>${rec.days}</b><span>${rec.days === 1 ? 'day' : 'days'} to next review</span></div></div>`;
    const nextDue = () => { const q = o.queue.map(lineByKey).filter(Boolean); const n = q[o.qi + 1]; if (n) startPractice([n], Object.assign({}, o, { qi: o.qi + 1 })); };
    if (!TU) return;
    TU.result({ kind: s.perfect ? 'ok' : 'info', icon: s.perfect ? 'trophy' : 'check', title: s.perfect ? 'Perfect run' : 'Line complete', sub: s.line.name,
      html: stats, text: s.perfect ? 'Every move from memory. The next review is pushed further out.' : 'Some moves were missed, so this line comes back tomorrow.',
      opener: document.getElementById('opBRestart') || document.getElementById('opRestart'),
      buttons: [more ? { act: 'next', label: 'Next due line', icon: 'arrow-right', primary: true } : { act: 'again', label: 'Practise again', icon: 'repeat', primary: true },
        more ? { act: 'again', label: 'Practise again', icon: 'repeat' } : null,
        { act: 'learn', label: 'Learn this line', icon: 'book-open' },
        { act: 'leave', label: 'Done', icon: 'check' }].filter(Boolean),
      on: { next: nextDue, again: () => startPractice(PR.lines, PR.opts), learn: () => go('learn/' + s.line.key), leave: () => { location.hash = (o.course ? 'c/' + o.course.id : s.line.course ? 'c/' + s.line.course : ''); } } });
  }

  // ================================================================ EDITOR (add your own line)
  let ED = null; // { color, sans, moves }
  const MAX_PLIES = 40;
  function editorView() {
    view = 'editor';
    ED = { color: 'w', sans: [], moves: [] };
    resetBoard(Chess.newGame(), false);
    runShell({ back: '#', backLabel: 'Back to Openings', title: 'Add your own line', sub: 'Play the moves for both sides', boardLabel: 'Chess board, play moves for both sides',
      side: `<div class="op-seg" role="radiogroup" aria-label="Your colour">${['w', 'b'].map((c) => `<button type="button" class="uirow op-colr" role="radio" data-c="${c}" aria-checked="${c === 'w'}"><span class="uiradio" aria-hidden="true"></span><span class="op-sw ${c}" aria-hidden="true"></span><span class="uirow-t">I play ${COLOR[c]}</span></button>`).join('')}</div>
<p id="opMsg" class="op-msg uibanner info" role="status" aria-live="polite"></p>
<div class="op-moves op-edmoves" id="opEdMoves" aria-label="Moves so far"></div>
<div class="btnrow op-edbtns"><button type="button" class="btn" id="opUndo">${I('undo-2')} Undo</button><button type="button" class="btn" id="opClear">${I('trash-2')} Clear</button></div>
<form class="op-form" id="opEdF" novalidate><label for="opEdN">Name</label><input id="opEdN" maxlength="60" autocomplete="off" placeholder="Name of the line">
<label for="opEdT">Note (optional)</label><textarea id="opEdT" maxlength="300" rows="2" placeholder="A reminder of the idea"></textarea>
<div class="btnrow"><button type="submit" class="btn primary" id="opSave">${I('save')} Save line</button><a class="btn" href="#">Cancel</a></div></form>`,
      barLabel: 'Line editor controls',
      bar: [{ id: 'opBUndo', icon: 'undo-2', label: 'Undo', onClick: edUndo },
        { id: 'opBSave', icon: 'save', label: 'Save', main: true, onClick: edSave },
        { id: 'opBFlip', icon: 'refresh-cw', label: 'Flip', onClick: () => { BD.flip = !BD.flip; draw(); } },
        { id: 'opBClear', icon: 'trash-2', label: 'Clear', onClick: edClear }] });
    BD.canMove = () => !!ED && ED.sans.length < MAX_PLIES && Chess.status(BD.S) !== 'checkmate' && Chess.status(BD.S) !== 'stalemate';
    BD.onMove = (m, dragged) => {
      const san = PGN.sanFull(m, BD.S), capd = !!BD.S.board[m.to] || m.flag === 'ep';
      ED.sans.push(san); ED.moves.push(m);
      BD.S = Chess.apply(BD.S, m); BD.last = m; draw(); if (!dragged) slide(m); sound(capd ? 'capture' : 'move');
      edPaint();
    };
    root.querySelectorAll('.op-colr').forEach((b) => { b.onclick = () => { ED.color = b.dataset.c; BD.flip = ED.color === 'b'; root.querySelectorAll('.op-colr').forEach((x) => x.setAttribute('aria-checked', String(x === b))); draw(); edPaint(); }; });
    root.querySelector('#opUndo').onclick = edUndo;
    root.querySelector('#opClear').onclick = edClear;
    root.querySelector('#opEdF').onsubmit = (e) => { e.preventDefault(); edSave(); };
    draw(); edPaint();
  }
  function edReplay() { let st = Chess.newGame(), last = null; ED.moves.forEach((m) => { st = Chess.apply(st, m); last = m; }); BD.S = st; BD.last = last; BD.sel = -1; draw(); edPaint(); }
  function edUndo() { if (!ED || !ED.sans.length) return; ED.sans.pop(); ED.moves.pop(); edReplay(); }
  function edClear() { if (!ED || !ED.sans.length) return; ED.sans = []; ED.moves = []; edReplay(); }
  function edPaint() {
    const list = document.getElementById('opEdMoves'), name = openingName(ED.sans);
    if (list) list.innerHTML = ED.sans.length ? ED.sans.map((s, i) => `<span class="op-mvb${OC.sideOf(i) === ED.color ? ' mine' : ''}">${esc(mvLabel(i, s))}</span>`).join('') : `<span class="sub">No moves yet.</span>`;
    const n = document.getElementById('opEdN'); if (n) n.placeholder = name || 'Name of the line';
    const mine = ED.sans.filter((_, i) => OC.sideOf(i) === ED.color).length;
    say(ED.sans.length ? { html: `${name ? 'Opening: <b>' + esc(name) + '</b>. ' : ''}${plural(mine, 'move')} for you so far. ${ED.sans.length >= MAX_PLIES ? 'That is the maximum length.' : 'Keep playing, or save.'}` }
      : `Play the moves on the board for both sides. You play ${COLOR[ED.color]}: those are the moves you will practise.`, 'info');
    const u = document.getElementById('opUndo'), c = document.getElementById('opClear');
    if (u) u.disabled = !ED.sans.length; if (c) c.disabled = !ED.sans.length;
    if (bar) { bar.set('opBUndo', { disabled: !ED.sans.length }); bar.set('opBClear', { disabled: !ED.sans.length }); }
  }
  function edSave() {
    if (!ED) return;
    const n = document.getElementById('opEdN'), t = document.getElementById('opEdT');
    const r = OC.makeCustom({ name: (n && n.value.trim()) || openingName(ED.sans) || 'My line', color: ED.color, sans: ED.sans, note: t ? t.value : '' }, Chess, PGN, Date.now());
    if (r.error) { say(r.error, 'bad'); shake(); return; }
    const list = loadCustom(); list.unshift(r.line); saveCustom(list);
    if (window.Shell && Shell.toast) try { Shell.toast('Line saved'); } catch (e) { /* ignore */ }
    location.hash = '';
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('storage', (e) => { if (e.key && (e.key === OC.SRS_KEY || e.key === OC.CUSTOM_KEY) && (view === 'home' || view === 'course')) route(); });
  route();
  document.documentElement.dataset.ready = 'openings';
})();
