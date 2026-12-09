// trainer-ui.js: the shared look of the three trainers (Puzzles, My Mistakes, Lessons). UMD, global TrainerUI, no dependencies
// (uses the global Icon() from icons.js when it is loaded). Styles: ui-kit.css (.bbar, .uibanner, .uisheet, .uilist/.uirow) +
// trainer-ui.css (scrim, result card, option rows). Every dynamic string is escaped unless it is passed as {html: '...'}.
//   TrainerUI.banner(el, kind, content)   status banner: kind 'ok' | 'bad' | 'info'; content = text (escaped) or {html}
//   TrainerUI.resultHtml(spec) -> string   result card markup (Solved / Try again / Next + explanation text)
//   TrainerUI.result(spec) -> {el, close}  the same card as a modal bottom sheet (centred card on desktop)
//   TrainerUI.sheet(spec) -> {el, close}   generic bottom sheet (the trainer's Options)
//   TrainerUI.bar(spec) -> {el, set}       bottom action bar: Options | Hint (main) | Back | Forward
//   TrainerUI.row(spec) -> string          one option row for a sheet (button / switch / link)
//   TrainerUI.close() / isOpen()           the open sheet (if any)
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TrainerUI = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, c) => (n && typeof root.Icon === 'function' ? root.Icon(n, c) : '');
  const content = (x) => (x && typeof x === 'object' ? String(x.html == null ? '' : x.html) : esc(x));
  const KIND_IC = { ok: 'circle-check', bad: 'circle-x', info: 'target' };
  const doc = () => (typeof document !== 'undefined' ? document : null);

  // ---------- status banner ----------
  function banner(el, kind, text) {
    if (!el) return;
    kind = KIND_IC[kind] ? kind : 'info';
    if (!el.dataset.trBase) el.dataset.trBase = String(el.className || '').replace(/\b(uibanner|ok|bad|info)\b/g, '').trim();
    el.className = (el.dataset.trBase ? el.dataset.trBase + ' ' : '') + 'uibanner ' + kind;
    const i = ic(KIND_IC[kind]);
    el.innerHTML = (i ? '<i aria-hidden="true">' + i + '</i>' : '') + '<span class="uibanner-t">' + content(text) + '</span>';
  }

  // ---------- result card ----------
  // spec: { kind:'ok'|'bad'|'info', icon, title, titleId, sub, text (explanation), textHtml, html (trusted extra block, e.g. stats),
  //         buttons:[{ id, act, label, icon, primary, full (own row), href, hidden }], cls }
  function btnHtml(b) {
    if (!b || b.hidden) return '';
    const cls = 'tr-btn' + (b.primary ? ' primary' : '') + (b.cls ? ' ' + b.cls : '');
    const inner = (b.icon ? ic(b.icon) + ' ' : '') + '<span>' + content(b.label) + '</span>';
    const id = b.id ? ' id="' + esc(b.id) + '"' : '', act = b.act ? ' data-tr="' + esc(b.act) + '"' : '';
    return b.href ? '<a class="' + cls + '"' + id + act + ' href="' + esc(b.href) + '">' + inner + '</a>'
      : '<button type="button" class="' + cls + '"' + id + act + (b.autofocus ? ' data-autofocus' : '') + '>' + inner + '</button>';
  }
  function resultHtml(spec) {
    spec = spec || {};
    const kind = KIND_IC[spec.kind] ? spec.kind : 'info';
    const icon = spec.iconHtml != null ? String(spec.iconHtml) : ic(spec.icon || (kind === 'ok' ? 'check' : kind === 'bad' ? 'rotate-ccw' : 'star'));
    const btns = (spec.buttons || []).filter((b) => b && !b.hidden);
    const main = btns.filter((b) => b.primary || b.full), rest = btns.filter((b) => !b.primary && !b.full);
    return '<div class="uisheet tr-res ' + kind + (spec.cls ? ' ' + esc(spec.cls) : '') + '">' +
      '<div class="tr-badge" aria-hidden="true"' + (spec.iconId ? ' id="' + esc(spec.iconId) + '"' : '') + '>' + icon + '</div>' +
      '<h2 class="tr-title"' + (spec.titleId ? ' id="' + esc(spec.titleId) + '"' : '') + ' tabindex="-1">' + content(spec.title) + '</h2>' +
      (spec.sub != null && spec.sub !== '' ? '<p class="tr-sub"' + (spec.subId ? ' id="' + esc(spec.subId) + '"' : '') + '>' + content(spec.sub) + '</p>' : '') +
      (spec.html ? String(spec.html) : '') +
      (spec.text ? '<p class="tr-text"' + (spec.textAttrs ? ' ' + spec.textAttrs : '') + '>' + content(spec.text) + '</p>' : '') +
      '<div class="tr-btns">' + main.map(btnHtml).join('') + (rest.length ? '<div class="tr-row2">' + rest.map(btnHtml).join('') + '</div>' : '') + '</div></div>';
  }

  // ---------- modal sheets (one at a time; Escape / scrim tap dismisses; focus is trapped and restored) ----------
  let cur = null;
  const focusables = (el) => Array.from(el.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter((x) => !x.closest('[hidden]') && x.offsetParent !== null);
  function close(why) {
    const c = cur; if (!c) return;
    cur = null;
    c.scrim.remove();
    const d = doc(); if (d) d.removeEventListener('keydown', c.key, true);
    if (c.opener && c.opener.isConnected && !c.opener.disabled && c.restore !== false) try { c.opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    if (typeof c.onClose === 'function') try { c.onClose(why || 'close'); } catch (e) { /* ignore */ }
  }
  function open(inner, spec) {
    const d = doc(); if (!d) return null;
    if (cur) close('replace');
    spec = spec || {};
    const scrim = d.createElement('div');
    scrim.className = 'tr-scrim' + (spec.cls ? ' ' + spec.cls : '');
    scrim.setAttribute('role', 'dialog'); scrim.setAttribute('aria-modal', 'true');
    if (spec.label) scrim.setAttribute('aria-label', spec.label);
    scrim.innerHTML = inner;
    if (spec.id) scrim.id = spec.id;
    const c = { scrim, opener: spec.opener || d.activeElement, onClose: spec.onClose, restore: spec.restore };
    c.key = (e) => {
      if (cur !== c) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('dismiss'); return; }
      if (e.key === 'Tab') {
        const f = focusables(scrim); if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && (d.activeElement === a || !scrim.contains(d.activeElement))) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && (d.activeElement === z || !scrim.contains(d.activeElement))) { e.preventDefault(); a.focus(); }
      }
    };
    scrim.addEventListener('click', (e) => {
      if (e.target === scrim || e.target.closest('[data-tr-close]')) { close('dismiss'); return; }
      const b = e.target.closest('[data-tr]'); if (!b || b.disabled) return;
      const fn = spec.on && spec.on[b.dataset.tr];
      if (typeof fn === 'function') { if (b.tagName === 'A') return; if (spec.keepOpen !== true && !(spec.keep || []).includes(b.dataset.tr)) close('action'); fn(b, e); }
    });
    d.body.appendChild(scrim);
    d.addEventListener('keydown', c.key, true);
    cur = c;
    const f = scrim.querySelector('[data-autofocus]') || scrim.querySelector('.tr-btn.primary') || focusables(scrim)[0];
    if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return { el: scrim, close };
  }
  // spec: resultHtml spec + { on: {act: fn}, onClose(why), opener }
  function result(spec) { return open(resultHtml(spec), Object.assign({ label: typeof spec.title === 'string' ? spec.title : 'Result' }, spec, { cls: 'tr-resscrim' })); }
  // spec: { title, html (trusted: build it with row()), on:{act:fn}, keep:[acts that keep the sheet open], onClose, opener }
  function sheet(spec) {
    spec = spec || {};
    const inner = '<div class="uisheet tr-sheet"><div class="tr-shead"><h2>' + content(spec.title || 'Options') + '</h2>' +
      '<button type="button" class="tr-x" data-tr-close aria-label="Close">' + (ic('x') || '&times;') + '</button></div>' +
      '<div class="tr-sbody">' + (spec.html || '') + '</div></div>';
    return open(inner, Object.assign({ label: typeof spec.title === 'string' ? spec.title : 'Options' }, spec, { cls: 'tr-optscrim' }));
  }
  // one option row: { act, icon, label, sub, value, kind:'btn'|'switch'|'link', on, href, disabled, id }
  function row(r) {
    if (!r || r.hidden) return '';
    const right = r.kind === 'switch' ? '<span class="uiswitch' + (r.on ? ' on' : '') + '" aria-hidden="true"></span>' : r.value != null ? '<span class="uirow-v">' + content(r.value) + '</span>' : '';
    const inner = (r.icon ? '<span class="tr-ric" aria-hidden="true">' + ic(r.icon) + '</span>' : '') +
      '<span class="uirow-t">' + content(r.label) + (r.sub ? '<span class="uirow-s">' + content(r.sub) + '</span>' : '') + '</span>' + right;
    const id = r.id ? ' id="' + esc(r.id) + '"' : '', act = r.act ? ' data-tr="' + esc(r.act) + '"' : '';
    if (r.href) return '<a class="uirow"' + id + act + ' href="' + esc(r.href) + '">' + inner + '</a>';
    return '<button type="button" class="uirow"' + id + act + (r.kind === 'switch' ? ' role="switch" aria-checked="' + (r.on ? 'true' : 'false') + '"' : '') + (r.disabled ? ' disabled' : '') + '>' + inner + '</button>';
  }
  const group = (title, rows) => (title ? '<h3 class="uilist-h">' + content(title) + '</h3>' : '') + '<div class="uilist">' + rows.join('') + '</div>';

  // ---------- bottom bar ----------
  // spec: { id, label, parent, cls, items:[{ id, icon, label, main, onClick, adbar }] }   (4 items: Options | Hint | Back | Forward)
  function bar(spec) {
    const d = doc(); if (!d) return null;
    spec = spec || {};
    let el = spec.id ? d.getElementById(spec.id) : null;
    if (!el) { el = d.createElement('nav'); if (spec.id) el.id = spec.id; (spec.parent || d.body).appendChild(el); }
    el.className = 'bbar tr-bar' + (spec.cls ? ' ' + spec.cls : '');
    el.setAttribute('aria-label', spec.label || 'Trainer controls');
    el.innerHTML = (spec.items || []).map((it) => '<button type="button" class="bbar-btn' + (it.main ? ' bbar-main' : '') + '" id="' + esc(it.id) + '"' + (it.title ? ' title="' + esc(it.title) + '"' : '') + '>' +
      '<i aria-hidden="true">' + ic(it.icon) + '</i><span>' + content(it.label) + '</span>' + (it.adbar ? '<span class="adbar"><i></i></span>' : '') + '</button>').join('');
    (spec.items || []).forEach((it) => { const b = d.getElementById(it.id); if (b && typeof it.onClick === 'function') b.addEventListener('click', (e) => it.onClick(b, e)); });
    function set(id, o) {
      const b = d.getElementById(id); if (!b || !o) return;
      if ('label' in o) { const s = b.querySelector(':scope > span:not(.adbar)'); if (s) s.innerHTML = content(o.label); }
      if ('icon' in o) { const i = b.querySelector(':scope > i'); if (i) i.innerHTML = ic(o.icon); }
      if ('disabled' in o) b.disabled = !!o.disabled;
      if ('hidden' in o) b.hidden = !!o.hidden;
      if ('pressed' in o) b.setAttribute('aria-pressed', o.pressed ? 'true' : 'false');
    }
    return { el, set };
  }

  return { esc, banner, resultHtml, result, sheet, row, group, bar, close: () => close('close'), isOpen: () => !!cur, phone: () => { try { return root.matchMedia('(max-width:700px)').matches; } catch (e) { return false; } } };
});
