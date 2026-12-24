// back.js: the phone's Back button (and back gesture) closes what is open on top (sheet, dialog, menu, clock, running drill)
// before it leaves the page. While something is open there is one extra history entry on the same URL; Back removes it, and the
// top layer is closed the way its own Escape key or back button does. With nothing open the extra entry is skipped.
(function () {
  'use strict';
  if (!history.pushState || !window.MutationObserver) return;
  // [selector, how to close: a button to press, or null for the layer's Escape key], bottom to top
  const LAYERS = [
    ['body.exploring', null], ['body.retrying', null], // game review: a side line; Try again and Show why (all left with Escape)
    ['body.lesson-run', '#lpBack'], ['body.eg-run', '#egBack'], ['body.mk-run', '#mkBack'],
    ['.ckscreen', '.ckhead :is([data-act="list"], [data-act="bots"])'], ['#ckclock', null],
    ['body.menu-open', null], ['body.coach-sheet', null], ['#setupEd', null], ['#scanUi', null],
    ['#promo, .pz-sheet, .pz-scrim, .tr-scrim, #grSheet', null], ['#cmodal.open:not(.inline)', null], ['#modal', null], ['.sc-back, .pwa-scrim', null], ['#ckdlg', null],
    ['#fogCover', '#fogLeave'], // fog of war for two: Back leaves the game, it never uncovers the board
  ];
  const shown = (e) => e === document.body || (!e.hidden && e.getClientRects().length > 0);
  function top() {
    for (let i = LAYERS.length - 1; i >= 0; i--) {
      const [sel, press] = LAYERS[i], el = [...document.querySelectorAll(sel)].filter(shown).pop();
      if (!el) continue;
      if (!press) return { el };
      const b = el.querySelector(press); if (b) return { el, b };
    }
    return null;
  }
  const isGuard = () => !!(history.state && history.state.layer);
  let on = isGuard(), queued = false;
  function check() {
    queued = false;
    if (on || !top()) return;
    on = true;
    history.replaceState({ base: 1 }, ''); history.pushState({ layer: 1 }, '');
  }
  const later = () => { if (!queued) { queued = true; setTimeout(check, 0); } };
  function closeTop(t) {
    if (t.b) { t.b.click(); return; }
    const f = document.activeElement, from = t.el !== document.body && !t.el.contains(f) ? t.el : f || document.body;
    from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }
  addEventListener('popstate', () => {
    const was = on; on = isGuard();
    if (!was || !(history.state && history.state.base)) return; // a normal move between addresses
    const t = top();
    if (!t) { history.back(); return; }
    closeTop(t); later(); // something may still be open underneath
  });
  // watch for layers: they are added to <body>, shown on a known element, or flagged by a class on <body>
  const seen = new WeakSet(), mo = new MutationObserver(() => { watch(); later(); });
  function watch() {
    for (const e of document.body.children) if (!seen.has(e) && e.matches('#modal,#promo,#cmodal,#ckclock,#ckdlg,#setupEd,#fogCover,#scanUi,.tr-scrim,.pz-scrim,.pz-sheet')) { seen.add(e); mo.observe(e, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] }); }
    const r = document.getElementById('pgRoot'); if (r && !seen.has(r)) { seen.add(r); mo.observe(r, { childList: true }); }
  }
  mo.observe(document.body, { childList: true, attributes: true, attributeFilter: ['class'] });
  watch(); later();
})();
