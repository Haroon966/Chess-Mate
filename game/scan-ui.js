/* scan-ui.js - "Scan a board" (analyze.html). Loaded by ana-ui.js (auScan) the first time it is opened, with scan-core.js and scan.css.
   Uses the globals of app.js (modal, closeModal, toast, anaLoadText, render, flipped) and the position editor's parts in ana-ui.js
   (auIc, auOverlayKeys, auHubClose, auMetaSet, edImg, edOneKing) with SetupCore for castling, checks and the FEN.
   Screens: start -> (ask, download) -> frame -> reading -> result -> the analysis board. The photo is only ever in memory. */
(function () {
  'use strict';
  const C = window.ScanCore, S = window.SetupCore, el = (id) => document.getElementById(id);
  const X = { root: null, back: null, files: null, worker: null, loaded: false, wait: null, ctl: null, photo: null, box: null, res: null, run: 0, at: '' };
  const size = () => C.mb(C.fileBytes());
  const PIECES = ['K', 'Q', 'R', 'B', 'N', 'P'];

  // ---------------------------------------------------------------- the layer
  function build() {
    const r = document.createElement('div'); r.id = 'scanUi'; r.className = 'au-layer scan'; r.hidden = true;
    r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-labelledby', 'scT');
    r.innerHTML = '<div class="scan-card" tabindex="-1"></div>' +
      '<input type="file" id="scCam" accept="image/*" capture="environment" hidden><input type="file" id="scPick" accept="image/*" hidden>';
    document.body.appendChild(r); auOverlayKeys(r, back);
    r.addEventListener('click', (e) => { const b = e.target.closest('[data-sc]'); if (b) act(b.dataset.sc, b); });
    r.addEventListener('change', (e) => {
      if (e.target.type === 'file') { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) openPhoto(f); }
      else if (e.target.dataset.ck) { X.res.off[e.target.dataset.ck] = !e.target.checked; }
    });
    X.root = r;
  }
  function show(title, html, cls) {
    const c = X.root.querySelector('.scan-card'); c.className = 'scan-card ' + (cls || '');
    c.innerHTML = `<header class="uihead scan-head"><button type="button" class="uihead-b" data-sc="close" aria-label="Close" title="Close">${auIc('x')}</button><h1 id="scT">${title}</h1></header>${html}`;
    X.at = ''; X.root.scrollTop = 0; setTimeout(() => { try { c.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  const btn = (a, t, icon, cls) => `<button type="button" class="se-btn ${cls || ''}" data-sc="${a}">${icon ? auIc(icon) + ' ' : ''}${t}</button>`;
  const pickers = (first) => btn('cam', 'Take a photo', 'camera', first === false ? '' : 'primary') + btn('pick', 'Choose a photo', 'upload');

  function open() {
    if (!X.root) build();
    if (X.root.hidden) X.back = document.activeElement;
    X.root.hidden = false; document.body.classList.add('au-ed-open'); start();
  }
  function back() { // Escape, and the phone's Back button (back.js): one step back, and out of the scan only from its first screen
    if (X.at === 'start') close(); else act(X.photo && X.at !== 'frame' ? 'frame' : 'start');
  }
  function close() {
    if (!X.root || X.root.hidden) return;
    X.run++; cancel(); dropPhoto(); stopWorker(); X.files = null;
    X.root.hidden = true; document.body.classList.remove('au-ed-open');
    const b = X.back; X.back = null; if (b && b.focus && document.contains(b)) { try { b.focus(); } catch (e) {} }
  }
  function cancel() { if (X.ctl) { X.ctl.abort(); X.ctl = null; } }
  function dropPhoto() { if (X.photo) { X.photo.width = X.photo.height = 0; X.photo = null; } X.box = null; }

  function act(a, b) {
    if (a === 'close') close();
    else if (a === 'start') { X.run++; cancel(); stopWorker(); dropPhoto(); start(); }
    else if (a === 'cam') el('scCam').click();
    else if (a === 'pick') el('scPick').click();
    else if (a === 'get') download();
    else if (a === 'last') result();
    else if (a === 'turn') turnPhoto();
    else if (a === 'frame') { X.run++; stopWorker(); frame(); }
    else if (a === 'read') read();
    else if (a === 'anyway') result();
    else if (a === 'flip') { X.res.flip = !X.res.flip; paint(); }
    else if (a === 'quarter') { const r = X.res; for (const k of ['board', 'second', 'low', 'seen']) r[k] = C.turnQuarter(r[k]); r.off = {}; paint(); }
    else if (a === 'side') { X.res.turn = b.dataset.turn; paint(); }
    else if (a === 'sq') choose(+b.dataset.i);
    else if (a === 'go') analyse();
  }

  // ---------------------------------------------------------------- start and download
  function supported() {
    if (typeof Worker === 'undefined' || typeof WebAssembly !== 'object' || !window.Blob || !Blob.prototype.arrayBuffer || !window.ReadableStream) return false;
    try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } // SIMD
  }
  const urlOf = (f) => new URL(f.url, location.href).href, keyOf = (f) => `${urlOf(f)}?v=${f.sha256.slice(0, 12)}`;
  async function stored() { // the downloaded files, or null
    if (X.files) return X.files;
    if (!window.caches) return null;
    try {
      if (!(await caches.has(C.CACHE))) return null;
      const c = await caches.open(C.CACHE), out = {};
      for (const f of C.FILES) { const r = await c.match(keyOf(f)); if (!r) return null; out[f.name] = await r.blob(); if (out[f.name].size !== f.bytes) return null; }
      return (X.files = out);
    } catch (e) { return null; }
  }
  async function start() {
    X.at = 'start'; const run = ++X.run, intro = '<p>Take a photo of a chessboard. The app reads the position, you check it, and Stockfish shows the best move.</p>';
    if (!supported()) return show('Scan a board', `<div class="scan-body">${intro}${note('This browser cannot run the board reader. Update it, or use a current version of Chrome, Edge, Firefox or Safari.')}</div>`), X.at = 'start';
    const has = await stored(); if (run !== X.run) return;
    let h, there = 'yes';
    if (!has && navigator.onLine !== false) {
      show('Scan a board', busy('Checking the board reader')); X.at = 'start'; there = await onServer(); if (run !== X.run) return;
    }
    if (has) h = `<div class="scan-acts">${pickers()}</div><p class="sub">Show the whole board from above at an angle, in good light and with no hands over it.</p>`;
    else if (navigator.onLine === false) h = offlineNote();
    else if (there === 'no') h = missing;
    else if (there === 'unknown') h = note('The app could not reach the board reader. Check your connection.') + `<div class="scan-acts">${btn('start', 'Try again', 'refresh-cw')}</div>`;
    else h = `<p>The first time, the app downloads its board reader (${size()}). After that you can scan without a connection.</p><div class="scan-acts">${btn('get', `Download ${size()}`, 'download', 'primary')}</div>`;
    show('Scan a board', `<div class="scan-body">${intro}${h}` +
      (X.res ? `<div class="scan-acts">${btn('last', 'Correct the last scan', 'pencil')}</div>` : '') +
      '<p class="sub">Not for use during a rated or serious game against another person.</p>' +
      '<p class="sub">The photo never leaves this device, and the app does not keep it.</p>' +
      '<p class="sub">Boards are read with ChessQ by Joël Seytre, for noncommercial use. <a href="scan/LICENSES.txt" target="_blank" rel="noopener">Licences</a></p></div>'); X.at = 'start';
  }
  async function onServer() { // is the model where MODEL.url says? Asked before a download is offered
    const c = new AbortController(), t = setTimeout(() => c.abort(), 10000);
    try { const r = await fetch(new URL(C.MODEL.url, location.href).href, { method: 'HEAD', signal: c.signal, credentials: 'omit', cache: 'no-store' }); return r.ok ? 'yes' : r.status < 500 ? 'no' : 'unknown'; }
    catch (e) { return 'unknown'; } finally { clearTimeout(t); }
  }
  const note = (t) => `<div class="uibanner bad scan-note" role="alert">${auIc('triangle-alert')}<span>${t}</span></div>`;
  const missing = note('Scanning is not available yet. The board reader is not on this site.');
  const offlineNote = () => note(`You are offline and the board reader is not on this device yet. Connect to the internet once to download it (${size()}).`) + `<div class="scan-acts">${btn('start', 'Try again', 'refresh-cw')}</div>`;
  function failed(title, text, acts) { show(title, `<div class="scan-body">${note(text)}<div class="scan-acts">${acts}</div></div>`); }

  async function download() {
    const run = ++X.run, ctl = X.ctl = new AbortController(), total = C.fileBytes(); let done = 0, last = 0;
    show('Downloading', `<div class="scan-body"><p>Getting the board reader. You only need to do this once.</p><div class="scan-bar" role="progressbar" aria-label="Download" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><p class="sub" id="scBytes">0 of ${size()}</p><div class="scan-acts">${btn('start', 'Cancel')}</div></div>`);
    const step = (force) => {
      const now = Date.now(); if ((!force && now - last < 120) || run !== X.run) return; last = now;
      const p = Math.min(1, done / total), b = X.root.querySelector('.scan-bar'); if (!b) return;
      b.firstChild.style.transform = `scaleX(${p.toFixed(3)})`; b.setAttribute('aria-valuenow', String(Math.round(p * 100))); el('scBytes').textContent = `${Math.round(done / 1e6)} of ${size()}`;
    };
    try {
      const out = {};
      for (const f of C.FILES) {
        const r = await fetch(urlOf(f), { signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
        if (!r.ok || !r.body) throw Object.assign(new Error('HTTP ' + r.status), { gone: r.status >= 400 && r.status < 500 });
        const rd = r.body.getReader(), parts = [];
        for (;;) { const c = await rd.read(); if (c.done) break; parts.push(c.value); done += c.value.length; step(); }
        const blob = new Blob(parts, { type: f.name === 'js' ? 'text/javascript' : 'application/octet-stream' });
        if (blob.size !== f.bytes) throw new Error('Wrong size');
        if (window.crypto && crypto.subtle) {
          const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
          if ([...d].map((x) => x.toString(16).padStart(2, '0')).join('') !== f.sha256) throw new Error('Wrong file');
        }
        out[f.name] = blob;
      }
      if (run !== X.run) return;
      step(true); X.files = out; let kept = false;
      try {
        await caches.delete(C.CACHE); const c = await caches.open(C.CACHE);
        for (const f of C.FILES) await c.put(keyOf(f), new Response(out[f.name], { headers: { 'Content-Length': String(f.bytes) } }));
        kept = true; if (window.PWA && PWA.persist) PWA.persist();
      } catch (e) { try { await caches.delete(C.CACHE); } catch (x) {} }
      X.ctl = null; if (run !== X.run) return;
      if (!kept) toast('Not enough storage to keep the board reader. It works until you close this.');
      start();
    } catch (e) {
      if (run !== X.run) return; // cancelled
      cancel();
      if (e && e.gone) return show('Scan a board', `<div class="scan-body">${missing}</div>`);
      if (navigator.onLine === false) return failed('Download stopped', `The connection was lost. Nothing was saved. Go online and try again (${size()}).`, btn('get', 'Try again', 'refresh-cw', 'primary') + btn('start', 'Back'));
      failed('Download failed', 'The board reader could not be downloaded. Nothing was saved. Check the connection and try again.', btn('get', 'Try again', 'refresh-cw', 'primary') + btn('start', 'Back'));
    }
  }

  // ---------------------------------------------------------------- photo: open, turn, frame
  async function openPhoto(file) {
    const run = ++X.run; stopWorker(false); dropPhoto();
    show('Opening the photo', busy('Opening the photo'));
    const again = pickers(), bad = (t) => { if (run === X.run) failed('This photo did not open', t, again); };
    let url = '';
    try {
      const dim = C.imageSize(new Uint8Array(await file.slice(0, 262144).arrayBuffer()));
      if (dim && dim.w * dim.h > C.LIMITS.pixels) return bad(`The photo has ${Math.round(dim.w * dim.h / 1e6)} megapixels, more than this app can open safely. Take it again with a lower resolution.`);
      url = URL.createObjectURL(file);
      const im = new Image(); im.src = url; await im.decode(); // <img> applies the EXIF rotation, and lets the browser scale while it decodes
      if (run !== X.run) return;
      const w = im.naturalWidth, h = im.naturalHeight, f = C.fit(w, h, C.LIMITS.side); if (!w || !h) throw new Error('empty');
      const c = document.createElement('canvas'); c.width = f.w; c.height = f.h;
      const g = c.getContext('2d'); if (!g) throw new RangeError('memory');
      g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, f.w, f.h); im.src = '';
      X.photo = c; X.box = null; frame();
    } catch (e) {
      bad(e instanceof RangeError ? 'There is too little free memory for this photo. Close other apps or tabs, or take a smaller photo.' : 'This file is not a photo that the browser can open. Choose a JPEG or PNG picture.');
    } finally { if (url) URL.revokeObjectURL(url); }
  }
  const busy = (t) => `<div class="scan-body scan-busy" role="status"><span class="uispin" aria-hidden="true"></span><p>${t}</p></div>`;
  function turnPhoto() {
    const p = X.photo, c = document.createElement('canvas'); c.width = p.height; c.height = p.width;
    const g = c.getContext('2d'); g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(p, 0, 0);
    const b = X.box; p.width = p.height = 0; X.photo = c; X.box = b && [1 - b[3], b[0], 1 - b[1], b[2]]; frame();
  }
  const CORNERS = [['0', '1', 'top left'], ['2', '1', 'top right'], ['0', '3', 'bottom left'], ['2', '3', 'bottom right']]; // indexes into the box [left, top, right, bottom]
  function frame() {
    if (!X.photo) return start();
    if (!X.box) X.box = [0.03, 0.03, 0.97, 0.97];
    show('Frame the board', `<div class="scan-frame"><div class="scan-stage"><div class="scan-shade"></div>${CORNERS.map(([a, b, n]) => `<button type="button" class="scan-corner" data-x="${a}" data-y="${b}" aria-label="Corner ${n}. Move it with the arrow keys."></button>`).join('')}</div></div>` +
      `<div class="scan-side"><p>Drag the corners so that the frame holds the whole board and the tops of all pieces, and little else.</p></div>` +
      `<div class="scan-foot">${btn('turn', 'Turn photo', 'rotate-cw')}${btn('read', 'Read the board', '', 'primary')}</div>`, 'scan-two'); X.at = 'frame';
    const st = X.root.querySelector('.scan-stage'); X.photo.className = 'scan-photo'; st.insertBefore(X.photo, st.firstChild);
    st.style.setProperty('--ar', String(X.photo.width / X.photo.height));
    st.querySelectorAll('.scan-corner').forEach((h) => {
      const ix = +h.dataset.x, iy = +h.dataset.y;
      const set = (x, y) => { const b = X.box, m = 0.15; b[ix] = ix ? Math.min(1, Math.max(b[0] + m, x)) : Math.max(0, Math.min(b[2] - m, x)); b[iy] = iy === 3 ? Math.min(1, Math.max(b[1] + m, y)) : Math.max(0, Math.min(b[3] - m, y)); place(st); };
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault(); h.focus({ preventScroll: true }); h.setPointerCapture(e.pointerId); const r = st.getBoundingClientRect(), dx = X.box[ix] - (e.clientX - r.left) / r.width, dy = X.box[iy] - (e.clientY - r.top) / r.height;
        const mv = (m) => set((m.clientX - r.left) / r.width + dx, (m.clientY - r.top) / r.height + dy);
        const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
      h.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); set(X.box[ix] + d[0] * 0.02, X.box[iy] + d[1] * 0.02); } });
    });
    place(st);
  }
  function place(st) {
    const b = X.box, sh = st.querySelector('.scan-shade'), pc = (v) => (v * 100).toFixed(2) + '%';
    sh.style.left = pc(b[0]); sh.style.top = pc(b[1]); sh.style.width = pc(b[2] - b[0]); sh.style.height = pc(b[3] - b[1]);
    st.querySelectorAll('.scan-corner').forEach((h) => { h.style.left = pc(b[+h.dataset.x]); h.style.top = pc(b[+h.dataset.y]); });
  }

  // ---------------------------------------------------------------- reading (scan-worker.js)
  function stopWorker(kill) { if (X.wait) { const w = X.wait; X.wait = null; w.no({ kind: 'stopped' }); kill = true; } if (X.worker && kill !== false) { X.worker.terminate(); X.worker = null; X.loaded = false; } }
  function ask(msg, move) {
    return new Promise((yes, no) => {
      if (!X.worker) {
        try { X.worker = new Worker('scan-worker.js', { type: 'module' }); } catch (e) { return no({ kind: 'browser' }); }
        X.worker.onmessage = (e) => { const w = X.wait; X.wait = null; if (w) e.data.type === 'error' ? w.no(e.data) : w.yes(e.data); };
        X.worker.onerror = (e) => { if (e.preventDefault) e.preventDefault(); const w = X.wait; X.wait = null; stopWorker(); if (w) w.no({ kind: /memory/i.test(e.message || '') ? 'memory' : 'browser', text: e.message }); };
      }
      X.wait = { yes, no }; X.worker.postMessage(msg, move || []);
    });
  }
  async function read() {
    if (!X.photo) return start();
    const run = ++X.run; stopWorker(false);
    show('Reading the board', busy('Reading the board. On an older phone this can take a minute or two.') + `<div class="scan-acts scan-mid">${btn('frame', 'Cancel')}</div>`);
    const again = btn('frame', 'Adjust the frame', 'crosshair') + pickers(false);
    try {
      const files = await stored(); if (run !== X.run) return; if (!files) return start();
      if (!X.loaded) { await ask({ type: 'load', files }); if (run !== X.run) return; X.loaded = true; }
      const p = X.photo, b = X.box, x = Math.round(b[0] * p.width), y = Math.round(b[1] * p.height), w = Math.max(8, Math.round((b[2] - b[0]) * p.width)), h = Math.max(8, Math.round((b[3] - b[1]) * p.height));
      const px = p.getContext('2d').getImageData(x, y, w, h).data.buffer;
      const o = await ask({ type: 'read', w, h, rgba: px }, [px]); if (run !== X.run) return;
      const r = C.decode(o.logits, o.direction), v = C.verdict(r, o.pic);
      X.last = { ms: o.ms, pic: o.pic, count: r.count, verdict: v };
      if (v === 'none') return failed('No board found', 'The app could not find a chessboard in this photo. Get the whole board into the picture, from above at an angle.', again);
      X.res = { board: r.board, second: r.second, low: r.low, seen: Array(64).fill(false), flip: r.flip, turn: '', off: {} };
      if (v === 'dark') return failed('The photo is too dark', 'The app cannot tell the pieces apart. Turn on a light or move the board, then take the photo again.', pickers() + btn('anyway', 'Show the reading anyway'));
      if (v === 'blur') return failed('The photo is blurred', 'The app cannot tell the pieces apart. Hold the phone still, tap the board to focus, then take the photo again.', pickers() + btn('anyway', 'Show the reading anyway'));
      if (v === 'poor') return failed('Mostly a guess', `The app is not sure of ${r.count} of the 64 squares. A better photo is quicker than correcting them: closer, from higher up, in good light, with the whole board in the frame.`, pickers() + btn('frame', 'Adjust the frame', 'crosshair') + btn('anyway', 'Show the reading anyway'));
      result();
    } catch (e) {
      if (run !== X.run || (e && e.kind === 'stopped')) return;
      stopWorker();
      if (e && e.kind === 'memory' || e instanceof RangeError) return failed('Too little memory', 'This device ran out of memory while reading the photo. Close other apps or tabs and try again.', btn('read', 'Try again', 'refresh-cw', 'primary') + btn('start', 'Back'));
      failed('The board reader did not start', 'This browser could not run the board reader. Try again, or use a current version of Chrome, Edge, Firefox or Safari.', btn('read', 'Try again', 'refresh-cw', 'primary') + btn('start', 'Back'));
    }
  }

  // ---------------------------------------------------------------- result: check and correct
  function result() {
    if (!X.res) return start();
    const ck = (k, t) => `<label class="se-ck"><input type="checkbox" data-ck="${k}"> <span>${t}</span></label>`;
    show('Check the position', `<p class="scan-sum" id="scSum" role="status"></p><div class="scan-main"><div id="scBoard" class="se-board scan-board" role="group" aria-label="The position that was read. Choose a square to change its piece."></div></div>` +
      `<div class="scan-side"><div class="scan-row">${btn('flip', 'Turn the board', 'refresh-cw')}${btn('start', 'New scan', 'camera')}</div>` +
      `<h2 id="scWho">Whose turn is it?</h2><div class="se-turn" role="radiogroup" aria-labelledby="scWho"><button type="button" role="radio" data-sc="side" data-turn="w"><i class="pc w"></i>White to move</button><button type="button" role="radio" data-sc="side" data-turn="b"><i class="pc b"></i>Black to move</button></div>` +
      `<div class="uibanner bad" id="scErr" role="alert" hidden></div>` +
      (X.photo ? '<figure class="scan-fig"><figcaption>Your photo</figcaption></figure>' : '') +
      `<details class="scan-more"><summary>Castling and board direction</summary><p class="sub">Castling is guessed from where the kings and rooks stand.</p><div class="se-castle">${ck('wK', 'White O-O')}${ck('wQ', 'White O-O-O')}${ck('bK', 'Black O-O')}${ck('bQ', 'Black O-O-O')}</div>` +
      `<p class="sub">If every piece is on the wrong side of the board, the app took the wrong corner for a1.</p>${btn('quarter', 'Turn the pieces a quarter', 'rotate-cw')}</details></div>` +
      `<div class="scan-foot">${btn('go', 'Analyse', '', 'primary')}</div>`, 'scan-two scan-res');
    if (X.photo) { // the framed part of the photo
      const p = X.photo, b = X.box, c = document.createElement('canvas'), f = C.fit((b[2] - b[0]) * p.width, (b[3] - b[1]) * p.height, 900); c.width = f.w; c.height = f.h; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Your photo of the board');
      c.getContext('2d').drawImage(p, b[0] * p.width, b[1] * p.height, (b[2] - b[0]) * p.width, (b[3] - b[1]) * p.height, 0, 0, f.w, f.h);
      X.root.querySelector('.scan-fig').appendChild(c);
    }
    paint();
  }
  function paint(focus) {
    const r = X.res, bd = el('scBoard'); if (!bd) return; let h = '';
    const many = C.tooMany(r.board); r.unsure = r.low.map((x, i) => (x || many[i]) && !r.seen[i]); // seen = the player chose the piece on it
    for (let v = 0; v < 64; v++) {
      const i = r.flip ? 63 - v : v, y = i >> 3, c = i & 7, p = r.board[i];
      h += `<button type="button" class="se-sq ${(y + c) % 2 ? 'd' : 'l'}${r.unsure[i] ? ' unsure' : ''}" data-sc="sq" data-i="${i}" aria-label="${S.squareName(i)}, ${p ? S.pieceName(p) : 'empty'}${r.unsure[i] ? ', not sure' : ''}">` +
        (p ? `<img src="${edImg(p)}" alt="" draggable="false" class="se-${p[1]}">` : '') + (r.unsure[i] ? '<b class="scan-q" aria-hidden="true">?</b>' : '') +
        (v % 8 === 0 ? `<span class="se-co r">${8 - y}</span>` : '') + (v >= 56 ? `<span class="se-co f">${'abcdefgh'[c]}</span>` : '') + '</button>';
    }
    bd.innerHTML = h;
    const L = r.unsure.map((u, i) => (u ? i : -1)).filter((i) => i >= 0);
    el('scSum').textContent = L.length ? `Not sure about ${L.length > 8 ? `${L.length} squares, marked "?"` : `${L.map(S.squareName).join(', ')} (marked "?")`}. Compare every square with the photo and tap the wrong ones.` : 'Compare every square with your photo. Tap a square to change its piece.';
    X.root.querySelectorAll('[data-turn]').forEach((x) => { const on = r.turn === x.dataset.turn; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
    const av = S.castleAvail(r.board), cs = S.deriveCastle(r.board, r.off);
    X.root.querySelectorAll('[data-ck]').forEach((x) => { const k = x.dataset.ck; x.checked = !!cs[k]; x.disabled = !av[k]; x.parentNode.classList.toggle('off', !av[k]); });
    say(C.problem(S, r.board, r.turn));
    if (focus != null) { const t = bd.querySelector(`[data-i="${focus}"]`); if (t) t.focus({ preventScroll: true }); }
  }
  function say(t) { const e = el('scErr'); if (!e || e.dataset.t === t) return; e.dataset.t = t; e.hidden = !t; e.innerHTML = t ? `${auIc('triangle-alert')}<span>${t}</span>` : ''; }
  function choose(i) {
    const r = X.res, now = r.board[i], name = S.squareName(i), one = (p) => `<button type="button" class="se-p${p === now ? ' on' : ''}" data-p="${p || ''}" aria-pressed="${p === now}" aria-label="${p ? S.pieceName(p) : 'Empty square'}" title="${p ? S.pieceName(p) : 'Empty square'}">${p ? `<img src="${edImg(p)}" alt="" draggable="false">` : 'Empty'}</button>`;
    modal({ title: `What is on ${name}?`, cls: 'scan-pick', kind: 'scanpick',
      html: (r.unsure[i] && !r.low[i] ? `<p class="sub">There are more ${S.pieceName(now)}s than at the start of a game, so one of them may be something else.</p>` : r.unsure[i] ? `<p class="sub">The app read ${now ? 'a ' + S.pieceName(now) : 'an empty square'}, but it could also be ${r.second[i] ? 'a ' + S.pieceName(r.second[i]) : 'empty'}.</p>` : '') +
        `<div class="scan-pal">${['w', 'b'].map((c) => PIECES.map((t) => one(c + t)).join('')).join('')}${one(null)}</div>`, buttons: [{ text: 'Cancel' }],
      init(b) { b.onclick = (e) => { const x = e.target.closest('.se-p'); if (!x) return; closeModal(); const bd = r.board.slice(); bd[i] = x.dataset.p || null; r.board = edOneKing(bd, i); r.seen[i] = true; paint(i); }; } });
  }
  function analyse() {
    const r = X.res, t = C.problem(S, r.board, r.turn) || (r.turn ? '' : 'Choose whose turn it is first.');
    if (t) { say(t); const e = r.turn || !/^Choose/.test(t) ? el('scErr') : el('scWho'); try { e.scrollIntoView({ block: 'center' }); } catch (x) {} return; }
    const fen = S.toFen({ board: r.board, turn: r.turn, castle: S.deriveCastle(r.board, r.off), ep: -1, half: 0, full: 1 }), ok = AnaCore.parseInput(fen);
    if (!ok.ok) return say(ok.error);
    close(); auHubClose(); anaLoadText(fen); auMetaSet({ w: '', b: '', res: '*' }); flipped = r.flip; render();
    toast('Position from your scan. "Scan a board" lets you correct it.');
  }

  window.ScanUI = { open, close, _x: X };
})();
