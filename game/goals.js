// goals.js: daily goal + streak (IMPROVEMENTS-PLAN.md item 10, Contract B).
// Listens to window 'chess:goal' events ({detail:{kind}}, kind = analysis | puzzle | mistake | game | lesson) on every page,
// keeps today's counts in localStorage 'chessGoals', and renders the "Today's goal" card into <div id="dailyGoal"> (home).
// Pure logic lives in Goals.core (dates are local calendar days from an injected now(), so tests are time-zone safe).
(function (root) {
  'use strict';
  const KEY = 'chessGoals', HIST_DAYS = 60;
  const KINDS = ['analysis', 'puzzle', 'mistake', 'game', 'lesson'];
  const DEFAULT_TARGETS = { analysis: 1, puzzle: 3, game: 1 };
  const TARGET_KEYS = ['analysis', 'puzzle', 'game'];

  // ---------- pure core ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  function dayKey(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDay(k) { const p = String(k).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); } // noon: DST safe
  function addDays(k, n) { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); }
  const clampT = (v, dflt) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(0, Math.min(10, v)) : dflt; };
  const zeroCounts = () => ({ analysis: 0, puzzle: 0, mistake: 0, game: 0, lesson: 0 });

  function normalize(raw, today) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const t = s.targets && typeof s.targets === 'object' ? s.targets : {};
    const out = {
      v: 1,
      day: typeof s.day === 'string' ? s.day : today,
      counts: zeroCounts(),
      targets: { analysis: clampT(t.analysis, DEFAULT_TARGETS.analysis), puzzle: clampT(t.puzzle, DEFAULT_TARGETS.puzzle), game: clampT(t.game, DEFAULT_TARGETS.game) },
      off: !!s.off,
      streak: Math.max(0, s.streak | 0), best: Math.max(0, s.best | 0),
      lastDone: typeof s.lastDone === 'string' ? s.lastDone : null,
      history: {},
    };
    if (s.counts && typeof s.counts === 'object') KINDS.forEach((k) => { out.counts[k] = Math.max(0, s.counts[k] | 0); });
    if (s.history && typeof s.history === 'object') Object.keys(s.history).forEach((k) => { if (/^\d{4}-\d\d-\d\d$/.test(k) && s.history[k]) out.history[k] = true; });
    if (out.best < out.streak) out.best = out.streak;
    return rollover(out, today);
  }
  function trimHistory(h, today) { const min = addDays(today, -(HIST_DAYS - 1)), o = {}; Object.keys(h).forEach((k) => { if (k >= min && k <= today) o[k] = true; }); return o; }
  function rollover(s, today) { // new local day: reset counts; the streak itself is evaluated lazily by currentStreak()
    if (s.day !== today) { s.day = today; s.counts = zeroCounts(); }
    s.history = trimHistory(s.history, today);
    return s;
  }
  const progress = (s, k) => (k === 'puzzle' ? s.counts.puzzle + s.counts.mistake : s.counts[k]); // mistakes count as puzzles
  function isComplete(s) {
    if (s.off) return false;
    const ks = TARGET_KEYS.filter((k) => s.targets[k] > 0);
    return ks.length > 0 && ks.every((k) => progress(s, k) >= s.targets[k]);
  }
  function evaluate(s, today) { // marks today done once; returns true if it just completed
    if (s.history[today] || !isComplete(s)) return false;
    s.history[today] = true;
    s.streak = s.lastDone === addDays(today, -1) ? s.streak + 1 : (s.lastDone === today ? s.streak : 1);
    s.lastDone = today; if (s.streak > s.best) s.best = s.streak;
    return true;
  }
  function apply(s, kind, today, n) {
    rollover(s, today);
    if (KINDS.indexOf(kind) < 0) return false;
    s.counts[kind] += n == null ? 1 : n;
    return evaluate(s, today);
  }
  function setDerived(s, kind, v, today) { rollover(s, today); if (v > s.counts[kind]) s.counts[kind] = v; return evaluate(s, today); }
  function currentStreak(s, today) { return s.lastDone === today || s.lastDone === addDays(today, -1) ? s.streak : 0; }
  function week(s, today) { const o = []; for (let i = 6; i >= 0; i--) { const k = addDays(today, -i); o.push({ day: k, done: !!s.history[k], today: i === 0 }); } return o; }

  const core = { KEY, KINDS, DEFAULT_TARGETS, dayKey, addDays, normalize, rollover, trimHistory, progress, isComplete, evaluate, apply, setDerived, currentStreak, week };

  // ---------- browser layer ----------
  const hasWin = typeof window !== 'undefined' && typeof document !== 'undefined';
  let nowFn = () => new Date();
  const today = () => dayKey(nowFn());
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function load() { let raw = null; try { const l = ls(); raw = l && JSON.parse(l.getItem(KEY) || 'null'); } catch (e) {} return normalize(raw, today()); }
  function save(s) { try { const l = ls(); if (l) l.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  function derive(s) { // storage fallbacks, so a missed event is not fatal
    const t = today(); let done = false;
    try {
      const h = root.Store && Store.history ? Store.history.list() : [];
      const g = h.filter((r) => r && r.mode !== 'import' && r.date && dayKey(r.date) === t).length;
      done = setDerived(s, 'game', g, t) || done;
    } catch (e) {}
    try {
      const l = ls(), idx = l ? JSON.parse(l.getItem('chessAnaIdx') || '[]') : [];
      const a = Array.isArray(idx) ? idx.filter((x) => x && x.t && dayKey(x.t) === t).length : 0;
      done = setDerived(s, 'analysis', a, t) || done;
    } catch (e) {}
    return done;
  }
  function celebrate(s) {
    const n = currentStreak(s, today());
    const msg = "Daily goal complete! " + (n > 1 ? n + '-day streak.' : 'Streak started.');
    try { if (root.Shell && Shell.toast) Shell.toast(msg); } catch (e) {}
    try { if (typeof root.sfx === 'function') root.sfx('win'); } catch (e) {}
    try { root.dispatchEvent(new CustomEvent('chess:goal-complete', { detail: { streak: n } })); } catch (e) {}
  }
  function record(kind, n) {
    const s = load(); derive(s);
    const done = apply(s, kind, today(), n); save(s);
    if (done) celebrate(s);
    render();
    return s;
  }
  function setTargets(t, off) {
    const s = load();
    TARGET_KEYS.forEach((k) => { if (t && k in t) s.targets[k] = clampT(t[k], s.targets[k]); });
    if (off != null) s.off = !!off;
    const done = evaluate(s, today()); save(s); if (done) celebrate(s); render(); return s;
  }

  // ---------- widget ----------
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n, cls) => (root.Icon ? root.Icon(n, cls) : '');
  const CSS = `
.dg-card{ position:relative; max-width:1000px; margin:20px auto; padding:18px 20px; border-radius:18px; background:var(--panel2); border:1px solid var(--line); color:var(--fg); box-sizing:border-box; }
.dg-head{ display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.dg-head h2{ margin:0; font-size:20px; flex:1; min-width:0; text-align:left; }
.dg-done{ color:var(--accent); font-weight:700; font-size:14px; display:inline-flex; align-items:center; gap:4px; }
.dg-gear{ border:0; background:none; color:var(--dim); width:44px; height:44px; border-radius:10px; cursor:pointer; font-size:20px; display:inline-flex; align-items:center; justify-content:center; }
.dg-gear:hover{ color:var(--fg); background:var(--line); }
.dg-body{ display:flex; gap:18px; align-items:center; flex-wrap:wrap; margin-top:10px; }
.dg-rings{ display:flex; gap:14px; flex:1 1 300px; justify-content:space-around; list-style:none; margin:0; padding:0; }
.dg-ring{ display:flex; flex-direction:column; align-items:center; gap:4px; font-size:13px; color:var(--dim); text-align:center; min-width:72px; }
.dg-ring svg{ width:76px; height:76px; display:block; }
.dg-ring .bg{ stroke:var(--line); } .dg-ring .fg{ stroke:var(--accent); transition:stroke-dashoffset .6s ease; }
.dg-ring text{ fill:var(--fg); font:700 17px system-ui,-apple-system,"Segoe UI",sans-serif; }
.dg-ring.ok b{ color:var(--accent); } .dg-ring b{ color:var(--fg); font-size:14px; }
.dg-ring.off{ opacity:.55; }
.dg-streak{ flex:1 1 220px; display:flex; flex-direction:column; gap:8px; align-items:flex-start; }
.dg-fl{ display:flex; align-items:center; gap:8px; font-size:15px; color:var(--dim); }
.dg-fl .lc{ width:30px; height:30px; color:#f28a34; } .dg-fl.cold .lc{ color:var(--dim); opacity:.6; }
.dg-fl b{ font-size:26px; color:var(--fg); }
.dg-week{ display:flex; gap:8px; list-style:none; margin:0; padding:0; }
.dg-week li{ display:flex; flex-direction:column; align-items:center; gap:3px; font-size:11px; color:var(--dim); }
.dg-dot{ width:16px; height:16px; border-radius:50%; border:2px solid var(--line); box-sizing:border-box; }
.dg-dot.on{ background:var(--accent); border-color:var(--accent); } .dg-week li.today .dg-dot{ outline:2px solid var(--dim); outline-offset:2px; }
.dg-links{ display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; }
.dg-links a{ display:inline-flex; align-items:center; gap:6px; padding:9px 12px; border-radius:10px; background:var(--line); color:var(--fg); text-decoration:none; font-weight:600; font-size:14px; min-height:44px; box-sizing:border-box; }
.dg-links a:hover{ filter:brightness(1.15); }
.dg-pop{ scroll-margin-bottom:calc(var(--tabh, 0px) + 12px); position:absolute; right:12px; top:56px; z-index:5; background:var(--panel2); border:1px solid var(--line); border-radius:14px; padding:14px; box-shadow:0 10px 30px rgba(0,0,0,.35); width:250px; max-width:calc(100% - 24px); box-sizing:border-box; }
.dg-pop h3{ margin:0 0 8px; font-size:15px; }
.dg-pop label{ display:flex; align-items:center; justify-content:space-between; gap:10px; margin:4px 0; min-height:44px; font-size:14px; }
.dg-pop input[type=checkbox]{ width:24px; height:24px; accent-color:var(--accent); }
.dg-pop input[type=number]{ width:64px; min-height:44px; box-sizing:border-box; font:inherit; font-size:16px; padding:6px; border-radius:8px; border:1px solid var(--line); background:var(--bg,transparent); color:var(--fg); }
.dg-pop .row{ display:flex; gap:8px; justify-content:flex-end; margin-top:10px; }
.dg-pop button{ min-height:44px; font:inherit; font-weight:600; border:0; border-radius:8px; padding:8px 12px; cursor:pointer; background:var(--line); color:var(--fg); }
.dg-pop button.pri{ background:var(--accent); color:var(--on-accent,#111); }
.dg-offmsg{ color:var(--dim); margin:8px 0 0; }
@media (max-width:520px){ .dg-card{ padding:14px; } .dg-ring svg{ width:64px; height:64px; } .dg-rings{ gap:6px; } .dg-links a{ flex:1 1 calc(50% - 8px); justify-content:center; } }
@media (prefers-reduced-motion:reduce){ .dg-ring .fg{ transition:none; } }
`;
  function injectCSS() {
    if (!hasWin || document.getElementById('goalsCss')) return;
    const st = document.createElement('style'); st.id = 'goalsCss'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
  }
  function ring(label, have, want) {
    const C = 2 * Math.PI * 30, off = want <= 0, f = off ? 0 : Math.min(1, have / want), ok = !off && have >= want;
    const aria = off ? label + ': no target' : label + ': ' + Math.min(have, want) + ' of ' + want + (ok ? ', done' : '');
    return `<li class="dg-ring${ok ? ' ok' : ''}${off ? ' off' : ''}" role="img" aria-label="${esc(aria)}"><svg viewBox="0 0 76 76" aria-hidden="true">` +
      `<circle class="bg" cx="38" cy="38" r="30" fill="none" stroke-width="7"/>` +
      `<circle class="fg" cx="38" cy="38" r="30" fill="none" stroke-width="7" stroke-linecap="round" transform="rotate(-90 38 38)" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - f)).toFixed(2)}"${f === 0 ? ' opacity="0"' : ''}/>` +
      `<text x="38" y="44" text-anchor="middle">${off ? '–' : ok ? '✓' : have + '/' + want}</text></svg><b>${esc(label)}</b></li>`;
  }
  const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  let popOpen = false;
  function render() {
    if (!hasWin) return;
    const el = document.getElementById('dailyGoal'); if (!el) return;
    injectCSS();
    const s = load(); derive(s); save(s);
    const t = today(), st = currentStreak(s, t), done = !!s.history[t];
    const wk = week(s, t).map((d) => `<li class="${d.today ? 'today' : ''}"><span class="dg-dot${d.done ? ' on' : ''}"></span>${DOW[new Date(d.day.slice(0, 4), +d.day.slice(5, 7) - 1, +d.day.slice(8, 10)).getDay()]}</li>`).join('');
    const wkLabel = 'Last 7 days: ' + week(s, t).filter((d) => d.done).length + ' of 7 goals met';
    const body = s.off
      ? `<p class="dg-offmsg">Daily goals are off. Use the settings button to turn them back on.</p>`
      : `<div class="dg-body"><ul class="dg-rings" aria-label="Today's progress">${ring('Analyse', s.counts.analysis, s.targets.analysis)}${ring('Puzzles', progress(s, 'puzzle'), s.targets.puzzle)}${ring('Play', s.counts.game, s.targets.game)}</ul>
<div class="dg-streak"><div class="dg-fl${st ? '' : ' cold'}">${icon('flame')}<b>${st}</b><span>day streak, best ${s.best}</span></div>
<ul class="dg-week" role="img" aria-label="${esc(wkLabel)}">${wk}</ul></div></div>`;
    const links = `<nav class="dg-links" aria-label="Goal shortcuts"><a href="import.html">${icon('download')} Analyse a game</a><a href="puzzles.html">${icon('puzzle')} Puzzles</a><a href="play.html">${icon('swords')} Play</a><a href="mistakes.html">${icon('target')} My mistakes</a></nav>`;
    const pop = popOpen ? `<div class="dg-pop" id="dgPop" role="dialog" aria-modal="false" aria-labelledby="dgPopH"><h3 id="dgPopH">Daily goal</h3>
<label><span>Goals on</span><input type="checkbox" id="dgOn"${s.off ? '' : ' checked'}></label>
<label><span>Analyses</span><input type="number" id="dgTa" min="0" max="10" value="${s.targets.analysis}"></label>
<label><span>Puzzles</span><input type="number" id="dgTp" min="0" max="10" value="${s.targets.puzzle}"></label>
<label><span>Games</span><input type="number" id="dgTg" min="0" max="10" value="${s.targets.game}"></label>
<div class="row"><button type="button" id="dgCancel">Cancel</button><button type="button" class="pri" id="dgSave">Save</button></div></div>` : '';
    el.innerHTML = `<section class="dg-card" aria-labelledby="dgH"><div class="dg-head"><h2 id="dgH">Today's goal</h2>${done ? `<span class="dg-done">${icon('circle-check')} Done</span>` : ''}` +
      `<button type="button" class="dg-gear" id="dgGear" aria-label="Edit daily goal" aria-expanded="${popOpen}" aria-controls="dgPop">${icon('settings') || '⚙'}</button></div>${body}${links}${pop}</section>`;
    const gear = el.querySelector('#dgGear');
    gear.onclick = () => { popOpen = !popOpen; render(); const f = document.getElementById(popOpen ? 'dgOn' : 'dgGear'); if (f) f.focus(); const pop = document.getElementById('dgPop'); if (pop) pop.scrollIntoView({ block: 'nearest' }); };
    if (popOpen) {
      const close = () => { popOpen = false; render(); const g = document.getElementById('dgGear'); if (g) g.focus(); };
      el.querySelector('#dgCancel').onclick = close;
      el.querySelector('#dgSave').onclick = () => {
        const v = (id) => el.querySelector(id).value;
        popOpen = false; setTargets({ analysis: v('#dgTa'), puzzle: v('#dgTp'), game: v('#dgTg') }, !el.querySelector('#dgOn').checked);
        const g = document.getElementById('dgGear'); if (g) g.focus();
      };
      el.querySelector('#dgPop').onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    }
  }

  const Goals = { core, record, setTargets, render, state: load, _setNow: (f) => { nowFn = f || (() => new Date()); } };
  root.Goals = Goals;
  if (typeof module !== 'undefined' && module.exports) module.exports = Goals;

  if (hasWin && root.addEventListener) {
    root.addEventListener('chess:goal', (e) => { const k = e && e.detail && e.detail.kind; if (KINDS.indexOf(k) >= 0) record(k); });
    root.addEventListener('storage', (e) => { if (e.key === KEY || e.key === 'chessAnaIdx' || e.key === 'chessHistory') render(); });
    root.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); }); // picks up midnight rollover
    const boot = () => {
      render();
      // home() may (re)build #dailyGoal after us: render once when it appears
      if (root.MutationObserver && document.body) {
        let had = !!document.getElementById('dailyGoal');
        new MutationObserver(() => { const el = document.getElementById('dailyGoal'); if (el && (!had || !el.firstChild)) { had = true; render(); } else if (!el) had = false; })
          .observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})(typeof window !== 'undefined' ? window : this);
