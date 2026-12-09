// vis/rewards.js: owned by the "rewards" visual task.
// window.Rewards = { confetti(), ring(done,total), badge(n,label), decorate() }
// confetti: ~1.2 s canvas burst, skipped under prefers-reduced-motion. ring/badge return HTML strings.
// decorate(): adds streak badges + the lesson progress ring to the Home tiles (.hd-tile) and the Learn bar.
//   Elements opt in with data-prog="done/total" (set by pages.js home() and coach-ui.js renderLearnBar()).
(function () {
  'use strict';
  const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const num = (v) => Math.max(0, Math.floor(+v || 0));

  // ---------- confetti ----------
  let busy = false;
  function confetti(opts) {
    if (busy || reduced() || !document.body) return false;
    const cv = document.createElement('canvas'); const ctx = cv.getContext && cv.getContext('2d'); if (!ctx) return false;
    busy = true;
    const o = opts || {}, dpr = Math.min(2, window.devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    cv.className = 'rw-confetti'; cv.setAttribute('aria-hidden', 'true');
    cv.width = W * dpr; cv.height = H * dpr; document.body.appendChild(cv); ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement), tok = (n, d) => (css.getPropertyValue(n) || '').trim() || d;
    const cols = [tok('--gold', '#f2b705'), tok('--green', '#81b64c'), '#ffffff', '#4aa3ff', '#e0443e', '#c78bff'];
    const n = o.count || (W < 500 ? 70 : 110), ox = o.x != null ? o.x : W / 2, oy = o.y != null ? o.y : H * 0.42, ps = [];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, sp = 6 + Math.random() * 9;
      ps.push({ x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, s: 5 + Math.random() * 5, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, round: i % 4 === 0 });
    }
    const DUR = 1200, t0 = performance.now();
    function frame(t) {
      const age = t - t0; ctx.clearRect(0, 0, W, H);
      if (age >= DUR) { cv.remove(); busy = false; return; }
      ctx.globalAlpha = age < DUR * 0.6 ? 1 : 1 - (age - DUR * 0.6) / (DUR * 0.4);
      for (const p of ps) {
        p.vy += 0.32; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2.4, 0, 6.283); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return true;
  }

  // ---------- progress ring (SVG string) ----------
  function ring(done, total, o) {
    o = o || {};
    const t = num(total), d = Math.min(num(done), t), size = o.size || 40, sw = o.stroke || 4, r = (size - sw) / 2, c = 2 * Math.PI * r;
    const f = t ? d / t : 0, label = o.label || (d + ' of ' + t + ' lessons done');
    return '<span class="rw-ring" role="img" aria-label="' + label + '" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" aria-hidden="true">' +
      '<circle class="rw-ring-bg" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + sw + '" fill="none"/>' +
      '<circle class="rw-ring-fg" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + sw + '" fill="none" stroke-linecap="round" ' +
      'stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - f)).toFixed(2) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/></svg>' +
      '<b class="rw-ring-t">' + (o.text != null ? o.text : Math.round(f * 100) + '%') + '</b></span>';
  }

  // ---------- streak badge (HTML string) ----------
  const FLAME = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M12 2c.6 3.2-1.2 5-2.6 6.6C8 10.2 7 11.7 7 14a5 5 0 0 0 10 0c0-1.6-.6-2.9-1.4-4 .1 1.4-.4 2.4-1.3 2.9.4-3.4-.9-7.6-2.3-10.9z"/></svg>';
  function badge(n, label) {
    n = num(n); const l = label || 'day streak';
    return '<span class="rw-badge" title="' + n + ' ' + l + '" aria-label="' + n + ' ' + l + '">' + FLAME + '<b>' + n + '</b></span>';
  }

  // ---------- streak data (read-only) ----------
  const getJSON = (k) => { try { return window.Store && Store.getJSON ? Store.getJSON(k, null) : JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const pad = (x) => (x < 10 ? '0' : '') + x;
  const dk = (d, p) => d.getFullYear() + '-' + (p ? pad(d.getMonth() + 1) : d.getMonth() + 1) + '-' + (p ? pad(d.getDate()) : d.getDate());
  function live(day, n, p) { const now = new Date(), y = new Date(now); y.setDate(y.getDate() - 1); return day && (day === dk(now, p) || day === dk(y, p)) ? num(n) : 0; }
  function puzzleStreak() { const m = getJSON('chessPuzzleMetaV1'), d = m && m.daily; return d ? live(d.last, d.streak, true) : 0; }
  function lessonStreak() { const p = getJSON('chessCoachProgress'), s = p && p.streak; return s && typeof s === 'object' ? live(String(s.day || ''), s.n, false) : 0; }

  function put(el, cls, html) { let x = el.querySelector(':scope > .' + cls); if (!html) { if (x) x.remove(); return; } if (!x) { x = document.createElement('span'); x.className = cls; el.appendChild(x); } if (x.innerHTML !== html) x.innerHTML = html; }
  function prog(el) { const m = /^(\d+)\/(\d+)$/.exec(el.getAttribute('data-prog') || ''); return m && +m[2] > 0 ? [+m[1], +m[2]] : null; }

  function decorate() {
    document.querySelectorAll('.hd-tile').forEach((tile) => {
      const href = tile.getAttribute('href') || '', isPz = /^puzzles\.html/.test(href), isLearn = !!tile.querySelector('#hdLearnSub');
      if (!isPz && !isLearn) return;
      tile.classList.add('rw-tile');
      const n = isPz ? puzzleStreak() : lessonStreak();
      put(tile, 'rw-slot-badge', n > 0 ? badge(n, isPz ? 'day puzzle streak' : 'day lesson streak') : '');
      const pr = isLearn && prog(tile);
      put(tile, 'rw-slot-ring', pr ? ring(pr[0], pr[1]) : '');
    });
    const bar = document.getElementById('learnBar'), pr = bar && prog(bar), title = bar && bar.querySelector('.lb-title');
    if (title && pr) { title.classList.add('rw-lb'); put(title, 'rw-slot-ring', ring(pr[0], pr[1], { size: 34, stroke: 3.5 })); }
  }

  window.Rewards = { confetti, ring, badge, decorate, puzzleStreak, lessonStreak };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decorate); else decorate();
  window.addEventListener('pageshow', decorate);
})();
