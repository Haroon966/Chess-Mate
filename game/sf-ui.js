/* sf-ui.js - analyze.html only. Loaded AFTER app.js. Routes the analysis board's engine requests to Stockfish (sf-engine.js) with automatic
   fallback to the built-in engine, and adds an 'Engine: Stockfish / Built-in' indicator + toggle next to the Strength select.
   Needs from app.js (shared global scope): ask(), killWorker(), analyze(), anaKey. Integration note: if app.js's ask() ever calls SfEngine.ask itself, drop the patch below. */
(function () {
  'use strict';
  const E = window.SfEngine;
  if (!E || !document.body || document.body.dataset.page !== 'analyze') return;
  try {
    if (typeof ask === 'function' && !ask.__sf) {
      const orig = ask;
      const routed = function (msg, onProgress) {
        if (msg && msg.type === 'deep' && E.enabled()) {
          E.cancel(); // a new request means the previous position is stale (the app runs one analysis at a time)
          return E.ask(msg).then((r) => (r === null ? orig(msg, onProgress) : r));
        }
        return orig(msg, onProgress);
      };
      routed.__sf = true;
      ask = routed; // eslint-disable-line no-global-assign
    }
  } catch (e) { return; }

  function label() {
    const st = E.status();
    if (st === 'stockfish') return 'Engine: Stockfish';
    if (st === 'loading') return 'Engine: Stockfish (loading…)';
    return E.failReason() ? 'Engine: Built-in (Stockfish could not load)' : (E.supported() ? 'Engine: Built-in' : 'Engine: Built-in (Stockfish needs http/https)');
  }
  function paint() {
    const sel = document.getElementById('anaEng'), note = document.getElementById('anaEngNote');
    if (sel) { sel.value = E.enabled() ? 'sf' : 'bi'; sel.disabled = !E.supported() || !!E.failReason(); }
    if (note) { note.textContent = label(); note.dataset.engine = E.status(); }
  }
  function build() {
    const ctl = document.getElementById('anaCtl');
    if (!ctl || document.getElementById('anaEng')) return !!ctl;
    const row = document.createElement('div'); row.className = 'actl';
    row.innerHTML = '<label for="anaEng">Engine</label><select id="anaEng"><option value="sf">Stockfish</option><option value="bi">Built-in</option></select><small id="anaEngNote" aria-live="polite"></small>';
    ctl.insertBefore(row, ctl.firstChild.nextSibling || null);
    document.getElementById('anaEng').onchange = (e) => { E.setEnabled(e.target.value === 'sf'); restart(); };
    paint(); return true;
  }
  function restart() { try { if (typeof killWorker === 'function') killWorker(); E.cancel(); anaKey = ''; analyze(); } catch (e) {} paint(); }
  E.onChange(paint);
  if (!build()) { const mo = new MutationObserver(() => { if (build()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
  if (E.enabled()) restart(); // the first analysis was already started with the built-in engine: redo it with Stockfish
  window.addEventListener('beforeunload', () => { try { E.cancel(); } catch (e) {} });
})();
