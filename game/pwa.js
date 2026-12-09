/* Chess Mate PWA glue. Load with <script src="pwa.js" defer> on every page. Never throws if unsupported.
 * Exposes window.PWA and dispatches 'pwa-change' CustomEvents on window.
 *   canInstall() isInstalled() isIOS() install()->Promise<'accepted'|'dismissed'|'unavailable'>
 *   onChange(cb)->unsubscribe  swVersion()->Promise<string|null>  update()->Promise
 *   downloadVoice(coachId, lang, onProgress, opts{limit,concurrency})->Promise<{done,failed,total}>
 *   cachedVoices()->Promise<{coachId:{lang:{count,total,complete}}}>   cacheSize()->Promise<{usage,quota}|null>
 *   clearCaches()->Promise  persist()->Promise<boolean>
 *   promptInstall(opts{ios})->bool  opens the install bottom sheet now (ignores the 14-day rule)   installNagState()->object
 *   Install sheet: auto-shown after window 'chess:goal' {kind:'game'|'analysis'} or 3x 'puzzle'; state in localStorage 'chessInstallNag'.
 *   audioExt()->'mp3'|'opus' (sync; 'opus' only when the build shipped a COMPLETE opus set AND this browser's canPlayType says it can play it;
 *     'mp3' until precache-manifest.json has loaded)   audioReady()->Promise<ext>
 * Starter voice: after the first visit (idle, not on Save-Data / 2g-3g) the default voice's most-used clips (list in precache-manifest.json
 * "starter") are fetched into the audio cache via the service worker, so the coach is audible offline without the full voice download.
 */
(function () {
  'use strict';
  if (window.PWA) return;
  var AUDIO_CACHE = 'chess-audio-v1'; // keep in sync with sw.js
  var script = document.currentScript;
  var BASE = new URL('./', (script && script.src) || location.href);
  var SW_URL = new URL('sw.js', BASE).href;
  var listeners = [];
  var deferred = null;
  var installedFlag = false;
  var ua = navigator.userAgent || '';
  var iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var reg = null;

  function standalone() {
    try { if (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches)) return true; } catch (e) {}
    return navigator.standalone === true;
  }
  function isInstalled() { return installedFlag || standalone(); }
  function canInstall() { return !!deferred && !isInstalled(); }
  function emit(reason) {
    syncUI();
    listeners.slice().forEach(function (cb) { try { cb(reason); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent('pwa-change', { detail: { reason: reason, canInstall: canInstall(), installed: isInstalled(), ios: iOS } })); } catch (e) {}
  }
  function install() {
    if (!deferred) return Promise.resolve('unavailable');
    var ev = deferred;
    try { ev.prompt(); } catch (e) { return Promise.resolve('unavailable'); }
    return ev.userChoice.then(function (c) { deferred = null; emit('install-' + c.outcome); return c.outcome; }, function () { return 'dismissed'; });
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; emit('beforeinstallprompt'); });
  window.addEventListener('appinstalled', function () { installedFlag = true; deferred = null; emit('appinstalled'); });
  try { matchMedia('(display-mode: standalone)').addEventListener('change', function () { emit('display-mode'); }); } catch (e) {}

  // ---- auto-wired UI ----
  function syncUI() {
    try {
      var show = canInstall();
      document.querySelectorAll('#installBtn, [data-pwa-install]').forEach(function (el) { el.style.display = show ? '' : 'none'; });
      var hint = iOS && !isInstalled();
      document.querySelectorAll('[data-pwa-ios-hint]').forEach(function (el) { el.style.display = hint ? '' : 'none'; });
    } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('#installBtn, [data-pwa-install]');
    if (t) { e.preventDefault(); install(); }
  });
  var moTimer = null;
  function watchDom() {
    syncUI();
    try { new MutationObserver(function () { clearTimeout(moTimer); moTimer = setTimeout(syncUI, 50); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchDom); else watchDom();

  // ---- update toast ----
  var toastShown = false;
  function toast() {
    if (toastShown || !document.body) return; toastShown = true;
    var d = document.createElement('div');
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:99999;background:#262522;color:#fff;border:1px solid #81b64c;border-radius:10px;padding:10px 14px;font:600 14px system-ui,sans-serif;display:flex;gap:12px;align-items:center;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:calc(100vw - 32px)';
    d.innerHTML = '<span>Update available</span>';
    var b = document.createElement('button');
    b.textContent = 'Reload'; b.style.cssText = 'background:#81b64c;color:#1b2b10;border:0;border-radius:6px;padding:6px 12px;font:700 14px system-ui,sans-serif;cursor:pointer';
    b.onclick = function () { location.reload(); };
    var x = document.createElement('button');
    if (window.Icon) x.innerHTML = Icon('x'); else x.textContent = '×'; x.setAttribute('aria-label', 'Dismiss'); x.style.cssText = 'background:none;color:#aaa;border:0;font-size:20px;cursor:pointer;padding:0 4px';
    x.onclick = function () { d.remove(); toastShown = false; };
    d.appendChild(b); d.appendChild(x); document.body.appendChild(d);
    window.__pwaUpdateToast = true;
    emit('update-available');
  }
  function onWorker(w) {
    if (!w) return;
    if (w.state === 'installed' && navigator.serviceWorker.controller) { try { w.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {} }
  }

  // ---- service worker ----
  var swOk = 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]');
  var hadController = swOk && !!navigator.serviceWorker.controller;
  if (swOk) {
    try {
      navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadController) toast(); hadController = true; });
      var go = function () {
        navigator.serviceWorker.register(SW_URL, { scope: BASE.pathname, updateViaCache: 'none' }).then(function (r) {
          reg = r;
          if (r.waiting) onWorker(r.waiting);
          r.addEventListener('updatefound', function () { var w = r.installing; if (w) w.addEventListener('statechange', function () { onWorker(w); }); });
          emit('sw-registered');
        }).catch(function () { emit('sw-failed'); });
      };
      if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
    } catch (e) {}
  }

  function swVersion() {
    return new Promise(function (resolve) {
      try {
        var c = navigator.serviceWorker && navigator.serviceWorker.controller;
        if (!c) return resolve(null);
        var ch = new MessageChannel();
        ch.port1.onmessage = function (e) { resolve(e.data && e.data.version || null); };
        c.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
        setTimeout(function () { resolve(null); }, 2000);
      } catch (e) { resolve(null); }
    });
  }
  function update() { try { return reg ? reg.update().then(function () { return true; }, function () { return false; }) : Promise.resolve(false); } catch (e) { return Promise.resolve(false); } }

  // ---- site info (precache-manifest.json, written by scripts/build.js; absent in the source tree => mp3, no starter) ----
  var siteP = null, ext = 'mp3';
  function siteInfo() {
    if (!siteP) siteP = fetch(new URL('precache-manifest.json', BASE).href).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }).then(function (j) {
      try {
        var a = document.createElement('audio');
        if (j && j.opus && a.canPlayType && /^(probably|maybe)$/.test(a.canPlayType('audio/ogg; codecs=opus'))) ext = 'opus';
      } catch (e) {}
      return j || {};
    });
    return siteP;
  }
  function audioExt() { return ext; }
  siteInfo();   // start now so audioExt() is right as early as possible
  function audioReady() { return siteInfo().then(function () { return ext; }); }
  function fetchStarter() {   // best effort, once per site version, never on metered/slow links
    try {
      var c = navigator.connection || {};
      if (c.saveData || /(^|-)2g$|^3g$/.test(c.effectiveType || '')) return;
      siteInfo().then(function (j) {
        var st = j && j.starter; if (!st || !st.clips || !st.clips.length || !j.version) return;
        var key = 'chessStarter:' + st.coach + '/' + st.lang + ':' + ext, mark = j.version;
        try { if (localStorage.getItem(key) === mark) return; } catch (e) {}
        return navigator.serviceWorker.ready.then(function (r) {
          var w = navigator.serviceWorker.controller || r.active; if (!w) return;
          var ch = new MessageChannel();
          ch.port1.onmessage = function (e) { if (e.data && e.data.type === 'CACHE_URLS_DONE' && !e.data.failed) { try { localStorage.setItem(key, mark); } catch (x) {} } };
          w.postMessage({ type: 'CACHE_URLS', urls: st.clips.map(function (cl) { return clipUrl(st.coach, st.lang, cl); }) }, [ch.port2]);
        });
      }).catch(function () {});
    } catch (e) {}
  }
  if (swOk) window.addEventListener('load', function () { var go = function () { fetchStarter(); }; if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 8000 }); else setTimeout(go, 3000); });

  // ---- offline voices ----
  var manifestP = null;
  function audioManifest() {
    if (!manifestP) manifestP = fetch(new URL('coach/audio/manifest.json', BASE).href).then(function (r) { return r.json(); }).catch(function () { manifestP = null; return {}; });
    return manifestP;
  }
  function clipUrl(coach, lang, clip) { return new URL('coach/audio/' + coach + '/' + lang + '/' + clip.replace(/#/g, '_') + '.' + ext, BASE).href; }
  function downloadVoice(coachId, lang, onProgress, opts) {
    opts = opts || {};
    if (!window.caches) return Promise.resolve({ done: 0, failed: 0, total: 0 });
    return Promise.all([audioManifest(), caches.open(AUDIO_CACHE), siteInfo()]).then(function (r) {
      var list = ((r[0][coachId] || {})[lang] || []).slice();
      if (opts.limit) list = list.slice(0, opts.limit);
      var cache = r[1], total = list.length, done = 0, failed = 0, i = 0, conc = opts.concurrency || 4;
      function tick() { if (onProgress) { try { onProgress({ done: done, failed: failed, total: total }); } catch (e) {} } }
      function worker() {
        if (i >= total) return Promise.resolve();
        var url = clipUrl(coachId, lang, list[i++]);
        return cache.match(url).then(function (hit) {
          if (hit) return true;
          return fetch(url).then(function (res) { if (res.status !== 200) return false; return cache.put(url, res).then(function () { return true; }); });
        }).catch(function () { return false; }).then(function (ok) { if (ok) done++; else failed++; tick(); return worker(); });
      }
      tick();
      var ws = []; for (var k = 0; k < conc; k++) ws.push(worker());
      return Promise.all(ws).then(function () { return { done: done, failed: failed, total: total }; });
    }).catch(function () { return { done: 0, failed: 0, total: 0 }; });
  }
  function cachedVoices() {
    if (!window.caches) return Promise.resolve({});
    return Promise.all([audioManifest(), caches.open(AUDIO_CACHE).then(function (c) { return c.keys(); })]).then(function (r) {
      var out = {}, man = r[0];
      Object.keys(man).forEach(function (c) { out[c] = {}; Object.keys(man[c]).forEach(function (l) { out[c][l] = { count: 0, total: man[c][l].length, complete: false }; }); });
      r[1].forEach(function (req) {
        var m = /\/coach\/audio\/([^/]+)\/([^/]+)\/[^/]+\.(?:mp3|opus)$/.exec(new URL(req.url).pathname);
        if (!m) return;
        var e = out[m[1]] && out[m[1]][m[2]]; if (e) e.count++;
      });
      Object.keys(out).forEach(function (c) { Object.keys(out[c]).forEach(function (l) { var e = out[c][l]; e.complete = e.total > 0 && e.count >= e.total; }); });
      return out;
    }).catch(function () { return {}; });
  }
  function cacheSize() {
    try { return navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().then(function (e) { return { usage: e.usage || 0, quota: e.quota || 0 }; }, function () { return null; }) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); }
  }
  function clearCaches() {
    var p = window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('chess-') === 0; }).map(function (k) { return caches.delete(k); })); }) : Promise.resolve();
    return p.then(function () { emit('caches-cleared'); return true; }, function () { return false; });
  }
  function persist() {
    try { return navigator.storage && navigator.storage.persist ? navigator.storage.persist().catch(function () { return false; }) : Promise.resolve(false); } catch (e) { return Promise.resolve(false); }
  }

  // ---- install prompt (bottom sheet) ----
  // Shown only after a real "moment" (Contract B 'chess:goal' events: a finished game, a finished analysis, or 3 solved puzzles),
  // never when installed, at most once per page session, and at most once every 14 days after a dismissal.
  // State: localStorage 'chessInstallNag' = { goals:{kind:n}, puzzleRun, shown, shownAt, dismissedAt, installedAt }.
  var NAG_KEY = 'chessInstallNag', NAG_GAP = 14 * 864e5, sheetOpen = false, nagShownThisSession = false;
  // Lucide "share" / "square-plus" (not in icons.js), used for the iOS steps
  var SVG_SHARE = '<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v13"/><path d="m16 6-4-4-4 4"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/></svg>';
  var SVG_ADD = '<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>';
  function ico(name) { try { if (window.Icon) return Icon(name) || ''; } catch (e) {} return ''; }
  function nagGet() { try { var j = JSON.parse(localStorage.getItem(NAG_KEY) || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } }
  function nagSet(j) { try { localStorage.setItem(NAG_KEY, JSON.stringify(j)); } catch (e) {} }
  function nagEligible(st) {
    if (isInstalled() || sheetOpen || nagShownThisSession) return false;
    if (!canInstall() && !iOS) return false;
    if (st.dismissedAt && Date.now() - st.dismissedAt < NAG_GAP) return false;
    return true;
  }
  function modalOpen() {   // a VISIBLE dialog (many pages keep hidden aria-modal containers in the DOM)
    try {
      return Array.prototype.some.call(document.querySelectorAll('dialog[open], [aria-modal="true"], #cmodal.open'), function (el) {
        if (el.closest('.pwa-scrim')) return false;
        if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      });
    } catch (e) { return false; }
  }
  function scheduleNag(tries) {   // let end-of-game / summary dialogs close first (re-checks every 2 s for ~1 min)
    setTimeout(function () {
      if (!nagEligible(nagGet())) return;
      if (modalOpen() && tries < 30) return scheduleNag(tries + 1);
      showInstallSheet();
    }, tries ? 2000 : 2500);
  }
  window.addEventListener('chess:goal', function (e) {
    var kind = e && e.detail && e.detail.kind; if (!kind) return;
    var st = nagGet(); st.goals = st.goals || {}; st.goals[kind] = (st.goals[kind] || 0) + 1;
    if (kind === 'puzzle') st.puzzleRun = (st.puzzleRun || 0) + 1;
    var moment = kind === 'game' || kind === 'analysis' || (kind === 'puzzle' && st.puzzleRun >= 3);
    if (moment && nagEligible(st)) { st.puzzleRun = 0; nagSet(st); scheduleNag(0); } else nagSet(st);
  });

  var cssDone = false;
  function injectCss() {
    if (cssDone) return; cssDone = true;
    var s = document.createElement('style'); s.id = 'pwa-sheet-css';
    s.textContent = [
      '.pwa-scrim{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .2s}',
      '.pwa-scrim.in{opacity:1}',
      '.pwa-sheet{box-sizing:border-box;width:100%;max-width:460px;max-height:90vh;overflow:auto;background:var(--panel2,#262522);color:var(--fg,#fff);border:1px solid var(--line,#3c3a37);border-bottom:0;border-radius:18px 18px 0 0;padding:10px 20px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(0,0,0,.45);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;transform:translateY(100%);transition:transform .25s cubic-bezier(.2,.8,.2,1);outline:none}',
      '.pwa-scrim.in .pwa-sheet{transform:none}',
      '@media (min-width:600px){.pwa-scrim{align-items:center}.pwa-sheet{border-radius:18px;border-bottom:1px solid var(--line,#3c3a37);padding-top:20px}.pwa-grab{display:none}}',
      '@media (prefers-reduced-motion:reduce){.pwa-scrim,.pwa-sheet{transition:none}}',
      '.pwa-grab{width:40px;height:4px;border-radius:2px;background:var(--line,#555);margin:0 auto 12px}',
      '.pwa-head{display:flex;gap:14px;align-items:center;margin-bottom:10px}',
      '.pwa-head img{width:56px;height:56px;border-radius:14px;flex:none}',
      '.pwa-head h2{margin:0;font-size:19px;line-height:1.2}',
      '.pwa-head p{margin:2px 0 0;color:var(--dim,#bababa);font-size:14px}',
      '.pwa-list{list-style:none;margin:8px 0 16px;padding:0;display:grid;gap:9px}',
      '.pwa-list li{display:flex;gap:10px;align-items:center}',
      '.pwa-list svg{color:var(--accent,#81b64c);flex:none;width:1.2em;height:1.2em}',
      '.pwa-steps{margin:8px 0 16px;padding-left:1.4em;display:grid;gap:9px}',
      '.pwa-steps svg{vertical-align:-.2em;color:var(--accent,#81b64c);margin:0 2px}',
      '.pwa-steps b{white-space:nowrap}',
      '.pwa-btns{display:flex;gap:10px}',
      '.pwa-btns button{flex:1;min-height:46px;border-radius:10px;font:700 15px system-ui,sans-serif;cursor:pointer;border:1px solid var(--line,#3c3a37);display:inline-flex;align-items:center;justify-content:center;gap:8px}',
      '.pwa-go{background:var(--accent,#81b64c);color:#1b2b10;border-color:transparent!important}',
      '.pwa-later{background:transparent;color:var(--fg,#fff)}',
      '.pwa-btns button:focus-visible{outline:2px solid var(--accent,#81b64c);outline-offset:2px}',
      '.pwa-thanks{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(80px + env(safe-area-inset-bottom,0px));z-index:100001;background:var(--panel2,#262522);color:var(--fg,#fff);border:1px solid var(--accent,#81b64c);border-radius:10px;padding:10px 16px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.45);max-width:calc(100vw - 32px);display:flex;gap:8px;align-items:center}',
      '.pwa-thanks svg{color:var(--accent,#81b64c);flex:none}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(s);
  }

  // opts.force skips the eligibility rules (PWA.promptInstall); opts.ios forces the iOS instructions variant. Returns true if shown.
  function showInstallSheet(opts) {
    opts = opts || {};
    if (!document.body || sheetOpen) return false;
    if (!opts.force && !nagEligible(nagGet())) return false;
    var ios = opts.ios != null ? !!opts.ios : (!canInstall() && iOS);
    if (!ios && !canInstall() && !opts.force) return false;
    injectCss(); sheetOpen = true; nagShownThisSession = true;
    var st = nagGet(); st.shownAt = Date.now(); st.shown = (st.shown || 0) + 1; nagSet(st);
    var prevFocus = document.activeElement;
    var scrim = document.createElement('div'); scrim.className = 'pwa-scrim';
    var sheet = document.createElement('div');
    sheet.className = 'pwa-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-labelledby', 'pwaSheetT'); sheet.setAttribute('aria-describedby', 'pwaSheetD'); sheet.tabIndex = -1;
    var body = ios
      ? '<ol class="pwa-steps"><li>Tap <b>' + SVG_SHARE + ' Share</b> in the browser toolbar.</li><li>Scroll down and tap <b>' + SVG_ADD + ' Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Chess Mate then opens full screen from your home screen.</li></ol>' +
        '<div class="pwa-btns"><button type="button" class="pwa-go" data-act="later">Got it</button></div>'
      : '<ul class="pwa-list"><li>' + ico('wifi-off') + 'Play, train and analyse fully offline</li><li>' + ico('smartphone') + 'Full screen, one tap from your home screen</li><li>' + ico('shield') + 'No account: your games stay on this device</li></ul>' +
        '<div class="pwa-btns"><button type="button" class="pwa-later" data-act="later">Not now</button><button type="button" class="pwa-go" data-act="install">' + ico('download') + 'Install</button></div>';
    sheet.innerHTML = '<div class="pwa-grab" aria-hidden="true"></div><div class="pwa-head"><img src="' + new URL('icons/icon-192.png', BASE).href + '" alt=""><div><h2 id="pwaSheetT">Install Chess Mate</h2><p id="pwaSheetD">' +
      (ios ? 'Add it to your home screen in three taps.' : 'Nice work! Keep the app one tap away.') + '</p></div></div>' + body;
    scrim.appendChild(sheet); document.body.appendChild(scrim);
    requestAnimationFrame(function () { requestAnimationFrame(function () { scrim.classList.add('in'); }); });
    function close(reason) {
      if (!sheetOpen) return; sheetOpen = false;
      document.removeEventListener('keydown', onKey, true);
      var s = nagGet(); if (reason === 'dismiss') s.dismissedAt = Date.now(); nagSet(s);
      scrim.classList.remove('in'); setTimeout(function () { scrim.remove(); }, 260);
      try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) {}
      emit('install-sheet-' + reason);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('dismiss'); return; }
      if (e.key === 'Tab') {   // keep focus inside the sheet
        var f = sheet.querySelectorAll('button'); if (!f.length) return;
        var first = f[0], last = f[f.length - 1], a = document.activeElement;
        if (!sheet.contains(a)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && (a === first || a === sheet)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey, true);
    scrim.addEventListener('click', function (e) {
      if (e.target === scrim) return close('dismiss');
      var b = e.target.closest && e.target.closest('[data-act]'); if (!b) return;
      if (b.getAttribute('data-act') === 'install') {
        close('install');
        install().then(function (o) { if (o !== 'accepted') { var s = nagGet(); s.dismissedAt = Date.now(); nagSet(s); } });
      } else close('dismiss');
    });
    setTimeout(function () { try { (sheet.querySelector('.pwa-go') || sheet).focus(); } catch (e) {} }, 30);
    return true;
  }
  function thanks() {
    if (!document.body) return;
    injectCss();
    var d = document.createElement('div'); d.className = 'pwa-thanks'; d.setAttribute('role', 'status');
    d.innerHTML = ico('party-popper') + '<span>Installed! Find Chess Mate on your home screen.</span>';
    document.body.appendChild(d); setTimeout(function () { d.remove(); }, 5000);
  }
  window.addEventListener('appinstalled', function () { var s = nagGet(); s.installedAt = Date.now(); nagSet(s); thanks(); });

  window.PWA = {
    canInstall: canInstall, isInstalled: isInstalled, isIOS: function () { return iOS; }, install: install,
    onChange: function (cb) { listeners.push(cb); return function () { var i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); }; },
    swVersion: swVersion, update: update, downloadVoice: downloadVoice, cachedVoices: cachedVoices,
    cacheSize: cacheSize, clearCaches: clearCaches, persist: persist, audioExt: audioExt, audioReady: audioReady,
    promptInstall: function (opts) { return showInstallSheet(Object.assign({ force: true }, opts || {})); },
    installNagState: nagGet,
    supported: swOk, ready: function () { return swOk ? navigator.serviceWorker.ready.then(function () { return true; }, function () { return false; }) : Promise.resolve(false); }
  };
})();
