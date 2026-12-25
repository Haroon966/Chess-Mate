// clock-ui.js: the shared "Time controls" screens: the list (custom times + presets, radio rows, edit mode, big Start button),
// the "New custom time" editor (name, advanced mode, per-player tabs, stages) and a confirm dialog. Used by the chess clock page
// (clock-page.js) and Play -> Friend (friend-page.js); both read and write the same saved list in localStorage 'chessClockV2'
// (ClockCore.normSettings), each remembering its own selection (S.sel / S.selFriend).
(function (root) {
  'use strict';
  const C = root.ClockCore, KEY = 'chessClockV2';
  const I = (n, c) => (root.Icon ? root.Icon(n, c) : '');
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (t) => (root.Shell && root.Shell.toast ? root.Shell.toast(t) : 0);
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const toggle = (id, label, on, sub, dis) => `<label class="cktog${dis ? ' dis' : ''}"><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" role="switch" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}><i aria-hidden="true"></i></label>`;
  // header: optional back button (data-act=<back>), title, extra buttons
  const head = (title, back, extra) => `<header class="ckhead">${back ? `<button type="button" class="ckib" data-act="${back}" aria-label="Back">${I('arrow-left')}</button>` : ''}<h1${back ? '' : ' class="nb"'}>${esc(title)}</h1>${extra || ''}</header>`;

  function load() {
    const d = root.Store.getJSON(KEY, null);
    const S = d ? C.normSettings(d) : C.migrate(root.Store.getJSON('chessClockCfg', null), root.Store.getJSON('chessClockPresets', null));
    root.Store.setJSON(KEY, S); return S;
  }

  // opts: { root, selKey: 'sel' | 'selFriend', title, back (data-act of the list back button, or ''), listExtra () => html (extra header buttons),
  //   noClock (offer "No clock" at the top), above () => html (shown above the list), startLabel, onStart(item|null),
  //   onAction(button) -> true when handled, onChange(target) -> true when handled, views: { name: render() } for extra screens,
  //   onShow(view) }
  function mount(o) {
    const el = o.root, selKey = o.selKey || 'sel';
    let S = load(), view = 'list', editMode = false, draft = null, draftP = 0;
    const save = () => root.Store.setJSON(KEY, S);
    const selId = () => S[selKey];
    const selected = () => (selId() === 'none' ? null : C.find(S, selId()) || C.visiblePresets(S)[0] || C.PRESETS[5]);
    const pick = () => { try { if (root.sfx && S.sound) root.sfx('pick'); } catch (e) {} };

    function renderList() {
      const cur = selId();
      const radio = (id, label, sub) => `<label><input type="radio" name="cktc" value="${esc(id)}"${id === cur ? ' checked' : ''}><span class="cklab"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span><i class="ckradio" aria-hidden="true"></i></label>`;
      const row = (c, custom) => `<li class="ckrow${c.id === cur ? ' on' : ''}">${radio(c.id, esc(c.name), custom ? esc(C.describe(c)) : '')}` +
        (editMode ? `${custom ? `<button type="button" class="ckib sm" data-edit="${esc(c.id)}" aria-label="Edit ${esc(c.name)}">${I('pencil')}</button>` : ''}<button type="button" class="ckib sm del" data-del="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">${I('trash-2')}</button>` : '') + '</li>';
      const pre = C.visiblePresets(S);
      el.innerHTML = `<div class="ckscreen" id="cklist">${head(o.title || 'Time controls', o.back, `<button type="button" class="ckib${editMode ? ' on' : ''}" id="ckeditm" aria-pressed="${editMode}" aria-label="Edit list">${I(editMode ? 'check' : 'pencil')}</button>${o.listExtra ? o.listExtra() : ''}`)}
${o.above ? o.above() : ''}<button type="button" class="ckpill" id="cknew">${I('plus')} New custom time</button>
${o.noClock ? `<ul class="cklist ckone" role="radiogroup" aria-label="No clock"><li class="ckrow${cur === 'none' ? ' on' : ''}">${radio('none', 'No clock', 'Untimed game')}</li></ul>` : ''}
${S.custom.length ? `<h2 class="ckh2">Custom</h2><ul class="cklist" role="radiogroup" aria-label="Custom time controls">${S.custom.map((c) => row(c, true)).join('')}</ul>` : ''}
<h2 class="ckh2">Presets</h2>${pre.length ? `<ul class="cklist" role="radiogroup" aria-label="Preset time controls">${pre.map((c) => row(c, false)).join('')}</ul>` : '<p class="ckempty">All presets are hidden. Restore them in the clock settings (Play → Clock).</p>'}
<div class="ckfoot"><button type="button" class="ckgo" id="ckstart">${o.startLabel === 'Done' ? '' : I('play') + ' '}${esc(o.startLabel || 'Start')}</button></div></div>`;
    }

    function stageHtml(st, i, n) {
      const h = Math.floor(st.t / 3600), m = Math.floor(st.t % 3600 / 60), s = st.t % 60;
      const num = (f, v, max, lab) => `<label class="cknum"><input type="number" inputmode="numeric" min="0" max="${max}" data-f="${f}" value="${v}" aria-label="${lab}"><span>${lab}</span></label>`;
      return `<div class="ckstage" data-i="${i}">${n > 1 || draft.adv ? `<div class="ckstagehd"><b>Stage ${i + 1}</b>${n > 1 ? `<button type="button" class="ckib sm" data-rm="${i}" aria-label="Remove stage ${i + 1}">${I('x')}</button>` : ''}</div>` : ''}
<div class="ckfield"><span class="cklbl">Time</span><div class="cktime">${num('h', h, 99, 'hours')}${num('m', m, 59, 'minutes')}${num('s', s, 59, 'seconds')}</div></div>
${draft.adv ? `<div class="ckfield"><span class="cklbl">Moves</span><input type="number" inputmode="numeric" min="1" max="999" data-f="mv" value="${st.m || ''}" placeholder="Rest of the game" aria-label="Moves in stage ${i + 1} (blank for the rest of the game)"></div>` : ''}
<div class="ckfield"><span class="cklbl">Increment</span><select data-f="mode" aria-label="Increment type">${C.MODES.map((x) => `<option value="${x[0]}"${x[0] === st.mode ? ' selected' : ''}>${x[1]}</option>`).join('')}</select></div>
${st.mode !== 'none' ? `<div class="ckfield"><span class="cklbl">${st.mode === 'fischer' ? 'Seconds added' : 'Delay (sec)'}</span><input type="number" inputmode="numeric" min="0" max="3600" data-f="a" value="${st.a}" aria-label="Increment seconds"></div>` : ''}</div>`;
    }
    function renderEdit() {
      const p = edP(), list = draft.adv ? draft.p[p] : [draft.p[0][0]];
      el.innerHTML = `<div class="ckscreen" id="ckedit">${head(draft.id ? 'Edit time' : 'New custom time', 'list')}
<div class="ckfield"><span class="cklbl">Name</span><input type="text" id="ckname" maxlength="40" value="${esc(draft.name)}" placeholder="${esc(C.autoName({ p: [list] }))}" aria-label="Name"></div>
${toggle('ckadv', 'Advanced mode', draft.adv, 'Stages and different times per player')}
${draft.adv ? toggle('cksame', 'Same for both players', draft.same) : ''}
${draft.adv && !draft.same ? `<div class="cktabs" role="tablist"><button type="button" role="tab" data-tab="0" aria-selected="${p === 0}">Player one${o.playerHint ? ` <small>${o.playerHint[0]}</small>` : ''}</button><button type="button" role="tab" data-tab="1" aria-selected="${p === 1}">Player two${o.playerHint ? ` <small>${o.playerHint[1]}</small>` : ''}</button></div>` : ''}
${draft.adv ? '<h2 class="ckh2">Stages</h2>' : ''}<div id="ckstages">${list.map((st, i) => stageHtml(st, i, list.length)).join('')}</div>
${draft.adv ? `<button type="button" class="ckpill" id="ckaddst">${I('plus')} Add stage</button><p class="ckhint">When a player completes a stage's moves, the next stage's time is added to their clock. Leave moves blank on the last stage for the rest of the game.</p>` : ''}
<div class="ckfoot"><button type="button" class="ckgo" id="cksave">${I('check')} Save</button></div></div>`;
    }

    let first = true; // on page load the browser owns the focus
    function show(v) {
      view = v;
      if (o.onShow && o.onShow(v) === false) return; // the caller took over (e.g. the full-screen clock)
      if (v === 'list') renderList(); else if (v === 'edit') renderEdit(); else if (o.views && o.views[v]) o.views[v]();
      scrollTo(0, 0);
      const pick = v === 'list' && $('.cklist input:checked', el), foot = $('.ckfoot', el), li = pick && pick.closest('li'); // the chosen time must not hide behind the Start button
      const under = li && foot ? li.getBoundingClientRect().bottom - foot.getBoundingClientRect().top : 0; if (under > 0) scrollTo(0, under + 8);
      const h = first ? null : $('.ckhead h1', el); first = false; if (h) { h.tabIndex = -1; try { h.focus({ preventScroll: true }); } catch (e) {} }
    }

    el.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (o.onAction && o.onAction(t)) return;
      if (t.dataset.act === 'list') show('list');
      else if (t.id === 'ckeditm') { editMode = !editMode; renderList(); $('#ckeditm').focus(); }
      else if (t.id === 'cknew') { const b = C.clone(selected() || C.PRESETS[5]); draft = { name: '', same: true, adv: false, p: [b.p[0], b.p[1]] }; draftP = 0; show('edit'); }
      else if (t.dataset.edit) { const c = S.custom.find((x) => x.id === t.dataset.edit); if (c) { draft = C.clone(c); draft.adv = c.p[0].length > 1 || c.p[1].length > 1 || !c.same; draftP = 0; show('edit'); } }
      else if (t.dataset.del) {
        const id = t.dataset.del, c = C.find(S, id);
        ask(`Delete “${c ? c.name : ''}”?`, 'Delete', () => {
          if (S.custom.some((x) => x.id === id)) S.custom = S.custom.filter((x) => x.id !== id); else S.hidden.push(id);
          S = C.normSettings(S); save(); renderList();
        });
      }
      else if (t.id === 'ckstart') { if (o.onStart) o.onStart(selected()); }
      else if (t.dataset.tab) { draftP = +t.dataset.tab; renderEdit(); $(`[data-tab="${draftP}"]`).focus(); }
      else if (t.id === 'ckaddst') { const l = draft.p[edP()], lastSt = l[l.length - 1]; if (!lastSt.m) lastSt.m = 40; l.push({ t: 1800, m: 0, mode: lastSt.mode, a: lastSt.a }); renderEdit(); }
      else if (t.dataset.rm) { draft.p[edP()].splice(+t.dataset.rm, 1); renderEdit(); }
      else if (t.id === 'cksave') saveDraft();
    });
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (o.onChange && o.onChange(t)) return;
      if (t.name === 'cktc') { S[selKey] = t.value; save(); $$('.ckrow', el).forEach((r) => r.classList.toggle('on', !!$('input:checked', r))); pick(); }
      else if (t.id === 'ckadv') { draft.adv = t.checked; if (!draft.adv) draftP = 0; renderEdit(); $('#ckadv').focus(); }
      else if (t.id === 'cksame') { draft.same = t.checked; if (!draft.same) draft.p[1] = C.clone(draft.p[0]); draftP = 0; renderEdit(); $('#cksame').focus(); }
      else if (t.dataset.f === 'mode') { const st = stageOfInput(t); st.mode = t.value; if (t.value !== 'none' && !st.a) st.a = t.value === 'fischer' ? 2 : 5; renderEdit(); }
    });
    el.addEventListener('input', (e) => {
      const t = e.target, f = t.dataset.f;
      if (!draft) return;
      if (t.id === 'ckname') { draft.name = t.value; return; }
      if (!f || f === 'mode') return;
      const st = stageOfInput(t), v = Math.max(0, Math.floor(+t.value || 0));
      if (f === 'h' || f === 'm' || f === 's') {
        const box = t.closest('.cktime'), g = (k) => Math.max(0, Math.floor(+$(`[data-f="${k}"]`, box).value || 0));
        st.t = Math.min(99, g('h')) * 3600 + Math.min(59, g('m')) * 60 + Math.min(59, g('s'));
      } else if (f === 'mv') st.m = Math.min(999, v);
      else if (f === 'a') st.a = Math.min(3600, v);
    });
    const edP = () => (draft.adv && !draft.same ? draftP : 0);
    const stageOfInput = (t) => draft.p[edP()][draft.adv ? +t.closest('.ckstage').dataset.i : 0];
    function saveDraft() {
      const cut = (l) => { const i = l.findIndex((s) => !s.m); return i >= 0 ? l.slice(0, i + 1) : l; }; // a stage with no move count lasts the rest of the game
      let p0 = draft.adv ? cut(draft.p[0]) : [draft.p[0][0]];
      let p1 = draft.adv && !draft.same ? cut(draft.p[1]) : p0;
      if (!p0[0].t || !p1[0].t) { toast('Set a time for the first stage'); return; }
      if (!draft.adv) { p0 = [Object.assign({}, p0[0], { m: 0 })]; p1 = p0; }
      const c = C.normCfg({ name: draft.name, same: !draft.adv || draft.same, p: [p0, p1] });
      c.id = draft.id || 'c' + Date.now().toString(36);
      const i = S.custom.findIndex((x) => x.id === c.id);
      if (i >= 0) S.custom[i] = c; else S.custom.unshift(c);
      S[selKey] = c.id; save(); editMode = false; draft = null; toast('Saved'); show('list');
    }

    // ---- confirm dialog (in-page; also shown over the full-screen clock)
    let dlg = document.getElementById('ckdlg');
    if (!dlg) {
      dlg = document.createElement('div');
      dlg.id = 'ckdlg'; dlg.hidden = true; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'ckdlgt');
      dlg.innerHTML = '<div class="ckdlgbox"><p id="ckdlgt"></p><div class="ckdlgbtns"><button type="button" class="ckout" data-no>Cancel</button><button type="button" class="ckgo" data-yes></button></div></div>';
      document.body.appendChild(dlg);
    }
    let dlgYes = null, dlgFocus = null;
    function ask(msg, yes, cb) { dlgFocus = document.activeElement; $('#ckdlgt').textContent = msg; $('[data-yes]', dlg).textContent = yes; dlgYes = cb; dlg.hidden = false; $('[data-no]', dlg).focus(); }
    const closeDlg = () => { dlg.hidden = true; dlgYes = null; if (dlgFocus && dlgFocus.focus && document.contains(dlgFocus)) dlgFocus.focus(); };
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-yes]')) { const cb = dlgYes; closeDlg(); if (cb) cb(); }
      else if (e.target.closest('[data-no]') || e.target === dlg) closeDlg();
    });
    document.addEventListener('keydown', (e) => { if (!dlg.hidden && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeDlg(); } }, true);

    return { get S() { return S; }, save, show, ask, selected, renderList, dialogOpen: () => !dlg.hidden, view: () => view };
  }

  root.ClockUI = { mount, I, esc, toast, toggle, head, $, $$ };
})(window);
