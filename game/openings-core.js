// openings-core.js: pure helpers for the Openings trainer (openings.html). No DOM. Browser global OpeningsCore, require() in node.
//  - compile(courses, Chess, PGN): built-in courses (openings-data.js) -> lines with sans[], resolved explanations, SRS key; every SAN is
//    replayed with the engine (invalid lines are dropped and reported in .errors).
//  - Practice: a run over one or more lines of the same colour. The app plays the other side, choosing at random among the lines that
//    still match the moves so far (so a course branches). A wrong move counts as one miss for that move; after 2 wrong tries the move
//    is revealed.  start(lines) / expected(run) / isYourTurn(run) / play(run, san) / reply(run, rnd) / done(run) / line(run)
//  - Spaced repetition per line (mirrors mistakes-core.js): perfect run -> next interval 1, 3, 7, 14, 30 days; any miss -> back to 1 day.
//    rec = { step (perfect runs in a row), due, seen, perfect, last }. A line is "learned" once its last run was perfect (step >= 1).
//  - Custom lines ("My repertoire"): makeCustom / sanitizeCustom (each line replayed with the engine; bad entries dropped).
(function (root) {
  'use strict';
  const DAY = 86400000, INTERVALS = [1, 3, 7, 14, 30], MAX_TRIES = 2;
  const SRS_KEY = 'chessOpeningsSRS', CUSTOM_KEY = 'chessOpeningsCustom';
  const bare = (s) => String(s || '').replace(/[+#!?]+$/g, '').replace(/0/g, 'O');
  const sameSan = (a, b) => !!a && bare(a) === bare(b);
  const splitMoves = (m) => (Array.isArray(m) ? m.slice() : String(m || '').trim().split(/\s+/).filter(Boolean));
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (t, n) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() + n); return d.getTime(); };
  const sideOf = (ply) => (ply % 2 === 0 ? 'w' : 'b');

  // replay SANs from the start: { ok, sans (canonical SAN with +/#), moves, fens?, badAt }
  function replay(sans, Chess, PGN) {
    const out = { ok: false, sans: [], moves: [], badAt: -1 };
    if (!Chess || !PGN) return out;
    let st = Chess.newGame();
    const list = splitMoves(sans);
    for (let i = 0; i < list.length; i++) {
      let m = null;
      try { m = PGN.parseSAN(st, list[i]); } catch (e) { m = null; }
      if (!m) { out.badAt = i; return out; }
      out.sans.push(PGN.sanFull(m, st)); out.moves.push(m);
      st = Chess.apply(st, m);
    }
    out.ok = list.length > 0; out.final = st;
    return out;
  }

  // built-in courses -> { courses:[{...course, lines:[{ id, key, name, sans, why[] (per ply: string|null), color, course }]}], errors:[] }
  function compile(courses, Chess, PGN) {
    const errors = [], out = [];
    (courses || []).forEach((c) => {
      const lines = [], byPrefix = {};
      (c.lines || []).forEach((l) => {
        const r = replay(l.moves, Chess, PGN);
        if (!r.ok) { errors.push(`${c.id}/${l.id}: illegal move ${r.badAt + 1} (${splitMoves(l.moves)[r.badAt]})`); return; }
        const why = [], src = Array.isArray(l.why) ? l.why : [];
        let k = 0;
        r.sans.forEach((s, i) => {
          if (sideOf(i) !== c.color) { why.push(null); return; }
          const pre = r.sans.slice(0, i + 1).map(bare).join(' ');
          let w = src[k++];
          if (!w) w = byPrefix[pre] || '';
          else if (!byPrefix[pre]) byPrefix[pre] = w;
          if (!w) errors.push(`${c.id}/${l.id}: no explanation for ${s} (ply ${i + 1})`);
          why.push(w || '');
        });
        if (k !== src.length) errors.push(`${c.id}/${l.id}: ${src.length} explanations for ${k} moves`);
        lines.push({ id: l.id, key: 'o:' + c.id + ':' + l.id, name: l.name, sans: r.sans, why, color: c.color, course: c.id });
      });
      out.push(Object.assign({}, c, { lines }));
    });
    return { courses: out, errors };
  }

  // problems that would make a course ambiguous to practise: a line that is a prefix of another, or two lines that ask for different
  // moves of YOUR side after the same moves
  function conflicts(lines) {
    const errs = [];
    for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) {
      const A = lines[a].sans, B = lines[b].sans, n = Math.min(A.length, B.length);
      let i = 0; while (i < n && sameSan(A[i], B[i])) i++;
      if (i === n) errs.push(`${lines[a].id} / ${lines[b].id}: one line is a prefix of the other`);
      else if (sideOf(i) === lines[a].color) errs.push(`${lines[a].id} / ${lines[b].id}: different moves for you at ply ${i + 1} (${A[i]} vs ${B[i]})`);
    }
    return errs;
  }

  // ---------- practice run ----------
  function start(lines, opts) {
    lines = (lines || []).filter((l) => l && Array.isArray(l.sans) && l.sans.length);
    if (!lines.length) return null;
    const color = lines[0].color;
    lines = lines.filter((l) => l.color === color);
    return { lines, cands: lines.map((_, i) => i), color, ply: 0, sans: [], tries: 0, correct: 0, misses: 0, missed: [], revealed: false, opts: opts || {} };
  }
  const isYourTurn = (run) => !!run && sideOf(run.ply) === run.color;
  // distinct next SANs of the candidate lines
  function expected(run) {
    if (!run) return [];
    const seen = [];
    run.cands.forEach((i) => { const s = run.lines[i].sans[run.ply]; if (s && !seen.some((x) => sameSan(x, s))) seen.push(s); });
    return seen;
  }
  const done = (run) => !!run && expected(run).length === 0;
  // the line the run is following (first remaining candidate)
  const line = (run) => (run && run.cands.length ? run.lines[run.cands[0]] : null);
  function advance(run, san) {
    run.cands = run.cands.filter((i) => sameSan(run.lines[i].sans[run.ply], san));
    run.sans.push(run.lines[run.cands[0]].sans[run.ply]);
    run.ply++; run.tries = 0; run.revealed = false;
  }
  // your move: { ok, miss (this try counted as the move's miss), reveal (show the right move now), expect:[SAN] }
  function play(run, san) {
    if (!run || !isYourTurn(run) || done(run)) return { ok: false, ignored: true, expect: [] };
    const ex = expected(run);
    if (ex.some((s) => sameSan(s, san))) {
      if (!run.tries) run.correct++;
      advance(run, san);
      return { ok: true, expect: ex };
    }
    run.tries++;
    const miss = run.tries === 1;
    if (miss) { run.misses++; run.missed.push(run.ply); }
    if (run.tries >= MAX_TRIES) run.revealed = true;
    return { ok: false, miss, reveal: run.revealed, expect: ex };
  }
  // "show me": counts as a miss for this move (once) and reveals it
  function reveal(run) {
    if (!run || !isYourTurn(run) || done(run)) return [];
    if (!run.tries) { run.misses++; run.missed.push(run.ply); }
    run.tries = Math.max(run.tries, MAX_TRIES); run.revealed = true;
    return expected(run);
  }
  // the other side's move, chosen at random among the candidate lines (rnd() in [0,1)); null when it is your turn / the run is over
  function reply(run, rnd) {
    if (!run || isYourTurn(run) || done(run)) return null;
    const ex = expected(run);
    const r = typeof rnd === 'function' ? rnd() : Math.random();
    const san = ex[Math.min(ex.length - 1, Math.floor(r * ex.length))];
    advance(run, san);
    return san;
  }
  function summary(run) {
    const l = line(run), mine = l ? l.sans.filter((_, i) => sideOf(i) === run.color).length : 0;
    return { line: l, correct: run.correct, missed: run.misses, total: mine, perfect: run.misses === 0 };
  }

  // ---------- spaced repetition ----------
  const isDue = (rec, now) => !!rec && !(rec.due > (now == null ? Date.now() : now));
  const learned = (rec) => !!rec && rec.step >= 1;
  function grade(rec, perfect, now) {
    now = now == null ? Date.now() : now;
    const step0 = rec && rec.step > 0 ? rec.step | 0 : 0;
    const step = perfect ? step0 + 1 : 0;
    const days = perfect ? INTERVALS[Math.min(step0, INTERVALS.length - 1)] : 1;
    return { step, due: addDays(now, days), days, seen: ((rec && rec.seen) | 0) + 1, perfect: ((rec && rec.perfect) | 0) + (perfect ? 1 : 0), last: now };
  }
  function counts(lines, srs, now) {
    srs = srs || {}; let due = 0, done = 0, seen = 0;
    (lines || []).forEach((l) => { const r = srs[l.key]; if (r) seen++; if (isDue(r, now)) due++; if (learned(r)) done++; });
    return { due, learned: done, seen, total: (lines || []).length };
  }
  // due lines, most overdue first
  function dueLines(lines, srs, now) {
    srs = srs || {};
    return (lines || []).filter((l) => isDue(srs[l.key], now)).sort((a, b) => srs[a.key].due - srs[b.key].due);
  }
  function prune(srs, lines) { const keep = new Set((lines || []).map((l) => l.key)), out = {}; Object.keys(srs || {}).forEach((k) => { if (keep.has(k)) out[k] = srs[k]; }); return out; }

  // ---------- custom lines ----------
  const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
  function makeCustom(o, Chess, PGN, now, rnd) {
    o = o || {};
    const color = o.color === 'b' ? 'b' : 'w';
    const r = replay(o.sans, Chess, PGN);
    if (!r.ok) return { error: 'Play at least one move.' };
    if (!r.sans.some((_, i) => sideOf(i) === color)) return { error: 'Play at least one move for your side.' };
    const name = cleanText(o.name, 60) || 'My line';
    const id = o.id || 'c' + (now == null ? Date.now() : now).toString(36) + Math.floor((typeof rnd === 'function' ? rnd() : Math.random()) * 1e6).toString(36);
    return { line: { id: String(id).slice(0, 40), name, color, sans: r.sans, note: cleanText(o.note, 300), t: now == null ? Date.now() : now } };
  }
  // stored custom list -> valid entries only (re-checked with the engine)
  function sanitizeCustom(list, Chess, PGN) {
    const out = [], ids = new Set();
    (Array.isArray(list) ? list : []).forEach((x) => {
      if (!x || typeof x !== 'object' || !x.id || ids.has(x.id)) return;
      const r = makeCustom(x, Chess, PGN, x.t || 0);
      if (r.line) { ids.add(r.line.id); out.push(r.line); }
    });
    return out;
  }
  // custom entry -> a practice line
  const customLine = (c) => ({ id: c.id, key: 'c:' + c.id, name: c.name, sans: c.sans.slice(), why: c.sans.map(() => null), note: c.note || '', color: c.color, course: null, custom: true });

  const api = { DAY, INTERVALS, MAX_TRIES, SRS_KEY, CUSTOM_KEY, bare, sameSan, sideOf, replay, compile, conflicts,
    start, isYourTurn, expected, done, line, play, reveal, reply, summary, isDue, learned, grade, counts, dueLines, prune,
    makeCustom, sanitizeCustom, customLine, dayStart, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OpeningsCore = api;
})(typeof self !== 'undefined' ? self : this);
