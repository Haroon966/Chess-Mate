// clock-core.js: pure chess-clock logic (no DOM). Used by clock-page.js in the browser and test_clock.js in node.
// A time control (cfg) is { name, same, p: [stagesPlayerOne, stagesPlayerTwo] }; a stage is
//   { t: seconds added when the stage starts, m: moves in the stage (0 = rest of the game), mode: 'none'|'fischer'|'bronstein'|'delay', a: seconds, s?: first move the inc/delay applies to }
// Player 0 = "Player one" (bottom half), player 1 = "Player two" (top half). All times inside the state are milliseconds and
// every function takes `now` (performance.now() in the page) so nothing drifts and tests can drive a fake clock.
(function (root) {
  'use strict';
  const MODES = [['none', 'No increment'], ['fischer', 'Fischer increment'], ['bronstein', 'Bronstein delay'], ['delay', 'Simple delay (US)']];
  const MODE_KEYS = MODES.map((m) => m[0]);
  const st1 = (t, mode, a, m) => ({ t, m: m || 0, mode: mode || 'none', a: a || 0 });
  const tc = (id, min, inc) => ({ id, name: tcName(min * 60, inc, 'fischer'), same: true, p: [[st1(min * 60, inc ? 'fischer' : 'none', inc)], [st1(min * 60, inc ? 'fischer' : 'none', inc)]] });
  function tcName(t, a, mode) {
    const base = t % 3600 === 0 && t >= 3600 && t !== 3600 ? t / 3600 + ' hr' : t % 60 === 0 ? t / 60 + ' min' : t > 60 ? Math.floor(t / 60) + ' min ' + (t % 60) + ' sec' : t + ' sec';
    if (!a || mode === 'none') return base;
    return base + ' | ' + a + ' sec' + (mode === 'delay' ? ' delay' : mode === 'bronstein' ? ' Bronstein' : '');
  }
  // built-in presets, in list order
  const PRESETS = [tc('p1', 1, 0), tc('p1-1', 1, 1), tc('p2-1', 2, 1), tc('p3', 3, 0), tc('p3-2', 3, 2), tc('p5', 5, 0), tc('p5-5', 5, 5),
    tc('p10', 10, 0), tc('p15-10', 15, 10), tc('p20', 20, 0), tc('p30', 30, 0), tc('p60', 60, 0), tc('p90-30', 90, 30)];

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const int = (n, lo, hi) => { n = Math.floor(+n || 0); return Math.min(hi, Math.max(lo, n)); };
  function normStage(s, last) {
    s = s || {};
    const out = { t: int(s.t, 0, 99 * 3600 + 3599), m: last ? 0 : int(s.m, 1, 999), mode: MODE_KEYS.includes(s.mode) ? s.mode : 'none', a: int(s.a, 0, 3600) };
    if (out.mode === 'none') out.a = 0;
    if (s.s > 1) out.s = int(s.s, 1, 999);
    return out;
  }
  function normStages(l) {
    l = Array.isArray(l) && l.length ? l.slice(0, 10) : [st1(300)];
    const out = l.map((s, i) => normStage(s, i === l.length - 1));
    if (out[0].t < 1) out[0].t = 1;
    return out;
  }
  // a valid config (or null)
  function normCfg(c) {
    if (!c || !Array.isArray(c.p) || !c.p.length) return null;
    const a = normStages(c.p[0]), same = c.same !== false;
    return { id: c.id ? String(c.id).slice(0, 40) : undefined, name: String(c.name || '').trim().slice(0, 40) || autoName({ p: [a] }), same, p: [a, same ? clone(a) : normStages(c.p[1] || a)] };
  }
  const autoName = (c) => { const l = c.p[0]; return l.length === 1 ? tcName(l[0].t, l[0].a, l[0].mode) : l.map((s) => tcName(s.t, s.a, s.mode) + (s.m ? ' / ' + s.m : '')).join(' → '); };
  // short description under a list row
  function describe(c) {
    const one = (l) => l.map((s, i) => (l.length > 1 ? `${i + 1}: ` : '') + fmtSec(s.t) + (s.mode !== 'none' && s.a ? (s.mode === 'fischer' ? ` +${s.a}s` : s.mode === 'bronstein' ? ` Bronstein ${s.a}s` : ` delay ${s.a}s`) : '') + (s.m ? ` for ${s.m} moves` : '')).join(', ');
    return c.same ? one(c.p[0]) : `P1 ${one(c.p[0])} · P2 ${one(c.p[1])}`;
  }
  const fmtSec = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

  // clock display: h:mm:ss / m:ss, tenths under 10 s ("0:09.4"). Whole seconds round UP so the clock reads 0:00 only when flagged.
  function fmt(ms) {
    ms = Math.max(0, ms);
    if (ms < 10000) { const d = Math.floor(ms / 100); return `0:0${Math.floor(d / 10)}.${d % 10}`; }
    return fmtSec(Math.ceil(ms / 1000));
  }

  // ---------------------------------------------------------------- running state
  function create(cfg) {
    cfg = normCfg(cfg) || normCfg(PRESETS[5]);
    return { cfg, rem: [cfg.p[0][0].t * 1000, cfg.p[1][0].t * 1000], moves: [0, 0], stage: [0, 0], inStage: [0, 0],
      active: null, t0: 0, acc: 0, paused: false, flag: null, started: false, white: null };
  }
  const stageOf = (s, p) => s.cfg.p[p][s.stage[p]];
  const applies = (s, p) => { const g = stageOf(s, p); return g.mode !== 'none' && g.a > 0 && s.moves[p] + 1 >= (g.s || 1); };
  const delayMs = (s, p) => (applies(s, p) && stageOf(s, p).mode === 'delay' ? stageOf(s, p).a * 1000 : 0);
  // time used in the current turn (excluding pauses)
  const turnUsed = (s, now) => (s.active == null ? 0 : s.acc + (s.paused ? 0 : Math.max(0, now - s.t0)));
  function remaining(s, p, now) {
    if (s.active !== p) return s.rem[p];
    return s.rem[p] - Math.max(0, turnUsed(s, now) - delayMs(s, p));
  }
  // simple delay still to run for the player on move (0 when none)
  const delayLeft = (s, p, now) => (s.active !== p ? 0 : Math.max(0, delayMs(s, p) - turnUsed(s, now)));
  // check for a flag; returns the flagged player (or null)
  function tick(s, now) {
    if (s.flag == null && s.active != null && !s.paused && remaining(s, s.active, now) <= 0) {
      s.acc = 0; s.rem[s.active] = 0; s.flag = s.active; s.paused = true; // frozen at 0:00
    }
    return s.flag;
  }
  // player p presses their clock (ends their move). Returns true when the press did something.
  // Before the start either player may press: that starts the OTHER clock (so the other player is White).
  function press(s, p, now) {
    if (s.flag != null || s.paused) return false;
    if (!s.started) { s.started = true; s.white = 1 - p; s.active = 1 - p; s.t0 = now; s.acc = 0; return true; }
    if (s.active !== p) return false;
    if (tick(s, now) != null) return false;
    const g = stageOf(s, p), used = turnUsed(s, now), consumed = Math.max(0, used - delayMs(s, p)), inc = applies(s, p);
    s.rem[p] = Math.max(0, s.rem[p] - consumed);
    if (inc && g.mode === 'fischer') s.rem[p] += g.a * 1000;
    else if (inc && g.mode === 'bronstein') s.rem[p] += Math.min(consumed, g.a * 1000);
    s.moves[p]++; s.inStage[p]++;
    const l = s.cfg.p[p];
    if (g.m && s.inStage[p] >= g.m && s.stage[p] < l.length - 1) { s.stage[p]++; s.inStage[p] = 0; s.rem[p] += l[s.stage[p]].t * 1000; }
    s.active = 1 - p; s.t0 = now; s.acc = 0;
    return true;
  }
  function pause(s, now) { if (s.active == null || s.paused || s.flag != null) return false; s.acc = turnUsed(s, now); s.paused = true; return true; }
  function resume(s, now) { if (!s.paused || s.flag != null) return false; s.paused = false; s.t0 = now; return true; }
  // the monotonic clock missed `ms` (device slept with the page hidden): count it as used by the player on move
  function skew(s, ms) { if (ms > 0 && s.active != null && !s.paused && s.flag == null) s.t0 -= ms; }
  // low time: under 10 s, or under 10 % of the player's starting time
  const isLow = (s, p, now) => { const r = remaining(s, p, now); return r > 0 && (r < 10000 || r < s.cfg.p[p][0].t * 100); };

  // ---------------------------------------------------------------- stored settings (localStorage 'chessClockV2')
  const THEMES = [['green', 'Green'], ['blue', 'Blue'], ['orange', 'Orange'], ['teal', 'Teal'], ['gold', 'Gold'], ['coral', 'Coral']];
  const defaults = () => ({ v: 2, sel: 'p5', custom: [], hidden: [], theme: 'green', sound: true, full: false });
  function normSettings(d) {
    const o = defaults(); if (!d || typeof d !== 'object') return o;
    o.custom = (Array.isArray(d.custom) ? d.custom : []).map(normCfg).filter(Boolean).slice(0, 50);
    o.custom.forEach((c, i) => { if (!c.id || PRESETS.some((p) => p.id === c.id)) c.id = 'c' + i + '-' + Math.random().toString(36).slice(2, 7); });
    o.hidden = (Array.isArray(d.hidden) ? d.hidden : []).filter((id) => PRESETS.some((p) => p.id === id));
    if (THEMES.some((t) => t[0] === d.theme)) o.theme = d.theme;
    o.sound = d.sound !== false; o.full = !!d.full;
    o.sel = typeof d.sel === 'string' ? d.sel : o.sel;
    if (!find(o, o.sel)) o.sel = (visiblePresets(o)[0] || o.custom[0] || PRESETS[5]).id;
    // Play -> Friend remembers its own selection ('none' = no clock) from the same list
    o.selFriend = typeof d.selFriend === 'string' && (d.selFriend === 'none' || find(o, d.selFriend)) ? d.selFriend : 'none';
    if (typeof d.selBot === 'string' && (d.selBot === 'none' || find(o, d.selBot))) o.selBot = d.selBot; // Play -> Bots (unset until first visit)
    return o;
  }
  // ---------------------------------------------------------------- game time-control keys (game.html?tc=..., saved games, history)
  // A plain single-stage Fischer/no-increment control with whole minutes keeps the old "<min>+<inc>" form ('3+2', also used by
  // shell.js TCS); anything else is 'x:' + URI-encoded JSON { n: name, p: [stages] or [stagesP1, stagesP2] }.
  function keyOf(c) {
    c = normCfg(c); if (!c) return 'none';
    const s = c.p[0][0];
    if (c.same && c.p[0].length === 1 && (s.mode === 'none' || s.mode === 'fischer') && s.t % 60 === 0 && !s.s) return `${s.t / 60}+${s.mode === 'none' ? 0 : s.a}`;
    return 'x:' + encodeURIComponent(JSON.stringify({ n: c.name, p: c.same ? [c.p[0]] : c.p }));
  }
  function fromKey(k) {
    k = String(k || '');
    let m = /^(\d{1,3})\+(\d{1,3})$/.exec(k);
    if (m) { const t = +m[1] * 60, a = +m[2]; return t ? normCfg({ name: tcName(t, a, 'fischer'), p: [[st1(t, a ? 'fischer' : 'none', a)]] }) : null; }
    if (k.slice(0, 2) !== 'x:') return null;
    try { const d = JSON.parse(decodeURIComponent(k.slice(2))); return d && Array.isArray(d.p) ? normCfg({ name: d.n, same: d.p.length < 2, p: [d.p[0], d.p[1] || d.p[0]] }) : null; } catch (e) { return null; }
  }
  // the list item matching a game key (the first preset/custom with the same stages), or null
  const idOfKey = (o, k) => { const c = fromKey(k); if (!c) return null; const j = JSON.stringify(c.p); const hit = visiblePresets(o).concat(o.custom).find((x) => JSON.stringify(x.p) === j); return hit ? hit.id : null; };
  const visiblePresets = (o) => PRESETS.filter((p) => !o.hidden.includes(p.id));
  const find = (o, id) => visiblePresets(o).find((p) => p.id === id) || o.custom.find((c) => c.id === id) || null;
  // v1 (pages.js) stored { w:[stages], b:[stages], sep, theme, snd } in chessClockCfg and [{name,cfg}] in chessClockPresets
  function migrate(oldCfg, oldPresets) {
    const o = defaults(), conv = (c, name) => (c && Array.isArray(c.w) && Array.isArray(c.b) ? normCfg({ name, same: !c.sep, p: [c.w, c.b] }) : null);
    (Array.isArray(oldPresets) ? oldPresets : []).forEach((p, i) => { const c = p && conv(p.cfg, p.name); if (c) { c.id = 'm' + i; o.custom.push(c); } });
    const cur = conv(oldCfg, '');
    if (cur) {
      const key = (c) => JSON.stringify(c.p);
      const hit = PRESETS.find((p) => key(p) === key(cur)) || o.custom.find((p) => key(p) === key(cur));
      if (hit) o.sel = hit.id; else { cur.id = 'mlast'; cur.name = 'Previous clock'; o.custom.unshift(cur); o.sel = cur.id; }
      const th = { green: 'green', blue: 'blue', orange: 'orange', red: 'coral' }[oldCfg.theme]; if (th) o.theme = th;
      if (oldCfg.snd === false) o.sound = false;
    }
    return normSettings(o);
  }

  const api = { MODES, PRESETS, THEMES, tcName, normCfg, normStages, describe, autoName, fmt, fmtSec, create, press, pause, resume, tick, skew,
    remaining, delayLeft, isLow, stageOf, defaults, normSettings, visiblePresets, find, migrate, clone, keyOf, fromKey, idOfKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ClockCore = api;
})(typeof window !== 'undefined' ? window : this);
