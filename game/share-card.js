// share-card.js: ShareCard (IMPROVEMENTS-PLAN.md item 12, Contract C).
// ShareCard.open({ title, white, black, result, outcome, accYou, accOpp, counts:{brilliant,...} (your side), best:{san,kind}|null, date, src })
//   -> renders a 1080x1350 PNG on a canvas and shows it in an accessible dialog with Share (Web Share API, files) / Download / Close.
// ShareCard.render(data) -> Promise<HTMLCanvasElement>. No network: only the local icons/moves/*.png art and system/self-hosted fonts.
(function (root) {
  'use strict';
  const W = 1080, H = 1350;
  const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, "Noto Naskh Arabic", sans-serif';
  const CLS = [ // shown in two rows of four
    { k: 'brilliant', img: 'brilliant', label: 'Brilliant', c: '#26c2a3' },
    { k: 'great', img: 'great', label: 'Great', c: '#5c8bd6' },
    { k: 'best', img: 'best', label: 'Best', c: '#81b64c' },
    { k: 'excellent', img: 'excellent', label: 'Excellent', c: '#96bc4b' },
    { k: 'inacc', img: 'inaccuracy', label: 'Inaccuracy', c: '#f2c14a' },
    { k: 'mistake', img: 'mistake', label: 'Mistake', c: '#e8932a' },
    { k: 'miss', img: 'miss', label: 'Miss', c: '#ee6b55' },
    { k: 'blunder', img: 'blunder', label: 'Blunder', c: '#d23a35' },
  ];
  const KIND = { brilliant: 'Brilliant', great: 'Great move', best: 'Best move', excellent: 'Excellent', good: 'Good', book: 'Book', inacc: 'Inaccuracy', inaccuracy: 'Inaccuracy', mistake: 'Mistake', miss: 'Miss', blunder: 'Blunder' };
  const IMG_OF = { inacc: 'inaccuracy' };
  const P = { bg0: '#141a33', bg1: '#24204a', bg2: '#0e3a45', panel: 'rgba(255,255,255,0.065)', line: 'rgba(255,255,255,0.10)', fg: '#f4f2ee', dim: '#b9b8c9', gold: '#f5c451', win: '#7fd38a', loss: '#f08a7e', draw: '#c9c7d6' };

  const imgCache = {};
  function loadImg(name) {
    if (imgCache[name]) return imgCache[name];
    imgCache[name] = new Promise((res) => {
      const im = new Image(); let done = false;
      const fin = (v) => { if (!done) { done = true; res(v); } };
      im.onload = () => fin(im.naturalWidth ? im : null); im.onerror = () => fin(null);
      setTimeout(() => fin(null), 4000);
      im.src = 'icons/moves/' + name + '.png';
    });
    return imgCache[name];
  }
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const fmtAcc = (v) => { v = num(v); return v == null ? '–' : (Math.round(v * 10) / 10).toFixed(1); };
  function dateOf(d) {
    if (d == null || d === '') return new Date();
    const x = typeof d === 'number' ? new Date(d) : new Date(String(d));
    return isNaN(x) ? null : x;
  }
  function dateText(d) { const x = dateOf(d); if (!x) return String(d || ''); try { return x.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return x.toDateString(); } }
  function fileDate(d) { const x = dateOf(d) || new Date(); const p = (n) => (n < 10 ? '0' : '') + n; return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate()); }
  function srcText(s) {
    s = String(s || '').trim(); const l = s.toLowerCase();
    if (!s || l === 'local' || l === 'bot' || l === 'two') return 'Played in Chess Mate';
    if (l === 'chess.com') return 'chess.com game';
    if (l === 'lichess') return 'Lichess game';
    if (l === 'pgn') return 'PGN import';
    return s;
  }
  function headline(d) {
    if (d.title) return String(d.title);
    const o = d.outcome, vs = d.white && d.black ? d.white + ' vs ' + d.black : '';
    return o === 'win' ? 'Win' : o === 'loss' ? 'Loss' : o === 'draw' ? 'Draw' : (vs || 'Game review');
  }

  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function panel(ctx, x, y, w, h) { rr(ctx, x, y, w, h, 36); ctx.fillStyle = P.panel; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 2; ctx.stroke(); }
  function fit(ctx, text, maxW, size, weight) { // shrink to fit, then ellipsis
    text = String(text); let s = size;
    for (; s > size * 0.6; s -= 2) { ctx.font = weight + ' ' + s + 'px ' + FONT; if (ctx.measureText(text).width <= maxW) return text; }
    ctx.font = weight + ' ' + s + 'px ' + FONT;
    while (text.length > 1 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
    return text + '…';
  }

  async function render(d) {
    d = d || {};
    try { if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch (e) {}
    const imgs = {}; await Promise.all(CLS.map((c) => loadImg(c.img).then((im) => { imgs[c.k] = im; })));
    const bk = d.best && d.best.kind ? String(d.best.kind) : null;
    const bestImg = bk ? await loadImg(IMG_OF[bk] || bk) : null;

    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    // background
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, P.bg0); g.addColorStop(0.55, P.bg1); g.addColorStop(1, P.bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.85, 120, 10, W * 0.85, 120, 620); glow.addColorStop(0, 'rgba(245,196,81,0.18)'); glow.addColorStop(1, 'rgba(245,196,81,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    const glow2 = ctx.createRadialGradient(80, H - 80, 10, 80, H - 80, 700); glow2.addColorStop(0, 'rgba(38,194,163,0.16)'); glow2.addColorStop(1, 'rgba(38,194,163,0)');
    ctx.fillStyle = glow2; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';

    // header: app name + date
    ctx.fillStyle = P.gold; ctx.font = '700 56px ' + FONT; ctx.textAlign = 'left'; ctx.fillText('♚', 64, 118);
    ctx.fillStyle = P.fg; ctx.font = '700 44px ' + FONT; ctx.fillText('Chess Mate', 132, 112);
    ctx.fillStyle = P.dim; ctx.font = '500 32px ' + FONT; ctx.textAlign = 'right'; ctx.fillText(fit(ctx, dateText(d.date), 420, 32, '500'), W - 64, 110);

    // headline
    const oc = d.outcome === 'win' ? P.win : d.outcome === 'loss' ? P.loss : d.outcome === 'draw' ? P.draw : P.fg;
    ctx.textAlign = 'left'; ctx.fillStyle = oc;
    ctx.fillText(fit(ctx, headline(d), W - 128, 84, '800'), 64, 250);
    const sub = [d.white && d.black ? d.white + ' vs ' + d.black : '', d.result && d.result !== '*' ? d.result.replace('1/2-1/2', '½-½') : ''].filter(Boolean).join('  ·  ');
    if (sub) { ctx.fillStyle = P.dim; ctx.fillText(fit(ctx, sub, W - 128, 34, '500'), 64, 308); }

    // accuracy panel
    panel(ctx, 64, 350, W - 128, 330);
    ctx.textAlign = 'center';
    ctx.fillStyle = P.dim; ctx.font = '600 30px ' + FONT; ctx.fillText('YOUR ACCURACY', 64 + 330, 420);
    ctx.fillStyle = P.fg; ctx.font = '800 190px ' + FONT; ctx.fillText(fmtAcc(d.accYou), 64 + 330, 600);
    ctx.strokeStyle = P.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(720, 400); ctx.lineTo(720, 630); ctx.stroke();
    ctx.fillStyle = P.dim; ctx.font = '600 28px ' + FONT; ctx.fillText('OPPONENT', 868, 470);
    ctx.fillStyle = P.dim; ctx.font = '700 92px ' + FONT; ctx.fillText(fmtAcc(d.accOpp), 868, 572);
    // accuracy bar
    const a = num(d.accYou);
    rr(ctx, 124, 632, 540, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
    if (a != null) { rr(ctx, 124, 632, Math.max(14, 540 * Math.max(0, Math.min(100, a)) / 100), 14, 7); ctx.fillStyle = P.gold; ctx.fill(); }

    // classification counts
    panel(ctx, 64, 712, W - 128, 384);
    const counts = d.counts || {}, cw = (W - 128) / 4;
    CLS.forEach((c, i) => {
      const col = i % 4, row = (i / 4) | 0, cx = 64 + cw * col + cw / 2, top = 740 + row * 178, sz = 76;
      const im = imgs[c.k];
      if (im) ctx.drawImage(im, cx - sz / 2, top, sz, sz);
      else { rr(ctx, cx - sz / 2, top, sz, sz, 20); ctx.fillStyle = c.c; ctx.fill(); }
      const n = Math.max(0, Number(counts[c.k]) | 0);
      ctx.fillStyle = n ? P.fg : 'rgba(244,242,238,0.45)'; ctx.font = '800 46px ' + FONT; ctx.textAlign = 'center';
      ctx.fillText(String(n), cx, top + sz + 50);
      ctx.fillStyle = c.c; ctx.font = '600 24px ' + FONT; ctx.fillText(c.label, cx, top + sz + 82);
    });

    // best move line
    panel(ctx, 64, 1124, W - 128, 120);
    ctx.textAlign = 'left';
    if (d.best && d.best.san) {
      let x = 100;
      if (bestImg) { ctx.drawImage(bestImg, x, 1148, 72, 72); x += 96; }
      else if (bk) { const cc = (CLS.find((c) => c.k === bk || c.img === bk) || { c: P.gold }).c; rr(ctx, x, 1148, 72, 72, 18); ctx.fillStyle = cc; ctx.fill(); x += 96; }
      ctx.fillStyle = P.dim; ctx.font = '600 28px ' + FONT; ctx.fillText((KIND[bk] || 'Best move').toUpperCase(), x, 1176);
      ctx.fillStyle = P.fg; ctx.fillText(fit(ctx, String(d.best.san), W - 128 - (x - 64) - 40, 46, '800'), x, 1226);
    } else {
      ctx.fillStyle = P.dim; ctx.font = '600 34px ' + FONT; ctx.fillText('Every move reviewed', 100, 1196);
    }

    // footer
    ctx.textAlign = 'left'; ctx.fillStyle = P.dim; ctx.fillText(fit(ctx, srcText(d.src), 600, 30, '500'), 64, 1302);
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(244,242,238,0.55)'; ctx.font = '500 26px ' + FONT; ctx.fillText('Reviewed with Chess Mate', W - 64, 1302);
    return cv;
  }

  // ---------- dialog ----------
  const CSS = `
.sc-back{ position:fixed; inset:0; z-index:80; background:rgba(0,0,0,.66); display:flex; align-items:center; justify-content:center; padding:max(10px,env(safe-area-inset-top)) 10px max(10px,env(safe-area-inset-bottom)); box-sizing:border-box; }
.sc-card{ background:var(--panel2,#2b2926); color:var(--fg,#ececec); border:1px solid var(--line,#3a3733); border-radius:18px; padding:16px; max-width:min(460px,100%); max-height:100%; display:flex; flex-direction:column; gap:12px; box-sizing:border-box; box-shadow:0 20px 50px rgba(0,0,0,.45); }
.sc-card h2{ margin:0; font-size:18px; }
.sc-prev{ flex:1 1 auto; min-height:0; display:flex; justify-content:center; }
.sc-prev img{ max-width:100%; max-height:min(64vh,560px); width:auto; height:auto; border-radius:12px; display:block; aspect-ratio:1080/1350; background:#1b1f3b; }
.sc-wait{ color:var(--dim,#a7a6a2); padding:40px 0; text-align:center; }
.sc-btns{ display:flex; gap:8px; flex-wrap:wrap; }
.sc-btns button{ flex:1 1 0; font:inherit; font-weight:700; border:0; border-radius:10px; padding:11px 12px; min-height:44px; cursor:pointer; background:var(--line,#3a3733); color:var(--fg,#ececec); display:inline-flex; align-items:center; justify-content:center; gap:6px; }
.sc-btns button.pri{ background:var(--accent,#81b64c); color:var(--on-accent,#14230b); }
.sc-btns button[disabled]{ opacity:.5; cursor:default; } .sc-btns button[hidden]{ display:none; }
`;
  function injectCSS() { if (document.getElementById('shareCardCss')) return; const s = document.createElement('style'); s.id = 'shareCardCss'; s.textContent = CSS; document.head.appendChild(s); }
  const ic = (n) => (root.Icon ? root.Icon(n) : '');
  let openDlg = null;

  function close() {
    if (!openDlg) return;
    const o = openDlg; openDlg = null;
    o.back.remove(); root.removeEventListener('keydown', o.key, true);
    if (o.url) URL.revokeObjectURL(o.url);
    if (o.ret && o.ret.focus && document.contains(o.ret)) { try { o.ret.focus(); } catch (e) {} }
  }

  function open(data) {
    close(); injectCSS();
    data = data || {};
    const ret = document.activeElement;
    const back = document.createElement('div'); back.className = 'sc-back';
    back.innerHTML = `<div class="sc-card" role="dialog" aria-modal="true" aria-labelledby="scTitle"><h2 id="scTitle">Share your game</h2>
<div class="sc-prev"><div class="sc-wait" role="status">Making your card…</div></div>
<div class="sc-btns"><button type="button" class="pri" id="scShare" hidden>${ic('share-2')} Share</button><button type="button" id="scDl" disabled>${ic('download')} Download</button><button type="button" id="scClose">${ic('x')} Close</button></div></div>`;
    document.body.appendChild(back);
    const card = back.querySelector('.sc-card');
    const o = { back, ret, url: null, key: null };
    o.key = (e) => {
      if (!openDlg || openDlg !== o) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key === 'Tab') {
        e.stopImmediatePropagation(); // topmost dialog: keep page-level focus traps (e.g. the coach picker) out of it
        const f = [...card.querySelectorAll('button:not([hidden]):not([disabled])')]; if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
      }
    };
    root.addEventListener('keydown', o.key, true); // window capture runs before any document-level handler
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    openDlg = o;
    const closeB = back.querySelector('#scClose'), dl = back.querySelector('#scDl'), sh = back.querySelector('#scShare');
    closeB.onclick = close; closeB.focus();
    const fname = 'chess-mate-' + fileDate(data.date) + '.png';

    return render(data).then((cv) => new Promise((res) => cv.toBlob((b) => res({ cv, b }), 'image/png'))).then(({ cv, b }) => {
      if (openDlg !== o) return null;
      if (!b) throw new Error('toBlob failed');
      o.url = URL.createObjectURL(b);
      const im = new Image(); im.src = o.url; im.width = 1080; im.height = 1350;
      im.alt = 'Share card: ' + headline(data) + '. Your accuracy ' + fmtAcc(data.accYou) + ', opponent ' + fmtAcc(data.accOpp) + '.';
      const pv = back.querySelector('.sc-prev'); pv.innerHTML = ''; pv.appendChild(im);
      dl.disabled = false;
      dl.onclick = () => { const a = document.createElement('a'); a.href = o.url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); };
      let file = null; try { file = new File([b], fname, { type: 'image/png' }); } catch (e) {}
      const can = !!(file && navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })());
      if (can) {
        sh.hidden = false;
        sh.onclick = () => {
          navigator.share({ files: [file], title: 'Chess Mate: ' + headline(data), text: headline(data) + ' · accuracy ' + fmtAcc(data.accYou) })
            .catch((e) => { if (e && e.name !== 'AbortError' && root.Shell && Shell.toast) Shell.toast('Could not share. Try Download.'); });
        };
        sh.focus();
      } else dl.focus();
      o.blob = b; o.canvas = cv;
      return { blob: b, filename: fname, canvas: cv };
    }).catch(() => {
      if (openDlg !== o) return null;
      const pv = back.querySelector('.sc-prev'); pv.innerHTML = '<div class="sc-wait" role="alert">Could not make the image on this device.</div>';
      return null;
    });
  }

  root.ShareCard = { open, close, render, _srcText: srcText, _fileDate: fileDate };
})(typeof window !== 'undefined' ? window : this);
