// Puzzles: XP / levels / achievements / daily streak / rush best / confetti / toast / sheet helper.
// Plain script, exposes window.PZProg and window.PZUI. Storage key chessPuzzleMetaV1 (never touches chessPuzzlesV1).
(function () {
  'use strict';
  const KEY = 'chessPuzzleMetaV1';
  const $ = (id) => document.getElementById(id);
  const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = {};
    d.xp = +d.xp || 0; d.badges = d.badges || {}; d.themes = d.themes || {};
    d.daily = d.daily || { last: '', streak: 0, best: 0, count: 0 };
    d.rush = d.rush || { best: 0, plays: 0 };
    d.maxStreak = +d.maxStreak || 0; d.solves = +d.solves || 0;
    return d;
  }
  let m = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* ignore */ } };

  const ic = (n, c) => (typeof Icon === 'function' ? Icon(n, c) : ''); // Lucide icon by name (icons.js)
  const BADGES = [
    { id: 'first', icon: 'star', name: 'First solve', desc: 'Solve your first puzzle.' },
    { id: 'streak5', icon: 'flame', name: 'On fire', desc: 'Solve 5 puzzles in a row.' },
    { id: 'streak10', icon: 'zap', name: 'Unstoppable', desc: 'Solve 10 puzzles in a row.' },
    { id: 'master', icon: 'medal', name: 'Theme master', desc: 'Solve 10 puzzles of one theme cleanly.' },
    { id: 'daily7', icon: 'calendar', name: 'Daily habit', desc: 'Solve the daily puzzle 7 days in a row.' },
    { id: 'rush10', icon: 'flag', name: 'Rush hour', desc: 'Score 10 or more in Puzzle Rush.' }
  ];
  const levelOf = (xp) => 1 + Math.floor(Math.sqrt(xp / 40));
  const startXP = (L) => 40 * (L - 1) * (L - 1);

  // ---------- toast ----------
  let toastT = 0;
  function toast(text, icon) {
    const el = $('pzToast'); if (!el) return;
    el.textContent = '';
    if (icon) { const i = document.createElement('span'); i.className = 'ic'; i.setAttribute('aria-hidden', 'true'); i.innerHTML = ic(icon); el.appendChild(i); }
    el.appendChild(document.createTextNode(text));
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3200);
  }
  const queue = [];
  function unlock(id, extra) {
    if (m.badges[id]) return false;
    m.badges[id] = Date.now(); save();
    const b = BADGES.find((x) => x.id === id);
    queue.push({ text: 'Achievement unlocked: ' + b.name + (extra ? ' (' + extra + ')' : ''), icon: b.icon });
    flushToasts(); return true;
  }
  let flushing = false;
  function flushToasts() {
    if (flushing) return; flushing = true;
    const next = () => { const t = queue.shift(); if (!t) { flushing = false; return; } toast(t.text, t.icon); confetti(); setTimeout(next, 3400); };
    setTimeout(next, 900);
  }

  // ---------- confetti ----------
  function confetti(n) {
    if (reduced()) return;
    const cv = $('pzFx'); if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.width = innerWidth * dpr, H = cv.height = innerHeight * dpr;
    const cols = ['#81b64c', '#f6c945', '#e0443e', '#4aa3ff', '#ffffff', '#c78bff'];
    const ps = []; n = n || 110;
    for (let i = 0; i < n; i++) ps.push({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .45, vx: (Math.random() - .5) * 14 * dpr, vy: (-Math.random() * 14 - 4) * dpr, r: (4 + Math.random() * 5) * dpr, c: cols[i % cols.length], a: Math.random() * 6, va: (Math.random() - .5) * .4 });
    const t0 = performance.now(); cv.hidden = false;
    (function frame(t) {
      const age = t - t0; ctx.clearRect(0, 0, W, H);
      if (age > 2200) { cv.hidden = true; return; }
      ps.forEach((p) => { p.vy += .35 * dpr; p.x += p.vx; p.y += p.vy; p.a += p.va; ctx.save(); ctx.globalAlpha = Math.max(0, 1 - age / 2200); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 3, p.r, p.r * .6); ctx.restore(); });
      requestAnimationFrame(frame);
    })(t0);
  }
  const sound = (k) => { try { if (typeof window.sfx === 'function') window.sfx(k); } catch (e) { /* ignore */ } };

  // ---------- dates / daily ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const dkey = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dkey(d); };
  function dailyStreak() { const d = m.daily; return d.last === dkey() || d.last === yesterday() ? d.streak : 0; }
  const dailyDone = () => m.daily.last === dkey();
  function noteDaily() {
    const d = m.daily, t = dkey(); if (d.last === t) return d.streak;
    d.streak = d.last === yesterday() ? d.streak + 1 : 1; d.last = t; d.best = Math.max(d.best, d.streak); d.count++;
    save(); if (d.streak >= 7) unlock('daily7'); return d.streak;
  }
  function addXP(n) {
    const before = levelOf(m.xp); m.xp += Math.max(0, Math.round(n)); save();
    const after = levelOf(m.xp);
    if (after > before) { queue.push({ text: 'Level up! You are now level ' + after, icon: 'party-popper' }); flushToasts(); }
    return after > before;
  }
  function noteSolve(o) { // o: {tags:[], clean:bool, streak:n}
    m.solves++; if (o.streak > m.maxStreak) m.maxStreak = o.streak;
    unlock('first');
    if (o.streak >= 5) unlock('streak5');
    if (o.streak >= 10) unlock('streak10');
    if (o.clean) (o.tags || []).forEach((t) => { m.themes[t] = (m.themes[t] || 0) + 1; if (m.themes[t] === 10) unlock('master', t); });
    save();
  }
  function noteRush(score) {
    m.rush.plays++; const nb = score > m.rush.best; if (nb) m.rush.best = score; save();
    if (score >= 10) unlock('rush10'); return nb;
  }
  const info = () => { const L = levelOf(m.xp), a = startXP(L), b = startXP(L + 1); return { xp: m.xp, level: L, into: m.xp - a, need: b - a }; };

  // ---------- sheet helper (focus management; Escape closes topmost) ----------
  const stack = [];
  const focusables = (el) => Array.from(el.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter((x) => !x.closest('[hidden]'));
  function open(el, opener, modal) {
    if (!el) return; el.hidden = false;
    stack.push({ el, opener: opener || document.activeElement, modal: modal !== false });
    const f = el.querySelector('[data-autofocus]') || focusables(el)[0]; if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function close(el, restore) {
    if (!el) return; el.hidden = true;
    const i = stack.findIndex((s) => s.el === el); if (i < 0) return;
    const s = stack.splice(i, 1)[0];
    if (restore !== false && s.opener && document.contains(s.opener) && !s.opener.disabled) try { s.opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  document.addEventListener('keydown', (e) => {
    const top = stack[stack.length - 1]; if (!top) return;
    if (e.key === 'Escape') { e.preventDefault(); top.el.dispatchEvent(new CustomEvent('pz-dismiss')); return; }
    if (e.key === 'Tab' && top.modal) {
      const f = focusables(top.el); if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === a || !top.el.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (document.activeElement === z || !top.el.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
    }
  });

  // ---------- progress sheet ----------
  function renderSheet() {
    const el = $('pzProg'); if (!el) return;
    const i = info(), pct = Math.max(2, Math.round(i.into / i.need * 100));
    const bs = BADGES.map((b) => { const on = !!m.badges[b.id]; return '<li class="pz-badgeitem' + (on ? ' on' : '') + '"><span class="ic" aria-hidden="true">' + ic(b.icon) + '</span><span><b>' + b.name + '</b><small>' + b.desc + '</small></span><span class="st">' + (on ? 'Unlocked' : 'Locked') + '</span></li>'; }).join('');
    const top = Object.keys(m.themes).sort((a, b) => m.themes[b] - m.themes[a]).slice(0, 5)
      .map((t) => '<li><span>' + (window.PZ && PZ.tagLabel ? PZ.tagLabel(t) : t) + '</span><b>' + m.themes[t] + '/10</b></li>').join('');
    el.querySelector('.pz-sbody').innerHTML =
      '<div class="pz-lvl"><div class="pz-lvbadge" aria-hidden="true">' + i.level + '</div><div class="grow"><b>Level ' + i.level + '</b><div class="pz-xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="' + i.need + '" aria-valuenow="' + i.into + '"><i style="width:' + pct + '%"></i></div><small>' + i.into + ' / ' + i.need + ' XP to next level</small></div></div>' +
      '<div class="pz-kv"><div><b>' + m.solves + '</b><span>Solved</span></div><div><b>' + m.maxStreak + '</b><span>Best streak</span></div><div><b>' + ic('flame') + ' ' + dailyStreak() + '</b><span>Daily streak</span></div><div><b>' + m.rush.best + '</b><span>Rush best</span></div></div>' +
      '<h3>Achievements</h3><ul class="pz-badgelist">' + bs + '</ul>' + (top ? '<h3>Theme progress</h3><ul class="pz-themeprog">' + top + '</ul>' : '');
  }
  function openSheet(opener) { renderSheet(); open($('pzProg'), opener); }

  window.PZProg = { BADGES, addXP, noteSolve, noteDaily, noteRush, dailyStreak, dailyDone, info, toast, confetti, sound, openSheet, renderSheet, unlock, dkey, data: () => m, reduced };
  window.PZUI = { open, close, focusables };
  document.addEventListener('DOMContentLoaded', () => {
    const s = $('pzProg'); if (!s) return;
    const done = () => close(s);
    s.addEventListener('pz-dismiss', done);
    s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) done(); });
  });
})();
